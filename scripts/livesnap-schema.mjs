// livesnap-schema.mjs -- validate and canonicalize Livesnap session records.
//
// phase2/state/FIELDS.md section 0 says how the judge compares two exported
// session records: validate both, expand schema defaults, apply a handful of
// normalizations, delete process-local fields, sort object keys and compare
// deep JSON equality. This module implements that for local checks:
//
//   validateRecord(record)   -> array of { path, message } (empty when valid)
//   canonicalRecord(record)  -> the normalized record the judge compares
//   diffRecords(a, b)        -> array of { path, a, b } leaf differences
//   strippedRecord(record)   -> a copy with every schema default left out
//
// The repository has no JSON Schema 2020-12 library (node_modules has only
// ajv 6, which reads draft-07), and phase2/state/livesnap.schema.json uses a
// small keyword set, so a small interpreter suffices: $ref (local), type,
// enum, const, properties, required, additionalProperties, propertyNames,
// items, minItems, maxItems, uniqueItems, minimum, maximum, minLength,
// maxLength, pattern, anyOf, oneOf, allOf and if/then. `default` and the
// x-livesnap-* annotations drive canonicalization, not validation.
//
// The schema's top level validates one part or a bundle; the session
// envelope (`mazes-phase2-session-3`, FIELDS.md section 0) is checked here.

import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const SCHEMA = JSON.parse(readFileSync(
    new URL('../phase2/state/livesnap.schema.json', import.meta.url), 'utf8'));

const regexCache = new Map();
// Added type key -> base key, set by canonicalRecord() for its duration.
let likeKeys = new Map();
function regex(pattern) {
    if (!regexCache.has(pattern)) regexCache.set(pattern, new RegExp(pattern, 'u'));
    return regexCache.get(pattern);
}

