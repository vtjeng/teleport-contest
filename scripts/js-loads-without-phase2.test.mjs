// An ordinary game must load from js/ alone.
//
// js/livesnap.js, js/livesnap_import.js and js/livesnap_registry.js import
// the kit's JSON from ../phase2/state/. The Phase II judge serves phase2/,
// but index.html and any host that serves only js/ do not, and a static
// import of those modules from the game's entry makes every game fail to
// load: on 2026-11-29 the leaderboard's browser check reported "Failed to
// fetch dynamically imported module: .../js/allmain.js" and 0 points for
// 0916a158e. js/jsmain.js therefore loads the importer only when a game
// starts from a Livesnap record. This test copies js/ and package.json, with
// no phase2/, and imports the entry points a browser game uses.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('js/jsmain.js and js/allmain.js load without phase2/', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'js-without-phase2-')));
    try {
        cpSync(join(ROOT, 'js'), join(dir, 'js'), { recursive: true });
        cpSync(join(ROOT, 'package.json'), join(dir, 'package.json'));
        // The two modules index.html's game reaches first; a failure names
        // the module that needed phase2/.
        for (const entry of ['js/jsmain.js', 'js/allmain.js']) {
            await assert.doesNotReject(import(pathToFileURL(join(dir, entry)).href), entry);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
