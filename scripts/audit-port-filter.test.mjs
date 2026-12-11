// Focused tests for the audited port filter (tools/synthetic/README.md,
// "Audited port filter"): the binomial interval and Horvitz-Thompson
// estimator of audit-estimate.mjs, on populations whose answers are known,
// and the sampler and C function extents of audit-sample.mjs.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    binomialNInterval, binomSf, buildRows, clopperPearson, estimate, groupMap, logBinomCdf, openLineSet, simulate, strictVerdict,
} from '../tools/synthetic/audit-estimate.mjs';
import { drawFor, functionExtents, predict, sample } from '../tools/synthetic/audit-sample.mjs';

// A naive binomial CDF in plain probabilities, independent of the log-space
// one under test; fine for the small n these tests use.
function naiveCdf(k, n, p) {
    let s = 0; let c = 1;
    for (let i = 0; i <= Math.min(k, n); i++) {
        if (i > 0) c = (c * (n - i + 1)) / i;
        s += c * p ** i * (1 - p) ** (n - i);
    }
    return s;
}
// The interval by exhaustive search over N, the definition binomialNInterval()
// bisects.
function naiveInterval(x, p, nMin, nMax, alpha) {
    const ok = [];
    for (let n = Math.max(nMin, x); n <= nMax; n++) {
        const lower = naiveCdf(x, n, p) >= alpha / 2;
        const upper = 1 - naiveCdf(x - 1, n, p) >= alpha / 2;
        if (lower && upper) ok.push(n);
    }
    return [ok[0], ok.at(-1)];
}

test('logBinomCdf and binomSf give exact small-case values', () => {
    // Binomial(4, 1/2): P(X <= 1) = (1 + 4) / 16 = 0.3125.
    assert.ok(Math.abs(Math.exp(logBinomCdf(1, 4, 0.5)) - 0.3125) < 1e-12);
    // P(X >= 2) = 1 - 0.3125 = 0.6875 for the same binomial.
    assert.ok(Math.abs(binomSf(2, 4, 0.5) - 0.6875) < 1e-12);
    // n = 20,000 and p = 0.05: (0.95)^20000 underflows a double (about
    // e^-1026), the case the log-space sum exists for. P(X <= 1500) must be
    // essentially 1, since the mean is 1,000 and the s.d. about 31.
    assert.ok(Math.exp(logBinomCdf(1500, 20000, 0.05)) > 0.999999);
});

test('binomialNInterval matches hand-worked and exhaustive answers', () => {
    // x = 0 seen at p = 0.05: the upper bound is the largest N with
    // 0.95^N >= 0.025, i.e. N <= ln 0.025 / ln 0.95 = 71.9, so 71; the
    // lower bound is the floor nMin = 0.
    assert.deepEqual(binomialNInterval(0, 0.05, 0, 1000, 0.05), [0, 71]);
    // x = 1 at p = 1/2: (1 + N) / 2^N >= 0.025 holds up to N = 8 (9/256 =
    // 0.035) and fails at 9 (10/512 = 0.0195); P(X >= 1) = 1 - 2^-N >= 0.025
    // already at N = 1.
    assert.deepEqual(binomialNInterval(1, 0.5, 0, 1000, 0.05), [1, 8]);
    // A known ceiling caps the upper bound: 10 trials at most.
    assert.deepEqual(binomialNInterval(0, 0.05, 0, 10, 0.05), [0, 10]);
    // p = 1 means every positive was seen.
    assert.deepEqual(binomialNInterval(7, 1, 7, 50, 0.05), [7, 7]);
    // A spread of small cases against exhaustive search: x from 0 to 6,
    // p from a small audit rate (0.05) to a large one (0.5), nMax 120.
    for (const p of [0.05, 0.1, 0.3, 0.5]) {
        for (let x = 0; x <= 6; x++) assert.deepEqual(binomialNInterval(x, p, x, 120, 0.05), naiveInterval(x, p, x, 120, 0.05), `x=${x} p=${p}`);
    }
});

