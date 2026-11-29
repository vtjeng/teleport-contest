// Focused tests for do.c doup() and the ascending arm of goto_level(). These
// tests cover the guards that refuse ascent, the successful ascending path
// through a previously visited level, and the transit message.
//
// The recorded evidence is the fresh differential in scripts/run-ascend.mjs
// (a hero descends, then ascends back to D:1) and the development session
// seed0007-rogue-snake-swamp, whose step 68 types '<' on D:2.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    ECMD_OK,
    ECMD_TIME,
    FLYING,
    LFILE_EXISTS,
    MAX_NUM_WORMS,
    TT_PIT,
    TT_NONE,
} from '../js/const.js';
import { doup } from '../js/do.js';
import { ledger_no, level_info } from '../js/dungeon.js';
import { game } from '../js/gstate.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { AD_DGST, AT_ENGL, AT_HUGS } from '../js/monsters.js';
import { stairway_add, stairway_at } from '../js/stairs.js';
import { clearTtyMessageWindow } from '../js/tty_message.js';
import { loadDescendRefusalRecipe } from './run-descend-refusal.mjs';
import { readFileSync } from 'node:fs';

const SAVE_C = readFileSync(
    new URL('../nethack-c/upstream/src/save.c', import.meta.url), 'utf8');
const RESTORE_C = readFileSync(
    new URL('../nethack-c/upstream/src/restore.c', import.meta.url), 'utf8');

// gt.toplines, which pline.c writes whether or not the row has been repainted.
function toplines(state) {
    return state._ttyToplines ?? '';
}

// Locate a matrix segment by the keys it types: same utility as dodown.test.mjs.
function segmentFor(moves) {
    const found = loadDescendRefusalRecipe().segments.find(
        (segment) => segment.moves === moves,
    );
    assert.ok(found, `the matrix contains a segment typing ${moves}`);
    return found;
}

// Replay a prefix of the descend-refusal matrix segment and return game state.
// The hero starts on the up staircase, so an empty moves prefix leaves the
// hero on the upstair.
async function ascendTo(moves) {
    await runSegment({ ...segmentFor('h>..'), moves });
    return game;
}

// Drop the current message so the next pline() starts a fresh top line.
function quiet(state) {
    clearTtyMessageWindow(state);
    state._ttyToplines = '';
}

test('doup() refuses when the hero is not on an up staircase', async () => {
    // do.c:1313-1315. The hero walks one step east off the up staircase, so
    // stairway_at() answers null. The refusal is "You can't go up here."
    const state = await ascendTo('h');
    quiet(state);
    const stway = stairway_at(state.u.ux, state.u.uy, state);
    assert.equal(stway, null, 'no stairway under the hero after moving east');

    assert.equal(await doup(state), ECMD_OK);
    assert.equal(toplines(state), "You can't go up here.");
});

test('doup() refuses when the stairway under the hero is a downstair',
    async () => {
    // do.c:1313, the (stway && !stway->up) branch. The hero is on the up
    // staircase at game start; add a downstair at the same position. Because
    // stairway_add prepends, stairway_at returns the downstair first.
    const state = await ascendTo('h');
    quiet(state);
    stairway_add(state.u.ux, state.u.uy, false, false, {
        dnum: state.u.uz.dnum,
        dlevel: state.u.uz.dlevel + 1,
    });

    assert.equal(await doup(state), ECMD_OK);
    assert.equal(toplines(state), "You can't go up here.");
});

test('doup() calls climb_pit when the hero is in a pit', async () => {
    // do.c:1308-1311. A timer of one takes the expiry arm after climb_pit's
    // unconditional rn2(2) boulder check, so this normal human escapes.
    const state = await ascendTo('');
    quiet(state);
    state.u.utrap = 1;
    state.u.utraptype = TT_PIT;

    assert.equal(await doup(state), ECMD_TIME);
    assert.equal(state.u.utrap, 0);
    assert.equal(state.u.utraptype, TT_NONE);
    assert.equal(state.vision_full_recalc, 1);
    assert.equal(toplines(state), 'You crawl to the edge of the pit.');
    assert.equal(state.unported.has('trap.c climb_pit'), false);
});

test('doup() preserves the lowercase flying escape verb', async () => {
    // trap.c:climb_pit checks Flying before timer expiry. Three keeps the
    // timer nonzero; intrinsic one activates Flying without other properties.
    // hack.c:u_locomotion preserves lowercase, as does pline.c:You.
    // reset_utrap clears the timer and changes its type to TT_NONE.
    const state = await ascendTo('');
    quiet(state);
    state.u.utrap = 3;
    state.u.utraptype = TT_PIT;
    state.u.uprops[FLYING] ??= {};
    state.u.uprops[FLYING].intrinsic = 1;

    assert.equal(await doup(state), ECMD_TIME);
    assert.equal(toplines(state), 'You fly from the pit.');
    assert.equal(state.u.utrap, 0);
    assert.equal(state.u.utraptype, TT_NONE);
});

