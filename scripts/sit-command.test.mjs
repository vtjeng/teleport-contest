import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ART_EXCALIBUR } from '../js/artifact.js';
import {
    ALTAR,
    BLINDED,
    CONFUSION,
    DEAF,
    DISCLOSE_NO_WITHOUT_PROMPT,
    DRAWBRIDGE_DOWN,
    ECMD_OK,
    ECMD_TIME,
    FOUNTAIN,
    GRAVE,
    GLIB,
    DRAIN_RES,
    ACID_RES,
    A_MAX,
    UTOTYPE_DEFERRED,
    FROMOUTSIDE,
    ICE,
    LADDER,
    LAVAPOOL,
    LEVITATION,
    MOAT,
    OBJ_FLOOR,
    PIT,
    ROOM,
    ROOMOFFSET,
    SHOPBASE,
    SINK,
    STEALTH,
    STAIRS,
    THRONE,
    TT_LAVA,
    TT_PIT,
} from '../js/const.js';
import { game } from '../js/gstate.js';
import { addinv, delobj, useupf } from '../js/invent.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { act_on_act, MCMD, rhack } from '../js/cmd.js';
import { maybe_unhide_at } from '../js/mon.js';
import { eggs_in_water, lays_eggs } from '../js/mondata.js';
import { newMonster } from '../js/monst.js';
import {
    AT_HUGS,
    M1_AMORPHOUS,
    M1_CONCEAL,
    M1_HIDE,
    M1_HUMANOID,
    M1_OVIPAROUS,
    M1_SLITHY,
    M1_SWIM,
    PM_ACID_BLOB,
    PM_FOX,
    PM_GREMLIN,
    PM_QUEEN_BEE,
    PM_LICHEN,
    PM_SNAKE,
    PM_TRAPPER,
    PM_VAMPIRE,
    S_DRAGON,
    S_EEL,
} from '../js/monsters.js';
import { mksobj, mksobj_at, remove_object } from '../js/mkobj.js';
import { objectGenerationEnv } from '../js/object_generation.js';
import {
    COIN_CLASS,
    CORPSE,
    CREAM_PIE,
    EGG,
    FOOD_RATION,
    GOLD_PIECE,
    LARGE_BOX,
    SACK,
    SLIME_MOLD,
    TOWEL,
} from '../js/objects.js';
import { dosit } from '../js/sit.js';

import {
    SIT,
    WAIT,
    loadSitCommandDebugRecipes,
    loadSitCommandRecipe,
    loadSitEggLayingRecipes,
} from './run-sit-command.mjs';
import { canspotmon } from '..//js/display.js';
import { expectTerminated } from './expect-terminated.mjs';
import { setWinStop } from './test-fixtures/win-stop.mjs';

const C_SIT = readFileSync(
    new URL('../nethack-c/upstream/src/sit.c', import.meta.url), 'utf8',
);
const JS_SIT = readFileSync(new URL('../js/sit.js', import.meta.url), 'utf8');

test('dosit calls dotrap with VIASITTING after its sitting message', () => {
    const cStart = C_SIT.indexOf('dosit(void)');
    const cEnd = C_SIT.indexOf('\n/* curse a few inventory items at random! */', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart);
    const cDosit = C_SIT.slice(cStart, cEnd);
    const cSitMessage = cDosit.indexOf(
        'You("%s.", Flying ? "land" : "sit down");',
    );
    const cDotrap = cDosit.indexOf('dotrap(trap, VIASITTING);', cSitMessage);
    assert.ok(cSitMessage >= 0 && cDotrap > cSitMessage);

    const jsStart = JS_SIT.indexOf('export async function dosit(');
    const jsEnd = JS_SIT.indexOf('\n// C ref: sit.c rndcurse()', jsStart);
    assert.ok(jsStart >= 0 && jsEnd > jsStart);
    const jsDosit = JS_SIT.slice(jsStart, jsEnd);
    const jsSitMessage = jsDosit.indexOf(
        "await message(`${Flying(state.u) ? 'You land' : 'You sit down'}.`, state);",
    );
    const jsDotrap = jsDosit.indexOf(
        'await dotrap(trap, VIASITTING, state, rawEnv);', jsSitMessage,
    );
    assert.ok(jsSitMessage >= 0 && jsDotrap > jsSitMessage);
});

