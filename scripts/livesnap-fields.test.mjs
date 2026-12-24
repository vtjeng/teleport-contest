// Livesnap field content (js/livesnap.js export, js/livesnap_import.js
// import) for state the kit's two example saves leave at its defaults:
// each test checks what phase2/state/FIELDS.md says a field holds, and that
// an import of the record restores it, so a second export gives it back.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { canonicalRecord, diffRecords, validateRecord } from './livesnap-schema.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';
import { recordedInputCodes } from '../js/jsmain.js';
import { game } from '../js/gstate.js';
import { OBJ_FLOOR, SDOOR } from '../js/const.js';
import { PM_NEWT } from '../js/monsters.js';
import { SCR_PUNISHMENT } from '../js/objects.js';
import { unpunish } from '../js/read.js';
import { newedog } from '../js/dog.js';
import { kitModule } from './quendor-play.mjs';
import { readFileSync } from 'node:fs';
import { TTY_SCREEN } from '../js/livesnap.js';
import { cmap_to_glyph, map_glyphinfo } from '../js/display.js';
import { S_sink } from '../js/symbols.js';
import { SYMBOL_INDEX_BY_NAME } from '../js/symbol_data.js';

// A launch with every character choice set, so that only the welcome
// message stands before the first command (seed 7 and the date are
// arbitrary; no test depends on the map).
const rc = (more) => ({ seed: 7, datetime: '20260115120000', tzOffset: 0,
    nethackrc: `OPTIONS=name:Fielder,role:Valkyrie,race:human,gender:female,align:lawful\n`
        + `OPTIONS=!tutorial,pettype:none\n${more}` });

async function exportAtFirstCommand(config) {
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(validateRecord(record), []);
    return record;
}

async function reexport(record, config) {
    const { session } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    const again = await session.exportLivesnap();
    await session.close();
    return again;
}

const flagsOf = (record) => record.game.parts.global.gameplayFlags;

