// livesnap_import.js -- Livesnap import: rebuild a game from a portable
// record (phase2/state/FIELDS.md), the inverse of js/livesnap.js.
//
// phase2-adapter.mjs importLivesnap() checks the record's config, then
// starts a game whose startup (js/jsmain.js NethackGame._startGame()) reads
// the record's options and calls import_livesnap() in place of unixmain.c's
// restore-or-new-game branch. It works in the order of restore.c
// dorecover(), with the record in place of the save file:
//
//   1. expand the record's schema defaults (FIELDS 1, "Default elision");
//   2. set the flags role_init() reads, load the record's extension modules
//      and build the game's tables as js/allmain.js newgame_pre_mklev() does
//      (FIELDS 4.1.1; derivations.json "ruleset-static-tables");
//   3. allocate every object and monster by its id, then fill each record
//      and link the chains and references (FIELDS 5-10);
//   4. build each level part: the current one becomes state.level, every
//      other one a state._savedLevels[ledger] snapshot in the form
//      js/save.js savelev() writes, so js/restore.js getlev() can load it;
//   5. run phase2/state/derivations.json in order, then redraw the screen
//      the presentation part describes (FIELDS 14).
//
// Where each derivations.json entry happens, in the registry's order. The
// registry forbids random draws in every entry; the port's table set-up and
// redraw do draw, and the import then overwrites both streams with the
// record's (below), so no draw is visible:
//
//   ruleset-static-tables    step 2: newgame_pre_mklev() builds the object,
//                            monster and artifact tables (with the modules'
//                            types, js/extensions.js build_extension_types());
//                            restoreStaticOverlays() lays StaticOverlays over them;
//   semantic-projections     in each restore*() / fill*() function: counts,
//                            presence flags and C bit fields are computed
//                            from the closed records, and restoreRules()
//                            rebuilds the command table from the layout,
//                            restOnSpace and saved bindings. The Monk
//                            body-armor penalty needs nothing: js/uhitm.js
//                            reads the role and uarm at each attack;
//   identity-registries      Reader's constructor: every object and monster,
//                            allocated by id before any is filled;
//   ownership-links          fillObject() and fillMonster(): obj.where from
//                            the placement, and obj.v, the C union that
//                            js/mkobj.js reads as ocarry or ocontainer;
//   ordered-chains           Reader.chain(): nobj, nmon, cobj, minvent, a
//                            pile's nexthere (also obj.v) and the global
//                            chains, linked in the record's order;
//   object-class-from-type   fillObject(): oclass from objects[otyp];
//   monster-template-from-species  fillMonster(): data = mons[mnum];
//   level-occupancy-indexes  buildLevelDocument(): level.objects[x][y] from `piles`,
//                            level.monsters[][] from floor monsters and worm
//                            segments, leaving out the steed;
//   room-links               buildLevelDocument(): sbrooms, nsubrooms, resident;
//   timer-and-light-target-links  restoreTimers(), restoreLights();
//   dungeon-level-anchors    restoreDungeonState(): levelAnchors into the
//                            d_oracle_level-style aliases (ANCHORS);
//   vision-and-lighting      deriveState(): vision_reset() rebuilds the
//                            clear and could-see tables from the terrain,
//                            then redraw() runs vision_recalc_async();
//   presentation             restoreDisplayOptions() and redraw().
//
// Each mapping reads the exporter's own tables backwards, so a field's C
// meaning is written in one place, js/livesnap.js. The import draws random
// numbers in the table set-up of step 2, and the display stream in redraw()
// while the hero hallucinates; at its very end it puts the record's core and
// display ISAAC64 streams (FIELDS 4.4 RngState) back over both, so the
// adapter reports the import with `rng: []`. The record's `lua` stream is
// not read: FIELDS 4.4 reserves it, and Lua's random calls draw from core.
//
// Import facts at a glance (each line stands alone):
// - PRNG / RNG state on import: core and display streams installed LAST,
//   after the screen redraw (end of import_livesnap()); lua stream ignored;
//   boundaryReseeding is not read.
// - Import refuses (throws, so importLivesnap() rejects) when: the record is
//   not mazes-phase2-session-3; its config.seed, datetime, tzOffset,
//   nethackrc, unix_username or configfile_path differs from the launch
//   config (historyLimit is not compared; phase2-adapter.mjs
//   checkRecordConfig()); its config.jsModules are not configured modules
//   in the same relative order with identical entry and files
//   (js/extensions.js check_saved_modules()); the module identities (id,
//   version, namespace) differ from the configured modules'; a saved
//   moduleState schema_version differs from the module's version; an
//   autopickup-exception, message-rule or menu-colour pattern does not
//   compile; a key binding or autocompletion names an unknown command; or
//   the rebuild would wait for a key.
// - Module state on import: each loaded module's api.state map is replaced
//   by its saved moduleState entry, no defaults merged; a module with no
//   entry gets { __host_enabled: true }; a key naming no loaded module is
//   ignored (js/extensions.js restore_extension_state()).
// - Recomputed, not read: the count of dead monsters awaiting cleanup
//   (iflags.purge_monsters, every current-level monster with hit points
//   below 1 except a vault guard), the vision and line-of-sight tables,
//   object classes, monster templates, occupancy indexes, room links and
//   chains (the derivations table above).
// - The undo option comes from settings.historyEnabled; the hero's
//   birthday from time.birthDatetime; the observation after an import
//   reports no PRNG calls (`rng: []`).
//
// Known gaps, each listed with its evidence in docs/testing.md, "Deliberate
// gaps". C state that FIELDS.md has no field for starts as a C restore in a
// new process starts it: the shops already reported untended (shk.c
// empty_shops[], which our own records carry), gc.clicklook_cc, the debug-mode
// options debug_mongen and debug_hunger (which our own records carry in an
// extension), the vision table #wizloadlua leaves
// (deriveState()) and the monster-generation order makemon.c sorts once per
// process (which our own records carry, restoreMongenOrder()). iflags.getloc_travelmode is read from our own records' screen
// extension, and from another writer's message history, staying clear when
// the history no longer shows it (travelModeFromHistory()). The message ring's next write slot is set to 1
// (restoreHistoryState()). The status line, including which fields are still
// highlighted, and screen row 21, where map row 20 and a third status line
// overlap, are drawn again from the game's state.

import schema from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import { KEYS, OBJECT_STATE, VALUES } from './livesnap_registry.js';
import * as X from './livesnap.js';
import { hands_obj, newObject, newoextra } from './mkobj.js';
import { zero_room } from './mkroom.js';
import { zero_levelstatus } from './program_state.js';
import { newMonster } from './monst.js';
import { newgame_pre_mklev } from './allmain.js';
import {
    check_saved_modules, extension_listing, extension_runtime, extension_save_identity,
    load_enabled_extensions, restore_extension_reflections, restore_extension_state,
} from './extensions.js';
import { GameMap } from './game.js';
import { STATUS_FIELDS } from './status_field_data.js';
import { messageWindow } from './tty_message.js';
import { setToplinesDirectly, setToplinesViaUpdateTopl, updateToplLines } from './topl.js';
import { init_rect } from './rect.js';
import { restore_des_coder } from './sp_lev.js';
import { tty_status_restore_data } from './wintty.js';
import { dungeon_at } from './dungeon_table.js';
import { lcase, utf8Text } from './hacklib.js';
import { init_mapseen, lastseentyp_grid, ledger_to_dlev, ledger_to_dnum, level_info } from './dungeon.js';
import { init_oclass_probs } from './o_init.js';
import { adj_erinys } from './mon.js';
import { set_uasmon } from './polyself.js';
import { roles } from './roles.js';
import { notice_mon_off, notice_mon_on } from './hack.js';
import { reset_glyphmap } from './display_glyphmap.js';
import { init_vision_globals, setTransparencyRows, vision_reset, vision_recalc, vision_recalc_async } from './vision.js';
import {
    bot, docrt, flush_screen, installLevel, reglyph_darkroom, timebot_now, map_glyphinfo, remembered_glyph_from_presentation, show_glyph_cell, restoreScreenCells, status_redraw_restored,
} from './display.js';
import { cliparound } from './wintty.js';
import { phase_of_the_moon, friday_13th, getnow } from './calendar.js';
import { set_savefile_name } from './files.js';
import { rcfile_only_this_option } from './cfgfiles.js';
import { LUA_VERSION } from './version.js';
import { maybe_shuffle_customizations } from './glyphs.js';
import { assign_graphics, load_symset } from './symbols.js';
import { add_menu_coloring_parsed, match_str2attr, match_str2clr } from './coloratt.js';
import { parse_status_hl1 } from './options.js';
import { NO_COLOR } from './terminal.js';
import { ALTAR, BL_EXP, BL_HD, BL_XP, COLNO, Is_rogue_level, PRIMARYSET, ROGUESET, W_QUIVER, W_SWAPWEP } from './const.js';
import { WORN_SLOTS } from './worn.js';
import {
    FOUNTAIN, GRAVE, LFILE_EXISTS, LS_MONSTER, LS_OBJECT, NON_PM, OBJ_BURIED, OBJ_CONTAINED,
    OBJ_DELETED, OBJ_FLOOR, OBJ_FREE, OBJ_INVENT, OBJ_MIGRATING, OBJ_MINVENT, OBJ_ONBILL,
    ROOMOFFSET, SDOOR, TIMER_LEVEL, TIMER_OBJECT, TOPLINE_EMPTY, TOPLINE_NEED_MORE, TOPLINE_NON_EMPTY,
    VISITED,
    I_SPECIAL, MV_KNOWS_EGG, NHCORE_ENTER_TUTORIAL, NHCORE_LEAVE_TUTORIAL, NUM_NHCORE_CALLS, G_GENOD, G_EXTINCT, MAX_TYPE, SHOPBASE,
} from './const.js';
import { BOULDER, GEM_CLASS, GLOB_OF_BLACK_PUDDING, GLOB_OF_GRAY_OOZE, SPBOOK_CLASS, WAND_CLASS } from './objects.js';
import { G_NOCORPSE, PM_ERINYS, PM_GRAY_OOZE } from './monsters.js';
import { init_mongen_order } from './makemon.js';
import { S_cloud, S_poisoncloud } from './symbols.js';
import { regex_compile, regex_init } from './posixregex.js';
import { changed_key_binds, key2txt } from './cmd.js';
import { commandKeyCode } from './command_bindings.js';
import { initialExtcmdFlags } from './cmd_autocomplete.js';
import { AUTOCOMP_ADJ, AUTOCOMPLETE, extcmdlist } from './extcmdlist_data.js';
import * as G from './glyph_offsets.js';

// ── Schema defaults (FIELDS 1) ──
//
// A record may leave out any field with a schema default; the kit's saves
// do. expand() fills them in, following the union branch a value matches.
// The branches of every union in the schema differ in their discriminating
// members' const, enum or required members, which is all matches() checks.

const DEFS = schema.$defs;
const deref = (s) => {
    while (s?.$ref) s = DEFS[s.$ref.slice(8)];
    return s;
};
let likeKeys = new Map();

function matches(value, s) {
    s = deref(s);
    if (!s || s === true) return true;
    const t = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number'
        ? (Number.isInteger(value) ? 'integer' : 'number') : typeof value;
    if (s.type && ![s.type].flat().some((x) => x === t || (x === 'number' && t === 'integer')))
        return false;
    const v = likeKeys.get(value) ?? value;
    if ('const' in s && v !== s.const) return false;
    if (s.enum && !s.enum.includes(v)) return false;
    if (s.anyOf && !s.anyOf.some((b) => matches(value, b))) return false;
    if (s.oneOf && !s.oneOf.some((b) => matches(value, b))) return false;
    if (t !== 'object') return true;
    if (s.required?.some((k) => !(k in value))) return false;
    if (s.additionalProperties === false && Object.keys(value).some((k) => !s.properties?.[k]))
        return false;
    return Object.entries(s.properties ?? {}).every(([k, p]) => !(k in value)
        || typeof value[k] === 'object' || matches(value[k], p));
}

function expand(value, s) {
    // A scalar has no members to fill in; returning it at once skips the
    // union matching for each of a map's 1,680 column cells.
    if (value === null || typeof value !== 'object') return value;
    s = deref(s);
    if (!s || typeof s !== 'object') return value;
    for (const sub of s.allOf ?? []) value = expand(value, sub);
    const branch = (s.anyOf ?? s.oneOf)?.find((b) => matches(value, b));
    if (branch) value = expand(value, branch);
    if (s.if && s.then && matches(value, s.if)) value = expand(value, s.then);
    if (Array.isArray(value)) return s.items ? value.map((v) => expand(v, s.items)) : value;
    const props = s.properties ?? {};
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        const sub = props[k] ?? (typeof s.additionalProperties === 'object' ? s.additionalProperties : null);
        out[k] = sub ? expand(v, sub) : v;
    }
    for (const [k, sub] of Object.entries(props)) {
        const holder = 'default' in sub ? sub : deref(sub);
        if (!(k in out) && holder && 'default' in holder) out[k] = expand(structuredClone(holder.default), sub);
    }
    return out;
}

const DOCUMENT = { 'nethack-livesnap-global-1': 'globalDocument',
    'nethack-livesnap-level-1': 'levelDocument', 'nethack-livesnap-presentation-1': 'presentationDocument' };

function expandParts(bundle) {
    const modules = bundle.parts.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    // A module artifact has no like key; any ruleset artifact stands in, so
    // that an object naming it still matches its record shape and gets its
    // defaults (FIELDS 4.1.1, "Added types").
    const artifact = DEFS.enum_artifact.enum[0];
    likeKeys = new Map([...(modules?.objectTypes ?? []), ...(modules?.monsterTypes ?? []),
        ...(modules?.artifactTypes ?? []).map((t) => ({ key: t.key, like: artifact }))]
        .map((t) => [t.key, t.like]));
    try {
        return Object.fromEntries(Object.entries(bundle.parts).map(([id, part]) =>
            [id, expand(part, { $ref: `#/$defs/${DOCUMENT[part.format]}` })]));
    } finally {
        likeKeys = new Map();
    }
}

// ── Wire helpers (FIELDS 1, 3) ──

const num = (s) => Number(s ?? 0);
const pt = ([x, y]) => ({ x, y });
// The C index or value of a registry key (the inverse of js/livesnap.js
// key()), module types included; -1 (NON_PM) for null.
let INDEX = null;
function buildIndex(state) {
    INDEX = {};
    for (const [table, keys] of Object.entries(KEYS)) INDEX[table] = new Map(keys.map((k, i) => [k, i]));
    for (const [table, values] of Object.entries(VALUES))
        INDEX[table] = new Map(Object.entries(values).map(([v, k]) => [k, Number(v)]));
    state.objects.forEach((o, i) => o?.mod_id && INDEX.object.set(`mod:${o.mod_id}`, i));
    state.mons.forEach((m, i) => m?.mod_id && INDEX.monster.set(`mod:${m.mod_id}`, i));
    // A module artifact's key names the index the host gave it (FIELDS
    // 4.1.1: an added artifact's key appears wherever the ruleset's may).
    for (const [id, a] of state.extensionRuntime?.types?.artifacts ?? []) INDEX.artifact.set(`mod:${id}`, a.index);
}
const ix = (table, k) => (k == null ? -1 : INDEX[table].get(k) ?? -1);
const unspecies = (k) => ix('monster', k);
const flip = (table) => new Map(Object.entries(table).map(([c, w]) => [w, c]));
const at = (list, k, fallback = 0) => {
    const i = list.indexOf(k);
    return i < 0 ? fallback : i;
};
// A level-id's d_level (FIELDS 3.1); C's zero level for null.
const dlevelOf = (state, id) => (id ? { dnum: ledger_to_dnum(Number(id.slice(6)), state),
    dlevel: ledger_to_dlev(Number(id.slice(6)), state) } : { dnum: 0, dlevel: 0 });
const idNumber = (id) => (id ? Number(id.slice(id.lastIndexOf(':') + 1)) : 0);
const unroom = (id) => (id ? Number(id.slice(5)) : 0);
// A ROOMOFFSET-biased C room string of room slot ids, NUL-filled to 5.
const roomString = (ids) => Array.from({ length: 5 }, (_, i) => (ids[i] ? unroom(ids[i]) + ROOMOFFSET : 0));

