// Reduce failing games to small ones that fail the same way (README.md,
// "Reducing a failing game"). For each game:
//
// 1. Freeze it: the recording's launch fields and keys become a scripted
//    recipe, so a bot game replays without its bot (ddmin.mjs
//    freezeRecording()).
// 2. Replay the original recording in the port (no C) to get its result row
//    and its group key (group-key.mjs, the key agg.mjs groups by).
// 3. Cut the keys after the first mismatch, then delete key units with
//    ddmin (ddmin.mjs). Each probe records the candidate game in C and
//    replays it in the port with worker.mjs, exactly as run.mjs does a
//    batch game. A probe fails, and is kept, when its first mismatch has the
//    original's group key; the mismatch itself may move, since deleting keys
//    shifts the random-number stream. Probe 0 is the cut game itself: when
//    it does not fail the same way, the game is reported as not reducible.
//    Every kept probe is cut again at its own first mismatch.
//
// Usage (from a batch directory, as run.mjs; record C on Linux only):
//   node reduce.mjs [--batch .] [--ids a,b] [--per-group 2] [--limit 10]
//                   [--jobs 8] [--wave 16] [--max-probes 300]
//                   [--probe-timeout 180] [--out reduce] [recording ...]
// With recordings named on the command line, those games are reduced;
// otherwise the failing games of <batch>/results.jsonl (their recordings in
// <batch>/recordings/), all of --ids, or up to --per-group from each group,
// largest groups first, at most --limit games.
//
// Output, under --out (resolved against the batch directory):
//   <id>/original.session.json   the frozen original recipe
//   <id>/original-row.json       its result row (port replay of the original)
//   <id>/reduced.session.json    the reduced recipe
//   <id>/reduced-recording.session.json, <id>/reduced-row.json
//   <id>/probes.jsonl            one line per probe
//   summary.jsonl                one line per game, appended as each ends
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BASE, TOOLS, parseRc, readJsonl } from './lib.mjs';
import { REPO } from './repo.mjs';
import { prepareDiagWorkspace } from './diag-workspace.mjs';
import { groupKey } from './group-key.mjs';
import { cutAtMismatch, ddmin, freezeRecording, movesOf, probeConfigPath, recipeFor, unitsOf } from './ddmin.mjs';

const args = process.argv.slice(2);
const FLAGS = new Set(['--batch', '--ids', '--per-group', '--limit', '--jobs', '--wave', '--max-probes', '--probe-timeout', '--out']);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const positional = args.filter((a, i) => !FLAGS.has(a) && !FLAGS.has(args[i - 1]));
const BATCH = path.resolve(BASE, arg('--batch', '.'));
const OUT = path.resolve(BASE, arg('--out', 'reduce'));
const JOBS = Number(arg('--jobs', '8'));
const WAVE = Number(arg('--wave', '16'));
const MAX_PROBES = Number(arg('--max-probes', '300'));
const PROBE_TIMEOUT_MS = Number(arg('--probe-timeout', '180')) * 1000;
const PASSING = new Set(['pass', 'hostOnly']);
// Statuses that say the tools, not the port, failed (tally.mjs).
const TOOL_FAILURE = new Set(['cfail', 'workerError', 'jsRunnerError', 'jsTimeout']);

