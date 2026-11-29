// Every module-level mutable binding in js/ must be classified in
// scripts/game-state-inventory.mjs REGISTRY, so that undo
// (scripts/game-snapshot.mjs) and session start and close know about it.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    HOST_FIELDS, INSTANCE_REGISTRY, REGISTRY, scanModuleState,
} from './game-state-inventory.mjs';

// The counts of registered bindings per category. Each module-level binding
// is an exception to "keep each game value in one place" (AGENTS.md): the
// value lives outside `game`. The counts may change only together with
// REGISTRY: a change that moves a binding onto `game` lowers its category's
// count here in the same commit, and one that adds a binding raises it and
// says why in REGISTRY.
// 10 game = gstate.js:game, the four vision.c buffers, and five C statics
// that outlive a command and that undo cannot yet reach (shk.c
// pickmovetime and empty_shops, spell.c save_tport, selvar.c
// selection_flood_check_func, cmd.c's saved mouse buttons);
// 25 session = 13 transient C statics plus 12 host diagnostics and RNG-log
// plumbing; 8 constant = lazily built tables and dead autotranslated
// globals. Measured when the inventory was written, 28 November 2026.
const EXPECTED = { game: 10, session: 25, constant: 8 };

const FOUND = scanModuleState();

test('every module-level mutable binding is registered, and no stale entry remains', () => {
    const found = FOUND;
    const keys = new Set(found.map((e) => e.key));
    const unregistered = found.filter((e) => !REGISTRY[e.key])
        .map((e) => `${e.key}:${e.line} (${e.reason})`);
    assert.deepEqual(unregistered, [],
        'classify each new binding in REGISTRY in scripts/game-state-inventory.mjs');
    const stale = Object.keys(REGISTRY).filter((k) => !keys.has(k));
    assert.deepEqual(stale, [], 'remove REGISTRY entries the scan no longer finds');
});

test('the registered counts per category are pinned', () => {
    const counts = {};
    for (const [category] of Object.values(REGISTRY)) counts[category] = (counts[category] ?? 0) + 1;
    assert.deepEqual(counts, EXPECTED,
        'update EXPECTED in scripts/game-state-inventory.test.mjs with the reason');
});

test('every entry has a known category and a reason', () => {
    for (const [key, [category, reason]] of [
        ...Object.entries(REGISTRY), ...Object.entries(INSTANCE_REGISTRY),
    ]) {
        assert.ok(['game', 'session', 'constant'].includes(category), `${key}: ${category}`);
        assert.ok(typeof reason === 'string' && reason.length > 10, `${key} needs a reason`);
    }
});

test('the snapshot skip list comes from the instance registry', () => {
    // The fields a capture leaves out are exactly the 'skip' rows; a host
    // field restored from an old capture (the pending readKey() resolver
    // above all) would strand the parked game.
    assert.deepEqual(HOST_FIELDS.game.sort(), ['_animationFrameHook', '_preNhgetchHook', 'mockStorage']);
    assert.ok(HOST_FIELDS.Terminal.includes('_inputResolver'));
    assert.ok(HOST_FIELDS.Terminal.includes('_inputQueue'));
});

// The scan on small hand-written modules is not repeated here: it is the
// same function, and the repository scan above exercises every branch the
// registry depends on. These pin what it must and must not report.
test('the scan reports a let and a mutated const, and skips frozen tables', () => {
    const found = new Map(FOUND.map((e) => [e.key, e]));
    // A module-private `let` (shk.c pick_pick() static).
    assert.equal(found.get('shk.js:pickmovetime')?.reason, 'let');
    // A const array mutated with .fill() (shk.c empty_shops).
    assert.equal(found.get('shk.js:emptyShops')?.reason, 'mutated call');
    // A const Map filled at load.
    assert.equal(found.get('glyph_ids.js:SOURCE_GLYPH_NUMBER_BY_FOLDED_ID')?.reason, 'mutated new Map');
    // A const Set that nothing mutates is not state.
    assert.equal(found.has('cmd.js:TUTORIAL_BLACKLIST_COMMANDS'), false);
});
