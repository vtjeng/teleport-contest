#!/usr/bin/env node
// livesnap-roundtrip.mjs -- check Livesnap import (phase2-adapter.mjs
// importLivesnap(), js/livesnap_import.js) against export.
//
// Usage:
//   node scripts/livesnap-roundtrip.mjs [options] SESSION.json[:b1,b2,...] ...
//   node scripts/livesnap-roundtrip.mjs --kit [options]
//   node scripts/livesnap-roundtrip.mjs --example
//
// For each session, the first pass plays every segment through the adapter
// and exports a record at the chosen command boundaries (by default every
// --every-th one, the first after each level change and the last). Then,
// for each record:
//   1. importLivesnap() of the record, as JSON text parsed again, must
//      return a 'command' observation with the exporting game's screen and
//      no PRNG calls or animation frames;
//   2. an export right after the import must equal the record after
//      FIELDS.md section 0 canonicalization, presentation part included;
//   3. the imported game, given a copy of the storage the original had at
//      that point, stepped with the next --keys keys of the session, must
//      give the same observations (phase, turn, screen, PRNG calls and
//      animation frames) as the original game did.
// With --strip the import reads a copy with every schema default left out.
// With --transform=none,a,b+c each record is imported once per listed
// transform of scripts/livesnap-transform.mjs, as another writer could
// encode it (a `+` applies several in turn; `none` imports the record as
// exported); `--transform=all` lists every transform and the kit saves'
// encoding (canonical) combined with each. With
// --judge-config the import gets the config the judge passes (FIELDS.md
// section 0, "The config of an import"): the record's own, plus
// historyLimit, plus the session's modules when the record enables none.
// With --empty-storage the import gets an empty store instead, as the
// judge's does (phase2/README.md, "Launch config": "an imported game begins
// with empty storage").
// With --modules every game that configures no module is launched with
// the kit's Quendor module installed (and, unless its options enable it,
// disabled), as the judge's sessions may be.
// Each import also reports an engine error contained during the
// continuation and every note_unported() hit it adds. With --deep, step 1 also compares the
// whole engine state reachable from `game` with the exporting game's
// (scripts/livesnap-state-diff.mjs), which locates a field the import
// misses before the continuation shows it.
//
// --kit checks the two games of phase2/example/session.json the same way,
// at the boundary where each kit save was made, continuing with the keys the
// example continues that save with; with --every, at those boundaries too.
//
// --example imports the two saves of phase2/example/session.json
// (segments[1] and [3]) after playing the games before them, continues them
// with the example's keys, and compares every observation with the
// reference screens and PRNG calls, printing the first differing row.
//
// Exits non-zero on any failure.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { recordedInputCodes } from '../js/jsmain.js';
import { canonicalPresentation, canonicalRecord, diffRecords, strippedRecord } from './livesnap-schema.mjs';
import { kitModule, launchConfig, memoryStorage } from './phase2-replay.mjs';
import { dumpState, diffStates } from './livesnap-state-diff.mjs';
import { TRANSFORMS, transformRecord } from './livesnap-transform.mjs';

function parseArgs(argv) {
    const options = { keys: 20, every: 50, paths: 40, strip: false, deep: false, example: false, kit: false,
        transforms: [[]], judgeConfig: false, modules: false, emptyStorage: false, targets: [] };
    for (const arg of argv) {
        const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
        if (!m) options.targets.push(arg);
        else if (m[1] === 'keys' || m[1] === 'every' || m[1] === 'paths') {
            options[m[1]] = Number(m[2]);
            if (m[1] === 'every') options.everyGiven = true;
        } else if (m[1] === 'transform') {
            const names = m[2] === 'all'
                ? [...Object.keys(TRANSFORMS), ...Object.keys(TRANSFORMS).filter((n) => n !== 'canonical')
                    .map((n) => `canonical+${n}`)]
                : m[2].split(',');
            options.transforms = names.map((n) => (n === 'none' ? [] : n.split('+')));
        } else if (m[1] === 'judge-config') options.judgeConfig = true;
        else if (m[1] === 'empty-storage') options.emptyStorage = true;
        else if (m[1] in options) options[m[1]] = true;
        else throw new Error(`unknown option ${arg}`);
    }
    return options;
}

const rowText = (screen, y) => screen.cells[y].map((c) => c.ch).join('');

