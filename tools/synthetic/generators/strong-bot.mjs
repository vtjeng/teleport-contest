// Generate bot2 game specifications: long natural games (no debug mode),
// every valid role/race/gender/alignment in shuffled rounds, a varied option
// set per game, and one, few or many segments with saves between them.
// `time` and `showexp` are always on so the bot can read turns and
// experience; other display and play options vary.
// Usage: node strong-bot.mjs --count 30 --seed 1 --prefix t1- --out <file> [--keys 30000:50000]
//        [--split one:4,few:3,many:3] [--pace 1.3:1] [--plan mines-first:6,main:4]
import fs from 'node:fs';
import path from 'node:path';
import { VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '30'));
const SEED = Number(arg('--seed', '1'));
const PREFIX = arg('--prefix', 'b2-');
const OUT = path.resolve(arg('--out', `${PREFIX.replace(/-$/u, '')}.jsonl`));
const [KLO, KHI] = arg('--keys', '30000:50000').split(':').map(Number);
const PACE = arg('--pace', '1.3:1').split(',').map((x) => x.split(':').map(Number));
const PLAN = arg('--plan', 'mines-first:6,main:4').split(',').map((x) => { const [k, w] = x.split(':'); return [k, Number(w)]; });
const SPLIT = Object.fromEntries(arg('--split', 'one:4,few:3,many:3').split(',').map((x) => { const [k, w] = x.split(':'); return [k, Number(w)]; }));
const NUMPAD = Number(arg('--numpad', '0.25'));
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
function displayTokens() {
    const t = ['time', 'showexp'];
    if (chance(0.4)) t.push('symset:DECgraphics');
    if (chance(0.5)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.4)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.12)) t.push('!color'); else if (chance(0.5)) t.push('color');
    if (chance(0.25)) t.push('hitpointbar');
    if (chance(0.15)) t.push('lit_corridor');
    if (chance(0.15)) t.push('hilite_pile');
    if (chance(0.15)) t.push('showscore');
    const lines = [];
    if (chance(0.4)) {
        t.push(`statushilites:${pick([1, 3, 5, 10])}`);
        const n = rng.range(1, 5);
        for (let i = 0; i < n; i++) lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`);
    }
    return { t, lines };
}
function playTokens() {
    const t = ['!tutorial'];
    if (chance(0.5)) t.push('!legacy');
    if (chance(NUMPAD)) t.push(`number_pad:${pick([1, 1, 2])}`);
    if (chance(0.6)) {
        t.push('autopickup');
        t.push(`pickup_types:${pick(['$', '$?!/="+', '$?!/="', '$?!', '$"=/'])}`);
        if (chance(0.2)) t.push('pickup_thrown');
    } else t.push('!autopickup');
    if (chance(0.5)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    // runmode other than teleport records every turn of a travel or a
    // counted search as animation frames (about 0.2 MB a key), so it is
    // kept to a small share.
    t.push(`runmode:${weighted([['teleport', 8], ['run', 1], ['walk', 0.5], ['crawl', 0.5]])}`);
    for (const [o, p] of [['pushweapon', 0.15], ['autoquiver', 0.2], ['mention_walls', 0.08], ['!verbose', 0.08], ['!sparkle', 0.15], ['implicit_uncursed', 0.1],
        ['!implicit_uncursed', 0.1], ['showrace', 0.15], ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['sortloot:none', 0.1], ['sortloot:full', 0.1]]) if (chance(p)) t.push(o);
    if (chance(0.3)) t.push(`pettype:${pick(['cat', 'dog', 'horse'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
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
    const modeOpts = { pace: weighted(PACE), plan: weighted(PLAN), restAt: weighted([[0.5, 1], [0.6, 2], [0.7, 1]]), levelCmds: weighted([[1200, 1], [1800, 2], [2500, 1]]) };
    const split = weighted(Object.entries(SPLIT));
    const n = split === 'one' ? 1 : split === 'few' ? rng.range(2, 3) : rng.range(4, 6);
    const changeDisplay = n > 1 && chance(0.3);
    const cuts = Array.from({ length: n - 1 }, () => 0.1 + 0.8 * rng.next()).sort((a, b) => a - b);
    const bounds = [0, ...cuts.map((c) => Math.round(c * total)), total];
    let dt = fmt(randomDate());
    const segments = [];
    for (let k = 0; k < n; k++) {
        if (k > 0) { dt = laterDatetime(dt); if (changeDisplay) disp = displayTokens(); }
        segments.push({ seed: newSeed(), datetime: dt, keys: Math.max(300, bounds[k + 1] - bounds[k]), end: k < n - 1 ? 'save' : 'stop', nethackrc: rcText(character, play, disp), mode: 'bot2', modeOpts });
    }
    const numpad = play.some((x) => /number_pad:[12]/u.test(x));
    const fam = `bot2-${split}`;
    return { id, family: fam, variant: `${fam}${numpad ? '-numpad' : ''}`, bot: true, continueOnDeath: true, maxSegments: n + 4, twoSeg: n > 1,
        rcSource: 'bot2', sources: [fam], dateKind: 'random', character, botSeed, segments };
}
const out = [];
for (let i = 1; i <= COUNT; i++) out.push(JSON.stringify(game(i)));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
