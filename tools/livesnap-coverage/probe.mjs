#!/usr/bin/env node
// probe.mjs -- does a Livesnap import keep a field the corpus never sets?
//
//   node tools/livesnap-coverage/probe.mjs <summary.txt> <session.json>:<boundary>...
//
// Plays each <session.json> to its <boundary>-th command boundary (counted
// from 0 across the session's observations, as
// scripts/livesnap-roundtrip.mjs numbers them; -1 for its last one) and
// exports a record. Then,
// for each key listed under "defaulted keys never set" in a coverage.mjs
// summary, it takes the first record holding an instance of that key, sets
// the first instance to a valid non-default value (a
// boolean flipped, an integer or counter raised, another enum member),
// imports the copy, exports again and reports whether the value survived.
// A lost value is a lead, not a defect: the import may rebuild a derived
// field or refuse a combination no game can hold. Keys whose value cannot
// be made up this simply are listed as skipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(REPO, 'phase2/state/livesnap.schema.json'), 'utf8'));
const DEFS = SCHEMA.$defs;
const { createSession, importLivesnap } = await import(path.join(REPO, 'phase2-adapter.mjs'));
const { launchConfig, memoryStorage } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
const { recordedInputCodes } = await import(path.join(REPO, 'js/jsmain.js'));
const { validateRecord } = await import(path.join(REPO, 'scripts/livesnap-schema.mjs'));

const [summaryFile, ...targets] = process.argv.slice(2);
const wanted = new Set();
let inList = false;
for (const line of fs.readFileSync(summaryFile, 'utf8').split('\n')) {
    if (line.startsWith('## ')) inList = line.startsWith('## defaulted keys never set');
    else if (inList && line.trim()) wanted.add(line.split('\t')[0]);
}

const resolve = (s) => { let name = null; while (s && s.$ref) { name = s.$ref.replace(/^#\/\$defs\//, ''); s = DEFS[name]; } return { schema: s, name }; };
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array'
    : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v);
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

// Every slot (holder object, member name, member schema) of the record,
// under coverage.mjs's key names (union members keyed under the union).
function slots(value, schema, ctx, out, where) {
    if (value === undefined || !schema) return;
    if (schema.$ref) {
        const { schema: s, name } = resolve(schema);
        if (name.startsWith('enum_')) return;
        return slots(value, s, name, out, where);
    }
    for (const key of ['anyOf', 'oneOf']) {
        for (const b of schema[key] ?? []) if (fits(value, b)) slots(value, b, ctx, out, where);
    }
    if (Array.isArray(value) && schema.items) {
        value.forEach((item, i) => slots(item, schema.items, `${ctx}[]`, out, `${where}[${i}]`));
        return;
    }
    if (typeOf(value) !== 'object') return;
    for (const [k, p] of Object.entries(schema.properties ?? {})) {
        const key = `${ctx}.${k}`;
        if (!out.has(key)) out.set(key, { holder: value, name: k, schema: p, where: `${where}.${k}` });
        if (k in value && !('x-livesnap-columnDefault' in p)) slots(value[k], p, key, out, `${where}.${k}`);
    }
    if (typeof schema.additionalProperties === 'object') {
        for (const [k, v] of Object.entries(value)) slots(v, schema.additionalProperties, `${ctx}{}`, out, `${where}.${k}`);
    }
}

// A valid value other than the default, or undefined.
function madeUp(p) {
    const holder = 'default' in p ? p : resolve(p).schema;
    const d = holder?.default;
    let s = resolve(p).schema;
    const branches = s?.anyOf ?? s?.oneOf;
    if (branches) s = resolve(branches.find((b) => resolve(b).schema?.type !== 'null') ?? {}).schema;
    if (!s) return undefined;
    if (s.enum) return s.enum.find((e) => !isDeepStrictEqual(e, d));
    if ('const' in s) return undefined;
    const type = Array.isArray(s.type) ? s.type.find((t) => t !== 'null') : s.type;
    if (type === 'boolean') return !d;
    if (type === 'integer') {
        const v = (typeof d === 'number' ? d : 0) + 1;
        return s.maximum !== undefined && v > s.maximum ? (s.minimum ?? 0) : v;
    }
    if (type === 'string' && s.pattern && /\\d|\[0-9\]/.test(s.pattern)) return String(Number(d ?? 0) + 7);
    return undefined;
}

async function exportAt(sessionFile, boundary) {
    const session = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    let record = null;
    const storage = memoryStorage();
    let index = 0;
    for (const segment of session.segments) {
        const { session: s, observation } = await createSession(launchConfig(segment), { storage });
        let o = observation;
        if (index === boundary) record = await s.exportLivesnap();
        for (const key of recordedInputCodes(segment.moves ?? '')) {
            if (record || o.phase === 'terminal') break;
            o = await s.step(key);
            index++;
            if (index === boundary) {
                if (o.phase !== 'command') throw new Error(`${sessionFile}: boundary ${boundary} is not a command boundary`);
                record = await s.exportLivesnap();
            }
        }
        // Boundary -1: the last command boundary of the session.
        if (boundary === -1 && o.phase === 'command') record = await s.exportLivesnap();
        await s.close();
        if (record && boundary !== -1) break;
        index++;
    }
    if (!record) throw new Error(`${sessionFile}: boundary ${boundary} not reached`);
    return record;
}
const records = [];
for (const t of targets) {
    const at = t.lastIndexOf(':');
    records.push(await exportAt(t.slice(0, at), Number(t.slice(at + 1))));
}

const PART_DEF = { 'nethack-livesnap-global-1': 'globalDocument', 'nethack-livesnap-level-1': 'levelDocument',
    'nethack-livesnap-presentation-1': 'presentationDocument' };
const results = { kept: [], lost: [], refused: [], invalid: [], skipped: [], absent: [] };
const locate = (rec) => {
    const out = new Map();
    slots(rec.game.manifest, { $ref: '#/$defs/manifest' }, 'manifest', out, 'manifest');
    for (const [id, part] of Object.entries(rec.game.parts))
        slots(part, { $ref: `#/$defs/${PART_DEF[part.format]}` }, PART_DEF[part.format], out, `parts.${id}`);
    return out;
};
const bases = records.map((r) => ({ text: JSON.stringify(r), slots: locate(r) }));
for (const key of [...wanted].sort()) {
    const base = bases.find((b) => b.slots.has(key));
    if (!base) { results.absent.push(key); continue; }
    const value = madeUp(base.slots.get(key).schema);
    if (value === undefined) { results.skipped.push(key); continue; }
    const copy = JSON.parse(base.text);
    const slot = locate(copy).get(key);
    slot.holder[slot.name] = value;
    if (validateRecord(copy).length) { results.invalid.push(`${key} = ${JSON.stringify(value)}`); continue; }
    let again;
    try {
        const { session: s } = await importLivesnap(copy, copy.config, { storage: memoryStorage() });
        again = await s.exportLivesnap();
        await s.close();
    } catch (error) {
        results.refused.push(`${key} = ${JSON.stringify(value)}: ${error.message.split('\n')[0].slice(0, 160)}`);
        continue;
    }
    const after = locate(again).get(key);
    const got = after && after.name in after.holder ? after.holder[after.name] : undefined;
    (isDeepStrictEqual(got, value) ? results.kept : results.lost)
        .push(`${key} = ${JSON.stringify(value)} -> ${JSON.stringify(got)} (${slot.where})`);
}
for (const [k, list] of Object.entries(results)) {
    console.log(`## ${k} (${list.length})`);
    for (const line of list) console.log(line);
}
