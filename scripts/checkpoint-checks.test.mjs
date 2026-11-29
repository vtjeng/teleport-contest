import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

import {
    summarizePlayability,
    checkpointCommands,
    bookkeepingCommands,
    compareScoreToBaseline,
    compareTestFailures,
    parseCheckpointArgs,
    runCheckpointChecks,
    summarizeDevelopmentScore,
    summarizeDuplicateSymbols,
    summarizeReviewGate,
} from './checkpoint-checks.mjs';
import { readBaseline } from './score-baseline.mjs';
import { discoverDefaultTests } from './test-suites.mjs';

test('bookkeeping checks refresh ledgers and history without replaying the game', () => {
    const commands = bookkeepingCommands();
    assert.deepEqual(commands.map(({ label }) => label),
        ['bookkeeping tests', 'review gate', 'session scan', 'end-of-input over-read']);
    // Ledger parsers validate this commit; fixture-only tests cannot do that.
    assert.ok(commands[0].args.includes('scripts/checkpoint-bookkeeping.test.mjs'));
    assert.ok(commands[0].args.includes('scripts/quality-status.test.mjs'));
    assert.equal(commands[0].args[0], '--test');
});

test('the checkpoint surfaces the review gate without gating on it', () => {
    const gate = checkpointCommands().find(
        (entry) => entry.label.startsWith('review gate'));
    // Informational: .agents/review.md schedules reviews on demand, and the
    // checkpoint only surfaces the debt, so it must not fail a checkpoint.
    assert.equal(gate.informational, true);
    assert.deepEqual(gate.args, ['scripts/quality-status.mjs', '--check']);
    // The detail is the quality report's own Review line, the one number agents
    // otherwise only see by running npm run quality themselves.
    assert.equal(
        summarizeReviewGate({
            stdout: 'Quality coverage at abc12345\n\n'
                + 'Review since 12345678: clear\n',
            status: 0,
        }).detail,
        'Review since 12345678: clear',
    );
    // Exit 1 means the gate blocks; DONE flips to FAIL on the summary line
    // while the informational flag keeps the checkpoint itself green.
    assert.equal(summarizeReviewGate({ stdout: '', status: 1 }).passed, false);
    // An unassigned js/ file blocks the gate silently unless the summary
    // names it: the quality report's own line rides along after the Review line,
    // so the worker's checkpoint states which file needs
    // `npm run quality -- assign`.
    assert.equal(
        summarizeReviewGate({
            stdout: 'Quality coverage at abc12345\n\n'
                + 'Review since 12345678: clear\n'
                + 'Unassigned js/ files: js/newfile.js\n',
            status: 1,
        }).detail,
        'Review since 12345678: clear; Unassigned js/ files: js/newfile.js',
    );
});

test('the checkpoint reports duplicate symbols without gating on them', () => {
    const index = checkpointCommands().find(
        (entry) => entry.label.startsWith('duplicate symbols'));
    // Informational: a second definition is sometimes a module-private helper
    // that genuinely differs, so a duplicate must not fail a checkpoint.
    assert.equal(index.informational, true);
    assert.deepEqual(index.args, ['run', 'check:duplicate-symbols']);
    // The detail is the index's own two summary lines. The listing stays out
    // of the checkpoint: 282 keys would bury every check around it.
    const summary = summarizeDuplicateSymbols({
        stdout: 'isweptool: js/mondata.js:219 is_weptool (function), '
            + 'js/mkobj.js:44 isWeptool (function)\n'
            + 'near-miss surface: js/dungeon.js:1271 surface_typ (function), '
            + 'js/monmove.js:613 surfaceAt (function)\n'
            + 'indexed 7199 top-level definition(s) in 144 file(s); '
            + 'duplicate symbols: 282 (98 defined only as functions '
            + 'or classes)\n'
            + 'near-miss keys: 36 (102 site(s))\n',
    });
    assert.equal(
        summary.detail,
        'indexed 7199 top-level definition(s) in 144 file(s); '
            + 'duplicate symbols: 282 (98 defined only as functions '
            + 'or classes); near-miss keys: 36 (102 site(s))',
    );
    assert.equal(summary.body, undefined);
    // An index that printed no summary line says so rather than reporting a
    // blank detail, which would read as a clean run.
    assert.match(
        summarizeDuplicateSymbols({ stdout: '' }).detail,
        /no summary line/u,
    );
});

