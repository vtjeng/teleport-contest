// Generate batch 7 game specifications for bot/play.mjs (closed-loop play).
// Usage: node bot-late-game.mjs --count 3000 --seed 20261107 [--out inputs/games.jsonl] [--start 1] [--prefix g]
// Six families in equal shares, assigned in turn (see FAMILIES): deep
// (late-game and special levels: Medusa, the Castle, Gehennom, the Wizard's
// Tower, Vlad's Tower, the Quest, the Planes, vault guards and Fort
// Ludios), poly (polyself into many forms and use their abilities,
// polymorph traps, potions, wands and sinks, lycanthropy), gods (altars of
// each alignment, sacrifice, prayer, luck, gifts and conversion), artifacts
// (wishes in many phrasings, every artifact, #invoke, artifact combat),
// hazards (stoning, sliming, strangling, illness, engulfing, level drain,
// seduction, drowning, punishment, lycanthropy, cursed items) and tools
// (apply every kind of tool, containers, writing, charging, alchemy). Every
// family plays in debug mode, which batch 6 showed reaches what ordinary
// play does not. The batch 4-6 measurement that chose them is in README.md.
// Characters cycle through every valid role/race/gender/alignment
// combination in shuffled rounds. Deterministic for a given --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261107'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Arda', 'Borin', 'Celes', 'Dunmor', 'Eowyn', 'Faramir', 'Gilda', 'Hurin', 'Ioreth', 'Jarl', 'Kestrel', 'Lorien', 'Mirabel', 'Nimue', 'Orrin', 'Pell', 'Quill', 'Rhosyn', 'Sabra', 'Tamsin'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
function sample(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(rng.int(a.length), 1)[0]); return out; }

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

// ---- families and their kits
const FAMILIES = ['deep', 'poly', 'gods', 'artifacts', 'hazards', 'tools'];
// Gear for deep levels (wished, then worn or put on).
const GEAR = [['blessed amulet of life saving', 4], ['blessed amulet of reflection', 2], ['blessed +2 speed boots', 2], ['blessed fixed +2 gauntlets of power', 1],
    ['blessed +2 helm of telepathy', 1], ['blessed ring of free action', 2], ['blessed ring of levitation', 1], ['blessed ring of regeneration', 1],
    ['blessed rustproof +3 shield of reflection', 1], ['blessed +2 jumping boots', 0.5], ['blessed ring of conflict', 0.5], ['blessed ring of fire resistance', 0.5]];
const POTIONS = ['3 blessed potions of full healing', '2 blessed potions of extra healing', 'blessed potion of gain level', '4 potions of healing'];
// Level-teleport targets from the debug-mode level menu (dungeon.c
// print_dungeon names). 'vault' teleports to a numbered level between 11
// and 20 and looks for a vault there (the first vault made below level 10
// in debug mode holds the Fort Ludios portal, mklev.c mk_knox_portal).
const DEEP_LEVELS = [['medusa', 3], ['castle', 3], ['valley', 3], ['asmodeus', 1], ['juiblex', 1.5], ['baalz', 1], ['orcus', 1.5], ['wizard1', 1.5], ['wizard2', 0.7],
    ['wizard3', 0.7], ['fakewiz1', 0.7], ['fakewiz2', 0.5], ['sanctum', 0.7], ['tower1', 0.7], ['tower3', 0.5], ['-strt', 3], ['-loca', 1.5], ['-goal', 2],
    ['astral', 1], ['water', 1], ['fire', 1], ['air', 1], ['earth', 1], ['vault', 4], ['minend', 1], ['soko1', 1], ['bigrm', 0.5]];
