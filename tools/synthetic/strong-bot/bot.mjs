// bot2: a deterministic NetHack player for exploration pilots. Every key is
// chosen from the screen C showed at that input boundary (decode() of
// step.screen and step.cursor); the bot never reads game internals. Static
// game knowledge (monster table, food names) is allowed, as a player would
// know it. Memory a player keeps between sessions (map notes, when it last
// prayed, its pet's look) persists across the segments of one game through
// `mem`.
import fs from 'node:fs';
import { decode, classify, parseStatus, K, PASSABLE } from './screen.mjs';

const MON = JSON.parse(fs.readFileSync(new URL('./mondata.json', import.meta.url), 'utf8'));
const MON_BY_NAME = new Map();
for (const m of MON) for (const n of m.names) MON_BY_NAME.set(n, m);
const MON_BY_GLYPH = new Map();
for (const m of MON) { const k = `${m.sym}${m.color}`; if (!MON_BY_GLYPH.has(k)) MON_BY_GLYPH.set(k, []); MON_BY_GLYPH.get(k).push(m); }

const VI = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
const NUM = { 4: [-1, 0], 2: [0, 1], 8: [0, -1], 6: [1, 0], 7: [-1, -1], 9: [1, -1], 1: [-1, 1], 3: [1, 1] };
const DIRS8 = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const W = 80; const H = 24;
const idx = (x, y) => y * W + x;
const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));

const AD = { PLYS: 14, COLD: 3, FIRE: 2, ELEC: 6, ACID: 8, STUN: 12, STON: 18, DRST: 7, SLIM: 40, CONF: 25, BLND: 11, DISE: 33 };
const SAFE_FOOD_RE = /\b(food ration|cram ration|lembas wafer|K-ration|C-ration|fortune cookie|apple|orange|pear|melon|banana|carrot|kelp frond|pancake|cream pie|candy bar|eucalyptus leaf|sprig of wolfsbane|clove of garlic|slime mold|meatball|meat stick|meat ring|huge chunk of meat|egg|lump of royal jelly|tortilla|fruit)s?\b/u;
// Corpses never eaten (eat.c): petrifying, sliming, lycanthropy,
// polymorph, aggravating (domestic animals), pre-aged undead, stunning bats.
// Cannibalism is decided per race in corpseNameOk().
const NO_CORPSE_RE = /cockatrice|chickatrice|Medusa|green slime|lizard|Rider|Death|Famine|Pestilence|were|chameleon|doppelganger|genetic engineer|kitten|housecat|large cat|little dog|^dog$|large dog|pony|^horse$|warhorse|zombie|mummy|ghoul|vampire|wraith|lich|\bbat\b|nurse|shopkeeper|watchman|watch captain|guard|priest/u;
const BAD_POTION_SKIP = /booze|sleeping|blindness|hallucination|confusion|acid|oil|sickness|polymorph/u;

// Monsters that must never be meleed (passive attacks or explosions).
function neverMelee(m, b) {
    if (!m) return false;
    if (m.boom) return true;
    if (m.passive.some((a) => [AD.PLYS, AD.COLD, AD.FIRE, AD.ELEC, AD.STUN, AD.SLIM].includes(a))) return true;
    if (m.passive.includes(AD.ACID) && b.st.hp < 20) return true;
    if (/cockatrice|chickatrice/u.test(m.names[0]) && (b.bareHanded || b.st.hp < 10)) return true;
    return false;
}

class LevelMem {
    constructor(key) {
        this.key = key;
        this.visited = new Uint8Array(W * H);
        this.searched = new Uint16Array(W * H);
        this.blocked = new Map(); // idx -> until cmd
        this.noDiag = new Set(); // idx: cells that refuse diagonal moves
        this.locked = new Map(); // idx -> kicks
        this.shop = new Set();
        this.cmds = 0; this.arrivals = 0; this.firstT = null;
        this.downs = new Set(); this.ups = new Set();
        this.arrivedAt = null; this.features = '';
        this.peaceful = new Map(); // idx -> until cmd
        this.trapsSeen = new Set();
        this.mem = new Uint8Array(W * H); // last terrain kind seen under monsters/objects
    }
}

export function newMemory() {
    return { levels: new Map(), lastPray: -5000, prayers: 0, pet: null, inv: new Map(), invStale: true, deepest: 0, branchDlvl: null,
        oracleDlvl: null, minesDone: false, sokoDone: false, portalSeen: false, sokoTried: new Set(), minetown: false, kills: 0,
        landmarks: {}, wornBody: false, fails: {} };
}

export class StrongBot {
    constructor({ seg, rng, numpad, mem, keyByte, trace }) {
        this.plan = { maxMs: 60 * 60 * 1000 };
        this.decisions = [];
        this.rng = rng; this.seg = seg; this.numpad = numpad; this.keyByte = keyByte; this.TRACE = trace;
        this.mem = mem;
        this.opts = seg.modeOpts || {};
        this.budget = seg.keys; this.end = seg.end;
        this.dirKeys = numpad ? NUM : VI;
        this.noColor = /!color/u.test(seg.nethackrc);
        this.role = (seg.nethackrc.match(/role:(\w+)/u) || [])[1] || '';
        this.race = (seg.nethackrc.match(/race:(\w+)/u) || [])[1] || '';
        this.sent = 0; this.cmds = 0; this.queue = []; this.trace = [];
        this.lastScreen = null; this.sameScreen = 0;
        this.intent = null; this.lookPending = null;
        this.saving = false; this.finalDone = false;
        this.stats = { more: 0, menu: 0, prompt: 0, cmd: 0, descend: 0, ascend: 0, pray: 0, eat: 0, fight: 0, elbereth: 0, rest: 0, search: 0, flee: 0, quaff: 0,
            look: 0, travel: 0, pickup: 0, wear: 0, read: 0, maxDlvl: 0, maxXL: 0, lastT: 0, deaths: 0, levels: 0, petLost: 0, kick: 0, overview: 0, landmarks: {}, why: {} };
        this.st = {}; this.prevHp = null; this.hpHist = [];
        this.lastKill = null; this.levelKey = null; this.lvl = null; this.dlvl = null;
        this.branch = mem.branch || 'D';
        this.pendingOverview = true; this.arrivalLook = false;
        this.restUntilHp = 0; this.onElbereth = -1; this.lastMoveFrom = null; this.lastMoveDir = null;
        this.petPos = null; this.bareHanded = /Monk/u.test(this.role);
        this.lastTop = '';
        this.invReadAt = -1e9; this.reading = null; this.invPage = null;
        this.wantDown = false; this.waitPet = 0; this.stuckCount = 0; this.lastHeroPos = null;
        this.msgs = [];
    }

    chance(p) { return this.rng.next() < p; }
    dirKey(dx, dy) { for (const [k, [x, y]] of Object.entries(this.dirKeys)) if (x === dx && y === dy) return k; return null; }
    count(n, cmd) { return this.numpad ? `n${n}${cmd}` : `${n}${cmd}`; }
    // Watchdog: a reason that made no progress for a while is switched off
    // on this level for a time (see command()).
    off(r) { const u = this.lvl?.cool?.get(r); return Boolean(u && u > this.cmds); }
    why(w) { this.whyS = w; if (this.inCommand) this.cmdReason = w.split(' ')[0]; this.stats.why[w.split(' ')[0]] = (this.stats.why[w.split(' ')[0]] || 0) + 1; }

    decide(step) {
        this.whyS = '';
        this.mem.bytes = (this.mem.bytes || 0) + (step.screen?.length || 0) * 1.3 + (step.rng ? step.rng.reduce((a, e) => a + e.length + 3, 0) : 0)
            + (step.animation_frames ? step.animation_frames.reduce((a, f) => a + JSON.stringify(f).length, 0) : 0);
        if (this.mem.bytes > (this.mem.byteCap || 1.5e8) && !this.saving) { this.mem.capped = true; this.decisions.push({ stop: 'size-cap' }); return { stop: 'budget' }; }
        this.inCommand = false;
        let k = this.choose(step);
        if (k && typeof k === 'object') { this.decisions.push({ stop: k.stop }); return k; }
        if (k.length > 1) { this.queue.push(...k.slice(1)); k = k[0]; }
        this.keyByte(k); // refuses a key the judge's recorder could not send
        this.sent++;
        this.decisions.push({ key: k, why: this.whyS });
        if (this.TRACE) { this.trace.push(`${step.frameIndex} ${JSON.stringify(k)} ${this.whyS}${this.dbg ? ` {${this.dbg}}` : ''} | T${this.st.t ?? '?'} HP${this.st.hp}/${this.st.hpmax} D${this.st.dlvl} ${this.branch} | ${this.lastTop.slice(0, 70)}`); this.dbg = ''; }
        return { key: k };
    }