test('sit.c dosit awaits burn_away_slime in both lava branches', () => {
    const cStart = C_SIT.indexOf('dosit(void)');
    const cEnd = C_SIT.indexOf('\n/* curse a few inventory items at random! */', cStart);
    assert.ok(cStart >= 0 && cEnd > cStart);
    const cSit = C_SIT.slice(cStart, cEnd);
    const cTrappedOrder = [
        'else if (u.utraptype == TT_LAVA)',
        'You("sit in the %s!", hliquid("lava"));',
        'if (Slimed)\n                    burn_away_slime();',
        'u.utrap += rnd(4);',
        'losehp(d(2, 10), "sitting in lava",',
    ].map((text) => cSit.indexOf(text));
    assert.ok(cTrappedOrder.every((index) => index >= 0));
    assert.deepEqual(cTrappedOrder,
        [...cTrappedOrder].sort((a, b) => a - b));
    const cStandingStart = cSit.indexOf('else if (is_lava(u.ux, u.uy))');
    const cStandingBranch = cSit.slice(cStandingStart);
    const cStanding = [
        'You(sit_message, hliquid("lava"));',
        'burn_away_slime();',
        'if (likes_lava(gy.youmonst.data))',
    ].map((text) => cStandingBranch.indexOf(text));
    assert.ok(cStanding.every((index) => index >= 0));
    assert.deepEqual(cStanding, [...cStanding].sort((a, b) => a - b));

    const jsStart = JS_SIT.indexOf('export async function dosit(');
    const jsEnd = JS_SIT.indexOf('\n}\n\n// C ref: sit.c rndcurse', jsStart) + 3;
    assert.ok(jsStart >= 0 && jsEnd > jsStart);
    const jsSit = JS_SIT.slice(jsStart, jsEnd);
    const jsTrappedOrder = [
        'if (u.utraptype === TT_LAVA)',
        "await message(`You sit in the ${hliquid('lava', { ...rawEnv, state })}!`, state);",
        'if (Slimed(u))\n                    await burn_away_slime(state, rawEnv);',
        'u.utrap += random.rnd(4);',
        "await losehp(random.d(2, 10), 'sitting in lava', KILLED_BY,",
    ].map((text) => jsSit.indexOf(text));
    assert.ok(jsTrappedOrder.every((index) => index >= 0));
    assert.deepEqual(jsTrappedOrder,
        [...jsTrappedOrder].sort((a, b) => a - b));
    const jsStandingStart = jsSit.indexOf('else if (is_lava(u.ux, u.uy, state))');
    const jsStandingBranch = jsSit.slice(jsStandingStart);
    const jsStanding = [
        "await message(sit_message(hliquid('lava', { ...rawEnv, state })), state);",
        'await burn_away_slime(state, rawEnv);',
        'if (likes_lava(species))',
    ].map((text) => jsStandingBranch.indexOf(text));
    assert.ok(jsStanding.every((index) => index >= 0));
    assert.deepEqual(jsStanding, [...jsStanding].sort((a, b) => a - b));
    assert.doesNotMatch(jsSit,
        /note_unported\(['"]timeout\.c burn_away_slime/u);
});

// gt.toplines, which pline.c writes whether or not the row was repainted. A
// dosit() called outside moveloop_core() leaves its line here.
function toplines() {
    return game._ttyToplines ?? '';
}

// The painted top row, which only a command driven through moveloop_core()
// reaches.
function topLine() {
    return game.nhDisplay.grid[0].map(({ ch }) => ch).join('').trimEnd();
}

// Locate a matrix segment by the seed and the keys it types, so reordering the
// matrix cannot silently point a test at a different case.
function segmentFor(seed, moves) {
    const found = loadSitCommandRecipe().segments.find(
        (segment) => segment.seed === seed && segment.moves === `${moves}${WAIT}`,
    );
    assert.ok(found, `the matrix contains seed ${seed} typing ${moves}`);
    return found;
}

// Replay the walk in front of one matrix segment and stop there, so the hero
// stands where its #sit starts from. The caller then calls dosit() directly.
async function standOn(seed, moves, walk) {
    await runSegment({ ...segmentFor(seed, moves), moves: walk });
    game._ttyToplines = '';
}

// The staircase the Rogue of seed 4404011 starts on, which every constructed
// case below rewrites to the terrain it needs. The wait is what dismisses the
// welcome line, so the next pline() has a clear top line to write on.
async function standOnStairs() {
    await standOn(4404011, SIT, WAIT);
    assert.equal(game.level.at(game.u.ux, game.u.uy).typ, STAIRS);
}

// One step east of that staircase, which the second matrix segment walks: the
// hero stands on plain room floor, and dungeon.c On_stairs() no longer answers
// for her square.
async function standOnFloor() {
    await standOn(4404011, `l${SIT}`, `${WAIT}l`);
    assert.equal(heroSquare().typ, ROOM);
}

function heroSquare() {
    return game.level.at(game.u.ux, game.u.uy);
}

function inventoryObjects() {
    const result = [];
    for (let current = game.invent; current; current = current.nobj)
        result.push(current);
    return result;
}

function putObject(otyp, overrides = {}) {
    const obj = mksobj_at(
        otyp,
        game.u.ux,
        game.u.uy,
        true,
        false,
        objectGenerationEnv({ state: game }),
    );
    Object.assign(obj, overrides);
    return obj;
}

// Turn the room the hero stands in into a tended shop, which is what
// shk.c costly_spot() needs to answer TRUE for her square. The shopkeeper
// stands in a corner of the same room, because inhishop() reads its position
// and costly_spot() excludes its own square.
function makeHeroRoomAShop() {
    const roomno = heroSquare().roomno;
    assert.ok(roomno >= ROOMOFFSET, 'the hero stands in a room');
    const room = game.level.rooms[roomno - ROOMOFFSET];
    room.rtype = SHOPBASE;
    game.level.flags.has_shop = 1;
    const shk = newMonster({
        mx: room.lx, my: room.ly, isshk: 1, data: species(),
    });
    shk.mextra = {
        eshk: { shoproom: roomno, shoplevel: game.u.uz, shk: { x: room.lx, y: room.ly } },
    };
    room.resident = shk;
    return shk;
}

// A species record shaped like mons[] but owned by the test, so a flag it sets
// cannot leak into the shared monster table.
function species(overrides = {}) {
    return {
        pmnames: ['thing', 'thing', 'thing'],
        mlet: 0,
        mflags1: 0,
        mflags2: 0,
        mflags3: 0,
        msize: 2,
        mattk: [],
        mmove: 0,
        ...overrides,
    };
}

test('the matrix holds replay inputs only', () => {
    const recipes = [
        loadSitCommandRecipe(),
        ...loadSitCommandDebugRecipes(),
        ...loadSitEggLayingRecipes().map(({ recipe }) => recipe),
    ];
    for (const recipe of recipes) {
        for (const segment of recipe.segments) {
            assert.ok(!('steps' in segment));
            assert.match(
                segment.nethackrc,
                /OPTIONS=name:(?:Sitter|EggProbe2?),/u,
            );
            assert.ok(segment.moves.endsWith(WAIT)
                || segment.moves.endsWith(`${SIT}:${WAIT}`));
        }
    }
    // record-session.mjs keeps one install per recipe, and a debug game leaves
    // a save behind, so each debug segment must travel alone.
    for (const recipe of loadSitCommandDebugRecipes())
        assert.equal(recipe.segments.length, 1);
    const eggRecipes = loadSitEggLayingRecipes();
    assert.equal(eggRecipes.length, 2);
    assert.notEqual(
        eggRecipes[0].recipe.segments[0].seed,
        eggRecipes[1].recipe.segments[0].seed,
    );
});

test('sitting on the stairs spends the turn', async () => {
    // sit.c:535-536 through the sit_message format at :402.
    await standOnStairs();
    const before = game.moves;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), 'You sit on the stairs.');
    // dosit() answers ECMD_TIME; rhack() is what spends the turn, so the
    // counter itself must not have moved inside the command.
    assert.equal(game.moves, before);
});

test('the extended-command prompt dispatches #sit and spends its turn',
    async () => {
    // cmd.c doextcmd()'s switch, the seam this slice opened: the '#sit' row
    // was already in extcmdlist[], so only the case that calls dosit() stood
    // between the prompt and the command. The turn counter moving is what
    // shows rhack() received ECMD_TIME rather than ECMD_OK.
    const stairs = segmentFor(4404011, SIT);
    await runSegment({ ...stairs, moves: WAIT });
    const before = game.moves;
    await runSegment({ ...stairs, moves: `${WAIT}${SIT}` });
    assert.equal(topLine(), 'You sit on the stairs.');
    assert.equal(game.moves, before + 1);
});

test('the throne command menu queues dosit through rhack', async () => {
    // cmd.c act_on_act(MCMD_SIT) queues the dosit function pointer; rhack()
    // must dispatch that function before it reads another command key.
    await standOnStairs();
    heroSquare().typ = THRONE;
    // The setup replay may leave its last canned key pending; this isolated
    // caller check starts with the same empty command queues a live menu owns.
    game.command_queue = [[], []];
    game.in_doagain = false;
    const before = game.moves;

    act_on_act(MCMD.SIT, 0, 0, game);
    assert.equal(game.command_queue[0].at(-1).ec_entry.ef_funct, 'dosit');
    await rhack(0, game);

    assert.ok(toplines().startsWith('You sit on the opulent throne.'));
    assert.ok(!game.unported.has('sit.c throne_sit_effect'));
    assert.equal(game.context.move, 1);
    assert.equal(game.moves, before);
});

test('the terrain chain runs each selected arm in source order', async () => {
    // sit.c:527-560. The two void effect functions that remain unported are
    // skipped at their source call sites after their entry messages.
    const arms = [
        [SINK, 'You sit on the sink.', 'Your rump gets wet.'],
        [ALTAR, 'You sit on the altar.', null],
        [GRAVE, 'You sit on the grave.', null],
        [LADDER, 'You sit on the ladder.', null],
        [LAVAPOOL, 'You sit on the lava.', null],
        [ICE, 'You sit on the ice.', 'The ice feels cold.'],
        [DRAWBRIDGE_DOWN, 'You sit on the drawbridge.', null],
        [THRONE, 'You sit on the opulent throne.', null],
    ];
    for (const [typ, first, second] of arms) {
        await standOnStairs();
        heroSquare().typ = typ;
        // rm.h: the staircase's ladder bits share `flags` with altarmask and
        // the other per-terrain fields; give each arm a fresh square's 0.
        heroSquare().flags = 0;
        if (typ === LAVAPOOL) {
            // The source branch deals real damage; keep this focused branch
            // test alive so its assertions do not need a post-death answer.
            game.u.uhpmax = 1000;
            game.u.uhp = 1000;
        }
        if (typ === ALTAR)
            game.nhDisplay.terminal._inputQueue.push(32, 32, 32, 32);
        const rawEnv = typ === THRONE
            ? { random: { rnd: () => 1, rn2: () => 1 } }
            : undefined;
        assert.equal(await dosit(game, rawEnv), ECMD_TIME, `typ ${typ}`);
        if (typ === ALTAR) {
            assert.ok(toplines().includes('Thou shalt pay, infidel'));
        } else {
            assert.ok(toplines().includes(first), `typ ${typ}: ${toplines()}`);
        }
        if (second) assert.ok(toplines().includes(second), `typ ${typ}`);
        if (typ === ALTAR)
            assert.ok(!game.unported.has('pray.c altar_wrath'));
        if (typ === LAVAPOOL)
            assert.ok(!game.unported.has('timeout.c burn_away_slime'));
        if (typ === THRONE)
            assert.ok(!game.unported.has('sit.c throne_sit_effect'));
    }
});

test('throne_sit_effect keeps its source random-call order on the comfort arm',
    async () => {
    await standOnStairs();
    heroSquare().typ = THRONE;
    const calls = [];
    const random = {
        rnd(n) {
            calls.push(`rnd(${n})`);
            return 1;
        },
        rn2(n) {
            calls.push(`rn2(${n})`);
            return 2;
        },
    };

    assert.equal(await dosit(game, { random }), ECMD_TIME);
    assert.deepEqual(calls, ['rnd(6)', 'rn2(3)']);
    assert.ok(toplines().includes('You feel somehow out of place...'));
});

test('a lethal electric throne stops exercise and throne-removal draws', async () => {
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.u.uz.dnum = game.tower_dnum + 1;
    game.wizard = false;
    game.u.uhp = 1;
    game.invent = null;
    game.iflags.window_inited = false;
    game.flags.end_disclose.fill(DISCLOSE_NO_WITHOUT_PROMPT);
    game.flags.bones = false;
    game.moves = Math.max(game.moves, 2);
    const calls = [];
    const random = {
        rnd(bound) {
            calls.push(`rnd(${bound})`);
            if (bound === 6) return 5;
            if (bound === 13) return 3;
            if (bound === 30) return 30;
            assert.fail(`unexpected rnd(${bound})`);
        },
        rn2(bound) {
            calls.push(`rn2(${bound})`);
            assert.fail(`unexpected rn2(${bound}) after final death`);
        },
    };

    // The fatal losehp() does not return, so neither does dosit().
    await expectTerminated(() => dosit(game, {
        random,
        message: async () => {},
    }));
    assert.equal(game.program_state.gameover, true);
    assert.deepEqual(calls, ['rnd(6)', 'rnd(13)', 'rnd(30)']);
});

test('Vlad throne effect 7 removes an intrinsic before its amusement message',
    async () => {
    // sit.c:special_throne_effect:281-285 calls attrcurse() before the
    // amusement line. Only Vlad's Tower selects this switch; draws 5, 7, and
    // 9 select the throne effect and the Rogue's intrinsic-stealth case.
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.u.uz.dnum = game.tower_dnum;
    game.wizard = false;
    game.u.uprops[STEALTH].intrinsic = FROMOUTSIDE;
    const calls = [];
    const messages = [];
    const random = {
        rnd(bound) {
            calls.push(`rnd(${bound})`);
            if (bound === 6) return 5; // Start the random throne effect.
            if (bound === 13) return 7; // Select throne effect 7.
            if (bound === 11) return 9; // Reach intrinsic stealth at case 9.
            assert.fail(`unexpected rnd(${bound})`);
        },
        rn2(bound) {
            calls.push(`rn2(${bound})`);
            assert.fail(`unexpected rn2(${bound})`);
        },
    };

    assert.equal(await dosit(game, {
        random,
        message: async (line) => messages.push(line),
    }), ECMD_TIME);
    assert.deepEqual(calls, ['rnd(6)', 'rnd(13)', 'rnd(11)']);
    assert.deepEqual(messages, [
        'You sit on the opulent throne.',
        'You feel clumsy.',
        'The throne somehow seems to be amused.',
    ]);
    assert.equal(game.u.uprops[STEALTH].intrinsic, 0);
});

test('ordinary throne effect 7 retains its court-summoning branch', async () => {
    // sit.c:throne_sit_effect:112-123 is distinct from the Vlad throne's
    // special_throne_effect case 7. It selects and names court monsters but
    // never calls attrcurse().
    await standOnStairs();
    heroSquare().typ = THRONE;
    // A different dungeon index pins this fixture outside Vlad's Tower, whose
    // index is game.tower_dnum and selects special_throne_effect().
    game.u.uz.dnum = game.tower_dnum + 1;
    game.wizard = false;
    game.u.uprops[STEALTH].intrinsic = FROMOUTSIDE;
    const calls = [];
    const messages = [];
    // Count the initialized monster grid before and after the C case-7 loop;
    // this distinguishes selecting a court species from creating it.
    const monsterCountBefore = game.level.monsters.flat().filter(Boolean).length;
    const random = {
        rnd(bound) {
            calls.push(`rnd(${bound})`);
            if (bound === 6) return 5; // Select a throne effect.
            if (bound === 13) return 7; // Select effect 7.
            if (bound === 10) return 1; // Make one court-monster attempt.
            return 1; // mkclass() selects its first eligible class member.
        },
        rn2(bound) {
            calls.push(`rn2(${bound})`);
            return 0; // Choose the first eligible aligned court class.
        },
        d(number) {
            return number; // Supply valid low creation stats for the summoned monster.
        },
        rn1(_bound, base) {
            return base; // Keep placement's first coordinate candidate deterministic.
        },
        rne() {
            return 1; // Keep the summoned monster's extra inventory draw bounded.
        },
        rnz(value) {
            return value; // Preserve a valid unscaled duration in the creation tail.
        },
    };

    assert.equal(await dosit(game, {
        random,
        message: async (line) => messages.push(line),
    }), ECMD_TIME);
    assert.deepEqual(calls.slice(0, 3), ['rnd(6)', 'rnd(13)', 'rnd(10)']);
    assert.ok(messages.includes('A voice echoes:'));
    const title = game.flags?.female ? 'Dame' : 'Sire';
    assert.ok(messages.some((line) => line.includes(
        `Thine audience hath been summoned, ${title}!`,
    )));
    assert.ok(
        game.level.monsters.flat().filter(Boolean).length > monsterCountBefore,
        'effect 7 creates the court monster selected by courtmon()',
    );
    assert.equal(game.u.uprops[STEALTH].intrinsic, FROMOUTSIDE);
    assert.ok(!game.unported.has('makemon.c makemon'));
});

test('Vlad throne effect 10 runs blessed remove curse while forcing confusion',
    async () => {
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.u.uz.dnum = game.tower_dnum;
    game.wizard = false;
    game.u.uprops[CONFUSION] ??= { intrinsic: 0, extrinsic: 0 };
    game.u.uprops[CONFUSION].intrinsic = 7;
    const calls = [];
    const random = {
        rnd(n) {
            calls.push(`rnd(${n})`);
            return n === 6 ? 5 : 10;
        },
        rn2(n) {
            calls.push(`rn2(${n})`);
            return 1;
        },
        rn1(n, x) {
            calls.push(`rn1(${n},${x})`);
            return x;
        },
        rne(n) {
            calls.push(`rne(${n})`);
            return 1;
        },
    };

    assert.equal(await dosit(game, { random }), ECMD_TIME);
    assert.deepEqual(calls.slice(0, 3), ['rnd(6)', 'rnd(13)', 'rn2(19)']);
    assert.equal(game.u.uprops[CONFUSION].intrinsic, 7,
        'special_throne_effect restores HConfusion after seffects');
    assert.ok(toplines().includes('You feel like you need some help.'));
    assert.ok(!game.unported.has('sit.c special_throne_effect'));
});

test('throne curse effect keeps its voice message before blindness changes',
    async () => {
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.wizard = false;
    game.u.uluck = 1;
    game.u.moreluck = 0;
    game.u.uprops[BLINDED].intrinsic = 1;
    const calls = [];
    const random = {
        rnd(n) {
            calls.push(`rnd(${n})`);
            return n === 6 ? 5 : 9;
        },
        rn2(n) {
            calls.push(`rn2(${n})`);
            return 2;
        },
        rn1(n, x) {
            calls.push(`rn1(${n},${x})`);
            return x;
        },
    };
    const messages = [];

    assert.equal(await dosit(game, {
        random,
        message: async (line) => messages.push(line),
    }), ECMD_TIME);
    assert.ok(messages.indexOf('A voice echoes:')
        < messages.indexOf('"A curse upon thee for sitting upon this most holy throne!"'));
    assert.deepEqual(calls, ['rnd(6)', 'rnd(13)', 'rn1(100,250)', 'rn2(3)']);
    assert.equal(game.u.uluck, 0);
});

test('take_gold deletes inventory coins and preserves obj_resists RNG order',
    async () => {
    // sit.c:14-35 and throne_sit_effect() case 5 at :102-104. invent.c
    // delobj_core() calls zap.c obj_resists(), which draws rn2(100) even
    // though the ordinary-object resistance chance is zero.
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.wizard = false;
    game.disp ??= {};
    game.disp.botl = false;
    const coin = mksobj(
        GOLD_PIECE,
        true,
        false,
        objectGenerationEnv({ state: game }),
    );
    await addinv(coin, { state: game });
    assert.ok(inventoryObjects().some((obj) => obj.oclass === COIN_CLASS));

    const calls = [];
    const messages = [];
    const random = {
        rnd(n) {
            calls.push(`rnd(${n})`);
            return 5;
        },
        rn2(n) {
            calls.push(`rn2(${n})`);
            return n === 3 ? 1 : 26;
        },
    };
    assert.equal(await dosit(game, {
        random,
        message: async (line) => messages.push(line),
    }), ECMD_TIME);

    assert.deepEqual(calls, ['rnd(6)', 'rnd(13)', 'rn2(100)', 'rn2(3)']);
    assert.ok(!inventoryObjects().some((obj) => obj.oclass === COIN_CLASS));
    assert.deepEqual(messages, ['You sit on the opulent throne.',
        'You notice you have no gold!']);
    assert.equal(game.disp.botl, true);
    assert.ok(!game.unported.has('sit.c take_gold'));
});

test('take_gold reports the source no-coins branch without an object-resistance draw',
    async () => {
    // sit.c:31-32. With no COIN_CLASS object, take_gold reports the strange
    // sensation and does not reach invent.c delobj_core()/zap.c obj_resists().
    await standOnStairs();
    for (let current = game.invent; current;) {
        const next = current.nobj;
        if (current.oclass === COIN_CLASS)
            delobj(current, { state: game });
        current = next;
    }
    assert.ok(!inventoryObjects().some((obj) => obj.oclass === COIN_CLASS));
    heroSquare().typ = THRONE;
    game.wizard = false;
    game.disp ??= {};
    game.disp.botl = false;
    const calls = [];
    const messages = [];
    const random = {
        rnd(n) {
            calls.push(`rnd(${n})`);
            return 5;
        },
        rn2(n) {
            calls.push(`rn2(${n})`);
            return 1;
        },
    };

    assert.equal(await dosit(game, {
        random,
        message: async (line) => messages.push(line),
    }), ECMD_TIME);
    assert.deepEqual(calls, ['rnd(6)', 'rnd(13)', 'rn2(3)']);
    assert.deepEqual(messages, ['You sit on the opulent throne.',
        'You feel a strange sensation.']);
    assert.equal(game.disp.botl, false);
});

test('a water square follows the source goto into the shared in_water arm', async () => {
    // sit.c:430-431 jumps directly to :511-525 before the object-pile arm.
    await standOnStairs();
    heroSquare().typ = MOAT;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.ok(toplines().includes('You sit in the water.'));
});

test('the gremlin guard reads Upolyd, the species and the square', async () => {
    // sit.c:432-434. The fountain alone does not select the goto.
    await standOnStairs();
    heroSquare().typ = FOUNTAIN;
    // Upolyd is false while umonnum matches umonster, so the fountain alone
    // leaves the guard shut and the chain runs on to the final else, where
    // dungeon.c surface() names the fountain.
    game.u.umonnum = game.u.umonster;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), 'Having fun sitting on the fountain?');

    await standOnStairs();
    heroSquare().typ = FOUNTAIN;
    game.u.umonnum = PM_GREMLIN;
    game.youmonst.data = game.mons[PM_GREMLIN];
    assert.equal(await dosit(game), ECMD_TIME);
    assert.ok(toplines().includes('You sit in the water.'));
});

