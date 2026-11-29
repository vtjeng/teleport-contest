#!/usr/bin/env node

// Fail when js/terminal.js, js/storage.js or js/isaac64.js differs from the
// copy the port has shipped since teleport@5055d6e65 (commit 52960eb25e).
// Phase I's judge replaced these three files with frozen/'s copies before
// scoring; Phase II's judge does not, so the committed copies are what runs.
// frozen/score.sh still copies frozen/'s versions over them and leaves them
// modified, and frozen/ differs (an extra Terminal.serialize(), a browser
// storage prefix), so this check stops that overlay from being committed.
// Change a pinned digest only together with a deliberate edit of its file.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

// sha256 of each file at 52960eb25e, the last commit that changed any of them.
export const PINNED = Object.freeze({
    'js/isaac64.js': '0e6f41b795f49e58f0d410785c8d14c8dd9d68ac9143ae68319bd555ea247d1e',
    'js/storage.js': 'a63c46c81fc54376baa5897e1940ebb6d024deec4ba0820b62b467068a89457e',
    'js/terminal.js': '77228f55c89e2e4628feab96fd2c49ae1fbbd51835b9a9dea920274c0ef994b0',
});

export function changedFixedFiles(root = ROOT) {
    return Object.entries(PINNED).filter(([path, digest]) =>
        createHash('sha256').update(readFileSync(join(root, path))).digest('hex') !== digest)
        .map(([path]) => path);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const changed = changedFixedFiles();
    if (changed.length) {
        console.error(`check-fixed-js: changed: ${changed.join(', ')}; restore them with`
            + ` git checkout -- ${changed.join(' ')}`);
        process.exitCode = 1;
    } else console.log(`check-fixed-js: ${Object.keys(PINNED).length} files equal their pinned digests`);
}
