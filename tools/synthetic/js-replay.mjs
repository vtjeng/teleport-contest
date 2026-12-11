// Child process: replay one C recording in the JS port and compare.
// Usage: node js-replay.mjs <recording.json> <scoringRoot>
// Prints one JSON line: raw and host-substituted comparisons, the chosen
// result, its formatReport() text, and the differing rows' text.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './repo.mjs';
import { decRecording } from './dec-screens.mjs';

const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { compareSessionOutputs, runJsSession, formatReport } = await imp('scripts/diff-fresh.mjs');
const { decodeScreen, diffCell, renderCell } = await imp('frozen/screen-decode.mjs');
const { normalizeSession } = await imp('frozen/session_loader.mjs');

// The host-bound strings the repository's matrix runners substitute
// (run-eat-one-turn.mjs, run-help-version-information.mjs).
export const HOST_PAIRS = [
    ['Core dumped.', 'Delicious!  Must be a Macintosh!'],
    ['Unix NetHack Version', 'MacOS NetHack Version'],
    ['/dev/urandom', '/dev/random'],
];
// Rewrite each pair's first text into its second in every screen of a
// recording. scripts/fresh-matrix.mjs exported this until 62a2b19a removed
// it (28 November), which left this script failing on every game; the
// comparison below keeps the substituted recording only where it matches
// more of the port.
function substituteHostStrings(recording, pairs) {
    return {
        ...recording,
        segments: recording.segments.map((segment) => ({
            ...segment,
            steps: segment.steps.map((step) => {
                let screen = step.screen;
                for (const [hostText, judgeText] of pairs) screen = screen.split(hostText).join(judgeText);
                return screen === step.screen ? step : { ...step, screen };
            }),
        })),
    };
}

const [recPath, root] = process.argv.slice(2);
// C draws DECgraphics symbols as ASCII inside shift-out spans; the port
// reports them in Unicode. frozen/screen-decode.mjs translates only part of
// the DEC set, so translate every span first, as the judge's runner
// (frozen/ps_test_runner.mjs) and scripts/phase2-replay.mjs do.
const rec = decRecording(JSON.parse(fs.readFileSync(recPath, 'utf8')));

// The recorder's HOME is a private temporary directory
// (scripts/record-session.mjs: mkdtemp(TMPDIR/nh-rec-XXXXXX)/home); the
// port's is js/cfgfiles.js RECORDER_HOME. C prints HOME/.nethackrc in the options help
// text, where a long path is cut at column 80. Replace the visible part of
// the local path with the same-width part of the judge's path.
const { RECORDER_HOME } = await import(pathToFileURL(path.join(root, 'js', 'cfgfiles.js')).href);
const LOCAL_PREFIX = `${process.env.TMPDIR || '/tmp'}/nh-rec-`.replace(/\/+/gu, '/');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&');
const FULL_RE = new RegExp(`${esc(LOCAL_PREFIX)}[A-Za-z0-9]{6}/home`, 'gu');
function substituteHome(screen) {
    if (typeof screen !== 'string' || !screen.includes(LOCAL_PREFIX.slice(0, 12))) return screen;
    return screen.split('\n').map((line) => {
        let out = line.replace(FULL_RE, RECORDER_HOME);
        // A path cut at the line end: the remainder of the line is a prefix
        // of LOCAL_PREFIX + XXXXXX + "/home/.nethackrc".
        const p = out.indexOf(LOCAL_PREFIX.slice(0, 12));
        if (p >= 0) {
            const rest = out.slice(p);
            const shape = new RegExp(`^${esc(LOCAL_PREFIX)}[A-Za-z0-9]{0,6}(/(h(o(m(e(/(\\.(n(e(t(h(a(c(k(r(c)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?$`, 'u');
            if (shape.test(rest) || LOCAL_PREFIX.startsWith(rest)) {
                out = out.slice(0, p) + `${RECORDER_HOME}/.nethackrc`.slice(0, rest.length);
            }
        }
        return out;
    }).join('\n');
}
function substituteHomeInRecording(recording) {
    return {
        ...recording,
        segments: recording.segments.map((segment) => ({
            ...segment,
            steps: segment.steps.map((step) => {
                const screen = substituteHome(step.screen);
                return screen === step.screen ? step : { ...step, screen };
            }),
        })),
    };
}
const afterPairs = substituteHostStrings(rec, HOST_PAIRS);
const fullSub = substituteHomeInRecording(afterPairs);

