// wizcmds.js -- the wizard-mode extended commands.
// C refs: src/wizcmds.c makemap_unmakemon(), makemap_remove_mons(),
// wiz_map(), wiz_genesis(), wiz_level_change(), wiz_level_tele(), wiz_wish(),
// wiz_identify(), wiz_polyself(), wiz_intrinsic(), wiz_kill(), and
// wiz_makemap(), among the rows cmd.c dispatches here.

import { cmd_from_func } from './command_bindings.js';
import { NO_COLOR } from './terminal.js';
import { engr_stats, engraving_sanity_check } from './engrave.js';
import { light_sources_sanity_check, light_stats } from './light.js';
import { property_by_index, timer_sanity_check, timer_stats } from './timeout.js';
import { region_stats } from './region.js';
import { size_wseg } from './worm.js';
import { FIRST_OBJECT, NUM_OBJECTS, MAXOCLASSES, OBJ_NAME } from './objects.js';
import { MAX_GLYPH } from './glyph_offsets.js';
import { NUMMONS } from './monsters.js';
import { MAXPCHARS, S_vbeam, S_rslant, known_handling } from './symbols.js';
import { fill_glyphid_cache, free_glyphid_cache, glyphid_cache_status, wizcustom_glyphids } from './glyphs.js';
import { mstrength } from './mondata.js';
import { memoryLayout } from './wizcmds_data.js';
import {
    ARTICLE_A, ARTICLE_THE, ARTICLE_YOUR,
    ARM,
    BLINDED,
    COLNO, ROWNO, COULD_SEE, IN_SIGHT, TEMP_LIT, BUFSZ, NEUTRAL,
    CORR, SDOOR, WM_MASK, IS_WALL, IS_ROOM, IS_DOOR,
    CONFUSION,
    DEAF,
    DIED,
    ECMD_OK,
    ECMD_CANCEL,
    G_EXTINCT,
    FIRE_RES,
    FLYING,
    GLIB,
    HALLUC,
    HALLUC_RES,
    KILLED_BY,
    LEVITATION,
    FEATURE_NOTICE_VER,
    MAXULEV,
    NHL_SB_SAFE, NHL_SB_DEBUGGING,
    PICK_ANY, PICK_NONE, PRIMARYSET,
    POLY_CONTROLLED,
    PROT_FROM_SHAPE_CHANGERS,
    SICK,
    SICK_NONVOMITABLE,
    SICK_VOMITABLE,
    SLIMED,
    STONED,
    STONE,
    STUNNED,
    SUPPRESS_IT, SUPPRESS_HALLUCINATION, SUPPRESS_SADDLE,
    TIMEOUT,
    VOMITING,
    WARN_OF_MON,
    WWALKING,
    XKILL_NOMSG,
    has_mgivenname, MGIVENNAME, MM_NOMSG, MIGR_RANDOM, MIGR_EXACT_XY,
    MON_ENDGAME_MIGR, MON_LIMBO, MON_MIGRATING, MON_OFFMAP,
    u_at, Upolyd,
} from './const.js';
import { losexp, pluslvl } from './exper.js';
import { rumor_check } from './rumors.js';
import { body_part, float_vs_flight, polyself } from './polyself.js';
import { create_particular } from './read.js';
import { getlin, select_menu, add_menu_heading } from './windows.js';
import { game } from './gstate.js';
import { done, panic } from './end.js';
import { minimal_monnam, mon_nam, x_monnam } from './do_name.js';
import { dmonsfree, makemon_runtime } from './makemon_create.js';
import { rndmonst } from './makemon.js';
import { keepdogs, migrate_to_level } from './dog.js';
import { AD_PHYS, G_UNIQ, PM_GRID_BUG, PM_SAMURAI } from './monsters.js';
import { note_unported } from './unported.js';
import { load_lua } from './nhlua.js';
import { coreRandom } from './rng.js';
import {
    getdir, levltyp, makemap_prepost, paranoid_query, y_n,
    yn_function, ynq,
} from './cmd.js';
import { hurtle, mhurtle } from './dothrow.js';
import { check_invent_gold, display_inventory } from './invent.js';
import {
    notice_mon_off, notice_mon_on, pooleffects,
    may_dig,
} from './hack.js';
import { mon_sanity_check, mongone_async, monkilled, rescham, usmellmon, xkilled } from './mon.js';
import { atoi, dist2, encodeUtf8Text, textBytes, mungspaces, strncmpi, upstart, truncateByteString, lcase } from './hacklib.js';
import { encumber_msg } from './pickup.js';
import { level_tele } from './teleport.js';
import {
    displayPendingTtyMessageWindow,
    emitQueuedNotices,
    printQueued,
    ttyPline,
} from './tty_message.js';
import { impossible, impossible_printer } from './pline.js';
import { finish_steps } from './source_steps.js';
import { displayTtyTextWindow } from './tty_menu.js';
import { makewish } from './zap.js';
import { canspotmon, docrt, glyph_at, glyph_is_invisible, glyph_is_monster,
    glyph_is_cmap, glyph_is_cmap_zap, glyph_to_cmap, glyph_to_mon, glyph_is_object, glyph_to_obj, NO_GLYPH,
    glyphmap_base_fields, map_engraving, map_invisible_async, map_trap, unmap_invisible_async } from './display.js';
import { do_mapping, findit } from './detect.js';
import { overview_stats, In_W_tower_steps, on_level, print_dungeon,
    depth, get_level, Is_botlevel, ledger_no,
    Is_special, Invocation_lev, On_W_tower_level,
} from './dungeon.js';
import { DEFAULT_PRIMARY_SYMBOLS } from './symbol_data.js';
import { S_fountain, S_sink } from './symbols.js';
import { mklev } from './mklev.js';
import {
    incr_itimeout, make_blinded, make_deaf, make_glib, make_hallucinated,
    make_sick, make_slimed, make_stunned,
    make_stoned, make_vomiting,
} from './potion.js';
import {
    flip_level,
    flip_level_rnd,
    load_special,
    lspo_reset_level,
    lspo_finalize_level,
} from './sp_lev.js';
import { getpos } from './getpos.js';
import { m_at } from './monst.js';
import { monsndx, nonliving, olfaction } from './mondata.js';
import { setpaid } from './shk.js';
import { HConfusion, HHallucination, Underwater } from './youprop.js';
import { check_wornmask_slots } from './worn.js';
import { obj_sanity_check } from './mkobj.js';
import { bc_sanity_check } from './ball.js';
import { trap_sanity_check } from './trap.js';
import { does_block, get_viz_clear } from './vision.js';
import { dungeon_at } from './dungeon_table.js';

// C refs: wizcmds.c makemap_unmakemon() and makemap_remove_mons().
async function makemap_unmakemon(monster, migratory, state) {
    const mndx = monsndx(monster.data);
    const mvitals = state.svm?.mvitals ?? state.mvitals;
    const vital = mvitals?.[mndx];
    if (!vital)
        throw new Error('makemap_unmakemon requires initialized monster vital data');

    // wizcmds.c clears G_EXTINCT so a unique monster can be generated on the
    // replacement level, then decrements the birth count for every removal.
    if (monster.data.geno & G_UNIQ) vital.mvflags &= ~G_EXTINCT;
    if (vital.born) vital.born--;

    // A vault guard can be parked at <0,0> and already marked dead; clearing
    // isgd lets mongone() detach it instead of taking the vault death branch.
    if (monster.isgd) {
        monster.isgd = false;
    } else if (monster.mhp < 1) {
        return;
    } else if (monster.isshk
        && on_level(state.u.uz, monster.mextra.eshk.shoplevel)) {
        setpaid(monster, state);
    }

    if (migratory) {
        // A selected resident leaves migrating_mons but must join fmon until
        // dmonsfree() accounts for its removal, just as C does.
        state.level.monlist ??= null;
        monster.mstate = (monster.mstate ?? 0) | MON_OFFMAP;
        monster.mstate &= ~(MON_MIGRATING | MON_LIMBO | MON_ENDGAME_MIGR);
        monster.nmon = state.level.monlist;
        state.level.monlist = monster;
    }

    await mongone_async(monster, { state });
}

