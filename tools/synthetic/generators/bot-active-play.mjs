// Generate batch 6 game specifications for bot/play.mjs (closed-loop play).
// Usage: node bot-active-play.mjs --count 3000 --seed 20261106 [--out inputs/games.jsonl] [--start 1] [--prefix g]
// Families, in equal shares and interleaved (see FAMILIES below): items
// (active use of carried items), shops (find shops, buy, sell, pay, steal),
// places (Gnomish Mines or the main dungeon toward the Oracle; fountains,
// altars, thrones and sinks), magic (spellcasting; casters play ordinary
// games, other roles use debug mode to learn their role's special spell from
// a wished-for book), wizard (debug mode: riding, digging, traps, wished
// terrain, and level teleports to special levels). Characters cycle through
// every valid role/race/gender/alignment combination in shuffled rounds.
// Deterministic for a given --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261106'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Arda', 'Borin', 'Celes', 'Dunmor', 'Eowyn', 'Faramir', 'Gilda', 'Hurin', 'Ioreth', 'Jarl', 'Kestrel', 'Lorien', 'Mirabel', 'Nimue', 'Orrin', 'Pell', 'Quill', 'Rhosyn', 'Sabra', 'Tamsin'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');

// ---- characters: shuffled rounds over all 73 combinations.
let charPool = [];
function nextCharacter() {
    if (!charPool.length) {
        charPool = VALID_CHARACTERS.map((c) => ({ ...c }));
        for (let i = charPool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [charPool[i], charPool[j]] = [charPool[j], charPool[i]]; }
    }
    return { ...charPool.pop(), name: pick(NAMES) };
}

// ---- dates. calendar.c phase_of_the_moon() (0 new, 4 full),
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
function nthSunday(year, month, n) { // month 0-based
    const d = new Date(Date.UTC(year, month, 1));
    const first = (7 - d.getUTCDay()) % 7 + 1;
    return first + 7 * (n - 1);
}
const DATE_KINDS = ['fullmoon', 'newmoon', 'fri13', 'dstspring', 'dstfall', 'midnight', 'night', 'summer', 'winter'];
function specialDate(kind) {
    for (let tries = 0; tries < 100000; tries++) {
        const d = randomDate();
        // Keep the hour away from midnight for the date-based kinds so the
        // recorder's daylight bit cannot move the date across a day.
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
function anyDate() {
    if (chance(0.2)) return specialDate(pick(DATE_KINDS));
    const d = randomDate();
    return { dt: fmt(d), kind: 'random' };
}
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + rng.range(600, 20 * 86400));
    return fmt(d);
}

// ---- rc files
function charLine(c) { return `OPTIONS=name:${c.name},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}`; }
// Options that look like the public sessions' rc files.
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
        if (chance(0.7)) {
            const types = [...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$';
            t.push(`pickup_types:${types}`);
        }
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
function rcText(c, tokens, lines = []) {
    const out = [charLine(c)];
    if (tokens.length) out.push(`OPTIONS=${tokens.join(',')}`);
    out.push(...lines);
    return `${out.join('\n')}\n`;
}

// ---- games
const FAMILIES = ['items', 'shops', 'places', 'magic', 'wizard'];
// Roles that start with spellbooks (u_init.c): they cast in ordinary games.
const CASTERS = new Set(['Healer', 'Monk', 'Priest', 'Wizard']);
// role.c Role.spelspec: each role's special spell.
const SPECIAL_SPELL = {
    Archeologist: 'magic mapping', Barbarian: 'haste self', Caveman: 'dig', Healer: 'cure sickness', Knight: 'turn undead',
    Monk: 'restore ability', Priest: 'remove curse', Rogue: 'detect treasure', Ranger: 'invisibility', Samurai: 'clairvoyance',
    Tourist: 'charm monster', Valkyrie: 'cone of cold', Wizard: 'magic missile',
};
const EXTRA_BOOKS = ['force bolt', 'sleep', 'healing', 'detect monsters', 'light', 'protection', 'jumping', 'knock', 'confuse monster',
    'slow monster', 'cure blindness', 'drain life', 'wizard lock', 'create monster', 'detect food', 'cause fear', 'extra healing', 'identify',
    'stone to flesh', 'detect unseen', 'remove curse', 'magic missile', 'haste self', 'levitation', 'teleport away', 'fireball', 'cone of cold'];
// Debug-mode kits (bot/play.mjs runs each one): ride (saddle and a tame
// steed, #ride), dig (pick or wand of digging, dig down and sideways), traps
// (wished traps, #untrap, stepping on them), terrain (wished fountain,
// throne, sink, altar, grave or tree, and their commands), tour (^V to named
// special levels, explored as an ordinary game).
const KITS = [['tour', 3], ['ride', 2], ['dig', 2], ['traps', 2], ['terrain', 2]];
const TOUR_LEVELS = [['oracle', 4], ['minetn', 4], ['soko4', 3], ['soko3', 1], ['bigrm', 2], ['rogue', 1], ['minend', 1], ['medusa', 0.5], ['castle', 0.3], ['valley', 0.3]];
const TERRAIN = ['fountain', 'throne', 'sink', 'altar', 'grave', 'tree'];
const DIG_TOOLS = [['pick-axe', 4], ['dwarvish mattock', 1], ['wand of digging', 2]];
const TRAPS = ['bear trap', 'land mine', 'squeaky board', 'web', 'rust trap', 'fire trap', 'pit', 'spiked pit', 'hole', 'trap door', 'teleportation trap',
    'level teleporter', 'magic trap', 'anti-magic field', 'polymorph trap', 'sleeping gas trap', 'rolling boulder trap', 'dart trap', 'arrow trap', 'falling rock trap'];
const STEEDS = ['pony', 'pony', 'horse', 'warhorse', 'jackal', 'dog'];
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
function sample(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(rng.int(a.length), 1)[0]); return out; }

