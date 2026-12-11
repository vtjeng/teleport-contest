// restore.js -- Restore a saved game.
// C refs: restore.c restobj(), restobjchn(), restmon(), restmonchn(),
//         restgamestate(), dorecover(), getlev().
//
// The JS port serializes game state as JSON via save.js dosave0(). This
// module reads that JSON back, applies it to the live game object, walks the
// restored object and monster chains as C's restobjchn() and restmonchn() do,
// and reconstructs computed state that is not in the snapshot: equipment
// pointers, dungeon-level aliases, youmonst, and hero_seq. Display
// reconstruction (docrt, bot) and the welcome-back message follow in the
// caller (jsmain.js).

import {
    build_extension_types, load_enabled_extensions, restore_extension_reflections,
    restore_extension_state,
} from './extensions.js';
import { cliparound, tty_clear_base_window, tty_putstr_base } from './wintty.js';
import { rest_regions, rest_saved_level_regions } from './region.js';
import { installLevel, newsym } from './display.js';
import { reset_glyphmap } from './display_glyphmap.js';
import { zero_levelstatus } from './program_state.js';
import { cansee, does_block, unblock_point } from './vision.js';
import { mon_catchup_elapsed_time } from './dog.js';
import { restore_timers } from './timeout.js';
import { NH_abort, restore_killers } from './end.js';
import { recorderHost } from './recorder_host.js';
import {
    COLNO,
    COULD_SEE,
    IN_SIGHT,
    LFILE_EXISTS,
    LS_MONSTER,
    M_AP_TYPE,
    ROWNO,
    VISITED,
    I_SPECIAL,
    W_AMUL,
    W_ARM,
    W_ARMC,
    W_ARMF,
    W_ARMG,
    W_ARMH,
    W_ARMS,
    W_ARMU,
    W_BALL,
    W_CHAIN,
    W_QUIVER,
    W_RINGL,
    W_RINGR,
    W_SWAPWEP,
    W_TOOL,
    W_WEP,
    STONE,
    ROGUESET,
    MENU_ITEMFLAGS_SKIPMENUCOLORS,
    PL_NSIZ,
    PL_NSIZ_PLUS,
    WIN_ERR,
    TERRAIN_FALLOUT_MASK,
} from './const.js';
import { init_artifacts, restore_artifacts } from './artifact.js';
import {
    ledger_no, level_info, load_exclusions, on_level, set_dungeon_topology,
    copy_lastseentyp_grid, load_mapseen,
} from './dungeon.js';
import { game } from './gstate.js';
import { clear_level_structures, l_nhcore_init } from './mklev.js';
import { restore_waterlevel } from './mkmaze.js';
import { adj_erinys, hideunder, restrap, restore_cham } from './mon.js';
import { hides_under, is_hider } from './mondata.js';
import { S_EEL, S_MIMIC } from './monsters.js';
import { init_oclass_probs } from './o_init.js';
import { defineObjAliases, free_omid } from './mkobj.js';
import { fruitadd } from './fruit.js';
import { defineObjclassAliases, GRAPPLING_HOOK, PICK_AXE } from './objects.js';
import { set_mimic_sym } from './makemon_create.js';
import { restpriest } from './priest.js';
import { setuwep } from './wield.js';
import {
    getnow,
    JUDGE_RECORDER_IS_DST,
    time_from_yyyymmddhhmmss,
} from './calendar.js';
import { rest_engravings } from './engrave.js';
import { restore_light_sources } from './light.js';
import { add_worn_property, setworn } from './worn.js';
import { coreRandom, rnd } from './rng.js';
import {
    savemonchn, saveobjchn,
    shift_level_edog_times,
} from './save.js';
import { parseSnapshot } from './snapshot.js';
import { restore_oracles } from './rumors.js';
import { assign_graphics } from './symbols.js';
import { role_init } from './role_init.js';
import { set_residency, restshk } from './shk.js';
import { costly_adjacent, costly_spot, find_objowner } from './shk.js';
import { rest_rooms } from './mkroom.js';
import { stairway_add, stairway_at, stairway_free_all } from './stairs.js';
import {
    delete_savefile, get_saved_games, open_savefile,
} from './files.js';
import { initrack } from './track.js';
import { _uInitInternals } from './u_init.js';
import { set_uasmon } from './polyself.js';
import { select_menu } from './windows.js';
import { copyright_banner_line } from './version.js';
import { tty_putmsghistory } from './topl.js';
import { set_playmode } from './jsmain.js';
import { sync_impossible } from './source_steps.js';
import { printQueued } from './tty_message.js';

// C ref: restore.c restore_msghistory(). The callback buffers messages in
// order, then the null terminator asks the window port to restore the ring.
export function restore_msghistory(messages, state = game) {
    const saved = Array.isArray(messages) ? messages : [];
    for (const message of saved) tty_putmsghistory(message, true, state);
    if (saved.length) tty_putmsghistory(null, true, state);
}

// C ref: restore.c restore_menu() (1536-1619), with the tty window port's
// BASE_WINDOW as `bannerwin`. The menu is asynchronous because the TTY input
// port is; its return values keep C's contract: 1 selects the saved
// character, whose "name-role-race-gend-algn" text it leaves in
// svp.plname[] for plnamesuffix() to split, 0 starts a new game, and -1
// quits.
export async function restore_menu(bannerwin = WIN_ERR, state = game) {
    let ch = 0; // 0 => new game
    state.plname = '';
    const saved = get_saved_games(state); // array of character names
    if (saved.length) {
        const items = [];
        if (bannerwin !== WIN_ERR) {
            // for tty; erase copyright notice and redo it in the menu
            tty_clear_base_window(state);
            // COPYRIGHT_BANNER_[ABCD]
            for (let k = 1; k <= 4; ++k)
                items.push({ text: copyright_banner_line(k) });
            items.push({ text: '' });
        }
        items.push({ text: 'Select one of your saved games' });
        // If every save file's playmode is '-', list the bare
        // name-role-race-gend-algn values; if any is 'X' or 'D', prefix every
        // entry with its playmode.
        let all_normal = true;
        for (let k = 0; all_normal && k < saved.length; ++k) {
            if (saved[k][PL_NSIZ_PLUS - 1] !== '-') all_normal = false;
        }
        let k;
        for (k = 0; k < saved.length; ++k) {
            const next = saved[k];
            const mode = next[PL_NSIZ_PLUS - 1];
            // "%.*s" with PL_NSIZ_PLUS - 1 stops at the first NUL.
            const text = next.slice(0, PL_NSIZ_PLUS - 1).split('\0')[0];
            items.push({
                value: k + 1,
                label: all_normal ? text : `${mode} ${text}`,
                itemflags: MENU_ITEMFLAGS_SKIPMENUCOLORS,
            });
        }
        // A selector of 0 lets the window port pick the next letter.
        const a = 'a'.charCodeAt(0);
        const A = 'A'.charCodeAt(0);
        let clet = (k <= 'n'.charCodeAt(0) - a) ? 'n' // new game
            : (k <= 26 + 'N'.charCodeAt(0) - A) ? 'N' : 0;
        items.push({
            value: -1, // not >= 0
            ...(clet ? { selector: clet } : {}),
            groupSelector: 'N',
            label: 'Start a new character',
        });
        clet = (k + 1 <= 'q'.charCodeAt(0) - a && clet === 'n') ? 'q' // quit
            : (k + 1 <= 26 + 'Q'.charCodeAt(0) - A && clet === 'N') ? 'Q' : 0;
        items.push({
            value: -2,
            ...(clet ? { selector: clet } : {}),
            groupSelector: 'Q',
            label: 'Never mind (quit)',
            selected: true, // MENU_ITEMFLAGS_SELECTED
        });
        // No prompt on end_menu(); the menu carries its own heading line.
        const choice = await select_menu(state, {
            items,
            preselected: -2,
            // select_menu() <= 0, an emptied selection or ESC, quits.
            emptyValue: null,
            cancelValue: null,
        });
        if (choice !== null && choice !== undefined) {
            ch = choice;
            if (ch > 0) {
                const chosen = saved[ch - 1].split('\0')[0];
                // restore.c:1599 is Strcpy(svp.plname, saved[ch - 1]): the
                // "name-role-race-gend-algn" text, up to PL_NSIZ_PLUS - 1
                // characters, goes into the PL_NSIZ-byte plname[]. The
                // judge's recordings come from macOS, whose strcpy() checks
                // the destination's size (__strcpy_chk) and calls abort()
                // when the text and its NUL do not fit, so the process ends
                // with no further input boundary. That is a name of 16 or
                // more characters, since the suffix adds 16. Measured on
                // macOS 26.7: names of 12 and 15 characters restore, and 16,
                // 17, 24 and 31 end in SIGABRT.
                // scripts/restore-menu-long-name-abort.test.mjs pins it, and
                // recordings/restore.c/restore_menu-long-name-pick-aborts, a
                // macOS recording (scripts/macos-abort-recordings.test.mjs),
                // ends a segment there. A Linux build overflows into the
                // fields after plname[] and carries on: the recorder build
                // links glibc's unchecked strcpy() (no _FORTIFY_SOURCE), and
                // the bytes past plname[] land in svp.pl_character
                // (decl.h:1203), so plname reads on through them in full, as
                // this string does, until restgamestate() reads
                // pl_character back from the save file (restore.c:725).
                // js/recorder_host.js picks the host.
                if (chosen.length >= PL_NSIZ && recorderHost.abort === 'macos')
                    await NH_abort(state);
                state.plname = chosen;
            } else if (ch < 0)
                ++ch; // -1 -> 0 (new game), -2 -> -1 (quit)
        } else {
            ch = -1; // quit menu without making a selection => quit
        }
        if (bannerwin !== WIN_ERR) {
            // for tty; clear the menu away and put a subset of the copyright
            // back: COPYRIGHT_BANNER_A, ahead of the "Who are you?" prompt
            tty_clear_base_window(state);
            if (ch === 0)
                tty_putstr_base(copyright_banner_line(1), state);
        }
    }
    return (ch > 0) ? 1 : ch;
}

