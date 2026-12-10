// Generate batch 24 game specifications: interface probes in normal play
// (interface-probes.mjs on display-probes.mjs and long-natural.mjs's 'long22' explorer), aimed at the
// display and interface C lines map-current (main f7dadadf) never ran:
// leaving the game and its disclosures, character selection, the
// here/there command menus, counts at [yn#aq] prompts, status highlight
// editing, symbol sets and SYMBOLS=, key bindings, options batch 23 left
// alone, insight windows after play, and rc-only option forms. Batch 23's
// probes (copied below from display-only.mjs) fill 30% of each agenda.
// Usage: node interface-probes.mjs --count 40 --seed 2026240101 --prefix p1- [--stratified] [--out inputs/x.jsonl] [--omit-probe-kinds 0.5]
// --omit-probe-kinds p: each game draws its probes from other families
// (three in ten) from a random subset of the batch 23 and 24 probe kinds,
// each left out with probability p (lib.mjs omitKinds()), instead of half
// from each set; the sources of a game that drew one name the kinds kept.
// Deterministic for a given argument list. Every typed key is one byte.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng, omitKinds, omitProbeKindsArg } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '2026240101'));
const PREFIX = arg('--prefix', 'g24-');
const OMIT_PROBE_KINDS = omitProbeKindsArg(args);
const OUT = path.resolve(BASE, arg('--out', `inputs/${PREFIX.replace(/-$/u, '')}.jsonl`));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const range = (lo, hi) => rng.range(lo, hi);
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');
const NAMES = ['Ansel', 'Bryony', 'Corwin', 'Dagny', 'Elric', 'Fenna', 'Galen', 'Hester', 'Ilse', 'Joram', 'Kerys', 'Linnea', 'Maddox', 'Nell', 'Osric', 'Petra', 'Quinlan', 'Roswitha', 'Sten', 'Tove'];

const ESC = '\x1b';
const ENTER = '\n';
// Any tty menu or text window footer.
const MENU = '\\((?:end|\\d+ of \\d+)\\)';
// Bytes at or above 0x80 typed as text or at prompts (one byte each).
const HIGH = ['\u00e9', '\u00fc', '\u00df', '\u00f1', '\u00e5', '\u00a9', '\u00b0', '\u00ff', '\u0080', '\u0085', '\u009b', '\u00a0', '\u00c1', '\u00f6', '\u00bf', '\u00d7'];
// Text that C echoes (getlin) uses only bytes from 0xA0 up: an echoed byte
// in 0x80-0x9F is a C1 control to the terminal, so the screen would depend
// on the recorder's terminal emulator rather than on the game.
const HIGH_TEXT = HIGH.filter((c) => c.charCodeAt(0) >= 0xa0);
// Control keys typed at prompts and in menus. Never ^C, ^Q, ^S, ^Z, ^\ or
// NUL, and never one that can fall through to the command prompt as a
// command with an effect (each probe types these only where a prompt,
// menu or text field reads them).
const CTRL = ['\x01', '\x02', '\x04', '\x05', '\x06', '\x07', '\x0b', '\x0c', '\x0e', '\x0f', '\x10', '\x12', '\x14', '\x15', '\x16', '\x17', '\x18', '\x19'];
const WORDS = ['stash', 'Fido', 'here be dragons', 'x', 'Sting', 'keep out', 'loot', 'trap!', 'mine', 'Ralph', 'the', 'ZZ top', '42', 'a b c', 'Elbereth', 'hm', 'gold?', 'old one', 'q', 'nope'];

// ---------------------------------------------------------------- ops
const K = (keys, { ans = [], mans = [], getpos = null, then = null } = {}) => (getpos ? ['keys', keys, ans, mans, getpos, then] : ['keys', keys, ans, mans]);
const XK = (name) => ['#', ...name, ENTER];
const seq = (name, ops) => ({ k: 'seq', name, ops });

// Text for a getlin prompt: words, sometimes with high bytes, backspaces,
// a mid-text ESC (which clears a non-empty buffer), ^P (message recall
// inside getlin) or ^U, or long enough to reach the 80-column cap.
function text() {
    let s = [...pick(WORDS)];
    if (chance(0.35)) s.splice(range(0, s.length), 0, ...Array.from({ length: range(1, 3) }, () => pick(HIGH_TEXT)));
    if (chance(0.15)) s.push('\b', '\b', ...pick(WORDS));
    if (chance(0.1)) s = [...pick(WORDS), ESC, ...s];
    if (chance(0.08)) s.splice(range(0, s.length), 0, '\x10');
    if (chance(0.05)) s.splice(range(0, s.length), 0, '\x15');
    if (chance(0.06)) s = Array.from({ length: range(78, 90) }, (_, i) => (i % 7 === 6 ? ' ' : String.fromCharCode(97 + (i % 26))));
    return s;
}
// Keys for a PICK_NONE display menu: page keys, sometimes a stray control
// or high byte (unacceptable input: a bell), then a key that closes it.
function navNone() {
    const ks = [];
    for (let i = range(0, 4); i > 0; i--) ks.push(pick(['>', '>', '<', '^', '|']));
    if (chance(0.15)) ks.splice(range(0, ks.length), 0, chance(0.5) ? pick(HIGH) : pick(CTRL.filter((c) => c !== '\x10')));
    ks.push(weighted([[ESC, 6], [ENTER, 2], [' ', 1]]));
    return ks;
}
// Keys for a PICK_ANY menu that is then cancelled: page keys, select and
// unselect all or a page, invert, search; always ends with ESC.
function navAny() {
    const ks = [];
    for (let i = range(1, 5); i > 0; i--) {
        const k = pick(['>', '<', '^', '|', '.', ',', '-', '\\', '@', '~', ':']);
        if (k === ':') ks.push(':', ...(chance(0.8) ? [...pick(['a', 'e', 'time', 'pick', 'sc', 'ro', 'o'])] : text()), ENTER);
        else ks.push(k);
    }
    ks.push(ESC);
    return ks;
}
const DIRS = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', '.', '<', '>'];
const GETPOS = ['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '<', '>', '_', '@', 'h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 'H', 'J', 'K', 'L', '#', '^', '"', 'z', 'Z', '&'];
const getposKeys = () => Array.from({ length: range(1, 6) }, () => pick(GETPOS));
const getposThen = () => weighted([['.', 4], [',', 2], [';', 2], [':', 2], [ESC, 1]]);
const CLASSES = ['a', 'u', 'x', 'B', 'U', 'C', 'X', 'P', '$', ')', '[', '%', '?', '+', '!', '=', '"', '(', '*', '/', '0', '_', '`', ESC];

