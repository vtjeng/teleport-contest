// livesnap.js -- Livesnap export: a portable JSON save of the whole game at a
// top-level command boundary.
//
// The format is specified by the Phase II kit:
//   phase2/state/FIELDS.md          the normative field registry (cited below
//                                   by section number, e.g. "FIELDS 5.1");
//   phase2/state/livesnap.schema.json   its JSON Schema;
//   phase2/state/nethack-5.0.0.json the ruleset registry, whose enum keys
//                                   js/livesnap_registry.js copies;
//   phase2/state/authority.json     which field owns each fact;
//   phase2/state/derivations.json   what an importer rebuilds.
//
// exportLivesnap(state, launch, counters) returns one `mazes-phase2-session-3`
// record (FIELDS 0): { format, config, settings, game }, where `game` is a
// `nethack-livesnap-bundle-1` bundle of a manifest and parts:
//   global        hero, flags, dungeon topology, knowledge, global entities;
//   level:<n>     one part per retained level, keyed by its ledger number:
//                 the current level (state.level) and each level the hero
//                 has left (state._savedLevels[ledger], written by
//                 js/save.js savelev());
//   presentation  what the screen shows (message window, drawn glyphs).
//
// The port keeps C's structures under C's names, so most fields are one
// read: `state.u.uhp` is C's u.uhp, `state.context` is svc.context,
// `state.flags` and `state.iflags` are flags and iflags, `state.level` is
// svl.level, and so on. Each mapping below names the C value it reads.
//
// The export is a pure read. It draws no random number (the display RNG
// included), changes no game state and calls nothing that does: js/save.js
// savelev() and its helpers unlink timers and lights, and accessors such as
// js/dungeon.js level_info() create entries, so the chains are walked here
// directly. A command boundary has no occupation, prompt or pending level
// change, so call-stack state needs no field (FIELDS 12.1).
//
// Every record is written with explicit values for fields that have a
// schema default; the judge expands defaults before comparing (FIELDS 0),
// so explicit and elided defaults compare equal. Only members marked
// "O, absent", fields that an object's type does not select, and all-default
// map columns are left out.

import { KEYS, VALUES } from './livesnap_registry.js';
import { ledger_no, depth } from './dungeon.js';

// ── Wire helpers (FIELDS 1) ──

// int64: a canonical decimal string.
export function int64(value) {
    return String(Math.trunc(Number(value ?? 0)));
}

// The registry key of a C index (KEYS) or C value (VALUES); null when the
// index names nothing, which a nullable field writes as null.
export function key(table, index) {
    const keys = KEYS[table] ?? VALUES[table];
    return keys?.[index] ?? null;
}

// A monster species key; C's NON_PM (-1) is null.
export function species(index) {
    return index >= 0 ? key('monster', index) : null;
}

export const xy = (p) => [p.x, p.y];

// Canonical identifiers (FIELDS 0 table).
export const monsterId = (mon) => `monster:${mon.m_id}`;
export const objectId = (obj) => `object:${obj.o_id}`;

// level:<ledger> of a C d_level { dnum, dlevel }; null for C's "no level"
// (dlevel 0, or a dnum outside the dungeon table).
export function levelId(state, dlev) {
    if (!dlev || dlev.dlevel <= 0 || !state.dungeons?.[dlev.dnum]) return null;
    return `level:${ledger_no(dlev, state)}`;
}

// LevelAddress (FIELDS 3.1) of a d_level.
export function levelAddress(state, dlev) {
    return {
        levelId: levelId(state, dlev),
        dungeon: state.dungeons[dlev.dnum].dname,
        depth: depth(dlev, state),
        ledger: ledger_no(dlev, state),
    };
}

// Walk a C linked list: `next` names the link member (nobj, nmon, ...).
export function chain(first, next) {
    const out = [];
    for (let node = first; node; node = node[next]) out.push(node);
    return out;
}

// ── Ownership ──
//
// Every object and monster belongs to exactly one part (FIELDS 10.1): the
// level part whose chains hold it, or global for the hero's inventory,
// migrating entities, bill objects and anything else off every level. A
// reference to an entity is `#/entities/<kind>/<id>` inside its own part and
// `<partId>#/entities/<kind>/<id>` from another part (FIELDS 0). Writer
// records each entity's owner once, before any part is written, so every
// reference can be scoped.
export class Writer {
    constructor(state) {
        this.state = state;
        this.owner = new Map();   // monster or object -> part id
        this.objects = new Map(); // part id -> objects in claim order
        this.monsters = new Map(); // part id -> top-level monsters
        this.part = 'global';     // the part being written
    }

