// Generate batch 14 game specifications for bot/play.mjs (closed-loop play).
// Usage: node gen14.mjs --count 100 --seed 20261115 [--out inputs/games.jsonl] [--start 1] [--prefix g] [--families a,b] [--weights a:2,b:1]
// Assembled by build-gen14d.sh (gen14.mjs + gen14-directed.part.mjs); built by build-gen14.sh from gen10.mjs, gen11-common.part.mjs and gen14-families.part.mjs; edit those.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261115'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Ansel', 'Brigid', 'Corwin', 'Delphine', 'Emrys', 'Fenna', 'Gawain', 'Halvard', 'Isolde', 'Jory', 'Katla', 'Lorcan', 'Maren', 'Niamh', 'Odo', 'Petra', 'Quill', 'Runa', 'Soren', 'Thea', 'Ulric', 'Vesna'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
function sample(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(rng.int(a.length), 1)[0]); return out; }
import { RAW_KEY_FAMILIES, DIRECTED_FAMILIES } from '../bot/directed.mjs';
const FAMILIES14_NEW = [...DIRECTED_FAMILIES];
const KEEP_B13_FILTER = false; // R1 and R2 are fixed on main (a6eec31e0, c217e69a5, f500ecaa4, db5822d2a)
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
const ALL_FAMILIES = ['makemonx', 'dropterr', 'mergex', 'timersx', 'levelx', 'detectx', 'kickx', 'luadesx', 'cfgerr', 'terrainv', 'bonesshk', 'visionx', 'msgtypex', 'utf8x', 'symx', 'endx', 'musicx', 'regexx', 'hilitex', 'perminvx', 'rcsyntax', 'wizcmdx', 'symlive', 'symrc', 'makeuniq', 'flipmake', 'symlive2', 'symrc2', 'luasave', 'symutf', 'farlookx', ...FAMILIES14_NEW];
const SCENARIO_FAMILIES = ['makemonx', 'dropterr', 'mergex', 'timersx', 'levelx', 'detectx', 'kickx', 'luadesx', 'terrainv', 'visionx'];
const FAMILIES = (arg('--families', '') || ALL_FAMILIES.join(',')).split(',');
// raw-keys.mjs runs a game's probes only for families it lists (round 2 lost
// its new families' probes to this).
for (const f of ALL_FAMILIES) if (!RAW_KEY_FAMILIES.has(f)) throw new Error(`raw-keys.mjs RAW_KEY_FAMILIES (with directed.mjs) lacks ${f}`);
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

// ---- batch 14 families (see ../README.md). Each pushes its target to
// Dlvl 5-20 (segOpts sets a deep 'dest' and a raised experience level)
// before the probes run. The comment on each names the C functions.

const DEEP = () => rng.range(5, 20);
const afterLua = () => pick([after14(), after14(), ['keys', [':']], ['keys', [';'], [], [], [pick(['<', '>', '_', 'm', 'o', 'd', 'x']), '.']], ['keys', ['\x14'], [{ re: 'Where do you want to be teleported|To what', keys: ['.'] }], [], [pick(['<', '>', '_', 'm', 'd']), '.']],
    ['wish', 'scroll of magic mapping', 'mm'], ['keys', ['#', ...'wizmakemap', '\n']], ['raw', { k: 'toStairs', b8: true, sym: pick(['<', '>']) }], ['wait', rng.range(5, 15)], ['create', `${rng.range(2, 5)} ${pick(DATA.MONS)}`], ['keys', ['\x04', pick(dirKeys)]]]);
const after14 = () => pick([['keys', ['\x06']], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['wait', rng.range(2, 6)], ['play', rng.range(10, 40)],
    ['keys', ['_', '<', '.']], ['keys', ['_', '>', '.']], ['goDown'], kick(), ['fight', 2], ['keys', ['\x0f']], ['keys', ['<']], ['xcmd', 'overview'], ['keys', ['\x1b']]]);
const xk = (name, ans = []) => ['keys', ['#', ...name, '\n'], ans];

// luaprog: wizcmds.c wiz_load_lua() of whole level programs on ordinary
// levels (01a4af899: nhlua.c load_lua() now runs their des.* calls on the
// current level; 6d9835727 names with a directory part; e77df0883 coder
// freed), then play on what they built.
const LUA_ODD = ['../dat/oracle', 'dat/oracle', './castle', 'oracle.lua', '../oracle', '/oracle', 'castle/', '..', '.', 'nhdat', 'sysconf', 'symbols', 'Oracle', 'MINEFILL', 'dat/../oracle', '../../etc/passwd', 'oracle.lua.lua', 'tut-1.lua'];
const LUA_PROGS = ['soko1-1', 'soko1-2', 'soko2-1', 'soko2-2', 'soko3-1', 'soko3-2', 'soko4-1', 'soko4-2', 'medusa-1', 'medusa-2', 'medusa-3', 'medusa-4', 'tower1', 'tower2', 'tower3', 'themerms',
    'bigrm-1', 'bigrm-2', 'bigrm-3', 'bigrm-5', 'bigrm-7', 'bigrm-9', 'bigrm-11', 'bigrm-12', 'bigrm-13', 'knox', 'juiblex', 'water', 'air', 'earth', 'fire', 'tut-1', 'tut-2', 'oracle', 'minetn-1', 'minetn-2',
    'minetn-3', 'minetn-4', 'minetn-5', 'Wiz-loca', 'Pri-goal', 'Val-goal', 'Kni-goal', 'Ran-loca', 'Sam-fila', 'Hea-fila', 'Cav-goal', 'Bar-loca', 'Val-filb', 'Tou-goal', 'Mon-strt', 'Wiz-strt', 'Val-strt'];
