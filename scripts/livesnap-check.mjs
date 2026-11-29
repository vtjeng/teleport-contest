#!/usr/bin/env node
// livesnap-check.mjs -- check Livesnap exports from phase2-adapter.mjs.
//
// Usage:
//   node scripts/livesnap-check.mjs --example [--json=PATH]
//       Play the first game of phase2/example/session.json to its save point,
//       export, validate the record (scripts/livesnap-schema.mjs and the
//       consistency checks below) and list every difference from
//       phase2/example/base.livesnap.json after FIELDS.md section 0
//       canonicalization. --json writes the export to PATH.
//   node scripts/livesnap-check.mjs --quendor [--json=PATH]
//       The same for the example's Quendor game (its third segment), with
//       the module files read as phase2/run-example.mjs reads them, against
//       phase2/example/quendor.livesnap.json. The kit's save point follows
//       an undo and a redo, which return the game to its state before the
//       undo key, so the export is taken just before that key.
//
// The consistency checks are a subset of phase2/state/authority.json that a
// schema cannot express: every $ref resolves, each entity occurs once in
// its owner's ordering, inventories and contents agree with placement, and
// the manifest agrees with the parts. checkRecord() also rejects values JSON
// cannot carry (NaN, Infinity, undefined, BigInt) before serialization.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSession } from '../phase2-adapter.mjs';
import { canonicalRecord, diffRecords, validateRecord } from './livesnap-schema.mjs';

export function memoryStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        key: (i) => [...store.keys()][i] ?? null,
        get length() { return store.size; },
    };
}

// Values JSON.stringify would drop or rewrite.
function nonJson(value, path, out) {
    if (typeof value === 'number' && !Number.isFinite(value)) out.push(`${path}: ${value}`);
    else if (value === undefined || typeof value === 'bigint' || typeof value === 'function')
        out.push(`${path}: ${typeof value}`);
    else if (Array.isArray(value)) value.forEach((v, i) => nonJson(v, `${path}[${i}]`, out));
    else if (value && typeof value === 'object')
        for (const [k, v] of Object.entries(value)) nonJson(v, `${path}.${k}`, out);
    return out;
}

function consistency(record) {
    const problems = [];
    const { manifest, parts } = record.game;
    const say = (m) => problems.push(m);
    if (!parts.global) return ['no global part'];
    // Every $ref resolves to an entity of its part.
    const visit = (value, partId, path) => {
        if (Array.isArray(value)) value.forEach((v, i) => visit(v, partId, `${path}[${i}]`));
        else if (value && typeof value === 'object') {
            if (typeof value.$ref === 'string' && Object.keys(value).length === 1) {
                const m = /^(.*)#\/entities\/([^/]+)\/(.+)$/.exec(value.$ref);
                const target = parts[m?.[1] || partId];
                if (!m || !target?.entities?.[m[2]]?.[m[3]]) say(`${path}: unresolved ${value.$ref}`);
                return;
            }
            for (const [k, v] of Object.entries(value)) visit(v, partId, `${path}.${k}`);
        }
    };
    for (const [id, part] of Object.entries(parts)) visit(part, id, id);
    // Ownership indexes agree with placement.
    const once = (ids, label) => {
        const seen = new Set();
        for (const id of ids) {
            if (seen.has(id)) say(`${label}: ${id} twice`);
            seen.add(id);
        }
        return seen;
    };
    const timers = new Map();
    for (const t of Object.values(parts.global.entities.timers ?? {})) {
        const id = t.target?.$ref?.split('/').pop();
        if (id) timers.set(id, (timers.get(id) ?? 0) + 1);
    }
    for (const [partId, part] of Object.entries(parts)) {
        if (!part.entities) continue;
        const objects = part.entities.objects ?? {};
        const floor = part.ordering?.floorObjects ? once(part.ordering.floorObjects, `${partId} floorObjects`) : null;
        const monsters = part.ordering?.monsters ? once(part.ordering.monsters, `${partId} monsters`) : null;
        for (const [id, obj] of Object.entries(objects)) {
            if (obj.id !== id) say(`${partId} object key ${id} != ${obj.id}`);
            if ((obj.timersAttached ?? 0) !== (timers.get(id) ?? 0))
                say(`${id}: timersAttached ${obj.timersAttached} but ${timers.get(id) ?? 0} timers`);
            const p = obj.placement;
            if (p.kind === 'floor' && floor && !floor.has(id)) say(`${id}: floor object not in floorObjects`);
            if (p.kind === 'contained') {
                const holder = objects[p.container.$ref.split('/').pop()];
                if (!holder?.contents?.includes(id)) say(`${id}: not in its container's contents`);
            }
            if (p.kind === 'hero-inventory' && !parts.global.hero.inventory.includes(id))
                say(`${id}: hero-inventory object not in hero.inventory`);
            if (p.kind === 'monster-inventory') {
                const m = /^(.*)#\/entities\/monsters\/(.+)$/.exec(p.monster.$ref);
                const owner = parts[m[1] || partId]?.entities.monsters[m[2]];
                if (!owner?.inventory?.includes(id)) say(`${id}: not in its monster's inventory`);
            }
        }
        for (const [id, mon] of Object.entries(part.entities.monsters ?? {})) {
            if (partId !== 'global' && monsters && !monsters.has(id)) say(`${id}: not in ordering.monsters`);
            for (const inv of mon.inventory ?? [])
                if (objects[inv]?.placement.kind !== 'monster-inventory') say(`${id}: inventory ${inv} misplaced`);
        }
        for (const id of floor ?? []) if (objects[id]?.placement.kind !== 'floor') say(`${partId}: floorObjects ${id} not a floor object`);
    }
    for (const id of parts.global.hero.inventory)
        if (parts.global.entities.objects[id]?.placement.kind !== 'hero-inventory') say(`hero.inventory ${id} misplaced`);
    // The manifest agrees with the parts.
    if (manifest.currentLevel !== parts.global.hero.level) say('manifest.currentLevel != hero.level');
    for (const ref of manifest.levels) {
        const part = parts[ref.levelId];
        if (!part) say(`manifest level ${ref.levelId} has no part`);
        else if (JSON.stringify(part.roomOrder) !== JSON.stringify(ref.roomOrder)) say(`${ref.levelId}: roomOrder differs`);
    }
    const sorted = manifest.levels.map((l) => l.levelId);
    if (JSON.stringify(sorted) !== JSON.stringify([...sorted].sort())) say('manifest.levels not sorted');
    return problems;
}