    // Claim an object and, recursively, its container contents.
    claimObject(obj, part) {
        if (this.owner.has(obj)) return;
        this.owner.set(obj, part);
        if (!this.objects.has(part)) this.objects.set(part, []);
        this.objects.get(part).push(obj);
        for (const inner of chain(obj.cobj, 'nobj')) this.claimObject(inner, part);
    }

    // Claim a top-level monster and its inventory.
    claimMonster(mon, part) {
        if (this.owner.has(mon)) return;
        this.owner.set(mon, part);
        if (!this.monsters.has(part)) this.monsters.set(part, []);
        this.monsters.get(part).push(mon);
        for (const obj of chain(mon.minvent, 'nobj')) this.claimObject(obj, part);
    }

    // { $ref } to an entity of `kind` ('objects', 'monsters', ...) owned by
    // `owner`, scoped from the part being written; null for no entity.
    refTo(kind, id, owner) {
        const scope = owner === this.part ? '' : owner;
        return { $ref: `${scope}#/entities/${kind}/${id}` };
    }

    objectRef(obj) {
        if (!obj) return null;
        return this.refTo('objects', objectId(obj), this.owner.get(obj) ?? this.part);
    }

    monsterRef(mon) {
        if (!mon) return null;
        return this.refTo('monsters', monsterId(mon), this.owner.get(mon) ?? this.part);
    }
}

// ── Retained levels ──
//
// One descriptor per level part, in ascending ledger order with the current
// level first. The current level's pieces live on `state` (C's svl.level,
// gs.stairs, head_engr, ...); a level the hero has left keeps the same
// pieces in the snapshot js/save.js savelev() stored, whose turn stamps
// (level flags' stasis_until, pets' edog times) savelev() made relative to
// `omoves`, the move the hero left it (C's saved level timestamp).
export function retainedLevels(state) {
    const here = ledger_no(state.u.uz, state);
    const levels = [{
        ledger: here,
        id: `level:${here}`,
        current: true,
        level: state.level,
        stairs: state.stairs,
        head_engr: state.head_engr,
        lastseentyp: state.lastseentyp,
        track: state.track,
        updest: state.updest,
        dndest: state.dndest,
        exclusion_zones: state.exclusion_zones,
        billobjs: state.gb?.billobjs ?? null,
        omoves: state.moves,
        lights: chain(state.gl?.light_base, 'next'),
    }];
    const saved = state._savedLevels ?? {};
    for (const ledger of Object.keys(saved).map(Number).sort((a, b) => a - b)) {
        if (ledger === here) continue;
        levels.push({ ...saved[ledger], ledger, id: `level:${ledger}`, current: false,
            lights: saved[ledger].lights ?? [] });
    }
    return levels;
}

// Assign every monster and object its owning part. Level chains first, so a
// level entity is never mistaken for a global one; then the global chains:
// hero inventory (C invent), the migration chains (gm.migrating_objs,
// gm.migrating_mons), each level's used-up bill objects (gb.billobjs, which
// FIELDS 10.2 makes global), a free ball and chain, and the tutorial's
// sequestered inventory (gmst_invent).
export function prepareWriter(state) {
    const w = new Writer(state);
    w.levels = retainedLevels(state);
    w.currentLevel = w.levels[0];
    for (const lev of w.levels) {
        for (const mon of chain(lev.level?.monlist, 'nmon')) w.claimMonster(mon, lev.id);
        for (const obj of chain(lev.level?.objlist, 'nobj')) w.claimObject(obj, lev.id);
        for (const obj of chain(lev.level?.buriedobjlist, 'nobj')) w.claimObject(obj, lev.id);
    }
    for (const obj of chain(state.invent, 'nobj')) w.claimObject(obj, 'global');
    for (const obj of chain(state.gm?.migrating_objs, 'nobj')) w.claimObject(obj, 'global');
    for (const mon of chain(state.gm?.migrating_mons, 'nmon')) w.claimMonster(mon, 'global');
    for (const lev of w.levels) {
        for (const obj of chain(lev.billobjs, 'nobj')) w.claimObject(obj, 'global');
    }
    for (const obj of [state.uball, state.uchain]) if (obj) w.claimObject(obj, 'global');
    for (const obj of chain(state.gmst_invent, 'nobj')) w.claimObject(obj, 'global');
    return w;
}
