// The rules of phase2/UNDO.md, played through phase2-adapter.mjs with the
// keys a player types. scripts/undo-exactness.mjs checks the restored state
// object by object on recorded sessions; these check each rule's behavior.
//
// Every game is the same wizard-mode Valkyrie (seed 7, a fixed date), so
// the moves and messages below are this game's: 's' searches and takes a
// turn, 'j' and 'k' and 'h' move or bump, '^R' redraws.

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { differs, fingerprint } from './undo-exactness.mjs';

const CTRL_Z = '\x1a';
const CTRL_Y = '\x19';
const ESC = '\x1b';
const SUSPEND = 'Suspend command not available.';

// Every character choice is set, so there are no selection prompts: the
// first observation is the opening story's --More--, and the space that
// start() types reaches the first command boundary, history's first point.
// Wizard mode (playmode:debug) gives a known inventory and the full options
// menu with no extra prompts.
const NETHACKRC = 'OPTIONS=name:Explorer,role:Valkyrie,race:human,'
    + 'gender:female,align:neutral\n'
    + 'OPTIONS=playmode:debug,!tutorial,!autopickup\n';

class Game {
    static async start({ rc = '', historyLimit } = {}) {
        const g = new Game();
        const config = { seed: 7, datetime: '20260115120000', tzOffset: 0, nethackrc: NETHACKRC + rc };
        if (historyLimit !== undefined) config.historyLimit = historyLimit;
        const { session } = await createSession(config);
        g.session = session;
        await g.type(' ');
        assert.equal(g.last.phase, 'command');
        return g;
    }

    // Type each character of `keys` as one key; returns the last
    // observation. `all` collects every observation.
    async type(keys) {
        for (const key of keys) {
            this.last = await this.session.step(key);
            this.all.push(this.last);
        }
        return this.last;
    }

    all = [];

    get top() { return row(this.last, 0); }

    // The whole screen's text.
    get text() { return this.last.screen.cells.map((r) => r.map((c) => c.ch).join('')).join('\n'); }

    // Turn a boolean option or pick a compound option's value in the full
    // options menu (m O): page forward to the option's row and select it;
    // `value` is the letter to pick in a compound option's submenu.
    async setOption(name, value = null) {
        await this.type('mO');
        for (let page = 0; page < 10; page++) {
            const line = this.last.screen.cells.map((r) => r.map((c) => c.ch).join(''))
                .find((text) => new RegExp(`^ ([a-zA-Z]) - ${name} `).test(text));
            if (line) {
                await this.type(`${line[1]}\n`);
                if (value) await this.type(value);
                return this.last;
            }
            await this.type('>');
        }
        throw new Error(`no ${name} row in the options menu`);
    }

    close() { return this.session.close(); }
}

function row(observation, r) {
    return observation.screen.cells[r].map((c) => c.ch).join('').trimEnd();
}

// A travel shows the point it reached exactly as that point was first
// shown, and runs no gameplay.
function assertShows(observation, point) {
    assert.equal(observation.phase, 'command');
    assert.equal(observation.turn, point.turn);
    assert.deepEqual(observation.screen, point.screen);
    assert.deepEqual(observation.rng, []);
    assert.deepEqual(observation.animationFrames, []);
}

test('A B C D E F, then #undo 5, then B C G plays as A B C G', async () => {
    // phase2/README.md's example. Six moves of different kinds: a search, a
    // step, a counted search (two keys, one move), a step, a redraw, and an
    // inventory menu dismissed with Escape (two keys, one move); G is a
    // seventh kind, a step west.
    const [A, B, C, D, E, F, G] = ['s', 'j', '2s', 'k', '\x12', `i${ESC}`, 'h'];
    const reference = await Game.start();
    await reference.type(A);
    const afterA = reference.last;
    const tail = [];
    for (const move of [B, C, G]) {
        await reference.type(move);
        tail.push(reference.last);
    }
    const referenceState = fingerprint();
    await reference.close();

    const branch = await Game.start();
    await branch.type(A + B + C + D + E + F);
    assertShows(await branch.type('#undo 5\n'), afterA);
    const replayed = [];
    for (const move of [B, C, G]) {
        await branch.type(move);
        replayed.push(branch.last);
    }
    // Same screens and PRNG calls, and the same state but for the undo
    // conduct: B discarded the waiting moves, so it counts once.
    assert.deepEqual(replayed, tail);
    assert.equal(game.u.uconduct.reserved1, 1);
    assert.equal(differs(fingerprint(0), referenceState), null);
    await branch.close();
});

