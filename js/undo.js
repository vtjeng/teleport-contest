// undo.js — undo and redo of whole moves, as phase2/UNDO.md specifies.
//
// A history point is the game parked at a top-level command boundary: rhack(0)'s
// parse() waiting for the first key of a command (an observation with phase
// 'command'). A move is everything typed from one point to the next. The host
// (phase2-adapter.mjs) tells UndoHistory each time play reaches a point, passes
// it every key before the game sees it, and asks it to travel when the player
// undoes or redoes. This module holds three parts:
//
// 1. Snapshots: the state at every kept point, and putting it back in place.
// 2. UndoHistory: the rules of UNDO.md, on top of Snapshots: which keys and
//    lines ask for undo or redo, which moves are kept, the redo tail, the
//    undo conduct and the cancelled extended-command prompt.
// 3. requestHistory() and historyCommand(): the engine's side, called by the
//    '#' prompt (js/getline.js tty_get_ext_cmd()) and the #undo and #redo rows
//    (js/cmd.js).
//
// In short: at each boundary (UndoHistory.reached()) a capture records every
// object reachable from snapshotRoots() (the game and the vision.c buffers)
// that changed since the last point; it leaves out the host plumbing in
// HOST_FIELDS and every non-enumerable property (game.extensionRuntime among
// them), and the host's storage writes are journalled beside it
// (UndoHistory.journal()). A travel writes the recorded slots back into the
// same objects, puts storage back and rebuilds the extension reflection
// overlays; the adapter then restarts the command chain.
//
// Undo facts at a glance (each line stands alone):
// - A history point is stored as change records: only the objects that
//   changed since the previous point (Snapshots.capture()), not a full copy,
//   a JSON or Livesnap export, or a key replay.
// - Moves kept: config.historyLimit, 100 when the launch config gives none
//   (phase2-adapter.mjs); older points are pruned.
// - The undo key is ^Z (0x1a), or ^Y (0x19) when number_pad is off and the
//   y/z swap (num_pad_mode & 1, i.e. number_pad:-1) is on (undoKey()).
// - A count before the key (87^Z) undoes that many moves; an all-zero count
//   (0^Z) is not an undo, so the game itself receives the ^Z (undoRequest()).
// - The undo conduct is u.uconduct.reserved1: the first key of a new move
//   typed while undone moves wait to be redone raises it by one, before the
//   game reads the key (UndoHistory.beforeKey()).
// - With the undo option off, bare #undo and #redo do nothing but restore
//   the screen from before '#'; ^Z goes to the game.
// - A counted ^Z's digits reach the game, which echoes them ("Count: 87").
//   What they changed is found while the game waits for the next key
//   (UndoHistory.waiting()), so the ^Z itself writes back just that.
// - Storage writes (save files in context.storage) are journalled and
//   reversed by a travel; game.extensions (module state) is restored with
//   the game; game.extensionRuntime is left out, and the reflection
//   overlays are rebuilt after each travel.
//
// Why a restore restarts the command chain. When the player undoes, the game is
// parked in an await deep in the engine (moveloop_core -> rhack -> parse ->
// readchar -> nhgetch -> readKey), and that call stack's locals are not game
// state: get_count() holds the count typed so far, parse() has already chosen
// its number_pad branch, the '#' prompt is half-way through a line. So travel
// never resumes that stack. It puts every object back as it was at the target
// point, abandons the stack, and starts a new one at rhack(0)
// (js/allmain.js moveloop_resume_command()), which reads the next key afresh.
// Re-entering parse() on the restored state changes nothing: everything it does
// before it waits (in_parse, the flush, the message window's WIN_STOP) was
// already done when the point was captured.

import { restore_extension_reflections } from './extensions.js';
import { GameDisplay } from './game_display.js';
import { game } from './gstate.js';
import { lcase } from './hacklib.js';
import { neverSettles } from './rng.js';
import { Terminal } from './terminal.js';
import { liveVisionBufferViews, transparencyIndexViews } from './vision.js';

