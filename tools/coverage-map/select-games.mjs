// Choose the games of a coverage pass to keep: those that add the most
// gameplay lines to a reference map, and a few of every generator entry.
//
//   node tools/coverage-map/select-games.mjs --games <games.jsonl>... --gains <gains.jsonl>...
//       --targets <targets.json> [--max-game-steps 3000] [--max-game-bytes 12000000]
//       [--min-gain 20] [--max-games 300] [--max-steps <n>] [--per-step [--overhead 200]]
//       [--draw 2] [--seed 2026112950] [--every-family] > selection.json
//
// <games.jsonl> are the specifications the pass recorded (tools/synthetic
// corpus-games.mjs: each game has `entry`), and <gains.jsonl> the rows
// game-gains.mjs measure wrote for them. A game is eligible when it was
// recorded and measured, and its recording is at most --max-game-steps
// steps and --max-game-bytes bytes.
//
// 1. Coverage. Greedy set cover over the target lines: repeatedly take the
//    eligible game that runs the most target lines no game taken so far
//    runs (ties: fewer steps, then the id), until the best adds fewer than
//    --min-gain lines or --max-games games are taken. A game that would take
//    the steps taken past --max-steps is passed over. --per-step ranks by
//    new lines per recorded step, plus --overhead steps per game, instead.
//    The draw does not count toward --max-steps.
// 2. Draw. From every entry, take --draw more of its eligible games at
//    random (seeded with --seed), so that no generator drops out of the
//    corpus however little it adds.
// 3. Families. With --every-family, from every game family (a game's
//    `family`) that has eligible games but none taken so far, take the one
//    with the fewest steps (ties: the id), so that no family drops out
//    either.
//
// Prints {rule, counts, games: [{id, entry, family, reason, gain, steps,
// bytes, movesSha1}]}, the games in the order taken.
import fs from 'node:fs';
import { makeRng } from '../synthetic/lib.mjs';

function option(args, name, fallback) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
}
function options(args, name) {
    const out = [];
    for (let i = args.indexOf(name) + 1; i > 0 && i < args.length && !args[i].startsWith('--'); i++) out.push(args[i]);
    return out;
}
const readRows = (file) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));

const args = process.argv.slice(2);
const P = {
    maxGameSteps: Number(option(args, '--max-game-steps', 3000)),
    maxGameBytes: Number(option(args, '--max-game-bytes', 12e6)),
    minGain: Number(option(args, '--min-gain', 20)),
    maxGames: Number(option(args, '--max-games', 300)),
    draw: Number(option(args, '--draw', 2)),
    seed: Number(option(args, '--seed', 2026112950)),
    perStep: args.includes('--per-step'),
    overhead: Number(option(args, '--overhead', 200)),
    maxSteps: Number(option(args, '--max-steps', Infinity)),
    everyFamily: args.includes('--every-family'),
};
const gamesFiles = options(args, '--games');
const gainsFiles = options(args, '--gains');
const targetsFile = option(args, '--targets');
if (!gamesFiles.length || !gainsFiles.length || !targetsFile) {
    console.error('usage: select-games.mjs --games <games.jsonl>... --gains <gains.jsonl>... --targets <targets.json> [options]');
    process.exit(2);
}
const targets = JSON.parse(fs.readFileSync(targetsFile, 'utf8')).lines.length;
const spec = new Map();
for (const f of gamesFiles) for (const g of readRows(f)) spec.set(g.id, g);
// The last row of each id (a resumed run can repeat one).
const gains = new Map();
for (const f of gainsFiles) for (const r of readRows(f)) gains.set(r.id, r);

const counts = { games: spec.size, measured: 0, unrecorded: 0, tooLong: 0, eligible: 0 };
const eligible = [];
for (const [id, g] of spec) {
    const r = gains.get(id);
    if (!r || !r.gains) { counts.unrecorded++; continue; }
    // Gains index the targets.json the measure step used. An index past the
    // end means --targets is another list: every such line would count as
    // a gain forever (the 11-29 selection read 56,903-line gains against
    // the 36,266-line list).
    for (const t of r.gains) {
        if (t >= targets) throw new Error(`${id}: gain index ${t} is past --targets' ${targets} lines; pass the targets.json the gains were measured against`);
    }
    counts.measured++;
    if (r.steps > P.maxGameSteps || r.bytes > P.maxGameBytes) { counts.tooLong++; continue; }
    eligible.push({ id, entry: g.entry, family: g.family ?? null, steps: r.steps, bytes: r.bytes,
        movesSha1: r.movesSha1, lines: new Uint32Array(r.gains) });
}
counts.eligible = eligible.length;

