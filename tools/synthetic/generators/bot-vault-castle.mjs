// Generate batch 9 game specifications for bot/play.mjs (closed-loop play).
// Usage: node bot-vault-castle.mjs --count 3000 --seed 20261109 [--out inputs/games.jsonl] [--start 1] [--prefix g]
// Eight families in equal shares, assigned in turn (see FAMILIES): vault
// (a vault entered by teleport, the guard's questions, following or
// refusing him, gold dropped in his corridor, digging out, dying inside),
// wizard (the Wizard of Yendor killed, then long play while he harasses:
// wizard.c intervene(), resurrect(), nasty(); the Amulet carried and
// stolen), castle (the Castle drawbridge opened, closed and destroyed by
// wand, spell, tune and pick, with the hero or monsters on it; the
// passtune game), spells (books of every school learned and cast, at low
// energy, confused, in metal armor, with #enhance), polyplay (long play
// polymorphed into forms with #monster abilities, polymorph timeouts and
// polypiling), shopbill (a shop on Dlvl 2-4 or Minetown: unpaid items used
// up, items sold, credit, itemized payment, theft and the Kops), elbereth
// (Elbereth and the scroll of scare monster under attack: fleeing, erasing
// by fighting, smudging, burned text, engraving blind or levitating) and
// wander (less directed ordinary play). Every family's rc mixes in the
// display options the judge's sessions may set: accessiblemsg,
// mention_walls, mention_decor, verbose off, number_pad, msg_window and
// menustyle. The batch 4-8 measurement that chose them is in README.md.
// Deterministic for a given --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261109'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Aldous', 'Berit', 'Casimir', 'Dagny', 'Eamon', 'Freya', 'Gideon', 'Hilde', 'Ivo', 'Jessamy', 'Kester', 'Linnea', 'Magnus', 'Nell', 'Osric', 'Pia', 'Rasmus', 'Sigrid', 'Tobias', 'Una', 'Viggo', 'Wren'];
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
const FAMILIES = ['vault', 'wizard', 'castle', 'spells', 'polyplay', 'shopbill', 'elbereth', 'wander'];
// Families that walk by travel or move a getpos cursor with the vi keys
// (bot travelPos and cursorKeys), so play with number_pad off.
const VI_ONLY = new Set(['vault', 'castle', 'shopbill']);
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor'];

// What the hero does once the vault guard has asked its question
// (vault.c invault(), gd_move(), move_gold(), paygd()).
const VAULT_AFTER = [['follow', 4], ['followDrop', 3], ['dropFirst', 2], ['stay', 2], ['portOut', 1], ['die', 1], ['digOut', 1.5], ['pickFollow', 2]];
// Spellbooks by school (objects.h).
const SCHOOLS = {
    attack: ['force bolt', 'drain life', 'magic missile', 'cone of cold', 'fireball', 'finger of death', 'chain lightning'],
    healing: ['healing', 'cure blindness', 'cure sickness', 'extra healing', 'stone to flesh', 'restore ability'],
    divination: ['detect monsters', 'light', 'detect food', 'clairvoyance', 'detect unseen', 'identify', 'detect treasure', 'magic mapping'],
    enchantment: ['sleep', 'confuse monster', 'slow monster', 'cause fear', 'charm monster'],
    clerical: ['protection', 'create monster', 'remove curse', 'create familiar', 'turn undead'],
    escape: ['jumping', 'haste self', 'invisibility', 'levitation', 'teleport away'],
    matter: ['knock', 'wizard lock', 'dig', 'polymorph', 'cancellation'],
};
// Forms with a #monster ability (cmd.c domonability()) or another way of
// moving or attacking, for polyplay.
const POLY_FORMS = [['red dragon', 2], ['white dragon', 1.5], ['blue dragon', 1], ['silver dragon', 0.7], ['orange dragon', 0.7], ['yellow dragon', 0.5], ['green dragon', 0.5], ['black dragon', 0.3],
    ['hell hound', 1], ['winter wolf', 1], ['cobra', 1.5], ['umber hulk', 1.5], ['mind flayer', 1.5], ['master mind flayer', 0.7], ['giant spider', 1.5], ['cave spider', 0.7],
    ['werewolf', 1], ['wererat', 0.7], ['vampire lord', 1.2], ['vampire', 0.8], ['iron piercer', 1], ['piercer', 0.6], ['giant mimic', 1], ['garter snake', 0.5], ['shrieker', 0.6],
    ['gremlin', 0.8], ['white unicorn', 0.8], ['xorn', 1.2], ['earth elemental', 0.8], ['purple worm', 0.8], ['cockatrice', 0.8], ['vampire bat', 0.8], ['giant eel', 0.4],
    ['nymph', 0.6], ['dwarf', 0.6], ['succubus', 0.5], ['iron golem', 0.5], ['minotaur', 0.5], ['owlbear', 0.5], ['energy vortex', 0.5], ['fog cloud', 0.5], ['lich', 0.6]];
