// shk.c obfree() calls shop_keeper(*u.ushops) for every object freed while
// the hero is in a shop, and shop_keeper() riles an angry keeper, which sets
// eshk->surcharge (FIELDS 6.1 shopkeeper extra `surcharge`). The port once
// looked the keeper up only for an unpaid object, so a keeper angered by an
// attack kept surcharge false until some other lookup. The C state oracle
// (tools/cstate/) found it in this recording and two others.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { normalizeSession } from '../frozen/session_loader.mjs';
import { launchConfig, memoryStorage } from './phase2-replay.mjs';

// A blind priestess bumps into the potion shop's unseen keeper, who gets
// angry (mon.c setmangry(), no surcharge yet; C's dump at step 99 holds
// surcharge 0). A zapped wand then breaks one of her potions (step 99's
// command), and potion.c's obfree() of the shards is the first shop lookup:
// C's dump at the next command boundary, step 103, holds surcharge 1.
const RECORDING = new URL('../recordings/synthetic/rare-commands-g00754.session.json', import.meta.url);
const BEFORE = 99;
const AFTER = 103;

async function surchargeAt(steps) {
    const { segments } = normalizeSession(JSON.parse(readFileSync(RECORDING, 'utf8')));
    const { session } = await createSession(launchConfig(segments[0], {}), { storage: memoryStorage() });
    const keys = [...segments[0].moves];
    let observation;
    const out = [];
    for (let k = 0; k <= Math.max(...steps); k++) {
        if (steps.includes(k)) {
            assert.equal(observation.phase, 'command');
            const record = await session.exportLivesnap();
            const level = Object.values(record.game.parts).find((p) => p.entities?.monsters?.['monster:100']);
            out.push(level.entities.monsters['monster:100'].extra.shopkeeper.surcharge);
        }
        observation = await session.step(keys[k]);
    }
    await session.close();
    return out;
}

test('a freed object riles an angry shopkeeper, as obfree()\'s shop_keeper() does', async () => {
    assert.deepEqual(await surchargeAt([BEFORE, AFTER]), [false, true]);
});
