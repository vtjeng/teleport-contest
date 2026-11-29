import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
    can_make_bones, getbones, ghostly_getlev_monsters, sanitize_name,
    savebones,
} from '../js/bones.js';
import {
    DIED, HOLE, KILLED_BY_AN, MM_ADJACENTOK, MM_NOMSG, NO_MINVENT,
    NON_PM, OBJ_FLOOR,
    PIT,
} from '../js/const.js';
import { getnow } from '../js/calendar.js';
import { set_bonesfile_name } from '../js/files_bones.js';
import { textBytes, utf8Text } from '../js/hacklib.js';
import { objectGenerationEnv } from '../js/object_generation.js';
import { bless, mksobj_at } from '../js/mkobj.js';
import { AMULET_OF_YENDOR, FAKE_AMULET_OF_YENDOR } from '../js/objects.js';
import {
    InMemoryStorage, setStorageForTesting, vfsReadFile, vfsWriteFile,
} from '../js/storage.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { game } from '../js/gstate.js';
import { newMonster } from '../js/monst.js';
import {
    MS_LEADER, MS_NEMESIS, PM_DWARF, PM_GHOST,
    PM_LORD_CARNARVON, PM_MINION_OF_HUHETOTL,
    monst_globals_init, reset_mvitals,
} from '../js/monsters.js';
import { makemon_runtime } from '../js/makemon_create.js';
import { rawMonsterGenerationState } from './monster-test-state.mjs';

test('drop_upon_death uses the canonical burning-object predicate', async () => {
    const cSource = await readFile(
        new URL('../nethack-c/upstream/src/bones.c', import.meta.url), 'utf8',
    );
    const jsSource = await readFile(
        new URL('../js/bones.js', import.meta.url), 'utf8',
    );
    assert.match(cSource,
        /if \(\(cont \|\| artifact_light\(otmp\)\) && obj_is_burning\(otmp\)\)\s*end_burn\(otmp, TRUE\)/u);
    assert.match(jsSource,
        /if \(\(cont \|\| artifact_light\(otmp\)\) && obj_is_burning\(otmp\)\)\s*await end_burn\(otmp, true, \{ state \}\)/u);
    assert.match(jsSource,
        /import \{[^}]*\bobj_is_burning\b[^}]*\} from '\.\/light\.js';/u);
});

test('savebones releases leashes before unpunishing the hero', async () => {
    const cSource = await readFile(
        new URL('../nethack-c/upstream/src/bones.c', import.meta.url), 'utf8',
    );
    const jsSource = await readFile(
        new URL('../js/bones.js', import.meta.url), 'utf8',
    );
    assert.match(cSource,
        /make_bones:\s*unleash_all\(\);[\s\S]*?if \(Punished\)\s*unpunish\(\)/u);
    assert.match(jsSource,
        /\/\/ make_bones:\s*unleash_all\(state\);[\s\S]*?if \(state\.uball\) await unpunish_async\(state\);/u);
    assert.match(jsSource, /import \{ unleash_all \} from '\.\/apply\.js';/u);
    assert.doesNotMatch(jsSource, /unleash_all\(\) -- no leash logic/u);
});

test('bones restoration completes shop catch-up before mklev returns', async () => {
    const cBones = await readFile(
        new URL('../nethack-c/upstream/src/bones.c', import.meta.url), 'utf8',
    );
    const cMklev = await readFile(
        new URL('../nethack-c/upstream/src/mklev.c', import.meta.url), 'utf8',
    );
    const jsBones = await readFile(
        new URL('../js/bones.js', import.meta.url), 'utf8',
    );
    const jsMklev = await readFile(
        new URL('../js/mklev.js', import.meta.url), 'utf8',
    );
    assert.match(cBones,
        /resetobjs\(svl\.level\.buriedobjlist, TRUE\);\s*fix_shop_damage\(\);/u);
    assert.match(cMklev, /if \(getbones\(\)\)\s*return;/u);
    assert.match(jsBones,
        /resetobjs\(state\.level\?\.objlist, true, state\);[\s\S]*?resetobjs\(state\.level\?\.buriedobjlist, true, state\);\s*\/\/ C ref: bones\.c:731 repairs shop damage after restoring the bones level\.\s*await fix_shop_damage\(state\);/u);
    assert.match(jsMklev, /ok = await loadBones\(state\);/u);
});

