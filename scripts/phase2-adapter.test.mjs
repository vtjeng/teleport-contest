// Cover phase2-adapter.mjs's containment of an engine error and its phase
// reporting. Recorded play (scripts/phase2-replay.mjs) checks the
// observations themselves.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { getRngLog } from '../js/rng.js';
import { launchConfig } from './phase2-replay.mjs';

// A wizard-mode Valkyrie with every character choice set, so the game starts
// with no selection prompts: the first observation is the opening story's
// --More--, and one space reaches the first command.
const CONFIG = {
    seed: 7,
    datetime: '20260115120000',
    tzOffset: 0,
    nethackrc: 'OPTIONS=name:Explorer,role:Valkyrie,race:human,'
        + 'gender:female,align:neutral\n'
        + 'OPTIONS=playmode:debug,!tutorial,!autopickup\n',
};

async function play(keys, config = CONFIG) {
    const { session, observation } = await createSession(config);
    const observations = [observation];
    for (const key of keys) observations.push(await session.step(key));
    return { session, observations };
}

test('an engine error ends the game with the screens captured before it', async () => {
    // A reference game: the story, the first command boundary, then `i`,
    // whose inventory menu draws cells, and Escape back to a command.
    const reference = await play([' ', 's', 'i', '\x1b']);
    await reference.session.close();

    // The same game, with the terminal grid's cell writer throwing from the
    // inventory menu on: the error reaches drive() from inside the engine,
    // as an unported path's Unsupported*Error does.
    const { session, observations } = await play([' ', 's']);
    const display = game.nhDisplay;
    display.setCell = () => { throw new Error('injected cell-writer failure'); };
    const crashed = await session.step('i');

    assert.deepEqual(observations, reference.observations.slice(0, 3));
    // The crash observation keeps the last screen captured before the error
    // and reports the PRNG calls made up to it. `i` draws no random number,
    // so the reference's call list for `i` is the one to match.
    assert.equal(crashed.phase, 'terminal');
    assert.deepEqual(crashed.screen, observations[2].screen);
    assert.deepEqual(crashed.rng, reference.observations[3].rng);
    assert.deepEqual(crashed.animationFrames, []);
    assert.equal(session.segmentError.message, 'injected cell-writer failure');

    // Later keys neither throw nor change anything.
    for (const key of ['\x1b', 'j', '\n']) {
        const later = await session.step(key);
        assert.deepEqual(later, { ...crashed, rng: [], animationFrames: [] });
    }
    await session.close();
    await assert.rejects(session.step(' '), /closed/);

    // Nothing of the crashed game reaches the next one.
    const fresh = await play([' ', 's', 'i', '\x1b']);
    await fresh.session.close();
    assert.deepEqual(fresh.observations, reference.observations);
});

test('only the first key of a new command is a command boundary', async () => {
    // `2` starts a count, so the wait for its next digit or the command is a
    // prompt; `F` is a prefix whose direction is read by a second parse();
    // Escape cancels it. With number_pad on, `n` starts a count.
    const { session, observations } = await play([' ', '2', 's', 'F', '\x1b']);
    await session.close();
    assert.deepEqual(observations.map((o) => o.phase),
        ['prompt', 'command', 'prompt', 'command', 'prompt', 'command']);

    const numberPad = await play([' ', 'n', '2', 's'], {
        ...CONFIG,
        nethackrc: `${CONFIG.nethackrc}OPTIONS=number_pad:1\n`,
    });
    await numberPad.session.close();
    assert.deepEqual(numberPad.observations.map((o) => o.phase),
        ['prompt', 'command', 'prompt', 'prompt', 'command']);
});

test('the PRNG log holds only the calls no observation has reported yet', async () => {
    // phase2/UNDO.md, "The 10 performance points", bounds a workload's
    // resident-memory growth, and a workload plays the same moves forward
    // many times. The log of js/rng.js would otherwise grow with every call
    // for as long as the session lasts, so each observation takes its calls
    // out. `s` searches for one turn, which draws random numbers (monster
    // movement, the search itself); the ^Z after it (js/undo.js) takes the
    // search back.
    const { session, observations } = await play([' ', 's']);
    assert.equal(observations.at(-1).phase, 'command');
    assert.ok(observations.at(-1).rng.length > 0, 'the search drew random numbers');
    assert.equal(getRngLog().length, 0);
    const undone = await session.step('\x1a');
    assert.deepEqual(undone.rng, []);
    assert.equal(getRngLog().length, 0);
    // The same search again reports the same calls as the first time.
    assert.deepEqual((await session.step('s')).rng, observations.at(-1).rng);
    assert.equal(getRngLog().length, 0);
    await session.close();
});

test('the cursor keeps the recorder\'s raw row past the last screen row', async () => {
    // Recorder patch 006 nomux_raw_putch() counts raw-mode rows past the
    // 24th, so a startup list longer than the screen leaves the recorded
    // cursor below it while the cells keep rows 0-23. This recording's
    // first segment opens with its rc file's option errors, which C
    // raw-prints in a list that ends below the screen: the recorded cursor
    // of its first observation is column 0, row 25.
    const recording = JSON.parse(readFileSync(new URL(
        '../recordings/synthetic/interface-probes-p1-00020.session.json', import.meta.url), 'utf8'));
    const { steps, moves, ...segment } = recording.segments[0];
    const [col, row] = steps[0].cursor;
    assert.deepEqual([col, row], [0, 25]);
    const { session, observation } = await createSession(launchConfig(segment));
    await session.close();
    assert.deepEqual(observation.screen.cursor, { row, col, visible: true });
});
