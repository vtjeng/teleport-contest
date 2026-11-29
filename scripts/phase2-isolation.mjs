#!/usr/bin/env node
// phase2-isolation.mjs — check that a game plays the same after other games
// in the same process as it does in a fresh one.
//
// The Phase II judge imports phase2-adapter.mjs once per worker and runs
// sessions one after another in that process and ES-module graph
// (phase2/README.md, "Scoring", the Livesnap item), ordinary and Quendor games, new games and
// Livesnap imports mixed, so nothing a closed session leaves at module level
// may change the next one. This script plays a list of games ("units") in one
// child process and each unit again in a fresh child process of its own, and
// compares each unit's digests:
//
//   - the observation digest of scripts/phase2-replay.mjs (sha256 over every
//     observation's JSON, first 16 hex digits);
//   - for a game of the worked example, the digest of the Livesnap record
//     exported at its last observation, when that is a command boundary.
//
// It also fails on any engine error (session.segmentError), which the adapter
// reports as a 'terminal' observation rather than throwing, so an error that
// happens in both runs still counts. Each child runs with the judge's V8 heap
// (--max-old-space-size=768) and no forced garbage collection, as the judge
// runs, and reports its peak RSS against the judge's 1 GiB limit and the RSS
// and V8 heap in use after each unit.
//
// A unit is either
//   example:N   segment N of phase2/example/session.json, all its keys: a new
//               game (0 ordinary, 2 Quendor, which includes its undo and redo
//               keys) or an import of the kit save it loads, continued with
//               the example's keys (1 base.livesnap.json, 3
//               quendor.livesnap.json); or
//   PATH        a *.session.json under sessions/, replayed with
//               phase2-replay.mjs replaySession(), whose segments share one
//               storage.
//
// Usage:
//   node scripts/phase2-isolation.mjs            the default orders below
//   node scripts/phase2-isolation.mjs UNIT...    that order, and its reverse
//   node scripts/phase2-isolation.mjs --run UNIT...
//                                               play the units in this
//                                               process, one JSON line each
// Exits non-zero on a digest difference, an engine error or an RSS over 1 GiB.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { kitModule, memoryStorage, replaySession } from './phase2-replay.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = fileURLToPath(import.meta.url);
// phase2/README.md, "What your adapter receives": the judge's worker limits.
const JUDGE_HEAP_MIB = 768;
const JUDGE_RSS_KIB = 1024 * 1024;

// The default order: a Quendor game, then ordinary sessions, then a Quendor
// import, more ordinary sessions and an ordinary import. Its reverse puts
// every unit after the ones that followed it here, so each import and the
// Quendor game also run after ordinary play. The sessions are small and
// varied: a save and restore across segments, a wizard-mode game, riding,
// hallucination, custom key bindings, a holdout swimmer.
export const DEFAULT_UNITS = [
    'example:2',
    'sessions/seed0013-friday13-save-then-fullmoon-restore.session.json',
    'sessions/seed0006-wizard-water-demon.session.json',
    'sessions/seed0104-knight-ride-combat.session.json',
    'example:3',
    'sessions/seed0383-wizard-hallucinate.session.json',
    'sessions/seed2600-wizard-custom-binds.session.json',
    'sessions/holdout/seed0009-swimmer-mforce.session.json',
    'example:1',
];

const digestOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

// run-example.mjs main(): a new game from the segment's config, or an import
// of the save it loads with the save's own config; modules named by `source`
// are passed as their kit files.
async function playExampleSegment(index) {
    const example = JSON.parse(readFileSync(join(ROOT, 'phase2/example/session.json'), 'utf8'));
    const segment = example.segments[index];
    if (!segment) throw new Error(`the worked example has no segment ${index}`);
    const record = segment.load
        ? JSON.parse(readFileSync(join(ROOT, 'phase2/example', segment.load.record), 'utf8'))
        : null;
    const base = segment.config ?? record.config;
    const config = base.jsModules
        ? { ...base, jsModules: base.jsModules.map((m) => (m.files ? m : kitModule(m))) }
        : base;
    const opened = record
        ? await importLivesnap(record, config, { storage: memoryStorage() })
        : await createSession(config, { storage: memoryStorage() });
    const { session } = opened;
    const digest = createHash('sha256');
    let observation = opened.observation;
    digest.update(JSON.stringify(observation));
    let steps = 0;
    for (const key of segment.keys) {
        if (observation.phase === 'terminal') break;
        observation = await session.step(key);
        digest.update(JSON.stringify(observation));
        steps++;
    }
    const errors = session.segmentError ? [session.segmentError.message] : [];
    let exported = null;
    if (observation.phase === 'command') {
        try {
            exported = digestOf(JSON.stringify(await session.exportLivesnap()));
        } catch (error) {
            errors.push(`export: ${error.message}`);
        }
    }
    await session.close();
    return { digest: digest.digest('hex').slice(0, 16), exported, steps, errors };
}