test('a counted ^Z undoes that many moves, and its keys leave nothing behind', async () => {
    const g = await Game.start();
    const start = g.last;
    // Four moves; undoing three leaves the first.
    await g.type('s');
    const afterS = g.last;
    await g.type('jkh');
    const tip = g.last;
    assertShows(await g.type(`3${CTRL_Z}`), afterS);
    // Leading zeros are allowed: 03 is three.
    await g.type('#redo 3\n');
    assertShows(g.last, tip);
    assertShows(await g.type(`03${CTRL_Z}`), afterS);
    // 12 is more than the two moves behind this point: undo goes as far as it
    // can, and the count's "Count: 12" echo is gone with it.
    assertShows(await g.type(`12${CTRL_Z}`), start);
    // ...and so is the count itself: the next 's' searches once, as the
    // first 's' did, not twelve times.
    await g.type('s');
    assert.equal(g.last.turn, afterS.turn);
    assert.deepEqual(g.last.screen, afterS.screen);
    // At the first point there is nothing to undo: the screen stays.
    await g.type(CTRL_Z);
    assertShows(await g.type(CTRL_Z), start);
    await g.close();
});

// js/undo.js UndoHistory.waiting(): the digits of a counted ^Z are found
// changed while the game waits for the next key, so the ^Z writes them back
// without walking the game. Once another key reaches the game, the list is
// stale and a travel walks the whole game again.
test('a counted ^Z writes back what its digits changed without a walk of the game', async () => {
    const g = await Game.start();
    await g.type('s');
    const afterS = g.last;
    // Twelve moves to undo, steps north and south.
    await g.type('jk'.repeat(6));
    const state = fingerprint();
    const s = g.session.history.snapshots;
    const walk = s.walk;
    let walks = 0;
    s.walk = function (...args) {
        walks++;
        return walk.apply(this, args);
    };
    // Twelve shows "Count: 12": the screen and the message window change.
    await g.type('12');
    assert.match(g.top, /Count: 12/);
    const walksBeforeUndo = walks;
    assert.ok(walksBeforeUndo > 0);
    assertShows(await g.type(CTRL_Z), afterS);
    assert.equal(walks, walksBeforeUndo, 'the ^Z walked the game');
    await g.type('#redo 12\n');
    assert.equal(differs(fingerprint(), state), null);
    // A count and then '#undo': the '#' and its line reach the game, so
    // the travel cannot use the list found after the digit.
    await g.type('2');
    walks = 0;
    await g.type('#undo\n');
    assert.ok(walks > 0, 'a travel after other keys must walk the game');
    s.walk = walk;
    await g.close();
});

test('an all-zero count, or one edited with Backspace, sends ^Z to the game', async () => {
    const g = await Game.start();
    await g.type('s');
    const beforeZero = g.last;
    // 0^Z is NetHack's suspend command, and a move of its own...
    assert.equal((await g.type(`0${CTRL_Z}`)).phase, 'command');
    assert.equal(g.top, SUSPEND);
    // ...which a bare ^Z takes back.
    assertShows(await g.type(CTRL_Z), beforeZero);
    // 5, Backspace: the count is no longer raw digits.
    await g.type(`5\b${CTRL_Z}`);
    assert.equal(g.top, SUSPEND);
    await g.close();
});

test('with number_pad on, the count follows n; with number_pad:-1, ^Y undoes', async () => {
    const g = await Game.start({ rc: 'OPTIONS=number_pad:1\n' });
    await g.type('s');
    const afterOne = g.last;
    await g.type('ss');
    const afterThree = g.last;
    assertShows(await g.type(`n2${CTRL_Z}`), afterOne);
    await g.type('#redo 2\n');
    // A bare n^Z undoes one move; n0^Z is the suspend command.
    await g.type(`n${CTRL_Z}`);
    assert.equal(g.last.turn, afterThree.turn - 1);
    await g.type(`n0${CTRL_Z}`);
    assert.equal(g.top, SUSPEND);
    // A digit is a movement command here (2 is south), so 2 then ^Z is a
    // move followed by a bare undo of it.
    const beforeStep = await g.type(CTRL_Z);
    await g.type('2');
    assertShows(await g.type(CTRL_Z), beforeStep);
    await g.close();

    const swapped = await Game.start({ rc: 'OPTIONS=number_pad:-1\n' });
    await swapped.type('s');
    const first = swapped.last;
    await swapped.type('ss');
    assert.equal((await swapped.type(CTRL_Y)).turn, first.turn + 1);
    // Digits are counts again with the number pad off: 1^Y.
    assertShows(await swapped.type(`1${CTRL_Y}`), first);
    await swapped.close();
});

test('^Z in a prompt or after a prefix is that reader\'s key', async () => {
    const g = await Game.start();
    await g.type('s');
    const beforeF = g.last;
    await g.type(`F${CTRL_Z}`);
    assert.equal(g.top, "The 'F' prefix should be followed by a movement command.");
    // F ^Z was one move.
    assertShows(await g.type(CTRL_Z), beforeF);
    await g.close();
});

