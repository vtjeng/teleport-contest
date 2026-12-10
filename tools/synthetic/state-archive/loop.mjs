// A Go-Explore-style state archive over bot games, scored by where the
// port's state disagrees with C's, and its control: fresh seeded games of
// the same bot families. Runs on a Linux VM (pilot.sh), since it records C.
//
//   node loop.mjs seed  <dir> --jobs J --count N --seed S --families gen,...
//   node loop.mjs arm   <dir> --from <seed-dir> --arm archive|fresh --jobs J
//                       --budget <bot-play seconds> --round-size R --seed S
//
// Each round is one pipeline over a set of bot games (<dir>/rounds/<n>/):
//
// 1. tools/synthetic/run.mjs plays each game on the C recorder with its bot
//    (SYNTH_C_ONLY=1: the port does not replay here). results.jsonl gives
//    each game's recordMs, the bot-play wall time.
// 2. cells.mjs replays each recording in the port and lists the archive
//    cells it reaches (descriptor.mjs) while the port stays in sync.
// 3. tools/cstate/corpus.mjs plays each recording on the state oracle and
//    compares the port's state, and with CSTATE_WIRE=1 its Livesnap export,
//    with C's at every command boundary. A difference cluster is a
//    generalised path of merged.json, counted unless every difference on it
//    is of kind js-undefined.
//
// `seed` runs one round of fresh games, shared by both arms so that each
// arm's figures are increments over the same start. `arm` continues from
// it until the arm's bot-play seconds reach --budget:
//
// - fresh: each round is --round-size new games from the same generators
//   under new seeds;
// - archive: each round selects --round-size cells (select()), returns to
//   each by replaying its shortest known key prefix (child.mjs), and lets
//   the bot that played the parent play 50 to 300 more keys under a new
//   bot seed. A child whose replay of the prefix differs from its parent's
//   recording is counted and its cells are not used. Cells reached in a
//   child join the archive with the child's prefix when it is shorter.
//
// Outputs: <dir>/state.json (the archive and the totals), <dir>/rounds.jsonl
// (one line per round) and, under <dir>/rounds/<n>/, the round's inputs,
// recordings, results, cells and oracle comparison.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeRng } from '../lib.mjs';
import { childGame, sameReturn } from './child.mjs';
import { RARE_KEYS } from './descriptor.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const ORACLE = path.join(REPO, '.cache', 'cstate', 'oracle');

const [mode, dirArg, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d; };
const DIR = path.resolve(dirArg ?? '.');
const JOBS = Number(opt('--jobs', '8'));
const readJsonl = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a);

function run(cmd, args, { env = {}, cwd = REPO, logFile = null } = {}) {
    return new Promise((resolve) => {
        const out = logFile ? fs.openSync(logFile, 'a') : 'ignore';
        const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', out, out] });
        child.on('close', (code) => { if (logFile) fs.closeSync(out); resolve(code); });
    });
}

// Run fn over items with at most `jobs` at once.
async function pool(items, jobs, fn) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, async () => {
        while (next < items.length) await fn(items[next++]);
    }));
}

// ---------------------------------------------------------------- one round

// One recorded game after play: its cells (cells.mjs), then the oracle
// (tools/cstate/record.mjs re-records it on the oracle build, and
// compare.mjs compares). Returns the cells line, the game's difference
// clusters and the oracle's C time (record.mjs's wall time).
async function describe(rd, id) {
    const file = path.join(rd, 'recordings', `${id}.session.json`);
    const work = path.join(rd, 'oracle', id);
    fs.mkdirSync(work, { recursive: true });
    const logFile = path.join(work, 'log.txt');
    const cellsFile = path.join(work, 'cells.jsonl');
    fs.rmSync(cellsFile, { force: true });
    const t0 = Date.now();
    await run(process.execPath, ['--max-old-space-size=3072', path.join(HERE, 'cells.mjs'), cellsFile, file], { logFile });
    const cellsMs = Date.now() - t0;
    const dumps = path.join(work, 'dumps');
    const t1 = Date.now();
    await run(process.execPath, [path.join(REPO, 'tools/cstate/record.mjs'), ORACLE, dumps, file], { logFile });
    const oracleMs = Date.now() - t1;
    const check = fs.existsSync(dumps) ? fs.readdirSync(dumps).find((f) => f.endsWith('.check.json')) : null;
    const reproduced = Boolean(check && JSON.parse(fs.readFileSync(path.join(dumps, check), 'utf8')).same);
    let cmp = null;
    const t2 = Date.now();
    if (reproduced) {
        await run(process.execPath, ['--max-old-space-size=3072', path.join(REPO, 'tools/cstate/compare.mjs'), dumps, path.join(work, 'compare.json'), file],
            { env: { CSTATE_WIRE: '1' }, logFile });
        try { cmp = JSON.parse(fs.readFileSync(path.join(work, 'compare.json'), 'utf8')); } catch { /* counted as no comparison */ }
    }
    const compareMs = Date.now() - t2;
    fs.rmSync(dumps, { recursive: true, force: true });
    const cells = readJsonl(cellsFile)[0] ?? null;
    // A cluster counts unless every difference on it is js-undefined (a
    // member the port does not keep).
    const paths = (cmp?.paths ?? []).filter((p) => !Object.keys(p.kinds).every((k) => k === 'js-undefined'));
    return { id, cells, reproduced, compared: Boolean(cmp), session: cmp?.sessions?.[0] ?? null, cellsMs, oracleMs, compareMs,
        diffs: paths.map((p) => p.path),
        examples: Object.fromEntries(paths.map((p) => [p.path, { first: p.first, example: p.example, nonZeroExample: p.nonZeroExample, kinds: p.kinds }])) };
}

