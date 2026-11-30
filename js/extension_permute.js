// extension_permute.js — api.map.permuteRectangles, the extension API's
// one animated map operation. Spec: phase2/extensions/API.md, section 5,
// `permuteRectangles` and "Drawing the frames" (cited below as API.md).
// js/extension_api.js puts it on api.map.
//
// It permutes equal-sized disjoint map rectangles: rectangle i moves to the
// place of rectangle order[i] - 1, carrying everything on it. Before the
// move, it draws the slide as a series of animation frames (each one a
// nh_delay_output() call, which the adapter records) from images of what
// the moving rectangles show; it draws no random number and spends no
// turn. The Mirror Box's six-slot groove is a row of such rectangles.

import { game } from './gstate.js';
import {
    COLNO, MELT_ICE_AWAY, ROLLING_BOULDER_TRAP, ROWNO, STONE, TIMER_LEVEL,
} from './const.js';
import { extension_runtime } from './extensions.js';
import {
    cmap_to_glyph, docrt, flush_screen, glyph_buffer_at, map_glyphinfo, set_wall_state,
    show_glyph_cell,
} from './display.js';
import { S_corr, S_darkroom, S_litcorr, S_room, S_stone } from './symbols.js';
import { displayPendingTtyMessageWindow } from './tty_message.js';
import { nh_delay_output } from './hack.js';
import { fix_wall_spines } from './mklev.js';
import { mapseen_room } from './dungeon.js';
import { vision_recalc_async, vision_reset } from './vision.js';

const RECT_KEYS = 'height,width,x,y';

function check_arguments(rectangles, order, options) {
    if (!Array.isArray(rectangles) || !rectangles.length)
        throw new TypeError('permuteRectangles: rectangles must be a nonempty array');
    for (const r of rectangles) {
        if (!r || typeof r !== 'object' || Object.keys(r).sort().join(',') !== RECT_KEYS
            || ![r.x, r.y, r.width, r.height].every(Number.isInteger)
            || r.width < 1 || r.height < 1 || r.x < 1 || r.y < 0
            || r.x + r.width > COLNO || r.y + r.height > ROWNO)
            throw new TypeError('permuteRectangles: each rectangle is exactly { x, y, width, height } on the map');
        if (r.width !== rectangles[0].width || r.height !== rectangles[0].height)
            throw new TypeError('permuteRectangles: the rectangles must be the same size');
    }
    for (let i = 0; i < rectangles.length; i++)
        for (let j = i + 1; j < rectangles.length; j++) {
            const [a, b] = [rectangles[i], rectangles[j]];
            if (a.x < b.x + b.width && b.x < a.x + a.width
                && a.y < b.y + b.height && b.y < a.y + a.height)
                throw new TypeError('permuteRectangles: the rectangles must be disjoint');
        }
    if (!Array.isArray(order) || order.length !== rectangles.length
        || new Set(order).size !== order.length
        || !order.every((n) => Number.isInteger(n) && n >= 1 && n <= order.length))
        throw new TypeError('permuteRectangles: order must be a 1-based permutation');
    const keys = Object.keys(options ?? {});
    if (keys.length > 1 || keys.some((k) => k !== 'animationStep' && k !== 'animationWeights'))
        throw new TypeError('permuteRectangles: options hold exactly one of animationStep and animationWeights');
    const { animationStep = 1, animationWeights } = options ?? {};
    if (animationWeights !== undefined) {
        if (!Array.isArray(animationWeights) || !animationWeights.length
            || animationWeights.length > 80
            || !animationWeights.every((w) => Number.isInteger(w) && w >= 1 && w <= 79))
            throw new TypeError('permuteRectangles: animationWeights is 1 to 80 integers from 1 to 79');
    } else if (!Number.isInteger(animationStep) || animationStep < 1 || animationStep > 79) {
        throw new TypeError('permuteRectangles: animationStep is an integer from 1 to 79');
    }
    return { animationStep, animationWeights };
}

const inside = (r, x, y) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

