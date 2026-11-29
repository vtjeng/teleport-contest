// Batch 19: start-of-segment screens a nameless rc reaches (wintty.c
// tty_askname() via restore.c restore_menu()), for segments whose
// modeOpts carry:
//   pickSave: a saved-game name to choose from the "Select one of your
//     saved games" menu (the entry whose "name-Rol-..." text starts with
//     it), or 'new' for "Start a new character"; a missing name falls
//     back to 'new'.
//   askName: the text typed at "Who are you?" (then Enter).
//   keepSave: 'y' or 'n' at "Do you want to keep the save file?".
// Also answers the character-confirmation menu's "Is this ok? [ynaq]"
// with y (bot8 only matches "[ynq]"), so a new character starts.
export function install(Bot) {
    const P = Bot.prototype;
    const menu7 = P.menu7;
    P.menu7 = function menu19(rows, all) {
        const o = this.opts || {};
        if (/Select one of your saved games/u.test(all)) {
            this.stats.b19 ??= {};
            const items = [];
            for (const r of rows) { const m = r.text.match(/^\s*([a-z]) - (?:[-XD ] )?(\S.*?)\s*$/u); if (m) items.push([m[1], m[2]]); }
            const want = o.pickSave;
            if (want && want !== 'new') {
                const hit = items.find(([L, t]) => L !== 'n' && L !== 'q' && t.startsWith(`${want}-`));
                if (hit) { this.stats.b19.pick = (this.stats.b19.pick || 0) + 1; this.menuSeq = true; return hit[0]; }
            }
            this.stats.b19.newChar = (this.stats.b19.newChar || 0) + 1;
            this.menuSeq = true;
            return 'n';
        }
        if (/Is this ok\? \[ynaq\]/u.test(all)) return 'y';
        return menu7.call(this, rows, all);
    };
    const command = P.command;
    P.command = function command19(rows, hx, hy, top) {
        const r = rows[hy]?.text || '';
        if (/^Who are you\?/u.test(r) && !/Dlvl:/u.test(rows.map((x) => x.text).join('\n'))) {
            const o = this.opts || {};
            const typed = r.replace(/^Who are you\?\s?/u, '');
            if (typed.length) return '\n';
            const name = o.askName || 'Anon';
            this.stats.b19 ??= {}; this.stats.b19.askName = (this.stats.b19.askName || 0) + 1;
            this.queue.push(...name.slice(1), '\n');
            return name[0];
        }
        return command.call(this, rows, hx, hy, top);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt19(t) {
        if (/Is this ok\? \[ynaq\]/u.test(t)) return 'y';
        // keepSave: the answer to restore.c's "Do you want to keep the save
        // file?" (explore and debug restores).
        if (/Do you want to keep the save file\?/u.test(t) && this.opts?.keepSave) return this.opts.keepSave;
        return prompt7.call(this, t);
    };
}
