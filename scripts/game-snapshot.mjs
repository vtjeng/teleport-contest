// Prototype whole-game snapshot and restore at a command boundary, for
// Phase II undo (phase2/UNDO.md). Not shipped: it lives under scripts/ until
// the design is chosen. scripts/undo-exactness.mjs checks it and
// scripts/undo-bench.mjs measures it.
//
// Both designs restore IN PLACE: every object keeps its identity and only
// its slots are written back. At a command boundary the engine is parked in
// an await inside nhgetch() (moveloop_core -> rhack -> parse -> readchar ->
// nhgetch -> Terminal.readKey), and those parked frames, module bindings such
// as js/vision.js's buffers, and identity-keyed tables such as js/hack.js
// spoteffectsStatics all hold references into the graph. A restore that
// built a new graph would leave every one of them pointing at the old one.
//
// What a snapshot covers: everything reachable from snapshotRoots(), minus
// the host plumbing that scripts/game-state-inventory.mjs HOST_FIELDS names
// (the capture hooks, the storage handle, the Terminal's pending key read).
// A function is shared by reference and not looked into; a Promise, a
// generator or a weak collection in the graph is an error, because its state
// cannot be read.
//
// Per object a record holds:
//   plain object or class instance: its enumerable own string keys, in order,
//     and their values. Non-enumerable properties (the js/mkobj.js struct obj
//     union aliases, which are accessors over enumerable backing fields, and
//     the js/display.js glyph and a11y sidecars, which are written once when
//     the object is made) are not recorded; scripts/undo-exactness.mjs
//     fingerprints them, so a change to one would show there.
//   array: a copy of its elements (holes kept); typed array: a copy;
//   Map: its entries; Set: its values.
//
// Design "full" records every reachable object at every capture and writes
// every record back on restore.
//
// Design "versioned" keeps, per object, the list of records it had at the
// captures where it changed (one shared record while it does not), and per
// capture the list of objects that changed. Restoring from capture P to
// capture T writes the version current at T into each object that changed
// between them, so its cost follows the number of objects changed in the
// span, not the size of the game. A capture still compares every reachable
// object with its latest version, except under a parked level
// (game._savedLevels[ledger], js/save.js savelev()), whose entry is walked
// once and then skipped while the same entry object stays parked: nothing
// writes a parked level until getlev() takes it back, and
// scripts/undo-exactness.mjs checks that by walking it again at every
// capture.
//
// Frozen objects need no record and get none; their children are still
// walked.

import { game } from '../js/gstate.js';
import { liveVisionBufferViews, transparencyIndexViews } from '../js/vision.js';
import { HOST_FIELDS } from './game-state-inventory.mjs';

// The objects undo restores, beyond `game`: module-level game state that is
// reachable from scripts/ (see REGISTRY in scripts/game-state-inventory.mjs).
export function snapshotRoots() {
    return [game, ...liveVisionBufferViews(), ...transparencyIndexViews()];
}

// ── Records ──────────────────────────────────────────────────────────────

const HOST_KEYS = {
    game: new Set(HOST_FIELDS.game),
    Terminal: new Set(HOST_FIELDS.Terminal),
    GameDisplay: new Set(HOST_FIELDS.GameDisplay),
};

// The three objects that carry host fields, looked up once per capture or
// restore and compared by identity.
let hostGame = null;
let hostDisplay = null;
let hostTerminal = null;
function bindHosts() {
    hostGame = game;
    hostDisplay = game.nhDisplay ?? null;
    hostTerminal = hostDisplay?.terminal ?? null;
}
function hostKeys(obj) {
    if (obj === hostGame) return HOST_KEYS.game;
    if (obj === hostDisplay) return HOST_KEYS.GameDisplay;
    if (obj === hostTerminal) return HOST_KEYS.Terminal;
    return null;
}

const TYPED_ARRAY = Object.getPrototypeOf(Int8Array);

