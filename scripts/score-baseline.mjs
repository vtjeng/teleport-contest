#!/usr/bin/env node

// The Phase II ratchet: what the port matches of the Phase II recordings.
//
// score-baseline.json holds, for each fixed session (sessions/ and
// sessions/holdout/) and each recording under recordings/, the number of
// screens the port matches; the result of `node phase2/run-example.mjs`; and
// the number of failing tests in each test file. The hosted Checkpoint fails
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

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROJECT_ROOT } from './scoring-workspace.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

export const BASELINE_PATH = join(PROJECT_ROOT, 'score-baseline.json');

// Sections holding a number per name. `example` holds one result object.
export const COUNT_SECTIONS = Object.freeze(['sessions', 'recordings', 'tests']);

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

/** Matched screens per session, from a runner bundle's results. */
export function screensFromResults(results, rename = (name) => name) {
    return Object.fromEntries(results.map((result) =>
        [rename(result.session), result.metrics?.screens?.matched ?? 0]));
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
// with the first error. The rank orders results: a missing adapter, then
// each completed segment, then a pass.
export function classifyExample(stdout, stderr) {
    const segments = (stdout.match(/^ok {2}segment \d+ /gmu) ?? []).length;
    const passed = /^PASS: /mu.test(stdout);
    const missing = /^FAIL: Could not load \.\.\/phase2-adapter\.mjs \(Cannot find module/mu.test(stderr);
    return { adapter: missing ? 'missing' : 'present', segments, passed };
}

export function exampleRank({ adapter, segments, passed }) {
    return adapter === 'missing' ? 0 : 1 + segments + (passed ? 1 : 0);
}

export function describeExample({ adapter, segments, passed }) {
    if (adapter === 'missing') return 'adapter missing';
    return passed ? 'passed' : `${segments} segment(s) completed, then failed`;
}

export function compareExample(current, expected) {
    if (!expected) return { passed: false, detail: 'score-baseline.json has no example result' };
    const same = current.adapter === expected.adapter && current.segments === expected.segments
        && current.passed === expected.passed;
    if (same) return { passed: true, detail: describeExample(current) };
    const direction = exampleRank(current) < exampleRank(expected)
        ? 'got worse' : 'changed without a raised baseline';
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
        if (!allowWorse && baseline.example && exampleRank(current) < exampleRank(baseline.example))
            throw new Error(`the worked example would get worse (${describeExample(baseline.example)}`
                + ` -> ${describeExample(current)}); pass --allow-worse`);
        return { ...baseline, example: current };
    }
    if (!COUNT_SECTIONS.includes(section)) throw new Error(`unknown baseline section: ${section}`);
    const was = baseline[section];
    const tests = section === 'tests';
    const { drops, unlisted } = compareCounts(current, was, { lowerIsBetter: tests });
    // A test file failing for the first time is worse; a new recording is not.
    if (tests) drops.push(...unlisted.map((name) => ({ name, was: 0, now: current[name] })));
    if (!allowWorse && drops.length)
        throw new Error(`${drops.length} ${section} figure(s) would get worse, first`
            + ` ${drops[0].name} ${drops[0].was} -> ${drops[0].now}; pass --allow-worse`);
    let next;
    if (section === 'recordings') {
        next = { ...was, ...current };
        if (keep) {
            const exists = new Set(keep);
            for (const name of Object.keys(next)) if (!exists.has(name)) delete next[name];
        }
    } else next = { ...current };
    return { ...baseline, [section]: next };
}

const USAGE = `usage: node scripts/score-baseline.mjs update <section> <file>... [--allow-worse]

Sections and the files that feed them:
  sessions    .cache/session-results.json (scripts/score-development.mjs)
  recordings  .cache/recording-screens.json, one per shard (scripts/score-recordings.mjs)
  example     .cache/example-result.json (scripts/check-example.mjs)
  tests       .cache/test-failures.json, one per shard (scripts/run-test-suite.mjs)`;

function readCurrent(section, files) {
    const parsed = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));
    if (section === 'sessions') return screensFromResults(parsed[0].results);
    if (section === 'example') return parsed[0];
    return Object.assign({}, ...parsed);
}

export async function main(args) {
    const allowWorse = args.includes('--allow-worse');
    const [verb, section, ...files] = args.filter((arg) => arg !== '--allow-worse');
    if (verb !== 'update' || !section || !files.length) throw new Error(USAGE);
    if (['sessions', 'example'].includes(section) && files.length !== 1) throw new Error(USAGE);
    const keep = section === 'recordings'
        ? (await import('./score-recordings.mjs')).listRecordings() : null;
    writeBaseline(updateSection(readBaseline(), section, readCurrent(section, files), { allowWorse, keep }));
    console.log(`updated the ${section} section of score-baseline.json`);
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
    main(process.argv.slice(2)).catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    });
}