const t0 = Date.now();
const js = await runJsSession(rec, root);
const jsMs = Date.now() - t0;
const raw = compareSessionOutputs(rec, js);

// A host string can also be the right text on both hosts (a pear prints
// "Core dumped." everywhere), so keep a substituted screen only where it
// turns that step's mismatch into a match against the JS screen.
function screensMatch(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const ga = decodeScreen(preDecode(a)); const gb = decodeScreen(preDecode(b));
    for (let r = 0; r < ga.length; r++) for (let c = 0; c < ga[r].length; c++) if (diffCell(ga[r][c], gb[r][c])) return false;
    return true;
}
const hostKinds = new Set();
let flat = 0;
const sub = {
    ...rec,
    segments: rec.segments.map((segment, si) => ({
        ...segment,
        steps: segment.steps.map((step, ti) => {
            if (!step.screen) return step;
            const index = flat++;
            const pairScreen = afterPairs.segments[si].steps[ti].screen;
            const candidate = fullSub.segments[si].steps[ti].screen;
            if (candidate === step.screen) return step;
            if (screensMatch(step.screen, js.screens[index]) || !screensMatch(candidate, js.screens[index])) return step;
            if (pairScreen !== step.screen) hostKinds.add('stringPairs');
            if (candidate !== pairScreen) hostKinds.add('recorderHome');
            return { ...step, screen: candidate };
        }),
    })),
};
const hostAffected = hostKinds.size > 0;
const subRes = hostAffected ? compareSessionOutputs(sub, js) : null;

