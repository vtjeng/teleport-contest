import assert from 'node:assert/strict';
import test from 'node:test';

import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { game } from '../js/gstate.js';
import { add_quoted_engraving, do_screen_description } from '../js/pager.js';
import { cmap_to_glyph, glyph_buffer_at } from '../js/display.js';
import { lastseentyp_grid } from '../js/dungeon.js';
import { S_grave } from '../js/symbols.js';
import { BUFSZ, GRAVE } from '../js/const.js';

// pager.c do_screen_description() 1611-1624 builds the farlook suffix in the
// 256-byte temp_buf: Snprintf(" (%s", firstmatch), add_quoted_engraving(),
// which strncat()s the engraving text so that temp_buf holds at most 255
// characters, then cuts temp_buf to BUFSZ - 2 - strlen(out_str) characters
// so that the ")" Strcat() adds fits in what out_str can still take
// (f08b2abe 397020147; 5.0.0 overflowed, and aborted on macOS).
// recordings/pager.c/do_screen_description-engraving-text-226-truncated is
// the Phase II C recording of a 226-character engraving at the ; prompt.

// Wizard mode lets the hero engrave in the dust with no other prompt; no pet
// can walk onto the engraving. The seed, date and role are arbitrary: the
// behaviour under test reads only the remembered text's length.
const RC = 'OPTIONS=name:Scribe,role:Samurai,race:human,gender:male,align:lawful\n'
    + 'OPTIONS=playmode:debug,!autopickup,!tutorial,!legacy,'
    + 'suppress_alert:3.4.3,!tips,pettype:none\n';
const SEED = 6160;
const DATETIME = '20261122093000';
const WORDS = 'the quick brown fox jumps over the lazy dog ';

// A text of exactly n characters. getlin() keeps a space at the end, but a
// visible last character makes the length easy to see in a screen.
function piece(n) {
    let text = '';
    while (text.length < n) text += WORDS;
    return text.slice(0, n).replace(/ $/u, 'z');
}

// k steps north, E - engraves with a fingertip, and each further E - y adds
// to the engraving. tty getlin() takes at most COLNO (80) characters, so a
// long text goes in 80-character parts. Then j steps back south, the look
// key opens getpos(), k moves the cursor onto the engraving, where
// getpos.c auto_describe() calls do_screen_description(), and . picks it.
// The two escapes dismiss whatever follows.
function moves(length, lookKey) {
    const parts = [];
    for (let left = length; left > 0; left -= 80)
        parts.push(Math.min(80, left));
    let keys = `kE-\n${piece(parts[0])}\n\u001b\u001b`;
    for (const n of parts.slice(1))
        keys += `E-y\n${piece(n)}\n\u001b\u001b`;
    return `${keys}j${lookKey}k.\u001b\u001b`;
}

async function play(length, lookKey) {
    const keys = moves(length, lookKey);
    const segment = await runSegment({
        seed: SEED, datetime: DATETIME, nethackrc: RC, moves: keys,
    });
    return { segment, keyCount: [...keys].length };
}

async function engravingAfterGame() {
    await play(218, ';');
    const engraving = game.head_engr;
    assert.ok(engraving?.eread, 'the hero read the engraving');
    return engraving;
}

for (const lookKey of [';', '_']) {
    test(`a 219-character engraving is described at the ${lookKey} prompt`, async () => {
        // 219 characters filled temp_buf, where 5.0.0 aborted on macOS.
        const { segment, keyCount } = await play(219, lookKey);
        // One screen for the startup boundary and one per key.
        assert.equal(segment.getScreens().length, keyCount + 1);
    });
}

test('do_screen_description() cuts a long engraving so its ")" fits', async () => {
    const engraving = await engravingAfterGame();
    const cc = { x: engraving.engr_x, y: engraving.engr_y };
    // 20 characters fit whole: the text, its closing quote and ")" end out.
    engraving.engr_txt[1] = piece(20);
    assert.match(do_screen_description(cc, true, 0, game).out, /brown foxz"\)$/u);
    // 218 and 219 straddle 5.0.0's limit, and 300 is longer than temp_buf;
    // each is cut so that out fills BUFSZ - 1 characters and ends in ")".
    for (const length of [218, 219, 300]) {
        engraving.engr_txt[1] = piece(length);
        const { out } = do_screen_description(cc, true, 0, game);
        assert.equal(out.length, BUFSZ - 1, `${length}`);
        assert.ok(out.endsWith(')'), `${length}`);
        assert.match(out, /remembered text: "the quick/u);
    }
});

test('a headstone reading is cut the same way', async () => {
    // No play gives a headstone a chosen epitaph, so turn the engraving's
    // square into a remembered grave. 221 characters filled temp_buf in
    // 5.0.0 (" (grave" and ` with headstone reading: "` with its quote).
    const engraving = await engravingAfterGame();
    const { engr_x: x, engr_y: y } = engraving;
    const location = game.level.at(x, y);
    location.typ = GRAVE;
    lastseentyp_grid(game)[x][y] = GRAVE;
    glyph_buffer_at(x, y).glyphinfo = {
        ...glyph_buffer_at(x, y).glyphinfo, glyph: cmap_to_glyph(S_grave, game),
    };
    engraving.engr_txt[1] = piece(221);
    const { out } = do_screen_description({ x, y }, true, 0, game);
    assert.match(out, /\(grave with headstone reading: "the quick/u);
    assert.equal(out.length, BUFSZ - 1);
    assert.ok(out.endsWith(')'));
});

test('add_quoted_engraving() keeps buf within BUFSZ - 1 characters', () => {
    // A state holding only the engraving list that engr_at() reads; any
    // square serves, so (5, 5).
    const state = {
        head_engr: {
            engr_x: 5, engr_y: 5, eread: true,
            engr_txt: ['', piece(400), ''], nxt_engr: null,
        },
    };
    // 400 characters is past both of C's limits: the Snprintf() into its
    // own 256-byte buffer and the strncat() into buf.
    const out = add_quoted_engraving(5, 5, ' (engraving', false, state);
    assert.equal(out.length, 255);
    assert.ok(out.startsWith(' (engraving with remembered text: "the quick'));
});
