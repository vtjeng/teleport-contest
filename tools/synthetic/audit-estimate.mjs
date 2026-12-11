// Estimate what the audited port filter keeps and loses, from the games it
// sent to C (README.md, "Audited port filter").
//
// audit-sample.mjs sends each candidate game to C with a known probability:
// p (default 1) when the port predicted it worthwhile, epsilon when it did
// not, and logs that probability (pi) with the game. Weighting each recorded
// game by 1/pi (Horvitz-Thompson) gives unbiased estimates of totals over all
// candidates, recorded or not (Zrnic and Candes, "Active Statistical
// Inference", 2024). Only totals are unbiased; a ratio of two totals (a
// recall, a yield) is consistent but not exactly unbiased.
//
// Usage:
//   node audit-estimate.mjs report --log <sample log.jsonl> --results <run.mjs results.jsonl>
//       [--gains <game-gains rows.jsonl> --targets <targets.json> --reference-gains <rows.jsonl>...]
//       [--groups <agg summary.json>] [--census] [--alpha 0.05] [--json <out.json>]
//   node audit-estimate.mjs simulate --log <log> --results <results> ... --draws 1000
//
// Inputs:
//   --log       audit-sample.mjs rows: id, family, predicted, pi, selected.
//   --results   run.mjs rows of the recorded games: id, status, recordMs.
//               recordMs is the cost, as in family-yield.mjs: one worker's
//               wall-clock time recording the game in C.
//   --gains     game-gains.mjs rows (indices into --targets). A line is open
//               when no --reference-gains row ran it; a game's open lines are
//               its gains that are open. The reference is a fixed set of
//               games recorded earlier (for a new batch, every game already
//               recorded), so that a game's label does not depend on which
//               other candidates were sampled. Every gains file must index
//               the same --targets; an index past its end stops the script.
//   --verdicts  scripts/phase2-replay.mjs --json rows for the recorded
//               games, as cloud/vm.sh covreplay writes them. When given, a
//               recorded game passes when phase2-replay reports no error,
//               every C PRNG call matched, and every screen and animation
//               frame matched under the strict (Phase II) comparison
//               (strictVerdict()), instead of its run.mjs status; a game C
//               recorded but phase2-replay did not report counts as a tool
//               failure.
//   --host-results  run.mjs rows (JS_ONLY replays) of recorded games. A game
//               phase2-replay fails that run.mjs marks hostOnly passes: it
//               differs only where C printed the recorder's temporary HOME
//               (README.md, "Replay and tally"), which phase2-replay does not
//               substitute. A generated game without configfile_path shows it
//               in the options help.
//   --groups    agg.mjs output over run.mjs replays of the recorded games:
//               the first-mismatch group of each failing game.
//   --census    treat every row of --log as selected with pi = 1. Use it on
//               a pilot that recorded every candidate, to get the true
//               figures the sampled estimate should approach.
//
// Labels, each a property of one game alone:
//   line   the game ran at least one open target line.
//   fail   the port's replay of the recording did not match it (status
//          fail or crash; a pass after host substitution counts as a pass).
//   any    line or fail.
// A game that C failed to record (cfail and the other tool failures of
// tools/synthetic/README.md, "Replay and tally") has no label and is left out
// of every figure; the report counts them.
//
// For each family and overall, per label:
//   recall   the share of the label's positive games that the port accepted:
//            A / (A + B), A and B the positive games among accepted and
//            rejected candidates. With pi = 1 for accepted games, A is known
//            exactly. B is estimated from the rejected games C recorded,
//            b of them positive: b ~ Binomial(B, epsilon). The interval
//            inverts that binomial for B (and for A when p < 1, each at
//            alpha/2, Bonferroni) and maps the bounds to recall.
//   yield    positive games per C core-hour, with the filter (the accepted
//            games alone) and without it (every candidate), both
//            Horvitz-Thompson estimates of positive games over cost.
// And per family: candidates, accepted, recorded, recorded core-hours, the
// estimated core-hours of every candidate and of the accepted ones, and the
// core-hours saved (the estimated cost of the candidates not recorded).
//
// Distinct new lines and groups are not sums over games, so they have no
// Horvitz-Thompson estimate. The report gives the distinct open lines (and
// groups) of the accepted games, exact when p = 1; those of every recorded
// game; and those seen only in recorded rejected games, which are found only
// through the audit. A line seen only there was run by m rejected games, of
// which the audit saw a ~ Binomial(m, epsilon); the approximate count of
// such lines over all candidates weights each by 1 / (1 - (1 - epsilon)^m),
// with m estimated as max(1, a / epsilon). It is labelled approximate.
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl } from './lib.mjs';

