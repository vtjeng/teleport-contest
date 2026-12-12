// write.c dowrite(): a blind hero cannot write a spellbook whose
// description is known, and C names the pen with ysimple_name(), which
// leaves out an individual name ("Your magic marker", not "Your magic
// marker named useful"). The state oracle's export check found the port's
// yname() text in a recorded bot game (tools/synthetic/state-archive pilot,
// 2026-12-11, wire.history.messages[].text).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { game } from '../js/gstate.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';

const writeC = readFileSync(new URL('../nethack-c/upstream/src/write.c', import.meta.url), 'utf8');

test('write.c names the pen with ysimple_name() for braille', () => {
    assert.match(writeC, /pline\("%s can't create braille text\.",\s*upstart\(ysimple_name\(pen\)\)\);/u);
});

test('a blind hero applying a named marker to a known spellbook', async () => {
    // The recipe wishes for "magic marker named useful" (f), a spellbook
    // of force bolt (g) and a potion of blindness (h), quaffs h and applies
    // f to g.
    const recipe = JSON.parse(readFileSync(new URL('../recipes/write.c/blind-named-marker-spellbook.session.json', import.meta.url), 'utf8'));
    await runSegment(recipe.segments[0]);
    assert.equal(game._ttyToplines, "Your magic marker can't create braille text.");
});
