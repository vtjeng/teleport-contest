import assert from 'node:assert/strict';
import { acknowledgeTopline } from './acknowledge-topline.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';


import {
    ARROW_TRAP,
    BEAR_TRAP,
    BLINDED,
    BUFSZ,
    COULD_SEE,
    CQ_CANNED,
    DART_TRAP,
    D_BROKEN,
    DB_ICE,
    DB_LAVA,
    DB_MOAT,
    D_TRAPPED,
    DOOR,
    DRAWBRIDGE_UP,
    ECMD_OK,
    GRAVE,
    GPCOORDS_NONE,
    GPCOORDS_MAP,
    GPCOORDS_SCREEN,
    GPCOORDS_COMPASS,
    GPCOORDS_COMFULL,
    HALLUC,
    HALLUC_RES,
    HEADSTONE,
    IN_SIGHT,
    INVIS,
    ICE,
    LAVAPOOL,
    LAVAWALL,
    MOAT,
    MONSEEN_TELEPAT,
    OBJ_FLOOR,
    POOL,
    TRAPPED_CHEST,
    TRAPPED_DOOR,
    TRAPNUM,
    TIP_GETPOS,
    TELEPAT,
    SEE_INVIS,
    TT_BURIEDBALL,
    WATER,
    LAST_PROP,
    MHID_PREFIX,
    MHID_ARTICLE,
    MHID_REGION,
} from '../js/const.js';
import { cmdq_add_key } from '../js/cmd.js';
import { GETPOS_TIP_LINES, handle_tip } from '../js/hack.js';
import { trapped_chest_at } from '../js/detect.js';
import { GameMap } from '../js/game.js';
import {
    getpos,
    getpos_getvalids_selection,
    LOOK_ONCE,
    LOOK_QUICK,
    LOOK_TRADITIONAL,
    LOOK_VERBOSE,
    truncate_to_map,
} from '../js/getpos.js';
import { game } from '../js/gstate.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { parseNethackrc } from '../js/options.js';
import { encglyph } from '../js/windows.js';
import { cloneIsaacContext, initRng } from '../js/rng.js';
import {
    NO_GLYPH,
    cmap_to_glyph,
    glyph_at,
    glyph_is_monster,
    glyph_is_trap,
    glyph_to_trap,
    map_glyphinfo,
    statue_to_glyph,
    trap_to_glyph,
    glyph_buffer_at,
    tty_map_cell_at,
} from '../js/display.js';
import {
    GLYPH_BODY_OFF,
    GLYPH_DETECT_FEM_OFF,
    GLYPH_DETECT_MALE_OFF,
    GLYPH_INVIS_OFF,
    GLYPH_NOTHING_OFF,
    GLYPH_WARNING_OFF,
    GLYPH_MON_FEM_OFF,
    GLYPH_MON_MALE_OFF,
    GLYPH_PET_FEM_OFF,
    GLYPH_PET_MALE_OFF,
    GLYPH_RIDDEN_FEM_OFF,
    GLYPH_RIDDEN_MALE_OFF,
} from '../js/glyph_offsets.js';
import {
    NUMMONS,
    PM_HILL_ORC,
    PM_SAMURAI,
    PM_PLAINS_CENTAUR,
    monst_globals_init,
} from '../js/monsters.js';
import {
    BALL_CLASS,
    CHEST,
    HEAVY_IRON_BALL,
    POT_WATER,
    ROCK_CLASS,
    STATUE,
    objects_globals_init,
} from '../js/objects.js';
import { init_objects } from '../js/o_init.js';
import { newObject } from '../js/mkobj.js';
import { newMonster } from '../js/monst.js';
import {
    do_screen_description,
    append_str,
    add_quoted_engraving,
    do_look,
    do_supplemental_info,
    doquickwhatis,
    look_all,
    look_engrs,
    look_traps,
    look_region_nearby,
    lookat,
    mhidden_description,
    self_lookat,
    trap_description,
    waterbody_name,
    whatisMenuItems,
} from '../js/pager.js';

test('pager append_str keeps C substring and BUFSZ boundary semantics', () => {
    const prefix = 'x'.repeat(BUFSZ - 2);
    assert.equal(append_str(prefix, 'stone'), `${prefix} `);
    assert.equal(append_str('Stone', 'stone'), 'Stone');
});
import {
    S_brupstair,
    S_cloud,
    S_corr,
    S_darkroom,
    S_dnstair,
    S_fountain,
    S_ndoor,
    S_room,
    S_sink,
    S_stone,
    S_tree,
    S_vwall,
    initialize_symbols_from_options,
} from '../js/symbols.js';
import {
    NEXT_COMMAND,
    MORE_KEYS,
    TRADITIONAL_PICK,
    WHATIS_COMMAND,
    WHATIS_MAP_CHOICE,
    WHATIS_SETUP,
    loadWhatisMapHeroRecipe,
} from './run-whatis-map-getpos-hero.mjs';
import {
    loadWhatisMapCursorTerrainRecipe,
} from './run-whatis-map-cursor-terrain.mjs';
import {
    CARRIED_QUARTERSTAFF_MOVES,
    TYPED_FOUNTAIN_MOVES,
    loadWhatisTypedInventoryRecipe,
} from './run-whatis-typed-inventory-lookup.mjs';
import {
    MONSTER_OBJECT_LIST_MOVES,
    loadWhatisMonsterObjectListRecipe,
} from './run-whatis-monster-object-lists.mjs';
import {
    EMPTY_TRAP_LIST_MOVES,
    TRAP_ENGRAVING_LIST_MOVES,
    loadWhatisTrapEngravingListRecipe,
} from './run-whatis-trap-engraving-lists.mjs';
import { withSerializedGrids } from './terminal-grid-capture.mjs';
import { howmonseen } from '../js/vision.js';
import { worm_known } from '../js/worm.js';
import { lastseentyp_grid } from '../js/dungeon.js';
import { withScreenBuffers } from './screen-buffer-fixture.mjs';

test('getpos valid selection follows the C x-then-y traversal', async () => {
    // getpos.c:102-115 visits x from 1 through COLNO - 1, with y from 0
    // through ROWNO - 1 nested inside it.  The callback is asynchronous in
    // JavaScript because production jump validation awaits walk_path().
    const visited = [];
    const selected = await getpos_getvalids_selection(async (x, y) => {
        if (visited.length < 4) visited.push([x, y]);
        return (x === 1 && y === 0) || (x === 2 && y === 1);
    });
    assert.deepEqual(visited, [[1, 0], [1, 1], [1, 2], [1, 3]]);
    assert.deepEqual(selected, [{ x: 1, y: 0 }, { x: 2, y: 1 }]);
});

test('the default whatis menu preserves pager.c order and accelerators', () => {
    const state = {
        // pager.c do_look() shows all 11 rows only for the ordinary sighted,
        // non-hallucinating, unswallowed default-lootabc branch.
        flags: { lootabc: false },
        u: { uswallow: false },
    };
    assert.deepEqual(
        whatisMenuItems(state).map(({ value, selector, label }) => ({
            value, selector, label,
        })),
        [
            { value: '/', selector: '/', label: 'something on the map' },
            { value: 'i', selector: 'i', label: "something you're carrying" },
            { value: '?', selector: '?', label: 'something else (by symbol or name)' },
            { value: 'm', selector: 'm', label: 'nearby monsters' },
            { value: 'M', selector: 'M', label: 'all monsters shown on map' },
            { value: 'o', selector: 'o', label: 'nearby objects' },
            { value: 'O', selector: 'O', label: 'all objects shown on map' },
            { value: 't', selector: 't', label: 'nearby traps' },
            { value: 'T', selector: 'T', label: 'all seen or remembered traps' },
            { value: 'e', selector: 'e', label: 'nearby engravings' },
            { value: 'E', selector: 'E', label: 'all seen or remembered engravings' },
        ],
    );
});

test('self_lookat names the ordinary human Wizard from C state', () => {
    const state = {
        // These values select self_lookat()'s unpolymorphed, unmounted,
        // untrapped branch for the male human Wizard named in the assertion.
        flags: { female: false },
        plname: 'merlin',
        // Equal current and base forms make Upolyd false.
        u: { umonnum: 343, umonster: 343 },
        urace: { adj: 'human' },
        mons: {
            // monsters.h PM_WIZARD has male, female, and neutral names.
            343: { pmnames: ['wizard', 'wizard', 'wizard'] },
        },
    };
    assert.equal(self_lookat(state), 'human wizard called merlin');
});

test('self_lookat appends the punished hero ball from C state', () => {
    const state = {
        // These values select self_lookat()'s unpolymorphed, unmounted,
        // untrapped branch while the ball pointer selects Punished.
        flags: { female: false },
        plname: 'merlin',
        u: { umonnum: 343, umonster: 343 },
        urace: { adj: 'human' },
        mons: {
            // monsters.h PM_WIZARD has male, female, and neutral names.
            343: { pmnames: ['wizard', 'wizard', 'wizard'] },
        },
        iflags: {},
    };
    // The catalog makes ansimpleoname() source-faithful for this object.
    objects_globals_init(state);
    state.uball = newObject({
        // HEAVY_IRON_BALL is the standard punishment object in objects.h.
        otyp: HEAVY_IRON_BALL,
        oclass: BALL_CLASS,
        quan: 1,
        owt: 480,
        dknown: true,
    });
    assert.equal(
        self_lookat(state),
        'human wizard called merlin, chained to a heavy iron ball',
    );
});