const MS_PER_HOUR = 3600 * 1000;
export const LABELS = ['line', 'fail', 'any'];
// run.mjs statuses whose game was recorded and compared (README.md,
// "Replay and tally"); the others are tool failures with no label.
const COMPARED = new Set(['pass', 'hostOnly', 'fail', 'crash', 'refusal']);
const FAILED = new Set(['fail', 'crash', 'refusal']);

// ---------------------------------------------------------------- binomial
function logAdd(a, b) {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    return Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
}
// log P(X <= k) for X ~ Binomial(n, p), summed in log space so that a large
// n with a small p does not underflow.
export function logBinomCdf(k, n, p) {
    if (k < 0) return -Infinity;
    if (k >= n) return 0;
    if (p <= 0) return 0;
    if (p >= 1) return -Infinity;
    let logPmf = n * Math.log1p(-p);
    let acc = logPmf;
    const r = Math.log(p) - Math.log1p(-p);
    for (let i = 0; i < k; i++) {
        logPmf += Math.log(n - i) - Math.log(i + 1) + r;
        acc = logAdd(acc, logPmf);
    }
    return Math.min(0, acc);
}
// P(X >= k) for X ~ Binomial(n, p).
export function binomSf(k, n, p) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    return 1 - Math.exp(logBinomCdf(k - 1, n, p));
}

// Interval for the unknown number of trials N, given x ~ Binomial(N, p) with
// p known, N between nMin and nMax (both known bounds). The two-sided
// interval at level 1 - alpha: the N for which neither tail beyond x has
// probability under alpha/2. Both tails are monotone in N, so each bound is
// found by bisection.
export function binomialNInterval(x, p, nMin, nMax, alpha = 0.05) {
    if (nMax < nMin) throw new Error(`no N between ${nMin} and ${nMax}`);
    if (p >= 1) return [x, x];
    const first = Math.max(nMin, x);
    // Upper: the largest N with P(X <= x | N) >= alpha/2. It falls as N
    // grows, and is 1 at N = x.
    let lo = first; let hi = nMax;
    while (lo < hi) {
        const mid = Math.floor((lo + hi + 1) / 2);
        if (Math.exp(logBinomCdf(x, mid, p)) >= alpha / 2) lo = mid; else hi = mid - 1;
    }
    const upper = lo;
    // Lower: the smallest N with P(X >= x | N) >= alpha/2. It rises with N.
    lo = first; hi = upper;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (binomSf(x, mid, p) >= alpha / 2) hi = mid; else lo = mid + 1;
    }
    return [lo, upper];
}

// Clopper-Pearson interval for a binomial proportion: x successes in n.
export function clopperPearson(x, n, alpha = 0.05) {
    if (n === 0) return [null, null];
    const solve = (f) => { let lo = 0; let hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (f(m)) hi = m; else lo = m; } return (lo + hi) / 2; };
    // Lower: the p at which P(X >= x) rises to alpha/2; upper: the p at
    // which P(X <= x) falls to alpha/2.
    const lower = x === 0 ? 0 : solve((p) => binomSf(x, n, p) >= alpha / 2);
    const upper = x === n ? 1 : solve((p) => Math.exp(logBinomCdf(x, n, p)) < alpha / 2);
    return [lower, upper];
}

