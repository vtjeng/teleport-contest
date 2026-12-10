// Yield per generator family: what each family's games found, per hour of C
// recording, and the --weights for the next batch that those rates suggest
// (README.md, "Family yield").
//
// Usage:
//   node family-yield.mjs report --results <run.mjs results.jsonl>... \
//       --gains <game-gains rows.jsonl>... [--groups <entry>=<agg summary.json>]... \
//       [--order <entry,entry,...>] [--json <out.json>]
//   node family-yield.mjs weights --report <out.json> --entries <entry,...> \
//       [--families <f,f,...>] [--floor 0.1]
// Repeat --results, --gains and --groups once per file.
//
// Inputs:
//   --results  run.mjs result rows: id, family, status and recordMs, the
//              wall-clock milliseconds one worker spent recording the game in
//              C. This is the cost. With one game per worker and one worker
//              per core, a worker-hour stands for a core-hour; it is not a
//              measured CPU time.
//   --gains    game-gains.mjs rows: id and gains, the indices of the target
//              lines (unexecuted gameplay lines of the coverage map) the game
//              ran.
//   --groups   agg.mjs output for a batch's first replay, as
//              <entry>=<file>. Its group ids lack the entry prefix that the
//              results and gains ids carry (corpus-games.mjs names a game
//              <entry>-<id>). Groups of category cfail are left out: they
//              are tool failures, not port defects.
//
// A game's entry is the longest name in --order that prefixes its id with a
// following '-'. --order defaults to the ids of batches.json, in file order,
// then EXTRA_ENTRIES. A game that matches none is in entry 'other'.
//
// Novelty depends on order. A target line is new to an entry when no game of
// an earlier entry ran it; a group is new when no earlier entry's first
// replay had a group with the same key. Within an entry, every family that
// ran a new line, or has a member in a new group, is credited with it, so
// the family figures of one entry can add up to more than the entry's.
//
// The late half of a family is its games in the second half of id order.
// Its new lines are those that no earlier entry and no game in the family's
// first half ran; its new groups are new groups with no member in the
// family's first half. The late half's rate is the family's marginal yield:
// what more games of it would add. A family is 'saturated' when its late half
// has at least MIN_LATE_GAMES games, its late-half rate of new lines per
// core-hour is under SATURATED_SHARE of the median of that rate, and its late
// half adds at most one new group or a group rate under SATURATED_SHARE of
// that median. The medians run over the families of generator entries (not
// EXTRA_ENTRIES) with enough late games. The test is relative because a
// family of hundreds of games almost never adds nothing at all; it says which
// families add least per hour of C.
//
// Two figures estimate what a family's replayed games left unseen, from the
// groups of its own games only (all groups, new or not; each game counts
// once, by its first mismatch). They are valid only for one fixed generator
// configuration, which an entry's family is; pooling batches whose families
// were tuned between them would bias them low.
//   singletons  Good-Turing: the groups with one member game, over the games
//               replayed. It estimates the chance that the next game shows a
//               group not yet seen; near 0 means the family stopped finding
//               new mismatches.
//   chao1       Chao1 estimate of the family's total groups: S + f1^2/(2 f2),
//               or S + f1(f1 - 1)/2 when f2 is 0, where S is the groups seen
//               and f1, f2 those with one and two member games.
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl } from './lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
// The corpus pool's games that no batches.json entry made
// (README.md, "Phase II corpus"): the gate's pilot games and the Phase I
// challenge cases. They come after every generator batch so that they take
// no credit from one.
export const EXTRA_ENTRIES = ['bot-long-natural-short', 'strong-bot-short', 'pilots-b13', 'pilots-b14', 'challenges'];
// Fewer late-half games than this say too little to call a family saturated.
export const MIN_LATE_GAMES = 10;
// A late-half rate under this share of the median rate counts as saturated.
export const SATURATED_SHARE = 0.1;
const MS_PER_HOUR = 3600 * 1000;

