// Scripted Quendor games, one interaction each, checked against what the
// module's source says should happen (phase2/extensions/quendor/levels/):
// the lines it prints, the api.state values it sets and the squares it
// changes. No C game records the extension, so the source is the
// reference. Each game is the worked example's Quendor game (seed 2026, a
// debug-mode Valkyrie), taken to its level by ^V (scripts/quendor-play.mjs).
//
// Squares are absolute map squares. Every Quendor map is placed at x = 1,
// so a map row's character at index i is square x = i + 1.

import assert from 'node:assert/strict';
import test from 'node:test';

import { DOOR } from '../js/const.js';
import { QuendorGame } from './quendor-play.mjs';

// A game on `level`, with `body` run on it; the game must end with no
// engine error.
async function play(level, body) {
    const g = await QuendorGame.start(level);
    try {
        g.messages();
        await body(g);
        assert.equal(g.error, null, g.error?.stack);
    } finally {
        await g.close();
    }
}

const OBJECTS_AT = (g, x, y) => {
    const pile = [];
    for (let obj = g.game.level.objects[x][y]; obj; obj = obj.nexthere) pile.push(obj);
    return pile;
};

// ── Level 2, the quarry (levels/quarry.mjs) ──

// The golden tree stands at (26, 17).
test('quarry: kicking the golden tree drops the locked egg artifact', () => play('quarry', async (g) => {
    await g.place(26, 16);
    await g.keys('\x04j');
    await g.settle();
    // quarry.mjs onKick(): hero_kick refuses the native kick.
    assert.match(g.messages(), /A jewel-encrusted egg tumbles from the golden branches and lands at your feet!/);
    assert.equal(g.state.quarry_egg_dropped, true);
    assert.equal(g.state.egg_home, 'quarry-floor');
    assert.equal(g.state.clockwork_form, 'egg');
    // api.createObject with the artifact, then api.setLock(..., 'locked').
    const [egg] = OBJECTS_AT(g, 26, 16).filter((o) => o.o_id === g.state.clockwork_oid);
    assert.ok(egg?.oartifact, 'the egg is the module artifact');
    assert.equal(egg.olocked, 1);
}));

test('quarry: climbing the tree drops the egg, then climbing again is refused', () => play('quarry', async (g) => {
    await g.place(26, 18);
    await g.keys('<');
    await g.settle();
    // quarry.mjs onClimb(): hero_climb answers false.
    assert.match(g.messages(), /You grab the golden branches\.\nA jewel-encrusted egg drops out of the tree and lands at your feet!/);
    await g.keys('<');
    await g.settle();
    assert.match(g.messages(), /You can't go up here\./);
}));

test('quarry: stepping beside the tree notices the glint', () => play('quarry', async (g) => {
    await g.place(26, 16);
    await g.keys('j');
    await g.settle();
    // quarry.mjs hero_step and its map description.
    assert.match(g.messages(), /Here stands a tall tree with low branches and golden foliage\.\nYou notice a glint of color in the golden branches above\./);
    assert.equal(g.state.quarry_tree_noticed, true);
}));

// The seam is the secret door at (41, 19).
test('quarry: resting beside the seam finds the passage', () => play('quarry', async (g) => {
    await g.place(40, 19);
    await g.keys('.');
    await g.settle();
    // end_turn, then api.map.setStructure(41, 19, 'closed door').
    assert.match(g.messages(), /You notice a narrow seam in the quarry wall\./);
    assert.equal(g.state.quarry_passage_found, true);
    assert.equal(g.game.level.at(41, 19).typ, DOOR);
}));

// ── Level 3, Flood Control Dam #3 (levels/reservoir.mjs, raft.mjs) ──

// The console's six buttons are (36..41, 18); the yellow one powers it.
test('dam: the yellow button powers the console and shows the vista', () => play('flood-dam-3', async (g) => {
    const yellow = [1, 2, 3, 4, 5, 6].find((i) => g.state[`dam_button_${i}`] === 'yellow');
    await g.place(35 + yellow, 19);
    await g.keys('ky');
    await g.settle();
    assert.match(g.messages(), /Click! A deep hum shudders through the rock as the turbines spin up\.\nThe six buttons light up!\nThrough the bars you see Flood Control Dam #3 spread out below you\./);
    assert.equal(g.state.dam_powered, true);
    assert.equal(g.state.dam_vista_seen, true);
}));

// Row 10's water is x = 47..49, and the closed gate is (50, 10).
test('dam: a raft on the water holds the hero up and paddles to the gate', () => play('flood-dam-3', async (g) => {
    g.state.dam_raft = [47, 10];
    await g.place(46, 10);
    await g.keys('l');
    await g.settle();
    // level.floatState: aboard, on water, and not in it.
    assert.deepEqual(g.hero, { x: 47, y: 10 });
    assert.ok(!g.game.u.uinwater);
    await g.keys('l');
    await g.settle();
    // hero_step's api.teleport moves the hero with the raft.
    assert.deepEqual(g.state.dam_raft, [48, 10]);
    assert.deepEqual(g.hero, { x: 48, y: 10 });
    await g.keys('ll');
    await g.settle();
    assert.match(g.messages(), /You climb aboard the inflatable raft\.\nYou paddle smoothly across the water\.\nYour raft bumps into the massive gate\./);
}));

// The river leaves the dam at (1, 16..20) for the quarry's recovery
// channel, landing at (40, 1) and drifting to the mooring (40, 2).
test('dam: the river sweeps the raft downstream to the quarry', () => play('flood-dam-3', async (g) => {
    const dam = { ...g.game.u.uz };
    g.state.dam_raft = [1, 18];
    await g.place(1, 18);
    await g.keys('.');
    await g.settle();
    await g.keys('.');
    await g.settle();
    // api.transfer with `at`, floatState on the new level, then end_turn's
    // drift.
    assert.match(g.messages(), /The river gathers speed and sweeps you downstream!\nThe current eases beside a quiet sandstone beach\./);
    assert.deepEqual(g.game.u.uz, { dnum: dam.dnum, dlevel: dam.dlevel + 1 });
    assert.deepEqual(g.hero, { x: 40, y: 2 });
    assert.deepEqual(g.state.quarry_raft, [40, 2]);
    assert.equal(g.state.dam_raft, null);
}));
