// Base black-box comparison: ours (O) and reference engines (J, S, T, ...)
// play the same keys in lockstep behind the kit contract (p2x/worker.mjs,
// Node --permission sandbox). Their source is never read; a disagreement
// only names a behaviour, which the C recorder then settles.
//
// gen <batch> <firstSeed> <count> [--par P] [--keys N]: generate base games
//   driven by O's screen (policy.mjs) and compare as they play.
// replay <inputs.jsonl> <batch> [--par P]: replay fixed games.
// Writes inputs/<batch>.jsonl ({name, config, keys}) and
// results/<batch>.jsonl (per game: first screen divergence per pair,
// first PRNG divergence per pair, rows at O's first divergence).
// REFS env: comma list of name=dir (default J,S,T below). OURS: our tree.
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, obsDiff, rowsText } from '../oracle/p2x/lib.mjs';
const { genConfig, playGame } = await import(process.env.POLICY ?? './policy.mjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const ORACLE = join(HERE, '..', 'oracle');
const OURS = process.env.OURS ?? '/home/vtjeng/development/vtjeng/tp2-base';
const REFS = (process.env.REFS ?? `J=${ORACLE}/jon-bell-p2-63b0d304,S=${ORACLE}/serteal-p2-be63963d,T=${ORACLE}/Teoman21-p2-8bdcd804`)
    .split(',').map((s) => s.split('='));
const NAMES = ['O', ...REFS.map(([n]) => n)];
const DIRS = { O: OURS, ...Object.fromEntries(REFS) };
const PAIRS = [];
for (let i = 0; i < NAMES.length; i++) for (let j = i + 1; j < NAMES.length; j++) PAIRS.push(NAMES[i] + NAMES[j]);

const [mode, ...rest] = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i]; else pos.push(rest[i]); }
const par = Number(flags.par ?? 2);

// Screens only (frames and settled screen, positionally): turn and phase
// are not scored for Base; PRNG is tracked apart.
function screenDiff(a, b) {
    // phase is the adapter's own report, not scored for Base.
    const d = obsDiff({ ...a, rng: [], turn: 0, phase: 0 }, { ...b, rng: [], turn: 0, phase: 0 });
    return d;
}

