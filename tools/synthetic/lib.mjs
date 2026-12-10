// Shared helpers for the synthetic test-case tools (README.md): a seeded PRNG,
// rc-file helpers, the valid character combinations and screen text.
import fs from 'node:fs';
import path from 'node:path';

// TOOLS is this directory. BASE is the batch's working directory, where a
// run keeps inputs/, recipes/, recordings/, tmp/ and its results: SYNTH_DIR
// when set, otherwise the current directory. A generator resolves a relative
// --out against BASE.
export const TOOLS = path.dirname(new URL(import.meta.url).pathname);
export const BASE = path.resolve(process.env.SYNTH_DIR || process.cwd());
// The repository under test is REPO, which repo.mjs exports.

// ---------------------------------------------------------------- PRNG
// splitmix32-style generator; deterministic from a 32-bit seed.
export function makeRng(seed) {
    let s = seed >>> 0;
    const next = () => {
        s = (s + 0x9e3779b9) >>> 0;
        let z = s;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
        return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
    };
    return {
        next,
        int: (n) => Math.floor(next() * n),
        range: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
        pick: (arr) => arr[Math.floor(next() * arr.length)],
    };
}

// ---------------------------------------------------------------- swarm
// Swarm configurations (Groce et al., "Swarm testing", ISSTA 2012): rather
// than mix every probe kind into every game, each game leaves out a random
// subset, so that some games run long without the kinds that would
// interrupt or mask others. omitKinds() drops each kind with probability
// omit and keeps at least one. The generators call it only under
// --omit-probe-kinds, so a generator run without that option makes no extra
// draw and writes the games it always wrote.
export function omitKinds(rng, kinds, omit) {
    const kept = kinds.filter(() => rng.next() >= omit);
    return kept.length ? kept : [kinds[rng.int(kinds.length)]];
}
// The --omit-probe-kinds value: null when absent, else a probability
// strictly between 0 and 1.
export function omitProbeKindsArg(args) {
    const i = args.indexOf('--omit-probe-kinds');
    if (i < 0) return null;
    const p = Number(args[i + 1]);
    if (!(p > 0 && p < 1)) throw new Error(`--omit-probe-kinds needs a probability between 0 and 1, not ${args[i + 1]}`);
    return p;
}

// ---------------------------------------------------------------- sessions
export function listSessionFiles(repo) {
    const out = [];
    for (const dir of ['sessions', 'sessions/holdout']) {
        const abs = path.join(repo, dir);
        for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
            if (e.isFile() && e.name.endsWith('.session.json')) out.push(path.join(dir, e.name));
        }
    }
    return out.sort();
}