test('checkpoint runs full, generated, static, and score', () => {
    const commands = checkpointCommands();

    assert.deepEqual(
        commands.map(({ label }) => label),
        [
            'full test suite',
            'lint',
            'generated data (check:colors)',
            'generated data (check:config-statements)',
            'generated data (check:data-base)',
            'generated data (check:dat-files)',
            'generated data (check:extcmds)',
            'generated data (check:glyph-offsets)',
            'generated data (check:help-data)',
            'generated data (check:instance-globals)',
            'generated data (check:monsters)',
            'generated data (check:nasties)',
            'generated data (check:objects)',
            'generated data (check:options)',
            'generated data (check:shtypes)',
            'generated data (check:sound-effects)',
            'generated data (check:symbols)',
            'generated data (check:themerooms)',
            'generated data (check:zero-structs)',
            'static sources (check:namespace-members)',
            'static sources (check:relative-imports)',
            'static sources (check:fixed-datetime)',
            'duplicate symbols (check:duplicate-symbols)',
            'constants vs C headers (check:constants)',
            'review gate',
            'development score',
            'worked example',
            'recordings corpus',
            'session scan',
            'end-of-input over-read',
            'browser playability',
        ],
    );
});

test('checkpoint runner finishes all checks and reports any failure', () => {
    const calls = [];
    const output = [];
    const { allPassed: passed } = runCheckpointChecks([
        { label: 'focused tests', command: 'node', args: ['focused'] },
        { label: 'full test suite', command: 'npm', args: ['test'] },
    ], {
        run(command, args) {
            calls.push([command, ...args]);
            return { status: command === 'node' ? 1 : 0 };
        },
        output: (line) => output.push(line),
    });

    assert.equal(passed, false);
    assert.deepEqual(calls, [
        ['node', 'focused'],
        ['npm', 'test'],
    ]);
    assert.equal(output.at(-2), 'FAIL  focused tests');
    assert.equal(output.at(-1), 'PASS  full test suite');
});

test('an informational check carries evidence and never fails the run', () => {
    const output = [];
    const { allPassed: passed } = runCheckpointChecks([
        { label: 'full test suite', command: 'npm', args: ['test'] },
        {
            label: 'duplicate symbols',
            command: 'node',
            args: ['check-dup'],
            capture: true,
            informational: true,
            summarize: () => ({ body: 'body text', detail: '3 duplicate(s)' }),
        },
        {
            label: 'development score',
            command: 'node',
            args: ['score'],
            capture: true,
            informational: true,
            summarize: () => ({ body: 'score body', skipped: true }),
        },
    ], {
        run: (command) => ({ status: command === 'node' ? 2 : 0, stdout: '' }),
        output: (line) => output.push(line),
    });

    // Both informational checks exited nonzero and the run still passes: they
    // carry evidence, and the suite is what decides.
    assert.equal(passed, true);
    assert.equal(output.at(-3), 'PASS  full test suite');
    // The detail rides the summary line; a skipped check says SKIP.
    assert.equal(output.at(-2), 'FAIL  duplicate symbols: 3 duplicate(s)');
    assert.equal(output.at(-1), 'SKIP  development score');
    assert.equal(output.includes('body text'), true);
});

