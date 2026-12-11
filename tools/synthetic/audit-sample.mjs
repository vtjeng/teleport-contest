// The audited port filter's sampler (README.md, "Audited port filter").
// From port-screen.mjs rows, predict which candidate games are worth
// recording in C, then send each to C with a known probability: --accept
// (default 1) when predicted worthwhile, --epsilon (default 0.05) when not.
// Every candidate's probability is logged, so audit-estimate.mjs can weight
// each recorded game by its inverse and estimate what the filter loses.
//
// Usage:
//   node audit-sample.mjs open-functions --targets <targets.json> --source <patched C dir>
//       [--reference-gains <game-gains rows.jsonl>]... --out <open-functions.json>
//   node audit-sample.mjs sample --games <games.jsonl> --screen <screen.jsonl>
//       --open-functions <open-functions.json> --seed <n> --log <log.jsonl> --out <selected games.jsonl>
//       [--epsilon 0.05] [--accept 1] [--rules error,open-fn] [--min-open 1] [--max-share 0.05]
//
// open-functions lists, per C function, its open target lines: lines of
// --targets that no --reference-gains row ran. --source is the recorder's C
// source, the upstream tree with nethack-c/patches applied, because the
// recorder's line numbers are those of the patched files. A function's extent
// runs from a line that starts with its name and '(' to the next line that
// starts with '}', the layout of every NetHack source file.
//
// The prediction is the union of the --rules:
//   error    the port threw, stopped at a fail-closed boundary, or reached a
//            note_unported() label.
//   open-fn  the port entered a js/ function whose name is a C function with
//            at least --min-open open lines, and at most --max-share of this
//            batch's candidates entered it. The port names each function after
//            the C function it translates (AGENTS.md), so a rarely entered
//            one suggests the game reached C code no recorded game ran. The
//            share is measured over the batch's own screen rows, so a
//            function every game enters, such as moveloop_core, says nothing.
//
// The draw for a game is a hash of --seed and its id, so it does not depend
// on the order of the games or on the other candidates. The log row:
// {id, family, predicted, reasons, pi, u, selected, screenMs}; the game is
// recorded when u < pi.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl } from './lib.mjs';

// ---------------------------------------------------------------- C extents
const DEFINITION = /^([A-Za-z_][A-Za-z0-9_]*)\(/u;
// [{name, first, last}] for the functions of one C file's text.
export function functionExtents(text) {
    const out = [];
    let candidate = null; let current = null;
    text.split('\n').forEach((line, i) => {
        const m = DEFINITION.exec(line);
        if (m && !current) candidate = { name: m[1], first: i + 1 };
        if (line.startsWith('{') && !current && candidate) current = candidate;
        else if (line.startsWith('}') && current) { out.push({ ...current, last: i + 1 }); current = null; candidate = null; }
    });
    return out;
}

// {function name: open line count} for the target lines ("src/x.c:123")
// marked open.
export function openFunctions(targetLines, open, sourceDir) {
    const extents = new Map();
    const counts = {};
    let unmapped = 0;
    targetLines.forEach((t, i) => {
        if (!open[i]) return;
        const cut = t.lastIndexOf(':');
        const file = t.slice(0, cut); const line = Number(t.slice(cut + 1));
        if (!extents.has(file)) {
            const p = path.join(sourceDir, file);
            extents.set(file, fs.existsSync(p) ? functionExtents(fs.readFileSync(p, 'latin1')) : []);
        }
        const fn = extents.get(file).find((e) => e.first <= line && line <= e.last);
        if (!fn) { unmapped++; return; }
        counts[fn.name] = (counts[fn.name] ?? 0) + 1;
    });
    return { counts, unmapped };
}

// ---------------------------------------------------------------- prediction
// screenRows: port-screen.mjs rows; table: its function table. Returns
// Map(id -> reasons array, empty when not predicted worthwhile).
export function predict(screenRows, table, { rules, openCounts = {}, minOpen = 1, maxShare = 0.05 }) {
    const entered = new Uint32Array(table.length);
    for (const r of screenRows) for (const f of r.fns) entered[f]++;
    const limit = maxShare * screenRows.length;
    const marked = new Uint8Array(table.length);
    table.forEach((name, i) => {
        const fn = name.slice(name.lastIndexOf(':') + 1);
        if ((openCounts[fn] ?? 0) >= minOpen && entered[i] <= limit) marked[i] = 1;
    });
    const out = new Map();
    for (const r of screenRows) {
        const reasons = [];
        if (rules.includes('error') && (r.error || r.boundary || r.unported.length)) reasons.push('error');
        if (rules.includes('open-fn')) {
            const hit = r.fns.filter((f) => marked[f]).map((f) => table[f]);
            if (hit.length) reasons.push(`open-fn:${hit.slice(0, 3).join(',')}`);
        }
        out.set(r.id, reasons);
    }
    return out;
}

// A uniform draw in [0, 1) from the seed and the game id.
export function drawFor(seed, id) {
    const h = crypto.createHash('sha256').update(`${seed}:${id}`).digest();
    return h.readUInt32BE(0) / 4294967296;
}

export function sample(games, reasons, screenRows, { seed, epsilon = 0.05, accept = 1 }) {
    if (!(epsilon > 0 && epsilon <= 1) || !(accept > 0 && accept <= 1)) throw new Error('--epsilon and --accept must be in (0, 1]');
    const ms = new Map(screenRows.map((r) => [r.id, r.ms]));
    return games.map((g) => {
        if (!reasons.has(g.id)) throw new Error(`${g.id} has no screen row; run port-screen.mjs on the games file first`);
        const why = reasons.get(g.id);
        const pi = why.length ? accept : epsilon;
        const u = drawFor(seed, g.id);
        return { id: g.id, family: g.family ?? null, predicted: why.length > 0, reasons: why, pi, u, selected: u < pi, screenMs: ms.get(g.id) ?? null };
    });
}

// ---------------------------------------------------------------- command line
function multi(args, flag) { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === flag) out.push(args[i + 1]); return out; }
function one(args, flag, d) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : d; }

