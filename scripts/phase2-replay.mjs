#!/usr/bin/env node
// phase2-replay.mjs — replay v5 .session.json recordings through
// phase2-adapter.mjs and score them.
//
// Usage:
//   node scripts/phase2-replay.mjs [options] <file-or-dir>...
//
// Options:
//   --dst=0|1   The tm_isdst bit an America/New_York recording inherited,
//               for segments with no tzOffset (default 0; see below).
//   --configfile=PATH
//               The options file's path for segments with no configfile_path
//               (default: the adapter's, /home/rodney/.nethackrc). A local
//               recording shows its temporary HOME there instead.
//   --json      Print one JSON line per session instead of the table.
//   --export[=K]
//               Also call session.exportLivesnap() at every command
//               boundary. Every K-th export (default 25), each export on a
//               new level and the last one are validated with
//               scripts/livesnap-check.mjs checkRecord() and exported a
//               second time, which must give the same record apart from
//               manifest.generation, the export count. The session
//               digest covers every observation, so a run with --export and
//               one without must print the same digests: exporting must not
//               change play.
//   --example   Instead, play the two new games of
//               phase2/example/session.json, the ordinary one and the
//               Quendor one up to its first undo key, and compare their
//               observations with the example's reference screens,
//               animation frames and PRNG calls (checkExample()).
//               phase2/run-example.mjs plays all four segments, imports
//               included; this option is the narrower, per-observation view
//               of the two new games.
//
// Each directory is listed directly, not recursively, for *.session.json
// files, as frozen/ps_test_runner.mjs lists one. All sessions run in this one
// process, one after another, as the Phase II judge runs them; each session's
// segments share one storage object. Every segment is one createSession(),
// one step() per key of its `moves`, and close(). A segment stops at the
// first 'terminal' observation, which an engine error also gives (the
// adapter's session.segmentError then holds the error).
//
// Two scores are reported for each session:
//
// - Phase I ("same as frozen/"): what frozen/ps_test_runner.mjs computes from
//   runSegment(). Only non-blank screens count, on both sides, flattened
//   across segments and compared by position with frozen/screen-decode.mjs
//   (cells that look the same match; a space's colour does not count) after
//   the runner's banner and clock normalization; the cursor must match too.
//   PRNG calls are compared by position. Animation frames are the runner's
//   supplemental count. DECgraphics in the C screen is translated in full
//   first, because the adapter reports it as Unicode (the frozen decoder
//   translates only a subset).
// - Phase II ("strict"): each observation against the step it corresponds
//   to, the cells deep-equal as the judge's phase2/run-example.mjs compares
//   them (only a row's text from "Version" on is ignored) and the cursor
//   equal.
//
// Time zone. A Phase II segment carries tzOffset and is recorded in that
// fixed offset. A Phase I segment has none: scripts/record-session.mjs
// records it under America/New_York, where recorder patch 001 parses the
// fixed datetime with the tm_isdst bit of the moment it was recorded. This
// script turns such a segment into the fixed-offset launch that gives the
// same clock: js/calendar.js, which still models the New York rule, works
// out the epoch and local time the recorder saw, and the launch passes that
// local time with the offset between the two. --dst=0 is a recording made
// while New York kept standard time (the .cache/p2-rerecord2 sessions were
// made on 28 November 2026); --dst=1 reproduces runSegment()'s
// JUDGE_RECORDER_IS_DST.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { decodeScreen, diffCell } from '../frozen/screen-decode.mjs';
import { createSession } from '../phase2-adapter.mjs';
import { checkRecord } from './livesnap-check.mjs';
import { time_from_yyyymmddhhmmss, yyyymmddhhmmss } from '../js/calendar.js';

const ROWS = 24;
const COLS = 80;

function parseArgs(argv) {
    const options = {
        dst: false, json: false, example: false, configfile: null, targets: [],
        exportEvery: 0,
    };
    for (const arg of argv) {
        if (arg === '--json') options.json = true;
        else if (arg === '--example') options.example = true;
        else if (arg.startsWith('--configfile=')) options.configfile = arg.slice(13);
        else if (arg === '--export') options.exportEvery = 25;
        else if (arg.startsWith('--export=')) options.exportEvery = Number(arg.slice(9));
        else if (arg === '--dst=0') options.dst = false;
        else if (arg === '--dst=1') options.dst = true;
        else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
        else options.targets.push(arg);
    }
    if (!options.targets.length && !options.example) {
        throw new Error('usage: node scripts/phase2-replay.mjs [--dst=0|1] '
            + '[--configfile=PATH] [--json] <file-or-dir>...');
    }
    return options;
}

