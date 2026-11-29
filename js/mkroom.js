// Room-topology projections and the special room one level may receive.
// C refs: mkroom.c cmap_to_type(), isbig(), do_mkroom(), mkshop(),
// pick_room(), mkzoo(), fill_zoo(), courtmon(), squadmon(), mkswamp(),
// nexttodoor(), has_dnstairs(), has_upstairs(), invalid_shop_shape(),
// shrine_pos(), and mktemple().

import {
    AIR,
    ALTAR,
    A_NONE,
    AM_SHRINE,
    ANY_SHOP,
    ANY_TYPE,
    ANTHOLE,
    BARRACKS,
    BEEHIVE,
    COCKNEST,
    BLCORNER,
    BRCORNER,
    CLOUD,
    CORR,
    COURT,
    CROSSWALL,
    DBWALL,
    DOOR,
    DRAWBRIDGE_DOWN,
    FODDERSHOP,
    FILL_NORMAL,
    G_GONE,
    FOUNTAIN,
    IS_DOOR,
    IS_ROOM,
    GRAVE,
    HWALL,
    ICE,
    IRONBARS,
    LADDER,
    LAVAPOOL,
    LAVAWALL,
    MORGUE,
    NON_PM,
    ZOO,
    OROOM,
    POOL,
    ROOM,
    MAXNROFROOMS,
    ROOMOFFSET,
    SHOPBASE,
    SINK,
    SDOOR,
    STAIRS,
    STONE,
    SWAMP,
    TDWALL,
    THRONE,
    TLCORNER,
    TLWALL,
    TREE,
    TRCORNER,
    TRWALL,
    TUWALL,
    VWALL,
    WATER,
    MM_ASLEEP,
    MM_NOGRP,
    SPACE_POS,
    TEMPLE,
    LEPREHALL,
} from './const.js';
import {
    In_hell, induced_align, level_difficulty_steps,
    mapseen_room, ROOM_INDEX,
} from './dungeon.js';
import { del_engr_at } from './engrave.js';
import { dist2 } from './hacklib.js';
import { game } from './gstate.js';
import { impossible_printer } from './pline.js';
import { isok } from './cmd_isok.js';
import { add_to_container, sobj_at } from './invent.js';
import { occupied, somexyspace, topologize } from './mklev.js';
import {
    makemon,
    makemon_by_context,
    makemon_runtime,
    mongets,
} from './makemon_create.js';
import { enexto } from './teleport.js';
import { revive } from './zap.js';
import { mkclass_steps, set_malign } from './makemon.js';
import { m_at } from './monst.js';
import { ndemon_steps } from './minion.js';
import {
    PM_ARCHEOLOGIST,
    PM_BUGBEAR,
    PM_DWARF_RULER,
    PM_ELVEN_MONARCH,
    PM_GHOST,
    PM_GIANT_ANT,
    PM_GNOME_RULER,
    PM_HOBGOBLIN,
    PM_KILLER_BEE,
    PM_FIRE_ANT,
    PM_COCKATRICE,
    PM_ELECTRIC_EEL,
    PM_GIANT_EEL,
    PM_PIRANHA,
    PM_LEPRECHAUN,
    PM_OGRE_TYRANT,
    PM_QUEEN_BEE,
    PM_SOLDIER_ANT,
    PM_SOLDIER,
    PM_SERGEANT,
    PM_LIEUTENANT,
    PM_CAPTAIN,
    PM_WIZARD,
    PM_WRAITH,
    S_CENTAUR,
    S_DEMON,
    S_FUNGUS,
    S_DRAGON,
    S_GIANT,
    S_GNOME,
    S_KOBOLD,
    S_ORC,
    S_TROLL,
    S_VAMPIRE,
    S_ZOMBIE,
} from './monsters.js';
import {
    CHEST,
    CORPSE,
    GOLD_PIECE,
    LARGE_BOX,
    LUMP_OF_ROYAL_JELLY,
    MACE,
    RANDOM_CLASS,
    FOOD_CLASS,
    SPBOOK_CLASS,
    STATUE,
    WAND_CLASS,
} from './objects.js';
import { make_grave } from './grave.js';
import {
    mkobj,
    mkobj_at,
    mkgold,
    mksobj,
    mksobj_at,
    set_corpsenm,
    weight,
} from './mkobj.js';
import { priestini } from './priest.js';
import { coreRandom } from './rng.js';
import { inside_room } from './room_coordinates.js';
import { t_at } from './trap.js';
import { SHTYPES } from './shtypes_data.js';
import { DEFAULT_PRIMARY_SYMBOLS, SYM_OFF_O } from './symbol_data.js';
import { tt_oname } from './topten.js';
import {
    S_air,
    S_altar,
    S_bars,
    S_blcorn,
    S_brcorn,
    S_cloud,
    S_corr,
    S_crwall,
    S_darkroom,
    S_dnladder,
    S_dnstair,
    S_fountain,
    S_grave,
    S_hcdoor,
    S_hcdbridge,
    S_hodbridge,
    S_hodoor,
    S_hwall,
    S_ice,
    S_lava,
    S_lavawall,
    S_litcorr,
    S_ndoor,
    S_pool,
    S_room,
    S_sink,
    S_stone,
    S_tdwall,
    S_throne,
    S_tlcorn,
    S_tlwall,
    S_tree,
    S_trcorn,
    S_trwall,
    S_tuwall,
    S_upladder,
    S_upstair,
    S_vcdoor,
    S_vcdbridge,
    S_vodbridge,
    S_vodoor,
    S_vwall,
    S_water,
} from './symbols.js';
import { finish_steps, sync_impossible } from './source_steps.js';

