// Play scripted games in the port alone, before any C recording, and write
// what each game did there: the named js/ functions it entered (V8 precise
// coverage), the error that ended it, the note_unported() labels it reached
// and how long it took. audit-sample.mjs reads these rows to decide which
// games to record in C (README.md, "Audited port filter").
//
// Usage:
//   node port-screen.mjs --games <games.jsonl> --out <screen.jsonl> [--jobs 4]
//
// Only a game whose keys are fixed before it is played can be screened: a
// scripted game (game.recipe). A bot game ("bot": true) chooses each key from
// C's screen, so the port cannot play it alone; the tool refuses a games file
// that holds one. The run resumes: it skips ids already in --out.
//
// Output, beside one row per game in --out:
//   <out>.fns.json  the function table: an array of "js/<file>.js:<name>"
//                   strings. A row's fns holds indices into it. The table only
//                   grows, so earlier rows stay valid on resume.
// A row: {id, family, ms, fns, error, boundary, unported}. error is
// {name, message} when the port threw (runSegmentStrict(), as every local
// tool uses); boundary the same for a fail-closed boundary that ended a
// segment (jsmain.js onBoundary); unported the sorted game.unported labels of
// every segment. ms is the wall-clock time of the play, coverage included.
// Anonymous functions are left out: their names say nothing about C.
//
// --jobs worker processes each take every jobs-th game. The coverage is per
// worker process, and takePreciseCoverage() resets the counts after each
// game, so each row holds only its own game's functions.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJsonl } from './lib.mjs';
import { REPO } from './repo.mjs';

const SELF = new URL(import.meta.url).pathname;

// A storage handle shared by one game's segments, as
// scripts/diff-fresh.mjs runJsSession() makes.
function storageHandle() {
    const values = new Map();
    return {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); },
        get length() { return values.size; },
        key(index) { return [...values.keys()][index] ?? null; },
    };
}

const errorOf = (e) => ({ name: e?.name || typeof e, message: String(e?.message ?? e).slice(0, 300) });

// Worker: play the games at positions shard, shard + jobs, ... and print one
// JSON row per game, with function names instead of table indices.
async function worker(gamesFile, shard, jobs, skipFile) {
    const { Session } = await import('node:inspector/promises');
    const { runSegmentStrict } = await import(pathToFileURL(path.join(REPO, 'js', 'jsmain.js')).href);
    const { game } = await import(pathToFileURL(path.join(REPO, 'js', 'gstate.js')).href);
    const jsPrefix = pathToFileURL(path.join(REPO, 'js')).href + '/';
    const skip = new Set(fs.existsSync(skipFile) ? fs.readFileSync(skipFile, 'utf8').split('\n') : []);
    const session = new Session();
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
    await session.post('Profiler.takePreciseCoverage');
    const games = readJsonl(gamesFile);
    for (let i = shard; i < games.length; i += jobs) {
        const g = games[i];
        if (skip.has(g.id)) continue;
        const storage = storageHandle();
        const unported = new Set();
        let error = null; let boundary = null;
        const t0 = performance.now();
        try {
            for (const seg of g.recipe.segments) {
                await runSegmentStrict({ seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves: seg.moves, storage },
                    { onBoundary: (e) => { boundary = errorOf(e); } });
                for (const label of game.unported ?? []) unported.add(label);
                if (boundary) break;
            }
        } catch (e) {
            error = errorOf(e);
            for (const label of game.unported ?? []) unported.add(label);
        }
        const ms = Math.round(performance.now() - t0);
        const { result } = await session.post('Profiler.takePreciseCoverage');
        const fns = new Set();
        for (const script of result) {
            if (!script.url.startsWith(jsPrefix)) continue;
            const file = `js/${script.url.slice(jsPrefix.length)}`;
            for (const f of script.functions) if (f.functionName && f.ranges[0].count > 0) fns.add(`${file}:${f.functionName}`);
        }
        process.stdout.write(`${JSON.stringify({ id: g.id, family: g.family ?? null, ms, fns: [...fns], error, boundary, unported: [...unported].sort() })}\n`);
    }
}

async function main(args) {
    const one = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
    const gamesFile = path.resolve(one('--games', ''));
    const out = path.resolve(one('--out', ''));
    const jobs = Number(one('--jobs', '4'));
    if (!one('--games', '') || !one('--out', '')) throw new Error('usage: node port-screen.mjs --games <games.jsonl> --out <screen.jsonl> [--jobs 4]');
    const games = readJsonl(gamesFile);
    const bots = games.filter((g) => g.bot || !g.recipe);
    if (bots.length) throw new Error(`${bots.length} games have no fixed keys (bot games, first ${bots[0].id}); the port cannot play them alone`);
    const tablePath = `${out}.fns.json`;
    const table = fs.existsSync(tablePath) ? JSON.parse(fs.readFileSync(tablePath, 'utf8')) : [];
    const index = new Map(table.map((name, i) => [name, i]));
    const done = new Set(readJsonl(out).map((r) => r.id));
    const skipFile = `${out}.skip.tmp`;
    fs.writeFileSync(skipFile, [...done].join('\n'));
    const todo = games.filter((g) => !done.has(g.id)).length;
    console.error(`${games.length} games, ${done.size} already screened, ${todo} to play on ${jobs} workers`);
    const fd = fs.openSync(out, 'a');
    let n = 0;
    const saveTable = () => fs.writeFileSync(tablePath, JSON.stringify(table));
    const children = [];
    for (let k = 0; k < jobs; k++) {
        children.push(new Promise((resolve, reject) => {
            const child = spawn(process.execPath, [SELF, '--worker', gamesFile, String(k), String(jobs), skipFile], { stdio: ['ignore', 'pipe', 'inherit'] });
            let buf = '';
            child.stdout.on('data', (chunk) => {
                buf += chunk;
                let nl;
                while ((nl = buf.indexOf('\n')) >= 0) {
                    const row = JSON.parse(buf.slice(0, nl));
                    buf = buf.slice(nl + 1);
                    const before = table.length;
                    row.fns = row.fns.map((name) => {
                        if (!index.has(name)) { index.set(name, table.length); table.push(name); }
                        return index.get(name);
                    }).sort((a, b) => a - b);
                    // The table is saved before the row that uses it.
                    if (table.length > before) saveTable();
                    fs.writeSync(fd, `${JSON.stringify(row)}\n`);
                    if (++n % 500 === 0) console.error(`${n}/${todo}`);
                }
            });
            child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`worker ${k} exited ${code}`))));
        }));
    }
    try { await Promise.all(children); } finally { fs.closeSync(fd); fs.rmSync(skipFile, { force: true }); saveTable(); }
    console.error(`screened ${n} games`);
}

if (process.argv[2] === '--worker') await worker(process.argv[3], Number(process.argv[4]), Number(process.argv[5]), process.argv[6]);
else await main(process.argv.slice(2));
