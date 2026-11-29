// rng.js — PRNG wrappers around ISAAC64.
// C ref: rnd.c — independent core and display RNG contexts.

import { isaac64_init, isaac64_next_uint64 } from './isaac64.js';
import { game } from './gstate.js';

let _rngLog = [];
let _rngLogEnabled = false;

// C refs: rnd.c whichrng(), init_isaac64(), set_random(), init_random(), the
// random-number set-up; this function seeds the generator as the patched build
// does.
export function initRng(seed) {
    game.currentSeed = seed;
    // Convert seed to 8 little-endian bytes
    let s = BigInt(seed) & 0xFFFFFFFFFFFFFFFFn;
    const bytes = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
        bytes[i] = Number(s & 0xFFn);
        s >>= 8n;
    }
    // options.c:initoptions_init() seeds both contexts independently. The
    // deterministic recorder supplies the same fixed seed to each call.
    game.coreCtx = isaac64_init(bytes);
    game.displayCtx = isaac64_init(bytes);
    _rngLog = [];
}

export function enableRngLog() { _rngLogEnabled = true; _rngLog = []; }
export function getRngLog() { return _rngLog; }
export function pushRngLogEntry(entry) {
    if (!_rngLogEnabled) return;
    if (dropAfterTermination(entry)) return;
    _rngLog.push(entry);
}

// C ref: rnd.c RND() (60-64): `isaac64_next_uint64(...) % x`, returned as
// int. Every caller below passes a positive x.
function coreDraw(context, x) {
    return Number(isaac64_next_uint64(context) % BigInt(x));
}

function logResult(name, args, result) {
    if (!_rngLogEnabled) return;
    const entry = `${name}(${args})=${result}`;
    checkQueuedOutput('rng', entry);
    if (dropAfterTermination(entry)) return;
    _rngLog.push(entry);
}

// ── Segment termination ──
//
// C's end.c nh_terminate() exits the process, so nothing runs after it. The
// port's nh_terminate() (js/end.js) instead suspends the chain that called it
// on a promise that never settles, and the entry points (NethackGame.start()
// and moveloop_core()) race their bodies against this segment's termination
// notice. The state lives here, not on `game`, because start() replaces
// program_state partway through, unit tests often pass a state other than
// `game`, and the RNG log writers above and nhgetch() (js/input.js) read it
// directly. NethackGame.start() resets it on entry; tests reset it through
// scripts/expect-terminated.mjs.
//
// A promise some caller discarded is not part of the suspended chain and can
// keep running after the segment terminated. The judge scores only the RNG
// log and the input-boundary captures, so those are guarded: an RNG log
// append after termination is dropped, and nhgetch() suspends, and each is
// recorded as a violation that runSegmentStrict() fails on and runSegment()
// reports.
let _termination = newTerminationState();

function newTerminationState() {
    let settle;
    const notice = new Promise((resolve) => { settle = resolve; });
    return {
        terminated: false,
        settled: false,
        notice,
        settle,
        // One resolver per pending race, removed when its body settles, so a
        // long game does not accumulate reactions on the notice.
        waiters: new Set(),
        violations: [],
    };
}

function dropAfterTermination(entry) {
    if (!_termination.terminated) return false;
    recordTerminationViolation('rng', entry);
    return true;
}

// Start a new segment's termination state: not terminated, a fresh pending
// notice, and no violations.
export function resetTermination() {
    _termination = newTerminationState();
}

// nh_terminate() marks the segment before its final capture, so that a stray
// chain that runs while the capture is awaited cannot add to the RNG log
// after the captured slice.
export function markTerminated() {
    _termination.terminated = true;
}

export function isTerminated() {
    return _termination.terminated;
}

// The promise nh_terminate() settles once the segment has terminated.
export function terminationNotice() {
    return _termination.notice;
}

export function settleTerminationNotice() {
    const state = _termination;
    if (state.settled) return;
    state.settled = true;
    state.settle();
    const waiters = [...state.waiters];
    state.waiters.clear();
    for (const wake of waiters) wake();
}

export function recordTerminationViolation(kind, detail) {
    _termination.violations.push({ kind, detail: String(detail) });
}

export function terminationViolations() {
    return _termination.violations.map((violation) => ({ ...violation }));
}

// ── Queued output ──
//
// C prints every line where it is raised, and waits at its --More-- there.
// Synchronous port code cannot wait, so a line it raises (display.c
// show_glyph()'s mention_map notice, hack.c notice_all_mons(), pline.c
// impossible()) joins the notice queue (js/startup_a11y.js
// queueNoticeLine()), which keeps the map and status rows of that moment and
// prints over them at the next drain. That gives C's screens, and C's order,
// only while nothing C does after the line has happened yet: the waiting
// caller nearest the queueing call must drain the queue (a draw's `_async`
// form such as newsym_async(), or tty_message.js printQueued() and
// emitQueuedNotices()) before the game draws a core random
// number or reads a key. Each draw or key read with a line still queued is
// recorded here; runSegment() reports them and runSegmentStrict() fails on
// them, so a replay shows the chain that broke the rule. The judge's
// runSegment() only records them. Only the live game's queue counts: a
// projected state's queue is discarded with the copy.
const queuedOutputKept = 20;
let _queuedOutput = { count: 0, kept: [] };

