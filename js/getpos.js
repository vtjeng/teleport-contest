// getpos.c -- Farlook location collection and cursor selection.
// C refs include getpos_menu() and the complete getpos() input loop, with
// source-ordered movement, filtering, target selection, and cleanup.

import {
    MAXTCHARS,
    HI_ZAP,
    COLNO,
    GFILTER_VIEW,
    GFILTER_AREA,
    NUM_GFILTER,
    GPCOORDS_MAP,
    GPCOORDS_COMPASS,
    GPCOORDS_COMFULL,
    GPCOORDS_SCREEN,
    GLOC_DOOR,
    GLOC_EXPLORE,
    GLOC_INTERESTING,
    GLOC_MONS,
    GLOC_OBJS,
    GLOC_VALID,
    NUM_GLOCS,
    MV_RUN,
    MV_RUSH,
    MV_WALK,
    NHW_MAP,
    NO_CURS_ON_U,
    OVERRIDE_MSGTYPE,
    PICK_ONE,
    SUPPRESS_HISTORY,
    LOOK_ONCE,
    LOOK_QUICK,
    LOOK_TRADITIONAL,
    LOOK_VERBOSE,
    ROWNO,
    CMDQ_DIR,
    CMDQ_KEY,
    CQ_CANNED,
    CQ_REPEAT,
    IS_DOOR,
    TER_DETECT,
    TER_MAP,
    TER_MON,
    TER_OBJ,
    TIP_GETPOS,
    VIBRATING_SQUARE,
    quitchars,
} from './const.js';
import { isok } from './cmd_isok.js';
import {
    createCommandBindingModel,
    keyForCommand,
} from './command_bindings.js';
import {
    cmdq_add_key,
    cmdq_clear,
    cmdq_pop,
    directionname,
    lock_mouse_buttons,
    movecmd,
    readchar_poskey,
    redraw_cmd,
    xytodir,
} from './cmd.js';
import {
    back_to_glyph,
    back_to_glyph_steps,
    docrt,
    flush_screen,
    glyph_at,
    glyph_buffer_at,
    glyph_is_cmap,
    glyph_is_monster,
    glyph_is_object,
    glyph_to_cmap,
    newsym_async,
    objnum_to_glyph,
} from './display.js';
import {
    GLYPH_MON_MALE_OFF,
    GLYPH_MON_FEM_OFF,
    GLYPH_NOTHING_OFF,
    GLYPH_UNEXPLORED_OFF,
} from './glyph_offsets.js';
import { game } from './gstate.js';
import { signed_char } from './global.js';
import { handle_tip, is_valid_travelpt } from './hack.js';
import { visctrl } from './hacklib.js';
import { an } from './objnam.js';
import { do_screen_description } from './pager.js';
import { cansee } from './vision.js';
import { impossible_printer } from './pline.js';
import { finish_steps } from './source_steps.js';
import { BOULDER, ROCK } from './objects.js';
import { PM_LONG_WORM_TAIL } from './monsters.js';
import {
    cmap_symbol_byte,
    MAXPCHARS,
    S_arrow_trap,
    S_corr,
    S_bars,
    S_darkroom,
    S_engrcorr,
    S_engroom,
    S_hcdoor,
    S_hcdbridge,
    S_hodbridge,
    S_hodoor,
    S_litcorr,
    S_ice,
    S_air,
    S_cloud,
    S_lava,
    S_lavawall,
    S_ndoor,
    S_pool,
    S_room,
    S_stone,
    S_upstair,
    S_fountain,
    S_tree,
    S_trwall,
    S_vcdbridge,
    S_vcdoor,
    S_vodbridge,
    S_vodoor,
    S_water,
} from './symbols.js';
import { DEFAULT_PRIMARY_SYMBOLS, SYM_OFF_P } from './symbol_data.js';
import {
    clearTtyMessageWindow,
    ttyCustomPline,
    ttyPline,
} from './tty_message.js';
import { displayTtyMenuTextWindow } from './tty_menu.js';
import { Invocation_lev } from './dungeon.js';
import { cliparound, tty_create_nhwindow, tty_curs } from './wintty.js';
import { select_menu } from './windows.js';
import { NO_COLOR } from './terminal.js';
import { dungeon_at } from './dungeon_table.js';

// C ref: getpos.c dxdy_to_dist_descr() (557-590).  This is shared by the
// status window's held-by-monster line and the farlook helpers; keep the
// source owner here rather than duplicating the compass formatting in a
// caller.
export function dxdy_to_dist_descr(dx, dy, fulldir = true) {
    if (!dx && !dy) return 'here';
    const dir = xytodir(dx, dy);
    if (dir !== -1) return directionname(dir);
    const dirnames = [
        ['n', 'north'], ['s', 'south'], ['w', 'west'], ['e', 'east'],
    ];
    let result = '';
    if (dy) {
        const clipped = Math.min(Math.abs(dy), 9999);
        result += `${clipped}${dirnames[dy > 0 ? 1 : 0][fulldir ? 1 : 0]}`;
        if (dx) result += ',';
    }
    if (dx) {
        const clipped = Math.min(Math.abs(dx), 9999);
        result += `${clipped}${dirnames[dx > 0 ? 3 : 2][fulldir ? 1 : 0]}`;
    }
    return result;
}

export {
    LOOK_ONCE,
    LOOK_QUICK,
    LOOK_TRADITIONAL,
    LOOK_VERBOSE,
};

// C ref: getpos.c gloc_descr[][] and gloc_filtertxt[] (117-134). These are
// kept beside the help functions because the source uses the same indexed
// tables for every line in the popup.
const GLOC_DESCR = Object.freeze([
    ['any monsters', 'monster', 'next/previous monster', 'monsters'],
    ['any items', 'item', 'next/previous object', 'objects'],
    ['any doors', 'door', 'next/previous door or doorway',
        'doors or doorways'],
    ['any unexplored areas', 'unexplored area', 'unexplored location',
        'locations next to unexplored locations'],
    ['anything interesting', 'interesting thing', 'anything interesting',
        'anything interesting'],
    ['any valid locations', 'valid location', 'valid location',
        'valid locations'],
]);
const GLOC_FILTERTXT = Object.freeze([
    '', ' in view', ' in this area',
]);
const GETPOS_WHAT_IS_A_LOCATION = 'a monster, object or location';

function cursorAt(x, y, state) {
    // getpos.c calls curs(WIN_MAP, x, y); wintty.c owns the map offset,
    // clipping, window cursor bookkeeping, and terminal movement.
    const wt = state.wintty ?? (state.wintty = {});
    if (!Number.isInteger(wt.WIN_MAP) || !wt.wins?.[wt.WIN_MAP]) {
        wt.WIN_MAP = tty_create_nhwindow(NHW_MAP, state);
        wt.wins[wt.WIN_MAP].active = true;
    }
    tty_curs(wt.WIN_MAP, x, y, state);
}

