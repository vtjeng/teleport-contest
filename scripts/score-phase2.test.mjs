import assert from 'node:assert/strict';
import test from 'node:test';

import { figuresFromReplay, parseArgs, scoredFiles, totals } from './score-phase2.mjs';

// Two lines of phase2-replay.mjs --json output, abridged to the fields read,
// then its totals line. The figures are arbitrary.
const line = (session, matched, screens, rng, passed) => JSON.stringify({ session, passed,
    rng: { matched: rng, total: 100 }, strict: { matched, screens } });
const STDOUT = [line('a.session.json', 3, 4, 90, false), line('b.session.json', 2, 2, 100, true),
    '{"totals":{}}'].join('\n');

test('figures follow the order of the files given, not the replay\'s names', () => {
    // Two recordings under different C files can share a base name.
    assert.deepEqual(figuresFromReplay(STDOUT, ['x.c/same.session.json', 'y.c/same.session.json']), {
        'x.c/same.session.json': { screens: 3, rng: 90, screensTotal: 4, rngTotal: 100, passed: false },
        'y.c/same.session.json': { screens: 2, rng: 100, screensTotal: 2, rngTotal: 100, passed: true },
    });
    // A replay that died after one session leaves the second without figures.
    assert.deepEqual(Object.keys(figuresFromReplay(line('a.session.json', 3, 4, 90, false), ['p', 'q'])), ['p']);
    assert.deepEqual(totals(figuresFromReplay(STDOUT, ['p', 'q'])), { sessions: 2, passing: 1,
        screensMatched: 5, screensTotal: 6, rngMatched: 190, rngTotal: 200 });
});

test('the fixed workload is 44 sessions, holdout ones named by directory', () => {
    const names = scoredFiles('sessions').map(([name]) => name);
    assert.equal(names.length, 44);
    assert.equal(names.filter((name) => name.startsWith('holdout/')).length, 11);
    assert.deepEqual(parseArgs(['recordings', '--shard', '2/4']), { kind: 'recordings', shard: { index: 2, count: 4 } });
    assert.throws(() => parseArgs(['sessions', '--shard', '1/2']), /usage/u);
});
