// Generate debug-mode games that leave Livesnap fields the corpus rarely or
// never sets at a command boundary (tools/livesnap-coverage/coverage.mjs
// lists them). Each family is a short scripted game; the keys are chosen by
// playing the port (phase2-adapter.mjs) and reading its state, so that, for
// example, #chat is aimed at the square the Oracle was created on. The C
// recording made from the keys is the reference: where the port and C part
// ways, the recording shows it.
//
// Usage: node livesnap-rare-state.mjs --count N --seed S --out-dir DIR
//            [--jsonl FILE] [--families a,b] [--prefix p]
// Writes DIR/<name>.session.json (a v5 recipe with tzOffset and
// configfile_path) for each game and FILE (default DIR/games.jsonl) with
// one {name, config, keys} line per game, as .cache/lead/oracle/p2x and
// livesnap-bb take them.
//
// Families and the fields they reach (FIELDS.md section):
//   lock-attempt     an interrupted lock or force attempt on a box: 12.1
//                    lockAttempt (usedTurns, method, magicKey, box)
//   terrain-loot     fountains, sinks, thrones and trees used until their
//                    one-time results occur: 8.2 fountainLooted,
//                    sinkLooted*, treeLooted, treeSwarmReleased (its
//                    thrones are sat on, which never loots them)
//   oracle           minor and major consultations: 5.1 events minorOracle
//                    and majorOracle, 11.3 remainingOracles
//   artifact-naming  #name gives an elven dagger the name Sting: 11.3
//                    artifacts named
//   monster-status   a cancelled monster and a photographed one: 6.1
//                    statuses.cancelled, monsterVitality.photographed
//   quest-leader     a chat with the quest leader, at experience level 1 or
//                    14, and sometimes an attack on him: 11.3 questState
//   throne-kick      a throne kicked until its gold comes loose: 8.2
//                    throneLooted
//   master-key       a Rogue's Master Key of Thievery on a box: 12.1
//                    lockAttempt.magicKey
//   town-fountain    quaffing from a Minetown fountain until it would dry
//                    up: 8.2 fountainWarned
//   option-flags     rc options ignintr, popup_dialog, !customcolors and
//                    boulder: 4.6 ignoreInterrupts, popupDialogs; 14
//                    customColors, boulderCodePoint
//
// Families for C state that ordinary play reaches but that the corpus
// never gave two values (round seven, 4 December 2026). They run only when
// named in --families:
//   shop-visit       a Minetown shop entered with or without a pick-axe,
//                    an item picked up, then paid for, carried out or
//                    taken off the level: 12.1
//                    lastShopkeeperPickComplaintMove and
//                    lastShopkeeperFollowMessageMove, 6.1 shopkeeper
//                    extra (bill, following, robbed, surcharge)
//   temple-donation  gold offered to Minetown's temple priest: 5.1
//                    divine protection, 6.1 priest extra
//   armor-theft      a nymph next to a hero putting on slow armor:
//                    12.1 takeoff cancelledPuttingOn (do_wear.c
//                    cancel_don() through steal.c stop_donning())
//   punishment-cycle a scroll of punishment read, the ball dragged and
//                    lifted, then removed by a scroll of remove curse:
//                    5.1 punishment after it ends
//   town-digging     a pick-axe applied to Minetown walls, trees, doors
//                    and fountains, and autodig tunnelling through rock:
//                    12.1 digging warned and quiet (dig.c watch_dig(),
//                    dig_check())
//
// Families for C members the corpus never gave a second value (round
// eight, 5 December 2026; .cache/lead/livesnap-coverage/r8 maps each to its
// FIELDS.md field). They also run only when named in --families:
//   option-changes   boolean options set in the rc file and toggled in
//                    play through #optionsfull, with m-prefixed moves and
//                    travel between: 4.6 mailEnabled, timedDelay,
//                    pickupStolen, showScore, silentBell, fireAssist;
//                    12.1 suppressPickup, firstTravelStep
//   tutorial-play    a game that starts in the tutorial, its character
//                    rerolled or a nudist or pauper, played for a while and
//                    left through a portal, the stairs or #quit: 11.6
//                    TutorialSuspension (hero.roleplay, inventory), 11.5
//                    the tutorial callbacks removed on exit
//   polymorph-forms  #polyself into several forms, each used for a few
//                    commands, sometimes back to the hero's own race: 5.1
//                    polymorph, appearance
//   tutorial-entered-later  a game played for a while (wishes for cursed,
//                    greased, eroded or artifact gear worn or carried,
//                    levels gained, a polymorph, a punishment, food eaten,
//                    a scroll read) and then taken into the tutorial by
//                    debug-mode ^V (do.c goto_level() calls tutorial(TRUE)
//                    for any arrival), played and left as tutorial-play
//                    does: 11.6 TutorialSuspension (hero, inventory,
//                    monsterVitality) of a hero who has played
//   tutorial-entered-from-depth  as tutorial-entered-later, with more of
//                    the hero changed first: a deeper level, the Amulet and
//                    invocation items, a lit lamp, part-eaten food, a locked
//                    or trapped box, corroded armour, a cream pie, two
//                    weapons, a prayer: 11.6 hero levels, events, carried
//                    items and inventory object flags
//   satiated-meal    food eaten past satiation, stopping or going on at
//                    eat.c's "Stop eating?": 12.1 meal.fullWarningGiven
//   terrain-levels   ^V to levels with water, ice or lava, mapped with ^F
//                    and left again: 11.2 levelMemory features
//
// The batch committed on 1 December 2026 used the first six families,
// --families quest-leader,lock-attempt,terrain-loot,oracle,artifact-naming,monster-status.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRng } from '../lib.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { createSession } = await import(path.join(REPO, 'phase2-adapter.mjs'));
const { memoryStorage } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
const G = await import(path.join(REPO, 'js/gstate.js'));
const { ROOM, FOUNTAIN, THRONE, TREE, DOOR, IS_WALL, MAGIC_PORTAL } = await import(path.join(REPO, 'js/const.js'));

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '10'));
const SEED = Number(arg('--seed', '20261201'));
// --out is the name tools/cstate/scenarios.sh passes.
const OUT = path.resolve(arg('--out', arg('--out-dir', 'livesnap-rare-state')));
const PREFIX = arg('--prefix', 'lrs-');
const rng = makeRng(SEED);

