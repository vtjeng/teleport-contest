// Compare the port's hidden state with C's at every command boundary.
//
//   node tools/cstate/compare.mjs <dump-dir> <out.json> <file.session.json>...
//
// <dump-dir> holds the oracle's dumps (record.mjs: <session>.seg<i>.jsonl).
// Each session is replayed through phase2-adapter.mjs as the judge drives
// it, segment by segment with shared storage. At every observation whose
// phase is 'command', the port's state (js-state.mjs jsSections()) is
// compared with C's dump for the same step, section by section, member by
// member under the C names (compareValue()). Differences are aggregated by
// path, with array indices and entity ids generalised to [] (so
// `monsters.mhp` is every monster's mhp), counting the boundaries and
// sessions where the path differs, with the first occurrence and an example
// of both values. IGNORE (ignore.mjs) lists every path left out, with its
// reason.
//
// Also reported per session: boundaries where only one side is at a command
// boundary, engine errors the adapter contained, and game.unported.
//
// CSTATE_WIRE=1 also exports a Livesnap record at every compared boundary
// and checks the fields wire.mjs lists against C's dump (paths `wire.*`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSession } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import { ledger_no } from '../../js/dungeon.js';
import { launchConfig, memoryStorage } from '../../scripts/phase2-replay.mjs';
import { normalizeSession } from '../../frozen/session_loader.mjs';
import { jsSections, cSections, savedLevelState, savedLevelStamp } from './js-state.mjs';
import { compareValue } from './compare-value.mjs';
import { ignored } from './ignore.mjs';
import { wireDiffs } from './wire.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const [dumpDir, outFile, ...files] = process.argv.slice(2);
if (!files.length) {
    console.error('usage: node tools/cstate/compare.mjs <dump-dir> <out.json> <file.session.json>...');
    process.exit(2);
}

// A recording's dump name: its path from the repository root with each
// directory separator as `~`, since recordings in different directories
// share file names (recordings/bigrm-1.lua/ and bigrm-2.lua/ both hold
// wizloaddes-repeated-random-variants).
const sessionName = (f) => path.relative(REPO, path.resolve(f)).replace(/\.session\.json$/, '').replaceAll(path.sep, '~');
const paths = new Map(); // generalised path -> aggregate
const sessions = [];

function readDump(file) {
    if (!fs.existsSync(file)) return null;
    // The recorder can stop the game while it writes its last line, so a
    // line that does not parse ends the dump.
    const lines = [];
    for (const l of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        try { lines.push(JSON.parse(l)); } catch { break; }
    }
    const byStep = new Map();
    const current = {};
    // savelev() lines: the level the hero left, keyed by the step of the
    // next boundary (cstate_rt.c cstate_savelev()).
    byStep.savelevs = [];
    for (const l of lines) {
        if (l.cstate) continue;
        if (l.savelev !== undefined) { byStep.savelevs.push(l); continue; }
        Object.assign(current, l.sections);
        byStep.set(l.step, { ...current });
    }
    return byStep;
}

// The values C's dump gives each member at the compared boundaries, by
// generalised path (array indices as []): up to VALUE_CAP distinct values,
// and the number of boundaries where it is not 0, null or empty. A member
// that never takes two values is not tested by the comparison, however
// often it agrees. The grid, PRNG, message and pile sections are left out.
const VALUE_CAP = 12;
const UNTALLIED = /^(loc\.|rng$|history$|mongrid$|piles$)/u;
const cValues = new Map(); // path -> { values: Set, nonZero }
function tallyC(prefix, v) {
    if (Array.isArray(v)) { for (const x of v) tallyC(`${prefix}[]`, x); return; }
    if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) tallyC(k === '_' ? prefix : `${prefix}.${k}`, x);
        return;
    }
    let t = cValues.get(prefix);
    if (!t) cValues.set(prefix, t = { values: new Set(), nonZero: 0 });
    if (t.values.size < VALUE_CAP) t.values.add(v);
    if (v !== 0 && v !== null && v !== '' && v !== undefined) t.nonZero++;
}

// A level the hero has left is compared with C's dump of it when the hero
// leaves (`departed.*`), and again every RECHECK-th compared boundary while
// the hero stays away (`retained.*`, or `restored.*` once a later segment
// has restored the game), since C's level file does not change while the
// hero is away and the export writes the port's copy at every boundary.
// After a restore, the reference is C's dump of the level as dorecover()
// writes it back (restlevelfile()), and before that as save.c dosave0()
// wrote it (both read the level with getlev() first, which can change it).
// CSTATE_RECHECK=<n> sets it (0 turns the recheck off).
const RECHECK = Number(process.env.CSTATE_RECHECK ?? 5);
// dungeon.h LFILE_EXISTS: the levels C keeps a file of.
const LFILE_EXISTS = 0x04;