// Polymorph forms (polyself), chosen for their abilities (cmd.c
// domonability, uhitm.c engulf and gaze): breath, spit, gaze, hiding, webs,
// mind blasts, engulfing, flying, swimming, tunnelling, metal eating,
// lycanthropy, nymph theft, shrieking, vampire shifting, gremlin splitting.
const FORMS = [['red dragon', 2], ['silver dragon', 1], ['black dragon', 1], ['blue dragon', 1], ['white dragon', 1], ['yellow dragon', 1], ['green dragon', 0.5], ['orange dragon', 0.5],
    ['winter wolf', 1], ['hell hound', 1], ['cobra', 1], ['guardian naga', 0.5], ['floating eye', 1], ['umber hulk', 1], ['piercer', 1], ['trapper', 1], ['giant mimic', 1],
    ['giant spider', 1], ['cave spider', 0.5], ['master mind flayer', 1], ['mind flayer', 1], ['purple worm', 2], ['fire vortex', 1], ['fog cloud', 1], ['air elemental', 1],
    ['ochre jelly', 0.5], ['lurker above', 0.5], ['vampire bat', 1], ['raven', 0.5], ['giant eel', 1], ['crocodile', 1], ['rock mole', 1], ['rust monster', 1], ['xorn', 1],
    ['werewolf', 1], ['werejackal', 0.5], ['water nymph', 1], ['shrieker', 0.5], ['vampire lord', 1], ['gremlin', 1], ['white unicorn', 0.5], ['black unicorn', 0.5],
    ['iron golem', 0.5], ['stone golem', 0.5], ['xan', 0.5], ['cockatrice', 1], ['green slime', 0.5], ['succubus', 0.5], ['incubus', 0.5], ['titan', 0.5], ['minotaur', 0.5],
    ['owlbear', 0.5], ['gelatinous cube', 1], ['ghoul', 0.5], ['energy vortex', 0.5], ['dust vortex', 0.5], ['steam vortex', 0.5], ['ice vortex', 0.5]];
const POLY_KITS = [['self', 6], ['trap', 2], ['potion', 2], ['wand', 2], ['control', 1.5], ['were', 2], ['sink', 1], ['objects', 1.5], ['unchanging', 0.5]];
const ALIGNS = ['lawful', 'neutral', 'chaotic'];
// Fresh corpses to sacrifice (wished corpses are new, so they count).
const CORPSES = ['jackal', 'newt', 'gnome lord', 'hill orc', 'dwarf', 'soldier ant', 'owlbear', 'troll', 'ettin', 'minotaur', 'black dragon', 'red dragon', 'titan', 'lich',
    'human', 'elf', 'dwarf', 'gnome', 'orc', 'white unicorn', 'gray unicorn', 'black unicorn', 'cockatrice', 'giant beetle', 'master mind flayer', 'vampire lord', 'kitten', 'little dog'];
// High-difficulty corpses: a sacrifice is worth the monster's difficulty + 1.
const HIGH_CORPSES = ['black dragon', 'red dragon', 'silver dragon', 'titan', 'lich', 'master lich', 'ettin', 'minotaur', 'vampire lord', 'master mind flayer', 'jabberwock',
    'purple worm', 'storm giant', 'iron golem', 'baluchitherium', 'mastodon', 'green dragon', 'gray dragon'];
const ARTIFACTS = ['Excalibur', 'Stormbringer', 'Mjollnir', 'Cleaver', 'Grimtooth', 'Orcrist', 'Sting', 'Magicbane', 'Frost Brand', 'Fire Brand', 'Dragonbane', 'Demonbane',
    'Werebane', 'Grayswandir', 'Giantslayer', 'Ogresmasher', 'Trollsbane', 'Vorpal Blade', 'Snickersnee', 'Sunsword', 'The Orb of Detection', 'The Heart of Ahriman',
    'The Sceptre of Might', 'The Palantir of Westernesse', 'The Staff of Aesculapius', 'The Magic Mirror of Merlin', 'The Eyes of the Overworld', 'The Mitre of Holiness',
    'The Longbow of Diana', 'The Master Key of Thievery', 'The Tsurugi of Muramasa', 'The Platinum Yendorian Express Card', 'The Orb of Fate', 'The Eye of the Aethiopica'];
