// Generate differential games from the 44 fixed sessions.
// Usage: node session-keys.mjs --count 5000 --seed 20261031 [--out inputs/games.jsonl]
//                     [--deep-share 0.8]
// Reads inputs/sources.json (written by sources.mjs) and, for the deep
// family, inputs/deep-names.json (written by names.mjs). Deterministic for a
// given --seed and input files. With --deep-share 0 (the default) the output
// equals batch 3's generator; otherwise that share of games, spread evenly,
// are deep games and the rest cycle through the three older families.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, buildRc, makeRng, pickCharacter, tokenize } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '5000'));
const SEED = Number(arg('--seed', '20261031'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const TWO_SEG_SHARE = 0.1;
const DEEP_SHARE = Number(arg('--deep-share', '0'));
const MAX_KEYS = 1500;
const NAMES = ['Arda', 'Borin', 'Celes', 'Dunmor', 'Eowyn', 'Faramir', 'Gilda', 'Hurin', 'Ioreth', 'Jarl', 'Kestrel', 'Lorien', 'Mirabel', 'Nimue', 'Orrin', 'Pell'];

const sources = JSON.parse(fs.readFileSync(arg('--sources', path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'session-sources.json')), 'utf8'));
const playable = sources.filter((s) => !s.restore && s.moves.length > 0);
const tokenized = sources.map((s) => tokenize(s.moves));
const rng = makeRng(SEED);

// ---- order-2 token Markov chain with backoff, trained on every segment.
const BOS = '\u0000BOS';
const t2 = new Map(); const t1 = new Map(); const t0 = new Map();
const bump = (m, k, v) => { let e = m.get(k); if (!e) { e = new Map(); m.set(k, e); } e.set(v, (e.get(v) || 0) + 1); };
for (const toks of tokenized) {
    const seq = [BOS, BOS, ...toks];
    for (let i = 2; i < seq.length; i++) {
        bump(t2, `${seq[i - 2]}\u0001${seq[i - 1]}`, seq[i]);
        bump(t1, seq[i - 1], seq[i]);
        t0.set(seq[i], (t0.get(seq[i]) || 0) + 1);
    }
}
const t0m = new Map([['', t0]]);
function sampleFrom(dist) {
    let total = 0; for (const v of dist.values()) total += v;
    let r = rng.next() * total;
    for (const [k, v] of dist) { r -= v; if (r < 0) return k; }
    return [...dist.keys()].at(-1);
}
function markovMoves(target) {
    let a = BOS; let b = BOS; let out = '';
    while (out.length < target) {
        const d = t2.get(`${a}\u0001${b}`) || t1.get(b) || t0m.get('');
        const tok = sampleFrom(d);
        out += tok; a = b; b = tok;
    }
    return out;
}

// ---- splice: first chunk from the start of a session, then random chunks.
function chunkOf(srcIdx, fromStart) {
    const toks = tokenized[srcIdx];
    if (!toks.length) return '';
    const len = rng.range(10, 120);
    const start = fromStart ? 0 : rng.int(Math.max(1, toks.length - 5));
    return toks.slice(start, start + len).join('');
}
function spliceMoves(target, firstIdx) {
    const used = [sources[firstIdx].source];
    let out = chunkOf(firstIdx, true);
    while (out.length < target) {
        const idx = sources.indexOf(rng.pick(sources));
        used.push(sources[idx].source);
        out += chunkOf(idx, false);
    }
    return { moves: out, used };
}

function randomDatetime(lo = 2000, hi = 2030) {
    const year = rng.range(lo, hi);
    const month = rng.range(1, 12);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    const p = (n) => String(n).padStart(2, '0');
    return `${year}${p(month)}${p(rng.range(1, days))}${p(rng.range(0, 23))}${p(rng.range(0, 59))}${p(rng.range(0, 59))}`;
}
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + rng.range(3600, 60 * 86400));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}
const newSeed = () => 1 + rng.int(0x7fffffff);

// Split moves at a token boundary between 30% and 70% of their length.
function splitPoint(moves) {
    const toks = tokenize(moves);
    const want = Math.floor(moves.length * (0.3 + 0.4 * rng.next()));
    let n = 0;
    for (const t of toks) { if (n + t.length > want) break; n += t.length; }
    return Math.max(1, n);
}

