// Generate batch 13 game specifications for bot/play.mjs (closed-loop play).
// Usage: node level-loading.mjs --count 100 --seed 20261113 [--out inputs/games.jsonl] [--start 1] [--prefix g] [--families a,b] [--weights a:2,b:1] [--omit-probe-kinds 0.5]
// --omit-probe-kinds p: a game's probes from other scenario families come
// from a random subset of SCENARIO_FAMILIES, each left out with probability
// p (lib.mjs omitKinds()); the sources of a game that drew one name the
// kinds kept.
// Assembled in Phase I by concatenating part files that are not kept; edit this file.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng, omitKinds, omitProbeKindsArg } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261113'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Ansel', 'Brigid', 'Corwin', 'Delphine', 'Emrys', 'Fenna', 'Gawain', 'Halvard', 'Isolde', 'Jory', 'Katla', 'Lorcan', 'Maren', 'Niamh', 'Odo', 'Petra', 'Quill', 'Runa', 'Soren', 'Thea', 'Ulric', 'Vesna'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
function sample(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(rng.int(a.length), 1)[0]); return out; }
import { RAW_KEY_FAMILIES } from '../bot/raw-keys.mjs';
// ---- characters: shuffled rounds over all 73 combinations.
let charPool = [];
function nextCharacter() {
    if (!charPool.length) {
        charPool = VALID_CHARACTERS.map((c) => ({ ...c }));
        for (let i = charPool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [charPool[i], charPool[j]] = [charPool[j], charPool[i]]; }
    }
    return { ...charPool.pop(), name: pick(NAMES) };
}

// ---- dates (as batch 6). calendar.c phase_of_the_moon() (0 new, 4 full),
// friday_13th(), night() (hour < 6 or > 21), midnight() (hour 0).
function moonPhase(d) {
    const year = d.getUTCFullYear() - 1900;
    const diy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
    const goldn = (year % 19) + 1;
    let epact = (11 * goldn + 18) % 30;
    if ((epact === 25 && goldn > 11) || epact === 24) epact++;
    return (((((diy + epact) * 6) + 11) % 177) / 22 | 0) & 7;
}
const fmt = (d) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
function randomDate(lo = 2000, hi = 2030) {
    const t0 = Date.UTC(lo, 0, 1); const t1 = Date.UTC(hi, 11, 31);
    return new Date(t0 + Math.floor(rng.next() * (t1 - t0) / 1000) * 1000);
}
function nthSunday(year, month, n) { const d = new Date(Date.UTC(year, month, 1)); return (7 - d.getUTCDay()) % 7 + 1 + 7 * (n - 1); }
const DATE_KINDS = ['fullmoon', 'newmoon', 'fri13', 'dstspring', 'dstfall', 'midnight', 'night', 'summer', 'winter'];
function specialDate(kind) {
    for (let tries = 0; tries < 100000; tries++) {
        const d = randomDate();
        const safeHour = () => d.setUTCHours(rng.range(8, 19), rng.range(0, 59), rng.range(0, 59));
        switch (kind) {
        case 'fullmoon': safeHour(); if (moonPhase(d) === 4) return { dt: fmt(d), kind }; break;
        case 'newmoon': safeHour(); if (moonPhase(d) === 0) return { dt: fmt(d), kind }; break;
        case 'fri13': { d.setUTCDate(13); safeHour(); if (d.getUTCDay() === 5) return { dt: fmt(d), kind }; break; }
        case 'dstspring': case 'dstfall': {
            const y = d.getUTCFullYear(); const spring = kind === 'dstspring';
            const day = spring ? nthSunday(y, 2, 2) : nthSunday(y, 10, 1);
            const x = new Date(Date.UTC(y, spring ? 2 : 10, day + rng.range(-1, 1), rng.range(0, 4), rng.range(0, 59), rng.range(0, 59)));
            return { dt: fmt(x), kind };
        }
        case 'midnight': d.setUTCHours(0, rng.range(0, 59), rng.range(0, 59)); return { dt: fmt(d), kind };
        case 'night': d.setUTCHours(pick([22, 23, 1, 2, 3, 4, 5]), rng.range(0, 59), rng.range(0, 59)); return { dt: fmt(d), kind };
        case 'summer': d.setUTCMonth(rng.range(5, 7), rng.range(1, 28)); safeHour(); return { dt: fmt(d), kind };
        case 'winter': d.setUTCMonth(pick([0, 1, 11]), rng.range(1, 28)); safeHour(); return { dt: fmt(d), kind };
        default: break;
        }
    }
    throw new Error(`no date for ${kind}`);
}
function anyDate() { if (chance(0.2)) return specialDate(pick(DATE_KINDS)); return { dt: fmt(randomDate()), kind: 'random' }; }
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + rng.range(600, 20 * 86400));
    return fmt(d);
}