// The readers getlev() calls for most of a level's lists link each record
// they read onto the front of the live list: the trap loop (restore.c
// 1149-1163), rest_stairs() through stairway_add(), restore_light_sources()
// (light.c 478-495), rest_engravings() (engrave.c 1584-1619), restdamage()
// (restore.c 153-179) and load_exclusions() (dungeon.c 2616-2634). Each
// saver wrote its list head first, so every one of these lists comes back in
// reverse, ahead of anything already on it. Every port of those readers
// hands its saved records to this function, in the order the saver wrote
// them, and links each one with `push`; scripts/restore-pushed-lists.test.mjs
// fails when a restore path sets one of these lists without its reader.
// `saved` is an array, or a chain linked through its `link` field; the chain
// is listed before `push` relinks any record.
export function rest_push_each(saved, push, link = 'next') {
    const records = [];
    if (Array.isArray(saved)) records.push(...saved);
    else for (let record = saved; record; record = record[link]) records.push(record);
    for (const record of records) push(record);
}

// C ref: restore.c rest_stairs(). Frees the current list, then adds each
// saved stairway in the order save_stairs() wrote it, head first. Because
// stairway_add() pushes onto the head, f08b2abe then reverses the list once,
// so it keeps the saved order. stairway_add() clears u_traversed, so the saved value is copied
// back afterwards. C saves a same-dungeon tolev relative to the level
// (save.c save_stairs()). The port's own level snapshots keep it absolute;
// a bones snapshot keeps it relative, and its reader passes `relativeTo`,
// the restoring game's u.uz, for C's conversion back to absolute.
export function rest_stairs(saved, state, relativeTo = null) {
    stairway_free_all(state);
    rest_push_each(saved, (stway) => {
        stairway_add(stway.sx, stway.sy, stway.up, stway.isladder,
            absolute_dest(stway.tolev, relativeTo));
        const newst = stairway_at(stway.sx, stway.sy, state);
        if (newst) newst.u_traversed = stway.u_traversed;
    });
    let sprev = null;
    for (let scur = state.stairs, snxt; scur; scur = snxt) {
        snxt = scur.next;
        scur.next = sprev;
        sprev = scur;
    }
    state.stairs = sprev;
}

// C ref: restore.c getlev() 1190-1227. getlev() reads each trap that
// savetrapchn() wrote, head first, and pushes it onto the front of
// gf.ftrap, then (f08b2abe) reverses the chain once, so it keeps the order
// savelev() wrote. level.traps holds the gf.ftrap chain head first (trap.js
// maketrap() unshifts). #wizwhere's portal report and every other gf.ftrap
// walk read this order. C saves a same-dungeon trap->dst relative to the
// level (save.c savetrapchn()); as for rest_stairs(), only a bones snapshot
// keeps it relative and passes `relativeTo`.
export function rest_traps(level, relativeTo = null) {
    if (!level?.traps) return;
    const saved = level.traps;
    level.traps = [];
    rest_push_each(saved, (trap) => {
        if (trap.dst) trap.dst = absolute_dest(trap.dst, relativeTo);
        level.traps.push(trap);
    });
}

// C ref: restore.c rest_stairs() (972-976) and getlev() (1154-1158): a
// destination in the restoring hero's dungeon is relative; add u.uz.dlevel.
function absolute_dest(dest, relativeTo) {
    if (!dest || !relativeTo || dest.dnum !== relativeTo.dnum) return dest;
    return { ...dest, dlevel: dest.dlevel + relativeTo.dlevel };
}

// C ref: restore.c restdamage() (153-179). Each pending shop repair read is
// pushed onto svl.level.damagelist, so the list comes back in the reverse of
// the order savedamage() wrote it. A bones file's times move to this game's
// clock: `adjust` is svm.moves - svo.omoves for a bones file and 0 otherwise.
export function restdamage(saved, level, adjust = 0) {
    level.damagelist = null;
    rest_push_each(saved, (dam) => {
        dam.when += adjust;
        dam.next = level.damagelist;
        level.damagelist = dam;
    });
}

// The worn-slot table mirrors js/worn.js WORN_SLOTS so that restore can
// rebuild game-level equipment pointers from each object's owornmask
// without importing setworn() and its side effects.
const WORN_SLOTS = Object.freeze([
    { mask: W_ARM, field: 'uarm' },
    { mask: W_ARMC, field: 'uarmc' },
    { mask: W_ARMH, field: 'uarmh' },
    { mask: W_ARMS, field: 'uarms' },
    { mask: W_ARMG, field: 'uarmg' },
    { mask: W_ARMF, field: 'uarmf' },
    { mask: W_ARMU, field: 'uarmu' },
    { mask: W_RINGL, field: 'uleft' },
    { mask: W_RINGR, field: 'uright' },
    { mask: W_WEP, field: 'uwep' },
    { mask: W_SWAPWEP, field: 'uswapwep' },
    { mask: W_QUIVER, field: 'uquiver' },
    { mask: W_AMUL, field: 'uamul' },
    { mask: W_TOOL, field: 'ublindf' },
    { mask: W_BALL, field: 'uball' },
    { mask: W_CHAIN, field: 'uchain' },
]);

// Restore the at() method that GameMap provides for coordinate-bounded
// location lookup; functions are excluded from the JSON snapshot. Every
// restored level needs it before region.c rest_regions() can reach
// vision.c does_block() through remove_region().
function restoreLevelAt(level) {
    if (!level || typeof level.at === 'function') return;
    level.at = function at(x, y) {
        if (x < 0 || x >= COLNO || y < 0 || y >= ROWNO) return null;
        return this.locations[x]?.[y] || null;
    };
}

