// Distinct defects per family for one pilot round: the agg.mjs first-mismatch
// groups (summary.json) of the round's JavaScript replay, counted per
// family (a group counts for every family with a member in it) and per 100
// games. C failures (cfail) and worker errors are not defects.
// Usage: node family-groups.mjs <batch dir>   (reads summary.json, which agg.mjs writes, and results.jsonl)
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const sum = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
const rows = fs.readFileSync(path.join(dir, 'results.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const DEFECT = /^(fail:|refusal|crash)/u;
const groups = sum.groups.filter((g) => DEFECT.test(g.category));
if (sum.groupCount > sum.groups.length) console.log(`warning: ${sum.groupCount - sum.groups.length} groups beyond agg's --top were not read`);
const fam = {};
for (const r of rows) { fam[r.family] ??= { games: 0, fail: 0, groups: new Set(), cfail: 0 }; fam[r.family].games++; if (r.status === 'cfail' || r.status === 'workerError') fam[r.family].cfail++; else if (r.status !== 'pass' && r.status !== 'hostOnly') fam[r.family].fail++; }
const famOf = new Map(rows.map((r) => [r.id, r.family]));
for (const g of groups) for (const id of g.ids) fam[famOf.get(id)]?.groups.add(g.key);
const total = rows.length;
console.log(`games ${total}, distinct defects ${groups.length} (${(100 * groups.length / total).toFixed(1)} per 100 games), failing games ${rows.filter((r) => DEFECT.test(r.status === 'fail' ? `fail:${r.failKind}` : r.status)).length}, C failures ${rows.filter((r) => r.status === 'cfail').length}`);
console.log('family       games fail cfail distinct per100');
for (const [f, v] of Object.entries(fam).sort((a, b) => b[1].groups.size / b[1].games - a[1].groups.size / a[1].games)) {
    console.log(`${f.padEnd(12)} ${String(v.games).padStart(5)} ${String(v.fail).padStart(4)} ${String(v.cfail).padStart(5)} ${String(v.groups.size).padStart(8)} ${(100 * v.groups.size / v.games).toFixed(1).padStart(6)}`);
}
console.log('');
for (const g of groups) {
    const e = g.examples[0] || {};
    console.log(`[${g.count}] ${g.key}`);
    console.log(`     ${Object.entries(g.families).map(([k, n]) => `${k}:${n}`).join(' ')}  e.g. ${e.id} seg ${e.segment} step ${e.step} key ${JSON.stringify(e.key)}${e.js ? ` C ${e.c} @ ${e.cCaller} JS ${e.js} @ ${e.jsCaller}` : ''}${e.cRow != null ? ` C "${String(e.cRow).trim().slice(0, 90)}" JS "${String(e.jsRow).trim().slice(0, 90)}"` : ''}${e.refusal ? ` refusal ${e.refusal.message} @ ${e.refusal.site}` : ''}${e.crash ? ` crash ${e.crash.message} @ ${e.crash.site}` : ''}`);
}
