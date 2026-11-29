// The hidden judge's per-session totals for one replayed game: matched and
// total random-number calls, screens and animation frames, counted position by
// position over the whole session as frozen/ps_test_runner.mjs runSession()
// counts its rngCalls, screens and animFrames metrics. The pre-publish gate
// (gate.sh) fails a game that already failed when any matched count falls.
//
// Every batch's tools/js-replay.mjs imports this file as ./score-metrics.mjs,
// an absolute symbolic link here; replay.sh copies tools/ with -L, so a cloud
// bundle carries the file itself. Keep the comparison in step with
// ps_test_runner.mjs; check it with `node score-metrics.mjs --check`, which
// replays recordings both ways and compares the counts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ps_test_runner.mjs isRngCall(), extractRngCalls(), normalizeRng(),
// preDecode(), screensVisuallyEqual() and cursorsEqual().
const isRngCall = (e) => typeof e === 'string' && /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(/.test(e);
const normalizeRng = (e) => e.replace(/\s*@\s.*$/, '').replace(/^\d+\s+/, '').trim();
function preDecode(s) {
    return String(s).replace(/Version\s+\d+\.\d+\.\d+[^\n]*/, '<<VERSION_BANNER>>')
        .replace(/^\d{2}:\d{2}:\d{2}\.$/gm, '<time>.');
}
function cursorsEqual(c, j) {
    if (!Array.isArray(c)) return true;
    if (!Array.isArray(j)) return false;
    return c[0] === j[0] && c[1] === j[1] && c[2] === j[2];
}

/**
 * Counts from a recording and runJsSession()'s output (scripts/diff-fresh.mjs).
 * Valid only when that replay raised no error: runJsSession() uses
 * runSegmentStrict(), which loses a crashed segment's output and skips the
 * segments after it, while the judge's runSegment() keeps both.
 */
export async function countMetrics(recording, js, root) {
    const { decodeScreen, diffCell, ROWS_24, COLS_80 } = await import(pathToFileURL(path.join(root, 'frozen', 'screen-decode.mjs')).href);
    const { normalizeSession } = await import(pathToFileURL(path.join(root, 'frozen', 'session_loader.mjs')).href);
    // Identical strings decode to identical grids, so only differing ones
    // need decoding.
    const visuallyEqual = (a, b) => {
        if (a === b) return true;
        const ga = decodeScreen(preDecode(a)); const gb = decodeScreen(preDecode(b));
        for (let r = 0; r < ROWS_24; r++) for (let c = 0; c < COLS_80; c++) if (diffCell(ga[r][c], gb[r][c])) return false;
        return true;
    };
    const cRng = []; const cScreens = []; const cCursors = []; const cAnimByStep = [];
    for (const seg of normalizeSession(recording).segments) {
        for (const step of seg.steps || []) {
            for (const e of step.rng || []) if (isRngCall(e)) cRng.push(e);
            if (step.screen) {
                cScreens.push(step.screen);
                cCursors.push(Array.isArray(step.cursor) ? step.cursor : null);
            }
            cAnimByStep.push(Array.isArray(step.animation_frames) ? step.animation_frames : []);
        }
    }
    const jsRng = js.rng || []; const jsScreens = js.screens || [];
    const jsCursors = js.cursors || []; const jsAnimByStep = js.animFrames || [];
    let rng = 0;
    for (let i = 0; i < cRng.length; i++) if (normalizeRng(cRng[i] || '') === normalizeRng(jsRng[i] || '')) rng++;
    let screens = 0;
    for (let i = 0; i < cScreens.length; i++) {
        if (visuallyEqual(jsScreens[i] || '', cScreens[i] || '') && cursorsEqual(cCursors[i], jsCursors[i])) screens++;
    }
    let anim = 0; let animTotal = 0;
    const animLimit = Math.min(cAnimByStep.length, cScreens.length);
    for (let i = 0; i < animLimit; i++) {
        const cFrames = cAnimByStep[i] || []; const jFrames = jsAnimByStep[i] || [];
        animTotal += cFrames.length;
        for (let f = 0; f < cFrames.length; f++) {
            const jf = jFrames[f];
            if (jf && visuallyEqual(jf.screen || '', cFrames[f].screen || '')) anim++;
        }
    }
    return {
        rng: { matched: rng, total: cRng.length },
        screens: { matched: screens, total: cScreens.length },
        anim: { matched: anim, total: animTotal },
    };
}

/** Runs the judge itself (ps_test_runner.mjs --worker-session) on one file. */
export function judgeMetrics(recordingPath, root) {
    const child = spawnSync(process.execPath, [path.join(root, 'frozen', 'ps_test_runner.mjs'), `--worker-session=${recordingPath}`], {
        cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024,
    });
    const out = child.stdout || '';
    const i = out.lastIndexOf('__RESULT_ONE__');
    if (child.status !== 0 || i < 0) throw new Error(`judge worker exit ${child.status}: ${(child.stderr || '').slice(-500)}`);
    const m = JSON.parse(out.slice(i + '__RESULT_ONE__'.length).trim()).metrics;
    return { rng: m.rngCalls, screens: m.screens, anim: m.animFrames };
}

/**
 * The judge's counts for `recording` (the parsed file at `recordingPath`, or a
 * host-substituted copy of it when `recordingPath` is null). A replay that
 * raised an error is scored again by the judge's own worker, since the strict
 * replay's output is not what the judge sees.
 */
export async function scoreMetrics({ recording, recordingPath, js, root }) {
    if (!js.error) return countMetrics(recording, js, root);
    if (recordingPath) return { ...judgeMetrics(recordingPath, root), viaJudge: true };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'score-metrics-'));
    try {
        const file = path.join(dir, 'game.session.json');
        fs.writeFileSync(file, JSON.stringify(recording));
        return { ...judgeMetrics(file, root), viaJudge: true };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// node score-metrics.mjs --check <tools-dir> <recording>...  (REPO=<checkout>)
// Replays each recording with <tools-dir>/js-replay.mjs, as a batch replay
// does, and with the judge's own worker, in a scoring workspace made from
// REPO, and exits 1 unless the six counts agree. A replay that used
// host-substituted screens is listed but not compared: the judge sees only
// the recorded file.
if (process.argv[2] === '--check' && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
    const [tools, ...recs] = process.argv.slice(3);
    const repo = process.env.REPO;
    if (!repo || !tools || !recs.length) { console.error('usage: REPO=<checkout> node score-metrics.mjs --check <tools-dir> <recording>...'); process.exit(2); }
    const { createScoringWorkspace, removeScoringWorkspace } = await import(pathToFileURL(path.join(repo, 'scripts', 'scoring-workspace.mjs')).href);
    const root = createScoringWorkspace(path.join(repo, 'sessions'), []);
    const fmt = (m) => `RNG ${m.rng.matched}/${m.rng.total}, Screen ${m.screens.matched}/${m.screens.total}, Anim ${m.anim.matched}/${m.anim.total}`;
    const same = (a, b) => ['rng', 'screens', 'anim'].every((k) => a[k].matched === b[k].matched && a[k].total === b[k].total);
    let bad = 0;
    try {
        for (const rec of recs) {
            const r = spawnSync(process.execPath, [path.join(tools, 'js-replay.mjs'), rec, root], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, env: { ...process.env, REPO: repo } });
            const i = (r.stdout || '').lastIndexOf('__RESULT__');
            const row = i >= 0 ? JSON.parse(r.stdout.slice(i + 10).split('\n')[0]) : null;
            const judge = judgeMetrics(rec, root);
            const name = path.basename(rec);
            if (!row?.metrics) { bad++; console.log(`NO METRICS ${name}: ${row?.metricsError || (r.stderr || '').slice(-300)}`); continue; }
            const tag = `${row.status}${row.metrics.viaJudge ? ', crashed: judge worker' : ''}`;
            if (row.usedSubstitution) { console.log(`substituted ${name} (${tag}): replay ${fmt(row.metrics)}; judge on file ${fmt(judge)}`); continue; }
            const ok = same(row.metrics, judge);
            if (!ok) bad++;
            console.log(`${ok ? 'same' : 'DIFFERENT'} ${name} (${tag}): replay ${fmt(row.metrics)}${ok ? '' : `; judge ${fmt(judge)}`}`);
        }
    } finally {
        removeScoringWorkspace(root);
    }
    console.log(bad ? `${bad} recording(s) differ or lack metrics` : 'all counts equal the judge\'s');
    process.exit(bad ? 1 : 0);
}
