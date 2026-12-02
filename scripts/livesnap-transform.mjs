// livesnap-transform.mjs -- rewrite a Livesnap session record into other
// encodings that phase2/state/FIELDS.md permits a writer, so that an import
// check can show that js/livesnap_import.js reads every one the same way.
//
// Our exporter (js/livesnap.js) writes one encoding: explicit defaults, its
// own member order, all-default map columns left out. The judge imports
// records written by the organiser's reference engine, whose kit saves
// (phase2/example/*.livesnap.json) are canonical JSON: defaults left out and
// object members sorted. Each transform below is one freedom a writer has;
// `transformRecord(record, names)` applies several in order.
//
//   canonical  every schema default left out and every object's members
//              sorted, as the kit's saves are written (FIELDS 1, "Default
//              elision"; FIELDS 0 sorts members before comparing).
//   strip      every schema default left out, members in our order.
//   sort       every object's members sorted, defaults as given.
//   reverse    every object's members in reverse order, so that map
//              iteration (entities, parts, columns) runs backwards.
//   shuffle    every object's members in a seeded random order.
//   explicit   every schema default written out, and every map column
//              written in full (FIELDS 1: "A writer MAY emit an explicit
//              default"; FIELDS 8.2: an absent column is its constant).
//   local      the process-local fields FIELDS 0 tells the judge to delete
//              changed (gameId, generation, input and turn sequences), and
//              the optional non-authoritative manifest members a reader
//              ignores added (producer, meta, ruleset revision, level
//              summaries, part hrefs; FIELDS 2.1-2.6).
//   cache      a monster alignment cache from an earlier move written as
//              the neutral move "0" and null level, as writers emit it
//              (FIELDS 12.1, monsterAlignmentCacheMove).
//   stone      every "stone" lastSeenTerrain cell written as the legacy
//              null, which readers must accept (FIELDS 8.2).
//   eggs       a false entry for every species the egg-knowledge maps leave
//              out (FIELDS 0 omits false species before comparing).
//   blanks     each message-window row given trailing blanks, which readers
//              treat as absent (FIELDS 14, currentMessages); stagedMessages
//              left out, which writers may omit (FIELDS 14).
//   split      a multi-row currentMessages written as one element per row,
//              which readers join with "\n" (FIELDS 14).
//   recover    each engraving's recoverableText and
//              recoverableRememberedText written equal to its visible
//              text where left out, its stated default (FIELDS 9.2).
//   undrawn    drawnGlyphs null: a writer that did not record the drawn
//              map, so the reader redraws (FIELDS 14, "Drawn glyphs").
//   spec       the values FIELDS.md's wording gives where our writer,
//              like the kit's saves, copies C's: travelTarget null unless
//              commandContext.travel (FIELDS 5.1); a polymorphed hero's
//              gender the human form's, savedHumanGender (FIELDS 4.5); a
//              migrating or limbo monster's believedHeroPosition [0, 0]
//              and track empty (FIELDS 6.1).
//
// None of these but `undrawn` may change what the imported game does: a
// check imports the transformed record and compares its continuation with
// the original game's screens and PRNG calls. `undrawn` keeps the screen
// only where a redraw draws what the exporting game showed; FIELDS 14 lists
// where it does not (a hallucinating hero's random images, the engulfing
// box, a trap ^F drew over the hero), so a check applies it to such states
// knowing a difference there is expected.

import { COLUMN_DEFAULTS, expandedRecord, strippedRecord } from './livesnap-schema.mjs';
import { KEYS } from '../js/livesnap_registry.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Rebuild every object of `value` with its members in `order(keys)`.
function reorder(value, order) {
    if (Array.isArray(value)) return value.map((v) => reorder(v, order));
    if (!isObject(value)) return value;
    const out = {};
    for (const key of order(Object.keys(value))) out[key] = reorder(value[key], order);
    return out;
}

