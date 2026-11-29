// Batch 24: interface probes in normal play, on batch 23's machinery.
// Importing this module adds the batch 24 family names to RAW_KEY_FAMILIES,
// LONG_NATURAL_FAMILIES and DISPLAY_PROBE_FAMILIES, so bot23's hooks (no ^F on arrival, rules that
// expire two commands after their probe, 'pick' menu rules) and long22's
// free play apply to them. install() then turns a menu rule
// {re, pickN: n} into n distinct random items of the page (all of them
// when n exceeds the page) followed by Enter, or ESC on an empty page.
// It runs after bot23's install(), so its wrapper sees a probe first.
// Also, in batch 24 families:
//   - the character confirmation menu ("Is this ok?", role.c via
//     wintty.c tty_player_selection) gets y, or n (choose again) one time
//     in five, at most twice a game; "Shall I pick" sometimes gets 'a';
//   - a text prompt on the top line that the bot does not recognise as a
//     prompt (paranoid "[yes|n]" confirmations, the status highlight
//     editor's "Enter ... value", naming prompts, ggetobj's "What kinds of
//     thing do you want to drop?") is answered by a probe
//     rule when one matches, else cancelled with ESC, rather than typed
//     into by free play;
//   - the rest of a count typed at a "[yn#aq]" prompt is typed before
//     anything else (choose() would drop it).
import { RAW_KEY_FAMILIES } from './directed.mjs';
import { LONG_NATURAL_FAMILIES } from './long-natural.mjs';
import { DISPLAY_PROBE_FAMILIES } from './display-probes.mjs';

export const INTERFACE_PROBE_FAMILIES = new Set(['end24', 'start24', 'here24', 'count24', 'hl24', 'sym24', 'bind24', 'opts24', 'ins24', 'rc24']);
for (const f of INTERFACE_PROBE_FAMILIES) { RAW_KEY_FAMILIES.add(f); LONG_NATURAL_FAMILIES.add(f); DISPLAY_PROBE_FAMILIES.add(f); }

export function install(Bot) {
    const P = Bot.prototype;
    const pickN = (n) => (bot, items) => {
        if (!items.length) return ['\x1b'];
        const pool = [...items]; const out = [];
        while (pool.length && out.length < n) out.push(pool.splice(bot.rng.int(pool.length), 1)[0][0]);
        bot.stats.b24 ??= {}; bot.stats.b24.pickN = (bot.stats.b24.pickN || 0) + 1;
        return [...out, '\n'];
    };
    const runAgenda11 = P.runAgenda11;
    P.runAgenda11 = function runAgenda24(st, ...rest) {
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && st.k === 'keys' && Array.isArray(st.mans) && st.mans.some((x) => x.pickN != null)) {
            st = { ...st, mans: st.mans.map((x) => (x.pickN != null ? { re: x.re, send: pickN(x.pickN) } : x)) };
        }
        return runAgenda11.call(this, st, ...rest);
    };
    const b24 = (bot, k) => { bot.stats.b24 ??= {}; bot.stats.b24[k] = (bot.stats.b24[k] || 0) + 1; };
    const menu7 = P.menu7;
    P.menu7 = function menu24(rows, all) {
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && /Is this ok\?/u.test(all) && /Yes; start game|start game/u.test(all)) {
            this.rejects24 ??= 0;
            if (this.rejects24 < 2 && this.chance(0.2)) { this.rejects24++; b24(this, 'charReject'); this.menuSeq = true; return 'n'; }
            b24(this, 'charAccept'); this.menuSeq = true; return 'y';
        }
        // Character selection (role.c genl_player_setup): sometimes take a
        // menu's special entries ('?', '/', '[' "Pick ... first", '~'
        // filtering), at most four times a game; in the filtering menu
        // ("Pick all that apply") pick 0-4 entries and Enter.
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && /Pick all that apply/u.test(all)) {
            const items = [];
            for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+?)\s*$/u); if (m) items.push([m[1], m[2]]); }
            b24(this, 'roleFilter'); this.menuSeq = true;
            return pickN(this.rng.int(5))(this, items).filter((k) => k !== '\x1b').concat(items.length ? [] : ['\n']).join('') || '\n';
        }
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && /Pick a role|Pick the race|Pick a race|Pick the gender|Pick a gender|Pick the alignment|Pick an alignment/u.test(all)) {
            const specials = [];
            for (const r of rows) { const m = r.text.match(/(?:^|\s)([?/\\[~]) - (.+?)\s*$/u); if (m) specials.push(m[1]); }
            this.specials24 ??= 0;
            if (specials.length && this.specials24 < 4 && this.chance(0.45)) { this.specials24++; b24(this, 'roleSpecial'); this.menuSeq = true; return specials.includes('~') && this.chance(0.5) ? '~' : this.pick(specials); }
        }
        return menu7.call(this, rows, all);
    };
    const TEXT_PROMPT = /\[yes\|no?\]|^(?:Really quit|What kinds of thing do you want to |Enter (?:a |an |the )?\S.*(?:value|threshold|text|number|name)|What do you want to (?:name|call|write|engrave|annotate|burn|scribble)|Call (?:a|an|the) |Replace annotation|Set .* to what\?|Specify what|What command|For what do you wish|How many|What (?:monster|class|type) )/u;
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt24(t) {
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && /Shall I pick /u.test(t) && this.chance(0.1)) { b24(this, 'shallPickAll'); return 'a'; }
        const k = prompt7.call(this, t);
        // choose() empties the queue at any "[yn...]" prompt, which would cut
        // a count ("#", digits, an ending key) to its first key: keep the
        // rest in q24, which choose24 types first.
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && /\[yn#aq\]/u.test(t) && this.queue.length) { this.q24 = this.queue; this.queue = []; b24(this, 'countAnswer'); }
        return k;
    };
    const choose = P.choose;
    // A prompt that keeps coming back (free play answering "What do you
    // want to drop?" with a letter the hero no longer has, alternating with
    // "You don't have that object.") defeats choose()'s same-screen check:
    // ESC when one top line ending in a prompt recurs 6 times in 24 steps.
    P.choose = function choose24(step) {
        if (this.q24?.length) { this.why = 'q24'; return this.q24.shift(); }
        if (INTERFACE_PROBE_FAMILIES.has(this.mode)) {
            const top = String(step.screen).split('\n')[0].replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '');
            (this.tops24 ??= []).push(top);
            if (this.tops24.length > 24) this.tops24.shift();
            if (/[?:\]] ?$/u.test(top.trim() + ' ') && /\?|\]/u.test(top) && this.tops24.filter((t) => t === top).length >= 6) {
                this.tops24 = []; this.queue = []; this.why = 'loop24'; b24(this, 'loopEsc');
                return '\x1b';
            }
        }
        return choose.call(this, step);
    };
    const command = P.command;
    P.command = function command24(rows, hx, hy, top) {
        if (INTERFACE_PROBE_FAMILIES.has(this.mode) && TEXT_PROMPT.test(top) && !/Dlvl|Who are you\?/u.test(rows[hy]?.text || '') && !/^Who are you\?/u.test(top)) {
            const k = this.ans11?.length ? this.prompt11(top) : null;
            if (k != null) { b24(this, 'textPromptRule'); return k; }
            b24(this, 'textPromptEsc');
            this.queue = [];
            return '\x1b';
        }
        return command.call(this, rows, hx, hy, top);
    };
}