// Files named on the command line run in the order given, so that two runs
// can replay the same sessions in different orders; a directory's sessions
// run in name order.
function sessionFiles(targets) {
    const files = [];
    for (const target of targets) {
        const path = resolve(target);
        if (statSync(path).isDirectory()) {
            files.push(...readdirSync(path)
                .filter((name) => name.endsWith('.session.json'))
                .sort()
                .map((name) => join(path, name)));
        } else {
            files.push(path);
        }
    }
    return [...new Set(files)];
}

export function memoryStorage() {
    const values = new Map();
    return {
        getItem: (key) => (values.has(key) ? values.get(key) : null),
        setItem: (key, value) => { values.set(key, String(value)); },
        removeItem: (key) => { values.delete(key); },
        key: (index) => [...values.keys()][index] ?? null,
        get length() { return values.size; },
    };
}

// The fixed-offset launch equivalent to a New York recording (see the header).
function launchClock(segment, inheritedIsDst) {
    if (Number.isInteger(segment.tzOffset)) {
        return { datetime: segment.datetime, tzOffset: segment.tzOffset };
    }
    const state = { fixedDatetime: segment.datetime, recorderIsDst: inheritedIsDst };
    const epoch = time_from_yyyymmddhhmmss(segment.datetime, inheritedIsDst);
    const local = yyyymmddhhmmss(state);
    const localAsUtc = Date.UTC(
        Number(local.slice(0, 4)), Number(local.slice(4, 6)) - 1,
        Number(local.slice(6, 8)), Number(local.slice(8, 10)),
        Number(local.slice(10, 12)), Number(local.slice(12, 14)),
    ) / 1000;
    return { datetime: local, tzOffset: (epoch - localAsUtc) / 60 };
}

export function launchConfig(segment, { dst: inheritedIsDst, configfile } = {}) {
    const config = {
        seed: segment.seed,
        ...launchClock(segment, inheritedIsDst),
        nethackrc: segment.nethackrc,
    };
    if (typeof segment.unix_username === 'string')
        config.unix_username = segment.unix_username;
    if (typeof segment.configfile_path === 'string')
        config.configfile_path = segment.configfile_path;
    else if (configfile) config.configfile_path = configfile;
    return config;
}

// ── C screens ──

// frozen/ps_test_runner.mjs DEC_TO_UNICODE and translateDecSpans(): the
// whole VT100 special-graphics set.
const DEC_TO_UNICODE = {
    '`': '◆', a: '▒', f: '°', g: '±',
    j: '┘', k: '┐', l: '┌', m: '└', n: '┼',
    q: '─', t: '├', u: '┤', v: '┴', w: '┬',
    x: '│', y: '≤', z: '≥', '|': '≠',
    o: '⎺', s: '⎽', '{': 'π', '~': '·',
};

export function translateDecSpans(text) {
    let out = '';
    let dec = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '\x0e') { dec = true; continue; }
        if (ch === '\x0f') { dec = false; continue; }
        if (ch === '\x1b' && text[i + 1] === '[') {
            const start = i;
            i += 2;
            while (i < text.length) {
                const code = text.charCodeAt(i);
                if (code >= 0x40 && code <= 0x7e) break;
                i++;
            }
            out += text.slice(start, i + 1);
            continue;
        }
        out += dec ? (DEC_TO_UNICODE[ch] || ch) : ch;
    }
    return out;
}

