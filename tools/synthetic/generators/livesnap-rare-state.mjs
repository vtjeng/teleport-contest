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
// Families for states the 12-18 black-box library never reached
// (.cache/lead/livesnap-bb/results/field-coverage.md). They also run only
// when named in --families:
//   bones-revisit    two segments on one storage: a hero dies on DL2-4 and
//                    saves bones (bones.c can_make_bones(), savebones());
//                    the next game goes there with ^V, loads them
//                    (getbones()), meets the ghost at the grave and leaves:
//                    6.1 extra.bones, 7.1 ghostly, 8 cemetery, 11.2
//                    finalRestingPlaces and knownBones, 5.1
//                    roleplay.bonesFilesLoaded
//   hungry-meal      a ring of hunger wears the hero down to Hungry, Weak
//                    or Fainting; a meal is begun, interrupted by a monster
//                    and finished later: 12.1 savedMealHungerCategory
//                    (eat.c newuhs() save_hs/saved_hs), meal
//   punishment-drag  a cursed scroll of punishment read, sometimes on a
//                    trap or blindfolded; the ball dragged over a line of
//                    wished-for traps mapped with ^F, among monsters, down
//                    the stairs and back up; ended by remove curse or
//                    prayer: 5.1 punishment (underlying glyphs, felt mask,
//                    display order)
//   display-options  one game per display or flag option value the library
//                    never set (DISPLAY_VARIANTS), each played for a few
//                    commands: 4.6 GameplayFlags, 14 presentation
//   repeat-direction ^A after commands that read a direction, an item or a
//                    count: 12.1 repeatCommand. C keeps a direction in the
//                    repeat queue as a key (cmd.c getdir() cmdq_add_key());
//                    only the canned queue holds direction entries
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
const { no_bones_level } = await import(path.join(REPO, 'js/bones.js'));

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
    // `storage` is the game's context.storage, kept across segments: a
    // case's segments share it (phase2/README.md), so bones a dying hero
    // leaves are there for the next game. `segments` holds the finished
    // segments' configs and keys.
    constructor(config) { this.config = config; this.keys = []; this.storage = memoryStorage(); this.segments = []; }
    async start(rerolls = 0) {
        const { session, observation } = await createSession(this.config, { storage: this.storage });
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
            if (process.env.LRS_TRACE) console.error(JSON.stringify(ch), this.o.phase, '|', this.top());
        }
    }
    // End this segment and start the next game on the same storage, with
    // the first of up to eight seeds (`config()` draws one) whose new game
    // `accept()`s; false when none did.
    async nextSegment(config, accept = () => true) {
        await this.session.close();
        this.segments.push({ config: this.config, keys: this.keys });
        for (let i = 0; i < 8; i++) {
            if (i) await this.session.close();
            this.config = config();
            this.keys = [];
            await this.start();
            if (accept()) return true;
        }
        return false;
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
    // Debug-mode ^V with a typed level number (teleport.c level_tele()).
    // On a new level getbones() may ask "Get bones?" (answered yes, and
    // `loaded.got` set) and "Unlink bones?" (either answer). True when the
    // hero ends on that level of the Dungeons of Doom.
    async levelTeleport(depth, loaded = {}) {
        await this.press('\x16');
        if (/To what level/u.test(this.top())) await this.press(`${depth}\r`);
        for (let i = 0; i < 30 && this.o.phase !== 'command' && this.o.phase !== 'terminal'; i++) {
            const t = this.top();
            if (/Get bones\?/u.test(t)) { loaded.got = true; await this.press('y'); }
            else if (/Unlink bones\?/u.test(t)) await this.press(rng.pick(['y', 'n']));
            else if (/Die\? \[yn\]/u.test(t)) await this.press('n');
            else await this.press(/--More--/u.test(t) ? '\r' : '\x1b');
        }
        return this.g.u.uz.dnum === 0 && this.g.u.uz.dlevel === depth;
    }
    // Answer the end of a game in debug mode: "Die?" yes, "Save bones?"
    // yes, disclosure prompts no, every --More-- and window dismissed.
    // True when bones were saved.
    async finishDeath() {
        let saved = false;
        for (let i = 0; i < 120 && this.o.phase !== 'terminal'; i++) {
            const t = this.top();
            if (/Die\? \[yn\]/u.test(t)) await this.press('y');
            else if (/Save bones\?|Bones file already exists/u.test(t)) { saved = true; await this.press('y'); }
            else if (/\[ynq\]/u.test(t)) await this.press('n');
            else if (/--More--/u.test(t)) await this.press('\r');
            else await this.press(this.o.phase === 'command' ? 's' : '\x1b');
        }
        return saved;
    }
    // In a pick-up menu, take its first item; otherwise settle.
    async pickFirst() {
        const row = this.rows().find((r) => /^ ?([a-zA-Z]) - /u.test(r));
        if (this.o.phase !== 'command' && row && /Pick up what/u.test(this.rows().join('\n'))) await this.press(`${/^ ?([a-zA-Z]) - /u.exec(row)[1]}\r`);
        await this.settle();
    }
    hasLetter(letter) { for (let o = this.g.invent; o; o = o.nobj) if (o.invlet === letter) return true; return false; }
    // Eat the item with this letter, or the part-eaten food on the floor
    // (eat.c floorfood() "eat it?"); "Continue eating?" either way.
    async eat(letter) {
        await this.press('e');
        for (let j = 0; j < 30 && this.o.phase !== 'command' && this.o.phase !== 'terminal'; j++) {
            const t = this.top();
            if (/here; eat (it|one)\?/u.test(t)) await this.press(this.hasLetter(letter) ? 'n' : 'y');
            else if (/What do you want to eat\?/u.test(t)) await this.press(this.hasLetter(letter) ? letter : '\x1b');
            else if (/Stop eating\?|Continue eating\?/u.test(t)) await this.press(rng.pick(['y', 'n']));
            else if (/Die\? \[yn\]/u.test(t)) await this.press('n');
            else await this.press(/--More--/u.test(t) ? '\r' : '\x1b');
        }
    }
    // A move that answers yes to "Really step onto that trap?" (hack.c
    // test_move() with paranoid_confirmation:trap's default).
    async stepInto(dir) {
        await this.press(dir);
        if (/Really step onto/u.test(this.top())) await this.press('y');
        await this.settle();
    }
    // A direction in which the next `n` squares are room floor, or null.
    openLine(n) {
        const [x, y] = this.hero();
        const ok = (k) => Array.from({ length: n }, (_, i) => this.g.level.locations[x + DIRS[k][0] * (i + 1)]?.[y + DIRS[k][1] * (i + 1)])
            .every((loc) => loc && loc.typ === ROOM);
        const dirs = ['h', 'j', 'k', 'l'].filter(ok);
        return dirs.length ? rng.pick(dirs) : null;
    }
    // Travel (_) with getpos's '<' or '>' (the next staircase), a few
    // times while the walk is interrupted. True when the hero stands on a
    // staircase of that direction.
    async travelToStairs(which) {
        // Dragging the ball stops travel after each step, so it takes many.
        for (let i = 0; i < 100 && !this.onStairs(which); i++) {
            // A monster next to the hero stops travel at once; fight it.
            const d = this.adjacent(/./u);
            if (d) {
                await this.press(`F${d}`);
                if (/Really attack/u.test(this.top())) await this.press('y');
                await this.settle();
                continue;
            }
            const before = this.hero().join();
            // The prompt waits at --More--, and a first getpos shows its
            // tip (TIP_GETPOS) in a window first.
            await this.press('_');
            for (let j = 0; j < 6 && this.o.phase !== 'command' && !/Move cursor|For instructions type/u.test(this.top()); j++)
                await this.press(/--More--/u.test(this.top()) ? '\r' : '\x1b');
            if (this.o.phase === 'command') return false;
            await this.press(`${which}.`);
            await this.settle();
            if (this.hero().join() === before) break;
        }
        return this.onStairs(which);
    }
    // ^T next to the staircase, then a step onto it; travelToStairs()
    // when that fails.
    async toStairs(which) {
        let st = this.g.stairs;
        while (st && Boolean(st.up) !== (which === '<')) st = st.next;
        if (st && await this.teleportNear(st.sx, st.sy)) {
            const [x, y] = this.hero();
            await this.stepInto(dirTo(st.sx - x, st.sy - y));
            if (this.onStairs(which)) return true;
        }
        return this.travelToStairs(which);
    }
    onStairs(which) {
        const [x, y] = this.hero();
        for (let st = this.g.stairs; st; st = st.next)
            if (st.sx === x && st.sy === y) return Boolean(st.up) === (which === "<");
        return false;
    }
    // #optionsfull, the status-condition entry (botl.c cond_menu()), its
    // 'S' pick to sort by ranking, then accept.
    async conditionSortRanking() {
        await this.press('#optionsfull\r');
        let found = false;
        for (let page = 0; page < 14 && this.o.phase !== 'command' && !found; page++) {
            for (const row of this.rows()) {
                const m = /^ ?([a-zA-Z]) - cond_/u.exec(row) ?? /^ ?([a-zA-Z]) - .*status condition/iu.exec(row);
                if (m) { await this.press(`${m[1]}\r`); found = true; break; }
            }
            if (found) break;
            const more = /\((\d+) of (\d+)\)/u.exec(this.rows().join('\n'));
            if (!more || more[1] === more[2]) break;
            await this.press('>');
        }
        if (found && /change sort order/u.test(this.rows().join('\n'))) {
            await this.press('S\r');
            if (/change sort order/u.test(this.rows().join('\n'))) await this.press('\r');
        }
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
    // bones.c savebones() and getbones(), across two segments on one
    // storage. can_make_bones() refuses DL1's neighbours only through
    // no_bones_level() (a branch level such as the Mines' entrance, the
    // bottom level); debug mode skips its rn2() and asks "Save bones?"
    // (end.c done()). getbones() skips its rn2(3) in debug mode and asks
    // "Get bones?" and then "Unlink bones?".
    async 'bones-revisit'(game) {
        // A depth where this dungeon and the next game's allow bones.
        const depths = [2, 3, 4].filter((d) => !no_bones_level({ dnum: 0, dlevel: d }, game.g));
        if (!depths.length) { game.missed = 'no bones level'; return; }
        const depth = rng.pick(depths);
        if (!await game.levelTeleport(depth)) return;
        // Things to leave behind: wished-for gear, sometimes worn, and
        // dropped items around the death square.
        for (const what of BONES_GEAR.filter(() => rng.next() < 0.4)) {
            const letter = await game.wish(what);
            if (letter && /mithril|helm|cloak/u.test(what) && rng.next() < 0.6) await game.cmd(`W${letter}`);
            else if (letter && rng.next() < 0.3) await game.cmd(`d${letter}`);
        }
        for (let i = 0; i < rng.range(0, 3); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 's']));
        if (rng.next() < 0.5) await game.create(rng.pick(['gnome lord', 'hill orc', 'jackal', 'kobold']));
        const how = rng.pick(['wand of death', 'wand of death', 'minotaur']);
        if (how === 'minotaur') {
            await game.create('minotaur');
            // ^G's minotaur may sleep; hitting it wakes it.
            for (let i = 0; i < 40 && !/Die\?/u.test(game.top()) && game.o.phase !== 'terminal'; i++) {
                const d = game.adjacent(/minotaur/u);
                await game.press(d ? `F${d}` : 's');
                for (let j = 0; j < 8 && game.o.phase !== 'command' && !/Die\?/u.test(game.top()); j++)
                    await game.press(/--More--/u.test(game.top()) ? '\r' : '\x1b');
            }
        } else {
            const wand = await game.wish('wand of death');
            if (!wand) return;
            await game.press(`z${wand}.`);
        }
        const grave = game.hero();
        const saved = await game.finishDeath();
        if (!saved) { game.missed = 'no bones saved'; return; }
        // The next game: a new hero (seed) on the same storage.
        const first = game.config;
        if (!await game.nextSegment(() => ({ ...first, seed: 1 + rng.int(0x7fffffff) }),
            () => !no_bones_level({ dnum: 0, dlevel: depth }, game.g))) { game.missed = 'no seed allows bones'; return; }
        for (let i = 0; i < rng.range(0, 2); i++) await game.cmd(rng.pick(['s', 'h', 'l']));
        const loaded = { got: false };
        if (!await game.levelTeleport(depth, loaded) || !loaded.got) { game.missed = 'bones not loaded'; return; }
        await game.cmd('s');
        // The grave square: the ghost waits there (savebones() puts it on
        // the hero's last square).
        if (await game.teleportNear(grave[0], grave[1])) {
            for (let i = 0; i < rng.range(2, 6); i++) {
                const d = game.adjacent(/ghost/u);
                if (!d) break;
                await game.press(`F${d}`);
                if (/Really attack/u.test(game.top())) await game.press('y');
                await game.settle(20);
            }
            if (rng.next() < 0.6 && await game.teleportOnto(grave[0], grave[1])) {
                await game.cmd(':');
                if (rng.next() < 0.5) { await game.press(','); await game.pickFirst(); }
            }
        }
        // Leaving the level files the remembered deaths (dungeon.c
        // recalc_mapseen() knownbones and final_resting_place).
        await game.levelTeleport(depth === 2 ? 3 : depth - 1);
        for (let i = 0; i < rng.range(1, 3); i++) await game.cmd('s');
        if (rng.next() < 0.5) await game.levelTeleport(depth);
    },
    // eat.c newuhs(): while eatfood is the occupation, the hunger status
    // before the meal is kept in save_hs; an interrupted meal leaves it
    // set until the next newuhs() outside a meal. allmain.c's
    // monster_nearby() stops the meal right after a bite, and the turn's
    // gethungry() then clears it, unless the hero is fast and moves again
    // before the turn ends; so most games wear speed boots.
    async 'hungry-meal'(game) {
        const target = rng.pick([2, 2, 3, 3, 4]); // HUNGRY, WEAK, FAINTING (hack.h)
        if (rng.next() < 0.75) {
            const boots = await game.wish('blessed +2 speed boots');
            if (boots) await game.cmd(`W${boots}`);
        }
        const rings = ['uncursed ring of hunger', ...(rng.next() < 0.6 ? ['uncursed ring of regeneration'] : [])];
        const worn = [];
        for (const [i, ring] of rings.entries()) {
            const letter = await game.wish(ring);
            if (!letter) continue;
            worn.push(letter);
            await game.press(`P${letter}`);
            if (/ring-finger/u.test(game.top())) await game.press(i ? 'l' : 'r');
            await game.settle();
        }
        // Wait, fighting off whatever comes next to the hero.
        for (let i = 0; i < 120 && game.g.u.uhs < target && game.o.phase !== 'terminal'; i++) {
            const d = game.adjacent(/./u);
            if (d) { await game.press(`F${d}`); if (/Really attack/u.test(game.top())) await game.press('y'); await game.settle(); }
            else await game.cmd(`${rng.pick([20, 30, 50])}s`);
        }
        if (rng.next() < 0.5) for (const letter of worn) {
            await game.press('R');
            if (/What do you want to remove/u.test(game.top())) await game.press(letter);
            await game.settle();
        }
        const food = await game.wish(rng.pick(['food ration', '2 food rations', '2 food rations', 'cram ration', 'tripe ration']));
        if (!food) return;
        for (let round = 0; round < rng.range(3, 5) && game.g.invent && game.o.phase !== 'terminal'; round++) {
            const foe = rng.pick(['jackal', 'newt', 'sewer rat', 'grid bug']);
            const near = rng.next() < 0.5;
            if (round < 4) {
                await game.create(foe);
                // A monster further off interrupts the meal when it comes
                // next to the hero (allmain.c monster_nearby()).
                if (!near) for (let j = 0; j < rng.range(2, 4); j++) await game.cmd(`m${rng.pick(['h', 'j', 'k', 'l'])}`);
            }
            await game.eat(food);
            for (let j = 0; j < 2; j++) await game.cmd('s');
            for (let j = 0; j < 6 && game.adjacent(/jackal|newt|sewer rat|grid bug/u); j++) {
                await game.press(`F${game.adjacent(/jackal|newt|sewer rat|grid bug/u)}`);
                await game.settle();
            }
            // Sometimes the part-eaten food goes on the floor and is eaten
            // from there (eat.c floorfood()).
            if (rng.next() < 0.25 && game.hasLetter(food)) await game.cmd(`d${food}`);
        }
    },
    // read.c punish(), ball.c placebc()/drag_ball()/bc_order(): the ball and
    // chain remember the glyph beneath them.
    async 'punishment-drag'(game) {
        if (rng.next() < 0.35) { await game.wish(rng.pick(DRAG_TRAPS)); await game.cmd('\x06'); }
        // An Archeologist's wish deciphers the label first, so the letter
        // may follow another message.
        const scroll = await game.wishThrough('cursed scroll of punishment');
        if (!scroll) return;
        await game.cmd(`r${scroll}`);
        // A blindfold after the reading: the hero only feels the ball and
        // chain (ball.c bc_felt).
        if (rng.next() < 0.25) {
            const fold = await game.wishThrough('blindfold');
            if (fold) await game.cmd(`P${fold}`);
        }
        // A line of traps behind the hero, mapped with ^F, then walked back
        // over with the ball in tow.
        const dir = game.openLine(4);
        if (dir) {
            const back = Object.keys(DIRS).find((k) => DIRS[k][0] === -DIRS[dir][0] && DIRS[k][1] === -DIRS[dir][1]);
            const n = rng.range(2, 4);
            for (let i = 0; i < n; i++) { await game.stepInto(dir); if (rng.next() < 0.8) await game.wish(rng.pick(DRAG_TRAPS)); }
            await game.cmd('\x06');
            for (let pass = 0; pass < rng.range(1, 3); pass++) {
                for (let i = 0; i < n + 1; i++) await game.stepInto(pass % 2 ? dir : back);
            }
        }
        for (let i = 0; i < rng.range(1, 2); i++) await game.create(rng.pick(['newt', 'jackal', 'gnome', 'kobold', 'sewer rat']));
        for (let i = 0; i < rng.range(3, 8); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 's']));
        if (rng.next() < 0.3) { await game.press(','); await game.pickFirst(); }
        // Down the stairs with the ball, a few moves, sometimes back up.
        const stairs = (which) => (rng.next() < 0.5 ? game.toStairs(which) : game.travelToStairs(which));
        if (rng.next() < 0.75 && await stairs('>')) {
            await game.cmd('>');
            for (let i = 0; i < rng.range(2, 6); i++) await game.stepInto(rng.pick(['h', 'j', 'k', 'l', 's']));
            if (rng.next() < 0.5 && await stairs('<')) await game.cmd('<');
        }
        const end = rng.pick(['remove curse', 'remove curse', 'pray', 'pray then remove curse']);
        if (end.startsWith('pray')) {
            if (rng.next() < 0.5) for (let i = 0; i < 12 && game.g.u.ublesscnt > 100; i++) await game.cmd('50s');
            await game.press('#pray\r');
            if (/Are you sure you want to pray/u.test(game.top())) await game.press('y');
            // Debug mode asks whether to force a successful prayer
            // (pray.c dopray()); yes fixes the punishment (fix_worst_trouble()).
            for (let i = 0; i < 6 && game.o.phase !== 'command' && !/Force the gods/u.test(game.top()); i++)
                await game.press(/--More--/u.test(game.top()) ? '\r' : '\x1b');
            if (/Force the gods/u.test(game.top())) await game.press(rng.pick(['y', 'y', 'n']));
            await game.settle(30);
        }
        if (end !== 'pray') {
            const curse = await game.wish('uncursed scroll of remove curse');
            if (curse) await game.cmd(`r${curse}`);
        }
        for (let i = 0; i < rng.range(2, 4); i++) await game.cmd(rng.pick(['h', 'j', 'k', 'l', 's']));
    },
    // options.c and cfgfiles.c: the variant's rc lines (FAMILY_RC) and, for
    // some, an option changed in play; then a few commands that draw the
    // map, the inventory and a menu with headings.
    async 'display-options'(game) {
        const v = displayVariant;
        if (v.inGame) await v.inGame(game);
        const moves = v.moves ?? ['h', 'j', 'k', 'l', 's'];
        for (let i = 0; i < rng.range(2, 4); i++) await game.cmd(rng.pick(moves));
        await game.cmd('i');
        await game.cmd(rng.pick(moves));
        if (v.after) await v.after(game);
    },
    // cmd.c do_repeat() (^A): the repeat queue holds the command, the keys
    // it read (cmdq_add_key: an item letter, a direction) and an item count
    // (invent.c getobj() cmdq_add_int()).
    async 'repeat-direction'(game) {
        for (let round = 0; round < rng.range(2, 4); round++) {
            const kind = rng.pick(['fight', 'kick', 'throw', 'count-drop', 'zap', 'search']);
            if (kind === 'fight') {
                await game.create(rng.pick(['jackal', 'newt', 'sewer rat', 'grid bug']));
                const d = game.adjacent(/jackal|newt|sewer rat|grid bug/u);
                if (!d) continue;
                await game.cmd(`F${d}`);
            } else if (kind === 'kick') {
                await game.cmd(`\x04${rng.pick(['h', 'j', 'k', 'l'])}`);
            } else if (kind === 'throw') {
                const daggers = await game.wish('6 daggers');
                if (!daggers) continue;
                await game.cmd(`t${daggers}${rng.pick(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n'])}`);
            } else if (kind === 'count-drop') {
                const rocks = await game.wish('12 rocks');
                if (!rocks) continue;
                await game.cmd(`d${rng.range(2, 5)}${rocks}`);
            } else if (kind === 'zap') {
                const wand = await game.wish(rng.pick(['wand of striking', 'wand of digging', 'wand of light']));
                if (!wand) continue;
                await game.cmd(`z${wand}${rng.pick(['h', 'j', 'k', 'l', '>'])}`);
            } else await game.cmd(`${rng.range(2, 6)}s`);
            for (let i = 0; i < rng.range(1, 3); i++) await game.cmd('\x01');
            if (rng.next() < 0.4) await game.cmd('s');
        }
    },
};
// Gear for bones-revisit's dying hero, each wished for with chance 0.4.
const BONES_GEAR = ['+2 long sword', 'blessed elven mithril-coat', 'dwarvish iron helm', 'oilskin cloak',
    '3 potions of healing', 'scroll of enchant armor', 'bag of holding', 'magic lamp', 'tin opener'];