// ------------------------------------------------------------ games
function chooseGames() {
    if (positional.length) {
        return positional.map((f) => {
            const file = path.resolve(BASE, f);
            return { id: path.basename(file).replace(/\.session\.json$/u, ''), recording: file, row: null };
        });
    }
    const rows = readJsonl(path.join(BATCH, 'results.jsonl'))
        .filter((r) => !PASSING.has(r.status) && !TOOL_FAILURE.has(r.status));
    const ids = arg('--ids', null);
    let picked;
    if (ids) {
        const want = ids.split(',');
        picked = want.map((id) => rows.find((r) => r.id === id) ?? (() => { throw new Error(`${id}: no failing row in ${BATCH}/results.jsonl`); })());
    } else {
        const perGroup = Number(arg('--per-group', '2'));
        const groups = new Map();
        for (const r of rows) { const k = groupKey(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
        picked = [...groups.values()].sort((a, b) => b.length - a.length).flatMap((g) => g.slice(0, perGroup));
        picked = picked.slice(0, Number(arg('--limit', 'Infinity')));
    }
    return picked.map((r) => ({ id: r.id, recording: path.join(BATCH, 'recordings', `${r.id}.session.json`), row: r }));
}

// ------------------------------------------------------------ worker pool
const { createScoringWorkspace, removeScoringWorkspace } = await import(pathToFileURL(path.join(REPO, 'scripts', 'scoring-workspace.mjs')).href);
let normalRoot = null; let diagRoot = null;
const queue = []; let running = 0;
const children = new Set();
// Run worker.mjs on one game in directory dir (its SYNTH_DIR) and resolve to
// its result row. At most JOBS run at once.
function runWorker(dir, game) {
    return new Promise((resolve) => { queue.push({ dir, game, resolve }); pump(); });
}
function pump() {
    while (running < JOBS && queue.length) {
        const { dir, game, resolve } = queue.shift();
        running++;
        for (const d of ['tmp', 'recipes', 'recordings']) fs.mkdirSync(path.join(dir, d), { recursive: true });
        const child = spawn(process.execPath, [path.join(TOOLS, 'worker.mjs'), normalRoot, diagRoot], {
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, SYNTH_DIR: dir, RECORD_TIMEOUT_MS: String(PROBE_TIMEOUT_MS), JS_TIMEOUT_MS: String(PROBE_TIMEOUT_MS) },
        });
        children.add(child);
        let out = ''; let err = '';
        child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
        child.stderr.setEncoding('utf8').on('data', (c) => { err += c; if (err.length > 20000) err = err.slice(-10000); });
        child.on('close', (code) => {
            children.delete(child);
            running--;
            const i = out.lastIndexOf('__RESULT__');
            let r;
            try { r = JSON.parse(out.slice(i + 10).split('\n')[0]); } catch {
                r = { id: game.id, status: 'workerError', workerError: `exit ${code}: ${err.slice(-2000)}` };
            }
            resolve(r);
            pump();
        });
        child.stdin.end(JSON.stringify(game));
    }
}

// ------------------------------------------------------------ one game
const segKeys = (recipe) => recipe.segments.map((s) => s.moves.length);
const rmProbe = (dir, pid) => {
    fs.rmSync(path.join(dir, 'recordings', `${pid}.session.json`), { force: true });
    fs.rmSync(path.join(dir, 'recipes', `${pid}.session.json`), { force: true });
};

async function reduceGame(game, ordinal) {
    const t0 = Date.now();
    const dir = path.join(OUT, game.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const rec = JSON.parse(fs.readFileSync(game.recording, 'utf8'));
    const frozen = freezeRecording(rec);
    const original = { version: 5, segments: frozen };
    fs.writeFileSync(path.join(dir, 'original.session.json'), JSON.stringify(original));
    // groupKey() masks the hero's name, which it reads from the row's character.
    const meta = { family: game.row?.family ?? null, character: game.row?.character ?? { name: parseRc(frozen[0].nethackrc).name } };

    // The original's row: the port's replay of its recording (worker.mjs
    // replays a recording already in place without recording it). A batch
    // game is replayed in its batch directory, whose tmp/ held the
    // recorder's HOME, so that js-replay.mjs can substitute that path as
    // run.mjs's replay did; a named recording is copied into the game's
    // directory.
    let origRow;
    if (game.row) {
        origRow = await runWorker(BATCH, { id: game.id, ...meta, recipe: original });
    } else {
        fs.mkdirSync(path.join(dir, 'recordings'), { recursive: true });
        fs.copyFileSync(game.recording, path.join(dir, 'recordings', 'orig.session.json'));
        origRow = await runWorker(dir, { id: 'orig', ...meta, recipe: original });
        rmProbe(dir, 'orig');
    }
    fs.writeFileSync(path.join(dir, 'original-row.json'), JSON.stringify(origRow));
    const target = groupKey(origRow);
    const summary = { id: game.id, family: meta.family, group: target, batchGroup: game.row ? groupKey(game.row) : null, originalKeys: segKeys(original) };
    const finish = (extra) => {
        Object.assign(summary, extra, { wallMs: Date.now() - t0 });
        fs.appendFileSync(path.join(OUT, 'summary.jsonl'), `${JSON.stringify(summary)}\n`);
        console.log(`[${new Date().toISOString()}] ${game.id}: ${summary.outcome} ${JSON.stringify(summary.originalKeys)} -> ${JSON.stringify(summary.reducedKeys ?? null)} keys, ${summary.probes ?? 0} probes, ${(summary.wallMs / 1000).toFixed(0)}s  ${target}`);
        return summary;
    };
    if (PASSING.has(origRow.status) || TOOL_FAILURE.has(origRow.status)) return finish({ outcome: `original ${origRow.status}` });
    // The cut is at the key before first.step: check that the recording's
    // step there was read after the key the cut keeps last.
    const f = origRow.first;
    if (f && f.step > 0) {
        const seg = rec.segments[f.segment];
        summary.cutCheck = { stepKey: seg?.steps?.[f.step]?.key ?? null, lastKeptKey: seg?.moves?.[f.step - 1] ?? null, firstKey: f.key ?? null };
    }

    let probeNo = 0;
    const probes = path.join(dir, 'probes.jsonl');
    // One probe: record the candidate in C and replay it in the port; it
    // fails the same way when its group key is the original's. A failing
    // probe also returns its units cut at its own first mismatch, which
    // replay the same keys up to that mismatch and so fail the same way.
    async function probe(units, keep = false) {
        const pid = `p${String(++probeNo).padStart(4, '0')}`;
        const recipe = recipeFor(frozen, units, (p) => probeConfigPath(p, `-r${ordinal}${pid}`));
        const t = Date.now();
        const row = await runWorker(dir, { id: pid, ...meta, recipe });
        const key = TOOL_FAILURE.has(row.status) || PASSING.has(row.status) ? null : groupKey(row);
        const fails = key === target;
        fs.appendFileSync(probes, `${JSON.stringify({ probe: pid, keys: segKeys(recipe), status: row.status, key, fails, first: row.first ? { segment: row.first.segment, step: row.first.step } : null, ms: Date.now() - t, ...(TOOL_FAILURE.has(row.status) ? { error: String(row.cError ?? row.workerError ?? row.jsRunnerError ?? "").slice(0, 400) } : {}) })}\n`);
        if (!keep) rmProbe(dir, pid);
        return { pid, row, fails, cut: fails ? cutAtMismatch(units, row) : null };
    }
    const keyOf = (units) => JSON.stringify(movesOf(units));

    // Probe 0: the original cut after its first mismatch.
    const start = cutAtMismatch(unitsOf(frozen), origRow);
    const truncatedKeys = segKeys(recipeFor(frozen, start));
    const p0 = await probe(start);
    if (!p0.fails) return finish({ outcome: 'cut game does not reproduce', truncatedKeys, probes: 1, probe0: { status: p0.row.status, key: p0.row.status === 'fail' ? groupKey(p0.row) : null } });
    const result = await ddmin(p0.cut, async (cands) => {
        const outs = await Promise.all(cands.map((c) => probe(c)));
        return outs.map((o) => (o.fails ? { fails: true, units: o.cut } : { fails: false }));
    }, { wave: WAVE, maxProbes: MAX_PROBES, keyOf });

    // Record the reduced game once more, to keep its recording and row and
    // to check that the cut kept it failing.
    const last = await probe(result.units, true);
    const reduced = recipeFor(frozen, result.units);
    fs.writeFileSync(path.join(dir, 'reduced.session.json'), JSON.stringify(reduced));
    if (fs.existsSync(path.join(dir, 'recordings', `${last.pid}.session.json`))) {
        fs.renameSync(path.join(dir, 'recordings', `${last.pid}.session.json`), path.join(dir, 'reduced-recording.session.json'));
    }
    fs.writeFileSync(path.join(dir, 'reduced-row.json'), JSON.stringify(last.row));
    rmProbe(dir, last.pid);
    fs.rmSync(path.join(dir, 'tmp'), { recursive: true, force: true });
    let outcome = result.minimal ? 'reduced (1-minimal)' : 'reduced (probe budget reached)';
    if (!last.fails) outcome = `reduced game does not reproduce (${last.row.status})`;
    return finish({
        outcome,
        truncatedKeys,
        reducedKeys: segKeys(reduced),
        reducedUnits: result.units.filter((u) => u.text).length,
        reducedMoves: reduced.segments.map((s) => s.moves),
        reducedFirst: last.row.first ? { segment: last.row.first.segment, step: last.row.first.step } : null,
        probes: result.probes + 2,
        cacheHits: result.cacheHits,
        rounds: result.rounds,
    });
}

// ------------------------------------------------------------ main
const games = chooseGames();
fs.mkdirSync(OUT, { recursive: true });
console.log(`${games.length} games to reduce, jobs=${JOBS}, wave=${WAVE}, max probes ${MAX_PROBES} each`);
normalRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
diagRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
prepareDiagWorkspace(diagRoot);
const stop = () => { for (const c of children) c.kill('SIGTERM'); process.exit(130); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
const t0 = Date.now();
let summaries;
try {
    summaries = await Promise.all(games.map((g, i) => reduceGame(g, i).catch((e) => {
        const s = { id: g.id, outcome: `reducer error: ${e.stack || e}` };
        fs.appendFileSync(path.join(OUT, 'summary.jsonl'), `${JSON.stringify(s)}\n`);
        console.log(`${g.id}: ${s.outcome}`);
        return s;
    })));
} finally {
    removeScoringWorkspace(normalRoot);
    removeScoringWorkspace(diagRoot);
}
// Games of one group whose reduced keys differ: a group that may hold more
// than one cause.
const byGroup = new Map();
for (const s of summaries) if (s.reducedMoves) { if (!byGroup.has(s.group)) byGroup.set(s.group, []); byGroup.get(s.group).push(s); }
for (const [k, list] of byGroup) {
    const distinct = new Set(list.map((s) => JSON.stringify(s.reducedMoves))).size;
    console.log(`group (${list.length} games, ${distinct} distinct reduced games): ${k}`);
}
console.log(`done ${summaries.length} games in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
