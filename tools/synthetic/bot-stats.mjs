// Statistics over bot-recorded games: node pilotstats.mjs <results.jsonl> [games.jsonl]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, readJsonl, screenText } from './lib.mjs';
const [resPath, gamesPath] = process.argv.slice(2);
const rows = readJsonl(path.resolve(BASE, resPath));
const games = gamesPath ? new Map(readJsonl(path.resolve(BASE, gamesPath)).map((g) => [g.id, g])) : new Map();
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const keys = []; const segs = {}; const roles = {}; let deaths = 0; let earlyDeath = 0; let gamesWithDeath = 0; const depth = []; const ends = {};
const byFam = {}; let segCount = 0; const firstSegKeys = [];
for (const r of rows) {
    const rec = path.join(BASE, 'recordings', `${r.id}.session.json`);
    if (!fs.existsSync(rec)) continue;
    const b = r.bot; if (!b) continue;
    const total = b.segs.reduce((a, s) => a + s.keys, 0);
    keys.push(total);
    segs[b.segs.length] = (segs[b.segs.length] || 0) + 1;
    const role = r.character?.role; roles[role] = (roles[role] || 0) + 1;
    depth.push(Math.max(...b.segs.map((s) => s.maxDlvl)));
    let died = false;
    for (const [i, s] of b.segs.entries()) {
        segCount++;
        const kind = s.status === 'premature-exit' ? (s.save ? 'save' : 'ended') : s.status;
        ends[kind] = (ends[kind] || 0) + 1;
        if (kind === 'ended') { deaths++; died = true; if (s.keys < 300) earlyDeath++; }
    }
    firstSegKeys.push(b.segs[0].keys);
    if (died) gamesWithDeath++;
    const f = (byFam[r.family] ??= { n: 0, keys: [], died: 0, segs: 0 });
    f.n++; f.keys.push(total); f.segs += b.segs.length; if (died) f.died++;
}
const out = {
    games: keys.length, keys: { min: Math.min(...keys), p10: q(keys, 0.1), median: q(keys, 0.5), p90: q(keys, 0.9), max: Math.max(...keys), mean: Math.round(keys.reduce((a, b) => a + b, 0) / keys.length) },
    segmentsPerGame: segs, segmentEnds: ends, segments: segCount, gamesWithADeath: gamesWithDeath, segmentsEndedByDeathOrEscape: deaths, deathsBefore300Keys: earlyDeath,
    maxDlvl: { median: q(depth, 0.5), p90: q(depth, 0.9), max: Math.max(...depth), dist: depth.reduce((m, d) => { m[d] = (m[d] || 0) + 1; return m; }, {}) },
    roles, families: Object.fromEntries(Object.entries(byFam).map(([k, f]) => [k, { n: f.n, medianKeys: q(f.keys, 0.5), segs: f.segs, gamesWithDeath: f.died }])),
};
console.log(JSON.stringify(out, null, 1));
