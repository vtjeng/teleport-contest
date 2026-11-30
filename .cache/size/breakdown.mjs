// Per-file and per-function breakdown of the Phase II scored added bytes.
//
// Uses the kit's own normalization and per-file diff (phase2/diff/code-delta.mjs), so the
// per-file figures sum to what `node phase2/score-diff.mjs <base>` reports, without reading
// every changed blob in the repository as score-diff does (which takes minutes).
//
// Usage (from the repository root):
//   node .cache/size/breakdown.mjs [--base <commit>] [--rev <commit>|--worktree]
//                                  [--files N] [--hunks N] [--file js/x.js] [--tsv out.tsv]
// --worktree reads the candidate files from disk instead of a commit.
// Per-function attribution uses GNU diff on the normalized texts and charges each added
// normalized line to the nearest preceding top-level declaration; its file totals can differ
// slightly from the kit's Myers/patience figure, which the per-file column reports.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripCommentsAndNormalize, computeFileNormalizedDelta, scoreCodeDelta } from '../../phase2/diff/code-delta.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i < 0 ? dflt : args[i + 1]; };
const base = opt('--base', '1d9090a0b2a217932c32bb0ed9bde36c33c5149b');
const worktree = args.includes('--worktree');
const rev = opt('--rev', 'HEAD');
const nFiles = Number(opt('--files', 40));
const nHunks = Number(opt('--hunks', 0));
const onlyFile = opt('--file', null);
const tsv = opt('--tsv', null);

const git = (...a) => execFileSync('git', a, { maxBuffer: 256 << 20 });
const sources = JSON.parse(worktree ? readFileSync('package.json', 'utf8') : git('show', `${rev}:package.json`).toString()).phase2.sources;
const roots = [...sources, 'phase2-adapter.mjs'];
const listAt = ref => git('ls-tree', '-r', '--name-only', ref, '--', ...roots).toString().split('\n').filter(Boolean);
const after = worktree
    ? execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...roots]).toString().split('\n').filter(f => f && existsSync(f))
    : listAt(rev);
const before = new Set(listAt(base));
const readAfter = f => worktree ? readFileSync(f) : git('show', `${rev}:${f}`);
const readBefore = f => before.has(f) ? git('show', `${base}:${f}`) : null;

const tmp = mkdtempSync(join(tmpdir(), 'size-'));
const DECL = /^(?:export )?(?:default )?(?:async )?(?:function\*? ?([A-Za-z0-9_$]+)|(?:const|let|var|class) ([A-Za-z0-9_$]+))/;

function perFunction(path, b, a) {
    const nb = b ? stripCommentsAndNormalize(path, b.toString('utf8')) : '';
    const na = stripCommentsAndNormalize(path, a.toString('utf8'));
    writeFileSync(join(tmp, 'a'), nb); writeFileSync(join(tmp, 'b'), na);
    let out;
    try { out = execFileSync('diff', ['--minimal', '--unchanged-line-format=', '--old-line-format=', '--new-line-format=%dn\n', join(tmp, 'a'), join(tmp, 'b')], { maxBuffer: 256 << 20 }).toString(); }
    catch (e) { out = e.stdout.toString(); }
    const lines = na.split('\n');
    // Owner of each normalized line: the latest declaration that starts a line at brace depth 0.
    const owner = []; let cur = '(top)', depth = 0;
    for (let i = 0; i < lines.length; i++) {
        const m = depth === 0 && DECL.exec(lines[i]);
        if (m) cur = m[1] ?? m[2];
        owner.push(cur);
        // Rough depth tracking; literals were kept verbatim, so braces inside strings can skew it.
        for (const ch of lines[i].replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) { if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1); }
    }
    const byFn = new Map();
    for (const n of out.split('\n').filter(Boolean).map(Number)) {
        const fn = owner[n - 1]; const bytes = Buffer.byteLength(lines[n - 1], 'utf8') + 1;
        byFn.set(fn, (byFn.get(fn) ?? 0) + bytes);
    }
    return byFn;
}

const rows = [];
for (const f of after) {
    if (onlyFile && f !== onlyFile) continue;
    const a = readAfter(f), b = readBefore(f);
    if (b && Buffer.compare(a, b) === 0) continue;
    const d = computeFileNormalizedDelta({ path: f, beforeBytes: b, afterBytes: a });
    if (!d.addedNormalizedBytes) continue;
    rows.push({ f, added: d.addedNormalizedBytes, isNew: !b, a, b });
}
rows.sort((x, y) => y.added - x.added);
const total = rows.reduce((s, r) => s + r.added, 0);
console.log(`added normalized bytes: ${total}  points: ${scoreCodeDelta(total).toFixed(3)}  files: ${rows.length}`);
const tsvRows = [];
for (const r of rows.slice(0, onlyFile ? 1 : nFiles)) console.log(`${String(r.added).padStart(8)}  ${r.isNew ? 'new ' : 'mod '} ${r.f}`);
if (nHunks || onlyFile || tsv) {
    for (const r of rows) {
        const byFn = perFunction(r.f, r.b, r.a);
        for (const [fn, bytes] of byFn) tsvRows.push([r.f, fn, bytes]);
    }
    tsvRows.sort((x, y) => y[2] - x[2]);
    const shown = nHunks || 60;
    console.log(`\nlargest added blocks by enclosing top-level declaration (top ${shown}):`);
    for (const [f, fn, bytes] of tsvRows.slice(0, shown)) console.log(`${String(bytes).padStart(8)}  ${f}  ${fn}`);
    if (tsv) writeFileSync(tsv, 'file\tdeclaration\tadded_bytes\n' + tsvRows.map(r => r.join('\t')).join('\n') + '\n');
}
