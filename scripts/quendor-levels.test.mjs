// Scripted Quendor games, one interaction each, checked against what the
// module's source says should happen (phase2/extensions/quendor/levels/):
// the lines it prints, the api.state values it sets and the squares it
// changes. No C game records the extension, so the source is the
// reference. Each game is the worked example's Quendor game (seed 2026, a
// debug-mode Valkyrie), taken to its level by ^V (scripts/quendor-play.mjs).
//
// Squares are absolute map squares. Every Quendor map is placed at x = 1,
// so a map row's character at index i is square x = i + 1.

import assert from 'node:assert/strict';
import test from 'node:test';

import { DOOR, D_TRAPPED, ROOM, SDOOR } from '../js/const.js';
import { corpse_to_glyph, objnum_to_glyph, statue_to_glyph } from '../js/display.js';
import { stairway_find_dir } from '../js/stairs.js';
import { QuendorGame } from './quendor-play.mjs';

// A game on `level`, with `body` run on it; the game must end with no
// engine error.
async function play(level, body) {
    const g = await QuendorGame.start(level);
    try {
        g.messages();
        await body(g);
        assert.equal(g.error, null, g.error?.stack);
    } finally {
        await g.close();
    }
}

const OBJECTS_AT = (g, x, y) => {
    const pile = [];
    for (let obj = g.game.level.objects[x][y]; obj; obj = obj.nexthere) pile.push(obj);
    return pile;
};

// ── Level 2, the quarry (levels/quarry.mjs) ──

// The golden tree stands at (26, 17).
test('quarry: kicking the golden tree drops the locked egg artifact', () => play('quarry', async (g) => {
    await g.place(26, 16);
    await g.keys('\x04j');
    await g.settle();
    // quarry.mjs onKick(): hero_kick refuses the native kick.
    assert.match(g.messages(), /A jewel-encrusted egg tumbles from the golden branches and lands at your feet!/);
    assert.equal(g.state.quarry_egg_dropped, true);
    assert.equal(g.state.egg_home, 'quarry-floor');
    assert.equal(g.state.clockwork_form, 'egg');
    // api.createObject with the artifact, then api.setLock(..., 'locked').
    const [egg] = OBJECTS_AT(g, 26, 16).filter((o) => o.o_id === g.state.clockwork_oid);
    assert.ok(egg?.oartifact, 'the egg is the module artifact');
    assert.equal(egg.olocked, 1);
}));

