// Generate batch 23 game specifications: display-only commands in normal
// play (display-probes.mjs on long-natural.mjs's 'long22' explorer). Each game runs an
// agenda of short 'seq' probes, most of them commands that draw but change
// no game state (inventory displays, farlook, information windows, help,
// message history, the options menus, naming, menus paged and cancelled),
// with a little ordinary play between them, under display and menu options
// drawn per game. dbg23 games (about one in nine) run in debug mode and
// start with wishes for a long, varied inventory; every other family runs
// in normal mode.
// Usage: node display-only.mjs --count 100 --seed 2026230101 --prefix p1- [--out inputs/x.jsonl] [--omit-probe-kinds 0.5]
// --omit-probe-kinds p: each game draws its probes from other families
// (three in ten) from a random subset of them, each left out with
// probability p (lib.mjs omitKinds()); the sources of a game that drew one
// name the kinds kept.
// Deterministic for a given argument list. Every typed key is one byte
// (refuses a character above U+00FF).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng, omitKinds, omitProbeKindsArg } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '2026230101'));
const PREFIX = arg('--prefix', 'g23-');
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
// Debug-mode start: wishes for a long and varied inventory, then display probes.
const WISHES = ['3 blessed scrolls of identify', 'cursed -1 leather gloves', 'uncursed +2 elven cloak', '2 blessed potions of water', 'magic marker', 'bag of holding', 'blessed spellbook of sleep', '12 darts', '5 uncursed daggers', 'cursed ring of teleportation', 'amulet of ESP', 'wand of digging', 'tin opener', 'figurine of a kitten', '7 food rations', 'lump of royal jelly', 'egg', '3 gray stones', 'diamond', '2 worthless pieces of red glass', 'blessed +0 silver saber', 'crystal ball', 'tinning kit', 'unicorn horn', 'blessed potion of see invisible', 'scroll of gold detection', 'cursed scroll of amnesia', 'fortune cookie', '50 gold pieces', 'oil lamp', 'expensive camera', 'blindfold', 'towel', 'leash', 'saddle', 'statue of a newt', 'large box', 'Grayswandir', 'Magicbane', 'tin of newt meat', 'blessed fireproof +3 speed boots', 'rustproof +1 helmet', 'credit card', 'cream pie', 'blessed horn of plenty'];
P.dbg23 = () => P[pick(['inv23', 'inv23', 'info23', 'look23', 'menu23', 'name23', 'help23', 'msg23'])]();
function dbgStart() {
    const ops = [];
    for (const w of Array.from({ length: range(8, 22) }, () => pick(WISHES))) ops.push(['wish', w]);
    if (chance(0.6)) ops.push(K(['\x09'], { mans: [{ re: MENU, send: chance(0.5) ? ['.', ENTER] : ['a', 'b', 'c', ENTER] }] }));
    if (chance(0.5)) ops.push(K(['\x06']));
    if (chance(0.3)) ops.push(['ans', [{ re: 'To what level|level', keys: [...String(range(2, 6)), ENTER] }]], K(['\x16']));
    return seq('dbgstart', ops);
}
const FAMILIES = Object.keys(P);

// ---------------------------------------------------------------- options
const HILITES = ['hitpoints/100%/gray&normal', 'hitpoints/<100%/green&normal', 'hitpoints/<66%/yellow&normal', 'hitpoints/<50%/orange&normal', 'hitpoints/<33%/red&bold', 'hitpoints/<15%/red&inverse',
    'gold/up/yellow/down/brown', 'characteristics/up/green/down/red', 'condition/major/orange&inverse', 'condition/minor/yellow&underline', 'hunger/Hungry/yellow', 'hunger/Weak/red&bold', 'power/<50%/cyan',
    'experience-level/up/green', 'armor-class/down/green/up/red', 'dungeon-level/changed/cyan&underline', 'carrying-capacity/Burdened/yellow&blink', 'title/always/bright-blue', 'time/changed/magenta', 'experience/up/bright-green',
    'alignment/always/white&dim', 'hitpoints/criticalhp/red&inverse', 'Strength/>=18/bright-cyan', 'gold/>99/yellow&bold', 'power/=0/red', 'hunger/Satiated/green', 'condition/blind/white&inverse'];
const MSGTYPES = ['MSGTYPE=hide "You see here .*"', 'MSGTYPE=stop "You can\'t go (up|down) here\\."', 'MSGTYPE=norep "You hear .*"', 'MSGTYPE=show "There is a .*"', 'MSGTYPE=hide "You swap places .*"',
    'MSGTYPE=norep "You see no objects here\\."', 'MSGTYPE=stop "Things that are here:"', 'MSGTYPE=hide "Unknown command.*"', 'MSGTYPE=norep "You find .*"', 'MSGTYPE=stop "Welcome to .*"'];
