import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { takeQueuedReports } from './queued-reports.mjs';

import {
    AIR,
    ALTAR,
    AM_CHAOTIC,
    AM_LAWFUL,
    AM_NEUTRAL,
    CLOUD,
    CORR,
    DELPHI,
    DB_EAST,
    DB_ICE,
    DB_LAVA,
    DB_MOAT,
    DOOR,
    DRAWBRIDGE_DOWN,
    DRAWBRIDGE_UP,
    FLYING,
    FOUNTAIN,
    GRAVE,
    ICE,
    LAVAPOOL,
    LAVAWALL,
    LEVITATION,
    M_AP_FURNITURE,
    MAXNROFROOMS,
    MOAT,
    NATTK,
    OROOM,
    POOL,
    ROOM,
    ROOMOFFSET,
    SDOOR,
    SHOPBASE,
    SINK,
    STAIRS,
    STONE,
    SVALL,
    TEMPLE,
    THRONE,
    TREE,
    VAULT,
    VWALL,
} from '../js/const.js';
import { DUNGEON_DATA } from '../js/dungeon_data.js';
import {
    create_drawbridge,
    drawbridgeFlags,
    drawbridgeUnder,
    is_moat,
    is_pool,
} from '../js/dbridge.js';
import {
    BR_NO_END1,
    BR_NO_END2,
    BR_PORTAL,
    BR_STAIR,
    Can_dig_down,
    Can_fall_thru,
    Can_rise_up,
    Invocation_lev,
    ceiling,
    depth,
    find_hell,
    endgamelevelname,
    br_string2,
    find_mapseen,
    find_level,
    get_annotation,
    induced_align,
    init_mapseen,
    init_dungeons,
    ledger_no,
    ledger_to_dlev,
    ledger_to_dnum,
    level_range,
    maxledgerno,
    on_level,
    interest_mapseen,
    print_mapseen,
    recbranch_mapseen,
    recalc_mapseen,
    rm_mapseen,
    room_discovered,
    surface,
    u_on_newpos,
    assign_rnd_level,
    update_lastseentyp,
    update_mapseen_for,
    seen_string,
    shop_string,
    tunesuffix,
} from '../js/dungeon.js';
import { GameMap } from '../js/game.js';
import { game, resetGame } from '../js/gstate.js';
import {
    AD_DGST, AD_WRAP, AT_ENGL, M1_ANIMAL, PM_DWARF, PM_GNOME,
} from '../js/monsters.js';
import { S_altar } from '../js/symbols.js';
import { enableRngLog, getRngLog, initRng } from '../js/rng.js';
import {
    parseDungeonSource,
    renderDungeonData,
} from './generate-dungeon-data.mjs';
import { lastseentyp_grid } from '../js/dungeon.js';

// recalc_mapseen() asks at_dgn_entrance("The Quest") on every call, and C's
// dungeon_branch() panics when no branch leads there. A constructed level
// needs the smallest dungeon list that answers that question. The entrance
// on level 11 of dungeon 0 is arbitrary; it only has to differ from the
// fixtures' level 1, so the quest summons annotation stays off. Neither
// dungeon is hellish, so Invocation_lev() is false for every fixture level.
function installQuestEntrance(state) {
    state.dungeons = [
        { dname: 'The Dungeons of Doom', flags: { hellish: 0 } },
        { dname: 'The Quest', flags: { hellish: 0 } },
    ];
    state.branches = [{
        end1: { dnum: 0, dlevel: 11 },
        end2: { dnum: 1, dlevel: 1 },
    }];
}

function initialize(seed, roleFilecode = 'Arc', options = {}) {
    resetGame();
    game.urole = { filecode: roleFilecode };
    initRng(seed);
    enableRngLog();
    init_dungeons(game, undefined, options);
    return {
        state: game,
        rng: [...getRngLog()],
        snapshot: snapshot(game),
    };
}

function snapshot(state) {
    return {
        dungeons: state.dungeons.map((dungeon) => ({
            ...dungeon,
            flags: { ...dungeon.flags },
        })),
        levels: state.specialLevels.map((level) => ({
            proto: level.proto,
            boneid: level.boneid,
            dlevel: { ...level.dlevel },
            flags: { ...level.flags },
            rndlevs: level.rndlevs,
        })),
        branches: state.branches.map((branch) => ({
            id: branch.id,
            type: branch.type,
            end1: { ...branch.end1 },
            end2: { ...branch.end2 },
            end1_up: branch.end1_up,
        })),
        topology: structuredClone(state.dungeon_topology),
        tune: state.tune,
    };
}

function assertLinkedList(array, head) {
    assert.equal(head, array[0] ?? null);
    for (let index = 0; index < array.length; ++index)
        assert.equal(array[index].next, array[index + 1] ?? null);
}

function branchValue(branch) {
    // MAXLEVEL=32 and MAXDUNGEON=16 are the source limits used by
    // dungeon.c:insert_branch() to order branch endpoints.
    return (((branch.end1.dnum * 33) + branch.end1.dlevel) * 17 * 33)
        + (branch.end2.dnum * 33)
        + branch.end2.dlevel;
}

test('on_level is null-safe raw dungeon coordinate equality', () => {
    // Dungeon 2, level 3 is arbitrary; the adjacent coordinates isolate each
    // field, while zero coordinates exercise the unassigned-level sentinel.
    assert.equal(on_level({ dnum: 2, dlevel: 3 }, { dnum: 2, dlevel: 3 }), true);
    assert.equal(on_level({ dnum: 1, dlevel: 3 }, { dnum: 2, dlevel: 3 }), false);
    assert.equal(on_level({ dnum: 2, dlevel: 4 }, { dnum: 2, dlevel: 3 }), false);
    assert.equal(on_level(null, { dnum: 2, dlevel: 3 }), false);
    assert.equal(on_level({ dnum: 2, dlevel: 3 }, undefined), false);
    // Lassigned semantics belong to callers; raw zero coordinates are equal.
    assert.equal(on_level({ dnum: 0, dlevel: 0 }, { dnum: 0, dlevel: 0 }), true);
});

test('dbridge moat predicates honor assigned Juiblex level and canonical flags', () => {
    // Interior coordinates isolate dbridge.c bounds checks; flags is the one
    // JavaScript owner of rm.drawbridgemask.
    const x = 7;
    const y = 4;
    const location = { typ: MOAT, flags: 0 };
    const state = {
        level: { at: (atX, atY) => atX === x && atY === y ? location : null },
        u: { uz: { dnum: 0, dlevel: 0 } },
        juiblex_level: { dnum: 0, dlevel: 0 },
    };

    // Lassigned is false for the all-zero uninitialized Juiblex level, even
    // though raw on_level(0, 0) is true.
    assert.equal(is_moat(x, y, state), true);
    assert.equal(is_pool(x, y, state), true);
    assert.equal(drawbridgeFlags(location), 0);
    assert.equal(drawbridgeUnder(location), 0);
    assert.equal(drawbridgeFlags({ drawbridgemask: DB_MOAT }), 0);
    assert.equal(drawbridgeUnder({ drawbridgemask: DB_MOAT }), 0);

    state.juiblex_level = { dnum: 2, dlevel: 3 };
    state.u.uz = { dnum: 2, dlevel: 3 };
    assert.equal(is_moat(x, y, state), false);
    assert.equal(is_pool(x, y, state), true);

    state.u.uz = { dnum: 2, dlevel: 4 };
    location.typ = DRAWBRIDGE_UP;
    location.flags = DB_MOAT;
    assert.equal(is_moat(x, y, state), true);
    location.flags = DB_LAVA;
    assert.equal(is_moat(x, y, state), false);
    assert.equal(is_pool(x, y, state), false);
});

test('create_drawbridge stores its union mask only in location.flags', () => {
    const bridge = { typ: LAVAPOOL, flags: 0 };
    const wall = { typ: VWALL };
    const state = {
        level: {
            at: (x, y) => x === 5 && y === 4 ? bridge
                : x === 6 && y === 4 ? wall : null,
        },
    };

    assert.equal(create_drawbridge(5, 4, DB_EAST, false, state), true);
    assert.equal(bridge.typ, DRAWBRIDGE_UP);
    assert.equal(bridge.flags, DB_EAST | DB_LAVA);
    assert.equal(Object.hasOwn(bridge, 'drawbridgemask'), false);
});

test('assign_rnd_level keeps the C two-way signed draw', () => {
    // dungeon.c:2024 uses `range > 0 ? rnd(range) : -rnd(-range)`.
    // The zero arm therefore evaluates rnd(0), which the work-in-progress
    // build reports and answers 1 without a draw (rnd.c:157-161); there is
    // no third JS-only arm. Its one caller, do.c:1565, skips a zero range.
    const { state } = initialize(0x30d0);
    const destination = { dnum: 0, dlevel: 7 };
    const drawsBefore = getRngLog().length;
    assign_rnd_level(destination, { dnum: 0, dlevel: 7 }, 0, state);
    // 7 - rnd(0), with rnd(0) answering 1.
    assert.deepEqual(destination, { dnum: 0, dlevel: 6 });
    assert.equal(getRngLog().length, drawsBefore);
    assert.deepEqual(takeQueuedReports(state), ['rnd(0) attempted']);

    assign_rnd_level(destination, { dnum: 0, dlevel: 7 }, -1, state);
    assert.equal(destination.dlevel, 6,
        'a negative range applies the one-based rnd result with a minus');
    assert.equal(getRngLog().at(-1), 'rnd(1)=1');
});