// Debug-mode characters; a lawful one for the artifact family.
const CHARACTERS = [
    { role: 'Valkyrie', race: 'human', gender: 'female', align: 'lawful' },
    { role: 'Samurai', race: 'human', gender: 'male', align: 'lawful' },
    { role: 'Barbarian', race: 'orc', gender: 'male', align: 'chaotic' },
    { role: 'Priest', race: 'elf', gender: 'female', align: 'chaotic' },
    { role: 'Archeologist', race: 'dwarf', gender: 'male', align: 'lawful' },
    { role: 'Knight', race: 'human', gender: 'female', align: 'lawful' },
];
const DIRS = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
const dirTo = (dx, dy) => Object.keys(DIRS).find((k) => DIRS[k][0] === Math.sign(dx) && DIRS[k][1] === Math.sign(dy));

// One game: a session of our adapter and the keys sent to it.
class Game {
    constructor(config) { this.config = config; this.keys = []; }
    async start(rerolls = 0) {
        const { session, observation } = await createSession(this.config, { storage: memoryStorage() });
        this.session = session;
        this.o = observation;
        // invent.c reroll_menu(), a pick-one menu before the game starts:
        // 'r' rerolls the character, 'p' keeps it.
        for (let i = 0; i <= rerolls && /Reroll this character\?/u.test(this.rows().join('\n')); i++)
            await this.press(i < rerolls ? 'r' : 'p');
        await this.settle();
    }
    get g() { return G.game; }
    top() { return this.o.screen.cells[0].map((c) => c.ch).join('').trimEnd(); }
    async press(text) {
        for (const ch of text) {
            if (this.o.phase === 'terminal') return;
            this.keys.push(ch);
            this.o = await this.session.step(ch);
        }
    }
    // Answer what stands between the game and its next command: --More--,
    // a debug-mode "Die?" (no), any other prompt (ESC).
    async settle(limit = 12) {
        for (let i = 0; i < limit && this.o.phase !== 'command' && this.o.phase !== 'terminal'; i++) {
            const t = this.top();
            await this.press(/Die\? \[yn\]/u.test(t) ? 'n' : /--More--/u.test(t) ? '\r' : '\x1b');
        }
    }
    async cmd(text) { await this.press(text); await this.settle(); }
    // The inventory letter the wish's "x - ..." line names.
    async wish(what) {
        await this.press(`\x17${what}\r`);
        const m = /^([a-zA-Z$]) - /u.exec(this.top());
        await this.settle();
        return m?.[1] ?? null;
    }
    // A wish whose "x - ..." line may follow other messages: the letter is
    // read from every top line until the next command.
    async wishThrough(what) {
        await this.press(`\x17${what}\r`);
        let letter = null;
        for (let i = 0; i < 12; i++) {
            letter ??= /^([a-zA-Z$]) - /u.exec(this.top())?.[1] ?? null;
            if (this.o.phase === 'command' || this.o.phase === 'terminal') break;
            const t = this.top();
            await this.press(/Die\? \[yn\]/u.test(t) ? 'n' : /--More--/u.test(t) ? '\r' : '\x1b');
        }
        letter ??= /^([a-zA-Z$]) - /u.exec(this.top())?.[1] ?? null;
        return letter;
    }
    async create(what) {
        await this.press(`\x07${what}\r`);
        if (/force .*\? \[yn\]/u.test(this.top())) await this.press('y');
        await this.settle();
    }
    hero() { return [this.g.u.ux, this.g.u.uy]; }
    monsters() { const out = []; for (let m = this.g.level.monlist; m; m = m.nmon) if (m.mhp > 0) out.push(m); return out; }
    // The direction of an adjacent monster whose name matches, or null.
    adjacent(re) {
        const [x, y] = this.hero();
        const m = this.monsters().find((mon) => re.test(mon.data.pmnames.filter(Boolean).join('/'))
            && Math.abs(mon.mx - x) <= 1 && Math.abs(mon.my - y) <= 1 && (mon.mx !== x || mon.my !== y));
        return m ? dirTo(m.mx - x, m.my - y) : null;
    }
    // A step to a free floor square next to the hero, or null.
    freeStep() {
        const [x, y] = this.hero();
        const occupied = new Set(this.monsters().map((m) => `${m.mx},${m.my}`));
        for (const k of 'hjklyubn') {
            const [dx, dy] = DIRS[k];
            const loc = this.g.level.locations[x + dx]?.[y + dy];
            if (loc && loc.typ === ROOM && !occupied.has(`${x + dx},${y + dy}`)) return k;
        }
        return null;
    }
    rows() { return this.o.screen.cells.map((r) => r.map((c) => c.ch).join('')); }
    // Debug-mode ^V with its '?' menu (dungeon.c print_dungeon()): page
    // through it to the level whose entry matches, and pick it.
    async teleportTo(re) {
        await this.press('\x16?\r');
        for (let page = 0; page < 5; page++) {
            for (const row of this.rows()) {
                const m = /^ ?([a-zA-Z]) - +(.*)$/u.exec(row);
                if (m && re.test(m[2])) { await this.press(m[1]); await this.settle(20); return true; }
            }
            if (!/\((\d+) of (\d+)\)/u.test(this.rows().join('\n'))) break;
            await this.press('>');
        }
        await this.settle();
        return false;
    }
    // Debug-mode ^T to (x, y): getpos's '@' puts the cursor on the hero,
    // and hjkl/HJKL (8 squares) move it. ^T's prompt waits at --More--, and
    // a first getpos shows its tip (TIP_GETPOS) in a window first.
    async teleportOnto(x, y) {
        const [hx, hy] = this.hero();
        await this.press('\x14');
        for (let i = 0; i < 6 && !/Move cursor|For instructions type/u.test(this.top()); i++)
            await this.press(/--More--/u.test(this.top()) ? '\r' : '\x1b');
        if (!/Move cursor|For instructions type/u.test(this.top())) { await this.settle(); return false; }
        let keys = '@';
        const moves = (d, big, small) => { let out = ''; for (let n = Math.abs(d); n > 0; n -= n >= 8 ? 8 : 1) out += n >= 8 ? big : small; return out; };
        keys += moves(x - hx, x > hx ? 'L' : 'H', x > hx ? 'l' : 'h');
        keys += moves(y - hy, y > hy ? 'J' : 'K', y > hy ? 'j' : 'k');
        await this.cmd(`${keys}.`);
        const [nx, ny] = this.hero();
        return nx === x && ny === y;
    }
    // ^T to a free floor square next to (x, y).
    async teleportNear(x, y) {
        const occupied = new Set(this.monsters().map((m) => `${m.mx},${m.my}`));
        const spot = Object.values(DIRS).map(([dx, dy]) => [x + dx, y + dy]).find(([tx, ty]) =>
            this.g.level.locations[tx]?.[ty]?.typ === ROOM && !occupied.has(`${tx},${ty}`));
        return spot ? this.teleportOnto(spot[0], spot[1]) : false;
    }
    // Kick (^D) toward the square in direction `dir` `tries` times,
    // mending wounded legs (dokick.c refuses to kick on them) with a
    // wished-for potion of full healing.
    async kickRepeatedly(dir, tries) {
        for (let i = 0; i < tries; i++) {
            if (/legs? (is|are) in no shape|Ouch!  That hurts/u.test(this.top())) {
                const potion = await this.wish('blessed potion of full healing');
                if (potion) await this.cmd(`q${potion}`);
            }
            await this.cmd(`\x04${dir}`);
        }
    }
    // #optionsfull: select each named boolean on whichever page lists it
    // (options.c doset() toggles a selected boolean), then accept.
    async toggleOptions(names) {
        await this.press('#optionsfull\r');
        for (let page = 0; page < 12 && this.o.phase !== 'command'; page++) {
            const rows = this.rows();
            for (const name of names) {
                for (const row of rows) {
                    const m = new RegExp(`^ ?([a-zA-Z]) - ${name} +\\[`, 'u').exec(row);
                    if (m) await this.press(m[1]);
                }
            }
            const more = /\((\d+) of (\d+)\)/u.exec(rows.join('\n'));
            if (!more || more[1] === more[2]) break;
            await this.press('>');
        }
        await this.press('\r');
        await this.settle();
    }
    async close() { await this.session.close(); }
}

