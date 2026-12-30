// Mobile light-source ownership for burning objects and luminous monsters.
// C refs: src/light.c new_light_source(), del_light_source(),
// obj_split_light_source(), obj_merge_light_sources(), candle_light_range();
// src/zap.c get_obj_location(), get_mon_location().

import { memoryLayout } from './wizcmds_data.js';
import {
    BURIED_TOO,
    COLNO,
    COULD_SEE,
    CONTAINED_TOO,
    ECMD_OK,
    LS_NONE,
    LS_OBJECT,
    LS_MONSTER,
    MAX_RADIUS,
    OBJ_BURIED,
    OBJ_CONTAINED,
    OBJ_FLOOR,
    OBJ_FREE,
    OBJ_INVENT,
    OBJ_MINVENT,
    FM_FMON,
    FM_MIGRATE,
    FM_MYDOGS,
    FM_YOU,
    FM_EVERYWHERE,
    RANGE_LEVEL,
    ROWNO,
    TEMP_LIT,
} from './const.js';
import { artifact_light } from './artifact.js';
import { ignitable } from './apply_catch_lit.js';
import { game } from './gstate.js';
import { dist2 } from './hacklib.js';
import {
    finish_steps,
    ImpossibleCall,
    sync_impossible,
} from './source_steps.js';
import { impossible_printer } from './pline.js';
import { fmt_ptr } from './alloc.js';
import { displayTtyMenuTextWindow } from './tty_menu.js';
import {
    CANDELABRUM_OF_INVOCATION,
    GOLD_DRAGON_SCALE_MAIL,
    MAGIC_LAMP,
    TALLOW_CANDLE,
    WAX_CANDLE,
} from './objects.js';
// js/timeout.js imports this file; both sides use the other's exports only
// inside function bodies, so the cycle resolves.
import { end_burn, obj_is_local } from './timeout.js';
import { rest_push_each } from './restore.js';
import { panic } from './end.js';
import { find_oid } from './shk.js';
import { circle_offset, clear_path, vision_recalc_async } from './vision.js';
import { canseemon, canspotmon, flush_screen, map_invisible, newsym } from './display.js';
import { place_object, remove_object } from './mkobj.js';
import { nh_delay_output } from './hack.js';
import { impossible } from './pline.js';
import { otense, simpleonames, xname } from './objnam.js';

// decl.c initializes gl.light_base for each game. Keep the source owner (`gl`)
// separate from the flattened vision_full_recalc flag used by the current JS
// vision port.
export function light_globals_init(state = game) {
    state.gl ??= {};
    state.gl.light_base = null;
}

// C ref: light.c any_light_source().
export function any_light_source(state = game) {
    return Boolean(state.gl?.light_base);
}

// C ref: light.c snuff_light_source() (728-760). Extinguishes the first
// burning object source whose recorded position is (x,y), leaving artifact
// light (Sunsword) alone. end_burn() unlinks that source, so C returns at
// once rather than following the stale next pointer.
export function snuff_light_source(x, y, state) {
    for (let ls = lightGlobals(state).light_base; ls; ls = ls.next) {
        if (ls.type === LS_OBJECT && ls.x === x && ls.y === y) {
            const obj = ls.id;
            if (obj_is_burning(obj)) {
                if (artifact_light(obj))
                    continue;
                end_burn(obj, obj.otyp !== MAGIC_LAMP, { state });
                return;
            }
        }
    }
}

// C ref: light.c obj_is_burning(). Only lit, fuel-burning sources and artifact
// lights are extinguished by end_burn(); the shared obj.h ignitable() macro
// includes brass lanterns even though fire cannot light them.
export function obj_is_burning(obj) {
    return Boolean(obj.lamplit && (ignitable(obj) || artifact_light(obj)));
}

// C ref: light.c obj_sheds_light().
export function obj_sheds_light(obj) {
    return obj_is_burning(obj);
}

