// save.js -- save game and level teardown.
// C refs: save.c dosave(), dosave0(), savelev(), savelev_core(),
//         savegamestate().
//
// dosave() is the #save command: it prompts "Really save?", and on a yes
// answer calls dosave0() to undo date-dependent luck adjustments, serialize
// the game state to VFS storage, print "Be seeing you...", and end the
// segment by setting program_state.gameover.
//
// savelev() / savelev_core()'s teardown role (for goto_level) is unchanged:
// `AGENTS.md` forbids game code from touching the filesystem, and the port
// keeps its one level in `game.level` rather than in a level file, so every
// write in savelev_core() has no counterpart here. What remains is the
// teardown do.c goto_level() depends on, which comes from two different
// branches of C rather than one:
//
//   - save_timers(RANGE_LEVEL) and save_light_sources(RANGE_LEVEL) release the
//     timers and light sources belonging to the level being left. savelev_core()
//     calls them at save.c:539; each frees under its own release_data() test,
//     `save_timers()` at timeout.c:2667-2682 and `save_light_sources()` at
//     light.c:421. That is the FREEING half proper.
//   - dmonsfree() (save.c:488) and the VISITED ledger flag (save.c:494) sit
//     inside `if (nhfp->mode != FREEING)` at save.c:480, which is the
//     *other* branch. goto_level() reaches it because it passes
//     `WRITING | FREEING` (save.c:156), and that compound value is not equal
//     to FREEING.
//
// The remainder of C's freeing is done for the port by mklev.c
// clear_level_structures(), which replaces `game.level` with a fresh map and
// so drops the monster chain, the object chains, the buried objects, the
// traps, the rooms, the doors and the engravings in one assignment. C frees
// them individually because it owns their memory.

// js/cmd.js imports dosave back from this file. Both cycle edges are safe
// because their imported bindings are read only inside functions, after
// module initialization; neither belongs in a module-scope value initializer
// while the cycle remains.
import { yn_function } from './cmd.js';
import { serializeSnapshot } from './snapshot.js';
import {
    BUFSZ, ECMD_OK, FULL_MOON, LFILE_EXISTS, OBJ_FREE, RANGE_GLOBAL,
    RANGE_LEVEL, VISITED, W_BALL, W_CHAIN,
} from './const.js';
import { game } from './gstate.js';
import { done_object_cleanup, nh_terminate, save_killers } from './end.js';
import { nomul } from './hack.js';
import { light_sources_in_range, save_light_sources } from './light.js';
import { dmonsfree } from './makemon_create.js';
import { change_luck } from './moveloop_preamble.js';
import {
    free_exclusions, ledger_no, level_info, maxledgerno, save_exclusions,
    copy_lastseentyp_grid, lastseentyp_grid, save_mapseen,
} from './dungeon.js';
import { forget_temple_entry } from './priest.js';
import { maybe_write_timer, save_timers } from './timeout.js';
import { initrack } from './track.js';
import {
    create_savefile, delete_savefile, have_savefile_name, open_savefile,
    savefile_creatable,
    set_savefile_name,
} from './files.js';
import { docrt } from './display.js';
import { clearTtyMessageWindow, displayPendingTtyMessageWindow, ttyPline } from './tty_message.js';
import { tty_exit_nhwindows } from './wintty.js';
import { save_waterlevel } from './mkmaze.js';
import { clear_level_structures } from './mklev.js';
import { rest_saved_level_regions } from './region.js';
import { save_oracles } from './rumors.js';
import { tty_getmsghistory } from './topl.js';
import { yyyymmddhhmmss } from './calendar.js';
import { setworn } from './worn.js';

// ── Level-local timer and light source capture ──
//
// save_timers(RANGE_LEVEL) and save_light_sources(RANGE_LEVEL) unlink the
// level-local entries from the global chains. To restore a level later, the
// port captures those entries into the level snapshot *before* the teardown
// discards them. The capture walks the same linked list and collects the
// entries that would match the `timer_is_local` / `obj_is_local` test the
// real teardown uses.

function captureLocalTimers(state) {
    const base = state.gt?.timer_base;
    if (!base) return null;
    // timer_is_local checks whether the timer's target object lives on the
    // level. Walk the chain and collect the local timers, which are the
    // ones save_timers(RANGE_LEVEL) will unlink.
    const captured = [];
    for (let timer = base; timer; timer = timer.next) {
        // timer_is_local is not exported from timeout.js, but its logic for
        // RANGE_LEVEL is: the timer matches when its target obj is on the
        // level (obj_is_local in timeout.c). The save_timers implementation
        // tests `(range === RANGE_LEVEL) === timer_is_local(current, state)`.
        // Rather than importing and duplicating the local-test, capture every
        // timer that is present before save_timers runs, and let save_timers
        // decide which to keep. We capture all and let getlev splice the
        // level-local subset back in.
        //
        // Simpler: just take a snapshot of the whole timer chain. getlev()
        // restores only the level-local ones, which are exactly the ones
        // save_timers removed from the chain.
        captured.push(timer);
    }
    return captured.length ? captured : null;
}

