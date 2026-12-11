// Every module-level mutable binding in js/ must be classified in
// scripts/game-state-inventory.mjs REGISTRY, so that undo
// (js/undo.js) and session start and close know about it.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    HOST_FIELDS, INSTANCE_REGISTRY, REGISTRY, scanModuleState,
} from './game-state-inventory.mjs';
import { HOST_FIELDS as UNDO_HOST_FIELDS } from '../js/undo.js';

// The counts of registered bindings per category. Each module-level binding
// is an exception to "keep each game value in one place" (AGENTS.md): the
// value lives outside `game`. The counts may change only together with
// REGISTRY: a change that moves a binding onto `game` lowers its category's
// count here in the same commit, and one that adds a binding raises it and
// says why in REGISTRY.
// 5 game = gstate.js:game and the four vision.c buffers (the five C statics
// that outlive a command, shk.c pickmovetime and empty_shops, spell.c
// save_tport, selvar.c selection_flood_check_func and cmd.c's saved mouse
// buttons, moved onto `game` on 29 November 2026 so that undo restores them);
// 30 session = 13 transient C statics, 12 host diagnostics and RNG-log
// plumbing, and the Livesnap importer's key index, transient default
// expander table, and three per-import lookups (glyphs and terrain by record
// as written, module keys to like keys) that import_livesnap() resets at its
// start; 21 constant = lazily built tables, dead autotranslated
// globals, js/undo.js's two shape caches, the five tables of shared frozen
// display values (remembered glyphs, gbuf presentations, status owners,
// styles and cells) that keep a redraw from making new objects, the four
// Livesnap registry tables read from the kit's JSON, and the importer's
// glyph and terrain tables, and rng.js's impossible() reporter.
// Measured 29 November 2026; the importer's command table went on 5 December
// 2026, when it read the statically imported extcmdlist instead, and
// the macOS regex port's C-locale class table (RUNETYPE) went on 11
// December 2026 with that port.
const EXPECTED = { game: 5, session: 30, constant: 21 };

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
    assert.deepEqual(HOST_FIELDS.game.sort(),
        ['_animationFrameHook', '_preNhgetchHook', '_undoHook', 'mockStorage']);
    assert.ok(HOST_FIELDS.Terminal.includes('_inputResolver'));
    assert.ok(HOST_FIELDS.Terminal.includes('_inputQueue'));
    // js/undo.js keeps its own copy, since js/ cannot import scripts/.
    for (const owner of Object.keys(HOST_FIELDS)) {
        assert.deepEqual([...UNDO_HOST_FIELDS[owner]].sort(), [...HOST_FIELDS[owner]].sort(), owner);
    }
});

// The scan on small hand-written modules is not repeated here: it is the
// same function, and the repository scan above exercises every branch the
// registry depends on. These pin what it must and must not report.
test('the scan reports a let and a mutated const, and skips frozen tables', () => {
    const found = new Map(FOUND.map((e) => [e.key, e]));
    // A module-private `let` (do_name.c nextmbuf()'s ring index).
    assert.equal(found.get('do_name.js:nextMbufIndex')?.reason, 'let');
    // A const Map filled at load.
    assert.equal(found.get('glyph_ids.js:SOURCE_GLYPH_NUMBER_BY_FOLDED_ID')?.reason, 'mutated new Map');
    // A const Set that nothing mutates is not state.
    assert.equal(found.has('cmd.js:TUTORIAL_BLACKLIST_COMMANDS'), false);
});