test('lookat keeps See_invisible separate from Invisible and senses blind extrinsic telepathy', () => {
    // display.h:canspotself() uses Invisible (Invis && !See_invisible),
    // while pager.c:self_lookat() uses Invis for the hero's own adjective.
    const state = withScreenBuffers({
        flags: { female: false },
        iflags: {},
        plname: 'merlin',
        u: {
            umonnum: 343,
            umonster: 343,
            ux: 3,
            uy: 4,
            uprops: [],
            uz: { dnum: 0, dlevel: 1 },
        },
        urace: { adj: 'human' },
        mons: { 343: { pmnames: ['wizard', 'wizard', 'wizard'] } },
        level: { at: () => undefined },
    });
    state.u.uprops[INVIS] = { intrinsic: 1 };
    state.u.uprops[SEE_INVIS] = { intrinsic: 1 };
    const self = lookat(3, 4, state).buf;
    assert.equal(self, 'invisible human wizard called merlin');
    assert.doesNotMatch(self, /\[seen:/u);

    // display.h:_tp_sensemon() accepts either intrinsic or extrinsic
    // telepathy while Blind is active; the old JS branch only accepted the
    // intrinsic form.
    state.u.uprops[INVIS] = {};
    state.u.uprops[SEE_INVIS] = {};
    state.u.uprops[BLINDED] = { intrinsic: 1 };
    state.u.uprops[TELEPAT] = { extrinsic: 1 };
    const distantMind = {
        data: { mflags1: 0 },
        mx: 70,
        my: 20,
    };
    assert.equal(
        howmonseen(distantMind, state) & MONSEEN_TELEPAT,
        MONSEEN_TELEPAT,
    );
});

test('mhidden_description uses the hero state for hidden self coordinates', () => {
    // pager.c:mhidden_description() switches from mon->mx/my and mundetected
    // to u.ux/uy and u.uundetected for &gy.youmonst.
    const state = withScreenBuffers({
        u: { ux: 3, uy: 4, uundetected: true },
        youmonst: {
            mx: 70,
            my: 20,
            mundetected: false,
            m_ap_type: 0,
            data: { mlet: 'h' },
        },
        level: { at: () => undefined, regions: [] },
    });
    // self_lookat()'s mask (pager.c 124); the hiding text ignores every flag.
    assert.equal(
        mhidden_description(
            state.youmonst, MHID_PREFIX | MHID_ARTICLE | MHID_REGION, state,
            { isYou: true },
        ),
        ', hiding',
    );
});

test('lookat does not draw a swallowed glyph when looking away', () => {
    // pager.c:lookat() evaluates mon_to_glyph(u.ustuck) only after u_at() and
    // canspotself() pass.  The display RNG must stay untouched for a distant
    // location even when save_uswallow is active.
    const saved = {
        coreCtx: game.coreCtx,
        displayCtx: game.displayCtx,
        currentSeed: game.currentSeed,
    };
    initRng(2026091701);
    try {
        const state = withScreenBuffers({
            flags: {},
            iflags: { save_uswallow: true },
            displayCtx: cloneIsaacContext(game.displayCtx),
            u: {
                ux: 3,
                uy: 4,
                uprops: [],
                ustuck: { data: { mlet: 'e' }, mx: 3, my: 4 },
            },
            level: { at: () => undefined },
        });
        const before = cloneIsaacContext(state.displayCtx);
        assert.equal(lookat(2, 4, state).buf, 'unexplored area');
        assert.deepEqual(state.displayCtx, before);
    } finally {
        game.coreCtx = saved.coreCtx;
        game.displayCtx = saved.displayCtx;
        game.currentSeed = saved.currentSeed;
    }
});

test('worm_known remains the worm.c visibility owner', () => {
    // worm.c:worm_known() checks visible segments, rather than the worm
    // head's coordinates.  This also pins the moved source owner directly.
    const state = {
        viz_array: Array.from({ length: 21 }, () => new Uint8Array(80)),
        level: {
            worms: {
                2: { segments: [{ x: 6, y: 5 }] },
            },
        },
    };
    state.viz_array[5][6] = IN_SIGHT;
    assert.equal(worm_known({ wormno: 2 }, state), true);
    state.viz_array[5][6] = 0;
    assert.equal(worm_known({ wormno: 2 }, state), false);

    // C wseg coordinates have one x/y representation; obsolete wx/wy fields
    // do not create a visible segment.
    state.level.worms[3] = { segments: [{ wx: 6, wy: 5 }] };
    state.viz_array[5][6] = IN_SIGHT;
    assert.equal(worm_known({ wormno: 3 }, state), false);
});

test('the getpos tip is shown once and records TIP_GETPOS', async () => {
    const state = {
        flags: { tips: true },
        context: { tips: 0 },
    };
    const shown = [];
    const first = await handle_tip(TIP_GETPOS, state, {
        textWindow: async (lines) => shown.push(lines.map(({ text }) => text)),
    });
    const second = await handle_tip(TIP_GETPOS, state, {
        textWindow: async () => assert.fail('a recorded tip must not repeat'),
    });

    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(state.context.tips, 1 << TIP_GETPOS);
    assert.deepEqual(shown, [GETPOS_TIP_LINES.map((text) => text)]);
});

test('ordinary hero farlook returns to command mode without taking time',
    async () => {
        const segment = loadWhatisMapHeroRecipe().segments[0];
        await runSegment({
            ...segment,
            // The baseline clears the welcome message and spends only the
            // same final wait used to cross the post-whatis boundary.
            moves: WHATIS_SETUP + NEXT_COMMAND,
        });
        const baselineMoves = game.moves;

        const replay = await runSegment(segment);
        assert.equal(game.moves, baselineMoves);
        assert.equal(game.context.tips, 1 << TIP_GETPOS);
        assert.equal(game.flags.verbose, true);
        assert.equal(game.context.pendingCommand, undefined);
        assert.deepEqual(
            { x: game.gg.getposx, y: game.gg.getposy },
            { x: 0, y: 0 },
        );
        assert.equal(replay.getRngLog().length > 0, true);
    });

test('ordinary hero farlook renders the source-derived description',
    async () => {
    const segment = loadWhatisMapHeroRecipe().segments[0];
    await runSegment({
        ...segment,
        moves: WHATIS_SETUP + WHATIS_COMMAND + WHATIS_MAP_CHOICE
            + MORE_KEYS + TRADITIONAL_PICK,
    });
    assert.equal(
        game._ttyToplines,
        '@        a human or elf (human wizard called Farley)',
    );
});

test('direct glance dispatches the quick cursor lookup without a turn',
    async () => {
        const replay = await runSegment({
            seed: 42053,
            datetime: '20300601090000',
            nethackrc: [
                'OPTIONS=name:Glancer,role:Knight,race:human,gender:female,align:lawful',
                'OPTIONS=!legacy,!tutorial,!splash_screen',
            ].join('\n') + '\n',
            moves: ';.',
        });
        assert.equal(replay.getScreens().length, 3);
        assert.equal(replay.getCursors().length, 3);
        assert.equal(game.moves, 1);
        assert.equal(game.context.pendingCommand, undefined);
    });

test('lootabc does not block quick glance because it bypasses the menu',
    async () => {
        const replay = await runSegment({
            seed: 94720031,
            datetime: '20311225091500',
            nethackrc: [
                'OPTIONS=name:LootabcQuickGlance,role:Wizard,race:human,gender:male,align:neutral',
                'OPTIONS=lootabc,!legacy,!tutorial,!splash_screen,pettype:none,!autopickup,!acoustics',
            ].join('\n') + '\n',
            // The welcome pager consumes one key before command input.
            moves: ' ;',
        });
        assert.equal(game.flags.lootabc, true);
        assert.equal(replay.getScreens().length, 3);
        assert.equal(replay.getCursors().length, 3);
        const screen = replay.getScreens().at(-1);
        assert.match(screen, /Pick a monster, object or location\./u);
        assert.doesNotMatch(screen, /What do you want to look at/u);
    });

test('blind heroes enter the production quick-glance cursor path',
    async () => {
        // pager.c do_look has no blind admission guard. This initialized
        // production dispatch test reaches the selected-location description;
        // independent selected-location recordings also verify the final
        // WIN_MESSAGE boundary after the quick checkfile guard correction.
        const replay = await runSegment({
            seed: 9310601,
            datetime: '20370106081234',
            nethackrc: [
                'OPTIONS=name:BlindGlance,role:Wizard,race:human,gender:female,align:neutral',
                'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,!autopickup,blind',
            ].join('\n') + '\n',
            moves: ';  .',
        });
        assert.equal(game.u.uroleplay.blind, true);
        assert.equal(
            game._ttyToplines,
            '@        a human or elf (human wizard called BlindGlance)',
        );
        assert.equal(replay.getScreens().length, 5);
        assert.equal(replay.getCursors().length, 5);
        assert.equal(game.context.pendingCommand, undefined);
    });

// pager.c do_screen_description() 1270 begins `out` with windows.c
// encglyph() of the looked-at glyph, which putmixed() decodes later. Check
// that sequence, then drop it so each expectation shows only the eight
// spaces and the text pager.c builds after it.
function describeLooked(state) {
    const result = do_screen_description({ x: 3, y: 4 }, true, 0, state);
    const encoded = encglyph(glyph_at(3, 4, state), state);
    assert.equal(result.out.slice(0, encoded.length), encoded);
    return { ...result, out: result.out.slice(encoded.length) };
}

function terrainDescriptionState(cmap, flags = 0) {
    // The separate hero coordinate keeps pager.c lookat() on its ordinary
    // glyph_is_cmap() branch. D:1 selects the main-dungeon glyph family.
    const state = {
        u: { ux: 40, uy: 10, uz: { dnum: 0, dlevel: 1 }, uprops: Array.from({ length: LAST_PROP + 1 }, () => ({ intrinsic: 0, extrinsic: 0, blocked: 0 })) },
        level: {},
        iflags: { terrainmode: 0 },
    };
    initialize_symbols_from_options(
        parseNethackrc('OPTIONS=symset:DECgraphics\n'), state,
    );
    // display.c reglyph_darkroom() makes a sighted dark-room square use the
    // active room symbol before pager.c scans gs.showsyms[].
    state.gs.showsyms[S_darkroom] = state.gs.showsyms[S_room];
    state.level.at = (x, y) => (x === 3 && y === 4
        ? { flags }
        : undefined);
    // The glyph is mapped when it is read, after the caller has finished
    // the state (In_hell() reads state.dungeons).
    // A caller's own glyphinfo replaces it.
    Object.defineProperty(glyph_buffer_at(3, 4, withScreenBuffers(state)),
        'glyphinfo', {
            configurable: true,
            get: () => ({ glyph: cmap_to_glyph(cmap, state) }),
            set(value) {
                Object.defineProperty(this, 'glyphinfo', {
                    configurable: true, enumerable: true, writable: true, value,
                });
            },
        });
    return state;
}

function terrainDescription(cmap, flags = 0) {
    const state = terrainDescriptionState(cmap, flags);
    return describeLooked(state);
}

function waterbodyState(typ, {
    flags = 0,
    hallucinating = false,
    gameover = false,
    uz = { dnum: 0, dlevel: 1 },
    medusaLevel,
    juiblexLevel,
    questStartLevel,
    waterLevel,
    role,
} = {}) {
    const state = {
        u: { ux: 10, uy: 10, uz, uprops: [] },
        level: new GameMap(),
        program_state: { gameover },
        medusa_level: medusaLevel,
        juiblex_level: juiblexLevel,
        qstart_level: questStartLevel,
        water_level: waterLevel,
        urole: role ? { mnum: role } : undefined,
    };
    if (hallucinating) state.u.uprops[HALLUC] = { intrinsic: 1 };
    if (hallucinating && gameover) {
        state.u.uprops[HALLUC_RES] = { intrinsic: 0, extrinsic: 0 };
    }
    const location = state.level.at(10, 10);
    location.typ = typ;
    location.flags = flags;
    return state;
}

test('waterbody_name follows pager.c terrain and level naming branches', () => {
    const level = { dnum: 0, dlevel: 1 };
    const otherLevel = { dnum: 0, dlevel: 2 };
    const cases = [
        [LAVAPOOL, {}, 'molten lava'],
        [ICE, {}, 'ice'],
        [POOL, {}, 'pool of water'],
        [MOAT, {}, 'moat'],
        [MOAT, { uz: level, medusaLevel: level }, 'shallow sea'],
        [MOAT, { uz: level, juiblexLevel: level }, 'swamp'],
        [MOAT, {
            uz: level, questStartLevel: level, role: PM_SAMURAI,
        }, 'pond'],
        [WATER, { uz: level, waterLevel: level }, 'limitless water'],
        [WATER, { uz: otherLevel, waterLevel: level }, 'wall of water'],
        [LAVAWALL, {}, 'wall of lava'],
        [DRAWBRIDGE_UP, { flags: DB_ICE }, 'ice'],
        [DRAWBRIDGE_UP, { flags: DB_LAVA }, 'molten lava'],
        [DRAWBRIDGE_UP, { flags: DB_MOAT }, 'moat'],
    ];
    for (const [typ, options, expected] of cases) {
        assert.equal(
            waterbody_name(10, 10, waterbodyState(typ, options)),
            expected,
            `${typ} => ${expected}`,
        );
    }
    assert.equal(
        waterbody_name(0, 0, waterbodyState(POOL)),
        'drink',
        'invalid coordinates use C\'s defensive return',
    );
});

test('waterbody_name keeps hallucinated hliquid draws on the display stream',
    () => {
    const draws = [];
    const state = waterbodyState(MOAT, { hallucinating: true });
    const result = waterbody_name(10, 10, state, {
        displayRandom: (bound) => {
            draws.push(bound);
            return 0;
        },
        random: () => assert.fail('core RNG must not name terrain'),
    });
    assert.equal(result, 'deep yoghurt');
    assert.deepEqual(draws, [41]);

    draws.length = 0;
    const gameoverState = waterbodyState(ICE, { hallucinating: true, gameover: true });
    assert.equal(
        waterbody_name(10, 10, gameoverState, {
            displayRandom: (bound) => {
                draws.push(bound);
                return 0;
            },
        }),
        'ice',
    );
    assert.deepEqual(draws, []);
});

function statueDescription() {
    // A statue is rendered with its species' monster symbol. pager.c first
    // reports both matching classes, then look_at_object() names the statue.
    const state = {
        astral_level: { dnum: 0, dlevel: 0 },
        branches: [],
        context: {},
        dungeons: [{ ledger_start: 0, num_dunlevs: 20 }],
        flags: {},
        gz: { zombify: false },
        iflags: { terrainmode: 0 },
        level: new GameMap(),
        moves: 1,
        quest_dnum: 1,
        rogue_level: { dnum: 0, dlevel: 0 },
        sanctum_level: { dnum: 0, dlevel: 0 },
        specialLevels: [],
        u: { ux: 40, uy: 10, ulevel: 1, uz: { dnum: 0, dlevel: 1 } },
    };
    initialize_symbols_from_options(
        parseNethackrc('OPTIONS=symset:DECgraphics\n'), state,
    );
    objects_globals_init(state);
    init_objects(state, () => 0);
    monst_globals_init(state);
    const statue = newObject({
        corpsenm: PM_PLAINS_CENTAUR,
        dknown: true,
        oclass: ROCK_CLASS,
        otyp: STATUE,
        ox: 3,
        oy: 4,
        quan: 1,
        where: OBJ_FLOOR,
    });
    state.level.objects[3][4] = statue;
    state.level.at = (x, y) => x === 3 && y === 4
        ? {}
        : undefined;
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: statue_to_glyph(statue, state) };
    return describeLooked(state);
}