// ---------------------------------------------------------------- probes
const P = {};
// Inventory displays: i (and an item's action menu, cancelled), I by class,
// the in-use displays, #seespells, perm_invent scrolling.
P.inv23 = () => {
    const k = weighted([['i', 4], ['I', 4], ['use', 3], ['+', 1], ['|', 1], ['getobj', 2]]);
    if (k === 'i') {
        const act = chance(0.35);
        return seq(act ? 'i-act' : 'i', [K(['i'], { mans: [{ re: 'Do what with', send: chance(0.5) ? [ESC] : navNone() }, { re: MENU, send: act ? [...navNone().slice(0, -1), pick(['a', 'b', 'c', 'd', 'e', 'f'])] : navNone() }] })]);
    }
    if (k === 'I') {
        const c = pick(CLASSES);
        return seq(`I${c === ESC ? 'esc' : c}`, [K(['I', c], { mans: [{ re: 'What type of object', send: [c] }, { re: MENU, send: navNone() }] })]);
    }
    if (k === 'use') { const c = pick(['*', ')', '[', '=', '"', '(', '$']); return seq(`show${c}`, [K([c], { mans: [{ re: MENU, send: navNone() }] })]); }
    if (k === '+') return seq('seespells', [K(['+'], { mans: [{ re: MENU, send: navNone() }] })]);
    if (k === '|') return seq('perminv', [K(['|', ...(chance(0.5) ? ['|'] : [])], { mans: [{ re: MENU, send: navNone() }] })]);
    // An object prompt with '?' or '*' (the list of candidates), then ESC.
    const cmd = pick(['d', 'q', 'r', 'e', 'W', 'T', 'P', 'R', 'a', 'w', 't', 'z', 'E', 'Q', '#adjust']);
    const lead = cmd === '#adjust' ? XK('adjust') : [cmd];
    return seq(`getobj${cmd}`, [K([...lead, pick(['?', '*'])], { ans: [{ re: 'In what direction|Adjust letter|What do you want to write|Do you want to add', keys: [ESC] }], mans: [{ re: MENU, send: [ESC] }] }), K([ESC])]);
};
// Farlook and terrain: ':', ';' with getpos keys, '/' and each of its
// choices, '^' at a direction, '&' on a key, #terrain, #lookaround.
P.look23 = () => {
    const k = weighted([[':', 2], [';', 4], ['/', 4], ['^', 1], ['&', 2], ['terrain', 2], ['lookaround', 1]]);
    if (k === ':') return seq('look', [K([':'], { mans: [{ re: MENU, send: navNone() }] })]);
    if (k === ';') return seq('glance', [K([';'], { mans: [{ re: MENU, send: navNone() }], getpos: getposKeys(), then: getposThen() })]);
    if (k === '/') {
        const c = pick(['/', 'y', 'i', '?', 'm', 'M', 'o', 'O', 't', 'T', 'e', 'E', 'q']);
        const ans = [{ re: 'What do you want to (?:identify|look at)', keys: [c] }, { re: 'Specify what\\?', keys: [...pick([['n', 'e', 'w', 't'], ['d', 'a', 'g', 'g', 'e', 'r'], ['f', 'o', 'u', 'n', 't', 'a', 'i', 'n'], ['%'], ['@'], ['E', 'l', 'b', 'e', 'r', 'e', 't', 'h'], text()]), ENTER] }, { re: 'More info\\?|see more', keys: [pick(['y', 'n'])] }];
        const mans = [{ re: 'What do you want to look at', send: [c] }, { re: MENU, send: c === 'i' ? [pick(['a', 'b', ESC])] : navNone() }, { re: MENU, send: navNone() }];
        return seq(`whatis${c}`, [K(['/'], { ans, mans, getpos: getposKeys(), then: getposThen() })]);
    }
    if (k === '^') return seq('showtrap', [K(['^', pick(DIRS)])]);
    if (k === '&') return seq('whatdoes', [K(['&', pick([...'iI:;/\\`^&?*$+vVOCDAx|,.sSaeEp#_<>', '\x18', '\x0f', '\x10', '\x12', '\x14', '\x04', '\x01', ...HIGH, '\u00bf', '\u00c3', '\u00d6', '\u00f6'])], { mans: [{ re: MENU, send: navNone() }] })]);
    if (k === 'terrain') {
        const c = pick(['a', 'b', 'c', 'd', ESC, ENTER]);
        return seq(`terrain${c === ESC ? 'esc' : c === ENTER ? 'enter' : c}`, [K(XK('terrain'), { mans: [{ re: 'View which', send: [c] }, { re: MENU, send: navNone() }], getpos: chance(0.5) ? getposKeys() : [], then: getposThen() })]);
    }
    return seq('lookaround', [K(XK('lookaround'), { mans: [{ re: MENU, send: navNone() }] })]);
};
// Information windows.
P.info23 = () => {
    const k = weighted([['\x18', 3], ['\\', 2], ['`', 2], ['\x0f', 3], ['v', 2], ['V', 1], ['\u00f6', 2], ['\u00c3', 2], ['\u00d6', 2], ['\u00e7', 1], ['history', 1], ['\u00bf', 2], ['herecmdmenu', 1], ['therecmdmenu', 1], ['ext', 3]]);
    if (k === '`') { const c = pick(CLASSES); return seq(`knownclass${c === ESC ? 'esc' : c}`, [K(['`', c], { mans: [{ re: 'class', send: [c] }, { re: MENU, send: navNone() }] })]); }
    if (k === 'history') return seq('history', [K(XK('history'), { ans: [{ re: 'Do you want to see|long version', keys: [pick(['y', 'n'])] }], mans: [{ re: MENU, send: navNone() }] })]);
    if (k === 'herecmdmenu') return seq('herecmdmenu', [K(XK('herecmdmenu'), { mans: [{ re: MENU, send: [...navNone().slice(0, -1), ESC] }] })]);
    if (k === 'therecmdmenu') return seq('therecmdmenu', [K(XK('therecmdmenu'), { ans: [{ re: 'direction', keys: [pick(DIRS.slice(0, 8))] }], mans: [{ re: MENU, send: [...navNone().slice(0, -1), ESC] }] })]);
    if (k === 'ext') {
        const name = pick(['attributes', 'overview', 'chronicle', 'known', 'conduct', 'vanquished', 'genocided', 'version', 'versionshort', 'showgold', 'seespells', 'achievements', 'showtrap', 'knownclass']);
        return seq(`x-${name}`, [K(XK(name), { ans: [{ re: 'direction|class|What type|Do you want', keys: [ESC] }], mans: [{ re: MENU, send: navNone() }] })]);
    }
    const names = { '\x18': 'attributes', '\\': 'known', '\x0f': 'overview', v: 'chronicle', V: 'versionshort', '\u00f6': 'M-v', '\u00c3': 'M-C', '\u00d6': 'M-V', '\u00e7': 'M-g', '\u00bf': 'M-?' };
    return seq(names[k], [K([k], { ans: [{ re: 'Do you want|sorted|in what order', keys: [pick(['y', 'n', 'q', ESC])] }], mans: [{ re: 'order|sort', send: [pick(['a', 'b', 'c', ESC])] }, { re: MENU, send: navNone() }] })]);
};
// Help: the '?' menu and its files, getpos help, a getobj '?' list.
P.help23 = () => {
    const k = weighted([['?', 6], ['gp?', 2], ['ext?', 1], ['#?', 1]]);
    if (k === '?') {
        const c = pick([...'abcdefghijklmnopq', ESC]);
        return seq(`help${c === ESC ? 'esc' : c}`, [K(['?'], { ans: [{ re: 'What command|Specify|What do you want', keys: [pick([...'iIaeE;', '\x18', ...HIGH]), ...(chance(0.3) ? [ENTER] : [])] }], mans: [{ re: 'Select one item|help', send: [c] }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }] })]);
    }
    if (k === 'gp?') return seq('getposhelp', [K([';'], { mans: [{ re: MENU, send: navNone() }], getpos: ['?'], then: getposThen() })]);
    if (k === 'ext?') return seq('exthelp', [K(['#', '?'], { mans: [{ re: MENU, send: navNone() }] }), K([ESC])]);
    return seq('extpartial', [K(['#', ...pick(['te', 'ov', 'an', 'ch', 'kn', 'v', 'z', 'wi', 'qu', 'pr']), ...(chance(0.3) ? [pick(HIGH_TEXT)] : []), ESC])]);
};
// Message history: ^P runs, messages to fill it, a getlin with ^P.
P.msg23 = () => {
    const k = weighted([['^P', 5], ['fill', 3], ['getlin^P', 1]]);
    if (k === '^P') return seq('prevmsg', [K(Array(range(1, 6)).fill('\x10'), { mans: [{ re: MENU, send: navNone() }] }), K([ESC])]);
    if (k === 'fill') {
        const ks = [];
        for (let i = range(2, 5); i > 0; i--) ks.push(pick(['<', 's', ':', 'V', 'x', '\x04']));
        return seq('fill', [K(ks.flatMap((c) => (c === '\x04' ? [c, ESC] : [c])), { ans: [{ re: 'direction|In what direction', keys: [ESC], keep: true }], mans: [{ re: MENU, send: [ESC] }] })]);
    }
    return seq('getlinprev', [K(XK('annotate'), { ans: [{ re: 'call this|annotate|name this', keys: ['\x10', '\x10', ...(chance(0.5) ? ['\x10'] : []), ESC, ESC] }] })]);
};
// Options: the 'O' menu (pages, help), #optionsfull (pages, search,
// select-all, cancelled), booleans toggled, compounds set or opened and
// cancelled, and the status highlight, message type and menu colour
// editors.
const O_BOOL = ['time', 'showexp', 'color', 'hilite_pet', 'hilite_pile', 'lit_corridor', 'dark_room', 'mention_walls', 'verbose', 'autodescribe', 'sparkle', 'standout', 'hitpointbar', 'showrace', 'implicit_uncursed', 'menu_overlay', 'lootabc', 'sortpack', 'fixinv', 'showscore', 'rest_on_space', 'mention_decor', 'force_invmenu', 'confirm', 'safe_pet', 'tombstone', 'splash_screen', 'menucolors', 'perm_invent', 'autoopen', 'cmdassist', 'help'];
const O_COMP = [['statuslines', ['2', '3']], ['msg_window', ['single', 'combination', 'full', 'reversed']], ['menustyle', ['traditional', 'combination', 'full', 'partial']], ['runmode', ['teleport', 'run', 'walk', 'crawl']], ['pickup_types', ['$?!', '$', 'all']], ['fruit', ['kiwi', 'pear\u00e9', 'durian']], ['msghistory', ['5', '40', '100']], ['pile_limit', ['0', '1', '3']], ['sortloot', ['full', 'loot', 'none']], ['whatis_coord', ['none', 'map', 'compass', 'screen']], ['menu_headings', ['bold', 'inverse', 'underline', 'none']], ['symset', ['DECgraphics', 'plain', 'default']], ['disclose', ['+i +a', '-v']], ['paranoid_confirmation', ['pray', 'quit']], ['scores', ['3 top', 'own']], ['menu_objsyms', ['headings', 'entries', 'both', 'none']], ['perminv_mode', ['all', 'full', 'in-use', 'none']], ['statushilites', ['0', '5']], ['number_pad', ['0']], ['pettype', ['dog']], ['autounlock', ['untrap', 'apply-key', 'kick']], ['align_message', ['top', 'bottom']], ['windowborders', ['0', '1']], ['map_mode', ['tiles', 'ascii4x6']], ['petattr', ['bold', 'inverse']]];
P.opt23 = () => {
    const k = weighted([['O', 3], ['full', 3], ['bool', 4], ['comp', 4], ['open', 3], ['hilite', 2], ['editor', 2]]);
    if (k === 'O') return seq('O-browse', [K(['O'], { mans: [{ re: 'Options', send: [...navNone().slice(0, -1), ...(chance(0.5) ? ['?'] : []), ...navNone().slice(0, -1), ESC] }] })]);
    if (k === 'full') return seq('optionsfull-browse', [K(XK('optionsfull'), { mans: [{ re: MENU, send: navAny() }] })]);
    if (k === 'bool') return seq('opt-bool', [['opt', pick(O_BOOL), null, chance(0.5)], ['wait', 1]]);
    if (k === 'comp') { const [n, vs] = pick(O_COMP); return seq(`opt-${n}`, [['ans', [{ re: 'to what\\?', keys: [...pick(vs), ENTER] }]], ['opt', n, pick(vs), chance(0.5)], ['wait', 1]]); }
    if (k === 'open') { const [n] = pick(O_COMP); return seq(`opt-open-${n}`, [K([], { ans: [{ re: 'to what\\?', keys: [...(chance(0.3) ? text() : []), ESC] }], mans: [{ re: MENU, send: navNone() }] }), ['opt', n, null, chance(0.5)], ['wait', 1]]); }
    if (k === 'hilite') {
        const fld = pick(['hitpoints', 'gold', 'experience', 'Strength', 'hunger', 'title', 'alignment', 'dungeon-level', 'armor-class', 'power', 'time', 'carrying-capacity', 'condition']);
        return seq(`hilite-${fld}`, [K([], { ans: [{ re: 'Enter .*value|threshold|text', keys: [...pick([['5', '0', '%'], ['1', '0'], ['<', '3'], ['H', 'u', 'n', 'g', 'r', 'y'], text()]), ENTER], keep: true }], mans: [{ re: 'Status hilites', pick: fld }, { re: 'hilites|behavior', pick: pick(['Add', 'Always', 'changes', 'Percent', 'Absolute', 'text', 'Remove', 'critically']) }, { re: 'value|behavior', pick: pick(['up', 'down', 'changes', 'or more', 'or less', 'than']) }, { re: 'color|colour', pick: pick(['red', 'green', 'yellow', 'blue', 'no color', 'magenta']) }, { re: 'attribute', pick: pick(['bold', 'inverse', 'underline', 'none', 'blink']) }, { re: MENU, send: navNone() }] }), ['opt', 'status highlight rules', null, chance(0.5)], ['wait', 1]]);
    }
    const ed = pick(['message types', 'menu colors', 'autopickup exceptions', 'status condition fields']);
    return seq(`editor-${ed.replace(/ /gu, '_')}`, [K([], { ans: [{ re: 'pattern|What new|Enter|regular expression', keys: [...pick([['Y', 'o', 'u', ' ', 's', 'e', 'e'], ['b', 'l', 'e', 's', 's', 'e', 'd'], ['d', 'a', 'g', 'g', 'e', 'r'], text()]), ENTER], keep: true }], mans: [{ re: 'Do what|What would you like|options', pick: pick(['add', 'list', 'remove', 'a new']) }, { re: 'type|color|colour', pick: pick(['hide', 'stop', 'norep', 'show', 'red', 'green', 'bold']) }, { re: 'attribute|condition', pick: '.' }, { re: MENU, send: navAny() }] }), ['opt', ed, null, true], ['wait', 1]]);
};
// Naming: #annotate, #call/C and #name in every form, with text that can
// hold high bytes and control keys; the result then shown.
P.name23 = () => {
    const k = weighted([['annotate', 3], ['call', 5], ['show', 2]]);
    if (k === 'annotate') return seq('annotate', [K(chance(0.5) ? ['\u00c1'] : XK('annotate'), { ans: [{ re: 'What do you want to call|annotate|name this|Replace', keys: [...text(), ENTER] }] }), ...(chance(0.6) ? [K(['\x0f'], { mans: [{ re: MENU, send: navNone() }] })] : [])]);
    if (k === 'call') {
        const lead = pick([['C'], ['\u00ee'], XK('call'), XK('name')]);
        const w = pick(['m', 'i', 'o', 'f', 'd', 'a', 'n', ESC]);
        const ans = [{ re: 'What do you want to (?:name|call)\\? \\[', keys: [pick(['a', 'b', 'c', 'd', '?', '*', ESC])] }, { re: 'What do you want to (?:name|call) (?:this|these|the)|Call (?:a|an|the)|What do you want to call|name this|annotate|What do you want to name', keys: [...text(), ENTER] }, { re: 'Replace|Do you want', keys: [pick(['y', 'n'])] }];
        const mans = [{ re: 'What do you want to (?:name|call)', send: [w] }, { re: MENU, send: [pick(['a', 'b', ESC])] }];
        return seq(`call${w === ESC ? 'esc' : w}`, [K(lead, { ans, mans, getpos: [pick(['m', 'm', 'M', 'o', '@', '<']), ...(chance(0.5) ? getposKeys() : [])], then: getposThen() })]);
    }
    const c = pick(['i', ';', '\x0f', '\\']);
    return c === ';' ? seq('show;', [K([';'], { getpos: ['m'], then: getposThen() })]) : seq(`show${c}`, [K([c], { mans: [{ re: MENU, send: navNone() }] })]);
};
// PICK_ANY menus paged, searched, selected and cancelled.
P.menu23 = () => {
    const k = weighted([['D', 3], [',', 2], ['A', 1], ['getobj*', 2], ['i', 2], ['O', 1]]);
    if (k === 'D') return seq('droptype', [K(['D'], { ans: [{ re: 'What kinds of thing', keys: [ESC] }], mans: [{ re: 'Drop what type', send: navAny() }, { re: MENU, send: navAny() }] })]);
    if (k === ',') return seq('pickup', [K([','], { ans: [{ re: 'Pick up', keys: [ESC] }], mans: [{ re: MENU, send: navAny() }] })]);
    if (k === 'A') return seq('takeoffall', [K(['A'], { ans: [{ re: 'What do you want to take off|\\[', keys: [ESC] }], mans: [{ re: MENU, send: navAny() }] })]);
    if (k === 'getobj*') { const c = pick(['d', 'r', 'q', 'a', 'W', 'P', 't']); return seq(`getobj*${c}`, [K([c, '*'], { mans: [{ re: MENU, send: [...navNone().slice(0, -1), ESC] }] }), K([ESC])]); }
    if (k === 'i') return seq('i-long', [K(['i'], { mans: [{ re: 'Do what with', send: [ESC] }, { re: MENU, send: [...navNone().slice(0, -1), ESC] }] })]);
    return seq('O-pages', [K(['O'], { mans: [{ re: 'Options', send: ['|', '<', '<', '^', '>', ESC] }] })]);
};
// The status lines: options toggled mid-game, a redraw, and play.
P.stat23 = () => {
    const k = weighted([['toggle', 4], ['lines', 2], ['redraw', 1], ['play', 2]]);
    if (k === 'toggle') return seq('stat-toggle', [['opt', pick(['showexp', 'time', 'showscore', 'hitpointbar', 'showrace', 'color']), null, chance(0.5)], ['wait', 1]]);
    if (k === 'lines') { const v = pick(['2', '3']); return seq(`statuslines${v}`, [['ans', [{ re: 'to what\\?', keys: [v, ENTER] }]], ['opt', 'statuslines', v, chance(0.5)], ['wait', 1]]); }
    if (k === 'redraw') return seq('redraw', [K(['\x12'])]);
    return seq('stat-play', [['play', range(3, 10)], K(['\x18'], { mans: [{ re: MENU, send: navNone() }] })]);
};
// ---------------------------------------------------------------- batch 24 probes
// Each family aims at C lines map-current (main f7dadadf) never ran in
// display and interface code; targets/targets.json lists them by function
// and the comment on each family names its main targets.
const P24 = {};
const OLD = ['inv23', 'look23', 'info23', 'help23', 'msg23', 'opt23', 'name23', 'menu23', 'stat23'];
const yesNo = () => pick(['y', 'n']);
// A count typed at a "[yn#aq]" prompt (topl.c tty_yn_function): digits then
// y or Enter, ESC, a backspace (one or all digits), a bell key, '0', or so
// many digits that the value overflows.
function ynCount() {
    const d = () => String(range(1, 9));
    return weighted([
        [['#', d(), pick(['y', ENTER])], 1], [['#', d(), d(), ENTER], 1], [['#', d(), ESC], 3], [['#', d(), d(), '\b', ENTER], 2],
        [['#', d(), '\b'], 2], [['#', '\b'], 1], [['#', d(), pick(['x', 'k', '!', pick(HIGH)])], 2], [['#', '0', ENTER], 1],
        [['#', ...'9'.repeat(range(19, 22)), ENTER], 3], [[d(), ENTER], 1], [[pick(['a', 'q', 'n', 'y'])], 2],
    ]);
}
// Answers for successive count prompts: three drawn counts, then the last
// kept for any further prompt.
const YN = '\\[yn#aq\\]';
const ynRules = () => [{ re: YN, keys: ynCount() }, { re: YN, keys: ynCount() }, { re: YN, keys: ynCount(), keep: true },
    { re: '\\[ynaq\\]', keys: [pick(['y', 'n', 'n', 'a', 'q'])] }, { re: '\\[ynaq\\]', keys: [pick(['y', 'n', 'q', 'a'])], keep: true }];

