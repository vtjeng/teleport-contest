// engrave.c rest_engravings() skips the leading spaces of an engraving's
// actual and remembered texts by advancing their pointers into the text
// buffers, and save_engravings() points both back at their buffers' starts
// (engrave.c:1586-1589), so a level saved again, as the insurance checkpoint
// saves the hero's level on arrival, shows the spaces once more. The port
// keeps the skipped spaces of each text as an offset; the C state oracle
// (tools/cstate/) found the remembered text losing them for good
// (recordings/synthetic/item-knowledge-h3-00090, step 533).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { rest_engravings, save_engravings } from '../js/engrave.js';

const engraveC = readFileSync(new URL('../nethack-c/upstream/src/engrave.c', import.meta.url), 'utf8');

test('a restored engraving gets back its remembered text\'s leading spaces when saved', () => {
    assert.match(engraveC, /while \(ep->engr_txt\[remembered_text\]\[0\] == ' '\)\s*ep->engr_txt\[remembered_text\]\+\+;/u);
    assert.match(engraveC, /ep->engr_txt\[remembered_text\] = ep->engr_txt\[actual_text\] \+ szeach;\s*ep->engr_txt\[pristine_text\]/u);
    // Two leading spaces, as wipeout_text() leaves when it rubs out the
    // first letters of a rumor ("They say" -> "  ey say").
    const saved = { engr_txt: ['  ey say', '  ey say', 'They say'], engr_x: 10, engr_y: 5 };
    const state = { moves: 100, head_engr: null };
    rest_engravings([saved], state);
    assert.deepEqual(state.head_engr.engr_txt.slice(0, 2), ['ey say', 'ey say']);
    save_engravings(state);
    assert.deepEqual(state.head_engr.engr_txt.slice(0, 2), ['  ey say', '  ey say']);
});