export function entryOf(id, order) {
    let best = null;
    for (const e of order) if (id.startsWith(`${e}-`) && (!best || e.length > best.length)) best = e;
    return best ?? 'other';
}

// agg.mjs writes ids and families as JSON; the tracker's copies of some
// batches hold them as Python reprs ("['g1', 'g2']", "{'f': 6}").
function reprList(v) { return Array.isArray(v) ? v : [...String(v).matchAll(/'([^']*)'/gu)].map((m) => m[1]); }
// One agg summary as {games: {family: games in the replay}, groups: [{key, ids}]}.
export function parseAgg(summary) {
    const games = {};
    for (const [k, v] of Object.entries(summary.counts || {})) if (k !== 'overall') games[k] = v.games;
    const groups = (summary.groups || []).filter((g) => g.category !== 'cfail').map((g) => ({ key: g.key, ids: reprList(g.ids) }));
    if (summary.groupCount != null && summary.groupCount > (summary.groups || []).length) throw new Error(`agg summary lists ${summary.groups.length} of ${summary.groupCount} groups; rerun agg.mjs with a larger --top`);
    return { games, overall: summary.counts?.overall?.games ?? null, groups };
}

// The yield table. games: [{id, family, ms, gains: Set|array|null}];
// groupsByEntry: {entry: parseAgg() result}; order: entry names, earliest
// first. Returns {rows, entries, unresolved}: one row per (entry, family),
// one per entry, and the group member ids that matched no game.
export function yieldTable(games, groupsByEntry, order) {
    const byEntry = new Map();
    for (const g of games) {
        const e = entryOf(g.id, order);
        if (!byEntry.has(e)) byEntry.set(e, []);
        byEntry.get(e).push(g);
    }
    const entries = [...order.filter((e) => byEntry.has(e)), ...(byEntry.has('other') ? ['other'] : [])];
    const linesBefore = new Set();
    const keysBefore = new Set();
    const rows = [];
    const entryRows = [];
    const unresolved = [];
    for (const entry of entries) {
        const list = byEntry.get(entry);
        const idsHere = new Map(list.map((g) => [g.id, g]));
        const agg = groupsByEntry[entry] ?? null;
        // Group members by full id; a group is new when its key is.
        const newGroupsOf = new Map(); // game id -> keys of new groups it is in
        const groupOf = new Map(); // game id -> key of its group
        const keysHere = new Set();
        let entryNewGroups = null;
        if (agg) {
            entryNewGroups = new Set();
            for (const grp of agg.groups) {
                keysHere.add(grp.key);
                for (const short of grp.ids) {
                    const id = `${entry}-${short}`;
                    if (!idsHere.has(id)) { unresolved.push(id); continue; }
                    groupOf.set(id, grp.key);
                    if (keysBefore.has(grp.key)) continue;
                    entryNewGroups.add(grp.key);
                    if (!newGroupsOf.has(id)) newGroupsOf.set(id, new Set());
                    newGroupsOf.get(id).add(grp.key);
                }
            }
        }
        const families = new Map();
        for (const g of list) {
            if (!families.has(g.family)) families.set(g.family, []);
            families.get(g.family).push(g);
        }
        const entryLines = new Set();
        let entryMs = 0;
        for (const [family, fg] of [...families].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
            fg.sort((a, b) => a.id.localeCompare(b.id));
            const half = Math.ceil(fg.length / 2);
            const lines = new Set();
            const firstLines = new Set();
            let ms = 0; let lateMs = 0; let measured = 0;
            fg.forEach((g, i) => {
                ms += g.ms;
                if (i >= half) lateMs += g.ms;
                if (!g.gains) return;
                measured++;
                for (const l of g.gains) {
                    if (linesBefore.has(l)) continue;
                    lines.add(l);
                    if (i < half) firstLines.add(l);
                }
            });
            const lateLines = new Set();
            fg.forEach((g, i) => { if (i >= half && g.gains) for (const l of g.gains) if (!linesBefore.has(l) && !firstLines.has(l)) lateLines.add(l); });
            for (const l of lines) entryLines.add(l);
            entryMs += ms;
            const row = {
                entry, family, games: fg.length, measuredGames: measured, coreHours: ms / MS_PER_HOUR,
                newLines: lines.size, lateGames: fg.length - half, lateCoreHours: lateMs / MS_PER_HOUR, lateNewLines: lateLines.size,
                groupGames: null, groupCoreHours: null, newGroups: null, lateNewGroups: null, singletons: null, chao1: null,
            };
            if (agg) {
                // The first replay may cover part of a batch (batch 5's
                // covered 1,203 of 3,000 games). Its cost is the family's
                // mean cost per game times the games agg counted.
                row.groupGames = agg.games[family] ?? 0;
                row.groupCoreHours = fg.length ? (ms / fg.length) * row.groupGames / MS_PER_HOUR : 0;
                const keys = new Set(); const firstKeys = new Set();
                fg.forEach((g, i) => { for (const k of newGroupsOf.get(g.id) ?? []) { keys.add(k); if (i < half) firstKeys.add(k); } });
                row.newGroups = keys.size;
                Object.assign(row, unseenGroups(fg.map((g) => groupOf.get(g.id)).filter(Boolean), row.groupGames));
                // The late half is known only when the replay covered every
                // game of the family.
                row.lateNewGroups = row.groupGames === fg.length ? [...keys].filter((k) => !firstKeys.has(k)).length : null;
            }
            rows.push(row);
        }
        entryRows.push({
            entry, family: null, games: list.length, coreHours: entryMs / MS_PER_HOUR, newLines: entryLines.size,
            groupGames: agg ? agg.overall : null, newGroups: entryNewGroups ? entryNewGroups.size : null,
            groupCoreHours: agg ? rows.filter((r) => r.entry === entry).reduce((s, r) => s + r.groupCoreHours, 0) : null,
        });
        for (const g of list) if (g.gains) for (const l of g.gains) linesBefore.add(l);
        for (const k of keysHere) keysBefore.add(k);
    }
    markSaturated(rows);
    return { rows, entries: entryRows, unresolved };
}

// Good-Turing singleton share and Chao1 total (see the header) from the
// group key of each failing game of one family, out of replayed games.
export function unseenGroups(keys, replayed) {
    const members = new Map();
    for (const k of keys) members.set(k, (members.get(k) ?? 0) + 1);
    const seen = members.size;
    const f1 = [...members.values()].filter((n) => n === 1).length;
    const f2 = [...members.values()].filter((n) => n === 2).length;
    return { singletons: replayed ? f1 / replayed : null, chao1: seen + (f2 ? (f1 * f1) / (2 * f2) : (f1 * (f1 - 1)) / 2) };
}

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null; };
// Sets each row's saturated to true, false, or null when its late half has
// fewer than MIN_LATE_GAMES games (see the header).
export function markSaturated(rows) {
    const big = rows.filter((r) => r.lateGames >= MIN_LATE_GAMES && r.lateCoreHours > 0);
    const reference = big.filter((r) => !EXTRA_ENTRIES.includes(r.entry) && r.entry !== 'other');
    const lineRate = (r) => r.lateNewLines / r.lateCoreHours;
    const groupRate = (r) => r.lateNewGroups / r.lateCoreHours;
    const lineMedian = median(reference.map(lineRate));
    const groupMedian = median(reference.filter((r) => r.lateNewGroups != null).map(groupRate));
    for (const r of rows) {
        if (!big.includes(r)) { r.saturated = null; continue; }
        const lowLines = lineRate(r) < SATURATED_SHARE * lineMedian;
        const lowGroups = r.lateNewGroups == null || r.lateNewGroups <= 1 || groupRate(r) < SATURATED_SHARE * groupMedian;
        r.saturated = lowLines && lowGroups;
    }
    return { lineMedian, groupMedian };
}