// end24: leaving the game. #quit and its disclosure prompts (end.c done2,
// really_done, the disclose answers, container_contents, the tombstone,
// topten.c topten/outentry with the 'scores' option), explore mode (cmd.c
// enter_explore_mode, end.c savelife at "Die?"), and #exploremode/X
// answered both ways. Probes in other families run first; the segment's
// last probe is the quit.
P24.end24 = () => {
    const k = weighted([['explore', 3], ['quitno', 2], ['conduct', 2], ['old', 3]]);
    if (k === 'explore') return seq('explore', [K([pick(['X', 'X', ...XK('exploremode')])].flat(), { ans: [{ re: 'explore mode|Do you want to enter', keys: [pick(['y', 'y', 'n', ESC])] }] }), K(['\x18'], { mans: [{ re: MENU, send: navNone() }] })]);
    if (k === 'quitno') return seq('quitno', [K(XK('quit'), { ans: [{ re: 'Really quit', keys: [pick(['n', ESC, 'q'])] }] })]);
    if (k === 'conduct') return seq('conduct', [K(XK(pick(['conduct', 'achievements', 'vanquished', 'genocided', 'overview'])), { ans: [{ re: 'Do you want|sorted|order', keys: [pick(['y', 'n', ESC])] }], mans: [{ re: 'order|sort|Sort', send: [pick(['a', 'b', 'c', 'd', 'e', 'f', ESC])] }, { re: MENU, send: navNone() }] })]);
    return P[pick(OLD)]();
};
// The end of an end24 segment: "Really quit?" y, then every disclosure
// prompt answered y, n, q or a (or ESC), menus paged, the tombstone and
// the score list dismissed.
// Escaping the dungeon from level 1 (travel to '<', climb, "Still climb?"
// y: end.c's escape paths, topten's "escaped" entry); the quit follows in
// case the hero is not on level 1 or the travel fell short.
function escapeProbe() {
    const DISC = 'possessions identified|Do you want to see|attributes|vanquished|genocided|conduct|overview|achievements|chronicle';
    const go = () => K(['_'], { getpos: ['<'], then: pick(['.', ',']) });
    return seq('escape', [go(), ['wait', 1], go(), ['wait', 1], go(), K(['<'], { ans: [{ re: 'Still climb|no return', keys: ['y'] }, { re: DISC, keys: [pick(['y', 'n', 'a'])], keep: true }],
        mans: [{ re: MENU, send: navNone() }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }] })]);
}
function quitProbe() {
    const disc = () => [pick(['y', 'y', 'n', 'q', 'a', ESC])];
    const DISC = 'possessions identified|Do you want to see|attributes|vanquished|genocided|conduct|overview|achievements|chronicle';
    return seq('quit', [K(XK('quit'), {
        ans: [{ re: 'Really quit.*yes', keys: [...'yes', ENTER] }, { re: 'Really quit', keys: ['y'] }, ...Array.from({ length: 6 }, () => ({ re: DISC, keys: disc() })), { re: DISC, keys: disc(), keep: true }],
        mans: [{ re: MENU, send: navNone() }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }],
    })]);
}

// start24: character selection from an rc that leaves some of role, race,
// gender and alignment open (role.c menus, "Shall I pick", "Is this ok?"),
// with negated or random choices, and a nameless rc whose name is typed at
// "Who are you?" with odd keys (wintty.c tty_askname). The probes after
// start-up come from the other families.
P24.start24 = () => P[pick(OLD)]();

// here24: #herecmdmenu and #therecmdmenu, choosing an action (cmd.c
// act_on_act, the action menu built for the spot), on varied spots.
P24.here24 = () => {
    // On the up staircase, #herecmdmenu offers "Go up" (act_on_act MCMD_UP);
    // on level 1 its "Still climb?" gets the bot's default n.
    if (chance(0.3)) return seq('herecmd-up', [K(['_'], { getpos: ['<'], then: '.' }), ['wait', 1], K(['_'], { getpos: ['<'], then: '.' }), K(XK('herecmdmenu'), { ans: [{ re: 'Still climb|no return', keys: ['n'] }], mans: [{ re: MENU, pick: 'up|Up|climb' }] })]);
    // A pet named with a trailing or doubled backslash, then farlook at it
    // (windows.c decode_mixed through putmixed).
    if (chance(0.15)) {
        const nm = pick([['a', 'b', '\\'], ['a', '\\', '\\', 'b'], ['\\'], ['x', '\\', 'G', '1']]);
        return seq('petname-bs', [K(['C'], { ans: [{ re: 'What do you want to name|name this|call', keys: [...nm, ENTER] }], mans: [{ re: 'What do you want to name', send: ['m'] }], getpos: ['m'], then: '.' }), K([';'], { getpos: ['m'], then: '.' })]);
    }
    // #therecmdmenu with the position picked by getpos ('_' at the direction
    // prompt, a square two or more away, ',' or '.'): "Travel here",
    // "Throw something", "Close the door" (act_on_act).
    if (chance(0.25)) return seq('therecmd-getpos', [K(XK('therecmdmenu'), { ans: [{ re: 'direction', keys: ['_'] }], getpos: pick([['l', 'l'], ['h', 'h', 'h'], ['j', 'j'], ['d'], ['<'], ['L'], ['m']]), then: pick([',', '.']), mans: [{ re: MENU, pick: pick(['Travel', 'Throw', 'Close', '(?!)']) }, { re: MENU, send: [ESC] }] })]);
    const there = chance(0.5);
    const ans = [{ re: 'direction', keys: [pick(DIRS.slice(0, 8))] }, { re: '\\[yn', keys: [yesNo()] }, { re: 'What do you want|Call|name|engrave|write', keys: [ESC] }];
    return seq(there ? 'therecmd-act' : 'herecmd-act', [K(XK(there ? 'therecmdmenu' : 'herecmdmenu'), { ans, mans: [{ re: MENU, pick: '(?!)' }, { re: MENU, send: navNone() }] }), ...(chance(0.4) ? [['play', range(2, 5)]] : [])]);
};

