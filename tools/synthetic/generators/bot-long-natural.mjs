// Generate batch 22 game specifications: long natural games for bot/play.mjs
// in 'long22' mode (long-natural.mjs). Normal play (no debug mode), every valid
// role/race/gender/alignment in shuffled rounds, a varied option set per
// game, and a mix of segment splits (one long segment, a few saves, or
// periodic saves).
// Usage: node bot-long-natural.mjs --count 50 --seed 2026220101 --prefix r1- [--out inputs/x.jsonl]
//        [--keys 8000:16000] [--split one:4,few:3,many:3]
// Deterministic for a given argument list.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '50'));
const SEED = Number(arg('--seed', '2026220101'));
const PREFIX = arg('--prefix', 'g22-');
const OUT = path.resolve(BASE, arg('--out', `inputs/${PREFIX.replace(/-$/u, '')}.jsonl`));
const [KLO, KHI] = arg('--keys', '8000:16000').split(':').map(Number);
const BOOST = Number(arg('--boost', '0'));
const PACE = arg('--pace', '0.7:3,1.0:4,1.4:2,2.0:1').split(',').map((x) => x.split(':').map(Number));
const SPLIT = Object.fromEntries(arg('--split', 'one:4,few:3,many:3').split(',').map((x) => { const [k, w] = x.split(':'); return [k, Number(w)]; }));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
const NAMES = ['Arda', 'Borin', 'Celes', 'Dunmor', 'Eowyn', 'Faramir', 'Gilda', 'Hurin', 'Ioreth', 'Jarl', 'Kestrel', 'Lorien', 'Mirabel', 'Nimue', 'Orrin', 'Pell', 'Quill', 'Rhosyn', 'Sabra', 'Tamsin'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');

let charPool = [];
function nextCharacter() {
    if (!charPool.length) {
        charPool = VALID_CHARACTERS.map((c) => ({ ...c }));
        for (let i = charPool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [charPool[i], charPool[j]] = [charPool[j], charPool[i]]; }
    }
    return { ...charPool.pop(), name: pick(NAMES) };
}

const fmt = (d) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
function randomDate() {
    const t0 = Date.UTC(2000, 0, 1); const t1 = Date.UTC(2030, 11, 31);
    const d = new Date(t0 + Math.floor(rng.next() * (t1 - t0) / 1000) * 1000);
    // Keep away from midnight and the DST change hours.
    d.setUTCHours(rng.range(8, 20), rng.range(0, 59), rng.range(0, 59));
    return d;
}
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + rng.range(600, 5 * 86400));
    d.setUTCHours(rng.range(8, 20));
    return fmt(d);
}

