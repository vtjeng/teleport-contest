#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
    compareCounts,
    comparisonPassed,
    describeComparison,
    readBaseline,
    screensFromResults,
} from './score-baseline.mjs';
import { PROJECT_ROOT } from './scoring-workspace.mjs';
import { executionTree, REUSE_VERSION } from './checkpoint-reuse.mjs';
import { discoverDefaultTests } from './test-suites.mjs';

const GENERATED_CHECKS = [
    'check:colors',
    'check:config-statements',
    'check:data-base',
    'check:dat-files',
    'check:extcmds',
    'check:glyph-offsets',
    'check:help-data',
    'check:instance-globals',
    'check:monsters',
    'check:nasties',
    'check:objects',
    'check:options',
    'check:shtypes',
    'check:sound-effects',
    'check:symbols',
    'check:themerooms',
    'check:zero-structs',
];

// The default test suite emits more than Node's 1 MiB spawnSync capture
// buffer.  Keep the complete reporter stream so the wrapper can reach its
// final exit status and summary instead of failing with an incomplete log.
const CHECKPOINT_CAPTURE_MAX_BUFFER = 64 * 1024 * 1024;

// frozen/playability_runner.mjs prints __PLAYABILITY_JSON__ and then its
// verdict as JSON; a missing or unreadable verdict fails the check.
export function summarizePlayability(result) {
    const marker = '__PLAYABILITY_JSON__';
    const at = (result.stdout ?? '').lastIndexOf(marker);
    let verdict = null;
    try {
        if (at >= 0) verdict = JSON.parse(result.stdout.slice(at + marker.length));
    } catch { verdict = null; }
    if (!verdict) return { passed: false, detail: 'no playability verdict' };
    const failures = ((result.stderr ?? '').match(/^ {2}FAIL: .*$/gmu) ?? []).map((line) => line.trim());
    return {
        passed: result.status === 0 && verdict.playable === true,
        detail: `${verdict.playable ? 'playable' : 'NOT playable'}: ${verdict.sessions} sessions, `
            + `${verdict.failures} failed, ${verdict.overall_ms_per_move} ms per key`
            + (failures.length ? `; ${failures.join('; ')}` : ''),
    };
}

// Where the test runner writes its failure counts (scripts/run-test-suite.mjs
// --failures); a hosted test shard uploads it.
export const TEST_FAILURES_PATH = '.cache/test-failures.json';

/**
 * The test suite's verdict: each covered file's failing-test count must equal
 * its figure in score-baseline.json, which lists only files with failures.
 * A listed file that no longer exists fails too, so the list cannot go stale.
 */
export function compareTestFailures({ files, failures }, baseline,
    existing = discoverDefaultTests()) {
    const current = Object.fromEntries(files.map((file) => [file, failures[file] ?? 0]));
    const expected = Object.fromEntries(files.map((file) => [file, baseline[file] ?? 0]));
    const comparison = compareCounts(current, expected, { lowerIsBetter: true });
    const exists = new Set(existing);
    comparison.missing = Object.keys(baseline).filter((file) => !exists.has(file));
    const failing = Object.values(current).reduce((sum, count) => sum + count, 0);
    const summary = `${failing} failing tests in ${Object.values(current).filter(Boolean).length}`
        + ` of ${files.length} files`;
    return comparisonPassed(comparison)
        ? { passed: true, detail: `${summary}, as score-baseline.json expects` }
        : { passed: false, detail: `${summary}; ${describeComparison(comparison)}` };
}

// Without the runner's counts the verdict falls back to its exit status,
// which fails on any failing test, so a missing file cannot pass a red suite.
export function summarizeTestRun(path = join(PROJECT_ROOT, TEST_FAILURES_PATH)) {
    if (!existsSync(path)) return {};
    return compareTestFailures(JSON.parse(readFileSync(path, 'utf8')), readBaseline().tests);
}

