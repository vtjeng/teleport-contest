// Child process: second, diagnostic JS replay of one recording.
// Usage: node js-diag.mjs <recording.json> <diagRoot> <rngIndex|-1>
// diagRoot is a scoring workspace whose js/rng.js was instrumented by
// replay-workspaces.mjs (prepareDiagWorkspace) to capture a stack at the rngIndex-th
// (flat, zero-based) RNG call. Calls runSegment() with onBoundary so that the
// refusals runSegment() otherwise swallows are recorded, and records a crash's
// stack. Prints one JSON line.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './repo.mjs';

const [recPath, root, targetText] = process.argv.slice(2);
const target = Number(targetText);
const { normalizeSession } = await import(pathToFileURL(path.join(REPO, 'frozen', 'session_loader.mjs')).href);
// The same launch as js-replay.mjs (scripts/diff-fresh.mjs runJsSession()),
// so rngIndex counts calls in the same game.
const { phase2LaunchFields } = await import(pathToFileURL(path.join(REPO, 'scripts', 'diff-fresh.mjs')).href);
// runSegmentStrict() rethrows a crash, which the catch below records; the
// judge-facing runSegment() would end the segment and hide it. A workspace
// from a commit before runSegmentStrict() existed has only runSegment(), which
// rethrew there.
const jsmain = await import(pathToFileURL(path.join(root, 'js', 'jsmain.js')).href);
const runSegment = jsmain.runSegmentStrict ?? jsmain.runSegment;
// Batch 12: keep the module namespace, not a destructured copy. resetGame()
// replaces the exported `game` binding at every segment start, so a copy
// taken here is the discarded initial object and its `unported` set stays
// empty (why batch 11's `unported` field was empty in every result row).
const gstate = await import(pathToFileURL(path.join(root, 'js', 'gstate.js')).href);
const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(/u;
const strip = (e) => String(e).replace(/^\d+\s+/u, '');

function storageHandle() {
    const values = new Map();
    return {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); },
        get length() { return values.size; },
        key(index) { let i = 0; for (const k of values.keys()) { if (i === index) return k; i++; } return null; },
    };
}
const jsDir = `${path.join(root, 'js')}/`;
function frames(stack) {
    return String(stack || '').split('\n').slice(1).map((l) => l.trim().replace(/^at /u, '')
        .replace(`file://${jsDir}`, '').replace(jsDir, ''));
}
function site(stack, skipRng = false) {
    const fr = frames(stack).filter((f) => !(skipRng && /(^|\()rng\.js:/u.test(f)) && !/^(new )?Promise|^process\.|node:internal/u.test(f));
    return { site: fr[0] || null, frames: fr.slice(0, 8) };
}

const recording = JSON.parse(fs.readFileSync(recPath, 'utf8'));
const storage = storageHandle();
const boundaries = [];
let crash = null;
let total = 0;
const segs = normalizeSession(recording).segments;
for (let k = 0; k < segs.length; k++) {
    const seg = segs[k];
    globalThis.__teleportTarget = target >= 0 ? target - total : -1;
    globalThis.__teleportStack = null;
    let g = null;
    try {
        g = await runSegment({
            seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc,
            moves: seg.moves, recorderIsDst: seg.recorderIsDst, storage,
            ...phase2LaunchFields(seg),
        }, {
            onBoundary: (e) => boundaries.push({
                segment: k, name: e?.name, message: e?.message,
                rngIndex: total + (globalThis.__teleportCount ?? 0), ...site(e?.stack),
            }),
        });
    } catch (e) {
        crash = { segment: k, name: e?.name, message: e?.message || String(e), rngIndex: total + (globalThis.__teleportCount ?? 0), ...site(e?.stack) };
    }
    if (globalThis.__teleportStack && !globalThis.__rngHit) {
        globalThis.__rngHit = { segment: k, entry: globalThis.__teleportEntry, ...site(globalThis.__teleportStack, true) };
    }
    if (crash) break;
    total += (g?.getRngLog?.() || []).map(strip).filter((e) => RNG_CALL.test(e)).length;
}
const out = {
    boundaries,
    crash,
    rngHit: globalThis.__rngHit || null,
    unported: gstate.game.unported ? [...gstate.game.unported] : [],
};
process.stdout.write(`__RESULT__${JSON.stringify(out)}\n`, () => process.exit(0));