test('#undo and #redo are never autocompleted, and malformed counts are unknown commands', async () => {
    const g = await Game.start();
    // #u still completes to #untrap...
    await g.type('#u');
    assert.equal(g.top, '# untrap');
    // (the first Escape erases the line, the second cancels the prompt)
    await g.type(ESC + ESC);
    // ...and #r stays ambiguous between #ride and #rub.
    await g.type('#r\n');
    assert.equal(g.top, '#r: unknown extended command.');
    const beforeUnknown = g.last;
    for (const line of ['undo 0', 'undo x', 'redo 0']) {
        await g.type(`#${line}\n`);
        assert.equal(g.top, `#${line}: unknown extended command.`);
        // That line was a move: a bare ^Z takes it back.
        assertShows(await g.type(CTRL_Z), beforeUnknown);
    }
    // Repeated spaces collapse to the one the count needs.
    await g.type('s');
    await g.type('#undo   1\n');
    assertShows(g.last, beforeUnknown);
    // The name folds case, as the bare rows' lookup does.
    await g.type('s');
    assertShows(await g.type('#UNDO 1\n'), beforeUnknown);
    // A count typed before '#' is ignored: 3#undo undoes one move.
    await g.type('ss');
    const afterOneSearch = g.all.at(-2);
    assertShows(await g.type('3#undo\n'), afterOneSearch);
    await g.close();
});

test('AUTOCOMPLETE in the rc file does not make #undo or #redo autocomplete', async () => {
    // UNDO.md: the two "are never autocompleted", and OPTIONS=extmenu
    // omits both. The rc line asks for both anyway; #und must then stay as
    // typed and be an unknown command, and the extmenu root must still
    // leave them out.
    let g = await Game.start({ rc: 'AUTOCOMPLETE=undo,redo\n' });
    await g.type('s');
    await g.type('#und');
    assert.equal(g.top, '# und');
    await g.type('\n');
    assert.equal(g.top, '#und: unknown extended command.');
    await g.type('#red\n');
    assert.equal(g.top, '#red: unknown extended command.');
    await g.close();
    g = await Game.start({ rc: 'OPTIONS=extmenu\nAUTOCOMPLETE=undo,redo\n' });
    await g.type('#');
    assert.doesNotMatch(g.text, /\b(undo|redo)\b/);
    await g.type(ESC);
    await g.close();
});

test('with extmenu, the # menu leaves out undo and redo, and cancelling it is not a move', async () => {
    const g = await Game.start({ rc: 'OPTIONS=extmenu\n' });
    await g.type('sj');
    const afterS = await g.type(CTRL_Z);
    // The root menu lists the autocompleted commands by first letter: r
    // offers only #ride and #rub, and u only #untrap.
    await g.type('#');
    assert.equal(g.last.phase, 'prompt');
    assert.match(g.text, / r - ride or rub *\n/);
    assert.match(g.text, / u - untrap \[untrap something\] *\n/);
    assert.doesNotMatch(g.text, /\b(undo|redo)\b/);
    // Escape at the root cancels: with a move to redo, the screen before '#'.
    assertShows(await g.type(ESC), afterS);
    assert.equal(game.u.uconduct.reserved1, 0);
    await g.close();
});

test('#redo replays undone moves until a new move discards them', async () => {
    const g = await Game.start();
    await g.type('s');
    await g.type('j');
    const afterJ = g.last;
    await g.type(CTRL_Z);
    assertShows(await g.type('#redo\n'), afterJ);
    // Nothing left to redo: the screen is the one before '#'.
    assertShows(await g.type('#redo\n'), afterJ);
    await g.type(CTRL_Z);
    const s = g.session.history.snapshots;
    // The move undone here is the one point ahead of the current one.
    const tip = s.lastId;
    assert.equal(s.current, tip - 1);
    await g.type('k');
    const afterK = g.last;
    // The new move dropped that point before its capture (js/undo.js
    // Snapshots.capture() extends only the tip), so its own point takes
    // the same id, and history is still on.
    assert.equal(g.session.history.error, null);
    assert.equal(s.lastId, tip);
    assert.equal(s.current, tip);
    assertShows(await g.type('#redo 9\n'), afterK);
    await g.close();
});

test('cancelling the # prompt with no move to redo keeps the screen and joins the previous move', async () => {
    const g = await Game.start();
    // A cancel at the first point makes the screen after it the start.
    await g.type(`#${ESC}`);
    const startAfterCancel = g.last;
    await g.type('s');
    assertShows(await g.type(CTRL_Z), startAfterCancel);
    await g.type('s');
    const afterS = g.last;
    // A move that leaves a message on the top line, so that the cancel,
    // which clears it, changes the screen.
    await g.type(`F${CTRL_Z}`);
    assert.notEqual(g.top, '');
    // Text typed, then Escape: the first Escape only erases the text...
    assert.equal((await g.type(`#x${ESC}`)).phase, 'prompt');
    // ...the second cancels, and Enter on an empty line cancels too.
    await g.type(ESC);
    await g.type('#\n');
    const afterCancel = g.last;
    assert.equal(afterCancel.phase, 'command');
    assert.equal(g.top, '');
    // The cancels are part of the F ^Z move: undo goes to before it, and
    // redo ends on the screen the cancels left.
    assertShows(await g.type(CTRL_Z), afterS);
    assertShows(await g.type('#redo\n'), afterCancel);
    await g.close();
});