// --weights for the next batch from the yield rows of the named entries.
// For each family, the row of the latest entry (in rows' order) that has it.
// Its marginal yield is the share of all those families' late-half new lines
// it found, averaged with its share of their late-half new groups when every
// family has group figures; its rate is that yield per late-half core-hour.
// A rate under floor times the mean rate is raised to it, so that no family
// stops being tried. A family with no row, or with a late half of fewer than
// MIN_LATE_GAMES games, whose rate would be noise, gets the mean rate. Each
// family's share of core-hours is its rate over the sum of rates, and its
// share of games is that share over its mean cost per game, rounded to whole
// weights that average 10, each at least 1, so a floored family's weight
// stays distinct from an average one's.
export function nextWeights(rows, { entries, families = null, floor = 0.1 }) {
    const latest = new Map();
    for (const r of rows) if (entries.includes(r.entry) && (!families || families.includes(r.family))) latest.set(r.family, r);
    const names = families ?? [...latest.keys()];
    const measured = names.filter((f) => latest.has(f) && latest.get(f).lateGames >= MIN_LATE_GAMES);
    const useGroups = measured.length > 0 && measured.every((f) => latest.get(f).lateNewGroups != null);
    const sumLines = measured.reduce((s, f) => s + latest.get(f).lateNewLines, 0);
    const sumGroups = useGroups ? measured.reduce((s, f) => s + latest.get(f).lateNewGroups, 0) : 0;
    const rate = new Map();
    for (const f of measured) {
        const r = latest.get(f);
        const shares = [];
        if (sumLines > 0) shares.push(r.lateNewLines / sumLines);
        if (useGroups && sumGroups > 0) shares.push(r.lateNewGroups / sumGroups);
        const yieldShare = shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : 0;
        rate.set(f, r.lateCoreHours > 0 ? yieldShare / r.lateCoreHours : 0);
    }
    const mean = measured.length ? [...rate.values()].reduce((a, b) => a + b, 0) / measured.length : 1;
    const out = [];
    for (const f of names) {
        const r = latest.get(f);
        const raw = rate.has(f) ? rate.get(f) : null; // null: given the mean
        const used = raw == null ? mean : Math.max(raw, floor * mean);
        const hoursPerGame = r && r.games ? r.coreHours / r.games : null;
        out.push({ family: f, entry: r?.entry ?? null, rate: raw, usedRate: used, hoursPerGame });
    }
    const sumRate = out.reduce((s, x) => s + x.usedRate, 0) || 1;
    for (const x of out) x.coreHourShare = x.usedRate / sumRate;
    // A family with no cost figure is costed at the mean of the others.
    const known = out.filter((x) => x.hoursPerGame);
    const meanCost = known.length ? known.reduce((s, x) => s + x.hoursPerGame, 0) / known.length : 1;
    for (const x of out) x.gameShare = x.coreHourShare / (x.hoursPerGame || meanCost);
    const sumGames = out.reduce((s, x) => s + x.gameShare, 0) || 1;
    for (const x of out) x.weight = Math.max(1, Math.round(10 * out.length * x.gameShare / sumGames));
    return { useGroups, families: out, arg: out.map((x) => `${x.family}:${x.weight}`).join(',') };
}

