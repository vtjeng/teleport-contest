#!/usr/bin/env node
// undo-differential.mjs — check undo and redo against a straight replay.
//
// Usage:
//   node scripts/undo-differential.mjs [--seed=N] [--every=K] [--limit=L]
//       [--import-at=B] [--example] <session-file-or-dir>...
//
//   --seed=N       Seed of the generator that chooses the operations.
//   --every=K      An operation at every 1 to K command boundaries (6).
//   --limit=L      config.historyLimit, in place of the default 100.
//   --import-at=B  Start each segment's compared part from this port's own
//                  Livesnap save of its Bth command boundary, imported with
//                  empty storage, so that undo runs on an imported game.
//   --walk=N       With --example, type N more keys after each segment's own:
//                  a seeded random walk (moves, runs, rests, spaces).
//   --example      Also play the four segments of phase2/example/session.json:
//                  two new games (the second with Quendor) and the imports of
//                  the kit's two reference saves.
//
// phase2/README.md, "Undo and redo": playing A B C D E F, then #undo 5,
// then B C G plays the same game as A B C G, with the same screens, PRNG
// calls and state, except for the undo conduct. This script checks that on
// recorded key streams, through phase2-adapter.mjs alone, the way the judge
// drives it: createSession(), step(), exportLivesnap(), close(), one session
// at a time in one process.
//
// Each segment is played twice. The reference run types the recorded keys
// and keeps every observation and the storage contents after each key. The
// probed run types the same keys, and at chosen command boundaries inserts
// one of:
//
//   replay   N^Z (or #undo N), then the last N moves' keys again;
//   redo     N^Z (or #undo N), then #redo M and #redo for the rest;
//   over     an undo and a redo that ask for more moves than exist.
//
// After an undo or redo the observation must be the reference's at the
// boundary reached (phase, turn, screen) with no PRNG calls and no frames,
// and storage must hold what it held there. Every key typed again must give
// the reference's observation, PRNG calls and frames included. At the end of
// the segment both runs export a Livesnap record when they stand at a command
// boundary, and the two must be equal apart from the undo conduct
// (conduct.reserved1) and the export counters.
//
// scripts/undo-exactness.mjs compares a restored game with the snapshot's
// own records; this compares it with a game that never travelled, so it also
// sees state no snapshot covers.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { recordedInputCodes } from '../js/jsmain.js';
import { undoKey } from '../js/undo.js';
import { kitModule, launchConfig, memoryStorage } from './phase2-replay.mjs';

// A small seeded generator (mulberry32), so a run can be repeated.
function random(seed) {
    let a = seed >>> 0;
    return (n) => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (((t ^ (t >>> 14)) >>> 0) % n);
    };
}

function storageEntries(storage) {
    const entries = {};
    for (let i = 0; i < storage.length; i++) entries[storage.key(i)] = storage.getItem(storage.key(i));
    return entries;
}

function storageFrom(entries) {
    const storage = memoryStorage();
    for (const [k, v] of Object.entries(entries)) storage.setItem(k, v);
    return storage;
}

function rowText(screen, r) {
    return screen.cells[r].map((c) => c.ch).join('').trimEnd();
}

function screenDiff(a, b) {
    for (let r = 0; r < 24; r++) {
        if (!isDeepStrictEqual(a.cells[r], b.cells[r]))
            return `row ${r}: got ${JSON.stringify(rowText(a, r))} want ${JSON.stringify(rowText(b, r))}`;
    }
    if (!isDeepStrictEqual(a.cursor, b.cursor))
        return `cursor: got ${JSON.stringify(a.cursor)} want ${JSON.stringify(b.cursor)}`;
    return null;
}

// What differs between a played observation and the reference's, or null.
function observationDiff(got, want, { travel = false } = {}) {
    if (got.phase !== want.phase) return `phase ${got.phase}, want ${want.phase}`;
    if (got.turn !== want.turn) return `turn ${got.turn}, want ${want.turn}`;
    const screen = screenDiff(got.screen, want.screen);
    if (screen) return screen;
    if (travel) {
        if (got.rng.length) return `a travel reported ${got.rng.length} PRNG calls`;
        if (got.animationFrames.length) return `a travel reported ${got.animationFrames.length} frames`;
        return null;
    }
    if (!isDeepStrictEqual(got.rng, want.rng)) {
        const i = got.rng.findIndex((e, j) => e !== want.rng[j]);
        return `rng: ${got.rng.length} calls, want ${want.rng.length}; first difference at ${i}: `
            + `${got.rng[i]} want ${want.rng[i]}`;
    }
    if (got.animationFrames.length !== want.animationFrames.length)
        return `${got.animationFrames.length} frames, want ${want.animationFrames.length}`;
    for (let i = 0; i < got.animationFrames.length; i++) {
        const frame = screenDiff(got.animationFrames[i], want.animationFrames[i]);
        if (frame) return `frame ${i}: ${frame}`;
    }
    return null;
}

