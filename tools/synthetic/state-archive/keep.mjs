// Copy out the evidence for each difference cluster pilot.sh found: for
// every cluster, the recording of the first game that showed it and that
// game's oracle comparison (compare.mjs output).
//
//   node keep.mjs <work-dir> <out-dir>
//
// <work-dir> holds pilot.sh's t<n>/{seed,archive,fresh}/state.json. A
// cluster's first game is named once, however many trials or arms found it.
import fs from 'node:fs';
import path from 'node:path';

const [work, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const kept = new Map(); // cluster -> { arm, game }
for (const t of fs.readdirSync(work).filter((d) => /^t\d+$/u.test(d)).sort()) {
    for (const arm of ['seed', 'archive', 'fresh']) {
        const f = path.join(work, t, arm, 'state.json');
        if (!fs.existsSync(f)) continue;
        const st = JSON.parse(fs.readFileSync(f, 'utf8'));
        for (const [cluster, c] of Object.entries(st.clusters)) {
            if (kept.has(cluster) || (arm !== 'seed' && c.firstRound === 0)) continue;
            const rec = st.files[c.firstGame];
            if (!rec) continue;
            const dest = path.join(out, c.firstGame);
            if (!fs.existsSync(dest)) {
                fs.mkdirSync(dest, { recursive: true });
                fs.copyFileSync(rec, path.join(dest, path.basename(rec)));
                const cmp = path.join(path.dirname(path.dirname(rec)), 'oracle', c.firstGame, 'compare.json');
                if (fs.existsSync(cmp)) fs.copyFileSync(cmp, path.join(dest, 'compare.json'));
            }
            kept.set(cluster, { trial: t, arm, game: c.firstGame });
        }
    }
}
fs.writeFileSync(path.join(out, 'clusters.json'), `${JSON.stringify(Object.fromEntries(kept), null, 1)}\n`);
console.log(`${kept.size} clusters, ${new Set([...kept.values()].map((k) => k.game)).size} games kept`);
