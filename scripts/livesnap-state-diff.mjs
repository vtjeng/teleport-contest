// livesnap-state-diff.mjs -- a path-by-path dump of the engine state, for
// finding what a Livesnap import (js/livesnap_import.js) restores
// differently from the game that exported the record.
//
// dumpState() walks everything reachable from `game` and the vision.c
// buffers breadth first and returns a Map from a path such as
// `game.u.uhp` to a short text: a primitive's value, `{Proto` for the first
// path that reaches an object, or `@path` for a later path to the same
// object, so sharing shows too. diffStates(a, b) lists the paths whose text
// differs, leaving out a field one side lacks and the other holds at a
// value that reads the same (null, 0, false or an empty array), since the
// engine creates many fields only when first written. The host fields
// js/undo.js HOST_FIELDS names are skipped, and so are the ones IGNORED
// lists, which differ between any two sessions.

import { game } from '../js/gstate.js';
import { HOST_FIELDS } from '../js/undo.js';
import { transparencyIndexViews } from '../js/vision.js';

const HOST = new Set(Object.values(HOST_FIELDS).flat());
// Fields no record carries and nothing reads back as game state: the
// storage handle; level generation's leftovers, which mklev.c resets before
// it makes the next level (rect.c, the special-level frame, vault_x);
// counters and caches of the last command and screen; the parentmid each
// mextra arm keeps, which FIELDS.md 6.1 says the record never carries;
// questpgr.c's shuffled Lua table, whose order no output shows; and
// uprops[0], which no property index names.
const IGNORED = new Set([...HOST, 'mockStorage', 'nhrect', 'n_rects', 'rect_cnt', 'sp_lev_frame',
    'xstart', 'ystart', 'xsize', 'ysize', 'vault_x', 'vault_y', 'made_branch', 'themeroom_failed',
    'themeroom_postprocess', '_commandDispatchCount', 'cmdKey', 'cmd_bind', 'parentmid', 'questlua',
    'lua_sid', 'gtyp', 'gx', 'gy', 'tbx', 'tby', 'morc', 'kickedloc', 'active_buf', 'utolev',
    'specialLevelAlign', 'unported', 'getpos_valid_cells', 'defaultHiliteState', 'domoveSucceeded',
    'saved_mouse_buttons', 'uasmon_generation', 'trapinfo', 'wsettings', '_statusGoldUpdateAll']);

function protoName(obj) {
    const proto = Object.getPrototypeOf(obj);
    if (proto === null) return 'null';
    if (proto === Object.prototype) return 'O';
    if (proto === Array.prototype) return 'A';
    return proto.constructor?.name ?? '?';
}

// C's bit fields are 0/1 or false/true in the port depending on which code
// wrote them last; both read the same.
function text(v) {
    switch (typeof v) {
    case 'boolean': return v ? '1' : '0';
    case 'string': return JSON.stringify(v.length > 200 ? `${v.slice(0, 200)}...` : v);
    case 'function': return `f:${v.name}`;
    case 'bigint': return `${v}n`;
    default: return String(v);
    }
}

export function dumpState() {
    const out = new Map();
    const seen = new Map();
    const queue = [];
    const visit = (v, path) => {
        if (v === null || (typeof v !== 'object')) {
            out.set(path, text(v));
            return;
        }
        // A typed array by its contents: vision.c's two buffers swap roles
        // at every recalculation, so which one is live says nothing.
        if (ArrayBuffer.isView(v)) {
            out.set(path, `[${Array.from(v).join(',')}`);
            return;
        }
        const first = seen.get(v);
        if (first !== undefined) {
            out.set(path, `@${first}`);
            return;
        }
        seen.set(v, path);
        out.set(path, `{${protoName(v)}`);
        queue.push([v, path]);
    };
    visit(game, 'game');
    transparencyIndexViews().forEach((b, i) => visit(b, `transparency${i}`));
    while (queue.length) {
        const [obj, path] = queue.shift();
        if (ArrayBuffer.isView(obj)) {
            out.set(`${path}[]`, Array.from(obj).join(','));
            continue;
        }
        if (obj instanceof Map) {
            for (const [k, v] of obj) visit(v, `${path}<${text(k)}>`);
            continue;
        }
        if (obj instanceof Set) {
            [...obj].forEach((v, i) => visit(v, `${path}{${i}}`));
            continue;
        }
        if (obj instanceof Promise || obj instanceof WeakMap || obj instanceof WeakSet) continue;
        // Sorted, so that the order fields were first written in, which
        // differs between a new game and an imported one, changes no path.
        for (const k of Object.keys(obj).sort()) {
            if (IGNORED.has(k) || (path === 'game.u.uprops' && k === '0')) continue;
            visit(obj[k], `${path}.${k}`);
        }
    }
    return out;
}

const BLANK = new Set(['null', 'undefined', '0', 'false', '""']);
// The path of the object holding `path`'s field.
const parent = (path) => path.slice(0, Math.max(path.lastIndexOf('.'), path.lastIndexOf('<'), 0));

export function diffStates(a, b) {
    const out = [];
    for (const [path, v] of a) {
        const w = b.get(path);
        if (w === v) continue;
        // Only the topmost missing object is reported, and a missing field
        // that is blank on the other side is the same.
        if (w === undefined && (!b.has(parent(path)) || BLANK.has(v))) continue;
        out.push(`${path}: ${v} -> ${w ?? '(absent)'}`);
    }
    for (const [path, w] of b) {
        if (a.has(path) || !a.has(parent(path)) || BLANK.has(w)) continue;
        out.push(`${path}: (absent) -> ${w}`);
    }
    return out;
}
