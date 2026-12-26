// Source-pinned tests for the TTY message-history ring and its snapshot API.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { normalizeSession } from '../frozen/session_loader.mjs';
import {
    MSGTYP_NORMAL,
    NO_CURS_ON_U,
    OVERRIDE_MSGTYPE,
    SUPPRESS_HISTORY,
    WIN_LOCKHISTORY,
} from '../js/const.js';
import { COLNO, ROWNO } from '../js/const.js';
import { GLYPH_CMAP_STONE_OFF, GLYPH_UNEXPLORED_OFF } from '../js/glyph_offsets.js';
import { GameDisplay } from '../js/game_display.js';
import { game } from '../js/gstate.js';
import { ATR_NONE, CLR_RED, NO_COLOR } from '../js/terminal.js';
import { docorner, glyph_buffer_at, tty_map_cell_at } from '../js/display.js';
import {
    addtopl,
    addtoplRows,
    free_msghistory_snapshot,
    msghistory_snapshot,
    more,
    putsyms,
    remember_topl,
    setToplinesDirectly,
    setToplinesViaUpdateTopl,
    toplineRows,
    tty_doprev_message,
    tty_getmsghistory,
    tty_putmsghistory,
    update_topl,
} from '../js/topl.js';
import {
    clearTtyMessageWindow,
    TOPLINE_EMPTY,
    TOPLINE_NEED_MORE,
    TOPLINE_NON_EMPTY,
    ttyCustomPline,
    ttyPline,
} from '../js/tty_message.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { QUEST_PAGER_OUTPUT } from '../js/questpgr.js';
import { winStop } from './test-fixtures/win-stop.mjs';
import { windowsUp } from './test-fixtures/windows-up.mjs';

const wrappedStartupRecording = normalizeSession(JSON.parse(readFileSync(
    new URL('../recordings/topl.c/wrapped-startup-topline.session.json', import.meta.url),
    'utf8',
)));
const TOPL_C = readFileSync(
    new URL('../nethack-c/upstream/win/tty/topl.c', import.meta.url), 'utf8',
);
const WINTTY_C = readFileSync(
    new URL('../nethack-c/upstream/win/tty/wintty.c', import.meta.url), 'utf8',
);
const DISPLAY_C = readFileSync(
    new URL('../nethack-c/upstream/src/display.c', import.meta.url), 'utf8',
);
const DISPLAY_JS = readFileSync(
    new URL('../js/display.js', import.meta.url), 'utf8',
);
const QUESTPGR_C = readFileSync(
    new URL('../nethack-c/upstream/src/questpgr.c', import.meta.url), 'utf8',
);
const QUESTPGR_JS = readFileSync(
    new URL('../js/questpgr.js', import.meta.url), 'utf8',
);

function historyState() {
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    const state = windowsUp({
        iflags: { cbreak: true },
        nhDisplay: new GameDisplay(null),
        program_state: {},
    });
    return state;
}

test('quest pager sends synopsis history only through the live output route', () => {
    assert.match(QUESTPGR_C, /putmsghistory\(out_line, FALSE\)/u);
    assert.match(TOPL_C,
        /ttyDisplay->toplin == TOPLINE_NEED_MORE\)[\s\S]*?ttyDisplay->toplin = TOPLINE_NON_EMPTY/u);
    assert.match(QUESTPGR_JS, /await output\.history\?\.\(converted, state\)/u);
    assert.equal(typeof QUEST_PAGER_OUTPUT.history, 'function');
});

test('remember_topl advances the C message ring and respects its lock', () => {
    const state = historyState();
    const win = state.wintty.wins[state.wintty.messageWindow];
    state._ttyToplines = 'first';
    remember_topl(state);
    assert.equal(win.data[0], 'first');
    assert.equal(win.maxrow, 1);
    assert.equal(win.maxcol, 1);
    assert.equal(state._ttyToplines, '');

    win.flags |= WIN_LOCKHISTORY;
    state._ttyToplines = 'locked';
    remember_topl(state);
    assert.equal(win.data[1], null);
    assert.equal(state._ttyToplines, 'locked');
});