test('an underwater hero sits on the muddy bottom', async () => {
    // sit.c:505-509, whose second term is mondata.h eggs_in_water().
    await standOnStairs();
    game.u.uinwater = 1;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), 'You sit down on the muddy bottom.');
    game.u.uinwater = 0;
});

test('an egg-laying hero returns lay_an_egg() through dosit()', async () => {
    // sit.c:559-560 and 358-399. Use the real queen-bee record so egg type
    // selection and hatch timers receive the source species index.
    await standOnStairs();
    heroSquare().typ = ROOM;
    game.u.umonnum = PM_QUEEN_BEE;
    game.youmonst.data = game.mons[PM_QUEEN_BEE];
    const before = game.u.uhunger;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.ok(toplines().includes('You lay an egg.'));
    const egg = game.level.objects[game.u.ux][game.u.uy];
    assert.equal(egg.otyp, EGG);
    assert.equal(egg.spe, 1);
    assert.equal(egg.quan, 1);
    assert.ok(game.u.uhunger < before);
});

test('lays_eggs and eggs_in_water read the flags mondata.h names', () => {
    // mondata.h:77-79. eggs_in_water() needs all three terms, and only an
    // S_EEL swimmer that lays eggs has them.
    assert.equal(lays_eggs(species({ mflags1: M1_OVIPAROUS })), true);
    assert.equal(lays_eggs(species({ mflags1: 0 })), false);
    assert.equal(eggs_in_water(species({
        mflags1: M1_OVIPAROUS | M1_SWIM, mlet: S_EEL,
    })), true);
    // Each of the three terms alone is not enough.
    assert.equal(eggs_in_water(species({
        mflags1: M1_SWIM, mlet: S_EEL,
    })), false);
    assert.equal(eggs_in_water(species({
        mflags1: M1_OVIPAROUS | M1_SWIM, mlet: S_DRAGON,
    })), false);
    assert.equal(eggs_in_water(species({
        mflags1: M1_OVIPAROUS, mlet: S_EEL,
    })), false);
});