async function playUnit(unit) {
    const example = /^example:(\d+)$/.exec(unit);
    if (example) return playExampleSegment(Number(example[1]));
    const result = await replaySession(resolve(ROOT, unit), { dst: false });
    return { digest: result.digest, exported: null, steps: result.strict.screens,
        strict: result.strict.matched, rng: result.rng.matched, errors: result.errors };
}

// --run: play the units here, one after another, one JSON line each.
async function runUnits(units) {
    for (const unit of units) {
        const started = performance.now();
        const result = await playUnit(unit);
        console.log(JSON.stringify({ unit, ...result,
            seconds: (performance.now() - started) / 1000,
            rssMiB: process.memoryUsage().rss / 2 ** 20,
            heapMiB: process.memoryUsage().heapUsed / 2 ** 20 }));
    }
    console.log(JSON.stringify({ maxRssKiB: process.resourceUsage().maxRSS }));
}

function child(units) {
    const run = spawnSync(process.execPath, [`--max-old-space-size=${JUDGE_HEAP_MIB}`,
        SCRIPT, '--run', ...units], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 2 ** 20 });
    const lines = run.stdout.split('\n').filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line));
    const results = lines.filter((line) => line.unit);
    const maxRssKiB = lines.find((line) => line.maxRssKiB)?.maxRssKiB ?? null;
    if (run.status !== 0 || results.length !== units.length) {
        const tail = run.stderr.trim().split('\n').slice(-5).join('\n    ');
        throw new Error(`the child playing ${units.join(' ')} exited ${run.status}`
            + ` after ${results.length} of ${units.length} units\n    ${tail}`);
    }
    return { results, maxRssKiB };
}

function report(label, { results, maxRssKiB }, fresh) {
    let problems = 0;
    console.log(`${label}: peak RSS ${(maxRssKiB / 1024).toFixed(0)} MiB of ${JUDGE_RSS_KIB / 1024}`);
    if (maxRssKiB > JUDGE_RSS_KIB) problems++;
    for (const result of results) {
        const alone = fresh.get(result.unit);
        const same = result.digest === alone.digest && result.exported === alone.exported;
        const errors = [...new Set([...result.errors, ...alone.errors])];
        if (!same || errors.length) problems++;
        console.log(`  ${same && !errors.length ? 'same' : 'DIFF'}  ${result.unit}: `
            + `digest ${result.digest}${same ? '' : ` (fresh ${alone.digest})`}`
            + (result.exported ? `, export ${result.exported}`
                + (result.exported === alone.exported ? '' : ` (fresh ${alone.exported})`) : '')
            + `; ${result.steps} steps, ${result.seconds.toFixed(1)} s, `
            + `RSS ${result.rssMiB.toFixed(0)} MiB, heap ${result.heapMiB.toFixed(0)} MiB`
            + (errors.length ? `; error: ${errors[0]}` : ''));
    }
    return problems;
}

async function main(args) {
    if (args[0] === '--run') return runUnits(args.slice(1));
    const forward = args.length ? args : DEFAULT_UNITS;
    const fresh = new Map();
    let freshPeak = 0;
    for (const unit of new Set(forward)) {
        const { results: [result], maxRssKiB } = child([unit]);
        fresh.set(unit, result);
        freshPeak = Math.max(freshPeak, maxRssKiB);
    }
    console.log(`fresh processes: peak RSS ${(freshPeak / 1024).toFixed(0)} MiB`);
    let problems = report('in order', child(forward), fresh);
    problems += report('reversed', child([...forward].reverse()), fresh);
    console.log(problems ? `FAIL: ${problems} problems` : 'PASS: every unit plays as in a fresh process');
    process.exitCode = problems ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) await main(process.argv.slice(2));