// The reason the permutation would split a structure, or null. A room is
// split when its floor lies partly inside one moving rectangle and partly
// outside it.
function split_reason(state, moves) {
    for (let i = 0; i < state.level.nroom; i++) {
        const room = mapseen_room(i, state);
        for (const { from } of moves) {
            const corners = [[room.lx, room.ly], [room.hx, room.ly], [room.lx, room.hy],
                [room.hx, room.hy]].map(([x, y]) => inside(from, x, y));
            if (corners.some(Boolean) && !corners.every(Boolean)) return 'split_room';
            if (!corners.some(Boolean) && room.lx <= from.x + from.width - 1
                && from.x <= room.hx && room.ly <= from.y + from.height - 1 && from.y <= room.hy)
                return 'split_room';
        }
    }
    // A trap is split when one of its endpoints (a rolling boulder trap's
    // launch points, a teleportation trap's fixed destination) would not
    // move with it.
    const moveAt = (x, y) => moves.find(({ from }) => inside(from, x, y)) ?? null;
    for (const trap of state.level.traps) {
        const own = moveAt(trap.tx, trap.ty);
        if (trap_endpoints(trap).some(({ x, y }) => moveAt(x, y) !== own)) return 'split_trap';
    }
    // A long worm is split when its placed segments (worm.c wtails through
    // wheads, the head's hidden one included) would not all move together.
    for (const segments of placed_worms(state)) {
        const own = moveAt(segments[0].x, segments[0].y);
        if (segments.some(({ x, y }) => moveAt(x, y) !== own)) return 'split_worm';
    }
    return null;
}

// Each long worm's segments on the map (a segment off it has x 0).
const placed_worms = (state) => (state.level.worms ?? []).filter(Boolean)
    .map(({ segments }) => segments.filter(({ x }) => x)).filter((segments) => segments.length);

// A trap's map endpoints: launch (C's launch, and teledest, which trap.h
// aliases to it; js/trap.js makes trap.teledest the same object, but a copy
// made apart from it is moved too) when it is on the map, and a rolling
// boulder trap's launch2.
function trap_endpoints(trap) {
    return [trap.launch, trap.teledest !== trap.launch ? trap.teledest : null,
        trap.ttyp === ROLLING_BOULDER_TRAP ? trap.launch2 : null]
        .filter((p) => p && p.x >= 1);
}

// Each frame's displacement of a move of `d` squares along one axis.
function frame_offsets(d, { animationStep, animationWeights }) {
    if (animationWeights) {
        const total = animationWeights.reduce((a, b) => a + b, 0);
        let partial = 0;
        return animationWeights.map((w) => {
            partial += w;
            return Math.sign(d) * Math.floor((Math.abs(d) * partial * 2 + total) / (2 * total));
        });
    }
    const offsets = [];
    for (let at = 0; at !== d;) {
        at = Math.sign(d) * Math.min(Math.abs(d), Math.abs(at) + animationStep);
        offsets.push(at);
    }
    return offsets;
}

// The image of one moving rectangle: what each of its squares shows now.
// The glyph buffer's presentation already carries the square's landmark
// (its map_description glyph and color) where one applies.
function take_image(state, move, open, stone) {
    const { from } = move;
    const cells = [];
    for (let dy = 0; dy < from.height; dy++)
        for (let dx = 0; dx < from.width; dx++) {
            const presentation = glyph_buffer_at(from.x + dx, from.y + dy, state)?.glyphinfo ?? stone;
            cells.push({ dx, dy, presentation, open: open.has(presentation.glyph ?? -1) });
        }
    return {
        ...move,
        cells,
        hero: inside(from, state.u.ux, state.u.uy),
        allOpen: cells.every((cell) => cell.open),
    };
}

function draw(image, x0, y0, cells) {
    for (const { dx, dy, presentation } of cells) show_glyph_cell(x0 + dx, y0 + dy, presentation);
}