test('development score summary keeps the checkpoint aggregates', () => {
    const stdout = [
        'human-readable scorer output',
        '__RESULTS_JSON__',
        JSON.stringify({
            speed: { label: '80+0.10/turn' },
            results: [
                {
                    passed: true,
                    metrics: {
                        rngCalls: { matched: 10, total: 10 },
                        screens: { matched: 2, total: 2 },
                        cursors: { matched: 2, total: 2 },
                    },
                },
                {
                    passed: false,
                    metrics: {
                        rngCalls: { matched: 5, total: 20 },
                        screens: { matched: 1, total: 4 },
                        cursors: { matched: 2, total: 4 },
                    },
                },
            ],
        }),
    ].join('\n');

    assert.equal(
        summarizeDevelopmentScore(stdout),
        '1/2 sessions fully matched; RNG 15/30; screens 3/6; '
            + 'cursors 4/6; speed 80+0.10/turn',
    );
});

// One scoring run's stdout, in the shape score-development.mjs prints it: a
// human-readable run, the marker, then the JSON. `sessions` maps a session
// name to its matched screens.
function scorerOutput(sessions) {
    return [
        'human-readable scorer output',
        `__RESULTS_JSON__${JSON.stringify({
            results: Object.entries(sessions).map(([session, screens]) => ({
                session, metrics: { screens: { matched: screens } },
            })),
        })}`,
    ].join('\n');
}

test('the score check passes a run equal to the committed baseline', () => {
    // Built from score-baseline.json rather than literals, so the case stays
    // honest as the baseline moves.
    const baseline = readBaseline().sessions;
    assert.equal(Object.keys(baseline).length, 44, 'the baseline holds the 44 fixed sessions');
    assert.deepEqual(compareScoreToBaseline(scorerOutput(baseline)), { passed: true });
});

// Two sessions with arbitrary matched counts; only their differences matter.
const BASELINE = { 'a.session.json': 26, 'b.session.json': 12 };

test('the score check fails a drop, an unrecorded rise, and an unscored session', () => {
    assert.deepEqual(compareScoreToBaseline(scorerOutput({ ...BASELINE, 'a.session.json': 25 }), BASELINE), {
        passed: false, detail: '1 got worse (a.session.json 26 -> 25)' });
    assert.deepEqual(compareScoreToBaseline(scorerOutput({ ...BASELINE, 'b.session.json': 13 }), BASELINE), {
        passed: false, detail: '1 improved without a raised baseline (b.session.json 12 -> 13)' });
    assert.deepEqual(compareScoreToBaseline(scorerOutput({ 'a.session.json': 26 }), BASELINE), {
        passed: false, detail: '1 in the baseline did not run (b.session.json)' });
});

test('the score check abstains when it cannot read the scorer output', () => {
    // A scoring run that never reached its marker, or printed something
    // JSON.parse refuses, carries no ratchet evidence, so the verdict falls
    // back to the scorer's own exit status.
    assert.deepEqual(compareScoreToBaseline('the scorer crashed', BASELINE), {});
    assert.deepEqual(compareScoreToBaseline('__RESULTS_JSON__ {not json', BASELINE), {});
});

test('the test check compares each covered file with its failing-test count', () => {
    // Two covered files; x.test.mjs is expected to fail twice, y.test.mjs to pass.
    const files = ['scripts/x.test.mjs', 'scripts/y.test.mjs'];
    const baseline = { 'scripts/x.test.mjs': 2 };
    assert.deepEqual(compareTestFailures({ files, failures: { 'scripts/x.test.mjs': 2 } }, baseline, files),
        { passed: true, detail: '2 failing tests in 1 of 2 files, as score-baseline.json expects' });
    // A new failure in a passing file is worse.
    assert.match(compareTestFailures({ files, failures: { 'scripts/x.test.mjs': 2, 'scripts/y.test.mjs': 1 } },
        baseline, files).detail, /1 got worse \(scripts\/y\.test\.mjs 0 -> 1\)/u);
    // A fixed test must lower the baseline before the check passes.
    assert.match(compareTestFailures({ files, failures: {} }, baseline, files).detail,
        /1 improved without a raised baseline \(scripts\/x\.test\.mjs 2 -> 0\)/u);
    // A shard that did not cover x.test.mjs does not judge it.
    assert.equal(compareTestFailures({ files: ['scripts/y.test.mjs'], failures: {} }, baseline, files).passed, true);
    // A listed file that no longer exists fails, so the list cannot go stale.
    assert.match(compareTestFailures({ files, failures: { 'scripts/x.test.mjs': 2 } },
        { ...baseline, 'scripts/gone.test.mjs': 1 }, files).detail, /did not run \(scripts\/gone\.test\.mjs\)/u);
});