test('rule chains and key bindings are written in C list order (FIELDS 4.6)', async () => {
    // Two of each rule kind, so that the order shows: C prepends each rc
    // line, and the first match from the head wins, so the later line comes
    // first. The bindings cover a plain key, a parameter, a control key
    // unbound with `nothing`, and a key whose default the rc file removes.
    const config = rc('BIND=v:inventory\nBIND=M-x:toggle(autopickup)\nBIND=^X:nothing\n'
        + 'AUTOCOMPLETE=!pray\nMSGTYPE=hide "You see here.*"\nMSGTYPE=stop "foo"\n'
        + 'AUTOPICKUP_EXCEPTION="<.*wand.*"\nAUTOPICKUP_EXCEPTION=">.*boulder.*"\n');
    const record = await exportAtFirstCommand(config);
    const flags = flagsOf(record);
    assert.deepEqual(flags.autopickupExceptions, [
        { pattern: '.*boulder.*', action: 'never pick up' },
        { pattern: '.*wand.*', action: 'always pick up' }]);
    assert.deepEqual(flags.messageRules, [
        { pattern: 'foo', action: 'stop for acknowledgement' },
        { pattern: 'You see here.*', action: 'hide' }]);
    // cmd.c get_changed_key_binds(): user bindings newest first, then
    // `nothing` for each extcmdlist[] key left unbound (^X is #attributes').
    assert.deepEqual(flags.commandBindings, [
        { key: 'M-x', command: 'toggle(autopickup)' }, { key: 'v', command: 'inventory' },
        { key: '^X', command: 'nothing' }]);
    assert.deepEqual(flags.commandAutocompletions, [{ command: 'pray', enabled: false }]);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('an import installs the record\'s rules over the rc file\'s', async () => {
    // A record whose rules differ from its rc file, as after changing them
    // in the options menu: the import must take the record's.
    const config = rc('BIND=v:inventory\nMSGTYPE=hide "You see here.*"\nAUTOPICKUP_EXCEPTION="<.*wand.*"\n');
    const record = await exportAtFirstCommand(config);
    Object.assign(flagsOf(record), {
        autopickupExceptions: [],
        messageRules: [{ pattern: 'bar', action: 'suppress repeats' }],
        commandBindings: [{ key: 'V', command: 'pray' }, { key: 'v', command: 'nothing' }],
        commandAutocompletions: [{ command: 'jump', enabled: false }],
    });
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
    // FIELDS 4.6: a reader rejects a pattern that does not compile.
    flagsOf(record).messageRules = [{ pattern: '(', action: 'hide' }];
    await assert.rejects(importLivesnap(structuredClone(record), config, { storage: memoryStorage() }));
});

test('a module artifact is keyed and flagged as NetHack\'s are (FIELDS 4.1.1)', async () => {
    // The worked example's Quendor launch (a debug-mode Valkyrie), wishing
    // for Quendor's one artifact by its name: the wish makes it, finds it
    // and discovers it, as NetHack's own artifacts are.
    const example = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const config = { ...example.segments[2].config, jsModules: [kitModule('quendor')] };
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of '?\nnny \x17The Jewel-Encrusted Egg\r\r\r') o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(validateRecord(record), []);
    const progress = record.game.parts.global.progress;
    assert.deepEqual(progress.artifactDiscoveryOrder, ['mod:quendor:egg_artifact']);
    const flags = progress.artifacts['mod:quendor:egg_artifact'];
    assert.equal(flags.exists, true);
    assert.equal(flags.wish, true);
    const eggs = Object.values(record.game.parts.global.entities.objects)
        .filter((obj) => obj.artifact === 'mod:quendor:egg_artifact');
    assert.equal(eggs.length, 1);
    assert.equal(eggs[0].nameSource, 'artifact');
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('the refused-wait and refused-search counters are saved (FIELDS 12.1)', async () => {
    // With cmdassist off, do.c cmd_safety_prevention() shows its "Use 'm'
    // prefix" hint only while its counter is 0, and counts each refusal: a
    // debug-mode ^G jackal beside the hero refuses two waits and a search.
    const config = rc('OPTIONS=playmode:debug,!cmdassist\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of '\x07jackal\r..s') o = await session.step(key);
    const record = await session.exportLivesnap();
    await session.close();
    const context = record.game.parts.global.commandContext;
    assert.equal(context.unsafeWaitWarningCount, 2);
    assert.equal(context.unsafeSearchWarningCount, 1);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('leaving the tutorial closes its transition hooks in the record (FIELDS 11.5)', async () => {
    // recordings/do.c/tutorial-leave-restores-gamestate plays the tutorial
    // and leaves it, after which nhlua.c tutorial() has cleared both gates.
    const session = JSON.parse(readFileSync(new URL(
        '../recordings/do.c/tutorial-leave-restores-gamestate.session.json', import.meta.url), 'utf8'));
    const segment = session.segments.at(-1);
    const config = launchConfig(segment);
    const { session: game, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    let record = null;
    for (const key of recordedInputCodes(segment.moves)) {
        if (o.phase === 'terminal') break;
        o = await game.step(key);
        if (o.phase === 'command') record = await game.exportLivesnap();
    }
    await game.close();
    assert.equal(record.game.parts.global.scriptState.data.tutorialTransitionAvailable, false);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('an import lays the command table out by the record\'s number_pad (FIELDS 4.6)', async () => {
    // A record whose directionKeyLayout differs from its rc file's, as
    // after setting number_pad in the options menu: the restored game must
    // move west on 4, not report an unknown command. (Seed 7's Valkyrie
    // starts with floor to her west.)
    const config = rc('');
    const record = await exportAtFirstCommand(config);
    flagsOf(record).directionKeyLayout = 'numeric keypad';
    const { session } = await importLivesnap(record, config, { storage: memoryStorage() });
    const x = record.game.parts.global.hero.position[0];
    const after = await session.step('4');
    const again = await session.exportLivesnap();
    await session.close();
    assert.doesNotMatch(after.screen.cells[0].map((c) => c.ch).join(''), /Unknown command/);
    assert.equal(again.game.parts.global.hero.position[0], x - 1);
});

test('a level loaded from bones lists its subrooms (FIELDS 8.1 roomOrder)', async () => {
    // recordings/bones.c/bones-artifact-recorded-on-restore: the second game
    // loads a bones level whose first room has a subroom, which the export
    // must find through that room, not through state.subrooms.
    const session = JSON.parse(readFileSync(new URL(
        '../recordings/bones.c/bones-artifact-recorded-on-restore.session.json', import.meta.url), 'utf8'));
    const storage = memoryStorage();
    let checked = 0;
    for (const segment of session.segments) {
        const { session: game, observation } = await createSession(launchConfig(segment), { storage });
        let o = observation;
        for (const key of recordedInputCodes(segment.moves)) {
            if (o.phase === 'terminal') break;
            o = await game.step(key);
            if (o.phase !== 'command') continue;
            assert.deepEqual(validateRecord(await game.exportLivesnap()), []);
            checked++;
        }
        await game.close();
    }
    assert.ok(checked > 0);
});

test('a bones level\'s overview lists its cemetery before recalc_mapseen() copies it (FIELDS 11.2)', async () => {
    // recordings/bones.c/stoned-hero-statue-bones: the second game arrives
    // on the first game's bones level. dungeon.c recalc_mapseen() copies the
    // level's bonesinfo into mapseen.final_resting_place only on #overview,
    // a newly seen room or leaving the level, so at the first checkpoint
    // there the copy is absent and finalRestingPlaces falls back to the
    // level part's entities.cemetery. A reload of that record must not make
    // the copy either: dungeon.c overview_stats() (#stats) counts copies
    // made, and would show an extra "cemetery" row.
    const session = JSON.parse(readFileSync(new URL(
        '../recordings/bones.c/stoned-hero-statue-bones.session.json', import.meta.url), 'utf8'));
    const storage = memoryStorage();
    const stats = async (play) => {
        let o;
        for (const key of '#stats\n') o = await play.step(key);
        const shown = [];
        for (let i = 0; i < 12 && o.phase === 'prompt'; i++) {
            shown.push(o.screen.cells.map((row) => row.map((c) => c.ch).join('').trimEnd()));
            o = await play.step(' ');
        }
        return shown;
    };
    let found = null;
    for (const segment of session.segments) {
        const config = launchConfig(segment);
        const { session: play, observation } = await createSession(config, { storage });
        let o = observation;
        for (const key of recordedInputCodes(segment.moves)) {
            if (o.phase === 'terminal') break;
            o = await play.step(key);
            if (o.phase !== 'command' || !game.level?.bonesinfo) continue;
            const here = game.svm.mapseenchn.find((m) => m.lev.dnum === game.u.uz.dnum
                && m.lev.dlevel === game.u.uz.dlevel);
            if (here.final_resting_place) continue;
            const record = await play.exportLivesnap();
            found = { record, config, shown: await stats(play) };
            break;
        }
        await play.close();
        if (found) break;
    }
    assert.ok(found);
    const { record, config, shown } = found;
    const id = Object.keys(record.game.parts).find((p) => record.game.parts[p].entities?.cemetery?.length);
    assert.deepEqual(record.game.parts.global.knowledge.levelOverview[id].finalRestingPlaces,
        record.game.parts[id].entities.cemetery);
    assert.ok(shown.flat().some((row) => /general, size/.test(row)));
    assert.ok(!shown.flat().some((row) => /cemetery/.test(row)));
    const { session: loaded } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    const again = await loaded.exportLivesnap();
    assert.deepEqual(await stats(loaded), shown);
    await loaded.close();
    assert.deepEqual(diffRecords(canonicalRecord(again), canonicalRecord(record)), []);
    assert.deepEqual(again.game.parts.presentation, record.game.parts.presentation);
});

test('a skeleton key\'s lock attempt is a picking method named by its object key (FIELDS 12.1)', async () => {
    // Debug mode wishes for a skeleton key (e) and a large box (f), drops
    // the box and locks it with the key at once: lock.c picklock() keeps
    // gx.xlock after success, so the record still holds the attempt. Before
    // the fix the tool's name was looked up under "skeleton" and the
    // attempt was written as forcing with a blade.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of ['\x17', ...'skeleton key\r', '\x17', ...'large box\r', 'd', 'f', 'a', 'e', '.', 'y'])
        o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const lock = record.game.parts.global.commandContext.lockAttempt;
    assert.deepEqual(lock.method, { kind: 'picking', tool: 'skeleton key' });
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('a corpse\'s embedded monster is a floor remnant, not a deleted node (FIELDS 6.1)', async () => {
    // sessions/seed0006-wizard-water-demon: by its 80th key a kobold zombie
    // lies dead as a corpse that carries the monster (mkobj.c save_mtraits()
    // zeroes its hit points and clears MON_DETACH). Before the fix its
    // remnant was written `deleted`, which the reader turned back into
    // MON_DETACH.
    const segment = JSON.parse(readFileSync(new URL(
        '../sessions/seed0006-wizard-water-demon.session.json', import.meta.url), 'utf8')).segments[0];
    const config = launchConfig(segment);
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of recordedInputCodes(segment.moves).slice(0, 80)) o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const remnants = Object.values(record.game.parts['level:1'].entities.objects)
        .map((obj) => obj.extra?.attachedMonster).filter(Boolean);
    assert.ok(remnants.length > 0);
    for (const m of remnants) assert.equal(m.placement, 'floor');
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('a punished hero\'s displayOrder is C\'s u.bc_order (FIELDS 5.1)', async () => {
    // ball.c refreshes u.bc_order only while the hero is blind, so a
    // sighted hero who picks the ball up keeps the order placebc() last set
    // (BCPOS_CHAIN, chain on top). The record copies C's u.bc_order, stale
    // or not, as both other black-box engines do. sessions/holdout/
    // seed4500-knight-coverage: the knight is punished from early on and
    // drags or carries the ball while sighted; its first 700 keys hold
    // boundaries where the stale order names both while they lie apart.
    const segment = JSON.parse(readFileSync(new URL(
        '../sessions/holdout/seed4500-knight-coverage.session.json', import.meta.url), 'utf8')).segments[0];
    const config = launchConfig(segment);
    const { session } = await createSession(config, { storage: memoryStorage() });
    let stale = null;
    for (const key of recordedInputCodes(segment.moves).slice(0, 700)) {
        const o = await session.step(key);
        if (o.phase !== 'command') continue;
        const record = await session.exportLivesnap();
        const p = record.game.parts.global.hero.punishment;
        if (!p.ball || !p.chain) continue;
        const order = [[], ['ball', 'chain'], ['chain', 'ball']][game.u.bc_order];
        assert.deepEqual(p.displayOrder, order);
        if (order.length && (game.uball.where !== OBJ_FLOOR || game.uball.ox !== game.uchain.ox || game.uball.oy !== game.uchain.oy))
            stale ??= record;
    }
    await session.close();
    assert.ok(stale);
    // The judge's reload: an import of the stale record exports it again.
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(stale, config)), canonicalRecord(stale)), []);
});

test('travelTarget keeps C\'s u.tx and u.ty after travel ends (FIELDS 5.1)', async () => {
    // The kit's example saves copy C's raw values where FIELDS.md words a
    // normalisation (savedHumanGender is u.mfemale's 0 for a female hero
    // never polymorphed; roomNumberIndex is C's stale roomnoidx), and leave
    // travelTarget null for a hero who never travelled, whose u.tx and u.ty
    // are 0. So travelTarget is (u.tx, u.ty), kept after travel ends, and
    // null only while both are 0. !tips keeps getpos()'s tip window away;
    // `_`, three `h` and `.` travel three squares west of the start (any
    // reachable square would do), and `l` steps back east, so the target
    // differs from the hero's position and context.travel is clear.
    const config = rc('OPTIONS=!tips\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const hero = async () => (await session.exportLivesnap()).game.parts.global.hero;
    const start = (await hero()).position;
    assert.equal((await hero()).travelTarget, null);
    for (const key of '_hhh.l') o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const { position, travelTarget } = record.game.parts.global.hero;
    assert.deepEqual(travelTarget, [start[0] - 3, start[1]]);
    assert.deepEqual(position, [start[0] - 2, start[1]]);
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('gender is C\'s flags.female, the polymorphed form\'s, while polymorphed (FIELDS 4.5)', async () => {
    // FIELDS 4.5 words gender as the human form's, which C keeps in
    // u.mfemale while polymorphed; the kit's example saves copy C's raw
    // values instead (their savedHumanGender is u.mfemale's 0, "male", for
    // a female hero who never polymorphed), so gender is flags.female. A
    // male Samurai turned into a wood nymph, always female (M2_FEMALE), by
    // debug mode's #polyself has flags.female set and u.mfemale clear; the
    // role and form are chosen for that, and any such pair would do.
    const config = { ...rc('OPTIONS=playmode:debug\n'),
        nethackrc: rc('OPTIONS=playmode:debug\n').nethackrc.replace('Valkyrie', 'Samurai').replace('female', 'male') };
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of '#polyself\rwood nymph\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    const g = record.game.parts.global;
    assert.equal(g.hero.polymorph.currentSpecies, 'wood nymph');
    assert.equal(g.player.gender, 'female');
    assert.equal(g.hero.polymorph.savedHumanGender, 'male');
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('savedMealHungerCategory is written only while a meal defers its message, and a reload resumes it (FIELDS 12.1)', async () => {
    // eat.c newuhs() keeps the pre-meal u.uhs in its static save_hs while
    // saved_hs is set, then restores it when the meal ends (eat.c:3409) and
    // gives back the weak hero's strength (eat.c:3462). FIELDS 12.1 writes
    // the category only while one is pending, so the import must set
    // saved_hs again: without it the field reloads as null when save_hs is
    // SATIATED (0), and the resumed meal keeps the strength penalty.
    const config = rc('OPTIONS=!tips\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    game.saved_hs = true;
    game.save_hs = 0; // SATIATED, the category written as null when none is pending
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.parts.global.commandContext.savedMealHungerCategory, 'satiated');
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);

    // recordings/synthetic/livesnap-rare-state-hungry-meal-139 is mid-meal
    // with "weak" pending at its 173rd key, and -049 with "fainting" at its
    // 194th; each meal ends within the next four keys, and C's status line
    // then shows the strength restored.
    for (const [name, at, strength] of [['139', 173, 'St:14'], ['049', 194, 'St:18/01']]) {
        const segment = JSON.parse(readFileSync(new URL(
            `../recordings/synthetic/livesnap-rare-state-hungry-meal-${name}.session.json`, import.meta.url), 'utf8')).segments[0];
        const keys = recordedInputCodes(segment.moves);
        const meal = launchConfig(segment);
        const played = await createSession(meal, { storage: memoryStorage() });
        for (const key of keys.slice(0, at)) await played.session.step(key);
        const mid = await played.session.exportLivesnap();
        await played.session.close();
        assert.notEqual(mid.game.parts.global.commandContext.savedMealHungerCategory, null);
        assert.ok(segment.steps[at + 4].screen.includes(`${strength} `));
        const { session: resumed } = await importLivesnap(structuredClone(mid), meal, { storage: memoryStorage() });
        let shown;
        for (const key of keys.slice(at, at + 4)) shown = await resumed.step(key);
        await resumed.close();
        assert.equal(shown.screen.cells[22].map((c) => c.ch).join('').match(/St:\S+/)[0], strength);
    }
});

test('a key bound or unbound in play keeps its binding on reload, movement keys, Space and an rc file\'s undone BIND included (FIELDS 4.6)', async () => {
    // recipes/cmd.c/bind-command-first-param-live binds toggle(showexp) in
    // #optionsfull's key-binding dialog, here to h (a movement key) and to
    // Space, the two kinds cmd.c reset_commands() rebinds. Its menu row
    // letter is k for this rc file; the recipe's h now picks another row.
    // The bound key's next press must do what it did before the export. A
    // third case binds v in the rc file, which play sets back to its
    // default command, chronicle: the record then lists no binding, and the
    // import must not keep the rc file's.
    const segment = JSON.parse(readFileSync(new URL(
        '../recipes/cmd.c/bind-command-first-param-live.session.json', import.meta.url), 'utf8')).segments[0];
    const plays = [['h', '%', [{ key: 'h', command: 'toggle(showexp)' }]],
        [' ', '%', [{ key: '<space>', command: 'toggle(showexp)' }]],
        ['v', 'b:toggle:\nshowexp\n%', [], 'b:chronicle:\nv', 'BIND=v:inventory\n'],
        // Unbound in play (the dialog's `a` row binds the key to nothing): a
        // movement key and an alias, which get_changed_key_binds() omits.
        ['h', 'b:toggle:\nshowexp\n%', [{ key: 'h', command: 'nothing' }], 'bah'],
        ['\x0c', 'b:toggle:\nshowexp\n%', [{ key: '^L', command: 'nothing' }], 'ba\x0c']];
    for (const [key, from, bindings, to = from.replace('%', key), rc = ''] of plays) {
        const config = launchConfig(segment);
        config.nethackrc += rc;
        const moves = segment.moves.replace('      h', '      k').slice(0, -1).replace(from, to);
        const { session } = await createSession(config, { storage: memoryStorage() });
        let o;
        for (const k of moves) o = await session.step(k);
        assert.equal(o.phase, 'command');
        const record = await session.exportLivesnap();
        const before = await session.step(key);
        await session.close();
        assert.deepEqual(record.game.parts.global.gameplayFlags.commandBindings, bindings);
        const { session: loaded } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
        const again = await loaded.exportLivesnap();
        const after = await loaded.step(key);
        await loaded.close();
        assert.deepEqual(diffRecords(canonicalRecord(again), canonicalRecord(record)), []);
        assert.deepEqual(after.screen, before.screen);
    }
});

test('play after an export or an import leaves the record unchanged', async () => {
    // hitpointbar and time keep botl.c's status-highlight banks, which our
    // own record carries (js/livesnap.js statusHighlights()); a few moves
    // advance the turn shown and update the banks. The comparison is of the
    // whole record, since canonicalRecord() drops parts.presentation.
    const config = rc('OPTIONS=!tips,hitpointbar,time\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    const exported = JSON.stringify(record);
    for (const key of 'hlhls') await session.step(key);
    await session.close();
    assert.equal(JSON.stringify(record), exported);
    const { session: loaded } = await importLivesnap(record, config, { storage: memoryStorage() });
    for (const key of 'hlhls') await loaded.step(key);
    await loaded.close();
    assert.equal(JSON.stringify(record), exported);
});

test('a migrating monster\'s believedHeroPosition is [0, 0] and its track empty (FIELDS 6.1)', async () => {
    // FIELDS 6.1: while a monster is migrating, C reuses mux, muy and
    // mtrack[] for migration data (dog.c migrate_to_level()), so the record
    // writes [0, 0] and an empty track; the migration fields carry the
    // data. recordings/dog.c/holder-migration-engulfer sends its monsters
    // from level 1 to level 2 with debug mode's #migratemons by its 69th key.
    const segment = JSON.parse(readFileSync(new URL(
        '../recordings/dog.c/holder-migration-engulfer.session.json', import.meta.url), 'utf8')).segments[0];
    const config = launchConfig(segment);
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of recordedInputCodes(segment.moves).slice(0, 69)) o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const g = record.game.parts.global;
    const migrating = g.ordering.migratingMonsters.map((id) => g.entities.monsters[id]);
    assert.ok(migrating.length > 0);
    for (const m of migrating) {
        assert.equal(m.destinationLevel, 'level:2');
        assert.deepEqual(m.believedHeroPosition, [0, 0]);
        assert.deepEqual(m.track, []);
    }
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('the hero on a level outside the dungeon table still exports (FIELDS 3.1)', async () => {
    // recordings/makemon.c/random-monster-in-dungeon-minus-one wishes for a
    // magic portal in debug mode; its destination is no level, so by the
    // 49th key the hero stands in dnum -1 (C reads svd.dungeons[-1]) and
    // svm.mapseenchn holds a record for that level. Neither may stop the
    // export: the current level's address is u.uz itself (C's ledger_to_dnum()
    // would panic on its ledger), and a mapseen record outside the table
    // names no generated level.
    const segment = JSON.parse(readFileSync(new URL(
        '../recordings/makemon.c/random-monster-in-dungeon-minus-one.session.json', import.meta.url), 'utf8')).segments[0];
    const config = launchConfig(segment);
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of recordedInputCodes(segment.moves).slice(0, 49)) o = await session.step(key);
    assert.equal(o.phase, 'command');
    assert.deepEqual({ ...game.u.uz }, { dnum: -1, dlevel: -1 });
    const record = await session.exportLivesnap();
    await session.close();
    const levels = record.game.parts.global.dungeon.generatedLevels;
    // ledger 70 is ledger_no() of {-1, -1} read through dungeons[-1]; depth
    // -2 is depth() of the same level.
    assert.deepEqual(levels['level:70'].address, { levelId: null, dungeon: '', depth: -2, ledger: 70 });
    assert.ok(Object.keys(levels).every((id) => /^level:\d+$/.test(id)));
});

test('a room a des file adds after level creation has an originalType (FIELDS 8.3)', async () => {
    // makelevel() sets orig_rtype for its own rooms; Minetown's file loaded
    // by debug mode's #wizloadlua (any des file with rooms would do) adds
    // rooms after that, through mklev.c add_room(), which must still give
    // the REQUIRED originalType: 0, OROOM, as an unused C rooms slot holds.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const before = Object.keys((await session.exportLivesnap()).game.parts['level:1'].rooms).length;
    for (const key of '#wizloadlua\nminetn-5\n') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    const rooms = Object.values(record.game.parts['level:1'].rooms);
    assert.ok(rooms.length > before);
    for (const room of rooms.slice(before)) assert.equal(room.originalType, 'ordinary room');
    assert.deepEqual(validateRecord(record), []);
});

test('jingle is C\'s string, up to its NUL (FIELDS 12.1)', async () => {
    // music.c improvised_notes() writes a new tune's notes and a NUL, and
    // leaves a longer earlier tune's notes after it: "EBAB" followed by a
    // three-note "EBA" holds E, B, A, NUL, B. The string is "EBA".
    const config = rc('');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    game.context.jingle = [...'EBA'].map((ch) => ch.charCodeAt(0)).concat([0, 'B'.charCodeAt(0), 0]);
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.parts.global.commandContext.jingle, 'EBA');
});

test('a left level\'s engraving text starts at its buffer, as savelev() leaves it (FIELDS 9.2)', async () => {
    // wipe_engr_at() moves engr_txt[actual_text] past leading spaces; when the
    // hero leaves the level, savelev()'s save_engravings() moves it back, so
    // the level file, and so the record of a level not current, holds the
    // spaces. Here the dust Elbereth on level 1 is given a wiped first letter
    // by hand (the port's form: text 'lbereth', one skipped space), and
    // debug mode's ^V takes the hero to level 2 (any other level would do).
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of 'E- Elbereth\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    Object.assign(game.head_engr, { engr_txt: ['lbereth', ...game.head_engr.engr_txt.slice(1)], actual_text_offset: 1 });
    const here = (await session.exportLivesnap()).game.parts['level:1'].entities.engravings;
    assert.deepEqual(Object.values(here).map((e) => [e.actualText, e.recoverableText]), [['lbereth', ' lbereth']]);
    for (const key of '\x162\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.manifest.currentLevel, 'level:2');
    const left = Object.values(record.game.parts['level:1'].entities.engravings);
    assert.deepEqual(left.map((e) => [e.actualText, e.recoverableText]), [[' lbereth', undefined]]);
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('statusConditionSort is the status-condition menu\'s sort order (FIELDS 14)', async () => {
    // botl.c cond_menu()'s "change sort order" entry flips
    // gc.condmenu_sortorder from 0 (alphabetically) to 1 (by ranking); it is
    // set here by hand, as that menu would leave it.
    const config = rc('');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    game.gc.condmenu_sortorder = 1;
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.parts.presentation.displayOptions.statusConditionSort, 'ranking');
    const { session: resumed } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    assert.equal(game.gc.condmenu_sortorder, 1);
    const again = await resumed.exportLivesnap();
    await resumed.close();
    assert.equal(again.game.parts.presentation.displayOptions.statusConditionSort, 'ranking');
});

test('a left level\'s room residents are null, as rest_rooms() reads them back (FIELDS 8.3)', async () => {
    // mkroom.c rest_room() and rest_rooms() null every room's resident when a
    // level file is read (mkroom.c:908, 928); only getlev()'s set_residency()
    // puts a shopkeeper back, once the level is current again. Here a newt
    // made with debug mode's ^G is given level 1's first room by hand (any
    // monster and room would do), and ^V takes the hero to level 2.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of '\x07newt\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const newt = game.level.monlist;
    assert.equal(newt.mnum, PM_NEWT);
    game.level.rooms[0].resident = newt;
    const here = (await session.exportLivesnap()).game.parts['level:1'].rooms['room:0'];
    assert.deepEqual(here.resident, { $ref: `#/entities/monsters/monster:${newt.m_id}` });
    for (const key of '\x162\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.manifest.currentLevel, 'level:2');
    assert.equal(record.game.parts['level:1'].rooms['room:0'].resident, null);
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('after unpunish(), displayOrder is C\'s stale u.bc_order (FIELDS 5.1)', async () => {
    // read.c unpunish() frees the ball and chain but leaves u.bc_order as
    // placebc() last set it (ball.c writes it only at 130, 135 and 384), so
    // the record copies that order with no ball or chain, as it copies a
    // stale order while they lie apart (the test above). Debug mode's ^W
    // wishes for a cursed scroll of punishment, read here; unpunish() is
    // then called as prayer or a remove-curse scroll would.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of '\x17cursed scroll of punishment\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    let scroll = null;
    for (let obj = game.invent; obj; obj = obj.nobj) if (obj.otyp === SCR_PUNISHMENT) scroll = obj;
    for (const key of `r${scroll.invlet}`) o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    assert.ok(game.uball && game.uchain);
    assert.equal(game.u.bc_order, 1); // BCPOS_CHAIN, from placebc()
    unpunish(game);
    assert.equal(game.uball, null);
    const record = await session.exportLivesnap();
    await session.close();
    const p = record.game.parts.global.hero.punishment;
    assert.equal(p.ball, null);
    assert.deepEqual(p.displayOrder, ['ball', 'chain']);
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('a left level\'s doors are the first doorindex entries it had when left (FIELDS 8.1)', async () => {
    // save.c savelev() writes every allocated doors[] slot and no doorindex;
    // restore.c getlev() re-derives the index from the last room only when
    // the hero returns. A niche door added after a vault (mklev.c makeniche()
    // shifts no doorless room's fdoor) is where the two differ; here level
    // 1's last room is given that shape by hand (fdoor one short of the
    // index, no doors of its own), and ^V takes the hero to level 2.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const level = game.level;
    const last = level.rooms[level.nroom - 1];
    const doorindex = level.doorindex;
    assert.ok(doorindex > 0);
    Object.assign(last, { fdoor: doorindex - 1, doorct: 0 });
    for (const key of '\x162\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.manifest.currentLevel, 'level:2');
    assert.equal(record.game.parts['level:1'].doors.length, doorindex);
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('candig is written to both of its columns, whatever the terrain (FIELDS 8.1)', async () => {
    // rm.h #defines arboreal_sdoor as candig: one bit, which hack.c sets on
    // a Sokoban square a boulder fills and mkmaze.c on a garden's secret
    // doors. A room square and a secret door are given the bit by hand here
    // (any of each would do), and both columns must carry it for both.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    const { locations } = game.level;
    const { ux, uy } = game.u;
    const room = locations[ux][uy];
    const sdoor = locations[1][1];
    Object.assign(sdoor, { typ: SDOOR, candig: 1 });
    room.candig = 1;
    const record = await session.exportLivesnap();
    await session.close();
    const { columns } = record.game.parts['level:1'].map;
    for (const [x, y] of [[ux, uy], [1, 1]]) {
        assert.equal(columns.digDownAllowed[y * 80 + x], true);
        assert.equal(columns.arborealSecretDoor[y * 80 + x], true);
    }
    assert.deepEqual(validateRecord(record), []);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('a level read back floors each pet record\'s apport at 1, as restmon() does (FIELDS 6.1)', async () => {
    // restore.c getlev() reads the level's monsters through restmonchn(),
    // whose restmon() raises an edog's apport to at least 1 (357-360). A
    // monster with a zero-filled edog (dog.c newedog(), as a figurine's
    // untamed monster keeps it) shows 0 until its level is read back. Here
    // a newt made with debug mode's ^G gets a fresh edog by hand; ^V takes
    // the hero to level 2 and back.
    const config = rc('OPTIONS=playmode:debug\n');
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step('\x1b');
    for (const key of '\x07newt\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    const newt = game.level.monlist;
    assert.equal(newt.mnum, PM_NEWT);
    newedog(newt);
    const apport = async () => (await session.exportLivesnap()).game.parts['level:1']
        .entities.monsters[`monster:${newt.m_id}`].extra.pet.apport;
    assert.equal(await apport(), 0);
    for (const key of '\x162\r\x161\r') o = await session.step(key);
    while (o.phase !== 'command') o = await session.step('\x1b');
    assert.equal(game.u.uz.dlevel, 1);
    assert.equal(await apport(), 1);
    await session.close();
});

test('a dead vault guard grddead() parks is not a deleted node (FIELDS 6.1)', async () => {
    // vault.c grddead() parks a guard it cannot dispose of with mhp 0 and
    // isgd still set, and mon.c dmonsfree() skips it, so it is no node
    // awaiting the deferred cleanup FIELDS 6.1's `deleted` names.
    // recordings/vault.c/guard-death-ball-on-corridor kills the guard in
    // the fake corridor; its first 100 keys reach that.
    const segment = JSON.parse(readFileSync(new URL(
        '../recordings/vault.c/guard-death-ball-on-corridor.session.json', import.meta.url), 'utf8')).segments[0];
    const config = launchConfig(segment);
    const { session } = await createSession(config, { storage: memoryStorage() });
    let seen = 0;
    for (const key of recordedInputCodes(segment.moves).slice(0, 100)) {
        const o = await session.step(key);
        if (o.phase !== 'command') continue;
        let guard = null;
        for (let m = game.level.monlist; m; m = m.nmon) if (m.isgd && m.mhp < 1) guard = m;
        if (!guard) continue;
        const record = await session.exportLivesnap();
        const part = record.game.parts[record.game.manifest.currentLevel];
        assert.equal(part.entities.monsters[`monster:${guard.m_id}`].placement, 'floor');
        seen++;
    }
    await session.close();
    assert.ok(seen > 0);
});

// The import reinstalls the glyph customizations for the record's
// customsymbols and customcolors (options.c reset_needed_visuals()), not the
// rc file's. Each game changes one option in play with #optionsfull and
// redraws with ^R; an import of its record must redraw the same screen.
// Enhanced2 has Unicode symbols, so turning customsymbols off (and an rc
// file's !customsymbols turned on) changes about 90 map cells; a glyph
// colour, under !customcolors turned on, changes 19. A rogue symset chosen
// in play (menu items g and b) clears every glyph colour, the 20 red walls
// included, so the import must not reinstall them.
test('an import installs the glyph customizations for the record\'s customsymbols and customcolors (FIELDS 14)', async () => {
    // Debug mode adds options to the #optionsfull menu; the rogue symset
    // cases count menu pages in a normal game's menu.
    const hero = 'OPTIONS=role:Valkyrie,race:human,gender:female,align:lawful,';
    const debug = `${hero}playmode:debug,!legacy,!tutorial,!splash_screen`;
    const normal = `${hero}name:Alanna,!legacy,!tutorial,!splash_screen`;
    const screenText = (o) => o.screen.cells.map((row) => row.map((c) => `${c.ch}${c.color}${c.attr}`).join('')).join('\n');
    const red = 'plain\nOPTIONS=glyph:G_hwall_main/red';
    for (const [base, options, keys] of [[debug, 'Enhanced2', '>o\n'], [debug, 'Enhanced2,!customsymbols', '>o\n'],
        [debug, 'plain,!customcolors\nOPTIONS=glyph:G_hwall_main/red', '>np\n'],
        [normal, red, '>>>>>s\ng'], [normal, red, '>>>>>s\nb']]) {
        const config = { seed: 4242, datetime: '20270502020700', tzOffset: -60,
            nethackrc: `${base},symset:${options}\n`,
            configfile_path: '/tmp/nhrc/recipes/options.c/color/.nethackrc' };
        const { session } = await createSession(config, { storage: memoryStorage() });
        let o;
        for (const k of `#optionsfull\n${keys}`) o = await session.step(k);
        // The toggle message stops for --More-- when it does not fit.
        if (o.phase === 'prompt') o = await session.step('\n');
        assert.equal(o.phase, 'command', `${options} ${keys}`);
        const record = await session.exportLivesnap();
        const redrawn = await session.step('\x12');
        await session.close();
        // The rogue cases chose a set, and lost the red walls with it.
        if (keys.includes('s'))
            assert.ok(redrawn.screen.cells.flat().every((c) => c.color !== 1), keys);
        // Without the port's tty-screen extension, as another writer's
        // record is, the import reinstalls for an option the record changed.
        for (const ours of [true, false]) {
            const copy = structuredClone(record);
            if (!ours) delete copy.game.parts.presentation.extensions[TTY_SCREEN];
            const imported = await importLivesnap(copy, config, { storage: memoryStorage() });
            const again = await imported.session.step('\x12');
            await imported.session.close();
            assert.equal(screenText(again), screenText(redrawn), `${options} ${keys} ${ours}`);
        }
    }
});

// The glyph customizations a game has installed depend on the order of its
// option changes and Rogue-level visits: symbols.c assign_graphics() swaps
// symbol sets without reinstalling them, a symset chosen in play clears
// every glyph colour (clear_symsetentry()) and installs only its own set's
// (do_symset()), and #optionsfull reinstalls for gc.currentgraphics
// (reset_needed_visuals()). FIELDS 14 has the flags only, so the port's own
// record carries what is installed. Each game plays `steps` (answering any
// --More-- with a space), exports, and plays `then`; an import of the record
// must show the same screens.
async function playThenImport(config, steps, then) {
    const play = async (session, keys) => {
        let o;
        for (const k of keys) o = await session.step(k);
        for (let i = 0; i < 8 && o.phase === 'prompt'; i++) o = await session.step(' ');
        return structuredClone(o.screen.cells);
    };
    const { session } = await createSession(config, { storage: memoryStorage() });
    const rogueLevel = game.rogue_level.dlevel;
    for (const keys of steps(rogueLevel)) await play(session, keys);
    const record = await session.exportLivesnap();
    const played = [];
    for (const keys of then) played.push(await play(session, keys));
    await session.close();
    const imported = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    const reloaded = [];
    for (const keys of then) reloaded.push(await play(imported.session, keys));
    await imported.session.close();
    return { played, reloaded };
}

// Enhanced2 under !customsymbols, with customsymbols turned on before or
// after a debug-mode level teleport to the Rogue level. Turning it on there
// installs the rogue set's Unicode symbols (Enhanced1, the "rogue" games) or
// none (RogueEpyx is no UTF-8 set); the primary set's stay uninstalled when
// the hero goes back to level 1, where 44 walls show as '-'. Turned on
// before, Enhanced2's are installed and kept on both levels.
test('an import of our record keeps the glyph customizations a Rogue-level visit left (FIELDS 14)', async () => {
    for (const rogueSet of ['Enhanced1', 'RogueEpyx']) for (const onRogueLevel of [false, true]) {
        const config = { seed: 4242, datetime: '20270502020700', tzOffset: -60,
            nethackrc: 'OPTIONS=role:Valkyrie,race:human,gender:female,align:lawful,name:Alanna,!legacy,!tutorial,'
                + '!splash_screen,playmode:debug,symset:Enhanced2,!customsymbols,pettype:none,!tips,!autopickup\n'
                + `OPTIONS=roguesymset:${rogueSet}\n`,
            configfile_path: '/tmp/nhrc/recipes/options.c/color/.nethackrc' };
        const toggle = '#optionsfull\n>o\n';
        const { played, reloaded } = await playThenImport(config,
            (rogueLevel) => (onRogueLevel ? [`\x16${rogueLevel}\n`, toggle] : [toggle, `\x16${rogueLevel}\n`]),
            ['\x12', '\x161\n', '\x12']);
        const label = `${rogueSet} ${onRogueLevel}`;
        // The map rows of the Rogue level's redraw: its status line's gold
        // symbol differs after any import there (botl.c check_gold_symbol(),
        // which goto_level() calls and restore.c does not), a separate gap.
        assert.deepEqual(reloaded[0].slice(1, 22), played[0].slice(1, 22), label);
        assert.deepEqual(reloaded[2], played[2], label);
        if (rogueSet === 'RogueEpyx' && onRogueLevel)
            assert.equal(played[2].flat().filter((c) => c.ch === '-').length, 44, 'the 44 walls stay ASCII');
    }
});

// An rc file's red horizontal walls under !customcolors. Turning
// customcolors on installs them; choosing RogueIBM in play then clears them
// (clear_symsetentry()) and installs the rogue set's colours, which it has
// none of. In the other order the walls end red.
test('an import of our record keeps the glyph colours a rogue symset chosen in play cleared (FIELDS 14)', async () => {
    const config = { seed: 4242, datetime: '20270502020700', tzOffset: -60,
        nethackrc: 'OPTIONS=role:Valkyrie,race:human,gender:female,align:lawful,name:Alanna,!legacy,!tutorial,'
            + '!splash_screen,symset:plain,!customcolors\nOPTIONS=glyph:G_hwall_main/red\n',
        configfile_path: '/tmp/nhrc/recipes/options.c/color/.nethackrc' };
    // Menu item n is customcolors and page 6's s is roguesymset, whose menu
    // lists RogueIBM as g.
    const colors = '#optionsfull\n>n\n';
    const rogueIBM = '#optionsfull\n>>>>>s\ng';
    for (const [steps, redWalls] of [[[colors, rogueIBM], 0], [[rogueIBM, colors], 20]]) {
        const { played, reloaded } = await playThenImport(config, () => steps, ['\x12']);
        assert.equal(played[0].flat().filter((c) => c.color === 1).length, redWalls, steps.join(' '));
        assert.deepEqual(reloaded, played, steps.join(' '));
    }
});

test('symbol overrides and warning symbols are C\'s go.ov_*_syms and gw.warnsyms (FIELDS 14)', async () => {
    // SYMBOLS gives the primary table a pchar (S_sink, as `=`) and a
    // monster class (S_ant, read case-blind by symbols.c match_sym() and
    // written in loadsyms[]'s spelling, S_ANT); ROGUESYMBOLS gives the Rogue
    // table its own boulder; WARNINGS gives level 1 a 0, which
    // options.c assign_warnings() skips, so that level keeps its `1`.
    const config = rc('SYMBOLS=S_sink:=,S_ant:x\nROGUESYMBOLS=S_boulder:0\nWARNINGS=97 0 99 100 101 102\n');
    const record = await exportAtFirstCommand(config);
    const display = record.game.parts.presentation.displayOptions;
    // Code points: `=` 61, `x` 120, `0` 48; in C index order (pchars,
    // then monster classes, then the "other" symbols).
    assert.deepEqual(display.primarySymbolOverrides, [
        { symbol: 'S_sink', codePoint: 61 }, { symbol: 'S_ANT', codePoint: 120 }]);
    assert.deepEqual(display.rogueSymbolOverrides, [{ symbol: 'S_boulder', codePoint: 48 }]);
    // The rc file's numbers, but 49 (`1`, the default) for the 0.
    assert.deepEqual(display.warningCodePoints, [97, 49, 99, 100, 101, 102]);
});

test('an import draws the record\'s symbol overrides under an rc file without them (FIELDS 14)', async () => {
    // A reference save carries its overrides in the record, so an import
    // must not depend on reading them again from the rc file. The record
    // is exported with SYMBOLS and WARNINGS, then imported under the plain
    // rc file (its config rewritten to match, as the adapter requires).
    const record = await exportAtFirstCommand(rc('SYMBOLS=S_sink:=\nROGUESYMBOLS=S_boulder:0\nWARNINGS=97 98 99 100 101 102\n'));
    const plain = rc('');
    record.config.nethackrc = plain.nethackrc;
    const { session } = await importLivesnap(structuredClone(record), plain, { storage: memoryStorage() });
    // A sink is drawn `=` (61), not the default `{` (123).
    assert.equal(map_glyphinfo(cmap_to_glyph(S_sink, game), game).ttychar, 61);
    assert.equal(game.go.ov_rogue_syms[SYMBOL_INDEX_BY_NAME.s_boulder], 48);
    assert.deepEqual(game.gw.warnsyms, [97, 98, 99, 100, 101, 102]);
    const again = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(again.game.parts.presentation.displayOptions, record.game.parts.presentation.displayOptions);
});

test('condition highlights coalesced past the rc parser limits reload whole (FIELDS 14)', async () => {
    // Two short rc rules, all/green and then deaf/red, leave 29 conditions
    // green, and FIELDS 14 writes them as one rule naming all 29. Read back
    // through parse_status_hl1() as one string, that rule passes both
    // splitsubfields()'s 16-subfield limit and the QBUFSZ byte limit
    // (botl.c 2605, 2690), so the hero's Blind lost its green after ^R.
    const config = { ...rc('OPTIONS=color,blind,statushilites:4\n'
        + 'OPTIONS=hilite_status:condition/all/green\nOPTIONS=hilite_status:condition/deaf/red\n'),
    configfile_path: '/tmp/nhrc/checks/condition-highlights/.nethackrc' };
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = observation;
    while (o.phase !== 'command') o = await session.step(' ');
    const record = structuredClone(await session.exportLivesnap());
    const rules = record.game.parts.presentation.displayOptions.statusHighlightRules;
    assert.ok(rules.some((rule) => rule.startsWith('condition/') && rule.split('+').length === 29));
    const continued = await session.step('\x12');
    await session.close();
    const { session: reloaded } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    const after = await reloaded.step('\x12');
    await reloaded.close();
    assert.deepEqual(after.screen.cells[23], continued.screen.cells[23]);
    assert.deepEqual(diffRecords(canonicalRecord(await reexport(record, config)), canonicalRecord(record)), []);
});

test('an engraving holding a non-ASCII byte keeps its #stats size through a reload (FIELDS 9.2)', async () => {
    // Byte 0xe9 is one byte in C's engr_txt, so make_engr_at() allocates
    // three texts of two bytes each: #stats shows 64 + 6 = 70. Sized as
    // UTF-8 on import, it became 64 + 9 = 73.
    const config = { seed: 1148222, datetime: '20260514140500', tzOffset: 0,
        configfile_path: '/tmp/nhrc/checks/engrave-text/.nethackrc',
        nethackrc: 'OPTIONS=name:Audra,role:Wizard,race:elf,align:chaotic,gender:female,playmode:debug,'
            + 'pettype:none,!tutorial,!legacy,!splash_screen,!debug_mongen,!autopickup,!tips\n' };
    const stats = async (session) => {
        let o;
        for (const key of '#stats\n') o = await session.step(key);
        await session.close();
        return o.screen.cells.map((row) => row.map((c) => c.ch).join('').trim())
            .find((row) => row.startsWith('engravings,'));
    };
    const { session } = await createSession(config, { storage: memoryStorage() });
    for (const key of 'E- \xe9\n') await session.step(key);
    const record = structuredClone(await session.exportLivesnap());
    const before = await stats(session);
    assert.match(before, / 70$/u);
    const { session: reloaded } = await importLivesnap(record, config, { storage: memoryStorage() });
    assert.equal(await stats(reloaded), before);
});

test('a returned-to level keeps its remembered engraving text\'s hidden prefix (FIELDS 9.2)', async () => {
    // engrave.c rest_engravings() steps both text pointers past leading
    // spaces when a level is restored, but the storage keeps them, and the
    // level's next save_engravings() writes them out again (engrave.c
    // 1632-1635). With checkpoint off nothing saves the level on arrival
    // (do.c 1396), so after levelport 2 and back to 1 the remembered text
    // of this seed's engraving has a hidden leading space. The record
    // carries it as recoverableRememberedText; without it, a reload saved
    // the departed level one space short.
    const config = { seed: 553893, datetime: '20281213120500', tzOffset: 0,
        configfile_path: '/tmp/nhrc/checks/remembered-prefix/.nethackrc',
        nethackrc: 'OPTIONS=name:Amber,role:Wizard,race:human,align:chaotic,gender:female,playmode:debug,'
            + 'pettype:none,!tutorial,!legacy,!splash_screen,!debug_mongen,!autopickup,!tips,!checkpoint\n' };
    const play = async (session, keys, o) => {
        for (const key of keys) o = await session.step(key);
        for (let i = 0; i < 6 && o.phase === 'prompt'; i++) o = await session.step(' ');
        return o;
    };
    const { session, observation } = await createSession(config, { storage: memoryStorage() });
    let o = await play(session, '', observation);
    o = await play(session, '\x162\n', o);
    o = await play(session, '\x161\n', o);
    assert.equal(o.phase, 'command');
    let hidden = 0;
    for (let ep = game.head_engr; ep; ep = ep.nxt_engr) hidden += ep.remembered_text_offset ?? 0;
    assert.ok(hidden > 0);
    const record = structuredClone(await session.exportLivesnap());
    const level = record.game.parts[record.game.manifest.currentLevel];
    assert.ok(Object.values(level.entities.engravings).some((e) => e.recoverableRememberedText));
    o = await play(session, '\x162\n', o);
    const continued = await session.exportLivesnap();
    await session.close();
    const { session: reloaded } = await importLivesnap(structuredClone(record), config, { storage: memoryStorage() });
    await play(reloaded, '\x162\n', { phase: 'command' });
    const after = await reloaded.exportLivesnap();
    await reloaded.close();
    assert.deepEqual(diffRecords(canonicalRecord(after), canonicalRecord(continued)), []);
});
