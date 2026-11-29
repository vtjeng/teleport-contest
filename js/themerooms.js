// Themed-room fill selection and selection-map primitives.
// C refs: dat/themerms.lua themeroom_fill()/is_eligible();
// src/selvar.c and src/nhlsel.c selection operations.

import {
    COLNO,
    IS_STWALL,
    MATCH_WALL,
    MAX_TYPE,
    ROOMOFFSET,
    ROWNO,
    W_ANY,
    W_EAST,
    W_NORTH,
    W_RANDOM,
    W_SOUTH,
    W_WEST,
} from './const.js';
import { isok } from './cmd_isok.js';
import { ROOM_INDEX } from './dungeon.js';
import { game } from './gstate.js';
import { rn2 } from './rng.js';

// Pure helpers can still construct unbound relative selections outside a
// descriptor. Live descriptor constructors snapshot its active map origin.
function selection_origin() {
    return Number.isInteger(game.xstart) && Number.isInteger(game.ystart)
        ? { xstart: game.xstart, ystart: game.ystart } : null;
}

export function selection_map_frame(selection, fallback = { xstart: 0, ystart: 0 }) {
    if (selection.absolute) return selection;
    const origin = selection.origin ?? fallback;
    const result = new ThemeroomSelection(null, true);
    for (let x = 0; x < COLNO; ++x) for (let y = 0; y < ROWNO; ++y) {
        const value = selection.points[y * COLNO + x] - 1;
        if (value) result.set(x + origin.xstart, y + origin.ystart, value);
    }
    return result;
}

function inSelectionBounds(x, y) {
    return Number.isInteger(x) && Number.isInteger(y)
        && x >= 0 && x < COLNO && y >= 0 && y < ROWNO;
}

function relativeCoordinate(x, y, origin) {
    return origin
        ? { x: x - origin.x, y: y - origin.y }
        : { x, y };
}

function terrainMatches(wanted, actual) {
    if (wanted === MATCH_WALL && !IS_STWALL(actual)) return false;
    return wanted >= MAX_TYPE || wanted === actual;
}

export class ThemeroomSelection {
    // Which coordinate frame the points are in. C has one convention: every
    // selection holds map coordinates, and sp_lev.c get_location() adds the
    // coder's xstart/ystart when a Lua-relative coordinate is converted. This
    // port keeps two. The constructors that take Lua-relative coordinates
    // (selection_area(), selection_rect(), and the like) leave `absolute`
    // false and the special-level API adds frame.xstart/frame.ystart when it
    // paints using the saved construction origin. selection_match() reads
    // the map directly and
    // constructs with `absolute` true so the API adds nothing. Every method
    // that returns a fresh selection derives it through #derived() so the
    // frame and construction origin follow the points; whole-map negation
    // converts to the C map frame first.
    absolute = false;

    constructor(points = null, absolute = false, origin = selection_origin()) {
        // C selvar.c stores (char)(value + 1), so zero-valued cells have byte 1.
        this.points = new Int8Array(COLNO * ROWNO);
        this.points.fill(1);
        this.absolute = absolute === true;
        // C resolves Lua coordinates when constructing the selection, not
        // when a later des.* call consumes it. Snapshot, never retain a frame.
        this.origin = this.absolute || !origin ? null : { ...origin };
        if (points) {
            for (const point of points) this.set(point.x, point.y, true);
        }
    }