test('every file the test baseline lists exists', () => {
    const existing = new Set(discoverDefaultTests());
    assert.deepEqual(Object.keys(readBaseline().tests).filter((file) => !existing.has(file)), []);
});

test('a summarize verdict decides a check the command called green', () => {
    const output = [];
    const { allPassed: passed } = runCheckpointChecks([
        {
            label: 'development score',
            command: 'node',
            args: ['score'],
            capture: true,
            summarize: () => ({ passed: false, detail: 'seedX screens 9 -> 8' }),
        },
        {
            // No verdict of its own, so the exit status decides. The scorer's
            // own status is nonzero here and the check still has to fail on
            // its own account above rather than borrowing this one.
            label: 'full test suite',
            command: 'npm',
            args: ['test'],
        },
    ], {
        run: (command) => ({ status: command === 'npm' ? 3 : 0, stdout: '' }),
        output: (line) => output.push(line),
    });

    assert.equal(passed, false);
    assert.equal(output.at(-2), 'FAIL  development score: seedX screens 9 -> 8');
    assert.equal(output.at(-1), 'FAIL  full test suite');
});

test('checkpoint parser accepts --verbose and rejects unknown options', () => {
    assert.deepEqual(parseCheckpointArgs([]), { verbose: false });
    assert.deepEqual(parseCheckpointArgs(['--verbose']), { verbose: true });
    assert.throws(
        () => parseCheckpointArgs(['--wat']),
        /unknown checkpoint option/,
    );
});

test('quiet mode suppresses passing output and tails failures', (t) => {
    const output = [];
    const failStdout = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const { allPassed: passed, results } = runCheckpointChecks([
        { label: 'full test suite', command: 'npm', args: ['test'] },
        { label: 'static check', command: 'node', args: ['check'] },
    ], {
        run(command, args, opts) {
            // quiet mode always passes encoding: 'utf8'
            assert.equal(opts?.encoding, 'utf8');
            // The full reporter stream is larger than spawnSync's default
            // buffer, so quiet capture must retain enough output to reach the
            // test runner's final summary.
            assert.equal(opts?.maxBuffer, 64 * 1024 * 1024);
            return {
                status: command === 'node' ? 1 : 0,
                stdout: command === 'node' ? failStdout : 'all good',
                stderr: '',
            };
        },
        output: (line) => output.push(line),
        verbose: false,
    });
    for (const result of results) {
        if (result.logPath)
            t.after(() => rmSync(dirname(result.logPath), { recursive: true, force: true }));
    }

    assert.equal(passed, false);
    // Passing check: no stdout dumped
    assert.equal(output.includes('all good'), false);
    // Failing check: last 20 lines shown, full output written to file
    assert.ok(output.some((line) => line.includes('lines written to')));
    assert.ok(output.some((line) => line.includes('line 49')));
});

