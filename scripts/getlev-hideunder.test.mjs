// restore.c getlev() calls hideunder() for every hider-under that was
// hiding when its level was saved (restore.c:1271-1272), so one left with
// nothing to hide under comes back visible. The port's getlev() once
// skipped the call, and the C state oracle (tools/cstate/) found the
// difference: the monster stayed undetected, and the Livesnap export wrote
// it so (FIELDS 6.1 MonsterStatuses.undetected).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';

// A game that loads a bones level holding a hiding monster (m_id 151, at
// 40,4), leaves it and comes back. Step 23 of the second segment is the
// first command boundary after the return; C's dump there holds
// mundetected 0 for it.
const RECORDING = new URL('../recordings/bones.c/bones-destinations-relative-to-level.session.json', import.meta.url);
const STEP = 23;
const MONSTER = 'monster:151';

test('a hider with nothing to hide under is visible after its level is reloaded', async () => {
    const { segments } = normalizeSession(JSON.parse(readFileSync(RECORDING, 'utf8')));
    const storage = memoryStorage();
    let record = null;
    let observation = null;
    for (const [si, segment] of segments.entries()) {
        const { session } = await createSession(launchConfig(segment, {}), { storage });
        const keys = [...segment.moves];
        const stop = si === 1 ? STEP : keys.length;
        for (let k = 0; k < stop; k++) observation = await session.step(keys[k]);
        if (si === 1) record = await session.exportLivesnap();
        await session.close();
    }
    assert.equal(observation.phase, 'command');
    const monsters = Object.values(record.game.parts).map((part) => part.entities?.monsters?.[MONSTER])
        .filter(Boolean);
    assert.equal(monsters.length, 1);
    assert.equal(monsters[0].statuses.undetected ?? false, false);
});
