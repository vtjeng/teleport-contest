#!/usr/bin/env node

// The Phase II ratchet: what the port matches of the Phase II recordings.
//
// score-baseline.json holds, for each fixed session (sessions/ and
// sessions/holdout/) and each recording under recordings/, the strict
// screens and the PRNG calls the port matches (scripts/score-phase2.mjs); how
// far the worked example gets (scripts/check-example.mjs); and the number of
// failing tests in each test file. The hosted Checkpoint fails
// when any figure differs from the file, in either direction:
//
// - worse means a regression, unless the change was deliberate, which the
//   commit that records the figure says;
// - better means the port improved and the baseline was not raised, so a
//   later regression could hide behind the stale figure.
//
// A session the port does not match fully is allowed; only a change in what it
// matches fails. Every name must also appear on both sides, so a recording
// that stops being scored, or one added without a figure, fails too.
//
// To record new figures, run the checks (the hosted Checkpoint uploads their
// outputs in its stage artifacts) and pass the outputs to `update`, below.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { PROJECT_ROOT } from './scoring-workspace.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

export const BASELINE_PATH = join(PROJECT_ROOT, 'score-baseline.json');

// Sections holding figures per name: { screens, rng } for the replayed
// sessions, a failing-test count for the tests. `example` holds one object.
export const FIGURE_SECTIONS = Object.freeze(['sessions', 'recordings']);
export const COUNT_SECTIONS = Object.freeze([...FIGURE_SECTIONS, 'tests']);
// The replay figures the ratchet holds for each session.
export const FIGURE_METRICS = Object.freeze(['screens', 'rng']);

export function readBaseline(path = BASELINE_PATH) {
    const baseline = JSON.parse(readFileSync(path, 'utf8'));
    for (const section of COUNT_SECTIONS)
        if (!baseline[section] || typeof baseline[section] !== 'object')
            throw new Error(`score-baseline.json has no "${section}" section`);
    return baseline;
}

function sorted(counts) {
    return Object.fromEntries(Object.keys(counts).sort().map((name) => [name, counts[name]]));
}

export function writeBaseline(baseline, path = BASELINE_PATH) {
    const out = { example: baseline.example ?? null };
    for (const section of COUNT_SECTIONS) out[section] = sorted(baseline[section] ?? {});
    writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
}

/** Matched screens per session, from a Phase I runner bundle's results. */
export function screensFromResults(results, rename = (name) => name) {
    return Object.fromEntries(results.map((result) =>
        [rename(result.session), result.metrics?.screens?.matched ?? 0]));
}

/** The ratcheted metrics of each session's figures. */
export function ratchetFigures(figures) {
    return Object.fromEntries(Object.entries(figures).map(([name, figure]) =>
        [name, Object.fromEntries(FIGURE_METRICS.map((metric) => [metric, figure[metric]]))]));
}

/**
 * compareCounts() over each metric of { screens, rng } figures, naming a
 * difference "<session> <metric>". `names` limits the figures compared, as
 * for a shard; `all`, when given, is every session that exists, which must
 * match the baseline's names whatever the shard.
 */
export function compareFigures(current, expected, { names = null, all = null } = {}) {
    const merged = { drops: [], rises: [], missing: [], unlisted: [] };
    for (const metric of FIGURE_METRICS) {
        const pick = (figures) => Object.fromEntries(Object.entries(figures)
            .map(([name, figure]) => [name, figure[metric]]));
        const result = compareCounts(pick(current), pick(expected), { names });
        merged.drops.push(...result.drops.map((d) => ({ ...d, name: `${d.name} ${metric}` })));
        merged.rises.push(...result.rises.map((d) => ({ ...d, name: `${d.name} ${metric}` })));
        if (metric === FIGURE_METRICS[0]) {
            merged.missing.push(...result.missing);
            merged.unlisted.push(...result.unlisted);
        }
    }
    if (all) {
        const exists = new Set(all);
        merged.missing = [...new Set([...merged.missing,
            ...Object.keys(expected).filter((name) => !exists.has(name))])].sort();
        merged.unlisted = [...new Set([...merged.unlisted,
            ...all.filter((name) => !Object.hasOwn(expected, name))])].sort();
    }
    return merged;
}

