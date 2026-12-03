// Summarise bb.mjs results: per game where O differs from J (screens or
// PRNG), whether S sides with J (ours alone) or with O (J alone), and the
// first differing rows. node agg2.mjs results/<batch>*.jsonl [--all]
import { readFileSync } from 'node:fs';
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const all = process.argv.includes('--all');
let n = 0, errs = 0, oj = 0, ojRng = 0, js = 0, os = 0;
const rows = [];
for (const f of files) for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
    const g = JSON.parse(l); n++;
    if (g.err) { errs++; continue; }
    const s = g.since, r = g.sinceRng ?? {};
    if (s.JS !== undefined) js++;
    if (s.OS !== undefined) os++;
    if (r.OJ !== undefined && s.OJ === undefined) ojRng++;
    if (s.OJ === undefined && r.OJ === undefined) continue;
    oj++;
    const at = Math.min(s.OJ ?? Infinity, r.OJ ?? Infinity);
    const sAgreesJ = (s.JS ?? Infinity) > at && (r.JS ?? Infinity) > at;
    const sAgreesO = (s.OS ?? Infinity) > at && (r.OS ?? Infinity) > at;
    let cls = sAgreesJ && !sAgreesO ? 'O-alone' : sAgreesO && !sAgreesJ ? 'J-alone' : 'all-differ';
    const o = (g.at?.OJ?.o ?? '').split('\n')[0], j = (g.at?.OJ?.r ?? '').split('\n')[0];
    // Known artifacts of the reference's 32-bit emscripten build and libc.
    if (/base size 80|regex error/.test(j)) { cls = 'known'; }
    rows.push({ name: g.name, cls, at, screen: s.OJ, rng: r.OJ, o, j, recent: g.at?.OJ?.recent });
}
console.log(`${n} games, ${errs} harness errors; O-J differ in ${oj} (${ojRng} PRNG only); O-S ${os}, J-S ${js}`);
for (const r of rows) if (all || r.cls !== 'J-alone') console.log(`${r.cls.padEnd(10)} ${r.name} at ${r.at} scr ${r.screen ?? '-'} rng ${r.rng ?? '-'}\n   O ${r.o.slice(0, 90)}\n   J ${r.j.slice(0, 90)}\n   keys ${JSON.stringify(r.recent ?? '').slice(-60)}`);
const cnt = {}; for (const r of rows) cnt[r.cls] = (cnt[r.cls] ?? 0) + 1;
console.log(cnt);