// C ref: light.c obj_split_light_source() (779-803). mkobj.c:splitobj()
// calls this after splitting the timer, so a lit stack's child gets its own
// linked light source and candle-specific radius.
export function obj_split_light_source(src, dest, state = game) {
    const globals = lightGlobals(state);
    for (let source = globals.light_base; source; source = source.next) {
        if (source.type !== LS_OBJECT || source.id !== src) continue;

        const split = { ...source, id: dest, next: globals.light_base };
        if (src.otyp === TALLOW_CANDLE || src.otyp === WAX_CANDLE) {
            source.range = candle_light_range(src);
            split.range = candle_light_range(dest);
            state.vision_full_recalc = 1;
        }
        globals.light_base = split;
        dest.lamplit = 1;
    }
}

function lightGlobals(state) {
    if (!state.gl || !Object.hasOwn(state.gl, 'light_base'))
        throw new Error('light sources require light_globals_init()');
    return state.gl;
}

// light.c:new_light_core(). The source prepends every light to gl.light_base
// and marks vision for a full recalculation.
export function new_light_source(x, y, range, type, id, state = game) {
    const globals = lightGlobals(state);
    const radius = Math.trunc(range);
    // light.c:new_light_core() gives only a camera flash permission to use
    // radius zero, and that source has an LS_OBJECT union whose a_obj is null.
    const cameraFlash = radius === 0 && type === LS_OBJECT
        && id !== null && typeof id === 'object' && id.a_obj === null;
    if (radius < 0 || radius > MAX_RADIUS
        || (radius === 0 && !cameraFlash)) {
        // impossible("new_light_source:  illegal range %d", range); this
        // synchronous function queues the report. C returns no source.
        sync_impossible(`new_light_source:  illegal range ${range}`, state);
        return null;
    }
    if (!id || typeof id !== 'object') {
        throw new TypeError(
            `${type === LS_MONSTER ? 'monster' : 'object'} light source requires an object identity`,
        );
    }

    const source = {
        next: globals.light_base,
        x: Math.trunc(x),
        y: Math.trunc(y),
        range: radius,
        type,
        id,
        flags: 0,
    };
    globals.light_base = source;
    state.vision_full_recalc = 1;
    return source;
}

// C ref: light.c del_light_source() (98-138). A source restore has not yet
// relinked (LSF_NEEDS_FIXUP) still holds the saved o_id or m_id, which C
// compares with the owner's current id. On a bones level that is the dead
// hero's id, not the new one restmon() gave the monster, so C misses it.
//
// Both impossible() reports are steps (js/source_steps.js): a caller that can
// wait drives del_light_source_steps() with finish_steps(...,
// impossible_printer(state)) or `yield*`, so the report and its --More--
// prompts come where C prints them. del_light_source() is the synchronous
// form, which queues the report for the next message;
// scripts/level-difficulty-steps.test.mjs lists the callers that use it.
// del_light_source_async() is the form for a caller that can wait.
// C ref: light.c delete_ls(), inlined in this function's unlink.
export function* del_light_source_steps(type, id, state = game) {
    const globals = lightGlobals(state);
    if (type === LS_NONE) {
        yield new ImpossibleCall('del_light_source:type=none');
        // C then searches with a zero id.
    }
    const currentId = type === LS_OBJECT ? (id?.o_id ?? 0)
        : type === LS_MONSTER ? id.m_id : 0;
    let previous = null;
    let current = globals.light_base;
    while (current && (current.type !== type
        || current.id !== ((current.flags & LSF_NEEDS_FIXUP)
            ? currentId : id))) {
        previous = current;
        current = current.next;
    }
    if (!current) {
        // fmt_ptr((genericptr_t) id->a_obj): the union's pointer, whichever
        // member the caller set. C deletes nothing.
        yield new ImpossibleCall(
            `del_light_source: not found type=${type}, id=${fmt_ptr(id)}`);
        return;
    }
    if (previous) previous.next = current.next;
    else globals.light_base = current.next;
    current.next = null;
    state.vision_full_recalc = 1;
}

export function del_light_source(type, id, state = game) {
    finish_steps(del_light_source_steps(type, id, state), sync_impossible, state);
}

