// Enforces js/const.js ismnum()'s rule: a validity test on a monster index
// goes through ismnum(), which admits the monster types an extension module
// adds after the native table (phase2/extensions/API.md, "Where types go":
// monsters are numbered from NUMMONS). A direct comparison with NUMMONS or
// HIGH_PM rejects a module species, so each one left in js/ must be about
// the native table alone. Their count is pinned per file, with the reason;
// the test fails when a count changes in either direction.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const JS = new URL('../js/', import.meta.url);

// `x < NUMMONS`, `x >= M.NUMMONS`, `NUMMONS > x`, and the same for HIGH_PM,
// outside comments.
const COMPARISON = /[<>]=?\s*(?:M\.)?(?:NUMMONS|HIGH_PM)\b|\b(?:NUMMONS|HIGH_PM)\s*[<>]/u;

const ALLOWED = {
    // ismnum() itself.
    'const.js': [1, 'the native half of ismnum()'],
    // Glyph ranges: a module type has no glyphs of its own (API.md,
    // "color": it is drawn with its like type's glyph).
    'detect.js': [1, 'swallow-glyph range'],
    'glyph_ids.js': [1, 'names of the native PM_* enum for glyph ids'],
    'glyph_offsets.js': [1, 'glyph offset arithmetic'],
    'glyphs.js': [1, 'swallow-glyph range'],
    'wizcmds.js': [1, 'glyph_to_mon() range in the wizard glyph check'],
    'display.js': [3, 'a module monster, and a module corpse or statue, drawn as its like '
        + 'type (genderedMonsterGlyph, glyphSpecies); the swallow-glyph range'],
    // Loops over the native table, which C stops at NUMMONS: random
    // generation, genocide, name lookup and the dumps never reach a module
    // type (API.md, "Never random, never genocided, no bones").
    'extension_api.js': [1, 'the like lookup searches native types only'],
    'hack.js': [2, 'the --dumpweights table check and loop'],
    'insight.js': [1, 'loop over native species'],
    'makemon.js': [1, 'mongen_order over native species'],
    // name_to_monplus()'s own loop ends at a bound it chooses: NUMMONS, or
    // the whole table for wizard ^G (API.md, "Never random, never
    // genocided, no bones").
    'mondata.js': [4, 'table checks and name_to_mon() loops over native species'],
    'monsters.js': [1, 'native table initialization'],
    'random_text.js': [1, 'loop over native species'],
    'read.js': [2, 'genocide loops over native species'],
    'sp_lev.js': [1, 'des.monster name lookup over native species'],
};

function comparisons() {
    const counts = {};
    for (const name of readdirSync(JS)) {
        if (!name.endsWith('.js')) continue;
        const lines = readFileSync(new URL(name, JS), 'utf8').split('\n');
        const n = lines.filter((line) => !/^\s*(?:\/\/|\*)/u.test(line)
            && COMPARISON.test(line.replace(/\/\/.*$/u, ''))).length;
        if (n) counts[name] = n;
    }
    return counts;
}

test('every direct NUMMONS or HIGH_PM comparison in js/ is a native-table one', () => {
    const expected = Object.fromEntries(Object.entries(ALLOWED).map(([file, [n]]) => [file, n]));
    assert.deepEqual(comparisons(), expected);
});

test('ismnum() has one definition', () => {
    // A private copy would miss the module types.
    const copies = readdirSync(JS).filter((name) => name.endsWith('.js')
        && /function ismnum\b/u.test(readFileSync(new URL(name, JS), 'utf8')));
    assert.deepEqual(copies, ['const.js']);
});

test('ismnum() admits a module species and rejects other indices', async () => {
    const { ismnum } = await import('../js/const.js');
    const { NUMMONS, LOW_PM, NON_PM } = await import('../js/monsters.js');
    // A table with the native terminator at NUMMONS and one module type
    // after it, as js/extension_api.js build_monster_type() appends one.
    const mons = [];
    mons[NUMMONS + 1] = { mod_id: 'test:thing' };
    const state = { mons };
    assert.equal(ismnum(LOW_PM, state), true); // first native species
    assert.equal(ismnum(NUMMONS - 1, state), true); // last native species
    assert.equal(ismnum(NUMMONS, state), false); // the terminator
    assert.equal(ismnum(NUMMONS + 1, state), true); // the module species
    assert.equal(ismnum(NUMMONS + 2, state), false); // past the table
    assert.equal(ismnum(NON_PM, state), false); // C's NON_PM sentinel
});