// Lazy greedy: a game's gain can only fall as others are taken, so a stale
// gain is an upper bound and the heap order stays valid once refreshed.
const covered = new Uint8Array(targets);
const gainOf = (g) => { let n = 0; for (const t of g.lines) n += covered[t] ? 0 : 1; return n; };
// --per-step ranks by lines added per recorded step (plus a fixed
// per-game overhead of --overhead steps), favoring games that replay fast.
const score = (x) => (P.perStep ? x.gain / (x.g.steps + P.overhead) : x.gain);
const better = (a, b) => score(a) !== score(b) ? score(a) > score(b) : a.g.steps !== b.g.steps ? a.g.steps < b.g.steps : a.g.id < b.g.id;
const heap = eligible.map((g) => ({ g, gain: g.lines.length })).sort((a, b) => (better(a, b) ? -1 : 1));
const taken = [];
const takenIds = new Set();
let stepsTaken = 0;
while (heap.length && taken.length < P.maxGames) {
    const top = heap[0];
    const fresh = gainOf(top.g);
    if (fresh !== top.gain) {
        top.gain = fresh;
        heap.shift();
        let lo = 0; let hi = heap.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (better(heap[mid], top)) lo = mid + 1; else hi = mid; }
        heap.splice(lo, 0, top);
        continue;
    }
    if (fresh < P.minGain) break;
    heap.shift();
    if (stepsTaken + top.g.steps > P.maxSteps) continue;
    stepsTaken += top.g.steps;
    for (const t of top.g.lines) covered[t] = 1;
    taken.push({ ...top.g, reason: 'coverage', gain: fresh });
    takenIds.add(top.g.id);
}
const coverageGain = taken.reduce((n, g) => n + g.gain, 0);

// The draw, in a fixed order: entries by name, each entry's games by id.
const rng = makeRng(P.seed >>> 0);
const byEntry = new Map();
for (const g of eligible) if (!takenIds.has(g.id)) (byEntry.get(g.entry) ?? byEntry.set(g.entry, []).get(g.entry)).push(g);
const entries = [...new Set([...spec.values()].map((g) => g.entry))].sort();
const drawn = {};
for (const entry of entries) {
    const pool = (byEntry.get(entry) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1));
    drawn[entry] = 0;
    for (let k = 0; k < P.draw && pool.length; k++) {
        const g = pool.splice(rng.int(pool.length), 1)[0];
        taken.push({ ...g, reason: 'draw', gain: gainOf(g) });
        for (const t of g.lines) covered[t] = 1;
        drawn[entry]++;
    }
}
// The families, in a fixed order: by name, each family's games by steps,
// then id.
let familyGames = 0;
if (P.everyFamily) {
    const takenFamilies = new Set(taken.map((g) => g.family));
    const byFamily = new Map();
    for (const g of eligible) {
        if (takenFamilies.has(g.family)) continue;
        (byFamily.get(g.family) ?? byFamily.set(g.family, []).get(g.family)).push(g);
    }
    for (const family of [...byFamily.keys()].sort()) {
        const g = byFamily.get(family).sort((a, b) => a.steps - b.steps || (a.id < b.id ? -1 : 1))[0];
        taken.push({ ...g, reason: 'family', gain: gainOf(g) });
        for (const t of g.lines) covered[t] = 1;
        familyGames++;
    }
}
const coveredTotal = covered.reduce((n, c) => n + c, 0);
const out = {
    rule: P,
    counts: { ...counts, targets, coverageGames: taken.filter((g) => g.reason === 'coverage').length, coverageGain,
        drawGames: taken.filter((g) => g.reason === 'draw').length, familyGames, linesAdded: coveredTotal,
        steps: taken.reduce((n, g) => n + g.steps, 0), bytes: taken.reduce((n, g) => n + g.bytes, 0), drawn },
    games: taken.map(({ lines, ...g }) => g),
};
process.stdout.write(`${JSON.stringify(out, null, 1)}\n`);