export function checkpointCommands() {
    const commands = [];
    // The suite fails on any failing test; the verdict here is the ratchet.
    commands.push({
        label: 'full test suite',
        group: 'tests',
        command: process.execPath,
        args: ['scripts/run-test-suite.mjs', 'default', '--failures', TEST_FAILURES_PATH],
        summarize: () => summarizeTestRun(),
    });
    commands.push({
        label: 'lint',
        group: 'sources',
        command: 'npm',
        args: ['run', 'lint'],
    });
    // Informational while the generated tables are regenerated against the
    // Phase II C, which another branch owns.
    for (const check of GENERATED_CHECKS) {
        commands.push({
            label: `generated data (${check})`,
            group: 'sources',
            command: 'npm',
            args: ['run', check],
            capture: true,
            informational: true,
        });
    }
    // Not a generated-data comparison: this one reads the hand-written sources
    // in js/ and scripts/ and rejects a namespace member that no module
    // exports. See scripts/check-namespace-members.mjs.
    commands.push({
        label: 'static sources (check:namespace-members)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:namespace-members'],
    });
    // Also static, and about what leaves this repository rather than what runs
    // in it: the judge imports js/ with no node_modules and no import map, so
    // one bare or `node:` specifier fails the submission at load time. See
    // scripts/check-relative-imports.mjs.
    commands.push({
        label: 'static sources (check:relative-imports)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:relative-imports'],
    });
    // Also static, and about the tests rather than the port: recorder patch
    // 001 leaves calendar.c getnow() falling back to the wall clock on a
    // datetime it cannot parse, so a malformed literal in a test or a recipe
    // hands that test a live clock and makes its output depend on when it ran.
    // See scripts/check-fixed-datetime.mjs.
    commands.push({
        label: 'static sources (check:fixed-datetime)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:fixed-datetime'],
    });
    // Informational: a name defined twice is sometimes a module-private helper
    // that genuinely differs from its namesake, and only a reader who knows the
    // C function can tell that from a divergent duplicate port. The listing
    // stays in the check's own output; only its count rides the summary.
    commands.push({
        label: 'duplicate symbols (check:duplicate-symbols)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:duplicate-symbols'],
        capture: true,
        informational: true,
        summarize: summarizeDuplicateSymbols,
    });
    // Informational here: compiles every js/ integer constant against the
    // recorder's C headers (scripts/check-c-constants.mjs). The same check
    // fails `npm test` through check-c-constants.test.mjs, so this line only
    // puts its summary in the checkpoint output.
    commands.push({
        label: 'constants vs C headers (check:constants)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:constants'],
        capture: true,
        informational: true,
        summarize: (result) => ({
            passed: result.status === 0,
            body: result.stdout.trim().split('\n').at(-1) ?? '',
        }),
    });
    // Informational: .agents/review.md schedules reviews on demand, and this
    // line puts the unreviewed debt in the one output every agent already
    // reads, so the reader can decide whether a pass is warranted.
    commands.push({
        label: 'review gate',
        group: 'sources',
        command: process.execPath,
        args: ['scripts/quality-status.mjs', '--check'],
        capture: true,
        informational: true,
        summarize: summarizeReviewGate,
    });
    commands.push({
        label: 'development score',
        group: 'score',
        command: process.execPath,
        args: ['scripts/score-development.mjs'],
        capture: true,
        summarize: (result) => ({
            body: summarizeDevelopmentScore(result.stdout),
            ...compareScoreToBaseline(result.stdout),
        }),
    });
    // phase2/run-example.mjs, ratcheted on how far it gets.
    commands.push({
        label: 'worked example',
        group: 'score',
        command: process.execPath,
        args: ['scripts/check-example.mjs'],
        capture: true,
        summarize: (result) => ({
            passed: result.status === 0,
            detail: result.stdout.trim().split('\n').at(-1) ?? '',
        }),
    });
    // The recordings corpus: recipes recorded with the C program and
    // committed under recordings/, ratcheted per recording.
    commands.push({
        label: 'recordings corpus',
        group: 'recordings',
        command: process.execPath,
        args: ['scripts/score-recordings.mjs'],
        capture: true,
        summarize: (result) => ({
            passed: result.status === 0,
            detail: result.stdout.trim().split('\n').at(-1) ?? '',
        }),
    });
    // check-overread.mjs reads the scan cache that `scan-sessions.mjs --json`
    // writes, and a fresh checkpoint worktree has none until this runs.
    // The scan group is informational under Phase II: the over-read and
    // playability checks fail-close on divergences that the screen ratchet
    // already allows.
    commands.push({
        label: 'session scan',
        group: 'scan',
        command: process.execPath,
        args: ['scripts/scan-sessions.mjs', '--json'],
        capture: true,
        informational: true,
    });
    commands.push({
        label: 'end-of-input over-read',
        group: 'scan',
        command: process.execPath,
        args: ['scripts/check-overread.mjs'],
        capture: true,
        informational: true,
        summarize: (result) => ({
            passed: result.status === 0,
            body: result.stdout.trim().split('\n').at(-1) ?? '',
        }),
    });
    // The judge's own playability check, unmodified from frozen/: it plays the
    // 44 fixed sessions through NethackGame and moveloop_core() one key at a
    // time, as the browser play page does, not through runSegment(), and
    // reports the port unplayable if any session throws or play averages
    // 5 ms per key or more. 701bf5fd passed every other check here and failed
    // this one at the judge.
    commands.push({
        label: 'browser playability',
        group: 'scan',
        command: process.execPath,
        args: ['frozen/playability_runner.mjs', 'sessions', 'sessions/holdout'],
        capture: true,
        informational: true,
        summarize: (result) => summarizePlayability(result),
    });
    return commands;
}

