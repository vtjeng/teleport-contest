// extension_api.js — the operations of the Phase II extension API: the
// `api` object each enabled module's install(api) and level builders
// receive. Spec: phase2/extensions/API.md, sections 1, 4 and 5 (cited
// below as "API.md, <section>"). js/extensions.js loads the modules and
// dispatches the hooks. js/display.js imports this file for
// extension_presentation(), which changes nothing in a game with no module
// enabled.
//
// Every operation copies values in and out: engine structs never reach a
// module (API.md, "Semantic Entity Views"). Every operation names its
// engine state through `state` (the game), so nothing here keeps state of
// its own between games.
//
// Entry points: make_extension_api() builds the `api` object a module's
// install(api) receives (js/extensions.js load_enabled_extensions());
// register_extension_content() builds the modules' types (js/extensions.js
// build_extension_types()); hook sites call the payload helpers
// monster_hook(), object_hook() and door_line(); js/display.js calls
// extension_presentation() for map descriptions and reflections.
//
// How the operations map onto native code. Each is a call into the engine
// function C would use for the same effect, so messages, PRNG draws and
// screen updates follow NetHack's own paths:
//
//   api.rn2 / api.displayRn2   rn2() on the core stream / rn2_on_display_rng()
//   api.pline / api.yn         ttyPline() / yn_function(q, "yn", 'n')
//   api.createObject           mksobj(), then place_object() or
//                              hold_another_object(); oname() for an artifact
//   api.consume                useup() / useupf() for a carried or floor
//                              object; inside a container, one fewer or
//                              extract_object() and obfree()
//   api.sendObject             add_to_migration() to the named level
//   api.transfer               schedule_goto(), run by deferred_goto()
//   api.teleport / api.hurtle  teleds() / dothrow.c hurtle()
//   api.map.setTerrain,        set_levltyp(), recalc_block_point(), newsym()
//     setStructure             and a vision recalculation
//   api.map.reveal             map_background(), map_trap(), map_object()
//   api.map.reflect            a display overlay (extensionRuntime.reflections)
//                              drawn at each show_glyph() and flush
//   api.monster.create         makemon() (js/makemon_create.js
//                              makemon_runtime()) with NO_MINVENT | MM_NOMSG,
//                              then tamedog() for a tame one
//   api.monster.remove / flee  mongone() (relobj() first to drop) / monflee()
//   api.monster.transfer       migrate_to_level() with MIGR_EXACT_XY
//   api.des.*                  js/sp_lev.js, the level coder that runs .lua
//                              level programs (createSpecialLevelApi())
//
// What operations answer, refuse and limit (each line stands alone; a
// TypeError is thrown at the module, false or null means no effect):
// - api.state.set: values are copied as JSON-like data; a string longer
//   than 1048576 (1 MiB) code points, a member named __proto__ or a value
//   nested too deeply throws TypeError; get of a missing key is undefined.
// - api.transfer(levelId, message, at): TypeError when the hero is already
//   on that level, message is not a string or at is not [x, y] on the map;
//   returns false while a level change is already pending (u.utotype set),
//   so a second transfer in the same command changes nothing; otherwise
//   schedule_goto() and true.
// - api.markPrize(oid): false (no change) when a prize was already marked
//   or the Sokoban prize achievement is held, or no branch is loaded.
// - api.setLock(oid, ...): false for an object that is not one of the
//   calling module's own box types (a native chest included).
// - api.monster.create: TypeError for a type not of this module; null,
//   with no random draw, when goodpos() fails at (x, y); null too when
//   makemon fails or a tame request does not take.
// - api.monster.flee(mid, turns): turns 1 to 127, else TypeError.
// - api.monster.transfer(mid, level, x, y): false for (x, y) off the map
//   (x < 1 included) or a monster that is not the module's own.
// - api.step / step_toward(): neighbours scanned row by row (dy -1..1
//   outer, dx -1..1 inner); the first square that most reduces squared
//   distance wins, so ties keep the earlier square; no diagonal through a
//   door.
// - api.map.setStructure / setTerrain: false and no change when the square
//   is not a kind they may convert (setTerrain changes only stone, room,
//   corridor, pool, moat, or a vertical or horizontal wall, so a door
//   gives false).
// - api.objects_at off the map returns []; api.monsterAt returns null.
// - api.passage: printable ASCII and newlines, at most 65536 bytes; lines
//   wrap at 76 characters, at the last space when there is one.
// - Content limits (register_extension_content(), build_object_type(),
//   build_monster_type()): namespace /^[a-z][a-z0-9_]{1,31}$/; ids
//   <namespace>:<name>; monster level 0..49, speed 0..60, ac -40..10,
//   magic_resistance 0..100, alignment -20..20, at most 6 attacks; object
//   weight and cost 0..30000; artifact cost 0..100000; an object may not
//   be like a coin, iron ball, iron chain, venom or a spellbook other
//   than the novel; a module object type starts name-known and
//   encountered (oc_name_known = oc_encountered = 1) with oc_prob 0, so it
//   is never generated at random; two modules declaring one id must give identical JSON text,
//   else the second module is refused.

import { game } from './gstate.js';
import { rn2, rn2_on_display_rng } from './rng.js';
import { ttyPline } from './tty_message.js';
import { yn_function } from './cmd.js';
import {
    ExtensionModuleError, extension_hook, extension_level_id,
    extension_runtime, has_extension_listeners, is_extension_hook,
} from './extensions.js';
import { COLOR_NAMES } from './color_data.js';
import { materialnm } from './const.js';
import {
    BALL_CLASS, CHAIN_CLASS, CHEST, COIN_CLASS, LARGE_BOX, NUM_OBJECTS, POTION_CLASS,
    RING_CLASS, SCROLL_CLASS, SPBOOK_CLASS, SPE_NOVEL, VENOM_CLASS, WAND_CLASS,
    copyObjclassEntry,
} from './objects.js';
import {
    G_NOCORPSE, G_NOGEN, G_UNIQ, LOW_PM, M1_BREATHLESS, M1_FLY, NUMMONS,
} from './monsters.js';
import { mstrength } from './mondata.js';
import { DEFAULT_PRIMARY_SYMBOLS, SYMBOL_INDEX_BY_NAME, SYM_OFF_O } from './symbol_data.js';
import { MAXPCHARS, S_darkroom, S_room } from './symbols.js';
import {
    ALTAR, AM_SHRINE, F_LOOTED, F_WARNED, S_LDWASHER, S_LPUDDING, S_LRING, T_LOOTED,
    TREE_LOOTED, TREE_SWARM,
    A_CHA, A_DEX, In_endgame, In_sokoban, MGIVENNAME, ONAME, has_mgivenname,
    has_oname,
} from './const.js';
import { Blind, Hallucination } from './youprop.js';
import { acurr } from './attrib.js';
import { In_W_tower, on_level } from './dungeon.js';
import { dungeon_at } from './dungeon_table.js';
import { back_to_glyph, cmap_to_glyph, map_glyphinfo } from './display.js';
import { glyphmap_use_color } from './display_glyphmap.js';
import { NO_COLOR } from './terminal.js';
import { selection_area } from './themerooms.js';
import {
    ACCESSIBLE, AIR, BLCORNER, BRCORNER, CLOUD, COLNO, CORR, CROSSWALL, DBWALL, DOOR,
    D_BROKEN, D_CLOSED, D_ISOPEN, D_LOCKED, D_NODOOR, D_TRAPPED, FOUNTAIN, HWALL, ICE,
    IRONBARS, IS_DOOR, IS_WALL, LADDER, LAVAPOOL, LAVAWALL, MOAT, POOL, ROOM, ROWNO, SCORR,
    SDOOR, SINK, STAIRS, STONE, THRONE, TDWALL, TLCORNER, TLWALL, TRCORNER, TREE, TRWALL,
    TUWALL, VWALL, WATER, OBJ_FLOOR, u_at,
} from './const.js';
import { BOULDER } from './objects.js';
import { m_at, place_monster, remove_monster } from './monst.js';
import { goodpos, rloc_to_async, teleds } from './teleport.js';
import { hurtle } from './dothrow.js';
import {
    canspotmon, hero_glyph_info, mon_to_glyph, newsym_async, obj_to_glyph, show_glyph_cell,
} from './display.js';
import { lcase } from './hacklib.js';
import { obj_extract_self } from './invent.js';
import { obj_stop_timers } from './timeout.js';
import { place_object } from './mkobj.js';
import { levltyp_to_name } from './cmd.js';
import { t_at } from './trap.js';
import { stairway_at } from './stairs.js';
import { cansee, recalc_block_point, vision_recalc_async } from './vision.js';
import { set_levltyp } from './terrain.js';
import { obstructed } from './lock.js';
import { S_stone } from './symbols.js';
import { GLYPH_UNEXPLORED_OFF } from './glyph_offsets.js';
import { permute_rectangles } from './extension_permute.js';
import {
    ACH_SOKO_PRIZE, GP_AVOID_MONPOS, LR_UPTELE, MIGR_EXACT_XY, MIGR_NOBREAK, MIGR_RANDOM,
    MM_ANGRY, MM_NOMSG, NO_MINVENT, OBJ_CONTAINED, OBJ_INVENT, ONAME_KNOW_ARTI, ONAME_LEVEL_DEF,
    SVALL, TEMP_LIT, UTOTYPE_NONE, W_NONDIGGABLE, W_NONPASSWALL, W_QUIVER, W_SWAPWEP, W_WEP,
    OBJ_BURIED, OBJ_MIGRATING, TIMER_OBJECT,
} from './const.js';
import { BAG_OF_TRICKS } from './objects.js';
import { The, aobjnam } from './objnam.js';
import { add_extension_artifact, discover_artifact } from './artifact.js';
import {
    add_to_container, freeinv, hold_another_object, obfree, sobj_at,
    update_inventory, useup, useupf,
} from './invent.js';
import {
    add_to_migration, bless, curse, extract_nexthere, extract_nobj, isContainer, mksobj, uncurse, weight,
} from './mkobj.js';
import { christen_monst, oname } from './do_name.js';
import { createSpecialLevelApi, create_des_coder, sp_lev_frame } from './sp_lev.js';
import { displayTtyMenuTextWindow } from './tty_menu.js';
import {
    dunlevs_in_dungeon, find_level, ledger_no, ledger_to_dlev, ledger_to_dnum, u_on_newpos,
} from './dungeon.js';
import { enexto } from './teleport.js';
import { impossible } from './pline.js';
import { liquid_flow } from './dig.js';
import { makemon_runtime } from './makemon_create.js';
import { map_background, map_object, map_trap } from './display.js';
import { migrate_to_level, tamedog } from './dog.js';
import { minliquid, mongone_async } from './mon.js';
import { monflee } from './monmove.js';
import { mpickobj, relobj } from './steal.js';
import { nhlL_newstate } from './nhlua.js';
import { place_lregion } from './mkmaze.js';
import { pooleffects } from './hack.js';
import { schedule_goto } from './do.js';
import { set_malign } from './makemon.js';

