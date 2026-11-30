// Play recordings on the hidden-state oracle (build.sh) and keep C's state
// at every command boundary.
//
//   node tools/cstate/record.mjs <oracle-dir> <out-dir> <file.session.json>...
//
// Each session is re-recorded segment by segment with the kit's recorder
// (tools/synthetic/recorder.mjs loadKitRecorder()), from a private copy of
// the oracle's install directory, with NETHACK_CSTATE naming
// <out-dir>/<session>.seg<i>.jsonl. The oracle must play exactly as the
// recorder did, so every re-recorded step's screen, cursor and PRNG calls
// are compared with the input recording's; <out-dir>/<session>.check.json
// holds the result, and a session whose replay differs is reported, and its
// dumps must not be trusted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isDeepStrictEqual } from 'node:util';
import { loadKitRecorder, withPrivateInstall } from '../synthetic/recorder.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const [oracleDir, outDir, ...files] = process.argv.slice(2);
if (!files.length) {
    console.error('usage: node tools/cstate/record.mjs <oracle-dir> <out-dir> <file.session.json>...');
    process.exit(2);
}
const install = path.resolve(oracleDir, 'install/games/lib/nethackdir');
fs.mkdirSync(outDir, { recursive: true });
const { recordSegment, segmentTimezone } = await loadKitRecorder();

// A recording's dump name: its path from the repository root with each
// directory separator as `~`, since recordings in different directories
// share file names (recordings/bigrm-1.lua/ and bigrm-2.lua/ both hold
// wizloaddes-repeated-random-variants).
const sessionName = (f) => path.relative(REPO, path.resolve(f)).replace(/\.session\.json$/, '').replaceAll(path.sep, '~');

async function recordOne(file) {
    const name = sessionName(file);
    const session = JSON.parse(fs.readFileSync(file, 'utf8'));
    const check = { session: file, segments: [] };
    await withPrivateInstall(async (dir) => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cstate-rec-'));
        try {
            for (const [i, seg] of session.segments.entries()) {
                const dump = path.resolve(outDir, `${name}.seg${i}.jsonl`);
                fs.rmSync(dump, { force: true });
                process.env.NETHACK_CSTATE = dump;
                const steps = await recordSegment({
                    seg, isFirstSegment: i === 0, binary: path.join(dir, 'nethack'),
                    installDir: dir, rngLogPath: path.join(tmp, 'rng.log'),
                    homeDir: path.join(tmp, 'home'), tz: segmentTimezone(seg, 'America/New_York'),
                });
                // The kit's recorder drops a final screen it raced; compare
                // the steps both recordings have.
                const ref = seg.steps ?? [];
                let firstDiff = null;
                const n = Math.min(ref.length, steps.length);
                for (let k = 0; k < n && firstDiff === null; k++) {
                    for (const f of ['screen', 'cursor', 'rng']) {
                        if (!isDeepStrictEqual(ref[k][f] ?? null, steps[k][f] ?? null)) { firstDiff = { step: k, field: f }; break; }
                    }
                }
                check.segments.push({ steps: steps.length, reference: ref.length, firstDiff });
                // CSTATE_KEEP_STEPS=1 keeps the oracle's own recording.
                if (process.env.CSTATE_KEEP_STEPS) {
                    fs.writeFileSync(path.join(outDir, `${name}.seg${i}.steps.json`), JSON.stringify(steps));
                }
            }
        } finally {
            delete process.env.NETHACK_CSTATE;
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    }, install);
    check.same = check.segments.every((s) => s.firstDiff === null && Math.abs(s.steps - s.reference) <= 1);
    fs.writeFileSync(path.join(outDir, `${name}.check.json`), `${JSON.stringify(check)}\n`);
    return check;
}

let bad = 0;
for (const file of files) {
    try {
        const check = await recordOne(file);
        if (!check.same) bad++;
        console.log(`${check.same ? 'same' : 'DIFFERS'} ${file} ${JSON.stringify(check.segments)}`);
    } catch (err) {
        bad++;
        console.log(`ERROR ${file} ${err.message}`);
    }
}
process.exit(bad ? 1 : 0);