export function del_light_source_async(type, id, state = game, env = {}) {
    return finish_steps(del_light_source_steps(type, id, state),
        impossible_printer(state, env));
}

// The display, vision and object-list callees light.c calls directly
// (vision_recalc(), flush_screen(), canseemon(), canspotmon(),
// map_invisible(), place_object(), remove_object() and delay_output()). A
// caller may replace any of them through env.
function transientLightOperation(env, name, state) {
    if (env[name]) return env[name];
    return {
        visionRecalc: (control) => vision_recalc_async(control, {
            state,
            redraw: newsym,
        }),
        flushScreen: (mode) => flush_screen(mode),
        canSeeMonster: (monster) => canseemon(monster, state),
        canSpotMonster: (monster) => canspotmon(monster, state),
        mapInvisible: (x, y) => map_invisible(x, y, state),
        placeObject: (obj, x, y) => place_object(obj, x, y, { state }),
        removeObject: (obj) => remove_object(obj, { state }),
        delayOutput: () => nh_delay_output(state),
    }[name];
}

// C ref: light.c show_transient_light(). A null object is a camera flash and
// owns a range-zero LS_OBJECT node whose union member is null.
export async function show_transient_light(obj, x, y, state = game, env = {}) {
    let source = null;
    if (!obj) {
        // C skips a temporary source when permanent terrain already lights
        // this square. Otherwise each crossed camera square owns one source
        // until transient_light_cleanup() removes it.
        if (state.level?.at(x, y)?.lit) return;
        source = new_light_source(
            x, y, 0, LS_OBJECT, { a_obj: null }, state,
        );
    } else {
        for (source = state.gl?.light_base ?? null; source;
            source = source.next) {
            if (source.type === LS_OBJECT && source.id === obj) break;
        }
        if (!source || obj.where !== OBJ_FREE) {
            if (typeof env.impossible === 'function') {
                await env.impossible(obj, !source ? 'missing light source' : 'not free');
            } else {
                // C discards impossible()'s void result; its diagnostic path
                // is separate from the transient-light gameplay effects.
                await impossible(
                    `transient light ${obj.lamplit ? 'lit' : 'unlit'} ${simpleonames(obj, state)} ${otense(obj, 'are', state)} not ${!source ? 'a light source' : 'free'}?`,
                    state, env);
            }
            return;
        }
    }

    if (obj) {
        const placeObject = transientLightOperation(env, 'placeObject', state);
        // C light.c:296 places the object at gb.bhitpos, not at <x,y>.
        await placeObject(obj, state.gb.bhitpos.x, state.gb.bhitpos.y);
    } else {
        // The zeroany.a_obj member is null for camera flashes. `source.x/y`
        // are the single stored location for this transient source.
        source.x = x;
        source.y = y;
    }

    await transientLightOperation(env, 'visionRecalc', state)(0);
    await transientLightOperation(env, 'flushScreen', state)(0);

    const rangeSquared = source.range * source.range;
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1 || (monster.isgd && !monster.mx)) continue;
        if (dist2(monster.mx, monster.my, x, y) <= rangeSquared
            && await transientLightOperation(env, 'canSeeMonster', state)(monster)) {
            monster.mtemplit = 1;
        }
    }

    if (obj) {
        await transientLightOperation(env, 'delayOutput', state)();
        await transientLightOperation(env, 'removeObject', state)(obj);
    }
}

// C ref: light.c transient_light_cleanup() and discard_flashes(). Camera
// source ids use {a_obj:null}; ordinary object ids remain their direct object
// identity and are therefore retained by discard_flashes().
export async function transient_light_cleanup(state = game, env = {}) {
    await discard_flashes(state);
    if (state.vision_full_recalc)
        await transientLightOperation(env, 'visionRecalc', state)(0);

    let temporaryCount = 0;
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1) continue;
        if (monster.isgd && !monster.mx) continue;
        if (!monster.mtemplit) continue;
        monster.mtemplit = 0;
        ++temporaryCount;
        if (!await transientLightOperation(env, 'canSpotMonster', state)(monster)) {
            await transientLightOperation(env, 'mapInvisible', state)(
                monster.mx, monster.my,
            );
        }
    }
    if (temporaryCount)
        await transientLightOperation(env, 'flushScreen', state)(0);
}

