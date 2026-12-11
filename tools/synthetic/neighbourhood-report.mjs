// Tally a failure-neighbourhood batch (README.md, "Failure neighbourhoods").
// Each neighbour's result is one of:
//   pass        the port matched C;
//   tool        a tool failure (tally.mjs): no comparison;
//   same        it fails in its witness's group (the group of the witness's
//               control game in this batch);
//   known       it fails in another group already known: another witness's,
//               or one of the --known result files' (the seed batch);
//   new         any other group: a candidate sibling defect.
// A group key embeds up to 72 characters of a screen row, so a wish or
// monster swap can give the same defect a new key by naming another object.
// 'new (masked)' therefore counts again with the edited strings, and the
// role, race, gender and alignment words, masked in every key, and
// 'classes' counts the new groups whose classKey() no known group has.
//
// Usage (from the batch directory):
//   node neighbourhood-report.mjs [--games inputs/games.jsonl]
//        [--results results.jsonl] [--known <results.jsonl>]... [--json report.json]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, readJsonl } from './lib.mjs';
import { groupKey } from './group-key.mjs';
import { classKey as classKeyOf } from './neighbourhood.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const all = (k) => args.flatMap((a, i) => (args[i - 1] === k ? [a] : []));
const games = readJsonl(path.resolve(BASE, arg('--games', 'inputs/games.jsonl')));
const rows = new Map(readJsonl(path.resolve(BASE, arg('--results', 'results.jsonl'))).map((r) => [r.id, r]));
const PASSING = new Set(['pass', 'hostOnly']);
const TOOL_FAILURE = new Set(['cfail', 'workerError', 'jsRunnerError', 'jsTimeout']);
const keyOf = (r) => (!r || PASSING.has(r.status) || TOOL_FAILURE.has(r.status) ? null : groupKey(r));
const classKey = (r) => classKeyOf(r, keyOf(r));

// ------------------------------------------------------------ masking
const CHARACTER_WORDS = /\b(Archeologist|Barbarian|Cave(?:man|woman)|Healer|Knight|Monk|Priest(?:ess)?|Rogue|Ranger|Samurai|Tourist|Valkyrie|Wizard|human|elf|elven|dwarf|dwarven|gnome|gnomish|orc|orcish|male|female|lawful|neutral|chaotic)\b/giu;
const editStrings = (g) => {
    const e = g.edit;
    if (!e || typeof e.to !== 'string' || typeof e.from !== 'string') return [];
    return [e.from, e.to].map((s) => s.replace(/[\r\n\x1b]$/u, '').trim()).filter((s) => s.length >= 3);
};
function masked(key, g) {
    if (key == null) return null;
    let k = key;
    for (const s of editStrings(g)) k = k.split(s).join('<edit>');
    return k.replace(CHARACTER_WORDS, '<char>');
}

// ------------------------------------------------------------ known groups
const known = new Set();
const knownMasked = new Set();
const knownClass = new Set();
for (const f of all('--known')) {
    for (const r of readJsonl(path.resolve(BASE, f))) {
        const k = keyOf(r);
        if (k) { known.add(k); knownMasked.add(masked(k, {})); knownClass.add(classKey(r)); }
    }
}
const controls = new Map(); // witness -> control key
for (const g of games) {
    if (g.family !== 'control') continue;
    const r = rows.get(g.id);
    controls.set(g.witness, keyOf(r));
    if (keyOf(r)) { known.add(keyOf(r)); knownMasked.add(masked(keyOf(r), {})); knownClass.add(classKey(r)); }
}

// ------------------------------------------------------------ outcomes
const outcomes = [];
for (const g of games) {
    if (g.family === 'control') continue;
    const r = rows.get(g.id);
    if (!r) continue;
    const key = keyOf(r);
    const ctl = controls.get(g.witness);
    let out;
    if (PASSING.has(r.status)) out = 'pass';
    else if (TOOL_FAILURE.has(r.status)) out = 'tool';
    else if (key === ctl || masked(key, g) === masked(ctl, g)) out = 'same';
    else if (known.has(key)) out = 'known';
    else out = 'new';
    const newMasked = out === 'new' && !knownMasked.has(masked(key, g));
    const cls = classKey(r);
    const newClass = newMasked && !knownClass.has(cls);
    outcomes.push({ id: g.id, witness: g.witness, op: g.family, out, newMasked, newClass, key, maskedKey: masked(key, g), classKey: cls, recordMs: r.recordMs ?? 0, row: r, game: g });
}