/**
 * Every difference between `current` and `expected`, two maps of name to
 * number. `names`, when given, limits the comparison to those names: a shard
 * of the recordings compares only the recordings it replayed. For the tests,
 * where the figure counts failures, `lowerIsBetter` names a fall a rise.
 */
export function compareCounts(current, expected, { names = null, lowerIsBetter = false } = {}) {
    const keep = names ? new Set(names) : null;
    const inScope = (name) => !keep || keep.has(name);
    const drops = [];
    const rises = [];
    const missing = [];
    const unlisted = [];
    for (const [name, was] of Object.entries(expected)) {
        if (!inScope(name)) continue;
        if (!Object.hasOwn(current, name)) { missing.push(name); continue; }
        const now = current[name];
        if (now === was) continue;
        ((now < was) !== lowerIsBetter ? drops : rises).push({ name, was, now });
    }
    for (const name of Object.keys(current))
        if (inScope(name) && !Object.hasOwn(expected, name)) unlisted.push(name);
    return { drops, rises, missing, unlisted };
}

export function comparisonPassed({ drops, rises, missing, unlisted }) {
    return !drops.length && !rises.length && !missing.length && !unlisted.length;
}

/** One clause per kind of difference, for a checkpoint summary line. */
export function describeComparison({ drops, rises, missing, unlisted }, limit = 10) {
    const list = (items, format) => items.slice(0, limit).map(format).join(', ')
        + (items.length > limit ? `, and ${items.length - limit} more` : '');
    const change = ({ name, was, now }) => `${name} ${was} -> ${now}`;
    const parts = [];
    if (drops.length) parts.push(`${drops.length} got worse (${list(drops, change)})`);
    if (rises.length) parts.push(`${rises.length} improved without a raised baseline (${list(rises, change)})`);
    if (missing.length) parts.push(`${missing.length} in the baseline did not run (${list(missing, (name) => name)})`);
    if (unlisted.length) parts.push(`${unlisted.length} have no baseline (${list(unlisted, (name) => name)})`);
    return parts.join('; ');
}