// count24: counts at "[yn#aq]" prompts (topl.c tty_yn_function's digit
// loop) from traditional-style drop (invent.c askchain via D) and pickup
// (pickup.c), and getobj counts, with every way of ending the count.
P24.count24 = () => {
    const k = weighted([['D', 4], [',', 3], ['dcount', 2], ['menucount', 1], ['extkill', 1], ['old', 1]]);
    // A count of twenty nines typed in a menu (wintty.c process_menu_window's
    // count overflow), and ^U after '#' autocompletes (getline.c
    // hooked_tty_getlin's kill branch).
    if (k === 'menucount') return seq('menu-count', [K([pick(['i', ',', 'D'])], { ans: [{ re: 'What kinds|Pick up|Drop', keys: [ESC] }], mans: [{ re: MENU, send: [...'9'.repeat(pick([20, 21, 5])), pick(['a', '>', ESC]), ESC] }] }), K([ESC])]);
    if (k === 'extkill') return seq('ext-kill', [K(['#', ...pick(['pr', 'te', 'ov', 'an', 'lo']), '\x15', ...pick([[ESC], ['c', 'o', 'n', 'd', 'u', 'c', 't', ENTER]])], { mans: [{ re: MENU, send: navNone() }] })]);
    if (k === 'D') return seq('D-askchain', [K(['D'], { ans: [{ re: 'Drop what type|What kinds of thing', keys: [chance(0.8) ? 'a' : pick(['u', ...'%)[?!']), ENTER] }, ...ynRules()], mans: [{ re: 'Drop what type|What kinds', pickN: 1 }, { re: MENU, send: navAny() }] }), ['play', 1]]);
    if (k === ',') return seq('pickup-count', [K([','], { ans: [...ynRules(), { re: 'Pick up what type|What kinds', keys: ['a', ENTER] }], mans: [{ re: MENU, send: navAny() }] })]);
    if (k === 'dcount') return seq('d-count', [K(['d', ...String(range(1, 30)), pick(['a', 'b', 'c', 'd', 'e', 'f', '?', '*'])], { ans: [{ re: 'drop|Drop', keys: [ESC] }], mans: [{ re: MENU, send: [ESC] }] }), K([ESC])]);
    return P[pick(OLD)]();
};

// hl24: status highlights in depth (botl.c status_hilite_menu_add and its
// choosers, status_hilite_remove, parse_status_hl2 on every rule form,
// percentage/compare_blstats on changing values), with play between edits
// so the highlighted fields change.
// The status fields this game's rc gives hilite rules (set by game()).
const HL_RC_FIELDS = [];
const HL_FIELDS = ['title', 'Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma', 'alignment', 'score', 'carrying-capacity', 'gold', 'power', 'power-max', 'experience-level', 'armor-class', 'HD', 'time', 'hunger', 'hitpoints', 'hitpoints-max', 'dungeon-level', 'experience', 'condition', 'version'];
P24.hl24 = () => {
    const k = weighted([['add', 5], ['remove', 2], ['list', 1], ['play', 2], ['old', 1]]);
    const fld = pick(HL_FIELDS);
    const val = () => pick([['-', '5'], ['>', '=', '5'], ['>'], ['>', '1', '0', '0'], [' '], ['5', '0', '%'], ['<', '3', '0', '%'], ['>', '=', '1', '0'], ['<', '=', '5'], ['=', '0'], ['1', '0', '0', '%'], ['9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9'], ['-', '3'], ['x', 'y'], text(), ['H', 'u', 'n', 'g', 'r', 'y'], ['B', 'u', 'r', 'd', 'e', 'n', 'e', 'd'], ['n', 'e', 'u', 't', 'r', 'a', 'l']]);
    if (k === 'add') {
        return seq(`hl-add-${fld}`, [K([], { ans: [{ re: 'Enter .*value|threshold|text|Enter a', keys: [...val(), ENTER] }, { re: 'Enter .*value|threshold|text|Enter a', keys: [...val(), ENTER], keep: true }, { re: '\\[yn', keys: [yesNo()], keep: true }], mans: [
            { re: 'Status hilites', pick: chance(0.8) ? fld : pick(['Add', 'Remove', 'View', 'List']) }, { re: 'hilite|behavior|Select', pick: pick(['Add', 'Add a new', 'Always', 'changes', 'Percent', 'Absolute', 'text', 'Remove', 'critically', 'Change', 'Exit']) },
            { re: 'value|behavior|threshold', pick: pick(['up', 'down', 'changes', 'or more', 'or less', 'than', 'less', 'greater', 'equal', 'percent', 'absolute']) },
            { re: 'condition|Condition', pickN: pick([1, 1, 2, 3, 99]) },
            { re: 'color|colour', pick: pick(['red', 'green', 'yellow', 'blue', 'no color', 'magenta', 'cyan', 'white', 'orange', 'bright', 'black', 'gray']) },
            { re: 'attribute', pickN: pick([1, 1, 2, 3]) }, { re: MENU, send: navNone() }] }), ['opt', 'status highlight rules', null, chance(0.5)], ['wait', 1]]);
    }
    // Removing: a field the rc gave rules (HL_RC_FIELDS, set per game),
    // its rules selected with 'X - Remove selected hilites'
    // (botl.c status_hilite_menu_fld, status_hilite_remove).
    if (k === 'remove') { const rf = HL_RC_FIELDS.length ? pick(HL_RC_FIELDS) : fld; return seq(`hl-remove-${rf}`, [K([], { ans: [{ re: '\\[yn', keys: [yesNo()], keep: true }], mans: [{ re: 'Status hilites', pick: `^${rf}` }, { re: 'Current .* hilites', send: [...pick([['a'], ['b'], ['a', 'b']]), 'X', ENTER] }, { re: MENU, send: navNone() }] }), ['opt', 'status highlight rules', null, chance(0.5)], ['wait', 1]]); }
    if (k === 'list') return seq('hl-list', [K([], { mans: [{ re: 'Status hilites', pick: pick(['View', 'List', 'all', 'hitpoints']) }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }] }), ['opt', 'status highlight rules', null, chance(0.5)], ['wait', 1]]);
    if (k === 'play') return seq('hl-play', [['play', range(4, 14)], K(['\x12'])]);
    return P[pick(OLD)]();
};

// sym24: symbol sets and SYMBOLS= lines (symbols.c parse_sym_line,
// do_symset, load_symset; glyphs.c parse_id for customised glyphs), chosen
// from the O menu or set in the rc, with the map then redrawn and looked at.
P24.sym24 = () => {
    const k = weighted([['menu', 3], ['rogue', 1], ['redraw', 2], ['look', 2], ['old', 2]]);
    if (k === 'menu') return seq('symset-menu', [K([], { mans: [{ re: 'symbol set|Select symbol|symset', pick: '(?!)' }, { re: MENU, send: navNone() }] }), ['opt', 'symset', null, chance(0.5)], ['wait', 1], K(['\x12'])]);
    if (k === 'rogue') return seq('roguesymset-menu', [K([], { mans: [{ re: 'symbol set|Select symbol|symset', pick: '(?!)' }, { re: MENU, send: navNone() }] }), ['opt', 'roguesymset', null, chance(0.5)], ['wait', 1]]);
    if (k === 'redraw') return seq('sym-redraw', [K(['\x12']), ['play', range(2, 6)], K(XK('terrain'), { mans: [{ re: 'View which', send: [pick(['a', 'b', 'c', ESC])] }, { re: MENU, send: navNone() }] })]);
    if (k === 'look') return seq('sym-look', [K([';'], { getpos: getposKeys(), then: getposThen() }), K(['/'], { ans: [{ re: 'Specify what\\?', keys: [pick(['-', '|', '#', '{', '<', '0', '^', '\\', '"']), ENTER] }], mans: [{ re: 'What do you want to look at', send: [pick(['y', 'o', 'O', 't', 'T'])] }, { re: MENU, send: navNone() }], getpos: getposKeys(), then: getposThen() })]);
    return P[pick(OLD)]();
};

// bind24: key bindings from the rc (BIND=, cmd.c bind_key, parsebindings)
// and from the options menu (handler_rebind_keys_add), then the rebound
// keys typed, & on them, and the key list (dokeylist).
const BINDABLE = ['i', 'I', ':', '\\', '`', 'v', 'V', '\x18', '\x0f', 'x', 'C', '+', '=', '"', '(', '*', ']', '[', 'Q', 'O', 'T', 'R', 'P', 'W', 'w', 'X', '|'];
P24.bind24 = () => {
    const k = weighted([['menu', 3], ['use', 3], ['list', 2], ['whatdoes', 2], ['old', 1]]);
    if (k === 'menu') return seq('rebind', [K([], { ans: [{ re: 'key|Key|bind', keys: [pick([...'ZJKgGxXmM', '\x01', '\x02', pick(HIGH)])], keep: false }, { re: '\\[yn', keys: [yesNo()] }], mans: [{ re: 'Do what\\?', pick: pick(['bind key to', 'bind command to']) }, { re: MENU, pick: '(?!)' }, { re: MENU, send: navNone() }, { re: 'Do what\\?', send: [ESC] }] }), ['opt', 'bind keys', null, true], ['wait', 1]]);
    if (k === 'use') return seq('use-bound', [K([pick(['Z', 'J', 'g', 'G', 'x', 'm', 'M', ...BINDABLE])], { ans: [{ re: 'direction|What do you want|\\[', keys: [ESC] }], mans: [{ re: MENU, send: navNone() }] }), K([ESC])]);
    if (k === 'list') return seq('keylist', [K(['?'], { mans: [{ re: 'Select one item|help', pick: pick(['full list', 'keyboard command', 'commands', 'extended']) }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }] })]);
    return seq('whatdoes-bound', [K(['&', pick(['Z', 'J', 'g', 'x', 'm', 'M', ...BINDABLE, '\x01', '\x02', 'ç'])], { mans: [{ re: MENU, send: navNone() }] })]);
};

