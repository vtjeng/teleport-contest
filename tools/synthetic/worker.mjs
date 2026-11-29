// Process one generated game: record it in C (truncating to the keys C read
// when C's game ends early), replay it in JS, and diagnose a failure.
// Usage: node worker.mjs <normalRoot> <diagRoot>   (game JSON on stdin)
// Prints one result JSON line prefixed with __RESULT__.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE, screenText } from './lib.mjs';
import { REPO } from './repo.mjs';

const [normalRoot, diagRoot] = process.argv.slice(2);
const TOOLS = path.join(BASE, 'tools');
const RECORD_TIMEOUT_MS = Number(process.env.RECORD_TIMEOUT_MS || 15 * 60 * 1000);
const JS_TIMEOUT_MS = Number(process.env.JS_TIMEOUT_MS || 5 * 60 * 1000);

function run(cmd, args, { timeout, input } = {}) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        const child = spawn(cmd, args, { env: { ...process.env, TMPDIR: path.join(BASE, 'tmp') }, stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = ''; let stderr = ''; let timedOut = false;
        child.stdout.setEncoding('utf8').on('data', (c) => { stdout += c; });
        child.stderr.setEncoding('utf8').on('data', (c) => { stderr += c; if (stderr.length > 200000) stderr = stderr.slice(-100000); });
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
        child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr, timedOut, ms: Date.now() - t0 }); });
        if (input !== undefined) child.stdin.end(input); else child.stdin.end();
    });
}
const parseResult = (stdout) => {
    const i = stdout.lastIndexOf('__RESULT__');
    if (i < 0) return null;
    try { return JSON.parse(stdout.slice(i + 10).split('\n')[0]); } catch { return null; }
};