test('cancelling the # prompt with moves to redo returns to the screen before # and keeps them', async () => {
    const g = await Game.start();
    await g.type('sj');
    const afterJ = g.last;
    const afterS = await g.type(CTRL_Z);
    assertShows(await g.type(`#${ESC}`), afterS);
    assertShows(await g.type('#\n'), afterS);
    // #? shows the command list; Escape there re-prompts, and Escape on the
    // re-prompt cancels.
    await g.type('#?\n');
    await g.type(ESC);
    assertShows(await g.type(ESC), afterS);
    // None of these was a move, so the undone move is still waiting, and the
    // undo conduct is untouched.
    assertShows(await g.type('#redo\n'), afterJ);
    assert.equal(game.u.uconduct.reserved1, 0);
    await g.close();
});

test('with !undo, ^Z suspends and bare #undo and #redo change nothing', async () => {
    const g = await Game.start({ rc: 'OPTIONS=!undo\n' });
    await g.type('s');
    await g.type(CTRL_Z);
    assert.equal(g.top, SUSPEND);
    // The suspend message is not repeated when ^Z is typed again at once.
    await g.type(CTRL_Z);
    const beforeHash = g.last;
    assert.equal(g.top, '');
    for (const line of ['undo', 'redo']) assertShows(await g.type(`#${line}\n`), beforeHash);
    // Counts are recognized only while undo is on.
    await g.type('#undo 2\n');
    assert.equal(g.top, '#undo 2: unknown extended command.');
    await g.close();
});

test('changing the undo option is a move, and history covers the moves made while it was off', async () => {
    const g = await Game.start();
    await g.type('s');
    await g.setOption('undo');
    assert.equal(g.top, "'undo' option toggled off.");
    await g.type('j');
    const madeWhileOff = g.last;
    await g.type(CTRL_Z);
    assert.equal(g.top, SUSPEND);
    const suspended = g.last;
    await g.setOption('undo');
    assert.equal(g.top, "'undo' option toggled on.");
    // The first ^Z takes back turning it on, which leaves undo off...
    assertShows(await g.type(CTRL_Z), suspended);
    assert.equal(game.iflags.undo, false);
    // ...so turn it on again, a new move; 2^Z then takes back that and the
    // suspend, and reaches the move made while undo was off.
    await g.setOption('undo');
    assertShows(await g.type(`2${CTRL_Z}`), madeWhileOff);
    await g.close();
});

test('a restore across a number_pad change reads the next key with the restored setting', async () => {
    // Reference: number_pad off throughout, so "2s" is a count of two
    // searches.
    const reference = await Game.start();
    await reference.type('s');
    await reference.type('2s');
    const counted = reference.last;
    await reference.close();

    const g = await Game.start();
    await g.type('s');
    // number_pad's submenu: b is "1 (on)".
    await g.setOption('number_pad', 'b');
    assert.equal(game.iflags.num_pad, true);
    await g.type('s');
    // Undo the search and the option change; with number_pad on, the count
    // follows n.
    await g.type(`n2${CTRL_Z}`);
    assert.equal(game.iflags.num_pad, false);
    await g.type('2s');
    assert.equal(g.last.turn, counted.turn);
    assert.deepEqual(g.last.screen, counted.screen);
    assert.deepEqual(g.last.rng, counted.rng);
    await g.close();
});

test('the undo conduct counts moves that discard undone moves, and follows undo and redo', async () => {
    const g = await Game.start();
    await g.type('sj');
    await g.type(CTRL_Z);
    assert.equal(game.u.uconduct.reserved1, 0);
    // k discards the undone j: the conduct counts it before k is played.
    await g.type('k');
    assert.equal(game.u.uconduct.reserved1, 1);
    await g.type('#conduct\n');
    assert.match(g.text, / You have used undo once\./);
    await g.type(ESC);
    // Undoing k takes the count back down; redo replays k with its mark.
    await g.type(`2${CTRL_Z}`);
    assert.equal(game.u.uconduct.reserved1, 0);
    await g.type('#redo 2\n');
    assert.equal(game.u.uconduct.reserved1, 1);
    // Resuming after another undo counts again.
    await g.type(CTRL_Z);
    await g.type('h');
    assert.equal(game.u.uconduct.reserved1, 2);
    await g.type('#conduct\n');
    assert.match(g.text, / You have used undo twice\./);
    await g.type(ESC);
    // The end-of-game disclosure says it in the past tense. #quit, y to
    // confirm, n to "Dump core?" (wizard mode), n to possessions and
    // attributes, y to conduct.
    await g.type('#quit\nynnny');
    assert.match(g.text, / You used undo twice\./);
    await g.close();
});