const MENUCOLORS = ['MENUCOLOR=" blessed "=green', 'MENUCOLOR=" cursed "=red&bold', 'MENUCOLOR=" uncursed "=cyan', 'MENUCOLOR=" named "=magenta&underline', 'MENUCOLOR="\\(being worn\\)"=yellow&inverse', 'MENUCOLOR="(Weapons|Armor)"=bright-blue', 'MENUCOLOR="gold"=yellow'];
function displayTokens(fam) {
    const t = []; const lines = [];
    t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.8)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.25)) t.push(`msghistory:${pick([3, 8, 20, 60, 200])}`);
    if (chance(0.6)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.5)) t.push('showexp');
    if (chance(0.7)) t.push('time');
    if (chance(0.25)) t.push('showscore');
    if (chance(0.3)) t.push('hitpointbar');
    if (chance(0.45)) t.push('symset:DECgraphics');
    if (chance(0.25)) t.push('!color'); else if (chance(0.5)) t.push('color');
    if (chance(0.3)) t.push(`menu_headings:${pick(['bold', 'inverse', 'underline', 'blink', 'dim', 'none'])}`);
    if (chance(0.15)) t.push('perm_invent');
    if (chance(0.1)) t.push('lootabc');
    if (chance(0.15)) t.push('!menu_overlay');
    if (chance(0.15)) t.push(`sortloot:${pick(['full', 'loot', 'none'])}`);
    if (chance(0.1)) t.push('!sortpack');
    if (chance(0.1)) t.push('!fixinv');
    if (chance(0.15)) t.push('implicit_uncursed'); else if (chance(0.1)) t.push('!implicit_uncursed');
    if (chance(0.15)) t.push('standout');
    if (chance(0.15)) t.push('mention_decor');
    if (chance(0.15)) t.push('mention_walls');
    if (chance(0.25)) t.push(`whatis_coord:${pick(['none', 'map', 'compass', 'screen'])}`);
    if (chance(0.4)) t.push('autodescribe');
    if (chance(0.2)) t.push('hilite_pet');
    if (chance(0.15)) t.push('hilite_pile');
    if (chance(0.15)) t.push('lit_corridor');
    if (chance(0.1)) t.push('!dark_room');
    if (chance(0.15)) t.push(`pile_limit:${pick([0, 1, 3, 10])}`);
    if (chance(0.15)) t.push('force_invmenu');
    if (chance(0.15)) t.push('showrace');
    if (chance(0.12)) t.push('!verbose');
    if (chance(0.1)) t.push(`scores:${pick(['3 top/1 around/own', '1 top', 'own'])}`);
    if (chance(0.15)) t.push(`menu_objsyms:${pick(['headings', 'entries', 'both', 'none'])}`);
    const hl = fam === 'stat23' ? 0.85 : 0.45;
    if (chance(hl)) {
        t.push(`statushilites:${pick([1, 3, 5, 10])}`);
        for (let i = range(1, 7); i > 0; i--) lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`);
    }
    if (chance(fam === 'msg23' ? 0.85 : 0.3)) for (let i = range(1, 4); i > 0; i--) lines.push(pick(MSGTYPES));
    if (chance(fam === 'menu23' || fam === 'inv23' ? 0.6 : 0.25)) { t.push('menucolors'); for (let i = range(1, 4); i > 0; i--) lines.push(pick(MENUCOLORS)); }
    return { t, lines: [...new Set(lines)] };
}
function playTokens() {
    const t = ['!tutorial'];
    if (chance(0.5)) t.push('!legacy');
    if (chance(0.2)) t.push(`number_pad:${pick([1, 1, 2])}`);
    if (chance(0.5)) { t.push('autopickup'); if (chance(0.75)) t.push(`pickup_types:${[...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$'}`); } else t.push('!autopickup');
    if (chance(0.3)) t.push(`runmode:${pick(['teleport', 'run', 'walk', 'crawl'])}`);
    for (const [o, p] of [['rest_on_space', 0.1], ['pushweapon', 0.15], ['autoquiver', 0.2], ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['!confirm', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.3)) t.push(`pettype:${pick(['cat', 'dog', 'horse'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'slime mold', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
    if (chance(0.2)) t.push(`disclose:${pick(['-i -a -v -g -c -o', 'yi ya yv yg yc yo', '+i +a +v +g +c +o'])}`);
    if (chance(0.1)) t.push(`paranoid_confirmation:${pick(['pray', 'quit', 'pray quit'])}`);
    return t;
}
const rcText = (c, play, disp) => `${[`OPTIONS=name:${c.name},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}`, `OPTIONS=${[...play, ...disp.t].join(',')}`, ...disp.lines].join('\n')}\n`;

// ---------------------------------------------------------------- games
let charPool = [];
function nextCharacter() {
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
// Key estimate for a probe: its typed keys plus a few for the menus and
// prompts it opens.
const probeKeys = (p) => 6 + p.ops.reduce((n, op) => n + (op[0] === 'keys' ? op[1].length + 4 * op[3].length : op[0] === 'wish' ? 30 : op[0] === 'opt' ? 12 : op[0] === 'play' ? op[1] * 3 : 2), 0);
const FAMILY_WEIGHTS = [['inv23', 12], ['look23', 12], ['info23', 12], ['help23', 8], ['msg23', 10], ['opt23', 12], ['name23', 10], ['menu23', 10], ['stat23', 8], ['dbg23', 11]];

function game(i) {
    const id = `${PREFIX}${String(i).padStart(5, '0')}`;
    const family = weighted(FAMILY_WEIGHTS);
    const otherKinds = FAMILIES.filter((f) => f !== 'dbg23');
    const mixKinds = OMIT_PROBE_KINDS == null ? otherKinds : omitKinds(rng, otherKinds, OMIT_PROBE_KINDS);
    // Whether any probe came from mixKinds: only then does the game's
    // sources name them.
    let mixed = false;
    const pickMixKind = () => { mixed = true; return pick(mixKinds); };
    const character = nextCharacter();
    const botSeed = newSeed();
    const play = playTokens();
    const debug = family === 'dbg23';
    if (debug) play.unshift('playmode:debug');
    let disp = displayTokens(family);
    const n = weighted([[1, 5], [2, 3], [3, 2]]);
    const changeDisplay = n > 1 && chance(0.3);
    const modeBase = { pace: weighted([[0.7, 3], [1.0, 3], [1.4, 1]]), shop: chance(0.7), petWait: chance(0.6), useRate: weighted([[0.03, 2], [0.06, 2]]), restAt: weighted([[0.4, 1], [0.5, 2]]) };
    let dt = fmt(randomDate());
    const segments = [];
    for (let k = 0; k < n; k++) {
        if (k > 0) { dt = laterDatetime(dt); if (changeDisplay) disp = displayTokens(family); }
        const np = k === 0 ? range(18, 36) : range(8, 18);
        const probes = Array.from({ length: np }, () => P[chance(0.7) ? family : pickMixKind()]());
        if (debug && k === 0) probes.unshift(dbgStart());
        const between = [0, 2];
        const before = k === 0 ? range(3, 10) : range(0, 4);
        // The pilot's probes typed about 0.6 of probeKeys() (traced games
        // p1-00007, -21, -42, -63, -88), and a budget of 1.15 times the
        // estimate left two keys in three to free play. The segment now
        // ends when its agenda does (saveAfter: bot11 'saveNow'), so free
        // play is the short plays between probes and what the explorer does
        // on its own (fights, eating) while the agenda runs.
        const est = probes.reduce((a, p) => a + 0.9 * probeKeys(p) + 3 * ((between[0] + between[1]) / 2), 0) + 3 * before;
        const keys = Math.max(200, Math.min(2000, Math.round(est)));
        const modeOpts = { ...modeBase, before, between, probes, saveAfter: true, ...(k > 0 ? { afterRestore: true, hist: range(1, 2) } : {}) };
        segments.push({ seed: newSeed(), datetime: dt, keys, end: k < n - 1 ? 'save' : 'stop', nethackrc: rcText(character, play, disp), style: 'explore', mode: family, modeOpts });
    }
    const variant = `${family}-${segments[0].nethackrc.match(/menustyle:(\w+)/u)[1]}`;
    return { id, family, variant, bot: true, continueOnDeath: true, maxSegments: n + 2, twoSeg: n > 1, rcSource: 'disp23', sources: OMIT_PROBE_KINDS != null && mixed ? [family, `kinds:${mixKinds.join('+')}`] : [family], dateKind: 'random', character, botSeed, segments };
}

const out = [];
for (let i = 1; i <= COUNT; i++) out.push(JSON.stringify(game(i)));
// Every key a game types comes from its probes, answers and rc text: refuse
// any character above U+00FF (the judge's sessions give each key one byte),
// and check every regex compiles.
for (const l of out) {
    const g = JSON.parse(l);
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if ((k === 're' || k === 'pick') && typeof v === 'string') new RegExp(v, 'u'); walk(v); } };
    walk(g.segments);
    for (const ch of JSON.stringify(g.segments)) if (ch.codePointAt(0) > 0xff) throw new Error(`character above U+00FF in ${g.id}: U+${ch.codePointAt(0).toString(16)}`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
