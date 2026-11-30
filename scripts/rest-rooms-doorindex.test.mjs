// restore.c getlev() does not save gd.doorindex: right after rest_rooms() it
// sets it to the last room's fdoor + doorct (restore.c:1185-1192), or 0 on a
// level with no rooms. A door added after the last room's doors (a vault's,
// a niche's) then falls outside doors[0..doorindex). The C oracle
// (tools/cstate/) found the port keeping the saved index: level 2 of
// sessions/seed0012-monk-vault-escort had 17 doors in use where C had 16
// once the hero came back to it, which FIELDS 8 `doors` exports.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { rest_rooms, zero_room } from '../js/mkroom.js';

const restoreC = readFileSync(new URL('../nethack-c/upstream/src/restore.c', import.meta.url), 'utf8');

function levelWith(rooms, doorindex) {
    return {
        level: { rooms: rooms.map((r) => ({ ...zero_room(), ...r })), nroom: rooms.length, doorindex },
        subrooms: [],
        nsubroom: 0,
    };
}

test('getlev() derives doorindex from the last room', () => {
    assert.match(restoreC, /gd\.doorindex = svr\.rooms\[svn\.nroom - 1\]\.fdoor\s*\+ svr\.rooms\[svn\.nroom - 1\]\.doorct;/u);
    // Two rooms whose doors fill doors[0..5) (fdoor 0 + 3 doors, fdoor 3 +
    // 2 doors), saved with doorindex 7: two doors were added after the last
    // room's, as a vault's are. 3 + 2 = 5 is what getlev() leaves.
    const state = levelWith([{ fdoor: 0, doorct: 3 }, { fdoor: 3, doorct: 2 }], 7);
    rest_rooms(state);
    assert.equal(state.level.doorindex, 5);
});

test('getlev() leaves doorindex 0 on a level with no rooms', () => {
    // A maze level: no rooms, and 4 doors from its map, which C's restore
    // drops from doors[] in use all the same.
    const state = levelWith([], 4);
    rest_rooms(state);
    assert.equal(state.level.doorindex, 0);
});
