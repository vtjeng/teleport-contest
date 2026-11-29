// quendor-play.mjs -- drive a Quendor game through phase2-adapter.mjs for
// the scripted checks in scripts/quendor-levels.test.mjs.
//
// No C game records the extension, so these games check each interaction
// against what the Quendor source says it does: the lines it prints, the
// api.state values it sets and the squares it changes. A game starts as
// the worked example's Quendor game does (a debug-mode Valkyrie with no
// pet, seed 2026), travels to a level by the wizard's ^V level teleport,
// and is then moved and played key by key.

import { readdirSync, readFileSync } from 'node:fs';
import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { u_on_newpos } from '../js/dungeon.js';
import { InMemoryStorage } from '../js/storage.js';

const ROOT = new URL('../', import.meta.url);

// A kit module as the judge passes it: module.json and every .mjs file.
export function kitModule(id) {
    const files = {};
    const walk = (url, prefix) => {
        for (const item of readdirSync(url, { withFileTypes: true })) {
            const rel = `${prefix}${item.name}`;
            if (item.isDirectory()) walk(new URL(`${item.name}/`, url), `${rel}/`);
            else if (item.name.endsWith('.mjs') || rel === 'module.json')
                files[rel] = readFileSync(new URL(item.name, url), 'utf8');
        }
    };
    walk(new URL(`phase2/extensions/${id}/`, ROOT), '');
    return { id, entry: 'index.mjs', files };
}

// The worked example's Quendor launch (phase2/example/session.json,
// segment 2), with options added to its .nethackrc.
function quendorConfig(extraOptions = '') {
    const example = JSON.parse(readFileSync(new URL('phase2/example/session.json', ROOT), 'utf8'));
    const { config } = example.segments[2];
    return { ...config, nethackrc: config.nethackrc + extraOptions,
        jsModules: [kitModule('quendor')] };
}

// The ^V menu letters of the branch's levels, top first, as the wizard's
// level-teleport menu lists them.
export const LEVEL_LETTERS = { 'white-house': 'B', 'twisty-maze': 'C', 'flood-dam-3': 'D',
    quarry: 'E', 'colossal-cave': 'F' };

export class QuendorGame {
    static async start(level = null, extraOptions = '') {
        // Its own storage, so the game can be saved and resumed.
        const storage = new InMemoryStorage();
        const { session } = await createSession(quendorConfig(extraOptions), { storage });
        const play = new QuendorGame(session);
        play.storage = storage;
        play.extraOptions = extraOptions;
        // Character creation: ? then Enter at "Shall I pick", the
        // defaults, and the opening text.
        await play.keys('?\nnny ');
        if (level) await play.keys(`\x16?\n>${LEVEL_LETTERS[level]}`);
        await play.settle();
        return play;
    }

    constructor(session) {
        this.session = session;
        this.last = null;
        this.log = [];
    }

    // Each key of `text`, as the judge sends them. Stops at the end of the
    // game or an engine error, which the adapter keeps.
    async keys(text) {
        for (const key of text) {
            if (this.ended) break;
            this.last = await this.session.step(key);
            // Every line shows on the top line, with --More-- when another
            // follows; record each one shown.
            const line = this.top.replace(/--More--$/, '').trim();
            if (line && line !== this.log.at(-1)) this.log.push(line);
        }
        return this;
    }

    get ended() { return this.last?.phase === 'terminal'; }
    get error() { return this.session.segmentError ?? null; }

    // The top line as shown.
    get top() {
        return this.last.screen.cells[0].map((c) => c.ch).join('').trimEnd();
    }

    // Dismiss --More-- until the game waits for a command.
    async settle(limit = 20) {
        while (!this.ended && limit-- > 0 && /--More--/.test(this.screenText())) await this.keys('\r');
        return this;
    }

    screenText() {
        return this.last.screen.cells.map((row) => row.map((c) => c.ch).join('')).join('\n');
    }

    // The top lines shown since the last call, joined by newlines.
    messages() {
        const fresh = this.log.join('\n');
        this.log = [];
        return fresh;
    }

    // Quendor's api.state.
    get state() { return game.extensions.moduleState.quendor; }
    get hero() { return { x: game.u.ux, y: game.u.uy }; }
    get game() { return game; }

    // Put the hero on (x, y) with no arrival effects (u_on_newpos()), so
    // nothing there asks for a key outside the game's own input loop.
    async place(x, y) {
        await u_on_newpos(x, y, game);
        // The next command's turn brings vision and the map up to date.
        game.vision_full_recalc = 1;
        return this;
    }

    // Save with S and resume in a new launch on the same storage, as the
    // judge's multi-game sessions do; the game continues in this object.
    async saveAndResume() {
        await this.keys('Sy');
        await this.session.close();
        ({ session: this.session, observation: this.last } = await createSession(
            quendorConfig(this.extraOptions), { storage: this.storage }));
        // The welcome back, then (in debug mode) "Do you want to keep the
        // save file?", answered no.
        await this.settle();
        if (/keep the save file/.test(this.top)) await this.keys('n');
        return this.settle();
    }

    async close() { await this.session.close(); }
}