test('statue glyph keeps monster and object classes before species refinement', () => {
    assert.deepEqual(statueDescription(), {
        found: 1,
        out: '        a centaur or a statue (a statue of a plains centaur)',
        firstmatch: 'a statue of a plains centaur',
    });
});

test('branch stairs retain the symbol ambiguity and specific terrain', () => {
    // DECgraphics gives S_upstair and S_brupstair the '<' byte while its
    // ladders use '/', so pager.c lists these two before lookat() refines it.
    assert.deepEqual(terrainDescription(S_brupstair), {
        found: 1,
        out: '        a staircase up or a branch staircase up (branch staircase up)',
        firstmatch: 'branch staircase up',
    });
});

test('quest-start downstairs is described as blocked before the quest', () => {
    // pager.c do_screen_description() rewrites lookat()'s "staircase down"
    // when the hero remains on qstart_level and quest.c ok_to_quest() is false.
    const state = terrainDescriptionState(S_dnstair);
    state.u.uz = { dnum: 0, dlevel: 2 };
    state.qstart_level = { dnum: 0, dlevel: 2 };
    state.svq = { quest_status: {
        got_quest: false,
        got_thanks: false,
        killed_leader: false,
    } };
    state.level.at = (x, y) => (x === 3 && y === 4
        ? {}
        : undefined);
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: cmap_to_glyph(S_dnstair, state) };
    assert.deepEqual(describeLooked(state), {
        found: 1,
        out: '        a staircase down or a branch staircase down (blocked staircase down)',
        firstmatch: 'blocked staircase down',
    });
});

test('room floor retains every dot ambiguity before lookat refinement', () => {
    // DECgraphics assigns its middle-dot byte to S_ndoor, S_room, S_darkroom,
    // and S_ice, in defsym.h order.
    assert.deepEqual(terrainDescription(S_room), {
        found: 1,
        out: '        a doorway or the floor of a room or the dark part of a room or ice (floor of a room)',
        firstmatch: 'floor of a room',
    });
});

test('looked descriptions compare the raw tty byte behind DEC graphics', () => {
    const state = terrainDescriptionState(S_vwall);
    state.dungeons = [{ flags: { hellish: false } }];
    const glyph = cmap_to_glyph(S_vwall, state);
    const glyphInfo = map_glyphinfo(glyph, state);
    state.level.at = (x, y) => (x === 3 && y === 4
        ? {}
        : undefined);
    // display.c stores the rendered character separately from the high-bit
    // tty byte that pager.c uses for family matching.
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph };
    Object.assign(tty_map_cell_at(3, 4, state),
        { ch: glyphInfo.ch, decgfx: glyphInfo.dec });
    assert.deepEqual(describeLooked(state), {
        found: 1,
        out: '        the interior of a monster or a wall (wall)',
        firstmatch: 'wall',
    });
});

test('corridor ambiguity uses pager.c many-things truncation', () => {
    // At least five defsym.h entries use '#'. pager.c replaces their list
    // after the fifth match, then lookat() appends the actual S_corr detail.
    assert.deepEqual(terrainDescription(S_corr), {
        found: 1,
        out: '        can be many things (corridor)',
        firstmatch: 'corridor',
    });
});

test('blank stone retains matching monster and misc classes before refinement', () => {
    // pager.c scans defsym.h's displayed byte classes in order. With
    // DECgraphics, stone shares a blank byte with air, the ghost class, and
    // the default NOTHING/UNEXPLORED symbols, so the five matches use the
    // many-things summary before lookat() supplies the actual stone detail.
    const state = terrainDescriptionState(S_stone);
    state.level.at = (x, y) => (x === 3 && y === 4
        ? { seenv: 0xff }
        : undefined);
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo
        = { glyph: cmap_to_glyph(S_stone, state) };
    assert.deepEqual(describeLooked(state), {
        found: 1,
        out: '        can be many things (stone)',
        firstmatch: 'stone',
    });
});

test('typed blank symbols use the same source class collection', () => {
    // With looked=false, pager.c has no glyph to refine and therefore keeps
    // the first three defsym.h matches: the ghost, stone, and air classes.
    const state = terrainDescriptionState(S_stone);
    assert.deepEqual(
        do_screen_description(
            { x: 3, y: 4 }, false, state.gs.showsyms[S_stone], state,
        ),
        {
            found: 3,
            out: '         a ghost or stone or air',
            firstmatch: 'ghost',
        },
    );
});