const count = (list) => {
    const c = { n: list.length, pass: 0, tool: 0, same: 0, known: 0, new: 0 };
    for (const o of list) c[o.out]++;
    return c;
};
const newGroups = (list) => new Set(list.filter((o) => o.out === 'new').map((o) => o.key));
const newMaskedGroups = (list) => new Set(list.filter((o) => o.newMasked).map((o) => o.maskedKey));
const newClasses = (list) => new Set(list.filter((o) => o.newClass).map((o) => o.classKey));
const table = (by) => {
    const m = new Map();
    for (const o of outcomes) { const k = by(o); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
    return [...m.entries()].sort().map(([k, list]) => ({ k, ...count(list), groups: newGroups(list).size, maskedGroups: newMaskedGroups(list).size, classes: newClasses(list).size }));
};

const hours = (list) => list.reduce((a, o) => a + o.recordMs, 0) / 3.6e6;
const controlRows = games.filter((g) => g.family === 'control').map((g) => rows.get(g.id)).filter(Boolean);
const allNew = newGroups(outcomes);
const allMasked = newMaskedGroups(outcomes);
const allClasses = newClasses(outcomes);
const coreH = hours(outcomes) + controlRows.reduce((a, r) => a + (r.recordMs ?? 0), 0) / 3.6e6;

// A new group's first mismatch and the C functions that drew random
// numbers at that step of its first member's recording (a hint at the owner
// for a screen or cursor mismatch, which names no C function itself).
function stepCallers(o) {
    const f = o.row.first;
    if (!f) return [];
    const file = path.join(BASE, 'recordings', `${o.id}.session.json`);
    if (!fs.existsSync(file)) return [];
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    const steps = rec.segments[f.segment]?.steps ?? [];
    for (let s = f.step; s >= 0 && s >= f.step - 3; s--) {
        const fns = [...new Set((steps[s]?.rng ?? []).map((e) => String(e).match(/@ ([\w.]+)\(/u)?.[1]).filter(Boolean))];
        if (fns.length) return fns.slice(-4).map((fn) => (s === f.step ? fn : `${fn} (step ${s})`));
    }
    return [];
}
const groupList = [...allNew].map((key) => {
    const members = outcomes.filter((o) => o.key === key);
    const o = members[0];
    const f = o.row.first ?? {};
    return {
        key, members: members.length, newMasked: o.newMasked, newClass: o.newClass, classKey: o.classKey, witnesses: [...new Set(members.map((m) => m.witness))], ops: [...new Set(members.map((m) => m.op))],
        example: o.id, edit: o.game.edit, first: { kind: f.kind, segment: f.segment, step: f.step, cCaller: f.cCaller ?? null, cTop: f.cTop ?? null, cRow: f.cRow ?? null, jsRow: f.jsRow ?? null },
        stepCallers: f.kind === 'rng' ? [] : stepCallers(o),
    };
}).sort((a, b) => b.members - a.members);

const fmt = (c) => `${String(c.n).padStart(4)} ${String(c.pass).padStart(4)} ${String(c.same).padStart(4)} ${String(c.known).padStart(5)} ${String(c.new).padStart(4)} ${String(c.groups).padStart(6)} ${String(c.maskedGroups).padStart(6)} ${String(c.classes).padStart(7)} ${String(c.tool).padStart(4)}`;
const head = '   n pass same known  new groups masked classes tool';
console.log(`witness controls: ${[...controls.entries()].map(([w, k]) => `${w}: ${k ?? 'passes'}`).join('\n  ')}`);
console.log(`\nby witness\n${head}`);
for (const r of table((o) => o.witness)) console.log(`${fmt(r)}  ${r.k}`);
console.log(`\nby operator\n${head}`);
for (const r of table((o) => o.op)) console.log(`${fmt(r)}  ${r.k}`);
console.log(`\nall: ${fmt({ ...count(outcomes), groups: allNew.size, maskedGroups: allMasked.size, classes: allClasses.size })}`);
console.log(`C core-hours (recordMs, neighbours and controls): ${coreH.toFixed(3)}; new groups per core-hour ${(allNew.size / coreH).toFixed(1)}, masked ${(allMasked.size / coreH).toFixed(1)}, classes ${(allClasses.size / coreH).toFixed(1)}`);
console.log('\nnew groups');
for (const g of groupList) {
    console.log(`${String(g.members).padStart(3)} ${g.newMasked ? 'M' : ' '}${g.newClass ? 'C' : ' '} ${g.key}\n      e.g. ${g.example} ${g.edit?.op} ${JSON.stringify(g.edit?.from)?.slice(0, 40)} -> ${JSON.stringify(g.edit?.to)?.slice(0, 50)}; first ${g.first.kind} seg ${g.first.segment} step ${g.first.step}${g.first.cCaller ? ` C ${g.first.cCaller}` : ''}${g.stepCallers.length ? `; C at step: ${g.stepCallers.join(', ')}` : ''}`);
}
const jsonOut = arg('--json', null);
if (jsonOut) {
    fs.writeFileSync(path.resolve(BASE, jsonOut), JSON.stringify({
        controls: Object.fromEntries(controls), byWitness: table((o) => o.witness), byOperator: table((o) => o.op),
        all: { ...count(outcomes), groups: allNew.size, maskedGroups: allMasked.size, classes: allClasses.size }, coreHours: coreH, newGroups: groupList,
        outcomes: outcomes.map(({ row, game, ...o }) => o),
    }, null, 1));
}
