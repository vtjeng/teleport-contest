// An exact fingerprint of the game state, for checking undo
// (scripts/undo-exactness.mjs). It is independent of
// scripts/game-snapshot.mjs on purpose: it has its own roots and its own
// exclusions, records what the snapshot leaves out (non-enumerable
// properties, accessors, property attributes, prototypes, key order, which
// objects are the same object), and refuses what it cannot read.
//
// Objects are numbered in the order a breadth-first walk first meets them,
// so two graphs fingerprint alike only when they have the same shape, the
// same sharing and the same values.

import { createHash } from 'node:crypto';

import { game } from '../js/gstate.js';
import { liveVisionBufferViews, transparencyIndexViews } from '../js/vision.js';
import { Terminal } from '../js/terminal.js';

// The fields that differ between two runs whatever the game does: the
// pending key read of the Terminal and its read counter.
const VOLATILE = new Set(['_inputResolver', '_inputQueue', '_activeOptions', '_waitEpoch']);

const TYPED_ARRAY = Object.getPrototypeOf(Int8Array);

function protoName(obj) {
    const proto = Object.getPrototypeOf(obj);
    if (proto === null) return 'null';
    if (proto === Object.prototype) return 'O';
    if (proto === Array.prototype) return 'A';
    return Object.hasOwn(proto, 'constructor') ? proto.constructor.name : '?';
}

export function fingerprintRoots() {
    return {
        game,
        vision: liveVisionBufferViews(),
        transparency: transparencyIndexViews(),
    };
}

// Returns a sha256 hex digest; with `parts`, one digest per top-level key of
// `game` as well (each numbered on its own), to localize a difference.
export function fingerprint(roots = fingerprintRoots(), { parts = false } = {}) {
    const whole = digest(Object.values(roots));
    if (!parts) return whole;
    const byKey = {};
    for (const key of Object.keys(roots.game)) byKey[key] = digest([roots.game[key]]);
    for (const key of Object.keys(roots)) if (key !== 'game') byKey[`<${key}>`] = digest([roots[key]]);
    return { whole, byKey };
}

// The text a digest hashes, for finding what differs between two states.
export function fingerprintText(rootValues) {
    return digest(rootValues, true);
}

function digest(rootValues, asText = false) {
    const hash = createHash('sha256');
    const text = [];
    const ids = new Map();
    const queue = [];
    let buf = '';
    const out = (s) => {
        buf += s;
        if (buf.length > 1 << 16) { if (asText) text.push(buf); else hash.update(buf); buf = ''; }
    };
    const ref = (v) => {
        switch (typeof v) {
        case 'undefined': return 'u';
        case 'boolean': return v ? 'T' : 'F';
        case 'number': return Object.is(v, -0) ? 'n-0' : `n${v}`;
        case 'bigint': return `g${v}`;
        case 'string': return `s${JSON.stringify(v)}`;
        case 'symbol': return `y${String(v.description)}`;
        case 'function': return `f${v.name}`;
        default: {
            if (v === null) return 'N';
            let id = ids.get(v);
            if (id === undefined) {
                id = ids.size;
                ids.set(v, id);
                queue.push(v);
            }
            return `#${id}`;
        }
        }
    };
    for (const r of rootValues) out(`R${ref(r)};`);
    for (let qi = 0; qi < queue.length; qi++) {
        const obj = queue[qi];
        const tag = Object.prototype.toString.call(obj);
        if (obj instanceof Promise || obj instanceof WeakMap || obj instanceof WeakSet
            || obj instanceof WeakRef || tag.includes('Generator'))
            throw new TypeError(`fingerprint: cannot read a ${tag}`);
        out(`\n${qi}:${protoName(obj)}`);
        if (obj instanceof TYPED_ARRAY) {
            out(`[${Array.prototype.join.call(obj, ',')}]`);
            continue;
        }
        if (obj instanceof Map) {
            for (const [k, v] of obj) out(`{${ref(k)}=${ref(v)}}`);
        } else if (obj instanceof Set) {
            for (const v of obj) out(`{${ref(v)}}`);
        }
        const volatile = obj instanceof Terminal;
        for (const key of Reflect.ownKeys(obj)) {
            if (volatile && VOLATILE.has(key)) continue;
            const d = Object.getOwnPropertyDescriptor(obj, key);
            const flags = `${d.enumerable ? 'e' : ''}${d.configurable ? 'c' : ''}${'value' in d && d.writable ? 'w' : ''}`;
            const name = typeof key === 'symbol' ? `@${key.description}` : key;
            if ('value' in d) out(`|${name}:${flags}=${ref(d.value)}`);
            else out(`|${name}:${flags}=get ${d.get?.name ?? ''}/set ${d.set?.name ?? ''}`);
        }
    }
    if (asText) { text.push(buf); return text.join(''); }
    hash.update(buf);
    return hash.digest('hex');
}