function modeFor(family, character) {
    switch (family) {
    case 'items': return { mode: 'items', modeOpts: {}, debug: false };
    case 'shops': return { mode: 'shops', modeOpts: { anger: chance(0.06), steal: chance(0.15) }, debug: false };
    // The Oracle and Sokoban were never reached in ordinary pilot games
    // ('main' target, 0 of 27); debug-mode tours cover them, so every places
    // game heads for the Gnomish Mines.
    case 'places': return { mode: 'places', modeOpts: { target: 'mines' }, debug: false };
    case 'magic': {
        if (CASTERS.has(character.role)) return { mode: 'magic', modeOpts: { caster: true }, debug: false };
        const books = [SPECIAL_SPELL[character.role], ...sample(EXTRA_BOOKS.filter((b) => b !== SPECIAL_SPELL[character.role]), rng.range(1, 2))];
        return { mode: 'magic', modeOpts: { caster: false, books, levelchange: rng.range(5, 14) }, debug: true };
    }
    default: {
        const kits = [];
        while (kits.length < 2) { const k = weighted(KITS); if (!kits.includes(k)) kits.push(k); }
        const o = { kits };
        if (kits.includes('tour')) {
            o.levels = Array.from({ length: rng.range(1, 3) }, () => weighted(TOUR_LEVELS));
            // A stronger hero survives the deeper special levels longer.
            if (chance(0.6)) o.levelchange = rng.range(6, 14);
        }
        if (kits.includes('ride')) o.steed = character.role === 'Knight' && chance(0.7) ? null : pick(STEEDS);
        if (kits.includes('dig')) o.digTool = weighted(DIG_TOOLS);
        if (kits.includes('traps')) o.traps = sample(TRAPS, rng.range(2, 4));
        if (kits.includes('terrain')) o.terrain = sample(TERRAIN, rng.range(1, 3));
        return { mode: 'wizard', modeOpts: o, debug: true };
    }
    }
}

function game(i) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    const family = FAMILIES[(i - 1) % FAMILIES.length];
    const character = nextCharacter();
    const botSeed = newSeed();
    const m = modeFor(family, character);
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.25)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (m.debug) tokens.unshift('playmode:debug');
    const rc = rcText(character, tokens, lines);
    const date = anyDate();
    const total = family === 'places' || family === 'shops' ? rng.range(2500, 4000) : family === 'magic' || family === 'wizard' ? rng.range(1200, 3500) : rng.range(1500, 4000);
    let segments;
    const base = { nethackrc: rc, style: 'explore', mode: m.mode, modeOpts: m.modeOpts };
    if (chance(0.15)) {
        const k0 = Math.round(total * (0.3 + 0.4 * rng.next()));
        segments = [
            { seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', ...base },
            { seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', ...base },
        ];
    } else {
        segments = [{ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', ...base }];
    }
    const variant = family === 'magic' ? (m.modeOpts.caster ? 'magic-caster' : 'magic-debug')
        : family === 'places' ? `places-${m.modeOpts.target}` : family === 'wizard' ? `wizard-${m.modeOpts.kits.join('+')}` : family;
    return { id, family, variant, bot: true, continueOnDeath: true, twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant], dateKind: date.kind, character, botSeed, segments };
}

const out = [];
const start = Number(arg('--start', '1'));
for (let i = start; i < start + COUNT; i++) out.push(JSON.stringify(game(i)));
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
