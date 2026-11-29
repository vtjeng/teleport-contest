import assert from 'node:assert/strict';
import { acknowledgeTopline } from './acknowledge-topline.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GameDisplay } from '../js/game_display.js';

import {
    AIR,
    BLINDED,
    CLOUD,
    COLNO,
    COULD_SEE,
    D_CLOSED,
    DB_FLOOR,
    DB_ICE,
    DRAWBRIDGE_UP,
    DOOR,
    M_AP_FURNITURE,
    OBJ_FLOOR,
    PROT_FROM_SHAPE_CHANGERS,
    TELEPAT,
    THRONE,
    CORR,
    DO_MOVE,
    DOMOVE_WALK,
    DUST,
    FLYING,
    FROMOUTSIDE,
    FOUNTAIN,
    HEADSTONE,
    ICE,
    I_SPECIAL,
    OBJ_INVENT,
    LAST_PROP,
    LEVITATION,
    LAVAWALL,
    LEFT_SIDE,
    MAX_CARR_CAP,
    MAX_TYPE,
    MELT_ICE_AWAY,
    LAVAPOOL,
    MAXNROFROOMS,
    PARANOID_SWIM,
    PASSES_WALLS,
    PIT,
    POOL,
    ROOM,
    ROOMOFFSET,
    ROT_CORPSE,
    ROWNO,
    RUN_CRAWL,
    RUN_LEAP,
    RUN_STEP,
    RUN_TPORT,
    SINK,
    SDOOR,
    STONE,
    STAIRS,
    STEALTH,
    TEST_TRAV,
    TIP_SWIM,
    TRAVP_TRAVEL,
    TRAVP_VALID,
    TRAVP_GUESS,
    TIMER_OBJECT,
    TT_INFLOOR,
    WT_ELF,
    WT_WEIGHTCAP_SPARE,
    WT_WEIGHTCAP_STRCON,
    WT_WOUNDEDLEG_REDUCT,
    W_ARMF,
    WOUNDED_LEGS,
    ZOMBIFY_MON,
} from '../js/const.js';
import {
    carryingTooMuchToMove,
    crawl_destination,
    cmp_weights,
    disturb_buried_zombies,
    domove,
    dump_weights,
    end_running,
    findtravelpath,
    furniture_present,
    hero_tread_disturbs_buried_zombies,
    in_town,
    invocation_pos,
    inv_weight,
    long_to_any,
    lookaround,
    maybe_smudge_engr,
    monstinroom,
    nomul,
    domove_attackmon_at,
    notice_mons_cmp,
    monst_to_any,
    obj_to_any,
    pooleffects,
    preflightDomoveDestination,
    requireSimpleHeroDestination,
    runmode_delay_output,
    runStopsBeforeMonster,
    spot_checks,
    spoteffects,
    swim_move_danger,
    switch_terrain,
    test_move,
    terrain_changed_under_hero,
    u_simple_floortyp,
    uint_to_any,
    unmul,
    weight_cap,
} from '../js/hack.js';
import { game, initialGb, resetGame } from '../js/gstate.js';
import { Boots_on } from '../js/do_wear.js';
import { GameMap } from '../js/game.js';
import { initRng } from '../js/rng.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { vision_reset } from '../js/vision.js';
import {
    M1_FLY, M2_ROCKTHROW, PM_CAVE_SPIDER, PM_COCKATRICE, PM_GRID_BUG, PM_HUMAN,
    PM_LURKER_ABOVE,
    PM_IRON_PIERCER, PM_SOLDIER, PM_XORN,
    S_PIERCER, monst_globals_init,
} from '../js/monsters.js';
import {
    ARMOR_CLASS, BOULDER, CORPSE, DAGGER, HELMET, LEVITATION_BOOTS,
    LOW_BOOTS,
    objects_globals_init,
} from '../js/objects.js';
import { newMonster, place_monster } from '../js/monst.js';
import { init_dummyobj, mksobj, newObject, place_object, set_corpsenm } from '../js/mkobj.js';
import { addinv, sobj_at } from '../js/invent.js';
import { setuwep } from '../js/wield.js';
import {
    peek_timer,
    start_timer,
    timeout_globals_init,
} from '../js/timeout.js';
import { _doWearInternals } from '../js/do_wear.js';
import { expectTerminated } from './expect-terminated.mjs';
import { windowsUp } from './test-fixtures/windows-up.mjs';
import { withScreenBuffers } from './screen-buffer-fixture.mjs';

const HACK_SOURCE = readFileSync('nethack-c/upstream/src/hack.c', 'utf8');
const HACK_JS_SOURCE = readFileSync('js/hack.js', 'utf8');
const EAT_SOURCE = readFileSync('nethack-c/upstream/src/eat.c', 'utf8');
const EAT_JS_SOURCE = readFileSync('js/eat.js', 'utf8');
const DO_WEAR_JS_SOURCE = readFileSync('js/do_wear.js', 'utf8');

test('slippery ice uses the source snow-boots description check', () => {
    const cStart = HACK_SOURCE.indexOf('slippery_ice_fumbling(void)');
    const cEnd = HACK_SOURCE.indexOf('\nboolean\nu_maybe_impaired', cStart);
    const jsStart = HACK_JS_SOURCE.indexOf(
        'export function slippery_ice_fumbling(',
    );
    const jsEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c impaired_movement', jsStart,
    );
    assert.ok(cStart >= 0 && cEnd > cStart);
    assert.ok(jsStart >= 0 && jsEnd > jsStart);
    assert.match(HACK_SOURCE.slice(cStart, cEnd),
        /objdescr_is\(uarmf, "snow boots"\)/u);
    assert.match(HACK_JS_SOURCE,
        /import \{ init_objects, objdescr_is \} from '\.\/o_init\.js';/u);
    assert.match(HACK_JS_SOURCE.slice(jsStart, jsEnd),
        /objdescr_is\(state\.uarmf, 'snow boots', state\)/u);
});

test('losehp C source writes the lethal state before done()', () => {
    assert.match(
        HACK_SOURCE,
    /losehp\(int n, const char \*knam, schar k_format\)[\s\S]*?if \(Upolyd\)[\s\S]*?u\.mh -= n;[\s\S]*?rehumanize\(\);[\s\S]*?u\.uhp -= n;[\s\S]*?svk\.killer\.format = k_format;[\s\S]*?Strcpy\(svk\.killer\.name, knam \? knam : ""\);[\s\S]*?urgent_pline\("You die\.\.\."\);[\s\S]*?done\(DIED\)/,
    );
});

test('invocation_pos matches the C level and coordinate predicate', () => {
    assert.match(
        HACK_SOURCE,
        /invocation_pos\(coordxy x, coordxy y\)[\s\S]*?Invocation_lev\(&u\.uz\)[\s\S]*?x == svi\.inv_pos\.x && y == svi\.inv_pos\.y/,
    );
    const state = {
        u: { uz: { dnum: 0, dlevel: 9 } },
        dungeons: [{ flags: { hellish: true }, num_dunlevs: 10 }],
        inv_pos: { x: 31, y: 12 },
    };
    assert.equal(invocation_pos(31, 12, state), true);
    assert.equal(invocation_pos(30, 12, state), false);
    assert.equal(invocation_pos(31, 11, state), false);

    const nonInvocationLevel = {
        ...state,
        u: { uz: { dnum: 0, dlevel: 8 } },
    };
    assert.equal(invocation_pos(31, 12, nonInvocationLevel), false);
    assert.equal(invocation_pos(31, 12, { ...state, inv_pos: null }), false);
});

function buriedObject(otyp, x, y, next = null) {
    return {
        nobj: next,
        otyp,
        ox: x,
        oy: y,
        timed: 0,
    };
}

function treadState(overrides = {}) {
    const uprops = [];
    uprops[LEVITATION] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    uprops[FLYING] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    uprops[STEALTH] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    return {
        u: { uprops, usteed: null },
        // WT_ELF / 2 is the inclusive source threshold for a heavy tread.
        youmonst: { data: { cwt: WT_ELF / 2 } },
        ...overrides,
    };
}

function terrainProperties() {
    return Array.from({ length: LAST_PROP + 1 }, () => ({
        intrinsic: 0,
        extrinsic: 0,
        blocked: 0,
    }));
}

function terrainState(currentTyp, previousTyp = STAIRS) {
    const locations = new Map([
        ['4,4', { typ: previousTyp }],
        ['5,4', { typ: currentTyp }],
    ]);
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    return windowsUp({
        u: {
            ux: 5, uy: 4, ux0: 4, uy0: 4, uinwater: false,
            // C stores BLevitation/BFlying in each property's blocked mask.
            uprops: terrainProperties(),
        },
        level: {
            at: (x, y) => locations.get(`${x},${y}`),
            flags: {},
            // C m_at() reads the initialized monster coordinate grid even
            // when the square is empty.
            monsters: Array.from({ length: COLNO }, () => []),
        },
        // svl.lastseentyp, which classify_terrain() reads; pickup.c
        // check_here() has recorded both squares in play.
        lastseentyp: Array.from({ length: COLNO }, (_, x) => (
            x === 4 ? { 4: previousTyp } : x === 5 ? { 4: currentTyp } : []
        )),
        iflags: { terrain_typ: previousTyp },
        flags: { terrainstatus: true },
        context: { run: 0 },
        disp: { botl: false },
    });
}

function smudgeState(engravings) {
    const uprops = [];
    uprops[LEVITATION] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    return {
        u: {
            ux: 5,
            uy: 4,
            uprops,
            uswallow: false,
            usteed: null,
            uundetected: false,
            weapon_skills: [],
        },
        youmonst: {
            data: { mflags1: 0, msize: 2, mattk: [] },
        },
        level: {
            at: () => ({ typ: ROOM }),
            traps: [],
        },
        head_engr: engravings,
    };
}

function engraving(x, y, type, next = null) {
    return {
        engr_x: x,
        engr_y: y,
        engr_type: type,
        engr_txt: ['_', '_', '_'],
        nowipeout: false,
        nxt_engr: next,
    };
}

