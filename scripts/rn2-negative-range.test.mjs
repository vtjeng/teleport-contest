// rnd.c in the work-in-progress f08b2abe build (patchlevel.h:35
// NH_STATUS_WIP): rn2() and rnl() of x <= 0, rnd() of x <= 0, and d(n, x)
// with x < 0, n < 0 or x == 0 < n report "<call> attempted" with impossible()
// and return without a draw or a log line (rnd.c:97-101, 116-121, 157-161,
// 179-184). The game reaches rn2(-2): mkroom.c morguemon() (480) calls
// rn2(level_difficulty()), which is negative on a level of dungeon -1
// (recordings/mkroom.c/mkundead-cursed-bell-dungeon-minus-one.session.json,
// where C prints "rn2(-2) attempted" three times and logs no rn2(-2) draw).

import assert from 'node:assert/strict';
import test from 'node:test';

import { game } from '../js/gstate.js';
import { cloneIsaacContext, d, enableRngLog, getRngLog, initRng, rn2, rnd, rnl } from '../js/rng.js';
import '../js/source_steps.js';
import { takeQueuedReports } from './queued-reports.mjs';

test('a bad rnd.c argument is reported and answers without a draw', () => {
    // 41735 is an arbitrary seed: the check compares the generator before
    // and after, whatever it holds.
    initRng(41735);
    enableRngLog();
    const before = cloneIsaacContext(game.coreCtx);
    const logged = getRngLog().length;
    // Each C guard's boundary and return value: rn2() and rnl() answer 0,
    // rnd() and d() 1. -2 is morguemon()'s argument on a dungeon -1 level.
    assert.equal(rn2(-2), 0);
    assert.equal(rn2(0), 0);
    assert.equal(rnl(0), 0);
    assert.equal(rnd(0), 1);
    assert.equal(rnd(-3), 1);
    assert.equal(d(2, 0), 1);
    assert.equal(d(-1, 6), 1);
    assert.equal(d(1, -6), 1);
    assert.deepEqual(game.coreCtx, before);
    assert.equal(getRngLog().length, logged);
    assert.deepEqual(takeQueuedReports(game), [
        'rn2(-2) attempted', 'rn2(0) attempted', 'rnl(0) attempted',
        'rnd(0) attempted', 'rnd(-3) attempted', 'd(2,0) attempted',
        'd(-1,6) attempted', 'd(1,-6) attempted',
    ]);
    // d(0, 0) passes C's guard: no draw, n = 0, logged.
    assert.equal(d(0, 0), 0);
    assert.equal(getRngLog().at(-1), 'd(0,0)=0');
    assert.deepEqual(takeQueuedReports(game), []);
});