test('cloud ambiguity names air and non-air terrain', () => {
    // DECgraphics gives S_cloud the overloaded '#' byte. The ordinary
    // dungeon branch uses pager.c's fog/vapor wording.
    assert.deepEqual(terrainDescription(S_cloud), {
        found: 1,
        out: '        can be many things (fog/vapor cloud)',
        firstmatch: 'fog/vapor cloud',
    });

    // C Is_airlevel(&u.uz) compares the active hero level with the dungeon's
    // air-level record, so this matching pair exercises the alternate branch.
    const airLevel = { dnum: 0, dlevel: 99 };
    const state = {
        u: { ux: 40, uy: 10, uz: airLevel },
        air_level: airLevel,
        level: {},
        iflags: { terrainmode: 0 },
    };
    initialize_symbols_from_options(
        parseNethackrc('OPTIONS=symset:DECgraphics\n'), state,
    );
    state.level.at = (x, y) => (x === 3 && y === 4
        ? {}
        : undefined);
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: cmap_to_glyph(S_cloud, state) };
    assert.deepEqual(describeLooked(state), {
        found: 1,
        out: '        can be many things (cloudy area)',
        firstmatch: 'cloudy area',
    });
});

test('lookat refines shared sink/fountain symbols and ordinary cmap defaults', () => {
    assert.deepEqual(terrainDescription(S_sink), {
        found: 1,
        out: '        a sink or a fountain (sink)',
        firstmatch: 'sink',
    });
    assert.deepEqual(terrainDescription(S_fountain), {
        found: 1,
        out: '        a sink or a fountain (fountain)',
        firstmatch: 'fountain',
    });

    // S_tree is an ordinary default switch arm; lookat() returns the
    // generated defsym explanation for the actual tree tile.
    assert.deepEqual(terrainDescription(S_tree), {
        found: 1,
        out: '        a tree',
        firstmatch: 'tree',
    });
});

test('doorway refinement distinguishes broken and trapped-broken masks', () => {
    const prefix = '        a doorway or the floor of a room or the dark part of a room or ice';
    assert.deepEqual(terrainDescription(S_ndoor), {
        found: 1,
        out: `${prefix} (doorway)`,
        firstmatch: 'doorway',
    });
    assert.deepEqual(terrainDescription(S_ndoor, D_BROKEN), {
        found: 1,
        out: `${prefix} (broken door)`,
        firstmatch: 'broken door',
    });
    assert.deepEqual(terrainDescription(S_ndoor, D_BROKEN | D_TRAPPED), {
        found: 1,
        out: `${prefix} (broken door)`,
        firstmatch: 'broken door',
    });
});

test('visible dart traps refine the overloaded trap symbol', () => {
    const state = {
        u: { ux: 40, uy: 10, uz: { dnum: 0, dlevel: 1 }, uprops: Array.from({ length: LAST_PROP + 1 }, () => ({ intrinsic: 0, extrinsic: 0, blocked: 0 })) },
        level: {},
        iflags: { terrainmode: 0 },
    };
    initialize_symbols_from_options(
        parseNethackrc('OPTIONS=symset:DECgraphics\n'), state,
    );
    state.level.at = (x, y) => (x === 3 && y === 4
        ? {}
        : undefined);
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: trap_to_glyph({ ttyp: DART_TRAP }) };
    assert.deepEqual(describeLooked(state), {
        found: 1,
        out: '        a trap (dart trap)',
        firstmatch: 'dart trap',
    });
    assert.equal(typeof doquickwhatis, 'function');
});

test('truncate_to_map preserves diagonal travel along map edges', () => {
    // From <2,1>, an eight-cell northwest run reaches C's left edge first;
    // truncate_to_map() removes seven vertical cells and lands at <1,0>.
    assert.deepEqual(truncate_to_map(2, 1, -8, -8), { x: 1, y: 0 });
    // The mirror case reaches C's right edge first and lands at <79,20>.
    assert.deepEqual(truncate_to_map(78, 19, 8, 8), { x: 79, y: 20 });
});

test('ordinary and fast cursor movement return through the next boundary',
    async () => {
        const expected = [
            // Fresh C seed 42046: west, a traditional floor pick, then Escape.
            { screens: 19, rng: 2748 },
            // Fresh C seed 42050: an eight-cell H move, then Escape.
            { screens: 17, rng: 2749 },
        ];
        const segments = loadWhatisMapCursorTerrainRecipe().segments;
        for (let index = 0; index < segments.length; ++index) {
            let boundary;
            const replay = await runSegment(segments[index], {
                onBoundary: (error) => { boundary = error; },
            });
            assert.equal(boundary, undefined);
            assert.equal(replay.getScreens().length, expected[index].screens);
            assert.equal(replay.getCursors().length, expected[index].screens);
            assert.equal(replay.getRngLog().length, expected[index].rng);
            assert.deepEqual(
                replay.getCursors()[14],
                index === 0 ? [30, 5, 1] : [27, 17, 1],
            );
            assert.deepEqual(
                { x: game.gg.getposx, y: game.gg.getposy },
                { x: 0, y: 0 },
            );
        }
    });

test('getpos restores the caller direction after moving its cursor', async () => {
    const segment = loadWhatisMapCursorTerrainRecipe().segments[0];
    await runSegment({ ...segment, moves: WHATIS_SETUP });
    game.flags.tips = false;
    game.flags.verbose = false;
    game.u.dx = 3;
    game.u.dy = -4;
    game.u.dz = 5;
    game.nhDisplay.pushKey('h'.charCodeAt(0));
    game.nhDisplay.pushKey(0x1B);

    const coordinate = { x: game.u.ux, y: game.u.uy };
    assert.equal(await getpos(coordinate, false, 'a target', game), -1);
    assert.deepEqual(
        [game.u.dx, game.u.dy, game.u.dz],
        [3, -4, 5],
    );
});

test('getpos returns each source-defined active pick result', async () => {
    const segment = loadWhatisMapCursorTerrainRecipe().segments[0];
    await runSegment({ ...segment, moves: WHATIS_SETUP });
    // Disable the first-use tip and startup verbosity so only getpos.c's
    // pick result and cleanup are under test.
    game.flags.tips = false;
    game.flags.verbose = false;

    // getpos.c builds this table in source order, where these defaults are
    // '.', ',', ';', and ':' and return 0, 1, 2, and 3 respectively.
    const pickCases = [
        ['.', LOOK_TRADITIONAL],
        [',', LOOK_QUICK],
        [';', LOOK_ONCE],
        [':', LOOK_VERBOSE],
    ];
    for (const [key, expectedResult] of pickCases) {
        const coordinate = { x: game.u.ux, y: game.u.uy };
        // Distinct direction components make the getpos.c exit restoration
        // observable for dx, dy, and dz after each one-byte pick.
        game.u.dx = 3;
        game.u.dy = -4;
        game.u.dz = 5;
        game.nhDisplay.pushKey(key.charCodeAt(0));

        assert.equal(
            await getpos(coordinate, true, 'a target', game),
            expectedResult,
            key,
        );
        assert.deepEqual(
            coordinate,
            { x: game.u.ux, y: game.u.uy },
            `pick ${key} returns the selected location`,
        );
        assert.deepEqual(
            [game.u.dx, game.u.dy, game.u.dz],
            [3, -4, 5],
            `pick ${key} restores caller direction`,
        );
        assert.deepEqual(
            [game.nhDisplay.cursorCol, game.nhDisplay.cursorRow,
                game.nhDisplay.cursorVisible],
            [coordinate.x - 1, coordinate.y + 1, 1],
            `pick ${key} leaves the cursor on the selected map square`,
        );
        // C's readchar_poskey() consumes exactly the pick byte before exit.
        assert.equal(
            game.nhDisplay.inputQueueLength,
            0,
            `pick ${key} consumes one input`,
        );
        assert.deepEqual(
            { x: game.gg.getposx, y: game.gg.getposy },
            { x: 0, y: 0 },
            `pick ${key} clears getpos globals`,
        );
    }
});

test('getpos reads configured pick keys before handling input', async () => {
    const segment = loadWhatisMapCursorTerrainRecipe().segments[0];
    await runSegment({
        ...segment,
        nethackrc: `${segment.nethackrc}BIND=q:getpos.pick.quick\n`,
        moves: WHATIS_SETUP,
    });
    // Disable the first-use tip and startup verbosity so the configured key
    // reaches getpos.c's pick_chars lookup directly.
    game.flags.tips = false;
    game.flags.verbose = false;

    const coordinate = { x: game.u.ux, y: game.u.uy };
    game.nhDisplay.pushKey('q'.charCodeAt(0));
    // options.c parsebindings() updates gc.Cmd.spkeys[], which getpos.c reads
    // into pick_chars before its first readchar_poskey() call.
    assert.equal(await getpos(coordinate, true, 'a target', game), LOOK_QUICK);
    assert.deepEqual(coordinate, { x: game.u.ux, y: game.u.uy });
    assert.equal(game.nhDisplay.inputQueueLength, 0);
});

test('forced getpos reports an invalid direction before Escape', async () => {
    const segment = loadWhatisMapCursorTerrainRecipe().segments[0];
    await runSegment({ ...segment, moves: WHATIS_SETUP });
    game.flags.tips = false;
    game.flags.verbose = false;
    game.iflags.autodescribe = true;

    const coordinate = { x: game.u.ux, y: game.u.uy };
    // Control-D is outside getpos.c's movement, pick, and quitchar keys and
    // therefore exercises the force=true diagnostic branch. Escape then ends
    // the prompt.
    game.nhDisplay.pushKey(0x04);
    game.nhDisplay.pushKey(0x1B);

    assert.equal(await getpos(coordinate, true, 'a target', game), -1);
    assert.equal(
        game._ttyToplines,
        "Unknown direction: '^D' (use 'h', 'j', 'k', 'l' or '.').",
    );
});