test('weight_cap defers Boots_on levitation and restores blocked masks', () => {
    const cStart = HACK_SOURCE.indexOf('\nweight_cap(void)');
    const cEnd = HACK_SOURCE.indexOf('\n/* returns how far beyond', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart);
    const cWeightCap = HACK_SOURCE.slice(cStart, cEnd);
    assert.match(cWeightCap,
        /save_ELev = ELevitation, save_BLev = BLevitation[\s\S]*?ga\.afternmv == Boots_on[\s\S]*?ELevitation &= ~W_ARMF;\s*float_vs_flight\(\);[\s\S]*?BLevitation &= ~I_SPECIAL;[\s\S]*?if \(Levitation[\s\S]*?!Flying[\s\S]*?EWounded_legs & LEFT_SIDE[\s\S]*?EWounded_legs & RIGHT_SIDE[\s\S]*?ELevitation = save_ELev;\s*BLevitation = save_BLev;\s*float_vs_flight\(\);/u);

    const jsStart = HACK_JS_SOURCE.indexOf('export function weight_cap(');
    const jsEnd = HACK_JS_SOURCE.indexOf('\nfunction inventory_weight(', jsStart);
    assert.ok(jsStart >= 0 && jsEnd > jsStart);
    const jsWeightCap = HACK_JS_SOURCE.slice(jsStart, jsEnd);
    assert.match(jsWeightCap,
        /state\.afternmv === Boots_on[\s\S]*?state\.u\.uprops\[LEVITATION\]\.extrinsic &= ~W_ARMF;\s*float_vs_flight\(state\);[\s\S]*?state\.u\.uprops\[LEVITATION\]\.blocked &= ~I_SPECIAL;[\s\S]*?Flying\(state\.u\)[\s\S]*?saveELevitation[\s\S]*?saveBLevitation[\s\S]*?float_vs_flight\(state\);/u);

    function capacityState() {
        const state = resetGame();
        const uprops = [];
        uprops[LEVITATION] = {
            intrinsic: 0, extrinsic: W_ARMF, blocked: I_SPECIAL,
        };
        uprops[FLYING] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
        uprops[WOUNDED_LEGS] = {
            intrinsic: 0, extrinsic: LEFT_SIDE, blocked: 0,
        };
        uprops[STEALTH] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
        state.u = {
            acurr: { a: [18, 10, 10, 10, 10, 10] },
            abon: [0, 0, 0, 0, 0, 0],
            atemp: [0, 0, 0, 0, 0, 0],
            uprops,
            umonnum: 0,
            umonster: 0,
            usteed: null,
            utrap: 1,
            utraptype: TT_INFLOOR,
            uz: { dnum: 0, dlevel: 1 },
        };
        state.youmonst = { data: {} };
        state.afternmv = Boots_on;
        return state;
    }

    // Strength 18 and Constitution 10 give 25 * (18 + 10) + 50 = 750.
    // The trapped-floor I_SPECIAL masks levitation and flight; one wounded
    // leg then subtracts the source 100-unit reduction while Boots_on defers
    // the levitation boots' carrying benefit.
    const state = capacityState();
    const levitation = state.u.uprops[LEVITATION];
    const deferred = weight_cap(state);
    assert.equal(deferred,
        WT_WEIGHTCAP_STRCON * (18 + 10) + WT_WEIGHTCAP_SPARE
            - WT_WOUNDEDLEG_REDUCT);
    assert.equal(levitation.extrinsic, W_ARMF);
    assert.equal(levitation.blocked, I_SPECIAL);
    assert.equal(state.u.uprops[FLYING].blocked & I_SPECIAL, I_SPECIAL);

    // Removing the single wounded-leg bit restores the full unpolymorphed
    // formula while the same Boots_on callback still suppresses flight.
    state.u.uprops[WOUNDED_LEGS].extrinsic = 0;
    assert.equal(weight_cap(state),
        WT_WEIGHTCAP_STRCON * (18 + 10) + WT_WEIGHTCAP_SPARE);

    // After Boots_on is no longer pending, the same worn levitation boots
    // provide the source full-capacity arm, even though floor trapping sets
    // BLevitation's I_SPECIAL block again after the calculation.
    state.afternmv = null;
    assert.equal(weight_cap(state), MAX_CARR_CAP);
    assert.equal(levitation.extrinsic, W_ARMF);
    assert.equal(levitation.blocked, I_SPECIAL);

    // C also clears only I_SPECIAL while calculating: intrinsic levitation
    // blocked by a floor trap temporarily supplies full capacity, then both
    // original property fields are restored before returning.
    const intrinsic = capacityState();
    intrinsic.afternmv = null;
    intrinsic.u.uprops[LEVITATION] = {
        intrinsic: 1, extrinsic: 0, blocked: I_SPECIAL,
    };
    const intrinsicLevitation = intrinsic.u.uprops[LEVITATION];
    assert.equal(weight_cap(intrinsic), MAX_CARR_CAP);
    assert.equal(intrinsicLevitation.intrinsic, 1);
    assert.equal(intrinsicLevitation.extrinsic, 0);
    assert.equal(intrinsicLevitation.blocked, I_SPECIAL);
    resetGame();
});

test('hero tread uses the source weight and grounded-property gates', () => {
    const grounded = treadState();
    assert.equal(hero_tread_disturbs_buried_zombies(grounded), true);

    // One unit below WT_ELF / 2 isolates the inclusive weight boundary.
    const light = treadState({ youmonst: { data: { cwt: WT_ELF / 2 - 1 } } });
    assert.equal(hero_tread_disturbs_buried_zombies(light), false);

    for (const property of [LEVITATION, FLYING, STEALTH]) {
        const elevated = treadState();
        elevated.u.uprops[property].extrinsic = 1;
        assert.equal(
            hero_tread_disturbs_buried_zombies(elevated),
            false,
            `active property ${property}`,
        );
    }

    const flyingSteed = treadState();
    flyingSteed.u.usteed = { data: { mflags1: M1_FLY } };
    assert.equal(hero_tread_disturbs_buried_zombies(flyingSteed), false);
    flyingSteed.u.uprops[FLYING].blocked = 1;
    assert.equal(hero_tread_disturbs_buried_zombies(flyingSteed), true);

    const blockedStealth = treadState();
    blockedStealth.u.uprops[STEALTH] = {
        intrinsic: 1,
        extrinsic: 0,
        blocked: 1,
    };
    assert.equal(
        hero_tread_disturbs_buried_zombies(blockedStealth),
        true,
    );
});

test('monstinroom skips dead monsters and matches species by identity', () => {
    const level = new GameMap();
    const roomno = 2;
    level.rooms[roomno] = {
        lx: 10, ly: 5, hx: 14, hy: 9, rtype: 0,
    };
    level.at(12, 7).roomno = roomno + ROOMOFFSET;
    const soldier = { pmidx: PM_SOLDIER };
    const equalButDistinct = { pmidx: PM_SOLDIER };
    const live = {
        data: soldier, mhp: 5, mx: 12, my: 7, nmon: null,
    };
    const dead = {
        data: soldier, mhp: 0, mx: 12, my: 7, nmon: live,
    };
    level.monlist = dead;
    const state = { level };

    assert.equal(monstinroom(soldier, roomno, state), live);
    assert.equal(monstinroom(equalButDistinct, roomno, state), null);
    level.at(12, 7).roomno = 0;
    assert.equal(monstinroom(soldier, roomno, state), null);
});

test('furniture_present checks inclusive bounds and irregular interiors', () => {
    const level = new GameMap();
    const roomno = 1;
    level.rooms[roomno] = {
        lx: 10,
        ly: 5,
        hx: 14,
        hy: 9,
        irregular: true,
        roomnoidx: roomno,
    };
    const state = { level };
    const corner = level.at(14, 9);
    corner.typ = THRONE;
    corner.roomno = roomno + ROOMOFFSET;
    corner.edge = false;

    assert.equal(furniture_present(THRONE, roomno, state), true);
    corner.edge = true;
    assert.equal(furniture_present(THRONE, roomno, state), false);
    corner.edge = false;
    corner.typ = ROOM;
    assert.equal(furniture_present(THRONE, roomno, state), false);
});

test('furniture_present reads a subroom by its svr.rooms[] index', () => {
    // hack.c:3485 indexes svr.rooms[roomno], and gs.subrooms[] starts at
    // svr.rooms[MAXNROFROOMS + 1] (decl.c:1169), so the first subroom's index
    // is MAXNROFROOMS + 1. The parent is top-level room 0; the subroom is a
    // 3x3 room at (20-22, 4-6) with a throne in its centre (21, 5), the shape
    // a Lua des.room nested in another room produces.
    const level = new GameMap();
    const subroomIndex = MAXNROFROOMS + 1;
    const subroom = {
        lx: 20, ly: 4, hx: 22, hy: 6, irregular: false,
        roomnoidx: subroomIndex, nsubrooms: 0, sbrooms: [],
    };
    level.rooms[0] = {
        lx: 15, ly: 2, hx: 30, hy: 10, irregular: false,
        roomnoidx: 0, nsubrooms: 1, sbrooms: [subroom],
    };
    level.rooms[1] = { hx: -1 };
    level.nroom = 1;
    const state = { level, subrooms: [subroom, { hx: -1 }] };
    level.at(21, 5).typ = THRONE;

    assert.equal(furniture_present(THRONE, subroomIndex, state), true);
    // The parent's bounds also cover the throne; C's inside_room() for a
    // regular room tests only the bounds, so the parent finds it too.
    assert.equal(furniture_present(THRONE, 0, state), true);
    level.at(21, 5).typ = ROOM;
    assert.equal(furniture_present(THRONE, subroomIndex, state), false);
});

test('legal-move terrain switching classifies only at the source gate', async () => {
    // botl.c reserves pseudo-type 39 for ordinary floor status.
    const X_FLOOR = 39;
    const fountain = terrainState(FOUNTAIN);
    assert.equal(terrain_changed_under_hero(fountain), true);
    await switch_terrain(fountain);
    assert.equal(fountain.iflags.terrain_typ, FOUNTAIN);
    assert.equal(fountain.disp.botl, true);

    const running = terrainState(FOUNTAIN);
    running.context.run = 1;
    assert.equal(terrain_changed_under_hero(running), true);
    await switch_terrain(running);
    assert.equal(running.iflags.terrain_typ, FOUNTAIN);
    assert.equal(running.disp.botl, false);

    const unchanged = terrainState(ROOM, ROOM);
    unchanged.iflags.terrain_typ = STAIRS;
    assert.equal(terrain_changed_under_hero(unchanged), false);
    assert.equal(unchanged.iflags.terrain_typ, STAIRS);

    // iflags.terrain_typ == MAX_TYPE is spoteffects()'s "none of the above"
    // marker, and forces the call even when the square did not change.
    const forced = terrainState(ROOM, ROOM);
    forced.iflags.terrain_typ = MAX_TYPE;
    assert.equal(terrain_changed_under_hero(forced), true);
    await switch_terrain(forced);
    assert.equal(forced.iflags.terrain_typ, X_FLOOR);
    assert.equal(forced.disp.botl, true);
});

test('switch_terrain preserves source blocked masks and transition messages', async () => {
    // hack.c:3178-3217.  The blocked terrain arm records FROMOUTSIDE and
    // emits one You_cant() line for each currently effective property.
    assert.match(HACK_SOURCE, /BLevitation \|= FROMOUTSIDE/u);
    assert.match(HACK_SOURCE, /BFlying \|= FROMOUTSIDE/u);
    const blocked = terrainState(STONE);
    // switch_terrain() emits two adjacent pline() calls. Model the production
    // TTY topline so C's TOPLINE_NEED_MORE state joins them on one line.
    blocked.nhDisplay = new GameDisplay(null);
    blocked.u.uprops[LEVITATION].intrinsic = 1;
    blocked.u.uprops[FLYING].extrinsic = 1;
    await switch_terrain(blocked);
    assert.equal(blocked.u.uprops[LEVITATION].blocked, FROMOUTSIDE);
    assert.equal(blocked.u.uprops[FLYING].blocked, FROMOUTSIDE);
    assert.equal(blocked.disp.botl, true);
    assert.equal(
        blocked._ttyToplines,
        "You can't levitate in here.  You can't fly in here.",
    );

    // Leaving the obstruction clears only FROMOUTSIDE.  A different blocked
    // reason survives, and the flight branch runs its canonical float check
    // before its source message.
    const clear = terrainState(FOUNTAIN);
    clear.nhDisplay = new GameDisplay(null);
    // Keep levitation inactive so float_vs_flight() does not add C's
    // I_SPECIAL obstruction bit to the flying property.
    clear.u.uprops[LEVITATION].intrinsic = 0;
    clear.u.uprops[LEVITATION].blocked = FROMOUTSIDE | 1;
    clear.u.uprops[FLYING].intrinsic = 1;
    clear.u.uprops[FLYING].blocked = FROMOUTSIDE;
    await switch_terrain(clear);
    assert.equal(clear.u.uprops[LEVITATION].blocked, 1);
    assert.equal(clear.u.uprops[FLYING].blocked, 0);
    assert.equal(
        clear._ttyToplines,
        'You start to float in the air!  You start flying.',
    );
    assert.equal(clear.disp.botl, true);
});

test('pooleffects rereads levitation and flight after leaving water', async () => {
    // hack.c:pooleffects() calls set_uinwater(0), which calls switch_terrain()
    // before its separate entering-liquid test. On LAVAWALL, switch_terrain
    // blocks the previously active Flight property, so the later C test must
    // see that updated property and enter lava_effects().
    const start = HACK_SOURCE.indexOf('\npooleffects(');
    const end = HACK_SOURCE.indexOf('\nvoid\nspoteffects(', start);
    const cPooleffects = HACK_SOURCE.slice(start, end);
    assert.match(cPooleffects,
        /set_uinwater\(0\);[\s\S]*?if \(!u\.ustuck && !Levitation && !Flying && is_pool_or_lava/u);
    // hack.c restores vision by calling docrt() before setting the deferred
    // full-recalculation flag. display.c docrt_flags() brackets its memory
    // repaint with vision_recalc(2) and vision_recalc(0), and so does JS
    // docrt() itself.
    const jsPooleffects = HACK_JS_SOURCE.slice(
        HACK_JS_SOURCE.indexOf('export async function pooleffects('),
        HACK_JS_SOURCE.indexOf('\nexport async function spoteffects(',
            HACK_JS_SOURCE.indexOf('export async function pooleffects(')),
    );
    assert.match(jsPooleffects,
        /await set_uinwater\(false, state, rawEnv\);[\s\S]*?await docrt\(\);\s*state\.vision_full_recalc = 1;/u);

    // Seed 840041 selects reproducible downstream lava-effect draws; (5,4) is
    // an ordinary interior square for the LAVAWALL transition, and 20 HP keeps
    // the fixture alive to observe that branch without a rescue hook.
    resetGame();
    const state = game;
    initRng(840041);
    state.u = {
        ux: 5,
        uy: 4,
        uz: { dnum: 0, dlevel: 1 },
        uinwater: true,
        uprops: [],
        usteed: null,
        uhp: 20,
    };
    state.u.uprops[LEVITATION] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.u.uprops[FLYING] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    state.level = new GameMap();
    state.level.at(5, 4).typ = LAVAWALL;
    state.flags = { terrainstatus: false };
    state.iflags = { in_lava_effects: 1 };
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    windowsUp(state);
    state.unported = new Set();
    // docrt's cleared vision buffer redraws the hero's square, which reads
    // the initialized form just as a live game does.
    monst_globals_init(state);
    state.u.umonnum = state.u.umonster = PM_HUMAN;
    state.youmonst = { data: state.mons[PM_HUMAN] };
    // A live level has completed vision_reset before pooleffects redraws it.
    vision_reset(state);

    await pooleffects(false, state, { message: async () => {} });

    assert.equal(state.u.uinwater, false);
    assert.equal(state.u.uprops[FLYING].blocked, FROMOUTSIDE);
    // The recursive guard returns before lava_effects() does anything else;
    // its debugpline0() prints nothing without DEBUGFILES.
    assert.equal(state.unported.size, 0);
    resetGame();
});

test('crawl_destination follows the source goodpos and diagonal gates', async () => {
    assert.match(
        HACK_SOURCE,
        /crawl_destination\(coordxy x, coordxy y\)[\s\S]*?if \(!goodpos\(x, y, &gy\.youmonst, 0\)\)[\s\S]*?if \(x == u\.ux \|\| y == u\.uy\)[\s\S]*?if \(NODIAG\(u\.umonnum\)\)[\s\S]*?if \(Passes_walls\)[\s\S]*?block_door\(x, y\)/u,
    );
    await runSegment({
        seed: 840032,
        datetime: '20310314150927',
        nethackrc: 'OPTIONS=name:CrawlDestination,role:Healer,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,pettype:none,!acoustics',
        moves: '',
    });
    const { ux, uy } = game.u;
    const east = game.level.at(ux + 1, uy);
    const northeast = game.level.at(ux + 1, uy - 1);
    const north = game.level.at(ux, uy - 1);
    for (const location of [east, northeast, north]) {
        location.typ = ROOM;
        location.flags = 0;
    }
    game.level.monsters[ux + 1][uy] = null;
    game.level.monsters[ux + 1][uy - 1] = null;
    game.level.objects[ux + 1][uy] = null;
    game.level.objects[ux + 1][uy - 1] = null;

    assert.equal(await crawl_destination(ux + 1, uy, game), true);
    assert.equal(await crawl_destination(ux + 1, uy - 1, game), true);

    const humanForm = game.u.umonnum;
    const humanSpecies = game.youmonst.data;
    game.u.umonnum = PM_GRID_BUG;
    game.youmonst.data = game.mons[PM_GRID_BUG];
    assert.equal(await crawl_destination(ux + 1, uy - 1, game), false);
    game.u.umonnum = humanForm;
    game.youmonst.data = humanSpecies;

    northeast.typ = DOOR;
    northeast.flags = D_CLOSED;
    assert.equal(await crawl_destination(ux + 1, uy - 1, game), false);
});

test('a sink only disturbs active, unblocked levitation', async () => {
    // hack.c:3353-3354, spoteffects()'s only IS_FURNITURE arm:
    // `if (IS_SINK(levl[u.ux][u.uy].typ) && Levitation) dosinkfall();`
    // FROMOUTSIDE is innate levitation in dosinkfall(), so it takes the
    // no-damage wobble arm and retains the source bit.
    const active = terrainState(SINK, SINK);
    active.u.uprops[LEVITATION].intrinsic = FROMOUTSIDE;
    await spoteffects(false, active);
    assert.equal(active._ttyToplines,
        'You wobble unsteadily for a moment.');
    assert.equal(active.u.uprops[LEVITATION].intrinsic, FROMOUTSIDE);

    for (const field of ['intrinsic', 'extrinsic']) {
        // A blocked property makes C's Levitation false for dosinkfall().
        // Arriving on a sink from a sink makes terrain_changed_under_hero()
        // false, so switch_terrain() does not run and the sink guard is the
        // first thing a blocked hero meets -- and must not stop.
        const settled = terrainState(SINK, SINK);
        settled.u.uprops[LEVITATION][field] = 1;
        settled.u.uprops[LEVITATION].blocked = I_SPECIAL;
        await spoteffects(false, settled);
    }

    // Neither term alone reaches it. A sink under a hero with no levitation
    // falls through to check_here(), and a levitating hero on any other
    // terrain never asks.
    const sinkOnly = terrainState(SINK);
    sinkOnly.level.objects = [];
    await spoteffects(false, sinkOnly);

    const levitationOnly = terrainState(FOUNTAIN);
    levitationOnly.u.uprops[LEVITATION].intrinsic = 1;
    levitationOnly.level.objects = [];
    await spoteffects(false, levitationOnly);
});

test('sink levitation fall touches a wielded cockatrice corpse', async () => {
    // C hack.c:spoteffects -> dosinkfall -> trap.c:selftouch. The fall damage
    // must be survivable so corpse contact owns the terminal consequence.
    await runSegment({
        seed: 2026102021,
        datetime: '20340819101112',
        nethackrc: 'OPTIONS=name:SinkTouch,role:Wizard,race:human,gender:male,'
            + 'align:neutral,!legacy,!tutorial,!splash_screen,pettype:none',
        moves: '',
    });
    const state = game;
    const { ux, uy } = state.u;
    state.level.at(ux, uy).typ = SINK;
    state.u.uprops[LEVITATION].extrinsic = 1;
    state.u.uhp = state.u.uhpmax = 100;
    const corpse = mksobj(CORPSE, false, false, { state });
    set_corpsenm(corpse, PM_COCKATRICE, { state });
    const wielded = addinv(corpse, { state });
    await setuwep(wielded, { state });
    assert.equal(state.uwep, wielded);
    assert.equal(wielded.where, OBJ_INVENT);
    state.nhDisplay.onEmptyQueue = () => 32;
    assert.equal(state.unported.has('polyself.c selftouch'), false);

    await expectTerminated(() => spoteffects(false, state));

    assert.ok(state.u.uhp < 100, 'the sink fall reached its damage branch');
    assert.equal(state.unported.has('polyself.c selftouch'), false,
        'the sink fall uses its real selftouch callee');
    assert.equal(state.program_state.gameover, true);
    assert.equal(state.killer.name, 'a cockatrice corpse');
});

test('dosinkfall removes levitation gear and reports it in C order', () => {
    const cStart = HACK_SOURCE.indexOf('\ndosinkfall(void)');
    const cEnd = HACK_SOURCE.indexOf('\n/* intended to be called only on ROCKs', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart);
    const cDosinkfall = HACK_SOURCE.slice(cStart, cEnd);
    assert.match(cDosinkfall,
        /Ring_off\(obj\);\s*off_msg\(obj\);/u);
    assert.match(cDosinkfall,
        /Boots_off\(\);\s*off_msg\(obj\);/u);

    const jsStart = HACK_JS_SOURCE.indexOf('export async function dosinkfall(');
    const jsEnd = HACK_JS_SOURCE.indexOf('\n// C ref: hack.c dopush', jsStart);
    assert.ok(jsStart >= 0 && jsEnd > jsStart);
    const jsDosinkfall = HACK_JS_SOURCE.slice(jsStart, jsEnd);
    assert.match(jsDosinkfall,
        /await Ring_off\(ring, state\);\s*await off_msg\(ring, state\);/u);
    assert.match(jsDosinkfall,
        /await Boots_off\(state\);\s*await off_msg\(boots, state\);/u);
    assert.match(DO_WEAR_JS_SOURCE,
        /export async function off_msg\(otmp, state, message = ttyPline\)/u);
});

test('sink arrival stops pending real levitation-boots donning before gear cleanup', async () => {
    const state = { ...resetGame() };
    objects_globals_init(state);
    monst_globals_init(state);
    const uprops = terrainProperties();
    uprops[FLYING].intrinsic = FROMOUTSIDE;
    state.u = {
        ux: 5, uy: 4, ux0: 5, uy0: 4, uinwater: false, usteed: null,
        uz: { dnum: 0, dlevel: 1 }, umonnum: PM_HUMAN,
        uprops, uroleplay: { nudist: false },
    };
    state.youmonst = { data: state.mons[PM_HUMAN] };
    state.level = new GameMap();
    state.level.at(5, 4).typ = SINK;
    state.flags = { terrainstatus: false, verbose: true };
    state.iflags = { terrain_typ: SINK };
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    windowsUp(state);
    state.context = { run: 0, travel: 0, travel1: 0, mv: 0 };
    state.unported = new Set();

    const boots = newObject({
        otyp: LEVITATION_BOOTS,
        oclass: ARMOR_CLASS,
        where: OBJ_INVENT,
        quan: 1,
        nobj: null,
        owornmask: 0,
        known: false,
    });
    state.invent = boots;
    await _doWearInternals.accessory_or_armor_on(boots, state);
    assert.strictEqual(state.uarmf, boots);
    assert.strictEqual(state.afternmv, Boots_on);
    assert.ok(state.multi < 0);
    assert.ok(state.u.uprops[LEVITATION].extrinsic & W_ARMF);

    await spoteffects(false, state);

    assert.equal(state.afternmv, null);
    assert.equal(state.uarmf, null);
    assert.equal(boots.owornmask & W_ARMF, 0);
    assert.equal(state.u.uprops[LEVITATION].extrinsic & W_ARMF, 0);
    assert.match(state._ttyToplines, /^You stop putting on /u);

    // An already-worn ordinary boot has no pending callback and is not
    // removed by the no-fall sink branch.
    const control = { ...resetGame() };
    objects_globals_init(control);
    monst_globals_init(control);
    const controlProps = terrainProperties();
    controlProps[LEVITATION].intrinsic = FROMOUTSIDE;
    controlProps[FLYING].intrinsic = FROMOUTSIDE;
    control.u = {
        ux: 5, uy: 4, ux0: 5, uy0: 4, uinwater: false, usteed: null,
        uz: { dnum: 0, dlevel: 1 }, umonnum: PM_HUMAN,
        uprops: controlProps, uroleplay: { nudist: false },
    };
    control.youmonst = { data: control.mons[PM_HUMAN] };
    control.level = new GameMap();
    control.level.at(5, 4).typ = SINK;
    control.flags = { terrainstatus: false, verbose: true };
    control.iflags = { terrain_typ: SINK };
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    windowsUp(control);
    control.context = { run: 0, travel: 0, travel1: 0, mv: 0 };
    const ordinaryBoots = newObject({
        otyp: LOW_BOOTS, oclass: ARMOR_CLASS, where: OBJ_INVENT,
        quan: 1, owornmask: W_ARMF,
    });
    control.uarmf = ordinaryBoots;
    control.invent = ordinaryBoots;
    await spoteffects(false, control);
    assert.strictEqual(control.uarmf, ordinaryBoots);
    assert.equal(control.afternmv ?? null, null);
    assert.doesNotMatch(control._ttyToplines, /stop putting on/u);
});

test('anything converters reuse and overwrite the shared C union', () => {
    const state = {};
    const mon = { m_id: 7 };
    const obj = { o_id: 9 };
    const first = uint_to_any(0xFFFFFFFF + 2, state);
    assert.equal(first.a_uint, 1);
    assert.strictEqual(long_to_any(14.9, state), first);
    assert.deepEqual(first, {
        a_uint: 0, a_long: 14, a_monst: null, a_obj: null,
    });
    assert.strictEqual(monst_to_any(mon, state), first);
    assert.strictEqual(first.a_monst, mon);
    assert.strictEqual(obj_to_any(obj, state), first);
    assert.strictEqual(first.a_obj, obj);
    assert.equal(first.a_monst, null);
});

test('notice distance comparator and simplified floor type follow hack.c', () => {
    const state = {
        u: { ux: 10, uy: 10, uprops: [] },
        youmonst: { data: { mflags1: 0 } },
        level: new GameMap(),
    };
    state.u.uprops[LEVITATION] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.u.uprops[FLYING] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    assert.equal(notice_mons_cmp(
        { mx: 11, my: 10 }, { mx: 12, my: 12 }, state,
    ), -7);
    state.level.at(11, 10).typ = ROOM;
    assert.equal(u_simple_floortyp(11, 10, state), ROOM);
});

test('hack.c waterwall call sites use the canonical coordinate predicate', () => {
    const simpleStart = HACK_SOURCE.indexOf('u_simple_floortyp(coordxy');
    const simpleEnd = HACK_SOURCE.indexOf('\n/* maybe show', simpleStart);
    const simpleC = HACK_SOURCE.slice(simpleStart, simpleEnd);
    const poolStart = HACK_SOURCE.indexOf('pooleffects(\n    boolean newspot)');
    const poolEnd = HACK_SOURCE.indexOf('\nvoid\nspoteffects', poolStart);
    const poolC = HACK_SOURCE.slice(poolStart, poolEnd);
    const simpleJsStart = HACK_JS_SOURCE.indexOf('export function u_simple_floortyp(');
    const simpleJsEnd = HACK_JS_SOURCE.indexOf('\n}', simpleJsStart) + 2;
    const simpleJs = HACK_JS_SOURCE.slice(simpleJsStart, simpleJsEnd);
    const poolJsStart = HACK_JS_SOURCE.indexOf('export async function pooleffects(');
    const poolJsEnd = HACK_JS_SOURCE.indexOf('\n}', poolJsStart) + 2;
    const poolJs = HACK_JS_SOURCE.slice(poolJsStart, poolJsEnd);

    assert.match(simpleC, /if\s*\(is_waterwall\(x, y\)\)/u);
    assert.match(poolC, /!Wwalking\s*\|\|\s*is_waterwall\(u\.ux,\s*u\.uy\)/u);
    assert.match(simpleJs, /if\s*\(is_waterwall\(x, y, state\)\)/u);
    assert.match(poolJs, /!waterWalking\s*\|\|\s*isWaterWall/u);
    assert.match(poolJs, /const isWaterWall = is_waterwall\(u\.ux, u\.uy, state\)/u);
});

test('moverock_core consumes the C liquid-push result before dopush', async () => {
    const cStart = HACK_SOURCE.indexOf(
        'moverock_core(coordxy sx, coordxy sy)\n{',
    );
    const cEnd = HACK_SOURCE.indexOf('\n/*\n *  still_chewing()', cStart);
    const jsStart = HACK_JS_SOURCE.indexOf('async function moverock_core(');
    const jsEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c test_move', jsStart,
    );
    assert.ok(cStart >= 0 && cEnd > cStart && jsStart >= 0 && jsEnd > jsStart);
    const cBody = HACK_SOURCE.slice(cStart, cEnd);
    const jsBody = HACK_JS_SOURCE.slice(jsStart, jsEnd);
    const cLiquid = cBody.indexOf('if (boulder_hits_pool(otmp, rx, ry, TRUE))');
    assert.ok(cLiquid >= 0);
    assert.ok(cBody.indexOf('disturb_buried_zombies(sx, sy);') < cLiquid);
    assert.match(cBody.slice(cLiquid),
        /if \(boulder_hits_pool\(otmp, rx, ry, TRUE\)\)\s+continue;/u);
    assert.match(jsBody,
        /await boulder_hits_pool\(otmp, rx, ry, true, helperEnv\)\)\s+continue;/u);

    // An independently chosen ordinary push places the boulder one square
    // ahead of the hero and a pool two squares ahead; rn2(10)=1 follows the
    // source fill branch so the consumed Boolean must restart the pile scan.
    await runSegment({
        seed: 202610031,
        datetime: '20431003091500',
        nethackrc: 'OPTIONS=name:LiquidPush,role:Healer,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,pettype:none,!acoustics',
        moves: '',
    });
    const sx = game.u.ux;
    const sy = game.u.uy;
    const bx = sx + 1;
    const rx = sx + 2;
    for (const [x, y, typ] of [
        [sx, sy, ROOM], [bx, sy, ROOM], [rx, sy, POOL],
    ]) {
        const location = game.level.at(x, y);
        location.typ = typ;
        location.flags = 0;
        game.level.monsters[x][y] = null;
        game.level.objects[x][y] = null;
    }
    game.level.traps = [];
    game.u.dx = 1;
    game.u.dy = 0;
    game.context.run = 0;
    const boulder = init_dummyobj(newObject(), BOULDER, 1, game);
    const visionHooks = { blockPoint: () => {}, recalcBlockPoint: () => {} };
    place_object(boulder, bx, sy, { state: game, hooks: visionHooks });
    const draws = [];
    const accepted = await test_move(sx, sy, 1, 0, DO_MOVE, game, {
        random: { rn2: (n) => { draws.push(n); return 1; } },
        message: async () => {},
        newsym: () => {},
        wakeNear: async () => {},
        hooks: visionHooks,
    });

    assert.equal(accepted, true);
    assert.equal(draws[0], 10,
        'the source liquid helper owns the first random choice');
    assert.equal(game.level.at(rx, sy).typ, ROOM);
    assert.equal(sobj_at(BOULDER, bx, sy, game), null);
});