// The first difference between two observations, or null.
export function observationDifference(a, b) {
    if (a.phase !== b.phase) {
        return `phase ${a.phase} != ${b.phase}\n      got:      |${rowText(a.screen, 0)}|`
            + `\n      expected: |${rowText(b.screen, 0)}|`;
    }
    if (a.turn !== b.turn) return `turn ${a.turn} != ${b.turn}`;
    const screen = screenDifference(a.screen, b.screen);
    if (screen) return screen;
    if (!isDeepStrictEqual(a.rng, b.rng)) {
        const i = a.rng.findIndex((c, n) => c !== b.rng[n]);
        const at = i < 0 ? Math.min(a.rng.length, b.rng.length) : i;
        return `PRNG call ${at} of ${a.rng.length}/${b.rng.length}: ${a.rng[at]} != ${b.rng[at]}`;
    }
    if (a.animationFrames.length !== b.animationFrames.length)
        return `${a.animationFrames.length} != ${b.animationFrames.length} animation frames`;
    for (let i = 0; i < a.animationFrames.length; i++) {
        const d = screenDifference(a.animationFrames[i], b.animationFrames[i]);
        if (d) return `animation frame ${i}: ${d}`;
    }
    return null;
}

// phase2/run-example.mjs versionMarkerColumn(): the judge ignores a row's
// text from "Version" on.
function versionColumn(cells) {
    const text = cells.map((cell) => cell.ch).join('');
    const match = /Version\s+\d+\.\d+\.\d+/.exec(text);
    return match ? [...text.slice(0, match.index)].length : -1;
}

function screenDifference(a, b) {
    for (let y = 0; y < a.cells.length; y++) {
        const col = versionColumn(a.cells[y]);
        if (col >= 0 && col === versionColumn(b.cells[y])
            && isDeepStrictEqual(a.cells[y].slice(0, col), b.cells[y].slice(0, col))) continue;
        if (!isDeepStrictEqual(a.cells[y], b.cells[y])) {
            const x = a.cells[y].findIndex((c, i) => !isDeepStrictEqual(c, b.cells[y][i]));
            return `row ${y} col ${x} ${JSON.stringify(a.cells[y][x])} != ${JSON.stringify(b.cells[y][x])}\n`
                + `      got:      |${rowText(a, y)}|\n      expected: |${rowText(b, y)}|`;
        }
    }
    if (!isDeepStrictEqual(a.cursor, b.cursor))
        return `cursor ${JSON.stringify(a.cursor)} != ${JSON.stringify(b.cursor)}`;
    return null;
}

// The record's differences from a re-export, after canonicalization.
function recordDifferences(record, again) {
    const out = diffRecords(canonicalRecord(again), canonicalRecord(record));
    const p = diffRecords(canonicalPresentation(again), canonicalPresentation(record), '$.presentation');
    return [...out, ...p];
}

// ── Sessions ──

function sessionInput(path, spec) {
    const session = JSON.parse(readFileSync(path, 'utf8'));
    const segments = session.segments.map((segment) => ({
        config: launchConfig(segment),
        keys: recordedInputCodes(segment.moves ?? ''),
    }));
    return { segments, boundaries: spec ? spec.split(',').map(Number) : null };
}

// Play every segment, exporting at the chosen command boundaries. A
// boundary is numbered by its observation's index across the session.
async function firstPass(input, options, out) {
    const storage = memoryStorage();
    const observations = [];
    const saves = [];
    const unported = new Set();
    let index = 0;
    for (const [s, segment] of input.segments.entries()) {
        const { session, observation } = await createSession(segment.config, { storage });
        const obs = [observation];
        let levelKey = null;
        let commands = 0;
        const consider = async (o, step) => {
            const here = `${game.u?.uz?.dnum}:${game.u?.uz?.dlevel}`;
            const level = levelKey !== null && here !== levelKey;
            levelKey = here;
            if (o.phase !== 'command') return;
            commands++;
            const wanted = input.boundaries ? input.boundaries.includes(index + step)
                : level || (commands - 1) % options.every === 0;
            if (!wanted) return;
            try {
                const record = await session.exportLivesnap();
                // The files the game could read from here on (bones, the
                // scoreboard), which the import gets a copy of.
                const files = Array.from({ length: storage.length }, (_, k) => storage.key(k))
                    .map((name) => [name, storage.getItem(name)]);
                saves.push({ segment: s, step, index: index + step, files,
                    // What the original game had noted unported by the end
                    // of the continuation is filled in after the pass.
                    unported: new Set(),
                    text: JSON.stringify(record), state: options.deep ? dumpState() : null });
            } catch (error) {
                out.push(`  export at ${index + step} failed: ${error.message}`);
            }
        };
        await consider(observation, 0);
        for (const [i, key] of segment.keys.entries()) {
            if (obs.at(-1).phase === 'terminal') break;
            const o = await session.step(key);
            obs.push(o);
            await consider(o, i + 1);
        }
        // The last command boundary of the segment, when not chosen yet.
        await session.close();
        observations.push(obs);
        index += obs.length;
        for (const f of game.unported ?? []) unported.add(f);
    }
    return { observations, saves, unported };
}

