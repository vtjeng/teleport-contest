#!/usr/bin/env node

// Checks that scripts/game-snapshot.mjs restores a game exactly.
//
// For each session and each chosen pair of command boundaries k < m:
//   1. Play the session once without history (the reference run) and keep
//      every observation (screen, cursor, phase, RNG calls) and the state
//      fingerprint (scripts/undo-fingerprint.mjs) at k, m and the end.
//   2. Play it again, capturing at every boundary, to m. Check the
//      fingerprint at k and the observations up to m against the reference,
//      which also shows that the first run left nothing behind that changes
//      the second.
//   3. Undo to k: the fingerprint must equal the reference's at k. Redo to
//      m: it must equal the one at m. Undo to k again.
//   4. Replay the keys after k to the end of the session. Every observation
//      and the fingerprints at m and the end must equal the reference's.
//   5. Undo once more, from the end of that new branch back to m.
// `--limit L` prunes history to L captures after each one, as
// config.historyLimit does, and moves k up to m - L + 1 when needed.
// With the versioned design it also checks, at every capture, that no
// object under a parked level changed since it was recorded.
//
// Usage:
//   node scripts/undo-exactness.mjs [--design versioned|full] [--limit L]
//        SESSION.json[:k,m[;k,m...]] ...
// Without explicit boundaries it picks three pairs per session: the first
// boundary and the middle one, a pair that straddles a level change when
// there is one, and the last two boundaries. Exits non-zero on a mismatch.

import { readFileSync } from 'node:fs';

import { Driver, sessionSegment } from './undo-driver.mjs';
import { FullHistory, VersionedHistory, parkedLevelDrift } from './game-snapshot.mjs';
import { fingerprint as fingerprintParts } from './undo-fingerprint.mjs';

// The whole-state digest plus one per top-level key of `game`, so that a
// failure can name the keys that differ.
const fingerprint = () => fingerprintParts(undefined, { parts: true });
function differs(a, b) {
    if (!a || !b) return 'missing';
    if (a.whole === b.whole) return null;
    const keys = new Set([...Object.keys(a.byKey), ...Object.keys(b.byKey)]);
    const diff = [...keys].filter((k) => a.byKey[k] !== b.byKey[k]);
    return diff.length ? diff.join(',') : '(outside game)';
}
import { game } from '../js/gstate.js';

function levelKey() {
    const uz = game.u?.uz;
    return uz ? `${uz.dnum}:${uz.dlevel}` : '';
}

function sameObs(a, b) {
    return a.phase === b.phase && a.screen === b.screen
        && JSON.stringify(a.cursor) === JSON.stringify(b.cursor)
        && JSON.stringify(a.rng) === JSON.stringify(b.rng);
}

// Play every key, recording observations, the step index of each command
// boundary, and the level at each.
async function referenceRun(seg, fpAt = new Set()) {
    const d = new Driver(seg);
    const obs = [await d.start()];
    const boundaries = []; // step index (into obs) of each boundary
    const levels = [];
    const fps = new Map();
    if (obs[0].phase === 'command') { boundaries.push(0); levels.push(levelKey()); }
    if (fpAt.has(0) && obs[0].phase === 'command') fps.set(0, fingerprint());
    for (let i = 0; i < seg.keys.length; i++) {
        if (obs.at(-1).phase === 'terminal') break;
        const o = await d.step(seg.keys[i]);
        obs.push(o);
        if (o.phase === 'command') {
            boundaries.push(obs.length - 1);
            levels.push(levelKey());
            if (fpAt.has(boundaries.length - 1)) fps.set(boundaries.length - 1, fingerprint());
        }
    }
    if (obs.at(-1).phase !== 'terminal') fps.set('end', fingerprint());
    return { obs, boundaries, levels, fps };
}

// True when the span k..m returns to a level left earlier, so that a
// restore crosses js/restore.js getlev() taking a parked level back.
function revisits(levels, k, m) {
    const left = new Set();
    for (let b = 1; b <= m; b++) {
        if (levels[b] !== levels[b - 1]) {
            if (b > k && left.has(levels[b])) return true;
            left.add(levels[b - 1]);
        }
    }
    return false;
}

function choosePairs(ref) {
    const n = ref.boundaries.length;
    const pairs = [];
    if (n >= 3) pairs.push([0, Math.floor(n / 2)]);
    for (let b = 1; b < n; b++) {
        if (ref.levels[b] !== ref.levels[b - 1]) {
            pairs.push([Math.max(0, b - 3), Math.min(n - 1, b + 3)]);
            break;
        }
    }
    if (n >= 2) pairs.push([n - 2, n - 1]);
    return pairs;
}

