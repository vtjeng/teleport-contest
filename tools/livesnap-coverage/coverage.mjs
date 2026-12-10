#!/usr/bin/env node
// coverage.mjs -- which Livesnap fields the corpus ever gives a value other
// than its schema default.
//
//   node tools/livesnap-coverage/coverage.mjs play <out.ndjson> [--every=K] INPUT...
//   node tools/livesnap-coverage/coverage.mjs run <out-dir> <jobs> [--every=K] <list-file>
//   node tools/livesnap-coverage/coverage.mjs merge <out.tsv> <ndjson>...
//
// An INPUT is a .session.json file or `jsonl:<file>` (one game per line,
// {name, config, keys}, as .cache/lead/oracle/p2x/inputs writes them, or
// `jsonl:<file>#<n>` for its n-th game counting from 0; a
// module without `files` is the kit's Quendor module). `play` replays each
// input through phase2-adapter.mjs, exports a record at every K-th command
// boundary (default 25), at the first boundary on each new level and at the
// last one, and walks each record against phase2/state/livesnap.schema.json.
// Every property is keyed by the schema definition that holds it
// (`object.greased`, `hero.properties{}`, `timer<kind=...>.arg`). For each
// key it counts the records where the key is present and where it differs
// from its schema default (`default`, or a map column's
// x-livesnap-columnDefault), and keeps up to 40 distinct values; for each
// enum_* definition it keeps the values seen. One NDJSON line per input.
// `run` splits a list file over <jobs> `play` workers. `merge` sums the
// lines and writes one TSV row per schema key, never-seen keys included.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(REPO, 'phase2/state/livesnap.schema.json'), 'utf8'));
const DEFS = SCHEMA.$defs;
const SAMPLE_CAP = 40;

const refName = (s) => s.$ref.replace(/^#\/\$defs\//, '');
function resolve(s) {
    let name = null;
    while (s && s.$ref) { name = refName(s); s = DEFS[name]; }
    return { schema: s, name };
}
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array'
    : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v);

// Could `value` be an instance of branch `s`? Type, const, enum, required
// members and constant members decide; enough for the schema's unions.
function fits(value, s) {
    s = resolve(s).schema;
    if (!s || s === true) return true;
    if (s.type !== undefined) {
        const types = Array.isArray(s.type) ? s.type : [s.type];
        const t = typeOf(value);
        if (!types.some((x) => x === t || (x === 'number' && t === 'integer'))) return false;
    }
    if ('const' in s && !isDeepStrictEqual(s.const, value)) return false;
    if (s.enum && !s.enum.some((e) => isDeepStrictEqual(e, value))) return false;
    if (typeOf(value) === 'object') {
        for (const r of s.required ?? []) if (!(r in value)) return false;
        for (const [k, p] of Object.entries(s.properties ?? {})) {
            const rp = resolve(p).schema;
            if (rp && 'const' in rp && k in value && !isDeepStrictEqual(rp.const, value[k])) return false;
        }
        if (s.additionalProperties === false && s.properties)
            for (const k of Object.keys(value)) if (!(k in s.properties)) return false;
    }
    for (const key of ['anyOf', 'oneOf']) if (s[key] && !s[key].some((b) => fits(value, b))) return false;
    return true;
}

// A union branch's label: its $ref name, or its constant member.
function branchLabel(b, i) {
    if (b.$ref) return null;
    const props = Object.entries(b.properties ?? {});
    // The discriminating member: `type` or `kind` when the branch has one.
    props.sort(([a], [c]) => Number(!['type', 'kind'].includes(a)) - Number(!['type', 'kind'].includes(c)));
    for (const [k, p] of props) {
        const r = resolve(p).schema ?? {};
        if ('const' in p) return `<${k}=${p.const}>`;
        if (p.enum || r.enum) {
            const vals = p.enum ?? r.enum;
            const text = vals.slice(0, 3).join('|');
            return `<${k}=${text}${vals.length > 3 ? `|+${vals.length - 3}` : ''}>`;
        }
    }
    return `<#${i}>`;
}

