// Resynchronise the port to C's dumped state (resync-overlay.mjs) while it
// replays a recording, and report how the port plays on from there.
//
//   node tools/cstate/resync.mjs [options] <dump-dir> <out.jsonl> <file.session.json>...
//
// <dump-dir> holds the oracle's dumps (record.mjs: <session>.seg<i>.jsonl).
// Each segment is replayed through phase2-adapter.mjs with the recorded
// keys. Every observation after a resync is compared with the recording's
// step: the PRNG calls (display calls and caller annotations removed, as
// compare.mjs does) and the screen (phase2-replay.mjs's strict
// comparison), counted apart. Two modes:
//
// In place (default): at every --every-th C boundary where the port also
// waits for a command, C's state is written over the port's, and play goes
// on. With --scrub each monster and object is first reset to its
// allocator's zero state, so nothing the port held survives unless the dump
// supplies it: on a recording the port already matches, a later mismatch is
// state the overlay misses.
//
// Skip (--skip=G): the port is stopped at boundary j and never given the
// keys of the next G commands; C's state at boundary k (G boundaries later)
// is written over the port's state at j, the game goes through a Livesnap
// export and import (which rebuilds the vision, display and every derived
// table), with the recording's screen at k in place of the port's, and
// plays on from k for --window steps. Everything that changed between j
// and k must come from C's dump. Each window also has a baseline: the
// port's own export at k imported and played the same steps, which shows
// what the export and import alone lose. Windows whose j and k are on
// different levels are counted and skipped (no departed-level converter).
//
// Options:
//   --scope=core|wide  what the overlay writes (resync-overlay.mjs SCOPES;
//                 default core in place, wide with --skip);
//   --every=N     in place: resync at every N-th C boundary (default 1);
//   --scrub       in place: reset each entity before writing C's;
//   --negative=K  a control: `rng` perturbs the core PRNG at each resync
//                 point and leaves it out of the overlay; `entities` (with
//                 --scrub) leaves the scrubbed monsters and objects unwritten;
//   --check       after each overlay (and, with --skip, after the import),
//                 compare the port's state with C's over every section
//                 (compare-value.mjs) and count the paths that differ;
//   --precheck    in place: before each overlay, compare the port's own
//                 state with C's (as --check does) and record where it
//                 differs, a divergence the screen has not shown yet;
//   --recover     in place: where the port has diverged, import the
//                 port's export from its last resync, write C's state over
//                 it, show C's screen as --skip does, and play on from the
//                 new session. The recovery
//                 runs at the next C boundary after any step that
//                 mismatched, and after the port's game ended early (the
//                 port can also be off the command loop at a boundary it
//                 matches: those are only counted);
//   --recover-at=S:K,...  also recover at these segment:boundary points, a
//                 control: on a port that matches, any later mismatch
//                 there is the recovery's own artefact (only where the
//                 port waits for a command);
//   --skip=G, --window=W (default 20), --windows=N per segment (default 12);
//   --no-reoverlay  with --skip, do not write C's state again after the
//                 import (overlayAfterImport()), to see what the import loses.
//
// One JSON line per session.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSession, importLivesnap } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import * as X from '../../js/livesnap.js';
import { launchConfig, memoryStorage, phase2Cells, recordedCursor, strictScreensEqual } from '../../scripts/phase2-replay.mjs';
import { normalizeSession } from '../../frozen/session_loader.mjs';
import { jsSections, cSections } from './js-state.mjs';
import { compareValue } from './compare-value.mjs';
import { ignored } from './ignore.mjs';
import { overlay, SCOPES } from './resync-overlay.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const opts = { every: 1, precheck: false, recover: false, 'recover-at': '', 'no-reoverlay': false, scrub: false, negative: null, check: false, skip: 0, window: 20, windows: 12, scope: null, without: '' };
const args = [];
for (const a of process.argv.slice(2)) {
    const m = /^--([\w-]+)(?:=(.*))?$/u.exec(a);
    if (!m) args.push(a);
    else if (['every', 'skip', 'window', 'windows'].includes(m[1])) opts[m[1]] = Number(m[2]);
    else if (['negative', 'scope', 'without', 'recover-at'].includes(m[1])) opts[m[1]] = m[2];
    else if (m[1] in opts) opts[m[1]] = true;
    else throw new Error(`unknown option ${a}`);
}
opts.scope ??= opts.skip ? 'wide' : 'core';
const [dumpDir, outFile, ...files] = args;
if (!files.length) {
    console.error('usage: node tools/cstate/resync.mjs [options] <dump-dir> <out.jsonl> <file.session.json>...');
    process.exit(2);
}