// Play, describe and compare one round's games (rd/inputs/games.jsonl).
async function pipeline(rd) {
    const t0 = Date.now();
    await run(process.execPath, [path.join(REPO, 'tools/synthetic/run.mjs'), '--games', 'inputs/games.jsonl', '--jobs', String(JOBS)],
        { env: { SYNTH_DIR: rd, SYNTH_C_ONLY: '1' }, logFile: path.join(rd, 'run.log') });
    const playWallMs = Date.now() - t0;
    const results = readJsonl(path.join(rd, 'results.jsonl'));
    const described = new Map();
    const t1 = Date.now();
    await pool(results.filter((r) => r.status === 'recorded').map((r) => r.id), JOBS, async (id) => {
        const d = await describe(rd, id);
        described.set(id, d);
        const line = { ...d, examples: undefined, cells: d.cells && { ...d.cells, setKeys: d.cells.setKeys.length } };
        fs.appendFileSync(path.join(rd, 'described.jsonl'), `${JSON.stringify(line)}\n`);
    });
    return { results, described, timing: { playWallMs, describeWallMs: Date.now() - t1 }, wallMs: Date.now() - t0 };
}

// ---------------------------------------------------------------- state

function emptyState() {
    return {
        archive: {}, // cell -> { file, gameId, seg, k, prefixKeys, firstRound, reached, visits, diffScore }
        games: {}, // id -> game spec (for children)
        setKeys: {}, // Livesnap key -> games setting it
        clusters: {}, // difference path -> { games, firstGame, firstRound }
        files: {}, // game id -> its recording
        totals: { games: 0, recorded: 0, recordMs: 0, oracleMs: 0, cMs: 0, cKeys: 0, returnFailed: 0, desynced: 0, notReproduced: 0, wallMs: 0, rounds: 0 },
    };
}
const loadState = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
const saveState = (dir, st) => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(st));

