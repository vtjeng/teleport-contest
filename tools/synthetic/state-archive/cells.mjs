// Replay recordings in the port and list the archive cells each reaches
// (descriptor.mjs), with the earliest point that reaches each.
//
//   node tools/synthetic/state-archive/cells.mjs <out.jsonl> [--every=K] <file.session.json>...
//
// Each recording is replayed through phase2-adapter.mjs segment by segment
// with shared storage, as the judge drives it. At every K-th command
// boundary (default 10), at the first boundary on each new level and at a
// segment's last boundary, the port exports a Livesnap record and the
// record's cells are noted. Only boundaries where the port still plays the
// recording count: from the first step whose PRNG calls differ from the
// recording's (the test tools/cstate/compare.mjs applies), the export
// describes a state C is not in, so the rest of the game is left out and
// `desync` says where it began.
//
// One line per recording: {file, cells: {cell: [seg, k]}, setKeys, desync,
// exports, failures, ms}. [seg, k] is the earliest boundary reaching the
// cell: segment seg after k of its keys. setKeys lists every Livesnap key
// (coverage.mjs naming) a record set away from its default.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { recordCells } from './descriptor.mjs';
import { recordHits } from '../../livesnap-coverage/coverage.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { createSession } = await import(path.join(REPO, 'phase2-adapter.mjs'));
const { launchConfig, memoryStorage } = await import(path.join(REPO, 'scripts/phase2-replay.mjs'));
const { normalizeSession } = await import(path.join(REPO, 'frozen/session_loader.mjs'));
const { game } = await import(path.join(REPO, 'js/gstate.js'));

const args = process.argv.slice(2);
const everyArg = args.find((a) => a.startsWith('--every='));
const EVERY = everyArg ? Number(everyArg.slice(8)) : 10;
const [outFile, ...files] = args.filter((a) => !a.startsWith('--every='));
if (!files.length) {
    console.error('usage: node cells.mjs <out.jsonl> [--every=K] <file.session.json>...');
    process.exit(2);
}

async function cellsOf(file) {
    const started = Date.now();
    const { segments } = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    const storage = memoryStorage();
    const cells = {};
    const setKeys = new Set();
    let desync = null;
    let exports = 0;
    let failures = 0;
    const note = (record, si, k) => {
        exports++;
        for (const c of recordCells(record).cells) if (!cells[c]) cells[c] = [si, k];
        for (const [key, h] of recordHits(record).hits) if (h.set) setKeys.add(key);
    };
    for (const [si, segment] of segments.entries()) {
        if (desync) break;
        let session = null;
        try {
            const opened = await createSession(launchConfig(segment, {}), { storage });
            session = opened.session;
            let obs = opened.observation;
            const keys = [...(segment.moves || '')];
            let commands = 0;
            let level = null;
            let lastExported = -1;
            let lastCommand = -1;
            for (let k = 0; ; k++) {
                const want = (segment.steps?.[k]?.rng ?? []).map((e) => e.replace(/ @ .*$/u, '')).filter((e) => !e.startsWith('~'));
                if (segment.steps?.[k] && JSON.stringify(want) !== JSON.stringify(obs.rng)) { desync = [si, k]; break; }
                if (obs.phase === 'command') {
                    const here = `${game.u?.uz?.dnum}:${game.u?.uz?.dlevel}`;
                    const arrived = level !== here;
                    level = here;
                    lastCommand = k;
                    if (arrived || commands % EVERY === 0) {
                        try { note(await session.exportLivesnap(), si, k); lastExported = k; } catch { failures++; }
                    }
                    commands++;
                }
                if (obs.phase === 'terminal' || k >= keys.length) break;
                obs = await session.step(keys[k]);
            }
            // The segment's last boundary, unless it was exported.
            if (!desync && obs.phase === 'command' && lastCommand !== lastExported) {
                try { note(await session.exportLivesnap(), si, lastCommand); } catch { failures++; }
            }
        } catch (err) {
            failures++;
            console.error(`${file}: ${err.message}`);
        } finally {
            await session?.close();
        }
    }
    return { file, cells, setKeys: [...setKeys], desync, exports, failures, ms: Date.now() - started };
}

for (const file of files) fs.appendFileSync(outFile, `${JSON.stringify(await cellsOf(file))}\n`);
