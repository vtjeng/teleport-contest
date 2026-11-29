// Generate batch 8 game specifications for bot/play.mjs (closed-loop play).
// Usage: node bot-save-restore.mjs --count 3000 --seed 20261108 [--out inputs/games.jsonl] [--start 1] [--prefix g]
// Seven families in equal shares, assigned in turn (see FAMILIES):
// saveload (save and restore across segments, with ^P after each restore,
// over state the save file carries), revisit (levels left and revisited
// after engraving, light sources, shop damage, holes and traps), bones (a
// debug-mode death that saves bones, then a new game that loads them),
// menus (menu_overlay off, menus drawn in the corner over a message, the
// options menu), town (Minetown's temple priest, shops and watch; the
// Oracle), gadgets (containers, box traps, set traps, digging, boulders,
// confusion, class-only wishes, readable texts and other odd objects) and
// roam (less directed ordinary play, with character selection prompts, the
// tutorial and explore mode). The batch 4-7 measurement that chose them is in
// README.md. Deterministic for a given --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261108'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Ansel', 'Brisa', 'Corwin', 'Delia', 'Emrys', 'Fenna', 'Gaspar', 'Halla', 'Ilsa', 'Jorund', 'Katrin', 'Lucan', 'Maelis', 'Nestor', 'Oriel', 'Petra', 'Quinlan', 'Runa', 'Soren', 'Talia', 'Ulric', 'Vesna'];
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
const FAMILIES = ['saveload', 'revisit', 'bones', 'menus', 'town', 'gadgets', 'roam'];
// State a save file (and a level file) carries; save-restore.mjs stateKit().
const SAVE_KITS = [['engrave', 4], ['lights', 4], ['timers', 2], ['cloud', 1.5], ['pets', 2], ['traps', 1.5], ['punish', 1], ['poly', 1.5], ['lev', 1], ['invis', 1],
    ['worm', 1], ['named', 1.5], ['container', 1.5], ['hole', 1], ['shop', 1.5], ['engulf', 1], ['light', 1]];
const REVISIT_KITS = [['engrave', 6], ['lights', 6], ['shopdmg', 3], ['hole', 1.5], ['traps', 1.5], ['timers', 1], ['pets', 1], ['container', 0.7], ['cloud', 0.7], ['light', 0.7]];
// No kit that leaves the level: the death must happen on the bones level.
const BONES_KITS = [['lights', 3], ['engrave', 2], ['pets', 2], ['container', 1.5], ['named', 1], ['traps', 0.7], ['timers', 0.7], ['punish', 0.7], ['worm', 0.4], ['cloud', 0.4]];
const DEATHS = [['wod', 4], ['undead', 3], ['monster', 2], ['cockatrice', 1.5], ['lava', 1], ['drown', 0.7]];
const TOWN_KITS = [['temple', 5], ['shop', 5], ['watch', 1.2], ['kickdoor', 0.8], ['cookies', 1]];
const GADGETS = [['box', 4], ['bag', 2.5], ['settrap', 2], ['untrap', 2], ['petTrap', 1], ['dig', 2.5], ['boulder', 1.5], ['sokoban', 1.5], ['confused', 2.5], ['classwish', 2],
    ['texts', 2.5], ['armor', 1.5], ['weapon', 1.5], ['charging', 1.5], ['were', 1], ['whistle', 1], ['towel', 1], ['figurine', 1], ['boomerang', 0.8], ['mirror', 1], ['horn', 1], ['gems', 0.8],
    ['readmix', 2.5], ['leash', 1.2], ['mirrorSelf', 1], ['tins', 1]];
// Menu wishes: a varied inventory for the inventory and drop menus.
const MENU_WISHES = ['blessed +2 elven cloak', '3 potions of healing', '2 scrolls of identify', 'ruby ring', 'oak wand', 'crystal ball', 'magic marker', 'leash', 'blindfold',
    'lizard corpse', '7 darts', 'bag of holding', 'spellbook of force bolt', 'amulet of ESP', 'luckstone', 'tin opener', '3 food rations', 'elven mithril-coat', 'dwarvish iron helm',
    'pair of speed boots', 'magic lamp', 'unicorn horn', 'blessed scroll of remove curse', 'wand of digging', 'expensive camera', 'towel', '2 apples', 'credit card', 'skeleton key'];