function resolve(schema) {
    while (schema && schema.$ref) {
        const name = schema.$ref.replace(/^#\/\$defs\//, '');
        const target = SCHEMA.$defs[name];
        if (!target) throw new Error(`unknown $ref ${schema.$ref}`);
        // Beside a $ref the schema puts only `default` and x-livesnap-*
        // annotations, which validation ignores; expand() reads `default`
        // before resolving.
        schema = target;
    }
    return schema;
}

function typeOf(value) {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
    return typeof value;
}

function typeMatches(value, type) {
    const actual = typeOf(value);
    return actual === type || (type === 'number' && actual === 'integer');
}

// Validate `value` against `schema`, pushing { path, message } into errors.
function check(value, schema, path, errors) {
    schema = resolve(schema);
    if (schema === true || schema === undefined) return;
    if (schema === false) {
        errors.push({ path, message: 'no value is allowed here' });
        return;
    }
    if (schema.type !== undefined) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        if (!types.some((t) => typeMatches(value, t))) {
            errors.push({ path, message: `expected ${types.join('|')}, got ${typeOf(value)}` });
            return;
        }
    }
    // A module's added type key stands for its `like` base type
    // (FIELDS.md 4.1.1) while canonicalRecord() picks schema branches.
    if (typeof value === 'string' && likeKeys.has(value)) value = likeKeys.get(value);
    if ('const' in schema && !isDeepStrictEqual(value, schema.const))
        errors.push({ path, message: `expected ${JSON.stringify(schema.const)}` });
    if (schema.enum && !schema.enum.some((e) => isDeepStrictEqual(e, value))) {
        errors.push({ path, message: `${JSON.stringify(value)} is not in the enum`
            + ` (${schema.title ?? schema.enum.slice(0, 5).join(', ')})` });
    }
    if (typeof value === 'number') {
        if (schema.minimum !== undefined && value < schema.minimum)
            errors.push({ path, message: `${value} < minimum ${schema.minimum}` });
        if (schema.maximum !== undefined && value > schema.maximum)
            errors.push({ path, message: `${value} > maximum ${schema.maximum}` });
    }
    if (typeof value === 'string') {
        const length = [...value].length;
        if (schema.minLength !== undefined && length < schema.minLength)
            errors.push({ path, message: `string shorter than ${schema.minLength}` });
        if (schema.maxLength !== undefined && length > schema.maxLength)
            errors.push({ path, message: `string longer than ${schema.maxLength}` });
        if (schema.pattern !== undefined && !regex(schema.pattern).test(value))
            errors.push({ path, message: `${JSON.stringify(value)} does not match ${schema.pattern}` });
    }
    if (Array.isArray(value)) {
        if (schema.minItems !== undefined && value.length < schema.minItems)
            errors.push({ path, message: `fewer than ${schema.minItems} items` });
        if (schema.maxItems !== undefined && value.length > schema.maxItems)
            errors.push({ path, message: `more than ${schema.maxItems} items` });
        if (schema.uniqueItems) {
            const seen = new Set(value.map((v) => JSON.stringify(v)));
            if (seen.size !== value.length)
                errors.push({ path, message: 'items are not unique' });
        }
        if (schema.items !== undefined)
            value.forEach((item, i) => check(item, schema.items, `${path}[${i}]`, errors));
    }
    if (typeOf(value) === 'object') {
        const properties = schema.properties ?? {};
        for (const name of schema.required ?? []) {
            if (!(name in value)) errors.push({ path, message: `missing required ${name}` });
        }
        for (const [name, member] of Object.entries(value)) {
            const where = `${path}.${name}`;
            if (schema.propertyNames !== undefined)
                check(name, schema.propertyNames, `${where}(name)`, errors);
            if (name in properties) check(member, properties[name], where, errors);
            else if (schema.additionalProperties === false)
                errors.push({ path, message: `unknown member ${name}` });
            else if (schema.additionalProperties !== undefined)
                check(member, schema.additionalProperties, where, errors);
        }
    }
    if (schema.allOf) for (const sub of schema.allOf) check(value, sub, path, errors);
    if (schema.anyOf || schema.oneOf) {
        const branches = schema.anyOf ?? schema.oneOf;
        const results = branches.map((sub) => {
            const e = [];
            check(value, sub, path, e);
            return e;
        });
        const passing = results.filter((e) => !e.length).length;
        if (passing === 0) {
            // Report the branch that got furthest (fewest errors).
            const best = results.reduce((a, b) => (b.length < a.length ? b : a));
            errors.push(...best);
        } else if (schema.oneOf && passing > 1) {
            errors.push({ path, message: `matches ${passing} oneOf branches` });
        }
    }
    if (schema.if !== undefined) {
        const e = [];
        check(value, schema.if, path, e);
        if (!e.length && schema.then !== undefined) check(value, schema.then, path, errors);
        if (e.length && schema.else !== undefined) check(value, schema.else, path, errors);
    }
}

export function validate(value, defName) {
    const errors = [];
    check(value, defName ? { $ref: `#/$defs/${defName}` } : SCHEMA, '$', errors);
    return errors;
}

function matches(value, schema) {
    const errors = [];
    check(value, schema, '', errors);
    return !errors.length;
}

const CONFIG_KEYS = new Set(['seed', 'datetime', 'tzOffset', 'nethackrc', 'jsModules',
    'unix_username', 'configfile_path']);

// FIELDS.md section 4.1.1: a module's added object or monster type is valid
// wherever its `like` base type is, which the schema cannot say; validate a
// copy with every added key replaced by its `like` key. An added artifact
// has no `like`, but its key likewise "appears wherever the ruleset's own
// key of that kind may", so it is validated as a native artifact key.
function moduleTypesAsBase(bundle) {
    const modules = bundle?.parts?.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    const like = new Map([...(modules?.objectTypes ?? []), ...(modules?.monsterTypes ?? [])]
        .map((t) => [t.key, t.like]));
    for (const { key } of modules?.artifactTypes ?? []) like.set(key, SCHEMA.$defs.enum_artifact.enum[0]);
    if (!like.size) return bundle;
    const swap = (v) => (Array.isArray(v) ? v.map(swap)
        : typeOf(v) === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]))
            : like.get(v) ?? v);
    const swapped = swap(bundle);
    swapped.parts.global.extensions['ai.mazesofmenace.phase2.modules.v1'] = modules;
    return swapped;
}