test('update_topl replaces stale pending text after an answered prompt', async () => {
    const state = historyState();
    // This exact answered query appears in the admitted fountain recording.
    const stalePrompt = 'Dry up fountain? [yn] (n) ';
    state._pending_message = stalePrompt;
    state._ttyToplines = stalePrompt;
    state.nhDisplay.toplin = TOPLINE_EMPTY;

    await update_topl('Someone removes your blindfold.', state, {
        msgtype: MSGTYP_NORMAL,
    });

    assert.equal(state._pending_message, 'Someone removes your blindfold.');
    assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
    assert.match(TOPL_C,
        /ttyDisplay->toplin == TOPLINE_NEED_MORE \|\| skip/u);
});

test('addtopl keeps the terminal cursor aligned while wrapping', () => {
    const state = historyState();
    const text = 'x'.repeat(81);

    addtopl(text, state);

    assert.deepEqual(state.nhDisplay.grid[0].slice(0, 79)
        .map((cell) => cell.ch), Array(79).fill('x'));
    assert.deepEqual(state.nhDisplay.grid[1].slice(0, 2)
        .map((cell) => cell.ch), ['x', 'x']);
    assert.deepEqual(
        [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow], [2, 1],
    );
    assert.match(TOPL_C, /if \(ttyDisplay->curx == CO - 1\)\s*topl_putsym\('\\n'\)/u);
    assert.match(TOPL_C, /void\s+addtopl\(const char \*s\)\s*\{[^}]*tty_curs\(BASE_WINDOW, cw->curx \+ 1, cw->cury\);[^}]*putsyms\(s\);[^}]*cl_end\(\);/su);
});

test('save snapshots read oldest first and restore puts prior-session lines first', () => {
    const state = historyState();
    state._ttyToplines = 'current session';
    remember_topl(state);
    state._ttyToplines = 'current topline';

    assert.deepEqual(msghistory_snapshot(false, state), [
        'current session', 'current topline',
    ]);
    assert.equal(
        tty_getmsghistory(true, state),
        'current session',
    );
    assert.equal(tty_getmsghistory(false, state), 'current topline');
    assert.equal(tty_getmsghistory(false, state), null);
    free_msghistory_snapshot(false, state);

    tty_putmsghistory('prior one', true, state);
    tty_putmsghistory('prior two', true, state);
    tty_putmsghistory(null, true, state);
    const win = state.wintty.wins[state.wintty.messageWindow];
    assert.deepEqual(win.data.slice(0, 3), [
        'prior one', 'prior two', 'current session',
    ]);
});

// topl.c:695-696: each restored message lowers TOPLINE_NEED_MORE, so the
// "Restoring save file..." that unixmain.c main() pline()s just before
// dorecover() does not stop for --More-- in cls().  It goes back into history
// after the restored lines.  The two messages stand for any saved history.
test('restoring history lowers a pending More and refiles the restore notice', () => {
    const state = historyState();
    state._ttyToplines = 'Restoring save file...';
    state.nhDisplay.toplin = TOPLINE_NEED_MORE;

    tty_putmsghistory('saved one', true, state);
    assert.equal(state.nhDisplay.toplin, TOPLINE_NON_EMPTY);
    tty_putmsghistory('saved two', true, state);
    tty_putmsghistory(null, true, state);

    remember_topl(state);
    const win = state.wintty.wins[state.wintty.messageWindow];
    assert.deepEqual(win.data.slice(0, 3), [
        'saved one', 'saved two', 'Restoring save file...',
    ]);
});