// Options the menus family sets (tty menus, message window, headings).
function menuOptions(t, lines) {
    // menu_overlay off shows menus at the left over a cleared screen; on
    // (the default) draws short menus in the top right corner over the
    // map and the message line.
    const ov = chance(0.5) ? '!menu_overlay' : chance(0.5) ? 'menu_overlay' : null;
    if (ov) t.push(ov);
    t.push(`menustyle:${weighted([['full', 3], ['partial', 2.5], ['combination', 2], ['traditional', 1.5]])}`);
    if (chance(0.6)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.4)) t.push(`menu_headings:${pick(['bold', 'inverse', 'underline', 'none', 'bold&inverse'])}`);
    if (chance(0.3)) t.push('lootabc');
    if (chance(0.3)) t.push('menu_objsyms');
    if (chance(0.3)) t.push(`sortloot:${pick(['none', 'loot', 'full'])}`);
    if (chance(0.25)) t.push(`menuinvertmode:${pick([0, 1, 2])}`);
    if (chance(0.25)) t.push('!sortpack');
    if (chance(0.25)) t.push('force_invmenu');
    if (chance(0.2)) t.push(`pile_limit:${pick([0, 1, 3, 10])}`);
    if (chance(0.25)) t.push('implicit_uncursed', chance(0.5) ? '!implicit_uncursed' : 'implicit_uncursed');
    if (chance(0.35)) { t.push('menucolors'); for (const l of sample(MENUCOLORS, rng.range(1, 4))) lines.push(l); }
    if (chance(0.2)) t.push(`msghistory:${pick([4, 10, 30])}`);
    if (chance(0.2)) t.push('!cmdassist');
}

