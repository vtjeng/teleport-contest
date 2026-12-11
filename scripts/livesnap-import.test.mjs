// Livesnap import (phase2-adapter.mjs importLivesnap(), js/livesnap_import.js)
// against phase2/README.md and phase2/state/FIELDS.md section 0: which
// records it refuses, what its first observation holds, that the kit's
// supplied saves continue as the reference does, and that a round trip
// (export, import, export) gives the record back and plays on as the
// original game. scripts/livesnap-roundtrip.mjs runs the round trip over
// the recorded sessions.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { canonicalPresentation, canonicalRecord, diffRecords, strippedRecord } from './livesnap-schema.mjs';
import { kitModule } from './phase2-replay.mjs';
import { observationDifference } from './livesnap-roundtrip.mjs';
import { TRANSFORMS, transformRecord } from './livesnap-transform.mjs';
import { QuendorGame } from './quendor-play.mjs';
import { game } from '../js/gstate.js';
import { ALTAR, DOOR, HWALL, NON_PM, STONE, VWALL } from '../js/const.js';
import { BOULDER, SPBOOK_CLASS } from '../js/objects.js';
import { hands_obj } from '../js/mkobj.js';

const kit = (name) => JSON.parse(readFileSync(new URL(`../phase2/example/${name}`, import.meta.url), 'utf8'));
const example = kit('session.json');
const withModules = (config) => (config.jsModules
    ? { ...config, jsModules: config.jsModules.map((m) => (m.files ? m : kitModule(m))) } : config);
const rows = (screen) => screen.cells.map((r) => r.map((c) => c.ch).join(''));

// A wizard-mode Valkyrie with every choice set, so that no prompt comes
// before the first command (seed 7 and this date are arbitrary).
const CONFIG = { seed: 7, datetime: '20260115120000', tzOffset: 0,
    nethackrc: 'OPTIONS=name:Explorer,role:Valkyrie,race:human,gender:female,align:neutral\n'
        + 'OPTIONS=playmode:debug,!tutorial,!autopickup\n' };

async function play(session, keys) {
    const out = [];
    for (const key of keys) out.push(await session.step(key));
    return out;
}

// The importer reads the exporter's tables and helpers through a namespace
// import (`import * as X`), where a name js/livesnap.js stops exporting is
// undefined, not a load error. Every X.<name> it reads must be an export.
test('every name the importer reads from js/livesnap.js is exported', async () => {
    const exporter = await import('../js/livesnap.js');
    const importer = readFileSync(new URL('../js/livesnap_import.js', import.meta.url), 'utf8');
    const names = new Set([...importer.matchAll(/\bX\.([A-Za-z_]\w*)/gu)].map((m) => m[1]));
    assert.ok(names.size > 0, 'the importer reads js/livesnap.js through X');
    assert.deepEqual([...names].filter((name) => !(name in exporter)), []);
});

test('a record whose launch settings differ from the config is refused', async () => {
    const record = kit('base.livesnap.json');
    // One differing setting each: the seed, the clock, the options file
    // and the account name (README, `importLivesnap(record, config)`).
    for (const change of [{ seed: record.config.seed + 1 }, { datetime: '20260115120001' },
        { nethackrc: `${record.config.nethackrc}\n` }, { unix_username: 'rodney' }]) {
        await assert.rejects(importLivesnap(record, { ...record.config, ...change }));
    }
    // historyLimit is a host setting, never a conflict.
    const { session } = await importLivesnap(record, { ...record.config, historyLimit: 5 });
    await session.close();
});

test('a record whose modules are not configured, or differ, is refused', async () => {
    const record = kit('quendor.livesnap.json');
    const config = withModules(record.config);
    await assert.rejects(importLivesnap(record, { ...config, jsModules: undefined }));
    const [module] = config.jsModules;
    const edited = { ...module, files: { ...module.files, 'index.mjs': `${module.files['index.mjs']}\n` } };
    await assert.rejects(importLivesnap(record, { ...config, jsModules: [edited] }));
    // A refused import leaves no session behind: a launch works at once.
    const { session } = await createSession(CONFIG);
    await session.close();
});

test('the kit base save resumes as the reference does', async () => {
    const record = kit('base.livesnap.json');
    const segment = example.segments[1];
    const { session, observation } = await importLivesnap(structuredClone(record), record.config);
    assert.equal(observation.phase, 'command');
    assert.deepEqual(observation.rng, []);
    assert.deepEqual(observation.animationFrames, []);
    // The first game is 7 observations, so the import is reference.screens[7].
    assert.deepEqual(rows(observation.screen), rows(example.reference.screens[7]));
    const after = await play(session, segment.keys);
    after.forEach((o, i) => assert.deepEqual(rows(o.screen), rows(example.reference.screens[8 + i])));
    // Its PRNG calls follow the first game's 2845.
    assert.deepEqual(after.flatMap((o) => o.rng), example.reference.rng.slice(2845, 2845 + 62));
    await session.close();
});

test('the kit Quendor save resumes with the reference PRNG calls', async () => {
    const record = kit('quendor.livesnap.json');
    const config = withModules(record.config);
    const { session, observation } = await importLivesnap(structuredClone(record), config);
    assert.equal(observation.phase, 'command');
    assert.deepEqual(observation.rng, []);
    // The import screen is reference.screens[83], after the first three
    // segments' 83 screens; its message line is the saved one.
    assert.deepEqual(rows(observation.screen), rows(example.reference.screens[83]));
    const after = await play(session, example.segments[3].keys);
    const calls = after.flatMap((o) => o.rng);
    assert.deepEqual(calls, example.reference.rng.slice(-calls.length));
    await session.close();
});

// FIELDS.md lets a writer encode one game several ways (member order,
// defaults written or left out, process-local values, legacy cells; see
// scripts/livesnap-transform.mjs). Each encoding of each kit save, alone and
// combined with the kit's own canonical form, must resume as the reference
// does: the same import screen, then the example's screens and PRNG calls.
// The base save's continuation starts at reference.screens[8] and PRNG
// call 2845 (as above); the Quendor save's is the reference's last calls.
test('every encoding FIELDS.md permits resumes the kit saves as the reference does', async () => {
    const saves = [
        { record: kit('base.livesnap.json'), keys: example.segments[1].keys, screen: 7,
            rng: (n) => example.reference.rng.slice(2845, 2845 + n) },
        { record: kit('quendor.livesnap.json'), keys: example.segments[3].keys, screen: 83,
            rng: (n) => example.reference.rng.slice(-n) },
    ];
    const names = Object.keys(TRANSFORMS);
    for (const { record, keys, screen, rng } of saves) {
        for (const transform of [...names.map((n) => [n]), names]) {
            const label = transform.join('+');
            const copy = JSON.parse(JSON.stringify(transformRecord(record, transform)));
            const { session, observation } = await importLivesnap(copy, withModules(record.config));
            assert.deepEqual(observation.rng, [], label);
            assert.deepEqual(rows(observation.screen), rows(example.reference.screens[screen]), label);
            const after = await play(session, keys);
            // reference.screens holds each observation's animation frames,
            // then its screen.
            after.flatMap((o) => [...o.animationFrames, o.screen]).forEach((s, i) => assert.deepEqual(
                rows(s), rows(example.reference.screens[screen + 1 + i]), `${label}, screen ${i + 1}`));
            const calls = after.flatMap((o) => o.rng);
            assert.deepEqual(calls, rng(calls.length), label);
            assert.equal(session.segmentError ?? null, null, label);
            await session.close();
        }
    }
});

// FIELDS.md 4.1.1, "Added types": a module artifact's key `mod:<id>` stands
// wherever a ruleset artifact key may, an object's `artifact` and
// progress.artifacts among them. A wish in the Quendor maze for the locked
// egg makes the module artifact quendor:egg_artifact; the record must name
// it, and the imported egg must be that artifact, named as one.
test('a module artifact keeps its key and its name through export and import', async () => {
    const g = await QuendorGame.start('twisty-maze');
    await g.keys('\x17locked The Jewel-Encrusted Egg\r');
    await g.settle();
    const record = await g.session.exportLivesnap();
    const config = record.config;
    await g.close();
    const egg = Object.values(record.game.parts.global.entities.objects)
        .find((o) => o.type === 'mod:quendor:jeweled_egg');
    assert.equal(egg.artifact, 'mod:quendor:egg_artifact');
    const saved = record.game.parts.global.progress;
    assert.equal(saved.artifacts['mod:quendor:egg_artifact'].exists, true);
    assert.deepEqual(saved.artifactDiscoveryOrder, ['mod:quendor:egg_artifact']);
    const { session } = await importLivesnap(JSON.parse(JSON.stringify(record)), config);
    const [shown] = await play(session, ['i']);
    assert.ok(rows(shown.screen).some((r) => /e - the locked Jewel-Encrusted Egg/.test(r)), rows(shown.screen).join('\n'));
    let held = null;
    for (let o = game.invent; o; o = o.nobj) if (game.objects[o.otyp].mod_id === 'quendor:jeweled_egg') held = o;
    assert.ok(held.oartifact > 0);
    await session.close();
});

