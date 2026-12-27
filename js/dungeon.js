// Dungeon topology initialization.
// C ref: src/dungeon.c init_dungeons() and its loader/placement helpers.
// Data ref: dat/dungeon.lua, translated in dungeon_data.js.

import { memoryLayout } from './wizcmds_data.js';
import { game } from './gstate.js';
import { schar } from './global.js';
// end.c panic(); the local panic() below stands in for it in the synchronous
// dungeon-description loader.
import { done, panic as end_panic } from './end.js';
import { finish_steps, ImpossibleCall, sync_impossible } from './source_steps.js';
import { isok } from './cmd_isok.js';
import { rn2, rnd } from './rng.js';
import { DUNGEON_DATA } from './dungeon_data.js';
import {
    dungeon_display_name, extension_branch_definition, extension_dungeon_data, sokoban_level_solved,
    special_level_label,
} from './extensions.js';
import {
    BRANCH_LIMIT,
    D_ALIGN_CHAOTIC,
    D_ALIGN_LAWFUL,
    D_ALIGN_MASK,
    D_ALIGN_NEUTRAL,
    HELLISH,
    LEV_LIMIT,
    MAXDUNGEON,
    MAXLEVEL,
    MAXLINFO,
    MAZELIKE,
    ROGUELIKE,
    TBR_NO_DOWN,
    TBR_NO_UP,
    TBR_PORTAL,
    TBR_STAIR,
    TOWN,
    UNCONNECTED,
    ALTAR,
    AM_MASK,
    Amask2align,
    Align2amask,
    CLOUD,
    COLNO,
    DBWALL,
    DB_ICE,
    DB_LAVA,
    DB_MOAT,
    DB_UNDER,
    DRAWBRIDGE_DOWN,
    DRAWBRIDGE_UP,
    ECMD_OK,
    ASCENDED,
    ESCAPED,
    CORR,
    DELPHI,
    DOOR,
    ICE,
    IS_AIR,
    IS_ALTAR,
    IS_DOOR,
    IS_FOUNTAIN,
    IS_GRAVE,
    IS_ROOM,
    IS_WALL,
    LAVAPOOL,
    LR_DOWNTELE,
    LR_UPTELE,
    MAGIC_PORTAL,
    M_AP_FURNITURE,
    M_AP_TYPMASK,
    MAXNROFROOMS,
    MAX_TYPE,
    MSA_NONE,
    MOAT,
    PICK_ONE,
    PICK_NONE,
    FOUNTAIN,
    GRAVE,
    ROWNO,
    ROOM,
    ROOMOFFSET,
    SDOOR,
    SHOPBASE,
    SINK,
    STONE,
    SVALL,
    TEMPLE,
    THRONE,
    TREE,
    Upolyd,
    VAULT,
    VIBRATING_SQUARE,
    VISITED,
    plur,
    BUFSZ,
} from './const.js';
import {
    AD_DGST, AD_WRAP, AT_ENGL, PM_DWARF,
} from './monsters.js';
import { SHTYPES } from './shtypes_data.js';
// js/display.js imports update_lastseentyp() from this file. Both sides use
// the other's exports only inside function bodies, so the cycle resolves.
import {
    canseemon, describe_level, map_location, see_nearby_objects,
} from './display.js';
import { hliquid } from './do_name.js';
import { makeplural } from './fruit.js';
import { switch_terrain } from './hack.js';
import {
    textBytes, mungspaces, strstri, strsubst, trimspaces,
    truncateByteString, lcase, highc,
} from './hacklib.js';
import { place_lregion } from './mkmaze.js';
import { cmap_to_type } from './mkroom.js';
import { within_bounded_area } from './rect.js';
import { an } from './objnam.js';
import { formatkiller } from './topten.js';
import { ldrname } from './questpgr.js';
import { align_gname, altarmask_at } from './pray.js';
// js/rooms.js reaches this file through js/hack.js, which this file already
// imports. Both sides use the other's exports only inside function bodies, so
// the cycle resolves.
import { in_rooms } from './rooms.js';
// js/stairs.js imports depth() and on_level() from this file. Both sides use
// the other's exports only inside function bodies, so the cycle resolves.
import { On_stairs, stairway_at, stairway_find_special_dir } from './stairs.js';

import { dmgtype_fromattack, is_animal } from './mondata.js';
// js/trap.js imports on_level() from this file. Both sides use the other's
// exports only inside function bodies, so the cycle resolves.

import {
    is_drawbridge_wall, is_pool, is_ice, is_lava,
} from './dbridge.js';
// js/shk.js and js/priest.js import from this file. All three use the
// others' exports only inside function bodies, so the cycles resolve.
import { inhishop, shop_keeper } from './shk.js';
import { findpriest, inhistemple } from './priest.js';
import {
    printQueued,
    ttyPline,
} from './tty_message.js';
import { impossible, impossible_printer } from './pline.js';
// js/windows.js does not import from this file, so there is no cycle.
import { add_menu_heading, getlin, select_menu } from './windows.js';
import { displayTtyMenuTextWindow } from './tty_menu.js';
import { tty_clear_map_window, tty_cliparound } from './wintty.js';
import {
    Blind, EAggravate_monster, Flying, Hallucination, Levitation,
} from './youprop.js';
import { rest_push_each } from './restore.js';
import { dungeon_at } from './dungeon_table.js';
import { nhlL_newstate } from './nhlua.js';
import { goto_level } from './do.js';

export const BR_STAIR = 0;
export const BR_NO_END1 = 1;
export const BR_NO_END2 = 2;
export const BR_PORTAL = 3;





const FLAG_VALUES = {
    town: TOWN,
    hellish: HELLISH,
    mazelike: MAZELIKE,
    roguelike: ROGUELIKE,
    unconnected: UNCONNECTED,
};

const ALIGN_VALUES = {
    unaligned: 0,
    noalign: 0,
    lawful: D_ALIGN_LAWFUL,
    neutral: D_ALIGN_NEUTRAL,
    chaotic: D_ALIGN_CHAOTIC,
};

const BRANCH_TYPE_VALUES = {
    stair: TBR_STAIR,
    portal: TBR_PORTAL,
    no_down: TBR_NO_DOWN,
    no_up: TBR_NO_UP,
};

const LEVEL_MAP = [
    ['air', 'air_level'],
    ['asmodeus', 'asmodeus_level'],
    ['astral', 'astral_level'],
    ['baalz', 'baalzebub_level'],
    ['bigrm', 'bigroom_level'],
    ['castle', 'stronghold_level'],
    ['earth', 'earth_level'],
    ['fakewiz1', 'portal_level'],
    ['fire', 'fire_level'],
    ['juiblex', 'juiblex_level'],
    ['knox', 'knox_level'],
    ['medusa', 'medusa_level'],
    ['oracle', 'oracle_level'],
    ['orcus', 'orcus_level'],
    ['rogue', 'rogue_level'],
    ['sanctum', 'sanctum_level'],
    ['valley', 'valley_level'],
    ['water', 'water_level'],
    ['wizard1', 'wiz1_level'],
    ['wizard2', 'wiz2_level'],
    ['wizard3', 'wiz3_level'],
    ['minend', 'mineend_level'],
    ['soko1', 'sokoend_level'],
    ['x-strt', 'qstart_level'],
    ['x-loca', 'qlocate_level'],
    ['x-goal', 'nemesis_level'],
];

function panic(message) {
    throw new Error(message);
}

function get_dgn_flags(rawFlags) {
    if (rawFlags === undefined)
        return 0;
    const flags = Array.isArray(rawFlags) ? rawFlags : [rawFlags];
    let result = 0;
    for (const flag of flags) {
        if (!(flag in FLAG_VALUES))
            panic(`unknown dungeon flag: ${flag}`);
        result |= FLAG_VALUES[flag];
    }
    return result;
}

function get_dgn_align(rawAlignment = 'unaligned') {
    if (!(rawAlignment in ALIGN_VALUES))
        panic(`unknown dungeon alignment: ${rawAlignment}`);
    return ALIGN_VALUES[rawAlignment];
}

// `pd` is init_dungeons()'s per-call working state, mirroring C's
// `struct proto_dungeon` across these source-shaped loader helpers.
function find_temp_level(pd, name, end) {
    for (let index = 0; index < end; ++index) {
        if (pd.tmplevel[index]?.name === name)
            return index;
    }
    return -1;
}

function init_dungeon_levels(rawLevels, pd, dngidx) {
    const levels = rawLevels ?? [];
    pd.tmpdungeon[dngidx] ??= {};
    pd.tmpdungeon[dngidx].levels = levels.length;

    for (let f = 0; f < levels.length; ++f) {
        const raw = levels[f];
        const index = pd.n_levs + f;
        const tmpl = {
            name: raw.name,
            chainlvl: raw.chainlevel ?? null,
            lev: { base: raw.base, rand: raw.range ?? 0 },
            chance: raw.chance ?? 100,
            rndlevs: raw.nlevels ?? 0,
            flags: get_dgn_flags(raw.flags) | get_dgn_align(raw.alignment),
            boneschar: raw.bonetag?.[0] ?? '',
            chain: -1,
        };

        if (tmpl.chainlvl !== null) {
            tmpl.chain = find_temp_level(pd, tmpl.chainlvl, index);
            if (tmpl.chain === -1) {
                panic(`Could not chain level ${tmpl.name} to ${tmpl.chainlvl}`);
            }
        }
        pd.tmplevel[index] = tmpl;
    }

    pd.n_levs += levels.length;
    if (pd.n_levs > LEV_LIMIT)
        panic('init_dungeon: too many special levels');
}

function init_dungeon_branches(rawBranches, pd, dngidx) {
    const branches = rawBranches ?? [];
    pd.tmpdungeon[dngidx] ??= {};
    pd.tmpdungeon[dngidx].branches = branches.length;

    for (let f = 0; f < branches.length; ++f) {
        const raw = branches[f];
        const branchType = raw.branchtype ?? 'stair';
        if (!(branchType in BRANCH_TYPE_VALUES))
            panic(`unknown branch type: ${branchType}`);

        const tmpb = {
            name: raw.name,
            lev: { base: raw.base, rand: raw.range ?? 0 },
            chain: -1,
            type: BRANCH_TYPE_VALUES[branchType],
            up: (raw.direction ?? 'down') === 'up',
        };
        if (raw.direction !== undefined
            && raw.direction !== 'up'
            && raw.direction !== 'down') {
            panic(`unknown branch direction: ${raw.direction}`);
        }

        if (raw.chainlevel !== undefined) {
            // dungeon.c uses pd->n_levs + f - 1 as this loop's exclusive
            // upper bound. Preserve that unusual boundary.
            tmpb.chain = find_temp_level(
                pd,
                raw.chainlevel,
                pd.n_levs + f - 1,
            );
            if (tmpb.chain === -1) {
                panic(`Could not chain branch ${tmpb.name} to level ${raw.chainlevel}`);
            }
        }
        pd.tmpbranch[pd.n_brs + f] = tmpb;
    }

    pd.n_brs += branches.length;
    if (pd.n_brs > BRANCH_LIMIT)
        panic('init_dungeon: too many branches');
}

// C ref: dungeon.c find_branch() (310-337). Two functions share one name: with
// a proto-dungeon it answers an index into that structure's branch table, and
// without one it answers the packed ledger pair of the branch whose far
// dungeon is called `name`. lev_by_name() is the caller of the second form,
// which is why C describes it as "support for level tport by name".
function find_branch(name, pd, state = game) {
    let index;
    if (pd) {
        for (index = 0; index < pd.n_brs; ++index) {
            if (pd.tmpbranch[index].name === name)
                return index;
        }
        panic(`find_branch: can't find ${name}`);
    }
    /* support for level tport by name */
    const folded = lcase(name);
    const branch = (state.branches ?? []).find((candidate) => {
        const dnam = dungeon_at(candidate.end2.dnum, state).dname;
        const foldedName = lcase(dnam);
        return foldedName === folded
            || (foldedName.startsWith('the ')
                && foldedName.slice(4) === folded);
    }) ?? null;
    // C packs the two ledger numbers into one int so that the caller can
    // recover both ends of the branch; -1 means no branch carries that name.
    return branch
        ? ((ledger_no(branch.end1, state) << 8) | ledger_no(branch.end2, state))
        : -1;
}

function parent_dnum(name, pd) {
    let branchIndex = find_branch(name, pd);
    for (let pdnum = 0; pd.tmpdungeon[pdnum].name !== name; ++pdnum) {
        branchIndex -= pd.tmpdungeon[pdnum].branches;
        if (branchIndex < 0)
            return pdnum;
    }
    panic("parent_dnum: couldn't resolve branch.");
}

// C ref: dungeon.c level_range. The returned pair replaces adjusted_base's
// output pointer with an object field.
export function level_range(dgn, baseValue, randc, chain, pd, state = game) {
    const lmax = dungeon_at(dgn, state).num_dunlevs;
    let base = baseValue;

    if (chain >= 0) {
        const chainedLevel = pd.final_lev[chain];
        if (!chainedLevel)
            panic('level_range: empty chain level!');
        base += chainedLevel.dlevel.dlevel;
    } else if (base < 0) {
        base = lmax + base + 1;
    }

    if (base < 1 || base > lmax)
        panic('level_range: base value out of range');

    let count = 1;
    if (randc === -1)
        count = lmax - base + 1;
    else if (randc)
        count = base + randc - 1 > lmax ? lmax - base + 1 : randc;
    return { base, count };
}

function parent_dlevel(name, pd, state, random) {
    const dnum = parent_dnum(name, pd);
    const branchIndex = find_branch(name, pd, state);
    const tmpBranch = pd.tmpbranch[branchIndex];
    const { base, count } = level_range(
        dnum,
        tmpBranch.lev.base,
        tmpBranch.lev.rand,
        tmpBranch.chain,
        pd,
        state,
    );

    // The source checks the position after the initial random index first,
    // wrapping around until it reaches that initial position last.
    let index = random(count);
    const initialIndex = index;
    let occupied;
    do {
        if (++index >= count)
            index = 0;
        occupied = state.branches.some((branch) => (
            (branch.end1.dnum === dnum
             && branch.end1.dlevel === base + index)
            || (branch.end2.dnum === dnum
                && branch.end2.dlevel === base + index)
        ));
    } while (occupied && index !== initialIndex);
    return base + index;
}

function correct_branch_type(tmpBranch) {
    switch (tmpBranch.type) {
    case TBR_STAIR:
        return BR_STAIR;
    case TBR_NO_UP:
        return tmpBranch.up ? BR_NO_END1 : BR_NO_END2;
    case TBR_NO_DOWN:
        return tmpBranch.up ? BR_NO_END2 : BR_NO_END1;
    case TBR_PORTAL:
        return BR_PORTAL;
    default:
        panic('correct_branch_type: unknown branch type');
    }
}

function branch_value(branch) {
    return (((branch.end1.dnum * (MAXLEVEL + 1)) + branch.end1.dlevel)
            * (MAXDUNGEON + 1) * (MAXLEVEL + 1))
        + (branch.end2.dnum * (MAXLEVEL + 1))
        + branch.end2.dlevel;
}

