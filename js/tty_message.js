// tty_message.js -- Source-shaped message normalization and TTY display.
// C refs: pline.c vpline(), custompline(), urgent_pline(), and Norep();
// win/tty/topl.c update_topl(), more(), and xwaitforspace(); and
// win/tty/wintty.c tty_display_nhwindow() and tty_clear_nhwindow().

import { game } from './gstate.js';
import {
    MSGTYP_NOREP,
    MSGTYP_NORMAL,
    MSGTYP_NOSHOW,
    MSGTYP_STOP,
    NO_CURS_ON_U,
    OVERRIDE_MSGTYPE,
    PICK_NONE,
    PICK_ONE,
    PLINE_NOREPEAT,
    PLINE_SPEECH,
    PLINE_VERBALIZE,
    PLNMSG_UNKNOWN,
    SUPPRESS_HISTORY,
    URGENT_MESSAGE,
    WIN_CANCELLED,
    WIN_NOSTOP,
    WIN_STOP,
} from './const.js';
import {
    docorner, flush_screen, queued_flush_screen_status,
} from './display.js';
import {
    bytesText,
    textBytes,
} from './hacklib.js';
import { nhgetch } from './input.js';
import { emitGlyphUpdateNotices } from './startup_a11y.js';
import { YOU_BUF_FORMATS } from './you_buf_messages_data.js';
import { impossible_printer, youFeel, youHear, youSee } from './pline.js';
import { ATR_NONE, NO_COLOR } from './terminal.js';
import { vision_recalc } from './vision.js';
import { sync_impossible } from './source_steps.js';
import { decode_mixed } from './windows.js';
import { tty_raw_print } from './tty_rawprint.js';
import { msgtype_type } from './options.js';
import { sound_speak } from './sounds.js';
import {
    addtoplRows,
    fitsOnTtyTopline,
    more,
    remember_topl,
    setToplinesDirectly,
    show_topl,
    toplineRows,
    update_topl,
    writeRecorderTtyLine,
} from './topl.js';

// C ref: win/tty/wintty.c defmorestr[], the prompt both more() and dmore()
// print when no window supplies its own.
export const MORE_PROMPT = '--More--';
// C ref: include/wintty.h:85-88, which names four ttyDisplay->toplin states.
// Three are defined here; js/const.js holds TOPLINE_SPECIAL_PROMPT. C assigns
// it in hooked_tty_getlin() at getline.c:56, in tty_yn_function() at
// topl.c:392, and on tty_wait_synch()'s interrupted-read arm at wintty.c:3639;
// the port assigns it at the last two (js/topl.js tty_yn_function() and
// js/tty_rawprint.js tty_wait_synch()), not in getlin. The only
// reads of that constant are topl.c:139, 155 and 163, and every one is gated
// on a nonzero ttyDisplay->cury, so it becomes distinguishable from
// TOPLINE_NON_EMPTY only once the top line has wrapped onto a second row. No
// ported prompt wraps; js/getline.js hooked_tty_getlin() records what the
// wrapped case would need.
export const TOPLINE_EMPTY = 0;
export const TOPLINE_NEED_MORE = 1;
// tty_yn_function()'s clean_up leaves this one behind (topl.c:543). What reads
// it is clearTtyMessageWindow() below, whose C original repaints only when the
// state is not TOPLINE_EMPTY -- which is how getdir()'s clear_nhwindow() takes
// an answered prompt off the top line.
export const TOPLINE_NON_EMPTY = 2;

// C's wins[WIN_MESSAGE], or null before tty_create_nhwindow(NHW_MESSAGE).
// Its flags word holds the stop state wintty.h:75-80 defines: WIN_STOP
// (Escape at --More-- suppresses later messages until tty_nhgetch() reads a
// key), WIN_NOSTOP (an urgent message's one-shot exemption) and
// WIN_CANCELLED, the same bit as WIN_STOP, which tty_display_nhwindow()
// tests. The port keeps no other copy of these bits.
export function messageWindow(state = game) {
    const wt = state.wintty;
    return wt?.wins?.[wt.messageWindow] ?? null;
}

// C ref: pline.c vpline()'s modest-overflow arm. The formatted byte string is
// reduced to BUFSZ - 1 bytes once, before MSGTYPE lookup, TTY rendering, and
// gp.prevmsg storage. Bytes 249 through 251 become an ellipsis and bytes 252
// through 254 preserve the original final three bytes.
function normalizeVplineMessage(value) {
    const bytes = textBytes(value);
    if (bytes.length <= 255) return bytesText(bytes);
    return bytesText([
        ...bytes.slice(0, 249),
        0x2E, 0x2E, 0x2E,
        ...bytes.slice(-3),
    ]);
}

function pendingTtyMessageLayout(state) {
    const display = state.nhDisplay;
    const lines = toplineRows(state._pending_message, display.cols, state);
    let promptRow = lines.length - 1;
    let promptColumn = lines.at(-1).length;
    if (promptColumn >= display.cols - MORE_PROMPT.length) {
        ++promptRow;
        promptColumn = 0;
    }
    return { display, lines, promptRow, promptColumn };
}

