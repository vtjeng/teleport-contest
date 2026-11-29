// Replay recordings through the coverage recorder and collect what C and Lua
// lines each game runs.
//
//   node tools/coverage-map/covrun.mjs <jobs.jsonl> <outdir> --recorder <dir> [--jobs 4]
//
// <dir> is a coverage build from tools/instrumented-recorder/build.sh
// coverage. Each jobs line is {id, group, path} (jobs.mjs writes them): path
// is a v5 recording or recipe, which scripts/record-session.mjs records
// again. A recording's step count is the completion contract, so a game that
// ends early replays correctly.
//
// Worker k writes its C profile to <outdir>/prof/<group>/w<k>-%c%m.profraw in
// continuous mode: each process mmaps that file and counts into it, so the
// counts survive SIGTERM and SIGKILL, and no two workers share a file. Each
// NetHack process counts Lua lines into its own mmapped file
// (NETHACK_LUACOV); after each game they are merged into one row of
// <outdir>/lua.jsonl,
//   {id, group, other, files: {"<name>.lua": {"<line>": instructions}}},
// and deleted. A game that runs no Lua (one that ends at the name prompt)
// gets a row with no files.
//
// The new recording is compared step by step with the input (cmp-sessions.mjs)
// and deleted; the verdict goes to <outdir>/results.jsonl with the input's
// git blob hash. A mismatch means the input was recorded by another recorder
// build or is a recipe; the coverage still describes the game C played. A job
// already in results.jsonl is skipped, so a stopped run resumes (and may
// repeat a lua.jsonl row; readers keep the last row of each id). A worker
// takes a whole group at a time, so each group's profiles hold only its games.
//
// Each game records from its own fresh copy of the install directory, without
// the binary. The kit's scripts/record-session.mjs records in the directory
// it is given, and recordings that share one overwrite each other's lock,
// level, save and bones files, so four workers on one directory, or one game
// after another that leaves a save behind, would record games C did not play.
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compareSessions} from './cmp-sessions.mjs';

// The checkout that holds this tool: its scripts/record-session.mjs records.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const option = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const [jobsPath, outDirArg] = process.argv.slice(2);
const recorderArg = option('--recorder');
if (!jobsPath || !outDirArg || !recorderArg) {
    console.error('usage: node covrun.mjs <jobs.jsonl> <outdir> --recorder <dir> [--jobs 4]');
    process.exit(2);
}
const GAMEDIR = path.join(path.resolve(recorderArg), 'install', 'games', 'lib', 'nethackdir');
const outDir = path.resolve(outDirArg);  // the recorder chdirs, so the profile path must be absolute
const JOBS = Math.min(4, Number(option('--jobs') ?? 4));
// A build without the Lua counter would leave every Lua row empty; refuse it.
if (!fs.readFileSync(`${GAMEDIR}/nethack`).includes('NETHACK_LUACOV'))
    throw new Error(`${GAMEDIR}/nethack has no Lua line counter: build it with tools/instrumented-recorder/build.sh coverage`);
const jobs = fs.readFileSync(jobsPath, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
fs.mkdirSync(outDir, {recursive: true});
const resultsPath = path.join(outDir, 'results.jsonl');
const luaPath = path.join(outDir, 'lua.jsonl');
const done = new Set();
if (fs.existsSync(resultsPath)) for (const l of fs.readFileSync(resultsPath, 'utf8').split('\n'))
    if (l) done.add(JSON.parse(l).id);
const todo = jobs.filter(j => !done.has(j.id));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'covrun-'));
// NetHack ignores a NETHACKDIR longer than 128 bytes (nethack-c/README.md).
const NETHACKDIR_MAX_LENGTH = 128;
function privateInstall() {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'i-'));
    if (dir.length > NETHACKDIR_MAX_LENGTH)
        throw new Error(`install copy path ${dir} is over ${NETHACKDIR_MAX_LENGTH} bytes; set TMPDIR to a shorter directory`);
    fs.cpSync(GAMEDIR, dir, {recursive: true, filter: (src) => src !== path.join(GAMEDIR, 'nethack')});
    return dir;
}
console.error(`${todo.length} of ${jobs.length} jobs to run, ${JOBS} workers`);