// ---- deep: a debug-mode game that jumps around the dungeon with ^V, wishes
// for items and uses them, creates monsters, maps levels, and walks with the
// Markov model between those events. Key syntax follows the wizard-mode
// sessions (seed0360, seed0367, seed0373, seed0108, seed5002 and others).
let deepNames = null;
const ESC = '\x1b';
const DIRS = 'hjklyubn';
// Inventory size at start per role, measured from C (two seeds each; a few
// roles get a random extra item, so the wished item's letter can be off by
// one, which then uses another item instead).
const START_INV = { Archeologist: 9, Barbarian: 5, Caveman: 5, Healer: 12, Knight: 8, Monk: 11, Priest: 9, Rogue: 6, Ranger: 6, Samurai: 5, Tourist: 12, Valkyrie: 5, Wizard: 14 };
const INVLETS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
const chance = (p) => rng.next() < p;
// The ^V menu (print_dungeon) is three pages in tty: page 1 holds the
// Dungeons of Doom and Gehennom (about a-s), page 2 the rest of Gehennom,
// the Mines, the Quest, Sokoban and Vlad's Tower (about t-I), and page 3
// the Elemental Planes and the tutorial. A letter that is not on the shown
// page is ignored, so the trailing ESC closes the menu in that case.
function levelportMenu() {
    const page = weighted([[1, 45], [2, 50], [3, 5]]);
    const letters = page === 1 ? 'abcdefghijklmnopqrs' : page === 2 ? 'tuvwxyzABCDEFGHI' : 'KLMN';
    return `\x16?\n${' '.repeat(page - 1)}${rng.pick([...letters])}${ESC}${ESC}`;
}
function levelportNumber() {
    const n = weighted([[rng.range(2, 9), 25], [rng.range(10, 27), 40], [rng.range(28, 52), 35]]);
    let s = `\x16${n}\n${ESC}${ESC}`;
    // From the Dungeons of Doom a level below Medusa's dungeon lands in the
    // Valley (teleport.c level_tele -> find_hell); a second jump goes deeper.
    if (n >= 28 && chance(0.6)) s += `\x16${rng.range(30, 52)}\n${ESC}${ESC}`;
    return s;
}
function wish(state) {
    const o = rng.pick(deepNames.objects);
    let pre = '';
    if (chance(0.3)) pre = `${rng.pick(['blessed', 'uncursed', 'cursed'])} `;
    if ((o.cls === 'weapon' || o.cls === 'armor') && chance(0.3)) pre += `${rng.pick(['+', '-'])}${rng.range(0, 3)} `;
    if ((o.cls === 'weapon' || o.cls === 'gem' || o.cls === 'potion' || o.cls === 'food') && chance(0.15)) pre = `${rng.range(2, 9)} ${pre}`;
    const letter = INVLETS[Math.min(INVLETS.length - 1, state.next++)];
    state.items.push({ letter, cls: o.cls });
    return `\x17${pre}${o.name}\n${ESC}${ESC}`;
}
function useItem(state) {
    if (!state.items.length) return wish(state);
    const { letter: L, cls } = rng.pick(state.items);
    const d = () => rng.pick([...`${DIRS}${DIRS}<>.`]);
    switch (cls) {
    case 'wand': return `z${L}${d()}${ESC}${ESC}`;
    case 'potion': return `q${L}${ESC}${ESC}`;
    case 'scroll': return `r${L}${ESC}${ESC}`;
    case 'spellbook': return chance(0.5) ? `r${L}${ESC}${ESC}` : `Za${d()}${ESC}${ESC}`;
    case 'ring': return `P${L}${rng.pick(['r', 'l'])}${ESC}`;
    case 'amulet': return `P${L}${ESC}`;
    case 'armor': return `W${L}${ESC}`;
    case 'weapon': return chance(0.5) ? `w${L}${ESC}` : `t${L}${d()}${ESC}`;
    case 'tool': return `a${L}${d()}${ESC}${ESC}`;
    case 'food': return `e${L}${ESC}${ESC}`;
    case 'gem': return `t${L}${d()}${ESC}`;
    default: return `d${L}${ESC}`;
    }
}
const genesis = () => `\x07${chance(0.15) ? rng.range(2, 4) : ''}${rng.pick(deepNames.monsters)}\n${ESC}${ESC}`;
const polyself = () => `#polyself\n${rng.pick(deepNames.monsters)}\n${ESC}${ESC}`;
const levelchange = () => `#levelchange\n${rng.range(5, 30)}\n${ESC}${ESC}`;
const mapping = () => weighted([
    ['\x06', 3], ['\x05', 1], [`\t${ESC}${ESC}`, 2],
    [`#terrain\n${rng.pick([...'abcde'])}${ESC}${ESC}${ESC}`, 2],
    [`#overview\n${ESC}${ESC}`, 1],
]);
function tport() {
    let s = '\x14';
    for (let k = rng.range(1, 6); k > 0; k--) s += rng.pick([...`${DIRS}HJKLYUBN`]);
    return `${s}.${ESC}`;
}
function deepEvent(state, opening) {
    const ev = weighted(opening
        ? [['levelport', 30], ['wish', 30], ['levelchange', 8], ['map', 12], ['genesis', 8], ['use', 6], ['poly', 3], ['tport', 3]]
        : [['levelport', 22], ['use', 30], ['wish', 14], ['map', 12], ['genesis', 9], ['poly', 4], ['tport', 5], ['levelchange', 4]]);
    switch (ev) {
    case 'levelport': return chance(0.4) ? levelportMenu() : levelportNumber();
    case 'wish': return wish(state);
    case 'use': return useItem(state);
    case 'levelchange': return levelchange();
    case 'map': return mapping();
    case 'genesis': return genesis();
    case 'poly': return polyself();
    default: return tport();
    }
}
function deepGame(id) {
    if (!deepNames) deepNames = JSON.parse(fs.readFileSync(arg('--wish-names', path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'wish-names.json')), 'utf8'));
    const character = pickCharacter(rng);
    character.name = rng.pick(NAMES);
    const legacy = chance(0.25); const tutorial = chance(0.1);
    const tokens = ['playmode:debug'];
    if (!legacy) tokens.push('!legacy');
    if (!tutorial) tokens.push('!tutorial');
    for (const [t, p] of [['!autopickup', 0.7], ['symset:DECgraphics', 0.6], ['suppress_alert:3.4.3', 0.5], ['showexp', 0.3], ['time', 0.3], ['color', 0.3], ['lit_corridor', 0.2], ['!verbose', 0.1], ['pettype:none', 0.15], ['pushweapon', 0.15]]) if (chance(p)) tokens.push(t);
    const nethackrc = buildRc(character, tokens, []);
    // Start keys: dismiss the legacy text and the welcome --More-- that
    // follows it, and decline the tutorial (probed in C).
    let moves = `${legacy ? '  ' : ''}${tutorial ? 'n' : ''}`;
    const state = { next: START_INV[character.role], items: [] };
    if (chance(0.5)) moves += levelchange();
    for (let k = rng.range(3, 8); k > 0; k--) moves += deepEvent(state, true);
    const target = Math.min(MAX_KEYS, moves.length + rng.range(250, 1100));
    while (moves.length < target) {
        // Drop the Markov model's save command (S): sessions end with one,
        // and a save there would end the game before it reaches deep levels.
        const walk = tokenize(markovMoves(rng.range(40, 220))).filter((t) => t !== 'S').join('');
        const ev = deepEvent(state, false);
        if (moves.length + walk.length + ev.length > MAX_KEYS) {
            moves += walk.slice(0, Math.max(0, MAX_KEYS - moves.length));
            break;
        }
        moves += walk + ev;
    }
    const seed = newSeed();
    const datetime = randomDatetime();
    let segments;
    if (chance(TWO_SEG_SHARE) && moves.length >= 4) {
        const p = splitPoint(moves);
        segments = [
            { seed, datetime, nethackrc, moves: `${moves.slice(0, p)}${ESC}${ESC}${ESC}Sy` },
            { seed: newSeed(), datetime: laterDatetime(datetime), nethackrc, moves: moves.slice(p) },
        ];
    } else {
        segments = [{ seed, datetime, nethackrc, moves }];
    }
    return { id, family: 'deep', twoSeg: segments.length === 2, rcSource: 'deep', sources: ['deep'], character, recipe: { version: 5, segments } };
}

