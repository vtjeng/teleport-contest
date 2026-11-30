// Lists changed (not purely added) normalized lines in Phase I files that were modified for
// Phase II: each 'c' hunk of GNU diff over the kit-normalized texts, old lines then new lines,
// with the added bytes the new lines cost. Use it to spot Phase I lines rewritten without a
// behaviour change, whose bytes a revert would save.
// Usage: node .cache/size/rewrites.mjs [file...]   (default: every modified js/ file)
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripCommentsAndNormalize } from '../../phase2/diff/code-delta.mjs';
const base = '1d9090a0b2a217932c32bb0ed9bde36c33c5149b';
const git = (...a) => execFileSync('git', a, { maxBuffer: 256 << 20 }).toString();
let files = process.argv.slice(2);
if (!files.length) files = git('diff', '--name-only', '--diff-filter=M', base, 'HEAD', '--', 'js').split('\n').filter(Boolean);
const tmp = mkdtempSync(join(tmpdir(), 'rw-'));
for (const f of files) {
    writeFileSync(join(tmp, 'a'), stripCommentsAndNormalize(f, git('show', `${base}:${f}`)));
    writeFileSync(join(tmp, 'b'), stripCommentsAndNormalize(f, git('show', `HEAD:${f}`)));
    let out; try { out = execFileSync('diff', ['--minimal', join(tmp, 'a'), join(tmp, 'b')], { maxBuffer: 256 << 20 }).toString(); } catch (e) { out = e.stdout.toString(); }
    const hunks = out.split(/^(?=\d)/m).filter((h) => /^\d+(,\d+)?c/.test(h));
    for (const h of hunks) {
        const added = h.split('\n').filter((l) => l.startsWith('> ')).reduce((s, l) => s + Buffer.byteLength(l) - 1, 0);
        console.log(`### ${f} ${h.split('\n')[0]}  +${added}\n${h.split('\n').slice(1).join('\n')}`);
    }
}
