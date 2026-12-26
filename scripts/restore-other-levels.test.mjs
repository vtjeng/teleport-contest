// restore.c dorecover() reads each level the hero is not on with getlev()
// and writes it back with restlevelfile(). getlev()'s rest_engravings()
// sets every engraving's engr_time to the current turn (engrave.c:1636-1639),
// so after a restore C's level file holds each engraving on a level the hero
// has left as finished at the turn of the save, and its Livesnap export
// writes that turn as completionMove. The C state oracle (tools/cstate/,
// restored.engr[].engr_time) found the port keeping the engraving's
// original time.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';

// The hero leaves ledger 2, whose engraving was made with the level
// (engr_time 0), returns to ledger 1 and saves there at turn 6; the second
// segment restores. It is the recording of rest_engravings()'s leading-space
// case, and one of 24 corpus files where the oracle saw the difference.
const RECORDING = new URL('../recordings/engrave.c/rest-engravings-skips-leading-space.session.json', import.meta.url);
// The turn of the save, which the restored game resumes at: C's engr_time
// for the ledger-2 engraving in the oracle's dump of restlevelfile().
const SAVE_TURN = '6';
// The departed level's part: ledger 2 (level:2 in the export); the hero is
// on ledger 1 after the restore.
const DEPARTED = 'level:2';

test('a restored game writes a departed level\'s engravings as finished at the turn of the save', async () => {
    const { segments } = normalizeSession(JSON.parse(readFileSync(RECORDING, 'utf8')));
    const storage = memoryStorage();
    let record = null;
    for (const [si, segment] of segments.entries()) {
        const { session, observation } = await createSession(launchConfig(segment, {}), { storage });
        let obs = observation;
        const keys = [...(segment.moves ?? '')];
        for (let k = 0; ; k++) {
            if (si === 1 && obs.phase === 'command') {
                record = await session.exportLivesnap();
                break;
            }
            if (obs.phase === 'terminal' || k >= keys.length) break;
            obs = await session.step(keys[k]);
        }
        await session.close();
    }
    assert.ok(record, 'the restored segment reaches a command boundary');
    const part = record.game.parts[DEPARTED];
    assert.equal(part.lastActiveMove, SAVE_TURN);
    const engravings = Object.values(part.entities.engravings);
    assert.equal(engravings.length, 1);
    assert.equal(engravings[0].completionMove, SAVE_TURN);
});

// The hero makes ledger 1, whose last door belongs to a niche or vault made
// after the last room, so the level holds 22 doors and its rooms name 21.
// A debug-mode level teleport leaves it, and the second segment restores.
// getlev() derives gd.doorindex from the last room (restore.c:1185-1192)
// and restlevelfile() writes the level with that index, so the restored
// game's export of ledger 1 (FIELDS 8.1 `doors`) holds 21.
const EXTRA_DOOR = new URL('../recordings/restore.c/rogue-level-restore-symset.session.json', import.meta.url);

test('a restored game writes a departed level\'s doors up to the last room\'s', async () => {
    const { segments } = normalizeSession(JSON.parse(readFileSync(EXTRA_DOOR, 'utf8')));
    const storage = memoryStorage();
    const doors = [];
    for (const segment of segments) {
        const { session, observation } = await createSession(launchConfig(segment, {}), { storage });
        let obs = observation;
        let last = null;
        for (const key of ['', ...(segment.moves ?? '')]) {
            if (key) obs = await session.step(key);
            if (obs.phase !== 'command') continue;
            const { game } = await session.exportLivesnap();
            if (game.manifest.currentLevel !== 'level:1') last = game.parts['level:1'].doors.length;
        }
        doors.push(last);
        await session.close();
    }
    assert.deepEqual(doors, [22, 21]);
});