test('moverock_core and cannot_push keep the complete C return paths', async () => {
    const cannotStart = HACK_SOURCE.indexOf(
        'staticfn int\ncannot_push(struct obj *otmp',
    );
    const cannotEnd = HACK_SOURCE.indexOf(
        '\nstaticfn void\nrock_disappear_msg', cannotStart,
    );
    const coreStart = HACK_SOURCE.indexOf(
        'moverock_core(coordxy sx, coordxy sy)\n{',
    );
    const coreEnd = HACK_SOURCE.indexOf('\n/*\n *  still_chewing()', coreStart);
    const jsCannotStart = HACK_JS_SOURCE.indexOf(
        'async function cannot_push(otmp, sx, sy, state, env)',
    );
    const jsCannotEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c rock_disappear_msg', jsCannotStart,
    );
    const jsCoreStart = HACK_JS_SOURCE.indexOf('async function moverock_core(');
    const jsCoreEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c test_move', jsCoreStart,
    );
    assert.ok(cannotStart >= 0 && cannotEnd > cannotStart);
    assert.ok(coreStart >= 0 && coreEnd > coreStart);
    assert.ok(jsCannotStart >= 0 && jsCannotEnd > jsCannotStart);
    assert.ok(jsCoreStart >= 0 && jsCoreEnd > jsCoreStart);

    const cannotC = HACK_SOURCE.slice(cannotStart, cannotEnd);
    const cannotJs = HACK_JS_SOURCE.slice(jsCannotStart, jsCannotEnd);
    const coreC = HACK_SOURCE.slice(coreStart, coreEnd);
    const coreJs = HACK_JS_SOURCE.slice(jsCoreStart, jsCoreEnd);
    assert.match(cannotC, /autopick_testobj\(otmp, TRUE\)/u);
    assert.match(cannotC, /could_move_onto_boulder\(sx, sy\)/u);
    assert.match(cannotJs, /autopick_testobj\(otmp, true, state\)/u);
    assert.match(cannotJs, /sokoban_guilt\(state\)/u);
    assert.doesNotMatch(cannotJs, /UnsupportedHeroMoveBoundaryError/u);
    assert.equal((coreC.match(/return cannot_push\(otmp, sx, sy\);/gu) ?? []).length, 5);
    assert.equal((coreJs.match(/return await cannot_push\(otmp, sx, sy, state, effectEnv\);/gu) ?? []).length, 5);
    assert.match(coreC, /case PIT:[\s\S]*?flooreffects\(otmp, rx, ry, "fall"\)/u);
    assert.match(coreJs, /case PIT:[\s\S]*?flooreffects\(otmp, rx, ry, 'fall', effectEnv\)/u);
    assert.doesNotMatch(coreJs, /throw new UnsupportedHeroMoveBoundaryError/u);
});