// A zero room record: what a gs.subrooms[] slot holds when restore.c getlev()
// reads a level. gs.subrooms[] lies inside svr.rooms[] (decl.c:1169,
// decl.h:1203), and every getlev() follows a savelev() that frees the level
// it leaves and zeroes all of svr.rooms[] (save.c:560-564), or starts a
// fresh process, so a slot rest_room() does not read is all zero.
function zero_room() {
    return {
        lx: 0, hx: 0, ly: 0, hy: 0, rtype: 0, orig_rtype: 0, rlit: 0,
        needfill: 0, needjoining: 0, doorct: 0, fdoor: 0, nsubrooms: 0,
        irregular: false, sbrooms: [], resident: null,
    };
}

// Sfi_mkroom(): read one saved record into the room memory `slot`,
// replacing every field, as C overwrites the whole struct. The record is a
// copy taken before any slot was written, so overwriting a slot cannot
// change a record not yet read.
function read_mkroom(slot, record) {
    for (const key of Object.keys(slot)) delete slot[key];
    Object.assign(slot, record, { sbrooms: [...record.sbrooms] });
}

// C ref: mkroom.c rest_room() (875-886). `records` holds the rooms in the
// order mkroom.c save_room() writes them: each room, then its subrooms,
// recursively. Each subroom is read into the next gs.subrooms[] slot, and
// the slot's room number comes from its index, as C derives it from the
// slot's address. C reads a subroom's own subrooms into that same slot,
// because gn.nsubroom only advances after the inner read returns; the
// slot then holds the innermost record, the loop re-reads the overwritten
// nsubrooms, and the skipped slot after it keeps its zero record. Themed
// rooms nest subrooms this way, so the port follows C here. The map still
// gives the skipped slot's room number to the inner subroom's squares, and
// js/dungeon.js mapseen_room() reads that slot as C reads svr.rooms[].
function rest_room(slot, records, state) {
    read_mkroom(slot, records.next().value);
    for (let i = 0; i < (slot.nsubrooms ?? 0); i++) {
        const n = state.nsubroom;
        // An empty slot takes the record's own room object (the saved link),
        // so a level without nested subrooms keeps its room objects.
        state.subrooms[n] ??= slot.sbrooms[i] ?? zero_room();
        slot.sbrooms[i] = state.subrooms[n];
        rest_room(state.subrooms[n], records, state);
        // Each slot gn.nsubroom advances past gets its slot number for
        // js/dungeon.js ROOM_INDEX(): slot n, or after a nested read the
        // skipped slot past it.
        const advanced = state.nsubroom++;
        state.subrooms[advanced] ??= zero_room();
        state.subrooms[advanced].roomnoidx = MAXNROFROOMS + 1 + advanced;
        state.subrooms[advanced].resident = null;
    }
}

// C ref: mkroom.c rest_rooms() (893-906), which restore.c getlev() calls for
// every level it reads. gs.subrooms[] is process state that savelev() does
// not keep apart from the rooms, so a level the hero returns to, or the
// hero's level after a restore, gets it back here. Every room's resident is
// cleared; getlev() later calls shk.c set_residency() for each shopkeeper.
// savelev() zeroed svr.rooms[] (save.c:564) and the save holds only the
// first svn.nroom rooms, so the entries after them start empty here; the
// snapshot would otherwise keep whatever the level's generation left there.
export function rest_rooms(state = game) {
    const level = state.level;
    // The level snapshot is what mkroom.c save_rooms() wrote: copy each
    // record, in save order, before rest_room() overwrites any room.
    const saved = [];
    const save_room = (r) => {
        saved.push({ ...r, sbrooms: [...(r.sbrooms ?? [])] });
        for (let i = 0; i < (r.nsubrooms ?? 0); i++) save_room(r.sbrooms[i]);
    };
    for (let i = 0; i < level.nroom; i++) save_room(level.rooms[i]);
    const records = saved.values();
    state.subrooms = [];
    state.nsubroom = 0;
    level.rooms.length = level.nroom;
    for (let i = 0; i < level.nroom; i++) {
        rest_room(level.rooms[i], records, state);
        level.rooms[i].resident = null;
    }
    level.rooms[level.nroom] = { hx: -1 }; /* restore ending flags */
    // The ending flag goes into a zero slot. A second save keeps only the
    // innermost subroom, so this slot can be one the map still names.
    state.subrooms[state.nsubroom] = { ...zero_room(), hx: -1 };
}

export function cmap_to_type(symbol) {
    switch (symbol) {
    case S_vwall: return VWALL;
    case S_hwall: return HWALL;
    case S_tlcorn: return TLCORNER;
    case S_trcorn: return TRCORNER;
    case S_blcorn: return BLCORNER;
    case S_brcorn: return BRCORNER;
    case S_crwall: return CROSSWALL;
    case S_tuwall: return TUWALL;
    case S_tdwall: return TDWALL;
    case S_tlwall: return TLWALL;
    case S_trwall: return TRWALL;
    case S_ndoor:
    case S_vodoor:
    case S_hodoor:
    case S_vcdoor:
    case S_hcdoor:
        return DOOR;
    case S_bars: return IRONBARS;
    case S_tree: return TREE;
    case S_room:
    case S_darkroom:
        return ROOM;
    case S_corr:
    case S_litcorr:
        return CORR;
    case S_upstair:
    case S_dnstair:
        return STAIRS;
    case S_upladder:
    case S_dnladder:
        return LADDER;
    case S_altar: return ALTAR;
    case S_grave: return GRAVE;
    case S_throne: return THRONE;
    case S_sink: return SINK;
    case S_fountain: return FOUNTAIN;
    case S_pool: return POOL;
    case S_ice: return ICE;
    case S_lava: return LAVAPOOL;
    case S_vodbridge:
    case S_hodbridge:
        return DRAWBRIDGE_DOWN;
    case S_vcdbridge:
    case S_hcdbridge:
        return DBWALL;
    case S_air: return AIR;
    case S_cloud: return CLOUD;
    case S_water: return WATER;
    case S_lavawall: return LAVAWALL;
    case S_stone:
    default:
        return STONE;
    }
}