const sessionName = (f) => path.relative(REPO, path.resolve(f)).replace(/\.session\.json$/u, '').replaceAll(path.sep, '~');

// step -> the dump's sections at that boundary, every section carried
// forward from earlier lines; `levelChanges` holds the step of each
// savelev() line (the boundary after which the hero is on another level).
function readDump(file) {
    if (!fs.existsSync(file)) return null;
    const byStep = new Map();
    byStep.levelChanges = [];
    const current = {};
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line) continue;
        let l;
        try { l = JSON.parse(line); } catch { break; }
        if (l.cstate) continue;
        if (l.savelev !== undefined) { byStep.levelChanges.push(l.step); continue; }
        Object.assign(current, l.sections);
        byStep.set(l.step, { ...current });
    }
    return byStep;
}

const recordedRng = (step) => (step?.rng ?? []).map((e) => e.replace(/ @ .*$/u, '')).filter((e) => !e.startsWith('~'));
const wantScreen = (step) => ({ cells: phase2Cells(step.screen), cursor: recordedCursor(step) ?? { row: 0, col: 0, visible: true } });

// Observation `obs` against recorded `step`: { rngOk, screenOk, detail }.
function compareStep(obs, step) {
    const want = recordedRng(step);
    const rngOk = JSON.stringify(want) === JSON.stringify(obs.rng);
    const screen = wantScreen(step);
    const screenOk = strictScreensEqual(obs.screen, screen);
    let detail = '';
    if (!rngOk) {
        const i = want.findIndex((e, n) => e !== obs.rng[n]);
        const at = i < 0 ? Math.min(want.length, obs.rng.length) : i;
        detail = `rng call ${at}/${want.length}: ${obs.rng[at]} != ${want[at]}`;
    } else if (!screenOk) {
        const row = screen.cells.findIndex((r, y) => JSON.stringify(r) !== JSON.stringify(obs.screen.cells[y]));
        const col = row < 0 ? -1 : screen.cells[row].findIndex((c, x) => JSON.stringify(c) !== JSON.stringify(obs.screen.cells[row][x]));
        detail = row < 0 ? `cursor ${JSON.stringify(obs.screen.cursor)} != ${JSON.stringify(screen.cursor)}`
            : `row ${row} col ${col} ${JSON.stringify(obs.screen.cells[row][col])} != ${JSON.stringify(screen.cells[row][col])}: `
                + `|${obs.screen.cells[row].map((c) => c.ch).join('')}| != |${screen.cells[row].map((c) => c.ch).join('')}|`;
    }
    return { rngOk, screenOk, detail };
}