// C ref: restore.c dorecover() (789-951). Reads the saved game state from
// VFS storage, applies it to the game object, and reconstructs computed
// state. Returns true on success; false if no save file exists.
// C ref: o_init.c restnames(); the port replaces the save format.
// C ref: restore.c restlevchn(); the port replaces the save format.
export async function dorestore(state = game) {
    // C ref: files.c restore_saved_game() names the file from the current
    // svp.plname; dorecover() then reads the saved name over it.
    const raw = open_savefile(state);
    if (raw == null) return false;

    const snapshot = parseSnapshot(raw);

    // C ref: dorecover():797 get_plname_from_file(nhfp, svp.plname, TRUE).
    // The saved name replaces the one that named the file before
    // restgamestate()'s role_init() tests it against GENERICUSERS; whatever
    // that asks for, dorecover():893 reads the saved name again.
    state.plname = snapshot.plname;

    // Apply saved fields to the game object. Fields set here overwrite the
    // values newgame_pre_mklev() would have set; fields the snapshot omits
    // keep whatever the pre-restore initialization left.
    // C restore.c:restgamestate reads svn.nhuuid before svm.moves.
    state.svn.nhuuid = snapshot.nhuuid;
    state.moves = snapshot.moves;
    // C ref: restore.c restgamestate():704-705. gh.hero_seq is not in the
    // save file; it restarts at svm.moves << 3, whatever number of hero
    // actions allmain.c moveloop_core():396 had counted in the saved move.
    // svc.context.stethoscope_seq is saved, so a stethoscope used before the
    // save is free again after it (apply.c use_stethoscope():340).
    state.hero_seq = state.moves << 3;
    // C ref: restore.c restgamestate() 567-595. The saved flags replace the
    // ones the options built (newgameflags), and the play mode is then taken
    // from both: wizard and discover are flags.debug and flags.explore. A
    // debug request overrides the save; a normal save restored with an
    // explore request defers explore mode to moveloop_preamble(); a debug
    // or explore save is authorized again.
    const newgameflags = state.flags;
    state.flags = snapshot.flags;
    state.iflags ??= {};
    state.iflags.deferred_X = Boolean(newgameflags.explore && !state.flags.explore);
    const restoring_special = Boolean(state.flags.debug || state.flags.explore);
    if (newgameflags.debug) {
        state.flags.debug = true;
        state.flags.explore = false;
        state.iflags.deferred_X = false;
    } else if (restoring_special) {
        set_playmode(state);
    }
    state.wizard = state.flags.debug;
    state.discover = state.flags.explore;
    // C ref: restore.c restgamestate():596 role_init(), right after the
    // saved flags are read and before the hero struct. The permonst changes
    // for the quest leader, guardians and nemesis do not survive a save, and
    // a leader or nemesis without a fixed gender draws rn2(100) again here
    // (role.c 2036-2060). Sfi_q_score() below then replaces the quest status
    // this call initializes with the saved one.
    await role_init(state);
    state.u = snapshot.u;
    state.context = snapshot.context;
    // Sfi_context_info() reads svc.context.engraving.nextc back as a null
    // pointer and the stylus as an address no restored object has; the
    // engrave() occupation that would read them is not saved, and
    // doengrave() resets both before the next one (engrave.c:1259-1261).
    state.context.engraving.nextc = null;
    state.context.engraving.stylus = null;
    state.plname = snapshot.plname;
    state.pl_character = snapshot.pl_character;
    // gu.urole and gu.urace are not in the save file: role_init() above set
    // them from the saved flags.initrole and flags.initrace (role.c
    // 2000-2010, 2071-2075), or from the "-role-race" suffix of a name its
    // plnamesuffix() asked for. The snapshot's copies only feed js/files.js
    // plname_from_file().

    // C ref: dungeon.c restore_dungeon():222 reads svd.dungeon_topology
    // whole; dorecover() does not rerun fixup_level_locations(), whose x-
    // proto renames, Fort Ludios branch insertion and dummy-level
    // depth_start adjustment are already in the saved dungeon state.
    set_dungeon_topology(state, snapshot.dungeon_topology);
    state.n_dgns = snapshot.n_dgns;
    state.dungeons = snapshot.dungeons;
    if (snapshot.branches) state.branches = snapshot.branches;
    // C ref: dungeon.c restore_dungeon():225-238 links each restored branch
    // to the next one read, in saved order.
    if (state.branches) {
        for (let i = 0; i < state.branches.length; i++)
            state.branches[i].next = state.branches[i + 1] ?? null;
        state.svb ??= {};
        state.svb.branches = state.branches[0] ?? null;
    }
    // C ref: dungeon.c restore_dungeon():240-247 reads svl.level_info for
    // the ledgers save_dungeon() wrote, then svi.inv_pos.
    if (Array.isArray(snapshot.level_info)) {
        snapshot.level_info.forEach((saved, ledger) => {
            level_info(ledger, state).flags = saved?.flags ?? 0;
        });
    }
    if (snapshot.inv_pos) state.inv_pos = snapshot.inv_pos;

    // C ref: restore.c dorecover():831 restlevelfile() and 885 write each
    // level through savelev(), whose release_data() branch calls
    // mklev.c clear_level_structures() (save.c:561) before getlev() reads
    // the hero's level back. Clearing here, before the hero's level is
    // installed, leaves the same state: getlev()'s fields are restored
    // below, and the rest (rect.c's free rectangles, gv.vault_x, the
    // special-level frame) keep the values clear_level_structures() set.
    // It reads In_hell(&u.uz), so it follows the dungeon restore above.
    clear_level_structures();

    // The hero's level
    installLevel(snapshot.level, state);
    // getlev() of the hero's level reads svl.lastseentyp[][].
    state.lastseentyp = copy_lastseentyp_grid(snapshot.lastseentyp);
    restoreLevelAt(state.level);
    // C ref: restore.c getlev():1132 rest_rooms().
    rest_rooms(state);
    // C ref: restore.c getlev():1190-1227, which dorecover() reaches for the
    // hero's level; every getlev() keeps the saved order.
    rest_traps(state.level);
    // C ref: restore.c getlev():1225 rest_regions(). The game state and the
    // regions were saved on the same turn, so only regions whose time had
    // already run out are discarded.
    await printQueued(rest_regions(snapshot.moves, state, restoredRegionVisuals(state)));
    // C ref: restore.c getlev():1113 rest_stairs(), which dorecover() reaches
    // through getlev() for the hero's level.
    rest_stairs(snapshot.stairs, state);
    // C ref: restore.c getlev():1114-1115 reads svu.updest and svd.dndest
    // right after the stairs.
    state.updest = snapshot.updest ?? {};
    state.dndest = snapshot.dndest ?? {};
    // C ref: dungeon.c restore_dungeon():249-260 reads each mapseen with
    // load_mapseen(), which points its br at the branch just restored above.
    state.svm ??= {};
    state.svm.mapseenchn = snapshot.mapseenchn.map((saved) =>
        load_mapseen(saved, state));
    if (snapshot.specialLevels) state.specialLevels = snapshot.specialLevels;
    if (snapshot.tune != null) {
        state.tune = snapshot.tune;
        state.svt ??= {};
        state.svt.tune = snapshot.tune;
    }

    // C restore.c:restgamestate restores global timers and lights before the
    // inventory chains. parseSnapshot() has already reconnected their object
    // arguments to the same saved inventory objects.
    // C ref: restore.c restgamestate():654 restore_timers(RANGE_GLOBAL)
    // inserts each global timer into the queue, then dorecover()'s last
    // getlev():1144 inserts the hero's level's. insert_timer() puts a timer
    // ahead of any with the same timeout, so timers that tie come back in
    // reverse, and the hero level's ahead of global ones they tie with.
    // C ref: restore.c restgamestate():653 restore_killers(), just before
    // the global timers.
    restore_killers(snapshot.killers, state);
    state.gt ??= {};
    state.gt.timer_base = null;
    // C ref: timeout.c restore_timers() reads svt.timer_id first for
    // RANGE_GLOBAL.
    state.svt.timer_id = snapshot.timer_id;
    restore_timers(snapshot.timers ?? [], state);
    restore_timers(snapshot.level_timers ?? [], state);
    // C ref: restore.c restgamestate():655 restore_light_sources() pushes
    // the global sources, then dorecover()'s last getlev():1145 pushes the
    // hero's level's in front of them, so each group comes back reversed.
    // (The hero's level's sources that dorecover()'s first getlev() read
    // were freed again by restlevelfile().)
    state.gl ??= {};
    state.gl.light_base = null;
    restore_light_sources(snapshot.lights, state);
    restore_light_sources(snapshot.level_lights, state);

    // Inventory and objects
    // C ref: restore.c restgamestate():657 gi.invent = restobjchn(nhfp, FALSE),
    // then (659-670) the dangling ball and chain that save.c save_bc() wrote,
    // each left free and unlinked for rebuildEquipmentPointers() to give
    // back its uball or uchain pointer; restgamestate():671-672 then
    // restores the migrating chains.
    state.invent = restobjchn(snapshot.invent, state);
    const bcObjs = [];
    for (let bc_obj = restobjchn(snapshot.bc_objs ?? null, state); bc_obj;) {
        const nobj = bc_obj.nobj;
        bc_obj.nobj = null;
        bcObjs.push(bc_obj);
        bc_obj = nobj;
    }
    state.gm ??= {};
    state.gm.migrating_objs = restobjchn(snapshot.migrating_objs ?? null,
        state);
    state.gm.migrating_mons = restmonchn(snapshot.migrating_mons ?? null,
        state);
    // C ref: restore.c getlev():1174 rest_engravings(), which dorecover()
    // reaches for the hero's level.
    rest_engravings(snapshot.head_engr ?? null, state);

    // C has a static artifact catalog; JS rebuilds its per-game catalog
    // before restore.c's artifact tracking fixups and setuwep call.
    init_artifacts(state);
    // phase2/extensions/API.md, "Loading": "A restored game loads the
    // modules its save records (the ones enabled in it) before it reads the
    // save". Their types go at the indexes the saved game gave them (after
    // role_init()'s table checks and init_artifacts(), before the saved
    // object table replaces this one), so the saved monsters' mnum, objects'
    // otyp and artifacts' oartifact find them. The saved api.state maps then
    // replace what install(api) wrote.
    const savedModules = snapshot.extensions;
    if (savedModules?.enabled?.length) {
        await load_enabled_extensions(state, savedModules.enabled);
        // The types' mvitals rows and artifact slots are written now; the
        // saved mvitals, artiexist and artidisco read below replace them.
        state.mvitals ??= [];
        await build_extension_types(state);
        restore_extension_state(state, savedModules.moduleState);
    }
    restore_artifacts(snapshot, state);
    restore_oracles(snapshot, state);

    // Object catalog: replace the static objects table with the saved one
    // that carries the per-game description shuffle and discovery bits.
    // Re-apply non-enumerable getter/setter aliases (e.g. a_ac for
    // oc_oc1) that JSON serialization stripped.
    if (snapshot.objects) {
        state.objects = snapshot.objects;
        for (const entry of state.objects) {
            if (entry) defineObjclassAliases(entry);
        }
    }
    if (snapshot.bases) {
        state.svb ??= {};
        state.svb.bases = snapshot.bases;
    }
    if (snapshot.disco) {
        state.svd ??= {};
        state.svd.disco = snapshot.disco;
    }
    if (snapshot.pl_fruit != null) {
        state.svp ??= {};
        state.svp.pl_fruit = snapshot.pl_fruit;
    }
    // C ref: restore.c restgamestate():716-717. The fruits initoptions()
    // made for this process give way to the saved chain.
    state.gf ??= {};
    state.gf.ffruit = loadfruitchn(snapshot.ffruit);

    // Game subsystems
    // C ref: restore.c restgamestate():708-710 reads svs.spl_book[].
    if (snapshot.spl_book != null) {
        state.svs ??= {};
        state.svs.spl_book = snapshot.spl_book;
    }
    if (snapshot.mvitals) {
        state.mvitals = snapshot.mvitals;
        state.svm ??= {};
        state.svm.mvitals = snapshot.mvitals;
    }
    // C ref: restore.c restgamestate():706 Sfi_q_score(&svq.quest_status)
    // replaces the struct role_init() initialized above with the saved one.
    state.svq.quest_status = snapshot.quest_status;

    // Hero identity and timing
    // gm.multi and gm.multi_reason are not in the save file: savegamestate()
    // (save.c:265-333) writes neither, so the restoring process keeps
    // decl.c's 0 and null even when a count ran at the save ("6S").
    state.multi = 0;
    state.multi_reason = null;
    // C ref: restore.c restgamestate():615-617. The saved local time string
    // goes back through mktime() with the restoring process's tm_isdst, so a
    // winter birthday recorded under daylight time moves an hour each save.
    if (snapshot.ubirthday != null) {
        state.ubirthday = time_from_yyyymmddhhmmss(
            snapshot.ubirthday,
            state.recorderIsDst ?? JUDGE_RECORDER_IS_DST,
            state.tzOffset,
        );
    }
    if (snapshot.urealtime != null) state.urealtime = snapshot.urealtime;
    // C restore.c:restore_gamelog() rebuilds gg.gamelog by calling
    // gamelog_add() for each serialized line. Keep the saved linked-list
    // order and the producer's original turn timestamps.
    if (Array.isArray(snapshot.gamelog)) {
        state.gamelog = snapshot.gamelog.map((entry) => ({
            turn: entry.turn,
            flags: entry.flags,
            text: entry.text,
        }));
    } else {
        state.gamelog = [];
    }
    // C ref: restore.c:625. Reset the timing epoch to the current clock so
    // fmt_elapsed_time counts from restore, not from the original session.
    state.urealtime.start_timing = getnow(state);
    if (snapshot.track != null) state.track = snapshot.track;

    // ---- Reconstruct computed state ----

    // Rebuild the special-level linked list from the saved array.
    if (state.specialLevels) {
        for (let i = 0; i < state.specialLevels.length; i++) {
            state.specialLevels[i].next
                = state.specialLevels[i + 1] ?? null;
        }
        state.sp_levchn = state.specialLevels[0] ?? null;
    }

    // C ref: restgamestate():722 restore_luadata() -> nhlua.c:1358
    // l_nhcore_init(). Loading nhlib.lua into the persistent Lua state
    // shuffles a 3-element alignment table as a global-scope side effect,
    // producing 2 rn2 calls (rn2(3), rn2(2)). The JS port replicates this
    // through l_nhcore_init(), which also sets state.splev_align for any
    // future level generation in this game.
    l_nhcore_init(state);

    // C ref: restgamestate():727 adj_erinys(u.ualign.abuse). The erinys
    // catalog rewrite is not saved, so restore replays it before anything
    // reads mons[PM_ERINYS], including makemon.c init_mongen_order(), whose
    // difficulty sort a fresh process runs on its first mkclass().
    adj_erinys(state.u.ualign.abuse, state);

    // C ref: dorecover():825 init_oclass_probs(). Recompute object-class
    // probability totals from the restored objects table.
    state.go ??= {};
    state.go.oclass_prob_totals ??= [];
    init_oclass_probs(state);

    // C ref: restore.c restgamestate():604 copies u.mcham into youmonst.cham,
    // then 627 set_uasmon() rebuilds youmonst.data and the FROMFORM
    // intrinsics, such as a polymorphed form's flight, from u.umonnum.
    // program_state.restoring keeps set_uasmon() from calling
    // float_vs_flight(), whose blockers are already in the saved state.
    state.youmonst ??= {};
    state.youmonst.cham = state.u.mcham;
    // restgamestate():614-616, the disguise savegamestate() kept in uspare1.
    state.youmonst.m_ap_type = state.u.uspare1 & 0xff;
    state.youmonst.mappearance = state.u.uspare1 >> 8;
    state.u.uspare1 = 0;
    state.program_state ??= {};
    const wasRestoring = state.program_state.restoring;
    state.program_state.restoring = 1;
    try {
        set_uasmon(state);
    } finally {
        state.program_state.restoring = wasRestoring;
    }
    // restore.c:629 (CLIPPING).
    await cliparound(state.u.ux, state.u.uy, state);

    // C ref: light.c relink_light_sources() -> find_mid(nid, FM_EVERYWHERE),
    // whose FM_YOU arm answers m_id 1 with &youmonst. A light emitted by the
    // polymorphed hero was saved with the hero's monster record, which the
    // snapshot does not restore as youmonst, so point it back at youmonst.
    for (let light = state.gl?.light_base; light; light = light.next) {
        if (light.type === LS_MONSTER && light.id?.m_id === 1)
            light.id = state.youmonst;
    }

    // C ref: restore.c dorecover():905-906. The current symbol set is not
    // saved; startup options selected the primary set, so a game saved on
    // the Rogue level switches to its symbols here, as goto_level() does on
    // arrival.
    if (on_level(state.u.uz, state.rogue_level))
        assign_graphics(ROGUESET, state);
    // restore.c:907 reset_glyphmap(gm_levelchange).
    reset_glyphmap(state);

    // max_rank_sz computes gm.mrank_sz from the role's rank table.
    _uInitInternals.max_rank_sz(state);

    // C ref: restore.c dorecover():831 restlevelfile(ledger_no(&u.uz))
    // writes the hero's level to its level file through savelev(), which
    // marks it VISITED; create_levelfile() sets LFILE_EXISTS.
    level_info(ledger_no(state.u.uz, state), state).flags
        |= VISITED | LFILE_EXISTS;

    // C ref: restore.c dorecover():840-877. Each other level in the save
    // file is read with getlev() under REST_LEVELS and written to its level
    // file by restlevelfile(), before getlev() reads the hero's level again.
    rest_other_levels(snapshot.otherLevels, state);

    // restore.c:1113-1114: the hero's level's getlev() starts with
    // level_status_init() (decl.c), then loading.
    state.level_status = zero_levelstatus();
    state.level_status.loading = 1;

    // C ref: restore.c getlev():1137 fmon = restmonchn(nhfp). The snapshot
    // keeps the chain in C's order, including a steed that is on the chain
    // but off the map (getlev():1183-1186), so walk it rather than deriving
    // it from level.monsters.
    state.level.monlist = restmonchn(state.level.monlist, state);

    // C ref: restore.c getlev():1158-1173 fobj = restobjchn(nhfp, FALSE),
    // find_lev_obj(), then the buried chain and gb.billobjs.
    state.level.objlist = restobjchn(state.level.objlist, state);
    state.level.buriedobjlist = restobjchn(state.level.buriedobjlist, state);
    state.gb.billobjs = restobjchn(snapshot.billobjs ?? null, state);
    // f08b2abe getlev(): set_residency() for each shopkeeper, then
    // find_lev_obj(), whose ball and chain fixup runs in
    // rebuildEquipmentPointers(), which first clears every slot that newgame
    // left.
    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon)
        if (mtmp.isshk) set_residency(mtmp, false, state);
    // restore.c:1251.
    state.level_status.shkready = 1;
    find_lev_obj(state.level.objlist, state, false);
    rearm_terrain_effects(state);

    // C ref: restore.c getlev():1181-1221, the hero's level under
    // REST_CURRENT_LEVEL. The snapshot keeps level.monsters, the steed and
    // the holder, so place_monster(), place_wsegs() and the u.usteed_mid and
    // u.ustuck_mid fixups have no work. dorecover() reads the level at the
    // turn it was saved, so `elapsed` is zero: no mon_catchup_elapsed_time()
    // and no hide_monst(). restore_cham() still runs: a vampire that rose in
    // its own form with cham NON_PM may shapeshift again after the restore.
    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon) {
        if (mtmp !== state.u.usteed && hides_under(mtmp.data)
            && mtmp.mundetected) {
            // restore.c:1197 discards hideunder()'s result.
            await hideunder(mtmp, { state });
        }
        await printQueued(restore_cham(mtmp, state));
    }

    // C ref: restore.c getlev():1224 restdamage(), after the monster loop.
    restdamage(state.level.damagelist ?? null, state.level);

    // C ref: restore.c getlev():1226 rest_bubbles(), after the hero's
    // level's monsters and regions, rebuilds the Plane of Water's or Air's
    // bubbles through mkmaze.c restore_waterlevel(); the snapshot has none
    // on any other level.
    if (snapshot.waterlevel) restore_waterlevel(snapshot.waterlevel, state);
    // C ref: restore.c getlev():1227 load_exclusions(), after rest_bubbles().
    load_exclusions(snapshot.exclusion_zones, state);
    // restore.c:1385, the end of the hero's level's getlev().
    state.level_status.loading = 0, state.level_status.ready = 1;

    // C ref: restore.c:684 defers monster repaint until allmain.c:92-94.
    state.gd ??= {};
    state.gd.defer_see_monsters = true;

    // Rebuild equipment pointers from inventory owornmask bits.
    rebuildEquipmentPointers(state, bcObjs);

    // C ref: restore.c:694-700 clears the reconstructed primary pointer so
    // setuwep reinitializes it, then conservatively treats digging tools
    // as unconventional weapons. This computed flag does not come from save.
    const weapon = state.uwep;
    state.uwep = null;
    await setuwep(weapon, { state });
    if (!state.uwep || state.uwep.otyp === PICK_AXE
        || state.uwep.otyp === GRAPPLING_HOOK) {
        state.unweapon = true;
    }

    // C ref: dorecover():928 vision_full_recalc = 1.
    state.vision_full_recalc = 1;

    // hack.c classify_terrain()'s iflags.terrain_typ is not saved, and the
    // restore never passes the level-arrival assignment of MAX_TYPE in
    // dungeon.c u_on_newpos(), so the restored process keeps the static zero
    // (STONE). botl.c then leaves the terrain status blank until
    // switch_terrain() reclassifies (js/display.js _terrainStatus()).
    state.iflags ??= {};
    state.iflags.terrain_typ = STONE;

    // C ref: dorecover():901 program_state.something_worth_saving = 1.
    state.program_state ??= {};
    state.program_state.something_worth_saving = 1;

    // C ref: dorecover():904 delete_savefile(). The JS port deletes the
    // save from VFS so a subsequent segment does not restore it again.
    if (!state.wizard && !state.discover) {
        delete_savefile(state);
    }

    restore_msghistory(snapshot.msghistory, state);
    // API.md, `level.reflectionState`: the overlays come back from the
    // module's saved state, with no module code run.
    restore_extension_reflections(state);
    return true;
}

