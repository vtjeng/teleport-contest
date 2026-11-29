// shk.c block_door() and block_entry() test IS_SHOP(roomno - ROOMOFFSET),
// the shop's own room. These tests play each recipe under recipes/shk.c/ up
// to the diagonal step it checks, then call the function, whose shopkeeper
// blocks the step, as the Phase II recordings of both recipes show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { game } from '../js/gstate.js';
import { ROOMOFFSET } from '../js/const.js';
import { block_door, block_entry } from '../js/shk.js';

function memoryStorage() {
    const values = new Map();
    return {
        getItem: (key) => (values.has(key) ? values.get(key) : null),
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: (key) => values.delete(key),
        get length() { return values.size; },
        key: (index) => [...values.keys()][index] ?? null,
    };
}

// Plays the recipe's single segment without its last `dropKeys` keys.
async function playRecipePrefix(name, dropKeys) {
    const recipe = JSON.parse(readFileSync(
        new URL(`../recipes/shk.c/${name}.session.json`, import.meta.url),
        'utf8',
    ));
    const segment = recipe.segments[0];
    await runSegment({
        seed: segment.seed,
        datetime: segment.datetime,
        nethackrc: segment.nethackrc,
        moves: segment.moves.slice(0, -dropKeys),
        storage: memoryStorage(),
    });
    return game;
}

test('block_entry() blocks a diagonal step into the shop', async () => {
    // The recipe ends "bs": drop both, leaving the hero on the broken door
    // at (7,5) with a pick-axe and the shopkeeper at home on (6,5).
    const state = await playRecipePrefix(
        'block-entry-broken-door-pick-axe-diagonal', 2,
    );
    assert.deepEqual([state.u.ux, state.u.uy], [7, 5]);
    // The general store is room index 0, so its room number is ROOMOFFSET.
    const shopRoomno = state.level.at(6, 6).roomno;
    assert.equal(shopRoomno, ROOMOFFSET);

    const messages = [];
    const message = async (text) => { messages.push(text); };
    // (6,6) is the diagonal step 'b' into the shop: y == shk.y + 1.
    assert.equal(await block_entry(6, 6, state, { message }), true);
    assert.equal(messages.length, 1);
    assert.match(messages[0], / blocks your way!$/u);
});

test('block_door() blocks a diagonal step out with unpaid goods', async () => {
    // The recipe ends "us": drop both, leaving the hero inside on (9,7)
    // with an unpaid food ration and the shopkeeper at home on (9,6).
    const state = await playRecipePrefix(
        'block-door-broken-door-unpaid-diagonal', 2,
    );
    assert.deepEqual([state.u.ux, state.u.uy], [9, 7]);
    // (10,6) is the shop's broken door, the diagonal step 'u'.
    const shopRoomno = state.level.at(9, 7).roomno;
    assert.equal(shopRoomno, ROOMOFFSET);

    const messages = [];
    const message = async (text) => { messages.push(text); };
    assert.equal(await block_door(10, 6, state, { message }), true);
    assert.equal(messages.length, 1);
    assert.match(messages[0], / blocks your way!$/u);
});