function sync_branch_links(state) {
    for (let index = 0; index < state.branches.length; ++index)
        state.branches[index].next = state.branches[index + 1] ?? null;
    state.svb ??= {};
    state.svb.branches = state.branches[0] ?? null;
}

export function insert_branch(newBranch, extractFirst, state = game) {
    if (extractFirst) {
        const oldIndex = state.branches.indexOf(newBranch);
        if (oldIndex === -1)
            panic('insert_branch: not found');
        state.branches.splice(oldIndex, 1);
    }

    const newValue = branch_value(newBranch);
    let previousValue = -1;
    let insertAt = state.branches.length;
    for (let index = 0; index < state.branches.length; ++index) {
        const currentValue = branch_value(state.branches[index]);
        if (previousValue < newValue && newValue <= currentValue) {
            insertAt = index;
            break;
        }
        previousValue = currentValue;
    }
    state.branches.splice(insertAt, 0, newBranch);
    sync_branch_links(state);
}

function add_branch(dgn, childEntryLevel, pd, state, random) {
    const branchIndex = find_branch(dungeon_at(dgn, state).dname, pd, state);
    const tmpBranch = pd.tmpbranch[branchIndex];
    const branch = {
        next: null,
        id: pd.branch_id++,
        type: correct_branch_type(tmpBranch),
        end1: {
            dnum: parent_dnum(dungeon_at(dgn, state).dname, pd),
            dlevel: parent_dlevel(
                dungeon_at(dgn, state).dname,
                pd,
                state,
                random,
            ),
        },
        end2: { dnum: dgn, dlevel: childEntryLevel },
        end1_up: tmpBranch.up,
    };
    insert_branch(branch, false, state);
    return branch;
}

function init_level(dgn, protoIndex, pd, wizard, random) {
    const template = pd.tmplevel[protoIndex];
    pd.final_lev[protoIndex] = null;
    if (!wizard && template.chance <= random(100))
        return;

    const level = {
        next: null,
        proto: template.name,
        boneid: template.boneschar,
        dlevel: { dnum: dgn, dlevel: 0 },
        flags: {
            town: Boolean(template.flags & TOWN),
            hellish: Boolean(template.flags & HELLISH),
            maze_like: Boolean(template.flags & MAZELIKE),
            rogue_like: Boolean(template.flags & ROGUELIKE),
            align: (template.flags & D_ALIGN_MASK) >> 4,
            unconnected: false,
        },
        rndlevs: template.rndlevs,
    };
    if (!level.flags.align) {
        level.flags.align = (
            pd.tmpdungeon[dgn].flags & D_ALIGN_MASK
        ) >> 4;
    }
    pd.final_lev[protoIndex] = level;
}

export function possible_places(index, pd, state = game) {
    const map = Array(MAXLEVEL + 1).fill(false);
    const level = pd.final_lev[index];
    const template = pd.tmplevel[index];
    const range = level_range(
        level.dlevel.dnum,
        template.lev.base,
        template.lev.rand,
        template.chain,
        pd,
        state,
    );
    let count = range.count;
    for (let place = range.base; place < range.base + range.count; ++place)
        map[place] = true;

    for (let prior = pd.start; prior < index; ++prior) {
        const priorLevel = pd.final_lev[prior];
        if (priorLevel && map[priorLevel.dlevel.dlevel]) {
            map[priorLevel.dlevel.dlevel] = false;
            --count;
        }
    }
    return { map, count };
}

function pick_level(map, nth) {
    for (let level = 1; level <= MAXLEVEL; ++level) {
        if (map[level] && nth-- === 0)
            return level;
    }
    panic('pick_level:  ran out of valid levels');
}

export function place_level(protoIndex, pd, state = game, random = rn2) {
    if (protoIndex === pd.n_levs)
        return true;

    const level = pd.final_lev[protoIndex];
    if (!level)
        return place_level(protoIndex + 1, pd, state, random);

    const possible = possible_places(protoIndex, pd, state);
    for (let count = possible.count; count; --count) {
        level.dlevel.dlevel = pick_level(possible.map, random(count));
        if (place_level(protoIndex + 1, pd, state, random))
            return true;
        possible.map[level.dlevel.dlevel] = false;
    }
    return false;
}

function add_level(newLevel, state) {
    let insertAt = state.specialLevels.length;
    for (let index = 0; index < state.specialLevels.length; ++index) {
        const current = state.specialLevels[index];
        if (current.dlevel.dnum === newLevel.dlevel.dnum
            && current.dlevel.dlevel > newLevel.dlevel.dlevel) {
            insertAt = index;
            break;
        }
    }
    state.specialLevels.splice(insertAt, 0, newLevel);
    for (let index = 0; index < state.specialLevels.length; ++index) {
        state.specialLevels[index].next = state.specialLevels[index + 1] ?? null;
    }
    state.sp_levchn = state.specialLevels[0] ?? null;
}

// C ref: dungeon.c depth(). The absolute depth of a level, counting from the
// start of the branch it belongs to. C reads svd.dungeons[] unguarded, so a
// caller reaching here before init_dungeons() has filled that array is a bug
// in the caller, and this throws rather than inventing a depth for it.
// depth() returns schar.
export function depth(level, state = game) {
    const result = dungeon_at(level.dnum, state).depth_start + level.dlevel - 1;
    return schar(result);
}

// C ref: dungeon.c endgamelevelname(). Translate the observable depth used by
// status and disclosure windows into the stable name NetHack gives each plane.
// The caller supplies the external depth, so this remains pure and keeps the
// unknown-plane fallback visible instead of assuming a valid endgame.
export function endgamelevelname(indx) {
    const names = {
        [-5]: 'Astral Plane',
        [-4]: 'Plane of Water',
        [-3]: 'Plane of Fire',
        [-2]: 'Plane of Air',
        [-1]: 'Plane of Earth',
    };
    return names[indx] ?? `unknown plane #${indx}`;
}

// C ref: dungeon.c dunlev(). The level number within its own dungeon branch.
export function dunlev(level) {
    return level.dlevel;
}

// C ref: dungeon.c dunlevs_in_dungeon(). The deepest level number this
// dungeon branch holds.
export function dunlevs_in_dungeon(level, state = game) {
    return dungeon_at(level.dnum, state).num_dunlevs;
}

// C ref: dungeon.c In_hell(). The Inhell macro is In_hell(&u.uz).
export function In_hell(level, state = game) {
    return Boolean(dungeon_at(level.dnum, state).flags.hellish);
}

// C ref: dungeon.c find_hell() (1949-1953). Assigns the gateway level at the
// top of Gehennom into the caller's existing level pair.
export function find_hell(level, state = game) {
    level.dnum = state.valley_level.dnum;
    level.dlevel = 1;
}

// C ref: dungeon.c goto_hell() (1956-1963). Dynamic import: js/do.js imports
// this file.
export async function goto_hell(at_stairs, falling, state = game) {
    const lev = {};
    find_hell(lev, state);
    const { goto_level } = await import('./do.js');
    await goto_level(lev, at_stairs, falling, false, state);
}

// C ref: dungeon.c On_W_tower_level() (1913-1920) and In_W_tower()
// (1922-1940). The first asks whether the level holds the Wizard's tower, the
// second whether a square is inside it.
//
// The tower's boundary is the exclusion area of the level's
// des.teleport_region(), which mkmaze.c fixup_special() stores in svd.dndest.
// savelev() and getlev() carry dndest with the level, including a bones
// level. A debug command that loads another level file onto a tower level
// (#wizloaddes) leaves the level claiming the tower without a boundary, and
// C's In_W_tower() then prints impossible("No boundary for Wizard's
// Tower?") and returns FALSE.
export function On_W_tower_level(level, state = game) {
    return Boolean(on_level(level, state.wiz1_level)
        || on_level(level, state.wiz2_level)
        || on_level(level, state.wiz3_level));
}

// The impossible() is yielded as an ImpossibleCall (js/source_steps.js), so
// a caller that can wait drives In_W_tower_steps() with finish_steps(...,
// impossible_printer(state)) and prints it where C does. In_W_tower() is the
// synchronous form, which queues the report for the next message;
// scripts/in-w-tower-callers.test.mjs lists its callers.
export function* In_W_tower_steps(x, y, level, state = game) {
    if (!On_W_tower_level(level, state))
        return false;
    const dndest = state.dndest ?? {};
    if (!dndest.nlx) {
        yield new ImpossibleCall("No boundary for Wizard's Tower?");
        return false;
    }
    /*
     * Both of the exclusion regions for arriving via level teleport
     * (from above or below) define the tower's boundary.
     */
    return within_bounded_area(x, y, dndest.nlx, dndest.nly,
                               dndest.nhx, dndest.nhy);
}

export function In_W_tower(x, y, level, state = game) {
    return finish_steps(In_W_tower_steps(x, y, level, state), sync_impossible, state);
}

// C ref: dungeon.c single_level_branch() (1966-1975). C's own comment calls
// this a hard-coded assumption that Fort Ludios is the only one-level branch.
// teleport.c level_tele() refuses to send the hero anywhere from such a
// branch, and stairs.c stairs_description() names its level by branch depth.
export function single_level_branch(level, state = game) {
    return on_level(level, state.knox_level);
}

// C ref: dungeon.c get_level() (1795-1846). Translates the depth the player
// typed, which counts from the surface, into a dungeon number and a level
// within it. C's comment: teleporting "down" is confined to the current
// dungeon, and the search walks up the branch chain until it finds the dungeon
// that contains `levnum`.
export function get_level(newlevel, levnum, state = game) {
    let dgn = state.u.uz.dnum;

    if (levnum <= 0) {
        /* can only currently happen in endgame */
        levnum = state.u.uz.dlevel;
    } else if (levnum > (dungeon_at(dgn, state).depth_start
                         + dungeon_at(dgn, state).num_dunlevs - 1)) {
        /* beyond end of dungeon, jump to last level */
        levnum = dungeon_at(dgn, state).num_dunlevs;
    } else {
        /* The desired level is in this dungeon or a "higher" one. */
        if (levnum < dungeon_at(dgn, state).depth_start) {
            do {
                /*
                 * Find the parent dungeon of this dungeon.
                 *
                 * This assumes that end2 is always the "child" and it is
                 * unique.
                 */
                const br = (state.branches ?? []).find(
                    (candidate) => candidate.end2.dnum === dgn,
                );
                if (!br) panic("get_level: can't find parent dungeon");
                dgn = br.end1.dnum;
            } while (levnum < dungeon_at(dgn, state).depth_start);
        }

        /* We're within the same dungeon; calculate the level. */
        levnum = levnum - dungeon_at(dgn, state).depth_start + 1;
    }

    newlevel.dnum = dgn;
    newlevel.dlevel = levnum;
}

// C ref: dungeon.c Invocation_lev(), Can_dig_down(), and Can_fall_thru().
// Falling retains the Castle exception even when digging is blocked there.
export function Invocation_lev(level, state = game) {
    const dungeon = dungeon_at(level.dnum, state);
    return Boolean(
        dungeon.flags.hellish
        && level.dlevel === dungeon.num_dunlevs - 1
    );
}

export function Can_dig_down(level, state = game) {
    const dungeon = dungeon_at(level.dnum, state);
    return !state.level?.flags?.hardfloor
        && level.dlevel !== dungeon.num_dunlevs
        && !Invocation_lev(level, state);
}

export function Can_fall_thru(level, state = game) {
    return Can_dig_down(level, state)
        || Boolean(state.stronghold_level
            && on_level(level, state.stronghold_level));
}

// C ref: dungeon.c Can_rise_up() (1674-1688). Whether a monster (or the hero)
// can rise through the ceiling at a given position and level. Blocked in the
// endgame, in Sokoban, and inside the top of the Wizard's tower. Otherwise
// allowed when dlevel > 1 or the dungeon's entry is at level 1 with a branch
// stair leading up.
//
// In_endgame, In_sokoban, and Is_wiz1_level are spelled out against `state`
// rather than imported from js/const.js, following the same reasoning as
// has_ceiling below. In_W_tower() can print an impossible(), so this is a
// step generator (js/source_steps.js); both callers in js/ can wait.
export function* Can_rise_up_steps(x, y, lev, state = game) {
    const stway = stairway_find_special_dir(false, state);

    const inEndgame = lev?.dnum != null
        && lev.dnum === state.astral_level?.dnum;
    const inSokoban = lev?.dnum != null
        && lev.dnum === state.sokoban_dnum;
    const isWiz1 = on_level(lev, state.wiz1_level);

    if (inEndgame || inSokoban
        || (isWiz1 && (yield* In_W_tower_steps(x, y, lev, state))))
        return false;
    return lev.dlevel > 1
        || (dungeon_at(lev.dnum, state).entry_lev === 1
            && ledger_no(lev, state) !== 1
            && stway && stway.up);
}

// The synchronous form of Can_rise_up_steps(), which queues In_W_tower()'s
// impossible() report. Only tests call it.
export function Can_rise_up(x, y, lev, state = game) {
    return finish_steps(Can_rise_up_steps(x, y, lev, state), sync_impossible, state);
}

// C ref: dungeon.c has_ceiling() (1689-1698). Every level has a ceiling
// except the endgame planes, and the earth plane is solid rock rather than
// open sky, so it keeps one. Its two readers are mondata.h:23 grounded(),
// where a clinger holds onto a ceiling and so avoids a pit only where one
// exists, and mon.c m_in_air().
//
// dungeon.h:141 In_endgame() and :114 Is_earthlevel() are spelled out against
// `state`: every other topology predicate in this file is state-scoped, and
// grounded() may pass a state other than the module-global game.
export function has_ceiling(level, state = game) {
    const inEndgame = level?.dnum != null
        && level.dnum === state.astral_level?.dnum;
    if (inEndgame && !on_level(level, state.earth_level))
        return false;
    return true;
}

// C ref: dungeon.c avoid_ceiling(). Quest levels avoid describing the
// ceiling because parts of them may be open to the sky; endgame levels with
// no ceiling use the same alternate description. Keep topology state-scoped,
// as has_ceiling() is.
export function avoid_ceiling(level, state = game) {
    const inQuest = level?.dnum != null
        && level.dnum === state.quest_dnum;
    return inQuest || !has_ceiling(level, state);
}

// C ref: dungeon.c builds_up() (1477-1493). Only a level of dungeon -1 (see
// js/dungeon_table.js) reaches the impossible() arm; it is yielded as an
// ImpossibleCall (js/source_steps.js), so a caller that can wait prints it
// where C does. builds_up() is the synchronous form, which queues the report
// for the next message; scripts/level-difficulty-steps.test.mjs lists its callers.
export function* builds_up_steps(level, state = game) {
    const dungeon = dungeon_at(level.dnum, state);
    if (dungeon.num_dunlevs > 1)
        return dungeon.entry_lev === dungeon.num_dunlevs;
    const branch = state.branches.find(
        (candidate) => on_level(candidate.end2, level),
    );
    if (branch) return Boolean(branch.end1_up);
    yield new ImpossibleCall(
        `builds_up: can't find branch for dungeon ${level.dnum}`);
    return false;
}