// ---------------------------------------------------------------- command line
function multi(args, flag) { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === flag) out.push(args[i + 1]); return out; }
function one(args, flag, d) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : d; }
const fmt = (x, d = 1) => (x == null ? 'no data' : Number.isInteger(x) ? String(x) : x.toFixed(d));
const per = (n, h) => (n == null || !h ? null : n / h);

function report(args) {
    const order = (one(args, '--order', '') || [...JSON.parse(fs.readFileSync(path.join(HERE, 'batches.json'), 'utf8')).map((b) => b.id), ...EXTRA_ENTRIES].join(',')).split(',');
    // A game listed in more than one results file keeps its first row.
    const cost = new Map();
    for (const f of multi(args, '--results')) for (const r of readJsonl(f)) if (!cost.has(r.id)) cost.set(r.id, r);
    const gains = new Map();
    for (const f of multi(args, '--gains')) for (const r of readJsonl(f)) if (!gains.has(r.id)) gains.set(r.id, r.gains ?? null);
    const games = [...cost.values()].map((r) => ({ id: r.id, family: r.family, ms: r.recordMs ?? 0, gains: gains.get(r.id) ?? null }));
    const groupsByEntry = {};
    for (const spec of multi(args, '--groups')) {
        const [entry, file] = spec.split(/=(.*)/su);
        groupsByEntry[entry] = parseAgg(JSON.parse(fs.readFileSync(file, 'utf8')));
    }
    const t = yieldTable(games, groupsByEntry, order);
    if (t.unresolved.length) console.log(`warning: ${t.unresolved.length} group member ids match no game in --results (first: ${t.unresolved.slice(0, 5).join(', ')})`);
    const head = ['entry', 'family', 'games', 'core-h', 'new lines', 'lines/core-h', 'late games', 'late new lines', 'late lines/core-h', 'replayed', 'new groups', 'groups/core-h', 'late new groups', 'singletons', 'chao1', 'saturated'];
    const lines = [`| ${head.join(' | ')} |`, `| ${head.map((h, i) => (i < 2 || i === head.length - 1 ? '---' : '---:')).join(' | ')} |`];
    for (const e of t.entries) {
        lines.push(`| **${e.entry}** | all | ${e.games} | ${fmt(e.coreHours, 2)} | ${e.newLines} | ${fmt(per(e.newLines, e.coreHours), 0)} | | | | ${fmt(e.groupGames)} | ${fmt(e.newGroups)} | ${fmt(per(e.newGroups, e.groupCoreHours), 1)} | | | | |`);
        for (const r of t.rows.filter((x) => x.entry === e.entry)) {
            lines.push(`| ${r.entry} | ${r.family} | ${r.games} | ${fmt(r.coreHours, 2)} | ${r.newLines} | ${fmt(per(r.newLines, r.coreHours), 0)} | ${r.lateGames} | ${r.lateNewLines} | ${fmt(per(r.lateNewLines, r.lateCoreHours), 0)} | ${fmt(r.groupGames)} | ${fmt(r.newGroups)} | ${fmt(per(r.newGroups, r.groupCoreHours), 1)} | ${fmt(r.lateNewGroups)} | ${fmt(r.singletons, 3)} | ${fmt(r.chao1, 0)} | ${r.saturated == null ? 'few games' : r.saturated ? 'yes' : 'no'} |`);
        }
    }
    console.log(lines.join('\n'));
    const out = one(args, '--json', null);
    if (out) fs.writeFileSync(out, `${JSON.stringify({ order, ...t }, null, 1)}\n`);
}