// Wall time of every import, for the README's 10-second limit.
const importTimes = [];
// note_unported() hits a continuation adds that the original game did not,
// and imports slower than 5 s (the judge allows 10).
const notes = [];

// The config the judge passes with a record (FIELDS.md section 0): the
// record's own, historyLimit in a session with undo, and the session's
// modules, installed and disabled, when the record enables none.
function judgeConfig(record, launch) {
    const config = { ...record.config, historyLimit: launch.historyLimit ?? 100 };
    if (!record.config.jsModules && launch.jsModules) config.jsModules = launch.jsModules;
    return config;
}

async function checkSave(input, save, observations, options, transform = []) {
    const segment = input.segments[save.segment];
    const record = JSON.parse(save.text);
    const label = `boundary ${save.index} (segment ${save.segment}, step ${save.step}, turn ${record.game.manifest.checkpoint.moves})`
        + (transform.length ? ` [${transform.join('+')}]` : '');
    let imported = options.strip ? strippedRecord(record) : record;
    try {
        imported = transformRecord(imported, transform);
    } catch (error) {
        return [`${label}: transform threw ${error.stack}`];
    }
    let opened;
    try {
        const storage = memoryStorage();
        if (!options.emptyStorage) for (const [name, value] of save.files) storage.setItem(name, value);
        const started = performance.now();
        opened = await importLivesnap(imported, options.judgeConfig ? judgeConfig(record, segment.config)
            : segment.config, { storage });
        importTimes.push(performance.now() - started);
        if (importTimes.at(-1) > 5000) notes.push(`${label}: import took ${importTimes.at(-1).toFixed(0)} ms`);
    } catch (error) {
        return [`${label}: import threw ${error.stack}`];
    }
    const { session, observation } = opened;
    const problems = [];
    try {
        const original = observations[save.segment][save.step];
        if (observation.phase !== 'command') problems.push(`import phase ${observation.phase}`);
        if (observation.rng.length) problems.push(`import drew ${observation.rng.length} PRNG calls: ${observation.rng.slice(0, 5)}`);
        if (observation.animationFrames.length) problems.push('import drew animation frames');
        const screen = screenDifference(observation.screen, original.screen);
        if (screen) problems.push(`import screen: ${screen}`);
        if (session.segmentError) problems.push(`import ended the game: ${session.segmentError.stack}`);
        if (save.state) {
            const diff = diffStates(save.state, dumpState());
            if (diff.length) problems.push(`state differs at ${diff.length} paths:\n${diff.slice(0, options.paths).map((d) => `      ${d}`).join('\n')}`);
        }
        if (observation.phase === 'command') {
            const again = await session.exportLivesnap();
            const diff = recordDifferences(record, again);
            if (diff.length) {
                problems.push(`re-export differs at ${diff.length} paths:\n${diff.slice(0, 20)
                    .map((d) => `      ${d.path}: ${JSON.stringify(d.a)?.slice(0, 120)} != ${JSON.stringify(d.b)?.slice(0, 120)}`).join('\n')}`);
            }
        }
        const unported = new Set(game.unported ?? []);
        if (unported.size) problems.push(`import noted unported: ${[...unported].join(', ')}`);
        const keys = segment.keys.slice(save.step, save.step + options.keys);
        for (const [i, key] of keys.entries()) {
            const expected = observations[save.segment][save.step + i + 1];
            if (!expected) break;
            const got = await session.step(key);
            const d = observationDifference(got, expected);
            if (d) {
                problems.push(`key ${i + 1} (${JSON.stringify(String.fromCharCode(key))}): ${d}`
                    + (session.segmentError ? `\n      engine error: ${session.segmentError.stack}` : ''));
                break;
            }
            const added = [...(game.unported ?? [])].filter((f) => !unported.has(f) && !save.unported.has(f));
            if (added.length) {
                notes.push(`${label}: key ${i + 1} noted unported ${added.join(', ')}`);
                for (const f of added) unported.add(f);
            }
            if (got.phase === 'terminal') {
                if (session.segmentError) problems.push(`key ${i + 1}: engine error ${session.segmentError.stack}`);
                break;
            }
        }
    } finally {
        await session.close();
    }
    return problems.map((p) => `${label}: ${p}`);
}