test('drop_upon_death awaits container insertion before updating container weight', async () => {
    const cBones = await readFile(
        new URL('../nethack-c/upstream/src/bones.c', import.meta.url), 'utf8',
    );
    const jsBones = await readFile(
        new URL('../js/bones.js', import.meta.url), 'utf8',
    );
    const cStart = cBones.indexOf('\ndrop_upon_death(');
    const cEnd = cBones.indexOf('\nstaticfn boolean\nfixuporacle', cStart);
    const jsStart = jsBones.indexOf('export async function drop_upon_death(');
    const jsEnd = jsBones.indexOf('\nexport ', jsStart + 1);
    assert.ok(cStart >= 0 && cEnd > cStart, 'C drop_upon_death definition is present');
    assert.ok(jsStart >= 0 && jsEnd > jsStart, 'JavaScript drop_upon_death definition is present');
    const cFunction = cBones.slice(cStart, cEnd);
    const jsFunction = jsBones.slice(jsStart, jsEnd);
    assert.match(cFunction,
        /else if \(cont\)\s*\(void\) add_to_container\(cont, otmp\);[\s\S]*?cont->owt = weight\(cont\);/u);
    assert.match(jsFunction,
        /else if \(cont\)\s*\{\s*await add_to_container\(cont, otmp(?:, bonesObjectEnv\(state\))?\);\s*\}[\s\S]*?if \(cont\) cont\.owt = weight\(cont/u);
});

test('ghostly restoration recomputes monster attitude for the new hero', async () => {
    // restore.c:getlev() resets peacefulness after loading a bones level. A
    // dwarf that was peaceful for a lawful dead hero is hostile to this
    // neutral human, and its malign value must follow the new attitude.
    const state = {
        ...rawMonsterGenerationState(),
        level: { monlist: null },
    };
    monst_globals_init(state);
    reset_mvitals(state);
    const dwarf = newMonster({
        data: state.mons[PM_DWARF],
        mnum: PM_DWARF,
        mpeaceful: true,
    });
    state.level.monlist = dwarf;

    await ghostly_getlev_monsters(state);

    assert.equal(dwarf.mpeaceful, false);
    assert.equal(dwarf.malign, Math.abs(dwarf.data.maligntyp));
});

function jsonWithBigInts(value) {
    return JSON.stringify(value, (_key, entry) => typeof entry === 'bigint'
        ? { $bigint: entry.toString() } : entry);
}

test('savebones reveals holes and hides other traps for the next hero',
    async () => {
        await runSegment({
            seed: 12310634,
            datetime: '20910317101200',
            nethackrc: 'OPTIONS=name:BonesTraps,role:Wizard,race:human,'
                + 'gender:female,align:neutral,playmode:debug\n'
                + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,'
                + '!autopickup,!acoustics,!debug_mongen\n',
            moves: '',
        });
        setStorageForTesting(new InMemoryStorage());
        try {
            game.killer = { name: 'died', format: KILLED_BY_AN };
            game.flags.bones = true;
            game.discover = false;
            game.u.uswallow = 0;
            game.u.usteed = null;
            game.uball = null;
            game.u.ugrave_arise = NON_PM;
            game.invent = null;
            for (const slot of ['uarm', 'uarmc', 'uarmh', 'uarms', 'uarmg',
                'uarmf', 'uarmu', 'uleft', 'uright', 'uwep', 'uswapwep',
                'uquiver', 'uamul', 'ublindf', 'uball', 'uchain'])
                game[slot] = null;
            game.u.twoweap = false;
            game.level.traps = [
                { ttyp: HOLE, tx: 10, ty: 10, tseen: true, madeby_u: true },
                { ttyp: PIT, tx: 11, ty: 10, tseen: true, madeby_u: true },
            ];
            assert.ok(can_make_bones(game));

            await savebones(DIED, getnow(game), null, game);

            const path = set_bonesfile_name(game.u.uz, game).file;
            const saved = JSON.parse(vfsReadFile(path));
            assert.deepEqual(saved.traps.map(({ ttyp, tseen, madeby_u }) =>
                ({ ttyp, tseen, madeby_u })), [
                { ttyp: HOLE, tseen: true, madeby_u: 0 },
                { ttyp: PIT, tseen: false, madeby_u: 0 },
            ]);
        } finally {
            setStorageForTesting(null);
        }
    });

// restore.c getlev() (1149-1163), which getbones() calls, pushes each trap
// savetrapchn() wrote onto the front of gf.ftrap, and rest_stairs() adds each
// stairway save_stairs() wrote with stairs.c stairway_add(), which pushes it
// onto gs.stairs, so the next hero's chains are the reverse of the dead
// hero's. No cheap recorded play shows the order: only the tutorial has more
// than one portal, and it makes no bones; the stairway order shows only when
// makemon.c makemon_rnd_goodpos() falls back to the stairs on a level with
// no other free square.
test('getbones keeps the bones level\'s trap and stairway chain order', async () => {
    const source = await readFile(new URL('../nethack-c/upstream/src/restore.c', import.meta.url), 'utf8');
    assert.match(source, /trap->ntrap = gf\.ftrap;\s*gf\.ftrap = trap;/u);
    assert.match(source, /stairway_add\(stway\.sx, stway\.sy, stway\.up, stway\.isladder,/u);
    const stairsSource = await readFile(new URL('../nethack-c/upstream/src/stairs.c', import.meta.url), 'utf8');
    assert.match(stairsSource, /tmp->next = gs\.stairs;\s*gs\.stairs = tmp;/u);
    // f08b2abe getlev() and rest_stairs() then reverse each chain once.
    assert.match(source, /reverse once so the rebuilt chain\s*keeps the order that was saved/u);
    assert.match(source, /reverse once so\s*the restored chain matches the order that was written/u);
    // The seed, date and character are arbitrary; the debug Wizard dies on
    // the first level she is given.
    await runSegment({
        seed: 4471902,
        datetime: '20520824163000',
        nethackrc: 'OPTIONS=name:BonesOrder,role:Wizard,race:elf,'
            + 'gender:male,align:chaotic,playmode:debug\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,'
            + '!autopickup,!acoustics,!debug_mongen\n',
        moves: '',
    });
    setStorageForTesting(new InMemoryStorage());
    try {
        game.killer = { name: 'died', format: KILLED_BY_AN };
        game.flags.bones = true;
        game.discover = false;
        game.u.uswallow = 0;
        game.u.usteed = null;
        game.uball = null;
        game.u.ugrave_arise = NON_PM;
        game.invent = null;
        for (const slot of ['uarm', 'uarmc', 'uarmh', 'uarms', 'uarmg',
            'uarmf', 'uarmu', 'uleft', 'uright', 'uwep', 'uswapwep',
            'uquiver', 'uamul', 'ublindf', 'uball', 'uchain'])
            game[slot] = null;
        game.u.twoweap = false;
        // Two holes, which savebones() keeps seen, at squares chosen only to
        // differ; the chain head is the first entry.
        game.level.traps = [
            { ttyp: HOLE, tx: 10, ty: 10, tseen: true, madeby_u: false },
            { ttyp: HOLE, tx: 12, ty: 10, tseen: true, madeby_u: false },
        ];
        // The first level's up and down stairs, in the dead hero's order.
        const stairSquares = () => {
            const squares = [];
            for (let st = game.stairs; st; st = st.next) squares.push([st.sx, st.sy]);
            return squares;
        };
        const deadHeroStairs = stairSquares();
        assert.equal(deadHeroStairs.length, 2);
        assert.ok(can_make_bones(game));
        await savebones(DIED, getnow(game), null, game);

        assert.equal(await getbones(game), true);
        assert.deepEqual(game.level.traps.map(({ tx, ty }) => [tx, ty]),
            [[10, 10], [12, 10]]);
        assert.deepEqual(stairSquares(), deadHeroStairs);
    } finally {
        setStorageForTesting(null);
    }
});

test('savebones converts a real floor Amulet to its fake cursed bones form', async () => {
    const runner = await runSegment({
        seed: 12310633,
        datetime: '20910317101200',
        nethackrc: 'OPTIONS=name:RevivalSchedule,role:Wizard,race:human,'
            + 'gender:female,align:neutral,playmode:debug\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,'
            + '!autopickup,!acoustics,!debug_mongen\n',
        moves: '',
    });
    const storage = new InMemoryStorage();
    setStorageForTesting(storage);
    try {
        assert.equal(game.wizard, true);
        assert.ok(game.u.uz && Number.isInteger(game.u.uz.dnum)
            && Number.isInteger(game.u.uz.dlevel));
        // end.done initializes svk.killer and fills an unnamed DIED cause
        // from deaths[how] before it reaches savebones.
        game.killer = { name: 'died', format: KILLED_BY_AN };
        game.flags.bones = true;
        game.discover = false;
        game.u.uswallow = 0;
        game.u.usteed = null;
        game.uball = null;
        game.u.ugrave_arise = NON_PM;

        // This is the reviewed pre-save entry snapshot, not a simulation of
        // inventory removal. Preserve initialized role/race intrinsic fields.
        game.invent = null;
        for (const slot of ['uarm', 'uarmc', 'uarmh', 'uarms', 'uarmg',
            'uarmf', 'uarmu', 'uleft', 'uright', 'uwep', 'uswapwep',
            'uquiver', 'uamul', 'ublindf', 'uball', 'uchain'])
            game[slot] = null;
        game.u.twoweap = false;
        for (const property of game.u.uprops) {
            property.extrinsic = 0;
            property.blocked = 0;
        }
        game.u.moreluck = 0;
        assert.equal(game.u.uspellprot ?? 0, 0, 'no active spell protection in the entry snapshot');
        assert.equal(game.u.umonnum, game.urole.mnum, 'retain the initialized human role form');
        assert.equal(game.invent, null);

        // The reviewed snapshot has empty canonical level object/monster
        // owners. Clear their roots and grids together before object creation.
        game.level.monlist = null;
        for (const column of game.level.monsters) column.fill(null);
        game.level.objlist = null;
        for (const column of game.level.objects) column.fill(null);
        game.level.buriedobjlist = null;
        game.level.traps = [];
        assert.equal(game.level.monlist, null);
        assert.ok(can_make_bones(game), 'the actual can_make_bones guards accept this initialized level');

        const x = game.u.ux;
        const y = game.u.uy;
        const amulet = mksobj_at(AMULET_OF_YENDOR, x, y, true, false,
            objectGenerationEnv({ state: game }));
        assert.equal(amulet.where, OBJ_FLOOR);
        assert.equal(amulet.otyp, AMULET_OF_YENDOR);
        assert.equal(amulet.ox, x);
        assert.equal(amulet.oy, y);
        assert.equal(game.level.objects[x][y], amulet);
        assert.equal(game.level.objlist, amulet);
        assert.equal(amulet.nexthere, null);
        // Make the source's curse effect observable independently of the
        // Amulet type while preserving a canonical ordinary floor object.
        bless(amulet, { state: game });
        assert.equal(amulet.blessed, true);
        assert.equal(amulet.cursed, false);

        const path = set_bonesfile_name(game.u.uz, game).file;
        assert.equal(vfsReadFile(path), null, 'private VFS starts without a bones file');
        const snapshot = () => ({
            id: amulet.o_id,
            otyp: amulet.otyp,
            cursed: amulet.cursed,
            blessed: amulet.blessed,
            where: amulet.where,
            ox: amulet.ox,
            oy: amulet.oy,
            inObjlist: game.level.objlist === amulet,
            inSquare: game.level.objects[x][y] === amulet,
            rng: structuredClone(runner.getRngLog()),
            input: {
                queueLength: game.nhDisplay.inputQueueLength,
                waitEpoch: game.nhDisplay.waitEpoch,
                waiting: game.nhDisplay.isWaitingForInput,
            },
            screen: game.nhDisplay.serialize(),
        });
        const before = snapshot();
        const phase = 'before savebones';
        try {
            await savebones(DIED, getnow(game), null, game);
        } catch (error) {
            console.log(`BONES_AMULET_RECEIPT ${jsonWithBigInts({ phase,
                before, error: { name: error?.name, message: error?.message },
                after: snapshot() })}`);
            throw error;
        }
        const savedText = vfsReadFile(path);
        assert.equal(typeof savedText, 'string', 'production savebones wrote the private VFS file');
        const savedData = JSON.parse(savedText);
        const saved = savedData.floorObjects.find(object => object.o_id === amulet.o_id);
        const after = snapshot();
        console.log(`BONES_AMULET_RECEIPT ${jsonWithBigInts({ phase: 'after savebones',
            before, after, saved: saved && { o_id: saved.o_id, otyp: saved.otyp,
                cursed: saved.cursed, blessed: saved.blessed, ox: saved.ox, oy: saved.oy },
            inputExhausted: runner._inputExhausted })}`);
        assert.ok(saved, 'serialized floor list contains the same canonical object ID');
        assert.equal(saved.otyp, FAKE_AMULET_OF_YENDOR,
            'C save normalization converts the real Amulet before serialization');
        assert.equal(saved.cursed, true);
        assert.equal(saved.blessed, false);
        assert.equal(saved.ox, x);
        assert.equal(saved.oy, y);
        assert.equal(amulet.otyp, FAKE_AMULET_OF_YENDOR);
        assert.equal(amulet.cursed, true);
        assert.equal(amulet.blessed, false);
        assert.equal(amulet.where, OBJ_FLOOR);
        assert.equal(game.level.objects[x][y], amulet);
    } finally {
        setStorageForTesting(null);
    }
});

test('savebones removes numeric quest leaders and nemeses before serialization', async () => {
    const runner = await runSegment({
        seed: 2026101804,
        datetime: '20261018071700',
        nethackrc: 'OPTIONS=name:CarnarvonAudit,role:Archeologist,race:human,'
            + 'gender:male,align:lawful,playmode:debug\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,'
            + '!autopickup,!acoustics,!debug_mongen\n',
        moves: '',
    });
    setStorageForTesting(new InMemoryStorage());
    try {
        assert.equal(game.urole?.name?.m, 'Archeologist');
        assert.equal(game.urole?.ldrnum, PM_LORD_CARNARVON);
        assert.equal(game.urace?.noun, 'human');
        assert.equal(game.flags.female, false);
        assert.equal(game.u.ualign.type, 1);
        assert.equal(game.wizard, true);
        assert.ok(game.u.uz && Number.isInteger(game.u.uz.dnum)
            && Number.isInteger(game.u.uz.dlevel));
        game.killer = { name: 'died', format: KILLED_BY_AN };
        game.flags.bones = true;
        game.discover = false;
        game.u.uswallow = 0;
        game.u.usteed = null;
        game.uball = null;
        game.u.ugrave_arise = NON_PM;

        // Reuse the accepted minimal bones-entry snapshot while preserving
        // initialized role/race state; clear list roots and grids together.
        game.invent = null;
        for (const slot of ['uarm', 'uarmc', 'uarmh', 'uarms', 'uarmg',
            'uarmf', 'uarmu', 'uleft', 'uright', 'uwep', 'uswapwep',
            'uquiver', 'uamul', 'ublindf', 'uball', 'uchain'])
            game[slot] = null;
        game.u.twoweap = false;
        for (const property of game.u.uprops) {
            property.extrinsic = 0;
            property.blocked = 0;
        }
        game.u.moreluck = 0;
        game.level.monlist = null;
        for (const column of game.level.monsters) column.fill(null);
        game.level.objlist = null;
        for (const column of game.level.objects) column.fill(null);
        game.level.buriedobjlist = null;
        game.level.traps = [];
        assert.ok(can_make_bones(game));

        const flags = NO_MINVENT | MM_ADJACENTOK | MM_NOMSG;
        const leaderSpecies = game.mons[PM_LORD_CARNARVON];
        const nemesisSpecies = game.mons[PM_MINION_OF_HUHETOTL];
        assert.equal(leaderSpecies?.msound, MS_LEADER);
        assert.equal(nemesisSpecies?.msound, MS_NEMESIS);
        const leader = await makemon_runtime(
            leaderSpecies, game.u.ux, game.u.uy, flags, { state: game },
        );
        const nemesis = await makemon_runtime(
            nemesisSpecies, game.u.ux, game.u.uy, flags, { state: game },
        );
        assert.ok(leader && nemesis);
        assert.equal(leader.minvent, null);
        assert.equal(nemesis.minvent, null);
        assert.equal(game.level.monsters[leader.mx][leader.my], leader);
        assert.equal(game.level.monsters[nemesis.mx][nemesis.my], nemesis);

        // mongone() and dmonsfree() deallocate the removed monsters, which
        // resets their fields, so record what identifies them beforehand.
        const actors = [leader, nemesis].map(monster => ({
            m_id: monster.m_id, mnum: monster.mnum,
            msound: monster.data.msound, mhp: monster.mhp,
            mx: monster.mx, my: monster.my, minvent: monster.minvent,
        }));
        const path = set_bonesfile_name(game.u.uz, game).file;
        assert.equal(vfsReadFile(path), null);
        await savebones(DIED, getnow(game), null, game);
        const savedText = vfsReadFile(path);
        assert.equal(typeof savedText, 'string');
        const saved = JSON.parse(savedText);
        const savedIds = new Set(saved.monsters.map(monster => monster.m_id));
        const state = [savedIds.has(actors[0].m_id), savedIds.has(actors[1].m_id),
            saved.monsters.some(monster => monster.mnum === PM_GHOST)];
        console.log(`BONES_QUEST_FILTER_RECEIPT ${jsonWithBigInts({
            phase: 'after actual savebones', seed: 2026101804,
            datetime: '20261018071700', flags,
            roleLeader: game.urole.ldrnum,
            actors,
            serialized: { path, bytes: savedText.length,
                monsterCount: saved.monsters.length,
                actors: saved.monsters.map(monster => ({
                    m_id: monster.m_id, mnum: monster.mnum,
                    mhp: monster.mhp, mx: monster.mx, my: monster.my,
                })) },
            expected: [false, false, true], observed: state,
            rngCount: runner.getRngLog().length,
            input: { queueLength: game.nhDisplay.inputQueueLength,
                waitEpoch: game.nhDisplay.waitEpoch,
                waiting: game.nhDisplay.isWaitingForInput },
            screen: game.nhDisplay.serialize(),
            inputExhausted: runner._inputExhausted,
        })}`);
        assert.deepEqual(state, [false, false, true],
            'remove both numeric-sound quest actors while retaining savebones ghost');
    } finally {
        setStorageForTesting(null);
    }
});

test('sanitize_name maps bytes as bones.c sanitize_name() does', () => {
    // bones.c:208-219. Plain printable ASCII is kept; a control character
    // (here ESC, 0x1b, and a newline) and DEL (0x7f) become '.'.
    assert.equal(sanitize_name('Gudrun', { iflags: {} }), 'Gudrun');
    assert.equal(sanitize_name('a\x1b[2Jb\nc\x7f', { iflags: {} }), 'a.[2Jb.c.');
    // 'e' with an acute accent is two UTF-8 bytes with the eighth bit set
    // (0xc3 0xa9). The tty port without wc_eight_bit_input turns each into
    // '_'; with it they are kept.
    assert.equal(sanitize_name(utf8Text('caf\u00e9'), { iflags: {} }), 'caf__');
    assert.equal(
        sanitize_name(utf8Text('caf\u00e9'),
            { iflags: { wc_eight_bit_input: true } }),
        utf8Text('caf\u00e9'),
    );
    // 0x9b keeps its eighth bit but its low seven bits are ESC, so it is
    // replaced by '.' whatever the option says (bones.c:210-212). U+00DB is
    // encoded as 0xc3 0x9b; the result's bytes are 0xc3 0x2e.
    assert.deepEqual(
        textBytes(
            sanitize_name(utf8Text('\u00db'),
                { iflags: { wc_eight_bit_input: true } }),
        ),
        [0xc3, 0x2e],
    );
});

test('savebones and the ghostly getlev clear object bypass bits', async () => {
    // bones.c:416 savebones() starts with clear_bypasses(), and restore.c
    // restobjchn():281-282 clears each restored object's bypass bit, bones
    // file or not.
    const cBones = await readFile(
        new URL('../nethack-c/upstream/src/bones.c', import.meta.url), 'utf8',
    );
    assert.match(cBones, /caller has already checked `can_make_bones\(\)' \*\/\s*clear_bypasses\(\);/u);
    const cRestore = await readFile(
        new URL('../nethack-c/upstream/src/restore.c', import.meta.url), 'utf8',
    );
    assert.match(cRestore, /if \(otmp->bypass\)\s*otmp->bypass = 0;\s*if \(!ghostly\)/u);
    // The seed, date and character are arbitrary; the debug Wizard dies on
    // the first level she is given.
    await runSegment({
        seed: 5520417,
        datetime: '20530119081500',
        nethackrc: 'OPTIONS=name:BonesBypass,role:Wizard,race:human,'
            + 'gender:female,align:neutral,playmode:debug\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,'
            + '!autopickup,!acoustics,!debug_mongen\n',
        moves: '',
    });
    const storage = new InMemoryStorage();
    setStorageForTesting(storage);
    try {
        game.killer = { name: 'died', format: KILLED_BY_AN };
        game.flags.bones = true;
        game.discover = false;
        game.u.uswallow = 0;
        game.u.usteed = null;
        game.u.ugrave_arise = NON_PM;
        game.invent = null;
        for (const slot of ['uarm', 'uarmc', 'uarmh', 'uarms', 'uarmg',
            'uarmf', 'uarmu', 'uleft', 'uright', 'uwep', 'uswapwep',
            'uquiver', 'uamul', 'ublindf', 'uball', 'uchain'])
            game[slot] = null;
        game.u.twoweap = false;
        // A floor object left bypassed, as a loop through
        // nxt_unbypassed_obj() would leave it on the turn the hero dies.
        // Two squares east of the hero is only a square other than hers.
        const amulet = mksobj_at(FAKE_AMULET_OF_YENDOR, game.u.ux + 2, game.u.uy,
            true, false, objectGenerationEnv({ state: game }));
        amulet.bypass = true;
        game.context.bypasses = true;
        assert.ok(can_make_bones(game));
        await savebones(DIED, getnow(game), null, game);
        assert.equal(game.context.bypasses, false);

        const path = set_bonesfile_name(game.u.uz, game).file;
        const savedData = JSON.parse(vfsReadFile(path));
        const saved = savedData.floorObjects.find((obj) => obj.o_id === amulet.o_id);
        assert.ok(saved, 'the bones file holds the floor object');
        assert.equal(Boolean(saved.bypass), false);

        // A bones file whose object still carries the bit loses it on load.
        saved.bypass = true;
        assert.equal(vfsWriteFile(path, JSON.stringify(savedData)), true);
        assert.equal(await getbones(game), true);
        let restored = 0;
        for (let obj = game.level.objlist; obj; obj = obj.nobj) {
            if (obj.otyp !== FAKE_AMULET_OF_YENDOR) continue;
            restored += 1;
            assert.equal(Boolean(obj.bypass), false);
        }
        assert.equal(restored, 1);
    } finally {
        setStorageForTesting(null);
    }
});
