// Compare the two arms of pilot.sh's trials.
//
//   node report.mjs <out-dir>
//
// <out-dir> holds t<n>/{archive,fresh}/report.json and state.json, as
// pilot.sh copies them back. For each trial and arm: the C seconds spent
// (bot play plus the oracle's re-recording) and the increments over the
// trial's shared seed round: new cells, new rarely set Livesnap keys and new
// difference clusters, also per C hour. Then, over the trials, the
// Vargha-Delaney A12 of archive over fresh for each increment (0.5: no
// difference; 1: archive always ahead), and the clusters only one arm found.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const trials = fs.readdirSync(dir).filter((d) => /^t\d+$/u.test(d)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
const rows = [];
const found = { archive: new Map(), fresh: new Map() };
for (const t of trials) {
    for (const arm of ['archive', 'fresh']) {
        const f = path.join(dir, t, arm, 'report.json');
        if (!fs.existsSync(f)) continue;
        const r = JSON.parse(fs.readFileSync(f, 'utf8'));
        const h = r.cSeconds / 3600;
        rows.push({ trial: t, arm, games: r.recorded, cSeconds: Math.round(r.cSeconds), cKeys: r.cKeys, returnFailed: r.returnFailed,
            desynced: r.desynced, newCells: r.newCells, newRareKeys: r.newRareKeys.length, newClusters: r.newClusters.length,
            clustersPerCHour: +(r.newClusters.length / h).toFixed(1), cellsPerCHour: +(r.newCells / h).toFixed(1) });
        for (const p of r.newClusters) found[arm].set(p, [...(found[arm].get(p) ?? []), t]);
    }
}
console.table(rows);
// A12: the chance that a random archive trial beats a random fresh one.
const a12 = (xs, ys) => {
    let s = 0;
    for (const x of xs) for (const y of ys) s += x > y ? 1 : x === y ? 0.5 : 0;
    return xs.length && ys.length ? +(s / (xs.length * ys.length)).toFixed(2) : null;
};
const col = (arm, k) => rows.filter((r) => r.arm === arm).map((r) => r[k]);
for (const k of ['newClusters', 'clustersPerCHour', 'newCells', 'cellsPerCHour', 'newRareKeys']) {
    const a = col('archive', k);
    const f = col('fresh', k);
    const mean = (v) => (v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(1) : null);
    console.log(`${k}: archive mean ${mean(a)} [${a.join(', ')}], fresh mean ${mean(f)} [${f.join(', ')}], A12 ${a12(a, f)}`);
}
const only = (a, b) => [...found[a]].filter(([p]) => !found[b].has(p)).map(([p, ts]) => `${p} (${ts.join(',')})`);
console.log(`clusters only the archive found: ${only('archive', 'fresh').join('; ') || 'none'}`);
console.log(`clusters only fresh games found: ${only('fresh', 'archive').join('; ') || 'none'}`);
