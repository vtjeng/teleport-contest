import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'acorn';

import { MSGTYP_NOSHOW, PLNMSG_UNKNOWN } from '../js/const.js';
import { GameDisplay } from '../js/game_display.js';
import { regex_compile, regex_init } from '../js/posixregex.js';
import { ttyPline } from '../js/tty_message.js';
import { windowsUp } from './test-fixtures/windows-up.mjs';

// pline.c vpline() sends a line to raw_print() when iflags.window_inited is
// false. js/tty_message.js vplineRawPrint() is that branch; every vpline()
// entry must call it.
const VPLINE_ENTRIES = [
    ['js/tty_message.js', 'ttyPlineCore'],
    ['js/getline.js', 'hooked_tty_getlin'],
    ['js/topl.js', 'tty_yn_function'],
];

function source(file) {
    return readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
}

function upstream(file) {
    return source(`nethack-c/upstream/${file}`);
}

function functions(file) {
    const ast = parse(source(file), {
        ecmaVersion: 'latest', sourceType: 'module',
    });
    const found = new Map();
    for (const node of ast.body) {
        const fn = node.type === 'ExportNamedDeclaration'
            ? node.declaration : node;
        if (fn?.type === 'FunctionDeclaration') found.set(fn.id.name, fn);
    }
    return found;
}

function calledNames(node, names = []) {
    if (Array.isArray(node)) {
        for (const child of node) calledNames(child, names);
    } else if (node && typeof node.type === 'string') {
        if (node.type === 'CallExpression'
            && node.callee.type === 'Identifier')
            names.push(node.callee.name);
        for (const value of Object.values(node))
            if (value && typeof value === 'object') calledNames(value, names);
    }
    return names;
}

// A MSGTYPE=hide rule for `pattern`, the list options.c msgtype_add()
// builds.
function hideRule(pattern) {
    const regex = regex_init();
    assert.ok(regex_compile(pattern, regex));
    return { msgtype: MSGTYP_NOSHOW, regex, pattern, next: null };
}

function screenText(display) {
    return display.grid.map((row) => row.map(({ ch }) => ch).join(''));
}

// A state with a terminal and no hero on the map, so vpline() takes no map
// flush. `iflags` is the caller's.
function messageState(iflags) {
    return {
        nhDisplay: new GameDisplay(null),
        iflags: { cbreak: true, ...iflags },
        u: {},
        program_state: {},
        gp: { pline_flags: 0 },
        _ttyPreviousMessage: 'an earlier message',
    };
}

// pline.c:280-281: vpline() clears iflags.last_msg after every message it
// shows (the raw_print() arm, at 242, is vplineRawPrint()'s). Each entry
// must do the same on its own path; the C oracle (tools/cstate/) found
// hooked_tty_getlin() leaving an earlier "You see here" kind in place after
// an extended-command prompt, which the Livesnap export writes
// (lastMessageKind).
test('every vpline() entry clears iflags.last_msg', () => {
    assert.match(upstream('src/pline.c'),
        /putmesg\(line\);\s*execplinehandler\(line\);\s*\/\* this gets cleared after every pline message \*\/\s*iflags\.last_msg = PLNMSG_UNKNOWN;/u);
    for (const [file, name] of VPLINE_ENTRIES) {
        const fn = functions(file).get(name);
        const text = source(file).slice(fn.start, fn.end);
        assert.match(text, /iflags\.last_msg = PLNMSG_UNKNOWN;/u, `${file} ${name}`);
    }
});