// The port's state against C's dump `C`, over `sections` (all of C's by
// default): the paths that still differ (compare.mjs's rules, and the ball
// and chain glyphs the port keeps as the unexplored glyph).
const MISC_REFS = /^misc\.(uball|uchain|uwep|uswapwep|uquiver|uarm|uarmc|uarmh|uarms|uarmg|uarmf|uarmu|uamul|uleft|uright|ublindf)$/u;
const CORE_SECTIONS = ['monsters', 'objects', 'piles', 'mongrid', 'u', 'youmonst', 'rng', 'misc'];
function selfCheck(C, scope) {
    const js = jsSections(game);
    const diffs = [];
    const sections = scope === 'core' ? CORE_SECTIONS : Object.keys(C);
    for (const sec of sections) {
        if (C[sec] === undefined) continue;
        const d = [];
        compareValue(cSections(sec, C[sec]), js[sec], sec, d, js._ctx);
        diffs.push(...(scope === 'core' && sec === 'misc' ? d.filter((x) => MISC_REFS.test(x.path)) : d));
    }
    return diffs.filter((d) => !ignored(d.path, d.c, d.js) && d.kind !== 'js-undefined'
        && d.path !== 'u.bglyph' && d.path !== 'u.cglyph' && d.path !== 'objknow.disco[]');
}
function tallyCheck(info, key, diffs, where) {
    const out = info[key];
    for (const p of new Set(diffs.map((d) => d.path))) {
        const d = diffs.find((x) => x.path === p);
        (out[p] ??= { n: 0, example: `${where} ${d.at} C ${d.c} JS ${d.js}` }).n++;
    }
}
function noteBad(info, si, k, from, r) {
    if (!r.rngOk) info.rngBad++;
    if (!r.screenOk) info.screenBad++;
    if ((!r.rngOk || !r.screenOk) && info.firstBad.length < 50) info.firstBad.push({ segment: si, step: k, from, detail: r.detail });
}

async function replayInPlace(name, segments, info) {
    let storage = memoryStorage();
    for (const [si, segment] of segments.entries()) {
        const dump = readDump(path.join(dumpDir, `${name}.seg${si}.jsonl`));
        if (!dump) { info.errors.push(`${si}: no dump`); continue; }
        let session = null;
        let lastResync = null;
        let nC = 0;
        let saved = null; // --recover: the export after the last resync
        let badSince = false; // a step mismatched since the last resync
        let ended = false; // --recover: the port's game ended before C's
        const config = launchConfig(segment, {});
        const forced = new Set(opts['recover-at'].split(',').filter(Boolean));
        try {
            const opened = await createSession(config, { storage });
            session = opened.session;
            let obs = opened.observation;
            const keys = [...(segment.moves || '')];
            for (let k = 0; ; k++) {
                const step = segment.steps?.[k];
                if (lastResync !== null && step && k > lastResync && !ended) {
                    info.stepsAfter++;
                    const r = compareStep(obs, step);
                    if (!r.rngOk || !r.screenOk) badSince = true;
                    noteBad(info, si, k, lastResync, r);
                }
                const C = dump.get(k);
                if (C) {
                    info.cBoundaries++;
                    // A recovery cannot span a level change: the levels left
                    // in between are C's (savelev), which the overlay does not
                    // write, so it is counted and play goes on in place.
                    const crossesLevel = saved && dump.levelChanges.some((s) => s > saved.k && s <= k);
                    const wanted = opts.recover && saved
                        && (ended || badSince || (forced.has(`${si}:${k}`) && obs.phase === 'command'));
                    if (wanted && crossesLevel) info.recoverBlocked.push({ segment: si, k, from: saved.k });
                    const recover = wanted && !crossesLevel;
                    if (recover) {
                        const why = ended ? 'ended' : badSince ? 'mismatch' : 'forced';
                        const phase = obs.phase;
                        // Recover: the port's export after its last resync,
                        // C's state over it, and C's screen (as --skip does),
                        // so a diverged screen or prompt does not persist.
                        info.recovered++;
                        await session.close();
                        session = null;
                        storage = storageOf(saved.files);
                        const opened = await importLivesnap(JSON.parse(saved.text), config, { storage });
                        overlay(game, C, { scopes: SCOPES.wide, skipParts: opts.without.split(',') });
                        const record = await opened.session.exportLivesnap();
                        await opened.session.close();
                        presentFromC(record, segment.steps[k], C);
                        const imported = await importLivesnap(record, config, { storage });
                        overlayAfterImport(C);
                        session = imported.session;
                        obs = imported.observation;
                        info.recoveries.push({ segment: si, k, from: saved.k, why, phase });
                        lastResync = k;
                        badSince = false;
                        ended = false;
                        saved = { k, text: JSON.stringify(await session.exportLivesnap()), files: storageFiles(storage) };
                    } else if (obs.phase !== 'command' || ended) info.notAtCommand++;
                    else if (nC++ % opts.every === 0) {
                        if (opts.negative === 'rng') {
                            // Perturb the core stream as a control: one
                            // word of its pending results.
                            game.coreCtx.r[0] ^= 1n;
                            game.coreCtx.n = Math.max(game.coreCtx.n, 1);
                        }
                        if (opts.precheck) {
                            // The port's own state against C's before the
                            // overlay replaces it: a divergence that has not
                            // reached the screen yet.
                            const diffs = selfCheck(C, 'wide');
                            tallyCheck(info, 'precheckPaths', diffs, `${si}:${k}`);
                            if (diffs.length && info.precheckFirst.length < 20)
                                info.precheckFirst.push({ segment: si, k, paths: [...new Set(diffs.map((d) => d.path))].slice(0, 8) });
                        }
                        const rep = overlay(game, C, { scrub: opts.scrub, scopes: SCOPES[opts.scope],
                            skipRng: opts.negative === 'rng', skipEntityWrite: opts.negative === 'entities', skipParts: opts.without.split(',') });
                        info.resyncs++;
                        info.created += rep.created.length;
                        info.dropped += rep.dropped.length;
                        info.unresolved += rep.unresolved.length;
                        for (const h of rep.noHome) info.noHome[h] = (info.noHome[h] ?? 0) + 1;
                        if (opts.check) tallyCheck(info, 'checkPaths', selfCheck(C, opts.scope), `${si}:${k}`);
                        lastResync = k;
                        badSince = false;
                        if (opts.recover) saved = { k, text: JSON.stringify(await session.exportLivesnap()), files: storageFiles(storage) };
                    }
                }
                if (k >= keys.length) break;
                if (obs.phase === 'terminal' && !ended) {
                    const later = [...dump.keys()].some((s) => s > k);
                    if (later) info.endedBeforeC = k;
                    if (!(later && opts.recover && saved)) break;
                    ended = true; // skip keys until C's next boundary
                }
                if (!ended) obs = await session.step(keys[k]);
            }
            if (session.segmentError) info.errors.push(`${si}: ${session.segmentError.stack?.split('\n').slice(0, 3).join(' | ')}`);
        } catch (err) {
            info.errors.push(`${si}: ${err.stack ?? err}`);
        } finally {
            await session?.close();
        }
    }
}