const WIRE = Boolean(process.env.CSTATE_WIRE);
// CSTATE_DETAIL=<regex>: also print every difference whose path matches.
const DETAIL = process.env.CSTATE_DETAIL ? new RegExp(process.env.CSTATE_DETAIL) : null;

// svd.disco[]: when both sides discovered the same object types and only
// their order within a class differs, the paths become
// objknow.disco[](order). invent.c sortloot_cmp() discovers an object type
// the first time the library qsort() compares it, and the order of those
// calls is the host's: the oracle runs Linux glibc, and the port follows the
// judge's macOS recorder (js/qsort.js), so these differences are expected.
function discoOrder(c, js, diffs) {
    if (!c || !js) return;
    const set = (a) => [...a].filter(Boolean).sort((x, y) => x - y).join(',');
    if (set(c) !== set(js)) return;
    for (const d of diffs) if (d.path === 'objknow.disco[]') d.path = 'objknow.disco[](order)';
}

// js/save.js save_level_relative_times() keeps a departed level's
// stasis_until and its pets' edog droptime and hungrytime relative to the
// move the hero left (as C's level file holds them); the oracle dumps them
// absolute at savelev() entry, so they are made relative here. save.c
// savemon() makes pet times relative to svm.moves (`now`), and
// save_adjust_levelflags() the level flags to the level's stamp; the two
// differ when a save or restore rewrites a level the hero left earlier.
function relativeTimes(sections, omoves, now = omoves) {
    const edog = (m) => {
        const e = m?.mextra?.edog;
        if (e) { e.droptime -= now; e.hungrytime -= now; }
    };
    if (sections.level?.flags) sections.level.flags.stasis_until -= omoves;
    // save.c savemonchn() calls forget_temple_entry() for each priest after
    // the oracle's dump point, as the port's savelev() does.
    for (const m of sections.monsters ?? []) {
        const e = m._.ispriest && m._.mextra?.epri;
        if (e) e.intone_time = e.enter_time = e.peaceful_time = e.hostile_time = 0;
    }
    for (const m of sections.monsters ?? []) edog(m._);
    for (const o of sections.objects ?? []) edog(o._.oextra?.omonst);
}

// Whether a value as compare-value.mjs shows it (a string, possibly JSON)
// is C's zero state: 0, null, empty, or an object or array of those.
function zeroShown(v) {
    let x;
    try { x = JSON.parse(v); } catch { return v === '' || v === 'undefined'; }
    const zero = (y) => (Array.isArray(y) ? y.every(zero) : y && typeof y === 'object' ? Object.values(y).every(zero)
        : y === 0 || y === null || y === '' || y === false);
    return zero(x);
}

function note(where, diffs, boundaryKey) {
    for (const d of diffs) {
        if (ignored(d.path, d.c, d.js)) continue;
        if (DETAIL?.test(d.path)) console.log(`${where.session}:${where.segment}:${where.step} ${d.at} C ${d.c} JS ${d.js}`);
        let agg = paths.get(d.path);
        if (!agg) {
            agg = { path: d.path, kind: d.kind, boundaries: 0, sessions: new Set(), first: where,
                example: { at: d.at, c: d.c, js: d.js }, kinds: {}, _last: null, cNonZero: 0 };
            paths.set(d.path, agg);
        }
        // A path the port does not keep differs at every boundary, and its
        // example is the first, where C is usually still zero; count the
        // differences where C is not, and keep the first, so that play
        // which gives the member a value shows.
        if (!zeroShown(d.c)) {
            if (!agg.cNonZero) agg.nonZeroExample = { ...where, at: d.at, c: d.c, js: d.js };
            agg.cNonZero++;
        }
        agg.kinds[d.kind] = (agg.kinds[d.kind] ?? 0) + 1;
        if (agg._last !== boundaryKey) { agg.boundaries++; agg._last = boundaryKey; }
        agg.sessions.add(where.session);
    }
}

