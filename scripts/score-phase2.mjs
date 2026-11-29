#!/usr/bin/env node

// Score the Phase II recordings with scripts/phase2-replay.mjs, which replays
// each through phase2-adapter.mjs and the committed js/ files and compares
// every observation as the Phase II judge does, and compare the figures with
// score-baseline.json (scripts/score-baseline.mjs).
//
// Usage:
//   node scripts/score-phase2.mjs sessions
//   node scripts/score-phase2.mjs recordings [--shard index/count]
//
// `sessions` is the fixed workload: sessions/*.session.json and
// sessions/holdout/*.session.json, named holdout/<file> for the latter.
// `recordings` is the corpus under recordings/, named by relative path. Each
// session's figures are its strict screens matched and its PRNG calls matched.
// The files are split by size among REPLAY_PROCESSES replay processes.
// A file whose process fails has no figures, which the ratchet reports.
//
// Writes .cache/phase2-<kind>.json (the figures and totals) and prints the
// totals and the ratchet's verdict as its last line; exits 1 when the figures
// differ from the baseline.

import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareFigures, comparisonPassed, describeComparison, readBaseline } from './score-baseline.mjs';
import { listRecordings, RECORDINGS_DIR, selectRecordings } from './score-recordings.mjs';
import { PROJECT_ROOT, sizeBalancedBatches } from './scoring-workspace.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const USAGE = 'usage: node scripts/score-phase2.mjs sessions | recordings [--shard index/count]';

// Every recording in this corpus was made under America/New_York standard
// time (28 and 29 November 2026), so a segment without tzOffset inherited
// tm_isdst 0 (phase2-replay.mjs, "Time zone").
const REPLAY_ARGS = ['--json', '--dst=0'];
// Each process replays its batch one session after another, as the judge
// does, so state a session leaves behind could reach the next. A fixed count
// gives every host the same batches, and so the same figures: four, the
// hosted runners' core count.
const REPLAY_PROCESSES = 4;

export function parseArgs(args) {
    const [kind, ...rest] = args;
    if (!['sessions', 'recordings'].includes(kind)) throw new Error(USAGE);
    if (!rest.length) return { kind };
    if (kind === 'recordings' && rest.length === 2 && rest[0] === '--shard'
        && /^[1-9]\d*\/[1-9]\d*$/u.test(rest[1])) {
        const [index, count] = rest[1].split('/').map(Number);
        if (index <= count) return { kind, shard: { index, count } };
    }
    throw new Error(USAGE);
}

/** [name, path] for each session the kind scores, in name order. */
export function scoredFiles(kind, shard) {
    if (kind === 'recordings')
        return selectRecordings(listRecordings(), shard).map((name) => [name, join(RECORDINGS_DIR, name)]);
    const list = (directory, prefix) => readdirSync(join(PROJECT_ROOT, directory))
        .filter((name) => name.endsWith('.session.json')).sort()
        .map((name) => [`${prefix}${name}`, join(PROJECT_ROOT, directory, name)]);
    return [...list('sessions', ''), ...list('sessions/holdout', 'holdout/')];
}

/** The figures of phase2-replay.mjs --json output for `names`, in order. */
export function figuresFromReplay(stdout, names) {
    const results = stdout.split('\n').filter((line) => line.startsWith('{"session"'))
        .map((line) => JSON.parse(line));
    const figures = {};
    results.slice(0, names.length).forEach((result, index) => {
        figures[names[index]] = { screens: result.strict.matched, rng: result.rng.matched,
            screensTotal: result.strict.screens, rngTotal: result.rng.total, passed: result.passed };
    });
    return figures;
}

function replay(batch) {
    return new Promise((done) => {
        const child = spawn(process.execPath, [join(PROJECT_ROOT, 'scripts/phase2-replay.mjs'),
            ...REPLAY_ARGS, ...batch.map(([, path]) => path)], { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.on('close', (code) => {
            if (code !== 0) process.stderr.write(`phase2-replay exited ${code}: ${stderr.trim().split('\n').slice(-3).join(' | ')}\n`);
            done(figuresFromReplay(stdout, batch.map(([name]) => name)));
        });
    });
}

export function totals(figures) {
    const all = Object.values(figures);
    const sum = (key) => all.reduce((total, figure) => total + figure[key], 0);
    return { sessions: all.length, passing: all.filter((figure) => figure.passed).length,
        screensMatched: sum('screens'), screensTotal: sum('screensTotal'),
        rngMatched: sum('rng'), rngTotal: sum('rngTotal') };
}

export function formatTotals(kind, { sessions, passing, screensMatched, screensTotal, rngMatched, rngTotal }) {
    return `${kind}: ${passing}/${sessions} fully matched, strict screens ${screensMatched}/${screensTotal},`
        + ` PRNG ${rngMatched}/${rngTotal}`;
}

async function main(args) {
    const { kind, shard } = parseArgs(args);
    const files = scoredFiles(kind, shard);
    const jobs = Math.max(1, Math.min(REPLAY_PROCESSES, files.length));
    const batches = sizeBalancedBatches(files.map(([, path]) => statSync(path).size), jobs)
        .map((indices) => indices.map((index) => files[index]));
    const figures = Object.assign({}, ...await Promise.all(batches.filter((batch) => batch.length).map(replay)));
    const ordered = Object.fromEntries(files.filter(([name]) => figures[name]).map(([name]) => [name, figures[name]]));
    const summary = totals(ordered);
    mkdirSync(join(PROJECT_ROOT, '.cache'), { recursive: true });
    writeFileSync(join(PROJECT_ROOT, '.cache', `phase2-${kind}.json`),
        `${JSON.stringify({ totals: summary, figures: ordered }, null, 1)}\n`);
    const baseline = readBaseline()[kind];
    const comparison = compareFigures(ordered, baseline, kind === 'recordings'
        ? { names: files.map(([name]) => name), all: listRecordings() } : {});
    console.log(`__PHASE2_TOTALS__${JSON.stringify(summary)}`);
    console.log(formatTotals(kind, summary));
    const passed = comparisonPassed(comparison);
    console.log(`${kind} ratchet: ${passed ? 'every figure equals score-baseline.json' : describeComparison(comparison)}`);
    return passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
    main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => {
        console.error(`score-phase2: ${error.message}`);
        process.exitCode = 1;
    });
}
