// Generate batch 10 game specifications for bot/play.mjs (closed-loop play).
// Usage: node bot-depth.mjs --count 3000 --seed 20261110 [--out inputs/games.jsonl] [--start 1] [--prefix g]
// Seven families in equal shares, assigned in turn (see FAMILIES). Every
// family plays for real at depth or in a branch: stairs, travel, fighting,
// eating, a load to carry, for hundreds of turns before and after its
// target. descent plays in normal mode throughout; the others use debug
// mode only to set up (experience level, gear, a level teleport to the
// region). quest: the Quest home, its leader and the filler and locate
// levels by stairs. minetown: the Gnomish Mines by stairs to Minetown
// (Orcish Town in about a seventh), then shop billing: theft and the Kops,
// using up unpaid items, credit, a napping or angry shopkeeper. polydeep:
// polymorphed play on Dlvl 6-15, gazing forms with monsters in view, and
// large polypiles that make golems. kits: Dlvl 10-20 play with actions
// batches 4-9 never reached (sacrifice, tipping a hat, iron bars, a player
// monster, punishment, cursed tools, a kicked box of eggs, unusual
// corpses). spellmind: spells cast at real monsters on Dlvl 8-14, then
// amnesia and forgotten spells, or (in a fifth) about 20,000 turns of rest
// so spell retention fades. steed: riding a saddled steed down by stairs
// and fighting mounted. About 25% of rc files mix in the display options
// the judge's sessions may set (accessiblemsg, mention_walls,
// mention_decor, verbose off, number_pad, msg_window, menustyle). The
// batch 4-9 measurement that chose them is in README.md. Deterministic
// for a given --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261110'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Ansel', 'Brigid', 'Corwin', 'Delphine', 'Emrys', 'Fenna', 'Gawain', 'Halvard', 'Isolde', 'Jory', 'Katla', 'Lorcan', 'Maren', 'Niamh', 'Odo', 'Petra', 'Quill', 'Runa', 'Soren', 'Thea', 'Ulric', 'Vesna'];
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

// ---- families
const FAMILIES = ['descent', 'quest', 'minetown', 'polydeep', 'kits', 'spellmind', 'steed'];
// Families that walk by travel or move a getpos cursor with the vi keys
// (bot travelPos and cursorKeys) play with number_pad off; descent's
// ordinary play handles the number pad itself.
const NUMPAD_OK = new Set(['descent']);
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor', 'blessed +2 bronze plate mail'];
const SCHOOLS = {
    attack: ['force bolt', 'drain life', 'magic missile', 'cone of cold', 'fireball', 'finger of death', 'chain lightning'],
    healing: ['healing', 'cure blindness', 'cure sickness', 'extra healing', 'stone to flesh', 'restore ability'],
    divination: ['detect monsters', 'light', 'detect food', 'clairvoyance', 'detect unseen', 'identify', 'detect treasure', 'magic mapping'],
    enchantment: ['sleep', 'confuse monster', 'slow monster', 'cause fear', 'charm monster'],
    clerical: ['protection', 'create monster', 'remove curse', 'create familiar', 'turn undead'],
    escape: ['jumping', 'haste self', 'invisibility', 'levitation', 'teleport away'],
    matter: ['knock', 'wizard lock', 'dig', 'polymorph', 'cancellation'],
};
// Forms for polydeep: gazers (polyself.c dogaze(): umber hulk, pyrolisk),
// then forms with another #monster ability or a way of fighting.
// dogaze() calls the RNG only for the pyrolisk's fire gaze.
const GAZERS = [['pyrolisk', 3], ['umber hulk', 1]];
const POLY_FORMS = [['red dragon', 1], ['white dragon', 0.8], ['hell hound', 1], ['winter wolf', 0.8], ['cobra', 1], ['mind flayer', 1], ['master mind flayer', 0.5], ['giant spider', 1],
    ['werewolf', 0.8], ['vampire lord', 0.8], ['iron piercer', 0.6], ['giant mimic', 0.6], ['xorn', 1], ['rust monster', 0.8], ['gelatinous cube', 0.6], ['purple worm', 0.6], ['cockatrice', 0.5],
    ['owlbear', 0.8], ['troll', 0.8], ['ettin', 0.5], ['minotaur', 0.5], ['soldier ant', 0.6], ['giant beetle', 0.6], ['titanothere', 0.4], ['water nymph', 0.4], ['earth elemental', 0.5]];
// Polypiles big enough that do_osshock() usually picks a material and
// create_polymon() makes a golem (1 in 45 + Luck per object).
const PILES = [['90 darts', 'iron'], ['120 rocks', 'mineral'], ['70 scrolls of blank paper', 'paper'], ['80 arrows', 'iron'], ['80 crossbow bolts', 'iron'], ['60 worthless pieces of white glass', 'glass'],
    ['80 elven arrows', 'wood'], ['60 orcish daggers', 'iron'], ['50 lembas wafers', 'food'], ['80 flint stones', 'mineral'], ['70 ya', 'metal']];
