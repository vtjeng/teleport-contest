// Games one edit away from a failing game (README.md, "Failure
// neighbourhoods"). Each witness is a failing game with its C recording,
// usually a game reduce.mjs reduced. For each one this writes the unedited
// witness (family 'control') and up to --count neighbours, each with one
// edit (neighbourhood.mjs): another wish, monster, direction, inventory
// letter, menu choice, y/n answer or count; one command inserted or one
// action deleted; or one rc option or one field of the character changed.
// The seed, the date and every other key stay as they were. A neighbour's
// family is its operator's name.
//
// Usage (from a batch directory):
//   node failure-neighbourhood.mjs [--count 50] [--seed 1] [--prefix nb-]
//        [--out inputs/games.jsonl] [--weights op:w,...] <witness>...
// A witness is a reduce.mjs game directory (reduced.session.json and
// reduced-recording.session.json), a reduce.mjs --out directory (every game
// directory in it whose reduced game still fails, by summary.jsonl), or a
// recording (*.session.json), whose keys are taken whole.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, makeRng, parseRc, readJsonl } from '../lib.mjs';
import { freezeRecording, probeConfigPath } from '../ddmin.mjs';
import { editSites, sampleEdits } from '../neighbourhood.mjs';
import { groupKey } from '../group-key.mjs';

const args = process.argv.slice(2);
const FLAGS = new Set(['--count', '--seed', '--prefix', '--out', '--weights']);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const positional = args.filter((a, i) => !FLAGS.has(a) && !FLAGS.has(args[i - 1]));
const COUNT = Number(arg('--count', '50'));
const SEED = Number(arg('--seed', '1'));
const PREFIX = arg('--prefix', 'nb-');
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const WEIGHTS = Object.fromEntries((arg('--weights', '') || '').split(',').filter(Boolean).map((p) => { const [k, v] = p.split(':'); return [k, Number(v)]; }));
const vocab = JSON.parse(fs.readFileSync(new URL('data/wish-names.json', import.meta.url), 'utf8'));

// ------------------------------------------------------------ witnesses
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
function reducedWitness(dir) {
    const row = fs.existsSync(path.join(dir, 'reduced-row.json')) ? readJson(path.join(dir, 'reduced-row.json')) : null;
    return { id: path.basename(dir), dir, reduced: true, recipe: readJson(path.join(dir, 'reduced.session.json')), recording: readJson(path.join(dir, 'reduced-recording.session.json')), row };
}
function witnessesOf(p) {
    const abs = path.resolve(BASE, p);
    if (fs.statSync(abs).isFile()) {
        const recording = readJson(abs);
        return [{ id: path.basename(abs).replace(/\.session\.json$/u, ''), dir: null, reduced: false, recipe: { version: 5, segments: freezeRecording(recording) }, recording, row: null }];
    }
    if (fs.existsSync(path.join(abs, 'reduced.session.json'))) return [reducedWitness(abs)];
    // A reduce.mjs --out directory: its games whose reduced game reproduced.
    const ok = readJsonl(path.join(abs, 'summary.jsonl')).filter((s) => /^reduced \(/u.test(s.outcome ?? ''));
    return ok.map((s) => reducedWitness(path.join(abs, s.id))).filter((w) => fs.existsSync(path.join(w.dir, 'reduced-recording.session.json')));
}
const witnesses = positional.flatMap(witnessesOf).sort((a, b) => a.id.localeCompare(b.id));
if (!witnesses.length) throw new Error('no witnesses; name reduce.mjs output directories or recordings');

// ------------------------------------------------------------ games
// A game's own configfile_path keeps the original's length (ddmin.mjs
// probeConfigPath()): worker.mjs empties that HOME before recording, so
// games recorded at once must not share one.
const ownConfig = (recipe, tag) => {
    for (const s of recipe.segments) if (typeof s.configfile_path === 'string') s.configfile_path = probeConfigPath(s.configfile_path, tag);
    return recipe;
};
const lines = [];
const pad = (n, w) => String(n).padStart(w, '0');
witnesses.forEach((w, wi) => {
    // A 1-minimal reduced game already lost its failure to every one-unit
    // deletion reduce.mjs tried, so deleting an action is drawn less often.
    const weights = { ...(w.reduced ? { 'action-delete': 0.25 } : {}), ...WEIGHTS };
    const rng = makeRng((SEED * 1000003 + wi * 7919) >>> 0);
    const sites = editSites(w, vocab);
    const edits = sampleEdits(w, sites, COUNT, rng, weights);
    const name = parseRc(w.recipe.segments[0].nethackrc ?? '').name ?? w.row?.character?.name ?? null;
    // The witness's group by its reduce.mjs row; the control game's row gives
    // it again for this batch.
    const witnessGroup = w.row && !['pass', 'hostOnly'].includes(w.row.status) ? groupKey(w.row) : null;
    const base = { witness: w.id, witnessGroup, character: { name } };
    const wid = `${PREFIX}${pad(wi + 1, 2)}`;
    lines.push({ id: `${wid}-000`, family: 'control', ...base, edit: null, recipe: ownConfig(structuredClone(w.recipe), `-${pad(wi + 1, 2)}c`) });
    edits.forEach((e, k) => {
        lines.push({ id: `${wid}-${pad(k + 1, 3)}`, family: e.edit.op, ...base, edit: e.edit, recipe: ownConfig(e.recipe, `-${pad(wi + 1, 2)}n${pad(k + 1, 3)}`) });
    });
    const ops = Object.entries(sites).map(([op, l]) => `${op}:${l.length}`).join(' ');
    console.log(`${wid} ${w.id}: ${edits.length} neighbours; sites ${ops}`);
});
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
console.log(`wrote ${lines.length} games for ${witnesses.length} witnesses to ${OUT}`);
