// Resynchronise the port to C's dumped state (resync-overlay.mjs) while it
// replays a recording, and report how the port plays on from there.
//
//   node tools/cstate/resync.mjs [options] <dump-dir> <out.jsonl> <file.session.json>...
//
// <dump-dir> holds the oracle's dumps (record.mjs: <session>.seg<i>.jsonl).
// Each segment is replayed through phase2-adapter.mjs with the recorded
// keys. At every chosen command boundary where both C and the port wait for
// a command, C's state is written over the port's (overlay()), and every
// observation after it is compared with the recording's step: the PRNG
// calls (display calls and caller annotations removed, as compare.mjs does)
// and the screen (phase2-replay.mjs's strict comparison), counted apart.
//
// Options:
//   --every=N     resync at every N-th C boundary (default 1);
//   --scrub       reset each in-scope entity to its allocator's zero state
//                 before writing C's, so nothing the port held survives
//                 unless the dump supplies it;
//   --negative=K  a control: `rng` perturbs the core PRNG at each resync
//                 point and leaves it out of the overlay; `entities` (with
//                 --scrub) leaves the scrubbed monsters and objects unwritten;
//   --check       after each overlay, compare the port's state with C's
//                 (compare-value.mjs) over the overlay's sections and count
//                 the differences that remain.
//
// One JSON line per session: steps compared after a resync, mismatching
// steps (rng, screen), the first mismatches with their resync point, the
// overlay's reports and the self-check's paths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSession } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import { launchConfig, memoryStorage, phase2Cells, recordedCursor, strictScreensEqual } from '../../scripts/phase2-replay.mjs';
import { normalizeSession } from '../../frozen/session_loader.mjs';
import { jsSections, cSections } from './js-state.mjs';
import { compareValue } from './compare-value.mjs';
import { ignored } from './ignore.mjs';
import { overlay, SCOPES } from './resync-overlay.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const opts = { every: 1, scrub: false, negative: null, check: false };
const args = [];
for (const a of process.argv.slice(2)) {
    const m = /^--([\w-]+)(?:=(.*))?$/u.exec(a);
    if (!m) args.push(a);
    else if (m[1] === 'every') opts.every = Number(m[2]);
    else if (m[1] === 'negative') opts.negative = m[2];
    else if (m[1] in opts) opts[m[1]] = true;
    else throw new Error(`unknown option ${a}`);
}
const [dumpDir, outFile, ...files] = args;
if (!files.length) {
    console.error('usage: node tools/cstate/resync.mjs [options] <dump-dir> <out.jsonl> <file.session.json>...');
    process.exit(2);
}

const sessionName = (f) => path.relative(REPO, path.resolve(f)).replace(/\.session\.json$/u, '').replaceAll(path.sep, '~');

// step -> the dump's sections at that boundary, every section carried
// forward from earlier lines.
function readDump(file) {
    if (!fs.existsSync(file)) return null;
    const byStep = new Map();
    const current = {};
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line) continue;
        let l;
        try { l = JSON.parse(line); } catch { break; }
        if (l.cstate || l.savelev !== undefined) continue;
        Object.assign(current, l.sections);
        byStep.set(l.step, { ...current });
    }
    return byStep;
}

const recordedRng = (step) => (step?.rng ?? []).map((e) => e.replace(/ @ .*$/u, '')).filter((e) => !e.startsWith('~'));

// The sections the overlay writes, for the self-check.
const CHECKED = ['monsters', 'objects', 'piles', 'mongrid', 'u', 'youmonst', 'rng'];
const MISC_REFS = /^misc\.(uball|uchain|uwep|uswapwep|uquiver|uarm|uarmc|uarmh|uarms|uarmg|uarmf|uarmu|uamul|uleft|uright|ublindf)$/u;

function selfCheck(C) {
    const js = jsSections(game);
    const diffs = [];
    for (const sec of CHECKED) if (C[sec] !== undefined) compareValue(cSections(sec, C[sec]), js[sec], sec, diffs, js._ctx);
    const misc = [];
    compareValue(C.misc, js.misc, 'misc', misc, js._ctx);
    diffs.push(...misc.filter((d) => MISC_REFS.test(d.path)));
    return diffs.filter((d) => !ignored(d.path, d.c, d.js) && d.kind !== 'js-undefined'
        && !(d.path === 'u.bglyph' || d.path === 'u.cglyph'));
}