// C saves cw->data[] strings as remember_topl() copied them from gt.toplines
// (topl.c:186, save.c:1039-1049): update_topl() replaced a space with a
// newline wherever the line broke (topl.c:284-297), and a line written with
// Strcpy() or Sprintf() holds none.  tty_putmsghistory() copies each string
// back with Strcpy() (topl.c:706, 717), so a restored line keeps its layout.
test('saved message history keeps update_topl() newlines and restores each layout', () => {
    const state = historyState();
    // 86 columns: update_topl() breaks at the last space at or before
    // column 79, the one after the b's at column 71.
    const split = `${'a'.repeat(50)} ${'b'.repeat(20)} ${'c'.repeat(14)}`;
    // 85 columns, written directly, so it wraps at column 79 instead.
    const direct = `${'d'.repeat(60)} ${'e'.repeat(24)}`;
    setToplinesViaUpdateTopl(split, state);
    remember_topl(state);
    setToplinesDirectly(direct, state);
    remember_topl(state);

    const saved = [];
    for (let message = tty_getmsghistory(true, state); message != null;
        message = tty_getmsghistory(false, state)) saved.push(message);
    assert.deepEqual(saved, [
        `${'a'.repeat(50)} ${'b'.repeat(20)}\n${'c'.repeat(14)}`, direct,
    ]);
    // The port's readers of a snapshot see the text alone.
    assert.deepEqual(msghistory_snapshot(false, state), [split, direct]);
    free_msghistory_snapshot(false, state);

    const restored = historyState();
    for (const message of saved) tty_putmsghistory(message, true, restored);
    tty_putmsghistory(null, true, restored);
    // The last restored line stays in gt.toplines until the next message
    // moves it into history.
    assert.equal(restored._ttyToplines, direct);
    remember_topl(restored);
    const win = restored.wintty.wins[restored.wintty.messageWindow];
    assert.deepEqual(win.data.slice(0, 2), [split, direct]);
    assert.deepEqual(win.unsplit.slice(0, 2), [false, true]);
    assert.deepEqual(toplineRows(split, 80, restored, win.unsplit[0]), [
        `${'a'.repeat(50)} ${'b'.repeat(20)}`, 'c'.repeat(14),
    ]);
    assert.deepEqual(toplineRows(direct, 80, restored, win.unsplit[1]), [
        direct.slice(0, 79), direct.slice(79),
    ]);
});

test('SUPPRESS_HISTORY shows feedback but keeps it out of Ctrl-P history', async () => {
    const state = historyState();
    state._ttyToplines = 'previous message';

    await ttyCustomPline('Unknown command', SUPPRESS_HISTORY, state);

    const win = state.wintty.wins[state.wintty.messageWindow];
    assert.equal(win.data[0], 'previous message');
    assert.equal(win.maxrow, 1);
    assert.equal(state._ttyToplines, '');
    assert.equal(state._pending_message, 'Unknown command');
    assert.equal(state.nhDisplay.grid[0][0].ch, 'U');
    assert.equal(state.nhDisplay.grid[0][0].color, 8);
});

// getpos.c auto_describe() passes SUPPRESS_HISTORY | OVERRIDE_MSGTYPE |
// NO_CURS_ON_U. tty_putstr() sends ATR_NOHISTORY text to show_topl(), which
// overwrites a TOPLINE_NEED_MORE line instead of joining it ("You cannot see
// any monsters.  a boulder") as update_topl() would. The two texts are the
// getpos_menu() refusal and an autodescribed boulder.
test('auto_describe flags replace an unacknowledged message', async () => {
    const state = historyState();
    await ttyPline('You cannot see any monsters.', state);
    assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);

    await ttyCustomPline('a boulder',
        SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U, state);

    const row = state.nhDisplay.grid[0].map((cell) => cell.ch).join('');
    assert.equal(row.trimEnd(), 'a boulder');
    const win = state.wintty.wins[state.wintty.messageWindow];
    assert.equal(win.data[0], 'You cannot see any monsters.');
    assert.equal(state._ttyToplines, '');
});

// wintty.c tty_clear_nhwindow(WIN_MESSAGE) acts only when toplin is not
// TOPLINE_EMPTY. tty_display_nhwindow(WIN_MESSAGE, FALSE) can mark an
// answered prompt empty without erasing it, as monmove.c vamp_shift() does;
// parse()'s clear then leaves the prompt text on the screen.
test('clearing an empty message window leaves a retired line on screen', async () => {
    const state = historyState();
    const prompt = 'Continue? [yn] (n) ';
    await ttyCustomPline(prompt, SUPPRESS_HISTORY, state);
    state.nhDisplay.toplin = TOPLINE_EMPTY;

    clearTtyMessageWindow(state);

    const row = state.nhDisplay.grid[0].map((cell) => cell.ch).join('');
    assert.equal(row.trimEnd(), prompt.trimEnd());
    assert.equal(state._pending_message, prompt);
});