// The kit's saves leave schema defaults out (FIELDS 1). An object naming
// a module artifact must still match its record shape, so that it gets
// them: the egg kicked from the quarry's golden tree at (26, 17) is
// empty, and its left-out `contents` is the default [].
test('an object naming a module artifact gets its left-out defaults', async () => {
    const g = await QuendorGame.start('quarry');
    await g.place(26, 16);
    await g.keys('\x04j');
    await g.settle();
    const record = await g.session.exportLivesnap();
    await g.close();
    // The `strip` transform keeps this object's defaults (it too finds no
    // record shape for it), so its empty contents are left out by hand.
    const stripped = transformRecord(record, ['strip']);
    const egg = Object.values(stripped.game.parts[stripped.game.manifest.currentLevel].entities.objects)
        .find((o) => o.artifact === 'mod:quendor:egg_artifact');
    assert.deepEqual(egg.contents, []);
    delete egg.contents;
    const { session } = await importLivesnap(stripped, record.config);
    const again = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(diffRecords(canonicalRecord(again), canonicalRecord(record)), []);
});

// FIELDS.md 4.1.1: a module type's `mod:` key may stand wherever its like
// key may, so a writer may name a remembered module object by it; API.md
// draws a module type with its like type's glyph. In the colossal cave
// the visitor's guide (like a novel) lies at (5, 9): the hero searches
// beside it, so it is remembered, then walks east. Named by its mod: key
// or as a novel, the remembered guide must show as a spellbook '+' (tty
// draws map column x at screen column x - 1, row y at screen row y + 1).
test('a remembered glyph may name a module type by its mod: key', async () => {
    const g = await QuendorGame.start('colossal-cave');
    await g.place(6, 9);
    await g.keys('s');
    await g.settle();
    await g.keys('llllllll');
    await g.settle();
    const record = await g.session.exportLivesnap();
    await g.close();
    const screens = [];
    for (const object of ['mod:quendor:visitor_guide', 'novel']) {
        const copy = structuredClone(record);
        copy.game.parts[copy.game.manifest.currentLevel].map.memory.rememberedGlyph[9 * 80 + 5].detail.object = object;
        const { session, observation } = await importLivesnap(copy, record.config);
        assert.equal(observation.screen.cells[10][4].ch, '+', object);
        screens.push(rows(observation.screen));
        await session.close();
    }
    assert.deepEqual(screens[0], screens[1]);
});

// FIELDS.md 14, currentMessages: "readers join the elements with \n", and
// a message continued on the next screen row is painted from row 0. Two
// elements given to the kit base save (arbitrary text) must show on rows
// 0 and 1.
test('a message window written as several elements shows one row each', async () => {
    const record = kit('base.livesnap.json');
    record.game.parts.presentation.messageWindow.currentMessages = ['Hello, first row.', 'And the second.'];
    const { session, observation } = await importLivesnap(record, record.config);
    const shown = rows(observation.screen);
    assert.match(shown[0], /^Hello, first row\. *$/);
    assert.match(shown[1], /^And the second\./);
    await session.close();
});

// FIELDS 14: currentMessages is the text the message window shows, and the
// import's screen equals the exporting game's. A farlook line under
// DECgraphics starts with the square's line-drawing character, which C's
// 0xf8 byte left on the screen; the record holds it decoded (`│`, from the
// line the reload sweep found in
// recordings/synthetic/coverage-directed-traps-shops-g18-00510.session.json).
test('a message window character outside ASCII shows as the record has it', async () => {
    const record = kit('base.livesnap.json');
    record.game.parts.presentation.messageWindow.currentMessages = ['│        a wall'];
    const { session, observation } = await importLivesnap(record, record.config);
    assert.match(rows(observation.screen)[0], /^│ {8}a wall *$/);
    await session.close();
});

// role.c plnamesuffix() checks sysopt.genericusers only against the name it
// starts with, so a generic name typed at "Who are you?" (here `player`,
// one of the recorder's genericusers) stays for the whole game. The import
// continues that game, so it keeps the name and asks nothing, where a C
// restore would ask again (restore.c restgamestate()).
test('a generic player name imports without asking for a name', async () => {
    const { session } = await createSession(CONFIG);
    await play(session, [' ']);
    const record = await session.exportLivesnap();
    await session.close();
    record.game.parts.global.player.name = 'player';
    const imported = await importLivesnap(record, CONFIG);
    assert.equal(imported.observation.phase, 'command');
    assert.equal(game.plname, 'player');
    await imported.session.close();
});

test('export, import and export again give the same record, and play goes on alike', async () => {
    // A few moves, a search and a redraw: enough for the record to hold a
    // turn count, messages and a moved hero.
    const keys = ['l', 'l', 's', 'j', '\x12', 'k', 'h'];
    const more = ['l', 's', 's', 'j', 'i', '\x1b', 'h'];
    const { session } = await createSession(CONFIG);
    await play(session, [' ', ...keys]);
    const record = await session.exportLivesnap();
    const original = await play(session, more);
    await session.close();
    for (const copy of [record, strippedRecord(record)]) {
        const imported = await importLivesnap(JSON.parse(JSON.stringify(copy)), CONFIG);
        assert.equal(imported.observation.phase, 'command');
        const again = await imported.session.exportLivesnap();
        assert.deepEqual(diffRecords(canonicalRecord(again), canonicalRecord(record)), []);
        assert.deepEqual(canonicalPresentation(again), canonicalPresentation(record));
        const resumed = await play(imported.session, more);
        resumed.forEach((o, i) => assert.equal(observationDifference(o, original[i]), null));
        await imported.session.close();
    }
});

test('an import starts a fresh undo history and keeps the undo preference', async () => {
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 'l', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(structuredClone(record), CONFIG);
    const first = imported.observation;
    // Three moves, then a counted undo of nine: history begins at the
    // import, so it goes back to the import's screen and no further.
    await play(imported.session, ['j', 's', '\x12']);
    const undone = await play(imported.session, ['9', '\x1a']);
    assert.equal(undone.at(-1).phase, 'command');
    assert.deepEqual(rows(undone.at(-1).screen), rows(first.screen));
    await imported.session.close();
    // settings.historyEnabled carries `OPTIONS=!undo` over: ^Z is then the
    // suspend command (phase2/README.md).
    const off = { ...record, settings: { historyEnabled: false } };
    const again = await importLivesnap(off, CONFIG);
    const [z] = await play(again.session, ['\x1a']);
    assert.match(rows(z.screen)[0], /Suspend command not available\./);
    await again.session.close();
});

test('an altar of each alignment imports with the altar mask C gives it', async () => {
    // mkroom.c and sp_lev.c set rm.altarmask from Align2amask(): AM_NONE 0,
    // AM_CHAOTIC 1, AM_NEUTRAL 2 or AM_LAWFUL 4, each with or without
    // AM_SHRINE 8. The square two east of the hero, in the start room, is
    // made an altar of each in turn.
    for (const mask of [0, 1, 2, 4, 8, 9, 10, 12]) {
        const { session } = await createSession(CONFIG);
        await play(session, [' ', 's']);
        const [x, y] = [game.u.ux + 2, game.u.uy];
        Object.assign(game.level.locations[x][y], { typ: ALTAR, flags: mask });
        const record = await session.exportLivesnap();
        await session.close();
        const imported = await importLivesnap(record, CONFIG);
        assert.equal(game.level.locations[x][y].flags, mask, `altar mask ${mask}`);
        await imported.session.close();
    }
});