test('forced getpos reports an unmatched terrain symbol before Escape', async () => {
    const segment = loadWhatisMapCursorTerrainRecipe().segments[0];
    await runSegment({ ...segment, moves: WHATIS_SETUP });
    game.flags.tips = false;
    game.flags.verbose = false;
    game.iflags.autodescribe = true;

    const coordinate = { x: game.u.ux, y: game.u.uy };
    // The underscore is the source-defined altar symbol. This ordinary D:1
    // map has no altar, so getpos.c's matching table is nonempty but its
    // two-pass current/remembered/seen scan finds no matching square.
    game.nhDisplay.pushKey('_'.charCodeAt(0));
    game.nhDisplay.pushKey(0x1B);

    assert.equal(await getpos(coordinate, true, 'a target', game), -1);
    assert.equal(game._ttyToplines, "Can't find dungeon feature '_'.");
});

test('typed fountain lookup displays its entry through the next boundary',
    async () => {
        const [segment] = loadWhatisTypedInventoryRecipe().segments;
        assert.equal(segment.moves, TYPED_FOUNTAIN_MOVES);
        const replay = await runSegment(segment);

        // Fresh C seed 42051 records these exact boundary and PRNG totals;
        // the f08b2abe recorder (scripts/run-whatis-typed-inventory-lookup.mjs)
        // records 2,560 draws.
        assert.equal(replay.getScreens().length, 15);
        assert.equal(replay.getCursors().length, 15);
        assert.equal(replay.getRngLog().length, 2560);
        // Startup begins at move one; only the final dot advances it to two.
        assert.equal(game.moves, 2);
    });

test('typed unknown symbols use pager.c no-match output',
    () => withSerializedGrids(async () => {
        const replay = await runSegment({
            seed: 42054,
            datetime: '20000211183006',
            nethackrc: [
                'OPTIONS=name:TypedUnknown,role:Wizard,race:human,gender:male,align:neutral',
                'OPTIONS=!autopickup,!legacy,!tutorial,!splash_screen',
                'OPTIONS=pettype:none,!acoustics,symset:DECgraphics',
            ].join('\n') + '\n',
            // Comma is outside defsym.h's default table. The final dot
            // crosses the command boundary after the source no-match pline.
            moves: ' /?,\n .',
        });
        const text = replay.getScreens().map((screen) => JSON.parse(screen)
            .map((row) => row.map(({ ch }) => ch).join('')).join('\n'));
        assert.equal(text.some((screen) => (
            screen.includes("I've never heard of such things.")
        )), true);
        assert.equal(game.moves, 2);
    }));

test('carried quarterstaff lookup displays its wildcard entry', async () => {
    const [, segment] = loadWhatisTypedInventoryRecipe().segments;
    assert.equal(segment.moves, CARRIED_QUARTERSTAFF_MOVES);
    const replay = await runSegment(segment);

    // Fresh C seed 42052 records these totals after selecting Wizard invlet a.
    assert.equal(replay.getScreens().length, 7);
    assert.equal(replay.getCursors().length, 7);
    assert.equal(replay.getRngLog().length, 6271);
    // Startup begins at move one; only the final dot advances it to two.
    assert.equal(game.moves, 2);
});

test('typed and carried lookups render their source encyclopedia text',
    () => withSerializedGrids(async () => {
        const [typed, carried] = loadWhatisTypedInventoryRecipe().segments;
        const typedReplay = await runSegment(typed);
        const carriedReplay = await runSegment(carried);
        const screenText = (replay) => replay.getScreens()
            .map((screen) => JSON.parse(screen))
            .map((grid) => grid.map((row) => row.map(({ ch }) => ch).join(''))
                .join('\n'));

        assert.equal(screenText(typedReplay).some((screen) => (
            screen.includes('Rest! This little Fountain runs')
            && screen.includes('[ For a Fountain, by Bryan Waller Procter ]')
        )), true);
        assert.equal(screenText(carriedReplay).some((screen) => (
            screen.includes('So they stood, each in his place')
            && screen.includes('[ The Merry Adventures of Robin Hood, by Howard Pyle ]')
        )), true);
    }));

test('three-line status repair matches the inventory docorner rectangle',
    () => withSerializedGrids(async () => {
        const segment = loadWhatisTypedInventoryRecipe().segments[2];
        const replay = await runSegment(segment);
        assert.equal(replay.getScreens().length, 7);
        assert.equal(replay.getCursors().length, 7);
        assert.equal(replay.getRngLog().length, 6271);

        const grids = replay.getScreens().map((screen) => JSON.parse(screen));
        const textRows = grids.map((grid) => grid.map(
            (row) => row.map(({ ch }) => ch).join('').trimEnd(),
        ));
        const encyclopedia = textRows.find((rows) => rows.some(
            (row) => row.includes('So they stood, each in his place'),
        ));
        assert.ok(encyclopedia);
        // C docorner(offx, maxrow + 1, 0) reaches physical rows 21 and 22
        // for this inventory, leaving only their pre-overlay status prefixes.
        assert.deepEqual(encyclopedia.slice(21), [
            'Hypatia the Evoker',
            'Neutral $:0 HP:12(1',
            'Dlvl:1',
        ]);
    }));

test('nearby whatis bounds clamp to the playable map', () => {
    // BOLT_LIM is eight. A hero at <20,3> reaches y=0 before the upper
    // radius, while the ordinary x bounds remain eight columns away.
    assert.deepEqual(look_region_nearby(true, {
        u: { ux: 20, uy: 3 },
    }), { loX: 12, loY: 0, hiX: 28, hiY: 11 });
    // A hero at <2,19> reaches C's x=1 and y=20 playable edges.
    assert.deepEqual(look_region_nearby(true, {
        u: { ux: 2, uy: 19 },
    }), { loX: 1, loY: 11, hiX: 10, hiY: 20 });
    // The all-map arm includes every playable coordinate and excludes x=0.
    assert.deepEqual(look_region_nearby(false, {
        u: { ux: 20, uy: 3 },
    }), { loX: 1, loY: 0, hiX: 79, hiY: 20 });
});

test('monster glyph recognition includes every display.h monster family', () => {
    const familyOffsets = [
        GLYPH_MON_MALE_OFF,
        GLYPH_MON_FEM_OFF,
        GLYPH_PET_MALE_OFF,
        GLYPH_PET_FEM_OFF,
        GLYPH_DETECT_MALE_OFF,
        GLYPH_DETECT_FEM_OFF,
        GLYPH_RIDDEN_MALE_OFF,
        GLYPH_RIDDEN_FEM_OFF,
    ];
    for (const offset of familyOffsets) {
        // Each generated offset begins a source NUMMONS-wide range. Testing
        // its first and last values pins both comparisons in the predicate.
        assert.equal(glyph_is_monster(offset), true);
        assert.equal(glyph_is_monster(offset + NUMMONS - 1), true);
    }
    assert.equal(glyph_is_monster(Math.min(...familyOffsets) - 1), false);
    assert.equal(
        glyph_is_monster(Math.max(...familyOffsets) + NUMMONS),
        false,
    );
    assert.equal(glyph_is_monster(cmap_to_glyph(S_room)), false);
    assert.equal(
        glyph_is_monster(trap_to_glyph({ ttyp: ARROW_TRAP })),
        false,
    );
    assert.equal(glyph_is_monster(NO_GLYPH), false);
    assert.equal(glyph_is_monster(GLYPH_INVIS_OFF), false);
    assert.equal(glyph_is_monster(GLYPH_BODY_OFF), false);
    assert.equal(glyph_is_monster(GLYPH_BODY_OFF + NUMMONS - 1), false);
});

test('trapped_chest_at scans each direct inventory owner only', () => {
    const x = 7;
    const y = 4;
    const trapped = () => ({
        otyp: CHEST,
        otrapped: true,
        nobj: null,
    });
    const makeState = () => {
        const level = new GameMap();
        const state = withScreenBuffers({
            invent: null,
            u: { ux: x, uy: y, usteed: null },
            level,
        });
        glyph_buffer_at(x, y, state).glyphinfo = {
            glyph: trap_to_glyph({ ttyp: TRAPPED_CHEST }),
        };
        return state;
    };

    const heroState = makeState();
    heroState.invent = trapped();
    assert.equal(trapped_chest_at(TRAPPED_CHEST, x, y, heroState), true);

    const steedState = makeState();
    steedState.u.usteed = { minvent: trapped() };
    assert.equal(trapped_chest_at(TRAPPED_CHEST, x, y, steedState), true);

    const monsterState = makeState();
    const monster = {
        mx: x,
        my: y,
        minvent: trapped(),
        nmon: null,
    };
    monsterState.level.monlist = monster;
    monsterState.level.monsters[x][y] = monster;
    assert.equal(trapped_chest_at(
        TRAPPED_CHEST, x, y, monsterState,
    ), true);

    const untrappedState = makeState();
    untrappedState.invent = { ...trapped(), otrapped: false };
    assert.equal(trapped_chest_at(
        TRAPPED_CHEST, x, y, untrappedState,
    ), false);

    const nestedState = makeState();
    nestedState.invent = {
        otyp: POT_WATER,
        nobj: null,
        cobj: trapped(),
    };
    assert.equal(trapped_chest_at(
        TRAPPED_CHEST, x, y, nestedState,
    ), false);
});

test('trap glyph recognition covers exactly the source trap range', () => {
    for (let ttyp = ARROW_TRAP; ttyp < TRAPNUM; ++ttyp) {
        // ARROW_TRAP through TRAPNUM - 1 is display.h's MAXTCHARS-wide
        // glyph range; the inverse must recover every endpoint and interior.
        const glyph = trap_to_glyph({ ttyp });
        assert.equal(glyph_is_trap(glyph), true);
        assert.equal(glyph_to_trap(glyph), ttyp);
    }
    const first = trap_to_glyph({ ttyp: ARROW_TRAP });
    const last = trap_to_glyph({ ttyp: TRAPNUM - 1 });
    assert.equal(glyph_is_trap(first - 1), false);
    assert.equal(glyph_to_trap(last + 1), NO_GLYPH);
});