// C ref: restore.c loadfruitchn() (467-484). Each fruit save.js
// savefruitchn() wrote is pushed onto the front of the new chain, so the
// chain comes back in reverse order.
export function loadfruitchn(saved) {
    let flist = null;
    for (const { fname, fid } of saved) flist = { fname, fid, nextf: flist };
    return flist;
}

// C ref: restore.c find_lev_obj(): the no_charge part of its place_object()
// call for each floor object (mkobj.c): an object keeps no_charge only on a
// costly spot or one costly_adjacent() to its owner. f08b2abe's getlev()
// runs set_residency() for each shopkeeper and sets level_status.shkready
// first (restore.c:1248-1251), so place_object()'s shkready guard holds and
// an object the hero left in a tended shop keeps it. Contained and buried objects are not
// placed and keep theirs. The snapshot keeps the level.objects grid, so the
// rest of find_lev_obj()'s rebuild has no work. For a level that
// dorecover() copies, `state` is a view whose level is that level.
// On the hero's level (`heroLevel`; restore.c:101 tests u.uz.dlevel, which
// is 0 while dorecover() reads the other levels), a ball or chain on the
// floor gets its uball or uchain pointer back through setworn() (102-104).
// Copies: restore.c find_lev_obj() is also ported as bones.js find_lev_obj().
// A change to it must reach every copy.
// C ref: restore.c getlev(): a monster that left a level with terrain
// effects pending gets them when the level is read back.
function rearm_terrain_effects(state) {
    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon)
        state.gp.pending_terrain_effects |= mtmp.mstate & TERRAIN_FALLOUT_MASK;
}

