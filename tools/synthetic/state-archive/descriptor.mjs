// The archive's cells: coarse descriptions of a game state, read from a
// Livesnap record the port exported (phase2/state/FIELDS.md names each
// field read here).
//
// One record gives several small cells rather than one tuple of every
// feature, which would make nearly every state its own cell:
//
// - `place`: the hero's dungeon and depth band (`Mines:2-4`);
// - `place|condition` for each hero condition that holds (polymorphed,
//   riding, engulfed, held, trapped, blind, levitating, in a shop, owing a
//   bill, and the like), so a condition counts again in each place;
// - `pets:<n>` (0, 1, 2+ tame monsters on the level);
// - `rare:<key>` for each rarely set Livesnap key (rare-keys.json) the
//   record sets, keyed as tools/livesnap-coverage/coverage.mjs keys them.
import fs from 'node:fs';
import { recordHits } from '../../livesnap-coverage/coverage.mjs';

export const RARE_KEYS = new Set(Object.keys(JSON.parse(fs.readFileSync(new URL('./rare-keys.json', import.meta.url), 'utf8')).keys));

const DUNGEON = {
    'The Dungeons of Doom': 'Doom', 'The Gnomish Mines': 'Mines', 'The Quest': 'Quest', Sokoban: 'Sokoban',
    'Fort Ludios': 'Ludios', Gehennom: 'Gehennom', "Vlad's Tower": 'Vlad', 'The Elemental Planes': 'Planes',
    'The Tutorial': 'Tutorial',
};
const band = (d) => (d <= 1 ? '1' : d <= 4 ? '2-4' : d <= 9 ? '5-9' : d <= 19 ? '10-19' : '20+');

// hero.properties members whose timeout or source makes a condition.
const PROPERTY_CONDITIONS = {
    blindness: 'blind', levitation: 'levitating', flying: 'flying', hallucination: 'hallucinating',
    stunned: 'stunned', confusion: 'confused', invisibility: 'invisible', 'fatal sickness': 'sick',
    petrification: 'stoning', strangulation: 'strangled', sliming: 'sliming', 'wounded legs': 'woundedLegs',
    'slippery fingers': 'slippery', vomiting: 'vomiting', deafness: 'deaf', sleepiness: 'sleepy',
};
const held = (p) => p && (p.intrinsic !== '0' || p.extrinsic !== '0') && p.blocked === '0';

// The hero's conditions in one record.
export function heroConditions(global, level) {
    const h = global.hero;
    const out = [];
    if (h.polymorph.currentSpecies !== h.polymorph.baseSpecies) out.push('polymorphed');
    if (h.riding.steed) out.push('riding');
    if (h.swallowing.active) out.push('engulfed');
    else if (h.swallowing.stuckTo) out.push('held');
    if (h.trap.kind !== 'none') out.push(`trap:${h.trap.kind}`);
    if (h.punishment.ball) out.push('punished');
    if (h.lycanthropeSpecies) out.push('lycanthrope');
    if (h.inWater) out.push('underwater');
    if (h.buried) out.push('buried');
    if (h.undetected) out.push('hiding');
    if (/weak|faint/iu.test(h.hunger.category)) out.push(`hunger:${h.hunger.category}`);
    if (h.health.current * 4 < h.health.maximum) out.push('lowHp');
    for (const [name, c] of Object.entries(PROPERTY_CONDITIONS)) if (held(h.properties[name])) out.push(c);
    if (h.rooms.currentShops.length) out.push('inShop');
    const keepers = Object.values(level?.entities?.monsters ?? {}).map((m) => m.extra?.shopkeeper).filter(Boolean);
    if (keepers.some((s) => (s.bill?.length ?? 0) > 0 || BigInt(s.debit ?? 0) > 0n)) out.push('owesShop');
    return out;
}

// The cells one record falls in, and the rare keys it sets.
export function recordCells(record) {
    const parts = record.game.parts;
    const global = parts.global;
    const level = parts[global.hero.level];
    const id = level?.identity;
    const place = id ? `${DUNGEON[id.dungeon] ?? id.dungeon}:${band(id.depth)}` : 'nowhere';
    const cells = [place];
    for (const c of heroConditions(global, level)) cells.push(`${place}|${c}`);
    const pets = Object.values(level?.entities?.monsters ?? {}).filter((m) => m.tameness > 0).length;
    cells.push(`pets:${pets > 1 ? '2+' : pets}`);
    const rare = [];
    for (const [key, h] of recordHits(record).hits) if (h.set && RARE_KEYS.has(key)) rare.push(key);
    for (const key of rare) cells.push(`rare:${key}`);
    return { cells, rare };
}