export function builds_up(level, state = game) {
    return finish_steps(builds_up_steps(level, state), sync_impossible, state);
}

// C ref: dungeon.c next_level() (1496-1514), the '>' command's descent.
export async function next_level(at_stairs, state = game) {
    const stway = stairway_at(state.u.ux, state.u.uy, state);

    if (at_stairs && stway) stway.u_traversed = true;

    if (at_stairs && stway) {
        return goto_level(
            { dnum: stway.tolev.dnum, dlevel: stway.tolev.dlevel },
            at_stairs,
            false,
            false,
            state,
        );
    }
    return goto_level(
        { dnum: state.u.uz.dnum, dlevel: state.u.uz.dlevel + 1 },
        at_stairs,
        !at_stairs,
        false,
        state,
    );
}

// C ref: dungeon.c prev_level() (1518-1543), the '<' command's ascent.
export async function prev_level(at_stairs, state = game) {
    const stway = stairway_at(state.u.ux, state.u.uy, state);

    if (at_stairs && stway) stway.u_traversed = true;

    if (at_stairs && stway && stway.tolev.dnum !== state.u.uz.dnum) {
        // Taking an up dungeon branch.
        if (!state.u.uz.dnum && state.u.uz.dlevel === 1
            && !state.u.uhave?.amulet) {
            await done(ESCAPED, state);
        } else {
            return goto_level(
                { dnum: stway.tolev.dnum, dlevel: stway.tolev.dlevel },
                at_stairs,
                false,
                false,
                state,
            );
        }
    } else {
        // Going up a stairs or rising through the ceiling.
        return goto_level(
            { dnum: state.u.uz.dnum, dlevel: state.u.uz.dlevel - 1 },
            at_stairs,
            false,
            false,
            state,
        );
    }
}

export function deepest_lev_reached(state, noquest = false) {
    let deepest = 0;
    for (let dnum = 0; dnum < state.dungeons.length; ++dnum) {
        // C ref: dungeon.c:1361-1362. When noquest is true, exclude the
        // Quest dungeon from the calculation. topten() uses this to report
        // the deepest level without counting the Quest, which the player
        // thinks of as starting at level 1 rather than going deeper.
        if (noquest && dnum === state.quest_dnum) continue;
        const dlevel = Math.trunc(dungeon_at(dnum, state).dunlev_ureached ?? 0);
        if (!dlevel) continue;
        deepest = Math.max(deepest, depth({ dnum, dlevel }, state));
    }
    return deepest;
}

// C ref: dungeon.c level_difficulty(). This value feeds random monster and
// object generation, so retain the source's endgame, Amulet, and upward-branch
// adjustments rather than treating dungeon depth as interchangeable.
// builds_up()'s impossible() is a step (see builds_up_steps() above);
// level_difficulty() is the synchronous form, which queues it for the next message.
export function* level_difficulty_steps(state = game) {
    const level = state.u?.uz;
    if (!level || !dungeon_at(level.dnum, state))
        throw new Error('level_difficulty requires initialized dungeon state');

    const astral = state.astral_level;
    const inEndgame = Number.isInteger(astral?.dlevel)
        && astral.dlevel > 0
        && level.dnum === astral.dnum;
    let result;
    if (inEndgame) {
        if (!Number.isInteger(state.sanctum_level?.dlevel)
            || state.sanctum_level.dlevel <= 0) {
            throw new Error('level_difficulty requires the Sanctum level');
        }
        result = depth(state.sanctum_level, state)
            + Math.trunc((state.u.ulevel ?? 0) / 2);
    } else if (state.u.uhave?.amulet) {
        result = deepest_lev_reached(state);
    } else {
        result = depth(level, state);
        if (yield* builds_up_steps(level, state)) {
            const dungeon = dungeon_at(level.dnum, state);
            result += 2 * (dungeon.entry_lev - level.dlevel + 1);
        }
    }
    if (EAggravate_monster(state.u))
        result = result > 25 ? 50 : result * 2;
    return result;
}

export function level_difficulty(state = game) {
    return finish_steps(level_difficulty_steps(state), sync_impossible, state);
}

// C ref: dungeon.c ledger_no() (1375-1379), which returns
// (xint16) (lev->dlevel + svd.dungeons[lev->dnum].ledger_start).
export function ledger_no(level, state = game) {
    const ledger = level.dlevel + dungeon_at(level.dnum, state).ledger_start;
    return (ledger << 16) >> 16; // the xint16 cast
}

// The search in dungeon.c ledger_to_dnum() (1401-1416): the dungeon whose
// ledger range holds the number, or null where C panic()s.
function find_ledger_dnum(ledger, state) {
    for (let dnum = 0; dnum < state.dungeons.length; ++dnum) {
        const dungeon = dungeon_at(dnum, state);
        if (dungeon.ledger_start < ledger
            && ledger <= dungeon.ledger_start + dungeon.num_dunlevs) {
            return dnum;
        }
    }
    return null;
}

function ledger_range_panic_message(ledger) {
    return `level number out of range [ledger_to_dnum(${ledger})]`;
}

// C refs: dungeon.c ledger_to_dnum() and ledger_to_dlev(). C panic()s when
// no dungeon holds the ledger number. js/end.js panic() is async, so this
// synchronous form throws instead; a caller that can wait uses
// ledger_to_dnum_async(), which reaches panic() as C does.
export function ledger_to_dnum(ledgerNumber, state = game) {
    const ledger = Math.trunc(ledgerNumber);
    const dnum = find_ledger_dnum(ledger, state);
    if (dnum === null) throw new RangeError(ledger_range_panic_message(ledger));
    return dnum;
}

export async function ledger_to_dnum_async(ledgerNumber, state = game) {
    const ledger = Math.trunc(ledgerNumber);
    const dnum = find_ledger_dnum(ledger, state);
    if (dnum === null) await end_panic(ledger_range_panic_message(ledger), state);
    return dnum;
}

export function ledger_to_dlev(ledgerNumber, state = game) {
    const dnum = ledger_to_dnum(ledgerNumber, state);
    return Math.trunc(ledgerNumber) - dungeon_at(dnum, state).ledger_start;
}

// C ref: dungeon.c assign_level(). It copies the two fields rather than
// replacing the destination, which is what lets a caller hold a reference to
// u.uz or u.uz0 across a level change.
export function assign_level(dest, src) {
    dest.dnum = src.dnum;
    dest.dlevel = src.dlevel;
    return dest;
}

// C ref: dungeon.c assign_rnd_level() (1986-1995). The caller supplies the
// signed number of levels to move; rnd() is one-based, and the destination is
// clamped to the branch's actual bounds after the draw.
export function assign_rnd_level(dest, src, range, state = game) {
    assign_level(dest, src);
    // C uses the two-way conditional literally.  In particular, range==0
    // still evaluates rnd(-range): rnd(0) reports impossible() and answers 1.
    const amount = range > 0 ? rnd(range) : -rnd(-range);
    dest.dlevel += amount;
    const maximum = dunlevs_in_dungeon(dest, state);
    if (dest.dlevel > maximum) dest.dlevel = maximum;
    else if (dest.dlevel < 1) dest.dlevel = 1;
    return dest;
}

// C refs: dungeon.c dname_to_dnum(), dungeon_branch() and at_dgn_entrance().
// The last answers whether the hero stands on the level a named branch leaves
// from, which do.c goto_level() asks about "The Quest" before its leader's
// summons is delivered.
export function dungeon_branch(dname, state = game) {
    const dnum = state.dungeons.findIndex(
        (dungeon) => dungeon.dname === dname,
    );
    if (dnum < 0) throw new Error(`dname_to_dnum: unknown dungeon ${dname}`);
    const branch = state.branches.find(
        (candidate) => candidate.end2.dnum === dnum,
    );
    if (!branch)
        throw new Error(`dungeon_branch: can't find entrance to ${dname}`);
    return branch;
}

export function at_dgn_entrance(dname, state = game) {
    return on_level(state.u.uz, dungeon_branch(dname, state).end1);
}

// C ref: dungeon.h dunlev_reached(), the deepest level of a dungeon the hero
// has reached.
export function dunlev_reached(level, state = game) {
    return Math.trunc(dungeon_at(level.dnum, state).dunlev_ureached ?? 0);
}

export function set_dunlev_reached(level, dlevel, state = game) {
    dungeon_at(level.dnum, state).dunlev_ureached = dlevel;
}

// C ref: dungeon.h `struct level_info`, the ledger-indexed array decl.c
// declares as `svl.level_info[MAXLINFO]`. Only its `flags` field has readers
// in the port: files.c create_levelfile() sets LFILE_EXISTS, save.c
// savelev_core() sets VISITED, and do.c goto_level() reads LFILE_EXISTS to
// decide between generating the destination level and reloading it. C's
// `where` and `time` fields describe a level file, which the port has none of.
//
// C's array is zero-initialized for a fresh game; the rows here are created on
// first use with the same zero flags.
export function level_info(ledgerNumber, state = game) {
    const ledger = Math.trunc(ledgerNumber);
    // C does not check the ledger. A wished magic portal's destination,
    // ledger_no() of {-1, -1}, is jingle[0..1] - 1 (js/dungeon_table.js), so
    // a tune of two or more notes gives 16704 to 18246 and C reads and
    // writes past svl.level_info[MAXLINFO].
    if (ledger < 0 || (ledger >= MAXLINFO && !level_info_in_spare_subroom(ledger, state)))
        throw new RangeError(`level_info: ledger ${ledger} out of range`);
    state.svl ??= {};
    state.svl.level_info ??= [];
    state.svl.level_info[ledger] ??= { flags: 0 };
    return state.svl.level_info[ledger];
}

// Where svl.level_info[ledger] lands in the recorder's Linux build once the
// ledger passes MAXLINFO. `nm` puts svl at 0x542bc8 and svr at 0x54d8d8, and
// a program compiled against the recorder's headers gives
// offsetof(svl, level_info) 42056, sizeof(struct linfo) 1 and
// sizeof(struct mkroom) 224, so the byte is svr.rooms[] byte `ledger - 2248`.
// svr.rooms[] holds MAXNROFROOMS + 1 = 41 rooms and then 41 subrooms
// (mkroom.h, decl.h 1203).
//
// A subroom slot past gn.nsubroom holds zeros, which no room code reads, so
// the flags byte there behaves like a level_info[] row of its own: zero until
// goto_level() sets it. This answers whether the ledger lands in such a slot.
// It tests the current level's gn.nsubroom; C keeps the bytes of an earlier
// level's longer subroom list, which this does not model. Any other address
// (svm, the rooms in use, or memory past svr) is not modelled, and a build
// laid out differently, such as the judge's macOS one, reads other bytes.
const levelInfoToRooms = 0x54d8d8 - (0x542bc8 + 42056);
const sizeofMkroom = 224;
const roomSlots = 41; // MAXNROFROOMS + 1
function level_info_in_spare_subroom(ledger, state) {
    const slot = Math.floor((ledger - levelInfoToRooms) / sizeofMkroom);
    return slot > roomSlots + (state.nsubroom ?? 0) && slot < 2 * roomSlots;
}

// Copies: dungeon.c maxledgerno() is also ported as o_init.js maxledgerno().
// A change to it must reach every copy.
export function maxledgerno(state = game) {
    const last = dungeon_at(state.n_dgns - 1, state);
    return last.ledger_start + last.num_dunlevs;
}

function init_dungeon_set_entry(pd, dngidx, state) {
    const configuredEntry = pd.tmpdungeon[dngidx].entry_lev;
    const dungeon = dungeon_at(dngidx, state);
    if (configuredEntry < 0) {
        dungeon.entry_lev = dungeon.num_dunlevs + configuredEntry + 1;
        if (dungeon.entry_lev <= 0)
            dungeon.entry_lev = 1;
    } else if (configuredEntry > 0) {
        dungeon.entry_lev = configuredEntry;
        if (dungeon.entry_lev > dungeon.num_dunlevs)
            dungeon.entry_lev = dungeon.num_dunlevs;
    } else {
        dungeon.entry_lev = 1;
    }
}

function init_dungeon_set_depth(pd, dngidx, state, random) {
    const dungeon = dungeon_at(dngidx, state);
    const branch = add_branch(dngidx, dungeon.entry_lev, pd, state, random);
    let fromDepth;
    let fromUp;
    if (branch.end1.dnum === dngidx) {
        fromDepth = depth(branch.end2, state);
        fromUp = !branch.end1_up;
    } else {
        fromDepth = depth(branch.end1, state);
        fromUp = branch.end1_up;
    }
    dungeon.depth_start = fromDepth
        + (branch.type === BR_PORTAL ? 0 : (fromUp ? -1 : 1))
        - (dungeon.entry_lev - 1);
}

function init_dungeon_dungeons(raw, pd, dngidx, state, wizard, random) {
    const chance = raw.chance ?? 100;
    if (!wizard && chance && chance <= random(100))
        return false;

    init_dungeon_levels(raw.levels, pd, dngidx);
    init_dungeon_branches(raw.branches, pd, dngidx);

    const dungeonFlags = get_dgn_flags(raw.flags);
    const dungeonAlign = get_dgn_align(raw.alignment);
    const tmpDungeon = pd.tmpdungeon[dngidx];
    Object.assign(tmpDungeon, {
        name: raw.name,
        protoname: raw.protofile ?? '',
        boneschar: raw.bonetag?.[0] ?? '',
        lev: { base: raw.base, rand: raw.range ?? 0 },
        flags: dungeonFlags,
        align: dungeonAlign,
        chance,
        entry_lev: raw.entry ?? 0,
    });

    const dungeon = {
        dname: raw.name,
        proto: raw.protofile ?? '',
        fill_lvl: raw.lvlfill ?? '',
        themerms: raw.themerooms ?? '',
        boneid: raw.bonetag?.[0] ?? '',
        entry_lev: 0,
        num_dunlevs: raw.range
            ? random(raw.range) + raw.base
            : raw.base,
        dunlev_ureached: dngidx === 0 ? 1 : 0,
        ledger_start: dngidx === 0
            ? 0
            : dungeon_at(dngidx - 1, state).ledger_start
                + dungeon_at(dngidx - 1, state).num_dunlevs,
        depth_start: dngidx === 0 ? 1 : 0,
        flags: {
            town: false,
            hellish: Boolean(dungeonFlags & HELLISH),
            maze_like: Boolean(dungeonFlags & MAZELIKE),
            rogue_like: Boolean(dungeonFlags & ROGUELIKE),
            // The recorder build uses a three-bit C bitfield. dungeon.c
            // assigns the loader's shifted alignment mask directly, which
            // truncates all configured values to zero.
            align: dungeonAlign & 0x07,
            unconnected: Boolean(dungeonFlags & UNCONNECTED),
        },
    };
    state.dungeons.push(dungeon);

    init_dungeon_set_entry(pd, dngidx, state);
    if (dungeon.flags.unconnected)
        dungeon.depth_start = 1;
    else if (dngidx)
        init_dungeon_set_depth(pd, dngidx, state, random);

    if (dungeon.num_dunlevs > MAXLEVEL)
        dungeon.num_dunlevs = MAXLEVEL;
    return true;
}