test('still_chewing awards iron nutrition before dissolving bars at both callers', () => {
    const cStart = HACK_SOURCE.indexOf(
        'still_chewing(coordxy x, coordxy y)\n{',
    );
    const cEnd = HACK_SOURCE.indexOf('\nvoid\nmovobj(', cStart);
    const jsStart = HACK_JS_SOURCE.indexOf(
        'export async function still_chewing(x, y, state = game) {',
    );
    const jsEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c movobj', jsStart,
    );
    assert.ok(cStart >= 0 && cEnd > cStart);
    assert.ok(jsStart >= 0 && jsEnd > jsStart);

    const cBody = HACK_SOURCE.slice(cStart, cEnd);
    const jsBody = HACK_JS_SOURCE.slice(jsStart, jsEnd);
    const cBarsStart = cBody.indexOf('} else if (lev->typ == IRONBARS)');
    const cBarsEnd = cBody.indexOf('} else if (lev->typ == SDOOR)', cBarsStart);
    const jsBarsStart = jsBody.indexOf('} else if (lev.typ === IRONBARS)');
    const jsBarsEnd = jsBody.indexOf('} else if (lev.typ === SDOOR)', jsBarsStart);
    const cBars = cBody.slice(cBarsStart, cBarsEnd);
    const jsBars = jsBody.slice(jsBarsStart, jsBarsEnd);
    assert.match(cBars,
        /int nut = \(int\) objects\[HEAVY_IRON_BALL\]\.oc_weight;[\s\S]*?morehungry\(-nut\);[\s\S]*?dissolve_bars\(x, y\);/u);
    assert.match(jsBars,
        /const nut = Math\.trunc\(state\.objects\[HEAVY_IRON_BALL\]\.oc_weight\);[\s\S]*?await morehungry\(-nut, state\);[\s\S]*?await dissolve_bars\(x, y, state\);/u);
    assert.doesNotMatch(jsBars, /note_unported/u);

    const testMoveCStart = HACK_SOURCE.indexOf(
        'test_move(\n    coordxy ux, coordxy uy,',
    );
    const testMoveCEnd = HACK_SOURCE.indexOf(
        '\nstaticfn boolean\nfindtravelpath', testMoveCStart,
    );
    const testMoveC = HACK_SOURCE.slice(testMoveCStart, testMoveCEnd);
    const testMoveJSStart = HACK_JS_SOURCE.indexOf(
        'export async function test_move(',
    );
    const testMoveJSEnd = HACK_JS_SOURCE.indexOf(
        '\n// C ref: hack.c crawl_destination', testMoveJSStart,
    );
    const testMoveJS = HACK_JS_SOURCE.slice(testMoveJSStart, testMoveJSEnd);
    assert.equal((testMoveC.match(/still_chewing\(x, y\)/gu) ?? []).length, 4);
    assert.match(testMoveJS,
        /typeof env\.stillChewing === 'function'[\s\S]*?still_chewing\(targetX, targetY, state\)/u);

    const doeatCStart = EAT_SOURCE.indexOf('doeat(void)\n{');
    const doeatCEnd = EAT_SOURCE.indexOf('\nstaticfn ', doeatCStart);
    const doeatC = EAT_SOURCE.slice(doeatCStart, doeatCEnd);
    const doeatJSStart = EAT_JS_SOURCE.indexOf('export async function doeat(');
    const doeatJSEnd = EAT_JS_SOURCE.indexOf('\n// C ref:', doeatJSStart + 10);
    const doeatJS = EAT_JS_SOURCE.slice(doeatJSStart, doeatJSEnd);
    assert.match(doeatC,
        /if \(otmp == &hands_obj\)[\s\S]*?still_chewing\(u\.ux, u\.uy\)[\s\S]*?IRONBARS/u);
    assert.match(doeatJS,
        /if \(otmp === hands_obj\)[\s\S]*?still_chewing\(u\.ux, u\.uy, state\)[\s\S]*?IRONBARS/u);
});

test('a blocked boulder can be stepped over and picked up by a giant', async () => {
    await runSegment({
        seed: 202610102,
        datetime: '20431010101500',
        nethackrc: 'OPTIONS=name:GiantBoulder,role:Healer,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,pettype:none,!acoustics',
        moves: '',
    });
    const sx = game.u.ux;
    const sy = game.u.uy;
    const bx = sx + 1;
    const rx = sx + 2;
    assert.ok(rx < COLNO);
    for (const [x, typ] of [[sx, ROOM], [bx, ROOM], [rx, STONE]]) {
        const location = game.level.at(x, sy);
        location.typ = typ;
        location.flags = 0;
        game.level.monsters[x][sy] = null;
        game.level.objects[x][sy] = null;
    }
    game.level.traps = [];
    game.u.dx = 1;
    game.u.dy = 0;
    game.context.nopick = 0;
    game.context.run = 0;
    game.flags.pickup = true;
    game.flags.pickup_types = [];
    game.youmonst.data = {
        ...game.youmonst.data,
        mflags2: (game.youmonst.data.mflags2 ?? 0) | M2_ROCKTHROW,
    };
    const boulder = init_dummyobj(newObject(), BOULDER, 1, game);
    const visionHooks = { blockPoint: () => {}, recalcBlockPoint: () => {} };
    place_object(boulder, bx, sy, { state: game, hooks: visionHooks });
    const messages = [];
    const accepted = await test_move(sx, sy, 1, 0, DO_MOVE, game, {
        message: async (line) => { messages.push(line); },
        hooks: visionHooks,
    });

    assert.equal(accepted, true);
    assert.ok(messages.includes('You try to move the boulder, but in vain.'));
    assert.ok(messages.includes('However, you easily pick it up.'));
    assert.equal(sobj_at(BOULDER, bx, sy, game), boulder);
    assert.equal(sobj_at(BOULDER, rx, sy, game), null);
});

function swimDangerState(destinationTyp = POOL) {
    const level = new GameMap();
    level.at(10, 10).typ = ROOM;
    level.at(11, 10).typ = destinationTyp;
    level.at(11, 10).seenv = 1;
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    return windowsUp({
        level,
        u: {
            ux: 10,
            uy: 10,
            uinwater: false,
            usteed: null,
            uprops: [],
        },
        youmonst: { data: { mflags1: 0, mmove: 12 } },
        context: { nopick: 0, tips: 0 },
        flags: { paranoia_bits: PARANOID_SWIM, tips: false },
    });
}

test('known liquid warning passes the walking seam and stops before arrival',
    async () => {
        // hack.c test_move():1255 admits POOL. domove_core():2852 then calls
        // swim_move_danger(), whose known unsafe liquid arm returns TRUE when
        // paranoid_confirm:Swim is set, before domove_core() changes u.ux.
        const state = swimDangerState();
        assert.doesNotThrow(
            () => preflightDomoveDestination(11, 10, state),
        );
        assert.equal(await swim_move_danger(11, 10, state), true);
        assert.equal(
            state._ttyToplines,
            'You avoid stepping into the pool of water.',
        );
        assert.deepEqual([state.u.ux, state.u.uy], [10, 10]);

        // teleport.c teleds() does not call swim_move_danger(); its arrival
        // on the pool goes straight to spoteffects(), as the independent C
        // recording recordings/teleport.c/dragon-teleports-onto-pool shows,
        // so the shared seam admits it for that caller too.
        assert.doesNotThrow(
            () => requireSimpleHeroDestination(11, 10, state),
        );
    });

test('known lava warning passes the walking seam and stops before arrival',
    async () => {
        // hack.c test_move():1255 admits LAVAPOOL because IS_OBSTRUCTED(typ)
        // is `typ < POOL`; domove_core():2852 then asks swim_move_danger(),
        // whose visible paranoid lava arm prints the warning before movement.
        const state = swimDangerState(LAVAPOOL);
        assert.doesNotThrow(
            () => preflightDomoveDestination(11, 10, state),
        );
        assert.equal(await swim_move_danger(11, 10, state), true);
        assert.equal(
            state._ttyToplines,
            'You avoid stepping into the molten lava.',
        );
        assert.deepEqual([state.u.ux, state.u.uy], [10, 10]);

        // teleport.c teleds() does not call swim_move_danger(); teleok()
        // owns whether the hero may land on lava, as the independent C
        // recording recordings/teleport.c/wizard-teleport-onto-lava-levitating
        // shows, so the shared seam admits it for that caller too.
        assert.doesNotThrow(
            () => requireSimpleHeroDestination(11, 10, state),
        );
    });

test('a secret door reaches test_move instead of preflight refusal', async () => {
    const state = {
        level: new GameMap(),
        u: {
            ux: 10,
            uy: 10,
            uinwater: false,
            usteed: null,
            uprops: [],
        },
        youmonst: { data: { mflags1: 0, mmove: 12 } },
        context: { nopick: 0, run: 0, tips: 0 },
        flags: { mention_walls: false, mention_decor: false, pickup: false },
    };
    state.level.at(10, 10).typ = ROOM;
    state.level.at(11, 10).typ = SDOOR;

    // hack.c test_move():1011 includes SDOOR through IS_OBSTRUCTED and
    // returns FALSE silently when mention_walls is off. The preflight seam
    // must therefore admit the command instead of throwing first.
    assert.doesNotThrow(
        () => preflightDomoveDestination(11, 10, state),
    );
    assert.equal(
        await test_move(10, 10, 1, 0, DO_MOVE, state),
        false,
    );
});

test('unknown ceiling hider follows C movement without an attack', async () => {
    // hack.c domove_attackmon_at():1968-1972 skips do_attack() when the target
    // is still mundetected, unsensed, and neither a hides-under monster nor an
    // eel. hack.c domove_core():2921-2926 also skips pet displacement for a
    // still-undetected hider; spoteffects() then surprises it and calls
    // mnexto(). The independent seed keeps this fixture's setup repeatable.
    await runSegment({
        seed: 2026101401,
        datetime: '20451014101500',
        nethackrc: 'OPTIONS=name:HiddenLurker,role:Healer,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,!acoustics,!autopickup',
        moves: ' ',
    });
    const state = game;
    acknowledgeTopline(state);
    state.u.uprops[BLINDED] = { intrinsic: 10, extrinsic: 0, blocked: 0 };
    state.flags.safe_dog = true;
    state.flags.pickup = false;
    state.level.monlist = null;
    state.level.traps = [];
    const x = state.u.ux + 1;
    const y = state.u.uy;
    state.level.at(x, y).typ = ROOM;
    state.level.monsters[x][y] = null;
    state.level.objects[x][y] = null;
    const lurker = newMonster({
        data: state.mons[PM_LURKER_ABOVE],
        mhp: 20,
        mhpmax: 20,
        mcanmove: true,
        mcansee: true,
        mpeaceful: true,
        mundetected: true,
    });
    place_monster(lurker, x, y, state);
    state.context.move = 1;
    state.context.run = 0;
    state.u.dx = 1;
    state.u.dy = 0;
    state.domoveAttempting = DOMOVE_WALK;

    assert.doesNotThrow(
        () => preflightDomoveDestination(x, y, state),
        'preflight must leave this C no-attack movement branch available',
    );
    assert.deepEqual(
        await domove_attackmon_at(lurker, x, y, state),
        { used: false, displace: false },
    );
    await domove(state);
    assert.deepEqual([state.u.ux, state.u.uy], [x, y]);
    assert.equal(lurker.mundetected, 0);
    assert.equal(lurker.mpeaceful, 0);
    assert.notDeepEqual([lurker.mx, lurker.my], [x, y]);
});