test('trap descriptions preserve synthetic trapped chest and door names', () => {
    // An interior coordinate keeps all three descriptions on an ordinary
    // playable square; only its attached glyph, door, and chest vary.
    const x = 7;
    const y = 4;
    const chest = { otyp: CHEST, otrapped: false, nexthere: null };
    const level = new GameMap();
    level.objects[x][y] = chest;
    const location = level.at(x, y);
    location.typ = DOOR;
    location.flags = D_TRAPPED;
    const state = withScreenBuffers({
        u: { ux: 1, uy: 1 },
        // D_TRAPPED is the remembered-door mask whose synthetic glyph
        // pager.c refines to "trapped door".
        level,
    });
    const entry = glyph_buffer_at(x, y, state);
    entry.glyphinfo = {
        glyph: trap_to_glyph({ ttyp: TRAPPED_CHEST }, state),
    };
    assert.equal(
        trap_description(TRAPPED_CHEST, x, y, state), 'trapped chest',
    );
    entry.glyphinfo.glyph = trap_to_glyph(
        { ttyp: TRAPPED_DOOR }, state,
    );
    assert.equal(
        trap_description(TRAPPED_DOOR, x, y, state), 'trapped door',
    );
    entry.glyphinfo.glyph = trap_to_glyph({ ttyp: ARROW_TRAP }, state);
    assert.equal(
        trap_description(ARROW_TRAP, x, y, state), 'arrow trap',
    );
});

test('quoted engraving text distinguishes memory, unread text, and graves',
    () => {
        // An interior coordinate gives engr_at() one unambiguous list match.
        const x = 8;
        const y = 5;
        const engraving = {
            engr_x: x,
            engr_y: y,
            engr_txt: ['current', 'remembered', 'pristine'],
            eread: true,
            nxt_engr: null,
        };
        const state = { head_engr: engraving };
        assert.equal(
            add_quoted_engraving(x, y, ' (engraving', true, state),
            ' (engraving with remembered text: "remembered"',
        );
        assert.equal(
            add_quoted_engraving(x, y, ' (grave', true, state),
            ' (grave with headstone reading: "remembered"',
        );
        engraving.eread = false;
        assert.equal(
            add_quoted_engraving(x, y, ' (engraving', true, state),
            " (engraving that you haven't read",
        );
        assert.equal(
            add_quoted_engraving(x, y, ' (grave', true, state),
            " (grave whose headstone you haven't read",
        );
    });

test('trap lists keep visible and obscured traps in map order', async () => {
    const segment = loadWhatisTrapEngravingListRecipe().segments[1];
    await runSegment({ ...segment, moves: ' ' });
    const y = game.u.uy;
    const visibleX = game.u.ux + 1;
    const obscuredX = game.u.ux + 2;
    const visible = {
        tx: visibleX, ty: y, ttyp: ARROW_TRAP, tseen: true,
    };
    const obscured = {
        tx: obscuredX, ty: y, ttyp: BEAR_TRAP, tseen: true,
    };
    game.level.traps = [visible, obscured];

    const installGlyph = (x, glyph) => {
        const presentation = map_glyphinfo(glyph, game);
        const location = game.level.at(x, y);
        glyph_buffer_at(x, y).glyphinfo = { ...presentation, glyph };
        tty_map_cell_at(x, y).ch = presentation.ch;
        tty_map_cell_at(x, y).decgfx = presentation.dec;
        tty_map_cell_at(x, y).browser_ch = presentation.displayCh;
    };
    installGlyph(visibleX, trap_to_glyph(visible, game));
    installGlyph(obscuredX, cmap_to_glyph(S_room, game));

    let rows;
    game._preNhgetchHook = () => {
        rows = game.nhDisplay.grid.map(
            (row) => row.map(({ ch }) => ch).join('').trimEnd(),
        );
    };
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    await look_traps(true, game);

    // The DECgraphics S_room byte is 0xFE. process_text_window() sends it
    // through putchar(), which recorder patch 006 does not capture, so the
    // cell after "obscured by " stays blank; recordings/pager.c/
    // engraving-list-altar-decgraphics.session.json shows the same rule.
    assert.deepEqual(rows.slice(0, 5), [
        'Nearby seen or remembered traps:',
        '',
        `${`<${visibleX},${y}>`.padStart(8)}  ^  arrow trap`,
        `${`<${obscuredX},${y}>`.padStart(8)}  ^  bear trap, obscured by`,
        '',
    ]);
});

test('trap lists format configured compass coordinates', async () => {
    const segment = loadWhatisTrapEngravingListRecipe().segments[1];
    await runSegment({ ...segment, moves: ' ' });
    const oldCoordinateMode = game.iflags.getpos_coords;
    game.iflags.getpos_coords = GPCOORDS_COMPASS;
    const x = game.u.ux + 1;
    const y = game.u.uy;
    const trap = { tx: x, ty: y, ttyp: ARROW_TRAP, tseen: true };
    game.level.traps = [trap];
    const glyph = trap_to_glyph(trap, game);
    const presentation = map_glyphinfo(glyph, game);
    const location = game.level.at(x, y);
    glyph_buffer_at(x, y).glyphinfo = { ...presentation, glyph };
    tty_map_cell_at(x, y).ch = presentation.ch;
    tty_map_cell_at(x, y).decgfx = presentation.dec;
    tty_map_cell_at(x, y).browser_ch = presentation.displayCh;

    let rows;
    let glyphCharacter;
    game._preNhgetchHook = () => {
        rows = game.nhDisplay.grid.map(
            (row) => row.map(({ ch }) => ch).join('').trimEnd(),
        );
        glyphCharacter = game.nhDisplay.grid[2][14].ch;
    };
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    try {
        await look_traps(true, game);
    } finally {
        delete game._preNhgetchHook;
        game.iflags.getpos_coords = oldCoordinateMode;
    }

    assert.equal(rows[2], `${'(east)'.padStart(12)}  ^  arrow trap`);
    assert.equal(glyphCharacter, '^');
});

test('engraving lists use remembered grave terrain for obscured headstones',
    async () => {
        const segment = loadWhatisTrapEngravingListRecipe().segments[1];
        await runSegment({ ...segment, moves: ' ' });
        const x = game.u.ux + 1;
        const y = game.u.uy;
        const location = game.level.at(x, y);
        const floor = map_glyphinfo(cmap_to_glyph(S_room, game), game);
        glyph_buffer_at(x, y).glyphinfo = {
            ...floor, glyph: cmap_to_glyph(S_room, game),
        };
        tty_map_cell_at(x, y).ch = floor.ch;
        tty_map_cell_at(x, y).decgfx = floor.dec;
        tty_map_cell_at(x, y).browser_ch = floor.displayCh;
        // SVALL is 0xFF: C admits an engraving after any nonzero seenv bit;
        // the full mask avoids making this test about one viewing direction.
        location.seenv = 0xFF;
        lastseentyp_grid(game)[x][y] = GRAVE;
        game.head_engr = {
            engr_x: x,
            engr_y: y,
            // These three entries model current, remembered, and pristine
            // text; look_engrs() must choose the remembered middle entry.
            engr_txt: ['weathered', 'Rest in peace', 'Rest in peace'],
            engr_type: HEADSTONE,
            eread: true,
            nxt_engr: null,
        };

        let rows;
        game._preNhgetchHook = () => {
            rows = game.nhDisplay.grid.map(
                (row) => row.map(({ ch }) => ch).join('').trimEnd(),
            );
        };
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        await look_engrs(true, game);

        // The obscuring DECgraphics S_room byte (0xFE) is not captured, as
        // recordings/pager.c/engraving-list-altar-decgraphics.session.json
        // shows, so the line ends after "obscured by ".
        assert.deepEqual(rows.slice(0, 4), [
            'Nearby seen or remembered engravings:',
            '',
            `${`<${x},${y}>`.padStart(8)}  |  headstone reading: "Rest in peace", obscured by`,
            '',
        ]);
    });

test('monster and object lists preserve map order and text-window cells',
    () => withSerializedGrids(async () => {
        const [segment] = loadWhatisMonsterObjectListRecipe().segments;
        assert.equal(segment.moves, MONSTER_OBJECT_LIST_MOVES);
        const replay = await runSegment(segment);

        // Fresh C seed 42057 records fifteen boundaries and 2,379 startup
        // draws through the dot command after all four list dismissals.
        assert.equal(replay.getScreens().length, 15);
        assert.equal(replay.getCursors().length, 15);
        assert.equal(replay.getRngLog().length, 2379);
        assert.equal(game.moves, 2);

        const grids = replay.getScreens().map((screen) => JSON.parse(screen));
        const rows = (index) => grids[index].map(
            (row) => row.map(({ ch }) => ch).join('').trimEnd(),
        );
        assert.deepEqual(rows(3).slice(0, 6), [
            'Monsters currently shown near <38,13>:',
            '',
            ' <36,12>  d  jackal',
            ' <38,13>  @  human wizard called Euclid',
            ' <39,13>  f  tame kitten',
            '',
        ]);
        assert.deepEqual(rows(6).slice(0, 6), [
            'All monsters currently shown on the map:',
            '',
            ' <36,12>  d  jackal',
            ' <38,13>  @  human wizard called Euclid',
            ' <39,13>  f  tame kitten',
            '',
        ]);
        assert.deepEqual(rows(9).slice(0, 4), [
            'Objects currently shown near <38,13>:',
            '',
            ' <39,12>  (  a chest',
            '',
        ]);
        assert.deepEqual(rows(12).slice(0, 4), [
            'All objects currently shown on the map:',
            '',
            ' <39,12>  (  a chest',
            '',
        ]);
        // Each mixed-glyph list line places its glyph in physical column 10.
        assert.deepEqual(
            [grids[3][2][10].ch, grids[3][3][10].ch,
                grids[3][4][10].ch, grids[9][2][10].ch],
            ['d', '@', 'f', '('],
        );
    }));