function init_castle_tune(state, random) {
    let tune = '';
    for (let index = 0; index < 5; ++index)
        tune += String.fromCharCode('A'.charCodeAt(0) + random(7));
    state.tune = tune;
    state.svt ??= {};
    state.svt.tune = tune;
}

export function find_level(name, state = game) {
    const foldedName = lcase(name);
    return (state.specialLevels ?? []).find(
        (level) => lcase(level.proto) === foldedName,
    ) ?? null;
}

// C ref: dungeon.c find_level_substr(). Like find_level(), but also tries
// the hero's quest filecode as a prefix ("loca" finds "Mon-loca").
export function find_level_substr(name, state = game) {
    return find_level(name, state)
        ?? find_level(`${state.urole?.filecode}-${name}`, state);
}

function dname_to_dnum(name, state) {
    const foldedName = lcase(name);
    const index = state.dungeons.findIndex(
        (dungeon) => lcase(dungeon.dname) === foldedName,
    );
    if (index === -1)
        panic(`Couldn't resolve dungeon number for ${name}`);
    return index;
}



// C ref: dungeon.c u_on_newpos() (1567-1601). The one place that writes the
// hero's map position, and with it the ridden steed's, which always shares it.
// Its last call, earth_sense(), can pline(), so the port is async and every
// caller awaits it. A caller that must print the line later, at its own
// source-ordered point, passes earthSenseMessage to collect it instead.
export async function u_on_newpos(
    x,
    y,
    state = game,
    {
        earthSenseMessage = null,
        preflightPosition = null,
        seeNearbyObjects = see_nearby_objects,
        seeNearbyObjectsOptions = undefined,
    } = {},
) {
    if (!isok(x, y)) { /* validate location */
        // C reports column 0 through impossible() and places the hero there
        // anyway; a square off the whole array is a panic().
        const text = `u_on_newpos: trying to place hero off map <${x},${y}>`;
        if (x < 0 || y < 0 || x > COLNO - 1 || y > ROWNO - 1)
            await end_panic(text, state);
        else
            await impossible(text, state);
    }
    preflightPosition?.(x, y, state);

    const hero = state.u;
    hero.ux = x;
    hero.uy = y;
    // CLIPPING cliparound(u.ux, u.uy); its redraw_map(TRUE) is left to the
    // next flush (wintty.js tty_cliparound()).
    tty_cliparound(hero.ux, hero.uy, state);
    hero.uundetected = false;
    if (hero.usteed) {
        hero.usteed.mx = x;
        hero.usteed.my = y;
    }

    if (!on_level(hero.uz, hero.uz0)) {
        hero.ux0 = x;
        hero.uy0 = y;

        // sets lastseentyp[u.ux][u.uy]; needed for switch_terrain()
        // somewhere back up the call chain. map_location() also writes the
        // square's map memory; while hallucinating, an object there draws
        // its random glyph from the display RNG here, before the arrival
        // docrt() draws it again.
        await printQueued(map_location(x, y, false, state));
        state.iflags ??= {};
        state.iflags.terrain_typ = MAX_TYPE;
    } else if (!Blind(state.u)
        && !Hallucination(state.u)
        && !hero.uswallow) {
        // still on same level; might have come close enough to
        // generic object(s) to redisplay them as specific objects
        await printQueued(seeNearbyObjects(state, seeNearbyObjectsOptions));
    }
    const line = earth_sense(state);
    if (!line) return;
    if (earthSenseMessage) earthSenseMessage(line);
    else await ttyPline(line, state);
}

// C ref: dungeon.c u_on_rndspot() (1604-1638). Live mode places the hero at a
// random spot in the arrival region a level change left behind. With
// preflightOnly, do.js place_random_arrival() repeats the same candidate
// selection with the supplied RNG and calls the required preflight without
// changing position or terrain.
//
// `upflag` packs two bits, as C's own `int up = (upflag & 1),
// was_in_W_tower = (upflag & 2)` shows.
//
// In live mode, hack.c switch_terrain() closes the function because the hero
// may have just left solid rock. Its awaited message/state transition must
// finish before the caller starts the next arrival effect.
export async function u_on_rndspot(
    upflag,
    state = game,
    {
        earthSenseMessage = null,
        deferSwitchTerrain = false,
        preflightPosition = null,
        preflightOnly = false,
        randomOneBased = null,
    } = {},
) {
    const up = (upflag & 1), was_in_W_tower = (upflag & 2);
    const dndest = state.dndest ?? {};
    const updest = state.updest ?? {};

    /*
     * Select a random location within the relevant region. Live placement
     * reaches u_on_newpos(); preflightOnly reaches preflightPosition.
     * Unspecified region (.lx == 0) defaults to entire level.
     */
    if (was_in_W_tower && On_W_tower_level(state.u.uz, state))
        /* Stay inside the Wizard's tower when feasible. */
        await place_lregion(dndest.nlx, dndest.nly, dndest.nhx, dndest.nhy,
                      0, 0, 0, 0, LR_DOWNTELE, null, state,
                      {
                          earthSenseMessage, preflightPosition,
                          preflightOnly, randomOneBased,
                      });
    else if (up)
        await place_lregion(updest.lx, updest.ly, updest.hx, updest.hy,
                      updest.nlx, updest.nly, updest.nhx, updest.nhy,
                      LR_UPTELE, null, state,
                      {
                          earthSenseMessage, preflightPosition,
                          preflightOnly, randomOneBased,
                      });
    else
        await place_lregion(dndest.lx, dndest.ly, dndest.hx, dndest.hy,
                      dndest.nlx, dndest.nly, dndest.nhx, dndest.nhy,
                      LR_DOWNTELE, null, state,
                      {
                          earthSenseMessage, preflightPosition,
                          preflightOnly, randomOneBased,
                      });

    /* might have just left solid rock and unblocked levitation */
    if (!deferSwitchTerrain && !preflightOnly) await switch_terrain(state);
}




// C ref: dungeon.c earth_sense() (1543-1565). A dwarf standing on ROOM or
// CORR terrain senses a buried object at her square unless mounted, flying,
// levitating, or polymorphed. Returns the line C's You() prints, or null;
// u_on_newpos() prints it. Upolyd returns early, so body_part(FOOT) is the
// dwarf's own "foot" and makeplural() gives "feet".
function earth_sense(state) {
    const hero = state.u;
    if (state.urace?.mnum !== PM_DWARF) return null;
    if (hero.usteed || Flying(state.u) || Levitation(state.u)
        || Upolyd(hero)) return null;
    const typ = state.level?.at(hero.ux, hero.uy)?.typ;
    if (typ !== CORR && typ !== ROOM) return null;

    for (let obj = state.level?.buriedobjlist ?? null; obj; obj = obj.nobj) {
        if (obj.ox === hero.ux && obj.oy === hero.uy)
            return 'You sense something below your feet.';
    }
    return null;
}


// C ref: dungeon.c dlev_in_current_branch() (2086-2093), the macro
// lev_by_name() uses twice. Its comment: within the same branch, or else main
// dungeon <-> Gehennom.
function dlev_in_current_branch(dlev, state) {
    const here = state.u.uz;
    return dlev.dnum === here.dnum
        || (here.dnum === state.valley_level?.dnum
            && dlev.dnum === state.medusa_level?.dnum)
        || (here.dnum === state.medusa_level?.dnum
            && dlev.dnum === state.valley_level?.dnum);
}

// C ref: dungeon.c lev_by_name() (2095-2170). Matches one word against a level
// the player can name, and answers its depth, or 0 for no match. teleport.c
// level_tele() asks it before falling back to atoi(), so a purely numeric
// answer runs the whole function and drops out with 0.
//
// C's first leg is find_mapseen_by_str(), which searches the player's own
// #annotate notes in the canonical mapseen chain.
export function lev_by_name(nam, state = game) {
    let lev = 0;
    let slev = null;
    let dlev = null;
    const mseen = find_mapseen_by_str(nam, state);

    if (mseen) dlev = mseen.lev;

    if (!mseen) {
        /* no matching annotation, check whether they used a name we know */
        /* allow strings like "the oracle level" to find "oracle" */
        if (lcase(nam.slice(0, 4)) === 'the ')
            nam = nam.slice(4);
        // C's `(p = strstri(nam, " level")) != 0 && p == eos(nam) - 6`
        // accepts the suffix only where it ends the string, and strstri()
        // answers the first occurrence, so "level level" keeps its second
        // word. The `>= 0` stands for C's NULL test: without it a five-
        // character name would match the no-match answer of -1 against its
        // own length minus six.
        const levelSuffix = strstri(nam, ' level');
        if (levelSuffix >= 0 && levelSuffix === nam.length - 6)
            nam = nam.slice(0, -6);
        /* hell is the old name, and wouldn't match; gehennom would match its
           branch, yielding the castle level instead of valley of the dead */
        if (lcase(nam) === 'gehennom'
            || lcase(nam) === 'hell') {
            nam = state.u.uz.dnum === state.tower_dnum
                ? " to Vlad's tower" /* branch to... */
                : 'valley';
        } else if (lcase(nam) === 'delphi') {
            /* Oracle says "welcome to Delphi" so recognize that name too */
            nam = 'oracle';
        }

        slev = find_level(nam, state);
        if (slev) dlev = slev.dlevel;
    }

    if (mseen || slev) {
        const idx = ledger_no(dlev, state);
        if (dlev_in_current_branch(dlev, state)
            /* either wizard mode or else seen and not forgotten */
            && (state.wizard
                || (level_info(idx, state).flags & VISITED) === VISITED)) {
            lev = depth(dlev, state);
        }
    } else { /* not a specific level; try branch names */
        let idx = find_branch(nam, null, state);
        /* "<branch> to Xyzzy" */
        const p = strstri(nam, ' to ');
        if (idx < 0 && p >= 0)
            idx = find_branch(nam.slice(p + 4), null, state);

        if (idx >= 0) {
            const idxtoo = (idx >> 8) & 0x00FF;
            idx &= 0x00FF;
            /* either wizard mode, or else _both_ sides of branch seen */
            if (state.wizard
                || (((level_info(idx, state).flags & VISITED) === VISITED)
                    && ((level_info(idxtoo, state).flags & VISITED)
                        === VISITED))) {
                if (ledger_to_dnum(idxtoo, state) === state.u.uz.dnum)
                    idx = idxtoo;
                dlev = {
                    dnum: ledger_to_dnum(idx, state),
                    dlevel: ledger_to_dlev(idx, state),
                };
                if (dlev_in_current_branch(dlev, state))
                    lev = depth(dlev, state);
            }
        }
    }
    return lev;
}

// C ref: dungeon.c on_level(). Optional topology locations compare false when
// either operand is absent.
export function on_level(left, right) {
    return Boolean(left && right
        && left.dnum === right.dnum
        && left.dlevel === right.dlevel);
}

// C ref: dungeon.c Is_special(). The C chain and state.specialLevels are two
// views of the same topology; init_dungeons() links the array entries through
// `next` and stores its head in sp_levchn. Iterating the array also lets
// focused callers provide a minimal source-shaped topology without rebuilding
// that linked-list cache.
export function Is_special(level, state = game) {
    for (const special of state.specialLevels ?? []) {
        if (on_level(level, special.dlevel)) return special;
    }
    return null;
}

// C ref: dungeon.c Is_branchlev() (1464-1474). Return the branch record when
// either endpoint names the requested level, or null for an ordinary level.
export function Is_branchlev(level, state = game) {
    for (const branch of state.branches ?? []) {
        if (on_level(level, branch.end1) || on_level(level, branch.end2))
            return branch;
    }
    return null;
}

// C ref: dungeon.c Is_botlevel() (1643-1647). Dungeon level numbers are
// one-based, and num_dunlevs is the bottom level's number.
// Copies: dungeon.c Is_botlevel() is also ported as const.js Is_botlevel(). A
// change to it must reach every copy.
export function Is_botlevel(level, state = game) {
    return level.dlevel === dungeon_at(level.dnum, state).num_dunlevs;
}

// ---------------------------------------------------------------------------
// print_dungeon() and its helpers.
// C ref: dungeon.c unplaced_floater(), unreachable_level(), tport_menu(),
// br_string(), chr_u_on_lvl(), print_branch(), print_dungeon() (2174-2438).
// ---------------------------------------------------------------------------

// C ref: dungeon.c unplaced_floater() (2174-2187). Returns true when the
// dungeon at index `idx` is Fort Ludios and its branch parent is the sentinel
// n_dgns, meaning init_dungeons() did not place it.
function unplaced_floater(idx, state) {
    if (idx !== state.knox_level?.dnum) return false;
    for (let br = state.svb?.branches; br; br = br.next) {
        if (br.end1.dnum === state.n_dgns && br.end2.dnum === idx)
            return true;
    }
    return false;
}

// C ref: dungeon.c unreachable_level() (2189-2201). Decides whether a level
// should be shown but not selectable in the teleport menu.
function unreachable_level(lvl_p, unplaced, state) {
    if (unplaced) return true;
    // In_endgame spelled out against state, as has_ceiling() does.
    const inEndgame = state.u.uz.dnum === state.astral_level?.dnum;
    if (inEndgame && lvl_p.dnum !== state.astral_level?.dnum) return true;
    const dummy = find_level('dummy', state);
    if (dummy && on_level(lvl_p, dummy.dlevel)) return true;
    return false;
}

// C ref: dungeon.c tport_menu() (2203-2236). Pushes one level entry into the
// items array and the lchoices bookkeeping struct. An unreachable entry is
// displayed with four leading spaces in place of a menu selector.
function tport_menu(items, entry, lchoices, lvl_p, cannotreach, state) {
    lchoices.lev[lchoices.idx] = lvl_p.dlevel;
    lchoices.dgn[lchoices.idx] = lvl_p.dnum;
    lchoices.playerlev[lchoices.idx] = depth(lvl_p, state);
    if (cannotreach) {
        // Not selectable: prepend padding in place of missing selector.
        // add_menu() still receives lchoices->menuletter with the zero
        // identifier, and the tty menu accepts that letter as a choice.
        items.push({ text: `    ${entry}`, selector: lchoices.menuletter });
    } else {
        items.push({
            selector: lchoices.menuletter,
            label: entry,
            value: lchoices.idx + 1,  // any.a_int = idx + 1
        });
    }
    // Advance the menu letter; C assumes at most 52 interesting levels.
    lchoices.menuletter = lchoices.menuletter === 'z'
        ? 'A'
        : String.fromCharCode(lchoices.menuletter.charCodeAt(0) + 1);
    lchoices.idx++;
}

// C ref: dungeon.c br_string() (2238-2253). Converts a branch type constant
// to a display string.
export function br_string(type) {
    switch (type) {
    case BR_PORTAL:   return 'Portal';
    case BR_NO_END1:  return 'Connection';
    case BR_NO_END2:  return 'One way stair';
    case BR_STAIR:    return 'Stair';
    }
    return ' (unknown)';
}

