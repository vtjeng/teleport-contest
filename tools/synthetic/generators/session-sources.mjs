// Extract source segments from the fixed sessions (sessions/ and
// sessions/holdout/) into data/session-sources.json, which session-keys.mjs
// reads: per segment, its rc options (character removed), post-chargen moves,
// and whether it is a restore segment. The committed file was made from the
// Phase I sessions; rerunning this on the Phase II sessions writes a new one,
// and session-keys.mjs then generates different games for the same seed.
// Usage: node session-sources.mjs [--check] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import { gameStartStep, listSessionFiles, parseRc, screenText } from '../lib.mjs';
import { REPO } from '../repo.mjs';

const outIdx = process.argv.indexOf('--out');
const OUT = path.resolve(outIdx >= 0 ? process.argv[outIdx + 1] : path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'session-sources.json'));

const out = [];
for (const rel of listSessionFiles(REPO)) {
    const s = JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8'));
    s.segments.forEach((seg, si) => {
        const start = gameStartStep(seg.steps);
        const step0 = screenText(seg.steps[0].screen).join('\n');
        const restore = /Restoring save file|welcome back/iu.test(screenText(seg.steps[Math.max(start, 0)].screen).join('\n'));
        const rc = parseRc(seg.nethackrc);
        out.push({
            source: `${rel}#${si}`,
            restore,
            chargenKeys: start,
            name: rc.name,
            tokens: rc.tokens,
            otherLines: rc.otherLines,
            moves: start >= 0 ? seg.moves.slice(start) : seg.moves,
            fullRc: /role:/u.test(seg.nethackrc) && /race:/u.test(seg.nethackrc) && /gender:/u.test(seg.nethackrc) && /align:/u.test(seg.nethackrc) && /name:/u.test(seg.nethackrc),
        });
        if (process.argv.includes('--check')) {
            const o = out.at(-1);
            console.log(`${o.source} start=${start} full=${o.fullRc} restore=${restore} prefix=${JSON.stringify(seg.moves.slice(0, Math.max(start, 0)))} step0="${step0.split('\n').filter((l) => l.trim())[0]?.trim().slice(0, 60)}"`);
        }
    });
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`${out.length} source segments; ${out.reduce((a, o) => a + o.moves.length, 0)} keys`);