// Write the pending message and its source-owned More marker without waiting.
function writePendingTtyMessagePrompt(state, layout, promptAttr = ATR_NONE) {
    const { display, lines, promptRow, promptColumn } = layout;
    for (let row = 0; row < lines.length; ++row)
        writeRecorderTtyLine(display, row, lines[row]);
    if (promptRow > lines.length - 1) {
        // topl_putsym('\n') clears the new physical row at cursor column 0
        // after cl_end() clears the preceding row's tail. The wrapped More
        // marker must replace that row before it can cover a stale map cell.
        display.setCursor(0, promptRow);
        display.clearToEol();
    }
    // C's more() prints only the marker. Repainting the rows above leaves
    // each cell as C shows it: a mixed line's high first byte is one that
    // putch() skips, so its cell keeps redotoplin()'s g_putch() glyph.
    display.putstr(promptColumn, promptRow, MORE_PROMPT, NO_COLOR, promptAttr);
    display.setCursor(promptColumn + MORE_PROMPT.length, promptRow);
}

function writeMorePromptAtCursor(display, promptAttr) {
    let row = Math.min(display.cursorRow ?? 0, display.rows - 1);
    let column = Math.min(display.cursorCol ?? 0, display.cols - 1);
    if (display.toplin && column >= display.cols - MORE_PROMPT.length) {
        row = Math.min(row + 1, display.rows - 1);
        column = 0;
    }
    for (const ch of MORE_PROMPT) {
        if (column >= display.cols) break;
        display.putch(column++, row, ch, NO_COLOR, promptAttr);
    }
    display.setCursor(column, row);
}

// C ref: decl.c quitchars[] (" \r\n\033"), the set more() and dmore() pass to
// xwaitforspace().  The Escape it ends with is matched by the arm above the
// membership test, exactly as in C.
const QUITCHARS = ' \r\n\u001B';

// C ref: win/tty/getline.c xwaitforspace().  Returns the key that ended the
// wait and leaves C's file-global morc in display.morc: 0 after Return or
// Enter, Escape after Escape, otherwise the accepted key.
//
// The extra key it accepts is ttyDisplay->dismiss_more, read here as C reads
// it (getline.c:232) and never passed in: tty_doprev_message() sets it to
// Ctrl-P and tty_message_menu() to an inventory letter, and every --More--,
// text window and menu page reached meanwhile honours it. Escape also
// stores 1 in it (getline.c:246), which stays until one of those two
// functions next clears it. scripts/xwaitforspace-dismiss-more.test.mjs
// keeps callers from supplying the key themselves.
export async function xwaitforspace(state = game, s = QUITCHARS) {
    const display = state.nhDisplay;
    // `x = ttyDisplay ? (int) ttyDisplay->dismiss_more : '\n'`; a display-less
    // caller's '\n' adds nothing to the Return test below.
    const x = display?.dismiss_more ?? 0;
    if (display) display.morc = 0;
    for (;;) {
        const code = await nhgetch(state);
        if (code === 10 || code === 13) return code;
        // sys/share/unixtty.c setftty():258 raises iflags.cbreak inside
        // tty_init_nhwindows(); a caller reached before that -- getret() on
        // the startup configuration errors -- reads every other key and keeps
        // waiting, where a caller reached after it accepts `s` as well.
        if (!state.iflags?.cbreak) continue;
        // Escape has its own arm above the membership test, so it dismisses
        // the prompt whatever `s` holds.  tty_nhgetch() already substituted it
        // for NUL.
        if (code === 27) {
            if (display) {
                display.dismiss_more = 1;
                display.morc = 27;
            }
            return code;
        }
        // All other keys ring the bell and leave this boundary unchanged.
        if (s.includes(String.fromCharCode(code)) || (x !== 0 && code === x)) {
            if (display) display.morc = code;
            return code;
        }
    }
}

// C ref: win/tty/wintty.c tty_clear_nhwindow(WIN_MESSAGE).  Command parsing
// clears the physical top line after the final key has been read while
// retaining gt.toplines for message history. With TOPLINE_EMPTY it does
// nothing, so a line that tty_display_nhwindow(WIN_MESSAGE, FALSE) retired
// without erasing (as monmove.c vamp_shift() does) stays on the screen.
// A top line that show_topl()'s addtopl() wrapped leaves cw->cury on the
// last row it reached, and the clear repairs those rows with docorner()
// (wintty.c:1052-1055).
export function clearTtyMessageWindow(state = game) {
    const display = state.nhDisplay;
    if (!display) return;
    if (display.toplin === TOPLINE_EMPTY) return;
    display.clearRow(0);
    display.setCursor(0, 0);
    const cw = messageWindow(state);
    if (cw?.cury) docorner(1, cw.cury + 1, 0, state);
    if (cw) cw.curx = cw.cury = 0;
    state._pending_message = '';
    delete state._pendingMessageLayout;
    display.toplin = TOPLINE_EMPTY;
    display.topMessage = state._ttyToplines ?? '';
}

// C ref: wintty.c tty_clear_nhwindow(WIN_MESSAGE) as erase_tty_screen()
// calls it (2047-2052), with erasing_tty_screen set: term_clear_screen() has
// already blanked the terminal, so the arm (1047-1057) draws nothing and only
// resets the window's cursor and ttyDisplay->toplin. A top line still at
// TOPLINE_NEED_MORE is thereby retired without a --More--; gt.toplines keeps
// its text for the next remember_topl().
export function eraseTtyMessageWindow(state = game) {
    const display = state.nhDisplay;
    // erase_tty_screen() visits only `cw && cw->active` windows. The message
    // window is active from display_gamewindows()'s display_nhwindow() on;
    // before that (restore.c restore_menu()) there is none to reset.
    const cw = messageWindow(state);
    if (!display || !cw || display.toplin === TOPLINE_EMPTY) return;
    cw.curx = cw.cury = 0;
    state._pending_message = '';
    delete state._pendingMessageLayout;
    display.toplin = TOPLINE_EMPTY;
    display.topMessage = state._ttyToplines ?? '';
}