test('an engraving whose visible text starts with blanks comes back without a recoverable prefix', async () => {
    // FIELDS 9.2: recoverableText, when present, ends with actualText; when
    // omitted it is actualText. A dust engraving " ab" (a wipe can leave a
    // leading blank) beside the hero, and one whose wipe skipped two blanks
    // ("  cd", visible "cd"), must each be exported again as they were read.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const level = record.game.parts[record.game.manifest.currentLevel];
    const [x, y] = record.game.parts.global.hero.position;
    const engraving = (dx, actualText, recoverableText) => ({ id: `engraving:${x + dx}:${y}`, position: [x + dx, y],
        type: 'dust', completionMove: '1', actualText, rememberedText: actualText, pristineText: 'abcd',
        // In view of the hero, so revealed (display.c map_engraving()).
        guardsObjects: false, wipeproof: false, read: false, revealed: true, extensions: {},
        ...(recoverableText ? { recoverableText } : {}) });
    const added = [engraving(1, ' ab'), engraving(2, 'cd', '  cd')];
    for (const e of added) level.entities.engravings[e.id] = e;
    level.ordering.engravings = [...added.map((e) => e.id), ...level.ordering.engravings];
    const imported = await importLivesnap(record, CONFIG);
    const again = await imported.session.exportLivesnap();
    await imported.session.close();
    const back = again.game.parts[again.game.manifest.currentLevel].entities.engravings;
    for (const e of added) assert.deepEqual(back[e.id], e);
});

test('an import keeps the record\'s pantheon, beginner flag and current gender', async () => {
    // A new game's role_init() and u_init_misc() set flags.pantheon from the
    // role, flags.beginner true and flags.female from the starting gender;
    // a record can hold others: a game restored from another role's save
    // (FIELDS 4.6 selectedPantheon), a hero past experience level 1
    // (beginner) and one an amulet of change made male (FIELDS 4.5 gender).
    // CONFIG's Valkyrie is female, so each value below differs from hers.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const global = record.game.parts.global;
    Object.assign(global.gameplayFlags, { selectedPantheon: 'wizard', beginner: false });
    global.player.gender = 'male';
    const imported = await importLivesnap(record, CONFIG);
    const again = (await imported.session.exportLivesnap()).game.parts.global;
    await imported.session.close();
    assert.equal(again.gameplayFlags.selectedPantheon, 'wizard');
    assert.equal(again.gameplayFlags.beginner ?? false, false);
    assert.equal(again.player.gender, 'male');
});

test('our own record keeps debug_hunger and debug_mongen through an import', async () => {
    // Both are set in play only in debug mode (optlist.h set_wiznofuz) and
    // FIELDS has no field for them; js/livesnap.js wizardOptions() writes
    // them in our own global extension. CONFIG's rc file leaves both off, so
    // turning each on stands for setting it in the options menu.
    const { session } = await createSession(CONFIG);
    await play(session, [' ']);
    Object.assign(game.iflags, { debug_hunger: true, debug_mongen: true });
    const record = await session.exportLivesnap();
    await session.close();
    const ext = record.game.parts.presentation.extensions['io.github.vtjeng.teleport.wizard-options.v1'];
    assert.deepEqual(ext, { debugHunger: true, debugMonsterGeneration: true });
    // The presentation part, which the semantic comparison leaves out, holds
    // it, so the rest of the record is what it would be without it.
    assert.deepEqual(record.game.parts.global.extensions, {});
    assert.deepEqual(record.game.manifest.requirements, []);
    const imported = await importLivesnap(structuredClone(record), CONFIG);
    assert.deepEqual([game.iflags.debug_hunger, game.iflags.debug_mongen], [true, true]);
    await imported.session.close();
    // Another writer's record, without the extension, leaves both off.
    delete record.game.parts.presentation.extensions['io.github.vtjeng.teleport.wizard-options.v1'];
    const other = await importLivesnap(record, CONFIG);
    assert.deepEqual([game.iflags.debug_hunger, game.iflags.debug_mongen], [false, false]);
    await other.session.close();
});

test('our own record keeps the recorder\'s raw-mode cursor through an import', async () => {
    // A WIZKIT file that cannot be read is reported through tty_raw_print()
    // at startup (files.c read_wizkit()), which turns on recorder patch 006's
    // sticky raw mode: the reported cursor stays at the raw cursor, row 1
    // column 0 after the one-line report, for the rest of the game.
    // /nonexistent is a path no sandbox has; the keys pass the report, the
    // legacy text and the welcome message, then search once.
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}WIZKIT=/nonexistent\n` };
    const { session } = await createSession(config);
    const played = await play(session, ['\n', ' ', ' ', 's']);
    assert.deepEqual(played.at(-1).screen.cursor, { row: 1, col: 0, visible: true });
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(structuredClone(record), config);
    assert.deepEqual(imported.observation.screen.cursor, { row: 1, col: 0, visible: true });
    assert.deepEqual((await imported.session.step('s')).screen.cursor, { row: 1, col: 0, visible: true });
    await imported.session.close();
    // Another writer's record, without our screen extension, imports as a
    // restore in a new process does, with raw mode off.
    delete record.game.parts.presentation.extensions['io.github.vtjeng.teleport.tty-screen.v1'];
    const other = await importLivesnap(record, config);
    assert.notDeepEqual(other.observation.screen.cursor, { row: 1, col: 0, visible: true });
    await other.session.close();
});

test('a monster dead at the boundary is purged after an import as in the exporting game', async () => {
    // FIELDS 6.1: a `deleted` monster is a dead node awaiting dmonsfree(),
    // and a reader rebuilds the cleanup counter (iflags.purge_monsters)
    // from the number of them. CONFIG's Valkyrie has her kitten beside her;
    // the record makes it such a node (hit points 0), and the next turn's
    // dmonsfree() must find the count it expects, with no impossible().
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const level = record.game.parts[record.game.manifest.currentLevel];
    const pet = Object.values(level.entities.monsters).find((m) => m.extra?.pet);
    Object.assign(pet, { placement: 'deleted', hitPoints: 0 });
    const imported = await importLivesnap(record, CONFIG);
    const [after] = await play(imported.session, ['s']);
    await imported.session.close();
    assert.doesNotMatch(rows(after.screen)[0], /dmonsfree/);
    assert.equal(after.phase, 'command');
});

test('a glob imports with the species of its type', async () => {
    // mkobj.c mksobj_init() gives a glob corpsenm PM_GRAY_OOZE plus its
    // type's offset from GLOB_OF_GRAY_OOZE; FIELDS 7.1 types a glob
    // (stateKind none) by its object type alone, so a reader derives it.
    // eat.c eatcorpse() reads it when the glob is eaten. CONFIG's
    // Valkyrie wishes (^W, debug mode) for a glob of brown pudding.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', ...'\x17glob of brown pudding\r']);
    const glob = () => { for (let o = game.invent; o; o = o.nobj) if (o.globby) return o; return null; };
    const species = glob().corpsenm;
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(record, CONFIG);
    assert.equal(glob().corpsenm, species);
    await imported.session.close();
});

test('a boulder imports with next_boulder clear', async () => {
    // mkobj.c mksobj() sets a boulder's next_boulder, which overloads
    // corpsenm, to 0 rather than NON_PM, and FIELDS 7.1 makes the value
    // neutral at a checkpoint with no wire field. Nonzero, mkobj.c
    // insane_obj_bits() reports the boulder ("flagged nxtbldr") at the next
    // sanity check. CONFIG's Valkyrie wishes (^W, debug mode) for a
    // boulder, which lands at her feet.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', ...'\x17boulder\r']);
    const boulder = () => {
        for (let o = game.level.objlist; o; o = o.nobj) if (o.otyp === BOULDER) return o;
        return null;
    };
    assert.equal(boulder().next_boulder, 0);
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(record, CONFIG);
    assert.equal(boulder().next_boulder, 0);
    await imported.session.close();
});

test('a spellbook imports with corpsenm NON_PM', async () => {
    // mkobj.c mksobj() starts every object at NON_PM, and its
    // SPBOOK_CLASS case sets only spestudied (FIELDS 7.1 `studyCount`).
    // CONFIG's Valkyrie wishes (^W, debug mode) for a spellbook.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', ...'\x17spellbook of light\r']);
    const book = () => { for (let o = game.invent; o; o = o.nobj) if (o.oclass === SPBOOK_CLASS) return o; return null; };
    assert.equal(book().corpsenm, NON_PM);
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(record, CONFIG);
    assert.equal(book().corpsenm, NON_PM);
    await imported.session.close();
});

test('an import shows the status time the record says the status line showed', async () => {
    // FIELDS 14 "Status time shown": with the `time` option on, a record
    // whose statusTimeShown is not the current turn imports with the status
    // line showing that turn. Four searches take the turn to 5; the record
    // then says the line still shows turn 3, as a run's last step can leave it.
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}OPTIONS=time\n` };
    const { session } = await createSession(config);
    await play(session, [' ', 's', 's', 's', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    assert.equal(record.game.manifest.checkpoint.moves, '5');
    record.game.parts.presentation.statusTimeShown = '3';
    // As another writer's record: without our screen (js/livesnap.js ttyScreen()).
    record.game.parts.presentation.extensions = {};
    const { session: imported, observation } = await importLivesnap(record, config);
    await imported.close();
    assert.match(rows(observation.screen)[23], / T:3 /);
});