// ── api.state (API.md, "Persistent State") ──

const MAX_STRING = 1048576;
// The State's 256 levels, counted from its global part; a module's value
// starts at the fifth.
const MAX_DEPTH = 256 - 4;

// A deep JSON clone of `value` that a save can hold, or a TypeError for
// one it cannot (a `__proto__` key, a `constructor` member holding an
// object with its own `prototype`, too deep, a string too long). JSON's
// own rules make NaN, Infinity and holes null and drop undefined members.
function state_clone(value) {
    if (value === undefined) return null;
    const text = JSON.stringify(value);
    if (text === undefined) throw new SyntaxError('api.state.set: the value has no JSON form');
    const clone = JSON.parse(text);
    const check = (node, depth) => {
        if (typeof node === 'string') {
            if ([...node].length > MAX_STRING)
                throw new TypeError('api.state.set: a string is longer than 1048576 code points');
            return;
        }
        if (!node || typeof node !== 'object') return;
        if (depth > MAX_DEPTH) throw new TypeError('api.state.set: the value nests too deeply for a save');
        for (const key of Object.keys(node)) {
            if (key === '__proto__') throw new TypeError('api.state.set: a member is named __proto__');
            check(node[key], depth + 1);
        }
    };
    // JSON.parse keeps a "__proto__" key as an own property, so the check
    // sees it.
    if (value && typeof value === 'object') {
        const walk = (node) => {
            if (!node || typeof node !== 'object') return;
            for (const key of Object.keys(node)) {
                const member = node[key];
                if (key === 'constructor' && member && typeof member === 'object'
                    && Object.hasOwn(member, 'prototype'))
                    throw new TypeError('api.state.set: a constructor member has its own prototype');
                walk(member);
            }
        };
        walk(value);
    }
    check(clone, 1);
    return clone;
}

function make_state_api(state, id) {
    // Looked up on every call: undo and import replace game.extensions.
    const map = () => state.extensions.moduleState[id];
    return Object.freeze({
        get(key) {
            const current = map();
            if (!Object.hasOwn(current, key)) return undefined;
            return JSON.parse(JSON.stringify(current[key]));
        },
        set(key, value) {
            if (String(key) === '__proto__') throw new TypeError('api.state.set: the key __proto__');
            map()[String(key)] = state_clone(value);
        },
    });
}

// ── Semantic views (API.md, "Semantic Entity Views") ──


export function object_view(obj, state = game) {
    const type = state.objects[obj.otyp];
    const name = state.obj_descr[type.oc_name_idx]?.oc_name
        ?? state.obj_descr[obj.otyp]?.oc_name;
    return {
        oid: obj.o_id,
        id: name,
        type: type.mod_id ?? name,
        quantity: obj.quan,
        class: String.fromCharCode(DEFAULT_PRIMARY_SYMBOLS[SYM_OFF_O + type.oc_class]),
        material: materialnm[type.oc_material],
        called: has_oname(obj) ? ONAME(obj) : null,
        eroded: obj.oeroded ?? 0,
        artifact: extension_artifact_of(obj, state),
        locked: Boolean(obj.olocked),
        broken: Boolean(obj.obroken),
    };
}

// The module artifact id of `obj`, or null for a native artifact or none.
export function extension_artifact_of(obj, state = game) {
    for (const [id, artifact] of extension_runtime(state)?.types?.artifacts ?? [])
        if (obj.oartifact && artifact.index === obj.oartifact) return id;
    return null;
}

// API.md, `level.stashState`: the end-of-game stashes. Each branch level
// with a stashState key designates, while that key holds a positive safe
// integer oid, the uncarried container of that oid lying on that level's
// floor or buried there (the current level or a level kept in memory), or
// on migrating_objs. Anything else resolves to no stash. No module code
// runs and nothing is drawn.
export function extension_stashes(state = game) {
    const branch = extension_runtime(state)?.branch;
    if (!branch) return [];
    const moduleState = state.extensions.moduleState[branch.module.id] ?? {};
    const levels = [[state.level, state.u.uz]];
    for (const [ledger, saved] of Object.entries(state._savedLevels ?? {})) {
        const n = Number(ledger);
        levels.push([saved.level, { dnum: ledger_to_dnum(n, state), dlevel: ledger_to_dlev(n, state) }]);
    }
    const stashes = [];
    for (const { id, stashState } of branch.namespace.definition.levels) {
        const oid = stashState && moduleState[stashState];
        if (!Number.isSafeInteger(oid) || oid < 1) continue;
        const lists = levels.filter(([, uz]) => extension_level_id(uz, state) === id)
            .flatMap(([level]) => [level.objlist, level.buriedobjlist]);
        lists.push(state.gm?.migrating_objs);
        for (const list of lists) {
            let box = list;
            while (box && box.o_id !== oid) box = box.nobj;
            if (box && isContainer(box)) { stashes.push(box); break; }
        }
    }
    return stashes;
}

// API.md, `level.stashState`, "Endgame retention (do.c cant_go_back)":
// entering the endgame, before the other levels and the migrations are
// discarded, each stash on the departing level or a saved one leaves its
// level for migrating_objs, bound for its own branch level (MIGR_RANDOM,
// with that level as its origin too). Every timer on it and in it stops.
// discard_migrations() keeps it (extension_stash_kept), so the end of the
// game still finds it; no endgame level is its destination, so it never
// lands on one.
export function extension_retain_stashes(state = game) {
    const branch = extension_runtime(state)?.branch;
    const moduleState = branch && state.extensions.moduleState[branch.module.id];
    for (const box of extension_stashes(state)) {
        if (box.where === OBJ_MIGRATING) continue;
        const nested = [];
        const walk = (obj) => { for (; obj; obj = obj.nobj) { nested.push(obj); walk(obj.cobj); } };
        nested.push(box);
        walk(box.cobj);
        const holds = (level) => [level.objlist, level.buriedobjlist]
            .some((list) => { for (let o = list; o; o = o.nobj) if (o === box) return true; return false; });
        const saved = holds(state.level) ? null
            : Object.values(state._savedLevels ?? {}).find(({ level }) => holds(level));
        // A saved level's timers are kept with it; the live ones are global.
        if (saved) saved.timers = saved.timers.filter((t) => t.kind !== TIMER_OBJECT || !nested.includes(t.arg));
        else for (const obj of nested) obj_stop_timers(obj, state);
        for (const obj of nested) obj.timed = 0;
        // obj_extract_self() works on the current level; a saved level's
        // floor pile and chains are unlinked as remove_object() does.
        const level = saved?.level;
        if (!level) obj_extract_self(box, { state });
        else if (box.where === OBJ_BURIED) level.buriedobjlist = extract_nobj(box, level.buriedobjlist);
        else {
            level.objects[box.ox][box.oy] = extract_nexthere(box, level.objects[box.ox][box.oy]);
            level.objlist = extract_nobj(box, level.objlist);
        }
        add_to_migration(box, state);
        const { id } = branch.namespace.definition.levels
            .find(({ stashState }) => stashState && moduleState[stashState] === box.o_id);
        const dest = branch_level(state, id);
        [box.ox, box.oy, box.omigr_from_dnum, box.omigr_from_dlevel] = [dest.dnum, dest.dlevel, dest.dnum, dest.dlevel];
        box.owornmask = MIGR_RANDOM;
    }
}

// Whether discard_migrations() keeps migrating `obj`: an end-of-game stash.
export const extension_stash_kept = (obj, state = game) => extension_stashes(state).includes(obj);

// API.md, `api.createObject`'s `artifact` and `api.consume`: an artifact
// its module keeps (one api.consume used up) still exists, with no origin.
const ARTIFACT_ORIGINS = ['gift', 'wish', 'named', 'viadip', 'lvldef', 'bones', 'rndm'];
const kept_artifact = (info) => info.exists && ARTIFACT_ORIGINS.every((f) => !info[f]);

function keep_module_artifact(state, obj) {
    if (!extension_artifact_of(obj, state)) return;
    for (const field of ARTIFACT_ORIGINS) state.artiexist[obj.oartifact][field] = 0;
}

// Make `obj` the module artifact `id`, named as a level designer's
// artifact and known; false when the artifact exists and is not kept.
async function make_artifact(state, obj, id) {
    const artifact = extension_runtime(state).types.artifacts.get(id);
    if (artifact?.otyp !== obj.otyp)
        throw new TypeError(`api.createObject: ${JSON.stringify(id)} is no artifact of that type`);
    const info = state.artiexist[artifact.index];
    if (info.exists && !kept_artifact(info)) return false;
    info.exists = 0;
    await oname(obj, artifact.name, ONAME_LEVEL_DEF | ONAME_KNOW_ARTI, { state });
    obj.dknown = obj.known = obj.rknown = 1;
    discover_artifact(artifact.index, state);
    return true;
}

export function monster_view(mon, state = game) {
    const data = mon.data ?? state.mons[mon.mnum];
    // pmnames[MALE] (index 0) for a gendered species, else the neutral
    // name (index 2).
    const name = data.pmnames[0] ?? data.pmnames[2];
    return {
        mid: mon.m_id,
        name,
        type: data.mod_id ?? name,
        called: has_mgivenname(mon) ? MGIVENNAME(mon) : null,
        x: mon.mx,
        y: mon.my,
        peaceful: Boolean(mon.mpeaceful),
        tame: Boolean(mon.mtame),
    };
}

// ── Hook payloads (API.md, section 3) ──
//
// The hook sites in the C-named files call these with the monster or
// object the hook is about: the payload is its view plus the hook's own
// fields. With no listener for `event` they build nothing and answer
// undefined, so the site runs as NetHack's.

export async function monster_hook(event, mon, extra = {}, state = game) {
    if (!has_extension_listeners(event, state)) return undefined;
    return extension_hook(event, { ...monster_view(mon, state), ...extra }, state);
}

export async function object_hook(event, obj, extra = {}, state = game) {
    if (!has_extension_listeners(event, state)) return undefined;
    return extension_hook(event, { ...object_view(obj, state), ...extra }, state);
}