function find_lev_obj(objlist, state, heroLevel) {
    for (let otmp = objlist; otmp; otmp = otmp.nobj) {
        const { ox: x, oy: y } = otmp;
        if (otmp.no_charge && !costly_spot(x, y, state)
            && !costly_adjacent(find_objowner(otmp, x, y, state), x, y, state))
            otmp.no_charge = 0;
        if (heroLevel && (otmp.owornmask & (W_BALL | W_CHAIN)))
            setworn(otmp, otmp.owornmask, { state });
    }
}

// C ref: restore.c dorecover():859-877 with getlev() (1046-1311) under
// REST_LEVELS and restlevelfile() (755-771). getlev() rebuilds each
// monster's species pointer and inventory through restmonchn() and the floor
// and buried chains through restobjchn(); `program_state.restoring ==
// REST_LEVELS` skips the elapsed-time catch-up, restore_cham() and
// hide_monst() (1200-1201). restlevelfile() then writes the level with
// savelev(), which marks it VISITED (save.c:493-494), gives it a file
// (files.c create_levelfile() sets LFILE_EXISTS), stamps it with svm.moves,
// which restgamestate() has just restored to the turn of the save, and frees
// it: saveobjchn() and savemonchn() hand back any svc.context pointer that
// restobjchn() pointed at one of its objects. The saved-level snapshot, kept
// in `state._savedLevels` until goto_level() returns to it, is this port's
// level file.
function rest_other_levels(levels, state) {
    state._savedLevels = {};
    if (!Array.isArray(levels)) return;
    for (const { ledger, ...saved } of levels) {
        const level = saved.level;
        restoreLevelAt(level);
        level.monlist = restmonchn(level.monlist, state);
        level.objlist = restobjchn(level.objlist, state);
        // getlev() under REST_LEVELS reads this level into the level
        // globals: rest_rooms() leaves every room without a resident, and
        // set_residency() gives one back only to a shop on the hero's own
        // level (u.uz). find_lev_obj() then runs its shop tests against
        // this level, so a shop here is untended (inhishop() also wants
        // u.uz) and every floor object loses no_charge, among them what
        // the hero left unsold in a shop here.
        // Each of these getlev() calls also resets level_status and sets
        // its shkready before find_lev_obj(); the hero's level's getlev()
        // resets it again afterwards, so nothing here keeps it.
        const view = Object.create(state);
        view.level = level;
        for (const room of level.rooms ?? []) {
            room.resident = null;
            for (const sub of room.sbrooms ?? []) if (sub) sub.resident = null;
        }
        for (let mtmp = level.monlist; mtmp; mtmp = mtmp.nmon)
            if (mtmp.isshk) set_residency(mtmp, false, view);
        find_lev_obj(level.objlist, view, false);
        level.buriedobjlist = restobjchn(level.buriedobjlist, state);
        saved.billobjs = restobjchn(saved.billobjs ?? null, state);
        savemonchn(level.monlist, state);
        saveobjchn(level.objlist, state);
        saveobjchn(level.buriedobjlist, state);
        saveobjchn(saved.billobjs, state);
        rest_saved_level_regions(level, saved.regionMoves ?? saved.omoves, state.moves);
        // getlev()'s rest_engravings() marks each engraving finished at the
        // current turn (engrave.c:1636-1639), and restlevelfile() writes the
        // level so.
        rest_push_each(saved.head_engr, (ep) => { ep.engr_time = state.moves; }, 'nxt_engr');
        level_info(ledger, state).flags |= VISITED | LFILE_EXISTS;
        state._savedLevels[ledger] = { ...saved, regionMoves: state.moves };
    }
}

