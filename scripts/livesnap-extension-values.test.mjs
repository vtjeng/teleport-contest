// Every extension value js/livesnap.js writes is a JSON object.
//
// FIELDS.md section 1 types `extension-map` as a map of "registered
// extension object"s, and the schema requires a global extension's value to
// be an object. The judge's own validator applies this to every extension
// map: cycle 25 (3eacd53d) wrote the hero's view as an array in every
// export and every judged export failed (Livesnap 152 -> 100 of 161, with
// screens unchanged), while the kit's public validator in
// phase2/run-example.mjs accepted it. So each writer below must build its
// value as an object literal or `Object.fromEntries(...)`, or be listed in
// OBJECT_VALUES.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../js/livesnap.js', import.meta.url), 'utf8');

// Writers whose value is held in a name, with the object it holds:
// TTY_SCREEN's ttyScreen() returns { rawCursor?, staleTopLine?, ... }, and
// VISION_INDEX's rows come from transparencyRowsUnlikeReset(), an object
// keyed by row.
const OBJECT_VALUES = new Map([['TTY_SCREEN', 'ttyScreen(display, state) }'], ['VISION_INDEX', 'rows }']]);

test('every extension value js/livesnap.js writes is an object', () => {
    const writes = [...source.matchAll(/\{ \[([A-Z_]+)\]: ([^\n]*)/gu)];
    // 19 is the count of extension writes in js/livesnap.js: 18 when this
    // check was added, and TERRAIN_STATUS since. A new writer raises it, so
    // update it after checking the writer's value.
    assert.equal(writes.length, 19);
    const notObjects = writes.filter(([, key, value]) => !(value.startsWith('{')
        || value.startsWith('Object.fromEntries(')
        || value.startsWith(OBJECT_VALUES.get(key) ?? '\0')));
    assert.deepEqual(notObjects.map(([, key, value]) => `${key}: ${value}`), []);
});