// C ref: win/tty/topl.c more().  A multi-line top message is repaired through
// docorner() and homes the cursor.  A one-line message remains on screen after
// ordinary dismissal; Escape alone clears that physical top line.
export async function dismissPendingTtyMessage(
    state = game,
    {
        returnResponse = false,
        alwaysPrompt = false,
        promptAttr = ATR_NONE,
    } = {},
) {
    const hasPendingMessage = Boolean(state._pending_message);
    if (!hasPendingMessage && !alwaysPrompt) return false;
    const display = state.nhDisplay;
    if (!display)
        throw new Error('tty message dismissal requires an initialized display');

    const layout = hasPendingMessage
        ? pendingTtyMessageLayout(state)
        : {
            display,
            lines: [],
            promptRow: Math.min(display.cursorRow ?? 0, display.rows - 1),
            promptColumn: Math.min(display.cursorCol ?? 0, display.cols - 1),
        };
    const { lines, promptRow, promptColumn } = layout;
    const multiline = Boolean(display.toplin && promptRow > 0);
    // redotoplin() overwrites ordinary bytes in place, skips recorder-ignored
    // high-bit bytes, and calls cl_end() after every logical/physical line.
    // Do not clear the prefix first: skipped byte cells retain their prior
    // character, color, and attributes in the recorder shadow grid.
    if (hasPendingMessage)
        writePendingTtyMessagePrompt(state, layout, promptAttr);
    else
        writeMorePromptAtCursor(display, promptAttr);

    // wintty.c tty_nhgetch() clears WIN_STOP before every key. more() sets
    // it again only when this prompt's final response is Escape without
    // WIN_NOSTOP.
    const response = await xwaitforspace(state, QUITCHARS);

    if (multiline) {
        // more() calls docorner(1, cw->cury + 1, 0) after the key boundary.
        // Reconstruct those rows from C's current glyph buffer rather than
        // restoring the overdrawn screen snapshot.
        docorner(1, promptRow + 1, 0, state);
        display.setCursor(0, 0);
    } else if (response === 0 || response === 27) {
        display.clearRow(0);
        display.setCursor(0, 0);
    }
    state._pending_message = '';
    // more() leaves gt.toplines intact for message history. Escape also
    // sets WIN_STOP (topl.c:232-235) after tty_nhgetch() returns; subsequent
    // plines update that logical buffer without drawing until the next key
    // wait. C reaches more() only once WIN_MESSAGE exists; a port prompt
    // before tty_create_nhwindow(NHW_MESSAGE) has no flags word to set.
    if (response === 0 || response === 27) {
        const cw = messageWindow(state);
        if (cw && !(cw.flags & WIN_NOSTOP)) cw.flags |= WIN_STOP;
    }
    display.topMessage = state._ttyToplines;
    display.toplin = TOPLINE_EMPTY;
    return returnResponse ? response : true;
}

// C ref: win/tty/wintty.c tty_message_menu(). The one-item inventory
// shortcut uses the selected inventory letter as ttyDisplay->dismiss_more,
// so the message line itself is the menu and the matching key is the result.
// The PICK_ONE arm writes with tty_putstr(WIN_MESSAGE, 0, mesg), not pline():
// MSGTYPE, gp.prevmsg and vpline()'s map flush are bypassed. tty_message_menu()
// then forces its own More boundary and clears WIN_MESSAGE before returning
// to invent.c.
export async function tty_message_menu(
    invletter,
    how,
    mesg,
    state = game,
) {
    if (how === PICK_NONE) {
        await ttyPline(mesg, state);
        return 0;
    }
    // C has no other arm: invent.c display_pickinv()'s two calls pass
    // PICK_ONE or PICK_NONE, and any other value would take the PICK_ONE path.

    const display = state.nhDisplay;
    if (!display)
        throw new Error('tty_message_menu requires an initialized display');
    const selected = typeof invletter === 'number'
        ? invletter
        : String(invletter ?? '').charCodeAt(0);
    // wintty.c 2828-2832. The letter also dismisses a --More-- that a
    // message too long for one line raises inside tty_putstr(); that more()
    // records its key in morc and leaves the top line TOPLINE_EMPTY.
    display.dismiss_more = selected;
    display.morc = 0;
    // wintty.c 2832: tty_putstr() reaches update_topl() without vpline().
    await ttyPlineCore(mesg, state, 0, null, false);
    // Judge test of FIELDS 12.2 MessageEntry.move. C starts this line in
    // update_topl(), so by the wording its move is `moves`; the two other
    // leading ports write null for it, as for a prompt's line. This writes
    // null, to learn which the reference writer does.
    if (state._ttyToplines === mesg) state._ttyToplinesMove = null;
    // wintty.c 2834-2839: a message that fit on one line gets its --More--
    // here; more() resets the state to EMPTY, so NEED_MORE is restored
    // before tty_clear_nhwindow().
    if (display.toplin === TOPLINE_NEED_MORE) {
        await more(state);
        display.toplin = TOPLINE_NEED_MORE;
        clearTtyMessageWindow(state);
    }
    // wintty.c 2840-2844: Escape at this --More-- cancels the prompt rather
    // than suppressing later messages, so C clears WIN_CANCELLED (the same
    // bit as WIN_STOP) and the caller's "Never mind." is still shown.
    const cw = messageWindow(state);
    if (cw) cw.flags &= ~WIN_CANCELLED;
    display.dismiss_more = 0;
    const morc = display.morc;
    return (how === PICK_ONE && morc === selected) || morc === 27 ? morc : 0;
}