function captureLocalLights(state) {
    const base = state.gl?.light_base;
    if (!base) return null;
    const captured = [];
    for (let light = base; light; light = light.next) {
        captured.push(light);
    }
    return captured.length ? captured : null;
}

// C ref: save.c saveobjchn() (762-800), the release_data() branch (776-795)
// only. Before an object is freed with the level it belongs to, a svc.context
// pointer that names it -- victual.piece, tin.tin or spbook.book -- is set
// to Null and its o_id kept, so that restobjchn() can recover the pointer
// when the level is read back (restore.c 283-290), and a ball or chain on the
// chain clears uball or uchain through setworn() (790-793). Container
// contents recurse first (774-775). The write and the free have no
// counterpart: the port keeps the objects alive in the level snapshot, and
// nothing walks them from another level.
export function saveobjchn(first, state) {
    const context = state.context;
    for (let otmp = first; otmp; otmp = otmp.nobj) {
        if (otmp.cobj) saveobjchn(otmp.cobj, state);
        if (context?.victual?.piece === otmp) {
            context.victual.o_id = otmp.o_id;
            context.victual.piece = null;
        }
        if (context?.tin?.tin === otmp) {
            context.tin.o_id = otmp.o_id;
            context.tin.tin = null;
        }
        if (context?.spbook?.book === otmp) {
            context.spbook.o_id = otmp.o_id;
            context.spbook.book = null;
        }
        // goto_level()'s unplacebc() takes the ball and chain off the floor
        // before savelev(), except while the hero is swallowed (ball.c
        // unplacebc_core()); then they stay with the level and the hero
        // leaves it unpunished. C's level file keeps the saved owornmask,
        // which find_lev_obj() hands back to setworn() when the hero
        // returns; the port's snapshot holds this object, so it keeps the
        // mask that setworn() clears from it.
        const bcMask = otmp.owornmask & (W_BALL | W_CHAIN);
        if (bcMask) {
            const savedMask = otmp.owornmask;
            setworn(null, bcMask, { state });
            otmp.owornmask = savedMask;
        }
    }
}

// C ref: save.c savemonchn() (884-915): each monster's inventory goes
// through saveobjchn() (897-898), and a released monster that is the
// polearm target hands its m_id to svc.context.polearm (900-903), which
// restmonchn() matches when the level is read back. The ustuck and usteed
// ids (904-907) serve the saved-game path, which this port restores as an
// object graph.
//
// When the chain is written (update_file(), 891-894), every priest forgets
// its temple entry (priest.c forget_temple_entry()), so leaving the level
// and coming back gives a fresh intone and entry message. `writing` and
// `releasing` are C's update_file() and release_data(): an INSURANCE
// checkpoint (do.c save_currentstate()) writes without releasing.
export function savemonchn(first, state, { writing = true, releasing = true } = {}) {
    for (let mtmp = first; mtmp; mtmp = mtmp.nmon) {
        if (writing && mtmp.ispriest) forget_temple_entry(mtmp);
        if (releasing && mtmp.minvent) saveobjchn(mtmp.minvent, state);
        if (releasing) release_polearm_target(mtmp, state);
    }
}

// C ref: save.c savemonchn() 900-903. svc.context.polearm.m_id is never
// cleared afterwards, so restore.js restmonchn() and getlev() point
// polearm.hitmon back at this monster whenever its level is read again.
export function release_polearm_target(mtmp, state) {
    const polearm = state.context?.polearm;
    if (polearm && mtmp === polearm.hitmon) {
        polearm.m_id = mtmp.m_id;
        polearm.hitmon = null;
    }
}

