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

import { game } from './gstate.js';
import { rn2, rn2_on_display_rng } from './rng.js';
import { ttyPline } from './tty_message.js';
import { yn_function } from './cmd.js';
import {
    ExtensionModuleError, extension_hook, extension_level_id,
    extension_runtime, has_extension_listeners, is_extension_hook,
} from './extensions.js';
import { note_unported } from './unported.js';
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
    A_CHA, A_DEX, In_endgame, In_sokoban, MGIVENNAME, ONAME, has_mgivenname,
    has_oname,
} from './const.js';
import { Blind, Hallucination } from './youprop.js';
import { acurr } from './attrib.js';
import { In_W_tower, on_level } from './dungeon.js';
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
import { obj_extract_self } from './invent.js';
import { place_object } from './mkobj.js';
import { levltyp_to_name } from './cmd.js';
import { t_at } from './trap.js';
import { stairway_at } from './stairs.js';
import { cansee, recalc_block_point, vision_recalc_async } from './vision.js';
import { set_levltyp } from './terrain.js';
import { obstructed } from './lock.js';
import { S_stone } from './symbols.js';
import { permute_rectangles } from './extension_permute.js';

// An operation this host does not provide yet. Calling it ends the game as
// an engine error, which the adapter contains; it never stands in for the
// operation's behavior.
function unimplemented(name) {
    return () => {
        throw new Error(`extension API operation ${name} is not implemented by this host`);
    };
}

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

const mod_id_of_object = (obj, state) => state.objects[obj.otyp]?.mod_id ?? null;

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
function extension_artifact_of(obj, state) {
    const name = has_oname(obj) ? ONAME(obj) : null;
    if (!name || !mod_id_of_object(obj, state)) return null;
    for (const [id, artifact] of extension_runtime(state)?.types?.artifacts ?? [])
        if (artifact.otyp === obj.otyp && artifact.name === name) return id;
    return null;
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
        dungeon: state.dungeons[u.uz.dnum].dname,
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
    const index = SYMBOL_INDEX_BY_NAME[name.toLowerCase()];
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
    if (runtime.reflections?.size) {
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
    const des = () => {
        const active = building(state);
        if (!active) throw new Error('api.des.* outside build(api) is not implemented by this host');
        return active;
    };
    const pass = (name) => (...args) => des()[name](...args);
    const api = {};
    for (const name of ['door', 'engraving', 'exclusion', 'feature', 'ladder', 'level_flags',
        'level_init', 'levregion', 'map', 'non_diggable', 'non_passwall', 'region', 'stair',
        'teleport_region', 'terrain', 'trap']) api[name] = pass(name);
    api.object = async (spec) => {
        const obj = await des().object(resolved_spec(state, spec, 'object'));
        return obj ? object_view(obj, state) : null;
    };
    api.monster = async (spec) => {
        const mon = await des().monster(resolved_spec(state, spec, 'monster'));
        return mon ? monster_view(mon, state) : null;
    };
    api.map_description = ({ x, y, text, glyph, color }) => {
        check_description(text, glyph, color);
        const { frame } = des();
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
    } else if (loc.typ !== ROOM && loc.typ !== CORR && loc.typ !== STONE && !IS_WALL(loc.typ)) {
        note_unported('API.md api.map.getmap flags of altars, thrones, trees, fountains and sinks');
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
        || state.level.objects[x][y])) {
        note_unported('API.md api.map.setStructure floatState test');
        return false;
    }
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
    if (u_at(sx, sy, state)) return shown(hero_glyph_info(state));
    const mon = m_at(sx, sy, state);
    if (mon) return shown(mon_to_glyph(mon, state));
    const top = state.level.objects[sx]?.[sy];
    if (top) return shown(obj_to_glyph(top, state));
    return null;
}

export function reflected_presentation(x, y, presentation, state = game) {
    const source = extension_runtime(state)?.reflections?.get(`${x},${y}`);
    if (!source) return presentation;
    if (Hallucination(state.u)) note_unported('API.md api.map.reflect hallucinated reflection');
    return reflected_glyph(state, ...source) ?? presentation;
}

async function reflect(state, sx, sy, tx, ty) {
    check_square('api.map.reflect', sx, sy);
    check_square('api.map.reflect', tx, ty);
    const runtime = extension_runtime(state);
    (runtime.reflections ??= new Map()).set(`${tx},${ty}`, [sx, sy]);
    const shown = reflected_glyph(state, sx, sy);
    if (shown) show_glyph_cell(tx, ty, shown);
    return shown !== null;
}

async function unreflect(state, tx, ty) {
    check_square('api.map.unreflect', tx, ty);
    extension_runtime(state).reflections?.delete(`${tx},${ty}`);
    await newsym_async(tx, ty, { state });
    return true;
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
    for (const name of ['hero', 'monsters', 'objects_at', 'passage', 'createObject',
        'setLock', 'markPrize', 'consume', 'step', 'monsterAt', 'shove', 'moveObject',
        'sendObject', 'hurtle', 'teleport', 'transfer'])
        api[name] ??= unimplemented(`api.${name}`);
    api.map = {};
    for (const name of ['getmap', 'canSee', 'isLit', 'reveal', 'setDescription',
        'setStructure', 'setTerrain', 'reflect', 'unreflect', 'permuteRectangles'])
        api.map[name] ??= unimplemented(`api.map.${name}`);
    api.monster = {};
    for (const name of ['current', 'name', 'create', 'remove', 'inventory', 'stow',
        'take', 'anger', 'flee', 'transfer'])
        api.monster[name] ??= unimplemented(`api.monster.${name}`);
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
        obj_extract_self(obj, { state });
        place_object(obj, x, y, { state });
        await newsym_async(ox, oy, { state });
        await newsym_async(x, y, { state });
        return true;
    };
    // API.md, `api.teleport(x, y)`: teleds() onto an open square; the form
    // with no arguments (u_on_rndspot()'s place_lregion()) is not ported.
    api.teleport = async (...args) => {
        if (!args.length) throw new Error('api.teleport() with no square is not implemented by this host');
        const [x, y] = args;
        check_square('api.teleport', x, y);
        if (!ACCESSIBLE(state.level.at(x, y).typ) || m_at(x, y, state)) {
            if (extension_runtime(state).branch?.namespace.definition.levels.some((l) => l.floatState))
                note_unported('API.md api.teleport floatState landing');
            return false;
        }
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
    record.mod = Object.freeze({ like, killer: spec.killer ?? null });
    record.difficulty = mstrength(record);
    state.mons.push(record);
    // mvitals: born and died 0, mvflags geno & G_NOCORPSE (API.md, "Never
    // random, never genocided, no bones").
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
                // The artifact table entry itself (artilist, artiexist[])
                // is not built yet; this records the declaration only.
                note_unported('API.md content.artifacts artilist entry');
                return { otyp, name: spec.name, cost: spec.cost ?? state.objects[otyp].oc_cost,
                    identified: Boolean(spec.identified) };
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