// A family of 10 accepted candidates (pi = 1, all recorded, 4 positive by
// line, 1000 ms each) and 100 rejected ones at epsilon = 0.1, of which 10
// were recorded (2000 ms each) and 1 was positive.
function smallPopulation() {
    const rows = [];
    for (let i = 0; i < 10; i++) rows.push({ id: `a${i}`, family: 'f', predicted: true, pi: 1, selected: true, compared: true, ms: 1000, screenMs: 100, labels: { line: i < 4, fail: false, any: i < 4 }, lines: i < 4 ? [i] : [], group: null });
    for (let i = 0; i < 100; i++) {
        const selected = i < 10;
        rows.push({ id: `r${i}`, family: 'f', predicted: false, pi: 0.1, selected, compared: selected, ms: selected ? 2000 : null, screenMs: 100, labels: { line: i === 0, fail: false, any: i === 0 }, lines: i === 0 ? [99] : [], group: null });
    }
    return rows;
}

test('estimate gives the Horvitz-Thompson figures of a hand-worked population', () => {
    const c = estimate(smallPopulation()).overall;
    const line = c.labels.line;
    // A = 4 exactly (pi = 1); B estimated as 1 / 0.1 = 10.
    assert.equal(line.acceptedPositivesEst, 4);
    assert.equal(line.rejectedPositivesEst, 10);
    // Recall 4 / (4 + 10).
    assert.ok(Math.abs(line.recall - 4 / 14) < 1e-12);
    // Cost: accepted 10 x 1000 ms; rejected 10 x 2000 ms / 0.1 = 200,000 ms;
    // recorded 30,000 ms; saved 210,000 - 30,000 = 180,000 ms = 0.05 h.
    assert.ok(Math.abs(c.allCoreHours - 210000 / 3.6e6) < 1e-12);
    assert.ok(Math.abs(c.savedCoreHours - 0.05) < 1e-12);
    // 110 candidates screened in the port at 100 ms each: 11,000 ms.
    assert.ok(Math.abs(c.screenCoreHours - 11000 / 3.6e6) < 1e-12);
    // Yields: filtered 4 positives over 10,000 ms = 1,440 per core-hour;
    // unfiltered 14 over 210,000 ms = 240 per core-hour.
    assert.ok(Math.abs(line.yieldFiltered - 1440) < 1e-9);
    assert.ok(Math.abs(line.yieldUnfiltered - 240) < 1e-9);
    // The interval for B: b = 1 at p = 0.1, between 1 and 100 - 9 negatives
    // seen = 91, at the full alpha because A is exact.
    assert.deepEqual(line.rejectedPositivesInterval, naiveInterval(1, 0.1, 1, 91, 0.05));
    const [bLo, bHi] = line.rejectedPositivesInterval;
    assert.ok(Math.abs(line.recallInterval[0] - 4 / (4 + bHi)) < 1e-12);
    assert.ok(Math.abs(line.recallInterval[1] - 4 / (4 + bLo)) < 1e-12);
    // Distinct lines: 4 from accepted games; line 99 only in the audit, seen
    // once at epsilon 0.1, so m is estimated as 10 and it counts
    // 1 / (1 - 0.9^10) = 1.535.
    assert.equal(c.distinctLines.accepted, 4);
    assert.equal(c.distinctLines.auditOnly, 1);
    assert.ok(Math.abs(c.distinctLines.allApprox - (4 + 1 / (1 - 0.9 ** 10))) < 1e-12);
});

test('estimate refuses a stratum with two inclusion probabilities', () => {
    const rows = smallPopulation();
    // One rejected game at another epsilon (0.2) breaks the exact interval.
    rows[15].pi = 0.2;
    assert.throws(() => estimate(rows), /2 inclusion probabilities/u);
});

test('a game C failed to record has no label and narrows the bounds', () => {
    const rows = smallPopulation();
    // r1 was selected but its recording failed (a tool failure).
    rows[11].compared = false;
    const c = estimate(rows).overall;
    assert.equal(c.toolFailures, 1);
    // Negatives seen drop from 9 to 8 and the unknown game is left out of the
    // ceiling: 100 - 8 - 1 = 91, the same ceiling as before.
    assert.deepEqual(c.labels.line.rejectedPositivesInterval, naiveInterval(1, 0.1, 1, 91, 0.05));
});

