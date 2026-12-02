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

// Fixed sessions for the Livesnap and undo checks, which take about 17
// times as long per session as a replay: small ones that between them
// change level, save and restore across segments, rebind keys, ride and
// hallucinate. Both checks over all 44 sessions take about 17 CPU minutes.
const PHASE2_SAMPLE_SESSIONS = [
    'sessions/seed0015-valk-level2-pit-dog-wait.session.json',
    'sessions/holdout/seed0700-samurai-explore-descend.session.json',
    'sessions/seed0013-friday13-save-then-fullmoon-restore.session.json',
    'sessions/seed2600-wizard-custom-binds.session.json',
    'sessions/seed0383-wizard-hallucinate.session.json',
    'sessions/seed0104-knight-ride-combat.session.json',
];

// The default test suite emits more than Node's 1 MiB spawnSync capture
// buffer.  Keep the complete reporter stream so the wrapper can reach its
// final exit status and summary instead of failing with an incomplete log.
const CHECKPOINT_CAPTURE_MAX_BUFFER = 64 * 1024 * 1024;

// A check whose script prints its verdict as its last line and exits 1 on a
// failure.
export function summarizeLastLine(result) {
    return { passed: result.status === 0, detail: result.stdout.trim().split('\n').at(-1) ?? '' };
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
    // Phase II's judge runs the committed js/terminal.js, js/storage.js and
    // js/isaac64.js; frozen/score.sh overwrites them with frozen/'s copies.
    // See scripts/check-fixed-js.mjs.
    commands.push({
        label: 'static sources (check:fixed-js)',
        group: 'sources',
        command: 'npm',
        args: ['run', 'check:fixed-js'],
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
    // The Phase II ratchet (scripts/score-baseline.mjs): every fixed session
    // and recording replayed through phase2-adapter.mjs and the committed
    // js/ files by scripts/phase2-replay.mjs, which compares observations as
    // the Phase II judge does.
    commands.push({
        label: 'fixed sessions',
        group: 'score',
        command: process.execPath,
        args: ['scripts/score-phase2.mjs', 'sessions'],
        capture: true,
        summarize: summarizeLastLine,
    });
    // phase2/run-example.mjs and the replayed first game, ratcheted on how
    // far they get.
    commands.push({
        label: 'worked example',
        group: 'score',
        command: process.execPath,
        args: ['scripts/check-example.mjs'],
        capture: true,
        summarize: summarizeLastLine,
    });
    // The judge runs ordinary and Quendor games and Livesnap imports one
    // after another in one process; each must play as in a fresh process.
    commands.push({
        label: 'in-process isolation',
        group: 'score',
        command: process.execPath,
        args: ['scripts/phase2-isolation.mjs'],
        capture: true,
        summarize: summarizeLastLine,
    });
    // Livesnap export, import and continuation at every command boundary of
    // the worked example's two games, and at sampled boundaries of
    // PHASE2_SAMPLE_SESSIONS, whose imports get the config and the empty
    // storage the judge gives an import (phase2/README.md, "Launch config").
    commands.push({
        label: 'Livesnap round trips (worked example)',
        group: 'score',
        command: process.execPath,
        args: ['scripts/livesnap-roundtrip.mjs', '--kit', '--every=1', '--strip'],
        capture: true,
        summarize: summarizeLastLine,
    });
    commands.push({
        label: 'Livesnap round trips (sample sessions)',
        group: 'score',
        command: process.execPath,
        args: ['scripts/livesnap-roundtrip.mjs', '--strip', '--judge-config', '--empty-storage',
            '--every=25', '--keys=25', ...PHASE2_SAMPLE_SESSIONS],
        capture: true,
        summarize: summarizeLastLine,
    });
    // Undo and redo put the state back exactly, at up to three pairs of
    // boundaries in each sample session.
    commands.push({
        label: 'undo exactness (sample sessions)',
        group: 'score',
        command: process.execPath,
        args: ['scripts/undo-exactness.mjs', ...PHASE2_SAMPLE_SESSIONS],
        capture: true,
        summarize: summarizeLastLine,
    });
    // The recordings corpus: recipes recorded with the C program and
    // committed under recordings/, ratcheted per recording.
    commands.push({
        label: 'recordings corpus',
        group: 'recordings',
        command: process.execPath,
        args: ['scripts/score-phase2.mjs', 'recordings'],
        capture: true,
        summarize: summarizeLastLine,
    });
    return commands;
}

// The serial checkpoint and hosted jobs use the same checks and verdicts.
// Preserve each group's order.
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
    ...commands.filter(({ label }) => label === 'review gate')];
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
        if (label === 'fixed sessions' && capture) entry.stdout = result.stdout;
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

/** The totals scripts/score-phase2.mjs prints after __PHASE2_TOTALS__. */
export function phase2Totals(stdout) {
    const match = /^__PHASE2_TOTALS__(.*)$/mu.exec(stdout ?? '');
    if (!match) return null;
    try {
        return JSON.parse(match[1]);
    } catch {
        return null;
    }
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
        ({ label }) => label === 'fixed sessions');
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
            ? phase2Totals(scoreEntry.stdout)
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
