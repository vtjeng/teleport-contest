// Aggregate results.jsonl into summary.json.
// Usage: node agg.mjs [--results results.jsonl] [--out summary.json] [--top 40]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, readJsonl } from './lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const RESULTS = path.resolve(BASE, arg('--results', 'results.jsonl'));
const OUT = path.resolve(BASE, arg('--out', 'summary.json'));
const TOP = Number(arg('--top', '60'));
const rows = readJsonl(RESULTS);

const category = (r) => (r.status === 'fail' ? `fail:${r.failKind}` : r.status);
const isEarly = (r) => Boolean(r.earlyEnd);

// ------------------------------------------------------------ counts
function tally(list) {
    const m = {};
    for (const r of list) { const k = category(r); m[k] = (m[k] || 0) + 1; }
    return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]));
}
const families = [...new Set(rows.map((r) => r.family))].sort();
const variants = [...new Set(rows.map((r) => r.sources?.[0]))].sort();
const counts = { overall: { games: rows.length, ...tally(rows) } };
for (const f of families) { const l = rows.filter((r) => r.family === f); counts[f] = { games: l.length, ...tally(l) }; }
for (const v of variants) { const l = rows.filter((r) => r.sources?.[0] === v); counts[`variant:${v}`] = { games: l.length, ...tally(l) }; }
const tags = {
    earlyEnded: rows.filter(isEarly).length,
    earlyEndedByStatus: tally(rows.filter(isEarly)),
    twoSegment: rows.filter((r) => r.twoSeg).length,
    twoSegmentByStatus: tally(rows.filter((r) => r.twoSeg)),
    hostAffected: rows.filter((r) => r.hostAffected).length,
    cfgErrorNotice: rows.filter((r) => r.cfgError).length,
    passWithBlankFinalScreen: rows.filter((r) => r.blankFinalScreen).length,
    earlyEndedEndingLive: rows.filter((r) => (r.earlyEnd || []).some((e) => e.how === "live")).length,
    hostOnlyKinds: tally(rows.filter((r) => r.status === "hostOnly").map((r) => ({ status: (r.hostKinds || []).join("+") }))),
    refusalAfterEarlierMismatch: rows.filter((r) => r.status === 'fail' && r.refusal).length,
    crashAfterEarlierMismatch: rows.filter((r) => r.status === 'fail' && (r.crash || r.jsError)).length,
    stagedInstallEveryRecording: rows.filter((r) => r.status !== 'cfail').every((r) => r.stagedInstall),
    recorderIsDst: tally(rows.map((r) => ({ status: String(r.recorderIsDst) }))),
    segmentsRecorded: Object.fromEntries([1, 2, 3, 4].map((n) => [n, tally(rows.filter((r) => (r.cKeys || []).length === n))])),
    keysRecordedPerGame: (() => { const v = rows.filter((r) => r.cKeys).map((r) => r.cKeys.reduce((a, b) => a + b, 0)).sort((a, b) => a - b); return v.length ? { median: v[v.length >> 1], min: v[0], max: v.at(-1) } : null; })(),
};