// C ref: dungeon.c chr_u_on_lvl() (2255-2259). Returns '*' if the hero is on
// the given level, ' ' otherwise.
function chr_u_on_lvl(dlev, state) {
    return (state.u.uz.dnum === dlev.dnum
        && state.u.uz.dlevel === dlev.dlevel) ? '*' : ' ';
}

// C ref: dungeon.c print_branch() (2261-2286). Pushes branch entries whose
// parent end (end1) falls between the lower and upper bounds in the given
// dungeon. The non-menu arm writes the same plain line that putstr() receives.
function print_branch(
    items, dnum, lower_bound, upper_bound, lchoices, bymenu, state,
) {
    for (let br = state.svb?.branches; br; br = br.next) {
        if (br.end1.dnum === dnum && lower_bound < br.end1.dlevel
            && br.end1.dlevel <= upper_bound) {
            // C uses chr_u_on_lvl() only for the menu arm; the informational
            // arm starts with a literal space (dungeon.c:2272).
            const marker = bymenu ? chr_u_on_lvl(br.end1, state) : ' ';
            const buf = `${marker} ${br_string(br.type)}`
                + ` to ${dungeon_display_name(br.end2.dnum, state)}: `
                + `${depth(br.end1, state)}`;
            if (bymenu) {
                tport_menu(items, buf, lchoices, br.end1,
                    unreachable_level(br.end1, false, state), state);
            } else {
                items.push({ text: buf });
            }
        }
    }
}

// C ref: dungeon.c print_dungeon() (2288-2438).
// Builds a PICK_ONE menu of all dungeon levels and branches, highlights
// dungeon headings with iflags.menu_headings, and returns { playerlev, dnum,
// dlevel } for the selected entry or null when the hero cancels.
//
// The bymenu=FALSE informational path uses putstr on the same NHW_MENU
// window, then displays it as a text window. It returns zero after the
// acknowledgement, as C does when rlev and rdgn are null.
export async function print_dungeon(state = game, { bymenu = true } = {}) {
    const items = [];
    const lchoices = {
        lev: [],
        dgn: [],
        playerlev: [],
        menuletter: 'a',
        idx: 0,
    };

    for (let i = 0; i < state.n_dgns; i++) {
        const dptr = dungeon_at(i, state);
        // In_endgame spelled out against state.
        const inEndgame = state.u.uz.dnum === state.astral_level?.dnum;
        if (bymenu && inEndgame && i !== state.astral_level?.dnum) continue;

        const isUnplaced = unplaced_floater(i, state);
        const descr = isUnplaced ? 'depth' : 'level';
        const nlev = dptr.num_dunlevs;
        let buf;
        // An extension's replacement branch shows its display name
        // (phase2/extensions/API.md, "Branch name in game text").
        const dname = dungeon_display_name(i, state);
        if (nlev > 1) {
            buf = `${dname}: ${makeplural(descr)} ${dptr.depth_start}`
                + ` to ${dptr.depth_start + nlev - 1}`;
        } else {
            buf = `${dname}: ${descr} ${dptr.depth_start}`;
        }

        // Most entrances are uninteresting.
        if (dptr.entry_lev !== 1) {
            if (dptr.entry_lev === nlev) {
                buf += ', entrance from below';
            } else {
                buf += `, entrance on ${dptr.depth_start + dptr.entry_lev - 1}`;
            }
        }
        if (bymenu) items.push(add_menu_heading(buf, state));
        else items.push({ text: buf });

        // Circle through the special levels to find levels in this dungeon.
        let last_level = 0;
        for (let slev = state.sp_levchn; slev; slev = slev.next) {
            if (slev.dlevel.dnum !== i) continue;

            // Print any branches before this level.
            print_branch(items, i, last_level, slev.dlevel.dlevel,
                lchoices, bymenu, state);

            let entry = `${chr_u_on_lvl(slev.dlevel, state)} `
                + `${special_level_label(slev.proto, state)}: `
                + `${depth(slev.dlevel, state)}`;
            // Is_stronghold spelled out against state.
            if (on_level(slev.dlevel, state.stronghold_level)) {
                entry += ` (tune ${state.svt?.tune ?? state.tune ?? ''})`;
            }
            if (bymenu) {
                tport_menu(items, entry, lchoices, slev.dlevel,
                    unreachable_level(slev.dlevel, isUnplaced, state), state);
            } else {
                items.push({ text: entry });
            }

            last_level = slev.dlevel.dlevel;
        }
        // Print branches after the last special level.
        print_branch(items, i, last_level, MAXLEVEL, lchoices, bymenu, state);
    }

    if (!bymenu) {
        // C's floating-branch and portal diagnostics are part of the same
        // NHW_MENU window, after all dungeon headings and special levels.
        let first = true;
        for (let br = state.svb?.branches; br; br = br.next) {
            if (br.end1.dnum !== state.n_dgns) continue;
            if (first) {
                items.push({ text: '' });
                items.push({ text: 'Floating branches' });
                first = false;
            }
            items.push({
                text: `   ${br_string(br.type)} to `
                    + `${dungeon_display_name(br.end2.dnum, state)}`,
            });
        }

        let diagnostic = '';
        if (Invocation_lev(state.u.uz, state)) {
            diagnostic = `Invocation position @ (${state.inv_pos?.x},${state.inv_pos?.y})`
                + `, hero @ (${state.u.ux},${state.u.uy})`;
        } else {
            const portal = (state.level?.traps ?? []).find(
                (trap) => trap.ttyp === MAGIC_PORTAL,
            );
            if (portal) {
                diagnostic = `Portal @ (${portal.tx},${portal.ty})`
                    + `, hero @ (${state.u.ux},${state.u.uy})`;
            } else {
                const current = state.u.uz;
                const sameLevel = (level) => Boolean(
                    level && current.dnum === level.dnum
                        && current.dlevel === level.dlevel,
                );
                if (sameLevel(state.earth_level)
                    || sameLevel(state.water_level)
                    || sameLevel(state.fire_level)
                    || sameLevel(state.air_level)
                    || sameLevel(state.qstart_level)
                    || at_dgn_entrance('The Quest', state)
                    || sameLevel(state.knox_level)) {
                    diagnostic = 'No portal found.';
                }
            }
        }
        if (diagnostic) {
            items.push({ text: '' });
            items.push({ text: diagnostic });
        }
        // The hook is test-only and mirrors _captureMenuItems above; the game
        // itself sends these strings through the canonical TTY window owner.
        state._captureDungeonLines?.(items);
        await displayTtyMenuTextWindow(state, items);
        return 0;
    }

    state._captureMenuItems?.(items);
    const selected = await select_menu(state, {
        title: 'Level teleport to where:',
        items,
        how: PICK_ONE,
        cancelValue: null,
    });

    if (selected != null) {
        const idx = selected - 1;  // C: idx = selected[0].item.a_int - 1
        // Choosing an unreachable entry's letter returns its zero identifier,
        // so C reads lchoices.playerlev[-1], which is lev[MAXLINFO - 1] of the
        // same uninitialized struct; tport_menu() never writes that slot.
        // The reference build reads 0 there, and level_tele()'s
        // `if (!newlev) return;` then leaves without a message.
        if (idx < 0) return null;
        return {
            playerlev: lchoices.playerlev[idx],
            dlevel: lchoices.lev[idx],
            dnum: lchoices.dgn[idx],
        };
    }
    return null;
}

// C ref: dbridge.c db_under_typ() (115-128). A closed drawbridge remembers the
// terrain it spans in the DB_UNDER bits of its mask; both readers of that mask
// in this file go through here.
function db_under_typ(mask) {
    switch (mask & DB_UNDER) {
    case DB_ICE: return ICE;
    case DB_LAVA: return LAVAPOOL;
    case DB_MOAT: return MOAT;
    default: return STONE;
    }
}

// C ref: rm.h SURFACE_AT() (146-149). DRAWBRIDGE_UP is the square in front of a
// closed drawbridge rather than a surface, so it reports what lies beneath.
export function surface_typ(location) {
    if (location?.typ !== DRAWBRIDGE_UP) return location?.typ;
    return db_under_typ(location.flags ?? 0);
}

// C ref: dungeon.c ceiling() (1713-1746). Names what is overhead at <x,y> for
// a message, the way surface() below names what is underfoot. Every arm is
// ported: unlike surface()'s engulfed arm, none of them needs mondata.c.
//
// The three room arms come first and win over every terrain test, so a shop or
// a temple keeps its own ceiling even on the levels the later arms rename. C
// reads the first character of the room-number string in_rooms() returns; the
// port's in_rooms() returns those numbers as an array, and every entry it can
// hold is at least ROOMOFFSET, so a non-empty array is the same answer.
//
// C reads `lev->typ` directly here rather than through SURFACE_AT(), which
// decides what a raised drawbridge answers. DRAWBRIDGE_UP is 19 (rm.h:75), so
// it is neither IS_DOOR(), which rm.h:121 defines as `typ == DOOR`, nor
// IS_WALL(), which rm.h:117 caps at DBWALL; it therefore falls past every arm
// of the disjunction below and answers "rock cavern". Reading it through
// SURFACE_AT() instead would substitute the terrain the bridge spans, and for
// three of the four under-types that changes nothing: dbridge.c db_under_typ()
// answers MOAT (17) for DB_MOAT, LAVAPOOL (20) for DB_LAVA and STONE (0) for
// DB_FLOOR, and all three fall past IS_ROOM, whose floor is ROOM (25). Only
// DB_ICE differs, because it answers ICE (33), which IS_ROOM admits and which
// would make this function say "ceiling". surface_typ() is deliberately not
// used, and DB_ICE is the case that decides it.
//
// Is_waterlevel(), Is_firelevel(), In_quest() and Is_earthlevel() are spelled
// out against `state` for the reason has_ceiling() gives above, and Underwater
// is youprop.h:279's whole macro, `u.uinwater`.
export function ceiling(x, y, state = game) {
    const location = state.level?.at(x, y);
    let what;

    /* other room types will no longer exist when we're interested --
     * see check_special_room()
     */
    if (in_rooms(x, y, VAULT, state).length)
        what = "vault's ceiling";
    else if (in_rooms(x, y, TEMPLE, state).length)
        what = "temple's ceiling";
    else if (in_rooms(x, y, SHOPBASE, state).length)
        what = "shop's ceiling";
    else if (on_level(state.u?.uz, state.water_level))
        /* water plane has no surface; its air bubbles aren't below sky */
        what = 'water above';
    else if (IS_AIR(location?.typ))
        what = 'sky';
    else if (on_level(state.u?.uz, state.fire_level))
        what = 'flames above';
    else if (state.u?.uz?.dnum === state.quest_dnum)
        /* just in case; try to avoid in caller if you can */
        what = 'expanse above';
    else if (state.u?.uinwater)
        what = "water's surface";
    else if ((IS_ROOM(location?.typ)
        && !on_level(state.u?.uz, state.earth_level))
        || IS_WALL(location?.typ) || IS_DOOR(location?.typ)
        || location?.typ === SDOOR)
        what = 'ceiling';
    else
        what = 'rock cavern';

    return what;
}

// C ref: dungeon.c surface() (1749-1788). The first arm calls the mondata.h
// digests()/enfolds() macros over dmgtype_fromattack().
//
// Is_waterlevel() and Is_earthlevel() are spelled out against `state` for the
// reason has_ceiling() gives above.
export function surface(x, y, state = game) {
    const location = state.level?.at(x, y);
    const levtyp = surface_typ(location);

    if (x === state.u?.ux && y === state.u?.uy && state.u?.uswallow
        && is_animal(state.u.ustuck.data)) {
        const species = state.u.ustuck.data;
        if (dmgtype_fromattack(species, AD_DGST, AT_ENGL)) return 'maw';
        if (dmgtype_fromattack(species, AD_WRAP, AT_ENGL)) return 'husk';
        return 'nonesuch';
    }
    else if (IS_AIR(levtyp))
        return on_level(state.u?.uz, state.water_level) ? 'air bubble'
            : (levtyp === CLOUD) ? 'cloud' : 'air';
    else if (is_pool(x, y, state))
        return (state.u?.uinwater
            && !on_level(state.u?.uz, state.water_level))
            ? 'bottom' : hliquid('water', { state });
    else if (is_ice(x, y, state))
        return 'ice';
    else if (is_lava(x, y, state))
        return hliquid('lava', { state });
    else if (location?.typ === DRAWBRIDGE_DOWN)
        return 'bridge';
    else if (IS_ALTAR(levtyp))
        return 'altar';
    else if (IS_GRAVE(levtyp))
        return 'headstone';
    else if (IS_FOUNTAIN(levtyp))
        return 'fountain';
    else if (On_stairs(x, y, state))
        return 'stairs';
    else if (IS_WALL(levtyp) || levtyp === SDOOR)
        return 'wall'; /* 'surface' during Passes_walls */
    else if (IS_DOOR(levtyp))
        return 'doorway'; /* even for closed door */
    else if (IS_ROOM(levtyp) && !on_level(state.u?.uz, state.earth_level))
        return 'floor';
    else
        return 'ground';
}

// C ref: svl.lastseentyp[COLNO][ROWNO], the terrain type the hero last saw at
// each square. It is one game-wide grid, not part of the level structure:
// init_mapseen() clears it for a newly made level, savelev() and getlev()
// write and read it with each level (js/save.js, js/restore.js, bones), and
// bones.c clears the squares it forgets. Replacing the level structure, as
// clear_level_structures() does for #wizloaddes, leaves it alone.
// scripts/lastseentyp-grid.test.mjs keeps every use on this definition.
export function new_lastseentyp_grid() {
    return Array.from({ length: COLNO }, () => new Array(ROWNO).fill(STONE));
}

export function lastseentyp_grid(state = game) {
    return state.lastseentyp ??= new_lastseentyp_grid();
}

// A copy for savelev()/getlev(), which write and read the grid by value.
export function copy_lastseentyp_grid(grid) {
    return grid ? grid.map((column) => [...column]) : new_lastseentyp_grid();
}

// C ref: dungeon.c update_lastseentyp() (2925-2938).
export function update_lastseentyp(x, y, state = game) {
    const location = state.level?.at(x, y);
    if (!location) return STONE;
    let typ = surface_typ(location);
    const monster = state.level?.monsters?.[x]?.[y] ?? null;
    if (monster
        && (monster.m_ap_type & M_AP_TYPMASK) === M_AP_FURNITURE
        && canseemon(monster, state)) {
        typ = cmap_to_type(monster.mappearance);
    }
    lastseentyp_grid(state)[x][y] = typ;
    return typ;
}

function emptyMapseenFeat() {
    return {
        nfount: 0,
        nsink: 0,
        naltar: 0,
        nthrone: 0,
        ngrave: 0,
        ntree: 0,
        water: 0,
        lava: 0,
        ice: 0,
        nshop: 0,
        ntemple: 0,
        msalign: 0,
        shoptype: 0,
    };
}