test('historyLimit keeps exactly that many moves behind the current point', async () => {
    for (const [limit, moves] of [
        // The smallest window: one move is kept.
        [1, 3],
        // The largest: 250 moves, played with a few to spare.
        [250, 253],
        // The default when config.historyLimit is omitted.
        [undefined, 103],
    ]) {
        const g = await Game.start({ historyLimit: limit });
        const points = [g.last];
        for (let i = 0; i < moves; i++) points.push(await g.type('s'));
        const kept = limit ?? 100;
        assertShows(await g.type(`999${CTRL_Z}`), points[moves - kept]);
        await g.close();
    }
});

// js/undo.js Snapshots passes over a tree of plain objects and arrays whose
// root's copy still matches it. These drive Snapshots directly on trees hung
// under `game.undoTest`, in the cases where a copy could be stale: a tree
// detached while one of its objects changes and changes back, a record
// popped by recapture() with the object unchanged since, an object that
// gains others, keys typed after a travel or after a capture that found a
// copy changed, and a copy taking an object from another. A copy is taken once its root has stayed unchanged for a capture,
// so each case captures once more after building its trees. Each restore
// must give every object its slots at that point.
async function leafCacheGame() {
    const g = await Game.start();
    const s = g.session.history.snapshots;
    // Change the game, capture the next point and return its id.
    const point = (change) => {
        change();
        s.capture();
        return s.current;
    };
    // Capture a point with no change, which takes the copies.
    const settle = () => s.capture();
    return { g, s, point, settle };
}

test('an object that changes and changes back while its copy\'s root is detached is restored at every point', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 1 };
    const row = [leaf, { v: 0 }];
    // A Map is never part of a tree, so the row is the root of its own.
    const holder = new Map([['row', row]]);
    const p1 = point(() => { game.undoTest = { m: holder, q: null }; });
    settle();
    // The Map and the row detached and the leaf reached through Q instead,
    // where it changes; Q is frozen, so it is no tree. Then the Map
    // reattached with the leaf back at the value the row's copy holds, which
    // is not the leaf's latest record.
    const p2 = point(() => {
        game.undoTest.m = null;
        game.undoTest.q = Object.freeze({ l: leaf });
        leaf.v = 2;
    });
    const p3 = point(() => {
        game.undoTest.q = null;
        game.undoTest.m = holder;
        leaf.v = 1;
    });
    const p4 = point(() => { leaf.v = 3; });
    s.restore(p2);
    assert.equal(leaf.v, 2);
    assert.equal(game.undoTest.m, null);
    s.restore(p3);
    assert.equal(leaf.v, 1);
    assert.equal(game.undoTest.m, holder);
    s.restore(p1);
    assert.equal(leaf.v, 1);
    assert.equal(game.undoTest.q, null);
    s.restore(p4);
    assert.equal(leaf.v, 3);
    s.restore(p3);
    assert.equal(leaf.v, 1);
    await g.close();
});

test('recapture() after a copied object changed records the object again', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 1 };
    const p1 = point(() => { game.undoTest = [[leaf, { v: 0 }]]; });
    settle();
    const p2 = point(() => { leaf.v = 2; });
    // Replacing p2 pops the leaf's record of v = 2 while the leaf still
    // holds 2, as the copy taken at p2 does.
    s.recapture();
    assert.equal(s.current, p2);
    s.restore(p1);
    assert.equal(leaf.v, 1);
    s.restore(p2);
    assert.equal(leaf.v, 2);
    await g.close();
});

test('a copied object that gains objects is walked into, and all are restored', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 1 };
    const p1 = point(() => { game.undoTest = [leaf]; });
    settle();
    const inner = { x: 1 };
    // `big` is a tree larger than COPY_LIMIT, which no copy holds whole.
    const big = Array.from({ length: 1000 }, (_, i) => ({ i }));
    const p2 = point(() => { leaf.v = inner; leaf.big = big; });
    settle();
    const p3 = point(() => { inner.x = 2; big[150].i = -1; });
    settle();
    const p4 = point(() => { inner.x = 3; leaf.w = 0; delete leaf.big; });
    s.restore(p2);
    assert.equal(leaf.v, inner);
    assert.equal(inner.x, 1);
    assert.equal(big[150].i, 150);
    s.restore(p1);
    assert.deepEqual(Object.keys(leaf), ['v']);
    assert.equal(leaf.v, 1);
    s.restore(p3);
    assert.equal(inner.x, 2);
    assert.equal(leaf.big, big);
    assert.equal(big[150].i, -1);
    s.restore(p4);
    assert.deepEqual({ ...leaf }, { v: inner, w: 0 });
    assert.equal(inner.x, 3);
    await g.close();
});