    #index(x, y) {
        return y * COLNO + x;
    }

    // An empty selection in the receiver's coordinate frame.
    #derived() {
        return new ThemeroomSelection(null, this.absolute, this.origin);
    }

    // C ref: nhlsel.c l_selection_push_copy(), on the ThemeroomSelection that
    // holds the selection: a copy of the selection that later changes do not
    // alter.
    // C ref: nhlsel.c l_selection_clone(), a Lua binding. The port runs the
    // Lua program from dat/ as JavaScript, which calls the wrapped C function
    // directly.
    // C ref: selvar.c selection_clone(), on the ThemeroomSelection that holds
    // the selection.
    clone() {
        const result = this.#derived();
        result.points.set(this.points);
        return result;
    }

    // C ref: selvar.c selection_getpoint(), on the ThemeroomSelection that
    // holds the selection.
    get(x, y) {
        return inSelectionBounds(x, y)
            ? this.points[this.#index(x, y)] - 1 !== 0
            : false;
    }

    // C ref: selvar.c selection_setpoint(), on the ThemeroomSelection that
    // holds the selection.
    set(x, y, value = true) {
        if (inSelectionBounds(x, y)) {
            const pointValue = Number.isInteger(value) ? value : (value ? 1 : 0);
            this.points[this.#index(x, y)] = pointValue + 1;
        }
        return this;
    }

    // selvar.c returns the whole-map rectangle for an empty selection.
    // C ref: nhlsel.c l_selection_getbounds(), a Lua binding. The port runs
    // the Lua program from dat/ as JavaScript, which calls the wrapped C
    // function directly.
    // C refs: selvar.c selection_getbounds(), selection_recalc_bounds(), on
    // the ThemeroomSelection that holds the selection.
    bounds() {
        let lx = COLNO;
        let ly = ROWNO;
        let hx = 0;
        let hy = 0;
        for (let x = 0; x < COLNO; ++x) {
            for (let y = 0; y < ROWNO; ++y) {
                if (!this.get(x, y)) continue;
                lx = Math.min(lx, x);
                ly = Math.min(ly, y);
                hx = Math.max(hx, x);
                hy = Math.max(hy, y);
            }
        }
        return lx === COLNO
            ? { lx: 0, ly: 0, hx: COLNO - 1, hy: ROWNO - 1 }
            : { lx, ly, hx, hy };
    }

    // C ref: nhlsel.c l_selection_numpoints(), a Lua binding. The port runs
    // the Lua program from dat/ as JavaScript, which calls the wrapped C
    // function directly.
    numpoints() {
        const { lx, ly, hx, hy } = this.bounds();
        let result = 0;
        for (let x = lx; x <= hx; ++x) {
            for (let y = ly; y <= hy; ++y) {
                if (this.get(x, y)) ++result;
            }
        }
        return result;
    }

    // C's percentage filter consumes RNG in x-major order.
    // C ref: nhlsel.c l_selection_filter_percent(), a Lua binding. The port
    // runs the Lua program from dat/ as JavaScript, which calls the wrapped C
    // function directly.
    // C ref: selvar.c selection_filter_percent(), on the ThemeroomSelection
    // that holds the selection.
    percentage(percent, random = rn2) {
        const result = this.#derived();
        const { lx, ly, hx, hy } = this.bounds();
        for (let x = lx; x <= hx; ++x) {
            for (let y = ly; y <= hy; ++y) {
                if (this.get(x, y) && random(100) < percent)
                    result.set(x, y);
            }
        }
        return result;
    }

    // selection_rndcoord() counts and chooses points in x-major order.
    // nhlsel.c converts its result to the active room/map coordinate frame.
    // C ref: nhlsel.c l_selection_rndcoord(), a Lua binding. The port runs the
    // Lua program from dat/ as JavaScript, which calls the wrapped C function
    // directly.
    rndcoord(remove = false, random = rn2, origin = null) {
        const { lx, ly, hx, hy } = this.bounds();
        let count = 0;
        for (let x = lx; x <= hx; ++x) {
            for (let y = ly; y <= hy; ++y) {
                if (this.get(x, y)) ++count;
            }
        }
        if (!count) return { x: -1, y: -1 };

        let selected = random(count);
        for (let x = lx; x <= hx; ++x) {
            for (let y = ly; y <= hy; ++y) {
                if (!this.get(x, y)) continue;
                if (selected-- !== 0) continue;
                if (remove) this.set(x, y, false);
                return relativeCoordinate(x, y, origin);
            }
        }
        throw new RangeError('selection RNG returned an out-of-range result');
    }

    // selvar.c selection_filter_mapchar() reads the live map (levl[x][y]),
    // the default here; locationAt lets a caller read another level's map.
    // C ref: nhlsel.c l_selection_filter_mapchar(), a Lua binding. The port
    // runs the Lua program from dat/ as JavaScript, which calls the wrapped C
    // function directly.
    filter_mapchar(wanted, locationAt = (x, y) => game.level.at(x, y),
        options = {}) {
        const lit = options.lit ?? -2;
        const random = options.random ?? rn2;
        const result = this.#derived();
        const { lx, ly, hx, hy } = this.bounds();
        for (let x = lx; x <= hx; ++x) {
            for (let y = ly; y <= hy; ++y) {
                if (!this.get(x, y)) continue;
                const location = locationAt(x, y);
                const actual = typeof location === 'number'
                    ? location
                    : location?.typ;
                if (!terrainMatches(wanted, actual)) continue;
                if (lit === -2) {
                    result.set(x, y);
                } else if (lit === -1) {
                    result.set(x, y, random(2));
                } else if (Number(Boolean(location?.lit)) === lit) {
                    result.set(x, y);
                }
            }
        }
        return result;
    }

    // C ref: nhlsel.c l_selection_not(), a Lua binding. The port runs the Lua
    // program from dat/ as JavaScript, which calls the wrapped C function
    // directly.
    // C ref: selvar.c selection_not(), on the ThemeroomSelection that holds
    // the selection.
    negate() {
        const source = selection_map_frame(this);
        const result = new ThemeroomSelection(null, true);
        for (let x = 0; x < COLNO; ++x) {
            for (let y = 0; y < ROWNO; ++y)
                result.set(x, y, !source.get(x, y));
        }
        return result;
    }

    // l_selection_grow() clones before growing, so the receiver is unchanged.
    // C ref: selvar.c selection_do_grow(), on the ThemeroomSelection that
    // holds the selection.
    grow(direction = W_ANY, random = rn2) {
        if (direction === W_RANDOM) {
            // C: random_wdir(), ported in sp_lev.js, which imports this
            // module; the same draw is made here instead.
            direction = [W_NORTH, W_SOUTH, W_EAST, W_WEST][random(4)];
        }
        const result = this.clone();
        const { lx, ly, hx, hy } = this.bounds();
        for (let x = Math.max(0, lx - 1); x <= Math.min(COLNO - 1, hx + 1); ++x) {
            for (let y = Math.max(0, ly - 1); y <= Math.min(ROWNO - 1, hy + 1); ++y) {
                const west = Boolean(direction & W_WEST);
                const north = Boolean(direction & W_NORTH);
                const east = Boolean(direction & W_EAST);
                const south = Boolean(direction & W_SOUTH);
                const selected = (west && this.get(x + 1, y))
                    || (west && north && this.get(x + 1, y + 1))
                    || (north && this.get(x, y + 1))
                    || (north && east && this.get(x - 1, y + 1))
                    || (east && this.get(x - 1, y))
                    || (east && south && this.get(x - 1, y - 1))
                    || (south && this.get(x, y - 1))
                    || (south && west && this.get(x + 1, y - 1));
                if (selected) result.set(x, y);
            }
        }
        return result;
    }

    // Lua selection:iterate() is y-major and omits map column zero.
    iterate(callback, origin = null) {
        if (typeof callback !== 'function')
            throw new TypeError('selection iterate requires a callback');
        const { lx, ly, hx, hy } = this.bounds();
        for (let y = ly; y <= hy; ++y) {
            for (let x = Math.max(1, lx); x <= hx; ++x) {
                if (!this.get(x, y)) continue;
                const point = relativeCoordinate(x, y, origin);
                callback(point.x, point.y);
            }
        }
    }
}

export function selection_area(x1, y1, x2, y2) {
    const result = new ThemeroomSelection();
    if (y1 > y2) return result;
    const xstep = x1 <= x2 ? 1 : -1;
    for (let y = y1; y <= y2; ++y) {
        for (let x = x1;; x += xstep) {
            result.set(x, y);
            if (x === x2) break;
        }
    }
    return result;
}

// C ref: selvar.c selection_new(). A fresh selection over the whole map,
// in map coordinates as every C selection is; its points are clear.
// C ref: nhlsel.c l_selection_push_new(), on the ThemeroomSelection that holds
// the selection: a fresh, empty selection where the Lua code makes one.
// C ref: nhlsel.c l_selection_new(), a Lua binding. The port runs the Lua
// program from dat/ as JavaScript, which calls the wrapped C function
// directly.
export function selection_new() {
    return new ThemeroomSelection(null, true);
}

// C ref: selvar.c selection_clear(). Sets every point of `sel` to `val`.
// The source also rewrites the cached bounds; the port's bounds() derives
// them from the points, so a selection cleared to 1 spans the whole map.
export function selection_clear(sel, val) {
    const pointValue = Number.isInteger(val) ? val : (val ? 1 : 0);
    sel.points.fill(pointValue + 1);
}

// C ref: selvar.c selection_iterate(). This is distinct from Lua's
// selection:iterate(), which traverses y-major after returning to Lua.
export function selection_iterate(selection, callback, origin = null) {
    if (!(selection instanceof ThemeroomSelection))
        throw new TypeError('selection_iterate requires a selection');
    if (typeof callback !== 'function')
        throw new TypeError('selection_iterate requires a callback');
    const { lx, ly, hx, hy } = selection.bounds();
    for (let x = Math.max(1, lx); x <= hx; ++x) {
        for (let y = ly; y <= hy; ++y) {
            if (!selection.get(x, y)) continue;
            const point = relativeCoordinate(x, y, origin);
            callback(point.x, point.y);
        }
    }
}

// C ref: selvar.c selection_flood_check_func, the file-scope predicate that
// set_selection_floodfillchk() installs and selection_floodfill() consults.
// It is null until a caller installs one, and stays installed afterwards;
// it lives in game.selection_flood_check_func (js/gstate.js).

// C ref: selvar.c set_selection_floodfillchk().
export function set_selection_floodfillchk(f) {
    game.selection_flood_check_func = f;
}

// C ref: selvar.c sel_flood_havepoint(). Whether <x,y> is already on the
// pending stack.
function sel_flood_havepoint(x, y, xs, ys, n) {
    while (n > 0) {
        --n;
        if (xs[n] === x && ys[n] === y)
            return true;
    }
    return false;
}

// C ref: selvar.c selection_floodfill(). Adds to `ov` every square reachable
// from (x, y) through squares the installed check accepts, orthogonally and,
// with `diagonals`, diagonally too. `tmp` is the source's visited set; the
// stack is bounded the way SEL_FLOOD_STACK bounds it. The points are map
// coordinates, as every selection's are in C.
// Copies: selvar.c selection_floodfill() is also ported as quest_levels.js
// selection_floodfill(). A change to it must reach every copy.
export function selection_floodfill(ov, x, y, diagonals) {
    const tmp = new ThemeroomSelection(null, ov.absolute, ov.origin);
    const SEL_FLOOD_STACK = COLNO * ROWNO;
    const dx = [];
    const dy = [];
    const SEL_FLOOD = (nx, ny) => {
        if (dx.length < SEL_FLOOD_STACK) {
            dx.push(nx);
            dy.push(ny);
        } else {
            throw new Error('floodfill stack overrun');
        }
    };
    const SEL_FLOOD_CHKDIR = (mx, my, sel) => {
        if (isok(mx, my)
            && game.selection_flood_check_func(mx, my)
            && !sel.get(mx, my)
            && !sel_flood_havepoint(mx, my, dx, dy, dx.length))
            SEL_FLOOD(mx, my);
    };

    if (game.selection_flood_check_func == null)
        return;
    SEL_FLOOD(x, y);
    do {
        x = dx.pop();
        y = dy.pop();
        if (isok(x, y)) {
            ov.set(x, y, true);
            tmp.set(x, y, true);
        }
        SEL_FLOOD_CHKDIR(x + 1, y, tmp);
        SEL_FLOOD_CHKDIR(x - 1, y, tmp);
        SEL_FLOOD_CHKDIR(x, y + 1, tmp);
        SEL_FLOOD_CHKDIR(x, y - 1, tmp);
        if (diagonals) {
            SEL_FLOOD_CHKDIR(x + 1, y + 1, tmp);
            SEL_FLOOD_CHKDIR(x - 1, y - 1, tmp);
            SEL_FLOOD_CHKDIR(x - 1, y + 1, tmp);
            SEL_FLOOD_CHKDIR(x + 1, y - 1, tmp);
        }
    } while (dx.length > 0);
}

// selection.negate() with no operand starts with selection_new(), whose map is
// empty, and therefore selects the whole map.
export function selection_negate(selection = null) {
    return (selection ?? new ThemeroomSelection(null, true)).negate();
}

// selvar.c selection_from_mkroom() reads the live map (levl[x][y]), the
// default here; locationAt lets a caller read another level's map.
// C ref: nhlsel.c l_selection_room(), a Lua binding. The port runs the Lua
// program from dat/ as JavaScript, which calls the wrapped C function
// directly.
export function selection_room(room, locationAt = (x, y) => game.level.at(x, y)) {
    // The room's bounds are map coordinates, so the selection is built in the
    // absolute frame, as selection_match() in bigrm.js is.
    const result = new ThemeroomSelection(null, true);
    const roomNumber = ROOM_INDEX(room) + ROOMOFFSET;
    for (let y = room.ly; y <= room.hy; ++y) {
        for (let x = room.lx; x <= room.hx; ++x) {
            const location = locationAt(x, y);
            if (location && !location.edge && location.roomno === roomNumber)
                result.set(x, y);
        }
    }
    return result;
}

function fillDefinition(id, name, options = {}) {
    return Object.freeze({
        id,
        name,
        frequency: options.frequency ?? 1,
        mindiff: options.mindiff ?? null,
        maxdiff: options.maxdiff ?? null,
        requiredLit: options.requiredLit ?? null,
    });
}

// dat/themerms.lua themeroom_fills, kept in exact source order. Behavioral
// callbacks intentionally live outside this selection-only foundation.
export const THEMEROOM_FILL_DEFINITIONS = Object.freeze([
    fillDefinition('ice_room', 'Ice room'),
    fillDefinition('cloud_room', 'Cloud room'),
    fillDefinition('boulder_room', 'Boulder room', { mindiff: 4 }),
    fillDefinition('spider_nest', 'Spider nest'),
    fillDefinition('trap_room', 'Trap room'),
    fillDefinition('garden', 'Garden', { requiredLit: true }),
    fillDefinition('buried_treasure', 'Buried treasure'),
    fillDefinition('buried_zombies', 'Buried zombies'),
    fillDefinition('massacre', 'Massacre'),
    fillDefinition('statuary', 'Statuary'),
    fillDefinition('light_source', 'Light source', { requiredLit: false }),
    fillDefinition('temple_of_the_gods', 'Temple of the gods'),
    fillDefinition('ghost_of_an_adventurer', 'Ghost of an Adventurer'),
    fillDefinition('storeroom', 'Storeroom'),
    fillDefinition('teleportation_hub', 'Teleportation hub'),
    fillDefinition('meat', 'Meat'),
]);

export function is_themeroom_fill_eligible(definition, difficulty, room) {
    if (definition.mindiff != null && difficulty < definition.mindiff)
        return false;
    if (definition.maxdiff != null && difficulty > definition.maxdiff)
        return false;
    return definition.requiredLit == null
        || room.lit === definition.requiredLit;
}

// dat/themerms.lua themeroom_fill(): weighted reservoir sampling consumes one
// rn2(cumulative weight) call for every eligible positive-frequency entry.
export function select_themeroom_fill(difficulty, room, random = rn2) {
    if (!room || typeof room.lit !== 'boolean')
        throw new TypeError('themeroom fill selection requires boolean room.lit');
    let pick = null;
    let totalFrequency = 0;
    for (const definition of THEMEROOM_FILL_DEFINITIONS) {
        if (!is_themeroom_fill_eligible(definition, difficulty, room))
            continue;
        const frequency = definition.frequency;
        totalFrequency += frequency;
        if (frequency > 0 && random(totalFrequency) < frequency)
            pick = definition;
    }
    return pick;
}