async function replay(file) {
    const name = sessionName(file);
    const { segments } = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    const storage = memoryStorage();
    const info = { session: name, resyncs: 0, cBoundaries: 0, notAtCommand: 0, stepsAfter: 0, rngBad: 0, screenBad: 0,
        firstBad: [], created: 0, dropped: 0, unresolved: 0, checkPaths: {}, errors: [] };
    for (const [si, segment] of segments.entries()) {
        const dump = readDump(path.join(dumpDir, `${name}.seg${si}.jsonl`));
        if (!dump) { info.errors.push(`${si}: no dump`); continue; }
        let session = null;
        let lastResync = null;
        let nC = 0;
        try {
            const opened = await createSession(launchConfig(segment, {}), { storage });
            session = opened.session;
            let obs = opened.observation;
            const keys = [...(segment.moves || '')];
            for (let k = 0; ; k++) {
                const step = segment.steps?.[k];
                // Compare observation k with recorded step k once a resync
                // has happened in this segment.
                if (lastResync !== null && step && k > lastResync) {
                    info.stepsAfter++;
                    const rngOk = JSON.stringify(recordedRng(step)) === JSON.stringify(obs.rng);
                    const want = { cells: phase2Cells(step.screen), cursor: recordedCursor(step) ?? { row: 0, col: 0, visible: true } };
                    const screenOk = strictScreensEqual(obs.screen, want);
                    if (!rngOk) info.rngBad++;
                    if (!screenOk) info.screenBad++;
                    if ((!rngOk || !screenOk) && info.firstBad.length < 5) {
                        let detail = '';
                        if (!rngOk) {
                            const w = recordedRng(step);
                            const i = w.findIndex((e, n) => e !== obs.rng[n]);
                            const at = i < 0 ? Math.min(w.length, obs.rng.length) : i;
                            detail = `rng call ${at}/${w.length}: ${obs.rng[at]} != ${w[at]}`;
                        } else {
                            const row = want.cells.findIndex((r, y) => JSON.stringify(r) !== JSON.stringify(obs.screen.cells[y]));
                            detail = row < 0 ? `cursor ${JSON.stringify(obs.screen.cursor)} != ${JSON.stringify(want.cursor)}`
                                : `row ${row}: |${obs.screen.cells[row].map((c) => c.ch).join('')}| != |${want.cells[row].map((c) => c.ch).join('')}|`;
                        }
                        info.firstBad.push({ segment: si, step: k, resyncAt: lastResync, detail });
                    }
                }
                const C = dump.get(k);
                if (C) {
                    info.cBoundaries++;
                    if (obs.phase !== 'command') info.notAtCommand++;
                    else if (nC++ % opts.every === 0) {
                        if (opts.negative === 'rng') {
                            // Perturb the core stream as a control: one
                            // word of its pending results.
                            game.coreCtx.r[0] ^= 1n;
                            game.coreCtx.n = Math.max(game.coreCtx.n, 1);
                        }
                        const rep = overlay(game, C, { scrub: opts.scrub, scopes: SCOPES.core,
                            skipRng: opts.negative === 'rng', skipEntityWrite: opts.negative === 'entities' });
                        info.resyncs++;
                        info.created += rep.created.length;
                        info.dropped += rep.dropped.length;
                        info.unresolved += rep.unresolved.length;
                        if (opts.check) {
                            for (const d of selfCheck(C)) {
                                const p = info.checkPaths[d.path] ??= { n: 0, example: `${si}:${k} ${d.at} C ${d.c} JS ${d.js}` };
                                p.n++;
                            }
                        }
                        lastResync = k;
                    }
                }
                if (obs.phase === 'terminal' || k >= keys.length) break;
                obs = await session.step(keys[k]);
            }
            if (session.segmentError) info.errors.push(`${si}: ${session.segmentError.stack?.split('\n').slice(0, 3).join(' | ')}`);
        } catch (err) {
            info.errors.push(`${si}: ${err.stack ?? err}`);
        } finally {
            await session?.close();
        }
    }
    return info;
}

const out = fs.openSync(outFile, 'w');
for (const file of files) {
    const t0 = Date.now();
    const info = await replay(file);
    info.ms = Date.now() - t0;
    fs.writeSync(out, `${JSON.stringify(info)}\n`);
    console.error(`${info.session}: ${info.resyncs} resyncs, ${info.stepsAfter} steps after, rng bad ${info.rngBad}, screen bad ${info.screenBad}`
        + `${info.errors.length ? `, errors: ${info.errors.join('; ').slice(0, 300)}` : ''}`
        + `${Object.keys(info.checkPaths).length ? `, check paths ${Object.keys(info.checkPaths).length}` : ''} (${info.ms} ms)`);
    for (const b of info.firstBad.slice(0, 2)) console.error(`  ${b.segment}:${b.step} (resync ${b.resyncAt}) ${b.detail}`);
}
fs.closeSync(out);