test('an import shows "Stone" for a hero whose square is remembered as stone', async () => {
    // botl.c gb.blstats[][BL_TERRAIN] changes its text only when its a_int
    // does, and a new process starts it at STONE with no text. A game that
    // has stood on other terrain since its process started shows "Stone"
    // when the hero's lastseentyp is STONE again, and the import shows the
    // exporting game's screen (FIELDS 0). CONFIG's Valkyrie, with
    // terrainstatus on, starts on the up stairs (" Stairs" on the status line); the
    // record says she remembers her square as stone.
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}OPTIONS=terrainstatus\n` };
    const { session } = await createSession(config);
    const [shown] = await play(session, [' ']);
    assert.match(rows(shown.screen)[23], / Stairs/);
    game.lastseentyp[game.u.ux][game.u.uy] = STONE;
    const record = await session.exportLivesnap();
    // As another writer's record: without our screen (js/livesnap.js ttyScreen()).
    record.game.parts.presentation.extensions = {};
    await session.close();
    const { session: imported, observation } = await importLivesnap(record, config);
    await imported.close();
    assert.match(rows(observation.screen)[23], / Stone/);
});

test('an import keeps the hero\'s memory of a square whose terrain changed unseen', async () => {
    // A vault guard's corridor (vault.c) changes a wall in view without a
    // newsym(), so the hero still remembers it as wall (lastseentyp). The
    // import's redraw sees the square again; the record holds the
    // exporter's memory, which a re-export must give back unchanged.
    // CONFIG's Valkyrie starts in a lit room; the nearest wall in her view
    // becomes a doorway.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const walls = [];
    game.level.locations.forEach((col, x) => col.forEach((loc, y) => {
        if ((loc.typ === VWALL || loc.typ === HWALL) && game.lastseentyp[x][y] === loc.typ) walls.push([x, y]);
    }));
    const [x, y] = walls.sort((a, b) => Math.hypot(a[0] - game.u.ux, a[1] - game.u.uy)
        - Math.hypot(b[0] - game.u.ux, b[1] - game.u.uy))[0];
    Object.assign(game.level.locations[x][y], { typ: DOOR, flags: 0 });
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(structuredClone(record), CONFIG);
    const again = await imported.session.exportLivesnap();
    await imported.session.close();
    const memory = (r) => r.game.parts[r.game.manifest.currentLevel].map.memory;
    assert.deepEqual(memory(again), memory(record));
});

test('an imported Priest keeps the gods of the record\'s pantheon', async () => {
    // A Priest has no gods of his own: role.c role_init() takes them from
    // flags.pantheon, a role it picks at random. The record names the
    // pantheon (FIELDS 4.6 selectedPantheon); here the Samurai's, whose
    // lawful god is the goddess Amaterasu Omikami (roles.js writes a
    // goddess with a leading underscore), whichever one the new game picked.
    const config = { ...CONFIG, nethackrc: CONFIG.nethackrc.replace('role:Valkyrie,race:human,gender:female,align:neutral',
        'role:Priest,race:human,gender:male,align:lawful') };
    const { session } = await createSession(config);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    record.game.parts.global.gameplayFlags.selectedPantheon = 'samurai';
    const imported = await importLivesnap(record, config);
    await imported.session.close();
    assert.equal(game.urole.lgod, '_Amaterasu Omikami');
});

test('a game on the Rogue level imports with the Rogue level\'s symbols', async () => {
    // restore.c dorecover() and do.c goto_level() switch to the Rogue
    // symbol set (assign_graphics(ROGUESET)) on that level; the rc file's
    // set is the primary one. CONFIG's wizard level-teleports (^V) there,
    // and the import must show the exporting game's screen.
    const { session } = await createSession(CONFIG);
    await play(session, [' ']);
    const { dlevel } = game.rogue_level;
    // The Enter after the arrival's --More-- ("You materialize on a
    // different level!") returns to the command loop.
    const shown = (await play(session, [...`\x16${dlevel}\r\r`])).at(-1);
    assert.equal(shown.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const imported = await importLivesnap(record, CONFIG);
    await imported.session.close();
    assert.equal(observationDifference({ ...imported.observation, rng: [], animationFrames: [] },
        { ...shown, rng: [], animationFrames: [] }), null);
});

test('a context pointer to an entity on another level is kept by its id', async () => {
    // save.c saveobjchn() and savemonchn() turn context.victual.piece,
    // tin.tin, spbook.book and polearm.hitmon into the entity's id when its
    // level is saved, and restore.c takes the entity back when that level is
    // read again; FIELDS 12.1 then refers into that level's part. CONFIG's
    // wizard level-teleports (^V) to level 2, leaving level 1's objects and
    // monsters there; one of each is made each field's referent.
    const { session } = await createSession(CONFIG);
    // Enter dismisses the arrival's messages (a shopkeeper's greeting too).
    let shown = (await play(session, [...' \x162\r'])).at(-1);
    for (let n = 0; n < 5 && shown.phase !== 'command'; n++) [shown] = await play(session, ['\r']);
    const record = await session.exportLivesnap();
    await session.close();
    const left = (kind) => {
        for (const [part, p] of Object.entries(record.game.parts)) {
            if (!part.startsWith('level:') || part === record.game.manifest.currentLevel) continue;
            const id = Object.keys(p.entities?.[kind] ?? {})[0];
            if (id) return { ref: { $ref: `${part}#/entities/${kind}/${id}` }, id: Number(id.split(':')[1]) };
        }
        return null;
    };
    const cc = record.game.parts.global.commandContext;
    const object = left('objects');
    const monster = left('monsters');
    cc.meal.object = cc.tin.object = cc.spellbook.object = object.ref;
    cc.polearm.lastTarget = monster.ref;
    const imported = await importLivesnap(structuredClone(record), CONFIG);
    const c = game.context;
    assert.deepEqual([c.victual.piece, c.victual.o_id, c.tin.tin, c.tin.o_id, c.spbook.book, c.spbook.o_id],
        [null, object.id, null, object.id, null, object.id]);
    assert.deepEqual([c.polearm.hitmon, c.polearm.m_id], [null, monster.id]);
    const again = await imported.session.exportLivesnap();
    await imported.session.close();
    assert.deepEqual(again.game.parts.global.commandContext, cc);
});

test('a vault guard parked dead is imported without MON_DETACH', async () => {
    // mon.c mondead() returns before m_detach() for a vault guard whose
    // corridor is not yet clear (vault.c grddead() parks him), so he stays
    // on the list dead, without MON_DETACH and not counted for dmonsfree().
    // The kitten of the dead-node test is made such a guard.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const level = record.game.parts[record.game.manifest.currentLevel];
    const pet = Object.values(level.entities.monsters).find((m) => m.extra?.pet);
    Object.assign(pet, { placement: 'deleted', hitPoints: 0 });
    pet.statuses.vaultGuard = true;
    const imported = await importLivesnap(record, CONFIG);
    let guard = null;
    for (let m = game.level.monlist; m; m = m.nmon) if (m.isgd) guard = m;
    assert.equal(guard.mstate & 0x02, 0); // MON_DETACH
    assert.equal(game.iflags.purge_monsters, 0);
    await imported.session.close();
});

// The record's commandContext, after a re-export of its import.
async function reimported(record, config = CONFIG) {
    const imported = await importLivesnap(record, config);
    const again = await imported.session.exportLivesnap();
    return { imported, again };
}

test('an engraving in progress with a bare finger exports no object and imports the finger', async () => {
    // C engraves with fingers through &hands_obj (decl.c), no entity of the
    // record, so the stylus is written null; engrave.c engrave() clears the
    // stylus only as it empties the text, so null beside text still to
    // engrave is the finger. "Elbereth" in the dust, one action done, is
    // such a state, as an engraving interrupted after its first turn.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const position = record.game.parts.global.hero.position;
    record.game.parts.global.commandContext.engraving = { text: 'Elbereth', nextCharacterIndex: 1,
        stylus: null, type: 'dust', position, actionCount: 1 };
    const { imported, again } = await reimported(record);
    assert.equal(game.context.engraving.stylus, hands_obj);
    // A game restored from a save holds a copy of hands_obj, also no
    // entity of the record.
    game.context.engraving.stylus = { ...hands_obj };
    const copied = await imported.session.exportLivesnap();
    await imported.session.close();
    for (const r of [again, copied]) {
        assert.deepEqual(r.game.parts.global.commandContext.engraving,
            record.game.parts.global.commandContext.engraving);
    }
});