// C ref: save.c savemon() (861-870) and restore.c restmon() (350-357). A
// level file holds each pet's edog droptime and hungrytime relative to the
// turn of the write: savemon() applies moves_to_relative_time() to them, and
// getlev()'s restmon() applies relative_time_to_moves() with the turn of the
// read, so both times advance by the turns the hero spent away. savemon()
// writes every monster on the level's chain (savemonchn()) and every
// remembered monster of a corpse, statue or figurine (saveobj() 740-742),
// including those in monster inventories and container contents. The port's
// level file is the in-memory snapshot, so savelev() subtracts the turn from
// these fields in place (delta = -svm.moves) and getlev() adds the turn of
// its read (delta = +svm.moves).
export function shift_level_edog_times(level, delta) {
    const shiftMonster = (mtmp) => {
        const edog = mtmp?.mextra?.edog;
        if (!edog) return;
        edog.droptime += delta;
        edog.hungrytime += delta;
    };
    const shiftObjects = (first) => {
        for (let otmp = first; otmp; otmp = otmp.nobj) {
            shiftMonster(otmp.oextra?.omonst);
            if (otmp.cobj) shiftObjects(otmp.cobj);
        }
    };
    for (let mtmp = level?.monlist; mtmp; mtmp = mtmp.nmon) {
        shiftMonster(mtmp);
        shiftObjects(mtmp.minvent);
    }
    shiftObjects(level?.objlist);
    shiftObjects(level?.buriedobjlist);
}

// C ref: save.c save_adjust_levelflags() (569-574), which savelev_core()
// calls before writing the level flags (522). The port keeps the converted
// value in the snapshot; restore.js rest_adjust_levelflags() converts it
// back. C converts the live value back after the write (524), which the
// snapshot does not need.
function save_adjust_levelflags(state) {
    const flags = state.level?.flags;
    if (flags) flags.stasis_until = (flags.stasis_until ?? 0) - state.moves;
}

// C ref: save.c savelev_core(). Every level file C writes, a saved level or a
// bones file, holds the level's turn stamps relative to the turn of the
// write: the level flags' stasis_until (save_adjust_levelflags(), 520-522)
// and each pet's edog droptime and hungrytime (savemon() 861-870, reached
// through savemonchn() and saveobj()). Each level write in the port converts
// through this one function, and restore.js rest_level_relative_times() is
// its inverse for each level read. scripts/level-relative-times.test.mjs
// fails when other code calls the conversions it combines.
export function save_level_relative_times(state) {
    save_adjust_levelflags(state);
    shift_level_edog_times(state.level, -state.moves);
}

