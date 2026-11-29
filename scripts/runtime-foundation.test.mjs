import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
    BRCORNER,
    D_CLOSED,
    MAGIC_PORTAL,
    NON_PM,
    PATCHLEVEL,
    VERSION_MAJOR,
    VERSION_MINOR,
    WEB,
    HWALL,
    WM_C_INNER,
    WM_W_LEFT,
    W_NONDIGGABLE,
} from '../js/const.js';
import { engr_at } from '../js/engrave.js';
import { game, resetGame } from '../js/gstate.js';
import { isaac64_init, isaac64_next_uint64 } from '../js/isaac64.js';
import {
    runSegmentStrict as runSegment,
    set_playmode,
    wd_message,
} from '../js/jsmain.js';
import {
    PM_KITTEN,
    PM_LICHEN,
    PM_LITTLE_DOG,
    PM_PONY,
} from '../js/monsters.js';
import { LEATHER_ARMOR, WAN_WISHING } from '../js/objects.js';
import { str2role } from '../js/roles.js';
import {
    cloneIsaacContext,
    createCoreRandom,
    d,
    enableRngLog,
    getRngLog,
    initRng,
    rn1,
    rn2,
    rn2_on_display_rng,
    rnd,
    rnd_on_display_rng,
    rne,
    rnl,
    rnz,
} from '../js/rng.js';
import { vfsWriteFile } from '../js/storage.js';
import { CLR_BRIGHT_BLUE } from '../js/terminal.js';
import { withSerializedGrids } from './terminal-grid-capture.mjs';

async function runWithGridCapture(input) {
    return withSerializedGrids(async () => {
        const session = await runSegment(input);
        return {
            session,
            grids: session.getScreens().map((screen) => JSON.parse(screen)),
        };
    });
}

function sha256(value) {
    return createHash('sha256').update(value).digest('hex');
}

test('cloneIsaacContext requires both ISAAC arrays and copies each one', () => {
    assert.throws(() => cloneIsaacContext(null), /initialized ISAAC context/u);
    assert.throws(
        () => cloneIsaacContext({ m: [] }),
        /initialized ISAAC context/u,
    );
    assert.throws(
        () => cloneIsaacContext({ r: [] }),
        /initialized ISAAC context/u,
    );
    const context = { m: [1n], r: [2n], a: 3n };
    const clone = cloneIsaacContext(context);
    assert.deepEqual(clone, context);
    assert.notEqual(clone.m, context.m);
    assert.notEqual(clone.r, context.r);
});

function gridDigest(grid) {
    // Pin every character, recorder-facing color, and attribute in the 24x80
    // capture without embedding 1,920 cells of fixture prose in this test.
    return sha256(JSON.stringify(grid.map(
        (row) => row.map(({ ch, color, attr }) => [ch, color, attr]),
    )));
}

function rowText(grid, row) {
    return grid[row].map((cell) => cell.ch).join('').trimEnd();
}

function seedBytes(seed) {
    let remaining = BigInt(seed) & 0xFFFFFFFFFFFFFFFFn;
    const bytes = new Uint8Array(8);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number(remaining & 0xFFn);
        remaining >>= 8n;
    }
    return bytes;
}

function rawDraw(ctx, range) {
    return Number(isaac64_next_uint64(ctx) % BigInt(range));
}

test('core and display RNGs start from independent copies of the seed', () => {
    // The non-palindromic bytes catch accidental big-endian seed encoding.
    const seed = 0x0102030405060708n;
    const expectedCore = isaac64_init(seedBytes(seed));
    const expectedDisplay = isaac64_init(seedBytes(seed));

    resetGame();
    initRng(seed);
    enableRngLog();

    // 97 exercises a non-power-of-two modulus; 6 covers display rnd's +1.
    const coreFirst = rawDraw(expectedCore, 97);
    const displayFirst = rawDraw(expectedDisplay, 97);
    const coreSecond = rawDraw(expectedCore, 97);
    assert.equal(rn2(97), coreFirst);
    assert.equal(rn2_on_display_rng(97), displayFirst);
    assert.equal(rnd_on_display_rng(6), rawDraw(expectedDisplay, 6) + 1);
    assert.equal(rn2(97), coreSecond);

    assert.deepEqual(getRngLog(), [
        `rn2(97)=${coreFirst}`,
        `rn2(97)=${coreSecond}`,
    ]);
});

test('d uses raw core draws and logs one aggregate call', () => {
    // Three six-sided dice exercise repeated raw draws and the NdX base term.
    const seed = 0x8877665544332211n;
    const expectedCore = isaac64_init(seedBytes(seed));
    const expectedRoll = 3
        + rawDraw(expectedCore, 6)
        + rawDraw(expectedCore, 6)
        + rawDraw(expectedCore, 6);
    // A distinct prime modulus proves that d() left the core stream at the
    // draw immediately after its three raw die rolls.
    const expectedNext = rawDraw(expectedCore, 17);

    resetGame();
    initRng(seed);
    enableRngLog();

    assert.equal(d(3, 6), expectedRoll);
    assert.equal(rn2(17), expectedNext);
    assert.deepEqual(getRngLog(), [
        `d(3,6)=${expectedRoll}`,
        `rn2(17)=${expectedNext}`,
    ]);
});

test('rnl applies small-range Luck and logs its internal rn2 first', () => {
    // Luck -5 and range 10 exercise division rounded away from zero; NetHack
    // reduces -5 to an adjustment of -2 and uses rn2(39) for the luck check.
    const seed = 0x1020304050607080n;
    const expectedCore = isaac64_init(seedBytes(seed));
    const unadjusted = rawDraw(expectedCore, 10);
    const luckCheck = rawDraw(expectedCore, 39);
    const expected = luckCheck ? Math.min(unadjusted + 2, 9) : unadjusted;

    resetGame();
    game.u = { uluck: -5, moreluck: 0 };
    initRng(seed);
    enableRngLog();

    assert.equal(rnl(10), expected);
    assert.deepEqual(getRngLog(), [
        `rn2(39)=${luckCheck}`,
        `rnl(10)=${expected}`,
    ]);
});