// ── Glyphs (FIELDS 5.1, 8.2, 14) ──
//
// Every glyph number's record, once, read backwards; both sides have their
// defaults expanded, since a record may leave them out.
let GLYPHS = null;
const glyphKey = (record) => JSON.stringify(sortKeys(expand(record, DEFS.drawnGlyph)));
// The number of each record as written, whatever its member order or
// elided defaults, so a map's many like cells are expanded once.
const WRITTEN_GLYPHS = new Map();
// FIELDS 4.1.1: a module type's `mod:` key may stand wherever its `like`
// key may, a glyph record's species or object among them; a module type
// has no glyphs of its own (phase2/extensions/API.md), so such a record
// is drawn with its like type's glyph. Set from the record's modules
// extension at the start of each import.
let GLYPH_LIKE = new Map();
const asLike = (v) => (typeof v === 'string' ? GLYPH_LIKE.get(v) ?? v : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, asLike(x)])) : v);
// display.h's generic objects (objects.h GENERIC(), otyp 1..16) have
// class-only glyphs, which js/livesnap.js writes as `object class`; a
// record may name one by its object key instead (`generic gem`, a valid
// enum:object-key), which is the same glyph.
function genericAsClass(record) {
    const otyp = record.detail?.kind === 'object' ? KEYS.object.indexOf(record.detail.object) : -1;
    return otyp > 0 && otyp < 17
        ? { ...record, detail: { kind: 'object class', objectClass: KEYS.objectClass[otyp] } } : record;
}
function glyphNumber(record) {
    if (!GLYPHS) {
        GLYPHS = new Map();
        for (let g = G.MAX_GLYPH - 1; g >= 0; g--) GLYPHS.set(glyphKey(X.drawnGlyph(g)), g);
    }
    const written = JSON.stringify(record);
    if (!WRITTEN_GLYPHS.has(written))
        WRITTEN_GLYPHS.set(written, GLYPHS.get(glyphKey(genericAsClass(asLike(record)))) ?? G.GLYPH_UNEXPLORED_OFF);
    return WRITTEN_GLYPHS.get(written);
}
function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
}
// A remembered glyph record, as js/display.js keeps it; unexplored is none.
const remembered = (record) => (record.kind === 'unexplored' ? undefined
    : remembered_glyph_from_presentation({ glyph: glyphNumber(record) }));

// TerrainFlagState (FIELDS 9.8): every (typ, flags) pair's record.
let TERRAIN = null;
// Each cell's bits as written, so like cells are looked up once.
const WRITTEN_TERRAIN = new Map();
function terrainBits(cell) {
    const written = JSON.stringify(cell);
    if (!WRITTEN_TERRAIN.has(written)) WRITTEN_TERRAIN.set(written, terrainCellBits(cell));
    return [...WRITTEN_TERRAIN.get(written)];
}
function terrainCellBits(cell) {
    if (!TERRAIN) {
        TERRAIN = new Map();
        // The smallest flags giving a state win. An altar's AM_MASK is one of
        // 0, 1, 2 and 4 (Align2amask()); 3, which Amask2align() also reads as
        // lawful, would otherwise beat 4.
        for (let typ = KEYS.terrain.length - 1; typ >= 0; typ--) {
            for (let flags = 31; flags >= 0; flags--) {
                if (typ === ALTAR && (flags & 7) === 3) continue;
                TERRAIN.set(JSON.stringify(sortKeys(X.terrainFlagState(typ, flags))), [typ, flags]);
            }
        }
    }
    const probe = X.terrainFlagState(ix('terrain', cell.terrain), 0);
    const key = Object.fromEntries(Object.keys(probe).map((k) => [k, cell[k] ?? probe[k]]));
    return TERRAIN.get(JSON.stringify(sortKeys(key))) ?? [ix('terrain', cell.terrain), 0];
}

// ── Entities ──
//
// Every object and monster is allocated before any is filled, so that a
// reference can be resolved whatever order the records come in.
class Reader {
    constructor(state, parts) {
        this.state = state;
        this.parts = parts;
        this.objects = new Map();  // o_id -> obj
        this.monsters = new Map(); // m_id -> mon
        this.owner = new Map();    // entity -> part id
        for (const [id, part] of Object.entries(parts)) {
            for (const rec of Object.values(part.entities?.objects ?? {})) this.allocObject(rec, id);
            for (const rec of Object.values(part.entities?.monsters ?? {})) {
                const mon = newMonster({ m_id: idNumber(rec.id) });
                this.monsters.set(mon.m_id, mon);
                this.owner.set(mon, id);
            }
        }
    }

    allocObject(rec, part) {
        const obj = newObject({ o_id: idNumber(rec.id) });
        this.objects.set(obj.o_id, obj);
        this.owner.set(obj, part);
        return obj;
    }

    ref(r) {
        if (!r) return null;
        const id = r.$ref.slice(r.$ref.lastIndexOf('/') + 1);
        return id.startsWith('object:') ? this.objects.get(idNumber(id)) ?? null
            : this.monsters.get(idNumber(id)) ?? null;
    }

    obj(id) { return this.objects.get(idNumber(id)) ?? null; }
    mon(id) { return this.monsters.get(idNumber(id)) ?? null; }

    // A C chain of `ids` linked through `link`; its head.
    chain(ids, link, lookup = (id) => this.obj(id)) {
        const nodes = ids.map(lookup).filter(Boolean);
        nodes.forEach((n, i) => { n[link] = nodes[i + 1] ?? null; });
        return nodes[0] ?? null;
    }
}

// ── Object (FIELDS 7.1) ──

function fillObject(r, obj, rec, levels) {
    const state = r.state;
    obj.otyp = ix('object', rec.type);
    obj.oclass = state.objects[obj.otyp]?.oc_class ?? 0;
    obj.quan = num(rec.quantity);
    obj.owt = rec.weight;
    obj.invlet = rec.inventoryLetter;
    obj.oartifact = rec.artifact ? ix('artifact', rec.artifact) : 0;
    obj.age = num(rec.age);
    obj.owornmask = num(rec.wornMask);
    obj.oeaten = rec.nutritionRemaining;
    obj.timed = rec.timersAttached;
    const c = rec.condition;
    Object.assign(obj, { oeroded: c.primaryDamage, oeroded2: c.secondaryDamage,
        oerodeproof: c.damageProof, recharged: c.rechargeCount,
        olocked: c.locked, obroken: c.broken, otrapped: c.hazardActive });
    for (const [wire, m] of X.OBJECT_FLAGS) obj[m] = Boolean(rec[wire]);
    obj.how_lost = at(X.LOSS_REASONS, rec.lossReason);
    obj.cobj = r.chain(rec.contents, 'nobj');
    for (let o = obj.cobj; o; o = o.nobj) o.v = obj;
    const x = rec.extra;
    if (x.givenName || x.attachedMonster || x.associatedIdentity || x.billingWeight) {
        obj.oextra = newoextra();
        if (x.givenName) obj.oextra.oname = x.givenName;
        if (x.attachedMonster) {
            // OMONST: a nested record, in its object's part.
            const m = newMonster({ m_id: idNumber(x.attachedMonster.id) });
            r.owner.set(m, r.owner.get(obj));
            fillMonster(r, m, x.attachedMonster, levels);
            obj.oextra.omonst = m;
        }
        if (x.associatedIdentity) obj.oextra.omid = idNumber(x.associatedIdentity);
        if (x.billingWeight) obj.oextra.omid = x.billingWeight;
    }
    const p = rec.placement;
    if (p.kind === 'migrating') {
        obj.where = OBJ_MIGRATING;
        if (p.destination) Object.assign(obj, { ox: p.destination.ledger !== undefined
            ? ledger_to_dnum(p.destination.ledger, state) : 0,
        oy: ledger_to_dlev(p.destination.ledger, state) });
        obj.omigr_from_dnum = ledger_to_dnum(p.migrationOrigin.ledger, state);
        obj.omigr_from_dlevel = ledger_to_dlev(p.migrationOrigin.ledger, state);
        obj.owornmask = ix('migrationArrival', p.arrival) | (p.doNotBreak ? 1024 : 0)
            | (p.doNotScatter ? 2048 : 0) | (p.toSpecies ? 4096 : 0) | (p.leftovers ? 8192 : 0);
        if (p.toSpecies) obj.corpsenm = p.migrationTraits.reduce((m, t) => m | ix('migrationTrait', t), 0);
    } else {
        obj.where = { floor: OBJ_FLOOR, buried: OBJ_BURIED, contained: OBJ_CONTAINED,
            'hero-inventory': OBJ_INVENT, 'monster-inventory': OBJ_MINVENT, 'shop-bill': OBJ_ONBILL,
            deleted: OBJ_DELETED }[p.kind] ?? OBJ_FREE;
        if (rec.position) [obj.ox, obj.oy] = rec.position;
        if (p.kind === 'monster-inventory') obj.v = r.ref(p.monster);
        if (p.kind === 'contained') obj.v = r.ref(p.container);
    }
    if (!p.toSpecies) typeFields(r, obj, rec);
    const raw = rec.unmodeledState ?? {};
    for (const k of ['spe', 'corpsenm', 'usecount']) if (k in raw) obj[k] = raw[k];
    for (const k of ['olocked', 'obroken', 'otrapped', 'bypass']) if (raw[k]) obj[k] = true;
    const saddle = rec.extensions?.['org.nethack.saddle-carrier-history'];
    if (saddle) obj.corpsenm = idNumber(saddle.formerCarrier);
}

// The inverse of js/livesnap.js typeFields(): spe, corpsenm and usecount
// from the fields the type's stateKind selects.
function typeFields(r, obj, rec) {
    const shape = r.state.objects[obj.otyp]?.mod?.like ?? obj.otyp;
    const gender = () => at(X.CORPSE_GENDERS, rec.gender);
    // mkobj.c mksobj() starts every object at NON_PM, a gem at 0 and a
    // glob at its type's species (mksobj_init()), which no field carries.
    // A boulder's corpsenm is next_boulder, which mksobj() sets to 0 and
    // FIELDS 7.1 makes neutral at a checkpoint.
    obj.corpsenm = obj.oclass === GEM_CLASS || obj.otyp === BOULDER ? 0 : NON_PM;
    if (shape >= GLOB_OF_GRAY_OOZE && shape <= GLOB_OF_BLACK_PUDDING) obj.corpsenm = PM_GRAY_OOZE + shape - GLOB_OF_GRAY_OOZE;
    switch (OBJECT_STATE[shape]) {
    case 'enchantment': obj.spe = rec.enchantment; break;
    case 'charges': obj.spe = rec.charges; break;
    case 'statue': obj.corpsenm = unspecies(rec.species); obj.spe = gender() | (rec.historic ? 4 : 0); break;
    case 'corpse': case 'figurine': obj.corpsenm = unspecies(rec.species); obj.spe = gender(); break;
    case 'egg':
        obj.corpsenm = unspecies(rec.species);
        obj.spe = rec.royalJellyUpgraded ? 2 : rec.laidByHero ? 1 : 0;
        break;
    case 'tin':
        obj.corpsenm = unspecies(rec.species);
        obj.spe = rec.tinContents === 'spinach' ? 1
            : rec.preparation ? -ix('tinPreparation', rec.preparation) - 1 : 0;
        break;
    case 'fruit': obj.spe = idNumber(rec.fruit); break;
    case 'candy wrapper': obj.spe = ix('candyWrapper', rec.wrapper); break;
    case 'towel': obj.spe = rec.wetness; break;
    case 'candelabrum': obj.spe = rec.attachedCandles; break;
    case 'magic lamp': obj.spe = rec.djinniPresent ? 1 : 0; break;
    case 'special container':
        obj.spe = at(['ordinary', "Schrodinger's cat", 'royal coffers'], rec.specialContents);
        break;
    case 'leash': obj.corpsenm = rec.leashedMonster ? idNumber(rec.leashedMonster.$ref.split('/').at(-1)) : 0; break;
    case 'potion origin': obj.corpsenm = rec.fromSink ? 1 : 0; break;
    case 'spellbook study': obj.usecount = rec.studyCount; break;
    case 'novel': obj.corpsenm = rec.novelIndex; obj.usecount = rec.studyCount; break;
    case 'scare monster scroll': obj.spe = rec.pickupState === 'picked up' ? 1 : 0; break;
    case 'mail scroll': obj.spe = at(['normal', 'bones or wish', 'written'], rec.provenance); break;
    case 'venom': obj.spe = rec.createdByHero ? 1 : 0; break;
    case 'light origin': obj.spe = rec.transformedFromSpecialLight ? 0 : 1; break;
    case 'stack variant': obj.spe = rec.stackVariant; break;
    default: break;
    }
}

// ── Monster (FIELDS 6.1) ──

function fillMonster(r, mon, rec, levels) {
    const state = r.state;
    mon.mnum = unspecies(rec.species);
    mon.data = state.mons[mon.mnum];
    mon.cham = unspecies(rec.originalShapechangerSpecies);
    if (rec.position) [mon.mx, mon.my] = rec.position;
    [mon.mux, mon.muy] = rec.believedHeroPosition;
    rec.track.forEach((p, i) => { mon.mtrack[i] = pt(p); });
    mon.mgoal = pt(rec.goal);
    Object.assign(mon, { mhp: rec.hitPoints, mhpmax: rec.maximumHitPoints, m_lev: rec.level,
        malign: rec.alignmentValue, movement: rec.movement, mspeed: at(X.SPEEDS, rec.speed),
        permspeed: at(X.SPEEDS, rec.intrinsicSpeed), mlstmv: num(rec.lastMove),
        mspec_used: rec.specialCooldown, meating: rec.eatingTurns, mtame: rec.tameness,
        mfleetim: rec.fleeTurns, mblinded: rec.blindTurns, mfrozen: rec.frozenTurns,
        mstrategy: num(rec.strategy) | 0, mtrapseen: num(rec.trapKnowledge) | 0,
        mintrinsics: num(rec.intrinsicResistances), mextrinsics: num(rec.extrinsicResistances),
        seen_resistance: num(rec.observedHeroResistances) });
    for (const [wire, m] of X.MONSTER_STATUSES) mon[m] = Boolean(rec.statuses[wire]);
    let mstate = 0;
    for (const [wire, bit] of X.TRANSIT_BITS) if (rec.transitState[wire]) mstate |= bit;
    if (rec.placement === 'limbo') mstate |= 0x08 | 0x04;
    if (rec.placement === 'migrating') mstate |= 0x04;
    // mon.c m_detach() sets MON_DETACH on every monster it takes off the
    // map, a dead one (`deleted`) included, but mondead() parks a vault
    // guard whose corridor is not yet clear (vault.c grddead()) without it.
    if (rec.placement === 'detached' || (rec.placement === 'deleted' && !mon.isgd)) mstate |= 0x02;
    mon.mstate = rec.unmodeledState?.mstate ?? mstate;
    if (rec.speciesLeftovers) mon.migflags |= 8192;
    restoreMonsterAppearance(mon, rec.appearance);
    mon.minvent = r.chain(rec.inventory, 'nobj');
    for (let o = mon.minvent; o; o = o.nobj) o.v = mon;
    mon.mw = r.ref(rec.wielded);
    mon.misc_worn_check = num(rec.wornMask) | (rec.gearRecheckPending ? I_SPECIAL : 0);
    mon.weapon_check = ix('weaponCheck', rec.weaponPreference);
    const w = rec.wormState;
    mon.wormno = w.kind === 'none' ? 0 : w.kind === 'level worm' ? idNumber(w.wormId) : w.segmentCount;
    if (rec.placement === 'migrating' || rec.placement === 'limbo') {
        const dest = dlevelOf(state, rec.destinationLevel);
        [mon.mux, mon.muy] = [dest.dnum, dest.dlevel];
        mon.mtrack[0] = { x: ix('migrationArrival', rec.arrivalMode),
            y: (rec.arrivingFromDeeperLevel ? 1 : 0) | (rec.originWasWizardTower ? 2 : 0) };
        mon.mtrack[1] = pt(rec.preferredPosition);
        mon.mtrack[2] = { x: ledger_to_dnum(rec.originLevel.ledger, state),
            y: ledger_to_dlev(rec.originLevel.ledger, state) };
    }
    restoreMonsterExtra(r, mon, rec.extra, levels.get(r.owner.get(mon)));
}

function restoreMonsterAppearance(mon, a) {
    const corpse = (value) => { (mon.mextra ??= {}).mcorpsenm = value; };
    mon.m_ap_type = (a.descriptionKnown ? 8 : 0)
        | ({ self: 0, 'map feature': 1, object: 2, monster: 3 }[a.kind] ?? 0);
    mon.mappearance = 0;
    if (a.kind === 'map feature') {
        mon.mappearance = ix('mapSymbol', a.value);
        if (a.altarAlignment) corpse(['unaligned', 'chaotic', 'neutral', , 'lawful'].indexOf(a.altarAlignment));
    } else if (a.kind === 'object') {
        mon.mappearance = ix('object', a.value);
        if (a.objectSpecies !== undefined && a.objectSpecies !== null) corpse(unspecies(a.objectSpecies));
        else if (a.fruit) corpse(idNumber(a.fruit));
    } else if (a.kind === 'monster') {
        mon.mappearance = unspecies(a.value);
    }
}

