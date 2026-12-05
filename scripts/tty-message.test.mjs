import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseNethackrc } from '../js/options.js';
import { utf8Text } from '../js/hacklib.js';

import {
    PICK_ONE,
    PLNMSG_CAUGHT_IN_EXPLOSION,
    PLNMSG_UNKNOWN,
    WIN_CANCELLED,
    WIN_NOSTOP,
    WIN_STOP,
} from '../js/const.js';
import { msgtype_parse_add } from '../js/options.js';
import { show_topl, tty_yn_function } from '../js/topl.js';

import { GameDisplay } from '../js/game_display.js';
import { nhgetch } from '../js/input.js';
import { NO_COLOR } from '../js/terminal.js';
import {
    dismissPendingTtyMessage,
    displayPendingTtyMessageWindow,
    TOPLINE_EMPTY,
    TOPLINE_NEED_MORE,
    TOPLINE_NON_EMPTY,
    ttyPline,
    ttyNorep,
    ttyPutmixed,
    ttyUrgentPline,
    tty_message_menu,
} from '../js/tty_message.js';
import { setWinStop, winStop } from './test-fixtures/win-stop.mjs';
import { windowsUp } from './test-fixtures/windows-up.mjs';

function rowText(state) {
    return state.nhDisplay.grid[0].map((cell) => cell.ch).join('').trimEnd();
}

function messageState(message, toplin) {
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    const state = windowsUp({
        nhDisplay: new GameDisplay(null),
        // initoptions() has run on C's zeroed iflags.
        iflags: { ...parseNethackrc('').iflags, cbreak: true },
        _pending_message: message,
        _ttyToplines: message,
    });
    state.nhDisplay.toplin = toplin;
    state.nhDisplay.putstr(0, 0, message);
    state.nhDisplay.setCursor(message.length, 0);
    return state;
}

test('ttyPline redraws a replacement after tty_nhgetch acknowledges More',
    async () => {
        // C tty_nhgetch() demotes NEED_MORE to NON_EMPTY after the key. The
        // next update_topl() then runs redotoplin(), replacing the old row;
        // logical history alone is not enough.
        const state = messageState(
            'It is mildly chilly.  Something casts a spell at you!',
            TOPLINE_NON_EMPTY,
        );

        await ttyPline('Your cap area suddenly aches very painfully!', state);

        assert.equal(
            rowText(state),
            'Your cap area suddenly aches very painfully!',
        );
        assert.equal(
            state._pending_message,
            'Your cap area suddenly aches very painfully!',
        );
        assert.equal(state._ttyToplines, state._pending_message);
        assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
    });

test('same-line append paints new bytes at the source cursor and preserves skipped cells',
    async () => {
        // win/tty/topl.c:update_topl() adds two spaces to gt.toplines, advances
        // curx by two, then addtopl() paints only the new bytes and cl_end()
        // clears the remaining row. Recorder patch 006 ignores high-bit bytes
        // but still advances the cursor, so those shadow cells stay intact.
        const state = messageState('base', TOPLINE_NEED_MORE);
        state.nhDisplay.setCell(0, 0, '─', NO_COLOR, 0);
        state.nhDisplay.setCell(6, 0, 'L', 7, 4);
        state.nhDisplay.setCell(7, 0, 'M', 6, 2);
        state.nhDisplay.setCell(14, 0, 'Z', 3, 1);

        await ttyPline(utf8Text('éX'), state);

        // gt.toplines holds the two UTF-8 bytes of U+00E9 (0xC3 0xA9)
        // themselves: process_text_window() later sends a history line's
        // first byte through g_putch(), which needs the byte, not a stand-in.
        assert.equal(state._pending_message, 'base  \xC3\xA9X');
        assert.equal(state._ttyToplines, 'base  \xC3\xA9X');
        assert.equal(state.nhDisplay.grid[0][0].ch, '─');
        assert.equal(state.nhDisplay.grid[0][6].ch, 'L');
        assert.equal(state.nhDisplay.grid[0][6].color, 7);
        assert.equal(state.nhDisplay.grid[0][6].attr, 4);
        assert.equal(state.nhDisplay.grid[0][7].ch, 'M');
        assert.equal(state.nhDisplay.grid[0][7].color, 6);
        assert.equal(state.nhDisplay.grid[0][7].attr, 2);
        assert.equal(state.nhDisplay.grid[0][8].ch, 'X');
        assert.equal(state.nhDisplay.grid[0][14].ch, ' ');
        assert.equal(state.nhDisplay.grid[0][14].attr, 0);
        assert.equal(state.nhDisplay.cursorCol, 9);
        assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
    });