// C ref: mkroom.c search_special() (764-780). Returns the first room whose
// rtype matches, scanning the main rooms and then the subrooms; ANY_TYPE
// matches any room that is not an ordinary one and ANY_SHOP any shop.
//
// C keeps subrooms in their own flat gs.subrooms[] array, in creation order.
// This port keeps each subroom under the parent that owns it (see
// js/dungeon.js mapseen_room()), so the second pass walks parents in room
// order instead. The two orders differ only on a level that holds more than
// one subroom of the same rtype, which no level generator produces.
export function search_special(type, state = game) {
    for (const croom of state.level?.rooms ?? []) {
        if (!croom || croom.hx < 0) break;
        if (room_rtype_matches(croom.rtype, type)) return croom;
    }
    for (const croom of state.level?.rooms ?? []) {
        if (!croom || croom.hx < 0) break;
        const found = search_subrooms(croom, type);
        if (found) return found;
    }
    return null;
}

function search_subrooms(croom, type) {
    const count = croom.nsubrooms ?? croom.sbrooms?.length ?? 0;
    for (let index = 0; index < count; ++index) {
        const subroom = croom.sbrooms?.[index];
        if (!subroom) continue;
        if (room_rtype_matches(subroom.rtype, type)) return subroom;
        const nested = search_subrooms(subroom, type);
        if (nested) return nested;
    }
    return null;
}

function room_rtype_matches(rtype, type) {
    if (type === ANY_TYPE) return rtype !== OROOM;
    if (type === ANY_SHOP) return rtype >= SHOPBASE;
    return rtype === type;
}

// C ref: mkroom.c isbig(). A room of more than twenty squares.
export function isbig(sroom) {
    const area = (sroom.hx - sroom.lx + 1) * (sroom.hy - sroom.ly + 1);
    return area > 20;
}

// C ref: mkroom.c has_dnstairs().
export function has_dnstairs(sroom, state = game) {
    for (let stway = state.stairs; stway; stway = stway.next)
        if (!stway.up && inside_room(sroom, stway.sx, stway.sy, state))
            return true;
    return false;
}

// C ref: mkroom.c has_upstairs().
export function has_upstairs(sroom, state = game) {
    for (let stway = state.stairs; stway; stway = stway.next)
        if (stway.up && inside_room(sroom, stway.sx, stway.sy, state))
            return true;
    return false;
}

// C ref: mkroom.c mkswamp() (530-574). Select up to five ordinary rooms,
// mark each eligible room as a swamp, then place pools and swamp monsters in
// source x-major/y-minor order.
//
// A step generator (js/source_steps.js): makelevel() waits for do_mkroom(),
// so mkclass()'s impossible() reports print where C prints them, and a
// makemon() that waits (a new shapechanger's first newcham() under the
// wizard-mode mon_polycontrol prompt) finishes before the next square.
function mkswamp(state, random) {
    return finish_steps(mkswamp_steps(state, random), impossible_printer(state));
}

function* mkswamp_steps(state, random) {
    let eelct = 0;
    for (let attempt = 0; attempt < 5; ++attempt) {
        const roomIndex = random.rn2(state.level.nroom);
        const sroom = state.level.rooms[roomIndex];
        if (sroom.hx < 0 || sroom.rtype !== OROOM
            || has_upstairs(sroom, state) || has_dnstairs(sroom, state)) {
            continue;
        }

        const roomNumber = roomIndex + ROOMOFFSET;
        sroom.rtype = SWAMP;
        for (let sx = sroom.lx; sx <= sroom.hx; ++sx) {
            for (let sy = sroom.ly; sy <= sroom.hy; ++sy) {
                const location = state.level.at(sx, sy);
                if (!IS_ROOM(location.typ) || location.roomno !== roomNumber)
                    continue;
                if (state.level.objects[sx][sy] || m_at(sx, sy, state)
                    || t_at(sx, sy, state) || nexttodoor(sx, sy, state)) {
                    continue;
                }

                if ((sx + sy) % 2) {
                    del_engr_at(sx, sy, state);
                    location.typ = POOL;
                    if (!eelct || !random.rn2(4)) {
                        const species = random.rn2(5)
                            ? state.mons[PM_GIANT_EEL]
                            : random.rn2(2)
                                ? state.mons[PM_PIRANHA]
                                : state.mons[PM_ELECTRIC_EEL];
                        // C discards makemon()'s return and increments eelct
                        // even when creation finds no usable monster.
                        yield makemon(species, sx, sy, 0, { state, random });
                        ++eelct;
                    }
                } else if (!random.rn2(4)) {
                    const species = yield* mkclass_steps(
                        S_FUNGUS, 0, { state, random });
                    // C discards makemon()'s return on this branch as well.
                    yield makemon(species, sx, sy, 0, { state, random });
                }
            }
        }
        state.level.flags.has_swamp = true;
    }
}