const HILITES = [
    'hitpoints/100%/gray&normal', 'hitpoints/<100%/green&normal', 'hitpoints/<66%/yellow&normal', 'hitpoints/<50%/orange&normal',
    'hitpoints/<33%/red&bold', 'hitpoints/<15%/red&inverse', 'gold/up/yellow/down/brown', 'characteristics/up/green/down/red',
    'condition/major/orange&inverse', 'hunger/Hungry/yellow', 'hunger/Weak/red&bold', 'power/<50%/cyan', 'experience-level/up/green',
    'armor-class/down/green/up/red', 'dungeon-level/changed/cyan&underline', 'carrying-capacity/Burdened/yellow&blink', 'title/up/bright-blue',
];
// Display options that may change between sessions of one game.
function displayTokens() {
    const t = [];
    if (chance(0.5)) t.push('symset:DECgraphics');
    if (chance(0.75)) t.push('time');
    if (chance(0.5)) t.push('showexp');
    if (chance(0.55)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.5)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.3)) t.push('!color'); else if (chance(0.5)) t.push('color');
    if (chance(0.3)) t.push('hitpointbar');
    if (chance(0.2)) t.push('lit_corridor');
    if (chance(0.2)) t.push('hilite_pet');
    if (chance(0.15)) t.push('hilite_pile');
    if (chance(0.15)) t.push('showscore');
    const lines = [];
    if (chance(0.5)) {
        t.push(`statushilites:${pick([1, 3, 5, 10])}`);
        const n = rng.range(1, 6);
        for (let i = 0; i < n; i++) lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`);
    }
    return { t, lines };
}
function playTokens() {
    const t = ['!tutorial'];
    if (chance(0.5)) t.push('!legacy');
    if (chance(0.45)) t.push(`number_pad:${pick([1, 1, 2])}`);
    if (chance(0.5)) {
        t.push('autopickup');
        if (chance(0.75)) t.push(`pickup_types:${[...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$'}`);
        if (chance(0.2)) t.push(`pickup_burden:${pick(['unencumbered', 'burdened', 'stressed'])}`);
        if (chance(0.3)) t.push('pickup_thrown');
    } else t.push('!autopickup');
    if (chance(0.5)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.4)) t.push(`runmode:${pick(['teleport', 'run', 'walk', 'crawl'])}`);
    for (const [o, p] of [['rest_on_space', 0.15], ['pushweapon', 0.2], ['autoquiver', 0.25], ['!autoopen', 0.08], ['autodig', 0.15], ['mention_walls', 0.1],
        ['!verbose', 0.1], ['!sparkle', 0.15], ['implicit_uncursed', 0.1], ['!implicit_uncursed', 0.1], ['showrace', 0.15], ['!confirm', 0.08], ['!safe_pet', 0.05],
        ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['sortloot:none', 0.1], ['sortloot:full', 0.1], ['!sortpack', 0.08]]) if (chance(p)) t.push(o);
    if (chance(0.3)) t.push(`pettype:${pick(['cat', 'dog', 'horse'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'slime mold', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
    if (chance(0.2)) t.push(`disclose:${pick(['-i -a -v -g -c -o', 'yi ya yv yg yc yo', '+i +a +v +g +c +o'])}`);
    if (chance(0.1)) t.push(`paranoid_confirmation:${pick(['pray', 'quit', 'pray quit'])}`);
    if (chance(0.1)) t.push(`msghistory:${pick([5, 20, 60])}`);
    return t;
}
function rcText(c, play, disp) {
    return `${[`OPTIONS=name:${c.name},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}`, `OPTIONS=${[...play, ...disp.t].join(',')}`, ...disp.lines].join('\n')}\n`;
}

function game(i) {
    const id = `${PREFIX}${String(i).padStart(5, '0')}`;
    const character = nextCharacter();
    const botSeed = newSeed();
    const play = playTokens();
    let disp = displayTokens();
    const total = rng.range(KLO, KHI);
    const modeOpts = { pace: weighted(PACE), shop: chance(0.6), petWait: chance(0.7), useRate: weighted([[0.03, 2], [0.06, 3], [0.12, 2]]), restAt: weighted([[0.4, 1], [0.5, 2], [0.65, 1]]) };
    // Boosted family (--boost <share>): a debug-mode game whose fresh-game
    // segments start with a level change and wished-for armour.
    const boost = chance(BOOST) ? { levelchange: rng.range(7, 13), wishes: [pick(['blessed +2 gray dragon scale mail', 'blessed +2 silver dragon scale mail', 'blessed +3 dwarvish mithril-coat', 'blessed +2 elven mithril-coat']),
        pick(['blessed +2 cloak of magic resistance', 'blessed +2 cloak of protection', 'blessed +2 oilskin cloak']), pick(['blessed +2 speed boots', 'blessed +2 helm of brilliance', 'blessed +2 gauntlets of power', 'blessed amulet of life saving', 'blessed +2 high boots'])] } : null;
    if (boost) play.unshift('playmode:debug');
    const split = weighted(Object.entries(SPLIT));
    const n = split === 'one' ? 1 : split === 'few' ? rng.range(2, 3) : rng.range(4, 6);
    const changeDisplay = n > 1 && chance(0.3);
    const cuts = Array.from({ length: n - 1 }, () => 0.1 + 0.8 * rng.next()).sort((a, b) => a - b);
    const bounds = [0, ...cuts.map((c) => Math.round(c * total)), total];
    let dt = fmt(randomDate());
    const segments = [];
    for (let k = 0; k < n; k++) {
        if (k > 0) { dt = laterDatetime(dt); if (changeDisplay) disp = displayTokens(); }
        segments.push({ seed: newSeed(), datetime: dt, keys: Math.max(200, bounds[k + 1] - bounds[k]), end: k < n - 1 ? 'save' : 'stop', nethackrc: rcText(character, play, disp), style: 'explore', mode: 'long22', modeOpts: k === 0 && boost ? { ...modeOpts, boost } : modeOpts });
    }
    const numpad = play.some((x) => /number_pad:[12]/u.test(x));
    const fam = boost ? `boost22-${split}` : `long22-${split}`;
    return { id, family: fam, variant: `${fam}${numpad ? '-numpad' : ''}`, bot: true, continueOnDeath: true, maxSegments: n + 4, twoSeg: n > 1,
        rcSource: 'long22', sources: [fam], dateKind: 'random', character, botSeed, segments };
}

const out = [];
for (let i = 1; i <= COUNT; i++) out.push(JSON.stringify(game(i)));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