const storageFiles = (storage) => Array.from({ length: storage.length }, (_, i) => storage.key(i)).map((n) => [n, storage.getItem(n)]);
const storageOf = (files) => {
    const s = memoryStorage();
    for (const [n, v] of files) s.setItem(n, v);
    return s;
};

// The record's presentation part, made to show C's screen at k: the
// recording's cells in place of the exporting game's, C's message window,
// and none of the port's caches of what it last drew (vision, status
// fields, drawn glyphs), so the import draws them from the overlaid state.
function presentFromC(record, step, C) {
    const p = record.game.parts.presentation;
    const cells = phase2Cells(step.screen);
    // An observed colour back in the grid's terms (phase2-adapter.mjs
    // observedColor()): 'default' is NetHack's NO_COLOR (8), and an
    // observed 8 is CLR_BLACK drawn with use_darkgray. CLR_GRAY, which the
    // recorder also shows as the default, cannot be told apart.
    const gridColor = (c) => (c === 'default' ? 8 : c === 8 ? 0 : c);
    const rows = cells.map((row) => {
        const runs = [];
        for (const { ch, color: observed, attr } of row) {
            const color = gridColor(observed);
            const last = runs.at(-1);
            if (last && last[1] === color && last[2] === attr) last[0] += ch;
            else runs.push([ch, color, attr]);
        }
        return runs;
    });
    p.drawnGlyphs = null;
    for (const k of [X.HERO_VIEW, X.VISION_INDEX, X.STATUS_DATA, X.STATUS_GOLD, X.STATUS_FORM, X.STATUS_HIGHLIGHTS]) delete p.extensions[k];
    const screen = p.extensions[X.TTY_SCREEN] ?? {};
    delete screen.staleTopLine;
    p.extensions[X.TTY_SCREEN] = { ...screen, rows };
    p.statusTimeShown = null;
    // ttyDisplay->toplin (wintty.h:85-88): 0 empty, 1 needs --More--, 2
    // shown, 3 a special prompt.
    const h = C.history;
    const top = cells.slice(0, 1).map((r) => r.map((c) => c.ch).join('').replace(/ +$/u, ''))[0];
    p.messageWindow = { currentMessages: h.toplin && top ? [top] : [],
        requiresAcknowledgement: h.toplin === 1 && Boolean(top), stagedMessages: h.toplines ? [h.toplines] : [] };
}