// opts24: options that batch 23 left alone, set in the O menus (the
// compound handlers, value listings) and in the rc (rc24 below).
const O24_COMP = [['disclose', ['+i +a +v +g +c +o', '-i -a', 'ai ay', 'ni nv']], ['scores', ['1 top/2 around', 'own', '10 top', 'none']], ['paranoid_confirmation', ['attack wand-break', 'Confirm quit pray', 'trap swim', 'all', 'none']], ['pickup_burden', ['unencumbered', 'stressed', 'overtaxed']], ['sortloot', ['full', 'none']], ['menuinvertmode', ['0', '1', '2']], ['whatis_filter', ['none', 'view', 'area']], ['whatis_menu', ['y']], ['sortdiscoveries', ['o', 'c', 'a', 's']], ['sortvanquished', ['t', 'd', 'a', 'c', 'n', 'z']], ['packorder', ['")[%?+!=/(*`0_', '$?']], ['pile_limit', ['2', '50']], ['msghistory', ['10']], ['statushilites', ['2']], ['runmode', ['walk']], ['autounlock', ['none', 'untrap + apply-key']], ['menu_headings', ['dim', 'blink']], ['petattr', ['underline', 'dim', 'blink', 'none']], ['fruit', ['slime mold', 'apple']], ['suppress_alert', ['3.6.0']], ['herecmd_menu', ['y']], ['query_menu', ['y']], ['tips', ['n']], ['versinfo', ['1', '2', '3', '4', '7']], ['perminv_mode', ['in-use', 'all']], ['menustyle', ['traditional', 'partial']], ['msg_window', ['reversed', 'single']], ['mention_map', ['y']], ['spot_monsters', ['y']], ['showdamage', ['y']], ['price_quotes', ['y']]];
// Text answers in #optionsfull from the group A classification: glyph
// colour forms (coloratt.c, glyphs.c), boulder escapes (options.c escapes),
// fruit names, crash report fields.
const OPT_TEXT = [['glyph', 'G_boulder/crimson'], ['glyph', 'G_boulder/#ff0000'], ['glyph', 'G_boulder/dim-grey'], ['glyph', 'G_boulder/ff-00-00'], ['glyph', 'G_boulder/ red'], ['glyph', 'G_fountain/bright-blue'], ['glyph', 'G_bogus/red'],
    ['boulder', '\\\\'], ['boulder', '\\n'], ['boulder', '\\b'], ['boulder', '\\r'], ['boulder', '\\o140'], ['boulder', '^A'], ['boulder', '\\x41'], ['fruit', 'tin of newt'], ['fruit', 'KIWI'], ['crash_email', 'a@b'], ['crash_name', 'bob']];
P24.opts24 = () => {
    const k = weighted([['comp', 4], ['open', 3], ['O', 2], ['text', 3], ['list2', 2], ['menu', 2], ['old', 1]]);
    if (k === 'text') { const [n, v] = pick(OPT_TEXT); return seq(`opt24-text-${n}`, [['ans', [{ re: 'to what\\?|Enter|new value|glyph|What', keys: [...v, ENTER] }]], ['opt', n, v, true], ['wait', 1], ...(n === 'glyph' || n === 'boulder' ? [K(['\x12'])] : [])]); }
    // Two entries in a list editor, then remove only the second
    // (free_one_menu_coloring, free_one_msgtype, remove_autopickup_exception).
    if (k === 'list2') {
        const ed = pick(['menu colors', 'message types', 'autopickup exceptions']);
        const pat = () => [...pick(['foo', 'bar', 'You see', 'dagger', 'blessed']), ENTER];
        return seq(`list2-${ed.replace(/ /gu, '_')}`, [K([], { ans: [{ re: 'pattern|What new|Enter|regular expression', keys: pat() }, { re: 'pattern|What new|Enter|regular expression', keys: pat(), keep: true }], mans: [{ re: 'Do what|What would you like|options', pick: 'add|a new' }, { re: 'type|color|colour', pick: pick(['hide', 'red', 'green']) }, { re: 'attribute', pick: 'none' }, { re: MENU, send: [ESC] }] }), ['opt', ed, null, true], ['wait', 1],
            K([], { mans: [{ re: 'Do what|What would you like|options', pick: 'add|a new' }, { re: 'type|color|colour', pick: pick(['stop', 'blue']) }, { re: 'attribute', pick: 'bold' }, { re: MENU, send: [ESC] }], ans: [{ re: 'pattern|What new|Enter|regular expression', keys: pat(), keep: true }] }), ['opt', ed, null, true], ['wait', 1],
            K([], { mans: [{ re: 'Do what|What would you like|options', pick: 'remove|Remove' }, { re: 'Remove|remove|which|Select', send: ['b', ENTER] }, { re: MENU, send: [ESC] }] }), ['opt', ed, null, true], ['wait', 1]]);
    }
    // Menu-valued options with non-default picks: autounlock (unselect the
    // preselected apply-key), menu_objsyms 5, petattr none then hilite_pet,
    // the key binding views (cmd.c get_changed_key_binds).
    if (k === 'menu') {
        const m = pick(['autounlock', 'menu_objsyms', 'petattr', 'bind']);
        if (m === 'autounlock') return seq('opt24-autounlock-menu', [K([], { mans: [{ re: 'autounlock|unlock|Select', send: [pick(['a', 'b', 'c']), ENTER] }] }), ['opt', 'autounlock', null, chance(0.5)], ['wait', 1]]);
        if (m === 'menu_objsyms') return seq('opt24-objsyms-menu', [K([], { mans: [{ re: 'menu_objsyms|Select|symbols', send: [pick(['5', '4', '1'])] }] }), ['opt', 'menu_objsyms', null, true], ['wait', 1]]);
        if (m === 'petattr') return seq('opt24-petattr-none', [K([], { mans: [{ re: 'petattr|attribute|Select', pick: 'none' }] }), ['opt', 'petattr', null, true], ['wait', 1], ['opt', 'hilite_pet', null, chance(0.5)], ['wait', 1]]);
        // "bind keys" (cmd.c handler_rebind_keys): "view changed key binds"
        // is listed once a BIND= line or a rebinding changed a key.
        return seq('opt24-bindkeys', [K([], { mans: [{ re: 'Do what\\?', pick: chance(0.8) ? 'view changed' : 'bind key to' }, { re: MENU, send: navNone() }, { re: 'Do what\\?', send: [ESC] }, { re: MENU, send: [ESC] }], ans: [{ re: 'key|Key', keys: [ESC] }] }), ['opt', 'bind keys', null, true], ['wait', 1]]);
    }
    if (k === 'comp') { const [n, vs] = pick(O24_COMP); return seq(`opt24-${n}`, [['ans', [{ re: 'to what\\?|Enter|new value', keys: [...pick(vs), ENTER] }]], ['opt', n, pick(vs), chance(0.5)], ['wait', 1], ...(chance(0.5) ? [K(['O'], { mans: [{ re: 'Options', send: navNone() }] })] : [])]); }
    if (k === 'open') { const [n] = pick(O24_COMP); return seq(`opt24-open-${n}`, [K([], { ans: [{ re: 'to what\\?|Enter|new value', keys: [...(chance(0.4) ? text() : []), pick([ESC, ENTER])] }], mans: [chance(0.6) ? { re: MENU, pick: '(?!)' } : { re: MENU, send: navNone() }] }), ['opt', n, null, chance(0.5)], ['wait', 1]]); }
    if (k === 'O') return seq('O24-browse', [K(['O'], { mans: [{ re: 'Options', send: [...navNone().slice(0, -1), pick(['?', '>', '|', '<']), ...navNone()] }] })]);
    return P[pick(OLD)]();
};

// ins24: insight and information windows after state has accumulated:
// play (with descents allowed), then ^X, #overview, #conduct,
// #achievements, #vanquished with its sort menu, #genocided, #chronicle,
// discoveries sorted each way (insight.c, dungeon.c overview, o_init.c).
P24.ins24 = () => {
    const k = weighted([['play', 3], ['info', 5], ['disco', 2], ['old', 1]]);
    if (k === 'play') return seq('ins-play', [['raw', { k: 'play', b11: true, n: range(10, 40), stairs: true }]]);
    if (k === 'disco') return seq('disco', [K([pick(['\\', '`'])], { ans: [{ re: 'class|What type', keys: [pick(CLASSES)] }], mans: [{ re: 'order|sort|View discoveries|Sort', send: [pick(['a', 'b', 'c', 'd', 'e', ESC])] }, { re: MENU, send: navNone() }] })]);
    const name = pick(['attributes', 'overview', 'chronicle', 'conduct', 'vanquished', 'genocided', 'achievements', 'known', 'showgold', 'seespells', 'spells', 'enhance', 'terrain', 'annotate']);
    return seq(`ins-${name}`, [K(name === 'attributes' && chance(0.6) ? ['\x18'] : XK(name), { ans: [{ re: 'Do you want|sorted|order|annotate|What do you want', keys: [pick(['y', 'n', 'a', ESC])] }], mans: [{ re: 'order|sort|Sort|View which', send: [pick(['a', 'b', 'c', 'd', 'e', 'f', 'g', ESC])] }, { re: MENU, send: navNone() }, { re: MENU, send: navNone() }] })]);
};
// ---------------------------------------------------------------- options
const HILITES = ['hitpoints/100%/gray&normal', 'hitpoints/<100%/green&normal', 'hitpoints/<66%/yellow&normal', 'hitpoints/<50%/orange&normal', 'hitpoints/<33%/red&bold', 'hitpoints/<15%/red&inverse',
    'gold/up/yellow/down/brown', 'characteristics/up/green/down/red', 'condition/major/orange&inverse', 'condition/minor/yellow&underline', 'hunger/Hungry/yellow', 'hunger/Weak/red&bold', 'power/<50%/cyan',
    'experience-level/up/green', 'armor-class/down/green/up/red', 'dungeon-level/changed/cyan&underline', 'carrying-capacity/Burdened/yellow&blink', 'title/always/bright-blue', 'time/changed/magenta', 'experience/up/bright-green',
    'alignment/always/white&dim', 'hitpoints/criticalhp/red&inverse', 'Strength/>=18/bright-cyan', 'gold/>99/yellow&bold', 'power/=0/red', 'hunger/Satiated/green', 'condition/blind/white&inverse'];
