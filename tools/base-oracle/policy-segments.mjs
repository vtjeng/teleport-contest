// Base policy for multi-segment sessions on shared storage, like the kit's
// fixed save-then-restore and ten-deaths sessions: each segment plays for a
// while and then saves, quits, dies or just stops; the next segment starts
// with the same name and options on the same storage, so it restores the
// save, meets bones, and adds to the top-ten list.
//   POLICY=./policy-segments.mjs node bb.mjs gen <batch> <seed> <n>
import { prng, settle, action, genConfig as baseConfig } from './policy.mjs';

export function genConfig(seed) { return baseConfig(seed); }

export async function playGame(p, job) {
    const R = prng(job.seed * 92821 + 11);
    const nseg = 2 + R.rnd(4);
    for (let s = 0; s < nseg; s++) {
        if (s > 0) {
            // A later segment: new seed and date, same name and options.
            const c = baseConfig(job.seed * 1000 + s);
            await p.segment({ ...c, nethackrc: job.config.nethackrc, configfile_path: job.config.configfile_path });
        }
        const opt = { debug: /playmode:debug/.test(job.config.nethackrc), die: R.pick([30, 60, 100]), quitting: false };
        await settle(p, R, opt);
        const len = R.pick([20, 60, 150, 400]);
        for (let i = 0; i < len && !p.ended; i++) { await action(p, R, opt); await settle(p, R, opt); }
        if (p.ended) continue;
        const end = R.rnd(100);
        if (end < 45) { await p.key('S'); opt.saving = true; await p.key('y'); await settle(p, R, opt); }
        else if (end < 75) { opt.quitting = true; await p.keysOf('#quit\n'); await settle(p, R, opt); }
        else if (end < 85 && opt.debug) {
            // Die: ask for a strong monster and stand still.
            opt.die = 100;
            for (let i = 0; i < 40 && !p.ended; i++) { await p.keysOf(i % 8 ? 's' : '\x07'); if (/Create what kind/.test(p.text)) await p.keysOf(`${R.pick(['soldier ant', 'troll', 'minotaur', 'cockatrice', 'purple worm'])}\n`); await settle(p, R, opt); }
        }
        // Otherwise the segment just stops mid-game.
    }
}