const game = JSON.parse(fs.readFileSync(0, 'utf8'));
const recipePath = path.join(BASE, 'recipes', `${game.id}.session.json`);
const recPath = path.join(BASE, 'recordings', `${game.id}.session.json`);
const tStart = Date.now();
const recipe = game.bot ? null : structuredClone(game.recipe);
const original = game.bot ? game.segments.map((s) => 'x'.repeat(s.keys)) : game.recipe.segments.map((s) => s.moves);
const result = {
    id: game.id, family: game.family, twoSeg: game.twoSeg, character: game.character,
    rcSource: game.rcSource, sources: game.sources.slice(0, 8),
    plannedKeys: original.map((m) => m.length),
};
const attempts = [];
const earlyEnd = [];
let recorded = false; let cError = null;
// JS_ONLY=1 reuses the C recording an earlier run made, so only the JS
// replay reruns (for re-ranking a newer commit against the same games). It
// never records: a game without a recording fails as 'cfail', so a gate run
// cannot make a recording with whatever recorder REPO holds.
const JS_ONLY_ENV = process.env.JS_ONLY === '1';
let JS_ONLY = JS_ONLY_ENV;
// Batch 5: closed-loop games are recorded by bot/play.mjs, which chooses each
// key from C's screen; the JavaScript side then replays that recording.
if (game.bot && !JS_ONLY_ENV && !fs.existsSync(recPath)) {
    const r = await run(process.execPath, [path.join(TOOLS, 'bot/play.mjs'), '-', recPath, '--recipe', recipePath], { timeout: RECORD_TIMEOUT_MS, input: JSON.stringify(game) });
    const i = r.stdout.lastIndexOf('__BOT__');
    if (i >= 0) result.bot = JSON.parse(r.stdout.slice(i + 7).split('\n')[0]);
    attempts.push({ ms: r.ms, code: r.code, timedOut: r.timedOut, fail: r.code === 0 ? null : (r.stderr || '').slice(-600), staged: true });
    if (r.code !== 0 || r.timedOut) { try { fs.rmSync(recPath, { force: true }); } catch {} }
}
if (game.bot) JS_ONLY = true;
if (JS_ONLY) {
    if (fs.existsSync(recPath)) recorded = true; else cError = attempts.length ? `bot recording failed: ${attempts.at(-1)?.fail || 'timeout'}` : 'no recording from the earlier run (JS_ONLY=1 never records)';
}
for (let attempt = 0; !JS_ONLY && attempt < 6; attempt++) {
    fs.writeFileSync(recipePath, JSON.stringify(recipe));
    // PRIVATE_INSTALL=<dir> copies that recorder install for this recording
    // alone, so parallel workers never share lock, record or save files. (The
    // first batch got the same isolation from record-session.mjs's staging of
    // over-long install paths.)
    let privateInstall = null;
    if (process.env.PRIVATE_INSTALL) {
        privateInstall = fs.mkdtempSync(path.join(BASE, 'tmp', 'inst-'));
        fs.cpSync(process.env.PRIVATE_INSTALL, privateInstall, { recursive: true });
        process.env.NETHACK_INSTALL = privateInstall;
        process.env.NETHACK_BINARY = path.join(privateInstall, 'nethack');
    }
    const r = await run(process.execPath, [path.join(REPO, 'scripts', 'record-session.mjs'), recipePath, recPath], { timeout: RECORD_TIMEOUT_MS });
    if (privateInstall) fs.rmSync(privateInstall, { recursive: true, force: true });
    const failLine = (r.stderr.match(/\[fail\][^\n]*/gu) || []).at(-1) || null;
    attempts.push({ ms: r.ms, code: r.code, timedOut: r.timedOut, fail: failLine, staged: /recording from a copy at/u.test(r.stderr) || Boolean(privateInstall) });
    if (r.code === 0 && !r.timedOut) { recorded = true; break; }
    const segs = [...r.stderr.matchAll(/\[seg (\d+)\/(\d+)\]/gu)];
    const segIdx = segs.length ? Number(segs.at(-1)[1]) - 1 : 0;
    const m = failLine && failLine.match(/got (\d+), expected (\d+) \(exit code 0\)/u);
    // C's game ended (death, save, quit) before reading every key. Each
    // input marker precedes one key read, and end.c nh_terminate() captures a
    // final boundary after the last key, so C read got-1 keys.
    if (m && !r.timedOut && !earlyEnd.some((e) => e.segment === segIdx)) {
        const got = Number(m[1]);
        const seg = recipe.segments[segIdx];
        earlyEnd.push({ segment: segIdx, keysRead: got - 1, keysPlanned: seg.moves.length });
        seg.moves = seg.moves.slice(0, got - 1);
        continue;
    }
    cError = r.timedOut ? `record timeout after ${r.ms}ms` : (failLine || `exit ${r.code} ${r.signal || ''}`);
    break;
}
result.recordMs = attempts.reduce((a, x) => a + x.ms, 0);
result.recordAttempts = attempts.length;
result.stagedInstall = attempts.every((a) => a.staged);
result.earlyEnd = earlyEnd.length ? earlyEnd : null;
if (!recorded) {
    result.status = 'cfail';
    result.cError = cError;
    result.attempts = attempts;
} else {
    const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    result.recorderIsDst = rec.segments[0].recorderIsDst;
    result.cSteps = rec.segments.map((s) => s.steps.length);
    result.cKeys = rec.segments.map((s) => s.moves.length);
    // Final screen of each segment, and how the segment ended.
    result.cEnd = rec.segments.map((s) => {
        const t = screenText(s.steps.at(-1).screen).map((l) => l.trim()).filter(Boolean);
        const all = t.join('\n');
        const how = /Be seeing you/u.test(all) ? 'save'
            : /Goodbye|top ten|Points\s+Name|You die|Do you want your possessions|killed by|score list/u.test(all) ? 'gameover' : 'live';
        return { how, top: (t[0] || '').slice(0, 80) };
    });
    for (const e of earlyEnd) e.how = result.cEnd[e.segment]?.how ?? null;
    const early = rec.segments.slice(0, 3).flatMap((s) => s.steps.slice(0, 3)).map((st) => screenText(st.screen).join('\n')).join('\n');
    result.cfgError = /nh-rec-|Unknown option|bad option|config file error|error.{0,40}line [0-9]/iu.test(early) || null;
    const js = await run(process.execPath, [path.join(TOOLS, 'js-replay.mjs'), recPath, normalRoot], { timeout: JS_TIMEOUT_MS });
    result.jsWallMs = js.ms;
    const jr = parseResult(js.stdout);
    if (!jr) {
        result.status = js.timedOut ? 'jsTimeout' : 'jsRunnerError';
        result.jsRunnerError = js.timedOut ? `timeout after ${js.ms}ms` : (js.stderr || '').slice(-2000);
    } else {
        result.jsMs = jr.jsMs;
        result.hostAffected = jr.hostAffected;
        result.hostKinds = jr.hostKinds;
        result.blankFinalScreen = jr.blankFinalScreen || null;
        result.usedSubstitution = jr.usedSubstitution;
        result.lengths = jr.lengths;
        result.first = jr.first;
        result.jsError = jr.jsError;
        result.status = jr.status;
        result.metrics = jr.metrics ?? null;
        if (jr.metricsError) result.metricsError = jr.metricsError;
        if (jr.status === 'fail') {
            const target = jr.first?.kind === 'rng' && jr.first.jsEntry != null ? jr.first.rngIndex : -1;
            const dg = await run(process.execPath, [path.join(TOOLS, 'js-diag.mjs'), recPath, diagRoot, String(target)], { timeout: JS_TIMEOUT_MS });
            result.diagMs = dg.ms;
            const d = parseResult(dg.stdout);
            if (d) {
                result.refusal = d.boundaries[0] || null;
                result.crash = d.crash;
                result.jsRngHit = d.rngHit;
                result.unported = d.unported.slice(0, 20);
            } else {
                result.diagError = dg.timedOut ? 'timeout' : (dg.stderr || '').slice(-1000);
            }
            const f = jr.first;
            const ranOut = !f || (f.kind === 'rng' && f.jsEntry == null)
                || (f.kind === 'screen' && f.cellKind === 'js-missing')
                || (f.kind === 'cursor' && f.jsCursor == null);
            if (ranOut && (result.crash || jr.jsError)) result.status = 'crash';
            else if (ranOut && result.refusal) result.status = 'refusal';
            else result.status = 'fail';
            result.failKind = result.status === 'fail' ? (f?.kind || 'unknown') : null;
            result.report = jr.report;
        }
        // CENSUS=1 (run.mjs instruments normalRoot): the union of
        // note_unported() labels over all segments of the normal replay, for
        // every status, and the subset reached on the live game rather than
        // only on a planning clone (unportedLive). The diagnostic replay's last-segment list moves to
        // diagUnported. Status classification above is unchanged.
        if (process.env.CENSUS === '1') {
            if (result.unported) result.diagUnported = result.unported;
            result.unported = jr.unported ?? null;
            result.unportedLive = jr.unportedLive ?? null;
            if (jr.stackCheck) result.stackCheck = jr.stackCheck;
            result.censusBoundaries = jr.boundaries ?? null;
            result.noteSites = jr.noteSites ?? null;
            result.refusalsMade = jr.refusalsMade ?? null;
        }
    }
}
result.totalMs = Date.now() - tStart;
process.stdout.write(`__RESULT__${JSON.stringify(result)}\n`);