// C ref: wintty.c tty_display_nhwindow(WIN_MESSAGE, TRUE/FALSE). Only a
// TOPLINE_NEED_MORE message enters more(); an already acknowledged physical
// line is retired logically by the nonblocking call and remains on screen.
// The blocking-looking TTY implementation therefore must not inspect merely
// _pending_message: callers such as invent.c look_here() can have a stale
// physical line with TOPLINE_NON_EMPTY and no input boundary to consume.
export async function displayPendingTtyMessageWindow(state) {
    await emitQueuedNotices(state);
    // wintty.c tty_display_nhwindow() returns first when cw->flags has
    // WIN_CANCELLED. wintty.h gives WIN_CANCELLED and WIN_STOP the same bit,
    // so after an Escape at --More-- the message window is neither waited on
    // nor marked empty until tty_nhgetch() clears WIN_STOP.
    if (messageWindow(state)?.flags & WIN_CANCELLED) return;
    // C tty_display_nhwindow() clears ttyDisplay->rawprint before selecting
    // the WIN_MESSAGE arm.  This is separate from nomuxRaw.active, which the
    // recorder keeps sticky for cursor capture.
    if (state.nhDisplay?.nomuxRaw)
        state.nhDisplay.nomuxRaw.rawprint = 0;
    const waitingForMore = state.nhDisplay?.toplin === TOPLINE_NEED_MORE;
    const waited = waitingForMore
        ? await dismissPendingTtyMessage(state) : false;
    if (waited) {
        state.nhDisplay.toplin = TOPLINE_NEED_MORE;
        clearTtyMessageWindow(state);
    } else if (state.nhDisplay) {
        state.nhDisplay.toplin = TOPLINE_EMPTY;
    }
    // wintty.c:1882-1883 and 1949. The first display of WIN_MESSAGE, which
    // allmain.c init_sound_disp_gamewindows() makes, finds it inactive and
    // raises iflags.window_inited; every display leaves it active. Only
    // tty_destroy_nhwindow()'s tty_dismiss_nhwindow() deactivates it, just
    // before freeing it, and tty_exit_nhwindows() frees it outright, so no
    // later display raises the flag again. Without the window (C's
    // ttywindowpanic()) nothing changes.
    const cw = messageWindow(state);
    if (cw) {
        if (!cw.active) {
            state.iflags ??= {};
            state.iflags.window_inited = true;
        }
        cw.active = true;
    }
}

// pline.c You(), Your(), You_cant(), pline_The() and There() prefixes; the
// You_feel(), You_hear() and You_see() ones depend on the hero, and
// js/pline.js owns them.
const YOU_BUF_PLAIN_PREFIXES = Object.freeze([
    ['You', 'You '], ['Your', 'Your '], ['You_cant', "You can't "],
    ['pline_The', 'The '], ['There', 'There '],
]);

// Whether `message` is the text of a You()-family call whose format has no
// '%', which vpline() prints from gy.you_buf rather than from a copy.
function printedFromYouBuf(message, state) {
    const prefixes = [
        ...YOU_BUF_PLAIN_PREFIXES,
        ['You_feel', youFeel('', state)],
        ['You_hear', youHear('', state)],
        ['You_see', youSee('', state)],
    ];
    return prefixes.some(([fn, prefix]) => prefix
        && message.startsWith(prefix)
        && YOU_BUF_FORMATS[fn].has(message.slice(prefix.length)));
}

// display.c show_glyph() calls pline_xy(), and vision.c vision_recalc()'s
// notice_all_mons() calls You(), synchronously. JS defers the awaitable TTY
// work by queueing those lines (js/startup_a11y.js), so anything that later
// reaches the screen -- a message, a menu or text window, or a prompt --
// must first print every source-earlier queued line. Each such window-port
// entry point calls this first; scripts/queued-notice-drain.test.mjs checks
// that they do. emitGlyphUpdateNotices() marks its own recursive ttyPline()
// calls so they do not re-enter.
export async function emitQueuedNotices(state = game) {
    if (!state._emittingGlyphUpdateNotices)
        await emitGlyphUpdateNotices(state, { pline: ttyPline });
}

// True while a line waits in the notice queue and no drain is printing it.
// C prints display.c show_glyph()'s notice inside the draw that raises it
// and waits at its --More-- before the caller goes on, so an `async` caller
// of a synchronous draw prints the queue right after the call. It awaits the
// draw's form that prints, named after the C function with an `_async`
// suffix and defined beside it (`await newsym_async(x, y)`,
// `await seetrap_async(trap)`), or, for a draw without one, passes the
// draw's result through printQueued():
//
//     await printQueued(rloc_engr(ep));
//
// js/rng.js, "Queued output", says why the line must print before the next
// draw or key; scripts/queued-output-calls.test.mjs checks that every such
// call prints, and says where the two-statement form below remains.
export function noticesQueued(state = game) {
    return Boolean(state._glyphUpdateNotices?.length)
        && !state._emittingGlyphUpdateNotices;
}