// API.md, `door_message`: the door line NetHack is about to print at
// (x, y), or the first non-empty line a listener answers in its place.
// `action` and `command` are API.md's words for what happened and what did
// it.
export async function door_line(x, y, action, command, message, state = game) {
    if (!has_extension_listeners('door_message', state)) return message;
    return await extension_hook('door_message', { x, y, level: extension_level_id(state.u.uz, state),
        action, command, message }, state) ?? message;
}

// API.md, `attack_monster` and `hero_attack_monster`: whether an attack
// of `kind` ("melee", "projectile", "magic:<name>") on `mon` goes ahead.
// attack_monster is asked first, only of a module-owned target; a hero's
// attack (`hero` true) then asks hero_attack_monster of any target.
export async function monster_attack_allowed(mon, kind, hero, state = game) {
    if (is_module_monster(mon)
        && await monster_hook('attack_monster', mon, { kind }, state) === false) return false;
    return !hero || await monster_hook('hero_attack_monster', mon, { kind }, state) !== false;
}

// The "magic:<name>" kind of a wand, spell or potion's bhitm() effect, by
// its type's name ("striking", "slow monster" ...) with API.md's own words
// where they differ.
const MAGIC_KINDS = { 'force bolt': 'striking', 'slow monster': 'slow',
    'speed monster': 'speed', 'haste self': 'speed', 'undead turning': 'turn-undead',
    'turn undead': 'turn-undead', 'teleport away': 'teleportation',
    'make invisible': 'invisibility', 'wizard lock': 'locking', knock: 'opening',
    'extra healing': 'healing' };
export function magic_kind(obj, state = game) {
    const name = state.obj_descr[state.objects[obj.otyp].oc_name_idx]?.oc_name ?? '';
    return `magic:${MAGIC_KINDS[name] ?? name.replaceAll(' ', '-')}`;
}

// A buzz() ray's kind by its type (zap.c: type % 10).
export const ray_kind = (type) => `magic:${['magic-missile', 'fire', 'cold', 'sleep', 'death',
    'lightning', 'poison-gas', 'acid'][Math.abs(type) % 10]}`;

// A module-owned monster or object type (C's `data->mod_id`).
export const is_module_monster = (mon) => Boolean(mon?.data?.mod_id);
export const is_module_object = (obj, state = game) => Boolean(state.objects[obj?.otyp]?.mod_id);

// A level's place name (API.md, `api.hero().place`).
const place_of = (uz) => `dungeon:${uz.dnum}:${uz.dlevel}`;


// API.md, `api.hero(oid?)`.
function hero_view(state, oid) {
    const { u } = state;
    const view = {
        x: u.ux,
        y: u.uy,
        blind: Boolean(Blind(u)),
        hallucinating: Boolean(Hallucination(u)),
        dex: acurr(state, A_DEX),
        cha: acurr(state, A_CHA),
        female: Boolean(state.flags.female),
        role: state.urole.name.m,
        inventory: [],
        amulet: Boolean(u.uhave?.amulet),
        dungeon: dungeon_at(u.uz.dnum, state).dname,
        level: extension_level_id(u.uz, state),
        place: place_of(u.uz),
        zone: In_endgame(u.uz, state) ? 'endgame'
            : on_level(u.uz, state.sanctum_level) ? 'sanctum'
                : In_W_tower(u.ux, u.uy, u.uz, state) ? 'wizard_tower'
                    : In_sokoban(u.uz, state) && !extension_runtime(state)?.branch ? 'sokoban'
                        : null,
    };
    for (let obj = state.invent; obj; obj = obj.nobj)
        view.inventory.push({ ...object_view(obj, state), lit: Boolean(obj.lamplit) });
    if (oid !== undefined && oid !== null) {
        const carried = (list) => {
            for (let obj = list; obj; obj = obj.nobj)
                if (obj.o_id === oid || carried(obj.cobj)) return true;
            return false;
        };
        view.carries = Number.isInteger(oid) && carried(state.invent);
    }
    return view;
}

// ── Map descriptions (API.md, `api.des.map_description`) ──
//
// Each level keeps its squares' descriptions in level.mapDescriptions,
// keyed "x,y" in absolute map coordinates, as { text, glyph?, color? }:
// the record the ai.mazesofmenace.phase2.map-descriptions.v1 Livesnap
// extension saves (phase2/state/FIELDS.md 4.1.1). The level object is what
// js/save.js savelev() keeps for a level the hero has left, so the
// descriptions stay with their level.

function check_description(text, glyph, color) {
    if (typeof text !== 'string' || text.length < 1 || text.length > 160 || /[\0\r\n]/.test(text))
        throw new TypeError('a map description\'s text is 1 to 160 characters with no NUL or line break');
    if (glyph != null && !/^[!-~]$/.test(glyph) && map_symbol_index(glyph) < 0)
        throw new TypeError(`a map description's glyph ${JSON.stringify(glyph)} is neither a printable character nor a map symbol name`);
    if (color != null && color_by_name(color) === undefined)
        throw new TypeError(`a map description's color ${JSON.stringify(color)} is no color name`);
}

// The defsyms index of a map-symbol name ("S_stone" .. "S_expl_br"), or -1.
function map_symbol_index(name) {
    if (typeof name !== 'string' || !name.startsWith('S_')) return -1;
    const index = SYMBOL_INDEX_BY_NAME[lcase(name)];
    return Number.isInteger(index) && index < MAXPCHARS ? index : -1;
}

function set_description(state, x, y, text, glyph, color, replace) {
    const level = state.level;
    level.mapDescriptions ??= {};
    const key = `${x},${y}`;
    if (!replace && Object.hasOwn(level.mapDescriptions, key))
        throw new TypeError(`api.des.map_description: (${x}, ${y}) already has a description`);
    const entry = { text };
    if (glyph != null) entry.glyph = glyph;
    if (color != null) entry.color = color;
    level.mapDescriptions[key] = entry;
}

export function map_description_at(x, y, state = game) {
    return state.level?.mapDescriptions?.[`${x},${y}`] ?? null;
}

// The presentation show_glyph() draws at (x, y) (js/display.js
// show_glyph_cell()): a reflection overlay's source, else a described
// square's own glyph and color. permuteRectangles' frames draw their
// images as they are.
export function extension_presentation(x, y, presentation, state = game) {
    const runtime = extension_runtime(state);
    if (!runtime || runtime.animating) return presentation;
    if (runtime.reflections?.has(`${x},${y}`)) {
        // What the target shows without its overlay, for refresh_reflections().
        reflection_bases(state).set(`${x},${y}`, presentation);
        const reflected = reflected_presentation(x, y, presentation, state);
        if (reflected !== presentation) return reflected;
    }
    return state.level?.mapDescriptions ? described_presentation(x, y, presentation, state)
        : presentation;
}

// A described square's own glyph and color, while the glyph to be drawn is
// exactly the square's background glyph (or dark floor over lit floor);
// anything else is drawn natively.
function described_presentation(x, y, presentation, state) {
    const description = map_description_at(x, y, state);
    if (!description || (description.glyph == null && description.color == null))
        return presentation;
    const glyph = presentation.glyph;
    const back = back_to_glyph(x, y, state);
    if (glyph !== back && !(glyph === cmap_to_glyph(S_darkroom, state)
        && back === cmap_to_glyph(S_room, state))) return presentation;
    let drawn = presentation;
    if (description.glyph != null) {
        const index = map_symbol_index(description.glyph);
        drawn = index >= 0 ? map_glyphinfo(cmap_to_glyph(index, state), state)
            : { ch: description.glyph, color: presentation.color, dec: false,
                displayCh: null, displayColor: null };
    }
    const color = description.color != null ? color_by_name(description.color)
        : presentation.color;
    const result = { ...drawn, color: glyphmap_use_color(state) ? color : NO_COLOR };
    if (result.displayCh) result.displayColor = result.color;
    Object.defineProperty(result, 'glyph', { value: glyph });
    return result;
}

// ── Level construction (API.md, section 4) ──
//
// During build(api), api.des.* and api.selection.* are the level coder's
// own des.* functions (js/sp_lev.js createSpecialLevelApi()), which take
// origin-relative coordinates as dat/*.lua does. The host's part is to
// resolve module type ids, to return views instead of engine records, and
// to add map_description.

// The level coder's des.* of the build in progress, set by
// js/extensions.js run_extension_builder().
const building = (state) => extension_runtime(state).building;

function resolved_spec(state, spec, kind) {
    if (!spec || typeof spec !== 'object' || typeof spec.id !== 'string') return spec;
    const index = kind === 'object' ? extension_object_type(state, spec.id)
        : extension_monster_type(state, spec.id);
    return index === undefined ? spec : { ...spec, id: index };
}

function make_des_api(state) {
    // In build(api), the coder of the level being built; at runtime, a
    // transient one (runtime_des()).
    const call = (name, ...args) => (building(state) ? building(state)[name](...args)
        : runtime_des(state, name, args));
    const pass = (name) => (...args) => call(name, ...args);
    const api = {};
    for (const name of ['door', 'engraving', 'exclusion', 'feature', 'ladder', 'level_flags',
        'level_init', 'levregion', 'map', 'non_diggable', 'non_passwall', 'region', 'stair',
        'teleport_region', 'terrain', 'trap']) api[name] = pass(name);
    api.object = async (spec) => {
        const obj = await call('object', resolved_spec(state, spec, 'object'));
        return obj ? object_view(obj, state) : null;
    };
    api.monster = async (spec) => {
        const mon = await call('monster', resolved_spec(state, spec, 'monster'));
        return mon ? monster_view(mon, state) : null;
    };
    api.map_description = ({ x, y, text, glyph, color }) => {
        check_description(text, glyph, color);
        const frame = building(state)?.frame ?? { xstart: 0, ystart: 0 };
        set_description(state, x + frame.xstart, y + frame.ystart, text, glyph, color, false);
    };
    return api;
}

// ── Runtime queries and effects (API.md, section 5) ──

// C's DEADMONSTER().
const DEADMONSTER = (mon) => mon.mhp < 1;

const check_square = (name, x, y) => {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x >= COLNO || y < 0 || y >= ROWNO)
        throw new TypeError(`${name}: (${x}, ${y}) is not a map square`);
};

// The live monster `mid` on the current level, or null.
function live_monster(state, mid) {
    for (let mon = state.level.monlist; mon; mon = mon.nmon)
        if (mon.m_id === mid && !DEADMONSTER(mon)) return mon;
    return null;
}