// The paths at which two JSON values differ, up to `max`.
function jsonDiff(a, b, path = '', out = [], max = 12) {
    if (out.length >= max) return out;
    if (a === b) return out;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object'
        || Array.isArray(a) !== Array.isArray(b)) {
        out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} want ${JSON.stringify(b)?.slice(0, 80)}`);
        return out;
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        jsonDiff(a[k], b[k], `${path}/${k}`, out, max);
    return out;
}

// The differences an export after undo may show: the undo conduct and the
// process-local export counters.
function expectedExportDifference(path) {
    return /\/reserved1:|\/manifest\/generation:|\/inputSequence:/.test(path);
}

// Start a game: a new one from `config`, or an imported one when `record`
// is given (importLivesnap() takes its own copy, as the judge passes one).
function launch(config, record, storage) {
    return record ? importLivesnap(structuredClone(record), config, { storage })
        : createSession(config, { storage });
}

async function reference(config, keys, startEntries, saved = null) {
    const storage = storageFrom(startEntries);
    const { session, observation } = await launch(config, saved, storage);
    const observations = [observation];
    const stores = [storageEntries(storage)];
    for (const key of keys) {
        if (observations.at(-1).phase === 'terminal') break;
        observations.push(await session.step(key));
        stores.push(storageEntries(storage));
    }
    let record = null;
    let exportError = null;
    if (observations.at(-1).phase === 'command') {
        try {
            record = await session.exportLivesnap();
        } catch (error) {
            exportError = String(error?.message ?? error);
        }
    }
    const error = session.segmentError;
    await session.close();
    return { observations, stores, record, exportError, error, endEntries: storageEntries(storage) };
}

async function probe(config, keys, startEntries, ref, options, rand, report, saved = null) {
    const storage = storageFrom(startEntries);
    const { session, observation } = await launch(config, saved, storage);
    const limit = config.historyLimit ?? 100;
    // boundaries[p] is the index of the observation at history point p.
    const boundaries = [];
    let got = observation;
    let ops = 0;
    let failed = false;
    let conductShown = false;
    const fail = (where, what) => {
        failed = true;
        // UNDO.md, "Undo conduct": #conduct and the end-of-game disclosure
        // list the undo conduct, so such a screen rightly differs from the
        // reference's (the line can also widen its window, which moves
        // the other rows), and the comparison of this segment stops there.
        const shown = Array.from({ length: 24 }, (_, r) => rowText(got.screen, r)).join('\n');
        if (/You (have )?used undo /.test(shown)) conductShown = true;
        else report(`${where}: ${what}`);
    };
    const check = (i, where, travel) => {
        const diff = observationDiff(got, ref.observations[i], { travel });
        if (diff) fail(where, diff);
        else if (travel && !isDeepStrictEqual(storageEntries(storage), ref.stores[i]))
            fail(where, 'storage differs from the reference at that boundary');
    };
    const type = async (text) => {
        for (const code of recordedInputCodes(text)) got = await session.step(code);
    };
    const undoKeys = (n, form) => {
        const key = String.fromCharCode(undoKey(game.iflags));
        if (form === 'key') return (game.iflags.num_pad ? 'n' : '') + (n === 1 && rand(2) ? '' : String(n)) + key;
        return n === 1 && rand(2) ? '#undo\n' : `#undo ${n}\n`;
    };
    // The oldest point still kept when `p` is the newest.
    const oldest = (p) => Math.max(0, p - limit);
    let next = 1 + rand(options.every);
    if (got.phase === 'command') boundaries.push(0);
    check(0, 'launch', false);
    for (let i = 1; i < ref.observations.length && !failed; i++) {
        got = await session.step(keys[i - 1]);
        check(i, `key ${i}`, false);
        if (failed || got.phase !== 'command') continue;
        // A cancelled extended-command prompt is not a move (UNDO.md,
        // "Cancelling"): its boundary replaces the point before it.
        const p = session.history.snapshots.current;
        if (p !== boundaries.length && p !== boundaries.length - 1)
            fail(`key ${i}`, `history is at point ${p} after ${boundaries.length} points`);
        boundaries[p] = i;
        if (--next > 0 || p === 0 || !game.iflags.undo) continue;
        next = 1 + rand(options.every);
        const available = p - oldest(p);
        if (!available) continue;
        const n = 1 + rand(Math.min(available, rand(4) ? 6 : available));
        const form = rand(3) ? 'key' : 'line';
        const kind = ['replay', 'redo', 'over'][rand(3)];
        const where = `point ${p} (key ${i}) ${kind} ${form} n=${n}`;
        ops++;
        if (kind === 'over') {
            await type(undoKeys(available + 1 + rand(300), form));
            check(boundaries[oldest(p)], `${where}: undo past the oldest`, true);
            if (failed) break;
            await type(`#redo ${available + 1 + rand(300)}\n`);
            check(i, `${where}: redo past the newest`, true);
            continue;
        }
        await type(undoKeys(n, form));
        check(boundaries[p - n], `${where}: undo`, true);
        if (failed) break;
        if (kind === 'redo') {
            const m = 1 + rand(n);
            await type(m === 1 && rand(2) ? '#redo\n' : `#redo ${m}\n`);
            check(boundaries[p - n + m], `${where}: redo ${m}`, true);
            if (failed) break;
            if (m < n) {
                await type(`#redo ${n - m}\n`);
                check(i, `${where}: redo the rest`, true);
            }
            continue;
        }
        for (let j = boundaries[p - n] + 1; j <= i && !failed; j++) {
            got = await session.step(keys[j - 1]);
            check(j, `${where}: replayed key ${j}`, false);
        }
        if (!failed && !isDeepStrictEqual(storageEntries(storage), ref.stores[i]))
            fail(where, 'storage differs after the replay');
    }
    // A capture that throws stops history for the rest of the game.
    if (session.history.error)
        report(`history stopped: ${session.history.error?.stack ?? session.history.error}`);
    if (conductShown) {
        await session.close();
        return { ops, end: 'conduct' };
    }
    // How the segment's comparison ended: 'export' when both runs' final
    // records were compared, 'conduct' when a screen showed the undo
    // conduct, 'no export' when the segment did not end at a command
    // boundary (the game ended or a prompt was open), 'failed' otherwise.
    let end = failed ? 'failed' : 'no export';
    if (!failed && got.phase === 'command') {
        let record = null;
        try {
            record = await session.exportLivesnap();
        } catch (error) {
            if (!ref.exportError) fail('export', String(error?.message ?? error));
        }
        if (record && ref.record) {
            const diffs = jsonDiff(record, ref.record).filter((d) => !expectedExportDifference(d));
            if (diffs.length) fail('export', diffs.join('\n    '));
            else end = 'export';
        }
    }
    if (!failed && !isDeepStrictEqual(storageEntries(storage), ref.endEntries)) {
        const mine = storageEntries(storage);
        const keysOf = new Set([...Object.keys(mine), ...Object.keys(ref.endEntries)]);
        const differing = [...keysOf].filter((k) => mine[k] !== ref.endEntries[k]);
        // A save file written after an undo holds the raised undo conduct.
        const detail = differing.map((k) => {
            let a; let b;
            try { a = JSON.parse(mine[k]); b = JSON.parse(ref.endEntries[k]); } catch { return `${k} (not JSON, or missing on one side)`; }
            const diffs = jsonDiff(a, b).filter((d) => !expectedExportDifference(d));
            return diffs.length ? `${k}: ${diffs.slice(0, 4).join('; ')}` : null;
        }).filter(Boolean);
        if (detail.length) fail('end', `storage differs at the end of the segment: ${detail.join(' | ')}`);
    }
    await session.close();
    return { ops, end: failed ? 'failed' : end };
}

