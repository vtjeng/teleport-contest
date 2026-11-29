// Every screen of one game the JS port draws differently from C, counted as
// the judge counts screens (score-metrics.mjs countMetrics(): the screen
// visually, then the cursor), with the zero-based (segment, step) of each,
// whether the game ends matching (the difference heals), and the differing
// rows of the first few.
// Usage: REPO=<worktree> node diag23.mjs <recording> [--rows N] [--json out.json]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BASE, screenText } from './lib.mjs';
import { REPO } from './repo.mjs';

process.env.TMPDIR = path.join(BASE, 'tmp');
const args = process.argv.slice(2);
const recPath = args[0];
const ROWS = args.includes('--rows') ? Number(args[args.indexOf('--rows') + 1]) : 3;
const OUT = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { createScoringWorkspace, removeScoringWorkspace } = await imp('scripts/scoring-workspace.mjs');
const { runJsSession } = await imp('scripts/diff-fresh.mjs');
const root = createScoringWorkspace(path.join(REPO, 'sessions'), []);
try {
    const { decodeScreen, diffCell, ROWS_24, COLS_80 } = await import(pathToFileURL(path.join(root, 'frozen', 'screen-decode.mjs')).href);
    const { normalizeSession } = await import(pathToFileURL(path.join(root, 'frozen', 'session_loader.mjs')).href);
    const preDecode = (s) => String(s).replace(/Version\s+\d+\.\d+\.\d+[^\n]*/, '<<VERSION_BANNER>>').replace(/^\d{2}:\d{2}:\d{2}\.$/gm, '<time>.');
    const cellsDiffer = (a, b) => {
        const ga = decodeScreen(preDecode(a)); const gb = decodeScreen(preDecode(b)); const out = [];
        for (let r = 0; r < ROWS_24; r++) for (let c = 0; c < COLS_80; c++) if (diffCell(ga[r][c], gb[r][c])) out.push([r, c]);
        return out;
    };
    const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    const js = await runJsSession(rec, root);
    const c = [];
    normalizeSession(rec).segments.forEach((seg, si) => (seg.steps || []).forEach((st, k) => { if (st.screen) c.push({ si, k, screen: st.screen, cursor: st.cursor, key: st.key }); }));
    const diffs = [];
    for (let i = 0; i < c.length; i++) {
        const j = js.screens?.[i] ?? '';
        const cells = c[i].screen === j ? [] : cellsDiffer(c[i].screen, j);
        const jc = js.cursors?.[i];
        const curDiff = Array.isArray(c[i].cursor) && !(Array.isArray(jc) && jc[0] === c[i].cursor[0] && jc[1] === c[i].cursor[1] && jc[2] === c[i].cursor[2]);
        if (cells.length || curDiff) diffs.push({ index: i, segment: c[i].si, step: c[i].k, key: c[i].key, cells: cells.length, rows: [...new Set(cells.map(([r]) => r))], cursor: curDiff ? { c: c[i].cursor, js: jc } : null });
    }
    const last = c.length - 1;
    const res = { recording: recPath, screens: c.length, jsScreens: js.screens?.length ?? 0, jsError: js.error ? String(js.error).slice(0, 300) : null, differing: diffs.length, heals: !diffs.some((d) => d.index === last), diffs };
    console.log(`${path.basename(recPath)}: ${diffs.length} of ${c.length} screens differ; ${res.heals ? 'last screen matches' : 'last screen differs'}${res.jsError ? `; JS error ${res.jsError}` : ''}`);
    console.log(`  differing (segment, step): ${diffs.slice(0, 40).map((d) => `(${d.segment},${d.step})${d.cursor && !d.cells ? 'cur' : ''}`).join(' ')}${diffs.length > 40 ? ' ...' : ''}`);
    for (const d of diffs.slice(0, ROWS)) {
        const ct = screenText(c[d.index].screen); const jt = screenText(js.screens[d.index] || '');
        console.log(`  -- (${d.segment},${d.step}) key ${JSON.stringify(d.key)}: ${d.cells} cells${d.cursor ? `, cursor C ${JSON.stringify(d.cursor.c)} JS ${JSON.stringify(d.cursor.js)}` : ''}`);
        for (const r of d.rows.slice(0, 4)) { console.log(`     C  ${String(r).padStart(2)}|${ct[r]}`); console.log(`     JS ${String(r).padStart(2)}|${jt[r]}`); }
    }
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(res));
} finally { removeScoringWorkspace(root); }
process.exit(0);