// The quest leader of each role in CHARACTERS (quest.lua).
const LEADERS = { Valkyrie: 'Norn', Samurai: 'Lord Sato', Barbarian: 'Pelias', Priest: 'Arch Priest',
    Archeologist: 'Lord Carnarvon', Knight: 'King Arthur' };

const FAMILIES = {
    // quest.c leader_speaks()/chat_with_leader(): the quest leader turns away
    // a hero below experience level 14 (not_ready) and assigns the quest
    // otherwise (got_quest); attacking the leader angers him (pissed_off).
    async 'quest-leader'(game, character) {
        if (rng.next() < 0.6) {
            const potions = await game.wish('13 blessed potions of gain level');
            for (let i = 0; potions && i < 13; i++) await game.cmd(`q${potions}`);
        }
        if (!await game.teleportTo(new RegExp(`${character.role.slice(0, 3)}-strt`, 'u'))) return;
        const name = LEADERS[character.role];
        const leader = game.monsters().find((m) => m.data.pmnames.includes(name));
        if (!leader || !await game.teleportNear(leader.mx, leader.my)) return;
        const d = game.adjacent(new RegExp(name, 'u'));
        if (!d) return;
        await game.press(`#chat\r${d}`);
        await game.settle(40);
        if (rng.next() < 0.4) for (let i = 0; i < 3 && game.adjacent(new RegExp(name, 'u')); i++) {
            await game.press(`F${game.adjacent(new RegExp(name, 'u'))}`);
            if (/Really attack/u.test(game.top())) await game.press('y');
            await game.settle(20);
        }
    },
    // lock.c pick_lock(): an attempt in progress keeps gx.xlock; a monster
    // arriving next to the hero interrupts it (interrupt_occupation).
    async 'lock-attempt'(game) {
        const box = rng.pick(['large box', 'chest', 'locked large box', 'locked chest']);
        const boxLetter = await game.wish(box);
        if (boxLetter) await game.cmd(`d${boxLetter}`);
        const tool = rng.pick(['lock pick', 'credit card', 'skeleton key', 'force']);
        let letter = null;
        if (tool === 'force') {
            const weapon = await game.wish(rng.pick(['dagger', 'mace', 'long sword', 'club']));
            if (weapon) await game.cmd(`w${weapon}`);
        } else letter = await game.wish(tool);
        for (let round = 0; round < 3; round++) {
            await game.create(rng.pick(['jackal', 'newt', 'sewer rat', 'grid bug']));
            if (letter) await game.cmd(`a${letter}.y`);
            else await game.cmd('#force\ry');
            const d = game.adjacent(/jackal|newt|sewer rat|grid bug/u);
            if (d) for (let i = 0; i < 4 && game.adjacent(/jackal|newt|sewer rat|grid bug/u); i++) await game.cmd(`F${game.adjacent(/jackal|newt|sewer rat|grid bug/u)}`);
        }
    },
    // fountain.c drinkfountain()/dipfountain(), sit.c dosit(), dokick.c
    // dokick() on sinks and trees: each result marks the square's looted bits.
    async 'terrain-loot'(game) {
        const kinds = ['fountain', 'sink', 'throne', 'tree'].filter(() => rng.next() < 0.7);
        if (!kinds.length) kinds.push('fountain');
        for (const kind of kinds) {
            const step = game.freeStep();
            if (!step) break;
            await game.cmd(step);
            await game.wish(kind);
            const tries = rng.range(15, 40);
            if (kind === 'fountain') {
                for (let i = 0; i < tries && game.g.level.locations[game.g.u.ux][game.g.u.uy].typ === FOUNTAIN; i++)
                    await game.cmd(rng.next() < 0.6 ? 'qy' : `#dip\r${rng.pick(['a', 'b'])}y`);
            } else if (kind === 'throne') {
                for (let i = 0; i < tries && game.g.level.locations[game.g.u.ux][game.g.u.uy].typ === THRONE; i++)
                    await game.cmd('#sit\r');
            } else {
                // Kick the sink or tree from the square beside it.
                const away = game.freeStep();
                if (!away) continue;
                await game.cmd(away);
                const back = Object.keys(DIRS).find((k) => DIRS[k][0] === -DIRS[away][0] && DIRS[k][1] === -DIRS[away][1]);
                // Wounded legs stop kicking (dokick.c); a debug-mode wish
                // for a potion of healing mends them.
                for (let i = 0; i < tries; i++) {
                    if (/legs? (is|are) in no shape|Ouch!  That hurts/u.test(game.top())) {
                        const potion = await game.wish('blessed potion of full healing');
                        if (potion) await game.cmd(`q${potion}`);
                    }
                    await game.cmd(`\x04${back}`);
                }
            }
        }
    },
    // priest.c/rumors.c doconsult(): minor then major consultation.
    async oracle(game) {
        await game.wish(`${rng.range(1200, 3000)} gold pieces`);
        await game.create('Oracle');
        const d = game.adjacent(/Oracle/u);
        if (!d) return;
        const order = rng.next() < 0.5 ? ['minor', 'major'] : ['major', 'minor'];
        for (const kind of order) {
            await game.press(`#chat\r${d}`);
            if (/minor consultation/u.test(game.top())) await game.press(kind === 'minor' ? 'y' : 'n');
            if (/major one/u.test(game.top())) await game.press(kind === 'major' ? 'y' : 'n');
            await game.settle(30);
        }
    },
    // artifact.c/do_name.c: naming an elven dagger Sting makes the artifact.
    async 'artifact-naming'(game) {
        const what = rng.pick([['elven dagger', 'Sting'], ['elven broadsword', 'Orcrist']]);
        const letter = await game.wish(what[0]);
        if (letter) await game.cmd(`#name\ri${letter}${what[1]}\r`);
    },
    // A cancelled monster (zap.c cancel_monst()) and a photographed one
    // (apply.c use_camera(), mon->mblinded).
    async 'monster-status'(game) {
        await game.create(rng.pick(['gnome lord', 'hill orc', 'kobold', 'homunculus']));
        const wand = await game.wish('wand of cancellation');
        let d = game.adjacent(/gnome lord|hill orc|kobold|homunculus/u);
        if (wand && d) await game.cmd(`z${wand}${d}`);
        await game.create(rng.pick(['gnome', 'jackal', 'hobbit']));
        const camera = await game.wish('expensive camera');
        d = game.adjacent(/^gnome$|jackal|hobbit/u);
        if (camera && d) await game.cmd(`a${camera}${d}`);
    },
    // dokick.c dokick(): kicking a throne loose of its coins and gems marks
    // it looted (T_LOOTED); #sit (sit.c) never does.
    async 'throne-kick'(game) {
        const step = game.freeStep();
        if (!step) return;
        await game.cmd(step);
        await game.wish('throne');
        const away = game.freeStep();
        if (!away) return;
        await game.cmd(away);
        const back = Object.keys(DIRS).find((k) => DIRS[k][0] === -DIRS[away][0] && DIRS[k][1] === -DIRS[away][1]);
        await game.kickRepeatedly(back, rng.range(15, 40));
    },
    // artifact.c is_magic_key(): for a Rogue any non-cursed Master Key of
    // Thievery sets gx.xlock.magic_key (lock.c pick_lock()); a monster next
    // to the hero interrupts the attempt.
    async 'master-key'(game) {
        const box = await game.wish(rng.pick(['locked large box', 'locked chest']));
        if (box) await game.cmd(`d${box}`);
        const key = await game.wishThrough('Master Key of Thievery');
        if (!key) return;
        await game.create(rng.pick(['jackal', 'newt', 'sewer rat']));
        await game.cmd(`a${key}.y`);
    },
    // fountain.c dryup(): in a town, the first time a fountain would dry up
    // it is marked warned (F_WARNED) and a watchman yells instead.
    async 'town-fountain'(game) {
        if (!await game.teleportTo(/minetn/u)) return;
        const fountains = [];
        game.g.level.locations.forEach((col, x) => col.forEach((loc, y) => { if (loc.typ === FOUNTAIN) fountains.push([x, y]); }));
        if (!fountains.length) return;
        const [fx, fy] = rng.pick(fountains);
        if (!await game.teleportOnto(fx, fy)) return;
        for (let i = 0; i < 40 && game.g.level.locations[fx][fy].typ === FOUNTAIN; i++) await game.cmd('qy');
    },
    // Boolean options the corpus never sets in its rc files: ignintr
    // (flags.ignintr), popup_dialog (iflags.wc_popup_dialog), customcolors
    // off and a boulder symbol (FIELDS 4.6 and 14).
    async 'option-flags'(game) {
        for (const k of ['s', 'i', '\x1b', ':', 's', '\x18']) await game.cmd(k);
    },
    // shk.c u_entered_shop() and pick_pick() (a pick-axe at the door);
    // u_left_shop() and shk_move()'s "Didn't you forget to pay?"
    // (gf.followmsg) after the hero leaves with unpaid goods; dopay().
    async 'shop-visit'(game) {
        if (!await game.teleportTo(/minetn/u)) return;
        const shk = game.monsters().find((m) => m.isshk && m.mextra?.eshk);
        if (!shk) return;
        const e = shk.mextra.eshk;
        if (rng.next() < 0.6) await game.wish(rng.pick(['pick-axe', 'dwarvish mattock']));
        // The square outside the door, on the far side from the keeper's post.
        const out = [2 * e.shd.x - e.shk.x, 2 * e.shd.y - e.shk.y];
        if (!await game.teleportOnto(out[0], out[1])) return;
        await game.cmd(dirTo(e.shd.x - out[0], e.shd.y - out[1]));
        await game.cmd(dirTo(e.shk.x - e.shd.x, e.shk.y - e.shd.y));
        // An object in the shop on a square no monster holds: teleport
        // onto it and pick it up.
        const inShop = [];
        const occupied = new Set(game.monsters().map((m) => `${m.mx},${m.my}`));
        for (let o = game.g.level.objlist; o; o = o.nobj)
            if (game.g.level.locations[o.ox]?.[o.oy]?.roomno === e.shoproom && !occupied.has(`${o.ox},${o.oy}`)) inShop.push(o);
        const item = inShop.length ? rng.pick(inShop) : null;
        if (item && await game.teleportOnto(item.ox, item.oy)) {
            await game.press(',');
            // A pile asks with a menu: take its first entry.
            if (game.o.phase !== 'command' && /Pick up what/u.test(game.rows().join('\n'))) await game.press('a\r');
            await game.settle();
        }
        const ending = rng.pick(['pay', 'teleport', 'walk', 'level-teleport']);
        if (ending === 'pay') await game.cmd('py');
        else if (ending === 'teleport') await game.teleportOnto(out[0], out[1]);
        else if (ending === 'walk') {
            for (let i = 0; i < 6; i++) await game.cmd(dirTo(out[0] - game.g.u.ux, out[1] - game.g.u.uy) ?? 's');
        } else await game.teleportTo(/oracle/u);
        for (let i = 0; i < rng.range(6, 16); i++) await game.cmd(rng.next() < 0.7 ? 's' : 'py');
    },
    // priest.c priest_talk(): gold offered at the levels it tells apart
    // (none, under 200 or 400 times the hero's level, more, twice more).
    async 'temple-donation'(game) {
        if (!await game.teleportTo(/minetn/u)) return;
        const priest = game.monsters().find((m) => m.ispriest && m.mpeaceful);
        if (!priest || !await game.teleportNear(priest.mx, priest.my)) return;
        await game.wish(`${rng.range(2000, 6000)} gold pieces`);
        for (let round = 0; round < rng.range(2, 4); round++) {
            const d = game.adjacent(/priest/u);
            if (!d) break;
            await game.press(`#chat\r${d}`);
            // The request for a contribution waits for a key first. The
            // offer is chosen around the priest's two suggestions (A or 2A),
            // which priest_talk() compares it with.
            for (let i = 0; i < 4 && game.o.phase !== 'command'; i++) {
                const m = /How much will you offer \(suggested: (\d+) or (\d+)\)/u.exec(game.top());
                if (m) {
                    const a = Number(m[1]);
                    const amount = rng.pick([0, rng.range(1, Math.max(1, a >> 1)), rng.range(a >> 1, a - 1),
                        rng.range(a, 2 * a - 1), rng.range(2 * a, 3 * a - 1), rng.range(3 * a, 4 * a)]);
                    await game.press(`${amount}\r`);
                    break;
                }
                await game.press('\r');
            }
            await game.settle(20);
        }
    },
    // steal.c steal() -> stop_donning() -> do_wear.c cancel_don(): a nymph
    // robs a hero who is putting on armor that takes several turns.
    async 'armor-theft'(game) {
        for (let round = 0; round < 3; round++) {
            const armor = await game.wish(rng.pick(['plate mail', 'crystal plate mail', 'bronze plate mail',
                'splint mail', 'banded mail', 'dwarvish mithril-coat']));
            if (!armor) continue;
            await game.create(rng.pick(['water nymph', 'wood nymph', 'mountain nymph']));
            await game.cmd(`W${armor}`);
            for (let i = 0; i < 4; i++) await game.cmd('s');
            if (game.g.uarm) await game.cmd('T');
        }
    },
    // read.c punish() and unpunish(): the ball and chain, dragged (ball.c
    // drag_ball()) and lifted, then taken off by a scroll of remove curse.
    async 'punishment-cycle'(game) {
        const scroll = await game.wish(rng.pick(['scroll of punishment', '2 scrolls of punishment']));
        if (!scroll) return;
        await game.cmd(`r${scroll}`);
        if (rng.next() < 0.3) await game.cmd(`r${scroll}`);
        for (let i = 0; i < rng.range(4, 12); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 's']));
        if (rng.next() < 0.4) await game.cmd(',');
        const curse = await game.wish(rng.pick(['scroll of remove curse', 'blessed scroll of remove curse']));
        if (curse) await game.cmd(`r${curse}`);
        for (let i = 0; i < rng.range(2, 6); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 's']));
    },
    // dig.c dig() and watch_dig(): a watchman's warning (digging.warned)
    // over a town wall, tree, door or fountain; and autodig tunnelling
    // through rock (digging.quiet).
    async 'town-digging'(game) {
        const pick = await game.wish(rng.pick(['pick-axe', 'dwarvish mattock']));
        if (!pick) return;
        if (rng.next() < 0.5) {
            // Autodig (set in the rc file below): wield the pick and walk
            // into rock square after square.
            await game.cmd(`w${pick}`);
            const d = rng.pick(['h', 'l', 'j', 'k']);
            for (let i = 0; i < rng.range(15, 40); i++) await game.cmd(d);
            return;
        }
        if (!await game.teleportTo(/minetn/u)) return;
        const targets = [];
        game.g.level.locations.forEach((col, x) => col.forEach((loc, y) => {
            if ([FOUNTAIN, TREE, DOOR].includes(loc.typ) || (IS_WALL(loc.typ) && loc.roomno)) targets.push([x, y]);
        }));
        // watch_dig() warns only when a watchman sees the hero: dig next to
        // one where the town has one.
        const watch = game.monsters().filter((m) => /watch/u.test(m.data.pmnames.filter(Boolean).join('/')));
        const near = (t) => watch.some((m) => Math.abs(m.mx - t[0]) <= 4 && Math.abs(m.my - t[1]) <= 4);
        if (targets.some(near)) targets.splice(0, targets.length, ...targets.filter(near));
        for (let round = 0; round < 2 && targets.length; round++) {
            const [tx, ty] = rng.pick(targets);
            const spot = Object.values(DIRS).map(([dx, dy]) => [tx + dx, ty + dy])
                .find(([x, y]) => game.g.level.locations[x]?.[y]?.typ === ROOM);
            if (!spot || !await game.teleportOnto(spot[0], spot[1])) continue;
            const d = dirTo(tx - spot[0], ty - spot[1]);
            for (let i = 0; i < rng.range(1, 4); i++) {
                // The first apply wields the pick and says so first.
                await game.press(`a${pick}`);
                for (let i = 0; i < 3 && game.o.phase !== 'command'; i++) {
                    if (/In what direction/u.test(game.top())) { await game.press(d); break; }
                    await game.press(/--More--/u.test(game.top()) ? '\r' : '\x1b');
                }
                await game.settle(20);
            }
        }
    },
    // options.c doset(): booleans toggled in play; cmd.c the m prefix
    // (context.nopick) and dotravel() (context.travel1), with ordinary
    // moves and waits between.
    async 'option-changes'(game) {
        const booleans = ['mail', 'timed_delay', 'pickup_stolen', 'showscore', 'silent', 'fireassist',
            'autodig', 'rest_on_space', 'verbose', 'safe_wait'];
        for (let round = 0; round < rng.range(2, 4); round++) {
            await game.toggleOptions(booleans.filter(() => rng.next() < 0.4));
            for (let i = 0; i < rng.range(2, 6); i++) {
                const k = rng.pick(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n']);
                const kind = rng.pick(['m', 'm', 'plain', 'travel', 'wait']);
                if (kind === 'm') await game.cmd(`m${k}`);
                else if (kind === 'travel') await game.cmd(`_${rng.pick(['<', '>', '_'])}.`);
                else if (kind === 'wait') await game.cmd('s');
                else await game.cmd(k);
            }
        }
    },
    // nhlib.lua tutorial_enter()/tutorial_leave() and nhlua.c
    // nhl_gamestate(): the tutorial keeps the hero it was entered with and
    // gives it back on leaving through a magic portal, here or on tut-2
    // below the stairs; end.c done2() offers to switch back to regular
    // play from #quit.
    async 'tutorial-play'(game) {
        if (game.g.u.uz.dnum === 0) return;
        const moves = 'hjklyubn';
        const portals = () => {
            const out = [];
            for (const t of game.g.level.traps ?? []) if (t.ttyp === MAGIC_PORTAL) out.push([t.tx, t.ty]);
            return out;
        };
        const intoPortal = async (list) => {
            if (!list.length) return;
            const [px, py] = rng.pick(list);
            if (!await game.teleportNear(px, py)) return;
            await game.press(dirTo(px - game.g.u.ux, py - game.g.u.uy));
            // hack.c test_move(): a known portal asks first.
            if (/Really step/u.test(game.top())) await game.press('y');
            await game.settle(20);
        };
        for (let i = 0; i < rng.range(3, 25); i++) {
            const kind = rng.pick(['move', 'move', 'move', 'search', 'look', 'pickup', 'inventory']);
            if (kind === 'move') await game.cmd(moves[rng.int(8)]);
            else if (kind === 'search') await game.cmd('s');
            else if (kind === 'look') await game.cmd(':');
            else if (kind === 'pickup') await game.cmd(',');
            else await game.cmd('i\x1b');
        }
        const ending = rng.pick(['portal', 'portal', 'stairs', 'quit', 'stay']);
        if (ending === 'portal') await intoPortal(portals());
        else if (ending === 'stairs') {
            // tut-1.lua: the stairs down are at (58, 10).
            if (await game.teleportOnto(58, 10)) {
                await game.cmd('>');
                for (let i = 0; i < rng.range(1, 6); i++) await game.cmd(moves[rng.int(8)]);
                await intoPortal(portals());
            }
        } else if (ending === 'quit') {
            await game.press('#quit\r');
            if (/Switch from the tutorial/u.test(game.top())) await game.press('y');
            await game.settle(20);
        }
        for (let i = 0; i < rng.range(2, 8); i++) await game.cmd(rng.pick([...moves, 's', 's']));
    },
    // do.c goto_level(): a debug-mode ^V into the tutorial dungeon runs
    // tutorial(TRUE), which saves the hero as he is (nhlua.c
    // nhl_gamestate()); tutorial-play then plays and leaves it.
    async 'tutorial-entered-later'(game, character) { await playThenEnterTutorial(game, character); },
    // As tutorial-entered-later, with more of u and the inventory changed
    // before ^V: a deeper level (u.uz, uz0), the invocation items and the
    // Amulet (uhave), a lit lamp, part-eaten food, a locked trapped box,
    // corroded armour, a cream pie in the face, two weapons, a prayer.
    async 'tutorial-entered-from-depth'(game, character) {
        await playThenEnterTutorial(game, character, {
            depth: async () => { await game.cmd(`\x16${rng.range(2, 9)}\r`); },
            invocation: async () => {
                for (const item of ['Amulet of Yendor', 'Bell of Opening', 'Candelabrum of Invocation', 'Book of the Dead'])
                    if (rng.next() < 0.5) await game.wishThrough(item);
            },
            lamp: async () => { const lamp = await game.wish('oil lamp'); if (lamp) await game.cmd(`a${lamp}`); },
            eaten: async () => { await game.wish(rng.pick(['partly eaten food ration', 'partly eaten apple'])); },
            box: async () => { await game.wish(rng.pick(['locked trapped chest', 'locked large box', 'broken trapped large box'])); },
            corroded: async () => { await game.wish('very corroded thoroughly rusty +1 dwarvish iron helm'); },
            cream: async () => { const pie = await game.wish('cream pie'); if (pie) await game.cmd(`a${pie}`); },
            twoweapon: async () => {
                const second = await game.wish('dagger');
                if (second) { await game.cmd(`w${second}`); await game.cmd('X'); }
            },
            pray: async () => { await game.press('#pray\r'); if (/\[yn\]/u.test(game.top())) await game.press('y'); await game.settle(20); },
        });
    },
    // polyself.c polyself() in debug mode asks for the form; naming the
    // hero's own race makes a new hero of it (newman()).
    async 'polymorph-forms'(game, character) {
        const forms = ['vampire lord', 'werewolf', 'xorn', 'purple worm', 'gold golem', 'mind flayer', 'water nymph',
            'giant mimic', 'hill giant', 'iron golem', 'ettin', 'lich', 'quantum mechanic', 'jackal', 'black dragon',
            'umber hulk', 'cockatrice', 'vampire bat', 'piranha', 'earth elemental', 'succubus', 'dwarf', 'gnome lord'];
        for (let round = 0; round < rng.range(2, 4); round++) {
            const form = rng.next() < 0.2 ? character.race : rng.pick(forms);
            await game.press('#polyself\r');
            if (/Become what kind of monster/u.test(game.top())) await game.press(`${form}\r`);
            await game.settle(20);
            for (let i = 0; i < rng.range(2, 6); i++)
                await game.cmd(rng.pick(['h', 'j', 'k', 'l', 's', 's', '#monster\r', ':']));
        }
    },
    // eat.c bite() and lesshungry(): eating past satiation asks "Stop
    // eating?" once a meal (victual.fullwarn); declining goes on eating.
    async 'satiated-meal'(game) {
        const food = await game.wish(rng.pick(['6 food rations', '8 cram rations', '5 lembas wafers', '10 tins of spinach']));
        if (!food) return;
        for (let i = 0; i < rng.range(3, 7); i++) {
            // A monster a few squares off interrupts the meal when it comes
            // near (allmain.c interrupt_occupation), so the meal and its
            // warning can stay unfinished at a command boundary.
            if (rng.next() < 0.5) {
                await game.create(rng.pick(['jackal', 'newt', 'sewer rat', 'grid bug']));
                const away = rng.pick(['h', 'j', 'k', 'l']);
                for (let j = 0; j < rng.range(2, 4); j++) await game.cmd(`m${away}`);
            }
            await game.press(`e${food}`);
            for (let j = 0; j < 30 && game.o.phase !== 'command' && game.o.phase !== 'terminal'; j++) {
                const t = game.top();
                if (/Stop eating\?|Continue eating\?/u.test(t)) await game.press(rng.pick(['y', 'n']));
                else if (/Die\? \[yn\]/u.test(t)) await game.press('n');
                else if (/open it|Eat it\?/u.test(t)) await game.press('y');
                else await game.press(/--More--/u.test(t) ? '\r' : '\x1b');
            }
            await game.cmd('s');
        }
    },
    // dungeon.c recalc_mapseen(): the water, lava and ice a level shows are
    // counted when the hero leaves it.
    async 'terrain-levels'(game) {
        const levels = [/medusa/u, /juiblex/u, /valley/u, /-strt/u, /-goal/u, /bigrm/u, /castle/u];
        for (let round = 0; round < rng.range(2, 3); round++) {
            if (!await game.teleportTo(rng.pick(levels))) continue;
            await game.cmd('\x06');
            for (let i = 0; i < rng.range(1, 4); i++) await game.cmd('s');
        }
        await game.teleportTo(/oracle/u);
    },
};
// The play before ^V for the tutorial-entered families: a random choice of
// steps, then ^V to tut-1 and tutorial-play. `more` holds steps after the
// first eight, so tutorial-entered-later draws as it did without them.
async function playThenEnterTutorial(game, character, more = {}) {
    const steps = {
        gear: async () => {
            const item = await game.wish(rng.pick(['cursed greased +2 elven mithril-coat', 'rusty cursed -1 long sword',
                'blessed rustproof +3 speed boots', 'cursed -2 ring of protection', 'blessed luckstone',
                'uncursed oilskin cloak', 'cursed fumble boots', 'blessed greased +1 dwarvish iron helm']));
            if (item && rng.next() < 0.7) await game.cmd(rng.pick([`W${item}`, `P${item}`, `w${item}`]));
        },
        artifact: async () => { await game.wishThrough(rng.pick(['Excalibur', 'Magicbane', 'Grayswandir', 'Snickersnee', 'Cleaver'])); },
        levels: async () => {
            const n = rng.range(1, 5);
            const potions = await game.wish(`${n} blessed potions of gain level`);
            for (let i = 0; potions && i < n; i++) await game.cmd(`q${potions}`);
        },
        polymorph: async () => {
            await game.press('#polyself\r');
            if (/Become what kind of monster/u.test(game.top())) await game.press(`${rng.pick(['dwarf', 'gnome lord', 'hill orc', 'wood nymph', 'xorn', 'vampire'])}\r`);
            await game.settle(20);
        },
        punishment: async () => { const sc = await game.wish('scroll of punishment'); if (sc) await game.cmd(`r${sc}`); },
        meal: async () => { const f = await game.wish(rng.pick(['tin of spinach', 'egg', 'apple', 'meatball'])); if (f) await game.cmd(`e${f}`); },
        scroll: async () => { const sc = await game.wish(rng.pick(['scroll of light', 'scroll of enchant armor', 'scroll of identify'])); if (sc) await game.cmd(`r${sc}`); },
        walk: async () => { for (let i = 0; i < rng.range(3, 12); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 's'])); },
        ...more,
    };
    const names = Object.keys(steps).filter(() => rng.next() < 0.45);
    for (const name of names) await steps[name]();
    await game.cmd('s');
    if (!await game.teleportTo(/tut-1/u)) return;
    await FAMILIES['tutorial-play'](game, character);
}
// Lines a family adds to the rc file.
const FAMILY_OPTIONS = { 'option-flags': 'OPTIONS=ignintr,popup_dialog,!customcolors,boulder:0\n',
    'town-digging': 'OPTIONS=autodig\n' };