// ---------------------------------------------------------------- estimator
// rows: [{id, family, predicted, pi, selected, compared, ms, labels: {line,
// fail, any}, lines: [open line ids], group: key|null}]; ms, labels, lines
// and group matter only for selected, compared rows.
// Returns {overall, families: {family: cell}}.
export function estimate(rows, { alpha = 0.05 } = {}) {
    const byFamily = new Map();
    for (const r of rows) {
        if (!byFamily.has(r.family)) byFamily.set(r.family, []);
        byFamily.get(r.family).push(r);
    }
    const families = {};
    for (const [f, rs] of [...byFamily].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) families[f] = cell(rs, alpha);
    return { overall: cell(rows, alpha), families };
}

function stratumPi(rs, which) {
    const pis = new Set(rs.map((r) => r.pi));
    if (pis.size > 1) throw new Error(`${which} candidates have ${pis.size} inclusion probabilities (${[...pis].join(', ')}); the exact interval needs one per stratum`);
    return pis.size ? [...pis][0] : null;
}

function cell(rows, alpha) {
    const acc = rows.filter((r) => r.predicted);
    const rej = rows.filter((r) => !r.predicted);
    const piA = stratumPi(acc, 'accepted');
    const piR = stratumPi(rej, 'rejected');
    const recA = acc.filter((r) => r.selected);
    const recR = rej.filter((r) => r.selected);
    // A selected game that C failed to record has no label. Its candidates
    // count as unknown: the bounds leave them out of the stratum.
    const lostA = recA.filter((r) => !r.compared).length;
    const lostR = recR.filter((r) => !r.compared).length;
    const okA = recA.filter((r) => r.compared);
    const okR = recR.filter((r) => r.compared);
    const ht = (rs, f) => rs.reduce((s, r) => s + f(r) / r.pi, 0);
    const msA = ht(recA, (r) => r.ms ?? 0); const msR = ht(recR, (r) => r.ms ?? 0);
    const recordedMs = [...recA, ...recR].reduce((s, r) => s + (r.ms ?? 0), 0);
    const out = {
        candidates: rows.length, accepted: acc.length, rejected: rej.length, piAccepted: piA, piRejected: piR,
        recordedAccepted: recA.length, recordedRejected: recR.length, toolFailures: lostA + lostR,
        recordedCoreHours: recordedMs / MS_PER_HOUR,
        // Horvitz-Thompson cost of all accepted, all rejected and all
        // candidates, and of those not recorded: the core-hours saved.
        acceptedCoreHours: msA / MS_PER_HOUR, rejectedCoreHours: msR / MS_PER_HOUR,
        allCoreHours: (msA + msR) / MS_PER_HOUR,
        savedCoreHours: (msA + msR - recordedMs) / MS_PER_HOUR,
        screenCoreHours: rows.reduce((s, r) => s + (r.screenMs ?? 0), 0) / MS_PER_HOUR,
        labels: {},
    };
    for (const label of LABELS) {
        const a = okA.filter((r) => r.labels[label]).length;
        const b = okR.filter((r) => r.labels[label]).length;
        const aHat = piA ? a / piA : 0;
        const bHat = piR ? b / piR : 0;
        // Known bounds on the true counts: at least the positives seen, at
        // most the stratum less the negatives seen.
        const negA = okA.length - a; const negR = okR.length - b;
        const split = piA != null && piA < 1 && piR != null && piR < 1;
        const level = split ? alpha / 2 : alpha;
        const [aLo, aHi] = piA == null ? [0, 0] : binomialNInterval(a, piA, a, acc.length - negA - lostA, level);
        const [bLo, bHi] = piR == null ? [0, 0] : binomialNInterval(b, piR, b, rej.length - negR - lostR, level);
        const ratio = (x, y) => (x + y > 0 ? x / (x + y) : null);
        out.labels[label] = {
            acceptedPositives: a, rejectedPositivesSeen: b,
            acceptedPositivesEst: aHat, rejectedPositivesEst: bHat, rejectedPositivesInterval: [bLo, bHi],
            recall: ratio(aHat, bHat), recallInterval: [ratio(aLo, bHi), ratio(aHi, bLo)],
            // With every candidate recorded (a census) the interval above is
            // a point. This one treats the census's positives as draws from
            // the generator and bounds the recall it would show on more.
            generatorRecallInterval: piA === 1 && piR === 1 ? clopperPearson(a, a + b, alpha) : null,
            yieldFiltered: msA ? aHat / (msA / MS_PER_HOUR) : null,
            yieldUnfiltered: msA + msR ? (aHat + bHat) / ((msA + msR) / MS_PER_HOUR) : null,
        };
    }
    out.distinctLines = distinct(okA, okR, piR, (r) => r.lines ?? []);
    out.distinctGroups = distinct(okA, okR, piR, (r) => (r.group ? [r.group] : []));
    return out;
}