function sessionFiles(targets) {
    const files = [];
    for (const target of targets) {
        const path = resolve(target);
        if (statSync(path).isDirectory()) {
            files.push(...readdirSync(path).filter((name) => name.endsWith('.session.json')).sort()
                .map((name) => join(path, name)));
        } else files.push(path);
    }
    return files;
}

// The record a game exports at its `n`th command boundary, and the keys
// typed up to there; null when it has fewer boundaries.
async function exportAtBoundary(config, keys, startEntries, n) {
    const storage = storageFrom(startEntries);
    const { session, observation } = await createSession(config, { storage });
    let current = observation;
    let typed = 0;
    let seen = current.phase === 'command' ? 1 : 0;
    while (seen < n && typed < keys.length && current.phase !== 'terminal') {
        current = await session.step(keys[typed++]);
        if (current.phase === 'command') seen++;
    }
    const record = seen === n && current.phase === 'command' ? await session.exportLivesnap() : null;
    await session.close();
    return record && { record, typed };
}

async function main() {
    const options = { seed: 1, every: 6, limit: undefined, importAt: 0, example: false, walk: 0, targets: [] };
    for (const arg of process.argv.slice(2)) {
        if (arg.startsWith('--seed=')) options.seed = Number(arg.slice(7));
        else if (arg.startsWith('--every=')) options.every = Number(arg.slice(8));
        else if (arg.startsWith('--limit=')) options.limit = Number(arg.slice(8));
        else if (arg.startsWith('--import-at=')) options.importAt = Number(arg.slice(12));
        else if (arg === '--example') options.example = true;
        else if (arg.startsWith('--walk=')) options.walk = Number(arg.slice(7));
        else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
        else options.targets.push(arg);
    }
    // Each game: { name, segments: [{ config, keys, record }] }. A segment
    // with a record is imported with empty storage, as the judge does.
    const games = [];
    for (const file of sessionFiles(options.targets)) {
        const { segments } = normalizeSession(JSON.parse(readFileSync(file, 'utf8')));
        games.push({
            name: file.split('/').slice(-2).join('/'),
            segments: segments.map((segment) => ({
                config: launchConfig(segment, {}),
                keys: recordedInputCodes(segment.moves ?? ''),
                record: null,
            })),
        });
    }
    if (options.example) {
        // phase2/example/session.json: two new games, each followed by an
        // import of the kit's reference save. The undo and redo keys the
        // example types itself are left out, so that the reference run is a
        // straight play.
        const example = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
        let config = null;
        const segments = [];
        for (const segment of example.segments) {
            if (segment.config) {
                config = segment.config.jsModules
                    ? { ...segment.config, jsModules: segment.config.jsModules.map(kitModule) } : segment.config;
            }
            const record = segment.load
                ? JSON.parse(readFileSync(new URL(`../phase2/example/${segment.load.record ?? segment.load}`, import.meta.url), 'utf8')) : null;
            let keys = recordedInputCodes(segment.keys.join(''));
            const undo = keys.indexOf(0x1a);
            if (undo >= 0) keys = keys.slice(0, undo);
            // A seeded random walk after the example's own keys: moves,
            // runs, rests, and spaces for any --More--.
            const walk = random(options.seed + 1000 * segments.length);
            const steps = 'hjklyubnhjklyubnHJKLYUBN.s  ';
            for (let i = 0; i < options.walk; i++) keys.push(steps.charCodeAt(walk(steps.length)));
            segments.push({ config, keys, record });
        }
        for (const [i, segment] of segments.entries()) games.push({ name: `example segment ${i}`, segments: [segment] });
    }
    let failures = 0;
    let totalOps = 0;
    const ends = { export: 0, conduct: 0, 'no export': 0, failed: 0 };
    for (const game of games) {
        const rand = random(options.seed);
        let entries = {};
        const problems = [];
        let ops = 0;
        for (const [index, segment] of game.segments.entries()) {
            const config = { ...segment.config };
            if (options.limit !== undefined) config.historyLimit = options.limit;
            let { keys, record } = segment;
            let start = record ? {} : entries;
            const whole = await reference(config, keys, start, record);
            if (options.importAt && !record) {
                // Play on from this port's own save of the segment's
                // `importAt`th command boundary.
                const made = await exportAtBoundary(config, keys, entries, options.importAt);
                if (made) {
                    record = made.record;
                    keys = keys.slice(made.typed);
                    start = {};
                }
            }
            const ref = record === segment.record ? whole : await reference(config, keys, start, record);
            const result = await probe(config, keys, start, ref, options, rand,
                (problem) => problems.push(`segment ${index}: ${problem}`), record);
            ops += result.ops;
            ends[result.end]++;
            entries = whole.endEntries;
        }
        totalOps += ops;
        if (problems.length) failures++;
        console.log(`${problems.length ? 'FAIL' : 'ok  '} ${game.name} ops=${ops}`);
        for (const problem of problems) console.log(`    ${problem}`);
    }
    console.log(`${failures} failing games, ${totalOps} undo or redo operations`);
    console.log(`segments: ${ends.export} compared a final export, ${ends['no export']} did not end at a command `
        + `boundary, ${ends.conduct} stopped at a screen showing the undo conduct, ${ends.failed} failed`);
    process.exitCode = failures ? 1 : 0;
}

await main();