// C ref: light.c discard_flashes().
async function discard_flashes(state) {
    for (let source = state.gl?.light_base ?? null; source;) {
        const next = source.next;
        if (source.type === LS_OBJECT && source.id?.a_obj === null) {
            await del_light_source_async(source.type, source.id, state);
        }
        source = next;
    }
}

// C ref: light.c save_light_sources(), its release_data() half alone. The
// port writes no level file, so what survives is the obligation to drop the
// light sources that stay with the level the hero is leaving; a lit candle on
// D:1's floor must not go on lighting a square of D:2.
//
// C's discard_flashes() call above it has no counterpart: a flash source is
// created only by expose_film() with a null object, and no path in the port
// makes one.
//
// `mon_is_local` here is light.c:373's macro `(mon)->mx > 0`, not timeout.c's
// list walk of the same name; keeping the two definitions apart is why
// js/timeout.js exports its own.
export function save_light_sources(range, state = game) {
    const globals = lightGlobals(state);
    state.vision_full_recalc = 0;
    let previous = null;
    let current = globals.light_base;
    while (current) {
        const next = current.next;
        let isGlobal;
        if (ls_has_no_id(current)) {
            // C: impossible("save_light_sources: no id! [range=%d]", range);
            sync_impossible(`save_light_sources: no id! [range=${range}]`, state);
            isGlobal = false;
        } else if (current.type === LS_OBJECT)
            isGlobal = !obj_is_local(current.id, state);
        else if (current.type === LS_MONSTER)
            isGlobal = !(current.id.mx > 0);
        else {
            // impossible("save_light_sources: bad type (%d) [range=%d]",
            // ...); this synchronous function queues the report.
            isGlobal = false;
            sync_impossible(
                `save_light_sources: bad type (${current.type}) [range=${range}]`,
                state);
        }

        if (isGlobal !== (range === RANGE_LEVEL)) {
            if (previous) previous.next = next;
            else globals.light_base = next;
            current.next = null;
        } else {
            previous = current;
        }
        current = next;
    }
}

// C ref: light.c:41-43.
const LSF_SHOW = 0x1;
const LSF_NEEDS_FIXUP = 0x2;
const LSF_IS_PROBLEMATIC = 0x4;

// C's `!ls->id.a_monst` test, true when the id union holds a null pointer.
// A camera flash (show_transient_light()) is the one source with a null
// object, which this port holds as { a_obj: null }.
function ls_has_no_id(ls) {
    return !ls.id || ls.id.a_obj === null;
}

// C ref: light.c maybe_write_ls() (570-601) with write_it TRUE, for the one
// file the port writes: a bones level. It returns, in chain order, the record
// write_ls() would write for each source of the given range. Camera flashes,
// which have no object, never exist in the port (see save_light_sources()).
export function maybe_write_ls(range, state = game) {
    return light_sources_in_range(range, state)
        .flatMap((ls) => write_ls(ls, state));
}

// The sources maybe_write_ls() (570-601) writes for `range`, in chain order,
// as live sources rather than records: a whole-game save keeps them in the
// snapshot as they are, the hero's level's from savelev_core() and the rest
// from savegamestate().
export function light_sources_in_range(range, state = game) {
    const sources = [];
    for (let ls = lightGlobals(state).light_base; ls; ls = ls.next) {
        if (ls_has_no_id(ls)) {
            sync_impossible(`maybe_write_ls: no id! [range=${range}]`, state);
            continue;
        }
        let isGlobal;
        if (ls.type === LS_OBJECT)
            isGlobal = !obj_is_local(ls.id, state);
        else if (ls.type === LS_MONSTER)
            isGlobal = !(ls.id.mx > 0);
        else {
            // This synchronous function queues the report.
            isGlobal = false;
            sync_impossible(
                `maybe_write_ls: bad type (${ls.type}) [range=${range}]`,
                state,
            );
        }
        if (isGlobal !== (range === RANGE_LEVEL)) sources.push(ls);
    }
    return sources;
}

