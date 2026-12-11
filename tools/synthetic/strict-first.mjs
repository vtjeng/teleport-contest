// Replay recordings through phase2-adapter.mjs, as scripts/phase2-replay.mjs
// does, and print each one's first mismatch by its strict (Phase II)
// comparison, as a run.mjs-style row that group-key.mjs groupKey() reads:
// per step, the PRNG calls, then the screen and cursor, then the animation
// frames. The failure-neighbourhood pilot scored its games with it because
// js-replay.mjs reported false first mismatches on 11 December 2026 (the DEC
// line-drawing set, among others): of 137 seed games js-replay.mjs called
// failing, this found 5 failing. Use js-replay.mjs again once it agrees.
// Usage: REPO=<checkout> node strict-first.mjs <recording>... > rows.jsonl
// A row's id is the recording's basename; character.name comes from the rc.
// Recordings run one after another in this process.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const REPO = path.resolve(process.env.REPO || process.cwd());
const imp = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const { launchConfig, memoryStorage, phase2Cells, strictScreensEqual, recordedCursor } = await imp('scripts/phase2-replay.mjs');
const { createSession } = await imp('phase2-adapter.mjs');
const { normalizeSession } = await imp('frozen/session_loader.mjs');

const RNG_RE = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(/u;
const norm = (e) => String(e ?? '').replace(/\s*@\s.*$/u, '').replace(/^\d+\s+/u, '').trim();
const rowText = (cells, r) => (cells?.[r] ?? []).map((c) => c.ch).join('').trimEnd();

async function firstMismatch(file) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { segments } = normalizeSession(raw);
    const storage = memoryStorage();
    // A segment without configfile_path was recorded with the recorder's
    // temporary HOME, which C prints in the rc-error count and the options
    // help; the port is given that path, as js-replay.mjs substitutes it.
    const homeRc = (JSON.stringify(raw).match(/\/[\w./-]*nh-rec-[A-Za-z0-9]{6}\/home\/\.nethackrc/u) || [])[0] ?? null;
    const name = (String(raw.segments?.[0]?.nethackrc ?? '').match(/name:([^,\n]+)/u) || [])[1] ?? null;
    const row = { id: path.basename(file).replace(/\.session\.json$/u, ''), character: { name }, status: 'pass' };
    for (const [si, segment] of segments.entries()) {
        const obs = [];
        let session = null; let error = null;
        try {
            const opened = await createSession(launchConfig(segment, { dst: false, configfile: homeRc }), { storage });
            session = opened.session;
            obs.push(opened.observation);
            for (const key of [...(segment.moves || '')]) {
                if (obs.at(-1).phase === 'terminal') break;
                obs.push(await session.step(key));
            }
            if (session.segmentError) error = session.segmentError.message;
        } catch (e) { error = String(e?.stack || e); } finally { await session?.close(); }
        for (const [i, step] of segment.steps.entries()) {
            const o = obs[i];
            const where = { segment: si, step: i, key: step.key ?? null };
            if (!o) return { ...row, status: error ? 'crash' : 'fail', failKind: 'screen', crash: error ? { message: error, site: '' } : null, jsError: error, first: { kind: 'screen', ...where, cellKind: 'js-missing' } };
            const c = (step.rng || []).filter((e) => RNG_RE.test(e));
            const j = (o.rng || []).filter((e) => RNG_RE.test(norm(e)) || RNG_RE.test(e));
            const n = Math.max(c.length, j.length);
            for (let k = 0; k < n; k++) {
                if (norm(c[k]) !== norm(j[k])) {
                    const caller = c[k] ? (String(c[k]).match(/@\s*(.*)$/u) || [])[1] ?? null : null;
                    return { ...row, status: 'fail', failKind: 'rng', jsRngHit: caller ? null : { site: 'extra JS call' }, first: { kind: 'rng', ...where, cEntry: c[k] ?? null, cCaller: caller, jsEntry: j[k] ?? null } };
                }
            }
            const want = { cells: phase2Cells(step.screen), cursor: recordedCursor(step) ?? { row: 0, col: 0, visible: true } };
            if (!strictScreensEqual(o.screen, want)) {
                for (let r = 0; r < 24; r++) {
                    if (isDeepStrictEqual(o.screen.cells[r], want.cells[r])) continue;
                    const cr = rowText(want.cells, r); const jr = rowText(o.screen.cells, r);
                    let col = 0; while (col < 80 && isDeepStrictEqual(o.screen.cells[r][col], want.cells[r][col])) col++;
                    return { ...row, status: 'fail', failKind: 'screen', first: { kind: 'screen', ...where, row: r, column: col, cellKind: cr === jr ? 'attr' : 'char', cRow: cr, jsRow: jr, cTop: rowText(want.cells, 0), jsTop: rowText(o.screen.cells, 0) } };
                }
                return { ...row, status: 'fail', failKind: 'cursor', first: { kind: 'cursor', ...where, cCursor: want.cursor, jsCursor: o.screen.cursor, cTop: rowText(want.cells, 0) } };
            }
            for (const [f, frame] of (step.animation_frames || []).entries()) {
                const got = o.animationFrames?.[f];
                const wantF = { cells: phase2Cells(frame.screen), cursor: Array.isArray(frame.cursor) ? { row: frame.cursor[1], col: frame.cursor[0], visible: true } : got?.cursor };
                if (!got || !strictScreensEqual(got, wantF)) {
                    let r = 0; while (r < 24 && got && isDeepStrictEqual(got.cells[r], wantF.cells[r])) r++;
                    return { ...row, status: 'fail', failKind: 'anim', first: { kind: 'anim', ...where, frame: f, row: got ? r : null, cRow: rowText(wantF.cells, r), jsRow: got ? rowText(got.cells, r) : '' } };
                }
            }
        }
        if (error) return { ...row, status: 'crash', crash: { message: error, site: '' }, jsError: error, first: null };
    }
    return row;
}

for (const f of process.argv.slice(2)) {
    let r;
    try { r = await firstMismatch(f); } catch (e) { r = { id: path.basename(f).replace(/\.session\.json$/u, ''), status: 'jsRunnerError', jsRunnerError: String(e?.stack || e).slice(0, 1000) }; }
    process.stdout.write(`${JSON.stringify(r)}\n`);
}