// The serial checkpoint and hosted jobs use the same checks and verdicts.
// Preserve each group's order, notably scan before the over-read check.
export function checkpointGroups() {
    const groups = {};
    for (const command of checkpointCommands())
        (groups[command.group] ??= []).push(command);
    return groups;
}

export function parseCheckpointArgs(args) {
    let verbose = false;
    let reuse;
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (arg === '--verbose') {
            verbose = true;
        } else if (arg === '--reuse' && !reuse && args[index + 1]) {
            reuse = args[++index];
        } else {
            throw new Error(`unknown checkpoint option: ${arg}`);
        }
    }
    return { verbose, ...(reuse ? { reuse } : {}) };
}

export function bookkeepingCommands() {
    const commands = checkpointCommands();
    return [{ label: 'bookkeeping tests', command: process.execPath,
        args: ['--test', 'scripts/goal-log.test.mjs', 'scripts/goal-log-cli.test.mjs',
            'scripts/score-log.test.mjs', 'scripts/quality-status.test.mjs',
            'scripts/checkpoint-bookkeeping.test.mjs'] },
    ...commands.filter(({ label }) => ['review gate', 'session scan',
        'end-of-input over-read'].includes(label))];
}

export function runCheckpointChecks(commands, {
    run = spawnSync,
    output = console.log,
    verbose = false,
    failureLogDirectory,
} = {}) {
    const results = [];
    for (const {
        label,
        command,
        args,
        capture = false,
        informational = false,
        summarize = null,
    } of commands) {
        output(`\n== ${label} ==`);
        const useCapture = capture || !verbose;
        const result = run(command, args, useCapture
            ? {
                encoding: 'utf8',
                maxBuffer: CHECKPOINT_CAPTURE_MAX_BUFFER,
            }
            : { stdio: 'inherit' });
        const summary = summarize ? summarize(result) : {};
        if (summary.body) output(summary.body);
        let logPath;
        if (useCapture && result.status !== 0) {
            const full = [result.stdout, result.stderr]
                .filter(Boolean).join('\n').trimEnd();
            if (full) {
                const lines = full.split('\n');
                const slug = label.replace(/[^a-z0-9]+/gi, '-');
                // Concurrent worktrees must retain their own failure output.
                // Passing runs do not need a temporary log directory.
                failureLogDirectory ??= mkdtempSync(join(tmpdir(), 'teleport-checkpoint-'));
                mkdirSync(failureLogDirectory, { recursive: true });
                logPath = join(failureLogDirectory, `${slug}.log`);
                writeFileSync(logPath, full + '\n');
                const TAIL = 20;
                output(`  (${lines.length} lines written to ${logPath})`);
                output(lines.slice(-TAIL).join('\n'));
            }
        }
        // A summarize may decide the verdict. The score check reads its own
        // ratchet, so a run that exits 0 while a session matched fewer screens
        // than its baseline still fails.
        const passed = summary.passed ?? (result.status === 0);
        const entry = { label, passed, informational,
            skipped: Boolean(summary.skipped), detail: summary.detail ?? '' };
        if (logPath) entry.logPath = logPath;
        if (label === 'development score' && capture) entry.stdout = result.stdout;
        results.push(entry);
    }

    output('\nCheckpoint summary');
    for (const result of results) {
        const status = result.skipped ? 'SKIP'
            : result.passed && result.informational ? 'DONE'
                : result.passed ? 'PASS' : 'FAIL';
        // The detail rides the summary line because `.agents/validation.md` has
        // agents read the tail of the log, which the body never reaches.
        output(`${status}  ${result.label}`
            + (result.detail ? `: ${result.detail}` : '')
            + (result.logPath ? ` (log: ${result.logPath})` : ''));
    }
    // A skipped check ran nothing and has nothing to say. An informational one
    // carries evidence and no verdict, so it cannot fail either.
    const allPassed = results.every(({ passed, informational, skipped }) =>
        passed || informational || skipped);
    return { allPassed, results };
}