test('a hero who cannot reach the floor gets one of three lines', async () => {
    // sit.c:414-421. All three return ECMD_OK, and none is reachable in a
    // recording: no ported path engulfs the hero, no ported command grants
    // levitation, and the steed guard above returns before a rider's low
    // riding skill can answer the third.
    await standOnStairs();
    game.u.uswallow = 1;
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'There are no seats in here!');
    game.u.uswallow = 0;

    await standOnStairs();
    game.u.uprops[LEVITATION].intrinsic = 1;
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'You tumble in place.');
    game.u.uprops[LEVITATION].intrinsic = 0;

    await standOnStairs();
    // engrave.c can_reach_floor()'s remaining FALSE arm: a holder whose
    // species has an AT_HUGS attack.
    game.u.ustuck = newMonster({
        data: species({ mattk: [{ aatyp: AT_HUGS }] }),
    });
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'You are sitting on air.');
    game.u.ustuck = null;
});

// sit.c:428 names the holder through Monnam(), whose do_it arm
// (do_name.c:863-865) answers "it" for a monster display.h canspotmon()
// rejects. C's comment at 423-424 says the holder "is next to hero", so a
// fixture that leaves it off the map would take that arm for the wrong reason.
// The first neighbouring square the hero can spot a monster on is the one C
// would have put it on.
function holderBesideHero(data) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const monster = newMonster({
            data, mx: game.u.ux + dx, my: game.u.uy + dy,
        });
        if (canspotmon(monster, game)) return monster;
    }
    throw new Error('no square beside the hero holds a spottable monster');
}