test('reversed history places the current topline before newest-to-oldest entries', async () => {
    const state = historyState();
    const win = state.wintty.wins[state.wintty.messageWindow];
    win.data[0] = 'oldest stored line';
    win.data[1] = 'newest stored line';
    win.maxrow = 2;
    win.maxcol = 2;
    state._ttyToplines = 'current topline';
    state.iflags.prevmsg_window = 'r';
    state.nhDisplay.pushKey(13);
    let menuFrame = '';
    state._preNhgetchHook = () => {
        menuFrame = state.nhDisplay.serialize();
    };

    await tty_doprev_message(state);

    const current = menuFrame.indexOf('current topline');
    const newest = menuFrame.indexOf('newest stored line');
    const oldest = menuFrame.indexOf('oldest stored line');
    assert.ok(current >= 0 && current < newest && newest < oldest, menuFrame);
});

test('reversed history leaves out the oldest slot of a full ring', async () => {
    const state = historyState();
    const win = state.wintty.wins[state.wintty.messageWindow];
    // A full ring: every slot holds a line, and maxrow (3, chosen away from
    // both ends of the ring) is the next write slot and so the oldest entry.
    // topl.c:85-95 starts at maxrow-1 and stops on returning to maxrow.
    const rows = win.rows;
    for (let i = 0; i < rows; ++i) win.data[i] = `slot ${i}`;
    win.maxrow = 3;
    win.maxcol = 3;
    state._ttyToplines = 'current topline';
    state.iflags.prevmsg_window = 'r';
    state.nhDisplay.pushKey(13);
    let menuFrame = '';
    state._preNhgetchHook = () => {
        menuFrame = state.nhDisplay.serialize();
    };

    await tty_doprev_message(state);

    // slot 2 is the newest (maxrow - 1); slot 4 is the oldest one listed.
    assert.ok(menuFrame.indexOf('slot 2') < menuFrame.indexOf('slot 4'),
        menuFrame);
    assert.equal(menuFrame.includes('slot 3'), false, menuFrame);
    assert.equal(win.maxcol, 3);
});

test('combination history keeps looping across Ctrl-P More responses and clears dismiss_more', async () => {
    const state = historyState();
    const win = state.wintty.wins[state.wintty.messageWindow];
    win.data[0] = 'stored line that wraps '.repeat(5);
    win.maxrow = 1;
    win.maxcol = 1;
    state._ttyToplines = 'current line that wraps '.repeat(5);
    state.iflags.prevmsg_window = 'c';
    for (const key of [0x10, 0x10, 13]) state.nhDisplay.pushKey(key);

    await tty_doprev_message(state);

    assert.equal(state.nhDisplay.inputQueueLength, 0);
    assert.equal(state.nhDisplay.dismiss_more, 0);
    assert.equal(win.maxcol, 0);
});

test('non-single history is a no-op while the TTY is in a read', async () => {
    const state = historyState();
    const win = state.wintty.wins[state.wintty.messageWindow];
    win.maxrow = 3;
    win.maxcol = 1;
    state.iflags.prevmsg_window = 'f';
    state.nhDisplay.inread = 1;
    state.nhDisplay.dismiss_more = 7;
    state.nhDisplay.pushKey(13);

    await tty_doprev_message(state);

    assert.equal(win.maxcol, 1);
    assert.equal(state.nhDisplay.dismiss_more, 7);
    assert.equal(state.nhDisplay.inputQueueLength, 1);
});

