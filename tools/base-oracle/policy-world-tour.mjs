// Base policy for debug-mode tours of special levels, like the kit's
// world-tour sessions: raise the level, then travel with ^V to listed
// levels (never Fort Ludios) and play a burst of mixed actions on each:
// wishes, created monsters, fights, objects, traps and level features.
//   POLICY=./policy-world-tour.mjs node bb.mjs gen <batch> <seed> <n>
import { prng, settle, action, genConfig as baseConfig } from './policy.mjs';

export function genConfig(seed) {
    const c = baseConfig(seed);
    // Always debug mode; keep the rest of the generated options.
    const rc = c.nethackrc.replace(/,playmode:\w+/, '').replace(/^(OPTIONS=name:[^\n]*)/, '$1,playmode:debug');
    return { ...c, nethackrc: rc };
}

const BUFFS = ['blessed +3 gray dragon scale mail', 'blessed amulet of life saving', 'blessed ring of levitation', 'potion of hallucination',
    'blessed +2 silver dragon scale mail', 'wand of digging', 'wand of create monster', 'scroll of taming', 'blessed scroll of genocide',
    'magic marker', 'wand of wishing', 'potion of polymorph', 'ring of polymorph control', 'blessed ring of conflict', 'cursed scroll of teleportation'];

const POLY = ['xorn', 'vampire lord', 'master mind flayer', 'purple worm', 'cockatrice', 'nymph', 'iron golem', 'red dragon', 'black dragon',
    'umber hulk', 'giant eel', 'jellyfish', 'floating eye', 'werewolf', 'succubus', 'gelatinous cube', 'hill giant', 'gold golem',
    'vampire bat', 'leprechaun', 'rock piercer', 'trapper', 'earth elemental', 'titan', 'newt', 'rust monster', 'disenchanter'];

export async function playGame(p, job) {
    const R = prng(job.seed * 4481 + 29);
    const opt = { debug: true, die: R.pick([0, 5, 20]), quitting: false };
    await settle(p, R, opt);
    if (R.rnd(2)) { await p.keysOf(`#levelchange\n${R.pick([14, 20, 30])}\n`); await settle(p, R, opt); }
    for (let i = 0; i < 1 + R.rnd(3); i++) { await p.key('\x17'); if (/For what do you wish/.test(p.text)) await p.keysOf(`${R.pick(BUFFS)}\n`); await settle(p, R, opt); }
    const stops = 2 + R.rnd(6);
    for (let s = 0; s < stops && !p.ended; s++) {
        await p.keysOf('\x16?\n');
        if (/\(\d+ of \d+\)|\(end\)/.test(p.text)) {
            // Collect the letters of every page, then pick one (not Ludios).
            const letters = [];
            letters.push(...p.s.t.map((l) => l.match(/^ ?([a-zA-Z]) - (.*)/)).filter(Boolean).filter((m) => !/knox|Ludios/i.test(m[2])).map((m) => m[1]));
            if (letters.length) await p.key(R.pick(letters)); else await p.key('\x1b');
        }
        await settle(p, R, opt);
        if (R.rnd(10) < 4) {
            await p.keysOf('#polyself\n');
            if (/Become what kind/.test(p.text)) await p.keysOf(`${R.pick(POLY)}\n`);
            await settle(p, R, opt);
        }
        const burst = R.pick([10, 30, 80, 150]);
        for (let i = 0; i < burst && !p.ended; i++) { await action(p, R, opt); await settle(p, R, opt); }
    }
    if (!p.ended) await p.keysOf('i\x1b+\x1b\\\x1b\x18 \x1bss:');
}