test('doup() refuses when the hero is stuck', async () => {
    // do.c:1321-1322. u_stuck_cannot_go("up") refuses a held hero. Fabricated
    // because no ported path writes u.ustuck for the hero.
    const state = await ascendTo('');
    quiet(state);
    state.u.ustuck = { data: state.youmonst.data };

    assert.equal(await doup(state), ECMD_TIME);
    assert.equal(toplines(state), 'You are being held, and cannot go up.');
});

test('doup() distinguishes swallowed from engulfed holders', async () => {
    for (const [attacks, condition] of [
        [[{ aatyp: AT_ENGL, adtyp: AD_DGST }], 'swallowed'],
        [[], 'engulfed'],
    ]) {
        const state = await ascendTo('');
        quiet(state);
        state.u.uswallow = 1;
        state.u.ustuck = {
            data: { ...state.youmonst.data, mattk: attacks },
        };

        assert.equal(await doup(state), ECMD_TIME);
        assert.equal(
            toplines(state), `You are ${condition}, and cannot go up.`,
        );
    }
});

test('doup() releases a holder when the hero can stick to it', async () => {
    const state = await ascendTo('');
    quiet(state);
    const holder = { data: state.youmonst.data };
    state.u.ustuck = holder;
    state.youmonst.data = {
        ...state.youmonst.data,
        mattk: [{ aatyp: AT_HUGS, adtyp: 0 }],
    };
    state.iflags.debug_fuzzer = 1;

    assert.equal(await doup(state), ECMD_OK);
    assert.equal(state.u.ustuck, null);
    assert.match(toplines(state), /^You release /u);
});

// near_capacity() and next_to_u() are shared with dodown and are tested
// through integration recordings. The overloaded guard (do.c:1324-1328) and
// the "held back by pet" guard (do.c:1336-1338) use the same helpers and
// are difficult to exercise in isolation without triggering goto_level's
// full flow. next_to_u() checks leashed monsters, not tame distance.

test('doup() declines the D:1 escape prompt by default', async () => {
    // do.c:1330-1335. y_n() defaults to n; the prompt is still shown.
    const state = await ascendTo('');
    quiet(state);
    // The hero starts on D:1, which IS ledger 1.
    assert.equal(ledger_no(state.u.uz, state), 1);

    state.nhDisplay.pushKey('n'.charCodeAt(0));
    assert.equal(await doup(state), ECMD_OK);
    assert.equal(
        toplines(state),
        'Beware, there will be no return!  Still climb? [yn] (n) n',
    );
});

test('doup() skips the D:1 escape prompt under the debug fuzzer', async () => {
    const state = await ascendTo('');
    quiet(state);
    state.iflags.debug_fuzzer = 1;

    assert.equal(await doup(state), ECMD_OK);
    assert.equal(toplines(state), '');
});


test('doup() sets DIR_UP through set_move_cmd before anything else',
    async () => {
    // do.c:1302. set_move_cmd(DIR_UP, 0) sets u.dz = -1, u.dx = 0, u.dy = 0.
    // This happens before any guard, so it fires even when doup refuses.
    const state = await ascendTo('h');
    quiet(state);
    // The hero is off the staircase, so doup refuses. But set_move_cmd runs.
    await doup(state);
    assert.equal(state.u.dz, -1);
    assert.equal(state.u.dx, 0);
    assert.equal(state.u.dy, 0);
});