test('cloned and live core RNG wrappers share results and context order', () => {
    const live = { d, rn1, rn2, rnd, rne, rnl, rnz };
    const scenarios = [
        {
            // Level one uses rne()'s fixed five-result cap without Luck.
            seed: 0x0102030405060708n,
            u: { ulevel: 1, uluck: 0, moreluck: 0 },
        },
        {
            // Level 15 reaches the level-derived cap; split positive Luck
            // confirms that both uluck and moreluck feed rnl().
            seed: 0x1122334455667788n,
            u: { ulevel: 15, uluck: 7, moreluck: 3 },
        },
        {
            // Level 30 and negative Luck exercise the other adjustment sign
            // and a cap larger than the fixed low-level value.
            seed: 0x8877665544332211n,
            u: { ulevel: 30, uluck: -7, moreluck: 0 },
        },
    ];
    const calls = [
        // Zero proves the no-draw contract; one consumes a draw with the only
        // legal result; 97 is a non-power-of-two ordinary modulus.
        ['rn2', 0], ['rn2', 1], ['rn2', 97],
        ['rnd', 0], ['rnd', 1], ['rnd', 6],
        // The zero-width rn1 result must be exactly its negative base.
        ['rn1', 0, -3], ['rn1', 1, 7], ['rn1', 13, -4],
        // d(0, 0) is the source-valid zero-dice boundary.
        ['d', 0, 0], ['d', 1, 1], ['d', 3, 6],
        // Zero makes rne reach its level cap without a draw.
        ['rne', 0], ['rne', 1], ['rne', 4],
        // Fifteen is the last small-range Luck divisor; sixteen uses full
        // Luck. Zero must return before either adjustment path.
        ['rnl', 0], ['rnl', 1], ['rnl', 15], ['rnl', 16],
        // rnz still consumes its three-stage draw sequence for zero.
        ['rnz', 0], ['rnz', 1], ['rnz', 100],
    ];

    for (const scenario of scenarios) {
        resetGame();
        game.u = { ...scenario.u };
        initRng(scenario.seed);
        const freshContext = isaac64_init(seedBytes(scenario.seed));
        const fresh = createCoreRandom(
            freshContext,
            { u: { ...scenario.u } },
        );

        for (const [name, ...args] of calls) {
            assert.equal(
                fresh[name](...args),
                live[name](...args),
                `${name} with ${JSON.stringify(args)} at level `
                    + `${scenario.u.ulevel}, Luck `
                    + `${scenario.u.uluck + scenario.u.moreluck}`,
            );
        }
        assert.deepEqual(freshContext, game.coreCtx);
    }
});

test('runSegment preserves datetime and installs the supplied storage', async () => {
    const backing = new Map();
    const storage = {
        getItem(key) { return backing.has(key) ? backing.get(key) : null; },
        setItem(key, value) { backing.set(key, String(value)); },
        removeItem(key) { backing.delete(key); },
        get length() { return backing.size; },
        key(index) { return [...backing.keys()][index] ?? null; },
    };
    // Empty moves make the synthetic segment stop at its first input boundary.
    const datetime = '20401231235958';
    const nhGame = await runSegment({
        // The first six digits echo pi; the value is otherwise an arbitrary
        // seed independent of any development recording.
        seed: 314159,
        datetime,
        // False exercises fresh-recorder metadata plumbing independently of
        // the canonical official-session default.
        recorderIsDst: false,
        nethackrc: 'OPTIONS=name:Runtime,role:Tourist,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,!splash_screen',
        moves: '',
        storage,
    });

    assert.equal(nhGame._datetime, datetime);
    assert.equal(game.fixedDatetime, datetime);
    assert.equal(nhGame._recorderIsDst, false);
    assert.equal(game.recorderIsDst, false);
    assert.equal(vfsWriteFile('/runtime-foundation', 'installed'), true);
    assert.equal(backing.get('vfs:/runtime-foundation'), 'installed');
});

test('runSegment resolves configured random choices without opening selection', async () => {
    // This arbitrary seed exercises role.c's ROLE_RANDOM path. The remaining
    // three choices constrain the draw to source-compatible candidates.
    await runSegment({
        seed: 271828,
        datetime: '20401231235958',
        recorderIsDst: false,
        nethackrc: 'OPTIONS=name:Randomized,role:random,race:human,'
            + 'gender:male,align:neutral,!legacy,!tutorial,!splash_screen,'
            + 'pettype:none',
        moves: '',
        storage: null,
    });

    assert.ok(game.flags.initrole >= 0);
    assert.equal(game.flags.initrace, 0);
    assert.equal(game.flags.initgend, 0);
    assert.equal(game.flags.initalign, 1);
    assert.equal(game.gp.preferred_pet, 'n');
});

test('newgame wires random, fixed-role, and suppressed starting pets', async () => {
    const run = async ({ seed, role, race, gender, align, pettype = '' }) => {
        await runSegment({
            seed,
            datetime: '20401231235958',
            nethackrc: `OPTIONS=name:PetWiring,role:${role},race:${race},`
                + `gender:${gender},align:${align},!legacy,!tutorial,`
                + `!splash_screen${pettype ? `,pettype:${pettype}` : ''}`,
            moves: '',
            storage: null,
        });
        const id = game.context.startingpet_mid;
        let pet = game.level.monlist;
        while (pet && pet.m_id !== id) pet = pet.nmon;
        return pet;
    };

    const randomPet = await run({
        // Arbitrary distinct seeds keep the three source branches independent.
        seed: 582_031,
        role: 'Healer',
        race: 'human',
        gender: 'female',
        align: 'neutral',
    });
    assert.ok([PM_KITTEN, PM_LITTLE_DOG].includes(
        game.context.startingpet_typ,
    ));
    assert.ok(randomPet);
    assert.equal(randomPet.mnum, game.context.startingpet_typ);
    assert.equal(randomPet.mtame, 10);
    assert.equal(game.u.uconduct.pets, 1);

    const fixedPony = await run({
        seed: 582_037,
        role: 'Knight',
        race: 'human',
        gender: 'male',
        align: 'lawful',
    });
    assert.equal(game.context.startingpet_typ, PM_PONY);
    assert.ok(fixedPony);
    assert.equal(fixedPony.mnum, PM_PONY);
    assert.equal(fixedPony.mtame, 10);

    const suppressed = await run({
        seed: 582_043,
        role: 'Wizard',
        race: 'elf',
        gender: 'male',
        align: 'chaotic',
        pettype: 'none',
    });
    assert.equal(game.context.startingpet_typ, NON_PM);
    assert.equal(game.context.startingpet_mid, 0);
    assert.equal(suppressed, null);
    assert.equal(game.u.uconduct.pets, 0);
});

