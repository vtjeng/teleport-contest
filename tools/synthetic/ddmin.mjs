// The pure parts of reduce.mjs: delta debugging over a game's keys
// (Zeller and Hildebrandt, "Simplifying and Isolating Failure-Inducing
// Input", IEEE TSE 28(2), 2002, the ddmin algorithm), and the conversions
// between a recording, its key units and the recipe a probe records.
//
// A game is a list of segments, each with fixed launch fields (seed,
// datetime, nethackrc, tzOffset, configfile_path) and its keys (moves).
// reduce.mjs deletes keys only; the launch fields never change. The units
// ddmin deletes are the tokens lib.mjs tokenize() gives, so that an
// extended command, a count with its command or a text answer goes whole.
import path from 'node:path';
import { tokenize } from './lib.mjs';

// Split list into n contiguous parts whose sizes differ by at most one
// (ddmin's Δ1..Δn). Requires 1 <= n <= list.length.
export function partition(list, n) {
    const parts = [];
    for (let i = 0; i < n; i++) {
        parts.push(list.slice(Math.floor((i * list.length) / n), Math.floor(((i + 1) * list.length) / n)));
    }
    return parts;
}

// The candidates one ddmin round tests, in the order whose first failing
// member the round takes: the n subsets, then the n complements (∇i, the
// list without Δi). With n = 2 each complement equals the other subset, so
// only the subsets are tested.
export function roundCandidates(list, n) {
    const subsets = partition(list, n);
    const complements = n === 2 ? [] : subsets.map((_, i) => subsets.filter((__, j) => j !== i).flat());
    return [...subsets.map((c) => ({ units: c, kind: 'subset' })), ...complements.map((c) => ({ units: c, kind: 'complement' }))];
}

// ddmin(units, test) returns a smaller list on which the test still fails.
//
// test(candidates) takes an array of unit lists and resolves to one outcome
// per list, { fails, units }: fails says whether the candidate still shows
// the failure, and units, when given, replaces the candidate (reduce.mjs
// cuts each failing probe at its own first mismatch, which keeps it
// failing). Each round's candidates go to test() in waves of at most `wave`,
// so that a wave runs in parallel, and the round stops at the first wave
// with a failing candidate. Outcomes are cached by keyOf(units), so a
// candidate is never tested twice.
//
// Before the first round, the empty list is tried: a failure at a game's
// first screen needs no keys at all.
//
// The result is 1-minimal (removing any one unit makes the failure go away,
// Zeller's Definition 8) when `minimal` is true; it is false when
// maxProbes stopped the search first.
export async function ddmin(units, test, { wave = 16, maxProbes = Infinity, keyOf = (u) => JSON.stringify(u) } = {}) {
    const cache = new Map();
    const stats = { probes: 0, cacheHits: 0, rounds: 0, waves: 0 };
    let budgetHit = false;
    // Test candidates in order, wave by wave; return the first failing one's
    // outcome and its index, or null.
    async function firstFailing(cands) {
        for (let i = 0; i < cands.length; i += wave) {
            const chunk = cands.slice(i, i + wave);
            const fresh = [];
            for (const c of chunk) {
                const k = keyOf(c);
                if (cache.has(k)) stats.cacheHits++;
                else if (!fresh.some((f) => keyOf(f) === k)) fresh.push(c);
            }
            if (stats.probes + fresh.length > maxProbes) { budgetHit = true; fresh.length = Math.max(0, maxProbes - stats.probes); }
            if (fresh.length) {
                stats.waves++;
                stats.probes += fresh.length;
                const outs = await test(fresh);
                fresh.forEach((c, j) => cache.set(keyOf(c), outs[j]));
            }
            for (let j = 0; j < chunk.length; j++) {
                const out = cache.get(keyOf(chunk[j]));
                // A cached outcome can come from another candidate with the
                // same key (a marker unit changes no recipe), whose units
                // may be longer; take the candidate then, so that every
                // round shrinks the input.
                if (out?.fails) return { index: i + j, units: out.units && out.units.length <= chunk[j].length ? out.units : chunk[j] };
            }
            if (budgetHit) return null;
        }
        return null;
    }
    let c = units;
    if (c.length > 0) {
        const empty = await firstFailing([[]]);
        if (empty) return { units: empty.units, minimal: true, ...stats };
    }
    let n = 2;
    while (c.length >= 2 && !budgetHit) {
        n = Math.min(n, c.length);
        stats.rounds++;
        const cands = roundCandidates(c, n);
        const hit = await firstFailing(cands.map((x) => x.units));
        if (hit) {
            const kind = cands[hit.index].kind;
            c = hit.units;
            n = kind === 'subset' ? 2 : Math.max(n - 1, 2);
            continue;
        }
        if (budgetHit) break;
        if (n >= c.length) break;
        n = Math.min(c.length, 2 * n);
    }
    return { units: c, minimal: !budgetHit, ...stats };
}