// Rule forms batch 23 did not write (botl.c parse_status_hl2, parse_condition,
// splitsubfields, is_ltgt_percentnumber): <=, >=, absolute and percentage
// thresholds on every field, text values for alignment, hunger and
// encumbrance, several attributes, every condition name, and malformed rules
// (the rc error path).
const HILITES24 = ['hitpoints/<=5/red&bold&inverse', 'hitpoints/>=90%/green', 'hitpoints-max/up/green/down/red', 'power/<=25%/magenta&underline', 'power-max/changed/cyan', 'Dexterity/<10/red', 'Constitution/>=16/green&bold',
    'Intelligence/changed/yellow', 'Wisdom/always/brown', 'Charisma/=10/blue', 'score/up/green', 'score/>1000/bright-magenta', 'HD/up/red', 'experience/>=20/yellow', 'experience-level/>=2/bright-green&bold',
    'alignment/lawful/white/neutral/gray/chaotic/red', 'alignment/Chaotic/red&inverse', 'hunger/Not Hungry/green', 'hunger/Fainting/red&blink', 'hunger/Satiated/yellow&underline', 'carrying-capacity/Stressed/orange', 'carrying-capacity/Unencumbered/green',
    'title/changed/yellow', 'dungeon-level/>=3/red', 'dungeon-level/<2/green', 'armor-class/<=5/green/>8/red', 'armor-class/always/cyan&dim', 'gold/<5/red', 'gold/changed/yellow&bold', 'time/>=500/red', 'version/always/blue',
    'condition/stone/red&inverse', 'condition/slime/green', 'condition/strngl/red&blink', 'condition/foodpois/magenta', 'condition/termill/red', 'condition/hallu/bright-magenta', 'condition/conf/yellow', 'condition/stun/orange',
    'condition/lev/cyan', 'condition/fly/cyan', 'condition/ride/green', 'condition/deaf/brown', 'condition/blind+deaf/white', 'condition/barehanded/dim', 'condition/elf_iron/red', 'condition/held/orange', 'condition/glowhands/magenta',
    'condition/inlava/red', 'condition/trapped/yellow', 'condition/tethered/cyan', 'condition/submerged/blue', 'condition/unconscious/dim', 'condition/woundedlegs/orange', 'condition/parlyz/red', 'condition/sleeping/blue', 'condition/busy/gray', 'condition/icy/white',
    'condition/all/red', 'condition/major/red/minor/yellow', 'hitpoints/<50%/nocolor&bold', 'hitpoints/up/green&normal/down/red&normal', 'Strength/18/yellow', 'Strength/up/green/down/red/changed/yellow',
    'hitpoints/<120%/red', 'hitpoints/xyz/red', 'gold/<>5/red', 'hunger/Starving/red', 'nofield/up/red', 'hitpoints/<50%/plaid', 'condition/notacond/red', 'hitpoints/<-5/red',
    // Forms from the group B classification (targets/hows-B.txt).
    'hitpoints/>100%/red', 'condition/blind/none', 'title/Stripling Rhizotomist/red', 'title/Plunderer/yellow', 'time/>=1/red', 'gold/<0/red', 'align/always/red', 'gold/0/red', 'gold/<5/red', 'hitpoints/<<5/red', 'condition/', 'condition/blind',
    'armor-class/<-1/red', 'hitpoints/always/red+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold+bold', 'condition/blind+deaf+stun+conf+hallu+lev+fly+ride+stone+slime+strngl+foodpois+termill+barehanded+busy+glowhands/red',
    'condition/blind/red&bold', 'condition/blind/red&italic', 'condition/blind/red&blink', 'score/always/red', 'hitpoints/100%/green/<50%/red', 'gold/0/red/<5/blue'];
// A rule then a later clearing line (botl.c clear_status_hilites).
const HL_CLEAR = ['OPTIONS=hilite_status:hitpoints/always/red', 'OPTIONS=!hilite_status:x'];
const MSGTYPES = ['MSGTYPE=hide "You see here .*"', 'MSGTYPE=stop "You can\'t go (up|down) here\\."', 'MSGTYPE=norep "You hear .*"', 'MSGTYPE=show "There is a .*"', 'MSGTYPE=hide "You swap places .*"',
    'MSGTYPE=norep "You see no objects here\\."', 'MSGTYPE=stop "Things that are here:"', 'MSGTYPE=hide "Unknown command.*"', 'MSGTYPE=norep "You find .*"', 'MSGTYPE=stop "Welcome to .*"'];
const MENUCOLORS = ['MENUCOLOR=" blessed "=green', 'MENUCOLOR=" cursed "=red&bold', 'MENUCOLOR=" uncursed "=cyan', 'MENUCOLOR=" named "=magenta&underline', 'MENUCOLOR="\\(being worn\\)"=yellow&inverse', 'MENUCOLOR="(Weapons|Armor)"=bright-blue', 'MENUCOLOR="gold"=yellow'];
// SYMBOLS= lines (symbols.c parse_sym_line): map symbols, a few that name
// glyph customisations, bad names and bad values.
const SYMLINES = ['SYMBOLS=S_vwall:|,S_hwall:-', 'SYMBOLS=S_room:\\x2e', 'SYMBOLS=S_corr:\\#', 'SYMBOLS=S_boulder:0', 'SYMBOLS=S_pool:\\x7e', 'SYMBOLS=S_tree:\\^', 'SYMBOLS=S_fountain:\\{,S_sink:\\#',
    'SYMBOLS=S_ndoor:.,S_vodoor:-,S_hodoor:|', 'SYMBOLS=S_upstair:<,S_dnstair:>', 'SYMBOLS=S_altar:_,S_grave:|', 'SYMBOLS=S_darkroom:\\x20', 'SYMBOLS=S_golem:\'', 'SYMBOLS=S_dog:d,S_cat:f', 'SYMBOLS=S_weapon:)',
    'SYMBOLS=S_unexplored:\\x60', 'SYMBOLS=S_nosuchsym:x', 'SYMBOLS=S_room', 'SYMBOLS=S_vwall:\\xb3', 'SYMBOLS=S_rock:\\u2591', 'SYMBOLS=G_fountain:\\{', 'SYMBOLS=G_dog_wolf:W', 'SYMBOLS=S_strange_obj:]'];
const BINDS = ['BIND=Z:inventory', 'BIND=J:look', 'BIND=g:pray', 'BIND=x:attributes', 'BIND=^A:overview', 'BIND=M:conduct', 'BIND=\\:discoveries', 'BIND=^B:redraw', 'BIND=G:nothing', 'BIND=m:terrain',
    'BIND=Z:nosuchcommand', 'BIND=Z', 'BIND=M-x:version', 'BIND=\\xe7:history', 'BIND=K:herecmdmenu', 'BIND=I:optionsfull'];
// rc options batch 23 never set (rc24): status fields new in 5.0, version
// display, menu behaviour, look/whatis filters, sorting, tips, and
// malformed or out-of-range values each on its own OPTIONS line so one
// error does not drop the rest.
const RC24 = ['showvers', 'versinfo:1', 'versinfo:3', 'versinfo:7', 'armorstatus', 'weaponstatus', 'terrainstatus', 'showdamage', 'spot_monsters', 'mention_map', 'accessiblemsg', 'price_quotes', 'menu_tab_sep', 'menuinvertmode:1', 'menuinvertmode:2',
    'query_menu', 'whatis_menu', 'whatis_moveskip', 'whatis_filter:view', 'whatis_filter:area', 'sortdiscoveries:c', 'sortdiscoveries:a', 'sortvanquished:d', 'packorder:%)[?!', 'tips', '!tips', 'herecmd_menu', 'toptenwin', 'use_inverse', '!use_inverse',
    'use_darkgray', '!use_darkgray', 'wraptext', 'status_updates', '!status_updates', 'customsymbols', 'customcolors', 'safe_wait', '!safe_wait', 'autounlock:untrap+apply-key+kick', 'paranoid_confirmation:Confirm quit attack pray wand-break',
    'pickup_burden:burdened', 'petattr:underline', 'petattr:dim', 'menu_deselect_all:\\', 'menu_select_page:,', 'menu_search:/', 'menu_first_page:^', 'vary_msgcount:3', 'scroll_amount:2', 'tile_width:16', 'windowborders:2', 'align_status:right',
    'align_message:bottom', 'font_menu:fixed', 'runmode:nosuch', 'menustyle:x', 'msghistory:-3', 'pile_limit:-1', 'statuslines:4', 'symset:nosuchset', 'roguesymset:RogueEpyx', 'symset:plain', 'symset:Curses', 'symset:Enhanced1',
    'nosuchoption', '!nosuchbool', 'fruit:', 'disclose:xi', 'scores:frog', 'whatis_coord:nowhere', 'sortloot:q', 'perminv_mode:all', 'perminv_mode:gold', 'hilite_status:nosuch/up/red', 'msg_window:x', 'autopickup:yes', 'boulder:0', 'boulder:\\x60'];