function restoreMonsterExtra(r, mon, x, away) {
    const state = r.state;
    const extra = () => (mon.mextra ??= {});
    const back = away ?? 0;
    if (x.givenName) {
        extra();
        mon.mextra.mgivenname = x.givenName;
    }
    if (x.vaultGuard) {
        const g = x.vaultGuard;
        extra().egd = { parentmid: mon.m_id, fcbeg: g.restoreCursor, fcend: g.constructedLength,
            vroom: unroom(g.vaultRoom), gdx: g.goal[0], gdy: g.goal[1], ogx: g.previousPosition[0],
            ogy: g.previousPosition[1], gdlevel: dlevelOf(state, g.homeLevel), warncnt: g.warningCount,
            dropgoldcnt: g.dropGoldDemandCount, gddone: g.released ? 1 : 0, witness: num(g.witnessFlags),
            fakecorr: Array.from({ length: 32 }, (_, i) => {
                const c = g.fakeCorridor[i];
                if (!c) return { fx: 0, fy: 0, ftyp: 0, flags: 0 };
                const [ftyp, flags] = terrainBits(c.state);
                return { fx: c.position[0], fy: c.position[1], ftyp, flags };
            }) };
    }
    if (x.priest) {
        const p = x.priest;
        extra().epri = { parentmid: mon.m_id, shroom: unroom(p.shrineRoom) + ROOMOFFSET,
            shralign: ix('alignment', p.shrineAlignment), shrpos: pt(p.shrinePosition),
            shrlevel: dlevelOf(state, p.shrineLevel), cheapskate_count: p.cheapskateCount,
            intone_time: num(p.lastIntoneMove), enter_time: num(p.lastEnterMove),
            hostile_time: num(p.lastHostileMove), peaceful_time: num(p.lastPeacefulMove) };
    }
    if (x.shopkeeper) {
        const s = x.shopkeeper;
        const bill = s.bill.map((b) => ({ bo_id: idNumber(b.objectId), useup: b.usedUp,
            price: num(b.unitPrice), bquan: num(b.usedQuantity) }));
        extra().eshk = { parentmid: mon.m_id, robbed: num(s.robbed), credit: num(s.credit),
            debit: num(s.debit), loan: num(s.loan), shoptype: ix('roomType', s.shopType),
            shoproom: unroom(s.shopRoom) + ROOMOFFSET, following: s.following, surcharge: s.surcharge,
            dismiss_kops: s.dismissKops, shk: pt(s.homePosition), shd: pt(s.doorPosition),
            shoplevel: dlevelOf(state, s.shopLevel), billct: bill.length, bill,
            bill_p: s.occupancyRecheckPending ? -1000 : bill.length ? bill : null,
            break_seq: s.breakSequence, seq_peaceful: s.sequenceWasPeaceful, visitct: s.visitCount,
            customer: s.customerName, shknam: s.shopkeeperName };
    }
    if (x.minion) {
        extra().emin = { parentmid: mon.m_id, min_align: ix('alignment', x.minion.alignment),
            renegade: x.minion.renegade };
    }
    if (x.pet) {
        const p = x.pet;
        extra().edog = { parentmid: mon.m_id, droptime: num(p.lastDropMove) - back,
            dropdist: p.lastDropDistance, apport: p.apport, whistletime: num(p.lastWhistleMove),
            hungrytime: num(p.hungryAtMove) - back, ogoal: pt(p.previousGoal), abuse: p.abuse,
            revivals: p.revivals, mhpmax_penalty: p.maximumHpPenalty, killed_by_u: p.heroTriedToKill };
    }
    if (x.bones) {
        const b = x.bones;
        extra().ebones = { role: ix('role', b.role), race: ix('race', b.race),
            oldalign: { type: ix('alignment', b.oldAlignment.type), record: b.oldAlignment.record,
                abuse: b.oldAlignment.abuse },
            deathlevel: b.experienceLevelAtDeath, luck: b.luck, mnum: unspecies(b.species),
            female: b.female ? 1 : 0, demigod: b.demigod ? 1 : 0, crowned: b.crowned ? 1 : 0,
            parentmid: mon.m_id };
    }
}

// ── Global part (FIELDS 4) ──

// GameplayFlags (FIELDS 4.6), over the flags the rc file gave.
function restoreGameplayFlags(state, gf, player) {
    const f = state.flags;
    // The rc file's rest_on_space, which the live command table was bound with.
    const rcRestOnSpace = Boolean(f.rest_on_space);
    for (const [wire, path] of X.FLAG_BOOLEANS) {
        const invert = path.startsWith('!');
        const [group, name] = path.replace('!', '').split('.');
        state[group][name] = gf[wire] !== invert;
    }
    const alert = gf.suppressAlertsBefore.split('.').map(Number);
    const disclose = flip(X.DISCLOSE);
    Object.assign(f, {
        paranoia_bits: num(gf.paranoidConfirmations), versinfo: num(gf.versionComponents),
        autounlock: num(gf.autoUnlockActions), pile_limit: gf.pileLimit, end_top: gf.scoreListTop,
        end_around: gf.scoreListAround, pickup_burden: ix('burden', gf.pickupBurden),
        vanq_sortmode: at(X.VANQUISHED_SORT, gf.vanquishedSort),
        pantheon: ix('pantheon', gf.selectedPantheon),
        suppress_alert: alert.length === 3 ? ((alert[0] << 24) | (alert[1] << 16) | (alert[2] << 8)) >>> 0 : 0,
        discosort: flip(X.DISCO_SORT).get(gf.discoverySort), sortloot: flip(X.LOOT_SORT).get(gf.lootSort),
        inv_order: gf.inventoryClassOrder.map((k) => ix('objectClass', k)),
        pickup_types: gf.pickupClasses.map((k) => ix('objectClass', k)),
        menu_style: ix('menuStyle', gf.menuStyle), lootabc: gf.lootLetterStyle === 'a/b/c',
        runmode: ix('runDisplayMode', gf.runDisplayMode),
        end_disclose: ['inventory', 'attributes', 'vanquished', 'genocided', 'conduct', 'overview']
            .map((k) => disclose.get(gf.disclosurePolicy[k])),
    });
    state.iflags.msg_history = gf.messageHistoryLimit;
    const layout = gf.directionKeyLayout;
    state.iflags.num_pad = !layout.startsWith('vi');
    state.iflags.num_pad_mode = layout === 'vi with y-z swap' || layout.endsWith('pc compatibility') ? 1 : 0;
    if (layout.startsWith('phone')) state.iflags.num_pad_mode |= 2;
    state.iflags.menuinvertmode = at(X.MENU_INVERT, gf.menuInvertBehavior, 1);
    state.iflags.prevmsg_window = flip(X.PREVMSG).get(gf.previousMessageDisplay);
    restoreRules(state, gf, rcRestOnSpace);
    // PlayerIdentity (FIELDS 4.5): what role_init() and u_init read.
    f.initrole = ix('role', player.role);
    f.initrace = ix('race', player.race);
    f.initgend = player.initialGender === 'female' ? 1 : 0;
    f.initalign = alignIndex(player.alignment);
    f.female = player.gender === 'female';
    state.wizard = f.debug;
    state.discover = f.explore;
}