test('monster and object lists report an empty shown-object set',
    () => withSerializedGrids(async () => {
        const [, segment] = loadWhatisMonsterObjectListRecipe().segments;
        const replay = await runSegment(segment);

        // Fresh C seed 42056 records the same fifteen boundaries, no objects,
        // and 2,725 startup draws through the next command boundary.
        assert.equal(replay.getScreens().length, 15);
        assert.equal(replay.getCursors().length, 15);
        assert.equal(replay.getRngLog().length, 2725);
        assert.equal(game.moves, 2);
        const topRow = (index) => JSON.parse(replay.getScreens()[index])[0]
            .map(({ ch }) => ch).join('').trimEnd();
        assert.equal(topRow(9), 'No objects are currently shown nearby.');
        assert.equal(topRow(12), 'No objects are currently shown on the map.');
    }));

test('trap and engraving list choices return through the next boundary',
    () => withSerializedGrids(async () => {
        const [engraved, empty] = loadWhatisTrapEngravingListRecipe().segments;
        assert.equal(engraved.moves, TRAP_ENGRAVING_LIST_MOVES);
        assert.equal(empty.moves, EMPTY_TRAP_LIST_MOVES);
        const expected = [
            // Fresh C seed 42058 reaches all four list dismissals; the
            // f08b2abe recorder (scripts/run-whatis-trap-engraving-lists.mjs)
            // records 2,331 draws and a map whose only engraving is the
            // hero's read, obscured one.
            { screens: 29, rng: 2331 },
            // Fresh C seed 42059 reaches both empty-trap messages.
            { screens: 9, rng: 3022 },
        ];
        for (let index = 0; index < 2; ++index) {
            let boundary;
            const replay = await runSegment([engraved, empty][index], {
                onBoundary: (error) => { boundary = error; },
            });
            assert.equal(boundary, undefined);
            assert.equal(replay.getScreens().length, expected[index].screens);
            assert.equal(replay.getCursors().length, expected[index].screens);
            assert.equal(replay.getRngLog().length, expected[index].rng);
            assert.equal(game.context.pendingCommand, undefined);
            if (index === 0) {
                const rows = JSON.parse(replay.getScreens()[23]).map(
                    (row) => row.map(({ ch }) => ch).join('').trimEnd(),
                );
                assert.deepEqual(rows.slice(0, 5), [
                    'Nearby seen or remembered engravings:',
                    '',
                    // The f08b2abe recording's list. The unread arm of
                    // look_engrs() is covered by recordings/pager.c/
                    // look-lists-utf8-symbols-Enhanced2-SYMBOLS.
                    '  <14,5>  `  remembered text: "Elbereth", obscured by @',
                    '',
                    '',
                ]);
            } else {
                const topRows = [3, 6].map((screen) => (
                    JSON.parse(replay.getScreens()[screen])[0]
                        .map(({ ch }) => ch).join('').trimEnd()
                ));
                assert.deepEqual(topRows, [
                    'No traps seen or remembered nearby.',
                    'No traps seen or remembered.',
                ]);
            }
        }
    }));

test('lookat covers non-cmap glyph arms and returns source side channels', () => {
    const state = withScreenBuffers({
        context: { warntype: {} },
        flags: {},
        iflags: {},
        level: new GameMap(),
        u: { ux: 10, uy: 10, uz: { dnum: 0, dlevel: 1 }, uprops: [] },
    });
    monst_globals_init(state);
    const monster = newMonster({
        data: state.mons[PM_SAMURAI],
        mx: 3,
        my: 4,
        mhp: 10,
        mhpmax: 10,
    });
    state.level.monsters[3][4] = monster;
    state.viz_array = Array.from({ length: 21 }, () => new Uint8Array(80));
    state.viz_array[4][3] = COULD_SEE | IN_SIGHT;
    state.level.at = (x, y) => x === 3 && y === 4
        ? {}
        : undefined;
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: GLYPH_MON_MALE_OFF + PM_SAMURAI };
    const monsterResult = lookat(3, 4, state);
    assert.equal(monsterResult.pm, state.mons[PM_SAMURAI]);
    assert.match(monsterResult.buf, /hatamoto/u);
    assert.equal(howmonseen(monster, state) & 1, 1);

    // pager.c look_at_monster() uses trapname() for visible trapped monsters
    // and records that the description revealed the trap.
    const bearTrap = { tx: 3, ty: 4, ttyp: BEAR_TRAP, tseen: false };
    state.level.traps.push(bearTrap);
    monster.mtrapped = true;
    assert.match(lookat(3, 4, state).buf, /trapped in a bear trap/u);
    assert.equal(bearTrap.tseen, true);

    state.level.at = (x, y) => x === 3 && y === 4
        ? {}
        : undefined;
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: GLYPH_INVIS_OFF };
    assert.equal(
        lookat(3, 4, state).buf,
        'remembered, unseen, creature',
    );
    state.level.at = (x, y) => x === 3 && y === 4
        ? {}
        : undefined;
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: GLYPH_NOTHING_OFF };
    assert.equal(lookat(3, 4, state).buf, 'dark part of a room');
    state.level.at = () => undefined;
    glyph_buffer_at(3, 4, state).glyphinfo = null;
    assert.equal(lookat(3, 4, state).buf, 'unexplored area');

    state.level.at = (x, y) => x === 3 && y === 4
        ? {}
        : undefined;
    glyph_buffer_at(3, 4, withScreenBuffers(state)).glyphinfo = { glyph: GLYPH_WARNING_OFF + 2 };
    assert.equal(
        lookat(3, 4, state).buf,
        'unknown creature causing you anxiety',
    );
});

test('lookat routes the exceptional self and swallowed source arms', () => {
    const selfState = withScreenBuffers({
        flags: { female: false },
        iflags: {},
        plname: 'merlin',
        u: {
            umonnum: 343,
            umonster: 343,
            ux: 3,
            uy: 4,
            uprops: [],
            uz: { dnum: 0, dlevel: 1 },
        },
        urace: { adj: 'human', mnum: 0 },
        mons: { 343: { pmnames: ['wizard', 'wizard', 'wizard'] } },
        level: { at: () => undefined },
    });
    const selfResult = lookat(3, 4, selfState);
    assert.equal(selfResult.buf, 'human wizard called merlin');

    const swallowedState = withScreenBuffers({
        context: {},
        flags: {},
        iflags: {},
        level: new GameMap(),
        u: {
            ux: 3,
            uy: 4,
            uz: { dnum: 0, dlevel: 1 },
            uprops: [],
            uswallow: true,
        },
        mons: {},
    });
    const holder = newMonster({
        data: { pmnames: ['kraken', 'kraken', 'kraken'], mflags1: 0 },
        mx: 3,
        my: 4,
    });
    swallowedState.u.ustuck = holder;
    swallowedState.level.at = () => undefined;
    assert.match(lookat(2, 4, swallowedState).buf, /^interior of /u);

    selfState.u.utrap = 1;
    selfState.u.utraptype = TT_BURIEDBALL;
    assert.match(self_lookat(selfState), /tethered to something buried/u);
});

// pager.c:look_all uses explicit cmode, fixed coordinate widths and decoded
// glyph cells. The independent ordinary list fixture supplies real hero state.
test('look_all applies every C coordinate mode and the NONE fallback', async () => {
    const [segment] = loadWhatisMonsterObjectListRecipe().segments;
    await runSegment({ ...segment, moves: ' ' });
    const { ux: x, uy: y } = game.u;
    const modes = [
        // pager.c2039 substitutes MAP for NONE; MAP appends the alignment
        // space only for single-digit y, then right-aligns to eight cells.
        [GPCOORDS_NONE, `<${x},${y}>`, `<${x},${y}>${y < 10 ? ' ' : ''}`.padStart(8)],
        [GPCOORDS_MAP, `<${x},${y}>`, `<${x},${y}>${y < 10 ? ' ' : ''}`.padStart(8)],
        // COMPASS alone uses 'you'; COMFULL formats the hero as '(here)'.
        [GPCOORDS_COMPASS, 'you', '(here)'.padStart(12)],
        [GPCOORDS_COMFULL, '(here)', '(here)'.padStart(12)],
        // The terminal status/top row account for source SCREEN y+2.
        [GPCOORDS_SCREEN, `[${String(y + 2).padStart(2, '0')},${String(x).padStart(2, '0')}]`, `[${String(y + 2).padStart(2, '0')},${String(x).padStart(2, '0')}]`],
    ];
    for (const [mode, position, prefix] of modes) {
        game.iflags.getpos_coords = mode;
        let rows;
        game._preNhgetchHook = () => {
            rows = game.nhDisplay.grid.map(row => row.map(cell => cell.ch).join('').trimEnd());
        };
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        await look_all(true, true, game);
        assert.equal(rows[0], `Monsters currently shown near ${position}:`);
        assert.ok(rows.some(row => row.startsWith(`${prefix}  @  `)));
        assert.equal(game.iflags.getpos_coords, mode);
    }
});

