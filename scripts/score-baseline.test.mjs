import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
    classifyExample,
    compareCounts,
    compareFigures,
    compareExample,
    comparisonPassed,
    describeComparison,
    readBaseline,
    screensFromResults,
    updateSection,
    writeBaseline,
} from './score-baseline.mjs';

// Two sessions in the shape scripts/score-development.mjs emits. The ratchet
// reads only the matched screens; the totals (60, 43) and the RNG figures are
// there to show they are ignored.
const results = [
    { session: 'a.json', metrics: { screens: { matched: 26, total: 60 },
        rngCalls: { matched: 2440, total: 2640 } } },
    { session: 'b.json', metrics: { screens: { matched: 12, total: 43 } } },
];

test('the ratchet reads the matched screens of each session', () => {
    assert.deepEqual(screensFromResults(results), { 'a.json': 26, 'b.json': 12 });
    // A rename maps runner names to baseline names, as score-recordings does.
    assert.deepEqual(screensFromResults(results, (name) => `x/${name}`),
        { 'x/a.json': 26, 'x/b.json': 12 });
});

test('an equal run passes and any difference fails, in either direction', () => {
    const baseline = { 'a.json': 26, 'b.json': 12 };
    assert.ok(comparisonPassed(compareCounts({ 'a.json': 26, 'b.json': 12 }, baseline)));
    // One screen fewer in a.json is a drop; one more in b.json is a rise that
    // the baseline must record before the run can pass.
    const changed = compareCounts({ 'a.json': 25, 'b.json': 13 }, baseline);
    assert.deepEqual(changed.drops, [{ name: 'a.json', was: 26, now: 25 }]);
    assert.deepEqual(changed.rises, [{ name: 'b.json', was: 12, now: 13 }]);
    assert.equal(comparisonPassed(changed), false);
    assert.equal(describeComparison(changed),
        '1 got worse (a.json 26 -> 25); 1 improved without a raised baseline (b.json 12 -> 13)');
});

test('a name on only one side fails, and a shard compares only its own names', () => {
    const baseline = { 'a.json': 26, 'b.json': 12 };
    const result = compareCounts({ 'a.json': 26, 'c.json': 3 }, baseline);
    assert.deepEqual(result.missing, ['b.json']);
    assert.deepEqual(result.unlisted, ['c.json']);
    // A shard that replayed only a.json is complete for its own scope.
    assert.ok(comparisonPassed(compareCounts({ 'a.json': 26 }, baseline, { names: ['a.json'] })));
});

test('for failing tests a fall is the improvement', () => {
    // Three failures in t.test.mjs become two: better, but still unrecorded.
    const result = compareCounts({ 't.test.mjs': 2 }, { 't.test.mjs': 3 }, { lowerIsBetter: true });
    assert.deepEqual(result.rises, [{ name: 't.test.mjs', was: 3, now: 2 }]);
    assert.deepEqual(result.drops, []);
});

test('updating refuses a worse figure unless asked, and recordings merge by shard', () => {
    // Figures are arbitrary small counts; only their order matters.
    const figure = (screens, rng) => ({ screens, rng });
    const baseline = { example: null, sessions: { 'a.json': figure(26, 900) },
        recordings: { r1: figure(5, 50), r2: figure(7, 70) }, tests: {} };
    assert.throws(() => updateSection(baseline, 'sessions', { 'a.json': figure(26, 899) }), /would get worse/u);
    // The replay's extra fields (totals, pass) are not ratcheted.
    assert.deepEqual(updateSection(baseline, 'sessions', { 'a.json': { ...figure(25, 900), screensTotal: 40 } },
        { allowWorse: true }).sessions, { 'a.json': figure(25, 900) });
    // One shard reports r2 only; r1 keeps its figures, and a deleted r3 is pruned.
    const merged = updateSection({ ...baseline, recordings: { ...baseline.recordings, r3: figure(1, 1) } },
        'recordings', { r2: figure(9, 90) }, { keep: ['r1', 'r2'] });
    assert.deepEqual(merged.recordings, { r1: figure(5, 50), r2: figure(9, 90) });
    // A test file whose failures rise from none to one is worse.
    assert.throws(() => updateSection(baseline, 'tests', { 't.test.mjs': 1 }), /would get worse/u);
});