// The live monster `mid`, when its type is one the calling module declared
// (API.md, "Monster Operations").
function own_monster(state, installed, mid) {
    const mon = live_monster(state, mid);
    const id = mon?.data?.mod_id;
    return id && (installed.content?.monsters ?? []).some((spec) => spec.id === id) ? mon : null;
}

// The floor objects at (x, y), oldest placed first.
function floor_objects(state, x, y) {
    const pile = [];
    for (let obj = state.level.objects[x]?.[y] ?? null; obj; obj = obj.nexthere)
        if (obj.where === OBJ_FLOOR) pile.push(obj);
    return pile.reverse();
}

function floor_object(state, oid) {
    for (let obj = state.level.objlist; obj; obj = obj.nobj)
        if (obj.o_id === oid && obj.where === OBJ_FLOOR) return obj;
    return null;
}

// API.md, `api.step`: one step of `mon` toward (x, y), choosing among its
// neighbors in row-major order the first that most reduces dist2.
async function step_toward(state, mon, x, y) {
    if (mon.wormno || mon.mtrapped || mon === state.u.usteed || mon === state.u.ustuck)
        return false;
    let best = null;
    let bestDist = (mon.mx - x) ** 2 + (mon.my - y) ** 2;
    const fromDoor = IS_DOOR(state.level.at(mon.mx, mon.my).typ);
    for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
            const nx = mon.mx + dx;
            const ny = mon.my + dy;
            if ((!dx && !dy) || nx < 1 || nx >= COLNO || ny < 0 || ny >= ROWNO) continue;
            if (!goodpos(nx, ny, mon, 0, { state })) continue;
            if (dx && dy && (fromDoor || IS_DOOR(state.level.at(nx, ny).typ))) continue;
            const d = (nx - x) ** 2 + (ny - y) ** 2;
            if (d >= bestDist) continue;
            bestDist = d;
            best = [nx, ny];
        }
    if (!best) return false;
    const [ox, oy] = [mon.mx, mon.my];
    remove_monster(ox, oy, state);
    place_monster(mon, best[0], best[1], state);
    await newsym_async(ox, oy, { state });
    await newsym_async(best[0], best[1], { state });
    return true;
}

// API.md, `api.map.getmap`, after nhlua.c nhl_getmap().
const MAPCHR = [[STONE, ' '], [CORR, '#'], [ROOM, '.'], [HWALL, '-'], [TLCORNER, '-'],
    [TRCORNER, '-'], [BLCORNER, '-'], [BRCORNER, '-'], [CROSSWALL, '-'], [TUWALL, '-'],
    [TDWALL, '-'], [TLWALL, '-'], [TRWALL, '-'], [DBWALL, '-'], [VWALL, '|'], [DOOR, '+'],
    [AIR, 'A'], [CLOUD, 'C'], [SDOOR, 'S'], [SCORR, 'H'], [FOUNTAIN, '{'], [THRONE, '\\'],
    [SINK, 'K'], [MOAT, '}'], [POOL, 'P'], [LAVAPOOL, 'L'], [LAVAWALL, 'Z'], [ICE, 'I'],
    [WATER, 'W'], [TREE, 'T'], [IRONBARS, 'F']];

function getmap(state, x, y) {
    const loc = state.level.at(x, y);
    const flags = {};
    if (IS_DOOR(loc.typ)) {
        Object.assign(flags, { nodoor: loc.flags === D_NODOOR, broken: Boolean(loc.flags & D_BROKEN),
            isopen: Boolean(loc.flags & D_ISOPEN), closed: Boolean(loc.flags & D_CLOSED),
            locked: Boolean(loc.flags & D_LOCKED), trapped: Boolean(loc.flags & D_TRAPPED) });
    } else if (loc.typ === STAIRS || loc.typ === LADDER) {
        const stway = stairway_at(x, y, state);
        if (stway) flags.up = Boolean(stway.up);
    } else {
        // nhlua.c nhl_getmap: the other terrains' bits of levl[x][y].flags
        // (an altar's altarmask is the same field).
        const bits = loc.flags ?? 0;
        const named = {
            [ALTAR]: { shrine: AM_SHRINE }, [THRONE]: { looted: T_LOOTED },
            [TREE]: { looted: TREE_LOOTED, swarm: TREE_SWARM },
            [FOUNTAIN]: { looted: F_LOOTED, warned: F_WARNED },
            [SINK]: { pudding: S_LPUDDING, dishwasher: S_LDWASHER, ring: S_LRING },
        }[loc.typ] ?? {};
        for (const [name, bit] of Object.entries(named)) flags[name] = Boolean(bits & bit);
    }
    return {
        glyph: loc.remembered_glyph?.glyph ?? cmap_to_glyph(S_stone, state),
        typ: loc.typ,
        typ_name: levltyp_to_name(loc.typ),
        mapchr: MAPCHR.find(([typ]) => typ === loc.typ)?.[1] ?? 'x',
        seenv: loc.seenv,
        horizontal: Boolean(loc.horizontal),
        lit: Boolean(loc.lit),
        waslit: Boolean(loc.waslit),
        roomno: loc.roomno,
        edge: Boolean(loc.edge),
        candig: Boolean(loc.candig),
        has_trap: Boolean(t_at(x, y, state)),
        flags,
    };
}

// API.md, `api.map.setStructure`.
const STRUCTURES = {
    'vertical wall': [VWALL, 0], 'horizontal wall': [HWALL, 0], 'iron bars': [IRONBARS, 0],
    'secret door': [SDOOR, 0], 'closed door': [DOOR, D_CLOSED], 'locked door': [DOOR, D_LOCKED],
    'open door': [DOOR, D_ISOPEN],
};
const STRUCTURE_SOURCES = [STONE, VWALL, HWALL, SDOOR, DOOR, IRONBARS, ROOM, CORR, POOL, MOAT];

async function set_structure(state, x, y, kind) {
    check_square('api.map.setStructure', x, y);
    if (!Object.hasOwn(STRUCTURES, kind)) throw new TypeError(`api.map.setStructure: no structure ${JSON.stringify(kind)}`);
    const [typ, mask] = STRUCTURES[kind];
    const loc = state.level.at(x, y);
    if (!STRUCTURE_SOURCES.includes(loc.typ)) return false;
    if ((loc.typ === POOL || loc.typ === MOAT) && (u_at(x, y, state) || m_at(x, y, state)
        || extension_water_support_at(x, y, state) || state.level.objects[x][y])) return false;
    if (loc.typ === typ && (typ !== DOOR && typ !== SDOOR ? true : loc.flags === mask)) return false;
    if (kind !== 'open door' && (u_at(x, y, state) || await obstructed(x, y, true, state))) return false;
    set_levltyp(x, y, typ, { state });
    if (typ === DOOR || typ === SDOOR) {
        loc.flags = mask;
        const wall = (dx, dy) => IS_WALL(state.level.at(x + dx, y + dy)?.typ ?? STONE);
        loc.horizontal = (wall(-1, 0) || wall(1, 0)) && !(wall(0, -1) && wall(0, 1));
    } else loc.horizontal = typ === HWALL;
    recalc_block_point(x, y, state);
    state.vision_full_recalc = 1;
    await vision_recalc_async(0);
    await newsym_async(x, y, { state });
    return true;
}

// ── Reflections (API.md, `api.map.reflect`) ──
//
// The overlays are display state only: runtime.reflections maps each
// target square "x,y" to its source [x, y]. show_glyph() draws a target
// through reflected_presentation(); the module's reflectionState key is what
// a save keeps, and a restore rebuilds the overlays from it.

// What the source square shows a reflection: the hero, else any monster
// there, else the top floor object, as a glyph presentation; or null.
function reflected_glyph(state, sx, sy) {
    const shown = (value) => (typeof value === 'number' ? map_glyphinfo(value, state) : value);
    // API.md, `reflect`: "Hallucination substitutes random monsters or
    // objects from the display PRNG, the hero included": mon_to_glyph() and
    // obj_to_glyph() draw them so, and the hero is drawn as a monster then.
    if (u_at(sx, sy, state))
        return shown(Hallucination(state.u) ? mon_to_glyph(state.youmonst, state)
            : hero_glyph_info(state));
    const mon = m_at(sx, sy, state);
    if (mon) return shown(mon_to_glyph(mon, state));
    const top = state.level.objects[sx]?.[sy];
    if (top) return shown(obj_to_glyph(top, state));
    return null;
}

export function reflected_presentation(x, y, presentation, state = game) {
    const source = extension_runtime(state)?.reflections?.get(`${x},${y}`);
    if (!source) return presentation;
    return reflected_glyph(state, ...source) ?? presentation;
}

// API.md, `reflect`: a target is "recomputed each time the target is drawn
// and on every screen flush". js/display.js flush_screen() calls this: each
// target is drawn again from what it would show without the overlay, which
// show_glyph() leaves alone when the source shows the same as before.
// The bases are game state, which undo restores with the screen they drew.
const reflection_bases = (state) => (state.extensions.reflectionBase ??= new Map());

export function refresh_reflections(state = game) {
    const runtime = extension_runtime(state);
    for (const [at, base] of reflection_bases(state)) {
        if (!runtime.reflections.has(at)) continue;
        const [x, y] = at.split(',').map(Number);
        show_glyph_cell(x, y, base);
    }
}

async function reflect(state, sx, sy, tx, ty) {
    check_square('api.map.reflect', sx, sy);
    check_square('api.map.reflect', tx, ty);
    const runtime = extension_runtime(state);
    const at = `${tx},${ty}`;
    (runtime.reflections ??= new Map()).set(at, [sx, sy]);
    // Until the target is next drawn, its base is what the map remembers
    // there; the buffer may still hold an earlier overlay's glyph.
    const bases = reflection_bases(state);
    const memory = state.level.at(tx, ty).remembered_glyph?.glyph;
    const base = bases.get(at) ?? map_glyphinfo(memory ?? GLYPH_UNEXPLORED_OFF, state);
    const shown = reflected_glyph(state, sx, sy);
    if (shown) show_glyph_cell(tx, ty, shown);
    bases.set(at, base);
    return shown !== null;
}

async function unreflect(state, tx, ty) {
    check_square('api.map.unreflect', tx, ty);
    extension_runtime(state).reflections?.delete(`${tx},${ty}`);
    reflection_bases(state).delete(`${tx},${ty}`);
    await newsym_async(tx, ty, { state });
    return true;
}


// ── Objects wherever they lie (API.md, `api.consume`, `api.setLock`,
// `api.monster.take`, `api.sendObject`) ──

