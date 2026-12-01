// cmd.c yn_function()'s fourth argument, addcmdq, decides whether a queued
// key may answer the prompt and whether the answer is added to CQ_REPEAT for
// ^A (and so to the Livesnap record's repeatCommand). Nearly every C caller
// passes TRUE, directly or through hack.h's y_n(), ynq(), ynaq(), nyaq() and
// nyNaq(); a port that passes false for one of them drops the answer from
// the repeat queue. This check lists every js/ call that passes false, each
// with the C call that passes FALSE, and fails when one is added or removed.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const JS = join(import.meta.dirname, '..', 'js');

// The argument list of every `yn_function(` call, split at top-level commas.
function ynCalls(text) {
    const out = [];
    const re = /\byn_function\s*\(/g;
    let m;
    while ((m = re.exec(text))) {
        const args = [];
        let depth = 1, quote = null, cur = '', i = m.index + m[0].length;
        for (; i < text.length && depth; i++) {
            const c = text[i];
            if (quote) {
                cur += c;
                if (c === '\\') cur += text[++i];
                else if (c === quote) quote = null;
                continue;
            }
            if (c === '"' || c === "'" || c === '`') quote = c;
            else if ('([{'.includes(c)) depth++;
            else if (')]}'.includes(c) && --depth === 0) break;
            if (c === ',' && depth === 1) { args.push(cur.trim()); cur = ''; } else cur += c;
        }
        if (cur.trim()) args.push(cur.trim());
        out.push(args);
    }
    return out;
}

// Each js/ call passing addcmdq false, as "file: first argument", with the
// C call it ports.
const FALSE_CALLS = [
    // cmd.c:5687 and 5690 paranoid_ynq(), the plain y/n form of a paranoid
    // confirmation.
    'cmd.js: prompt',
    'cmd.js: prompt',
    // cmd.c:4005 getdir().
    "cmd.js: (s && s[0] !== '^') ? s : 'In what direction?'",
    // phase2/extensions/API.md, api.yn(): "addcmdq is FALSE".
    'extension_api.js: String(question)',
    // invent.c:1935 getobj()'s count prompt and invent.c:2467 askchain().
    'invent.js: prompt',
    'invent.js: qbuf',
    // pray.c:2244 YN(forcesuccess); hack.h YN() passes FALSE.
    "pray.js: 'Force the gods to be pleased?'",
    // unixunix.c:272 the "Start a new game instead?" prompt.
    "unixunix.js: 'Start a new game instead?'",
];

test('only the C callers that pass FALSE call yn_function() with addcmdq false', () => {
    const found = [];
    for (const name of readdirSync(JS).filter((f) => f.endsWith('.js')).sort()) {
        for (const args of ynCalls(readFileSync(join(JS, name), 'utf8')))
            if (args[3] === 'false') found.push(`${name}: ${args[0]}`);
    }
    assert.deepEqual(found.sort(), [...FALSE_CALLS].sort());
});

test('the scan reads a call split over several lines', () => {
    // Each fixture call's first argument and addcmdq: a nested call and a
    // string with a comma must not split an argument.
    const calls = ynCalls("await yn_function(\n    f(a, b), 'y,n', 'n', false, state,\n);\nyn_function(q, r, d, true)");
    assert.deepEqual(calls.map((a) => [a[0], a[3]]), [['f(a, b)', 'false'], ['q', 'true']]);
});

test('a traditional-menu loot answer is recorded for ^A, as pickup.c:3129 asks with addcmdq TRUE', async () => {
    // The recording loots a large box with menustyle:traditional, answers
    // "Do what with the large box?" with 'i', then escapes the class
    // prompt. C's repeat queue then holds the #loot command and that 'i'.
    const { createSession } = await import('../phase2-adapter.mjs');
    const { recordedInputCodes } = await import('../js/jsmain.js');
    const { launchConfig, memoryStorage } = await import('./phase2-replay.mjs');
    const file = join(import.meta.dirname, '..', 'recordings', 'pickup.c', 'traditional-loot-query-classes-v55-independent.session.json');
    const [segment] = JSON.parse(readFileSync(file, 'utf8')).segments;
    const { session } = await createSession(launchConfig(segment), { storage: memoryStorage() });
    for (const key of recordedInputCodes(segment.moves)) await session.step(key);
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(record.game.parts.global.commandContext.repeatCommand,
        [{ kind: 'command', command: 'loot' }, { kind: 'key', character: 'i' }]);
});