// C's state written again after the import that redraws the screen: the
// import's redraw draws from the display PRNG (a hallucinated monster's
// random glyph) where C drew nothing, and resets what the record's options
// part sets (flags.end_disclose) or the import normalises (u.utolev,
// iflags.in_lua). The screen the import drew stays.
function overlayAfterImport(C) {
    overlay(game, C, { scopes: SCOPES.wide, skipParts: opts.without.split(',') });
}

// Play `keys` from observation index k on `session`, comparing with the
// recording; returns { steps, bad, first }.
async function playWindow(session, segment, keys, k, info, si, from, count = true) {
    const out = { steps: 0, rngBad: 0, screenBad: 0, first: null };
    for (let i = k; i < Math.min(keys.length, k + opts.window); i++) {
        const obs = await session.step(keys[i]);
        const step = segment.steps?.[i + 1];
        if (!step) break;
        out.steps++;
        const r = compareStep(obs, step);
        if (!r.rngOk) out.rngBad++;
        if (!r.screenOk) out.screenBad++;
        if ((!r.rngOk || !r.screenOk) && !out.first) out.first = { step: i + 1, detail: r.detail };
        if (count) {
            info.stepsAfter++;
            noteBad(info, si, i + 1, from, r);
        }
        if (obs.phase === 'terminal') break;
    }
    return out;
}

