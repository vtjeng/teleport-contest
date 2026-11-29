// Closed-loop recorder for the strong bot (bot.mjs): plays one generated
// game (../generators/strong-bot.mjs) in the Phase II recorder, choosing each
// key from the screen C shows at that input boundary, and writes the session.
// Usage: node strong-bot/play.mjs <game.json|-> <out.session.json> [--trace]
// Deterministic for a given game: the bot's choices depend only on its own
// seeded PRNG and on C's screens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RECORDER_BINARY } from '../repo.mjs';
import { DEFAULT_TZ_OFFSET, loadKitRecorder, withPrivateInstall } from '../recorder.mjs';
import { StrongBot, newMemory } from './bot.mjs';

const args = process.argv.slice(2);
const gamePath = args[0]; const outPath = args[1];
const TRACE = args.includes('--trace');
const game = JSON.parse(fs.readFileSync(gamePath === '-' ? 0 : gamePath, 'utf8'));

// The kit's recorder with the bot as its controller (recorder.mjs).
const { recordSegment, segmentTimezone } = await loadKitRecorder();
// The kit writes each key as one byte (Buffer.from(key, 'latin1')); refuse a
// key it could not send that way.
function keyByte(k) {
    if (typeof k !== 'string' || k.length !== 1 || k.codePointAt(0) > 0xff) throw new Error(`unrecordable key ${JSON.stringify(k)}`);
    return Buffer.from(k, 'latin1');
}

function makeRng(seed) {
    let s = seed >>> 0 || 1;
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    return { next, int: (n) => Math.floor(next() * n), range: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (a) => a[Math.floor(next() * a.length)] };
}

// HOME is TMPDIR/nh-rec-XXXXXX/home, as the kit's main() makes it, so
// js-replay.mjs can substitute the port's path for it.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-rec-'));
const rngLogPath = path.join(tmpDir, 'rng.log');
const homeDir = path.join(tmpDir, 'home');
const t0 = Date.now();
const segmentsOut = []; const botStats = [];
try {
  await withPrivateInstall(async (privateInstall) => {
    const binary = process.env.NETHACK_BINARY ? RECORDER_BINARY : path.join(privateInstall, 'nethack');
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
        const bot = new StrongBot({ seg, rng, numpad, mem, keyByte, trace: TRACE });
        const tzOffset = Number.isInteger(seg.tzOffset) ? seg.tzOffset : DEFAULT_TZ_OFFSET;
        // configfile_path, as in bot/play.mjs.
        const home = typeof seg.configfile_path === 'string' ? { configfile_path: seg.configfile_path } : {};
        const inSeg = { seed: seg.seed, datetime: seg.datetime, tzOffset, ...home, nethackrc: seg.nethackrc, moves: '' };
        const result = await recordSegment({
            seg: inSeg, isFirstSegment: i === 0, binary, installDir: privateInstall, rngLogPath, homeDir,
            tz: segmentTimezone(inSeg, 'America/New_York'), controller: bot,
        });
        const st = result.status;
        if (TRACE) fs.writeFileSync(`${outPath}.trace${i}.txt`, bot.trace.join('\n'));
        if (!['budget', 'hard-cap', 'premature-exit'].includes(st)) throw new Error(`segment ${i} ended with status ${st}`);
        const steps = result.steps;
        const moves = result.moves.slice(0, steps.length - 1);
        for (let k = 1; k < steps.length; k++) if (steps[k].key !== moves[k - 1]) throw new Error(`segment ${i} step ${k} key mismatch`);
        for (const ch of moves) keyByte(ch);
        segmentsOut.push({ seed: seg.seed, datetime: seg.datetime, nethackrc: seg.nethackrc, moves, steps, tzOffset, ...home });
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
  });
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
// Streamed: a long game's whole session can exceed V8's string limit.
const fd = fs.openSync(outPath, 'w');
fs.writeSync(fd, '{"version":5,"segments":[');
segmentsOut.forEach((sg, i) => {
    // The kit's field order: seed, datetime, nethackrc, moves, steps, then
    // the segment's other fields (tzOffset, configfile_path).
    const { steps, tzOffset, configfile_path: home, ...head } = sg;
    const h = JSON.stringify(head);
    fs.writeSync(fd, `${i ? ',' : ''}${h.slice(0, -1)},"steps":[`);
    steps.forEach((st, k) => fs.writeSync(fd, `${k ? ',' : ''}${JSON.stringify(st)}`));
    const tail = JSON.stringify({ tzOffset, ...(home === undefined ? {} : { configfile_path: home }) });
    fs.writeSync(fd, `],${tail.slice(1)}`);
});
fs.writeSync(fd, ']}');
fs.closeSync(fd);
// Exit once written; see bot/play.mjs.
process.stdout.write(`__BOT__${JSON.stringify({ ms: Date.now() - t0, segs: botStats })}\n`, () => process.exit(0));
