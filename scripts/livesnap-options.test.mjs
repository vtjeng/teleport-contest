// Livesnap import of a game whose options were changed in play, through the
// options menu (`m O`, the full menu): the import must give back the
// exporting game's screen and play on as the original game does, and a
// second export must equal the first (FIELDS.md section 0, "How reloads are
// scored"). An import reads the record's own rc file first, so only a change
// made in play can be lost; each test changes one option the record carries
// (FIELDS 4.6 GameplayFlags, FIELDS 14 PresentationDocument).

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { canonicalPresentation, canonicalRecord, diffRecords } from './livesnap-schema.mjs';
import { observationDifference } from './livesnap-roundtrip.mjs';

// A Valkyrie with every choice set, so that no prompt comes before the
// first command; seed 101 starts her in a room beside her little dog, with
// a lance two squares south-west (any seed with a pet in view would do).
const RC = 'OPTIONS=name:Tester,role:Valkyrie,race:human,gender:female,align:lawful,!autopickup,!tutorial\n';
const config = (extra = '') => ({ seed: 101, datetime: '20260414173108', tzOffset: 0, nethackrc: RC + extra });

// The full options menu at its n-th page: `m O`, then `>` per page.
const page = (n) => ` mO${'>'.repeat(n - 1)}`;

async function play(session, keys) {
    const out = [];
    for (const key of keys) out.push(await session.step(key));
    return out;
}

// Plays `before`, exports, plays `after`; then imports the record and plays
// `after` again. Returns the first difference, or null.
async function roundTrip(launch, before, after) {
    const { session } = await createSession(launch);
    const shown = (await play(session, [...before])).at(-1);
    assert.equal(shown.phase, 'command');
    const record = await session.exportLivesnap();
    const original = await play(session, [...after]);
    await session.close();
    const imported = await importLivesnap(JSON.parse(JSON.stringify(record)), launch);
    try {
        const screen = observationDifference({ ...imported.observation, rng: [], animationFrames: [] },
            { ...shown, rng: [], animationFrames: [] });
        if (screen) return `import: ${screen}`;
        const again = await imported.session.exportLivesnap();
        const diff = [...diffRecords(canonicalRecord(again), canonicalRecord(record)),
            ...diffRecords(canonicalPresentation(again), canonicalPresentation(record), '$.presentation')];
        if (diff.length) return `re-export: ${diff[0].path}`;
        const resumed = await play(imported.session, [...after]);
        for (const [i, o] of resumed.entries()) {
            const d = observationDifference(o, original[i]);
            if (d) return `key ${i + 1}: ${d}`;
        }
        return null;
    } finally {
        await imported.session.close();
    }
}

// The walk south-west onto the lance and back, with a search: each step
// recalculates vision with the dog in view.
const WALK = 'bhhs,lls';

test('a game that turned on spot_monsters or mention_map imports without a notice', async () => {
    // Page 4, `n`: spot_monsters (a11y.mon_notices); page 3, `m`:
    // mention_map (a11y.glyph_updates). The export comes before any move
    // has noticed the dog, so the import's own redraw must not notice it.
    for (const [n, letter] of [[4, 'n'], [3, 'm']])
        assert.equal(await roundTrip(config(), `${page(n)}${letter}\r`, WALK), null, `page ${n} ${letter}`);
});

test('rest_on_space changed in play rebinds the space key after an import', async () => {
    // Page 4, `c`: rest_on_space. Turned on in play, Space then waits a
    // turn; turned off in play over the rc file's, Space is no command.
    assert.equal(await roundTrip(config(), `${page(4)}c\r`, '  s  '), null, 'turned on');
    assert.equal(await roundTrip(config('OPTIONS=rest_on_space\n'), `${page(4)}c\r`, '  s  '), null, 'turned off');
});

test('a symbol set chosen in play is the imported game\'s', async () => {
    // Page 7, `e`: symset, then `h`, DECgraphics, from the set menu; and
    // over an rc file's DECgraphics, `a`, the default symbols. The walk and
    // pickup leave lit floor out of sight, drawn as dark room (S_darkroom),
    // which takes the new set's S_room symbol.
    assert.equal(await roundTrip(config(), `${page(7)}e\rh`, 'bhh,\r'), null, 'DECgraphics chosen');
    assert.equal(await roundTrip(config('OPTIONS=symset:DECgraphics\n'), `${page(7)}e\ra`, WALK), null,
        'default chosen over the rc file\'s');
});

test('a menu colour added in play colours the imported game\'s menus', async () => {
    // Page 7, `l`: menu colors; `a` adds the pattern "lance", `b` red, `a`
    // no attribute, and `x` leaves. Adding a rule turns menucolors on. The
    // inventory (`i`) then shows the lance in red.
    assert.equal(await roundTrip(config(), `${page(7)}l\ralance\rbax`, `${WALK}i\x1b`), null);
});

test('a status highlight added in play colours the imported game\'s status line', async () => {
    // Page 6, `e`: hilite_status, the rule "gold/always/red"; then page 7,
    // `b`: statushilites 5, which turns highlighting on. The gold field
    // `$:0` is red from then on.
    assert.equal(await roundTrip(config(), `${page(6)}e\rgold/always/red\r${page(7)}b\r5\r`, WALK), null);
});