// C ref: save.c savelev()/savelev_core(), called from do.c goto_level() with
// mode `WRITING | FREEING` or `FREEING`. `ledger` is C's `lev`, the ledger
// number of the level being left. The `FREEING` mode is used when entering the
// endgame or leaving the tutorial: it tears down level-local timers/lights but
// does not mark the level visited or create a restorable level snapshot.
//
// The port extends C's teardown-only savelev with in-memory level
// serialization: before discarding timers and lights, the level's complete
// state is captured into `state._savedLevels[ledger]` so that getlev() can
// restore it when the hero returns. C writes each piece to a binary level
// file; the port keeps the live objects in memory and captures a snapshot
// before teardown removes them.
// C ref: region.c save_regions(), part of the level snapshot.
// C refs: save.c savelevl(), savecemetery().
export function savelev(ledger, state = game, options = {}) {
    const freeing = options === 'FREEING' || options?.mode === 'FREEING';

    // savelev_core() purges the dead before it writes them. dobjsfree() has
    // no port counterpart: go.objs_deleted is written only by obj_extract_self
    // on an object already scheduled for deletion, which nothing in the port
    // does.
    if (!freeing && state.iflags?.purge_monsters) dmonsfree(state);

    if (!freeing) {
        level_info(ledger, state).flags |= VISITED;
        captureObjlistOrder(state.level);
    }

    // ── Capture level state before teardown ──
    //
    // C's savelev_core(WRITING|FREEING) serializes the level to a binary file,
    // then frees the data structures. The port keeps the level objects in
    // memory, so "serialize" means copying the references into a snapshot keyed
    // by ledger number. getlev() reads the snapshot back when the hero returns.
    //
    // Capture timers and lights now, because save_timers(RANGE_LEVEL) and
    // save_light_sources(RANGE_LEVEL) below will unlink the level-local entries
    // from the global chains.
    const allTimersBefore = freeing ? null : captureLocalTimers(state);
    const allLightsBefore = freeing ? null : captureLocalLights(state);

    // "timers and lights must be saved before monsters and objects", says the
    // comment at the same point in C. Order matters there because the freed
    // monsters and objects are what the locality tests read.
    save_timers(RANGE_LEVEL, state);
    save_light_sources(RANGE_LEVEL, state);

    // The timers/lights that save_timers/save_light_sources just unlinked are
    // the level-local ones. Derive them by diffing the before and after chains.
    const survivingTimers = new Set();
    for (let t = state.gt?.timer_base; t; t = t.next) survivingTimers.add(t);
    const levelTimers = allTimersBefore
        ? allTimersBefore.filter((t) => !survivingTimers.has(t))
        : [];

    const survivingLights = new Set();
    for (let l = state.gl?.light_base; l; l = l.next) survivingLights.add(l);
    const levelLights = allLightsBefore
        ? allLightsBefore.filter((l) => !survivingLights.has(l))
        : [];

    // C ref: save.c:542-547 savemonchn(fmon), then saveobjchn() for fobj and
    // the buried list and gb.billobjs (547), in both the WRITING | FREEING
    // and the FREEING mode. Only their svc.context pointer invalidation
    // remains; see saveobjchn() above.
    savemonchn(state.level?.monlist, state, { writing: !freeing });
    saveobjchn(state.level?.objlist, state);
    saveobjchn(state.level?.buriedobjlist, state);
    saveobjchn(state.gb?.billobjs, state);
    const waterlevel = save_waterlevel(null, state, true);

    if (!freeing) {
        // save.c:521-524 save_adjust_levelflags() and savemonchn()'s and
        // saveobjchn()'s savemon() calls (861-870) store relative times.
        save_level_relative_times(state);
        // Store the snapshot. The key is the ledger number of the level.
        state._savedLevels ??= {};
        state._savedLevels[ledger] = {
            level: state.level,
            // save.c:510-513 writes svl.lastseentyp[][] by value.
            lastseentyp: copy_lastseentyp_grid(lastseentyp_grid(state)),
            // save.c:547 saves the used-up unpaid objects with the level.
            billobjs: state.gb?.billobjs ?? null,
            stairs: state.stairs,
            head_engr: state.head_engr,
            omoves: state.moves,         // C: svm.moves saved as svo.omoves
            // track.c save_track() writes the current level's populated track
            // entries before release_data() clears the process-global ring.
            track: state.track
                ? {
                    utcnt: state.track.utcnt,
                    utpnt: state.track.utpnt,
                    utrack: state.track.utrack.map(({ x, y }) => ({ x, y })),
                }
                : null,
            updest: state.updest ? { ...state.updest } : {},
            dndest: state.dndest ? { ...state.dndest } : {},
            timers: levelTimers,
            lights: levelLights,
            waterlevel,
            // save.c:552 save_exclusions(), after save_bubbles().
            exclusion_zones: save_exclusions(state),
        };

        // Mark LFILE_EXISTS so goto_level knows a save exists for this level.
        // C's create_levelfile() sets this flag; the port sets it here because
        // there is no file system and the snapshot is the equivalent of the file.
        level_info(ledger, state).flags |= LFILE_EXISTS;
    }

    // track.c save_track() calls initrack() when savelev() is freeing the
    // level. A newly generated destination therefore starts with no tracks;
    // getlev() restores the saved ring when the hero returns.
    initrack(state);

    // save.c:560-563. release_data() holds in both modes, and
    // clear_level_structures() frees the departing level's exclusion zones;
    // the level's used-up unpaid objects leave with it.
    free_exclusions(state);
    if (state.gb) state.gb.billobjs = null;
    // save.c:561 clear_level_structures() under the same release_data()
    // test. Besides the level map it resets process-global state that
    // getlev() does not restore, such as rect.c's free rectangles, so a
    // special level loaded on a level the hero returns to starts from one
    // whole-map rectangle as it does in C.
    clear_level_structures();
}

// ── dosave / dosave0 — the #save command ──

// C ref: save.c save_msghistory(). Its callback strings follow every other
// serialized game field and preserve the ring's oldest-first order.
export function save_msghistory(state = game) {
    const messages = [];
    let first = true;
    for (let message; (message = tty_getmsghistory(first, state)) != null;
        first = false) {
        messages.push(message.slice(0, BUFSZ - 1));
    }
    return messages;
}

// C ref: save.c dosave():43-70, the #save command. Prompts "Really save?";
// on a yes answer, serializes the game state via dosave0(), prints "Be
// seeing you..." through the exit_nhwindows path, and ends the segment.
export async function dosave(state = game) {
    clearTtyMessageWindow(state);
    // C y_n records its answer; declining save leaves it repeatable.
    if ((await yn_function('Really save?', 'yn', 'n', true, state))
        === 'n') {
        clearTtyMessageWindow(state);
        if ((state.multi ?? 0) > 0) nomul(0, state);
    } else {
        clearTtyMessageWindow(state);
        await ttyPline('Saving...', state);
        if (await dosave0(state)) {
            // C ref: save.c:57-65. program_state.savefile_completed is a C
            // bookkeeping counter with no JS consumer. u.uhp = -1 is the
            // universal game-over indicator.
            state.u.uhp = -1;

            // C ref: save.c:63: finish the message window before farewell.
            await displayPendingTtyMessageWindow(state);
            // C ref: save.c:64 exit_nhwindows(). settty()'s end_screen()
            // clears the screen before the farewell's raw_print(), even when
            // an earlier raw_print() already started the raw output rows.
            tty_exit_nhwindows('Be seeing you...', state);

            // C ref: save.c:65 nh_terminate(EXIT_SUCCESS), which captures
            // the farewell screen and does not return.
            await nh_terminate(state);
        } else {
            // C ref: save.c:66-67. dosave0() returns 0 when the player
            // declines to overwrite an old save file or the save file cannot
            // be created; the game goes on.
            await docrt();
        }
    }
    return ECMD_OK;
}