test('repeated draws average to the census recall and the interval covers it', () => {
    // A population with known answers: 200 accepted candidates, 50 positive
    // (every fourth), and 2,000 rejected, 20 positive (every hundredth), so
    // the true recall is 50 / 70 = 0.714. Costs differ by stratum (1 s and
    // 3 s) so that the saved-cost estimate is checked against a known value.
    const rows = [];
    for (let i = 0; i < 200; i++) rows.push({ id: `a${i}`, family: 'f', predicted: true, compared: true, ms: 1000, labels: { line: i % 4 === 0, fail: false, any: i % 4 === 0 }, lines: [], group: null });
    for (let i = 0; i < 2000; i++) rows.push({ id: `r${i}`, family: 'f', predicted: false, compared: true, ms: 3000, labels: { line: i % 100 === 0, fail: false, any: i % 100 === 0 }, lines: [], group: null });
    // epsilon 0.2 gives about 4 positives per draw from the rejected stratum:
    // few enough that the interval matters, enough that recall is defined.
    // 2,000 draws put the Monte Carlo error of the mean recall near 0.003.
    const sim = simulate(rows, { epsilon: 0.2, draws: 2000, seed: 7 });
    const s = sim.find((x) => x.scope === 'overall' && x.label === 'line');
    assert.ok(Math.abs(s.trueRecall - 50 / 70) < 1e-12);
    // The ratio estimator is biased by O(1/n); 0.02 is about five times the
    // bias and Monte Carlo error together at these sizes.
    assert.ok(Math.abs(s.meanRecall - 50 / 70) < 0.02, `mean recall ${s.meanRecall}`);
    // The exact (conservative) interval should cover at least its nominal
    // 95%, less Monte Carlo slack of about 1%.
    assert.ok(s.coverage >= 0.94, `coverage ${s.coverage}`);
    // Expected unrecorded cost: 2,000 x 3 s x (1 - 0.2) = 4,800 s = 1.333 h;
    // the Horvitz-Thompson estimate is unbiased, so its mean over 2,000
    // draws is within 1%.
    assert.ok(Math.abs(s.meanSavedCoreHours - 4800 / 3600) / (4800 / 3600) < 0.01, `saved ${s.meanSavedCoreHours}`);
});

test('buildRows labels open lines against the reference and refuses another target list', () => {
    // 10 target lines; the reference ran lines 0 to 4, so 5 to 9 are open.
    const reference = openLineSet(10, [{ id: 'ref', gains: [0, 1, 2, 3, 4] }]);
    const log = [
        { id: 'g1', family: 'f', predicted: true, pi: 1, selected: true },
        { id: 'g2', family: 'f', predicted: false, pi: 0.05, selected: true },
        { id: 'g3', family: 'f', predicted: false, pi: 0.05, selected: false },
    ];
    const results = [{ id: 'g1', status: 'pass', recordMs: 10 }, { id: 'g2', status: 'fail', recordMs: 20 }];
    // g1 ran only reference lines; g2 ran line 7, which is open.
    const gains = [{ id: 'g1', gains: [1, 2] }, { id: 'g2', gains: [3, 7] }];
    const groupOf = groupMap({ groups: [{ key: 'K', category: 'rng', ids: ['g2'] }, { key: 'C', category: 'cfail', ids: ['g1'] }] });
    const rows = buildRows(log, results, { gains, referenceRun: reference, targetCount: 10, groupOf });
    assert.deepEqual(rows.map((r) => [r.labels.line, r.labels.fail, r.labels.any]), [[false, false, false], [true, true, true], [false, false, false]]);
    assert.deepEqual(rows[1].lines, [7]);
    assert.equal(rows[1].group, 'K');
    // A cfail group is a tool failure and is left out of the map.
    assert.equal(groupOf.has('g1'), false);
    // Index 12 is past a 10-line target list.
    assert.throws(() => openLineSet(10, [{ id: 'bad', gains: [12] }]), /past the 10 target lines/u);
    // --census treats every candidate as recorded with pi = 1, so g3 needs a
    // results row.
    assert.throws(() => buildRows(log, results, { census: true }), /g3 was selected/u);
});

test('phase2-replay verdicts replace a C-only run status', () => {
    // Three games recorded C-only (status 'recorded'): phase2-replay passed
    // h1, failed h2 and has no row for h3; h4 failed in C (cfail) and keeps
    // that status whatever the verdicts say.
    const log = ['h1', 'h2', 'h3', 'h4'].map((id) => ({ id, family: 'f', predicted: true, pi: 1, selected: true }));
    const results = [
        { id: 'h1', status: 'recorded', recordMs: 1 }, { id: 'h2', status: 'recorded', recordMs: 1 },
        { id: 'h3', status: 'recorded', recordMs: 1 }, { id: 'h4', status: 'cfail', recordMs: 1 },
    ];
    const verdicts = new Map([['h1', true], ['h2', false], ['h4', true]]);
    const rows = buildRows(log, results, { verdicts });
    assert.deepEqual(rows.map((r) => [r.compared, r.labels.fail]), [[true, false], [true, true], [false, false], [false, false]]);
});