/**
 * Read the review gate's state for the checkpoint summary.
 *
 * The detail carries the quality report's Review line and, when one prints, its
 * Unassigned js/ files line, so the checkpoint a worker already runs names
 * the file it forgot to assign with `npm run quality -- assign`.
 */
export function summarizeReviewGate({ stdout = '', status }) {
    const lines = stdout.split('\n');
    const review = lines.find((line) => line.startsWith('Review since '));
    const unassigned = lines.find(
        (line) => line.startsWith('Unassigned js/ files: '));
    return {
        passed: status === 0,
        detail: [review ?? 'no review line in quality output', unassigned]
            .filter(Boolean).join('; '),
    };
}

/**
 * Read the duplicate-symbol index for the checkpoint.
 *
 * The detail is the index's own two summary lines, and the listing is
 * deliberately left off the checkpoint's output: 282 keys at the time of
 * writing would bury the checks around it, and the counts are what tell a
 * reader whether their own commit added one. Both counts ride here because the
 * exact index alone answered nothing for a duplicate that differs by a suffix.
 */
export function summarizeDuplicateSymbols({ stdout = '' }) {
    const lines = stdout.split('\n');
    const summary = lines.find((line) => line.startsWith('indexed '));
    const nearMiss = lines.find((line) => line.startsWith('near-miss keys: '));
    return {
        detail: [
            summary ?? 'no summary line in the duplicate-symbol index',
            nearMiss,
        ].filter(Boolean).join('; '),
    };
}

/**
 * Compare a scoring run's matched screens with the fixed sessions' figures in
 * score-baseline.json (scripts/score-baseline.mjs), which fails a change in
 * either direction. Abstains, leaving the verdict to the exit status, when it
 * cannot read the scorer's output.
 */
export function compareScoreToBaseline(stdout, baseline = null) {
    const marker = '__RESULTS_JSON__';
    const index = stdout.lastIndexOf(marker);
    if (index < 0) return {};
    let results;
    try {
        ({ results } = JSON.parse(stdout.slice(index + marker.length).trim()));
    } catch {
        return {};
    }
    const comparison = compareCounts(screensFromResults(results ?? []), baseline ?? readBaseline().sessions);
    return comparisonPassed(comparison) ? { passed: true }
        : { passed: false, detail: describeComparison(comparison) };
}

export function developmentTotals(stdout) {
    const marker = '__RESULTS_JSON__';
    const markerIndex = stdout.lastIndexOf(marker);
    if (markerIndex < 0) return null;
    const jsonLine = stdout.slice(markerIndex + marker.length)
        .trimStart()
        .split(/\r?\n/u, 1)[0];
    const report = JSON.parse(jsonLine);
    const totals = {
        sessions: report.results.length,
        passing: report.results.filter(({ passed }) => passed).length,
        rngMatched: 0,
        rngTotal: 0,
        screensMatched: 0,
        screensTotal: 0,
        cursorsMatched: 0,
        cursorsTotal: 0,
        speedLabel: report.speed.label,
    };
    for (const { metrics } of report.results) {
        totals.rngMatched += metrics.rngCalls.matched;
        totals.rngTotal += metrics.rngCalls.total;
        totals.screensMatched += metrics.screens.matched;
        totals.screensTotal += metrics.screens.total;
        totals.cursorsMatched += metrics.cursors.matched;
        totals.cursorsTotal += metrics.cursors.total;
    }
    return totals;
}

export function summarizeDevelopmentScore(stdout) {
    const totals = developmentTotals(stdout);
    if (!totals) return stdout.trimEnd();
    return [
        `${totals.passing}/${totals.sessions} sessions fully matched`,
        `RNG ${totals.rngMatched}/${totals.rngTotal}`,
        `screens ${totals.screensMatched}/${totals.screensTotal}`,
        `cursors ${totals.cursorsMatched}/${totals.cursorsTotal}`,
        `speed ${totals.speedLabel}`,
    ].join('; ');
}