export async function makemap_remove_mons(state = game) {
    state.level.monlist ??= null;
    state.gm ??= {};

    // C keepdogs(TRUE) transfers tame pets before replacing the level.
    await keepdogs(true, { state });

    for (let monster = state.level.monlist; monster;) {
        const next = monster.nmon;
        if (monster.mhp >= 1)
            await makemap_unmakemon(monster, false, state);
        monster = next;
    }

    let previous = null;
    for (let monster = state.gm.migrating_mons ?? null; monster;) {
        const next = monster.nmon;
        const mextra = monster.mextra;
        const hasLevelSpecificHome = mextra && (
            (monster.isshk && on_level(state.u.uz, mextra.eshk.shoplevel))
            || (monster.ispriest && on_level(state.u.uz, mextra.epri.shrlevel))
            || (monster.isgd && on_level(state.u.uz, mextra.egd.gdlevel))
        );
        if (hasLevelSpecificHome) {
            if (previous) previous.nmon = next;
            else state.gm.migrating_mons = next;
            await makemap_unmakemon(monster, true, state);
        } else {
            previous = monster;
        }
        monster = next;
    }

    dmonsfree(state);
    if (state.level.monlist) {
        await impossible("makemap_remove_mons: 'fmon' did not get emptied?",
            state);
    }
}