test('figures compare screens and PRNG calls, and every existing recording needs one', () => {
    const baseline = { 'x.c/a.session.json': { screens: 4, rng: 40 }, 'y.c/b.session.json': { screens: 2, rng: 20 } };
    const all = Object.keys(baseline);
    // Equal screens with one fewer PRNG call still fails: the state drifted.
    const drift = compareFigures({ 'x.c/a.session.json': { screens: 4, rng: 39 } }, baseline,
        { names: ['x.c/a.session.json'], all });
    assert.equal(describeComparison(drift), '1 got worse (x.c/a.session.json rng 40 -> 39)');
    // A shard that ran only a.json passes for its scope while the corpus matches.
    assert.ok(comparisonPassed(compareFigures({ 'x.c/a.session.json': { screens: 4, rng: 40 } }, baseline,
        { names: ['x.c/a.session.json'], all })));
    // A recording with no figures, or figures with no recording, fails.
    assert.deepEqual(compareFigures({}, baseline, { names: [], all: [...all, 'z.c/new.session.json'] }).unlisted,
        ['z.c/new.session.json']);
    assert.deepEqual(compareFigures({}, baseline, { names: [], all: ['x.c/a.session.json'] }).missing,
        ['y.c/b.session.json']);
});

test('the baseline file round-trips with sorted names and needs every section', (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'score-baseline-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'score-baseline.json');
    writeBaseline({ example: { adapter: 'missing', segments: 0, passed: false },
        sessions: { 'b.json': 1, 'a.json': 2 }, recordings: {}, tests: {} }, path);
    assert.deepEqual(Object.keys(readBaseline(path).sessions), ['a.json', 'b.json']);
    writeFileSync(path, JSON.stringify({ sessions: {}, recordings: {} }));
    assert.throws(() => readBaseline(path), /no "tests" section/u);
});

// The three outcomes phase2/run-example.mjs prints, abridged from its main():
// [stdout, stderr] for a missing adapter, a failure in segment 2, and a pass.
const MISSING = ['', "FAIL: Could not load ../phase2-adapter.mjs (Cannot find module '/x/phase2-adapter.mjs')\n"];
const ONE_SEGMENT = ['ok  segment 1 (new game, 12 keys)\n', 'FAIL: Screen mismatch at screen 3\n'];
const PASSED = ['ok  segment 1 (new game, 12 keys)\nok  segment 2 (new game, 4 keys)\n'
    + 'PASS: worked example succeeded (unscored sanity check).\n', ''];
// phase2-replay.mjs --example's line, with the figures it printed on 29
// November 2026 (7 of 7 screens, 2845 of 2845 PRNG calls).
const GAME = '  example game 1: screens 7/7 equal to reference.screens[0..6]; PRNG 2845/2845 equal to the start'
    + ' of reference.rng; phases prompt command\n';

test('the worked example is classified by how far it gets', () => {
    assert.deepEqual(classifyExample(...MISSING), { adapter: 'missing', segments: 0, passed: false, game1: null });
    assert.deepEqual(classifyExample(...ONE_SEGMENT, GAME), { adapter: 'present', segments: 1, passed: false,
        game1: { screens: 7, screensTotal: 7, rng: 2845, rngTotal: 2845 } });
    assert.equal(classifyExample(...PASSED, GAME).passed, true);
});

test('the worked example must equal its baseline', () => {
    const missing = classifyExample(...MISSING);
    const partial = classifyExample(...ONE_SEGMENT, GAME);
    assert.deepEqual(compareExample(missing, missing), { passed: true, detail: 'adapter missing; game 1: not replayed' });
    assert.match(compareExample(missing, partial).detail, /got worse/u);
    assert.match(compareExample(partial, missing).detail, /without a raised baseline/u);
    // One PRNG call fewer in the first game is worse even with every screen.
    const fewer = { ...partial, game1: { ...partial.game1, rng: 2844 } };
    assert.match(compareExample(fewer, partial).detail, /got worse/u);
    assert.equal(compareExample(missing, null).passed, false);
});
