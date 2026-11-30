#!/usr/bin/env node

// Checks that undo and redo (js/undo.js, through phase2-adapter.mjs) put a
// game back exactly, driving the adapter with the keys a player types.
//
// For each session and each chosen pair of command boundaries k < m:
//   1. Play the session's first segment once (the reference run) and keep
//      every observation and the state fingerprint
//      (scripts/undo-fingerprint.mjs) at k, m and the end.
//   2. Play it again to m, checking every observation against the reference
//      and the fingerprint at k, which also shows that the first run left
//      nothing behind that changes the second.
//   3. Undo to k with a counted ^Z (`n` first under number_pad, ^Y under
//      number_pad:-1): the observation must be boundary k's, with no PRNG
//      calls or frames, and the state must equal the reference's at k. The
//      fingerprint is taken after the restarted command chain has parked, so
//      it also shows that re-entering rhack(0) changes nothing. Redo to m with
//      `#redo N` and check m the same way; undo to k again.
//   4. Replay the keys after k to the end: every observation, and the state
//      at m and at the end, must equal the reference's. The first replayed key
//      raises the undo conduct (u.uconduct.reserved1), the one difference
//      UNDO.md allows, so the fingerprints compare with it set back, and the
//      replay stops being compared once a screen lists the conduct ("You
//      used undo once." in an end-of-game disclosure).
//   5. Undo once more on that new branch, back to m.
// At every capture it also checks that every reachable object, parked levels
// and the terminal's cells included, still matches its latest record: a
// capture passes over parked levels it has walked once, and over leaves
// whose parent's leaf cache matches (js/undo.js Snapshots).
//
// `--limit L` launches with config.historyLimit L and moves k up to m - L when
// needed (default 250, the largest). Without explicit boundaries it picks
// three pairs per session: the first boundary and the middle one, a pair that
// straddles a level change when there is one, and the last two boundaries.
// Exits non-zero on a mismatch.
//
// Usage:
//   node scripts/undo-exactness.mjs [--limit L] SESSION.json[:k,m[;k,m...]] ...

import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { recordedInputCodes } from '../js/jsmain.js';
import { undoKey } from '../js/undo.js';
import { fingerprint as fingerprintParts } from './undo-fingerprint.mjs';

// The whole-state digest plus one per top-level key of `game`, so that a
// failure can name the keys that differ. `conduct`, when given, stands in for
// the undo conduct while the digest is taken.
//
// An undo writes `game`'s enumerable keys back in their recorded order, which
// leaves its non-enumerable ones (game.extensionRuntime, js/extensions.js)
// in front of them. Nothing in the game reads that order, so the digest is
// taken with each non-enumerable key moved after the others; otherwise a
// travel would differ from a fresh run only in it, reported as
// "(outside game)".
export function fingerprint(conduct = null) {
    for (const key of Reflect.ownKeys(game)) {
        const d = Object.getOwnPropertyDescriptor(game, key);
        if (!d.enumerable && d.configurable) {
            delete game[key];
            Object.defineProperty(game, key, d);
        }
    }
    const c = game.u.uconduct;
    const kept = c.reserved1;
    if (conduct !== null) c.reserved1 = conduct;
    try {
        return fingerprintParts(undefined, { parts: true });
    } finally {
        c.reserved1 = kept;
    }
}
export function differs(a, b) {
    if (!a || !b) return 'missing';
    if (a.whole === b.whole) return null;
    const keys = new Set([...Object.keys(a.byKey), ...Object.keys(b.byKey)]);
    const diff = [...keys].filter((k) => a.byKey[k] !== b.byKey[k]);
    return diff.length ? diff.join(',') : '(outside game)';
}

const levelKey = () => `${game.u?.uz?.dnum}:${game.u?.uz?.dlevel}`;

function sameObs(a, b) {
    return a.phase === b.phase && a.turn === b.turn
        && isDeepStrictEqual(a.screen, b.screen) && isDeepStrictEqual(a.rng, b.rng);
}
// A travel shows the boundary exactly as it was first shown, and reports no
// PRNG calls or frames.
function sameBoundary(a, b) {
    return a.phase === 'command' && a.turn === b.turn
        && isDeepStrictEqual(a.screen, b.screen)
        && a.rng.length === 0 && a.animationFrames.length === 0;
}

const showsConduct = (o) => o.screen.cells.some((r) => / used undo /.test(r.map((c) => c.ch).join('')));

function sessionInput(file) {
    const seg = JSON.parse(readFileSync(file, 'utf8')).segments[0];
    return {
        config: { seed: seg.seed, datetime: seg.datetime, tzOffset: 0, nethackrc: seg.nethackrc },
        keys: recordedInputCodes(seg.moves ?? ''),
    };
}