// Kinds: 0 object, 1 array, 2 typed array, 3 Map, 4 Set; cached per
// prototype.
const KIND = new Map([
    [Object.prototype, 0], [null, 0], [Array.prototype, 1],
    [Map.prototype, 3], [Set.prototype, 4],
]);
function classify(obj) {
    if (Array.isArray(obj)) return 1;
    if (obj instanceof TYPED_ARRAY) return 2;
    if (obj instanceof Map) return 3;
    if (obj instanceof Set) return 4;
    const tag = Object.prototype.toString.call(obj);
    if (obj instanceof Promise || obj instanceof WeakMap || obj instanceof WeakSet
        || obj instanceof WeakRef || tag.includes('Generator'))
        throw new TypeError(`game snapshot: cannot capture a ${tag} in the game state`);
    return 0;
}
function kindOf(obj) {
    const proto = Object.getPrototypeOf(obj);
    let kind = KIND.get(proto);
    if (kind === undefined) {
        kind = classify(obj);
        KIND.set(proto, kind);
    }
    return kind;
}

// Frozen and not a Map or Set (freezing those leaves their entries
// mutable): such an object cannot change, so it needs no versions.
function immutable(obj, kind) {
    return kind < 3 && Object.isFrozen(obj);
}

// A record: { kind, keys, vals }. keys only for kind 0; for a Map, vals
// alternates key, value. A host field keeps its place in `keys` with the
// value HOST, so that a restore keeps the key order without touching it.
const HOST = Symbol('host field');
function makeRecord(obj, kind) {
    switch (kind) {
    case 1:
    case 2: return { kind, keys: null, vals: obj.slice() };
    case 3: {
        const vals = [];
        for (const [k, v] of obj) vals.push(k, v);
        return { kind, keys: null, vals };
    }
    case 4: return { kind, keys: null, vals: [...obj] };
    default: {
        const skip = hostKeys(obj);
        const keys = [];
        const vals = [];
        for (const k in obj) {
            if (!Object.hasOwn(obj, k)) continue;
            keys.push(k);
            vals.push(skip && skip.has(k) ? HOST : obj[k]);
        }
        return { kind, keys: internKeys(keys), vals };
    }
    }
}

// Records of objects with the same key list share one keys array; most
// objects a move changes are cells of a few shapes.
const KEY_LISTS = new Map();
function internKeys(keys) {
    const id = keys.join('\u0000');
    const known = KEY_LISTS.get(id);
    if (known) return known;
    KEY_LISTS.set(id, keys);
    return keys;
}

// Different values, counting NaN equal to itself (a NaN slot does occur).
function differ(a, b) {
    return a !== b && (a === a || b === b);
}

// True when `obj` still holds what `rec` recorded.
function matches(obj, rec) {
    const vals = rec.vals;
    const n = vals.length;
    switch (rec.kind) {
    case 1:
    case 2:
        if (obj.length !== n) return false;
        for (let i = 0; i < n; i++) if (differ(obj[i], vals[i])) return false;
        // A hole and an undefined element read alike here; the exactness
        // check would show a difference between them.
        return true;
    case 3: {
        if (obj.size * 2 !== n) return false;
        let i = 0;
        for (const [k, v] of obj) {
            if (differ(vals[i], k) || differ(vals[i + 1], v)) return false;
            i += 2;
        }
        return true;
    }
    case 4: {
        if (obj.size !== n) return false;
        let i = 0;
        for (const v of obj) if (differ(vals[i++], v)) return false;
        return true;
    }
    default: {
        const rk = rec.keys;
        let i = 0;
        for (const k in obj) {
            if (i >= n || k !== rk[i]) return false;
            if (vals[i] !== HOST && differ(obj[k], vals[i])) return false;
            i++;
        }
        return i === n;
    }
    }
}

