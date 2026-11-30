// Uncovered code in the scored sources, from NODE_V8_COVERAGE directories.
// Merges block coverage across every run (a byte counts as covered if any run executed it),
// then prints each maximal uncovered range of a file with its normalized byte count.
// Usage: node .cache/size/uncovered.mjs <file> <covdir>... [--min N]
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripCommentsAndNormalize } from '../../phase2/diff/code-delta.mjs';
const args = process.argv.slice(2);
const mi = args.indexOf('--min'); const min = mi < 0 ? 200 : Number(args.splice(mi, 2)[1]);
const [file, ...dirs] = args;
const src = readFileSync(file, 'utf8');
const url = pathToFileURL(resolve(file)).href;
const covered = new Uint8Array(src.length); let seen = false;
for (const d of dirs) for (const f of readdirSync(d)) {
    for (const s of JSON.parse(readFileSync(`${d}/${f}`, 'utf8')).result) {
        if (s.url !== url) continue;
        seen = true;
        const cnt = new Int32Array(src.length).fill(-1);
        for (const fn of s.functions) for (const r of fn.ranges) cnt.fill(r.count, r.startOffset, r.endOffset);
        for (let i = 0; i < src.length; i++) if (cnt[i] > 0) covered[i] = 1;
    }
}
if (!seen) { console.log(`${file}: never loaded`); process.exit(); }
const lineOf = (i) => src.slice(0, i).split('\n').length;
let total = 0; const out = [];
for (let i = 0; i < src.length;) {
    if (covered[i] || /\s/.test(src[i])) { i++; continue; }
    let j = i; while (j < src.length && !covered[j]) j++;
    const norm = stripCommentsAndNormalize(file, src.slice(i, j)).length;
    total += norm;
    if (norm >= min) out.push(`${String(norm).padStart(6)}  ${file}:${lineOf(i)}-${lineOf(j)}  ${src.slice(i, j).trim().split('\n')[0].slice(0, 90)}`);
    i = j;
}
console.log(`${file}: ${total} normalized bytes uncovered`);
console.log(out.join('\n'));