// The result of a synchronous draw, once the lines it queued have printed:
// a promise only when the draw answered one or a line waited. A result that
// is a promise settles first, so the print follows the whole draw. Every
// `_async` form of a draw is this call around the synchronous one.
//
// `await` waits a turn even for a quiet draw, while the two-statement form
//
//     newsym(x, y);
//     if (noticesQueued()) await emitQueuedNotices();
//
// runs on without one. A function whose promise a synchronous caller drops
// (scripts/discarded-promise-allowlist.json) runs the rest of its body
// after that caller instead of before it at such a wait, so it keeps the
// two-statement form.
export function printQueued(result) {
    const print = (value) => (noticesQueued()
        ? emitQueuedNotices().then(() => value) : value);
    return result && typeof result.then === 'function'
        ? result.then(print) : print(result);
}

// C refs: pline.c vpline(), Norep(); win/tty/topl.c update_topl(). Messages
// share the top line only when both fit with two separating spaces and room
// for a future --More--. PLINE_NOREPEAT compares the new individual message
// against gp.prevmsg before the window port sees it.
//
// `viaVpline` is false for tty_putmixed(), which reaches tty_putstr() and
// update_topl() without vpline(): no MSGTYPE lookup, no vision or map flush,
// no gp.prevmsg or iflags.last_msg update.
//
// Answers whether the message reached the window port, through putmesg() or
// vplineRawPrint()'s raw_print(): false when vpline() returned before either
// (an empty format, or MSGTYPE hide or norep).
// C ref: pline.c You_buf(): state.gy.you_buf is the shared buffer, including a
// nested You() overwriting it.
async function ttyPlineCore(
    message, state, pflags, mixedFirstCell = null, viaVpline = true,
) {
    // pline.c:vpline returns before putmesg for an empty format, and
    // vpline():168-173 discards every message after a hangup and while
    // files.c read_wizkit() is wishing; tty_putmixed() does not pass through
    // vpline(), but after a hangup it is windows.c's no-op hup_putstr().
    if (!message || state.program_state?.done_hup
        || (viaVpline && state.program_state?.wizkit_wishing))
        return false;
    await emitQueuedNotices(state);
    // pline.c You() and its siblings write "prefix + format" into
    // gy.you_buf; vpline() prints a format without '%' from that buffer.
    // state.gy.you_buf is that buffer's text, written only here and by
    // startup_a11y.js emitGlyphUpdateNotices() for notice_mon(); C keeps it
    // for the whole process, but no reader looks past the current message.
    const fromYouBuf = printedFromYouBuf(message, state);
    if (fromYouBuf) (state.gy ??= {}).you_buf = message;
    // topl.c keeps the message's bytes in gt.toplines and the history ring
    // exactly as pline.c hands them over. Which of them the recorder
    // captures is decided where each is printed (GameDisplay.putch() for
    // topl_putsym()'s char hook, tty_menu.js writeStyledText() for
    // process_text_window()'s g_putch() of a line's first byte), so the
    // stored text never replaces a byte with a stand-in.
    let normalizedMessage = normalizeVplineMessage(message);
    let next = normalizedMessage;
    if (viaVpline && vplineRawPrint(normalizedMessage, state)) return true;
    const urgentMessage = Boolean(pflags & URGENT_MESSAGE);
    let msgtype = MSGTYP_NORMAL;
    if (viaVpline) {
        msgtype = vplineMsgtype(
            normalizedMessage, pflags, state._ttyPreviousMessage, state);
        if (msgtype === null) return false;
    }
    // C ref: pline.c vpline() (266-271). C brackets the call with
    // in_pline = 0 so a message raised inside it counts as top level; this
    // port keeps no in_pline counter to save and restore. The notices it
    // raises precede this message, so they are drained before the top-line
    // state below is read.
    if (viaVpline && await vplineVisionRecalc(pflags, state)) {
        // A notice_mon() line among them was You("%s %s.", ...), which
        // rewrote gy.you_buf under a line that still points at it; C then
        // prints that format unexpanded.
        if (fromYouBuf && state.gy.you_buf !== message) {
            normalizedMessage = normalizeVplineMessage(state.gy.you_buf);
            next = normalizedMessage;
        }
    }
    // A shown message replaces any show_topl() layout; the SUPPRESS_HISTORY
    // arm below records a fresh one.
    delete state._pendingMessageLayout;
    const deathMessage = next.startsWith('You die');
    const columns = state.nhDisplay?.cols ?? 80;
    const messageWin = messageWindow(state);
    // tty_putstr()'s urgent-arm test of WIN_STOP (wintty.c:2278), and,
    // once that arm has run, update_topl()'s `skip` (topl.c:257). The two
    // bits are never both set: more() sets WIN_STOP only without WIN_NOSTOP
    // (topl.c:233-234), and the urgent arm clears WIN_STOP before it sets
    // WIN_NOSTOP (wintty.c:2278-2282). So `skip` is WIN_STOP alone.
    let stoppedAtEntry = Boolean(messageWin?.flags & WIN_STOP);
    // C ref: topl.c update_topl():262-279. Both the share-the-line arm and the
    // more() below it are gated on `ttyDisplay->toplin == TOPLINE_NEED_MORE`
    // (or WIN_STOP), not on the line merely being occupied. Every message the
    // port writes leaves NEED_MORE behind, so this reads as before for them;
    // tty_yn_function()'s clean_up is the one writer that leaves
    // TOPLINE_NON_EMPTY, and a message after an answered prompt replaces the
    // line rather than sharing it or stopping for --More--.
    const occupied = state._pending_message ?? '';
    let current = state.nhDisplay?.toplin === TOPLINE_NON_EMPTY
        ? '' : occupied;
    const priorTopline = state._ttyToplines ?? current;
    // update_topl() assigns `notdied` inside the last operand of its same-line
    // condition.  A long prior/death combination short-circuits before that
    // comparison, preserving WIN_STOP as an upstream quirk.
    // f08b2abe tests *gt.toplines first, too.
    const deathComparisonReached = deathMessage
        && (Boolean(current) || stoppedAtEntry) && Boolean(state._ttyToplines)
        && fitsOnTtyTopline(priorTopline, next, columns);
    // C ref: pline.c vpline(). Once the hero is on the map, every message
    // flushes pending map and bottom-line changes before update_topl() can
    // wrap into a blocking More prompt.
    if (viaVpline && state === game && state.u?.ux)
        await flush_screen((pflags & NO_CURS_ON_U) ? 0 : 1);
    // C wintty.c handles ATR_URGENT after vpline() has flushed the map but
    // before tty_putstr() invokes update_topl(): its clear_nhwindow(WIN_MESSAGE)
    // removes the stale physical line and clears WIN_STOP. Do the same at
    // this stage, then let the urgent line take the ordinary replacement path.
    if (urgentMessage && stoppedAtEntry) {
        clearTtyMessageWindow(state);
        messageWin.flags &= ~WIN_STOP;
        stoppedAtEntry = false;
        current = '';
    }
    // wintty.c:2277-2300 sets the one-shot WIN_NOSTOP for every urgent
    // message, after clearing persistent WIN_STOP and before update_topl().
    if (urgentMessage && messageWin) messageWin.flags |= WIN_NOSTOP;
    if (pflags & SUPPRESS_HISTORY) {
        // C win/tty/wintty.c: tty_putstr(WIN_MESSAGE, ATR_NOHISTORY, ...)
        // remembers the old gt.toplines, then show_topl() paints this message
        // without making it the new history line. In particular, Ctrl-P
        // recalls the message before this one, not this transient feedback.
        if (state._ttyToplines) remember_topl(state);
        if (!stoppedAtEntry) {
            const display = state.nhDisplay;
            if (display) {
                if (show_topl(next, state)) {
                    display.topMessage = next;
                    state._pending_message = next;
                    // show_topl() writes through addtopl(), which wraps at
                    // column CO-1 rather than at a word, and nothing waits
                    // for --More--. display.js redraws the top line from
                    // _pending_message; this layout, valid while the text
                    // is unchanged, gives it the physical rows.
                    state._pendingMessageLayout = {
                        text: next,
                        rows: addtoplRows(next, display.cols),
                    };
                }
            }
        }
        // remember_topl() emptied gt.toplines, and show_topl() does not
        // write it.
        setToplinesDirectly('', state);
        if (viaVpline) state._ttyPreviousMessage = normalizedMessage;
        if (viaVpline) {
            state.iflags ??= {};
            state.iflags.last_msg = PLNMSG_UNKNOWN;
        }
        if (urgentMessage && messageWin)
            messageWin.flags &= ~WIN_NOSTOP;
        // vpline():283-284 waits for a MSGTYPE=stop line whichever way
        // putmesg() showed it; show_topl()'s addtopl() left NEED_MORE.
        if (msgtype === MSGTYP_STOP)
            await displayPendingTtyMessageWindow(state);
        return true;
    }
    if (pflags & (PLINE_VERBALIZE | PLINE_SPEECH))
        sound_speak(normalizedMessage, state);
    // pline.c has prepared the message and wintty.c has handled urgent output.
    // topl.c:update_topl() now owns the complete history, same-line, wait,
    // redraw, and replacement transition. These callbacks are its terminal
    // primitives, not alternate branch implementations.
    await update_topl(next, state, {
        mixedFirstCell,
        stoppedAtEntry,
        deathMessage,
        deathComparisonReached,
        columns,
        normalizedMessage,
        viaVpline,
        resetLastMessage: () => {
            if (viaVpline) {
                state.iflags ??= {};
                state.iflags.last_msg = PLNMSG_UNKNOWN;
            }
        },
        callbacks: {
            dismissPendingTtyMessage,
        },
    });
    // wintty.c clears the one-shot after the source-selected write path.
    if (urgentMessage && messageWin)
        messageWin.flags &= ~WIN_NOSTOP;
    // pline.c vpline() (283-284) waits for a MSGTYPE=stop line after
    // putmesg() returns, so an urgent line's WIN_NOSTOP is already clear and
    // Escape at this --More-- sets WIN_STOP. A line update_topl() suppressed
    // under WIN_STOP reaches tty_display_nhwindow()'s WIN_CANCELLED return.
    if (msgtype === MSGTYP_STOP)
        await displayPendingTtyMessageWindow(state);
    return true;
}