test('after a travel, an object the keys change back to its newer value is reverted', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 1 };
    const array = [1, 2];
    const p1 = point(() => { game.undoTest = [[leaf, array]]; });
    settle();
    point(() => { leaf.v = 2; array.push(3); });
    s.restore(p1);
    // The keys typed after the travel put back what the newer point held,
    // which is what the copy holds from the last capture.
    leaf.v = 2;
    array.push(3);
    s.revert();
    assert.equal(leaf.v, 1);
    assert.deepEqual(array, [1, 2]);
    await g.close();
});

test('a copy that a capture found changed is not trusted by the revert after it', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 1 };
    point(() => { game.undoTest = new Map([['leaf', leaf]]); });
    settle();
    // The capture finds the leaf's copy changed and records v = 2, which
    // leaves the copy of v = 1 behind, good for the capture before.
    point(() => { leaf.v = 2; });
    leaf.v = 1;
    s.revert();
    assert.equal(leaf.v, 2);
    await g.close();
});

test('a copy that takes an object from another drops the other', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const leaf = { v: 0 };
    const first = [leaf];
    const second = [];
    // A Map is never part of a tree, so each array is a tree's root. A walk
    // visits `second` before it reaches `first`, one Map further down.
    point(() => { game.undoTest = new Map([['a', new Map([['first', first]])], ['b', second]]); });
    settle();
    const p1 = point(() => { leaf.v = 1; });
    point(() => {
        leaf.v = 2;
        second.push(leaf);
    });
    // Here `second` takes the leaf from `first`, whose copy holds
    // leaf.v = 2.
    settle();
    // Back at p1 `second` is empty, and only `first` reaches the leaf.
    s.restore(p1);
    assert.equal(leaf.v, 1);
    leaf.v = 2;
    s.revert();
    assert.equal(leaf.v, 1);
    assert.equal(second.length, 0);
    await g.close();
});

// js/undo.js scanCopy() and patchCopies(): a copy whose members change is
// patched in place when each changed record keeps its keys and the objects
// it holds, and dropped otherwise; either way every point restores.
test('a copy whose members change is patched in place, or dropped when its shape changes', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const shared = Object.freeze({ glyph: 1 });
    const other = Object.freeze({ glyph: 2 });
    const a = { v: 1, p: shared };
    const b = { v: 0 };
    const row = [a, b, 5];
    // A Map is never part of a tree, so the row is a tree's root.
    const p1 = point(() => { game.undoTest = new Map([['row', row]]); });
    settle();
    const rowCopy = () => s.holderOf(row).copyAt === s.serial;
    assert.ok(rowCopy());
    // A member's value, then a frozen leaf swapped for another, then the
    // root's own number: each patch keeps the copy.
    const p2 = point(() => { a.v = 2; });
    assert.ok(rowCopy());
    const p3 = point(() => { a.p = other; });
    assert.ok(rowCopy());
    const p4 = point(() => { row[2] = 6; b.v = 1; });
    assert.ok(rowCopy());
    // A new key, then a new object in a slot: the copy is dropped.
    const p5 = point(() => { b.w = 0; });
    assert.ok(!rowCopy());
    settle();
    assert.ok(rowCopy());
    const c = { v: 9 };
    const p6 = point(() => { row[1] = c; a.v = 3; });
    assert.ok(!rowCopy());
    // Per point: a.v, a.p, b.v, whether b has w, row[2], row[1].
    const expect = [
        [p1, 1, shared, 0, false, 5, b],
        [p2, 2, shared, 0, false, 5, b],
        [p3, 2, other, 0, false, 5, b],
        [p4, 2, other, 1, false, 6, b],
        [p5, 2, other, 1, true, 6, b],
        [p6, 3, other, 1, true, 6, c],
    ];
    // Back and forth in both directions, by single and multiple points.
    for (const order of [[5, 0, 3, 1, 4, 2, 5], [2, 4, 0, 5]]) {
        for (const i of order) {
            const [id, av, ap, bv, bw, r2, r1] = expect[i];
            s.restore(id);
            assert.deepEqual([a.v, a.p, b.v, 'w' in b, row[2], row[1]], [av, ap, bv, bw, r2, r1]);
        }
    }
    await g.close();
});