// C ref: save.c dosave0():74-233. Undoes date-dependent luck adjustments
// made at startup, serializes game state to VFS storage, and returns 1 on
// success. The C version writes a binary save file; the JS port writes a
// JSON snapshot to the VFS, which dorestore() in a future segment reads
// back.
//
// Many C-side operations have no JS counterpart:
//   - notice_mon_off/on() — the port has no mon_warning display
//   - iflags.save_uswallow/save_uinwater/save_uburied — no hangup handler
//   - program_state.something_worth_saving — always true in the port
//   - opening/closing the binary save file — replaced by playgroundWriteFile()
//   - store_version/store_plname — part of the JSON snapshot
//   - set_ustuck(0), u.usteed = 0 — post-serialization cleanup only
export async function dosave0(state = game) {
    // C ref: save.c:86. A hangup save could arrive mid-prayer.
    state.u.uinvulnerable = 0;
    // C ref: save.c:98 done_object_cleanup(). Besides objects in transit,
    // this puts a swallowed Punished hero's ball and chain, which
    // mhitu.c gulpmu() took off the floor, back on the map under the
    // engulfer, so the saved level holds them as floor objects.
    await done_object_cleanup(state);

    // C ref: save.c:100-103. set_savefile_name(TRUE) rebuilds gs.SAVEF
    // (js/files.js) from the hero's current name, so a hero renamed since
    // startup is saved under the new name, and end.c panic()'s
    // set_error_savefile() ".e" is overwritten: a panic save is a regular
    // one. program_state.something_worth_saving is always set in the port.
    set_savefile_name(state);
    if (!have_savefile_name(state)) return 0;

    // C ref: save.c:111-124, under HUP (no hangup has arrived) and
    // iflags.window_inited (panic() has not closed the windows). An old save
    // file exists when a debug or explore mode restore kept it
    // (unixmain.c:266-273 restores its permissions); otherwise dorecover()
    // or the keep-save question deleted it. Declining to overwrite leaves the
    // old file in place and saves nothing. nh_uncompress(), nh_sfconvert()
    // and nh_compress() have no VFS counterpart.
    const windowsUp = !state.program_state?.done_hup
        && Boolean(state.iflags?.window_inited);
    if (windowsUp && open_savefile(state) != null) {
        clearTtyMessageWindow(state);
        // pline.c There() adds only the prefix "There ".
        await ttyPline('There seems to be an old save file.', state);
        if ((await yn_function('Overwrite the old file?', 'yn', 'n', true,
            state)) === 'n') {
            return 0;
        }
    }

    // C ref: save.c:126-133. HUP mark_synch() is an fflush() with no JS
    // counterpart. create_savefile()'s creat() fails where the judge's APFS
    // volume refuses the name (js/files.js playgroundCanCreate()); C then
    // reports it, unless a hangup has arrived, unlinks the name and saves
    // nothing, so the luck adjustments below are not made.
    if (!savefile_creatable(state)) {
        if (!state.program_state?.done_hup)
            await ttyPline('Cannot open save file.', state);
        delete_savefile(state);
        return 0;
    }

    // C ref: save.c:142-145. Undo date-dependent luck adjustments made at
    // startup time in moveloop_preamble(). The session exercises the
    // Friday-13th path: change_luck(-1) was applied at startup, so
    // change_luck(1) here restores the base value.
    if (state.flags?.moonphase === FULL_MOON) {
        change_luck(-1, state);
    }
    if (state.flags?.friday13) {
        change_luck(1, state);
    }

    // C ref: save.c:146-147: `if (iflags.window_inited) HUP
    // clear_nhwindow(WIN_MESSAGE);` retires Saving before serializing.
    if (windowsUp) clearTtyMessageWindow(state);

    // C ref: save.c:168 savelev(nhfp, ledger_no(&u.uz)). savelev_core()
    // first purges the monsters that died since movemon() last did
    // (save.c:487-488), so the file holds none of them. Of its writes, only
    // the VISITED mark (savelev_core():493-494) reaches state that
    // savegamestate() then saves, through save_dungeon()'s level_info.
    if (state.iflags?.purge_monsters) dmonsfree(state);
    level_info(ledger_no(state.u.uz, state), state).flags |= VISITED;

    // C ref: save.c:168 savelev() writes fmon through savemonchn(), and
    // savegamestate():307 writes gm.migrating_mons the same way. Both
    // writes reset every priest's temple-entry counters
    // (priest.c forget_temple_entry()), so a restored game gives a fresh
    // intone and entry message on the next temple entry. The rest of those
    // savemonchn() calls, apart from the polearm target below, has no
    // counterpart in the snapshot below.
    // Both are FREEING writes, so a monster that is the polearm target also
    // leaves its m_id in svc.context.polearm (save.c 900-903) for restore.c
    // restmonchn() to match.
    for (const chain of [state.level?.monlist, state.gm?.migrating_mons]) {
        for (let mtmp = chain; mtmp; mtmp = mtmp.nmon) {
            if (mtmp.ispriest) forget_temple_entry(mtmp);
            release_polearm_target(mtmp, state);
        }
    }

    // C ref: save.c:168-169 savelev() + savegamestate(). The port serializes
    // the game state as a JSON snapshot to VFS storage. The binary format
    // C uses (struct-by-struct with Sfo_ macros) is replaced by a single
    // JSON blob containing the fields the restore path will need.
    //
    // Game state has shared references as well as cycles. The snapshot
    // serializer preserves those links so a saved floor object remains the
    // same object in every chain and map cell that points to it, and the
    // monster and object chains keep C's order through their nmon and nobj
    // links.
    // C ref: save.c savegamestate(): youmonst isn't saved, so the hero's
    // disguise (a mimic hiding via #monster) rides in u.uspare1, cleared
    // once written.
    const ym = state.youmonst ?? {};
    state.u.uspare1 = ((ym.mappearance ?? 0) << 8) | (ym.m_ap_type ?? 0);
    const snapshot = serializeGameState(state);
    create_savefile(serializeSnapshot(snapshot), state);
    state.u.uspare1 = 0;

    return 1;
}