// Distinct items (open lines, groups) of the accepted and recorded games; see
// the header for the approximate total.
function distinct(okA, okR, piR, itemsOf) {
    const inA = new Set(okA.flatMap(itemsOf));
    const auditHits = new Map();
    for (const r of okR) for (const x of new Set(itemsOf(r))) if (!inA.has(x)) auditHits.set(x, (auditHits.get(x) ?? 0) + 1);
    let approx = inA.size;
    for (const a of auditHits.values()) {
        const m = Math.max(1, a / piR);
        approx += 1 / (1 - (1 - piR) ** m);
    }
    return { accepted: inA.size, recorded: inA.size + auditHits.size, auditOnly: auditHits.size, allApprox: piR ? approx : null };
}

// ---------------------------------------------------------------- inputs
// The rows estimate() takes, from the sample log, run.mjs results and the
// optional gains and groups.
export function openLineSet(targetCount, referenceRows) {
    const run = new Uint8Array(targetCount);
    for (const r of referenceRows) for (const t of r.gains ?? []) {
        if (t >= targetCount) throw new Error(`${r.id}: gain index ${t} is past the ${targetCount} target lines; pass the targets.json the gains were measured against`);
        run[t] = 1;
    }
    return run;
}

export function buildRows(log, results, { gains = null, referenceRun = null, targetCount = null, groupOf = null, census = false, verdicts = null } = {}) {
    const res = new Map(results.map((r) => {
        // A C-only run (SYNTH_C_ONLY) marks each recorded game 'recorded'.
        if (!verdicts || !(r.status === 'recorded' || COMPARED.has(r.status))) return [r.id, r];
        const v = verdicts.get(r.id);
        return [r.id, { ...r, status: v == null ? 'noVerdict' : v ? 'pass' : 'fail' }];
    }));
    const gain = gains ? new Map(gains.map((r) => [r.id, r])) : null;
    return log.map((l) => {
        const selected = census ? true : l.selected;
        const pi = census ? 1 : l.pi;
        const r = selected ? res.get(l.id) : null;
        if (selected && !r) throw new Error(`${l.id} was selected but has no results row`);
        const compared = Boolean(r && COMPARED.has(r.status));
        let lines = null;
        if (compared && gain) {
            const g = gain.get(l.id);
            if (!g || !g.gains) throw new Error(`${l.id} was recorded but has no gains row`);
            for (const t of g.gains) if (t >= targetCount) throw new Error(`${l.id}: gain index ${t} is past the ${targetCount} target lines`);
            lines = g.gains.filter((t) => !referenceRun[t]);
        }
        const fail = compared && FAILED.has(r.status);
        const line = Boolean(lines && lines.length);
        return {
            id: l.id, family: l.family, predicted: l.predicted, pi, selected, compared,
            ms: r?.recordMs ?? null, screenMs: l.screenMs ?? null,
            labels: { line, fail, any: line || fail }, lines: lines ?? [],
            group: fail && groupOf ? groupOf.get(l.id) ?? null : null,
        };
    });
}

// A phase2-replay.mjs --json row's verdict. Its own `passed` also requires
// every screen to match through the frozen Phase I decoder; in the pilot of
// 11 December 2026 that comparison alone failed 1,791 of 8,900 games whose
// strict screens, cursors and PRNG calls all matched, so it is left out.
export function strictVerdict(row) {
    return !row.errors?.length && row.rng.matched === row.rng.total
        && row.strict.matched === row.strict.screens && row.strict.framesMatched === row.strict.frames;
}

