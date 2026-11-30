// rnd.c rn2(), rnl(), rnd() and d() at the Phase II reference commit are a
// development build's (patchlevel.h:35 NH_STATUS_WIP): a range they cannot
// draw from is impossible("rn2(%d) attempted") and answers 0 (rnd() and d()
// answer 1) without a draw. The game reaches it: mkroom.c morguemon() (480)
// calls rn2(level_difficulty()), which is negative on a level of dungeon -1
// (recordings/mkroom.c/mkundead-cursed-bell-dungeon-minus-one.session.json
// shows "rn2(-2) attempted"), and mkmaze.c fixup_special()'s somex() asks
// rn2(0) of a Medusa level with no rooms
// (recordings/synthetic/level-loading-g01046.session.json).

import assert from 'node:assert/strict';
import test from 'node:test';

import { game } from '../js/gstate.js';
import { isaac64_next_uint64 } from '../js/isaac64.js';
// Installs sync_impossible() as rng.js's reporter, as every game loads it.
import '../js/source_steps.js';
import {
    cloneIsaacContext, d, enableRngLog, getRngLog, initRng, rn2, rnd, rnl,
} from '../js/rng.js';

test('a range rnd.c cannot draw from is reported and draws nothing', () => {
    // 41735 is an arbitrary seed: the check compares the next raw ISAAC64
    // value before and after the calls, whatever that value is.
    initRng(41735);
    enableRngLog();
    game._glyphUpdateNotices = [];
    const next = isaac64_next_uint64(cloneIsaacContext(game.coreCtx));
    // rn2(-2) is morguemon()'s; 0 is fixup_special()'s; rnd(0), rnl(-1)
    // and d(1,0) are the other guarded forms, with their answers.
    assert.equal(rn2(-2), 0);
    assert.equal(rn2(0), 0);
    assert.equal(rnd(0), 1);
    assert.equal(rnl(-1), 0);
    assert.equal(d(1, 0), 1);
    // d(0,0) is not guarded (rnd.c: x == 0 && n != 0): it is 0 dice.
    assert.equal(d(0, 0), 0);
    assert.equal(isaac64_next_uint64(cloneIsaacContext(game.coreCtx)), next);
    assert.deepEqual(getRngLog(), ['d(0,0)=0']);
    assert.deepEqual(game._glyphUpdateNotices.map((notice) => notice.message), [
        'rn2(-2) attempted', 'rn2(0) attempted', 'rnd(0) attempted',
        'rnl(-1) attempted', 'd(1,0) attempted',
    ]);
});