// Lines a round-eight family draws for each game: the booleans whose
// defaults the corpus never changed, and the roleplay options a tutorial
// game starts with.
const FAMILY_RC = {
    'option-changes': () => `OPTIONS=${['!mail', 'timed_delay', '!pickup_stolen', 'showscore', '!silent', '!fireassist']
        .filter(() => rng.next() < 0.5).join(',') || 'showscore'}\n`,
    'tutorial-play': () => {
        const roleplay = ['nudist', 'pauper', 'reroll', 'blind', 'deaf'].filter(() => rng.next() < 0.35);
        return roleplay.length ? `OPTIONS=${roleplay.join(',')}\n` : '';
    },
};
// The date a family needs: sit.c and dokick.c loot a throne only with
// Luck > 0, which a full moon gives (calendar.c phase_of_the_moon() 4 on
// 29 June 2026). Every other family plays on 15 June 2026, a new moon.
const FAMILY_DATE = { 'throne-kick': '20260629120000' };
// The character a family needs: the Master Key of Thievery is the Rogue
// quest artifact, which blasts and evades any other role.
// A Tourist starts with no body armor or cloak, so armor-theft can put
// body armor on at once.
const FAMILY_CHARACTER = { 'master-key': { role: 'Rogue', race: 'human', gender: 'male', align: 'chaotic' },
    'armor-theft': { role: 'Tourist', race: 'human', gender: 'female', align: 'neutral' } };