// ── 1. Snapshots ──────────────────────────────────────────────────────────
//
// A snapshot covers every object reachable from snapshotRoots(), except the
// host plumbing in HOST_FIELDS. Restoring writes each object's recorded slots
// back into the same object, so every reference into the graph stays valid:
// the module bindings of js/vision.js, identity-keyed tables such as
// js/hack.js spoteffectsStatics, and the engine code itself. A function is kept
// by reference; a Promise, generator or weak collection in the graph cannot be
// read, so capturing one throws.
//
// What a record holds per object: a plain object's or class instance's
// enumerable own string keys, in order, and their values; an array's elements
// (holes kept); a typed array's contents; a Map's entries; a Set's values.
// Non-enumerable properties are not recorded: the js/mkobj.js union aliases are
// accessors over enumerable fields, the js/display.js glyph sidecars are
// written once when their object is made, and game.extensionRuntime (the
// installed modules' listeners and `api` objects, js/extensions.js) belongs to
// the installation, not to a move. Extension modules' own state is in the
// enumerable game.extensions.moduleState and each level's mapDescriptions, so
// it is restored with the rest; the one runtime part a move changes, the
// current level's reflection overlays, is rebuilt from that state after each
// travel (UndoHistory.travel()). Frozen objects other than Maps and Sets cannot
// change, so they get no record, though their children are walked;
// js/display.js shares frozen presentations, remembered glyphs and status
// cells so that redrawing an unchanged screen makes nothing new to record.
//
// Versions. Each object keeps the list of records it had at the points where it
// changed, and each point keeps the list of objects that changed at it. Going
// from point P to point T writes, into each object that changed between them,
// its record at T, so the cost of a restore follows how much changed in between,
// not the size of the game. A capture still compares every reachable object
// with its latest record, directly or through a copy (below), except the
// levels parked in game._savedLevels: an entry is walked when it first
// appears and then skipped while the same entry object stays parked, since
// nothing writes a parked level until getlev() takes it back.
// scripts/undo-exactness.mjs checks both by comparing every reachable object
// with its latest record at every capture.
//
// Copies. Most reachable objects sit in small trees of plain objects and
// arrays whose slots hold nothing else a walk follows: a map location, a row
// of display cells, a catalogue entry and its attacks. Visiting each object
// through its holder costs several times more than comparing its slots, so
// the holder at the root of such a tree (up to COPY_LIMIT slots) keeps an
// unversioned copy of the tree's slots, taken when a capture last checked
// them. A walk that reaches a root whose copy still matches passes over the
// whole tree. Each object keeps its own holder and versions, so restore(),
// truncate() and prune() work as before. A copy is trusted only when it was
// taken or confirmed at the last capture, and when nothing has since changed
// an object behind the walk's back: a write by revert() or restore(), or
// truncate() popping a record, drops the copy that holds the object (its
// holder's `owner`) and the object's own (invalidate()). An object is in at
// most one trusted copy: a copy takes an object from another only when the
// other is not yet confirmed at this capture, and drops the other. Then each
// object a walk passes over still equals both the copy and its own latest
// record, and at a travel the record at the current point. A copy is taken
// once its root has stayed unchanged for a capture, so that an object that
// changes at every move makes none, and none is kept under a parked level.
//
// A copy that no longer matches is not dropped whole (scanCopy()): a move
// changes a few cells of a display row, or u.ux and u.uy but not u.uprops.
// The walk passes over the members that match and visits only those that
// changed. At the end of a capture each changed member's new record is
// written into the copy in place (patchCopies()) when it keeps the member's
// keys and the objects it holds; otherwise the copy is dropped and taken
// again at the next capture. A revert writes the changed members back, which
// drops the copy as any write does.

// Module state that undo must restore beyond `game`: the vision.c file buffers.
// Every other module-level binding in js/ is registered as a session value or a
// constant in scripts/game-state-inventory.mjs, which fails on a new one.
function snapshotRoots() {
    return [game, ...liveVisionBufferViews(), ...transparencyIndexViews()];
}

// Host plumbing that no snapshot records or restores, per owner. A restore
// keeps the host's hooks and storage handle, and the Terminal's pending key
// read must stay with the new call stack, not the abandoned one.
// scripts/game-state-inventory.mjs INSTANCE_REGISTRY gives each its reason and
// checks this list against its own.
export const HOST_FIELDS = Object.freeze({
    game: ['_preNhgetchHook', '_animationFrameHook', '_undoHook', 'mockStorage'],
    Terminal: ['_inputResolver', '_inputQueue', '_activeOptions', '_waitEpoch',
        '_keyHandler', '_keyTarget', '_keyboardInstalled', 'spans', '_pre',
        '_canvas', '_cursorSpan', 'container'],
    GameDisplay: ['keyMapper', 'onInterrupt', 'onEmptyQueue'],
});
const HOST_KEYS = Object.fromEntries(Object.entries(HOST_FIELDS)
    .map(([owner, fields]) => [owner, new Set(fields)]));

// Which host fields `obj` carries: `game` itself, the GameDisplay and its
// Terminal (one of each per game).
function hostKeys(obj) {
    if (obj === game) return HOST_KEYS.game;
    if (obj instanceof GameDisplay) return HOST_KEYS.GameDisplay;
    if (obj instanceof Terminal) return HOST_KEYS.Terminal;
    return null;
}

const TYPED_ARRAY = Object.getPrototypeOf(Int8Array);
const OBJECT = 0;
const ARRAY = 1;
const TYPED = 2;
const MAP = 3;
const SET = 4;

// An object's kind, cached per prototype.
const KIND = new Map([
    [Object.prototype, OBJECT], [null, OBJECT], [Array.prototype, ARRAY],
    [Map.prototype, MAP], [Set.prototype, SET],
]);
function kindOf(obj) {
    const proto = Object.getPrototypeOf(obj);
    let kind = KIND.get(proto);
    if (kind === undefined) {
        if (Array.isArray(obj)) kind = ARRAY;
        else if (obj instanceof TYPED_ARRAY) kind = TYPED;
        else if (obj instanceof Map) kind = MAP;
        else if (obj instanceof Set) kind = SET;
        else if (obj instanceof Promise || obj instanceof WeakMap
            || obj instanceof WeakSet || obj instanceof WeakRef
            || Object.prototype.toString.call(obj).includes('Generator'))
            throw new TypeError(`undo cannot capture a ${obj.constructor?.name}`);
        else kind = OBJECT;
        KIND.set(proto, kind);
    }
    return kind;
}

// A record: { kind, keys, vals, kids }. keys is for kind OBJECT only, shared by
// records with the same key list; a Map's vals alternate key and value. A host
// field keeps its place in keys with the value HOST, so that a restore keeps
// the key order without touching the field. kids lists the holders of the
// objects the record refers to.
const HOST = Symbol('host field');
const KEY_LISTS = new Map();
// `prev`, the object's previous record when it has one, lends its key list
// when the keys are the same, which spares building and joining them.
function makeRecord(obj, kind, prev = null) {
    switch (kind) {
    case ARRAY:
    case TYPED: return { kind, keys: null, vals: obj.slice(), kids: null };
    case MAP: {
        const vals = [];
        for (const [k, v] of obj) vals.push(k, v);
        return { kind, keys: null, vals, kids: null };
    }
    case SET: return { kind, keys: null, vals: [...obj], kids: null };
    default: {
        const skip = hostKeys(obj);
        // With the same keys as `prev`, in order, the values go into an
        // array of exactly that length and the record shares prev's key
        // list.
        const old = prev?.keys;
        if (old) {
            const n = old.length;
            const vals = new Array(n);
            let i = 0;
            for (const k in obj) {
                if (!Object.hasOwn(obj, k)) continue;
                if (i >= n || old[i] !== k) { i = -1; break; }
                vals[i++] = skip?.has(k) ? HOST : obj[k];
            }
            if (i === n) return { kind, keys: old, vals, kids: null };
        }
        const keys = [];
        const vals = [];
        for (const k in obj) {
            if (!Object.hasOwn(obj, k)) continue;
            keys.push(k);
            vals.push(skip?.has(k) ? HOST : obj[k]);
        }
        const id = keys.join('\0');
        let shared = KEY_LISTS.get(id);
        if (!shared) KEY_LISTS.set(id, shared = keys);
        // push() leaves room for 16 more; a kept record holds just its own.
        return { kind, keys: shared, vals: vals.slice(), kids: null };
    }
    }
}

