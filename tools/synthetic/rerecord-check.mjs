// Re-record recordings from their own keys, each in a private install copy,
// and compare the result byte for byte. A bot recording (bot/play.mjs) must
// equal the scripted recording of the keys the bot sent; a scripted
// recording must equal itself re-recorded. Several run at once (--jobs), so
// the check also shows that parallel recordings do not disturb each other.
// The recorder is record-session.mjs here (the kit's, as recorder.mjs edits
// it); --verbatim uses the kit's scripts/record-session.mjs unchanged, which
// drops the final capture of a game that exits whenever it loses the race
// recorder.mjs describes.
// Usage, from the batch directory:
//   node rerecord-check.mjs [--jobs 4] [--verbatim] <recording.session.json>...
// Prints one line per recording and exits 1 when any differs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE, TOOLS } from './lib.mjs';
import { KIT_RECORDER, withPrivateInstall } from './recorder.mjs';

const argv = process.argv.slice(2);
const ji = argv.indexOf('--jobs');
const JOBS = ji >= 0 ? Number(argv.splice(ji, 2)[1]) : 4;
const vi = argv.indexOf('--verbatim');
if (vi >= 0) argv.splice(vi, 1);
const RECORDER = vi >= 0 ? KIT_RECORDER : path.join(TOOLS, 'record-session.mjs');
const files = argv;
if (!files.length) { console.error('usage: node rerecord-check.mjs [--jobs 4] <recording.session.json>...'); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rerecord-check-'));
// C prints the config file's path, under the recorder's HOME in TMPDIR, in
// its rc-error summary and the options help. Run from the batch directory
// (or set SYNTH_DIR) so the recorder uses the batch's tmp/, as worker.mjs
// does when it records.
const TMP = path.join(BASE, 'tmp');
fs.mkdirSync(TMP, { recursive: true });

function recordWithKit(recipe, out) {
    return withPrivateInstall((dir) => new Promise((resolve) => {
        const child = spawn(process.execPath, [RECORDER, recipe, out], {
            env: { ...process.env, TMPDIR: TMP, NETHACK_INSTALL: dir, NETHACK_BINARY: path.join(dir, 'nethack') },
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let err = '';
        child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
        child.on('close', (code) => resolve({ code, err }));
    }));
}

// The recorder's HOME is a new temporary directory, TMPDIR/nh-rec-XXXXXX/home
// (scripts/record-session.mjs main()), and C prints the config file's path
// in its rc-error summary and the options help, so two recordings of such a
// game differ in those six characters and nowhere else.
const withoutHome = (text) => text.replace(/nh-rec-([A-Za-z0-9]{1,6})/gu, (m, id) => `nh-rec-${'X'.repeat(id.length)}`);

let bad = 0; let next = 0;
async function lane() {
    while (next < files.length) {
        const file = files[next++];
        const name = path.basename(file);
        const original = fs.readFileSync(file, 'utf8');
        const rec = JSON.parse(original);
        const recipe = { ...rec, segments: rec.segments.map(({ steps, ...rest }) => rest) };
        const recipePath = path.join(work, `${name}.recipe.json`);
        const outPath = path.join(work, name);
        fs.writeFileSync(recipePath, JSON.stringify(recipe));
        const r = await recordWithKit(recipePath, outPath);
        let verdict;
        if (r.code !== 0 || !fs.existsSync(outPath)) verdict = `KIT FAILED (exit ${r.code}): ${r.err.split('\n').filter(Boolean).at(-1) || ''}`;
        else if (fs.readFileSync(outPath, 'utf8') === original) verdict = 'same';
        else if (withoutHome(fs.readFileSync(outPath, 'utf8')) === withoutHome(original)) verdict = 'same apart from the temporary HOME';
        else {
            const again = JSON.parse(fs.readFileSync(outPath, 'utf8'));
            const where = [];
            rec.segments.forEach((seg, i) => {
                const other = again.segments[i];
                if (!other) { where.push(`segment ${i} missing`); return; }
                if (other.steps.length !== seg.steps.length) where.push(`segment ${i}: ${seg.steps.length} steps, kit ${other.steps.length}`);
                const k = seg.steps.findIndex((st, j) => JSON.stringify(st) !== JSON.stringify(other.steps[j]));
                if (k >= 0) where.push(`segment ${i}: first differing step ${k}`);
            });
            verdict = `DIFFERENT ${where.join('; ') || '(field order or top-level fields)'}`;
        }
        if (!verdict.startsWith('same')) bad++;
        console.log(`${name}: ${verdict}`);
    }
}
try {
    await Promise.all(Array.from({ length: Math.max(1, JOBS) }, lane));
} finally {
    fs.rmSync(work, { recursive: true, force: true });
}
console.log(bad ? `${bad} of ${files.length} differ` : `all ${files.length} equal their re-recording`);
process.exit(bad ? 1 : 0);