test('ledger mapping preserves every dungeon boundary and rejects gaps', () => {
    const state = {
        dungeons: [
            { ledger_start: 0, num_dunlevs: 3 },
            { ledger_start: 3, num_dunlevs: 2 },
            { ledger_start: 5, num_dunlevs: 1 },
        ],
    };
    for (let dnum = 0; dnum < state.dungeons.length; ++dnum) {
        const dungeon = state.dungeons[dnum];
        for (let dlevel = 1; dlevel <= dungeon.num_dunlevs; ++dlevel) {
            const ledger = ledger_no({ dnum, dlevel }, state);
            assert.equal(ledger_to_dnum(ledger, state), dnum);
            assert.equal(ledger_to_dlev(ledger, state), dlevel);
        }
    }
    assert.throws(
        () => ledger_to_dnum(0, state),
        /ledger_to_dnum\(0\)/u,
    );
    assert.throws(
        () => ledger_to_dlev(7, state),
        /ledger_to_dnum\(7\)/u,
    );
});

test('update_lastseentyp remembers a raised drawbridge underlay', () => {
    // The arbitrary interior coordinate isolates the topology projection from
    // edge handling. DB_ICE exercises db_under_typ() rather than levl.typ.
    const x = 7;
    const y = 4;
    const read = (location) => {
        const state = {
            level: {
                at: (atX, atY) => atX === x && atY === y ? location : null,
                monsters: [],
            },
        };
        const typ = update_lastseentyp(x, y, state);
        assert.equal(lastseentyp_grid(state)[x][y], typ);
        return typ;
    };

    assert.equal(read({ typ: DRAWBRIDGE_UP, flags: DB_ICE }), ICE);
    // flags is the one JavaScript storage slot for C's drawbridgemask. DB_LAVA
    // rather than DB_MOAT, because DB_MOAT is 0 and a zero underlay would also
    // exercise db_under_typ()'s default arm.
    assert.equal(read({ typ: DRAWBRIDGE_UP, flags: DB_LAVA }),
        LAVAPOOL);
    // DB_MOAT is 0, so a drawbridge that records no underlay at all spans
    // water, which is also what C's db_under_typ() default answers.
    assert.equal(read({ typ: DRAWBRIDGE_UP }), MOAT);
});

test('update_mapseen_for reads one square and refreshes the hero\'s own', () => {
    // dungeon.c:2941-2947. recalc_mapseen() writes svl.lastseentyp in one
    // place, update_lastseentyp(u.ux, u.uy) at 3191 behind !Levitation, so the
    // whole observable effect is the hero's own square plus the read.
    const state = resetGame();
    state.level = new GameMap();
    // init_mapseen() owns the overview record before C permits a level-wide
    // recalc. Level 1 of dungeon 0 is arbitrary ordinary-level identity.
    state.u = {
        ux: 4,
        uy: 4,
        uz: { dnum: 0, dlevel: 1 },
        uprops: [],
        urooms: [0],
    };
    init_mapseen(state.u.uz, state);
    installQuestEntrance(state);
    state.level.at(4, 4).typ = ROOM;
    state.level.at(5, 4).typ = CORR;

    // Nothing has been seen yet, so C's zeroed svl.lastseentyp reads STONE.
    assert.equal(update_mapseen_for(5, 4, state), STONE);
    assert.equal(lastseentyp_grid(state)[4][4], ROOM);
    // The read square itself is untouched: only the hero's own is refreshed.
    assert.equal(lastseentyp_grid(state)[5][4], STONE);

    // Once the target has been seen, the value read back is the one already
    // recorded there, which is what lock.c:580 compares against afterwards.
    update_lastseentyp(5, 4, state);
    assert.equal(update_mapseen_for(5, 4, state), CORR);

    // A levitating hero cannot feel her own square, so C skips the write.
    state.level.at(4, 4).typ = CORR;
    state.u.uprops[LEVITATION] = { intrinsic: 1, extrinsic: 0, blocked: 0 };
    update_mapseen_for(5, 4, state);
    assert.equal(lastseentyp_grid(state)[4][4], ROOM);
    state.u.uprops[LEVITATION] = { intrinsic: 0, extrinsic: 0, blocked: 0 };
    update_mapseen_for(5, 4, state);
    assert.equal(lastseentyp_grid(state)[4][4], CORR);
});

test('init_mapseen sorts records and clears the remembered-terrain grid', () => {
    const state = resetGame();
    state.level = new GameMap();
    // A grid savelev() has already copied for the departing level.
    const departing = [[FOUNTAIN]];
    state.lastseentyp = departing;

    init_mapseen({ dnum: 1, dlevel: 2 }, state);
    init_mapseen({ dnum: 0, dlevel: 3 }, state);
    init_mapseen({ dnum: 0, dlevel: 1 }, state);

    assert.deepEqual(
        state.svm.mapseenchn.map(({ lev }) => lev),
        [
            { dnum: 0, dlevel: 1 },
            { dnum: 0, dlevel: 3 },
            { dnum: 1, dlevel: 2 },
        ],
    );
    // dungeon.c:2848-2850 memsets svl.lastseentyp; the copy is untouched.
    assert.equal(lastseentyp_grid(state)[0][0], STONE);
    assert.equal(departing[0][0], FOUNTAIN);
    assert.equal(new GameMap().lastseentyp, undefined,
        'the grid is not part of the level structure');
});