// C ref: restore.c rest_adjust_levelflags() (1314-1318), the inverse of
// save.js save_adjust_levelflags().
// `levelMoves` is svm.moves - elapsed, the level file's timestamp, for a
// level read; bones pass svm.moves (bones_time_adjust()).
function rest_adjust_levelflags(state, levelMoves) {
    const flags = state.level?.flags;
    if (flags) flags.stasis_until = (flags.stasis_until ?? 0) + levelMoves;
}

// C ref: restore.c getlev(). The inverse of save.js
// save_level_relative_times(): getlev() makes a level file's relative turn
// stamps absolute with the reading game's turn, through
// rest_adjust_levelflags() (1117) and restmon()'s
// relative_time_to_moves() calls on each pet's droptime and hungrytime
// (355-356). Every level read in the port converts through this function.
export function rest_level_relative_times(state, levelMoves = state.moves) {
    rest_adjust_levelflags(state, levelMoves);
    shift_level_edog_times(state.level, state.moves);
}

// C ref: restore.c restobj() (183-228). C reads the saved bytes into a struct
// that newobj() allocated, so every restored object has struct obj's union
// accessors (nexthere, ocontainer and ocarry over `v`) and its bit-field
// aliases (opoisoned, on_ice, ...). The snapshot keeps the backing fields but
// not the non-enumerable accessors newObject() installs; reinstall them. The
// nobj and nexthere links survive the snapshot as graph references, so C's
// reset of both (192) ahead of restobjchn()'s relink has no counterpart, and
// the oextra records are kept as saved. A corpse or statue's omonst goes
// through restmon() as in C (209).
function restobj(otmp, state) {
    defineObjAliases(otmp);
    if (otmp.oextra?.omonst) restmon(otmp.oextra.omonst, state);
}

// C ref: restore.c restobjchn() (231-304), the saved-game branches; bones
// levels restore through js/bones.js. The snapshot keeps every nobj link, so
// the chain is walked rather than rebuilt. Container contents recurse and
// get their ocontainer back pointer (272-278), bypass is cleared (280-281),
// and the object whose o_id saveobjchn() kept when it set victual.piece,
// tin.tin or spbook.book to Null (save.c 783-795) takes that pointer back
// (283-290). getlev() runs this over the chains of a level the hero returns
// to, as C's getlev() does; in dorestore() the snapshot keeps the pointers
// as graph references, so the recovery finds them already set.
export function restobjchn(first, state) {
    const context = state.context;
    for (let otmp = first; otmp; otmp = otmp.nobj) {
        restobj(otmp, state);
        if (otmp.cobj) {
            otmp.cobj = restobjchn(otmp.cobj, state);
            for (let otmp3 = otmp.cobj; otmp3; otmp3 = otmp3.nobj)
                otmp3.ocontainer = otmp;
        }
        if (otmp.bypass) otmp.bypass = false;
        if (context?.victual && otmp.o_id === context.victual.o_id)
            context.victual.piece = otmp;
        if (context?.tin && otmp.o_id === context.tin.o_id)
            context.tin.tin = otmp;
        if (context?.spbook && otmp.o_id === context.spbook.o_id)
            context.spbook.book = otmp;
    }
    return first;
}

// C ref: restore.c ghostfruit() (500-512). A slime mold read from a bones
// file names its fruit by the dead hero's fid; look that up in the old chain
// getlev() loaded and give the object this game's fid for the same name,
// adding the name to this game's chain if it is new.
export function ghostfruit(otmp, oldfruit, state) {
    const oldf = oldfruit.find((fruit) => fruit.fid === otmp.spe);
    if (!oldf) {
        sync_impossible('no old fruit?', state);
        return;
    }
    otmp.spe = fruitadd(oldf.fname, null, { state });
}

// C ref: restore.c reset_oattached_mids() (1509-1530), which getlev() calls
// last of all. Only a bones file's floor objects are touched: a corpse's or
// statue's remembered monster stops being anyone's pet or anyone in
// particular, and an object attached to a monster id (a ghost's corpse) is
// pointed at that monster's new id, or detached if the monster was not
// restored. `idMap` maps each saved id to the restored monster or object.
export function reset_oattached_mids(idMap, state = game) {
    for (let otmp = state.level?.objlist ?? null; otmp; otmp = otmp.nobj) {
        const omonst = otmp.oextra?.omonst;
        if (omonst) {
            omonst.m_id = 0;
            omonst.mpeaceful = omonst.mtame = 0; /* pet's owner died! */
        }
        if (otmp.oextra?.omid) {
            const restored = idMap.get(otmp.oextra.omid);
            if (restored) otmp.oextra.omid = restored.m_id ?? restored.o_id;
            else free_omid(otmp);
        }
    }
}

// C ref: restore.c restmon() (307-373). The snapshot keeps nmon and every
// mextra record, so the struct read and the mextra reconstruction have no
// work here. A pet's droptime and hungrytime are stored relative to the
// clock (355-356): a saved game's hero level holds them absolute, because the
// save and the restore share one turn, and getlev() converts another level's
// with save.js shift_level_edog_times(), which leaves rest_other_levels()'s
// read-and-rewrite to keep them relative. What remains is the apport floor
// that prevents rn2(0) (357-360).
function restmon(mtmp, _state) {
    const edog = mtmp.mextra?.edog;
    if (edog && edog.apport <= 0) edog.apport = 1;
}