// Serialize the game state into a plain object suitable for JSON.stringify.
// The fields mirror what C's savegamestate() (save.c:265-333) writes: the
// hero struct, flags, moves, context, inventory, level data, dungeon state,
// and related subsystems. Non-serializable values (functions, display
// handles) are excluded by serializeSnapshot().
// C ref: o_init.c savenames(); the port replaces the save format.
// C ref: save.c store_plname_in_file(), the snapshot holds every value the
// header encodes (plname, urole, urace, flags.female, u.ualign, wizard,
// discover); js/files.js plname_from_file() rebuilds the header from them.
function serializeGameState(state) {
    const snapshot = {
        // C ref: savegamestate() fields in save.c:265-333 order
        nhuuid: state.svn.nhuuid,
        msghistory: save_msghistory(state),
        moves: state.moves,
        flags: state.flags,
        u: state.u,
        context: state.context,
        plname: state.plname,
        pl_character: state.pl_character,
        urole: state.urole,
        urace: state.urace,
        // Level and dungeon state
        level: state.level,
        // savelev() of the hero's level writes svl.lastseentyp[][].
        lastseentyp: lastseentyp_grid(state),
        // C ref: save.c savelev_core():547 saveobjchn(&gb.billobjs) writes
        // the hero's level's used-up unpaid objects; getlev() reads them
        // back at restore.c:1173.
        billobjs: state.gb?.billobjs ?? null,
        // C ref: save.c savelev_core():517 save_stairs() writes the current
        // level's gs.stairs list, head first, after the map. rest_stairs()
        // in js/restore.js reads it back.
        stairs: state.stairs,
        // C ref: save.c savelev_core():515-516 writes svu.updest and
        // svd.dndest right after the stairs.
        updest: state.updest ?? {},
        dndest: state.dndest ?? {},
        // C ref: save.c savelev_core():612 save_waterlevel() writes the
        // Plane of Water's or Air's bubbles with the hero's level; it is an
        // empty marker everywhere else.
        waterlevel: save_waterlevel(null, state),
        // C ref: save.c:552 save_exclusions() writes the hero's level's
        // exclusion zones after its bubbles.
        exclusion_zones: save_exclusions(state),
        dungeon_topology: state.dungeon_topology,
        n_dgns: state.n_dgns,
        dungeons: state.dungeons,
        branches: serializeBranches(state.branches),
        // C ref: dungeon.c save_dungeon():172-177 writes svl.level_info for
        // ledgers 0 to maxledgerno() - 1, so the last ledger's entry is not
        // in the file, and then svi.inv_pos.
        level_info: save_level_info(state),
        inv_pos: state.inv_pos,
        specialLevels: serializeSpecialLevels(state.specialLevels),
        tune: state.tune,
        // Inventory and objects
        invent: state.invent,
        // C ref: save.c savegamestate():303-304 save_bc(), right after the
        // inventory.
        bc_objs: save_bc(state),
        // C ref: save.c savegamestate():306-307 saveobjchn(gm.migrating_objs)
        // and savemonchn(gm.migrating_mons), right after the inventory and
        // any dangling ball and chain.
        migrating_objs: state.gm?.migrating_objs ?? null,
        migrating_mons: state.gm?.migrating_mons ?? null,
        // Equipment state: setworn() sets the game-level pointers and the
        // restore path scans owornmask to rebuild them. gu.unweapon is left
        // out: restore.c restgamestate():694-700 sets it again from the
        // restored weapon. head_engr is the engraving chain on this level.
        // lastinvnr is left out: decl.h marks gl.lastinvnr
        // "never saved&restored", so a restored game resumes from decl.c's 51.
        head_engr: state.head_engr,
        // Artifact tracking: artidisco records which artifacts the hero has
        // identified; artiexist records which exist in the game.
        artidisco: state.artidisco,
        artiexist: state.artiexist,
        // Object catalog: init_objects() shuffles descriptions using RNG, so
        // the shuffled state must be saved for discovery display to work.
        // Each entry's oc_name_idx, oc_descr_idx, and oc_prob capture the
        // per-game shuffle, while discovery bits record what the hero knows.
        objects: state.objects,
        // svb.bases maps each object class to its first object index.
        bases: state.svb?.bases,
        // Discovery log: which object types the hero has identified.
        disco: state.svd?.disco,
        // C ref: save.c savegamestate():323-324 writes svp.pl_fruit, then
        // savefruitchn() writes the fruit chain.
        pl_fruit: state.svp?.pl_fruit,
        ffruit: savefruitchn(state),
        // Game subsystems
        // C ref: save.c savegamestate():317-319 writes svs.spl_book[].
        spl_book: state.svs?.spl_book,
        mvitals: state.mvitals,
        // C ref: dungeon.c save_dungeon():179-186 writes each mapseen with
        // save_mapseen(), which stores its branch as an index.
        mapseenchn: (state.svm?.mapseenchn ?? []).map((mptr) =>
            save_mapseen(mptr, state)),
        // C savegamestate() writes global timers and light sources before the
        // inventory chains. Keep timer/light object arguments aliased to those
        // saved objects so callbacks such as end_burn() find their source.
        // C ref: save.c savelev_core():539-540 save_timers(RANGE_LEVEL) and
        // save_light_sources(RANGE_LEVEL) write the hero's level's timers and
        // light sources, in chain order, and savegamestate():296-297 write
        // the rest with RANGE_GLOBAL.
        // C ref: timeout.c save_timers() writes svt.timer_id ahead of the
        // RANGE_GLOBAL timers, so a restored game keeps numbering from it.
        // C ref: save.c savegamestate():293 save_killers() writes svk.killer
        // and its delayed-killer chain before the global timers.
        killers: save_killers(state),
        timer_id: state.svt.timer_id,
        level_timers: maybe_write_timer(RANGE_LEVEL, state),
        timers: maybe_write_timer(RANGE_GLOBAL, state),
        level_lights: light_sources_in_range(RANGE_LEVEL, state),
        lights: light_sources_in_range(RANGE_GLOBAL, state),
        // C ref: save.c savegamestate():316 Sfo_q_score(&svq.quest_status).
        quest_status: state.svq.quest_status,
        // Hero identity and timing
        // C ref: save.c savegamestate():288 writes ubirthday as the
        // local yyyymmddhhmmss string, not as a time_t.
        ubirthday: yyyymmddhhmmss(state, state.ubirthday),
        urealtime: state.urealtime,
        track: state.track,
        // C save.c:save_gamelog() serializes each gg.gamelog_line before
        // releasing the linked list. Preserve order, turn, flags, and text;
        // the restore path recreates the canonical in-memory list.
        // phase2/extensions/API.md, "Loading" and "Persistence": the save
        // names the modules enabled in the game, which a restore loads
        // before it reads the rest, and keeps each one's api.state map.
        extensions: {
            enabled: [...(state.extensions?.enabled ?? [])],
            moduleState: structuredClone(state.extensions?.moduleState ?? {}),
        },
        gamelog: state.gamelog?.map((entry) => ({
            turn: entry.turn,
            flags: entry.flags,
            text: entry.text,
        })) ?? [],
    };
    // save.c savegamestate():321 saves Oracle count/offsets after artifacts.
    save_oracles(snapshot, state);
    // C ref: save.c dosave0():190-218, after savegamestate(): every other
    // level whose file exists is read with getlev() and written back after
    // its ledger number.
    snapshot.otherLevels = save_other_levels(state);
    return snapshot;
}