// ------------------------------------------------------------ games

// The launch fields and keys of a recording's segments: the recipe that
// records the same game. A bot game's recording holds the keys the bot sent,
// so this freezes it into a scripted game.
export function freezeRecording(rec) {
    return rec.segments.map(({ steps, ...launch }) => ({ ...launch, moves: launch.moves ?? '' }));
}

// The key units of segments: [{ seg, text }], in order. Each segment starts
// with a marker unit of no keys ({ seg, text: '' }), so that deleting units
// can also drop trailing segments: a recipe plays the segments up to the
// last one that keeps a unit (recipeFor()).
export function unitsOf(segments) {
    return segments.flatMap((s, seg) => [{ seg, text: '' }, ...tokenize(s.moves).map((text) => ({ seg, text }))]);
}

// Cut units after a result row's first mismatch: drop the segments after
// first.segment and keep, in that segment, the keys before first.step (step
// k is the screen after the segment's k-th key; step 0 the one before any
// key), splitting a unit that straddles the cut. A row whose game ended
// early also keeps only the keys C read (cKeys) in each segment. A row
// without a located mismatch keeps every unit.
export function cutAtMismatch(units, row) {
    const f = row.first;
    const located = f && Number.isInteger(f.segment);
    const limit = (seg) => {
        let lim = Array.isArray(row.cKeys) && Number.isInteger(row.cKeys[seg]) ? row.cKeys[seg] : Infinity;
        if (located && seg === f.segment && Number.isInteger(f.step)) lim = Math.min(lim, f.step);
        return lim;
    };
    const out = [];
    const used = new Map();
    for (const u of units) {
        if (located && u.seg > f.segment) continue;
        if (u.text === '') { out.push(u); continue; }
        const have = used.get(u.seg) ?? 0;
        const room = limit(u.seg) - have;
        if (room <= 0) continue;
        const text = u.text.length <= room ? u.text : u.text.slice(0, room);
        out.push(text === u.text ? u : { seg: u.seg, text });
        used.set(u.seg, have + text.length);
    }
    return out;
}

// The keys of each segment that units play: segments 0 to the last one
// that keeps a unit (at least segment 0).
export function movesOf(units) {
    const last = units.reduce((m, u) => Math.max(m, u.seg), 0);
    return Array.from({ length: last + 1 }, (_, seg) => units.filter((u) => u.seg === seg).map((u) => u.text).join(''));
}

// The recipe that plays units: the frozen game's segments with the keys of
// movesOf(units). configPath(original) gives the probe's own
// configfile_path for a segment that has one.
export function recipeFor(frozen, units, configPath = (p) => p) {
    const segments = movesOf(units).map((moves, seg) => {
        const out = { ...frozen[seg], moves };
        if (typeof out.configfile_path === 'string') out.configfile_path = configPath(out.configfile_path);
        return out;
    });
    return { version: 5, segments };
}

// A probe's configfile_path: the original's directory under /tmp/nhrc/ with
// its tail replaced by tag, keeping the path's length, since C prints the
// path (the config-file error count, "Overwrite config file") and a longer
// path could wrap a line. Parallel probes of one game would otherwise share
// one HOME, which worker.mjs empties before each recording.
export function probeConfigPath(original, tag) {
    const root = '/tmp/nhrc/';
    const dir = path.dirname(original);
    if (!dir.startsWith(root)) throw new Error(`configfile_path ${original} is not under ${root}`);
    const rest = dir.slice(root.length);
    const tail = rest.length > tag.length ? rest.slice(0, rest.length - tag.length) + tag : tag;
    return `${root}${tail}/${path.basename(original)}`;
}