// The rule chains and key bindings (FIELDS 4.6 "Ordered continuous rules"),
// over the ones the rc file gave: they are authoritative under the
// continuous policy, so an exception, rule or binding changed in play comes
// back. Each list is in head-first order (js/livesnap.js GameplayFlags()).
function restoreRules(state, saved, rcRestOnSpace) {
    // FIELDS 4.6: a reader compiles every pattern and rejects an invalid one.
    const rules = (list, fields) => list.reduceRight((next, rule) => {
        const regex = regex_init();
        if (!regex_compile(rule.pattern, regex)) throw new TypeError(`invalid pattern ${JSON.stringify(rule.pattern)}`);
        return { ...fields(rule), pattern: rule.pattern, regex, next };
    }, null);
    state.ga.apelist = rules(saved.autopickupExceptions, (r) => ({ grab: r.action === 'always pick up' }));
    state.gp.plinemsg_types = rules(saved.messageRules, (r) => ({ msgtype: at(X.MSGTYPE_ACTIONS, r.action) }));
    // AUTOCOMP_ADJ marks a row whose autocompletion differs from extcmdlist[].
    const flags = state.extcmdFlags = initialExtcmdFlags();
    for (const { command, enabled } of saved.commandAutocompletions) {
        const i = extcmdlist.findIndex((e) => e.ef_txt === command);
        if (i < 0) throw new TypeError(`unknown command ${command}`);
        flags[i] = (enabled ? flags[i] | AUTOCOMPLETE : flags[i] & ~AUTOCOMPLETE) | AUTOCOMP_ADJ;
    }
    // FIELDS 4.6: a reader rebuilds the default command table with the saved
    // layout and rest_on_space, then installs the overrides. The live table
    // (js/command_bindings.js) is built from the rc file's commandOperations,
    // so when the record has another layout (number_pad changed in play) or
    // lists other overrides than that table has, those operations become the
    // record's: rest_on_space, each binding oldest first
    // (get_changed_key_binds() lists newest first), then the layout. A layout
    // other than the rc file's was set in play, after the rc file's BINDs,
    // and the reset_commands() it runs then picks gc.Cmd.extcmd_char from
    // the bound table (recordings/cmd.c/extcmd-prompt-char-live-number-pad).
    // The rc file's special-key rows stay, since FIELDS records only commands.
    // A rest_on_space other than the rc file's was toggled in play, where
    // options.c's opt_rest_on_space arm runs cmd.c update_rest_on_space()
    // and rebinds Space, so the table is rebuilt with the record's. A C
    // game restored from a save with the other value keeps the rc file's
    // binding, which the same record cannot tell apart (docs/testing.md,
    // "Deliberate gaps").
    // FIELDS 4.6 has no field for the debug-mode options debug_mongen and
    // debug_hunger; only our own records carry them (js/livesnap.js
    // wizardOptions()).
    const keyText = (b) => `${b.key}\0${b.command}`;
    const model = state.commandBindings;
    const { num_pad: pad, num_pad_mode: mode } = state.iflags;
    const sameLayout = !model || (model.numPad === Boolean(pad) && model.swapYZ === (Boolean(mode & 1) && !pad)
        && model.pcHack === (Boolean(mode & 1) && Boolean(pad)) && model.phone === (Boolean(mode & 2) && Boolean(pad)));
    if (sameLayout && rcRestOnSpace === Boolean(state.flags.rest_on_space) && changed_key_binds(state).map(([k, c]) => keyText({ key: key2txt(k), command: c })).join()
        === saved.commandBindings.map(keyText).join()) return;
    const named = { '<space>': 32, '<esc>': 27, '<enter>': 10, '<del>': 127 };
    const binds = [...saved.commandBindings].reverse().map((b) => {
        const key = named[b.key] ?? commandKeyCode(b.key);
        const name = lcase(b.command.replace(/\(.*$/su, ''));
        if (!key || (name !== 'nothing' && !extcmdlist.some((e) => lcase(e.ef_txt) === name)))
            throw new TypeError(`bad binding ${b.key}:${b.command}`);
        return { type: 'bind', key, command: lcase(b.command) };
    });
    state.commandOperations = [...(state.commandOperations ?? []).filter((o) => o.type === 'special_key'),
        { type: 'rest_on_space', enabled: state.flags.rest_on_space }, ...binds,
        { type: 'number_pad', enabled: state.iflags.num_pad, mode: state.iflags.num_pad_mode }];
    state.commandBindings = undefined; // rebuilt on first use, as cmd.js commandBindings() does
}

// role.c aligns[]: lawful, neutral, chaotic.
const alignIndex = (k) => ['lawful', 'neutral', 'chaotic'].indexOf(k);

function hexWord(s) {
    return BigInt.asUintN(64, BigInt(`0x${s}`));
}
function restoreRngStream(ctx, rec) {
    Object.assign(ctx, { a: hexWord(rec.accumulator), b: hexWord(rec.lastResult),
        c: hexWord(rec.counter), n: rec.remaining, m: rec.memory.map(hexWord), r: rec.results.map(hexWord) });
}

// Hero (FIELDS 5.1), into the u that u_init_misc() made.
function restoreHero(r, h) {
    const s = r.state;
    const u = s.u;
    [u.ux, u.uy] = h.position;
    [u.ux0, u.uy0] = h.previousPosition;
    Object.assign(u, { dx: h.direction.dx, dy: h.direction.dy, dz: h.direction.dz });
    if (h.travelTarget) [u.tx, u.ty] = h.travelTarget;
    u.uz = dlevelOf(s, h.level);
    u.uz0 = dlevelOf(s, h.previousLevel);
    if (h.destinationLevel) u.utolev = dlevelOf(s, h.destinationLevel);
    const t = h.destinationType;
    u.utotype = !h.destinationLevel ? 0 : ({ portal: 4, falling: 2, stairs: 1 }[t.mechanism] ?? 0)
        | (t.removePortal ? 0x10 : 0) | (t.deferred ? 0x20 : 0);
    u.ucamefrom = dlevelOf(s, h.cameFromLevel);
    u.umoved = h.moved;
    u.last_str_turn = h.corridorTurnBias;
    u.umovement = h.movementPoints;
    const e = h.experience;
    Object.assign(u, { ulevel: e.currentLevel, ulevelmax: e.highestRecoverableLevel,
        ulevelpeak: e.highestLevelEver, uexp: num(e.experiencePoints), urexp: num(e.scoreExperience),
        uhpinc: [...e.levelHpGains], ueninc: [...e.levelEnergyGains],
        uhp: h.health.current, uhpmax: h.health.maximum, uhppeak: h.health.peakMaximum,
        uen: h.energy.current, uenmax: h.energy.maximum, uenpeak: h.energy.peakMaximum });
    const p = h.polymorph;
    Object.assign(u, { umonster: unspecies(p.baseSpecies), umonnum: unspecies(p.currentSpecies),
        mcham: p.chameleonBaseSpecies ? unspecies(p.chameleonBaseSpecies) : 0, mh: p.currentHp,
        mhmax: p.maximumHp, mtimedone: p.remainingTurns, mfemale: p.savedHumanGender === 'female' });
    X.ATTRIBUTES.forEach((name, i) => {
        const a = h.attributes[name];
        u.acurr.a[i] = a.current;
        u.amax.a[i] = a.maximum;
        u.abon[i] = a.bonus;
        u.aexe[i] = a.exercise;
        u.atemp[i] = a.temporary;
        u.atime[i] = a.temporaryTimeout;
        u.macurr.a[i] = p.savedHumanCurrentAttributes[name];
        u.mamax.a[i] = p.savedHumanMaximumAttributes[name];
    });
    if (p.appearance.kind !== 'self') restoreMonsterAppearance(s.youmonst, p.appearance);
    KEYS.property.forEach((name, i) => {
        if (!name) return;
        const prop = h.properties[name];
        Object.assign(u.uprops[i], { intrinsic: num(prop.intrinsic), extrinsic: num(prop.extrinsic),
            blocked: num(prop.blocked) });
    });
    Object.assign(u, { nv_range: h.visionRanges.night, xray_range: h.visionRanges.xray,
        unblind_telepat_range: h.visionRanges.unblindTelepathy, uhunger: h.hunger.nutrition,
        uhs: at(X.HUNGER, h.hunger.category) });
    const al = h.alignment;
    u.ualign = { type: ix('alignment', al.type), record: al.record, abuse: al.abuse };
    u.ualignbase = [ix('alignment', al.baseCurrent), ix('alignment', al.baseOriginal)];
    Object.assign(u, { uluck: h.luck.base, moreluck: h.luck.carriedBonus });
    const cb = h.combatBonuses;
    Object.assign(u, { uhitinc: cb.toHit, udaminc: cb.damage, uac: cb.armorClass,
        uspellprot: cb.spellProtection, usptime: cb.spellProtectionRemaining,
        uspmtime: cb.spellProtectionInterval });
    const pr = h.prayer;
    Object.assign(u, { ugangr: pr.godAnger, ugifts: pr.artifactGifts, ublessed: pr.blessing,
        ublesscnt: pr.blessingCooldown, uinvulnerable: pr.invulnerable, udg_cnt: pr.demigodTurns });
    Object.assign(u, { urooms: roomString(h.rooms.currentRooms), urooms0: roomString(h.rooms.previousRooms),
        uentered: roomString(h.rooms.enteredRooms), ushops: roomString(h.rooms.currentShops),
        ushops0: roomString(h.rooms.previousShops), ushops_entered: roomString(h.rooms.enteredShops),
        ushops_left: roomString(h.rooms.leftShops) });
    u.utrap = h.trap.remainingTurns;
    u.utraptype = at(X.HERO_TRAP, h.trap.kind);
    Object.assign(u, { uswallow: h.swallowing.active, uswldtim: h.swallowing.swallowedTurns,
        ustuck: r.ref(h.swallowing.stuckTo), usteed: r.ref(h.riding.steed),
        ugallop: h.riding.gallopTurns, urideturns: num(h.riding.totalRidingTurns) });
    u.ustuck_mid = u.ustuck?.m_id ?? 0;
    u.usteed_mid = u.usteed?.m_id ?? 0;
    const pu = h.punishment;
    s.uball = r.ref(pu.ball);
    s.uchain = r.ref(pu.chain);
    u.bc_felt = pu.feltMask;
    u.bc_order = pu.displayOrder[0] === 'ball' ? 1 : pu.displayOrder[0] === 'chain' ? 2 : 0;
    u.bglyph = glyphNumber(pu.ballUnderlyingGlyph);
    u.cglyph = glyphNumber(pu.chainUnderlyingGlyph);
    s.invent = r.chain(h.inventory, 'nobj');
    for (const [slot, g] of X.EQUIPMENT) s[g] = r.ref(h.equipment[slot]);
    s.unweapon = h.equipment.showBashingReminder;
    const sk = h.skills;
    u.weapon_slots = sk.slots;
    u.skills_advanced = sk.advances;
    sk.advancementHistory.forEach((k, i) => { u.skill_record[i] = ix('skill', k); });
    KEYS.skill.forEach((name, i) => {
        if (!name) return;
        const e = sk.skills[name];
        Object.assign(u.weapon_skills[i], { skill: e.current, max_skill: e.maximum, advance: e.advance });
    });
    u.twoweap = sk.twoWeaponing;
    h.spells.forEach((sp, i) => {
        Object.assign(s.svs.spl_book[i], { sp_id: ix('object', sp.spell), sp_lev: sp.level, sp_know: sp.knowledge });
    });
    for (const [wire, c] of X.CONDUCT) u.uconduct[c] = h.conduct[wire];
    const rp = h.roleplay;
    Object.assign(u.uroleplay, { blind: rp.blind, nudist: rp.nudist, deaf: rp.deaf, pauper: rp.pauper,
        reroll: rp.rerollEnabled, numbones: rp.bonesFilesLoaded, numrerolls: rp.rerollsUsed });
    for (const [wire, c] of X.EVENTS) {
        const v = h.events[wire];
        u.uevent[c] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    }
    const po = h.possessions;
    Object.assign(u.uhave, { amulet: po.amulet ? 1 : 0, bell: po.bell ? 1 : 0, book: po.book ? 1 : 0,
        menorah: po.candelabrum ? 1 : 0, questart: po.questArtifact ? 1 : 0 });
    u.uachieved.fill(0);
    h.achievements.forEach((a, i) => {
        const n = ix('achievement', a.achievement);
        u.uachieved[i] = a.gender === 'female' ? -n : n;
    });
    Object.assign(u, { umortality: h.mortality, ugrave_arise: unspecies(h.graveAriseSpecies),
        umoney0: num(h.moneyAtStart), uinvault: h.vaultTurns, usleep: num(h.sleepStartMove),
        ulycn: unspecies(h.lycanthropeSpecies),
        usick_type: (h.sicknessKinds.includes('food poisoning') ? 1 : 0) | (h.sicknessKinds.includes('illness') ? 2 : 0),
        umconf: h.confuseMonsterCharges, ucreamed: h.creamBlindnessTurns, uinwater: h.inWater,
        uedibility: h.canSenseUnsafeFood, ucleansed: num(h.lastCleansedMove), uburied: h.buried,
        uundetected: h.undetected, uhandedness: h.handedness === 'left-handed' ? 1 : 0 });
}

// Object.assign() that keeps a C bit field the engine holds as a number
// (js/context.js zero_context_info() makes them 0) a number.
function assign(target, values) {
    for (const [k, v] of Object.entries(values))
        target[k] = typeof v === 'boolean' && typeof target[k] === 'number' ? Number(v) : v;
    return target;
}

// CommandContextState (FIELDS 12.1): svc.context and the statics it names.
// FIELDS 12.1: a context ref into a level the hero left is held by its id
// with a null pointer, as save.c saveobjchn() and savemonchn() leave it,
// until restore.c finds the entity there again: [pointer, id].
function held(r, ref, key) {
    const entity = r.ref(ref);
    const part = entity && r.owner.get(entity);
    return part && part !== r.current && part !== 'global' ? [null, entity[key]] : [entity, 0];
}

function restoreCommandContextState(r, cc) {
    const s = r.state;
    const c = s.context;
    const historical = (id) => idNumber(id);
    const traitMask = (keys) => keys.reduce((m, k) => m | ix('migrationTrait', k), 0);
    assign(c, {
        no_of_wizards: cc.wizardCount, run: ix('commandRunMode', cc.runMode),
        startingpet_mid: historical(cc.startingPet), startingpet_typ: unspecies(cc.startingPetSpecies),
        current_fruit: historical(cc.currentFruit), mysteryforce: cc.mysteriousForceCounter,
        rndencode: cc.randomizedEscapeIntroducer, warnlevel: cc.warningLevel,
        next_attrib_check: num(cc.nextAttributeCheckMove), seer_turn: num(cc.nextClairvoyanceMove),
        snickersnee_turn: num(cc.lastSnickersneeMove), stethoscope_seq: num(cc.lastStethoscopeMove),
        travel: cc.travel, travel1: cc.firstTravelStep, forcefight: cc.forceFight, nopick: cc.suppressPickup,
        made_amulet: cc.madeAmulet, mon_moving: cc.monstersMoving, mv: cc.movementInProgress,
        bypasses: cc.objectBypassesPresent, door_opened: cc.doorOpenedThisMonsterTurn,
        resume_wish: cc.resumeWish, tips: num(cc.tipsShown),
    });
    c.jingle = Array.from({ length: c.jingle.length }, (_, i) => cc.jingle.charCodeAt(i) || 0);
    s.mkot_trap_warn_count = cc.makeObjectTrapWarningCount;
    const d = cc.digging;
    assign(c.digging, { effort: d.effort, level: dlevelOf(s, d.level), pos: pt(d.position),
        lastdigtime: num(d.lastDigMove), down: d.down, chew: d.chewing, warned: d.warned, quiet: d.quiet });
    const lock = cc.lockAttempt;
    if (lock) {
        const tool = lock.method.kind === 'picking' ? ix('object', lock.method.tool) : 0;
        s.xlock = { usedtime: lock.usedTurns, chance: lock.successChance,
            picktyp: tool || (lock.method.force === 'blade' ? 1 : 0), magic_key: lock.magicKey,
            door: lock.door ? pt(lock.door) : null, box: r.ref(lock.box) };
    }
    [c.tin.tin, c.tin.o_id] = held(r, cc.tin.object, 'o_id');
    c.tin.usedtime = cc.tin.usedTurns;
    c.tin.reqtime = cc.tin.requiredTurns;
    [c.spbook.book, c.spbook.o_id] = held(r, cc.spellbook.object, 'o_id');
    c.spbook.delay = cc.spellbook.remainingDelay;
    const tk = cc.takeoff;
    assign(c.takeoff, { mask: num(tk.remainingMask), what: num(tk.currentMask),
        delay: tk.remainingDelay, cancelled_don: tk.cancelledPuttingOn, disrobing: tk.verb });
    const m = cc.meal;
    [c.victual.piece, c.victual.o_id] = held(r, m.object, 'o_id');
    assign(c.victual, { usedtime: m.usedTurns, reqtime: m.requiredTurns,
        nmod: m.nutritionPerTurnCode, canchoke: m.couldChoke, fullwarn: m.fullWarningGiven,
        eating: m.eating, doreset: m.resetAtTurnEnd });
    const e = cc.engraving;
    // engrave.c engrave() clears the stylus only as it empties the text, so a
    // null stylus beside text still to engrave is the bare finger, &hands_obj
    // (the export writes it as null: it is no entity of the record).
    // nextc is the rest of text from nextCharacterIndex (js/engrave.js).
    assign(c.engraving, { text: e.text, nextc: e.text?.slice(e.nextCharacterIndex ?? 0) ?? null,
        stylus: e.stylus ? r.ref(e.stylus) : e.text ? hands_obj : null,
        type: at(X.ENGRAVING_TYPE, e.type), pos: pt(e.position), actionct: e.actionCount });
    if (!e.text) c.engraving.nextc = null;
    // dog.c makedog() ran once, in newgame(), and counted the name unless
    // pettype:none kept it from making a pet.
    s.gp.petname_used = s.gp.preferred_pet === 'n' ? 0 : 1;
    const w = cc.warningTarget;
    Object.assign(c.warntype, { obj: traitMask(w.objectTraits), polyd: traitMask(w.polymorphedTraits),
        speciesidx: unspecies(w.species) });
    [c.polearm.hitmon, c.polearm.m_id] = held(r, cc.polearm.lastTarget, 'm_id');
    c.objsplit.parent_oid = historical(cc.splitObjects.parent);
    c.objsplit.child_oid = historical(cc.splitObjects.child);
    assign(c.tribute, { enabled: cc.tribute.enabled, bookstock: cc.tribute.bookStocked,
        Deathnotice: cc.tribute.deathNoticed });
    c.novel.id = historical(cc.novel.object);
    c.novel.count = cc.novel.passageCount;
    cc.novel.passageIndices.forEach((v, i) => { c.novel.pasg[i] = v; });
    const a = cc.achievementTracking;
    assign(c.achieveo, { mines_prize_oid: historical(a.minesPrize),
        soko_prize_oid: historical(a.sokobanPrize), castle_prize_old: historical(a.castlePrize),
        minetn_reached: a.minetownReached });
    if (a.minesPrizeType) c.achieveo.mines_prize_otyp = ix('object', a.minesPrizeType);
    if (a.sokobanPrizeType) c.achieveo.soko_prize_otyp = ix('object', a.sokobanPrizeType);
    if (a.castlePrizeType) c.achieveo.castle_prize_otyp = ix('object', a.castlePrizeType);
    c.lifelist.total_seen_upclose = num(cc.lifeLists.seenUpClose);
    c.lifelist.total_photographed = num(cc.lifeLists.photographed);
    (s.command_queue ??= [[], []])[1] = cc.repeatCommand.map(repeatNode);
    s.gb.bldrpush_oid = historical(cc.lastPushedBoulder);
    s.gb.bldrpushtime = num(cc.lastBoulderPushMessageMove);
    s.gn.noisetime = num(cc.lastMonsterCombatNoiseMove);
    s.gf.far_noise = cc.lastMonsterCombatNoiseWasFar;
    s.wailmsg = num(cc.lastWarningWailMove);
    s.gf.followmsg = num(cc.lastShopkeeperFollowMessageMove);
    s.shk_pickmovetime = num(cc.lastShopkeeperPickComplaintMove);
    // do.c cmd_safety_prevention()'s counters (js/livesnap.js CommandContextState()).
    s.did_nothing_flag = cc.unsafeWaitWarningCount;
    s.already_found_flag = cc.unsafeSearchWarningCount;
    s.iflags.defer_decor = cc.deferredDecorPending;
    if (cc.monsterAlignmentCacheMove !== '0' || cc.monsterAlignmentCacheSpecialLevel) {
        s.align_shift_static = { oldmoves: num(cc.monsterAlignmentCacheMove),
            lev: cc.monsterAlignmentCacheSpecialLevel
                ? specialAt(s, cc.monsterAlignmentCacheSpecialLevel) : null };
    }
    s.go.oldcap = ix('burden', cc.lastReportedBurden);
    s.lastinvnr = cc.inventoryLetterCursor;
    if (cc.rememberedTravelTarget) s.iflags.travelcc = pt(cc.rememberedTravelTarget);
    [s.gb.bhitpos.x, s.gb.bhitpos.y] = cc.lastHitPosition;
    if (cc.lastMonsterCorpseDestroyed) s.gd.disintegested = true;
    const landing = cc.extensions[X.TRANSFER_LANDING];
    if (landing) s.extensions.transferAt = [...landing.at];
    if (cc.savedMealHungerCategory) {
        s.saved_hs = true;
        s.save_hs = at(X.HUNGER, cc.savedMealHungerCategory);
    }
}

// The special level (sp_levchn entry) on a level, for align_shift()'s cache.
function specialAt(state, id) {
    const d = dlevelOf(state, id);
    for (let sp = state.sp_levchn; sp; sp = sp.next)
        if (sp.dlevel.dnum === d.dnum && sp.dlevel.dlevel === d.dlevel) return sp;
    return null;
}

function repeatNode(e) {
    switch (e.kind) {
    case 'key': return { typ: 0, key: e.character.charCodeAt(0) };
    case 'command': return { typ: 1, ec_entry: extcmdlist.find((x) => x.ef_txt === e.command) };
    case 'direction': return { typ: 2, dx: e.direction.dx, dy: e.direction.dy, dz: e.direction.dz };
    case 'user input': return { typ: 3 };
    default: return { typ: 4, value: e.value };
    }
}

// The text topl.c update_topl() wrapped into `text`, the inverse of
// js/topl.js updateToplLines(): of the newlines, those where it split a long
// line go back to the spaces they replaced, and those the message itself
// holds stay (a config file error's "\n[early]", a Lua traceback). The
// first split is the newline that, alone turned back into a space, is where
// updateToplLines() splits; the rest of the text is then solved the same way.
// Two texts can wrap alike when the row holds no other space, so a split
// within the row is tried first, from its right end, and only then the
// first space past it that updateToplLines() falls back to. Null when no
// wrapping gives `text`; the callers then turn every newline back.
export function unsplitToplLines(text, cols) {
    if (text.length < cols) return text;
    const splits = [...text.matchAll(/\n/g)].map((m) => m.index).filter((s) => s > 0)
        .sort((a, b) => (b < cols) - (a < cols) || (a < cols ? b - a : a - b));
    for (const s of splits) {
        const head = text.slice(0, s);
        if (updateToplLines(`${head} ${text.slice(s + 1)}`, cols)[0] !== head) continue;
        const tail = unsplitToplLines(text.slice(s + 1), cols);
        if (tail !== null) return `${head} ${tail}`;
    }
    return updateToplLines(text, cols).length === 1 ? text : null;
}

// HistoryState (FIELDS 12.2): the tty message window's ring and the
// statics beside it.
function restoreHistoryState(state, h) {
    // The export lists the ring from its next write slot, cw.maxrow, so the
    // oldest comes first; a ring that never wrapped holds them from slot 0.
    // A wrapped ring's rotation shows nowhere (FIELDS 12.2: "A runtime ring
    // reconstructs its fixed capacity"), and every rotation but one behaves
    // alike: topl.c tty_doprev_message()'s combination arm never finds
    // maxcol == maxrow - 1 while maxrow is 0, so a second ^P there opens
    // the full history instead of the previous message. A continuous game
    // has its next write slot at 0 once in a ring's length of wraps, so a
    // wrapped ring is put back with it at slot 1.
    const cw = messageWindow(state);
    const rows = cw.data.length;
    const base = h.oldestAtNextWrite && rows > 1 ? 1 : 0;
    cw.data.fill(null);
    cw.datlen.fill(0);
    cw.moves = new Array(rows).fill(null);
    cw.unsplit = new Array(rows).fill(false);
    // FIELDS 12.2: with oldestAtNextWrite the next write slot holds
    // messages[0], "followed by the ring's empty slots, then the remaining
    // entries", which end just before it; a full ring has no empty slots.
    const gap = h.oldestAtNextWrite ? rows - h.messages.length : 0;
    // A wrapped line's newlines replaced spaces (js/livesnap.js
    // HistoryState()); the port keeps the text unwrapped. A line placed
    // directly holds none, so only a line update_topl() started has them,
    // whatever its move (tty_message_menu()'s line has none, js/tty_message.js).
    const cols = state.nhDisplay?.cols ?? 80;
    const direct = (m) => m.move == null && !m.text.includes('\n');
    const unwrap = (m) => (direct(m) ? m.text : unsplitToplLines(m.text, cols) ?? m.text.replaceAll('\n', ' '));
    h.messages.forEach((m, n) => {
        const i = (base + n + (n > 0 ? gap : 0)) % rows;
        cw.data[i] = unwrap(m);
        // topl.c remember_topl(): the allocation, padded to eight bytes.
        const bytes = utf8Text(m.text).length + 1;
        cw.datlen[i] = bytes + (8 - (bytes & 7));
        cw.moves[i] = m.move == null ? null : num(m.move);
        // topl.c: a line update_topl() started keeps the newlines where it
        // wrapped, and ^P redraws it at those breaks; one placed directly (a
        // prompt's answer, putmsghistory() on restore) holds none and wraps
        // at the screen edge (js/topl.js cw.unsplit).
        cw.unsplit[i] = direct(m);
    });
    // A ring whose next write slot holds a message has wrapped; that slot
    // is then the oldest message's.
    cw.maxrow = h.oldestAtNextWrite ? base : h.messages.length % rows;
    cw.maxcol = (cw.maxrow - h.messageRecallOffset + rows) % rows;
    // gt.toplines as topl.c update_topl() left it (FIELDS 12.2).
    const pm = h.pendingMessage;
    // A line placed directly (a prompt's answer appended, a quest summary)
    // has no move and holds no wrap newlines, as in the ring above; it is put
    // back as topl.c left it, so ^P and the next export see it unsplit.
    if (pm && direct(pm)) setToplinesDirectly(pm.text, state);
    else setToplinesViaUpdateTopl(pm ? unwrap(pm) : '', state, !pm ? state._ttyToplinesMove : pm.move == null ? null : num(pm.move));
    state._ttyPreviousMessage = h.repeatSuppressionMessage;
    state.iflags.last_msg = at(X.MESSAGE_KIND, h.lastMessageKind);
    state.gl.last_hider = idNumber(h.lastHidingMonster);
    if (h.whatDoesIntroShown) state._dowhatdoesAsked = true;
    if (h.versionInformationInitialized) state.gl.lua_ver = LUA_VERSION;
    state.gs.simple_options_help = h.simpleOptionsHelpEnabled;
    state.warn_obj_cnt = h.warningArtifactVisibleMonsterCount;
    if (h.autoSelectHintWithoutConfirmationCount || h.autoSelectHintWithConfirmationCount) {
        state.ga.A_first_hint = h.autoSelectHintWithoutConfirmationCount;
        state.ga.A_second_hint = h.autoSelectHintWithConfirmationCount;
    }
    const later = (k, v) => { if (v) state[k] = v; };
    later('_returnDoNotAnnoy', num(h.returningWeaponMessageCooldownMove));
    later('elemental_clog_msgmv', num(h.elementalSiegeMessageCooldownMove));
    later('cleaverClockwise', h.nextCleaverSweepDirection === 'clockwise');
    later('mvl_change', at(['none', 'polymorph', 'lycanthropy'], h.pendingDelayedShapeChange));
    later('ate_brains', num(h.lastCannibalismCheckMove));
    state.iflags.prev_decor = ix('terrain', h.lastMentionedDecor);
    state.gamelog = h.gameLog.map((g) => ({ turn: num(g.move), text: g.text,
        flags: g.attributes.reduce((m, k) => m | ix('gameLogAttribute', k), 0) }));
    if (h.wishHistory.length) {
        state.wish_history = Array.from({ length: Math.max(h.wishHistory.length, 20) }, (_, i) => h.wishHistory[i] ?? null);
        state.wish_history_idx = h.wishHistory.length % state.wish_history.length;
    }
    state.iflags.getloc_travelmode = !state.iflags.travelcc.x && travelModeFromHistory(h);
}

// cmd.c dotravel() sets iflags.getloc_travelmode, prints "Where do you want
// to travel to?" (unless a menu picks the spot) and calls getpos();
// dotravel_target() then clears the flag before travelling, but returns
// first with "You are already here." (zeroing iflags.travelcc) or "No
// travel destination set.", and getpos.c auto_describe() goes on adding
// "(no travel path)" until a later travel clears it. FIELDS.md has no field
// for the flag, so it is derived from the message history (FIELDS 12.2):
// set when the newest travel prompt is followed, past getpos()'s own
// messages, by one of those two lines, and travelcc is unset (both lines
// leave it so). A prompt that has left the ring, a menu travel, or a later
// #therecmdmenu travel cannot be seen; the flag then stays clear, as a C
// restore in a new process leaves it.
const TRAVEL_PROMPT = 'Where do you want to travel to?';
// (\x27 is a quote, kept out of the literals for scripts/you-feel-literal.mjs.)
const GETPOS_MESSAGES = new RegExp(['^ *(\\(For instructions type a \x27.*?\x27\\)', 'Move cursor to .*?:',
    'Automatic description (of features under cursor )?is o(n|ff)\\.', '(Not l|L)imiting targets[a-z ]*\\.',
    '(Using|Not using) a menu to show possible targets.*?\\.', '(S|Not s)kipping over similar terrain .*?\\.',
    'You cannot (see|detect) .*?\\.', 'Can\x27t find dungeon feature \x27.\x27\\.', 'Unknown direction: \x27.*?\x27 \\(.*?\\)\\.',
    'Done\\.)'].join('|'));
function travelModeFromHistory(h) {
    // tty joins messages that fit on one line with two spaces (topl.c
    // update_topl()), and a wrapped line's newlines stand for spaces.
    const text = [...h.messages, h.pendingMessage ?? { text: '' }].map((m) => m.text).join('  ').replaceAll('\n', ' ');
    const at = text.lastIndexOf(TRAVEL_PROMPT);
    if (at < 0) return false;
    let rest = text.slice(at + TRAVEL_PROMPT.length);
    for (let m; (m = GETPOS_MESSAGES.exec(rest));) rest = rest.slice(m[0].length);
    return /^ *(You are already here\.|No travel destination set\.)/.test(rest);
}

// DungeonState (FIELDS 11.1), over the dungeon init_dungeons() built: every
// field comes from the record, matched by dungeon name, branch id and
// special-level key.
function restoreDungeonState(state, d, levelIds) {
    const amask = flip(X.AMASK);
    const restoreLevelFlags = (dst, src) => {
        dst.align = Number(amask.get(src.alignment) ?? 0);
        for (const [wire, c] of X.LEVEL_FLAG_ROWS) dst[c] = src[wire];
    };
    const dnum = new Map(state.dungeons.slice(0, state.n_dgns).map((x, i) => [x.dname, i]));
    for (const [name, rec] of Object.entries(d.dungeons)) {
        const dg = dungeon_at(dnum.get(name), state);
        Object.assign(dg, { dname: rec.displayName, proto: rec.prototype, boneid: rec.bonesKey,
            fill_lvl: rec.fillLevel, themerms: rec.themedRooms, entry_lev: rec.entryLevelNumber,
            dunlev_ureached: rec.reachedLevelNumber, num_dunlevs: rec.levelCount,
            ledger_start: rec.ledgerStart, depth_start: rec.depthStart });
        restoreLevelFlags(dg.flags, rec);
        if (rec.themedRoomsAlignmentOrder) {
            const lua = flip(X.LUA_ALIGN);
            (state._luathemes_loaded ??= {})[dnum.get(name)] = true;
            (state.themeroom_align ??= {})[dnum.get(name)] = rec.themedRoomsAlignmentOrder.map((a) => lua.get(a));
        }
    }
    const branches = new Map(state.branches.map((b) => [`branch:${b.id}`, b]));
    state.branches = d.branchOrder.map((id) => {
        const rec = d.branches[id];
        const b = branches.get(id) ?? { id: idNumber(id), end1: { dnum: 0, dlevel: 0 }, end2: { dnum: 0, dlevel: 0 } };
        if (rec.endpointA.kind === 'level') b.end1 = dlevelOf(state, rec.endpointA.level);
        if (rec.endpointB.kind === 'level') b.end2 = dlevelOf(state, rec.endpointB.level);
        b.type = at(X.BRANCH_TYPES, rec.type);
        b.end1_up = rec.endOrientation === 'endpoint A upward';
        return b;
    });
    state.branches.forEach((b, i) => { b.next = state.branches[i + 1] ?? null; });
    state.svb.branches = state.branches[0] ?? null;
    const specials = new Map((state.specialLevels ?? []).map((sp) => [sp.proto, sp]));
    state.specialLevels = d.specialLevelOrder.map((id) => {
        const rec = d.specialLevels[id];
        const sp = specials.get(rec.key) ?? { proto: rec.key, flags: {} };
        Object.assign(sp, { proto: rec.key, dlevel: dlevelOf(state, rec.level), boneid: rec.bonesKey,
            rndlevs: rec.variantCount });
        restoreLevelFlags(sp.flags, { ...rec.flags, alignment: rec.alignment });
        sp.flags.town = rec.flags.town;
        return sp;
    });
    state.specialLevels.forEach((sp, i) => { sp.next = state.specialLevels[i + 1] ?? null; });
    state.sp_levchn = state.specialLevels[0] ?? null;
    for (const rec of Object.values(d.generatedLevels)) {
        const ledger = idNumber(rec.level);
        let flags = level_info(ledger, state).flags & ~(VISITED | LFILE_EXISTS);
        if (rec.visited) flags |= VISITED;
        if (rec.partExists && !levelIds.current(rec.level)) flags |= LFILE_EXISTS;
        level_info(ledger, state).flags = flags;
    }
    const topology = { ...state.dungeon_topology };
    for (const [wire, c] of X.ANCHORS) topology[`d_${c}`] = dlevelOf(state, d.levelAnchors[wire]);
    for (const [c, wire] of [['mines_dnum', 'minesDungeon'], ['quest_dnum', 'questDungeon'],
        ['sokoban_dnum', 'sokobanDungeon'], ['tutorial_dnum', 'tutorialDungeon'], ['tower_dnum', 'towerDungeon']])
        topology[`d_${c}`] = dnum.get(d[wire]);
    for (const [k, v] of Object.entries(topology)) state[k.slice(2)] = v;
    state.dungeon_topology = topology;
    if (d.planeBubbleTraversal === 'forward') state.air_bubbles_up = true;
    if (d.invocationPosition) state.inv_pos = pt(d.invocationPosition);
}

// KnowledgeState (FIELDS 11.2).
function restoreKnowledgeState(state, k, generated) {
    for (const [name, rec] of Object.entries(k.objectTypeKnowledge)) {
        const o = state.objects[ix('object', name)];
        const bound = (v, unseen) => (v === null ? unseen : num(v));
        Object.assign(o, { oc_name_known: rec.nameKnown ? 1 : 0, oc_encountered: rec.encountered ? 1 : 0,
            oc_uname: rec.userName,
            oc_sell_minseen: bound(rec.sellPriceMinimumSeen, o.oc_sell_minseen),
            oc_sell_maxseen: bound(rec.sellPriceMaximumSeen, o.oc_sell_maxseen),
            oc_buy_minseen: bound(rec.buyPriceMinimumSeen, o.oc_buy_minseen),
            oc_buy_maxseen: bound(rec.buyPriceMaximumSeen, o.oc_buy_maxseen) });
    }
    discoveries(state, state.svd.disco, k.objectDiscoveries);
    eggs(state.mvitals, k.eggKnowledge);
    // dungeon.c init_mapseen() makes each record, in its sorted place.
    state.svm.mapseenchn = [];
    for (const m of Object.values(k.levelOverview)) {
        const entry = init_mapseen(dlevelOf(state, m.level), state);
        const f = m.features;
        for (const [wire, c] of X.FEATURE_ROWS) entry.feat[c] = f[wire];
        entry.feat.msalign = at(X.MSALIGN, f.altarAlignment);
        entry.feat.shoptype = f.shopType === null ? 0 : f.shopType === 'untended' ? SHOPBASE - 1
            : ix('roomType', f.shopType);
        for (const [wire, c] of X.MAPSEEN_FLAG_ROWS) entry.flags[c] = m.flags[wire] ? 1 : 0;
        entry.br = m.knownBranch ? state.branches.find((b) => `branch:${b.id}` === m.knownBranch) ?? null : null;
        const custom = m.customName ?? generated[m.level]?.annotation ?? null;
        if (custom) Object.assign(entry, { custom, custom_lth: custom.length });
        for (const room of m.rooms) entry.msrooms[unroom(room.room)] = { seen: room.seen ? 1 : 0, untended: room.untended ? 1 : 0 };
        entry.final_resting_place = linked(m.finalRestingPlaces.map(restoreCemeteryEntry));
    }
}

// o_init.c discover_object(): each class fills its own run of disco[]
// slots, from svb.bases[class].
function discoveries(state, disco, names) {
    disco.fill(0);
    for (const name of names) {
        const i = ix('object', name);
        let slot = state.svb.bases[state.objects[i].oc_class];
        while (disco[slot]) slot++;
        disco[slot] = i;
    }
}

function eggs(mvitals, known) {
    for (const [name, v] of Object.entries(known)) if (v) mvitals[unspecies(name)].mvflags |= MV_KNOWS_EGG;
}

// MonsterVitality (FIELDS 11.3) into an svm.mvitals[] array.
function restoreMonsterVitality(mvitals, records) {
    for (const [name, v] of Object.entries(records)) {
        const mv = mvitals[unspecies(name)];
        if (!mv) continue;
        // read.c do_class_genocide() and do_genocide() set G_NOCORPSE with
        // G_GENOD (2749, 2965), which mkobj.c and mon.c then read; the only
        // other G_GENOD, a dead mail daemon's (mon.c:3157), has it from
        // allmain.c:801's mons[].geno.
        mv.mvflags = (mv.mvflags & ~(G_GENOD | G_EXTINCT)) | (v.genocided ? G_GENOD | G_NOCORPSE : 0)
            | (v.extinct ? G_EXTINCT : 0);
        Object.assign(mv, { born: v.born, died: v.died, seen_close: v.seenClose ? 1 : 0,
            photographed: v.photographed ? 1 : 0 });
    }
}

// The head of a `next` chain of `nodes`.
function linked(nodes, link = 'next') {
    nodes.forEach((n, i) => { n[link] = nodes[i + 1] ?? null; });
    return nodes[0] ?? null;
}

// A C `struct cemetery` record of a CemeteryEntry (FIELDS 9.8), for a
// mapseen's final_resting_place and a level's bonesinfo chain.
const restoreCemeteryEntry = (c) => ({ who: c.who, how: c.deathReason, when: c.deathDatetime,
    frpx: c.position[0], frpy: c.position[1], bonesknown: c.known });

// ProgressState (FIELDS 11.3).
function restoreProgressState(state, p) {
    const q = state.svq.quest_status;
    for (const [wire, c] of X.QUEST_ROWS) if (p.quest[wire]) q[c] = 1;
    const gender = (g) => at(['male', 'female', 'neuter'], g);
    Object.assign(q, { ldrgend: gender(p.quest.leaderGender), nemgend: gender(p.quest.nemesisGender),
        godgend: gender(p.quest.deityGender) });
    if (p.quest.readinessRejections) q.not_ready = p.quest.readinessRejections;
    if (p.quest.goalVisits) q.made_goal = p.quest.goalVisits;
    if (p.quest.leader) q.leader_m_id = idNumber(p.quest.leader);
    for (const [name, rec] of Object.entries(p.artifacts)) {
        const a = state.artiexist[ix('artifact', name)];
        if (a) for (const [wire, c] of X.ARTIFACT_ROWS) a[c] = rec[wire] ? 1 : 0;
    }
    state.artidisco.fill(0);
    p.artifactDiscoveryOrder.forEach((name, i) => { state.artidisco[i] = ix('artifact', name); });
    restoreMonsterVitality(state.mvitals, p.monsterVitality);
    if (p.remainingOracles.length) {
        const offsets = new Map([...X.oracleKeys()].map(([off, k]) => [k, off]));
        state.svo ??= {};
        state.svo.oracle_loc = p.remainingOracles.map((k) => offsets.get(k));
        state.svo.oracle_cnt = p.remainingOracles.length;
        state.go.oracle_flg = 1;
    }
    state.svt.tune = state.tune = p.castleTune;
    const killer = (k) => ({ format: at(X.KILLER_FORMATS, k.format), name: k.name });
    state.killer = { ...(p.immediateKiller ? killer(p.immediateKiller) : { name: '', format: 0 }),
        next: linked(p.delayedKillers.map((k) => ({ id: ix('property', k.property), ...killer(k) }))) };
}

// StaticOverlays (FIELDS 11.4): the per-game object table, over
// init_objects()'s shuffle.
function restoreStaticOverlays(state, o) {
    const descr = (rec, i) => {
        const obj = state.objects[i];
        obj.oc_descr_idx = rec.descriptionSource ? ix('object', rec.descriptionSource) : i;
        obj.oc_color = ix('color', rec.color);
        obj.oc_material = ix('material', rec.material);
        obj.oc_tough = rec.tough ? 1 : 0;
        return obj;
    };
    for (const [name, rec] of Object.entries(o.objectDefinitions)) {
        const i = ix('object', name);
        const obj = descr(rec, i);
        obj.oc_prob = rec.generationProbability;
        const ray = obj.oc_class === WAND_CLASS || obj.oc_class === SPBOOK_CLASS;
        obj.oc_dir = at(ray ? X.RAY_DIRS : X.STRIKE_DIRS, rec.directionBehavior);
    }
    for (const [name, rec] of Object.entries(o.appearanceDefinitions)) descr(rec, ix('object', name));
    state.gf.ffruit = linked(o.fruits.map((f) => ({ fname: f.name, fid: idNumber(f.id) })), 'nextf');
}

// ── Levels (FIELDS 8, 9) ──
//
// One GameMap and the pieces js/save.js savelev() keeps beside it, from a
// level part. A level the hero has left keeps its turn stamps relative to
// the move it was left (`omoves`), as savelev() stores them.
const MAX_ROOMS = 40; // MAXNROFROOMS; subroom ids start after it
function buildLevelDocument(r, doc, current) {
    const state = r.state;
    const omoves = num(doc.lastActiveMove);
    const ledger = doc.identity.ledger;
    const here = { dnum: ledger_to_dnum(ledger, state), dlevel: ledger_to_dlev(ledger, state) };
    const away = current ? 0 : omoves;
    const level = new GameMap();
    const lastseentyp = Array.from({ length: 80 }, () => new Array(21).fill(0));
    const { columns, memory } = doc.map;
    for (let y = 0; y < 21; y++) {
        for (let x = 0; x < 80; x++) {
            const i = y * 80 + x;
            const cell = Object.fromEntries(X.COLUMNS.map((n) => [n, columns[n]?.[i] ?? X.columnDefault(n)]));
            const loc = level.locations[x][y];
            [loc.typ, loc.flags] = terrainBits(cell);
            loc.horizontal = cell.orientation === 'horizontal' || cell.fountainBlessed || cell.graveDisturbed;
            if (loc.typ === FOUNTAIN || loc.typ === GRAVE) loc.horizontal = cell.fountainBlessed || cell.graveDisturbed;
            if (loc.typ === SDOOR ? cell.arborealSecretDoor : cell.digDownAllowed) loc.candig = true;
            loc.lit = cell.lit;
            loc.waslit = cell.wasLit;
            loc.seenv = cell.seenDirections;
            loc.roomno = cell.room ? unroom(cell.room) + ROOMOFFSET
                : Math.max(0, ix('roomMembershipSearch', cell.roomMembershipSearch));
            loc.edge = cell.roomEdge;
            loc.remembered_glyph = remembered(memory.rememberedGlyph?.[i] ?? { kind: 'unexplored' });
            lastseentyp[x][y] = ix('terrain', memory.lastSeenTerrain?.[i] ?? 'stone');
        }
    }
    // The map memory as saved, to put back after the import's redraw, whose
    // newsym() calls remember what they show (a random object, while
    // hallucinating).
    const glyphs = level.locations.map((col) => col.map((loc) => loc.remembered_glyph));
    const f = doc.flags;
    Object.assign(level.flags, { nfountains: f.fountainCount, nsinks: f.sinkCount,
        temperature: f.temperature, stasis_until: num(f.stasisUntilMove) - away });
    for (const [wire, c] of X.LEVEL_FLAGS) level.flags[c] = f[wire];
    level.doors = doc.doors.map(pt);
    level.doorindex = level.doors.length;
    // Rooms (FIELDS 8.3): rooms[] slots, then subrooms by their room id.
    const rooms = new Map(doc.roomOrder.map((id) => [id, {
        ...zero_room(),
        roomnoidx: unroom(id),
    }]));
    for (const [id, rec] of Object.entries(doc.rooms)) {
        const room = rooms.get(id);
        const b = rec.bounds;
        Object.assign(room, { lx: b.lowX, hx: b.highX, ly: b.lowY, hy: b.highY,
            rtype: ix('roomType', rec.type), orig_rtype: ix('roomType', rec.originalType),
            rlit: rec.lit ? 1 : 0, needfill: rec.fillingMode === 'level flags only' ? 2 : rec.needsFilling ? 1 : 0,
            needjoining: rec.needsJoining, fdoor: rec.firstDoorIndex, doorct: rec.doorCount,
            irregular: rec.irregular, sbrooms: rec.subrooms.map((s) => rooms.get(s)),
            nsubrooms: rec.subrooms.length, resident: r.ref(rec.resident) });
        if (unroom(id) <= MAX_ROOMS) room.created_roomnoidx = rec.roomNumberIndex;
    }
    const main = doc.roomOrder.filter((id) => unroom(id) <= MAX_ROOMS).map((id) => rooms.get(id));
    const subrooms = doc.roomOrder.filter((id) => unroom(id) > MAX_ROOMS).map((id) => rooms.get(id));
    // A level mklev.c gave rooms ends its rooms[] with the hx -1 sentinel.
    level.rooms = main.length ? [...main, { hx: -1 }] : [];
    level.nroom = main.length;
    const e = doc.entities;
    const o = doc.ordering;
    level.traps = o.traps.map((id) => {
        const t = e.traps[id];
        const trap = { tx: t.position[0], ty: t.position[1], vl: {}, launch: { x: -1, y: -1 },
            dst: t.destinationLevel ? dlevelOf(state, t.destinationLevel) : { dnum: -1, dlevel: -1 },
            launch_otyp: 0, launch2: { x: 0, y: 0 }, conjoined: t.adjacentPitMask ?? 0, tnote: t.noteIndex ?? 0,
            madeby_u: t.madeByHero, once: t.triggeredOnce, tseen: t.seen, ttyp: ix('trap', t.type) };
        if (t.destinationPosition) trap.launch = pt(t.destinationPosition);
        if (t.launchPosition) trap.launch = pt(t.launchPosition);
        if (t.secondaryLaunchPosition) trap.launch2 = pt(t.secondaryLaunchPosition);
        trap.teledest = trap.launch;
        return trap;
    });
    const head_engr = linked(o.engravings.map((id) => {
        const g = e.engravings[id];
        // FIELDS 9.2: the recoverable text ends with the visible one, and
        // its extra prefix is what wipe_engr_at() skipped; without one,
        // nothing was skipped, though the visible text may start with blanks.
        // On a level the hero has left, the texts are C's level file's, from
        // the start of each buffer; the port keeps the level as getlev()'s
        // rest_engravings() leaves it on return: leading spaces skipped.
        const strip = (t) => (current ? t : t.replace(/^ +/u, ''));
        const actual = strip(g.actualText), remembered = strip(g.rememberedText);
        const offset = (g.recoverableText ?? g.actualText).length - actual.length;
        const eng = { engr_x: g.position[0], engr_y: g.position[1],
            engr_txt: [actual, remembered, g.pristineText], engr_time: num(g.completionMove),
            engr_type: X.ENGRAVING_TYPES.indexOf(g.type),
            guardobjects: g.guardsObjects, nowipeout: g.wipeproof, eread: g.read, erevealed: g.revealed };
        if (offset) eng.actual_text_offset = offset;
        if (remembered !== g.rememberedText) eng.remembered_text_offset = g.rememberedText.length - remembered.length;
        // engrave.c make_engr_at()'s allocation, which #stats reports: three
        // texts the size of the longer one.
        eng.engr_szeach = Math.max(...eng.engr_txt.map((t) => utf8Text(t).length)) + 1;
        eng.engr_alloc = eng.engr_szeach * 3;
        return eng;
    }), 'nxt_engr');
    const stairs = linked(o.stairs.map((id) => {
        const st = e.stairs[id];
        // mklev.c mkstairs()'s svl.level.upstair / dnstair, which bones.c
        // reads: an ordinary stair to the next level of the same dungeon.
        const to = dlevelOf(state, st.destinationLevel);
        if (!st.ladder && to.dnum === here.dnum && to.dlevel >= 1 && to.dlevel === here.dlevel + (st.up ? -1 : 1))
            level[st.up ? 'upstair' : 'dnstair'] = pt(st.position);
        return { sx: st.position[0], sy: st.position[1], up: st.up, isladder: st.ladder,
            tolev: dlevelOf(state, st.destinationLevel), u_traversed: st.traversedByHero };
    }));
    level.regions = o.regions.map((id) => {
        const g = e.regions[id];
        const region = { bounding_box: { lx: 80, ly: 21, hx: 0, hy: 0 }, rects: [], ttl: -1 };
        for (const q of g.rectangles) {
            const rect = { lx: q.lowX, ly: q.lowY, hx: q.highX, hy: q.highY };
            region.rects.push(rect);
            const bb = region.bounding_box;
            Object.assign(bb, { lx: Math.min(bb.lx, rect.lx), ly: Math.min(bb.ly, rect.ly),
                hx: Math.max(bb.hx, rect.hx), hy: Math.max(bb.hy, rect.hy) });
        }
        return Object.assign(region, {
            ttl: g.expirationMove === null ? -1 : num(g.expirationMove) - omoves,
            attach_2_u: g.attachment.kind === 'hero',
            attach_2_m: g.attachment.kind === 'monster' ? r.ref(g.attachment.monster)?.m_id ?? 0 : 0,
            enter_msg: g.enterMessage, leave_msg: g.leaveMessage, expire_f: 1, enter_f: null,
            can_enter_f: null, leave_f: null, can_leave_f: null, inside_f: 0,
            hero_inside: g.heroInside, heros_fault: g.blamedOnHero,
            monsters: g.monstersInside.map(idNumber), max_monst: g.monsterRosterCapacity,
            arg: g.damage, visible: g.visible, glyph_cmap: g.damage > 0 ? S_poisoncloud : S_cloud });
    });
    level.max_regions = doc.regionAllocationCapacity;
    for (const id of o.worms) {
        const w = e.worms[id];
        level.worms[idNumber(id)] = { segments: w.segments.map(pt), growtime: num(w.nextGrowthMove) };
    }
    level.monlist = r.chain(o.monsters, 'nmon', (id) => r.mon(id));
    const steed = r.state.u?.usteed;
    for (let m = level.monlist; m; m = m.nmon) {
        // A level the hero left is written with every room's resident null
        // (FIELDS 8.3, as rest_rooms() reads it); the port keeps that level
        // as getlev() leaves it on return, after restore.c:1250's
        // set_residency(): each shopkeeper of a shop here is its resident.
        const eshk = m.isshk ? m.mextra?.eshk : null;
        if (!current && eshk?.shoplevel.dnum === here.dnum && eshk.shoplevel.dlevel === here.dlevel) {
            const shop = rooms.get(`room:${eshk.shoproom - ROOMOFFSET}`);
            if (shop) shop.resident = m;
        }
        if (e.monsters[`monster:${m.m_id}`]?.placement !== 'floor' || m === steed) continue;
        level.monsters[m.mx][m.my] = m;
        if (m.wormno) for (const seg of level.worms[m.wormno]?.segments ?? []) level.monsters[seg.x][seg.y] = m;
    }
    level.objlist = r.chain(o.floorObjects, 'nobj');
    level.buriedobjlist = r.chain(o.buriedObjects, 'nobj');
    for (const pile of o.piles) level.objects[pile.at[0]][pile.at[1]] = r.chain(pile.objects, 'v');
    if (e.cemetery.length) level.bonesinfo = linked(e.cemetery.map(restoreCemeteryEntry));
    if (e.shopDamage.length) level.damagelist = linked(e.shopDamage.map((d) => {
        const [typ, flags] = terrainBits(d.originalTerrain);
        return { when: num(d.createdMove), cost: num(d.repairCost), place: pt(d.position), typ, flags };
    }));
    const md = doc.extensions['ai.mazesofmenace.phase2.map-descriptions.v1'];
    if (md) {
        level.mapDescriptions = Object.fromEntries(md.descriptions.map(({ position, ...rest }) =>
            [`${position[0]},${position[1]}`, rest]));
    }
    const dest = (a) => ({ lx: a.area.lowX, ly: a.area.lowY, hx: a.area.highX, hy: a.area.highY,
        nlx: a.exclusionArea.lowX, nly: a.exclusionArea.lowY, nhx: a.exclusionArea.highX, nhy: a.exclusionArea.highY });
    const t = doc.heroTrack;
    const wl = doc.waterLevel;
    return {
        level, subrooms, glyphs, lastseentyp, billobjs: null, stairs, head_engr, omoves,
        track: { utcnt: t.count, utpnt: t.nextIndex, utrack: t.slots.map(pt) },
        updest: dest(doc.arrival.upDestination), dndest: dest(doc.arrival.downDestination),
        timers: [], lights: [],
        waterlevel: wl && {
            bounds: { xmin: wl.bounds.lowX, ymin: wl.bounds.lowY, xmax: wl.bounds.highX, ymax: wl.bounds.highY },
            bubbles: wl.order.map((id) => {
                const b = wl.bubbles[id];
                return { x: b.origin[0], y: b.origin[1], dx: b.velocity.dx, dy: b.velocity.dy,
                    mask: { width: b.width, height: b.height, rows: [...b.rows] } };
            }),
            heroBubble: wl.heroSteeringBubble ? wl.order.indexOf(wl.heroSteeringBubble) : -1,
        },
        exclusion_zones: doc.exclusions.map((z) => ({ zonetype: X.EXCLUSION_TYPES.indexOf(z.type),
            lx: z.rectangle.lowX, ly: z.rectangle.lowY, hx: z.rectangle.highX, hy: z.rectangle.highY })),
    };
}

// The current level's pieces go on `state`, as getlev() leaves them.
function installCurrent(state, snap) {
    installLevel(snap.level, state);
    state.lastseentyp = snap.lastseentyp;
    state.stairs = snap.stairs;
    state.head_engr = snap.head_engr;
    const set = (d) => (Object.values(d).some(Boolean) ? d : undefined);
    state.updest = set(snap.updest);
    state.dndest = set(snap.dndest);
    state.track = snap.track;
    state.gb.billobjs = snap.billobjs;
    state.subrooms = snap.subrooms;
    state.nsubroom = snap.subrooms.length;
    state.exclusion_zones = null;
    for (const z of [...snap.exclusion_zones].reverse()) state.exclusion_zones = { ...z, next: state.exclusion_zones };
    if (snap.waterlevel) {
        state.air_bubbles = snap.waterlevel.bubbles;
        state.waterlevel_bounds = snap.waterlevel.bounds;
        state.hero_bubble = state.air_bubbles[snap.waterlevel.heroBubble] ?? null;
    }
}

// makemon.c mongen_order[] as our own records' extension gives it
// (js/livesnap.js mongenOrder()): sorted, with the erinys moved back to the
// index it had in the exporting game. Without the extension the table stays
// unsorted, as in a fresh process, until the first mkclass(). Moving the
// erinys leaves the others in their sorted order, so the result does not
// depend on whether adj_erinys() has run yet.
function restoreMongenOrder(state, saved) {
    if (!saved) return;
    init_mongen_order(state);
    const order = state._mongen_order;
    order.splice(order.indexOf(PM_ERINYS), 1);
    order.splice(saved.erinysIndex, 0, PM_ERINYS);
}

// ── Timers (FIELDS 9.5) and light sources (FIELDS 9.4) ──

// A timer whose tid a later one repeats is built from our own records'
// extension (js/livesnap.js sharedTimerIds()), keyed by queue position.
function restoreTimers(r, global, snaps, currentId, shared = {}) {
    const records = global.entities.timers;
    const live = [];
    for (const [i, id] of global.scheduler.timerQueue.entries()) {
        const t = shared[i] ?? records[id];
        const isLevel = t.kind === 'level';
        const timer = { next: null, timeout: num(t.deadline), tid: idNumber(id),
            kind: isLevel ? TIMER_LEVEL : TIMER_OBJECT, func_index: ix('timerAction', t.action),
            arg: isLevel ? (t.target.position[0] << 16) | t.target.position[1] : r.ref(t.target),
            needs_fixup: false };
        const part = isLevel ? t.target.level : r.owner.get(timer.arg);
        (part !== currentId && snaps.get(part) ? snaps.get(part).timers : live).push(timer);
    }
    r.state.gt.timer_base = linked(live);
}

function restoreLights(r, global, snaps, currentId) {
    const live = [];
    for (const ref of global.ordering.lightSources) {
        const [partId, path] = ref.$ref.split('#');
        const part = partId || 'global';
        const id = path.slice(path.lastIndexOf('/') + 1);
        const rec = r.parts[part].entities.lightSources[id];
        const target = rec.heroAttached ? r.state.youmonst : r.ref(rec.target);
        const type = rec.heroAttached || id.startsWith('light:monster:') ? LS_MONSTER : LS_OBJECT;
        const ls = { next: null, x: 0, y: 0, range: rec.radius, type, id: target, flags: 0 };
        (part !== currentId && snaps.get(part) ? snaps.get(part).lights : live).push(ls);
    }
    r.state.gl.light_base = linked(live);
}

// ── Import (FIELDS 0) ──

// Rebuild the game in `state` (js/gstate.js game, which NethackGame's
// startup has reset and given the record's options) from `record`.
export async function import_livesnap(record, state) {
    WRITTEN_GLYPHS.clear();
    WRITTEN_TERRAIN.clear();
    const types = record.game.parts.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    GLYPH_LIKE = new Map([...(types?.objectTypes ?? []), ...(types?.monsterTypes ?? [])].map((t) => [t.key, t.like]));
    const parts = expandParts(record.game);
    const global = parts.global;
    const currentId = record.game.manifest.currentLevel;
    // Steps 1-2: what role_init() and the tables read, then the modules
    // (FIELDS 4.1.1) and the tables (derivations "ruleset-static-tables").
    buildIndex(state);
    state.plname = global.player.name;
    // allmain.c moveloop() ran it once, before the boundary.
    await rcfile_only_this_option(state, false);
    restoreGameplayFlags(state, global.gameplayFlags, global.player);
    // The `undo` option (FIELDS 0 settings), which phase2/README.md says an
    // import carries over.
    state.iflags.undo = record.settings.historyEnabled;
    // Our own records' debug_hunger and debug_mongen (js/livesnap.js
    // wizardOptions()); with another writer's record both stay off, as a
    // configuration file cannot set them.
    const wizard = record.game.parts.presentation?.extensions?.[X.WIZARD_OPTIONS];
    if (wizard) Object.assign(state.iflags, { debug_hunger: wizard.debugHunger, debug_mongen: wizard.debugMonsterGeneration });
    state.pl_character = global.player.characterCode;
    state.catname = global.player.catName;
    state.dogname = global.player.dogName;
    state.horsename = global.player.horseName;
    if (global.player.preferredPet) state.gp.preferred_pet = flip(X.PREFERRED_PET).get(global.player.preferredPet);
    const mod = global.extensions['ai.mazesofmenace.phase2.modules.v1'];
    const saved = record.config.jsModules ?? [];
    check_saved_modules(saved, extension_listing(state));
    await load_enabled_extensions(state, saved.map((m) => m.id));
    const identity = extension_save_identity(state);
    const ids = (list) => JSON.stringify(list.map((m) => [m.id, m.version, m.namespace]));
    if (ids(identity) !== ids(mod?.modules ?? []))
        throw new TypeError('the record\'s module identities differ from the configured modules\'');
    // Its role_init() runs role.c plnamesuffix(), which asks for a name when
    // the name is in sysopt.genericusers. The exporting game had already
    // accepted its name: plnamesuffix() checks only the name it starts
    // with, so a generic name typed at "Who are you?" stays for the rest of
    // the game (js/role_init.js). The import continues that game (FIELDS 0)
    // and does not ask, so the check is off while role_init() runs.
    const { genericusers } = state.sysopt;
    state.sysopt.genericusers = '';
    await newgame_pre_mklev(state);
    state.sysopt.genericusers = genericusers;
    // Its role_init() and u_init_misc() start a new game's pantheon,
    // beginner flag and gender over the record's (FIELDS 4.5, 4.6).
    Object.assign(state.flags, { pantheon: ix('pantheon', global.gameplayFlags.selectedPantheon),
        beginner: global.gameplayFlags.beginner, female: global.player.gender === 'female' });
    // role_init() gives a role with no gods of its own (the Priest) those
    // of the pantheon, which it picked at random.
    if (!roles[state.flags.initrole].lgod) {
        const { lgod, ngod, cgod } = roles[state.flags.pantheon];
        Object.assign(state.urole, { lgod, ngod, cgod });
    }
    if (mod) restore_extension_state(state, mod.moduleState);
    buildIndex(state);
    state.svp.pl_fruit = global.player.fruitName;
    // Step 3: the dungeon first, since every level id names a ledger of it;
    // then entities and the rest of the global part.
    restoreDungeonState(state, global.dungeon, { current: (lid) => lid === currentId });
    const r = new Reader(state, parts);
    r.current = currentId;
    const levels = new Map(Object.entries(parts).filter(([, p]) => p.format === 'nethack-livesnap-level-1')
        .map(([id, p]) => [id, id === currentId ? 0 : num(p.lastActiveMove)]));
    for (const part of Object.values(parts)) {
        for (const rec of Object.values(part.entities?.objects ?? {})) fillObject(r, r.obj(rec.id), rec, levels);
        for (const rec of Object.values(part.entities?.monsters ?? {})) fillMonster(r, r.mon(rec.id), rec, levels);
    }
    const time = global.time;
    state.moves = num(time.moves);
    // FIELDS 4.3: "A loader converts that instant to the ruleset's saved
    // birth-time value", u.ubirthday's time_t, in place of the launch's.
    state.ubirthday = Date.parse(time.birthDatetime) / 1000;
    const id = global.identity;
    state.context.ident = num(id.nextEntity);
    state.svt.timer_id = num(id.nextTimer);
    state.hero_seq = num(id.heroSequence);
    restoreHero(r, global.hero);
    restoreKnowledgeState(state, global.knowledge, global.dungeon.generatedLevels);
    restoreProgressState(state, global.progress);
    restoreStaticOverlays(state, global.staticOverlays);
    restoreMongenOrder(state, parts.presentation?.extensions?.[X.MONGEN_ORDER]);
    // Our own records' iflags.invis_goldsym (js/livesnap.js statusGold()),
    // before the redraw draws the status line with it.
    state.iflags.invis_goldsym = Boolean(parts.presentation?.extensions?.[X.STATUS_GOLD]?.invisible);
    // Our own records' shk.c empty_shops[] (js/livesnap.js emptyShops()).
    parts.presentation?.extensions?.[X.EMPTY_SHOPS]?.rooms.forEach((room, i) => { state.shk_empty_shops[i] = room; });
    restoreCommandContextState(r, global.commandContext);
    // Our own records' bytes after the jingle's NUL (js/livesnap.js jingleBytes()).
    state.context.jingle = parts.presentation?.extensions?.[X.JINGLE_BYTES]?.bytes ?? state.context.jingle;
    // Our own records' leftover level regions (js/livesnap.js levelRegions()).
    state.lregions = structuredClone(parts.presentation?.extensions?.[X.LEVEL_REGIONS]?.regions ?? []);
    // Our own records' free rectangles (js/livesnap.js freeRects()).
    const rects = parts.presentation?.extensions?.[X.FREE_RECTS]?.rects;
    if (rects) {
        init_rect();
        state.rect_cnt = rects.length;
        rects.forEach(([lx, ly, hx, hy], i) => Object.assign(state.nhrect[i], { lx, ly, hx, hy }));
    }
    // Our own records' leftover level coder (js/livesnap.js desCoder()).
    const coder = parts.presentation?.extensions?.[X.DES_CODER];
    if (coder) restore_des_coder(state, coder);
    // Our own records' cmd.c gc.clicklook_cc (js/livesnap.js clickPosition()).
    const click = parts.presentation?.extensions?.[X.CLICK_POSITION];
    if (click) state.clicklook_cc = { x: click.x, y: click.y };
    restoreHistoryState(state, global.history);
    // questpgr.c's static Lua state: once made, the pager draws nothing.
    if (global.scriptState.data.questTextLoaded) state.questlua = ['law', 'neutral', 'chaos'];
    // nhlua.c tutorial()'s two gates change together (FIELDS 11.5).
    if (!global.scriptState.data.tutorialTransitionAvailable) {
        state.gl.nhcore_call_available ??= Array(NUM_NHCORE_CALLS).fill(true);
        state.gl.nhcore_call_available[NHCORE_ENTER_TUTORIAL] = false;
        state.gl.nhcore_call_available[NHCORE_LEAVE_TUTORIAL] = false;
    }
    const cb = global.scriptState.data.callbacks;
    if (cb.commandBefore.length || cb.endTurn.length) {
        // js/nhlua.js tutorial_enter().
        state.tutorialCallbacks = { cmd_before: cb.commandBefore.length > 0, end_turn: cb.endTurn.length > 0 };
    }
    if (global.tutorial.hungerWarningCompleted) state.tutorial_events = { ...state.tutorial_events, hunger: false };
    if (global.tutorial.suspension) restoreTutorialSuspension(r, global.tutorial.suspension);
    const go = global.ordering;
    state.gm.migrating_mons = r.chain(go.migratingMonsters, 'nmon', (m) => r.mon(m));
    state.gm.migrating_objs = r.chain(go.migratingObjects, 'nobj');
    state.gm.mydogs = r.chain(go.followersInTransit, 'nmon', (m) => r.mon(m));
    // Step 4: levels.
    const snaps = new Map();
    for (const [lid, part] of Object.entries(parts)) {
        if (part.format === 'nethack-livesnap-level-1') snaps.set(lid, buildLevelDocument(r, part, lid === currentId));
    }
    // gb.billobjs, by the level of the shopkeeper whose bill holds each.
    const bills = new Map();
    for (const oid of go.billObjects) {
        const rec = global.entities.objects[oid];
        const part = r.owner.get(r.ref(rec.placement.shopkeeper)) ?? currentId;
        if (!bills.has(part)) bills.set(part, []);
        bills.get(part).push(oid);
    }
    for (const [lid, ids] of bills) if (snaps.get(lid)) snaps.get(lid).billobjs = r.chain(ids, 'nobj');
    restoreTimers(r, global, snaps, currentId, parts.presentation?.extensions?.[X.SHARED_TIMER_IDS]);
    restoreLights(r, global, snaps, currentId);
    state._savedLevels = {};
    for (const [lid, snap] of snaps) {
        if (lid === currentId) continue;
        const ids = parts[lid].ordering.floorObjects.map(idNumber);
        if (ids.length) snap.level._objlistOrder = ids;
        delete snap.subrooms;
        delete snap.glyphs;
        // Our own records' region-tmstamp (js/livesnap.js regionStamps()).
        const stamp = parts.presentation?.extensions?.[X.REGION_STAMPS]?.[idNumber(lid)];
        if (stamp !== undefined) snap.regionMoves = stamp;
        state._savedLevels[idNumber(lid)] = snap;
    }
    installCurrent(state, snaps.get(currentId));
    // FIELDS 12.1 lockAttempt.door is a square of the current level; C's
    // gx.xlock.door points at its rm, which lock.c lock_action() and
    // picklock() read (doormask), so it is found once the level is in.
    const door = state.xlock?.door;
    if (door) state.xlock.door = state.level.at(door.x, door.y);
    // FIELDS 6.1: the cleanup counter is the number of `deleted` nodes,
    // the dead monsters awaiting cleanup that mon.c dmonsfree() will unlink
    // (hit points below 1, not a vault guard); recounted here, never read.
    state.iflags.purge_monsters = 0;
    for (let m = state.level.monlist; m; m = m.nmon) if (m.mhp < 1 && !m.isgd) state.iflags.purge_monsters++;
    // Step 5: derivations.json, in order. The ones before
    // "vision-and-lighting" were made as the records above were read (see
    // the table at the top of this file); deriveState() runs dorecover()'s
    // tail and resets vision, restore_extension_reflections() rebuilds the
    // module's reflection overlays from the api.state key its level
    // definition names (API.md, `level.reflectionState`), and redraw() is
    // "presentation". The RNG (PRNG) streams, core and display,
    // go back last, over whatever the redraw drew from the display stream.
    if (parts.presentation) restoreDisplayOptions(state, parts.presentation);
    deriveState(state);
    restore_extension_reflections(state);
    // Our own records' transparency index rows (js/livesnap.js visionIndex()),
    // over the one vision_reset() rebuilt, before the redraw sees with them.
    setTransparencyRows(parts.presentation?.extensions?.[X.VISION_INDEX] ?? {});
    // Our own records' stale iflags.terrain_typ (js/livesnap.js terrainStatus()),
    // over deriveState()'s MAX_TYPE, before the redraw draws the status line.
    state.iflags.terrain_typ = parts.presentation?.extensions?.[X.TERRAIN_STATUS]?.typ ?? state.iflags.terrain_typ;
    const current = snaps.get(currentId);
    await redraw(state, parts.presentation, current.glyphs);
    delete current.glyphs;
    const rng = global.rng;
    restoreRngStream(state.coreCtx, rng.core);
    restoreRngStream(state.displayCtx, rng.display);
    return true;
}

// TutorialSuspension (FIELDS 11.6): what js/nhlua.js nhl_gamestate() put
// aside. The suspended hero is read by restoreHero() into a view of the
// game whose u, spells and slots are its own, so the live ones stay.
function restoreTutorialSuspension(r, susp) {
    const state = r.state;
    const view = Object.create(state, { u: { value: structuredClone(state.u), writable: true },
        svs: { value: { spl_book: structuredClone(state.svs.spl_book) } },
        youmonst: { value: {} }, flags: { value: { ...state.flags } } });
    restoreHero(Object.create(r, { state: { value: view } }), susp.hero);
    Object.assign(state, { gmst_stored: true, gmst_moves: num(susp.moves), gmst_ubak: view.u,
        gmst_invent: view.invent, gmst_spl_book: view.svs.spl_book,
        gmst_disco: [...state.svd.disco], gmst_mvitals: structuredClone(state.mvitals) });
    discoveries(state, state.gmst_disco, susp.objectDiscoveries);
    for (const mv of state.gmst_mvitals) mv.mvflags &= ~MV_KNOWS_EGG;
    eggs(state.gmst_mvitals, susp.eggKnowledge);
    restoreMonsterVitality(state.gmst_mvitals, susp.monsterVitality);
}

// derivations.json after the tables: class and template aliases are set as
// each record is filled; what remains is restore.c dorecover()'s tail.
function deriveState(state) {
    adj_erinys(state.u.ualign.abuse, state);
    init_oclass_probs(state);
    state.youmonst.cham = state.u.mcham;
    // restore.c restgamestate() reads the hero into a zeroed youmonst, so
    // set_mon_data() finds no old form whose speed would prorate umovement.
    state.youmonst.data = null;
    const restoring = state.program_state.restoring;
    state.program_state.restoring = 1;
    // set_uasmon() ends in polysense(), which sets the warned-of species and
    // traits from the hero's form alone; the record's warningTarget (FIELDS
    // 12.1) also holds one set otherwise (wizcmds.c's Warn_of_mon intrinsic
    // warns of grid bugs), so it is put back over what polysense() made.
    const { speciesidx, polyd } = state.context.warntype;
    try {
        set_uasmon(state);
    } finally {
        state.program_state.restoring = restoring;
    }
    Object.assign(state.context.warntype, { speciesidx, polyd,
        species: speciesidx >= 0 ? state.mons[speciesidx] : null });
    // worn.c setworn() adds each slot's mask (but a swap weapon's or the
    // quiver's) to u.uprops[oc_oprop].extrinsic, also for an object with no
    // property (oc_oprop 0), and Ring_off_or_gone() checks it. FIELDS 5
    // carries the ruleset's properties only, so u.uprops[0] is rebuilt from
    // the worn slots.
    state.u.uprops[0].extrinsic = WORN_SLOTS.reduce((mask, { mask: m, field }) => (m & (W_SWAPWEP | W_QUIVER)
        || !state[field] || state.objects[state[field].otyp].oc_oprop ? mask : mask | m), 0);
    // FIELDS 10.4, "Monk body-armor penalty": worn.c setworn(),
    // which restore.c calls for each worn object, sets iflags.tux_penalty
    // from the suit and the role.
    state.iflags.tux_penalty = Boolean(state.uarm && state.urole?.filecode === 'Mon' && state.urole.spelarmr);
    // restore.c dorecover(): the symbol set in use is not saved, and the
    // rc file's selects the primary one, so a game on the Rogue level takes
    // its symbols, as goto_level() does on arrival.
    if (Is_rogue_level(state.u.uz, state)) assign_graphics(ROGUESET, state);
    reset_glyphmap(state);
    // allmain.c moveloop_preamble() and dorecover(): the state every command
    // boundary has.
    Object.assign(state.program_state, { beyond_savefile_load: 1, something_worth_saving: 1, in_moveloop: 1 });
    // level_status (hack.h) has no FIELDS.md field; C never saves it. A
    // restore's getlev() of the hero's level resets it (restore.c:1113),
    // sets shkready (1251) and leaves it ready (1385), as every level the
    // hero plays on is once mklev.c makelevel() or getlev() has finished.
    state.level_status = zero_levelstatus();
    state.level_status.shkready = state.level_status.ready = 1;
    state.flags.moonphase = phase_of_the_moon(state);
    state.flags.friday13 = friday_13th(state);
    state.urealtime.start_timing = getnow(state);
    set_savefile_name(state);
    maybe_shuffle_customizations(state);
    // derivations "vision-and-lighting": FIELDS.md holds no vision table, so
    // vision.c vision_reset() rebuilds it from the restored terrain, as a C
    // restore does, and redraw() then recalculates what the hero sees. Our
    // own records carry the rows C left unlike the terrain, which the import
    // sets again (js/livesnap.js visionIndex()); another writer's record of
    // such a game differs here (docs/testing.md, "Deliberate gaps").
    init_vision_globals();
    vision_reset();
    state.vision_full_recalc = 1;
    // u_on_newpos() leaves MAX_TYPE, "classify on the next status".
    state.iflags.terrain_typ = MAX_TYPE;
    // FIELDS 0: the import shows the exporting game's screen. botl.c's two
    // gb.blstats banks of BL_TERRAIN, which no field holds, change their
    // text only when their a_int changes (js/display.js _terrainStatus()),
    // and start zeroed (STONE, no text) in a new process. The exporting
    // game's banks have held another terrain since its first level arrival
    // unless it has stood on STONE ever since its process started, so they
    // start at MAX_TYPE ("none of the above", as botl.c:1270-1272 leaves
    // them) and the next status shows "Stone" for a hero on STONE.
    state.bl_terrain = [{ a_int: MAX_TYPE, val: '' }, { a_int: MAX_TYPE, val: '' }];
}

// The display options of the presentation part (FIELDS 14), which the
// options menu can change during a game, over the rc file's.
function restoreDisplayOptions(state, p) {
    const i = state.iflags;
    const m = p.mapWindow;
    const d = p.displayOptions;
    const attr = flip(X.ATTRS);
    // Menu colours and status highlights replace the rc file's, since the
    // options menu adds and removes them. Adding a menu colour turns
    // use_menu_color on, so the rules come before the record's flag.
    state.gm.menu_colorings = null;
    for (const rule of d.menuColorRules) {
        // Read as coloratt.c add_menu_coloring() reads a MENUCOLOR line.
        const [color, attribute] = rule.colorSpec.split('&');
        const c = match_str2clr(color, true);
        const a = attribute === undefined ? 0 : match_str2attr(attribute);
        // FIELDS 14: a reader rejects an invalid pattern.
        if (c === null || a === null || !add_menu_coloring_parsed(state, rule.pattern, c, a))
            throw new TypeError(`invalid menu colour ${JSON.stringify(rule)}`);
    }
    // Each string through botl.c parse_status_hl1(), as an rc file's
    // OPTIONS=hilite_status line is read.
    i.status_hilites = [];
    for (const rule of d.statusHighlightRules) parse_status_hl1({ iflags: i, liveConfigErrors: [] }, rule);
    Object.assign(i, { wc_hilite_pet: m.highlightPets, hilite_pile: m.highlightObjectPiles,
        getloc_usemenu: m.useLocationMenus, getpos_coords: flip(X.COORDS).get(m.coordinateDisplay) ?? 'n',
        getloc_filter: at(['none', 'view', 'area'], m.locationFilter), getloc_moveskip: m.skipSimilarTerrain,
        wc2_petattr: Number(attr.get(m.petHighlightAttribute) ?? 7),
        wc_color: d.useColor, wc_inverse: d.useInverse, customcolors: d.customColors,
        customsymbols: d.customSymbols, bouldersym: d.boulderCodePoint === 96 ? i.bouldersym : d.boulderCodePoint,
        wc2_hitpointbar: d.hitPointBar, wc2_statuslines: d.statusLines === 'three' ? 3 : 2,
        hilite_delta: d.statusHighlightTurns, perm_invent: d.persistentInventory,
        perminv_mode: Number(flip(X.PERMINV).get(d.persistentInventoryMode) ?? 0),
        menuobjsyms: at(X.MENU_OBJSYMS, d.menuObjectSymbols), menu_overlay: d.menuOverlay,
        use_menu_color: d.useMenuColor, toptenwin: d.topScoresWindow });
    // options.c set_menuobjsyms_flags(): the two flags the menus read go with
    // the mode, which a game may have changed in play from the rc file's.
    i.menu_head_objsym = (i.menuobjsyms & 1) !== 0;
    i.use_menu_glyphs = (i.menuobjsyms & (2 | 4)) !== 0;
    i.menu_headings = { ...i.menu_headings, color: at(X.MENU_COLORS, d.menuHeadingColor, 8),
        attr: Number(attr.get(d.menuHeadingAttribute) ?? 7) };
    // js/options.js parseNethackrc() makes status_conditions for every game.
    for (const c of X.CONDITIONS) i.status_conditions[lcase(c)] = d.statusConditions.includes(c);
    state.gc.condmenu_sortorder = d.statusConditionSort === 'ranking' ? 1 : 0;
    // A symbol set chosen in play: the rc file's is installed already.
    // options.c doset() then runs reglyph_darkroom() (opt_need_redraw),
    // which gives S_darkroom the new set's S_room; the remembered glyphs it
    // also rewrites are the record's again in redraw().
    let changed = false;
    for (const [set, name] of [[PRIMARYSET, d.primarySymbolSet], [ROGUESET, d.rogueSymbolSet]]) {
        if ((state.gs.symset[set]?.name ?? null) === name) continue;
        load_symset(name, set, state);
        changed = true;
    }
    if (changed) reglyph_darkroom(state);
}

// Presentation (FIELDS 14): docrt(), then the glyphs the record says the
// screen showed where they differ from map memory, the status lines and
// the message window.
async function redraw(state, p, glyphs) {
    // FIELDS 0 and 14: the import shows the exporting game's screen and
    // prints nothing. With spot_monsters or mention_map on, this vision
    // recalculation would announce what the exporter's next one does
    // (hack.c notice_all_mons(), display.c show_glyph()), so the redraw
    // holds the block C's newgame() holds (allmain.c notice_mon_off()).
    notice_mon_off(state);
    // The vision recalculations newsym() the squares in sight, which
    // updates the hero's memory of them (lastseentyp, waslit, seenv) where
    // the terrain changed out of sight of a redraw (a vault guard's
    // corridor); the record holds the exporter's memory, put back below.
    const seen = lastseentyp_grid(state).map((col) => [...col]);
    const memory = state.level.locations.map((col) => col.map((loc) => [loc.waslit, loc.seenv]));
    // The vision recalculation and docrt() draw monsters, and display.c
    // display_monster() marks each one it draws as ever seen
    // (meverseen), but a record can hold a shown monster that was never
    // seen in its present shape (read.c forget() clears the flag and leaves
    // the map as it was); FIELDS 6.1 `everSeen` is what the record says.
    const everSeen = [];
    for (let m = state.level.monlist; m; m = m.nmon) everSeen.push([m, m.meverseen]);
    // display.c newsym() (973) and feel_location() (861) mark an engraving
    // on a square they draw as revealed, but the exporter can see one it
    // never drew: engrave.c doengrave() moves an engraving a wand teleports
    // with erevealed 0 (1068). FIELDS 9.2 `revealed` is what the record says.
    const revealed = [];
    for (let e = state.head_engr; e; e = e.nxt_engr) revealed.push([e, e.erevealed]);
    // display.c map_object() observes a generic object it draws near the
    // hero (observe_object(): dknown, and discover_object() marks the type
    // encountered in svd.disco), but the exporting game need not have
    // redrawn that square since the hero came near; FIELDS 7.1
    // `knownDescription` and the knowledge part are what the record says.
    const known = [];
    for (let o = state.level.objlist; o; o = o.nobj) known.push([o, o.dknown]);
    const encountered = state.objects.map((t) => t.oc_encountered);
    const disco = [...state.svd.disco];
    const felt = state.u.bc_felt;
    await cliparound(state.u.ux, state.u.uy, state);
    // display.c wall_angle() reports a wall it cannot draw with impossible()
    // each time newsym() reaches it, as when a monster or the hero's sight
    // redraws one a #wizloadlua program laid; the exporting game printed
    // that report already, and the import's screen is the record's, so the
    // redraw drops it.
    const quiet = { onImpossible: () => {}, message: async () => {}, urgentMessage: async () => {} };
    await vision_recalc_async(0, quiet);
    await docrt({ restoreVision: () => vision_recalc(0, { onImpossible: quiet.onImpossible }), monsterEnv: quiet });
    for (const [m, flag] of everSeen) m.meverseen = flag;
    for (const [e, flag] of revealed) e.erevealed = flag;
    for (const [o, flag] of known) o.dknown = flag;
    state.objects.forEach((t, i) => { t.oc_encountered = encountered[i]; });
    disco.forEach((v, i) => { state.svd.disco[i] = v; });
    notice_mon_on(state);
    const grid = lastseentyp_grid(state);
    seen.forEach((col, x) => { grid[x] = col; });
    state.level.locations.forEach((col, x) => col.forEach((loc, y) => { [loc.waslit, loc.seenv] = memory[x][y]; }));
    // For a blind hero, the vision recalculation and docrt() feel the
    // squares around him, and display.c feel_location() sets or clears
    // u.bc_felt's bit for a ball or chain there; the exporting game ran no
    // such redraw.
    state.u.bc_felt = felt;
    // The exporting game's view (js/livesnap.js heroView()), which the
    // recalculations above made afresh.
    const view = p?.extensions?.[X.HERO_VIEW]?.rows;
    if (view) {
        state.viz_array.forEach((row, y) => { row.fill(0); state._viz_rmin[y] = COLNO; state._viz_rmax[y] = 0; });
        for (const [y, lo, hi, cells] of view) {
            [...cells].forEach((c, x) => { state.viz_array[y][x] = Number(c); });
            [state._viz_rmin[y], state._viz_rmax[y]] = [lo, hi];
        }
    }
    state.level.locations.forEach((col, x) => col.forEach((loc, y) => { loc.remembered_glyph = glyphs[x][y]; }));
    // FIELDS 14, "Drawn glyphs": a null list (the default) is a writer that
    // did not record the drawn map, so what docrt() drew stands.
    const drawn = new Map((p?.drawnGlyphs ?? []).map((d) => [`${d.x},${d.y}`, glyphNumber(d.glyph)]));
    // A reflection target (API.md, `reflect`) is redrawn from its source at
    // every show_glyph() and flush, by display PRNG calls while the hero
    // hallucinates, and the display PRNG is not the record's until the end
    // of the import. So the overlays are held back while the drawn glyphs go
    // on and the screen is flushed: a target shows what the record drew.
    const runtime = extension_runtime(state);
    const reflections = runtime?.reflections;
    if (reflections) runtime.reflections = new Map();
    for (let y = 0; y < 21 && p?.drawnGlyphs; y++) {
        for (let x = 1; x < 80; x++) {
            const want = drawn.get(`${x},${y}`)
                ?? state.level.locations[x][y].remembered_glyph?.glyph ?? G.GLYPH_UNEXPLORED_OFF;
            if ((state.gg.gbuf[y][x].glyphinfo?.glyph ?? G.GLYPH_UNEXPLORED_OFF) !== want)
                show_glyph_cell(x, y, map_glyphinfo(want, state));
        }
    }
    await flush_screen(1);
    if (reflections) runtime.reflections = reflections;
    // The status lines go on last. With statuslines:3 the first one shares
    // screen row 21 with the map's bottom row, and which of the two the
    // exporter's screen shows there depends on which C drew last, which no
    // record holds (docs/testing.md, "Deliberate gaps"). Drawing the map
    // last instead, as a single flush_screen() does, matched 170 fewer of
    // the 3,859 statuslines:3 reloads in the 12-01 reload sweep.
    // botl.c bot() draws nothing while u.uhp is -1, as read.c do_genocide()
    // leaves a polymorphed hero who genocided her own race, but the
    // exporting game's last status pass before then stored the values its
    // next one compares with, sending only those that changed
    // (evaluate_and_notify_windowport()), and cleared gu.update_all. The
    // import's pass stands in for that one; the record's screen (below)
    // shows whatever that game left drawn or erased since.
    // The fields enabled for the form the exporting game last assessed, and
    // the HD value its tty kept (js/livesnap.js statusForm()), as
    // botl.c status_initialize() enables them for that form.
    const form = p?.extensions?.[X.STATUS_FORM];
    if (form) {
        const enabled = state.gb.status_hilite_enabled;
        enabled[BL_HD] = form.polymorphed;
        enabled[BL_XP] = !form.polymorphed;
        enabled[BL_EXP] = state.flags.showexp && !form.polymorphed;
        if (form.hd !== null) state._statusHDShown = form.hd;
    }
    state.disp.botlx = true;
    await bot(true);
    const display = state.nhDisplay;
    // FIELDS 14: "readers join the elements with \n".
    const shown = p?.messageWindow?.currentMessages?.join('\n');
    if (shown) {
        const rows = shown.split('\n');
        // The record holds the exporting game's screen cells, so each is put
        // back as it was. A DEC line-drawing character in a farlook line
        // (`│`) is one an earlier g_putch() left where C's 0xf8 byte, which
        // the capture skips, was later printed; putch() would not print it
        // (termcap.js nomux_putch_byte()), and the repaint below keeps it.
        rows.forEach((row, y) => {
            for (let x = 0; x < row.length; x++) display.restoreCell(x, y, { ch: row[x], color: NO_COLOR, attr: 0 });
        });
        // js/display.js _buildScreenOutput() repaints row 0 from it.
        state._pending_message = rows.length > 1 ? rows.join('') : shown;
        display.topMessage = state._pending_message;
        if (rows.length > 1) state._pendingMessageLayout = { text: state._pending_message, rows };
        display.toplin = p.messageWindow.requiresAcknowledgement ? TOPLINE_NEED_MORE : TOPLINE_NON_EMPTY;
        messageWindow(state).cury = rows.length - 1;
    } else {
        display.toplin = TOPLINE_EMPTY;
        display.topMessage = state._ttyToplines;
    }
    // FIELDS 14 "Status time shown": what timebot() does with moves at that
    // turn; moves stays. bot() above stored the current turn, which the
    // shown one differs from, so the field is drawn.
    if (p?.statusTimeShown) {
        const moves = state.moves;
        state.moves = num(p.statusTimeShown);
        timebot_now();
        state.moves = moves;
    }
    // The coin prefix the exporting game's tty kept (js/livesnap.js
    // statusGold()), which the redraw above may have sent afresh.
    const gold = p?.extensions?.[X.STATUS_GOLD];
    if (gold) state._statusGoldShown = gold.shown;
    // Our own record holds botl.c's status-highlight state (js/livesnap.js
    // statusHighlights()). It goes on after the status passes above, whose
    // gu.update_all clears every timer and change flag and toggles the
    // bank index, so the next bot() starts from the exporting game's state.
    const hl = p?.extensions?.[X.STATUS_HIGHLIGHTS];
    if (hl) {
        const gb = state.gb;
        for (const name of X.STATUS_BANKS) gb[name] = hl[name];
        gb.status_hilite_chg = gb.status_hilite_chg_banks[0];
        gb.status_hilite_rule = hl.rules.map((bank) => bank.map((k, fld) => (k === null ? null
            : state.iflags.status_hilites.filter((r) => r.field === STATUS_FIELDS.find((f) => f.fld === fld).key)[k])));
        gb.now_or_before_idx = hl.index;
        gb.bl_hilite_moves = hl.moves;
        state._statusTitleBarSource = hl.titleBar;
        status_redraw_restored();
    }
    // Our own record also holds the exporting game's cells (js/livesnap.js
    // ttyScreen()), so the import shows what that game showed.
    const screen = p?.extensions?.[X.TTY_SCREEN];
    // The exporting game's row 0 left showing after its message window was
    // emptied (ttyScreen()), which the screen rebuild draws from here.
    if (screen?.staleTopLine) state._pending_message = screen.staleTopLine;
    // Our own record says whether getpos() is still in travel mode.
    if (screen) state.iflags.getloc_travelmode = Boolean(screen.getlocTravelMode);
    if (screen?.clip) {
        const [clipx, clipy, clipxmax, clipymax] = screen.clip;
        Object.assign(state.wintty, { clipping: true, clipx, clipy, clipxmax, clipymax });
    }
    if (screen) restoreScreenCells(screen.rows, state);
    // The status window's data (js/livesnap.js statusData()).
    if (screen) tty_status_restore_data(p.extensions[X.STATUS_DATA]?.rows, state);
    // The recorder's sticky raw mode, and its cursor (ttyScreen()).
    if (screen?.rawCursor) Object.assign(state.nhDisplay.nomuxRaw, { active: true, row: screen.rawCursor[0], col: screen.rawCursor[1] });
}