// js/undo.js makeRecord() and kidsOf(): a new record borrows the previous
// record's key list and children when they still fit. A value change keeps
// them; a key added, or an object slot pointed elsewhere (or at a number),
// must not, or a walk would follow the old children and miss the new.
test('a record borrows its predecessor\'s keys and children only when they still fit', async () => {
    const { g, s, point } = await leafCacheGame();
    const a = { x: 1 };
    const b = { x: 2 };
    const holder = { n: 0, child: a };
    const p1 = point(() => { game.undoTest = new Map([['h', holder]]); });
    const p2 = point(() => { holder.n = 1; });
    const h = s.holderOf(holder);
    assert.equal(h.recs.at(-1).kids, h.recs.at(-2).kids);
    assert.equal(h.recs.at(-1).keys, h.recs.at(-2).keys);
    const p3 = point(() => { holder.child = b; });
    assert.deepEqual(h.recs.at(-1).kids.map((k) => k.obj), [b]);
    // b changes while only the new record reaches it.
    const p4 = point(() => { b.x = 3; });
    const p5 = point(() => { holder.child = 7; holder.extra = a; });
    assert.notEqual(h.recs.at(-1).keys, h.recs.at(-2).keys);
    assert.deepEqual(h.recs.at(-1).kids.map((k) => k.obj), [a]);
    const p6 = point(() => { a.x = 5; });
    // b is checked only where the game reaches it (p3, p4): an object a
    // point does not reach is left as it is.
    for (const [id, n, child, ax, bx] of [[p1, 0, a, 1, null], [p6, 1, 7, 5, null], [p2, 1, a, 1, null],
        [p4, 1, b, 1, 3], [p3, 1, b, 1, 2], [p5, 1, 7, 1, null]]) {
        s.restore(id);
        assert.deepEqual([holder.n, holder.child, a.x, 'extra' in holder], [n, child, ax, id >= p5], `point ${id}`);
        if (bx !== null) assert.equal(b.x, bx, `point ${id}`);
    }
    await g.close();
});

test('a copied object that changes and is let go in the same move is written back', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const a = { v: 1 };
    const row = [a, { v: 0 }];
    const p1 = point(() => { game.undoTest = new Map([['row', row]]); });
    settle();
    // The root changes (it lets go of `a`) and `a` changes with it.
    point(() => { a.v = 2; row.length = 1; row[0] = { v: 7 }; });
    s.restore(p1);
    assert.equal(row[0], a);
    assert.equal(a.v, 1);
    await g.close();
});

// js/undo.js differ(): the port's arithmetic can turn a 0 into -0 (the
// spellbook delay -oc_delay * n, a sign of 0), which `!==` takes for no
// change. A restore must put back the zero the point held, in a walked
// object, an array, a Map, and a member of a copied tree alike.
test('a zero that becomes -0, or -0 that becomes 0, is recorded and restored', async () => {
    const { g, s, point, settle } = await leafCacheGame();
    const obj = { v: 0 };
    const arr = [0];
    const map = new Map([['v', 0]]);
    // `cell` sits in a tree whose root, `row`, keeps a copy once settled.
    const cell = { v: 0 };
    const row = [cell];
    const p1 = point(() => { game.undoTest = { obj, arr, map, row: new Map([['row', row]]) }; });
    settle();
    assert.equal(s.holderOf(row).copyAt, s.serial);
    const p2 = point(() => { obj.v = -0; arr[0] = -0; map.set('v', -0); cell.v = -0; });
    const p3 = point(() => { obj.v = 0; arr[0] = 0; map.set('v', 0); cell.v = 0; });
    const zeros = () => [obj.v, arr[0], map.get('v'), cell.v];
    for (const [id, z] of [[p1, 0], [p2, -0], [p3, 0], [p2, -0], [p1, 0]]) {
        s.restore(id);
        for (const v of zeros()) assert.ok(Object.is(v, z), `point ${id}: ${zeros().map((x) => (Object.is(x, -0) ? '-0' : x))}`);
    }
    await g.close();
});

// UNDO.md: undo rolls back all gameplay, storage included (js/undo.js
// UndoHistory.journal()). The bones recipe's first game dies on D:3 and
// leaves the bones file bonD0.3; its second game, in the same storage,
// searches once, then level-teleports to D:3 and loads and unlinks them.
test('undoing a bones arrival puts the bones file back, and redo takes it again', async () => {
    const recipe = JSON.parse(await readFile(new URL(
        '../recipes/bones.c/bones-lit-lamp-keeps-light-source.session.json', import.meta.url), 'utf8'));
    const values = new Map();
    const storage = {
        getItem: (k) => values.get(k) ?? null,
        setItem: (k, v) => values.set(k, String(v)),
        removeItem: (k) => values.delete(k),
        key: (i) => [...values.keys()][i] ?? null,
        get length() { return values.size; },
    };
    const config = ({ seed, datetime, tzOffset, nethackrc, configfile_path }) =>
        ({ seed, datetime, tzOffset, nethackrc, configfile_path });
    const play = async (session, keys) => {
        let o;
        for (const key of keys) o = await session.step(key);
        return o;
    };
    const BONES = 'vfs:bonD0.3';
    let { session } = await createSession(config(recipe.segments[0]), { storage });
    await play(session, recipe.segments[0].moves);
    await session.close();
    const bones = values.get(BONES);
    assert.ok(bones);
    ({ session } = await createSession(config(recipe.segments[1]), { storage }));
    // ' ' reaches the first command boundary; 's' is the move to go back to.
    const afterSearch = await play(session, ' s');
    // ^V 3: "Get bones?" y, "Unlink bones?" y, then the arrival's --More--.
    const arrival = '\x163\nyy';
    let o = await play(session, `${arrival}${ESC}`);
    assert.equal(o.phase, 'command');
    assert.equal(values.has(BONES), false);
    assertShows(await play(session, `#undo 1\n`), afterSearch);
    assert.equal(values.get(BONES), bones);
    o = await play(session, `#redo 1\n`);
    assert.equal(values.has(BONES), false);
    assertShows(await play(session, `#undo 1\n`), afterSearch);
    // Played again, the arrival finds the bones as the first time.
    o = await play(session, '\x163\n');
    assert.equal(o.screen.cells[0].map((c) => c.ch).join('').trimEnd(), 'Get bones? [yn] (n)');
    await session.close();
});

