// The Livesnap export against C's dump, for the fields whose port state
// has another form than C's, so that the state comparison cannot vouch for
// the export (compare.mjs runs it when CSTATE_WIRE is set).
//
// FIELDS 12.2 HistoryState: the port keeps the tty message window's lines
// unwrapped (js/tty_message.js), and js/livesnap.js HistoryState() puts
// back the newline topl.c update_topl() wrote where it wrapped each line.
// Here each exported value is checked against the window C holds
// (cstate_rt.c sec_history): the lines oldest first from maxrow, the
// pending top line (gt.toplines), the repeat-suppression text
// (gp.prevmsg), the recall offset and whether the slot written next holds
// a line.
//
// wireDiffs() returns differences in compare-value.mjs's form, with paths
// under `wire.`.
const show = (v) => (v === undefined ? 'undefined' : JSON.stringify(v));

export function wireDiffs(c, record) {
    const diffs = [];
    const push = (path, cv, jv) => diffs.push({ path, at: path, kind: 'value', c: show(cv), js: show(jv) });
    const h = c.history;
    const history = record.game.parts.global.history;
    if (h && h.data) {
        const rows = h.rows;
        const want = [];
        for (let i = 0, idx = h.maxrow; i < rows; ++i, idx = (idx + 1) % rows) if (h.data[idx]) want.push(h.data[idx]);
        const got = history.messages.map((m) => m.text);
        if (want.length !== got.length) push('wire.history.messages.length', want.length, got.length);
        for (let i = 0; i < Math.min(want.length, got.length); i++) {
            if (want[i] !== got[i]) push('wire.history.messages[].text', want[i], got[i]);
        }
        const offset = rows ? (h.maxrow - h.maxcol + rows) % rows : 0;
        if (offset !== (history.messageRecallOffset ?? 0)) push('wire.history.messageRecallOffset', offset, history.messageRecallOffset);
        const oldest = Boolean(rows && h.data[h.maxrow]);
        if (oldest !== Boolean(history.oldestAtNextWrite)) push('wire.history.oldestAtNextWrite', oldest, history.oldestAtNextWrite);
    }
    if (h) {
        const pending = h.toplines || null;
        const got = history.pendingMessage?.text ?? null;
        if (pending !== got) push('wire.history.pendingMessage.text', pending, got);
        if ((h.prevmsg ?? '') !== (history.repeatSuppressionMessage ?? ''))
            push('wire.history.repeatSuppressionMessage', h.prevmsg, history.repeatSuppressionMessage);
    }
    return diffs;
}