test('the sampler logs pi and draws reproducibly from the seed and id', () => {
    // Two games, one predicted worthwhile; the draw is a pure function of
    // (seed, id), so it is the same in any order.
    const screen = [{ id: 'x', ms: 5, fns: [0], error: null, boundary: null, unported: [] }, { id: 'y', ms: 6, fns: [1], error: null, boundary: null, unported: ['shk.c foo'] }];
    const reasons = predict(screen, ['js/a.js:common', 'js/b.js:rare'], { rules: ['error'] });
    assert.deepEqual(reasons.get('x'), []);
    assert.deepEqual(reasons.get('y'), ['error']);
    const games = [{ id: 'x', family: 'f' }, { id: 'y', family: 'f' }];
    const log = sample(games, reasons, screen, { seed: 3, epsilon: 0.05, accept: 1 });
    assert.deepEqual(log.map((r) => r.pi), [0.05, 1]);
    assert.equal(log[1].selected, true);
    assert.equal(log[0].u, drawFor(3, 'x'));
    assert.equal(log[0].selected, drawFor(3, 'x') < 0.05);
    assert.deepEqual(sample([...games].reverse(), reasons, screen, { seed: 3 }).map((r) => r.u), [log[1].u, log[0].u]);
});

test('open-fn marks only functions of open C code that few candidates entered', () => {
    // 20 games all enter 'moveloop_core'; one also enters 'dosit'. Both C
    // functions have open lines. With max share 0.1 (2 games), only dosit
    // stays marked.
    const table = ['js/allmain.js:moveloop_core', 'js/sit.js:dosit'];
    const screen = Array.from({ length: 20 }, (_, i) => ({ id: `g${i}`, fns: i === 0 ? [0, 1] : [0], error: null, boundary: null, unported: [] }));
    const reasons = predict(screen, table, { rules: ['open-fn'], openCounts: { moveloop_core: 3, dosit: 1 }, maxShare: 0.1 });
    assert.deepEqual(reasons.get('g0'), ['open-fn:js/sit.js:dosit']);
    assert.deepEqual(reasons.get('g1'), []);
});

test('functionExtents finds NetHack-style definitions', () => {
    // Lines 1-2 are the return type and name, 3-5 the body; line 7 is a
    // prototype-like call at column 0 with no body before the next one.
    const src = ['static int', 'foo(int x)', '{', '    return x;', '}', '', 'bar(void)', '{', '}'].join('\n');
    assert.deepEqual(functionExtents(src), [{ name: 'foo', first: 2, last: 5 }, { name: 'bar', first: 7, last: 9 }]);
});

test('clopperPearson matches closed forms', () => {
    // x = 0 of n = 10: the upper bound solves (1 - p)^10 = 0.025, so
    // p = 1 - 0.025^(1/10) = 0.3085; the lower bound is 0.
    const [lo, hi] = clopperPearson(0, 10, 0.05);
    assert.equal(lo, 0);
    assert.ok(Math.abs(hi - (1 - 0.025 ** 0.1)) < 1e-9);
    // x = n = 10: the mirror image, lower = 0.025^(1/10) = 0.6915.
    const [lo2, hi2] = clopperPearson(10, 10, 0.05);
    assert.ok(Math.abs(lo2 - 0.025 ** 0.1) < 1e-9);
    assert.equal(hi2, 1);
});

test('strictVerdict ignores the frozen-decoder screen count', () => {
    // A row phase2-replay marks failed only because the frozen decoder
    // differed on 1 of 23 screens: strict screens, PRNG and frames all match.
    const row = { passed: false, errors: [], rng: { matched: 5, total: 5 }, screens: { matched: 22, total: 23 }, strict: { screens: 23, matched: 23, frames: 0, framesMatched: 0 } };
    assert.equal(strictVerdict(row), true);
    // One strict screen short (22 of 23) fails.
    assert.equal(strictVerdict({ ...row, strict: { ...row.strict, matched: 22 } }), false);
    // One PRNG call short (4 of 5) fails.
    assert.equal(strictVerdict({ ...row, rng: { matched: 4, total: 5 } }), false);
    // An engine error fails.
    assert.equal(strictVerdict({ ...row, errors: ['boom'] }), false);
});
