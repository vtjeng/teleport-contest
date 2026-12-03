// Base policy aimed at character creation dialogs, the options menu, help
// and information menus, and short hand-played-style games like the kit's
// fixed sessions (name prompt, role menus, "Is this ok?", inventory and
// status displays at the end). Driven only by the driving engine's screen.
//   POLICY=./policy-chargen-menus.mjs node bb.mjs gen <batch> <seed> <n>
import { prng, settle, action } from './policy.mjs';

const ROLES = ['Archeologist', 'Barbarian', 'Caveman', 'Healer', 'Knight', 'Monk', 'Priest', 'Rogue', 'Ranger', 'Samurai', 'Tourist', 'Valkyrie', 'Wizard'];
const RACES = ['human', 'elf', 'dwarf', 'gnome', 'orc'];
const NAMES = ['Ada', 'Brom', 'Tetra', 'Hextrum', 'Dequa', 'Zo', 'Quintessa', 'Mx', 'wizard', 'Al-Bo', 'O\'Neil', 'abcdefghijklmnopqrstuvwxyzABCDEFGH'];
// Options a player plausibly sets in a .nethackrc; some take effect only
// on the screen, some change play.
const BOOL = ['autopickup', '!autopickup', 'pushweapon', 'showexp', 'time', 'color', '!color', 'lit_corridor', 'showscore', 'safe_pet', '!safe_pet',
    'confirm', '!confirm', 'hilite_pet', 'autodig', 'autoquiver', '!cmdassist', '!verbose', 'mention_walls', 'mention_decor', '!rest_on_space',
    'rest_on_space', '!legacy', '!splash_screen', '!tutorial', 'tutorial', 'sparkle', '!sparkle', 'standout', 'implicit_uncursed', '!implicit_uncursed',
    'sortpack', '!sortpack', 'travel', '!travel', 'autoopen', '!autoopen', 'showrace', 'hitpointbar', 'menucolors', 'lootabc', 'fixinv', '!fixinv',
    'null', 'silent', '!silent', 'checkpoint', 'dark_room', '!dark_room', 'autodescribe', 'goldX', 'herecmd_menu', 'nudist', 'blind', 'bones', '!bones',
    'extmenu', 'force_invmenu', 'invweight', 'pickup_thrown', '!pickup_thrown', 'pile_limit:1', 'pile_limit:0', 'number_pad:1', 'number_pad:2',
    'number_pad:-1', 'statuslines:3', 'statuslines:2', 'menustyle:traditional', 'menustyle:combination', 'menustyle:partial', 'menu_headings:bold',
    'msghistory:5', 'runmode:walk', 'runmode:crawl', 'runmode:teleport', 'msg_window:reversed', 'msg_window:full', 'msg_window:single',
    'pettype:none', 'pettype:cat', 'pettype:dog', 'pettype:horse', 'fruit:kumquat', 'sortloot:none', 'sortloot:loot', 'sortloot:full',
    'paranoid_confirmation:quit pray Remove', 'paranoid_confirmation:attack wand-break', 'whatis_coord:compass', 'whatis_coord:map',
    'whatis_filter:area', 'boulder:0', 'disclose:yi ya yv yg yc yo', 'disclose:+i +a +v +g +c +o', 'scores:3 top/2 around/own',
    'pickup_types:$?!/="+', 'pickup_burden:unencumbered', 'packorder:")[%?+!=/(*`0_', 'autounlock:untrap+apply-key', 'autounlock:none',
    'mention_walls', 'accessiblemsg', 'spot_monsters', 'quick_farsight', 'tombstone', '!tombstone', 'rest_on_space', 'verbose',
    'suppress_alert:3.4.3', 'suppress_alert:3.3.1', 'hilite_status:hitpoints/<50%/red', 'statushilites:3', 'menu_overlay', '!menu_overlay'];
const EXTRA_LINES = ['MENUCOLOR=" blessed "=green', 'MENUCOLOR=" cursed "=red&bold', 'MSGTYPE=hide "You swap places with *"',
    'BIND=^v:redraw', 'SYMBOL=S_boulder:0', 'BIND=v:version'];

