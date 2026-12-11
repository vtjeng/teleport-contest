// The pure parts of generators/failure-neighbourhood.mjs (README.md,
// "Failure neighbourhoods"): read a failing game's keys as the semantic units
// C saw them, and edit one unit at a time.
//
// A witness is a scripted game (a recipe) together with its C recording.
// annotate() gives each key the role C's screen shows for it: a command, an
// answer at a prompt (a wish, a monster name, a direction, an inventory
// letter, y or n), a menu selection, a --More-- dismissal or typed text. The
// screen before key i is the recording's step i (step 0 is the first screen,
// step k the screen after the segment's k-th key), so the role comes from C,
// not from guessing at the keys.
//
// editSites() lists, for each operator, the places one edit can be made and
// the values it can take there; applyEdit() makes one. Every edit changes one
// unit, one rc option or the character, and leaves the seed, the date and
// every other key alone.
import { VALID_CHARACTERS, screenText } from './lib.mjs';

export const DIRECTIONS = 'hjklyubn<>.';

// Commands inserted by the command-insert operator: commands that take no
// answer, or whose window ESC closes, so the keys after them keep their
// meaning when the inserted command does not open a --More--.
export const INSERT_COMMANDS = ['s', ':', 'i\x1b', 'x', '\x12', 'h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', '\x18\x1b', '10s', '\x0f\x1b'];

// Options the option operator may add. number_pad is left out: it changes
// what every later movement key means, which is not a small edit.
export const OPTION_ADDITIONS = ['autopickup', '!autopickup', 'time', 'showexp', 'showscore', 'lit_corridor', '!verbose',
    'color', '!color', 'pettype:none', 'pettype:cat', 'pettype:dog', 'symset:DECgraphics', 'rest_on_space', 'pushweapon',
    'hilite_pet', '!sparkle', 'autodig', 'safe_pet', '!safe_pet', 'confirm', '!confirm', 'fixinv', '!fixinv', 'sortloot:n', 'menustyle:traditional'];
// Options the option operator never changes: they decide the game's mode,
// the hero or the interface the keys were written for.
const FIXED_OPTIONS = new Set(['playmode', 'name', 'role', 'race', 'gender', 'align', 'character', 'alignment', 'windowtype', 'number_pad', 'tutorial', 'legacy']);

// ------------------------------------------------------------ screens