// ---- rc files: batch 6's plain and option-heavy mixes, plus (in 30% of
// games) options no game of batches 4-6 set (see README.md, "Options").
function charLine(c) { return `OPTIONS=name:${c.name},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}`; }
function plainTokens() {
    const t = [];
    if (chance(0.92)) t.push('!tutorial');
    if (chance(0.55)) t.push('!legacy');
    for (const [o, p] of [['symset:DECgraphics', 0.55], ['!autopickup', 0.65], ['suppress_alert:3.4.3', 0.5], ['showexp', 0.25], ['time', 0.35], ['color', 0.25], ['lit_corridor', 0.1], ['pushweapon', 0.1], ['!verbose', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.25)) t.push(pick(['disclose:-i -a -v -g -c -o', 'disclose:yi ya yv yg yc yo', 'disclose:+i +a -v -g -c -o']));
    return t;
}
const HILITES = [
    'hitpoints/100%/gray&normal', 'hitpoints/<100%/green&normal', 'hitpoints/<66%/yellow&normal', 'hitpoints/<50%/orange&normal',
    'hitpoints/<33%/red&bold', 'hitpoints/<15%/red&inverse', 'hitpoints/<=30%/bright-magenta/normal',
    'gold/up/yellow/down/brown', 'characteristics/up/green/down/red', 'wisdom/down/red/up/green',
    'condition/major/orange&inverse', 'condition/lev+fly/red&inverse', 'hunger/Hungry/yellow', 'hunger/Weak/red&bold',
    'power/<50%/cyan', 'experience-level/up/green', 'armor-class/down/green/up/red', 'dungeon-level/changed/cyan&underline',
    'alignment/Chaotic/red', 'carrying-capacity/Burdened/yellow&blink', 'title/up/bright-blue',
];
function optionLines() {
    const t = [];
    if (chance(0.9)) t.push('!tutorial');
    if (chance(0.5)) t.push('!legacy');
    const lines = [];
    if (chance(0.7)) {
        t.push(`statushilites:${pick([1, 3, 5, 10, 20])}`);
        const n = rng.range(1, 7);
        for (let i = 0; i < n; i++) lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`);
    } else if (chance(0.3)) t.push('statushilites:0');
    for (const [o, p] of [['showexp', 0.5], ['time', 0.5], ['hitpointbar', 0.4], ['symset:DECgraphics', 0.45], ['rest_on_space', 0.3], ['lit_corridor', 0.25],
        ['hilite_pet', 0.3], ['hilite_pile', 0.25], ['mention_walls', 0.15], ['mention_decor', 0.1], ['!verbose', 0.15], ['pushweapon', 0.2], ['autoquiver', 0.2],
        ['!sparkle', 0.15], ['standout', 0.15], ['implicit_uncursed', 0.1], ['!implicit_uncursed', 0.1], ['showrace', 0.15], ['!autoopen', 0.1], ['!confirm', 0.1],
        ['!safe_pet', 0.08], ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['sortloot:none', 0.1], ['!sortpack', 0.08], ['force_invmenu', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.6)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.55)) t.push(`number_pad:${pick([0, 1, 1, 2])}`);
    if (chance(0.5)) {
        t.push('autopickup');
        if (chance(0.7)) t.push(`pickup_types:${[...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$'}`);
        if (chance(0.2)) t.push(`pickup_burden:${pick(['unencumbered', 'burdened', 'stressed'])}`);
    } else t.push('!autopickup');
    if (chance(0.5)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.5)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.5)) t.push(`runmode:${pick(['teleport', 'run', 'walk', 'crawl'])}`);
    if (chance(0.3)) t.push('!color'); else if (chance(0.4)) t.push('color');
    if (chance(0.25)) t.push(`pettype:${pick(['cat', 'dog', 'horse', 'none'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'slime mold', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
    if (chance(0.2)) t.push(`disclose:${pick(['-i -a -v -g -c -o', 'yi ya yv yg yc yo', '+i +a +v +g +c +o'])}`);
    if (chance(0.15)) t.push(`paranoid_confirmation:${pick(['pray', 'attack', 'pray attack', 'quit'])}`);
    if (chance(0.1)) t.push(`whatis_coord:${pick(['compass', 'map', 'screen'])}`);
    if (chance(0.1)) t.push(`msghistory:${pick([5, 20, 60])}`);
    if (chance(0.1)) t.push(`boulder:${pick(['0', '`'])}`);
    return { tokens: t, lines };
}
const MENUCOLORS = ['MENUCOLOR=" blessed "=green', 'MENUCOLOR=" cursed "=red&bold', 'MENUCOLOR=" uncursed "=yellow', 'MENUCOLOR="(being worn)"=cyan&underline',
    'MENUCOLOR="(weapon in hand)"=magenta&inverse', 'MENUCOLOR="wand of"=bright-blue', 'MENUCOLOR="spellbook"=brown'];
// Options batches 4-6 never set (measured from their games.jsonl rc files).
function newOptions(t, lines) {
    for (const [o, p] of [['autodescribe', 0.35], ['!dark_room', 0.25], ['lootabc', 0.2], ['goldX', 0.15], ['herecmd_menu', 0.1], ['showscore', 0.25],
        ['menu_objsyms', 0.2], ['!travel', 0.02], ['autodig', 0.2], ['menu_overlay', 0.1], ['!menu_overlay', 0.1], ['quick_farsight', 0.15],
        ['!spot_monsters', 0.1], ['safe_wait', 0.1], ['!safe_wait', 0.1], ['showdamage', 0.3], ['!sounds', 0.1], ['nudist', 0.04], ['pauper', 0.04], ['!bones', 0.15],
        ['whatis_menu', 0.1], ['whatis_moveskip', 0.1], ['verbose', 0.1], ['!tips', 0.3]]) if (chance(p)) t.push(o);
    if (chance(0.25)) t.push(`pile_limit:${pick([0, 1, 3, 10])}`);
    if (chance(0.2)) t.push(`menu_headings:${pick(['bold', 'inverse', 'underline', 'none'])}`);
    if (chance(0.2)) t.push(`sortdiscoveries:${pick(['o', 's', 'c', 'a'])}`);
    if (chance(0.15)) t.push(`autounlock:${pick(['apply-key', 'kick', 'untrap', 'none', 'apply-key+kick'])}`);
    if (chance(0.2)) t.push(`menuinvertmode:${pick([0, 1, 2])}`);
    if (chance(0.3)) { t.push('menucolors'); for (const l of sample(MENUCOLORS, rng.range(1, 4))) lines.push(l); }
}
function rcText(c, tokens, lines = []) {
    const out = [charLine(c)];
    if (tokens.length) out.push(`OPTIONS=${tokens.join(',')}`);
    out.push(...lines);
    return `${out.join('\n')}\n`;
}

// ---- display and accessibility options the judge's sessions may set
// (options.c): accessiblemsg (pline.c prefixes a message with where it
// happened, in whatis_coord's form), mention_walls, mention_decor, verbose
// off, number_pad, msg_window and menustyle. numpadOk: the family does not
// walk by travel's vi-key cursor.
function a11yOptions(t, numpadOk) {
    if (chance(0.4)) { t.push('accessiblemsg'); if (chance(0.6)) t.push(`whatis_coord:${pick(['compass', 'map', 'screen', 'none'])}`); }
    if (chance(0.35)) t.push('mention_walls');
    if (chance(0.3)) t.push('mention_decor');
    if (chance(0.2)) t.push('!verbose');
    if (numpadOk && chance(0.4)) t.push(`number_pad:${pick([1, 1, 2, 0])}`);
    if (chance(0.35)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.35)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.15)) t.push('autodescribe');
    if (chance(0.1)) t.push(`msghistory:${pick([5, 20, 60])}`);
}

// ---- families (batch 13): each family aims at code the port changed in
// the two days before 11 November 2026 (see ../README.md), or at an area
// that found defects before. A probe is a 'seq' of agenda operations
// (command-probes.mjs, raw-keys.mjs). The comment on each scenario names the C
// functions it drives.
const ALL_FAMILIES = ['makemonx', 'dropterr', 'mergex', 'timersx', 'levelx', 'detectx', 'kickx', 'luadesx', 'cfgerr', 'terrainv', 'bonesshk', 'visionx', 'msgtypex', 'utf8x', 'symx', 'endx', 'musicx', 'regexx', 'hilitex', 'perminvx', 'rcsyntax', 'wizcmdx', 'symlive', 'symrc', 'makeuniq', 'flipmake', 'symlive2', 'symrc2', 'luasave', 'symutf', 'farlookx'];
const SCENARIO_FAMILIES = ['makemonx', 'dropterr', 'mergex', 'timersx', 'levelx', 'detectx', 'kickx', 'luadesx', 'terrainv', 'visionx'];
const FAMILIES = (arg('--families', '') || ALL_FAMILIES.join(',')).split(',');
const OMIT_PROBE_KINDS = omitProbeKindsArg(args);
// The scenario families the current game may mix in: all of them, or the
// subset game() keeps under --omit-probe-kinds.
let mixKinds = SCENARIO_FAMILIES;
// Whether the current game drew a probe from mixKinds: only then does its
// sources name them. Many families never mix.
let mixed = false;
const pickMixKind = () => { mixed = true; return pick(mixKinds); };
// raw-keys.mjs runs a game's probes only for families it lists (round 2 lost
// its new families' probes to this).
for (const f of ALL_FAMILIES) if (!RAW_KEY_FAMILIES.has(f)) throw new Error(`raw-keys.mjs RAW_KEY_FAMILIES lacks ${f}`);
const WEIGHTS = Object.fromEntries((arg('--weights', '') || '').split(',').filter(Boolean).map((x) => { const [f, w] = x.split(':'); return [f, Number(w)]; }));
const DATA = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'rc-option-data.json'), 'utf8'));
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor'];
const line = (s) => [...s, '\n'];
const seq = (name, ops) => ({ k: 'seq', name, ops });
const FIGHT = ['jackal', 'hill orc', 'gnome lord', 'giant rat', 'hobgoblin', 'coyote', 'newt', 'kobold', 'sewer rat', 'gecko'];
const dirKeys = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n'];
const kick = (d) => ['keys', ['\x04', d || pick(dirKeys)]];
// Special and unique monsters (monsters.h G_UNIQ / special rows), which
// data/rc-option-data.json's 334 names leave out. makemon() now admits every species.
const UNIQUES = ['Medusa', 'Wizard of Yendor', 'Croesus', 'Vlad the Impaler', 'Oracle', 'Death', 'Famine', 'Pestilence', 'Juiblex', 'Orcus', 'Yeenoghu', 'Demogorgon', 'Asmodeus', 'Baalzebub',
    'Dispater', 'Geryon', 'Lord Carnarvon', 'Pelias', 'Shaman Karnov', 'Hippocrates', 'King Arthur', 'Grand Master', 'Arch Priest', 'Orion', 'Master of Thieves', 'Lord Sato', 'Twoflower',
    'Norn', 'Neferet the Green', 'Minion of Huhetotl', 'Thoth Amon', 'Chromatic Dragon', 'Cyclops', 'Ixoth', 'Master Kaen', 'Nalzok', 'Scorpius', 'Master Assassin', 'Ashikaga Takauji',
    'Lord Surtur', 'Dark One', 'shopkeeper', 'guard', 'aligned cleric', 'high cleric', 'watchman', 'watch captain', 'Angel', 'Aleax', 'ki-rin', 'Archon', 'couatl', 'mail daemon',
    'djinni', 'water demon', 'ghost', 'shade', 'long worm', 'were', 'doppelganger', 'chameleon', 'sandestin', 'genetic engineer', 'priest', 'nurse'];
const MINIONS = ['Angel', 'Aleax', 'ki-rin', 'Archon', 'couatl', 'djinni', 'water demon', 'horned devil', 'barbed devil', 'succubus', 'vrock', 'hezrou', 'bone devil', 'ice devil', 'nalfeshnee',
    'pit fiend', 'balrog', 'marilith', 'erinys', 'imp', 'lemure', 'quasit'];
const SPECIAL_LEVELS = ['minetn', 'oracle', 'bigrm', 'soko1', 'soko4', 'medusa', 'castle', 'valley', 'rogue', 'minend', 'juiblex', 'orcus', 'wizard1', 'fakewiz1', 'sanctum', 'baalz', 'asmodeus', 'knox', 'strt', 'loca', 'goal'];
const anyMon = () => (chance(0.25) ? pick(UNIQUES) : pick(DATA.MONS));
const MODS = ['', '', '', 'tame ', 'peaceful ', 'hostile ', 'asleep ', 'invisible ', 'saddled ', 'tame invisible ', 'peaceful asleep '];
const TERR = ['pool', 'moat', 'lava', 'water', 'ice', 'fountain', 'sink', 'altar', 'grave', 'throne', 'tree', 'iron bars', 'cloud'];
const HOLES = ['hole', 'trap door', 'pit', 'spiked pit', 'level teleporter', 'teleportation trap', 'web', 'bear trap', 'land mine'];
const DROPS = ['dagger', 'boulder', 'egg', 'cockatrice egg', 'lit oil lamp', 'potion of oil', 'scroll of fire', 'spellbook of fireball', 'potion of acid', 'glob of gray ooze', 'glob of black pudding',
    '3 tallow candles', 'troll corpse', 'lizard corpse', 'cream pie', 'expensive camera', 'crystal ball', 'mirror', 'potion of water', 'blessed potion of water', 'figurine of a jackal',
    'ice box', 'large box', 'bag of holding', 'sack', 'heavy iron ball', 'iron chain', 'wand of digging', 'gold piece', '50 gold pieces', 'magic lamp', 'candelabrum', 'loadstone',
    'luckstone', 'statue of a newt', 'blessed figurine of an Archon', 'Amulet of Yendor', 'fake amulet of Yendor', 'Bell of Opening', '10 arrows', 'acid blob corpse', 'lichen corpse'];

// makemonx: makemon.c makemon() of every species (the species allowlist is
// gone, 80e08c984), MM_ADJACENTOK relocation (acf8d41c8), m_initweap(),
// m_initinv(), peace_minded(), minion.c and dog_move() for tame minions
// (2b641630f), and the monsters' first moves.
function makemonScenario() {
    switch (weighted([['spawn', 5], ['crowd', 2], ['minion', 2.5], ['special', 2], ['speclev', 1.5], ['corridor', 1], ['genocide', 0.8]])) {
    case 'spawn': { const ops = []; for (let i = 0; i < rng.range(1, 3); i++) ops.push(['create', `${pick(MODS)}${anyMon()}`]); ops.push(pick([['wait', rng.range(3, 10)], ['fight', rng.range(3, 6)], ['play', rng.range(10, 30)]])); if (chance(0.3)) ops.push(['xcmd', pick(['chat', 'monster'])], ['keys', ['\x1b']]); return seq('spawn', ops); }
    case 'crowd': return seq('crowd', [['create', `${rng.range(6, 20)} ${pick([...DATA.MONS, ...FIGHT])}`], ['wait', rng.range(2, 6)], ['create', `${rng.range(3, 9)} ${pick(DATA.MONS)}`], ['fight', 3]]);
    case 'minion': { const m = pick(MINIONS); return seq(`minion:${m}`, [['create', `${pick(['tame ', 'tame ', 'peaceful ', ''])}${m}`], ['wait', rng.range(2, 5)], pick([['play', rng.range(15, 40)], ['create', pick(FIGHT)], ['goDown'], ['port', rng.range(2, 8)]]), ['wait', 3]]); }
    case 'special': { const m = pick(UNIQUES); return seq(`special:${m}`, [['create', `${pick(MODS)}${m}`], ['wait', rng.range(2, 6)], ['ext', 'chat', 'mon'], ['fight', 3]]); }
    case 'speclev': return seq('speclev', [['port', pick(SPECIAL_LEVELS)], ['create', `${pick(MODS)}${anyMon()}`], ['create', `${rng.range(2, 6)} ${pick(DATA.MONS)}`], ['wait', rng.range(4, 10)]]);
    case 'corridor': return seq('corridor', [['play', rng.range(10, 40)], ['create', `${rng.range(4, 12)} ${pick(DATA.MONS)}`], ['wait', 4]]);
    default: { const m = pick(DATA.MONS); return seq('genocide', [['wish', pick(['blessed scroll of genocide', 'scroll of genocide', 'cursed scroll of genocide']), 's'], ['ans', [{ re: 'What monster do you want to genocide|What class of monsters', keys: line(m) }]], ['use', 'r', 's'], ['create', m], ['wait', 2]]); }
    }
}

// dropterr: do.c dropx(), dropz(), flooreffects(), boulder_hits_pool(),
// ship_object(), water_damage(), lava_damage(); shk.c on shop squares
// (4bf4e1db4, 163033033, 28768d20f, a8f8e4b02, f00a64204, 1597b10d0).
function dropScenario() {
    switch (weighted([['onTerr', 4], ['levHole', 3], ['shop', 3.5], ['boulder', 1.5], ['throwIn', 1.5], ['multi', 1.5], ['lockpick', 1]])) {
    case 'onTerr': { const t = pick(TERR); const ops = [['stepOff'], ['wish', t]]; if (/pool|moat|lava|water/u.test(t)) ops.push(['intrinsic', pick(['levitation', 'flying', 'water walking', 'levitation']), rng.range(30, 60)]); ops.push(['stepBack'], ['stepOff']); for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', pick(DROPS), 'x'], ['use', 'd', 'x']); ops.push(['wait', 2]); return seq(`dropOn:${t}`, ops); }
    case 'levHole': { const h = pick(HOLES); const ops = [['intrinsic', 'levitation', rng.range(30, 60)], ['stepOff'], ['wish', h]]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', pick(DROPS), 'x'], ['use', 'd', 'x']); if (chance(0.4)) ops.push(['keys', ['>']]); return seq(`dropHole:${h}`, ops); }
    // A shop found on Dlvl 2-6 or Minetown: drops, wishes, kicks and digs inside.
    case 'shop': { const ops = [['raw', { k: 'shopHunt', b9: true, levels: [pick(['minetn', 'minetn', rng.range(2, 6)]), rng.range(2, 7), rng.range(2, 7)] }], ['raw', { k: 'shopStay', b8: true, n: rng.range(3, 8), pick: true }]];
        for (let i = 0; i < rng.range(3, 6); i++) ops.push(pick([['dropAny'], ['wish', pick(DROPS), 'x'], ['use', 'd', 'x'], ['keys', [',']], ['wish', pick(['pool', 'lava', 'hole', 'trap door', 'fountain'])], kick(), ['keys', ['p'], [{ re: 'Pay|pay', keys: ['y'] }]], ['wish', pick(['glob of gray ooze', 'egg', 'lit oil lamp']), 'g'], ['use', 'd', 'g'], ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]]]));
        return seq('shopDrop', ops); }
    case 'boulder': return seq('boulderPool', [['stepOff'], ['wish', pick(['pool', 'moat', 'lava', 'water'])], ['stepBack'], ['wish', 'boulder', 'b'], ['use', 'd', 'b'], ['stepOff'], ['wish', 'boulder'], ['stepBack'], ['wait', 2]]);
    case 'throwIn': { const ops = [['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['stepBack']]; for (let i = 0; i < rng.range(2, 3); i++) ops.push(['wish', pick(DROPS), 'x'], ['use', 't', 'x', 'back']); return seq('throwIn', ops); }
    case 'multi': { const ops = [['stepOff'], ['wish', pick(TERR)], ['intrinsic', 'levitation', 40]]; for (let i = 0; i < rng.range(3, 5); i++) ops.push(['wish', pick(DROPS)]); ops.push(['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]]); return seq('dropMulti', ops); }
    default: return seq('lockpick', [['wish', pick(['locked large box', 'locked chest']), 'b'], ['use', 'd', 'b'], ['wish', pick(['lock pick', 'credit card', 'skeleton key']), 'k'], ['use', 'a', 'k', '.'], ['keys', ['y']], ['keys', ['s']], ['keys', [',']], ['stepOff'], ['wish', pick(['pool', 'hole', 'lava'])], ['dropAny']]);
    }
}

// mergex: invent.c merged(), mergable(), stackobj(), addinv_core0(),
// splitobj(); globs (mkobj.c obj_absorb(), shrink_glob()); worn masks on a
// merged stack (97cf3e089, c997a0760, 716bbcdb0).
const STACKS = ['7 daggers', '5 darts', '10 arrows', '6 orcish arrows', '4 elven daggers', '12 shuriken', '3 potions of water', '2 scrolls of light', '4 apples', '3 food rations',
    '5 rocks', '3 cream pies', '6 crossbow bolts', '2 boomerangs', '3 eggs', '20 gold pieces', '4 knives', '5 spears', '3 tallow candles', '2 wax candles', '4 flint stones', '6 silver arrows'];
function mergeScenario() {
    const st = pick(STACKS); const base = st.replace(/^\d+ /u, '');
    switch (weighted([['wield', 3], ['quiver', 2.5], ['globs', 3], ['named', 2], ['bless', 2], ['adjust', 2], ['container', 1.5], ['floor', 1.5]])) {
    case 'wield': return seq('mergeWield', [['wish', st, 'a'], ['use', 'w', 'a'], ['wish', `${rng.range(2, 6)} ${base}`, 'b'], ['use', 'd', 'b'], ['keys', [',']], ['keys', ['i']], ['keys', ['\x1b']], ['use', 't', 'a', pick(dirKeys)], ['wait', 1], ['keys', [',']]]);
    case 'quiver': return seq('mergeQuiver', [['wish', pick(['10 arrows', '12 darts', '8 crossbow bolts', '6 shuriken', '10 elven arrows']), 'a'], ['use', 'Q', 'a'], ['wish', pick(['bow', 'crossbow', 'elven bow']), 'w'], ['use', 'w', 'w'], ['create', pick(FIGHT)], ['keys', ['f'], [{ re: 'In what direction|direction', keys: [pick(dirKeys)] }]], ['keys', ['f'], [{ re: 'In what direction|direction', keys: [pick(dirKeys)] }]], ['fight', 2], ['play', 15], ['keys', [',']]]);
    case 'globs': { const g = pick(['gray ooze', 'brown pudding', 'black pudding', 'green slime']); const ops = []; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', `${pick(['', '', 'cursed ', 'blessed ', '2 '])}glob of ${g}`, `g${i}`]); ops.push(['use', 'd', 'g0'], ['use', 'd', 'g1'], ['keys', [',']], ['keys', ['i']], ['keys', ['\x1b']]); if (chance(0.5)) ops.push(['wait', rng.range(20, 60)], ['keys', ['e'], [{ re: 'There is .* here; eat it', keys: ['y'] }, { re: 'What do you want to eat', keys: ['\x1b'] }]]); return seq(`globs:${g}`, ops); }
    case 'named': return seq('mergeNamed', [['wish', `${st} named ${pick(['Foo', 'stash', 'x'])}`, 'a'], ['wish', `${rng.range(2, 4)} ${base}`, 'b'], ['keys', ['#', ...'name', '\n'], [{ re: 'What do you want to (?:name|call)|Call|name', keys: line(pick(['Foo', 'bar'])) }, { re: 'What do you want to name\\?', keys: ['*'] }], [{ re: 'What do you want to name|name', item: 'particular object|the type of an object' }]], ['use', 'd', 'a'], ['use', 'd', 'b'], ['keys', [',']], ['keys', ['i']]]);
    case 'bless': return seq('mergeBless', [['wish', `blessed ${st}`, 'a'], ['wish', `${st}`, 'b'], ['wish', `cursed ${st}`, 'c'], ['wish', 'blessed potion of water', 'w'], ['ext', 'dip', null, 'b'], ['keys', ['i']], ['keys', ['\x1b']], ['use', 'd', 'a'], ['use', 'd', 'c'], ['keys', [',']]]);
    case 'adjust': return seq('mergeAdjust', [['wish', st, 'a'], ['keys', ['#', ...'adjust', '\n'], [{ re: 'What do you want to adjust', keys: [String(rng.range(1, 3)), '*'] }, { re: 'Adjust letter to what|to what', keys: [pick([...'xyzXYZ'])] }], [{ re: '.', item: base.slice(0, 5) }]], ['keys', ['#', ...'adjust', '\n'], [{ re: 'What do you want to adjust', keys: ['*'] }, { re: 'Adjust letter to what|to what', keys: [pick([...'abcd'])] }], [{ re: '.', item: base.slice(0, 5) }]], ['keys', ['i']]]);
    case 'container': return seq('mergeBag', [['wish', pick(['sack', 'bag of holding', 'oilskin sack', 'ice box']), 'c'], ['wish', st, 'a'], ['raw', { k: 'putIn', b8: true, tag: 'c', tag2: 'a' }], ['wish', st], ['ext', 'loot'], ['keys', ['#', ...'tip', '\n'], [{ re: 'There is .* here; tip|tip it', keys: ['y'] }]], ['keys', [',']]]);
    default: return seq('mergeFloor', [['wish', st, 'a'], ['use', 'd', 'a'], ['wish', st, 'b'], ['use', 'd', 'b'], ['wish', pick(['potion of oil', 'egg', 'corpse']), 'c'], ['use', 'd', 'c'], ['keys', [',']], ['keys', [':']]]);
    }
}

// timersx: timeout.c run_timers() with several timers due together
// (b7e502789), egg hatching, corpse rot and revival, burning lamps and
// candles, glob shrinking, timers across level changes and saves.
function timerScenario() {
    switch (weighted([['many', 4], ['eggs', 2], ['revive', 2], ['lights', 2.5], ['migrate', 2], ['bag', 1.5]])) {
    case 'many': { const ops = []; for (let i = 0; i < rng.range(3, 6); i++) ops.push(['wish', pick(['3 eggs', 'troll corpse', 'lizard corpse', 'glob of gray ooze', 'oil lamp', '3 tallow candles', 'brass lantern', 'potion of oil', 'cockatrice egg', 'acid blob corpse', 'lichen corpse', 'newt corpse', 'figurine of a giant ant', 'hill orc corpse']), `t${i}`]); ops.push(['use', 'a', 't0'], ['dropAny'], ['dropAny'], ['use', 'd', 't1'], ['wait', rng.range(30, 120)], ['keys', [',']], ['wait', rng.range(20, 80)]); return seq('manyTimers', ops); }
    case 'eggs': return seq('eggs', [['wish', pick(['3 cockatrice eggs', '4 eggs', '2 chickatrice eggs', '3 red dragon eggs', '2 black naga eggs']), 'e'], ['use', 'd', 'e'], ['wait', rng.range(50, 200)], ['wait', rng.range(50, 150)]]);
    case 'revive': return seq('revive', [['create', pick(['troll', 'ice troll', 'rock troll', 'water troll', 'Olog-hai'])], ['wish', 'wand of death', 'w'], ['use', 'z', 'w', 'mon'], ['wait', rng.range(10, 60)], ['keys', [',']], ['wait', rng.range(10, 60)]]);
    case 'lights': { const ops = []; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', pick(['oil lamp', 'brass lantern', '7 wax candles', '2 tallow candles', 'candelabrum', 'potion of oil', 'magic lamp']), `l${i}`], ['use', 'a', `l${i}`]); ops.push(['wait', rng.range(20, 80)], ['dropAny'], ['wait', rng.range(10, 60)], ['keys', [',']]); return seq('lights', ops); }
    case 'migrate': { const ops = [['wish', pick(['3 eggs', 'troll corpse', 'oil lamp', 'glob of brown pudding']), 'a'], ['wish', pick(['lit oil lamp', 'troll corpse', 'cockatrice egg']), 'b'], ['use', 'd', 'a']]; ops.push(pick([['goDown'], ['port', rng.range(2, 9)]]), ['wait', rng.range(30, 90)], ['keys', ['<']], ['port', 1], ['wait', rng.range(20, 60)]); return seq('timerLevels', ops); }
    default: return seq('timerBag', [['wish', pick(['sack', 'ice box', 'bag of holding', 'large box']), 'c'], ['wish', pick(['troll corpse', '3 eggs', 'lit oil lamp', 'glob of gray ooze']), 'x'], ['raw', { k: 'putIn', b8: true, tag: 'c', tag2: 'x' }], ['wait', rng.range(40, 120)], ['raw', { k: 'takeOut', b8: true, tag: 'c' }], ['wait', rng.range(20, 60)]]);
    }
}

// levelx: do.c goto_level(), deferred_goto(), dog.c keepdogs()/losedogs(),
// trap.c fall_through(), level_tele(), magic portals (af7247e14,
// 69f8786b2), dungeon.c ledger arithmetic, u_entered_level notices.
function levelScenario() {
    switch (weighted([['port', 3], ['portal', 0.5], ['fall', 2], ['pets', 2.5], ['tele', 2], ['up', 1.5], ['branch', 1.5]])) {
    case 'port': return seq('levelport', [['port', weighted([[rng.range(2, 30), 3], [pick(SPECIAL_LEVELS), 2], [pick([0, -1, 60, 99, -5]), 1]])], ['wait', 2], ['play', rng.range(5, 20)]]);
    case 'portal': return seq('portal', [['stepOff'], ['wish', 'magic portal'], ['stepBack'], ['stepOff'], ['wait', 2], ['play', rng.range(5, 20)]]);
    case 'fall': { const t = pick(['trap door', 'hole', 'level teleporter']); return seq(`fall:${t}`, [['create', pick(['tame kitten', 'tame little dog', 'tame pony'])], ['stepOff'], ['wish', t], ['stepBack'], ['stepOff'], ['keys', ['\x1b']], ['wait', 2], ['play', rng.range(5, 20)]]); }
    case 'pets': { const ops = []; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['create', `tame ${pick([...FIGHT, 'kitten', 'pony', 'Angel', 'little dog', 'leprechaun', 'nymph', 'shopkeeper', 'watchman', 'long worm', 'purple worm'])}`]); ops.push(['wait', 1], pick([['goDown'], ['port', rng.range(2, 9)], ['keys', ['<']]]), ['wait', 3], ['port', 1], ['wait', 3]); return seq('petsFollow', ops); }
    case 'tele': return seq('teleScroll', [['wish', pick(['cursed scroll of teleportation', 'scroll of teleportation', 'cursed potion of gain level', 'wand of digging'])], ['intrinsic', pick(['confused', 'teleport control', 'confused']), rng.range(10, 30)], ['keys', ['r'], [{ re: 'What do you want to read', keys: ['*'] }, { re: 'To what level|level', keys: line(String(rng.range(1, 12))) }], [{ re: '.', item: 'scroll|potion' }]], ['wait', 2]]);
    case 'up': return seq('upFrom1', [['port', 1], ['raw', { k: 'toStairs', b8: true, sym: '<' }], ['keys', ['<'], [{ re: 'Are you sure you want to leave|Beware, there will be no return', keys: ['n'] }]], ['wait', 2]]);
    default: return seq('branch', [['port', pick(['minetn', 'oracle', 'soko1', 'soko4', 'bigrm', 'rogue', 'medusa', 'valley', 'knox', 'fakewiz1'])], ['wait', 1], ['raw', { k: 'toStairs', b8: true, sym: pick(['<', '>']) }], ['keys', [pick(['<', '>'])]], ['wait', 2]]);
    }
}

// detectx: detect.c object_detect(), monster_detect(), gold_detect(),
// food_detect(), trap_detect(), use_crystal_ball(), do_mapping(),
// findit(), display_trapped notices (d1ec8849d, 1e572dec7).
function detectScenario() {
    const state = weighted([['', 5], ['blinded', 1.5], ['hallucinating', 1], ['confused', 1.5]]);
    const pre = state ? [['intrinsic', state, rng.range(20, 50)]] : [];
    switch (weighted([['ball', 4], ['potion', 2.5], ['scroll', 2.5], ['spell', 1.5], ['wand', 1.5], ['wiz', 1]])) {
    case 'ball': { const b = pick(['crystal ball', 'blessed crystal ball', 'cursed crystal ball', 'crystal ball (0:5)', 'blessed crystal ball (0:3)']); const what = pick(['^', '$', '<', '>', '_', '{', '#', '"', '@', '[', ')', '?', '!', '%', '*', 'm', '\x1b', 'x', 'a', ' ']); return seq(`ball:${what}`, [...pre, ['port', chance(0.5) ? rng.range(2, 12) : pick(SPECIAL_LEVELS)], ['wish', b, 'b'], ['ans', [{ re: 'What do you look for', keys: [what] }]], ['use', 'a', 'b'], ['wait', 1]]); }
    case 'potion': return seq('detPotion', [...pre, ['wish', `${pick(['', 'blessed ', 'cursed '])}potion of ${pick(['object detection', 'monster detection', 'object detection'])}`, 'p'], ['use', 'q', 'p'], ['keys', ['\x1b']], ['wait', 1]]);
    case 'scroll': return seq('detScroll', [...pre, ['wish', `${pick(['', 'blessed ', 'cursed '])}scroll of ${pick(['gold detection', 'food detection', 'magic mapping', 'gold detection'])}`, 's'], ['use', 'r', 's'], ['keys', ['\x1b']], ['wait', 1]]);
    case 'spell': { const sp = pick(['detect monsters', 'detect food', 'detect treasure', 'detect unseen', 'clairvoyance', 'magic mapping']); return seq(`detSpell:${sp}`, [...pre, ['wish', `blessed spellbook of ${sp}`, 'b'], ['use', 'r', 'b'], ['wait', 1], ['keys', ['Z'], [], [{ re: 'Choose which spell', item: sp }]], ['keys', ['\x1b']]]); }
    case 'wand': return seq('detWand', [...pre, ['port', rng.range(2, 10)], ['wish', 'wand of secret door detection', 'w'], ['use', 'z', 'w'], ['wish', pick(['wand of light', 'wand of enlightenment', 'wand of probing']), 'v'], ['use', 'z', 'v', '.'], ['keys', ['\x1b']]]);
    default: return seq('wizDetect', [...pre, ['port', rng.range(2, 10)], ['keys', ['\x05']], ['keys', ['\x06']], ['keys', ['\x1b']]]);
    }
}

// kickx: dokick.c dokick(), kick_object(), kick_door paths, kick_monster(),
// kick_dumb(), ship_object(), container kicks; with odd hero states
// (4c35739eb hidden monster kicks).
function kickScenario() {
    const state = weighted([['', 5], ['levitation', 1.5], ['fumbling', 1], ['wounded legs', 1], ['blinded', 1], ['confused', 0.8], ['flying', 0.5]]);
    const pre = state ? [['intrinsic', state, rng.range(20, 40)]] : [];
    switch (weighted([['object', 4], ['terrain', 3], ['door', 2.5], ['monster', 3], ['box', 1.5], ['hidden', 1.5], ['steed', 1]])) {
    case 'object': { const o = pick(DROPS); return seq(`kickObj:${o}`, [['stepOff'], ['wish', o, 'o'], ['use', 'd', 'o'], ['stepBack'], ...pre, ['kickBack'], ['wait', 1], pick([['kickBack'], ['wait', 1]])]); }
    case 'terrain': { const t = pick([...TERR, 'hole', 'trap door', 'web', 'bear trap', 'squeaky board', 'grave']); return seq(`kickTerr:${t}`, [['stepOff'], ['wish', t], ['stepBack'], ...pre, ['kickBack'], ['kickBack'], ['wait', 1]]); }
    case 'door': return seq('kickDoor', [...pre, ['raw', { k: 'kickDoor', b8: true, tries: 30 }], ['wait', 1]]);
    case 'monster': { const m = pick([...FIGHT, 'tame kitten', 'tame little dog', 'peaceful gnome', 'peaceful watchman', 'floating eye', 'cockatrice', 'acid blob', 'leprechaun', 'nymph', 'shopkeeper', 'peaceful priest', 'gelatinous cube', 'rust monster', 'black pudding', 'tame pony']); return seq(`kickMon:${m}`, [['create', m], ...pre, ['raw', { k: 'key', key: '\x04', dir: 'mon' }], ['raw', { k: 'key', key: '\x04', dir: 'mon' }], ['fight', 2]]); }
    case 'box': return seq('kickBox', [['stepOff'], ['wish', pick(['large box', 'chest', 'locked chest', 'ice box', 'locked large box']), 'b'], ['use', 'd', 'b'], ['wish', pick(DROPS), 'x'], ['use', 'd', 'x'], ['stepBack'], ...pre, ['kickBack'], ['kickBack'], ['kickBack']]);
    case 'hidden': return seq('kickHidden', [['create', pick(['piercer', 'trapper', 'lurker above', 'giant mimic', 'small mimic', 'garter snake', 'snake', 'hidden ' + pick(FIGHT)])], ['wait', 3], ...pre, ...dirKeys.slice(0, rng.range(2, 5)).map((d) => kick(d)), ['fight', 2]]);
    default: return seq('kickRide', [['create', 'tame saddled pony'], ['ride'], ['stepOff'], ['wish', pick(DROPS)], ['dropAny'], ['stepBack'], ['kickBack'], ['kickBack']]);
    }
}

// luadesx: wizcmds.c wiz_load_splua() and wiz_load_lua() on top of the
// current level (sp_lev.c lspo_* functions, nhlua.c nhl_loadlua(),
// 5bddf5c06, ac183ea8c); then play on what they built.
const DES = ['castle', 'minefill', 'minetn-1', 'minetn-2', 'minetn-3', 'minetn-4', 'minetn-5', 'minetn-6', 'minetn-7', 'minend-1', 'minend-2', 'minend-3', 'oracle', 'bigrm-1', 'bigrm-2', 'bigrm-3',
    'bigrm-4', 'bigrm-5', 'bigrm-6', 'bigrm-7', 'bigrm-8', 'bigrm-9', 'bigrm-10', 'bigrm-11', 'bigrm-12', 'bigrm-13', 'medusa-1', 'medusa-2', 'medusa-3', 'medusa-4', 'soko1-1', 'soko1-2', 'soko2-1',
    'soko2-2', 'soko3-1', 'soko3-2', 'soko4-1', 'soko4-2', 'valley', 'juiblex', 'orcus', 'asmodeus', 'baalz', 'sanctum', 'wizard1', 'wizard2', 'wizard3', 'fakewiz1', 'fakewiz2', 'tower1', 'tower2',
    'tower3', 'knox', 'earth', 'air', 'fire', 'water', 'astral', 'hellfill', 'tut-1', 'tut-2', 'themerms', 'Arc-strt', 'Bar-loca', 'Cav-goal', 'Hea-fila', 'Kni-filb', 'Mon-strt', 'Pri-goal',
    'Ran-loca', 'Rog-strt', 'Sam-fila', 'Tou-goal', 'Val-filb', 'Wiz-strt', 'Arc-goal', 'Val-goal', 'Wiz-loca', 'Sam-strt', 'Kni-goal'];
const LUA = ['nhlib', 'nhcore', 'quest', 'dungeon', 'themerms', 'nosuchfile', 'castle.lua', 'nhlib.lua', 'oracle', 'x', 'castle', 'bigrm-3', 'minefill', 'medusa-1', 'soko1-1', 'tut-1', 'Val-strt', 'hellfill', 'knox', 'astral'];
function luaScenario() {
    // Round 3: #wizloadlua of a level file is a known defect (round 2);
    // weight moved to #wizloaddes over varied states, #wizfliplevel and
    // #wizmakemap.
    const after = () => pick([['keys', ['\x06']], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['wait', 3], ['play', rng.range(10, 30)], ['keys', ['_', '<', '.']], ['keys', ['_', '>', '.']], ['goDown'], kick(), ['fight', 2], ['keys', ['\x0f']]]);
    const des = () => ['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which des lua file', keys: line(pick(DES)) }]];
    const pre = weighted([[[], 4], [[['port', pick(SPECIAL_LEVELS)]], 2], [[['port', rng.range(2, 40)]], 1.5], [[['intrinsic', pick(['levitation', 'blinded', 'hallucinating', 'flying']), 40]], 1], [[['create', 'tame saddled pony'], ['ride']], 0.6], [[['create', `tame ${pick(['kitten', 'little dog', 'Angel'])}`]], 1]]);
    switch (weighted([['des', 5], ['twice', 2], ['flip', 2], ['makemap', 1.5], ['lua', 0.6], ['bad', 0.4]])) {
    case 'des': return seq('loaddes', [...pre, des(), ['keys', ['\x12']], after(), after()]);
    case 'twice': return seq('loaddes2', [...pre, des(), after(), des(), after(), after()]);
    case 'flip': return seq('flip', [...pre, ...(chance(0.5) ? [des()] : []), ['keys', ['#', ...'wizfliplevel', '\n'], [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3', 'x'])] }]], after(), after()]);
    case 'makemap': return seq('makemap', [...pre, ...(chance(0.5) ? [des()] : []), ['keys', ['#', ...'wizmakemap', '\n']], after(), after()]);
    case 'lua': { const l = pick(['nhlib', 'nhcore', 'quest', 'dungeon', 'nosuchfile', 'x', 'nhlib.lua']); return seq(`loadlua:${l}`, [['keys', ['#', ...'wizloadlua', '\n'], [{ re: 'Load which lua file', keys: line(l) }]], ['wait', 2]]); }
    default: return seq('loadbad', [['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which', keys: line(pick(['nosuch', 'a.b.c', ' ', 'CASTLE', 'castle.des', 'bigrm-99', 'Castle'])) }]], ['wait', 1]]);
    }
}

// terrainv: cmd.c doterrain(), display.c reveal_terrain(); every #terrain
// view and #overview in odd states.
function terrainScenario() {
    const state = weighted([['', 4], ['blinded', 1.5], ['hallucinating', 1], ['levitation', 0.8]]);
    const ops = state ? [['intrinsic', state, rng.range(20, 40)]] : [];
    if (chance(0.5)) ops.push(['port', chance(0.5) ? rng.range(2, 15) : pick(SPECIAL_LEVELS)]);
    if (chance(0.5)) ops.push(['keys', ['\x06']]);
    if (chance(0.4)) { ops.push(['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['stepBack']); }
    if (chance(0.3)) ops.push(['wish', pick(['scroll of magic mapping', 'cursed scroll of magic mapping']), 's'], ['use', 'r', 's']);
    const row = pick(['known map without monsters, objects, and traps', 'known map without monsters and objects', 'known map without monsters', 'legend', 'traps', 'known map', 'without objects', 'without monsters']);
    ops.push(['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: row.split(',')[0] }]], ['keys', ['\x1b']]);
    if (chance(0.4)) ops.push(['keys', ['\x0f']], ['keys', ['\x1b']]);
    return seq(`terrain:${row.slice(0, 20)}`, ops);
}

// visionx: vision notices (pline.c accessiblemsg, display.c mention_map,
// spot_monsters, dolookaround() for the welcome, 6a4f0ad52, f4f950111,
// 2205f0434, 7de7e88c5) during door opening, travel, blindness.
function visionScenario() {
    switch (weighted([['travel', 3], ['blind', 3], ['doors', 3], ['appear', 2], ['dig', 1.5], ['light', 1.5]])) {
    case 'travel': return seq('travel', [['keys', ['\x06']], ...Array.from({ length: rng.range(2, 4) }, () => ['keys', ['_', pick(['<', '>', '_', '<']), pick(['.', ',', ';', ':'])], [{ re: 'Where do you want to travel', keys: [pick(['<', '>', '_'])] }]]), ['wait', 1]]);
    case 'blind': return seq('blindNotes', [['create', pick(FIGHT)], ['create', pick(FIGHT)], ['intrinsic', pick(['blinded', 'blinded', 'telepat', 'warning']), rng.range(5, 30)], ['wait', rng.range(3, 10)], ['wish', pick(['blindfold', 'towel']), 'f'], ['use', 'P', 'f'], ['wait', 3], ['use', 'R', 'f'], ['wait', 3]]);
    case 'doors': return seq('doorsOpen', [['raw', { k: 'kickDoor', b8: true, tries: 20 }], ['create', pick(['hill orc', 'gnome lord', 'dwarf', 'soldier', 'watchman', 'hobbit', 'Woodland-elf', 'kobold'])], ['create', pick(['hill orc', 'gnome', 'dwarf'])], ['wait', rng.range(5, 15)], ['play', rng.range(10, 30)]]);
    case 'appear': return seq('appear', [['create', `invisible ${pick(FIGHT)}`], ['create', `${rng.range(2, 5)} ${pick(DATA.MONS)}`], ['wish', pick(['potion of see invisible', 'ring of see invisible', 'blindfold', 'wand of make invisible']), 'p'], ['use', pick(['q', 'P', 'a']), 'p'], ['wait', rng.range(3, 8)]]);
    case 'dig': return seq('digThrough', [['wish', 'wand of digging', 'w'], ['use', 'z', 'w', pick(dirKeys)], ['wait', 1], ['play', rng.range(10, 30)]]);
    default: return seq('lightDark', [['wish', pick(['scroll of light', 'cursed scroll of light', 'wand of light', 'blessed scroll of light']), 'l'], ['use', pick(['r', 'z']), 'l'], ['wait', 2], ['play', rng.range(10, 30)]]);
    }
}


// msgtypex: MSGTYPE rules (options.c msgtype_add(), pline.c msgtype_type(),
// hide_unhide_msgtypes(); cmd.c get_count() 1881ab696) on frequent
// messages, with msg_window modes and message history.
const MT_PATS = ['.*', 'You .*', 'Count: .*', 'Count:.*', 'You see here .*', 'There is .* here.*', 'Things that are here:', 'You hear .*', 'The .* (hits|misses)!?', 'You (hit|miss) .*',
    'You kill .*', 'Welcome to NetHack.*', 'Hello .*', 'For what do you wish.*', 'Unknown command.*', 'Never mind\\.', 'You feel .*', 'It .*', '.*corpse.*', '\\((west|east|north|south)\\): .*',
    '.* - .*\\.', 'Really .*', 'Be careful!.*', '.*--More--', 'You are .*', 'A .* appears.*', 'Done\\.', 'Nothing happens\\.', '.*gold.*', '[A-Z].*\\.$'];
function msgtypeLines(n) { const out = []; for (let i = 0; i < n; i++) out.push(`MSGTYPE=${pick(['stop', 'stop', 'hide', 'hide', 'norep', 'show'])} "${pick(MT_PATS)}"`); return out.filter((l) => !knownDefectLine(l)); }
function msgtypeProbe() {
    switch (weighted([['count', 3], ['hist', 2], ['mix', 4], ['menus', 1.5]])) {
    case 'count': return seq('counts', [['keys', [...String(rng.range(2, 40)), pick(['s', 's', 'h', 'j', '.', 'S', 'i'])], [{ re: 'Really save|Save|direction', keys: ['\x1b'] }]], ['keys', [...String(rng.range(10, 99)), '\x1b']], ['keys', ['n', ...String(rng.range(2, 9)), 's']], ['wait', 2]]);
    case 'hist': return seq('history', [['create', pick(FIGHT)], ['fight', 2], ['keys', ['\x10']], ['keys', ['\x10']], ['keys', ['\x10', '\x10', '\x10']], ['keys', ['\x1b']]]);
    case 'menus': return seq('mtMenus', [['wish', pick(STACKS)], ['wish', pick(DROPS)], ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]], ['keys', [',']], ['keys', [':']], ['keys', ['i']], ['keys', ['\x1b']]]);
    default: return SCENARIO[pick(['mergex', 'kickx', 'detectx', 'makemonx', 'visionx', 'dropterr'])]();
    }
}

// utf8x: UTF-8 bytes in the rc file's name, fruit and pet names, menu
// colors and message types (C counts and truncates bytes: PL_NSIZ,
// PL_FSIZ, PL_PSIZ; 2c150f673 yn_function() byte truncation, 67ddbc7be
// bytewise regexes); then the messages, menus and status lines that show them.
const U8_NAMES = ['Zoë', 'Søren', 'Ægir', 'Łukasz', 'Ñandú', 'Ода', 'Ψυχή', '東京', 'Renée', 'Ðrúð', 'ÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉ', 'Ωmega', 'Björk Guðmundsdóttir', 'ççççççççççççççççç'];
const U8_FRUITS = ['crème brûlée', 'jalapeño', 'açaí', 'piña colada', 'pâté', 'mûre', 'ŝŝŝŝŝŝŝŝŝŝŝŝŝŝŝŝŝŝ', 'äpfel', 'фрукт', '柿', 'naïve kumquat', 'éclair éclair éclair'];
const U8_PETS = ['Médor', 'Fífí', 'Kätzchen', 'Пёс', 'Ψ', 'Ræv', 'ÑÑÑÑÑÑÑÑÑÑÑÑÑÑÑÑÑ', 'Ålfur'];
function utf8Probe() {
    switch (weighted([['fruit', 3], ['pet', 2.5], ['status', 1.5], ['mix', 3], ['longname', 2]])) {
    case 'fruit': return seq('u8fruit', [['wish', pick(['3 slime molds', 'slime mold', 'blessed slime mold', '2 cursed slime molds']), 'f'], ['keys', ['i']], ['keys', ['\x1b']], ['use', 'd', 'f'], ['keys', [':']], ['keys', [',']], ['keys', ['e'], [{ re: 'There is .* here; eat it', keys: ['n'] }, { re: 'What do you want to eat', keys: ['*'] }], [{ re: '.', item: '.' }]], ['wait', 2]]);
    case 'pet': return seq('u8pet', [['create', `tame ${pick(['kitten', 'little dog', 'pony', 'housecat', 'dog', 'horse'])}`], ['wait', rng.range(3, 8)], ['ext', 'chat', 'mon'], ['keys', [';'], [], [], ['m', '.']], ['create', pick(FIGHT)], ['fight', 3]]);
    case 'status': return seq('u8status', [['keys', ['\x18']], ['keys', ['\x1b']], ['keys', ['#', ...'attributes', '\n']], ['keys', ['\x1b']], ['opt', 'statuslines', pick(['2', '3']), true], ['wait', 2]]);
    case 'longname': return seq('u8long', [['wish', pick(['dagger', 'apple', 'scroll of light', 'large box', 'lizard corpse']), 'a'], ['keys', ['#', ...'name', '\n'], [{ re: 'What do you want to (?:name|call)|Call|name', keys: line(pick(['a very long name that goes on and on and on past the edge of the screen for sure yes', 'x'.repeat(rng.range(40, 120)), 'Excalibur', 'the thing'])) }, { re: 'What do you want to name\\?', keys: ['*'] }], [{ re: 'What do you want to name|name', item: 'particular object' }]], ['use', 'd', 'a'], ['keys', [',']], ['keys', ['e'], [{ re: 'eat it', keys: ['n'] }, { re: 'What do you want to eat', keys: ['\x1b'] }]], ['keys', ['#', ...'loot', '\n'], [{ re: 'loot it|There is', keys: ['n'] }]]]);
    default: return SCENARIO[pick(['mergex', 'kickx', 'detectx', 'makemonx', 'levelx', 'dropterr'])]();
    }
}

// symx: symbol sets no batch drove (Enhanced2, MACgraphics, Blank,
// AmigaFont, RogueWindows), custom U+ symbols (symbols.c,
// 4086fa74f UTF-8 map cells), set in the rc file and changed in play,
// over map-changing probes (detection, zaps, explosions, levels).
const SYMSETS = ['Enhanced1', 'Enhanced2', 'MACgraphics', 'Blank', 'AmigaFont', 'AmigaFont', 'RogueWindows', 'IBMGraphics_1', 'IBMGraphics_2', 'curses', 'DECgraphics', 'plain', 'IBMgraphics', 'MACgraphics', 'Blank'];
const U_SYMS = ['S_boulder:U+25CF', 'S_tree:U+2663', 'S_room:U+00B7', 'S_pool:U+2248', 'S_lava:U+2248', 'S_vwall:U+2502', 'S_hwall:U+2500', 'S_tlcorn:U+250C', 'S_corr:U+2591', 'S_litcorr:U+2592',
    'S_fountain:U+2320', 'S_altar:U+2020', 'S_upstair:U+2191', 'S_dnstair:U+2193', 'S_ice:U+00B7', 'S_grave:U+2020', 'S_throne:U+2654', 'S_sink:U+222A', 'S_cloud:U+2601', 'S_darkroom:U+00B7',
    'S_web:U+2042', 'S_vodoor:U+25A0', 'S_hodoor:U+25A0', 'S_bars:U+2261', 'S_golem:U+0027', 'S_ghost:U+263A', 'S_rock:U+2588', 'S_stone:U+2591', 'S_explode1:U+2554', 'S_vbeam:U+2551'];
function symProbe() {
    switch (weighted([['setInPlay', 2.5], ['map', 3], ['zap', 2], ['halluc', 1.5], ['mix', 2], ['custom', 1.5], ['rogue', 1], ['warn', 1]])) {
    case 'custom': return seq('wizcustom', [['keys', ['#', ...'wizcustom', '\n']], ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'rogue': return seq('rogueLevel', [['port', 'rogue'], ['keys', ['\x06']], ['create', pick(FIGHT)], ['wish', pick(DROPS)], ['dropAny'], ['wait', 4], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: 'legend' }]], ['keys', ['\x1b']]]);
    case 'warn': return seq('warning', [['intrinsic', 'warning', 0], ['create', `${rng.range(2, 5)} ${pick(DATA.MONS)}`], ['intrinsic', 'blinded', 10], ['wait', 4]]);
    case 'setInPlay': return seq('symsetLive', [['opt', 'symset', pick(SYMSETS), chance(0.6)], ['keys', ['\x12']], ['keys', ['\x06']], ['wait', 2], pick([['opt', 'symset', pick(SYMSETS), true], ['opt', 'roguesymset', pick(['RogueEpyx', 'RogueIBM', 'RogueWindows']), true], ['wait', 1]])]);
    case 'map': return seq('symMap', [['port', chance(0.5) ? rng.range(2, 20) : pick(SPECIAL_LEVELS)], ['keys', ['\x06']], ['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['stepBack'], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']]]);
    case 'zap': return seq('symZap', [['create', pick(FIGHT)], ['wish', pick(['wand of fire', 'wand of cold', 'wand of lightning', 'wand of striking', 'wand of sleep', 'wand of digging', 'scroll of fire', 'potion of oil']), 'w'], ['use', pick(['z', 'z', 'r']), 'w', pick(dirKeys)], ['keys', ['\x1b']], ['wait', 2]]);
    case 'halluc': return seq('symHalluc', [['intrinsic', 'hallucinating', rng.range(10, 30)], ['create', pick(FIGHT)], ['wish', pick(DROPS)], ['dropAny'], ['wait', rng.range(3, 8)], ['keys', [';'], [], [], ['m', '.']]]);
    default: return SCENARIO[pick(['detectx', 'kickx', 'levelx', 'dropterr', 'visionx', 'makemonx'])]();
    }
}

// endx: end of game (end.c done(), really_done(), disclose(), the
// tombstone, topten.c with toptenwin b33085afa, 93791bf31) after deaths
// of several kinds, then a new game (continueOnDeath).
function endProbe() {
    const how = weighted([['wod', 2], ['drown', 1.5], ['lava', 1.5], ['cockatrice', 1], ['monster', 1.5], ['quit', 1.5], ['genoself', 1], ['starve', 0.5], ['poison', 1], ['explode', 1]]);
    const pre = [['raw', { k: 'dieFlag', b8: true }]];
    if (chance(0.4)) pre.push(['wish', pick(['3 blessed scrolls of identify', 'blessed bag of holding', '2 potions of healing', 'magic marker', 'Excalibur', 'crystal ball', '500 gold pieces'])]);
    if (chance(0.3)) pre.push(['create', 'tame kitten']);
    switch (how) {
    case 'wod': return seq('die:wod', [...pre, ['wish', 'wand of death', 'w'], ['use', 'z', 'w', '.']]);
    case 'drown': return seq('die:drown', [...pre, ['stepOff'], ['wish', pick(['pool', 'moat'])], ['wish', 'heavy iron ball'], ['wish', 'heavy iron ball'], ['stepBack'], ['stepOff'], ['wait', 3]]);
    case 'lava': return seq('die:lava', [...pre, ['stepOff'], ['wish', 'lava'], ['stepBack'], ['stepOff'], ['wait', 3]]);
    case 'cockatrice': return seq('die:stone', [...pre, ['wish', 'cockatrice corpse', 'c'], ['raw', { k: 'unglove', b8: true }], ['use', 'w', 'c'], ['keys', ['e'], [{ re: 'eat it|What do you want to eat', keys: ['n', '*'] }]], ['wait', 3]]);
    case 'monster': return seq('die:mon', [...pre, ['create', `${rng.range(3, 8)} ${pick(['soldier ant', 'master mind flayer', 'cockatrice', 'troll', 'purple worm', 'minotaur', 'Archon', 'arch-lich'])}`], ['raw', { k: 'takeHits', b8: true, n: 60 }]]);
    case 'quit': return seq('quit', [...pre, ['keys', ['#', ...'quit', '\n'], [{ re: 'Really quit', keys: ['y'] }]]]);
    case 'genoself': return seq('die:geno', [...pre, ['wish', 'blessed scroll of genocide', 's'], ['ans', [{ re: 'What class of monsters|What monster do you want to genocide', keys: ['@', '\n'] }]], ['use', 'r', 's']]);
    case 'starve': return seq('die:starve', [...pre, ['intrinsic', 'hunger', 0], ['wait', 400], ['wait', 400]]);
    case 'poison': return seq('die:poison', [...pre, ['wish', pick(['cursed potion of sickness', 'Medusa corpse', 'green slime corpse', 'cursed scroll of fire'])], ['keys', ['q'], [{ re: 'What do you want to drink', keys: ['*'] }], [{ re: '.', item: 'potion' }]], ['keys', ['e'], [{ re: 'What do you want to eat', keys: ['*'] }], [{ re: '.', item: 'corpse' }]], ['wait', 20]]);
    default: return seq('die:explode', [...pre, ['wish', pick(['wand of fire', 'wand of cold', 'wand of lightning', 'wand of striking'])], ['ext', 'force'], ['keys', ['a'], [{ re: 'What do you want to use or apply', keys: ['*'] }, { re: 'break your|Are you really sure', keys: ['y'] }], [{ re: '.', item: 'wand' }]], ['wish', 'wand of death', 'w'], ['use', 'z', 'w', '.']]);
    }
}

// musicx: music.c do_play_instrument(), improvised and typed tunes
// (55f1d4f0a), awaken_monsters(), charm_snakes(), the drawbridge
// passtune at the castle.
const INSTRUMENTS = ['wooden flute', 'magic flute', 'tooled horn', 'frost horn', 'fire horn', 'bugle', 'wooden harp', 'magic harp', 'leather drum', 'drum of earthquake', 'cursed magic flute'];
function musicProbe() {
    const inst = pick(INSTRUMENTS);
    const tune = pick(['CDEFG', 'ABCDE', 'GGGGG', 'A', 'AB', 'ABCDEFG', 'cdefg', 'XYZ', 'C D E', 'ABCDEABCDE', '', 'EDCBA', 'BBBBBBBBBBBBBBBB']);
    const ops = [];
    if (chance(0.25)) ops.push(['port', 'castle']);
    if (chance(0.5)) ops.push(['create', pick(['snake', 'cobra', 'water moccasin', 'tame kitten', 'jackal', 'soldier ant', 'hill orc', 'gnome lord'])]);
    ops.push(['wish', inst, 'i'], ['ans', [{ re: 'Improvise\\?', keys: [chance(0.5) ? 'n' : 'y'] }, { re: 'What tune are you playing', keys: line(tune) }, { re: 'In what direction', keys: [pick(dirKeys)] }]], ['use', 'a', 'i'], ['wait', rng.range(1, 4)]);
    if (chance(0.4)) ops.push(['use', 'a', 'i']);
    return seq(`music:${inst}`, ops);
}

// regexx: posixregex.c regcomp()/regexec() on generated extended regular
// expressions (67ddbc7be bytewise matching; backreferences, bracket
// expressions, intervals), in MSGTYPE, MENUCOLOR and AUTOPICKUP_EXCEPTION
// rules; then messages, menus and autopickup that test every rule.
const RX_WORDS = ['You', 'see', 'here', 'hit', 'the', 'It', 'kill', 'feel', 'gold', 'dagger', 'potion', 'scroll', 'wand', 'There', 'is', 'a', 'an', 'of', 'blessed', 'cursed', 'uncursed', 'apple', 'corpse', 'ring', 'Welcome', 'door', 's', 'e', 'o', 't'];
function rxAtom(d) {
    const w = () => pick(RX_WORDS);
    if (d > 2) return pick([w(), '.', 'a', ' ', '[a-z]']);
    return weighted([
        [w(), 5], ['.', 2], [`[${pick(['a-z', 'A-Z', 'aeiou', '^ ', '^a-z', '[:alpha:]', '[:upper:]', '[:lower:]', '[:digit:]', '[:space:]', '[:punct:]', '[:alnum:]', ']a', 'a-', '-a', '.', '*', '^', '[:alpha:]0-9', '^[:space:]', 'a-cx-z', '\\\\', '[.a.]', '[=e=]'])}]`, 3],
        [`(${rxExpr(d + 1)})`, 3], [`(${rxExpr(d + 1)}|${rxExpr(d + 1)})`, 2], ['\\.', 0.5], ['\\(', 0.3], ['\\1', 0.6], ['\\2', 0.3], ['^', 0.4], ['$', 0.4], [' ', 1], ['()', 0.2], ['\\w', 0.2], ['\\s', 0.2], ['\\<', 0.2], ['\\b', 0.2],
    ]);
}
function rxPiece(d) { const a = rxAtom(d); return a + weighted([['', 6], ['*', 1.5], ['+', 1.5], ['?', 1], [`{${rng.range(0, 3)}}`, 0.5], [`{${rng.range(0, 2)},${rng.range(2, 5)}}`, 0.6], [`{${rng.range(1, 3)},}`, 0.4], ['*?', 0.1], ['**', 0.1]]); }
function rxExpr(d = 0) { const n = rng.range(1, d ? 2 : 4); let out = ''; for (let i = 0; i < n; i++) out += rxPiece(d); return out; }
function rxPattern() { let p = rxExpr(0); if (chance(0.2)) p = `^${p}`; if (chance(0.15)) p += '$'; if (chance(0.15)) p = `.*${p}.*`; return p.replace(/"/gu, ''); }
function regexxLines() {
    const out = [];
    for (let i = 0; i < rng.range(4, 10); i++) {
        const pat = rxPattern();
        switch (weighted([['msgtype', 4], ['menucolor', 3], ['ape', 3]])) {
        case 'msgtype': out.push(`MSGTYPE=${pick(['hide', 'stop', 'norep', 'show'])} "${/[A-Za-z]{3}/u.test(pat) ? pat : `${pick(['You ', 'The ', 'It '])}${pat}`}"`); break;
        case 'menucolor': out.push(`MENUCOLOR="${pat}"=${pick(RX_COLORS)}`); break;
        default: out.push(`AUTOPICKUP_EXCEPTION="${pick(['<', '>', '<', '>', ''])}${pat}"`); break;
        }
    }
    // Known defects (round 2): a backreference to a repeated group
    // (posixregex.js refusal). Leave such lines out.
    return out.filter((l) => !knownDefectLine(l));
}
function regexxProbe() {
    switch (weighted([['autopick', 3], ['menus', 3], ['msgs', 3], ['mix', 2]])) {
    case 'autopick': { const ops = [['stepOff']]; for (let i = 0; i < rng.range(3, 6); i++) ops.push(['wish', pick([...STACKS, ...DROPS, 'blessed ring of levitation', 'cursed amulet of ESP', 'uncursed wand of light', 'scroll labeled ZELGO MER', 'apple', 'corpse'])]); ops.push(['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]], ['stepBack'], ['stepOff'], ['keys', ['@']], ['stepBack'], ['stepOff'], ['keys', ['i']], ['keys', ['\x1b']]); return seq('rxPick', ops); }
    case 'menus': return seq('rxMenus', [['wish', pick(STACKS)], ['wish', pick(DROPS)], ['wish', pick(['blessed +2 dagger', 'cursed -1 ring mail', 'uncursed potion of gain level', '3 blessed scrolls of light'])], ['keys', ['i']], ['keys', ['\x1b']], ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: pick(['All types', 'Weapons', 'Items known to be Blessed', 'Items known to be Cursed', 'Items of unknown', 'Auto-select']), confirm: true }]], ['keys', ['\x1b']], ['keys', [',']], ['keys', ['\x1b']], ['keys', ['\\']], ['keys', ['\x1b']]]);
    case 'msgs': return seq('rxMsgs', [['create', pick(FIGHT)], ['create', pick(FIGHT)], ['fight', 3], ['wish', pick(DROPS), 'a'], ['use', 'd', 'a'], ['keys', [':']], ['keys', [',']], ['keys', ['\x10']], ['keys', ['\x10']], ['wait', 3]]);
    default: return SCENARIO[pick(['mergex', 'kickx', 'detectx', 'makemonx', 'dropterr'])]();
    }
}

// hilitex: botl.c status highlights (parse_status_hl*, status rules by
// percent, value, change, text and condition masks; 2-3 status lines,
// hitpointbar) while each field changes.
const HL_FIELDS = ['title', 'dungeon-level', 'experience-level', 'experience', 'gold', 'hitpoints', 'hitpoints-max', 'power', 'power-max', 'armor-class', 'hunger', 'carrying-capacity', 'alignment',
    'strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma', 'time', 'score', 'condition', 'characteristics', 'experience-points', 'HD', 'version'];
const HL_COLORS = ['red', 'green', 'brown', 'blue', 'magenta', 'cyan', 'gray', 'orange', 'bright-green', 'yellow', 'bright-blue', 'bright-magenta', 'bright-cyan', 'white', 'black', 'no-color', 'none'];
const HL_ATTRS = ['bold', 'dim', 'italic', 'underline', 'blink', 'inverse', 'normal', 'none'];
const hlStyle = () => (chance(0.6) ? `${pick(HL_COLORS)}${chance(0.5) ? `&${pick(HL_ATTRS)}` : ''}` : pick(HL_ATTRS));
function hiliteLine() {
    const f = pick(HL_FIELDS);
    let rule;
    if (f === 'condition') rule = `${pick(['major', 'minor', 'movement', 'all', 'blind+conf+stun', 'lev+fly+ride', 'hungry', 'stone+slime+strngl', 'deaf', 'hallu'])}/${hlStyle()}`;
    else if (f === 'hunger') rule = `${pick(['Satiated', 'Hungry', 'Weak', 'Fainting', 'Not Hungry'])}/${hlStyle()}`;
    else if (f === 'carrying-capacity') rule = `${pick(['Burdened', 'Stressed', 'Strained', 'Overtaxed', 'Overloaded', 'Unencumbered'])}/${hlStyle()}`;
    else if (f === 'alignment') rule = `${pick(['Lawful', 'Neutral', 'Chaotic'])}/${hlStyle()}`;
    else if (f === 'title') rule = `${pick(['always', 'changed', 'up', 'down'])}/${hlStyle()}`;
    else rule = weighted([[`${pick(['<', '<=', '>', '>=', '='])}${rng.range(0, 30)}${pick(['', '%'])}/${hlStyle()}`, 3], [`${pick(['up', 'down', 'changed', 'always'])}/${hlStyle()}`, 3], [`${rng.range(1, 100)}%/${hlStyle()}`, 1], [`up/${hlStyle()}/down/${hlStyle()}`, 1.5]]);
    return `OPTIONS=hilite_status:${f}/${rule}`;
}
function hiliteProbe() {
    switch (weighted([['level', 2], ['hp', 2.5], ['gold', 1.5], ['burden', 1.5], ['cond', 2.5], ['opt', 1.5], ['poly', 1]])) {
    case 'level': return seq('hlLevel', [['levelchange', rng.range(1, 30)], ['wait', 2], ['wish', pick(['potion of gain level', 'cursed potion of gain level', 'blessed potion of gain ability', 'potion of restore ability'])], ['dropAny'], ['port', rng.range(1, 20)]]);
    case 'hp': return seq('hlHp', [['create', `${rng.range(2, 4)} ${pick(['soldier ant', 'hill orc', 'jackal', 'owlbear', 'troll'])}`], ['fight', 4], ['wish', pick(['blessed potion of full healing', 'potion of extra healing', 'wand of drain life'])], ['keys', ['q'], [{ re: 'What do you want to drink', keys: ['*'] }], [{ re: '.', item: 'potion' }]], ['wait', 4]]);
    case 'gold': return seq('hlGold', [['wish', `${rng.range(1, 5000)} gold pieces`], ['keys', ['d', '$'], [{ re: 'How much|drop', keys: line(String(rng.range(1, 100))) }]], ['keys', [',']], ['wait', 2]]);
    case 'burden': return seq('hlBurden', [['wish', pick(['boulder', '10 rocks', 'loadstone', 'heavy iron ball', '2 heavy iron balls', 'iron chain'])], ['wish', pick(['20 rocks', '3 heavy iron balls', 'boulder'])], ['wait', 2], ['dropAny'], ['dropAny']]);
    case 'cond': return seq('hlCond', [['intrinsic', pick(['blinded', 'confused', 'stunned', 'hallucinating', 'deaf', 'levitation', 'flying', 'slimed', 'stoned', 'strangled', 'fumbling', 'wounded legs', 'sleepy', 'food poisoned', 'ill'].slice(0, 15)), rng.range(5, 20)], ['wait', rng.range(3, 25)], ['intrinsic', pick(['blinded', 'confused', 'stunned', 'levitation']), rng.range(3, 10)], ['wait', 5]]);
    case 'opt': return seq('hlOpt', [['opt', pick(['statuslines', 'statushilites', 'hitpointbar', 'showexp', 'time', 'showscore']), pick(['2', '3', '0', '5', null]), true], ['wait', 3]]);
    default: return seq('hlPoly', [['poly', pick(['xorn', 'vampire lord', 'grid bug', 'titan', 'newt', 'black dragon'])], ['wait', 5], ['keys', ['#', ...'monster', '\n']], ['wait', 3]]);
    }
}

// perminvx: invent.c update_inventory() through wintty.c
// tty_update_inventory() (0a5a4a1c9, newly ported) with perm_invent and
// each perminv_mode, while the inventory changes.
function perminvProbe() {
    switch (weighted([['churn', 4], ['mode', 2], ['mix', 3]])) {
    case 'churn': { const ops = []; for (let i = 0; i < rng.range(3, 6); i++) ops.push(pick([['wish', pick([...STACKS, ...DROPS, 'blessed +2 long sword', 'leather armor', 'ring of regeneration', 'amulet of ESP'])], ['dropAny'], ['keys', [',']], ['keys', ['W'], [{ re: 'What do you want to wear', keys: ['*'] }]], ['keys', ['T'], [{ re: 'What do you want to take off', keys: ['*'] }]], ['keys', ['w', '-']], ['keys', ['x']], ['keys', ['#', ...'adjust', '\n'], [{ re: 'What do you want to adjust', keys: ['a'] }, { re: 'Adjust letter to what|to what', keys: ['z'] }]]])); return seq('piChurn', ops); }
    case 'mode': return seq('piMode', [['opt', 'perminv_mode', pick(['all', 'full', 'in-use', 'none', 'gold'])], ['opt', 'perm_invent', null, true], ['wait', 2]]);
    default: return SCENARIO[pick(['mergex', 'kickx', 'makemonx', 'dropterr', 'timersx'])]();
    }
}

// rcsyntax: cfgfiles.c parse_config_line() statements and syntax no batch
// drove: NAME, ROLE, CHARACTER, DOGNAME, CATNAME, BOULDER, WARNINGS,
// HILITE_STATUS and AUTOCOMPLETE statements, abbreviated statement names
// (match_varname()), line continuation, sections with CHOOSE, comments,
// quoting in MSGTYPE and MENUCOLOR.
const RCSYN = ['BOULDER=0', 'BOULDER=`', 'BOULDER=\\x30', 'WARNINGS=0 1 2 3 4 5', 'WARNINGS=1 2 3 4 5 6', 'WARNINGS=a b c', 'HILITE_STATUS=gold/up/yellow', 'HILITE_STATUS=hitpoints/<50%/red&bold',
    'AUTOCOMPLETE=-pray', 'AUTOCOMPLETE=terrain,overview', 'AUTOCOMPLETE=-annotate,-twoweapon', 'AUTOCOMPLETE=nosuchcmd', 'DOGNAME=Rexie', 'CATNAME=Tibbles', 'dogname:Fido', 'catname=Mittens',
    'OPTI=time', 'OPTION=showexp', 'Options=color', 'MENUC="dagger"=red', 'MSGT=hide "You see here.*"', 'AUTOP="<apple"', 'SYMB=S_boulder:0', 'ROGUESYM=S_vwall:|', 'HILI=gold/up/red',
    "MSGTYPE=hide 'You see here.*'", 'MSGTYPE=stop You hear', 'MSGTYPE=hide ""', 'MSGTYPE=norep "You \\"hear\\" .*"', 'MSGTYPE = hide "You see .*"', 'MENUCOLOR = "dagger" = red',
    'MENUCOLOR="potion"=red&bold&underline&blink&inverse', 'MENUCOLOR=scroll=green', 'MENUCOLOR="scroll"=', 'MENUCOLOR="ring"=red&', 'MENUCOLOR="wand"=&bold',
    '# a comment line', '   # indented comment', 'OPTIONS=time # trailing comment', 'OPTIONS=showexp,\\', 'OPTIONS=  time ,  showexp  ', 'OPTIONS=time,,showexp', 'OPTIONS=!time,time',
    'NAME=Grond', 'CHARACTER=Wiz', 'ROLE=Valkyrie', 'ROLE=random', 'ROLE=Arc,Bar', 'NAME=a-Val', 'OPTIONS=name:Bob-Sam-hum-mal-law'];
function rcsyntaxLines() {
    const out = sample(RCSYN, rng.range(3, 7));
    // A continued line must have a following line to join.
    for (let i = 0; i < out.length; i++) if (out[i].endsWith('\\')) out.splice(i + 1, 0, pick(['time', '  hitpointbar', 'OPTIONS=color', '']));
    if (chance(0.3)) out.push('CHOOSE=alpha,beta', '[alpha]', 'OPTIONS=showexp', '[beta]', 'OPTIONS=time', '[]', 'OPTIONS=color');
    else if (chance(0.15)) out.push('[orphan]', 'OPTIONS=showexp');
    return out;
}
function rcsyntaxProbe() { return SCENARIO[pick(['mergex', 'kickx', 'detectx', 'makemonx', 'symx', 'regexx', 'visionx'])](); }

// wizcmdx: debug commands ported or rewritten lately (wizcmds.c: #panic
// deb878710, wiz_fuzzer's prompt cb44098a2 answered no; ioctl.c
// dosuspend() for ^Z df218c29a; #wizbury, #wizborn, #wizseenv,
// #wizcustom, #wiztelekinesis, #wizcast, #wizsmell, #wizwhere, #wizfliplevel).
function wizcmdProbe() {
    const x = (name, ans = []) => ['keys', ['#', ...name, '\n'], ans];
    switch (weighted([['suspend', 1.5], ['fuzzerNo', 1], ['bury', 1.5], ['born', 1], ['seenv', 1], ['custom', 1], ['tk', 1.5], ['cast', 1.5], ['smell', 1], ['where', 1], ['flip', 1.5], ['misc', 2], ['panicNo', 0.6]])) {
    case 'suspend': return seq('suspend', [['keys', ['\x1a']], ['keys', ['\x1b']]]);
    case 'fuzzerNo': return seq('fuzzerNo', [x('debugfuzzer', [{ re: '.', keys: ['n'] }]), ['keys', ['\x1b']]]);
    case 'panicNo': return seq('panicNo', [x('panic', [{ re: 'Do you want to call panic|panic', keys: ['n'] }]), ['keys', ['\x1b']]]);
    case 'bury': return seq('wizbury', [['wish', pick(DROPS)], ['dropAny'], ['stepOff'], ['wish', pick(DROPS)], ['dropAny'], ['stepBack'], x('wizbury'), ['wait', 2], ['wish', 'wand of digging', 'w'], ['use', 'z', 'w', '>'], ['keys', [',']]]);
    case 'born': return seq('wizborn', [['create', `${rng.range(2, 6)} ${pick(DATA.MONS)}`], ['wish', 'wand of death', 'w'], ['use', 'z', 'w', pick(dirKeys)], x('wizborn'), ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'seenv': return seq('wizseenv', [['port', rng.range(2, 15)], ['play', 10], x('wizseenv'), ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'custom': return seq('wizcustom', [x('wizcustom'), ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'tk': return seq('wiztelekinesis', [['create', pick([...FIGHT, 'tame kitten', 'peaceful gnome', 'boulder'])], ['keys', ['#', ...'wiztelekinesis', '\n'], [], [], [pick(['m', 'm', '<', '>', '_', 'o']), '.'], pick(dirKeys)], ['wait', 2]]);
    case 'cast': { const sp = pick(DATA.SPELL); return seq(`wizcast:${sp}`, [['create', pick(FIGHT)], ['keys', ['#', ...'wizcast', '\n'], [{ re: 'In what direction', keys: [pick(dirKeys)] }, { re: 'Where do you want', keys: ['.'] }], [{ re: '.', item: sp }]], ['wait', 2]]); }
    case 'smell': return seq('wizsmell', [['create', pick(DATA.MONS)], ['keys', ['#', ...'wizsmell', '\n'], [], [], ['m', '.']], ['keys', ['\x1b']]]);
    case 'where': return seq('wizwhere', [x('wizwhere'), ['keys', ['\x1b']], x('overview'), ['keys', ['\x1b']]]);
    case 'flip': return seq('wizflip', [['port', chance(0.5) ? pick(SPECIAL_LEVELS) : rng.range(2, 20)], ['keys', ['#', ...'wizfliplevel', '\n'], [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3'])] }]], ['keys', ['\x06']], ['play', rng.range(10, 30)]]);
    default: { const c = pick(['lightsources', 'timeout', 'stats', 'vision', 'migratemons', 'wizdispmacros', 'wizmondiff', 'wizobjprobs', 'wizrumorcheck', 'wizshownhuuid', 'wizdetect', 'wizidentify', 'wizmap', 'wizintrinsic']); return seq(`wiz:${c}`, [x(c, [{ re: 'How many|migrate|Which', keys: ['\x1b'] }]), ['keys', ['\x1b']], ['keys', ['\x1b']]]); }
    }
}

// symlive: options.c symset and roguesymset changed in play, several times
// a game, on and off the Rogue level (symbols.c switch_symbols(),
// assign_graphics(), init_showsyms(); round 3 found Blank and a rogue
// symset applied to an ordinary level).
function symliveProbe() {
    const set = () => ['opt', pick(['symset', 'symset', 'roguesymset']), pick([...SYMSETS, 'RogueEpyx', 'RogueIBM', 'RogueWindows', 'Default Symbols']), chance(0.7)];
    switch (weighted([['switch', 4], ['rogue', 2], ['map', 2], ['status', 1.5]])) {
    case 'switch': return seq('symSwitch', [set(), ['keys', ['\x12']], ['wait', 1], set(), ['play', rng.range(5, 15)]]);
    case 'rogue': return seq('symRogue', [['port', 'rogue'], set(), ['keys', ['\x06']], ['wait', 2], ['goDown'], ['wait', 2], set()]);
    case 'map': return seq('symMapLive', [set(), ['port', chance(0.5) ? rng.range(2, 20) : pick(SPECIAL_LEVELS)], ['keys', ['\x06']], ['create', pick(DATA.MONS)], ['create', `invisible ${pick(FIGHT)}`], ['wish', pick(DROPS)], ['dropAny'], ['wait', 3], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']]]);
    default: return seq('symStatus', [set(), ['wish', `${rng.range(1, 900)} gold pieces`], ['intrinsic', pick(['blinded', 'hallucinating', 'confused']), 10], ['wait', 3], ['opt', 'statuslines', pick(['2', '3']), true], set()]);
    }
}

// makeuniq: wizcmds.c create_particular() and makemon.c for uniques and
// special monsters outside their place ("Creating X instead; force X?"),
// already killed or genocided species, class letters, counts, and a
// replaced square's display (round 3: a forced Dispater).
const GEH_UNIQ = ['Dispater', 'Asmodeus', 'Baalzebub', 'Juiblex', 'Orcus', 'Yeenoghu', 'Geryon', 'Demogorgon', 'Wizard of Yendor', 'Vlad the Impaler', 'Death', 'Famine', 'Pestilence', 'Medusa', 'Croesus', 'Oracle', 'Minion of Huhetotl', 'Cyclops', 'Lord Surtur', 'Dark One', 'Master Kaen'];
function makeuniqProbe() {
    const force = { re: 'force .*\\?|instead', keys: [pick(['y', 'y', 'n'])] };
    switch (weighted([['forced', 4], ['twice', 2], ['class', 2], ['count', 1.5], ['hidden', 2], ['geno', 1]])) {
    case 'forced': { const m = pick(GEH_UNIQ); return seq(`force:${m}`, [['ans', [force]], ['create', `${pick(MODS)}${m}`], ['wait', rng.range(1, 4)], ['fight', 2]]); }
    case 'twice': { const m = pick(UNIQUES); return seq(`twice:${m}`, [['ans', [force]], ['create', m], ['wish', 'wand of death', 'w'], ['use', 'z', 'w', 'mon'], ['ans', [force]], ['create', m], ['wait', 2]]); }
    case 'class': { const c = pick(['D', '&', ';', "'", 'L', 'V', 'H', 'T', '@', 'A', 'm', 'e', 'X', 'Z', ':', 'S', ']', 'I', ' ', '1']); return seq(`class:${c}`, [['ans', [force]], ['create', c], ['ans', [force]], ['create', c], ['wait', 3]]); }
    case 'count': return seq('countUniq', [['ans', [force, force, force]], ['create', `${rng.range(2, 5)} ${pick([...GEH_UNIQ, ...UNIQUES])}`], ['wait', 2]]);
    case 'hidden': return seq('hiddenNext', [['create', pick(['small mimic', 'giant mimic', 'trapper', 'piercer', 'invisible jackal', 'garter snake'])], ['wait', 3], ['fight', 1], ['ans', [force]], ['create', pick([...GEH_UNIQ, ...DATA.MONS])], ['create', `${rng.range(3, 8)} ${pick(DATA.MONS)}`], ['wait', 2]]);
    default: { const m = pick(DATA.MONS); return seq('genoCreate', [['wish', 'blessed scroll of genocide', 's'], ['ans', [{ re: 'What class of monsters|What monster do you want to genocide', keys: line(m) }]], ['use', 'r', 's'], ['ans', [force]], ['create', m], ['wait', 1]]); }
    }
}

// Round 5: the symbol families without the defects rounds 1-4 found
// (AmigaFont and Blank symbol sets, control and high bytes in SYMBOLS,
// symbol sets changed on the Rogue level).
const SYMSETS2 = ['Enhanced1', 'Enhanced2', 'MACgraphics', 'RogueWindows', 'IBMGraphics_1', 'IBMGraphics_2', 'curses', 'DECgraphics', 'plain', 'IBMgraphics', 'RogueEpyx', 'RogueIBM'];
function symlive2Probe() {
    const set = () => ['opt', pick(['symset', 'symset', 'symset', 'roguesymset']), pick([...SYMSETS2, 'Default Symbols']), chance(0.7)];
    switch (weighted([['switch', 4], ['map', 3], ['status', 1.5], ['halluc', 1.5]])) {
    case 'switch': return seq('symSwitch2', [set(), ['keys', ['\x12']], ['wait', 1], set(), ['play', rng.range(5, 15)]]);
    case 'map': return seq('symMapLive2', [set(), ['port', chance(0.5) ? rng.range(2, 12) : pick(SPECIAL_LEVELS.filter((l) => l !== 'rogue'))], ['keys', ['\x06']], ['create', pick(DATA.MONS)], ['create', `invisible ${pick(FIGHT)}`], ['wish', pick(DROPS)], ['dropAny'], ['wait', 3], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']]]);
    case 'halluc': return seq('symHalluc2', [set(), ['intrinsic', 'hallucinating', rng.range(10, 30)], ['create', pick(FIGHT)], ['wish', pick(DROPS)], ['dropAny'], ['wait', rng.range(3, 8)], ['keys', [';'], [], [], ['m', '.']], set()]);
    default: return seq('symStatus2', [set(), ['wish', `${rng.range(1, 900)} gold pieces`], ['intrinsic', pick(['blinded', 'hallucinating', 'confused']), 10], ['wait', 3], ['opt', 'statuslines', pick(['2', '3']), true], set()]);
    }
}
function symrc2Probe() {
    switch (weighted([['map', 3], ['zap', 2], ['halluc', 1.5], ['custom', 1.5], ['warn', 1], ['mix', 2]])) {
    case 'map': return seq('symMap2', [['port', chance(0.5) ? rng.range(2, 20) : pick(SPECIAL_LEVELS.filter((l) => l !== 'rogue'))], ['keys', ['\x06']], ['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['stepBack'], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']]]);
    case 'zap': return seq('symZap2', [['create', pick(FIGHT)], ['wish', pick(['wand of fire', 'wand of cold', 'wand of lightning', 'wand of striking', 'wand of sleep', 'wand of digging', 'scroll of fire', 'potion of oil']), 'w'], ['use', pick(['z', 'z', 'r']), 'w', pick(dirKeys)], ['keys', ['\x1b']], ['wait', 2]]);
    case 'halluc': return seq('symHalluc2', [['intrinsic', 'hallucinating', rng.range(10, 30)], ['create', pick(FIGHT)], ['wish', pick(DROPS)], ['dropAny'], ['wait', rng.range(3, 8)], ['keys', [';'], [], [], ['m', '.']]]);
    case 'custom': return seq('wizcustom2', [['keys', ['#', ...'wizcustom', '\n']], ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'warn': return seq('warning2', [['intrinsic', 'warning', 0], ['create', `${rng.range(2, 5)} ${pick(DATA.MONS)}`], ['intrinsic', 'blinded', 10], ['wait', 4]]);
    default: return SCENARIO[pick(['detectx', 'kickx', 'levelx', 'dropterr', 'visionx', 'makemonx'])]();
    }
}

// flipmake: sp_lev.c flip_level() and mklev.c/mkmaze.c level remaking
// (#wizfliplevel, #wizmakemap) on ordinary and special levels, repeated,
// with monsters, objects, traps and the hero's own state set first
// (round 4: crashes in flip_level() and In_W_tower()).
function flipmakeProbe() {
    const flip = () => ['keys', ['#', ...'wizfliplevel', '\n'], [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3', '0'])] }]];
    const make = () => ['keys', ['#', ...'wizmakemap', '\n']];
    const after = () => pick([['keys', ['\x06']], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['wait', 3], ['play', rng.range(10, 30)], ['keys', ['_', '<', '.']], ['keys', ['_', '>', '.']], ['goDown'], kick(), ['fight', 2], ['keys', ['\x0f']], ['keys', ['<']]]);
    const ops = [];
    if (chance(0.7)) ops.push(['port', chance(0.65) ? pick([...SPECIAL_LEVELS, 'wizard2', 'wizard3', 'tower2', 'tower3', 'fakewiz2', 'earth', 'air', 'fire', 'water', 'astral', 'soko2', 'soko3', 'fila', 'filb']) : rng.range(2, 45)]);
    for (let i = 0; i < rng.range(0, 3); i++) ops.push(pick([['create', pick([...DATA.MONS, ...FIGHT, 'tame kitten', 'long worm', 'shopkeeper', 'guard', 'aligned cleric'])], ['wish', pick(DROPS)], ['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['dropAny']]));
    if (chance(0.2)) ops.push(['create', 'tame saddled pony'], ['ride']);
    if (chance(0.2)) ops.push(['wish', 'cursed scroll of punishment', 'p'], ['use', 'r', 'p']);
    for (let i = 0; i < rng.range(1, 3); i++) ops.push(chance(0.6) ? flip() : make(), after());
    ops.push(after());
    return seq('flipmake', ops);
}

// Round 6. symutf: the symbol families with only UTF-8, DEC and plain sets
// (rounds 1-5 found the 8-bit sets' column shifts, control bytes, Blank and
// Rogue-level switches), switched in play off the Rogue level.
const SYMSETS3 = ['Enhanced1', 'Enhanced2', 'curses', 'DECgraphics', 'plain', 'Default Symbols'];
function symutfProbe() {
    const set = () => ['opt', 'symset', pick(SYMSETS3), chance(0.7)];
    switch (weighted([['switch', 3], ['map', 3], ['halluc', 1.5], ['custom', 1], ['mix', 2]])) {
    case 'switch': return seq('utfSwitch', [set(), ['keys', ['\x12']], ['wait', 1], set(), ['play', rng.range(5, 15)]]);
    case 'map': return seq('utfMap', [chance(0.5) ? set() : ['wait', 1], ['port', chance(0.5) ? rng.range(2, 12) : pick(SPECIAL_LEVELS.filter((l) => l !== 'rogue'))], ['keys', ['\x06']], ['create', pick(DATA.MONS)], ['wish', pick(DROPS)], ['dropAny'], ['stepOff'], ['wish', pick([...TERR, ...HOLES])], ['stepBack'], ['wait', 3], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']]]);
    case 'halluc': return seq('utfHalluc', [['intrinsic', 'hallucinating', rng.range(10, 30)], ['create', pick(FIGHT)], ['wish', pick(DROPS)], ['dropAny'], ['wait', rng.range(3, 8)], ['keys', [';'], [], [], ['m', '.']]]);
    case 'custom': return seq('utfCustom', [['keys', ['#', ...'wizcustom', '\n']], ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    default: return SCENARIO[pick(['detectx', 'kickx', 'dropterr', 'visionx', 'makemonx'])]();
    }
}

// luasave: levels built by #wizloaddes and #wizmakemap, then saved and
// restored (save.c savelev(), restore.c getlev(): rooms, lregions,
// engravings, timers, light sources of a level a des file built), left
// and revisited. No #wizfliplevel after a restore (round 4-5 crash).
function luasaveProbe(segIdx) {
    if (segIdx === 0) {
        const ops = [];
        if (chance(0.5)) ops.push(['port', chance(0.5) ? pick(SPECIAL_LEVELS) : rng.range(2, 30)]);
        ops.push(chance(0.75) ? ['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which des lua file', keys: line(pick(DES)) }]] : ['keys', ['#', ...'wizmakemap', '\n']]);
        for (let i = 0; i < rng.range(1, 3); i++) ops.push(pick([['create', pick([...DATA.MONS, 'tame kitten'])], ['wish', pick(DROPS)], ['dropAny'], ['play', rng.range(5, 20)], ['wish', pick(['lit oil lamp', '3 eggs', 'troll corpse'])], ['keys', ['E', '-'], [{ re: 'Do you want to add to|What do you want to (?:engrave|write)', keys: line('Elbereth') }]]]));
        return seq('luaBuild', ops);
    }
    return seq('luaRevisit', [['keys', ['\x06']], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']], pick([['goDown'], ['port', rng.range(2, 10)]]), ['wait', 2], ['keys', ['\x0f']], ['keys', ['\x1b']], ['play', rng.range(10, 30)]]);
}

// farlookx: pager.c lookat(), do_look(), autodescribe and getpos()
// describing every kind of square after level reloads and on special
// levels (round 5: "dark part of a room" after #wizmakemap).
function farlookProbe() {
    const ops = [];
    if (chance(0.6)) ops.push(['port', chance(0.6) ? pick(SPECIAL_LEVELS) : rng.range(2, 30)]);
    if (chance(0.5)) ops.push(pick([['keys', ['#', ...'wizmakemap', '\n']], ['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which des lua file', keys: line(pick(DES)) }]], ['keys', ['#', ...'wizfliplevel', '\n'], [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3'])] }]]]));
    if (chance(0.5)) ops.push(['keys', ['\x06']]);
    if (chance(0.3)) ops.push(['intrinsic', pick(['blinded', 'hallucinating', 'telepat']), rng.range(10, 30)]);
    for (let i = 0; i < rng.range(2, 4); i++) {
        const gk = pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '<', '>', '_', '^', '@', 'z', 'Z']);
        ops.push(pick([['keys', [';'], [], [], [gk, pick([gk, '.', 'm'])], '.'], ['keys', ['/'], [{ re: 'Specify|What do you want to identify|type', keys: [pick(['y', '/', ';'])] }], [], [gk, '.']], ['keys', ['_'], [], [], [gk, gk], '.']]));
    }
    return seq('farlook', ops);
}

const SCENARIO = { makemonx: makemonScenario, dropterr: dropScenario, mergex: mergeScenario, timersx: timerScenario, levelx: levelScenario, detectx: detectScenario, kickx: kickScenario,
    luadesx: luaScenario, terrainv: terrainScenario, visionx: visionScenario,
    cfgerr: () => SCENARIO[pick(['mergex', 'detectx', 'kickx', 'visionx', 'makemonx'])](), bonesshk: () => SCENARIO.makemonx(),
    msgtypex: msgtypeProbe, utf8x: utf8Probe, symx: symProbe, endx: endProbe, musicx: musicProbe, regexx: regexxProbe, hilitex: hiliteProbe, perminvx: perminvProbe, rcsyntax: rcsyntaxProbe, wizcmdx: wizcmdProbe, symlive: symliveProbe, symrc: symProbe, makeuniq: makeuniqProbe, flipmake: flipmakeProbe, symlive2: symlive2Probe, symrc2: symrc2Probe, luasave: luasaveProbe, symutf: symutfProbe, farlookx: farlookProbe };
const PROBES = { makemonx: [6, 9], dropterr: [5, 8], mergex: [6, 9], timersx: [3, 5], levelx: [4, 7], detectx: [6, 9], kickx: [6, 10], luadesx: [4, 7], cfgerr: [5, 8], terrainv: [5, 8], bonesshk: [0, 0], visionx: [5, 8], msgtypex: [7, 11], utf8x: [6, 9], symx: [6, 9], endx: [1, 1], musicx: [5, 8], regexx: [6, 9], hilitex: [6, 9], perminvx: [6, 9], rcsyntax: [5, 8], wizcmdx: [7, 11], symlive: [5, 8], symrc: [6, 9], makeuniq: [6, 10], flipmake: [3, 6], symlive2: [5, 8], symrc2: [6, 9], luasave: [3, 5], symutf: [6, 9], farlookx: [4, 7] };

// ---- configuration errors and regular expressions (cfgfiles.c,
// options.c, posixregex.c; 67ddbc7be bytewise regexes, baecb057e
// pickup_types from O, 348261935 SYMBOLS).
const RX_PARTS = ['You', 'see', 'hear', 'hit', 'miss', 'the', 'It', 'kill', 'wish', 'feel', 'gold', 'dagger', 'potion', 'scroll', 'wand', 'stone', 'Welcome', 'You see here', 'There is', 'door', 'corpse'];
function regexPat() {
    const w = () => pick(RX_PARTS);
    return weighted([
        [`^${w()}`, 2], [`${w()}.*${w()}`, 2], [`(${w()}|${w()}) ${w()}`, 2], [`[[:upper:]][a-z]+ ${w()}`, 1], [`[^a-z]${w()}`, 1], [`${w()}s?!`, 1], [`.{${rng.range(1, 5)},${rng.range(6, 30)}}`, 1],
        [`(${w()}).*\\1`, 1.5], [`(a|b)*\\1`, 0.8], [`((${w()}) )+\\2`, 0.8], [`(.)\\1`, 1], [`[[:digit:]]+`, 1], [`[[:space:]]${w()}$`, 1], [`\\.$`, 1], [`${w()}\\b`, 0.6], [`\\<${w()}\\>`, 0.8],
        [`[]a-z]+`, 0.6], [`[a-]`, 0.5], [`x{0}${w()}`, 0.5], [`(${w()}){2}`, 0.6], [`^$`, 0.4], [`.*`, 0.8], [`[[:alpha:][:punct:]]+$`, 0.6], [`(|${w()})`, 0.6], [`${w()}|`, 0.5],
        // patterns C rejects at compile time
        [`*${w()}`, 0.5], [`${w()}{,3}`, 0.4], [`(${w()}`, 0.5], [`[[:foo:]]`, 0.4], [`a{3,1}`, 0.3], [`\\${w()}\\`, 0.3], [`[z-a]`, 0.3], [`(?:${w()})`, 0.4], [`${w()}\\d+`, 0.4],
    ]);
}
const RX_COLORS = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'orange', 'bright-blue', 'gray', 'red&bold', 'cyan&underline', 'green&inverse', 'nosuchcolor', 'blue&blink'];
// Known defects found by rounds 1-3 recur in any game whose rc file has
// them, and hide later defects: a MSGTYPE rule matching get_count()'s
// "Count: 12" line (cmd.c, MSGTYPE stop), and a backreference to a
// repeated group (posixregex.js refusal). knownDefectLine() drops such lines
// (approximating POSIX classes with JavaScript ones).
function knownDefectLine(l) {
    if (/\)[*+?}{][^"]*\\[1-9]/u.test(l)) return true;
    const m = l.match(/^MSGTYPE\s*=\s*\w+\s+"(.*)"\s*$/u);
    if (!m) return false;
    const src = m[1].replace(/\[:alpha:\]/gu, 'A-Za-z').replace(/\[:upper:\]/gu, 'A-Z').replace(/\[:lower:\]/gu, 'a-z').replace(/\[:digit:\]/gu, '0-9').replace(/\[:alnum:\]/gu, 'A-Za-z0-9')
        .replace(/\[:space:\]/gu, '\\s').replace(/\[:punct:\]/gu, '!-\\/:-@').replace(/\[[.=](.)[.=]\]/gu, '$1').replace(/\\[<>]/gu, '\\b');
    try { return new RegExp(src, 'u').test('Count: 12') || new RegExp(src, 'u').test('Count: 40'); } catch { return true; }
}
function regexLines(n) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const pat = regexPat();
        switch (weighted([['msgtype', 4], ['menucolor', 3], ['ape', 2.5]])) {
        case 'msgtype': out.push(`MSGTYPE=${pick(['hide', 'stop', 'norep', 'show', 'hide', 'bogus'])} "${pat}"`); break;
        case 'menucolor': out.push(`MENUCOLOR="${pat}"=${pick(RX_COLORS)}`); break;
        default: out.push(`AUTOPICKUP_EXCEPTION="${pick(['<', '>', ''])}${pat}"`); break;
        }
    }
    return out.filter((l) => !knownDefectLine(l));
}
const SYM_LINES = ['SYMBOLS=S_boulder:0', 'SYMBOLS=S_pool:\\x7e', 'SYMBOLS=S_vwall:|,S_hwall:-', 'SYMBOLS=S_foo:x', 'SYMBOLS=S_vwall', 'SYMBOLS=S_room:\\xb7', 'SYMBOLS=S_tree:\\u2663',
    'SYMBOLS=S_altar:U+2020', 'SYMBOLS=S_corr:', 'SYMBOLS=S_ghost:X,S_bogus:y', 'SYMBOLS=S_lava:\\m\\x7e', 'SYMBOLS=S_stone:\\x20', 'SYMBOLS=S_darkroom:\\x2e', 'SYMBOLS=S_hcdoor:\\', 'SYMBOLS=S_pet_override:@',
    'ROGUESYMBOLS=S_vwall:!', 'SYMBOLS=S_explode1:*', 'SYMBOLS=S_sw_tl:/', 'SYMBOLS=S_arrow_trap:^x'];
const PT_BAD = ['z', '$z', 'q!', '?!/z', 'all', '\\', 'a', 'Z', '$$', ' ', '$?!/="+%(*[)`0_'];
// O-command and #optionsfull errors in play (options.c optfn_pickup_types(),
// config_erradd()).
function cfgProbe() {
    switch (weighted([['pt', 3], ['opt', 3], ['msg', 2]])) {
    case 'pt': return seq('ptypes', [['opt', 'pickup_types', pick(PT_BAD), chance(0.5)], ['keys', ['\x1b']], ['wish', pick(['dagger', 'gold piece', 'scroll of light', 'apple'])], ['dropAny'], ['keys', [',']]]);
    case 'opt': { const [n, v] = pick([['menu_headings', 'nosuch'], ['msghistory', 'x'], ['statuslines', '9'], ['runmode', 'zz'], ['boulder', '\\x0'], ['fruit', '   '], ['paranoid_confirmation', 'frob pray'], ['symset', 'NoSuch'], ['packorder', 'qq'], ['autounlock', 'bogus'], ['whatis_coord', 'q'], ['sortloot', 'z'], ['pile_limit', '-9'], ['scores', 'x/y']]); return seq(`badopt:${n}`, [['opt', n, v, chance(0.5)], ['keys', ['\x1b']], ['keys', ['i']], ['keys', ['\x1b']]]); }
    default: return seq('msgs', [['wish', pick(['potion of water', 'dagger', '3 gold pieces', 'scroll of light']), 'a'], ['use', 'd', 'a'], ['keys', [',']], ['create', pick(FIGHT)], ['fight', 3], ['keys', ['\x10']], ['keys', ['\x10']], ['keys', ['i']], ['keys', ['\x1b']]]);
    }
}

function segOpts(family, segIdx, ctx) {
    const o = { levelchange: segIdx === 0 && chance(0.8) ? rng.range(8, 20) : null, armor: segIdx === 0 && chance(0.6) ? pick(ARMOR) : null };
    if (family === 'bonesshk') {
        o.dest = ctx.bonesLevel; o.before = 0; o.between = [1, 4];
        if (segIdx === 0) {
            // Find a shop (object detection, bot8/bot9 shop steps), pick up
            // in it, then die there or elsewhere on the level.
            const inShop = chance(0.75);
            const ops = [['wish', 'blessed potion of object detection', 'od'], ['use', 'q', 'od'], ['raw', { k: 'shopLook', b9: true }], ['raw', { k: 'shopStay', b8: true, n: rng.range(6, 20), pick: true }]];
            if (chance(0.4)) ops.push(['wish', pick(['10 gold pieces', '300 gold pieces', '2000 gold pieces'])]);
            if (!inShop) ops.push(['play', rng.range(10, 30)]);
            if (chance(0.3)) ops.push(['create', `tame ${pick(['kitten', 'little dog', 'pony'])}`]);
            ops.push(['raw', { k: 'dieFlag', b8: true }], ['wish', 'wand of death', 'wd'], ['use', 'z', 'wd', '.'], ['wish', 'wand of death', 'we'], ['use', 'z', 'we', '.']);
            o.probes = [seq(`bonesDie:${inShop ? 'shop' : 'level'}`, ops)];
            o.dieBones = true;
        } else {
            const ops = [['wish', 'blessed potion of object detection', 'od'], ['use', 'q', 'od'], ['raw', { k: 'shopLook', b9: true }], ['raw', { k: 'shopStay', b8: true, n: rng.range(10, 30), pick: true }]];
            for (let i = 0; i < rng.range(2, 4); i++) ops.push(pick([['keys', ['p'], [{ re: 'Pay|pay', keys: ['y'] }]], ['ext', 'chat', 'mon'], ['keys', [',']], ['dropAny'], ['fight', 2], ['keys', ['\x14'], [{ re: 'Where do you want to be teleported|To what', keys: ['.'] }]], ['wait', 3]]));
            o.probes = [seq('bonesVisit', ops)];
            o.levelchange = chance(0.8) ? rng.range(10, 20) : null;
        }
        return o;
    }
    if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); }
    if (segIdx === 0 && chance(0.3) && family !== 'luadesx') o.dest = weighted([[rng.range(2, 10), 6], ['minetn', 1], ['oracle', 0.6], ['bigrm', 0.4]]);
    if (family === 'luadesx' && segIdx === 0 && chance(0.5)) o.dest = rng.range(2, 12);
    o.before = segIdx === 0 ? rng.range(0, 8) : 0;
    o.between = [0, 4];
    const [lo, hi] = PROBES[family];
    const n = segIdx === 0 ? rng.range(lo, hi) : Math.max(1, Math.round(rng.range(lo, hi) / 2));
    o.probes = Array.from({ length: n }, () => {
        if (family === 'cfgerr') return chance(0.6) ? cfgProbe() : SCENARIO.cfgerr();
        if (family === 'luasave') return luasaveProbe(segIdx);
        // A restored game does not flip (round 4-5 crash in flip_level()).
        if (family === 'luadesx' && segIdx > 0) { let p; do p = luaScenario(); while (/flip/u.test(JSON.stringify(p))); return p; }
        if (['msgtypex', 'utf8x', 'symx', 'regexx', 'hilitex', 'perminvx', 'musicx', 'rcsyntax', 'wizcmdx', 'symlive', 'symrc', 'makeuniq', 'flipmake', 'symlive2', 'symrc2', 'symutf', 'farlookx'].includes(family)) return SCENARIO[family]();
        if (family === 'endx') return SCENARIO[pick(['mergex', 'detectx', 'kickx', 'makemonx', 'levelx'])]();
        return chance(0.85) ? SCENARIO[family]() : SCENARIO[pickMixKind()]();
    });
    if (family === 'endx') o.probes.push(endProbe());
    return o;
}

function game(i, family) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    mixed = false;
    if (OMIT_PROBE_KINDS != null) mixKinds = omitKinds(rng, SCENARIO_FAMILIES, OMIT_PROBE_KINDS);
    const character = nextCharacter();
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.3)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.25)) { newOptions(tokens, lines); rcKind += '+new'; }
    if (chance(family === 'visionx' ? 0.8 : 0.35)) { a11yOptions(tokens, false); rcKind += '+a11y'; }
    if (family === 'visionx') {
        for (const [o, p] of [['mention_map', 0.7], ['spot_monsters', 0.6], ['accessiblemsg', 0.6], ['mention_walls', 0.4], ['mention_decor', 0.4], ['autodescribe', 0.3], ['!verbose', 0.1]]) if (chance(p)) tokens.push(o);
        if (chance(0.6)) tokens.push(`whatis_coord:${pick(['compass', 'map', 'screen', 'none'])}`);
        rcKind += '+vision';
    }
    if (family === 'cfgerr') {
        lines.push(...regexLines(rng.range(2, 6)));
        if (!tokens.includes('menucolors')) tokens.push('menucolors');
        if (chance(0.4)) lines.push(...sample(SYM_LINES, rng.range(1, 2)));
        if (chance(0.4)) tokens.push(`pickup_types:${pick(PT_BAD)}`, 'autopickup');
        if (chance(0.3)) tokens.push(...sample(['frobnicate', 'menustyle:bogus', 'statuslines:7', 'pile_limit:x', 'msg_window:q', 'runmode:fast', 'whatis_coord:z', 'sortloot:q'], 1));
        rcKind += '+cfgerr';
    }
    if (family !== 'cfgerr' && family !== 'visionx' && chance(0.25)) { lines.push(...regexLines(rng.range(1, 3))); rcKind += '+rx'; }
    if (family === 'msgtypex') { lines.push(...msgtypeLines(rng.range(2, 6))); if (chance(0.5)) tokens.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`); if (chance(0.3)) tokens.push(`msghistory:${pick([3, 5, 20])}`); rcKind += '+msgtype'; }
    if (family === 'utf8x') {
        if (chance(0.6)) character.name = pick(U8_NAMES);
        tokens.push(`fruit:${pick(U8_FRUITS)}`);
        for (const [o, p] of [['dogname', 0.4], ['catname', 0.4], ['horsename', 0.3]]) if (chance(p)) tokens.push(`${o}:${pick(U8_PETS)}`);
        if (chance(0.4)) lines.push(`MENUCOLOR="${pick(U8_FRUITS)}"=${pick(RX_COLORS)}`);
        if (chance(0.4)) lines.push(`MSGTYPE=${pick(['stop', 'hide', 'norep'])} ".*${pick([...U8_FRUITS, ...U8_PETS])}.*"`);
        if (chance(0.3)) tokens.push(`symset:${pick(['Enhanced1', 'Enhanced2', 'DECgraphics'])}`);
        rcKind += '+utf8';
    }
    if (family === 'regexx') { lines.push(...regexxLines()); if (!tokens.includes('menucolors')) tokens.push('menucolors'); if (chance(0.7)) tokens.push('autopickup', `pickup_types:${pick(['$', 'all', '$?!/', '', '%(['])}`.replace(/:$/u, ':all')); rcKind += '+regexx'; }
    if (family === 'hilitex') { const n = rng.range(3, 10); for (let k = 0; k < n; k++) lines.push(hiliteLine()); tokens.push(`statushilites:${pick([1, 3, 5, 10, 20])}`); for (const [o, p] of [['showexp', 0.6], ['time', 0.6], ['showscore', 0.4], ['hitpointbar', 0.4], ['showvers', 0.2]]) if (chance(p)) tokens.push(o); tokens.push(`statuslines:${pick([2, 3, 3])}`); rcKind += '+hilite'; }
    if (family === 'perminvx') { tokens.push('perm_invent'); if (chance(0.7)) tokens.push(`perminv_mode:${pick(['all', 'full', 'in-use', 'none', 'gold'])}`); rcKind += '+perminv'; }
    if (family === 'rcsyntax') { lines.push(...rcsyntaxLines()); rcKind += '+syntax'; }
    if (family === 'endx') {
        for (const [o, p] of [['toptenwin', 0.5], ['tombstone', 0.5], ['!tombstone', 0.2], ['!bones', 0.3]]) if (chance(p)) tokens.push(o);
        tokens.push(`disclose:${pick(['yi ya yv yg yc yo', '+i +a +v +g +c +o', '-i -a -v -g -c -o', 'ni na nv ng nc no', 'yi na +v -g yc +o'])}`);
        if (chance(0.6)) tokens.push(`scores:${pick(['10 top/2 around/own', '3 top', '1 top/0 around', 'own', '5 top/5 around/own'])}`);
        rcKind += '+end';
    }
    if (family === 'symutf') {
        tokens.push(`symset:${pick(SYMSETS3.slice(0, 5))}`);
        if (chance(0.5)) lines.push(`SYMBOLS=${sample(U_SYMS, rng.range(1, 4)).join(',')}`);
        if (chance(0.3)) tokens.push(`boulder:${pick(['0', '`', '8', '@'])}`);
        rcKind += '+utfsym';
    }
    if (family === 'symlive2' || family === 'symrc2') {
        tokens.push(`symset:${pick(SYMSETS2)}`);
        if (chance(0.5)) lines.push(`SYMBOLS=${sample(U_SYMS, rng.range(1, 4)).join(',')}`);
        if (chance(0.3)) lines.push(`SYMBOLS=${sample(['S_ant:A', 'S_dog:D', 'S_human:H', 'S_weapon:/', 'S_armor:]', 'S_potion:%', 'S_food:!', 'S_coin:*', 'S_gem:$', 'S_golem:U+263A', 'S_invisible:U+2753', 'S_pet_override:U+2665', 'S_hero_override:U+263B', 'S_strange_obj:?', 'S_unexplored:U+00B7', 'S_ball:U+25CF', 'S_chain:_'], rng.range(1, 4)).join(',')}`);
        if (chance(0.3)) tokens.push(`roguesymset:${pick(['RogueEpyx', 'RogueIBM', 'RogueWindows'])}`);
        if (chance(0.3)) tokens.push(`boulder:${pick(['0', '`', '8', '@'])}`);
        if (chance(0.25)) lines.push(`WARNINGS=${pick(['0 1 2 3 4 5', '1 2 3 4 5 6', 'a b c d e f', 'U+2460 U+2461 U+2462 U+2463 U+2464 U+2465'])}`);
        rcKind += '+sym2';
    }
    if (family === 'symx' || family === 'symlive' || family === 'symrc') {
        tokens.push(`symset:${pick(SYMSETS)}`);
        if (chance(0.5)) lines.push(`SYMBOLS=${sample(U_SYMS, rng.range(1, 4)).join(',')}`);
        if (chance(0.4)) lines.push(`SYMBOLS=${sample(['S_room', 'S_corr', 'S_boulder', 'S_tree', 'S_pool', 'S_fountain', 'S_vwall', 'S_hwall', 'S_dnstair', 'S_web', 'S_altar', 'S_stone', 'S_darkroom', 'S_cloud', 'S_bars'], rng.range(1, 3)).map((n) => `${n}:${pick(['\\x01', '\\x13', '\\x7f', '\\x80', '\\x9b', '\\xa0', '\\xff', '^A', '^[', '\\m~', '\\0', '\\x1b', '\\t', 'U+0000', 'U+007F', 'U+00A0', 'U+FFFD', 'U+1F600', 'U+10FFFF'])}`).join(',')}`);
        if (chance(0.3)) tokens.push(`roguesymset:${pick(['RogueEpyx', 'RogueIBM', 'RogueWindows'])}`);
        if (chance(0.3)) tokens.push(`boulder:${pick(['0', '`', '8', '@'])}`);
        if (chance(0.3)) lines.push(`SYMBOLS=${sample(['S_ant:A', 'S_dog:D', 'S_human:H', 'S_weapon:/', 'S_armor:]', 'S_potion:%', 'S_food:!', 'S_coin:*', 'S_gem:$', 'S_golem:U+263A', 'S_invisible:U+2753', 'S_pet_override:U+2665', 'S_hero_override:U+263B', 'S_strange_obj:?', 'S_unexplored:U+00B7', 'S_ghost:\\x02', 'S_ball:U+25CF', 'S_chain:_'], rng.range(1, 4)).join(',')}`);
        if (chance(0.25)) lines.push(`WARNINGS=${pick(['0 1 2 3 4 5', '1 2 3 4 5 6', 'a b c d e f', 'U+2460 U+2461 U+2462 U+2463 U+2464 U+2465', '\\x01'])}`);
        rcKind += '+sym';
    }
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    // Number pad and travel off stay out: the bot's direction keys are the
    // vi keys. perm_invent is ported now (0a5a4a1c9) and may stay.
    tokens = tokens.filter((t) => !/^number_pad|^!travel$/u.test(t) && !(family === 'bonesshk' && t === '!bones'));
    lines = lines.filter((l) => !/number_pad/u.test(l));
    if (!tokens.some((t) => /tutorial/u.test(t))) tokens.unshift('!tutorial');
    tokens.unshift('playmode:debug');
    const rc = `${[charLine(character), `OPTIONS=${tokens.join(',')}`, ...lines].join('\n')}\n`;
    const date = anyDate();
    const base = { style: 'explore', mode: family };
    const segments = [];
    const total = rng.range(700, 1400);
    const ctx = {};
    if (family === 'bonesshk') {
        ctx.bonesLevel = weighted([['minetn', 6], [rng.range(2, 6), 2]]);
        const k0 = Math.round(total * 0.55);
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, ctx) });
    } else if (family === 'luasave' || (family !== 'flipmake' && chance(0.12))) {
        const k0 = Math.round(total * (0.4 + 0.3 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, ctx) });
    } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
    const kinds = (segments[0].modeOpts.probes || []).map((p) => p.name);
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`.replace(/\s+/gu, '_');
    return { id, family, variant, bot: true, continueOnDeath: family !== 'bonesshk', twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant, ...(OMIT_PROBE_KINDS != null && mixed ? [`kinds:${mixKinds.join('+')}`] : []), ...new Set(kinds)].slice(0, 12), dateKind: date.kind, character, botSeed, segments };
}

// Families in turn by weight (deterministic): a smooth weighted round robin.
const out = [];
const start = Number(arg('--start', '1'));
const credit = Object.fromEntries(FAMILIES.map((f) => [f, 0]));
const wsum = FAMILIES.reduce((s, f) => s + (WEIGHTS[f] ?? 1), 0);
for (let i = start; i < start + COUNT; i++) {
    for (const f of FAMILIES) credit[f] += (WEIGHTS[f] ?? 1);
    const f = FAMILIES.reduce((b, x) => (credit[x] > credit[b] ? x : b), FAMILIES[0]);
    credit[f] -= wsum;
    out.push(JSON.stringify(game(i, f), (k, v) => (v instanceof RegExp ? { $re: v.source } : v)));
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
