// A key-at-a-time driver for the JavaScript engine, for the undo prototype
// (scripts/game-snapshot.mjs), its exactness check and its benchmark. It is
// not the Phase II adapter: it drives NethackGame the way js/jsmain.js
// playSegment() does, but pushes one key, waits until the game reads the
// next one, and reports where the game stands then.
//
// A wait is a command boundary when cmd.c parse() is reading the first key
// of a command: iflags.in_parse is set and no command has been dispatched
// since the previous boundary (rhack() counts dispatches in
// game._commandDispatchCount once parse() returns). The second digit of a
// count is read with in_parse set too, but after the same dispatch count, so
// it is a prompt.

import { NethackGame } from '../js/jsmain.js';
import { GameDisplay } from '../js/game_display.js';
import { game } from '../js/gstate.js';
import { moveloop_core } from '../js/allmain.js';
import { getRngLog, isTerminated } from '../js/rng.js';
import { nomux_get_cursor } from '../js/tty_rawprint.js';
import { recordedInputCodes } from '../js/jsmain.js';

export function sessionSegment(session, index = 0) {
    const seg = session.segments[index];
    return {
        seed: seg.seed,
        datetime: seg.datetime,
        nethackrc: seg.nethackrc,
        keys: recordedInputCodes(seg.moves ?? ''),
    };
}

export class Driver {
    constructor({ seed, datetime, nethackrc, storage = null }) {
        this.nhGame = new NethackGame({ seed, datetime, nethackrc, storage });
        this.display = new GameDisplay(null);
        this.nhGame._pendingDisplay = this.display;
        this.phase = 'startup';
        this.boundaryDispatch = -1;
        this.rngIndex = 0;
        this._waiter = null;
        this.error = null;
        const nhGame = this.nhGame;
        const installOriginal = nhGame._installCaptureHook.bind(nhGame);
        nhGame._installCaptureHook = () => {
            installOriginal();
            const inner = game._preNhgetchHook;
            game._preNhgetchHook = async () => {
                await inner();
                this._onWait();
            };
        };
    }

    // Start the game and return the observation at its first key wait.
    async start() {
        const settled = this._nextSettle();
        this.run = (async () => {
            const started = await this.nhGame.start();
            if (!started) return;
            for (;;) {
                if (isTerminated()) break;
                await moveloop_core();
                if (game.program_state?.gameover) break;
            }
        })().then(() => {
            this.phase = 'terminal';
            this._settle();
        }, (error) => {
            this.error = error;
            this.phase = 'error';
            this._settle();
        });
        await settled;
        await this._parked();
        return this.observe();
    }

    // The hook that settles a step runs inside nhgetch() before it reaches
    // Terminal.readKey(); wait until the game is parked there, so that a
    // capture or restore never lands between the two.
    async _parked() {
        while (this.phase !== 'terminal' && this.phase !== 'error'
            && !this.display.isWaitingForInput)
            await new Promise((resolve) => setImmediate(resolve));
    }

    _nextSettle() {
        return new Promise((resolve) => { this._waiter = resolve; });
    }

    _settle() {
        const w = this._waiter;
        this._waiter = null;
        w?.();
    }

    _onWait() {
        const dispatch = game._commandDispatchCount ?? 0;
        if (game.iflags?.in_parse && dispatch !== this.boundaryDispatch) {
            this.phase = 'command';
            this.boundaryDispatch = dispatch;
        } else {
            this.phase = 'prompt';
        }
        this._settle();
    }

    // Play one key; resolve once the game waits for the next key or ends.
    async step(code) {
        if (this.phase === 'terminal' || this.phase === 'error')
            throw new Error(`step() after the game reached ${this.phase}`);
        const settled = this._nextSettle();
        this.display.pushKey(code);
        await settled;
        await this._parked();
        if (this.error) throw this.error;
        return this.observe();
    }

    // The screen, cursor and the RNG calls since the previous observation.
    observe() {
        const log = getRngLog();
        const rng = log.slice(this.rngIndex);
        this.rngIndex = log.length;
        const disp = game.nhDisplay;
        return {
            phase: this.phase,
            turn: game.moves ?? 0,
            screen: disp ? disp.serialize() : '',
            cursor: disp ? nomux_get_cursor(disp) : null,
            rng,
        };
    }
}