export function genConfig(seed) {
    const R = prng(seed * 6007 + 17);
    const lines = [];
    const role = R.pick(ROLES);
    // Which character facets the file fixes: none (full dialog), some, all.
    const facets = [];
    const how = R.rnd(10);
    if (how >= 6) facets.push(`role:${role}`);
    if (how >= 8 && R.rnd(2)) facets.push(`race:${R.pick(RACES)}`);
    if (how >= 8 && R.rnd(2)) facets.push(`gender:${R.pick(['male', 'female'])}`);
    if (how >= 9 && R.rnd(2)) facets.push(`align:${R.pick(['lawful', 'neutral', 'chaotic'])}`);
    if (how === 3) facets.push(`race:${R.pick(RACES)}`);
    if (how === 4) facets.push(`align:${R.pick(['lawful', 'neutral', 'chaotic'])}`);
    if (R.rnd(3) === 0) facets.unshift(`name:${R.pick(NAMES)}`);
    const mode = R.rnd(100);
    if (mode < 35) facets.push('playmode:debug'); else if (mode < 42) facets.push('playmode:explore');
    if (facets.length) lines.push(`OPTIONS=${facets.join(',')}`);
    const n = R.rnd(7);
    const opts = [];
    for (let i = 0; i < n; i++) opts.push(R.pick(BOOL));
    if (R.rnd(3)) opts.push('symset:DECgraphics');
    // Split options over lines as the fixed sessions do.
    for (const o of opts) if (R.rnd(2) && lines.length) lines[lines.length - 1] += `,${o}`; else lines.push(`OPTIONS=${o}`);
    if (R.rnd(6) === 0) lines.push(R.pick(EXTRA_LINES));
    const y = 2020 + R.rnd(12), mo = 1 + R.rnd(12), d = 1 + R.rnd(28), h = R.rnd(24), mi = R.rnd(60), s = R.rnd(60);
    const p2 = (x) => String(x).padStart(2, '0');
    return { seed: 1 + R.rnd(99999999), datetime: `${y}${p2(mo)}${p2(d)}${p2(h)}${p2(mi)}${p2(s)}`, tzOffset: R.pick([240, 300, 0, 480, -60, -540, 420]), nethackrc: `${lines.join('\n')}\n` };
}

const letters = (p, re = /(?:^|\s)([a-zA-Z*/]) - /g) => p.s.t.flatMap((l) => [...l.matchAll(re)].map((m) => m[1]));
const isMenu = (p) => /\(end\)|\(\d+ of \d+\)/.test(p.text);

// The character creation dialog, answered at random, including the paths
// players rarely take (random picks, refusals, restarts, backspaces).
async function chargen(p, R) {
    for (let guard = 0; guard < 40 && !p.ended; guard++) {
        const s = p.text;
        if (/Who are you\?/.test(s)) {
            const name = R.pick(NAMES);
            let keys = '';
            for (const ch of name) { keys += ch; if (R.rnd(12) === 0) keys += R.pick(['\b', '\x7f']) + ch; }
            if (R.rnd(15) === 0) keys = '';
            await p.keysOf(keys + R.pick(['\r', '\r', '\n']));
            continue;
        }
        if (/Shall I pick/.test(s)) { await p.key(R.pick(['y', 'n', 'n', 'n', 'a', 'n', '\r', 'y'])); continue; }
        if (/Is this ok\?/.test(s)) { await p.key(R.pick(['y', 'y', 'y', 'n', 'y', '\r'])); continue; }
        if (/Pick (a|the) |Choosing Character/.test(s) || isMenu(p)) {
            const ls = letters(p).filter((c) => c !== "q" && c !== "Q");
            const r = R.rnd(80);
            if (r === 0) await p.key('\x1b');
            else if (r < 12) await p.key("*");
            else if (r === 12 && ls.length) { await p.key(R.pick(ls)); await p.key(R.pick(ls)); await p.key('\r'); }
            else if (ls.length) await p.key(R.pick(ls));
            else await p.key('\r');
            continue;
        }
        return;
    }
}

