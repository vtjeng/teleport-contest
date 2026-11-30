// FIELDS 12.1 writes context.engraving's progress as nextCharacterIndex, an
// int: C's nextc - text. The port keeps nextc as the rest of text from
// there (js/engrave.js), and the export once wrote that string, which the
// schema refuses. The C state oracle (tools/cstate/) found it at an
// interrupted engraving in a synthetic game, where C's index is 1.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession, importLivesnap } from '../phase2-adapter.mjs';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { checkRecord } from './livesnap-check.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';

// A Barbarian who starts to engrave Elbereth and is interrupted after its
// first letter; step 737 is the command boundary that follows, where C's
// dump holds text "Elbereth" and nextc at index 1.
const RECORDING = new URL('../recordings/synthetic/coverage-directed-early-g00550.session.json', import.meta.url);
const STEP = 737;

test('an interrupted engraving exports and imports its next character index', async () => {
    const { segments } = normalizeSession(JSON.parse(readFileSync(RECORDING, 'utf8')));
    const config = launchConfig(segments[0], {});
    const { session } = await createSession(config, { storage: memoryStorage() });
    const keys = [...segments[0].moves];
    let observation;
    for (let k = 0; k < STEP; k++) observation = await session.step(keys[k]);
    assert.equal(observation.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    const engraving = record.game.parts.global.commandContext.engraving;
    assert.equal(engraving.text, 'Elbereth');
    assert.equal(engraving.nextCharacterIndex, 1);
    assert.deepEqual(checkRecord(record), []);
    const { session: resumed } = await importLivesnap(record, config, { storage: memoryStorage() });
    const again = await resumed.exportLivesnap();
    await resumed.close();
    assert.deepEqual(again.game.parts.global.commandContext.engraving, engraving);
});