test('a holder that is not hugging the hero offers no lap', async () => {
    // sit.c:422-429. can_reach_floor() answers TRUE for a holder without
    // AT_HUGS, so this arm is what meets a hero held by, say, an eel.
    await standOnStairs();
    game.u.ustuck = holderBesideHero(
        species({ pmnames: ['eel', 'eel', 'eel'] }),
    );
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'The eel has no lap.');

    // The same holder invisible: canspotmon() fails and the line names it
    // "It". The arm is unchanged; only the name is.
    await standOnStairs();
    game.u.ustuck = holderBesideHero(
        species({ pmnames: ['eel', 'eel', 'eel'] }),
    );
    game.u.ustuck.minvis = true;
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'It has no lap.');

    await standOnStairs();
    // mhis() is the existing you.h:324 helper over mondata.c
    // pronoun_gender(), so the humanoid half names the holder's lap.
    game.u.ustuck = holderBesideHero(
        species({
            pmnames: ['gnome', 'gnome', 'gnome'],
            mflags1: M1_HUMANOID,
        }),
    );
    assert.equal(await dosit(game), ECMD_OK);
    assert.ok(toplines().includes("won't offer his lap."));
    game.u.ustuck = null;
});

test('the hider write runs after the steed guard and before the rest',
    async () => {
    // sit.c:410-412. The write sits below the steed guard's return and above
    // every other arm, including the two that return ECMD_OK without sitting.
    await standOnStairs();
    game.youmonst.data = species({ mflags1: M1_HIDE });
    game.u.uundetected = 1;
    game.u.uswallow = 1;
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(game.u.uundetected, 0);
    game.u.uswallow = 0;

    await standOnStairs();
    game.youmonst.data = species({ mflags1: M1_HIDE });
    game.u.uundetected = 1;
    game.u.usteed = newMonster({ data: species({ pmnames: ['pony', 'pony', 'pony'] }) });
    assert.equal(await dosit(game), ECMD_OK);
    assert.equal(toplines(), 'You are already sitting on the pony.');
    // The steed guard returned above the write, so the hero is still hidden.
    assert.equal(game.u.uundetected, 1);
    game.u.usteed = null;

    await standOnStairs();
    // "trapper can stay hidden on floor": the third term spares PM_TRAPPER.
    game.youmonst.data = species({ mflags1: M1_HIDE });
    game.u.uundetected = 1;
    game.u.umonnum = PM_TRAPPER;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(game.u.uundetected, 1);
});

test('a coin pile under a dragon reads the hoard against the hero level',
    async () => {
    // sit.c:441-446. Reachable only after a polymorph into a dragon, which
    // this port cannot perform; the arithmetic is pinned from source.
    await standOnStairs();
    game.youmonst.data = species({ mlet: S_DRAGON });
    game.u.ulevel = 1;
    putObject(GOLD_PIECE, { quan: 999 });
    assert.equal(await dosit(game), ECMD_TIME);
    // 999 + 0 carried < 1 * 1000, so the hoard is meager.
    assert.equal(toplines(), 'You coil up around your meager hoard.');

    await standOnStairs();
    game.youmonst.data = species({ mlet: S_DRAGON });
    game.u.ulevel = 1;
    putObject(GOLD_PIECE, { quan: 1000 });
    assert.equal(await dosit(game), ECMD_TIME);
    // 1000 is not less than 1000, so the adjective drops out.
    assert.equal(toplines(), 'You coil up around your hoard.');
});