// The default: the families before round seven, so that the batches
// already committed regenerate unchanged.
const names = Object.keys(FAMILIES).slice(0, Object.keys(FAMILIES).indexOf('shop-visit'));
const wanted = arg('--families', names.join(',')).split(',');
fs.mkdirSync(OUT, { recursive: true });
const jsonl = path.resolve(arg('--jsonl', path.join(OUT, 'games.jsonl')));
fs.writeFileSync(jsonl, '');
for (let n = 0; n < COUNT; n++) {
    const family = wanted[n % wanted.length];
    const character = FAMILY_CHARACTER[family] ?? rng.pick(CHARACTERS);
    if (FAMILY_CHARACTER[family]) rng.pick(CHARACTERS); // the same draws as any other family
    const seed = 1 + rng.int(0x7fffffff);
    const name = `${PREFIX}${family}-${String(n).padStart(3, '0')}`;
    const nethackrc = `OPTIONS=name:Probe,role:${character.role},race:${character.race},gender:${character.gender},`
        + `align:${character.align}\nOPTIONS=playmode:debug,${family === 'tutorial-play' ? 'tutorial' : '!tutorial'},`
        + '!autopickup,pettype:none,!legacy,!splash_screen\n'
        + (FAMILY_OPTIONS[family] ?? '') + (FAMILY_RC[family]?.() ?? '');
    const config = { seed, datetime: FAMILY_DATE[family] ?? '20260615120000', tzOffset: 240, nethackrc };
    const game = new Game(config);
    await game.start(/reroll/u.test(FAMILY_RC[family] ? nethackrc : '') ? rng.range(0, 3) : 0);
    await FAMILIES[family](game, character);
    // A few waits, so that the last boundaries follow the state a turn later.
    for (let i = 0; i < 3; i++) await game.cmd('s');
    await game.close();
    const relative = path.relative(REPO, path.join(OUT, name));
    const recipe = { version: 5, comment: `livesnap-rare-state ${family}: ${character.role} seed ${seed}.`,
        segments: [{ seed, datetime: config.datetime, tzOffset: 240,
            configfile_path: `/tmp/nhrc/${relative}/.nethackrc`, nethackrc, moves: game.keys.join('') }] };
    fs.writeFileSync(path.join(OUT, `${name}.session.json`), `${JSON.stringify(recipe, null, 2)}\n`);
    fs.appendFileSync(jsonl, `${JSON.stringify({ name, config, keys: game.keys })}\n`);
    console.log(name, game.keys.length, 'keys');
}