// A recorded screen string as Phase II cells: SGR 39 is 'default', 30..37
// and 90..97 are palette 0..15, and attr is 1 inverse, 2 bold, 4 underline.
// Cursor-forward runs take the colour and attribute in force (see below).
export function phase2Cells(text) {
    const cells = Array.from({ length: ROWS }, () => Array.from(
        { length: COLS }, () => ({ ch: ' ', color: 'default', attr: 0 })));
    // One cell per Unicode scalar (phase2/README.md, `ch`), so an astral
    // character such as an emoji fills one cell, not one per UTF-16 unit.
    const s = Array.from(translateDecSpans(String(text || '')));
    let row = 0;
    let col = 0;
    let color = 'default';
    let attr = 0;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '\n') { row++; col = 0; continue; }
        if (ch === '\x1b' && s[i + 1] === '[') {
            let j = i + 2;
            while (j < s.length && /[0-9;?]/.test(s[j])) j++;
            const params = s.slice(i + 2, j).join('');
            if (s[j] === 'C') {
                // record-session.mjs compressAnsiLine() wrote a run of five or
                // more spaces with no SGR change inside it as cursor-forward
                // movement; filling it with the current colour and attribute
                // gives back the recorder's captured cells.
                for (let n = parseInt(params, 10) || 1; n > 0; n--, col++) {
                    if (row < ROWS && col < COLS) cells[row][col] = { ch: ' ', color, attr };
                }
            }
            else if (s[j] === 'm') {
                for (const token of (params || '0').split(';')) {
                    const n = parseInt(token || '0', 10);
                    if (n === 0) { color = 'default'; attr = 0; }
                    else if (n === 1) attr |= 2;
                    else if (n === 4) attr |= 4;
                    else if (n === 7) attr |= 1;
                    else if (n === 22) attr &= ~2;
                    else if (n === 24) attr &= ~4;
                    else if (n === 27) attr &= ~1;
                    else if (n === 39) color = 'default';
                    else if (n >= 30 && n <= 37) color = n - 30;
                    else if (n >= 90 && n <= 97) color = n - 90 + 8;
                }
            }
            i = j;
            continue;
        }
        if (row < ROWS && col < COLS) cells[row][col] = { ch, color, attr };
        col++;
    }
    return cells;
}

// ── Adapter screens ──

function isBlank(screen) {
    return screen.cells.every((row) => row.every(
        (cell) => cell.ch === ' ' && (cell.attr & 5) === 0));
}

// Phase II cells as frozen/screen-decode.mjs grid cells, whose default colour
// is 8, as the frozen decoder reads both SGR 39 and SGR 90.
function frozenGrid(cells) {
    return cells.map((row) => row.map((cell) => ({
        ch: cell.ch,
        color: cell.color === 'default' ? 8 : cell.color,
        attr: cell.attr,
        decgfx: 0,
    })));
}

// frozen/ps_test_runner.mjs preDecode(), on decoded cells: the version
// banner from "Version N.N.N" to the end of its row, and a row that is only
// a "hh:mm:ss." clock, compare as equal.
function frozenNormalizedRows(grid) {
    return grid.map((row) => {
        const text = row.map((cell) => cell.ch).join('');
        const banner = /Version\s+\d+\.\d+\.\d+/.exec(text);
        if (banner) return row.slice(0, banner.index);
        if (/^\d{2}:\d{2}:\d{2}\.\s*$/.test(text)) return [];
        return row;
    });
}

function frozenScreensEqual(adapterCells, cScreen) {
    const a = frozenNormalizedRows(frozenGrid(adapterCells));
    const c = frozenNormalizedRows(decodeScreen(translateDecSpans(cScreen)));
    for (let row = 0; row < ROWS; row++) {
        if (a[row].length !== c[row].length) return false;
        for (let col = 0; col < a[row].length; col++) {
            if (diffCell(a[row][col], c[row][col])) return false;
        }
    }
    return true;
}

// phase2/run-example.mjs screensEqual().
function versionMarkerColumn(cells) {
    const text = cells.map((cell) => cell.ch).join('');
    const match = /Version\s+\d+\.\d+\.\d+/.exec(text);
    return match ? [...text.slice(0, match.index)].length : -1;
}

export function strictScreensEqual(actual, expected) {
    if (isDeepStrictEqual(actual, expected)) return true;
    if (!isDeepStrictEqual(actual.cursor, expected.cursor)) return false;
    for (let row = 0; row < ROWS; row++) {
        const left = actual.cells[row];
        const right = expected.cells[row];
        if (isDeepStrictEqual(left, right)) continue;
        const col = versionMarkerColumn(left);
        if (col < 0 || versionMarkerColumn(right) !== col
            || !isDeepStrictEqual(left.slice(0, col), right.slice(0, col))) return false;
    }
    return true;
}

export function recordedCursor(step) {
    if (!Array.isArray(step.cursor)) return null;
    return { row: step.cursor[1], col: step.cursor[0], visible: true };
}

// ── Replay ──