// Fold one round into the state.
function absorb(st, rd, round, games, out) {
    const byId = new Map(games.map((g) => [g.id, g]));
    const t = st.totals;
    t.rounds++;
    t.wallMs += out.wallMs;
    const summary = { round, games: games.length, recorded: 0, recordMs: 0, oracleMs: 0, cMs: 0, cKeys: 0, returnFailed: 0,
        desynced: 0, notReproduced: 0, newCells: [], newRareKeys: [], newClusters: [], timing: out.timing };
    const rareClusters = new Set();
    const examples = {};
    for (const r of out.results) {
        const g = byId.get(r.id);
        t.games++;
        summary.recordMs += r.recordMs ?? 0;
        if (r.status !== 'recorded') continue;
        summary.recorded++;
        const file = path.join(rd, 'recordings', `${r.id}.session.json`);
        const keys = (r.cKeys ?? []).reduce((a, b) => a + b, 0);
        summary.cKeys += keys;
        st.games[r.id] = g;
        st.files[r.id] = file;
        // The return to the parent's state.
        let returned = true;
        if (g.parent) {
            const parentFile = st.files[g.parent.id];
            const parent = parentFile && fs.existsSync(parentFile) ? JSON.parse(fs.readFileSync(parentFile, 'utf8')) : null;
            const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!parent || sameReturn(parent, rec, g.parent)) { returned = false; summary.returnFailed++; }
        }
        const d = out.described.get(r.id);
        summary.oracleMs += d?.oracleMs ?? 0;
        const c = d?.cells;
        if (c?.desync) summary.desynced++;
        if (d && !d.reproduced) summary.notReproduced++;
        // Difference clusters: every recorded game counts, as the oracle
        // compares only boundaries where the port is still in sync.
        for (const p of d?.diffs ?? []) {
            const cl = st.clusters[p];
            if (!cl) {
                st.clusters[p] = { games: 1, firstGame: r.id, firstRound: round };
                summary.newClusters.push(p);
                examples[p] = d.examples[p];
            } else cl.games++;
        }
        if (!c || !returned) continue;
        for (const key of c.setKeys) {
            if (!st.setKeys[key]) { st.setKeys[key] = 0; if (RARE_KEYS.has(key)) summary.newRareKeys.push(key); }
            st.setKeys[key]++;
        }
        const segKeys = JSON.parse(fs.readFileSync(file, 'utf8')).segments.map((s) => s.moves.length);
        for (const [cell, [seg, k]] of Object.entries(c.cells)) {
            const prefixKeys = segKeys.slice(0, seg).reduce((a, b) => a + b, 0) + k;
            const a = st.archive[cell];
            if (!a) {
                st.archive[cell] = { file, gameId: r.id, seg, k, prefixKeys, firstRound: round, reached: 1, visits: 0, diffScore: 0 };
                summary.newCells.push(cell);
            } else {
                a.reached++;
                if (prefixKeys < a.prefixKeys) Object.assign(a, { file, gameId: r.id, seg, k, prefixKeys });
            }
        }
    }
    // Disagreement credit: a game showing a cluster that at most two games
    // have shown credits every cell it reached.
    for (const [id, d] of out.described) {
        const rare = d.diffs.filter((p) => st.clusters[p].games <= 2);
        if (!rare.length) continue;
        rare.forEach((p) => rareClusters.add(p));
        for (const cell of Object.keys(d.cells?.cells ?? {})) if (st.archive[cell]) st.archive[cell].diffScore += rare.length;
    }
    summary.cMs = summary.recordMs + summary.oracleMs;
    for (const k of ['recorded', 'recordMs', 'oracleMs', 'cMs', 'cKeys', 'returnFailed', 'desynced', 'notReproduced']) t[k] += summary[k];
    summary.rareClusters = [...rareClusters];
    summary.examples = examples;
    summary.cells = Object.keys(st.archive).length;
    return summary;
}

// ---------------------------------------------------------------- choosing

// Weighted choice of n cells: few visits, few games reaching it, a rare
// Livesnap key, past disagreement, and a short prefix to replay.
// - Novelty is the product of the archive-wide factor (games reaching the
//   cell) and a within-game one (cells whose shortest prefix lies in the
//   same game), so that one game's many cells do not flood the choice
//   (Henaff et al. 2023).
// - Disagreement counts by its rank among the cells' scores, not its raw
//   value (Latent Go-Explore): the top-scoring cell weighs at most 3 times
//   an unscored one.
function select(st, n, rng) {
    const entries = Object.entries(st.archive);
    const perGame = new Map();
    for (const [, a] of entries) perGame.set(a.gameId, (perGame.get(a.gameId) ?? 0) + 1);
    const scores = [...new Set(entries.map(([, a]) => a.diffScore))].sort((x, y) => x - y);
    const rank = (s) => (s > 0 && scores.length > 1 ? scores.indexOf(s) / (scores.length - 1) : 0);
    const weight = ([cell, a]) => (1 / Math.sqrt(1 + a.visits)) * (1 / Math.sqrt(a.reached)) * (1 / Math.sqrt(perGame.get(a.gameId)))
        * (cell.startsWith('rare:') ? 3 : 1) * (1 + 2 * rank(a.diffScore))
        * (1 / (1 + a.prefixKeys / 2000));
    const picked = [];
    const w = entries.map(weight);
    for (let i = 0; i < n && entries.length; i++) {
        let r = rng.next() * w.reduce((x, y) => x + y, 0);
        let j = 0;
        while (j < w.length - 1 && r >= w[j]) { r -= w[j]; j++; }
        picked.push(entries[j]);
        entries[j][1].visits++;
        w[j] = weight(entries[j]);
    }
    return picked;
}

// ---------------------------------------------------------------- modes

const GENERATORS = (s) => s.split(',').filter(Boolean);

async function freshGames(rd, families, count, seed, tag) {
    const gens = GENERATORS(families);
    fs.mkdirSync(path.join(rd, 'inputs'), { recursive: true });
    const all = [];
    for (const [i, gen] of gens.entries()) {
        const n = Math.floor(count / gens.length) + (i < count % gens.length ? 1 : 0);
        if (!n) continue;
        const file = path.join(rd, 'inputs', `${gen}.jsonl`);
        await run(process.execPath, [path.join(REPO, 'tools/synthetic/generators', `${gen}.mjs`), '--count', String(n), '--seed', String(seed + i),
            '--prefix', `${tag}-${gen}-${seed + i}-`, '--out', file]);
        all.push(...readJsonl(file));
    }
    fs.writeFileSync(path.join(rd, 'inputs', 'games.jsonl'), `${all.map((g) => JSON.stringify(g)).join('\n')}\n`);
    return all;
}