// C ref: light.c write_ls() (633-703). The object or monster pointer is
// replaced by its id and the record is marked for relink_light_sources().
// C's checks that the id still finds the same object or monster report an
// impossible() and write the record anyway; a port source always names a
// live object or monster. Returns the records written: none for a bad type.
// C sets LSF_IS_PROBLEMATIC on the source before the write and clears it
// after, so only the record keeps it.
function write_ls(ls, state = game) {
    if (ls.type !== LS_OBJECT && ls.type !== LS_MONSTER) {
        // C: impossible("write_ls: bad type (%d)", ls->type);
        sync_impossible(`write_ls: bad type (${ls.type})`, state);
        return [];
    }
    const record = { x: ls.x, y: ls.y, range: ls.range, type: ls.type };
    // A source still awaiting relink already holds its saved id.
    if (ls.flags & LSF_NEEDS_FIXUP) return [{ ...record, flags: ls.flags, id: ls.id }];
    let problematic = 0;
    if (ls.type === LS_OBJECT) {
        if (find_oid(ls.id.o_id, state) !== ls.id) {
            // C: impossible("write_ls: can't find obj #%u!", ls->id.a_uint);
            sync_impossible(`write_ls: can't find obj #${ls.id.o_id}!`, state);
            problematic = LSF_IS_PROBLEMATIC;
        }
    } else {
        const monloc = whereis_mon(ls.id, FM_EVERYWHERE, state);
        if (monloc !== 0) {
            if (find_mid(ls.id.m_id, monloc, state) !== ls.id) {
                // C: impossible("write_ls: can't find mon%s #%u!",
                //               DEADMONSTER(mtmp) ? " because it's dead" : "",
                //               ls->id.a_uint);
                sync_impossible(
                    `write_ls: can't find mon${ls.id.mhp < 1 ? " because it's dead" : ''} #${ls.id.m_id}!`,
                    state);
                problematic = LSF_IS_PROBLEMATIC;
            }
        } else {
            // C: impossible("write_ls: stashed monst ptr not in any chain");
            sync_impossible('write_ls: stashed monst ptr not in any chain', state);
            problematic = LSF_IS_PROBLEMATIC;
        }
    }
    return [{
        ...record,
        flags: ls.flags | LSF_NEEDS_FIXUP | problematic,
        id: ls.type === LS_OBJECT ? ls.id.o_id : ls.id.m_id,
    }];
}

// C ref: light.c restore_light_sources() (478-495). Each source read is
// pushed onto gl.light_base, so the file's sources come back in reverse
// order, ahead of the sources already in the chain.
export function restore_light_sources(records, state = game) {
    const globals = lightGlobals(state);
    rest_push_each(records ?? [], (ls) => {
        ls.next = globals.light_base;
        globals.light_base = ls;
    });
}

// C ref: light.c relink_light_sources() (516-567), its ghostly arm: each
// saved id goes through restore.c's id mapping, and find_oid() or find_mid()
// then finds the restored object or monster. `idMap` maps a saved id
// straight to that restored object or monster, which is what the two
// lookups return.
export function relink_light_sources(idMap, state = game) {
    for (let ls = lightGlobals(state).light_base; ls; ls = ls.next) {
        if (!(ls.flags & LSF_NEEDS_FIXUP)) continue;
        if (ls.type !== LS_OBJECT && ls.type !== LS_MONSTER)
            throw new Error(`relink_light_sources: bad type (${ls.type})`);
        const found = idMap.get(ls.id);
        if (!found)
            throw new Error('relink_light_sources: no id mapping');
        ls.id = found;
        ls.flags &= ~LSF_NEEDS_FIXUP;
    }
}