export function resetQueuedOutput() {
    _queuedOutput = { count: 0, kept: [] };
}

// Called with the event about to happen; records it when a line is queued.
// A core draw while a drain prints is recorded too: the lines being printed
// draw none (vpline()'s vision recalculation and status flush do not), so
// such a draw comes from a chain some caller detached from the one that
// waits at the line's --More--. A key read there is the --More-- itself.
export function checkQueuedOutput(kind, detail) {
    const queued = game._glyphUpdateNotices?.length ?? 0;
    const draining = Boolean(game._emittingGlyphUpdateNotices);
    let what;
    if (draining) {
        if (kind !== 'rng') return;
        what = `${detail} during a drain`;
    } else {
        if (!queued) return;
        what = `${detail} with ${queued} queued`;
    }
    _queuedOutput.count += 1;
    if (_queuedOutput.kept.length < queuedOutputKept)
        _queuedOutput.kept.push({ kind, detail: what });
}

// { count, kept }: how many events found a line queued, and the first few.
export function queuedOutputViolations() {
    return {
        count: _queuedOutput.count,
        kept: _queuedOutput.kept.map((violation) => ({ ...violation })),
    };
}

// A promise that never settles. Each call creates its own, so a suspended
// chain is unreachable once its segment is discarded and can be collected;
// a shared promise would keep every suspended segment's state alive.
export function neverSettles() {
    return new Promise(() => {});
}

// One macrotask. Game code yields only to microtasks in Node, so a body that
// a discarded chain left running has, after this, either finished or
// suspended at nhgetch()'s guard.
export function oneMacrotask() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

// Await whichever settles first: `body` (a promise) or this segment's
// termination notice. Resolves { terminated: false, value } with the body's
// value, rejects with its error, or, when the notice wins, resolves
// { terminated: true } after one macrotask. A body that rejects after the
// notice won is recorded as a violation.
export async function raceTermination(body) {
    const state = _termination;
    const outcome = await new Promise((resolve, reject) => {
        let decided = false;
        const wake = () => {
            if (decided) return;
            decided = true;
            resolve({ terminated: true });
        };
        if (state.settled) wake();
        else state.waiters.add(wake);
        Promise.resolve(body).then((value) => {
            state.waiters.delete(wake);
            if (decided) return;
            decided = true;
            resolve({ terminated: false, value });
        }, (error) => {
            state.waiters.delete(wake);
            if (decided) {
                recordTerminationViolation('rejection',
                    error instanceof Error ? `${error.name}: ${error.message}` : error);
                return;
            }
            decided = true;
            reject(error);
        });
    });
    if (outcome.terminated) await oneMacrotask();
    return outcome;
}

// C ref: rnd.c rn2() (94-107), rnd() (154-166), rnl() (111-121) and d()
// (174-187). f08b2abe is a work-in-progress build (patchlevel.h:35
// NH_STATUS_WIP), so each reports a bad argument with impossible() and
// returns without a draw or a log line: rn2() and rnl() 0, rnd() and d() 1.
// mkroom.c morguemon()'s rn2(level_difficulty()) on a dungeon -1 level is
// one. The callers are synchronous, so the report is queued
// (source_steps.js sync_impossible()) to the state the draw is for.
// source_steps.js installs that function here: importing it would close a
// cycle back to this module, which leaves some modules evaluated before the
// constants they read.
let sync_impossible;
export function setRandomReport(report) {
    sync_impossible = report;
}
function rn2From(context, x, log, state = game) {
    if (x <= 0) {
        sync_impossible(`rn2(${x}) attempted`, state);
        return 0;
    }
    const val = coreDraw(context, x);
    log?.('rn2', x, val);
    return val;
}

function rndFrom(context, x, log, state = game) {
    if (x <= 0) {
        sync_impossible(`rnd(${x}) attempted`, state);
        return 1;
    }
    const val = coreDraw(context, x) + 1;
    log?.('rnd', x, val);
    return val;
}

function rn1From(context, x, y, log, state) {
    return rn2From(context, x, log, state) + y;
}

function rnlFrom(context, state, x, log) {
    if (x <= 0) {
        sync_impossible(`rnl(${x}) attempted`, state);
        return 0;
    }

    // you.h: Luck is the sum of u.uluck and u.moreluck.
    let adjustment = (state.u?.uluck ?? 0) + (state.u?.moreluck ?? 0);
    if (x <= 15) {
        // C rounds Luck/3 away from zero for small ranges.
        adjustment = Math.trunc((Math.abs(adjustment) + 1) / 3)
            * Math.sign(adjustment);
    }

    let result = coreDraw(context, x);
    if (adjustment
        && rn2From(context, 37 + Math.abs(adjustment), log)) {
        result -= adjustment;
        if (result < 0) result = 0;
        else if (result >= x) result = x - 1;
    }
    log?.('rnl', x, result);
    return result;
}

