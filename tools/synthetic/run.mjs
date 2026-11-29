// Resumable runner: process generated games with at most --jobs workers
// (default 4, so at most 4 C recorder processes), appending one line per game
// to results.jsonl and skipping ids already there.
// Usage: node run.mjs [--games inputs/games.jsonl] [--limit N] [--jobs 4]
//                     [--results results.jsonl] [--commit <sha>]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BASE, readJsonl } from './lib.mjs';
import { REPO } from './repo.mjs';

process.env.TMPDIR = path.join(BASE, 'tmp');
fs.mkdirSync(process.env.TMPDIR, { recursive: true });
for (const d of ['recipes', 'recordings']) fs.mkdirSync(path.join(BASE, d), { recursive: true });
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const GAMES = path.resolve(BASE, arg('--games', 'inputs/games.jsonl'));
const RESULTS = path.resolve(BASE, arg('--results', 'results.jsonl'));
const LIMIT = Number(arg('--limit', 'Infinity'));
const JOBS = Math.min(4, Number(arg('--jobs', '4')));
const COMMIT = arg('--commit', null);

const { createScoringWorkspace, removeScoringWorkspace } = await import(pathToFileURL(path.join(REPO, 'scripts', 'scoring-workspace.mjs')).href);

// The diagnostic workspace's rng.js records a stack at the target RNG call.
function prepareDiagWorkspace(root) {
    const file = path.join(root, 'js', 'rng.js');
    let src = fs.readFileSync(file, 'utf8');
    const pushes = src.split('_rngLog.push(').length - 1;
    const resets = src.split('_rngLog = [];').length - 1;
    if (pushes !== 2 || resets !== 3) throw new Error(`rng.js shape changed: ${pushes} pushes, ${resets} resets`);
    src = src.split('_rngLog.push(').join('__teleportPush(');
    src = src.split('_rngLog = [];').join('_rngLog = []; globalThis.__teleportCount = 0;');
    src += `
function __teleportPush(e) {
    _rngLog.push(e);
    if (/^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\\(/u.test(String(e).replace(/^\\d+\\s+/u, ''))) {
        const n = globalThis.__teleportCount++;
        if (n === globalThis.__teleportTarget) {
            const lim = Error.stackTraceLimit; Error.stackTraceLimit = 40;
            globalThis.__teleportStack = new Error('rng').stack; globalThis.__teleportEntry = e;
            Error.stackTraceLimit = lim;
        }
    }
}
`;
    fs.writeFileSync(file, src);
}

const all = readJsonl(GAMES).slice(0, LIMIT);
const done = new Set(readJsonl(RESULTS).map((r) => r.id));
const todo = all.filter((g) => !done.has(g.id));
console.log(`${all.length} games, ${done.size} done, ${todo.length} to run, jobs=${JOBS}`);
const normalRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
const diagRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
prepareDiagWorkspace(diagRoot);
// CENSUS=1: instrument the normal workspace so js-replay.mjs reports the
// note_unported() labels and swallowed refusals of every game.
// Batch 12: GAPLIST=<gaplist.json of the same commit> supplies the plain-Error
// refusal lines to instrument; census12.mjs maps the recorded sites to it.
if (process.env.CENSUS === '1') {
    const gl = process.env.GAPLIST ? JSON.parse(fs.readFileSync(process.env.GAPLIST, 'utf8')) : null;
    if (!gl) throw new Error('CENSUS=1 needs GAPLIST=<gaplist.json> for the same commit');
    const plainSites = gl.rows.filter((r) => r.kind === 'refusal (plain Error)').map((r) => r.site);
    const n = (await import('./census-lib.mjs')).instrumentCensusWorkspace(normalRoot, { plainSites });
    console.log(`census: ${n.made} Unsupported*Error constructions and ${n.plainMade} plain refusals instrumented`);
}
const runStart = Date.now();
fs.appendFileSync(path.join(BASE, 'run-log.jsonl'), `${JSON.stringify({ event: 'start', at: new Date().toISOString(), commit: COMMIT, repo: REPO, games: all.length, todo: todo.length, jobs: JOBS })}\n`);

let next = 0; let finished = 0; const counts = {};
const children = new Set();
function runOne(game) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(BASE, 'tools', 'worker.mjs'), normalRoot, diagRoot], { stdio: ['pipe', 'pipe', 'pipe'] });
        children.add(child);
        let out = ''; let err = '';
        child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
        child.stderr.setEncoding('utf8').on('data', (c) => { err += c; if (err.length > 20000) err = err.slice(-10000); });
        child.on('close', (code) => {
            children.delete(child);
            const i = out.lastIndexOf('__RESULT__');
            let r;
            try { r = JSON.parse(out.slice(i + 10).split('\n')[0]); } catch {
                r = { id: game.id, family: game.family, twoSeg: game.twoSeg, status: 'workerError', workerError: `exit ${code}: ${err.slice(-2000)}` };
            }
            r.commit = COMMIT;
            fs.appendFileSync(RESULTS, `${JSON.stringify(r)}\n`);
            finished++;
            counts[r.status] = (counts[r.status] || 0) + 1;
            if (finished % 25 === 0 || finished === todo.length) {
                const el = (Date.now() - runStart) / 1000;
                console.log(`[${new Date().toISOString()}] ${finished}/${todo.length} ${el.toFixed(0)}s ${JSON.stringify(counts)}`);
            }
            resolve();
        });
        child.stdin.end(JSON.stringify(game));
    });
}
async function lane() {
    while (next < todo.length) await runOne(todo[next++]);
}
const stop = () => { for (const c of children) c.kill('SIGTERM'); process.exit(130); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
try {
    await Promise.all(Array.from({ length: JOBS }, lane));
} finally {
    removeScoringWorkspace(normalRoot);
    removeScoringWorkspace(diagRoot);
}
fs.appendFileSync(path.join(BASE, 'run-log.jsonl'), `${JSON.stringify({ event: 'end', at: new Date().toISOString(), wallMs: Date.now() - runStart, finished })}\n`);
console.log(`done ${finished} in ${((Date.now() - runStart) / 1000).toFixed(0)}s ${JSON.stringify(counts)}`);