// Export at a command boundary; validate and re-export the sampled ones.
async function exportAt(session, observation, stats, options, last) {
    const started = performance.now();
    let record;
    try {
        record = await session.exportLivesnap();
    } catch (error) {
        stats.failed++;
        stats.problems.push(`export at turn ${observation.turn}: ${error.message}`);
        return;
    }
    const ms = performance.now() - started;
    const text = JSON.stringify(record);
    stats.exports++;
    stats.maxMs = Math.max(stats.maxMs, ms);
    stats.maxBytes = Math.max(stats.maxBytes, text.length);
    const levelId = record.game.manifest.currentLevel;
    const sampled = stats.exports % options.exportEvery === 1 || last
        || !stats.levels.has(levelId);
    stats.levels.add(levelId);
    if (!sampled) return;
    stats.checked++;
    const problems = checkRecord(record);
    // manifest.generation counts exports, so it alone may differ.
    const again = await session.exportLivesnap();
    again.game.manifest.generation = record.game.manifest.generation;
    if (JSON.stringify(again) !== text) problems.push('a second export differs');
    if (problems.length) {
        stats.invalid++;
        stats.problems.push(`turn ${observation.turn}: ${problems.slice(0, 3).join('; ')}`);
    }
}

async function replaySegment(segment, storage, options, stats) {
    const observations = [];
    let error = null;
    let session = null;
    let crashed = false;
    try {
        const opened = await createSession(
            launchConfig(segment, options), { storage });
        session = opened.session;
        observations.push(opened.observation);
        const keys = [...(segment.moves || '')];
        for (const [i, key] of keys.entries()) {
            if (observations.at(-1).phase === 'terminal') break;
            observations.push(await session.step(key));
            if (options.exportEvery && observations.at(-1).phase === 'command') {
                await exportAt(session, observations.at(-1), stats, options,
                    i === keys.length - 1);
            }
        }
        if (session.segmentError) {
            crashed = true;
            error = session.segmentError.message;
        }
    } catch (caught) {
        error = caught;
    } finally {
        await session?.close();
    }
    return { observations, error, crashed };
}