const CASTLE_KITS = [['open', 3], ['tune', 3], ['mastermind', 2], ['strike', 3], ['lock', 2.5], ['standLock', 2], ['portcullis', 1.2], ['monsters', 2], ['dig', 1.2], ['kick', 0.8], ['forcebolt', 1.5]];
const SHOP_ACTS = [['pickup', 6], ['useEat', 2], ['useQuaff', 2], ['useRead', 2], ['useZap', 1.5], ['useApply', 1.5], ['sell', 4], ['sellBag', 1], ['credit', 2], ['dropGold', 1.5],
    ['pay', 3], ['payItemized', 2], ['billList', 2], ['usedList', 1.5], ['chat', 2], ['throwPotion', 1], ['bagUnpaid', 1], ['leaveOwing', 1.2], ['teleOut', 0.8], ['kickItem', 0.6], ['dipUnpaid', 0.8], ['digShop', 1]];
const ELB_KITS = [['stand', 4], ['attackFrom', 3], ['fireFrom', 2], ['scare', 2.5], ['burned', 2], ['blind', 1.2], ['levitate', 1], ['headstone', 1], ['ignorers', 1.5], ['smudge', 2], ['rewrite', 1.5], ['peaceful', 0.6]];

function kitList(table, lo, hi) {
    const out = []; const n = rng.range(lo, hi);
    for (let tries = 0; out.length < n && tries < 200; tries++) { const k = weighted(table); if (!out.includes(k)) out.push(k); }
    return out;
}

function segOpts(family, segIdx, nSegs) {
    const o = { levelchange: null, armor: null };
    if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); }
    switch (family) {
    case 'vault': {
        o.levelchange = rng.range(8, 16); o.armor = chance(0.6) ? pick(ARMOR) : null;
        o.vaultLevel = rng.range(3, 9);
        o.guardName = weighted([['self', 5], ['Croesus', 2], ['Kroisos', 0.6], ['Creosote', 0.6], ['other', 1.5], ['blank', 0.5]]);
        o.after = weighted(VAULT_AFTER);
        o.pickGold = o.after === 'pickFollow' || chance(0.5);
        o.digFirst = chance(0.15);
        o.deaf = chance(0.2);
        if (segIdx > 0) { o.vaultLevel = null; o.after = weighted([['follow', 3], ['stay', 1], ['followDrop', 1]]); }
        break;
    }
    case 'wizard': {
        o.levelchange = rng.range(14, 30); o.armor = pick(ARMOR);
        o.mr = chance(0.5);
        o.variant = weighted([['kill', 5], ['amulet', 2.5], ['both', 2.5]]);
        o.killHow = weighted([['wizkill', 6], ['fight', 2], ['wand', 1]]);
        o.portAway = chance(0.3);
        o.food = rng.range(2, 4);
        if (segIdx > 0) o.variant = 'loiter';
        break;
    }
    case 'castle': {
        o.levelchange = rng.range(14, 24); o.armor = pick(ARMOR);
        o.kits = kitList(CASTLE_KITS, 2, 4);
        o.instrument = pick(['wooden flute', 'magic flute', 'tooled horn', 'wooden harp', 'magic harp', 'bugle']);
        o.enter = chance(0.5);
        if (segIdx > 0) o.kits = kitList(CASTLE_KITS, 1, 2);
        break;
    }
    case 'spells': {
        o.levelchange = rng.range(8, 30);
        const schools = sample(Object.keys(SCHOOLS), rng.range(4, 7));
        o.books = schools.map((s) => pick(SCHOOLS[s]));
        if (chance(0.5)) o.books.push(pick(SCHOOLS[pick(Object.keys(SCHOOLS))]));
        o.books = [...new Set(o.books)];
        o.energy = rng.range(2, 4);
        o.confused = chance(0.2); o.metal = chance(0.2); o.enhance = chance(0.6);
        o.casts = rng.range(12, 30);
        if (segIdx > 0) { o.books = []; o.casts = rng.range(6, 15); }
        break;
    }
    case 'polyplay': {
        o.levelchange = rng.range(6, 18); o.armor = chance(0.4) ? pick(ARMOR) : null;
        o.forms = Array.from({ length: rng.range(2, 4) }, () => weighted(POLY_FORMS));
        o.polypile = chance(0.35);
        o.how = weighted([['polyself', 5], ['potion', 2], ['wand', 1], ['trap', 1]]);
        // Debug-mode #polyself always asks for the form; the potion, wand
        // and trap ask only under polymorph control (polyself.c polyself()).
        o.control = o.how === 'polyself' ? chance(0.5) : chance(0.85);
        if (segIdx > 0) { o.forms = [weighted(POLY_FORMS)]; o.polypile = false; }
        break;
    }
    case 'shopbill': {
        o.levelchange = rng.range(6, 14);
        o.levels = [...sample([2, 3, 4, 5], 4), 'minetn'];
        o.gold = rng.range(2, 20) * 100;
        o.acts = Array.from({ length: rng.range(6, 12) }, () => weighted(SHOP_ACTS));
        if (segIdx > 0) { o.levels = []; o.acts = Array.from({ length: rng.range(3, 6) }, () => weighted(SHOP_ACTS)); }
        break;
    }
    case 'elbereth': {
        o.levelchange = rng.range(2, 10);
        o.kits = kitList(ELB_KITS, 3, 5);
        if (segIdx > 0) o.kits = kitList(ELB_KITS, 1, 2);
        break;
    }
    default: break; // wander
    }
    return o;
}