// Wish phrasings for objnam.c readobjnam(): counts, BUC, enchantment,
// erosion and erodeproofing, plurals, names, "of" forms, misspellings,
// unidentified appearances, contents, charges, and impossible requests.
const WISHES = ['2 blessed scrolls of genocide', 'an uncursed +3 long sword', 'cursed -2 leather armor', '3 cursed potions of sickness', 'a blessed greased fixed +2 oilskin cloak',
    'burnt corroded rotted rusty dwarvish iron helm', 'very rusty thoroughly corroded iron shoes', 'rustproof +5 dwarvish mithril coat', 'poisoned +1 orcish arrows', '15 poisoned darts',
    'wand of wishing', 'wand of death (0:8)', 'wand of striking (0:3)', 'cancelled wand of fire', 'magic marker (0:50)', 'blessed bag of holding', 'trapped chest', 'locked large box',
    'empty sack', 'lit oil lamp', 'lit candle', '7 wax candles', 'tin of lichen meat', 'tin of spinach', 'partly eaten food ration', 'egg', '3 cockatrice eggs', 'figurine of an archon',
    'statue of a newt', 'statue of Medusa', 'blank paper', 'unlabeled scroll', 'scroll titled ZELGO MER', 'potion called foo', 'smoky potion', 'murky potion', 'oak wand', 'ruby ring',
    'ring of slow digestion', 'amulet versus poison', 'amulet of ESP', 'cheap plastic imitation of the Amulet of Yendor', 'Amulet of Yendor', 'Book of the Dead', 'candelabrum',
    'Bell of Opening', 'nothing', 'a gray stone', 'luckstone', 'loadstone', '2 touchstones', 'blessed figurine', 'gold piece', '1000 gold pieces', 'zorkmid', 'dragon scale mail',
    'blessed +2 silver dragon scale mail', 'yellow dragon scales', 'potion of water', 'holy water', '3 unholy waters', 'diluted potion of see invisible', 'blessed spellbook of finger of death',
    'magic lamp', 'blessed magic lamp', 'crystal ball', 'heavy iron ball', 'iron chain', 'boulder', 'scroll of mail', 'sprig of wolfsbane', 'clove of garlic', 'lump of royal jelly',
    'eucalyptus leaf', 'huge chunk of meat', 'meat ring', 'glob of green slime', 'corpse', 'lizard corpse', 'acidic corpse', 'elven mithril', 'mithril', 'gauntlets of fumbling',
    'levitation boots', 'speed boots called fast', 'elven cloak', 'cloak of displacement', 'tooled horn', 'fire horn', 'frost horn', 'horn of plenty', 'drum of earthquake', 'leather drum',
    'bugle', 'wooden harp', 'magic harp', 'wooden flute', 'magic flute', 'expensive camera (0:20)', 'tinning kit', 'can of grease', 'unicorn horn', 'blessed +3 dwarvish mattock',
    'hooded cloak', 'opera cloak', 'fedora', 'dunce cap', 'cornuthaum', 'Hawaiian shirt', 'T-shirt', 'alchemy smock', 'kicking boots', 'a pair of lenses', 'towel', 'blindfold', 'saddle',
    'leash', 'land mine', 'beartrap', 'grappling hook', 'bullwhip', 'boomerang', 'yumi', '20 ya', 'aklys', 'glaive', 'lance', 'crysknife', 'rubber hose', 'flail', 'spear of orcish', 'rock'];
const HAZARDS = [['stone', 3], ['slime', 2], ['strangle', 2], ['sick', 2], ['engulf', 3], ['drain', 2], ['seduce', 2], ['drown', 2], ['punish', 1.5], ['were', 1.5], ['cursed', 2],
    ['lava', 0.6], ['cube', 1], ['disenchant', 1], ['flayer', 1], ['hunger', 1], ['blind', 1], ['steal', 1.5], ['gas', 1], ['wrap', 1], ['traps', 2.5]];
const TOOLS = [['bag', 3], ['box', 2], ['marker', 2], ['camera', 1.5], ['towel', 1], ['stethoscope', 1.5], ['whistle', 1.5], ['leash', 1.5], ['mirror', 1.5], ['lamp', 1.5],
    ['horn', 1.5], ['figurine', 1], ['trap', 1.5], ['coin', 0.7], ['drum', 1], ['music', 1.5], ['crystal', 0.7], ['grease', 1], ['tinning', 1], ['alchemy', 2], ['charging', 1.5],
    ['scrolls', 2], ['whip', 1], ['zapself', 2.5], ['statue', 0.7], ['breakwand', 1], ['boomerang', 0.7], ['revive', 1], ['digdown', 1.5], ['sinkring', 1], ['jump', 1], ['blindfold', 0.7], ['candles', 0.7], ['horn of plenty', 0.7]];