function emptyMapseenFlags() {
    return {
        notreachable: 0,
        forgot: 0,
        knownbones: 0,
        oracle: 0,
        sokosolved: 0,
        bigroom: 0,
        castle: 0,
        castletune: 0,
        valley: 0,
        msanctum: 0,
        ludios: 0,
        roguelevel: 0,
        quest_summons: 0,
        questing: 0,
        vibrating_square: 0,
        spare1: 0,
    };
}

// C ref: dungeon.c interest_mapseen() (2880-2938). A level is interesting
// when it carries remembered features, a branch, an annotation, a special
// annotation, bones, or the deepest reached level of its dungeon. Tutorial
// and endgame visibility follow the same dungeon-number tests as C's macros.
export function interest_mapseen(mptr, state = game) {
    if (on_level(state.u?.uz, mptr?.lev)) return true;
    if (!mptr || mptr.flags?.notreachable || mptr.flags?.forgot)
        return false;

    const tutorialDnum = state.tutorial_dnum;
    const inTutorial = Number.isInteger(tutorialDnum)
        && state.u?.uz?.dnum === tutorialDnum;
    const mapseenTutorial = Number.isInteger(tutorialDnum)
        && mptr.lev?.dnum === tutorialDnum;
    if (inTutorial) return mapseenTutorial;
    if (mapseenTutorial) return false;

    const flags = mptr.flags ?? {};
    if (flags.oracle || flags.bigroom || flags.roguelevel
        || flags.castle || flags.valley || flags.msanctum
        || flags.vibrating_square || flags.quest_summons
        || flags.questing) {
        return true;
    }

    const inSokoban = mptr.lev?.dnum === state.sokoban_dnum;
    if (inSokoban
        && (state.u?.uz?.dnum === state.sokoban_dnum
            || !sokoban_level_solved(mptr, state))) {
        return true;
    }

    const inEndgame = state.astral_level
        && mptr.lev?.dnum === state.astral_level.dnum;
    if (state.u?.uz && state.astral_level
        && state.u.uz.dnum === state.astral_level.dnum) {
        return Boolean(inEndgame);
    }

    const feat = mptr.feat ?? {};
    const interestingFeature = feat.nfount || feat.nsink || feat.nthrone
        || feat.naltar || feat.ngrave || feat.ntree || feat.nshop
        || feat.ntemple;
    const knownBones = mptr.final_resting_place
        && (flags.knownbones || state.wizard);
    const deepest = dungeon_at(mptr.lev?.dnum, state)?.dunlev_ureached;
    return Boolean(interestingFeature || knownBones || mptr.custom || mptr.br
        || mptr.lev?.dlevel === deepest);
}

// C ref: dungeon.c dooverview() (3294-3301). The command's m-prefix is
// represented by iflags.menu_requested and changes the overview into a
// selectable menu whose chosen level can be annotated.
export async function dooverview(state = game) {
    await show_overview(state.iflags?.menu_requested ? -1 : 0, 0, state);
    state.iflags ??= {};
    state.iflags.menu_requested = false;
    return ECMD_OK;
}

function in_endgame_level(level, state) {
    return Boolean(state.astral_level && level
        && level.dnum === state.astral_level.dnum);
}

function in_sokoban_level(level, state) {
    return Boolean(level && Number.isInteger(state.sokoban_dnum)
        && level.dnum === state.sokoban_dnum);
}

function menu_items(win) {
    if (Array.isArray(win)) return win;
    win.items ??= [];
    return win.items;
}

// C ref: dungeon.c show_overview() (3303-3341). A menu window receives
// headings, level rows, annotations, and branch details in mapseen order.
// `reason` matters only for final-death disclosure and remains threaded even
// when ordinary #overview passes zero.
export async function show_overview(why, reason = 0, state = game) {
    recalc_mapseen(state);
    const win = { items: [] };
    const lastdun = { value: -1 };

    if (in_endgame_level(state.u?.uz, state)) {
        await finish_steps(
            traverse_mapseenchn_steps(1, win, why, reason, lastdun, state),
            impossible_printer(state));
    }
    if (why > 0 || !in_endgame_level(state.u?.uz, state)) {
        await finish_steps(
            traverse_mapseenchn_steps(0, win, why, reason, lastdun, state),
            impossible_printer(state));
    }

    state._captureMenuItems?.(win.items);
    const selected = await select_menu(state, {
        items: win.items,
        how: why !== -1 ? PICK_NONE : PICK_ONE,
        cancelValue: null,
    });
    if (selected !== null && selected !== undefined) {
        const ledger = selected - 1;
        const lev = {
            dnum: ledger_to_dnum(ledger, state),
            dlevel: ledger_to_dlev(ledger, state),
        };
        await query_annotation(lev, state);
    }
}

// C ref: dungeon.c traverse_mapseenchn() (3344-3363). `lastdun` is an
// out-parameter in C; the object wrapper preserves that update between the
// endgame and ordinary-dungeon traversals. A step generator, because
// print_mapseen()'s builds_up() reports a dungeon -1 level through
// impossible(), which show_overview() prints where C prints it.
export function* traverse_mapseenchn_steps(
    viewendgame, win, why, reason, lastdun, state = game,
) {
    const marker = typeof lastdun === 'object' ? lastdun : { value: lastdun };
    for (const mptr of state.svm?.mapseenchn ?? []) {
        if (Boolean(viewendgame) !== in_endgame_level(mptr.lev, state))
            continue;
        if (why !== 0 || interest_mapseen(mptr, state)) {
            const showheader = mptr.lev.dnum !== marker.value;
            yield* print_mapseen_steps(win, mptr, why, reason, showheader, state);
            marker.value = mptr.lev.dnum;
        }
    }
    return marker.value;
}

// C ref: dungeon.c seen_string() (3365-3382). Counts are packed into four
// values by mapseen data, and the article for one object follows C's vowels
// table exactly.
export function seen_string(x, obj = '') {
    switch (x) {
    case 0: return 'no';
    case 1: return 'aeiouAEIOU'.includes(obj[0] ?? '') ? 'an' : 'a';
    case 2: return 'some';
    case 3: return 'many';
    default: return '(unknown)';
    }
}

// C ref: dungeon.c br_string2() (3385-3405). The quest portal is reported as
// sealed after expulsion even though its branch type remains a portal.
export function br_string2(br, state = game) {
    const closedPortal = br?.end2?.dnum === state.quest_dnum
        && state.u?.uevent?.qexpelled;
    switch (br?.type) {
    case BR_PORTAL: return closedPortal ? 'Sealed portal' : 'Portal';
    case BR_NO_END1: return 'Connection';
    case BR_NO_END2: return br.end1_up
        ? 'One way stairs up' : 'One way stairs down';
    case BR_STAIR: return br.end1_up ? 'Stairs up' : 'Stairs down';
    default: return '(unknown)';
    }
}

// C ref: dungeon.c shop_string() (3439-3457). rtype is the room type, so its
// shop-table index is offset by SHOPBASE; SHOPBASE-1 denotes an unattended
// shop.
export function shop_string(rtype) {
    const shoptype = rtype - SHOPBASE;
    if (shoptype < 0) return 'untended shop';
    const shop = SHTYPES[shoptype];
    return shop?.annotation || shop?.name || 'shop?';
}

// C ref: dungeon.c tunesuffix() (3459-3475). The C output buffer is returned
// as a string here; callers still append it only when the Castle tune is both
// remembered and heard.
export function tunesuffix(mptr, state = game) {
    if (!mptr?.flags?.castletune || !state.u?.uevent?.uheard_tune)
        return '';
    const notes = state.u.uevent.uheard_tune === 2
        ? `notes "${state.svt?.tune ?? state.tune ?? ''}"`
        : '5-note tune';
    return ` (play ${notes} to open or close drawbridge)`;
}

function cemeteryEntries(value) {
    if (Array.isArray(value)) return value;
    const entries = [];
    for (let current = value; current; current = current.next)
        entries.push(current);
    return entries;
}

function appendInterest(items, feature) {
    items.push({ text: feature });
}

// C ref: dungeon.c print_mapseen() (3516-3734). All display-only rows are
// collected as menu lines; level rows carry a value only for the m-prefixed
// selectable overview, which matches C's zeroany handling for other modes.
// print_mapseen() is the synchronous form, for tests; show_overview() drives
// print_mapseen_steps() through traverse_mapseenchn_steps().
export function print_mapseen(
    win, mptr, final, how, printdun, state = game,
) {
    return finish_steps(
        print_mapseen_steps(win, mptr, final, how, printdun, state),
        sync_impossible, state);
}

export function* print_mapseen_steps(
    win, mptr, final, how, printdun, state = game,
) {
    const items = menu_items(win);
    const dnum = mptr.lev.dnum;
    const dungeon = dungeon_at(dnum, state);
    if (!dungeon)
        throw new Error(`print_mapseen: unknown dungeon ${dnum}`);
    const depthstart = dnum === state.quest_dnum
        || dnum === state.knox_level?.dnum
        ? 1 : dungeon.depth_start;

    if (printdun) {
        let header;
        const reached = Math.trunc(dungeon.dunlev_ureached ?? 0);
        // API.md, "`definition.displayName`": #overview's branch title.
        const dname = dungeon_display_name(mptr.lev.dnum, state);
        if (reached === dungeon.entry_lev || in_endgame_level(mptr.lev, state)) {
            header = `${dname}:`;
        } else if (yield* builds_up_steps(mptr.lev, state)) {
            header = `${dname}: levels ${depthstart
                + dungeon.entry_lev - 1} up to ${depthstart + reached - 1}`;
        } else {
            header = `${dname}: levels ${depthstart} to `
                + `${depthstart + reached - 1}`;
        }
        items.push(add_menu_heading(header, state));
    }

    const levelNumber = depthstart + mptr.lev.dlevel - 1;
    const levelName = in_endgame_level(mptr.lev, state)
        ? endgamelevelname(levelNumber) : `Level ${levelNumber}`;
    let levelText = `${final !== -1 ? '   ' : ''}${levelName}:`;
    if (state.wizard) {
        const slev = Is_special(mptr.lev, state);
        // API.md, `level.displayName`: it labels a branch level here too.
        if (slev) levelText += ` [${special_level_label(slev.proto, state)}]`;
    }
    if (mptr.custom) levelText += ` "${mptr.custom}"`;
    if (on_level(state.u?.uz, mptr.lev)) {
        const here = final <= 0 || (final === 1 && how === ASCENDED)
            ? 'are' : (final === 1 && how === ESCAPED) ? 'left from' : 'were';
        levelText += ` <- You ${here} here.`;
    }
    if (final === -1) {
        items.push({
            value: ledger_no(mptr.lev, state) + 1,
            label: levelText,
        });
    } else {
        items.push({ text: levelText });
    }

    const flags = mptr.flags ?? {};
    const feat = mptr.feat ?? {};
    if (flags.forgot) return;

    const featureCount = feat.nfount || feat.nsink || feat.nthrone
        || feat.naltar || feat.ngrave || feat.ntree || feat.nshop
        || feat.ntemple;
    if (featureCount) {
        let buf = '';
        let i = 0;
        const comma = () => (i++ > 0 ? ', ' : '      ');
        const addN = (name, count) => {
            if (count) buf += `${comma()}${seen_string(count, name)} ${name}${plur(count)}`;
        };
        const add2 = (name, count, name2, count2) => {
            if (count && count2) {
                buf += `${comma()}${seen_string(count, name)} ${name}${plur(count)}`
                    + ` and ${seen_string(count2, name2)} ${name2}${plur(count2)}`;
            } else if (count) addN(name, count);
            else if (count2) addN(name2, count2);
        };
        if (feat.nshop > 0) {
            if (feat.nshop > 1) addN('shop', feat.nshop);
            else buf += `${comma()}${an(shop_string(feat.shoptype))}`;
        }
        if (feat.naltar > 0 || feat.ntemple > 0) {
            add2('temple', feat.ntemple, 'altar', feat.naltar);
            const atmp = feat.msalign === 3 ? 4 : feat.msalign;
            if (Amask2align(atmp) === state.u?.ualign?.type)
                buf += ` to ${align_gname(state.u.ualign.type, state)}`;
        }
        addN('throne', feat.nthrone);
        addN('fountain', feat.nfount);
        addN('sink', feat.nsink);
        addN('grave', feat.ngrave);
        addN('tree', feat.ntree);
        if (buf) {
            buf = buf.slice(0, 6) + highc(buf[6]) + buf.slice(7) + '.';
            appendInterest(items, buf);
        }
    }

    let annotation = '';
    if (flags.oracle) annotation = '      Oracle of Delphi.';
    else if (in_sokoban_level(mptr.lev, state))
        annotation = `      ${sokoban_level_solved(mptr, state) ? 'Solved' : 'Unsolved'}.`;
    else if (flags.bigroom) annotation = '      A very big room.';
    else if (flags.roguelevel) annotation = '      A primitive area.';
    else if (on_level(mptr.lev, state.qstart_level)) {
        annotation = `      Home${flags.notreachable ? ' (no way back...)' : ''}.`;
        if (state.u?.uevent?.qcompleted)
            annotation = `      Completed quest for ${ldrname(state)}.`;
        else if (flags.questing)
            annotation = `      Given quest by ${ldrname(state)}.`;
    } else if (flags.ludios) annotation = '      Fort Ludios.';
    else if (flags.castle)
        annotation = `      The castle${tunesuffix(mptr, state)}.`;
    else if (flags.valley) annotation = '      Valley of the Dead.';
    else if (flags.vibrating_square)
        annotation = "      Gateway to Moloch's Sanctum.";
    else if (flags.msanctum) annotation = "      Moloch's Sanctum.";
    if (annotation) appendInterest(items, annotation);
    if (flags.quest_summons)
        appendInterest(items, `      Summoned by ${ldrname(state)}.`);

    if (mptr.br) {
        let branchText = `      ${br_string2(mptr.br, state)} to `
            + `${dungeon_display_name(mptr.br.end2.dnum, state)}`;
        if (mptr.br.end1_up && !in_endgame_level(mptr.br.end2, state))
            branchText += `, level ${depth(mptr.br.end2, state)}`;
        appendInterest(items, `${branchText}.`);
    }

    if (mptr.final_resting_place || final > 0) {
        const entries = cemeteryEntries(mptr.final_resting_place);
        const diedHere = final === 2 && on_level(state.u?.uz, mptr.lev);
        let knownCount = diedHere ? 1 : 0;
        for (const entry of entries) {
            if (entry.bonesknown || state.wizard || final > 0) ++knownCount;
        }
        if (knownCount) {
            appendInterest(items, '      Final resting place for');
            if (diedHere) {
                let killer = formatkiller(how, true, state, BUFSZ)
                    .replaceAll(' himself', ' yourself')
                    .replaceAll(' herself', ' yourself')
                    .replaceAll(' his ', ' your ')
                    .replaceAll(' her ', ' your ');
                appendInterest(items, `         you, ${killer}${--knownCount ? ',' : '.'}`);
            }
            for (const entry of entries) {
                if (entry.bonesknown || state.wizard || final > 0)
                    appendInterest(items, `         ${entry.who}, ${entry.how}`
                        + `${--knownCount ? ',' : '.'}`);
            }
        }
    }
}

