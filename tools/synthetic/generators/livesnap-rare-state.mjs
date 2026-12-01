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
//                    fountainWarned, sinkLooted*, throneLooted, treeLooted,
//                    treeSwarmReleased
//   oracle           minor and major consultations: 5.1 events minorOracle
//                    and majorOracle, 11.3 remainingOracles
//   artifact-naming  #name gives an elven dagger the name Sting: 11.3
//                    artifacts named
//   monster-status   a cancelled monster and a photographed one: 6.1
//                    statuses.cancelled, monsterVitality.photographed
//   quest-leader     a chat with the quest leader, at experience level 1 or
//                    14, and sometimes an attack on him: 11.3 questState
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRng } from '../lib.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { createSession } = await import(path.join(REPO, 'phase2-adapter.mjs'));
const { memoryStorage } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
const G = await import(path.join(REPO, 'js/gstate.js'));
const { ROOM, FOUNTAIN, THRONE } = await import(path.join(REPO, 'js/const.js'));

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '10'));
const SEED = Number(arg('--seed', '20261201'));
const OUT = path.resolve(arg('--out-dir', 'livesnap-rare-state'));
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
    async start() {
        const { session, observation } = await createSession(this.config, { storage: memoryStorage() });
        this.session = session;
        this.o = observation;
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
    // Debug-mode ^T to a free floor square next to (x, y): getpos's '@'
    // puts the cursor on the hero, and hjkl/HJKL (8 squares) move it.
    async teleportNear(x, y) {
        const occupied = new Set(this.monsters().map((m) => `${m.mx},${m.my}`));
        const spot = Object.values(DIRS).map(([dx, dy]) => [x + dx, y + dy]).find(([tx, ty]) =>
            this.g.level.locations[tx]?.[ty]?.typ === ROOM && !occupied.has(`${tx},${ty}`));
        if (!spot) return false;
        const [hx, hy] = this.hero();
        // ^T's prompt waits at --More--, and a first getpos shows its tip
        // (TIP_GETPOS) in a window first.
        await this.press('\x14');
        for (let i = 0; i < 6 && !/Move cursor/u.test(this.top()); i++)
            await this.press(/--More--/u.test(this.top()) ? '\r' : '\x1b');
        if (!/Move cursor/u.test(this.top())) { await this.settle(); return false; }
        let keys = '@';
        const moves = (d, big, small) => { let out = ''; for (let n = Math.abs(d); n > 0; n -= n >= 8 ? 8 : 1) out += n >= 8 ? big : small; return out; };
        keys += moves(spot[0] - hx, spot[0] > hx ? 'L' : 'H', spot[0] > hx ? 'l' : 'h');
        keys += moves(spot[1] - hy, spot[1] > hy ? 'J' : 'K', spot[1] > hy ? 'j' : 'k');
        await this.cmd(`${keys}.`);
        const [nx, ny] = this.hero();
        return nx === spot[0] && ny === spot[1];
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
};

const names = Object.keys(FAMILIES);
const wanted = arg('--families', names.join(',')).split(',');
fs.mkdirSync(OUT, { recursive: true });
const jsonl = path.resolve(arg('--jsonl', path.join(OUT, 'games.jsonl')));
fs.writeFileSync(jsonl, '');
for (let n = 0; n < COUNT; n++) {
    const family = wanted[n % wanted.length];
    const character = rng.pick(CHARACTERS);
    const seed = 1 + rng.int(0x7fffffff);
    const name = `${PREFIX}${family}-${String(n).padStart(3, '0')}`;
    const nethackrc = `OPTIONS=name:Probe,role:${character.role},race:${character.race},gender:${character.gender},`
        + `align:${character.align}\nOPTIONS=playmode:debug,!tutorial,!autopickup,pettype:none,!legacy,!splash_screen\n`;
    const config = { seed, datetime: '20260615120000', tzOffset: 240, nethackrc };
    const game = new Game(config);
    await game.start();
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
