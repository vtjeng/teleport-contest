import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    COLNO, LAST_PROP, PICK_ANY, PICK_ONE, PICK_NONE, ROOM, ROWNO,
} from '../js/const.js';
import {
    flush_screen,
    status_window_rows,
    glyph_buffer_at,
    tty_map_cell_at,
} from '../js/display.js';
import { GameMap } from '../js/game.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { game, resetGame } from '../js/gstate.js';
import { GameDisplay } from '../js/game_display.js';
import { PM_HUMAN, monst_globals_init } from '../js/monsters.js';
import {
    textBytes,
    utf8Text,
} from '../js/hacklib.js';
import { parseNethackrc } from '../js/options.js';
import { initialize_symbols_from_options } from '../js/symbols.js';
import { tty_getlin } from '../js/getline.js';
import { tty_yn_function } from '../js/topl.js';
import { ATR_INVERSE, NO_COLOR } from '../js/terminal.js';
import {
    clearTtyMessageWindow,
    displayPendingTtyMessageWindow,
    TOPLINE_EMPTY,
    ttyPline,
} from '../js/tty_message.js';
import {
    displayTtyMenuTextWindow,
    displayTtyTextWindow,
    menuGroupAccelerators,
    dismissTtyMenu,
    renderTtyMenu,
    selectTtyMenu,
    ttyMenuLayout,
    menuTitleStyle,
    ttyMenuTextData,
    ttyMenuTextLayout,
    ttyTextWindowData,
} from '../js/tty_menu.js';
import { tty_init_nhwindows } from '../js/wintty.js';
import { tty_raw_print } from '../js/tty_rawprint.js';
import {
    init_vision_globals,
    vision_recalc,
    vision_reset,
} from '../js/vision.js';
import { windowsUp } from './test-fixtures/windows-up.mjs';

const WINTTY_C = readFileSync(
    new URL('../nethack-c/upstream/win/tty/wintty.c', import.meta.url),
    'utf8',
);

function menuState(keys = '') {
    resetGame();
    game.nhDisplay = new GameDisplay(null);
    monst_globals_init(game);
    game.youmonst = { data: game.mons[PM_HUMAN] };
    for (const ch of keys) game.nhDisplay.pushKey(ch.charCodeAt(0));
    // options.c initoptions() with an empty configuration file, as
    // js/jsmain.js installs it over resetGame()'s zeroed iflags.
    game.iflags = parseNethackrc('').iflags;
    tty_init_nhwindows(null, null, game);
    // The windows are up: allmain.c init_sound_disp_gamewindows() has
    // created WIN_MESSAGE and displayed it (wintty.c:1883), so pline() and
    // getlin reach it.
    windowsUp(game);
    return game;
}

function rowText(state, row) {
    return state.nhDisplay.grid[row].map((cell) => cell.ch).join('').trimEnd();
}

const confirmation = {
    title: 'Is this ok? [ynq]',
    lines: [
        'Pick the neutral female human Ranger',
        '',
        'y * Yes; start game',
        'n - No; choose role again',
        'q - Quit',
    ],
    choices: new Map([['y', 1], ['n', 2], ['q', -1]]),
    preselected: 1,
    cancelValue: -1,
};

test('selecting a menu clears raw-print waits and preserves recorder mode',
    async () => {
        // wintty.c tty_display_nhwindow():1868 resets rawprint before
        // dispatching NHW_MENU, independently of patch 006 cursor capture.
        const state = menuState('y');
        tty_raw_print(state, 'diagnostic');
        assert.equal(state.nhDisplay.nomuxRaw.rawprint, 1);
        assert.equal(await selectTtyMenu(state, confirmation), 1);
        assert.equal(state.nhDisplay.nomuxRaw.rawprint, 0);
        assert.equal(state.nhDisplay.nomuxRaw.active, true);
    });

test('NHW_MENU text data keeps pre-wrap width and drops the split space', () => {
    const source = `${'A'.repeat(70)} ${'B'.repeat(20)}`;
    const data = ttyMenuTextData([source], 80);

    assert.equal(data.maxcol, source.length + 1);
    assert.deepEqual(data.lines, [
        'A'.repeat(70),
        'B'.repeat(20),
    ]);

    const compressed = ttyMenuTextData([
        `  ${'C'.repeat(70)}     ${'D'.repeat(10)}\n  tail  `,
    ], 80);
    assert.equal(compressed.lines[0].startsWith('C'), true);
    assert.equal(compressed.lines.join('').includes('     '), false);
    assert.equal(compressed.lines.join('').endsWith('tail'), true);

    // strlen(str) == CO still enters compress_str(); a long line without a
    // newline distinguishes both terms of its source condition.
    const exactWidth = `  ${'E'.repeat(75)}   `;
    assert.equal(exactWidth.length, 80);
    assert.deepEqual(ttyMenuTextData([exactWidth], 80).lines, [
        'E'.repeat(75),
    ]);

    const longWithoutNewline = `  ${'F'.repeat(80)}     tail  `;
    assert.equal(
        ttyMenuTextData([longWithoutNewline], 80).lines.join('')
            .includes('     '),
        false,
    );

    // compress_str() reserves a byte for NUL in its BUFSZ-sized static
    // buffer, removing the last copied byte when it exactly fills the buffer.
    assert.equal(ttyMenuTextData(['G'.repeat(300)], 80).lines.join('').length,
        254);

    // n0 == CO is stored without entering tty_putstr()'s n0 > CO split arm.
    const fitsExactly = `${'H'.repeat(60)} ${'I'.repeat(18)}`;
    assert.equal(fitsExactly.length, 79);
    assert.deepEqual(ttyMenuTextData([fitsExactly], 80).lines, [fitsExactly]);
});

test('NHW_MENU text measures, truncates, and splits recorder bytes', () => {
    // These code points occupy two, three, and four UTF-8 bytes. Together
    // they distinguish byte strlen() from JavaScript code-unit length.
    const short = utf8Text('a caf\u00e9 \u20ac \ud83d\ude00');
    const shortBytes = textBytes(short);
    const shortData = ttyMenuTextData([short], 80);
    assert.equal(shortData.maxcol, shortBytes.length + 1);
    assert.deepEqual(textBytes(shortData.lines[0]), shortBytes);

    // Thirty-eight two-byte characters place the space at byte 76, before
    // tty_putstr()'s byte-79 search start, and leave a suffix after CO bytes.
    const long = `${utf8Text('\u00e9').repeat(38)} TAIL`;
    const longData = ttyMenuTextData([long], 80);
    assert.equal(longData.maxcol, textBytes(long).length + 1);
    assert.deepEqual(
        longData.lines.map((line) => textBytes(line)),
        [
            textBytes(utf8Text('\u00e9').repeat(38)),
            textBytes('TAIL'),
        ],
    );

    // The 253-byte ASCII prefix leaves two bytes of a three-byte code point
    // in compress_str()'s 255-byte copy limit. Its full-buffer rule removes
    // the second copied tail byte to reserve NUL, preserving 0xE2 alone.
    const truncated = `${'A'.repeat(253)}${utf8Text('\u20ac')}`;
    const truncatedData = ttyMenuTextData([truncated], 80);
    const retained = textBytes(truncatedData.lines.join(''));
    assert.equal(retained.length, 254);
    assert.deepEqual(retained.slice(-2), [0x41, 0xE2]);
});

test('NHW_TEXT reuses source splitting and preserves row metadata', () => {
    const source = {
        text: `${'A'.repeat(70)} ${'B'.repeat(20)}`,
        color: 6,
        attr: 2,
    };
    const data = ttyTextWindowData([source], 80);

    assert.equal(data.maxcol, source.text.length + 1);
    assert.deepEqual(data.lines.map(({ text }) => text), [
        'A'.repeat(70),
        'B'.repeat(20),
    ]);
    assert.equal(data.lines[0].color, 6);
    assert.equal(data.lines[0].attr, 2);
    assert.equal(data.lines[1].color, 6);
    assert.equal(data.lines[1].attr, 2);

    const unbroken = ttyTextWindowData([{
        text: 'Z'.repeat(100), color: 3, attr: 1,
    }], 80);
    assert.equal(unbroken.lines.length, 1);
    assert.equal(unbroken.lines[0].text.length, 100);

    // compress_str() drops four of the five repeated spaces, and
    // tty_putstr() nulls the split space itself out of the first row.
    const compressed = ttyTextWindowData([{
        text: `${'A'.repeat(65)}     ${'B'.repeat(20)}`,
        color: 4,
        attr: 1,
    }], 80);
    assert.deepEqual(compressed.lines.map(({ text }) => text), [
        'A'.repeat(65),
        'B'.repeat(20),
    ]);
    assert.equal(compressed.lines[1].color, 4);
    assert.equal(compressed.lines[1].attr, 1);
});

test('NHW_MENU text uses H2344_BROKEN right-half geometry', () => {
    const state = menuState();
    const layout = ttyMenuTextLayout(state, [
        'Things that are here:',
        'a dart',
        'a food ration',
    ]);

    assert.deepEqual(
        [
            layout.firstColumn,
            layout.lineColumn,
            layout.promptColumn,
            layout.promptRow,
            layout.maxcol,
        ],
        [40, 41, 41, 3, 22],
    );

    const terminalHeight = ttyMenuTextLayout(
        state,
        Array.from({ length: 24 }, (_, index) => `line ${index}`),
    );
    assert.equal(terminalHeight.clearsScreen, true);
    assert.equal(terminalHeight.firstColumn, 0);

    state.iflags.menu_overlay = false;
    const overlayDisabled = ttyMenuTextLayout(
        state,
        ['Things that are here:', 'a dart'],
    );
    assert.equal(overlayDisabled.clearsScreen, true);
    assert.equal(overlayDisabled.firstColumn, 0);
    state.iflags.menu_overlay = true;

    // An over-wide line can force offx to zero while overlay remains enabled.
    // C skips the initial clear in that case, then docrt() performs the full
    // repair at dismissal. This separates clearsScreen from fullRepair.
    const fullRepairWithoutClear = ttyMenuTextLayout(
        state,
        [`${utf8Text('\u00e9').repeat(38)} TAIL`],
    );
    assert.equal(fullRepairWithoutClear.clearsScreen, false);
    assert.equal(fullRepairWithoutClear.fullRepair, true);
});