function preDecode(screen) {
    return String(screen)
        .replace(/Version\s+\d+\.\d+\.\d+[^\n]*/u, '<<VERSION_BANNER>>')
        .replace(/^\d{2}:\d{2}:\d{2}\.$/gmu, '<time>.');
}
function rowText(screen, row) {
    if (screen === undefined || screen === null) return null;
    const grid = decodeScreen(preDecode(screen));
    return grid[row].map((c) => renderCell(c)).join('').replace(/\s+$/u, '');
}
function flatScreens(recording) {
    const out = [];
    for (const seg of normalizeSession(recording).segments) for (const st of seg.steps) if (st.screen) out.push(st);
    return out;
}
const KIND_ORDER = { rng: 0, screen: 1, cursor: 2, anim: 3 };
function firstMismatch(res) {
    const cands = [];
    const loc = (m) => m.location || { segmentIndex: 99, stepIndex: 1e9, key: null };
    if (res.rngMismatch) cands.push({ kind: 'rng', m: res.rngMismatch });
    if (res.screenMismatch) cands.push({ kind: 'screen', m: res.screenMismatch });
    if (res.cursorMismatch) cands.push({ kind: 'cursor', m: res.cursorMismatch });
    if (res.animMismatch) cands.push({ kind: 'anim', m: res.animMismatch });
    if (!cands.length) return null;
    cands.sort((a, b) => loc(a.m).segmentIndex - loc(b.m).segmentIndex
        || loc(a.m).stepIndex - loc(b.m).stepIndex || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
    const { kind, m } = cands[0];
    return { kind, segment: loc(m).segmentIndex, step: loc(m).stepIndex, key: loc(m).key ?? null, detail: m };
}
const rank = (fm) => (fm ? fm.segment * 1e7 + fm.step : Infinity);

let status; let chosen; let chosenRec;
if (raw.passed) { status = 'pass'; chosen = raw; chosenRec = rec; }
else if (subRes?.passed) { status = 'hostOnly'; chosen = subRes; chosenRec = sub; }
else {
    status = 'fail';
    chosen = raw; chosenRec = rec;
    if (subRes && rank(firstMismatch(subRes)) > rank(firstMismatch(raw))) { chosen = subRes; chosenRec = sub; }
}
let fm = status === 'fail' ? firstMismatch(chosen) : null;
// compareSessionOutputs() drops a C step whose screen is empty (as the
// frozen scorer does) but keeps every JS screen, and it fails on the length
// difference. The frozen scorer (ps_test_runner.mjs) compares only the C
// screens' positions, so a trailing empty C screen that JS also emits as an
// empty screen scores as a full match. C's final nh_terminate() capture is
// empty after some quits. Count that case as a pass and tag it.
let blankFinalScreen = false;
if (fm && fm.kind === 'screen' && fm.detail.kind === 'c-missing' && !js.error) {
    const allC = normalizeSession(chosenRec).segments.flatMap((s) => s.steps);
    const firstBlank = allC.findIndex((st) => !st.screen);
    const trailingOnly = firstBlank >= 0 && allC.slice(firstBlank).every((st) => !st.screen);
    if (trailingOnly && allC.length === js.screens.length
        && js.screens.slice(firstBlank).every((s) => s === '')) {
        blankFinalScreen = true;
        status = 'pass';
        fm = null;
    }
}
if (fm) {
    const d = fm.detail;
    if (fm.kind === 'screen' && typeof d.row === 'number') {
        const cs = flatScreens(chosenRec)[d.index]?.screen;
        fm.row = d.row; fm.column = d.column; fm.cellKind = d.kind;
        fm.cRow = rowText(cs, d.row); fm.jsRow = rowText(js.screens[d.index], d.row);
        fm.cTop = rowText(cs, 0); fm.jsTop = rowText(js.screens[d.index], 0);
    } else if (fm.kind === 'screen') {
        fm.cellKind = d.kind;
    } else if (fm.kind === 'anim' && typeof d.row === 'number') {
        const st = flatScreens(chosenRec)[d.index];
        const cFrame = st?.animation_frames?.[d.frame]?.screen;
        const jsFrame = js.animFrames?.[d.index]?.[d.frame]?.screen;
        fm.row = d.row; fm.frame = d.frame; fm.cRow = rowText(cFrame, d.row); fm.jsRow = rowText(jsFrame, d.row);
    } else if (fm.kind === 'rng') {
        fm.cEntry = d.cEntry ?? null; fm.cCaller = d.cCaller ?? null; fm.jsEntry = d.jsEntry ?? null; fm.rngIndex = d.index;
    } else if (fm.kind === 'cursor') {
        fm.cCursor = d.cCursor ?? null; fm.jsCursor = d.jsCursor ?? null;
        fm.cTop = rowText(flatScreens(chosenRec)[d.index]?.screen, 0);
        if (Array.isArray(d.cCursor)) fm.cCursorRow = rowText(flatScreens(chosenRec)[d.index]?.screen, d.cCursor[1]);
    }
    delete fm.detail;
}
// The judge's matched and total counts (score-metrics.mjs).
let metrics = null; let metricsError = null;
try {
    metrics = await (await import('./score-metrics.mjs')).scoreMetrics({ recording: chosenRec, recordingPath: chosenRec === rec ? path.resolve(recPath) : null, js, root });
} catch (e) { metricsError = String(e?.stack || e).slice(0, 1000); }
const out = {
    status,
    hostAffected,
    hostKinds: [...hostKinds],
    usedSubstitution: chosenRec === sub && hostAffected,
    jsError: js.error || null,
    jsMs,
    lengths: chosen.lengths,
    segmentMismatch: chosen.segmentMismatch,
    first: fm,
    rawPassed: raw.passed,
    blankFinalScreen,
    metrics,
    metricsError,
    report: formatReport(chosen),
};
process.stdout.write(`__RESULT__${JSON.stringify(out)}\n`, () => process.exit(0));