test('an import takes the birth instant from the record, and a re-export writes the launch', async () => {
    // The import sets u.ubirthday from FIELDS 4.3 birthDatetime; the export
    // writes the launch's config.datetime as FIELDS 4.3 words it, so the
    // re-export gives CONFIG's datetime (tzOffset 0), 2026-01-15T12:00:00Z.
    // 2025-06-01T00:00:00Z is any instant other than CONFIG's datetime.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    record.game.parts.global.time.birthDatetime = '2025-06-01T00:00:00Z';
    const { imported, again } = await reimported(record);
    assert.equal(game.ubirthday, Date.UTC(2025, 5, 1) / 1000);
    await imported.session.close();
    assert.equal(again.game.parts.global.time.birthDatetime, '2026-01-15T12:00:00Z');
});

test('an import keeps a shown monster that was never seen in its present shape unseen', async () => {
    // read.c forget() clears meverseen and leaves the map drawn; the
    // import's redraw draws the monster (display.c display_monster() sets
    // the flag), so the record's everSeen must be put back. CONFIG's kitten
    // stands beside the hero, in view.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const level = record.game.parts[record.game.manifest.currentLevel];
    const pet = Object.values(level.entities.monsters).find((m) => m.extra?.pet);
    pet.statuses.everSeen = false;
    const { imported, again } = await reimported(record);
    await imported.session.close();
    assert.equal(again.game.parts[again.game.manifest.currentLevel].entities.monsters[pet.id].statuses.everSeen, false);
});

test('a wrapped message ring imports so that a second ^P shows the previous message', async () => {
    // msg_window:combination: the first ^P redraws the top line, the second
    // the newest committed message (topl.c tty_doprev_message()), unless
    // the ring's next write slot is 0, where it opens the full history. A
    // full ring of 20 numbered messages (msghistory's default) with the
    // newest last.
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}OPTIONS=msg_window:combination\n` };
    const { session } = await createSession(config);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    Object.assign(record.game.parts.global.history, { oldestAtNextWrite: true, messageRecallOffset: 0,
        messages: Array.from({ length: 20 }, (_, i) => ({ text: `Message ${i + 1}.`, move: null })) });
    const imported = await importLivesnap(record, config);
    const [, second] = await play(imported.session, ['\x10', '\x10']);
    await imported.session.close();
    assert.equal(second.phase, 'command');
    assert.equal(rows(second.screen)[0].trimEnd(), 'Message 20.');
});

test('an import keeps a warned-of species the hero\'s form does not give', async () => {
    // set_uasmon()'s polysense() sets the species from the form alone, but
    // the Warn_of_mon intrinsic of wizcmds.c warns of grid bugs (FIELDS
    // 12.1 warningTarget.species).
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    record.game.parts.global.commandContext.warningTarget.species = 'grid bug';
    const { imported, again } = await reimported(record);
    await imported.session.close();
    assert.equal(again.game.parts.global.commandContext.warningTarget.species, 'grid bug');
});

test('a hallucinated reflection imports as the record drew it', async () => {
    // API.md `reflect`: a target is redrawn from the display PRNG while the
    // hero hallucinates, and the import's redraw runs before the record's
    // display PRNG is in place, so the target must show the drawn glyph.
    // The set-up is scripts/quendor-levels.test.mjs's hallucination test.
    const g = await QuendorGame.start('colossal-cave');
    g.state.lever_roles = ['clockwise', 'counterclockwise', 'back', 'forward'];
    g.state.mirror_a = 4;
    g.state.mirror_b = 2;
    await g.keys('\x17potion of hallucination\r');
    await g.settle();
    await g.keys('qe');
    await g.settle();
    await g.place(29, 10);
    await g.keys('s');
    await g.settle();
    const record = await g.session.exportLivesnap();
    const shown = g.last.screen;
    const [next] = await play(g.session, ['s']);
    await g.close();
    const imported = await importLivesnap(record, record.config);
    assert.deepEqual(imported.observation.screen, shown);
    const [after] = await play(imported.session, ['s']);
    await imported.session.close();
    assert.equal(observationDifference(after, next), null);
});

test('an interrupted lock pick keeps its door through export and import', async () => {
    // FIELDS 12.1 lockAttempt.door is a current-level coordinate; C's
    // gx.xlock.door points at that square's rm, and lock.c lock_action()
    // reads its doormask ("You resume your attempt at picking the lock.").
    // Any door of CONFIG's first level serves; two turns spent of a lock
    // pick's attempt.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    const imported0 = await importLivesnap(record, CONFIG);
    let door = null;
    game.level.locations.forEach((col, x) => col.forEach((loc, y) => { if (!door && loc.typ === DOOR) door = [x, y]; }));
    await imported0.session.close();
    assert.ok(door, 'the level has a door');
    record.game.parts.global.commandContext.lockAttempt = { usedTurns: 2, successChance: 50,
        method: { kind: 'picking', tool: 'lock pick' }, magicKey: false, box: null, door };
    const { imported, again } = await reimported(record);
    assert.equal(game.xlock.door, game.level.at(...door));
    await imported.session.close();
    assert.deepEqual(again.game.parts.global.commandContext.lockAttempt,
        record.game.parts.global.commandContext.lockAttempt);
});

test('a long message placed without update_topl() redraws unbroken on ^P', async () => {
    // FIELDS 12.2: only a line update_topl() started has a move; one placed
    // directly (putmsghistory() on restore, a prompt's answer) has none and
    // holds no newlines, so ^P (topl.c tty_doprev_message(), single-message
    // mode) prints it running to the screen edge, where an update_topl()
    // line breaks between words. Twenty "placed" words make a 139-column
    // line whose 79th column falls inside a word.
    const text = Array(20).fill('placed').join(' ');
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    Object.assign(record.game.parts.global.history, { oldestAtNextWrite: false, messageRecallOffset: 0,
        pendingMessage: null, messages: [{ text, move: null }] });
    const imported = await importLivesnap(record, CONFIG);
    const [, second] = await play(imported.session, ['\x10', '\x10']);
    await imported.session.close();
    assert.ok(rows(second.screen)[0].startsWith(text.slice(0, 79)), rows(second.screen)[0]);
});

test('a ring whose oldest entry is next to be overwritten lists every later entry on ^P', async () => {
    // FIELDS 12.2: with oldestAtNextWrite the next write slot holds
    // messages[0], "followed by the ring's empty slots, then the remaining
    // entries" (upstream's level-change insurance checkpoint leaves this
    // without a full ring). msg_window:reversed's ^P (topl.c
    // tty_doprev_message()) walks back from the slot before the next write
    // one, so it lists Three. and Two.; three messages are any short ring.
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}OPTIONS=msg_window:reversed\n` };
    const { session } = await createSession(config);
    await play(session, [' ', 's']);
    const record = await session.exportLivesnap();
    await session.close();
    Object.assign(record.game.parts.global.history, { oldestAtNextWrite: true, messageRecallOffset: 0,
        messages: ['One.', 'Two.', 'Three.'].map((text) => ({ text, move: null })) });
    const imported = await importLivesnap(record, config);
    const [shown] = await play(imported.session, ['\x10']);
    await imported.session.close();
    const text = rows(shown.screen).map((r) => r.trim());
    assert.ok(text.includes('Three.') && text.includes('Two.'), text.join('\n'));
});

test('an import rebuilds the worn-slot bits of the no-property entry', async () => {
    // worn.c setworn() adds each worn slot's mask to
    // u.uprops[oc_oprop].extrinsic, also when oc_oprop is 0, and do_wear.c
    // Ring_off_or_gone() reports "Strange... I didn't know you had that
    // ring." when a ring's bit is missing. FIELDS 5 carries the ruleset's
    // properties only. CONFIG's Valkyrie wields a long sword and wears a
    // small shield, neither with a property.
    const { session } = await createSession(CONFIG);
    await play(session, [' ', 's']);
    const expected = game.u.uprops[0].extrinsic;
    const record = await session.exportLivesnap();
    await session.close();
    assert.notEqual(expected, 0);
    const imported = await importLivesnap(record, CONFIG);
    assert.equal(game.u.uprops[0].extrinsic, expected);
    await imported.session.close();
});