test('checkpoint runs keep distinct failure logs with their complete output', (t) => {
    const directories = new Set();
    t.after(() => {
        for (const directory of directories)
            rmSync(directory, { recursive: true, force: true });
    });
    // Both runs use identical check labels, as concurrent worktrees do. Each
    // run has two failures to confirm its checks share one unique directory.
    const checks = [
        { label: 'first check', command: 'first', args: [] },
        { label: 'second check', command: 'second', args: [] },
    ];
    const runs = ['earlier run', 'later run'].map((name) => {
        const output = [];
        const { results, allPassed } = runCheckpointChecks(checks, {
            run: (command) => ({
                status: 1, stdout: `${name}: ${command} stdout`,
                stderr: `${name}: ${command} stderr`,
            }),
            output: (line) => output.push(line),
        });
        for (const result of results) directories.add(dirname(result.logPath));
        assert.equal(allPassed, false);
        assert.equal(dirname(results[0].logPath), dirname(results[1].logPath));
        assert.match(basename(dirname(results[0].logPath)), /^teleport-checkpoint-/u);
        // Failure paths stay on the final summary lines, including for short
        // outputs, so reading only the checkpoint tail still finds the logs.
        for (const [index, result] of results.entries()) {
            assert.ok(output.slice(-results.length)[index].includes(result.logPath));
        }
        return { name, results };
    });
    assert.notEqual(runs[0].results[0].logPath, runs[1].results[0].logPath);
    assert.notEqual(dirname(runs[0].results[0].logPath), dirname(runs[1].results[0].logPath));
    // Read after both runs finish: an overwrite would replace the earlier
    // run's exact stdout and stderr with the later run's diagnostics.
    for (const { name, results } of runs) {
        for (const [index, { logPath }] of results.entries()) {
            const command = checks[index].command;
            assert.equal(readFileSync(logPath, 'utf8'),
                `${name}: ${command} stdout\n${name}: ${command} stderr\n`);
        }
    }
});

test('hosted failure artifacts retain assertions outside the displayed tail', (t) => {
    const artifact = mkdtempSync(join(tmpdir(), 'teleport-hosted-log-test-'));
    t.after(() => rmSync(artifact, { recursive: true, force: true }));
    const directory = join(artifact, 'tests-1'); // Match one uploaded stage directory.
    // Put the diagnostic before more than the runner's twenty displayed tail lines.
    const diagnostic = 'AssertionError: expected source-correct saddle knowledge';
    const lines = Array.from({ length: 30 }, (_, index) => `following output ${index}`);
    const displayed = [];
    const { results, allPassed } = runCheckpointChecks([
        { label: 'test shard 1/4', command: process.execPath, args: ['-e',
            `console.log(${JSON.stringify(diagnostic)}); console.log(${JSON.stringify(lines.join('\n'))}); process.exit(1);`] },
    ], { failureLogDirectory: directory, output: line => displayed.push(line) });
    assert.equal(allPassed, false);
    assert.ok(!displayed.join('\n').includes(diagnostic));
    assert.equal(dirname(results[0].logPath), directory);
    const retained = readFileSync(results[0].logPath, 'utf8');
    assert.ok(retained.includes(diagnostic));
    assert.ok(retained.includes(lines.at(-1)));
});

// The verdict layout below is what frozen/playability_runner.mjs prints; the
// values are arbitrary except `playable`, `failures` and the FAIL line, which
// select the branch each case checks.
test('browser playability passes only on a playable verdict', () => {
    const stdout = (playable, failures) => `__PLAYABILITY_JSON__\n${JSON.stringify({
        sessions: 43 + failures, failures, overall_ms_per_move: 2.3, playable,
    })}\n`;
    assert.deepEqual(summarizePlayability({ status: 0, stdout: stdout(true, 0), stderr: '' }),
        { passed: true, detail: 'playable: 43 sessions, 0 failed, 2.3 ms per key' });
    const failed = summarizePlayability({
        status: 0,
        stdout: stdout(false, 1),
        stderr: '  FAIL: seed0361-archeologist-tour.session.json — game refused input\n',
    });
    assert.equal(failed.passed, false);
    assert.match(failed.detail, /^NOT playable: 44 sessions, 1 failed, .*FAIL: seed0361-archeologist-tour/u);
    // A runner that crashed before printing its verdict fails the check.
    assert.deepEqual(summarizePlayability({ status: 1, stdout: '', stderr: 'boom' }),
        { passed: false, detail: 'no playability verdict' });
});