test('the C sources still take the raw_print() arm as ported', () => {
    // pline.c:236-243: the arm resets last_msg and skips to pline_done. Its
    // in_pline half is not ported (js/tty_message.js vplineRawPrint()).
    assert.match(
        upstream('src/pline.c'),
        /if \(in_pline\+\+ \|\| !iflags\.window_inited\) \{\s*\/\*[^*]*\*\/\s*raw_print\(line\);\s*iflags\.last_msg = PLNMSG_UNKNOWN;\s*goto pline_done;\s*\}/u,
    );
    // wintty.c tty_destroy_nhwindow() clears the flag for the message
    // window, which end.c really_done() destroys after its last
    // display_nhwindow(WIN_MESSAGE, TRUE) (js/end.js).
    assert.match(
        upstream('win/tty/wintty.c'),
        /if \(cw->type == NHW_MESSAGE\)\s*iflags\.window_inited = 0;/u,
    );
    assert.match(
        upstream('src/end.c'),
        /display_nhwindow\(WIN_MESSAGE, TRUE\);\s*destroy_nhwindow\(WIN_MAP\),\s*WIN_MAP = WIN_ERR;\s*if \(WIN_STATUS != WIN_ERR\)\s*destroy_nhwindow\(WIN_STATUS\),\s*WIN_STATUS = WIN_ERR;\s*destroy_nhwindow\(WIN_MESSAGE\),\s*WIN_MESSAGE = WIN_ERR;/u,
    );
});

for (const [file, name] of VPLINE_ENTRIES) {
    test(`${name}() takes vpline()'s raw_print() arm through vplineRawPrint()`,
        () => {
            const fn = functions(file).get(name);
            assert.ok(fn, `${file} has no function ${name}`);
            assert.ok(calledNames(fn).includes('vplineRawPrint'));
        });
}

test('with window_inited false a pline() is raw_print()ed', async () => {
    const state = messageState({ window_inited: false, last_msg: 7 });
    // A MSGTYPE=hide entry for the same text: the raw arm precedes the
    // MSGTYPE lookup (pline.c:249), so the line is printed anyway.
    state.gp.plinemsg_types = hideRule('Goodbye.*');
    const display = state.nhDisplay;
    // A queued key shows that nothing waits for --More--.
    display.pushKey(' '.charCodeAt(0));

    assert.equal(await ttyPline('Goodbye, cruel world.', state), true);

    // tty_raw_print() enters patch 006's raw mode at the top left and puts()
    // the line, so the next raw line starts on row 1.
    assert.equal(screenText(display)[0].trimEnd(), 'Goodbye, cruel world.');
    assert.equal(display.nomuxRaw.active, true);
    assert.deepEqual([display.nomuxRaw.col, display.nomuxRaw.row], [0, 1]);
    // The line never reached the message window or gp.prevmsg.
    assert.equal(state._pending_message, undefined);
    assert.equal(state._ttyPreviousMessage, 'an earlier message');
    assert.equal(state.iflags.last_msg, PLNMSG_UNKNOWN);
    assert.equal(display.inputQueueLength, 1);
});

test('with window_inited never set a pline() is raw_print()ed', async () => {
    // C's iflags starts zeroed, so an absent flag is FALSE, not "windows up".
    const state = messageState({});
    assert.equal(await ttyPline('Too early.', state), true);
    assert.equal(screenText(state.nhDisplay)[0].trimEnd(), 'Too early.');
    assert.equal(state._pending_message, undefined);
});

test('overlapping plines both reach the message window', async () => {
    // A level program that #wizloadlua runs drops the Promise each
    // des.monster() returns, so two appearance messages that C prints one
    // after the other are in ttyPlineCore() at once. Neither is nested, so
    // neither may take the raw_print() arm, and the second waits at the
    // first's --More--.
    const state = windowsUp(messageState({}));
    const display = state.nhDisplay;
    const first = ttyPline('A yellow mold suddenly appears next to you!',
        state);
    const second = ttyPline('A wolf suddenly appears close by!', state);
    // The space dismisses the first message's --More--.
    display.pushKey(' '.charCodeAt(0));
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(display.nomuxRaw.active, false);
    assert.equal(state._pending_message, 'A wolf suddenly appears close by!');
    assert.equal(display.inputQueueLength, 0);
});

test('with window_inited true a pline() reaches the message window', async () => {
    const state = windowsUp(messageState({}));
    // The same MSGTYPE=hide rule as above does suppress its line here.
    state.gp.plinemsg_types = hideRule('Goodbye.*');
    assert.equal(await ttyPline('Goodbye, cruel world.', state), false);
    assert.equal(state.nhDisplay.nomuxRaw.active, false);
    assert.equal(await ttyPline('Hello.', state), true);
    assert.equal(state._pending_message, 'Hello.');
    assert.equal(state._ttyPreviousMessage, 'Hello.');
    assert.equal(state.nhDisplay.nomuxRaw.active, false);
});
