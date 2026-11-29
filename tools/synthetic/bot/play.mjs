// Closed-loop recorder: the bot of the bot-active-play family plus the hooks of late-game.mjs, save-restore.mjs, vault-castle.mjs, depth.mjs and the later modules: plays one generated game in the patched C
// recorder, choosing each key from the screen C shows at that input boundary,
// and writes the session (recipe keys plus C's steps).
// Usage: node bot/play.mjs <game.json|-> <out.session.json> [--recipe <recipe.json>] [--trace]
// The game JSON comes from a generator under ../generators/. Deterministic for a given game: the bot's
// choices depend only on its own seeded PRNG and on C's screens.
// Batch 5's bot plus family behaviour chosen by each segment's `mode`:
// items (reads the inventory with 'i' and uses items by class), shops,
// places (dungeon features, the Gnomish Mines, the Oracle and Sokoban),
// magic (affordable spells, spellbooks; debug-mode book wishes), and wizard
// (debug-mode kits run from an agenda at the start of the game).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeRng } from '../lib.mjs';
import { RECORDER_BINARY } from '../repo.mjs';
import { DEFAULT_TZ_OFFSET, loadKitRecorder, withPrivateInstall } from '../recorder.mjs';
import { LATE_GAME_FAMILIES, install as installLateGame } from './late-game.mjs';
import { SAVE_RESTORE_FAMILIES, install as installSaveRestore } from './save-restore.mjs';
import { VAULT_CASTLE_FAMILIES, install as installVaultCastle } from './vault-castle.mjs';
import { DEPTH_FAMILIES, install as installDepth } from './depth.mjs';
import { RC_OPTION_FAMILIES, install as installRcOptions } from './rc-options.mjs';
import { COMMAND_PROBE_FAMILIES, install as installCommandProbes } from './command-probes.mjs';
import { RAW_KEY_FAMILIES, install as installRawKeys } from './raw-keys.mjs';
import { install as installDirected } from './directed.mjs';
import { install as installSavedGames } from './saved-games.mjs';
import { install as installLongNatural } from './long-natural.mjs';
// Batch 23: imported after long-natural.mjs so its family names reach RAW_KEY_FAMILIES
// and LONG_NATURAL_FAMILIES before any install() runs.
import { install as installDisplayProbes } from './display-probes.mjs';
// Batch 24: imported after display-probes.mjs (its names join DISPLAY_PROBE_FAMILIES too).
import { install as installInterfaceProbes } from './interface-probes.mjs';

const args = process.argv.slice(2);
const gamePath = args[0];
const outPath = args[1];
const recipeIdx = args.indexOf('--recipe');
const recipeOut = recipeIdx >= 0 ? args[recipeIdx + 1] : null;
const TRACE = args.includes('--trace');
const game = JSON.parse(fs.readFileSync(gamePath === '-' ? 0 : gamePath, 'utf8'));

// The kit's recorder (scripts/record-session.mjs) with the bot as its
// controller (recorder.mjs), so every key is written as the kit writes it,
// one byte per key, and each recording works in its own install copy.
const { recordSegment, segmentTimezone } = await loadKitRecorder();