function openFunctionsCommand(args) {
    const targets = JSON.parse(fs.readFileSync(one(args, '--targets'), 'utf8')).lines;
    const open = new Uint8Array(targets.length).fill(1);
    for (const f of multi(args, '--reference-gains')) for (const r of readJsonl(f)) for (const t of r.gains ?? []) {
        if (t >= targets.length) throw new Error(`${r.id}: gain index ${t} is past the ${targets.length} target lines; pass the targets.json the gains were measured against`);
        open[t] = 0;
    }
    const { counts, unmapped } = openFunctions(targets, open, one(args, '--source'));
    const openLines = open.reduce((s, x) => s + x, 0);
    fs.writeFileSync(one(args, '--out'), `${JSON.stringify({ targets: targets.length, openLines, unmapped, counts }, null, 1)}\n`);
    console.log(`${openLines} of ${targets.length} target lines open, in ${Object.keys(counts).length} C functions; ${unmapped} in no function`);
}

function sampleCommand(args) {
    const games = readJsonl(one(args, '--games'));
    const screenPath = one(args, '--screen');
    const screenRows = readJsonl(screenPath);
    const table = JSON.parse(fs.readFileSync(`${screenPath}.fns.json`, 'utf8'));
    const ids = new Set(games.map((g) => g.id));
    const rows = screenRows.filter((r) => ids.has(r.id));
    const open = one(args, '--open-functions', null);
    const rules = one(args, '--rules', 'error,open-fn').split(',');
    if (rules.includes('open-fn') && !open) throw new Error('the open-fn rule needs --open-functions');
    const seed = one(args, '--seed', null);
    if (seed == null) throw new Error('--seed is required');
    const reasons = predict(rows, table, {
        rules, openCounts: open ? JSON.parse(fs.readFileSync(open, 'utf8')).counts : {},
        minOpen: Number(one(args, '--min-open', '1')), maxShare: Number(one(args, '--max-share', '0.05')),
    });
    const log = sample(games, reasons, rows, { seed, epsilon: Number(one(args, '--epsilon', '0.05')), accept: Number(one(args, '--accept', '1')) });
    fs.writeFileSync(one(args, '--log'), log.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const chosen = new Set(log.filter((r) => r.selected).map((r) => r.id));
    fs.writeFileSync(one(args, '--out'), games.filter((g) => chosen.has(g.id)).map((g) => JSON.stringify(g)).join('\n') + '\n');
    const byFamily = {};
    for (const r of log) {
        const f = (byFamily[r.family] ??= { candidates: 0, predicted: 0, selected: 0 });
        f.candidates++; if (r.predicted) f.predicted++; if (r.selected) f.selected++;
    }
    for (const [f, c] of Object.entries(byFamily)) console.log(`${f}: ${c.candidates} candidates, ${c.predicted} predicted worthwhile, ${c.selected} selected`);
    console.log(`${chosen.size} of ${games.length} games selected`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const [cmd, ...args] = process.argv.slice(2);
    if (cmd === 'open-functions') openFunctionsCommand(args);
    else if (cmd === 'sample') sampleCommand(args);
    else { console.error('usage: node audit-sample.mjs open-functions|sample ... (see the header)'); process.exit(2); }
}