// C ref: save.c savefruitchn() (951-971): every fruit whose fid is not
// negative, in chain order. savebones() has negated the fid of each fruit no
// object on the bones level names. restore.js loadfruitchn() reads it back.
export function savefruitchn(state) {
    const saved = [];
    for (let f = state.gf?.ffruit ?? null; f; f = f.nextf) {
        if (f.fid >= 0) saved.push({ fname: f.fname, fid: f.fid });
    }
    return saved;
}

// C ref: save.c save_bc() (696-722), with the gl.looseball and gl.loosechain
// that dosave0():166-167 sets just before savelev(): a ball or chain that is
// free while the hero is swallowed (hack.h BALL_IN_MON and CHAIN_IN_MON) is
// written in its own chain, ball first. dosave0()'s done_object_cleanup() has
// already put a free chain and its ball on the floor, so the chain is
// normally empty. restore.js dorestore() reads it back.
function save_bc(state) {
    const swallowed = Boolean(state.u?.uswallow);
    const looseball = swallowed && state.uball?.where === OBJ_FREE
        ? state.uball : null;
    const loosechain = swallowed && state.uchain?.where === OBJ_FREE
        ? state.uchain : null;
    let bc_objs = null;
    if (loosechain) {
        loosechain.nobj = bc_objs;
        bc_objs = loosechain;
    }
    if (looseball) {
        looseball.nobj = bc_objs;
        bc_objs = looseball;
    }
    return bc_objs;
}