// ------------------------------------------------------------------ screen
// Decode the recorder's screen (ANSI with run-length cursor moves, SO/SI for
// DEC line drawing) into rows of {ch, dec} cells, 80 wide.
function decode(screen) {
    const rows = [];
    let dec = false;
    for (const line of String(screen || '').split('\n')) {
        const ch = []; const dc = [];
        let i = 0;
        while (i < line.length) {
            const c = line[i];
            if (c === '\x1b') {
                const m = line.slice(i).match(/^\x1b\[([0-9;?]*)([A-Za-z])/u);
                if (m) {
                    if (m[2] === 'C') { const n = Number(m[1] || 1); for (let k = 0; k < n; k++) { ch.push(' '); dc.push(false); } }
                    i += m[0].length; continue;
                }
                i++; continue;
            }
            if (c === '\x0e') { dec = true; i++; continue; }
            if (c === '\x0f') { dec = false; i++; continue; }
            ch.push(c); dc.push(dec); i++;
        }
        rows.push({ ch, dc, text: ch.join('') });
    }
    while (rows.length < 24) rows.push({ ch: [], dc: [], text: '' });
    return rows;
}

const VI = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
const NUM = { 4: [-1, 0], 2: [0, 1], 8: [0, -1], 6: [1, 0], 7: [-1, -1], 9: [1, -1], 1: [-1, 1], 3: [1, 1] };
const DIRS8 = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const MONSTER_RE = /[A-HJ-Za-z&;:'@]/u; // not I (remembered unseen)
const OBJECT_RE = /[)\[%?\/=!("*$`0]/u;

// ------------------------------------------------------------------ bot
const INV_HEADINGS = { Coins: 'coin', Weapons: 'weapon', Armor: 'armor', Comestibles: 'food', Scrolls: 'scroll', Spellbooks: 'book', Potions: 'potion',
    Rings: 'ring', Amulets: 'amulet', Wands: 'wand', Tools: 'tool', 'Gems/Stones': 'gem', 'Boulders/Statues': 'rock', 'Iron Balls': 'ball', Chains: 'chain', Venoms: 'venom' };
const HEAD_RE = new RegExp(`(?:^|\\s)(${Object.keys(INV_HEADINGS).map((h) => h.replace('/', '\\/')).join('|')})\\s*$`, 'u');
function guessClass(name) {
    if (/\bgold pieces?\b/u.test(name)) return 'coin';
    if (/spellbook/u.test(name)) return 'book';
    if (/\bscrolls? /u.test(name)) return 'scroll';
    if (/\bpotions? /u.test(name)) return 'potion';
    if (/\bwand\b/u.test(name)) return 'wand';
    if (/\bring\b/u.test(name)) return 'ring';
    if (/\bamulet\b/u.test(name)) return 'amulet';
    return 'other';
}
// Glyph class of a steed from its name, for finding it beside the hero.
const STEED_GLYPH = { pony: 'u', horse: 'u', warhorse: 'u', jackal: 'd', dog: 'd' };

class Bot {
    constructor(seg, rng, numpad) {
        this.plan = { maxMs: 15 * 60 * 1000 };
        this.decisions = [];
        this.rng = rng;
        this.seg = seg;
        this.style = seg.style; // 'explore' | 'dive'
        this.mode = seg.mode || 'explore'; // items | shops | places | magic | wizard
        this.opts = seg.modeOpts || {};
        this.budget = seg.keys;
        this.end = seg.end; // 'save' | 'stop'
        this.numpad = numpad;
        this.role = (seg.nethackrc.match(/role:(\w+)/u) || [])[1] || '';
        this.caster = /^(Wizard|Priest|Healer|Monk)$/u.test(this.role) || (this.mode === 'magic');
        this.healer = this.role === 'Healer';
        this.dirKeys = numpad ? NUM : VI;
        this.sent = 0;
        this.queue = [];
        this.cmds = 0;
        this.level = null;
        this.levelCmds = 0;
        this.levelTarget = 0;
        this.down = null; this.up = null;
        this.lastPrayTurn = -10000; this.visited = new Set(); this.travelGoal = null; this.turn = 0;
        this.lastPos = null; this.stuck = 0;
        this.saving = false;
        this.sameScreen = 0; this.lastScreen = null;
        this.stats = { more: 0, menu: 0, prompt: 0, cmd: 0, travel: 0, run: 0, descend: 0, ascend: 0, pray: 0, eat: 0, fight: 0, pickup: 0, use: 0, search: 0, save: 0, maxDlvl: 0,
            inv: 0, verbs: {}, cast: 0, shop: 0, shopCmds: 0, sell: 0, pay: 0, feature: 0, featureUse: 0, agenda: 0, mines: 0, sokoban: 0, wish: 0, ride: 0, dig: 0, untrap: 0, levelport: 0,
            tool: 0, offer: 0, invoke: 0, poly: 0, intrinsic: 0, guard: 0, vault: 0, chat: 0 };
        this.trace = []; this.stepNo = 0; this.goalTries = 0; this.estTurns = 0; this.noFoodAt = -1;
        // Inventory known from the last 'i' display: letter -> {name, cls}.
        this.inv = new Map(); this.invAt = -1e9; this.reading = null; this.invPage = null;
        this.intent = null; // {verb, letters: [...]}: answers for the next object prompts
        this.lastGot = null; // the last "x - item." message
        this.pw = 0; this.pwmax = 0; this.gold = 0;
        this.feat = null; this.featDone = new Set(); this.featLeft = 0;
        this.shop = null; this.shopsSeen = 0; this.prevPos = null;
        this.levelMem = new Map(); // dlvl string -> {downsTaken: Set, ups: n}
        this.inMines = false; this.minesDepth = 0; this.arrivedBy = null; this.oracleDlvl = null;
        this.race = (seg.nethackrc.match(/race:(\w+)/u) || [])[1] || 'human';
        this.agenda = this.buildAgenda();
        this.agendaTries = 0;
        this.tagged = {}; this.searched = new Set(); this.petChar = null; this.petPos = null; this.petLost = 0;
    }
    chance(p) { return this.rng.next() < p; }
    pick(a) { return this.rng.pick(a); }
    weighted(pairs) { let t = 0; for (const [, w] of pairs) t += w; let r = this.rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; }
    dirKey(dx, dy) { for (const [k, [x, y]] of Object.entries(this.dirKeys)) if (x === dx && y === dy) return k; return null; }
    randDir() { return this.pick(Object.keys(this.dirKeys)); }
    runKey(dx, dy) {
        const k = this.dirKey(dx, dy);
        if (this.numpad) return this.chance(0.5) ? `G${k}` : `5${k}`;
        return this.weighted([[k.toUpperCase(), 6], [`G${k}`, 2], [`g${k}`, 1]]);
    }
    count(n, cmd) { this.estTurns += n; return this.numpad ? `n${n}${cmd}` : `${n}${cmd}`; }
    verb(v) { this.stats.verbs[v] = (this.stats.verbs[v] || 0) + 1; }

    // ---- start-of-game plans (debug-mode kits and books)
    buildAgenda() {
        if (LATE_GAME_FAMILIES.has(this.mode)) return this.buildAgenda7();
        const a = [];
        const o = this.opts;
        if (this.mode === 'magic' && !o.caster && o.books) {
            if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
            for (const b of o.books) { a.push({ k: 'wish', text: `${this.chance(0.8) ? 'blessed ' : ''}spellbook of ${b}` }); a.push({ k: 'read', match: /spellbook/u }); }
        }
        if (this.mode === 'wizard') {
            if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
            for (const kit of o.kits || []) {
                if (kit === 'ride') {
                    const glyph = o.steed ? STEED_GLYPH[o.steed] : 'u';
                    if (o.steed) { a.push({ k: 'create', text: `tame ${o.steed}` }); a.push({ k: 'wish', text: 'saddle' }); a.push({ k: 'applyTo', match: /saddle/u, glyph, tries: 40 }); }
                    a.push({ k: 'ride', glyph, tries: 60 });
                } else if (kit === 'dig') {
                    a.push({ k: 'wish', text: o.digTool, tag: 'dig' });
                    a.push({ k: 'dig' }); a.push({ k: 'dig' });
                } else if (kit === 'traps') {
                    for (const t of o.traps || []) {
                        a.push({ k: 'stepOff' }); a.push({ k: 'wish', text: t }); a.push({ k: 'stepOff' });
                        a.push(this.chance(0.5) ? { k: 'untrapBack' } : { k: 'stepBack' });
                        if (this.chance(0.4)) a.push({ k: 'untrapBack' });
                    }
                } else if (kit === 'terrain') {
                    for (const t of o.terrain || []) {
                        a.push({ k: 'stepOff' }); a.push({ k: 'stepOff' }); a.push({ k: 'wish', text: t });
                        const n = this.rng.range(2, 4);
                        for (let i = 0; i < n; i++) a.push({ k: 'here', what: t });
                        if (t === 'sink' || t === 'tree' || t === 'throne') { a.push({ k: 'stepOff' }); a.push({ k: 'kickBack' }); a.push({ k: 'kickBack' }); }
                    }
                }
            }
            // Level teleports last: each waits for its key count.
            const lv = (o.kits || []).includes('tour') ? o.levels || [] : [];
            lv.forEach((name, i) => a.push({ k: 'levelport', name, atKey: Math.floor(this.budget * (0.03 + 0.8 * i / Math.max(1, lv.length))) }));
        }
        return a;
    }

    decide(step) {
        this.why = '';
        const k = this.choose(step);
        if (TRACE) this.trace.push(`${step.frameIndex} ${JSON.stringify(k)} ${this.why} | ${decode(step.screen)[0].text.trim().slice(0, 60)}`);
        if (k && typeof k === 'object') return k; // {stop}
        let key = k;
        if (key.length > 1) { this.queue.unshift(...key.slice(1)); key = key[0]; }
        this.sent++;
        return { key };
    }

    choose(step) {
        if (this.sent >= this.budget + 400) return { stop: 'hard-cap' };
        const rows = decode(step.screen);
        const [cx, cy] = step.cursor;
        const top = rows[0].text.replace(/\s+$/u, '');
        const all = rows.map((r) => r.text).join('\n');
        if (step.screen === this.lastScreen) this.sameScreen++; else this.sameScreen = 0;
        this.lastScreen = step.screen;
        if (this.sameScreen > 12) {
            this.queue = []; this.reading = null; this.intent = null;
            this.sameScreen = 0;
            return this.pick(['\x1b', ' ', '\n', 'n', 'y', 'q']);
        }
        // Batch 14: the configuration error summary (cfgfiles.c
        // config_error_done(): "N errors in <file>") waits for a key before
        // the game starts; earlier bots typed their agenda into it.
        if (/^\d+ errors? in |^ \* Line \d+:/mu.test(all) && !/Dlvl:/u.test(all)) { this.why = 'cfgerr'; return '\n'; }
        const menuUp = /\((end)\)|\(\d+ of \d+\)/u.test(all);
        // Learn "x - an item." messages (pick-ups, wishes, purchases).
        if (!menuUp) {
            const got = top.replace(/--More--$/u, '').match(/^(?:You have (?:a little|much) trouble lifting |You have extreme difficulty lifting )?([a-zA-Z]) - (.+?)\.?$/u);
            if (got && !/What do you want/u.test(top)) {
                this.lastGot = { letter: got[1], name: got[2] };
                if (this.pendingTag) { this.tagged[this.pendingTag] = got[1]; this.pendingTag = null; }
                this.inv.set(got[1], { name: got[2], cls: guessClass(got[2]) });
            }
            this.observe(top);
        }
        if (/--More--/u.test(all)) {
            this.stats.more++; this.why = 'more';
            return this.weighted([[' ', 85], ['\n', 10], ['\x1b', 5]]);
        }
        if (this.queue.length && menuUp && /Tip: /u.test(all)) { this.why = 'tip'; return '\x1b'; }
        // Keys a batch 7 menu handler queued (a count, a letter, Enter) are
        // meant for the menu itself.
        if (!this.queue.length) this.menuSeq = false;
        if (this.queue.length && (menuUp || /\[[ynqa#]+\](?: \(.\))?$/u.test(top)) && !(this.menuSeq && menuUp)) this.queue = [];
        if (this.queue.length) { this.why = 'queue'; return this.queue.shift(); }
        if (menuUp) {
            this.stats.menu++; this.why = 'menu';
            if (this.reading === 'inv') return this.readInventory(rows, all);
            return this.menu(rows, all);
        }
        if (this.reading) this.reading = null;
        const getpos = /For instructions type a|Where do you want to travel|Pick an object|Pick a monster|Pick first monster|^Next monster|^Where |Move cursor to/u.test(top);
        if (getpos && this.getposKeys) { const k = this.getposKeys; this.getposKeys = null; this.why = 'getpos-keys'; return this.seq(...k); }
        if (getpos) { this.why = 'getpos'; return this.chance(0.5) ? '.' : '\x1b'; }
        // A yes/no question on the top line is a prompt wherever C left the
        // cursor (after a text window it can stay below the top line).
        if (cy === 0 || (cy >= 22 && !rows[cy]?.text.includes('Dlvl')) || (SAVE_RESTORE_FAMILIES.has(this.mode) && /\[[ynaq#]+\](?: \(.\))?$/u.test(top))) {
            this.stats.prompt++; this.why = `prompt ${top.slice(0, 40)}`;
            return this.prompt(top);
        }
        return this.command(rows, cx, cy, top);
    }

    // Messages that change the bot's state.
    observe(top) {
        if (/Welcome(?: again)? to .*'s |You enter .*'s [a-z]/u.test(top) && (this.mode === 'shops' || this.shopWanted) && !this.shop) this.shopPending = true;
        // Shopkeeper level sounds: this level has a shop.
        if (/cursing shoplifters|chime of a cash register|someone cursing shoplifters/u.test(top)) this.shopHeard = this.level;
        // The answer to the ':' look on arrival (see onNewLevel): the first
        // Mines level's up staircase is a known branch staircase to the
        // Dungeons of Doom, and so is Sokoban's down staircase.
        if (this.arrivalLook && /^There is (?:a |an )?(?:branch )?(?:staircase|ladder|stairs)/u.test(top)) {
            const a = this.arrivalLook; this.arrivalLook = null;
            const otherDown = this.prevMem && this.prevMem.downs.size > this.prevMem.downsTaken.size;
            if (a === 'down' && /branch (?:staircase|ladder) up to the Dungeons of Doom/iu.test(top)) {
                this.inMines = true; this.minesDepth = 1; this.stats.mines++;
                // Heading for the Oracle: back up and take the other way down.
                if (this.mode === 'places' && this.opts.target === 'main' && otherDown) { this.backUp = true; this.levelTarget = 0; }
            }
            else if (a === 'up' && /branch (?:staircase|ladder) down to the Dungeons of Doom/iu.test(top)) { this.inSokoban = true; this.stats.sokoban++; }
            else if (a === 'down' && this.mode === 'places' && this.opts.target === 'mines' && !this.inMines && this.prevMem
                && this.prevMem.downs.size > this.prevMem.downsTaken.size && this.prevDnum >= 2 && this.prevDnum <= 4) { this.backUp = true; this.levelTarget = 0; }
        }
        if (/You mount|You are now riding/u.test(top)) { this.riding = true; this.stats.ride++; }
        if (/You put the saddle on/u.test(top)) this.saddled = true;
        if (/You dismount|You can no longer ride|You fall off/u.test(top)) this.riding = false;
        if (/You dig a pit|you dig a hole|You dig a hole|You make an opening|You succeed in cutting/u.test(top)) this.stats.dig++;
        if (/Delphi|convulsive ravings|snoring snakes|No more woodchucks|strange wind/u.test(top) && this.level) this.oracleDlvl = this.level;
        if (/You don't have anything to (?:eat|drink|read|zap|wear|put on|use or apply)|You don't have that object|You are not wearing/u.test(top)) this.invAt = -1e9;
    }

    // ---- the inventory display
    readInventory(rows, all) {
        let cls = this.invPage?.cls ?? 'other';
        if (!this.invPage) this.invPage = { cls: 'other', items: new Map() };
        for (const r of rows) {
            const h = r.text.match(HEAD_RE);
            if (h) { cls = INV_HEADINGS[h[1]]; continue; }
            const m = r.text.match(/(?:^|\s)([a-zA-Z$#]) - (.+?)\s*$/u);
            if (m && m[1] !== '$') this.invPage.items.set(m[1], { name: m[2], cls: cls === 'other' ? guessClass(m[2]) : cls });
        }
        this.invPage.cls = cls;
        const pg = all.match(/\((\d+) of (\d+)\)/u);
        if (pg && Number(pg[1]) < Number(pg[2])) return '>';
        this.inv = this.invPage.items; this.invPage = null; this.reading = null; this.invAt = this.cmds; this.stats.inv++;
        return '\x1b';
    }

    // ---- prompts on the top line
    prompt(top) {
        const t = top;
        const p7 = this.prompt7(t);
        if (p7 != null) return p7;
        const yn = t.match(/\[([ynqa#]+)\](?: \((.)\))?$/u);
        if (yn) {
            const opts = yn[1];
            if (/Really save\?/u.test(t)) return this.saving ? 'y' : 'n';
            if (/Really quit\?/u.test(t)) return 'n';
            if (/^Die\?/u.test(t)) return this.chance(LATE_GAME_FAMILIES.has(this.mode) ? 0.03 : 0.1) ? 'y' : 'n';
            if (/Are you sure you want to pray\?/u.test(t)) return 'y';
            if (/Really attack/u.test(t)) { if (this.angerIntent) { this.angerIntent = false; return 'y'; } return this.style === 'dive' ? (this.chance(0.3) ? 'y' : 'n') : (this.chance(0.03) ? 'y' : 'n'); }
            if (/Still climb\?|no return/u.test(t)) return 'n';
            if (/eat it\?|eat one\?|eat them\?/u.test(t)) { const fresh = this.turn - (this.lastKill ?? -1e9) < 30 || /lichen|lizard/u.test(t); return this.chance(this.hungry && fresh ? 0.92 : 0.15) ? 'y' : 'n'; }
            if (/offer it\?|sacrifice/u.test(t)) return this.chance(0.8) ? 'y' : 'n';
            if (/possessions identified|attributes|vanquished|genocided|conduct|overview|dungeon overview|see your/u.test(t)) return this.pick(['y', 'n', 'n', 'q']);
            if (/Continue\?/u.test(t)) return this.chance(0.7) ? 'y' : 'n';
            if (/tutorial/iu.test(t)) return 'n';
            if (/add to the current engraving|Do you want to add/u.test(t)) return 'n';
            if (/Itemized billing\?/u.test(t)) return this.chance(0.5) ? 'y' : 'n';
            if (/Sell it\?/u.test(t)) { this.stats.sell++; return this.chance(0.8) ? 'y' : 'n'; }
            if (/Pay\?|pay/u.test(t)) { this.stats.pay++; return this.chance(0.9) ? 'y' : 'n'; }
            if (/Drink from the (?:fountain|sink)\?/u.test(t)) return this.chance(this.feat || this.mode === 'places' || this.mode === 'wizard' ? 0.9 : 0.5) ? 'y' : 'n';
            if (/into the (?:fountain|sink|pool|water|moat)\?/u.test(t)) return this.chance(this.wantDipFeature ? 0.9 : 0.3) ? 'y' : 'n';
            if (/Really (?:step|move|walk)/u.test(t)) return this.chance(this.mode === 'wizard' ? 0.85 : 0.3) ? 'y' : 'n';
            if (/really sure you want to break|Break it\?/u.test(t)) return this.chance(0.1) ? 'y' : 'n';
            if (/consultation/u.test(t)) return this.chance(0.7) ? 'y' : 'n';
            if (/Save bones|make a bones/u.test(t)) return 'n';
            if (/Force the mount to succeed\?/u.test(t)) return this.chance(0.5) ? 'y' : 'n';
            if (/Drink from|Dip it into|Sit on|Kick|Loot|open it|Open it|force|unlock it|lock it|Unlock it/u.test(t)) return this.chance(0.6) ? 'y' : 'n';
            const choices = [...opts].filter((c) => c !== '#');
            return this.chance(0.55) && choices.includes('y') ? 'y' : (choices.includes('n') ? 'n' : choices[0]);
        }
        if (/To what level do you want to teleport\?/u.test(t)) {
            // Debug mode: '?' lists every level (dungeon.c print_dungeon);
            // menu() picks the named one.
            if (this.levelName && !this.levelMenu) { this.levelMenu = this.levelName; this.levelName = null; return this.seq('?', '\n'); }
            this.levelMenu = null;
            return '\x1b';
        }
        if (/In what direction do you want to (?:dig|chop)/u.test(t)) {
            const spec = (t.match(/\[([^\]]*)\]/u) || [null, ''])[1];
            const opts = [...spec].filter((c) => /[a-z0-9<>]/u.test(c));
            if (spec.includes('>') && this.chance(0.45)) return '>';
            if (this.digDir && opts.includes(this.digDir)) return this.digDir;
            return opts.length && this.chance(0.9) ? this.pick(opts) : '\x1b';
        }
        // Object selection: "What do you want to X? [abc or ?*]"
        const sel = t.match(/\[([^\]]*)\]\s*$/u);
        if (sel && /\?\s*\[/u.test(t)) {
            const spec = sel[1].split(' or ')[0];
            const letters = [];
            for (let i = 0; i < spec.length; i++) {
                if (spec[i + 1] === '-' && spec[i + 2] && /[a-zA-Z]/u.test(spec[i]) && /[a-zA-Z]/u.test(spec[i + 2])) {
                    for (let c = spec.charCodeAt(i); c <= spec.charCodeAt(i + 2); c++) letters.push(String.fromCharCode(c));
                    i += 2;
                } else if (/[a-zA-Z$-]/u.test(spec[i])) letters.push(spec[i]);
            }
            const vm = t.match(/What do you want to ([a-z ]+?)(?: with| on| from| into)?\?/u);
            if (this.intent?.letters?.length) {
                const L = this.intent.letters.shift();
                if (!this.intent.letters.length) this.intent = null;
                if (vm) this.verb(vm[1]);
                return L;
            }
            this.intent = null;
            if (/write with\?/u.test(t)) return letters.includes('-') && this.chance(0.85) ? '-' : (letters.length ? this.pick(letters) : '-');
            if (!letters.length) return '\x1b';
            if (/eat\?/u.test(t)) this.stats.eat++;
            if (vm) this.verb(vm[1]);
            return this.chance(0.92) ? this.pick(letters) : '\x1b';
        }
        this.intent = null;
        if (/In what direction\??/u.test(t)) {
            if (this.target) { const k = this.target; this.target = null; return k; }
            if (this.monDir && this.chance(0.75)) return this.monDir;
            return this.weighted([[this.randDir(), 8], ['.', 1], ['<', 0.15], ['>', 0.3]]);
        }
        if (/write in the dust here\?|engrave here\?|burn into the floor here\?|melt into the|write in the frost|scrawl on the|graffiti on|engrave in the|write in the/u.test(t)) {
            this.queue.push(...(this.chance(0.85) ? 'Elbereth' : this.pick(['ad aerarium', 'x', 'Vlad was here', 'HELP'])), '\n');
            return this.queue.shift();
        }
        if (/Call (a|an|the) |What do you want to (call|name)|Name (a|an|the)|What do you want to name/u.test(t)) {
            if (this.chance(this.mode === 'items' ? 0.85 : 0.3)) { this.queue.push(...this.pick(['foo', 'useful', 'junk', 'x', 'heal', 'bad', 'Fluffy']), '\n'); return this.queue.shift(); }
            return '\x1b';
        }
        if (/For what do you wish\?/u.test(t)) {
            this.stats.wish++;
            const w = this.wishText || this.pick(['blessed scroll of enchant armor', 'potion of healing', 'magic marker', '2 blessed scrolls of genocide']);
            this.wishText = null;
            this.queue.push(...w, '\n'); return this.queue.shift();
        }
        if (/Create what kind of monster\?/u.test(t)) {
            const w = this.createText || this.pick(['newt', 'jackal', 'tame kitten']);
            this.createText = null;
            this.queue.push(...w, '\n'); return this.queue.shift();
        }
        if (/To what experience level do you want to be set\?/u.test(t)) { this.queue.push(...String(this.levelchangeN || this.rng.range(3, 12)), '\n'); return this.queue.shift(); }
        if (/What do you want to genocide|What class of monsters/u.test(t)) { this.queue.push(...this.pick(['soldier ant', 'L', 'master mind flayer']), '\n'); return this.queue.shift(); }
        if (/How much will you offer|How many|How much/u.test(t)) { this.queue.push(...String(this.rng.range(1, 30)), '\n'); return this.queue.shift(); }
        if (/^#/u.test(t)) return '\n';
        if (/Count: \d+/u.test(t)) return 's';
        return this.weighted([['\x1b', 8], ['\n', 1], [' ', 1]]);
    }

    // ---- menus
    menu(rows, all) {
        const m7 = this.menu7(rows, all);
        if (m7 != null) return m7;
        const items = [];
        for (const r of rows) {
            const m = r.text.match(/(?:^|\s)([a-zA-Z]) - /u);
            if (m) items.push(m[1]);
        }
        if (this.levelMenu && /Level teleport to where|\w+: \d+/u.test(all)) {
            const name = this.levelMenu;
            for (const r of rows) {
                const m = r.text.match(new RegExp(`(?:^|\\s)([a-zA-Z]) - .*\\b${name}: -?\\d+`, 'u'));
                if (m) { this.levelMenu = null; this.stats.levelport++; return m[1]; }
            }
            const pg = all.match(/\((\d+) of (\d+)\)/u);
            if (pg && Number(pg[1]) < Number(pg[2])) return '>';
            this.levelMenu = null;
            return '\x1b';
        }
        if (/Choose which spell/u.test(all) && items.length) {
            // Spell menu rows: "a - force bolt   1   attack   0%  100%".
            const spells = [];
            for (const r of rows) {
                const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+?)\s+(\d+)\s+[a-z]+(?: [a-z]+)?\s+(\d+)%/u);
                if (m) spells.push({ letter: m[1], name: m[2].trim(), level: Number(m[3]), fail: Number(m[4]) });
            }
            this.stats.cast++;
            const ok = spells.filter((s) => s.level * 5 <= this.pw);
            if (!spells.length) return this.chance(0.9) ? items[0] : '\x1b';
            if (!ok.length) return this.chance(0.15) ? this.pick(spells).letter : '\x1b';
            const sp = this.chance(0.7) ? this.pick(ok) : ok.reduce((a, b) => (a.fail <= b.fail ? a : b));
            if (/healing|cure|restore|stone to flesh/u.test(sp.name)) this.target = this.chance(0.7) ? '.' : null;
            return sp.letter;
        }
        if (/What do you want to \w+\?/u.test(all) && items.length) {
            if (this.intent?.letters?.length) { const L = this.intent.letters.shift(); if (!this.intent.letters.length) this.intent = null; if (items.includes(L)) return L; }
            return this.chance(0.9) ? this.pick(items) : '\x1b';
        }
        if (/Pick up what\?|Take out what\?|Put in what\?|What would you like to drop\?|Drop what/u.test(all) && items.length) {
            this.stats.pickup++;
            if ((this.mode === 'items' || this.mode === 'shops') && /Pick up what\?/u.test(all) && this.chance(0.35)) return this.seq(this.pick(['.', ',']), '\n');
            const n = this.rng.range(1, Math.min(3, items.length));
            for (let i = 0; i < n; i++) this.queue.push(this.pick(items));
            this.queue.push('\n');
            return this.queue.shift();
        }
        if (/Do what with|What would you like to do|loot|Loot|What do you want to (?:name|call)|What would you like to/u.test(all) && items.length && this.chance(this.mode === 'items' ? 0.85 : 0.7)) {
            this.queue.push(this.pick(items), '\n');
            return this.queue.shift();
        }
        if (items.length && this.chance(0.15)) { this.queue.push(this.pick(items), '\n'); return this.queue.shift(); }
        if (/\((\d+) of (\d+)\)/u.test(all) && this.chance(0.3)) return '>';
        return this.weighted([['\x1b', 7], ['\n', 2], [' ', 1]]);
    }

    // ---- the command prompt
    status(rows) {
        const st = rows.slice(21).map((r) => r.text).join('\n');
        const hp = st.match(/HP:(\d+)\((\d+)\)/u);
        const dl = st.match(/Dlvl:(\d+)/u) || st.match(/(Home|Fort Ludios|Plane|Astral|Sanctum|End Game) ?(\d*)/u) || st.match(/^(Fire|Water|Air|Earth)(?= +\$)/mu);
        const t = st.match(/T:(\d+)/u);
        const pw = st.match(/Pw:(\d+)\((\d+)\)/u);
        const gold = st.match(/\$:(\d+)/u);
        return {
            hp: hp ? Number(hp[1]) : null, hpmax: hp ? Number(hp[2]) : null,
            dlvl: dl ? dl[0] : null, dnum: st.match(/Dlvl:(\d+)/u) ? Number(st.match(/Dlvl:(\d+)/u)[1]) : null,
            turn: t ? Number(t[1]) : null, pw: pw ? Number(pw[1]) : 0, pwmax: pw ? Number(pw[2]) : 0, gold: gold ? Number(gold[1]) : 0,
            hunger: (st.match(/\b(Satiated|Hungry|Weak|Fainting|Fainted)\b/u) || [null, null])[1],
            burdened: /\b(Burdened|Stressed|Strained|Overtaxed|Overloaded)\b/u.test(st),
        };
    }
    cell(rows, x, y) { const r = rows[y]; if (!r || x < 0 || x >= 80) return { ch: ' ', dec: false }; return { ch: r.ch[x] ?? ' ', dec: r.dc[x] ?? false }; }
    isWall(c) { return c.dec ? /[lqkxmjntuvw]/u.test(c.ch) : /[|-]/u.test(c.ch); }
    isWalkable(c) { return c.dec ? c.ch === '~' || c.ch === 'a' : /[.#<>_{}^"]/u.test(c.ch); }
    findMap(rows, re) {
        const out = [];
        for (let y = 1; y <= 21; y++) for (let x = 0; x < 80; x++) { const c = this.cell(rows, x, y); if (!c.dec && re.test(c.ch)) out.push([x, y]); }
        return out;
    }
    // Known walkable cells and exploration frontier from the screen map.
    // Boulders are left out: travel will not push them either.
    walkable(c) {
        if (c.dec) return c.ch === '~' || c.ch === 'a' || c.ch === '{' || c.ch === 'y' || c.ch === 'z';
        return /[.#<>_{}^"%)[?/=!(*$+A-Za-z@&;:'\\]/u.test(c.ch);
    }
    // An open door looks like a wall segment: '|' within a horizontal wall,
    // '-' within a vertical one (or any plain '|'/'-' among DEC walls).
    openDoorAt(rows, x, y) {
        const c = this.cell(rows, x, y);
        if (c.dec || (c.ch !== '|' && c.ch !== '-')) return false;
        const l = this.cell(rows, x - 1, y); const r = this.cell(rows, x + 1, y); const u = this.cell(rows, x, y - 1); const d = this.cell(rows, x, y + 1);
        if ([l, r, u, d].some((n) => n.dec && /[lqkxmjntuvw]/u.test(n.ch))) return true;
        if (c.ch === '|') return l.ch === '-' && r.ch === '-' && !l.dec && !r.dec;
        return u.ch === '|' && d.ch === '|' && !u.dec && !d.dec;
    }
    mapInfo(rows, hx, hy) {
        const W = 80; const H = 22;
        const walk = (x, y) => y >= 1 && y <= 21 && x >= 0 && x < W && (x === hx && y === hy ? true : this.walkable(this.cell(rows, x, y)) || this.openDoorAt(rows, x, y));
        const blank = (x, y) => y >= 1 && y <= 21 && x >= 0 && x < W && this.cell(rows, x, y).ch === ' ';
        // An intact door (open; closed ones are entered only straight on)
        // cannot be entered or left diagonally.
        const door = (x, y) => { const c = this.cell(rows, x, y); return c.dec ? c.ch === 'a' : c.ch === '+' || this.openDoorAt(rows, x, y); };
        // BFS from the hero over walkable cells.
        const dist = new Int32Array(W * H).fill(-1);
        const q = [[hx, hy]]; dist[hy * W + hx] = 0;
        for (let qi = 0; qi < q.length; qi++) {
            const [x, y] = q[qi];
            for (const [dx, dy] of DIRS8) {
                const nx = x + dx; const ny = y + dy;
                if (!walk(nx, ny) || dist[ny * W + nx] >= 0) continue;
                if (dx && dy && (door(x, y) || door(nx, ny))) continue;
                dist[ny * W + nx] = dist[y * W + x] + 1; q.push([nx, ny]);
            }
        }
        const frontier = [];
        for (const [x, y] of q) {
            if (x === hx && y === hy) continue;
            if (this.visited.has(`${x},${y}`)) continue;
            const c = this.cell(rows, x, y);
            let nb = 0; let bl = 0; let blo = 0;
            for (const [dx, dy] of DIRS8) { if (walk(x + dx, y + dy)) nb++; if (blank(x + dx, y + dy)) { bl++; if (!dx || !dy) blo++; } }
            const corr = this.isCorr(c);
            // A corridor square not yet stood on beside unexplored space (its
            // other neighbours were never in view), or a doorway or dark
            // floor with unexplored space straight beside it.
            if ((corr && bl) || (!corr && blo)) frontier.push([x, y, dist[y * W + x]]);
        }
        frontier.sort((a, b) => a[2] - b[2]);
        return { frontier, dist, q, door };
    }
    // Travel to a map position by moving the getpos cursor from the hero.
    travelPos(hx, hy, tx, ty) {
        this.stats.travel++; this.estTurns += Math.ceil(Math.max(Math.abs(tx - hx), Math.abs(ty - hy)) / 2);
        const keys = ['_', '@'];
        let dx = tx - hx; let dy = ty - hy;
        while (dx || dy) {
            const sx = Math.sign(dx); const sy = Math.sign(dy);
            const big = Math.min(Math.abs(dx) || 99, Math.abs(dy) || 99) >= 8 || (!sy && Math.abs(dx) >= 8) || (!sx && Math.abs(dy) >= 8);
            const k = this.dirKey(sx, sy);
            const n = big ? 8 : 1;
            keys.push(big ? k.toUpperCase() : k);
            dx -= sx * n; dy -= sy * n;
        }
        keys.push(this.chance(0.85) ? '.' : this.pick([',', ';', ':']));
        this.travelGoal = [tx, ty];
        return this.seq(...keys);
    }
    stepToward(info, hx, hy, tx, ty) {
        // First step of a shortest path: walk back from the target.
        const W = 80; let x = tx; let y = ty;
        if (info.dist[y * W + x] < 0) return null;
        while (info.dist[y * W + x] > 1) {
            let moved = false;
            for (const [dx, dy] of DIRS8) {
                const nx = x + dx; const ny = y + dy;
                if (nx < 0 || nx >= W || ny < 1 || ny > 21) continue;
                if (dx && dy && (info.door(x, y) || info.door(nx, ny))) continue;
                if (info.dist[ny * W + nx] === info.dist[y * W + x] - 1) { x = nx; y = ny; moved = true; break; }
            }
            if (!moved) return null;
        }
        return this.dirKey(x - hx, y - hy);
    }
    goTo(info, hx, hy, tx, ty) {
        const d = Math.max(Math.abs(tx - hx), Math.abs(ty - hy));
        if (d <= 2 || this.numpad) { const k = this.stepToward(info, hx, hy, tx, ty); if (k) return k; }
        return this.travelPos(hx, hy, tx, ty);
    }
    adjacentGlyph(rows, hx, hy, re) {
        const out = [];
        for (const [dx, dy] of DIRS8) { const c = this.cell(rows, hx + dx, hy + dy); if (!c.dec && re.test(c.ch) && hy + dy >= 1 && hy + dy <= 21) out.push([dx, dy]); }
        return out;
    }
    // How long to stay on a level before heading for the stairs.
    pickLevelTarget(s) {
        const dive = this.style === 'dive';
        const d = s.dnum || 1;
        switch (this.mode) {
        case 'shops': return d <= 1 ? this.rng.range(30, 90) : this.shopsSeen ? this.rng.range(80, 200) : this.rng.range(250, 420);
        case 'places':
            if (this.opts.target === 'mines') {
                if (this.inMines) return this.minesDepth >= 3 && this.minesDepth <= 4 ? this.rng.range(250, 450) : this.rng.range(60, 160);
                return d <= 1 ? this.rng.range(30, 90) : this.rng.range(50, 130);
            }
            return d <= 3 ? this.rng.range(40, 110) : this.rng.range(150, 320);
        case 'wizard': return this.rng.range(120, 320);
        case 'items': return this.rng.range(120, 320);
        default: return dive ? this.rng.range(15, 70) : this.rng.range(90, 300);
        }
    }
    onNewLevel(s, prev, now) {
        if (this.inMines && now > prev) { this.minesDepth++; this.stats.mines++; }
        else if (this.inMines && now < prev) { this.minesDepth--; if (this.minesDepth <= 0) { this.inMines = false; this.minesDepth = 0; } }
        if (this.inSokoban && now > prev) this.inSokoban = false;
        if (this.inSokoban && now < prev) this.stats.sokoban++;
        if (this.mode === 'places' || this.mode === 'wizard') {
            // Look at the staircase we arrived on (answer read in observe()).
            if (now !== prev && !this.inMines && this.chance(0.9)) { this.arrivalLook = now > prev ? 'down' : 'up'; return ':'; }
            if (this.chance(0.25)) return this.ext('overview');
        }
        return null;
    }

    command(rows, hx, hy, top) {
        this.stats.cmd++;
        this.cmds++;
        this.target = null; this.intent = null; this.wantDipFeature = false;
        this.estTurns += 1;
        const s = this.status(rows);
        this.pw = s.pw; this.pwmax = s.pwmax; this.gold = s.gold;
        let arrival = null;
        if (s.dlvl !== this.level) {
            let prev = 0; let now = 0;
            if (this.level !== null && s.dlvl !== null) {
                prev = Number(String(this.level).match(/\d+/u)?.[0] ?? 0); now = Number(String(s.dlvl).match(/\d+/u)?.[0] ?? 0);
                if (now > prev) this.stats.descend++; else if (now < prev) this.stats.ascend++;
            }
            const was = this.level;
            this.prevMem = this.levelMem.get(was) ?? null; this.prevDnum = prev; this.arrivalLook = null; this.backUp = false;
            this.level = s.dlvl; this.levelCmds = 0; this.down = null; this.up = null; this.visited = new Set(); this.travelGoal = null;
            this.feat = null; this.featDone = new Set(); this.shop = null; this.searched = new Set(); this.searchGoal = null;
            this.petPos = null; // found again beside the hero if it came along
            this.stats.maxDlvl = Math.max(this.stats.maxDlvl, s.dnum || 0);
            if (was !== null) arrival = this.onNewLevel(s, prev, now);
            this.levelTarget = this.pickLevelTarget(s);
        }
        this.levelCmds++;
        if (this.pendingTag && this.cmds > (this.pendingAt ?? 0)) this.pendingTag = null;
        if (this.arrivalLook && this.levelCmds > 2) this.arrivalLook = null;
        this.visited.add(`${hx},${hy}`);
        const pos = `${hx},${hy}`;
        if (pos === this.lastPos) this.stuck++; else this.stuck = 0;
        if (this.shopPending) {
            this.shopPending = false;
            if (!this.shop) { this.shop = { entry: pos, outside: this.lastPos, cmdsIn: 0, plan: this.rng.range(40, 160), leaving: false }; this.stats.shop++; this.shopsSeen++; this.shopFound = this.level; }
        }
        this.prevPos = this.lastPos; this.lastPos = pos;
        const downs = this.findMap(rows, />/u); const ups = this.findMap(rows, /</u);
        if (downs.length) this.down = downs[0];
        if (ups.length) this.up = ups[0];
        const mem = this.levelMem.get(this.level) ?? { downs: new Set(), downsTaken: new Set(), upsTaken: new Set(), arrivedAt: pos, tries: new Map(), bad: new Set(), ups: new Set() };
        this.levelMem.set(this.level, mem);
        for (const [x, y] of downs) mem.downs.add(`${x},${y}`);
        for (const [x, y] of ups) mem.ups.add(`${x},${y}`);
        // Stairs stay known under the hero and under objects.
        const knownDowns = [...mem.downs].map((k) => k.split(',').map(Number));
        const knownUps = [...mem.ups].map((k) => k.split(',').map(Number));
        if (this.findMap(rows, /\{/u).length >= 3 && !this.inMines) this.oracleDlvl = this.level;
        if (this.travelGoal) {
            if (this.travelGoal[0] === hx && this.travelGoal[1] === hy) { this.travelGoal = null; this.goalTries = 0; }
            else if (++this.goalTries >= 3) { this.visited.add(`${this.travelGoal[0]},${this.travelGoal[1]}`); this.travelGoal = null; this.goalTries = 0; }
        }
        this.why = 'cmd';

        // End of this segment's budget.
        if (this.sent >= this.budget) {
            if (this.end === 'save') { this.saving = true; this.stats.save++; return 'S'; }
            return { stop: 'budget' };
        }
        if (arrival) { this.why = 'arrival'; return arrival; }
        const turn = s.turn ?? this.estTurns;
        this.turn = turn;
        const canPray = turn - this.lastPrayTurn > 1000 && turn > 110;
        if (this.noFood && this.cmds - this.noFoodAt > 60) this.noFood = false;
        const dive = this.style === 'dive';
        const shopNear = this.mode === 'shops' && this.shop;
        // A move into a monster that swapped places marks its glyph as a pet
        // for a while; a refused diagonal move rules out diagonals briefly.
        this.trackPet(rows, hx, hy, top);
        if (/You can't move diagonally/u.test(top)) this.noDiagUntil = this.cmds + 4;
        const noDiag = this.cmds < (this.noDiagUntil ?? 0);
        const isPet = (x, y) => this.petPos && this.petPos[0] === x && this.petPos[1] === y;
        const adj = [];
        for (const [dx, dy] of DIRS8) {
            const c = this.cell(rows, hx + dx, hy + dy);
            if (noDiag && dx && dy) continue;
            if (isPet(hx + dx, hy + dy)) continue;
            // Batch 8: a monster C asked "Really attack?" about is left alone for a while.
            if (this.peacefulAt && (this.peacefulAt.get(`${this.level}:${hx + dx},${hy + dy}`) ?? -1) > this.cmds) continue;
            if (!c.dec && MONSTER_RE.test(c.ch) && hy + dy >= 1 && hy + dy <= 21 && !(shopNear && c.ch === '@')) adj.push([dx, dy]);
        }
        if (/You kill |You destroy /u.test(top)) this.lastKill = turn;
        this.monDir = null;
        for (const [dx, dy] of DIRS8) {
            for (let r = 1; r <= 7; r++) {
                const c = this.cell(rows, hx + dx * r, hy + dy * r);
                if (c.dec || this.isWall(c) || c.ch === ' ' || hy + dy * r < 1 || hy + dy * r > 21) break;
                if (MONSTER_RE.test(c.ch) && !/[dfuC@&]/u.test(c.ch)) { this.monDir = this.dirKey(dx, dy); break; }
            }
            if (this.monDir) break;
        }
        // Hurt while standing on Elbereth: it is scuffed or ignored.
        if (this.elbereth === pos && s.hp != null && this.lastHp != null && s.hp < this.lastHp) this.elbereth = null;
        this.lastHp = s.hp;
        const onElbereth = this.elbereth === pos;
        // Emergencies (explore style only: dive keeps fighting to die deep).
        if (!dive && s.hp != null && (s.hp < 5 || s.hp * 7 < s.hpmax)) {
            if (canPray && this.chance(0.9)) { this.why = 'pray-hp'; return this.pray(); }
            if (this.healer && s.pw >= 5 && this.chance(0.7)) { this.target = '.'; this.why = 'heal'; return 'Z'; }
            if (adj.length && !onElbereth && this.chance(0.6)) { this.stats.use++; this.elbereth = pos; this.why = 'elbereth'; return 'E'; }
            if (!adj.length || onElbereth) { this.why = 'rest-low'; return this.seq(...this.count(this.pick([10, 20]), 's')); }
            const r = this.weighted([['quaff', 2], ['flee', 2], ['fight', 4]]);
            if (r === 'quaff') { this.stats.use++; const k = this.useClass('potion', 'q'); if (k) return k; return 'q'; }
            if (r === 'flee' && this.up) return this.travelTo('<');
        } else if (!dive && s.hp != null && s.hp * 3 < s.hpmax && adj.length >= 1 && !onElbereth && this.chance(0.8)) {
            this.stats.use++; this.elbereth = pos; this.why = 'elbereth'; return 'E';
        } else if (!dive && s.hp != null && s.hp * 2 < s.hpmax && adj.length >= 1 && !onElbereth && this.chance(0.5)) {
            this.stats.use++; this.elbereth = pos; this.why = 'elbereth'; return 'E';
        }
        const hungry = s.hunger === 'Hungry' || s.hunger === 'Weak' || s.hunger === 'Fainting';
        this.hungry = hungry; this.satiated = s.hunger === 'Satiated';
        if (s.hunger === 'Weak' || s.hunger === 'Fainting') {
            if ((canPray || (s.hunger === 'Fainting' && this.chance(0.1))) && !dive && this.chance(0.85)) { this.why = 'pray-food'; return this.pray(); }
        }
        const freshKill = turn - (this.lastKill ?? -1e9) < 30;
        if (hungry && /You see here .*corpse|There is .*corpse here|There are several objects here/u.test(top) && (freshKill || /lichen|lizard/u.test(top)) && this.chance(0.9)) { this.stats.eat++; this.why = 'eat-floor'; return 'e'; }
        if (hungry && !this.noFood && this.chance(s.hunger === 'Hungry' ? 0.15 : 0.4)) { this.stats.eat++; this.eatInv = true; this.why = 'eat-inv'; return 'e'; }
        if (/You don't have anything to eat/u.test(top)) { this.noFood = true; this.noFoodAt = this.cmds; }
        // Start-of-game plans run before ordinary play.
        // A step that finishes without a key hands over to the next one at
        // once, so ordinary play does not move the hero between steps.
        for (let i = 0; i < 6 && this.agenda.length; i++) {
            const before = this.agenda.length;
            const k = this.runAgenda(rows, hx, hy, top);
            if (k) { this.why = `agenda ${this.agenda[0]?.k ?? ''}`; return k; }
            if (this.agenda.length === before) break;
        }
        if (onElbereth && s.hp != null && s.hp * 5 < s.hpmax * 4 && this.chance(0.85)) { this.why = 'rest-elbereth'; return this.seq(...this.count(this.pick([5, 10, 20]), 's')); }
        // Keep the inventory list fresh enough to choose items by kind.
        if (this.cmds - this.invAt > (this.shop ? 12 : this.mode === 'items' ? 25 : 45) && !adj.length && this.chance(0.5)) { this.reading = 'inv'; this.why = 'inv'; return 'i'; }
        if (adj.length && this.chance(0.92)) {
            const [dx, dy] = this.pick(adj);
            this.lastFight = [hx + dx, hy + dy];
            this.stats.fight++;
            const k = this.dirKey(dx, dy);
            const ch = this.cell(rows, hx + dx, hy + dy).ch;
            if (this.caster && s.pw >= 5 && !/[dfu@]/u.test(ch) && this.chance(this.mode === 'magic' ? 0.5 : 0.35)) { this.target = k; this.why = 'cast'; return 'Z'; }
            if (!/[dfuC@&]/u.test(ch) && !/swap places|in the way/u.test(top) && this.chance(0.1)) { this.queue.push(k); return 'F'; }
            return k;
        }
        if (!dive && !adj.length && s.hp != null && s.hp * 5 < s.hpmax * 3 && this.chance(s.hp * 2 < s.hpmax ? 0.7 : 0.25)) { this.why = 'rest'; return this.seq(...this.count(this.pick([10, 20, 20, 30]), 's')); }
        const info = this.mapInfo(rows, hx, hy);
        // Family behaviour.
        const fam = this.modeAction(rows, hx, hy, top, s, info, canPray);
        if (fam) return fam;
        // Objects underfoot.
        const pickP = s.burdened ? 0.05 : this.mode === 'items' || this.mode === 'shops' ? 0.85 : dive ? 0.25 : 0.55;
        if (/You see here|There are several objects here|There are many objects here|There is .* here\./u.test(top) && !/corpse|boulder/u.test(top) && this.chance(pickP)) {
            this.stats.pickup++;
            return ',';
        }
        // Hungry: walk to a visible corpse or food item.
        if (hungry && freshKill) {
            const foods = this.findMap(rows, /%/u).filter(([x, y]) => info.dist[y * 80 + x] > 0 && info.dist[y * 80 + x] <= 4);
            if (foods.length && this.chance(0.8)) {
                foods.sort((a, b) => info.dist[a[1] * 80 + a[0]] - info.dist[b[1] * 80 + b[0]]);
                const [fx, fy] = foods[0];
                if (info.dist[fy * 80 + fx] > 3 && !this.numpad && this.chance(0.5)) return this.travelPos(hx, hy, fx, fy);
                const k = this.stepToward(info, hx, hy, fx, fy);
                if (k) return k;
            }
        }
        // Travel interrupted by the pet: travel again (the cursor starts on
        // the previous destination).
        if (/You stop\. .* is in (?:the|your) way/u.test(top) && this.travelGoal && this.chance(0.8)) { this.why = 'retravel'; return this.seq('_', '.'); }
        // Doors in the way.
        const doorDirs = DIRS8.filter(([dx, dy]) => (!dx || !dy) && this.cell(rows, hx + dx, hy + dy).ch === '+' && !this.cell(rows, hx + dx, hy + dy).dec);
        if (/This door is locked|door is locked/u.test(top) && doorDirs.length && this.chance(0.8)) { this.why = 'kick'; return this.seq('\x04', this.dirKey(...this.pick(doorDirs))); }
        if ((/door is closed|You can't move diagonally/u.test(top) || this.stuck > 2) && doorDirs.length && this.chance(0.85)) { this.why = 'open'; return this.seq('o', this.dirKey(...this.pick(doorDirs))); }
        if (this.stuck > 6) {
            this.stuck = 0; this.noTravelUntil = this.cmds + 8;
            if (this.travelGoal) this.visited.add(`${this.travelGoal[0]},${this.travelGoal[1]}`);
            this.why = 'stuck';
            return this.weighted([[this.randDir(), 4], [this.count(this.rng.range(5, 15), 's'), 3], [this.runKey(...this.pick(DIRS8)), 2]]);
        }
        const noTravel = this.cmds < (this.noTravelUntil ?? 0);
        // Leaving the level: the stairs to take.
        const stairs = this.chooseStairs(knownDowns, knownUps, mem, hx, hy, s, info);
        if (stairs) {
            const [sx, sy, sym] = stairs;
            if (sx === hx && sy === hy) { (sym === '>' ? mem.downsTaken : mem.upsTaken).add(`${sx},${sy}`); this.why = `stairs ${sym}`; return sym; }
            if (!noTravel) { this.why = `to stairs ${sym} lc=${this.levelCmds} lt=${this.levelTarget} fr=${info.frontier.length}`; return this.goTo(info, hx, hy, sx, sy); }
        }
        const fr = info.frontier;
        // Time to leave but no way down seen: explore the frontier, then
        // search dead ends and walls with nothing beyond them.
        const reachDown = knownDowns.some(([x, y]) => info.dist[y * 80 + x] >= 0 && !mem.bad.has(`${x},${y}`));
        if (this.levelCmds > this.levelTarget && !reachDown && !noTravel && !this.shop) {
            // Stairs under an object are not drawn, but travel's '>' still
            // finds them once seen (getpos.c gather_symbol).
            if (this.blindDownAt === this.cmds - 1 && this.chance(0.9)) { this.why = 'blind-down'; return '>'; }
            if (this.cmds - (this.blindDownAt ?? -1e9) > 30) { this.blindDownAt = this.cmds; this.why = 'blind-travel'; return this.seq('_', '>', '.'); }
            if (fr.length && this.chance(0.85)) {
                const [tx, ty] = fr[Math.min(fr.length - 1, this.chance(0.8) ? 0 : this.rng.int(3))];
                this.why = 'seek-frontier';
                return this.goTo(info, hx, hy, tx, ty);
            }
            if (this.chance(0.9)) { const k = this.searchSpot(rows, info, hx, hy); if (k) return k; }
        }
        // Shops and places explore first: they need to see whole levels.
        const focus = (this.mode === 'shops' && (s.dnum ?? 1) >= 2) || this.mode === 'places';
        this.emptyFr = fr.length ? 0 : (this.emptyFr ?? 0) + 1;
        if (focus && this.emptyFr >= 5 && this.levelCmds >= 60 && !noTravel) {
            // Nothing left to explore: a shop-less level is done; a Mines
            // branch level with one known way down hides the other.
            const shopHere = this.mode === 'shops' && this.shopHeard === this.level && this.shopFound !== this.level && this.levelCmds < 700;
            if (shopHere && this.chance(0.8)) { const k = this.searchSpot(rows, info, hx, hy); if (k) return k; }
            if (this.mode === 'shops' && !this.shop && this.down && !shopHere) this.levelTarget = Math.min(this.levelTarget, this.levelCmds);
            else if (this.wantBranch(s) && mem.downs.size < 2 && this.chance(0.6)) { const k = this.searchSpot(rows, info, hx, hy); if (k) return k; }
        }
        const a = this.weighted([
            ['explore', fr.length && !noTravel ? (this.numpad ? 0 : focus ? 150 : 30) : 0], ['travelx', noTravel ? 0 : dive ? 10 : 12], ['traveld', fr.length ? 3 : 8], ['travelo', dive ? 1 : 4], ['travel_', this.travelGoal ? 6 : 1],
            ['run', 16], ['walk', focus && this.numpad && fr.length ? 120 : 10], ['countwalk', 5], ['search', fr.length ? (dive ? 2 : 5) : 14],
            ['use', dive ? 2 : this.mode === 'items' ? 14 : 7], ['misc', 3], ['up', s.dnum > 1 && !dive && this.mode !== 'places' ? 0.8 : 0], ['down', this.down && dive ? 30 : 0],
        ]);
        const toward = () => {
            if (fr.length) {
                const [tx, ty] = fr[Math.min(fr.length - 1, this.rng.int(3))];
                const k = this.stepToward(info, hx, hy, tx, ty);
                if (k) return VI[k] || NUM[k];
            }
            return this.pick(DIRS8);
        };
        this.why = a;
        switch (a) {
        case 'explore': {
            const [tx, ty] = fr[Math.min(fr.length - 1, this.chance(0.7) ? 0 : this.rng.int(4))];
            if (Math.max(Math.abs(tx - hx), Math.abs(ty - hy)) <= 2) { const k = this.stepToward(info, hx, hy, tx, ty); if (k) return k; }
            return this.travelPos(hx, hy, tx, ty);
        }
        case 'down': return this.travelTo('>');
        case 'travelx': return this.travelX();
        case 'traveld': this.stats.travel++; return this.seq('_', ...(this.chance(0.2) ? 'D' : 'd'.repeat(this.rng.range(1, 3))), '.');
        case 'travelo': this.stats.travel++; return this.seq('_', ...'o'.repeat(this.rng.range(1, 2)), '.');
        case 'travel_': this.stats.travel++; return this.seq('_', this.pick(['.', '.', ',', ';', ':']));
        case 'run': {
            this.stats.run++;
            const d = toward();
            return this.runKeySeq(d);
        }
        case 'walk': {
            const d = toward();
            return this.dirKey(d[0] || 0, d[1] || 0) || this.randDir();
        }
        case 'countwalk': {
            const d = toward();
            const k = this.dirKey(d[0] || 0, d[1] || 0) || this.randDir();
            return this.seq(...this.count(this.rng.range(2, 9), k));
        }
        case 'search': this.stats.search++; return this.seq(...this.count(this.pick([5, 10, 10, 15, 20, 30]), 's'));
        case 'up': this.wantUp = true; this.levelTarget = this.levelCmds; return this.travelTo('<');
        case 'use': return this.useItem(rows, hx, hy);
        default: return this.misc();
        }
    }

    // Follow the pet: its glyph beside the hero at the start, or after a
    // swap; then the same glyph nearest its last position.
    trackPet(rows, hx, hy, top) {
        const near = (x0, y0, r) => {
            let best = null; let bd = 99;
            for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
                const x = x0 + dx; const y = y0 + dy;
                if (y < 1 || y > 21 || (x === hx && y === hy)) continue;
                const c = this.cell(rows, x, y);
                if (c.dec || c.ch !== this.petChar) continue;
                const d = Math.max(Math.abs(dx), Math.abs(dy)) + Math.max(Math.abs(x - hx), Math.abs(y - hy)) / 10;
                if (d < bd) { bd = d; best = [x, y]; }
            }
            return best;
        };
        if (!this.petChar && this.cmds <= 2) {
            const p = this.adjacentGlyph(rows, hx, hy, /[dfu]/u);
            if (p.length) { this.petChar = this.cell(rows, hx + p[0][0], hy + p[0][1]).ch; this.petPos = [hx + p[0][0], hy + p[0][1]]; }
        }
        if (!this.petChar) return;
        if (!this.petPos && this.levelCmds <= 2) { const p = near(hx, hy, 1); if (p) { this.petPos = p; this.petLost = 0; return; } }
        if (/You swap places with|is in the way|You displace/u.test(top)) { const p = near(hx, hy, 1); if (p) { this.petPos = p; this.petLost = 0; return; } }
        if (this.petPos) {
            const p = near(this.petPos[0], this.petPos[1], 3);
            if (p) { this.petPos = p; this.petLost = 0; } else if (++this.petLost > 5) this.petPos = null;
        }
    }
    isCorr(c) { return c.dec ? c.ch === 'a' : c.ch === '#'; }
    // Where hidden passages may be: corridor dead ends first, then room
    // floor beside a wall with the most unexplored space behind it.
    searchSpot(rows, info, hx, hy) {
        const W = 80;
        const g = this.searchGoal;
        if (g && (g.tries++ > 6 || this.searched.has(`${g.x},${g.y}`))) { this.searched.add(`${g.x},${g.y}`); this.searchGoal = null; }
        let best = this.searchGoal ? [this.searchGoal.x, this.searchGoal.y] : null; let bestScore = best ? 1e9 : -1e9;
        for (const [x, y] of best ? [] : info.q) {
            if (this.searched.has(`${x},${y}`)) continue;
            const c = this.cell(rows, x, y);
            const d = info.dist[y * W + x];
            let score = null;
            if (this.isCorr(c)) {
                let nb = 0;
                for (const [dx, dy] of DIRS8) if (this.walkable(this.cell(rows, x + dx, y + dy))) nb++;
                if (nb <= 1) score = 100 - d / 2;
            } else {
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    if (!this.isWall(this.cell(rows, x + dx, y + dy))) continue;
                    let ext = 0;
                    for (let k = 2; k <= 14; k++) {
                        const nx = x + k * dx; const ny = y + k * dy;
                        if (nx < 1 || nx > 78 || ny < 2 || ny > 20 || this.cell(rows, nx, ny).ch !== ' ') break;
                        ext++;
                    }
                    if (ext >= 4) score = Math.max(score ?? -1e9, ext * 3 - d / 3);
                }
            }
            if (score != null) { score += this.rng.next() * 4; if (score > bestScore) { bestScore = score; best = [x, y]; } }
        }
        if (!best) return null;
        const [tx, ty] = best;
        if (!this.searchGoal) this.searchGoal = { x: tx, y: ty, tries: 0 };
        if (tx === hx && ty === hy) {
            this.searchGoal = null;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.searched.add(`${tx + dx},${ty + dy}`);
            this.stats.search++; this.why = 'search-spot';
            return this.seq(...this.count(this.pick([10, 15, 15, 20]), 's'));
        }
        this.why = 'to-search-spot';
        return this.goTo(info, hx, hy, tx, ty);
    }

    // Which staircase to take now, if it is time to leave: [x, y, '<'|'>'].
    chooseStairs(downs0, ups0, mem, hx, hy, s, info) {
        const pick = this.chooseStairs0(downs0, ups0, mem, hx, hy, s, info);
        // A staircase travel cannot reach (a boulder, a closed region) is
        // given up after a few tries.
        if (pick && !(pick[0] === hx && pick[1] === hy)) {
            const k = `${pick[0]},${pick[1]}`;
            mem.tries.set(k, (mem.tries.get(k) ?? 0) + 1);
            if (mem.tries.get(k) > 5) { mem.bad.add(k); return null; }
        }
        return pick;
    }
    chooseStairs0(downs0, ups0, mem, hx, hy, s, info) {
        const dive = this.style === 'dive';
        const ok = ([x, y]) => (x === hx && y === hy) || (info.dist[y * 80 + x] > 0 && !mem.bad.has(`${x},${y}`));
        const downs = downs0.filter(ok); const ups = ups0.filter(ok);
        const down = this.down && ok(this.down) ? this.down : downs[0] ?? null;
        const up = this.up && ok(this.up) ? this.up : ups[0] ?? null;
        const here = (list) => list.find(([x, y]) => x === hx && y === hy);
        if (this.shop && !this.shop.leaving) return null;
        if (this.mode === 'shops' && this.shopHeard === this.level && this.shopFound !== this.level && this.levelCmds < 700) return null;
        // Standing on stairs.
        const onDown = here(downs);
        if (onDown && (this.levelCmds > this.levelTarget || (dive && this.chance(0.8)))) {
            if (!(this.mode === 'places' && this.wantBranch(s) && mem.downs.size > 1 && mem.downsTaken.has(`${hx},${hy}`))) return [hx, hy, '>'];
        }
        if (this.wantUp && here(ups)) { this.wantUp = false; return [hx, hy, '<']; }
        if (this.levelCmds <= this.levelTarget) return null;
        if (this.mode === 'places') {
            // Came down the wrong staircase from a branch level: go back up.
            if (this.backUp && ups.length) { const u = here(ups) || ups[0]; return [...u, '<']; }
            // Sokoban: the level below the Oracle has a second up staircase.
            if (this.opts.target === 'main' && this.oracleDlvl && s.dnum === Number(String(this.oracleDlvl).match(/\d+/u)?.[0]) + 1 && ups.length > 1 && this.chance(0.8)) {
                const other = ups.find(([x, y]) => `${x},${y}` !== mem.arrivedAt && !mem.upsTaken.has(`${x},${y}`));
                if (other) return [...other, '<'];
            }
            if (this.wantBranch(s) && downs.length) {
                const fresh = downs.filter(([x, y]) => !mem.downsTaken.has(`${x},${y}`));
                const t = fresh.length ? fresh[0] : downs[0];
                return [...t, '>'];
            }
        }
        if (this.wantUp && up && this.chance(0.7)) return [...up, '<'];
        if (down && this.chance(0.8)) return [...down, '>'];
        return null;
    }
    wantBranch(s) { return this.opts.target === 'mines' && !this.inMines && (s.dnum ?? 0) >= 2 && (s.dnum ?? 0) <= 4; }

    // ---- family behaviour at the command prompt
    modeAction(rows, hx, hy, top, s, info, canPray) {
        // Every family: knights ride their pony, anyone untraps a trap beside them.
        if (this.role === 'Knight' && !this.riding && this.adjacentGlyph(rows, hx, hy, /u/u).length && this.chance(0.04)) {
            const [dx, dy] = this.pick(this.adjacentGlyph(rows, hx, hy, /u/u)); this.target = this.dirKey(dx, dy); this.why = 'ride'; return this.ext('ride');
        }
        if (this.riding && this.chance(0.01)) { this.why = 'dismount'; return this.ext('ride'); }
        const traps = this.adjacentGlyph(rows, hx, hy, /\^/u);
        if (traps.length && this.chance(0.08)) { const [dx, dy] = this.pick(traps); this.target = this.dirKey(dx, dy); this.stats.untrap++; this.why = 'untrap'; return this.ext('untrap'); }
        // Dungeon features: walk to a fountain, altar or throne and use it.
        const fk = this.featureAction(rows, hx, hy, top, info, canPray);
        if (fk) return fk;
        if (LATE_GAME_FAMILIES.has(this.mode)) return this.modeAction7(rows, hx, hy, top, s, info);
        switch (this.mode) {
        case 'items': {
            if (this.inv.size && this.chance(0.1)) { const k = this.useInv(rows, hx, hy); if (k) return k; }
            if (this.chance(0.012)) return this.pick(['\\', '`', 'I', '+']);
            return null;
        }
        case 'shops': return this.shopAction(rows, hx, hy, top, s, info);
        case 'magic': {
            if (s.pw >= 5 && this.chance(0.07)) { this.why = 'cast'; return 'Z'; }
            const book = [...this.inv].find(([, it]) => it.cls === 'book' && !it.read);
            if (book && this.chance(0.2)) { book[1].read = true; this.intent = { letters: [book[0]] }; this.why = 'read book'; return 'r'; }
            if (this.chance(0.01)) return '+';
            if (this.inv.size && this.chance(0.04)) { const k = this.useInv(rows, hx, hy); if (k) return k; }
            return null;
        }
        case 'wizard': {
            const o = this.opts;
            if (o.kits?.includes('dig') && this.chance(0.05)) { const k = this.digAction(rows, hx, hy); if (k) return k; }
            if (o.kits?.includes('ride') && !this.riding) {
                const steeds = this.adjacentGlyph(rows, hx, hy, new RegExp(STEED_GLYPH[o.steed || 'pony'], 'u'));
                if (steeds.length && this.chance(0.08)) { const [dx, dy] = this.pick(steeds); this.target = this.dirKey(dx, dy); this.why = 'ride'; return this.ext('ride'); }
            }
            if (this.chance(0.01)) return this.pick(['\x06', '\x05', '\x18']);
            if (this.inv.size && this.chance(0.04)) { const k = this.useInv(rows, hx, hy); if (k) return k; }
            return null;
        }
        default:
            if (this.mode === 'places' && this.inv.size && this.chance(0.02)) return this.useInv(rows, hx, hy);
            return null;
        }
    }

    featureAction(rows, hx, hy, top, info, canPray) {
        const want = this.mode === 'places' ? 0.6 : this.mode === 'gods' ? 0.5 : LATE_GAME_FAMILIES.has(this.mode) ? 0.15 : this.mode === 'wizard' || this.mode === 'items' ? 0.25 : 0.12;
        if (this.feat && this.feat.x === hx && this.feat.y === hy) {
            if (this.featLeft-- <= 0) { this.featDone.add(`${hx},${hy}`); this.feat = null; return null; }
            this.stats.featureUse++;
            return this.useFeature(this.feat.kind, canPray);
        }
        if (this.feat && ++this.feat.tries > 6) { this.featDone.add(`${this.feat.x},${this.feat.y}`); this.feat = null; }
        if (!this.feat) {
            const found = [];
            for (const [re, kind] of [[/\{/u, 'fountain'], [/_/u, 'altar'], [/\\/u, 'throne']]) {
                for (const [x, y] of this.findMap(rows, re)) if (!this.featDone.has(`${x},${y}`) && info.dist[y * 80 + x] > 0) found.push({ x, y, kind, tries: 0 });
            }
            // DECgraphics draws an altar as a line-drawing pi ('{').
            for (let y = 1; y <= 21; y++) for (let x = 0; x < 80; x++) { const c = this.cell(rows, x, y); if (c.dec && c.ch === '{' && !this.featDone.has(`${x},${y}`) && info.dist[y * 80 + x] > 0) found.push({ x, y, kind: 'altar', tries: 0 }); }
            if (!found.length || !this.chance(want)) return null;
            this.feat = this.pick(found); this.featLeft = this.rng.range(1, 4); this.stats.feature++;
        }
        this.why = `to ${this.feat.kind}`;
        return this.goTo(info, hx, hy, this.feat.x, this.feat.y);
    }
    useFeature(kind, canPray) {
        const any = () => { const l = [...this.inv.keys()]; return l.length ? this.pick(l) : null; };
        switch (kind) {
        case 'fountain': {
            const c = this.weighted([['q', 5], ['dip', 3], ['look', 1], ['sit', 0.5]]);
            if (c === 'q') return 'q';
            if (c === 'dip') { const L = any(); if (L) { this.intent = { letters: [L] }; this.wantDipFeature = true; return this.ext('dip'); } return 'q'; }
            if (c === 'sit') return this.ext('sit');
            return ':';
        }
        case 'sink': {
            const c = this.weighted([['q', 4], ['dip', 1], ['ring', 2], ['look', 1]]);
            if (c === 'ring') { const r = [...this.inv].find(([, it]) => it.cls === 'ring'); if (r) { this.intent = { letters: [r[0]] }; return 'd'; } }
            if (c === 'dip') { const L = any(); if (L) { this.intent = { letters: [L] }; this.wantDipFeature = true; return this.ext('dip'); } }
            return c === 'look' ? ':' : 'q';
        }
        case 'altar': {
            const c = this.weighted([['drop', 5], ['offer', 2], ['pray', canPray ? 1.5 : 0.2], ['look', 1], ['chat', 0.5]]);
            if (c === 'drop') { const L = any(); if (L) { this.intent = { letters: [L] }; return 'd'; } if (this.chance(0.5)) return this.seq('D', 'a'); }
            if (c === 'offer') return this.ext('offer');
            if (c === 'pray') return this.pray();
            if (c === 'chat') return this.ext('chat');
            return ':';
        }
        case 'throne': return this.chance(0.85) ? this.ext('sit') : ':';
        case 'grave': return this.weighted([[':', 2], ['#pray', 1], ['E', 1]]) === '#pray' ? this.pray() : this.pick([':', 'E']);
        case 'tree': return ':';
        default: return ':';
        }
    }

    shopAction(rows, hx, hy, top, s, info) {
        const sh = this.shop;
        const unpaid = [...this.inv].filter(([, it]) => /unpaid/u.test(it.name));
        const own = [...this.inv].filter(([, it]) => !/unpaid|weapon in hand|being worn|on (?:left|right) hand|in use/u.test(it.name) && it.cls !== 'coin');
        if (!sh) {
            // Look for a room full of objects (a shop) and walk into it.
            if ((s.dnum ?? 1) >= 2 && this.chance(0.35)) {
                const objs = this.findMap(rows, /[)\[%?\/=!("*]/u).filter(([x, y]) => info.dist[y * 80 + x] > 0);
                let best = null; let bestN = 0;
                for (const [x, y] of objs) {
                    const n = objs.filter(([a, b]) => Math.abs(a - x) <= 5 && Math.abs(b - y) <= 3).length;
                    if (n > bestN) { bestN = n; best = [x, y]; }
                }
                if (best && bestN >= 4 && !this.visited.has(`${best[0]},${best[1]}`)) { this.why = 'to shop'; return this.goTo(info, hx, hy, best[0], best[1]); }
            }
            return null;
        }
        sh.cmdsIn++; this.stats.shopCmds++;
        // Left the shop's neighbourhood: done with it.
        if (sh.entry) {
            const [ex, ey] = sh.entry.split(',').map(Number);
            if (Math.max(Math.abs(ex - hx), Math.abs(ey - hy)) > 14) { this.shop = null; return null; }
        }
        const shk = this.adjacentGlyph(rows, hx, hy, /@/u);
        if (this.opts.anger && sh.cmdsIn > sh.plan / 2 && shk.length && this.chance(0.3)) {
            const [dx, dy] = this.pick(shk); this.angerIntent = true; this.why = 'anger'; return this.seq('F', this.dirKey(dx, dy));
        }
        if (sh.cmdsIn > sh.plan) {
            sh.leaving = true;
            if (unpaid.length && !this.opts.steal && this.chance(0.5)) { this.why = 'pay'; return 'p'; }
            if (sh.outside) {
                const [ox, oy] = sh.outside.split(',').map(Number);
                if (ox === hx && oy === hy) { this.shop = null; return null; }
                if (this.chance(0.7)) { this.why = 'leave shop'; return this.goTo(info, hx, hy, ox, oy); }
            }
            if (sh.cmdsIn > sh.plan + 60) { this.shop = null; return null; }
            return null;
        }
        if (/for sale|You see here|There are several objects|There are many objects|Things that are here/u.test(top) && this.chance(0.6)) { this.stats.pickup++; this.why = 'shop pickup'; return ','; }
        const c = this.weighted([['walk', 30], ['pay', unpaid.length ? 8 : 1], ['sell', own.length ? 9 : 0], ['useUnpaid', unpaid.length ? 6 : 0], ['chat', shk.length ? 4 : 0],
            ['look', 3], ['inv', 2], ['unpaidList', 2], ['gold', s.gold ? 1.5 : 0], ['dropGold', s.gold ? 1 : 0], ['throw', 0.7], ['kick', 0.5]]);
        this.why = `shop ${c}`;
        switch (c) {
        case 'walk': {
            const objs = this.findMap(rows, /[)\[%?\/=!("*]/u).filter(([x, y]) => info.dist[y * 80 + x] > 0 && info.dist[y * 80 + x] <= 10);
            if (objs.length) { const [x, y] = this.pick(objs); return this.goTo(info, hx, hy, x, y); }
            return this.randDir();
        }
        case 'pay': return 'p';
        case 'sell': { const [L] = this.pick(own); this.intent = { letters: [L] }; return 'd'; }
        case 'useUnpaid': {
            const [L, it] = this.pick(unpaid);
            const v = { potion: 'q', scroll: 'r', book: 'r', wand: 'z', food: 'e', ring: 'P', amulet: 'P', armor: 'W', weapon: 'w', tool: 'a' }[it.cls] || 'a';
            this.intent = { letters: [L] }; return v;
        }
        case 'chat': { const [dx, dy] = this.pick(shk); this.target = this.dirKey(dx, dy); return this.ext('chat'); }
        case 'look': return ':';
        case 'inv': this.reading = 'inv'; return 'i';
        case 'unpaidList': return this.seq('I', 'u');
        case 'gold': return '$';
        case 'dropGold': return this.seq('d', '$');
        case 'throw': { if (own.length) { const [L] = this.pick(own); this.intent = { letters: [L] }; return 't'; } return ':'; }
        default: return this.seq('\x04', this.randDir());
        }
    }

    digAction(rows, hx, hy) {
        const tool = this.tagged.dig ? [this.tagged.dig, this.inv.get(this.tagged.dig) ?? { name: this.opts.digTool || '' }]
            : [...this.inv].find(([, it]) => /pick-axe|mattock|broad pick|wand of digging/u.test(it.name));
        if (!tool) return null;
        this.stats.dig++;
        const walls = DIRS8.filter(([dx, dy]) => this.isWall(this.cell(rows, hx + dx, hy + dy)) || this.cell(rows, hx + dx, hy + dy).ch === ' ');
        this.digDir = walls.length && this.chance(0.6) ? this.dirKey(...this.pick(walls)) : null;
        this.intent = { letters: [tool[0]] };
        if (/wand/u.test(tool[1].name) || /wand/u.test(this.opts.digTool || '')) { this.target = this.chance(0.4) ? '>' : (this.digDir || this.randDir()); return 'z'; }
        return 'a';
    }

    // ---- start-of-game plans
    runAgenda(rows, hx, hy, top) {
        const st = this.agenda[0];
        if (st.atKey != null && this.sent < st.atKey) {
            // A later step (a level teleport): let ordinary play run until then.
            return null;
        }
        const done = () => { this.agenda.shift(); this.agendaTries = 0; this.stats.agenda++; };
        const findLast = (re) => {
            if (this.lastGot && re.test(this.lastGot.name)) return this.lastGot.letter;
            const it = [...this.inv].find(([, v]) => re.test(v.name));
            return it ? it[0] : null;
        };
        const walkDirs = () => DIRS8.filter(([dx, dy]) => { const c = this.cell(rows, hx + dx, hy + dy); return !c.dec ? /[.#]/u.test(c.ch) : c.ch === '~' || c.ch === 'a'; });
        switch (st.k) {
        case 'levelchange': done(); this.levelchangeN = st.n; return this.ext('levelchange');
        case 'wish': done(); this.wishText = st.text; this.pendingTag = st.tag || null; this.pendingAt = this.cmds; return '\x17';
        case 'create': done(); this.createText = st.text; return '\x07';
        case 'levelport': done(); if (st.num) this.levelNum = st.num; else this.levelName = st.name; return '\x16';
        case 'read': { const L = findLast(st.match); done(); if (!L) return null; this.intent = { letters: [L] }; return 'r'; }
        case 'applyTo': case 'ride': {
            const near = this.adjacentGlyph(rows, hx, hy, new RegExp(st.glyph, 'u'));
            if (!near.length) {
                if (++this.agendaTries > st.tries) { done(); return null; }
                if (this.agendaTries === 30 && st.k === 'ride') { this.createText = 'tame pony'; return '\x07'; }
                return this.agendaTries % 3 ? null : this.seq(...this.count(3, 's'));
            }
            const [dx, dy] = this.pick(near);
            if (st.k === 'ride') {
                // Retry until mounted (riding skill makes early attempts slip).
                if (this.riding || ++this.agendaTries > 8) { done(); return null; }
                this.target = this.dirKey(dx, dy); return this.ext('ride');
            }
            // Saddling can fail ("The pony resists!"): try again until it is on.
            const L = findLast(st.match);
            if (!L || this.saddled || (st.attempts = (st.attempts ?? 0) + 1) > 6) { done(); return null; }
            this.intent = { letters: [L] }; this.target = this.dirKey(dx, dy); return 'a';
        }
        case 'dig': { done(); return this.digAction(rows, hx, hy); }
        case 'stepOff': {
            done(); const ds = walkDirs(); if (!ds.length) return null;
            const d = this.pick(ds); this.offDir = d; return this.dirKey(...d);
        }
        case 'stepBack': { done(); if (!this.offDir) return null; return this.dirKey(-this.offDir[0], -this.offDir[1]); }
        case 'untrapBack': { done(); if (!this.offDir) return null; this.stats.untrap++; this.target = this.dirKey(-this.offDir[0], -this.offDir[1]); return this.ext('untrap'); }
        case 'kickBack': { done(); if (!this.offDir) return null; return this.seq('\x04', this.dirKey(-this.offDir[0], -this.offDir[1])); }
        case 'here': { done(); return this.useFeature(st.what, true); }
        default: return this.runAgenda7(st, rows, hx, hy, top, done);
        }
    }

    seq(...keys) { const flat = keys.flatMap((k) => [...k]); this.queue.push(...flat.slice(1)); return flat[0]; }
    pray() { this.lastPrayTurn = this.turn; this.stats.pray++; return this.ext('pray'); }
    ext(name) { return this.seq('#', ...name, '\n'); }
    travelX() { this.stats.travel++; this.estTurns += 4; return this.seq('_', ...(this.chance(0.15) ? 'X' : 'x'.repeat(this.rng.range(1, 3))), this.chance(0.85) ? '.' : ','); }
    travelTo(sym) { this.stats.travel++; this.estTurns += 5; return this.seq('_', sym, this.chance(0.85) ? '.' : ','); }
    runKeySeq([dx, dy]) { this.estTurns += 3; return this.seq(...this.runKey(dx || 0, dy || (dx ? 0 : 1))); }
    // Use an inventory item of one class with a given command.
    useClass(cls, key) {
        const l = [...this.inv].filter(([, it]) => it.cls === cls);
        if (!l.length) return null;
        this.intent = { letters: [this.pick(l)[0]] };
        return key;
    }
    // Choose a known inventory item and a command that suits it.
    useInv(rows, hx, hy) {
        const items = [...this.inv].filter(([, it]) => it.cls !== 'coin');
        if (!items.length) return null;
        const [L, it] = this.pick(items);
        const worn = /being worn|on (?:left|right) hand|in use/u.test(it.name);
        const wielded = /weapon in hand|wielded|alternate weapon|in quiver/u.test(it.name);
        const potions = items.filter(([l, x]) => x.cls === 'potion' && l !== L);
        let v;
        switch (it.cls) {
        case 'potion': v = this.weighted([['q', 6], ['dipinto', potions.length ? 1 : 0], ['t', 0.6], ['C', 0.6], ['d', 0.3]]); break;
        case 'scroll': v = this.weighted([['r', 8], ['C', 0.6], ['d', 0.4], ['dip', potions.length ? 0.8 : 0]]); break;
        case 'book': v = this.weighted([['r', 8], ['C', 0.5], ['d', 0.3]]); break;
        case 'wand': v = this.weighted([['z', 6], ['E', 3], ['C', 0.5], ['a', 0.2], ['engrave', 0]]); break;
        case 'ring': v = worn ? this.weighted([['R', 5], ['C', 0.5]]) : this.weighted([['P', 6], ['C', 0.5], ['dip', potions.length ? 0.5 : 0], ['rub', 0.3]]); break;
        case 'amulet': v = worn ? 'R' : this.weighted([['P', 6], ['C', 0.5]]); break;
        case 'armor': v = worn ? this.weighted([['T', 5], ['A', 1]]) : this.weighted([['W', 6], ['d', 0.3], ['dip', potions.length ? 0.4 : 0]]); break;
        case 'weapon': v = this.weighted([['w', wielded ? 1 : 4], ['t', 2.5], ['Q', 1.5], ['f', 1.5], ['x', 0.6], ['force', 1], ['dip', potions.length ? 0.8 : 0], ['name', 0.5]]); break;
        case 'tool': v = this.weighted([['a', 7], ['rub', 0.8], ['invoke', 0.3], ['tip', 0.6], ['name', 0.4], ['w', 0.3]]); break;
        case 'food': v = this.weighted([['e', this.hungry ? 6 : this.satiated ? 0 : 0.6], ['t', 0.5], ['d', 0.3], ['dip', potions.length ? 0.4 : 0]]); break;
        case 'gem': v = this.weighted([['t', 2], ['rub', 1], ['d', 0.5], ['C', 0.5]]); break;
        default: v = this.weighted([['a', 1], ['d', 0.5], ['adjust', 0.5], ['name', 0.3]]);
        }
        this.stats.use++;
        this.why = `use ${it.cls} ${v}`;
        switch (v) {
        case 'dipinto': { const [P] = this.pick(potions); this.intent = { letters: [P, L] }; this.wantDipFeature = false; return this.ext('dip'); }
        case 'dip': { const [P] = this.pick(potions); this.intent = { letters: [L, P] }; this.wantDipFeature = false; return this.ext('dip'); }
        case 'rub': this.intent = { letters: [L] }; return this.ext('rub');
        case 'invoke': this.intent = { letters: [L] }; return this.ext('invoke');
        case 'tip': this.intent = { letters: [L] }; return this.ext('tip');
        case 'force': return this.ext('force');
        case 'adjust': this.intent = { letters: [L, this.pick([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'])] }; return this.ext('adjust');
        case 'name': return this.ext('name');
        case 'C': this.intent = { letters: [L] }; return 'C';
        case 'x': return 'x';
        case 'f': this.target = this.monDir || null; return 'f';
        case 'E': this.intent = { letters: [L] }; return 'E';
        case 'z': case 't': this.intent = { letters: [L] }; if (this.monDir && this.chance(0.7)) this.target = this.monDir; return v;
        default: this.intent = { letters: [L] }; return v;
        }
    }
    useItem(rows, hx, hy) {
        this.stats.use++;
        if (this.inv.size && this.chance(0.6)) { const k = this.useInv(rows, hx, hy); if (k) return k; }
        const c = this.weighted([['q', 2], ['r', 2.5], ['w', 0.3], ['W', 1.5], ['T', 0.3], ['P', 0.5], ['R', 0.2], ['z', 1], ['a', 2], ['t', 0.4], ['f', 0.6], ['d', 0.6], ['E', 0.6], ['i', 1.5], ['pray', 0.05], ['x', 0.2], ['Q', 0.2], ['^X', 0.5], ['\\', 0.3], [':', 1]]);
        if (c === '^X') return '\x18';
        if (c === 'pray') return this.pray();
        if (c === 'i') { this.reading = 'inv'; return 'i'; }
        return c;
    }
    misc() {
        const c = this.weighted([[':', 3], ['kick', 1], ['open', 1.5], ['close', 0.7], ['^X', 0.5], ['\\', 0.3], ['sit', 0.5], ['chat', 0.5], ['loot', 0.5], ['pay', 0.4], ['^P', 0.6], ['O', 0.2], ['^R', 0.4], ['travel<', 0.6], ['#terrain', 0.3], ['offer', 0.3], ['enhance', 0.4],
            ['overview', 0.3], ['name', 0.2], ['force', 0.15], ['jump', 0.1], ['turn', this.role === 'Knight' || this.role === 'Priest' ? 0.3 : 0], ['^T', this.mode === 'wizard' ? 0.3 : 0]]);
        switch (c) {
        case 'kick': return this.seq('\x04', this.randDir());
        case 'open': return this.seq('o', this.randDir());
        case 'close': return this.seq('c', this.randDir());
        case '^X': return '\x18';
        case '^P': return '\x10';
        case '^R': return '\x12';
        case '^T': return '\x14';
        case 'sit': return this.ext('sit');
        case 'chat': this.target = this.randDir(); return this.ext('chat');
        case 'loot': return this.ext('loot');
        case 'offer': return this.ext('offer');
        case 'twoweapon': return this.ext('twoweapon');
        case 'enhance': return this.ext('enhance');
        case '#terrain': return this.ext('terrain');
        case 'overview': return this.ext('overview');
        case 'name': return this.ext('name');
        case 'force': return this.ext('force');
        case 'jump': return this.ext('jump');
        case 'turn': return this.ext('turn');
        case 'pay': return 'p';
        case 'travel<': this.stats.travel++; return this.seq('_', '<', '.');
        case 'O': return 'O';
        default: return c;
        }
    }
}

installLateGame(Bot);
// Batch 8 families reuse every batch 7 hook (LATE_GAME_FAMILIES gates them) and
// wrap them with their own (save-restore.mjs).
for (const f of SAVE_RESTORE_FAMILIES) LATE_GAME_FAMILIES.add(f);
installSaveRestore(Bot);
// Batch 9 families reuse the batch 7 and 8 hooks (LATE_GAME_FAMILIES and SAVE_RESTORE_FAMILIES
// gate them) and wrap them with their own (vault-castle.mjs).
for (const f of VAULT_CASTLE_FAMILIES) { LATE_GAME_FAMILIES.add(f); SAVE_RESTORE_FAMILIES.add(f); }
installVaultCastle(Bot);
// Batch 10 families reuse the batch 7, 8 and 9 hooks and wrap them with
// their own (depth.mjs).
for (const f of DEPTH_FAMILIES) { LATE_GAME_FAMILIES.add(f); SAVE_RESTORE_FAMILIES.add(f); VAULT_CASTLE_FAMILIES.add(f); }
installDepth(Bot);
// Batch 11 families reuse the batch 7, 8 and 9 hooks and wrap them with
// their own (rc-options.mjs).
for (const f of RC_OPTION_FAMILIES) { LATE_GAME_FAMILIES.add(f); SAVE_RESTORE_FAMILIES.add(f); VAULT_CASTLE_FAMILIES.add(f); }
installRcOptions(Bot);
// Batch 12 families reuse every batch 11 hook (command-probes.mjs adds them to
// RC_OPTION_FAMILIES) and add the 'seq' probe.
installCommandProbes(Bot);
for (const f of COMMAND_PROBE_FAMILIES) { LATE_GAME_FAMILIES.add(f); SAVE_RESTORE_FAMILIES.add(f); VAULT_CASTLE_FAMILIES.add(f); }
// Batch 13 families reuse every batch 12 hook and add 'raw' and 'ans' (raw-keys.mjs).
installRawKeys(Bot);
// Batch 14 directed families: 'fwd' directions and '@fwd' keys.
installDirected(Bot);
// Batch 19: saved-game menu and askname at a nameless segment's start.
installSavedGames(Bot);
// Batch 22: long natural games (long-natural.mjs, mode 'long22').
installLongNatural(Bot);
// Batch 23: display probes in normal play (display-probes.mjs).
installDisplayProbes(Bot);
// Batch 24: interface probes (interface-probes.mjs), after bot23 so its wrapper runs first.
installInterfaceProbes(Bot);
for (const f of RAW_KEY_FAMILIES) { LATE_GAME_FAMILIES.add(f); SAVE_RESTORE_FAMILIES.add(f); VAULT_CASTLE_FAMILIES.add(f); }

// ------------------------------------------------------------------ main
// As the kit's main() does: one temporary directory for the RNG log and HOME.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-rec-'));
const rngLogPath = path.join(tmpDir, 'rng.log');
const homeDir = path.join(tmpDir, 'home');
const t0 = Date.now();
const segmentsOut = []; const recipeSegs = []; const botStats = [];
try {
  await withPrivateInstall(async (privateInstall) => {
    // A private copy's own binary: a game reads its data files from
    // NETHACKDIR, and the binary sits beside them.
    const binary = process.env.NETHACK_BINARY ? RECORDER_BINARY : path.join(privateInstall, 'nethack');
    const rng = makeRng(game.botSeed >>> 0);
    for (let i = 0; i < game.segments.length; i++) {
        const seg = game.segments[i];
        if (i > 0 && !seg.seed) Object.assign(seg, { seed: 1 + rng.int(0x7fffffff) });
        const numpad = /number_pad:[12]/u.test(seg.nethackrc);
        const bot = new Bot(seg, rng, numpad);
        const tzOffset = Number.isInteger(seg.tzOffset) ? seg.tzOffset : DEFAULT_TZ_OFFSET;
        // configfile_path, when the specification gives one, is where the
        // kit's recorder writes the options file and so the HOME that C
        // prints (scripts/record-session.mjs recordSegment()).
        const home = typeof seg.configfile_path === 'string' ? { configfile_path: seg.configfile_path } : {};
        const inSeg = { seed: seg.seed, datetime: seg.datetime, tzOffset, ...home, nethackrc: seg.nethackrc, moves: seg.prefix || '' };
        const result = await recordSegment({
            seg: inSeg, isFirstSegment: i === 0, binary, installDir: privateInstall, rngLogPath, homeDir,
            tz: segmentTimezone(inSeg, 'America/New_York'), controller: bot,
        });
        const st = result.status;
        if (TRACE) fs.writeFileSync(`${outPath}.trace${i}.txt`, bot.trace.join('\n'));
        if (!['budget', 'hard-cap', 'premature-exit'].includes(st)) throw new Error(`segment ${i} ended with status ${st}`);
        const steps = result.steps;
        // Each input boundary precedes one key read; the last boundary of a
        // game that ended (save, death) is the final capture after the last
        // key, so C read steps.length - 1 keys.
        const moves = result.moves.slice(0, steps.length - 1);
        for (let k = 1; k < steps.length; k++) if (steps[k].key !== moves[k - 1]) throw new Error(`segment ${i} step ${k} key mismatch`);
        // The judge's sessions encode a typed key as one byte: refuse a key above U+00FF.
        for (const ch of moves) if (ch.codePointAt(0) > 0xff) throw new Error(`segment ${i}: key U+${ch.codePointAt(0).toString(16)} is above U+00FF`);
        // The kit's field order, so that the kit re-records the keys to the same bytes.
        segmentsOut.push({ seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves, steps, tzOffset, ...home });
        recipeSegs.push({ seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves, tzOffset, ...home });
        botStats.push({ status: st, keys: moves.length, ...bot.stats });
        // A game that ended (death, escape) well before its budget continues
        // as a new game in a further segment, as a player starting over would.
        const left = seg.keys - moves.length;
        if (game.continueOnDeath && st === 'premature-exit' && !bot.saving && left > 300 && game.segments.length < (game.maxSegments ?? 4) && i === game.segments.length - 1) {
            const d = seg.datetime;
            const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)) + (600 + rng.int(3 * 86400)) * 1000);
            const p2 = (n) => String(n).padStart(2, '0');
            const dt = `${t.getUTCFullYear()}${p2(t.getUTCMonth() + 1)}${p2(t.getUTCDate())}${p2(t.getUTCHours())}${p2(t.getUTCMinutes())}${p2(t.getUTCSeconds())}`;
            game.segments.push({ ...seg, seed: 0, datetime: dt, keys: left, continued: true });
        }
        if (TRACE) fs.writeFileSync(`${outPath}.trace${i}.txt`, bot.trace.join('\n'));
    }
  });
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
fs.writeFileSync(outPath, JSON.stringify({ version: 5, segments: segmentsOut }));
if (recipeOut) fs.writeFileSync(recipeOut, JSON.stringify({ version: 5, segments: recipeSegs }));
// Exit once the line is written: the kit's recordSegment() can leave a
// per-key timeout armed after a game that exited by itself, which would hold
// the process open for up to 20 seconds.
process.stdout.write(`__BOT__${JSON.stringify({ ms: Date.now() - t0, segs: botStats })}\n`, () => process.exit(0));