const KITS = [['sacrifice', 3], ['tiphat', 3], ['bars', 2.5], ['mplayer', 0.6], ['punish', 0.8], ['towel', 2], ['beartrap', 2], ['eggbox', 2], ['corpses', 2], ['worm', 0.5], ['boxtrap', 2], ['statue', 0.5]];
const SHOP_ACTS = [['pickup', 6], ['useEat', 2], ['useQuaff', 2], ['useRead', 2], ['useZap', 1.2], ['useApply', 1.2], ['sell', 3], ['credit', 2], ['dropGold', 1.5],
    ['pay', 2], ['payItemized', 2], ['billList', 1.5], ['usedList', 1], ['chat', 1.5], ['throwPotion', 1], ['dipUnpaid', 0.6], ['kickItem', 0.5],
    ['teleOutShop', 2.5], ['leaveOwing', 1.5], ['napping', 1.5], ['digShop', 0.8], ['payAngry', 0]];
const STEEDS = [['pony', 3], ['horse', 2], ['warhorse', 1], ['white unicorn', 0.3], ['dog', 0.5]];

function kitList(table, lo, hi) {
    const out = []; const n = rng.range(lo, hi);
    for (let tries = 0; out.length < n && tries < 200; tries++) { const k = weighted(table); if (!out.includes(k)) out.push(k); }
    return out;
}

function segOpts(family, segIdx) {
    const o = { levelchange: null, armor: null };
    if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); }
    switch (family) {
    case 'descent': {
        // Normal mode: stairs only. target picks the way down from Dlvl
        // 2-4 (the Mines branch or the main dungeon, where the level
        // below the Oracle leads up to Sokoban).
        o.target = weighted([['mines', 4], ['main', 4], ['any', 2]]);
        o.pace = weighted([['steady', 5], ['brisk', 3], ['slow', 2]]);
        break;
    }
    case 'quest': {
        o.levelchange = chance(0.15) ? rng.range(10, 13) : rng.range(14, 22); o.armor = pick(ARMOR);
        o.start = rng.range(11, 16);
        o.before = rng.range(120, 260);
        o.adjust = chance(0.8);
        o.down = weighted([[2, 3], [3, 4], [4, 2], [6, 1]]);
        if (segIdx > 0) { o.start = null; o.down = rng.range(1, 3); }
        break;
    }
    case 'minetown': {
        o.levelchange = rng.range(3, 10); o.armor = chance(0.5) ? pick(ARMOR) : null;
        o.gold = rng.range(3, 25) * 100;
        o.acts = Array.from({ length: rng.range(6, 11) }, () => weighted(SHOP_ACTS));
        if (chance(0.6)) o.acts.splice(rng.int(o.acts.length + 1), 0, pick(['teleOutShop', 'leaveOwing', 'napping']));
        if (o.acts.some((a) => a === 'teleOutShop' || a === 'leaveOwing')) o.acts.push('payAngry');
        o.temple = chance(0.5);
        o.deeper = chance(0.3);
        if (segIdx > 0) { o.acts = Array.from({ length: rng.range(3, 6) }, () => weighted(SHOP_ACTS)); o.deeper = chance(0.5); }
        break;
    }
    case 'polydeep': {
        o.levelchange = rng.range(8, 16); o.armor = chance(0.5) ? pick(ARMOR) : null;
        o.dlvl = rng.range(6, 15);
        o.before = rng.range(120, 250);
        const n = rng.range(2, 3);
        o.forms = [chance(0.75) ? weighted(GAZERS) : weighted(POLY_FORMS)];
        while (o.forms.length < n) o.forms.push(weighted(POLY_FORMS));
        o.how = weighted([['polyself', 5], ['potion', 2], ['wand', 1]]);
        // Uncontrolled polymorph by potion or wand usually fails on a low
        // Constitution ("You shudder for a moment"): those always have control.
        o.control = o.how === 'polyself' ? chance(0.5) : true;
        o.piles = chance(0.45) ? sample(PILES, rng.range(1, 2)).map(([p]) => p) : [];
        if (segIdx > 0) { o.dlvl = null; o.forms = [weighted([...GAZERS, ...POLY_FORMS])]; o.piles = []; }
        break;
    }
    case 'kits': {
        o.levelchange = rng.range(10, 18); o.armor = pick(ARMOR);
        o.dlvl = rng.range(10, 20);
        o.before = rng.range(120, 250);
        o.kits = kitList(KITS, 4, 6);
        if (segIdx > 0) { o.dlvl = null; o.kits = kitList(KITS, 1, 2); }
        break;
    }
    case 'spellmind': {
        o.levelchange = rng.range(8, 20);
        // The long-rest variant (about 20,000 turns so retention fades) is
        // deferred: two trial setups got 1,600-3,600 turns in 2,700 keys.
        o.retention = false;
        o.dlvl = o.retention ? rng.range(1, 3) : rng.range(8, 14);
        o.before = rng.range(100, 220);
        const schools = sample(Object.keys(SCHOOLS), rng.range(3, 5));
        o.books = [...new Set(schools.map((s) => pick(SCHOOLS[s])))];
        o.casts = rng.range(8, 16);
        o.forget = o.retention ? null : weighted([['amnesia', 4], ['cursedAmnesia', 2], ['flayer', 2], ['confusedAmnesia', 1.5]]);
        o.recast = rng.range(4, 10);
        o.reread = chance(0.6);
        if (segIdx > 0) { o.books = []; o.dlvl = null; o.retention = false; o.forget = chance(0.5) ? 'amnesia' : null; o.casts = rng.range(4, 8); }
        break;
    }
    case 'steed': {
        o.levelchange = rng.range(5, 14); o.armor = chance(0.6) ? pick(ARMOR) : null;
        o.steed = weighted(STEEDS);
        o.start = rng.range(4, 7);
        o.down = rng.range(3, 6);
        o.loot = chance(0.5);
        o.jump = chance(0.4);
        if (segIdx > 0) { o.start = null; o.down = rng.range(1, 3); }
        break;
    }
    default: break;
    }
    return o;
}