test('quarry: climbing the tree drops the egg, then climbing again is refused', () => play('quarry', async (g) => {
    await g.place(26, 18);
    await g.keys('<');
    await g.settle();
    // quarry.mjs onClimb(): hero_climb answers false.
    assert.match(g.messages(), /You grab the golden branches\.\nA jewel-encrusted egg drops out of the tree and lands at your feet!/);
    await g.keys('<');
    await g.settle();
    assert.match(g.messages(), /You can't go up here\./);
}));

test('quarry: stepping beside the tree notices the glint', () => play('quarry', async (g) => {
    await g.place(26, 16);
    await g.keys('j');
    await g.settle();
    // quarry.mjs hero_step and its map description.
    assert.match(g.messages(), /Here stands a tall tree with low branches and golden foliage\.\nYou notice a glint of color in the golden branches above\./);
    assert.equal(g.state.quarry_tree_noticed, true);
}));

// The seam is the secret door at (41, 19).
test('quarry: resting beside the seam finds the passage', () => play('quarry', async (g) => {
    await g.place(40, 19);
    await g.keys('.');
    await g.settle();
    // end_turn, then api.map.setStructure(41, 19, 'closed door').
    assert.match(g.messages(), /You notice a narrow seam in the quarry wall\./);
    assert.equal(g.state.quarry_passage_found, true);
    assert.equal(g.game.level.at(41, 19).typ, DOOR);
}));

// quarry.mjs mapHall reveals the hall when the hero first sees it from
// inside; API.md, api.map.reveal: every trap in the rectangle becomes seen
// and is mapped, here the lane x = 53..69 on y = 8 (holes and a rolling
// boulder trap at (54, 8), built unseen).
test('quarry: mapping the hall shows its lane traps', () => play('quarry', async (g) => {
    const { t_at } = await import('../js/trap.js');
    await g.place(58, 10);
    await g.keys('s');
    await g.settle();
    assert.equal(g.state.puzzle_hall_mapped, true);
    for (let x = 53; x <= 69; x++) {
        const trap = t_at(x, 8, g.game);
        if (trap) assert.equal(trap.tseen, 1, `trap at (${x}, 8)`);
    }
    assert.ok(t_at(54, 8, g.game), 'the rolling boulder trap');
}));

// ── Level 3, Flood Control Dam #3 (levels/reservoir.mjs, raft.mjs) ──

// The console's six buttons are (36..41, 18); the yellow one powers it.
test('dam: the yellow button powers the console and shows the vista', () => play('flood-dam-3', async (g) => {
    const yellow = [1, 2, 3, 4, 5, 6].find((i) => g.state[`dam_button_${i}`] === 'yellow');
    await g.place(35 + yellow, 19);
    await g.keys('ky');
    await g.settle();
    assert.match(g.messages(), /Click! A deep hum shudders through the rock as the turbines spin up\.\nThe six buttons light up!\nThrough the bars you see Flood Control Dam #3 spread out below you\./);
    assert.equal(g.state.dam_powered, true);
    assert.equal(g.state.dam_vista_seen, true);
}));

// Row 10's water is x = 47..49, and the closed gate is (50, 10).
test('dam: a raft on the water holds the hero up and paddles to the gate', () => play('flood-dam-3', async (g) => {
    g.state.dam_raft = [47, 10];
    await g.place(46, 10);
    await g.keys('l');
    await g.settle();
    // level.floatState: aboard, on water, and not in it.
    assert.deepEqual(g.hero, { x: 47, y: 10 });
    assert.ok(!g.game.u.uinwater);
    await g.keys('l');
    await g.settle();
    // hero_step's api.teleport moves the hero with the raft.
    assert.deepEqual(g.state.dam_raft, [48, 10]);
    assert.deepEqual(g.hero, { x: 48, y: 10 });
    await g.keys('ll');
    await g.settle();
    assert.match(g.messages(), /You climb aboard the inflatable raft\.\nYou paddle smoothly across the water\.\nYour raft bumps into the massive gate\./);
}));

// The river leaves the dam at (1, 16..20) for the quarry's recovery
// channel, landing at (40, 1) and drifting to the mooring (40, 2).
test('dam: the river sweeps the raft downstream to the quarry', () => play('flood-dam-3', async (g) => {
    const dam = { ...g.game.u.uz };
    g.state.dam_raft = [1, 18];
    await g.place(1, 18);
    await g.keys('.');
    await g.settle();
    await g.keys('.');
    await g.settle();
    // api.transfer with `at`, floatState on the new level, then end_turn's
    // drift.
    assert.match(g.messages(), /The river gathers speed and sweeps you downstream!\nThe current eases beside a quiet sandstone beach\./);
    assert.deepEqual(g.game.u.uz, { dnum: dam.dnum, dlevel: dam.dlevel + 1 });
    assert.deepEqual(g.hero, { x: 40, y: 2 });
    assert.deepEqual(g.state.quarry_raft, [40, 2]);
    assert.equal(g.state.dam_raft, null);
}));

// ── The thief (levels/thief.mjs) ──

const pirate = (g) => {
    for (let m = g.game.level.monlist; m; m = m.nmon)
        if (m.data.mod_id === 'quendor:dread_pirate') return m;
    return null;
};

// The direction key from the hero to the adjacent square (x, y).
const toward = (g, x, y) => ({ '-1,0': 'h', '1,0': 'l', '0,-1': 'k', '0,1': 'j', '-1,-1': 'y',
    '1,-1': 'u', '-1,1': 'b', '1,1': 'n' })[`${x - g.hero.x},${y - g.hero.y}`];

// A hero who brings the egg to the twisty maze, his lair, finds him at the
// workbench (75, 12) when the level is built; he steals the egg, flees
// through a closet and is sent to the White House kitchen at (48, 10).
async function stolenEgg(g) {
    await g.keys('\x17locked The Jewel-Encrusted Egg\r');
    await g.settle();
    assert.match(g.messages(), /e - the locked Jewel-Encrusted Egg\./);
    await g.keys('\x16?\n>C');
    await g.settle();
    // sliding_maze.mjs buildSlidingMaze(): api.des.monster at the bench.
    assert.equal(g.state.thief_stage, 'watching');
    assert.ok(pirate(g)?.mpeaceful);
    g.messages();
    // He moves at speed 14; 40 turns is far more than the arc takes.
    for (let i = 0; i < 40 && g.state.thief_stage !== 'house' && !g.ended; i++) {
        await g.keys('s');
        await g.settle();
    }
}

test('thief: he steals the egg in his lair and escapes to the house', () => play(null, async (g) => {
    await stolenEgg(g);
    const lines = g.messages();
    // One of thief.mjs's ten COURTESIES, then the theft (api.monster.take)
    // and his escape (api.monster.transfer).
    assert.match(lines, /^The stranger .*$/m);
    assert.match(lines, /Suddenly you realize that you are missing your Jewel-Encrusted Egg!/);
    assert.match(lines, /The dread pirate tips his hat, cries "plover!", and vanishes with the/);
    assert.match(lines, /A seam opens in the workshop wall!\nThe dread pirate slips into a tiny dark closet\./);
    assert.equal(g.state.thief_stage, 'house');
    assert.equal(g.state.egg_home, 'thief-bag');
    // api.markPrize: the egg is the branch's prize.
    assert.equal(g.game.context.achieveo.soko_prize_oid, g.state.thief_egg_oid);
    // Migrating to the White House kitchen, MIGR_EXACT_XY.
    const traveller = g.game.gm.migrating_mons;
    assert.equal(traveller?.data.mod_id, 'quendor:dread_pirate');
    assert.deepEqual({ ...traveller.mtrack[1] }, { x: 48, y: 10 });
}));

test('thief: beaten in the house he is life-saved, retires and leaves the egg', () => play(null, async (g) => {
    await stolenEgg(g);
    await g.keys('\x16?\n>B');
    await g.settle();
    let thief = pirate(g);
    assert.deepEqual([thief?.mx, thief?.my], [48, 10]);
    // A hero who cannot lose, against a pirate with one hit point.
    Object.assign(g.game.u, { uhp: 500, uhpmax: 500, uluck: 10 });
    await g.place(47, 10);
    g.messages();
    for (let i = 0; i < 15 && (thief = pirate(g)) && g.state.thief_stage === 'house'; i++) {
        const key = toward(g, thief.mx, thief.my);
        thief.mhp = 1;
        await g.keys(key ? `F${key}` : 's');
        await g.settle();
        if (/Really attack/.test(g.top)) await g.keys('y');
        await g.settle();
    }
    await g.keys('s');
    await g.settle();
    const lines = g.messages();
    // monster_lifesave saves him; his retirement line is one of five.
    assert.match(lines, /You kill the dread pirate!  But wait\.\.\.\nThe dread pirate .*retir/);
    assert.match(lines, /The dread pirate lays everything down, tips a black hat, and is gone\./);
    assert.equal(g.state.thief_stage, 'defeated');
    assert.equal(pirate(g), null);
    // api.monster.remove(mid, true): his things, the bag holding the egg
    // among them, lie where he stood; there is no corpse.
    const bag = OBJECTS_AT(g, 48, 10).find((o) => o.cobj);
    assert.equal(bag?.cobj.o_id, g.state.thief_egg_oid);
}));

// ── Level 1, the Mirror Box (levels/mirror.mjs) ──

const guardians = (g) => {
    const found = [];
    for (let m = g.game.level.monlist; m; m = m.nmon)
        if (m.data.mod_id === 'quendor:stone_guardian') found.push(m);
    return found;
};

// The box starts in slot 1, x = 20..26, y = 8..12; its levers are
// (21, 9), (25, 11), (25, 9) and (21, 11), whose roles the build shuffles.
async function mirrorBox() {
    const g = await QuendorGame.start('colossal-cave');
    g.state.lever_roles = ['clockwise', 'counterclockwise', 'back', 'forward'];
    g.messages();
    return g;
}

const boxPlay = (body) => async () => {
    const g = await mirrorBox();
    try {
        await body(g);
        assert.equal(g.error, null, g.error?.stack);
    } finally {
        await g.close();
    }
};

test('mirror box: a rotate lever turns a mirror', boxPlay(async (g) => {
    g.state.mirror_a = 4;
    g.state.mirror_b = 4;
    await g.place(22, 10);
    await g.keys('yy');
    await g.settle();
    // hero_step asks (api.yn), then rotates mirror A clockwise: 4 to 1.
    assert.match(g.messages(), /There is a long lever here\. Pull it\? \[yn\] \(n\)\nHidden gears clatter within the walls\./);
    assert.equal(g.state.mirror_a, 1);
    assert.equal(g.state.box_slot, 1);
}));

test('mirror box: the forward lever slides the box one slot', boxPlay(async (g) => {
    await g.place(22, 10);
    await g.keys('by');
    await g.settle();
    // end_turn's api.map.permuteRectangles carries the box and the hero
    // 7 squares east: its west secret door moves from (20, 10) to (27, 10).
    assert.match(g.messages(), /Click! With a grinding of stone, the box slides toward the Guardians\./);
    assert.equal(g.state.box_slot, 2);
    assert.deepEqual(g.hero, { x: 28, y: 11 });
    assert.equal(g.game.level.at(27, 10).typ, SDOOR);
    assert.equal(g.game.level.at(20, 10).typ, ROOM);
}));

test('mirror box: the back lever in slot 1 only shudders', boxPlay(async (g) => {
    await g.place(24, 10);
    await g.keys('uy');
    await g.settle();
    assert.match(g.messages(), /Click! The box shudders against the end of the groove\./);
    assert.equal(g.state.box_slot, 1);
}));

test('mirror box: a Guardian refuses a blow and throws the hero back', boxPlay(async (g) => {
    Object.assign(g.game.u, { uhp: 500, uhpmax: 500 });
    const [guardian] = guardians(g);
    const { mx, my, mhp } = guardian;
    await g.place(mx - 1, my);
    await g.keys('Fl');
    // hero_attack_monster refuses the melee, and api.hurtle throws her
    // west along the row.
    assert.equal(g.state.guardian_flight, true);
    await g.settle();
    assert.match(g.messages(), /^The stone Guardian (regards your attack as a minor breach of etiquette|appears to mistake your assault for a handshake|waits patiently for you to finish|seems more offended by your technique than your weapon|gives you a brief lesson in relative mass|declines your invitation to single combat)\./m);
    assert.equal(g.hero.y, my);
    assert.ok(g.hero.x < mx - 1);
    assert.equal(guardian.mhp, mhp);
}));

test('mirror box: a Guardian killed by a wand of death is life-saved', boxPlay(async (g) => {
    Object.assign(g.game.u, { uhp: 500, uhpmax: 500 });
    await g.keys('\x17wand of death\r');
    await g.settle();
    const [guardian] = guardians(g);
    await g.place(guardian.mx - 4, guardian.my);
    await g.keys('zel');
    await g.settle();
    // The ray passes hero_attack_monster; monster_lifesave saves it.
    assert.match(g.messages(), /You kill the stone Guardian!  But wait\.\.\.\nThe stone Guardian's shattered pieces grind back together!/);
    assert.equal(guardians(g).length, 2);
    assert.equal(guardian.mhp, guardian.mhpmax);
}));

test('mirror box: a Guardian keeps a stony silence', boxPlay(async (g) => {
    const [guardian] = guardians(g);
    await g.place(guardian.mx - 1, guardian.my);
    await g.keys('#chat\rl');
    await g.settle();
    // index.mjs's chat listener.
    assert.match(g.messages(), /The stone Guardian maintains a stony silence\./);
}));

// API.md, "Loading": a game saved with S and resumed in a new launch on
// the same storage loads its modules before it reads the save; the
// Guardians keep their module type and the module its state and hooks.
// API.md, permuteRectangles: traps move with their launch points
// (teledest/launch endpoints), and a permutation that would split a trap
// from them is refused (split_trap), which mirror.mjs reports as "The box
// will not budge." A wizard wish makes a rolling boulder trap where the
// hero stands, with random launch points; this seed's are (30, 15) and
// (30, 3) outside the box from (30, 9), and (21, 9) and (25, 9) inside it
// from (23, 9). The forward lever is (21, 11), pulled from (22, 11).
async function trapThenPull(g, x, y) {
    await g.place(x, y);
    await g.keys('\x17rolling boulder trap\r');
    await g.settle();
    await g.place(22, 11);
    g.messages();
    await g.keys('hy');
    await g.settle();
    return g.game.level.traps.find((t) => t.launch2);
}

test('mirror box: a trap split from its launch points stops the box', boxPlay(async (g) => {
    const trap = await trapThenPull(g, 30, 9);
    assert.match(g.messages(), /The box will not budge\./);
    assert.equal(g.state.box_slot, 1);
    assert.deepEqual([trap.tx, trap.ty], [30, 9]);
}));

test('mirror box: a trap inside the box moves with its launch points', boxPlay(async (g) => {
    const trap = await trapThenPull(g, 23, 9);
    assert.equal(g.state.box_slot, 2);
    // Slot 2 is seven columns east.
    assert.deepEqual([trap.tx, trap.ty, trap.launch.x, trap.launch2.x], [30, 9, 28, 32]);
}));

// API.md, `reflect`: hallucination substitutes random monsters from the
// display PRNG for what a mirror reflects, the hero included. With
// mirror_b at 2 the hero on (29, 10) is reflected on (23, 10)
// (the survey's .cache/quendor-survey/mirror/halluc.mjs).
test('mirror box: a hallucinating hero\'s reflection is a random monster', boxPlay(async (g) => {
    g.state.mirror_a = 4;
    g.state.mirror_b = 2;
    await g.keys('\x17potion of hallucination\r');
    await g.settle();
    await g.keys('qe');
    await g.settle();
    await g.place(29, 10);
    await g.keys('s');
    await g.settle();
    const cell = g.last.screen.cells[10 + 1][23 - 1];
    assert.notEqual(cell.ch, '@');
}));

// phase2/UNDO.md "What undo and redo show": an undo shows the boundary
// exactly as first shown, and the same key then plays as it first did. The
// reflection targets redraw from the display PRNG at every flush, so the
// flush that the resumed command chain repeats must not redraw them.
test('mirror box: an undo puts a hallucinated reflection back as it was shown', boxPlay(async (g) => {
    // The test above's set-up: mirrors that reflect the hero, the potion
    // quaffed, the hero at (29, 10) in front of the box.
    g.state.mirror_a = 4;
    g.state.mirror_b = 2;
    await g.keys('\x17potion of hallucination\r');
    await g.settle();
    await g.keys('qe');
    await g.settle();
    await g.place(29, 10);
    await g.keys('s');
    await g.settle();
    const boundary = g.last;
    // One search, a move whose flushes redraw the reflections; then ^Z.
    await g.keys('s');
    const first = g.last;
    await g.keys('\x1a');
    assert.deepEqual(g.last.screen, boundary.screen);
    await g.keys('s');
    assert.deepEqual(g.last.screen, first.screen);
    assert.deepEqual(g.last.rng, first.rng);
}));

test('mirror box: a saved and resumed game keeps Quendor', boxPlay(async (g) => {
    const state = JSON.stringify(g.state);
    await g.saveAndResume();
    assert.equal(g.error, null, g.error?.stack);
    assert.equal(JSON.stringify(g.state), state);
    // mvitals has a row at every index, the native terminator's included,
    // so the save's JSON left no null for list_vanquished() to read.
    assert.ok(Array.from(g.game.mvitals, Boolean).every(Boolean));
    const [guardian] = guardians(g);
    assert.ok(guardian, 'the Guardians are module monsters again');
    g.messages();
    await g.place(guardian.mx - 1, guardian.my);
    await g.keys('#chat\rl');
    await g.settle();
    assert.match(g.messages(), /The stone Guardian maintains a stony silence\./);
}));

test('colossal cave: reading the visitor\'s guide shows its passage', () => play('colossal-cave', async (g) => {
    await g.place(5, 9);
    await g.keys(',');
    await g.settle();
    await g.keys('re');
    // object_used "read" on a module novel, then api.passage's window.
    assert.match(g.screenText(), /A VISITOR'S GUIDE TO THE COLOSSAL CAVE\s*\n\s*and Other Wonders of Quendor/);
    await g.keys('\x1b');
    await g.settle();
}));

// ── Level 4, the Twisty Passages (levels/sliding_maze.mjs, troll_room.mjs) ──

// A room's center control is (x + 4, y + 2) from its top left corner;
// (x + 4, y + 3) is the floor below it. Stepping on the center queues the
// shuffle that end_turn runs (sliding_maze.mjs onStep, onTurn).
const mazeRooms = (g) => g.game.level.rooms.slice(0, g.game.level.nroom);

test('maze: stepping on a center control slides the rooms, their rooms and the hero', () => play('twisty-maze', async (g) => {
    const [id, start] = Object.entries(g.state.maze_room_positions)[0];
    const roomOf = (x, y) => mazeRooms(g).find((r) => r.lx <= x && x <= r.hx && r.ly <= y && y <= r.hy);
    const before = roomOf(start.x + 2, start.y + 1);
    assert.ok(before, 'each maze room is a NetHack room (troll_room.mjs h.lit, irregular)');
    await g.place(start.x + 4, start.y + 3);
    await g.keys('k');
    // The room's own line waits at --More-- before the frames (API.md,
    // "Drawing the frames"); the key that dismisses it shows them.
    const frames = [];
    for (let i = 0; i < 5 && /--More--/.test(g.top); i++) {
        await g.keys('\r');
        frames.push(g.last.animationFrames.length);
    }
    // sliding_maze.mjs SHUFFLE_FRAMES: five eased frames.
    assert.ok(frames.includes(5), `frames per key: ${frames}`);
    await g.settle();
    assert.equal(g.state.maze.shuffles, 1);
    const now = g.state.maze_room_positions[id];
    assert.notDeepEqual(now, start);
    // The hero rode the room: still on its center control.
    assert.deepEqual(g.hero, { x: now.x + 4, y: now.y + 2 });
    // API.md, permuteRectangles: rooms move with their rectangle.
    assert.equal(before.lx, now.x + 1);
    assert.equal(before.ly, now.y + 1);
    assert.equal(g.game.level.at(now.x + 2, now.y + 1).roomno - 3, mazeRooms(g).indexOf(before));
}));

// API.md, permuteRectangles moves monsters with their squares: a long
// worm's segments (worm.c's wtails..wheads, the head's hidden one included)
// ride with it, and a worm whose segments would not all move together
// refuses the slide (split_worm).
test('maze: a long worm in a sliding room rides it whole', () => play('twisty-maze', async (g) => {
    const [, start] = Object.entries(g.state.maze_room_positions)[0];
    await g.place(start.x + 4, start.y + 3);
    // Wizard ^G puts the worm and its random tail beside the hero, inside
    // the room.
    await g.keys('\x07long worm\r');
    await g.settle();
    let worm = null;
    for (let m = g.game.level.monlist; m; m = m.nmon) if (m.wormno) worm = m;
    const placed = () => g.game.level.worms[worm.wormno].segments.filter((s) => s.x);
    assert.ok(placed().length > 1, 'the worm has a tail');
    await g.keys('k');
    for (let i = 0; i < 6 && /--More--/.test(g.top); i++) await g.keys('\r');
    await g.settle();
    assert.equal(g.state.maze.shuffles, 1);
    // Every segment is where the map holds the worm, the head's on its square.
    for (const { x, y } of placed()) assert.equal(g.game.level.monsters[x][y], worm, `segment ${x},${y}`);
    assert.deepEqual([placed().at(-1).x, placed().at(-1).y], [worm.mx, worm.my]);
    // Swapping one tail square with the hero's alone would split it. The
    // room around them would refuse first (split_room), so the level's
    // rooms are hidden from the check for this call.
    const api = g.game.extensionRuntime.installed[0].api;
    const [tail] = placed(), nroom = g.game.level.nroom;
    g.game.level.nroom = 0;
    const result = await api.map.permuteRectangles([{ x: tail.x, y: tail.y, width: 1, height: 1 },
        { x: g.hero.x, y: g.hero.y, width: 1, height: 1 }], [2, 1]);
    g.game.level.nroom = nroom;
    assert.deepEqual(result, { ok: false, reason: 'split_worm' });
}));

test('maze: the terminal pad leads to the troll room, its chute to the quarry', () => play('twisty-maze', async (g) => {
    const { terminal } = g.state.maze;
    const room = g.state.maze_room_positions[terminal.room];
    // maze_logic.mjs PAD: a pad's offset in its room; step on it from the
    // square inside the room beside it.
    const pad = { nw: [1, 1], ne: [7, 1], sw: [1, 3], se: [7, 3] }[terminal.corner];
    const west = pad[0] === 1;
    await g.place(room.x + pad[0] + (west ? 1 : -1), room.y + pad[1]);
    await g.keys(west ? 'h' : 'l');
    await g.settle();
    // troll_room.mjs: the arrival square beside the return pad, and Zork's line.
    assert.deepEqual(g.hero, { x: 6, y: 10 });
    assert.match(g.messages(), /A nasty-looking troll, brandishing a bloody axe, blocks all passages out of/);
    assert.equal(g.state.maze_complete, true);
    // The chute (2, 12) lands on the quarry's (59, 3).
    await g.place(3, 12);
    await g.keys('h');
    await g.settle();
    assert.match(g.messages(), /You slide down a long sooty coal chute!/);
    assert.deepEqual(g.hero, { x: 59, y: 3 });
}));

// ── The branch's name in game text (API.md, "Branch name in game text") ──

test('branch name: ^X and #overview call the branch Quendor', () => play('quarry', async (g) => {
    await g.keys('\x18');
    assert.match(g.screenText(), /You are in Quendor, on level 8\./);
    await g.keys('\x1b\x1b\x1b');
    await g.settle();
    await g.keys('\x0f');
    // The quarry is the branch's second level, at depth 8.
    assert.match(g.screenText(), /Quendor: levels 9 up to 8/);
    assert.doesNotMatch(g.screenText(), /Sokoban/);
}));

// API.md, the object type fields: a module object "is drawn with the
// prototype's glyph". The visitor's guide (like a novel) lies at (5, 9);
// the hero stands beside it and searches, so it is seen and remembered.
test('colossal cave: the visitor\'s guide is drawn as the novel it is like', () => play('colossal-cave', async (g) => {
    await g.place(6, 9);
    await g.keys('s');
    await g.settle();
    const guide = g.game.level.objects[5][9];
    assert.equal(g.game.objects[guide.otyp].mod_id, 'quendor:visitor_guide');
    const novel = objnum_to_glyph(g.game.objects[guide.otyp].mod.like);
    assert.equal(g.game.level.locations[5][9].remembered_glyph.glyph, novel);
    assert.equal(g.game.gg.gbuf[9][5].glyphinfo.glyph, novel);
    // tty draws map column x at screen column x - 1; a spellbook is '+'.
    assert.equal(g.last.screen.cells[10][4].ch, '+');
}));

// ── Level 5, the White House (levels/white_house.mjs, egg.mjs) ──

// The ajar window is the door at (52, 10).
test('white house: the ajar window opens with its own words', () => play('white-house', async (g) => {
    g.state.thief_stage = 'absent';
    // The open draws rnl(20); try until it gives.
    for (let i = 0; i < 10 && !g.state.window_hero_opened; i++) {
        await g.place(53, 10);
        await g.keys('oh');
        await g.settle();
    }
    // door_message's replacement, and api.map.setDescription.
    assert.match(g.messages(), /With great effort, you open the window far enough to allow entry\./);
    assert.deepEqual(g.game.level.mapDescriptions['52,10'], { text: 'an open window' });
}));

// API.md, door_message: a booby-trapped door's KABOOM line (trap.c
// b_trapped(), action "trapped") is asked of the hook when the hero opens,
// kicks, unlocks or digs through the door. The window is made trapped here;
// onDoorMessage then calls it a window.
test('white house: a booby-trapped ajar window explodes in its own words', () => play('white-house', async (g) => {
    g.state.thief_stage = 'absent';
    g.game.level.at(52, 10).flags |= D_TRAPPED;
    for (let i = 0; i < 10 && !g.state.window_hero_opened; i++) {
        await g.place(53, 10);
        await g.keys('oh');
        await g.settle();
    }
    assert.match(g.messages(), /KABOOM!! {2}The window was booby-trapped!/);
}));

// API.md, door_message: a ray's door line (zap.c zap_over_floor) is
// asked of the hook, and white_house.mjs onDoorMessage rewords it.
test('white house: a fire ray burns the ajar window in its own words', () => play('white-house', async (g) => {
    await g.place(54, 10);
    // The wish gives a wand as item e; zap it west at the window (52, 10).
    await g.keys('\x17wand of fire\r');
    await g.settle();
    g.messages();
    await g.keys('zeh');
    await g.settle();
    assert.match(g.messages(), /The window is consumed in flames!/);
}));

// API.md, `level.stashState`: the trophy case, once looted at home
// (white_house.mjs records its oid as trophy_case), is a stash: the
// possessions disclosure lists its contents after the inventory's.
test('white house: the trophy case\'s contents are disclosed at the end', () => play('white-house', async (g) => {
    g.state.thief_stage = 'absent';
    await g.keys('\x17leaflet\r');
    await g.settle();
    await g.place(36, 13);
    // #loot, i (put in), e (spellbooks), e (the leaflet).
    await g.keys('#loot\rie\re\r');
    await g.settle();
    assert.equal(typeof g.state.trophy_case, 'number');
    await g.keys('#quit\ry');
    let seen = '';
    for (let i = 0; i < 25 && !g.ended; i++) {
        seen += `${g.screenText()}\n`;
        await g.keys(/Dump core/.test(g.screenText()) ? 'n' : /\[ynq\]/.test(g.screenText()) ? 'y' : '\r');
    }
    assert.match(seen, /Contents of the trophy case:[\s\S]*an uncursed leaflet/);
}));

// API.md, `level.stashState`: on ESCAPED and ASCENDED the stash's real gems
// and amulets count as end.c get_valuables() counts the pack's, and its
// artifacts as artifact_score() counts them, in the score and the final list.
test('white house: an escape scores the trophy case\'s gems, amulets and artifacts', () => play('white-house', async (g) => {
    g.state.thief_stage = 'absent';
    // Two rubies (3500 each) and an amulet of strangulation (150).
    await g.keys('\x172 rubies\r');
    await g.settle();
    await g.keys('\x17amulet of strangulation\r');
    await g.settle();
    await g.place(36, 13);
    // #loot, i (put in), a (all types), then the rubies and the amulet.
    await g.keys('#loot\ria\ref\r');
    await g.settle();
    // ^V to the Dungeons of Doom's first level, onto its up stairs.
    await g.keys('\x16?\na');
    await g.settle();
    const up = stairway_find_dir(true, g.game);
    await g.place(up.sx, up.sy);
    await g.keys('<');
    let seen = '';
    for (let i = 0; i < 40 && !g.ended; i++) {
        seen += `${g.screenText()}\n`;
        await g.keys(/Dump core/.test(g.screenText()) ? 'n' : /\[yn/.test(g.screenText()) ? 'y' : '\r');
    }
    // 200 points without the stash; with it, 7150 for the gems and the
    // amulet and 5000 for the case's Orcrist (artifact_score: 5/2 of its
    // 2000 zorkmids), listed after the pack's artifacts.
    assert.match(seen, /You escaped from the dungeon with 12350 points,/);
    assert.match(seen, /Orcrist \(worth 2000 zorkmids and 5000 points\)/);
    assert.match(seen, / {7}2 rubies \(worth 7000 zorkmids\),/);
    assert.match(seen, / {7}1 amulet of strangulation \(worth 150 zorkmids\),/);
}));

// API.md, `level.stashState`, "Endgame retention (do.c cant_go_back)":
// entering the endgame keeps the stash, on migrating_objs, so the end of
// the game still discloses it.
test('white house: the trophy case\'s contents outlast a trip to the Planes', () => play('white-house', async (g) => {
    g.state.thief_stage = 'absent';
    await g.keys('\x17ruby\r');
    await g.settle();
    await g.place(36, 13);
    // #loot, i (put in), a (all types), then the ruby (item e).
    await g.keys('#loot\ria\re\r');
    await g.settle();
    // ^V's menu, its third page, the Plane of Earth.
    await g.keys('\x16?\n>>');
    const earth = g.screenText().match(/([a-zA-Z]) - {3}earth/)[1];
    await g.keys(earth);
    for (let i = 0; i < 10 && /--More--|For what do you wish/.test(g.top); i++)
        await g.keys(/For what do you wish/.test(g.top) ? '\x1b' : '\r');
    assert.equal(g.game.u.uz.dnum, g.game.astral_level.dnum, 'on the Planes');
    await g.keys('#quit\ry');
    let seen = '';
    for (let i = 0; i < 25 && !g.ended; i++) {
        seen += `${g.screenText()}\n`;
        await g.keys(/Dump core/.test(g.screenText()) ? 'n' : /\[ynq\]/.test(g.screenText()) ? 'y' : '\r');
    }
    assert.match(seen, /Contents of the trophy case:[\s\S]*an uncursed ruby/);
}));

test('white house: the mailbox is a fixture', () => play('white-house', async (g) => {
    await g.place(16, 9);
    await g.keys(',');
    await g.settle();
    // content `fixed`: lift_object() refuses it with Zork's line.
    assert.match(g.messages(), /It is securely anchored\./);
    assert.ok(OBJECTS_AT(g, 16, 9).some((o) => g.game.objects[o.otyp].mod_id === 'quendor:mailbox'));
}));

// API.md, `content.artifacts`: a blunt #force breaks the egg's lock but never
// destroys it, though the !rn2(3) is drawn. On Dlvl 1 of this seed, three
// waits before forcing bring the success where that draw is 0.
test('egg: a blunt #force breaks the egg artifact open, never destroys it', () => play(null, async (g) => {
    g.state.thief_stage = 'absent';
    await g.keys('\x17locked The Jewel-Encrusted Egg\r');
    await g.settle();
    await g.keys('de');
    await g.settle();
    for (let i = 0; i < 3; i++) await g.keys('ms');
    await g.settle();
    g.messages();
    await g.keys('#force\ry');
    let shown = '';
    for (let i = 0; i < 60 && !/forcing the lock/.test(shown); i++) {
        await g.keys(/--More--/.test(g.top) ? '\r' : 'ms');
        shown += g.messages();
    }
    await g.settle();
    shown += g.messages();
    assert.match(shown, /You succeed in forcing the lock\./);
    assert.doesNotMatch(shown, /totally destroyed/);
    const egg = OBJECTS_AT(g, g.hero.x, g.hero.y).find((o) => o.oartifact);
    assert.equal(egg?.obroken, 1);
}));

test('egg: applying or invoking the locked egg does nothing for the hero', () => play('twisty-maze', async (g) => {
    await g.keys('\x17locked The Jewel-Encrusted Egg\r');
    await g.settle();
    g.messages();
    await g.keys('#apply\re');
    await g.settle();
    await g.keys('#invoke\re');
    await g.settle();
    // egg.mjs onUsed(): "apply" is handled; "invoke" answers false, so
    // NetHack says nothing happens.
    assert.match(g.messages(), /You have neither the tools nor the expertise\.[^]*Nothing happens\./);
    assert.equal(g.state.clockwork_form, 'egg');
}));

test('egg: invoked, it sings the hero home and unfolds into the canary', () => play('twisty-maze', async (g) => {
    await g.keys('\x17unlocked The Jewel-Encrusted Egg\r');
    await g.settle();
    g.messages();
    await g.keys('#invoke\re');
    await g.settle();
    // egg.mjs: one of four songs, api.transfer('white-house', ''), then
    // at level_travel api.teleport before the trophy case and
    // api.monster.create of the tame canary.
    assert.match(g.messages(), /(you find yourself|you are set gently down|you are standing) before the trophy case\./);
    assert.equal(g.game.u.uz.dlevel, 1);
    assert.deepEqual(g.hero, { x: 36, y: 12 });
    assert.equal(g.state.clockwork_form, 'canary');
    assert.equal(g.state.xyzzy_used, true);
    let bird = null;
    for (let m = g.game.level.monlist; m; m = m.nmon)
        if (m.data.mod_id === 'quendor:canary') bird = m;
    assert.ok(bird?.mtame);
}));

test('conduct: the branch names its rules and its own conduct', () => play('twisty-maze', async (g) => {
    await g.keys('#conduct\r');
    // definition.rulesName and definition.conducts (insight.c
    // show_conduct()).
    assert.match(g.screenText(), /You haven't violated any Quendor rules\./);
    assert.match(g.screenText(), /You have entered Quendor\./);
    assert.match(g.screenText(), /You have been xyzzyless \(no egg flight, no mirror return\)\./);
    await g.keys('\x1b');
}));

// A module species' corpse and statue use the glyphs of the species it is
// like (API.md: "a module type has no glyphs of its own"); the grue is
// like a gremlin. spe 1 is CORPSTAT_FEMALE, so the statue takes the female
// range; neither object is on the map, so neither is a pile top.
test('grue: its corpse and statue are drawn as a gremlin\'s', () => play('flood-dam-3', async (g) => {
    const grue = g.game.mons.findIndex((m) => m?.mod_id === 'quendor:grue');
    const like = g.game.mons[grue].mod.like;
    for (const spe of [0, 1]) {
        const at = (corpsenm) => ({ corpsenm, spe, where: 0, otyp: 0 });
        assert.equal(corpse_to_glyph(at(grue), g.game), corpse_to_glyph(at(like), g.game));
        assert.equal(statue_to_glyph(at(grue), g.game), statue_to_glyph(at(like), g.game));
    }
}));

test('grue: its corpse is named and eaten as a gremlin-like corpse', () => play('flood-dam-3', async (g) => {
    const { mkcorpstat } = await import('../js/corpstat.js');
    const { CORPSE } = await import('../js/objects.js');
    Object.assign(g.game.u, { uhp: 999, uhpmax: 999 });
    let grue = null;
    for (let m = g.game.level.monlist; m; m = m.nmon)
        if (m.data.mod_id === 'quendor:grue') grue = m;
    // A module type's corpse: its corpsenm is past the native table.
    await mkcorpstat(CORPSE, null, grue.data, g.hero.x, g.hero.y, 0, { state: g.game });
    await g.keys(':');
    await g.settle();
    await g.keys('ey');
    await g.settle();
    const lines = g.messages();
    assert.match(lines, /There is a grue corpse here; eat it\?/);
    assert.doesNotMatch(lines, /Program in disorder/);
}));

// API.md, "`definition.displayName` and `level.completionState`" and
// `level.displayName`: #overview reads each level's completionState and
// labels it by its displayName (white-house's is "house").
test('overview: a branch level is solved by its completionState and labelled by its displayName', () => play('white-house', async (g) => {
    await g.keys('\x0f');
    assert.match(g.screenText(), /Level 5: \[house\] <- You are here\./);
    assert.match(g.screenText(), / Unsolved\./);
    await g.keys('\x1b');
    await g.settle();
    g.state.egg_recovered = true;
    await g.keys('\x0f');
    assert.match(g.screenText(), / Solved\./);
    assert.doesNotMatch(g.screenText(), /Unsolved/);
}));

// ── Wizard mode (API.md, "Never random, never genocided, no bones") ──

test('wizard ^G makes a module monster by its name', () => play('quarry', async (g) => {
    await g.keys('\x07grue\r');
    await g.settle();
    assert.match(g.messages(), /A grue appears next to you\./);
    let grue = null;
    for (let m = g.game.level.monlist; m; m = m.nmon) if (m.data.mod_id === 'quendor:grue') grue = m;
    assert.ok(grue);
}));

// mondata.c name_to_monplus() reads a native name after "a ", "an " or
// "the ", and with a plural "s" or a trailing word, keeping the longest
// match; ^G's prompt reads a module name the same way.
test('wizard ^G reads a module monster name with an article or a plural', () => play('quarry', async (g) => {
    const grues = () => {
        let n = 0;
        for (let m = g.game.level.monlist; m; m = m.nmon) if (m.data.mod_id === 'quendor:grue') n++;
        return n;
    };
    await g.keys('\x07a grue\r');
    await g.settle();
    assert.match(g.messages(), /A grue appears next to you\./);
    assert.equal(grues(), 1);
    // A count of two with the plural: create_particular_parse()'s count,
    // then name_to_monplus()'s "s" suffix.
    await g.keys('\x072 grues\r');
    await g.settle();
    assert.equal(grues(), 3);
}));

// API.md, `content.artifacts`: a module artifact is never made by #name
// (SPFX_NOGEN | SPFX_RESTR). artifact.c restrict_name() refuses the name
// for its object type, and do_name.c do_oname() scuffs it instead.
test('#name never makes the egg artifact of a wished jeweled egg', () => play('twisty-maze', async (g) => {
    await g.keys('\x17jeweled egg\r');
    await g.settle();
    g.messages();
    // #name, i (a particular object), e (the egg), then the artifact's name.
    await g.keys('#name\rieThe Jewel-Encrusted Egg\r');
    await g.settle();
    assert.match(g.messages(), /While engraving, your hand slips\.[\s\S]*You engrave: "/);
    let egg = null;
    for (let o = g.game.invent; o; o = o.nobj) if (o.invlet === 'e') egg = o;
    assert.equal(egg.oartifact, 0);
}));

test('a wish names a module object type by its name', () => play('quarry', async (g) => {
    await g.keys('\x17leaflet\r');
    await g.settle();
    assert.match(g.messages(), /e - a leaflet\./);
}));

// ── Bones (API.md, "Never random, never genocided, no bones") ──

// No bones file is made from a level holding a module type
// (can_make_bones()), so debug mode's "Save bones?" is not asked when the
// hero dies on the Dungeons of Doom's third level with a leaflet dropped
// on its floor; without it, it is.
for (const carry of ['', 'leaflet']) {
    test(`bones: a death on Dlvl 3 ${carry ? 'beside a dropped leaflet asks no' : 'asks'} "Save bones?"`, () => play(null, async (g) => {
        await g.keys('\x163\r');
        await g.settle();
        if (carry) {
            g.messages();
            await g.keys(`\x17${carry}\r`);
            await g.settle();
            const item = g.messages().match(/^([a-zA-Z]) - /m)[1];
            await g.keys(`d${item}`);
            await g.settle();
        }
        g.messages();
        await g.keys('\x17wand of death\r');
        await g.settle();
        const wand = g.messages().match(/^([a-zA-Z]) - .*wand/m)[1];
        // Zapped at herself: "You irradiate yourself with pure energy!"
        await g.keys(`z${wand}.`);
        let seen = '';
        for (let i = 0; i < 30 && !g.ended; i++) {
            seen += `${g.top}\n`;
            await g.keys(/Die\?/.test(g.top) ? 'y' : /\[yn/.test(g.top) ? 'n' : '\r');
        }
        if (carry) assert.doesNotMatch(seen, /Save bones\?/);
        else assert.match(seen, /Save bones\?/);
    }));
}

// ── Float support (API.md, `level.floatState`) ──

// extension_water_support_at() is pure: it reads the level's floatState key.
// A pair at the square supports it; anything else, a longer array included
// ("non-pair"), does not.
test('floatState: only an [x, y] pair supports its square', () => play('flood-dam-3', async (g) => {
    const { extension_water_support_at } = await import('../js/extension_api.js');
    g.state.dam_raft = [60, 10];
    assert.equal(extension_water_support_at(60, 10, g.game), true);
    assert.equal(extension_water_support_at(61, 10, g.game), false);
    g.state.dam_raft = [60, 10, 0];
    assert.equal(extension_water_support_at(60, 10, g.game), false);
    g.state.dam_raft = null;
    assert.equal(extension_water_support_at(60, 10, g.game), false);
}));

// ── The host's map record (js/extension_api.js getmap) ──

// nhlua.c nhl_getmap: each terrain's flag bits, read from levl[x][y].flags.
// The square (2, 2) is rebuilt as each terrain in turn; the bit values are
// rm.h's (AM_SHRINE 8, T_LOOTED 1, TREE_LOOTED 1, TREE_SWARM 2, F_LOOTED 1,
// F_WARNED 2, S_LPUDDING 1, S_LDWASHER 2, S_LRING 4).
test('api.map.getmap: the flags of altars, thrones, trees, fountains and sinks', () => play('quarry', async (g) => {
    const { ALTAR, THRONE, TREE, FOUNTAIN, SINK } = await import('../js/const.js');
    const api = g.game.extensionRuntime.installed[0].api;
    const loc = g.game.level.at(2, 2);
    const saved = { typ: loc.typ, flags: loc.flags };
    const flagsOf = (typ, bits) => { loc.typ = typ; loc.flags = bits; return api.map.getmap(2, 2).flags; };
    assert.deepEqual(flagsOf(ALTAR, 8 | 1), { shrine: true }); // a lawful shrine
    assert.deepEqual(flagsOf(THRONE, 1), { looted: true });
    assert.deepEqual(flagsOf(TREE, 2), { looted: false, swarm: true });
    assert.deepEqual(flagsOf(FOUNTAIN, 1 | 2), { looted: true, warned: true });
    assert.deepEqual(flagsOf(SINK, 4), { pudding: false, dishwasher: false, ring: true });
    Object.assign(loc, saved);
}));

// API.md "The selector is a page of its own": closing it puts back the
// screen as it was when `?` was typed. A Caveman's "Shall I pick" prompt
// wraps its "]" onto row 1 (tty addtopl()), and the answer's menu then
// clears both rows, as the C recorder shows without a module (the role
// menu's row 1 is blank there). The message window's cursor is part of
// what the selector must leave as it was.
test('selector: a wrapped "Shall I pick" prompt is cleared from both rows after it', async () => {
    const { createSession } = await import('../phase2-adapter.mjs');
    const { kitModule } = await import('./quendor-play.mjs');
    const { InMemoryStorage } = await import('../js/storage.js');
    // Any seed and clock: nothing before the role menu draws a random
    // number. The worked example's clock and debug-mode options; role
    // Caveman alone leaves race, gender and alignment open, so the prompt is
    // "Shall I pick your Caveman/Cavewoman's race, gender and alignment for
    // you? [ynaq]", 81 columns, which wraps its "]" onto row 1.
    const config = { seed: 203, datetime: '20260115120000', tzOffset: 0,
        nethackrc: 'OPTIONS=role:Caveman\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\n'
            + 'OPTIONS=mods:quendor\n', jsModules: [kitModule('quendor')] };
    // ? opens the selector, Enter accepts it, n declines the pick and opens
    // the race menu.
    const { session } = await createSession(config, { storage: new InMemoryStorage() });
    let obs;
    for (const key of '?\nn') obs = await session.step(key);
    await session.close();
    const row = (r) => obs.screen.cells[r].map((c) => c.ch).join('');
    assert.match(row(0), /Pick a race or species/);
    assert.equal(row(1).trim(), '');
});

// API.md "Box types": Is_box() is true for a type like "large box", and
// obj.h Waterproof_container() tests Is_box(), so water cannot get into the
// jeweled egg (trap.c water_damage(), 4774-4776), as it cannot into a large
// box.
test('egg: water cannot get into the box-like jeweled egg', () => play('quarry', async (g) => {
    // Uncursed, so water_damage()'s cursed-box leak (rn2(3)) cannot apply.
    await g.keys('\x17uncursed jeweled egg\r');
    await g.settle();
    const letter = g.messages().match(/^([a-zA-Z]) - .*jeweled egg/m)[1];
    let egg = g.game.invent;
    while (egg && egg.invlet !== letter) egg = egg.nobj;
    const { water_damage } = await import('../js/trap_water_damage.js');
    const lines = [];
    // force = false, the ordinary call; the description is what the line names.
    await water_damage(egg, 'jeweled egg', false, { message: async (text) => { lines.push(text); } });
    assert.deepEqual(lines, ['The water cannot get into your jeweled egg.']);
}));

// Judge A/B variant (js/pager.js object_from_map()): farlook names a module
// object drawn with its prototype's glyph by its own name and makes no
// random draw. The mailbox (white_house.mjs, at (16, 9)) is drawn as a large
// box; the hero stands two squares east, at (18, 9), and the getpos cursor
// moves two squares west onto it.
test('farlook: the mailbox is named as a mailbox, with no random draw', () => play('white-house', async (g) => {
    await g.place(18, 9);
    await g.keys('s');
    await g.settle();
    await g.keys(';');
    // The prompt's --More-- and the first farlook's tip window.
    for (let i = 0; i < 4 && /--More--|\(end\)/.test(g.screenText()); i++) await g.keys('\r');
    await g.keys('hh');
    assert.equal(g.top, 'a mailbox');
    assert.deepEqual(g.last.rng, []);
    await g.keys('.');
    assert.equal(g.top, '(        a useful item (pick-axe, key, lamp...) (a mailbox)');
    assert.deepEqual(g.last.rng, []);
}));

// Judge A/B variant (js/pager.js do_screen_description()): API.md 1592-1595
// gives a described square's text in place of its map symbol's explanation
// whenever a cmap glyph is shown, under every symset. The west window at
// (28, 8) (white_house.mjs `windows`) is iron bars described as "a window,
// freshly barred"; the hero stands one square east, at (29, 8), and the
// getpos cursor moves one square west onto it. DECgraphics (the worked
// example's symset) draws it as `≠`, iron bars' only match; plain ASCII
// draws `#`, which also matches corridor, tree, sink and more.
for (const [symset, extraOptions, picked] of [
    // The picked line keeps the lone match and adds lookat()'s description,
    // as ASCII's does. jon-bell's engine (.cache/lead/oracle/p2x) keeps
    // "≠        iron bars" here, though it describes the square on the
    // autodescribe line.
    ['DECgraphics', '', '≠        iron bars (a window, freshly barred)'],
    // Unchanged by the variant: several matches already reach lookat().
    ['plain', 'OPTIONS=symset:plain\n', '#        can be many things (a window, freshly barred)'],
]) {
    test(`farlook: a barred window reads as its description under ${symset}`, async () => {
        const g = await QuendorGame.start('white-house', extraOptions);
        try {
            await g.place(29, 8);
            await g.keys('s');
            await g.settle();
            await g.keys(';');
            // The prompt's --More-- and the first farlook's tip window.
            for (let i = 0; i < 4 && /--More--|\(end\)/.test(g.screenText()); i++) await g.keys('\r');
            await g.keys('h');
            assert.equal(g.top, 'a window, freshly barred');
            assert.deepEqual(g.last.rng, []);
            await g.keys('.');
            assert.equal(g.top, picked);
            assert.deepEqual(g.last.rng, []);
            assert.equal(g.error, null, g.error?.stack);
        } finally {
            await g.close();
        }
    });
}