// C getpos.c:getpos_getvalids_selection (102–115). The existing temporary
// selection is represented by coordinates; validity callbacks keep C order.
export async function getpos_getvalids_selection(valid, state = game) {
    if (typeof valid !== 'function') return [];
    const selected = [];
    for (let x = 1; x < COLNO; ++x)
        for (let y = 0; y < ROWNO; ++y)
            if (await valid(x, y, state)) selected.push({x, y});
    return selected;
}

// C getpos.c:getpos_sethilite (41–63). Callback mode is global per game,
// not local to one getpos loop. gw.wsettings owns C's map_frame_color.
export async function getpos_sethilite(gp_hilitef, gp_getvalidf, state = game) {
    const old_getvalid = state.getpos_getvalid ?? null;
    state.gw ??= {};
    state.gw.wsettings ??= {};
    const old_map_frame_color = state.gw.wsettings.map_frame_color ?? NO_COLOR;
    state.defaultHiliteState = state.iflags?.bgcolors ? 2 : 0;
    state.getpos_hilite_state ??= 0;
    if (gp_getvalidf !== old_getvalid)
        state.getpos_hilite_state = state.defaultHiliteState;
    const selected = await getpos_getvalids_selection(old_getvalid, state);
    state.getpos_hilitefunc = gp_hilitef;
    state.getpos_getvalid = gp_getvalidf;
    const valid = await getpos_getvalids_selection(gp_getvalidf, state);
    // C's mapxy_valid() calls getpos_getvalid when a cell is printed. The
    // callbacks are async here and a getpos prompt passes no game time, so
    // display.js map_framecolor() reads this set, taken when they change.
    state.getpos_valid_cells = new Set(valid.map(({ x, y }) => x * ROWNO + y));
    selected.push(...valid);
    state.gw.wsettings.map_frame_color = state.getpos_hilite_state === 2
        ? HI_ZAP : NO_COLOR;
    if (state.getpos_getvalid !== old_getvalid
        || state.gw.wsettings.map_frame_color !== old_map_frame_color) {
        // C selection_force_newsyms iterates the union in x-then-y order.
        const union = [...new Map(selected.map(({x,y})=>[x * ROWNO + y,{x,y}])).values()]
            .sort((a,b)=>a.x-b.x || a.y-b.y);
        let last = null;
        for (const {x,y} of union) {
            await newsym_async(x, y);
            const entry = glyph_buffer_at(x, y, state);
            if (entry) entry.gnew = 1; // display.c:newsym_force's dirty glyph.
            if (!last || y > last.y || (y === last.y && x > last.x)) last={x,y};
        }
        // Existing HUP cursor adapter: the recorder's map curs() is a no-op;
        // a forced redraw leaves its cursor after the last row-major glyph.
        // The handoff belongs to the installed chooser. C exit clears its
        // callbacks; its redraw must not move a later callback-free cursor.
        state.getpos_forced_map_cursor = gp_getvalidf ? last : null;
    }
}

function sign(value) {
    return value < 0 ? -1 : value > 0 ? 1 : 0;
}

// C ref: getpos.c getpos() (1126-1132). cmd_from_func() resolves the current
// bindings for the four cardinal movement handlers, while gc.Cmd.spkeys[]
// supplies the active traditional-pick key.
function unknownDirectionNote(state) {
    state.commandBindings ??= createCommandBindingModel(state);
    const directions = ['movewest', 'movesouth', 'movenorth', 'moveeast'];
    const keys = directions.map((command) => (
        keyForCommand(state.commandBindings, command)
    ));
    const pick = state.commandBindings.specialKeys?.['getpos.pick'] ?? 0;
    return `use '${visctrl(keys[0])}', '${visctrl(keys[1])}', `
        + `'${visctrl(keys[2])}', '${visctrl(keys[3])}' or '${visctrl(pick)}'`;
}

// C ref: getpos.c pick_chars_def[] (773-780, 830-836). The four bindings are
// read when getpos() starts, so configured keys take effect without changing
// the cursor loop. strchr() returns the first matching entry, which preserves
// C's traditional-pick precedence when two special keys share one byte.
const PICK_CHAR_RESULTS = Object.freeze([
    ['getpos.pick', LOOK_TRADITIONAL],
    ['getpos.pick.quick', LOOK_QUICK],
    ['getpos.pick.once', LOOK_ONCE],
    ['getpos.pick.verbose', LOOK_VERBOSE],
]);

function pickResultForKey(key, state) {
    state.commandBindings ??= createCommandBindingModel(state);
    for (const [command, result] of PICK_CHAR_RESULTS) {
        if (state.commandBindings.specialKeys?.[command] === key)
            return result;
    }
    return null;
}

// C ref: getpos.c mMoOdDxX_def[] (781-795). Keep the source order because
// each pair's index selects one GLOC_* family and its case controls forward
// versus reverse cycling.
const LOCATION_CYCLE_KEYS = Object.freeze([
    ['getpos.mon.next', GLOC_MONS, false],
    ['getpos.mon.prev', GLOC_MONS, true],
    ['getpos.obj.next', GLOC_OBJS, false],
    ['getpos.obj.prev', GLOC_OBJS, true],
    ['getpos.door.next', GLOC_DOOR, false],
    ['getpos.door.prev', GLOC_DOOR, true],
    ['getpos.unexplored.next', GLOC_EXPLORE, false],
    ['getpos.unexplored.prev', GLOC_EXPLORE, true],
    ['getpos.all.next', GLOC_INTERESTING, false],
    ['getpos.all.prev', GLOC_INTERESTING, true],
    ['getpos.valid.next', GLOC_VALID, false],
    ['getpos.valid.prev', GLOC_VALID, true],
]);

function locationCycleForKey(key, state) {
    state.commandBindings ??= createCommandBindingModel(state);
    for (let index = 0; index < LOCATION_CYCLE_KEYS.length; ++index) {
        const [name, gloc, reverse] = LOCATION_CYCLE_KEYS[index];
        if (state.commandBindings.specialKeys?.[name] === key)
            return { index, gloc, reverse };
    }
    return null;
}

function getposCommandText(command, state) {
    state.commandBindings ??= createCommandBindingModel(state);
    return visctrl(keyForCommand(state.commandBindings, command));
}

function getposSpecialKeyText(name, state) {
    state.commandBindings ??= createCommandBindingModel(state);
    return visctrl(state.commandBindings.specialKeys?.[name] ?? 0);
}

// C ref: getpos.c getpos_help_keyxhelp() (137-161). The explore wording and
// menu-specific filter shortening are source-ordered because they affect the
// popup's line wrapping and therefore its terminal geometry.
function getpos_help_keyxhelp(tmpwin, k1, k2, gloc, state = game) {
    let moveCursorTo = 'move the cursor to ';
    let filterText = GLOC_FILTERTXT[state.iflags?.getloc_filter] ?? '';
    if (gloc === GLOC_EXPLORE) {
        moveCursorTo = 'move the cursor next to an ';
        if (state.iflags?.getloc_usemenu)
            filterText = filterText.replace('this area', 'area');
    }
    const useMenu = Boolean(state.iflags?.getloc_usemenu);
    const description = GLOC_DESCR[gloc]?.[2 + Number(useMenu)] ?? '';
    const line = `Use '${k1}'/'${k2}' to ${useMenu ? 'get a menu of '
        : moveCursorTo}${description}${filterText}.`;
    tmpwin.push(line);
}

