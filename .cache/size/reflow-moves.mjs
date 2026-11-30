// Two kinds of free bytes in modified Phase I files:
//  reflow: a changed hunk whose old and new normalized text are equal once all whitespace is
//          removed (a line split or joined differently); restoring the Phase I breaks saves
//          the hunk's added bytes.
//  moved:  an added normalized line that equals a deleted line of the same file (code moved
//          within the file costs in full); listed with its bytes, for review.
// Usage: node .cache/size/reflow-moves.mjs [file...]
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripCommentsAndNormalize } from '../../phase2/diff/code-delta.mjs';
const base = '1d9090a0b2a217932c32bb0ed9bde36c33c5149b';
const git = (...a) => execFileSync('git', a, { maxBuffer: 256 << 20 }).toString();
let files = process.argv.slice(2);
if (!files.length) files = git('diff', '--name-only', '--diff-filter=M', base, 'HEAD', '--', 'js', 'phase2-adapter.mjs').split('\n').filter(Boolean);
const tmp = mkdtempSync(join(tmpdir(), 'rm-'));
let reflowTotal = 0, movedTotal = 0;
for (const f of files) {
    writeFileSync(join(tmp, 'a'), stripCommentsAndNormalize(f, git('show', `${base}:${f}`)));
    writeFileSync(join(tmp, 'b'), stripCommentsAndNormalize(f, git('show', `HEAD:${f}`)));
    let out; try { out = execFileSync('diff', ['--minimal', join(tmp, 'a'), join(tmp, 'b')], { maxBuffer: 256 << 20 }).toString(); } catch (e) { out = e.stdout.toString(); }
    const hunks = out.split(/^(?=\d)/m).filter(Boolean);
    const deleted = new Map();
    for (const h of hunks) for (const l of h.split('\n')) if (l.startsWith('< ')) deleted.set(l.slice(2), (deleted.get(l.slice(2)) ?? 0) + 1);
    for (const h of hunks) {
        const old = h.split('\n').filter((l) => l.startsWith('< ')).map((l) => l.slice(2));
        const neu = h.split('\n').filter((l) => l.startsWith('> ')).map((l) => l.slice(2));
        const bytes = neu.reduce((s, l) => s + Buffer.byteLength(l) + 1, 0);
        if (old.length && neu.length && old.join('').replace(/\s/g, '') === neu.join('').replace(/\s/g, '')) {
            reflowTotal += bytes;
            console.log(`reflow +${bytes} ${f} ${h.split('\n')[0]}\n  - ${old.join('\n  - ')}\n  + ${neu.join('\n  + ')}`);
            continue;
        }
        for (const l of neu) {
            if (l.length > 12 && deleted.get(l) > 0) {
                deleted.set(l, deleted.get(l) - 1);
                movedTotal += Buffer.byteLength(l) + 1;
                console.log(`moved +${Buffer.byteLength(l) + 1} ${f} ${h.split('\n')[0]}: ${l.slice(0, 110)}`);
            }
        }
    }
}
console.log(`reflow total ${reflowTotal}; moved total ${movedTotal}`);