// The key a map member gets: one per member name when the names are an
// enum (hero.properties{fast}), one for all members otherwise.
// hero.properties is keyed by property name without saying so in the schema.
const MAP_NAMES = { 'hero.properties': 'enum_property' };
const mapNames = (schema, ctx) => MAP_NAMES[ctx] ?? (schema.propertyNames && resolve(schema.propertyNames).name);
const mapKey = (schema, ctx, name) => {
    const names = mapNames(schema, ctx);
    return names?.startsWith('enum_') ? `${ctx}{${name}}` : `${ctx}{}`;
};

function defaultOf(propSchema) {
    if (propSchema && 'default' in propSchema) return { has: true, value: propSchema.default };
    if (propSchema && 'x-livesnap-columnDefault' in propSchema)
        return { has: true, value: propSchema['x-livesnap-columnDefault'], column: true };
    const r = resolve(propSchema).schema;
    if (r && 'default' in r) return { has: true, value: r.default };
    return { has: false };
}

// Does `value` differ from default `d`? An object compares member by member,
// so a writer's elided defaults inside it do not count.
function differs(value, d) {
    if (d.column) return Array.isArray(value) && value.some((c) => !isDeepStrictEqual(c, d.value));
    if (!d.has) return value !== undefined;
    if (typeOf(value) === 'object' && typeOf(d.value) === 'object')
        return Object.entries(value).some(([k, v]) => !(k in d.value) || !isDeepStrictEqual(v, d.value[k]));
    return !isDeepStrictEqual(value, d.value);
}

const sampleText = (v) => { const t = JSON.stringify(v); return t.length > 80 ? `${t.slice(0, 77)}...` : t; };

// ── Walking one record ──

// hits: key -> { present, set, samples:Set }, for one record.
function note(hits, key, value, d) {
    let h = hits.get(key);
    if (!h) hits.set(key, h = { present: false, set: false, samples: new Set() });
    h.present = true;
    if (differs(value, d)) h.set = true;
    if (h.samples.size < SAMPLE_CAP) {
        if (d.column) for (const c of value) { if (h.samples.size < SAMPLE_CAP) h.samples.add(sampleText(c)); }
        else h.samples.add(sampleText(value));
    }
}

function walk(value, schema, ctx, hits, enums) {
    if (value === undefined) return;
    if (schema && schema.$ref) {
        const { schema: s, name } = resolve(schema);
        if (name.startsWith('enum_')) {
            if (typeof value === 'string') {
                let e = enums.get(name);
                if (!e) enums.set(name, e = new Set());
                e.add(value);
            }
            return;
        }
        return walk(value, s, name, hits, enums);
    }
    if (!schema || typeof schema !== 'object') return;
    for (const key of ['anyOf', 'oneOf']) {
        if (!schema[key]) continue;
        // Branches repeat their shared members, so members are keyed under
        // the union itself; `ctx<label>` counts the branch taken.
        schema[key].forEach((b, i) => {
            if (!fits(value, b)) return;
            const label = branchLabel(b, i);
            if (label) note(hits, `${ctx}${label}`, true, { has: false });
            walk(value, b, ctx, hits, enums);
        });
    }
    if (schema.allOf) for (const b of schema.allOf) walk(value, b, ctx, hits, enums);
    if (Array.isArray(value) && schema.items) {
        for (const item of value) walk(item, schema.items, `${ctx}[]`, hits, enums);
        return;
    }
    if (typeOf(value) !== 'object') return;
    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(value)) {
        if (k in props) {
            const p = props[k];
            const key = `${ctx}.${k}`;
            note(hits, key, v, defaultOf(p));
            if (!('x-livesnap-columnDefault' in p)) walk(v, p, key, hits, enums);
            else if (p.items) for (const c of v ?? []) walk(c, p.items, `${key}[]`, hits, enums);
        } else if (typeof schema.additionalProperties === 'object') {
            const mk = mapKey(schema, ctx, k);
            note(hits, mk, k, { has: false });
            // A per-name member keeps its name in the keys below it.
            walk(v, mk.endsWith('{}') ? schema.additionalProperties : resolve(schema.additionalProperties).schema,
                mk, hits, enums);
        }
    }
}