export async function replaySession(path, options) {
    const { segments } = normalizeSession(JSON.parse(readFileSync(path, 'utf8')));
    const storage = memoryStorage();
    const digest = createHash('sha256');
    const c = { rng: [], screens: [], cursors: [], frames: [] };
    const js = { rng: [], screens: [], cursors: [], frames: [] };
    const strict = { screens: 0, matched: 0, frames: 0, framesMatched: 0 };
    const phases = { command: 0, prompt: 0, terminal: 0 };
    const errors = [];
    const exports = { exports: 0, failed: 0, checked: 0, invalid: 0, maxMs: 0,
        maxBytes: 0, levels: new Set(), problems: [] };
    for (const segment of segments) {
        const { observations, error, crashed } = await replaySegment(
            segment, storage, options, exports);
        if (error) errors.push(String(error?.message ?? error));
        for (const step of segment.steps) {
            // A loop, not push(...): one step can hold more calls than
            // the call stack takes arguments.
            for (const entry of step.rng || [])
                if (/^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(/.test(entry)) c.rng.push(entry);
            if (step.screen) {
                c.screens.push(step.screen);
                c.cursors.push(recordedCursor(step));
            }
            c.frames.push(step.animation_frames || []);
        }
        observations.forEach((observation, i) => {
            digest.update(JSON.stringify(observation));
            phases[observation.phase]++;
            for (const entry of observation.rng) js.rng.push(entry);
            // runSegment() captures nothing at an engine error, so for the
            // Phase I score the observation that reports one adds only its
            // PRNG calls.
            if (crashed && i === observations.length - 1) return;
            if (!isBlank(observation.screen)) {
                js.screens.push(observation.screen.cells);
                js.cursors.push(observation.screen.cursor);
            }
            js.frames.push(observation.animationFrames);
        });
        // Phase II: observation i answers recorded step i.
        segment.steps.forEach((step, i) => {
            const observation = observations[i];
            const expected = {
                cells: phase2Cells(step.screen),
                cursor: recordedCursor(step) ?? { row: 0, col: 0, visible: true },
            };
            strict.screens++;
            if (observation && strictScreensEqual(observation.screen, expected))
                strict.matched++;
            (step.animation_frames || []).forEach((frame, f) => {
                strict.frames++;
                const actual = observation?.animationFrames[f];
                const want = {
                    cells: phase2Cells(frame.screen),
                    cursor: Array.isArray(frame.cursor)
                        ? { row: frame.cursor[1], col: frame.cursor[0], visible: true }
                        : actual?.cursor,
                };
                if (actual && strictScreensEqual(actual, want)) strict.framesMatched++;
            });
        });
    }

    // frozen/ps_test_runner.mjs runSession(), on the same flattened lists.
    let rngMatched = 0;
    const normalize = (entry) => String(entry ?? '')
        .replace(/\s*@\s.*$/, '').replace(/^\d+\s+/, '').trim();
    for (let i = 0; i < c.rng.length; i++) {
        if (normalize(c.rng[i]) === normalize(js.rng[i])) rngMatched++;
    }
    let screensMatched = 0;
    let cellsMatched = 0;
    let cursorsMatched = 0;
    for (let i = 0; i < c.screens.length; i++) {
        const cellsOk = js.screens[i] !== undefined
            && frozenScreensEqual(js.screens[i], c.screens[i]);
        const want = c.cursors[i];
        const cursorOk = want === null || (js.cursors[i] !== undefined
            && want.row === js.cursors[i].row && want.col === js.cursors[i].col);
        if (cellsOk) cellsMatched++;
        if (cursorOk) cursorsMatched++;
        if (cellsOk && cursorOk) screensMatched++;
    }
    let framesMatched = 0;
    let framesTotal = 0;
    for (let i = 0; i < Math.min(c.frames.length, c.screens.length); i++) {
        const want = c.frames[i];
        const got = js.frames[i] || [];
        framesTotal += want.length;
        want.forEach((frame, f) => {
            if (got[f] && frozenScreensEqual(got[f].cells, frame.screen || ''))
                framesMatched++;
        });
    }
    return {
        session: basename(path),
        passed: !errors.length && rngMatched === c.rng.length
            && screensMatched === c.screens.length,
        rng: { matched: rngMatched, total: c.rng.length, produced: js.rng.length },
        screens: { matched: screensMatched, total: c.screens.length },
        cells: { matched: cellsMatched, total: c.screens.length },
        cursors: { matched: cursorsMatched, total: c.screens.length },
        frames: { matched: framesMatched, total: framesTotal },
        strict,
        phases,
        errors,
        ...(options.exportEvery ? { exports: { ...exports, levels: exports.levels.size } } : {}),
        digest: digest.digest('hex').slice(0, 16),
    };
}

// A kit module named by its directory (`source`), as phase2/run-example.mjs
// and the judge pass it: module.json and every .mjs file, read verbatim.
export function kitModule({ id, entry, source }) {
    const root = new URL(`../phase2/${source}`, import.meta.url);
    const files = {};
    const walk = (url, prefix) => {
        for (const item of readdirSync(url, { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name))) {
            const rel = `${prefix}${item.name}`;
            if (item.isDirectory()) walk(new URL(`${item.name}/`, url), `${rel}/`);
            else if (item.name.endsWith('.mjs') || rel === 'module.json')
                files[rel] = readFileSync(new URL(item.name, url), 'utf8');
        }
    };
    walk(root, '');
    return { id, entry, files };
}

// Play one game of the worked example through the adapter and compare its
// observations with the reference from screen `screenAt` and PRNG call
// `rngAt` on. The reference is flat across the example's four segments, so
// those offsets locate the game in it.
async function checkExampleGame(label, segment, keys, screenAt, rngAt, reference) {
    const config = segment.config.jsModules
        ? { ...segment.config, jsModules: segment.config.jsModules.map(kitModule) }
        : segment.config;
    const { session, observation } = await createSession(
        config, { storage: memoryStorage() });
    const observations = [observation];
    for (const key of keys) {
        if (observations.at(-1).phase === 'terminal') break;
        observations.push(await session.step(key));
    }
    const error = session.segmentError;
    await session.close();
    let screens = 0;
    let matched = 0;
    let firstMiss = null;
    let frames = 0;
    let framesMatched = 0;
    let at = screenAt;
    observations.forEach((o, step) => {
        for (const frame of o.animationFrames) {
            frames++;
            if (strictScreensEqual(frame, reference.screens[at])) framesMatched++;
            at++;
        }
        screens++;
        if (strictScreensEqual(o.screen, reference.screens[at])) matched++;
        else if (firstMiss === null) firstMiss = { step, screen: at };
        at++;
    });
    const rng = observations.flatMap((o) => o.rng);
    let same = 0;
    while (same < rng.length && rng[same] === reference.rng[rngAt + same]) same++;
    console.log(`  example ${label}: screens ${matched}/${screens} and animation `
        + `frames ${framesMatched}/${frames} equal to reference.screens[${screenAt}..${at - 1}]; `
        + `PRNG ${same}/${rng.length} equal to reference.rng from ${rngAt}`
        + (firstMiss ? `; first different screen: after key ${firstMiss.step} `
            + `(reference.screens[${firstMiss.screen}])` : '')
        + (error ? `; engine error: ${error.message}` : ''));
    if (same < rng.length) {
        console.log(`    PRNG call ${same}: got ${rng[same]}, `
            + `reference ${reference.rng[rngAt + same]}`);
    }
}

// The worked example's two new games against the reference: the first,
// ordinary game up to its Livesnap export, and the second, Quendor game up
// to its first undo key (^Z), since undo and Livesnap are not this port's
// yet. The first game's 7 observations are reference.screens[0..6] and its
// calls the first 2845 of reference.rng; the import segment after it
// (screens 7..10) cannot be replayed yet, so the Quendor game's offsets,
// screen 11 and call 2907, are where its startup appears in the reference
// (the seed-2026 startup calls begin again there).
async function checkExample() {
    const example = JSON.parse(readFileSync(
        new URL('../phase2/example/session.json', import.meta.url), 'utf8'));
    const [first, , second] = example.segments;
    await checkExampleGame('game 1', first, first.keys, 0, 0, example.reference);
    const undo = second.keys.indexOf('\x1a');
    await checkExampleGame('game 2 (Quendor)', second, second.keys.slice(0, undo),
        11, 2907, example.reference);
    // The judge runs games one after another in one process, which keeps
    // the imported module instances (js/extensions.js), so the Quendor game
    // must play the same the second time.
    await checkExampleGame('game 2 again', second, second.keys.slice(0, undo),
        11, 2907, example.reference);
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.example) {
        await checkExample();
        return;
    }
    const totals = {
        sessions: 0, passed: 0, rng: [0, 0], screens: [0, 0], frames: [0, 0],
        strict: [0, 0], strictFrames: [0, 0],
    };
    for (const path of sessionFiles(options.targets)) {
        const started = performance.now();
        const result = await replaySession(path, options);
        // Wall time of the whole session: the judge allows 60 s per scored
        // session, launch included.
        result.seconds = (performance.now() - started) / 1000;
        totals.sessions++;
        if (result.passed) totals.passed++;
        totals.rng[0] += result.rng.matched;
        totals.rng[1] += result.rng.total;
        totals.screens[0] += result.screens.matched;
        totals.screens[1] += result.screens.total;
        totals.frames[0] += result.frames.matched;
        totals.frames[1] += result.frames.total;
        totals.strict[0] += result.strict.matched;
        totals.strict[1] += result.strict.screens;
        totals.strictFrames[0] += result.strict.framesMatched;
        totals.strictFrames[1] += result.strict.frames;
        if (options.json) {
            console.log(JSON.stringify(result));
            continue;
        }
        const detail = result.screens.matched !== result.cells.matched
            ? ` (cells ${result.cells.matched}, cursors ${result.cursors.matched})`
            : '';
        console.log(`  ${result.passed ? 'PASS' : 'FAIL'}: ${result.session} `
            + `(RNG ${result.rng.matched}/${result.rng.total}, `
            + `Screen ${result.screens.matched}/${result.screens.total}${detail}; `
            + `strict ${result.strict.matched}/${result.strict.screens}; `
            + `digest ${result.digest}; ${result.seconds.toFixed(1)} s)`
            + (result.errors.length ? ` error: ${result.errors[0]}` : ''));
        const x = result.exports;
        if (x) {
            console.log(`    exports ${x.exports} (${x.failed} failed), checked ${x.checked}, `
                + `invalid ${x.invalid}, levels ${x.levels}, max ${x.maxMs.toFixed(0)} ms, `
                + `max ${x.maxBytes} bytes`);
            for (const p of x.problems.slice(0, 5)) console.log(`      ${p}`);
        }
    }
    const summary = `${totals.passed}/${totals.sessions} passing; `
        + `RNG ${totals.rng[0]}/${totals.rng[1]}; `
        + `Screen ${totals.screens[0]}/${totals.screens[1]}; `
        + `frames ${totals.frames[0]}/${totals.frames[1]}; `
        + `strict screens ${totals.strict[0]}/${totals.strict[1]}, `
        + `strict frames ${totals.strictFrames[0]}/${totals.strictFrames[1]}`;
    if (options.json) console.log(JSON.stringify({ totals }));
    else console.log(`  ${summary}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