// A small deterministic generator (mulberry32) for `shuffle`.
function generator(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffled(record, seed = 1) {
    const random = generator(seed);
    return reorder(record, (keys) => {
        for (let i = keys.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [keys[i], keys[j]] = [keys[j], keys[i]];
        }
        return keys;
    });
}

const levelParts = (record) => Object.values(record.game.parts)
    .filter((p) => p.format === 'nethack-livesnap-level-1');

function explicit(record) {
    const out = expandedRecord(record);
    const cells = 80 * 21;
    for (const part of levelParts(out)) {
        for (const [group, defaults] of Object.entries(COLUMN_DEFAULTS)) {
            part.map[group] ??= {};
            for (const [name, fallback] of Object.entries(defaults)) {
                part.map[group][name] ??= Array.from({ length: cells }, () => structuredClone(fallback));
            }
        }
    }
    return out;
}

function local(record) {
    const out = structuredClone(record);
    const m = out.game.manifest;
    const g = out.game.parts.global;
    m.gameId = 'game:another-writer';
    g.identity.gameId = 'game:another-writer';
    m.generation = '4242';
    m.checkpoint.inputSequence = '987654';
    m.checkpoint.turnSequence = '876543';
    g.time.turnSequence = '876543';
    m.producer = { port: 'another-writer', version: '0.0.1', engineHash: 'abc' };
    m.meta = { playerName: 'someone else', moves: 1, savedAt: '1970-01-01T00:00:00Z' };
    m.ruleset.revision = 'f08b2abe';
    m.global.href = 'global.json';
    for (const level of m.levels) {
        level.part.href = `${level.levelId}.json`;
        level.summary = { displayName: 'elsewhere', lastActiveMove: 0 };
    }
    return out;
}

function cache(record) {
    const out = structuredClone(record);
    const cc = out.game.parts.global.commandContext;
    if ((cc.monsterAlignmentCacheMove ?? '0') !== out.game.manifest.checkpoint.moves) {
        cc.monsterAlignmentCacheMove = '0';
        cc.monsterAlignmentCacheSpecialLevel = null;
    }
    return out;
}

function stone(record) {
    const out = structuredClone(record);
    for (const part of levelParts(out)) {
        const column = part.map.memory?.lastSeenTerrain;
        if (column) part.map.memory.lastSeenTerrain = column.map((c) => (c === 'stone' ? null : c));
    }
    return out;
}

function eggs(record) {
    const out = structuredClone(record);
    const g = out.game.parts.global;
    const fill = (map) => {
        for (const species of KEYS.monster) if (!(species in map)) map[species] = false;
    };
    fill(g.knowledge.eggKnowledge ??= {});
    if (g.tutorial?.suspension) fill(g.tutorial.suspension.eggKnowledge ??= {});
    return out;
}

function blanks(record) {
    const out = structuredClone(record);
    const w = out.game.parts.presentation?.messageWindow;
    if (w?.currentMessages) w.currentMessages = w.currentMessages.map((t) => t.split('\n').map((r) => `${r}   `).join('\n'));
    if (w) delete w.stagedMessages;
    return out;
}

function split(record) {
    const out = structuredClone(record);
    const w = out.game.parts.presentation?.messageWindow;
    if (w?.currentMessages?.length) w.currentMessages = w.currentMessages.join('\n').split('\n');
    return out;
}

// A writer that normalises C's raw values to FIELDS.md's wording. Its
// record carries less of C's state (a finished travel's target; the
// polymorphed form's gender, which a reader can then only take to be the
// human form's), so the re-export of its import differs. The imported game
// must still continue as the original did, unless the form's gender
// differs from the human form's.
function spec(record) {
    const out = structuredClone(record);
    const g = out.game.parts.global;
    if (!g.commandContext.travel) g.hero.travelTarget = null;
    const poly = g.hero.polymorph;
    if (poly.currentSpecies !== poly.baseSpecies) g.player.gender = poly.savedHumanGender;
    for (const m of Object.values(g.entities.monsters ?? {})) {
        if (m.placement !== 'migrating' && m.placement !== 'limbo') continue;
        m.believedHeroPosition = [0, 0];
        m.track = [];
    }
    return out;
}

function recover(record) {
    const out = structuredClone(record);
    for (const part of levelParts(out)) {
        for (const e of Object.values(part.entities?.engravings ?? {})) {
            e.recoverableText ??= e.actualText;
            e.recoverableRememberedText ??= e.rememberedText;
        }
    }
    return out;
}

function undrawn(record) {
    const out = structuredClone(record);
    if (out.game.parts.presentation) out.game.parts.presentation.drawnGlyphs = null;
    return out;
}

export const TRANSFORMS = {
    canonical: (r) => reorder(strippedRecord(r), (keys) => keys.sort()),
    strip: strippedRecord,
    sort: (r) => reorder(r, (keys) => keys.sort()),
    reverse: (r) => reorder(r, (keys) => keys.reverse()),
    shuffle: (r) => shuffled(r),
    explicit,
    local,
    cache,
    stone,
    eggs,
    blanks,
    split,
    recover,
    undrawn,
    spec,
};

export function transformRecord(record, names) {
    return names.reduce((r, name) => {
        const t = TRANSFORMS[name];
        if (!t) throw new Error(`unknown Livesnap transform ${name}`);
        return t(r);
    }, record);
}