// ------------------------------------------------------------ groups
const norm = (s, name) => {
    let t = String(s ?? '');
    if (name) t = t.split(name).join('<name>');
    return t.replace(/\d+/gu, '#').replace(/\s+/gu, ' ').trim().slice(0, 72);
};
const fnOf = (caller) => (caller ? caller.replace(/src=([\w.]+):\d+/u, 'src=$1').replace(/\(.*$/u, '') : null);
const fileOf = (caller) => (caller ? (caller.match(/\(([^:()]+):\d+\)/u)?.[1] ?? '') : '');
const siteFn = (site) => (site ? site.replace(/\s*\(.*$/u, '').replace(/^async /u, '') : null);
const siteFile = (site) => (site ? (site.match(/([\w.-]+\.js):\d+/u)?.[1] ?? '') : '');
function tokenAt(row, col) {
    if (!row) return '';
    let a = col; let b = col;
    while (a > 0 && row[a - 1] !== ' ') a--;
    while (b < row.length && row[b] !== ' ') b++;
    return row.slice(a, b);
}
function screenKey(r) {
    const f = r.first; const name = r.character?.name;
    if (f.cellKind === 'js-missing' || f.cellKind === 'c-missing') return `screen ${f.cellKind}`;
    const c = f.cRow ?? ''; const j = f.jsRow ?? '';
    const sameText = c === j;
    if (f.row >= 22) {
        if (sameText) return `status row ${f.row + 1}: ${f.cellKind} at "${norm(tokenAt(c, f.column))}"`;
        return `status row ${f.row + 1}: C "${norm(tokenAt(c, f.column))}" vs JS "${norm(tokenAt(j, f.column))}"`;
    }
    const wordy = (s) => /[A-Za-z]{4,}/u.test(s);
    if (f.row === 0 || wordy(c) || wordy(j)) {
        const where = f.row === 0 ? 'top line' : 'text row';
        if (sameText) return `${where}: ${f.cellKind} in "${norm(c, name)}"`;
        if (!c.trim()) return `${where}: C blank, JS "${norm(j, name)}"`;
        return `${where}: C "${norm(c, name)}"${wordy(j) || !j ? '' : ' (JS map)'}`;
    }
    const cc = c[f.column] ?? ' '; const jc = j[f.column] ?? ' ';
    return `map: ${sameText ? f.cellKind : 'glyph'} C '${cc}' vs JS '${jc}'`;
}
function groupKey(r) {
    const f = r.first;
    switch (category(r)) {
    case 'fail:rng':
        if (f.cCaller) return `rng: C ${fnOf(f.cCaller)} (${fileOf(f.cCaller)})`;
        return `rng: C has no call; JS ${siteFn(r.jsRngHit?.site) || '?'} (${siteFile(r.jsRngHit?.site)})`;
    case 'fail:screen': return screenKey(r);
    case 'fail:cursor': return `cursor: top "${norm(f && r.first?.cTop, r.character?.name) || ''}"`;
    case 'fail:anim': return f.row != null ? `anim: frame row C "${norm(f.cRow)}"` : 'anim: frame count';
    case 'refusal': return `refusal: ${norm(r.refusal?.message)} @ ${r.refusal?.site?.replace(/:\d+:\d+\)?$/u, '')}`;
    case 'crash': {
        const c = r.crash || {};
        return `crash: ${norm(c.message || r.jsError)} @ ${(c.site || '?').replace(/:\d+:\d+\)?$/u, '')}`;
    }
    case 'cfail': return `C failure: ${norm(r.cError)}`;
    default: return category(r);
    }
}
function detail(r) {
    const f = r.first || {};
    const d = { id: r.id, family: r.family, segment: f.segment, step: f.step, key: f.key };
    if (f.kind === 'rng') Object.assign(d, { c: f.cEntry, cCaller: f.cCaller, js: f.jsEntry, jsCaller: r.jsRngHit?.site, jsFrames: r.jsRngHit?.frames?.slice(0, 5) });
    if (f.kind === 'screen' || f.kind === 'anim') Object.assign(d, { row: f.row, column: f.column, cellKind: f.cellKind, cRow: f.cRow, jsRow: f.jsRow, cTop: f.cTop });
    if (f.kind === 'cursor') Object.assign(d, { cCursor: f.cCursor, jsCursor: f.jsCursor, cTop: f.cTop });
    if (r.refusal) d.refusal = { message: r.refusal.message, site: r.refusal.site };
    if (r.crash) d.crash = { message: r.crash.message, site: r.crash.site };
    if (r.cError) d.cError = r.cError;
    if (r.earlyEnd) d.earlyEnd = r.earlyEnd;
    return d;
}
const groups = new Map();
for (const r of rows) {
    if (r.status === 'pass' || r.status === 'hostOnly') continue;
    const k = groupKey(r);
    let g = groups.get(k);
    if (!g) { g = { key: k, category: category(r), count: 0, early: 0, atFinalStep: 0, families: {}, jsSites: {}, members: [] }; groups.set(k, g); }
    g.count++;
    if (isEarly(r)) g.early++;
    const f = r.first;
    if (f && r.cSteps && f.step >= r.cSteps[f.segment] - 1) g.atFinalStep++;
    g.families[r.family] = (g.families[r.family] || 0) + 1;
    const js = r.jsRngHit?.site || r.refusal?.site || r.crash?.site;
    if (js) { const s = js.replace(/:\d+\)?$/u, ''); g.jsSites[s] = (g.jsSites[s] || 0) + 1; }
    g.members.push(r);
}
const ranked = [...groups.values()].sort((a, b) => b.count - a.count).map((g, i) => ({
    rank: i + 1,
    key: g.key,
    category: g.category,
    count: g.count,
    earlyEndShare: +(g.early / g.count).toFixed(3),
    mostlyEarlyEnded: g.early / g.count > 0.5,
    atFinalStepShare: +(g.atFinalStep / g.count).toFixed(3),
    families: g.families,
    topJsSites: Object.entries(g.jsSites).sort((a, b) => b[1] - a[1]).slice(0, 3),
    examples: g.members.slice(0, 3).map(detail),
    ids: g.members.map((m) => m.id),
}));

// ------------------------------------------------------------ timing
function stats(vals) {
    const v = vals.filter((x) => typeof x === 'number').sort((a, b) => a - b);
    if (!v.length) return null;
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    return { n: v.length, totalSec: +(v.reduce((a, b) => a + b, 0) / 1000).toFixed(1), meanMs: Math.round(v.reduce((a, b) => a + b, 0) / v.length), medianMs: q(0.5), p95Ms: q(0.95), maxMs: v.at(-1) };
}
const runLog = readJsonl(path.join(BASE, 'run-log.jsonl'));
const timing = {
    recordMsPerGame: stats(rows.map((r) => r.recordMs)),
    recordMsPerKeyRead: (() => { const ok = rows.filter((r) => r.cKeys); const k = ok.reduce((a, r) => a + r.cKeys.reduce((x, y) => x + y, 0), 0); return +(ok.reduce((a, r) => a + r.recordMs, 0) / k).toFixed(2); })(),
    recordAttemptsOver1: rows.filter((r) => r.recordAttempts > 1).length,
    jsReplayInProcessMs: stats(rows.map((r) => r.jsMs)),
    jsReplayWallMs: stats(rows.map((r) => r.jsWallMs)),
    diagWallMs: stats(rows.map((r) => r.diagMs)),
    totalMsPerGame: stats(rows.map((r) => r.totalMs)),
    keysRecorded: rows.reduce((a, r) => a + (r.cKeys || []).reduce((x, y) => x + y, 0), 0),
    runs: runLog,
};

const summary = { generatedAt: new Date().toISOString(), results: RESULTS, counts, tags, groupCount: ranked.length, groups: ranked.slice(0, TOP), timing };
fs.writeFileSync(OUT, JSON.stringify(summary, null, 1));
// Console digest.
console.log(JSON.stringify(counts));
console.log(JSON.stringify(tags));
for (const g of ranked.slice(0, Number(arg('--print', '30')))) {
    console.log(`${String(g.rank).padStart(3)} ${String(g.count).padStart(5)} early=${g.earlyEndShare} final=${g.atFinalStepShare} ${g.key}  [${g.examples.map((e) => e.id).join(' ')}]`);
}
console.log(JSON.stringify({ recordMsPerGame: timing.recordMsPerGame, jsReplayWallMs: timing.jsReplayWallMs, diagWallMs: timing.diagWallMs, totalMsPerGame: timing.totalMsPerGame, recordMsPerKeyRead: timing.recordMsPerKeyRead }));
