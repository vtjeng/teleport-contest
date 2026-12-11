// restore.c restgamestate() reads svc.context back with Sfi_context_info(),
// which leaves engraving.nextc a null pointer and engraving.stylus an
// address no restored object has (the C state oracle's dumps after a
// restore). An engraving interrupted before a save therefore exports, once
// restored, with no text position and no stylus (FIELDS 12.1 engraving
// nextCharacterIndex and nullable stylus), while its text, type and
// position survive. The oracle (tools/cstate/) found the port keeping both.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';

// Segment 1: a jackal stops the Valkyrie one action into engraving seven
// Elbereths with her dagger, and she saves; segment 2 restores.
const RECORDING = new URL('../recordings/restore.c/interrupted-engraving-context-after-restore.session.json', import.meta.url);

function engravingContext(record) {
    const find = (o) => {
        if (!o || typeof o !== 'object') return null;
        if ('nextCharacterIndex' in o) return o;
        for (const v of Object.values(o)) { const r = find(v); if (r) return r; }
        return null;
    };
    return find(record.game);
}

test('a restored game exports an interrupted engraving with no text position or stylus', async () => {
    const { segments } = normalizeSession(JSON.parse(readFileSync(RECORDING, 'utf8')));
    const storage = memoryStorage();
    const records = [];
    for (const segment of segments) {
        const { session, observation } = await createSession(launchConfig(segment, {}), { storage });
        let obs = observation;
        const keys = segment.steps ? segment.steps.map((s) => s.key).filter((k) => k != null) : [...segment.moves];
        let exported = null;
        for (const key of keys) {
            obs = await session.step(key);
            if (obs.phase === 'command') exported = await session.exportLivesnap();
        }
        records.push(exported);
        await session.close();
    }
    // Before the save, the engraving is one action in: the dagger is the
    // stylus and one character is done (engrave.c engrave() carves one
    // character per action with a weapon).
    const before = engravingContext(records[0]);
    assert.equal(before.nextCharacterIndex, 1);
    assert.notEqual(before.stylus, null);
    // After the restore: C's null nextc and unmatched stylus.
    const after = engravingContext(records[1]);
    assert.equal(after.nextCharacterIndex, 0);
    assert.equal(after.stylus, null);
    assert.equal(after.type, 'engraving');
    assert.equal(after.text, before.text);
});