// Move everything on each source rectangle to its destination.
function commit(state, moves) {
    const level = state.level;
    const shift = (x, y) => {
        const move = moves.find(({ from }) => inside(from, x, y));
        return move ? [x + move.dx, y + move.dy] : null;
    };
    const saved = moves.map(({ from }) => {
        const squares = [];
        for (let x = from.x; x < from.x + from.width; x++)
            for (let y = from.y; y < from.y + from.height; y++)
                // A long worm's tail squares hold the worm too; only its
                // own square (mx, my) moves its position.
                squares.push({ x, y, loc: level.locations[x][y], objects: level.objects[x][y],
                    monster: level.monsters[x][y], own: level.monsters[x][y]?.mx === x
                        && level.monsters[x][y]?.my === y,
                    description: level.mapDescriptions?.[`${x},${y}`] });
        return squares;
    });
    moves.forEach((move, i) => {
        for (const square of saved[i]) {
            const [x, y] = [square.x + move.dx, square.y + move.dy];
            level.locations[x][y] = square.loc;
            level.objects[x][y] = square.objects;
            for (let obj = square.objects; obj; obj = obj.nexthere) [obj.ox, obj.oy] = [x, y];
            level.monsters[x][y] = square.monster;
            if (square.own) [square.monster.mx, square.monster.my] = [x, y];
        }
    });
    if (level.mapDescriptions) {
        const moved = {};
        for (const [key, description] of Object.entries(level.mapDescriptions)) {
            const [x, y] = key.split(',').map(Number);
            const [nx, ny] = shift(x, y) ?? [x, y];
            moved[`${nx},${ny}`] = description;
        }
        level.mapDescriptions = moved;
    }
    const hero = shift(state.u.ux, state.u.uy);
    // A carried hero has not stepped from anywhere: the previous position
    // is the new one (the worked example's Livesnap record has it so).
    if (hero) [state.u.ux, state.u.uy, state.u.ux0, state.u.uy0] = [...hero, ...hero];
    for (const trap of level.traps) {
        const at = shift(trap.tx, trap.ty);
        if (at) [trap.tx, trap.ty] = at;
        // Its endpoints move with it (split_reason() refused any that
        // would not).
        for (const p of trap_endpoints(trap)) {
            const to = shift(p.x, p.y);
            if (to) [p.x, p.y] = to;
        }
    }
    // A worm's segments ride with the squares that hold it.
    for (const segments of placed_worms(state)) for (const p of segments) {
        const to = shift(p.x, p.y);
        if (to) [p.x, p.y] = to;
    }
    for (let engr = state.head_engr; engr; engr = engr.nxt_engr) {
        const at = shift(engr.engr_x, engr.engr_y);
        if (at) [engr.engr_x, engr.engr_y] = at;
    }
    for (let stway = state.stairs; stway; stway = stway.next) {
        const at = shift(stway.sx, stway.sy);
        if (at) [stway.sx, stway.sy] = at;
    }
    // API.md, `permuteRectangles`: rooms move with their rectangle. A room
    // that is not split lies wholly inside one moving rectangle, so its
    // bounds, and its subrooms', shift by that rectangle's move.
    for (let i = 0; i < (level.nroom ?? 0); i++) {
        const room = level.rooms[i];
        const move = moves.find(({ from }) => inside(from, room.lx, room.ly));
        if (!move) continue;
        for (const r of [room, ...(room.sbrooms ?? []).slice(0, room.nsubrooms ?? Infinity)]) {
            r.lx += move.dx; r.hx += move.dx;
            r.ly += move.dy; r.hy += move.dy;
        }
    }
    for (const door of level.doors ?? []) {
        const at = door && shift(door.x, door.y);
        if (at) [door.x, door.y] = at;
    }
    // An exclusion zone moves square by square: each of its rows becomes
    // one zone per run of squares its squares land on, row by row, in the
    // zone's place in the list (as the reference exports them).
    const zones = [];
    for (let zone = state.exclusion_zones; zone; zone = zone.next) {
        for (let y = zone.ly; y <= zone.hy; y++) {
            const rows = new Map();
            for (let x = zone.lx; x <= zone.hx; x++) {
                const [nx, ny] = shift(x, y) ?? [x, y];
                rows.set(ny, [...(rows.get(ny) ?? []), nx]);
            }
            for (const [ny, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
                xs.sort((a, b) => a - b);
                xs.forEach((x, i) => {
                    if (i && x === xs[i - 1] + 1) zones.at(-1).hx = x;
                    else zones.push({ ...zone, lx: x, hx: x, ly: ny, hy: ny });
                });
            }
        }
    }
    state.exclusion_zones = zones.reduceRight((next, zone) => ({ ...zone, next }), null);
    // A melting ice square's timer moves with it: a level timer's argument
    // is the square packed as x * 0x10000 + y (zap.c
    // start_melt_ice_timeout()).
    for (let timer = state.gt?.timer_base; timer; timer = timer.next) {
        if (timer.func_index !== MELT_ICE_AWAY || timer.kind !== TIMER_LEVEL) continue;
        const to = shift(Math.trunc(timer.arg / 0x10000), timer.arg % 0x10000);
        if (to) timer.arg = to[0] * 0x10000 + to[1];
    }
}

// API.md, `permuteRectangles`: { ok: true }, or { ok: false, reason }
// without change when the permutation would split a structure.
export async function permute_rectangles(state = game, rectangles, order, options = {}) {
    const animation = check_arguments(rectangles, order, options);
    const moves = rectangles.map((from, i) => {
        const to = rectangles[order[i] - 1];
        return { index: i, from, to, dx: to.x - from.x, dy: to.y - from.y };
    }).filter((move) => move.dx || move.dy);
    const reason = split_reason(state, moves);
    if (reason) return { ok: false, reason };

    const stone = map_glyphinfo(cmap_to_glyph(S_stone, state), state);
    const open = new Set([S_stone, S_room, S_darkroom, S_corr, S_litcorr]
        .map((cmap) => cmap_to_glyph(cmap, state)));
    const hasTerrain = ({ from }) => {
        for (let x = from.x; x < from.x + from.width; x++)
            for (let y = from.y; y < from.y + from.height; y++)
                if (state.level.at(x, y).typ !== STONE) return true;
        return false;
    };
    const images = moves.filter(hasTerrain).map((move) => take_image(state, move, open, stone));
    const runtime = extension_runtime(state);
    if (images.length) {
        // tty display_nhwindow(WIN_MESSAGE, FALSE): a message not yet seen
        // gets its --More-- before the first frame.
        await displayPendingTtyMessageWindow(state);
        await vision_recalc_async(2);
        const offsets = images.map((image) => ({
            x: frame_offsets(image.dx, animation),
            y: frame_offsets(image.dy, animation),
        }));
        const frames = Math.max(...offsets.flatMap(({ x, y }) => [x.length, y.length]));
        const footprint = (x, y) => images.some(({ from }) => inside(from, x, y));
        // The image whose destination covers (x, y), and the cell of it there.
        const landing = (x, y) => {
            for (const image of images)
                if (inside(image.to, x, y))
                    return image.cells.find((c) => c.dx === x - image.to.x && c.dy === y - image.to.y);
            return null;
        };
        const at = images.map(({ from }) => [from.x, from.y]);
        // Display work only: show_glyph() draws these cells as given.
        runtime.animating = true;
        try {
            for (let k = 0; k < frames; k++) {
                // 1. Clear each image where it was drawn last.
                images.forEach((image, i) => {
                    for (const { dx, dy } of image.cells) {
                        const [x, y] = [at[i][0] + dx, at[i][1] + dy];
                        if (footprint(x, y)) {
                            const cell = landing(x, y);
                            show_glyph_cell(x, y, cell?.open ? cell.presentation : stone);
                        } else {
                            // A square the image leaves shows what the map
                            // remembers there, a module's described glyph
                            // included (js/extension_api.js
                            // extension_presentation()).
                            const memory = state.level.at(x, y).remembered_glyph?.glyph;
                            runtime.animating = false;
                            show_glyph_cell(x, y, memory === undefined ? stone
                                : map_glyphinfo(memory, state));
                            runtime.animating = true;
                        }
                    }
                });
                // 2. Open ground with no hero stays at both ends of its move.
                for (const image of images) {
                    if (!image.allOpen || image.hero) continue;
                    draw(image, image.from.x, image.from.y, image.cells);
                    draw(image, image.to.x, image.to.y, image.cells);
                }
                // 3. The rest at their positions in this frame: open ground
                // first, then the other cells, the hero's image last in each
                // pass.
                const sliding = images.map((image, i) => ({ image, i }))
                    .filter(({ image }) => !image.allOpen || image.hero)
                    .sort((a, b) => Number(a.image.hero) - Number(b.image.hero));
                for (const { image, i } of sliding) {
                    const { x, y } = offsets[i];
                    at[i] = [image.from.x + (x[Math.min(k, x.length - 1)] ?? 0),
                        image.from.y + (y[Math.min(k, y.length - 1)] ?? 0)];
                }
                for (const pass of [true, false])
                    for (const { image, i } of sliding)
                        draw(image, ...at[i], image.cells.filter((c) => c.open === pass));
                await flush_screen(1);
                await nh_delay_output(state);
            }
        } finally {
            runtime.animating = false;
        }
    }
    commit(state, moves);
    fix_wall_spines(1, 0, COLNO - 1, ROWNO - 1, state);
    set_wall_state(state);
    vision_reset(state);
    await docrt();
    return { ok: true };
}
