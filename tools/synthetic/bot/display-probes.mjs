// Batch 23: display-only probes in normal play. A batch 23 game plays as
// long-natural.mjs's 'long22' explorer (normal mode: eats, prays, rests, shops)
// and runs an agenda of batch 13 'seq' probes (bot11/bot13: 'keys', 'ans',
// 'opt', 'wait', 'play') made almost entirely of commands that draw but
// change no game state: inventory displays, farlook, information windows,
// help, message history, the options menus, naming, and menus cancelled
// after paging, searching and selecting.
//
// Importing this module adds the family names to bot13's RAW_KEY_FAMILIES (so
// installRawKeys() adds them to RC_OPTION_FAMILIES and the batch 11 agenda builds the
// probes) and to bot22's LONG_NATURAL_FAMILIES (so free play is long22's), before
// bot/play.mjs installs either. install() then:
//   - stops bot11's onNewLevel from typing ^F (wizard-mode #wizmap) in
//     these families, most of which run in normal mode;
//   - expires a probe's scripted answers and menu rules two commands after
//     the probe typed its keys, so a rule whose menu never opened does not
//     answer a later free-play menu;
//   - turns a menu rule {re, pick: '<regex>'} into a single key: the letter
//     of the first item on the page whose text matches, else a random item,
//     else ESC (a PICK_ONE menu finishes on that key, so no Enter follows).
import { RAW_KEY_FAMILIES } from './directed.mjs';
import { LONG_NATURAL_FAMILIES } from './long-natural.mjs';

export const DISPLAY_PROBE_FAMILIES = new Set(['inv23', 'look23', 'info23', 'help23', 'msg23', 'opt23', 'name23', 'menu23', 'stat23', 'dbg23']);
for (const f of DISPLAY_PROBE_FAMILIES) { RAW_KEY_FAMILIES.add(f); LONG_NATURAL_FAMILIES.add(f); }

const b23s = (bot, k) => { bot.stats.b23 ??= {}; bot.stats.b23[k] = (bot.stats.b23[k] || 0) + 1; };

export function install(Bot) {
    const P = Bot.prototype;
    const is23 = (b) => DISPLAY_PROBE_FAMILIES.has(b.mode);

    // bot11's onNewLevel types ^F in RC_OPTION_FAMILIES games 60% of the time; run
    // the hook as long22 so only long22's arrival behaviour applies.
    const onNewLevel = P.onNewLevel;
    P.onNewLevel = function onNewLevel23(s, prev, now) {
        if (!is23(this)) return onNewLevel.call(this, s, prev, now);
        const m = this.mode; this.mode = 'long22';
        try { return onNewLevel.call(this, s, prev, now); } finally { this.mode = m; }
    };

    const expire = (bot) => {
        if (!is23(bot) || bot.ansAt == null) return;
        if (bot.cmds - bot.ansAt > 2) {
            if (bot.mans11?.length) b23s(bot, 'expiredMenuRules');
            bot.mans11 = []; bot.ans11 = []; bot.ansAt = null; bot.getposKeys = null;
        }
    };
    const menu7 = P.menu7;
    P.menu7 = function menu23(rows, all) { expire(this); return menu7.call(this, rows, all); };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt23(t) { expire(this); return prompt7.call(this, t); };

    const pickSend = (src) => {
        const re = new RegExp(src, 'iu');
        return (bot, items) => {
            const hit = items.find(([, txt]) => re.test(txt));
            if (hit) { b23s(bot, 'picked'); return [hit[0]]; }
            if (items.length) { b23s(bot, 'pickedOther'); return [bot.pick(items)[0]]; }
            return ['\x1b'];
        };
    };
    const runAgenda11 = P.runAgenda11;
    P.runAgenda11 = function runAgenda23(st, ...rest) {
        if (is23(this) && st.k === 'keys' && Array.isArray(st.mans) && st.mans.some((x) => x.pick != null)) {
            st = { ...st, mans: st.mans.map((x) => (x.pick != null ? { re: x.re, send: pickSend(x.pick) } : x)) };
        }
        if (is23(this) && st.k === 'keys') b23s(this, 'probeKeys');
        const k = runAgenda11.call(this, st, ...rest);
        if (is23(this) && st.k === 'optSet') this.ansAt = this.cmds;
        return k;
    };
    // An 'ans' op's answers expire like a 'keys' op's.
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda7b23(st, ...rest) {
        const k = runAgenda7.call(this, st, ...rest);
        if (is23(this) && st.k === 'ans13') this.ansAt = this.cmds;
        return k;
    };
}