// C ref: getpos.c getpos_refresh() (750-766). The JavaScript TTY menu helper
// restores a partial popup at dismissal; docrt_flags(docrtRefresh) then
// resends the current glyph buffer through redraw_map() rather than
// regenerating the map, so a cell whose buffered glyph differs from a fresh
// regeneration (such as the trap #wizmap paints over a blind hero) keeps it.
async function getpos_refresh(state = game) {
    // docrt() owns the module-level game, which is the production state passed
    // through cmd.js. The state parameter keeps this helper's source-shaped
    // caller signature explicit for focused getpos tests.
    if (state !== game)
        throw new Error('getpos_refresh requires the module-level game');
    if (state.getpos_hilitefunc && state.getpos_hilite_state === 1) {
        await state.getpos_hilitefunc(false, state);
        state.getpos_hilite_state = state.defaultHiliteState;
    }
    await docrt({ refreshOnly: true });
    if (state.getpos_hilitefunc && state.getpos_hilite_state === 2)
        await getpos_sethilite(state.getpos_hilitefunc, state.getpos_getvalid, state);
}

// C ref: getpos.c getpos_help() (165-307). NHW_MENU text consumes the next
// Space, Return, or Escape through dmore(), then getpos_refresh() is called by
// getpos() so the targeting cursor and map remain visible.
async function getpos_help(force, goal, state = game) {
    const fastMoveMode = ['8 units at a time', 'skipping same glyphs'];
    const terrainmode = state.iflags?.terrainmode ?? 0;
    const lines = [];

    lines.push(
        `Use '${getposCommandText('movewest', state)}', `
        + `'${getposCommandText('movesouth', state)}', `
        + `'${getposCommandText('movenorth', state)}', `
        + `'${getposCommandText('moveeast', state)}' to move the cursor to `
        + `${goal}.`,
    );
    lines.push(
        `Use '${getposCommandText('runwest', state)}', `
        + `'${getposCommandText('runsouth', state)}', `
        + `'${getposCommandText('runnorth', state)}', `
        + `'${getposCommandText('runeast', state)}' to fast-move the cursor, `
        + `${fastMoveMode[Number(Boolean(state.iflags?.getloc_moveskip))]}.`,
    );
    lines.push(
        `(or prefix normal move with '${getposCommandText('run', state)}' `
        + `or '${getposCommandText('rush', state)}' to fast-move)`,
    );
    lines.push("Or enter a background symbol (ex. '<').");
    lines.push(
        `Use '${getposSpecialKeyText('getpos.self', state)}' to move the cursor `
        + 'on yourself.',
    );

    if (!terrainmode || (terrainmode & TER_MON) !== 0) {
        getpos_help_keyxhelp(
            lines,
            getposSpecialKeyText('getpos.mon.next', state),
            getposSpecialKeyText('getpos.mon.prev', state),
            GLOC_MONS,
            state,
        );
    }
    // C ref: getpos.c 204-205 `goto skip_non_mons`.  The label is inside the
    // `if (!iflags.terrainmode)` block below, so a monster goal leaves out
    // every line from the object keys through the autodescribe key, the
    // fast-move, menu, filter and valid-location lines included, and then
    // prints the pick lines whatever terrainmode holds.
    const skipNonMons = goal === 'a monster';
    if (!skipNonMons
        && (!terrainmode || (terrainmode & TER_OBJ) !== 0)) {
        getpos_help_keyxhelp(
            lines,
            getposSpecialKeyText('getpos.obj.next', state),
            getposSpecialKeyText('getpos.obj.prev', state),
            GLOC_OBJS,
            state,
        );
    }
    if (!skipNonMons
        && (!terrainmode || (terrainmode & TER_MAP) !== 0)) {
        getpos_help_keyxhelp(
            lines,
            getposSpecialKeyText('getpos.door.next', state),
            getposSpecialKeyText('getpos.door.prev', state),
            GLOC_DOOR,
            state,
        );
        getpos_help_keyxhelp(
            lines,
            getposSpecialKeyText('getpos.unexplored.next', state),
            getposSpecialKeyText('getpos.unexplored.prev', state),
            GLOC_EXPLORE,
            state,
        );
        getpos_help_keyxhelp(
            lines,
            getposSpecialKeyText('getpos.all.next', state),
            getposSpecialKeyText('getpos.all.prev', state),
            GLOC_INTERESTING,
            state,
        );
    }
    if (!skipNonMons) {
        lines.push(
            `Use '${getposSpecialKeyText('getpos.moveskip', state)}' to change `
            + `fast-move mode to ${fastMoveMode[Number(!Boolean(
                state.iflags?.getloc_moveskip,
            ))]}.`,
        );
        if (!terrainmode || (terrainmode & TER_DETECT) === 0) {
            lines.push(
                `Use '${getposSpecialKeyText('getpos.menu', state)}' to toggle menu `
                + 'listing for possible targets.',
            );
            lines.push(
                `Use '${getposSpecialKeyText('getpos.filter', state)}' to change the `
                + 'mode of limiting possible targets.',
            );
        }
    }
    if (skipNonMons || !terrainmode) {
        if (!skipNonMons) {
            if (state.getpos_getvalid) {
                lines.push(
                    `Use '${getposSpecialKeyText('getpos.valid.next', state)}' or `
                    + `'${getposSpecialKeyText('getpos.valid.prev', state)}' to move `
                    + 'to valid locations.',
                );
            }
            if (state.getpos_hilitefunc) {
                lines.push(
                    `Use '${getposSpecialKeyText('getpos.valid', state)}' to `
                    + 'toggle marking of valid locations.',
                );
            }
            lines.push(
                `Use '${getposSpecialKeyText('getpos.autodescribe', state)}' to `
                + 'toggle automatic description.',
            );
        }
        // C compares this pointer with pager.c's static string, so use the
        // same value for the JavaScript pager caller.
        const doingWhatIs = goal === GETPOS_WHAT_IS_A_LOCATION;
        const pick = doingWhatIs
            ? `'${getposSpecialKeyText('getpos.pick', state)}' or `
                + `'${getposSpecialKeyText('getpos.pick.quick', state)}' or `
                + `'${getposSpecialKeyText('getpos.pick.once', state)}' or `
                + `'${getposSpecialKeyText('getpos.pick.verbose', state)}'`
            : `'${getposSpecialKeyText('getpos.pick', state)}'`;
        lines.push(`Type a ${pick} when you are at the right place.`);
        if (doingWhatIs) {
            lines.push(
                `  '${getposSpecialKeyText('getpos.pick.verbose', state)}' `
                + 'describe current spot, show \'more info\', move to '
                + 'another spot.',
            );
            lines.push(
                `  '${getposSpecialKeyText('getpos.pick', state)}' describe `
                + `current spot,${state.flags?.help && !force
                    ? " prompt if 'more info'," : ''} move to another spot;`,
            );
            lines.push(
                `  '${getposSpecialKeyText('getpos.pick.quick', state)}' `
                + 'describe current spot, move to another spot;',
            );
            lines.push(
                `  '${getposSpecialKeyText('getpos.pick.once', state)}' `
                + 'describe current spot, stop looking at things;',
            );
        }
    }
    if (!force) lines.push("Type Space or Escape when you're done.");
    lines.push('');
    await displayTtyMenuTextWindow(state, lines);
}

