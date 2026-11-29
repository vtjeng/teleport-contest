#!/usr/bin/env node

// Benchmark for undo (js/undo.js), shaped like the Phase II judge's
// performance workload (phase2/UNDO.md, "The 10 performance points") and
// driving phase2-adapter.mjs the way the judge does, through session.step():
//
//   1. play a session's first segment to a command boundary (untimed);
//   2. warm up with ^R moves, then measure resident memory;
//   3. fill history with --fill ^R moves, the moves the judge plays before
//      timing;
//   4. time --samples ^R steps with history on ("capture");
//   5. time counted undos back over --undo moves: the digits, then the timed
//      ^Z step ("restore"), then `#redo N` and Enter, whose Enter step is
//      timed too; --repeats times;
//   6. report peak RSS and RSS growth from before the fill.
//
// `--history off` replaces the session's UndoHistory.reached() with a no-op,
// so that the same steps run with no capture: the cost of a bare step.
//
// One run prints one JSON line:
//   node --expose-gc scripts/undo-bench.mjs [--history on|off]
//        [--session FILE] [--boundary 150] [--fill 250] [--samples 200]
//        [--undo 100] [--repeats 20] [--limit 250]
// `--pair DIR_A,DIR_B --runs N` runs this script from two checkouts (each a
// directory holding js/, phase2-adapter.mjs and scripts/undo-bench.mjs) N
// times each, alternating A and B, each in a fresh process, and prints every
// run's JSON line with the label of its directory.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSession } from '../phase2-adapter.mjs';
import { recordedInputCodes } from '../js/jsmain.js';

const SCRIPT = fileURLToPath(import.meta.url);
const CTRL_R = 0x12;
const CTRL_Z = 0x1a;

function opt(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : fallback;
}

function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    return sorted[lo] + (sorted[Math.ceil(pos)] - sorted[lo]) * (pos - lo);
}
function summary(values) {
    const s = [...values].sort((a, b) => a - b);
    return { n: s.length, p50: quantile(s, 0.5), p95: quantile(s, 0.95), max: s.at(-1) };
}

function rss() {
    globalThis.gc?.();
    globalThis.gc?.();
    return process.memoryUsage().rss;
}

async function timed(session, key) {
    const t = performance.now();
    const o = await session.step(key);
    return [performance.now() - t, o];
}

async function runOne() {
    const file = resolve(opt('session', 'sessions/seed0360-wizard-world-tour.session.json'));
    const boundary = Number(opt('boundary', 150));
    const fill = Number(opt('fill', 250));
    const samples = Number(opt('samples', 200));
    const undoMoves = Number(opt('undo', 100));
    const repeats = Number(opt('repeats', 20));
    const limit = Number(opt('limit', 250));
    const history = opt('history', 'on');
    const seg = JSON.parse(readFileSync(file, 'utf8')).segments[0];
    const keys = recordedInputCodes(seg.moves ?? '');
    const { session, observation } = await createSession({
        seed: seg.seed, datetime: seg.datetime, tzOffset: 0, nethackrc: seg.nethackrc,
        historyLimit: limit,
    });
    if (history === 'off') session.history.reached = () => {};
    let o = observation;
    let seen = o.phase === 'command' ? 1 : 0;
    let step = 0;
    while (seen <= boundary && step < keys.length) {
        o = await session.step(keys[step++]);
        if (o.phase === 'command') seen++;
    }
    if (o.phase !== 'command') throw new Error(`no command boundary ${boundary}`);
    for (let i = 0; i < 20; i++) await session.step(CTRL_R);
    const before = rss();
    for (let i = 0; i < fill; i++) await session.step(CTRL_R);
    const afterFill = rss();
    const capture = [];
    for (let i = 0; i < samples; i++) capture.push((await timed(session, CTRL_R))[0]);
    const undo = [];
    const redo = [];
    let checks = 0;
    if (history === 'on') {
        for (let r = 0; r < repeats; r++) {
            for (const ch of String(undoMoves)) await session.step(ch);
            const [ms, back] = await timed(session, CTRL_Z);
            undo.push(ms);
            for (const ch of `#redo ${undoMoves}`) await session.step(ch);
            const [redoMs, ahead] = await timed(session, '\n');
            redo.push(redoMs);
            // Both land on ^R boundaries, whose screens are alike; the
            // observations must report no PRNG calls.
            if (back.phase === 'command' && !back.rng.length && ahead.phase === 'command'
                && !ahead.rng.length) checks++;
        }
    }
    const result = {
        history, session: file, boundary, fill, samples, undoMoves, repeats, limit,
        capture: summary(capture),
        undo: undo.length ? summary(undo) : null,
        redo: redo.length ? summary(redo) : null,
        checks: `${checks}/${undo.length}`,
        rssBeforeFill: before,
        rssGrowth: afterFill - before,
        peakRss: process.resourceUsage().maxRSS * 1024,
        error: session.segmentError?.message ?? session.history.error?.message ?? null,
    };
    console.log(JSON.stringify(result));
    process.exit(0);
}

function runPair() {
    const dirs = opt('pair').split(',').map((d) => resolve(d));
    const runs = Number(opt('runs', 4));
    const passOn = ['--session', resolve(opt('session', 'sessions/seed0360-wizard-world-tour.session.json'))];
    for (const name of ['history', 'boundary', 'fill', 'samples', 'undo', 'repeats', 'limit']) {
        const v = opt(name, null);
        if (v !== null) passOn.push(`--${name}`, name === 'session' ? resolve(v) : v);
    }
    for (let r = 0; r < runs; r++) {
        for (const dir of r % 2 ? [...dirs].reverse() : dirs) {
            const load = os.loadavg()[0];
            const child = spawnSync(process.execPath,
                ['--expose-gc', join(dir, 'scripts', 'undo-bench.mjs'), ...passOn],
                { encoding: 'utf8', maxBuffer: 1 << 26, cwd: dir });
            const line = child.stdout.trim().split('\n').at(-1);
            if (child.status !== 0) {
                console.log(JSON.stringify({ dir, run: r, load, failed: child.stderr.trim().split('\n').slice(-3) }));
                continue;
            }
            console.log(JSON.stringify({ dir, run: r, load, ...JSON.parse(line) }));
        }
    }
}

if (opt('pair', null)) runPair();
else await runOne();