const LUA_ALL_W = Number(arg('--lua-all', '1.5'));
function luaprogProbe() {
    const lua = (n) => xk('wizloadlua', [{ re: 'Load which lua file', keys: line(n) }]);
    // Round 4: rounds 1-3 crashed in makemon() for most programs that make
    // temples, random traps' monsters or mazes (wizard*, valley, minetn-6,
    // minend-*, fakewiz*, baalz, sanctum, astral...); LUA_PROGS weights the
    // programs that did not crash so that the games reach other defects.
    const name = () => weighted([[pick(LUA_PROGS), 8], [pick(DES), LUA_ALL_W], [pick(['nhlib', 'nhcore', 'quest', 'dungeon', 'themerms']), 0.6], [pick(LUA_ODD), 0.4]]);
    const des = () => xk('wizloaddes', [{ re: 'Load which des lua file', keys: line(pick(DES)) }]);
    switch (weighted([['one', 4], ['two', 2], ['mixdes', 1.5], ['make', 1], ['state', 1.5], ['mons', 1.5]])) {
    case 'one': return seq('lua1', [lua(name()), afterLua(), afterLua(), afterLua(), afterLua()]);
    case 'two': return seq('lua2', [lua(name()), afterLua(), lua(name()), afterLua(), afterLua()]);
    case 'mixdes': return seq('luaDes', chance(0.5) ? [des(), after14(), lua(name()), after14()] : [lua(name()), after14(), des(), after14()]);
    case 'make': return seq('luaMake', [lua(name()), after14(), pick([xk('wizmakemap'), xk('wizfliplevel', [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3'])] }])]), after14()]);
    case 'state': { const st = weighted([[[['intrinsic', pick(['levitation', 'blinded', 'hallucinating', 'flying', 'telepat']), rng.range(30, 60)]], 2], [[['create', `tame ${pick(['kitten', 'little dog', 'pony', 'Angel'])}`]], 1.5], [[['create', 'tame saddled pony'], ['ride']], 1], [[['wish', 'cursed scroll of punishment', 'p'], ['use', 'r', 'p']], 1]]); return seq('luaState', [...st, lua(name()), after14(), after14()]); }
    default: return seq('luaMons', [['create', `${rng.range(2, 6)} ${pick(DATA.MONS)}`], ['create', pick(UNIQUES)], lua(name()), ['wait', rng.range(3, 10)], after14()]);
    }
}

// branchsv: dungeon.c mapseen records (recbranch_mapseen(), save_mapseen()
// d09241a21, 56e293f77), #overview and #annotate, branch stairs and
// portals, across several save/restore segments (save.c, restore.c).
const BRANCH_DEST = ['minetn', 'oracle', 'soko1', 'soko4', 'bigrm', 'knox', 'valley', 'medusa', 'castle', 'minend', 'strt', 'rogue', 'fakewiz1', 'juiblex', 'orcus'];
const ANN = ['stash', 'altar here', 'Zoë', 'x', 'shop!', 'my long annotation text that runs on', 'dangerous', ''];
function branchsvProbe(segIdx) {
    const ann = () => xk('annotate', [{ re: 'annotat|What do you want to|call this', keys: line(pick(ANN)) }, { re: 'Replace', keys: [pick(['y', 'n'])] }]);
    const ov = () => pick([['keys', ['\x0f']], xk('overview'), xk('wizwhere')]);
    const stairs = (sym) => [['raw', { k: 'toStairs', b8: true, sym }], ['keys', [sym]], ['wait', 1]];
    switch (weighted([['branch', 4], ['mines', 2.5], ['up', 1.5], ['portal', 1], ['annot', 2], ['tour', 2]])) {
    case 'branch': { const d = pick(BRANCH_DEST); const s = pick(['<', '>']); return seq(`branch:${d}`, [['port', d], ov(), ['keys', ['\x1b']], ...stairs(s), ov(), ['keys', ['\x1b']], ...(chance(0.5) ? stairs(s === '<' ? '>' : '<') : [])]); }
    case 'mines': return seq('minesBranch', [['port', rng.range(2, 4)], ['keys', ['\x06']], ...stairs('>'), ov(), ['keys', ['\x1b']], ...stairs(pick(['<', '>'])), ['play', rng.range(5, 20)]]);
    case 'up': return seq('upBranch', [['port', pick(['minetn', 'soko4', 'soko3', 'oracle', rng.range(2, 6)])], ...stairs('<'), ...stairs('<'), ov(), ['keys', ['\x1b']]]);
    case 'portal': return seq('portalBranch', [['port', pick(['knox', 'strt', rng.range(11, 16)])], ['stepOff'], ['wish', 'magic portal'], ['stepBack'], ['stepOff'], ['wait', 2], ov(), ['keys', ['\x1b']]]);
    case 'annot': return seq('annotate', [ann(), ['port', segIdx ? rng.range(1, 12) : pick(BRANCH_DEST)], ann(), ov(), ['keys', ['\x1b']], xk('wizwhere'), ['keys', ['\x1b']]]);
    default: { const ops = []; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['port', chance(0.5) ? pick(BRANCH_DEST) : rng.range(1, 25)], ['wait', 1]); ops.push(ov(), ['keys', ['\x1b']], ['keys', ['_', '<', '.']]); return seq('tour', ops); }
    }
}

// towerx: dungeon.c In_W_tower() and its callers (mon.c mm_aggression's
// tower test, wizard.c aggravate() and clonewiz, dog.c dog_goal(),
// monmove.c mfndpos() c5012e326 7c740ce99, teleport.c tele/level_tele,
// sp_lev.c fixups f74c68f4d) on the Wizard's Tower levels or levels that
// #wizloaddes builds a tower on.
const TOWER = ['wizard1', 'wizard2', 'wizard3'];
function towerxProbe() {
    const tele = () => ['keys', ['\x14'], [{ re: 'Where do you want to be teleported|To what', keys: ['.'] }], [], [pick(['m', 'o', 'm', '<', '>', '_', 'd']), '.']];
    const aggr = () => pick([['wish', 'cursed potion of invisibility', 'p'], ['create', pick(['shrieker', 'erinys', 'shrieker'])], ['poly', 'shrieker']]);
    const ops = [];
    if (chance(0.65)) ops.push(['port', pick(TOWER)]);
    else ops.push(['port', DEEP()], xk('wizloaddes', [{ re: 'Load which des lua file', keys: line(pick([...TOWER, 'fakewiz1', 'fakewiz2'])) }]));
    if (chance(0.5)) ops.push(tele());
    switch (weighted([['mons', 3], ['aggr', 2.5], ['pets', 2], ['tele', 2], ['rise', 1], ['wiz', 1.5]])) {
    case 'mons': ops.push(['create', `${rng.range(3, 8)} ${pick([...DATA.MONS, ...FIGHT])}`], ['create', pick(UNIQUES)], ['wait', rng.range(5, 20)], ['fight', 2]); break;
    case 'aggr': { const a = aggr(); ops.push(['create', `${rng.range(2, 5)} ${pick(DATA.MONS)}`], a); if (a[0] === 'wish') ops.push(['use', 'q', 'p']); else if (a[0] === 'poly') ops.push(xk('monster')); ops.push(['wait', rng.range(5, 15)]); break; }
    case 'pets': ops.push(['create', `tame ${pick(['kitten', 'little dog', 'Angel', 'pony', 'jackal'])}`], ['create', `tame ${pick(DATA.MONS)}`], ['wait', rng.range(5, 15)], tele(), ['wait', rng.range(5, 15)], pick([['goDown'], ['keys', ['<']], ['port', rng.range(20, 40)]])); break;
    case 'tele': ops.push(['create', pick(FIGHT)], ['wish', pick(['wand of teleportation', 'cursed scroll of teleportation', 'scroll of teleportation', 'wand of digging']), 'w'], ['use', pick(['z', 'r']), 'w', pick(dirKeys)], tele(), ['wait', 3]); break;
    case 'rise': ops.push(['wish', 'cursed potion of gain level', 'g'], ['use', 'q', 'g'], ['wait', 2]); break;
    default: ops.push(['ans', [{ re: 'force .*\\?|instead', keys: ['y'] }]], ['create', 'Wizard of Yendor'], ['wait', rng.range(3, 10)], ['fight', 3]); break;
    }
    ops.push(after14());
    return seq('tower', ops);
}

// minvmake: monster inventory through #wizmakemap and level loads
// (mklev.c/sp_lev.c discard of a level's monsters, steal.c
// extract_from_minvent() b866bf2a6, worn gold dragon mail light
// e4dd9a885, 64cc585fc creation-time armour light), monsters that pick
// up, wear and wield first.
const MINV_MONS = ['soldier', 'sergeant', 'dwarf', 'dwarf lord', 'hill orc', 'Uruk-hai', 'Mordor orc', 'gnome lord', 'gnome king', 'hobbit', 'watchman', 'nymph', 'leprechaun', 'mountain nymph', 'giant',
    'ettin', 'Woodland-elf', 'Grey-elf', 'elf-lord', 'orc shaman', 'kobold lord', 'werewolf', 'ogre', 'minotaur', 'lieutenant', 'captain', 'priest', 'shopkeeper', 'guard', 'tame little dog', 'tame kitten'];
const MINV_ITEMS = ['gold dragon scale mail', 'blessed gold dragon scale mail', 'gold dragon scales', 'lit oil lamp', 'lit brass lantern', 'lit wax candle', 'cockatrice corpse', 'elven mithril-coat', 'dwarvish iron helm',
    'pick-axe', 'dwarvish mattock', 'wand of digging', 'potion of healing', 'scroll of teleportation', 'long sword', 'crystal plate mail', 'shield of reflection', 'amulet of life saving', 'magic lamp', 'Sunsword', '200 gold pieces'];
function minvmakeProbe() {
    const ops = [];
    for (let i = 0; i < rng.range(2, 5); i++) ops.push(['create', `${pick(['', '', 'peaceful ', 'tame '])}${pick(MINV_MONS)}`]);
    for (let i = 0; i < rng.range(1, 3); i++) ops.push(['wish', pick(MINV_ITEMS)], ['dropAny']);
    ops.push(['stepOff'], ['wait', rng.range(4, 15)]);
    if (chance(0.3)) ops.push(['create', pick(['nymph', 'leprechaun', 'monkey'])], ['wait', rng.range(3, 8)]);
    ops.push(pick([xk('wizmakemap'), xk('wizmakemap'), xk('wizloaddes', [{ re: 'Load which des lua file', keys: line(pick(DES)) }]), xk('wizfliplevel', [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2'])] }])]));
    ops.push(after14(), after14());
    return seq('minvMake', ops);
}

// statusopt: botl.c status fields when the status window is rebuilt
// (f2156a63f), status options changed in play (options.c doset():
// statuslines, showexp, time, showscore, hitpointbar, statushilites,
// showvers), hit-point percentages (6d01c8e7d), with fields changing.
const STATUS_OPTS = [['statuslines', ['2', '3']], ['showexp', [null]], ['time', [null]], ['showscore', [null]], ['hitpointbar', [null]], ['statushilites', ['0', '1', '3', '5', '20']], ['showvers', [null]], ['showrace', [null]]];
function statusoptProbe() {
    const opt = () => { const [n, vs] = pick(STATUS_OPTS); return ['opt', n, pick(vs), chance(0.7)]; };
    const change = () => {
        const h = hiliteProbe();
        return h.ops.filter((o) => o[0] !== 'opt');
    };
    switch (weighted([['flip', 4], ['poly', 1.5], ['rogue', 1], ['many', 2]])) {
    case 'flip': return seq('stFlip', [opt(), ...change(), opt(), ['wait', 2]]);
    case 'poly': return seq('stPoly', [opt(), ['poly', pick(['xorn', 'vampire lord', 'grid bug', 'titan', 'newt', 'black dragon', 'master mind flayer'])], ['wait', 3], opt(), ['keys', ['#', ...'monster', '\n']], ['wait', 3]]);
    case 'rogue': return seq('stRogue', [['port', 'rogue'], opt(), ['wait', 3], ['goDown'], opt()]);
    default: return seq('stMany', [opt(), opt(), ...change(), opt(), ['wait', 1], opt()]);
    }
}

// regex2: the glibc regcomp()/regexec() port (db5822d2a) and the
// MSGTYPE=stop fixes (a6eec31e0, c217e69a5): extended and malformed
// patterns, backreferences, bracket and class edge cases, in MSGTYPE,
// MENUCOLOR and AUTOPICKUP_EXCEPTION; Count: lines kept.
const RX2_ODD = ['[]a]', '[^]a]', '[a-]', '[[:alpha:]-z]', '[z-a]', 'a**', '(|a)', 'a||b', '^*', 'x{1}{2}', '[[:foo:]]', 'a{1,2', '[', '(', ')', 'a)', '\\', 'a{,3}', 'a{3,2}', '[[.-.]]', '[[=a=]b]',
    '((a)|b)*\\2', '(a*)*\\1', '(.)(.)\\2\\1', '(([a-z])\\2)+', '^(.+) \\1', '[[:upper:]][[:lower:]]*', '.*[^.]$', 'Count: [0-9]+', 'Count:', '^Count', '(You|It) (hit|miss)(es|s)?', '\\<the\\>', '\\bYou\\B',
    '[^[:space:]]+ [^[:space:]]+', '(a|ab)(c|bcd)(d*)', 'x*y+z?', '.{2,}', '^$', '(^|[^a])You', 'you', 'YOU', '[[:punct:]]{2}', '[\\]]', '[a\\-z]', '\\.\\.\\.', '[[:digit:][:alpha:]]', 'é', '[ÀÉ]', '\\(paren\\)'];
function regex2Lines() {
    const out = [];
    for (let i = 0; i < rng.range(4, 10); i++) {
        const pat = chance(0.5) ? pick(RX2_ODD) : rxPattern();
        switch (weighted([['msgtype', 4], ['menucolor', 3], ['ape', 2.5]])) {
        case 'msgtype': out.push(`MSGTYPE=${pick(['hide', 'stop', 'norep', 'show', 'stop'])} "${pat}"`); break;
        case 'menucolor': out.push(`MENUCOLOR="${pat}"=${pick(RX_COLORS)}`); break;
        default: out.push(`AUTOPICKUP_EXCEPTION="${pick(['<', '>', '<', '>', ''])}${pat}"`); break;
        }
    }
    return out.map((l) => l.replace(/"([^"]*)"/u, (m, x) => `"${x.replace(/"/gu, '')}"`));
}
function regex2Probe() {
    if (chance(0.3)) return seq('rxCount', [['keys', ['n', ...String(rng.range(2, 40)), 's']], ['keys', [...String(rng.range(2, 20)), 'j']], ['create', pick(FIGHT)], ['fight', 2], ['keys', ['\x10']]]);
    return regexxProbe();
}

// deepplay: Dlvl 10-30 play with prayer (pray.c dopray(), fix_worst_trouble,
// angrygods), polymorph (polyself.c), engraving (engrave.c doengrave() with
// wands), shops deep in the dungeon (shk.c), #terrain, fountains, thrones.
const TROUBLE = [['intrinsic', 'hunger', 0], ['wish', 'cursed -2 helmet', 'h'], ['intrinsic', 'stoned', 5], ['intrinsic', 'slimed', 8], ['intrinsic', 'strangled', 4], ['intrinsic', 'ill', 10], ['intrinsic', 'blinded', 30], ['intrinsic', 'wounded legs', 20], ['intrinsic', 'stunned', 15], ['intrinsic', 'confused', 15], ['intrinsic', 'hallucinating', 20], ['wish', 'cursed loadstone']];
const ENGRAVE_WITH = ['-', 'wand of fire', 'wand of lightning', 'wand of digging', 'wand of teleportation', 'wand of cancellation', 'wand of make invisible', 'wand of polymorph', 'wand of slow monster', 'wand of speed monster',
    'wand of sleep', 'wand of striking', 'wand of cold', 'wand of nothing', 'wand of opening', 'wand of locking', 'wand of probing', 'wand of undead turning', 'wand of light', 'wand of secret door detection', 'wand of create monster', 'wand of enlightenment', 'athame', 'dagger', 'magic marker', 'diamond', 'hard gem', 'towel'];
const POLY = ['xorn', 'vampire lord', 'master mind flayer', 'cockatrice', 'red dragon', 'iron golem', 'purple worm', 'nymph', 'giant eel', 'gelatinous cube', 'umber hulk', 'jabberwock', 'dog', 'vampire bat', 'ettin', 'stone golem',
    'water troll', 'lichen', 'leprechaun', 'werewolf', 'hill giant', 'titan', 'mumak', 'quantum mechanic', 'grid bug', 'minotaur', 'ochre jelly', 'shrieker', 'succubus', 'gnome king', 'unicorn', 'black light', 'arch-lich'];
function deepplayProbe() {
    switch (weighted([['pray', 3], ['poly', 3], ['engrave', 3], ['shop', 2], ['feature', 2], ['terrain', 1], ['fight', 1.5]])) {
    case 'pray': { const t = pick(TROUBLE); const ops = [t]; if (t[0] === 'wish' && t[2]) ops.push(['use', 'W', t[2]]); if (chance(0.3)) ops.push(['stepOff'], ['wish', 'altar'], ['stepBack'], ['stepOff']); ops.push(xk('pray', [{ re: 'Are you sure you want to pray', keys: ['y'] }]), ['wait', 3]); if (chance(0.4)) ops.push(xk('pray', [{ re: 'Are you sure you want to pray', keys: ['y'] }]), ['wait', 3]); return seq('pray', ops); }
    case 'poly': { const f = pick(POLY); const ops = [['poly', f], ['wait', rng.range(2, 6)]]; for (let i = 0; i < rng.range(1, 3); i++) ops.push(pick([xk('monster'), ['keys', ['e'], [{ re: 'What do you want to eat|eat it', keys: ['\x1b'] }]], ['create', pick(FIGHT)], ['fight', 2], ['wish', pick(['leather armor', 'helmet', 'ring of conflict', 'amulet of ESP'])], ['keys', ['W'], [{ re: 'What do you want to wear', keys: ['*', '\x1b'] }]], ['goDown'], ['wait', 5]])); if (chance(0.3)) ops.push(['poly', pick(POLY)]); return seq(`poly:${f}`, ops); }
    case 'engrave': { const w = pick(ENGRAVE_WITH); const txt = pick(['Elbereth', 'Elbereth', 'x', 'hello world', 'Closed for inventory', 'ad aerarium']); const ops = []; if (chance(0.3)) ops.push(pick([['intrinsic', 'levitation', 20], ['intrinsic', 'blinded', 20], ['stepOff'], ['create', 'tame kitten']])); if (w === '-') ops.push(['keys', ['E', '-'], [{ re: 'Do you want to add to|What do you want to (?:engrave|write|burn|scrawl)', keys: line(txt) }, { re: 'You write in the dust', keys: [] }]]); else ops.push(['wish', w, 'e'], ['ans', [{ re: 'Do you want to add to', keys: ['n'] }, { re: 'What do you want to (?:engrave|write|burn|scrawl|melt|etch)', keys: line(txt) }, { re: 'zap|direction', keys: ['.'] }]], ['use', 'E', 'e']); ops.push(['keys', [':']], ['create', pick(FIGHT)], ['wait', rng.range(3, 8)]); return seq(`engrave:${w}`, ops); }
    case 'shop': return seq('deepShop', [['raw', { k: 'shopHunt', b9: true, levels: [rng.range(5, 20), rng.range(5, 20), rng.range(5, 20)] }], ['raw', { k: 'shopStay', b8: true, n: rng.range(3, 8), pick: true }], ['keys', ['p'], [{ re: 'Pay|pay', keys: ['y'] }]], ['ext', 'chat', 'mon'], ['dropAny'], ['wait', 2]]);
    case 'feature': { const f = pick(['fountain', 'throne', 'sink', 'altar', 'grave']); const use = { fountain: ['keys', ['q'], [{ re: 'Drink from the fountain', keys: ['y'] }]], throne: xk('sit'), sink: ['keys', ['q'], [{ re: 'Drink from the sink', keys: ['y'] }]], altar: ['keys', ['#', ...'offer', '\n'], [{ re: 'What do you want to (?:sacrifice|offer)', keys: ['\x1b'] }]], grave: xk('pray', [{ re: 'Are you sure you want to pray', keys: ['y'] }]) }[f]; return seq(`feat:${f}`, [['stepOff'], ['wish', f], ['stepBack'], ['stepOff'], use, use, ['wait', 2]]); }
    case 'terrain': return seq('deepTerrain', [['wish', 'scroll of magic mapping', 's'], ['use', 'r', 's'], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps', 'without monsters']) }]], ['keys', ['\x1b']], ['keys', ['_', '>', '.']], ['wait', 2]]);
    default: return seq('deepFight', [['create', `${rng.range(1, 3)} ${pick(DATA.MONS)}`], ['fight', rng.range(3, 6)], ['play', rng.range(15, 40)]]);
    }
}

// longsave: 4-6 short segments that each end in a save (save.c dosave0(),
// savelev(), restore.c dorecover(), getlev()), with level changes,
// timers, pets, light sources, engravings and shops between them.
function longsaveProbe() {
    return pick([deepplayProbe, deepplayProbe, () => SCENARIO.timersx(), () => SCENARIO.levelx(), () => SCENARIO.dropterr(), () => SCENARIO.makemonx(), branchsvProbe])();
}

// census14: note_unported() sites the gap list says C shows something at,
// reachable in debug mode: mount_steed()'s instapetrify (steed.c), a
// scroll of mail (read.c seffect_mail(), mail.c readmail()), quest
// conversations (quest.c), steed polymorph and lava recursion (trap.c).
function census14Probe() {
    switch (weighted([['rideTrice', 3], ['mail', 3], ['quest', 2], ['polyRide', 1.5], ['lava', 1]])) {
    case 'rideTrice': { const ops = []; if (chance(0.3)) ops.push(['intrinsic', 'stone resistance', 0]); ops.push(['create', `tame saddled ${pick(['cockatrice', 'chickatrice', 'cockatrice'])}`], ['ride'], ['wait', 3]); return seq('rideTrice', ops); }
    case 'mail': { const b = pick(['', 'blessed ', 'cursed ', '2 ']); const ops = []; if (chance(0.3)) ops.push(['intrinsic', pick(['confused', 'blinded', 'hallucinating']), 10]); ops.push(['wish', `${b}scroll of mail`, 's'], ['use', 'r', 's'], ['wait', 1]); return seq('mail', ops); }
    case 'quest': return seq('questChat', [['port', 'strt'], ['wait', 2], ['raw', { k: 'toStairs', b8: true, sym: '<' }], ['ext', 'chat', 'mon'], ['wait', 3], ['ext', 'chat', 'mon']]);
    case 'polyRide': return seq('polyRide', [['intrinsic', 'stone resistance', 0], ['create', 'tame saddled cockatrice'], ['ride', 'c'], ['poly', pick(POLY)], ['wait', 2]]);
    default: return seq('lavaWade', [['stepOff'], ['wish', 'lava'], ['intrinsic', 'fire resistance', 0], ['stepBack'], ['stepOff'], ['wait', 2]]);
    }
}


// ---- round 2 families (v1 found nothing in towerx, minvmake, statusopt,
// regex2, deepplay, longsave; the trials found 8-bit getlin input and a
// cursor after hidden messages, and batch 13's recordings an unusual U+
// symbol drawn blank).

// usym: symbols.c parse_sym_line()/load_symset() and the tty's output of
// unusual U+ values in SYMBOLS (noncharacters, surrogates, C1 controls,
// combining and zero-width marks, wide CJK and emoji, right-to-left
// marks), with the map redrawn by ^F, #terrain, travel and farlook.
const ODD_U = ['U+10FFFF', 'U+FFFE', 'U+FFFF', 'U+D800', 'U+DFFF', 'U+0080', 'U+009B', 'U+00AD', 'U+0301', 'U+200B', 'U+202E', 'U+FEFF', 'U+4E00', 'U+FF21', 'U+1F600', 'U+1F4A9', 'U+E000', 'U+F8FF',
    'U+2028', 'U+0085', 'U+00A0', 'U+3000', 'U+0000', 'U+007F', 'U+110000', 'U+1FFFF', 'U+0E3F', 'U+20AC', 'U+00FF', 'U+0100', 'U+FFFD', 'U+2588', 'U+25A0'];
const SYM_NAMES = ['S_room', 'S_corr', 'S_litcorr', 'S_vwall', 'S_hwall', 'S_tlcorn', 'S_trcorn', 'S_blcorn', 'S_brcorn', 'S_ndoor', 'S_vodoor', 'S_hodoor', 'S_vcdoor', 'S_hcdoor', 'S_upstair', 'S_dnstair',
    'S_fountain', 'S_pool', 'S_tree', 'S_darkroom', 'S_stone', 'S_boulder', 'S_altar', 'S_grave', 'S_throne', 'S_sink', 'S_ice', 'S_lava', 'S_water', 'S_cloud', 'S_bars', 'S_engraving', 'S_unexplored',
    'S_coin', 'S_gem', 'S_weapon', 'S_armor', 'S_food', 'S_potion', 'S_dog', 'S_human', 'S_ant', 'S_hero_override', 'S_pet_override', 'S_invisible', 'S_arrow_trap', 'S_web', 'S_vbeam', 'S_hbeam', 'S_digbeam',
    'S_flashbeam', 'S_explode1', 'S_explode5', 'S_ss1', 'S_sw_tl', 'S_poisoncloud', 'S_strange_obj', 'S_golem', 'S_ghost'];
function usymLines() {
    const out = [];
    for (let i = 0; i < rng.range(1, 3); i++) out.push(`SYMBOLS=${Array.from({ length: rng.range(1, 4) }, () => `${pick(SYM_NAMES)}:${chance(0.75) ? pick(ODD_U) : pick(['\\xff', '\\x80', '\\xa0', '\\m-', '\\^?'])}`).join(',')}`);
    if (chance(0.3)) out.push(`ROGUESYMBOLS=${pick(['S_vwall', 'S_room', 'S_corr'])}:${pick(ODD_U)}`);
    return out;
}
function usymProbe() {
    switch (weighted([['map', 3], ['zap', 2], ['look', 2], ['objs', 2], ['set', 1.5]])) {
    case 'map': return seq('usymMap', [['keys', ['\x06']], ['wish', 'scroll of magic mapping', 's'], ['use', 'r', 's'], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]], ['keys', ['\x1b']], ['keys', ['_', pick(['<', '>', '_']), '.']], ['keys', ['\x12']]]);
    case 'zap': return seq('usymZap', [['create', pick(FIGHT)], ['wish', pick(['wand of fire', 'wand of cold', 'wand of lightning', 'wand of digging', 'wand of striking', 'potion of oil', 'wand of sleep']), 'w'], ['use', 'z', 'w', pick(dirKeys)], ['keys', ['\x1b']], ['wait', 2]]);
    case 'look': { const gk = pick(['<', '>', '_', 'm', 'o', 'd', '@', 'x']); return seq('usymLook', [['keys', [';'], [], [], [gk, '.']], ['keys', ['/'], [{ re: 'Specify|What do you want to identify', keys: [pick(['y', '/', ';'])] }], [], [gk, '.']], ['keys', ['\x18']], ['keys', ['\x1b']]]); }
    case 'objs': { const ops = [['stepOff']]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', pick([...DROPS, '20 gold pieces', 'ruby', 'long sword', 'leather armor', 'apple'])], ['dropAny']); ops.push(['create', pick(['jackal', 'gnome lord', 'tame little dog', 'ghost', 'clay golem'])], ['stepBack'], ['wait', 2], ['keys', [':']]); return seq('usymObjs', ops); }
    default: return seq('usymSet', [['opt', 'symset', pick(['Enhanced1', 'DECgraphics', 'plain', 'Default Symbols', 'curses']), chance(0.7)], ['keys', ['\x12']], ['wait', 2]]);
    }
}

// msghide: pline.c msgtype_type() hide, norep and stop rules that match
// every or most messages, with multi-turn commands, counts, fights and
// pickups whose interruption messages they hide (trial t1: the cursor
// after an interrupted counted search).
const CATCH = ['.', '|', '^', '.*', 'You', 'the', '!', 'e', '^[A-Z]', '[.!]$', 'gold|', 'You|The', 'stop|You', 'hit|miss|bite'];
function msghideLines() {
    const out = [];
    for (let i = 0; i < rng.range(1, 3); i++) out.push(`MSGTYPE=${weighted([['hide', 4], ['norep', 2], ['stop', 1.5], ['show', 0.5]])} "${pick(CATCH)}"`);
    return out;
}
function msghideProbe() {
    switch (weighted([['search', 3], ['fight', 3], ['pick', 2], ['travel', 2], ['eat', 1], ['multi', 2]])) {
    case 'search': return seq('hideSearch', [['create', pick(FIGHT)], ['keys', [...String(rng.range(5, 30)), 's']], ['keys', [...String(rng.range(5, 30)), 's']], ['wait', 2]]);
    case 'fight': return seq('hideFight', [['create', `${rng.range(1, 3)} ${pick([...FIGHT, 'soldier ant', 'owlbear', 'floating eye'])}`], ['fight', rng.range(2, 5)], ['keys', ['\x10']], ['keys', ['\x10']]]);
    case 'pick': { const ops = [['stepOff']]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['wish', pick([...STACKS, ...DROPS])], ['dropAny']); ops.push(['keys', [',']], ['keys', [':']], ['stepBack'], ['keys', ['\x10']]); return seq('hidePick', ops); }
    case 'travel': return seq('hideTravel', [['keys', ['\x06']], ['keys', ['_', pick(['<', '>']), '.']], ['create', pick(FIGHT)], ['keys', ['_', pick(['<', '>', '_']), '.']], ['keys', [...String(rng.range(3, 9)), pick(dirKeys)]]]);
    case 'eat': return seq('hideEat', [['wish', pick(['food ration', 'tin', 'lembas wafer', 'cram ration', 'egg'])], ['keys', ['e'], [{ re: 'What do you want to eat|eat it', keys: ['*'] }], [{ re: '.', item: 'ration|tin|wafer|egg' }]], ['create', pick(FIGHT)], ['wait', 5]]);
    default: return seq('hideMulti', [['keys', ['G', pick(dirKeys)]], ['keys', ['n', ...String(rng.range(4, 20)), pick(dirKeys)]], ['create', pick(FIGHT)], ['keys', ['\x10']], ['wait', 3]]);
    }
}

// u8text: 8-bit and UTF-8 bytes typed at getlin() prompts (tty getlin(),
// trial t1: C ignores them, the port shows a Latin-1 character) and into
// other text input: #annotate, #name and #call, engraving, wishes, monster
// names, the fruit option, menu searches and the travel prompt.
// Every key is U+00FF or below: the judge's sessions give each key one byte,
// and the byte its recorder sent for a character above U+00FF is unknown
// (scripts/record-session.mjs keyByte()), so '東', 'Ω' and '€' are gone.
const U8 = ['Zoë', 'ñ', 'Ægir', 'ü', 'é', 'ß', 'ÿ', 'café', 'naïve'];
function u8textProbe() {
    const t = () => pick(U8);
    switch (weighted([['annotate', 2], ['name', 2], ['engrave', 2], ['wish', 1.5], ['genesis', 1], ['fruit', 1.5], ['menu', 1], ['count', 1]])) {
    case 'annotate': return seq('u8annotate', [['keys', ['#', ...'annotate', '\n'], [{ re: 'annotat|What do you want to|call this', keys: line(`x${t()}y`) }, { re: 'Replace', keys: ['y'] }]], ['keys', ['\x0f']], ['keys', ['\x1b']]]);
    case 'name': return seq('u8name', [['create', `tame ${pick(['kitten', 'little dog', 'pony'])}`], ['keys', ['#', ...'name', '\n'], [{ re: 'What do you want to (?:name|call)|Call|name', keys: line(t()) }], [{ re: 'What do you want to name|name', item: 'a monster|particular object|type of an object' }], ['m', '.']], ['keys', ['i']], ['keys', ['\x1b']]]);
    case 'engrave': return seq('u8engrave', [['keys', ['E', '-'], [{ re: 'Do you want to add to', keys: ['n'] }, { re: 'What do you want to (?:engrave|write)', keys: line(`El${t()}bereth`) }]], ['keys', [':']], ['wait', 2]]);
    case 'wish': return seq('u8wish', [['keys', ['\x17'], [{ re: 'For what do you wish', keys: line(pick([`${t()} dagger`, `blessed ${t()}`, `scroll labeled ${t()}`, `potion of ${t()}`])) }]], ['keys', ['\x1b']]]);
    case 'genesis': return seq('u8genesis', [['keys', ['\x07'], [{ re: 'Create what kind of monster', keys: line(pick([`${t()}`, `jackal named ${t()}`, `${t()} jackal`])) }]], ['wait', 1]]);
    case 'fruit': return seq('u8fruit', [['opt', 'fruit', t(), chance(0.7)], ['wish', 'fruit', 'f'], ['keys', ['i']], ['keys', ['\x1b']]]);
    case 'menu': return seq('u8menu', [['wish', pick(STACKS)], ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types', confirm: true }]], ['keys', [':', ...t(), '\n', '\x1b']]]);
    default: return seq('u8count', [['keys', [...t(), 's']], ['keys', ['n', ...t(), 's']], ['wait', 1]]);
    }
}


// ---- round 3 families.
// punish: ball.c with a punished hero (placebc(), unplacebc_core()
// 3e391aabd, drag_ball(), drop_ball(), bc_order()) across level loads,
// flips and remakes, level changes, trap doors, teleports, polymorph,
// engulfing and levitation.
function punishProbe() {
    const flip = () => ['keys', ['#', ...'wizfliplevel', '\n'], [{ re: 'Flip 0=randomly', keys: [pick(['0', '1', '2', '3'])] }]];
    const ops = [['wish', 'cursed scroll of punishment', 'p'], ['use', 'r', 'p'], ['play', rng.range(3, 12)]];
    for (let i = 0; i < rng.range(2, 4); i++) {
        ops.push(pick([
            ['keys', ['#', ...'wizmakemap', '\n']], flip(), xk('wizloadlua', [{ re: 'Load which lua file', keys: line(pick(DES)) }]), xk('wizloaddes', [{ re: 'Load which des lua file', keys: line(pick(DES)) }]),
            ['port', DEEP()], ['goDown'], ['keys', ['<']], ['keys', ['\x14'], [{ re: 'Where do you want to be teleported|To what', keys: ['.'] }], [], [pick(['<', '>', '_', 'm']), '.']],
            ['keys', ['t'], [{ re: 'What do you want to throw', keys: ['*'] }, { re: 'In what direction', keys: [pick(dirKeys)] }], [{ re: '.', item: 'heavy iron ball' }]],
            ['keys', [',']], ['dropAny'], ['jump'], ['poly', pick(['xorn', 'giant', 'newt', 'purple worm', 'vampire bat', 'iron golem', 'fog cloud'])],
            ['intrinsic', 'levitation', rng.range(10, 30)], ['create', pick(['purple worm', 'trapper', 'fire vortex', 'ochre jelly', 'dust vortex'])],
            ['stepOff'], ['wish', pick(['trap door', 'hole', 'pit', 'bear trap', 'web', 'pool', 'lava'])], ['play', rng.range(10, 30)], ['wait', rng.range(3, 10)],
        ]));
    }
    if (chance(0.3)) ops.push(['wish', 'blessed scroll of remove curse', 'r'], ['use', 'r', 'r']);
    ops.push(['play', rng.range(5, 20)]);
    return seq('punish', ops);
}

// usym2: SYMBOLS and ROGUESYMBOLS value syntax (symbols.c parsesymbols(),
// txt2key-like escapes) with and without a symset: \\x, \\m, \\^, octal,
// quoted characters, lowercase u+, short and printable U+ values.
const SYMVAL = ['\\x41', '\\x7e', '\\xff', '\\m-', '\\mA', '\\^A', '\\^?', '\\101', '\\0', '\\033', "'x'", "'\\''", 'u+2500', 'U+25', 'U+0025', 'U+0041', 'U+007E', 'U+0020', 'x', ' ', '"', '\\\\', 'U+2500', 'U+2591', 'U+00B7', 'U+263A'];
function usym2Lines(withSet) {
    const out = [];
    for (let i = 0; i < rng.range(1, 3); i++) out.push(`SYMBOLS=${Array.from({ length: rng.range(1, 4) }, () => `${pick(SYM_NAMES)}:${chance(0.6) ? pick(SYMVAL) : pick(ODD_U)}`).join(',')}`);
    if (chance(0.25)) out.push(`ROGUESYMBOLS=${pick(['S_vwall', 'S_room', 'S_corr', 'S_upstair'])}:${pick(SYMVAL)}`);
    if (!withSet && chance(0.5)) out.length = 1;
    return out;
}

const SCENARIO = { makemonx: makemonScenario, dropterr: dropScenario, mergex: mergeScenario, timersx: timerScenario, levelx: levelScenario, detectx: detectScenario, kickx: kickScenario,
    luadesx: luaScenario, terrainv: terrainScenario, visionx: visionScenario,
    cfgerr: () => SCENARIO[pick(['mergex', 'detectx', 'kickx', 'visionx', 'makemonx'])](), bonesshk: () => SCENARIO.makemonx(),
    msgtypex: msgtypeProbe, utf8x: utf8Probe, symx: symProbe, endx: endProbe, musicx: musicProbe, regexx: regexxProbe, hilitex: hiliteProbe, perminvx: perminvProbe, rcsyntax: rcsyntaxProbe, wizcmdx: wizcmdProbe, symlive: symliveProbe, symrc: symProbe, makeuniq: makeuniqProbe, flipmake: flipmakeProbe, symlive2: symlive2Probe, symrc2: symrc2Probe, luasave: luasaveProbe, symutf: symutfProbe, farlookx: farlookProbe,
    luaprog: luaprogProbe, branchsv: branchsvProbe, towerx: towerxProbe, minvmake: minvmakeProbe, statusopt: statusoptProbe, regex2: regex2Probe, deepplay: deepplayProbe, longsave: longsaveProbe, census14: census14Probe, usym: usymProbe, msghide: msghideProbe, u8text: u8textProbe, punish: punishProbe };
const PROBES = { makemonx: [6, 9], dropterr: [5, 8], mergex: [6, 9], timersx: [3, 5], levelx: [4, 7], detectx: [6, 9], kickx: [6, 10], luadesx: [4, 7], cfgerr: [5, 8], terrainv: [5, 8], bonesshk: [0, 0], visionx: [5, 8], msgtypex: [7, 11], utf8x: [6, 9], symx: [6, 9], endx: [1, 1], musicx: [5, 8], regexx: [6, 9], hilitex: [6, 9], perminvx: [6, 9], rcsyntax: [5, 8], wizcmdx: [7, 11], symlive: [5, 8], symrc: [6, 9], makeuniq: [6, 10], flipmake: [3, 6], symlive2: [5, 8], symrc2: [6, 9], luasave: [3, 5], symutf: [6, 9], farlookx: [4, 7],
    luaprog: [3, 5], branchsv: [3, 5], towerx: [2, 4], minvmake: [2, 4], statusopt: [5, 8], regex2: [6, 9], deepplay: [5, 8], longsave: [2, 3], census14: [3, 5], usym: [5, 8], msghide: [5, 8], u8text: [4, 7], punish: [2, 3] };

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
    if (!KEEP_B13_FILTER) return false;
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

// ---- batch 14 directed families (see ../README.md, "Coverage"). Each aims
// at C functions that none of the 4,485 games in the coverage map
// (.cache/lead/cov/map) executed, at Dlvl 5-20 with debug-mode set-up.
// DIRECTED[family] = { targets: ['file.c:function', ...], dest(): level }.
// CUR is the character of the game being generated (game() sets it).
let CUR = null;
const DIRECTED = {};
const dx = (name, ans = []) => ['keys', ['#', ...name, '\n'], ans];
const yes = (re) => ({ re, keys: ['y'] });
const ALIGNS = ['lawful', 'neutral', 'chaotic'];
const myAltar = () => `${CUR.align} altar`;
const otherAltar = () => `${pick(ALIGNS.filter((a) => a !== CUR.align))} altar`;
const W = (t, tag) => ['wish', t, tag];
const U = (k, tag, dir) => ['use', k, tag, dir];
const U2 = (k, tag, tag2, dir) => ['raw', { k: 'use', key: k, tag, tag2, dir }];
const DIP = (obj, pot, ans = []) => [...(ans.length ? [['ans', ans]] : []), ['raw', { k: 'ext', name: 'dip', tag: obj, tag2: pot }]];
const DROP = (tag) => ['use', 'd', tag];
const ANS = (...a) => ['ans', a];
const BREAK = { re: 'really sure|Really', keys: ['y'] };
const MON = (t) => ['create', t];
const XM = () => dx('monster');
const terrainAhead = (t) => [['stepOff'], W(t), ['stepBack']];
const zapAt = (wand, dir, tag = 'zw') => [W(wand, tag), U('z', tag, dir)];
// The role's own monster: wizard-mode #polyself into it returns a
// polymorphed hero to normal form (polyself.c polyself(), u.umonster).
const roleMon = () => ({ Caveman: CUR.gender === 'female' ? 'cavewoman' : 'caveman', Priest: CUR.gender === 'female' ? 'priestess' : 'priest' }[CUR.role] || CUR.role.toLowerCase());
function directed(name, targets, probe, probes, dest) {
    DIRECTED[name] = { targets, dest };
    // A probe that polymorphs the hero ends by returning to normal form, so
    // later probes can apply tools and wear armour.
    SCENARIO[name] = () => { const p = probe(); if (p.ops.some((o) => o[0] === 'poly')) p.ops.push(['poly', roleMon()]); return p; };
    PROBES[name] = probes;
}

// ---- directed families A: wands, potions, scrolls, eating (zap.c,
// potion.c, read.c, write.c, do.c, fountain.c, eat.c, spell.c, apply.c).
// #wizintrinsic names are timeout.c propertynames[] (matched exactly).
const CALL_ESC = { re: '^Call |What do you want to (?:call|name)', keys: ['\x1b'] };

// wandx: zap.c bhitm(), bhito(), zap_updown(), revive(), create_polymon(),
// zapyourself(), cancel_item(), zap_over_floor(), bhit(), spell.c
// tport_spell(), apply.c do_break_wand().
const MIMIC_WANDS = ['wand of striking', 'wand of slow monster', 'wand of speed monster', 'wand of teleportation', 'wand of make invisible', 'wand of cancellation', 'wand of locking', 'wand of opening', 'wand of probing', 'wand of polymorph'];
const BREAK_WANDS = ['wand of light', 'wand of sleep', 'wand of striking (0:0)', 'wand of fire (0:1)', 'wand of cold (0:1)', 'wand of death (0:1)', 'wand of undead turning (0:1)', 'wand of digging', 'wand of opening', 'wand of magic missile (0:1)', 'wand of lightning (0:1)', 'wand of create monster', 'wand of teleportation (0:1)'];
function wandxProbe() {
    switch (weighted([['mimic', 3], ['undead', 1.5], ['misc', 2], ['break', 3], ['self', 3], ['updown', 2.5], ['revive', 2], ['polymon', 2], ['cancel', 2], ['bhito', 3], ['floor', 2.5], ['web', 1.5], ['tport', 1.5]])) {
    case 'mimic': { const ops = [MON(`${rng.range(2, 4)} small mimics`), W(pick(MIMIC_WANDS), 'w')]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(U('z', 'w', 'rand')); return seq('zapMimic', ops); }
    case 'undead': return seq('undeadTurn', [MON(pick(['human zombie', 'kobold mummy', 'ghoul', 'gnome zombie', 'vampire bat'])), ...zapAt('wand of undead turning', 'mon'), U('z', 'zw', 'mon')]);
    case 'misc': { const [m, w] = pick([['jackal', 'wand of nothing'], ['saddled pony', 'wand of opening'], ['baby gray dragon', 'wand of polymorph'], ['newt', 'wand of polymorph'], ['gnome lord', 'wand of cancellation'], ['stone golem', 'wand of striking']]); return seq(`zapMon:${w}`, [MON(m), ...zapAt(w, 'mon'), U('z', 'zw', 'mon')]); }
    case 'break': { const ops = [MON(pick(['jackal', 'gremlin', 'hill orc', 'newt']))]; if (chance(0.3)) ops.push(W('2 newt corpses', 'c'), DROP('c')); ops.push(W(pick(BREAK_WANDS), 'b'), ANS(BREAK), U('a', 'b')); return seq('breakWand', ops); }
    case 'self': {
        switch (weighted([['inv', 2], ['shock', 1], ['cold', 1], ['mm', 1], ['death', 1], ['punish', 1.5], ['sleep', 1]])) {
        case 'inv': return seq('zapSelfInvis', [...(chance(0.5) ? [W('mummy wrapping', 'm'), U('W', 'm')] : []), ...zapAt('wand of make invisible', '.')]);
        case 'shock': return seq('zapSelfShock', [['intrinsic', 'shock resistance', 50], ...zapAt('wand of lightning', '.')]);
        case 'cold': return seq('zapSelfCold', [['intrinsic', 'cold resistance', 50], ...zapAt('wand of cold', '.')]);
        case 'mm': return seq('zapSelfMM', [chance(0.5) ? ['intrinsic', 'magic resistance', 50] : ['wait', 1], ...zapAt('wand of magic missile', '.')]);
        case 'death': return seq('zapSelfDeath', [['poly', pick(['human zombie', 'lich', 'ghoul'])], ...zapAt('wand of death', '.')]);
        case 'sleep': return seq('zapSelfSleep', [['intrinsic', 'sleep resistance', 50], ...zapAt(pick(['wand of sleep', 'wand of striking', 'wand of slow monster', 'wand of speed monster']), '.')]);
        default: return seq('zapSelfPunish', [W('uncursed scroll of punishment', 'p'), U('r', 'p'), ...zapAt('wand of opening', pick(['.', '>']))]);
        }
    }
    case 'updown': {
        switch (weighted([['probe', 1], ['hole', 1.5], ['trapdoor', 1], ['stf', 1]])) {
        case 'probe': return seq('zapUp', [W('3 rocks', 'r'), DROP('r'), ...zapAt('wand of probing', pick(['<', '>']))]);
        case 'hole': return seq('lockHole', [W(pick(['hole', 'trap door'])), ...zapAt(pick(['wand of locking', 'wand of locking', 'wand of opening']), '>')]);
        case 'trapdoor': return seq('strikeTrapdoor', [W('trap door'), ...zapAt('wand of striking', '>')]);
        default: return seq('digDown', [...zapAt(pick(['wand of digging', 'wand of striking', 'wand of locking', 'wand of opening', 'wand of cold', 'wand of fire']), pick(['<', '>']))]);
        }
    }
    case 'revive': return seq('revive', [W(pick(['2 newt corpses', 'small mimic corpse', 'guard corpse', 'troll corpse', 'jackal corpse', 'gnome lord corpse']), 'c'), DROP('c'), ...zapAt('wand of undead turning', '>')]);
    case 'polymon': return seq('createPolymon', [W(pick(['200 cursed rocks', '200 cursed meatballs', '200 cursed elven arrows', '200 cursed worthless pieces of white glass', '100 cursed scrolls of blank paper', '200 cursed apples', '200 cursed silver arrows', '60 cursed rubies']), 'h'), DROP('h'), ...zapAt('wand of polymorph', '>')]);
    case 'cancel': {
        const ops = [];
        for (const r of sample(['+3 ring of gain strength', '+3 ring of gain constitution', '+3 ring of adornment', '+3 ring of increase damage', '+2 ring of protection', '+3 ring of increase accuracy'], 2)) ops.push(W(r, `r${ops.length}`), ANS({ re: 'ring-finger|Which ring', keys: [pick(['r', 'l'])] }), U('P', `r${ops.length}`));
        ops.push(W(pick(['+2 gauntlets of dexterity', '+2 helm of brilliance']), 'a'), U('W', 'a'), W('troll corpse'), ...zapAt('wand of cancellation', '.'));
        return seq('cancelSelf', ops);
    }
    case 'bhito': {
        switch (weighted([['probe', 1], ['slow', 1], ['box', 1], ['egg', 1], ['statue', 1]])) {
        case 'probe': return seq('probePile', [W('tin', 't'), DROP('t'), W('egg', 'e'), DROP('e'), ...zapAt('wand of probing', '>')]);
        case 'slow': return seq('slowObj', [W(pick(['dagger', 'apple', 'boulder']), 'o'), DROP('o'), ...zapAt(pick(['wand of slow monster', 'wand of speed monster', 'wand of make invisible', 'wand of cancellation']), '>')]);
        case 'box': return seq('polyBox', [W(pick(['large box', 'chest', 'sack', 'ice box']), 'o'), DROP('o'), ...zapAt('wand of polymorph', '>')]);
        case 'egg': return seq('turnEgg', [W(pick(['egg', 'cockatrice egg', '3 eggs']), 'o'), DROP('o'), ...zapAt(pick(['wand of undead turning', 'wand of polymorph', 'wand of striking']), '>')]);
        default: return seq('shatterStatue', [['intrinsic', 'hallucinating', 50], W('statue of a newt', 'o'), DROP('o'), ...zapAt(pick(['wand of striking', 'wand of polymorph', 'wand of teleportation']), '>')]);
        }
    }
    case 'floor': {
        const [t, w] = pick([['web', 'wand of fire'], ['pool', 'wand of fire'], ['pool', 'wand of cold'], ['wall of water', 'wand of cold'], ['iron bars', 'wand of lightning'], ['iron bars', 'wand of digging'], ['tree', 'wand of fire'], ['ice', 'wand of fire'], ['lava', 'wand of cold'], ['moat', 'wand of fire']]);
        const ops = [...terrainAhead(t)];
        if (chance(0.3)) ops.push(['intrinsic', 'deafness', 30]);
        ops.push(...zapAt(w, 'fwd'));
        return seq(`zapFloor:${t}`, ops);
    }
    case 'web': { const ops = [...terrainAhead('web'), W('10 daggers', 'd')]; for (let i = 0; i < 4; i++) ops.push(U('t', 'd', 'fwd')); return seq('throwWeb', ops); }
    default: return seq('tportSpell', [['keys', ['m', '\x14', pick(['s', 'n', 't'])], [{ re: 'Override', keys: ['y'] }], [], [pick(dirKeys), pick(dirKeys)]], ['wait', 1]]);
    }
}
directed('wandx', ['zap.c:bhitm', 'zap.c:bhito', 'zap.c:zap_updown', 'zap.c:revive', 'zap.c:create_polymon', 'zap.c:zapyourself', 'zap.c:cancel_item', 'zap.c:zap_over_floor', 'zap.c:bhit', 'spell.c:tport_spell', 'apply.c:do_break_wand', 'zap.c:poly_obj', 'zap.c:stone_to_flesh_obj'], wandxProbe, [5, 8]);

// alchemy: potion.c potion_dip(), mixtype(), potionhit(), zap.c
// poly_obj() by dipping, do.c dosinkring(), fountain.c dipsink(),
// dipfountain() (Excalibur).
const DIP_PAIRS = [['long sword', 'potion of oil'], ['rusty long sword', 'potion of oil'], ['dagger', 'cursed potion of oil'], ['+0 magic lamp', 'potion of oil'], ['oil lamp', 'potion of oil'], ['lit oil lamp', 'potion of oil'],
    ['5 orcish arrows', 'potion of sickness'], ['5 poisoned orcish arrows', 'potion of healing'], ['lichen corpse', 'potion of acid'], ['iron chain', 'potion of polymorph'], ['5 diluted potions of healing', 'potion of speed'],
    ['10 potions of fruit juice', 'potion of booze'], ['unicorn horn', '2 potions of confusion'], ['tin opener', 'potion of polymorph'], ['wand of light', 'potion of polymorph'], ['spellbook of light', 'potion of polymorph'],
    ['potion of oil', 'potion of polymorph'], ['+1 egg', 'potion of polymorph'], ['crocodile corpse', 'potion of polymorph'], ['10 poisoned orcish arrows', 'potion of polymorph'], ['trapped large box', 'potion of polymorph'],
    ['amulet of ESP', 'potion of polymorph'], ['scroll of light', 'potion of water'], ['cursed scroll of light', 'blessed potion of water'], ['long sword', 'potion of water'], ['blessed long sword', 'cursed potion of water']];
const MIX_PAIRS = [['potion of confusion', 'potion of gain level'], ['potion of healing', 'potion of gain level'], ['potion of extra healing', 'potion of gain energy'], ['potion of full healing', 'potion of gain level'],
    ['potion of fruit juice', 'potion of gain energy'], ['potion of booze', 'potion of gain level'], ['potion of water', 'potion of gain level'], ['potion of sickness', 'potion of fruit juice'], ['potion of enlightenment', 'potion of fruit juice'],
    ['potion of gain level', 'potion of fruit juice'], ['potion of levitation', 'potion of enlightenment'], ['potion of booze', 'potion of enlightenment'], ['potion of hallucination', 'potion of healing'], ['amethyst', 'potion of healing'],
    ['potion of blindness', 'potion of healing'], ['potion of speed', 'potion of booze'], ['potion of see invisible', 'potion of fruit juice']];
const SINK_RINGS = ['ring of slow digestion', 'ring of poison resistance', 'ring of aggravate monster', 'ring of shock resistance', 'ring of conflict', 'ring of sustain ability', '+2 ring of gain strength', '-2 ring of gain strength',
    '+1 ring of gain constitution', '+1 ring of increase accuracy', '+1 ring of increase damage', '+1 ring of adornment', 'ring of regeneration', 'ring of invisibility', 'ring of free action', 'ring of see invisible', 'ring of stealth',
    'ring of fire resistance', 'ring of cold resistance', 'ring of protection from shape changers', '+1 ring of protection', 'ring of warning', 'ring of teleport control', 'ring of polymorph control', 'ring of hunger', 'ring of searching', 'ring of levitation', 'ring of teleportation'];
const HIT_PAIRS = [['jackal', 'potion of full healing'], ['Pestilence', 'potion of healing'], ['newt', 'potion of sickness'], ['soldier ant', 'potion of sickness'], ['jackal', 'potion of invisibility'], ['jackal', 'cursed potion of invisibility'],
    ['gnome lord', 'potion of speed'], ['newt', 'potion of polymorph'], ['human zombie', 'blessed potion of water'], ['werejackal', 'blessed potion of water'], ['human zombie', 'cursed potion of water'], ['werejackal', 'cursed potion of water'],
    ['gremlin', 'potion of water'], ['iron golem', 'potion of water'], ['newt', 'potion of acid'], ['saddled pony', 'blessed potion of water'], ['saddled pony', 'potion of polymorph'], ['hill orc', 'potion of blindness'],
    ['hill orc', 'potion of hallucination'], ['hill orc', 'potion of sleeping'], ['hill orc', 'potion of paralysis'], ['hill orc', 'potion of confusion'], ['hill orc', 'potion of oil'], ['hill orc', 'potion of restore ability']];
function alchemyProbe() {
    switch (weighted([['dip', 4], ['mix', 3], ['sinkRing', 3], ['dipSink', 2], ['excal', 1.5], ['hit', 3], ['up', 1]])) {
    case 'dip': { const [o, p] = pick(DIP_PAIRS); return seq(`dip:${o}`, [W(o, 'o'), W(p, 'p'), ...DIP('o', 'p', [CALL_ESC]), ...(chance(0.4) ? DIP('o', 'p') : [])]); }
    case 'mix': { const [o, p] = pick(MIX_PAIRS); return seq(`mix:${o}`, [W(o, 'o'), W(p, 'p'), ...DIP('o', 'p', [CALL_ESC])]); }
    case 'sinkRing': {
        const ops = [W('sink'), ANS(CALL_ESC, CALL_ESC)];
        if (chance(0.25)) ops.push(['intrinsic', 'blinded', 15]);
        for (const r of sample(SINK_RINGS, rng.range(3, 6))) ops.push(W(r, 'r'), DROP('r'));
        if (chance(0.25)) ops.push(W('ring of polymorph', 'r'), DROP('r'));
        return seq('sinkRing', ops);
    }
    case 'dipSink': { const ops = [W('sink')]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(W(pick(['potion of oil', 'potion of acid', 'potion of object detection', 'potion of gain level', 'potion of gain energy', 'potion of monster detection', 'potion of fruit juice', 'potion of water', 'potion of booze', 'potion of sleeping', 'potion of hallucination']), 'p'), ANS({ re: 'into the sink', keys: ['y'] }), ['raw', { k: 'ext', name: 'dip', tag: 'p' }]); return seq('dipSink', ops); }
    case 'excal': { const ops = [W('fountain'), W('long sword', 's')]; for (let i = 0; i < rng.range(6, 12); i++) ops.push(ANS({ re: 'into the fountain', keys: ['y'] }), ['raw', { k: 'ext', name: 'dip', tag: 's' }]); return seq('excalibur', ops); }
    case 'hit': { const [m, p] = pick(HIT_PAIRS); return seq(`potionHit:${p}`, [MON(m), W(`3 ${p.replace(/^(blessed |cursed )?potion/u, '$1potions')}`, 'p'), U('t', 'p', 'mon'), U('t', 'p', 'mon'), U('t', 'p', 'mon')]); }
    default: { const p = pick(['potions of polymorph', 'potions of sleeping', 'potions of acid', 'potions of blindness']); const ops = [W(`5 ${p}`, 'p')]; for (let i = 0; i < 4; i++) ops.push(U('t', 'p', '<')); return seq('potionUp', ops); }
    }
}
directed('alchemy', ['potion.c:potion_dip', 'potion.c:mixtype', 'potion.c:potionhit', 'zap.c:poly_obj', 'do.c:dosinkring', 'fountain.c:dipsink', 'fountain.c:dipfountain'], alchemyProbe, [5, 8]);

// readx: read.c recharge(), seffect_enchant_armor(), doread(),
// do_genocide(), write.c dowrite().
const CHARGE = [['uncursed', 'wand of striking (0:-1)'], ['uncursed', 'wand of wishing (0:0)'], ['uncursed', '+6 ring of protection'], ['cursed', '+0 ring of adornment'], ['cursed', 'Bell of Opening'], ['blessed', 'Bell of Opening'],
    ['cursed', 'magic marker'], ['uncursed', 'magic marker (0:50)'], ['blessed', 'expensive camera (0:0)'], ['uncursed', 'expensive camera (0:95)'], ['blessed', 'expensive camera (0:99)'], ['cursed', 'lit brass lantern'], ['uncursed', 'brass lantern'],
    ['uncursed', 'crystal ball (0:-1)'], ['cursed', 'crystal ball'], ['blessed', 'crystal ball'], ['uncursed', 'crystal ball'], ['cursed', 'horn of plenty'], ['blessed', 'horn of plenty'], ['uncursed', 'bag of tricks (0:49)'],
    ['cursed', 'magic flute'], ['blessed', 'magic harp'], ['uncursed', 'frost horn'], ['blessed', 'fire horn'], ['cursed', 'drum of earthquake'], ['uncursed', 'dagger'], ['blessed', 'oil lamp'], ['uncursed', 'magic lamp'], ['cursed', 'wand of digging']];
const ENCH = [['+5 elven leather helm', 'blessed'], ['+5 helmet', 'uncursed'], ['+3 cloak of protection', 'uncursed'], ['-90 orcish helm', 'blessed'], ['gray dragon scales', 'uncursed'], ['gray dragon scales', 'blessed'], ['cursed gray dragon scales', 'uncursed'],
    ['very rusty helmet', 'uncursed', 'confused'], ['rustproof helmet', 'cursed', 'confused'], ['helmet', 'uncursed', 'confused+blind'], ['+7 leather gloves', 'blessed'], ['silver dragon scale mail', 'blessed']];
const READS = ['Orb of Fate', 'candy bar', '+0 candy bar', 'can of grease', 'T-shirt', 'Hawaiian shirt', 'magic marker', 'credit card', 'novel', 'cornuthaum', 'alchemy smock', 'fortune cookie', 'tin', 'leather apron'];
const WRITE = [['scroll', 'blank paper'], ['scroll', 'scroll of enchant armour'], ['scroll', 'ZELGO MER'], ['spellbook', 'spellbook of novel'], ['spellbook', 'novel'], ['spellbook', 'Book of the Dead'], ['spellbook', 'parchment'], ['spellbook', 'dig'],
    ['scroll', 'enchant weapon'], ['scroll', 'mail'], ['scroll', 'amnesia'], ['spellbook', 'force bolt'], ['scroll', 'genocide']];
function readxProbe() {
    switch (weighted([['charge', 4], ['ench', 3], ['read', 2.5], ['geno', 2], ['cgeno', 1], ['write', 3]])) {
    case 'charge': { const [b, it] = pick(CHARGE); return seq(`charge:${it}`, [W(it, 'i'), ...(/ring of protection/u.test(it) ? [ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U('P', 'i')] : []), W(`${b} scroll of charging`, 's'), U2('r', 's', 'i')]); }
    case 'ench': { const [a, b, st = ''] = pick(ENCH); const ops = []; if (/confused/u.test(st)) ops.push(['intrinsic', 'confused', 20]); ops.push(W(a, 'a'), U('W', 'a'), W(`${b} scroll of enchant armor`, 's')); if (/blind/u.test(st)) ops.push(['intrinsic', 'blinded', 20]); ops.push(U('r', 's')); return seq(`ench:${a}`, ops); }
    case 'read': { const it = pick(READS); const ops = []; if (chance(0.35)) ops.push(['intrinsic', 'blinded', 20]); if (chance(0.2)) ops.push(['intrinsic', 'confused', 20], ['intrinsic', 'hallucinating', 20]); ops.push(W(it, 'x')); if (/shirt|smock|apron/u.test(it) && chance(0.5)) ops.push(U('W', 'x')); ops.push(U('r', 'x')); if (chance(0.3)) ops.push(['keys', ['r', '$']]); return seq(`read:${it}`, ops); }
    case 'geno': {
        const ans = []; for (const t of sample(['?', 'Juiblex', 'nurse', 'yellow light', 'newt', 'gnome lord', 'Wizard of Yendor', 'foo', CUR.role.toLowerCase(), CUR.race === 'human' ? 'human' : CUR.race], rng.range(2, 3))) ans.push({ re: 'want to genocide', keys: line(t) });
        const ops = []; if (chance(0.3)) ops.push(['poly', pick(['newt', 'vampire bat', 'nurse'])]); if (chance(0.25)) ops.push(['intrinsic', 'hallucinating', 20]);
        ops.push(W('uncursed scroll of genocide', 'g'), ANS(...ans, { re: 'Die\\?', keys: ['n'] }), U('r', 'g'));
        return seq('genocide', ops);
    }
    case 'cgeno': return seq('cursedGeno', [W(pick(['cursed scroll of genocide', 'blessed scroll of genocide']), 'g'), ANS(...Array.from({ length: 3 }, () => ({ re: 'want to genocide|What class', keys: line(pick(['none', 'Nazgul', 'Nazgul', '', ';', 'L', 'x', 'nothing'])) }))), U('r', 'g')]);
    default: {
        const [kind, what] = pick(WRITE);
        return seq(`write:${what}`, [W(pick(['magic marker (0:99)', 'magic marker (0:99)', 'magic marker (0:1)', 'magic marker (0:8)']), 'm'), W(kind === 'scroll' ? pick(['scroll of blank paper', 'scroll of blank paper', 'scroll of light']) : 'spellbook of blank paper', 'p'),
            ...(chance(0.25) ? [['intrinsic', 'blinded', 15]] : []), ANS({ re: 'What type of (?:scroll|spellbook)', keys: line(what) }), U2('a', 'm', 'p')]);
    }
    }
}
directed('readx', ['read.c:recharge', 'read.c:seffect_enchant_armor', 'read.c:doread', 'read.c:do_genocide', 'write.c:dowrite'], readxProbe, [5, 8]);

// eatx: eat.c eataccessory(), cpostfx(), givit(), eat_brains(),
// edibility_prompts(), doeat(), floorfood().
const EAT_ACC = ['ring of see invisible', 'ring of invisibility', 'ring of protection from shape changers', 'ring of levitation', '+2 ring of adornment', '+2 ring of gain strength', '+2 ring of gain constitution', '+2 ring of increase accuracy',
    '+2 ring of increase damage', 'ring of free action', 'ring of sustain ability', 'ring of stealth', 'ring of warning', 'ring of slow digestion', 'amulet of change', 'amulet of strangulation', 'amulet of restful sleep', 'amulet of life saving',
    'amulet of flying', 'amulet of reflection', 'amulet of ESP', 'ring of fire resistance', 'ring of searching', 'ring of hunger'];
const CORPSES = ['stalker corpse', 'giant bat corpse', 'quantum mechanic corpse', 'disenchanter corpse', 'mind flayer corpse', 'human werewolf corpse', 'nurse corpse', 'giant mimic corpse', 'lizard corpse', 'hill giant corpse',
    'Elvenking corpse', 'winter wolf corpse', 'electric eel corpse', 'tengu corpse', 'floating eye corpse', 'tin of Famine meat', 'yellow light corpse', 'violet fungus corpse', 'chameleon corpse', 'wraith corpse', 'newt corpse', 'bat corpse'];
const EDIBLE = ['glob of green slime', 'cursed newt corpse', 'newt corpse', 'kobold corpse', 'cursed apple', 'acid blob corpse', 'cream pie', 'lichen corpse', 'cockatrice egg', 'egg', 'tin', 'fortune cookie'];
function eatxProbe() {
    switch (weighted([['xorn', 4], ['corpse', 4], ['edible', 3], ['floor', 2], ['brains', 1.5], ['misc', 1.5]])) {
    case 'xorn': { const ops = [['poly', pick(['xorn', 'xorn', 'rust monster', 'rock mole'])]]; for (const r of sample(EAT_ACC, rng.range(3, 5))) ops.push(W(r, 'r'), ANS({ re: 'Continue eating|eat it', keys: ['y'] }), U('e', 'r')); return seq('eatAcc', ops); }
    case 'corpse': { const c = pick(CORPSES); const ops = []; if (/lizard/u.test(c)) ops.push(['intrinsic', 'stunned', 20], ['intrinsic', 'confused', 20]); if (/floating eye/u.test(c)) ops.push(['intrinsic', 'blinded', 20]); if (/mimic/u.test(c) && chance(0.4)) ops.push(['create', 'saddled tame pony'], ['ride']); ops.push(W(c, 'c'), ANS({ re: 'Continue eating', keys: ['y'] }, { re: 'Eat it\\?', keys: ['y'] }, { re: 'Die\\?', keys: ['n'] }), U('e', 'c')); return seq(`eat:${c}`, ops); }
    case 'edible': { const it = pick(EDIBLE); const ops = [W(it, 'x')]; if (/cursed newt|^newt/u.test(it)) ops.push(['wait', rng.range(35, 45)]); ops.push(W('blessed scroll of food detection', 'f'), U('r', 'f'), ANS({ re: 'Eat it anyway|Eat .*\\?|eat it', keys: [pick(['n', 'n', 'y'])] }), U('e', 'x')); return seq(`edible:${it}`, ops); }
    case 'floor': { const t = pick(['trapped bear trap', 'iron bars', 'trapped land mine']); return seq(`floorEat:${t}`, [['poly', pick(['xorn', 'rust monster'])], W(t), ['keys', ['e'], [{ re: 'eat it|Eat it', keys: [pick(['y', 'n', 'q'])] }, { re: 'There is', keys: ['n'] }]], ['wait', 1]]); }
    case 'brains': return seq('mindflayer', [['poly', 'mind flayer'], MON(pick(['ghost', 'jackal', 'gnome lord', 'hill orc', 'human zombie'])), ANS({ re: 'Die\\?', keys: ['n'] }), ['fight', 5]]);
    default: return pick([seq('strangledEat', [['intrinsic', 'strangling', 3], ['keys', ['e'], [{ re: 'Die\\?', keys: ['n'] }]], ['wait', 4]]), seq('eatRustproof', [['poly', 'rust monster'], W('2 rustproof daggers', 'd'), ANS({ re: 'Eat it|eat it|Continue', keys: ['y'] }), U('e', 'd')]), seq('pyroEgg', [W('pyrolisk egg', 'e'), U('e', 'e')])]);
    }
}
directed('eatx', ['eat.c:eataccessory', 'eat.c:cpostfx', 'eat.c:givit', 'eat.c:eat_brains', 'eat.c:edibility_prompts', 'eat.c:doeat', 'eat.c:floorfood'], eatxProbe, [5, 8]);

// ---- directed families B: the polymorphed hero's abilities, monster
// attacks on the hero, the invocation (uhitm.c, polyself.c, hack.c,
// explode.c, mhitu.c, minion.c, muse.c, mklev.c, spell.c, mkroom.c, sp_lev.c).

// polyab: uhitm.c gulpum(), hmonas(), steal_it(), mhitm_ad_heal(),
// mhitm_ad_sedu(), polyself.c dospinweb(), dohide(), dogaze(), polyself(),
// polymon(), armor_to_dragon(), hack.c still_chewing().
const WEB_TRAPS = ['pit', 'squeaky board', 'teleportation trap', 'web', 'hole', 'trap door', 'rolling boulder trap', 'arrow trap', 'dart trap', 'sleeping gas trap', 'trapped bear trap', 'trapped land mine', 'magic trap', 'fire trap'];
const DRAGONS = ['gray', 'silver', 'red', 'white', 'orange', 'black', 'blue', 'green', 'yellow', 'gold'];
function polyabProbe() {
    switch (weighted([['engulf', 3], ['hug', 2], ['nymph', 1.5], ['nurse', 1], ['web', 3], ['hide', 2], ['gaze', 2.5], ['prompt', 2], ['dragon', 2.5], ['state', 2.5], ['chew', 2.5]])) {
    case 'engulf': { const [f, m] = pick([['fog cloud', 'jackal'], ['fog cloud', 'gnome zombie'], ['energy vortex', 'grid bug'], ['energy vortex', 'flesh golem'], ['energy vortex', 'kobold shaman'], ['ice vortex', 'winter wolf cub'], ['ice vortex', 'jackal'], ['fire vortex', 'fire ant'], ['fire vortex', 'jackal'], ['ochre jelly', 'acid blob'], ['ochre jelly', 'newt'], ['purple worm', 'hill giant'], ['purple worm', 'jackal'], ['purple worm', 'green slime'], ['dust vortex', 'jackal'], ['steam vortex', 'jackal']]); const ops = []; if (f === 'purple worm' && chance(0.4)) ops.push(['intrinsic', 'slow digestion', 200]); ops.push(['intrinsic', 'telepathic', 300], ['poly', f], MON(m), ['fight', rng.range(2, 4)]); if (m === 'green slime') ops.push(['poly', 'fire elemental']); return seq(`engulf:${f}`, ops); }
    case 'hug': { const [f, m] = pick([['owlbear', 'shade'], ['fog cloud', 'shade'], ['owlbear', 'fog cloud'], ['lichen', 'fog cloud'], ['rope golem', 'gnome zombie'], ['purple worm', 'kobold zombie'], ['lich', 'jackal'], ['ettin', 'jackal'], ['owlbear', '2 jackals'], ['titan', 'jackal'], ['marilith', 'hill orc'], ['vampire lord', 'jackal']]); const ops = [['intrinsic', 'telepathic', 300], ['poly', f]]; if (/lich|ettin|marilith/u.test(f)) ops.push(W(f === 'ettin' ? 'two-handed sword' : 'dagger', 'w'), U('w', 'w')); else if (f === 'rope golem') ops.push(['keys', ['w', '-']]); ops.push(MON(m), ['fight', rng.range(2, 4)]); return seq(`hmonas:${f}`, ops); }
    case 'nymph': return seq('nymphSteal', [['poly', 'water nymph'], MON(`${CUR.gender === 'male' ? 'female' : 'male'} ${pick(['soldier', 'captain', 'dwarf', 'sergeant'])}`), ['fight', 3], ['wait', 2]]);
    case 'nurse': return pick([seq('nurseHeal', [['poly', 'nurse'], ['keys', ['w', '-']], MON('jackal'), ['fight', 2]]), seq('nursed', [['poly', 'newt'], ...(chance(0.4) ? [['intrinsic', 'fatally sick', 50]] : []), MON('nurse'), ['wait', rng.range(30, 60)]]), seq('cancelNurse', [MON(pick(['nurse', 'water nymph'])), ...zapAt('wand of cancellation', 'mon'), ['wait', 5]])]);
    case 'web': {
        const ops = [['poly', 'giant spider']];
        switch (weighted([['traps', 4], ['lev', 1], ['engulfed', 1.5]])) {
        case 'traps': for (const t of sample(WEB_TRAPS, rng.range(2, 4))) ops.push(W(t), XM()); break;
        case 'lev': ops.push(pick([['intrinsic', 'levitating', 20], ['intrinsic', 'flying', 50]]), W(pick(['pool', 'lava', 'web'])), XM()); break;
        default: ops.push(MON(pick(['fog cloud', 'fire vortex', 'energy vortex', 'ice vortex', 'purple worm', 'dust vortex'])), ['waitFor', 'engulfs you|swallows you', 12], XM()); break;
        }
        return seq('spinweb', ops);
    }
    case 'hide': {
        switch (weighted([['web', 1], ['held', 1], ['mimic', 1], ['under', 1], ['spider', 1]])) {
        case 'web': return seq('hideTrapped', [['poly', 'snake'], ...terrainAhead('web'), ['stepOff'], ['stepBack'], XM()]);
        case 'held': return seq('hideHeld', [['poly', pick(['rock piercer', 'giant mimic'])], MON(pick(['lichen', 'male soldier'])), ['waitFor', 'sticks to you|stuck to', 10], XM(), ['poly', pick(['fog cloud', 'newt'])]]);
        case 'mimic': return seq('hideMimic', [['poly', pick(['giant mimic', 'small mimic', 'trapper', 'lurker above'])], XM(), MON('hill orc'), ['wait', 5]]);
        case 'under': return seq('hideUnder', [['poly', pick(['snake', 'garter snake', 'water moccasin'])], W(pick(['egg', 'dagger', 'boulder', 'apple']), 'o'), DROP('o'), XM(), MON('hill orc'), ['wait', 5], ['poly', 'newt']]);
        default: return seq('caveSpider', [['intrinsic', 'acid resistance', 200], ['poly', 'cave spider'], MON('ochre jelly'), ['waitFor', 'engulfs you', 12], ['keys', ['#', ...'monster', '\n'], [{ re: 'Hide \\[h\\] or spin', keys: ['s'] }]], ['keys', ['#', ...'monster', '\n'], [{ re: 'Hide \\[h\\] or spin', keys: ['h'] }]]]);
        }
    }
    case 'gaze': { const f = pick(['umber hulk', 'pyrolisk']); const ops = [['poly', f], W('3 blessed potions of gain energy', 'g')]; const m = pick(['tame kitten', 'peaceful dwarf', 'jackal', 'fire ant', 'floating eye', 'giant mimic']); if (chance(0.3)) ops.push(['intrinsic', pick(['hallucinating', 'free action']), 50]); ops.push(MON(m), ANS({ re: 'Really', keys: ['n'] }), XM(), U('q', 'g'), XM()); return seq(`gaze:${f}`, ops); }
    case 'prompt': {
        const ops = [];
        if (chance(0.3)) ops.push(['intrinsic', 'unchanging', 50]);
        const ans = pick(['\x1b', 'I', 'orc', 'elf', 'A', 'dwarf', 'gnome', 'human', 'vampire', 'werejackal', 'Keystone Kop', 'cobra', 'salamander']);
        ops.push(['keys', ['#', ...'polyself', '\n'], [{ re: 'Become what kind of monster', keys: line(ans) }, { re: 'Become what kind of monster', keys: ['\x1b'] }]], ['wait', 2]);
        if (ans === 'vampire') ops.push(XM(), ['wait', 2], ANS({ re: 'Become a', keys: [pick(['y', 'n'])] }), XM());
        return seq(`polyPrompt:${ans}`, ops);
    }
    case 'dragon': { const c = pick(DRAGONS); const sm = chance(0.5); return seq(`dragon:${c}`, [W(`${c} dragon scale${sm ? ' mail' : 's'}`, 'd'), U('W', 'd'), ['poly', `${c} dragon`], ['wait', 2], ['poly', pick(['newt', 'jackal', 'human'])]]); }
    case 'state': { const [i, f] = pick([['petrifying', 'clay golem'], ['petrifying', 'xorn'], ['fatally sick', 'lichen'], ['becoming slime', 'fire elemental'], ['becoming slime', 'green slime'], ['strangling', 'fog cloud'], ['levitating', 'salamander']]); return seq(`polyState:${f}`, [['intrinsic', i, 5], ['poly', f], ['wait', 2]]); }
    default: {
        const ops = [['poly', 'rock mole']];
        switch (weighted([['wall', 3], ['boulder', 1], ['tree', 1], ['bars', 1], ['soko', 0.7]])) {
        case 'wall': ops.push(['raw', { k: 'wallWalk', b11: true, n: 12 }]); break;
        case 'boulder': ops.push(W('boulder'), W('boulder'), ['stepOff'], ['keys', ['@fwd', '@fwd', '@fwd', '@fwd', '@fwd', '@fwd']]); break;
        case 'tree': ops.push(...terrainAhead('tree'), ['keys', ['@fwd', '@fwd', '@fwd', '@fwd', '@fwd', '@fwd']]); break;
        case 'bars': ops.push(W('food ration', 'f'), U('e', 'f'), ...terrainAhead('iron bars'), ['keys', ['@fwd', '@fwd', '@fwd']]); break;
        default: ops.push(['port', 'soko1'], ['raw', { k: 'wallWalk', b11: true, n: 8 }]); break;
        }
        return seq('chew', ops);
    }
    }
}
directed('polyab', ['uhitm.c:gulpum', 'uhitm.c:hmonas', 'uhitm.c:steal_it', 'uhitm.c:mhitm_ad_heal', 'uhitm.c:mhitm_ad_sedu', 'polyself.c:dospinweb', 'polyself.c:dohide', 'polyself.c:dogaze', 'polyself.c:polyself', 'polyself.c:polymon', 'polyself.c:armor_to_dragon', 'hack.c:still_chewing'], polyabProbe, [5, 8]);

// mattackx: mhitu.c doseduce(), mattacku(), gazemu(), gulpmu(),
// passiveum(), explode.c engulfer_explosion_msg(), scatter(), minion.c
// msummon(), muse.c munslime(), muse_unslime(), use_defensive(),
// mkroom.c cmap_to_type() (mimics), sp_lev.c create_monster() (soko).
function mattackxProbe() {
    switch (weighted([['seduce', 3], ['tin', 1], ['hidden', 1.5], ['gaze', 2], ['engulfed', 3], ['passive', 3], ['explode', 2], ['scatter', 2], ['slime', 2], ['summon', 1], ['mimics', 1.5], ['soko', 1]])) {
    case 'seduce': {
        const male = CUR.gender === 'male';
        const ops = [W('+1 ring of adornment', 'r1'), ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U('P', 'r1')];
        if (chance(0.5)) ops.push(W('ring of protection', 'r2'), ANS({ re: 'ring-finger|Which ring', keys: ['l'] }), U('P', 'r2'));
        ops.push(W('leather gloves', 'g'), U('W', 'g'));
        if (chance(0.3)) ops.push(W('40000 gold pieces'));
        if (chance(0.3)) ops.push(['intrinsic', 'deafness', 50]);
        const how = weighted([['hostile', 3], ['chat', 1.5]]);
        ops.push(ANS({ re: 'May I have it|Shall I remove|take off your|put it on|\\[yn\\]', keys: [pick(['y', 'n'])], keep: true }));
        if (how === 'chat') ops.push(MON(`${pick(['tame', 'peaceful'])} ${male ? 'succubus' : 'incubus'}`), ['ext', 'chat', 'mon'], ['wait', 3]);
        else ops.push(MON(`hostile ${chance(0.75) ? (male ? 'succubus' : 'incubus') : (male ? 'incubus' : 'succubus')}`), ['wait', rng.range(5, 12)]);
        return seq('seduce', ops);
    }
    case 'tin': return seq('mimicTin', [MON('hostile hill orc'), W('blessed tin of small mimic meat', 't'), ANS({ re: 'Eat it\\?', keys: ['y'] }), U('e', 't'), ['wait', 4]]);
    case 'hidden': return seq('hiddenHero', [['poly', pick(['rock piercer', 'snake', 'trapper'])], W(pick(['egg', 'dagger']), 'o'), DROP('o'), XM(), MON(pick(['hostile captain', 'hostile hill orc', 'hostile soldier'])), ['wait', 5]]);
    case 'gaze': { const [i, m] = pick([['fire resistance', 'pyrolisk'], ['', 'Medusa'], ['invisible', 'Medusa'], ['', 'hostile Archon'], ['hallucinating', 'Medusa']]); const ops = []; if (i) ops.push(['intrinsic', i, 200]); if (m === 'Medusa') ops.push(W('amulet of reflection', 'a'), U('P', 'a'), W('amulet of life saving', 'l')); ops.push(MON(m)); if (m === 'Medusa' && chance(0.5)) ops.push(...zapAt('wand of cancellation', 'mon')); ops.push(ANS({ re: 'Die\\?', keys: ['n'] }), ['wait', 6]); return seq(`gazemu:${m}`, ops); }
    case 'engulfed': {
        const [pre, m] = pick([[[['create', 'tame little dog'], W('leash', 'l'), U('a', 'l', 'mon')], 'fog cloud'], [[['poly', 'cockatrice']], 'trapper'], [[W('ring of slow digestion', 'r'), ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U('P', 'r')], 'trapper'],
            [[W('amulet of magical breathing', 'a'), U('P', 'a')], 'fog cloud'], [[['intrinsic', 'shock resistance', 200]], 'energy vortex'], [[W('blessed +20 dwarvish mithril-coat', 'm'), U('W', 'm')], 'fog cloud'], [[['intrinsic', 'acid resistance', 200], ['poly', 'newt']], 'ochre jelly'],
            [[['poly', 'yellow light']], 'purple worm'], [[], 'dust vortex'], [[], 'air elemental'], [[], 'ice vortex'], [[], 'steam vortex']]);
        return seq(`gulpmu:${m}`, [...pre, MON(m), ['waitFor', 'engulfs you|swallows you|gulps', 12], ['wait', 3]]);
    }
    case 'passive': { const [f, m] = pick([['cockatrice', 'jackal'], ['cockatrice', 'clay golem'], ['gas spore', 'jackal'], ['floating eye', 'jackal'], ['gelatinous cube', 'jackal'], ['red mold', 'fire ant'], ['energy vortex', 'grid bug'], ['acid blob', 'black naga'], ['brown mold', 'jackal'], ['yellow mold', 'hill orc'], ['blue jelly', 'jackal']]); const ops = [['poly', f]]; if (f === 'floating eye') ops.push(['intrinsic', 'blinded', 20]); ops.push(MON(`hostile ${m}`), ['wait', 6]); return seq(`passive:${f}`, ops); }
    case 'explode': { const m = pick(['air elemental', 'purple worm', 'fog cloud', 'dust vortex']); const ops = [W('amulet of life saving', 'l'), U('P', 'l'), MON(m), ['waitFor', 'engulfs you|swallows you', 12]]; for (const w of sample(['wand of fire (0:1)', 'wand of cold (0:1)', 'wand of lightning (0:1)', 'wand of death (0:1)', 'wand of magic missile (0:1)', 'wand of striking (0:1)', 'wand of sleep (0:1)'], 2)) ops.push(W(w, 'b'), ANS(BREAK), U('a', 'b')); return seq(`engulfBreak:${m}`, ops); }
    case 'scatter': { const ops = []; switch (weighted([['statue', 2], ['boulders', 1], ['gold', 1], ['eggs', 1], ['punish', 1]])) { case 'statue': ops.push(W('statue of a newt', 'o'), DROP('o')); break; case 'boulders': ops.push(W('boulder'), W('boulder')); break; case 'gold': ops.push(W('40000 gold pieces', 'o'), DROP('o')); break; case 'eggs': ops.push(W('3 eggs', 'o'), DROP('o'), W('2 potions of water', 'p'), DROP('p')); break; default: ops.push(W('cursed scroll of punishment', 'p'), U('r', 'p')); } ops.push(W('trapped land mine'), ['stepOff'], ANS({ re: 'Really step', keys: ['y'] }), ['stepBack'], ['wait', 1]); return seq('scatter', ops); }
    case 'slime': return seq('unslime', [['poly', 'green slime'], ...terrainAhead(pick(['fire trap', 'fire trap', 'lava'])), MON(pick(['hostile hill orc', 'hostile hell hound pup', 'sleeping hill orc', 'hostile gnome lord'])), ['fight', 8]]);
    case 'summon': return seq('msummon', [W('Demonbane', 'd'), U('w', 'd'), MON(pick(['hostile vrock', 'hostile hezrou', 'hostile marilith'])), ['wait', 20]]);
    case 'mimics': return seq('mimicFurniture', [...(chance(0.35) ? [['port', 'rogue']] : []), MON(`${rng.range(10, 20)} small mimics`), ['keys', ['\x06']], ['keys', [';'], [], [], ['m', '.']], ['wait', 1]]);
    default: return seq('sokoMimic', [['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which des lua file', keys: line(pick(['soko1-1', 'soko1-2'])) }]], ['keys', ['#', ...'wizloaddes', '\n'], [{ re: 'Load which des lua file', keys: line(pick(['soko1-1', 'soko1-2'])) }]], ['wait', 2]]);
    }
}
directed('mattackx', ['mhitu.c:doseduce', 'mhitu.c:mattacku', 'mhitu.c:gazemu', 'mhitu.c:gulpmu', 'mhitu.c:passiveum', 'explode.c:engulfer_explosion_msg', 'explode.c:scatter', 'minion.c:msummon', 'muse.c:munslime', 'muse.c:muse_unslime', 'muse.c:use_defensive', 'mkroom.c:cmap_to_type', 'sp_lev.c:create_monster'], mattackxProbe, [5, 8]);

// invokex: the invocation (spell.c deadbook(), mklev.c mkinvokearea(),
// mkinvpos()) on the vibrating-square level, reached with ^V to the
// level above the Sanctum and a wizard-mode teleport (getpos '_' for
// the vibrating square is not a symbol, so use #terrain-free travel '<'
// first and then the bot's ^T to the square from #wizwhere is not
// available: the probe walks with travel to the vibrating square symbol).
function invokexProbe() {
    const ops = [W('uncursed +7 Candelabrum of Invocation', 'c'), W('uncursed Bell of Opening', 'b'), W(chance(0.8) ? 'uncursed Book of the Dead' : 'cursed Book of the Dead', 'k')];
    if (chance(0.4)) ops.push(MON(`${rng.range(3, 8)} hill orcs`));
    ops.push(['ans', [{ re: 'Override|Really', keys: ['y'] }]], ['raw', { k: 'toVibrating', b14: true }], U('a', 'c'), U('a', 'b'), U('r', 'k'), ['wait', 2], ['keys', ['>']], ['wait', 2]);
    return seq('invoke', ops);
}
directed('invokex', ['spell.c:deadbook', 'mklev.c:mkinvokearea', 'mklev.c:mkinvpos', 'apply.c:use_bell'], invokexProbe, [1, 1]);

// ---- directed families C: traps, containers, locks, tools, steeds,
// insight (trap.c, lock.c, pickup.c, apply.c, ball.c, steed.c, insight.c,
// o_init.c, iactions.c).
const STEP_ORTH = ['raw', { k: 'stepOrth', b14: true }];
// A door next to the hero: the hero's square becomes a wall, then the
// door, then the hero steps out orthogonally; the door is '@back'.
const doorHere = (d) => [W('wall'), W(d), STEP_ORTH];
const RIDE = [MON('saddled tame pony'), ANS({ re: 'Force the mount', keys: ['y'] }), ['ride']];
const DIE_N = { re: 'Die\\?', keys: ['n'] };

// trapx: trap.c chest_trap(), launch_obj(), untrap(), float_down(),
// help_monster_out(), fire_damage(), immune_to_trap(), domagictrap(),
// lock.c pick_lock(), picklock(), doorlock(), pickup.c doloot_core().
function trapxProbe() {
    switch (weighted([['chest', 3], ['roll', 2.5], ['untrap', 2], ['float', 2], ['petpit', 1.5], ['lava', 2], ['immune', 2], ['magic', 2], ['lock', 3], ['doorzap', 2.5], ['loot', 2]])) {
    case 'chest': {
        const ops = [['intrinsic', 'poison resistance', 500]];
        if (chance(0.4)) { ops.push(W('cursed luckstone')); for (let i = 0; i < 5; i++) ops.push(W('mirror', 'm'), U('t', 'm', pick(dirKeys))); }
        if (chance(0.25)) ops.push(['intrinsic', 'hallucinating', 100]);
        ops.push(ANS(DIE_N, { re: 'Open it\\?|open it', keys: ['y'], keep: true }));
        for (let i = 0; i < rng.range(4, 7); i++) ops.push(W(pick(['trapped unlocked large box', 'trapped unlocked chest']), 'b'), U('a', 'b'), DROP('b'));
        return seq('chestTrap', ops);
    }
    case 'roll': {
        const [d, r] = pick([['l', 'h'], ['h', 'l'], ['j', 'k'], ['k', 'j']]);
        const obs = pick(['teleportation trap', 'level teleporter', 'trapped land mine', 'iron bars', 'pit', 'hole', 'squeaky board', '']);
        return seq(`launch:${obs}`, [...(obs ? [W(obs)] : []), ['keys', [d]], W('rolling boulder trap'), ['keys', [d]], W('boulder'), ['keys', [d]], ANS({ re: 'Really|Perhaps', keys: ['y'] }), ['keys', [r]], ['keys', [r]], ['wait', 3]]);
    }
    case 'untrap': {
        switch (weighted([['board', 1], ['flyPit', 1], ['door', 1.5]])) {
        case 'board': return seq('untrapBoard', [W('squeaky board'), ['stepOff'], ['stepBack'], W('large box', 'b'), DROP('b'), ...(chance(0.4) ? [['intrinsic', 'levitating', 10]] : []), dx('untrap', [{ re: 'direction', keys: ['.'] }, { re: 'Disarm|disarm', keys: [pick(['n', 'q', 'y'])] }, { re: 'Check it for traps', keys: [pick(['q', 'y', 'n'])] }])]);
        case 'flyPit': return seq('untrapFlyPit', [['intrinsic', 'flying', 50], W('pit'), ['stepOff'], ['stepBack'], dx('untrap', [{ re: 'direction', keys: ['.'] }])]);
        default: return seq('untrapDoor', [...doorHere(pick(['trapped closed door', 'open door', 'doorless doorway', 'closed door'])), ...(chance(0.6) ? [['intrinsic', 'confused', 30]] : []), ['keys', ['#', ...'untrap', '\n', '@back'], [{ re: 'Disarm|disarm|Check', keys: [pick(['y', 'n'])] }]]]);
        }
    }
    case 'float': {
        switch (weighted([['trap', 2], ['hallu', 1], ['soko', 0.7], ['punish', 1], ['held', 1]])) {
        case 'trap': return seq('floatTrap', [...terrainAhead(pick(['trapped bear trap', 'web'])), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], ['intrinsic', 'levitating', 3], ['wait', 6]]);
        case 'hallu': return seq('floatHallu', [['intrinsic', 'hallucinating', 50], ['intrinsic', 'levitating', 3], W(pick(['statue trap', 'squeaky board', 'magic trap', 'web'])), ['wait', 6]]);
        case 'soko': return seq('floatSoko', [['port', 'soko4'], ['intrinsic', 'levitating', 3], W('squeaky board'), ['wait', 6]]);
        case 'punish': return seq('floatPunish', [W('pit'), W('uncursed scroll of punishment', 'p'), U('r', 'p'), ['intrinsic', 'levitating', 5], ['stepOff'], ['wait', 8]]);
        default: return seq('floatHeld', [['poly', 'lichen'], ['intrinsic', 'levitating', 10], MON('hill orc'), ['fight', 3], ['wait', 8]]);
        }
    }
    case 'petpit': return seq('helpPet', [W('pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], MON(pick(['tame lichen', 'tame lichen', 'tame titanothere'])), ['keys', ['@back']], ['keys', ['@back']], ['keys', ['@back']], ...(chance(0.5) ? zapAt('wand of sleep', 'mon') : []), ['ext', 'untrap', 'mon'], ['ext', 'untrap', 'mon']]);
    case 'lava': { const ops = [['intrinsic', 'flying', 50], ['intrinsic', 'fire resistance', 100]]; for (const o of sample(['chest', 'sack', 'statue of a newt', 'scroll of fire', 'Book of the Dead', 'thoroughly burnt leather cloak', 'wax candle', 'spellbook of light', 'potion of oil'], 4)) ops.push(W(o, 'o'), DROP('o')); ops.push(W('lava'), W('beartrap', 't'), U('a', 't'), W('skeleton key', 'k'), U('a', 'k', '.'), ['wait', 2]); return seq('lavaBurn', ops); }
    case 'immune': { const [pre, t] = pick([[['poly', 'fog cloud'], 'trapped bear trap'], [['poly', 'iron golem'], 'sleeping gas trap'], [['poly', 'iron golem'], 'rust trap'], [[], 'polymorph trap'], [['poly', 'giant spider'], 'web'], [['intrinsic', 'fire resistance', 100], 'fire trap'], [[], 'magic portal'], [['intrinsic', 'flying', 50], 'hole'], [[], 'anti-magic field']]); return seq(`immune:${t}`, [W(t), ['stepOff'], ['wait', 25], ...(pre.length ? [pre] : []), ANS({ re: 'Really', keys: ['y'], keep: true }), ['stepBack'], ['wait', 1]]); }
    case 'magic': { const ops = [W('magic trap')]; if (chance(0.4)) ops.push(['intrinsic', pick(['deafness', 'invisible', 'see invisible']), 500]); if (chance(0.3)) ops.push(W('Eyes of the Overworld', 'e'), U('P', 'e')); for (let i = 0; i < rng.range(8, 16); i++) ops.push(dx('sit')); return seq('magicTrap', ops); }
    case 'lock': {
        switch (weighted([['pit', 1], ['pool', 1], ['lev', 1], ['card', 2], ['two', 1], ['loot', 1], ['door', 2]])) {
        case 'pit': return seq('lockPit', [W('pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], W('skeleton key', 'k'), U('a', 'k', pick(dirKeys))]);
        case 'pool': return seq('lockPool', [W('pool'), W('skeleton key', 'k'), U('a', 'k', '.')]);
        case 'lev': return seq('lockLev', [W('large box', 'b'), DROP('b'), ['intrinsic', 'levitating', 5], W('skeleton key', 'k'), U('a', 'k', '.')]);
        case 'card': { const box = pick(['unlocked large box', 'broken large box', 'locked large box', 'locked chest']); return seq(`card:${box}`, [W(box, 'b'), DROP('b'), W(pick(['credit card', 'skeleton key', 'lock pick']), 'k'), ANS({ re: 'Unlock it|Lock it|fix its lock|\\?', keys: ['y'], keep: true }), U('a', 'k', '.')]); }
        case 'two': return seq('lockTwo', [W('large box', 'b'), DROP('b'), W('chest', 'c'), DROP('c'), W('skeleton key', 'k'), ANS({ re: 'Unlock|Lock|There is', keys: [pick(['q', 'n'])] }), U('a', 'k', '.')]);
        case 'loot': return seq('lootLocked', [W('locked large box', 'b'), DROP('b'), W('skeleton key'), ['keys', ['#', ...'loot', '\n'], [{ re: 'Unlock it', keys: ['n'] }, { re: 'There is', keys: ['y'] }]]]);
        default: { const d = pick(['closed door', 'locked door', 'trapped locked door']); return seq(`pickDoor:${d}`, [...doorHere(d), W(pick(['credit card', 'skeleton key', 'lock pick']), 'k'), ...(chance(0.5) ? [['intrinsic', 'deafness', 2]] : []), ANS({ re: 'Lock it|Unlock it|disarm', keys: ['y'], keep: true }), U('a', 'k', 'back'), ['wait', 3]]); }
        }
    }
    case 'doorzap': { const d = pick(['secret door', 'broken door', 'locked door', 'doorless doorway', 'trapped closed door', 'closed door', 'open door']); const w = pick(['wand of locking', 'wand of locking', 'wand of striking', 'wand of opening', 'wand of digging']); return seq(`doorZap:${d}`, [...(chance(0.15) ? [['port', 'rogue']] : []), ...doorHere(d), W(w, 'w'), U('z', 'w', 'back')]); }
    default: {
        switch (weighted([['two', 2], ['m', 1], ['stun', 1], ['mold', 1]])) {
        case 'two': return seq('lootTwo', [W('sack', 'a'), DROP('a'), W('bag of holding', 'b'), DROP('b'), ['keys', ['#', ...'loot', '\n'], [{ re: 'There is|Loot', keys: [pick(['y', 'q', '\x1b'])] }], [{ re: 'Loot which', item: 'sack|bag', confirm: true }]]]);
        case 'm': return seq('mLoot', [W('large box', 'b'), DROP('b'), ['keys', ['m', '#', ...'loot', '\n', pick(['.', '<', '>', 'h'])]]]);
        case 'stun': return seq('lootStun', [['intrinsic', 'stunned', 20], MON('jackal'), ['keys', ['m', '#', ...'loot', '\n', pick(dirKeys)]]]);
        default: return seq('lootMold', [MON('peaceful brown mold'), W('sack', 's'), U('t', 's', 'mon'), ['keys', ['m', '#', ...'loot', '\n'], [], [], []]]);
        }
    }
    }
}
directed('trapx', ['trap.c:chest_trap', 'trap.c:launch_obj', 'trap.c:untrap', 'trap.c:float_down', 'trap.c:help_monster_out', 'trap.c:fire_damage', 'trap.c:immune_to_trap', 'trap.c:domagictrap', 'lock.c:pick_lock', 'lock.c:picklock', 'lock.c:doorlock', 'pickup.c:doloot_core'], trapxProbe, [4, 7]);

// toolx: apply.c use_mirror(), use_stethoscope(), its_dead(),
// fig_transform(), use_bell(), magic_whistled(), jump(), use_trap(), ball.c
// drop_ball(), steed.c mount_steed(), use_saddle(), insight.c
// ustatusline(), mstatusline(), attributes_enlightenment(),
// show_achievements(), o_init.c doclassdisco(), iactions.c itemactions().
const SELF_STATES = ['fatally sick', 'vomiting', 'confused', 'stunned', 'wounded legs', 'slippery fingers', 'invisible', 'petrifying', 'becoming slime', 'strangling', 'hallucinating', 'blinded', 'deafness', 'levitating', 'telepathic', 'fumbling'];
const ITEM_VIEW = ['cream pie', 'grappling hook', 'bag of tricks', 'can of grease', 'saddle', 'magic whistle', 'mirror', 'bell', 'Candelabrum of Invocation', 'wax candle', 'potion of oil', 'towel', 'figurine of a newt', 'horn of plenty', 'beartrap', 'lenses', 'blindfold', 'ring of adornment', 'newt corpse', 'Amulet of Yendor', 'magic marker', 'tin opener', 'unicorn horn'];
function toolxProbe() {
    switch (weighted([['stethSelf', 3], ['probeMon', 3], ['mirror', 3], ['enlight', 2.5], ['achieve', 1.5], ['items', 2], ['disco', 1], ['figurine', 1], ['bell', 1.5], ['whistle', 1.5], ['ball', 2], ['ride', 2.5], ['jump', 2.5], ['corpse', 2]])) {
    case 'stethSelf': { const ops = [W('stethoscope', 's'), ANS(DIE_N)]; for (const i of sample(SELF_STATES, rng.range(3, 6))) ops.push(['intrinsic', i, 5 + rng.int(40)]); if (chance(0.3)) ops.push(W('trapped bear trap'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']); if (chance(0.3)) ops.push(MON('lichen'), ['wait', 3]); ops.push(U('a', 's', '.'), ['wait', 1], U('a', 's', pick(['.', '>', '<', 'h']))); return seq('stethSelf', ops); }
    case 'probeMon': {
        const ops = [W('stethoscope', 's')];
        const m = pick(['tame kitten', 'leprechaun', 'umber hulk', 'jackal', 'peaceful gnome lord', 'chameleon', 'giant mimic', 'long worm', 'invisible jackal', 'sleeping hill orc']);
        ops.push(MON(m));
        if (m === 'tame kitten') ops.push(W('leash', 'l'), U('a', 'l', 'mon'), ...zapAt(pick(['wand of speed monster', 'wand of make invisible', 'wand of slow monster']), 'mon'));
        else if (chance(0.5)) ops.push(...zapAt(pick(['wand of sleep', 'wand of slow monster', 'wand of make invisible', 'wand of speed monster']), 'mon'));
        if (chance(0.3)) ops.push(W('expensive camera', 'c'), U('a', 'c', 'mon'));
        ops.push(U('a', 's', 'mon'), U('a', 's', 'mon'));
        return seq(`probeMon:${m}`, ops);
    }
    case 'mirror': {
        const ops = [W(chance(0.2) ? 'cursed mirror' : 'mirror', 'm')];
        switch (weighted([['self', 2], ['mon', 3]])) {
        case 'self': ops.push(pick([['intrinsic', 'blinded', 5], ['poly', 'vampire'], ['poly', 'umber hulk'], ['intrinsic', 'fatally sick', 100], ['intrinsic', 'hallucinating', 20], ['wait', 1]]), ANS(DIE_N), U('a', 'm', '.')); break;
        default: { const m = pick(['leprechaun', 'umber hulk', 'jackal', 'vampire', 'floating eye', 'amorous demon', 'water nymph', 'gnome lord', 'Medusa']); if (m === 'floating eye' || chance(0.15)) ops.push(['intrinsic', 'blinded', 10]); if (chance(0.2)) ops.push(['intrinsic', 'invisible', 50]); ops.push(MON(m)); if (m === 'jackal' && chance(0.5)) ops.push(...zapAt('wand of sleep', 'mon')); ops.push(U('a', 'm', 'mon'), U('a', 'm', 'mon')); }
        }
        return seq('mirror', ops);
    }
    case 'enlight': {
        const ops = [];
        for (const x of sample([[W('Sting', 'w'), U('w', 'w')], [['poly', 'vampire']], [['intrinsic', 'clairvoyant', 100], W('cornuthaum', 'c'), U('W', 'c')], [W('+2 ring of adornment', 'r'), ANS({ re: 'ring-finger|Which ring', keys: ['l'] }), U('P', 'r')],
            [W('+2 ring of protection', 'r2'), ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U('P', 'r2')], [W('amulet of guarding', 'a'), U('P', 'a')], [['intrinsic', 'invisible', 100], W('mummy wrapping', 'mw'), U('W', 'mw')], [W('cursed luckstone')], [W('wet towel', 't'), U('P', 't')],
            [W('trapped bear trap'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], ['intrinsic', 'levitating', 20]], [['poly', 'crocodile']], [W('werejackal corpse', 'wj'), ANS({ re: 'Continue|Eat', keys: ['y'] }), U('e', 'wj')], [['intrinsic', 'displaced', 50], ['intrinsic', 'warning', 50]]], rng.range(2, 4))) ops.push(...x);
        ops.push(['keys', ['\x18']], ['keys', ['\x1b']]);
        return seq('enlighten', ops);
    }
    case 'achieve': { const x = pick([[W('Book of the Dead')], [W('Amulet of Yendor')], [W('novel', 'n'), U('r', 'n')], [MON('Oracle'), W('500 gold pieces'), ['ext', 'chat', 'mon']], [['intrinsic', 'blinded', 5], MON('Medusa'), W('mirror', 'm'), U('a', 'm', 'mon')]]); return seq('achieve', [...x, ANS({ re: 'consult|minor|major|\\[ynq\\]', keys: ['y'], keep: true }), dx('conduct'), ['keys', ['\x1b']]]); }
    case 'items': { const ops = [['keys', ['\x09', ',', '\n']]]; for (const it of sample(ITEM_VIEW, rng.range(3, 5))) ops.push(W(it, 'i'), ['keys', ['i'], [], [{ re: '.', item: it.split(' ').slice(-1)[0] }]], ['keys', ['\x1b']]); return seq('itemActions', ops); }
    case 'disco': return seq('classDisco', [W('Book of the Dead'), W('Sting'), ['keys', ['`'], [{ re: 'Dump information', keys: [pick(['y', 'n'])] }], [{ re: 'View discoveries|What kind|discover', item: pick(['unique', 'artifact', 'artifacts']) }]], ['keys', ['\x1b']], ['keys', ['m', '`']], ['keys', ['\x1b']]]);
    case 'figurine': { const ops = []; for (const m of sample(['giant mimic', 'jackal', 'newt', 'kitten', 'gnome lord', 'hill orc', 'lichen', 'giant ant', 'dingo', 'imp'], 6)) ops.push(W(`cursed figurine of a ${m}`)); if (chance(0.3)) ops.push(['intrinsic', 'blinded', 400]); ops.push(['keys', ['4', '0', '0', 's']], ['wait', 50]); return seq('figurines', ops); }
    case 'bell': return pick([seq('cursedBell', [W('cursed bell', 'b'), U('a', 'b'), U('a', 'b'), U('a', 'b'), U('a', 'b')]), seq('bellEngulf', [MON('fog cloud'), ['waitFor', 'engulfs you', 12], W(pick(['bell', 'Bell of Opening', 'cursed Bell of Opening']), 'b'), U('a', 'b')]), seq('bellPunish', [W('uncursed scroll of punishment', 'p'), U('r', 'p'), W('blessed Bell of Opening', 'b'), U('a', 'b'), U('a', 'b')])]);
    case 'whistle': { const ops = [W('magic whistle', 'w'), ['keys', ['\x09', ',', '\n']]]; switch (weighted([['stasis', 1], ['mimic', 1], ['pets', 2]])) { case 'stasis': ops.push(...zapAt('wand of stasis', '.')); break; case 'mimic': ops.push(MON('tame giant mimic')); break; default: ops.push(MON('3 tame kittens'), ['stepOff'], ['stepOff']); if (chance(0.4)) ops.push(['keys', ['\x14'], [], [], ['L', 'L', 'J']]); } ops.push(U('a', 'w'), U('a', 'w')); return seq('magicWhistle', ops); }
    case 'ball': { const ops = [W('uncursed scroll of punishment', 'p'), U('r', 'p'), ['keys', [',']]]; if (chance(0.35)) ops.push(W('trapped bear trap'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']); if (chance(0.3)) ops.push(['intrinsic', 'blinded', 10]); if (chance(0.3)) ops.push(...terrainAhead('pit')); ops.push(['keys', ['t'], [{ re: 'What do you want to throw', keys: ['*'] }, { re: 'In what direction', keys: [chance(0.4) ? '@fwd' : pick(dirKeys)] }], [{ re: '.', item: 'heavy iron ball' }]], ['wait', 2]); return seq('dropBall', ops); }
    case 'ride': {
        switch (weighted([['steed', 3], ['saddle', 2], ['trap', 1]])) {
        case 'steed': { const pre = pick([['intrinsic', 'hallucinating', 20], ['intrinsic', 'levitating', 20], ['intrinsic', 'flying', 20], ['intrinsic', 'confused', 20], [W('rusty plate mail', 'a'), U('W', 'a')], ['wait', 1]]); return seq('mount', [...(pre[0] === 'wish' ? [] : [pre]), MON(pick(['saddled tame pony', 'saddled pony', 'saddled tame horse'])), ANS({ re: 'Force the mount', keys: [pick(['y', 'n'])] }), ['ext', 'ride', 'mon'], ['ext', 'ride', 'mon'], ['wait', 2], W('stethoscope', 's'), U('a', 's', '>')]); }
        case 'saddle': { const m = pick(['tame pony', 'peaceful pony', 'cockatrice', 'amorous demon', 'saddled tame pony', 'jackal', 'tame kitten']); const ops = []; if (chance(0.3)) ops.push(['intrinsic', 'confused', 20]); if (chance(0.3)) ops.push(W(pick(['riding gloves', 'riding boots']), 'g'), U('W', 'g')); ops.push(MON(m), W('saddle', 's'), ANS(DIE_N), U('a', 's', 'mon')); return seq(`saddle:${m}`, ops); }
        default: return seq('rideTrap', [...RIDE, W(pick(['beartrap', 'land mine object']), 't'), ANS({ re: 'Continue your attempt', keys: [pick(['y', 'n'])] }), U('a', 't'), U('a', 't')]);
        }
    }
    case 'jump': {
        const ops = [['intrinsic', 'jumping', 1000]];
        switch (weighted([['trap', 3], ['lev', 1], ['str', 1], ['legs', 1], ['engulf', 1], ['held', 1], ['ride', 1], ['poly', 1]])) {
        case 'trap': ops.push(W(pick(['trapped bear trap', 'pit', 'web', 'squeaky board'])), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']); break;
        case 'lev': ops.push(['intrinsic', 'levitating', 10]); break;
        case 'str': ops.push(W('cursed -20 ring of gain strength', 'r'), ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U('P', 'r')); break;
        case 'legs': ops.push(['intrinsic', 'wounded legs', 20]); break;
        case 'engulf': ops.push(MON('fog cloud'), ['waitFor', 'engulfs you', 12]); break;
        case 'held': ops.push(MON('lichen'), ['waitFor', 'stuck to', 10]); break;
        case 'ride': ops.push(...RIDE); break;
        default: ops.push(['poly', 'python']);
        }
        ops.push(['keys', ['#', ...'jump', '\n'], [], [], [pick(['l', 'h', 'j', 'k', '.']), pick(['l', 'h', 'j', 'k'])]]);
        return seq('jump', ops);
    }
    default: { const ops = [W('stethoscope', 's')]; if (chance(0.3)) ops.push(['intrinsic', pick(['blinded', 'hallucinating', 'levitating']), 20]); ops.push(W('statue of a newt', 'a'), DROP('a')); if (chance(0.6)) ops.push(W(pick(['troll corpse', 'newt corpse', 'lichen corpse']), 'c'), DROP('c')); ops.push(U('a', 's', '>')); return seq('itsDead', ops); }
    }
}
directed('toolx', ['apply.c:use_mirror', 'apply.c:use_stethoscope', 'apply.c:its_dead', 'apply.c:fig_transform', 'apply.c:use_bell', 'apply.c:magic_whistled', 'apply.c:jump', 'apply.c:use_trap', 'ball.c:drop_ball', 'steed.c:mount_steed', 'steed.c:use_saddle', 'insight.c:ustatusline', 'insight.c:mstatusline', 'insight.c:attributes_enlightenment', 'insight.c:show_achievements', 'o_init.c:doclassdisco', 'iactions.c:itemactions'], toolxProbe, [5, 8]);

// ---- directed families D: talking, prayer, thrones, altars, shops
// (sounds.c, minion.c, priest.c, pray.c, sit.c, shk.c, invent.c).
const PRAY = (force = 'y') => dx('pray', [{ re: 'Are you sure you want to pray', keys: ['y'] }, { re: 'Force the gods', keys: [force] }]);
const CHAT = ['ext', 'chat', 'mon'];
const UNICORN = () => ({ lawful: 'white unicorn', neutral: 'gray unicorn', chaotic: 'black unicorn' }[CUR.align]);

// talkx: sounds.c domonnoise(), dochat(), whimper(), minion.c demon_talk(),
// shk.c shk_chat() and priest.c priest_talk() with stand-ins.
const TALKERS = ['tame vampire', 'peaceful vampire', 'hostile vampire', 'hostile vampire lord', 'hostile jaguar', 'peaceful jaguar', 'hostile owlbear', 'peaceful owlbear', 'peaceful rothe', 'tame rothe', 'titanothere', 'baby crocodile', 'shade',
    'human zombie', 'Juiblex', 'wumpus', 'mastodon', 'shrieker', 'leocrotta', 'skeleton', 'gremlin', 'red naga hatchling', 'barrow wight', 'peaceful Keystone Kop', 'hostile Keystone Kop', 'hostile jackal', 'peaceful garter snake',
    'tame djinni', 'peaceful djinni', 'peaceful water demon', 'hostile djinni', 'hostile prisoner', 'hostile hill giant', 'peaceful imp', 'Croesus', 'nurse', 'Famine', 'tame water nymph', 'peaceful Woodland-elf', 'peaceful forest centaur',
    'peaceful hobbit', 'peaceful archeologist', 'peaceful tourist', 'tame dwarf', 'tame kitten', 'tame sewer rat', 'peaceful watchman', 'peaceful soldier', 'peaceful oracle', 'peaceful aligned cleric', 'tame little dog', 'peaceful werejackal', 'tame pony'];
function talkxProbe() {
    switch (weighted([['sweep', 6], ['vamp', 2], ['nurse', 1], ['pet', 1.5], ['whimper', 1.5], ['demon', 2], ['dochat', 2], ['standin', 1.5]])) {
    case 'sweep': { const ops = []; if (chance(0.2)) ops.push(['intrinsic', 'hallucinating', 30]); for (const m of sample(TALKERS, rng.range(3, 5))) { ops.push(MON(m), CHAT); if (chance(0.5)) ops.push(CHAT); } if (chance(0.3)) ops.push(MON('peaceful gecko'), CHAT); return seq('chatSweep', ops); }
    case 'vamp': { const ops = []; if (chance(0.5)) ops.push(['poly', pick(['vampire', 'silver dragon', 'wolf', 'winter wolf'])]); ops.push(MON(pick(['tame vampire', 'peaceful vampire', 'hostile vampire', 'peaceful vampire lord'])), CHAT, CHAT, CHAT); return seq('chatVamp', ops); }
    case 'nurse': { const ops = [MON('nurse')]; ops.push(pick([['wait', 1], ['keys', ['w', '-']], ['keys', ['A'], [], [{ re: 'What do you want to take off', item: '.', confirm: true }]]])); if (chance(0.3)) ops.push(...zapAt('wand of cancellation', 'mon')); ops.push(CHAT, CHAT); return seq('chatNurse', ops); }
    case 'pet': return pick([seq('chatCat', [MON('tame kitten'), W('tripe ration', 't'), U('t', 't', 'mon'), ['wait', 6], CHAT]), seq('chatTrappedPet', [W('pit'), MON('tame dwarf'), ['keys', ['@back']], CHAT, CHAT]), seq('chatFleeingPet', [MON(pick(['tame dwarf', 'tame dwarf king', 'tame hobbit'])), W('expensive camera', 'c'), U('a', 'c', 'mon'), CHAT, ...zapAt('wand of striking', 'mon'), CHAT]), seq('chatConfusedPet', [MON('tame dwarf'), W('3 potions of confusion', 'p'), U('t', 'p', 'mon'), CHAT])]);
    case 'whimper': { const ops = []; if (chance(0.3)) ops.push(['intrinsic', 'hallucinating', 20]); ops.push(W('trapped bear trap'), MON(pick(['tame little dog', 'tame kitten', 'tame sewer rat', 'tame jackal'])), W('leash', 'l'), U('a', 'l', 'mon'), ['stepOff'], ['wait', 4]); return seq('whimper', ops); }
    case 'demon': { const ops = []; switch (weighted([['gold', 3], ['none', 1], ['bane', 1], ['incubus', 1], ['deaf', 1]])) { case 'gold': ops.push(W(`${pick([500, 5000, 20000])} gold pieces`)); break; case 'bane': ops.push(W('Demonbane', 'd'), U('w', 'd'), ['intrinsic', 'see invisible', 50], W('5000 gold pieces')); break; case 'incubus': ops.push(['poly', 'incubus'], W('5000 gold pieces')); break; case 'deaf': ops.push(['intrinsic', 'deafness', 20], W('5000 gold pieces')); break; default: } ops.push(ANS({ re: 'How much will you offer', keys: line(pick(['0', '1', '100', '4999', '99999'])) }), MON(pick(['Asmodeus', 'Baalzebub', 'Dispater', 'Geryon', 'Orcus', 'Yeenoghu'])), ['wait', 5], ['wait', 10]); return seq('demonTalk', ops); }
    case 'dochat': return pick([seq('chatUp', [['keys', ['#', ...'chat', '\n', pick(['<', '>', '.'])]]]), seq('chatDeaf', [['intrinsic', 'deafness', 20], MON('jackal'), CHAT]), seq('chatStrangled', [['intrinsic', 'strangling', 3], ANS(DIE_N), CHAT]), seq('chatStatue', [W('statue of a newt', 's'), DROP('s'), ['stepOff'], ...(chance(0.4) ? [['intrinsic', 'hallucinating', 20]] : []), ['keys', ['#', ...'chat', '\n', '@back']]]), seq('chatWall', [['intrinsic', 'hallucinating', 30], ['raw', { k: 'wallWalk', b11: true, n: 3 }], ['keys', ['#', ...'chat', '\n', pick(dirKeys)]], ['keys', ['#', ...'chat', '\n', pick(dirKeys)]]]), seq('chatRideDeaf', [...RIDE, ['intrinsic', 'deafness', 20], ['keys', ['#', ...'chat', '\n', '>']]])]);
    default: { const m = pick(['shopkeeper', 'aligned cleric', 'guard', 'high priest', 'watch captain']); return seq(`standin:${m}`, [ANS({ re: 'force .*\\?|instead', keys: ['y'] }), MON(m), W('500 gold pieces'), ANS({ re: 'How much will you offer', keys: line(pick(['0', '200', '400', '600', '5000'])) }), CHAT, CHAT]); }
    }
}
directed('talkx', ['sounds.c:domonnoise', 'sounds.c:dochat', 'sounds.c:whimper', 'minion.c:demon_talk', 'shk.c:shk_chat', 'priest.c:priest_talk'], talkxProbe, [5, 8]);

// prayx: pray.c fix_worst_trouble(), pleased(), gcrownu(), bestow_artifact(),
// sit.c throne_sit_effect(), special_throne_effect(), dosit().
const TROUBLES = [[['intrinsic', 'fire resistance', 50], ...terrainAhead('lava'), ['stepOff'], ['stepBack']], [['poly', 'kobold'], W('amulet of unchanging', 'u'), U('P', 'u')], [W('2 blessed scrolls of earth', 'e'), U('r', 'e'), U('r', 'e')],
    [W('cursed ring of levitation', 'r'), ANS({ re: 'ring-finger|Which ring', keys: [pick(['l', 'r'])] }), U('P', 'r')], [W('cursed two-handed sword', 'w'), U('w', 'w')], [['poly', 'jackal'], W('cursed amulet of unchanging', 'u'), U('P', 'u')], [W('cursed blindfold', 'b'), U('P', 'b')],
    [W('uncursed scroll of punishment', 'p'), U('r', 'p')], [W('cursed gauntlets of fumbling', 'g'), U('W', 'g')], [W('cursed ring of adornment', 'r'), ANS({ re: 'ring-finger|Which ring', keys: [pick(['l', 'r'])] }), U('P', 'r')], [W('potion of sickness', 'p'), U('q', 'p')],
    [['intrinsic', 'blinded', 30], ['intrinsic', 'deafness', 30]], [['intrinsic', 'wounded legs', 30]], [['intrinsic', 'stunned', 30]], [['intrinsic', 'confused', 30]], [['intrinsic', 'hallucinating', 30]], [['intrinsic', 'strangling', 6]], [['intrinsic', 'petrifying', 6]],
    [['intrinsic', 'becoming slime', 9]], [['intrinsic', 'fatally sick', 20]], [['intrinsic', 'voracious hunger', 100], ['wait', 30]]];
const luckUp = () => [W('blessed luckstone'), W('2 diamonds', 'd'), ['keys', ['\x09', ',', '\n']], MON(`peaceful ${UNICORN()}`), U('t', 'd', 'mon'), MON(`peaceful ${UNICORN()}`), U('t', 'd', 'mon')];
function prayxProbe() {
    switch (weighted([['throne', 4], ['vlad', 1], ['trouble', 4], ['stack', 2], ['crown', 0.7], ['gift', 2], ['sit', 2.5]])) {
    case 'throne': { const ops = [W('throne'), ANS({ re: 'Analyze throne', keys: ['n'], keep: true })]; if (chance(0.3)) ops.push(...luckUp()); for (let i = 0; i < rng.range(6, 10); i++) ops.push(dx('sit', [{ re: 'Throne sit effect', keys: line(String(rng.range(1, 13))) }, { re: 'For what do you wish', keys: line(pick(['blessed +2 long sword', 'nothing', 'potion of water'])) }, { re: 'Where do you want to be teleported', keys: ['\x1b'] }, DIE_N])); return seq('throne', ops); }
    case 'vlad': { const ops = [['port', pick(['tower1', 'tower2', 'tower3'])], W('throne')]; const effs = sample(['5', '9', '10', '11', '12', '13', '1', '2', '3', '4', '6', '7'], 5); if (chance(0.3)) effs.push('8'); for (const e of effs) ops.push(dx('sit', [{ re: 'Throne sit effect', keys: line(e) }, { re: 'Analyze', keys: ['n'] }, DIE_N]), dx('sit', [{ re: 'Throne sit effect', keys: line(e) }])); return seq('vladThrone', ops); }
    case 'trouble': { const ops = [...pick(TROUBLES)]; if (chance(0.4)) ops.push(W(`${CUR.align} altar`)); ops.push(ANS(DIE_N), PRAY(), ['wait', 4]); if (chance(0.4)) ops.push(PRAY(pick(['y', 'n'])), ['wait', 4]); return seq('trouble', ops); }
    case 'stack': { const ops = [...luckUp()]; for (const t of sample(TROUBLES.slice(6, 17), 4)) ops.push(...t); ops.push(W(`${CUR.align} altar`), ANS(DIE_N), PRAY(), ['wait', 4]); return seq('troubleStack', ops); }
    case 'crown': {
        const ops = [['port', 'strt'], ['keys', ['\x14'], [{ re: 'Override', keys: ['y'] }], [], ['M', pick(['l', 'h', 'j', 'k'])]], ANS({ re: 'adjust\\?', keys: ['y'] }), CHAT, ...luckUp(), W(`${CUR.align} altar`)];
        if (chance(0.5)) ops.push(W(pick(['long sword', 'rusty long sword', 'cursed rusty long sword', 'Vorpal Blade'])), ['keys', ['w'], [{ re: 'What do you want to wield', keys: ['*'] }]]);
        for (let i = 0; i < rng.range(4, 7); i++) ops.push(PRAY(), ['wait', 4]);
        return seq('crown', ops);
    }
    case 'gift': { const ops = [W(`${CUR.align} altar`)]; if (chance(0.3)) ops.push(['intrinsic', pick(['blinded', 'hallucinating']), 40]); for (let i = 0; i < rng.range(4, 7); i++) ops.push(W(pick(['jabberwock corpse', 'black dragon corpse', 'troll corpse', 'ettin corpse']), 'c'), dx('offer', [{ re: 'sacrifice it|offer it|There is', keys: ['y'] }, { re: 'Gift|accept', keys: ['y'] }, { re: 'What do you want to (?:sacrifice|offer)', keys: ['\x1b'] }])); return seq('altarGift', ops); }
    default: { const x = pick([[['poly', 'piercer'], XM()], [MON('hostile owlbear'), ['waitFor', 'grabs you', 8]], [W('pool')], [['poly', 'gremlin'], W('fountain')], [['poly', 'red dragon'], ['keys', ['d', '$']]], [W('towel', 't'), DROP('t')], [['poly', 'python'], W('dagger', 'd'), DROP('d')], [W('cream pie', 'c'), DROP('c')],
        [W('trapped bear trap'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']], [W('spiked pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']], [W('grave')], [W('ice')], [['intrinsic', 'fire resistance', 50], W('fireproof water walking boots', 'b'), U('W', 'b'), W('lava')], [['intrinsic', 'magical breathing', 200], W('pool'), ['stepOff'], ['stepBack']]]); return seq('sitOn', [...x, ANS(DIE_N), dx('sit'), dx('sit')]); }
    }
}
directed('prayx', ['pray.c:fix_worst_trouble', 'pray.c:pleased', 'pray.c:gcrownu', 'pray.c:bestow_artifact', 'sit.c:throne_sit_effect', 'sit.c:special_throne_effect', 'sit.c:dosit'], prayxProbe, [3, 5]);

// shopx: shk.c dopay(), globby_bill_fixup(), sellobj(), buy_container(),
// u_entered_shop(), litter_scatter(), shopdig(), pay_for_damage(),
// make_itemized_bill(), shk_chat(), invent.c dounpaid(), priest.c
// priest_talk(), ghod_hitsu() in Minetown.
function shopxProbe() {
    // Minetown (segOpts dest): object detection, then ^T onto the densest
    // object cluster (directed.mjs shopTele), then pick up there.
    const enter = [W('blessed potion of object detection', 'od'), U('q', 'od'), ['raw', { k: 'shopTele', b14: true }], ['wait', 1], ['keys', [',']], ['raw', { k: 'shopStay', b8: true, n: rng.range(2, 4), pick: true }]];
    const PAY = ['keys', ['p'], [{ re: 'Pay|pay|\\[yn', keys: ['y'], keep: true }], [{ re: 'Pay for|pay', item: '.', confirm: true }]];
    switch (weighted([['bill', 3], ['container', 2], ['sell', 2.5], ['dig', 2.5], ['pit', 1], ['credit', 1.5], ['rob', 2], ['payWhom', 1.5], ['glob', 1], ['temple', 2]])) {
    case 'bill': return seq('shopBill', [...enter, W('5000 gold pieces'), ['keys', ['I', 'u']], ['keys', ['\x1b']], ...(chance(0.3) ? [['intrinsic', 'deafness', 20]] : []), PAY, CHAT, ['keys', ['I', 'u']], ['keys', ['\x1b']]]);
    case 'container': return seq('shopContainer', [...enter, W('sack', 's'), W('5000 gold pieces'), ['keys', [',']], ['raw', { k: 'use', key: 'a', tag: 's' }], ['keys', ['\x1b']], ['keys', ['#', ...'loot', '\n']], PAY, ['keys', ['I', 'u']], ['keys', ['\x1b']]]);
    case 'sell': { const ops = [...enter, W(pick(['3 diamonds', '2 rubies', '5 emeralds']), 'g'), ['keys', ['\x09', ',', '\n']], ANS({ re: 'Sell it|sell|credit|\\[ynaq\\]', keys: [pick(['y', 'n', 'a', 'y'])], keep: true }), DROP('g'), CHAT]; if (chance(0.5)) ops.push(W(pick(['2 diamonds', 'sack', '2 potions of water']), 'h'), ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types', confirm: true }]]); ops.push(CHAT); return seq('shopSell', ops); }
    case 'dig': return seq('shopDig', [...enter, W('wand of digging', 'w'), ANS({ re: 'Pay\\?|pay for|damage', keys: [pick(['y', 'n'])] }), ['raw', { k: 'use8', b8: true, key: 'z', tag: 'w', dir: 'wall' }], W('rock', 'r'), ['wait', 1], ['keys', ['I', 'u']], ['keys', ['\x1b']], ['wait', 8], CHAT]);
    case 'pit': return seq('shopPit', [...enter, ['keys', [',']], W('pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], W('pick-axe', 'p'), U('a', 'p', '>'), ['wait', 6]]);
    case 'credit': return seq('shopCredit', [...enter, W('300 gold pieces'), ['keys', ['d', '1', '0', '0', '$']], ['keys', [',']], PAY, CHAT, ['keys', ['$']]]);
    case 'rob': return seq('shopRob', [...enter, ['keys', [',']], ['keys', ['\x14'], [{ re: 'Override', keys: ['y'] }], [], ['L', 'L', 'J']], ['wait', 3], W('2000 gold pieces'), PAY, CHAT, PAY]);
    case 'payWhom': return seq('payWhom', [['port', 'minetn'], ['intrinsic', 'blinded', 30], ['intrinsic', 'telepathic', 30], ['keys', ['p'], [], [], [pick(['.', 'm', '\x1b', 'l']), '.']], ['keys', ['p'], [], [], ['m', 'm', '.']]]);
    case 'glob': return seq('shopGlob', [...enter, MON('gray ooze'), ['keys', ['w', '-']], ['fight', 6], W('glob of gray ooze', 'g'), DROP('g'), ['keys', [',']], ['dropAny']]);
    default: return seq('temple', [['port', 'minetn'], ['keys', ['\x14'], [{ re: 'Override', keys: ['y'] }], [], ['_', 'l']], W('2000 gold pieces'), ANS({ re: 'How much will you offer', keys: line(pick(['0', '200', '400', '1000', '2000'])) }), CHAT, ...(chance(0.4) ? [ANS({ re: 'Really attack', keys: ['y'] }), ['fight', 1]] : [CHAT])]);
    }
}
directed('shopx', ['shk.c:dopay', 'shk.c:globby_bill_fixup', 'shk.c:sellobj', 'shk.c:buy_container', 'shk.c:u_entered_shop', 'shk.c:litter_scatter', 'shk.c:shopdig', 'shk.c:pay_for_damage', 'shk.c:make_itemized_bill', 'shk.c:shk_chat', 'invent.c:dounpaid', 'priest.c:priest_talk', 'priest.c:ghod_hitsu'], shopxProbe, [2, 3], () => 'minetn');

// ---- directed families E: whips, polearms, throwing, kicking, digging,
// enchanting, wishing, music and the castle drawbridge (apply.c, uhitm.c,
// dothrow.c, dokick.c, dig.c, wield.c, objnam.c, music.c, dbridge.c).

// weapx: apply.c use_whip(), use_pole(), use_grapple(), uhitm.c
// hmon_hitmon_misc_obj(), dothrow.c throwit(), thitmonst(), toss_up(),
// hurtle_step().
const MISC_HIT = [['heavy iron ball', 'w'], ['iron chain', 'w'], ['mirror', 'w'], ['expensive camera', 'w'], ['newt corpse', 'w'], ['cockatrice egg', 't'], ['egg', 't'], ['pyrolisk egg', 't'], ['clove of garlic', 'w'], ['cream pie', 't'],
    ['2 cream pies', 'w'], ['splash of blinding venom', 't'], ['splash of acid venom', 't'], ['ice box', 'w'], ['Bell of Opening', 'w'], ['boulder', 't'], ['figurine of a newt', 'w'], ['tin', 't'], ['credit card', 'w'], ['towel', 'w']];
const TOSS = ['dagger', 'fortune cookie', 'Sting', '3 cream pies', 'cockatrice egg', 'crystal plate mail', 'blessed Bell of Opening', 'rock', 'egg', 'potion of water', 'boulder'];
function weapxProbe() {
    switch (weighted([['disarm', 4], ['whipMisc', 2.5], ['pole', 2.5], ['grapple', 2], ['engulf', 1.5], ['misc', 3], ['aklys', 2], ['throw', 2], ['toss', 2.5], ['hurtle', 2]])) {
    case 'disarm': { const ops = [W('+9 gauntlets of dexterity', 'g'), U('W', 'g'), W('bullwhip', 'b'), U('w', 'b')]; for (let i = 0; i < rng.range(2, 4); i++) ops.push(MON(pick(['soldier', 'sergeant', 'lieutenant', 'hill orc', 'Uruk-hai', 'dwarf', 'watchman'])), ['wait', 1], U('a', 'b', 'mon'), U('a', 'b', 'mon')); return seq('whipDisarm', ops); }
    case 'whipMisc': {
        const ops = [W(pick(['bullwhip', 'uncursed -7 bullwhip']), 'b'), U('w', 'b')];
        switch (weighted([['up', 1], ['lev', 2], ['dex', 1], ['fumble', 1], ['pit', 2], ['blind', 1], ['mimic', 1]])) {
        case 'up': ops.push(U('a', 'b', '<'), ['keys', ['#', ...'force', '\n']], U('a', 'b', '\x1b')); break;
        case 'lev': ops.push(W(pick(['pool', 'lava', 'pony corpse', 'rock'])), ['intrinsic', 'levitating', 20], U('a', 'b', '>'), U('a', 'b', '.')); break;
        case 'dex': ops.push(W('cursed -10 gauntlets of dexterity', 'g'), U('W', 'g'), U('a', 'b', pick(dirKeys))); break;
        case 'fumble': ops.push(['intrinsic', 'fumbling', 50], U('a', 'b', pick(dirKeys)), U('a', 'b', pick(dirKeys)), U('a', 'b', pick(dirKeys))); break;
        case 'pit': ops.push(...terrainAhead(pick(['fountain', 'boulder', 'throne'])), W('pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], W('+9 gauntlets of dexterity', 'g'), U('W', 'g'), U('a', 'b', 'fwd'), U('a', 'b', pick(dirKeys))); break;
        case 'blind': ops.push(MON('jackal'), ['intrinsic', 'blinded', 10], U('a', 'b', 'mon')); break;
        default: ops.push(MON('giant mimic'), U('a', 'b', 'rand'), U('a', 'b', 'rand'));
        }
        return seq('whipMisc', ops);
    }
    case 'pole': {
        const p = pick(['halberd', 'halberd', 'Snickersnee', 'ranseur', 'glaive']); const ops = [W(p, 'p'), U('w', 'p')];
        const tgt = pick(['sleeping blue jelly', 'sleeping blue jelly', 'peaceful gnome lord', 'statue', 'boulder', 'fountain']);
        let gp = ['m', '.'];
        if (tgt === 'statue' || tgt === 'boulder' || tgt === 'fountain') { ops.push(W(tgt === 'statue' ? 'statue trap' : tgt), ['stepOff'], ['keys', ['@fwd']]); gp = ['@back', '@back', '.']; } else if (tgt === 'blind') { ops.push(['intrinsic', 'blinded', 10]); gp = ['l', 'l', '.']; } else ops.push(MON(tgt), ['stepOff']);
        ops.push(ANS({ re: 'Really attack', keys: ['n'] }));
        for (let i = 0; i < 3; i++) ops.push(['raw', { k: 'gp', b14: true, keys: gp }], ['raw', { k: 'use', key: 'a', tag: 'p' }]);
        return seq(`pole:${tgt}`, ops);
    }
    case 'grapple': { const ops = [W('grappling hook', 'g'), MON(pick(['newt', 'sleeping titan', 'jackal']))]; if (chance(0.3)) ops.push(['intrinsic', 'blinded', 10]); for (let i = 0; i < rng.range(4, 8); i++) ops.push(['raw', { k: 'gp', b14: true, keys: pick([['m', '.'], ['m', '.'], ['l', 'l', 'l', '.'], ['l', '.'], ['h', 'h', '.']]) }], ['raw', { k: 'use', key: 'a', tag: 'g' }]); return seq('grapple', ops); }
    case 'engulf': { const ops = [W('bullwhip', 'b'), U('w', 'b'), W('halberd', 'h'), W('grappling hook', 'g'), W('aklys', 'k'), MON('fog cloud'), ['waitFor', 'engulfs you', 12], U('a', 'b', 'h'), ['raw', { k: 'use', key: 'a', tag: 'h' }], ['keys', ['\x1b']], ['raw', { k: 'use', key: 'a', tag: 'g' }], ['keys', ['\x1b']], U('w', 'k'), U('t', 'k', 'h')]; return seq('engulfedWeapons', ops); }
    case 'misc': { const [o, how] = pick(MISC_HIT); const m = /cockatrice/u.test(o) ? 'newt' : pick(['newt', 'kobold zombie', 'acid blob', 'imp', 'floating eye', 'sleeping chickatrice', 'jackal']); const ops = [W(o, 'o'), MON(m)]; if (/cream pie/u.test(o) && chance(0.4)) ops.push(['intrinsic', 'blinded', 20]); if (how === 'w') ops.push(U('w', 'o'), ['fight', 2]); else ops.push(U('t', 'o', 'mon'), U('t', 'o', 'mon')); return seq(`miscHit:${o}`, ops); }
    case 'aklys': { const ops = [W('aklys', 'a'), U('w', 'a'), ['intrinsic', 'confused', 20]]; for (let i = 0; i < 3; i++) ops.push(['keys', ['f', pick(dirKeys)]], ['keys', [',']], U('w', 'a')); return seq('aklysConfused', ops); }
    case 'throw': return pick([seq('boomerang', [['port', 'bigrm'], W('+9 gauntlets of dexterity', 'g'), U('W', 'g'), W('boomerang', 'b'), U('t', 'b', pick(dirKeys)), U('t', 'b', pick(dirKeys))]), seq('giantBoulder', [['poly', 'stone giant'], W('boulder', 'b'), MON('jackal'), U('t', 'b', 'mon')]),
        seq('mjollnir', [W('gauntlets of power', 'g'), U('W', 'g'), W('Mjollnir', 'm'), U('w', 'm'), ['keys', ['f', pick(dirKeys)]], ['keys', ['f', pick(dirKeys)]]]), seq('throwBall', [W('uncursed scroll of punishment', 'p'), U('r', 'p'), MON('newt'), ['keys', ['t'], [{ re: 'What do you want to throw', keys: ['*'] }, { re: 'In what direction', keys: ['h'] }], [{ re: '.', item: 'heavy iron ball' }]]]),
        seq('cursedArrows', [W('bow', 'b'), U('w', 'b'), W('cursed 20 arrows', 'a'), ...Array.from({ length: 6 }, () => U('f', 'a', pick(dirKeys)))]), seq('unicornGem', [MON(pick(['sleeping white unicorn', 'tame gray unicorn', 'black unicorn'])), W('ruby', 'r'), U('t', 'r', 'mon')]),
        seq('throwLeader', [['port', 'strt'], ['keys', ['\x14'], [{ re: 'Override', keys: ['y'] }], [], ['m', 'l']], W('Bell of Opening', 'b'), U('t', 'b', 'mon')]), seq('cockEngulf', [W('leather gloves', 'g'), U('W', 'g'), W('cockatrice corpse', 'c'), MON('purple worm'), ['waitFor', 'swallows you|engulfs you', 10], U('t', 'c', 'h')])]);
    case 'toss': { const ops = []; if (chance(0.3)) ops.push(W(pick(['elven leather helm', 'helmet']), 'h'), U('W', 'h')); if (chance(0.15)) ops.push(['poly', pick(['vampire', 'xorn'])]); for (const t of sample(TOSS, rng.range(2, 3))) ops.push(W(t, 't'), ANS(DIE_N), U('t', 't', '<'), U('t', 't', '<')); return seq('tossUp', ops); }
    default: { const t = pick(['iron bars', 'magic portal', 'vibrating square', 'fire trap', 'pit', 'web', 'trapped bear trap', 'squeaky board']); const ops = [W(t), ['stepOff'], ['intrinsic', 'levitating', 10], W('5 daggers', 'd')]; if (chance(0.25)) ops.push(W('uncursed scroll of punishment', 'p'), U('r', 'p')); ops.push(['raw', { k: 'use', key: 't', tag: 'd', dir: 'fwd' }]); return seq(`hurtle:${t}`, ops); }
    }
}
directed('weapx', ['apply.c:use_whip', 'apply.c:use_pole', 'apply.c:use_grapple', 'uhitm.c:hmon_hitmon_misc_obj', 'dothrow.c:throwit', 'dothrow.c:thitmonst', 'dothrow.c:toss_up', 'dothrow.c:hurtle_step'], weapxProbe, [5, 8]);

// kickx: dokick.c kick_nondoor(), really_kick_object(), ghitm(),
// impact_drop().
function kickxProbe() {
    switch (weighted([['tree', 2.5], ['sink', 2.5], ['throne', 1.5], ['grave', 1.5], ['misc', 1.5], ['object', 3], ['gold', 2]])) {
    case 'tree': { const ops = [...terrainAhead('tree')]; for (let i = 0; i < rng.range(10, 14); i++) ops.push(kick('@fwd')); return seq('kickTree', ops); }
    case 'sink': { const ops = [...terrainAhead('sink')]; if (chance(0.3)) ops.push(['intrinsic', 'deafness', 40]); for (let i = 0; i < rng.range(15, 25); i++) ops.push(kick('@fwd')); return seq('kickSink', ops); }
    case 'throne': { const ops = []; if (chance(0.5)) ops.push(...luckUp()); ops.push(...terrainAhead('throne')); for (let i = 0; i < rng.range(8, 12); i++) ops.push(kick('@fwd')); return seq('kickThrone', ops); }
    case 'grave': { const ops = [...terrainAhead('grave')]; for (let i = 0; i < 8; i++) ops.push(kick('@fwd')); return seq('kickGrave', ops); }
    case 'misc': { const t = pick(['altar', 'fountain', 'iron bars', 'ladder', 'tree']); const ops = []; if (t === 'fountain') ops.push(W('low boots', 'b'), U('W', 'b')); ops.push(...terrainAhead(t)); if (chance(0.5)) { ops.push(['stepOff'], W('wall'), ['stepBack'], ['intrinsic', 'levitating', 30]); } ops.push(kick('@fwd'), kick('@fwd'), kick('@fwd')); return seq(`kick:${t}`, ops); }
    case 'object': {
        const o = pick(['dagger', 'greased dagger', 'Mjollnir', 'trapped locked large box', 'trapped large box', '1000 gold pieces', 'boulder', 'cockatrice corpse', 'egg', 'potion of water', 'large box']);
        const under = pick(['', 'pit', 'pool', 'ice', 'statue trap', 'wall']);
        const ops = [];
        if (chance(0.25)) ops.push(['intrinsic', 'fumbling', 30]);
        if (under) ops.push(W(under));
        ops.push(W(o, 'o'), DROP('o'), ['stepOff'], kick('@back'), kick('@back'), kick('@back'));
        if (chance(0.3)) ops.push(['port', 'air'], W('dagger', 'x'), DROP('x'), ['stepOff'], kick('@back'));
        return seq(`kickObj:${o}`, ops);
    }
    default: { const m = pick(['soldier', 'peaceful soldier', 'sergeant', 'lieutenant', 'captain', 'hostile watchman', 'peaceful watchman']); const ops = [W(`${pick([50, 400, 1000, 5000])} gold pieces`, 'g'), MON(m)]; if (chance(0.3)) ops.push(...zapAt('wand of sleep', 'mon')); ops.push(U('t', 'g', 'mon')); return seq(`ghitm:${m}`, ops); }
    }
}
directed('kickx', ['dokick.c:kick_nondoor', 'dokick.c:really_kick_object', 'dokick.c:ghitm', 'dokick.c:impact_drop'], kickxProbe, [4, 6]);

// digx: dig.c dig(), digactualhole(), dighole(), use_pick_axe2(), wield.c
// chwepon(), objnam.c readobjnam(), readobjnam_postparse1(),
// wizterrainwish(), music.c do_earthquake(), do_pit(), do_improvisation().
const WISHES = ['shield called foo', 'scroll labelled XYZ', '2 pairs of low boots', 'set of gray dragon scales', 'sets of gray dragon scales', 'glob', 'globs', 'newts corpse', "homunculus' corpse", "newt's corpse", 'newt', 'grey spellbook',
    'studded leather armour', 'holy water', 'paperback book', 'paperback spellbook', 'unlabeled spellbook', ')', 'versus poison amulet', 'oval amulet', 'blue gem', 'broken glass', 'gray ooze corpse', '6 globs of gray ooze', 'historic statue of a newt',
    'splash of acid venom', 'long worm tail corpse', 'werejackal corpse', 'acolyte corpse', 'poisoned food ration', 'empty bag of tricks', 'broken large box', 'very heavy iron ball', '+7 long sword', '+5 ring of protection', 'cursed -3 ring of gain strength',
    'blessed rustproof +2 dwarvish mithril coat', 'diluted potion of see invisible', 'lit candle', 'partly eaten apple', 'tin of spinach', 'empty tin', 'tin of newt meat', 'trapped chest', '3 uncursed eggs', 'cheap plastic imitation of the Amulet of Yendor', 'Amulet of Yendor',
    'figurine of a cockatrice', 'statue of Medusa', 'wand of wishing (0:3)', '2 blessed scrolls of genocide', 'magic marker (0:0)', 'Excalibur', 'The Eye of the Aethiopica', 'gray stone', 'loadstone', 'touchstone', 'secret corridor', 'floor', 'doorless door', 'wall', 'moat', 'drawbridge'];
const CHWEP = [['cursed tin opener', 'uncursed'], ['2 worm teeth', 'uncursed'], ['crysknife', 'cursed'], ['Sting', 'cursed'], ['+6 dagger', 'uncursed'], ['-6 dagger', 'cursed'], ['+9 long sword', 'blessed'], ['cursed -3 long sword', 'blessed'], ['5 +3 darts', 'uncursed']];
function digxProbe() {
    switch (weighted([['fumble', 1.5], ['dig', 3], ['hole', 2], ['axe', 2], ['chwep', 3], ['wish', 3], ['quake', 2], ['improv', 2]])) {
    case 'fumble': return seq('digFumble', [W('cursed pick-axe', 'p'), U('w', 'p'), ['intrinsic', 'fumbling', 100], U('a', 'p', '>'), U('a', 'p', '>'), U('a', 'p', pick(dirKeys))]);
    case 'dig': { const t = pick(['undiggable wall', 'statue of a newt', 'statue trap', 'boulder', 'wall', 'secret door', 'trapped closed door', 'web', 'iron bars', 'tree', 'squeaky board', 'trapped bear trap']); const ops = [W(pick(['pick-axe', 'dwarvish mattock', '-7 pick-axe']), 'p')]; if (t === 'secret door' || t === 'trapped closed door') ops.push(...doorHere(t), U('a', 'p', 'back')); else if (t === 'squeaky board' || t === 'trapped bear trap') ops.push(...(chance(0.4) ? [['port', 'valley']] : []), W(t), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack'], U('a', 'p', '>')); else ops.push(...terrainAhead(t), U('a', 'p', 'fwd')); ops.push(['wait', 3]); return seq(`dig:${t}`, ops); }
    case 'hole': { const x = pick([[W('magic trap')], [W('boulder')], [W(`${CUR.align} altar`)], [['intrinsic', 'levitating', 10], ['port', 'valley']], [W('pool')], [W('3 daggers', 'd'), DROP('d'), MON('6 newts')]]); const w = pick(['wand of digging', 'wand of digging (0:8)']); const brk = chance(0.35) && !/boulder/u.test(JSON.stringify(x)); /* D11 */ return seq('dighole', [...x, W(w, 'w'), ...(brk ? [ANS(BREAK), U('a', 'w')] : [U('z', 'w', '>')]), ['wait', 2]]); }
    case 'axe': { const ops = [W('axe', 'a'), U('w', 'a')]; const t = pick(['tree', 'boulder', 'wall', 'undiggable tree']); ops.push(...terrainAhead(t), U('a', 'a', 'fwd'), U('a', 'a', 'fwd'), ['wait', 4]); if (chance(0.3)) ops.push(['port', 'earth'], W('blessed pick-axe', 'p'), U('a', 'p', pick(dirKeys))); return seq(`axe:${t}`, ops); }
    case 'chwep': { const [w, b] = pick(CHWEP); const ops = [W(w, 'w'), U('w', 'w'), ['keys', ['\x09', ',', '\n']]]; if (chance(0.25)) ops.push(['intrinsic', 'blinded', 15]); ops.push(W(`${b} scroll of enchant weapon`, 's'), U('r', 's')); return seq(`chwepon:${w}`, ops); }
    case 'wish': { const ops = [ANS({ re: 'Override|\\[yn', keys: ['y'], keep: true })]; for (const w of sample(WISHES, rng.range(4, 7))) ops.push(W(w), ANS({ re: 'For what do you wish', keys: ['\x1b'] })); if (chance(0.15)) ops.push(['port', 'rogue'], W('wall'), W('door')); return seq('wishStrings', ops); }
    case 'quake': { const ops = [W('drum of earthquake (0:30)', 'd')]; for (const f of sample(['fountain', 'sink', `${CUR.align} altar`, 'grave', 'throne', 'boulder', 'pool'], 3)) ops.push(['stepOff'], W(f)); ops.push(['stepOff'], MON('4 newts')); if (chance(0.3)) ops.push(W('pit'), ['stepOff'], ANS({ re: 'Really', keys: ['y'] }), ['stepBack']); for (let i = 0; i < rng.range(3, 6); i++) ops.push(U('a', 'd')); return seq('earthquake', ops); }
    default: { const i = pick(['stunned', 'confused', 'hallucinating', 'deafness']); const inst = pick(['wooden flute', 'tooled horn', 'bugle', 'magic harp', 'wooden harp', 'fire horn', 'frost horn', 'leather drum', 'magic flute']); return seq(`improv:${inst}`, [['intrinsic', i, 30], W(inst, 'f'), ANS({ re: 'Improvise', keys: ['y'] }, { re: 'In what direction', keys: [pick(['.', '\x1b', 'h'])] }, { re: 'What tune', keys: line('CDEFG') }), U('a', 'f'), ['intrinsic', 'confused', 5], U('a', 'f')]); }
    }
}
directed('digx', ['dig.c:dig', 'dig.c:digactualhole', 'dig.c:dighole', 'dig.c:use_pick_axe2', 'wield.c:chwepon', 'objnam.c:readobjnam', 'objnam.c:readobjnam_postparse1', 'objnam.c:wizterrainwish', 'music.c:do_earthquake', 'music.c:do_pit', 'music.c:do_improvisation'], digxProbe, [5, 8]);

// bridgex: the castle drawbridge (dbridge.c destroy_drawbridge(),
// do_entity(), e_died(), music.c do_play_instrument() passtune, dig.c
// dighole() on the bridge, objnam.c wizterrainwish() under it).
function bridgexProbe() {
    const front = (out = 6) => ['raw', { k: 'castleFront', b14: true, out }];
    const ops = [W('wand of opening', 'o'), W('wand of locking', 'l'), W('wand of striking', 's'), W('wooden flute', 'f'), ANS({ re: 'Override|Really', keys: ['y'], keep: true }, DIE_N)];
    if (chance(0.5)) ops.push(W('uncursed scroll of genocide', 'g'), ANS({ re: 'want to genocide', keys: line('giant eel') }), U('r', 'g'));
    ops.push(front(), dx('wizwhere'), ['keys', ['\x1b']]);
    for (const step of sample(['tune', 'tune', 'crush', 'xorn', 'standoff', 'terrain', 'destroy', 'dig'], rng.range(3, 5))) {
        switch (step) {
        case 'tune': ops.push(ANS({ re: 'Improvise', keys: ['n'] }, { re: 'What tune are you playing', keys: chance(0.6) ? ['@tune'] : line(pick(['AAAAA', 'ABCDE', 'CDEFG', 'GGGGG'])) }, { re: 'Play the passtune', keys: ['y'] }), U('a', 'f')); break;
        case 'crush': ops.push(['intrinsic', 'levitating', 15], front(5), U('z', 'o', 'cin'), U('z', 'l', '>'), front()); break;
        case 'xorn': ops.push(front(), U('z', 'o', 'cin'), ['poly', 'xorn'], ['keys', ['@cin']], U('z', 'l', '>'), U('z', 'o', '>'), U('z', 'l', '>'), front(), ['poly', 'dwarf']); break;
        case 'standoff': ops.push(front(), U('z', 'o', 'cin'), ['keys', ['@cin']], MON('4 newts'), U('z', 'l', '>'), front()); break;
        case 'terrain': ops.push(front(), U('z', 'o', 'cin'), ['keys', ['@cin']], W(pick(['moat', 'lava', 'ice', 'floor'])), W(pick(['moat', 'ice', 'floor'])), U('z', 'l', '>'), front()); break;
        case 'dig': ops.push(front(), U('z', 'o', 'cin'), ['keys', ['@cin', '@cin']], W('pick-axe', 'p'), U('a', 'p', '>'), ['wait', 3], W('wand of digging', 'd'), U('z', 'd', '>'), front()); break;
        default: ops.push(front(), ...pick([[U('z', 's', 'cin')], [U('z', 'o', 'cin'), ['keys', ['@cin']], MON('4 newts'), U('z', 's', '>')], [U('z', 'o', 'cin'), ['keys', ['@cin', '@cin']], W('wand of digging', 'd'), U('z', 'd', '>')]]));
        }
    }
    return seq('drawbridge', ops);
}
directed('bridgex', ['dbridge.c:destroy_drawbridge', 'dbridge.c:do_entity', 'dbridge.c:e_died', 'music.c:do_play_instrument', 'dig.c:dighole'], bridgexProbe, [1, 1], () => 'castle');

// ---- directed family F: commands with rare arguments (do.c dodown(),
// goto_level(), teleport.c dotelecmd(), level_tele(), invent.c
// doorganize_core(), display_used_invlets(), iactions.c itemactions(),
// itemactions_pushkeys(), insight.c vanqsort_cmp(), weapon_insight()).
function cmdxProbe() {
    switch (weighted([['down', 4], ['tele', 2], ['ltele', 2], ['adjust', 2], ['iact', 3], ['vanq', 1.5], ['insight', 1.5]])) {
    case 'down': {
        switch (weighted([['hole', 2], ['huge', 1.5], ['castle', 1], ['valley', 1], ['piercer', 1], ['lev', 1.5], ['pet', 1]])) {
        case 'hole': return seq('downHole', [W(pick(['hole', 'trap door'])), ['wait', 1], ['keys', ['>']], ['wait', 2]]);
        case 'huge': return seq('downHuge', [['poly', pick(['titan', 'purple worm', 'mastodon'])], W('hole'), ANS({ re: 'Try to squeeze', keys: [pick(['y', 'y', 'n'])] }), ['keys', ['>']], ['keys', ['>']], ['wait', 2]]);
        case 'castle': return seq('downCastle', [['port', 'castle'], W('hole'), ['keys', ['>']], ['wait', 2]]);
        case 'valley': return seq('downValley', [['port', 'valley'], ['raw', { k: 'toStairs', b8: true, sym: '>' }], ANS({ re: 'Are you sure you want to enter', keys: [pick(['y', 'n'])] }), ['keys', ['>']], ['wait', 2]]);
        case 'piercer': return seq('downPiercer', [['poly', pick(['piercer', 'lurker above'])], XM(), ['keys', ['>']], ['wait', 2]]);
        case 'lev': return seq('downLev', [W(pick(['blessed potion of levitation', 'ring of levitation', 'levitation boots']), 'l'), ...(chance(0.5) ? [U('q', 'l')] : [ANS({ re: 'ring-finger|Which ring', keys: ['r'] }), U(chance(0.5) ? 'P' : 'W', 'l')]), ...(chance(0.3) ? [['port', pick(['air', 'water'])]] : []), ['keys', ['>']], ['keys', ['>']], ['intrinsic', 'blinded', 5], ['keys', ['>']]]);
        default: return seq('downPet', [MON('tame kitten'), W('leash', 'l'), U('a', 'l', 'mon'), ['stepOff'], ['stepOff'], ['keys', ['_', '>', '.']], ['keys', ['>']]]);
        }
    }
    case 'tele': return seq('mTele', [['keys', ['m', '\x14', pick(['n', 's', 't', 'w', '\x1b', '\n'])], [{ re: 'Override|Really', keys: ['y'] }], [], [pick(dirKeys), '.']], ['wait', 1]]);
    case 'ltele': return seq('levelTele', [['keys', ['\x16'], [{ re: 'To what level do you want to teleport', keys: line(pick(['0', '-1', '-5', '99', '?', 'random', '1', 'x', '60', '+3'])) }, { re: 'Go to Nowhere|Are you sure', keys: [pick(['y', 'n'])] }, { re: 'Override', keys: ['y'] }]], ['keys', ['\x1b']], ['wait', 1]]);
    case 'adjust': { const ops = [W('7 daggers', 'a'), W('5 darts', 'b')]; for (let i = 0; i < 3; i++) ops.push(['keys', ['#', ...'adjust', '\n'], [{ re: 'What do you want to adjust', keys: [pick(['a', 'b', '$', '?', '*', '-'])] }, { re: 'Adjust letter to what', keys: [pick(['a', 'b', 'c', 'z', 'A', '?', '\x1b'])] }]]); ops.push(['keys', ['#', ...'adjust', '\n'], [{ re: 'What do you want to adjust', keys: ['2', 'a'] }, { re: 'Adjust letter to what', keys: ['q'] }]]); return seq('adjust', ops); }
    case 'iact': { const it = pick(['bullwhip', 'long sword', 'leather armor', 'ring of adornment', 'amulet of ESP', 'potion of water', 'scroll of light', 'wand of light', 'spellbook of light', 'apple', 'tin opener', 'blindfold', 'lamp', 'magic marker', 'crystal ball', 'unicorn horn', 'bugle', 'towel', 'saddle', 'leash', 'rock', 'gold piece']); const act = pick(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'w', 'W', 'P', 'R', 'T', 'x', 'X']); return seq(`iact:${it}`, [W(it, 'i'), ['keys', ['i'], [{ re: 'direction|What|\\?', keys: ['\x1b'] }], [{ re: '.', item: it.split(' ').slice(-1)[0] }]], ['keys', [act]], ['keys', ['\x1b']], ['keys', ['\x1b']]]); }
    case 'vanq': { const ops = []; for (let i = 0; i < 3; i++) ops.push(MON(`${rng.range(1, 3)} ${pick(['newt', 'jackal', 'gnome', 'kobold', 'giant rat', 'gecko', 'acid blob'])}`), ['fight', 3]); ops.push(['keys', ['m', '#', ...'vanquished', '\n'], [], [{ re: 'sort|Sort|order', item: pick(['alpha', 'count', 'level', 'class', 'trad', 'difficulty']) }]], ['keys', ['\x1b']], dx('vanquished'), ['keys', ['\x1b']]); return seq('vanquished', ops); }
    default: { const ops = []; for (const w of sample(['Sting', 'Excalibur', 'long sword', 'two-handed sword', 'bow', 'dagger', 'quarterstaff', 'Magicbane', 'Mjollnir', 'unicorn horn', 'pick-axe'], 2)) ops.push(W(w, 'w'), U('w', 'w'), ['keys', ['#', ...'enhance', '\n']], ['keys', ['\x1b']]); ops.push(['keys', ['#', ...'twoweapon', '\n']], ['keys', ['\x18']], ['keys', ['\x1b']], ['keys', ['m', '\x18']], ['keys', ['\x1b']]); return seq('weaponInsight', ops); }
    }
}
directed('cmdx', ['do.c:dodown', 'do.c:goto_level', 'teleport.c:dotelecmd', 'teleport.c:level_tele', 'invent.c:doorganize_core', 'invent.c:display_used_invlets', 'iactions.c:itemactions', 'iactions.c:itemactions_pushkeys', 'insight.c:vanqsort_cmp', 'insight.c:weapon_insight', 'insight.c:status_enlightenment'], cmdxProbe, [5, 8]);


if (arg('--targets-out', '')) fs.writeFileSync(arg('--targets-out', ''), `${JSON.stringify(Object.fromEntries(Object.entries(DIRECTED).map(([k, v]) => [k, v.targets])), null, 1)}\n`);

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
    if (FAMILIES14_NEW.includes(family)) {
        // Batch 14: the targeted thing happens on Dlvl 5-20, after a raised
        // experience level and armour, not at the start.
        if (segIdx === 0) {
            o.levelchange = chance(0.85) ? rng.range(8, 20) : null;
            if (family === 'deepplay') o.dest = chance(0.8) ? rng.range(10, 30) : pick(['medusa', 'castle', 'valley', 'juiblex', 'orcus', 'bigrm', 'minend']);
            else if (family === 'luaprog') o.dest = chance(0.6) ? DEEP() : pick(['minetn', 'oracle', 'bigrm', 'soko1', 'soko3', 'medusa', 'castle', 'valley', 'minend', 'knox', 'rogue', 'strt', 'fila', 'loca', 'juiblex', 'wizard1', 'fakewiz1', 'sanctum', 'earth', 'water', 'astral']);
            else if (!['towerx', 'branchsv'].includes(family)) o.dest = chance(0.85) ? DEEP() : pick(['minetn', 'oracle', 'bigrm', 'soko1', 'medusa', 'castle', 'valley', 'minend', 'knox']);
            o.before = rng.range(5, 30);
            if (DIRECTED[family]?.dest) o.dest = DIRECTED[family].dest();
        } else o.before = rng.range(0, 10);
        o.between = [2, 10];
        const [lo, hi] = PROBES[family];
        const n = segIdx === 0 ? rng.range(lo, hi) : Math.max(1, Math.round(rng.range(lo, hi) / 2));
        o.probes = Array.from({ length: n }, () => (family === 'branchsv' ? branchsvProbe(segIdx) : SCENARIO[family]()));
        return o;
    }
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
        return chance(0.85) ? SCENARIO[family]() : SCENARIO[pick(SCENARIO_FAMILIES)]();
    });
    if (family === 'endx') o.probes.push(endProbe());
    return o;
}


// Batch 14: configuration lines that make C stop on its "N errors in"
// summary leave the recorder's cursor on that screen for the rest of the
// game, so the bot plays blind (12-28% of batch 13's games). Leave out
// lines C would reject: regexes the port's glibc regcomp() rejects, unknown
// message types and colours, percent rules on fields without a maximum,
// numeric rules on text fields, and a boulder symbol that is a monster's.
const { regex_init, regex_compile } = await import((await import('node:url')).pathToFileURL(arg('--regex-js', process.env.SYNTH_REGEX_JS || path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', 'js', 'posixregex.js'))).href);
const rxOk = (p) => regex_compile(p, regex_init());
const HL_TEXT = new Set(['title', 'alignment', 'hunger', 'carrying-capacity', 'dungeon-level', 'version', 'condition']);
function rcLineOk(l) {
    if (/^MSGTYPE\s*=\s*bogus|nosuchcolor/u.test(l)) return false;
    const m = l.match(/^(MSGTYPE=\w+ |MENUCOLOR=|AUTOPICKUP_EXCEPTION=)"(.*)"(?:=[^"]*)?$/u);
    if (m) return rxOk(m[1].startsWith('AUTO') ? m[2].replace(/^[<>]/u, '') : m[2]);
    const h = l.match(/^OPTIONS=hilite_status:([a-z-]+)\/(.*)$/u);
    if (h) {
        const [, f, rule] = h;
        for (const part of rule.split('/')) {
            const pm = part.match(/^([<>]=?|=)?(-?\d+)(%)?$/u);
            if (!pm) continue;
            if (HL_TEXT.has(f)) return false;
            if (pm[3] && (!['hitpoints', 'power'].includes(f) || +pm[2] < 1 || +pm[2] > 99)) return false;
            if (!pm[3] && +pm[2] < 1 && f !== 'armor-class') return false;
        }
        if (f === 'characteristics' && /%/u.test(rule)) return false;
    }
    return true;
}

function game(i, family) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const character = nextCharacter();
    CUR = character;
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
    if (family === 'regex2') { lines.push(...regex2Lines()); if (!tokens.includes('menucolors')) tokens.push('menucolors'); if (chance(0.6)) tokens.push('autopickup', `pickup_types:${pick(['$', 'all', '$?!/', '%(['])}`); if (chance(0.4)) tokens.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`); rcKind += '+regex2'; }
    if (family === 'usym') { const withSet = chance(0.8); lines.push(...(chance(0.5) ? usymLines() : usym2Lines(withSet))); if (withSet) tokens.push(`symset:${pick(['Enhanced1', 'Enhanced2', 'DECgraphics', 'curses', 'plain', 'Default Symbols'])}`); rcKind += '+usym'; }
    if (family === 'msghide') { lines.push(...msghideLines()); if (chance(0.4)) tokens.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`); rcKind += '+msghide'; }
    if (family === 'u8text' && chance(0.4)) { tokens.push(`fruit:${pick(U8)}`); rcKind += '+u8fruit'; }
    if (family === 'statusopt') { if (chance(0.7)) { const n = rng.range(2, 8); for (let k = 0; k < n; k++) lines.push(hiliteLine()); tokens.push(`statushilites:${pick([1, 3, 5, 10])}`); } for (const [o, p] of [['showexp', 0.4], ['time', 0.4], ['showscore', 0.3], ['hitpointbar', 0.3]]) if (chance(p)) tokens.push(o); if (chance(0.5)) tokens.push(`statuslines:${pick([2, 3])}`); rcKind += '+status'; }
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
    lines = lines.filter(rcLineOk); tokens = tokens.filter((t) => t !== 'boulder:@');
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
    } else if (family === 'longsave' || family === 'branchsv') {
        // Batch 14: 3-6 segments, each but the last ending in a save.
        const nseg = family === 'longsave' ? rng.range(4, 6) : rng.range(3, 4);
        let dt = date.dt; let left = total + 300;
        for (let k = 0; k < nseg; k++) {
            const keys = k === nseg - 1 ? left : Math.round(left / (nseg - k) * (0.7 + 0.5 * rng.next()));
            left -= keys;
            segments.push({ seed: newSeed(), datetime: dt, keys, end: k === nseg - 1 ? 'stop' : 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, k, ctx) });
            dt = laterDatetime(dt);
        }
    } else if (family === 'luaprog' && chance(0.45)) {
        const k0 = Math.round(total * (0.5 + 0.2 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, ctx) });
    } else if (family === 'luasave' || (family !== 'flipmake' && chance(0.12))) {
        const k0 = Math.round(total * (0.4 + 0.3 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, ctx) });
    } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, ctx) });
    const kinds = (segments[0].modeOpts.probes || []).map((p) => p.name);
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`.replace(/\s+/gu, '_');
    return { id, family, variant, bot: true, continueOnDeath: family !== 'bonesshk', twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant, ...new Set(kinds)].slice(0, 12), dateKind: date.kind, character, botSeed, segments };
}

// Refuse a game whose bot could type a character above U+00FF: the
// recorder's keyByte() sends one byte per key, as the judge's sessions give
// it, and refuses such a key mid-game. Every string the bot may type is
// checked; screen patterns (re, $re, item), labels and the rc file, which
// are never typed, are not.
const NOT_TYPED = new Set(['nethackrc', 're', '$re', 'item', 'character', 'rcSource', 'sources', 'variant', 'family', 'id', 'name']);
function assertOneByteKeys(g) {
    const walk = (v, at) => {
        if (v instanceof RegExp) return;
        if (typeof v === 'string') {
            for (const ch of v) if (ch.codePointAt(0) > 0xff) throw new Error(`game ${g.id} (${g.family}): ${at} holds ${JSON.stringify(ch)}, above U+00FF`);
        } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
        else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!NOT_TYPED.has(k)) walk(x, `${at}.${k}`);
    };
    walk(g.segments, 'segments');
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
    const g = game(i, f);
    assertOneByteKeys(g);
    out.push(JSON.stringify(g, (k, v) => (v instanceof RegExp ? { $re: v.source } : v)));
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