// C ref: getpos.c truncate_to_map() (729-748). JavaScript returns the two
// pointer results as one coordinate while preserving C's update order.
export function truncate_to_map(cx, cy, dx, dy) {
    if (cx + dx < 1) {
        dy -= sign(dy) * (1 - (cx + dx));
        dx = 1 - cx;
    } else if (cx + dx > COLNO - 1) {
        dy += sign(dy) * ((COLNO - 1) - (cx + dx));
        dx = (COLNO - 1) - cx;
    }
    if (cy + dy < 0) {
        dx -= sign(dx) * (0 - (cy + dy));
        dy = -cy;
    } else if (cy + dy > ROWNO - 1) {
        dx += sign(dx) * ((ROWNO - 1) - (cy + dy));
        dy = (ROWNO - 1) - cy;
    }
    return { x: cx + dx, y: cy + dy };
}

// C ref: getpos.c auto_describe() (640-662). getpos() calls it as the
// cursor moves, and cmd.c doclicklook() for a #herecmdmenu or #therecmdmenu
// "Look at map symbol".
// custompline(SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U) replaces
// the top line through tty_putstr()'s show_topl() arm, rather than sharing
// it with an earlier message or stopping for --More-- after one.
//
// C evaluates both validity checks as custompline() arguments, after
// do_screen_description(), and custompline() reads firstmatch only then. When
// firstmatch is pager.c's static look_buf, a glyph-update notice inside
// is_valid_travelpt() (findtravelpath()'s trav_debug tmp_at() redraw) runs
// do_screen_description() again and rewrites it. state.lookBufHolder receives
// those rewrites while the checks run. The order of the two checks is
// unspecified in C; it cannot show, because getpos_getvalid is null in the
// travel command's getpos and every getvalid callback is free of effects.
export async function auto_describe(cx, cy, state = game) {
    const description = do_screen_description(
        { x: cx, y: cy }, true, 0, state,
    );
    if (description.found) {
        const coordinate = coord_desc(cx, cy, state);
        if (description.usesLookBuffer) state.lookBufHolder = description;
        let invalidTarget, noTravelPath;
        try {
            invalidTarget = state.iflags?.autodescribe
                && state.getpos_getvalid
                && !await state.getpos_getvalid(cx, cy, state);
            noTravelPath = state.iflags?.getloc_travelmode
                && !await is_valid_travelpt(cx, cy, state);
        } finally {
            delete state.lookBufHolder;
        }
        await ttyCustomPline(
            description.firstmatch
            + (coordinate ? ` ${coordinate}` : '')
            + (invalidTarget ? ' (invalid target)' : '')
            + (noTravelPath ? ' (no travel path)' : ''),
            SUPPRESS_HISTORY | OVERRIDE_MSGTYPE | NO_CURS_ON_U,
            state,
        );
        cursorAt(cx, cy, state);
        await flush_screen(0);
    }
}

// C ref: getpos.c known_vibrating_square_at() (422-431). A genuine
// vibrating square is discoverable by '~' only at the invocation position;
// this excludes wizard-created fake vibrating traps that cannot occur in a
// normal invocation-level map.
export function known_vibrating_square_at(x, y, state) {
    if (!state.u?.uz || !dungeon_at(state.u.uz.dnum, state)) return false;
    if (!Invocation_lev(state.u?.uz, state)
        || state.inv_pos?.x !== x || state.inv_pos?.y !== y) {
        return false;
    }
    return (state.level?.traps ?? []).some((trap) => (
        trap.tx === x && trap.ty === y
        && trap.ttyp === VIBRATING_SQUARE
        && trap.tseen
    ));
}

// C ref: getpos.c cmp_coord_distu() (312-330). qsort() uses the hero's
// current square as the primary key, then source y/x order as tie breakers.
// The helper is pure; callers pass the state explicitly.
export function cmp_coord_distu(a, b, state = game) {
    const distance = (coord) => Math.max(
        Math.abs((state.u?.ux ?? 0) - coord.x),
        Math.abs((state.u?.uy ?? 0) - coord.y),
    );
    const first = distance(a);
    const second = distance(b);
    if (first === second)
        return a.y !== b.y ? a.y - b.y : a.x - b.x;
    return first - second;
}

// C ref: getpos.c gloc_filter_classify_glyph() (343-360). This classifies
// the terrain family used by the same-area flood fill; matching families are
// traversable even when their exact glyph differs by wall angle or lighting.
export function gloc_filter_classify_glyph(glyph) {
    if (!glyph_is_cmap(glyph)) return 0;
    const sym = glyph_to_cmap(glyph);
    if ((sym >= S_room && sym <= S_darkroom)
        || (sym >= S_upstair && sym <= S_fountain)) return 1;
    if (sym >= S_stone && sym <= S_trwall || sym === S_tree) return 2;
    if (sym >= S_corr && sym <= S_litcorr) return 3;
    if (sym === S_pool || sym === S_water) return 4;
    if (sym === S_lava || sym === S_lavawall) return 5;
    return 0;
}

// C ref: getpos.c gloc_filter_floodfill_matcharea() (363-379). The
// selection callback reads remembered terrain and seen state, not the
// transient displayed glyph. `filterMap` is the JS selection equivalent.
export function gloc_filter_floodfill_matcharea(x, y, state = game) {
    if (!isok(x, y)) return false;
    const location = state.level?.at(x, y);
    if (!location?.seenv) return false;
    const glyph = back_to_glyph(x, y, state);
    // C's gg.gloc_filter_floodfill_match_glyph is temporary state shared by
    // selection_floodfill's callback. Keep the same lifetime under gg rather
    // than making a second permanent filter object.
    const matchGlyph = state.gg?.gloc_filter_floodfill_match_glyph;
    return glyph === matchGlyph
        || gloc_filter_classify_glyph(glyph)
            === gloc_filter_classify_glyph(matchGlyph);
}