function weights(args) {
    const rep = JSON.parse(fs.readFileSync(one(args, '--report'), 'utf8'));
    const entries = one(args, '--entries', '').split(',').filter(Boolean);
    if (!entries.length) throw new Error('--entries is required');
    const families = one(args, '--families', '') ? one(args, '--families').split(',') : null;
    const w = nextWeights(rep.rows, { entries, families, floor: Number(one(args, '--floor', '0.1')) });
    console.log(`measure: late-half new lines${w.useGroups ? ' and late-half new groups (mean of the two shares)' : ' only (some family has no group figures)'}`);
    console.log('family       entry                          rate  used  core-h share  core-h/game  weight');
    for (const x of w.families) console.log(`${x.family.padEnd(12)} ${String(x.entry ?? 'no data').padEnd(30)} ${fmt(x.rate, 2).padStart(5)} ${fmt(x.usedRate, 2).padStart(5)} ${(100 * x.coreHourShare).toFixed(1).padStart(12)}% ${fmt(x.hoursPerGame, 5).padStart(11)} ${String(x.weight).padStart(6)}`);
    console.log(`--weights ${w.arg}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const [cmd, ...rest] = process.argv.slice(2);
    if (cmd === 'report') report(rest);
    else if (cmd === 'weights') weights(rest);
    else { console.error('usage: node family-yield.mjs report|weights ... (see the header)'); process.exit(2); }
}