test('a slithy hero coils around the object instead of sitting on it',
    async () => {
    // sit.c:453-457. Only a polymorphed hero is slithy, so the two lines can
    // differ only in a game this port cannot yet play.
    await standOnStairs();
    putObject(FOOD_RATION);
    game.youmonst.data = species({ mflags1: M1_SLITHY });
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(
        toplines(),
        "You coil up around the food ration.  It's not very comfortable...",
    );
});

test('object sitting uses the supplied state for both naming steps',
    async () => {
        for (const [slithyHero, verb] of [
            [false, 'sit on'],
            [true, 'coil up around'],
        ]) {
            await standOnStairs();
            putObject(SLIME_MOLD, { spe: 7 });

            // dosit() is also used by state projections. This foreign state
            // shares the live level but owns the catalogs which xname() and
            // the() must read as one C global state.
            const state = Object.create(game);
            state.mons = structuredClone(game.mons);
            state.mons[PM_FOX].pmnames = [
                'foreign fox', 'foreign fox', 'foreign fox',
            ];
            state.gf = {
                ffruit: { fname: 'Excalibur', fid: 7, nextf: null },
            };
            state.artilist = structuredClone(game.artilist);
            state.artiexist = structuredClone(game.artiexist);
            state.artilist[ART_EXCALIBUR].name = 'Elsecalibur';
            state.objects = structuredClone(game.objects);
            state.obj_descr = structuredClone(game.obj_descr);
            state.context = { ...game.context };
            state.gd = { ...game.gd };
            state.iflags = { ...game.iflags };
            state.program_state = { ...game.program_state };
            state.u = structuredClone(game.u);
            state.youmonst = {
                ...game.youmonst,
                data: slithyHero
                    ? species({ mflags1: M1_SLITHY })
                    : game.youmonst.data,
            };
            // Keep the GameDisplay prototype so topline appends can use its
            // renderer methods while the foreign state owns its TTY fields.
            state.nhDisplay = Object.create(game.nhDisplay);
            state._pending_message = '';
            state._ttyPreviousMessage = '';
            state._ttyToplines = '';
            setWinStop(state, false);

            assert.equal(await dosit(state), ECMD_TIME);
            assert.equal(
                state._ttyToplines,
                `You ${verb} the Excalibur.  It's not very comfortable...`,
            );
        }
    });

test('a towel is answered before the object is ever named', async () => {
    // sit.c:449-450. The towel arm sits above the xname() line, so the towel
    // is never observed and no tail follows.
    await standOnStairs();
    putObject(TOWEL);
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(
        toplines(), "It's probably not a good time for a picnic...",
    );
});

test('the comfort tail reads Is_box and the material together', async () => {
    // sit.c:470-472. A box suppresses the tail through obj.h Is_box(); a sack
    // suppresses it through objects.c oc_material CLOTH; a food ration has
    // neither and gets the tail. Only the sack has a fresh case, because
    // objnam.c readobjnam() cannot yet wish for a box.
    const cases = [
        [LARGE_BOX, 'You sit on the large box.'],
        [SACK, 'You sit on the sack.'],
        [FOOD_RATION, "You sit on the food ration.  It's not very comfortable..."],
    ];
    for (const [otyp, expected] of cases) {
        await standOnStairs();
        putObject(otyp);
        assert.equal(await dosit(game), ECMD_TIME, `otyp ${otyp}`);
        assert.equal(toplines(), expected);
    }
});

test('an amorphous corpse is squishy and any other corpse is not', async () => {
    // sit.c:458-461. No fresh case reaches the squishy half: on D:1 every
    // amorphous species that leaves a corpse is a mimic the starting hero
    // cannot kill, and objnam.c readobjnam() cannot yet wish for a corpse.
    // The deferred entry sit-amorphous-corpse-has-no-fresh-case records it.
    await standOnStairs();
    const corpse = putObject(CORPSE);
    corpse.corpsenm = PM_ACID_BLOB;
    assert.equal(game.mons[PM_ACID_BLOB].mflags1 & M1_AMORPHOUS,
        M1_AMORPHOUS);
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), "You sit on the corpse.  It's squishy...");

    await standOnStairs();
    const lichen = putObject(CORPSE);
    lichen.corpsenm = PM_LICHEN;
    assert.equal(game.mons[PM_LICHEN].mflags1 & M1_AMORPHOUS, 0);
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(
        toplines(), "You sit on the corpse.  It's not very comfortable...",
    );
});

test('a cream pie squelches and is used up', async () => {
    // sit.c:463-468 through invent.c useupf(). The pie leaves the floor, so
    // the square the hero sits on is bare afterwards.
    await standOnStairs();
    const pie = putObject(CREAM_PIE);
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), 'You sit on the cream pie.  Squelch!');
    assert.equal(game.level.objects[game.u.ux][game.u.uy], null);
    assert.notEqual(pie.where, OBJ_FLOOR);
});

test('a deaf hero sits on the pie without hearing it', async () => {
    // sit.c:464-467 over youprop.h:125 Deaf, whose three terms this walks in
    // turn: the roleplay conduct, the intrinsic and the extrinsic. Deaf
    // suppresses the Soundeffect() and the line, and useupf() runs either way.
    const deafenings = [
        () => { game.u.uroleplay.deaf = true; },
        () => { game.u.uprops[DEAF].intrinsic = 1; },
        () => { game.u.uprops[DEAF].extrinsic = 1; },
    ];
    for (const [index, deafen] of deafenings.entries()) {
        await standOnStairs();
        putObject(CREAM_PIE);
        deafen();
        assert.equal(await dosit(game), ECMD_TIME, `deafening ${index}`);
        assert.equal(toplines(), 'You sit on the cream pie.');
        assert.equal(game.level.objects[game.u.ux][game.u.uy], null);
        game.u.uroleplay.deaf = false;
        game.u.uprops[DEAF].intrinsic = 0;
        game.u.uprops[DEAF].extrinsic = 0;
    }
});

test('a hero who is not a dragon sits on a coin pile', async () => {
    // sit.c:441. Both terms have to hold: the coin arm belongs to a dragon on
    // gold, and any other hero on the same pile gets the ordinary line.
    await standOnStairs();
    putObject(GOLD_PIECE, { quan: 40 });
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(
        toplines(),
        // objnam.c xname() carries no count; doname() is what would add one.
        "You sit on the gold pieces.  It's not very comfortable...",
    );
});