// C ref: mkroom.c nexttodoor() (623-637). A door in the surrounding 3-by-3
// neighborhood makes this coordinate unavailable to swamp pools and fountain
// water.
export function nexttodoor(sx, sy, state = game) {
    for (let dx = -1; dx <= 1; ++dx) {
        for (let dy = -1; dy <= 1; ++dy) {
            if (!isok(sx + dx, sy + dy)) continue;
            const typ = state.level.at(sx + dx, sy + dy).typ;
            if (IS_DOOR(typ) || typ === SDOOR) return true;
        }
    }
    return false;
}

// C ref: mkroom.c invalid_shop_shape(). A shopkeeper standing just inside the
// door needs somewhere else to step; a room that leaves it only one square is
// rejected as a shop.
export function invalid_shop_shape(sroom, state = game) {
    const door = state.level.doors[sroom.fdoor];
    const doorx = door.x;
    const doory = door.y;
    let insidex = 0;
    let insidey = 0;
    let insidect = 0;

    for (let x = Math.max(doorx - 1, sroom.lx);
        x <= Math.min(doorx + 1, sroom.hx); ++x) {
        for (let y = Math.max(doory - 1, sroom.ly);
            y <= Math.min(doory + 1, sroom.hy); ++y) {
            if (state.level.at(x, y)?.typ === ROOM) {
                insidex = x;
                insidey = y;
                ++insidect;
            }
        }
    }
    // mkroom.c invalid_shop_shape():1069-1072
    if (insidect < 1) {
        sync_impossible('invalid_shop_shape: no squares inside door?', state);
        return true;
    }
    // More than one square beside the door already gives the shopkeeper room
    // to move, so no further check is needed.
    if (insidect === 1) {
        insidect = 0;
        for (let x = Math.max(insidex - 1, sroom.lx);
            x <= Math.min(insidex + 1, sroom.hx); ++x) {
            for (let y = Math.max(insidey - 1, sroom.ly);
                y <= Math.min(insidey + 1, sroom.hy); ++y) {
                if (x === insidex && y === insidey) continue;
                if (state.level.at(x, y)?.typ === ROOM) ++insidect;
            }
        }
        if (insidect === 1) return true;
    }
    return false;
}

// C ref: mkroom.c mkshop() (95-219). The environment seam mirrors nh_getenv()
// for direct callers: state.environment.SHOPTYPE is present when the C
// environment variable is present, including an empty value. The recorder
// does not set SHOPTYPE, so the ordinary branch remains the default.
function mkshop(state, random) {
    let i = -1;
    const configuredShopType = state.environment?.SHOPTYPE
        ?? state.SHOPTYPE;
    const hasConfiguredShopType = configuredShopType !== undefined
        && configuredShopType !== null;
    // C's wizard mode lets SHOPTYPE select another special room before it
    // scans for a shop. These dispatches return from mkshop() immediately.
    if (state.wizard && hasConfiguredShopType) {
        const shopChar = String(configuredShopType).charAt(0);
        if (shopChar === 'z' || shopChar === 'Z') {
            mkzoo(ZOO, state, random);
            return;
        }
        if (shopChar === 'm' || shopChar === 'M') {
            mkzoo(MORGUE, state, random);
            return;
        }
        if (shopChar === 'b' || shopChar === 'B') {
            mkzoo(BEEHIVE, state, random);
            return;
        }
        if (shopChar === 't' || shopChar === 'T' || shopChar === '\\') {
            mkzoo(COURT, state, random);
            return;
        }
        if (shopChar === 's' || shopChar === 'S') {
            mkzoo(BARRACKS, state, random);
            return;
        }
        if (shopChar === 'a' || shopChar === 'A') {
            mkzoo(ANTHOLE, state, random);
            return;
        }
        if (shopChar === 'c' || shopChar === 'C') {
            mkzoo(COCKNEST, state, random);
            return;
        }
        if (shopChar === 'l' || shopChar === 'L') {
            mkzoo(LEPREHALL, state, random);
            return;
        }
        if (shopChar === '_') {
            mktemple(state, random);
            return;
        }
        if (shopChar === '}') {
            // mkroom.c:142. do_mkroom() hands mkswamp()'s Promise, if it
            // returns one, to makelevel().
            return mkswamp(state, random);
        }
        for (let index = 0; index < SHTYPES.length; ++index) {
            const shop = SHTYPES[index];
            const defaultSymbol = String.fromCharCode(
                DEFAULT_PRIMARY_SYMBOLS[SYM_OFF_O + shop.symb],
            );
            if (shopChar === defaultSymbol) {
                i = index;
                break;
            }
        }
        if (i < 0) {
            if (shopChar === 'g' || shopChar === 'G') i = 0;
            else if (shopChar === 'v' || shopChar === 'V')
                i = FODDERSHOP - SHOPBASE;
        }
    }

    let sroom = null;
    for (let index = 0; index < state.level.nroom; ++index) {
        const candidate = state.level.rooms[index];
        if (!candidate || candidate.hx < 0) return;
        if (candidate.rtype !== OROOM) continue;
        if (has_dnstairs(candidate, state) || has_upstairs(candidate, state)) {
            continue;
        }
        if (candidate.doorct === 1
            || (state.wizard && hasConfiguredShopType
                && candidate.doorct !== 0)) {
            if (invalid_shop_shape(candidate, state)) continue;
            sroom = candidate;
            break;
        }
    }
    if (!sroom) {
        // C's scan reaches rooms[nroom], which add_room() closes with
        // hx == -1; the port may leave that slot empty instead.
        const terminator = state.level.rooms[state.level.nroom];
        if (terminator && terminator.hx >= 0) {
            // C: impossible("rooms[] not closed by -1?");
            sync_impossible('rooms[] not closed by -1?', state);
        }
        return;
    }

    // A dark shop is lit, along with the one-cell border that holds its walls
    // and its door, so the hero sees the stock from the doorway.
    if (!sroom.rlit) {
        for (let x = sroom.lx - 1; x <= sroom.hx + 1; x++)
            for (let y = sroom.ly - 1; y <= sroom.hy + 1; y++) {
                const loc = state.level.at(x, y);
                if (loc) loc.lit = 1;
            }
        sroom.rlit = 1;
    }

    // C: for (j = rnd(100), i = 0; (j -= shtypes[i].prob) > 0; i++). One draw
    // whatever the outcome, so an off-by-one here shifts every shop type
    // without changing the random-number log.
    if (i < 0) {
        let j = random.rnd(100);
        i = 0;
        while ((j -= SHTYPES[i].prob) > 0) i++;

        // A big room cannot be a wand or spellbook shop, because those two
        // stock too much value for a room this size; C makes them general
        // stores instead.
        if (isbig(sroom)
            && (SHTYPES[i].symb === WAND_CLASS
                || SHTYPES[i].symb === SPBOOK_CLASS)) {
            i = 0;
        }
    }
    sroom.rtype = SHOPBASE + i;

    // Set the room's squares before it is stocked.
    topologize(sroom, state);

    sroom.needfill = FILL_NORMAL;
}