// C ref: restore.c restmonchn() (376-465), the saved-game branches. The
// snapshot keeps every nmon link, each monster's minvent chain and its mw
// pointer as graph references, so the chain is walked rather than rebuilt.
// Each monster's species pointer is resolved from the catalog (415-416), its
// inventory goes through restobjchn() and gets ocarry back pointers
// (419-429), the wielded-weapon pointer is re-derived from owornmask
// (432-444), and shopkeepers and priests get their extension fixups
// (446-449). A monster whose m_id savemonchn() left in
// svc.context.polearm becomes the polearm target again (451-454).
export function restmonchn(first, state) {
    for (let mtmp = first; mtmp; mtmp = mtmp.nmon) {
        restmon(mtmp, state);
        mtmp.data = state.mons[mtmp.mnum];
        if (mtmp.minvent) {
            mtmp.minvent = restobjchn(mtmp.minvent, state);
            for (let obj = mtmp.minvent; obj; obj = obj.nobj)
                obj.ocarry = mtmp;
        }
        if (mtmp.mw) {
            let obj;
            for (obj = mtmp.minvent; obj; obj = obj.nobj)
                if (obj.owornmask & W_WEP)
                    break;
            if (obj)
                mtmp.mw = obj;
            else {
                mtmp.mw = null; // C's MON_NOWEP(mtmp)
                // C: impossible("bad monster weapon restore");
                sync_impossible('bad monster weapon restore', state);
            }
        }
        if (mtmp.isshk)
            restshk(mtmp, false, state);
        if (mtmp.ispriest)
            restpriest(mtmp, false, state);
        restore_polearm_target(mtmp, state);
    }
    return first;
}

// C ref: restore.c restmonchn() 451-454, the !ghostly branch.
function restore_polearm_target(mtmp, state) {
    const polearm = state.context?.polearm;
    if (polearm && polearm.m_id && mtmp.m_id === polearm.m_id)
        polearm.hitmon = mtmp;
}

// Rebuild state.level.objlist from the level.objects grid when getlev()
// returns to a level savelev() kept in memory. Each grid cell holds an object
// chain (via .nexthere); the level-wide list threads them all via .nobj. Use
// the object-ID order savelev() captured, which C's restobjchn() preserves.
function rebuildObjectList(state) {
    const grid = state.level?.objects;
    if (!grid) return;

    const objects = [];
    for (let x = 0; x < grid.length; x++) {
        if (!grid[x]) continue;
        for (let y = 0; y < grid[x].length; y++) {
            let obj = grid[x][y];
            while (obj) {
                objects.push(obj);
                obj = obj.nexthere;
            }
        }
    }

    const savedOrder = state.level._objlistOrder;
    if (savedOrder) {
        const orderMap = new Map();
        for (let i = 0; i < savedOrder.length; i++) {
            orderMap.set(savedOrder[i], i);
        }
        objects.sort((a, b) => {
            const ai = orderMap.has(a.o_id) ? orderMap.get(a.o_id)
                : savedOrder.length;
            const bi = orderMap.has(b.o_id) ? orderMap.get(b.o_id)
                : savedOrder.length;
            return ai - bi;
        });
        delete state.level._objlistOrder;
    }

    let head = null;
    for (let i = objects.length - 1; i >= 0; i--) {
        objects[i].nobj = head;
        head = objects[i];
    }
    state.level.objlist = head;
}

// Rebuild game-level equipment pointers (uarm, uwep, etc.) by scanning
// the inventory for items whose owornmask identifies their slot. This
// replaces what setworn() established during the original equipping and
// avoids the side effects setworn()'s hooks would produce on restore.
// Returns whether obj went to uskin.
// C ref: worn.c setworn():79-82. Body armor saved with I_SPECIAL is dragon
// armor merged into a polymorphed hero's skin: it becomes uskin, not uarm,
// and "no properties are conferred via skin".
function setWornPointers(obj, state) {
    if ((obj.owornmask & (W_ARM | I_SPECIAL)) === (W_ARM | I_SPECIAL)) {
        state.uskin = obj;
        return true;
    }
    for (const { mask, field } of WORN_SLOTS) {
        if (obj.owornmask & mask) {
            state[field] = obj;
        }
    }
    return false;
}

function rebuildEquipmentPointers(state, bcObjs) {
    // Clear all equipment slots first. uskin, like the slots, is a pointer
    // that only setworn() sets on restore (decl.h; it is not saved).
    for (const { field } of WORN_SLOTS) {
        state[field] = null;
    }
    state.uskin = null;

    // C ref: restore.c restgamestate():662-669, setworn() for the dangling
    // ball and chain, before the inventory's. Neither confers a property.
    // Each setworn() call outside uskin also sets iflags.tux_penalty, which
    // is not saved, from uarm as it stands after the call (worn.c:138);
    // `worn` records whether any call did.
    let worn = false;
    for (const obj of bcObjs) {
        if (obj.owornmask && !setWornPointers(obj, state)) worn = true;
    }

    // C ref: restore.c restgamestate():685-687, setworn() for each worn
    // inventory object. Besides the pointer, setworn() sets each slot's
    // extrinsic and blocked bits on the restored u.uprops. A save carries
    // those bits already, except where nhlua.c nhl_gamestate(TRUE) put back
    // a u that was copied after the tutorial's setnotworn() calls: there
    // the worn gear's properties come back only through this setworn().
    // (Its artifact-intrinsic and display steps stay out, as before.)
    for (let obj = state.invent; obj; obj = obj.nobj) {
        if (!obj.owornmask) continue;
        if (setWornPointers(obj, state)) continue;
        worn = true;
        for (const { mask } of WORN_SLOTS) {
            if ((obj.owornmask & mask) && !(mask & (W_SWAPWEP | W_QUIVER)))
                add_worn_property(obj, mask, obj.owornmask, state);
        }
    }

    // C ref: restore.c find_lev_obj():101-104, which getlev() reaches for
    // the hero's level: a ball or chain on the floor gets its uball or
    // uchain pointer back through setworn().
    for (let obj = state.level?.objlist; obj; obj = obj.nobj) {
        if ((obj.owornmask & (W_BALL | W_CHAIN)) && !setWornPointers(obj, state))
            worn = true;
    }
    if (worn) {
        state.iflags ??= {};
        state.iflags.tux_penalty = Boolean(state.uarm
            && state.urole?.filecode === 'Mon' && state.urole.spelarmr);
    }
}

// ── getlev: restore a previously visited level from an in-memory snapshot ──
//
// C ref: restore.c getlev() (1046-1311). goto_level() calls it when
// LFILE_EXISTS is set, meaning the hero is returning to a level she left
// earlier via savelev(). The C function reads a binary level file and
// reconstructs all data structures; the JS port reads the in-memory snapshot
// that savelev() stored in state._savedLevels[ledger].
//
// Non-ghostly and not REST_LEVELS: the restore runs elapsed-time catch-up on
// each monster (mon_catchup_elapsed_time) and gives hiders a chance to hide
// (hide_monst, conditioned on elapsed > rnd(10)).

// region.c remove_region() unblocks and redraws a visible region's squares
// through the live vision and display state, as C does inside getlev().
function restoredRegionVisuals(state) {
    return {
        doesBlock: (x, y, location) => does_block(x, y, location, state),
        unblockPoint: (x, y) => unblock_point(x, y, state),
        canSee: (x, y) => cansee(x, y, state),
        newsym,
    };
}