// Object `oid` in the chain `list` or inside any container in it, at any
// depth, as { obj, top }: `top` is the chain's own object holding it (the
// object itself when it lies loose), whose `where` says where it is.
function find_in(list, oid) {
    const inside = (box) => {
        for (let obj = box.cobj; obj; obj = obj.nobj) {
            const found = obj.o_id === oid ? obj : obj.cobj && inside(obj);
            if (found) return found;
        }
        return null;
    };
    for (let top = list; top; top = top.nobj) {
        const obj = top.o_id === oid ? top : top.cobj && inside(top);
        if (obj) return { obj, top };
    }
    return null;
}

// The object `oid` in the hero's pack, on this level's floor, buried here
// or in a monster's pack here, with where it was found ('invent', 'floor',
// 'buried', or the monster).
function find_object(state, oid, places = ['invent', 'floor', 'buried', 'minvent']) {
    const lists = { invent: state.invent, floor: state.level.objlist,
        buried: state.level.buriedobjlist };
    for (const place of places) {
        if (place !== 'minvent') {
            const found = find_in(lists[place], oid);
            if (found) return { ...found, place };
            continue;
        }
        for (let mon = state.level.monlist; mon; mon = mon.nmon) {
            const found = !DEADMONSTER(mon) && find_in(mon.minvent, oid);
            if (found) return { ...found, place: mon };
        }
    }
    return null;
}

// Take `obj` out of whatever holds it, as obj_extract_self() does, and
// recompute the weight of each container it was in.
async function extract_object(state, obj) {
    const boxes = [];
    for (let box = obj.ocontainer; obj.where === OBJ_CONTAINED && box; box = box.ocontainer) {
        boxes.push(box);
        if (box.where !== OBJ_CONTAINED) break;
    }
    await obj_extract_self(obj, { state });
    for (const box of boxes) box.owt = weight(box, { state });
}

// A native object type by the name the game prints, or a module type by
// its content id (API.md, `api.createObject`).
function object_type_of(state, id) {
    const index = typeof id === 'string' ? extension_object_type(state, id)
        ?? native_object_index(state, id) : -1;
    if (index === undefined || index < 1)
        throw new TypeError(`no object type ${JSON.stringify(id)}`);
    return index;
}

// mksobj(otyp, FALSE, FALSE) and the explicit overrides (API.md,
// `api.createObject`, `api.monster.create`'s inventory): no draw of its own.
async function make_object(state, { id, quantity, spe, buc }) {
    const obj = mksobj(object_type_of(state, id), false, false, { state });
    if (quantity !== undefined) obj.quan = quantity;
    if (spe !== undefined) obj.spe = spe;
    if (buc === 'blessed') await bless(obj, { state });
    else if (buc === 'cursed') await curse(obj, { state });
    else if (buc === 'uncursed') await uncurse(obj, { state });
    obj.owt = weight(obj, { state });
    return obj;
}

// API.md, `api.createObject`.
async function create_object(state, spec, x, y) {
    const obj = await make_object(state, spec);
    if (spec.artifact !== undefined && !await make_artifact(state, obj, spec.artifact)) {
        obfree(obj, null, { state });
        return null;
    }
    if (x !== undefined) {
        check_square('api.createObject', x, y);
        await place_object(obj, x, y, { state });
        await newsym_async(x, y, { state });
        return object_view(obj, state);
    }
    const held = await hold_another_object(obj, 'Oops!  %s out of your grasp!',
        The(aobjnam(obj, 'slip', state), state), null, { state });
    return held && held.where === OBJ_INVENT ? object_view(held, state) : null;
}

// API.md, `api.setLock`.
async function set_lock(state, installed, oid, lock, known) {
    if (!['locked', 'unlocked', 'broken'].includes(lock))
        throw new TypeError(`api.setLock: no lock state ${JSON.stringify(lock)}`);
    if (known !== undefined && known !== null && typeof known !== 'boolean')
        throw new TypeError('api.setLock: known must be true, false or null');
    const found = find_object(state, oid);
    const type = found && state.objects[found.obj.otyp];
    if (!type?.mod?.isBox || !own_type(installed, 'objects', type.mod_id)) return false;
    const box = found.obj;
    box.olocked = lock === 'locked' ? 1 : 0;
    box.obroken = lock === 'broken' ? 1 : 0;
    if (known !== undefined && known !== null) box.lknown = known ? 1 : 0;
    if (found.place === 'invent') update_inventory({ state });
    else if (found.place === 'floor' && found.top.where === OBJ_FLOOR)
        await newsym_async(found.top.ox, found.top.oy, { state });
    return true;
}

// API.md, `api.markPrize`: Sokoban's prize, as sp_lev.c create_object()
// makes it for `achievement = true`.
function mark_prize(state, oid) {
    const achieveo = state.context.achieveo;
    const found = find_object(state, oid);
    if (!found || !extension_runtime(state).branch || achieveo.soko_prize_oid
        || (state.u.uachieved ?? []).some((a) => Math.abs(a) === ACH_SOKO_PRIZE)) return false;
    achieveo.soko_prize_oid = found.obj.o_id;
    achieveo.soko_prize_otyp = found.obj.otyp;
    found.obj.nomerge = 1;
    return true;
}

// API.md, `api.consume`: one of the object, carried unworn, in a
// container carried or on the floor, or loose on the floor.
async function consume(state, oid) {
    const found = find_object(state, oid, ['invent', 'floor']);
    if (!found) return false;
    const { obj, top, place } = found;
    if (obj === top && place === 'invent' && obj.owornmask & ~(W_WEP | W_QUIVER | W_SWAPWEP))
        return false;
    keep_module_artifact(state, obj);
    if (obj !== top) {
        if (obj.quan > 1) {
            obj.quan--;
            obj.owt = weight(obj, { state });
            for (let box = obj.ocontainer; box; box = box.ocontainer) {
                box.owt = weight(box, { state });
                if (box.where !== OBJ_CONTAINED) break;
            }
        } else {
            await extract_object(state, obj);
            obfree(obj, null, { state });
        }
        if (place === 'invent') update_inventory({ state });
    } else if (place === 'invent') {
        await useup(obj, { state });
    } else {
        await useupf(obj, 1, { state });
    }
    return true;
}

// API.md, `api.sendObject`: off to another branch level by migration, as
// ship_object() sends what falls through a trap door.
async function send_object(state, oid, levelId) {
    const dest = branch_level(state, levelId);
    const found = find_object(state, oid, ['floor']);
    if (!found || on_level(dest, state.u.uz)) return false;
    const { obj, top } = found;
    const [x, y] = [top.ox, top.oy];
    await extract_object(state, obj);
    add_to_migration(obj, state);
    obj.ox = dest.dnum;
    obj.oy = dest.dlevel;
    obj.owornmask = MIGR_RANDOM | MIGR_NOBREAK;
    await newsym_async(x, y, { state });
    return true;
}

// ── Levels by name (API.md, `api.transfer`) ──

// A level of the replaced branch by its id, as a d_level, or a TypeError.
function branch_level(state, levelId) {
    const ids = extension_runtime(state).branch?.namespace.definition.levels.map((l) => l.id) ?? [];
    const level = ids.includes(levelId) ? find_level(levelId, state) : null;
    if (!level) throw new TypeError(`no level ${JSON.stringify(levelId)} in the branch`);
    return { ...level.dlevel };
}

// A branch level id, or a place "dungeon:<dnum>:<dlevel>", as a d_level.
function level_by_name(state, name) {
    const place = /^dungeon:(\d+):(\d+)$/.exec(String(name));
    if (!place) return branch_level(state, name);
    const [dnum, dlevel] = [Number(place[1]), Number(place[2])];
    if (dnum >= state.dungeons.length || dlevel < 1
        || dlevel > dunlevs_in_dungeon({ dnum, dlevel: 1 }, state))
        throw new TypeError(`no level at ${name}`);
    return { dnum, dlevel };
}

// API.md, `level.floatState`: whether the current level's float square,
// [x, y] in its module's state, is (x, y). Only a pair supports: "Any other
// value (null, undefined, non-pair) provides no support." (x, y) is a map
// square, so a pair equal to it is in range.
export function extension_water_support_at(x, y, state = game) {
    const runtime = extension_runtime(state);
    const id = runtime?.branch && extension_level_id(state.u.uz, state);
    const key = id && runtime.branch.namespace.definition.levels.find((l) => l.id === id)?.floatState;
    const at = key && state.extensions.moduleState[runtime.branch.module.id]?.[key];
    return Array.isArray(at) && at.length === 2 && at[0] === x && at[1] === y;
}

// A hero landing square API.md's teleport and transfer accept: open
// ground, or a float square on water, with no monster.
const open_landing = (state, x, y) => !m_at(x, y, state) && (ACCESSIBLE(state.level.at(x, y).typ)
    || ((state.level.at(x, y).typ === POOL || state.level.at(x, y).typ === MOAT)
        && extension_water_support_at(x, y, state)));

// API.md, `api.transfer`. Returns false, changing nothing, while a
// transfer or other level change is already pending (u.utotype set): the
// first transfer of a command stands.
async function transfer(state, levelId, message, at) {
    const dest = level_by_name(state, levelId);
    if (on_level(dest, state.u.uz)) throw new TypeError('api.transfer: the hero is on that level');
    if (typeof message !== 'string') throw new TypeError('api.transfer: the message must be a string');
    if (at !== undefined && (!Array.isArray(at) || at.length !== 2
        || !at.every(Number.isInteger) || at[0] < 1 || at[0] >= COLNO || at[1] < 0 || at[1] >= ROWNO))
        throw new TypeError('api.transfer: at must be [x, y] on the map');
    if (state.u.utotype) return false;
    schedule_goto(dest, UTOTYPE_NONE, null, message || null, state);
    // The landing is game state a save must keep (js/do.js
    // deferred_goto() consumes it).
    if (at) state.extensions.transferAt = [...at];
    return true;
}

// js/do.js deferred_goto(), after goto_level() and its level_travel
// listeners: move the hero to api.transfer's `at`, or the nearest open
// square to it.
export async function extension_transfer_landing(state = game) {
    const [x, y] = state.extensions.transferAt;
    delete state.extensions.transferAt;
    const cc = open_landing(state, x, y) ? { x, y } : enexto(x, y, state.youmonst.data, { state });
    if (!cc) return impossible('extension hero transfer could not use its requested landing', state);
    const [ox, oy] = [state.u.ux, state.u.uy];
    await u_on_newpos(cc.x, cc.y, state);
    await newsym_async(ox, oy, { state });
    state.vision_full_recalc = 1;
    await vision_recalc_async(0);
    await newsym_async(cc.x, cc.y, { state });
}