// C ref: pline.c vpline() (245-264). The MSGTYPE lookup, skipped under
// OVERRIDE_MSGTYPE. Answers the message's type, or null when vpline() goes
// to pline_done without printing it: a hidden line, or a no-repeat line that
// equals `prevmsg`, C's gp.prevmsg, unless the line is urgent.
function vplineMsgtype(line, pflags, prevmsg, state) {
    if (pflags & OVERRIDE_MSGTYPE) return MSGTYP_NORMAL;
    const msgtype = msgtype_type(line, Boolean(pflags & PLINE_NOREPEAT), state);
    if (!(pflags & URGENT_MESSAGE)
        && (msgtype === MSGTYP_NOSHOW
            || (msgtype === MSGTYP_NOREP && line === prevmsg)))
        return null;
    return msgtype;
}

// C ref: pline.c vpline() (166-272), for a line the port queues instead of
// printing: display.c show_glyph()'s mention_map notice, whose pline_xy()
// runs inside show_glyph() (js/startup_a11y.js queueGlyphUpdateNotice()).
// Printing waits for the queue to drain, but the recalculation vpline()
// spends before it prints does not, because the code after show_glyph()
// reads the recalculated vision. makemon.c makemon() (1349, 1473-1485) gives
// a light-emitting monster its light source, draws it through newsym() while
// its square is still dark, and then tests canseemon() for the "appears"
// message; the notice for the glyph newsym() drew is what lights the square.
// The squares the recalculation draws raise notices of their own, which
// queue here ahead of the caller's, as C prints them first.
//
// `message` is the line as the recursive vpline() receives it, location
// prefix included, and `prevmsg` is the line C printed last: the notice
// queued before this one when there is one, and gp.prevmsg otherwise. A
// synchronous queue site calls this before it queues its line, with
// gp.pline_flags as they stand then. The early returns are vpline()'s own:
// lines 166-173, the raw_print() arm at 239-243, and the MSGTYPE arm at
// 245-264. emitGlyphUpdateNotices() marks the lines that passed through
// here, and vplineVisionRecalc() then leaves a later recalculation to the
// message C spends it on.
//
// vpline() (273-274) then flushes the screen, which brings the status rows
// up to date before the line prints (display.js
// queued_flush_screen_status()); that step does not wait either, because
// the code after the line can change what the status shows. `recalc` is
// false for hack.c notice_all_mons()'s lines, which the recalculation
// itself raises, and `status` is false for a line queued while the queue
// drains, whose flush runs when it prints. Answers whether the status step
// ran.
export function queuedVpline(
    message, prevmsg, state = game, { recalc = true, status = true } = {},
) {
    if (state !== game) return false;
    if (!message || state.program_state?.done_hup
        || state.program_state?.wizkit_wishing
        || !state.iflags?.window_inited)
        return false;
    const line = normalizeVplineMessage(message);
    if (vplineMsgtype(line, state.gp?.pline_flags ?? 0,
                      prevmsg ?? state._ttyPreviousMessage, state) === null)
        return false;
    // display.c wall_angle()'s impossible() inside the recalculation is a
    // pline nested in this one, so it joins the queue ahead of this line too.
    if (recalc && state.vision_full_recalc) {
        vision_recalc(0, {
            state,
            onImpossible: (text) => sync_impossible(text, state),
        });
    }
    return Boolean(status && state.u?.ux) && queued_flush_screen_status();
}