// C ref: mkroom.c pick_room(). Zoo-family rooms prefer a one-door ordinary
// room, may use the down-stair room one time in three, and never use the
// up-stair room. The non-strict form is the one mkzoo() calls.
export function pick_room(strict, state = game, random = coreRandom) {
    let index = random.rn2(state.level.nroom);
    for (let remaining = state.level.nroom; remaining-- > 0;) {
        const sroom = state.level.rooms[index];
        index = (index + 1) % state.level.nroom;
        if (!sroom || sroom.hx < 0) return null;
        if (sroom.rtype !== OROOM) continue;
        if (!strict) {
            if (has_upstairs(sroom, state)
                || (has_dnstairs(sroom, state) && random.rn2(3))) continue;
        } else if (has_upstairs(sroom, state) || has_dnstairs(sroom, state)) {
            continue;
        }
        // rn2(5) is evaluated even for a wizard; C's `|| wizard` is last.
        if (sroom.doorct === 1 || !random.rn2(5) || state.wizard)
            return sroom;
    }
    return null;
}

function mkzoo(type, state, random) {
    const sroom = pick_room(false, state, random);
    if (!sroom) return;
    sroom.rtype = type;
    sroom.needfill = FILL_NORMAL;
}

// C ref: mkroom.c courtmon(). D:5 can reach the kobold, gnome, hobgoblin,
// bugbear and orc outcomes; the higher thresholds remain source-complete for
// callers that exercise this pure selector at a deeper difficulty.
//
// level_difficulty()'s impossible() on a dungeon -1 level is a step
// (js/source_steps.js), as it is in morguemon(), antholemon() and squadmon()
// below: a caller that can wait drives the `*_steps` form, and the function
// under the C name is the synchronous form, which queues the report.
export function courtmon(state = game, random = coreRandom) {
    return finish_steps(courtmon_steps(state, random), sync_impossible, state);
}

export function* courtmon_steps(state = game, random = coreRandom) {
    // mkroom.c:524. The recorder's binary draws rn2(60) and then calls
    // level_difficulty() for the second draw's argument.
    const base = random.rn2(60);
    const i = base + random.rn2(3 * (yield* level_difficulty_steps(state)));
    if (i > 100) return yield* mkclass_steps(S_DRAGON, 0, { state, random });
    if (i > 95) return yield* mkclass_steps(S_GIANT, 0, { state, random });
    if (i > 85) return yield* mkclass_steps(S_TROLL, 0, { state, random });
    if (i > 75) return yield* mkclass_steps(S_CENTAUR, 0, { state, random });
    if (i > 60) return yield* mkclass_steps(S_ORC, 0, { state, random });
    if (i > 45) return state.mons[PM_BUGBEAR];
    if (i > 30) return state.mons[PM_HOBGOBLIN];
    if (i > 15) return yield* mkclass_steps(S_GNOME, 0, { state, random });
    return yield* mkclass_steps(S_KOBOLD, 0, { state, random });
}

// C ref: mkroom.c mkundead(). Select and place each attempt before examining
// its floor corpse. A successful revival consumes that attempt's creation.
export async function mkundead(mm, reviveCorpses, mmFlags, state = game, rawEnv = {}) {
    const random = rawEnv.random ?? coreRandom;
    const env = { ...rawEnv, state, random };
    // level_difficulty()'s impossible() on a dungeon -1 level prints here,
    // before the count is drawn (mkroom.c:461).
    const difficulty = await finish_steps(level_difficulty_steps(state),
        impossible_printer(state));
    let count = Math.trunc((difficulty + 1) / 10) + random.rnd(5);
    while (count-- > 0) {
        const species = await finish_steps(morguemon_steps(state, random),
            impossible_printer(state));
        if (!species) continue;
        const coordinate = enexto(mm.x, mm.y, species, env);
        if (!coordinate) continue;
        if (reviveCorpses) {
            const corpse = sobj_at(CORPSE, coordinate.x, coordinate.y, state);
            if (corpse && await revive(corpse, false, env)) continue;
        }
        await makemon_runtime(species, coordinate.x, coordinate.y, mmFlags, env);
    }
    state.level.flags.graveyard = true;
}

// C ref: mkroom.c morguemon().
export function morguemon(state = game, random = coreRandom) {
    return finish_steps(morguemon_steps(state, random), sync_impossible, state);
}