class Lock {
    constructor(E) { this.E = E; this.keys = []; this.obs = {}; this.rng = {}; this.alive = {}; this.since = {}; this.sinceRng = {}; this.at = {}; this.err = {}; this.segs = []; }
    get o() { return this.obs.O; }
    get s() { return this.o.screens.at(-1); }
    get top() { return this.s.t[0].trimEnd(); }
    get text() { return this.s.t.join('\n'); }
    get phase() { return this.o.phase; }
    get ended() { return this.o.phase === 'terminal' || !this.alive.O; }
    get cursor() { return { row: this.s.cur[0], col: this.s.cur[1] }; }
    #compare() {
        for (const p of PAIRS) {
            const [a, b] = p;
            if (this.since[p] === undefined) {
                if (!this.alive[a] || !this.alive[b]) { this.since[p] = this.keys.length; continue; }
                const d = screenDiff(this.obs[a], this.obs[b]);
                if (d) {
                    this.since[p] = this.keys.length;
                    if (a === 'O') {
                        const rows = d.screens?.at(-1)?.rows ?? [];
                        this.at[p] = { key: this.keys.at(-1) ?? null, kinds: Object.keys(d), recent: this.keys.slice(-25).join(''),
                            o: rowsText(this.obs.O.screens.at(-1), rows.slice(0, 4)), r: rowsText(this.obs[b].screens.at(-1), rows.slice(0, 4)) };
                    }
                }
            }
            if (this.sinceRng[p] === undefined && this.alive[a] && this.alive[b]) {
                const x = this.rng[a], y = this.rng[b], n = Math.min(x.length, y.length);
                for (let i = 0; i < n; i++) if (x[i] !== y[i]) { this.sinceRng[p] = this.keys.length; break; }
            }
        }
    }
    async #all(op, payload, ms) {
        const live = NAMES.filter((n) => this.alive[n] !== false);
        const rs = await Promise.all(live.map((n) => this.E[n].rpc(op, payload, ms).catch((e) => ({ ok: false, error: e.message }))));
        live.forEach((n, i) => {
            if (!rs[i].ok) { this.alive[n] = false; this.err[n] = `${this.keys.length}: ${String(rs[i].error).slice(0, 200)}`; return; }
            this.alive[n] = true; this.obs[n] = rs[i].obs; (this.rng[n] ??= []).push(...(rs[i].obs.rng ?? []));
        });
        this.#compare();
    }
    async create(config) { this.segs.push({ config, keys: [] }); await this.#all('create', { config }, 60000); }
    // The next segment of a multi-segment session, on the same storage.
    async segment(config) { this.segs.push({ config, keys: [] }); await this.#all('create', { config, keepStorage: true }, 60000); }
    // Stop once O differs from every reference (nothing more to learn) or the key cap.
    done() { return NAMES.slice(1).every((n) => this.since[`O${n}`] !== undefined); }
    async key(k) {
        if (this.ended) throw new Stop('ended');
        if (this.done()) throw new Stop('diverged');
        if (this.keys.length >= this.maxKeys) throw new Stop('maxKeys');
        this.keys.push(k); this.segs.at(-1).keys.push(k);
        await this.#all('step', { key: k }, 30000);
    }
    async keysOf(str) { for (const k of str) await this.key(k); }
}
export class Stop extends Error {}

function makeEngines() { return Object.fromEntries(NAMES.map((n) => [n, new Engine(n, DIRS[n]).start()])); }

async function runJob(E, job) {
    const L = new Lock(E);
    L.maxKeys = job.maxKeys ?? Number(flags.keys ?? 1500);
    let stop = 'done';
    const t0 = Date.now();
    try {
        await L.create(job.config);
        if (job.segments) { for (const [i, sg] of job.segments.entries()) { if (i) await L.segment(sg.config); for (const k of sg.keys) await L.key(k); } }
        else if (job.keys) { for (const k of job.keys) await L.key(k); }
        else await playGame(L, job);
    } catch (e) { stop = e instanceof Stop ? e.message : `harness: ${e.message}`; }
    const input = L.segs.length > 1 ? { name: job.name, segments: L.segs } : { name: job.name, config: job.config, keys: L.keys };
    const result = { name: job.name, keys: L.keys.length, stop, ms: Date.now() - t0, since: L.since, sinceRng: L.sinceRng, at: L.at, err: Object.keys(L.err).length ? L.err : undefined, oPhase: L.o?.phase };
    return { input, result };
}

let jobs, batch;
if (mode === 'gen') {
    [batch] = pos;
    const first = Number(pos[1] ?? 1), count = Number(pos[2] ?? 10);
    jobs = Array.from({ length: count }, (_, i) => { const seed = first + i; const name = `${batch}-${seed}`; return { name, seed, config: { ...genConfig(seed), configfile_path: `/tmp/nhrc/bb/${name}/.nethackrc` }, maxKeys: Number(flags.keys ?? 1500) }; });
} else if (mode === 'replay') {
    const [file] = pos; batch = pos[1];
    jobs = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((g) => ({ name: g.name, config: g.config ?? g.segments[0].config, keys: g.keys, segments: g.segments, maxKeys: 1e9 }));
    if (flags.names) { const s = new Set(flags.names.split(',')); jobs = jobs.filter((j) => s.has(j.name)); }
} else { console.error('usage: bb.mjs gen|replay ...'); process.exit(2); }

mkdirSync(join(HERE, 'inputs'), { recursive: true }); mkdirSync(join(HERE, 'results'), { recursive: true });
const inFile = join(HERE, 'inputs', `${batch}.jsonl`), outFile = join(HERE, 'results', `${batch}.jsonl`);
if (mode === 'gen') writeFileSync(inFile, '');
writeFileSync(outFile, '');
console.log(`engines: ${NAMES.map((n) => `${n}=${DIRS[n]}`).join(' ')}`);
let next = 0;
async function worker() {
    let E = makeEngines();
    while (next < jobs.length) {
        const job = jobs[next++];
        if (Object.values(E).some((e) => e.dead)) { Object.values(E).forEach((e) => e.kill()); E = makeEngines(); }
        const { input, result } = await runJob(E, job);
        if (mode === 'gen') appendFileSync(inFile, `${JSON.stringify(input)}\n`);
        appendFileSync(outFile, `${JSON.stringify(result)}\n`);
        const s = result.since;
        console.log(`${result.name} keys=${result.keys} ${result.stop} ${PAIRS.map((p) => `${p}:${s[p] ?? '-'}`).join(' ')}${result.err ? ` ERR ${JSON.stringify(result.err)}` : ''} [${result.ms} ms]`);
    }
    Object.values(E).forEach((e) => e.kill());
}
await Promise.all(Array.from({ length: Math.min(par, jobs.length) }, worker));
console.log(`done ${jobs.length} -> ${outFile}`);
