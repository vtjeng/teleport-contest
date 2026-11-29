// Tally a results file (run.mjs) per game and per family: the screens and
// RNG calls the port matched, counted as the judge counts them
// (score-metrics.mjs), with tool failures kept apart from port results.
// Usage: node tally.mjs [--results results.jsonl] [--games] [--json out.json]
//   --games  also print one line per game.
//
// A row is a tool failure when C produced no recording (cfail: the recorder
// or the bot failed or timed out), when the worker died (workerError), or
// when the replay process did not report (jsRunnerError, jsTimeout); such a
// row says nothing about the port. Every other row compares the port with a
// recording: pass, hostOnly (a pass once host-bound strings are substituted),
// fail, crash or refusal.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, readJsonl } from './lib.mjs';

export const TOOL_FAILURES = new Set(['cfail', 'workerError', 'jsRunnerError', 'jsTimeout']);

// One family's (or the whole file's) totals: game counts by status, games
// fully matched, and matched/total screens and RNG calls over compared games.
export function summarize(rows) {
    const out = { games: rows.length, toolFailures: 0, compared: 0, fullyMatched: 0, status: {}, screens: { matched: 0, total: 0 }, rng: { matched: 0, total: 0 }, noMetrics: 0 };
    for (const r of rows) {
        out.status[r.status] = (out.status[r.status] || 0) + 1;
        if (TOOL_FAILURES.has(r.status)) { out.toolFailures++; continue; }
        out.compared++;
        if (r.status === 'pass' || r.status === 'hostOnly') out.fullyMatched++;
        if (!r.metrics) { out.noMetrics++; continue; }
        for (const k of ['screens', 'rng']) { out[k].matched += r.metrics[k].matched; out[k].total += r.metrics[k].total; }
    }
    return out;
}

const pct = (m) => (m.total ? `${(100 * m.matched / m.total).toFixed(1)}%` : '-');
const frac = (m) => `${m.matched}/${m.total} (${pct(m)})`;
export function describe(label, s) {
    return `${label}: ${s.games} games, ${s.toolFailures} tool failures, ${s.compared} compared, ${s.fullyMatched} fully matched; screens ${frac(s.screens)}, RNG ${frac(s.rng)}${s.noMetrics ? `, ${s.noMetrics} without metrics` : ''}; ${JSON.stringify(s.status)}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    const args = process.argv.slice(2);
    const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
    const rows = readJsonl(path.resolve(BASE, arg('--results', 'results.jsonl')));
    const families = [...new Set(rows.map((r) => r.family))].sort();
    const report = { all: summarize(rows), families: Object.fromEntries(families.map((f) => [f, summarize(rows.filter((r) => r.family === f))])) };
    console.log(describe('all', report.all));
    for (const f of families) console.log(describe(f, report.families[f]));
    if (args.includes('--games')) {
        for (const r of rows) {
            const m = r.metrics;
            const first = r.first ? ` first ${r.first.kind} at segment ${r.first.segment} step ${r.first.step}` : '';
            const why = TOOL_FAILURES.has(r.status) ? ` TOOL: ${String(r.cError || r.workerError || r.jsRunnerError || '').split('\n').filter(Boolean).at(-1) || ''}` : '';
            console.log(`${r.id} ${r.family} ${r.status} screens ${m ? frac(m.screens) : '-'} RNG ${m ? frac(m.rng) : '-'}${first}${why}`);
        }
    }
    const json = arg('--json', null);
    if (json) fs.writeFileSync(path.resolve(BASE, json), `${JSON.stringify(report, null, 1)}\n`);
}