// The number of objects reachable from `game`, parked levels and the
// terminal's cells included, whose own enumerable slots or array elements
// differ from the current point's record of them, or that have none. Right
// after a capture this is 0 unless a parked level changed after Snapshots
// walked it, or a capture passed over a leaf that had changed.
function recordDrift(snapshots) {
    let drift = 0;
    const seen = new Set();
    const stack = [game];
    const host = new Set(['_preNhgetchHook', '_animationFrameHook', '_undoHook', 'mockStorage']);
    while (stack.length) {
        const obj = stack.pop();
        if (seen.has(obj)) continue;
        seen.add(obj);
        // The display's host fields are covered by the fingerprints instead;
        // its terminal's cells are checked here.
        if (obj === game.nhDisplay) {
            stack.push(obj.terminal.grid);
            continue;
        }
        if (ArrayBuffer.isView(obj)) continue;
        const rec = snapshots.holders.get(obj)?.at(snapshots.current);
        const frozen = Object.isFrozen(obj) && !(obj instanceof Map) && !(obj instanceof Set);
        if (!frozen && !rec) drift++;
        else if (!frozen && rec.keys) {
            const keys = Object.keys(obj);
            if (keys.length !== rec.keys.length
                || keys.some((k, i) => k !== rec.keys[i]
                    || (!host.has(k) && !Object.is(obj[k], rec.vals[i])))) drift++;
        } else if (!frozen && Array.isArray(obj)) {
            if (obj.length !== rec.vals.length
                || obj.some((v, i) => !Object.is(v, rec.vals[i]))) drift++;
        }
        const children = obj instanceof Map ? [...obj].flat()
            : obj instanceof Set ? [...obj]
                : Object.entries(obj).filter(([k]) => obj !== game || !host.has(k)).map(([, v]) => v);
        for (const v of children) if (v !== null && typeof v === 'object') stack.push(v);
    }
    return drift;
}

// Play every key, recording observations, the observation index of each
// command boundary, and fingerprints at the boundaries in `fpAt`.
async function referenceRun({ config, keys }, fpAt = new Set()) {
    const { session, observation } = await createSession(config);
    const obs = [observation];
    const boundaries = [];
    const levels = [];
    // The history point each boundary is: a cancelled '#' prompt makes the
    // boundary after it replace the previous point instead of adding one.
    const points = [];
    const fps = new Map();
    const atBoundary = () => {
        boundaries.push(obs.length - 1);
        levels.push(levelKey());
        points.push(session.history.snapshots.current);
        if (fpAt.has(boundaries.length - 1)) fps.set(boundaries.length - 1, fingerprint());
    };
    if (observation.phase === 'command') atBoundary();
    for (const key of keys) {
        if (obs.at(-1).phase === 'terminal') break;
        obs.push(await session.step(key));
        if (obs.at(-1).phase === 'command') atBoundary();
    }
    if (obs.at(-1).phase !== 'terminal') fps.set('end', fingerprint());
    await session.close();
    return { obs, boundaries, levels, points, fps };
}

// Type the keys that undo `n` moves at a command boundary.
export async function undo(session, n) {
    const digits = n === 1 ? '' : String(n);
    for (const ch of (game.iflags.num_pad && digits ? 'n' : '') + digits)
        await session.step(ch);
    return session.step(undoKey(game.iflags));
}

// Type `#redo N` and Enter; null when the '#' prompt is a menu (extmenu).
export async function redo(session, n) {
    if (game.iflags.extmenu) return null;
    let o;
    for (const ch of `#redo ${n}\n`) o = await session.step(ch);
    return o;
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
    // A travel reaches a point as its last boundary left it, so move each
    // boundary on to the last one of its point.
    const last = (b) => {
        while (b + 1 < n && ref.points[b + 1] === ref.points[b]) b++;
        return b;
    };
    return pairs.map(([k, m]) => [last(k), last(m)]).filter(([k, m]) => k < m);
}