test('the trap arm reads the trap, u.utrap and u.utraptype separately',
    async () => {
    // sit.c:466. The second disjunct is what catches a hero stuck in lava or
    // buried, whose square carries no trap record at all, and TT_LAVA is the
    // lowest u.utraptype it accepts.
    await standOnFloor();
    game.u.utrap = 3;
    game.u.utraptype = TT_PIT;
    // TT_PIT is below TT_LAVA and no trap sits here, so the chain runs on to
    // the final else.
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(toplines(), 'Having fun sitting on the floor?');

    await standOnFloor();
    game.u.utrap = 3;
    game.u.utraptype = TT_LAVA;
    // Keep the source damage call nonlethal; this test is about the trapped
    // lava arm and its message, not the later death confirmation path.
    game.u.uhpmax = 1000;
    game.u.uhp = 1000;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.ok(toplines().includes('You sit in the lava!'));
    game.u.utrap = 0;
});

test('a seen pit under the pile diverts the command into the trap arm',
    async () => {
    // sit.c:437-439. trap.c uteetering_at_seen_pit() is TRUE for a hero who
    // climbed out of a pit and stands on its edge, and it takes the command
    // past the object arm into the trap arm, which calls dotrap() after its
    // source message.
    await standOnStairs();
    putObject(FOOD_RATION);
    game.level.traps.push({
        tx: game.u.ux, ty: game.u.uy, ttyp: PIT, tseen: 1,
    });
    game.u.utrap = 0;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.ok(toplines().includes('You sit down.'));
    assert.ok(!game.unported.has('trap.c dotrap'));

    // A hero still caught in the pit is not teetering, so the object arm runs
    // even though the trap is there. Start a fresh segment to clear the tty
    // message state before testing this second command.
    await standOnStairs();
    putObject(FOOD_RATION);
    game.level.traps.push({
        tx: game.u.ux, ty: game.u.uy, ttyp: PIT, tseen: 1,
    });
    game.u.utrap = 3;
    game.u.utraptype = TT_PIT;
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(
        toplines(), "You sit on the food ration.  It's not very comfortable...",
    );
    game.u.utrap = 0;
});

test('useupf splits a stack and leaves the remainder on the floor', async () => {
    // invent.c useupf():4767-4772. sit.c always passes obj->quan, so only
    // eat.c done_eating(), which passes 1, reaches the split.
    await standOnStairs();
    const pile = putObject(FOOD_RATION, { quan: 3 });
    await useupf(pile, 1, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    });
    const left = game.level.objects[game.u.ux][game.u.uy];
    assert.equal(left, pile);
    assert.equal(left.quan, 2);
});

test('useupf awaits shop billing and recomputes hero concealment', async () => {
    // invent.c useupf():4774-4779 and :4782-4783. The shop call completes
    // before deletion, and hideunder updates u.uundetected from the floor pile.
    await standOnStairs();
    const pie = putObject(CREAM_PIE);
    makeHeroRoomAShop();
    await assert.doesNotReject(() => useupf(pie, pie.quan, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    }));
    assert.equal(game.level.objects[game.u.ux][game.u.uy], null);

    // delobj() runs maybe_unhide_at() over the same square before useupf()'s
    // concealment tail. Both calls leave the deleted square empty.
    await standOnStairs();
    const second = putObject(CREAM_PIE);
    game.youmonst.data = species({ mflags1: M1_CONCEAL });
    game.u.uundetected = 0;
    await useupf(second, second.quan, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    });
    assert.equal(game.level.objects[game.u.ux][game.u.uy], null);

    await standOnStairs();
    const third = putObject(CREAM_PIE);
    game.youmonst.data = species({ mflags1: M1_CONCEAL });
    game.u.uundetected = 1;
    await assert.doesNotReject(() => useupf(third, third.quan, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    }));
    assert.equal(game.level.objects[game.u.ux][game.u.uy], null);
    assert.equal(game.u.uundetected, 0);
    assert.equal(game.unported.has('mon.c hideunder'), false);
    game.u.uundetected = 0;
});

test('deleting a floor object unhides whoever was under it', async () => {
    // invent.c delobj_core():1455-1460 through mon.c maybe_unhide_at().
    await standOnStairs();
    const ration = putObject(FOOD_RATION);
    delobj(ration, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    });
    assert.equal(game.level.objects[game.u.ux][game.u.uy], null);

    // C's maybe_unhide_at() leaves a hidden monster alone when it is neither
    // an object hider with lost cover nor an eel out of water.
    await standOnStairs();
    const x = game.u.ux + 1;
    const y = game.u.uy;
    const second = mksobj_at(
        FOOD_RATION, x, y, true, false, objectGenerationEnv({ state: game }),
    );
    game.level.monsters[x][y] = newMonster({
        mx: x, my: y, mhp: 3, mundetected: 1, data: species(),
    });
    delobj(second, {
        state: game,
        hooks: { extractExternalObject: remove_object },
    });
    assert.equal(game.level.objects[x][y], null);
    game.level.monsters[x][y] = null;
});

test('maybe_unhide_at preserves a concealed monster with valid cover', async () => {
    // mon.c maybe_unhide_at():4713-4718. A M1_CONCEAL monster remains hidden
    // while a suitable floor object still covers its square; hideunder() is
    // called only after that cover disappears or becomes unsuitable.
    await standOnStairs();
    const x = game.u.ux + 1;
    const y = game.u.uy;
    mksobj_at(
        FOOD_RATION,
        x,
        y,
        true,
        false,
        objectGenerationEnv({ state: game }),
    );
    const monster = newMonster({
        mx: x,
        my: y,
        mhp: 3,
        mundetected: 1,
        data: species({ mflags1: M1_CONCEAL }),
    });
    game.level.monsters[x][y] = monster;

    assert.doesNotThrow(() => maybe_unhide_at(x, y, game));
    assert.equal(monster.mundetected, 1);
    game.level.monsters[x][y] = null;
    game.level.objects[x][y] = null;
});

test('maybe_unhide_at returns for a square holding nobody', async () => {
    // mon.c maybe_unhide_at():4703-4712. The `else return` arm is the common
    // one, and it must not stop the delete above it.
    await standOnStairs();
    assert.equal(maybe_unhide_at(game.u.ux + 2, game.u.uy + 2, game), undefined);
    // The hero herself is on this square and is not hidden.
    assert.equal(maybe_unhide_at(game.u.ux, game.u.uy, game), undefined);
    game.u.uundetected = 1;
    // A hidden hero who is neither an object hider nor an eel keeps hiding:
    // mon.c:4734-4738 tests the hero's form as it tests a monster's.
    maybe_unhide_at(game.u.ux, game.u.uy, game);
    assert.equal(game.u.uundetected, 1);
    // A snake (M1_CONCEAL, an object hider) with no cover on its square is
    // unhidden through hideunder().
    const form = game.youmonst.data;
    game.youmonst.data = game.mons[PM_SNAKE];
    try {
        assert.doesNotThrow(
            () => maybe_unhide_at(game.u.ux, game.u.uy, game),
        );
        assert.equal(game.u.uundetected, 0);
    } finally {
        game.youmonst.data = form;
    }
    assert.equal(game.unported.has('mon.c hideunder'), false);
});