// C ref: zap.c get_mon_location(), for a live level monster or steed.
export function get_mon_location(monster, locflags = 0, state = game) {
    if (!monster || typeof monster !== 'object') return null;
    if (monster === state.youmonst || monster === state.u?.usteed) {
        return Number.isInteger(state.u?.ux) && Number.isInteger(state.u?.uy)
            ? { x: Math.trunc(state.u.ux), y: Math.trunc(state.u.uy) }
            : null;
    }
    return monster.mx > 0 && (!monster.mburied || locflags)
        ? { x: Math.trunc(monster.mx), y: Math.trunc(monster.my) }
        : null;
}

// C ref: light.c find_mid(). Search only the lists selected by fmflags, in
// source order; the hero's synthetic monster id is 1.
export function find_mid(nid, fmflags, state = game) {
    if ((fmflags & FM_YOU) && nid === 1)
        return state.youmonst ?? null;
    if (fmflags & FM_FMON) {
        for (let monster = state.level?.monlist ?? null;
            monster; monster = monster.nmon) {
            if (monster.mhp >= 1 && monster.m_id === nid)
                return monster;
        }
    }
    if (fmflags & FM_MIGRATE) {
        for (let monster = state.gm?.migrating_mons ?? null;
            monster; monster = monster.nmon) {
            if (monster.m_id === nid) return monster;
        }
    }
    if (fmflags & FM_MYDOGS) {
        for (let monster = state.gm?.mydogs ?? null;
            monster; monster = monster.nmon) {
            if (monster.m_id === nid) return monster;
        }
    }
    return null;
}

// C ref: light.c whereis_mon(). Which of the lists selected by fmflags holds
// `mon`, as its FM_* flag, or 0. Unlike find_mid() it counts a dead monster
// still on fmon.
export function whereis_mon(mon, fmflags, state = game) {
    if ((fmflags & FM_YOU) && mon === state.youmonst)
        return FM_YOU;
    if (fmflags & FM_FMON) {
        for (let mtmp = state.level?.monlist ?? null; mtmp; mtmp = mtmp.nmon)
            if (mtmp === mon) return FM_FMON;
    }
    if (fmflags & FM_MIGRATE) {
        for (let mtmp = state.gm?.migrating_mons ?? null; mtmp; mtmp = mtmp.nmon)
            if (mtmp === mon) return FM_MIGRATE;
    }
    if (fmflags & FM_MYDOGS) {
        for (let mtmp = state.gm?.mydogs ?? null; mtmp; mtmp = mtmp.nmon)
            if (mtmp === mon) return FM_MYDOGS;
    }
    return 0;
}

// zap.c:get_obj_location(). Return null for the source's FALSE result.
export function get_obj_location(obj, locflags = 0, state = game) {
    switch (obj?.where) {
    case OBJ_INVENT:
        if (!state.u) return null;
        return { x: Math.trunc(state.u.ux), y: Math.trunc(state.u.uy) };
    case OBJ_FLOOR:
        return { x: Math.trunc(obj.ox), y: Math.trunc(obj.oy) };
    case OBJ_MINVENT:
        if (obj.ocarry?.mx)
            return { x: Math.trunc(obj.ocarry.mx), y: Math.trunc(obj.ocarry.my) };
        return null;
    case OBJ_BURIED:
        return locflags & BURIED_TOO
            ? { x: Math.trunc(obj.ox), y: Math.trunc(obj.oy) }
            : null;
    case OBJ_CONTAINED:
        return locflags & CONTAINED_TOO
            ? get_obj_location(obj.ocontainer, locflags, state)
            : null;
    default:
        return null;
    }
}

// C ref: light.c obj_merge_light_sources() (808–822). merged() has already
// added src's quantity to dest and extracted src. Attaching candles to a lit
// candelabrum passes the same object twice, preserving its burn timer.
export function obj_merge_light_sources(src, dest, env = {}) {
    const state = env.state ?? game;
    if (src !== dest) end_burn(src, true, { ...env, state });
    for (let source = lightGlobals(state).light_base; source;
        source = source.next) {
        if (source.type === LS_OBJECT && source.id === dest) {
            source.range = candle_light_range(dest);
            state.vision_full_recalc = 1;
            break;
        }
    }
}