const PART_DEF = { 'nethack-livesnap-global-1': 'globalDocument', 'nethack-livesnap-level-1': 'levelDocument',
    'nethack-livesnap-presentation-1': 'presentationDocument' };

// Exported for tools/synthetic/state-archive/, which keys its cells on the
// fields a record sets.
export function recordHits(record) {
    const hits = new Map();
    const enums = new Map();
    walk(record.game.manifest, { $ref: '#/$defs/manifest' }, 'manifest', hits, enums);
    for (const part of Object.values(record.game.parts))
        walk(part, { $ref: `#/$defs/${PART_DEF[part.format]}` }, PART_DEF[part.format], hits, enums);
    return { hits, enums };
}

// ── play ──

async function loadInputs(args) {
    const { launchConfig, kitModule } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
    const { recordedInputCodes } = await import(path.join(REPO, 'js/jsmain.js'));
    const quendor = () => kitModule({ id: 'quendor', entry: 'index.mjs', source: 'extensions/quendor/' });
    const out = [];
    for (const arg of args) {
        if (arg.startsWith('jsonl:')) {
            const [file, only] = arg.slice(6).split('#');
            const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
            for (const line of only === undefined ? lines : [lines[Number(only)]]) {
                const g = JSON.parse(line);
                const config = { ...g.config };
                if (config.jsModules) config.jsModules = config.jsModules.map((m) => (m.files ? m : quendor()));
                out.push({ name: `${path.basename(file)}:${g.name}`, segments: [{ config, keys: g.keys }] });
            }
        } else {
            const session = JSON.parse(fs.readFileSync(arg, 'utf8'));
            out.push({ name: path.relative(REPO, path.resolve(arg)), segments: session.segments.map((s) => ({
                config: launchConfig(s), keys: recordedInputCodes(s.moves ?? '') })) });
        }
    }
    return out;
}

async function play(outFile, every, args) {
    const { createSession } = await import(path.join(REPO, 'phase2-adapter.mjs'));
    const { memoryStorage } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
    const { game } = await import(path.join(REPO, 'js/gstate.js'));
    for (const input of await loadInputs(args)) {
        const agg = new Map();
        const enums = new Map();
        let records = 0;
        let failures = 0;
        const add = (record) => {
            records++;
            const r = recordHits(record);
            for (const [k, h] of r.hits) {
                let a = agg.get(k);
                if (!a) agg.set(k, a = { present: 0, set: 0, samples: new Set() });
                a.present++;
                if (h.set) a.set++;
                for (const s of h.samples) if (a.samples.size < SAMPLE_CAP) a.samples.add(s);
            }
            for (const [n, vals] of r.enums) {
                let e = enums.get(n);
                if (!e) enums.set(n, e = new Set());
                for (const v of vals) e.add(v);
            }
        };
        const started = Date.now();
        try {
            const storage = memoryStorage();
            for (const segment of input.segments) {
                const { session, observation } = await createSession(segment.config, { storage });
                let commands = 0;
                let level = null;
                let pending = false;
                const consider = async (o, last) => {
                    const here = `${game.u?.uz?.dnum}:${game.u?.uz?.dlevel}`;
                    if (level !== null && here !== level) pending = true;
                    level = here;
                    if (o.phase !== 'command') return false;
                    const want = pending || commands % every === 0 || last;
                    commands++;
                    if (!want) return false;
                    pending = false;
                    try { add(await session.exportLivesnap()); } catch { failures++; }
                    return true;
                };
                let o = observation;
                await consider(o, false);
                let exportedLast = false;
                for (const key of segment.keys) {
                    if (o.phase === 'terminal') break;
                    o = await session.step(key);
                    exportedLast = await consider(o, false);
                }
                if (!exportedLast && o.phase === 'command') { commands = 1; await consider(o, true); }
                await session.close();
            }
        } catch (error) {
            failures++;
            console.error(`${input.name}: ${error.message}`);
        }
        fs.appendFileSync(outFile, `${JSON.stringify({ name: input.name, records, failures, ms: Date.now() - started,
            keys: Object.fromEntries([...agg].map(([k, a]) => [k, [a.present, a.set, [...a.samples]]])),
            enums: Object.fromEntries([...enums].map(([n, s]) => [n, [...s]])) })}\n`);
    }
}

