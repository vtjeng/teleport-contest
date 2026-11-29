// Regenerate historical batches from batches.json and compare each output's
// SHA-256 with the one recorded for the batch.
// Usage: node regenerate.mjs [--out <dir>] [--keep] [id...]
//   With no id, every entry that records a sha256 is regenerated.
//   --out <dir>  write the regenerated game files there (default: a
//                temporary directory, removed afterwards unless --keep).
// An entry with `regexCommit` is generated with js/posixregex.js from that
// commit (git archive of its js/ tree), because the coverage-directed and
// level-loading generators drop rc lines that the port's regex engine
// rejects, and that engine has changed since. An entry with `reducedAlloc`
// is also cut to its recorded subset with subset.py and compared with
// `reducedSha256` when that is given. Exit status 1 when any output differs.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOLS } from './lib.mjs';

const REPO_ROOT = path.resolve(TOOLS, '..', '..');
const argv = process.argv.slice(2);
const flag = (k) => { const i = argv.indexOf(k); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const keep = argv.includes('--keep'); if (keep) argv.splice(argv.indexOf('--keep'), 1);
const outArg = flag('--out');
const outDir = outArg ? path.resolve(outArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'synthetic-regen-'));
fs.mkdirSync(outDir, { recursive: true });
const entries = JSON.parse(fs.readFileSync(path.join(TOOLS, 'batches.json'), 'utf8'));
const chosen = argv.length ? entries.filter((e) => argv.includes(e.id)) : entries.filter((e) => e.sha256);
const unknown = argv.filter((id) => !entries.some((e) => e.id === id));
if (unknown.length) { console.error(`unknown id: ${unknown.join(', ')}`); process.exit(2); }

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
// js/ of a commit, extracted once per run.
const jsTrees = new Map();
function regexModule(commit) {
    if (!jsTrees.has(commit)) {
        const dir = path.join(outDir, `js-${commit}`);
        fs.mkdirSync(dir, { recursive: true });
        const archive = spawnSync('git', ['-C', REPO_ROOT, 'archive', commit, 'js'], { maxBuffer: 1 << 30 });
        if (archive.status !== 0) throw new Error(`git archive ${commit} js: ${archive.stderr}`);
        const untar = spawnSync('tar', ['-x', '-C', dir], { input: archive.stdout });
        if (untar.status !== 0) throw new Error(`tar: ${untar.stderr}`);
        jsTrees.set(commit, path.join(dir, 'js', 'posixregex.js'));
    }
    return jsTrees.get(commit);
}
function generate(part, regexCommit, out) {
    const extra = regexCommit ? ['--regex-js', regexModule(regexCommit)] : [];
    const r = spawnSync(process.execPath, [path.join(TOOLS, part.generator), ...part.args, ...extra, '--out', out], { encoding: 'utf8', cwd: outDir, maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`${part.generator} exited ${r.status}: ${(r.stderr || '').slice(-1000)}`);
}

let bad = 0;
try {
    for (const e of chosen) {
        const t0 = Date.now();
        const out = path.join(outDir, `${e.id}.jsonl`);
        try {
            const parts = e.parts || [{ generator: e.generator, args: e.args }];
            const pieces = parts.map((p, i) => { const f = `${out}.part${i}`; generate(p, e.regexCommit, f); return f; });
            fs.writeFileSync(out, Buffer.concat(pieces.map((f) => fs.readFileSync(f))));
            for (const f of pieces) fs.rmSync(f);
            const got = sha(out);
            const same = e.sha256 ? got === e.sha256 : null;
            let line = `${e.id}: ${same === null ? 'no recorded hash' : same ? 'same' : 'DIFFERENT'} (${Date.now() - t0} ms, sha256 ${got.slice(0, 12)})`;
            if (same === false) bad++;
            if (e.reducedAlloc) {
                const alloc = `${out}.alloc`; const sub = `${out}.reduced.jsonl`;
                fs.writeFileSync(alloc, `${e.reducedAlloc}\n`);
                const r = spawnSync('python3', [path.join(TOOLS, 'subset.py'), out, alloc, sub], { encoding: 'utf8' });
                if (r.status !== 0) throw new Error(`subset.py: ${r.stderr}`);
                if (e.reducedSha256) {
                    const ok = sha(sub) === e.reducedSha256;
                    if (!ok) bad++;
                    line += `; reduced subset ${ok ? 'same' : 'DIFFERENT'}`;
                }
            }
            console.log(line);
        } catch (err) {
            bad++;
            console.log(`${e.id}: ERROR ${err.message}`);
        }
    }
} finally {
    if (!keep && !outArg) fs.rmSync(outDir, { recursive: true, force: true });
}
console.log(bad ? `${bad} difference(s)` : `all ${chosen.length} regenerated outputs match`);
process.exit(bad ? 1 : 0);