// C refs: restore.c restcemetery(), rest_levl(); the port replaces the save
// format.
export async function getlev(ledger, state = game) {
    const snapshot = state._savedLevels?.[ledger];
    if (!snapshot) {
        throw new Error(`getlev: no saved level for ledger ${ledger}`);
    }
    // restore.c:1113-1114 level_status_init() (decl.c), then loading.
    state.level_status = zero_levelstatus();
    state.level_status.loading = 1;

    // Restore the level, stairs, engravings, updest, dndest.
    installLevel(snapshot.level, state);
    // restore.c:1105-1108 reads svl.lastseentyp[][] by value.
    state.lastseentyp = copy_lastseentyp_grid(snapshot.lastseentyp);
    // C ref: restore.c getlev():1113 rest_stairs(), which keeps the saved
    // order that makemon_rnd_goodpos()'s stair fallback walks.
    rest_stairs(snapshot.stairs, state);
    // C ref: restore.c getlev():1174 rest_engravings().
    rest_engravings(snapshot.head_engr, state);
    state.updest = snapshot.updest ?? {};
    state.dndest = snapshot.dndest ?? {};

    restoreLevelAt(state.level);
    // C ref: restore.c getlev():1132 rest_rooms().
    rest_rooms(state);
    // C ref: restore.c getlev():1149-1163.
    rest_traps(state.level);

    // C ref: restore.c:1110 svo.omoves = svm.moves - elapsed. The elapsed time
    // is how many game turns passed since the hero left this level. The snapshot
    // recorded `omoves` as the value of `state.moves` at the time of saving.
    const elapsed = state.moves - (snapshot.omoves ?? state.moves);

    // C ref: restore.c getlev():1117 rest_adjust_levelflags(), and
    // restmonchn()'s and restobjchn()'s restmon() calls (355-356): savelev()
    // left these times relative to its turn; this read makes them absolute
    // again.
    rest_level_relative_times(state, state.moves - elapsed);

    // ── Restore timers and lights ──
    //
    // savelev() captured the level-local timers and lights before save_timers()
    // and save_light_sources() unlinked them. Re-link them into the global
    // chains now.
    if (snapshot.timers?.length) restore_timers(snapshot.timers, state);

    // C ref: restore.c getlev():1145 restore_light_sources() pushes each
    // saved source in front of the global ones.
    restore_light_sources(snapshot.lights, state);

    // ── Monster catch-up ──
    //
    // C ref: restore.c:1176-1221. For each monster on the level, C:
    //   1. Clears level.monsters[x][y] and re-places the monster (1178-1193)
    //   2. Runs mon_catchup_elapsed_time(mtmp, elapsed) if elapsed > 0 (1212)
    //   3. Calls restore_cham(mtmp) (1217)
    //   4. If elapsed > 0 and elapsed > rnd(10), calls hide_monst(mtmp) (1219)
    //
    // The level.monsters grid and .nmon chain are restored as one object
    // graph, preserving C's restmonchn() order. Do NOT rebuild this list from
    // the grid here: a column-major scan changes the order in which mcalcmove
    // and movemon consume RNG values.
    rebuildObjectList(state);

    // C ref: restore.c getlev() 1146 restmonchn(), whose inventory pass
    // reads each monster's objects through restobjchn() (419-429), then 1166
    // and 1172 restobjchn() for fobj and the buried list. The snapshot keeps
    // the chains and the live monsters keep the fields restmonchn() would
    // otherwise rebuild, so only restobjchn()'s per-object work and the
    // polearm target match (451-454) run here. gb.billobjs (1173) comes back
    // with the level savelev() wrote it with.
    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon) {
        if (mtmp.minvent) mtmp.minvent = restobjchn(mtmp.minvent, state);
        restore_polearm_target(mtmp, state);
    }
    state.level.objlist = restobjchn(state.level.objlist, state);
    state.level.buriedobjlist = restobjchn(state.level.buriedobjlist, state);
    state.gb.billobjs = restobjchn(snapshot.billobjs ?? null, state);
    // f08b2abe getlev(): set_residency() for each shopkeeper, then
    // find_lev_obj(), so shop_keeper() answers its shop tests.
    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon)
        if (mtmp.isshk) set_residency(mtmp, false, state);
    // restore.c:1251.
    state.level_status.shkready = 1;
    find_lev_obj(state.level.objlist, state, true);
    rearm_terrain_effects(state);

    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon) {
        // Skip dead monsters (C does the same by purging them first).
        if (mtmp.mhp <= 0) continue;

        if (mtmp.isshk) restshk(mtmp, false, state);

        // C ref: restore.c:1271-1272, after place_monster(): a hider that
        // was hiding under an object hides again only if one is still
        // there (hideunder() clears mundetected otherwise). The steed is
        // off the map and skips it. C discards the result.
        if (mtmp !== state.u.usteed && hides_under(mtmp.data) && mtmp.mundetected)
            await hideunder(mtmp, { state });

        // C ref: restore.c:1200-1201. Skip catch-up if dlevel is 0 or
        // restoring == REST_LEVELS (neither applies here).

        // C ref: restore.c:1286-1291. Non-ghostly elapsed-time catch-up;
        // restmon() based a pet's hunger on now, so f08b2abe takes the time
        // away back off it.
        if (elapsed > 0) {
            if (mtmp.mextra?.edog) mtmp.mextra.edog.hungrytime -= elapsed;
            await printQueued(mon_catchup_elapsed_time(mtmp, elapsed, { state }));
        }

        // C ref: restore.c:1217. Update shape-changers.
        await printQueued(restore_cham(mtmp, state));

        // C ref: restore.c:1219-1220. Give hiders a chance to hide.
        if (elapsed > 0 && elapsed > rnd(10)) {
            hide_monst(mtmp, state);
        }
    }

    // C ref: restore.c getlev():1224 restdamage(), after the monster loop.
    restdamage(state.level.damagelist ?? null, state.level);

    // C ref: restore.c getlev():1225 rest_regions(), after restdamage() and
    // before rest_bubbles(). savelev() wrote the region timestamp from the
    // same svm.moves it saved as omoves.
    await printQueued(rest_regions(snapshot.regionMoves ?? snapshot.omoves ?? state.moves, state,
        restoredRegionVisuals(state)));

    if (snapshot.waterlevel) restore_waterlevel(snapshot.waterlevel, state);
    // C ref: restore.c getlev():1227 load_exclusions(), after rest_bubbles().
    load_exclusions(snapshot.exclusion_zones, state);

    // C track.c rest_track() restores the track ring after the elapsed-time
    // catch-up. A missing ring is the equivalent of a freshly initialized
    // level, which is also what initrack() establishes for new arrivals.
    if (snapshot.track) {
        state.track = {
            utcnt: snapshot.track.utcnt,
            utpnt: snapshot.track.utpnt,
            utrack: snapshot.track.utrack.map(({ x, y }) => ({ x, y })),
        };
    } else {
        initrack(state);
    }

    // Drop the snapshot from the store; it's been restored. A future savelev()
    // will re-capture it.
    delete state._savedLevels[ledger];
    // restore.c:1385.
    state.level_status.loading = 0, state.level_status.ready = 1;
}

// ── hide_monst ──
//
// C ref: mon.c hide_monst() (4806-4826). Gives a hider monster a chance to
// hide when the hero returns to a level. The function temporarily blinds the
// hero's vision for the monster's square (clearing IN_SIGHT and COULD_SEE),
// calls restrap() for ceiling hiders, retries for mimics, restores vision,
// and calls hideunder() for under-hiders.
//
// restrap() disguises a mimic through makemon.c set_mimic_sym(), whose
// M_AP_TYPE result decides whether the mimic gets its second try.
export function hide_monst(mon, state = game) {
    const setMimicSym = (mimic) => set_mimic_sym(mimic, {
        state,
        random: coreRandom,
    });
    const hider_under = hides_under(mon.data) || mon.data?.mlet === S_EEL;

    if ((is_hider(mon.data) || hider_under)
        && !(mon.mundetected || M_AP_TYPE(mon))) {
        const x = mon.mx;
        const y = mon.my;
        // Temporarily suppress vision for the monster's square.
        const save_viz = state.viz_array?.[y]?.[x] ?? 0;
        if (state.viz_array?.[y]) {
            state.viz_array[y][x] &= ~(IN_SIGHT | COULD_SEE);
        }
        if (is_hider(mon.data)) {
            restrap(mon, {
                state,
                setMimicSym,
            });
        }
        // Retry for a mimic that missed its 1/3 chance.
        if (mon.data?.mlet === S_MIMIC && !M_AP_TYPE(mon)) {
            restrap(mon, {
                state,
                setMimicSym,
            });
        }
        // Restore vision.
        if (state.viz_array?.[y]) {
            state.viz_array[y][x] = save_viz;
        }
        if (hider_under) {
            // getlev() clears vision for this square first, so hideunder()
            // takes its message-free source path and updates state immediately.
            hideunder(mon, { state });
        }
    }
}