const ESC_RE = /\x1b\[(\d+)C/gu;
export function screenText(screen) {
    return String(screen || '').split('\n').map((l) => l
        .replace(ESC_RE, (m, n) => ' '.repeat(Number(n)))
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')
        .replace(/[\x0e\x0f]/gu, ''));
}

// Index of the first step whose screen shows that the game proper has begun
// (legacy text, welcome, tutorial offer, restore, or a status line). Keys
// before it answered character-creation prompts.
export function gameStartStep(steps) {
    for (let i = 0; i < steps.length; i++) {
        const t = screenText(steps[i].screen).join('\n');
        if (/It is written in the Book of|welcome to NetHack|Welcome to NetHack|welcome back|Restoring save file|tutorial|Dlvl:|Dlvl /u.test(t)) return i;
    }
    return -1;
}

// ---------------------------------------------------------------- rc text
const CHAR_KEYS = new Set(['name', 'role', 'race', 'gender', 'align', 'character', 'alignment']);

function optName(tok) {
    let n = tok.trim().toLowerCase();
    while (n.startsWith('!') || n.startsWith('no')) {
        if (n.startsWith('!')) n = n.slice(1);
        else if (n.startsWith('no-')) n = n.slice(3);
        else n = n.slice(2);
        // "normal..." etc. are not negations; stop if what remains is not a known prefix case
        break;
    }
    return n.split(/[:=]/u, 1)[0].trim();
}

// Parse rc text into {name, other options (deduplicated by option name), non-OPTIONS lines}.
export function parseRc(rc) {
    const tokens = [];
    const otherLines = [];
    let name = null;
    for (const raw of String(rc || '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const m = line.match(/^OPTIONS\s*=\s*(.*)$/iu);
        if (!m) { otherLines.push(line); continue; }
        for (const t0 of m[1].split(',')) {
            const t = t0.trim();
            if (!t) continue;
            const key = t.split(/[:=]/u, 1)[0].trim().toLowerCase();
            if (CHAR_KEYS.has(key)) {
                if (key === 'name') name = t.slice(t.indexOf(':') + 1).trim();
                continue;
            }
            tokens.push(t);
        }
    }
    return { name, tokens, otherLines };
}

// Build rc text: one character line, then the remaining options with each
// option name appearing once (first occurrence wins), then other lines.
export function buildRc(character, tokens, otherLines) {
    const seen = new Set();
    const keep = [];
    for (const t of tokens) {
        const k = t.replace(/^!/u, '').split(/[:=]/u, 1)[0].trim().toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        keep.push(t);
    }
    const lines = [`OPTIONS=name:${character.name},role:${character.role},race:${character.race},gender:${character.gender},align:${character.align}`];
    if (keep.length) lines.push(`OPTIONS=${keep.join(',')}`);
    const seenLines = new Set();
    for (const l of otherLines) if (!seenLines.has(l)) { seenLines.add(l); lines.push(l); }
    return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- characters
// role.c roles[] and races[] allow masks.
const ROLES = {
    Archeologist: { races: ['human', 'dwarf', 'gnome'], genders: ['male', 'female'], aligns: ['lawful', 'neutral'] },
    Barbarian: { races: ['human', 'orc'], genders: ['male', 'female'], aligns: ['neutral', 'chaotic'] },
    Caveman: { races: ['human', 'dwarf', 'gnome'], genders: ['male', 'female'], aligns: ['lawful', 'neutral'] },
    Healer: { races: ['human', 'gnome'], genders: ['male', 'female'], aligns: ['neutral'] },
    Knight: { races: ['human'], genders: ['male', 'female'], aligns: ['lawful'] },
    Monk: { races: ['human'], genders: ['male', 'female'], aligns: ['lawful', 'neutral', 'chaotic'] },
    Priest: { races: ['human', 'elf'], genders: ['male', 'female'], aligns: ['lawful', 'neutral', 'chaotic'] },
    Rogue: { races: ['human', 'orc'], genders: ['male', 'female'], aligns: ['chaotic'] },
    Ranger: { races: ['human', 'elf', 'gnome', 'orc'], genders: ['male', 'female'], aligns: ['neutral', 'chaotic'] },
    Samurai: { races: ['human'], genders: ['male', 'female'], aligns: ['lawful'] },
    Tourist: { races: ['human'], genders: ['male', 'female'], aligns: ['neutral'] },
    Valkyrie: { races: ['human', 'dwarf'], genders: ['female'], aligns: ['lawful', 'neutral'] },
    Wizard: { races: ['human', 'elf', 'gnome', 'orc'], genders: ['male', 'female'], aligns: ['neutral', 'chaotic'] },
};
const RACE_ALIGNS = {
    human: ['lawful', 'neutral', 'chaotic'], elf: ['chaotic'], dwarf: ['lawful'],
    gnome: ['neutral'], orc: ['chaotic'],
};
export const VALID_CHARACTERS = [];
for (const [role, r] of Object.entries(ROLES)) {
    for (const race of r.races) for (const gender of r.genders) for (const align of r.aligns) {
        if (RACE_ALIGNS[race].includes(align)) VALID_CHARACTERS.push({ role, race, gender, align });
    }
}
export function pickCharacter(rng) {
    const role = rng.pick(Object.keys(ROLES));
    const opts = VALID_CHARACTERS.filter((c) => c.role === role);
    return { ...rng.pick(opts) };
}

// ---------------------------------------------------------------- tokens
// Split a key string into tokens: extended commands (#name<CR>), count
// prefixes with their command, text answers containing a space (wishes,
// engravings, names), and otherwise single keys.
export function tokenize(moves) {
    const out = [];
    let i = 0;
    while (i < moves.length) {
        const c = moves[i];
        if (c === '#') {
            const m = moves.slice(i).match(/^#[a-z][a-z ]{0,20}[\r\n]/u);
            if (m) { out.push(m[0]); i += m[0].length; continue; }
        }
        if (c >= '1' && c <= '9') {
            const m = moves.slice(i).match(/^[0-9]{1,4}[^0-9]/u);
            if (m) { out.push(m[0]); i += m[0].length; continue; }
        }
        if (/[A-Za-z]/u.test(c)) {
            const m = moves.slice(i).match(/^[A-Za-z][A-Za-z0-9 '\-+]{1,40}[\r\n]/u);
            if (m && m[0].includes(' ')) { out.push(m[0]); i += m[0].length; continue; }
        }
        out.push(c);
        i += 1;
    }
    return out;
}

export function readJsonl(file) {
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