function game(i) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const family = FAMILIES[(i - 1) % FAMILIES.length];
    const character = nextCharacter();
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.3)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.25)) { newOptions(tokens, lines); rcKind += '+new'; }
    a11yOptions(tokens, !VI_ONLY.has(family)); rcKind += '+a11y';
    // One setting per option: C rejects a boolean given twice, and the
    // last of several compound settings would win anyway.
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    if (VI_ONLY.has(family)) tokens = tokens.filter((t) => !/^number_pad/u.test(t));
    // The Castle's drawbridge and moat are found by their default glyphs.
    if (family === 'castle') tokens = tokens.filter((t) => !/^symset/u.test(t));
    tokens = tokens.filter((t) => t !== '!travel');
    let playmode = 'debug';
    if (family === 'wander') {
        playmode = weighted([['normal', 6], ['explore', 3], ['debug', 1]]);
        if (!tokens.some((t) => /tutorial/u.test(t))) tokens.unshift('!tutorial');
    }
    if (playmode !== 'normal') tokens.unshift(`playmode:${playmode}`);
    const rc = `${[charLine(character), ...(tokens.length ? [`OPTIONS=${tokens.join(',')}`] : []), ...lines].join('\n')}\n`;
    const date = anyDate();
    const total = family === 'wander' ? rng.range(1500, 4000) : family === 'wizard' ? rng.range(1800, 3200) : rng.range(1200, 3000);
    const base = { style: 'explore', mode: family };
    const segments = [];
    const twoP = { vault: 0.2, wizard: 0.2, castle: 0.12, spells: 0.15, polyplay: 0.2, shopbill: 0.2, elbereth: 0.12, wander: 0.15 }[family];
    if (chance(twoP)) {
        const k0 = Math.round(total * (0.3 + 0.4 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 2) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, 2) });
    } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 1) });
    if (family === 'wander' && chance(0.35)) for (const s of segments) s.style = 'dive';
    const m0 = segments[0].modeOpts;
    const kinds = m0.kits?.length ? m0.kits : family === 'vault' ? [m0.after, m0.guardName] : family === 'wizard' ? [m0.variant, m0.killHow]
        : family === 'spells' ? [`${m0.books.length}books`] : family === 'polyplay' ? [m0.how, m0.polypile ? 'pile' : 'nopile'] : family === 'shopbill' ? m0.acts.slice(0, 2) : [playmode];
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`;
    return { id, family, variant, bot: true, continueOnDeath: true, twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant], dateKind: date.kind, character, botSeed, segments };
}

const out = [];
const start = Number(arg('--start', '1'));
for (let i = start; i < start + COUNT; i++) out.push(JSON.stringify(game(i)));
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