    // ------------------------------------------------------------ top level
    choose(step) {
        if (this.sent >= this.budget + 600) return { stop: 'hard-cap' };
        const rows = decode(step.screen);
        this.rows = rows;
        const [cx, cy] = step.cursor;
        const top = rows[0].text.replace(/\s+$/u, '');
        this.lastTop = top;
        const all = rows.map((r) => r.text).join('\n');
        if (step.screen === this.lastScreen) this.sameScreen++; else this.sameScreen = 0;
        this.lastScreen = step.screen;
        if (this.sameScreen > 25) { this.queue = []; this.intent = null; this.reading = null; this.sameScreen = 0; this.why('unstick'); return ['\x1b', '\n', ' ', 'n'][Math.floor(this.rng.next() * 4)]; }
        const st = parseStatus(rows);
        if (st.ok) { this.st = st; this.noteStatus(st); }

        // Queued keys (typed text, counts) go on only while C is still
        // reading that input.
        if (this.queue.length) {
            const interrupted = /--More--/u.test(all) || /\((end)\)\s*$|\(\d+ of \d+\)\s*$/mu.test(all) || /\[[ynaq]+\](?: \(.\))?\s*$/u.test(top);
            if (!interrupted) { this.why('queue'); return this.queue.shift(); }
            this.queue = [];
        }

        const menuUp = /\((end)\)\s*$|\(\d+ of \d+\)\s*$/mu.test(all);
        if (!menuUp) this.observe(top, all);

        if (this.reading === 'attrs') this.parseAchievements(all);
        if (this.reading === 'overview' && /--More--/u.test(all)) { this.parseOverview(all); this.reading = null; }
        if (/--More--/u.test(all)) {
            this.stats.more++;
            if (/Things that are here:|There are several objects here/u.test(all)) this.noteHere(all);
            this.why('more');
            return '\n';
        }
        if (/Is this ok\? \[yn/u.test(all) && !st.ok) { this.why('chargen-ok'); return 'y'; }
        if (menuUp) { this.stats.menu++; return this.menu(rows, all); }
        if (this.reading) this.reading = null;
        // Character creation / restore prompts.
        // A configuration error summary waits for a key before the game.
        if (/^\d+ errors? in |^ \* Line \d+:/mu.test(all) && !st.ok) { this.why('cfgerr'); return '\n'; }
        if (/^Who are you\?/mu.test(all) && !st.ok) { this.why('askname'); const n = (this.seg.nethackrc.match(/name:([^,\n]+)/u) || [])[1] || 'Anon'; return `${n}\n`; }
        if (/Shall I pick|Is this ok\?/u.test(all) && !st.ok) { this.why('chargen'); return 'y'; }
        const getposPrompt = /For instructions type a|Where do you want to travel|Pick an object|Pick a monster|^Where |Move cursor to|\(For instructions/u.test(top);
        if (getposPrompt) this.inGetpos = true;
        if (this.inGetpos && this.intent && (this.intent.kind === 'look' || this.intent.kind === 'travel' || this.intent.kind === 'travelStairs' || this.intent.kind === 'terrain')) return this.getpos(cx, cy, top);
        this.inGetpos = false;
        if (getposPrompt) return this.getpos(cx, cy, top);
        if (cy === 0 || /\[[ynaq#\-]+\](?: \(.\))?\s*$/u.test(top) || /\? *$|: *$/u.test(top) && cy === 0) {
            this.stats.prompt++;
            return this.prompt(top, all);
        }
        if (!st.ok) { this.why('nostatus'); return '\x1b'; }
        // A text window without --More-- (rare): escape it.
        if (rows[cy] && cx > 0 && rows[cy].cells[cx]?.ch !== '@' && !this.heroGlyphOk(rows, cx, cy)) {
            this.why(`nohero ${cx},${cy}`);
            return '\x1b';
        }
        // The hero is normally under the cursor; when it is not (the
        // terminal cursor can be left elsewhere), use the '@' on the map.
        let hx = cx; let hy = cy;
        if (!(rows[cy]?.cells[cx]?.ch === '@')) {
            const ats = [];
            for (let y = 1; y <= 21; y++) for (let x = 0; x < 80; x++) if (rows[y].cells[x].ch === '@' && !rows[y].cells[x].dec) ats.push([x, y]);
            const ref = this.hero || [cx, cy];
            if (ats.length) { ats.sort((a, b) => cheb(a[0], a[1], ref[0], ref[1]) - cheb(b[0], b[1], ref[0], ref[1])); [hx, hy] = ats[0]; this.cursorBroken = (this.cursorBroken || 0) + 1; }
        }
        this.cmds++; this.stats.cmd++;
        return this.command(rows, hx, hy, top, st);
    }

    heroGlyphOk(rows, x, y) {
        // Polymorphed or hallucinating heroes are not '@'; trust the cursor
        // when it is on the map.
        return y >= 1 && y <= 21;
    }

    noteStatus(st) {
        if (st.xl) this.stats.maxXL = Math.max(this.stats.maxXL, st.xl);
        if (st.t) this.stats.lastT = st.t;
        if (st.dlvl) this.stats.maxDlvl = Math.max(this.stats.maxDlvl, st.dlvl);
        if (st.dlvl !== undefined && st.dlvl !== this.dlvl) {
            const prev = this.dlvl; this.dlvl = st.dlvl;
            this.onNewLevel(prev);
        }
    }

    onNewLevel(prev) {
        this.pendingOverview = true;
        this.levelKey = null; this.lvl = null;
        this.petPos = null; this.onElbereth = -1; this.wantDown = false; this.waitPet = 0; this.noDownPath = 0;
        this.arrivedFrom = prev; this.arrivalPending = true; this.prevBranch = this.branch;
        // Until the overview says otherwise, a level change from the
        // Dungeons keeps the branch.
        this.setLevel(this.branch);
    }

    setLevel(branch) {
        this.branch = branch; this.mem.branch = branch;
        const key = `${branch}:${this.dlvl}`;
        if (this.levelKey === key) return;
        this.levelKey = key;
        if (!this.mem.levels.has(key)) this.mem.levels.set(key, new LevelMem(key));
        this.lvl = this.mem.levels.get(key);
        this.lvl.arrivals++;
        if (this.lvl.firstT == null) this.lvl.firstT = this.st.t ?? 0;
        this.stats.levels = this.mem.levels.size;
        if (branch === 'D') this.stats.maxMain = Math.max(this.stats.maxMain ?? 0, this.dlvl ?? 0);
        if (branch === 'M') { this.stats.maxMines = Math.max(this.stats.maxMines ?? 0, this.dlvl ?? 0); this.mark('mines'); }
        if (branch === 'S') this.mark('sokoban');
    }

    mark(l) { if (!this.stats.landmarks[l]) this.stats.landmarks[l] = this.st.t ?? 1; this.mem.landmarks[l] = true; }

    // Messages that update the bot's model.
    observe(top, all) {
        const t = top;
        if (!t) return;
        if (this.lookPending && /^.\s{2,}\S/u.test(t)) { this.noteLook(t); }
        let m;
        if ((m = t.match(/You (?:kill|destroy) (?:the |an? )?(?:poor )?([a-z][a-z -]+?)!/u))) {
            this.mem.kills++;
            if (this.attackTarget) this.lastKill = { name: m[1], x: this.attackTarget[0], y: this.attackTarget[1], t: this.st.t ?? 0, key: this.levelKey };
        }
        if (/You harmlessly attack (?:a statue|thin air)|Wait!  That's a statue|There is a statue/u.test(t) && this.attackTarget && this.lvl) { this.lvl.statues ??= new Set(); this.lvl.statues.add(idx(this.attackTarget[0], this.attackTarget[1])); }
        if (/You have a sad feeling for a moment|You feel sad for a moment|You feel worried about|You kill poor |is killed!.*poor/u.test(t)) { this.mem.pet = null; this.mem.petName = null; this.petPos = null; this.stats.petLost++; }
        if (/You kill poor |You hear the shrieks|You murderer|You feel guilty/u.test(t)) this.mem.badLuck = this.st.t ?? 1;
        // Something other than the pet attacks: the pet-looking monster
        // beside the hero may not be the pet.
        if ((m = t.match(/The ([a-z][a-z -]+?) (?:bites|hits|kicks|claws|butts|stings|touches|scratches|misses|just misses)!/u)) && m[1] !== this.mem.petName) { this.petPos = null; this.looked?.clear(); }
        if ((m = t.match(/You (?:swap places with|stop\.\s+) ?(?:your )?([a-z ]+?)(?: is in your way)?[.!]/u)) && /swap places|in your way/u.test(t) && this.lastMoveTo) {
            this.mem.pet ??= { ch: this.lastMoveTo.ch, fg: this.lastMoveTo.fg };
        }
        if (/That door is closed|travel: no path|You stop in front of the door/u.test(t)) this.noTravelUntil = this.cmds + 15;
        if (/This door is locked/u.test(t) && this.lastMoveTo && this.lvl) { const i = idx(this.lastMoveTo.x, this.lastMoveTo.y); this.lvl.locked.set(i, this.lvl.locked.get(i) || 0); }
        if (/WHAMM|THUD/u.test(t) && this.kickAt != null && this.lvl) this.lvl.locked.set(this.kickAt, (this.lvl.locked.get(this.kickAt) || 0) + 1);
        if (/You can't move diagonally (?:out of|into) an intact doorway|You are carrying too much to get through|squeeze/u.test(t) && this.lastMoveTo && this.lvl) {
            if (/out of/u.test(t) && this.lastMoveFrom) this.lvl.noDiag.add(idx(this.lastMoveFrom[0], this.lastMoveFrom[1]));
            else if (/into/u.test(t)) this.lvl.noDiag.add(idx(this.lastMoveTo.x, this.lastMoveTo.y));
            else if (this.lastMoveFrom) { this.lvl.noDiagEdge ??= new Map(); this.lvl.noDiagEdge.set(`${idx(this.lastMoveFrom[0], this.lastMoveFrom[1])}>${idx(this.lastMoveTo.x, this.lastMoveTo.y)}`, this.cmds + 300); }
        }
        if (/You try to move the boulder, but in vain|Perhaps that's why you cannot move past it|There is a boulder in your way|You cannot pass|won't fit through|You don't have enough room|is in the way of the boulder|boulder .* won't budge/u.test(t) && this.lastMoveTo && this.lvl) {
            this.lvl.blocked.set(idx(this.lastMoveTo.x, this.lastMoveTo.y), this.cmds + 400);
        }
        // A pet that attacks the hero has gone wild.
        if (this.mem.petName && new RegExp(`The ${this.mem.petName} (?:bites|kicks|hits|claws|butts|scratches|misses|just misses|touches)!`, 'u').test(t)) { this.mem.pet = null; this.mem.petName = null; this.petPos = null; this.stats.petWild = (this.stats.petWild || 0) + 1; }
        if (/Will you please leave your|leave .* outside|"Please, do not damage the floor here"/u.test(t) && this.lastMoveTo && this.lvl) this.lvl.blocked.set(idx(this.lastMoveTo.x, this.lastMoveTo.y), this.cmds + 5000);
        if ((m = t.match(/Welcome(?: again)? to .*?'s ([a-z ]+)/u)) && this.lvl && this.hero) {
            // The hero's square and the map are read at the next command
            // (this message comes before the screen is parsed).
            this.shopPending = true;
            // A food-selling shop and money in hand: go in and buy food.
            const food = [...this.mem.inv.values()].filter((it) => SAFE_FOOD_RE.test(it.name) && !/corpse/u.test(it.name)).length;
            if (/delicatessen|general store/u.test(m[1]) && (this.st.gold ?? 0) >= 5 && food < 2 && !this.mem.shopDone?.has(this.levelKey)) {
                this.shopping = { start: this.cmds, door: null, outside: null, bought: 0, paid: false };
                this.stats.shopVisit = (this.stats.shopVisit || 0) + 1;
            } else this.leaveShop = this.cmds;
        }
        if (/You owe .* for|unpaid/u.test(t) && this.shopping) this.shopping.owe = true;
        if (/You bought|You paid|Thank you for shopping/u.test(t) && this.shopping) { this.shopping.owe = false; this.shopping.paid = true; this.stats.bought = (this.stats.bought || 0) + 1; }
        if (/You don't have enough money|You do not owe|cannot afford|You don't have gold enough/u.test(t) && this.shopping) { this.shopping.noMoney = true; if (/gold enough|enough money/u.test(t)) this.shopping.dropUnpaid = true; }
        if (/You are slowing down|Your limbs are stiffening|You feel deathly sick|You feel feverish|turn to slime|You are turning a little green|It constricts your throat|You find it hard to breathe/u.test(t)) this.emergency = this.st.t ?? 0;
        if (/You feel feverish/u.test(t)) this.mem.lycanthrope = true;
        if (/You feel purified/u.test(t)) this.mem.lycanthrope = false;
        // pray.c: a prayer too soon (p_type 0) or while naughty angers the
        // god; later prayers then fail, so stop praying in this game.
        if (/You feel that .* is displeased|You feel guilty|Thou hast angered me|Thou durst call upon me|You feel that .* is (?:angry|furious)|smite/u.test(t)) this.mem.godAngry = true;
        if (/You feel that Moloch|You feel guilty|You hear the shrieks|You murderer!/u.test(t)) this.mem.badLuck = (this.st.t ?? 0);
        if (/faint telepathic message/u.test(all)) this.mark('portal');
        if (/Oracle of Delphi|Delphi/u.test(t)) { this.mark('oracle'); this.mem.oracleDlvl ??= this.dlvl; }
        if (/You see here|There is .* here|You feel here/u.test(t)) this.noteHere(t);
        if (/There is a (?:branch )?staircase down|There is a ladder down|staircase down here/u.test(t) && this.lvl && this.hero) this.lvl.downs.add(idx(this.hero[0], this.hero[1]));
        if (/There is a (?:branch )?staircase up|There is a ladder up/u.test(t) && this.lvl && this.hero) this.lvl.ups.add(idx(this.hero[0], this.hero[1]));
        if (/^You have a little trouble lifting/u.test(t)) {}
        if ((m = t.match(/^([a-zA-Z]) - (.+?)\.?$/u)) && !/What do you want/u.test(t)) {
            this.mem.inv.set(m[1], parseItem(m[2]));
            this.newItem = m[1];
        }
        if (/You write in the dust with|You engrave in the|You burn into/u.test(t)) this.onElbereth = this.cmds;
        if (/You don't have enough energy|You are too hungry to cast|You don't know any spells/u.test(t)) { if (/know/u.test(t)) this.mem.noForceBolt = true; else this.castBlockUntil = this.cmds + 60; }
        if (/Elbereth/u.test(t) && /You read:/u.test(t) && this.hero) { this.onElbereth = this.cmds; this.elbPos = this.hero; }
        if (/You disturb the engraving|engraving now reads|You wipe out the message/u.test(t)) this.onElbereth = -1;
        if (/Please drop that gold and follow me|drop that gold/u.test(t)) this.dropGold = true;
        if (/You are floating high above the|You can't reach the (?:floor|bottom)/u.test(t)) this.levStuck = (this.levStuck || 0) + 1;
        if (/too hard to dig in|You cannot dig|can't dig|cannot stay underwater|here is too hard/u.test(t) && this.lvl) this.lvl.noDig = true;
        if (/You can't\.  They are cursed|You can't\.  It is cursed|You can't remove it, it's cursed/u.test(t)) this.mem.cursedLev = true;
        if (/You float gently to the|You land on/u.test(t)) { this.levStuck = 0; this.mem.cursedLev = false; }
        if (/You are beginning to feel hungry|You are beginning to feel weak/u.test(t)) {}
        if (/You don't have that object/u.test(t)) { this.mem.invStale = true; }
        if (/You can't do that while carrying so much stuff/u.test(t)) this.overloadedAt = this.cmds;
        if (/You don't have anything to drink/u.test(t)) { for (const [L, it] of this.mem.inv) if (it.cls === 'Potions' || /potion/u.test(it.name)) this.mem.inv.delete(L); }
        if (/You don't have anything (?:else )?to eat/u.test(t)) this.mem.noFoodAt = this.st.t ?? 0;
        if (/You don't have anything (?:else )?to wear/u.test(t)) this.mem.wearNone = this.cmds;
        if (/You stop\. .* is in your way|You displaced/u.test(t)) {}
    }

    noteHere(text) {
        this.hereText = text; this.hereAt = this.cmds;
    }

    noteLook(t) {
        const lp = this.lookPending; this.lookPending = null;
        const desc = t.replace(/^.\s+/u, '');
        const tame = /\btame\b/u.test(desc); const peaceful = /\bpeaceful\b/u.test(desc);
        let name = desc.replace(/\s*[[(].*$/u, '').replace(/^(?:an?|the)\s+/u, '').replace(/^(?:tame|peaceful)\s+/u, '').trim();
        const inParen = desc.match(/\((?:tame |peaceful )?([a-z][a-z -]+?)(?: called [^,)]+)?[,)]/u);
        if (!MON_BY_NAME.has(name) && inParen && MON_BY_NAME.has(inParen[1])) name = inParen[1];
        const info = { name, tame, peaceful, m: MON_BY_NAME.get(name) || null, cmd: this.cmds, t: this.st.t, ch: lp.ch };
        this.looked.set(`${lp.x},${lp.y}`, info);
        if (info.m && !tame && !peaceful) { this.mem.glyphName ??= new Map(); this.mem.glyphName.set(`${lp.ch}${lp.fg}`, info.m); }
        if (tame && !this.mem.pet) this.mem.pet = { ch: lp.ch, fg: lp.fg };
        if (tame && this.mem.pet && lp.ch === this.mem.pet.ch) this.mem.petName = name.replace(/ called .*$/u, '');
        if (tame) this.petPos = [lp.x, lp.y];
        if (peaceful && this.lvl) this.lvl.peaceful.set(idx(lp.x, lp.y), this.cmds + 3);
        if (/\bstatue\b/u.test(desc) && this.lvl) { this.lvl.statues ??= new Set(); this.lvl.statues.add(idx(lp.x, lp.y)); }
        this.stats.look++;
    }

    markShop() {
        // Flood the room around the hero as shop floor (no pick-ups there).
        const lv = this.lvl; const grid = this.grid; if (!grid) return;
        const [hx, hy] = this.hero; const seen = new Set(); const q = [[hx, hy]];
        while (q.length && seen.size < 400) {
            const [x, y] = q.pop(); const i = idx(x, y); if (seen.has(i)) continue;
            const k = grid[i];
            if (!(k === K.FLOOR || k === K.OBJ || k === K.MON || k === K.HERO || k === K.DOOR || k === K.DOORWAY)) continue;
            seen.add(i);
            if (k === K.DOOR) continue;
            for (const [dx, dy] of DIRS8) q.push([x + dx, y + dy]);
        }
        for (const i of seen) lv.shop.add(i);
    }

    // ------------------------------------------------------------ menus
    menu(rows, all) {
        const items = [];
        for (const r of rows) {
            const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+?)\s*$/u);
            if (m) items.push({ letter: m[1], text: m[2] });
        }
        const pg = all.match(/\((\d+) of (\d+)\)/u);
        const more = pg && Number(pg[1]) < Number(pg[2]);
        if (this.reading === 'inv') {
            this.invPage ??= new Map();
            let cls = this.invPage.cls || '';
            for (const r of rows) {
                const h = r.text.match(/^\s*(Coins|Weapons|Armor|Comestibles|Scrolls|Spellbooks|Potions|Rings|Amulets|Wands|Tools|Gems\/Stones|Boulders\/Statues|Iron Balls|Chains|Venoms)\s*$/u)
                    || r.text.match(/\s(Coins|Weapons|Armor|Comestibles|Scrolls|Spellbooks|Potions|Rings|Amulets|Wands|Tools|Gems\/Stones|Boulders\/Statues|Iron Balls|Chains|Venoms)\s*$/u);
                if (h) { cls = h[1]; continue; }
                const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+?)\s*$/u);
                if (m) this.invPage.set(m[1], { ...parseItem(m[2]), cls });
            }
            this.invPage.cls = cls;
            if (more) { this.why('inv-next'); return '>'; }
            this.mem.inv = new Map([...this.invPage].filter(([k]) => k !== 'cls'));
            this.invPage = null; this.reading = null; this.mem.invStale = false; this.invReadAt = this.cmds;
            this.bareHanded = ![...this.mem.inv.values()].some((it) => it.wielded) ;
            this.why('inv-done'); return '\x1b';
        }
        if (this.reading === 'overview') {
            this.ovText = (this.ovText || '') + all;
            if (more) { this.why('ov-next'); return '>'; }
            this.parseOverview(this.ovText); this.ovText = ''; this.reading = null;
            this.why('ov-done'); return '\x1b';
        }
        if (this.reading === 'attrs') {
            this.parseAchievements(all);
            if (more) { this.why('attr-next'); return '>'; }
            this.reading = null; this.why('attr-done'); return '\x1b';
        }
        if (/View which\?/u.test(all)) {
            const a = items.find((x) => /without monsters, objects, and traps/u.test(x.text)) || items[0];
            if (this.intent?.kind === 'terrain' && a) { this.why('terrain-pick'); return a.letter; }
            this.why('terrain-esc'); return '\x1b';
        }
        if (/Pay for which items\?/u.test(all)) {
            this.paySel ??= new Set();
            for (const it of items) { const k = `${pg ? pg[1] : 1}:${it.letter}`; if (!this.paySel.has(k)) { this.paySel.add(k); this.why('pay-sel'); return it.letter; } }
            if (more) { this.why('pay-next'); return '>'; }
            this.paySel = null; this.why('pay-done'); return '\n';
        }
        if (/Choose which spell to cast/u.test(all)) {
            const it = this.intent;
            const hit = it?.kind === 'cast' ? items.find((x) => x.text.startsWith(it.spell)) : null;
            if (hit) { this.intent = { kind: 'dir', dir: it.dir }; this.why('cast-pick'); return hit.letter; }
            if (it?.kind === 'cast') this.mem.noForceBolt = true;
            this.intent = null; this.why('cast-esc'); return '\x1b';
        }
        if (/Pick up what\?|Pick an object/u.test(all) || this.intent?.kind === 'pickup') {
            // Select wanted items on this page, then move on or confirm.
            if (!this.pickSel) this.pickSel = new Set();
            for (const it of items) {
                if (this.pickSel.has(`${pg ? pg[1] : 1}:${it.letter}`)) continue;
                if (wantItem(it.text, this)) { this.pickSel.add(`${pg ? pg[1] : 1}:${it.letter}`); this.why('pick-sel'); return it.letter; }
            }
            if (more) { this.why('pick-next'); return '>'; }
            this.pickSel = null; this.intent = null; this.why('pick-done'); return '\n';
        }
        if (/What kinds of thing do you want to pick up|What would you like to pick up/u.test(all)) {
            const a = items.find((it) => /All types|all types/u.test(it.text)) || items.find((it) => /Auto-select/u.test(it.text));
            if (a && !this.kindSel) { this.kindSel = true; this.why('kinds-all'); return a.letter; }
            this.kindSel = false; this.why('kinds-done'); return '\n';
        }
        if (/Select one of your saved games/u.test(all)) {
            const n = (this.seg.nethackrc.match(/name:([^,\n]+)/u) || [])[1];
            const hit = items.find((it) => n && it.text.startsWith(n)) || items.find((it) => it.letter !== 'n' && it.letter !== 'q');
            this.why('savedgame'); return hit ? hit.letter : 'n';
        }
        if (/Do you want to see the dungeon overview|The Dungeons of Doom|<- You are here/u.test(all)) { this.parseOverview(all); if (more) return '>'; this.why('ov-passive'); return '\x1b'; }
        if (/Achievements|You have entered|entered the Gnomish Mines/u.test(all)) { this.parseAchievements(all); if (more) return '>'; return '\x1b'; }
        if (/Current Attributes|Final Attributes|Background:|Basics:/u.test(all)) { this.parseAchievements(all); if (more) return '>'; return '\x1b'; }
        this.why('menu-esc');
        return '\x1b';
    }

    parseOverview(text) {
        this.stats.overview++;
        const lines = text.split('\n').map((l) => l.trim());
        let head = null; let cur = null; const levels = [];
        for (const l of lines) {
            const h = l.match(/^(The Dungeons of Doom|The Gnomish Mines|Sokoban|The Quest|Fort Ludios|Gehennom|The Elemental Planes|Vlad's Tower)\b/u);
            if (h) { head = h[1]; continue; }
            const lv = l.match(/^Level (\d+):(.*)$/u);
            if (lv) { cur = { head, n: Number(lv[1]), here: /You are here/u.test(lv[2]), text: lv[2] }; levels.push(cur); continue; }
            if (cur) cur.text += ` ${l}`;
        }
        for (const lv of levels) {
            if (lv.head === 'The Dungeons of Doom' && /Oracle of Delphi/u.test(lv.text)) { this.mem.oracleDlvl = lv.n; }
            if (/Stairs down to The Gnomish Mines|to The Gnomish Mines/u.test(lv.text)) this.mem.branchDlvl = lv.n;
            if (lv.head === 'The Gnomish Mines' && /temple|shop/u.test(lv.text)) { this.mem.minetownDlvl = lv.n; }
        }
        if (/The Gnomish Mines/u.test(text)) this.mem.minesSeen = true;
        const here = levels.find((l) => l.here);
        if (here) {
            const br = { 'The Dungeons of Doom': 'D', 'The Gnomish Mines': 'M', Sokoban: 'S', 'The Quest': 'Q' }[here.head] || 'X';
            if (here.n === this.dlvl) this.setLevel(br);
            if (this.lvl) this.lvl.features = here.text;
            if (br === 'D' && /Oracle of Delphi/u.test(here.text)) this.mark('oracle');
            if (br === 'M' && /temple|shop/u.test(here.text)) { this.mark('minetown'); this.mem.minetown = true; }
        }
        if (this.mem.oracleDlvl) this.mem.landmarks.oracleKnown = true;
    }

    parseAchievements(text) {
        if (/entered the Gnomish Mines/u.test(text)) this.mark('mines');
        if (/entered Minetown/u.test(text)) { this.mark('minetown'); this.mem.minetown = true; }
        if (/entered Sokoban/u.test(text)) this.mark('sokoban');
        if (/consulted the Oracle/u.test(text)) this.mark('consulted');
        if (/entered the Big Room/u.test(text)) this.mark('bigroom');
    }

    // ------------------------------------------------------------ getpos
    getpos(cx, cy, top) {
        const it = this.intent;
        if (it && (it.kind === 'look' || it.kind === 'travel')) {
            const [tx, ty] = it.kind === 'look' ? [it.x, it.y] : [it.x, it.y];
            if (cx === tx && cy === ty) { this.intent = null; this.inGetpos = false; this.why(`${it.kind}-pick`); if (it.kind === 'look') this.lookPending = it; return '.'; }
            it.steps = (it.steps || 0) + 1;
            if (it.steps > 30) { this.intent = null; this.inGetpos = false; this.why('getpos-giveup'); return '\x1b'; }
            const dx = Math.sign(tx - cx); const dy = Math.sign(ty - cy);
            const far = Math.min(dx ? Math.abs(tx - cx) : 99, dy ? Math.abs(ty - cy) : 99) >= 8;
            const k = this.dirKey(dx, dy);
            this.why('getpos-move');
            if (far && !this.numpad) return k.toUpperCase();
            return k;
        }
        if (it && it.kind === 'terrain') {
            // The map without objects and monsters: note every staircase.
            if (this.lvl) for (let y = 1; y <= 21; y++) for (let x = 0; x < W; x++) {
                const k = classify(this.rows[y].cells[x]);
                if (k === K.DOWN) this.lvl.downs.add(idx(x, y));
                if (k === K.UP) this.lvl.ups.add(idx(x, y));
            }
            this.intent = null; this.inGetpos = false; this.stats.terrain = (this.stats.terrain || 0) + 1; this.why('terrain-read'); return '\x1b';
        }
        if (it && it.kind === 'travelStairs') {
            if (!it.sent) { it.sent = true; this.why('travel-sym'); return it.sym; }
            this.intent = null; this.inGetpos = false; this.why('travel-go'); return '.';
        }
        this.intent = null; this.inGetpos = false; this.why('getpos-esc');
        return '\x1b';
    }

    // ------------------------------------------------------------ prompts
    prompt(top, all) {
        const t = top;
        const it = this.intent;
        const yn = t.match(/\[([ynaq#\-]+)\](?: \((.)\))?\s*$/u);
        if (/Really attack/u.test(t)) {
            if (this.lvl && this.attackTarget) this.lvl.peaceful.set(idx(this.attackTarget[0], this.attackTarget[1]), this.cmds + 40);
            this.intent = null; this.why('peaceful'); return 'n';
        }
        if (/Really save\?/u.test(t)) { this.why('save-y'); return this.saving ? 'y' : 'n'; }
        if (/Really quit|Are you sure you want to quit/u.test(t)) return 'n';
        if (/^Die\?/u.test(t)) return 'n';
        if (/Are you sure you want to pray\?/u.test(t)) { this.why('pray-y'); return it?.kind === 'pray' ? 'y' : 'n'; }
        if (/Do you want your possessions identified/u.test(t)) { this.stats.deaths++; this.why('dywypi'); return 'n'; }
        if (/Do you want to see your attributes/u.test(t)) { this.why('final-attrs'); this.reading = 'attrs'; return 'y'; }
        if (/Do you want to see the dungeon overview/u.test(t)) { this.why('final-ov'); this.reading = 'overview'; return 'y'; }
        if (/Do you want an account of creatures vanquished|Do you want to see your conduct|genocided|Do you want to see your achievements/u.test(t)) {
            if (/achievements/u.test(t)) { this.reading = 'attrs'; return 'y'; }
            return 'n';
        }
        if (/Still climb\?|no return/u.test(t)) return 'n';
        if (/There (?:is|are) .* corpses? here; eat (?:it|one)\?/u.test(t)) {
            const ok = (it?.kind === 'eatCorpse' || /lichen corpse/u.test(t)) && this.corpseOk(t);
            if (!ok && it?.kind === 'eatCorpse') this.intent = { kind: 'eatPack' };
            this.why(ok ? 'eat-corpse-y' : 'eat-corpse-n'); if (ok) this.intent = null; return ok ? 'y' : 'n';
        }
        if (/There (?:is|are) .* here; eat (?:it|one|them)\?/u.test(t)) {
            const ok = SAFE_FOOD_RE.test(t) && !/corpse/u.test(t);
            this.why(ok ? 'eat-floor-y' : 'eat-floor-n'); if (ok) this.intent = null; return ok ? 'y' : 'n';
        }
        if (/Continue eating\?/u.test(t)) return 'n';
        if (/It smells like .*Eat it\?|contains .*Eat it\?|Eat it\?/u.test(t)) return /cockatrice|chickatrice|Medusa|green slime|were|human|elf|dwarf|gnome|dog|cat|kitten|pony|horse/u.test(t) ? 'n' : 'y';
        if (/Stop eating\?/u.test(t)) return 'y';
        if (/You have a little trouble lifting|You have much trouble lifting|You have extreme difficulty lifting/u.test(t)) return 'n';
        if (/Do you want to add to the current engraving\?/u.test(t)) return 'n';
        if (/Do you want to keep the save file/u.test(t)) return 'n';
        if (/Itemized billing\?/u.test(t)) return 'n';
        if (/Pay\?/u.test(t)) return 'y';
        if (/Really (?:step|move|walk|fly|swim|jump|climb)|into that|onto that|into the (?:water|lava|pool|moat)/u.test(t)) {
            if (this.lastMoveTo && this.lvl) this.lvl.blocked.set(idx(this.lastMoveTo.x, this.lastMoveTo.y), this.cmds + 2000);
            return 'n';
        }
        if (/Do you wish to teleport|Teleport\?/u.test(t)) return 'n';
        if (/Beware, there will be no return/u.test(t)) return 'n';
        if (/Read it\?|read the/u.test(t) && yn) return it?.kind === 'read' ? 'y' : 'n';
        if (/Drink from the fountain|Drink from the sink|Dip .* into the fountain/u.test(t)) return 'n';
        if (/Sell it\?|sell/u.test(t) && yn) return 'n';
        if (/Pick up .*\?/u.test(t) && yn) { const ok = wantItem(t, this); return ok ? 'y' : 'n'; }
        if (/What kinds of thing do you want to pick up\?/u.test(t)) {
            // Traditional menus: classes are typed and then confirmed.
            if (/\] \S+$/u.test(t)) { this.why('kinds-enter'); return '\n'; }
            this.why('kinds-a'); return 'a\n';
        }
        if (/What do you want to write with\?/u.test(t)) { this.why('engr-finger'); return '-'; }
        if (/You write in the dust|You can't reach the floor/u.test(t)) return '\n';
        if (/What do you want to (?:write|engrave|burn|scrawl|melt) (?:in|into|on) /u.test(t)) {
            this.why('engr-text'); this.stats.elbereth++;
            return 'Elbereth\n';
        }
        if (/What do you want to eat\?/u.test(t)) {
            if (it?.kind === 'eatCorpse' && !/hungry|weak|faint/u.test(this.st.hunger || '')) { this.intent = null; this.why('eat-nocorpse'); return '\x1b'; }
            const L = this.pickFood(t);
            this.intent = null; this.why(L ? 'eat-pack' : 'eat-none');
            if (!L) this.mem.noFoodAt = this.st.t ?? 0;
            return L || '\x1b';
        }
        if (/What do you want to wear\?/u.test(t)) {
            const letters = promptLetters(t);
            const L = it?.kind === 'wear' && letters.includes(it.letter) ? it.letter : letters.find((l) => this.wearOk(l));
            this.intent = null; this.why(L ? 'wear' : 'wear-none');
            if (!L) this.mem.wearNone = this.cmds;
            return L || '\x1b';
        }
        if (/What do you want to (?:drink|quaff)\?/u.test(t)) {
            const letters = promptLetters(t);
            const L = it?.kind === 'quaff' && letters.includes(it.letter) ? it.letter : letters.find((l) => !BAD_POTION_SKIP.test(this.mem.inv.get(l)?.name || ''));
            this.intent = null; this.why('quaff'); if (L) this.mem.inv.delete(L); return L || '\x1b';
        }
        if (/What do you want to read\?/u.test(t)) {
            const letters = promptLetters(t);
            const L = it?.kind === 'read' && letters.includes(it.letter) ? it.letter : null;
            this.intent = null; this.why('read'); if (L) this.mem.inv.delete(L); return L || '\x1b';
        }
        if (/What do you want to use or apply\?/u.test(t)) { const L = it?.kind === 'apply' ? it.letter : null; this.intent = L ? { kind: 'dir', dir: it.dir } : null; this.why('apply'); return L || '\x1b'; }
        if (/What do you want to (?:take off|remove)\?/u.test(t)) { const L = it?.kind === 'takeoff' ? it.letter : null; this.intent = null; this.why('takeoff'); return L && promptLetters(t).includes(L) ? L : '\x1b'; }
        if (/What do you want to wield\?/u.test(t)) { const L = it?.kind === 'wield' ? it.letter : null; this.intent = null; return L && promptLetters(t).includes(L) ? L : '\x1b'; }
        if (/What do you want to (?:throw|fire)\?/u.test(t)) {
            const L = it?.letter; this.intent = it?.dir && L ? { kind: 'dir', dir: it.dir } : null;
            if (/fire/u.test(t) && !L) this.mem.noAmmo = true;
            this.why('throw-pick'); return L && this.mem.inv.has(L) ? L : '\x1b';
        }
        if (/In what direction/u.test(t)) {
            if (it?.dir) { const d = it.dir; this.intent = null; this.why('dir'); return d; }
            this.intent = null; return '\x1b';
        }
        if (/Call (?:a|an|the) |What do you want to (?:call|name)|Name (?:a|an|the)/u.test(t)) return '\x1b';
        if (/"Hello stranger, who are you\?"/u.test(t)) { this.why('vault'); this.vaultGuard = this.cmds; const n = (this.seg.nethackrc.match(/name:([^,\n]+)/u) || [])[1] || 'Anon'; return `${n}\n`; }
        if (/What do you want to drop\?/u.test(t) && it?.kind === 'dropGold') { this.intent = null; this.why('drop-gold'); return '$'; }
        if (/What do you want to drop\?/u.test(t) && it?.kind === 'drop') { this.intent = null; this.why('drop-item'); return it.letter; }
        if (/For what do you wish\?/u.test(t)) { this.why('wish'); return 'blessed +2 gray dragon scale mail\n'; }
        if (/To what level do you want to teleport\?/u.test(t)) return '\x1b';
        if (/Count: \d+/u.test(t)) return 's';
        if (/^#/u.test(t)) return '\x1b';
        if (yn) {
            const opts = yn[1];
            this.why(`yn-default ${t.slice(0, 30)}`);
            if (opts.includes('n')) return 'n';
            if (opts.includes('q')) return 'q';
            return '\x1b';
        }
        this.why(`prompt-esc ${t.slice(0, 30)}`);
        return '\x1b';
    }

    corpseNameOk(name) {
        if (NO_CORPSE_RE.test(name)) return false;
        const md0 = MON_BY_NAME.get(name);
        if (md0 && md0.sym === '@' && !/Caveman|Cavewoman/u.test(this.role) && this.race !== 'orc') return false;
        if (/\b(dwarf|dwarves)\b/u.test(name) && this.race === 'dwarf') return false;
        if (/\bgnome\b/u.test(name) && this.race === 'gnome') return false;
        if (/\belf\b|-elf\b|Elvenking/u.test(name) && this.race === 'elf') return false;
        const md = MON_BY_NAME.get(name);
        if (md && md.pois && !/Orc|Healer|Barbarian|orc/u.test(this.role + this.race)) return false;
        if (md && md.acid && (this.st.hp ?? 0) < 25) return false;
        return true;
    }

    corpseOk(t) {
        const m = t.match(/There (?:is|are) (?:an? |\d+ )?(.+?) corpses? here/u);
        if (!m) return false;
        const name = m[1].replace(/^(?:partly eaten|old|cursed|uncursed|blessed)\s+/u, '');
        if (/^lichen$/u.test(name) && /hungry|weak|faint/u.test(this.st.hunger)) return true;
        if (NO_CORPSE_RE.test(name)) return false;
        const md = MON_BY_NAME.get(name);
        if (!this.corpseNameOk(name)) return false;
        const k = this.eatKill || this.lastKill;
        if (!k || k.key !== this.levelKey || (this.st.t ?? 0) - k.t > 40 || !this.hero || k.x !== this.hero[0] || k.y !== this.hero[1]) return false;
        if (this.race === 'orc' && /orc/u.test(name)) return false;
        return true;
    }

    pickFood(t) {
        const letters = promptLetters(t);
        let best = null;
        for (const L of letters) {
            const it = this.mem.inv.get(L);
            if (!it) continue;
            if (/corpse/u.test(it.name) && !/lichen corpse/u.test(it.name)) continue;
            if (/\btins?\b/u.test(it.name)) { if (!best) best = L; continue; }
            if (SAFE_FOOD_RE.test(it.name) || /lichen corpse/u.test(it.name)) { if (!best || /food ration|cram|lembas/u.test(it.name) || /\btin/u.test(this.mem.inv.get(best)?.name || '')) best = L; }
        }
        return best;
    }

    wearOk(L) {
        const it = this.mem.inv.get(L);
        if (!it) return true;
        if (/cursed/u.test(it.name) && !/uncursed/u.test(it.name)) return false;
        if (/levitation|fumbl|dunce cap|helm of opposite alignment/u.test(it.name)) return false;
        return true;
    }

    // ------------------------------------------------------------ command
    command(rows, hx, hy, top, st) {
        this.hero = [hx, hy];
        if (!this.lvl) this.setLevel(this.branch);
        const lv = this.lvl; lv.cmds++;
        this.looked ??= new Map();
        if (this.sent >= this.budget) {
            if (!this.finalDone) { this.finalDone = true; this.reading = 'attrs'; this.why('final-conduct'); return '#conduct\n'; }
            if (this.end === 'save') { this.saving = true; this.why('save'); return 'S'; }
            return { stop: 'budget' };
        }
        if (this.pendingOverview) { this.pendingOverview = false; this.reading = 'overview'; this.why('overview'); return '\x0f'; }
        if (this.mem.invStale && this.cmds - this.invReadAt > 50) { this.reading = 'inv'; this.invPage = null; this.why('inv'); return 'i'; }
        if (this.role === 'Ranger' && !this.mem.bowDone && this.mem.inv.size) {
            this.mem.bowDone = true;
            if ([...this.mem.inv.values()].some((it) => /\bbow\b.*alternate weapon/u.test(it.name))) { this.mem.invStale = true; this.why('wield-bow'); return 'x'; }
        }
        this.buildGrid(rows, hx, hy);
        {
            const progress = !lv.visited[idx(hx, hy)] || this.levelKey !== this.wd?.key || (st.xl ?? 0) > (this.wd?.xl ?? 0) || this.mem.kills > (this.wd?.kills ?? 0) || st.hp > (this.wd?.hp ?? 1e9);
            if (progress || !this.wd) this.wdLast = this.cmds;
            else if (this.cmds - this.wdLast > 150 && this.cmdReason) {
                lv.cool ??= new Map(); lv.cool.set(this.cmdReason, this.cmds + 300); this.wdLast = this.cmds;
                this.stats.watchdog = (this.stats.watchdog || 0) + 1; this.stats.wdReasons ??= {}; this.stats.wdReasons[this.cmdReason] = (this.stats.wdReasons[this.cmdReason] || 0) + 1;
            }
            this.wd = { key: this.levelKey, xl: st.xl ?? 0, kills: this.mem.kills, hp: st.hp };
        }
        this.inCommand = true; this.cmdReason = null;
        lv.visited[idx(hx, hy)] = 1;
        if (this.lastHeroPos && this.lastHeroPos[0] === hx && this.lastHeroPos[1] === hy) this.stuckCount++; else this.stuckCount = 0;
        const pm = this.pendingMove; this.pendingMove = null;
        if (pm && pm.cmd === this.cmds - 1 && pm.from[0] === hx && pm.from[1] === hy && !pm.mon && !/You stop|in your way|swap places|You (?:hit|miss|kill)|attack|You displace|Really|door|locked|WHAMM|boulder|You are stuck|You cannot escape/u.test(top)) {
            const ti = idx(pm.to[0], pm.to[1]);
            if (pm.travel) this.noTravelUntil = this.cmds + 20;
            else if (pm.to[0] !== hx && pm.to[1] !== hy) { lv.noDiagEdge ??= new Map(); lv.noDiagEdge.set(`${idx(hx, hy)}>${ti}`, this.cmds + 150); lv.noDiagEdge.set(`${ti}>${idx(hx, hy)}`, this.cmds + 150); this.stats.moveFail = (this.stats.moveFail || 0) + 1; }
            else if (this.grid[ti] !== K.CDOOR && this.grid[ti] !== K.MON) { lv.fails = lv.fails || new Map(); const f = (lv.fails.get(ti) || 0) + 1; lv.fails.set(ti, f); if (f >= 2) lv.blocked.set(ti, this.cmds + 60 * f); this.stats.moveFail = (this.stats.moveFail || 0) + 1; }
        }
        this.lastHeroPos = [hx, hy];
        const here = this.underHero;
        if (here === K.DOWN) lv.downs.add(idx(hx, hy));
        // First command on a level after the overview: note the staircase
        // the hero arrived on (the branch is known by now).
        if (this.arrivalPending && !this.pendingOverview) {
            this.arrivalPending = false;
            if (here === K.UP || here === K.DOWN) lv.arrivedAt = idx(hx, hy);
            if (this.branch === 'D' && this.prevBranch === 'M' && here === K.DOWN) { lv.minesStairs = idx(hx, hy); this.mem.minesDone = true; }
            if (this.branch === 'D' && this.prevBranch === 'S' && here === K.UP) { lv.sokoStairs = idx(hx, hy); }
        }
        if (here === K.UP) lv.ups.add(idx(hx, hy));
        if (!this.mem.deepestKey || (st.dlvl ?? 0) > this.mem.deepest) { this.mem.deepest = st.dlvl ?? 0; }
        // Track the pet.
        this.trackPet(hx, hy);
        // HP trend.
        this.hpHist.push(st.hp); if (this.hpHist.length > 8) this.hpHist.shift();
        const hpFrac = st.hp / Math.max(1, st.hpmax);
        const T = st.t ?? this.cmds;
        const mons = this.monsters.filter((m) => !this.isPetAt(m.x, m.y));
        const adj = mons.filter((m) => cheb(m.x, m.y, hx, hy) === 1);
        const hostileAdj = adj.filter((m) => !this.isPeacefulAt(m.x, m.y) && !this.isPassive(m));
        const near = mons.filter((m) => cheb(m.x, m.y, hx, hy) <= 6 && !this.isPeacefulAt(m.x, m.y) && !this.isPassive(m));
        // After a successful prayer the timeout is rnz(350); major trouble
        // needs it at most 200, so a gap of 1300 turns fails about 2% of
        // the time (pray.c, rnd.c rnz()).
        // HP fell with nothing hostile beside the hero: the "pet" may be a
        // wild look-alike. Stop trusting the glyph until a look says tame.
        if (this.hpHist.length >= 2 && this.hpHist.at(-2) > st.hp && !hostileAdj.length && this.monsters.some((m) => cheb(m.x, m.y, hx, hy) === 1) && !/hungry|weak|faint/u.test(st.hunger)) {
            this.petSuspect = this.cmds; this.petPos = null; this.looked?.clear();
            const m = this.monsters.find((q) => cheb(q.x, q.y, hx, hy) === 1 && q.ch !== 'I');
            if (m && (this.cursorBroken || 0) < 5) { this.intent = { kind: 'look', x: m.x, y: m.y, ch: m.ch, fg: m.fg }; this.why(`look-suspect ${m.ch}`); return ';'; }
        }
        // Starving is near-certain death, so hunger takes the larger risk
        // (by an estimate from rnd.c rnz(), rnz(350) exceeds 600 / 800 / 1000
        // + 200 about 11% / 7% / 7% of the time).
        const gap = st.hunger === 'faint' ? 700 : 1000;
        const canPray = !this.mem.godAngry && T - this.mem.lastPray > (this.mem.prayers ? gap : 0) && T > 150 && !(this.mem.badLuck && T - this.mem.badLuck < 3000);
        const lowHp = st.hp <= 5 || st.hp * 7 <= st.hpmax;
        // 1. Prayer for major trouble.
        if (canPray && (lowHp || st.hunger === 'weak' || st.hunger === 'faint' || st.stone || st.slime || st.strngl || st.ill || (this.emergency != null && T - this.emergency < 30))) {
            this.mem.lastPray = T; this.mem.prayers++; this.stats.pray++; this.emergency = null;
            this.intent = { kind: 'pray' }; this.why('pray'); return '#pray\n';
        }
        if (this.dropGold) { this.dropGold = false; if ((st.gold ?? 0) > 0) { this.intent = { kind: 'dropGold' }; this.why('vault-drop'); return 'd'; } }
        if (this.shopPending) { this.shopPending = false; this.markShop(); if (this.shopping && this.shopping.door == null) { this.shopping.door = idx(hx, hy); this.shopping.outside = this.lastMoveFrom; } }
        // Shopping for food (entered a delicatessen or general store).
        if (this.shopping && this.shopping.door != null && !hostileAdj.length) {
            const sh = this.shopping; const inShop = lv.shop.has(idx(hx, hy));
            const done = this.cmds - sh.start > 300 || sh.bought >= 2 || (st.gold ?? 0) < 5 || sh.noMoney;
            if (!done && inShop) {
                const txt = (this.hereAt >= this.cmds - 2 && this.hereText) || '';
                const pm = txt.match(/You see here (.+?) \(for sale, (\d+) zorkmids?\)/u);
                if (pm && SAFE_FOOD_RE.test(pm[1]) && !/corpse/u.test(pm[1]) && Number(pm[2]) <= (st.gold ?? 0) - (sh.spent || 0)) { this.hereText = ''; sh.bought++; sh.spent = (sh.spent || 0) + Number(pm[2]); sh.owe = true; this.intent = { kind: 'pickup' }; this.why('shop-pick'); return ','; }
                sh.seen ??= new Set(); sh.seen.add(idx(hx, hy));
                const foods = [...lv.shop].filter((i) => this.grid[i] === K.OBJ && this.rows[(i - i % W) / W].cells[i % W].ch === '%' && !sh.seen.has(i)).map((i) => [i % W, (i - i % W) / W]);
                if (foods.length) { const p = this.pathTo(foods, 40); if (p && p.length) { this.why('shop-food'); return this.stepKey(p); } }
            }
            if (sh.owe && (sh.payTried ?? -99) < this.cmds - 15) { sh.payTried = this.cmds; this.why('shop-pay'); return 'p'; }
            // Could not pay for everything: put the unpaid items down.
            if (sh.dropUnpaid) {
                const up = [...this.mem.inv].find(([, it]) => /unpaid/u.test(it.name));
                if (up) { this.mem.inv.delete(up[0]); this.intent = { kind: 'drop', letter: up[0] }; this.why('shop-drop'); return 'd'; }
                sh.dropUnpaid = false;
            }
            // Leave by the door and keep out.
            if (inShop || idx(hx, hy) === sh.door) {
                const out = sh.outside;
                if (idx(hx, hy) === sh.door && out && cheb(out[0], out[1], hx, hy) === 1 && !this.monAt(out[0], out[1])) { lv.blocked.set(sh.door, this.cmds + 100000); this.shopping = null; (this.mem.shopDone ??= new Set()).add(this.levelKey); this.why('shop-out'); return this.dirKey(out[0] - hx, out[1] - hy); }
                const p = this.pathTo([[sh.door % W, (sh.door - sh.door % W) / W]], 60);
                if (p && p.length && this.cmds - sh.start < 500) { this.why('shop-leave'); return this.stepKey(p); }
            }
            if (!inShop && idx(hx, hy) !== sh.door) { lv.blocked.set(sh.door, this.cmds + 100000); this.shopping = null; (this.mem.shopDone ??= new Set()).add(this.levelKey); }
        }
        // Just entered a shop: step back out and keep out of it.
        if (this.leaveShop != null && this.cmds - this.leaveShop <= 3 && this.lastMoveFrom && !hostileAdj.length) {
            const [fx, fy] = this.lastMoveFrom; this.leaveShop = null;
            lv.blocked.set(idx(hx, hy), this.cmds + 100000);
            if (cheb(fx, fy, hx, hy) === 1 && !this.monAt(fx, fy)) { this.why('leave-shop'); this.pendingMove = { from: [hx, hy], to: [fx, fy], cmd: this.cmds }; return this.dirKey(fx - hx, fy - hy); }
        }
        // Levitating over the stairs: take off boots or rings, or pray.
        if (this.levStuck && st.lev && !hostileAdj.length) {
            const worn = [...this.mem.inv].find(([, it]) => it.worn && /\bboots\b|\bring\b/u.test(it.name) && !/low boots|high boots|iron shoes|walking shoes|jackboots/u.test(it.name));
            if (this.mem.cursedLev && canPray) { this.mem.lastPray = T; this.mem.prayers++; this.stats.pray++; this.intent = { kind: 'pray' }; this.why('pray-lev'); this.levStuck = 0; return '#pray\n'; }
            if (worn && !this.mem.cursedLev && (this.lastTakeoff ?? -99) < this.cmds - 20) { this.lastTakeoff = this.cmds; this.intent = { kind: 'takeoff', letter: worn[0] }; this.why('takeoff-lev'); this.mem.invStale = true; return /\bring\b/u.test(worn[1].name) ? 'R' : 'T'; }
        }
        // 2. Identify unknown adjacent monsters (free action).
        for (const m of adj) {
            const key = `${m.x},${m.y}`;
            const L = this.looked.get(key);
            if (L && L.cmd > this.cmds - 6 && L.ch === m.ch) continue;
            if (this.needLook(m)) {
                this.intent = { kind: 'look', x: m.x, y: m.y, ch: m.ch, fg: m.fg };
                this.why(`look ${m.ch}`); return ';';
            }
        }
        // 3. Emergency without prayer: Elbereth or quaff.
        if (this.onElbereth >= 0 && !(this.elbPos && this.elbPos[0] === hx && this.elbPos[1] === hy)) this.onElbereth = -1;
        // A hit can scuff a dust engraving: after damage, write it again.
        if (this.onElbereth >= 0 && this.hpHist.length >= 2 && this.hpHist.at(-2) > st.hp && this.onElbereth < this.cmds - 1) { this.onElbereth = -1; this.lastElbAt = -99; this.stats.elbBroken = (this.stats.elbBroken || 0) + 1; }
        if (hpFrac < 0.4 && hostileAdj.length && !(canPray && lowHp)) {
            const respects = hostileAdj.every((m) => this.respectsElbereth(m));
            if (respects && this.onElbereth < 0 && !st.lev && !this.lvl.shop.has(idx(hx, hy)) && (this.lastElbAt ?? -99) < this.cmds - 3) {
                this.lastElbAt = this.cmds; this.elbPos = [hx, hy]; this.why('elbereth'); return 'E';
            }
            const pot = [...this.mem.inv].find(([, it]) => it.cls === 'Potions' && /healing/u.test(it.name));
            if (pot) { this.intent = { kind: 'quaff', letter: pot[0] }; this.stats.quaff++; this.why('quaff-heal'); return 'q'; }
            if (here === K.UP && this.dlvl > 1) { this.stats.flee++; this.why('flee-up'); return '<'; }
        }
        // On Elbereth and hurt: rest there unless something ignores it.
        if (this.onElbereth >= 0 && hpFrac < 0.8 && !this.off('elb-rest')) {
            if (!hostileAdj.some((m) => !this.respectsElbereth(m))) { this.stats.rest++; this.why('elb-rest'); return this.count(5, 's'); }
        }
        // 4. Fight adjacent hostiles.
        if (hostileAdj.length && !this.off('fight')) {
            const tgt = this.pickTarget(hostileAdj);
            if (tgt) {
                this.attackTarget = [tgt.x, tgt.y];
                this.onElbereth = -1;
                this.stats.fight++; this.why(`fight ${tgt.ch}`);
                const dk = this.dirKey(tgt.x - hx, tgt.y - hy);
                if (this.role === 'Wizard' && (st.pw ?? 0) >= 5 && tgt.ch !== 'I' && !this.mem.noForceBolt && (this.castBlockUntil ?? 0) < this.cmds && !/weak|faint/u.test(st.hunger)) { this.intent = { kind: 'cast', spell: 'force bolt', dir: dk }; this.stats.cast = (this.stats.cast || 0) + 1; return 'Z'; }
                return `F${dk}`;
            }
            // Nothing meleeable (unidentified): wait a turn.
            this.waitAdj = (this.waitAdj || 0) + 1;
            if (this.waitAdj % 6 !== 0 && !this.off('wait-adj')) { this.why('wait-adj'); return 's'; }
        }
        // Too heavy: drop junk (heaviest kinds first).
        if (st.burden && !hostileAdj.length && (this.lastDropAt ?? -99) < this.cmds - 3 && !this.lvl.shop.has(idx(hx, hy))) {
            const order = [/boulder|statue|iron ball|heavy iron|chain\b/u, /\b(chest|large box|ice box)\b/u, /\b(rocks?|stones?|gray stone)\b/u, /corpse|\btins?\b|eggs?\b/u,
                /\b(plate mail|crystal plate|bronze plate|splint|banded|chain mail|ring mail|scale mail|studded|orcish chain|mithril|dragon)\b/u, /\b(two-handed|battle-axe|halberd|bardiche|glaive|lance|morning star|flail|mace|axe|pick-axe|mattock|club|quarterstaff|spear|trident|crossbow|bow\b)/u,
                /\b(helmet|helm|shield|boots|gloves|gauntlets|cloak)\b/u, /\b(spellbook|candle|lamp|whistle|mirror|bag|sack|towel|blindfold|figurine|horn|drum|harp|flute|saddle|leash|tin opener|can of grease)\b/u];
            let drop = null;
            for (const re of order) { drop = [...this.mem.inv].find(([L, it]) => re.test(it.name) && !it.worn && !it.wielded && !/\bpick-axe\b/u.test(it.name) || (re.test(it.name) && /pick-axe|mattock/u.test(it.name) && st.burden !== 'Burdened' && !it.wielded)); if (drop) break; }
            if (drop) { this.lastDropAt = this.cmds; this.mem.inv.delete(drop[0]); this.stats.drop = (this.stats.drop || 0) + 1; this.why(`drop ${drop[1].name.slice(0, 20)}`); this.intent = { kind: 'drop', letter: drop[0] }; return 'd'; }
            if (this.mem.invStale === false && (this.lastInvForDrop ?? -999) < this.cmds - 200) { this.lastInvForDrop = this.cmds; this.mem.invStale = true; }
        }
        // Ranged attacks: arrows from a wielded bow, or thrown missiles.
        const shot = this.off('throw') || this.off('fire') ? null : this.rangedShot(hx, hy, mons, st);
        if (shot) return shot;
        // 5. Hunger.
        if ((st.hunger === 'hungry' || st.hunger === 'weak' || st.hunger === 'faint') && !hostileAdj.length && !this.off('eat') && !this.off('to-corpse') && !this.off('eat-corpse')) {
            const k = this.lastKill;
            if (k && k.key === this.levelKey && T - k.t < 30) {
                if (k.x === hx && k.y === hy) { this.intent = { kind: 'eatCorpse' }; this.stats.eat++; this.why('eat-corpse'); this.eatKill = k; this.lastKill = null; return 'e'; }
                const path = this.pathTo([[k.x, k.y]], 12);
                if (path) { this.why('to-corpse'); return this.stepKey(path); }
            }
            if ((this.mem.noFoodAt ?? -1e9) < T - 150 && (this.overloadedAt ?? -99) < this.cmds - 20) { this.intent = { kind: 'eatPack' }; this.stats.eat++; this.why('eat'); return 'e'; }
        }
        // Eat a fresh kill when not satiated.
        if (st.hunger === '' && !this.off('to-kill') && !this.off('eat-kill') && this.lastKill && this.lastKill.key === this.levelKey && T - this.lastKill.t < 25 && !near.length && this.corpseNameOk(this.lastKill.name)) {
            const k = this.lastKill;
            if (k.x === hx && k.y === hy) { this.intent = { kind: 'eatCorpse' }; this.eatKill = k; this.lastKill = null; this.stats.eat++; this.why('eat-kill'); return 'e'; }
            const path = cheb(k.x, k.y, hx, hy) <= 6 ? this.pathTo([[k.x, k.y]], 10) : null;
            if (path && path.length) { this.why('to-kill'); return this.stepKey(path); }
            if (!path) this.lastKill = null;
        }
        // 6. Rest when hurt and nothing is near.
        const restAt = this.opts.restAt ?? 0.6;
        if ((hpFrac < restAt || (this.restUntilHp && st.hp < this.restUntilHp)) && !near.length && !this.off('rest') && !st.hunger.match(/weak|faint/u)) {
            this.restUntilHp = Math.ceil(st.hpmax * 0.9);
            this.stats.rest++; this.why('rest');
            return this.count(hpFrac < 0.3 ? 20 : 10, 's');
        }
        if (st.hp >= this.restUntilHp) this.restUntilHp = 0;
        // Status problems that pass with time.
        if ((st.blind || st.stun || st.conf || st.hallu) && !near.length && !this.off('wait-status')) { this.why('wait-status'); return this.count(5, 's'); }
        // 7. Items here.
        if ((this.hereAt === this.cmds - 1 || this.hereAt === this.cmds - 2) && /lichen corpse/u.test(this.hereText || '') && /hungry|weak|faint/u.test(st.hunger) && !hostileAdj.length) {
            this.hereText = ''; this.intent = { kind: 'eatCorpse' }; this.stats.eat++; this.why('eat-lichen'); return 'e';
        }
        if (this.hereAt === this.cmds - 1 || this.hereAt === this.cmds - 2) {
            const txt = this.hereText || '';
            this.hereText = '';
            if (!this.lvl.shop.has(idx(hx, hy)) && !st.burden && (wantItem(txt, this) || /There are (?:several|many) objects here|Things that are here/u.test(txt) && this.chance(0.7))) {
                this.stats.pickup++; this.intent = { kind: 'pickup' }; this.why('pickup'); return ',';
            }
        }
        // 8. Wear new armour.
        if (this.newItem) {
            const it = this.mem.inv.get(this.newItem); const L = this.newItem; this.newItem = null;
            if (it && it.cls === 'Armor' || it && /\b(armor|mail|helmet|helm|cap|hat|boots|shoes|gloves|gauntlets|cloak|robe|shield|apron|jacket|coat|tunic|mithril)\b/u.test(it.name) && !/corpse/u.test(it.name)) {
                if (!near.length && this.wearOk(L)) { this.intent = { kind: 'wear', letter: L }; this.stats.wear++; this.why('wear-new'); return 'W'; }
            }
        }
        // 9. Read unknown scrolls when safe (occasionally).
        // 10. Descend / explore.
        return this.explore(hx, hy, st, near);
    }

    throwable() {
        let best = null; let bs = 0;
        for (const [L, it] of this.mem.inv) {
            if (it.wielded || it.worn) continue;
            const n = it.name;
            const sc = /\bdaggers?\b/u.test(n) ? 5 : /\b(darts?|shuriken|throwing stars?|knives|knife)\b/u.test(n) ? 4 : /\b(spears?|javelins?)\b/u.test(n) ? 3 : /\b(arrows?|crossbow bolts?|ya)\b/u.test(n) ? 2 : /\b(flint stones?|rocks?)\b/u.test(n) && !/\bgray\b/u.test(n) ? 1 : 0;
            if (sc > bs) { bs = sc; best = L; }
        }
        return best;
    }

    junk() {
        for (const [L, it] of this.mem.inv) {
            if (it.wielded || it.worn) continue;
            if (/\b(gems?|stones?|rocks?|glass|daggers?|darts?|arrows?|knives|knife|spears?|axe|club|mace|flail|aklys|boomerang|whip|crossbow bolts?|orcish|elven|dwarvish)\b/u.test(it.name) && !/luckstone|loadstone|corpse|armor|mail|helm|shield|boots|gloves|cloak/u.test(it.name)) return L;
        }
        return null;
    }

    rangedShot(hx, hy, mons, st) {
        if (st.blind || st.conf || st.stun || this.lvl.shop.has(idx(hx, hy))) return null;
        const bow = this.role === 'Ranger' && [...this.mem.inv.values()].some((it) => it.wielded && /\bbow\b/u.test(it.name)) && !this.mem.noAmmo;
        let thr = bow ? null : this.throwable();
        const stuck = (this.lvl.unreach || 0) > 30 || (this.noDownPath || 0) > 30 || (this.blockWait || 0) >= 4;
        if (!bow && !thr && stuck) thr = this.junk();
        // A Wizard's force bolt reaches a floating eye without touching it.
        const bolt = !bow && !thr && this.role === 'Wizard' && (st.pw ?? 0) >= 5 && !this.mem.noForceBolt && (this.castBlockUntil ?? 0) < this.cmds && !/weak|faint/u.test(st.hunger);
        if (!bow && !thr && !bolt) return null;
        const known = (m) => { const L = this.looked?.get(`${m.x},${m.y}`); if (L && L.ch === m.ch && L.cmd > this.cmds - 10) return !L.tame && !L.peaceful; if (this.mem.pet && m.ch === this.mem.pet.ch && m.fg === this.mem.pet.fg) return false; return !this.mayBePeaceful(m, this.monInfo(m)) && Boolean(this.monInfo(m)); };
        const list = mons.filter((m) => m.ch !== 'I' && !this.isPeacefulAt(m.x, m.y) && known(m)).sort((a, b) => cheb(a.x, a.y, hx, hy) - cheb(b.x, b.y, hx, hy));
        for (const m of list) {
            const dx = m.x - hx; const dy = m.y - hy; const d = cheb(m.x, m.y, hx, hy);
            if (d > 6 || !(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) continue;
            const passive = this.isPassive(m);
            const info = this.monInfo(m);
            if (!passive && info && info.speed === 0) continue;
            if (!bow && !passive && d < 2) continue;
            if (passive && !(m.ch === 'e' && d <= 4)) continue;
            const sx = Math.sign(dx); const sy = Math.sign(dy); let clear = true;
            for (let k = 1; k < d; k++) { const x = hx + sx * k; const y = hy + sy * k; if (!this.passable(x, y) || this.monAt(x, y)) { clear = false; break; } }
            if (!clear) continue;
            const dk = this.dirKey(sx, sy);
            this.attackTarget = [m.x, m.y]; this.stats.ranged = (this.stats.ranged || 0) + 1;
            if (bow) { this.why(`fire ${m.ch}`); this.intent = { kind: 'dir', dir: dk }; return `f`; }
            if (!thr) { if (!passive) continue; this.why(`bolt ${m.ch}`); this.intent = { kind: 'cast', spell: 'force bolt', dir: dk }; return 'Z'; }
            this.why(`throw ${m.ch}`); this.intent = { kind: 'throw', letter: thr, dir: dk };
            const it = this.mem.inv.get(thr); const q = Number((it.name.match(/^(\d+) /u) || [0, 1])[1]);
            if (q <= 1) this.mem.inv.delete(thr); else it.name = it.name.replace(/^\d+ /u, `${q - 1} `);
            return 't';
        }
        return null;
    }

    hasFood() { return [...this.mem.inv.values()].some((it) => SAFE_FOOD_RE.test(it.name) && !/corpse/u.test(it.name)); }

    // Monsters of a kind that may be peaceful are looked at one by one;
    // others once per glyph (the species a glyph showed is remembered).
    mayBePeaceful(m, info) {
        if (m.ch === '@' || m.ch === '&' || m.ch === 'A') return true;
        if ((m.ch === 'h' || m.ch === 'G') && /dwarf|gnome/u.test(this.race)) return true;
        if (m.ch === 'o' && this.race === 'orc') return true;
        if (this.branch === 'M' && /[hG]/u.test(m.ch) && this.mem.minetown) return true;
        if (info && info.peace) return true;
        return false;
    }

    needLook(m) {
        if (m.ch === 'I') return false;
        if ((this.cursorBroken || 0) >= 5) return false;
        const L = this.looked?.get(`${m.x},${m.y}`);
        if (L && L.ch === m.ch && L.cmd > this.cmds - 15) return false;
        if (this.mem.pet && m.ch === this.mem.pet.ch && m.fg === this.mem.pet.fg) return !this.isPetAt(m.x, m.y);
        const g = this.mem.glyphName?.get(`${m.ch}${m.fg}`);
        if (g && !this.mayBePeaceful(m, g)) return false;
        const cands = MON_BY_GLYPH.get(`${m.ch}${m.fg}`) || MON_BY_GLYPH.get(`${m.ch}${m.fg === 8 ? 0 : m.fg}`) || [];
        if (!cands.length) return true;
        if (cands.some((c) => neverMelee(c, this) || this.mayBePeaceful(m, c))) return true;
        if (/[dfu]/u.test(m.ch) && !this.mem.pet && (this.st.t ?? 0) < 50) return true;
        return false;
    }

    // A monster the bot must not touch (passive or exploding).
    isPassive(m) {
        if (m.ch === 'I') return false;
        const info = this.monInfo(m);
        if (info) return neverMelee(info, this);
        const cands = MON_BY_GLYPH.get(`${m.ch}${m.fg}`) || [];
        return cands.length > 0 && cands.some((c) => neverMelee(c, this));
    }

    monInfo(m) {
        const L = this.looked?.get(`${m.x},${m.y}`);
        if (L && L.ch === m.ch && L.cmd > this.cmds - 20) return L.m;
        const g = this.mem.glyphName?.get(`${m.ch}${m.fg}`);
        if (g) return g;
        const cands = MON_BY_GLYPH.get(`${m.ch}${m.fg}`) || [];
        if (cands.length === 1) return cands[0];
        return null;
    }

    respectsElbereth(m) {
        if (m.ch === '@' || m.ch === 'A') return false;
        const info = this.monInfo(m);
        if (info && /minotaur|shopkeeper|guard|priest/u.test(info.names[0])) return false;
        return true;
    }

    pickTarget(list) {
        let best = null; let bestS = -1e9;
        for (const m of list) {
            const L = this.looked?.get(`${m.x},${m.y}`);
            if (L && L.cmd > this.cmds - 20 && (L.tame || L.peaceful)) continue;
            const info = L && L.cmd > this.cmds - 20 ? L.m : this.monInfo(m);
            const cands = info ? [info] : (MON_BY_GLYPH.get(`${m.ch}${m.fg}`) || []);
            if (m.ch !== 'I' && cands.length && cands.every((c) => neverMelee(c, this))) continue;
            if (m.ch !== 'I' && !info && cands.some((c) => neverMelee(c, this))) continue;
            const s = (info ? info.dmg : 3) + (m.ch === 'I' ? -1 : 0);
            if (s > bestS) { bestS = s; best = m; }
        }
        return best;
    }

    stepAway(hx, hy, threats) {
        let best = null; let bestD = -1;
        for (const [dx, dy] of DIRS8) {
            const x = hx + dx; const y = hy + dy;
            if (!this.passable(x, y, hx, hy)) continue;
            if (this.monAt(x, y)) continue;
            const d = Math.min(...threats.map((t) => cheb(t.x, t.y, x, y)));
            if (d > bestD) { bestD = d; best = [dx, dy]; }
        }
        if (!best || bestD < 2) return null;
        this.lastMoveFrom = [hx, hy]; this.lastMoveTo = { x: hx + best[0], y: hy + best[1] };
        this.pendingMove = { from: [hx, hy], to: [hx + best[0], hy + best[1]], cmd: this.cmds };
        return this.dirKey(best[0], best[1]);
    }

    trackPet(hx, hy) {
        const pet = this.mem.pet;
        if (!pet) {
            // At the start the pet stands beside the hero.
            if ((this.st.t ?? 99) <= 2) {
                const c = this.monsters.find((m) => cheb(m.x, m.y, hx, hy) === 1 && /[dfu]/u.test(m.ch));
                if (c) { this.mem.pet = { ch: c.ch, fg: c.fg }; this.petPos = [c.x, c.y]; }
            }
            return;
        }
        if (this.petSuspect != null && this.cmds - this.petSuspect < 15) { const L = this.petPos && this.looked?.get(`${this.petPos[0]},${this.petPos[1]}`); if (!L?.tame) this.petPos = null; return; }
        let best = null; let bd = 99;
        for (const m of this.monsters) {
            if (m.ch !== pet.ch) continue;
            if (m.fg !== pet.fg && !m.ul && !m.inv) continue;
            const ref = this.petPos || [hx, hy];
            const d = cheb(m.x, m.y, ref[0], ref[1]);
            if (d < bd) { bd = d; best = m; }
        }
        if (best && bd <= (this.petPos ? 3 : 8)) this.petPos = [best.x, best.y]; else if (bd > 3) this.petPos = null;
    }

    isPetAt(x, y) { return this.petPos && this.petPos[0] === x && this.petPos[1] === y; }
    isPeacefulAt(x, y) {
        const u = this.lvl?.peaceful.get(idx(x, y));
        if (u && u > this.cmds) return true;
        const L = this.looked?.get(`${x},${y}`);
        const c = this.rows?.[y]?.cells[x];
        return Boolean(L && L.cmd > this.cmds - 30 && (L.peaceful || L.tame) && (!c || c.ch === L.ch));
    }
    monAt(x, y) { return this.monsters.find((m) => m.x === x && m.y === y); }

    // Build the map grid from the screen.
    buildGrid(rows, hx, hy) {
        const g = new Uint8Array(W * H);
        this.monsters = [];
        const lv = this.lvl;
        const maxY = Math.min(21, (this.st.firstRow ?? 22) - 1);
        for (let y = 1; y <= maxY; y++) {
            const cells = rows[y].cells;
            for (let x = 0; x < W; x++) {
                const c = cells[x];
                let k = classify(c);
                if (x === hx && y === hy) { k = K.HERO; }
                else if ((k === K.MON || k === K.UNSEEN) && lv.statues?.has(idx(x, y))) k = K.OBJ;
                else if (k === K.MON) this.monsters.push({ x, y, ch: c.ch, fg: c.fg, ul: c.ul, inv: c.inv });
                else if (k === K.UNSEEN) this.monsters.push({ x, y, ch: 'I', fg: 7 });
                g[idx(x, y)] = k;
                if (k !== K.MON && k !== K.HERO && k !== K.UNSEEN && k !== K.BLANK) lv.mem[idx(x, y)] = k;
                if (k === K.DOWN) lv.downs.add(idx(x, y));
                if (k === K.UP) lv.ups.add(idx(x, y));
            }
        }
        // Remove stair notes that the screen contradicts (seen as other terrain).
        for (const set of [lv.downs, lv.ups]) for (const i of set) { const k = g[i]; if (k !== K.DOWN && k !== K.UP && k !== K.MON && k !== K.HERO && k !== K.OBJ && k !== K.UNSEEN) set.delete(i); }
        // Doors in wall lines without colour: a '|' between '-' walls or a
        // '-' between '|' walls is an open door.
        for (let y = 1; y <= maxY; y++) for (let x = 1; x < W - 1; x++) {
            const i = idx(x, y);
            if (g[i] !== K.WALL || rows[y].cells[x].dec) continue;
            const ch = rows[y].cells[x].ch;
            const L = rows[y].cells[x - 1].ch; const R = rows[y].cells[x + 1].ch; const U = rows[y - 1]?.cells[x].ch; const D = rows[y + 1]?.cells[x].ch;
            if (ch === '|' && (L === '-' || R === '-') && U !== '|' && D !== '|') g[i] = K.DOOR;
            if (ch === '-' && (U === '|' || D === '|') && L !== '-' && R !== '-') g[i] = K.DOOR;
            // Without colour an open door looks like a wall: a wall glyph
            // with a corridor beside it is taken for a door (a failed move
            // blocks it again).
            if (this.noColor && g[i] === K.WALL && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (g[idx(x + dx, y + dy)] === K.CORR || (g[idx(x + dx, y + dy)] === K.HERO && lv.mem[idx(x + dx, y + dy)] === K.CORR)) && [K.FLOOR, K.OBJ, K.MON, K.HERO, K.BLANK].includes(g[idx(x - dx, y - dy)]))
                && !(ch === '-' && g[idx(x - 1, y)] === K.WALL && g[idx(x + 1, y)] === K.WALL && rows[y].cells[x - 1].ch === '-' && rows[y].cells[x + 1].ch === '-')
                && !(ch === '|' && rows[y - 1]?.cells[x].ch === '|' && rows[y + 1]?.cells[x].ch === '|')) g[i] = K.DOOR;
        }
        if (this.noColor) for (let y = 1; y <= maxY; y++) for (let x = 1; x < W - 1; x++) {
            const i = idx(x, y);
            if (g[i] === K.OBJ && rows[y].cells[x].ch === '+' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[idx(x + dx, y + dy)] === K.WALL)) g[i] = K.CDOOR;
        }
        for (const i of lv.locked.keys()) if (g[i] === K.OBJ) g[i] = K.CDOOR;
        this.underHero = lv.mem[idx(hx, hy)] || K.FLOOR;
        this.grid = g;
    }

    passable(x, y, fx, fy) {
        if (x < 0 || x >= W || y < 1 || y > 21) return false;
        const i = idx(x, y);
        let k = this.grid[i];
        if (k === K.MON || k === K.UNSEEN || k === K.HERO) k = this.lvl.mem[i] || K.FLOOR;
        if (!PASSABLE.has(k) && k !== K.CDOOR && k !== K.BOULDER) return false;
        if (k === K.BOULDER && (this.branch === 'S' || (this.lvl.locked.get(i) ?? 0) > 20)) return false;
        const b = this.lvl.blocked.get(i); if (b && b > this.cmds) return false;
        if (fx !== undefined && fx !== x && fy !== y) {
            const fk = this.lvl.mem[idx(fx, fy)];
            if (k === K.DOOR || fk === K.DOOR || k === K.CDOOR) return false;
            if (this.lvl.noDiag.has(i) || this.lvl.noDiag.has(idx(fx, fy))) return false;
            const e = this.lvl.noDiagEdge?.get(`${idx(fx, fy)}>${i}`); if (e && e > this.cmds) return false;
        }
        if (k === K.CDOOR && (this.lvl.locked.get(i) ?? -1) > 25) return false;
        return true;
    }

    // Dijkstra over the grid from the hero to any goal cell; returns the
    // path as a list of [x, y] (first step first).
    pathTo(goals, maxLen = 400, opts = {}) {
        const [hx, hy] = this.hero;
        const goalSet = new Set(goals.map(([x, y]) => idx(x, y)));
        if (goalSet.has(idx(hx, hy))) return [];
        const dist = new Float32Array(W * H).fill(Infinity); const prev = new Int32Array(W * H).fill(-1);
        const start = idx(hx, hy); dist[start] = 0;
        const heap = [[0, start]];
        const push = (d, i) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
        const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1; const r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
        let found = -1;
        while (heap.length) {
            const [d, i] = pop();
            if (d > dist[i]) continue;
            if (goalSet.has(i)) { found = i; break; }
            if (d > maxLen) break;
            const x = i % W; const y = (i - x) / W;
            for (const [dx, dy] of DIRS8) {
                const nx = x + dx; const ny = y + dy; const j = idx(nx, ny);
                if (!goalSet.has(j) && !this.passable(nx, ny, x, y)) continue;
                if (i === start && (this.avoidAdjUntil ?? 0) > this.cmds && (this.grid[j] === K.MON || this.grid[j] === K.UNSEEN) && !this.isPetAt(nx, ny)) continue;
                if (goalSet.has(j) && !this.passable(nx, ny, x, y) && !opts.goalAnyway) continue;
                let c = 1;
                const k = this.grid[j];
                if (k === K.MON) c += this.isPetAt(nx, ny) ? 2 : 12;
                if (k === K.UNSEEN) c += 6;
                const mk = this.lvl.mem[j];
                if (mk === K.TRAP || k === K.TRAP) c += 25;
                if (k === K.CDOOR) c += (this.lvl.locked.get(j) ?? -1) >= 0 ? 12 : 3;
                if (k === K.BOULDER) c += 10;
                if (this.lvl.shop.has(j)) c += 15;
                if (mk === K.WEB) c += 25;
                const nd = d + c;
                if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); }
            }
        }
        if (found < 0) return null;
        const path = []; let c = found;
        while (c !== start) { path.push([c % W, (c - c % W) / W]); c = prev[c]; }
        path.reverse();
        this.pathCost = dist[found];
        return path;
    }

    stepKey(path) {
        const [hx, hy] = this.hero;
        const [nx, ny] = path[0];
        const dx = nx - hx; const dy = ny - hy;
        const k = this.grid[idx(nx, ny)];
        // A monster (not the pet) on the next square: wait for it to move,
        // then route around it for a while.
        if ((k === K.MON || k === K.UNSEEN) && !this.isPetAt(nx, ny)) {
            // A floating eye that has blocked the only way for a long time:
            // hit it at full HP with nothing else about (uhitm.c passive():
            // it paralyses only if it survives the hit, two times in three).
            const mm = this.monAt(nx, ny);
            if (mm && mm.ch === 'e' && this.isPassive(mm)) {
                const T = this.st.t ?? this.cmds;
                if (!this.eBlock || this.eBlock.x !== nx || this.eBlock.y !== ny) this.eBlock = { x: nx, y: ny, t: T };
                const others = this.monsters.filter((m) => m !== mm && !this.isPetAt(m.x, m.y) && cheb(m.x, m.y, hx, hy) <= 10).length;
                if (T - this.eBlock.t > 300 && this.st.hp >= this.st.hpmax && !others && (this.st.xl ?? 1) >= 3 && !this.throwable()) {
                    this.attackTarget = [nx, ny]; this.stats.eyeHit = (this.stats.eyeHit || 0) + 1; this.whyS += ' eye-hit'; return `F${this.dirKey(dx, dy)}`;
                }
            }
            this.blockWait = (this.blockWait || 0) + 1;
            if (this.blockWait >= 12) { this.avoidAdjUntil = this.cmds + 40; this.blockWait = 0; }
            this.whyS += ' blocked'; return 's';
        }
        this.blockWait = 0;
        this.lastMoveFrom = [hx, hy];
        const cell = this.rows[ny].cells[nx];
        this.lastMoveTo = { x: nx, y: ny, ch: cell.ch, fg: cell.fg };
        if (k === K.CDOOR && (this.lvl.locked.get(idx(nx, ny)) ?? -1) >= 0) {
            this.kickAt = idx(nx, ny); this.stats.kick++; this.lvl.locked.set(this.kickAt, this.lvl.locked.get(this.kickAt) + 1);
            this.intent = { kind: 'dir', dir: this.dirKey(dx, dy) }; return '\x04';
        }
        // Long walks: travel saves keys (it stops short of closed doors).
        let tlen = path.findIndex(([x, y]) => this.grid[idx(x, y)] === K.CDOOR || this.grid[idx(x, y)] === K.MON || this.grid[idx(x, y)] === K.UNSEEN || this.grid[idx(x, y)] === K.BOULDER);
        if (tlen < 0) tlen = path.length;
        if (tlen >= 8 && !this.numpad && (this.cursorBroken || 0) < 5 && this.cmds >= (this.noTravelUntil ?? 0) && !this.monsters.some((m) => cheb(m.x, m.y, hx, hy) <= 5 && !this.isPetAt(m.x, m.y))) {
            const [tx, ty] = path[tlen - 1];
            {
                this.intent = { kind: 'travel', x: tx, y: ty }; this.stats.travel++;
                this.pendingMove = { from: [hx, hy], to: [tx, ty], cmd: this.cmds, travel: true };
                return '_';
            }
        }
        this.pendingMove = { from: [hx, hy], to: [nx, ny], cmd: this.cmds, mon: k === K.MON || k === K.UNSEEN };
        return this.dirKey(dx, dy);
    }

    // Unresolved blank cells: not adjacent to any visited cell.
    frontier() {
        const lv = this.lvl; const g = this.grid;
        const resolved = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) if (lv.visited[i]) { const x = i % W; const y = (i - x) / W; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx; const ny = y + dy; if (nx >= 0 && nx < W && ny >= 0 && ny < H) resolved[idx(nx, ny)] = 1; } }
        const out = [];
        for (let y = 1; y <= 21; y++) for (let x = 0; x < W; x++) {
            const i = idx(x, y);
            if (lv.visited[i]) continue;
            let k = g[i]; if (k === K.MON || k === K.UNSEEN) k = lv.mem[i] || K.FLOOR;
            if (!(k === K.FLOOR || k === K.CORR || k === K.DOOR || k === K.DOORWAY || k === K.OBJ || k === K.CDOOR || k === K.UP || k === K.DOWN || k === K.FOUNTAIN || k === K.ALTAR || k === K.BOULDER)) continue;
            if (k === K.BOULDER && !this.passable(x, y)) continue;
            let open = false;
            for (const [dx, dy] of DIRS8) { const nx = x + dx; const ny = y + dy; if (ny < 1 || ny > 21 || nx < 0 || nx >= W) continue; const j = idx(nx, ny); if (g[j] === K.BLANK && !resolved[j]) { open = true; break; } }
            if (open) out.push([x, y]);
        }
        this.resolved = resolved;
        return out;
    }

    allowedDepth() {
        const xl = this.st.xl || 1; const pace = Math.max(1.6, this.opts.pace ?? 1.6);
        let d = 2 + Math.floor(xl * pace);
        if ((this.st.hpmax ?? 0) < 20) d = Math.min(d, 4);
        if ((this.st.ac ?? 10) <= 3) d += 1;
        return Math.max(2, d);
    }

    explore(hx, hy, st, near) {
        const lv = this.lvl;
        const T = st.t ?? this.cmds;
        const here = this.underHero;
        const deeper = (this.dlvl ?? 1) < this.allowedDepth();
        // Goal routing: branch choices.
        const goal = this.routeGoal();
        if (goal === 'up' && here === K.UP && !near.length && !(this.routeAvoidUp && this.routeAvoidUp.has(idx(hx, hy)))) { this.stats.ascend++; this.why('route-up'); return '<'; }
        // Leave the level when it is explored, or after a long stay.
        const front = this.frontier();
        // Take known down stairs soon: exploring a level fully rarely pays.
        const levelOld = lv.cmds > Math.min(500, (this.opts.levelCmds ?? 1800) * 0.3);
        const starving = /hungry|weak|faint/u.test(st.hunger) && !this.hasFood();
        const wantDown = goal === 'down' || (goal !== 'up' && (deeper || (starving && (this.dlvl ?? 1) <= this.allowedDepth())) && (front.length === 0 || levelOld || starving));
        if (wantDown && lv.downs.size && !this.off('to-down') && !this.off('lev-wait') && !this.off('descend')) {
            if (here === K.DOWN) {
                // Wait briefly for a visible pet.
                if (this.petPos && cheb(this.petPos[0], this.petPos[1], hx, hy) > 1 && cheb(this.petPos[0], this.petPos[1], hx, hy) < 7 && this.waitPet < 10 && !near.length) { this.waitPet++; this.why('wait-pet'); return 's'; }
                if (st.lev) { this.levStuck = (this.levStuck || 0) + 1; this.why('lev-wait'); return this.count(10, 's'); }
                // Overview once before leaving: it now lists what the level held
                // (the Oracle's centre, a temple, shops).
                if ((lv.ovLeave ?? -1e9) < this.cmds - 300) { lv.ovLeave = this.cmds; this.reading = 'overview'; this.why('overview-leave'); return '\x0f'; }
                this.waitPet = 0; this.stats.descend++; this.why('descend'); return '>';
            }
            const downs = [...lv.downs].map((i) => [i % W, (i - i % W) / W]).filter(([x, y]) => !(this.routeAvoid && this.routeAvoid.has(idx(x, y))));
            const p = this.pathTo(downs);
            if (p && p.length) { this.why('to-down'); this.noDownPath = 0; return this.stepKey(p); }
            this.noDownPath = (this.noDownPath || 0) + 1;
        }
        if (goal === 'up' && lv.ups.size && !this.off('to-up')) {
            const ups = [...lv.ups].map((i) => [i % W, (i - i % W) / W]).filter(([x, y]) => !(this.routeAvoidUp && this.routeAvoidUp.has(idx(x, y))));
            const p = this.pathTo(ups.length ? ups : [...lv.ups].map((i) => [i % W, (i - i % W) / W]));
            if (p && p.length) { this.why('to-up'); return this.stepKey(p); }
        }
        // Visit nearby objects of useful classes once (the message on
        // arrival says what they are).
        if (!near.length && !st.burden && !this.off('to-obj')) {
            lv.objSeen ??= new Map();
            const objs = [];
            for (let y = 1; y <= 21; y++) for (let x = 0; x < W; x++) {
                const i = idx(x, y);
                if (this.grid[i] !== K.OBJ || lv.shop.has(i) || lv.statues?.has(i)) continue;
                const ch = this.rows[y].cells[x].ch;
                if (!'%[!?/="$)'.includes(ch)) continue;
                const seen = lv.objSeen.get(i);
                if (seen === ch || (seen && seen.length > 1)) continue;

                if (cheb(x, y, hx, hy) <= 12) objs.push([x, y]);
            }
            if (objs.length) {
                const p = this.pathTo(objs, 25);
                if (p && p.length) { const [tx, ty] = p.at(-1); if (p.length === 1) lv.objSeen.set(idx(tx, ty), this.rows[ty].cells[tx].ch); this.why(`to-obj ${tx},${ty}`); return this.stepKey(p); }
                for (const [x, y] of objs) lv.objSeen.set(idx(x, y), 'xx');
            }
        }
        if (front.length && !this.off('explore')) {
            const p = this.pathTo(front);
            if (p && p.length) { this.why(`explore ${p.at(-1)}`); lv.unreach = 0; return this.stepKey(p); }
            lv.unreach = (lv.unreach || 0) + 1;
            if (lv.unreach % 150 === 0) { lv.blocked = new Map([...lv.blocked].filter(([, u]) => u > this.cmds + 50000)); lv.noDiagEdge = new Map(); lv.fails = new Map(); this.stats.unblock = (this.stats.unblock || 0) + 1; }
        }
        // Nothing left to explore and no way down known: look at the bare
        // map (#terrain), since objects can hide a staircase.
        if (!lv.downs.size && (lv.terrainAt ?? -1e9) < this.cmds - 400) { lv.terrainAt = this.cmds; this.intent = { kind: 'terrain' }; this.why('terrain'); return '#terrain\n'; }
        // Stuck without a way down: dig one with a pick-axe or mattock.
        const pick = [...this.mem.inv].find(([, it]) => /\b(pick-axe|dwarvish mattock)\b/u.test(it.name));
        if (pick && deeper && !this.off('dig-down') && !lv.downs.size && lv.cmds > 600 && this.branch !== 'S' && !lv.noDig && !this.lvl.shop.has(idx(hx, hy)) && here !== K.UP) {
            this.intent = { kind: 'apply', letter: pick[0], dir: '>' }; this.stats.dig = (this.stats.dig || 0) + 1; this.why('dig-down'); return this.numpad ? '#apply\n' : 'a';
        }
        // Nothing to explore: search for hidden passages.
        if (this.TRACE) this.dbg = `fr=${front.slice(0, 6).map((c) => c.join(',')).join(' ')} wantDown=${wantDown} downs=${lv.downs.size} front=${front.length} deeper=${deeper} goal=${goal} nodp=${this.noDownPath || 0}`;
        const spot = this.searchSpot(hx, hy);
        if (spot && !this.off('search') && !this.off('to-search')) {
            if (spot[0] === hx && spot[1] === hy) { lv.searched[idx(hx, hy)] += 10; this.stats.search++; this.why('search'); return this.count(10, 's'); }
            const p = this.pathTo([spot]);
            if (p && p.length) { this.why(`to-search ${spot}`); return this.stepKey(p); }
            lv.searchGoal = null; lv.searched[idx(spot[0], spot[1])] = 99;
        }
        if (lv.downs.size && deeper) {
            const p = this.pathTo([...lv.downs].map((i) => [i % W, (i - i % W) / W]));
            if (p && p.length) { this.why('to-down2'); return this.stepKey(p); }
            if (here === K.DOWN) { this.why('descend2'); return '>'; }
        }
        // At the allowed depth with the level done: wait for monsters to
        // come (experience) by searching.
        if (!this.off('idle-search')) { this.stats.search++; this.why('idle-search'); return this.count(20, 's'); }
        // Everything is switched off here: take any known staircase.
        const stairs = [...lv.downs, ...lv.ups].map((i) => [i % W, (i - i % W) / W]);
        if (here === K.DOWN && !st.lev) { this.stats.descend++; this.why('any-down'); return '>'; }
        if (here === K.UP && this.dlvl > 1) { this.stats.ascend++; this.why('any-up'); return '<'; }
        const p = stairs.length ? this.pathTo(stairs) : null;
        if (p && p.length) { this.why('any-stair'); return this.stepKey(p); }
        this.why('stuck'); return this.count(5, 's');
    }

    // Where the route wants to go on this level: 'down', 'up' or null.
    routeGoal() {
        const m = this.mem; const d = this.dlvl ?? 1; const lv = this.lvl;
        const plan = this.opts.plan || 'mines-first';
        this.routeAvoid = null; this.routeAvoidUp = null;
        if (this.branch === 'S') return 'down'; // back to the Dungeons
        if (this.branch === 'M') {
            const done = m.minesDone || m.minetown || (d - (m.branchDlvl ?? d)) >= 5 || plan === 'main' || d >= this.allowedDepth();
            if (done) m.minesDone = true;
            return done ? 'up' : 'down';
        }
        if (this.branch !== 'D') return null;
        // Dungeons of Doom.
        // Back from the Mines: keep off the Mines staircase.
        if (lv.minesStairs != null && lv.downs.size >= 2) this.routeAvoid = new Set([lv.minesStairs]);
        // Sokoban: the only Dungeons level with two up staircases is the
        // one below the Oracle; take the up stairs the hero did not arrive by.
        if (!m.landmarks.sokoban && lv.ups.size >= 2 && d >= 5 && d <= 10 && !m.sokoTried.has(d) && lv.sokoStairs == null) {
            const other = [...lv.ups].filter((i) => i !== lv.arrivedAt);
            if (other.length) { this.routeAvoidUp = new Set([...lv.ups].filter((i) => !other.includes(i))); return 'up'; }
        }
        if (lv.sokoStairs != null) m.sokoTried.add(d);
        return null;
    }

    searchSpot(hx, hy) {
        const lv = this.lvl; const g = this.grid; const res = this.resolved;
        if (lv.searchGoal) { const [x, y] = lv.searchGoal; if (lv.searched[idx(x, y)] < (lv.searchGoalUntil ?? 30) && (lv.searchGoalCmd ?? 0) > this.cmds - 300) return lv.searchGoal; lv.searchGoal = null; }
        let best = null; let bestS = 0;
        for (let y = 1; y <= 21; y++) for (let x = 0; x < W; x++) {
            const i = idx(x, y);
            if (!lv.visited[i] || lv.searched[i] >= 45) continue;
            let unres = 0;
            for (let dy = -4; dy <= 4; dy++) for (let dx = -7; dx <= 7; dx++) { const nx = x + dx; const ny = y + dy; if (nx < 0 || nx >= W || ny < 1 || ny > 21) continue; const j = idx(nx, ny); if (g[j] === K.BLANK && !res[j]) unres++; }
            let adjWall = 0; let pass = 0;
            for (const [dx, dy] of DIRS8) { const k = g[idx(x + dx, y + dy)]; if (k === K.WALL) adjWall++; if (PASSABLE.has(k)) pass++; }
            const deadEnd = lv.mem[i] === K.CORR && pass <= 1 ? 60 : 0;
            if (lv.searched[i] >= (deadEnd ? 45 : 30)) continue;
            const s = unres + deadEnd + adjWall * 2 - lv.searched[i] - cheb(x, y, hx, hy) * 0.5;
            if (s > bestS) { bestS = s; best = [x, y]; }
        }
        if (bestS > 8) { lv.searchGoal = best; lv.searchGoalCmd = this.cmds; lv.searchGoalUntil = lv.searched[idx(best[0], best[1])] + 20; return best; }
        return null;
    }

    // Final summary at the end of a segment: overview and achievements.
    finish() {}
}

function parseItem(text) {
    return { name: text, worn: /\((?:being worn|on (?:left|right) hand|in use|embedded)/u.test(text), wielded: /\((?:weapon in hands?|wielded|weapons in hands)/u.test(text), cls: guessCls(text) };
}
function guessCls(n) {
    if (/\bgold pieces?\b/u.test(n)) return 'Coins';
    if (/spellbook/u.test(n)) return 'Spellbooks';
    if (/\bscrolls? /u.test(n)) return 'Scrolls';
    if (/\bpotions? /u.test(n)) return 'Potions';
    if (/\bwand\b/u.test(n)) return 'Wands';
    if (/\bring\b/u.test(n)) return 'Rings';
    if (/\bamulet\b/u.test(n)) return 'Amulets';
    if (SAFE_FOOD_RE.test(n) || /corpse|tin\b/u.test(n)) return 'Comestibles';
    if (/\b(armor|mail|helmet|helm|cap|hat|boots|shoes|gloves|gauntlets|cloak|robe|shield|apron|jacket|coat|tunic)\b/u.test(n)) return 'Armor';
    return '';
}
function promptLetters(t) {
    const sel = t.match(/\[([^\]]*)\]\s*$/u);
    if (!sel) return [];
    const spec = sel[1].split(' or ')[0];
    const letters = [];
    for (let i = 0; i < spec.length; i++) {
        if (spec[i + 1] === '-' && spec[i + 2] && /[a-zA-Z]/u.test(spec[i]) && /[a-zA-Z]/u.test(spec[i + 2])) {
            for (let c = spec.charCodeAt(i); c <= spec.charCodeAt(i + 2); c++) letters.push(String.fromCharCode(c));
            i += 2;
        } else if (/[a-zA-Z]/u.test(spec[i])) letters.push(spec[i]);
    }
    return letters;
}
function wantItem(text, b) {
    if (!text) return false;
    if (/corpse|boulder|statue|iron ball|chain|chest|large box|ice box|heavy iron|rock|stones?\b(?! of)/u.test(text) && !/gold|gem/u.test(text)) return false;
    if (/\bgold pieces?\b/u.test(text)) return true;
    if (/\b(daggers?|darts?|shuriken|knives|knife)\b/u.test(text) && !/cursed/u.test(text.replace(/uncursed/gu, ''))) return true;
    if (b.role === 'Ranger' && /\barrows?\b/u.test(text)) return true;
    if (SAFE_FOOD_RE.test(text)) return true;
    if (/\b(wand|potion|scroll|amulet)\b/u.test(text) && !/cursed/u.test(text.replace(/uncursed/gu, ''))) return true;
    if (/\b(helmet|helm|hard hat|cap|boots|shoes|gloves|gauntlets|cloak|shield|mithril)\b/u.test(text) && !/cursed/u.test(text.replace(/uncursed/gu, ''))) return true;
    return false;
}