// C ref: dungeon.c query_annotation() (2499-2567).
// Asks the player to annotate a dungeon level. When lev is null, uses the
// current level. The selected-level path temporarily assigns u.uz while
// describing the level, then restores it before rewriting the prompt text.
// EDIT_GETLIN is disabled in upstream config.h, so the #else branch applies.
async function query_annotation(lev, state = game) {
    const mptr = find_mapseen(lev ?? state.u.uz, state);
    if (!mptr) return;

    let nbuf;
    if (mptr.custom) {
        // #else branch of EDIT_GETLIN: existing annotation triggers
        // "Replace annotation" prompt.
        // "%.30s%s" with strlen(custom) > 30: both count bytes.
        const truncated = textBytes(mptr.custom).length > 30
            ? truncateByteString(mptr.custom, 30) + '...'
            : mptr.custom;
        nbuf = await getlin(
            `Replace annotation "${truncated}" with?`, state,
        );
    } else {
        // No existing annotation. The lev==null / on_level branch applies
        // for the current level; other selected levels use describe_level().
        let lbuf;
        if (!lev || on_level(state.u.uz, lev)) {
            lbuf = 'this dungeon level';
        } else {
            const dflgs = lev.dnum === state.u.uz.dnum ? 0 : 2;
            const saveUz = state.u.uz;
            state.u.uz = { ...lev };
            lbuf = describe_level(dflgs, state);
            state.u.uz = saveUz;
            lbuf = trimspaces(strsubst(lbuf, 'Dlvl:', 'level '));
        }
        nbuf = await getlin(
            `What do you want to call ${lbuf}?`, state,
        );
    }

    // Empty input or ESC means don't add or change annotation.
    if (!nbuf || nbuf[0] === '\x1b') return;
    // Strip leading and trailing spaces, compress consecutive spaces.
    nbuf = mungspaces(nbuf);

    // Discard old annotation, if any.
    if (mptr.custom) {
        mptr.custom = null;
        mptr.custom_lth = 0;
    }
    // Add new annotation, unless it's all spaces (empty after mungspaces).
    if (nbuf && nbuf !== ' ') {
        mptr.custom = nbuf;
        // custom_lth = strlen(custom), a byte count without the '\0'; two
        // typed keys that form one UTF-8 character count as two.
        mptr.custom_lth = textBytes(mptr.custom).length;
    }
}

// C ref: dungeon.c donamelevel() (2571-2577).
// #annotate command -- add a custom name to the current level.
// The m-prefixed branch delegates to dooverview(), as in dungeon.c.
export async function donamelevel(state = game) {
    if (state.iflags?.menu_requested) {
        return dooverview(state);
    }
    await query_annotation(null, state);
    return ECMD_OK;
}

// C ref: dungeon.c free_exclusions() (2581-2593). mklev.c
// clear_level_structures() calls it, both before a new level is made and when
// save.c savelev() releases the level being left.
export function free_exclusions(state = game) {
    state.exclusion_zones = null;
}

// C ref: dungeon.c save_exclusions() (2595-2614). savelev() writes the
// current level's zones head to tail; the returned array is this port's
// record of them in the level snapshot. The list itself is not freed here.
export function save_exclusions(state = game) {
    const saved = [];
    for (let ez = state.exclusion_zones ?? null; ez; ez = ez.next) {
        const { zonetype, lx, ly, hx, hy } = ez;
        saved.push({ zonetype, lx, ly, hx, hy });
    }
    return saved;
}

// C ref: dungeon.c load_exclusions() (2652-2681). getlev() pushes each saved
// zone onto the head of sve.exclusion_zones, and f08b2abe then reverses the
// chain once, so the restored list keeps the order it was saved in.
export function load_exclusions(saved, state = game) {
    rest_push_each(saved ?? [], ({ zonetype, lx, ly, hx, hy }) => {
        state.exclusion_zones = {
            zonetype, lx, ly, hx, hy, next: state.exclusion_zones ?? null,
        };
    });
    let reversed = null;
    for (let zone = state.exclusion_zones ?? null; zone;) {
        const next = zone.next;
        zone.next = reversed;
        reversed = zone;
        zone = next;
    }
    state.exclusion_zones = reversed;
}

// C ref: dungeon.c find_mapseen() (2638-2649).
export function find_mapseen(lev, state = game) {
    return state.svm?.mapseenchn?.find((entry) => on_level(entry.lev, lev))
        ?? null;
}

// C ref: dungeon.c remdun_mapseen() (2807-2826). C retains the overview
// nodes, marking every level in one dungeon unreachable so #overview ignores
// them while end-of-game disclosure can still include their history.
export function remdun_mapseen(dnum, state = game) {
    for (const mapseen of state.svm?.mapseenchn ?? []) {
        if (mapseen.lev?.dnum !== dnum) continue;
        mapseen.flags ??= {};
        mapseen.flags.notreachable = 1;
    }
}

// C ref: dungeon.c recbranch_mapseen() (2446-2473). A staircase, portal, or
// fall can cross a dungeon boundary without proving that the transition used
// the branch recorded in the source topology. Remember only a matching
// forward branch on the level being left; reverse travel and non-branch
// transitions leave the overview unchanged. A forward branch from a level
// with no overview record, or a second branch on one level, is reported
// through impossible(); `env.impossible` replaces pline.c impossible().
export async function recbranch_mapseen(source, dest, state = game, env = {}) {
    if (!source || !dest || source.dnum === dest.dnum) return;

    let branch = state.svb?.branches ?? null;
    for (; branch; branch = branch.next) {
        if (on_level(source, branch.end1)
            && on_level(dest, branch.end2)) {
            break;
        }
        if (on_level(source, branch.end2)
            && on_level(dest, branch.end1)) {
            return;
        }
    }

    /* branch not found, so not a real branch. */
    if (!branch) return;

    const report = env.impossible ?? ((text) => impossible(text, state));
    const mapseen = find_mapseen(source, state);
    if (mapseen) {
        if (mapseen.br && branch !== mapseen.br)
            await report('Two branches on the same level?');
        mapseen.br = branch;
    } else {
        await report(`Can't note branch for unseen level (${source.dnum}, `
            + `${source.dlevel})`);
    }
}

// C ref: dungeon.c get_annotation() (2478-2485). Return the custom name for
// a remembered level without creating a mapseen record when none exists.
export function get_annotation(lev, state = game) {
    const mptr = find_mapseen(lev, state);
    return mptr ? mptr.custom : null;
}

// C ref: dungeon.c print_level_annotation() (2488-2495). This is called from
// do.c goto_level() after the destination level has been assigned and its
// monsters noticed, but before special-room arrival messages.
export async function print_level_annotation(state = game) {
    const annotation = get_annotation(state.u.uz, state);
    if (annotation !== null && annotation !== undefined)
        await ttyPline(`You remember this level as ${annotation}.`, state);
}

// C ref: dungeon.c find_mapseen_by_str() (2651-2663).
function find_mapseen_by_str(value, state = game) {
    const folded = lcase(value);
    return state.svm?.mapseenchn?.find(
        (entry) => entry.custom != null && lcase(entry.custom) === folded,
    ) ?? null;
}

// C ref: dungeon.c rm_mapseen() (2665-2691). Remove the first overview node
// for this bookkeeping ledger number. The C linked-list node owns its custom
// annotation and final-resting-place chain; unlinking the JS array entry lets
// the node and those nested values be reclaimed together.
export function rm_mapseen(ledgerNumber, state = game) {
    const mapseen = state.svm?.mapseenchn;
    if (!mapseen) return;

    for (let index = 0; index < mapseen.length; index += 1) {
        const entry = mapseen[index];
        const entryLedger = dungeon_at(entry.lev.dnum, state).ledger_start
            + entry.lev.dlevel;
        if (entryLedger !== ledgerNumber) continue;

        mapseen.splice(index, 1);
        return;
    }
}

// C ref: dungeon.c save_mapseen() (2694-2717) and load_mapseen() (2721-2731)
// share this walk of svb.branches. It stops at the first branch `stop`
// accepts. When none does, curr is null and brindx is the number of
// branches, so a mapseen with no branch saves that count and loads as null.
function walk_branches(stop, state) {
    let brindx = 0;
    let curr = state.svb?.branches ?? null;
    for (; curr; curr = curr.next, ++brindx)
        if (stop(curr, brindx)) break;
    return { curr, brindx };
}

// C ref: dungeon.c save_mapseen() (2694-2717). C writes mptr->br as its
// position in svb.branches, not the branch itself, so that load_mapseen()
// can point the restored node at the restored branch. Every other field is
// saved by value.
export function save_mapseen(mptr, state) {
    const { br, ...fields } = mptr;
    const { brindx } = walk_branches((curr) => curr === br, state);
    return { branch_index: brindx, ...fields };
}

// C ref: dungeon.c load_mapseen() (2721-2760). The caller restores
// svb.branches first, as restore_dungeon() does, so that `br` is one of the
// restored branches and recbranch_mapseen()'s identity check holds.
export function load_mapseen(saved, state) {
    const { branch_index: branchnum, ...fields } = saved;
    const { curr } = walk_branches(
        (_curr, brindx) => brindx === branchnum, state);
    return { br: curr, ...fields };
}

// C ref: dungeon.c init_mapseen() (2834-2872). An array represents C's linked
// list while preserving its sorted dungeon-and-level order.
export function init_mapseen(lev, state = game) {
    state.svm ??= {};
    state.svm.mapseenchn ??= [];
    const entry = {
        br: null,
        lev: { dnum: lev.dnum, dlevel: lev.dlevel },
        feat: emptyMapseenFeat(),
        flags: emptyMapseenFlags(),
        custom: null,
        custom_lth: 0,
        msrooms: Array.from(
            { length: (MAXNROFROOMS + 1) * 2 },
            () => ({ seen: 0, untended: 0 }),
        ),
        final_resting_place: null,
    };
    const after = state.svm.mapseenchn.findIndex((candidate) =>
        candidate.lev.dnum > entry.lev.dnum
        || (candidate.lev.dnum === entry.lev.dnum
            && candidate.lev.dlevel > entry.lev.dlevel));
    if (after < 0) state.svm.mapseenchn.push(entry);
    else state.svm.mapseenchn.splice(after, 0, entry);

    /* svl.lastseentyp[][] is reused for each level, so get rid of
       previous level's data */
    state.lastseentyp = new_lastseentyp_grid();
    return entry;
}

function incrementMapseenFeature(feat, key) {
    if (feat[key] < 3) feat[key] += 1;
}

// C ref: dungeon.c count_feat_lastseentyp() (2948-3070). Counts one
// remembered location into the current level's mapseen features. C's
// `#if 0` arms for ice, water and lava are not compiled.
function count_feat_lastseentyp(mapseen, x, y, state) {
    switch (lastseentyp_grid(state)[x][y]) {
    case TREE:
        incrementMapseenFeature(mapseen.feat, 'ntree');
        break;
    case FOUNTAIN:
        incrementMapseenFeature(mapseen.feat, 'nfount');
        break;
    case THRONE:
        incrementMapseenFeature(mapseen.feat, 'nthrone');
        break;
    case SINK:
        incrementMapseenFeature(mapseen.feat, 'nsink');
        break;
    case GRAVE:
        incrementMapseenFeature(mapseen.feat, 'ngrave');
        break;
    case ALTAR: {
        const location = state.level.at(x, y);
        const mask = altarmask_at(x, y, state);
        const astral = on_level(state.u?.uz, state.astral_level);
        const alignment = astral && (location?.seenv & SVALL) !== SVALL
            ? MSA_NONE
            : (mask & AM_MASK) === 4 ? 3 : mask & AM_MASK;
        if (!mapseen.feat.naltar) mapseen.feat.msalign = alignment;
        else if (mapseen.feat.msalign !== alignment)
            mapseen.feat.msalign = MSA_NONE;
        incrementMapseenFeature(mapseen.feat, 'naltar');
        break;
    }
    // The Castle and Fort Ludios are annotated once their main entrance has
    // been seen or mapped: a drawbridge part on the Castle, or a door four
    // columns from a throne in the Fort, to its right unless the level was
    // flipped.
    case DOOR:
        if (on_level(state.u?.uz, state.knox_level)) {
            // The throne is on the door's row or one row above or below,
            // and need not have been seen yet.
            for (let ty = y - 1; ty <= y + 1; ++ty) {
                if ([x - 4, x + 4].some((tx) => isok(tx, ty)
                    && state.level.at(tx, ty)?.typ === THRONE)) {
                    mapseen.flags.ludios = 1;
                    break;
                }
            }
            break;
        }
        if (is_drawbridge_wall(x, y, state) < 0)
            break;
        // FALLTHROUGH: the open portcullis of a lowered drawbridge.
    case DBWALL:
    case DRAWBRIDGE_DOWN:
        if (on_level(state.u?.uz, state.stronghold_level)) {
            mapseen.flags.castle = 1;
            mapseen.flags.castletune = 1;
        }
        break;
    default:
        break;
    }
}

// C stores top-level rooms and subrooms in one contiguous rooms[] allocation.
// JS keeps subrooms under their persisted parent room, but retains C's
// roomnoidx values. Resolve that conceptual index through the parent graph so
// mapseen's equally source-sized msrooms[] array reads either half correctly.
// This is the port's one reading of C's svr.rooms[index] for an index that
// may name a subroom; scripts/room-index-lookup.test.mjs fails when other
// code indexes level.rooms with a room number.
export function mapseen_room(roomIndex, state) {
    const rooms = state.level?.rooms ?? [];
    const direct = rooms[roomIndex];
    if (direct && (direct.roomnoidx ?? roomIndex) === roomIndex)
        return direct;

    const findSubroom = (room) => {
        for (let index = 0;
            index < (room?.nsubrooms ?? room?.sbrooms?.length ?? 0);
            ++index) {
            const subroom = room.sbrooms?.[index];
            if (!subroom) continue;
            if (subroom.roomnoidx === roomIndex) return subroom;
            const nested = findSubroom(subroom);
            if (nested) return nested;
        }
        return null;
    };
    for (const room of rooms) {
        const subroom = findSubroom(room);
        if (subroom) return subroom;
    }
    // C indexes svr.rooms[] directly, so a subroom slot that no parent links
    // to still reads as the record held there. mkroom.c rest_room() (875-886)
    // leaves one such slot after a subroom that has its own subroom: the
    // level's map still names it, and C reads a zero record from it.
    const slot = roomIndex - (MAXNROFROOMS + 1);
    return slot >= 0 ? state.subrooms?.[slot] ?? null : null;
}

// C ref: mkroom.h ROOM_INDEX(x), ((x) - svr.rooms): the slot a room occupies
// in C's one rooms[] allocation, and mapseen_room()'s inverse. C's own
// roomnoidx field goes stale once sort_rooms() reorders the top-level rooms
// (mklev.c 210-228 reads it but never rewrites it); the port's roomnoidx is
// that slot instead. mklev.js add_room() and add_subroom() set it when they
// place a room, sort_rooms() rewrites it after sorting, and mkroom.js
// rest_room() sets it for each restored subroom slot. A subroom's slot is
// MAXNROFROOMS + 1 + its gs.subrooms[] index, which level.rooms.indexOf()
// cannot give. scripts/room-index-lookup.test.mjs fails when other code
// recomputes a room's slot.
export function ROOM_INDEX(croom) {
    if (!Number.isInteger(croom?.roomnoidx))
        throw new TypeError('ROOM_INDEX requires a placed room');
    return croom.roomnoidx;
}

