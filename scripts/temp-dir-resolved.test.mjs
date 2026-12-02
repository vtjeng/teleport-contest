// Every test resolves the temporary folders it creates: realpathSync(mkdtempSync(...)).
//
// git, process.cwd() and the coordination scripts (worker-state.mjs and its
// callers) report resolved paths, and several of them compare a root they are
// given with one they read, as strings. On macOS os.tmpdir() is under
// /var/folders, a symlink to /private/var/folders, so an unresolved fixture root
// never equals the resolved one and those comparisons fail; on Linux the two
// are the same. On 2026-12-01, five test files failed on macOS for this reason
// alone (audit-worktree, implementation-handoff, initial-baseline, prep-handoff
// and work-queue: 45 tests) and passed with the path resolved.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Test files under scripts/ and tools/, skipping dependencies and caches.
function testFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return ['node_modules', '.cache'].includes(entry.name) ? [] : testFiles(path);
        return entry.name.endsWith('.test.mjs') ? [path] : [];
    });
}

// "file:line" for each mkdtempSync( call not written as realpathSync(mkdtempSync(.
export function unresolvedTempDirs(source, name) {
    const found = [];
    for (const match of source.matchAll(/mkdtempSync\(/g)) {
        if (source.slice(Math.max(0, match.index - 'realpathSync('.length), match.index) === 'realpathSync(') continue;
        found.push(`${name}:${source.slice(0, match.index).split('\n').length}`);
    }
    return found;
}

test('every test resolves the temporary folders it creates', () => {
    const self = fileURLToPath(import.meta.url);
    const files = [...testFiles(join(ROOT, 'scripts')), ...testFiles(join(ROOT, 'tools'))].filter((f) => f !== self);
    const found = files.flatMap((f) => unresolvedTempDirs(readFileSync(f, 'utf8'), relative(ROOT, f)));
    assert.deepEqual(found, [], 'wrap each call as realpathSync(mkdtempSync(...)); see the comment at the top of this file');
});

test('the scan finds an unresolved call and accepts a resolved one', () => {
    // A bare call is reported with its line; a wrapped one is not.
    const source = "const a = realpathSync(mkdtempSync(join(tmpdir(), 'a-')));\nconst b = mkdtempSync(join(tmpdir(), 'b-'));\n";
    assert.deepEqual(unresolvedTempDirs(source, 'x.test.mjs'), ['x.test.mjs:2']);
});