export function* morguemon_steps(state = game, random = coreRandom) {
    const i = random.rn2(100);
    const hd = random.rn2(yield* level_difficulty_steps(state));

    if (hd > 10 && i < 10) {
        if (In_hell(state.u.uz, state)
            || (state.u.uz.dnum != null
                && state.u.uz.dnum === state.astral_level?.dnum)) {
            return yield* mkclass_steps(S_DEMON, 0, { state, random });
        }
        const ndemonResult = yield* ndemon_steps(A_NONE, state, random);
        if (ndemonResult !== NON_PM) return state.mons[ndemonResult];
    }

    if (hd > 8 && i > 85)
        return yield* mkclass_steps(S_VAMPIRE, 0, { state, random });

    return (i < 20) ? state.mons[PM_GHOST]
        : (i < 40) ? state.mons[PM_WRAITH]
            : yield* mkclass_steps(S_ZOMBIE, 0, { state, random });
}

// C ref: mkroom.c antholemon(). The birthday and level difficulty choose the
// first ant class, then the three classes are tried in order while genocided
// classes are skipped. This selector is pure: it only reads the level's
// birthday, difficulty, and monster-vital flags.
export function antholemon(state = game) {
    return finish_steps(antholemon_steps(state), sync_impossible, state);
}

export function* antholemon_steps(state = game) {
    const birthday = Math.trunc(state.ubirthday ?? 0);
    const index = (birthday % 3) + (yield* level_difficulty_steps(state));
    let monsterIndex = PM_GIANT_ANT;
    let tryCount = 0;
    do {
        switch ((index + tryCount) % 3) {
        case 0:
            monsterIndex = PM_SOLDIER_ANT;
            break;
        case 1:
            monsterIndex = PM_FIRE_ANT;
            break;
        default:
            monsterIndex = PM_GIANT_ANT;
            break;
        }
    } while (++tryCount < 3
             && (state.mvitals[monsterIndex].mvflags & G_GONE));

    return (state.mvitals[monsterIndex].mvflags & G_GONE)
        ? null
        : state.mons[monsterIndex];
}

const squadprob = Object.freeze([
    { pm: PM_SOLDIER, prob: 80 },
    { pm: PM_SERGEANT, prob: 15 },
    { pm: PM_LIEUTENANT, prob: 4 },
    { pm: PM_CAPTAIN, prob: 1 },
]);

// C ref: mkroom.c squadmon(). Return a soldier type selected by the source's
// cumulative table, including its uniform fallback draw when the difficulty
// makes the first roll exceed the table's 80-point common range.
export function squadmon(state = game, random = coreRandom) {
    return finish_steps(squadmon_steps(state, random), sync_impossible, state);
}

export function* squadmon_steps(state = game, random = coreRandom) {
    const selectedProbability = random.rnd(
        80 + (yield* level_difficulty_steps(state)));
    let cumulativeProbability = 0;
    let monsterIndex;
    for (const entry of squadprob) {
        cumulativeProbability += entry.prob;
        if (cumulativeProbability > selectedProbability) {
            monsterIndex = entry.pm;
            break;
        }
    }
    if (monsterIndex === undefined)
        monsterIndex = squadprob[random.rn2(squadprob.length)].pm;
    if (state.mvitals[monsterIndex].mvflags & G_GONE) return null;
    return state.mons[monsterIndex];
}

// C ref: mkobj.c mk_tt_object(). Creates a corpse or statue named after a
// random score entry. tt_oname() returns null when the record file has no
// usable entry, and the object then gets a random player monster.
export function mk_tt_object(objtype, x, y, env = {}) {
    const state = env.state ?? game;
    const random = env.random ?? coreRandom;
    const normalized = { ...env, state, random };
    /* player statues never contain books */
    const initialize_it = objtype !== STATUE;
    const otmp = mksobj_at(objtype, x, y, initialize_it, false, normalized);

    /* tt_oname() will return null if the scoreboard is empty, which in
       turn leaves the random corpsenm value; force it to match a player */
    if (!tt_oname(otmp, normalized)) {
        const pm = random.rn1(PM_WIZARD - PM_ARCHEOLOGIST + 1, PM_ARCHEOLOGIST);
        /* update weight for either, force timer sanity for corpses */
        set_corpsenm(otmp, pm, normalized);
    }
    return otmp;
}

// C ref: mkroom.c mk_zoo_thronemon() (251-266), a step generator
// (js/source_steps.js) that fill_zoo_steps() drives.
function* mk_zoo_thronemon_steps(x, y, normalized) {
    const { random, state } = normalized;
    const roll = random.rnd(yield* level_difficulty_steps(state));
    const species = state.mons[
        roll > 9 ? PM_OGRE_TYRANT
            : roll > 5 ? PM_ELVEN_MONARCH
                : roll > 2 ? PM_DWARF_RULER : PM_GNOME_RULER
    ];
    const monster = yield makemon_by_context(species, x, y, 0, normalized);
    if (!monster) return null;
    monster.msleeping = true;
    monster.mpeaceful = false;
    set_malign(monster, state);
    mongets(monster, MACE, normalized);
    return monster;
}