test('redotoplin preserves shadow cells for ignored high-bit bytes',
    async () => {
        // Recorder patch 006 ignores each signed high-bit byte after the
        // source putsyms() advances the cursor. Those cells retain their
        // prior attributes; redotoplin only clears after the new byte prefix.
        const state = messageState('old message', TOPLINE_NON_EMPTY);
        state.nhDisplay.setCell(3, 0, 'Z', 7, 4);
        state.nhDisplay.setCell(4, 0, 'Y', 6, 2);

        await ttyPline(utf8Text('abcéX'), state);

        assert.equal(state.nhDisplay.grid[0][3].ch, 'Z');
        assert.equal(state.nhDisplay.grid[0][3].color, 7);
        assert.equal(state.nhDisplay.grid[0][3].attr, 4);
        assert.equal(state.nhDisplay.grid[0][4].ch, 'Y');
        assert.equal(state.nhDisplay.grid[0][4].color, 6);
        assert.equal(state.nhDisplay.grid[0][4].attr, 2);
        assert.equal(state.nhDisplay.grid[0][5].ch, 'X');
    });

test('Escape More clears the physical row but keeps WIN_STOP history state',
    async () => {
        const state = messageState(
            'It is mildly chilly.  Something casts a spell at you!',
            TOPLINE_NEED_MORE,
        );
        state.nhDisplay.pushKey(27);

        assert.equal(
            await dismissPendingTtyMessage(state, { returnResponse: true }),
            27,
        );
        assert.equal(state.nhDisplay.toplin, TOPLINE_EMPTY);
        assert.equal(rowText(state), '');
        assert.equal(winStop(state), true);
        assert.equal(
            state._ttyToplines,
            'It is mildly chilly.  Something casts a spell at you!',
        );

        await ttyPline('Your movements are now unencumbered.', state);
        assert.equal(rowText(state), '');
    assert.equal(
        state._ttyToplines,
        'Your movements are now unencumbered.',
    );
});