// API.md, `api.teleport()`: a square as u_on_rndspot(1) picks one for an
// arrival from below, by place_lregion() over the level's up region.
async function teleport_anywhere(state) {
    const r = state.updest ?? {};
    let landed = false;
    await place_lregion(r.lx, r.ly, r.hx, r.hy, r.nlx, r.nly, r.nhx, r.nhy, LR_UPTELE, null, state,
        { placeHero: async (x, y) => { landed = true; await teleds(x, y, 0, state); } });
    return landed;
}

// ── Map operations (API.md, "Map Operations") ──

// API.md, `api.map.isLit`: lit, or reached by a light source (vision's
// TEMP_LIT).
const is_lit = (state, x, y) => Boolean(state.level.at(x, y).lit
    || (state.viz_array?.[y]?.[x] & TEMP_LIT));

// API.md, `api.map.reveal`: detect.c premap_detect() over the rectangle.
async function reveal(state, x1, y1, x2, y2) {
    check_square('api.map.reveal', x1, y1);
    check_square('api.map.reveal', x2, y2);
    if (x1 > x2 || y1 > y2) throw new TypeError('api.map.reveal: the rectangle is inside out');
    for (let x = x1; x <= x2; x++)
        for (let y = y1; y <= y2; y++) {
            const loc = state.level.at(x, y);
            // rm.h's wall_info is the flags field (js/mklev.js
            // premap_detect()).
            if (loc.typ === STONE && (loc.flags & (W_NONDIGGABLE | W_NONPASSWALL))) continue;
            loc.seenv = SVALL;
            if (!cansee(x, y, state)) loc.waslit = true;
            if (loc.typ === SDOOR) loc.flags = 0;
            map_background(x, y, 1, state);
            const boulder = sobj_at(BOULDER, x, y, state);
            if (boulder) map_object(boulder, 1, state);
        }
    // level.traps is C's ftrap chain in order, as js/mklev.js premap_detect()
    // walks it.
    for (const trap of state.level.traps)
        if (trap.tx >= x1 && trap.tx <= x2 && trap.ty >= y1 && trap.ty <= y2) {
            trap.tseen = 1;
            map_trap(trap, 1, state);
        }
    for (let x = x1; x <= x2; x++)
        for (let y = y1; y <= y2; y++)
            if (cansee(x, y, state) || u_at(x, y, state)) await newsym_async(x, y, { state });
}

// API.md, `api.map.setTerrain`.
const TERRAINS = { floor: ROOM, pool: POOL, moat: MOAT };
async function set_terrain(state, x, y, kind) {
    check_square('api.map.setTerrain', x, y);
    if (!Object.hasOwn(TERRAINS, kind)) throw new TypeError(`api.map.setTerrain: no terrain ${JSON.stringify(kind)}`);
    const loc = state.level.at(x, y);
    const typ = TERRAINS[kind];
    if (![STONE, ROOM, CORR, POOL, MOAT, VWALL, HWALL].includes(loc.typ) || loc.typ === typ) return false;
    set_levltyp(x, y, typ, { state });
    loc.flags = 0;
    loc.horizontal = 0;
    recalc_block_point(x, y, state);
    state.vision_full_recalc = 1;
    if (typ !== ROOM) await liquid_flow(x, y, typ, t_at(x, y, state), null, state);
    else if (u_at(x, y, state)) await pooleffects(false, state);
    else if (m_at(x, y, state)) await minliquid(m_at(x, y, state), { state });
    await vision_recalc_async(0);
    await newsym_async(x, y, { state });
    return true;
}

// ── Monster operations (API.md, "Monster Operations") ──

const own_type = (installed, kind, id) => Boolean(id)
    && (installed.content?.[kind] ?? []).some((spec) => spec.id === id);

// API.md, `api.monster.create`.
async function create_monster(state, installed, { id, peaceful, tame, inventory = [] }, x, y) {
    const mndx = own_type(installed, 'monsters', id) ? extension_monster_type(state, id) : undefined;
    if (mndx === undefined) throw new TypeError(`api.monster.create: ${JSON.stringify(id)} is no type of this module`);
    check_square('api.monster.create', x, y);
    if (!Array.isArray(inventory)) throw new TypeError('api.monster.create: inventory must be an array');
    for (const item of inventory) object_type_of(state, item?.id);
    const data = state.mons[mndx];
    if (!goodpos(x, y, { data, mnum: mndx }, GP_AVOID_MONPOS, { state })) return null;
    const mon = await makemon_runtime(data, x, y,
        NO_MINVENT | MM_NOMSG | (peaceful === false ? MM_ANGRY : 0), { state });
    if (!mon) return null;
    if (peaceful === true && tame !== true) {
        mon.mpeaceful = 1;
        set_malign(mon, state);
    }
    if (tame === true) {
        await tamedog(mon, null, false, { state });
        if (!mon.mtame) {
            await mongone_async(mon, { state });
            return null;
        }
    }
    for (const item of inventory) mpickobj(mon, await make_object(state, item), { state });
    return monster_view(mon, state);
}

// API.md, `api.monster.stow`.
async function stow(state, mon, oid, containerOid) {
    const pack = [];
    for (let obj = mon.minvent; obj; obj = obj.nobj) pack.push(obj);
    const item = pack.find((obj) => obj.o_id === oid);
    const box = pack.find((obj) => obj.o_id === containerOid);
    const type = box && state.objects[box.otyp];
    if (!item || !box || item === box || !isContainer(box) || box.otyp === BAG_OF_TRICKS
        || type.mod?.holds === false || item.owornmask) return false;
    await obj_extract_self(item, { state });
    await add_to_container(box, item, { state });
    box.owt = weight(box, { state });
    await newsym_async(mon.mx, mon.my, { state });
    return true;
}

// API.md, `api.monster.take`: from the hero's pack or this level's floor,
// at any depth of containers.
async function take(state, mon, oid) {
    const found = find_object(state, oid, ['invent', 'floor']);
    if (!found || found.obj.owornmask) return false;
    const { obj, top, place } = found;
    if (obj === top && place === 'invent') await freeinv(obj, { state });
    else await extract_object(state, obj);
    if (place === 'invent') update_inventory({ state });
    else if (top.where === OBJ_FLOOR) await newsym_async(top.ox, top.oy, { state });
    mpickobj(mon, obj, { state });
    return true;
}

// API.md, `api.monster.transfer`: off by migration to (x, y) on the level,
// or a monster already migrating redirected there.
async function transfer_monster(state, installed, mid, levelId, x, y) {
    const dest = level_by_name(state, levelId);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x >= COLNO || y < 0 || y >= ROWNO)
        return false;
    const mon = own_monster(state, installed, mid);
    if (mon) {
        await migrate_to_level(mon, ledger_no(dest, state), MIGR_EXACT_XY, { x, y }, { state });
        return true;
    }
    for (let m = state.gm?.migrating_mons; m; m = m.nmon) {
        if (m.m_id !== mid || !own_type(installed, 'monsters', m.data?.mod_id)) continue;
        m.mtrack[1].x = x;
        m.mtrack[1].y = y;
        m.mtrack[0].x = MIGR_EXACT_XY;
        m.mux = dest.dnum;
        m.muy = dest.dlevel;
        return true;
    }
    return false;
}

// API.md, `api.passage`: lore in a text window, as read_tribute() shows a
// novel's passage.
async function passage(state, text) {
    if (typeof text !== 'string' || !/^[\x20-\x7e\n]*$/.test(text) || text.length > 65536)
        throw new TypeError('api.passage: the text is printable ASCII and newlines, at most 65536 bytes');
    const lines = [];
    for (let line of text.replace(/\n$/, '').split('\n')) {
        while (line.length > 76) {
            const cut = line.lastIndexOf(' ', 76);
            lines.push(line.slice(0, cut > 0 ? cut : 76));
            line = line.slice(cut > 0 ? cut + 1 : 76);
        }
        lines.push(line);
    }
    await displayTtyMenuTextWindow(state, lines);
}

// ── api.des.* outside build(api) (API.md, section 4) ──
//
// A transient level coder with the map origin at (0, 0) and the whole map
// as its window, and no room; the level's live flags, which the coder's
// set-up resets, are put back, and the coder does not outlive the call.
async function runtime_des(state, name, args) {
    const flags = { ...state.level.flags };
    const before = state.gc?.coder ?? null;
    const des = createSpecialLevelApi(state, { align: ['law', 'neutral', 'chaos'],
        nud: nhlL_newstate(state) });
    const frame = sp_lev_frame(state);
    const saved = { ...frame };
    try {
        create_des_coder(state);
        Object.assign(frame, { xstart: 0, ystart: 0, xsize: COLNO, ysize: ROWNO });
        Object.assign(state, { xstart: 0, ystart: 0, xsize: COLNO, ysize: ROWNO });
        const result = await des[name](...args);
        // A runtime trap is shown at once (API.md, `api.des.trap`).
        const spec = args[0];
        const [tx, ty] = spec?.coord ?? [spec?.x, spec?.y];
        if (name === 'trap' && Number.isInteger(tx)) await newsym_async(tx, ty, { state });
        return result;
    } finally {
        Object.assign(state.level.flags, flags);
        Object.assign(frame, saved);
        Object.assign(state, { xstart: saved.xstart, ystart: saved.ystart,
            xsize: saved.xsize, ysize: saved.ysize });
        state.gc.coder = before;
    }
}

// ── Building the api object ──