// Options a restored segment's rc changes: tty display and message options.
function restoreChange(lines, rc) {
    // C rejects a boolean set twice in one rc ("specified multiple times"),
    // so change only options the rc does not already name.
    const named = new Set([...rc.matchAll(/[=,]!?([a-z_]+)/gu)].map((m) => m[1]));
    const t = [];
    const push0 = t.push.bind(t);
    t.push = (...xs) => { for (const x of xs) if (!named.has(x.replace(/^!/u, '').replace(/:.*$/u, ''))) push0(x); return t.length; };
    for (const [o, p] of [['time', 0.3], ['showexp', 0.3], ['!verbose', 0.15], ['hilite_pet', 0.2], ['lit_corridor', 0.2], ['!color', 0.15], ['color', 0.15], ['symset:DECgraphics', 0.25],
        ['statuslines:3', 0.2], ['statuslines:2', 0.1], ['hitpointbar', 0.2], ['showscore', 0.15], ['!autopickup', 0.2], ['silent', 0.1], ['!mention_walls', 0.05], ['mention_walls', 0.1]]) if (chance(p)) t.push(o);
    if (chance(0.35)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.25)) t.push(`msghistory:${pick([3, 8, 20, 50])}`);
    if (chance(0.2)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.15) && !named.has('statushilites')) { t.push('statushilites:5'); lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`); }
    if (t.length) lines.unshift(`OPTIONS=${t.join(',')}`);
}

const DLEVELS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const portDest = () => weighted([[pick(DLEVELS), 8], ['minetn', 1.5], ['oracle', 0.7], ['bigrm', 0.4], ['rogue', 0.4], ['soko4', 0.3], ['minend', 0.3], ['medusa', 0.2]]);

function kitList(table, lo, hi) {
    const out = []; const n = rng.range(lo, hi);
    for (let tries = 0; out.length < n && tries < 100; tries++) { const k = weighted(table); if (!out.includes(k)) out.push(k); }
    return out;
}

// Per-segment mode options: kits differ between segments of one game.
// Armor for a debug-mode hero sent deep: fewer deaths that cut a plan short.
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor'];
function segOpts(family, segIdx, nSegs, ctx) {
    const o = { levelchange: segIdx === 0 && chance(0.85) ? rng.range(12, 24) : null, armor: segIdx === 0 && chance(0.6) ? pick(ARMOR) : null };
    switch (family) {
    case 'saveload': {
        o.kits = kitList(SAVE_KITS, 2, 4);
        if (segIdx === 0 || chance(0.4)) o.dest = chance(0.7) ? pick(DLEVELS) : pick(['minetn', 'oracle', 'soko4', 'bigrm']);
        if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 4); }
        o.leaveAndReturn = chance(0.3) ? pick(['port', 'down', 'up']) : null;
        break;
    }
    case 'revisit': {
        o.dest = portDest();
        // At least one kit that leaves something a return must restore in
        // order: engravings, light sources or shop damage.
        o.kits = kitList(REVISIT_KITS, 2, 3);
        if (!o.kits.some((k) => ['engrave', 'lights', 'shopdmg'].includes(k))) o.kits.unshift(weighted([['engrave', 3], ['lights', 3], ['shopdmg', 1.5]]));
        o.returns = rng.range(1, 3);
        o.away = Array.from({ length: o.returns }, () => weighted([['port', 5], ['down', 2], ['up', 1.5]]));
        if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); o.kits = kitList(REVISIT_KITS, 1, 2); o.dest = null; }
        break;
    }
    case 'bones': {
        o.dest = ctx.bonesLevel;
        o.stairs = ctx.stairs;
        if (segIdx === 0) { o.role = 'die'; o.kits = kitList(BONES_KITS, 1, 2); o.death = weighted(DEATHS); o.levelchange = rng.range(3, 14); o.armor = null; }
        else {
            o.role = 'visit'; o.kits = chance(0.4) ? kitList(BONES_KITS, 1, 2) : [];
            o.death = segIdx < nSegs - 1 ? weighted(DEATHS) : null;
            o.levelchange = chance(0.85) ? rng.range(12, 24) : null; o.armor = chance(0.6) ? pick(ARMOR) : null;
        }
        break;
    }
    case 'menus': {
        o.wishes = sample(MENU_WISHES, rng.range(3, 9));
        o.optToggles = chance(0.6) ? rng.range(1, 3) : 0;
        if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 3); }
        break;
    }
    case 'town': {
        const xl = rng.range(9, 14);
        o.levelchange = xl; o.armor = pick(ARMOR);
        o.places = chance(0.3) ? (chance(0.5) ? ['oracle', 'minetn'] : ['minetn', 'oracle']) : ['minetn'];
        o.kits = kitList(TOWN_KITS, 2, 4);
        // Temple donations relative to 400 and 600 times the experience
        // level (priest.c priest_talk): none, small, under 200 x XL, 400 x
        // XL (protection), 600 x XL and more.
        o.donations = Array.from({ length: rng.range(1, 4) }, () => weighted([[0, 1], [rng.range(1, 100), 1], [200 * xl - 1, 1], [400 * xl, 3], [600 * xl + rng.range(0, 200), 1.5]]));
        if (segIdx > 0) { o.afterRestore = true; o.hist = 1; o.places = []; }
        break;
    }
    case 'gadgets': o.kits = kitList(GADGETS, 5, 8); if (segIdx > 0) { o.afterRestore = true; o.hist = 1; } break;
    default: { // roam
        o.levelchange = null; o.armor = null;
        o.tutorial = ctx.tutorial;
        o.pickMode = ctx.pickMode;
        break;
    }
    }
    return o;
}

// roam: how the rc names the character. full: every field; none: no
// role, race, gender or alignment, so C asks "Shall I pick..."; partial:
// some fields; random: role:random and the like.
function roamCharLine(c, how) {
    if (how === 'none') return `OPTIONS=name:${c.name}`;
    if (how === 'random') return `OPTIONS=name:${c.name},role:${pick(['random', '*', c.role])},race:${pick(['random', '*'])},gender:random,align:random`;
    if (how === 'partial') {
        const f = sample(['role', 'race', 'gender', 'align'], rng.range(1, 2));
        return `OPTIONS=name:${c.name}${f.map((k) => `,${k}:${c[k]}`).join('')}`;
    }
    return charLine(c);
}

function game(i) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const family = FAMILIES[(i - 1) % FAMILIES.length];
    const character = nextCharacter();
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.25)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.3)) { newOptions(tokens, lines); rcKind += '+new'; }
    if (family === 'menus') { menuOptions(tokens, lines); rcKind += '+menus'; }
    // One setting per option: C rejects a boolean given twice, and the
    // last of several compound settings would win anyway.
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    // Families that walk to places by travel play with number_pad off
    // (travel's cursor keys there are the vi keys).
    if (['revisit', 'bones', 'town', 'saveload'].includes(family)) tokens = tokens.filter((t) => !/^number_pad/u.test(t));
    // Options a family cannot play without: bones on, travel on, and the
    // tutorial question only where roam asks for it.
    tokens = tokens.filter((t) => t !== '!travel' && !(family === 'bones' && t === '!bones'));
    let playmode = 'debug'; let charHow = 'full'; const ctx = {};
    if (family === 'roam') {
        playmode = weighted([['normal', 6], ['explore', 3], ['debug', 1]]);
        charHow = weighted([['full', 4], ['none', 3], ['partial', 1.5], ['random', 1.5]]);
        ctx.tutorial = chance(0.25);
        ctx.pickMode = chance(0.5) ? 'menus' : 'random';
        tokens = tokens.filter((t) => !/tutorial/u.test(t));
        if (!ctx.tutorial && chance(0.75)) tokens.unshift('!tutorial');
    }
    if (family === 'bones') {
        // Bones need a level that is neither a branch level nor a special
        // level without a bones tag in both games' dungeons (bones.c
        // no_bones_level(), can_make_bones()), and each game draws its own
        // dungeon (dat/dungeon.lua): the Mines branch is on 2-4, the Oracle
        // on 5-9 with Sokoban's branch one below it, the Quest portal on
        // 11-16, and the Fort Ludios portal goes into the first vault made
        // below level 10 (mklev.c mk_knox_portal()), which a level teleport
        // straight there often makes. Level 5 is never a branch level;
        // Minetown, the Oracle and the Gehennom special levels allow bones.
        ctx.bonesLevel = weighted([[5, 4], ['minetn', 3], ['oracle', 2], ['valley', 1.5], ['juiblex', 0.5], ['orcus', 0.5], ['baalz', 0.4], ['asmodeus', 0.4], ['fakewiz1', 0.4], [rng.range(6, 9), 1]]);
        ctx.stairs = chance(0.8) ? '<' : '>';
    }
    if (playmode !== 'normal') tokens.unshift(`playmode:${playmode}`);
    const rcFor = (c) => { const out = [family === 'roam' ? roamCharLine(c, charHow) : charLine(c)]; if (tokens.length) out.push(`OPTIONS=${tokens.join(',')}`); out.push(...lines); return `${out.join('\n')}\n`; };
    const rc = rcFor(character);
    const date = anyDate();
    const total = family === 'roam' ? rng.range(1500, 4000) : rng.range(1200, 3000);
    const base = { style: 'explore', mode: family };
    const segments = [];
    if (family === 'saveload') {
        const n = weighted([[2, 4], [3, 4], [4, 2]]);
        let dt = date.dt; let left = total;
        for (let s = 0; s < n; s++) {
            const k = s === n - 1 ? left : Math.round(left * (0.35 + 0.3 * rng.next()) / Math.max(1, (n - s - 1) * 0.8));
            left -= k;
            let segRc = rc;
            if (s > 0 && chance(0.45)) { const extra = []; restoreChange(extra, rc); segRc = `${rc}${extra.join('\n')}${extra.length ? '\n' : ''}`; }
            segments.push({ seed: newSeed(), datetime: dt, keys: Math.max(150, k), end: s === n - 1 ? 'stop' : 'save', nethackrc: segRc, ...base, modeOpts: segOpts(family, s, n, ctx) });
            dt = laterDatetime(dt);
        }
    } else if (family === 'bones') {
        // seg 0 dies on the bones level; seg 1 is a new character there
        // (the same name 35% of the time: bones.c bones_include_name()
        // makes the level familiar); 25% of games die there again and a
        // third game finds the second bones.
        const n = chance(0.25) ? 3 : 2;
        let dt = date.dt;
        for (let s = 0; s < n; s++) {
            const c = s === 0 ? character : { ...nextCharacter(), name: chance(0.35) ? character.name : pick(NAMES) };
            const k = s === 0 ? rng.range(600, 1100) : rng.range(600, 1500);
            segments.push({ seed: newSeed(), datetime: dt, keys: k, end: 'stop', nethackrc: rcFor(c), ...base, style: s < n - 1 ? 'dive' : 'explore', modeOpts: segOpts(family, s, n, ctx), character: c });
            dt = laterDatetime(dt);
        }
    } else {
        const two = family === 'roam' ? chance(0.15) : chance(family === 'revisit' || family === 'menus' ? 0.25 : 0.12);
        if (two) {
            const k0 = Math.round(total * (0.3 + 0.4 * rng.next()));
            segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 2, ctx) });
            segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, 2, ctx) });
        } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 1, ctx) });
        if (family === 'roam' && chance(0.35)) for (const s of segments) s.style = 'dive';
    }
    const m0 = segments[0].modeOpts;
    const kinds = m0.kits?.length ? m0.kits : family === 'bones' ? [m0.death] : family === 'roam' ? [playmode, charHow, ctx.tutorial ? 'tutorial' : 'notut'] : family === 'menus' ? [/!menu_overlay/u.test(rc) ? 'nooverlay' : 'overlay'] : [family];
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`;
    return { id, family, variant, bot: true, continueOnDeath: family !== 'bones', twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant], dateKind: date.kind, character, botSeed, segments };
}

const out = [];
const start = Number(arg('--start', '1'));
for (let i = start; i < start + COUNT; i++) out.push(JSON.stringify(game(i)));
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
