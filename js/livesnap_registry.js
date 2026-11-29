// livesnap_registry.js -- the ruleset keys Livesnap writes, read from the
// kit's ruleset registry phase2/state/nethack-5.0.0.json. Livesnap names
// every enum value by its registry key ("small shield", "kitten",
// "fountain") rather than by a C index:
//
//   KEYS[enum][cIndex]     for every enum whose entries carry cIndex; unused
//                          indexes hold null. Object appearances share the
//                          object table's index space (FIELDS.md 11.4), so
//                          KEYS.object names any slot.
//   VALUES[enum][cValue]   for every enum whose entries carry cValue, which
//                          takes precedence over cIndex (C bit masks and
//                          signed codes such as alignment).
//   OBJECT_STATE[otyp]     the object's stateKind (FIELDS.md 7.1).
//   OBJECT_CONDITION[otyp] its conditionSemantics.

import registry from '../phase2/state/nethack-5.0.0.json' with { type: 'json' };

export const KEYS = {};
export const VALUES = {};
for (const [name, entries] of Object.entries(registry.enums)) {
    if (entries.every((e) => Number.isInteger(e.cValue))) {
        VALUES[name] = Object.fromEntries(entries.map((e) => [e.cValue, e.key]));
    } else if (entries.every((e) => Number.isInteger(e.cIndex))) {
        const table = [];
        for (const e of entries) table[e.cIndex] = e.key;
        KEYS[name] = Array.from(table, (k) => k ?? null);
    }
}
for (const e of registry.enums.objectAppearance) KEYS.object[e.cIndex] = e.key;
delete KEYS.objectAppearance;

export const OBJECT_STATE = [];
export const OBJECT_CONDITION = [];
for (const e of registry.enums.object) {
    OBJECT_STATE[e.cIndex] = e.stateKind;
    OBJECT_CONDITION[e.cIndex] = e.conditionSemantics;
}