// One NETHACK_LUACOV file (tools/instrumented-recorder/lcovline.c, struct lc_file):
// "LUACOV1\0", u32 nslots, nlines, namelen, used, u64 other, then slots of
// name[namelen] + u64 count[nlines].
function readLuacov(file, into) {
    const fd = fs.openSync(file, 'r');
    try {
        const h = Buffer.alloc(32);
        fs.readSync(fd, h, 0, 32, 0);
        if (h.toString('latin1', 0, 8) !== 'LUACOV1\0') throw new Error(`${file}: bad magic`);
        const nlines = h.readUInt32LE(12), namelen = h.readUInt32LE(16), used = h.readUInt32LE(20);
        into.other += Number(h.readBigUInt64LE(24));
        const slot = namelen + 8 * nlines;
        const b = Buffer.alloc(slot * used);
        fs.readSync(fd, b, 0, b.length, 32);
        for (let k = 0; k < used; k++) {
            const base = k * slot;
            let name = b.toString('latin1', base, base + namelen).replace(/\0.*$/s, '');
            if (name.startsWith('(') && name.endsWith(')')) name = name.slice(1, -1);
            const lines = into.files[name] ??= {};
            for (let line = 0; line < nlines; line++) {
                const c = b.readBigUInt64LE(base + namelen + 8 * line);
                if (c) lines[line] = (lines[line] ?? 0) + Number(c);
            }
        }
    } finally { fs.closeSync(fd); }
}

function run(job, worker) {
    return new Promise(resolve => {
        const profDir = path.join(outDir, 'prof', job.group);
        fs.mkdirSync(profDir, {recursive: true});
        const out = path.join(tmpRoot, `w${worker}.json`);
        fs.rmSync(out, {force: true});
        const luaDir = path.join(tmpRoot, `w${worker}-lua`);
        fs.rmSync(luaDir, {recursive: true, force: true});
        fs.mkdirSync(luaDir);
        const install = privateInstall();
        const t0 = Date.now();
        const child = spawn(process.execPath, [`${REPO}/scripts/record-session.mjs`, job.path, out], {
            cwd: REPO,
            env: {...process.env, NETHACK_BINARY: `${GAMEDIR}/nethack`, NETHACK_INSTALL: install,
                LLVM_PROFILE_FILE: path.join(profDir, `w${worker}-%c%m.profraw`),
                NETHACK_LUACOV: path.join(luaDir, '%p.luacov')},
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let err = '';
        child.stderr.on('data', d => { err = (err + d).slice(-2000); });
        const killer = setTimeout(() => child.kill('SIGKILL'), 15 * 60 * 1000);
        child.on('close', code => {
            clearTimeout(killer);
            fs.rmSync(install, {recursive: true, force: true});
            const ms = Date.now() - t0;
            const row = {id: job.id, group: job.group, ms, code};
            let ran = false;
            try {
                const bytes = fs.readFileSync(job.path);
                row.blob = crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
                const a = JSON.parse(bytes.toString('utf8'));
                ran = fs.existsSync(out);
                const b = JSON.parse(fs.readFileSync(out, 'utf8'));
                Object.assign(row, compareSessions(a, b));
            } catch (e) {
                row.match = false;
                row.why = `no output: ${err.trim().split('\n').at(-1) || e.message}`;
            }
            fs.rmSync(out, {force: true});
            // A game that recorded but left no profile means the counters are
            // not being written at all (LLVM_PROFILE_FILE, a stale binary).
            if (ran && !fs.readdirSync(profDir).some(f => f.startsWith(`w${worker}-`))) {
                console.error(`no profile written in ${profDir} after ${job.id}; stopping`);
                process.exit(3);
            }
            const lua = {id: job.id, group: job.group, other: 0, files: {}};
            const luaFiles = fs.readdirSync(luaDir).filter(f => f.endsWith('.luacov'));
            for (const f of luaFiles) readLuacov(path.join(luaDir, f), lua);
            fs.rmSync(luaDir, {recursive: true, force: true});
            row.luaProcs = luaFiles.length;
            fs.appendFileSync(luaPath, `${JSON.stringify(lua)}\n`);
            fs.appendFileSync(resultsPath, `${JSON.stringify(row)}\n`);
            resolve(row);
        });
    });
}

const groups = new Map();
for (const j of todo) {
    if (!groups.has(j.group)) groups.set(j.group, []);
    groups.get(j.group).push(j);
}
const untaken = [...groups.values()];
const running = [];
function take(mine) {
    if (mine && mine.length) return mine;
    if (untaken.length) { const g = untaken.shift(); running.push(g); return g; }
    return running.filter(g => g.length).sort((a, b) => b.length - a.length)[0];
}
let finished = 0;
const t0 = Date.now();
await Promise.all(Array.from({length: JOBS}, async (_, w) => {
    let mine;
    while ((mine = take(mine))) {
        const job = mine.shift();
        const row = await run(job, w);
        finished++;
        if (finished % 50 === 0 || !row.match)
            console.error(`${finished}/${todo.length} ${((Date.now() - t0) / 1000).toFixed(0)}s`
                + ` ${row.id} ${row.match ? 'ok' : `MISMATCH ${row.why}`}`);
    }
}));
fs.rmSync(tmpRoot, {recursive: true, force: true});
console.error(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