test('a finished game reads no more keys, undo included', async () => {
    const g = await Game.start();
    await g.type('s');
    // #quit, y, then Escape to "Dump core?", every disclosure and the
    // farewell, until the game ends (at most 20 keys).
    await g.type('#quit\ny');
    for (let i = 0; i < 20 && g.last.phase !== 'terminal'; i++) await g.type(ESC);
    assert.equal(g.last.phase, 'terminal');
    const end = g.last;
    const after = await g.type(CTRL_Z);
    assert.deepEqual(after, { ...end, rng: [], animationFrames: [] });
    await g.close();
});

// phase2/example/session.json's third game: Quendor, a Mirror Box lever
// pulled with `y` (which animates), then ^Z and #redo. Its module is passed as
// the judge passes it, module.json and the .mjs files verbatim.
async function quendorExample() {
    const example = JSON.parse(await readFile(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const { config, keys } = example.segments[2];
    const files = {};
    const root = new URL('../phase2/extensions/quendor/', import.meta.url);
    const walk = async (url, prefix) => {
        for (const entry of (await readdir(url, { withFileTypes: true }))) {
            const rel = prefix + entry.name;
            if (entry.isDirectory()) await walk(new URL(`${entry.name}/`, url), `${rel}/`);
            else if (entry.name.endsWith('.mjs') || rel === 'module.json')
                files[rel] = await readFile(new URL(entry.name, url), 'utf8');
        }
    };
    await walk(root, '');
    return { example, keys, config: { ...config, jsModules: [{ id: 'quendor', entry: 'index.mjs', files }] } };
}

test("the kit's Quendor example undoes the Mirror Box move and redoes it as the reference shows", async () => {
    const { example, keys, config } = await quendorExample();
    const { session, observation } = await createSession(config);
    const obs = [observation];
    for (const key of keys) obs.push(await session.step(key));
    await session.close();
    const undoAt = keys.indexOf(CTRL_Z) + 1;
    // The move before ^Z is `l`, which steps onto the lever and asks "Pull
    // it?", and `y`. ^Z shows the boundary before that move, and the #redo
    // line's Enter, the last key, shows the one after it.
    let before = undoAt - 2;
    while (obs[before].phase !== 'command') before--;
    assert.equal(keys[before], 'l');
    assertShows(obs[undoAt], obs[before]);
    assertShows(obs.at(-1), obs[undoAt - 1]);
    // Both are the reference's screens, in order, after the lever's.
    const ref = example.reference.screens.map((screen) => JSON.stringify(screen.cells));
    const leverScreen = ref.indexOf(JSON.stringify(obs[undoAt - 1].screen.cells));
    assert.ok(leverScreen >= 0);
    const undoScreen = ref.indexOf(JSON.stringify(obs[undoAt].screen.cells), leverScreen + 1);
    assert.ok(undoScreen > leverScreen);
    assert.ok(ref.indexOf(JSON.stringify(obs.at(-1).screen.cells), undoScreen + 1) > undoScreen);
});

test('in the Quendor example, pulling the lever, undoing and pulling it again plays as pulling it once', async () => {
    // The spec's equivalence on an extension's move: the lever's `l y` moves
    // the Mirror Box (module state, map descriptions and reflection
    // overlays) with an animation. Undoing it and playing `l y` again must
    // show the same frames, screens and PRNG calls and leave the same state,
    // the undo conduct aside.
    const { keys, config } = await quendorExample();
    const prefix = keys.slice(0, keys.indexOf(CTRL_Z) - 2);
    const play = async (moves) => {
        const { session } = await createSession(config);
        for (const key of prefix) await session.step(key);
        const obs = [];
        for (const key of moves) obs.push(await session.step(key));
        return { session, obs };
    };
    const once = await play(['l', 'y']);
    const onceState = fingerprint();
    await once.session.close();
    const again = await play(['l', 'y', CTRL_Z, 'l', 'y']);
    assert.deepEqual(again.obs.slice(3), once.obs);
    assert.ok(once.obs[1].animationFrames.length > 0);
    assert.equal(differs(fingerprint(0), onceState), null);
    await again.session.close();
});