// C ref: light.c obj_adjust_light_radius() (826-839). BUC changes to a lit
// artifact update the existing light source, preserving its object identity.
export function obj_adjust_light_radius(obj, new_radius, state = game) {
    for (let source = lightGlobals(state).light_base; source;
        source = source.next) {
        if (source.type !== LS_OBJECT || source.id !== obj) continue;
        if (new_radius !== source.range) state.vision_full_recalc = 1;
        source.range = new_radius;
        return;
    }
    // C reports an impossible() and continues when a lit object has no
    // corresponding source. Keep that diagnostic without fabricating one.
    sync_impossible(
        `obj_adjust_light_radius: can't find ${xname(obj, state)}`, state);
}

// C ref: light.c candle_light_range() (843–877). Preserve all source arms,
// including the lamp-range fallback and candelabrum bands without validation.
export function candle_light_range(obj) {
    if (obj.otyp === CANDELABRUM_OF_INVOCATION)
        return obj.spe < 4 ? 2 : obj.spe < 7 ? 3 : 4;
    if (obj.otyp === TALLOW_CANDLE || obj.otyp === WAX_CANDLE) {
        let radius = 1;
        while (radius * radius <= obj.quan && radius < MAX_RADIUS) ++radius;
        return radius;
    }
    return 3;
}

// C ref: light.c arti_light_radius() (881-911). Returns the light radius an
// artifact emits based on its BUC state. Returns 0 when the object is not
// lit or is not a light-emitting artifact.
export function arti_light_radius(obj, state = game) {
    if (!obj.lamplit || !artifact_light(obj)) return 0;
    let res = obj.blessed ? 3 : !obj.cursed ? 2 : 1;
    // If poly'd into gold dragon with embedded scales, minimum radiance;
    // otherwise worn gold DSM gives off more light than other sources.
    if (obj === state.uskin)
        res = 1;
    else if (obj.otyp === GOLD_DRAGON_SCALE_MAIL)
        ++res;
    return res;
}

// C ref: light.c arti_light_description() (913-928).  Keep the description
// beside arti_light_radius() so every light owner uses the same BUC-dependent
// wording, including a gold dragon's worn scale mail.
export function arti_light_description(obj, state = game) {
    switch (arti_light_radius(obj, state)) {
    case 4: return 'radiantly';
    case 3: return 'brilliantly';
    case 2: return 'brightly';
    case 1: return 'dimly';
    default: return 'strangely';
    }
}

// light.c:do_light_sources(). NetHack gets clear_path() and circle_data[]
// from vision.c; a caller may replace either through env.
export function do_light_sources(csRows, env = {}) {
    const state = env.state ?? game;
    const clearPath = env.clearPath ?? clear_path;
    const circleOffset = env.circleOffset ?? circle_offset;
    let atHeroRange = 0;

    for (let source = state.gl?.light_base ?? null;
        source;
        source = source.next) {
        source.flags &= ~LSF_SHOW;

        if (source.type === LS_OBJECT) {
            const position = source.range === 0
                ? { x: source.x, y: source.y }
                : get_obj_location(source.id, 0, state);
            if (position) {
                source.x = position.x;
                source.y = position.y;
                source.flags |= LSF_SHOW;
            }
        } else if (source.type === LS_MONSTER) {
            const position = get_mon_location(source.id, 0, state);
            if (position) {
                source.x = position.x;
                source.y = position.y;
                source.flags |= LSF_SHOW;
            }
        }

        const atHero = state.u?.ux === source.x && state.u?.uy === source.y;
        if (atHero) {
            if (atHeroRange >= source.range)
                source.flags &= ~LSF_SHOW;
            else
                atHeroRange = source.range;
        }

        if (!(source.flags & LSF_SHOW)) continue;

        const minY = Math.max(0, source.y - source.range);
        const maxY = Math.min(ROWNO - 1, source.y + source.range);
        for (let y = minY; y <= maxY; ++y) {
            const row = csRows[y];
            const offset = circleOffset(source.range, Math.abs(y - source.y));
            const minX = Math.max(1, source.x - offset);
            const maxX = Math.min(COLNO - 1, source.x + offset);
            for (let x = minX; x <= maxX; ++x) {
                if (atHero) {
                    if (row[x] & COULD_SEE) row[x] |= TEMP_LIT;
                } else if ((source.x === x && source.y === y)
                    || clearPath(source.x, source.y, x, y)) {
                    row[x] |= TEMP_LIT;
                }
            }
        }
    }
}

