// Closed-loop recorder for bot2: plays one generated game in the patched C
// recorder, choosing each key from the screen C shows at that input boundary
// (bot2.mjs), and writes the session.
// Usage: REPO=<worktree> node botrec2.mjs <game.json|-> <out.session.json> [--trace]
// Deterministic for a given game: the bot's choices depend only on its own
// seeded PRNG and on C's screens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Bot2, newMemory } from './bot2.mjs';

if (!process.env.REPO) throw new Error('set REPO to the repository worktree under test');
const REPO = path.resolve(process.env.REPO);
const args = process.argv.slice(2);
const gamePath = args[0]; const outPath = args[1];
const TRACE = args.includes('--trace');
const game = JSON.parse(fs.readFileSync(gamePath === '-' ? 0 : gamePath, 'utf8'));

const MAIN = '/home/vtjeng/development/vtjeng/teleport-contest';
const binary = process.env.NETHACK_BINARY || path.join(MAIN, 'nethack-c/recorder/install/games/lib/nethackdir/nethack');
const installSrc = process.env.NETHACK_INSTALL || path.join(MAIN, 'nethack-c/recorder/install/games/lib/nethackdir');
const { JUDGE_RECORDER_IS_DST } = await import(pathToFileURL(path.join(REPO, 'js', 'calendar.js')).href);
// The worktree's recorder and its keyByte(): one byte per key, as the
// judge's sessions give it.
const { recordSegment, copyInstall, installDirTooLong, keyByte } = await import(pathToFileURL(path.join(REPO, 'scripts', 'record-session.mjs')).href);

function makeRng(seed) {
    let s = seed >>> 0 || 1;
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    return { next, int: (n) => Math.floor(next() * n), range: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (a) => a[Math.floor(next() * a.length)] };
}

const tmpDir = fs.mkdtempSync(path.join(path.resolve(process.env.TMPDIR || os.tmpdir()), 'nh-b2-'));
const rngLogPath = path.join(tmpDir, 'rng.log');
const homeDir = path.join(tmpDir, 'home');
const privateInstall = path.join(tmpDir, 'install');
if (installDirTooLong(privateInstall)) throw new Error(`install path too long: ${privateInstall}`);
const t0 = Date.now();
const segmentsOut = []; const botStats = [];
try {
    await copyInstall(installSrc, privateInstall);
    const rng = makeRng(game.botSeed >>> 0);
    let mem = newMemory();
    for (let i = 0; i < game.segments.length; i++) {
        const seg = game.segments[i];
        if (i > 0 && !seg.seed) Object.assign(seg, { seed: 1 + rng.int(0x7fffffff) });
        const numpad = /number_pad:[12]/u.test(seg.nethackrc);
        if (seg.continued) { const bytes = mem.bytes; mem = newMemory(); mem.bytes = bytes; }
        // A game whose recording reached the size cap (bot2 stops at
        // mem.byteCap) records no further segments.
        if (mem.capped) break;
        const bot = new Bot2({ seg, rng, numpad, mem, keyByte, trace: TRACE });
        const inSeg = { seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves: '' };
        const result = await recordSegment({
            seg: inSeg, isFirstSegment: i === 0, binary, installDir: privateInstall, rngLogPath, homeDir,
            tz: 'America/New_York', controller: bot, onReceipt: async () => {},
        });
        if (!result.promptResult) throw new Error('record-session.mjs does not accept a controller');
        const st = result.promptResult.status;
        if (TRACE) fs.writeFileSync(`${outPath}.trace${i}.txt`, bot.trace.join('\n'));
        if (!['budget', 'hard-cap', 'premature-exit'].includes(st)) throw new Error(`segment ${i} ended with status ${st}: ${result.promptResult?.command?.error || ''}`);
        const steps = result.steps;
        const moves = result.moves.slice(0, steps.length - 1);
        for (let k = 1; k < steps.length; k++) if (steps[k].key !== moves[k - 1]) throw new Error(`segment ${i} step ${k} key mismatch`);
        for (const ch of moves) keyByte(ch);
        segmentsOut.push({ seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves, recorderIsDst: JUDGE_RECORDER_IS_DST, steps });
        botStats.push({ status: st, keys: moves.length, died: st === 'premature-exit' && !bot.saving, ...bot.stats });
        // A game that ended (death) well before its budget continues as a
        // new game in a further segment, as a player starting over would.
        const left = seg.keys - moves.length;
        if (game.continueOnDeath && st === 'premature-exit' && !bot.saving && left > 300 && game.segments.length < (game.maxSegments ?? 4) && i === game.segments.length - 1) {
            const d = seg.datetime;
            const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14)) + (600 + rng.int(3 * 86400)) * 1000);
            const p2 = (n) => String(n).padStart(2, '0');
            const dt = `${t.getUTCFullYear()}${p2(t.getUTCMonth() + 1)}${p2(t.getUTCDate())}${p2(t.getUTCHours())}${p2(t.getUTCMinutes())}${p2(t.getUTCSeconds())}`;
            game.segments.push({ ...seg, seed: 0, datetime: dt, keys: left, end: 'stop', continued: true });
        } else if (st === 'premature-exit' && !bot.saving && i < game.segments.length - 1) {
            // A death before a planned save: later planned segments start new games.
            game.segments[i + 1].continued = true;
        }
    }
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
// Streamed: a long game's whole session can exceed V8's string limit.
const fd = fs.openSync(outPath, 'w');
fs.writeSync(fd, '{"version":5,"segments":[');
segmentsOut.forEach((sg, i) => {
    const { steps, ...head } = sg;
    const h = JSON.stringify(head);
    fs.writeSync(fd, `${i ? ',' : ''}${h.slice(0, -1)},"steps":[`);
    steps.forEach((st, k) => fs.writeSync(fd, `${k ? ',' : ''}${JSON.stringify(st)}`));
    fs.writeSync(fd, ']}');
});
fs.writeSync(fd, ']}');
fs.closeSync(fd);
process.stdout.write(`__BOT__${JSON.stringify({ ms: Date.now() - t0, segs: botStats })}\n`);