// rc forms the group A classification (targets/hows-A.txt) lists as
// reaching unrun options.c, coloratt.c, glyphs.c and symbols.c lines: other
// ports' window options (parsed and stored, or rejected), negations and
// missing values, bad values, prefix options, duplicates, long elements,
// glyph and window colour forms. Each entry is a list of rc lines.
const X = (n) => 'x'.repeat(n);
const RC_A = [
    ['OPTIONS=windowcolors:menu white/black message green/yellow'], ['OPTIONS=windowcolors:menu'], ['OPTIONS=windowcolors:menu white'], ['OPTIONS=windowcolors:menu white/crimson status #ff0000/black'], ['OPTIONS=windowcolors:bogus'],
    ['OPTIONS=map_mode:ascii8x8'], ['OPTIONS=map_mode:fit_to_screen'], ['OPTIONS=map_mode:tiles'], ['OPTIONS=map_mode:bogus'], ['OPTIONS=!map_mode:tiles'],
    ['OPTIONS=font_size_map:12'], ['OPTIONS=font_size_message:10'], ['OPTIONS=font_size_menu:9'], ['OPTIONS=font_size_status:11'], ['OPTIONS=font_size_text:8'], ['OPTIONS=fontxyz:1'], ['OPTIONS=!font_map'], ['OPTIONS=font_map'], ['OPTIONS=font_map:a', 'OPTIONS=font_map:a'], ['OPTIONS=font_size_map:12', 'OPTIONS=font_size_map:14'],
    ['OPTIONS=windowborders:3'], ['OPTIONS=!windowborders'], ['OPTIONS=windowborders'], ['OPTIONS=!windowborders:1'], ['OPTIONS=windowborders:9'],
    ['OPTIONS=align_message:top'], ['OPTIONS=align_message:left'], ['OPTIONS=align_message:bogus'], ['OPTIONS=!align_message:top'], ['OPTIONS=align_status:bottom'], ['OPTIONS=align_status:right'], ['OPTIONS=align_status'], ['OPTIONS=align_status:bogus'],
    ['OPTIONS=mouse_support'], ['OPTIONS=mouse_support:2'], ['OPTIONS=mouse_support:7'], ['OPTIONS=player_selection:dialog'], ['OPTIONS=player_selection:bogus'], ['OPTIONS=warnings:0123456'],
    ['OPTIONS=term_cols:80'], ['OPTIONS=term_cols:0'], ['OPTIONS=term_rows:24'], ['OPTIONS=term_rows:0'], ['OPTIONS=prayconfirm'], ['OPTIONS=!prayconfirm'], ['OPTIONS=prayconfirm:yes'],
    ['OPTIONS=scroll_amount:5'], ['OPTIONS=!scroll_amount'], ['OPTIONS=!scroll_amount:5'], ['OPTIONS=scroll_margin:5'], ['OPTIONS=!scroll_margin'], ['OPTIONS=tile_height:16'], ['OPTIONS=!tile_height'], ['OPTIONS=!tile_width:16'], ['OPTIONS=tile_file'], ['OPTIONS=tile_file:a.bmp', 'OPTIONS=tile_file:b.bmp'],
    ['OPTIONS=vary_msgcount:3'], ['OPTIONS=vary_msgcount'], ['OPTIONS=cond_xyzzy'], ['OPTIONS=cond_'], ['OPTIONS=menu_objsyms:3'], ['OPTIONS=menu_objsyms:9'], ['OPTIONS=!menu_objsyms'], ['OPTIONS=altkeyhandling:ray'], ['OPTIONS=altkeyhandling:bogus'],
    ['OPTIONS=whatis_filter:none'], ['OPTIONS=whatis_filter:view'], ['OPTIONS=!whatis_filter'], ['OPTIONS=whatis_filter'], ['OPTIONS=ascii_map'], ['OPTIONS=tiled_map'], ['OPTIONS=!autopickup:true'], ['OPTIONS=!verbose:yes'],
    ['OPTIONS=autounlock:none+kick'], ['OPTIONS=autounlock:kick+'], ['OPTIONS=!autounlock'], ['OPTIONS=autounlock'], ['OPTIONS=autounlock:-untrap'], ['OPTIONS=sortvanquished:3'], ['OPTIONS=sortvanquished:x'], ['OPTIONS=!sortvanquished'], ['OPTIONS=sortvanquished'],
    ['OPTIONS=sortdiscoveries:0'], ['OPTIONS=sortdiscoveries:2'], ['OPTIONS=!sortdiscoveries'], ['OPTIONS=sortdiscoveries'], [`OPTIONS=fruit:${X(130)}`], ['OPTIONS=!paranoid_confirmation'], ['OPTIONS=!paranoid_confirmation:pray'], ['OPTIONS=paranoid_confirmation:+pray noquit'],
    ['OPTIONS=paranoid_confirmation:+pray ! quit'], ['OPTIONS=paranoid_confirmation:none'], ['OPTIONS=paranoid_confirmation:+ pray'], ['OPTIONS=pettype:random'], ['OPTIONS=!pettype'], ['OPTIONS=playmode:bogus'], ['OPTIONS=playmode'],
    ['OPTIONS=menu_first_page:)'], ['OPTIONS=!disclose:+i'], ['OPTIONS=disclose:+k'], ['OPTIONS=disclose:+d'], ['OPTIONS=disclose:?i'], ['OPTIONS=disclose:#i'], ['OPTIONS=disclose:i'], ['OPTIONS=menu_headings'], ['OPTIONS=!menu_headings:bold'], ['OPTIONS=menu_headings:bold&red'], ['OPTIONS=menu_headings:bogus'], ['OPTIONS=menu_headings:4'],
    ['OPTIONS=!msg_window:full'], ['OPTIONS=!msghistory:20'], ['OPTIONS=!perminv_mode'], ['OPTIONS=!perminv_mode:full'], ['OPTIONS=perminv_mode:1'], ['OPTIONS=pickup_burden:n'], ['OPTIONS=pickup_burden'], ['OPTIONS=!pile_limit:5'],
    ['OPTIONS=symset:plain', 'OPTIONS=IBMgraphics'], ['OPTIONS=IBMgraphics,DECgraphics'], ['OPTIONS=roguesymset:RogueEpyx', 'OPTIONS=roguesymset:RogueEpyx'], ['OPTIONS=roguesymset'], ['OPTIONS=!whatis_coord'], ['OPTIONS=whatis_coord'], ['OPTIONS=!runmode'], ['OPTIONS=soundlib'],
    ['OPTIONS=pettype:dog', 'OPTIONS=pet:cat'], ['OPTIONS=dogname:none'], ['OPTIONS=catname:none'], ['OPTIONS=fruit:KIWI'], ['OPTIONS=fruit:tin of newt'], ['OPTIONS=boulder:\\o140'], ['OPTIONS=boulder:^A'], ['OPTIONS=petattr:none', 'OPTIONS=hilite_pet'],
    ['OPTIONS=glyph:G_boulder/crimson'], ['OPTIONS=glyph:G_boulder/ red'], ['OPTIONS=glyph:G_boulder/dim-grey'], ['OPTIONS=glyph:G_sapphire:U+2666/red'], ['OPTIONS=glyph:G_turquoise:U+2666'], ['OPTIONS=windowtype:tty'], ['OPTIONS=menuinvertmode:0'],
    ['SYMBOLS=S_boulder:\'\\x41\''], ['SYMBOLS=S_boulder:\'\\\'\''], ['SYMBOLS=G_boulder:U+0030'], ['SYMBOLS=S_boulder:\',\''], ['SYMBOLS=S_boulder:\\,x'], ['SYMBOLS=S_boulder:\':\''], ['SYMBOLS=G_bogus:U+0041'],
    ['BIND=mouse1:travel'], ['BIND=mouse1:search'], ['BIND=M-C-a:search'], ['BIND=M-ab:search'], ['BIND=,:search'], ['BIND=\\,:search,x:search'], ['BIND=x:search,y:bogus'], ['BIND=a:menu_first_page'], [`BIND=\\${X(130)}:search`],
    [`MENUCOLOR=${X(251)}=red`, 'OPTIONS=menucolors'], [`MSGTYPE=hide "${X(250)}"`], ['MENUCOLOR="foo"=4'], [`OPTIONS=${X(140)}`],
];
function displayTokens(fam) {
    const t = []; const lines = []; const solo = [];
    t.push(`menustyle:${fam === 'count24' && chance(0.85) ? 'traditional' : pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.8)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.25)) t.push(`msghistory:${pick([3, 8, 20, 60, 200])}`);
    if (chance(0.6)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.5)) t.push('showexp');
    if (chance(0.7)) t.push('time');
    if (chance(0.25)) t.push('showscore');
    if (chance(0.3)) t.push('hitpointbar');
    if (chance(fam === 'sym24' ? 0.3 : 0.4)) t.push('symset:DECgraphics');
    if (chance(0.25)) t.push('!color'); else if (chance(0.5)) t.push('color');
    if (chance(0.3)) t.push(`menu_headings:${pick(['bold', 'inverse', 'underline', 'blink', 'dim', 'none'])}`);
    if (chance(0.15)) t.push('perm_invent');
    for (const [o, p] of [['lootabc', 0.1], ['!menu_overlay', 0.15], ['!sortpack', 0.1], ['!fixinv', 0.1], ['standout', 0.15], ['mention_decor', 0.15], ['mention_walls', 0.15], ['autodescribe', 0.4], ['hilite_pet', 0.2], ['hilite_pile', 0.15],
        ['lit_corridor', 0.15], ['!dark_room', 0.1], ['force_invmenu', 0.15], ['showrace', 0.15], ['!verbose', 0.12]]) if (chance(p)) t.push(o);
    if (chance(0.15)) t.push(`sortloot:${pick(['full', 'loot', 'none'])}`);
    if (chance(0.15)) t.push('implicit_uncursed'); else if (chance(0.1)) t.push('!implicit_uncursed');
    if (chance(0.25)) t.push(`whatis_coord:${pick(['none', 'map', 'compass', 'screen'])}`);
    if (chance(0.15)) t.push(`pile_limit:${pick([0, 1, 3, 10])}`);
    if (chance(fam === 'end24' ? 0.6 : 0.1)) t.push(`scores:${pick(['3 top/1 around/own', '1 top', 'own', '5 top/2 around', 'all', '0 top/0 around'])}`);
    if (chance(0.15)) t.push(`menu_objsyms:${pick(['headings', 'entries', 'both', 'none'])}`);
    // rc24 games carry many of the RC24 tokens, each on its own line;
    // other games carry a few.
    const nrc = fam === 'rc24' ? range(5, 14) : chance(0.5) ? range(1, 3) : 0;
    for (let i = 0; i < nrc; i++) solo.push(pick(RC24));
    // rc24 games also carry several RC_A forms; other games one at times.
    const na = fam === 'rc24' ? range(4, 12) : chance(0.3) ? 1 : 0;
    for (let i = 0; i < na; i++) lines.push(...pick(RC_A));
    const hl = fam === 'hl24' ? 0.95 : 0.45;
    if (chance(hl)) {
        t.push(`statushilites:${pick([0, 1, 3, 5, 10])}`);
        for (let i = range(1, fam === 'hl24' ? 10 : 6); i > 0; i--) lines.push(`OPTIONS=hilite_status:${chance(fam === 'hl24' ? 0.7 : 0.4) ? pick(HILITES24) : pick(HILITES)}`);
        if (chance(0.08)) lines.push(...HL_CLEAR);
    }
    if (chance(0.3)) for (let i = range(1, 4); i > 0; i--) lines.push(pick(MSGTYPES));
    if (chance(0.25)) { t.push('menucolors'); for (let i = range(1, 4); i > 0; i--) lines.push(pick(MENUCOLORS)); }
    if (chance(fam === 'sym24' ? 0.9 : 0.1)) for (let i = range(1, 5); i > 0; i--) lines.push(pick(SYMLINES));
    if (chance(fam === 'bind24' ? 0.9 : 0.08)) for (let i = range(1, 5); i > 0; i--) lines.push(pick(BINDS));
    if (fam === 'sym24' && chance(0.6)) solo.push(pick(['symset:plain', 'symset:Curses', 'symset:Enhanced1', 'symset:Enhanced2', 'symset:DECgraphics', 'roguesymset:RogueEpyx', 'roguesymset:RogueIBM', 'symset:IBMGraphics_2', 'symset:Rogue', 'symset:nosuchset']));
    return { t, lines, solo: [...new Set(solo)] };
}
function playTokens(fam) {
    const t = ['!tutorial'];
    if (chance(0.5)) t.push('!legacy');
    if (chance(0.2)) t.push(`number_pad:${pick([1, 1, 2])}`);
    if (chance(0.5)) { t.push('autopickup'); if (chance(0.75)) t.push(`pickup_types:${[...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$'}`); } else t.push('!autopickup');
    if (chance(0.3)) t.push(`runmode:${pick(['teleport', 'run', 'walk', 'crawl'])}`);
    for (const [o, p] of [['rest_on_space', 0.1], ['pushweapon', 0.15], ['autoquiver', 0.2], ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['!confirm', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.3)) t.push(`pettype:${pick(['cat', 'dog', 'horse', 'none'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'slime mold', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
    if (chance(fam === 'end24' ? 0.85 : 0.2)) t.push(`disclose:${pick(['-i -a -v -g -c -o', 'yi ya yv yg yc yo', '+i +a +v +g +c +o', 'ni na nv ng nc no', 'ai aa av ag ac ao', 'yi +a -v ng ac yo', 'i a v g c o'])}`);
    if (fam === 'end24' && chance(0.4)) t.push(pick(['!tombstone', 'tombstone']));
    if (fam === 'end24' && chance(0.3)) t.push('reroll');
    if (chance(fam === 'end24' ? 0.4 : 0.1)) t.push(`paranoid_confirmation:${pick(['pray', 'quit', 'pray quit', 'Confirm quit', 'quit die'])}`);
    return t;
}
// start24: leave some of role, race, gender, alignment and name open, or
// give them as random, negated or abbreviated choices.
// Selection rc forms from the group D classification (targets/hows-D.txt):
// negated choices that leave one aspect forced, a filter that forces the
// role or race.
const START_RC = [['role:valkyrie', 'race:human', 'alignment:lawful', 'gender:!female'], ['role:samurai', 'race:!human'], ['role:valkyrie', 'gender:!female'], ['role:wizard', 'race:human', 'gender:male', 'alignment:!neutral !chaotic'],
    ['role:!arc'], ['role:!cav val'], ['role:cav val'], ['alignment:!lawful !chaotic'], ['role:wizard', 'race:!human !gnome !orc'], ['role:wizard'], ['role:wizard', 'race:human'], ['race:! orc'], ['role:Val=x']];
function charTokens(c, fam) {
    if (fam === 'start24' && chance(0.35)) return [...(chance(0.5) ? [`name:${c.name}`] : []), ...pick(START_RC)];
    if (fam !== 'start24') return [`name:${c.name}`, `role:${c.role}`, `race:${c.race}`, `gender:${c.gender}`, `align:${c.align}`];
    const t = [];
    if (chance(0.5)) t.push(`name:${c.name}`);
    const opt = (k, v, alts) => { const r = rng.next(); if (r < 0.35) return; if (r < 0.55) t.push(`${k}:${v}`); else if (r < 0.7) t.push(`${k}:random`); else if (r < 0.85) t.push(`${k}:!${pick(alts)}`); else t.push(`${k}:${v.slice(0, 3)}`); };
    opt('role', c.role, ['Archeologist', 'Barbarian', 'Wizard', 'Valkyrie', 'Samurai', 'Priest']);
    opt('race', c.race, ['elf', 'dwarf', 'orc', 'gnome']);
    opt('gender', c.gender, ['male', 'female']);
    opt('align', c.align, ['lawful', 'chaotic', 'neutral']);
    if (chance(0.2)) t.push(pick(['player_selection:dialog', 'player_selection:prompts']));
    return t;
}
const rcText = (c, fam, play, disp) => `${[...(charTokens(c, fam).length ? [`OPTIONS=${charTokens(c, fam).join(',')}`] : []), `OPTIONS=${[...play, ...disp.t].join(',')}`, ...disp.solo.map((o) => `OPTIONS=${o}`), ...disp.lines].join('\n')}\n`;

// ---------------------------------------------------------------- games
let charPool = [];
// count24 games favour roles that start with stacks (counts at [yn#aq]).
const STACK_ROLES = new Set(['Samurai', 'Ranger', 'Rogue', 'Tourist', 'Priest', 'Caveman', 'Knight', 'Healer', 'Archeologist', 'Monk']);
function nextCharacter(fam) {
    if (fam === 'count24' && chance(0.8)) return { ...pick(VALID_CHARACTERS.filter((c) => STACK_ROLES.has(c.role))), name: pick(NAMES) };
    if (!charPool.length) {
        charPool = VALID_CHARACTERS.map((c) => ({ ...c }));
        for (let i = charPool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [charPool[i], charPool[j]] = [charPool[j], charPool[i]]; }
    }
    return { ...charPool.pop(), name: pick(NAMES) };
}
const fmt = (d) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
function randomDate() {
    const t0 = Date.UTC(2000, 0, 1); const t1 = Date.UTC(2030, 11, 31);
    const d = new Date(t0 + Math.floor(rng.next() * (t1 - t0) / 1000) * 1000);
    d.setUTCHours(range(8, 20), range(0, 59), range(0, 59));
    return d;
}
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + range(600, 5 * 86400));
    d.setUTCHours(range(8, 20));
    return fmt(d);
}
const probeKeys = (p) => 6 + p.ops.reduce((n, op) => n + (op[0] === 'keys' ? op[1].length + 4 * op[3].length : op[0] === 'opt' ? 12 : op[0] === 'play' ? op[1] * 3 : op[0] === 'raw' ? (op[1].n || 1) * 3 : 2), 0);
const FAMILY_WEIGHTS = [['end24', 12], ['start24', 8], ['here24', 9], ['count24', 9], ['hl24', 12], ['sym24', 9], ['bind24', 9], ['opts24', 11], ['ins24', 9], ['rc24', 12]];
const INTERFACE_PROBE_FAMILIES = FAMILY_WEIGHTS.map(([f]) => f);
// rc24's probes are batch 23's and batch 24's display probes: its target
// is what the rc sets.
P24.rc24 = () => (chance(0.5) ? P24[pick(['opts24', 'hl24', 'ins24', 'sym24'])]() : P[pick(OLD)]());
const FAMILIES = Object.keys(P).filter((f) => f !== 'dbg23');
const OTHER24 = INTERFACE_PROBE_FAMILIES.filter((f) => f !== 'start24' && f !== 'rc24');
// mixKinds: the kinds a game kept under --omit-probe-kinds (names from both
// sets, which share none), or null for the half-and-half draw.
const anyProbe = (mixKinds) => {
    if (!mixKinds) return chance(0.5) ? P[pick(FAMILIES)]() : P24[pick(OTHER24)]();
    const kind = pick(mixKinds);
    return (P24[kind] ?? P[kind])();
};

function game(i, famOverride) {
    const id = `${PREFIX}${String(i).padStart(5, '0')}`;
    const family = famOverride || weighted(FAMILY_WEIGHTS);
    const mixKinds = OMIT_PROBE_KINDS == null ? null : omitKinds(rng, [...FAMILIES, ...OTHER24], OMIT_PROBE_KINDS);
    // Whether any probe came from mixKinds: only then does the game's
    // sources name them.
    let mixed = false;
    const character = nextCharacter(family);
    const botSeed = newSeed();
    const play = playTokens(family);
    if (family === 'end24' && chance(0.25)) play.unshift('playmode:explore');
    let disp = displayTokens(family);
    const hlFields = () => { HL_RC_FIELDS.length = 0; for (const l of disp.lines) { const m = l.match(/^OPTIONS=hilite_status:([a-zA-Z-]+)\//u); if (m && !HL_RC_FIELDS.includes(m[1])) HL_RC_FIELDS.push(m[1]); } };
    hlFields();
    // start24 games are one segment: a later segment's rc would have to name
    // the character chosen in menus and typed at "Who are you?".
    const n = family === 'start24' ? 1 : family === 'end24' ? weighted([[1, 3], [2, 2]]) : weighted([[1, 5], [2, 3], [3, 2]]);
    const changeDisplay = n > 1 && chance(0.3);
    const modeBase = { pace: weighted([[0.7, 3], [1.0, 3], [1.4, 1]]), shop: chance(0.7), petWait: chance(0.6), useRate: weighted([[0.03, 2], [0.06, 2]]), restAt: weighted([[0.4, 1], [0.5, 2]]) };
    if (family === 'start24') Object.assign(modeBase, { pickMode: chance(0.9) ? 'menus' : 'auto', askName: chance(0.25) ? pick(['1abc', '!x', '9', '-dash', ' lead', '.dot']) : [...text()].join('') || 'Anon' });
    let dt = fmt(randomDate());
    const segments = [];
    for (let k = 0; k < n; k++) {
        if (k > 0) { dt = laterDatetime(dt); if (changeDisplay) { disp = displayTokens(family); hlFields(); } }
        const np = k === 0 ? range(18, 36) : range(8, 18);
        const probes = Array.from({ length: np }, () => (chance(0.7) ? P24[family]() : (mixed = true, anyProbe(mixKinds))));
        if (family === 'end24' && k === n - 1) { if (chance(0.3)) probes.push(escapeProbe()); probes.push(quitProbe()); }
        const between = [0, 2];
        const before = k === 0 ? range(3, 10) : range(0, 4);
        const est = probes.reduce((a, p) => a + 0.9 * probeKeys(p) + 3 * ((between[0] + between[1]) / 2), 0) + 3 * before;
        // An end24 game's last segment ends with the quit, whose prompts
        // come after its agenda: no saveAfter (which would stop at the
        // agenda's end, before "Really quit?"), and room for the prompts.
        const quits = family === 'end24' && k === n - 1;
        const keys = Math.max(200, Math.min(2400, Math.round(quits ? 1.3 * est + 150 : est)));
        const modeOpts = { ...modeBase, before, between, probes, saveAfter: !quits, ...(k > 0 ? { afterRestore: true, hist: range(1, 2) } : {}) };
        segments.push({ seed: newSeed(), datetime: dt, keys, end: k < n - 1 ? 'save' : 'stop', nethackrc: rcText(character, family, play, disp), style: 'explore', mode: family, modeOpts });
    }
    const variant = `${family}-${(segments[0].nethackrc.match(/menustyle:(\w+)/u) || [])[1]}`;
    return { id, family, variant, bot: true, continueOnDeath: family !== 'end24', maxSegments: n + 2, twoSeg: n > 1, rcSource: 'disp24', sources: mixKinds && mixed ? [family, `kinds:${mixKinds.join('+')}`] : [family], dateKind: 'random', character, botSeed, segments };
}

// --stratified gives each family the same number of games (in turn), for
// pilots; otherwise families are drawn by FAMILY_WEIGHTS.
const out = [];
for (let i = 1; i <= COUNT; i++) out.push(JSON.stringify(game(i, args.includes('--stratified') ? INTERFACE_PROBE_FAMILIES[(i - 1) % INTERFACE_PROBE_FAMILIES.length] : null)));
for (const l of out) {
    const g = JSON.parse(l);
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if ((k === 're' || k === 'pick') && typeof v === 'string') new RegExp(v, 'u'); walk(v); } };
    walk(g.segments);
    for (const ch of JSON.stringify(g.segments)) if (ch.codePointAt(0) > 0xff) throw new Error(`character above U+00FF in ${g.id}: U+${ch.codePointAt(0).toString(16)}`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