test('runSegment may end at an interactive startup boundary', async () => {
    const input = {
        // This arbitrary square-root-of-two prefix is irrelevant to the
        // no-draw manual path; it keeps the case independent of fixtures.
        seed: 141421,
        datetime: '20401231235958',
        nethackrc: 'OPTIONS=name:Boundary,!legacy,!tutorial,!splash_screen',
        storage: null,
    };
    const question = await runSegment({ ...input, moves: '' });
    assert.deepEqual(question.getCursors(), [[74, 0, 1]]);

    // One 'n' consumes the initial question and stops at the role menu.
    const roleMenu = await runSegment({ ...input, moves: 'n' });
    assert.deepEqual(roleMenu.getCursors(), [
        [74, 0, 1],
        [7, 23, 1],
    ]);
});

test('runSegment carries configuration filters into role selection', async () => {
    const nhGame = await runSegment({
        // This arbitrary e-prefix seed is immaterial to the manual menu path.
        seed: 271828,
        datetime: '20401231235958',
        nethackrc: 'OPTIONS=name:Filtered,!role:Wizard,!legacy,!tutorial,'
            + '!splash_screen',
        // 'n' declines automatic selection and stops at the role menu.
        moves: 'n',
        storage: null,
    });

    const wizard = str2role('Wizard');
    assert.equal(game.roleFilter.roles[wizard], true);
    assert.equal(game.rfilter, game.roleFilter);
    assert.equal(nhGame.getCursors().length, 2);
    const roleMenu = game.nhDisplay.terminal.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    ).join('\n');
    assert.match(roleMenu, /Archeologist/u);
    assert.doesNotMatch(roleMenu, /Wizard/u);
});

test('tty startup ignores the window-port splash option', async () => {
    const nhGame = await runSegment({
        seed: 161803,
        datetime: '20401231235958',
        recorderIsDst: false,
        nethackrc: 'OPTIONS=name:NoSplashBoundary,role:Healer,race:human,'
            + 'gender:male,align:neutral,!legacy,!tutorial',
        moves: '',
        storage: null,
    });

    assert.equal(game.iflags.wc_splash_screen, true);
    assert.equal(nhGame.getScreens().length, 1);
});

test('runSegment reaches the configured legacy introduction boundary', async () => {
    const nhGame = await runSegment({
        // This arbitrary seed exercises the full startup path. The story text
        // is deterministic, but its fresh pager Lua state performs nhlib's
        // two-draw alignment shuffle before displaying the page.
        seed: 223607,
        datetime: '20401231235958',
        nethackrc: 'OPTIONS=name:Legacy,role:Caveman,race:human,'
            + 'gender:female,align:neutral,legacy,!tutorial,!splash_screen',
        moves: '',
    });

    const screen = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    ).join('\n');
    assert.match(screen, /It is written in the Book of Ishtar:/u);
    assert.match(screen, /Your goddess Ishtar seeks to possess/u);
    assert.equal(nhGame.getCursors().length, 1);
});

test('explore notice preserves the welcome boundary before preamble RNG', async () => {
    const input = {
        // This independently chosen seed exercises the complete new-game path;
        // mode messaging itself is deterministic and must not consume draws.
        seed: 9_753_186,
        // An ordinary weekday avoids lunar and Friday messages after startup.
        datetime: '20260129120000',
        nethackrc: 'OPTIONS=name:FreshDiff,role:Healer,race:human,'
            + 'gender:male,align:neutral\n'
            + 'OPTIONS=playmode:explore,!legacy,!tutorial,!splash_screen',
    };
    const pending = await runSegment({ ...input, moves: '' });
    assert.equal(pending.getScreens().length, 1);
    const pendingRows = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    );
    assert.equal(
        pendingRows[0].trimEnd(),
        'Hello FreshDiff, welcome to NetHack!  '
            + 'You are a neutral male human Healer.',
    );
    assert.equal(pendingRows[1].trimEnd(), '--More--');
    // moveloop_preamble() has not run: it sets rndencode to rnd(9000) and
    // seer_turn to rnd(30), both at least 1, over their zero values.
    assert.equal(game.context.rndencode, 0);
    assert.equal(game.context.seer_turn, 0);
    // moveloop() sets in_moveloop (allmain.c), so it holds the zero of
    // allmain.c early_init()'s program_state_init().
    assert.equal(game.program_state.in_moveloop, 0);

    const continued = await runSegment({ ...input, moves: ' ' });
    assert.equal(continued.getScreens().length, 2);
    const commandRows = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    );
    assert.equal(
        commandRows[0].trimEnd(),
        'You are in non-scoring explore/discovery mode.',
    );
    assert.deepEqual(
        continued.getCursors()[1],
        [game.u.ux - 1, game.u.uy + 1, 1],
    );
    assert.deepEqual(
        continued.getRngSlices()[1].map((entry) => (
            entry.replace(/=.*/u, '')
        )),
        ['rnd(9000)', 'rnd(30)'],
    );
    assert.equal(game.program_state.in_moveloop, 1);
});