export function courtCellIsFillable(sroom, x, y, state) {
    const roomno = ROOM_INDEX(sroom) + ROOMOFFSET;
    if (sroom.irregular) {
        const location = state.level.at(x, y);
        if (!location || location.roomno !== roomno || location.edge)
            return false;
        if (!sroom.doorct) return true;
        const door = state.level.doors[sroom.fdoor];
        return Math.max(Math.abs(x - door.x), Math.abs(y - door.y)) > 1;
    }
    const location = state.level.at(x, y);
    if (!location || !SPACE_POS(location.typ)) return false;
    if (!sroom.doorct) return true;
    const door = state.level.doors[sroom.fdoor];
    return !((x === sroom.lx && door.x === x - 1)
        || (x === sroom.hx && door.x === x + 1)
        || (y === sroom.ly && door.y === y - 1)
        || (y === sroom.hy && door.y === y + 1));
}

// C ref: mkroom.c fill_zoo(). Fills the complete set of room families passed
// by sp_lev.c fill_special_room(), including their source-ordered side effects.
//
// Its only caller, sp_lev.c fill_special_room(), accepts a promise, so the
// body is a step generator (js/source_steps.js) driven with a printing
// handler: on a dungeon -1 level each level_difficulty() call and each
// makemon() prints builds_up()'s impossible() report and waits at its
// --More-- where C does, before the draws that follow it. Everywhere else no
// step yields a promise and fill_zoo() returns synchronously.
export function fill_zoo(sroom, env = {}) {
    const state = env.state ?? game;
    return finish_steps(fill_zoo_steps(sroom, env), impossible_printer(state));
}

function* fill_zoo_steps(sroom, env) {
    const state = env.state ?? game;
    const random = env.random ?? coreRandom;
    // C's fill_special_room() may run after level_finalize_topology() has
    // cleared in_mklev.  Keep that state transition intact while marking the
    // exact internal level-filling call shape for makemon's admission gate.
    // onImpossible reaches makemon_create.js makemon(), which prints with it.
    const normalized = {
        ...env,
        state,
        random,
        _specialRoomFill: true,
        onImpossible: impossible_printer(state),
    };
    const type = sroom.rtype;

    // C ref: fill_zoo() lines 288-321 — pre-loop, type-specific setup.
    // tx/ty hold the throne position (COURT) or the queen-bee center (BEEHIVE).
    // goldlim is the total gold budget for ZOO rooms.
    let tx = 0;
    let ty = 0;
    let goldlim = 0;
    if (type === ZOO || type === LEPREHALL) {
        goldlim = 500 * (yield* level_difficulty_steps(state));
    } else if (type === COURT) {
        // C reuses an explicitly placed throne only on maze levels. Scan
        // x-major, then y-major, exactly as mkroom.c's nested loops do.
        let throneFound = false;
        if (state.level.flags.is_maze_lev) {
            for (let x = sroom.lx; x <= sroom.hx && !throneFound; x++) {
                for (let y = sroom.ly; y <= sroom.hy; y++) {
                    if (state.level.at(x, y).typ === THRONE) {
                        tx = x;
                        ty = y;
                        throneFound = true;
                        break;
                    }
                }
            }
        }
        if (!throneFound) {
            const throne = { x: 0, y: 0 };
            let remaining = 100;
            do {
                somexyspace(sroom, throne, normalized);
            } while (occupied(throne.x, throne.y, state) && --remaining > 0);
            tx = throne.x;
            ty = throne.y;
        }
        yield* mk_zoo_thronemon_steps(tx, ty, normalized);
    } else if (type === BEEHIVE) {
        // C ref: fill_zoo() lines 305-316. Center of the room; irregular rooms
        // relocate the queen when the center is outside the room.
        tx = sroom.lx + Math.trunc((sroom.hx - sroom.lx + 1) / 2);
        ty = sroom.ly + Math.trunc((sroom.hy - sroom.ly + 1) / 2);
        if (sroom.irregular) {
            const rmno = ROOM_INDEX(sroom) + ROOMOFFSET;
            const loc = state.level.at(tx, ty);
            if (!loc || loc.roomno !== rmno || loc.edge) {
                const mm = { x: 0, y: 0 };
                somexyspace(sroom, mm, normalized);
                tx = mm.x;
                ty = mm.y;
            }
        }
    }

    // C ref: fill_zoo() lines 323-419 — per-cell loop shared across zoo types.
    for (let x = sroom.lx; x <= sroom.hx; x++) {
        for (let y = sroom.ly; y <= sroom.hy; y++) {
            if (!courtCellIsFillable(sroom, x, y, state)) continue;
            // Check each cell in source order after the previous monster.
            if (type === COURT && state.level.at(x, y).typ === THRONE) continue;
            // C ref: lines 344-361 — type-specific monster selection.
            // ZOO passes null: makemon picks a random monster.
            const species = type === COURT
                ? yield* courtmon_steps(state, random)
                : type === MORGUE
                    ? yield* morguemon_steps(state, random)
                    : type === BARRACKS
                        ? yield* squadmon_steps(state, random)
                        : type === BEEHIVE
                            ? (x === tx && y === ty
                                ? state.mons[PM_QUEEN_BEE]
                                : state.mons[PM_KILLER_BEE])
                            : type === LEPREHALL
                                ? state.mons[PM_LEPRECHAUN]
                                : type === COCKNEST
                                    ? state.mons[PM_COCKATRICE]
                                    : type === ANTHOLE
                                        ? yield* antholemon_steps(state)
                                        : null;
            const monster = yield makemon_by_context(
                species,
                x,
                y,
                MM_ASLEEP | MM_NOGRP,
                normalized,
            );
            yield* finishCell(x, y, monster);
        }
    }
    // C ref: fill_zoo() lines 420-451 — post-loop, type-specific finalization.
    yield* finishZoo();
    return;

    function* finishCell(x, y, monster) {
        if (monster && type === COURT && monster.mpeaceful) {
            monster.mpeaceful = false;
            set_malign(monster, state);
        }

        // C ref: lines 369-418 — type-specific post-monster items.
        if (type === ZOO || type === LEPREHALL) {
            const sh = sroom.fdoor;
            const door = state.level.doors[sh];
            let i;
            if (sroom.doorct) {
                const distval = dist2(x, y, door.x, door.y);
                i = distval * distval;
            } else {
                i = goldlim;
            }
            if (i >= goldlim)
                i = 5 * (yield* level_difficulty_steps(state));
            goldlim -= i;
            mkgold(random.rn1(i, 10), x, y, normalized);
        } else if (type === MORGUE) {
            if (!random.rn2(5))
                mk_tt_object(CORPSE, x, y, normalized);
            if (!random.rn2(10))
                mksobj_at(random.rn2(3) ? LARGE_BOX : CHEST,
                    x, y, true, false, normalized);
            if (!random.rn2(5))
                make_grave(x, y, null, normalized);
        } else if (type === BEEHIVE && !random.rn2(3)) {
            mksobj_at(LUMP_OF_ROYAL_JELLY, x, y, true, false, normalized);
        } else if (type === BARRACKS && !random.rn2(20)) {
            mksobj_at(random.rn2(3) ? LARGE_BOX : CHEST,
                x, y, true, false, normalized);
        } else if (type === COCKNEST && !random.rn2(3)) {
            const statue = mk_tt_object(STATUE, x, y, normalized);
            if (statue) {
                for (let count = random.rn2(5); count; count--)
                    add_to_container(
                        statue,
                        mkobj(RANDOM_CLASS, false, normalized),
                        normalized,
                    );
                statue.owt = weight(statue, normalized);
            }
        } else if (type === ANTHOLE && !random.rn2(3)) {
            mkobj_at(FOOD_CLASS, x, y, false, normalized);
        }
    }

    function* finishZoo() {
        // C ref: fill_zoo() lines 420-451 — post-loop, type-specific finalization.
        if (type === COURT) {
            state.level.at(tx, ty).typ = THRONE;
            const coffers = { x: 0, y: 0 };
            somexyspace(sroom, coffers, normalized);
            const gold = mksobj(GOLD_PIECE, true, false, normalized);
            gold.quan = random.rn1(
                50 * (yield* level_difficulty_steps(state)), 10);
            gold.owt = weight(gold, normalized);
            const chest = mksobj_at(
                CHEST,
                coffers.x,
                coffers.y,
                true,
                false,
                normalized,
            );
            add_to_container(chest, gold, normalized);
            chest.owt = weight(chest, normalized);
            chest.spe = 2;
            state.level.flags.has_court = true;
        } else if (type === ZOO) {
            state.level.flags.has_zoo = true;
        } else if (type === MORGUE) {
            state.level.flags.has_morgue = true;
        } else if (type === BEEHIVE) {
            state.level.flags.has_beehive = true;
        } else if (type === BARRACKS) {
            state.level.flags.has_barracks = true;
        } else if (type === SWAMP) {
            state.level.flags.has_swamp = true;
        }
    }
}