// C ref: wizcmds.c wiz_show_wmodes() (657-689). The canonical interface
// in options.js is tty, matching the recorder's active WINDOWPORT(tty).
// The existing text window owns create/putstr/display(TRUE)/destroy.
export async function wiz_show_wmodes(state = game, env = {}) {
    const lines = [{ text: '' }]; // Source tty-only blank top line.
    for (let y = 0; y < ROWNO; y++) {
        let row = '';
        for (let x = 0; x < COLNO; x++) {
            const location = state.level.at(x, y);
            if (u_at(x, y, state)) row += '@';
            else if (IS_WALL(location.typ) || location.typ === SDOOR)
                row += String(location.flags & WM_MASK);
            else if (location.typ === CORR) row += '#';
            else if (IS_ROOM(location.typ) || IS_DOOR(location.typ)) row += '.';
            else row += 'x';
        }
        lines.push({ text: row.slice(1) }); // Column zero is off screen; never trim rows.
    }
    await (env.window ?? displayTtyTextWindow)(state, lines);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_map_levltyp() (693-835). The recorder and options.js
// expose only tty, whose text window begins with a blank top line.
export async function wiz_map_levltyp(state = game, env = {}) {
    const lines = [{ text: '' }];
    for (let y = 0; y < ROWNO; y++) {
        let row = '';
        for (let x = 1; x < COLNO; x++) {
            const terrain = state.level.at(x, y).typ;
            row += terrain === STONE && !may_dig(x, y, state) ? '*'
                : String.fromCharCode(terrain < 10 ? '0'.charCodeAt(0) + terrain
                    : terrain < 36 ? 'a'.charCodeAt(0) + terrain - 10
                        : 'A'.charCodeAt(0) + terrain - 36);
        }
        if (state.level.at(0, y).typ !== STONE || may_dig(0, y, state))
            row += '!';
        lines.push({ text: row });
    }

    const level = state.u.uz;
    const special = Is_special(level, state);
    let dsc = `D:${level.dnum},L:${level.dlevel}`;
    if (special) {
        dsc += ` "${special.proto}"`;
        if (special.flags.maze_like) dsc += ' mazelike';
        if (special.flags.hellish) dsc += ' hellish';
        if (special.flags.town) dsc += ' town';
        if (special.flags.rogue_like) dsc += ' roguelike';
    }
    const flags = state.level.flags;
    if (flags.nfountains)
        dsc += ` ${String.fromCharCode(DEFAULT_PRIMARY_SYMBOLS[S_fountain])}:${flags.nfountains}`;
    if (flags.nsinks)
        dsc += ` ${String.fromCharCode(DEFAULT_PRIMARY_SYMBOLS[S_sink])}:${flags.nsinks}`;
    if (flags.has_vault) dsc += ' vault';
    if (flags.has_shop) dsc += ' shop';
    if (flags.has_temple) dsc += ' temple';
    if (flags.has_court) dsc += ' throne';
    if (flags.has_zoo) dsc += ' zoo';
    if (flags.has_morgue) dsc += ' morgue';
    if (flags.has_barracks) dsc += ' barracks';
    if (flags.has_beehive) dsc += ' hive';
    if (flags.has_swamp) dsc += ' swamp';
    if (flags.noteleport) dsc += ' noTport';
    if (flags.hardfloor) dsc += ' noDig';
    if (flags.nommap) dsc += ' noMMap';
    if (!flags.hero_memory) dsc += ' noMem';
    if (flags.shortsighted) dsc += ' shortsight';
    if (flags.graveyard) dsc += ' graveyard';
    if (flags.is_maze_lev) dsc += ' maze';
    if (flags.is_cavernous_lev) dsc += ' cave';
    if (flags.arboreal) dsc += ' tree';
    if (flags.sokoban_rules) dsc += ' sokoban-rules';
    if (Invocation_lev(level, state)) dsc += ' invoke';
    if (On_W_tower_level(level, state)) dsc += ' tower';
    // dungeon.h macros read this caller's topology, rather than the module
    // singleton used by the historical const.js macro adapters.
    const knox = state.knox_level;
    if (level.dnum === 0) dsc += ' dungeon';
    else if (level.dnum === state.mines_dnum) dsc += ' mines';
    else if (level.dnum === state.sokoban_dnum) dsc += ' sokoban';
    else if (level.dnum === state.quest_dnum) dsc += ' quest';
    else if (knox && (knox.dnum || knox.dlevel) && on_level(level, knox))
        dsc += ' ludios';
    else if (level.dnum === 1) dsc += ' gehennom';
    else if (level.dnum === state.tower_dnum) dsc += ' vlad';
    else if (level.dnum === state.astral_level.dnum) dsc += ' endgame';
    else {
        let brname = dungeon_at(level.dnum, state).dname;
        if (!brname) brname = 'unknown';
        if (!strncmpi(brname, 'the ', 4)) brname = brname.slice(4);
        dsc += ` ${brname}`;
    }
    lines.push({ text: truncateByteString(dsc, COLNO - 1) });
    await (env.window ?? displayTtyTextWindow)(state, lines);
}

// C ref: wizcmds.c wiz_levltyp_legend() (841-877). Reuse cmd.c's canonical
// levltyp array, including the unreachable label and odd-count padding.
export async function wiz_levltyp_legend(state = game, env = {}) {
    const lines = [{ text: '#terrain encodings:' }, { text: '' }];
    const last = levltyp.length & ~1;
    let buf = '';
    for (let i = 0; i < last / 2; i++) {
        for (let j = i; j < last; j += last / 2) {
            const dsc = levltyp[j];
            const code = !dsc ? ' ' : dsc.startsWith('unreachable') ? '*'
                : String.fromCharCode(j < 10 ? '0'.charCodeAt(0) + j
                    : j < 36 ? 'a'.charCodeAt(0) + j - 10
                        : 'A'.charCodeAt(0) + j - 36);
            buf += ` ${code} - ${dsc.padEnd(28)}`;
            if (j > i) {
                lines.push({ text: buf });
                buf = '';
            }
        }
    }
    await (env.window ?? displayTtyTextWindow)(state, lines);
}

// C ref: wizcmds.c wiz_show_seenv() (576-617). Each map cell occupies two
// columns; C narrows a full-width crop by one cell to avoid an 80-byte row.
export async function wiz_show_seenv(state = game, env = {}) {
    let startx = Math.max(1, state.u.ux - Math.trunc(COLNO / 4));
    const stopx = Math.min(startx + Math.trunc(COLNO / 2), COLNO);
    if (stopx - startx === Math.trunc(COLNO / 2)) startx++;
    const lines = [];
    for (let y = 0; y < ROWNO; y++) {
        let row = '';
        for (let x = startx; x < stopx; x++) {
            if (u_at(x, y, state)) {
                row += '@@';
            } else {
                const v = state.level.at(x, y).seenv & 0xff;
                row += v === 0 ? '  ' : v.toString(16).padStart(2, '0');
            }
        }
        lines.push({ text: row.replace(/ +$/u, '') });
    }
    await (env.window ?? displayTtyTextWindow)(state, lines);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_show_vision() (621-653). The text-window wrapper
// owns create/putstr/display/destroy; read the current vision bits directly
// and await its blocking dismissal before returning the command result.
export async function wiz_show_vision(state = game, env = {}) {
    const lines = [
        { text: `Flags: 0x${COULD_SEE.toString(16)} could see, 0x${IN_SIGHT.toString(16)} in sight, 0x${TEMP_LIT.toString(16)} temp lit` },
        { text: '' },
    ];
    for (let y = 0; y < ROWNO; y++) {
        let row = '';
        for (let x = 1; x < COLNO; x++) {
            if (u_at(x, y, state)) {
                row += '@';
            } else {
                const v = state.viz_array[y][x];
                row += v === 0 ? ' ' : String.fromCharCode('0'.charCodeAt(0) + v);
            }
        }
        lines.push({ text: row.replace(/ +$/u, '') });
    }
    await (env.window ?? displayTtyTextWindow)(state, lines);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_makemap() (156-173). Keep the original tower flag
// across teardown, generation and arrival; goto_level's entry effects do not
// belong to replacement levels. The existing pre/post owner records its gaps.
export async function wiz_makemap(state = game) {
    if (state.wizard) {
        const was_in_W_tower = await finish_steps(
            In_W_tower_steps(state.u.ux, state.u.uy, state.u.uz, state),
            impossible_printer(state));
        await makemap_prepost(true, was_in_W_tower, state);
        await mklev();
        await makemap_prepost(false, was_in_W_tower, state);
    } else {
        await ttyPline("Unavailable command 'wizmakemap'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_map() (176-198), the #wizmap command and its C('f')
// binding. The temporary clearing of HConfusion and HHallucination keeps
// detect.c do_mapping() in its ordinary, unconfused branch. The source walks
// traps before engravings, then maps the level, and restores both properties
// after notice_mon_on().
export async function wiz_map(state = game) {
    if (state.wizard) {
        const save_Hconf = HConfusion(state.u);
        const save_Hhallu = HHallucination(state.u);

        notice_mon_off(state);
        state.u.uprops[CONFUSION].intrinsic = 0;
        state.u.uprops[HALLUC].intrinsic = 0;
        for (const trap of state.level.traps) {
            trap.tseen = 1;
            await printQueued(map_trap(trap, true, state));
        }
        for (let engraving = state.head_engr;
            engraving;
            engraving = engraving.nxt_engr) {
            await printQueued(map_engraving(engraving, true, state));
        }
        await do_mapping(state);
        notice_mon_on(state);
        state.u.uprops[CONFUSION].intrinsic = save_Hconf;
        state.u.uprops[HALLUC].intrinsic = save_Hhallu;
    } else {
        await ttyPline("Unavailable command 'wizmap'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_detect() (229-236), the #wizdetect extended command.
// Like doapply's uncursed Bell branch, this discards findit's integer result.
export async function wiz_detect(state = game, env = {}) {
    if (state.wizard) {
        await findit(state, env);
    } else {
        await ttyPline("Unavailable command 'wizdetect'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_where() (218-225), the #wizwhere command. The
// informational print_dungeon() call deliberately passes bymenu=false; it
// owns the NHW_MENU text window and its acknowledgement before returning.
export async function wiz_where(state = game) {
    if (state.wizard) {
        await print_dungeon(state, { bymenu: false });
    } else {
        await ttyPline("Unavailable command 'wizwhere'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_wish() (31-44), the #wizwish command.
//
// The saved flags.verbose is what keeps "You may wish for an object." off the
// screen: zap.c:6326 prints it for every other caller of makewish(), and this
// one alone suppresses it. Restoring the flag rather than skipping the line
// matters because potion.c:2809, sit.c:110, sit.c:251 and zap.c:2583 reach
// makewish() with the flag as the player set it.
export async function wiz_wish(state = game) {
    if (state.wizard) {
        const save_verbose = state.flags.verbose;

        state.flags.verbose = false;
        await makewish(state);
        state.flags.verbose = save_verbose;
        await encumber_msg(state);
    } else {
        // Dead behind cmd.c can_do_extcmd(), which prints this same message
        // for a WIZMODECMD row and refuses before either dispatch route
        // reaches this function: rhack() calls it at cmd.c:3689 and
        // doextcmd() at cmd.c:505. The arm is written out because
        // wizcmds.c:42 has it, not because a game can run it. C spells the
        // name as ecname_from_fn(wiz_wish), which walks extcmdlist[] for the
        // row whose ef_funct is wiz_wish -- the "wizwish" row at cmd.c:2000.
        await ttyPline("Unavailable command 'wizwish'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_identify() (50-72), the #wizidentify command and its
// Ctrl-I binding. The temporary override makes inventory naming show the
// true object names while display_inventory() builds the wizard menu; it is
// cleared by the inventory selector before identify() mutates selected items,
// and by this command after every display-only or cancelled return.
export async function wiz_identify(state = game) {
    if (state.wizard) {
        state.iflags ??= {};
        state.iflags.override_ID = cmd_from_func('wiz_identify', state)
            || 0x09; // C('I') fallback when the command has no binding.
        try {
            await display_inventory(null, false, state);
        } finally {
            state.iflags.override_ID = 0;
        }
    } else {
        await ttyPline("Unavailable command 'wizidentify'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_level_tele() (397-406), the #wizlevelport command.
//
// Its else arm is dead for the same reason wiz_wish()'s is, and is written out
// for the same reason: cmd.c can_do_extcmd() refuses the WIZMODECMD row with
// this exact line before either dispatch route arrives, and doextcmd() never
// even sees the row because extcmds_match() drops it first. C spells the name
// as ecname_from_fn(wiz_level_tele), which finds the "wizlevelport" row.
export async function wiz_level_tele(state = game) {
    if (state.wizard) {
        await level_tele(state);
    } else {
        await ttyPline("Unavailable command 'wizlevelport'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_genesis() (202-214), the #wizgenesis command.
//
// Its else arm is dead for the same reason wiz_wish()'s is, and is written out
// for the same reason: cmd.c can_do_extcmd() refuses the WIZMODECMD row with
// this exact line before either dispatch route arrives, and doextcmd() never
// sees the row at all because extcmds_match() drops it first. C spells the
// name as ecname_from_fn(wiz_genesis), which finds the "wizgenesis" row.
//
// The saved iflags.debug_mongen is what lets the command work in a game that
// turned random monster generation off: makemon.c:1168 returns without
// creating anything while the flag is up, and this is the one caller that
// takes it down. js/options.js seeds the field from optlist.h's initval, so
// the restore puts a boolean back rather than an undefined.
export async function wiz_genesis(state = game) {
    if (state.wizard) {
        const mongen_saved = state.iflags.debug_mongen;

        state.iflags.debug_mongen = false;
        await create_particular(state);
        state.iflags.debug_mongen = mongen_saved;
    } else {
        await ttyPline("Unavailable command 'wizgenesis'.", state);
    }
    return ECMD_OK;
}

function wizardIntrinsicMenuSpec(state) {
    const items = [];
    if (state.iflags?.cmdassist) {
        items.push({
            text: '[Precede any selection with a count to increment by other '
                + 'than 30.]',
        });
    }
    for (let index = 0; ; ++index) {
        const propertynum = { value: 0 };
        const name = property_by_index(index, propertynum);
        if (name === null) break;
        const property = propertynum.value;
        if (property === HALLUC_RES) continue;
        if (property === FIRE_RES) items.push({ text: '--' });
        const prop = state.u.uprops[property] ??= {
            intrinsic: 0,
            extrinsic: 0,
        };
        const timeout = prop.intrinsic & TIMEOUT;
        items.push({
            // wizcmds.c stores i + 1 so that a zero menu value remains
            // reserved for a non-selection.
            value: index + 1,
            label: timeout ? `${name.padEnd(27)} [${timeout}]` : name,
        });
    }
    return {
        title: 'Which intrinsics?',
        items,
        how: PICK_ANY,
        cancelValue: null,
    };
}

// C ref: wizcmds.c wiz_intrinsic() (949-1098). The property menu keeps
// property_by_index() order, and each selected value follows its source arm;
// potion.c make_stoned() owns the delayed-killer state for STONED.
export async function wiz_intrinsic(state = game, rawEnv = {}) {
    const random = rawEnv.random ?? coreRandom;
    const message = rawEnv.message ?? ttyPline;
    const encumberMessage = rawEnv.encumberMessage
        ?? ((subject) => encumber_msg(subject, { message }));
    if (!state.wizard) {
        await ttyPline("Unavailable command 'wizintrinsic'.", state);
        return ECMD_OK;
    }

    const selected = await select_menu(state, wizardIntrinsicMenuSpec(state));
    for (const entry of selected ?? []) {
        const propertynum = { value: 0 };
        const name = property_by_index(entry.value - 1, propertynum);
        if (name === null) continue;
        const property = propertynum.value;
        const prop = state.u.uprops[property] ??= {
            intrinsic: 0,
            extrinsic: 0,
        };
        const oldTimeout = prop.intrinsic & TIMEOUT;
        // C stores the menu's long count with an (int) cast, keeping its low
        // 32 bits: 2147483648 or 4294967296 becomes zero or negative and is
        // skipped, and 4294967326 becomes 30. A tty count above
        // Number.MAX_SAFE_INTEGER arrives as a BigInt.
        const amount = entry.count === -1 ? 30
            : Number(BigInt.asIntN(32, BigInt(entry.count)));
        if (amount <= 0) continue;
        let newTimeout = oldTimeout + amount;

        if ([SICK, SLIMED, STONED].includes(property)
            && oldTimeout > 0 && newTimeout > oldTimeout) {
            newTimeout = oldTimeout;
        }

        if (property === BLINDED) {
            // wizcmds.c:1020-1022 delegates this property to make_blinded()
            // rather than the generic timeout/message arm.  In particular,
            // extending an existing blindness timer is silent.
            await make_blinded(newTimeout, true, state);
        } else if (property === HALLUC) {
            await make_hallucinated(newTimeout, true, 0, state);
        } else if (property === DEAF) {
            // wizcmds.c:1030 uses make_deaf() so its transition feedback is
            // distinct from the generic timeout message used by simple
            // intrinsic fields.
            await make_deaf(newTimeout, true, state);
        } else if (property === GLIB) {
            // C passes (int) newtimeout (wizcmds.c 1068): a sum past
            // INT_MAX wraps negative, and itimeout() then clears Glib.
            make_glib(newTimeout | 0, state);
            state.disp.botl = true;
            await ttyPline(
                `Timeout for ${name} ${oldTimeout ? 'increased by' : 'set to'} `
                + `${amount}.`,
                state,
            );
        } else if (property === SICK) {
            const sicknessType = random.rn2(2)
                ? SICK_NONVOMITABLE : SICK_VOMITABLE;
            await make_sick(
                newTimeout, '#wizintrinsic', true, sicknessType, state,
                { ...rawEnv, random, message, encumberMessage },
            );
        } else if (property === SLIMED) {
            const message = `You are${oldTimeout ? ' still' : ''} `
                + 'turning into slime.';
            await make_slimed(newTimeout, message, state, {
                ...rawEnv, random, message: rawEnv.message ?? ttyPline,
            });
        } else if (property === STONED) {
            const message = `You are${oldTimeout ? ' still' : ''} `
                + 'turning into stone.';
            await make_stoned(
                newTimeout, message, KILLED_BY, '#wizintrinsic', state,
            );
        } else if (property === STUNNED) {
            await make_stunned(
                newTimeout, true, state, { ...rawEnv, random, message },
            );
        } else if (property === VOMITING) {
            const message = `You are${oldTimeout ? ' still' : ''} vomiting.`;
            await make_vomiting(newTimeout, false, state);
            await ttyPline(message, state);
        } else if (property === WARN_OF_MON) {
            if (!(prop.intrinsic || prop.extrinsic)) {
                state.context ??= {};
                state.context.warntype ??= {};
                state.context.warntype.speciesidx = PM_GRID_BUG;
                state.context.warntype.species = state.mons[PM_GRID_BUG];
            }
            incr_itimeout(prop, amount);
            state.disp.botl = true;
            await ttyPline(
                `Timeout for ${name} ${oldTimeout ? 'increased by' : 'set to'} `
                + `${amount}.`,
                state,
            );
        } else {
            // wizcmds.c's default arm: simple properties are timed directly
            // and announce through the status-line refresh.
            incr_itimeout(prop, amount);
            state.disp.botl = true;
            await ttyPline(
                `Timeout for ${name} ${oldTimeout ? 'increased by' : 'set to'} `
                + `${amount}.`,
                state,
            );
        }

        // wizcmds.c performs these after every selected property, and after
        // incr_itimeout() so the helpers observe the new intrinsic value.
        if (property === LEVITATION || property === FLYING) {
            float_vs_flight(state);
        } else if (property === PROT_FROM_SHAPE_CHANGERS) {
            await rescham(state);
        }
        if ((property === WWALKING || property === LEVITATION
            || property === FLYING) && state.u.uinwater) {
            await pooleffects(false, state);
        }
    }
    // wizcmds.c:1092 calls docrt(), whose docrt_flags owner shuts vision
    // down before painting memory, then restores it before see_monsters().
    // The JS redraw exposes that bracket to callers. It must run again here
    // after the menu's repair so visible hallucinated objects are remapped.
    await docrt();
    return ECMD_OK;
}

// C ref: the `sscanf(buf, "%d%c", &newlevel, &dummy)` in wiz_level_change().
// `%d` skips leading whitespace, then takes an optional sign and at least one
// decimal digit; `%c` takes exactly one further byte without skipping
// whitespace. The count decides the command: only a buffer that is entirely
// one integer converts exactly one field, so "12x" converts two and "abc"
// converts none, and both answer "Never mind.".
export function scanLevelArgument(buf) {
    const match = /^[ \t\n\v\f\r]*([+-]?[0-9]+)/.exec(buf);
    if (!match) return { count: 0, value: 0 };
    // `%d` converts in two stages, and both are observable here because
    // `newlevel` is an `int`. The digits first become a `long`, saturating at
    // LONG_MAX or LONG_MIN when they overrun it, and the store into `int` then
    // keeps the low 32 bits: hacklib.js atoi(). So "2147483648" arrives as
    // -2147483648 and "4294967296" as 0. Past the `long` the two directions
    // differ rather than sharing a threshold: digits above LONG_MAX saturate
    // to it and its low 32 bits are all ones, giving -1, while digits below
    // LONG_MIN saturate to it and its low 32 bits are zero, giving 0.
    return {
        count: buf.length > match[0].length ? 2 : 1,
        value: atoi(match[1]),
    };
}

// C ref: wizcmds.c:353–372. The result of loading the temporary Lua state
// is discarded; the existing bounded nhlua owner names unsupported programs.
export async function wiz_load_lua(state = game, env = {}) {
    if (state.wizard) {
        const sbi = {
            flags: (NHL_SB_SAFE | NHL_SB_DEBUGGING) >>> 0,
            memlimit: 16 * 1024 * 1024,
            steps: 0,
            perpcall: 16 * 1024 * 1024,
        };
        let buf = await (env.getLine ?? getlin)('Load which lua file?', state);
        if (buf[0] === '\x1b' || buf === '') return ECMD_CANCEL;
        if (!buf.includes('.')) buf += '.lua';
        await (env.loadLua ?? load_lua)(buf, sbi, state);
    } else {
        await (env.message ?? ttyPline)("Unavailable command 'wizloadlua'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c:376–395. The command discards the loader's result,
// so finalization follows even when the file cannot be loaded.
export async function wiz_load_splua(state = game, env = {}) {
    if (state.wizard) {
        let buf = await (env.getLine ?? getlin)('Load which des lua file?', state);
        if (buf[0] === '\x1b' || buf === '') return ECMD_CANCEL;
        if (!buf.includes('.')) buf += '.lua';

        // NULL Lua state skips coder recreation and coder-gated finalization.
        // The loader publishes its existing frame here for SpLev_Map access;
        // its boolean return remains discarded as in the C command.
        const levelEnv = { state };
        await (env.resetLevel ?? lspo_reset_level)(null, levelEnv);
        await (env.loadSpecial ?? load_special)(buf, state, levelEnv);
        await (env.finalizeLevel ?? lspo_finalize_level)(null, levelEnv);
    } else {
        await (env.message ?? ttyPline)("Unavailable command 'wizloaddes'.", state);
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_flip_level() (412-442). The live flip finishes
// before docrt; ECMD_OK means the query and transposition consume no turn.
export async function wiz_flip_level(state = game, env = {}) {
    if (state.wizard) {
        const query = env.query ?? (async (...args) => {
            const { yn_function } = await import('./cmd.js');
            return yn_function(...args, state);
        });
        const choices = '0123';
        const c = await query(
            'Flip 0=randomly, 1=vertically, 2=horizontally, 3=both:',
            choices, '\0', true);
        if (c !== '\0' && choices.includes(c)) {
            const mask = Number(c); /* c - '0' */
            if (!mask) await flip_level_rnd(3, true, state, env);
            else await flip_level(mask, true, state);
            if (env.redraw) await printQueued(env.redraw(state));
            else await docrt();
        } else {
            await (env.message ?? ttyPline)('Never mind.', state);
        }
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_level_change(), the #levelchange command.
//
// The lowering arm calls losexp() once per level. Its level-one early return
// still lowers nothing, and the `newlevel < 1` clamp belongs to the loop just
// as it does in C.
export async function wiz_level_change(state = game) {
    const buf = mungspaces(await getlin(
        'To what experience level do you want to be set?',
        state,
    ));
    let newlevel = 0;
    let ret;
    // C tests for an Escape or an empty buffer before calling sscanf(), which
    // would answer 0 and EOF for those two anyway. The test is kept because it
    // is what fixes ret at 0, but neither operand changes the outcome.
    if (buf[0] === '\x1B' || buf === '') {
        ret = 0;
    } else {
        const scanned = scanLevelArgument(buf);
        ret = scanned.count;
        newlevel = scanned.value;
    }

    if (ret !== 1) {
        await ttyPline('Never mind.', state);
        return ECMD_OK;
    }
    const u = state.u;
    if (newlevel === u.ulevel) {
        await ttyPline('You are already that experienced.', state);
    } else if (newlevel < u.ulevel) {
        if (u.ulevel === 1) {
            await ttyPline(
                'You are already as inexperienced as you can get.',
                state,
            );
            return ECMD_OK;
        }
        if (newlevel < 1) newlevel = 1;
        while (u.ulevel > newlevel)
            await losexp('#levelchange', state, { message: ttyPline });
    } else {
        if (u.ulevel >= MAXULEV) {
            await ttyPline(
                'You are already as experienced as you can get.',
                state,
            );
            return ECMD_OK;
        }
        if (newlevel > MAXULEV) newlevel = MAXULEV;
        while (u.ulevel < newlevel)
            await pluslvl(false, state, { message: ttyPline });
    }
    /* blessed full healing or restore ability won't fix any lost levels */
    u.ulevelmax = u.ulevel;
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_polyself() (566-572), the #polyself command.
// Unconditionally calls polyself(POLY_CONTROLLED) and returns ECMD_OK.
export async function wiz_polyself(state = game) {
    await polyself(POLY_CONTROLLED, state);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_telekinesis() (494–528). The selection coordinate
// survives each getpos call and follows a target only while it remains visible.
export async function wiz_telekinesis(state = game, env = {}) {
    const cc = { x: state.u.ux, y: state.u.uy };
    await (env.message ?? ttyPline)('Pick a monster to hurtle.', state, env);
    do {
        const ans = await (env.getpos ?? getpos)(cc, true, 'a monster', state);
        if (ans < 0 || cc.x < 1) return ECMD_CANCEL;
        const monster = (env.m_at ?? m_at)(cc.x, cc.y, state);
        if ((monster && (env.canspotmon ?? canspotmon)(monster, state))
            || u_at(cc.x, cc.y, state)) {
            if (!await (env.getdir ?? getdir)('which direction?', state))
                return ECMD_CANCEL;
            if (monster) {
                await (env.mhurtle ?? mhurtle)(monster, state.u.dx, state.u.dy,
                    6, { ...env, state });
                if (monster.mhp >= 1
                    && (env.canspotmon ?? canspotmon)(monster, state)) {
                    cc.x = monster.mx;
                    cc.y = monster.my;
                }
            } else {
                await (env.hurtle ?? hurtle)(state.u.dx, state.u.dy, 6,
                    false, state, env);
                cc.x = state.u.ux;
                cc.y = state.u.uy;
            }
        }
    } while (!state.u.utotype); // you.h UTOTYPE_NONE is zero.
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_panic() (534-546).
export async function wiz_panic(state = game) {
    if (state.iflags.debug_fuzzer) {
        state.u.uhp = state.u.uhpmax = 1000;
        state.u.uen = state.u.uenmax = 1000;
        return ECMD_OK;
    }
    if (await paranoid_query(
        true, 'Do you want to call panic() and end your game?', state,
    ))
        await panic('Crash test (#panic).', state);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_fuzzer() (548-564). Both answers to the y_n() set
// iflags.debug_fuzzer, after which C takes every key from cmd.c randomkey()
// and never waits for input again, so no recording reaches past that y_n().
// The port's fuzz-testing branches (pline.c impossible()'s panic, cmd.c
// can_do_extcmd()'s NOFUZZERCMD refusal, yn_function()'s and getdir()'s
// random answers, end.c fuzzer_savelife()) are not all ported, so the port
// records the gap here instead of entering that mode.
export async function wiz_fuzzer(state = game) {
    if (Number(state.flags.suppress_alert)
        < Number(FEATURE_NOTICE_VER(3, 7, 0))) {
        await ttyPline(
            'The fuzz tester will make NetHack execute random keypresses.',
            state,
        );
        await ttyPline('There is no conventional way out of this mode.', state);
    }
    if (await paranoid_query(true, 'Do you want to start fuzz testing?', state)) {
        /* Thoth, take the reins */
        await y_n('Do you want to call panic() after impossible()?', state);
        note_unported('wizcmds.c wiz_fuzzer');
    }
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_show_nhuuid(). Read the saved value; neither this
// command nor its native generator consumes game RNG or advances time.
export async function wiz_show_nhuuid(state = game) {
    await ttyPline(`The NHUUID for this game is { ${state.svn.nhuuid} }.`, state);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_smell() (885-939). The same coordinate survives each
// getpos call; selecting a square may repair its remembered invisible marker.
export async function wiz_smell(state = game, env = {}) {
    const message = env.message ?? ttyPline;
    const cc = { x: state.u.ux, y: state.u.uy };
    if (!olfaction(state.youmonst.data)) {
        await message('You are incapable of detecting odors in your present form.', state, env);
        return ECMD_OK;
    }
    await message('You can move the cursor to a monster that you want to smell.', state, env);
    while (true) {
        await message('Pick a monster to smell.', state, env);
        const ans = await getpos(cc, true, 'a monster', state);
        if (ans < 0 || cc.x < 0) return ECMD_CANCEL;
        let isYou = false;
        let species;
        if (u_at(cc.x, cc.y, state)) {
            if (state.u.usteed) species = state.u.usteed.data;
            else {
                species = state.youmonst.data;
                isYou = true;
            }
        } else {
            species = m_at(cc.x, cc.y, state)?.data ?? null;
        }
        const glyph = glyph_at(cc.x, cc.y, state);
        if (species) {
            if (isYou)
                await message(`You surreptitiously sniff under your ${body_part(ARM, state.youmonst)}.`, state, env);
            if (!await usmellmon(species, { ...env, state, message }))
                await message(`${isYou ? 'You seem' : 'That monster seems'} to not give off any smell.`, state, env);
            if (!glyph_is_monster(glyph)) await map_invisible_async(cc.x, cc.y, state);
        } else {
            await message("You don't smell any monster there.", state, env);
            if (glyph_is_invisible(glyph)) await unmap_invisible_async(cc.x, cc.y, state);
        }
    }
}

// C ref: wizcmds.c wiz_kill() (243–352). The command targets repeatedly,
// credits either the hero or monsters, and purges dead nodes without a turn.
export async function wiz_kill(state = game, env = {}) {
    const message = env.message ?? ttyPline;
    // Canonical death owners pass this family into object creation and timers.
    // In particular, rnz must retain its own recorder-visible wrapper entry.
    const killEnv = { ...env, state, message,
        random: env.random ?? coreRandom,
    };
    const save_verbose = state.flags.verbose;
    const save_autodescribe = state.iflags.autodescribe;
    const uarehere = { ...state.u.uz };
    const cc = { x: state.u.ux, y: state.u.uy };
    let prompt = 'Pick first monster to slay';
    for (;;) {
        await message(`${prompt}:`, state, env);
        prompt = 'Next monster';
        state.flags.verbose = false;
        state.iflags.autodescribe = true;
        const ans = await getpos(cc, true, 'a monster', state);
        state.flags.verbose = save_verbose;
        state.iflags.autodescribe = save_autodescribe;
        if (ans < 0 || cc.x < 1) break;

        let mtmp = null;
        if (u_at(cc.x, cc.y, state)) {
            if (state.u.usteed) {
                const qbuf = `Kill ${mon_nam(state.u.usteed, state, env).slice(0, 110)}?`;
                const c = await ynq(qbuf, state);
                if (c === 'q') break;
                if (c === 'y') mtmp = state.u.usteed;
            }
            if (!mtmp) {
                const qbuf = state.urole.mnum === PM_SAMURAI
                    ? 'Perform seppuku?' : 'Commit suicide?';
                if (await paranoid_query(true, qbuf, state)) {
                    // you.h uhis() uses the original flags.female gender.
                    state.killer ??= { name: '', format: KILLED_BY };
                    state.killer.name = `${state.flags.female ? 'her' : 'his'} own player`;
                    state.killer.format = KILLED_BY;
                    await done(DIED, state);
                    // end.c done() reaches the NORETURN really_done() path
                    // after an accepted death. The JavaScript finalizer
                    // returns only so the recorder can capture its final
                    // screen, so do not resume dmonsfree() or command-result
                    // handling after it.
                    if (state.program_state?.gameover) return;
                }
                break;
            }
        } else if (state.u.uswallow) {
            // you.h next2u() is distu(x,y) <= 2, including diagonals.
            mtmp = dist2(cc.x, cc.y, state.u.ux, state.u.uy) <= 2
                ? state.u.ustuck : null;
        } else {
            mtmp = m_at(cc.x, cc.y, state);
        }
        await unmap_invisible_async(cc.x, cc.y, state);

        if (mtmp) {
            const tame = Boolean(mtmp.mtame);
            const seen = canspotmon(mtmp, state)
                || (state.u.uswallow && mtmp === state.u.ustuck);
            const flgs = SUPPRESS_IT | SUPPRESS_HALLUCINATION
                | ((tame && has_mgivenname(mtmp)) ? SUPPRESS_SADDLE : 0);
            const articl = tame ? ARTICLE_YOUR : seen ? ARTICLE_THE : ARTICLE_A;
            const adjs = tame ? (seen ? 'poor' : 'poor, unseen')
                : (seen ? null : 'unseen');
            const Mn = x_monnam(mtmp, articl, adjs, flgs, false, state, env);
            if (!state.iflags.menu_requested) {
                await message(`You ${nonliving(mtmp.data) ? 'destroy' : 'kill'} ${Mn}!`, state, env);
                await xkilled(mtmp, XKILL_NOMSG, state, killEnv);
                if (state.program_state?.gameover) return;
            } else {
                state.context.mon_moving = true;
                await message(`${upstart(Mn)} is ${nonliving(mtmp.data) ? 'destroyed' : 'killed'}.`, state, env);
                await monkilled(mtmp, null, AD_PHYS, state, killEnv);
                if (state.program_state?.gameover) return;
                state.context.mon_moving = false;
            }
            if (state.u.utotype || !on_level(state.u.uz, uarehere)) break;
        } else {
            await message('There is no monster there.', state, env);
            break;
        }
    }
    dmonsfree(state);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_rumor_check() (1102-1106). cmd.c gates wizard mode.
export async function wiz_rumor_check(state = game, env = {}) {
    await rumor_check(state, env);
    return ECMD_OK;
}

// C refs: wizcmds.c statistics family (1117-1399, 1616-1697).
// The row array replaces the source NHW_TEXT winid; mutable totals hold C's
// count/size output parameters. Counts describe C allocations, not JS memory.
export function memory_stats_line(label, count, size) {
    return label.padEnd(27) + '  ' + String(count).padStart(4)
        + '  ' + String(size).padStart(6);
}
function stringAllocation(text) {
    return textBytes(text).length + 1;
}
export function size_obj(obj, state = game) {
    let size = memoryLayout.obj;
    if (obj.oextra) {
        const extra = obj.oextra;
        size += memoryLayout.oextra;
        if (extra.oname != null) size += stringAllocation(extra.oname);
        if (extra.omonst) size += size_monst(extra.omonst, false, state);
        if (extra.omailcmd != null) size += stringAllocation(extra.omailcmd);
    }
    return size;
}
export function count_obj(chain, totals, top, recurse, state = game) {
    let count = 0, size = 0;
    for (let obj = chain; obj; obj = obj.nobj) {
        if (top) { count++; size += size_obj(obj, state); }
        if (recurse && obj.cobj) count_obj(obj.cobj, totals, true, true, state);
    }
    totals.count += count; totals.size += size;
}
function statsRow(rows, label, subtotal, totals, force = false) {
    if (subtotal.count || subtotal.size || force) {
        totals.count += subtotal.count; totals.size += subtotal.size;
        rows.push({ text: memory_stats_line(label, subtotal.count, subtotal.size) });
    }
}
export function obj_chain(rows, label, chain, force, totals, state = game) {
    const subtotal = { count: 0, size: 0 };
    count_obj(chain, subtotal, true, false, state);
    statsRow(rows, label, subtotal, totals, force);
}
export function mon_invent_chain(rows, label, chain, totals, state = game) {
    const subtotal = { count: 0, size: 0 };
    for (let mon = chain; mon; mon = mon.nmon)
        count_obj(mon.minvent, subtotal, true, false, state);
    statsRow(rows, label, subtotal, totals);
}
export function contained_stats(rows, label, totals, state = game) {
    const subtotal = { count: 0, size: 0 };
    for (const chain of [state.invent, state.level?.objlist,
        state.level?.buriedobjlist, state.gm?.migrating_objs])
        count_obj(chain, subtotal, false, true, state);
    for (const chain of [state.level?.monlist, state.gm?.migrating_mons])
        for (let mon = chain; mon; mon = mon.nmon)
            count_obj(mon.minvent, subtotal, false, true, state);
    statsRow(rows, label, subtotal, totals);
}
export function size_monst(monster, incl_wsegs, state = game) {
    let size = memoryLayout.monst;
    if (monster.wormno && incl_wsegs) size += size_wseg(monster, state);
    if (monster.mextra) {
        const extra = monster.mextra;
        size += memoryLayout.mextra;
        if (monster.mextra.mgivenname != null)
            size += stringAllocation(monster.mextra.mgivenname);
        for (const field of ['egd', 'epri', 'eshk', 'emin', 'edog', 'ebones'])
            if (extra[field]) size += memoryLayout[field];
    }
    return size;
}
export function mon_chain(rows, label, chain, force, totals, state = game) {
    const subtotal = { count: 0, size: 0 };
    const incl_wsegs = lcase(label) === 'fmon';
    for (let mon = chain; mon; mon = mon.nmon) {
        subtotal.count++; subtotal.size += size_monst(mon, incl_wsegs, state);
    }
    statsRow(rows, label, subtotal, totals, force);
}
export function misc_stats(rows, totals, state = game) {
    const traps = state.level?.traps ?? [];
    statsRow(rows, `traps, size ${memoryLayout.trap}`,
        { count: traps.length, size: traps.length * memoryLayout.trap }, totals, true);
    const engr = engr_stats('engravings, size %ld+text', state);
    statsRow(rows, engr.header, engr, totals, true);
    const lights = light_stats('light sources, size %ld', state);
    statsRow(rows, lights.header, lights, totals);
    const timers = timer_stats('timers, size %ld', state);
    statsRow(rows, timers.header, timers, totals);
    let count = 0, size = 0;
    for (let record = state.level?.damagelist; record; record = record.next) {
        count++; size += memoryLayout.damage;
    }
    statsRow(rows, `shop damage, size ${memoryLayout.damage}`, { count, size }, totals);
    const regions = region_stats('regions, size %ld+%ld*rect+N', state);
    statsRow(rows, regions.header, regions, totals);
    count = size = 0;
    for (let killer = state.killer?.next; killer; killer = killer.next) {
        count++; size += memoryLayout.kinfo;
    }
    statsRow(rows, `delayed killer${count === 1 ? '' : 's'}, size ${memoryLayout.kinfo}`, { count, size }, totals);
    count = size = 0;
    const bones = state.level?.bonesinfo;
    if (Array.isArray(bones)) {
        count = bones.length; size = count * memoryLayout.cemetery;
    } else for (let record = bones; record; record = record.next) {
        count++; size += memoryLayout.cemetery;
    }
    statsRow(rows, `bones history, size ${memoryLayout.cemetery}`, { count, size }, totals);
    count = size = 0;
    for (const obj of state.objects ?? []) if (obj?.oc_uname != null) {
        count++; size += stringAllocation(obj.oc_uname);
    }
    statsRow(rows, 'object type names, text', { count, size }, totals);
}
// C ref: wizcmds.c migrsort_cmp (1485-1505). Destination coordinates are
// signed integers; the unsigned monster ID tie-breaker uses comparisons.
export function migrsort_cmp(m1, m2) {
    if (m1.mux !== m2.mux) return m1.mux - m2.mux;
    if (m1.muy !== m2.muy) return m1.muy - m2.muy;
    return m1.m_id < m2.m_id ? -1 : Number(m1.m_id > m2.m_id);
}

// C ref: wizcmds.c list_migrating_mons (1506-1615). The canonical tty text
// window owns create/putstr/display(FALSE)/destroy and its blocking dismissal.
export async function list_migrating_mons(nextlevl, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    const category = monster => monster.mux === state.u.uz.dnum
        && monster.muy === state.u.uz.dlevel ? 'c'
        : monster.mux === nextlevl.dnum && monster.muy === nextlevl.dlevel
            ? 'n' : 'o';
    const counts = { c: 0, n: 0, o: 0 };
    for (let mon = state.gm.migrating_mons; mon; mon = mon.nmon)
        counts[category(mon)]++;
    const total = counts.c + counts.n + counts.o;
    if (!total) {
        await message('No monsters currently migrating.', state);
        return;
    }
    await message(`${counts.c} mon${counts.c === 1 ? '' : 's'} pending for current level, ${counts.n} for next level, ${counts.o} for others.`, state);
    let prompt = '', extra = '';
    for (const c of ['c', 'n', 'o']) {
        if (counts[c]) prompt += c;
        else extra += c;
    }
    prompt += 'a q';
    if (extra) prompt += `\x1b${extra}`;
    const choice = await (env.yn ?? yn_function)(
        'List which?', prompt, 'q', true, state,
    );
    const count = choice === 'a' ? total : counts[choice] ?? 0;
    if (count > 0) {
        const title = choice === 'a' ? 'All migrating monsters:'
            : `Monster${count === 1 ? '' : 's'} migrating to ${choice === 'c' ? 'current level' : choice === 'n' ? 'next level' : "'other' levels"}:`;
        const rows = [{ text: title }, { text: '' }];
        const selected = [];
        for (let mon = state.gm.migrating_mons; mon; mon = mon.nmon)
            if (choice === 'a' || category(mon) === choice) selected.push(mon);
        if (selected.length > 1) selected.sort(migrsort_cmp);
        for (const mon of selected) {
            let text = `  ${minimal_monnam(mon, false, state)}`.replace(' <0,0>', '');
            if (has_mgivenname(mon)) text += ` named ${MGIVENNAME(mon)}`;
            if (choice === 'o' || choice === 'a') text += ` to ${mon.mux}:${mon.muy}`;
            if (mon.mtrack[0].x === MIGR_EXACT_XY)
                text += ` at <${mon.mtrack[1].x},${mon.mtrack[1].y}>`;
            rows.push({ text });
        }
        await (env.window ?? displayTtyTextWindow)(state, rows);
    } else if (choice !== 'q') {
        await message('None.', state);
    }
}

export async function wiz_show_stats(state = game, env = {}) {
    const rows = [{ text: 'Current memory statistics:' },
        { text: '                             count  bytes' },
        { text: `  Objects, base size ${memoryLayout.obj}` }];
    const objects = { count: 0, size: 0 };
    obj_chain(rows, 'invent', state.invent, true, objects, state);
    obj_chain(rows, 'fobj', state.level?.objlist, true, objects, state);
    obj_chain(rows, 'buried', state.level?.buriedobjlist, false, objects, state);
    obj_chain(rows, 'migrating obj', state.gm?.migrating_objs, false, objects, state);
    obj_chain(rows, 'billobjs', state.gb?.billobjs, false, objects, state);
    mon_invent_chain(rows, 'minvent', state.level?.monlist, objects, state);
    mon_invent_chain(rows, 'migrating minvent', state.gm?.migrating_mons, objects, state);
    contained_stats(rows, 'contained', objects, state);
    const separator = '---------------------------  ----- -------';
    rows.push({ text: separator }, { text: memory_stats_line('  Obj total', objects.count, objects.size) },
        { text: '' }, { text: `  Monsters, base size ${memoryLayout.monst}` });
    const monsters = { count: 0, size: 0 };
    mon_chain(rows, 'fmon', state.level?.monlist, true, monsters, state);
    mon_chain(rows, 'migrating', state.gm?.migrating_mons, false, monsters, state);
    if (state.gm?.mydogs) mon_chain(rows, 'mydogs', state.gm.mydogs, false, monsters, state);
    rows.push({ text: separator }, { text: memory_stats_line('  Mon total', monsters.count, monsters.size) },
        { text: '' }, { text: '  Overview' });
    const overview = { count: 0, size: 0 };
    overview_stats(rows, memory_stats_line, overview, state);
    rows.push({ text: separator }, { text: memory_stats_line('  Over total', overview.count, overview.size) },
        { text: '' }, { text: '  Miscellaneous' });
    const misc = { count: 0, size: 0 };
    misc_stats(rows, misc, state);
    rows.push({ text: separator }, { text: memory_stats_line('  Misc total', misc.count, misc.size) },
        { text: '' }, { text: separator },
        { text: memory_stats_line('  Grand total', objects.count + monsters.count + overview.count + misc.count,
            objects.size + monsters.size + overview.size + misc.size) });
    // show_borlandc_stats is excluded by the Linux recorder's build guard.
    await (env.window ?? displayTtyTextWindow)(state, rows);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_display_macros() (1705-1774). Fixed macro ranges
// are checked in source order; report each issue after a single header.
export async function wiz_display_macros(state = game, env = {}) {
    const rows = [];
    let trouble = 0;
    function issue(text) {
        if (!trouble++) rows.push({ text: 'Display macro issues:' });
        rows.push({ text });
    }
    for (let glyph = 0; glyph < MAX_GLYPH; glyph++) {
        if (glyph_is_cmap(glyph)) {
            const value = glyph_to_cmap(glyph);
            if (value === NO_GLYPH)
                issue(`glyph_is_cmap() / glyph_to_cmap(glyph=${glyph}) sync failure, returned NO_GLYPH (${value})`);
            if (glyph_is_cmap_zap(glyph) && !(value >= S_vbeam && value <= S_rslant))
                issue(`glyph_is_cmap_zap(glyph=${glyph}) returned non-zap cmap ${value}`);
            if (!(value >= 0 && value < MAXPCHARS + 1))
                issue(`glyph_to_cmap(glyph=${glyph}) returns ${value} exceeds defsyms[${MAXPCHARS + 1}] bounds (MAX_GLYPH = ${MAX_GLYPH})`);
        }
        if (glyph_is_monster(glyph)) {
            const value = glyph_to_mon(glyph);
            if (value < 0 || value >= NUMMONS)
                issue(`glyph_to_mon(glyph=${glyph}) returns ${value} exceeds mons[${NUMMONS}] bounds`);
        }
        if (glyph_is_object(glyph)) {
            const value = glyph_to_obj(glyph);
            if (value < 0 || value > NUM_OBJECTS)
                issue(`glyph_to_obj(glyph=${glyph}) returns ${value} exceeds objects[${NUM_OBJECTS}] bounds`);
        }
    }
    if (!trouble) rows.push({ text: 'No display macro issues detected.' });
    await (env.window ?? displayTtyTextWindow)(state, rows);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_mon_diff() (1790-1828). Compare the live
// catalog's stored difficulty with the source formula, in table order.
export async function wiz_mon_diff(state = game, env = {}) {
    const rows = [];
    let trouble = 0;
    for (let count = 0; state.mons[count].mlet; count++) {
        const species = state.mons[count];
        const calculated = mstrength(species), hardcoded = species.difficulty;
        const difference = hardcoded - calculated;
        if (difference) {
            if (!trouble++) rows.push({ text: 'Review of monster difficulty ratings [index:level]:' });
            const level = species.mlevel > 50 ? 50 : species.mlevel;
            const text = species.pmnames[NEUTRAL].padEnd(18) + ' ['
                + String(count).padStart(3) + ':' + String(level).padStart(2)
                + ']: calculated: ' + String(calculated).padStart(2)
                + ', hardcoded: ' + String(hardcoded).padStart(2)
                + ' (' + (difference >= 0 ? '+' : '') + difference + ')';
            rows.push({ text: truncateByteString(text, BUFSZ - 1) });
        }
    }
    if (!trouble) rows.push({ text: 'No monster difficulty discrepancies were detected.' });
    await (env.window ?? displayTtyTextWindow)(state, rows);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_objprobs() (1858-1862), float operands passed to
// printf's %6.2f. Each source arithmetic operation rounds to float32 first;
// printf then rounds the exact promoted value to nearest, ties to even.
export function wiz_objprobs_percentage(probability, sum) {
    const percentage = Math.fround(Math.fround(Math.fround(probability) * 100)
        / Math.fround(sum));
    if (Number.isNaN(percentage)) return '  -nan'; // Recorder's runtime 0.f/0.f sign.
    if (!Number.isFinite(percentage)) return (percentage < 0 ? '-inf' : 'inf').padStart(6);
    const scaled = Math.abs(percentage) * 100;
    let hundredths = Math.floor(scaled);
    const fraction = scaled - hundredths;
    if (fraction > 0.5 || (fraction === 0.5 && hundredths % 2)) hundredths++;
    const sign = percentage < 0 || Object.is(percentage, -0) ? '-' : '';
    return (sign + Math.trunc(hundredths / 100) + '.'
        + String(hundredths % 100).padStart(2, '0')).padStart(6);
}

// C ref: wizcmds.c wiz_objprobs() (1832-1868). Use initialized per-game
// probabilities/names; unnamed catalog entries still contribute to sums.
export async function wiz_objprobs(state = game, env = {}) {
    const sums = Array(MAXOCLASSES).fill(0);
    let oclass = state.objects[FIRST_OBJECT].oc_class;
    for (let type = FIRST_OBJECT; type < NUM_OBJECTS; type++)
        sums[state.objects[type].oc_class] += state.objects[type].oc_prob;
    const rows = [];
    for (let type = FIRST_OBJECT; type < NUM_OBJECTS; type++) {
        const object = state.objects[type], name = OBJ_NAME(object, state);
        if (name == null) continue;
        if (object.oc_class !== oclass) rows.push({ text: '' });
        oclass = object.oc_class;
        const row = String(object.oc_prob).padStart(4) + ' / '
            + String(sums[oclass]).padStart(4) + ' ('
            + wiz_objprobs_percentage(object.oc_prob, sums[oclass]) + '%): ' + name;
        rows.push({ text: truncateByteString(row, BUFSZ - 1) });
    }
    await (env.window ?? displayTtyTextWindow)(state, rows);
    return ECMD_OK;
}

// C ref: wizcmds.c wiz_migrate_mons (1873-1933). DEBUG_MIGRATING_MONS is
// enabled in the reference DEBUG build. Existing creation and migration
// owners retain their species, leash, shopkeeper and worm admission limits.
export async function wiz_migrate_mons(state = game, env = {}) {
    const savedMongen = state.iflags.debug_mongen;
    const destination = { dnum: 0, dlevel: 0 };
    if (on_level(state.u.uz, state.stronghold_level)) {
        Object.assign(destination, state.valley_level);
    } else if (!Is_botlevel(state.u.uz, state)) {
        get_level(destination, depth(state.u.uz, state) + 1, state);
    }
    await list_migrating_mons(destination, state, env);
    let input = '';
    if (destination.dnum || destination.dlevel)
        input = await (env.getlin ?? getlin)('How many random monsters to migrate to next level? [0]', state);
    else
        await (env.message ?? ttyPline)("Can't get there from here.", state);
    if (!input || input[0] === '\x1b') return ECMD_OK;
    let count = atoi(input);
    const useRandom = count >= 0;
    if (count < 0) count = (-count) | 0;
    count = Math.min(Math.max(count, 0), (COLNO - 1) * ROWNO);
    state.iflags.debug_mongen = false;
    while (count > 0) {
        let monster;
        if (useRandom) {
            const ptr = (env.rndmonst ?? rndmonst)({ ...env, state });
            monster = await (env.makemon ?? makemon_runtime)(ptr, 0, 0, MM_NOMSG, { ...env, state });
        } else {
            monster = state.level.monlist;
        }
        if (monster) {
            await (env.migrate ?? migrate_to_level)(
                monster,
                ledger_no(destination, state),
                MIGR_RANDOM,
                null,
                { ...env, state },
            );
        }
        count--;
    }
    state.iflags.debug_mongen = savedMongen;
    return ECMD_OK;
}

// C refs: wizcmds.c wiz_custom1934-1984 and wizcustom_callback1987-2027.
// A rows array represents the source winid during construction; select_menu
// owns create/start/add/end/select(PICK_NONE)/destroy and its input handoff.
export function wizcustom_callback(items, glyphnum, id, state = game) {
    if (!items || id === null) return;
    const custom = state.gg?.glyph_customizations?.[glyphnum];
    const base = glyphmap_base_fields(glyphnum, state);
    const unicode = custom?.displayCh ?? base.unicode;
    if (!unicode && !custom?.nhcolor) return;
    // C ref: wizcmds.c wizcustom_callback(); menu_tab_sep ends each of the
    // first three buffers with a tab instead of padding and a space.
    const sep = state.iflags?.menu_tab_sep ? '\t' : ' ';
    const bufa = `[${String(glyphnum).padStart(4, '0')}]${sep}${sep === ' ' ? id.padEnd(45) : `${id}\t`}`;
    const bufb = `'\\${String(base.ttychar).padStart(3, '0')}'${sep}${String(base.color).padStart(2, '0')}${sep}`;
    const bufc = `${((custom?.nhcolor ?? 0) >>> 0).toString(16).padStart(11, '0')}${sep}`;
    let bufu = '';
    if (unicode) {
        bufu = `U+${unicode.codePointAt(0).toString(16).padStart(4, '0')}`;
        let byteSep = sep;
        for (const byte of encodeUtf8Text(unicode)) {
            if (!byte) break;
            bufu += `${byteSep}<${byte}>`;
            byteSep = ' ';
        }
    }
    items.push({ value: glyphnum + 1,
        label: truncateByteString(`${bufa}${bufb}${bufc}${bufu}`, BUFSZ - 1),
        color: NO_COLOR, attr: 0 });
}

export async function wiz_custom(state = game, env = {}) {
    if (!state.wizard) {
        await (env.message ?? ttyPline)("Unavailable command 'wizcustom'.", state);
        return ECMD_OK;
    }
    if (!glyphid_cache_status(state)) fill_glyphid_cache(state);
    const items = [add_menu_heading(
        state.iflags?.menu_tab_sep
        ?'glyph\tglyph identifier\tsym\tclr\tcustomcolor\tunicode\tutf8':
        '    glyph  glyph identifier                             sym   clr customcolor unicode utf8', state,
    )];
    const primary = state.gs?.symset?.[PRIMARYSET] ?? {};
    // js/wintty.js term_startup() stores the recorder's 256-color capability.
    let title = `#wizcustom: colorcount=${state.iflags.colorcount} ${primary.name || 'default'}`;
    if (state.gc?.currentgraphics === PRIMARYSET && primary.name) title += ', active';
    if (primary.handling) title += `, handler=${known_handling[primary.handling]}`;
    wizcustom_glyphids(items, wizcustom_callback, state);
    await (env.menu ?? select_menu)(state, { title, how: PICK_NONE, items, cancelValue: null });
    if (glyphid_cache_status(state)) free_glyphid_cache(state);
    await printQueued((env.redraw ?? docrt)(state));
    return ECMD_OK;
}

// C ref: wizcmds.c you_sanity_check() (1401-1441). The hero must not be
// swallowed by nothing nor stand over a monster other than the one holding
// them, and current hit points and energy must not exceed their maxima.
// Each failure repairs the value it reports, as C does.
async function you_sanity_check(state) {
    const { u } = state;

    if (u.uswallow && !u.ustuck) {
        /* this probably ought to be panic() */
        await impossible('sanity_check: swallowed by nothing?', state);
        await displayPendingTtyMessageWindow(state);
        /* try to recover from whatever the problem is */
        u.uswallow = 0;
        u.uswldtim = 0;
        await docrt();
    }
    const mtmp = m_at(u.ux, u.uy, state);
    if (mtmp) {
        /* u.usteed isn't on the map */
        if (u.ustuck !== mtmp)
            await impossible('sanity_check: you over monster', state);
    }
    if (u.uhp > u.uhpmax) {
        await impossible(`current hero health (${u.uhp}) better than`
            + ` maximum? (${u.uhpmax})`, state);
        u.uhp = u.uhpmax;
    }
    if (Upolyd(u) && u.mh > u.mhmax) {
        await impossible(`current hero health as monster (${u.mh}) better`
            + ` than maximum? (${u.mhmax})`, state);
        u.mh = u.mhmax;
    }
    if (u.uen > u.uenmax) {
        await impossible(`current hero energy (${u.uen}) better than`
            + ` maximum? (${u.uenmax})`, state);
        u.uen = u.uenmax;
    }

    await check_wornmask_slots(state);
    await check_invent_gold('invent', state);
}

// C ref: wizcmds.c levl_sanity_check() (1443-1458). Every square's
// does_block() answer must agree with vision's transparency index, except
// underwater, where vision uses a different index.
async function levl_sanity_check(state) {
    if (Underwater(state.u))
        return; /* Underwater uses different vision */

    for (let y = 0; y < ROWNO; y++) {
        for (let x = 1; x < COLNO; x++) {
            if (does_block(x, y, state.level.at(x, y), state)
                !== get_viz_clear(x, y))
                await impossible(`levl[${x}][${y}] vision blocking`, state);
        }
    }
}

// C ref: wizcmds.c sanity_check() (1460-1481). allmain.c moveloop_core()
// calls it before every command while iflags.sanity_check or the debug
// fuzzer is on. program_state.in_sanity_check makes each impossible() print
// its one line without the "Program in disorder!" block. A command that
// sets iflags.sanity_no_check (ESC, an unknown command, ^P or ^R) skips the
// next check, and the skip clears the flag.
export async function sanity_check(state = game) {
    if (state.iflags.sanity_no_check) {
        state.iflags.sanity_no_check = false;
        return;
    }
    // A report that synchronous code queued (source_steps.js
    // sync_impossible()) prints with the flag as it stood when C printed
    // it: one queued before the checks gets its full block, and one a check
    // queues prints its one line before the flag is lowered.
    await emitQueuedNotices(state);
    state.program_state.in_sanity_check
        = (state.program_state.in_sanity_check ?? 0) + 1;
    try {
        await you_sanity_check(state);
        await obj_sanity_check(state);
        await timer_sanity_check(state);
        await mon_sanity_check(state);
        await light_sources_sanity_check(state);
        await bc_sanity_check(state);
        await trap_sanity_check(state);
        await engraving_sanity_check(state);
        await levl_sanity_check(state);
        await emitQueuedNotices(state);
    } finally {
        state.program_state.in_sanity_check--;
    }
}