function writeRecord(obj, rec) {
    const vals = rec.vals;
    switch (rec.kind) {
    case 1:
        obj.length = vals.length;
        for (let i = 0; i < vals.length; i++) {
            if (i in vals) obj[i] = vals[i];
            else delete obj[i];
        }
        return;
    case 2:
        obj.set(vals);
        return;
    case 3:
        obj.clear();
        for (let i = 0; i < vals.length; i += 2) obj.set(vals[i], vals[i + 1]);
        return;
    case 4:
        obj.clear();
        for (const v of vals) obj.add(v);
        return;
    default: {
        const rk = rec.keys;
        let i = 0;
        let same = true;
        for (const k in obj) {
            if (k !== rk[i++]) { same = false; break; }
        }
        if (!same || i !== rk.length) {
            // Key set or order differs: rebuild the enumerable keys in the
            // recorded order, host fields keeping their current values.
            // Integer-like keys sort first either way.
            const skip = hostKeys(obj);
            const host = new Map();
            for (const k of Object.keys(obj)) {
                if (skip && skip.has(k)) host.set(k, obj[k]);
                delete obj[k];
            }
            for (let j = 0; j < rk.length; j++) {
                if (vals[j] !== HOST) obj[rk[j]] = vals[j];
                else if (host.has(rk[j])) {
                    obj[rk[j]] = host.get(rk[j]);
                    host.delete(rk[j]);
                }
            }
            for (const [k, v] of host) obj[k] = v;
            return;
        }
        // Write only what differs: a read-only property that never changed
        // stays untouched.
        for (let j = 0; j < rk.length; j++)
            if (vals[j] !== HOST && differ(obj[rk[j]], vals[j])) obj[rk[j]] = vals[j];
    }
    }
}

// Call fn(child) for each object or function value a record holds.
function forEachChild(rec, fn) {
    const vals = rec.vals;
    if (rec.kind === 2) return;
    for (let i = 0; i < vals.length; i++) {
        const v = vals[i];
        if (v !== null && typeof v === 'object') fn(v);
    }
}

// The children of a frozen object, which has no record.
function forEachLiveChild(obj, kind, fn) {
    if (kind === 2) return;
    if (kind === 3) { for (const [k, v] of obj) { fn(k); fn(v); } return; }
    if (kind === 4) { for (const v of obj) fn(v); return; }
    if (kind === 1) { for (let i = 0; i < obj.length; i++) fn(obj[i]); return; }
    const skip = hostKeys(obj);
    for (const k of Object.keys(obj)) if (!(skip && skip.has(k))) fn(obj[k]);
}

// ── Design "full" ────────────────────────────────────────────────────────

export class FullHistory {
    constructor() { this.snaps = []; }

    capture() {
        bindHosts();
        const records = new Map();
        const frozen = new Set();
        const stack = snapshotRoots();
        const push = (v) => {
            if (v !== null && typeof v === 'object' && !records.has(v) && !frozen.has(v))
                stack.push(v);
        };
        while (stack.length) {
            const obj = stack.pop();
            if (records.has(obj) || frozen.has(obj)) continue;
            const kind = kindOf(obj);
            if (immutable(obj, kind)) {
                frozen.add(obj);
                forEachLiveChild(obj, kind, push);
                continue;
            }
            const rec = makeRecord(obj, kind);
            records.set(obj, rec);
            forEachChild(rec, push);
        }
        this.snaps.push(records);
        this.lastWalked = records.size + frozen.size;
        return this.snaps.length - 1;
    }

    restore(index) {
        bindHosts();
        for (const [obj, rec] of this.snaps[index]) writeRecord(obj, rec);
    }

    // Forget captures after `index` (a new move after an undo).
    truncate(index) { this.snaps.length = index + 1; }

    dropOldest() { this.snaps.shift(); }
}

// ── Design "versioned" ───────────────────────────────────────────────────

const NO_KIDS = Object.freeze([]);

// Per object: { obj, seen, mark, ids: [capture id...], recs: [record...] },
// in increasing id; the last record is the object's current one.
function recordAt(holder, id) {
    const ids = holder.ids;
    let lo = 0;
    let hi = ids.length - 1;
    if (hi < 0 || ids[0] > id) return null;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ids[mid] <= id) lo = mid;
        else hi = mid - 1;
    }
    return holder.recs[lo];
}

