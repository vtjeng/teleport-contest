// Test support: stand in for the command key a test skips.
//
// A test that ends runSegment() at an input boundary and then calls game
// code directly skips the key C would read next. tty_nhgetch() demotes
// TOPLINE_NEED_MORE to TOPLINE_NON_EMPTY when that key arrives (wintty.c,
// js/input.js), so the next message starts a new top line. Without it, a
// message left by a no-history pline (such as "Unknown command ' '.") stays
// NEED_MORE, and f08b2abe's update_topl() gives it --More-- instead of
// appending (gt.toplines is empty), which asks for a key the test lacks.
import { TOPLINE_NEED_MORE, TOPLINE_NON_EMPTY } from '../js/const.js';

export function acknowledgeTopline(state) {
    if (state.nhDisplay?.toplin === TOPLINE_NEED_MORE)
        state.nhDisplay.toplin = TOPLINE_NON_EMPTY;
}