// phase2/run-example.mjs prints "ok  segment N (...)" for each segment it
// completes and "PASS: ..." when the whole example matches, or "FAIL: ..."
// with the first error. It stops at the first game's Livesnap export, before
// comparing anything, so `node scripts/phase2-replay.mjs --example` also
// compares that first game: "example game 1: screens M/N ...; PRNG P/Q ...".
export function classifyExample(stdout, stderr, replayStdout = '') {
    const segments = (stdout.match(/^ok {2}segment \d+ /gmu) ?? []).length;
    const passed = /^PASS: /mu.test(stdout);
    const missing = /^FAIL: Could not load \.\.\/phase2-adapter\.mjs \(Cannot find module/mu.test(stderr);
    const game = /example game 1: screens (\d+)\/(\d+) .*PRNG (\d+)\/(\d+)/u.exec(replayStdout);
    return { adapter: missing ? 'missing' : 'present', segments, passed,
        game1: game ? { screens: Number(game[1]), screensTotal: Number(game[2]),
            rng: Number(game[3]), rngTotal: Number(game[4]) } : null };
}

// Orders results: adapter present, then segments completed, a pass, and the
// first game's matched screens and PRNG calls.
function exampleKey({ adapter, segments, passed, game1 }) {
    return [adapter === 'missing' ? 0 : 1, segments, passed ? 1 : 0, game1?.screens ?? -1, game1?.rng ?? -1];
}

export function exampleIsWorse(current, expected) {
    const [a, b] = [exampleKey(current), exampleKey(expected)];
    const index = a.findIndex((value, i) => value !== b[i]);
    return index >= 0 && a[index] < b[index];
}

export function describeExample({ adapter, segments, passed, game1 }) {
    const run = adapter === 'missing' ? 'adapter missing'
        : passed ? 'run-example passed' : `run-example: ${segments} segment(s) completed`;
    const game = game1 ? `; game 1: screens ${game1.screens}/${game1.screensTotal},`
        + ` PRNG ${game1.rng}/${game1.rngTotal}` : '; game 1: not replayed';
    return run + game;
}

export function compareExample(current, expected) {
    if (!expected) return { passed: false, detail: 'score-baseline.json has no example result' };
    if (isDeepStrictEqual(current, expected)) return { passed: true, detail: describeExample(current) };
    const direction = exampleIsWorse(current, expected) ? 'got worse' : 'changed without a raised baseline';
    return { passed: false,
        detail: `worked example ${direction}: ${describeExample(expected)} -> ${describeExample(current)}` };
}

/**
 * The baseline with `section` set from `current`. The fixed sessions and the
 * tests are replaced whole; recordings merge, since a shard reports only its
 * own, and `keep` (every recording that exists) prunes deleted ones. A figure
 * that gets worse needs `allowWorse`, so a regression is not recorded by
 * accident.
 */
export function updateSection(baseline, section, current, { allowWorse = false, keep = null } = {}) {
    if (section === 'example') {
        if (!allowWorse && baseline.example && exampleIsWorse(current, baseline.example))
            throw new Error(`the worked example would get worse (${describeExample(baseline.example)}`
                + ` -> ${describeExample(current)}); pass --allow-worse`);
        return { ...baseline, example: current };
    }
    if (!COUNT_SECTIONS.includes(section)) throw new Error(`unknown baseline section: ${section}`);
    const was = baseline[section];
    const tests = section === 'tests';
    const figures = tests ? current : ratchetFigures(current);
    const { drops, unlisted } = tests ? compareCounts(figures, was, { lowerIsBetter: true })
        : compareFigures(figures, was);
    // A test file failing for the first time is worse; a new recording is not.
    if (tests) drops.push(...unlisted.map((name) => ({ name, was: 0, now: current[name] })));
    if (!allowWorse && drops.length)
        throw new Error(`${drops.length} ${section} figure(s) would get worse, first`
            + ` ${drops[0].name} ${drops[0].was} -> ${drops[0].now}; pass --allow-worse`);
    let next;
    if (section === 'recordings') {
        next = { ...was, ...figures };
        if (keep) {
            const exists = new Set(keep);
            for (const name of Object.keys(next)) if (!exists.has(name)) delete next[name];
        }
    } else next = { ...figures };
    return { ...baseline, [section]: next };
}

/** Every recording in the index, relative to recordings/. */
export function committedRecordings(root = PROJECT_ROOT) {
    const names = execFileSync('git', ['ls-files', '-z', '--', 'recordings/'], { cwd: root, encoding: 'utf8',
        maxBuffer: 1 << 26 }).split('\0').filter((path) => path.endsWith('.session.json'))
        .map((path) => path.slice('recordings/'.length)).sort();
    if (!names.length) throw new Error('git lists no recordings under recordings/');
    return names;
}

const USAGE = `usage: node scripts/score-baseline.mjs update <section> <file>... [--allow-worse]

Sections and the files that feed them:
  sessions    .cache/phase2-sessions.json (scripts/score-phase2.mjs sessions)
  recordings  .cache/phase2-recordings.json, one per shard (scripts/score-phase2.mjs recordings)
  example     .cache/example-result.json (scripts/check-example.mjs)
  tests       .cache/test-failures.json, one per shard (scripts/run-test-suite.mjs)`;

function readCurrent(section, files) {
    const parsed = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));
    if (section === 'example') return parsed[0];
    if (section === 'tests') {
        // Each shard lists only its failing files; together they are the suite.
        return Object.assign({}, ...parsed.map(({ failures }) => failures));
    }
    return Object.assign({}, ...parsed.map(({ figures }) => figures));
}

export async function main(args) {
    const allowWorse = args.includes('--allow-worse');
    const [verb, section, ...files] = args.filter((arg) => arg !== '--allow-worse');
    if (verb !== 'update' || !section || !files.length) throw new Error(USAGE);
    if (['sessions', 'example'].includes(section) && files.length !== 1) throw new Error(USAGE);
    // The committed recordings, not the working tree's: a sparse checkout
    // without recordings/ would otherwise prune every figure.
    const keep = section === 'recordings' ? committedRecordings() : null;
    writeBaseline(updateSection(readBaseline(), section, readCurrent(section, files), { allowWorse, keep }));
    console.log(`updated the ${section} section of score-baseline.json`);
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
    main(process.argv.slice(2)).catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    });
}