// C ref: pline.c vpline() (266-272). A recalculation another routine
// deferred -- a new light source, options.c:5372's lit_corridor toggle --
// is spent by the next message, before its map flush. The notices that
// recalculation raises (display.c show_glyph()'s mention_map line, vision.c
// notice_all_mons()) are plines nested inside this one, and C sets no
// pline flags of their own: they read gp.pline_flags, which the outer
// custompline(), Norep() or urgent_pline() set for its own line. A prompt's
// OVERRIDE_MSGTYPE | SUPPRESS_HISTORY therefore sends each notice through
// show_topl(), where the prompt then paints over it. `pflags` is the outer
// message's flags. Every vpline() entry -- ttyPlineCore() and the prompts in
// js/getline.js and js/topl.js -- recalculates through this function;
// scripts/vpline-vision-recalc.test.mjs checks that they do. Answers whether
// a recalculation ran.
export async function vplineVisionRecalc(pflags, state = game) {
    if (state !== game || !state.vision_full_recalc) return false;
    // A queued line that queuedVpline() saw has had its
    // vpline()'s recalculation already. One pending now was raised after C
    // printed that line, and belongs to the next message.
    if (state._queuedNoticeVisionSpent) return false;
    // newsym() inside it prints display.c wall_angle()'s impossible() as a
    // message nested in this one, as C's does once in_pline is cleared.
    await vision_recalc(0, { state, onImpossible: impossible_printer(state) });
    if (!state._emittingGlyphUpdateNotices) {
        await emitGlyphUpdateNotices(state, {
            pline: (line, noticeState) => ttyPlineCore(line, noticeState, pflags),
        });
    }
    return true;
}

