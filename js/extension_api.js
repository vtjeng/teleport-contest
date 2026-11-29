// extension_api.js — the operations of the Phase II extension API: the
// `api` object each enabled module's install(api) and level builders
// receive. Spec: phase2/extensions/API.md, sections 1, 4 and 5 (cited
// below as "API.md, <section>"). js/extensions.js loads the modules and
// dispatches the hooks; it imports this file only once a module is
// enabled, so an ordinary game never loads it.
//
// Every operation copies values in and out: engine structs never reach a
// module (API.md, "Semantic Entity Views"). Every operation names its
// engine state through `state` (the game), so nothing here keeps state of
// its own between games.

import { game } from './gstate.js';
import { rn2, rn2_on_display_rng } from './rng.js';
import { ttyPline } from './tty_message.js';
import { yn_function } from './cmd.js';
import { extension_runtime, is_extension_hook } from './extensions.js';

// An operation this host does not provide yet. Calling it ends the game as
// an engine error, which the adapter contains; it never stands in for the
// operation's behavior.
function unimplemented(name) {
    return () => {
        throw new Error(`extension API operation ${name} is not implemented by this host`);
    };
}

// ── api.state (API.md, "Persistent State") ──

const MAX_STRING = 1048576;
// The State's 256 levels, counted from its global part; a module's value
// starts at the fifth.
const MAX_DEPTH = 256 - 4;

// A deep JSON clone of `value` that a save can hold, or a TypeError for
// one it cannot (a `__proto__` key, a `constructor` member holding an
// object with its own `prototype`, too deep, a string too long). JSON's
// own rules make NaN, Infinity and holes null and drop undefined members.
function state_clone(value) {
    if (value === undefined) return null;
    const text = JSON.stringify(value);
    if (text === undefined) throw new SyntaxError('api.state.set: the value has no JSON form');
    const clone = JSON.parse(text);
    const check = (node, depth) => {
        if (typeof node === 'string') {
            if ([...node].length > MAX_STRING)
                throw new TypeError('api.state.set: a string is longer than 1048576 code points');
            return;
        }
        if (!node || typeof node !== 'object') return;
        if (depth > MAX_DEPTH) throw new TypeError('api.state.set: the value nests too deeply for a save');
        for (const key of Object.keys(node)) {
            if (key === '__proto__') throw new TypeError('api.state.set: a member is named __proto__');
            check(node[key], depth + 1);
        }
    };
    // JSON.parse keeps a "__proto__" key as an own property, so the check
    // sees it.
    if (value && typeof value === 'object') {
        const walk = (node) => {
            if (!node || typeof node !== 'object') return;
            for (const key of Object.keys(node)) {
                const member = node[key];
                if (key === 'constructor' && member && typeof member === 'object'
                    && Object.hasOwn(member, 'prototype'))
                    throw new TypeError('api.state.set: a constructor member has its own prototype');
                walk(member);
            }
        };
        walk(value);
    }
    check(clone, 1);
    return clone;
}

function make_state_api(state, id) {
    // Looked up on every call: undo and import replace game.extensions.
    const map = () => state.extensions.moduleState[id];
    return Object.freeze({
        get(key) {
            const current = map();
            if (!Object.hasOwn(current, key)) return undefined;
            return JSON.parse(JSON.stringify(current[key]));
        },
        set(key, value) {
            if (String(key) === '__proto__') throw new TypeError('api.state.set: the key __proto__');
            map()[String(key)] = state_clone(value);
        },
    });
}

// ── Building the api object ──

export function make_extension_api(state, installed) {
    const runtime = extension_runtime(state);
    runtime.listeners ??= {};
    const api = {
        state: make_state_api(state, installed.module.id),
        // API.md, section 3: listeners run in installed order, then
        // registration order.
        on(event, callback) {
            if (!is_extension_hook(event)) throw new TypeError(`api.on: no hook named ${event}`);
            if (typeof callback !== 'function') throw new TypeError('api.on: the listener must be a function');
            (runtime.listeners[event] ??= []).push(callback);
        },
        // API.md, "Core & Inventory Operations".
        moves: () => state.moves,
        rn2: (n) => rn2(n),
        displayRn2: (n) => rn2_on_display_rng(n, state),
        pline: async (text) => { await ttyPline(String(text), state); },
        yn: async (question) => yn_function(String(question), 'yn', 'n', false, state),
    };
    for (const name of ['hero', 'monsters', 'objects_at', 'passage', 'createObject',
        'setLock', 'markPrize', 'consume', 'step', 'monsterAt', 'shove', 'moveObject',
        'sendObject', 'hurtle', 'teleport', 'transfer'])
        api[name] ??= unimplemented(`api.${name}`);
    api.map = {};
    for (const name of ['getmap', 'canSee', 'isLit', 'reveal', 'setDescription',
        'setStructure', 'setTerrain', 'reflect', 'unreflect', 'permuteRectangles'])
        api.map[name] ??= unimplemented(`api.map.${name}`);
    api.monster = {};
    for (const name of ['current', 'name', 'create', 'remove', 'inventory', 'stow',
        'take', 'anger', 'flee', 'transfer'])
        api.monster[name] ??= unimplemented(`api.monster.${name}`);
    api.des = {};
    api.selection = {};
    return api;
}

// ── Content types (API.md, "export const content", "Types made `like` a
// native one") ──

export function register_extension_content(state = game, installed = []) {
    void state;
    void installed;
}