export function make_extension_api(state, installed) {
    const runtime = extension_runtime(state);
    runtime.listeners ??= {};
    const api = {
        state: make_state_api(state, installed.module.id),
        // API.md, section 3: listeners run in installed order, then
        // registration order.
        on(event, callback) {
            if (!is_extension_hook(event)) throw new TypeError(`api.on: no hook named ${event}`);
            if (typeof callback !== 'function') throw new TypeError('api.on: the listener must be a function');
            (runtime.listeners[event] ??= []).push(callback);
        },
        // API.md, "Core & Inventory Operations".
        moves: () => state.moves,
        rn2: (n) => rn2(n),
        displayRn2: (n) => rn2_on_display_rng(n, state),
        pline: async (text) => { await ttyPline(String(text), state); },
        yn: async (question) => yn_function(String(question), 'yn', 'n', false, state),
    };
    Object.assign(api, {
        // API.md, "Core & Inventory Operations": each a call into the
        // engine function the section names (above).
        passage: (text) => passage(state, text),
        createObject: (spec, x, y) => create_object(state, spec, x, y),
        setLock: (oid, lock, known) => set_lock(state, installed, oid, lock, known),
        markPrize: (oid) => mark_prize(state, oid),
        consume: (oid) => consume(state, oid),
        sendObject: (oid, levelId) => send_object(state, oid, levelId),
        transfer: (levelId, message, at) => transfer(state, levelId, message, at),
    });
    api.map = {};
    // API.md, "Monster Operations": the calling module's own monsters.
    const mine = (mid) => own_monster(state, installed, mid);
    api.monster = {
        name: async (mid, text) => {
            const mon = mine(mid);
            if (!mon || typeof text !== 'string' || !text) return false;
            christen_monst(mon, text, { state });
            await newsym_async(mon.mx, mon.my, { state });
            return true;
        },
        create: (spec, x, y) => create_monster(state, installed, spec ?? {}, x, y),
        remove: async (mid, drop) => {
            const mon = mine(mid);
            if (!mon) return false;
            if (drop === true) await relobj(mon, 1, false, { state });
            await mongone_async(mon, { state });
            return true;
        },
        inventory: (mid) => {
            const items = [];
            for (let obj = mine(mid)?.minvent; obj; obj = obj.nobj) items.push(object_view(obj, state));
            return items;
        },
        stow: async (mid, oid, containerOid) => Boolean(mine(mid))
            && stow(state, mine(mid), oid, containerOid),
        take: async (mid, oid) => Boolean(mine(mid)) && take(state, mine(mid), oid),
        anger: async (mid) => {
            const mon = mine(mid);
            if (!mon?.mpeaceful || mon.mtame) return false;
            mon.mpeaceful = 0;
            set_malign(mon, state);
            return true;
        },
        flee: async (mid, turns) => {
            if (!Number.isInteger(turns) || turns < 1 || turns > 127)
                throw new TypeError('api.monster.flee: turns must be 1 to 127');
            const mon = mine(mid);
            if (!mon) return false;
            await monflee(mon, turns, true, false, { state });
            return true;
        },
        transfer: (mid, levelId, x, y) => transfer_monster(state, installed, mid, levelId, x, y),
    };
    api.des = make_des_api(state);
    api.selection = { area: (x1, y1, x2, y2) => selection_area(x1, y1, x2, y2) };
    api.hero = (oid) => hero_view(state, oid);
    api.monsters = () => {
        const seen = [];
        for (let mon = state.level.monlist; mon; mon = mon.nmon)
            if (!DEADMONSTER(mon) && canspotmon(mon, state)) seen.push(monster_view(mon, state));
        return seen;
    };
    api.objects_at = (x, y) => (Number.isInteger(x) && Number.isInteger(y) && x >= 1
        && x < COLNO && y >= 0 && y < ROWNO
        ? floor_objects(state, x, y).map((obj) => object_view(obj, state)) : []);
    api.monsterAt = (x, y) => {
        const mon = Number.isInteger(x) && Number.isInteger(y) ? m_at(x, y, state) : null;
        return mon && !DEADMONSTER(mon) ? monster_view(mon, state) : null;
    };
    api.step = async (mid, x, y) => {
        const mon = live_monster(state, mid);
        return mon ? step_toward(state, mon, x, y) : false;
    };
    api.shove = async (mid, x, y) => {
        const mon = live_monster(state, mid);
        if (!mon || mon.wormno || mon.mtrapped || mon === state.u.usteed || mon === state.u.ustuck
            || u_at(x, y, state) || (mon.mx === x && mon.my === y)
            || !goodpos(x, y, mon, 0, { state })) return false;
        await rloc_to_async(mon, x, y, { state });
        return true;
    };
    api.moveObject = async (oid, x, y) => {
        const obj = floor_object(state, oid);
        if (!obj || obj.otyp === BOULDER || obj === state.uball || obj === state.uchain
            || !Number.isInteger(x) || !Number.isInteger(y)
            || !ACCESSIBLE(state.level.at(x, y)?.typ ?? STONE)) return false;
        const [ox, oy] = [obj.ox, obj.oy];
        await obj_extract_self(obj, { state });
        await place_object(obj, x, y, { state });
        await newsym_async(ox, oy, { state });
        await newsym_async(x, y, { state });
        return true;
    };
    // API.md, `api.teleport(x, y)`: teleds() onto an open square or a
    // float; with no arguments, onto a square of the level's up region
    // (teleport_anywhere()).
    api.teleport = async (...args) => {
        if (!args.length) return teleport_anywhere(state);
        const [x, y] = args;
        check_square('api.teleport', x, y);
        if (!open_landing(state, x, y)) return false;
        await teleds(x, y, 0, state); // TELEDS_NO_FLAGS
        return true;
    };
    // API.md, `api.hurtle`: dothrow.c hurtle(dx, dy, distance, FALSE).
    api.hurtle = async (dx, dy, distance) => { await hurtle(dx, dy, distance, false, state); };
    api.map.setDescription = async (x, y, text, color, glyph) => {
        check_square('api.map.setDescription', x, y);
        const old = map_description_at(x, y, state);
        if (text === null) {
            if (color != null || glyph != null)
                throw new TypeError('api.map.setDescription: clearing takes no color or glyph');
            if (!old) return false;
            delete state.level.mapDescriptions[`${x},${y}`];
        } else {
            check_description(text, glyph, color);
            const entry = { text, ...(glyph != null && { glyph }), ...(color != null && { color }) };
            if (old && JSON.stringify(old) === JSON.stringify(entry)) return false;
            set_description(state, x, y, text, glyph, color, true);
        }
        await newsym_async(x, y, { state });
        return true;
    };
    api.monster.current = (mid) => {
        const mon = own_monster(state, installed, mid);
        return mon ? { ...monster_view(mon, state), hp: mon.mhp, max_hp: mon.mhpmax } : null;
    };
    Object.assign(api.map, {
        getmap: (x, y) => { check_square('api.map.getmap', x, y); return getmap(state, x, y); },
        canSee: async (x, y) => {
            check_square('api.map.canSee', x, y);
            if (state.vision_full_recalc) await vision_recalc_async(0);
            return !Blind(state.u) && Boolean(cansee(x, y, state));
        },
        isLit: (x, y) => { check_square('api.map.isLit', x, y); return is_lit(state, x, y); },
        reveal: (x1, y1, x2, y2) => reveal(state, x1, y1, x2, y2),
        setTerrain: (x, y, kind) => set_terrain(state, x, y, kind),
        setStructure: (x, y, kind) => set_structure(state, x, y, kind),
        reflect: (sx, sy, tx, ty) => reflect(state, sx, sy, tx, ty),
        unreflect: (tx, ty) => unreflect(state, tx, ty),
        permuteRectangles: (rectangles, order, options) =>
            permute_rectangles(state, rectangles, order, options),
    });
    return api;
}

// ── Content types (API.md, "export const content", "Types made `like` a
// native one", "Where types go") ──
//
// A module type is a copy of its `like` entry with the module's fields
// laid over it. js/allmain.js newgame_pre_mklev() calls this once the
// native tables are initialized (after init_artifacts()), before the first
// level is made; no random number is drawn. Each type is appended after
// its table's terminator, so every NetHack loop over the native types,
// which stops at NUMMONS or NUM_OBJECTS or at the terminator, never meets
// one, and a type's index is above every native index, which is all that
// API.md's two tests by index (golemhp(), the baby-dragon hit points) ask
// of it. A save names a type by its `mod:` key, never by its index.
// Each record carries `mod_id`, its content id, which is how the host and
// the hooks tell a module type from a native one (C's `data->mod_id`).

// include/monattk.h and include/monflag.h values, by the API's names.
const ATTACK_TYPES = { claw: 1, bite: 2, kick: 3, butt: 4, touch: 5, sting: 6,
    hug: 7, spit: 10, breath: 12, gaze: 15, tentacle: 16, weapon: 254 };
const DAMAGE_TYPES = { physical: 0, magic_missile: 1, fire: 2, cold: 3, sleep: 4,
    shock: 6, poison: 7, acid: 8, blind: 11, stun: 12, slow: 13, paralyze: 14,
    drain_life: 15, drain_energy: 16, wound_legs: 17, stick: 19, rust: 24,
    confuse: 25, drain_dexterity: 30, drain_constitution: 31, disease: 33,
    decay: 34, hallucinate: 36, corrode: 42 };
const RESISTANCES = { fire: 0x01, cold: 0x02, sleep: 0x04, disintegration: 0x08,
    shock: 0x10, poison: 0x20, acid: 0x40, stone: 0x80 };
const SOUNDS = { silent: 0, bark: 1, mew: 2, roar: 3, growl: 5, squeak: 6,
    squawk: 7, chirp: 8, hiss: 9, buzz: 10, grunt: 11, neigh: 12, moo: 13, wail: 14 };
const M1_DIET = 0xE0000000; // M1_CARNIVORE | M1_HERBIVORE | M1_METALLIVORE
const DIETS = { none: 0, carnivore: 0x20000000, herbivore: 0x40000000,
    omnivore: 0x60000000, metal: 0x80000000 };
const G_GENO = 0x0020;
const COLOR_EXCLUDED = ['no color', 'transparent'];

function color_by_name(name) {
    if (COLOR_EXCLUDED.includes(name)) return undefined;
    return COLOR_NAMES.find((entry) => entry.name === name)?.color;
}

// A native object type as the game prints its name: its oc_name, or for a
// potion, scroll, wand, ring or spellbook "<class> of <name>" ("potion of
// water", "wand of striking"); the plain "novel" is the novel.
function native_object_index(state, name) {
    const prefix = { [POTION_CLASS]: 'potion of ', [SCROLL_CLASS]: 'scroll of ',
        [WAND_CLASS]: 'wand of ', [RING_CLASS]: 'ring of ', [SPBOOK_CLASS]: 'spellbook of ' };
    for (let i = 1; i < NUM_OBJECTS; i++) {
        const own = state.obj_descr[i]?.oc_name;
        if (!own) continue;
        const cls = state.objects[i].oc_class;
        if (own === name || (prefix[cls] && prefix[cls] + own === name)) return i;
    }
    return -1;
}

function native_monster_index(state, name) {
    for (let i = LOW_PM; i < NUMMONS; i++)
        if (state.mons[i].pmnames.includes(name)) return i;
    return -1;
}

function ranged_int(module, spec, field, low, high) {
    const value = spec[field];
    if (value === undefined) return undefined;
    if (!Number.isInteger(value) || value < low || value > high)
        throw new ExtensionModuleError(module.id, `${spec.id}: ${field} must be an integer from ${low} to ${high}`);
    return value;
}

