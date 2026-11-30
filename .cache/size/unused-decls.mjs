// Lists top-level declarations whose name appears nowhere else in the scored sources
// (js/ and phase2-adapter.mjs), with the added bytes the breakdown charges to them.
// A hit is a candidate only: dynamic lookups (obj[name], string tables) can still reach it.
// Usage: node .cache/size/unused-decls.mjs [.cache/size/by-declaration.tsv]
import { readFileSync, readdirSync } from 'node:fs';
const tsv = process.argv[2] ?? '.cache/size/by-declaration.tsv';
const added = new Map();
for (const line of readFileSync(tsv, 'utf8').trim().split('\n').slice(1)) {
    const [f, fn, b] = line.split('\t'); added.set(`${f}\t${fn}`, Number(b));
}
const files = ['phase2-adapter.mjs', ...readdirSync('js').filter(f => f.endsWith('.js')).map(f => `js/${f}`)];
const text = new Map(files.map(f => [f, readFileSync(f, 'utf8')]));
const all = [...text.values()].join('\n');
const DECL = /^(?:export )?(?:default )?(?:async )?(?:function\*? ?([A-Za-z0-9_$]+)|(?:const|let|var|class) ([A-Za-z0-9_$]+))/gm;
const out = [];
for (const [f, src] of text) {
    for (const m of src.matchAll(DECL)) {
        const name = m[1] ?? m[2];
        const n = all.match(new RegExp(`(?<![A-Za-z0-9_$])${name.replace(/\$/g, '\\$')}(?![A-Za-z0-9_$])`, 'g'))?.length ?? 0;
        if (n <= 1) out.push([added.get(`${f}\t${name}`) ?? 0, f, name]);
    }
}
out.sort((a, b) => b[0] - a[0]);
for (const [b, f, name] of out) console.log(`${String(b).padStart(7)}  ${f}  ${name}`);