function dFrom(context, n, x, log, state = game) {
    if (x < 0 || n < 0 || (x === 0 && n !== 0)) {
        sync_impossible(`d(${n},${x}) attempted`, state);
        return 1;
    }
    let result = n;
    for (let i = 0; i < n; i++) result += coreDraw(context, x);
    log?.('d', `${n},${x}`, result);
    return result;
}

function rneFrom(context, state, x, log) {
    const ulevel = state.u?.ulevel ?? 1;
    const utmp = ulevel < 15 ? 5 : Math.trunc(ulevel / 3);
    let tmp = 1;
    while (tmp < utmp && !rn2From(context, x, log, state)) tmp++;
    log?.('rne', x, tmp);
    return tmp;
}

function rnzFrom(context, state, i, log) {
    let x = i;
    let tmp = 1000;
    tmp += rn2From(context, 1000, log);
    tmp *= rneFrom(context, state, 4, log);
    if (rn2From(context, 2, log)) {
        x *= tmp;
        x = Math.trunc(x / 1000);
    }
    else { x *= 1000; x = Math.trunc(x / tmp); }
    log?.('rnz', i, x);
    return x;
}

// Build the same rnd.c wrapper family over a caller-owned core context. The
// wrappers below use the global context and add recorder logging.
export function createCoreRandom(context, state = game) {
    return {
        d: (n, x) => dFrom(context, n, x, null, state),
        rn1: (x, y) => rn1From(context, x, y, null, state),
        rn2: (x) => rn2From(context, x, null, state),
        rnd: (x) => rndFrom(context, x, null, state),
        rne: (x) => rneFrom(context, state, x),
        rnl: (x) => rnlFrom(context, state, x),
        rnz: (i) => rnzFrom(context, state, i),
    };
}

export function cloneIsaacContext(context) {
    if (!context
        || !Array.isArray(context.m)
        || !Array.isArray(context.r)) {
        throw new TypeError(
            'cloneIsaacContext() requires an initialized ISAAC context',
        );
    }
    return {
        ...context,
        m: [...context.m],
        r: [...context.r],
    };
}

function liveCtx() {
    return game.coreCtx;
}

function liveState() {
    return game;
}

function liveLog() {
    return logResult;
}

// C ref: rn2(x) — random number 0..x-1
export function rn2(x) {
    return rn2From(liveCtx(), x, liveLog());
}

// C ref: rn2_on_display_rng(x) — a separate stream for cosmetic choices.
// Display calls are absent from the recorder's ordinary core RNG log.
export function rn2_on_display_rng(x, state = game) {
    if (x <= 0) return 0;
    const val = isaac64_next_uint64(state.displayCtx);
    return Number(val % BigInt(x));
}

// C ref: rnd(x) — random number 1..x
export function rnd(x) {
    return rndFrom(liveCtx(), x, liveLog());
}

// C ref: rnd_on_display_rng(x)
export function rnd_on_display_rng(x) {
    return rn2_on_display_rng(x) + 1;
}

// C ref: rn1(x, y) — random number y..y+x-1
export function rn1(x, y) {
    return rn1From(liveCtx(), x, y, liveLog());
}

// C ref: rnl(x) — luck-biased random number in 0..x-1.
export function rnl(x) {
    return rnlFrom(liveCtx(), liveState(), x, liveLog());
}

// C ref: d(n, x) — roll n dice of x sides
export function d(n, x) {
    return dFrom(liveCtx(), n, x, liveLog());
}

// C ref: rne(x) — exponentially distributed
// Internal rn2 calls are logged (matching C's PRNG log format).
export function rne(x) {
    return rneFrom(liveCtx(), liveState(), x, liveLog());
}

// C ref: rnz(i) — fuzzy random around i
// Internal rn2/rne calls are logged (matching C's PRNG log format).
export function rnz(i) {
    return rnzFrom(liveCtx(), liveState(), i, liveLog());
}

export const c_d = d;
export const lua_d = d;

// C ref: rnd.c. C has one core generator, and any function can call any of
// its wrappers, so the port passes this one complete set wherever a function
// takes an injected `random` and the caller has none of its own.
// scripts/random-source.test.mjs rejects any other hand-built set in js/.
export const coreRandom = Object.freeze({ d, rn1, rn2, rnd, rne, rnl, rnz });

// The same live set for a hero other than `game`'s: rnl() reads that hero's
// Luck and rne() and rnz() its level.
export function coreRandomFor(state) {
    if (state === game) return coreRandom;
    return Object.freeze({
        d, rn1, rn2, rnd,
        rne: (x) => rneFrom(liveCtx(), state, x, liveLog()),
        rnl: (x) => rnlFrom(liveCtx(), state, x, liveLog()),
        rnz: (i) => rnzFrom(liveCtx(), state, i, liveLog()),
    });
}