test('look_all includes the source invisible and warning descriptions', async () => {
    const [segment] = loadWhatisMonsterObjectListRecipe().segments;
    await runSegment({ ...segment, moves: ' ' });
    // Clear the shown map, then install adjacent source glyphs. These rows
    // have no monster pointer, unlike live-monster descriptions.
    for (let y = 0; y < 21; ++y)
        for (let x = 1; x < 80; ++x)
            glyph_buffer_at(x, y).glyphinfo = { glyph: NO_GLYPH };
    const x = game.u.ux, y = game.u.uy;
    glyph_buffer_at(x, y).glyphinfo = { glyph: GLYPH_INVIS_OFF };
    // warnindx 1 is def_warnsyms' 'unknown creature causing you concern'.
    glyph_buffer_at(x + 1, y).glyphinfo = { glyph: GLYPH_WARNING_OFF + 1 };
    game.iflags.getpos_coords = GPCOORDS_COMPASS;
    let rows;
    game._preNhgetchHook = () => {
        rows = game.nhDisplay.grid.map(row => row.map(cell => cell.ch).join('').trimEnd());
    };
    game.nhDisplay.pushKey(' '.charCodeAt(0));
        game.nhDisplay.pushKey(' '.charCodeAt(0));
    await look_all(true, true, game);
    assert.equal(rows[2], `${'(here)'.padStart(12)}  I  remembered, unseen, creature`);
    assert.equal(rows[3], `${'(east)'.padStart(12)}  1  unknown creature causing you concern`);
});

// Source canspotself gates both the hero row and the abbreviated-compass
// header. A warning row still keeps the text window nonempty.
test('look_all hides an unsensed invisible hero and names your position', async () => {
    const [segment] = loadWhatisMonsterObjectListRecipe().segments;
    await runSegment({ ...segment, moves: ' ' });
    // Clear live neighboring monsters as well as glyphs so a hero-square
    // lookup cannot accidentally describe one of the fixture's monsters.
    game.level.monlist = null;
    for (let y = 0; y < 21; ++y)
        for (let x = 1; x < 80; ++x)
            glyph_buffer_at(x, y).glyphinfo = { glyph: NO_GLYPH };
    const x = game.u.ux, y = game.u.uy;
    glyph_buffer_at(x, y).glyphinfo = { glyph: GLYPH_MON_MALE_OFF + game.u.umonnum };
    glyph_buffer_at(x + 1, y).glyphinfo = { glyph: GLYPH_WARNING_OFF + 1 };
    // No blindness, see-invisible, telepathy or detection: Invisible is the
    // source reason that the hero cannot spot herself.
    game.u.uprops[INVIS] = { intrinsic: 1 };
    game.u.uprops[SEE_INVIS] = {};
    game.u.uprops[BLINDED] = {};
    game.u.uprops[TELEPAT] = {};
    game.iflags.getpos_coords = GPCOORDS_COMPASS;
    let rows;
    game._preNhgetchHook = () => {
        rows = game.nhDisplay.grid.map(row => row.map(cell => cell.ch).join('').trimEnd());
    };
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    await look_all(true, true, game);
    assert.equal(rows[0], 'Monsters currently shown near your position:');
    assert.ok(rows.every(row => !row.includes('human wizard called')));
    assert.match(rows[2], /unknown creature causing you concern$/u);
});

// The Healer of this recipe carries a stethoscope at inventory letter c, as
// its recording under recordings/pager.c/ shows. The single space is the
// same setup key the tests above use: an unbound command that leaves her at
// the command prompt, with an empty canned queue and the "Unknown command"
// message still unacknowledged on the top line.
function loadItemActionsLookupSegment() {
    const recipe = JSON.parse(readFileSync(
        new URL('../recipes/pager.c/item-actions-lookup-independent.session.json', import.meta.url),
        'utf8',
    ));
    return { ...recipe.segments[0], moves: WHATIS_SETUP };
}

test('do_look reads the item-actions canned keys as characters and looks the item up',
    async () => {
        // iactions.c itemactions_pushkeys() IA_WHATIS_OBJ queues dowhatis,
        // 'i' and the inventory letter; js/iactions.js pushes both keys as
        // one-character strings. pager.c do_look()'s 'i' arm reads the letter
        // through display_inventory() and checkfile()s singular(xname) of the
        // item, whose data.base text is pinned from the C source here.
        await runSegment(loadItemActionsLookupSegment());
        const dataBase = readFileSync(
            new URL('../nethack-c/upstream/dat/data.base', import.meta.url), 'utf8',
        ).split('\n');
        const firstLine = dataBase[dataBase.indexOf('stethoscope') + 1].replace(/^\t/u, '');
        cmdq_add_key(CQ_CANNED, 'i', game);
        cmdq_add_key(CQ_CANNED, 'c', game);
        let rows = [];
        game._preNhgetchHook = () => {
            rows = game.nhDisplay.grid.map(row => row.map(cell => cell.ch).join('').trimEnd());
        };
        // The text window first flushes the unacknowledged top line with a
        // More prompt (wintty.c tty_display_nhwindow); the second space
        // dismisses the data.base text window itself.
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        game.nhDisplay.pushKey(' '.charCodeAt(0));
        assert.equal(await do_look(0, null, game), ECMD_OK);
        assert.ok(rows.some(row => row.includes(firstLine)), rows.join('\n'));
        assert.equal(game.command_queue[CQ_CANNED].length, 0);
        assert.equal(game.nhDisplay.inputQueueLength, 0);
    });

test('a queued y answer takes the screen arm of do_look', async () => {
    // pager.c do_look() `case 'y': case '/':` keeps the old y|n question's
    // yes answer. No C case records it: the only queued key a C producer
    // hands do_look() is iactions.c's 'i', and getpos.c adds its keys to
    // CQ_REPEAT only when iflags.remember_getpos is set, which nothing in
    // src/*.c sets. The constructed queue pins the arm instead.
    await runSegment(loadItemActionsLookupSegment());
    // Skip the first-use getpos tip, and with !verbose do_look() asks the
    // short "Pick ..." question while getpos.c omits its instructions line,
    // so the pushed keys below reach getpos() itself.
    game.flags.tips = false;
    game.flags.verbose = false;
    cmdq_add_key(CQ_CANNED, 'y'.charCodeAt(0), game);
    // The direct call stands in for the command key C reads before
    // do_look(), which clears TOPLINE_NEED_MORE in tty_nhgetch()
    // (wintty.c:4101-4102), so the short "Pick" question starts a new top
    // line without a More prompt.
    acknowledgeTopline(game);
    // getpos.c's ';' pick is LOOK_ONCE: it describes the hero's own square and ends
    // do_look()'s loop without checkfile()'s More-info question.
    game.nhDisplay.pushKey(';'.charCodeAt(0));
    assert.equal(await do_look(0, null, game), ECMD_OK);
    assert.match(game._ttyToplines, /^@ .*human healer called ItemLookupA\)$/u);
    assert.equal(game.nhDisplay.inputQueueLength, 0);
});

test('any other queued key returns from do_look without a look', async () => {
    // pager.c do_look() `default: case 'q': return ECMD_OK;`. The keys below
    // cover the code form, the one-character string form this port's
    // producers also use, and the NUL that a non-key node leaves in C's `i`.
    await runSegment(loadItemActionsLookupSegment());
    const toplines = game._ttyToplines;
    for (const key of ['q', 'l'.charCodeAt(0), 0]) {
        cmdq_add_key(CQ_CANNED, key, game);
        assert.equal(await do_look(0, null, game), ECMD_OK, String(key));
        assert.equal(game.command_queue[CQ_CANNED].length, 0, String(key));
    }
    assert.equal(game._ttyToplines, toplines);
    assert.equal(game.nhDisplay.inputQueueLength, 0);
});

test('do_supplemental_info tells the Orc Town story for a named horde orc', async () => {
    // pager.c do_supplemental_info() (2253-2318): an orc whose name has
    // " of " belongs to the horde that sacked Orc Town and " the Fence" is
    // its receiver; the text follows a y_n question, and without_asking (a
    // verbose pick) never sets yes_to_moreinfo, so it shows nothing. Named
    // orcs appear only in the Orc Town variant of Minetown, which no cheap
    // recipe reaches, so this constructed call pins the branch.
    await runSegment(loadItemActionsLookupSegment());
    const hillOrc = game.mons[PM_HILL_ORC];
    const source = readFileSync(
        new URL('../nethack-c/upstream/src/pager.c', import.meta.url), 'utf8',
    );
    const suptext1 = [...source.match(/suptext1\[\] = \{([^}]*)\}/u)[1]
        .matchAll(/"([^"]*)"/gu)].map((match) => match[1]);
    assert.equal(suptext1.length, 8);
    const toplines = game._ttyToplines;
    let rows = [];
    game._preNhgetchHook = () => {
        rows = game.nhDisplay.grid.map(row => row.map(cell => cell.ch).join('').trimEnd());
    };

    // Not an orc, or an orc without a horde name: no question, no key read.
    await do_supplemental_info('Grund of the Hill Orcs', game.mons[PM_SAMURAI], false, game);
    await do_supplemental_info('Grund', hillOrc, false, game);
    // without_asking: the C quirk shows nothing even for a horde orc.
    await do_supplemental_info('Grund of the Hill Orcs', hillOrc, true, game);
    assert.equal(game._ttyToplines, toplines);
    assert.deepEqual(rows, []);

    // wintty.c tty_yn_function() first flushes the unacknowledged top line
    // with a More prompt, then reads the answer; the last space dismisses
    // the horde text, whose first "%s" is the orc and second the horde.
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    game.nhDisplay.pushKey('y'.charCodeAt(0));
    game.nhDisplay.pushKey(' '.charCodeAt(0));
    await do_supplemental_info('Grund of the Hill Orcs', hillOrc, false, game);
    assert.match(game._ttyToplines, /More info about "Grund of the Hill Orcs"\?/u);
    assert.ok(rows.some(row => row.includes(suptext1[0].replace('%s', 'Grund of the Hill Orcs'))), rows.join('\n'));
    assert.ok(rows.some(row => row.includes(suptext1[7].replace('%s', 'the Hill Orcs'))), rows.join('\n'));
    assert.equal(game.nhDisplay.inputQueueLength, 0);
});
