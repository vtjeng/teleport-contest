#!/usr/bin/env node

// Benchmark for the undo prototype (scripts/game-snapshot.mjs), shaped like
// the Phase II judge's performance workload (phase2/UNDO.md, "The 10
// performance points"): play a session to a mid-game boundary, warm up,
// fill history with ^R moves, then time ^R steps with history on, time
// counted undos to the oldest kept boundary, and measure memory.
//
// One run measures one design in this process:
//   node --expose-gc --max-old-space-size=768 scripts/undo-bench.mjs \
//        --design none|full|versioned|versioned-noskip \
//        [--session FILE] [--boundary 150] [--fill 250] [--samples 200]
// and prints one JSON line. `--all R` runs every design R times each, in
// alternating order, each in a fresh child process, and prints a table.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serialize } from 'node:v8';
import os from 'node:os';

import { Driver, sessionSegment } from './undo-driver.mjs';
import { FullHistory, VersionedHistory } from './game-snapshot.mjs';
import { game } from '../js/gstate.js';

const SCRIPT = fileURLToPath(import.meta.url);
const CTRL_R = 0x12;

function opt(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : fallback;
}

function quantile(sorted, q) {
    if (!sorted.length) return NaN;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summary(values) {
    const s = [...values].sort((a, b) => a - b);
    return { n: s.length, p50: quantile(s, 0.5), p95: quantile(s, 0.95), max: s.at(-1) };
}

// This process's CPU time in ms: on a loaded machine it moves far less
// than wall time, which counts the time other processes hold the core.
function cpuMs() {
    const u = process.cpuUsage();
    return (u.user + u.system) / 1000;
}

function memory() {
    globalThis.gc?.();
    globalThis.gc?.();
    const m = process.memoryUsage();
    return { rss: m.rss, heap: m.heapUsed };
}

async function runOne() {
    const design = opt('design', 'versioned');
    const file = opt('session', 'sessions/seed0360-wizard-world-tour.session.json');
    const boundaryTarget = Number(opt('boundary', 150));
    const fill = Number(opt('fill', 250));
    const samples = Number(opt('samples', 200));
    const warmup = Number(opt('warmup', 20));
    const seg = sessionSegment(JSON.parse(readFileSync(file, 'utf8')));

    const history = design === 'none' ? null
        : design === 'full' ? new FullHistory()
            : new VersionedHistory({ skipParkedLevels: design !== 'versioned-noskip' });
    const limit = fill;
    const captureMs = [];
    const captureCpu = [];
    const ids = [];
    const capture = () => {
        if (!history) return;
        const t = performance.now();
        const c = cpuMs();
        if (history instanceof FullHistory) {
            // FullHistory ids are positions, which dropOldest() shifts.
            history.capture();
            while (history.snaps.length > limit) history.dropOldest();
            ids.length = 0;
            for (let i = 0; i < history.snaps.length; i++) ids.push(i);
        } else {
            ids.push(history.capture());
            history.prune(limit);
            while (ids.length > limit) ids.shift();
        }
        captureMs.push(performance.now() - t);
        captureCpu.push(cpuMs() - c);
    };

    const d = new Driver(seg);
    let o = await d.start();
    let step = 0;
    let boundaries = o.phase === 'command' ? 1 : 0;
    // Play the session to the target boundary with history off: the judge
    // starts timing after startup too.
    while (boundaries <= boundaryTarget && step < seg.keys.length) {
        o = await d.step(seg.keys[step++]);
        if (o.phase === 'command') boundaries++;
    }
    if (o.phase !== 'command') throw new Error(`no command boundary at ${boundaryTarget}`);

    // Graph size at the start position.
    let objects = 0;
    if (history instanceof VersionedHistory) {
        // counted by the first capture below
    }

    // Warmup ^R moves, with history, as the judge's warmup.
    capture();
    if (history instanceof VersionedHistory) objects = history.lastWalked;
    for (let i = 0; i < warmup; i++) { await d.step(CTRL_R); capture(); }
    captureMs.length = 0;
    captureCpu.length = 0;

    // Fill: history grows from here; the judge measures RSS growth from
    // before these moves.
    const before = memory();
    const fillStepMs = [];
    for (let i = 0; i < fill; i++) {
        const t = performance.now();
        await d.step(CTRL_R);
        capture();
        fillStepMs.push(performance.now() - t);
    }
    const afterFill = memory();
    const fillCaptureMs = captureMs.splice(0);
    const fillCaptureCpu = captureCpu.splice(0);

    // Timed ^R steps with history on.
    const stepMs = [];
    const stepCpu = [];
    for (let i = 0; i < samples; i++) {
        const t = performance.now();
        const c = cpuMs();
        await d.step(CTRL_R);
        capture();
        stepMs.push(performance.now() - t);
        stepCpu.push(cpuMs() - c);
    }
    const sampleCaptureMs = captureMs.splice(0);
    const sampleCaptureCpu = captureCpu.splice(0);

    // Counted undo to the oldest kept boundary, then redo back to the tip,
    // and the same for 1 and 100 moves.
    const restore = {};
    if (history) {
        for (const n of [1, 100, Math.min(250, ids.length - 1)]) {
            if (n >= ids.length) continue;
            const undo = [];
            const redo = [];
            const undoCpu = [];
            for (let r = 0; r < 10; r++) {
                const tip = ids.at(-1);
                const target = ids.at(-1 - n);
                let t = performance.now();
                const c = cpuMs();
                history.restore(target);
                undo.push(performance.now() - t);
                undoCpu.push(cpuMs() - c);
                t = performance.now();
                history.restore(tip);
                redo.push(performance.now() - t);
            }
            restore[n] = { undo: summary(undo), undoCpu: summary(undoCpu), redo: summary(redo) };
        }
    }

    // Ordinary moves: continue the session's own keys with history on.
    const ordinaryMs = [];
    const levelChangeMs = [];
    let levelBefore = `${game.u.uz.dnum}:${game.u.uz.dlevel}`;
    for (let i = 0; i < 150 && step < seg.keys.length; i++) {
        const t = performance.now();
        o = await d.step(seg.keys[step++]);
        if (o.phase === 'terminal') break;
        if (o.phase === 'command') {
            if (history instanceof VersionedHistory) history.truncate();
            capture();
            const ms = performance.now() - t;
            const level = `${game.u.uz.dnum}:${game.u.uz.dlevel}`;
            (level !== levelBefore ? levelChangeMs : ordinaryMs).push(ms);
            levelBefore = level;
        }
    }
    const end = memory();

    // A raw structured clone of the same graph, for scale. It cannot be a
    // design: it drops prototypes, accessors and functions, and makes a new
    // graph. The hooks and the storage handle are taken off for the call.
    let structuredCloneMs = null;
    if (opt('clone', '1') === '1') {
        const saved = {};
        for (const k of ['_preNhgetchHook', '_animationFrameHook', 'mockStorage', 'nhDisplay']) {
            saved[k] = game[k];
            delete game[k];
        }
        const times = [];
        try {
            for (let r = 0; r < 5; r++) {
                const t = performance.now();
                serialize(game);
                times.push(performance.now() - t);
            }
            structuredCloneMs = summary(times);
        } catch (error) {
            structuredCloneMs = String(error.message);
        }
        Object.assign(game, saved);
    }

    const result = {
        design, session: file, boundary: boundaryTarget, turn: game.moves, objects,
        fill, samples,
        fillStep: summary(fillStepMs), fillCapture: summary(fillCaptureMs),
        fillCaptureCpu: summary(fillCaptureCpu),
        step: summary(stepMs), stepCpu: summary(stepCpu),
        capture: summary(sampleCaptureMs), captureCpu: summary(sampleCaptureCpu),
        ordinary: summary(ordinaryMs), levelChange: summary(levelChangeMs),
        restore,
        memory: {
            beforeFill: before, afterFill, end,
            heapGrowthPerMove: (afterFill.heap - before.heap) / fill,
            rssGrowth: afterFill.rss - before.rss,
            peakRss: process.resourceUsage().maxRSS * 1024,
        },
        history: history instanceof VersionedHistory ? history.stats() : null,
        structuredCloneMs,
        cpuUserMs: process.cpuUsage().user / 1000,
    };
    console.log(JSON.stringify(result));
    process.exit(0);
}

function runAll(repeats) {
    const designs = (opt('designs', 'none,full,versioned,versioned-noskip')).split(',');
    const extra = process.argv.slice(2).filter((a, i, all) => !['--all', '--designs'].includes(a)
        && !['--all', '--designs'].includes(all[i - 1]));
    const results = [];
    for (let r = 0; r < repeats; r++) {
        const order = r % 2 ? [...designs].reverse() : designs;
        for (const design of order) {
            const load = os.loadavg()[0];
            const child = spawnSync(process.execPath, [
                '--expose-gc', '--max-old-space-size=768', SCRIPT, '--design', design, ...extra,
            ], { encoding: 'utf8', maxBuffer: 1 << 26 });
            if (child.status !== 0) {
                // A design that runs out of the judge's 768 MiB heap is a
                // result, not a harness error.
                const reason = /heap out of memory/.test(child.stderr) ? 'heap out of memory'
                    : child.stderr.trim().split('\n').slice(-3).join(' | ');
                results.push({ design, failed: reason, load });
                console.error(`run ${r + 1} ${design}: FAILED ${reason}`);
                continue;
            }
            const result = JSON.parse(child.stdout.trim().split('\n').at(-1));
            result.load = load;
            results.push(result);
            console.error(`run ${r + 1} ${design}: step p95 ${result.step.p95.toFixed(3)} ms, load ${load.toFixed(1)}`);
        }
    }
    console.log(JSON.stringify(results));
}

const all = opt('all', null);
if (all) runAll(Number(all));
else await runOne();