// agg.mjs summary -> Map(game id -> group key). agg ids are the results ids.
export function groupMap(summary) {
    const m = new Map();
    for (const g of summary.groups || []) {
        if (g.category === 'cfail') continue;
        for (const id of g.ids) m.set(id, g.key);
    }
    if (summary.groupCount != null && summary.groupCount > (summary.groups || []).length) throw new Error(`agg summary lists ${summary.groups.length} of ${summary.groupCount} groups; rerun agg.mjs with a larger --top`);
    return m;
}

// Redraw the sampler's choice for each candidate with a new seed, on rows
// where every candidate was recorded (a census), and estimate each time:
// the spread of the estimates and how often each interval holds the census
// value.
export function simulate(censusRows, { epsilon, accept = 1, draws = 1000, seed = 1, alpha = 0.05 } = {}) {
    const truth = estimate(censusRows.map((r) => ({ ...r, selected: true, pi: 1 })), { alpha });
    let s = seed >>> 0;
    const rand = () => { s = (s + 0x9e3779b9) >>> 0; let z = s; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return ((z ^ (z >>> 16)) >>> 0) / 4294967296; };
    const stats = {};
    for (let d = 0; d < draws; d++) {
        const rows = censusRows.map((r) => {
            const pi = r.predicted ? accept : epsilon;
            return { ...r, pi, selected: rand() < pi };
        });
        const est = estimate(rows, { alpha });
        for (const [scope, c] of [['overall', est.overall], ...Object.entries(est.families)]) {
            const t = scope === 'overall' ? truth.overall : truth.families[scope];
            for (const label of LABELS) {
                const key = `${scope}/${label}`;
                const st = stats[key] ??= { scope, label, trueRecall: t.labels[label].recall, recalls: [], covered: 0, defined: 0, saved: [] };
                const e = c.labels[label];
                if (e.recall != null) st.recalls.push(e.recall);
                if (t.labels[label].recall != null && e.recallInterval[0] != null) {
                    st.defined++;
                    if (e.recallInterval[0] <= t.labels[label].recall + 1e-12 && t.labels[label].recall <= e.recallInterval[1] + 1e-12) st.covered++;
                }
                st.saved.push(c.savedCoreHours);
            }
        }
    }
    return Object.values(stats).map((st) => {
        const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
        return { scope: st.scope, label: st.label, trueRecall: st.trueRecall, meanRecall: mean(st.recalls), coverage: st.defined ? st.covered / st.defined : null, draws: st.defined, meanSavedCoreHours: mean(st.saved) };
    });
}

// ---------------------------------------------------------------- command line
function multi(args, flag) { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === flag) out.push(args[i + 1]); return out; }
function one(args, flag, d) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : d; }

function loadRows(args) {
    const log = multi(args, '--log').flatMap(readJsonl);
    const results = multi(args, '--results').flatMap(readJsonl);
    const opts = { census: args.includes('--census') };
    if (multi(args, '--gains').length) {
        const targets = JSON.parse(fs.readFileSync(one(args, '--targets'), 'utf8')).lines;
        if (!targets) throw new Error('--gains needs --targets');
        opts.targetCount = targets.length;
        opts.gains = multi(args, '--gains').flatMap(readJsonl);
        opts.referenceRun = openLineSet(targets.length, multi(args, '--reference-gains').flatMap(readJsonl));
    }
    const verdicts = one(args, '--verdicts', null);
    const hostOnly = new Set(multi(args, '--host-results').flatMap(readJsonl).filter((r) => r.status === 'hostOnly').map((r) => r.id));
    if (verdicts) opts.verdicts = new Map(readJsonl(verdicts).filter((r) => r.session).map((r) => {
        const id = r.session.replace(/\.session\.json$/u, '');
        return [id, strictVerdict(r) || hostOnly.has(id)];
    }));
    const groups = one(args, '--groups', null);
    if (groups) opts.groupOf = groupMap(JSON.parse(fs.readFileSync(groups, 'utf8')));
    return buildRows(log, results, opts);
}

