// Process one generated game: record it in C, replay it in JS, and diagnose
// a failure. A scripted game (game.recipe) is recorded by record-session.mjs
// (the kit's recorder) and a bot game (game.bot) by bot/play.mjs, each in its
// own install copy. When C's game ends before it has read every scripted key
// (a death, a save, a quit), the recording keeps the keys C read.
// Usage: node worker.mjs <normalRoot> <diagRoot>   (game JSON on stdin)
// Prints one result JSON line prefixed with __RESULT__.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE, TOOLS, screenText } from './lib.mjs';
import { DEFAULT_TZ_OFFSET, withPrivateInstall } from './recorder.mjs';

const [normalRoot, diagRoot] = process.argv.slice(2);
const RECORD_TIMEOUT_MS = Number(process.env.RECORD_TIMEOUT_MS || 15 * 60 * 1000);
const JS_TIMEOUT_MS = Number(process.env.JS_TIMEOUT_MS || 5 * 60 * 1000);
// The recorder's HOME is a temporary directory under TMPDIR (nh-rec-XXXXXX),
// whose path C prints in the options help; js-replay.mjs substitutes the
// port's path for it, so the recorder and the replay share this TMPDIR.
const TMP = path.join(BASE, 'tmp');

function run(cmd, args, { timeout, input, env = {} } = {}) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        const child = spawn(cmd, args, { env: { ...process.env, TMPDIR: TMP, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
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
const original = game.bot ? game.segments.map((s) => 'x'.repeat(s.keys)) : game.recipe.segments.map((s) => s.moves);
const result = {
    id: game.id, family: game.family, twoSeg: game.twoSeg, character: game.character,
    rcSource: game.rcSource, sources: (game.sources || []).slice(0, 8),
    plannedKeys: original.map((m) => m.length),
};
const attempts = [];
const earlyEnd = [];
let recorded = false; let cError = null;
// JS_ONLY=1 reuses the C recording an earlier run made, so only the JS
// replay reruns (for re-ranking a newer commit against the same games). It
// never records: a game without a recording fails as 'cfail'.
const JS_ONLY = process.env.JS_ONLY === '1';
// SYNTH_PROFILE_DIR, with a coverage recorder (tools/instrumented-recorder
// build.sh coverage) in NETHACK_INSTALL and NETHACK_BINARY, gives each game
// its own C profile, <dir>/<id>-%c%m.profraw: every NetHack process of the
// game counts into that one file (continuous mode, as
// tools/coverage-map/covrun.mjs runs it).
const recordEnv = process.env.SYNTH_PROFILE_DIR
    ? { LLVM_PROFILE_FILE: path.join(path.resolve(process.env.SYNTH_PROFILE_DIR), `${game.id}-%c%m.profraw`) } : {};
// A segment's configfile_path names the recorder's HOME
// (scripts/record-session.mjs), shared by the game's segments. Start the
// game from an empty one, as scripts/record-many.mjs does: only under
// /tmp/nhrc/, where the corpus puts them (scripts/corpus-inputs.test.mjs).
for (const seg of game.bot ? game.segments : game.recipe.segments) {
    const home = typeof seg.configfile_path === 'string' ? path.dirname(seg.configfile_path) : null;
    if (home && !JS_ONLY && !fs.existsSync(recPath)) {
        if (!home.startsWith('/tmp/nhrc/')) throw new Error(`configfile_path ${seg.configfile_path} is not under /tmp/nhrc/`);
        fs.rmSync(home, { recursive: true, force: true });
    }
}
if (JS_ONLY || fs.existsSync(recPath)) {
    if (fs.existsSync(recPath)) recorded = true; else cError = 'no recording from the earlier run (JS_ONLY=1 never records)';
} else if (game.bot) {
    // The bot (bot/play.mjs, or SYNTH_BOT=strong-bot/play.mjs for the
    // strong-bot generator's games) chooses each key from C's screen and
    // makes its own install copy.
    const r = await run(process.execPath, [path.join(TOOLS, process.env.SYNTH_BOT || 'bot/play.mjs'), '-', recPath, '--recipe', recipePath], { timeout: RECORD_TIMEOUT_MS, input: JSON.stringify(game), env: recordEnv });
    const i = r.stdout.lastIndexOf('__BOT__');
    if (i >= 0) result.bot = JSON.parse(r.stdout.slice(i + 7).split('\n')[0]);
    attempts.push({ ms: r.ms, code: r.code, timedOut: r.timedOut, fail: r.code === 0 ? null : (r.stderr || '').slice(-600) });
    if (r.code === 0 && !r.timedOut) recorded = true;
    else { fs.rmSync(recPath, { force: true }); cError = `bot recording failed: ${r.timedOut ? `timeout after ${r.ms}ms` : attempts.at(-1).fail}`; }
} else {
    // A segment without tzOffset is recorded in the fixed zone
    // DEFAULT_TZ_OFFSET (recorder.mjs), and the recording keeps the value.
    const recipe = structuredClone(game.recipe);
    for (const seg of recipe.segments) if (!Number.isInteger(seg.tzOffset)) seg.tzOffset = DEFAULT_TZ_OFFSET;
    fs.writeFileSync(recipePath, JSON.stringify(recipe));
    const r = await withPrivateInstall((dir) => run(process.execPath, [path.join(TOOLS, 'record-session.mjs'), recipePath, recPath],
        { timeout: RECORD_TIMEOUT_MS, env: { NETHACK_INSTALL: dir, NETHACK_BINARY: path.join(dir, 'nethack'), ...recordEnv } }));
    const failLine = (r.stderr.match(/\[fail\][^\n]*/gu) || []).at(-1) || null;
    attempts.push({ ms: r.ms, code: r.code, timedOut: r.timedOut, fail: failLine });
    if (r.code === 0 && !r.timedOut && fs.existsSync(recPath)) {
        recorded = true;
        // The kit's recorder stops at the end of C's game and keeps the
        // planned moves; each input boundary precedes one key read and the
        // final capture follows the last key, so C read steps.length - 1 keys.
        const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
        let truncated = false;
        rec.segments.forEach((seg, si) => {
            const read = seg.steps.length - 1;
            if (read >= seg.moves.length) return;
            const keys = seg.steps.slice(1).map((st) => st.key).join('');
            if (keys !== seg.moves.slice(0, read)) throw new Error(`segment ${si}: recorded step keys are not a prefix of the moves`);
            earlyEnd.push({ segment: si, keysRead: read, keysPlanned: seg.moves.length });
            seg.moves = keys;
            recipe.segments[si].moves = keys;
            truncated = true;
        });
        if (truncated) {
            fs.writeFileSync(recPath, JSON.stringify(rec));
            fs.writeFileSync(recipePath, JSON.stringify(recipe));
        }
    } else {
        fs.rmSync(recPath, { force: true });
        cError = r.timedOut ? `record timeout after ${r.ms}ms` : (failLine || `exit ${r.code} ${r.signal || ''}`);
    }
}
result.recordMs = attempts.reduce((a, x) => a + x.ms, 0);
result.recordAttempts = attempts.length;
result.earlyEnd = earlyEnd.length ? earlyEnd : null;
if (!recorded) {
    result.status = 'cfail';
    result.cError = cError;
    result.attempts = attempts;
} else {
    const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    result.tzOffset = rec.segments.map((sg) => sg.tzOffset ?? null);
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
    result.cBytes = fs.statSync(recPath).size;
}
// SYNTH_C_ONLY=1 records and stops: the row's status is 'recorded', and the
// port is not run (a coverage pass, or recordings scored elsewhere).
if (recorded && process.env.SYNTH_C_ONLY === '1') {
    result.status = 'recorded';
} else if (recorded) {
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
    }
}
result.totalMs = Date.now() - tStart;
process.stdout.write(`__RESULT__${JSON.stringify(result)}\n`);