// The session envelope (FIELDS.md section 0), then the bundle by the schema.
export function validateRecord(record) {
    const errors = [];
    const err = (path, message) => errors.push({ path, message });
    if (typeOf(record) !== 'object') return [{ path: '$', message: 'not an object' }];
    for (const key of Object.keys(record)) {
        if (!['format', 'config', 'settings', 'game'].includes(key))
            err('$', `unknown member ${key}`);
    }
    if (record.format !== 'mazes-phase2-session-3') err('$.format', 'wrong format');
    const config = record.config;
    if (typeOf(config) !== 'object') err('$.config', 'not an object');
    else {
        for (const key of Object.keys(config))
            if (!CONFIG_KEYS.has(key)) err('$.config', `unknown member ${key}`);
        if (!Number.isSafeInteger(config.seed)) err('$.config.seed', 'not a safe integer');
        if (!/^\d{14}$/.test(config.datetime ?? '')) err('$.config.datetime', 'not YYYYMMDDhhmmss');
        if (!Number.isInteger(config.tzOffset)) err('$.config.tzOffset', 'not an integer');
        if (typeof config.nethackrc !== 'string') err('$.config.nethackrc', 'not a string');
        for (const key of ['unix_username', 'configfile_path']) {
            if (key in config && typeof config[key] !== 'string') err(`$.config.${key}`, 'not a string');
        }
        if ('jsModules' in config && !(Array.isArray(config.jsModules) && config.jsModules.length))
            err('$.config.jsModules', 'must be a non-empty array when present');
    }
    const settings = record.settings;
    if (typeOf(settings) !== 'object' || Object.keys(settings).join() !== 'historyEnabled'
        || typeof settings.historyEnabled !== 'boolean')
        err('$.settings', 'must be exactly { historyEnabled: boolean }');
    errors.push(...validate(moduleTypesAsBase(record.game), 'bundle').map((e) => ({
        path: e.path.replace(/^\$/, '$.game'), message: e.message })));
    return errors;
}

// ── Canonicalization (FIELDS.md section 0, "Semantic comparison") ──

// Fill every missing property that has a schema default, recursively,
// following the anyOf/oneOf branch the value validates against. Map columns
// carry x-livesnap-columnDefault instead; those are compacted afterwards.
function expand(value, schema) {
    schema = resolve(schema);
    if (!schema || typeof schema !== 'object') return value;
    if (schema.allOf) for (const sub of schema.allOf) value = expand(value, sub);
    for (const key of ['anyOf', 'oneOf']) {
        if (!schema[key]) continue;
        const branch = schema[key].find((sub) => matches(value, sub));
        if (branch) value = expand(value, branch);
    }
    if (schema.if !== undefined && matches(value, schema.if) && schema.then)
        value = expand(value, schema.then);
    if (Array.isArray(value) && schema.items !== undefined)
        return value.map((item) => expand(item, schema.items));
    if (typeOf(value) === 'object') {
        const out = {};
        const properties = schema.properties ?? {};
        for (const [name, member] of Object.entries(value)) {
            const sub = properties[name] ?? (typeof schema.additionalProperties === 'object'
                ? schema.additionalProperties : undefined);
            out[name] = sub ? expand(member, sub) : member;
        }
        for (const [name, sub] of Object.entries(properties)) {
            // A default sits beside a $ref (61 properties) or in the target.
            const holder = sub && 'default' in sub ? sub : resolve(sub);
            if (!(name in out) && holder && 'default' in holder)
                out[name] = expand(structuredClone(holder.default), sub);
        }
        return out;
    }
    return value;
}