test('liquid admission follows test_move mode and m-prefix source order', async () => {
    // hack.c test_move():1181-1203 applies the known-liquid filter only to
    // non-DO_MOVE travel and trap probes. Its ordinary DO_MOVE path returns
    // TRUE at 1253-1254, after which domove_core() asks swim_move_danger().
    assert.match(
        HACK_SOURCE,
        /if \(svc\.context\.run == 8 && \(mode != DO_MOVE\)/u,
    );
    assert.match(HACK_SOURCE, /\/\* OK, it is a legal place to move\. \*\//u);

    const travel = swimDangerState();
    travel.context.run = 8;
    assert.equal(
        await test_move(10, 10, 1, 0, TEST_TRAV, travel),
        false,
        'known liquid remains filtered from non-DO_MOVE travel',
    );

    // Each variation follows a FALSE arm of hack.c swim_move_danger(): an
    // unseen pool, a forced m-prefix step, or disabled paranoid_confirm:Swim.
    // All three must pass the walking admission seam and leave arrival effects
    // to the committed movement path.
    const cases = [
        ['unseen pool', (state) => { state.level.at(11, 10).seenv = 0; }],
        ['m-prefix', (state) => { state.context.nopick = 1; }],
        ['no paranoid warning', (state) => {
            state.flags.paranoia_bits = 0;
        }],
    ];
    for (const [name, change] of cases) {
        const state = swimDangerState();
        change(state);
        assert.doesNotThrow(
            () => preflightDomoveDestination(11, 10, state),
            name,
        );
        assert.equal(
            await test_move(10, 10, 1, 0, DO_MOVE, state),
            true,
            name,
        );
        assert.equal(await swim_move_danger(11, 10, state), false, name);
    }

    // The same source predicates apply to lava. The m-prefix path must set
    // TIP_SWIM and continue without consuming an avoid prompt.
    for (const [name, change] of cases) {
        const state = swimDangerState(LAVAPOOL);
        change(state);
        assert.doesNotThrow(
            () => preflightDomoveDestination(11, 10, state),
            `lava ${name}`,
        );
        assert.equal(
            await test_move(10, 10, 1, 0, DO_MOVE, state),
            true,
            `lava ${name}`,
        );
        assert.equal(
            await swim_move_danger(11, 10, state),
            false,
            `lava ${name}`,
        );
    }

    const forced = swimDangerState();
    forced.context.nopick = 1;
    await swim_move_danger(11, 10, forced);
    assert.equal(forced.context.tips & (1 << TIP_SWIM), 1 << TIP_SWIM);

    // pickup.c:702-709 still calls describe_decor() for an autopickup move
    // carrying context.nopick.  Once pickup.c's owner is admitted, hack.c's
    // preflight must not reject that source-ordered movement just because the
    // mention_decor option is enabled.
    const decoratedNoPick = swimDangerState();
    decoratedNoPick.context.nopick = 1;
    decoratedNoPick.flags.mention_decor = true;
    assert.doesNotThrow(
        () => preflightDomoveDestination(11, 10, decoratedNoPick),
        'm-prefix liquid movement keeps C pickup decor order',
    );
});

test('air and cloud terrain pass the movement admission seam', () => {
    // rm.h:139 defines IS_AIR as AIR or CLOUD, and hack.c test_move():1253
    // returns TRUE for both because neither type enters an obstacle arm.
    for (const terrain of [AIR, CLOUD]) {
        const state = swimDangerState();
        state.level.at(11, 10).typ = terrain;
        assert.doesNotThrow(
            () => preflightDomoveDestination(11, 10, state),
            `terrain type ${terrain} reaches test_move()`,
        );
        assert.doesNotThrow(
            () => requireSimpleHeroDestination(11, 10, state),
            `terrain type ${terrain} reaches the direct caller seam`,
        );
    }
});

test('spoteffects calls pickup only for an enabled ordinary arrival',
    async () => {
        const disabled = terrainState(ROOM, ROOM);
        // pickup() resets this source field before any early return. Keeping
        // the sentinel proves pick=false did not call it.
        disabled.gp = { pickup_encumbrance: 7 };
        await spoteffects(false, disabled);
        assert.equal(disabled.gp.pickup_encumbrance, 7);

        const dismounting = terrainState(ROOM, ROOM);
        dismounting.gp = { pickup_encumbrance: 7 };
        dismounting.in_steed_dismounting = true;
        await spoteffects(true, dismounting);
        assert.equal(dismounting.gp.pickup_encumbrance, 7);
    });

test('spoteffects piercer uses the canonical worn hard-helmet slot',
    async () => {
        const cStart = HACK_SOURCE.indexOf('\nvoid\nspoteffects(');
        const cEnd = HACK_SOURCE.indexOf('\nmonstinroom(', cStart);
        const cSpoteffects = HACK_SOURCE.slice(cStart, cEnd);
        assert.match(cSpoteffects,
            /else if \(hard_helmet\(uarmh\)\)\s*\{\s*pline\("Its blow glances off your %s\."/u);
        const jsStart = HACK_JS_SOURCE.indexOf(
            'export async function spoteffects(',
        );
        const jsEnd = HACK_JS_SOURCE.indexOf('\nexport function monstinroom(',
            jsStart);
        const jsSpoteffects = HACK_JS_SOURCE.slice(jsStart, jsEnd);
        assert.match(jsSpoteffects,
            /if \(hard_helmet\(state\.uarmh, state\)\)\s*\{\s*await message\([\s\S]*?helm_simple_name\(state\.uarmh, state\)/u);
        assert.doesNotMatch(jsSpoteffects, /hard_helmet\(u\.uarmh/u);

        // worn.c's W_ARMH table writes the player slot on game state itself.
        const wornSource = readFileSync('js/worn.js', 'utf8');
        assert.match(wornSource,
            /mask: W_ARMH, field: 'uarmh'/u);

        const state = resetGame();
        objects_globals_init(state);
        monst_globals_init(state);
        state.level = new GameMap();
        state.level.monlist = null;
        // (5,4) is an interior ROOM square with eight ROOM neighbors; that
        // lets spoteffects finish its source-required mnexto() relocation.
        state.u = {
            ux: 5, uy: 4, ux0: 5, uy0: 4,
            uinwater: false, uswallow: false,
            // AC 10 plus the injected minimum rnd(20)=1 makes the unprotected
            // source arm hit; 20 HP keeps that mistaken hit observable.
            uac: 10, uhp: 20,
            umonnum: PM_HUMAN,
            uprops: terrainProperties(),
        };
        state.youmonst = { data: state.mons[PM_HUMAN] };
        state.level.at(5, 4).typ = ROOM;
        // This inclusive patch includes the center and all eight adjacent
        // ROOM squares required by the monster's end-of-effect relocation.
        for (let x = 4; x <= 6; ++x) {
            for (let y = 3; y <= 5; ++y)
                state.level.at(x, y).typ = ROOM;
        }
        state.iflags = { terrain_typ: ROOM };
        // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
        windowsUp(state);
        state.flags = { terrainstatus: false };
        state.unported = new Set();
        // HELMET is the source iron hard helmet; store it only in the C uarmh
        // slot on state, leaving the old nested-field lookup empty.
        state.uarmh = newObject({
            otyp: HELMET,
            oclass: state.objects[HELMET].oc_class,
            quan: 1,
            dknown: true,
        });
        assert.equal(state.u.uarmh, undefined);

        const piercer = newMonster({
            data: state.mons[PM_IRON_PIERCER],
            mhp: 20,
            mhpmax: 20,
            mcanmove: true,
        });
        assert.equal(piercer.data.mlet, S_PIERCER);
        place_monster(piercer, state.u.ux, state.u.uy, state);

        const messages = [];
        const randomCalls = [];
        const random = {
            rn2(bound) {
                randomCalls.push(['rn2', bound]);
                // The zero offset makes enexto's deterministic ring shuffle
                // reproducible without affecting the piercer attack branch.
                return 0;
            },
            rnd(bound) {
                randomCalls.push(['rnd', bound]);
                // The minimum value would force the source attack to hit if
                // hard_helmet() failed to read the canonical slot.
                return 1;
            },
            d(count, sides) {
                randomCalls.push(['d', count, sides]);
                // Minimum damage keeps any incorrect attack result legible.
                return 1;
            },
        };
        await spoteffects(false, state, {
            message: async (line) => messages.push(line),
            random,
            newsym: () => {},
            setApparxy: () => {},
        });

        assert.ok(messages.some((line) =>
            line.includes('Its blow glances off your helm.')));
        assert.equal(state.u.uhp, 20);
        assert.equal(randomCalls.some(([kind, bound]) =>
            kind === 'rnd' && bound === 20), false);
        assert.equal(randomCalls.some(([kind, count, sides]) =>
            kind === 'd' && count === 4 && sides === 6), false);
        resetGame();
    });

test('spoteffects stops its arrival tail after terminal pooleffects',
    async () => {
        // C's done() is non-returning.  A terminal JS finalizer returns only
        // to let the segment capture its ending screen; spoteffects() must
        // not continue into trap handling after that return.
        const terminal = terrainState(ROOM, ROOM);
        terminal.program_state = { gameover: true };
        // This valid pit would be processed by dotrap() if the terminal
        // return incorrectly fell through to spoteffects()'s ordinary tail.
        terminal.level.traps = [{ tx: 5, ty: 4, ttyp: PIT }];

        await assert.doesNotReject(() => spoteffects(true, terminal));
    });

test('movement smudges old then new engravings in source RNG order', () => {
    const destination = engraving(5, 4, DUST);
    const state = smudgeState(engraving(4, 4, DUST, destination));
    const draws = [];
    const random = {
        rnd(bound) {
            draws.push(['rnd', bound]);
            return 1;
        },
        rn2(bound) {
            draws.push(['rn2', bound]);
            // Selecting the only byte, then a nonzero rubout, erases '_'.
            return bound === 1 ? 0 : 3;
        },
    };

    assert.equal(maybe_smudge_engr(4, 4, 5, 4, state, random), true);
    assert.deepEqual(draws, [
        ['rnd', 5], ['rn2', 1], ['rn2', 4],
        ['rnd', 5], ['rn2', 1], ['rn2', 4],
    ]);
    assert.equal(state.head_engr, null);
});

test('movement smudging skips headstones, duplicate spots, and high floors',
    () => {
        const headstone = engraving(4, 4, HEADSTONE);
        const state = smudgeState(headstone);
        const noDraw = {
            rnd: (bound) => assert.fail(`unexpected rnd(${bound})`),
            rn2: (bound) => assert.fail(`unexpected rn2(${bound})`),
        };

        assert.equal(
            maybe_smudge_engr(4, 4, 4, 4, state, noDraw),
            false,
        );
        state.u.uprops[LEVITATION].extrinsic = 1;
        headstone.engr_type = DUST;
        assert.equal(
            maybe_smudge_engr(4, 4, 5, 4, state, noDraw),
            false,
        );
        assert.equal(state.head_engr, headstone);
    });

test('disturb_buried_zombies shortens only nearby zombification timers', () => {
    const state = {
        moves: 100,
        level: { buriedobjlist: null },
    };
    timeout_globals_init(state);

    const distant = buriedObject(CORPSE, 12, 10);
    const ordinaryRot = buriedObject(CORPSE, 10, 10, distant);
    const nonCorpse = buriedObject(DAGGER, 10, 10, ordinaryRot);
    const nearby = buriedObject(CORPSE, 9, 11, nonCorpse);
    state.level.buriedobjlist = nearby;

    // Ninety remaining turns expose the exact two-thirds reduction to 60.
    start_timer(90, TIMER_OBJECT, ZOMBIFY_MON, nearby, state);
    start_timer(80, TIMER_OBJECT, ZOMBIFY_MON, distant, state);
    start_timer(70, TIMER_OBJECT, ROT_CORPSE, ordinaryRot, state);
    start_timer(50, TIMER_OBJECT, ZOMBIFY_MON, nonCorpse, state);

    disturb_buried_zombies(10, 10, state);

    assert.equal(peek_timer(ZOMBIFY_MON, nearby, state), 160);
    assert.equal(peek_timer(ZOMBIFY_MON, distant, state), 180);
    assert.equal(peek_timer(ROT_CORPSE, ordinaryRot, state), 170);
    assert.equal(peek_timer(ZOMBIFY_MON, nonCorpse, state), 150);
    assert.deepEqual(
        [nearby.timed, distant.timed, ordinaryRot.timed, nonCorpse.timed],
        [1, 1, 1, 1],
    );
});

test('disturb_buried_zombies keeps a one-turn timer at one', () => {
    const state = {
        moves: 7,
        level: { buriedobjlist: null },
    };
    timeout_globals_init(state);
    const corpse = buriedObject(CORPSE, 4, 4);
    state.level.buriedobjlist = corpse;
    // One remaining turn exercises max(1, t * 2 / 3).
    start_timer(1, TIMER_OBJECT, ZOMBIFY_MON, corpse, state);

    disturb_buried_zombies(4, 4, state);

    assert.equal(peek_timer(ZOMBIFY_MON, corpse, state), 8);
    assert.equal(corpse.timed, 1);
});

// ── nomul(), lookaround() and runmode_delay_output() ──

// A synthetic 80x21 level whose squares are all STONE, so a test can carve
// exactly the terrain the branch under test needs. levl[x][y] is indexed the
// way js/mklev.js builds it: level.at(x, y).
function runLevel() {
    const grid = [];
    const monsters = [];
    for (let x = 0; x < COLNO; ++x) {
        grid.push([]);
        monsters.push([]);
        for (let y = 0; y < ROWNO; ++y) {
            grid[x].push({ typ: STONE, flags: 0, lit: 1 });
            monsters[x].push(null);
        }
    }
    return {
        at: (x, y) => grid[x]?.[y],
        monsters,
        monlist: null,
        objects: [],
        regions: [],
        flags: {},
    };
}

// A hero at <10,10> inside a five-square-wide strip of ROOM running east.
function runState(overrides = {}) {
    const level = runLevel();
    for (let x = 8; x <= 14; ++x) level.at(x, 10).typ = ROOM;
    const uprops = [];
    uprops[BLINDED] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    return windowsUp(withScreenBuffers({
        gb: initialGb(),
        level,
        u: {
            ux: 10, uy: 10, dx: 1, dy: 0, umonnum: 0,
            last_str_turn: 0, uinvulnerable: true, usleep: 5,
            uprops,
        },
        youmonst: { data: { mmove: 12 } },
        context: { run: 1, travel: 0, travel1: 0, mv: 1, move: 1 },
        disp: { botl: false },
        flags: { runmode: RUN_LEAP, time: false },
        multi: COLNO,
        moves: 3,
        ...overrides,
    }));
}

function adjacentTravelState(targetType = ROOM) {
    const base = runState();
    const state = runState({
        u: { ...base.u, tx: 11, ty: 10 },
        context: { run: 8, travel: 1, travel1: 1, mv: 1, move: 1 },
    });
    state.level = new GameMap();
    for (let x = 8; x <= 14; ++x) {
        state.level.at(x, 10).typ = ROOM;
        state.level.at(x, 10).seenv = 1;
    }
    state.level.at(11, 10).typ = targetType;
    if (targetType === POOL) state.level.at(11, 10).seenv = 0;
    state.iflags = { travelcc: { x: 0, y: 0 } };
    // The windows are up (wintty.c:1883), so pline() reaches WIN_MESSAGE.
    windowsUp(state);
    state.travelmap = new Uint8Array(COLNO * ROWNO);
    return state;
}

test('in_town uses a containing subroom parent as the town boundary', () => {
    // hack.c:3569-3584. A town level without subrooms admits every square;
    // once any room has subrooms, only that parent room and its one-square
    // border are in town.
    const wholeLevel = { level: { flags: { has_town: true }, rooms: [
        { lx: 4, hx: 8, ly: 3, hy: 6, nsubrooms: 0 },
    ] } };
    assert.equal(in_town(70, 19, wholeLevel), true);

    const bounded = { level: { flags: { has_town: true }, rooms: [
        { lx: 4, hx: 8, ly: 3, hy: 6, nsubrooms: 1 },
    ] } };
    assert.equal(in_town(3, 2, bounded), true);
    assert.equal(in_town(9, 7, bounded), true);
    assert.equal(in_town(10, 7, bounded), false);
    bounded.level.flags.has_town = false;
    assert.equal(in_town(5, 4, bounded), false);
});

test('cmp_weights compares the complete prefixed source name', () => {
    // hack.c:4491 compares nm rather than wt. The seven-digit prefix orders
    // weights first; the suffix breaks equal-weight ties bytewise.
    assert.ok(cmp_weights(
        { nm: '0000010the body of an ant' },
        { nm: '0000100an arrow' },
    ) < 0);
    assert.ok(cmp_weights(
        { nm: '0000100the body of a jackal' },
        { nm: '0000100an arrow' },
    ) > 0);
    assert.equal(cmp_weights({ nm: '0000010an apple' },
        { nm: '0000010an apple' }), 0);
});

test('dump_weights prints the source initializer in cmp_weights order', () => {
    const state = {};
    monst_globals_init(state);
    objects_globals_init(state);
    const lines = [];
    dump_weights(state, {
        random: () => 0,
        rawPrint: (line) => lines.push(line),
    });

    assert.equal(lines[0], 'int all_weights[] = {');
    assert.equal(lines.at(-2), '};');
    assert.equal(lines.at(-1), '');
    const rows = lines.slice(1, -2);
    assert.ok(rows.length > 700);
    const weights = rows.map((line) => Number(line.slice(4, 11)));
    assert.deepEqual(weights, [...weights].sort((a, b) => a - b));
    assert.ok(rows.some((line) => line.includes('the body of a giant ant')));
    assert.ok(rows.some((line) => line.includes('an arrow')));
});

test('spot_checks cancels melting before adjusting objects off ice', () => {
    const location = { typ: ROOM, flags: 0 };
    const state = { level: { at: () => location } };
    const events = [];
    spot_checks(7, 4, ICE, state, {
        spotTimeLeft: (...args) => {
            events.push(['time', ...args.slice(0, 3)]);
            return 9;
        },
        spotStopTimers: (...args) =>
            events.push(['stop', ...args.slice(0, 3)]),
        objIceEffects: (x, y, buried) =>
            events.push(['objects', x, y, buried]),
    });
    assert.deepEqual(events, [
        ['time', 7, 4, MELT_ICE_AWAY],
        ['stop', 7, 4, MELT_ICE_AWAY],
        ['objects', 7, 4, false],
    ]);

    // A raised drawbridge remains icy when only non-underlay mask bits differ.
    location.typ = DRAWBRIDGE_UP;
    location.flags = DB_ICE;
    events.length = 0;
    spot_checks(7, 4, DRAWBRIDGE_UP, state, {
        spotTimeLeft: () => assert.fail('unchanged ice has no timer check'),
        objIceEffects: () => assert.fail('unchanged ice has no object check'),
    });
    assert.deepEqual(events, []);

    location.flags = DB_FLOOR;
    spot_checks(7, 4, DRAWBRIDGE_UP, state, {
        spotTimeLeft: () => 0,
        objIceEffects: (x, y, buried) =>
            events.push(['objects', x, y, buried]),
    });
    assert.deepEqual(events, [['objects', 7, 4, false]]);
});

test('nomul(0) clears the run and the source fields around it', () => {
    const state = runState();
    nomul(0, state);
    // hack.c nomul(): disp.botl is set only for a non-negative multi, and
    // end_running(TRUE) then zeroes run, travel, travel1 and mv.
    assert.equal(state.multi, 0);
    assert.equal(state.context.run, 0);
    assert.equal(state.context.mv, 0);
    assert.equal(state.disp.botl, true);
    assert.equal(state.u.uinvulnerable, false);
    assert.equal(state.u.usleep, 0);
});

test('nomul(0) clears the multi reason fields', () => {
    // hack.c:4169-4170 clears both only for nval == 0. The buffer values are
    // arbitrary non-empty markers: any value survives a mistaken omission, and
    // C reaches this line with whatever the interrupted action last wrote.
    const state = runState({
        multi_reason: 'digging', multireasonbuf: 'digging down',
    });
    nomul(0, state);
    assert.equal(state.multi_reason, null);
    assert.equal(state.multireasonbuf, '');
});

test('nomul with a nonzero request leaves the multi reason fields alone',
    () => {
    // hack.c:4169 guards the pair with `nval == 0`, so a paralysis keeps the
    // reason it is about to be described by. -3 is any negative request the
    // "bug fix by ab@unido" guard admits from multi 0.
    const state = runState({
        multi: 0, multi_reason: 'frozen', multireasonbuf: 'frozen by a spell',
    });
    nomul(-3, state);
    assert.equal(state.multi, -3);
    assert.equal(state.multi_reason, 'frozen');
    assert.equal(state.multireasonbuf, 'frozen by a spell');
});

// hack.c unmul() (4176-4208) ends what nomul() with a negative value began.
// A synthetic state is enough: ttyPline() leaves the composed line in
// _pending_message when no display is attached.
function unmulState(overrides = {}) {
    return runState({
        multi: -1, context: { run: 0, travel: 0, travel1: 0, mv: 0, move: 1 },
        ...overrides,
    });
}

test('unmul releases the hero and prints the message that was waiting',
    async () => {
        const state = unmulState({ nomovemsg: 'You finish your prayer.' });
        state.disp.botl = false;
        await unmul(null, state);
        // hack.c:4178-4179: disp.botl unconditionally, and multi zeroed here
        // even though every caller has already done it.
        assert.equal(state.disp.botl, true);
        assert.equal(state.multi, 0);
        assert.equal(state._pending_message, 'You finish your prayer.');
        // hack.c:4203-4205 leaves nothing behind for the next wait.
        assert.equal(state.nomovemsg, null);
        assert.equal(state.u.usleep, 0);
        assert.equal(state.multi_reason, null);
        assert.equal(state.multireasonbuf, '');
    });

test('unmul falls back to You_can_move_again and prefers an override',
    async () => {
        // hack.c:4183-4184: decl.c:47's shared string is what a caller who
        // scheduled no message gets.
        const silent = unmulState();
        await unmul(null, silent);
        assert.equal(silent._pending_message, 'You can move again.');

        // hack.c:4181-4182: msg_override replaces whatever was scheduled.
        const overridden = unmulState({ nomovemsg: 'You finish your prayer.' });
        await unmul('You wake up.', overridden);
        assert.equal(overridden._pending_message, 'You wake up.');
    });

test('unmul prints nothing for an empty scheduled message', async () => {
    // hack.c:4183 tests the pointer and :4185 tests `*gn.nomovemsg`, so an
    // empty string reaches the second guard and is silenced there rather than
    // being replaced by You_can_move_again. do_wear.c:2401 and polyself.c:225
    // call unmul("") for exactly that, and pickup.c:3009, detect.c:1262 and
    // artifact.c:1361 leave an empty message behind for the same reason.
    for (const [name, scheduled, override] of [
        ['an empty scheduled message', '', null],
        ['an empty override', 'You finish your prayer.', ''],
    ]) {
        const state = unmulState({ nomovemsg: scheduled });
        await unmul(override, state);
        assert.equal(state._pending_message ?? null, null, name);
        assert.equal(state.nomovemsg, null, name);
    }
});

test('unmul clears afternmv before running it', async () => {
    // hack.c:4207-4213 copies the callback out and zeroes the global before
    // the call, so a callback that schedules another delayed action is not
    // overwritten when this one returns.
    const state = unmulState({ nomovemsg: '' });
    const seen = [];
    state.afternmv = (called) => {
        seen.push(called.afternmv);
        called.afternmv = () => seen.push('rescheduled');
    };
    await unmul(null, state);
    assert.deepEqual(seen, [null]);
    assert.equal(typeof state.afternmv, 'function');

    // With nothing scheduled the call is skipped entirely.
    const idle = unmulState({ nomovemsg: '' });
    await unmul(null, idle);
    assert.equal(idle.afternmv ?? null, null);
});

test('unmul forwards its operations after clearing the callback', async () => {
    // mhitu.c:703 stops object impersonation through the canonical callback.
    const state = unmulState({ nomovemsg: 'You were hiding.', multi_reason: 'mimicking' });
    const env = { message: async () => {} };
    let seen;
    state.afternmv = async (called, forwarded) => {
        seen = { called, forwarded, callback: called.afternmv, message: called.nomovemsg };
    };
    await unmul('You appear to be yourself again.', state, env);
    assert.equal(state.multi, 0);
    assert.equal(state.multi_reason, null);
    assert.equal(state._pending_message ?? null, null);
    assert.deepEqual(seen, { called: state, forwarded: env, callback: null, message: null });
});

test('end_running frees the travel map whether or not a run was going', () => {
    // hack.c:4151-4154 frees gt.travelmap outside both the `context.run` block
    // and the `and_travel` arm, so neither guard can withhold the clear. The
    // sentinel stands for the selection C would selection_free(); this port
    // has no reader for it yet, so only its disposal is observable.
    for (const run of [0, 1]) {
        const state = runState({ context: { run, travel: 1, mv: 1 } });
        state.travelmap = { sentinel: true };
        end_running(true, state);
        assert.equal(state.travelmap, null, `travelmap with run ${run}`);
    }
});

test('end_running(FALSE) preserves travel intent for the adjacent fast path',
    () => {
    // hack.c:1276 calls end_running(FALSE): the old selection is discarded,
    // but findtravelpath() must leave context.travel, travel1, and mv set so
    // domove_core() continues with the direction it is about to establish.
    const state = runState({
        context: { run: 8, travel: 1, travel1: 1, mv: 1 },
    });
    state.travelmap = new Uint8Array(COLNO * ROWNO);
    end_running(false, state);
    assert.equal(state.context.run, 0);
    assert.equal(state.context.travel, 1);
    assert.equal(state.context.travel1, 1);
    assert.equal(state.context.mv, 1);
    assert.equal(state.travelmap, null);
});

test('travel validation does not consume the adjacent travel state', async () => {
    const base = runState();
    const state = runState({
        u: {
            ...base.u,
            tx: 11,
            ty: 10,
            dx: -7,
            dy: 6,
        },
        context: { run: 8, travel: 1, travel1: 1, mv: 1 },
        iflags: { travelcc: { x: 4, y: 5 } },
        multi: 4,
    });
    state.level = new GameMap();
    for (let x = 8; x <= 14; ++x) state.level.at(x, 10).typ = ROOM;
    state.travelmap = new Uint8Array(COLNO * ROWNO);

    assert.equal(await findtravelpath(TRAVP_VALID, state), true);
    // hack.c:1278-1287 updates u.dx/u.dy, nomul(), travelcc, and run only
    // for TRAVP_TRAVEL. The validator still calls end_running(FALSE), which
    // clears a positive multi but preserves the caller's travel intent.
    assert.deepEqual([state.u.dx, state.u.dy], [-7, 6]);
    assert.deepEqual(state.iflags.travelcc, { x: 4, y: 5 });
    assert.deepEqual(
        state.context,
        {
            run: 0,
            travel: 1,
            travel1: 1,
            mv: 1,
            door_opened: false,
        },
    );
    assert.equal(state.multi, 0);
});

test('findtravelpath awaits a false adjacent pool crawl before its fast path',
    async () => {
        // C hack.c:1271-1289 skips the shortcut when crawl_destination is
        // false, then reverse BFS restores run=8 for TRAVP_TRAVEL.
        const state = adjacentTravelState(POOL);

        assert.equal(await crawl_destination(11, 10, state), false);
        assert.equal(await findtravelpath(TRAVP_TRAVEL, state), true);
        assert.equal(state.context.run, 8);
    });

test('findtravelpath adjacent guard preserves C mode and await ordering', () => {
    assert.equal(
        /if \(\(mode == TRAVP_TRAVEL \|\| mode == TRAVP_VALID\)\s*&& svc\.context\.travel1[\s\S]*?&& next2u\(u\.tx, u\.ty\)[\s\S]*?&& crawl_destination\(u\.tx, u\.ty\)\) \{\s*end_running\(FALSE\);/u.test(HACK_SOURCE),
        true,
        'C permits the adjacent shortcut only for TRAVEL/VALID and checks crawl before end_running',
    );
    assert.equal(
        /if \(\(mode === TRAVP_TRAVEL \|\| mode === TRAVP_VALID\)\s*&& state\.context\.travel1[\s\S]*?&& dist2\(state\.u\.ux, state\.u\.uy, state\.u\.tx, state\.u\.ty\) <= 2\s*&& await crawl_destination\(state\.u\.tx, state\.u\.ty, state\)\) \{\s*end_running\(false, state\);/u.test(HACK_JS_SOURCE),
        true,
        'JS awaits the source guard before ending the run',
    );
});

test('findtravelpath keeps the adjacent shortcut for TRAVEL and VALID',
    async () => {
        for (const mode of [TRAVP_TRAVEL, TRAVP_VALID]) {
            const state = adjacentTravelState();

            assert.equal(await crawl_destination(11, 10, state), true);
            assert.equal(await findtravelpath(mode, state), true);
            assert.equal(state.context.run, 0);
            assert.equal(state.context.travel1, mode === TRAVP_VALID ? 1 : 0);
        }
    });

test('findtravelpath excludes adjacent TRAVP_GUESS from the fast path',
    async () => {
        const state = adjacentTravelState();

        assert.equal(await crawl_destination(11, 10, state), true);
        assert.equal(await findtravelpath(TRAVP_GUESS, state), true);
        // Guess uses ordinary search; its restarted TRAVP_TRAVEL path restores
        // the run rather than taking the adjacent shortcut.
        assert.equal(state.context.run, 8);
    });

test('findtravelpath stops travel when the hero is already on the target',
    async () => {
        // hack.c:1291 searches only `if (u.tx != u.ux || u.ty != u.uy)`;
        // otherwise control reaches `found:` (1518-1522), which zeroes
        // u.dx/u.dy and calls nomul(0). A Plane of Air or Water bubble can
        // carry a travelling hero onto the target between steps, and C then
        // stops travelling there (batch 13 g01207). Both modes reach it, as
        // domove_core() tries TRAVP_GUESS after TRAVP_TRAVEL fails.
        // travel1 is 0 because only the first step of a travel has it set.
        for (const mode of [TRAVP_TRAVEL, TRAVP_GUESS]) {
            const state = adjacentTravelState();
            state.u.tx = state.u.ux;
            state.u.ty = state.u.uy;
            state.u.dx = 0;
            state.u.dy = -1;
            state.context.travel1 = 0;
            state.multi = COLNO; // dotravel_target()'s max(COLNO, ROWNO)

            assert.equal(await findtravelpath(mode, state), false);
            assert.deepEqual([state.u.dx, state.u.dy], [0, 0], `mode ${mode}`);
            assert.equal(state.multi, 0, `mode ${mode}`);
        }
    });

test('travel guessing selects a visible reachable point and restarts travel',
    async () => {
        // hack.c:1451-1513. The target at <14,10> is enclosed by STONE, so
        // TRAVP_TRAVEL cannot reach the hero. The only visible reachable
        // square closer to that target is <11,10>; TRAVP_GUESS must choose it
        // and then return the eastward direction from the restarted search.
        const base = runState();
        const state = runState({
            u: {
                ...base.u,
                ux: 10,
                uy: 10,
                tx: 14,
                ty: 10,
                dx: 0,
                dy: 0,
            },
            context: { run: 8, travel: 1, travel1: 0, mv: 1, move: 1 },
            flags: { runmode: RUN_LEAP, time: false, mention_walls: false },
        });
        state.level = new GameMap();
        state.level.at(10, 10).typ = ROOM;
        state.level.at(11, 10).typ = ROOM;
        state.viz_array = Array.from(
            { length: ROWNO },
            () => new Uint8Array(COLNO).fill(COULD_SEE),
        );
        state.travelmap = new Uint8Array(COLNO * ROWNO);

        assert.equal(await findtravelpath(TRAVP_GUESS, state), true);
        assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
        assert.equal(state.travelmap.some((value) => value !== 0), true);
    });

test('nomul returns early when multi is already lower than the request', () => {
    // hack.c nomul()'s "bug fix by ab@unido": a paralysis of -5 outlasts a
    // later request for -2, so nothing is written.
    const state = runState({ multi: -5 });
    nomul(-2, state);
    assert.equal(state.multi, -5);
    assert.equal(state.context.run, 1);
    assert.equal(state.disp.botl, false);
});

test('lookaround leaves an empty room run alone', async () => {
    const state = runState();
    await lookaround(state);
    assert.equal(state.context.run, 1);
    assert.equal(state.multi, COLNO);
    // corrct stays 0 inside a room, so the corner-turning block cannot fire.
    assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
});

test('lookaround stops the run for a visible monster directly in front',
    async () => {
        const state = runState();
        // hack.c lookaround(): at run == 1 only the infront arm applies, and
        // it needs mon_visible(), which is minvis and mundetected only.
        state.level.monsters[11][10] = {
            mx: 11, my: 10, minvis: 0, mundetected: 0, m_ap_type: 0,
        };
        await lookaround(state);
        assert.equal(state.context.run, 0);
        assert.equal(state.multi, 0);
    });

test('lookaround ignores a visible monster that is not in front', async () => {
    const state = runState();
    // <10,9> is adjacent but off the line of travel, so neither the infront
    // arm nor the run != 1 arm applies.
    state.level.at(10, 9).typ = ROOM;
    state.level.monsters[10][9] = {
        mx: 10, my: 9, minvis: 0, mundetected: 0, m_ap_type: 0,
    };
    await lookaround(state);
    assert.equal(state.context.run, 1);
});

test('lookaround ignores an unseen monster in front', async () => {
    const state = runState();
    state.level.monsters[11][10] = {
        mx: 11, my: 10, minvis: 1, mundetected: 0, m_ap_type: 0,
    };
    await lookaround(state);
    assert.equal(state.context.run, 1);
});

test('lookaround returns immediately for a blind hero', async () => {
    const state = runState();
    state.u.uprops[BLINDED] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    state.level.monsters[11][10] = {
        mx: 11, my: 10, minvis: 0, mundetected: 0, m_ap_type: 0,
    };
    await lookaround(state);
    assert.equal(state.context.run, 1);
});

test('lookaround stops a grid bug asked to move diagonally', async () => {
    const state = runState();
    state.u.umonnum = PM_GRID_BUG;
    state.u.dy = 1;
    // hack.c lookaround()'s first branch runs before the Blind test and
    // before any square is examined, and it ends the run outright.
    await lookaround(state);
    assert.equal(state.context.run, 0);
    assert.equal(state.multi, 0);
});

// A hero on a corridor square at <10,10> running east, with the square in
// front of it, <11,10>, left as stone. hack.c lookaround()'s bcorr label needs
// levl[u.ux][u.uy].typ != ROOM, which the room strip runState() carves does
// not satisfy, so each corner-turn test starts from this shape and carves the
// corridor squares its branch needs.
function corridorRunState(overrides = {}) {
    const state = runState(overrides);
    for (let x = 8; x <= 14; ++x) state.level.at(x, 10).typ = STONE;
    state.level.at(9, 10).typ = CORR;
    state.level.at(10, 10).typ = CORR;
    return state;
}

test('lookaround turns a half turn right around a corridor corner',
    async () => {
        const state = corridorRunState();
        // The only corridor square bcorr counts is <11,11>, diagonally ahead:
        // corrct is 1, dist2(11,11, 11,10) is 1 so i0 is 1, and m0 is 0. The
        // u.dx && u.dy arm is skipped because u.dy is 0, so the last arm runs
        // with x0 - u.ux == y0 - u.uy == 1 and !u.dy, giving i = 1.
        state.level.at(11, 11).typ = CORR;
        await lookaround(state);
        assert.equal(state.context.run, 1);
        assert.deepEqual([state.u.dx, state.u.dy], [1, 1]);
        assert.equal(state.u.last_str_turn, 1);
    });

test('lookaround turns a straight turn right around a corridor corner',
    async () => {
        const state = corridorRunState();
        // <10,11> lies at dist2 2 from the square in front, so i0 is 2 and the
        // first arm applies: u.dx == y0 - u.uy (1) and u.dy == u.ux - x0 (0),
        // so i is 2 and the run turns fully south.
        state.level.at(10, 11).typ = CORR;
        await lookaround(state);
        assert.deepEqual([state.u.dx, state.u.dy], [0, 1]);
        assert.equal(state.u.last_str_turn, 2);
    });

test('lookaround widens a corridor only at run 2, and says so', async () => {
    // hack.c:4025-4029: `if (corrct > 1 && svc.context.run == 2)`. The rush
    // commands set svc.context.run to 3 and the run commands to 1, and
    // js/cmd.js admits no command that sets 2, so nothing in a recorded game
    // reaches this arm; the port carries it because lookaround() is ported
    // whole. Two corridor squares ahead give corrct == 2.
    const widening = corridorRunState();
    widening.flags.mention_walls = true;
    widening.context.run = 2;
    widening.level.at(11, 9).typ = CORR;
    widening.level.at(11, 11).typ = CORR;
    await lookaround(widening);
    assert.equal(widening.context.run, 0);
    assert.equal(widening.multi, 0);
    assert.equal(widening._ttyToplines, 'The corridor widens here.');

    // The same corridor at run 1 walks past the widening without a word.
    const running = corridorRunState();
    running.flags.mention_walls = true;
    running.level.at(11, 9).typ = CORR;
    running.level.at(11, 11).typ = CORR;
    await lookaround(running);
    assert.equal(running.context.run, 1);
    assert.equal(running._ttyToplines, undefined);
});

test('lookaround prints the blocked-path message with mention_walls',
    async () => {
    // hack.c:3933-3939 prints "%s blocks your path." through a_monnam(),
    // which now has a ported owner. The arm needs svc.context.run != 1 or a
    // monster directly in front of the hero.
    const state = runState({ context: { run: 3, travel: 0, travel1: 0, mv: 1,
        move: 1 } });
    state.flags.mention_walls = true;
    state.u.uprops[PROT_FROM_SHAPE_CHANGERS] =
        { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.level.monsters[11][10] = {
        mx: 11, my: 10, minvis: 0, mundetected: 0, m_ap_type: 0,
        mpeaceful: 0, mtame: 0, data: {},
    };

    await lookaround(state);
    assert.match(state._ttyToplines, /blocks your path\./u);
    assert.equal(state.context.run, 0);
});

test('lookaround marks noturn when two corridor squares are not adjacent',
    async () => {
        const state = corridorRunState();
        // <11,9> is counted first, so corrct is 1 when <11,11> is examined;
        // dist2 between them is 4, which sets noturn and blocks the turn even
        // though corrct == 2 and i0 == 1 would otherwise allow it.
        state.level.at(11, 9).typ = CORR;
        state.level.at(11, 11).typ = CORR;
        await lookaround(state);
        assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
        assert.equal(state.u.last_str_turn, 0);
        // corrct above 1 stops the run only at svc.context.run == 2.
        assert.equal(state.context.run, 1);
    });

test('lookaround refuses a corner turn that would turn too far', async () => {
    // u.last_str_turn already holds 2, so the half turn right adds up to 3 and
    // fails hack.c's `i <= 2 && i >= -2` guard. Neither u.dx/u.dy nor
    // u.last_str_turn is written.
    const state = corridorRunState();
    state.u.last_str_turn = 2;
    state.level.at(11, 11).typ = CORR;
    await lookaround(state);
    assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
    assert.equal(state.u.last_str_turn, 2);
});

test('lookaround refuses a corner turn onto a monster', async () => {
    // bcorr sets m0 from m_at() alone, and the corner turn needs !m0. The
    // monster is invisible so lookaround()'s mon_visible() arm does not stop
    // the run first.
    const state = corridorRunState();
    state.level.at(11, 11).typ = CORR;
    state.level.monsters[11][11] = {
        mx: 11, my: 11, minvis: 1, mundetected: 0, m_ap_type: 0,
    };
    await lookaround(state);
    assert.equal(state.context.run, 1);
    assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
});

test('lookaround leaves a straight corridor run alone', async () => {
    // The one square bcorr counts is the square being moved onto, so i0 stays
    // 0 and the corner turn's `i0` term fails.
    const state = corridorRunState();
    state.level.at(11, 10).typ = CORR;
    await lookaround(state);
    assert.equal(state.context.run, 1);
    assert.deepEqual([state.u.dx, state.u.dy], [1, 0]);
    assert.equal(state.u.last_str_turn, 0);
});

test('runmode_delay_output follows each source cadence', async () => {
    // hack.c runmode_delay_output(): RUN_TPORT emits nothing, RUN_LEAP emits
    // one delay only when moves % 7 is zero, RUN_STEP emits one every call,
    // and RUN_CRAWL emits five.
    const cases = [
        { runmode: RUN_TPORT, moves: 7, expected: 0 },
        { runmode: RUN_LEAP, moves: 3, expected: 0 },
        { runmode: RUN_LEAP, moves: 7, expected: 1 },
        { runmode: RUN_LEAP, moves: 14, expected: 1 },
        { runmode: RUN_STEP, moves: 3, expected: 1 },
        { runmode: RUN_CRAWL, moves: 3, expected: 5 },
    ];
    // curs_on_u() flushes the module-global `game`, so this drives that object
    // rather than a synthetic state: threading another one would write
    // disp.time_botl where flush_screen() would never read it.
    const saved = {
        context: game.context, multi: game.multi, moves: game.moves,
        flags: game.flags, disp: game.disp, hook: game._animationFrameHook,
    };
    try {
        for (const { runmode, moves, expected } of cases) {
            let frames = 0;
            let botlWhenDrawn = null;
            game.context = { run: 1 };
            game.multi = 80;
            game.moves = moves;
            game.flags = { runmode, time: true };
            game.disp = {};
            // C sets disp.time_botl, then curs_on_u() flushes, and only then
            // does the frame land; bot() clears the flag on the way through.
            // Sampling inside the hook pins that order rather than the value
            // left behind afterwards.
            game._animationFrameHook = () => {
                frames++;
                botlWhenDrawn ??= game.disp.time_botl;
            };
            await runmode_delay_output(game);
            assert.equal(
                frames, expected, `runmode ${runmode} at moves ${moves}`,
            );
            // The flag is consumed by the flush, so a frame that saw it still
            // set would mean the status refresh had not happened yet.
            if (expected) assert.equal(botlWhenDrawn, false);
        }
    } finally {
        game.context = saved.context;
        game.multi = saved.multi;
        game.moves = saved.moves;
        game.flags = saved.flags;
        game.disp = saved.disp;
        game._animationFrameHook = saved.hook;
    }
});

test('runmode_delay_output refuses a state that is not the global game',
    async () => {
        // curs_on_u() -> flush_screen() reads the module-global `game`. A
        // caller threading another object would write disp.time_botl into one
        // state and have bot() read and clear it from another, so the mismatch
        // has to fail loudly rather than flush the wrong game.
        const state = runState({ moves: 3 });
        state.flags = { runmode: RUN_STEP, time: true };
        state._animationFrameHook = () => {};
        await assert.rejects(
            () => runmode_delay_output(state),
            (error) => error instanceof TypeError
                && /global game state/u.test(error.message),
        );
    });

test('runmode_delay_output stays silent with no run and no multi', async () => {
    let frames = 0;
    const state = runState({ multi: 0 });
    state.context.run = 0;
    state.flags = { runmode: RUN_STEP, time: false };
    state._animationFrameHook = () => { frames++; };
    await runmode_delay_output(state);
    assert.equal(frames, 0);
});

// hack.c domove_core() ends a run through nomul(0), never by writing multi,
// context.run and context.mv itself. The extra state nomul() touches is
// invisible in an ordinary game, because a running hero is neither asleep nor
// invulnerable, so these two tests set it up deliberately: without them, both
// call sites could be replaced by three assignments and every recorded matrix
// would still match byte for byte.
function interruptibleRunState(overrides = {}) {
    const state = runState(overrides);
    // These movement tests reach carrying_too_much() -> near_capacity() even
    // when the inventory is empty. Give them the same complete property array
    // that u_init.c initializes, rather than a BLINDED-only partial fixture.
    state.u.uprops = Array.from({ length: LAST_PROP + 1 }, () => ({
        intrinsic: 0,
        extrinsic: 0,
        blocked: 0,
    }));
    // hack.c nomul() clears both, and end_running() clears the travel pair.
    // These tests exercise ordinary run interruption, not the travel command;
    // leave travel unset so domove() does not enter findtravelpath().
    state.u.uinvulnerable = true;
    state.u.usleep = 5;
    state.context.travel = 0;
    state.context.travel1 = 0;
    state.disp.botl = false;
    return state;
}

test('inv_weight totals inventory before refreshing the live capacity cache', () => {
    // hack.c:4351-4371 walks gi.invent before it calls weight_cap() and writes
    // gw.wc. This order is visible now that weight_cap temporarily changes the
    // levitation masks while a Boots_on callback is pending.
    const state = resetGame();
    const uprops = terrainProperties();
    const order = [];
    const levitation = new Proxy(uprops[LEVITATION], {
        get(target, property, receiver) {
            if (property === 'extrinsic') order.push('capacity');
            return Reflect.get(target, property, receiver);
        },
    });
    uprops[LEVITATION] = levitation;
    state.u = {
        acurr: { a: [18, 10, 10, 10, 10, 10] },
        abon: [0, 0, 0, 0, 0, 0],
        atemp: [0, 0, 0, 0, 0, 0],
        uprops,
        umonnum: 0,
        umonster: 0,
        usteed: null,
        uz: { dnum: 0, dlevel: 1 },
    };
    state.youmonst = { data: {} };
    Object.defineProperty(state, 'invent', {
        configurable: true,
        get() {
            order.push('inventory');
            return { oclass: 0, otyp: 1, owt: 10, nobj: null };
        },
    });

    const result = inv_weight(state);
    assert.deepEqual(order.slice(0, 2), ['inventory', 'capacity']);
    assert.equal(result, 10 - state.gw.wc);
});

function assertRunEndedThroughNomul(state, label) {
    assert.equal(state.multi, 0, `${label} multi`);
    assert.equal(state.context.run, 0, `${label} run`);
    assert.equal(state.context.mv, 0, `${label} mv`);
    // The five fields the explicit zeroing never wrote.
    assert.equal(state.u.uinvulnerable, false, `${label} uinvulnerable`);
    assert.equal(state.u.usleep, 0, `${label} usleep`);
    assert.equal(state.disp.botl, true, `${label} botl`);
    assert.equal(state.context.travel, 0, `${label} travel`);
    assert.equal(state.context.travel1, 0, `${label} travel1`);
}

test('a run refused by test_move ends through nomul, not by zeroing fields',
    async () => {
    // hack.c:2843-2849. <11,10> is the square in front; leaving it STONE makes
    // test_move() fail, which is the arm that gives up the move.
    const state = interruptibleRunState();
    state.u.uhp = state.u.uhpmax = 20;
    state.level.at(11, 10).typ = STONE;

    await domove(state);

    assert.equal(state.context.move, 0);
    assert.deepEqual([state.u.ux, state.u.uy], [10, 10]);
    assertRunEndedThroughNomul(state, 'test_move refusal');
});

test('a run stopped before a monster ends through nomul too', async () => {
    // hack.c:2768-2775, the don't-attack-while-running arm. A visible hostile
    // in front stops the run without spending the move.
    const state = interruptibleRunState();
    state.u.uprops[PROT_FROM_SHAPE_CHANGERS] =
        { intrinsic: 0, extrinsic: 0, blocked: 0 };
    state.level.monsters[11][10] = {
        mx: 11, my: 10, minvis: 0, mundetected: 0, m_ap_type: 0,
        mpeaceful: 0, mtame: 0, data: {},
    };

    await domove(state);

    assert.equal(state.context.move, 0);
    assert.deepEqual([state.u.ux, state.u.uy], [10, 10]);
    assertRunEndedThroughNomul(state, 'monster in front');
});

test('domove applies success effects only to explicit movement attempts',
    async () => {
    // hack.c domove():2698-2705 and domove_core():2964-2967. The first
    // continuation step has no DOMOVE_* bit, while a lowercase movement
    // command records DOMOVE_WALK before entering the same core.
    async function prepare() {
        await runSegment({
            seed: 840031,
            datetime: '20310314150926',
            nethackrc: 'OPTIONS=name:DomoveSuccess,role:Healer,race:human,'
                + 'gender:female,align:neutral,!legacy,!tutorial,'
                + '!splash_screen,pettype:none,!acoustics',
            // Finish the welcome prompt and movement preamble before domove.
            moves: ' ',
        });
        const startX = game.u.ux;
        const startY = game.u.uy;
        game.level.at(startX, startY).typ = ROOM;
        const destination = game.level.at(startX + 1, startY);
        destination.typ = ROOM;
        destination.flags = 0;
        game.level.monsters[startX + 1][startY] = null;
        game.level.monlist = null;
        game.level.objects[startX + 1][startY] = null;
        game.level.traps = [];
        game.level.regions = [];
        game.head_engr = null;
        game.u.dx = 1;
        game.u.dy = 0;
        game.u.umoved = false;
        game.context.move = 1;
        return [startX, startY];
    }

    const [continuationX, continuationY] = await prepare();
    game.context.run = 1;
    game.domoveAttempting = 0;
    await domove(game);
    assert.deepEqual(
        [game.u.ux, game.u.uy],
        [continuationX + 1, continuationY],
    );
    assert.equal(game.domoveSucceeded, 0);
    assert.equal(game.domoveAttempting, 0);

    const [walkX, walkY] = await prepare();
    game.context.run = 0;
    game.domoveAttempting = DOMOVE_WALK;
    await domove(game);
    assert.deepEqual([game.u.ux, game.u.uy], [walkX + 1, walkY]);
    assert.equal(game.domoveSucceeded, DOMOVE_WALK);
    assert.equal(game.domoveAttempting, 0);
});

test('domove_core rechecks hero concealment at the final square', async () => {
    // hack.c domove_core():2950-2952 calls mon.c hideunder() after u_on_newpos
    // and the zombie-disturbance check. A hider enters cover, then steps into
    // an uncovered room and loses u.uundetected.
    await runSegment({
        seed: 840032,
        datetime: '20310314150926',
        nethackrc: 'OPTIONS=name:DomoveHideunder,role:Healer,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,pettype:none,!acoustics',
        moves: '',
    });
    const startX = game.u.ux;
    const startY = game.u.uy;
    game.youmonst.data = game.mons[PM_CAVE_SPIDER];
    game.u.umonnum = PM_CAVE_SPIDER;
    game.flags.pickup = false;
    game.invent = null;
    game.context.run = 0;
    game.context.move = 1;
    game.domoveAttempting = DOMOVE_WALK;
    game.level.at(startX + 1, startY).typ = ROOM;
    game.level.objects[startX + 1][startY] = {
        where: OBJ_FLOOR,
        oclass: 1,
        otyp: 0,
        ox: startX + 1,
        oy: startY,
        nexthere: null,
    };
    // Arrival describes the floor object and waits for the source pager key.
    game.nhDisplay.terminal._inputQueue.push(32);
    game.u.dx = 1;
    game.u.dy = 0;

    await domove(game);

    assert.deepEqual([game.u.ux, game.u.uy], [startX + 1, startY]);
    assert.equal(game.u.uundetected, 1);

    game.context.move = 1;
    game.domoveAttempting = DOMOVE_WALK;
    game.u.dx = 1;
    game.u.dy = 0;
    game.level.at(startX + 2, startY).typ = ROOM;
    game.level.objects[startX + 2][startY] = null;
    await domove(game);

    assert.deepEqual([game.u.ux, game.u.uy], [startX + 2, startY]);
    assert.equal(game.u.uundetected, 0);
});

test('the run stop before a monster reads each of C\'s three terms', () => {
    // hack.c:2764: `context.run && ((!Blind && mon_visible(mtmp)
    // && ((M_AP_TYPE != M_AP_FURNITURE && != M_AP_OBJECT)
    // || Protection_from_shape_changers)) || sensemon(mtmp))`.
    // Each case below moves exactly one term.
    const base = () => {
        const state = runState({ moves: 3 });
        state.u.uprops[BLINDED] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
        state.u.uprops[PROT_FROM_SHAPE_CHANGERS] =
            { intrinsic: 0, extrinsic: 0, blocked: 0 };
        return state;
    };
    const hostile = { mpeaceful: 0, mtame: 0, m_ap_type: 0, data: {} };

    // run 0 short-circuits before anything else is read.
    assert.equal(runStopsBeforeMonster(hostile, 0, base()), false);
    // The ordinary case: sighted hero, visible hostile.
    assert.equal(runStopsBeforeMonster(hostile, 1, base()), true);

    // Blindness alone clears the first disjunct, and with no sensemon the
    // run does not stop: C falls through and attacks.
    const blind = base();
    blind.u.uprops[BLINDED].intrinsic = 1;
    assert.equal(runStopsBeforeMonster(hostile, 1, blind), false);

    // sensemon alone restores the stop while still blind, which is the
    // second disjunct C tests independently.
    const sensed = base();
    sensed.u.uprops[BLINDED].intrinsic = 1;
    sensed.u.uprops[TELEPAT] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    sensed.youmonst = { ...sensed.youmonst, data: { mlevel: 1 } };
    assert.equal(runStopsBeforeMonster(hostile, 1, sensed), true);

    // A monster mimicking furniture is not "seen" for this purpose unless the
    // hero has protection from shape changers.
    const mimic = base();
    const disguised = { ...hostile, m_ap_type: M_AP_FURNITURE };
    assert.equal(runStopsBeforeMonster(disguised, 1, mimic), false);
    mimic.u.uprops[PROT_FROM_SHAPE_CHANGERS].intrinsic = 1;
    assert.equal(runStopsBeforeMonster(disguised, 1, mimic), true);
});

test('safe-pet preflight leaves origin-trap refusal in source order', async () => {
    const cSwapStart = HACK_SOURCE.indexOf(
        '\nstaticfn boolean\ndomove_swap_with_pet(',
    );
    const cSwapEnd = HACK_SOURCE.indexOf('\nstaticfn ', cSwapStart + 1);
    const cSwap = HACK_SOURCE.slice(cSwapStart, cSwapEnd);
    assert.match(
        cSwap,
        /mtmp->mpeaceful[\s\S]*?t_at\(u\.ux0, u\.uy0\) != NULL[\s\S]*?doesn't want to swap places/u,
    );
    assert.doesNotMatch(cSwap, /regions/u);

    const jsGateStart = HACK_JS_SOURCE.indexOf(
        'function requireOrdinarySafeMonsterSwap(',
    );
    const jsGateEnd = HACK_JS_SOURCE.indexOf(
        '\n}\n\n// C ref: hack.c domove_core():2830',
        jsGateStart,
    );
    const jsGate = HACK_JS_SOURCE.slice(jsGateStart, jsGateEnd + 2);
    assert.doesNotMatch(jsGate, /state\.level\?\.regions/u);

    await runSegment({
        seed: 2026101301,
        datetime: '20451013101500',
        nethackrc: 'OPTIONS=name:RegionPet,role:Valkyrie,race:human,'
            + 'gender:female,align:neutral,!legacy,!tutorial,'
            + '!splash_screen,pettype:dog,!acoustics,!autopickup',
        moves: '',
    });
    const state = game;
    let pet = null;
    for (let monster = state.level.monlist; monster; monster = monster.nmon) {
        if (monster.m_id === state.context.startingpet_mid) pet = monster;
    }
    assert.ok(pet, 'the segment generated its starting pet');
    assert.equal(state.flags.safe_dog, true);

    const x = state.u.ux + 1 < COLNO ? state.u.ux + 1 : state.u.ux - 1;
    const y = state.u.uy;
    state.level.monsters[pet.mx][pet.my] = null;
    pet.mx = x;
    pet.my = y;
    pet.mundetected = false;
    state.level.monsters[x][y] = pet;
    state.level.at(x, y).typ = ROOM;
    state.level.regions = [{}];

    // C has no region-only refusal in domove_swap_with_pet(). With the region
    // present, the command must reach do_attack() and then the C origin-trap
    // refusal if one is present; region crossing is decided later by
    // in_out_region() after source-ordered monster handling.
    assert.doesNotThrow(
        () => preflightDomoveDestination(x, y, state),
    );
});

test('safe-pet preflight admits pass-wall movement into obstructed terrain',
    async () => {
        // This independent seed and timestamp make a starting pet available;
        // the test moves it beside the hero to isolate hack.c:test_move().
        await runSegment({
            seed: 2026101302,
            datetime: '20451013101600',
            nethackrc: 'OPTIONS=name:PassWallPet,role:Valkyrie,race:human,'
                + 'gender:female,align:neutral,!legacy,!tutorial,'
                + '!splash_screen,pettype:dog,!acoustics,!autopickup',
            moves: '',
        });
        const state = game;
        let pet = null;
        for (let monster = state.level.monlist; monster; monster = monster.nmon) {
            if (monster.m_id === state.context.startingpet_mid) pet = monster;
        }
        assert.ok(pet, 'the segment generated its starting pet');
        assert.equal(state.flags.safe_dog, true);

        const x = state.u.ux + 1 < COLNO ? state.u.ux + 1 : state.u.ux - 1;
        const y = state.u.uy;
        state.level.monsters[pet.mx][pet.my] = null;
        pet.mx = x;
        pet.my = y;
        pet.mundetected = false;
        state.level.monsters[x][y] = pet;
        state.level.at(x, y).typ = STONE;
        // One intrinsic bit models the active C Passes_walls property.
        state.u.uprops[PASSES_WALLS] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
        state.u.umonster = PM_XORN;
        state.u.umonnum = PM_XORN;
        state.youmonst.data = state.mons[PM_XORN];

        // C hack.c:test_move():1011-1018 continues when Passes_walls and
        // may_passwall() both permit the obstructed destination. Its safe-pet
        // domove_core() branch therefore reaches the swap helper.
        assert.doesNotThrow(
            () => preflightDomoveDestination(x, y, state),
        );
        assert.equal(
            await test_move(
                state.u.ux,
                state.u.uy,
                x - state.u.ux,
                y - state.u.uy,
                DO_MOVE,
                state,
            ),
            true,
        );
    });

// hack.c carrying_too_much() (2616-2636): the move stops when the hero is
// Overloaded, or more than Burdened with hit points below 10 and not full.
// Capacity levels come from hack.c calc_capacity(): (excess * 2 / wc) + 1.
test('carryingTooMuchToMove follows carrying_too_much()\'s load test', async () => {
    await runSegment({
        // An independent seed and character: only the hero's capacity and
        // hit points matter here.
        seed: 2026110601,
        datetime: '20461106120000',
        nethackrc: 'OPTIONS=name:LoadTest,role:Knight,race:human,'
            + 'gender:male,align:lawful,!legacy,!tutorial,'
            + '!splash_screen,pettype:none',
        moves: ' ',
    });
    const state = game;
    const wc = weight_cap(state);
    const load = (excess) => {
        // One ordinary object stands in for the whole inventory, so the
        // inventory weight is exactly wc + excess.
        state.invent = { oclass: 1, otyp: 1, owt: wc + excess, nobj: null };
    };
    state.u.uhpmax = 16;
    state.u.uhp = 16;
    // Excess 0: unencumbered (calc_capacity returns 0 for excess <= 0).
    load(0);
    assert.equal(carryingTooMuchToMove(state), false);
    // Excess 2 * wc: (2 * wc * 2 / wc) + 1 = 5, OVERLOADED.
    load(2 * wc);
    assert.equal(carryingTooMuchToMove(state), true);
    // Excess wc / 2 rounds to Stressed, (wc / 2 * 2 / wc) + 1 = 2, which is
    // above SLT_ENCUMBER: it stops the move only with low, unfull hit points.
    load(Math.ceil(wc / 2));
    assert.equal(carryingTooMuchToMove(state), false);
    // uhp 9 is the first value below hack.c's `u.uhp < 10` bound.
    state.u.uhp = 9;
    assert.equal(carryingTooMuchToMove(state), true);
    // uhp == uhpmax exempts a hero whose maximum is itself below 10.
    state.u.uhpmax = 9;
    assert.equal(carryingTooMuchToMove(state), false);
});