test('newgame preserves the initial three-line tty refresh at welcome More', async () => {
    const { session, grids } = await runWithGridCapture({
        // Independently chosen startup inputs exercise the explicit bot()
        // call in allmain.c newgame(), after its flush-triggered first pass.
        seed: 1_355_433,
        datetime: '20000110013159',
        nethackrc: 'OPTIONS=name:Closure7,role:Arc,race:Gno,'
            + 'gender:Fem,align:Neu\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,blind,statuslines:3,'
            + 'time,showvers,weaponstatus,armorstatus,terrainstatus\n'
            + 'OPTIONS=hilite_status:condition/blind/red&bold '
            + 'version/always/bright-blue\n',
        moves: '',
    });

    assert.deepEqual(session.getCursors(), [[21, 1, 1]]);
    assert.equal(grids.length, 1);
    assert.equal(
        rowText(grids[0], 23),
        'Dlvl:1 T:1'.padEnd(17) + 'Whip AH Stairs'.padEnd(57) + '5.0.0',
    );
    assert.deepEqual(
        grids[0][23].slice(74, 79).map(({ ch, color, attr }) => (
            [ch, color, attr]
        )),
        [...'5.0.0'].map((ch) => [ch, CLR_BRIGHT_BLUE, 0]),
    );
    assert.equal(
        gridDigest(grids[0]),
        '57a72a187649ee3bb8b77b4e369a681a9f165d5e03b1830bf6a74d0b0cf2764a',
    );
});

test('initial three-line redraw detects an armor-only optional change', async () => {
    const { session, grids } = await runWithGridCapture({
        // This independently chosen Monk starts with armor but weaponstatus is
        // disabled, isolating BL_ARMOR in newgame()'s second tty status pass.
        seed: 8_642_019,
        datetime: '20000110013159',
        nethackrc: 'OPTIONS=name:ArmorOnlyBoundary12345678901234,'
            + 'role:Monk,race:human,gender:male,align:neutral\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,statuslines:3,time,'
            + 'showvers,armorstatus,terrainstatus\n',
        moves: '',
    });

    assert.equal(game.program_state.in_moveloop, 0);
    assert.equal(grids.length, 1);
    assert.equal(rowText(grids[0], 1), 'male human Monk.--More--');
    assert.equal(
        rowText(grids[0], 23),
        'Dlvl:1 T:1 GC Stairs'.padEnd(74) + '5.0.0',
    );
    assert.equal(session.getCursors().length, 1);
});

