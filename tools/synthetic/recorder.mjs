// The Phase II recorder as these tools run it, and the per-recording install
// copies every recording uses.
//
// The repository's scripts/record-session.mjs is the kit's recorder. It
// exports nothing, and a bot needs to choose each key from the screen C shows
// at that input boundary, which the script cannot do. loadKitRecorder()
// therefore builds the recorder from the script's own source with the small
// text edits in KIT_EDITS and imports the result:
//
// - recordSegment() takes a `controller` (the bot), which supplies each key
//   after the segment's scripted moves;
// - recordSegment() waits for the marker queue to drain before it returns.
//   The kit resolves as soon as the game process closes, while the final
//   capture that nh_terminate() emits after the last key may still be in the
//   queue, so the kit usually drops the last step of a game that exits by
//   itself (a save, a death, a quit) and keeps it when the queue wins the
//   race. README.md, "Recording", describes the evidence;
// - main() is exported instead of run, so record-session.mjs here runs it.
//
// Everything else (the environment, the CR-to-LF mapping, one byte per key,
// the timeouts, the screen and RNG encoding, the tzOffset zone and the
// save-file handling) is the kit's code. Each edit must match exactly once;
// when the kit changes so that one does not, loadKitRecorder() throws.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, RECORDER_INSTALL } from './repo.mjs';

export const KIT_RECORDER = path.join(REPO, 'scripts', 'record-session.mjs');

// [anchor, replacement] pairs applied to scripts/record-session.mjs.
export const KIT_EDITS = [
    // controller: an object whose decide(step) returns {key} or {stop: reason}
    // and whose plan.maxMs caps the whole segment. After the keys in
    // seg.moves, each key comes from decide() given that boundary's step.
    ['    tz,\n}) {\n', '    tz,\n    controller = null,\n}) {\n'],
    ['    const expectedSteps = moves.length + 1;\n', '    const expectedSteps = controller ? Infinity : moves.length + 1;\n'],
    ['    let nextKeyIdx = 0;\n', '    let nextKeyIdx = 0;\n    let controllerStop = null;\n'],
    ["    armTimeout(20000, 'first marker');\n",
        "    armTimeout(20000, 'first marker');\n"
        + "    if (controller) setTimeout(() => rejectDone(new Error(`controller time cap (${controller.plan.maxMs}ms)`)), controller.plan.maxMs).unref();\n"],
    ['            if (nextKeyIdx < moves.length) {\n',
        '            if (controller && nextKeyIdx >= moves.length) {\n'
        + '                const decision = controller.decide({ ...step, frameIndex: steps.length - 1 });\n'
        + "                if (decision.stop) { controllerStop = decision.stop; finish('controller stop'); return; }\n"
        + '                moves += decision.key;\n'
        + '            }\n'
        + '            if (nextKeyIdx < moves.length) {\n'],
    // With a controller, return the keys sent and why the segment ended: the
    // controller's stop reason, or 'premature-exit' when the game exited by
    // itself (a death, a save, a quit).
    ['    await done;\n    return steps.slice(0, expectedSteps);\n',
        '    const ended = await done;\n'
        + '    for (let queued = null; queued !== chain;) { queued = chain; await queued; }\n'
        + "    if (controller) return { steps, moves, status: controllerStop ?? (ended === 'controller stop' ? 'stop' : 'premature-exit') };\n"
        + '    return steps.slice(0, expectedSteps);\n'],
    ["main().catch((err) => {\n    console.error('[fail]', err.message || err);\n    process.exit(1);\n});\n",
        'export { main, recordSegment, segmentTimezone, parseNethackrcName };\n'],
];

export function editedKitSource(kitSource) {
    let src = kitSource;
    for (const [anchor, replacement] of KIT_EDITS) {
        const n = src.split(anchor).length - 1;
        if (n !== 1) throw new Error(`scripts/record-session.mjs changed: an edit's anchor occurs ${n} times, not once: ${JSON.stringify(anchor.slice(0, 60))}`);
        src = src.replace(anchor, () => replacement);
    }
    return src;
}

let kitModule = null;
// The kit's recorder with KIT_EDITS, as a module written
// once into the temporary directory (named by its content's hash, so parallel
// recorders share it and a changed kit gets a new file).
export async function loadKitRecorder() {
    if (kitModule) return kitModule;
    const src = editedKitSource(fs.readFileSync(KIT_RECORDER, 'utf8'));
    const hash = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
    const file = path.join(os.tmpdir(), `synthetic-record-session-${hash}.mjs`);
    if (!fs.existsSync(file)) {
        const part = `${file}.${process.pid}`;
        fs.writeFileSync(part, src);
        fs.renameSync(part, file);
    }
    kitModule = await import(pathToFileURL(file).href);
    return kitModule;
}

// NetHack ignores an environment value longer than 128 bytes, and the
// recorder passes the install directory in NETHACKDIR and HACKDIR
// (nethack-c/README.md, "Build").
export const NETHACKDIR_MAX_LENGTH = 128;

// Where per-recording install copies go: SYNTH_INSTALL_TMP, or .cache/ in the
// repository (git ignores it), which keeps the path short.
export const INSTALL_TMP = path.resolve(process.env.SYNTH_INSTALL_TMP || path.join(REPO, '.cache', 'synthetic-install'));

// Run fn(installDir) with a private copy of the recorder's install
// directory, removed afterwards. Recordings that share an install directory
// overwrite each other's level, lock and save files.
export async function withPrivateInstall(fn, source = RECORDER_INSTALL) {
    fs.mkdirSync(INSTALL_TMP, { recursive: true });
    const dir = fs.mkdtempSync(path.join(INSTALL_TMP, 'i-'));
    try {
        if (dir.length > NETHACKDIR_MAX_LENGTH) throw new Error(`install copy path is ${dir.length} bytes, over NetHack's ${NETHACKDIR_MAX_LENGTH}: ${dir} (set SYNTH_INSTALL_TMP to a shorter directory)`);
        fs.cpSync(source, dir, { recursive: true });
        return await fn(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// The fixed zone a generated segment is recorded in when its specification
// gives none: tzOffset minutes west of UTC, as Phase II sessions carry
// (phase2/README.md, "Launch config"). 240 is UTC-4, New York's daylight
// time, the zone in which the Phase I port reads every fixed datetime
// (js/calendar.js JUDGE_RECORDER_IS_DST), so summer dates show the same
// clock in C and in the port. SYNTH_TZ_OFFSET overrides it.
export const DEFAULT_TZ_OFFSET = Number(process.env.SYNTH_TZ_OFFSET ?? 240);