// The example's two games, each played to its save point and on with the
// keys the example continues the supplied save with: the round trip of the
// game that made each kit save.
function kitInputs(options) {
    const example = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const [first, second, third, fourth] = example.segments;
    const undo = third.keys.indexOf('\x1a');
    const config = (c) => (c.jsModules ? { ...c, jsModules: c.jsModules.map(kitModule) } : c);
    const codes = (keys) => keys.map((k) => k.charCodeAt(0));
    return [
        { label: 'kit base game', segments: [{ config: config(first.config), keys: codes([...first.keys, ...second.keys]) }],
            boundaries: options.everyGiven ? null : [first.keys.length] },
        { label: 'kit Quendor game', segments: [{ config: config(third.config),
            keys: codes([...third.keys.slice(0, undo), ...fourth.keys]) }],
        boundaries: options.everyGiven ? null : [undo] },
    ];
}

export async function checkSession(path, spec, options, given = null) {
    const input = given ?? sessionInput(path, spec);
    if (options.modules) {
        const quendor = kitModule({ id: 'quendor', entry: 'index.mjs', source: 'extensions/quendor/' });
        for (const segment of input.segments) segment.config.jsModules ??= [quendor];
    }
    const lines = [];
    const { observations, saves, unported: unportedSeen } = await firstPass(input, options, lines);
    let failed = 0;
    for (const save of saves) {
        save.unported = unportedSeen;
        for (const transform of options.transforms) {
            const problems = await checkSave(input, save, observations, options, transform);
            if (problems.length) failed++;
            lines.push(...problems.map((p) => `  ${p}`));
        }
    }
    const total = saves.length * options.transforms.length;
    console.log(`${failed ? 'FAIL' : 'ok  '} ${path}: ${total - failed}/${total} imports`);
    for (const line of lines) console.log(line);
    return { checked: total, failed };
}

// ── The worked example ──

async function checkExample() {
    const example = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const { screens, rng } = example.reference;
    let at = 0;
    let rngAt = 0;
    let ok = true;
    for (const [n, segment] of example.segments.entries()) {
        let config = segment.config;
        let record = null;
        if (segment.load) {
            record = JSON.parse(readFileSync(new URL(`../phase2/example/${segment.load.record}`, import.meta.url), 'utf8'));
            config ??= record.config;
        }
        if (config.jsModules) config = { ...config, jsModules: config.jsModules.map((m) => (m.files ? m : kitModule(m))) };
        let opened;
        try {
            opened = record ? await importLivesnap(record, config, { storage: memoryStorage() })
                : await createSession(config, { storage: memoryStorage() });
        } catch (error) {
            console.log(`segment ${n}: ${record ? 'import' : 'launch'} threw ${error.stack}`);
            return false;
        }
        const { session } = opened;
        const observations = [opened.observation];
        for (const key of segment.keys) observations.push(await session.step(key));
        let first = null;
        let matched = 0;
        let total = 0;
        observations.forEach((o, step) => {
            for (const s of [...o.animationFrames, o.screen]) {
                const d = screenDifference(s, screens[at]);
                total++;
                if (!d) matched++;
                else { first ??= `observation ${step} (reference.screens[${at}]): ${d}`; if (process.env.ALLDIFF) console.log(`  obs ${step} screen ${at}: ${d.split("\n")[0]}`); }
                at++;
            }
        });
        const calls = observations.flatMap((o) => o.rng);
        let same = 0;
        while (same < calls.length && calls[same] === rng[rngAt + same]) same++;
        console.log(`segment ${n} (${record ? `import ${segment.load.record}` : 'new game'}): screens ${matched}/${total}, `
            + `PRNG ${same}/${calls.length}${session.segmentError ? `; engine error ${session.segmentError.stack}` : ''}`);
        if (first) console.log(`  first difference: ${first}`);
        if (same < calls.length) console.log(`  PRNG call ${same}: got ${calls[same]}, reference ${rng[rngAt + same]}`);
        ok &&= !first && same === calls.length;
        rngAt += calls.length;
        await session.close();
    }
    return ok;
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.example) {
        if (!await checkExample()) process.exitCode = 1;
        return;
    }
    let checked = 0;
    let failed = 0;
    if (options.kit) {
        for (const input of kitInputs(options)) {
            const result = await checkSession(input.label, null, options, input);
            checked += result.checked;
            failed += result.failed;
        }
    }
    for (const target of options.targets) {
        const [path, spec] = target.split(':');
        const result = await checkSession(path, spec, options);
        checked += result.checked;
        failed += result.failed;
    }
    for (const note of notes) console.log(`note ${note}`);
    console.log(`${checked - failed}/${checked} imports passed; slowest import `
        + `${Math.max(0, ...importTimes).toFixed(0)} ms`);
    if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
