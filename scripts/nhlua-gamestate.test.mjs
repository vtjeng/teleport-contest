// nhlua.c nhl_gamestate() memcpy()s struct you to gg.gmst_ubak on entering
// the tutorial and back on leaving it. A memcpy copies u.ustuck and
// u.usteed (you.h:492-493, struct monst pointers) as pointers: the saved
// hero names the same monster the live one did, wherever that monster is
// later. Livesnap writes those members as references to the monster
// (FIELDS.md 11.6 TutorialSuspension hero, 5.1 swallowing.stuckTo and
// riding.steed), so a copy of the monster would be written as an entity
// that no part owns.

import assert from 'node:assert/strict';
import test from 'node:test';

import { game, resetGame } from '../js/gstate.js';
import { nhl_gamestate } from '../js/nhlua.js';
import { initUnported } from '../js/unported.js';

test('nhl_gamestate keeps u.ustuck and u.usteed as the same monsters', async () => {
    resetGame();
    initUnported();
    // Two stand-in monsters; only their identity matters here. m_id 14
    // and 15 are arbitrary distinct ids.
    const grabber = { m_id: 14, nmon: null };
    const steed = { m_id: 15, nmon: null };
    // A hero with only what nhl_gamestate() and init_uhunger() read: hit
    // points 10 (any value), hunger state 1 (NOT_HUNGRY, so no status
    // redraw), no lowered strength, and the tutorial's level (dnum 8).
    game.u = { uhp: 10, uhs: 1, atemp: [0, 0, 0, 0, 0, 0], uz: { dnum: 8, dlevel: 1 },
        uz0: { dnum: 0, dlevel: 1 }, ustuck: grabber, usteed: steed };
    game.invent = null;

    await nhl_gamestate(false, game);
    assert.equal(game.gmst_ubak.ustuck, grabber, 'saved u.ustuck is the grabber itself');
    assert.equal(game.gmst_ubak.usteed, steed, 'saved u.usteed is the steed itself');
    // The saved hero is still a copy: changing the live hero leaves it.
    game.u.ustuck = null;
    game.u.uhp = game.gmst_ubak.uhp + 1;
    assert.equal(game.gmst_ubak.ustuck, grabber);
    assert.notEqual(game.gmst_ubak.uhp, game.u.uhp);

    await nhl_gamestate(true, game);
    assert.equal(game.u.ustuck, grabber, 'restored u.ustuck is the grabber itself');
    assert.equal(game.u.usteed, steed, 'restored u.usteed is the steed itself');
});