function modeFor(family, character) {
    const o = { levelchange: chance(0.85) ? rng.range(8, 30) : null };
    switch (family) {
    case 'deep': {
        o.levelchange = rng.range(14, 30);
        o.gear = sample(GEAR.map(([g]) => g), rng.range(2, 4));
        if (chance(0.7)) o.potions = pick(POTIONS);
        o.levels = [];
        const nl = rng.range(2, 4);
        while (o.levels.length < nl) { const l = weighted(DEEP_LEVELS); if (!o.levels.includes(l)) o.levels.push(l); }
        o.vaultLevel = rng.range(11, 20);
        o.guardName = weighted([['self', 6], ['Croesus', 2], ['Kops', 1]]);
        break;
    }
    case 'poly': {
        o.kits = [];
        const n = rng.range(2, 4);
        while (o.kits.length < n) o.kits.push(weighted(POLY_KITS));
        o.forms = Array.from({ length: n + 2 }, () => weighted(FORMS));
        o.were = pick(['werewolf', 'werejackal', 'wererat']);
        break;
    }
    case 'gods': {
        const own = character.align;
        o.altars = [];
        const n = rng.range(1, 3);
        for (let i = 0; i < n; i++) o.altars.push(weighted([[own, 5], [pick(ALIGNS.filter((a) => a !== own)), 3], ['unaligned', 1], ['', 1]]));
        // Half the games pray only after every sacrifice: a sacrifice first
        // pays off the prayer timeout, then gives luck or a gift (pray.c
        // dosacrifice), and high luck lets a prayer crown (pray.c pleased).
        o.prayEvery = chance(0.5) ? 0 : rng.range(2, 5);
        o.sacrifices = o.prayEvery ? rng.range(4, 14) : rng.range(6, 16);
        o.corpses = Array.from({ length: o.sacrifices }, () => (!o.prayEvery && chance(0.7) ? pick(HIGH_CORPSES) : pick(CORPSES)));
        o.luckstone = chance(0.4);
        o.holyWater = chance(0.3);
        o.turn = chance(0.3);
        break;
    }
    case 'artifacts': {
        o.artifacts = sample(ARTIFACTS, rng.range(3, 6));
        o.phrasing = o.artifacts.map(() => weighted([['plain', 5], ['blessed', 2], ['enchanted', 2], ['the', 1], ['fixed', 1], ['cursed', 0.5], ['lower', 1]]));
        o.wishes = sample(WISHES, rng.range(3, 7));
        o.foes = Array.from({ length: rng.range(2, 5) }, () => pick(['orc', 'troll', 'ogre', 'giant', 'dragon', 'demon', 'werewolf', 'vampire', 'zombie', 'soldier', 'hill giant', 'red dragon',
            'balrog', 'Uruk-hai', 'mumak', 'gnome lord', 'water troll', 'ettin', 'jabberwock', 'lich', 'xorn']));
        break;
    }
    case 'hazards': {
        o.hazards = [];
        const n = rng.range(3, 5);
        while (o.hazards.length < n) { const h = weighted(HAZARDS); if (!o.hazards.includes(h)) o.hazards.push(h); }
        o.cures = o.hazards.map(() => weighted([['item', 5], ['pray', 2], ['none', 1.5]]));
        break;
    }
    default: {
        o.tools = [];
        const n = rng.range(5, 8);
        while (o.tools.length < n) { const t = weighted(TOOLS); if (!o.tools.includes(t)) o.tools.push(t); }
        break;
    }
    }
    return o;
}

function game(i) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const family = FAMILIES[(i - 1) % FAMILIES.length];
    const character = nextCharacter();
    const botSeed = newSeed();
    const modeOpts = modeFor(family, character);
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.25)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.3)) { newOptions(tokens, lines); rcKind += '+new'; }
    tokens.unshift('playmode:debug');
    const rc = rcText(character, tokens, lines);
    const date = anyDate();
    const total = family === 'deep' ? rng.range(1500, 3500) : rng.range(1200, 3000);
    let segments;
    const base = { nethackrc: rc, style: 'explore', mode: family, modeOpts };
    if (chance(0.15)) {
        const k0 = Math.round(total * (0.3 + 0.4 * rng.next()));
        segments = [
            { seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', ...base },
            { seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', ...base },
        ];
    } else segments = [{ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', ...base }];
    const kinds = modeOpts.levels || modeOpts.kits || modeOpts.hazards || modeOpts.tools || (family === 'gods' ? modeOpts.altars.map((a) => a || 'random') : null) || ['artifacts'];
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`;
    return { id, family, variant, bot: true, continueOnDeath: true, twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant], dateKind: date.kind, character, botSeed, segments };
}

const out = [];
const start = Number(arg('--start', '1'));
for (let i = start; i < start + COUNT; i++) out.push(JSON.stringify(game(i)));
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