test('a menu colour is read in any spelling the rc file accepts', async () => {
    // FIELDS 14 colorSpec: a colour name and an optional attribute. "light
    // blue" may also come as "light-blue" (coloratt.c match_str2clr() reads
    // blanks, dashes and underscores alike), and "no color" as "no-color".
    const { session } = await createSession(config());
    await play(session, ' ');
    const record = await session.exportLivesnap();
    await session.close();
    record.game.parts.presentation.displayOptions.menuColorRules = [
        { pattern: 'lance', colorSpec: 'light-blue&bold' }, { pattern: 'spear', colorSpec: 'no-color' }];
    const imported = await importLivesnap(record, config());
    const again = await imported.session.exportLivesnap();
    await imported.session.close();
    assert.deepEqual(again.game.parts.presentation.displayOptions.menuColorRules, [
        { pattern: 'lance', colorSpec: 'light blue&bold' }, { pattern: 'spear', colorSpec: 'no color' }]);
});

// The number_pad menu (`O`, then `:` to search for the option): `a` is 0
// (off), `b` 1 (on). The full menu's page 4, `c`, toggles rest_on_space.
// Each game first dismisses the legacy text with Space.
const numberPad = (letter) => `O:number_pad\n${letter}\x1b`;
const REST = '#optionsfull\n>>>c\r';

test('a key the rc file bound keeps its command when number_pad changes in play', async () => {
    // number_pad:-1 swaps y and z; the rc file then binds y to the
    // inventory. Turning number_pad on (`b`) makes cmd.c reset_commands()
    // swap y and z back, so z opens the inventory and y zaps. The record
    // lists only z's binding (get_changed_key_binds() lists user bindings),
    // and a table rebuilt from it leaves y unbound; the import must keep the
    // table the rc file and the layout change built.
    const rc = config('OPTIONS=number_pad:-1\nBIND=y:inventory\n');
    assert.equal(await roundTrip(rc, ` ${numberPad('b')}`, 'y\x1b'), null, 'number_pad on');
    // Turning rest_on_space on as well rebinds Space; the rc file's table,
    // given the same, still lists the record's bindings.
    assert.equal(await roundTrip(rc, ` ${numberPad('b')}${REST}`, 'y\x1b'), null, 'and rest_on_space on');
});

test('the extended-command prompt shows the key the last number_pad change found', async () => {
    // cmd.c reset_commands() is the only writer of gc.Cmd.extcmd_char. The
    // rc file's table found `#` before its BIND of `!`; the reset that
    // number_pad on and off in play each run finds `!`, which `#`'s prompt
    // then shows.
    assert.equal(await roundTrip(config('BIND=!:#\n'), ` ${numberPad('b')}${numberPad('a')}`, '#wi\x1b'), null);
});

test('Space bound in the rc file keeps its command across rest_on_space and number_pad', async () => {
    // cmd.c update_rest_on_space() keeps the command Space had before
    // rest_on_space took it (the function-static unrestonspace) and binds
    // Space again as no user binding, so the record lists no binding for
    // Space. Toggling rest_on_space on and off in play gives Space back the
    // rc file's inventory; so does turning number_pad on, whose
    // reset_commands() ends in update_rest_on_space().
    const rc = config('BIND=<space>:inventory\n');
    assert.equal(await roundTrip(rc, ` ${REST}`, `${REST} \x1b`), null, 'rest_on_space toggled');
    assert.equal(await roundTrip(rc, ` ${numberPad('b')}`, ' \x1b'), null, 'number_pad on');
    // A key bound in play (page 7, `k`, then `b` binds the next key typed,
    // ~, to #pray) gives the record a binding the rc file's table lacks, so
    // the import builds the table again from the record; Space must still
    // get back the rc file's inventory.
    const bindTilde = '#optionsfull\n      k\nb:pray:\n~\x1b\x1b';
    assert.equal(await roundTrip(rc, ` ${bindTilde}${REST}`, `${REST} \x1b`), null, 'a key bound in play too');
});

test('a wrapped message ring keeps its next write slot', async () => {
    // The welcome and 19 unknown-command messages fill msghistory's default
    // 20 slots, so the ring's next write slot is 0 again. With
    // msg_window:combination the first ^P shows the last message and the
    // second, as topl.c tty_doprev_message() never finds maxcol equal to
    // maxrow - 1 while maxrow is 0, opens the full history.
    assert.equal(await roundTrip(config('OPTIONS=msg_window:combination\n'), ` ${'#zz\r'.repeat(19)}`, '\x10\x10\x1b'),
        null);
});

test('a binding made in play keeps its parameter as typed', async () => {
    // cmd.c bind_key() matches the command name without regard to case but
    // keeps the parameter as typed, so h bound to toggle(ShowExp) is written
    // back with ShowExp, mixed case and all (FIELDS 4.6 commandBindings).
    // Page 7, `k`, then `b` binds the next key typed, h; pressing h then
    // toggles showexp, which the status line shows.
    const bindH = ' #optionsfull\n      k\nb:toggle:\nShowExp\nh\x1b\x1b';
    assert.equal(await roundTrip(config(), bindH, 'h'), null);
});

test('Space bound in play gets its command back when rest_on_space goes off after a reload', async () => {
    // Page 7, `k`, then `b` binds the next key typed, Space, to the
    // inventory; turning rest_on_space on then makes Space rest, and cmd.c
    // update_rest_on_space() keeps the inventory in its function-static
    // unrestonspace. The record lists no binding for Space and the rc file
    // made none, so only our own record's screen extension can give it back.
    const bindSpace = '#optionsfull\n      k\nb:inventory:\n \x1b\x1b';
    assert.equal(await roundTrip(config(), ` ${bindSpace}${REST}`, `${REST} \x1b`), null);
});