// C ref: dungeon.c save_dungeon():172-176. `count = maxledgerno()` and the
// loop's `i < count` leave out the entry for ledger maxledgerno() itself.
function save_level_info(state) {
    const count = maxledgerno(state);
    const saved = [];
    for (let i = 0; i < count; i++)
        saved.push({ flags: state.svl?.level_info?.[i]?.flags ?? 0 });
    return saved;
}

// C ref: save.c dosave0():190-218. u.uz is zeroed for the loop, so the
// getlev() of each level runs no elapsed-time catch-up (restore.c
// 1200-1201) and only reads the level back; savelev() then writes it with
// its own timestamp kept (save.c:556-559, svo.omoves), so the level's
// idle time survives, while save_regions() stamps its regions with
// svm.moves (`regionMoves`, region.c's region-tmstamp). The level snapshot that savelev() kept when
// the hero left (`state._savedLevels`) is this port's level file.
function save_other_levels(state) {
    const current = ledger_no(state.u.uz, state);
    const levels = [];
    for (let ltmp = 1; ltmp <= maxledgerno(state); ltmp++) {
        if (ltmp === current) continue;
        if (!(level_info(ltmp, state).flags & LFILE_EXISTS)) continue;
        const saved = state._savedLevels?.[ltmp];
        // dosave0() gives up the save with done(TRICKED) when a level file
        // will not open (save.c:202-210); the port keeps the flag and the
        // snapshot together, so a missing one is a port defect.
        if (!saved)
            throw new Error(`dosave0: no saved level for ledger ${ltmp}`);
        rest_saved_level_regions(saved.level, saved.regionMoves ?? saved.omoves, state.moves);
        levels.push({ ledger: ltmp, ...saved, regionMoves: state.moves });
    }
    return levels;
}

// Serialize the special-level chain as the JS array representation. Restore
// rebuilds its `.next` overlay after the JSON snapshot is read.
// C ref: save.c savelevchn(); the port replaces the save format.
function serializeSpecialLevels(levels) {
    if (!levels) return null;
    return levels.map((entry) => {
        if (!entry) return null;
        const { next: _, ...rest } = entry;
        return rest;
    });
}

// Save the fobj traversal order on the level object for getlev()'s
// grid-derived rebuildObjectList() when the hero returns to a level kept in
// memory. This matches C's restobjchn() ordering and keeps routines such as
// dog_goal() deterministic.
function captureObjlistOrder(level) {
    if (!level) return;
    const order = [];
    for (let obj = level.objlist; obj; obj = obj.nobj) {
        if (obj.o_id != null) order.push(obj.o_id);
    }
    if (order.length) level._objlistOrder = order;
}

// Serialize branches using the JS array representation. Restore rebuilds
// the C linked-list `.next` overlay from this list.
function serializeBranches(branches) {
    if (!branches) return null;
    return branches.map((entry) => {
        if (!entry) return null;
        const { next: _, ...rest } = entry;
        return rest;
    });
}