async function replaySkip(name, segments, info) {
    const storage = memoryStorage();
    for (const [si, segment] of segments.entries()) {
        const dump = readDump(path.join(dumpDir, `${name}.seg${si}.jsonl`));
        if (!dump) { info.errors.push(`${si}: no dump`); continue; }
        const config = launchConfig(segment, {});
        const keys = [...(segment.moves || '')];
        // Pass 1: play the segment; export at every boundary C and the port
        // share.
        const saves = new Map(); // k -> { text, files }
        let session = null;
        try {
            const opened = await createSession(config, { storage });
            session = opened.session;
            let obs = opened.observation;
            for (let k = 0; ; k++) {
                if (dump.get(k)) {
                    info.cBoundaries++;
                    if (obs.phase !== 'command') info.notAtCommand++;
                    else saves.set(k, { text: JSON.stringify(await session.exportLivesnap()), files: storageFiles(storage) });
                }
                if (obs.phase === 'terminal' || k >= keys.length) break;
                obs = await session.step(keys[k]);
            }
        } catch (err) {
            info.errors.push(`${si} pass 1: ${err.stack ?? err}`);
        } finally {
            await session?.close();
        }
        const B = [...saves.keys()];
        const pairs = [];
        for (let i = 0; i + opts.skip < B.length; i++) pairs.push([B[i], B[i + opts.skip]]);
        const stride = Math.max(1, Math.ceil(pairs.length / opts.windows));
        for (let n = 0; n < pairs.length; n += stride) {
            const [j, k] = pairs[n];
            if (dump.levelChanges.some((s) => s > j && s <= k)) { info.crossesLevel++; continue; }
            const C = dump.get(k);
            const win = { segment: si, j, k };
            // Baseline: the port's own record at k.
            try {
                const { session: s } = await importLivesnap(JSON.parse(saves.get(k).text), config, { storage: storageOf(saves.get(k).files) });
                win.baseline = await playWindow(s, segment, keys, k, info, si, k, false);
                await s.close();
            } catch (err) {
                win.baseline = { error: String(err.message ?? err) };
            }
            // The resync: the port's state at j, C's state at k over it.
            let s2 = null;
            try {
                const opened = await importLivesnap(JSON.parse(saves.get(j).text), config, { storage: storageOf(saves.get(k).files) });
                const rep = overlay(game, C, { scopes: SCOPES[opts.scope], skipParts: opts.without.split(',') });
                for (const h of rep.noHome) info.noHome[h] = (info.noHome[h] ?? 0) + 1;
                info.created += rep.created.length;
                info.dropped += rep.dropped.length;
                info.unresolved += rep.unresolved.length;
                if (opts.check) tallyCheck(info, 'checkPaths', selfCheck(C, opts.scope), `${si}:${j}->${k}`);
                const record = await opened.session.exportLivesnap();
                await opened.session.close();
                presentFromC(record, segment.steps[k], C);
                const imported = await importLivesnap(record, config, { storage: storageOf(saves.get(k).files) });
                s2 = imported.session;
                if (!opts['no-reoverlay']) overlayAfterImport(C);
                if (opts.check) tallyCheck(info, 'importPaths', selfCheck(C, opts.scope), `${si}:${j}->${k}`);
                const r = compareStep({ ...imported.observation, rng: [] }, { ...segment.steps[k], rng: [] });
                win.importScreen = r.screenOk ? 'same' : r.detail;
                info.resyncs++;
                win.resync = await playWindow(s2, segment, keys, k, info, si, `${j}->${k}`);
            } catch (err) {
                win.resync = { error: String(err.stack ?? err).split('\n').slice(0, 4).join(' | ') };
                info.errors.push(`${si} ${j}->${k}: ${win.resync.error}`);
            } finally {
                await s2?.close();
            }
            info.windows.push(win);
        }
    }
}

const out = fs.openSync(outFile, 'w');
for (const file of files) {
    const t0 = Date.now();
    const name = sessionName(file);
    const { segments } = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    const info = { session: name, mode: opts.skip ? `skip${opts.skip}` : 'inplace', scope: opts.scope, resyncs: 0, cBoundaries: 0,
        notAtCommand: 0, recovered: 0, recoveries: [], recoverBlocked: [], endedBeforeC: null, crossesLevel: 0, stepsAfter: 0, rngBad: 0, screenBad: 0, firstBad: [], created: 0, dropped: 0,
        unresolved: 0, noHome: {}, checkPaths: {}, importPaths: {}, precheckPaths: {}, precheckFirst: [], windows: [], errors: [] };
    if (opts.skip) await replaySkip(name, segments, info);
    else await replayInPlace(name, segments, info);
    info.ms = Date.now() - t0;
    fs.writeSync(out, `${JSON.stringify(info)}\n`);
    const w = info.windows;
    const clean = (x) => x && !x.error && !x.rngBad && !x.screenBad;
    console.error(`${info.session}: ${info.resyncs} resyncs, ${info.stepsAfter} steps after, rng bad ${info.rngBad}, screen bad ${info.screenBad}`
        + `${w.length ? `; windows ${w.length}: baseline clean ${w.filter((x) => clean(x.baseline)).length}, resync clean ${w.filter((x) => clean(x.resync)).length}, both ${w.filter((x) => clean(x.baseline) && clean(x.resync)).length}` : ''}`
        + `${info.errors.length ? `, errors ${info.errors.length}: ${info.errors[0].slice(0, 200)}` : ''}`
        + `${Object.keys(info.checkPaths).length ? `, check paths ${Object.keys(info.checkPaths).length}` : ''} (${info.ms} ms)`);
    for (const b of info.firstBad.slice(0, 2)) console.error(`  ${b.segment}:${b.step} (from ${b.from}) ${b.detail}`);
}
fs.closeSync(out);