function game(i) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const family = FAMILIES[(i - 1) % FAMILIES.length];
    // Half the normal-mode games use a hardier role, so that more of them
    // get deep before dying.
    let character = nextCharacter();
    if (family === 'descent' && chance(0.5)) {
        const strong = VALID_CHARACTERS.filter((c) => /^(?:Valkyrie|Samurai|Barbarian|Knight|Priest|Caveman|Monk|Dwarf)$/u.test(c.role));
        character = { ...pick(strong), name: character.name };
    }
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.3)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.25)) { newOptions(tokens, lines); rcKind += '+new'; }
    // The judge's display options in about a quarter of games, so that
    // defects only they show do not hide the rest.
    if (chance(0.25)) { a11yOptions(tokens, NUMPAD_OK.has(family)); rcKind += '+a11y'; }
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    if (!NUMPAD_OK.has(family)) tokens = tokens.filter((t) => !/^number_pad/u.test(t));
    tokens = tokens.filter((t) => t !== '!travel');
    // runmode walk and crawl record a frame for every step of every run and
    // travel (recordings of 40-60 MB in the trials): keep them in few games.
    tokens = tokens.map((t) => (/^runmode:(?:walk|crawl)$/u.test(t) && chance(0.7) ? `runmode:${pick(['run', 'teleport'])}` : t));
    const playmode = family === 'descent' ? 'normal' : 'debug';
    if (!tokens.some((t) => /tutorial/u.test(t))) tokens.unshift('!tutorial');
    // Long rest needs the turn counter on the status line.
    const total = family === 'descent' ? rng.range(2500, 4500) : family === 'minetown' ? rng.range(2800, 4200) : family === 'quest' ? rng.range(2200, 3600) : rng.range(1800, 3200);
    const segments = [];
    const twoP = { descent: 0.12, quest: 0.15, minetown: 0.15, polydeep: 0.12, kits: 0.12, spellmind: 0.12, steed: 0.15 }[family];
    const date = anyDate();
    const base = { style: 'explore', mode: family };
    if (chance(twoP)) {
        const k0 = Math.round(total * (0.35 + 0.35 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', ...base, modeOpts: segOpts(family, 0) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', ...base, modeOpts: segOpts(family, 1) });
    } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', ...base, modeOpts: segOpts(family, 0) });
    if (segments.some((s) => s.modeOpts.retention) && !tokens.includes('time')) tokens.push('time');
    if (playmode !== 'normal') tokens.unshift(`playmode:${playmode}`);
    const rc = `${[charLine(character), ...(tokens.length ? [`OPTIONS=${tokens.join(',')}`] : []), ...lines].join('\n')}\n`;
    for (const s of segments) s.nethackrc = rc;
    const m0 = segments[0].modeOpts;
    const kinds = family === 'descent' ? [m0.target, m0.pace] : family === 'quest' ? [`xl${m0.levelchange >= 14 ? '14+' : '<14'}`, m0.adjust ? 'adjust' : 'noadjust']
        : family === 'minetown' ? m0.acts.slice(0, 2) : family === 'polydeep' ? [m0.forms[0], m0.piles.length ? 'pile' : 'nopile'] : family === 'kits' ? m0.kits
            : family === 'spellmind' ? [m0.retention ? 'retention' : m0.forget] : [m0.steed];
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`;
    return { id, family, variant, bot: true, continueOnDeath: true, twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant], dateKind: date.kind, character, botSeed, segments };
}

const out = [];
const start = Number(arg('--start', '1'));
for (let i = start; i < start + COUNT; i++) out.push(JSON.stringify(game(i)));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