test('more always writes its marker, without a standout attribute, on a blank topline',
    async () => {
        const state = historyState();
        state.flags = { standout: true };
        state.nhDisplay.setCursor(3, 1);
        state.nhDisplay.pushKey(32);

        let markerFrame = null;
        state._preNhgetchHook = () => {
            markerFrame = state.nhDisplay.grid[1].slice(3, 11);
        };
        await more(state);

        assert.deepEqual(markerFrame.map((cell) => cell.ch), [...'--More--']);
        // topl.c more() calls standoutbeg(), but recorder patch 006 does not
        // capture its xputs(SO); recordings/topl.c/
        // more-standout-message-menu.session.json shows attr 0 here.
        assert.ok(markerFrame.every((cell) => cell.attr === ATR_NONE));
        assert.equal(state.nhDisplay.inmore, 0);
        assert.equal(state.nhDisplay.toplin, 0);
    });

test('wrapped Escape more redraws lower rows from the current glyph buffer',
    async () => {
        const state = historyState();
        const display = state.nhDisplay;
        state.flags = { standout: false };
        const message = 'wrapped TTY history message '.repeat(5);
        state._pending_message = message;
        state._ttyToplines = message;
        display.topMessage = message;
        display.toplin = 1;
        for (let column = 0; column < display.cols; ++column)
            display.setCell(column, 1, 'M', 0, 0);
        display.pushKey(27);

        let markerCell = null;
        state._preNhgetchHook = () => {
            markerCell = display.grid[1].find((cell) => cell.ch === '-');
        };
        await more(state);

        assert.equal(markerCell?.attr ?? 0, 0);
        assert.ok(display.grid[1].every((cell) => cell.ch === ' '));
        assert.equal(display.cursorCol, 0);
        assert.equal(display.cursorRow, 0);
        assert.equal(display.inmore, 0);
        assert.equal(display.toplin, 0);
        assert.equal(winStop(state), true);
    });

test('docorner skips an unexplored buffer glyph even when map memory is known',
    async () => {
        // The wrapped-startup recording initializes the full glyph map. Game
        // coordinate 27,0 maps to terminal column 26, row 1 in this fixture.
        const [segment] = wrappedStartupRecording.segments;
        await runSegment(segment);
        const state = game;
        const location = state.level.at(27, 0);
        location.remembered_glyph = { glyph: GLYPH_CMAP_STONE_OFF };
        glyph_buffer_at(27, 0, state).glyphinfo = {
            glyph: GLYPH_UNEXPLORED_OFF,
            ch: '#',
            color: NO_COLOR,
            dec: false,
        };
        tty_map_cell_at(27, 0, state).ch = '#';
        tty_map_cell_at(27, 0, state).color = NO_COLOR;
        tty_map_cell_at(27, 0, state).decgfx = false;
        tty_map_cell_at(27, 0, state).attr = 0;
        // Seed the stale physical cell that docorner() must clear before its
        // source-ordered row_refresh() consults the live glyph number.
        state.nhDisplay.setCell(26, 1, '#', NO_COLOR, 0);

        // C's y=0 row is the message row; the first map row is physical y=1,
        // so docorner(1, 2) clears the message row before repainting map row 0.
        docorner(1, 2, 0, state);

        assert.equal(state.nhDisplay.grid[1][26].ch, ' ');
        // C row_refresh() still prints an unexplored glyph when its valid map
        // cell has an active frame colour; this records that exceptional draw.
        // get_bkglyph_and_framecolor() gives the colour only to a cell that
        // mapxy_valid() accepts, so a getpos callback accepts 27,0 here.
        state.iflags.bgcolors = true;
        state.gw = { wsettings: { map_frame_color: CLR_RED } };
        state.getpos_getvalid = () => true;
        state.getpos_valid_cells = new Set([27 * ROWNO + 0]);
        const setCell = state.nhDisplay.setCell.bind(state.nhDisplay);
        const painted = [];
        state.nhDisplay.setCell = (column, row, ...cell) => {
            if (column === 26 && row === 1) painted.push(cell);
            return setCell(column, row, ...cell);
        };
        docorner(1, 2, 0, state);
        assert.equal(painted.length, 1);
        // row_refresh() passes Glyphinfo_at() (display.c:2183), the glyphinfo
        // gg.gbuf holds, so the cell gets the character show_glyph() stored
        // for the unexplored glyph, not a fresh mapping of it.
        assert.equal(painted[0][0], '#');
        assert.match(TOPL_C,
            /case '\\n':\s*cl_end\(\);\s*ttyDisplay->curx = 0;\s*ttyDisplay->cury\+\+/u);
        assert.match(DISPLAY_C,
            /if \(force \|\| glyph != GLYPH_UNEXPLORED\s*\|\| bkglyphinfo\.framecolor != NO_COLOR\)/u);
        assert.match(DISPLAY_JS,
            /const glyph = entry\.glyphinfo\?\.glyph \?\? GLYPH_UNEXPLORED_OFF/u);
    });