test('startup accessibility notices preserve complete command-boundary state', async () => {
    const mentionMap = await runWithGridCapture({
        seed: 19,
        datetime: '20000110090000',
        nethackrc: 'OPTIONS=name:Named,role:Healer,race:human,'
            + 'gender:male,align:neutral,dogname:Fido\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,'
            + 'mention_map,spot_monsters\n',
        moves: '   ',
    });
    assert.deepEqual(
        mentionMap.grids.map((grid) => rowText(grid, 0)),
        [
            'Hello Named, welcome to NetHack!  '
                + 'You are a neutral male human Healer.--More--',
            'You are in a rectangular 7 by 3 room.  '
                + '(2north,3west): doorway.--More--',
            '(2north,1west): sink.  '
                + '(northwest): tame little dog called Fido.--More--',
            '(3west): doorway.  (1south,2west): closed door.',
        ],
    );
    assert.deepEqual(
        mentionMap.grids.map(gridDigest),
        [
            '9ac872ea96029e604e7f9bec93836897ca2a27a8679a1e2acc37eafc7840b699',
            '703c3a041f047d162db175353d96bfe4eeb48c4b97c23c074b8ff04db13e3e44',
            '52c1b0f93647ca47c734ef764cc7b44fce15efba4047d12ec2532caa979364db',
            'c44b074746620086c9e3c02421b3b5960bcab53d61245f3a8875f6368f7a3653',
        ],
    );
    assert.deepEqual(mentionMap.session.getCursors(), [
        [78, 0, 1], [71, 0, 1], [72, 0, 1], [25, 6, 1],
    ]);
    assert.deepEqual(
        mentionMap.session.getRngSlices().map((slice) => [
            slice.length, sha256(slice.join('\n')),
        ]),
        [
            [2713, 'cc6c514f17e1eadba10b19fcc1843ac3701fc767b2bbe4fe8d327bc83646ae03'],
            [0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
            [0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
            [2, '55184f9159866256ba9694b4fb630440b6dd61924d29ce37a7d95c91bd628eb3'],
        ],
    );
    assert.equal(
        game.a11y.mon_notices_blocked,
        0,
        'newgame re-enables notices only after the welcome boundary',
    );
    assert.deepEqual(
        game._glyphUpdateNotices ?? [],
        [],
        'the protected pre-welcome redraw does not leak deferred notices',
    );

    const spotMonsters = await runWithGridCapture({
        seed: 103,
        datetime: '20000110090000',
        nethackrc: 'OPTIONS=name:Spot,role:Healer,race:human,'
            + 'gender:male,align:neutral\n'
            + 'OPTIONS=!legacy,!tutorial,!splash_screen,spot_monsters\n',
        moves: ' ',
    });
    assert.deepEqual(
        spotMonsters.grids.map((grid) => rowText(grid, 0)),
        [
            'Hello Spot, welcome to NetHack!  '
                + 'You are a neutral male human Healer.--More--',
            'You see your little dog.  You see a kobold zombie.',
        ],
    );
    assert.deepEqual(spotMonsters.grids.map(gridDigest), [
        'e437b6c1c42d1dc2df0c45adbfb3bf0a4438df9c6df4033452eeae1f334e0d20',
        '7ab76ed268ae0b5f825f0ab743be7d0a856b2b6ca080df3c4fbeff3b3a7eae65',
    ]);
    assert.deepEqual(spotMonsters.session.getCursors(), [
        [77, 0, 1], [57, 4, 1],
    ]);
    assert.deepEqual(
        spotMonsters.session.getRngSlices().map((slice) => [
            slice.length, sha256(slice.join('\n')),
        ]),
        [
            [2427, '901f1e530cdd65a5947396ca4cede881987e44101ad96ee3b8764b202173fc34'],
            [2, 'e83fc4d48b2347dc71e2b45a245eff6f12db842956dcf6830423e996bda8c75c'],
        ],
    );
});

test('startup accessibility notices use configured non-default coordinates', async () => {
    const cases = [
        {
            mode: 'map',
            rows: [
                'Hello Named, welcome to NetHack!  '
                    + 'You are a neutral male human Healer.--More--',
                'You are in a rectangular 7 by 3 room.  '
                    + '<23,3>: doorway.  <25,3>: sink.--More--',
                '<25,4>: tame little dog called Fido.  '
                    + '<23,5>: doorway.--More--',
                '<24,6>: closed door.',
            ],
            digests: [
                '9ac872ea96029e604e7f9bec93836897ca2a27a8679a1e2acc37eafc7840b699',
                '1e741e020255cbcf1598b94dfe7fff1c232735930781b276dde1eeab1981df9f',
                '9432a78dee9d548d6c551e46be842ba5694eeddb079206c9c84765798313be0d',
                '7c62eafe812d691bad143b5602616e01551bb1bd56b326b78c0ee4a70717218e',
            ],
        },
        {
            mode: 'screen',
            rows: [
                'Hello Named, welcome to NetHack!  '
                    + 'You are a neutral male human Healer.--More--',
                'You are in a rectangular 7 by 3 room.  '
                    + '[05,23]: doorway.--More--',
                '[05,25]: sink.  [06,25]: tame little dog called Fido.--More--',
                '[07,23]: doorway.  [08,24]: closed door.',
            ],
            digests: [
                '9ac872ea96029e604e7f9bec93836897ca2a27a8679a1e2acc37eafc7840b699',
                '37a3d8ac588cb765a407f36bdbc213cf517aeadf7cc079531d1769a71a9e5881',
                '31476f1a7ffe6e4bd7e73f8a5bca3c7c7e6b6091ad475e4c2e9ebaedd12056b4',
                '4d12e00e343dd0d1db0b0d6dd056a052281be5ac81da50c4c88d52f59a1b2ab2',
            ],
        },
    ];

    for (const expected of cases) {
        const result = await runWithGridCapture({
            // Reuse one fresh seed so only the coordinate presentation varies.
            seed: 19,
            datetime: '20000110090000',
            nethackrc: 'OPTIONS=name:Named,role:Healer,race:human,'
                + 'gender:male,align:neutral,dogname:Fido\n'
                + 'OPTIONS=!legacy,!tutorial,!splash_screen,mention_map:01,'
                + `spot_monsters,whatis_coord:${expected.mode}\n`,
            moves: '   ',
        });
        assert.deepEqual(
            result.grids.map((grid) => rowText(grid, 0)),
            expected.rows,
            expected.mode,
        );
        assert.deepEqual(
            result.grids.map(gridDigest),
            expected.digests,
            `${expected.mode} complete grids and attributes`,
        );
    }
});

test('wd_message preserves denied-mode message and cleanup order', async () => {
    const messages = [];
    const pline = async (message) => messages.push(message);
    const deniedWizard = {
        wizard: true,
        discover: true,
        flags: { debug: true, explore: true },
        iflags: { wiz_error_flag: true },
        sysopt: { wizards: 'root games admin' },
    };
    await wd_message(deniedWizard, { pline });
    assert.deepEqual(messages, [
        'Only users root, games, or admin may access debug (wizard) mode.',
        'Entering explore/discovery mode instead.',
    ]);
    assert.equal(deniedWizard.wizard, false);
    assert.equal(deniedWizard.flags.debug, false);
    assert.equal(deniedWizard.discover, true);

    messages.length = 0;
    const deniedExplore = {
        discover: true,
        flags: { explore: true },
        iflags: { explore_error_flag: true, deferred_X: true },
    };
    await wd_message(deniedExplore, { pline });
    assert.deepEqual(messages, ['You cannot access explore mode.']);
    assert.equal(deniedExplore.discover, false);
    assert.equal(deniedExplore.flags.explore, false);
    assert.equal(deniedExplore.iflags.deferred_X, false);

    messages.length = 0;
    const deniedBoth = {
        // set_playmode() has already cleared both denied modes before the
        // port-specific wd_message() reporting hook runs.
        wizard: false,
        discover: false,
        flags: { debug: false, explore: false },
        iflags: {
            wiz_error_flag: true,
            explore_error_flag: true,
            deferred_X: false,
        },
        sysopt: { wizards: '' },
    };
    await wd_message(deniedBoth, { pline });
    assert.deepEqual(messages, [
        'You cannot access debug (wizard) mode.',
    ]);
    assert.equal(deniedBoth.wizard, false);
    assert.equal(deniedBoth.flags.debug, false);
    // unixmain.c's wiz_error branch suppresses the fallback notice and the
    // redundant explore-error cleanup; the earlier denial remains in force.
    assert.equal(deniedBoth.discover, false);
    assert.equal(deniedBoth.flags.explore, false);
    assert.equal(deniedBoth.iflags.deferred_X, false);
});

test('set_playmode applies recorder authorization before new-game state', () => {
    // No loginName means state.loginName, else RECORDER_ACCOUNT. The Phase II
    // recorder's sysconf has WIZARDS=* (nethack-c/build-recorder.sh), so
    // js/jsmain.js's sysopt.wizards is '*' and every account, a Phase II
    // launch's unix_username among them, may enter debug mode.
    const authorized = {
        plname: 'FreshDiff',
        flags: { debug: true, explore: false },
        iflags: {},
        gp: {},
    };
    set_playmode(authorized);
    assert.equal(authorized.wizard, true);
    assert.equal(authorized.discover, false);
    assert.equal(authorized.plname, 'wizard');
    // options.c:set_playmode() sets plnamelen from the new plname; the
    // unixmain.c caller then overwrites it with 0.
    assert.equal(authorized.gp.plnamelen, 6);
    assert.equal(authorized.iflags.wiz_error_flag, undefined);
    assert.deepEqual(authorized.sysopt, {
        livelog: 0,
        wizards: '*',
        // The recorder's linux-minimal hints omit SYSCF, so cnf_line_WIZARDS()
        // never runs and fmtd_wizard_list stays unset.
        explorers: '*',
        // sys/unix/sysconf GENERICUSERS, which role.c plnamesuffix() reads.
        genericusers: 'play player game games nethack nethacker ec2-user',
    });

    // Any account passes WIZARDS=*, a launch's unix_username included.
    const anyAccount = {
        plname: 'FreshDiff',
        loginName: 'nobody',
        flags: { debug: true, explore: false },
        iflags: {},
        gp: {},
    };
    set_playmode(anyAccount);
    assert.equal(anyAccount.wizard, true);
    assert.equal(anyAccount.plname, 'wizard');

    // An account outside a sysconf WIZARDS list falls through to explore mode.
    // The list 'root games' is upstream sys/unix/sysconf's own, before the
    // recorder build edits it.
    const denied = {
        plname: 'FreshDiff',
        flags: { debug: true, explore: false },
        iflags: {},
        gp: {},
        sysopt: { wizards: 'root games' },
    };
    set_playmode(denied, { loginName: 'nobody' });
    assert.equal(denied.wizard, false);
    assert.equal(denied.discover, true);
    assert.deepEqual(denied.flags, { debug: false, explore: true });
    assert.equal(denied.iflags.wiz_error_flag, true);
    assert.equal(denied.iflags.deferred_X, false);
    assert.equal(denied.plname, 'FreshDiff');

    // '' stands for check_user_string() finding an empty pw_name, which
    // unixmain.c:709 rejects before it scans the option string. The port
    // reproduces that with `if (!username) return false;`, which only a
    // nullish-coalescing default preserves: `||` would substitute
    // RECORDER_ACCOUNT and grant wizard mode instead.
    const nameless = {
        plname: 'FreshDiff',
        flags: { debug: true, explore: false },
        iflags: {},
        gp: {},
        sysopt: { wizards: 'root games' },
    };
    set_playmode(nameless, { loginName: '' });
    assert.equal(nameless.wizard, false);
    assert.equal(nameless.iflags.wiz_error_flag, true);
    assert.equal(nameless.plname, 'FreshDiff');
    // sysopt.explorers is '*', and check_user_string() returns TRUE on that
    // leading '*' before it ever looks at pw_name, so explore mode still opens.
    assert.equal(nameless.discover, true);
});

test('debug mode is authorized and diverges from explore mode', async () => {
    const runMode = async (mode) => {
        const session = await runSegment({
            seed: 9_753_186,
            datetime: '20260129120000',
            nethackrc: 'OPTIONS=name:ModeTiming,role:Healer,race:human,'
                + 'gender:male,align:neutral\n'
                + `OPTIONS=playmode:${mode},!legacy,!tutorial,!splash_screen`,
            moves: '',
            storage: null,
        });
        const inventory = [];
        for (let object = game.invent; object; object = object.nobj) {
            inventory.push([object.otyp, object.quan]);
        }
        return {
            inventory,
            rng: [...session.getRngLog()],
            plname: game.plname,
            plnamelen: game.gp.plnamelen,
            discover: game.discover,
            wizard: game.wizard,
            flags: {
                debug: game.flags.debug,
                explore: game.flags.explore,
            },
            wizError: Boolean(game.iflags.wiz_error_flag),
        };
    };

    const explore = await runMode('explore');
    const debug = await runMode('debug');

    // u_init.c:u_init() adds the wand of wishing on `if (discover)` alone, so
    // authorized wizard mode does not receive one.  Before authorization
    // worked, playmode:debug fell through to explore and wrongly got it.
    assert.equal(explore.inventory.some(([otyp]) => otyp === WAN_WISHING), true);
    assert.equal(debug.inventory.some(([otyp]) => otyp === WAN_WISHING), false);

    assert.deepEqual(
        {
            discover: debug.discover,
            wizard: debug.wizard,
            flags: debug.flags,
            wizError: debug.wizError,
        },
        {
            discover: false,
            wizard: true,
            flags: { debug: true, explore: false },
            wizError: false,
        },
    );

    // set_playmode() renames the hero and sets plnamelen to 6 beside the new
    // name; unixmain.c:195 then overwrites it with 0, which js/jsmain.js
    // reproduces after its set_playmode() call. Nothing else observes the
    // value, so this end-to-end read is the only check that the overwrite
    // still happens and still happens second.
    assert.equal(debug.plname, 'wizard');
    assert.equal(debug.plnamelen, 0);

    // Two `!wizard` short-circuits in dungeon.c skip a random-number call that
    // explore mode makes: the per-dungeon chance test in
    // init_dungeon_dungeons() (dungeon.c:1022) and the per-level chance test
    // in init_level() (dungeon.c:572). Both draw rn2(100), and both are the
    // only rn2(100) calls made while the dungeon description is read.
    const isChanceDraw = (call) => String(call).startsWith('rn2(100)');

    // The first call the two runs disagree on must be that first skipped
    // draw, so it is explore's first rn2(100) and debug makes something else
    // at the same index. A regression that lets wizard mode take the draws
    // moves the divergence later; one that shifts any earlier startup call
    // moves it earlier.
    const divergence = debug.rng.findIndex(
        (call, index) => call !== explore.rng[index],
    );
    assert.equal(divergence, explore.rng.findIndex(isChanceDraw));
    assert.equal(isChanceDraw(explore.rng[divergence]), true);
    assert.equal(isChanceDraw(debug.rng[divergence]), false);

    // Count the skipped draws over the window the dungeon description owns.
    // init_dungeon() ends with init_castle_tune(), whose five `'A' + rn2(7)`
    // draws (dungeon.c:1111-1116) are the first run of five consecutive rn2(7)
    // calls in either log, so they mark the end of that window.
    const castleTune = (log) => log.findIndex(
        (call, index) => [0, 1, 2, 3, 4].every(
            (offset) => String(log[index + offset]).startsWith('rn2(7)'),
        ),
    );
    const chanceDrawsBeforeTune = (log) =>
        log.slice(0, castleTune(log)).filter(isChanceDraw).length;
    // dat/dungeon.lua describes 9 dungeon entries and 37 level entries, and C
    // draws once per entry whatever the stored chance is: the comparison
    // `chance <= rn2(100)` consumes the draw before it can reject anything.
    assert.equal(chanceDrawsBeforeTune(explore.rng), 9 + 37);
    // Wizard mode short-circuits every one of them.
    assert.equal(chanceDrawsBeforeTune(debug.rng), 0);

    // The wand of wishing above, not the skipped draws, is what makes the
    // debug log the shorter of the two, so this only records the direction.
    assert.equal(debug.rng.length < explore.rng.length, true);
});

test('runSegment shows welcome More before an unset tutorial query', async () => {
    const input = {
        // This arbitrary seed is independent of development recordings; the
        // boundary under test itself consumes no random values.
        seed: 730201,
        datetime: '20440517091327',
        nethackrc: 'OPTIONS=name:TutorialNo,role:Healer,race:human,'
            + 'gender:male,align:neutral,!legacy,!splash_screen',
    };
    const welcome = await runSegment({ ...input, moves: '' });
    assert.deepEqual(welcome.getCursors(), [[8, 1, 1]]);
    let screen = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    ).join('\n');
    assert.match(screen, /Hello TutorialNo,/u);
    assert.match(screen, /--More--/u);

    // Space dismisses More, then 'n' declines the tutorial.  The final
    // boundary is the ordinary first command prompt.
    const declined = await runSegment({ ...input, moves: ' n' });
    assert.equal(declined.getCursors().length, 3);
    screen = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    ).join('\n');
    assert.doesNotMatch(screen, /Do you want a tutorial\?/u);
});