const PLAIN_NAME = /^[\x20-\x7e]{1,40}$/;
const default_name = (id) => id.slice(id.indexOf(':') + 1).replaceAll('_', ' ');

function build_object_type(state, module, namespace, spec) {
    const refuse = (rule) => { throw new ExtensionModuleError(module.id, `${spec.id}: ${rule}`); };
    const like = native_object_index(state, spec.like);
    if (like < 0) refuse(`like ${JSON.stringify(spec.like)} is no NetHack object type`);
    const proto = state.objects[like];
    if ((proto.oc_class === SPBOOK_CLASS && like !== SPE_NOVEL)
        || [COIN_CLASS, BALL_CLASS, CHAIN_CLASS, VENOM_CLASS].includes(proto.oc_class))
        refuse(`an object may not be like ${spec.like}`);
    const name = spec.name ?? default_name(spec.id);
    if (!PLAIN_NAME.test(name) || name.includes(':')) refuse('its name must be 1 to 40 plain characters without ":"');
    const index = state.objects.length;
    const record = copyObjclassEntry(proto);
    record.oc_name_idx = index;
    record.oc_descr_idx = index;
    record.oc_name_known = 1;
    record.oc_encountered = 1;
    record.oc_prob = 0;
    record.oc_unique = 0;
    record.oc_uname = null;
    const weight = ranged_int(module, spec, 'weight', 0, 30000);
    if (weight !== undefined) record.oc_weight = weight;
    const cost = ranged_int(module, spec, 'cost', 0, 30000);
    if (cost !== undefined) record.oc_cost = cost;
    if (spec.material !== undefined) {
        const material = materialnm.indexOf(spec.material);
        if (material < 1) refuse(`material ${JSON.stringify(spec.material)} is no materialnm word`);
        record.oc_material = material;
    }
    if (proto.oc_class === WAND_CLASS) record.oc_dir = 1; // NODIR
    const isBox = like === LARGE_BOX || like === CHEST;
    if (spec.holds !== undefined && !isBox) refuse('holds is only for a type like a large box or chest');
    if (spec.fixed !== undefined && (typeof spec.fixed !== 'string' || spec.fixed.length < 1
        || spec.fixed.length > 80)) refuse('fixed must be 1 to 80 plain characters');
    record.mod_id = spec.id;
    // The API's own fields, read by the host where NetHack's rules are
    // extended: the box tests (Is_box, Is_container), fixtures, holds,
    // invoking, and the declared material a view reports.
    record.mod = Object.freeze({ like, isBox, fixed: spec.fixed ?? null,
        holds: spec.holds ?? true, invokable: Boolean(spec.invokable) });
    state.objects.push(record);
    state.obj_descr.push({ oc_name: name, oc_descr: null });
    return index;
}

function build_monster_type(state, module, spec) {
    const refuse = (rule) => { throw new ExtensionModuleError(module.id, `${spec.id}: ${rule}`); };
    const like = native_monster_index(state, spec.like);
    if (like < 0) refuse(`like ${JSON.stringify(spec.like)} is no NetHack monster`);
    const proto = state.mons[like];
    if (proto.geno & G_UNIQ) refuse(`a monster may not be like the unique ${spec.like}`);
    const name = spec.name ?? default_name(spec.id);
    if (!PLAIN_NAME.test(name) || name.includes(':') || native_monster_index(state, name) >= 0)
        refuse('its name must be 1 to 40 printable characters, without ":", and no monster\'s name');
    const record = {
        ...proto,
        pmidx: state.mons.length,
        pmnames: [name, name, name],
        mattk: proto.mattk.map((attack) => ({ ...attack })),
        mod_id: spec.id,
    };
    const fields = [['mlevel', 'level', 0, 49], ['mmove', 'speed', 0, 60], ['ac', 'ac', -40, 10],
        ['mr', 'magic_resistance', 0, 100], ['maligntyp', 'alignment', -20, 20],
        ['cwt', 'weight', 0, 30000], ['cnutrit', 'nutrition', 0, 30000]];
    for (const [field, key, low, high] of fields) {
        const value = ranged_int(module, spec, key, low, high);
        if (value !== undefined) record[field] = value;
    }
    record.geno = (proto.geno & ~G_GENO) | G_NOGEN;
    if (spec.no_corpse !== undefined)
        record.geno = spec.no_corpse ? record.geno | G_NOCORPSE : record.geno & ~G_NOCORPSE;
    if (spec.attacks !== undefined) {
        if (!Array.isArray(spec.attacks) || spec.attacks.length > 6) refuse('attacks must list at most six attacks');
        record.mattk = Array.from({ length: 6 }, (_, i) => {
            const attack = spec.attacks[i];
            if (!attack) return { aatyp: 0, adtyp: 0, damn: 0, damd: 0 };
            const aatyp = ATTACK_TYPES[attack.type];
            const adtyp = DAMAGE_TYPES[attack.damage ?? 'physical'];
            if (aatyp === undefined || adtyp === undefined
                || !Number.isInteger(attack.dice) || attack.dice < 0 || attack.dice > 100
                || !Number.isInteger(attack.sides) || attack.sides < 0 || attack.sides > 100)
                refuse('each attack is { type, damage?, dice, sides } with known names and 0..100 dice');
            return { aatyp, adtyp, damn: attack.dice, damd: attack.sides };
        });
    }
    if (spec.resistances !== undefined) {
        if (!Array.isArray(spec.resistances) || new Set(spec.resistances).size !== spec.resistances.length
            || !spec.resistances.every((r) => Object.hasOwn(RESISTANCES, r)))
            refuse('resistances must name distinct known resistances');
        record.mresists = spec.resistances.reduce((bits, r) => bits | RESISTANCES[r], 0);
    }
    let flags = record.mflags1;
    if (spec.flying !== undefined) flags = spec.flying ? flags | M1_FLY : flags & ~M1_FLY;
    if (spec.breathless !== undefined)
        flags = spec.breathless ? flags | M1_BREATHLESS : flags & ~M1_BREATHLESS;
    if (spec.diet !== undefined) {
        if (!Object.hasOwn(DIETS, spec.diet)) refuse(`diet ${JSON.stringify(spec.diet)} is unknown`);
        flags = (flags & ~M1_DIET) | DIETS[spec.diet];
    }
    record.mflags1 = flags >>> 0;
    if (spec.sound !== undefined) {
        if (!Object.hasOwn(SOUNDS, spec.sound)) refuse(`sound ${JSON.stringify(spec.sound)} is unknown`);
        record.msound = SOUNDS[spec.sound];
    }
    if (spec.color !== undefined) {
        const color = color_by_name(spec.color);
        if (color === undefined) refuse(`color ${JSON.stringify(spec.color)} is no color name`);
        record.mcolor = color;
    }
    if (spec.killer !== undefined && (typeof spec.killer !== 'string' || !/^[\x20-\x7e]{1,40}$/.test(spec.killer)
        || spec.killer.includes(':'))) refuse('killer must be 1 to 40 plain characters without ":"');
    record.mod = Object.freeze({ like, killer: spec.killer ?? null, color: spec.color !== undefined });
    record.difficulty = mstrength(record);
    state.mons.push(record);
    // mvitals: born and died 0, mvflags geno & G_NOCORPSE (API.md, "Never
    // random, never genocided, no bones").
    // The native terminator's slot, NUMMONS, gets an empty row, so the
    // table has no hole for a save's JSON to turn into null.
    while (state.mvitals.length < record.pmidx)
        state.mvitals.push({ born: 0, died: 0, seen_close: 0, mvflags: 0 });
    state.mvitals[record.pmidx] = { born: 0, died: 0, seen_close: 0,
        mvflags: record.geno & G_NOCORPSE };
    return record.pmidx;
}

// The types each enabled module declares, built in config.jsModules order:
// each module's objects, then its monsters, then its artifacts. A type
// with one id and identical text in several modules is one type; the same
// id with other text refuses the later module.
export function register_extension_content(state = game, installed = []) {
    const runtime = extension_runtime(state);
    const types = runtime.types = { objects: new Map(), monsters: new Map(),
        artifacts: new Map(), specs: new Map() };
    for (const { module, content } of installed) {
        if (!content) continue;
        const { namespace } = content;
        if (typeof namespace !== 'string' || !/^[a-z][a-z0-9_]{1,31}$/.test(namespace))
            throw new ExtensionModuleError(module.id, 'its content namespace must match /^[a-z][a-z0-9_]{1,31}$/');
        const declare = (kind, spec, build) => {
            if (typeof spec?.id !== 'string' || !spec.id.startsWith(`${namespace}:`)
                || !/^[a-z][a-z0-9_]{1,31}$/.test(spec.id.slice(namespace.length + 1)))
                throw new ExtensionModuleError(module.id, `content id ${JSON.stringify(spec?.id)} must be ${namespace}:<name>`);
            const text = JSON.stringify(spec);
            if (types.specs.has(spec.id)) {
                if (types.specs.get(spec.id) !== text)
                    throw new ExtensionModuleError(module.id, `${spec.id} differs from another module's type of that id`);
                return;
            }
            types.specs.set(spec.id, text);
            types[kind].set(spec.id, build());
        };
        for (const spec of content.objects ?? [])
            declare('objects', spec, () => build_object_type(state, module, namespace, spec));
        for (const spec of content.monsters ?? [])
            declare('monsters', spec, () => build_monster_type(state, module, spec));
        for (const spec of content.artifacts ?? []) {
            declare('artifacts', spec, () => {
                const otyp = types.objects.get(spec.object);
                if (otyp === undefined)
                    throw new ExtensionModuleError(module.id, `${spec.id}: object must be one of its own types`);
                if (typeof spec.name !== 'string' || !/^[\x20-\x7e]{1,40}$/.test(spec.name) || spec.name.includes(':'))
                    throw new ExtensionModuleError(module.id, `${spec.id}: name must be 1 to 40 plain characters`);
                const cost = ranged_int(module, spec, 'cost', 0, 100000) ?? state.objects[otyp].oc_cost;
                const index = add_extension_artifact(spec.name, otyp, cost, state);
                // Read by js/objnam.js obj_is_pname().
                state.artilist[index].identified = Boolean(spec.identified);
                return { otyp, name: spec.name, identified: Boolean(spec.identified), index };
            });
        }
    }
}

// The index of a module object or monster type by its content id, or
// undefined.
export function extension_object_type(state, id) {
    return extension_runtime(state)?.types?.objects.get(id);
}

export function extension_monster_type(state, id) {
    return extension_runtime(state)?.types?.monsters.get(id);
}
