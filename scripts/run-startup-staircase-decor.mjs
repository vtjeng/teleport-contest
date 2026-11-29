#!/usr/bin/env node

// Record and replay startup on the up staircase with mention_decor set
// against the patched C reference. The cases cross autopickup and verbose
// wording with an ordinary calendar and the maximal full-moon-plus-Friday
// message sequence.
//
// f08b2abe defers mention_decor until after the startup messages:
// initoptions_finish() disregards it (options.c:7352), and moveloop() sets it
// only after moveloop_preamble(), through rcfile_only_this_option() in
// maybe_do_tutorial()'s no-tutorial arm (allmain.c:588) and again in
// moveloop() itself (allmain.c:601). Setting it resets
// iflags.prev_decor to STONE (options.c:5433-5434), and startup calls no
// describe_decor(), so the first command boundary shows the last startup
// message and no staircase line.

import { NORMAL_SPEED, OBJ_INVENT, STAIRS, STONE } from '../js/const.js';
import { game } from '../js/gstate.js';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { stairway_at } from '../js/stairs.js';
import { validateCleanRecipe } from './diff-fresh.mjs';
import { runFreshMatrix, runMatrixCli } from './fresh-matrix.mjs';
import { winStop } from './test-fixtures/win-stop.mjs';

function nethackrc(name, autopickup, verbose = true) {
    return [
        `OPTIONS=name:${name},role:Healer,race:human,gender:male,`
            + 'align:neutral',
        'OPTIONS=!legacy,!tutorial,!splash_screen,pettype:none,!acoustics,'
            + `mention_decor,${autopickup ? '' : '!'}autopickup,`
            + `${verbose ? '' : '!'}verbose`,
        '',
    ].join('\n');
}

export function loadStartupStaircaseDecorRecipe() {
    return validateCleanRecipe({
        version: 5,
        segments: [
            {
                seed: 7310501,
                // This Tuesday has lunar phase seven and is not the 13th.
                datetime: '20340117112233',
                nethackrc: nethackrc('DecorQuiet', false),
                // The welcome line fits without --More-- and stays at the
                // first command boundary.
                moves: '',
            },
            {
                seed: 7310502,
                // This Friday the 13th is also a full moon.
                datetime: '20300913120000',
                nethackrc: nethackrc('DecorMax', true),
                // The two spaces dismiss welcome and full moon; the Friday
                // line stays at the first command boundary.
                moves: '  ',
            },
            {
                seed: 7310503,
                datetime: '20340117112233',
                nethackrc: nethackrc('DecorTerse', false, false),
                moves: '',
            },
        ],
    }, 'startup staircase decor recipe');
}

function storageProbe() {
    const values = new Map();
    return {
        values,
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); },
        get length() { return values.size; },
        key(index) { return [...values.keys()][index] ?? null; },
    };
}

export async function verifyStartupStaircaseDecorSegment(segment) {
    const storage = storageProbe();
    let boundary = null;
    const replay = await runSegment(
        { ...segment, storage },
        { onBoundary: (error) => { boundary = error; } },
    );
    if (boundary) throw boundary;

    const { u } = game;
    const stair = stairway_at(u.ux, u.uy, game);
    if (game.level.at(u.ux, u.uy).typ !== STAIRS
        || !stair?.up || !stair.u_traversed || stair.isladder) {
        throw new Error('startup did not retain the traversed up staircase');
    }
    if (u.uz.dnum !== 0 || u.uz.dlevel !== 1
        || u.ux0 !== u.ux || u.uy0 !== u.uy
        || game.moves !== 1 || game.context.move !== 0
        || u.umovement !== NORMAL_SPEED) {
        throw new Error('startup changed the hero position or turn state');
    }
    const maximal = segment.datetime === '20300913120000';
    // welcome() (allmain.c:899) and moveloop_preamble()'s calendar messages
    // (allmain.c:55, 62); Phase II recordings of these segments show the
    // last of them, with no staircase line, at the first command.
    const lastLine = maximal
        ? 'Watch out!  Bad things can happen on Friday the 13th.'
        : `Hello ${/name:(\w+)/u.exec(segment.nethackrc)[1]}, welcome to NetHack!`
            + '  You are a neutral male human Healer.';
    if (game._pending_message !== lastLine
        || game._ttyToplines !== lastLine
        || winStop(game)
        || game.nhDisplay.inputQueueLength !== 0) {
        throw new Error('startup did not stop at the first command boundary');
    }
    if (!game.flags.mention_decor || game.iflags.prev_decor !== STONE) {
        throw new Error('startup did not set mention_decor after its messages');
    }

    const inventory = [];
    for (let object = game.invent; object; object = object.nobj)
        inventory.push(object);
    if (inventory.length === 0
        || inventory.some((object) => object.where !== OBJ_INVENT
            || object.pickup_prev)) {
        throw new Error('startup changed inventory ownership or pickup memory');
    }
    for (const field of [
        'uarm', 'uarmc', 'uarmh', 'uarmf', 'uarms', 'uarmg', 'uarmu',
        'uwep', 'uswapwep', 'uquiver',
    ]) {
        if (game[field] && !inventory.includes(game[field])) {
            throw new Error(`startup detached equipped inventory field ${field}`);
        }
    }
    if (game.level.objects[u.ux][u.uy] !== null) {
        throw new Error('startup changed the empty staircase floor chain');
    }
    if (game.disp.botl || game.disp.botlx) {
        throw new Error('startup left the initial status display dirty');
    }
    // Replay startup creates an empty scorefile under the vfs:record key.
    if (storage.length !== 1 || storage.getItem('vfs:record') !== '') {
        throw new Error('startup changed persisted storage');
    }

    const preambleCalls = replay.getRngLog().filter((entry) =>
        entry.startsWith('rnd(9000)') || entry.startsWith('rnd(30)'));
    if (preambleCalls.length !== 2
        || !preambleCalls[0].startsWith('rnd(9000)')
        || !preambleCalls[1].startsWith('rnd(30)')) {
        throw new Error('startup changed preamble PRNG order');
    }

    if (game.flags.pickup !== maximal
        || game.flags.moonphase !== (maximal ? 4 : 7)
        || game.flags.friday13 !== maximal
        || u.uluck !== 0) {
        throw new Error('startup changed calendar or autopickup state');
    }
}

export async function runStartupStaircaseDecorMatrix() {
    return runFreshMatrix({
        entries: [{
            label: 'startup staircase decor',
            recipe: loadStartupStaircaseDecorRecipe(),
        }],
        summaryLabel: 'STARTUP STAIRCASE DECOR',
        verifySegment: verifyStartupStaircaseDecorSegment,
    });
}

runMatrixCli(import.meta.url, runStartupStaircaseDecorMatrix, 'startup staircase decor');
