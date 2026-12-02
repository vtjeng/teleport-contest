// Reach of a departed level's stale door index: at each command boundary of
// the given sessions, whether a level the hero has left (game._savedLevels)
// keeps a doorindex other than its last room's fdoor + doorct, the value
// restore.c getlev() would give it on return and the one a level file
// implies (C saves no doorindex). js/livesnap.js LevelDocument() writes
// doors[0..doorindex) for such a level.
//
//   node tools/cstate/departed-doorindex.mjs <file.session.json>...
import { readFileSync } from 'node:fs';
import { createSession } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import { launchConfig, memoryStorage } from '../../scripts/phase2-replay.mjs';
import { normalizeSession } from '../../frozen/session_loader.mjs';
let total = 0, hit = 0; const sessions = new Set();
for (const file of process.argv.slice(2)) {
    const { segments } = normalizeSession(JSON.parse(readFileSync(file, 'utf8')));
    const storage = memoryStorage();
    for (const seg of segments) {
        const { session, observation } = await createSession(launchConfig(seg, {}), { storage });
        let obs = observation; const keys = [...seg.moves];
        for (let k = 0; ; k++) {
            if (obs.phase === 'command') {
                total++;
                const bad = Object.values(game._savedLevels ?? {}).some((sv) => {
                    const lev = sv.level; if (!lev) return false;
                    const last = lev.rooms?.[lev.nroom - 1];
                    const want = lev.nroom ? last.fdoor + last.doorct : 0;
                    return lev.doorindex !== want;
                });
                if (bad) { hit++; sessions.add(file); }
            }
            if (obs.phase === 'terminal' || k >= keys.length) break;
            obs = await session.step(keys[k]);
        }
        await session.close();
    }
}
console.log(JSON.stringify({ total, hit, share: hit / total, sessions: [...sessions] }));