// FIELDS 8.2: a remembered generic object (objects.h GENERIC(), drawn with
// its class's glyph) may be written as `object class` or by its object key,
// `generic gem` being a valid enum:object-key. The kit's base save
// remembers an object (a scroll) at cell 330 of its 1,680; any
// remembered cell would do); written either way, the import must give the
// same glyph, which our writer writes back as `object class`.
test('a remembered generic object may be named by its object key', async () => {
    const record = kit('base.livesnap.json');
    const exports = [];
    for (const detail of [{ kind: 'object class', objectClass: 'gem' }, { kind: 'object', object: 'generic gem' }]) {
        const copy = structuredClone(record);
        copy.game.parts['level:1'].map.memory.rememberedGlyph[330] = { kind: 'object', detail };
        const { session } = await importLivesnap(copy, withModules(record.config));
        exports.push((await session.exportLivesnap()).game.parts['level:1'].map.memory.rememberedGlyph[330]);
        await session.close();
    }
    assert.deepEqual(exports[1], exports[0]);
    assert.deepEqual(exports[0].detail, { kind: 'object class', objectClass: 'gem' });
});

// cmd.c dotravel() leaves iflags.getloc_travelmode set when travel picks the
// hero's own square ("You are already here."), so every later getpos()
// autodescribe adds "(no travel path)"; FIELDS.md has no field for the flag
// and the import derives it from the message history
// (js/livesnap_import.js travelModeFromHistory()). `_` then `.` picks the
// hero's square; `;` and `K` move the farlook cursor eight rows up, onto
// unexplored stone that travel cannot reach.
test('an import after travel to the hero\'s own square keeps getpos() in travel mode', async () => {
    const config = { ...CONFIG, nethackrc: `${CONFIG.nethackrc}OPTIONS=!tips\n` };
    const { session } = await createSession(config);
    await play(session, [' ', '_', '.']);
    const record = await session.exportLivesnap();
    const original = await play(session, [';', 'K']);
    await session.close();
    assert.match(rows(original[1].screen)[0], /\(no travel path\)/);
    const imported = await importLivesnap(JSON.parse(JSON.stringify(record)), config);
    const resumed = await play(imported.session, [';', 'K']);
    await imported.session.close();
    resumed.forEach((o, i) => assert.equal(observationDifference(o, original[i]), null));
});

// The history patterns travelModeFromHistory() reads, from cmd.c
// dotravel()/dotravel_target() and the getpos.c plines between them. The
// kit's base save carries no screen extension of ours, so the imported
// game's flag comes from its message history alone; its travel target is
// cleared, since a remembered target keeps the flag off.
test('travel mode is read from the newest travel prompt in the history', async () => {
    const record = kit('base.livesnap.json');
    async function travelMode(texts, pending) {
        const copy = structuredClone(record);
        const { history, commandContext } = copy.game.parts.global;
        // Ring lines without a move and a pending line with one, as the
        // export writes a line placed directly and one update_topl() wrote.
        history.messages = texts.map((text) => ({ text }));
        history.pendingMessage = { text: pending, move: '1' };
        commandContext.rememberedTravelTarget = null;
        const { session } = await importLivesnap(copy, record.config);
        const mode = game.iflags.getloc_travelmode;
        await session.close();
        return mode;
    }
    const prompt = 'Where do you want to travel to?  (For instructions type a \'?\')';
    assert.equal(await travelMode([prompt], 'You are already here.'), true);
    // getpos()'s own toggles may come between; a wrapped line's newline is a space.
    assert.equal(await travelMode(['Where do you want to travel\nto?', 'Limiting targets to those in sight.',
        'Automatic description of features under cursor is off.'], 'No travel destination set.'), true);
    // Anything else after the prompt means travel went ahead or was cancelled.
    assert.equal(await travelMode([prompt, 'You see here a dagger.'], 'You are already here.'), false);
    assert.equal(await travelMode([], 'You are already here.'), false);
});

// FIELDS 12.2: a pending message with no move was placed in gt.toplines
// directly (a prompt with its answer appended, a quest summary), so it holds
// no wrap newline however long it is; one update_topl() wrote has a move and
// a newline where it wrapped at 80 columns. Both must come back as written.
// The 94-character texts are longer than the 80-column line on purpose.
test('a long pending message keeps whether update_topl() wrapped it', async () => {
    const record = kit('base.livesnap.json');
    const long = 'Annootok offers 200 gold pieces for your potions of extra healing.  Sell them? [ynaq] (n) n';
    for (const pending of [{ text: long, move: null }, { text: long.replace('them? ', 'them?\n'), move: '1' }]) {
        const copy = structuredClone(record);
        copy.game.parts.global.history.pendingMessage = pending;
        const { session } = await importLivesnap(copy, withModules(record.config));
        const again = (await session.exportLivesnap()).game.parts.global.history.pendingMessage;
        await session.close();
        assert.deepEqual(again, pending);
    }
});

// FIELDS "Presentation and the top line": stagedMessages repeats gt.toplines,
// which is HistoryState's pendingMessage.text, so a line update_topl()
// wrapped carries its newline there too. The same 94-character line as
// above, once placed directly and once wrapped at 80 columns.
test('the staged message repeats the pending message as C holds it', async () => {
    const record = kit('base.livesnap.json');
    const long = 'Annootok offers 200 gold pieces for your potions of extra healing.  Sell them? [ynaq] (n) n';
    for (const pending of [{ text: long, move: null }, { text: long.replace('them? ', 'them?\n'), move: '1' }]) {
        const copy = structuredClone(record);
        copy.game.parts.global.history.pendingMessage = pending;
        const { session } = await importLivesnap(copy, withModules(record.config));
        const { parts } = (await session.exportLivesnap()).game;
        await session.close();
        assert.deepEqual(parts.presentation.messageWindow.stagedMessages, [parts.global.history.pendingMessage.text]);
    }
});