// C ref: getpos.c gloc_filter_floodfill() (382-390). selection_floodfill()
// uses cardinal neighbors when diagonals is FALSE.
export function gloc_filter_floodfill(x, y, state = game) {
    state.gg ??= {};
    // C's selection_floodfill() always records its valid starting point;
    // matcharea is consulted only for the cardinal neighbors it enqueues.
    state.gg.gloc_filter_map ??= new Set();
    state.gg.gloc_filter_floodfill_match_glyph = back_to_glyph(x, y, state);
    const queue = [{ x, y }];
    const seen = new Set();
    while (queue.length) {
        const point = queue.shift();
        const key = `${point.x},${point.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!isok(point.x, point.y))
            continue;
        const isStart = point.x === x && point.y === y;
        if (isStart || gloc_filter_floodfill_matcharea(point.x, point.y, state)) {
            state.gg.gloc_filter_map.add(key);
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]])
                queue.push({ x: point.x + dx, y: point.y + dy });
        }
    }
}

// C ref: getpos.c gloc_filter_init() (393-414). Area filtering starts on the
// side of a doorway indicated by the hero's direction; a doorway without a
// direction leaves the allocated selection empty, exactly as C does.
export function gloc_filter_init(state = game) {
    state.gg ??= {};
    if (state.iflags?.getloc_filter !== GFILTER_AREA) return;
    // C reuses an existing selection object and leaves all filter state
    // untouched for non-area filters.  In particular, init does not own the
    // match glyph; gloc_filter_floodfill replaces it when it actually runs.
    state.gg.gloc_filter_map ??= new Set();
    const here = state.level?.at(state.u?.ux, state.u?.uy);
    if (here && IS_DOOR(here.typ)) {
        const dx = state.u?.dx ?? 0;
        const dy = state.u?.dy ?? 0;
        if (dx || dy) {
            const x = state.u.ux + dx;
            const y = state.u.uy + dy;
            if (isok(x, y)) gloc_filter_floodfill(x, y, state);
        }
    } else if (isok(state.u?.ux, state.u?.uy)) {
        gloc_filter_floodfill(state.u.ux, state.u.uy, state);
    }
}

// C ref: getpos.c gloc_filter_done() (417-425). The selection map is
// temporary for one gather operation; C deliberately leaves the flood-fill
// match glyph alone because it is separate gg state.
export function gloc_filter_done(state = game) {
    if (state.gg?.gloc_filter_map) {
        // C selection_free(..., TRUE) releases the temporary selection after
        // every gather pass; dropping the JS Set mirrors that lifetime.
        state.gg.gloc_filter_map = null;
    }
}

function sameArea(x, y, state) {
    return state.gg?.gloc_filter_map?.has(`${x},${y}`) ?? false;
}

// C ref: getpos.c gather_locs_interesting() (438-508), GLOC_INTERESTING.
// Keep the interest filter beside the getpos owner: callers must inspect the
// stored glyph without naming terrain, since waterbody_name() can consume
// display RNG while a square is only being considered for description.
export function gather_locs_interesting(
    x, y, gloc = GLOC_INTERESTING, state = game,
) {
    if (state.iflags?.getloc_filter === GFILTER_VIEW && !cansee(x, y, state))
        return false;
    if (state.iflags?.getloc_filter === GFILTER_AREA
        && !sameArea(x, y, state)
        && !sameArea(x - 1, y, state)
        && !sameArea(x, y - 1, state)
        && !sameArea(x + 1, y, state)
        && !sameArea(x, y + 1, state)) return false;

    const glyph = glyph_at(x, y, state);
    const sym = glyph_is_cmap(glyph) ? glyph_to_cmap(glyph) : -1;
    const isDoor = [
        S_ndoor, S_vodoor, S_hodoor, S_vcdoor, S_hcdoor,
        S_vodbridge, S_hodbridge, S_vcdbridge, S_hcdbridge,
    ].includes(sym);
    if (gloc === GLOC_MONS) {
        const normalMaleTail = GLYPH_MON_MALE_OFF + PM_LONG_WORM_TAIL;
        const normalFemaleTail = GLYPH_MON_FEM_OFF + PM_LONG_WORM_TAIL;
        return glyph_is_monster(glyph)
            && glyph !== normalMaleTail && glyph !== normalFemaleTail;
    }
    if (gloc === GLOC_OBJS) {
        // C compares the whole glyph with objnum_to_glyph(), so only a lone
        // boulder or rock is skipped; one drawn as the top of a pile uses the
        // piletop glyph range and remains a target.
        return glyph_is_object(glyph)
            && glyph !== objnum_to_glyph(BOULDER)
            && glyph !== objnum_to_glyph(ROCK);
    }
    if (gloc === GLOC_DOOR) return isDoor;
    if (gloc === GLOC_EXPLORE) {
        if (!glyph_is_cmap(glyph) || glyph === GLYPH_NOTHING_OFF)
            return false;
        if (!(isDoor
            || (sym >= S_room && sym <= S_darkroom)
            || (sym >= S_corr && sym <= S_litcorr))) return false;
        // C's IS_UNEXPLORED_LOC() reads the remembered levl[x][y].glyph,
        // not the displayed glyph_at(): a monster sensed on a never-seen
        // square (infravision, telepathy, warning) still leaves it
        // unexplored.
        return [
            [x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1],
        ].some(([nx, ny]) => {
            if (!isok(nx, ny)) return false;
            const neighbor = state.level?.at(nx, ny);
            return (neighbor?.remembered_glyph?.glyph ?? GLYPH_UNEXPLORED_OFF)
                    === GLYPH_UNEXPLORED_OFF
                && !neighbor?.seenv;
        });
    }
    if (gloc === GLOC_VALID && state.getpos_getvalid)
        return state.getpos_getvalid(x, y, state);
    if (gloc !== GLOC_INTERESTING && gloc !== GLOC_VALID) return false;
    const excluded = glyph_is_cmap(glyph)
        && (
            (sym >= S_stone && sym <= S_trwall)
            || [
                S_tree, S_bars, S_ice, S_air, S_cloud, S_lava, S_lavawall,
                S_water, S_pool, S_ndoor, S_room, S_darkroom, S_corr, S_litcorr,
            ].includes(sym)
        );
    return isDoor
        || ((!excluded && glyph !== GLYPH_NOTHING_OFF
            && glyph !== GLYPH_UNEXPLORED_OFF)
        || known_vibrating_square_at(x, y, state));
}

// C ref: getpos.c gather_locs() (513-553). The two-pass allocation is
// preserved as a count pass followed by a fill pass; qsort's comparator is
// the source-owned cmp_coord_distu above. The valid-position callback is
// asynchronous in the JS jump owner, so this helper is async while all
// ordinary filters retain their synchronous source contract.
export async function gather_locs(gloc, state = game) {
    gloc_filter_init(state);
    try {
        let count = 0;
        for (let x = 1; x < COLNO; ++x) {
            for (let y = 0; y < ROWNO; ++y) {
                const matchesHero = x === state.u?.ux && y === state.u?.uy;
                const interesting = matchesHero ? false
                    : await gather_locs_interesting(x, y, gloc, state);
                if (matchesHero || interesting) ++count;
            }
        }
        const locations = new Array(count);
        let index = 0;
        for (let x = 1; x < COLNO; ++x) {
            for (let y = 0; y < ROWNO; ++y) {
                const matchesHero = x === state.u?.ux && y === state.u?.uy;
                const interesting = matchesHero ? false
                    : await gather_locs_interesting(x, y, gloc, state);
                if (matchesHero || interesting)
                    locations[index++] = { x, y };
            }
        }
        locations.sort((a, b) => cmp_coord_distu(a, b, state));
        return locations;
    } finally {
        gloc_filter_done(state);
    }
}

// C ref: getpos.c coord_desc() (595-645).  getpos_menu() is a return-valued
// caller of this formatter, so keep the coordinate modes beside its owner
// instead of silently dropping configured map/screen coordinates.
export function coord_desc(
    x, y, state, mode = state.iflags?.getpos_coords,
) {
    if (mode === GPCOORDS_COMPASS || mode === GPCOORDS_COMFULL) {
        const full = mode === GPCOORDS_COMFULL;
        return `(${dxdy_to_dist_descr(
            x - (state.u?.ux ?? 0), y - (state.u?.uy ?? 0), full,
        )})`;
    }
    if (mode === GPCOORDS_MAP) return `<${x},${y}>`;
    if (mode === GPCOORDS_SCREEN)
        return `[${String(y + 2).padStart(2, '0')},${String(x).padStart(2, '0')}]`;
    return '';
}

// C ref: getpos.c getpos_menu() (665-725).  The menu is a real
// return-valued dependency of getpos(): a cancelled menu leaves the cursor
// untouched, while a selected item writes its coordinate through ccp.
export async function getpos_menu(ccp, gloc, state = game) {
    const locations = await gather_locs(gloc, state);
    if (locations.length < 2) {
        await ttyPline(
            `You cannot ${state.iflags?.getloc_filter === GFILTER_VIEW
                ? 'see' : 'detect'} ${GLOC_DESCR[gloc]?.[0] ?? 'that'}.`,
            state,
        );
        return false;
    }

    const items = [];
    for (let index = 1; index < locations.length; ++index) {
        const point = locations[index];
        const description = do_screen_description(point, true, 0, state);
        if (!description.found) continue;
        const coordinate = coord_desc(point.x, point.y, state);
        items.push({
            label: `${description.firstmatch ?? 'unknown'}${coordinate
                ? ` ${coordinate}` : ''}`,
            value: index,
        });
    }

    const filter = GLOC_FILTERTXT[state.iflags?.getloc_filter] ?? '';
    const travel = state.iflags?.getloc_travelmode
        ? ' for travel destination' : '';
    const selected = await select_menu(state, {
        title: `Pick ${an(GLOC_DESCR[gloc]?.[1] ?? 'location')}${filter}${travel}`,
        items,
        how: PICK_ONE,
        cancelValue: null,
    });
    if (selected === null || selected === undefined) return false;
    const point = locations[Number(selected)];
    if (!point) return false;
    ccp.x = point.x;
    ccp.y = point.y;
    return true;
}

// C ref: getpos.c getpos() feature-symbol matching (1039-1064). C builds a
// one-based matching[] table from both the compiled defsym and active
// showsym bytes, excluding walls, rooms, corridors, and doors. The table also
// gives '^' the complete trap family and an engraving symbol both engraving
// families.
//
// `key` is the byte getpos() read. C holds it in `int c` after
// readchar_poskey() returned it as a `char` (cmd.c:5288-5296, narrowed by
// readchar_core()'s `return (char) sym`, cmd.c:5271), and char is signed in
// the reference build, so a byte above 0x7F is negative there. defsyms[].sym
// is a uchar (sym.h:53) and gs.showsyms[] holds nhsym values 0-255
// (decl.h:861), both promoted to a non-negative int: such a key matches no
// symbol, even one whose DECgraphics or IBMgraphics byte it equals.
function featureSymbolMatches(key, state) {
    const c = signed_char(key);
    const matching = Array(MAXPCHARS).fill(0);
    let count = 0;
    let sidx;
    for (sidx = 0; sidx < MAXPCHARS; ++sidx) {
        if ((sidx >= S_stone && sidx <= S_trwall)
            || (sidx >= S_room && sidx <= S_darkroom)
            || (sidx >= S_corr && sidx <= S_litcorr)
            || (sidx >= S_vodoor && sidx <= S_hcdoor)
            || sidx === S_ndoor) {
            continue;
        }
        const compiled = DEFAULT_PRIMARY_SYMBOLS[SYM_OFF_P + sidx];
        const active = cmap_symbol_byte(sidx, state);
        const trapMatch = key === '^'.charCodeAt(0)
            && sidx >= S_arrow_trap
            && sidx < S_arrow_trap + MAXTCHARS;
        const engravingMatch = c === cmap_symbol_byte(S_engroom, state)
            && (sidx === S_engroom || sidx === S_engrcorr);
        if (c === compiled || c === active || trapMatch || engravingMatch)
            matching[sidx] = ++count;
    }
    return { matching, count, sidx };
}

function matchingCmapGlyph(glyph, matching) {
    return glyph_is_cmap(glyph)
        && matching[glyph_to_cmap(glyph)];
}

// C ref: getpos.c getpos() feature-symbol scan (1066-1116). The scan uses
// current presentation, remembered glyph, a genuine vibrating square, and
// seen terrain in that order, with a lower-right pass followed by an
// upper-left pass. A step generator (js/source_steps.js): back_to_glyph()
// can print wall_angle()'s impossible().
function* findTerrainFeature_steps(key, cx, cy, state) {
    const map = state.level;
    if (!map) return null;
    const { matching, count, sidx } = featureSymbolMatches(key, state);
    if (!count) return { found: false, matching: false, sidx };

    let tx;
    let ty;
    for (let pass = 0; pass <= 1; ++pass) {
        const loY = pass === 0 ? cy : 0;
        const hiY = pass === 0 ? ROWNO - 1 : cy;
        for (ty = loY; ty <= hiY; ++ty) {
            const loX = pass === 0 && ty === loY ? cx + 1 : 1;
            const hiX = pass === 1 && ty === hiY ? cx : COLNO - 1;
            for (tx = loX; tx <= hiX; ++tx) {
                const location = map.at(tx, ty);
                if (!location) continue;
                if (matchingCmapGlyph(glyph_at(tx, ty, state), matching))
                    return { found: true, x: tx, y: ty, tx, ty, sidx };
                if (state.level.flags?.hero_memory
                    && !state.iflags?.terrainmode
                    && matchingCmapGlyph(
                        location.remembered_glyph?.glyph, matching,
                    ))
                    return { found: true, x: tx, y: ty, tx, ty, sidx };
                if (key === '~'.charCodeAt(0)
                    && known_vibrating_square_at(tx, ty, state))
                    return { found: true, x: tx, y: ty, tx, ty, sidx };
                if (location.seenv
                    && matchingCmapGlyph(
                        yield* back_to_glyph_steps(tx, ty, state), matching))
                    return { found: true, x: tx, y: ty, tx, ty, sidx };
            }
        }
    }
    // getpos.c reuses the mouse out-parameters as these loop variables.
    // After a full unsuccessful scan, the terminating increments leave tx
    // and ty just beyond the last scanned coordinate.
    return { found: false, matching: true, tx, ty, sidx };
}

export async function getpos(ccp, force, goal, state = game) {
    // C ref: force=TRUE keeps the loop running on unrecognized keys
    // instead of exiting. For valid session input the behavior is identical.
    const savedDirection = {
        dx: state.u.dx,
        dy: state.u.dy,
        dz: state.u.dz,
    };
    // C getpos() accepts a queued direction before setting up the interactive
    // cursor loop. Other queued command types clear the canned queue and
    // return the Escape result.
    if (!state.in_doagain) {
        const queued = cmdq_pop(state);
        if (queued) {
            if (queued.typ === CMDQ_DIR && !queued.dz) {
                ccp.x = state.u.ux + queued.dx;
                ccp.y = state.u.uy + queued.dy;
                return 0;
            }
            cmdq_clear(CQ_CANNED, state);
            return -1;
        }
    }
    const target = goal ?? 'desired location';
    let cx = ccp.x;
    let cy = ccp.y;
    // C callers install the selection before entering getpos. A tip or
    // verbose pline consumes its dirty glyphs in the same source order.
    const forcedMapCursor = state.getpos_forced_map_cursor;
    state.getpos_forced_map_cursor = null;
    let showGoalMessage = await handle_tip(TIP_GETPOS, state);
    let messageGiven = true;
    // Build the active special-key table before reading input, matching C's
    // pick_chars derivation immediately before the prompt starts.
    state.commandBindings ??= createCommandBindingModel(state);
    // C keeps one lazily allocated coordinate array and index per GLOC family
    // for the duration of this getpos() invocation.
    const garr = Array(NUM_GLOCS).fill(null);
    const gidx = Array(NUM_GLOCS).fill(0);
    // getpos.c initializes tx/ty once before its loop. readchar_poskey and
    // the terrain-symbol scan mutate these same out-parameters across input
    // iterations; queued keys and non-mouse events leave them untouched.
    const tx = { value: state.u.ux };
    const ty = { value: state.u.uy };
    const sidx = { value: 0 };

    if (state.flags.verbose) {
        const helpKey = state.commandBindings.specialKeys?.['getpos.help'] ?? 0;
        await ttyPline(
            `(For instructions type a '${visctrl(helpKey)}')`, state,
        );
    }

    state.gg ??= {};
    state.gg.getposx = cx;
    state.gg.getposy = cy;
    await cliparound(cx, cy, state); // CLIPPING
    cursorAt(cx, cy, state);
    await flush_screen(0);
    // A tip or verbose-help pline after the caller dirtied valid positions
    // flushes with cursor_on_u and replaces the HUP port's cursor left by the
    // map redraw. Without either message, retain that redraw's final glyph
    // cursor, as C's no-op hup_curs() does.
    if (forcedMapCursor && !showGoalMessage && !state.flags.verbose)
        cursorAt(forcedMapCursor.x + 1, forcedMapCursor.y, state);
    lock_mouse_buttons(true, state);

    let result = LOOK_TRADITIONAL;
    try {
        for (;;) {
            let rushrun = false;
            if (showGoalMessage) {
                await ttyPline(`Move cursor to ${target}:`, state);
                cursorAt(cx, cy, state);
                await flush_screen(0);
                showGoalMessage = false;
            } else if (state.iflags?.autodescribe && !messageGiven) {
                // C getpos.c checks msg_given at the top of the loop, before
                // reading the next key.  In particular, an ignored key while
                // force=true leaves the cursor in place and lets this pass
                // describe that starting square before the next input.
                await auto_describe(cx, cy, state);
            }

            const queued = cmdq_pop(state);
            let key;
            if (queued) {
                if (queued.typ === CMDQ_KEY) {
                    key = queued.key;
                } else {
                    cmdq_clear(CQ_CANNED, state);
                    result = -1;
                    break;
                }
            } else {
                key = await readchar_poskey(tx, ty, sidx, state);
                if (state.iflags?.remember_getpos && !state.in_doagain)
                    cmdq_add_key(CQ_REPEAT, key, state);
            }
            key &= 0xFF;
            if (state.iflags?.autodescribe)
                messageGiven = false;

            if (key === 0x1B) {
                cx = cy = -10;
                messageGiven = true;
                result = -1;
                break;
            }
            const runKey = keyForCommand(state.commandBindings, 'run');
            const rushKey = keyForCommand(state.commandBindings, 'rush');
            if (key === runKey || key === rushKey) {
                key = (await readchar_poskey(tx, ty, sidx, state)) & 0xFF;
                rushrun = true;
            }
            if (key === 0) {
                if (!isok(tx.value, ty.value)) continue;
                cx = tx.value;
                cy = ty.value;
                break;
            }
            const pickResult = pickResultForKey(key, state);
            if (pickResult !== null) {
                ccp.x = cx;
                ccp.y = cy;
                result = pickResult;
                break;
            }
            let moved = null;
            let fastMove = false;
            if (movecmd(key, MV_WALK, state)) {
                if (rushrun) fastMove = true;
                else moved = truncate_to_map(cx, cy, state.u.dx, state.u.dy);
            } else if (movecmd(key, MV_RUSH, state)
                || movecmd(key, MV_RUN, state)) {
                fastMove = true;
            }
            if (fastMove) {
                let dx;
                let dy;
                if (state.iflags?.getloc_moveskip) {
                    const glyph = glyph_at(cx, cy, state);
                    dx = state.u.dx;
                    dy = state.u.dy;
                    while (isok(cx + dx, cy + dy)
                        && glyph === glyph_at(cx + dx, cy + dy, state)
                        && isok(cx + dx + state.u.dx, cy + dy + state.u.dy)
                        && glyph === glyph_at(
                            cx + dx + state.u.dx,
                            cy + dy + state.u.dy,
                            state,
                        )) {
                        dx += state.u.dx;
                        dy += state.u.dy;
                    }
                } else {
                    dx = 8 * state.u.dx;
                    dy = 8 * state.u.dy;
                }
                moved = truncate_to_map(cx, cy, dx, dy);
            }
            if (moved) {
                cx = moved.x;
                cy = moved.y;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            // C ref: getpos.c getpos() help/redraw branch (945-954). A help
            // window is dismissed before getpos_refresh() repaints the map;
            // both paths then restore the targeting prompt and cursor.
            const helpKey = state.commandBindings.specialKeys?.['getpos.help'];
            if (key === helpKey || redraw_cmd(key, state)) {
                if (key === helpKey)
                    await getpos_help(force, target, state);
                await getpos_refresh(state);
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                showGoalMessage = true;
                await flush_screen(0);
                continue;
            }
            const hiliteKey = state.commandBindings.specialKeys?.['getpos.valid'];
            // C ref: getpos.c getpos(), NHKF_GETPOS_SHOWVALID branch. The
            // key always keeps targeting and restores the goal prompt; the
            // callback only controls the optional valid-square highlights.
            if (key === hiliteKey) {
                if (state.getpos_hilitefunc) {
                    // C getpos_toggle_hilite_state: finish the old symbol
                    // overlay, change mode, then publish through the setter.
                    if (state.getpos_hilite_state === 1)
                        await state.getpos_hilitefunc(false, state);
                    state.getpos_hilite_state = ((state.getpos_hilite_state ?? 0) + 1)
                        % (state.iflags?.bgcolors ? 3 : 2);
                    await getpos_sethilite(state.getpos_hilitefunc,
                        state.getpos_getvalid, state);
                    if (state.getpos_hilite_state === 1)
                        await state.getpos_hilitefunc(true, state);
                }
                showGoalMessage = true;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            const autodescribeKey = state.commandBindings.specialKeys?.[
                'getpos.autodescribe'
            ];
            if (key === autodescribeKey) {
                state.iflags.autodescribe = !state.iflags.autodescribe;
                await ttyPline(
                    `Automatic description ${state.flags.verbose
                        ? 'of features under cursor ' : ''}is ${state.iflags.autodescribe
                        ? 'on' : 'off'}.`,
                    state,
                );
                if (!state.iflags.autodescribe)
                    showGoalMessage = true;
                messageGiven = true;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            const filterKey = state.commandBindings.specialKeys?.['getpos.filter'];
            if (key === filterKey) {
                const viewFilters = [
                    'Not limiting targets',
                    'Limiting targets to those in sight',
                    'Limiting targets to those in same area',
                ];
                state.iflags.getloc_filter = ((state.iflags.getloc_filter ?? 0) + 1)
                    % NUM_GFILTER;
                garr.fill(null);
                gidx.fill(0);
                await ttyPline(
                    `${viewFilters[state.iflags.getloc_filter]}.`, state,
                );
                messageGiven = true;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            const menuKey = state.commandBindings.specialKeys?.['getpos.menu'];
            if (key === menuKey) {
                state.iflags.getloc_usemenu = !state.iflags.getloc_usemenu;
                await ttyPline(
                    state.iflags.getloc_usemenu
                        ? "Using a menu to show possible targets for 'm|M', 'o|O', 'd|D', and 'x|X'."
                        : 'Not using a menu to show possible targets.',
                    state,
                );
                messageGiven = true;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            // C ref: getpos.c:getpos(), NHKF_GETPOS_SELF. @ resets the
            // location-cycle indices and returns the targeting cursor to the
            // hero. It keeps the current message and remains at the next
            // getpos input boundary.
            const selfKey = state.commandBindings.specialKeys?.['getpos.self'];
            if (key === selfKey) {
                gidx.fill(0);
                cx = state.u.ux;
                cy = state.u.uy;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            const moveskipKey = state.commandBindings.specialKeys?.['getpos.moveskip'];
            if (key === moveskipKey) {
                state.iflags.getloc_moveskip = !state.iflags.getloc_moveskip;
                await ttyPline(
                    `${state.iflags.getloc_moveskip ? 'S' : 'Not s'}`
                    + 'kipping over similar terrain when fastmoving the cursor.',
                    state,
                );
                messageGiven = true;
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                await flush_screen(0);
                continue;
            }
            const cycle = locationCycleForKey(key, state);
            if (cycle) {
                if (state.iflags?.getloc_usemenu) {
                    const menuPoint = { x: cx, y: cy };
                    if (await getpos_menu(menuPoint, cycle.gloc, state)) {
                        cx = menuPoint.x;
                        cy = menuPoint.y;
                    }
                    state.gg.getposx = cx;
                    state.gg.getposy = cy;
                    await cliparound(cx, cy, state); // CLIPPING
                    cursorAt(cx, cy, state);
                    await flush_screen(0);
                    continue;
                }
                if (!garr[cycle.gloc]) {
                    garr[cycle.gloc] = await gather_locs(cycle.gloc, state);
                    gidx[cycle.gloc] = 0;
                }
                const locations = garr[cycle.gloc];
                if (locations.length) {
                    if (cycle.reverse) {
                        gidx[cycle.gloc] = (gidx[cycle.gloc] - 1
                            + locations.length) % locations.length;
                    } else {
                        gidx[cycle.gloc] = (gidx[cycle.gloc] + 1)
                            % locations.length;
                    }
                    ({ x: cx, y: cy } = locations[gidx[cycle.gloc]]);
                    state.gg.getposx = cx;
                    state.gg.getposy = cy;
                    await cliparound(cx, cy, state); // CLIPPING
                    cursorAt(cx, cy, state);
                    await flush_screen(0);
                }
                continue;
            }
            // C ref: getpos.c:1039-1116. A non-quitchar can select the next
            // map square whose current, remembered, or seen terrain glyph
            // carries the requested feature symbol. A matching symbol with
            // no visible square receives a feature-specific diagnostic;
            // symbols with no matching terrain fall through to direction
            // handling below.
            if (!quitchars.includes(String.fromCharCode(key))) {
                const feature = await finish_steps(
                    findTerrainFeature_steps(key, cx, cy, state),
                    impossible_printer(state));
                if (feature?.found) {
                    tx.value = feature.tx;
                    ty.value = feature.ty;
                    sidx.value = feature.sidx;
                    cx = feature.x;
                    cy = feature.y;
                    if (messageGiven) clearTtyMessageWindow(state);
                    messageGiven = false;
                    state.gg.getposx = cx;
                    state.gg.getposy = cy;
                    await cliparound(cx, cy, state); // CLIPPING
                    cursorAt(cx, cy, state);
                    await flush_screen(0);
                    continue;
                }
                if (feature?.matching) {
                    tx.value = feature.tx;
                    ty.value = feature.ty;
                    sidx.value = feature.sidx;
                    await ttyPline(
                        `Can't find dungeon feature '${String.fromCharCode(key)}'.`,
                        state,
                    );
                    messageGiven = true;
                    state.gg.getposx = cx;
                    state.gg.getposy = cy;
                    await cliparound(cx, cy, state); // CLIPPING
                    cursorAt(cx, cy, state);
                    await flush_screen(0);
                    continue;
                }
                if (feature) sidx.value = feature.sidx;
                // C ref: getpos.c:1117-1131. No terrain symbol matches the
                // key: name it, with a note that depends on `force`.
                await ttyPline(
                    `Unknown direction: '${visctrl(String.fromCharCode(key))}' `
                    + `(${force ? unknownDirectionNote(state) : 'aborted'}).`,
                    state,
                );
                messageGiven = true;
            }
            // C ref: getpos.c:1134-1141. A quitchar, which includes Escape
            // when it follows the run or rush prefix, skips the diagnostic.
            // Force mode reaches nxtc and keeps targeting; otherwise the
            // prompt ends with "Done." and no position.
            if (force) {
                state.gg.getposx = cx;
                state.gg.getposy = cy;
                await cliparound(cx, cy, state); // CLIPPING
                cursorAt(cx, cy, state);
                // C's nxtc label flushes the newly printed diagnostic before
                // the next getpos input boundary captures the screen.
                await flush_screen(0);
                continue;
            }
            await ttyPline('Done.', state);
            messageGiven = false;
            cx = -1;
            cy = 0;
            result = LOOK_TRADITIONAL;
            break;
        }
    } finally {
        lock_mouse_buttons(false, state);
        if (messageGiven)
            clearTtyMessageWindow(state);
        ccp.x = cx;
        ccp.y = cy;
        state.gg.getposx = 0;
        state.gg.getposy = 0;
        await getpos_sethilite(null, null, state);
        state.u.dx = savedDirection.dx;
        state.u.dy = savedDirection.dy;
        state.u.dz = savedDirection.dz;
    }
    return result;
}