test('rm_mapseen removes the first node for its source ledger number', () => {
    const cSource = readFileSync(
        new URL('../nethack-c/upstream/src/dungeon.c', import.meta.url),
        'utf8',
    );
    const cStart = cSource.indexOf('\nrm_mapseen(int ledger_num)');
    const cEnd = cSource.indexOf('\nstaticfn void\nsave_mapseen', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart,
        'the complete upstream rm_mapseen definition is present');
    const cFunction = cSource.slice(cStart, cEnd);
    assert.match(cFunction,
        /svd\.dungeons\[mptr->lev\.dnum\]\.ledger_start \+ mptr->lev\.dlevel\s*== ledger_num/u);
    assert.match(cFunction, /if \(!mptr\)\s+return;/u);
    assert.match(cFunction, /if \(mptr->custom\)\s+free\([^;]+mptr->custom/u);
    assert.match(cFunction,
        /bpnext = mptr->final_resting_place;\s+while \(\(bp = bpnext\) != NULL\)/u);
    assert.match(cFunction, /mprev->next = mptr->next;/u);
    assert.match(cFunction, /svm\.mapseenchn = mptr->next;/u);

    const state = resetGame();
    state.dungeons = [
        { ledger_start: 0 },
        { ledger_start: 20 },
    ];
    state.svm ??= {};
    const head = { lev: { dnum: 0, dlevel: 1 } };
    const removed = {
        lev: { dnum: 1, dlevel: 1 },
        custom: 'old level',
        custom_lth: 9,
        final_resting_place: { next: { next: null } },
    };
    const duplicate = { lev: { dnum: 1, dlevel: 1 } };
    const tail = { lev: { dnum: 0, dlevel: 3 } };
    state.svm.mapseenchn = [head, removed, duplicate, tail];

    // C stops at the first matching node and unlinks it through its previous
    // node; if duplicate data already exists, the later node remains.
    rm_mapseen(21, state);
    assert.deepEqual(state.svm.mapseenchn, [head, duplicate, tail]);

    // The next matching node is now at the head, the C `mprev == NULL` arm.
    rm_mapseen(21, state);
    assert.deepEqual(state.svm.mapseenchn, [head, tail]);

    // The no-match branch returns without replacing or mutating the chain.
    const chain = state.svm.mapseenchn;
    rm_mapseen(99, state);
    assert.equal(state.svm.mapseenchn, chain);
    assert.deepEqual(chain, [head, tail]);
});

test('makemap_prepost removes the old overview node before replacing a level', () => {
    const cmdSource = readFileSync(
        new URL('../js/cmd.js', import.meta.url),
        'utf8',
    );
    assert.match(cmdSource,
        /await makemap_remove_mons\(state\);\s+const ledger = ledger_no\(state\.u\.uz, state\);\s+rm_mapseen\(ledger, state\);/u);
    assert.doesNotMatch(cmdSource, /note_unported\('dungeon\.c rm_mapseen'\)/u);
});

test('recalc_mapseen takes altar alignment from mimics and Astral sight', () => {
    const state = resetGame();
    state.level = new GameMap();
    state.u = {
        ux: 1,
        uy: 1,
        uz: { dnum: 0, dlevel: 1 },
        uprops: [],
        urooms: [0],
    };
    init_mapseen(state.u.uz, state);
    installQuestEntrance(state);
    state.lastseentyp = Array.from(
        { length: 80 }, () => new Array(21).fill(STONE),
    );
    lastseentyp_grid(state)[5][5] = ALTAR;
    state.level.at(5, 5).typ = ROOM;
    state.level.at(5, 5).seenv = SVALL;
    state.level.monsters[5][5] = {
        m_ap_type: M_AP_FURNITURE,
        mappearance: S_altar,
        mextra: { mcorpsenm: AM_LAWFUL },
    };

    recalc_mapseen(state);
    const mapseen = find_mapseen(state.u.uz, state);
    assert.equal(mapseen.feat.naltar, 1);
    assert.equal(mapseen.feat.msalign, 3,
        'Amask2msa converts lawful mask 4 to packed value 3');

    state.astral_level = { ...state.u.uz };
    state.level.at(5, 5).seenv = 1;
    recalc_mapseen(state);
    assert.equal(mapseen.feat.msalign, 0,
        'a partially seen Astral altar does not reveal alignment');
});

test('recalc_mapseen rebuilds summaries for every seen room family', () => {
    const state = resetGame();
    state.level = new GameMap();
    state.u = {
        ux: 1,
        uy: 1,
        uz: { dnum: 0, dlevel: 1 },
        uprops: [],
        urooms: [0],
    };
    const mapseen = init_mapseen(state.u.uz, state);
    installQuestEntrance(state);
    state.lastseentyp = Array.from(
        { length: 80 }, () => new Array(21).fill(STONE),
    );
    state.level.rooms = [
        { rtype: SHOPBASE, orig_rtype: SHOPBASE },
        { rtype: SHOPBASE + 1, orig_rtype: SHOPBASE + 1 },
        { rtype: SHOPBASE + 1, orig_rtype: SHOPBASE + 1 },
        { rtype: TEMPLE, orig_rtype: TEMPLE },
        { rtype: OROOM, orig_rtype: DELPHI },
    ];
    for (let roomIndex = 0; roomIndex < state.level.rooms.length; ++roomIndex)
        mapseen.msrooms[roomIndex].seen = 1;
    // The third shop is unattended, which uses SHOPBASE-1 as the source's
    // stronger summary even though the two attended shops have mixed types.
    mapseen.msrooms[2].untended = 1;

    recalc_mapseen(state);

    assert.equal(mapseen.feat.nshop, 3,
        'three is the packed feature-count saturation value');
    assert.equal(mapseen.feat.shoptype, SHOPBASE - 1);
    assert.equal(mapseen.feat.ntemple, 1);
    assert.equal(mapseen.flags.oracle, 1);

    state.level.rooms = state.level.rooms.map(() => ({
        rtype: OROOM,
        orig_rtype: OROOM,
    }));
    recalc_mapseen(state);

    assert.equal(mapseen.feat.nshop, 0);
    assert.equal(mapseen.feat.shoptype, 0);
    assert.equal(mapseen.feat.ntemple, 0);
    assert.equal(mapseen.flags.oracle, 0);
    assert.ok(mapseen.msrooms.slice(0, 5).every(({ seen }) => seen === 1),
        'recalculation preserves the five source discovery bits');
});

test('recalc_mapseen counts every remembered feature and saturates at three',
    () => {
        for (const [terrain, field] of [
            [TREE, 'ntree'],
            [THRONE, 'nthrone'],
            [SINK, 'nsink'],
            [GRAVE, 'ngrave'],
        ]) {
            const state = resetGame();
            state.level = new GameMap();
            state.u = {
                ux: 1,
                uy: 1,
                uz: { dnum: 0, dlevel: 1 },
                uprops: [],
                urooms: [0],
            };
            const mapseen = init_mapseen(state.u.uz, state);
            installQuestEntrance(state);
            state.lastseentyp = Array.from(
                { length: 80 }, () => new Array(21).fill(STONE),
            );
            // Four instances cross the three-value packed saturation bound.
            for (let x = 2; x <= 5; ++x)
                lastseentyp_grid(state)[x][2] = terrain;

            recalc_mapseen(state);

            assert.equal(mapseen.feat[field], 3, field);
        }
    });

test('recalc_mapseen resolves encoded subrooms through their parent graph',
    () => {
        const state = resetGame();
        state.level = new GameMap();
        state.u = {
            ux: 1,
            uy: 1,
            uz: { dnum: 0, dlevel: 1 },
            uprops: [],
            urooms: [0],
        };
        const mapseen = init_mapseen(state.u.uz, state);
        installQuestEntrance(state);
        state.lastseentyp = Array.from(
            { length: 80 }, () => new Array(21).fill(STONE),
        );
        // C places the first subroom at MAXNROFROOMS + 1 in its contiguous
        // rooms allocation. JS persists that same identity in roomnoidx on
        // the parent room's sbrooms graph.
        const subroomIndex = MAXNROFROOMS + 1;
        state.level.rooms = [{
            roomnoidx: 0,
            rtype: OROOM,
            orig_rtype: OROOM,
            nsubrooms: 1,
            sbrooms: [{
                roomnoidx: subroomIndex,
                rtype: SHOPBASE,
                orig_rtype: SHOPBASE,
                nsubrooms: 0,
                sbrooms: [],
            }],
        }];
        // A stale current-level convenience array must not own persisted room
        // identity; savelev() retains level.rooms and its nested graph.
        state.subrooms = [];

        room_discovered(subroomIndex, state);

        assert.equal(mapseen.msrooms[subroomIndex].seen, 1);
        assert.equal(mapseen.feat.nshop, 1);
        assert.equal(mapseen.feat.shoptype, SHOPBASE);
    });

test('induced_align short-circuits special, dungeon, then random masks', () => {
    const state = {
        u: { uz: { dnum: 0, dlevel: 3 } },
        specialLevels: [{
            dlevel: { dnum: 0, dlevel: 3 },
            flags: { align: AM_LAWFUL },
        }],
        dungeons: [{ flags: { align: AM_NEUTRAL } }],
    };
    const run = (draws) => {
        const bounds = [];
        const values = [...draws];
        const result = induced_align(80, state, (bound) => {
            bounds.push(bound);
            return values.shift();
        });
        assert.deepEqual(values, []);
        return { bounds, result };
    };

    assert.deepEqual(run([79]), {
        bounds: [100],
        result: AM_LAWFUL,
    });
    assert.deepEqual(run([80, 0]), {
        bounds: [100, 100],
        result: AM_NEUTRAL,
    });
    assert.deepEqual(run([99, 99, 0]), {
        bounds: [100, 100, 3],
        result: AM_CHAOTIC,
    });
});

test('endgamelevelname matches dungeon.c plane names and fallback', () => {
    assert.deepEqual(
        [-5, -4, -3, -2, -1, 0].map(endgamelevelname),
        [
            'Astral Plane',
            'Plane of Water',
            'Plane of Fire',
            'Plane of Air',
            'Plane of Earth',
            'unknown plane #0',
        ],
    );
});

test('overview helper strings match dungeon.c source branches', () => {
    // dungeon.c:3365-3382 uses packed counts 0, 1, 2 and 3 and the exact
    // vowels[] table from decl.c:111 for the singular article.
    assert.deepEqual(
        [0, 1, 1, 2, 3, 4].map((count, index) => seen_string(
            count, ['altar', 'altar', 'throne', 'shop', 'grave', 'sink'][index],
        )),
        ['no', 'an', 'a', 'some', 'many', '(unknown)'],
    );

    // dungeon.c:3385-3405 distinguishes all branch directions and seals a
    // quest portal after qexpelled has been set.
    const state = {
        quest_dnum: 2,
        u: { uevent: { qexpelled: true } },
    };
    assert.equal(br_string2({ type: BR_PORTAL, end2: { dnum: 2 } }, state),
        'Sealed portal');
    assert.equal(br_string2({ type: BR_PORTAL, end2: { dnum: 1 } }, state),
        'Portal');
    assert.equal(br_string2({ type: BR_NO_END1 }, state), 'Connection');
    assert.equal(br_string2({ type: BR_NO_END2, end1_up: true }, state),
        'One way stairs up');
    assert.equal(br_string2({ type: BR_NO_END2, end1_up: false }, state),
        'One way stairs down');
    assert.equal(br_string2({ type: BR_STAIR, end1_up: true }, state),
        'Stairs up');
    assert.equal(br_string2({ type: BR_STAIR, end1_up: false }, state),
        'Stairs down');
    assert.equal(br_string2({ type: 99 }, state), '(unknown)');

    // dungeon.c:3439-3457 uses SHOPBASE-1 for an unattended shop and then
    // prefers generated annotations over full shop names.
    assert.equal(shop_string(SHOPBASE - 1), 'untended shop');
    assert.equal(shop_string(SHOPBASE), 'general store');
    assert.equal(shop_string(SHOPBASE + 1), 'armor shop');
    assert.equal(shop_string(999), 'shop?');
});

test('tunesuffix follows the Castle tune knowledge states', () => {
    // dungeon.c:3459-3475 emits no suffix without both remembered Castle
    // state and heard tune; value 1 uses the generic five-note description.
    const mapseen = { flags: { castletune: 1 } };
    assert.equal(tunesuffix(mapseen, {
        u: { uevent: { uheard_tune: 0 } },
    }), '');
    assert.equal(tunesuffix(mapseen, {
        u: { uevent: { uheard_tune: 1 } },
    }), ' (play 5-note tune to open or close drawbridge)');
    assert.equal(tunesuffix(mapseen, {
        tune: 'ABCDE',
        u: { uevent: { uheard_tune: 2 } },
    }), ' (play notes "ABCDE" to open or close drawbridge)');
});

test('print_mapseen emits source-ordered overview rows', () => {
    // dungeon.c:3516-3734. This synthetic ordinary level exercises the
    // heading, feature summary, Castle annotation, branch description, and
    // m-prefix selector while keeping all values independently chosen.
    const state = {
        dungeons: [{
            dname: 'The Dungeons of Doom', depth_start: 1, entry_lev: 1,
            dunlev_ureached: 5,
        }, { dname: 'The Gnomish Mines', depth_start: 5, entry_lev: 1 }],
        quest_dnum: 9,
        knox_level: { dnum: 9, dlevel: 1 },
        u: {
            uz: { dnum: 0, dlevel: 3 },
            uevent: { uheard_tune: 1 },
            ualign: { type: 0 },
        },
        svt: { tune: 'ABCDE' },
        branches: [{ end1: { dnum: 0, dlevel: 1 },
            end2: { dnum: 0, dlevel: 3 } }],
        specialLevels: [],
        flags: {},
        iflags: {},
        svm: {},
    };
    const rows = [];
    print_mapseen(rows, {
        lev: { dnum: 0, dlevel: 3 },
        feat: { nshop: 1, shoptype: SHOPBASE + 1 },
        flags: { castle: 1, castletune: 1 },
        custom: 'Castle approach',
        br: {
            type: BR_STAIR,
            end1_up: true,
            end2: { dnum: 1, dlevel: 2 },
        },
        final_resting_place: null,
    }, 0, 0, true, state);
    assert.deepEqual(rows.map((row) => row.text ?? row.label), [
        'The Dungeons of Doom: levels 1 to 5',
        '   Level 3: "Castle approach" <- You are here.',
        '      An armor shop.',
        '      The castle (play 5-note tune to open or close drawbridge).',
        '      Stairs up to The Gnomish Mines, level 6.',
    ]);
});

test('recbranch_mapseen remembers only a forward branch transition', async () => {
    // dungeon.c:2446-2473. The branch list is the C svb.branches linked list;
    // mapseenchn owns the one overview record whose `br` field is changed.
    const cSource = readFileSync(
        new URL('../nethack-c/upstream/src/dungeon.c', import.meta.url),
        'utf8',
    );
    const cStart = cSource.indexOf('\nrecbranch_mapseen(');
    const cEnd = cSource.indexOf('\nstaticfn char *', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart,
        'the complete upstream recbranch_mapseen definition is present');
    const cFunction = cSource.slice(cStart, cEnd);
    assert.match(cFunction, /source->dnum == dest->dnum/u);
    assert.match(cFunction, /on_level\(source, &br->end1\)/u);
    assert.match(cFunction, /on_level\(dest, &br->end2\)/u);
    assert.match(cFunction, /mptr->br = br/u);
    assert.match(cFunction, /impossible\("Two branches on the same level\?"\)/u);
    assert.match(cFunction,
        /impossible\("Can't note branch for unseen level \(%d, %d\)"/u);

    const forward = {
        next: null,
        type: BR_STAIR,
        end1: { dnum: 0, dlevel: 6 },
        end2: { dnum: 1, dlevel: 1 },
        end1_up: false,
    };
    const unrelated = {
        next: forward,
        type: BR_PORTAL,
        end1: { dnum: 0, dlevel: 8 },
        end2: { dnum: 2, dlevel: 1 },
        end1_up: false,
    };
    const sourceMapseen = {
        lev: { dnum: 0, dlevel: 6 },
        br: null,
    };
    const state = {
        svb: { branches: unrelated },
        svm: { mapseenchn: [sourceMapseen] },
    };
    const reports = [];
    const env = { impossible: (text) => { reports.push(text); } };

    // The matching branch is found after an unrelated C-list entry.
    await recbranch_mapseen(
        { dnum: 0, dlevel: 6 }, { dnum: 1, dlevel: 1 }, state, env,
    );
    assert.equal(sourceMapseen.br, forward);

    // Reverse travel is explicitly ignored, even after the forward branch
    // has been remembered.
    const remembered = sourceMapseen.br;
    await recbranch_mapseen(
        { dnum: 1, dlevel: 1 }, { dnum: 0, dlevel: 6 }, state, env,
    );
    assert.equal(sourceMapseen.br, remembered);

    // Same-dungeon movement and an unrelated cross-dungeon destination both
    // leave the record alone without a report.
    await recbranch_mapseen(
        { dnum: 0, dlevel: 6 }, { dnum: 0, dlevel: 7 }, state, env,
    );
    await recbranch_mapseen(
        { dnum: 0, dlevel: 6 }, { dnum: 2, dlevel: 1 }, state, env,
    );
    assert.equal(sourceMapseen.br, remembered);
    assert.deepEqual(reports, []);

    // A forward branch from a level with no overview record (D:7 has none
    // here) reports it and manufactures no record.
    const sevenToOne = {
        next: unrelated, type: BR_STAIR, end1: { dnum: 0, dlevel: 7 },
        end2: { dnum: 1, dlevel: 1 }, end1_up: false,
    };
    state.svb.branches = sevenToOne;
    await recbranch_mapseen(
        { dnum: 0, dlevel: 7 }, { dnum: 1, dlevel: 1 }, state, env,
    );
    assert.equal(state.svm.mapseenchn.length, 1);
    assert.deepEqual(reports, ["Can't note branch for unseen level (0, 7)"]);

    // A second branch on D:6 (the D:8 portal fixture moved to D:6) is
    // reported, then remembered anyway.
    reports.length = 0;
    unrelated.end1 = { dnum: 0, dlevel: 6 };
    await recbranch_mapseen(
        { dnum: 0, dlevel: 6 }, { dnum: 2, dlevel: 1 }, state, env,
    );
    assert.deepEqual(reports, ['Two branches on the same level?']);
    assert.equal(sourceMapseen.br, unrelated);
});

test('get_annotation returns only an existing level annotation', () => {
    // dungeon.c:2478-2485. Pin the complete upstream helper and its null
    // result for an unseen level rather than manufacturing a mapseen entry.
    const cSource = readFileSync(
        new URL('../nethack-c/upstream/src/dungeon.c', import.meta.url),
        'utf8',
    );
    const cStart = cSource.indexOf('\nget_annotation(');
    const cEnd = cSource.indexOf('\n/* print the annotation', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart,
        'the complete upstream get_annotation definition is present');
    const cFunction = cSource.slice(cStart, cEnd);
    assert.match(cFunction, /find_mapseen\(lev\)/u);
    assert.match(cFunction, /return mptr->custom/u);
    assert.match(cFunction, /return NULL/u);
    const printStart = cSource.indexOf('\nprint_level_annotation(void)');
    const printEnd = cSource.indexOf('\n/* ask user to annotate', printStart);
    assert.ok(printStart >= 0 && printEnd > printStart,
        'the complete upstream print_level_annotation definition is present');
    const printFunction = cSource.slice(printStart, printEnd);
    assert.match(printFunction, /get_annotation\(&u\.uz\)/u);
    assert.match(printFunction, /You\("remember this level as %s\."/u);

    const state = {
        svm: {
            mapseenchn: [{
                lev: { dnum: 0, dlevel: 3 },
                custom: 'annotated vault',
            }],
        },
    };
    assert.equal(
        get_annotation({ dnum: 0, dlevel: 3 }, state),
        'annotated vault',
    );
    assert.equal(get_annotation({ dnum: 0, dlevel: 4 }, state), null);
    assert.equal(get_annotation(null, state), null);
});

test('goto_level prints the annotation at the source arrival boundary', () => {
    // do.c:1970-1976. The message must follow monster notices and precede
    // special-room arrival output, preserving source evaluation order.
    const source = readFileSync(
        new URL('../js/do.js', import.meta.url),
        'utf8',
    );
    const notices = source.indexOf('await notice_all_mons(true, state);');
    const annotation = source.indexOf(
        'await print_level_annotation(state);', notices,
    );
    const specialRoom = source.indexOf(
        'await check_special_room(false, state);', annotation,
    );
    assert.ok(notices >= 0, 'goto_level notices destination monsters');
    assert.ok(annotation > notices,
        'annotation follows destination monster notices');
    assert.ok(specialRoom > annotation,
        'annotation precedes special-room arrival output');
});

test('goto_level wires recbranch_mapseen before assign_level', () => {
    // do.c:1669-1675. Pin the production caller and its source ordering in
    // addition to the helper's constructed-state behavior above.
    const source = readFileSync(
        new URL('../js/do.js', import.meta.url),
        'utf8',
    );
    const branchCall = source.indexOf(
        'recbranch_mapseen(u.uz, newlevel, state);',
    );
    const levelAssignment = source.indexOf(
        'assign_level(u.uz, newlevel);', branchCall,
    );
    assert.ok(branchCall >= 0, 'goto_level calls recbranch_mapseen');
    assert.ok(levelAssignment > branchCall,
        'branch recording precedes the u.uz assignment');
});

test('interest_mapseen filters tutorial, unreachable, and deepest levels', () => {
    // dungeon.c:2880-2938. The current level and the deepest reached level
    // stay visible; tutorial records are visible only while in tutorial.
    const state = {
        tutorial_dnum: 3,
        sokoban_dnum: 4,
        astral_level: { dnum: 5, dlevel: 1 },
        u: { uz: { dnum: 0, dlevel: 1 } },
        dungeons: [{ dunlev_ureached: 4 }],
    };
    assert.equal(interest_mapseen({ lev: { dnum: 0, dlevel: 1 } }, state), true);
    assert.equal(interest_mapseen({ lev: { dnum: 0, dlevel: 4 } }, state), true);
    assert.equal(interest_mapseen({ lev: { dnum: 0, dlevel: 2 } }, state), false);
    assert.equal(interest_mapseen({
        lev: { dnum: 0, dlevel: 2 }, flags: { notreachable: 1 },
    }, state), false);
    assert.equal(interest_mapseen({ lev: { dnum: 3, dlevel: 1 } }, state), false);
    state.u.uz = { dnum: 3, dlevel: 1 };
    assert.equal(interest_mapseen({ lev: { dnum: 3, dlevel: 1 } }, state), true);
});

test('generated dungeon data exactly matches the pinned Lua table', () => {
    const source = readFileSync(
        new URL('../nethack-c/upstream/dat/dungeon.lua', import.meta.url),
        'utf8',
    );
    const parsed = parseDungeonSource(source);
    assert.deepEqual(DUNGEON_DATA, parsed);
    assert.equal(
        readFileSync(new URL('../js/dungeon_data.js', import.meta.url), 'utf8'),
        renderDungeonData(parsed),
    );

    // dat/dungeon.lua defines nine dungeons, 37 special-level prototypes,
    // and seven connections. These counts catch an omitted table entry.
    assert.equal(DUNGEON_DATA.length, 9);
    assert.equal(
        DUNGEON_DATA.reduce(
            (count, dungeon) => count + (dungeon.levels?.length ?? 0),
            0,
        ),
        37,
    );
    assert.equal(
        DUNGEON_DATA.reduce(
            (count, dungeon) => count + (dungeon.branches?.length ?? 0),
            0,
        ),
        7,
    );
    assert.deepEqual(
        DUNGEON_DATA.map((dungeon) => dungeon.name),
        [
            'The Dungeons of Doom',
            'Gehennom',
            'The Gnomish Mines',
            'The Quest',
            'Sokoban',
            'Fort Ludios',
            "Vlad's Tower",
            'The Elemental Planes',
            'The Tutorial',
        ],
    );
});

test('fresh seeds produce complete, internally consistent topology', () => {
    // These irrational-number prefixes are unrelated to contest recordings
    // and exercise different level placements, lengths, and castle tunes.
    const seeds = [271828, 314159, 1618033, 1414213];
    const snapshots = [];

    for (const seed of seeds) {
        const { state, snapshot: current } = initialize(seed, 'Hea');
        snapshots.push(current);

        assert.equal(state.n_dgns, DUNGEON_DATA.length);
        assert.deepEqual(
            state.dungeons.map((dungeon) => dungeon.dname),
            DUNGEON_DATA.map((dungeon) => dungeon.name),
        );
        assert.equal(state.branches.length, 7);
        // The 40%-chance big room is the only prototype which may be absent.
        assert.ok(
            state.specialLevels.length === 36
            || state.specialLevels.length === 37,
        );
        assertLinkedList(state.branches, state.svb.branches);
        assertLinkedList(state.specialLevels, state.sp_levchn);

        let nextLedger = 0;
        for (const dungeon of state.dungeons) {
            assert.equal(dungeon.ledger_start, nextLedger);
            assert.ok(dungeon.num_dunlevs >= 1 && dungeon.num_dunlevs <= 32);
            assert.ok(
                dungeon.entry_lev >= 1
                && dungeon.entry_lev <= dungeon.num_dunlevs,
            );
            nextLedger += dungeon.num_dunlevs;
        }
        assert.equal(maxledgerno(state), nextLedger);
        assert.equal(
            ledger_no(
                {
                    dnum: state.n_dgns - 1,
                    dlevel: state.dungeons.at(-1).num_dunlevs,
                },
                state,
            ),
            nextLedger,
        );

        for (let index = 1; index < state.branches.length; ++index) {
            assert.ok(
                branchValue(state.branches[index - 1])
                <= branchValue(state.branches[index]),
            );
        }
        assert.deepEqual(
            new Set(state.branches.map((branch) => branch.end2.dnum)),
            // Every connected child dungeon appears once; the tutorial is
            // the sole unconnected dungeon in dat/dungeon.lua.
            new Set([1, 2, 3, 4, 5, 6, 7]),
        );

        const fortBranch = state.branches.find(
            (branch) => branch.end2.dnum === 5,
        );
        assert.equal(fortBranch.end1.dnum, state.n_dgns);

        const occupied = new Set();
        for (const level of state.specialLevels) {
            const dungeon = state.dungeons[level.dlevel.dnum];
            assert.ok(level.dlevel.dlevel >= 1);
            assert.ok(level.dlevel.dlevel <= dungeon.num_dunlevs);
            const key = `${level.dlevel.dnum}:${level.dlevel.dlevel}`;
            assert.equal(occupied.has(key), false);
            occupied.add(key);
        }

        assert.equal(state.dungeon_topology.d_mines_dnum, 2);
        assert.equal(state.dungeon_topology.d_quest_dnum, 3);
        assert.equal(state.dungeon_topology.d_sokoban_dnum, 4);
        assert.equal(state.dungeon_topology.d_tower_dnum, 6);
        assert.equal(state.dungeon_topology.d_tutorial_dnum, 8);
        if (!find_level('bigrm', state)) {
            assert.deepEqual(state.bigroom_level, { dnum: 0, dlevel: 0 });
            assert.equal(
                state.bigroom_level,
                state.dungeon_topology.d_bigroom_level,
            );
        }
        assert.match(state.tune, /^[A-G]{5}$/u);
    }

    assert.ok(
        snapshots.some(
            (candidate) => JSON.stringify(candidate) !== JSON.stringify(snapshots[0]),
        ),
    );
});

test('special-level chains, fixups, and source quirks are preserved', () => {
    const { state } = initialize(57721, 'Wiz');
    const wizard1 = find_level('wizard1', state);
    const wizard2 = find_level('wizard2', state);
    const wizard3 = find_level('wizard3', state);
    assert.equal(wizard2.dlevel.dlevel, wizard1.dlevel.dlevel + 1);
    assert.equal(wizard3.dlevel.dlevel, wizard1.dlevel.dlevel + 2);

    const questLevels = state.specialLevels
        .filter((level) => level.dlevel.dnum === state.quest_dnum)
        .map((level) => level.proto);
    assert.deepEqual(questLevels, ['Wiz-strt', 'Wiz-loca', 'Wiz-goal']);
    assert.deepEqual(state.qstart_level, state.dungeon_topology.d_qstart_level);
    assert.deepEqual(state.qlocate_level, state.dungeon_topology.d_qlocate_level);
    assert.deepEqual(state.nemesis_level, state.dungeon_topology.d_nemesis_level);

    assert.equal(find_level('ORACLE', state).flags.align, 2);
    assert.equal(find_level('medusa', state).flags.align, 1);
    // C's zero char is represented by a falsy empty string so later bones
    // checks can preserve `!boneid` without JS truthiness surprises.
    assert.equal(find_level('medusa', state).boneid, '');
    assert.equal(state.dungeons[state.tutorial_dnum].boneid, '');
    // dungeon.c assigns shifted loader alignment masks to a three-bit field;
    // the recorder's BITFIELDS build truncates those dungeon values to zero.
    assert.ok(state.dungeons.every((dungeon) => dungeon.flags.align === 0));

    const endgame = state.dungeons[7];
    assert.equal(endgame.entry_lev, endgame.num_dunlevs - 1);
    assert.equal(depth(state.earth_level, state), -1);
});

test('find_hell writes the valley gateway into its destination', () => {
    const source = readFileSync(
        new URL('../nethack-c/upstream/src/dungeon.c', import.meta.url),
        'utf8',
    );
    assert.match(source, /find_hell\(d_level \*lev\)[\s\S]*?lev->dnum = valley_level\.dnum;\s*lev->dlevel = 1;/u);

    const destination = { dnum: 6, dlevel: 9 };
    find_hell(destination, { valley_level: { dnum: 3, dlevel: 5 } });
    assert.deepEqual(destination, { dnum: 3, dlevel: 1 });
});

test('non-wizard chance checks and wizard bypass follow source control flow', () => {
    const ordinary = initialize(223606, 'Val');
    const wizard = initialize(223606, 'Val', { wizard: true });
    const ordinaryHundreds = ordinary.rng.filter(
        (entry) => entry.startsWith('rn2(100)='),
    );

    // Nine dungeon tables and 37 level tables each perform one chance check.
    assert.equal(ordinaryHundreds.length, 46);
    assert.equal(
        wizard.rng.some((entry) => entry.startsWith('rn2(100)=')),
        false,
    );
    assert.ok(find_level('bigrm', wizard.state));
    assert.ok(wizard.rng.length < ordinary.rng.length);
});

test('private Lua startup and debug-mode wizard semantics match the source', () => {
    const ordinary = initialize(223606, 'Val');
    assert.match(ordinary.rng[0], /^rn2\(3\)=/u);
    assert.match(ordinary.rng[1], /^rn2\(2\)=/u);

    resetGame();
    game.urole = { filecode: 'Val' };
    game.flags = { debug: true };
    initRng(223606);
    enableRngLog();
    init_dungeons();
    const debugRng = [...getRngLog()];
    assert.match(debugRng[0], /^rn2\(3\)=/u);
    assert.match(debugRng[1], /^rn2\(2\)=/u);
    assert.equal(
        debugRng.some((entry) => entry.startsWith('rn2(100)=')),
        false,
    );
    assert.ok(find_level('bigrm'));
});

test('reinitialization clears a stale optional-level alias', () => {
    resetGame();
    game.urole = { filecode: 'Hea' };
    game.bigroom_level = { dnum: 99, dlevel: 99 };
    initRng(1);
    enableRngLog();

    // Force the optional big room's chance check to fail while keeping every
    // bounded draw valid. This exercises the alias reset without relying on a
    // development fixture or a searched-for seed.
    init_dungeons(game, (bound) => (bound === 100 ? 99 : 0));
    assert.equal(find_level('bigrm'), null);
    assert.deepEqual(game.bigroom_level, { dnum: 0, dlevel: 0 });
    assert.equal(
        game.bigroom_level,
        game.dungeon_topology.d_bigroom_level,
    );
});

test('the same seed and character configuration is exactly repeatable', () => {
    // This fresh seed exercises the actual ISAAC64 wrapper, including call
    // results as well as the requested bounds.
    const first = initialize(173205, 'Ran');
    const second = initialize(173205, 'Ran');
    assert.deepEqual(second.rng, first.rng);
    assert.deepEqual(second.snapshot, first.snapshot);
});

test('level_range implements absolute, end-relative, and chained couples', () => {
    const state = { dungeons: [{ num_dunlevs: 20 }] };
    const pd = {
        // Level 8 is a chosen chain anchor; the tested base of 2 should begin
        // two floors below it and retain all three configured choices.
        final_lev: [{ dlevel: { dnum: 0, dlevel: 8 } }],
    };
    assert.deepEqual(level_range(0, 2, 3, 0, pd, state), {
        base: 10,
        count: 3,
    });
    // A base of -5 means the fifth floor from the bottom, then a range of -1
    // extends through the dungeon's final floor.
    assert.deepEqual(level_range(0, -5, -1, -1, pd, state), {
        base: 16,
        count: 5,
    });
    // Starting at level 19 with four requested choices is clipped at level 20.
    assert.deepEqual(level_range(0, 19, 4, -1, pd, state), {
        base: 19,
        count: 2,
    });
});

test('digging and falling predicates preserve bottom and Castle rules', () => {
    const state = {
        // Ten levels make level 6 intermediate, level 9 the Invocation level
        // in a hellish dungeon, and level 10 the bottom.
        dungeons: [{ num_dunlevs: 10, flags: { hellish: false } }],
        level: { flags: { hardfloor: false } },
    };
    const intermediate = { dnum: 0, dlevel: 6 };
    assert.equal(Invocation_lev(intermediate, state), false);
    assert.equal(Can_dig_down(intermediate, state), true);
    assert.equal(Can_fall_thru(intermediate, state), true);

    state.level.flags.hardfloor = true;
    assert.equal(Can_dig_down(intermediate, state), false);
    assert.equal(Can_fall_thru(intermediate, state), false);

    state.level.flags.hardfloor = false;
    const bottom = { dnum: 0, dlevel: 10 };
    assert.equal(Can_dig_down(bottom, state), false);
    assert.equal(Can_fall_thru(bottom, state), false);

    state.dungeons[0].flags.hellish = true;
    const invocation = { dnum: 0, dlevel: 9 };
    assert.equal(Invocation_lev(invocation, state), true);
    assert.equal(Can_dig_down(invocation, state), false);
    assert.equal(Can_fall_thru(invocation, state), false);

    // The Castle remains fall-through even when its hard floor and bottom
    // status prevent digging, matching Can_fall_thru's source exception.
    state.level.flags.hardfloor = true;
    state.stronghold_level = bottom;
    assert.equal(Can_dig_down(bottom, state), false);
    assert.equal(Can_fall_thru(bottom, state), true);
});

// C ref: dungeon.c Can_rise_up() (1674-1688). A monster can rise through the
// ceiling when not in the endgame, Sokoban, or at the top of the Wizard's
// tower, and the dungeon level is above the first.
test('Can_rise_up blocks endgame, Sokoban, and Wizard tower top', () => {
    // Ordinary dungeon level 3 (dlevel > 1): rising is allowed.
    const state = {
        astral_level: { dnum: 5, dlevel: 1 },
        sokoban_dnum: 4,
        wiz1_level: { dnum: 2, dlevel: 10 },
        dungeons: [{ entry_lev: 1 }],
        stairs: null,
    };
    const ordinary = { dnum: 0, dlevel: 3 };
    // dlevel > 1, so Can_rise_up is true regardless of stairway
    assert.equal(Can_rise_up(5, 5, ordinary, state), true);

    // Endgame plane: blocked.
    const endgameLev = { dnum: 5, dlevel: 2 };
    assert.equal(Can_rise_up(5, 5, endgameLev, state), false);

    // Sokoban: blocked.
    const sokobanLev = { dnum: 4, dlevel: 1 };
    assert.equal(Can_rise_up(5, 5, sokobanLev, state), false);

    // dlevel === 1 with entry_lev !== 1: blocked even with a stair.
    const entry3State = {
        ...state,
        dungeons: [{ entry_lev: 3 }],
    };
    const topFloor = { dnum: 0, dlevel: 1 };
    assert.equal(Can_rise_up(5, 5, topFloor, entry3State), false);

    // dlevel === 1 with entry_lev === 1, ledger_no !== 1, and upward branch
    // stair: allowed. ledger_no = dlevel + ledger_start; for dnum 1 with
    // ledger_start 5, that is 6, which differs from the global entry (1).
    const branchState = {
        ...state,
        dungeons: [
            { entry_lev: 1, num_dunlevs: 5, ledger_start: 0 },
            { entry_lev: 1, num_dunlevs: 3, ledger_start: 5 },
        ],
        // stairway_find_special_dir(false) looks for a down-branch stair
        // whose tolev.dnum differs from u.uz.dnum, and returns it when
        // its up flag is truthy. This stub stair satisfies the lookup.
        stairs: { tolev: { dnum: 99 }, up: true, next: null },
    };
    const branchTop = { dnum: 1, dlevel: 1 };
    // ledger_no = 1 + 5 = 6, which is not 1, so the branch-entry arm allows.
    assert.equal(Can_rise_up(5, 5, branchTop, branchState), true);
});

// C ref: dungeon.c earth_sense() (1543-1565), reached from u_on_newpos()'s
// unconditional call at 1600. Every gate is ported; the notice it leads to is
// refused, so a state that would print raises and every other state returns
// having done nothing.
//
// The map is built by hand rather than generated: the gates read one square's
// typ and one buried-object list, and a generated level would settle neither
// the CORR half of the terrain test nor the u_at() test against a burial one
// square away.
function earthSenseState(typ, buriedAt) {
    const state = {
        // 10,10 is interior, so isok() plays no part in the result.
        u: { ux: 0, uy: 0, uprops: [], umonnum: 1, umonster: 1 },
        urace: { mnum: PM_DWARF },
        level: new GameMap(),
    };
    state.level.at(10, 10).typ = typ;
    state.level.buriedobjlist = buriedAt
        ? { otyp: 0, ox: buriedAt[0], oy: buriedAt[1], nobj: null }
        : null;
    return state;
}

test('u_on_newpos keeps its live redraw default and accepts a caller see_nearby_objects', async () => {
    const cSource = readFileSync(
        new URL('../nethack-c/upstream/src/dungeon.c', import.meta.url),
        'utf8',
    );
    const cStart = cSource.indexOf('\nu_on_newpos(coordxy x, coordxy y)');
    const cEnd = cSource.indexOf('\n/* place you on a random location', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart,
        'the complete upstream u_on_newpos definition is present');
    const cFunction = cSource.slice(cStart, cEnd);
    assert.match(cFunction,
        /if \(!Blind && !Hallucination && !u\.uswallow\)\s+see_nearby_objects\(\);/u);

    const dungeonSource = readFileSync(
        new URL('../js/dungeon.js', import.meta.url),
        'utf8',
    );
    const dothrowSource = readFileSync(
        new URL('../js/dothrow.js', import.meta.url),
        'utf8',
    );
    const cDothrowSource = readFileSync(
        new URL('../nethack-c/upstream/src/dothrow.c', import.meta.url),
        'utf8',
    );
    assert.match(dungeonSource,
        /seeNearbyObjects = see_nearby_objects/u);
    assert.match(dungeonSource,
        /seeNearbyObjectsOptions = undefined/u);
    assert.match(dungeonSource,
        /await printQueued\(seeNearbyObjects\(state, seeNearbyObjectsOptions\)\);/u);
    const displaySource = readFileSync(
        new URL('../js/display.js', import.meta.url),
        'utf8',
    );
    assert.match(displaySource,
        /export function see_nearby_objects\(state = game, \{ redraw = null \} = \{\}\)/u);
    assert.match(displaySource,
        /observe_object\(object, state\);\s*\/\/ operate on remembered glyph rather than current one\s*if \(glyph_is_generic_object\([\s\S]*?\)\) redrawCell\(ix, iy, state\);/u);
    assert.match(displaySource,
        /if \(state !== game && typeof redraw !== 'function'\)\s*\{\s*throw new TypeError/u);

    const cHurtleStart = cDothrowSource.indexOf(
        'hurtle_step(genericptr_t arg, coordxy x, coordxy y)',
    );
    const cHurtleEnd = cDothrowSource.indexOf(
        '\n/* used by mhurtle_step()', cHurtleStart,
    );
    assert.ok(cHurtleStart >= 0 && cHurtleEnd > cHurtleStart,
        'the complete upstream hurtle_step definition is present');
    const cHurtle = cDothrowSource.slice(cHurtleStart, cHurtleEnd);
    assert.match(cHurtle,
        /u_on_newpos\(x, y\);[\s\S]*?newsym\(ox, oy\);[\s\S]*?vision_recalc\(1\);[\s\S]*?flush_screen\(1\);[\s\S]*?switch_terrain\(\);[\s\S]*?check_special_room\(FALSE\);[\s\S]*?\(void\) drown\(\);\s*return FALSE;/u);

    const jsHurtleStart = dothrowSource.indexOf(
        'export async function hurtle_step(arg, x, y)',
    );
    const jsHurtleEnd = dothrowSource.indexOf(
        '\n// C ref: dothrow.c should_mulch_missile()', jsHurtleStart,
    );
    assert.ok(jsHurtleStart >= 0 && jsHurtleEnd > jsHurtleStart);
    const jsHurtle = dothrowSource.slice(jsHurtleStart, jsHurtleEnd);
    const jsOrder = [
        'u_on_newpos(x, y, state',
        'await printQueued(redraw(oldX, oldY));',
        'await vision_recalc_async(1, { state, redraw });',
        'await flush(1);',
        'await switch_terrain(state,',
        'await check_special_room(false, state,',
        'if (is_pool(x, y, state)',
        'const trap = t_at(x, y, state);',
    ].map((source) => jsHurtle.indexOf(source));
    assert.ok(jsOrder.every((position) => position >= 0));
    assert.deepEqual(jsOrder, [...jsOrder].sort((a, b) => a - b));
    assert.match(jsHurtle, /await drown\(state\);[\s\S]*?return false;/u);

    const live = resetGame();
    live.u = {
        ux: 4,
        uy: 4,
        uz: { dnum: 0, dlevel: 1 },
        uz0: { dnum: 0, dlevel: 1 },
        uprops: [],
        umonnum: 1,
        umonster: 1,
    };
    live.urace = { mnum: PM_GNOME };
    live.level = new GameMap();
    assert.equal(await u_on_newpos(5, 4, live), undefined);
    assert.deepEqual([live.u.ux, live.u.uy], [5, 4]);

    const injected = earthSenseState(STONE, null);
    injected.u.uz = { dnum: 0, dlevel: 1 };
    injected.u.uz0 = { dnum: 0, dlevel: 1 };
    let redrawCalls = 0;
    assert.equal(await u_on_newpos(5, 4, injected, {
        seeNearbyObjects: (target) => {
            assert.equal(target, injected);
            redrawCalls++;
        },
    }), undefined);
    assert.equal(redrawCalls, 1);
    assert.deepEqual([injected.u.ux, injected.u.uy], [5, 4]);
});

// The lines u_on_newpos()'s earth_sense() reports, collected through the
// option a caller uses to print them at its own point.
async function sensedAt(state) {
    const lines = [];
    await u_on_newpos(10, 10, state, {
        earthSenseMessage: (line) => lines.push(line),
    });
    return lines;
}

const SENSED = ['You sense something below your feet.'];

test('earth_sense speaks only for the state its notice describes', async () => {
    // ROOM and CORR are the two types the terrain gate admits, and each has to
    // reach the buried list on its own.
    for (const typ of [ROOM, CORR])
        assert.deepEqual(await sensedAt(earthSenseState(typ, [10, 10])), SENSED);

    // GRAVE is where this port's other burials land, and STONE is where most
    // of them do; both are rejected before the list is read.
    for (const typ of [GRAVE, STONE])
        assert.deepEqual(await sensedAt(earthSenseState(typ, [10, 10])), []);

    // u_at() compares both coordinates, so a burial one square away in either
    // direction is not felt.
    for (const buriedAt of [[11, 10], [10, 11], null])
        assert.deepEqual(await sensedAt(earthSenseState(ROOM, buriedAt)), []);

    // A second entry further down the list is still found: C walks nobj to the
    // end rather than testing the head.
    const listed = earthSenseState(ROOM, [11, 10]);
    listed.level.buriedobjlist.nobj = { otyp: 0, ox: 10, oy: 10, nobj: null };
    assert.deepEqual(await sensedAt(listed), SENSED);

    // Race_if(PM_DWARF) is the first gate and the only one no development
    // session can fail: PM_GNOME is the nearest neighbour in mons[].
    const gnome = earthSenseState(ROOM, [10, 10]);
    gnome.urace.mnum = PM_GNOME;
    assert.deepEqual(await sensedAt(gnome), []);

    // The four states C returns on before reading the map, each on its own.
    const riding = earthSenseState(ROOM, [10, 10]);
    riding.u.usteed = { mx: 0, my: 0 };
    assert.deepEqual(await sensedAt(riding), []);

    for (const property of [FLYING, LEVITATION]) {
        const intrinsic = earthSenseState(ROOM, [10, 10]);
        intrinsic.u.uprops[property] = { intrinsic: 1 };
        assert.deepEqual(await sensedAt(intrinsic), []);

        const extrinsic = earthSenseState(ROOM, [10, 10]);
        extrinsic.u.uprops[property] = { extrinsic: 1 };
        assert.deepEqual(await sensedAt(extrinsic), []);

        // youprop.h:240 and :253-255 both subtract the blocked field, so a
        // blocked property does not suppress the notice.
        const blocked = earthSenseState(ROOM, [10, 10]);
        blocked.u.uprops[property] = { intrinsic: 1, blocked: 1 };
        assert.deepEqual(await sensedAt(blocked), SENSED);
    }

    const polymorphed = earthSenseState(ROOM, [10, 10]);
    polymorphed.u.umonnum = polymorphed.u.umonster + 1;
    assert.deepEqual(await sensedAt(polymorphed), []);
});

// 10,10 is interior, so isok() plays no part in any ceiling() result. `rtype`
// puts the square in a room of that kind, which is what hack.c in_rooms()
// answers with: ROOMOFFSET is the first room number a map square can carry.
function ceilingState(typ, {
    flags = null,
    rtype = null,
    uz = { dnum: 0, dlevel: 1 },
    water_level,
    fire_level,
    earth_level,
    quest_dnum,
    uinwater = false,
} = {}) {
    const state = {
        u: { ux: 5, uy: 5, uz, uinwater },
        level: new GameMap(),
        water_level,
        fire_level,
        earth_level,
        quest_dnum,
    };
    const location = state.level.at(10, 10);
    location.typ = typ;
    if (flags !== null) location.flags = flags;
    if (rtype !== null) {
        location.roomno = ROOMOFFSET;
        state.level.rooms = [{ rtype }];
    }
    return state;
}

// dungeon.c ceiling() (1713-1746), every arm in its C branch order. The game
// reaches only the "ceiling" arm today -- scripts/throw-gold.test.mjs pins
// that one through dothrow.c throw_gold() -- so the rest are read off the C
// source here.
test('ceiling names every overhead in the C branch order', () => {
    const QUEST = { dnum: 7, dlevel: 3 };
    for (const [label, typ, options, noun] of [
        // The three room arms win over every terrain and level test below.
        ['vault', ROOM, { rtype: VAULT }, "vault's ceiling"],
        ['temple', ROOM, { rtype: TEMPLE }, "temple's ceiling"],
        ['shop', ROOM, { rtype: SHOPBASE }, "shop's ceiling"],
        // in_rooms() accepts any rtype above SHOPBASE as a shop.
        ['bookshop', ROOM, { rtype: SHOPBASE + 3 }, "shop's ceiling"],
        // A vault on the water level is still a vault.
        ['vault on the water level', ROOM, {
            rtype: VAULT,
            uz: { dnum: 1, dlevel: 2 },
            water_level: { dnum: 1, dlevel: 2 },
        }, "vault's ceiling"],
        ['water level', ROOM, {
            uz: { dnum: 1, dlevel: 2 },
            water_level: { dnum: 1, dlevel: 2 },
        }, 'water above'],
        // IS_AIR(typ) is AIR or CLOUD, and it is read off lev->typ rather
        // than through SURFACE_AT().
        ['air', AIR, {}, 'sky'],
        ['cloud', CLOUD, {}, 'sky'],
        ['fire level', ROOM, {
            uz: { dnum: 2, dlevel: 4 }, fire_level: { dnum: 2, dlevel: 4 },
        }, 'flames above'],
        // In_quest() compares the dungeon number alone.
        ['quest', ROOM, { uz: QUEST, quest_dnum: QUEST.dnum },
            'expanse above'],
        ['underwater', ROOM, { uinwater: true }, "water's surface"],
        ['room', ROOM, {}, 'ceiling'],
        ['wall', VWALL, {}, 'ceiling'],
        ['door', DOOR, {}, 'ceiling'],
        ['secret door', SDOOR, {}, 'ceiling'],
        // IS_ROOM(typ) is `typ >= ROOM`, so a corridor falls past it and
        // reaches the last arm, as solid rock does.
        ['corridor', CORR, {}, 'rock cavern'],
        // A raised drawbridge decides whether ceiling() reads lev->typ
        // directly or through SURFACE_AT(). DRAWBRIDGE_UP is 19 (rm.h:75), so
        // it is neither IS_DOOR(), which rm.h:121 defines as `typ == DOOR`,
        // nor IS_WALL(), which rm.h:117 caps at DBWALL, and it falls to the
        // last arm. Only DB_ICE discriminates the two routes: db_under_typ()
        // answers MOAT (17), LAVAPOOL (20) and STONE (0) for the other three
        // under-types, and all three fall past IS_ROOM at ROOM (25), so a row
        // without the ice mask would pass under either reading. ICE is 33 and
        // IS_ROOM admits it, so this row answers "rock cavern" today and would
        // answer "ceiling" if ceiling() were switched to surface_typ().
        ['raised drawbridge over ice', DRAWBRIDGE_UP, { flags: DB_ICE },
            'rock cavern'],
        ['solid rock', STONE, {}, 'rock cavern'],
        // The earth plane's rooms are carved out of rock, so they lose the
        // IS_ROOM() arm; a wall there keeps it.
        ['room on the earth level', ROOM, {
            uz: { dnum: 5, dlevel: 1 }, earth_level: { dnum: 5, dlevel: 1 },
        }, 'rock cavern'],
        ['wall on the earth level', VWALL, {
            uz: { dnum: 5, dlevel: 1 }, earth_level: { dnum: 5, dlevel: 1 },
        }, 'ceiling'],
    ]) {
        assert.equal(ceiling(10, 10, ceilingState(typ, options)), noun, label);
    }
});

// 10,10 is interior, so isok() plays no part in any surface() result, and the
// hero stands elsewhere unless a case moves her onto the square.
function surfaceState(typ, {
    flags = 0,
    uz = { dnum: 0, dlevel: 1 },
    water_level,
    earth_level,
    uinwater = false,
    uswallow = false,
    stairs = null,
} = {}) {
    const state = {
        u: { ux: 5, uy: 5, uz, uinwater, uswallow },
        level: new GameMap(),
        stairs,
        water_level,
        earth_level,
    };
    const location = state.level.at(10, 10);
    location.typ = typ;
    location.flags = flags;
    return state;
}

// dungeon.c surface() (1749-1788). The five arms the movement seam can reach
// are pinned end to end in scripts/cmd.test.mjs; these are the rest, each read
// off the C branch it names. A liquid noun goes through do_name.c hliquid(),
// which returns its argument unchanged for a hero who is not hallucinating.
test('surface names every terrain in the C branch order', () => {
    for (const [label, typ, options, noun] of [
        // IS_AIR(levtyp) is AIR or CLOUD; the water level renames both.
        ['air', AIR, {}, 'air'],
        ['cloud', CLOUD, {}, 'cloud'],
        ['air bubble', AIR, {
            uz: { dnum: 1, dlevel: 2 }, water_level: { dnum: 1, dlevel: 2 },
        }, 'air bubble'],
        ['cloud on the water level', CLOUD, {
            uz: { dnum: 1, dlevel: 2 }, water_level: { dnum: 1, dlevel: 2 },
        }, 'air bubble'],
        ['pool', POOL, {}, 'water'],
        ['moat', MOAT, {}, 'water'],
        // Underwater answers "bottom", but not on the water level itself.
        ['underwater pool', POOL, { uinwater: true }, 'bottom'],
        ['underwater on the water level', POOL, {
            uinwater: true,
            uz: { dnum: 1, dlevel: 2 },
            water_level: { dnum: 1, dlevel: 2 },
        }, 'water'],
        ['ice', ICE, {}, 'ice'],
        ['lava', LAVAPOOL, {}, 'lava'],
        ['lava wall', LAVAWALL, {}, 'lava'],
        // DRAWBRIDGE_DOWN is read off lev->typ, not the SURFACE_AT() value.
        ['lowered drawbridge', DRAWBRIDGE_DOWN, {}, 'bridge'],
        ['altar', ALTAR, {}, 'altar'],
        ['wall', VWALL, {}, 'wall'],
        ['secret door', SDOOR, {}, 'wall'],
        ['closed door', DOOR, {}, 'doorway'],
        // IS_ROOM(typ) is `typ >= ROOM`, so STONE falls past it.
        ['solid rock', STONE, {}, 'ground'],
        // The earth plane has no floor to name.
        ['room on the earth level', ROOM, {
            uz: { dnum: 5, dlevel: 1 }, earth_level: { dnum: 5, dlevel: 1 },
        }, 'ground'],
        // SURFACE_AT() resolves a raised drawbridge to what it spans, which
        // reaches the pool and ice arms rather than the DRAWBRIDGE_DOWN one.
        ['raised drawbridge over water', DRAWBRIDGE_UP, { flags: DB_MOAT },
            'water'],
        ['raised drawbridge over ice', DRAWBRIDGE_UP, { flags: DB_ICE },
            'ice'],
    ]) {
        assert.equal(surface(10, 10, surfaceState(typ, options)), noun, label);
    }

    // On_stairs() reads the stairway list rather than the terrain, so a
    // STAIRS square without a stairway is still an ordinary floor, and an
    // ordinary room square carrying one answers "stairs".
    assert.equal(surface(10, 10, surfaceState(STAIRS)), 'floor');
    assert.equal(
        surface(10, 10, surfaceState(ROOM, {
            stairs: { sx: 10, sy: 10, next: null },
        })),
        'stairs',
    );

    // The engulfed arm applies only on the hero's own square, so an engulfed
    // hero standing elsewhere still reads the terrain.
    const engulfed = surfaceState(ROOM, { uswallow: true });
    assert.equal(surface(10, 10, engulfed), 'floor');
    engulfed.u.ux = 10;
    engulfed.u.uy = 10;
    engulfed.u.ustuck = { data: {
            mflags1: 0,
        mattk: Array.from({ length: NATTK }, () => ({ adtyp: 0, aatyp: 0 })),
    } };
    assert.equal(surface(10, 10, engulfed), 'floor');
});

test('surface names an animal engulfer with the C digests and enfolds rules', () => {
    function animalWithAttack(adtyp, aatyp = AT_ENGL) {
        return {
            mflags1: M1_ANIMAL,
            mattk: [
                { adtyp, aatyp },
                ...Array.from({ length: NATTK - 1 }, () => ({ adtyp: 0, aatyp: 0 })),
            ],
        };
    }
    const engulfedBy = (data) => {
        const state = surfaceState(ROOM, { uswallow: true });
        state.u.ux = 10;
        state.u.uy = 10;
        state.u.ustuck = { data };
        return state;
    };

    assert.equal(
        surface(10, 10, engulfedBy(animalWithAttack(AD_DGST))), 'maw',
    );
    assert.equal(
        surface(10, 10, engulfedBy(animalWithAttack(AD_WRAP))), 'husk',
    );
    assert.equal(
        surface(10, 10, engulfedBy(animalWithAttack(0))), 'nonesuch',
    );
    assert.equal(
        surface(10, 10, engulfedBy(animalWithAttack(AD_DGST, 1))),
        'nonesuch',
    );
});

test('ledger_no() reads a dnum of -1 from the improvised jingle', () => {
    // dungeon.c ledger_no() with a wished magic portal's dst {-1, -1}: the
    // recorder's build reads svd.dungeons[-1].ledger_start from
    // svc.context.jingle[0..3], and the xint16 cast keeps the low 16 bits.
    const state = { dungeons: [{ ledger_start: 0, num_dunlevs: 29 }] };
    const nowhere = { dnum: -1, dlevel: -1 };
    // No tune improvised yet: jingle is all NUL bytes, so 0 + -1.
    state.context = {};
    assert.equal(ledger_no(nowhere, state), -1);
    // One note, "C" (0x43): jingle[1] is the NUL, so 0x43 - 1 = 66.
    state.context.jingle = [0x43, 0, 0, 0, 0, 0];
    assert.equal(ledger_no(nowhere, state), 66);
    // Two notes, "CG": 0x4743 - 1 = 18242, which fits in an xint16.
    state.context.jingle = [0x43, 0x47, 0, 0, 0, 0];
    assert.equal(ledger_no(nowhere, state), 18242);
    // A real dungeon number still reads the array: 3 + 0.
    assert.equal(ledger_no({ dnum: 0, dlevel: 3 }, state), 3);
});
