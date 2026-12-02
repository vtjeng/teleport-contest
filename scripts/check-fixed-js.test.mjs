import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { changedFixedFiles, PINNED } from './check-fixed-js.mjs';

test('the committed fixed js files equal their pinned digests', () => {
    assert.deepEqual(changedFixedFiles(), []);
});

test('a copied frozen/ file over js/ is reported', (t) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'fixed-js-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const path of Object.keys(PINNED))
        cpSync(new URL(`../${path}`, import.meta.url), join(root, path), { recursive: true });
    // What frozen/score.sh does: overwrite js/terminal.js with frozen/'s copy.
    cpSync(new URL('../frozen/terminal.js', import.meta.url), join(root, 'js/terminal.js'));
    assert.deepEqual(changedFixedFiles(root), ['js/terminal.js']);
    // Any other edit is caught too: one appended byte in storage.js.
    writeFileSync(join(root, 'js/storage.js'), '\n', { flag: 'a' });
    assert.deepEqual(changedFixedFiles(root), ['js/storage.js', 'js/terminal.js']);
});