async function checkPair(seg, ref, k, m, design, failures, label, limit) {
    const fail = (what) => { failures.push(`${label} k=${k} m=${m}: ${what}`); };
    const d = new Driver(seg);
    const history = design === 'full' ? new FullHistory() : new VersionedHistory();
    const capIds = []; // boundary number -> capture id
    let o = await d.start();
    let step = 0;
    let boundary = -1;
    let drift = 0;
    let why;
    const driftKinds = new Map();
    const onBoundary = () => {
        boundary++;
        if (design === 'versioned') history.truncate();
        else history.truncate(capIds[boundary - 1] ?? -1);
        capIds[boundary] = history.capture();
        // History overflow: keep only the last `limit` captures.
        if (limit && design === 'versioned') history.prune(limit);
        if (design === 'versioned') {
            for (const { why: w } of parkedLevelDrift(history)) {
                drift++;
                driftKinds.set(w, (driftKinds.get(w) ?? 0) + 1);
            }
        }
    };
    if (o.phase === 'command') onBoundary();
    if (!sameObs(o, ref.obs[0])) fail('startup observation differs');
    // Play to boundary m.
    while (boundary < m) {
        o = await d.step(seg.keys[step++]);
        if (!sameObs(o, ref.obs[step])) { fail(`second run differs from the reference at step ${step} before any restore`); return; }
        if (o.phase === 'command') {
            onBoundary();
            if (boundary === k && ref.fps.has(k) && (why = differs(fingerprint(), ref.fps.get(k))))
                fail(`second run state at k differs from the reference before any restore [${why}]`);
        }
    }
    if (ref.fps.has(m) && (why = differs(fingerprint(), ref.fps.get(m)))) fail('state at m differs before restore' + ` [${why}]`);
    // Undo to k, redo to m, undo to k again.
    const t0 = performance.now();
    history.restore(capIds[k]);
    const undoMs = performance.now() - t0;
    d.boundaryDispatch = game._commandDispatchCount ?? 0;
    if ((why = differs(fingerprint(), ref.fps.get(k)))) fail('state after undo to k differs from the reference at k' + ` [${why}]`);
    history.restore(capIds[m]);
    if ((why = differs(fingerprint(), ref.fps.get(m)))) fail('state after redo to m differs from the reference at m' + ` [${why}]`);
    history.restore(capIds[k]);
    if ((why = differs(fingerprint(), ref.fps.get(k)))) fail('state after the second undo to k differs' + ` [${why}]`);
    d.boundaryDispatch = game._commandDispatchCount ?? 0;
    d.observe(); // drop the RNG calls of the undone moves from the next slice
    // Replay from k to the end, capturing again (the redo tail is dropped).
    boundary = k;
    step = ref.boundaries[k];
    let replayed = 0;
    while (step < seg.keys.length && ref.obs[step].phase !== 'terminal') {
        o = await d.step(seg.keys[step++]);
        replayed++;
        if (!sameObs(o, ref.obs[step])) {
            fail(`replay differs at step ${step} (boundary ${boundary}): ${o.phase} vs ${ref.obs[step].phase}`);
            return;
        }
        if (o.phase === 'command') {
            onBoundary();
            if (boundary === m && (why = differs(fingerprint(), ref.fps.get(m)))) fail('state at m after replay differs' + ` [${why}]`);
        }
    }
    if (ref.fps.has('end') && (why = differs(fingerprint(), ref.fps.get('end')))) fail('state at the end after replay differs' + ` [${why}]`);
    // Undo again on the new branch: back to m, whose capture was retaken
    // during the replay after the old ones were dropped.
    if (o.phase === 'command' && boundary > m && (!limit || boundary - m < limit)) {
        history.restore(capIds[m]);
        if ((why = differs(fingerprint(), ref.fps.get(m)))) fail('state after undoing the new branch back to m differs' + ` [${why}]`);
    }
    if (drift) fail(`${drift} objects not matched by their latest record right after a capture: ${JSON.stringify([...driftKinds])}`);
    return { undoMs, replayed, steps: ref.obs.length - 1 };
}

async function main() {
    const args = process.argv.slice(2);
    let design = 'versioned';
    let limit = 0;
    const targets = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--design') design = args[++i];
        else if (args[i] === '--limit') limit = Number(args[++i]);
        else targets.push(args[i]);
    }
    const failures = [];
    let checked = 0;
    for (const target of targets) {
        const [file, spec] = target.split(/:(?=[\d,;]+$)/);
        const seg = sessionSegment(JSON.parse(readFileSync(file, 'utf8')));
        const label = file.replace(/^.*\//, '').replace('.session.json', '');
        // A first pass finds the boundaries; the second fingerprints them.
        const scout = await referenceRun(seg);
        let pairs = spec
            ? spec.split(';').map((p) => p.split(',').map(Number))
            : choosePairs(scout);
        // With a history limit, k must still be kept at m: move it up to the
        // oldest kept capture.
        if (limit) pairs = pairs.map(([k, m]) => [Math.max(k, m - limit + 1), m]);
        const fpAt = new Set(pairs.flat());
        const ref = await referenceRun(seg, fpAt);
        if (JSON.stringify(ref.obs) !== JSON.stringify(scout.obs))
            failures.push(`${label}: two reference runs differ`);
        for (const [k, m] of pairs) {
            const result = await checkPair(seg, ref, k, m, design, failures, label, limit);
            checked++;
            const levelNote = (ref.levels[k] !== ref.levels[m] ? ` level ${ref.levels[k]} -> ${ref.levels[m]}` : '')
                + (revisits(ref.levels, k, m) ? ' (returns to a parked level)' : '');
            console.log(`${label} k=${k} m=${m} of ${ref.boundaries.length} boundaries${levelNote}: ${result ? `undo ${result.undoMs.toFixed(2)} ms, replayed ${result.replayed} keys` : 'stopped'}`);
        }
    }
    console.log(`${checked} pairs checked with design ${design}; ${failures.length} failures`);
    for (const f of failures) console.log(`FAIL ${f}`);
    process.exit(failures.length ? 1 : 0);
}

await main();