// C ref: dungeon.c recalc_mapseen() (3073-3261). Rebuilds the current level's
// overview summary from the rooms the hero has seen and the remembered
// terrain, then refreshes the automatic special-level annotations and the
// known bones records.
export function recalc_mapseen(state = game) {
    const u = state.u;
    const mapseen = find_mapseen(u?.uz, state);
    if (!mapseen) return;

    mapseen.feat = emptyMapseenFeat();
    // Reset most flags; some level-specific ones keep their values.
    if (mapseen.flags.notreachable) {
        mapseen.flags.notreachable = 0;
        // Returning to a quest that ejection made unreachable revives the
        // annotation data for every quest level, not only this one.
        if (u.uz.dnum === state.quest_dnum) {
            for (const other of state.svm.mapseenchn) {
                if (other.lev.dnum === mapseen.lev.dnum)
                    other.flags.notreachable = 0;
            }
        }
    }
    mapseen.flags.knownbones = 0;
    mapseen.flags.sokosolved = in_sokoban_level(u.uz, state)
        && !state.level?.flags?.sokoban_rules ? 1 : 0;
    // On a module's branch level, the level's completionState (API.md).
    mapseen.flags.sokosolved = sokoban_level_solved(mapseen, state) ? 1 : 0;
    // flags.bigroom keeps its previous value while the hero cannot see.
    if (!Blind(state.u))
        mapseen.flags.bigroom = on_level(u.uz, state.bigroom_level) ? 1 : 0;
    else if (mapseen.flags.forgot)
        mapseen.flags.bigroom = 0;
    mapseen.flags.roguelevel = on_level(u.uz, state.rogue_level) ? 1 : 0;
    mapseen.flags.oracle = 0; // recalculated during room traversal below
    mapseen.flags.castletune = 0;
    // flags.castle keeps its previous value.
    mapseen.flags.forgot = 0;
    // flags.quest_summons is disabled once the quest is finished.
    const questStatus = state.svq?.quest_status ?? {};
    mapseen.flags.quest_summons = at_dgn_entrance('The Quest', state)
        && u.uevent?.qcalled
        && !(u.uevent.qcompleted || u.uevent.qexpelled
            || questStatus.leader_is_dead) ? 1 : 0;
    mapseen.flags.questing = on_level(u.uz, state.qstart_level)
        && questStatus.got_quest ? 1 : 0;
    // flags.msanctum, .valley, and .vibrating_square are handled below.

    // Track the rooms the hero is in.
    for (const uroom of u.urooms ?? []) {
        if (!uroom) break;
        const ridx = uroom - ROOMOFFSET;
        const room = mapseen_room(ridx, state);
        mapseen.msrooms[ridx].seen = 1;
        let untended = 0;
        if (room.rtype >= SHOPBASE) {
            const shopkeeper = shop_keeper(uroom, state);
            untended = !shopkeeper || !inhishop(shopkeeper, state) ? 1 : 0;
        } else if (room.rtype === TEMPLE) {
            const priest = findpriest(uroom, state);
            untended = !priest || !inhistemple(priest, state) ? 1 : 0;
        }
        mapseen.msrooms[ridx].untended = untended;
    }

    // Recalculate room knowledge: for now, just shops and temples.
    for (let roomIndex = 0; roomIndex < mapseen.msrooms.length; ++roomIndex) {
        if (!mapseen.msrooms[roomIndex].seen) continue;
        const room = mapseen_room(roomIndex, state);
        if (!room) continue;
        if (room.rtype >= SHOPBASE) {
            if (mapseen.msrooms[roomIndex].untended)
                mapseen.feat.shoptype = SHOPBASE - 1;
            else if (!mapseen.feat.nshop)
                mapseen.feat.shoptype = room.rtype;
            else if (mapseen.feat.shoptype !== room.rtype)
                mapseen.feat.shoptype = 0;
            incrementMapseenFeature(mapseen.feat, 'nshop');
        } else if (room.rtype === TEMPLE) {
            incrementMapseenFeature(mapseen.feat, 'ntemple');
        } else if (room.orig_rtype === DELPHI) {
            mapseen.flags.oracle = 1;
        }
    }

    // Record the hero's own square when it can be felt (not levitating).
    if (!Levitation(state.u))
        update_lastseentyp(u.ux, u.uy, state);
    for (let x = 1; x < COLNO; ++x) {
        for (let y = 0; y < ROWNO; ++y)
            count_feat_lastseentyp(mapseen, x, y, state);
    }

    // The Valley and Moloch's Sanctum are normally annotated on entering
    // their attended temple; the priest may already be dead, so a mapped
    // altar also adds the annotation.
    if (on_level(u.uz, state.valley_level)) {
        // Do not clear the annotation when the altar is gone.
        if (mapseen.feat.naltar > 0)
            mapseen.flags.valley = 1;
    } else if (on_level(u.uz, state.sanctum_level)) {
        if (mapseen.feat.naltar > 0)
            mapseen.flags.msanctum = 1;
        if (mapseen.flags.msanctum) {
            const invocationLevel = {
                dnum: u.uz.dnum,
                dlevel: u.uz.dlevel - 1,
            };
            const other = find_mapseen(invocationLevel, state);
            if (other) other.flags.vibrating_square = 0;
        }
    } else if (Invocation_lev(u.uz, state)) {
        // Annotate the vibrating square's level once its trap is seen, or
        // once the trap is gone (the invocation has happened), unless the
        // Sanctum already carries its own annotation.
        const trap = (state.level?.traps ?? []).find(
            (candidate) => candidate.ttyp === VIBRATING_SQUARE,
        );
        if (trap) {
            mapseen.flags.vibrating_square = trap.tseen ? 1 : 0;
        } else {
            const sanctum = find_mapseen(state.sanctum_level, state);
            mapseen.flags.vibrating_square = !sanctum
                || !sanctum.flags.msanctum ? 1 : 0;
        }
    }

    // Clone the level's bones records so the overview does not depend on
    // this level staying in memory.
    if (state.level?.bonesinfo && !mapseen.final_resting_place) {
        let head = null;
        let tail = null;
        for (let bp = state.level.bonesinfo; bp; bp = bp.next) {
            const copy = { ...bp, next: null };
            if (tail) tail.next = copy;
            else head = copy;
            tail = copy;
        }
        mapseen.final_resting_place = head;
    }
    // A past hero's death becomes known once the current hero has seen the
    // map location where it happened.
    for (let bp = mapseen.final_resting_place; bp; bp = bp.next) {
        if (lastseentyp_grid(state)[bp.frpx]?.[bp.frpy]) {
            bp.bonesknown = true;
            mapseen.flags.knownbones = 1;
        }
    }
}

// C ref: dungeon.c mapseen_temple() (3263-3277). The Valley and Sanctum get
// their automatic annotation once their temple is entered. C ignores the
// priest argument.
export function mapseen_temple(_priest, state = game) {
    const mptr = find_mapseen(state.u?.uz, state);
    if (!mptr) return;
    if (on_level(state.u.uz, state.valley_level))
        mptr.flags.valley = 1;
    else if (on_level(state.u.uz, state.sanctum_level))
        mptr.flags.msanctum = 1;
}

// C ref: dungeon.c room_discovered() (3282-3290).
export function room_discovered(roomno, state = game) {
    const mapseen = find_mapseen(state.u?.uz, state);
    const room = mapseen?.msrooms?.[roomno];
    if (room && !room.seen) {
        room.seen = 1;
        recalc_mapseen(state);
    }
}

// C ref: dungeon.c update_mapseen_for() (2942-2947).
export function update_mapseen_for(x, y, state = game) {
    recalc_mapseen(state);
    return lastseentyp_grid(state)[x]?.[y] ?? STONE;
}

// C ref: dungeon.c induced_align(). Special-level and dungeon alignment masks
// each get their own short-circuiting percentage check before the fallback.
export function induced_align(pct, state = game, random = rn2) {
    const current = state.u?.uz;
    const special = (state.specialLevels ?? []).find(
        (level) => on_level(level.dlevel, current),
    );
    const specialAlignment = special?.flags?.align ?? 0;
    if (specialAlignment && random(100) < pct) return specialAlignment;

    const dungeonAlignment = dungeon_at(current?.dnum, state)?.flags?.align ?? 0;
    if (dungeonAlignment && random(100) < pct) return dungeonAlignment;

    return Align2amask(random(3) - 1);
}

const DUNGEON_NUMBERS = [
    ['quest_dnum', 'The Quest'],
    ['sokoban_dnum', 'Sokoban'],
    ['mines_dnum', 'The Gnomish Mines'],
    ['tower_dnum', "Vlad's Tower"],
    ['tutorial_dnum', 'The Tutorial'],
];

// C refs: dungeon.h level and dungeon-number macros (for example,
// #define qlocate_level (svd.dungeon_topology.d_qlocate_level)). Each macro
// names a field of svd.dungeon_topology, so JavaScript's state.<macro> alias
// must be that topology field. fixup_level_locations() builds the topology for
// a new game; dungeon.c restore_dungeon() reads it whole from the save file
// (Sfi_dgn_topology) without recomputing it, so dorecover() reaches this
// with the saved object.
export function set_dungeon_topology(state, topology) {
    for (const [, target] of LEVEL_MAP)
        state[target] = topology[`d_${target}`];
    for (const [target] of DUNGEON_NUMBERS)
        state[target] = topology[`d_${target}`];
    state.dungeon_topology = topology;
}

export function fixup_level_locations(state, roleFilecode) {
    const topology = {};
    // An optional level that is absent keeps its zeroed topology field.
    for (const [, target] of LEVEL_MAP)
        topology[`d_${target}`] = { dnum: 0, dlevel: 0 };

    for (const [name, target] of LEVEL_MAP) {
        // An enabled Sokoban replacement's top level takes soko1's role as
        // sokoend_level (phase2/extensions/API.md, "The rewritten entry").
        const top = name === 'soko1' ? extension_branch_definition(state)?.levels.at(-1)?.id : null;
        const special = find_level(top ?? name, state);
        if (!special)
            continue;

        const location = { ...special.dlevel };
        topology[`d_${target}`] = location;
        if (name.startsWith('x-')) {
            special.proto = `${roleFilecode}${name.slice(1)}`;
        } else if (target === 'knox_level') {
            const branch = state.branches.find(
                (candidate) => on_level(candidate.end2, location),
            );
            if (branch) {
                branch.end1.dnum = state.n_dgns;
                insert_branch(branch, true, state);
            }
        }
    }

    for (const [target, name] of DUNGEON_NUMBERS)
        topology[`d_${target}`] = dname_to_dnum(name, state);

    const dummy = find_level('dummy', state);
    if (dummy) {
        const dungeon = dungeon_at(dummy.dlevel.dnum, state);
        if (dungeon.num_dunlevs > 1 - dungeon.depth_start)
            --dungeon.depth_start;
    }
    set_dungeon_topology(state, topology);
}

function init_private_lua(random, state) {
    nhlL_newstate(state);
    // C ref: nhlua.c nhl_init() loads nhlib.lua before dungeon.lua. The
    // private state's global align table is shuffled even though dungeon.lua
    // does not use the resulting order, then that Lua state is discarded.
    const align = ['law', 'neutral', 'chaos'];
    for (let index = align.length; index > 1; --index) {
        const selected = random(index);
        [align[index - 1], align[selected]] = [align[selected], align[index - 1]];
    }
}

// Initialize all dungeon, special-level, branch, ledger, depth, and topology
// state. The caller must run role_init first so the quest filecode is known.
export function init_dungeons(
    state = game,
    random = rn2,
    {
        wizard = Boolean(state.flags?.debug),
        roleFilecode = state.urole?.filecode,
    } = {},
) {
    if (typeof roleFilecode !== 'string' || roleFilecode.length === 0) {
        panic('init_dungeons requires state.urole.filecode from role_init');
    }

    // dungeon.c:1247-1248, after dungeon.lua is loaded.
    if (state.iflags?.window_inited) tty_clear_map_window(state);

    init_private_lua(random, state);

    const pd = {
        tmpdungeon: [],
        tmplevel: [],
        final_lev: [],
        tmpbranch: [],
        start: 0,
        n_levs: 0,
        n_brs: 0,
        branch_id: 0,
    };
    state.dungeons = [];
    state.specialLevels = [];
    state.sp_levchn = null;
    state.branches = [];
    state.n_dgns = DUNGEON_DATA.length;

    if (state.n_dgns >= MAXDUNGEON)
        panic('init_dungeons: too many dungeons');

    let dngidx = 0;
    let initializedLevelCount = 0;
    // An enabled extension's branch replaces Sokoban's entry
    // (phase2/extensions/API.md, "Replacing Sokoban during dungeon setup").
    for (const rawDungeon of extension_dungeon_data(DUNGEON_DATA, state)) {
        if (!init_dungeon_dungeons(
            rawDungeon,
            pd,
            dngidx,
            state,
            wizard,
            random,
        )) {
            --state.n_dgns;
            continue;
        }

        for (; initializedLevelCount < pd.n_levs; ++initializedLevelCount) {
            init_level(
                dngidx,
                initializedLevelCount,
                pd,
                wizard,
                random,
            );
        }
        if (!place_level(pd.start, pd, state, random))
            panic("init_dungeon:  couldn't place levels");
        for (; pd.start < pd.n_levs; ++pd.start) {
            if (pd.final_lev[pd.start])
                add_level(pd.final_lev[pd.start], state);
        }
        ++dngidx;
    }

    init_castle_tune(state, random);
    fixup_level_locations(state, roleFilecode);
    return state;
}

// C ref: dungeon.c overview_stats() (2761-2801). Existing mapseen and
// cemetery representations retain C traversal order; each emitted row
// contributes to the caller's cumulative output parameters.
export function overview_stats(rows, format, totals, state = game) {
    let ocount = 0, osize = 0, bcount = 0, bsize = 0, acount = 0, asize = 0;
    for (const mapseen of state.svm?.mapseenchn ?? []) {
        ocount++; osize += memoryLayout.mapseen;
        for (const entry of cemeteryEntries(mapseen.final_resting_place)) {
            void entry;
            bcount++; bsize += memoryLayout.cemetery;
        }
        if (mapseen.custom_lth) {
            acount++; asize += mapseen.custom_lth + 1;
        }
    }
    rows.push({ text: format(`general, size ${memoryLayout.mapseen}`, ocount, osize) });
    if (bcount) rows.push({ text: format(`cemetery, size ${memoryLayout.cemetery}`, bcount, bsize) });
    if (acount) rows.push({ text: format('annotations, text', acount, asize) });
    totals.count += ocount + bcount + acount;
    totals.size += osize + bsize + asize;
}