test('NHW_MENU text waits at --More-- and repairs through docorner',
    async () => {
        const state = menuState('x ');
        const boundaries = [];
        state._preNhgetchHook = () => boundaries.push({
            rows: Array.from({ length: 4 }, (_, row) => rowText(state, row)),
            cursor: [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
        });

        assert.equal(await displayTtyMenuTextWindow(state, [
            'Things that are here:',
            'a dart',
            'a food ration',
        ]), ' '.charCodeAt(0));

        assert.equal(boundaries.length, 2);
        assert.deepEqual(boundaries[0], boundaries[1]);
        assert.deepEqual(boundaries[0], {
            rows: [
                `${' '.repeat(41)}Things that are here:`,
                `${' '.repeat(41)}a dart`,
                `${' '.repeat(41)}a food ration`,
                `${' '.repeat(41)}--More--`,
            ],
            // dmore() begins at layout column 41 and advances eight cells for
            // the complete source prompt, leaving the cursor at column 49 on
            // the fourth (zero-based row 3) line.
            cursor: [49, 3],
        });
        assert.equal(rowText(state, 4), 'NetHack, Copyright 1985-2026');
        assert.equal(rowText(state, 3), '');
    });

test('NHW_MENU text emits ASCII at recorder-byte columns', async () => {
    const state = menuState(' ');
    let boundary = null;
    state._preNhgetchHook = () => {
        const layout = ttyMenuTextLayout(state, [
            'Things that are here:',
            utf8Text('a \u00e9X \u20acY \ud83d\ude00Z'),
            utf8Text('\u00e9X'),
        ]);
        boundary = {
            layout,
            row: state.nhDisplay.grid[1].map((cell) => cell.ch),
            leadingHighRow: state.nhDisplay.grid[2].map((cell) => cell.ch),
            style: {
                color: state.nhDisplay.grid[1][layout.lineColumn].color,
                attr: state.nhDisplay.grid[1][layout.lineColumn].attr,
            },
        };
    };

    // This class-heading label exercises the same styled-row shape used by
    // #vanquished; the chosen style makes metadata loss visible in setCell.
    await displayTtyMenuTextWindow(state, [
        'Things that are here:',
        // X, Y, and Z follow two-, three-, and four-byte code points. Their
        // columns pin curx's increment for each recorder byte.
        utf8Text('a \u00e9X \u20acY \ud83d\ude00Z'),
        // process_text_window() sends the first byte through g_putch().
        utf8Text('\u00e9X'),
    ]);

    const start = boundary.layout.lineColumn;
    assert.equal(boundary.row[start], 'a');
    assert.equal(boundary.row[start + 4], 'X');
    assert.equal(boundary.row[start + 9], 'Y');
    assert.equal(boundary.row[start + 15], 'Z');
    assert.deepEqual(boundary.style, { color: 8, attr: 0 });
    // Recorder patch 006 ignores these signed high-bit bytes after cl_end()
    // cleared the row, so each occupied byte column remains a plain space.
    for (const offset of [2, 3, 6, 7, 8, 11, 12, 13, 14])
        assert.equal(boundary.row[start + offset], ' ');
    // process_text_window() sends the high-bit lead byte through g_putch().
    // Recorder patch 006 strips its high bit there and, unlike its putchar()
    // hooks, does not undo the loop's pre-increment of curx, so it stores 'C'
    // one column right of the byte's own cell. That cell keeps the blank
    // cl_end() left; the signed continuation byte is ignored, and X lands at
    // byte offset two. The C recordings recordings/wintty.c/
    // utf8-symset-text-window-first-byte.session.json (every first byte under
    // H_UTF8) and recordings/topl.c/decgraphics-history-high-first-byte.session.json
    // (a DECgraphics glyph opening a Message History line) both leave the
    // first byte's own column blank.
    assert.equal(boundary.leadingHighRow[start], ' ');
    assert.equal(boundary.leadingHighRow[start + 1], 'C');
    assert.equal(boundary.leadingHighRow[start + 2], 'X');
});

test('NHW_MENU text applies each source line attribute', async () => {
    const state = menuState(' ');
    const writes = [];
    const setCell = state.nhDisplay.setCell.bind(state.nhDisplay);
    state.nhDisplay.setCell = (column, row, ch, color, attr) => {
        // The first row starts at column 41; capture its first three glyphs
        // to pin the supplied color 8 and inverse attribute.
        if (row === 0 && column >= 41 && column <= 43
            && attr === ATR_INVERSE) writes.push({ ch, color, attr });
        return setCell(column, row, ch, color, attr);
    };

    await displayTtyMenuTextWindow(state, [
        { text: 'Dog or other canine', attr: ATR_INVERSE, color: 8 },
    ]);

    assert.deepEqual(writes.slice(-3), [
        { ch: 'D', color: 8, attr: ATR_INVERSE },
        { ch: 'o', color: 8, attr: ATR_INVERSE },
        { ch: 'g', color: 8, attr: ATR_INVERSE },
    ]);
});

test('NHW_MENU text honors disabled overlays and paginates full-screen text',
    async () => {
        const state = menuState(' ');
        state.iflags = { ...state.iflags, menu_overlay: false };
        const boundaries = [];
        state._preNhgetchHook = () => boundaries.push({
            first: rowText(state, 0),
            cursor: [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
        });

        await displayTtyMenuTextWindow(state, [
            'Things that are here:',
            'a dart',
        ]);
        assert.deepEqual(boundaries, [{
            first: 'Things that are here:',
            // A clear-screen layout starts at column 0; dmore()'s menu offset
            // plus the eight-character prompt leaves column 9 on row 2.
            cursor: [9, 2],
        }]);

        const paged = menuState('  ');
        paged.nhDisplay.clearRow(0);
        paged.nhDisplay.setCell(17, 5, 'Z', 2, 1);
        paged.nhDisplay.setCursor(13, 7);
        const before = structuredClone(paged.nhDisplay.grid);
        const cursorBefore = [
            paged.nhDisplay.cursorCol,
            paged.nhDisplay.cursorRow,
        ];
        const pagedBoundaries = [];
        paged._preNhgetchHook = () => pagedBoundaries.push({
            first: rowText(paged, 0),
            lastContent: rowText(paged, 22),
            footer: rowText(paged, 23),
            cursor: [paged.nhDisplay.cursorCol, paged.nhDisplay.cursorRow],
        });

        await displayTtyMenuTextWindow(
            paged,
            Array.from({ length: 42 }, (_, index) => `line ${index}`),
        );

        assert.equal(pagedBoundaries.length, 2);
        assert.deepEqual(pagedBoundaries[0], {
            first: 'line 0',
            lastContent: 'line 22',
            footer: ' --More--',
            cursor: [9, 23],
        });
        assert.deepEqual(pagedBoundaries[1], {
            first: 'line 23',
            lastContent: '',
            footer: '',
            cursor: [9, 19],
        });
        assert.deepEqual(paged.nhDisplay.grid, before);
        assert.deepEqual(
            [paged.nhDisplay.cursorCol, paged.nhDisplay.cursorRow],
            cursorBefore,
        );
        assert.equal(paged.nhDisplay.inputQueueLength, 0);
    });

test('pre-player text dismissal clears status flags without painting', async () => {
    const state = menuState('  ');
    state.disp = { botl: true, time_botl: true, botlx: false };

    await displayTtyMenuTextWindow(
        state,
        Array.from({ length: 42 }, (_, index) => `help ${index}`),
    );

    assert.deepEqual(state.disp, {
        botl: false,
        time_botl: false,
        botlx: false,
    });
    assert.equal(state.gb?.status_hilite_value, undefined);
    for (const row of [22, 23])
        assert.equal(rowText(state, row), '', `status row ${row} stays blank`);

    const disabled = menuState('  ');
    disabled.gb ??= {};
    disabled.gb.bot_disabled = true;
    disabled.disp = { botl: true, time_botl: true, botlx: false };
    await displayTtyMenuTextWindow(
        disabled,
        Array.from({ length: 42 }, (_, index) => `help ${index}`),
    );
    assert.deepEqual(disabled.disp, {
        botl: true,
        time_botl: true,
        botlx: true,
    });
});

test('NHW_MENU text dismisses a pending topline before drawing the window',
    async () => {
        // Two spaces dismiss the pending-message More and the menu More in
        // source order. The hook records both complete input boundaries.
        const state = menuState('  ');
        await ttyPline('A pending message.', state);
        const boundaries = [];
        state._preNhgetchHook = () => boundaries.push({
            first: rowText(state, 0),
            second: rowText(state, 1),
            cursor: [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
        });

        await displayTtyMenuTextWindow(state, [
            'Things that are here:',
            utf8Text('a caf\u00e9'),
        ]);

        assert.equal(boundaries.length, 2);
        assert.deepEqual(boundaries[0], {
            first: 'A pending message.--More--',
            second: '',
            // Eighteen message bytes plus the eight-byte More prompt.
            cursor: [26, 0],
        });
        assert.equal(boundaries[1].first.endsWith('Things that are here:'), true);
        assert.equal(boundaries[1].second.endsWith('a caf'), true);
        assert.deepEqual(boundaries[1].cursor, [49, 2]);
        assert.equal(state.nhDisplay.inputQueueLength, 0);
    });

// C ref: wintty.c tty_display_nhwindow()'s NHW_MENU arm (1919-1941).
// After tty_yn_function() answers a prompt, the corner-menu path still calls
// tty_clear_nhwindow(WIN_MESSAGE), so an acknowledged prompt cannot remain
// underneath the first menu line.
test('NHW_MENU text clears an acknowledged topline before drawing', async () => {
    const state = menuState('y ');
    await tty_yn_function('Do you want to see your attributes?',
        'ynq', 'n', state);
    assert.equal(rowText(state, 0),
        'Do you want to see your attributes? [ynq] (n)');

    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push(rowText(state, 0));
    await displayTtyMenuTextWindow(state, [
        'Vanquished creatures:',
        '',
    ]);

    assert.deepEqual(boundaries, [
        `${' '.repeat(41)}Vanquished creatures:`,
    ]);
    assert.equal(state.nhDisplay.inputQueueLength, 0);
});

// C ref: wintty.c tty_display_nhwindow(WIN_MESSAGE, FALSE) (1873-1884).
// A nonblocking message-window display retires TOPLINE_NON_EMPTY without
// erasing its physical row; invent.c uses that state before a corner menu.
test('nonblocking message display retires but does not erase acknowledged topline', async () => {
    const state = menuState('y');
    await tty_yn_function('Do you want to continue?', 'yn', 'n', state);
    const before = rowText(state, 0);

    await displayPendingTtyMessageWindow(state);

    assert.equal(rowText(state, 0), before);
    assert.equal(state.nhDisplay.toplin, TOPLINE_EMPTY);
});

test('NHW_MENU text restores partial and full byte-window regions', async () => {
    for (const [label, overlay, line] of [
        // A short two-byte name retains the right-side overlay.
        ['partial', true, utf8Text('a caf\u00e9')],
        // Disabled overlays clear first and restore the complete display.
        ['full', false, utf8Text('a \u20ac and \ud83d\ude00')],
    ]) {
        const state = menuState(' ');
        state.iflags = { ...state.iflags, menu_overlay: overlay };
        // Row zero belongs to WIN_MESSAGE, so begin after the caller has
        // cleared it. Distinct attributes pin restoration as well as text.
        state.nhDisplay.clearRow(0);
        state.nhDisplay.setCell(17, 5, label[0], 2, 1);
        state.nhDisplay.setCursor(13, 7);
        const before = structuredClone(state.nhDisplay.grid);
        const cursorBefore = [
            state.nhDisplay.cursorCol,
            state.nhDisplay.cursorRow,
        ];

        await displayTtyMenuTextWindow(state, [
            'Things that are here:',
            line,
        ]);

        assert.deepEqual(state.nhDisplay.grid, before, label);
        if (!overlay) {
            assert.deepEqual(
                [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
                cursorBefore,
                label,
            );
        }
    }
});

test('narrow tty menus overlay the right half and restore it on dismissal', async () => {
    const state = menuState();
    const layout = ttyMenuLayout(state, confirmation);
    assert.deepEqual(
        [layout.firstColumn, layout.startColumn, layout.footerRow],
        [40, 41, 7],
    );

    const rendered = renderTtyMenu(state, confirmation);
    assert.equal(rowText(state, 0).slice(41), 'Is this ok? [ynq]');
    assert.equal(rowText(state, 2).slice(41),
        'Pick the neutral female human Ranger');
    assert.equal(rowText(state, 4).slice(41), 'y * Yes; start game');
    assert.equal(state.nhDisplay.grid[0][41].attr, 1);
    assert.deepEqual(
        [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
        [47, 7],
    );

    await dismissTtyMenu(state, rendered);
    assert.equal(rowText(state, 4), 'NetHack, Copyright 1985-2026');
});

test('corner rendering reserves the extra docorner row until dismissal', async () => {
    const state = menuState();
    const spec = confirmation;
    const layout = ttyMenuLayout(state, spec);
    assert.equal(layout.fullScreen, false);

    // process_menu_window() clears item and footer rows, while the later
    // docorner(offx, maxrow + 1, 0) repair reaches one row farther.
    state.nhDisplay.setCell(layout.firstColumn, layout.maxrow, 'Z', 2, 1);
    const rendered = renderTtyMenu(state, spec);
    assert.equal(
        state.nhDisplay.grid[layout.maxrow][layout.firstColumn].ch,
        'Z',
    );

    await dismissTtyMenu(state, rendered);
    assert.equal(
        state.nhDisplay.grid[layout.maxrow][layout.firstColumn].ch,
        'Z',
    );
});

test('gameplay corner dismissal keeps the C-cleared status suffix blank',
    async () => {
        const state = menuState();
        // Twenty short rows plus the title keep this a corner menu while its
        // docorner(maxrow + 1) repair reaches the two-row status window on
        // the default 24-row TTY. The caller holds bot_disabled during menu
        // selection, so bot() leaves its newly cleared cells blank.
        const spec = {
            title: 'Inventory actions',
            lines: Array.from({ length: 20 }, (_, index) => `action ${index}`),
        };
        const layout = ttyMenuLayout(state, spec);
        assert.equal(layout.fullScreen, false);
        assert.ok(layout.maxrow + 1
            > state.nhDisplay.rows - status_window_rows());

        const statusRow = state.nhDisplay.rows - status_window_rows();
        // Column 3 is left of the repair; repairColumn + 3 is inside the
        // suffix docorner clears on both status rows. Arbitrary styled
        // markers make the C clear boundary visible without depending on
        // status wording.
        const leftStatusColumn = 3;
        const staleStatusColumn = layout.repairColumn + 3;
        const secondStatusRow = statusRow + 1;
        state.nhDisplay.setCell(leftStatusColumn, statusRow, 'L', 2, 1);
        state.nhDisplay.setCell(staleStatusColumn, statusRow, 'S', 4, 2);
        state.nhDisplay.setCell(staleStatusColumn, secondStatusRow, 'T', 4, 2);
        // C docorner() positions at xmin before cl_end(): the first repaired
        // cell must clear, while its immediate left neighbor must survive.
        // Nondefault colors and attributes distinguish clearing from a blank
        // glyph that retains the old style on either repaired status row.
        for (const row of [statusRow, secondStatusRow]) {
            state.nhDisplay.setCell(layout.repairColumn - 1, row, 'B', 2, 1);
            state.nhDisplay.setCell(layout.repairColumn, row, 'C', 4, 2);
        }
        // This map-row marker sits behind the menu and must still be restored
        // from the pre-menu base frame after the status suffix is cleared.
        state.nhDisplay.setCell(60, 5, '@', 3, 1);
        state.gb = { bot_disabled: true };
        state.disp = { botlx: false };

        const rendered = renderTtyMenu(state, spec);
        await dismissTtyMenu(state, rendered);

        assert.deepEqual(
            [
                state.nhDisplay.grid[statusRow][leftStatusColumn].ch,
                state.nhDisplay.grid[statusRow][leftStatusColumn].color,
                state.nhDisplay.grid[statusRow][leftStatusColumn].attr,
            ],
            ['L', 2, 1],
        );
        assert.deepEqual(
            [
                state.nhDisplay.grid[statusRow][staleStatusColumn].ch,
                state.nhDisplay.grid[statusRow][staleStatusColumn].color,
                state.nhDisplay.grid[statusRow][staleStatusColumn].attr,
            ],
            [' ', NO_COLOR, 0],
        );
        assert.deepEqual(
            [
                state.nhDisplay.grid[secondStatusRow][staleStatusColumn].ch,
                state.nhDisplay.grid[secondStatusRow][staleStatusColumn].color,
                state.nhDisplay.grid[secondStatusRow][staleStatusColumn].attr,
            ],
            [' ', NO_COLOR, 0],
        );
        for (const row of [statusRow, secondStatusRow]) {
            const before = state.nhDisplay.grid[row][layout.repairColumn - 1];
            const first = state.nhDisplay.grid[row][layout.repairColumn];
            assert.deepEqual([before.ch, before.color, before.attr], ['B', 2, 1]);
            assert.deepEqual(
                [first.ch, first.color, first.attr],
                [' ', NO_COLOR, 0],
            );
        }
        assert.equal(state.nhDisplay.grid[5][60].ch, '@');
        assert.equal(state.disp.botlx, true);

        const eraseStart = WINTTY_C.indexOf('erase_menu_or_text(\n');
        const eraseEnd = WINTTY_C.indexOf('\n}\n', eraseStart);
        const erase = WINTTY_C.slice(eraseStart, eraseEnd);
        assert.match(erase,
            /docorner\(\(int\) cw->offx, cw->maxrow \+ 1, 0\);/u);
        const cornerStart = WINTTY_C.indexOf('docorner(\n');
        const cornerEnd = WINTTY_C.indexOf('\n}\n', cornerStart);
        const corner = WINTTY_C.slice(cornerStart, cornerEnd);
        const clear = corner.indexOf('cl_end();');
        const redraw = corner.indexOf('row_refresh(');
        const bottomDamage = corner.indexOf('disp.botlx = TRUE;');
        const update = corner.indexOf('bot();', bottomDamage);
        assert.ok(clear >= 0 && clear < redraw);
        assert.ok(redraw < bottomDamage && bottomDamage < update);
    });

test('corner dismissal marks bottom damage when docorner ends at status origin',
    async () => {
        const state = menuState();
        const statusRow = state.nhDisplay.rows - status_window_rows();
        // Eighteen menu lines place the exclusive docorner end exactly at
        // row 22 on the default 24-row, two-status-row TTY. C still sets
        // disp.botlx at this equality even though it clears no status cell.
        const spec = {
            title: 'Inventory actions',
            lines: Array.from({ length: 18 }, (_, index) => `action ${index}`),
        };
        const layout = ttyMenuLayout(state, spec);
        assert.equal(layout.maxrow + 1, statusRow);
        assert.equal(layout.fullScreen, false);

        // This marker begins at the first untouched status row; the equality
        // boundary leaves its pixels alone while recording bottom damage. A
        // nondefault color/attribute pair makes style preservation observable.
        const statusMarkerColumn = layout.repairColumn + 3;
        state.nhDisplay.setCell(statusMarkerColumn, statusRow, 'S', 4, 2);
        state.gb = { bot_disabled: true };
        state.disp = { botlx: false };
        const rendered = renderTtyMenu(state, spec);

        await dismissTtyMenu(state, rendered);

        assert.deepEqual(
            [
                state.nhDisplay.grid[statusRow][statusMarkerColumn].ch,
                state.nhDisplay.grid[statusRow][statusMarkerColumn].color,
                state.nhDisplay.grid[statusRow][statusMarkerColumn].attr,
            ],
            ['S', 4, 2],
        );
        assert.equal(state.disp.botlx, true);

        const cornerStart = WINTTY_C.indexOf('docorner(\n');
        const cornerEnd = WINTTY_C.indexOf('\n}\n', cornerStart);
        const corner = WINTTY_C.slice(cornerStart, cornerEnd);
        assert.match(corner,
            /ymax >= \(int\) wins\[WIN_STATUS\]->offy/u);
        assert.match(corner, /disp\.botlx = TRUE;[\s\S]*?bot\(\);/u);
    });

test('a 24-row role menu becomes full-screen', () => {
    const state = menuState();
    const lines = Array.from({ length: 21 }, (_, index) => `line ${index}`);
    const spec = { title: 'Pick a role or profession', lines };
    const rendered = renderTtyMenu(state, spec);

    assert.equal(rendered.layout.fullScreen, true);
    assert.equal(rendered.layout.startColumn, 1);
    assert.equal(rowText(state, 0), ' Pick a role or profession');
    assert.equal(rowText(state, 23), ' (end)');
    assert.deepEqual(
        [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
        [7, 23],
    );
});

// C ref: wintty.c erase_menu_or_text() (966-984). A column-zero gameplay
// menu is repaired by docrt(), not by restoring the terminal cells saved when
// the menu opened. Deliberately corrupting that saved frame distinguishes the
// two: the model-backed hero must replace it during dismissal.
test('a full-screen gameplay menu redraws the map instead of its saved frame',
    async () => {
        const state = menuState();
        state.level = new GameMap();
        for (let x = 1; x < COLNO; ++x) {
            for (let y = 0; y < ROWNO; ++y) {
                const location = state.level.at(x, y);
                location.typ = ROOM;
                location.lit = true;
            }
        }
        state.u = {
            ux: 12,
            uy: 5,
            uz: { dnum: 0, dlevel: 1 },
            uhp: 1,
            uhpmax: 1,
            ulevel: 1,
            uen: 0,
            uenmax: 0,
            uac: 10,
            ualign: { type: 0 },
            acurr: { a: [10, 10, 10, 10, 10, 10] },
            // u_init.c zeroProperties() gives weight_cap() initialized masks
            // while flush_screen() renders the status row.
            uprops: Array.from({ length: LAST_PROP + 1 }, () => ({
                intrinsic: 0,
                extrinsic: 0,
                blocked: 0,
            })),
            uroleplay: {},
        };
        state.dungeons = [{ depth_start: 1 }];
        state.urole = {
            name: { m: 'Wizard' },
            rank: { m: 'Evoker' },
        };
        state.plname = 'Hero';
        state.moves = 1;
        state.flags = {};
        state.gb = { bot_disabled: true };
        initialize_symbols_from_options({ flags: {} }, state);
        init_vision_globals();
        vision_reset();
        vision_recalc(0);
        tty_raw_print(state, 'diagnostic before map display');
        assert.equal(state.nhDisplay.nomuxRaw.rawprint, 1);
        await flush_screen(1);
        // display.c flush_screen() finishes with display_nhwindow(WIN_MAP).
        assert.equal(state.nhDisplay.nomuxRaw.rawprint, 0);
        assert.equal(state.nhDisplay.nomuxRaw.active, true);

        // Map coordinate (12,5) occupies tty cell (11,6). The display model
        // and map memory still contain the hero while only the cached frame
        // is changed to X before renderTtyMenu() takes its snapshot.
        state.nhDisplay.setCell(11, 6, 'X', 2, 1);
        const rendered = renderTtyMenu(state, {
            title: 'Full-screen gameplay menu',
            lines: Array.from({ length: 21 }, (_, index) => `line ${index}`),
        });

        await dismissTtyMenu(state, rendered);

        assert.equal(state.nhDisplay.grid[6][11].ch, '@');
        assert.deepEqual(
            [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
            [11, 6],
        );
        assert.equal(rowText(state, 22), '');
        assert.equal(rowText(state, 23), '');
        assert.equal(state.disp.botlx, true);
    });

// C ref: wintty.c erase_menu_or_text() (966-984) repairs a full-screen menu
// with `docrt(); flush_screen(1)`.  display.c cls() blanks the whole physical
// screen, docrt_flags() replays the map alone and sets disp.botlx, and
// flush_screen() spends that flag on bot().  So a map cell comes back from the
// remembered frame and a status cell does not: only bot() can write the status
// rows, and it writes them from the status window's own data.
test('a full-screen gameplay menu restores its map and repaints its status',
    async () => {
        const state = menuState();
        state.nhDisplay.setCell(12, 5, '@', 3, 1);
        // Row 22 is the first of the two-row status window on a 24-row
        // terminal, which is where docrt()'s cls() and bot() disagree with a
        // plain frame restore.
        state.nhDisplay.setCell(30, 22, 'S', 4, 2);
        state.nhDisplay.setCursor(12, 5);
        const lines = Array.from({ length: 21 }, (_, index) => `line ${index}`);
        const rendered = renderTtyMenu(state, {
            title: 'Full-screen gameplay menu',
            lines,
        });

        await dismissTtyMenu(state, rendered);

        assert.deepEqual(
            [
                state.nhDisplay.grid[5][12].ch,
                state.nhDisplay.grid[5][12].color,
                state.nhDisplay.grid[5][12].attr,
            ],
            ['@', 3, 1],
        );
        // C's screen clear leaves terminal-default foreground, represented by
        // NO_COLOR in GameDisplay. This reset game has no hero, so bot() lays
        // out two empty status rows and column 30 keeps the blank.
        assert.deepEqual(
            [
                state.nhDisplay.grid[22][30].ch,
                state.nhDisplay.grid[22][30].color,
                state.nhDisplay.grid[22][30].attr,
            ],
            [' ', NO_COLOR, 0],
        );
        // bot() ran, so it spent the disp.botlx that docrt_flags() set.
        assert.equal(state.disp.botlx, false);
        assert.deepEqual(
            [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
            [12, 5],
        );
    });

// C ref: botl.c bot() (254-256), the gb.bot_disabled early return, reached
// through wintty.c erase_menu_or_text()'s flush_screen(1).  windows.c
// select_menu() (1861) holds the flag up for as long as a menu owns the
// screen, so the status rows a full-screen menu covered stay blank while the
// command that opened it puts a second window in their place.
test('a full-screen menu dismissed under bot_disabled leaves the status blank',
    async () => {
        const state = menuState();
        // Row 21 is the map's last row and rows 22 and 23 are the two-row
        // status window: the blanking has to reach both status rows and stop
        // at the map.
        state.nhDisplay.setCell(30, 21, 'M', 4, 2);
        state.nhDisplay.setCell(30, 22, 'S', 4, 2);
        state.nhDisplay.setCell(30, 23, 'T', 4, 2);
        const lines = Array.from({ length: 21 }, (_, index) => `line ${index}`);
        const rendered = renderTtyMenu(state, {
            title: 'Full-screen gameplay menu',
            lines,
        });
        state.gb = { bot_disabled: true };

        await dismissTtyMenu(state, rendered);

        assert.equal(state.nhDisplay.grid[21][30].ch, 'M');
        assert.equal(rowText(state, 22), '');
        assert.equal(rowText(state, 23), '');
        // bot() returned before clearing it, so the pending repaint survives
        // for the next enabled pass.
        assert.equal(state.disp.botlx, true);
    });

// C ref: wintty.c tty_create_nhwindow()'s NHW_STATUS arm (896-914) sizes
// wins[WIN_STATUS] at iflags.wc2_statuslines rows and pins it to the bottom of
// the terminal, so cls() leaves three blank rows rather than two under
// statuslines:3.  Every other case in this file runs at the default two and
// cannot see the third, which is what makes a hardcoded 2 in
// erase_menu_or_text()'s loop invisible: it would leave the top status row
// carrying whatever the covered frame held, on every full-screen dismissal.
test('a full-screen menu blanks all three status rows under statuslines:3',
    async () => {
        const state = menuState();
        state.iflags = { ...state.iflags, wc2_statuslines: 3 };
        // With three status rows on a 24-row terminal the status window is
        // rows 21 to 23 and the map's last row is 20.  Row 21 is the one only
        // a three-row window reaches; row 20 is the boundary the loop must not
        // cross.
        state.nhDisplay.setCell(30, 20, 'M', 4, 2);
        state.nhDisplay.setCell(30, 21, 'X', 4, 2);
        state.nhDisplay.setCell(30, 22, 'S', 4, 2);
        state.nhDisplay.setCell(30, 23, 'T', 4, 2);
        const lines = Array.from({ length: 21 }, (_, index) => `line ${index}`);
        const rendered = renderTtyMenu(state, {
            title: 'Full-screen gameplay menu',
            lines,
        });
        // bot_disabled keeps botl.c bot() from repainting the rows the repair
        // blanked, which is what leaves the blanking itself observable.
        state.gb = { bot_disabled: true };

        await dismissTtyMenu(state, rendered);

        assert.equal(state.nhDisplay.grid[20][30].ch, 'M', 'the map is intact');
        assert.equal(rowText(state, 21), '');
        assert.equal(rowText(state, 22), '');
        assert.equal(rowText(state, 23), '');
        assert.equal(state.disp.botlx, true);
    });

// C ref: wintty.c tty_dismiss_nhwindow()'s NHW_TEXT and NHW_MENU arms, which
// both end in erase_menu_or_text().  A column-zero window takes its
// `docrt(); flush_screen(1)` branch, and cls() inside docrt() blanks the status
// rows that nothing in docrt_flags() paints again.  A repair that restored the
// covered frame instead would hand back whatever those rows held, so each
// caller is dismissed here with the status rows dirty and asserted to leave
// them blank with the repaint still pending.
test('a full-screen text window leaves the status rows blank and pending',
    async () => {
        for (const [label, open] of [
            ['NHW_TEXT', (state) => displayTtyTextWindow(state, [
                { text: 'Text window line one' },
                { text: 'Text window line two' },
            ])],
            // menu_overlay false is what makes ttyMenuTextLayout() clear the
            // screen and take offx to 0, which is this caller's fullRepair arm.
            ['NHW_MENU text', (state) => displayTtyMenuTextWindow(state, [
                'Things that are here:',
                'a dart',
            ])],
        ]) {
            const state = menuState(' ');
            state.iflags = { ...state.iflags, menu_overlay: false };
            state.nhDisplay.setCell(30, 10, '@', 3, 1);
            // The two-row status window of a 24-row terminal.
            state.nhDisplay.setCell(30, 22, 'S', 4, 2);
            state.nhDisplay.setCell(30, 23, 'T', 4, 2);
            state.gb = { bot_disabled: true };

            await open(state);

            assert.equal(state.nhDisplay.grid[10][30].ch, '@',
                         `${label} restores the frame it covered`);
            assert.equal(rowText(state, 22), '', `${label} blanks row 22`);
            assert.equal(rowText(state, 23), '', `${label} blanks row 23`);
            assert.equal(state.disp.botlx, true,
                         `${label} leaves the repaint pending`);
        }
    });

// C ref: wintty.c process_menu_window() turns a page inside the window
// tty_display_nhwindow() already opened, so the base window
// tty_dismiss_nhwindow() repairs with docrt() is the one the first page
// covered, not the page a later one replaced.
test('a paged full-screen menu restores the frame its first page covered',
    async () => {
        const state = menuState();
        state.nhDisplay.setCell(12, 5, '@', 3, 1);
        state.nhDisplay.setCursor(12, 5);
        // Two pages: 23 lines fill the first page and the title pair plus the
        // twenty-fourth line spill onto a second.
        const lines = Array.from({ length: 24 }, (_, i) => `line ${i}`);
        const spec = { title: 'Paged gameplay menu', lines };
        const first = renderTtyMenu(state, spec, 0);
        assert.equal(first.layout.pageCount, 2);
        assert.equal(first.layout.fullScreen, true);
        const second = renderTtyMenu(state, spec, 1, first);

        await dismissTtyMenu(state, second);

        assert.deepEqual(
            [
                state.nhDisplay.grid[5][12].ch,
                state.nhDisplay.grid[5][12].color,
                state.nhDisplay.grid[5][12].attr,
            ],
            ['@', 3, 1],
        );
        assert.deepEqual(
            [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
            [12, 5],
        );
    });

// C ref: wintty.c tty_display_nhwindow()'s NHW_MENU arm (1921-1922).
test('a menu flushes an unacknowledged top line before it draws',
    async () => {
        // One space dismisses the pending-message More; 'y' answers the menu.
        const state = menuState(' y');
        await ttyPline('A pending message.', state);
        const boundaries = [];
        state._preNhgetchHook = () => boundaries.push(rowText(state, 0));

        await selectTtyMenu(state, confirmation);

        // The More boundary comes first, and the menu covers row 0 only after
        // the player has acknowledged it.
        assert.equal(boundaries.length, 2);
        assert.equal(boundaries[0], 'A pending message.--More--');
        // The whole row, not merely the absence of '--More--':
        // tty_clear_nhwindow(WIN_MESSAGE) blanked it and the overlay menu's
        // own title is all that is left on it, at the menu's offx + 1.
        assert.equal(
            boundaries[1], `${' '.repeat(41)}Is this ok? [ynq]`,
        );
        assert.equal(state.nhDisplay.inputQueueLength, 0);
    });

// C ref: wintty.c tty_display_nhwindow()'s NHW_MESSAGE arm (1874-1877):
// `more(); ttyDisplay->toplin = TOPLINE_NEED_MORE; tty_clear_nhwindow(window)`.
// The restore is what sends the clear down its home()/cl_end() branch. For an
// overlay menu the arm below repeats the clear, but a full-screen one clears
// the screen from the menu's own origin and never touches row 0, so this is
// the only thing that removes the acknowledged message -- and on dismissal
// erase_menu_or_text() -> docrt() leaves the row blank.
test('a full-screen menu clears the acknowledged top line', async () => {
    // One space dismisses the pending-message More; 'y' answers the menu.
    const state = menuState(' y');
    await ttyPline('A pending message.', state);
    // wintty.c tty_display_nhwindow() shows a menu full-screen when
    // iflags.menu_overlay is off, however short the menu is.
    state.iflags.menu_overlay = false;

    await selectTtyMenu(state, confirmation);

    assert.equal(rowText(state, 0), '');
    assert.deepEqual(
        [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow], [0, 0],
    );
});

test('state-parameterized menus read only their supplied display and hook', async () => {
    const globalState = menuState('y');
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    const foreign = windowsUp({
        nhDisplay: new GameDisplay(null),
        program_state: {},
    });
    foreign.nhDisplay.pushKey('n'.charCodeAt(0));
    const boundaries = [];
    globalState._preNhgetchHook = () => boundaries.push('global');
    foreign._preNhgetchHook = () => boundaries.push('foreign');

    assert.equal(await selectTtyMenu(foreign, confirmation), 2);
    assert.deepEqual(boundaries, ['foreign']);
    assert.equal(globalState.nhDisplay.inputQueueLength, 1);
});

test('PICK_ONE defaults, explicit selectors, and invalid keys follow tty', async () => {
    const state = menuState('x n');
    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push([
        rowText(state, 0),
        state.nhDisplay.cursorCol,
        state.nhDisplay.cursorRow,
    ]);

    const result = await selectTtyMenu(state, confirmation);

    assert.equal(result, 1);
    assert.equal(boundaries.length, 2);
    assert.deepEqual(boundaries[0], boundaries[1]);

    const explicit = menuState('n');
    assert.equal(await selectTtyMenu(explicit, confirmation), 2);
});

test('PICK_ONE MENU_SEARCH uses tty_getlin and immediately chooses a match', async () => {
    const state = menuState(':CHOOSE R?LE\n');
    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push({
        top: rowText(state, 0),
        cursor: [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
    });

    assert.equal(await selectTtyMenu(state, confirmation), 2);
    assert.deepEqual(boundaries[1], {
        top: 'Search for:',
        cursor: [12, 0],
    });
    assert.equal(boundaries.at(-1).top, 'Search for: CHOOSE R?LE');
    assert.equal(rowText(state, 4), 'NetHack, Copyright 1985-2026');

    // Search sees tty_add_menu()'s stored '-' marker even though this
    // preselected entry is initially rendered with '*'.
    const preselected = menuState(':y - yes\n');
    assert.equal(await selectTtyMenu(preselected, confirmation), 1);
});

test('an unmatched PICK_ONE search resumes the menu at its footer', async () => {
    const state = menuState(':missing\nn');
    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push({
        top: rowText(state, 0),
        cursor: [state.nhDisplay.cursorCol, state.nhDisplay.cursorRow],
    });

    assert.equal(await selectTtyMenu(state, confirmation), 2);
    assert.deepEqual(boundaries.at(-1), {
        top: '',
        cursor: [47, 7],
    });
});

test('Escape clears a pending PICK_ONE count before it can cancel', async () => {
    // 12 is multi-digit so this covers both count accumulation and the
    // source rule that one Escape clears the whole pending count.
    const state = menuState('12\x1bn');
    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push(rowText(state, 0));

    assert.equal(await selectTtyMenu(state, confirmation), 2);
    assert.equal(boundaries.length, 4);
    assert.equal(boundaries[2], boundaries[3]);

    const nul = menuState('1\0n');
    assert.equal(await selectTtyMenu(nul, confirmation), 2);
});

test('an invalid PICK_ONE key preserves a pending count', async () => {
    // 12 proves that the invalid x remains inside xwaitforspace(): Escape
    // clears the accumulated count instead of cancelling the whole menu.
    const state = menuState('12x\x1bn');
    assert.equal(await selectTtyMenu(state, confirmation), 2);
});

test('mapped page commands paginate PICK_ONE and defaults remain available', async () => {
    const state = menuState('><#z');
    state.iflags = {
        ...state.iflags,
        ...parseNethackrc('OPTIONS=menu_next_page:#').iflags,
    };
    const footers = [];
    state._preNhgetchHook = () => footers.push(
        Array.from({ length: state.nhDisplay.rows }, (_, row) => (
            rowText(state, row)
        )).find((line) => /\(\d+ of \d+\)$/u.test(line)),
    );
    const items = Array.from({ length: 22 }, (_, index) => ({
        selector: index === 21 ? 'z' : 'a',
        label: `choice ${index}`,
        value: index,
        selected: index === 0,
    }));

    const selected = await selectTtyMenu(state, {
        title: 'Synthetic paginated choice',
        titleAttr: 0,
        items,
        preselected: 0,
    });

    assert.equal(selected, 21);
    // '>' and '<' retain their defaults; the configured '#' alias is an
    // additional way to invoke MENU_NEXT_PAGE.
    assert.deepEqual(footers, [
        ' (1 of 2)',
        ' (2 of 2)',
        ' (1 of 2)',
        ' (2 of 2)',
    ]);
});

test('PICK_ONE explicit choices beat mappings and deselection updates markers', async () => {
    const explicit = menuState('#');
    explicit.iflags = {
        ...explicit.iflags,
        ...parseNethackrc('OPTIONS=menu_next_page:#').iflags,
    };
    assert.equal(await selectTtyMenu(explicit, {
        title: 'Synthetic collision',
        titleAttr: 0,
        items: [{ selector: '#', label: 'literal hash', value: 'hash' }],
    }), 'hash');

    const grouped = menuState('#');
    grouped.iflags = {
        ...grouped.iflags,
        ...parseNethackrc('OPTIONS=menu_next_page:#').iflags,
    };
    assert.equal(await selectTtyMenu(grouped, {
        title: 'Synthetic group collision',
        titleAttr: 0,
        items: [{
            selector: 'a', groupSelector: '#', label: 'alpha', value: 'a',
        }],
    }), 'a');

    const deselected = menuState('#\n');
    deselected.iflags = {
        ...deselected.iflags,
        ...parseNethackrc('OPTIONS=menu_deselect_all:#').iflags,
    };
    const markers = [];
    deselected._preNhgetchHook = () => markers.push(
        rowText(deselected, 4).slice(41),
    );
    assert.equal(await selectTtyMenu(deselected, confirmation), -1);
    assert.deepEqual(markers, [
        'y * Yes; start game',
        'y - Yes; start game',
    ]);
});

test('PICK_ONE can expose an empty commit without changing startup defaults', async () => {
    const state = menuState('\n');
    assert.equal(await selectTtyMenu(state, {
        title: 'Synthetic empty choice',
        titleAttr: 0,
        items: [{ selector: 'a', label: 'alpha', value: 'alpha' }],
        emptyValue: 'rebuild',
    }), 'rebuild');
});

test('PICK_NONE refuses every selection and ends only on a dismissal', async () => {
    // 'a' is a live selector, ':' opens the search prompt under PICK_ONE, and
    // '3' starts a count. process_menu_window() bells for the first two when
    // cw->how is PICK_NONE, so only the closing Escape ends the menu.
    const state = menuState('a:3');
    const boundaries = [];
    state._preNhgetchHook = () => boundaries.push(rowText(state, 0).slice(41));

    assert.equal(await selectTtyMenu(state, {
        title: 'Synthetic display-only menu',
        titleAttr: 0,
        how: PICK_NONE,
        items: [{ selector: 'a', label: 'alpha', value: 'alpha' }],
        cancelValue: null,
    }), null);
    // The search prompt never replaced the menu's own first row, and the menu
    // was still up for each of the five keystrokes: the first Escape only
    // cancelled the pending count.
    assert.deepEqual(
        boundaries,
        new Array(5).fill('Synthetic display-only menu'),
    );
});

test('a highlighted line keeps its style across a space run', async () => {
    // process_menu_window() prints every byte of the line, spaces included,
    // with the attribute on, and recorder patch 006 stores it in each cell.
    // record-session.mjs writes a run of five or more spaces as
    // cursor-forward movement inside that attribute, which decodes back to
    // the same cells (scripts/phase2-replay.mjs phase2Cells()).
    const state = menuState();
    const rendered = renderTtyMenu(state, {
        title: null,
        lines: [{ text: 'A    B     C', attr: 1 }],
    });
    const { startColumn } = rendered.layout;
    const attrs = [];
    for (let index = 0; index < 12; ++index)
        attrs.push(state.nhDisplay.grid[0][startColumn + index].attr);
    // 'A', four spaces, 'B', five spaces, 'C': all twelve cells inverse.
    assert.deepEqual(attrs, new Array(12).fill(1));
    await dismissTtyMenu(state, rendered);
});

// C ref: wintty.c process_menu_window():1456-1490. The draw loop walks
// curr->str one byte at a time and advances ttyDisplay->curx once per byte,
// so a multibyte character covers as many cells as it has bytes. Recorder
// patch 006 hands each of those bytes to nomux_putch() as a signed char,
// which ignores every high-bit one and leaves that cell as the preceding
// clear left it.
test('process_menu_window emits ASCII at recorder-byte columns', () => {
    const state = menuState();
    // X, Y and Z follow two-, three- and four-byte code points, so their
    // columns pin curx's increment for every recorder byte.
    const spec = {
        title: null,
        lines: [{ text: utf8Text('a éX €Y 😀Z'), attr: 1 }],
    };

    const rendered = renderTtyMenu(state, spec);
    const start = rendered.layout.startColumn;
    const row = state.nhDisplay.grid[0];
    assert.deepEqual(
        [row[start].ch, row[start + 4].ch, row[start + 9].ch,
            row[start + 15].ch],
        ['a', 'X', 'Y', 'Z'],
    );
    assert.equal(row[start + 4].attr, 1);
    // Every byte column a high-bit byte occupies keeps the space
    // clearRegion() left there, and the line's highlight never reaches it.
    for (const offset of [2, 3, 6, 7, 8, 11, 12, 13, 14]) {
        assert.deepEqual(
            [row[start + offset].ch, row[start + offset].attr],
            [' ', 0],
            `byte column ${offset}`,
        );
    }
});

// The other half of the same guard. Recorder patch 006's nomux_putch() opens
// `if (!ttyDisplay || ch < 32) return`, so it discards a control byte for the
// same reason it discards a high-bit one: the promotion to int is what makes
// the high-bit byte negative, and both land below 32. A menu line's ESC and
// its backspace therefore leave their columns as the preceding clear left
// them, while still costing a column each.
test('process_menu_window emits no cell for a control byte', () => {
    const state = menuState();
    // 0x1b and 0x08 are the two control bytes cmd.c already reads as keys,
    // so they are the ones a line is likeliest to carry. Both sit below 32
    // and neither is 0x20, so the compressed-space run around them is
    // unaffected.
    const spec = {
        title: null,
        lines: [{ text: 'a\x1bb\x08c', attr: 1 }],
    };

    const rendered = renderTtyMenu(state, spec);
    const start = rendered.layout.startColumn;
    const row = state.nhDisplay.grid[0];
    // Each printable byte lands one column further right than the byte before
    // it, so the two control bytes were counted even though nothing was
    // written for them.
    assert.deepEqual(
        [row[start].ch, row[start + 2].ch, row[start + 4].ch],
        ['a', 'b', 'c'],
    );
    assert.equal(row[start + 2].attr, 1);
    for (const offset of [1, 3]) {
        assert.deepEqual(
            [row[start + offset].ch, row[start + offset].attr],
            [' ', 0],
            `byte column ${offset}`,
        );
    }
});

// C ref: wintty.c tty_end_menu()'s accelerator loop. It runs over every
// stored line, including the prompt and its blank separator, so an item's
// letter depends on which page its line index falls on.
test('tty_end_menu assigns a fresh accelerator run to every page', () => {
    const state = menuState();
    // 24 terminal rows give lmax == 23. The prompt and its separator take the
    // first two lines, so 21 items finish page one and the 22nd opens page two.
    const items = [];
    for (let index = 0; index < 25; ++index)
        items.push({ text: `entry ${index}`, value: index + 1 });
    // A bare string is a display-only line, which consumes no letter.
    items.splice(3, 0, 'a plain line');
    const spec = { title: 'Pick some', items, overlay: false };

    const layout = ttyMenuLayout(state, spec, 0);
    assert.equal(layout.pageSize, 23);
    assert.equal(layout.pageCount, 2);
    // The first item sits at line index 2 and takes 'a'.
    assert.equal(items[0].selector, 'a');
    assert.equal(items[2].selector, 'c');
    // The plain line takes none, so the item after it continues at 'd'.
    assert.equal(items[4].selector, 'd');
    // Line index 22 is the last of page one; line 23 opens page two at 'a'.
    // Three letters went to the items above the plain line, so the last item
    // on page one is 't' rather than 'u'.
    assert.equal(items[20].selector, 't');
    assert.equal(items[21].selector, 'a');
    assert.equal(items[25].selector, 'e');
    assert.equal(layout.lines[2].text, 'a - entry 0');

    // An item that arrives with its own selector keeps it and consumes no
    // letter, so its neighbours are unaffected.
    const explicit = [
        { text: 'help', value: 90, selector: '?' },
        { text: 'first', value: 1 },
    ];
    ttyMenuLayout(state, { title: 'x', items: explicit });
    assert.equal(explicit[0].selector, '?');
    assert.equal(explicit[1].selector, 'a');
});

// C ref: wintty.c tty_end_menu():2728-2733. `len` counts one padding cell on
// each side of the stored line, and a line that overflows is cut in place at
// `ttyDisplay->cols - 2` rather than at `cols`. That leaves the boundary
// asymmetric, which is what the four lengths below separate.
test('tty_end_menu cuts an over-wide stored line at cols - 2', () => {
    const state = menuState();
    const cols = state.nhDisplay.cols;
    // 78 is `cols - 2`, the longest line that survives whole: 78 + 2 is not
    // greater than 80. 79 is the first that is cut, and it loses exactly one
    // character. 120 is cut to the same 78 as 79, so the cut is to a fixed
    // width rather than by a fixed amount.
    const spec = {
        lines: [
            'a'.repeat(cols - 3),
            'b'.repeat(cols - 2),
            'c'.repeat(cols - 1),
            'd'.repeat(120),
        ],
        overlay: false,
    };

    const layout = ttyMenuLayout(state, spec);
    assert.deepEqual(layout.lines.map((line) => line.text.length),
        [cols - 3, cols - 2, cols - 2, cols - 2]);
    // The kept prefix is the head of the original line, not a re-fill.
    assert.equal(layout.lines[3].text, 'd'.repeat(cols - 2));
    // cw->cols takes `len`, which the cut sets to exactly ttyDisplay->cols.
    assert.equal(layout.maxrow, spec.lines.length + 1);
    assert.equal(layout.firstColumn, 0);

    // The cut reaches the drawn cells, not just the width the window
    // reserves: the last column of the 120-character line is blank, because
    // the menu starts at column 1 and the line ends after 78 more.
    renderTtyMenu(state, spec);
    assert.equal(rowText(state, 3), ` ${'d'.repeat(cols - 2)}`);
    assert.equal(state.nhDisplay.grid[3][cols - 1].ch, ' ');
});

// C ref: wintty.c tty_end_menu():2727-2733. `len` comes from strlen() and the
// cut writes a NUL at `curr->str[ttyDisplay->cols - 2]`, so both the width the
// window reserves and the offset it cuts at are byte counts.
test('tty_end_menu measures and cuts a stored menu line in bytes', () => {
    const state = menuState();
    const cols = state.nhDisplay.cols;
    const storedLine = (text) => ttyMenuLayout(
        state, { lines: [text] },
    );

    // Twenty two-byte characters store 40 bytes, so `len` is 42 and offx is
    // 80 - 42 - 1. Measuring the same line in code units would leave the
    // window at the H2344_BROKEN half-terminal cap of 40 instead.
    assert.equal(storedLine(utf8Text('é').repeat(20)).firstColumn, 37);

    // Thirty-nine of them store exactly cols - 2 == 78 bytes in 39 code
    // units: the longest line that survives whole. `len` then fills the
    // terminal and leaves no column for a right-half overlay.
    const fits = utf8Text('é').repeat(39);
    const fitsLayout = storedLine(fits);
    assert.equal(fitsLayout.lines[0].text, fits);
    assert.equal(fitsLayout.firstColumn, 0);

    // One more of them stores 80 bytes, so the cut at byte 78 falls between
    // characters and drops the fortieth whole.
    assert.equal(storedLine(utf8Text('é').repeat(40)).lines[0].text, fits);

    // An ASCII lead makes every later character start on an odd byte, so
    // byte 78 falls inside the thirty-ninth and only its lead byte survives.
    const inside = textBytes(
        storedLine(`A${utf8Text('é').repeat(40)}`).lines[0].text,
    );
    assert.equal(inside.length, cols - 2);
    // 0xC3 0xA9 is e-acute; the kept prefix ends on a lone lead byte.
    assert.deepEqual(inside.slice(-3), [0xC3, 0xA9, 0xC3]);
});

// C getline.c57 raises inread before custompline flushes; display.c2244–2255
// paints only dirty map cells, leaving the physical menu beneath the prompt.
async function gameplaySearchState(keys) {
    await runSegment({ seed: 17470011, datetime: '20630314101112',
        nethackrc: 'OPTIONS=name:Prompt,role:Tourist,race:human,gender:female,align:neutral,'
            + 'playmode:debug,!legacy,!tutorial,!splash_screen,pettype:none,!autopickup,!debug_mongen,!acoustics',
        moves: '' });
    clearTtyMessageWindow(game); // The welcome message is acknowledged before the tested prompt.
    game._ttyToplines = '';
    game.gb ??= {};
    game.gb.bot_disabled = true; // select_menu's source caller suspends status refresh.
    for (const key of keys) game.nhDisplay.pushKey(key.charCodeAt(0));
    return game;
}

test('gameplay menu search retains PICK_ONE and PICK_ANY rows beneath getlin', async () => {
    for (const how of [PICK_ONE, PICK_ANY]) {
        // Search selects Alpha; PICK_ANY needs a second newline to commit.
        const state = await gameplaySearchState(':Alpha\n' + (how === PICK_ANY ? '\n' : ''));
        const frames = [];
        state._preNhgetchHook = () => frames.push({
            top: rowText(state, 0), cells: state.nhDisplay.grid[2].map(cell => ({ ...cell })),
            inread: state.nhDisplay.inread,
        });
        const result = await selectTtyMenu(state, { how, title: 'Searchable choices',
            items: [{ selector: 'a', value: 1, label: 'Alpha' },
                    { selector: 'b', value: 2, label: 'Beta' }] });
        assert.deepEqual(result, how === PICK_ONE ? 1 : [{ value: 1, count: -1 }]);
        assert.equal(frames[1].top, 'Search for:');
        assert.deepEqual(frames[1].cells, frames[0].cells,
            'source prompt clears only WIN_MESSAGE, retaining menu row two');
        assert.equal(frames[1].inread, 1); // C inread increments exactly once per getlin.
        assert.equal(state.nhDisplay.inread, 0);
    }
});

test('getlin prompt flush writes a dirty blank glyph and preserves clean physical cells', async () => {
    const state = await gameplaySearchState('\n');
    const x = state.u.ux;
    const y = state.u.uy;
    const dirty = state.level.at(x, y);
    // C print_glyph must erase even when the dirty glyph is blank. The flush
    // prints the gbuf entry (its glyphinfo), so the blank goes there too.
    glyph_buffer_at(x, y, state).glyphinfo = { ...glyph_buffer_at(x, y, state).glyphinfo, ch: ' ' };
    tty_map_cell_at(x, y, state).ch = ' ';
    glyph_buffer_at(x, y, state).gnew = 1;
    state.nhDisplay.setCell(x - 1, y + 1, 'X', 2, 1);
    const clean = state.level.at(x + 1, y);
    glyph_buffer_at(x + 1, y, state).gnew = 0;
    state.nhDisplay.setCell(x, y + 1, 'M', 4, 2); // A physical menu cell over clean map.
    state.nhDisplay.inread = 2; // A nested read restores its caller's existing depth.
    state._preNhgetchHook = () => {
        assert.equal(state.nhDisplay.grid[y + 1][x - 1].ch, ' ');
        assert.deepEqual(state.nhDisplay.grid[y + 1][x], { ch: 'M', color: 4, attr: 2 });
        assert.equal(state.nhDisplay.inread, 3);
    };
    assert.equal(await tty_getlin('Input:', state), '');
    assert.equal(glyph_buffer_at(x, y, state).gnew, 0);
    assert.equal(state.nhDisplay.inread, 2);
});

test('getlin handles Ctrl-P history navigation and releases inread', async () => {
    const state = await gameplaySearchState('\x10x\n');
    // getline.c's `else if (doprev)` arm redraws the prompt without a
    // `continue`, so the 'x' after the recall is still typed into the line.
    assert.equal(await tty_getlin('Input:', state), 'x');
    assert.equal(state.nhDisplay.inread, 0, 'Ctrl-P must not strand prompt rendering state');
});

test('menuTitleStyle converts canonical heading attributes only for drawing', () => {
    // wintype.h inverse7 differs from captured inverse1; dim2 is invisible.
    const state = { iflags: { menu_headings: { attr: 7, color: 8 } } };
    assert.deepEqual(menuTitleStyle(state), { titleAttr: 1, titleColor: 8 });
    state.iflags.menu_headings.attr = 2;
    assert.equal(menuTitleStyle(state).titleAttr, 0);
    assert.equal(state.iflags.menu_headings.attr, 2);
});

test('PICK_ONE selected results recount bulk deselection and retain counted defaults', async () => {
    // wintty.c tty_select_menu recounts curr->selected; toggle_menu_curr
    // retains an already selected row when counting with count > 0.
    assert.match(WINTTY_C, /case MENU_UNSELECT_PAGE:\s*unset_all_on_page\(window, page_start, page_end\);/u);
    assert.match(WINTTY_C, /case MENU_UNSELECT_ALL:[\s\S]*?unset_all_on_page\(window, page_start, page_end\);/u);
    assert.match(WINTTY_C, /if \(curr->selected\)\s+n\+\+/u);
    assert.match(WINTTY_C, /if \(counting && count > 0\) \{\s*curr->count = count;/u);
    for (const [keys, expected] of [
        ['\n', [{ value: 1, count: -1 }]], // Enter retains source default.
        ['-\n', []], // MENU_UNSELECT_ALL clears every selected row.
        ['\\\n', []], // MENU_UNSELECT_PAGE clears the current-page row.
        ['a', []], // Uncounted explicit default toggles it off.
        ['1a', [{ value: 1, count: 1 }]], // Positive count keeps it selected.
        ['b', [{ value: 1, count: -1 }, { value: 2, count: -1 }]],
    ]) {
        const state = menuState(keys);
        assert.deepEqual(await selectTtyMenu(state, {
            how: PICK_ONE, returnSelections: true, title: 'Selected rows',
            items: [{ selector: 'a', value: 1, label: 'Default', selected: true },
                { selector: 'b', value: 2, label: 'Other' }],
        }), expected, JSON.stringify(keys));
    }
    // Existing scalar confirmation callers also must not revive a row which
    // the bulk command cleared before Enter.
    for (const keys of ['-\n', '\\\n'])
        assert.equal(await selectTtyMenu(menuState(keys), confirmation), -1);
});

test('PICK_ONE group accelerators need exactly one counted entry', () => {
    // wintty.c process_menu_window() (1373-1375): PICK_ANY accepts every
    // accelerator, PICK_ONE only one whose gcnt[] is exactly 1, and gcnt[]
    // (1359-1363) counts only entries whose selector differs from it.
    assert.match(WINTTY_C, /&& \(cw->how == PICK_ANY\s*\|\| gcnt\[GSELIDX\(curr->gselector\)\] == 1\)/u);
    assert.match(WINTTY_C, /if \(curr->gselector && curr->gselector != curr->selector\) \{\s*\+\+n;\s*\+\+gcnt\[GSELIDX\(curr->gselector\)\];/u);
    // '$', ')' and '[' are the def_oc_syms that pickup.c query_objlist()
    // passes for coins, weapons and armor; the letters are inventory letters.
    const gold = { selector: '$', groupSelector: '$', value: 1 };
    const dagger = { selector: 'a', groupSelector: ')', value: 2 };
    const robe = { selector: 'b', groupSelector: '[', value: 3 };
    const shield = { selector: 'c', groupSelector: '[', value: 4 };
    // Gold under USE_INVLET is its own selector, so gcnt['$'] is 0 and '$'
    // is no accelerator; ')' is counted once; '[' is counted twice.
    assert.deepEqual(
        [...menuGroupAccelerators([gold, dagger, robe, shield], PICK_ONE)],
        [')'],
    );
    // The same entries under PICK_ANY, where the count does not matter.
    assert.deepEqual(
        [...menuGroupAccelerators([gold, dagger, robe, shield], PICK_ANY)],
        ['$', ')', '['],
    );
    // Gold that is not its own selector ('d' stands for the letter
    // tty_end_menu() assigns) is counted once and becomes an accelerator.
    assert.deepEqual([...menuGroupAccelerators([
        { selector: 'd', groupSelector: '$', value: 5 }, dagger,
    ], PICK_ONE)], ['$', ')']);
    // No entry's accelerator differs from its selector: n == 0, gacc empty.
    assert.deepEqual([...menuGroupAccelerators([gold], PICK_ONE)], []);
});

test('PICK_ONE tests a group accelerator before a selector', async () => {
    // wintty.c process_menu_window()'s default arm (1737-1761): the gacc[]
    // test and its invert_all() come before the loop that looks for a
    // selector on the page.
    const arm = WINTTY_C.slice(WINTTY_C.indexOf('} else if (strchr(gacc, morc)) {'));
    assert.ok(arm.indexOf('invert_all(window, page_start, page_end, morc,') > 0);
    assert.ok(arm.indexOf('invert_all(window, page_start, page_end, morc,')
        < arm.indexOf('if (morc == curr->selector) {'));

    // 'b' is one entry's selector and another entry's only group
    // accelerator: gcnt['b'] is 1, so 'b' toggles the group (value 1) and
    // never reaches the selector's entry (value 2).
    const shadowed = () => [
        { selector: 'a', groupSelector: 'b', value: 1, label: 'grouped' },
        { selector: 'b', value: 2, label: 'selected by letter' },
    ];
    assert.equal(await selectTtyMenu(menuState('b'), {
        how: PICK_ONE, title: 'Pick one', items: shadowed(),
    }), 1);
    // Control: 'a' is only a selector.
    assert.equal(await selectTtyMenu(menuState('a'), {
        how: PICK_ONE, title: 'Pick one', items: shadowed(),
    }), 1);

    // invert_all() also toggles an entry that carries the accelerator as
    // its own selector (1250-1251 test gselector alone), so tty_select_menu()
    // returns both, in menu order.
    assert.deepEqual(await selectTtyMenu(menuState('x'), {
        how: PICK_ONE, title: 'Pick one', returnSelections: true,
        items: [
            { selector: 'x', groupSelector: 'x', value: 3, label: 'own selector' },
            { selector: 'a', groupSelector: 'x', value: 4, label: 'counted' },
        ],
    }), [{ value: 3, count: -1 }, { value: 4, count: -1 }]);
});

test('PICK_ANY group accelerators follow process_menu_window gacc[]', async () => {
    // wintty.c process_menu_window() (1349-1379): an accelerator enters gacc[]
    // only once some entry's differs from its selector; then each one that
    // differs from its entry's selector, or is GOLD_SYM, is accepted.
    assert.match(WINTTY_C, /if \(curr->gselector && curr->gselector != curr->selector\) \{\s*\+\+n;/u);
    assert.match(WINTTY_C, /\(curr->gselector != curr->selector[\s\S]*?\|\| curr->gselector == GOLD_SYM\)/u);
    // The default arm tests gacc[] before the selector loop.
    assert.match(WINTTY_C, /\} else if \(strchr\(gacc, morc\)\) \{\s*group_accel:/u);
    // '$' for gold and ')' for a weapon are the def_oc_syms that pickup.c
    // query_objlist() passes; 'a' is an inventory letter.
    const gold = { selector: '$', groupSelector: '$', value: 1 };
    const dagger = { selector: 'a', groupSelector: ')', value: 2 };
    // Gold alone: no accelerator differs from its selector, so n == 0.
    assert.deepEqual([...menuGroupAccelerators([gold], PICK_ANY)], []);
    // With the dagger, n > 0 and both '$' (the gold exception) and ')' count.
    assert.deepEqual([...menuGroupAccelerators([gold, dagger], PICK_ANY)], ['$', ')']);
    // An accelerator equal to its own selector is skipped unless it is gold:
    // 'b' here stands for any such non-gold pair.
    assert.deepEqual([...menuGroupAccelerators([
        dagger, { selector: 'b', groupSelector: 'b', value: 3 },
    ], PICK_ANY)], [')']);
    // No accelerators at all.
    assert.deepEqual([...menuGroupAccelerators([{ selector: 'a', value: 4 }], PICK_ANY)], []);

    const items = () => [
        { selector: '$', groupSelector: '$', value: 1, label: '30 gold pieces' },
        { selector: 'a', groupSelector: ')', value: 2, label: 'dagger' },
    ];
    for (const [keys, expected] of [
        // invert_all_on_page(): an unselected entry takes a pending count.
        ['5$\n', [{ value: 1, count: 5 }]],
        // '$' is in gacc[], so the second '$' inverts the group: the count 5
        // cannot be applied to the selected entry, which is deselected.
        ['$5$\n', []],
        // 'a' is not in gacc[], so toggle_menu_curr() sets the count 5 on
        // the already selected entry.
        ['a5a\n', [{ value: 2, count: 5 }]],
    ]) {
        assert.deepEqual(await selectTtyMenu(menuState(keys), {
            how: PICK_ANY, title: 'Pick up what?', items: items(),
        }), expected, JSON.stringify(keys));
    }
});

test('a page command that does nothing never reaches a group accelerator', async () => {
    // wintty.c process_menu_window() (1554-1561): only a key found in resp[]
    // before resp_len is MENU_EXPLICIT_CHOICE; any other key is mapped, and
    // the switch runs on the mapped command.
    assert.match(WINTTY_C, /morc = MENU_EXPLICIT_CHOICE;\s*else\s*morc = map_menu_cmd\(morc\);/u);
    // The three page arms test their page and break either way (1633-1650),
    // so they never fall into the default arm's gacc[] test.
    for (const [command, pageTest] of [
        ['MENU_PREVIOUS_PAGE', 'curr_page != 0'],
        ['MENU_FIRST_PAGE', 'curr_page != 0'],
        ['MENU_LAST_PAGE', 'curr_page != cw->npages - 1'],
    ]) {
        const arm = WINTTY_C.slice(WINTTY_C.indexOf(`case ${command}:`));
        assert.ok(
            arm.startsWith(`case ${command}:\n            if (cw->npages > 0 && ${pageTest}) {`),
            command,
        );
        assert.match(arm.slice(0, arm.indexOf('case ', 5)), /\}\s*break;\s*$/u, command);
    }

    // '<', '^' and '|' are MENU_PREVIOUS_PAGE, MENU_FIRST_PAGE and
    // MENU_LAST_PAGE (wintype.h:151-154); ')' is a group accelerator that is
    // no menu command. The letters are the entries' own selectors.
    const items = () => [
        { selector: 'a', groupSelector: '<', value: 1, label: 'previous' },
        { selector: 'b', groupSelector: '^', value: 2, label: 'first' },
        { selector: 'c', groupSelector: '|', value: 3, label: 'last' },
        { selector: 'd', groupSelector: ')', value: 4, label: 'weapon' },
    ];
    // options.c add_menu_cmd_alias('&', MENU_FIRST_PAGE), which is what
    // OPTIONS=menu_first_page:& stores.
    const mappedState = (keys) => {
        const state = menuState(keys);
        state.iflags.mapped_menu_cmds = '&';
        state.iflags.mapped_menu_op = '^';
        return state;
    };
    for (const [keys, expected] of [
        // PICK_ANY leaves gacc[] out of the explicit choices (1527-1531), so
        // each raw key is a page command; on a one-page menu it does nothing.
        ['<\n', []],
        ['^\n', []],
        ['|\n', []],
        // '&' is mapped to '^' and runs the same MENU_FIRST_PAGE arm.
        ['&\n', []],
        // Control: ')' has no arm, so the default arm inverts its group.
        [')\n', [{ value: 4, count: -1 }]],
    ]) {
        assert.deepEqual(await selectTtyMenu(mappedState(keys), {
            how: PICK_ANY, title: 'Pick what?', items: items(),
        }), expected, JSON.stringify(keys));
    }

    // PICK_ONE counts gacc[] among the explicit choices, so the raw '^'
    // picks its entry (value 2), while '&', mapped to '^', is the page
    // command and leaves the menu open for the Escape that follows.
    for (const [keys, expected] of [['^', 2], ['&\x1b', null]]) {
        assert.equal(await selectTtyMenu(mappedState(keys), {
            how: PICK_ONE, title: 'Pick what?', items: items(),
        }), expected, JSON.stringify(keys));
    }
});