async function seedMode() {
    const st = emptyState();
    const rd = path.join(DIR, 'rounds', '0');
    const games = await freshGames(rd, opt('--families'), Number(opt('--count')), Number(opt('--seed')), 'seed');
    log(`seed round: ${games.length} games`);
    const out = await pipeline(rd);
    const s = absorb(st, rd, 0, games, out);
    st.families = opt('--families');
    fs.appendFileSync(path.join(DIR, 'rounds.jsonl'), `${JSON.stringify(s)}\n`);
    saveState(DIR, st);
    log(`seed round done: ${s.recorded} recorded, ${s.cells} cells, ${Object.keys(st.clusters).length} clusters, ${(s.cMs / 1000).toFixed(0)} C seconds`);
}

async function armMode() {
    const from = path.resolve(opt('--from'));
    const arm = opt('--arm');
    const budget = Number(opt('--budget')) * 1000;
    const size = Number(opt('--round-size'));
    const seed = Number(opt('--seed'));
    const rng = makeRng(seed);
    fs.mkdirSync(DIR, { recursive: true });
    const st = loadState(from);
    const base = structuredClone(st.totals);
    let spent = 0;
    const newRareKeys = [];
    for (let round = 1; spent < budget; round++) {
        const rd = path.join(DIR, 'rounds', String(round));
        fs.mkdirSync(path.join(rd, 'inputs'), { recursive: true });
        let games;
        if (arm === 'fresh') {
            games = await freshGames(rd, st.families, size, seed + 100 * round, 'fresh');
        } else {
            games = [];
            for (const [cell, a] of select(st, size, rng)) {
                const parent = JSON.parse(fs.readFileSync(a.file, 'utf8'));
                const id = `archive-child-${String(st.totals.games + games.length + 1).padStart(5, '0')}`;
                const g = childGame({ parent, parentGame: st.games[a.gameId], at: { seg: a.seg, k: a.k }, id,
                    botSeed: 1 + rng.int(0x7fffffff), keys: 50 + rng.int(251) });
                g.parent.id = a.gameId;
                g.cell = cell;
                // The bot continuations tried from this cell; a new bot
                // seed each time, so no two are the same.
                (a.tried ??= []).push({ family: g.family, botSeed: g.botSeed, keys: g.segments.at(-1).keys, child: id });
                games.push(g);
            }
            fs.writeFileSync(path.join(rd, 'inputs', 'games.jsonl'), `${games.map((g) => JSON.stringify(g)).join('\n')}\n`);
        }
        const out = await pipeline(rd);
        const s = absorb(st, rd, round, games, out);
        spent += s.cMs;
        newRareKeys.push(...s.newRareKeys);
        s.spentMs = spent;
        fs.appendFileSync(path.join(DIR, 'rounds.jsonl'), `${JSON.stringify(s)}\n`);
        saveState(DIR, st);
        log(`${arm} round ${round}: ${s.recorded}/${s.games} recorded, ${s.returnFailed} returns failed, +${s.newCells.length} cells (${s.cells}),`
            + ` +${s.newRareKeys.length} rare keys, +${s.newClusters.length} clusters; C time ${(spent / 1000).toFixed(0)}/${budget / 1000} s`);
    }
    const d = (k) => st.totals[k] - base[k];
    const report = {
        arm, budgetSeconds: budget / 1000, rounds: st.totals.rounds - base.rounds, games: d('games'), recorded: d('recorded'),
        botPlaySeconds: d('recordMs') / 1000, oracleSeconds: d('oracleMs') / 1000, cSeconds: d('cMs') / 1000, cKeys: d('cKeys'), returnFailed: d('returnFailed'), desynced: d('desynced'),
        notReproduced: d('notReproduced'), wallSeconds: d('wallMs') / 1000,
        cells: Object.keys(st.archive).length, newCells: Object.values(st.archive).filter((a) => a.firstRound > 0).length,
        rareKeys: Object.keys(st.setKeys).filter((k) => RARE_KEYS.has(k)).length, newRareKeys,
        clusters: Object.keys(st.clusters).length, newClusters: Object.entries(st.clusters).filter(([, c]) => c.firstRound > 0).map(([p]) => p),
    };
    fs.writeFileSync(path.join(DIR, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
    log(JSON.stringify(report));
}

if (mode === 'seed') await seedMode();
else if (mode === 'arm') await armMode();
else {
    console.error('usage: node loop.mjs seed|arm <dir> ...');
    process.exit(2);
}