test('Vlad throne grease excludes coins and keeps its source RNG and timeout order', async () => {
    const start = C_SIT.indexOf('special_throne_effect(int effect) {');
    const special = C_SIT.slice(start, C_SIT.indexOf('lay_an_egg(void)', start));
    assert.match(special, /oclass != COIN_CLASS[\s\S]*?greased = 1;[\s\S]*?make_glib\(rn1\(101, 100\)\);[\s\S]*?update_inventory\(\)/u);
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.u.uz.dnum = game.tower_dnum;
    game.wizard = false;
    const coin = addinv(mksobj(GOLD_PIECE, false, false, objectGenerationEnv({ state: game })), { state: game });
    const objects = inventoryObjects();
    for (const object of objects) object.greased = false;
    const calls = [], messages = [];
    const random = {
        rnd(n) {
            calls.push(['rnd', n]);
            return n === 6 ? 5 : 6; // Proc the effect, then choose grease case6.
        },
        rn1(n, base) {
            calls.push(['rn1', n, base]);
            return base + 93; // Source rn2(101)=93, inside [100,200].
        },
    };
    assert.equal(await dosit(game, { random, message: async text => messages.push(text) }), ECMD_TIME);
    assert.deepEqual(calls, [['rnd', 6], ['rnd', 13], ['rn1', 101, 100]]);
    assert.deepEqual(messages, ['You sit on the opulent throne.', 'A greasy liquid sprays all over you!']);
    assert.equal(coin.greased, false);
    assert.ok(objects.filter(object => object.oclass !== COIN_CLASS).every(object => object.greased));
    assert.equal(game.u.uprops[GLIB].intrinsic, 193);
    assert.equal(heroSquare().typ, THRONE, 'special throne has no ordinary random removal draw');
    assert.ok(!game.unported.has('sit.c special_throne_effect'));
});


async function specialThroneFixture() {
    await standOnStairs();
    heroSquare().typ = THRONE;
    game.u.uz.dnum = game.tower_dnum;
    game.wizard = false;
}

function selectedThroneRandom(effect, extra = {}) {
    return { rnd: n => n === 6 ? 5 : effect, ...extra }; // C's gate >4, then selected effect.
}

test('Vlad drain checks both resistance terms and permanently lowers peak level', async () => {
    for (const source of [null, 'intrinsic', 'extrinsic']) {
        const resistant = source !== null;
        await specialThroneFixture();
        game.u.ulevel = 2; // Above lethal level-one drain.
        game.u.ulevelmax = 4; // A previously reached higher level.
        if (source) game.u.uprops[DRAIN_RES][source] = 1; // Either C macro term grants resistance.
        const messages = [];
        await dosit(game, { random: selectedThroneRandom(5), message: async t => messages.push(t) });
        assert.equal(game.u.ulevel, resistant ? 2 : 1);
        assert.equal(game.u.ulevelmax, resistant ? 4 : 3);
        assert.ok(messages.includes('Sitting on the throne was a terrible experience.'));
    }
});

test('Vlad teleport schedules the penultimate Gehennom level unless carrying the Amulet', async () => {
    for (const amulet of [false, true]) {
        await specialThroneFixture();
        game.u.uhave.amulet = amulet;
        game.u.utotype = 0;
        const messages = [];
        await dosit(game, { random: selectedThroneRandom(8), message: async t => messages.push(t) });
        if (amulet) {
            assert.equal(game.u.utotype, 0);
            assert.ok(messages.includes('You feel extremely disoriented for a moment.'));
        } else {
            assert.equal(game.u.utotype, UTOTYPE_DEFERRED);
            const dnum = game.valley_level.dnum;
            assert.deepEqual(game.u.utolev, { dnum, dlevel: game.dungeons[dnum].num_dunlevs - 1 });
            assert.equal(game.gd.dfr_post_msg, 'You feel extremely out of place.');
        }
    }
});

test('Vlad polymorph leaves a vampire unchanged', async () => {
    await specialThroneFixture();
    game.youmonst.data = game.mons[PM_VAMPIRE]; // is_vampire selects the no-polyself arm.
    const messages = [];
    await dosit(game, { random: selectedThroneRandom(11), message: async t => messages.push(t) });
    assert.deepEqual(messages, ['You sit on the opulent throne.', 'You feel unworthy.']);
    assert.equal(game.youmonst.data, game.mons[PM_VAMPIRE]);
});

test('Vlad acid chooses source damage bounds before CON exercise', async () => {
    for (const source of [null, 'intrinsic', 'extrinsic']) {
        const resistant = source !== null;
        await specialThroneFixture();
        if (source) game.u.uprops[ACID_RES][source] = 1; // Both terms select rnd(16).
        const calls = [];
        const random = { rnd(n) { calls.push(n); return n === 6 ? 5 : n === 13 ? 12 : 1; },
            rn2: () => 1 }; // One nonfatal damage; exercise stays within C's rn2 branch.
        const before = game.u.uhp;
        await dosit(game, { random, message: async () => {} });
        assert.deepEqual(calls, [6, 13, resistant ? 16 : 80]);
        assert.equal(game.u.uhp, before - 1);
    }
});

test('Vlad ability shuffle draws for all abilities and has no throne-removal draw', async () => {
    await specialThroneFixture();
    const calls = [], messages = [];
    const random = selectedThroneRandom(13, { rn2(n) { calls.push(n); return 2; } });
    // rn2(5)=2 produces zero adjustment for each ability, preserving its base.
    await dosit(game, { random, message: async t => messages.push(t) });
    assert.deepEqual(calls, Array(A_MAX).fill(5));
    assert.ok(messages.includes('As you sit on the throne, your body and mind start to warp.'));
    assert.equal(heroSquare().typ, THRONE);
    const start = C_SIT.indexOf('special_throne_effect(int effect) {');
    const special = C_SIT.slice(start, C_SIT.indexOf('lay_an_egg(void)', start));
    assert.match(special, /ability < A_MAX[\s\S]*?adjattrib\(ability, rn2\(5\) - 2, -1\)/u);
    assert.match(special, /seeems to be calling for help![\s\S]*?msummon\(NULL\);\s*msummon\(NULL\);\s*msummon\(NULL\);/u);
});

test('egg nutrition crossing HUNGRY uses the live dosit hunger operations', async () => {
    const { HUNGRY, NOT_HUNGRY } = await import('../js/const.js');
    await standOnStairs();
    heroSquare().typ = ROOM;
    game.u.umonnum = PM_QUEEN_BEE;
    game.youmonst.data = game.mons[PM_QUEEN_BEE];
    game.u.uhunger = 151; // Any positive source egg nutrition crosses HUNGRY.
    game.u.uhs = NOT_HUNGRY;
    game.u.mh = game.u.mhmax = 100; // Healthy active polymorph HP avoids exhaustion.
    game.nhDisplay.pushKey(32); // Acknowledge the source hunger message after egg output.
    assert.equal(await dosit(game), ECMD_TIME);
    assert.equal(game.u.uhs, HUNGRY);
    assert.equal(game.u.uhunger, 151 - game.objects[EGG].oc_nutrition);
});