export class VersionedHistory {
    constructor({ skipParkedLevels = true } = {}) {
        // Weak, so an object the game has dropped is collected once no kept
        // capture lists it.
        this.holders = new WeakMap();
        // Per kept capture (index id - firstId):
        //   changed: holders whose record changed at it, or that it no
        //            longer reached (see "dropped" below);
        //   live:    holders it reached outside parked levels;
        //   entries: the parked-level entries present at it.
        this.changed = [];
        this.live = [];
        this.entries = [];
        this.firstId = 0;
        this.current = -1; // id of the capture the game now matches
        this.skipParkedLevels = skipParkedLevels;
        // Parked-level entries walked at an earlier capture, and per entry
        // the holders that walk reached.
        this.parkedSeen = new WeakSet();
        this.entryHolders = new WeakMap();
        this.epoch = 0;
        this.recordCount = 0;
        this.lastWalked = 0;
    }

    get lastId() { return this.firstId + this.changed.length - 1; }

    // The holder for `obj`, made on first sight. Holders are never deleted
    // while the history lives: a kept record's `kids` may point at one.
    holderOf(obj) {
        let h = this.holders.get(obj);
        if (!h) {
            h = {
                obj, seen: 0, mark: 0, ids: [], recs: [],
                // A frozen object never changes: one record, kept for its
                // children only and never listed as a version.
                frozen: immutable(obj, kindOf(obj)) ? makeRecord(obj, kindOf(obj)) : null,
            };
            if (h.frozen) h.frozen.kids = this.kidsOf(h.frozen);
            this.holders.set(obj, h);
        }
        return h;
    }

    // The holders of the objects a record refers to, resolved once per
    // record: while an object matches its record, its children are the
    // record's, so the walk follows these without looking anything up.
    kidsOf(rec) {
        if (rec.kind === 2) return NO_KIDS;
        let kids = NO_KIDS;
        for (const v of rec.vals) {
            if (v !== null && typeof v === 'object') {
                if (kids === NO_KIDS) kids = [];
                kids.push(this.holderOf(v));
            }
        }
        return kids;
    }

    capture() {
        if (this.current !== this.lastId)
            throw new Error('capture() after an undo must follow truncate()');
        bindHosts();
        const id = this.lastId + 1;
        const epoch = ++this.epoch;
        const changed = [];
        const live = [];
        let reached = live;
        const stack = [];
        const parked = [];
        let walked = 0;
        const savedLevels = game._savedLevels;
        const skipParked = this.skipParkedLevels;
        const visit = (h) => {
            if (h.seen === epoch) return;
            h.seen = epoch;
            stack.push(h);
        };
        const drain = () => {
            while (stack.length) {
                const h = stack.pop();
                const obj = h.obj;
                walked++;
                let rec = h.frozen;
                if (!rec) {
                    const n = h.recs.length;
                    rec = n ? h.recs[n - 1] : null;
                    if (!rec || rec.kind !== kindOf(obj) || !matches(obj, rec)) {
                        rec = makeRecord(obj, kindOf(obj));
                        rec.kids = this.kidsOf(rec);
                        h.ids.push(id);
                        h.recs.push(rec);
                        this.recordCount++;
                        changed.push(h);
                    }
                    reached.push(h);
                }
                const kids = rec.kids;
                if (obj === savedLevels && skipParked) {
                    // Parked levels go last, so that an object one shares
                    // with the live game is reached through the live game.
                    for (const k of kids) parked.push(k);
                    continue;
                }
                for (let i = 0; i < kids.length; i++) {
                    const k = kids[i];
                    if (k.seen !== epoch) { k.seen = epoch; stack.push(k); }
                }
            }
        };
        for (const r of snapshotRoots()) visit(this.holderOf(r));
        drain();
        const present = new Set();
        for (const k of parked) {
            const entry = k.obj;
            present.add(entry);
            if (this.parkedSeen.has(entry)) continue;
            reached = [];
            visit(k);
            drain();
            this.parkedSeen.add(entry);
            this.entryHolders.set(entry, reached);
        }
        // Dropped: an object the previous capture reached and this one did
        // not. A move can change an object and then let go of it; no walk
        // compares it again, but an undo that reattaches it must still write
        // it, so it joins this capture's changed list.
        if (this.current >= this.firstId) {
            const p = this.current - this.firstId;
            const drop = (h) => {
                if (h.seen !== epoch && h.mark !== -epoch) {
                    h.mark = -epoch;
                    changed.push(h);
                }
            };
            for (const h of this.live[p]) drop(h);
            for (const entry of this.entries[p]) {
                if (present.has(entry)) continue;
                for (const h of this.entryHolders.get(entry) ?? []) drop(h);
            }
        }
        this.changed.push(changed);
        this.live.push(live);
        this.entries.push([...present]);
        this.current = id;
        this.lastWalked = walked;
        return id;
    }

