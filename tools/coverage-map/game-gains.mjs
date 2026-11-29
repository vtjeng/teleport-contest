// What each recorded game adds to a coverage map: the gameplay lines it runs
// that the map's games do not.
//
//   node tools/coverage-map/game-gains.mjs targets <map> > targets.json
//   node tools/coverage-map/game-gains.mjs measure --targets <targets.json>
//       --binary <nethack> --batch <dir> --out <gains.jsonl> [--jobs 8]
//       [--follow] [--delete]
//
// `targets` lists the lines of a map (analyze.py, then rank.py) that no game
// ran in a function rank.py puts in the `gameplay` category: the lines a new
// game can add to the coverage figure. Each is "<file>:<line>", the file
// relative to the recorder build (src/hack.c), in a fixed order.
//
// `measure` reads a tools/synthetic batch directory recorded with the
// coverage recorder and SYNTH_PROFILE_DIR=<dir>/prof (worker.mjs): one
// profile per game, <dir>/prof/<id>-*.profraw. For each game in
// <dir>/results.jsonl it exports the profile's line counts with llvm-cov
// (lcov format) and writes one row to <gains.jsonl>:
//   {id, family, status, steps, bytes, movesSha1, gains: [index...]}
// where gains are the indices into targets.json of the target lines the game
// ran, steps the recording's step count over all segments, bytes its size,
// and movesSha1 the SHA-1 of its segments' keys (JSON array of each
// segment's moves), which shows whether a later recording of the same game
// played the same keys. A game with no recording or no profile gets
// gains: null. --follow keeps polling until <dir>/DONE exists, for a run
// still in progress; --delete removes each game's profile and recording once
// its row is written. A game already in <gains.jsonl> is skipped.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PROFDATA = 'llvm-profdata-18';
const LLVMCOV = 'llvm-cov-18';

// The build-relative name of a source file, from the path llvm-cov reports.
const relFile = (file) => file.match(/(?:^|\/)((?:src|win\/tty)\/[^/]+\.c)$/u)?.[1] ?? null;

function targets(mapDir) {
    const funcs = JSON.parse(fs.readFileSync(path.join(mapDir, 'coverage-functions.json'), 'utf8'));
    if (!funcs.some((f) => f.category)) throw new Error(`${mapDir}/coverage-functions.json has no categories: run rank.py first`);
    const zero = new Map();
    let cur = null;
    for (const line of fs.readFileSync(path.join(mapDir, 'coverage.lcov'), 'utf8').split('\n')) {
        if (line.startsWith('SF:')) {
            cur = relFile(line.slice(3).trim());
            if (cur && !zero.has(cur)) zero.set(cur, new Set());
        } else if (cur && line.startsWith('DA:')) {
            const [ln, count] = line.slice(3).split(',');
            if (Number(count) === 0) zero.get(cur).add(Number(ln));
        }
    }
    const out = new Set();
    for (const f of funcs) {
        if (f.category !== 'gameplay') continue;
        for (const ln of zero.get(f.file) ?? []) if (ln >= f.start && ln <= f.end) out.add(`${f.file}:${ln}`);
    }
    const lines = [...out].sort((a, b) => {
        const [fa, la] = a.split(':'); const [fb, lb] = b.split(':');
        return fa < fb ? -1 : fa > fb ? 1 : Number(la) - Number(lb);
    });
    return { map: path.resolve(mapDir), lines };
}

function run(cmd, args) {
    return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        const chunks = []; let err = '';
        child.stdout.on('data', (c) => chunks.push(c));
        child.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
        child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks).toString('utf8'))
            : reject(new Error(`${cmd} exited ${code}: ${err.trim()}`))));
    });
}

// The target indices a profile's lcov export runs.
export function gainsFromLcov(lcov, index) {
    const gains = [];
    let cur = null;
    for (const line of lcov.split('\n')) {
        if (line.startsWith('SF:')) cur = relFile(line.slice(3).trim());
        else if (cur && line.startsWith('DA:')) {
            const comma = line.indexOf(',', 3);
            const count = line.slice(comma + 1).split(',')[0];
            if (count === '0') continue;
            const i = index.get(`${cur}:${line.slice(3, comma)}`);
            if (i !== undefined) gains.push(i);
        }
    }
    return gains.sort((a, b) => a - b);
}