// C ref: pline.c vpline() (pline.c:236-244). After formatting and truncating
// the line, vpline() sends it to raw_print() instead of the message window
// when iflags.window_inited is false. In the tty build that flag is false
// before allmain.c init_sound_disp_gamewindows() first displays WIN_MESSAGE
// (wintty.c:1883), after end.c really_done() destroys WIN_MESSAGE
// (end.c:1388, wintty.c:2021-2022) or tty_exit_nhwindows() runs
// (wintty.c:844), and once panic() has closed the windows (end.c:410). Like C,
// it reads the flag by truth value: iflags starts with it FALSE.
// The raw line skips the MSGTYPE lookup, the vision recalculation, the map
// flush, putmesg() and gp.prevmsg, and resets iflags.last_msg. raw_print() is
// the window port's tty_raw_print(), whose output recorder patch 006 mirrors.
// Answers whether it printed the line, in which case vpline() is done.
//
// The same arm also catches a vpline() nested in another through C's
// function-static in_pline (pline.c:155). This port does not keep that
// counter: its message path is asynchronous, and calls C makes one after the
// other can overlap here -- a level program that #wizloadlua runs drops the
// Promise each des.monster() returns, so two monsters' appearance messages
// are in ttyPlineCore() at once -- which a shared counter would misread as
// nesting and raw_print() the second (scripts/vpline-raw-print.test.mjs).
//
// Every vpline() entry -- ttyPlineCore() and the prompts in js/getline.js and
// js/topl.js -- calls this first; scripts/vpline-raw-print.test.mjs checks
// that they do.
export function vplineRawPrint(line, state = game) {
    if (state.iflags?.window_inited) return false;
    /* [we should probably be using raw_printf("\n%s", line) here] */
    tty_raw_print(state, line);
    state.iflags ??= {};
    state.iflags.last_msg = PLNMSG_UNKNOWN;
    return true;
}

export async function ttyPline(message, state = game) {
    const pflags = state.gp?.pline_flags ?? 0;
    try {
        return await ttyPlineCore(message, state, pflags);
    } finally {
        if (state.gp)
            state.gp.pline_flags &= ~PLINE_SPEECH;
    }
}

// C ref: win/tty/wintty.c tty_putmixed() (4169-4196) for WIN_MESSAGE. `str`
// holds C's encoded text, with windows.c encglyph() sequences; tty_putmixed()
// decodes it with windows.c decode_mixed() (utf8map.c mixed_to_utf8() under a
// UTF-8 symbol set, the same loop) and hands the result to tty_putstr().
//
// `renderGlyph(glyph)` gives the port's form of a decoded glyph, `{ text,
// cell }`, or null for decode_mixed()'s gs.showsyms[] byte. `text` is what
// goes into the message: one byte for a DEC or IBM symbol, which keeps TTY
// wrapping, or a UTF-8 symbol's bytes. `cell` is the rendered character the
// scorer sees for a glyph that starts the line, as C's SO/SI span shows it.
export async function ttyPutmixed(str, state = game, renderGlyph = undefined) {
    let firstCell = null;
    const message = decode_mixed(str, state, renderGlyph && ((glyph, column) => {
        const rendered = renderGlyph(glyph);
        if (rendered && column === 0) firstCell = rendered.cell ?? null;
        return rendered?.text;
    }));
    // pager.c's putmixed bypasses pline.c:vpline and its last_msg reset.
    return ttyPlineCore(message, state, 0, firstCell, false);
}

export async function ttyNorep(message, state = game) {
    const pflags = (state.gp?.pline_flags ?? 0) | PLINE_NOREPEAT;
    try {
        return await ttyPlineCore(message, state, pflags);
    } finally {
        if (state.gp)
            state.gp.pline_flags &= ~PLINE_SPEECH;
    }
}

export class UnsupportedCustomPlineFlagsError extends Error {
    constructor(pflags) {
        super(`custompline() flags ${pflags} are not ported`);
        this.name = 'UnsupportedCustomPlineFlagsError';
    }
}

// C ref: pline.c custompline(). Its callers pass SUPPRESS_HISTORY
// (cmd.c), OVERRIDE_MSGTYPE, or getpos.c auto_describe()'s
// SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U.
const CUSTOMPLINE_FLAGS = SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U;
export async function ttyCustomPline(message, pflags, state = game) {
    if (!pflags || (pflags & ~CUSTOMPLINE_FLAGS))
        throw new UnsupportedCustomPlineFlagsError(pflags);
    return ttyPlineCore(message, state, pflags);
}

// C ref: pline.c urgent_pline() (313-323). It is custompline(URGENT_MESSAGE),
// and that flag reaches the top line twice: vpline():253 stops MSGTYPE=hide
// and MSGTYPE=norep from swallowing the message, and putmesg():72-74 turns it
// into tty_putstr()'s ATR_URGENT, whose arm at wintty.c:2277-2283 clears a
// WIN_STOP the player set with Escape at an earlier --More-- and marks this
// one message WIN_NOSTOP.
//
// vpline() applies the first two rules above. ttyUrgentPline() below also
// models the third rule when an earlier Escape left WIN_STOP set. With
// WIN_STOP clear, the arm sets only WIN_NOSTOP, which has two readers.
// update_topl():257 reads it as
// `skip = FALSE`, exactly what a clear WIN_STOP already gives; and more():233
// reads it when the player answers this message's own --More-- with Escape,
// where it is what stops that Escape setting WIN_STOP for whatever comes
// next.
//
// dismissPendingTtyMessage() models the second reader by testing WIN_NOSTOP
// in the message window's flags. ttyPlineCore() sets that bit around
// update_topl(), so it exempts only a prior-line or wrapped-line More inside
// tty_putstr(); vpline()'s later explicit MSGTYP_STOP display runs after the
// one-shot clear and receives no such exemption.
//
// With WIN_STOP set at entry, tty_clear_nhwindow(WIN_MESSAGE) wipes the top
// line before the message is written, where an ordinary message would have
// been held back invisibly; ttyPlineCore() performs that reset for its urgent
// flag after the source-ordered map flush.
export async function ttyUrgentPline(message, state = game) {
    return ttyPlineCore(message, state, URGENT_MESSAGE);
}