async function replay(file) {
    const name = sessionName(file);
    const { segments } = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    const storage = memoryStorage();
    const info = { session: name, boundaries: 0, compared: 0, onlyJs: [], onlyC: [], errors: [],
        unported: [], differing: 0, missingDump: false, desync: null, outOfSync: 0, rechecked: 0 };
    // A state comparison means something only while the port still plays
    // the recording: from the first step whose PRNG calls differ from the
    // recording's, boundaries are counted in outOfSync and not compared.
    let inSync = true;
    // ledger -> { sections, segment }: C's dump of each level the hero has
    // left, as compared at departure (normalised), for the recheck.
    const kept = new Map();
    // C's dump of a level being written, in the forms the comparison
    // uses: times relative to the level's stamp, no fruit chain (global),
    // and no dead monsters (savelev_core() purges them with dmonsfree()
    // after the oracle's dump point).
    const normaliseLeft = (sections, omoves, now = omoves) => {
        relativeTimes(sections, omoves, now);
        if (sections.extras) delete sections.extras.fruits;
        if (sections.monsters) sections.monsters = sections.monsters.filter((m) => m._.mhp > 0);
    };
    const compareSaved = (prefix, sections, saved, diffs) => {
        const dv = jsSections(savedLevelState(game, saved));
        dv.stamp = savedLevelStamp(saved);
        for (const sec of Object.keys(sections))
            compareValue(cSections(sec, sections[sec]), dv[sec], `${prefix}.${sec}`, diffs, dv._ctx);
    };
    for (const [si, segment] of segments.entries()) {
        const dump = readDump(path.join(dumpDir, `${name}.seg${si}.jsonl`));
        if (!dump) { info.missingDump = true; continue; }
        const seen = new Set();
        let session = null;
        try {
            const opened = await createSession(launchConfig(segment, {}), { storage });
            session = opened.session;
            let obs = opened.observation;
            const keys = [...(segment.moves || '')];
            for (let k = 0; ; k++) {
                const want = (segment.steps?.[k]?.rng ?? []).map((e) => e.replace(/ @ .*$/u, ''))
                    .filter((e) => !e.startsWith('~'));
                if (inSync && segment.steps?.[k] && JSON.stringify(want) !== JSON.stringify(obs.rng)) {
                    inSync = false;
                    info.desync = `${si}:${k}`;
                }
                if (obs.phase === 'command' && !inSync) info.outOfSync++;
                else if (obs.phase === 'command') {
                    info.boundaries++;
                    seen.add(k);
                    const c = dump.get(k);
                    if (!c) info.onlyJs.push(`${si}:${k}`);
                    else {
                        info.compared++;
                        const js = jsSections(game);
                        const diffs = [];
                        for (const sec of Object.keys(c)) {
                            if (!UNTALLIED.test(sec)) tallyC(sec, c[sec]);
                            const cv = cSections(sec, c[sec]);
                            compareValue(cv, js[sec], sec, diffs, js._ctx);
                        }
                        discoOrder(c.objknow?.disco, js.objknow?.disco, diffs);
                        // CSTATE_WIRE=1: also the export's fields whose port
                        // state has another form than C's (wire.mjs).
                        if (WIRE) {
                            // An export that throws, or breaks README's
                            // limits (a record of at most 32 MiB, written
                            // within the 10-second checkpoint timeout), is
                            // reported apart from wire.mjs's own checks.
                            let record = null;
                            const start = performance.now();
                            try {
                                record = await session.exportLivesnap();
                            } catch (err) {
                                diffs.push({ path: 'wire.export', at: 'wire.export', kind: 'value', c: 'a record', js: String(err.stack ?? err).slice(0, 400) });
                            }
                            const ms = performance.now() - start;
                            if (ms > 10000) diffs.push({ path: 'wire.export.time', at: 'wire.export.time', kind: 'value', c: '<= 10000 ms', js: `${Math.round(ms)} ms` });
                            if (record) {
                                const bytes = Buffer.byteLength(JSON.stringify(record));
                                if (bytes > 32 * 1024 * 1024) diffs.push({ path: 'wire.export.size', at: 'wire.export.size', kind: 'value', c: '<= 32 MiB', js: `${bytes} bytes` });
                                try {
                                    diffs.push(...wireDiffs(c, record));
                                } catch (err) {
                                    diffs.push({ path: 'wire.check', at: 'wire.check', kind: 'value', c: 'checked', js: String(err.stack ?? err).slice(0, 400) });
                                }
                            }
                        }
                        // Each level the hero has left since the last
                        // boundary, against the port's saved copy of it.
                        const here = ledger_no(game.u.uz, game);
                        kept.delete(here);
                        while (dump.savelevs.length && dump.savelevs[0].step <= k) {
                            const left = dump.savelevs.shift();
                            // dorecover()'s restlevelfile() writes each other
                            // level of the restored game: what its level file
                            // holds from now on.
                            if (left.restoring) {
                                if (left.savelev === here) continue;
                                normaliseLeft(left.sections, left.sections.stamp.omoves, left.sections.stamp.regionMoves);
                                kept.set(left.savelev, { sections: left.sections, segment: -1 });
                                continue;
                            }
                            // A save or restore writes the hero's own level
                            // too; only a level the hero is no longer on is
                            // a departed one.
                            if (left.savelev === here) continue;
                            const saved = game._savedLevels?.[left.savelev];
                            if (!saved) { diffs.push({ path: 'departed', at: `departed[${left.savelev}]`, kind: 'only-c', c: 'saved level', js: 'undefined' }); continue; }
                            normaliseLeft(left.sections, saved.omoves);
                            for (const sec of Object.keys(left.sections))
                                if (!UNTALLIED.test(sec)) tallyC(`departed.${sec}`, left.sections[sec]);
                            compareSaved('departed', left.sections, saved, diffs);
                            kept.set(left.savelev, { sections: left.sections, segment: si });
                        }
                        // The levels C keeps a file of (LFILE_EXISTS, set by
                        // files.c create_levelfile()) besides the hero's,
                        // against the port's saved levels. Ledger 0 is no
                        // level: its file is the game's lock file.
                        const cFiles = new Set((c.dungeon?.level_info ?? []).flatMap((li, i) =>
                            (li && li.flags & LFILE_EXISTS && i !== here && i !== 0 ? [i] : [])));
                        const jsFiles = new Set(Object.keys(game._savedLevels ?? {}).map(Number).filter((i) => i !== here));
                        for (const i of cFiles) if (!jsFiles.has(i)) diffs.push({ path: 'retained.ledgers', at: `retained[${i}]`, kind: 'only-c', c: 'level file', js: 'undefined' });
                        for (const i of jsFiles) if (!cFiles.has(i)) diffs.push({ path: 'retained.ledgers', at: `retained[${i}]`, kind: 'only-js', c: 'undefined', js: 'saved level' });
                        // The levels left earlier, against the port's copy
                        // as it is now.
                        if (RECHECK && info.compared % RECHECK === 0) {
                            for (const [ledger, { sections, segment: from }] of kept) {
                                // A level C no longer has a file of (a new
                                // game, or the tutorial or endgame left
                                // behind) has nothing to compare with.
                                if (!cFiles.has(ledger)) { kept.delete(ledger); continue; }
                                const saved = game._savedLevels?.[ledger];
                                const prefix = from === si ? 'retained' : 'restored';
                                if (!saved) { diffs.push({ path: prefix, at: `${prefix}[${ledger}]`, kind: 'only-c', c: 'saved level', js: 'undefined' }); continue; }
                                info.rechecked++;
                                compareSaved(prefix, sections, saved, diffs);
                            }
                        }
                        const live = diffs.filter((d) => !ignored(d.path, d.c, d.js) && d.kind !== 'js-undefined');
                        if (live.length) info.differing++;
                        note({ session: name, segment: si, step: k }, diffs, `${name}:${si}:${k}`);
                    }
                }
                if (obs.phase === 'terminal' || k >= keys.length) break;
                obs = await session.step(keys[k]);
            }
            // A save ends the segment: save.c dosave0() reads each other
            // level back (getlev(): rest_regions() ages and drops regions,
            // rest_rooms() clears residents, restshk() points bill_p at
            // bill) and writes it again (savelev(), with u.uz zeroed), so
            // those dumps, left after the last boundary, are what the
            // level file holds from now on.
            for (const left of dump.savelevs) {
                if (!kept.has(left.savelev) || left.restoring) continue;
                normaliseLeft(left.sections, left.sections.stamp.omoves, left.sections.stamp.regionMoves);
                kept.set(left.savelev, { sections: left.sections, segment: si });
            }
            if (session.segmentError) info.errors.push(`${si}: ${session.segmentError.message}`);
            info.unported.push(...[...(game.unported ?? [])]);
        } catch (err) {
            info.errors.push(`${si}: ${err.stack ?? err}`);
        } finally {
            await session?.close();
        }
        for (const k of dump.keys()) if (!seen.has(k) && inSync) info.onlyC.push(`${si}:${k}`);
    }
    info.unported = [...new Set(info.unported)];
    return info;
}

for (const file of files) {
    const t0 = Date.now();
    const info = await replay(file);
    sessions.push(info);
    console.error(`${info.session}: ${info.compared}/${info.boundaries} boundaries compared, ${info.differing} differ`
        + `${info.onlyC.length ? `, ${info.onlyC.length} only in C` : ''}${info.onlyJs.length ? `, ${info.onlyJs.length} only in JS` : ''}`
        + `${info.errors.length ? `, ${info.errors.length} errors` : ''} (${Date.now() - t0} ms)`);
}

const out = {
    sessions,
    totals: { sessions: sessions.length, boundaries: sessions.reduce((a, s) => a + s.compared, 0) },
    paths: [...paths.values()].map(({ _last, sessions: ss, ...rest }) => ({ ...rest, sessions: ss.size, sessionNames: [...ss] }))
        .sort((a, b) => b.boundaries - a.boundaries || a.path.localeCompare(b.path)),
    cValues: Object.fromEntries([...cValues].map(([p, t]) => [p, { values: [...t.values], nonZero: t.nonZero }])),
};
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
console.error(`${out.paths.length} differing paths over ${out.totals.boundaries} boundaries; wrote ${outFile}`);