async function checkPair(input, ref, k, m, limit, fail) {
    const { session, observation } = await createSession({ ...input.config, historyLimit: limit });
    const snapshots = session.history.snapshots;
    let drift = 0;
    let why;
    let step = 0;
    let boundary = observation.phase === 'command' ? 0 : -1;
    try {
        if (!sameObs(observation, ref.obs[0])) return fail('startup observation differs');
        while (boundary < m) {
            const o = await session.step(input.keys[step++]);
            if (!sameObs(o, ref.obs[step])) return fail(`second run differs at step ${step}`);
            if (o.phase !== 'command') continue;
            boundary++;
            drift += recordDrift(snapshots);
            if (boundary === k && (why = differs(fingerprint(), ref.fps.get(k))))
                fail(`second run's state at k differs before any undo [${why}]`);
        }
        const moves = ref.points[m] - ref.points[k];
        const t0 = performance.now();
        let o = await undo(session, moves);
        const undoMs = performance.now() - t0;
        if (!sameBoundary(o, ref.obs[ref.boundaries[k]])) fail('undo to k shows another screen');
        if ((why = differs(fingerprint(), ref.fps.get(k)))) fail(`state after undo to k differs [${why}]`);
        o = await redo(session, moves);
        if (o) {
            if (!sameBoundary(o, ref.obs[ref.boundaries[m]])) fail('redo to m shows another screen');
            if ((why = differs(fingerprint(), ref.fps.get(m)))) fail(`state after redo to m differs [${why}]`);
            o = await undo(session, moves);
            if ((why = differs(fingerprint(), ref.fps.get(k)))) fail(`state after the second undo to k differs [${why}]`);
        }
        // Replay from k to the end: a new branch, which discards the redo
        // tail and marks the undo conduct.
        const conduct = game.u.uconduct.reserved1;
        boundary = k;
        step = ref.boundaries[k];
        while (step < input.keys.length && ref.obs[step].phase !== 'terminal') {
            o = await session.step(input.keys[step++]);
            if (!sameObs(o, ref.obs[step])) {
                if (showsConduct(o)) return { undoMs, conductShown: step };
                return fail(`replay differs at step ${step} (after boundary ${boundary})`);
            }
            if (o.phase !== 'command') continue;
            boundary++;
            drift += recordDrift(snapshots);
            if (boundary === m && (why = differs(fingerprint(conduct), ref.fps.get(m))))
                fail(`state at m after the replay differs [${why}]`);
        }
        if (o.phase !== 'terminal' && game.u.uconduct.reserved1 !== conduct + 1)
            fail('the replay did not mark the undo conduct once');
        if (ref.fps.has('end') && (why = differs(fingerprint(conduct), ref.fps.get('end'))))
            fail(`state at the end after the replay differs [${why}]`);
        // Undo on the new branch, back to m.
        const back = snapshots.current - ref.points[m];
        if (o.phase === 'command' && back > 0 && back <= limit) {
            await undo(session, back);
            if ((why = differs(fingerprint(conduct), ref.fps.get(m))))
                fail(`state after undoing the new branch back to m differs [${why}]`);
        }
        if (drift) fail(`${drift} objects differ from their records right after a capture`);
        if (session.segmentError) fail(`engine error: ${session.segmentError.message}`);
        return { undoMs };
    } finally {
        await session.close();
    }
}

async function main() {
    const args = process.argv.slice(2);
    let limit = 250;
    const targets = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--limit') limit = Number(args[++i]);
        else targets.push(args[i]);
    }
    const failures = [];
    let checked = 0;
    for (const target of targets) {
        const [file, spec] = target.split(/:(?=[\d,;]+$)/);
        const input = sessionInput(file);
        const label = file.replace(/^.*\//, '').replace('.session.json', '');
        const scout = await referenceRun(input);
        let pairs = spec ? spec.split(';').map((p) => p.split(',').map(Number)) : choosePairs(scout);
        pairs = pairs.map(([k, m]) => [Math.max(k, m - limit), m]).filter(([k, m]) => k < m);
        const ref = await referenceRun(input, new Set(pairs.flat()));
        if (!isDeepStrictEqual(ref.obs, scout.obs)) failures.push(`${label}: two reference runs differ`);
        for (const [k, m] of pairs) {
            const before = failures.length;
            const result = await checkPair(input, ref, k, m, limit,
                (what) => { failures.push(`${label} k=${k} m=${m}: ${what}`); });
            checked++;
            const level = ref.levels[k] !== ref.levels[m] ? ` level ${ref.levels[k]} -> ${ref.levels[m]}` : '';
            console.log(`${label} k=${k} m=${m} of ${ref.boundaries.length} boundaries${level}: `
                + `${result ? `undo step ${result.undoMs.toFixed(1)} ms` : 'stopped'}`
                + `${result?.conductShown ? `, replay compared to step ${result.conductShown}, where the undo conduct shows` : ''}`
                + `${failures.length > before ? ' FAIL' : ''}`);
        }
    }
    console.log(`${checked} pairs checked; ${failures.length} failures`);
    for (const f of failures) console.log(`FAIL ${f}`);
    process.exit(failures.length ? 1 : 0);
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