test('doup() reports when the steed is immobile', async () => {
    // do.c:1317-1318 and steed.c:876-895. The C message names the steed.
    const state = await ascendTo('');
    quiet(state);
    state.u.uz.dlevel = 2; // avoid ledger_no == 1

    state.u.usteed = { msleeping: 1, mcanmove: 1, meating: 0,
        data: state.youmonst.data };

    assert.equal(await doup(state), ECMD_OK);
    assert.match(toplines(state), /won't move!/u);
});

// save.c savemonchn() (865-866) and save_adjust_levelflags() write a pet's
// droptime and hungrytime and the level's stasis_until relative to the turn
// the level is left; restore.c restmon() (355-356) and
// rest_adjust_levelflags() add the turn it is read back. A pet left behind
// therefore grows no hungrier while the hero is away.
test('a level left and reloaded keeps pet and stasis times relative',
    async () => {
        const { savelev } = await import('../js/save.js');
        const { getlev } = await import('../js/restore.js');
        assert.match(SAVE_C, /moves_to_relative_time\(&EDOG\(mtmp\)->hungrytime\);/u);
        assert.match(RESTORE_C, /relative_time_to_moves\(&EDOG\(mtmp\)->hungrytime\);/u);

        const state = await ascendTo('');
        quiet(state);
        const ledger = ledger_no(state.u.uz, state);
        const monster = state.level.monlist;
        assert.ok(monster, 'the start level has a monster to carry an edog');
        // Arbitrary times a little after the current turn, as a pet that
        // just dropped something and ate would hold.
        const leftAt = state.moves;
        monster.mextra = {
            ...(monster.mextra ?? {}),
            edog: { droptime: leftAt - 3, hungrytime: leftAt + 900 },
        };
        state.level.flags.stasis_until = leftAt + 5;

        savelev(ledger, state);
        // 200 turns away; below every hunger and tameness threshold that
        // mon_catchup_elapsed_time() checks, so only the shift is observed.
        state.moves = leftAt + 200;
        state.level = null;
        await getlev(ledger, state);

        assert.equal(monster.mextra.edog.droptime, leftAt - 3 + 200);
        // f08b2abe getlev() takes the 200 elapsed turns back off hungrytime.
        assert.match(RESTORE_C, /EDOG\(mtmp\)->hungrytime -= elapsed;/u);
        assert.equal(monster.mextra.edog.hungrytime, leftAt + 900);
        // f08b2abe rest_adjust_levelflags() subtracts elapsed too, so
        // stasis_until keeps its absolute turn.
        assert.match(RESTORE_C, /stasis_until -= elapsed;/u);
        assert.equal(state.level.flags.stasis_until, leftAt + 5);
    });

test('savelev() captures level state and getlev() restores it', async () => {
    // save.c savelev() and restore.c getlev(). Verify that the level snapshot
    // round-trips through save and restore.
    const { savelev } = await import('../js/save.js');
    const { getlev } = await import('../js/restore.js');

    const state = await ascendTo('');
    quiet(state);

    const ledger = ledger_no(state.u.uz, state);
    const originalLevel = state.level;
    const originalStairs = state.stairs;
    const originalMoves = state.moves;
    state.level.worms = Array(MAX_NUM_WORMS).fill(null);
    const worm = {
        wormno: 1,
        mx: 10,
        my: 8,
        mhp: 12,
        mhpmax: 12,
        m_lev: 3,
    };
    const wormSlot = {
        // restore.c:getlev() restores the level-local JS record as saved;
        // C's rest_worm() restores this chain and wgrowtime before occupancy.
        segments: [
            { x: 8, y: 8 },
            { x: 9, y: 8 },
            { x: 10, y: 8 },
        ],
        growtime: 37,
    };
    state.level.worms[1] = wormSlot;
    for (const segment of wormSlot.segments)
        state.level.monsters[segment.x][segment.y] = worm;

    // Save the level.
    savelev(ledger, state);

    // Verify the snapshot was created.
    assert.ok(state._savedLevels?.[ledger], 'snapshot exists after savelev');
    assert.equal(
        state._savedLevels[ledger].omoves, originalMoves,
        // omoves records the turn counter at save time so getlev() can compute
        // elapsed time for monster catch-up.
        'omoves captures the current turn counter',
    );
    assert.ok(
        level_info(ledger, state).flags & LFILE_EXISTS,
        // LFILE_EXISTS is the flag goto_level() reads to decide between
        // mklev() (new level) and getlev() (restore).
        'LFILE_EXISTS is set after saving',
    );

    // Overwrite the live level to prove getlev() restores from the snapshot.
    state.level = null;
    state.stairs = null;

    // Restore the level.
    await getlev(ledger, state);

    assert.equal(state.level, originalLevel,
        'getlev restores the same level object');
    assert.equal(state.level.worms[1], wormSlot,
        'getlev restores the saved worm slot without recreating its records');
    assert.deepEqual(state.level.worms[1].segments, [
        { x: 8, y: 8 },
        { x: 9, y: 8 },
        { x: 10, y: 8 },
    ], 'getlev retains the saved tail-to-head coordinates');
    assert.equal(state.level.worms[1].growtime, 37,
        'getlev retains the saved C wgrowtime value');
    for (const segment of wormSlot.segments) {
        assert.equal(state.level.monsters[segment.x][segment.y], worm,
            'getlev retains the occupancy grid saved with the worm records');
    }
    // restore.c rest_stairs() re-adds each saved stairway, head first, with
    // stairway_add(), which pushes onto the head, and f08b2abe then reverses
    // the chain once, so it keeps the saved order. recordings/restore.c/
    // restored-stairs-order-mongen-fallback.session.json shows the order
    // reaching makemon_rnd_goodpos()'s stair fallback.
    const stairPositions = (head) => {
        const positions = [];
        for (let stway = head; stway; stway = stway.next)
            positions.push([stway.sx, stway.sy]);
        return positions;
    };
    assert.deepEqual(stairPositions(state.stairs),
        stairPositions(originalStairs),
        'getlev restores the stairs chain in its saved order');
    // The snapshot should be deleted after restore.
    assert.equal(state._savedLevels?.[ledger], undefined,
        'the snapshot is consumed (deleted) after restore');
});