    restore(target) {
        if (target < this.firstId || target > this.lastId)
            throw new RangeError(`no capture ${target}`);
        bindHosts();
        const from = this.current;
        const lo = Math.min(from, target);
        const hi = Math.max(from, target);
        const mark = ++this.epoch;
        let written = 0;
        for (let id = lo + 1; id <= hi; id++) {
            for (const h of this.changed[id - this.firstId]) {
                if (h.mark === mark) continue;
                h.mark = mark;
                const rec = recordAt(h, target);
                // Not reachable at `target`: made later. Restoring every
                // reachable object makes it unreachable again, so leave it.
                if (rec) { writeRecord(h.obj, rec); written++; }
            }
        }
        this.current = target;
        return written;
    }

    // Drop the captures after the current one: a new move after an undo
    // discards the redo tail.
    truncate() {
        const keep = this.current;
        // A parked level first walked at a dropped capture lost the records
        // that walk made; walk every parked level again next time.
        if (this.lastId > keep) this.parkedSeen = new WeakSet();
        while (this.lastId > keep) {
            const id = this.lastId;
            this.live.pop();
            this.entries.pop();
            for (const h of this.changed.pop()) {
                while (h.ids.length && h.ids[h.ids.length - 1] === id) {
                    h.ids.pop();
                    h.recs.pop();
                    this.recordCount--;
                }
            }
        }
    }

    // Drop the oldest captures until at most `limit` are kept. Once the
    // first kept capture is f, an object needs only its versions from the
    // one current at f onwards. The objects whose older versions that makes
    // unneeded are those listed at f: an object that changed at f, or was
    // dropped at f (whose version at f is older and must stay).
    prune(limit) {
        while (this.changed.length > limit) {
            this.changed.shift();
            this.live.shift();
            this.entries.shift();
            this.firstId++;
            for (const h of this.changed[0]) {
                let i = 0;
                while (i + 1 < h.ids.length && h.ids[i + 1] <= this.firstId) i++;
                if (i) {
                    h.ids.splice(0, i);
                    h.recs.splice(0, i);
                    this.recordCount -= i;
                }
            }
        }
    }

    // The records held, for the memory report. A record whose object the
    // game dropped stays counted until its capture is pruned.
    stats() {
        return { records: this.recordCount, captures: this.changed.length };
    }
}

// The parked-level invariant the versioned design relies on: walk the whole
// graph, parked levels included, and report each object whose slots differ
// from its latest version or that has none. scripts/undo-exactness.mjs calls
// this right after each capture.
export function parkedLevelDrift(history) {
    bindHosts();
    const drift = [];
    const seen = new Set();
    const stack = snapshotRoots();
    while (stack.length) {
        const obj = stack.pop();
        if (obj === null || typeof obj !== 'object' || seen.has(obj)) continue;
        seen.add(obj);
        const kind = kindOf(obj);
        const frozen = immutable(obj, kind);
        const h = history.holders.get(obj);
        if (!frozen) {
            if (h && !h.recs.length) { drift.push({ obj, why: 'never captured' }); forEachLiveChild(obj, kind, (v) => stack.push(v)); continue; }
            if (!h) drift.push({ obj, why: 'never captured' });
            else if (!matches(obj, h.recs[h.recs.length - 1])) drift.push({ obj, why: 'changed' });
        }
        forEachLiveChild(obj, kind, (v) => stack.push(v));
    }
    return drift;
}