// Different values by SameValue: NaN equals itself, and -0 differs from 0.
// The port's integer arithmetic yields -0 where C has 0 (-0 * n, a sign
// taken of 0), and a restore must put back the zero the point held, since
// 1 / x and Object.is tell them apart (phase2/README.md, "Undo rolls the
// whole game back": the same screens, PRNG calls and state).
function differ(a, b) {
    return !Object.is(a, b);
}

// True when `obj` still holds what `rec` recorded.
function matches(obj, rec) {
    const vals = rec.vals;
    const n = vals.length;
    switch (rec.kind) {
    case ARRAY:
        if (obj.length !== n) return false;
        for (let i = 0; i < n; i++) if (differ(obj[i], vals[i])) return false;
        return true;
    // The same loop as for an array, kept apart for speed: one loop that
    // reads both arrays and typed arrays (the vision.c buffers among them)
    // reads each element more slowly, as with elementMatches() for objects.
    case TYPED:
        if (obj.length !== n) return false;
        for (let i = 0; i < n; i++) if (differ(obj[i], vals[i])) return false;
        return true;
    case MAP: {
        if (obj.size * 2 !== n) return false;
        let i = 0;
        for (const [k, v] of obj) {
            if (differ(vals[i], k) || differ(vals[i + 1], v)) return false;
            i += 2;
        }
        return true;
    }
    case SET: {
        if (obj.size !== n) return false;
        let i = 0;
        for (const v of obj) if (differ(vals[i++], v)) return false;
        return true;
    }
    default: {
        const keys = rec.keys;
        let i = 0;
        for (const k in obj) {
            if (i >= n || k !== keys[i]) return false;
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
    case ARRAY:
        obj.length = vals.length;
        for (let i = 0; i < vals.length; i++) {
            if (i in vals) obj[i] = vals[i];
            else delete obj[i];
        }
        return;
    case TYPED:
        obj.set(vals);
        return;
    case MAP:
        obj.clear();
        for (let i = 0; i < vals.length; i += 2) obj.set(vals[i], vals[i + 1]);
        return;
    case SET:
        obj.clear();
        for (const v of vals) obj.add(v);
        return;
    default: {
        const keys = rec.keys;
        let i = 0;
        let sameKeys = true;
        for (const k in obj) {
            if (k !== keys[i++]) { sameKeys = false; break; }
        }
        if (sameKeys && i === keys.length) {
            // Write only what differs, so that a read-only property that
            // never changed is left alone.
            for (let j = 0; j < keys.length; j++)
                if (vals[j] !== HOST && differ(obj[keys[j]], vals[j])) obj[keys[j]] = vals[j];
            return;
        }
        // The key set differs. Usually a key was added since the point:
        // deleting the keys the record lacks and writing the rest restores
        // the recorded order without touching the others, so the object
        // keeps its shape and its non-enumerable properties keep their place.
        const skip = hostKeys(obj);
        const recorded = new Set(keys);
        for (const k of Object.keys(obj)) if (!recorded.has(k) && !skip?.has(k)) delete obj[k];
        for (let j = 0; j < keys.length; j++)
            if (vals[j] !== HOST && differ(obj[keys[j]], vals[j])) obj[keys[j]] = vals[j];
        if (matches(obj, rec)) return;
        // Otherwise the order differs too: rebuild the keys in the recorded
        // order, host fields keeping their current values.
        const host = new Map();
        for (const k of Object.keys(obj)) {
            if (skip?.has(k)) host.set(k, obj[k]);
            delete obj[k];
        }
        for (let j = 0; j < keys.length; j++) {
            if (vals[j] !== HOST) obj[keys[j]] = vals[j];
            else if (host.has(keys[j])) {
                obj[keys[j]] = host.get(keys[j]);
                host.delete(keys[j]);
            }
        }
        for (const [k, v] of host) obj[k] = v;
    }
    }
}

// The kept versions of one object: ids[i] is the point at which it came to
// hold recs[i], in increasing order. `seen` and `mark` are walk epochs. A
// frozen object has `frozen`, its one record, kept for its children only.
class Holder {
    constructor(obj, frozen) {
        this.obj = obj;
        this.seen = 0;
        this.mark = 0;
        this.ids = [];
        this.recs = [];
        this.frozen = frozen;
        // The copy of the tree at this object (copyChanges()) and the
        // capture serial it is good for, 0 when it is not; the record at
        // which no copy could be taken, and whether one never can be because
        // the tree outgrew COPY_LIMIT; the holder whose copy holds this
        // object; and whether an array holds it.
        this.copy = null;
        this.copyAt = 0;
        this.noCopy = null;
        this.tooBig = false;
        this.owner = null;
        this.inArray = false;
    }

    // The record current at point `id`, or null when the object was made
    // after it.
    at(id) {
        const ids = this.ids;
        let hi = ids.length - 1;
        if (hi < 0 || ids[0] > id) return null;
        if (ids[hi] <= id) return this.recs[hi];
        let lo = 0;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (ids[mid] <= id) lo = mid;
            else hi = mid - 1;
        }
        return this.recs[lo];
    }
}

const NO_KIDS = Object.freeze([]);

// The size of a copy, past which no more objects join it, so that a change
// re-walks a bounded tree and a failed copy costs little.
const COPY_LIMIT = 2048;

// The slots one capture may spend taking copies. A level change makes
// thousands of objects that stay unchanged one capture later, and copying
// them all at once would double that capture's cost; past this budget the
// rest wait for the next capture. A copy only saves time, so taking it
// later changes nothing else.
const COPY_BUDGET = 16384;

// A copy lists, per object of its tree, depth first, a tag, the object's
// holder, and its slots: an object's key count and then each key and value, or an
// array's length and then its elements. The tag names the function that
// compares it: 0 for an object an array holds (a map location, a display
// cell, a catalogue entry), 1 for any other object, 2 for an array. Separate
// functions keep the comparison of the many alike objects fast, whatever
// one-of-a-kind objects (option sets, some slow to enumerate) the others
// meet. Each returns the position after the object's slots, or -1 when the
// object no longer holds them by the rules of matches().
function elementMatches(o, c, p) {
    const n = c[p++];
    let j = 0;
    for (const k in o) {
        if (j++ >= n || k !== c[p] || differ(o[k], c[p + 1])) return -1;
        p += 2;
    }
    return j === n ? p : -1;
}
// The same as elementMatches(), for the other objects.
function objectMatches(o, c, p) {
    const n = c[p++];
    let j = 0;
    for (const k in o) {
        if (j++ >= n || k !== c[p] || differ(o[k], c[p + 1])) return -1;
        p += 2;
    }
    return j === n ? p : -1;
}
function arrayMatches(o, c, p) {
    const n = c[p++];
    if (o.length !== n) return -1;
    for (let j = 0; j < n; j++) if (differ(o[j], c[p++])) return -1;
    return p;
}
// Compare each member of copy `c` with its slots. Returns null when all
// match, else the positions of the members that differ.
function copyChanges(c) {
    let changed = null;
    for (let p = 0; p < c.length;) {
        const tag = c[p];
        const o = c[p + 1].obj;
        const q = tag === 0 ? elementMatches(o, c, p + 2)
            : tag === 1 ? objectMatches(o, c, p + 2) : arrayMatches(o, c, p + 2);
        if (q >= 0) p = q;
        else {
            (changed ??= []).push(p);
            p += 3 + (tag === 2 ? c[p + 2] : 2 * c[p + 2]);
        }
    }
    return changed;
}

// The object no longer matches the copies that hold it.
function invalidate(h) {
    h.copyAt = 0;
    if (h.owner) h.owner.copyAt = 0;
}

export class Snapshots {
    constructor() {
        // Weak, so that an object the game has dropped is collected once no
        // kept point lists it.
        this.holders = new WeakMap();
        // Per kept point, oldest first (index id - firstId), the holders
        // whose record changed at it or that it no longer reached (see
        // "dropped" in capture()).
        this.changed = [];
        // Per kept point, beside each holder in `changed`, the point of its
        // first record, so that an undo passes over the objects made after
        // its target without reading their holders.
        this.births = [];
        this.firstId = 0;
        // The point the game now matches, or firstId - 1 before the first.
        this.current = -1;
        // Parked-level entries walked at an earlier capture, and per kept
        // point the entries first walked there.
        this.parkedSeen = new WeakSet();
        this.parkedAt = [];
        this.epoch = 0;
        // Counts captures, for the copies; 1 before the first, so that no
        // copy is good for the capture before it.
        this.serial = 1;
        // The slots this capture may still spend on copies (COPY_BUDGET), and
        // whether the last pushTree() stopped at COPY_LIMIT.
        this.copyBudget = 0;
        this.overLimit = false;
    }

    get lastId() { return this.firstId + this.changed.length - 1; }

    holderOf(obj) {
        let h = this.holders.get(obj);
        if (!h) {
            const kind = kindOf(obj);
            let frozen = null;
            if (kind < MAP && Object.isFrozen(obj)) {
                frozen = makeRecord(obj, kind);
                frozen.kids = this.kidsOf(frozen);
            }
            h = new Holder(obj, frozen);
            this.holders.set(obj, h);
        }
        return h;
    }

    // The holders of the objects a record refers to, resolved once per
    // record: while an object matches its record, a walk follows these. A
    // frozen object with no object children can never change or lead to one
    // that can, so no walk needs to visit it (js/display.js shares many).
    // `prev`, the object's previous record, lends its list when every slot
    // that holds an object in either record holds the same one in both:
    // most changes are to numbers and strings.
    kidsOf(rec, prev = null) {
        if (rec.kind === TYPED) return NO_KIDS;
        if (prev && prev.vals.length === rec.vals.length) {
            const a = prev.vals;
            const b = rec.vals;
            let same = true;
            for (let i = 0; i < b.length; i++) {
                const v = b[i];
                if ((v !== null && typeof v === 'object') || (a[i] !== null && typeof a[i] === 'object')) {
                    if (v !== a[i]) { same = false; break; }
                }
            }
            if (same) return prev.kids;
        }
        let kids = NO_KIDS;
        for (const v of rec.vals) {
            if (v !== null && typeof v === 'object') {
                const k = this.holderOf(v);
                if (k.frozen?.kids === NO_KIDS) continue;
                if (rec.kind === ARRAY) k.inArray = true;
                if (kids === NO_KIDS) kids = [];
                kids.push(k);
            }
        }
        return kids;
    }

    // Append to copy `c` of the tree rooted at h the tree at `obj`, an
    // array element when `inArray`: obj's slots, then, depth first, those of
    // each object they hold. Every object in it is a plain object or array
    // with no host fields and only own keys that are not array indices, not
    // frozen, and in no other copy confirmed at capture `serial`; the frozen
    // objects its slots hold have no object children. `members` collects
    // the tree's holders. False when it is not such a tree.
    pushTree(h, obj, serial, members, c, inArray) {
        const kind = kindOf(obj);
        if (c.length >= COPY_LIMIT) {
            this.overLimit = true;
            return false;
        }
        if (kind > ARRAY || (kind === OBJECT && hostKeys(obj))) return false;
        const k = this.holderOf(obj);
        if (k.frozen || (k.owner && k.owner !== h && k.owner.copyAt === serial)) return false;
        members.push(k);
        c.push(kind === ARRAY ? 2 : inArray ? 0 : 1, k);
        const start = c.length;
        c.push(0);
        if (kind === ARRAY) {
            c[start] = obj.length;
            for (let i = 0; i < obj.length; i++) c.push(obj[i]);
        } else {
            for (const key in obj) {
                if (!Object.hasOwn(obj, key) || String(key >>> 0) === key) return false;
                c.push(key, obj[key]);
                c[start]++;
            }
        }
        // Fail before going deeper when a child cannot join.
        const end = c.length;
        for (let i = start + 1; i < end; i++) {
            const v = c[i];
            if (v === null || typeof v !== 'object') continue;
            const vh = this.holderOf(v);
            if (vh.frozen ? vh.frozen.kids !== NO_KIDS : vh.owner && vh.owner !== h && vh.owner.copyAt === serial)
                return false;
        }
        for (let i = start + 1; i < end; i++) {
            const v = c[i];
            if (v !== null && typeof v === 'object' && !this.holderOf(v).frozen
                && !this.pushTree(h, v, serial, members, c, kind === ARRAY)) return false;
        }
        return true;
    }

    // Copy the tree rooted at h, whose latest record is `rec`, good for
    // capture `serial`, taking its objects from the copies that held them.
    // A tree that outgrew COPY_LIMIT (a chain of objects through nobj, of
    // monsters through nmon) is not tried again; it would fail at the same
    // cost each time.
    copy(h, rec, serial) {
        if (this.copyBudget <= 0) return;
        const members = [];
        const c = [];
        this.overLimit = false;
        const ok = this.pushTree(h, h.obj, serial, members, c, h.inArray);
        this.copyBudget -= c.length;
        if (ok) {
            for (const m of members) {
                if (m.owner !== h) {
                    if (m.owner) m.owner.copyAt = 0;
                    m.owner = h;
                }
            }
            h.copy = c;
            h.copyAt = serial;
        } else {
            h.copy = null;
            h.copyAt = 0;
            h.noCopy = rec;
            h.tooBig = this.overLimit;
        }
    }

    // Walk the graph from the roots, calling visit(h, parking) once on each
    // holder and following the children it returns, but passing over a
    // child whose copy is good for capture `prev` and still matches, which
    // then is good for capture `now`, or, when some of its members changed,
    // over the members that did not (scanCopy(); `patches` as there).
    // Parked levels go last, so that an object a parked level shares with the live game is reached through the
    // live game. A parked entry is marked as reached but walked only when
    // `walkParked` (a list for the entries walked) is given and no earlier
    // capture walked it; `parking` is true while one is walked, which passes
    // over no copy.
    walk(visit, walkParked, prev, now, patches = null) {
        const epoch = ++this.epoch;
        const stack = [];
        const parked = [];
        const savedLevels = game._savedLevels;
        for (const r of snapshotRoots()) {
            const h = this.holderOf(r);
            if (h.seen !== epoch) { h.seen = epoch; stack.push(h); }
        }
        let parking = false;
        for (;;) {
            while (stack.length) {
                const h = stack.pop();
                const kids = visit(h, parking);
                if (h.obj === savedLevels) {
                    for (let i = 0; i < kids.length; i++) parked.push(kids[i]);
                    continue;
                }
                for (let i = 0; i < kids.length; i++) {
                    const k = kids[i];
                    if (k.seen !== epoch) {
                        k.seen = epoch;
                        if (!parking && k.copyAt === prev) this.scanCopy(k, epoch, now, stack, patches);
                        else stack.push(k);
                    }
                }
            }
            const entry = parked.pop();
            if (!entry) return;
            if (entry.seen === epoch) continue;
            entry.seen = epoch;
            if (walkParked && !this.parkedSeen.has(entry.obj)) {
                this.parkedSeen.add(entry.obj);
                walkParked.push(entry.obj);
                stack.push(entry);
                parking = true;
            }
        }
    }

    // Check the copy of k, good for capture `prev`, against the game. When
    // every member matches, the copy is good for capture `now`. Otherwise
    // the walk passes over the members that match, which equal their latest
    // records, and visits just those that differ (the root among them, when
    // it does), pushed on `stack`; a capture then patches the copy
    // (`patches` collects k and the positions, for patchCopies()), and a
    // revert, which writes the members back, drops it.
    scanCopy(k, epoch, now, stack, patches) {
        const c = k.copy;
        const changed = copyChanges(c);
        if (!changed) {
            k.copyAt = now;
            return;
        }
        for (let p = 0, next = 0; p < c.length; p += 3 + (c[p] === 2 ? c[p + 2] : 2 * c[p + 2])) {
            const m = c[p + 1];
            m.seen = epoch;
            if (p === changed[next]) {
                next++;
                stack.push(m);
            }
        }
        if (patches) {
            k.copyAt = now;
            patches.push(k, changed);
        } else k.copyAt = 0;
    }

    // After a capture's walk: write into each copy in which scanCopy() found
    // changed members (the root among them or not) their new records, or drop the
    // copy when a record no longer fits it: other keys, another length, or
    // another object in a slot, unless both are frozen objects with no
    // children (shared display presentations), which a copy holds as values.
    patchCopies(patches) {
        const leaf = (v) => v === null || typeof v !== 'object'
            || this.holderOf(v).frozen?.kids === NO_KIDS;
        for (let i = 0; i < patches.length; i += 2) {
            const k = patches[i];
            const c = k.copy;
            if (k.copyAt !== this.serial) continue;
            for (const p of patches[i + 1]) {
                const m = c[p + 1];
                const rec = m.recs[m.recs.length - 1];
                const n = c[p + 2];
                const array = c[p] === 2;
                if (rec.vals.length !== n) {
                    k.copyAt = 0;
                    break;
                }
                let fits = true;
                for (let j = 0; j < n && fits; j++) {
                    const at = array ? p + 3 + j : p + 4 + 2 * j;
                    const v = rec.vals[j];
                    if (!array && rec.keys[j] !== c[at - 1]) fits = false;
                    else if (v !== c[at] && !(leaf(v) && leaf(c[at]))) fits = false;
                    else c[at] = v;
                }
                if (!fits) {
                    k.copyAt = 0;
                    break;
                }
            }
        }
    }

    // Record the game as the point after the current one. Only the tip can
    // be extended: a move made after an undo calls truncate() first
    // (reached(), recapture()); scripts/undo.test.mjs checks it.
    capture() {
        const id = this.lastId + 1;
        const changed = [];
        const parked = [];
        const patches = [];
        const serial = ++this.serial;
        this.copyBudget = COPY_BUDGET;
        this.walk((h, parking) => {
            if (h.frozen) return h.frozen.kids;
            const recs = h.recs;
            let rec = recs[recs.length - 1];
            if (rec && matches(h.obj, rec)) {
                // Not passed over, so its copy is missing or differs.
                if (parking) {
                    h.copy = null;
                    h.copyAt = 0;
                } else if (h.noCopy !== rec && !h.tooBig) this.copy(h, rec, serial);
            } else {
                rec = makeRecord(h.obj, kindOf(h.obj), rec);
                rec.kids = this.kidsOf(rec, recs[recs.length - 1]);
                // Most objects keep one or two versions: push() would leave
                // room for 16 more in each list, so short lists are copied
                // to their exact length instead.
                if (recs.length >= 8) {
                    h.ids.push(id);
                    recs.push(rec);
                } else {
                    h.ids = h.ids.concat(id);
                    h.recs = recs.concat(rec);
                }
                changed.push(h);
            }
            return rec.kids;
        }, parked, serial - 1, serial, patches);
        this.patchCopies(patches);
        // Dropped: an object the current point reached and this capture did
        // not. A move can change an object and then let go of it, and an
        // undo that reattaches it must still write it back, so it joins this
        // point's changed list. Only a change can cut an object off, so the
        // dropped ones are found from the old records of the changed ones,
        // through the children each object had at the current point.
        const epoch = this.epoch;
        const stack = [];
        const drop = (k) => {
            if (k.seen !== epoch && k.mark !== -epoch) {
                k.mark = -epoch;
                // A frozen object cannot have changed; its children can.
                if (!k.frozen) changed.push(k);
                stack.push(k);
            }
        };
        for (let i = 0, n = changed.length; i < n; i++) {
            const old = changed[i].recs[changed[i].recs.length - 2];
            if (old) for (const k of old.kids) drop(k);
        }
        while (stack.length) {
            const h = stack.pop();
            const rec = h.frozen ?? h.recs[h.recs.length - 1];
            if (rec) for (const k of rec.kids) drop(k);
        }
        this.changed.push(changed);
        this.births.push(Int32Array.from(changed, (h) => h.ids[0]));
        this.parkedAt.push(parked);
        this.current = id;
    }

    // Put back the current point's state over whatever the game has done
    // since it was captured: the keys typed after the boundary (a count and
    // its "Count:" echo, a '#' prompt's line, the conduct mark). This walks
    // the graph as the point recorded it, following each record's children
    // rather than the live ones, so that an object a key let go of is put
    // back too. Parked levels are skipped: no key short of a whole move
    // changes them. `differing`, when given, is what differing() found with
    // the game as it still is: only those objects are written back.
    revert(differing = null) {
        const id = this.current;
        const put = (h, rec) => {
            writeRecord(h.obj, rec);
            invalidate(h);
        };
        if (differing) {
            for (const h of differing) put(h, h.at(id));
            return;
        }
        this.walk((h) => {
            if (h.frozen) return h.frozen.kids;
            const rec = h.at(id);
            if (!matches(h.obj, rec)) put(h, rec);
            return rec.kids;
        }, null, this.serial, this.serial);
    }

    // The holders that revert() would write, found by the same walk
    // without writing: the objects that no longer match the current point.
    differing() {
        const id = this.current;
        const found = [];
        this.walk((h) => {
            if (h.frozen) return h.frozen.kids;
            const rec = h.at(id);
            if (!matches(h.obj, rec)) found.push(h);
            return rec.kids;
        }, null, this.serial, this.serial);
        return found;
    }

    // Make the game match point `target`, from the current point: write
    // into each object that changed between the two its record at `target`.
    // `target` is a kept point: UndoHistory.target() clamps it to one.
    restore(target) {
        const lo = Math.min(this.current, target);
        const hi = Math.max(this.current, target);
        const mark = ++this.epoch;
        for (let id = lo + 1; id <= hi; id++) {
            const changed = this.changed[id - this.firstId];
            const births = this.births[id - this.firstId];
            for (let i = 0; i < changed.length; i++) {
                // An object made after `target` is unreachable once every
                // object reachable there is restored, so it is left alone.
                if (births[i] > target) continue;
                const h = changed[i];
                if (h.mark === mark) continue;
                h.mark = mark;
                const rec = h.at(target);
                if (rec) {
                    writeRecord(h.obj, rec);
                    invalidate(h);
                }
            }
        }
        this.current = target;
    }

    // Drop the points after the current one.
    truncate() {
        const keep = this.current;
        while (this.lastId > keep) {
            const id = this.lastId;
            // A parked level first walked at a dropped point loses the
            // records that walk made, so it is walked again when next seen.
            for (const entry of this.parkedAt.pop()) this.parkedSeen.delete(entry);
            this.births.pop();
            for (const h of this.changed.pop()) {
                while (h.ids.length && h.ids[h.ids.length - 1] === id) {
                    h.ids.pop();
                    h.recs.pop();
                    invalidate(h);
                }
            }
        }
    }

    // Record the game again as the current point, in place of what that
    // point held, which must be the last one.
    recapture() {
        this.current--;
        this.truncate();
        this.capture();
    }

    // Drop the oldest points until `first` is the oldest kept. An object
    // then needs only its versions from the one current at `first` onwards;
    // the objects that lose older versions are the ones listed at `first`
    // (one that changed there, or was dropped there and keeps its older
    // version as the one current at `first`).
    prune(first) {
        while (this.firstId < first) {
            this.changed.shift();
            this.births.shift();
            this.parkedAt.shift();
            this.firstId++;
            for (const h of this.changed[0]) {
                let i = 0;
                while (i + 1 < h.ids.length && h.ids[i + 1] <= this.firstId) i++;
                if (i) {
                    h.ids.splice(0, i);
                    h.recs.splice(0, i);
                }
            }
        }
    }
}

// ── 2. The rules of UNDO.md ───────────────────────────────────────────────

// The undo key: ^Z, or ^Y with number_pad:-1, which swaps y and z
// (num_pad off and num_pad_mode bit 1; js/command_bindings.js).
export function undoKey(iflags) {
    return !iflags.num_pad && (iflags.num_pad_mode & 1) ? 0x19 : 0x1a;
}

// The raw keys typed since a command boundary, while they can still be the
// count of an undo: decimal digits, after a literal 'n' with number_pad on.
// Returns the longer prefix, or null once `code` cannot extend it. Raw keys
// only: a Backspace ends the count, so 5<BS>^Z reaches the game as ^Z.
function extendCount(prefix, code, numPad) {
    if (prefix === null) return null;
    const ch = String.fromCharCode(code);
    if (numPad && prefix === '') return ch === 'n' ? 'n' : null;
    return ch >= '0' && ch <= '9' ? prefix + ch : null;
}

// What an undo key typed after `prefix` asks for: { kind: 'undo', count },
// or null when the key belongs to the game. No digits (a bare ^Z, or n^Z)
// mean 1; an all-zero count (0^Z, n0^Z) is not an undo.
function undoRequest(prefix) {
    if (prefix === null) return null;
    const digits = prefix.replace(/^n/, '');
    if (/^0+$/.test(digits)) return null;
    return { kind: 'undo', count: digits ? Number(digits) : 1 };
}

export class UndoHistory {
    #snapshots = new Snapshots();
    #limit;
    // The next boundary is the point a travel restored, not a new move.
    #traveling = false;
    // The next boundary replaces the current point: the extended-command
    // prompt was cancelled with nothing to redo, so its keys join the
    // previous move.
    #amend = false;
    // The raw keys typed since the last command boundary, while they can
    // still be an undo count (extendCount()); '' at the boundary itself.
    #prefix = null;
    // The error that stopped history, if a capture failed. Play goes on
    // without undo: the undo key and #undo then reach the game.
    error = null;
    // Storage writes. UNDO.md: undo rolls back all gameplay, so "A B C D,
    // undo 3, B C" plays as "A B C"; a move that consumes a bones file
    // (js/bones.js getbones() deletes it) must find it again when it is
    // replayed. Storage is the host's, outside the snapshot, so journal()
    // logs each write as { key, before, after }: per point in #writes, the
    // writes of the move that reached it, and in #pending those made since
    // the current point. travel() writes them back or forward.
    #storage = null;
    #writes = new Map();
    #pending = [];
    // What the next travel's revert() must write: the objects that differ
    // from the current point, as Snapshots.differing() found them once the
    // game had read the last key that reached it, or null when not known.
    // A counted undo's digits are keys the game reads and echoes ("Count:
    // 87"); finding what they changed while the game waits for the next
    // key leaves the ^Z itself only those objects to write back, rather
    // than a walk of the whole game. Any key that reaches the game, a
    // capture and a travel make it stale.
    #differing = null;

    // `limit` is config.historyLimit, the moves kept behind the current
    // point (phase2/README.md: 1 to 250, default 100, which the adapter
    // supplies).
    constructor(limit) {
        this.#limit = limit;
    }

    get #canRedo() {
        return this.#snapshots.current < this.#snapshots.lastId;
    }

    // Play reached a command boundary; the game is parked there. A move
    // ended here, unless a travel brought the game here, or a cancelled
    // prompt makes its keys part of the previous move. UNDO.md, "Moves"
    // (the point), "Redo and branching" (truncate() drops the redo tail)
    // and "Retention" (prune() keeps config.historyLimit moves).
    reached() {
        this.#prefix = '';
        this.#differing = null;
        if (this.#traveling) {
            this.#traveling = false;
            return;
        }
        if (this.error) return;
        const s = this.#snapshots;
        try {
            let writes = this.#pending;
            this.#pending = [];
            if (this.#amend) {
                s.recapture();
                // The amended point keeps its earlier writes ahead of these.
                writes = [...this.#writes.get(s.current) ?? [], ...writes];
            } else {
                // A new move discards every move waiting to be redone.
                for (const id of this.#writes.keys()) if (id > s.current) this.#writes.delete(id);
                s.truncate();
                s.capture();
            }
            if (writes.length) this.#writes.set(s.current, writes);
            s.prune(s.current - this.#limit);
            for (const id of this.#writes.keys()) if (id <= s.firstId) this.#writes.delete(id);
        } catch (error) {
            this.error = error;
        }
        this.#amend = false;
    }

    // The game's view of the host's `storage`, which logs each write for
    // travel() (see #writes).
    journal(storage) {
        this.#storage = storage;
        const log = (key, after) => this.#pending.push({ key: String(key), before: storage.getItem(key), after });
        return Object.freeze({
            getItem: (key) => storage.getItem(key),
            setItem: (key, value) => {
                log(key, String(value));
                storage.setItem(key, value);
            },
            removeItem: (key) => {
                log(key, null);
                storage.removeItem(key);
            },
            key: (index) => storage.key(index),
            get length() { return storage.length; },
        });
    }

    // Put storage back as it was at point `to`, from point `from`: undo the
    // writes made since `from`, then those of each move back to `to`, or
    // make again those of each move forward to `to`.
    #travelStorage(from, to) {
        const storage = this.#storage;
        const put = ({ key }, value) => (value === null ? storage.removeItem(key) : storage.setItem(key, value));
        const back = (writes) => { for (let i = writes.length - 1; i >= 0; i--) put(writes[i], writes[i].before); };
        back(this.#pending);
        this.#pending = [];
        for (let id = from; id > to; id--) back(this.#writes.get(id) ?? []);
        for (let id = from + 1; id <= to; id++) for (const w of this.#writes.get(id) ?? []) put(w, w.after);
    }

    // Called with each key before the game reads it. Returns the undo the
    // key asks for, or null when it is the game's (UNDO.md, "`^Z`": the
    // undo key, with any count typed before it, at a command boundary).
    // u.uconduct.reserved1 is the undo conduct (UNDO.md, "Undo conduct"). A key that starts a move
    // while undone moves wait to be redone marks the undo conduct first, at
    // no time or PRNG cost; if the "move" turns out to be a travel or a
    // cancelled prompt instead, the travel puts the count back down.
    beforeKey(code, state) {
        const iflags = state.iflags;
        if (code === undoKey(iflags) && iflags.undo && !this.error) {
            const request = undoRequest(this.#prefix);
            if (request) return request;
        }
        this.#differing = null;
        if (this.#prefix === '' && this.#canRedo) state.u.uconduct.reserved1++;
        this.#prefix = extendCount(this.#prefix, code, iflags.num_pad);
        return null;
    }

    // The point a request travels to, or null when it does not travel
    // (UNDO.md, "`#undo` and `#redo`", "Cancelling", "The `undo` option").
    // { kind: 'undo' | 'redo', count } goes as far as it can. With the undo
    // option off, bare #undo and #redo are no-ops that only put the screen
    // back as it was before '#'. { kind: 'cancel' } is the
    // extended-command prompt cancelled: with moves waiting to be redone it
    // is such a no-op too; otherwise it does not travel, and the boundary
    // it reaches replaces the current point.
    target(request, state) {
        const s = this.#snapshots;
        if (this.error || s.current < s.firstId) return null;
        if (request.kind === 'cancel') {
            if (this.#canRedo) return s.current;
            this.#amend = true;
            return null;
        }
        if (!state.iflags.undo) return s.current;
        const to = s.current + (request.kind === 'undo' ? -request.count : request.count);
        return to < s.firstId ? s.firstId : to > s.lastId ? s.lastId : to;
    }

    // The game waits for a key away from a command boundary. While the keys
    // typed since the boundary can still be an undo count, find what they
    // changed (#differing), for the travel an undo key would make.
    waiting(state) {
        this.#differing = null;
        const s = this.#snapshots;
        if (!this.#prefix || !state.iflags.undo || this.error) return;
        try {
            this.#differing = s.differing();
        } catch (error) {
            this.error = error;
        }
    }

    // Put the game back at point `id`: first take back whatever happened
    // since the current point was reached, then write the differences. The
    // host then restarts the command chain, and the boundary that chain
    // reaches is this point again, not a new move.
    travel(id) {
        this.#traveling = true;
        const from = this.#snapshots.current;
        this.#snapshots.revert(this.#differing);
        this.#differing = null;
        this.#snapshots.restore(id);
        if (this.#storage) this.#travelStorage(from, id);
        // A restore rebuilds the reflection overlays from the module state
        // (js/extensions.js), with no module code run and no PRNG call.
        restore_extension_reflections(game);
    }

    // For tests and the benchmark.
    get snapshots() { return this.#snapshots; }
}

// ── 3. The engine's side ──────────────────────────────────────────────────

// Hand a history request from the '#' prompt to the host, through the
// game._undoHook the host installs (a HOST_FIELDS entry). When the host
// takes it, it will put the game back at another point and restart the
// command chain, so this call stack must never continue: it waits forever
// and is dropped. Without a host (Phase I's runSegment()), or when the host
// declines, it returns and the caller goes on as the recorder's C does.
export async function requestHistory(request, state = game) {
    if (state._undoHook?.(request)) await neverSettles();
}

// The counted forms `undo N` and `redo N` of an extended-command line, once
// js/hacklib.js mungspaces() has collapsed its spaces: one space and decimal
// digits worth at least 1. Returns the request, or null when the line is not
// one; then it is an unknown command (`#undo 0`, `#undo x`). The name folds
// case, as js/cmd_autocomplete.js extcmds_match() does for the bare rows.
// Counts are recognized only while the undo option is on and a host keeps
// history.
export function historyCommand(line, state = game) {
    const match = /^(undo|redo) (\d+)$/.exec(lcase(line));
    if (!match || !state.iflags.undo || !state._undoHook) return null;
    const count = Number(match[2]);
    return count >= 1 ? { kind: match[1], count } : null;
}