// wintty.h defines WIN_CANCELLED and WIN_STOP as the same bit, and
// tty_display_nhwindow() returns before its WIN_MESSAGE arm when that bit is
// set. An Escape at the More that update_topl() raised for an earlier message
// therefore leaves the next message drawn with NEED_MORE, and a following
// display_nhwindow(WIN_MESSAGE) neither waits nor empties the line.
test('display_nhwindow(WIN_MESSAGE) is a no-op while WIN_STOP is set',
    async () => {
        const wintty = readFileSync('nethack-c/upstream/include/wintty.h', 'utf8');
        assert.match(wintty, /#define WIN_CANCELLED 1\b/u);
        assert.match(wintty, /#define WIN_STOP 1\b/u);
        const winttyC = readFileSync('nethack-c/upstream/win/tty/wintty.c', 'utf8');
        assert.match(winttyC, /tty_display_nhwindow\([\s\S]*?if \(cw->flags & WIN_CANCELLED\)\s*return;[\s\S]*?case NHW_MESSAGE:/u);
        assert.equal(WIN_CANCELLED, WIN_STOP);

        // The message is the tutorial's first engraving text; any text that
        // leaves NEED_MORE behind exercises the same arm.
        const message = 'You read: "Move around with h j k l".';
        const state = messageState(message, TOPLINE_NEED_MORE);
        setWinStop(state, true);
        // No key is queued: a wait at --More-- would fail on the empty queue.
        await displayPendingTtyMessageWindow(state);
        assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
        assert.equal(rowText(state), message);
        assert.equal(winStop(state), true);
    });

test('urgent output clears Escape suppression before updating history',
    async () => {
        const state = messageState(
            'It is mildly chilly.  Something casts a spell at you!',
            TOPLINE_NEED_MORE,
        );
        state.nhDisplay.pushKey(27);
        await dismissPendingTtyMessage(state);
        assert.equal(winStop(state), true);
        assert.equal(rowText(state), '');

        // polyself.c:200-232 calls urgent_pline() from polyman(). Its
        // wintty.c:2277-2283 arm clears WIN_STOP and the physical line before
        // replacing it; an ordinary pline would keep this message hidden.
        await ttyUrgentPline('You return to human form!', state);
        assert.equal(winStop(state), false);
        assert.equal(state.wintty.wins[0].flags & WIN_NOSTOP, 0);
        assert.equal(state._pending_message, 'You return to human form!');
        assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
    });

test('show_topl consumes WIN_NOSTOP while allowing a stopped message', () => {
    const state = messageState('', TOPLINE_NEED_MORE);
    state.wintty = { messageWindow: 0, wins: [{ flags: WIN_NOSTOP }] };
    setWinStop(state, true);

    assert.equal(show_topl('urgent status', state), true);
    assert.equal(winStop(state), false);
    assert.equal(state.wintty.wins[0].flags & WIN_NOSTOP, 0);
    assert.match(rowText(state), /urgent status/u);
});

test('Escape at More sets WIN_STOP in the message window flags, and tty_nhgetch clears it',
    async () => {
        // topl.c more():232-235 sets WIN_STOP in wins[WIN_MESSAGE]->flags;
        // wintty.c tty_nhgetch():4065-4066 clears it before the next key. A
        // short message keeps the More prompt on row zero; `x` is an
        // ordinary follow-up byte that must reach the read boundary.
        const state = messageState('message', TOPLINE_NEED_MORE);
        const cw = state.wintty.wins[state.wintty.messageWindow];
        state.nhDisplay.pushKey(27);
        await dismissPendingTtyMessage(state);
        assert.equal(cw.flags, WIN_STOP);

        state.nhDisplay.pushKey('x'.charCodeAt(0));
        assert.equal(await nhgetch(state), 'x'.charCodeAt(0));
        assert.equal(cw.flags, 0);
    });

test('WIN_NOSTOP keeps Escape at More from setting WIN_STOP', async () => {
    // topl.c:233 `if (!(cw->flags & WIN_NOSTOP))`: the urgent message being
    // shown stays exempt, and the bit is left for tty_putstr() to clear.
    const state = messageState('message', TOPLINE_NEED_MORE);
    const cw = state.wintty.wins[state.wintty.messageWindow];
    cw.flags = WIN_NOSTOP;
    state.nhDisplay.pushKey(27);
    await dismissPendingTtyMessage(state);
    assert.equal(cw.flags, WIN_NOSTOP);
});

test('tty_yn_function clears WIN_STOP and WIN_NOSTOP without a More wait', async () => {
    // topl.c:389-393: with WIN_STOP set the pending message gets no More,
    // so `y` answers the prompt; both bits are cleared either way.
    const state = messageState('message', TOPLINE_NEED_MORE);
    const cw = state.wintty.wins[state.wintty.messageWindow];
    cw.flags = WIN_STOP;
    state.nhDisplay.pushKey('y'.charCodeAt(0));
    assert.equal(await tty_yn_function('Really?', 'yn', 'n', state), 'y');
    assert.equal(cw.flags, 0);
});

test('tty_message_menu clears the WIN_CANCELLED its Escape set', async () => {
    // wintty.c:2843: Escape at the one-item menu's More cancels the prompt,
    // not later messages. 'a' is an arbitrary inventory letter.
    const state = messageState('', TOPLINE_EMPTY);
    const cw = state.wintty.wins[state.wintty.messageWindow];
    state.nhDisplay.pushKey(27);
    assert.equal(
        await tty_message_menu('a', PICK_ONE, 'a - a blessed +1 dagger.', state),
        27,
    );
    assert.equal(cw.flags & WIN_CANCELLED, 0);
});

test('tty_message_menu leaves its line no move (judge test of FIELDS 12.2)', async () => {
    // The one-item menu line is saved with MessageEntry.move null, as a
    // prompt's line is. 'a' is an arbitrary inventory letter; moves 7 is
    // an arbitrary nonzero move the line must not take.
    const state = messageState('', TOPLINE_EMPTY);
    state.moves = 7;
    state.nhDisplay.pushKey('a'.charCodeAt(0));
    await tty_message_menu('a', PICK_ONE, 'a - a blessed +1 dagger.', state);
    assert.equal(state._ttyToplines, 'a - a blessed +1 dagger.');
    assert.equal(state._ttyToplinesMove, null);
});

// pline.c:vpline clears iflags.last_msg after putmesg, before MSGTYP_STOP,
// but its empty-line and MSGTYPE early returns preserve the caller's marker.
test('vpline clears last_msg after replacement, append and WIN_STOP output', async () => {
    for (const mode of ['replacement', 'append', 'stopped']) {
        const state = messageState(mode === 'append' ? 'old' : '', TOPLINE_NEED_MORE);
        state.iflags.last_msg = PLNMSG_CAUGHT_IN_EXPLOSION;
        setWinStop(state, mode === 'stopped');
        await ttyPline('Your cloak smoulders!', state);
        assert.equal(state.iflags.last_msg, PLNMSG_UNKNOWN, mode);
    }
});

test('vpline preserves last_msg for empty, hidden and repeated messages', async () => {
    const state = messageState('', TOPLINE_EMPTY);
    state.iflags.last_msg = PLNMSG_CAUGHT_IN_EXPLOSION;
    await ttyPline('', state); // C returns before output for an empty format.
    assert.equal(state.iflags.last_msg, PLNMSG_CAUGHT_IN_EXPLOSION);
    state.gp = { plinemsg_types: null };
    assert.equal(msgtype_parse_add(state, 'hide "Your cloak smoulders!"'), true);
    await ttyPline('Your cloak smoulders!', state);
    assert.equal(state.iflags.last_msg, PLNMSG_CAUGHT_IN_EXPLOSION);
    state._ttyPreviousMessage = 'You are caught in the fireball!';
    await ttyNorep(state._ttyPreviousMessage, state);
    assert.equal(state.iflags.last_msg, PLNMSG_CAUGHT_IN_EXPLOSION);
});

test('raw mixed window output bypasses vpline last_msg reset', async () => {
    // pager.c:do_look uses putmixed rather than pline; its leading symbol is
    // window output and does not change iflags.last_msg.
    const state = messageState('', TOPLINE_EMPTY);
    state.iflags.last_msg = PLNMSG_CAUGHT_IN_EXPLOSION;
    await ttyPutmixed('@  a human', state);
    assert.equal(state.iflags.last_msg, PLNMSG_CAUGHT_IN_EXPLOSION);
});

test('vpline updates only the supplied state last_msg', async () => {
    const live = messageState('', TOPLINE_EMPTY);
    live.iflags.last_msg = PLNMSG_CAUGHT_IN_EXPLOSION;
    const clone = { ...live, iflags: structuredClone(live.iflags), nhDisplay: new GameDisplay(null) };
    await ttyPline('Your cloak smoulders!', clone);
    assert.equal(clone.iflags.last_msg, PLNMSG_UNKNOWN);
    assert.equal(live.iflags.last_msg, PLNMSG_CAUGHT_IN_EXPLOSION);
});

// vpline resets after putmesg's wrapped-line input, but before its own
// MSGTYP_STOP display. Pin both awaited boundaries to the same source order.
test('last_msg reset brackets wrapped output and explicit MSGTYPE stop input', async () => {
    for (const stopRule of [false, true]) {
        const state = messageState('', TOPLINE_EMPTY);
        const message = stopRule ? 'Stop here.' : 'x'.repeat(90);
        // Ninety bytes exceed the eighty-column TTY row and force putmesg's
        // wrapped More; the short stop rule instead blocks after vpline reset.
        state.iflags.last_msg = PLNMSG_CAUGHT_IN_EXPLOSION;
        if (stopRule) {
            state.gp = { plinemsg_types: null };
            assert.equal(msgtype_parse_add(state, 'stop "Stop here."'), true);
        }
        const observed = [];
        state._preNhgetchHook = () => observed.push(state.iflags.last_msg);
        state.nhDisplay.pushKey(32); // Space dismisses the source More prompt.
        await ttyPline(message, state);
        assert.deepEqual(observed, [stopRule ? PLNMSG_UNKNOWN : PLNMSG_CAUGHT_IN_EXPLOSION]);
        assert.equal(state.iflags.last_msg, PLNMSG_UNKNOWN);
    }
});


for (const [name, toplin] of [
    ['after an in-function More acknowledgement', TOPLINE_NEED_MORE],
    ['after an empty logical top line', TOPLINE_EMPTY],
]) {
    test('ttyPline paints a replacement immediately ' + name, async () => {
        const prior = 'A previous message that occupies nearly all of the top line.';
        const next = 'It is missed.';
        const state = messageState(prior, toplin);
        if (toplin === TOPLINE_NEED_MORE)
            state.nhDisplay.pushKey(32);
        await ttyPline(next, state);
        // No map flush or subsequent input may be needed: C redotoplin()
        // has already painted the bytes before later missile animation.
        assert.equal(rowText(state), next);
        assert.equal(state._pending_message, next);
        assert.equal(state.nhDisplay.cursorCol, next.length);
        assert.equal(state.nhDisplay.cursorRow, 0);
        assert.equal(state.nhDisplay.toplin, TOPLINE_NEED_MORE);
    });
}