// The inverse of expand(): drop every property equal to its schema default,
// innermost first, as the kit's canonical saves do. A round-trip check
// imports a stripped copy so that the importer cannot rely on explicit
// defaults (FIELDS.md section 1, "Default elision").
function strip(value, schema) {
    schema = resolve(schema);
    if (!schema || typeof schema !== 'object') return value;
    if (schema.allOf) for (const sub of schema.allOf) value = strip(value, sub);
    for (const key of ['anyOf', 'oneOf']) {
        if (!schema[key]) continue;
        const branch = schema[key].find((sub) => matches(value, sub));
        if (branch) value = strip(value, branch);
    }
    if (schema.if !== undefined && matches(value, schema.if) && schema.then)
        value = strip(value, schema.then);
    if (Array.isArray(value) && schema.items !== undefined)
        return value.map((item) => strip(item, schema.items));
    if (typeOf(value) === 'object') {
        const properties = schema.properties ?? {};
        for (const [name, member] of Object.entries(value)) {
            const sub = properties[name] ?? (typeof schema.additionalProperties === 'object'
                ? schema.additionalProperties : undefined);
            if (!sub) continue;
            // A member whose expanded value is its expanded default goes
            // whole, as a canonical writer leaves it out: a `tutorial` of
            // all-default members is absent, not `{}`.
            const holder = sub && 'default' in sub ? sub : resolve(sub);
            if (holder && 'default' in holder && isDeepStrictEqual(expand(structuredClone(member), sub),
                expand(structuredClone(holder.default), sub))) {
                delete value[name];
                continue;
            }
            value[name] = strip(member, sub);
        }
    }
    return value;
}

// A copy of a session record with every schema default left out.
export function strippedRecord(record) {
    const out = structuredClone(record);
    const modules = out.game?.parts?.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    likeKeys = new Map([...(modules?.objectTypes ?? []), ...(modules?.monsterTypes ?? [])]
        .map((t) => [t.key, t.like]));
    try {
        out.game.manifest = strip(out.game.manifest, { $ref: '#/$defs/manifest' });
        for (const [id, part] of Object.entries(out.game.parts)) {
            const def = part.format === 'nethack-livesnap-global-1' ? 'globalDocument'
                : part.format === 'nethack-livesnap-level-1' ? 'levelDocument'
                    : 'presentationDocument';
            out.game.parts[id] = strip(part, { $ref: `#/$defs/${def}` });
        }
    } finally {
        likeKeys = new Map();
    }
    return out;
}

// A copy of a session record with every schema default written out, as a
// non-canonical writer may (FIELDS.md section 1: "A writer MAY emit an
// explicit default").
export function expandedRecord(record) {
    const out = structuredClone(record);
    const modules = out.game?.parts?.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    likeKeys = new Map([...(modules?.objectTypes ?? []), ...(modules?.monsterTypes ?? [])]
        .map((t) => [t.key, t.like]));
    try {
        out.game.manifest = expand(out.game.manifest, { $ref: '#/$defs/manifest' });
        for (const [id, part] of Object.entries(out.game.parts))
            out.game.parts[id] = expand(part, { $ref: `#/$defs/${partDefinition(part)}` });
    } finally {
        likeKeys = new Map();
    }
    return out;
}

const partDefinition = (part) => (part.format === 'nethack-livesnap-global-1' ? 'globalDocument'
    : part.format === 'nethack-livesnap-level-1' ? 'levelDocument' : 'presentationDocument');

// The declared constant of every map column (x-livesnap-columnDefault), by
// column group, for writers that emit or omit all-default columns.
export const COLUMN_DEFAULTS = Object.fromEntries(['mapColumns', 'cellMemoryColumns'].map((def) => [
    def === 'mapColumns' ? 'columns' : 'memory',
    Object.fromEntries(Object.entries(SCHEMA.$defs[def].properties)
        .map(([name, p]) => [name, p['x-livesnap-columnDefault']]))]));

// One record of schema definition `defName` with its defaults expanded and
// its keys sorted, for comparing parts of a record.
export function canonicalValue(value, defName) {
    return sortKeys(expand(structuredClone(value), { $ref: `#/$defs/${defName}` }));
}