const fmt = (x, d = 3) => (x == null ? 'n/a' : Number.isInteger(x) ? String(x) : x.toFixed(d));

function printReport(est) {
    const head = ['scope', 'cands', 'accepted', 'recorded', 'tool fails', 'rec core-h', 'all core-h (est)', 'saved core-h (est)', 'screen core-h'];
    const lines = [`| ${head.join(' | ')} |`, `| ${head.map((h, i) => (i ? '---:' : '---')).join(' | ')} |`];
    const scopes = [['all', est.overall], ...Object.entries(est.families)];
    for (const [s, c] of scopes) lines.push(`| ${s} | ${c.candidates} | ${c.accepted} | ${c.recordedAccepted + c.recordedRejected} | ${c.toolFailures} | ${fmt(c.recordedCoreHours)} | ${fmt(c.allCoreHours)} | ${fmt(c.savedCoreHours)} | ${fmt(c.screenCoreHours)} |`);
    lines.push('');
    const h2 = ['scope', 'label', 'pos. accepted', 'pos. rejected seen', 'rejected pos. (est, CI)', 'recall', 'recall CI', 'yield filtered /core-h', 'yield unfiltered /core-h'];
    lines.push(`| ${h2.join(' | ')} |`, `| ${h2.map((h, i) => (i < 2 ? '---' : '---:')).join(' | ')} |`);
    for (const [s, c] of scopes) for (const label of LABELS) {
        const e = c.labels[label];
        const ci = e.generatorRecallInterval ?? e.recallInterval;
        lines.push(`| ${s} | ${label} | ${e.acceptedPositives} | ${e.rejectedPositivesSeen} | ${fmt(e.rejectedPositivesEst, 1)} [${e.rejectedPositivesInterval.join(', ')}] | ${fmt(e.recall)} | [${fmt(ci[0])}, ${fmt(ci[1])}]${e.generatorRecallInterval ? ' CP' : ''} | ${fmt(e.yieldFiltered, 1)} | ${fmt(e.yieldUnfiltered, 1)} |`);
    }
    lines.push('');
    const h3 = ['scope', 'lines: accepted', 'recorded', 'audit only', 'all (approx)', 'groups: accepted', 'recorded', 'audit only', 'all (approx)'];
    lines.push(`| ${h3.join(' | ')} |`, `| ${h3.map((h, i) => (i ? '---:' : '---')).join(' | ')} |`);
    for (const [s, c] of scopes) {
        const L = c.distinctLines; const G = c.distinctGroups;
        lines.push(`| ${s} | ${L.accepted} | ${L.recorded} | ${L.auditOnly} | ${fmt(L.allApprox, 1)} | ${G.accepted} | ${G.recorded} | ${G.auditOnly} | ${fmt(G.allApprox, 1)} |`);
    }
    console.log(lines.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const [cmd, ...args] = process.argv.slice(2);
    const alpha = Number(one(args, '--alpha', '0.05'));
    if (cmd === 'report') {
        const est = estimate(loadRows(args), { alpha });
        printReport(est);
        const out = one(args, '--json', null);
        if (out) fs.writeFileSync(out, `${JSON.stringify(est, null, 1)}\n`);
    } else if (cmd === 'simulate') {
        const rows = loadRows([...args, '--census']);
        const sim = simulate(rows, { epsilon: Number(one(args, '--epsilon', '0.05')), accept: Number(one(args, '--accept', '1')), draws: Number(one(args, '--draws', '1000')), seed: Number(one(args, '--seed', '1')), alpha });
        console.log('| scope | label | census recall | mean estimate | CI coverage | draws | mean saved core-h |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |');
        for (const s of sim) console.log(`| ${s.scope} | ${s.label} | ${fmt(s.trueRecall)} | ${fmt(s.meanRecall)} | ${fmt(s.coverage)} | ${s.draws} | ${fmt(s.meanSavedCoreHours)} |`);
    } else {
        console.error('usage: node audit-estimate.mjs report|simulate ... (see the header)');
        process.exit(2);
    }
}