test('docorner redraws the status once its repair reaches the status window',
    async () => {
        // wintty.c docorner() (3716-3721): `ymax >= wins[WIN_STATUS]->offy`
        // sets disp.botlx and calls bot(), for a message-window caller as
        // for a menu.
        assert.match(WINTTY_C,
            /if \(ymax >= \(int\) wins\[WIN_STATUS\]->offy\s*&& !ystart_between_menu_pages\) \{\s*\/\* we have wrecked the bottom line \*\/\s*disp\.botlx = TRUE;\s*bot\(\);/u);
        const [segment] = wrappedStartupRecording.segments;
        await runSegment(segment);
        const state = game;
        const display = state.nhDisplay;
        // Two status lines on 24 rows: the status window starts on row 22.
        const firstStatusRow = display.rows - 2;
        const statusText = () => display.grid[firstStatusRow]
            .map((cell) => cell.ch).join('').trimEnd();
        const shown = statusText();
        assert.notEqual(shown, '');

        // ymax one short of the status window: neither botlx nor bot().
        state.disp.botlx = false;
        docorner(1, firstStatusRow - 1, 0, state);
        assert.equal(state.disp.botlx, false);

        // ymax equal to the window's first row clears no status row, but
        // still runs bot(), which clears botlx when it has drawn.
        state.disp.botlx = false;
        docorner(1, firstStatusRow, 0, state);
        assert.equal(state.disp.botlx, false);
        assert.equal(statusText(), shown);

        // While botl.c bot() is disabled the flag stays for the next bot().
        state.gb.bot_disabled = true;
        docorner(1, firstStatusRow, 0, state);
        assert.equal(state.disp.botlx, true);
        state.gb.bot_disabled = false;

        // ymax past the first status row erases it; bot() draws it again.
        docorner(1, firstStatusRow + 1, 0, state);
        assert.equal(statusText(), shown);
    });

test('docorner leaves the cursor past the last map glyph it prints',
    async () => {
        // Any recording with a hero on a drawn map serves; this one is the
        // fixture the docorner test above already replays.
        const [segment] = wrappedStartupRecording.segments;
        await runSegment(segment);
        const state = game;
        const display = state.nhDisplay;
        const mapY = state.u.uy;
        // The map window starts on terminal row 1 (WIN_MAP offy), so the
        // hero's map row is terminal row uy + 1, and docorner()'s exclusive
        // ymax of uy + 2 makes it the last row repaired. That row holds at
        // least the hero's own glyph.
        const screenRow = mapY + 1;
        const ymax = screenRow + 1;
        // display.c row_refresh() prints every cell whose buffered glyph is
        // not GLYPH_UNEXPLORED; lastX is the rightmost one on the hero's row.
        let lastX = 0;
        for (let x = 1; x < COLNO; ++x) {
            const glyph = glyph_buffer_at(x, mapY, state)?.glyphinfo?.glyph
                ?? GLYPH_UNEXPLORED_OFF;
            if (glyph !== GLYPH_UNEXPLORED_OFF) lastX = x;
        }
        assert.ok(lastX >= state.u.ux);

        // xmin 1 is the leftmost base-window column, so row_refresh() covers
        // the whole row. Map column x is terminal column x - 1, and
        // tty_print_glyph() leaves the cursor one column past it: column x.
        docorner(1, ymax, 0, state);
        assert.deepEqual([display.cursorCol, display.cursorRow],
            [lastX, screenRow]);

        // An xmin right of every glyph on the row (lastX + 2 is the first
        // such xmin that also clears the cursor's own column) prints nothing
        // there, so the cursor stays where tty_curs(BASE_WINDOW, xmin, y) put
        // it: terminal column xmin - 1.
        assert.ok(lastX + 2 < COLNO);
        docorner(lastX + 2, ymax, 0, state);
        assert.deepEqual([display.cursorCol, display.cursorRow],
            [lastX + 1, screenRow]);

        assert.match(WINTTY_C,
            /wins\[window\]->curx\+\+; \/\* one character over \*\/\s*ttyDisplay->curx\+\+;/u);
    });

test('docorner clears physical rows without requiring status inventory state',
    async () => {
        const display = new GameDisplay(null);
        display.setCell(3, 0, 'T', 4, 1);
        display.setCell(3, 1, 'M', 5, 2);
        const state = {
            nhDisplay: display,
            wintty: { WIN_MAP: 1, wins: [null, { offy: 1 }] },
        };

        docorner(1, 2, 0, state);

        assert.equal(display.grid[0][3].ch, ' ');
        assert.equal(display.grid[1][3].ch, ' ');
    });

test('putsyms stops at the first embedded NUL like the C byte-string loop', () => {
    const state = historyState();
    putsyms('ab\0cd', state);

    assert.equal(state.nhDisplay.grid[0][0].ch, 'a');
    assert.equal(state.nhDisplay.grid[0][1].ch, 'b');
    assert.equal(state.nhDisplay.grid[0][2].ch, ' ');
    assert.equal(state.nhDisplay.cursorCol, 2);
});

test('wrapped startup topline reproduces the committed C recording', async () => {
    // This two-step C recording exposes a cleared blank between map glyphs;
    // retaining its exact screens, cursors and RNG calls catches default-color
    // drift that a newly recorded C recipe would not detect.
    const [segment] = wrappedStartupRecording.segments;
    const replay = await runSegment(segment);

    assert.deepEqual(
        replay.getScreens(),
        segment.steps.map(({ screen }) => screen),
    );
    assert.deepEqual(
        replay.getCursors(),
        segment.steps.map(({ cursor }) => cursor),
    );
    const normalizeRng = (entry) => String(entry)
        .replace(/\s*@\s.*$/u, '')
        .replace(/^\d+\s+/u, '')
        .trim();
    assert.deepEqual(
        replay.getRngLog().map(normalizeRng),
        segment.steps.flatMap(({ rng }) => rng).map(normalizeRng),
    );
});

test('addtoplRows wraps at column CO-1 as topl_putsym() does', () => {
    // topl.c topl_putsym() starts a new row when curx reaches CO - 1, so an
    // 80-column terminal holds 79 characters a row, split mid-word.
    const text = 'a'.repeat(78) + ' bc';
    assert.deepEqual(addtoplRows(text, 80), ['a'.repeat(78) + ' ', 'bc']);
    // Exactly 79 characters still fit on the first row.
    assert.deepEqual(addtoplRows('x'.repeat(79), 80), ['x'.repeat(79)]);
    // An empty message is one empty row, as show_topl() clears row 0.
    assert.deepEqual(addtoplRows('', 80), ['']);
});

// cfgfiles.c config_erradd() and config_error_done() print their own
// newlines. save_msghistory() and tty_putmsghistory() copy them verbatim.
test('ordinary restore keeps literal newlines and the breaks inserted by update_topl()', () => {
    const state = historyState();
    const wide = 'error ' + 'a'.repeat(64);
    const saved = ['\n[afternoon]', '\n1 error in .nethackrc.\n',
        `\n${wide}\n${'b'.repeat(20)}\n`];
    for (const message of saved) tty_putmsghistory(message, true, state);
    tty_putmsghistory(null, true, state);
    assert.equal(tty_getmsghistory(true, state), saved[0]);
    assert.equal(tty_getmsghistory(false, state), saved[1]);
    assert.equal(tty_getmsghistory(false, state), saved[2]);
    assert.equal(tty_getmsghistory(false, state), null);
    assert.deepEqual(msghistory_snapshot(false, state), [saved[0], saved[1],
        `\n${wide} ${'b'.repeat(20)}\n`]);
});