// A blind, punished hero: the import's vision recalculation feels the
// squares around him, and display.c feel_location() sets u.bc_felt's chain
// bit there, which the exporting game had cleared (FIELDS 5.1 `feltMask`).
// This synthetic game is blind and chained at boundary 628, where the
// record's feltMask is 0 and an import used to export 2.
test('an import keeps a blind punished hero\'s felt ball and chain', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/level-loading-g01046.session.json', import.meta.url).pathname, '628',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// timeout.c restore_timers() keeps a bones level's timer ids, so after this
// game loads bones at boundary 72 two live timers share one id, which
// FIELDS 0 writes once. Our own record keeps the earlier timer's own target
// (js/livesnap.js sharedTimerIds()); without it the reload attached both
// timers to one object and the second export's timersAttached differed.
test('a reload of our own record keeps two timers that share an id on their own objects', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/bones.c/bones-artifact-recorded-on-restore.session.json', import.meta.url).pathname, '72',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// makemon.c sorts mongen_order[] once per process, at the first mkclass(),
// and adj_erinys() later raises the erinys's difficulty without sorting
// again. In this game the erinys moved after the sort, so at boundary 537
// a reload sorting afresh summoned another demon on the ninth key ("The
// erinys hits!" for "A barbed devil appears in a cloud of smoke!"). Our own
// record keeps the erinys's place (js/livesnap.js mongenOrder()).
test('a reload of our own record keeps the monster generation order the game sorted', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/muse.c/reflection-discovery-owner-reflection.session.json', import.meta.url).pathname, '537',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// shk.c u_entered_shop() keeps the shops it found without their keeper in
// the function-static empty_shops[], and does not say "This shop seems to be
// untended." again on entering one of them. At boundary 545 this game has
// such a shop, which the hero enters again on the twelfth key; our own
// record keeps the list (js/livesnap.js emptyShops()).
test('a reload of our own record does not repeat an untended shop\'s message', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/bot-depth-g00027.session.json', import.meta.url).pathname, '545',
        { keys: 15, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// display.c wall_angle() reports a wall it cannot draw with impossible()
// each time newsym() reaches it. At boundary 61 this game's sight includes
// such a wall, which #wizloadlua laid; the exporting game printed the report
// already, and the import's redraw must not print it again and wait at
// --More--, which failed the import.
test('an import does not print a wall_angle() report the exporting game printed', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/pline.c/wizloadlua-tut1-sensed-appearance-lines.session.json', import.meta.url).pathname, '61',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// botl.c check_gold_symbol() sets iflags.invis_goldsym on a level change,
// so this game, whose SYMBOLS line makes the coin symbol a control
// character, shows `$` on the status line from then on. FIELDS has no field
// for the flag; our own record keeps it (js/livesnap.js statusGold()), and
// without it the reload's status line showed the control character once
// the gold amount changed (key 16 after boundary 6).
test('a reload of our own record keeps the status line\'s coin prefix', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/botl.c/gold-prefix-kept-until-amount-changes.session.json', import.meta.url).pathname, '6',
        { keys: 20, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// FIELDS 10.4 derives iflags.tux_penalty from the role and the suit, as
// worn.c setworn() sets it. This Monk wears body armor at boundary 53, and
// the enlightenment two keys later lists the to-hit penalty "due to your
// suit" only while the flag is set.
test('an imported Monk in a suit keeps the suit\'s to-hit penalty', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/insight.c/monk-suit-penalty-overcome.session.json', import.meta.url).pathname, '53',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// FIELDS 14 `menuObjectSymbols` is iflags.menuobjsyms; options.c
// set_menuobjsyms_flags() derives the two flags menus read from it (bit 1:
// class symbol in headers; bits 2 and 4: symbols on entries). The kit save
// keeps the default, `entries without headers` (4); a record saying
// `headers` (1) must turn entry symbols off and header symbols on.
test('an import applies the menu object symbol mode to the flags menus read', async () => {
    const record = kit('base.livesnap.json');
    const copy = structuredClone(record);
    copy.game.parts.presentation.displayOptions = { ...copy.game.parts.presentation.displayOptions, menuObjectSymbols: 'headers' };
    const { session } = await importLivesnap(copy, withModules(record.config));
    const { menuobjsyms, menu_head_objsym, use_menu_glyphs } = game.iflags;
    await session.close();
    assert.deepEqual({ menuobjsyms, menu_head_objsym, use_menu_glyphs }, { menuobjsyms: 1, menu_head_objsym: true, use_menu_glyphs: false });
});

// engrave.c doengrave() clears erevealed on an engraving a wand of
// teleportation moves (1068), and the hero sees its new square before any
// newsym() draws it. At boundary 59 the record says `revealed` false; the
// import's redraw must not set it (display.c newsym() 973).
test('an import keeps a teleported engraving unrevealed until it is drawn', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/engrave.c/relocate-dust-with-engraving-wand.session.json', import.meta.url).pathname, '59',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// tty_clear_nhwindow() erases row 0 only while ttyDisplay->toplin is set, so
// a message window emptied without a clear leaves its text showing: here a
// getpos error after a corner menu (boundary 10) and an answered prompt
// after an escape (boundary 63). Our own record keeps that row
// (js/livesnap.js ttyScreen() `staleTopLine`), and the reload shows it.
test('a reload of our own record keeps a top line left showing after its window was emptied', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    for (const [name, at] of [['corner-menu-dismissal-keeps-short-message', '10'], ['retired-prompt-survives-escape', '63']]) {
        const result = await checkSession(
            new URL(`../recordings/wintty.c/${name}.session.json`, import.meta.url).pathname, at,
            { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
        assert.deepEqual(result, { checked: 1, failed: 0 }, name);
    }
});

// A `statuslines` change made in play turns wintty.c's map clipping on
// (tty_preference_update() newclipping()) on a 24-row terminal; a restore,
// reading the rc file, would not clip. Our own record keeps the clipping
// (js/livesnap.js ttyScreen() `clip`), so the reload's map rows and cursor
// are the exporting game's (boundary 15, after the change).
test('a reload of our own record keeps the map clipping a statuslines change turned on', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/wintty.c/statuslines-in-game-clips-map.session.json', import.meta.url).pathname, '15',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// botl.c keeps each field's highlight rule, timer, change flag and previous
// values between bot() calls, and FIELDS 14 records none of them. Our own
// record carries them (js/livesnap.js statusHighlights()). Each boundary is
// one whose reload, without them, drew the status differently within the
// next 60 keys: terrain-wall-change 19 has a temporary highlight on the
// terrain field still running; hitpointbar-title-update-after-hp 39 and
// hitpointbar-title-highlight-expires 50 have the hitpointbar drawn in the
// title's rule, not HP's; unhilite-skipped-xp-while-polymorphed 38 has BL_XP's
// timer left from before the hero polymorphed.
test('a reload of our own record keeps the status highlights botl.c is timing', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    for (const [name, at] of [['botl.c/terrain-wall-change', '19'], ['wintty.c/hitpointbar-title-update-after-hp', '39'],
        ['wintty.c/hitpointbar-title-highlight-expires', '50'], ['botl.c/unhilite-skipped-xp-while-polymorphed', '38']]) {
        const result = await checkSession(
            new URL(`../recordings/${name}.session.json`, import.meta.url).pathname, at,
            { keys: 60, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
        assert.deepEqual(result, { checked: 1, failed: 0 }, name);
    }
});

// cmd.c dotravel() leaves iflags.getloc_travelmode set when travel ends at
// once ("You are already here."), and a later getpos() autodescribe then adds
// " (no travel path)". FIELDS has no field for it; our own record keeps it
// (js/livesnap.js ttyScreen() `getlocTravelMode`) where the message history
// no longer shows the travel. This synthetic game is in that state at
// boundary 442, and its next `_` describes "unaligned altar (no travel path)".
test('a reload of our own record keeps getpos in travel mode', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/coverage-directed-commands-g17-01001.session.json', import.meta.url).pathname, '442',
        { keys: 60, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// mkmaze.c mv_bubble() unblocks the Plane of Water's bubble squares even
// where a gas cloud still covers them, so at boundary 825 this game's
// vision.c transparency index has four clear squares that vision_reset()
// would block. A reload rebuilding the index sent a monster through
// mthrowu.c linedup()'s boulder walk on the fourth key, one rn2(2) early.
// Our own record keeps the rows (js/livesnap.js visionIndex()).
test('a reload of our own record keeps the vision table squares C left clear', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/vision.c/point-ownership-normal.session.json', import.meta.url).pathname, '825',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// region.c rest_regions() ages a level's regions by the moves since
// save_regions() stamped them, and this game's save and restore (between
// its two segments) re-stamped the level it had left with the move of the
// save, one after the move it was left. At boundary 210 the reload took the
// level's lastActiveMove as the stamp, so the gas clouds there were a turn
// older on the level teleport back (key 4), and on key 13 the map drew a
// `v` where C shows a gas cloud's `#`. Our own record keeps the stamp
// (js/livesnap.js regionStamps()).
test('a reload of our own record ages a left level\'s regions from their own stamp', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/wizard-deep-dive-g00418.session.json', import.meta.url).pathname, '210',
        { keys: 15, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// music.c do_improvisation() ends a shorter tune with a NUL over a longer
// one's notes and leaves the bytes after it, which FIELDS 12's `jingle`
// string stops before. The dungeon -1 a wished magic portal reaches reads
// its depth_start from jingle[4..5], so after the portal (key 3 after
// boundary 58) the status line shows "Dlvl:67" in C; the reload showed
// "Dlvl:-2". Our own record keeps the bytes (js/livesnap.js jingleBytes()).
test('a reload of our own record keeps the stale bytes after the jingle', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/music.c/improvised-notes-stale-byte-portal-depth.session.json', import.meta.url).pathname, '58',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// #wizloadlua runs a level script on a made level, and the level regions it
// declares stay in sp_lev.c's gl.lregions, which only mkmaze.c
// fixup_special() at the end of making a level empties. The next level
// made places them: after boundary 54, C reports "Couldn't place lregion
// type 6!" on key 23, where the reload, with no regions left, reported
// "mon_arrive: no corresponding portal?" for a monster arriving through a
// portal the level lacks. Our own record keeps them (js/livesnap.js levelRegions()).
test('a reload of our own record keeps the level regions #wizloadlua left', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/dog.c/portal-nowhere-jingle-monster-arrival.session.json', import.meta.url).pathname, '54',
        { keys: 25, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// display.c map_object() observes a generic object it draws near the hero,
// setting dknown and marking its type encountered. At boundary 685 a
// worthless piece of glass lies near the hero on a square the exporting
// game has not redrawn since; the import's redraw observed it, and the
// second export's knownDescription and objectDiscoveries differed.
test('an import\'s redraw does not observe a nearby object the exporting game had not', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/pilots-b14-v3-p3-00010.session.json', import.meta.url).pathname, '685',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// botl.c tells the window port a new BL_TIME only when it differs from the
// other bank of gb.blstats. At boundary 439 both banks hold turn 149 and
// the status line shows T:149 on turn 150; C shows T:150 at the next
// status update (an animation frame of key 2), where the reload, whose
// banks start equal at turn 150, kept T:149. Our own record keeps the banks
// while the last-filled one's time is not the turn (js/livesnap.js
// statusHighlights()).
test('a reload of our own record keeps the status banks a stale time depends on', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/coverage-directed-traps-shops-g18-01427.session.json', import.meta.url).pathname, '439',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// cmd.c doclicklook() leaves gc.clicklook_cc set, and dotherecmdmenu() then
// opens the menu for that square at once. At boundary 933 it is still set
// from an earlier look, so the #therecmdmenu typed by keys 45 to 58 opens
// the menu in C; the reload, starting it off the map, asked "In what
// direction?". Our own record keeps the square (js/livesnap.js
// clickPosition()).
test('a reload of our own record keeps the square a look command left', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/interface-probes-p3-00013.session.json', import.meta.url).pathname, '933',
        { keys: 60, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// read.c do_genocide() leaves a polymorphed hero who genocided her own race,
// kept in form by an amulet of unchanging, at u.uhp == -1, and botl.c bot()
// then draws nothing. The exporting game's last status pass before that
// stored the values the next one compares with; the reload, whose redraw
// skipped its pass, kept gu.update_all and redrew the whole erased status
// line at key 1 after boundary 61, where C draws nothing (js/livesnap_import.js
// redraw()).
test('a reload keeps a status line erased while u.uhp is -1', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/botl.c/self-genocide-polymorphed-status-stays-erased.session.json', import.meta.url).pathname, '61',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// Leaving the tutorial returns the polymorphed hero to her own form without
// botl.c status_initialize(), so BL_HD stays enabled and shows HD:2. The
// reload assessed the fields for the hero's form and showed Xp:1/0 at key 14
// after boundary 40, where C still shows HD:2. Our own record keeps the
// fields' form and the kept HD value (js/livesnap.js statusForm()).
test('a reload of our own record keeps the status fields of the form last assessed', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/botl.c/hd-after-tutorial-showexp-three-lines.session.json', import.meta.url).pathname, '40',
        { keys: 20, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// At boundary 75 a screen clear has emptied the status rows and the status
// window's data while u.uhp is -1. The import's status pass fills both, and
// the Die? prompt's pass at key 4, which sends every field after the
// rehumanize's status_initialize(), printed only the fields whose text
// differs from that data. The import erases the status rows the record shows
// blank (js/display.js restoreScreenCells()) and takes the data from the
// screen, or from our own record where they differ (js/livesnap.js
// statusData()).
test('a reload keeps the status window\'s data emptied by a screen clear', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/botl.c/erased-status-update-all-after-rehumanize.session.json', import.meta.url).pathname, '75',
        { keys: 10, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// The wished squeaky board replaces the pit the hero is in, and trap.c
// maketrap()'s reset_utrap() asks for no vision recalculation, so his view
// stays the pit's 3-by-3 square. The reload calculated a full view, and the
// teleport at key 4 after boundary 163 left a square it no longer sees drawn
// as remembered where C, whose old view never held it, drew it lit. Our own
// record keeps the view (js/livesnap.js heroView()).
test('a reload of our own record keeps a pit\'s view after the pit is replaced', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/trap.c/sokoban-final-trap-replacement.session.json', import.meta.url).pathname, '163',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// The #wizloadlua Rog-strt lays its map under the hero's view without a
// vision recalculation. The reload calculated a view of the new map, and
// at key 3 after boundary 28 did not draw the giant spider C draws as the
// recalculation brings it into sight.
test('a reload of our own record keeps the view a #wizloadlua left', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/mklev.c/wizloadlua-rogstrt-web-spider.session.json', import.meta.url).pathname, '28',
        { keys: 3, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// rect.c's free rectangles outlive the level that made them, and a
// #wizloadlua room placed at random picks among them (rnd_rect()). At
// boundary 0 the first level's leftovers are there; the reload, with none,
// failed to place minetn-7's first random room at key 21 and drew other
// numbers. Our own record keeps them (js/livesnap.js freeRects()).
test('a reload of our own record keeps the free rectangles a level left', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/sp_lev.c/wizloadlua-random-corridors-smeq.session.json', import.meta.url).pathname, '0',
        { keys: 25, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// The #wizloadlua soko4-1 leaves sp_lev.c gc.coder with its premapped,
// solidify and noflip flags, and the #wizloaddes minefill after boundary 24
// reuses it. The reload, with no coder, made a fresh one and drew the
// level's flip at key 24. Our own record keeps the coder
// (js/livesnap.js desCoder()).
test('a reload of our own record keeps the level coder a #wizloadlua left', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/nhlua.c/wizloadlua-leftover-coder.session.json', import.meta.url).pathname, '24',
        { keys: 30, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// js/livesnap_import.js unsplitToplLines() undoes topl.c update_topl()'s
// wrapping (js/topl.js updateToplLines()) and keeps a message's own
// newlines. Each expected value is the text updateToplLines() was given.
test('unsplitToplLines() turns back only the newlines update_topl() put in', async () => {
    const { unsplitToplLines } = await import('../js/livesnap_import.js');
    const { updateToplLines } = await import('../js/topl.js');
    // Shorter than a row: never split, so its leading newline (cfgfiles.c's
    // "\n[early]") is the message's own.
    assert.equal(unsplitToplLines('\n[early]', 80), '\n[early]');
    // 70 + 1 + 20 characters split at the space after column 70; the newline
    // before the traceback, past the split, is the message's own.
    const lua = `${'a'.repeat(70)} ${'b'.repeat(20)}\nstack traceback:\n\t[C]: in ?`;
    const wrapped = updateToplLines(lua, 80).join('\n');
    assert.equal(wrapped, `${'a'.repeat(70)}\n${'b'.repeat(20)}\nstack traceback:\n\t[C]: in ?`);
    assert.equal(unsplitToplLines(wrapped, 80), lua);
    // Two splits, at the spaces after columns 60 and 120 (60 + 1 + 59).
    const two = `${'c'.repeat(60)} ${'d'.repeat(59)} ${'e'.repeat(30)}`;
    assert.equal(unsplitToplLines(updateToplLines(two, 80).join('\n'), 80), two);
});

// cfgfiles.c config_error_done() and its "[early]" lines start with a
// newline of their own. The import turned every newline of a history line
// into a space, as for a wrapped one, so the export right after the reload
// at boundary 12 gave " [early]" where the record held "\n[early]".
test('a reload keeps the newlines a history message holds', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/cfgfiles.c/rcfile-reread-repeats-errors.session.json', import.meta.url).pathname, '12',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// read.c do_genocide() sets G_NOCORPSE in svm.mvitals[].mvflags with
// G_GENOD (read.c:2965), which mkobj.c and mon.c read. The import set
// G_GENOD alone for a genocided species, and at key 26 after boundary 272
// made another random call than C (rnd(2) where C calls rn2(8)).
test('a reload keeps a genocided species from leaving corpses', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/item-knowledge-h3-00034.session.json', import.meta.url).pathname, '272',
        { keys: 30, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// The spellbook the lava burned left the hero Burdened, but
// no bot() ran, so at boundary 447 the status line still shows Stressed.
// The import's status pass drew Burdened under the restored screen, so
// when the regained hit point's bot() at key 2 sent no new capacity, its
// tty left Stressed on screen where C, whose tty drew Stressed, redraws it
// (js/wintty.js tty_status_restore_data()).
test('a reload redraws a status field the exporting game had not redrawn', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/rare-commands-g00353.session.json', import.meta.url).pathname, '447',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// At boundary 1291 the meal has ended the hero's hunger, but the status
// line still shows Hungry. The import's status pass drew the row without
// it under the restored screen, so key 1's status pass erased
// nothing and Hungry stayed, where C's erases it.
test('a reload erases a status field the exporting game still shows', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/rc-options-g00176.session.json', import.meta.url).pathname, '1291',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// At boundary 226 the status line shows the terrain the hero's cached
// iflags.terrain_typ names (Moat), which the record does not carry; the
// import classifies afresh (Air). C sends no terrain at key 1, so the
// import keeps the row as shown rather than redraw its own terrain text
// (js/wintty.js tty_status_restore_data()).
test('a reload leaves a status row with a terrain unlike its own as shown', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/coverage-directed-commands-g17-01354.session.json', import.meta.url).pathname, '226',
        { keys: 5, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});

// hack.c classify_terrain() does not run on every change of the hero's
// square or its terrain, so iflags.terrain_typ can name terrain the hero no
// longer stands on. At boundary 183 the status line still says "Fountain"
// where the hero stands on floor; a reload classifying afresh showed
// "Floor" at the next status update (key 29). Our own record
// keeps the stale class (js/livesnap.js terrainStatus()).
test('a reload of our own record keeps the terrain the status line last classified', async () => {
    const { checkSession } = await import('./livesnap-roundtrip.mjs');
    const result = await checkSession(
        new URL('../recordings/synthetic/coverage-directed-traps-shops-g18-00869.session.json', import.meta.url).pathname, '183',
        { keys: 40, every: 50, paths: 40, strip: false, deep: false, transforms: [[]], judgeConfig: true, modules: false });
    assert.deepEqual(result, { checked: 1, failed: 0 });
});