test('configured tutorial choices skip the query or reach its first command', async () => {
    const common = 'OPTIONS=name:TutorialConfigured,role:Healer,race:human,'
        + 'gender:male,align:neutral,!legacy,!splash_screen,';
    const skipped = await runSegment({
        seed: 730202,
        datetime: '20440517091328',
        nethackrc: `${common}!tutorial`,
        moves: '',
    });
    assert.equal(skipped.getCursors().length, 1);
    const screen = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join(''),
    ).join('\n');
    assert.doesNotMatch(screen, /Do you want a tutorial\?/u);

    const captured = await runWithGridCapture({
        seed: 730203,
        datetime: '20440517091329',
        nethackrc: `${common}tutorial`,
        // Dismiss the wrapped welcome, tutorial-arrival message, and both
        // source read_engr_at() messages to reach the command boundary.
        moves: '    ',
    });
    const { session: entered, grids } = captured;
    assert.deepEqual(entered.getCursors(), [
        [15, 1, 1],
        [30, 0, 1],
        [48, 0, 1],
        [45, 0, 1],
        [11, 7, 1],
    ]);
    const rows = game.nhDisplay.grid.map(
        (row) => row.map((cell) => cell.ch).join('').trimEnd(),
    );
    assert.equal(rows[0], '');
    assert.equal(rows[7][11], '@');
    assert.match(rows.at(-1), /^Tutorial:1 \$:0 .* AC:10 /u);
    assert.deepEqual(game.u.uz, { dnum: game.tutorial_dnum, dlevel: 1 });
    assert.deepEqual([game.u.ux, game.u.uy], [12, 6]);
    assert.equal(game.invent, null);
    assert.ok(game.gmst_invent);
    assert.equal(game.gmst_stored, true);
    assert.equal(game.iflags.nofollowers, false);
    assert.ok(game.svs.spl_book.every(
        (spell) => Object.values(spell).every((value) => value === 0),
    ));

    assert.deepEqual(grids.map(gridDigest), [
        'f85f3056939cc4b6fbfa7f079cfc9b254e414aca7affcb565acebccccfa13eef',
        'd0b80d7e7f5bb41354c16e48e45628c82bc18007d7f2bd55f0aede6ce3b71aa8',
        '83049d228a7de6aa67a58f1588008e8fc315f67a8ce96c4d14c26ee004d1bb86',
        'e5260fb9422028139a8b9a3f801ec04983c3b38490a746d2316a017aed06e0ec',
        '0489254e553448e627bc2b8ff317e0721a676b526378821bdf19a90959f600b1',
    ]);
    assert.deepEqual(
        entered.getRngSlices().map((slice) => [
            slice.length, sha256(slice.join('\n')),
        ]),
        [
            [6439, '3ade0b11423715bedcd8f415fa19d7db5e547da72d2a5cd7d515f9bb5744c7e8'],
            [192, 'ac2afbd981bd9fbdc6b74aa1edd8dcc77b10163a56618eaca50cabb5f00a1606'],
            [0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
            [0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
            [0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
        ],
    );

    // C ref: sp_lev.c sp_level_coder_init() / lspo_level_flags(). Level
    // flags persist on state.level.flags; coder-only fields like allow_flips
    // are freed with the coder after level generation (C: Free(gc.coder)).
    assert.deepEqual(
        {
            maze: game.level.flags.is_maze_lev,
            randomMonsters: game.level.flags.rndmongen,
            deathDrops: game.level.flags.deathdrops,
            autoSearch: game.level.flags.noautosearch,
        },
        {
            maze: true,
            randomMonsters: false,
            deathDrops: false,
            autoSearch: true,
        },
    );
    assert.deepEqual(game.dndest, {
        lx: 12, ly: 6, hx: 12, hy: 6,
        nlx: -1, nly: -1, nhx: -1, nhy: -1,
    });
    assert.deepEqual(game.updest, game.dndest);
    assert.deepEqual(
        [game.xstart, game.ystart, game.xsize, game.ysize],
        [0, 0, 75, 18],
    );

    const corner = game.level.at(4, 4);
    assert.equal(corner.typ, BRCORNER);
    assert.equal(
        corner.flags,
        W_NONDIGGABLE | WM_C_INNER,
        'level finalization applies both non-diggability and wall angles',
    );
    assert.equal(corner.lit, true);
    // dat/tut-1.lua row 3 reaches map column 74; this catches using the
    // ordinary COLNO-1 bound while finalizing the wider special-level map.
    const farRightWall = game.level.at(74, 3);
    assert.deepEqual(
        { typ: farRightWall.typ, wallInfo: farRightWall.flags },
        { typ: HWALL, wallInfo: W_NONDIGGABLE | WM_W_LEFT },
    );
    assert.equal(game.level.at(34, 12).lit, false);
    assert.equal(game.level.at(56, 5).lit, false);
    assert.deepEqual(
        {
            mask: game.level.at(5, 9).flags,
            horizontal: game.level.at(5, 9).horizontal,
        },
        { mask: D_CLOSED, horizontal: true },
    );
    assert.ok(game.level.traps.some(
        (trap) => trap.tx === 7 && trap.ty === 7
            && trap.ttyp === MAGIC_PORTAL && trap.tseen,
    ));
    assert.ok(game.level.traps.some(
        (trap) => trap.tx === 18 && trap.ty === 19
            && trap.ttyp === WEB && !trap.tseen,
    ));

    const objects = [];
    for (let object = game.level.objlist; object; object = object.nobj)
        objects.push([object.otyp, object.ox, object.oy]);
    assert.ok(objects.some(
        ([otyp, x, y]) => otyp === LEATHER_ARMOR && x === 22 && y === 17,
    ));
    const lichen = game.level.monlist;
    let tutorialLichen = lichen;
    while (tutorialLichen && tutorialLichen.mnum !== PM_LICHEN)
        tutorialLichen = tutorialLichen.nmon;
    assert.deepEqual(
        [tutorialLichen?.mx, tutorialLichen?.my],
        [26, 18],
        'deferred object and monster adapters apply the nonzero origin once',
    );
    assert.deepEqual(
        [game.stairs.sx, game.stairs.sy, game.stairs.up],
        [61, 13, false],
    );
});

test('tutorial movement text follows number-pad and gameplay bindings', async () => {
    const character = 'OPTIONS=name:TutorialKeys,role:Healer,race:human,'
        + 'gender:male,align:neutral\n';
    const cases = [
        {
            seed: 730205,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen,number_pad',
            expected: 'Move around with 4 2 8 6',
        },
        {
            seed: 730206,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen\n'
                + 'BINDINGS=h:nothing,a:movewest',
            expected: 'Move around with a j k l',
        },
        {
            seed: 730207,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen\n'
                + 'BINDINGS=a:movewest',
            expected: 'Move around with h j k l',
        },
        {
            seed: 730208,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen\n'
                + 'BINDINGS=b:movewest',
            expected: 'Move around with b j k l',
        },
        {
            seed: 730209,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen,number_pad:3',
            expected: 'Move around with 4 8 2 6',
            expectedDiagonal: 'Move diagonally with 7 3 9 1',
        },
        {
            seed: 730210,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen,number_pad:-1',
            expected: 'Move around with h j k l',
            expectedDiagonal: 'Move diagonally with b u n z',
        },
        {
            seed: 730211,
            config: 'OPTIONS=tutorial,!legacy,!splash_screen\n'
                + 'BINDINGS=X:nothing',
            expected: 'Move around with h j k l',
            expectedTwoWeapon: "Use 'M-2' to use two weapons at once",
        },
    ];

    for (const {
        seed,
        config,
        expected,
        expectedDiagonal,
        expectedTwoWeapon,
    } of cases) {
        await runSegment({
            seed,
            datetime: '20440517091330',
            nethackrc: character + config,
            moves: '    ',
        });
        assert.equal(engr_at(12, 6, game)?.engr_txt[0], expected);
        if (expectedDiagonal) {
            assert.equal(
                engr_at(8, 5, game)?.engr_txt[0],
                expectedDiagonal,
            );
        }
        if (expectedTwoWeapon) {
            assert.equal(
                engr_at(46, 14, game)?.engr_txt[0],
                expectedTwoWeapon,
            );
        }
    }
});

test('an unbound byte answers its diagnostic after a More dismissal',
    async () => {
    const nhGame = await runSegment({
        // The long name forces welcome() through More, which the first Space
        // dismisses. With rest_on_space disabled, Space is bound to no
        // command, so the second one reaches cmd.c rhack()'s bad-command path
        // rather than resting. A fresh recording of these exact inputs matches
        // C call for call across all three screens.
        seed: 730204,
        datetime: '20260129120000',
        nethackrc: 'OPTIONS=name:MessageRetention,role:Tourist,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,!splash_screen,'
            + '!rest_on_space',
        moves: '  ',
    });
    const topline = game.nhDisplay.grid[0]
        .map((cell) => cell.ch).join('').trimEnd();

    assert.equal(nhGame.getScreens().length, 3);
    assert.equal(topline, "Unknown command ' '.");
    assert.equal(game._commandDispatchCount, 1);
    assert.equal(game.context.pendingCommand, undefined);
    // The command took no time, so the turn counter stays at its first value.
    assert.equal(game.context.move, 0);
    assert.equal(game.moves, 1);
});

test('version constants match the pinned NetHack release', () => {
    assert.deepEqual(
        [VERSION_MAJOR, VERSION_MINOR, PATCHLEVEL],
        [5, 0, 0],
    );
});