// A scoring run writes no SCORE.tsv row. It ran on whatever the working tree
// held, which is usually not HEAD, so the row it used to append named a commit
// that had not produced its figures; `.agents/scoring.md` has the orchestrator
// record a row at each event instead, when the tree is committed. The score's
// verdict never depended on the row: compareScoreToBaseline() alone decides it.

const SUMMARY_PATH = new URL('../.cache/checkpoint-summary.json',
    import.meta.url);

export function checkpointSummary(results, commit, reused = null) {
    const testEntry = results.find(({ label }) => label === 'full test suite');
    const scoreEntry = results.find(
        ({ label }) => label === 'development score');
    const recordingsEntry = results.find(({ label }) => label === 'recordings corpus');
    return {
        commit,
        reuseVersion: REUSE_VERSION,
        executionCommit: reused?.executionCommit ?? commit,
        ...(reused ? { reusedFrom: join(reused.artifacts, 'summary.json') } : {}),
        timestamp: new Date().toISOString(),
        allPassed: results.every(({ passed, informational, skipped }) =>
            passed || informational || skipped),
        tests: { passed: testEntry?.passed ?? false },
        recordings: { passed: recordingsEntry?.passed ?? false,
            summary: recordingsEntry?.detail ?? '' },
        score: reused ? reused.score : scoreEntry?.stdout
            ? developmentTotals(scoreEntry.stdout)
            : null,
        results: results.map(({ stdout: _stdout, ...result }) => result),
    };
}

export function writeCheckpointSummary(results, commit, reused = null) {
    const summary = checkpointSummary(results, commit, reused);
    const dest = fileURLToPath(SUMMARY_PATH);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, JSON.stringify(summary, null, 2) + '\n');
}

function checkpointGit(args) {
    const result = spawnSync('git', args, { encoding: 'utf8' });
    if (result.error || result.status !== 0) {
        const reason = result.error?.message || result.stderr?.trim()
            || `exit status ${result.status}`;
        throw new Error(`cannot verify checkpoint checkout: git ${args.join(' ')}: ${reason}`);
    }
    return result.stdout.trim();
}

export function requireCleanCheckpointTree() {
    // Override user settings that can otherwise hide untracked inputs or
    // modifications inside the C submodule. Ignored run artifacts stay allowed.
    const status = checkpointGit(['status', '--porcelain',
        '--untracked-files=all', '--ignore-submodules=none']);
    if (status) {
        throw new Error('working tree is not clean. Coordinate with active writers'
            + ' and commit your changes before rerunning npm run checkpoint.');
    }
}

function main(args) {
    const { verbose, reuse } = parseCheckpointArgs(args);
    // Git, checks, and the summary must refer to the same worktree even when
    // the CLI is invoked by absolute path from another directory.
    process.chdir(PROJECT_ROOT);
    // A rejected or interrupted attempt must not leave an older pass usable.
    rmSync(SUMMARY_PATH, { force: true });
    const commit = checkpointGit(['rev-parse', '--verify', 'HEAD']);
    requireCleanCheckpointTree();
    const commands = checkpointCommands();
    let reused = null;
    if (reuse) {
        try {
            reused = JSON.parse(readFileSync(reuse, 'utf8'));
            if (reused.reuseVersion !== REUSE_VERSION || !reused.allPassed
                || reused.executionCommit !== reused.commit
                || executionTree(PROJECT_ROOT, reused.commit) !== executionTree(PROJECT_ROOT, commit)
                || commands.some(({ label }) => !reused.results?.some(result => result.label === label)))
                throw new Error('incomplete or changed execution evidence');
        } catch (error) {
            console.log(`Running full checkpoint: reuse unavailable (${error.message}).`);
            reused = null;
        }
    }
    const current = runCheckpointChecks(reused ? bookkeepingCommands() : commands, { verbose });
    const refreshed = new Set(current.results.map(({ label }) => label));
    const results = reused
        ? [...reused.results.filter(({ label }) => !refreshed.has(label)), ...current.results]
        : current.results;
    // Boundary checks catch persistent changes, not edits reverted between
    // observations. The worktree still needs exclusive use during validation.
    requireCleanCheckpointTree();
    if (checkpointGit(['rev-parse', '--verify', 'HEAD']) !== commit) {
        throw new Error('HEAD changed during checkpoint. Coordinate with active writers'
            + ' and rerun npm run checkpoint on the intended commit.');
    }
    writeCheckpointSummary(results, commit, reused);
    if (!current.allPassed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(`checkpoint-checks: ${error.message}`);
        process.exitCode = 1;
    }
}