const FAMILIES = ['verbatim', 'tmarkov', 'tsplice'];
const lines = [];
let oldCount = 0;
for (let i = 0; i < COUNT; i++) {
    const id = `g${String(i + 1).padStart(5, '0')}`;
    if (Math.floor((i + 1) * DEEP_SHARE) > Math.floor(i * DEEP_SHARE)) {
        lines.push(JSON.stringify(deepGame(id)));
        continue;
    }
    const family = FAMILIES[oldCount++ % 3];
    const twoSeg = rng.next() < TWO_SEG_SHARE;
    const character = pickCharacter(rng);
    const base = rng.pick(playable);
    const baseIdx = sources.indexOf(base);
    character.name = base.name || rng.pick(NAMES);
    const target = Math.max(30, rng.pick(playable).moves.length);
    let moves; let used;
    if (family === 'verbatim') { moves = base.moves; used = [base.source]; }
    else if (family === 'tmarkov') { moves = markovMoves(target); used = ['markov']; }
    else ({ moves, used } = spliceMoves(target, baseIdx));
    const nethackrc = buildRc(character, base.tokens, base.otherLines);
    const seed = newSeed();
    const datetime = randomDatetime();
    let segments;
    if (twoSeg && moves.length >= 4) {
        const p = splitPoint(moves);
        segments = [
            { seed, datetime, nethackrc, moves: `${moves.slice(0, p)}\x1b\x1b\x1bSy` },
            { seed: newSeed(), datetime: laterDatetime(datetime), nethackrc, moves: moves.slice(p) },
        ];
    } else {
        segments = [{ seed, datetime, nethackrc, moves }];
    }
    lines.push(JSON.stringify({
        id, family, twoSeg: segments.length === 2, rcSource: base.source, sources: used,
        character, recipe: { version: 5, segments },
    }));
}
fs.writeFileSync(OUT, `${lines.join('\n')}\n`);
console.log(`wrote ${lines.length} games to ${OUT}`);