// Traps punishment-drag wishes for (objnam.c wizterrainwish()): none
// level-teleports or polymorphs the hero; a trap door or teleporter takes
// the ball along (ball.c drag_down(), teleds()).
const DRAG_TRAPS = ['squeaky board', 'rust trap', 'magic trap', 'anti-magic field', 'arrow trap', 'dart trap',
    'falling rock trap', 'sleeping gas trap', 'fire trap', 'pit', 'spiked pit', 'bear trap', 'web',
    'rolling boulder trap', 'land mine', 'teleportation trap', 'trap door'];
// display-options: one variant per game, in order. `rc` is added to the rc
// file; `moves` replaces hjkl for the phone keypads (number_pad 3 and 4:
// 1-2-3 on the top row); `inGame` changes an option in play first.
const PHONE_MOVES = ['4', '6', '2', '8', 's'];
const DISPLAY_VARIANTS = [
    { rc: 'SYMBOLS=S_fountain:&\n' },
    { rc: 'SYMBOLS=S_tree:T,S_sink:=\n' },
    { rc: 'SYMBOLS=S_vwall:!,S_hwall:~\n' },
    { rc: 'SYMBOLS=S_boulder:0\n' },
    { rc: 'SYMBOLS=S_upstair:^,S_dnstair:v\n' },
    { rc: 'SYMBOLS=S_altar:A,S_grave:+\n' },
    { rc: 'ROGUESYMBOLS=S_vodoor:+,S_hodoor:+\n' },
    { rc: 'ROGUESYMBOLS=S_boulder:0,S_upstair:<\n' },
    { rc: 'WARNINGS=97 98 99 100 101 102\n' },
    { rc: 'WARNINGS=49 50 51 52 53 54\n' },
    { rc: 'OPTIONS=glyph:G_sink/U+2248\n' },
    { rc: 'OPTIONS=glyph:G_fountain/U+2320/red\n' },
    { rc: 'OPTIONS=glyph:G_boulder/U+0030/yellow\n' },
    { rc: 'OPTIONS=symset:DECgraphics\nOPTIONS=glyph:G_tree/U+2663/green\n' },
    { rc: 'OPTIONS=menu_headings:brown\n' },
    { rc: 'OPTIONS=menu_headings:magenta&bold\n' },
    { rc: 'OPTIONS=menu_headings:cyan&underline\n' },
    { rc: 'OPTIONS=menu_headings:orange&italic\n' },
    { rc: 'OPTIONS=menu_headings:bright green\n' },
    { rc: 'OPTIONS=menu_headings:yellow&dim\n' },
    { rc: 'OPTIONS=menu_headings:bright blue&blink\n' },
    { rc: 'OPTIONS=menu_headings:bright magenta&none\n' },
    { rc: 'OPTIONS=menu_headings:bright cyan\n' },
    { rc: 'OPTIONS=menu_headings:white&italic\n' },
    { rc: 'OPTIONS=menu_headings:italic\n' },
    { rc: 'OPTIONS=perm_invent,perminv_mode:on+grid\n' },
    { rc: 'OPTIONS=perm_invent,perminv_mode:gold+grid\n' },
    { rc: 'OPTIONS=perm_invent,perminv_mode:in-use\n' },
    { rc: 'OPTIONS=perminv_mode:in-use\n' },
    { rc: 'OPTIONS=sortvanquished:a\n' },
    { rc: 'OPTIONS=sortvanquished:A\n' },
    { rc: 'OPTIONS=sortvanquished:C\n' },
    { rc: 'OPTIONS=sortvanquished:z\n' },
    { rc: 'OPTIONS=disclose:?v ?g\n' },
    { rc: 'OPTIONS=disclose:+i #g ?v\n' },
    { rc: 'OPTIONS=disclose:#v ?g -c\n' },
    { rc: 'OPTIONS=number_pad:3\n', moves: PHONE_MOVES },
    { rc: 'OPTIONS=number_pad:4\n', moves: PHONE_MOVES },
    { rc: 'OPTIONS=number_pad:3\n', moves: PHONE_MOVES },
    { rc: 'OPTIONS=number_pad:4\n', moves: PHONE_MOVES },
    { rc: 'OPTIONS=pickup_burden:overtaxed\n' },
    { rc: 'OPTIONS=pickup_burden:o\n' },
    { rc: 'OPTIONS=hilite_pet,petattr:italic\n', pet: true },
    { rc: 'OPTIONS=hilite_pet,petattr:blink\n', pet: true },
    { rc: 'OPTIONS=hilite_pet,petattr:i+b\n', pet: true },
    { rc: 'OPTIONS=cond_ice\n' },
    { rc: 'OPTIONS=cond_ice,!cond_blind\n' },
    { rc: '', inGame: (game) => game.conditionSortRanking() },
    { rc: 'OPTIONS=statuslines:3\n', inGame: (game) => game.conditionSortRanking() },
    // timed_delay and showscore are left out: the recorder's build has
    // neither TIMED_DELAY nor SCORE_ON_BOTL (config.h, patches/006).
    { rc: 'OPTIONS=ignintr,mention_walls\n' },
    { rc: 'OPTIONS=!pickup_stolen,!silent,!fireassist\n' },
    { rc: 'OPTIONS=popup_dialog,!customcolors,boulder:0\n' },
    { rc: 'OPTIONS=pickup_types:]0_.\n' },
    { rc: 'OPTIONS=packorder:")[%?+!=/(*`0_].\n' },
];
let displayIndex = 0;
let displayVariant = null;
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
    'display-options': () => { displayVariant = DISPLAY_VARIANTS[displayIndex++ % DISPLAY_VARIANTS.length]; return displayVariant.rc; },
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
    const familyRc = FAMILY_RC[family]?.() ?? '';
    // display-options' pet-highlight variants keep the starting pet.
    const pettype = family === 'display-options' && displayVariant.pet ? '' : 'pettype:none,';
    const nethackrc = `OPTIONS=name:Probe,role:${character.role},race:${character.race},gender:${character.gender},`
        + `align:${character.align}\nOPTIONS=playmode:debug,${family === 'tutorial-play' ? 'tutorial' : '!tutorial'},`
        + `!autopickup,${pettype}!legacy,!splash_screen\n`
        + (FAMILY_OPTIONS[family] ?? '') + familyRc;
    const config = { seed, datetime: FAMILY_DATE[family] ?? '20260615120000', tzOffset: 240, nethackrc };
    const game = new Game(config);
    await game.start(/reroll/u.test(FAMILY_RC[family] ? nethackrc : '') ? rng.range(0, 3) : 0);
    await FAMILIES[family](game, character);
    // A few waits, so that the last boundaries follow the state a turn later.
    for (let i = 0; i < 3; i++) await game.cmd('s');
    await game.close();
    if (game.missed) console.log(name, 'missed its target:', game.missed);
    const relative = path.relative(REPO, path.join(OUT, name));
    const configfile = `/tmp/nhrc/${relative}/.nethackrc`;
    const segments = [...game.segments, { config: game.config, keys: game.keys }];
    const recipe = { version: 5, comment: `livesnap-rare-state ${family}: ${character.role} seed ${seed}.`,
        segments: segments.map((g) => ({ seed: g.config.seed, datetime: g.config.datetime, tzOffset: 240,
            configfile_path: configfile, nethackrc: g.config.nethackrc, moves: g.keys.join('') })) };
    fs.writeFileSync(path.join(OUT, `${name}.session.json`), `${JSON.stringify(recipe, null, 2)}\n`);
    // One segment: {name, config, keys}. More: `segments` holds each
    // segment's {config, keys}, run in order on one storage, and `keys` is
    // all of them, for counting.
    const line = segments.length === 1 ? { name, config: { ...config, configfile_path: configfile }, keys: game.keys }
        : { name, config: segments[0].config, keys: segments.flatMap((g) => g.keys),
            segments: segments.map((g) => ({ config: { ...g.config, configfile_path: configfile }, keys: g.keys })) };
    fs.appendFileSync(jsonl, `${JSON.stringify(line)}\n`);
    console.log(name, line.keys.length, 'keys', segments.length > 1 ? `${segments.length} segments` : '');
}