// ── run: parallel play over a list file ──

async function run(outDir, jobs, every, listFile) {
    const items = fs.readFileSync(listFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
    fs.mkdirSync(outDir, { recursive: true });
    const CHUNK = 6;
    const chunks = [];
    for (let i = 0; i < items.length; i += CHUNK) chunks.push(items.slice(i, i + CHUNK));
    let next = 0;
    const worker = async () => {
        while (next < chunks.length) {
            const n = next++;
            const out = path.join(outDir, `${n}.ndjson`);
            if (fs.existsSync(`${out}.done`)) continue;
            fs.rmSync(out, { force: true });
            const log = fs.openSync(path.join(outDir, `${n}.log`), 'w');
            const code = await new Promise((res) => spawn(process.execPath,
                ['--max-old-space-size=3072', fileURLToPath(import.meta.url), 'play', out, `--every=${every}`, ...chunks[n]],
                { stdio: ['ignore', log, log] }).on('close', res));
            fs.closeSync(log);
            if (code === 0) fs.writeFileSync(`${out}.done`, '');
            else console.error(`chunk ${n} exited ${code}`);
        }
    };
    await Promise.all(Array.from({ length: jobs }, worker));
}

// ── merge ──

// Every property key the schema defines, with the same naming as walk().
function schemaKeys() {
    const keys = new Map();
    const seen = new Map();
    const visit = (s, ctx) => {
        if (!s || typeof s !== 'object' || s.$ref) return;
        if (!seen.has(ctx)) seen.set(ctx, new Set());
        if (seen.get(ctx).has(s)) return;
        seen.get(ctx).add(s);
        for (const key of ['anyOf', 'oneOf']) {
            (s[key] ?? []).forEach((b, i) => {
                const label = branchLabel(b, i);
                if (label) { keys.set(`${ctx}${label}`, ''); visitMembers(b, ctx); }
            });
        }
        for (const b of s.allOf ?? []) visit(b, ctx);
        if (s.items && !s.items.$ref) visit(s.items, `${ctx}[]`);
        for (const [k, p] of Object.entries(s.properties ?? {})) {
            const key = `${ctx}.${k}`;
            const d = defaultOf(p);
            keys.set(key, d.has ? sampleText(d.value) : '');
            if ('x-livesnap-columnDefault' in p) continue;
            visit(p, key);
        }
        if (typeof s.additionalProperties === 'object') {
            const names = mapNames(s, ctx);
            const members = names?.startsWith('enum_') ? DEFS[names].enum.map((n) => `${ctx}{${n}}`) : [`${ctx}{}`];
            for (const m of members) {
                keys.set(m, '');
                visit(m.endsWith('{}') ? s.additionalProperties : resolve(s.additionalProperties).schema, m);
            }
        }
    };
    // A union branch's members, keyed under the union (walk() does the same).
    const visitMembers = (b, ctx) => {
        for (const [k, p] of Object.entries(b.properties ?? {})) {
            const key = `${ctx}.${k}`;
            if (!keys.has(key)) { const d = defaultOf(p); keys.set(key, d.has ? sampleText(d.value) : ''); }
            if (!('x-livesnap-columnDefault' in p)) visit(p, key);
        }
    };
    for (const [name, def] of Object.entries(DEFS)) if (!name.startsWith('enum_')) visit(def, name);
    return keys;
}

function merge(outFile, files) {
    const total = new Map();
    const enums = new Map();
    let records = 0;
    let inputs = 0;
    let failures = 0;
    for (const f of files) {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
            if (!line.trim()) continue;
            const r = JSON.parse(line);
            inputs++;
            records += r.records;
            failures += r.failures;
            for (const [k, [present, set, samples]] of Object.entries(r.keys)) {
                let a = total.get(k);
                if (!a) total.set(k, a = { present: 0, set: 0, inputs: 0, samples: new Set() });
                a.present += present;
                a.set += set;
                if (set) a.inputs++;
                for (const s of samples) if (a.samples.size < SAMPLE_CAP) a.samples.add(s);
            }
            for (const [n, vals] of Object.entries(r.enums)) {
                let e = enums.get(n);
                if (!e) enums.set(n, e = new Set());
                for (const v of vals) e.add(v);
            }
        }
    }
    const keys = schemaKeys();
    for (const k of total.keys()) if (!keys.has(k)) keys.set(k, '?');
    const rows = [['key', 'default', 'recordsPresent', 'recordsNonDefault', 'inputsNonDefault', 'distinct', 'samples']];
    for (const [k, d] of [...keys].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        const a = total.get(k) ?? { present: 0, set: 0, inputs: 0, samples: new Set() };
        rows.push([k, d, a.present, a.set, a.inputs, a.samples.size >= SAMPLE_CAP ? `${SAMPLE_CAP}+` : a.samples.size,
            [...a.samples].slice(0, 12).join(' | ')]);
    }
    fs.writeFileSync(outFile, `${rows.map((r) => r.join('\t').replaceAll('\n', ' ')).join('\n')}\n`);
    const enumRows = [['enum', 'seen', 'size', 'never seen']];
    for (const [n, def] of Object.entries(DEFS)) {
        if (!n.startsWith('enum_') || !def.enum) continue;
        const seen = enums.get(n) ?? new Set();
        enumRows.push([n, seen.size, def.enum.length, def.enum.filter((v) => !seen.has(v)).join(' ')]);
    }
    fs.writeFileSync(outFile.replace(/\.tsv$/, '-enums.tsv'), `${enumRows.map((r) => r.join('\t')).join('\n')}\n`);
    // The summary lists: defaulted keys never or rarely set, keys never
    // present at all, and keys without a default that held one value.
    const lines = [];
    const list = (title, rows) => { lines.push(`## ${title} (${rows.length})`, ...rows, ''); };
    const all = [...keys].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    list('defaulted keys never set', all.filter(([k, d]) => d !== '' && d !== '?' && !(total.get(k)?.set)).map(([k, d]) => `${k}\t${d}`));
    list('defaulted keys set in 1-4 records', all.filter(([k, d]) => d !== '' && d !== '?' && total.get(k)?.set > 0 && total.get(k).set < 5)
        .map(([k]) => `${k}\t${total.get(k).set}\t${[...total.get(k).samples].slice(0, 6).join(' | ')}`));
    list('keys never present', all.filter(([k]) => !total.get(k)?.present).map(([k]) => k));
    list('keys without a default holding one value', all.filter(([k, d]) => d === '' && total.get(k)?.present && total.get(k).samples.size <= 1)
        .map(([k]) => `${k}\t${[...total.get(k).samples].join(' | ')}`));
    fs.writeFileSync(outFile.replace(/\.tsv$/, '-summary.txt'), lines.join('\n'));
    const withDefault = [...keys].filter(([k, d]) => d !== '' && d !== '?');
    const count = (pred) => withDefault.filter(([k]) => pred(total.get(k)?.set ?? 0)).length;
    console.log(`${inputs} inputs, ${records} records, ${failures} failures; ${keys.size} keys, `
        + `${withDefault.length} with a default: ${count((n) => n >= 5)} set in >= 5 records, `
        + `${count((n) => n > 0 && n < 5)} in 1-4, ${count((n) => n === 0)} never`);
}

// The command line runs only when this file is the program, not when
// another tool imports recordHits().
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
    const [mode, ...rest] = process.argv.slice(2);
    const everyArg = rest.find((a) => a.startsWith('--every='));
    const every = everyArg ? Number(everyArg.slice(8)) : 25;
    const args = rest.filter((a) => !a.startsWith('--every='));
    if (mode === 'play') await play(args[0], every, args.slice(1));
    else if (mode === 'run') await run(args[0], Number(args[1]), every, args[2]);
    else if (mode === 'merge') merge(args[0], args.slice(1));
    else {
        console.error('usage: coverage.mjs play|run|merge ...');
        process.exit(2);
    }
}
