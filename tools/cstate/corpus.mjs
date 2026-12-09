// Run the hidden-state oracle over many recordings in parallel and merge
// the comparisons.
//
//   node tools/cstate/corpus.mjs <oracle-dir> <out-dir> <jobs> <list-file>
//
// <list-file> names one .session.json per line. The files are split into
// chunks of CHUNK; each worker plays a chunk on the oracle (record.mjs) into
// a temporary directory, compares the port with it (compare.mjs), deletes
// the dumps, and leaves <out-dir>/chunks/<n>.json and its logs.
// <out-dir>/merged.json then holds every chunk's sessions and the paths
// merged: boundaries and sessions summed, the earliest chunk's first
// occurrence and example kept; and `cValues`, the values C's dump gave each
// member (compare.mjs), so that a member that never took two values shows
// as untested. Recordings the oracle does not reproduce
// (record.mjs prints DIFFERS) are listed in merged.json `notReproduced` and
// their comparisons are left out.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const CHUNK = 8;
const [oracle, outDir, jobsArg, listFile] = process.argv.slice(2);
if (!listFile) {
    console.error('usage: node tools/cstate/corpus.mjs <oracle-dir> <out-dir> <jobs> <list-file>');
    process.exit(2);
}
const files = fs.readFileSync(listFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
const chunkDir = path.join(outDir, 'chunks');
fs.mkdirSync(chunkDir, { recursive: true });
const chunks = [];
for (let i = 0; i < files.length; i += CHUNK) chunks.push(files.slice(i, i + CHUNK));

function run(cmd, args, logFile) {
    return new Promise((resolve) => {
        const log = fs.openSync(logFile, 'a');
        const child = spawn(cmd, args, { stdio: ['ignore', log, log] });
        child.on('close', (code) => { fs.closeSync(log); resolve(code); });
    });
}

async function doChunk(n) {
    const result = path.join(chunkDir, `${n}.json`);
    if (fs.existsSync(result)) return;
    const dumps = fs.mkdtempSync(path.join(os.tmpdir(), `cstate-${n}-`));
    const log = path.join(chunkDir, `${n}.log`);
    try {
        await run(process.execPath, [path.join(HERE, 'record.mjs'), oracle, dumps, ...chunks[n]], log);
        const reproduced = [];
        const notReproduced = [];
        for (const f of chunks[n]) {
            const name = path.relative(REPO, path.resolve(f)).replace(/\.session\.json$/, '').replaceAll(path.sep, '~');
            const check = path.join(dumps, `${name}.check.json`);
            const ok = fs.existsSync(check) && JSON.parse(fs.readFileSync(check, 'utf8')).same;
            (ok ? reproduced : notReproduced).push(f);
        }
        const part = path.join(dumps, 'compare.json');
        if (reproduced.length)
            await run(process.execPath, [path.join(HERE, 'compare.mjs'), dumps, part, ...reproduced], log);
        const cmp = fs.existsSync(part) ? JSON.parse(fs.readFileSync(part, 'utf8')) : { sessions: [], paths: [] };
        // normalisations.mjs reads only C's dumps.
        const normFile = path.join(dumps, 'norm.json');
        await run('sh', ['-c', `"${process.execPath}" "${path.join(HERE, 'normalisations.mjs')}" "${dumps}" > "${normFile}"`], log);
        let norm = null;
        try { norm = JSON.parse(fs.readFileSync(normFile, 'utf8')); } catch { /* reported by its absence */ }
        fs.writeFileSync(result, JSON.stringify({ ...cmp, notReproduced, norm }));
    } finally {
        // CSTATE_KEEP_DUMPS=<dir> keeps C's dumps there, to compare again
        // without the oracle (compare.mjs <dir> ...).
        if (process.env.CSTATE_KEEP_DUMPS) {
            fs.mkdirSync(process.env.CSTATE_KEEP_DUMPS, { recursive: true });
            for (const f of fs.readdirSync(dumps)) {
                if (f.endsWith('.jsonl')) fs.copyFileSync(path.join(dumps, f), path.join(process.env.CSTATE_KEEP_DUMPS, f));
            }
        }
        fs.rmSync(dumps, { recursive: true, force: true });
    }
}

let next = 0;
let done = 0;
async function worker() {
    while (next < chunks.length) {
        const n = next++;
        await doChunk(n);
        done++;
        if (done % 10 === 0) console.error(`${done}/${chunks.length} chunks`);
    }
}
await Promise.all(Array.from({ length: Number(jobsArg) }, worker));

// Merge.
const merged = { sessions: [], notReproduced: [], paths: new Map(), norm: new Map(), normTotal: 0, cValues: new Map() };
for (let n = 0; n < chunks.length; n++) {
    const file = path.join(chunkDir, `${n}.json`);
    if (!fs.existsSync(file)) { merged.notReproduced.push(...chunks[n].map((f) => `${f} (chunk ${n} failed)`)); continue; }
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    merged.sessions.push(...c.sessions);
    merged.notReproduced.push(...c.notReproduced);
    if (c.norm) {
        merged.normTotal += c.norm.total;
        for (const r of c.norm.rules) {
            const m = merged.norm.get(r.name) ?? { ...r, boundaries: 0, sessions: 0 };
            m.boundaries += r.boundaries;
            m.sessions += r.sessions;
            merged.norm.set(r.name, m);
        }
    }
    // compare.mjs cValues: distinct values (at most 12) and non-zero counts.
    for (const [p, t] of Object.entries(c.cValues ?? {})) {
        const m = merged.cValues.get(p) ?? { values: [], nonZero: 0 };
        for (const v of t.values) if (m.values.length < 12 && !m.values.includes(v)) m.values.push(v);
        m.nonZero += t.nonZero;
        merged.cValues.set(p, m);
    }
    for (const p of c.paths) {
        const m = merged.paths.get(p.path);
        if (!m) { merged.paths.set(p.path, { ...p }); continue; }
        m.boundaries += p.boundaries;
        if (!m.cNonZero && p.cNonZero) m.nonZeroExample = p.nonZeroExample;
        m.cNonZero = (m.cNonZero ?? 0) + (p.cNonZero ?? 0);
        m.sessions += p.sessions;
        m.sessionNames = [...m.sessionNames, ...p.sessionNames];
        for (const [k, v] of Object.entries(p.kinds)) m.kinds[k] = (m.kinds[k] ?? 0) + v;
    }
}
const out = {
    totals: {
        files: files.length,
        sessions: merged.sessions.length,
        boundaries: merged.sessions.reduce((a, s) => a + s.compared, 0),
        // compare.mjs: comparisons of a level the hero left earlier.
        rechecked: merged.sessions.reduce((a, s) => a + (s.rechecked ?? 0), 0),
        outOfSync: merged.sessions.reduce((a, s) => a + s.outOfSync, 0),
        desyncedSessions: merged.sessions.filter((s) => s.desync).length,
        notReproduced: merged.notReproduced.length,
        errors: merged.sessions.filter((s) => s.errors.length).length,
    },
    notReproduced: merged.notReproduced,
    normalisations: { boundaries: merged.normTotal, rules: [...merged.norm.values()]
        .map((r) => ({ ...r, share: r.boundaries / merged.normTotal })).sort((a, b) => b.share - a.share) },
    sessions: merged.sessions,
    paths: [...merged.paths.values()].sort((a, b) => b.boundaries - a.boundaries || a.path.localeCompare(b.path)),
    cValues: Object.fromEntries([...merged.cValues].sort(([a], [b]) => a.localeCompare(b))),
};
fs.writeFileSync(path.join(outDir, 'merged.json'), JSON.stringify(out));
console.log(JSON.stringify(out.totals));