// Every problem with an export: non-JSON values, schema errors and
// consistency failures, as strings.
export function checkRecord(record) {
    const bad = nonJson(record, '$', []);
    if (bad.length) return bad.map((b) => `non-JSON value ${b}`);
    const errors = validateRecord(record).map((e) => `${e.path}: ${e.message}`);
    return errors.length ? errors : consistency(record);
}

// phase2/run-example.mjs loadModule(): a module's module.json and .mjs
// files under its kit directory, verbatim.
function loadModule({ id, entry, source }) {
    const files = {};
    const walk = (url, prefix) => {
        for (const e of readdirSync(url, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            const rel = `${prefix}${e.name}`;
            if (e.isDirectory()) walk(new URL(`${e.name}/`, url), `${rel}/`);
            else if (e.name.endsWith('.mjs') || rel === 'module.json')
                files[rel] = readFileSync(new URL(e.name, url), 'utf8');
        }
    };
    walk(new URL(`../phase2/${source}`, import.meta.url), '');
    return { id, entry, files };
}

async function example(options) {
    const kit = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const game = kit.segments[options.quendor ? 2 : 0];
    const config = { ...game.config };
    if (config.jsModules) config.jsModules = config.jsModules.map(loadModule);
    const { session } = await createSession(config, { storage: memoryStorage() });
    // The kit saves the Quendor game after an undo and a redo, which come
    // back to the state before the undo key (^Z), so export there.
    const keys = options.quendor ? game.keys.slice(0, game.keys.indexOf('\x1a')) : game.keys;
    for (const key of keys) await session.step(key);
    const started = performance.now();
    const record = await session.exportLivesnap();
    const ms = performance.now() - started;
    await session.close();
    const text = JSON.stringify(record);
    if (options.json) writeFileSync(options.json, JSON.stringify(record, null, 1));
    console.log(`export: ${ms.toFixed(0)} ms, ${text.length} bytes`);
    const problems = checkRecord(record);
    console.log(`validation: ${problems.length ? problems.length + ' problems' : 'valid'}`);
    for (const p of problems.slice(0, 40)) console.log(`  ${p}`);
    const name = options.quendor ? 'quendor.livesnap.json' : 'base.livesnap.json';
    const reference = JSON.parse(readFileSync(new URL(`../phase2/example/${name}`, import.meta.url), 'utf8'));
    const diffs = diffRecords(canonicalRecord(record), canonicalRecord(reference));
    console.log(`differences from ${name}: ${diffs.length}`);
    const show = (v) => { const t = JSON.stringify(v); return t === undefined ? 'absent' : t.length > 120 ? t.slice(0, 117) + '...' : t; };
    for (const d of diffs) console.log(`  ${d.path}: ours ${show(d.a)} | reference ${show(d.b)}`);
}

const args = process.argv.slice(2);
const isMain = process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1]);
if (isMain && (args.includes('--example') || args.includes('--quendor'))) {
    const json = args.find((a) => a.startsWith('--json='))?.slice(7);
    await example({ json, quendor: args.includes('--quendor') });
}