// Drop every map column whose cells all equal its declared column default;
// a null last-seen terrain cell counts as stone.
function compactColumns(map) {
    for (const group of ['columns', 'memory']) {
        const def = SCHEMA.$defs[group === 'columns' ? 'mapColumns' : 'cellMemoryColumns'];
        const columns = map[group];
        if (!columns) continue;
        for (let [name, cells] of Object.entries(columns)) {
            if (name === 'lastSeenTerrain')
                columns[name] = cells = cells.map((c) => c ?? 'stone');
            const fallback = def.properties[name]?.['x-livesnap-columnDefault'];
            if (cells.every((c) => isDeepStrictEqual(c, fallback))) delete columns[name];
        }
    }
}

function sortKeys(value) {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (typeOf(value) !== 'object') return value;
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
    return out;
}

function dropFalse(map) {
    if (typeOf(map) !== 'object') return map;
    return Object.fromEntries(Object.entries(map).filter(([, v]) => v !== false));
}

export function canonicalRecord(record) {
    const modules = record.game?.parts?.global?.extensions?.['ai.mazesofmenace.phase2.modules.v1'];
    likeKeys = new Map([...(modules?.objectTypes ?? []), ...(modules?.monsterTypes ?? [])]
        .map((t) => [t.key, t.like]));
    try {
        return canonicalize(record);
    } finally {
        likeKeys = new Map();
    }
}

function canonicalize(record) {
    const out = structuredClone(record);
    const game = out.game;
    game.manifest = expand(game.manifest, { $ref: '#/$defs/manifest' });
    for (const [id, part] of Object.entries(game.parts)) {
        const def = part.format === 'nethack-livesnap-global-1' ? 'globalDocument'
            : part.format === 'nethack-livesnap-level-1' ? 'levelDocument'
                : 'presentationDocument';
        game.parts[id] = expand(part, { $ref: `#/$defs/${def}` });
    }
    const manifest = game.manifest;
    for (const key of ['gameId', 'generation', 'producer', 'integrity', 'meta', 'presentation'])
        delete manifest[key];
    delete manifest.checkpoint.inputSequence;
    delete manifest.checkpoint.turnSequence;
    manifest.levels.sort((a, b) => (a.levelId < b.levelId ? -1 : a.levelId > b.levelId ? 1 : 0));
    delete game.parts.presentation;
    const global = game.parts.global;
    if (global) {
        delete global.identity?.gameId;
        delete global.time?.turnSequence;
        const context = global.commandContext;
        if (context) {
            context.heroMovesThisCycle = true;
            if (context.monsterAlignmentCacheMove !== record.game.manifest.checkpoint.moves) {
                context.monsterAlignmentCacheMove = '0';
                context.monsterAlignmentCacheSpecialLevel = null;
            }
        }
        if (global.knowledge) global.knowledge.eggKnowledge = dropFalse(global.knowledge.eggKnowledge);
        const suspension = global.tutorial?.suspension;
        if (suspension) suspension.eggKnowledge = dropFalse(suspension.eggKnowledge);
    }
    for (const part of Object.values(game.parts)) {
        if (part.map) compactColumns(part.map);
    }
    return sortKeys(out);
}

// Presentation is compared only on a reload (FIELDS.md section 0); this
// canonicalizes it on its own, with message-window rows trimmed.
export function canonicalPresentation(record) {
    const part = record.game.parts.presentation;
    if (!part) return null;
    const out = expand(structuredClone(part), { $ref: '#/$defs/presentationDocument' });
    const window = out.messageWindow;
    if (window?.currentMessages) {
        window.currentMessages = window.currentMessages.map(
            (text) => text.split('\n').map((row) => row.replace(/ +$/, '')).join('\n'));
    }
    return sortKeys(out);
}

// Leaf-level differences between two canonical values.
export function diffRecords(a, b, path = '$', out = []) {
    if (isDeepStrictEqual(a, b)) return out;
    const ta = typeOf(a);
    if (ta === 'object' && typeOf(b) === 'object') {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
            diffRecords(a[key], b[key], `${path}.${key}`, out);
    } else if (ta === 'array' && Array.isArray(b) && a.length === b.length) {
        a.forEach((item, i) => diffRecords(item, b[i], `${path}[${i}]`, out));
    } else {
        out.push({ path, a, b });
    }
    return out;
}