const MORE_RE = /--More--\s*$/u;
const MENU_END_RE = /\((?:end|\d+ of \d+)\)\s*$/u;
const WISH_RE = /For what do you wish\?/u;
const MONSTER_RE = /(?:Create|Become) what kind of monster\?/u;
const DIR_RE = /In what direction\?/u;
const YN_RE = /\[([ynaq#]{2,5})\](?: \(.\))?\s*$/u;
// getpos.c prompts, answered with the cursor on the map.
const GETPOS_RE = /\(For instructions type a \?\)|^Pick an? |^Where do you want to /u;
const ITEM_RE = /\[([^\][]*?)(?: or )?\?\*\]\s*$/u;

// The letters an inventory prompt offers: "[a-cf or ?*]" gives a, b, c, f.
export function promptLetters(spec) {
    const out = [];
    const s = String(spec).replace(/\s*or\s*$/u, '').trim();
    for (let i = 0; i < s.length; i++) {
        if (s[i + 1] === '-' && i + 2 < s.length && /[A-Za-z]/u.test(s[i]) && /[A-Za-z]/u.test(s[i + 2])) {
            for (let c = s.charCodeAt(i); c <= s.charCodeAt(i + 2); c++) out.push(String.fromCharCode(c));
            i += 2;
        } else if (/[A-Za-z$-]/u.test(s[i])) out.push(s[i]);
    }
    return [...new Set(out)];
}

// The selection letters of a menu screen: rows "a - a +1 long sword". A tty
// menu drawn over the map starts every row at the column of its "(end)" or
// "(1 of 2)", so only the text from that column on is read.
export function menuLetters(lines) {
    const endLine = lines.findLast((l) => MENU_END_RE.test(l)) ?? '';
    const col = endLine.search(/\((?:end|\d+ of \d+)\)\s*$/u);
    const out = [];
    for (const l of lines) { const m = l.slice(Math.max(0, col)).match(/^\s*([A-Za-z$]) - \S/u); if (m) out.push(m[1]); }
    return [...new Set(out)];
}

// What the screen before a key asks for. Returns { kind, prompt, choices }:
// kind is 'more', 'menu', 'getpos' (a map position), 'wish', 'monster',
// 'dir', 'yn', 'item', 'text' (another prompt on the top line, with the
// cursor on it) or 'command'.
export function screenState(step) {
    const lines = screenText(step?.screen);
    const top = (lines[0] ?? '').trimEnd();
    const cursorRow = Array.isArray(step?.cursor) ? step.cursor[1] : null;
    if (lines.some((l) => MORE_RE.test(l))) return { kind: 'more', prompt: top };
    if (lines.slice(1).some((l) => MENU_END_RE.test(l))) return { kind: 'menu', prompt: top, choices: menuLetters(lines) };
    if (cursorRow !== 0 && GETPOS_RE.test(top)) return { kind: 'getpos', prompt: top };
    if (cursorRow !== 0 || !top) return { kind: 'command', prompt: '' };
    if (WISH_RE.test(top)) return { kind: 'wish', prompt: top };
    if (MONSTER_RE.test(top)) return { kind: 'monster', prompt: top };
    if (DIR_RE.test(top)) return { kind: 'dir', prompt: top };
    const yn = top.match(YN_RE);
    if (yn) return { kind: 'yn', prompt: top, choices: [...yn[1]].filter((c) => c !== '#') };
    const item = top.match(ITEM_RE);
    if (item) return { kind: 'item', prompt: top, choices: promptLetters(item[1]) };
    return { kind: 'text', prompt: top };
}

const ENDS_TEXT = new Set(['\r', '\n', '\x1b']);
const TEXT_KINDS = new Set(['wish', 'monster', 'text']);

// The units of one recorded segment: [{ kind, start, end, text, ... }],
// covering moves[0..keys) in order, where keys is the number of keys C read
// (steps.length - 1). A text unit (wish, monster, text) runs from its first
// typed key to the key that ends it (Return or ESC) and keeps the prompt; a
// count and its command, and '#' with its command name, are one 'command'
// unit. Single-key answers (dir, yn, item, menu) carry the choices the
// screen offered.
export function annotateSegment(seg) {
    const moves = seg.moves ?? '';
    const steps = seg.steps ?? [];
    const keys = Math.min(moves.length, Math.max(0, steps.length - 1));
    const units = [];
    let i = 0;
    while (i < keys) {
        const st = screenState(steps[i]);
        const key = moves[i];
        if (st.kind === 'command' && key === '#') {
            let j = i + 1;
            while (j < keys && !ENDS_TEXT.has(moves[j - 1])) j++;
            units.push({ kind: 'command', start: i, end: j, text: moves.slice(i, j), ext: moves.slice(i + 1, j).replace(/[\r\n\x1b]$/u, '') });
            i = j; continue;
        }
        if (st.kind === 'command' && /[1-9]/u.test(key)) {
            let j = i;
            while (j < keys && /[0-9]/u.test(moves[j])) j++;
            if (j < keys) {
                units.push({ kind: 'command', start: i, end: j + 1, text: moves.slice(i, j + 1), count: Number(moves.slice(i, j)), after: moves[j] });
                i = j + 1; continue;
            }
        }
        if (TEXT_KINDS.has(st.kind)) {
            // The answer runs while C echoes it after the prompt, and ends
            // with Return or ESC, or with a key after which the prompt is
            // gone (a prompt that took one key).
            let j = i;
            while (j < keys) {
                const k = moves[j++];
                if (ENDS_TEXT.has(k)) break;
                const next = screenText(steps[j]?.screen)[0] ?? '';
                if (!next.startsWith(st.prompt)) break;
            }
            units.push({ kind: st.kind, start: i, end: j, text: moves.slice(i, j), prompt: st.prompt });
            i = j; continue;
        }
        const u = { kind: st.kind, start: i, end: i + 1, text: key };
        if (st.prompt) u.prompt = st.prompt;
        if (st.choices) u.choices = st.choices;
        units.push(u);
        i += 1;
    }
    return units;
}

// The actions of a segment's units: each starts at a 'command' unit and holds
// the answers, menus and --More-- dismissals up to the next one. Units before
// the first command form an action of their own.
export function actionsOf(units) {
    const out = [];
    for (const u of units) {
        if (u.kind === 'command' || !out.length) out.push({ start: u.start, end: u.end, units: [u] });
        else { const a = out.at(-1); a.end = u.end; a.units.push(u); }
    }
    return out;
}

// ------------------------------------------------------------ rc text

const RC_CHAR_RE = /\b(role|race|gender|align):([A-Za-z]+)/gu;

// The character an rc text names, when it names all four of role, race,
// gender and alignment; otherwise null.
export function rcCharacter(rc) {
    const found = {};
    for (const m of String(rc).matchAll(RC_CHAR_RE)) found[m[1]] = m[2];
    return ['role', 'race', 'gender', 'align'].every((k) => found[k]) ? found : null;
}

// The valid characters (lib.mjs VALID_CHARACTERS) that differ from c in
// exactly one of role, race, gender and alignment, compared ignoring case.
export function characterNeighbours(c) {
    const lc = (s) => String(s).toLowerCase();
    return VALID_CHARACTERS.filter((v) => ['role', 'race', 'gender', 'align'].filter((k) => lc(v[k]) !== lc(c[k])).length === 1);
}

// The rc OPTIONS tokens the option operator may toggle: boolean options
// (no value) that are not in FIXED_OPTIONS.
export function rcToggles(rc) {
    const out = [];
    for (const line of String(rc).split('\n')) {
        const m = line.match(/^\s*OPTIONS\s*=\s*(.*)$/iu);
        if (!m) continue;
        for (const t0 of m[1].split(',')) {
            const t = t0.trim();
            if (!t || /[:=]/u.test(t)) continue;
            const name = t.replace(/^!/u, '').replace(/^no(?=[a-z])/u, '');
            if (FIXED_OPTIONS.has(name.toLowerCase())) continue;
            out.push(t);
        }
    }
    return [...new Set(out)];
}
const optName = (t) => t.replace(/^!/u, '').split(/[:=]/u, 1)[0].trim().toLowerCase();
const negate = (t) => (t.startsWith('!') ? t.slice(1) : `!${t}`);

// rc with one OPTIONS token replaced (from -> to), or with `to` added on a
// line of its own when from is null.
export function editRcOption(rc, from, to) {
    if (from == null) return `${String(rc).replace(/\n*$/u, '')}\nOPTIONS=${to}\n`;
    let done = false;
    const lines = String(rc).split('\n').map((line) => {
        const m = line.match(/^(\s*OPTIONS\s*=\s*)(.*)$/iu);
        if (!m || done) return line;
        const toks = m[2].split(',');
        const i = toks.findIndex((t) => t.trim() === from);
        if (i < 0) return line;
        toks[i] = toks[i].replace(from, to);
        done = true;
        return m[1] + toks.join(',');
    });
    if (!done) throw new Error(`rc has no OPTIONS token ${from}`);
    return lines.join('\n');
}

// rc with the character's four fields set to c's.
export function editRcCharacter(rc, c) {
    return String(rc).replace(RC_CHAR_RE, (m, k) => `${k}:${c[k]}`);
}

// ------------------------------------------------------------ vocabularies

// Wish text without its leading count, blessing and enchantment, as
// objnam.c readobjnam() strips them: "2 blessed +3 long sword" gives
// "long sword".
export function wishBody(text) {
    let t = String(text).trim();
    for (;;) {
        const n = t.replace(/^(?:\d+\s+|an?\s+|the\s+|blessed\s+|uncursed\s+|cursed\s+|holy\s+|unholy\s+|[+-]\d+\s+|greased\s+|erodeproof\s+|fixed\s+|rustproof\s+|fireproof\s+)/iu, '');
        if (n === t) return t;
        t = n;
    }
}

// Replacement wish texts for one wish: other objects of the same class, then
// the same object blessed, cursed, enchanted or counted. objects is
// wish-names.json's list of { name, cls }.
export function wishChoices(text, objects) {
    const body = wishBody(text);
    const hit = objects.find((o) => o.name === body) ?? objects.find((o) => body.endsWith(o.name));
    const same = hit ? objects.filter((o) => o.cls === hit.cls && o.name !== hit.name).map((o) => o.name) : [];
    const variants = [`blessed ${body}`, `cursed ${body}`, `uncursed ${body}`, `+3 ${body}`, `-1 ${body}`, `2 ${body}`].filter((v) => v !== text);
    return { same, variants };
}

// Replacement monster names: the names up to `near` places either side in
// wish-names.json's list (monst.c order, so mostly the same class), then the
// whole list.
export function monsterChoices(text, monsters, near = 4) {
    const i = monsters.indexOf(String(text).trim());
    const close = i < 0 ? [] : monsters.slice(Math.max(0, i - near), i + near + 1).filter((m) => m !== monsters[i]);
    return { close, all: monsters.filter((m) => m !== String(text).trim()) };
}

// Replacement counts for a count n.
export function countChoices(n) {
    return [...new Set([1, n - 1, n + 1, 2 * n, n + 10])].filter((c) => c > 0 && c !== n && c < 10000);
}

// ------------------------------------------------------------ defect classes

// A coarser key for one defect seen in several places. A map or animation
// row's key holds the row's text, so the same wrong glyph on another row or
// column gets a new key; the class key is the first cell that differs
// ('cell: C x vs JS y'). For a text row it is what the port printed, with
// digits masked, since the C text there varies with the game. When one side
// is blank where the other shows something, the class says only that: the
// text shown varies with the game (a welcome naming another role, another
// object under the hero) while the defect, a row or cell one side failed to
// draw or to clear, stays. The recorder's HOME, whose path depends on the
// batch directory, is masked. Other rows keep their group key (key,
// group-key.mjs groupKey(r); null for a passing row).
const wordy = (t) => /[A-Za-z]{4,}/u.test(t);
const maskText = (t) => String(t ?? '').replace(/\S*nh-rec-\S*/gu, '<home>').replace(/\d+/gu, '#').replace(/\s+/gu, ' ').trim().slice(0, 72);
export function classKey(r, key) {
    const f = r?.first;
    if (key == null || !f || typeof f.cRow !== 'string' || typeof f.jsRow !== 'string') return key == null ? null : maskText(key);
    const where = f.row === 0 ? 'top line' : 'row';
    const c = [...f.cRow]; const j = [...f.jsRow];
    let i = 0;
    while (i < Math.max(c.length, j.length) && (c[i] ?? ' ') === (j[i] ?? ' ')) i++;
    const cc = c[i] ?? ' '; const jc = j[i] ?? ' ';
    if (f.row === 0 || wordy(f.cRow) || wordy(f.jsRow)) {
        if (!f.cRow.trim() || !f.jsRow.trim()) return `${f.kind} ${where}: ${f.cRow.trim() ? 'JS' : 'C'} blank`;
        return `${f.kind} text: JS "${maskText(f.jsRow)}"`;
    }
    if (cc === ' ' || jc === ' ') return `cell: ${cc === ' ' ? 'C' : 'JS'} blank`;
    return `cell: C '${cc}' vs JS '${jc}'`;
}

// ------------------------------------------------------------ edits

// Every operator's sites in a witness. witness: { recipe, recording }, where
// recording is the C recording of recipe (same segments and moves). vocab:
// { objects, monsters } from wish-names.json. Returns { op: [site, ...] }; a
// site is { seg, start, end, from, choices } for a key edit, with start ==
// end for an insertion, or { seg, field, from, choices } for an rc edit.
export function editSites(witness, vocab) {
    const sites = {};
    const add = (op, s) => { if (s.choices.length) (sites[op] ??= []).push(s); };
    witness.recording.segments.forEach((seg, si) => {
        const units = annotateSegment(seg);
        for (const u of units) {
            const body = u.text.replace(/[\r\n\x1b]$/u, '');
            const term = u.text.slice(body.length);
            const keyEdit = (op, choices, trail = term) => add(op, { seg: si, start: u.start, end: u.end, from: u.text, choices: choices.map((c) => c + trail) });
            if (u.kind === 'wish' && body) {
                const { same, variants } = wishChoices(body, vocab.objects);
                keyEdit('wish-object', same);
                keyEdit('wish-modifier', variants);
            } else if (u.kind === 'monster' && body) {
                const { close, all } = monsterChoices(body, vocab.monsters);
                keyEdit('monster', close.length ? close : all);
            } else if (u.kind === 'dir') {
                keyEdit('direction', [...DIRECTIONS].filter((d) => d !== u.text), '');
            } else if (u.kind === 'item' || u.kind === 'menu' || u.kind === 'yn') {
                const op = { item: 'item-letter', menu: 'menu-choice', yn: 'yes-no' }[u.kind];
                if ((u.choices ?? []).includes(u.text)) keyEdit(op, u.choices.filter((c) => c !== u.text), '');
            } else if (u.kind === 'command' && u.count != null) {
                keyEdit('count', countChoices(u.count).map((c) => `${c}${u.after}`), '');
            }
        }
        // Insertions go before each action, and after the last one in every
        // segment but the last: a witness ends at its first mismatch, which
        // keys after its last can no longer change. Deletions remove one
        // whole action (a command with its answers).
        const actions = actionsOf(units);
        for (const a of actions) add('command-insert', { seg: si, start: a.start, end: a.start, from: '', choices: INSERT_COMMANDS });
        const keys = units.length ? units.at(-1).end : 0;
        if (si < witness.recording.segments.length - 1 && keys > 0) add('command-insert', { seg: si, start: keys, end: keys, from: '', choices: INSERT_COMMANDS });
        for (const a of actions) if (a.units[0].kind === 'command') add('action-delete', { seg: si, start: a.start, end: a.end, from: seg.moves.slice(a.start, a.end), choices: [''] });
    });
    // The character and the options are those of the first segment; a later
    // segment that restores a save keeps its own rc unchanged.
    const rc = witness.recipe.segments[0].nethackrc ?? '';
    const c = rcCharacter(rc);
    if (c) add('character', { seg: 0, field: 'character', from: c, choices: characterNeighbours(c) });
    const toggles = rcToggles(rc);
    const present = new Set(String(rc).split(/[\n,=]/u).map((t) => optName(t.trim())));
    add('option', {
        seg: 0, field: 'option', from: null,
        choices: [...toggles.map((t) => ({ from: t, to: negate(t) })), ...OPTION_ADDITIONS.filter((t) => !present.has(optName(t))).map((t) => ({ from: null, to: t }))],
    });
    return sites;
}

// The recipe with one edit made: { op, seg, start, end, to } for keys, or
// { op: 'character', to: character } or { op: 'option', to: { from, to } }.
export function applyEdit(recipe, edit) {
    const out = structuredClone(recipe);
    if (edit.op === 'character') {
        out.segments[0].nethackrc = editRcCharacter(out.segments[0].nethackrc, edit.to);
    } else if (edit.op === 'option') {
        out.segments[0].nethackrc = editRcOption(out.segments[0].nethackrc, edit.to.from, edit.to.to);
    } else {
        const s = out.segments[edit.seg];
        s.moves = s.moves.slice(0, edit.start) + edit.to + s.moves.slice(edit.end);
    }
    return out;
}

// Up to n distinct edits of a witness, drawn with rng (lib.mjs makeRng()):
// every operator that has a site is used once before any is used twice, and
// after that operators are drawn by weight. weights maps an operator to its
// weight (default 1). An edit whose recipe equals the witness's or an earlier
// edit's is drawn again, up to 20 * n draws in all.
export function sampleEdits(witness, sites, n, rng, weights = {}) {
    const ops = Object.keys(sites).sort();
    const w = (op) => weights[op] ?? 1;
    const seen = new Set([JSON.stringify(witness.recipe)]);
    const out = [];
    const first = ops.filter((op) => w(op) > 0);
    for (let i = first.length - 1; i > 0; i--) { const j = rng.int(i + 1); [first[i], first[j]] = [first[j], first[i]]; }
    const total = ops.reduce((a, op) => a + w(op), 0);
    for (let draws = 0; out.length < n && draws < 20 * n && total > 0; draws++) {
        let op = first.shift();
        if (!op) {
            let r = rng.next() * total;
            op = ops.find((o) => (r -= w(o)) < 0) ?? ops.at(-1);
        }
        const site = rng.pick(sites[op]);
        const to = rng.pick(site.choices);
        const edit = { op, seg: site.seg, ...(site.field ? {} : { start: site.start, end: site.end }), from: site.from, to };
        const recipe = applyEdit(witness.recipe, edit);
        const k = JSON.stringify(recipe);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ edit, recipe });
    }
    return out;
}