async function measure(opts) {
    const { lines } = JSON.parse(fs.readFileSync(opts.targets, 'utf8'));
    const index = new Map(lines.map((t, i) => [t, i]));
    const batch = path.resolve(opts.batch);
    const profDir = path.join(batch, 'prof');
    const done = new Set();
    if (fs.existsSync(opts.out)) {
        for (const l of fs.readFileSync(opts.out, 'utf8').split('\n')) if (l.trim()) done.add(JSON.parse(l).id);
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'game-gains-'));
    const one = async (row) => {
        const out = { id: row.id, family: row.family ?? null, status: row.status, gains: null };
        const rec = path.join(batch, 'recordings', `${row.id}.session.json`);
        const profs = fs.existsSync(profDir) ? fs.readdirSync(profDir)
            .filter((f) => f.startsWith(`${row.id}-`) && f.endsWith('.profraw')
                && /^\d+_\d+\.profraw$/u.test(f.slice(row.id.length + 1)))
            .map((f) => path.join(profDir, f)) : [];
        if (fs.existsSync(rec)) {
            const text = fs.readFileSync(rec, 'utf8');
            const session = JSON.parse(text);
            out.steps = session.segments.reduce((n, s) => n + s.steps.length, 0);
            out.bytes = Buffer.byteLength(text);
            out.movesSha1 = crypto.createHash('sha1').update(JSON.stringify(session.segments.map((s) => s.moves))).digest('hex');
        }
        if (profs.length && out.steps) {
            const pd = path.join(tmp, `${row.id}.profdata`);
            try {
                await run(PROFDATA, ['merge', '-sparse', '-o', pd, ...profs]);
                out.gains = gainsFromLcov(await run(LLVMCOV, ['export', '-format=lcov', '-skip-expansions', '-skip-functions',
                    opts.binary, `-instr-profile=${pd}`]), index);
            } catch (e) {
                out.error = e.message.slice(0, 500);
            } finally {
                fs.rmSync(pd, { force: true });
            }
        }
        fs.appendFileSync(opts.out, `${JSON.stringify(out)}\n`);
        if (opts.delete) {
            for (const p of profs) fs.rmSync(p, { force: true });
            fs.rmSync(rec, { force: true });
        }
    };
    const resultsPath = path.join(batch, 'results.jsonl');
    for (;;) {
        const finished = fs.existsSync(path.join(batch, 'DONE'));
        const rows = fs.existsSync(resultsPath) ? fs.readFileSync(resultsPath, 'utf8').split('\n')
            .filter((l) => l.endsWith('}')).map((l) => { try { return JSON.parse(l); } catch { return null; } })
            .filter((r) => r && !done.has(r.id)) : [];
        for (const r of rows) done.add(r.id);
        let next = 0;
        await Promise.all(Array.from({ length: opts.jobs }, async () => {
            while (next < rows.length) await one(rows[next++]);
        }));
        if (!opts.follow || (finished && !rows.length)) break;
        if (!rows.length) await new Promise((r) => setTimeout(r, 10000));
    }
    fs.rmSync(tmp, { recursive: true, force: true });
}

function option(args, name, fallback) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
}

const [verb, ...args] = process.argv.slice(2);
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (!isMain) {
    // Imported (tests): no command line.
} else if (verb === 'targets' && args.length === 1) {
    const t = targets(args[0]);
    process.stdout.write(`${JSON.stringify(t)}\n`);
    console.error(`${t.lines.length} unexecuted gameplay lines`);
} else if (verb === 'measure' && option(args, '--targets') && option(args, '--binary') && option(args, '--batch') && option(args, '--out')) {
    await measure({ targets: option(args, '--targets'), binary: path.resolve(option(args, '--binary')),
        batch: option(args, '--batch'), out: path.resolve(option(args, '--out')), jobs: Number(option(args, '--jobs', 8)),
        follow: args.includes('--follow'), delete: args.includes('--delete') });
} else {
    console.error('usage: game-gains.mjs targets <map> | measure --targets <t> --binary <nethack> --batch <dir> --out <gains.jsonl> [--jobs 8] [--follow] [--delete]');
    process.exit(2);
}