// C ref: mkroom.c shrine_pos(). Returns the center of a room, adjusted
// randomly when either dimension is even.
function shrine_pos(roomno, state, random) {
    const troom = mapseen_room(roomno - ROOMOFFSET, state);
    let deltaX = troom.hx - troom.lx;
    let x = troom.lx + Math.trunc(deltaX / 2);
    // When the width is even (delta is odd), the center lies between two
    // columns. Pick one at random.
    if ((deltaX % 2) && random.rn2(2)) x++;
    let deltaY = troom.hy - troom.ly;
    let y = troom.ly + Math.trunc(deltaY / 2);
    if ((deltaY % 2) && random.rn2(2)) y++;
    const buf = { x, y };
    // irregular room or the location is blocked
    const loc = state.level.at(x, y);
    if (roomno !== loc.roomno
        || (loc.typ !== ROOM && loc.typ !== ICE && loc.typ !== CLOUD))
        somexyspace(troom, buf, { state, random });
    return buf;
}

// C ref: mkroom.c mktemple(). Picks an ordinary room, marks it as a temple,
// places a blessed altar at its center, and creates an attending priest.
function mktemple(state, random) {
    const sroom = pick_room(true, state, random);
    if (!sroom) return;

    sroom.rtype = TEMPLE;

    const spot = shrine_pos(ROOM_INDEX(sroom) + ROOMOFFSET, state, random);
    const lev = state.level.at(spot.x, spot.y);
    lev.typ = ALTAR;
    lev.flags = induced_align(80, state, random.rn2);
    priestini(state.u.uz, sroom, spot.x, spot.y, false,
        { state, random });
    lev.flags |= AM_SHRINE;
    state.level.flags.has_temple = true;
}

// C ref: mkroom.c do_mkroom(). mklev.c makelevel() calls it at most once per
// level, with the type its depth selects.
export function do_mkroom(roomtype, state = game, random = coreRandom) {
    if (roomtype >= SHOPBASE)
        return mkshop(state, random);
    if (roomtype === TEMPLE) {
        mktemple(state, random);
        return;
    }
    if (roomtype === COURT || roomtype === ZOO || roomtype === BEEHIVE
        || roomtype === MORGUE || roomtype === BARRACKS
        || roomtype === LEPREHALL || roomtype === COCKNEST
        || roomtype === ANTHOLE) {
        mkzoo(roomtype, state, random);
        return;
    }
    if (roomtype === SWAMP)
        return mkswamp(state, random);
    // C's impossible() result is discarded by do_mkroom().
    sync_impossible(`Tried to make a room of type ${roomtype}.`, state);
}