const INFO = ['i', 'I', 'Iu', 'Ix', 'Ia', 'I*', 'I$', '+', '\\', '`', '\x18', '\x0f', 'C', '$', ')', '[', '=', '"', '(', '*', 'x', '@', '^', ':', 'v',
    '#overview\n', '#terrain\n', '#conduct\n', '#vanquished\n', '#genocided\n', '#chronicle\n', '#achievements\n', '#version\n', '#attributes\n',
    '#known\n', '#discoveries\n', '#herecmdmenu\n', '#therecmdmenu\n', '#history\n', '#prevmsg\n', '\x10', '\x10\x10', '#annotate\n', '#seespells\n',
    '#seeweapon\n', '#seearmor\n', '#seerings\n', '#seeamulets\n', '#seetools\n', '#showgold\n', '#showtrap\n', '#shell\n', '#suspend\n', '#lookhere\n',
    '#wizborn\n', '#wizmgender\n', '#wizseenv\n', '#wizfliplevel\n', '#wizcast\n', '#wizkill\n', '#wizcustom\n', '#wizloaddes\n', '#wizloadlua\n',
    '#wizdispmacros\n', '#wizintrinsic\n', '#wizrumorcheck\n', '#wiztelekinesis\n', '#lightsources\n', '#timeout\n', '#vision\n',
    '#panic\n', '#polyself\n', '#exploremode\n', '#perminv\n', '#saveoptions\n', '#mention_walls\n', '#autopickup\n', '#travel\n', '#teleport\n',
    '#levelchange\n', '#sounds\n', '#tip\n', '#apply\n', '#retravel\n', '#repeat\n', '#redraw\n', '#ride\n', '#wipe\n', '#inventtype\n'];

// The options menu: page through it, toggle or open a few entries, accept
// or leave. Compound entries open their own menus or prompts, which settle()
// answers.
async function optionsMenu(p, R) {
    await p.keysOf(R.pick(['O', 'O', 'O', '#options\n', '#optionsfull\n']));
    for (let i = 0; i < 12 && !p.ended && isMenu(p); i++) {
        const r = R.rnd(10);
        if (r < 2) await p.key('>');
        else if (r === 2) await p.key('<');
        else if (r === 3) await p.key(R.pick(['^', '|', ':']));
        else if (r < 8) { const ls = letters(p, /(?:^|\s)([a-zA-Z]) - /g); if (ls.length) await p.key(R.pick(ls)); }
        else { await p.key(R.pick(['\r', '\r', '\x1b'])); break; }
    }
}

const GETPOS = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 'H', 'L', '<', '>', '_', 'm', 'M', 'o', 'd', 'x', '@', '.', ',', ';', ':'];

async function infoAction(p, R) {
    const r = R.rnd(100);
    if (r < 40) return p.keysOf(R.pick(INFO));
    if (r < 52) return optionsMenu(p, R);
    if (r < 62) { await p.key('?'); const ls = letters(p, /(?:^|\s)([a-zA-Z]) - /g); if (ls.length && R.rnd(4)) await p.key(R.pick(ls)); return; }
    if (r < 72) {
        await p.key(R.pick([';', '/', '/', ';']));
        if (isMenu(p)) { const ls = letters(p); if (ls.length) await p.key(R.pick(ls)); }
        for (let i = 0; i < 8 && !p.ended && /Pick an object|move the cursor|select a location|Pick a monster|Pick/i.test(p.text); i++) await p.key(R.pick(GETPOS));
        return;
    }
    if (r < 80) { await p.key('&'); return p.key(R.pick(['i', 'j', 'O', '#', '\x18', '?', 'S', 'Z', '&'])); }
    if (r < 86) return p.keysOf(R.pick(['n5s', 'n20.', '10s', 'n3j', '5l', 'G' + R.pick('hjklyubn'), 'g' + R.pick('hjklyubn'), '\x01']));
    return p.keysOf(R.pick(['Z', 'Za', 'Zb', 'Z?', 'Za.', 'Zak', 'X', '#enhance\n', '#pray\ny', 'E-Elbereth\n', 'E-x\n', '#sit\n']));
}

export async function playGame(p, job) {
    const R = prng(job.seed * 7727 + 5);
    const opt = { debug: /playmode:debug/.test(job.config.nethackrc), die: R.pick([2, 10, 30]), quitting: false };
    await chargen(p, R);
    await settle(p, R, opt);
    const len = R.pick([30, 60, 120, 250, 500, 1000]);
    const mix = R.rnd(100);
    for (let i = 0; i < len && !p.ended; i++) {
        if (R.rnd(100) < mix) await infoAction(p, R); else await action(p, R, opt);
        await settle(p, R, opt);
    }
    // The fixed sessions' closing displays.
    if (!p.ended) await p.keysOf('i\x1b+\x1b\\\x1b\x18 \x1bss:');
}