// C ref: light.c:501-511. Return the source header/count/size output parameters.
export function light_stats(headerFormat, state = game) {
    let count = 0, size = 0;
    for (let entry = state.gl?.light_base; entry; entry = entry.next) {
        count++;
        size += memoryLayout.light_source;
    }
    return { header: headerFormat.replace('%ld', String(memoryLayout.light_source)), count, size };
}

// C ref: light.c wiz_light_sources() (935-974). The recorder's ptr format is
// deliberately process-independent; all non-null C addresses render <ptr>.
export async function wiz_light_sources(state = game) {
    const lines = [
        `Mobile light sources: hero @ (${String(state.u.ux).padStart(2)},${String(state.u.uy).padStart(2)})`,
        '',
    ];
    const lightBase = state.gl?.light_base ?? null;
    if (lightBase) {
        lines.push(
            'location range flags  type    id',
            '-------- ----- ------ ----  -------',
        );
        for (let source = lightBase; source; source = source.next) {
            let type;
            if (source.type === LS_OBJECT) {
                type = 'obj';
            } else if (source.type === LS_MONSTER) {
                // light.c's file-local mon_is_local macro is mx > 0. Preserve
                // the source's local check before the youmonst identity test.
                type = source.id?.mx > 0 ? 'mon'
                    : source.id === state.youmonst ? 'you' : '<m>';
            } else {
                type = '???';
            }
            const flags = (Number(source.flags ?? 0) >>> 0)
                .toString(16).padStart(4, '0');
            // LS_OBJECT stores its pointer in a_obj; camera flashes use the
            // same union with a_obj == NULL. Other sources hold the pointed
            // object or monster directly in id.
            const pointer = source.type === LS_OBJECT
                && source.id?.a_obj === null ? null : source.id;
            lines.push(
                `  ${String(source.x).padStart(2)},${String(source.y).padStart(2)}`
                + `   ${String(source.range).padStart(2)}   0x${flags}  ${type}  ${fmt_ptr(pointer)}`,
            );
        }
    } else {
        lines.push('<none>');
    }

    // displayTtyMenuTextWindow owns the NHW_MENU lifecycle and the blocking
    // TTY dismissal corresponding to display_nhwindow(win, FALSE).
    await displayTtyMenuTextWindow(state, lines);
    return ECMD_OK;
}

// C ref: light.c light_sources_sanity_check() (605-628). Every light source
// must name an object or monster that the id lookups still find. Each failure
// is a panic(), which ends the game.
export async function light_sources_sanity_check(state = game) {
    for (let ls = lightGlobals(state).light_base; ls; ls = ls.next) {
        if (!ls.id)
            await panic('insane light source: no id!', state);
        if (ls.type === LS_OBJECT) {
            const otmp = ls.id;
            const auint = otmp.o_id;
            if (find_oid(auint, state) !== otmp)
                await panic(`insane light source: can't find obj #${auint}!`,
                    state);
        } else if (ls.type === LS_MONSTER) {
            const mtmp = ls.id;
            const auint = mtmp.m_id;
            if (find_mid(auint, FM_EVERYWHERE, state) !== mtmp)
                await panic(`insane light source: can't find mon #${auint}!`,
                    state);
        } else {
            await panic(`insane light source: bad ls type ${ls.type}`, state);
        }
    }
}
