// display.js — Map rendering, terminal output, and the bottom status lines.
// C ref: display.c — newsym, show_glyph, docrt, cls, flush_screen.
// C ref: botl.c — this file is that file's port too, and holds every botl.c
// function and table the game reaches: enc_stat[], terrain_descr[],
// weapon_status(), armor_status(), bot_via_windowport(), describe_level(),
// get_hilite(), and the condition tables. eat.c's hu_stat[] is the one status
// table that lives elsewhere, in js/eat.js, because eat.c defines it.

// C ref: botl.c check_gold_symbol(). The status line uses the active coin
// symbol when it is printable and falls back to '$' for a blank/control byte.
export function check_gold_symbol(state = game) {
    const goldch = state.gs?.showsyms?.[SYM_OFF_O + COIN_CLASS] ?? 0;
    state.iflags ??= {};
    state.iflags.invis_goldsym = goldch <= ' '.charCodeAt(0);
}

// DEC line-drawing characters as Unicode, which a Phase II observation
// requires (phase2/README.md, "DECgraphics decoded to Unicode"): every VT100
// special-graphics character, including the altar's pi, the tree's
// plus-or-minus and the water's diamond.
export const SCORER_DEC_MAP = DEC_TO_UNICODE;

import { game } from './gstate.js';
import { extension_presentation, refresh_reflections } from './extension_api.js';
import { extension_branch_definition } from './extensions.js';
import { glyphmap_use_color } from './display_glyphmap.js';
import { select_menu, getlin, ttyMenuColorAttribute } from './windows.js';
import { query_color, query_attr, clr2colorname } from './coloratt.js';
import { STATUS_FIELDS, STATUS_CONDITIONS, STATUS_CONDITION_ALIASES } from './status_field_data.js';
import {
    tty_clear_map_window,
    tty_status_cl_end_screen_row,
    tty_status_flush,
    tty_status_paint,
    tty_status_state,
} from './wintty.js';
import * as statusConstants from './const.js';
import { ttyPline } from './tty_message.js';
import { displayTtyTextWindow } from './tty_menu.js';
import { isok } from './cmd_isok.js';
import { impossible, impossible_printer } from './pline.js';
import { ImpossibleCall, finish_steps, sync_impossible } from './source_steps.js';
import { is_pool, is_pool_or_lava, is_ice } from './dbridge.js';
import { known_branch_stairs, stairway_at } from './stairs.js';
import { acurr } from './attrib.js';
import { near_capacity, nh_delay_output } from './hack.js';
import {
    In_hell, depth, dunlev, endgamelevelname, on_level, update_lastseentyp,
    lastseentyp_grid,
} from './dungeon.js';
import { money_cnt, sobj_at } from './invent.js';
import {
    block_point, cansee, couldsee, is_lightblocker_mappear,
    seenv_matrix, unblock_point, vision_recalc, vision_recalc_async,
} from './vision.js';
import { iter_mons } from './mon.js';
// js/tty_message.js imports flush_screen() from this file; both sides use the
// other's exports only inside function bodies, so the cycle resolves.
import {
    TOPLINE_EMPTY,
    TOPLINE_NEED_MORE,
    clearTtyMessageWindow,
    dismissPendingTtyMessage,
    messageWindow,
    printQueued,
} from './tty_message.js';
import {
    BOTL_NSIZ,
    A_CHA, A_CON, A_DEX, A_INT, A_STR, A_WIS, ECMD_OK,
    AM_CHAOTIC, AM_LAWFUL, AM_MASK, AM_NEUTRAL, AM_SANCTUM,
    ACCESSIBLE, BOLT_LIM, INTRINSIC,
    H_IBM, H_UTF8, ROGUESET,
    CORPSTAT_FEMALE, CORPSTAT_GENDER,
    HL_BOLD, HL_INVERSE, HL_ULINE, HL_UNDEF, NOT_HUNGRY, SICK_NONVOMITABLE, SICK_VOMITABLE, STR18, OBJ_FLOOR,
    BACKTRACK, DISP_ALL, DISP_ALWAYS, DISP_BEAM, DISP_CHANGE, DISP_END,
    DISP_FLASH, DISP_FREEMEM, DISP_TETHER,
    P_SHORT_SWORD, P_SABER,
    P_MORNING_STAR, P_QUARTERSTAFF, P_POLEARMS, P_LANCE,
    P_UNICORN_HORN,
    COLNO, ROWNO, STONE, ROOM, CORR, DOOR, STAIRS, LADDER, SCORR,
    HWALL, VWALL, TLCORNER, TRCORNER, BLCORNER, BRCORNER, SDOOR,
    CROSSWALL, TUWALL, TDWALL, TLWALL, TRWALL,
    IRONBARS, TREE, ALTAR, GRAVE, THRONE, SINK, FOUNTAIN,
    POOL, MOAT, ICE, LAVAPOOL, LAVAWALL, AIR, CLOUD, WATER, MAX_TYPE,
    DBWALL, DRAWBRIDGE_UP, DRAWBRIDGE_DOWN,
    DB_FLOOR, DB_ICE, DB_LAVA, DB_MOAT, DB_UNDER,
    D_BROKEN, D_ISOPEN, D_CLOSED, D_LOCKED, D_TRAPPED, LA_DOWN,
    BC_BALL, BC_CHAIN,
    IS_DOOR, IS_OBSTRUCTED, IS_POOL, IS_ROOM, IS_STWALL, u_at, Ugender, Upolyd, M_AP_TYPE,
    BEAR_TRAP, NO_TRAP, WEB, is_pit, Is_waterlevel,
    TT_BURIEDBALL, TT_LAVA,
    In_endgame, In_mines, In_quest, In_sokoban, Is_knox_level,
    MAXTCHARS,
    SV0, SV1, SV2, SV3, SV4, SV5, SV6, SV7,
    WM_MASK, WM_C_OUTER, WM_C_INNER,
    WM_W_LEFT, WM_W_RIGHT, WM_W_TOP, WM_W_BOTTOM,
    WM_T_LONG, WM_T_BL, WM_T_BR,
    WM_X_TL, WM_X_TR, WM_X_BL, WM_X_BR, WM_X_TLBR, WM_X_BLTR,
    HI_DOMESTIC, M_AP_NOTHING, M_AP_FURNITURE, M_AP_OBJECT, M_AP_MONSTER,
    M_AP_TYPMASK, MON_STILL_ARRIVING,
    PARKEDMONSTER,
    SYM_BOULDER, SYM_INVISIBLE, SYM_NOTHING, SYM_UNEXPLORED,
    SYM_PET_OVERRIDE, SYM_HERO_OVERRIDE, WARNCOUNT, WIN_CANCELLED,
    def_warnsyms,
} from './const.js';
import {
    ATR_NONE,
    ATR_INVERSE,
    ATR_BOLD,
    ATR_UNDERLINE,
    NO_COLOR,
    CLR_BLUE,
    CLR_BROWN,
    CLR_BLACK,
    CLR_BRIGHT_BLUE,
    CLR_BRIGHT_MAGENTA,
    CLR_GRAY,
    CLR_GREEN,
    CLR_MAGENTA,
    CLR_ORANGE,
    CLR_RED,
    CLR_WHITE,
    CLR_YELLOW,
    DEC_TO_UNICODE,
} from './terminal.js';
import { rankOf, roles } from './roles.js';
import { pmname } from './do_name.js';
import { monsndx, sticks } from './mondata.js';
import { m_at } from './monst.js';
import {
    dist2,
    bytesText,
    textBytes,
    mungspaces,
    sgn, lcase, ucase, upstart, strcmpi, atol,
} from './hacklib.js';
import { fuzzymatch, push_front, truncateByteString } from './hacklib.js';
import { hu_stat } from './eat.js';
import { observe_object } from './o_init.js';
import { can_reach_floor, engr_at, engr_can_be_felt } from './engrave.js';
import { status_version } from './version.js';
import { is_weptool } from './mkobj.js';
import { cmap_to_type } from './mkroom.js';
import { newuexp } from './exper.js';
import { weapon_type } from './startup_skills.js';
import { weapon_descr } from './weapon.js';
import { bimanual } from './worn.js';
import {
    ART_MITRE_OF_HOLINESS,
    ART_TSURUGI_OF_MURAMASA,
} from './artifact.js';
import {
    AKLYS,
    AMULET_OF_GUARDING,
    BOULDER,
    CLOAK_OF_PROTECTION,
    CORPSE,
    COIN_CLASS,
    CORNUTHAUM,
    CREAM_PIE,
    DUNCE_CAP,
    ELVEN_LEATHER_HELM,
    FEDORA,
    FIRST_OBJECT,
    FIRST_REAL_GEM,
    FIRST_SPELL,
    FOOD_CLASS,
    ILLOBJ_CLASS,
    LAST_GENERIC,
    LAST_GLASS_GEM,
    LAST_SPELL,
    NUM_OBJECTS,
    POTION_CLASS,
    RIN_PROTECTION,
    STATUE,
    STRANGE_OBJECT,
    WEAPON_CLASS,
} from './objects.js';
import {
    cmap_symbol,
    cmap_symbol_byte,
    misc_symbol,
    monster_class_symbol,
    object_class_symbol,
    optional_misc_symbol,
    symbol_at,
    SYM_OFF_O,
    SYM_OFF_P,
    SYM_OFF_W,
    S_arrow_trap,
    S_polymorph_trap,
    S_digbeam,
    S_goodpos,
    S_stone,
    S_bars,
    S_tree,
    S_vwall,
    S_hwall,
    S_tlcorn,
    S_trcorn,
    S_blcorn,
    S_brcorn,
    S_crwall,
    S_tuwall,
    S_tdwall,
    S_tlwall,
    S_trwall,
    S_ndoor,
    S_vodoor,
    S_hodoor,
    S_vcdoor,
    S_hcdoor,
    S_room,
    S_darkroom,
    S_engroom,
    S_corr,
    S_litcorr,
    S_engrcorr,
    S_upstair,
    S_dnstair,
    S_upladder,
    S_dnladder,
    S_brupstair,
    S_brdnstair,
    S_brupladder,
    S_brdnladder,
    S_altar,
    S_grave,
    S_vbeam,
    S_throne,
    S_sink,
    S_fountain,
    S_pool,
    S_ice,
    S_lava,
    S_lavawall,
    S_vodbridge,
    S_hodbridge,
    S_vcdbridge,
    S_hcdbridge,
    S_air,
    S_cloud,
    S_water,
    S_sw_tl,
    S_sw_tc,
    S_sw_tr,
    S_sw_ml,
    S_sw_mr,
    S_sw_bl,
    S_sw_bc,
    S_sw_br,
    S_expl_tl,
    SYM_OFF_X,
    defsym_to_trap,
    trap_to_defsym,
} from './symbols.js';
import { numeric_glyph_customization } from './glyphs.js';
// Existing display callers share glyphs.c's canonical decoder.
export { glyph_to_cmap } from './glyphs.js';
import {
    GLYPH_ALTAR_OFF,
    GLYPH_BODY_OFF,
    GLYPH_BODY_PILETOP_OFF,
    GLYPH_CMAP_A_OFF,
    GLYPH_CMAP_B_OFF,
    GLYPH_CMAP_C_OFF,
    GLYPH_CMAP_GEH_OFF,
    GLYPH_CMAP_KNOX_OFF,
    GLYPH_CMAP_MAIN_OFF,
    GLYPH_CMAP_MINES_OFF,
    GLYPH_CMAP_SOKO_OFF,
    GLYPH_CMAP_STONE_OFF,
    GLYPH_DETECT_FEM_OFF,
    GLYPH_DETECT_MALE_OFF,
    GLYPH_EXPLODE_DARK_OFF,
    GLYPH_EXPLODE_FIERY_OFF,
    GLYPH_EXPLODE_FROSTY_OFF,
    GLYPH_EXPLODE_MAGICAL_OFF,
    GLYPH_EXPLODE_MUDDY_OFF,
    GLYPH_EXPLODE_NOXIOUS_OFF,
    GLYPH_EXPLODE_WET_OFF,
    GLYPH_INVIS_OFF,
    GLYPH_MON_FEM_OFF,
    GLYPH_MON_MALE_OFF,
    GLYPH_NOTHING_OFF,
    GLYPH_OBJ_OFF,
    GLYPH_OBJ_PILETOP_OFF,
    GLYPH_PET_FEM_OFF,
    GLYPH_PET_MALE_OFF,
    GLYPH_RIDDEN_FEM_OFF,
    GLYPH_RIDDEN_MALE_OFF,
    GLYPH_STATUE_FEM_OFF,
    GLYPH_STATUE_FEM_PILETOP_OFF,
    GLYPH_STATUE_MALE_OFF,
    GLYPH_STATUE_MALE_PILETOP_OFF,
    GLYPH_SWALLOW_OFF,
    GLYPH_UNEXPLORED_OFF,
    GLYPH_WARNING_OFF,
    GLYPH_ZAP_OFF,
    MAX_GLYPH,
    NUM_ZAP,
} from './glyph_offsets.js';
// C ref: drawing.c defsyms[].color, the last column of every defsym.h PCHAR
// row, which display.c reads back through its cmap_color() macro.
import { CMAP_COLORS, SYMBOL_INDEX_BY_NAME } from './symbol_data.js';
import { t_at, unconscious } from './trap.js';

import { g_putch_graphics, nomux_putch_byte } from './termcap.js';
import { Sting_effects } from './artifact.js';
// pray.c owns critically_low_hp(); botl.c:2555 and wintty.c:4539 are two of
// its three C call sites, so the status line reads the one port in js/pray.js
// rather than keeping a second copy here.
import { critically_low_hp } from './pray.js';
import { visible_region_at } from './region.js';
import {
    M1_HUMANOID,
    M1_MINDLESS,
    M3_INFRAVISIBLE,
    NON_PM,
    NUMMONS,
    PM_LONG_WORM_TAIL,
    PM_TENGU,
    S_EEL,
    monsterClassSymbol,
} from './monsters.js';
import { rn2_on_display_rng } from './rng.js';
import {
    emitGlyphUpdateNotices,
    glyphGnewSinceNotice,
    noteGlyphBufferMutation,
    queueGlyphUpdateNotice,
} from './startup_a11y.js';
import { see_wsegs, worm_known } from './worm.js';
import {
    Blind, Confusion, Deaf, Detect_monsters, ETelepat, Flying, Glib,
    HHallucination, HTelepat, Halluc_resistance, Hallucination, Infravision,
    Invis, Levitation, Protection_from_shape_changers, See_invisible, Sick,
    Slimed, Stoned, Strangled, Stunned, Warn_of_mon, Warning, Wounded_legs,
} from './youprop.js';
import { dungeon_at } from './dungeon_table.js';

// C ref: display.c tp_sensemon() (166-168), through display.h's
// _tp_sensemon() macro. This is only the telepathy predicate; underwater,
// swallowed, warning and detection checks belong to sensemon().
export function tp_sensemon(mon, state = game) {
    const hero = state.u ?? {};
    const data = mon?.data;
    if (!data || (data.mflags1 & M1_MINDLESS)) return false;
    const blind = Blind(state.u);
    const intrinsic = Boolean(HTelepat(hero));
    const extrinsic = Boolean(ETelepat(hero));
    if (blind && (intrinsic || extrinsic)) return true;
    if (!extrinsic) return false;
    const dx = (mon.mx ?? 0) - (hero.ux ?? 0);
    const dy = (mon.my ?? 0) - (hero.uy ?? 0);
    return dx * dx + dy * dy
        <= Math.trunc(hero.unblind_telepat_range ?? 0);
}

// C ref: display.h _mon_visible(). The caller supplies physical visibility of
// the monster's square; invisibility and undetected-hider state remain here.
export function mon_visible(mon, state = game) {
    return Boolean(mon
        && (!mon.minvis || See_invisible(state.u))
        && !mon.mundetected);
}

// C ref: display.h _see_with_infrared(). Its callers separately apply
// _mon_visible(), so infrared does not reveal an invisible monster by itself.
export function see_with_infrared(mon, state = game) {
    return Boolean(mon
        && !Blind(state.u)
        && Infravision(state.u)
        && (mon.data?.mflags3 & M3_INFRAVISIBLE)
        && couldsee(mon.mx, mon.my, state));
}

// C ref: hack.h MATCH_WARN_OF_MON(). Shared by display.c sensemon() and
// vision.c howmonseen(); keep the one predicate implementation here.
export function warningMatches(mon, state = game) {
    const hero = state.u ?? {};
    if (!Warn_of_mon(hero) || !mon?.data) return false;
    const warned = state.context?.warntype ?? {};
    const flags = mon.data.mflags2 ?? 0;
    return Boolean((warned.obj & flags) || (warned.polyd & flags)
        || (warned.species && warned.species === mon.data));
}

// C ref: display.h _sensemon(), including its swallowed and underwater gates.
function sensemonCore(mon, state, includeDetection) {
    const hero = state.u ?? {};
    if ((hero.uswallow && mon !== hero.ustuck)
        || (hero.uinwater
            && !(dist2(mon.mx, mon.my, hero.ux, hero.uy) <= 2
                && is_pool(mon.mx, mon.my, state)))) {
        return false;
    }
    if (includeDetection && Detect_monsters(hero))
        return true;
    return tp_sensemon(mon, state) || warningMatches(mon, state);
}

export function sensemon(mon, state = game) {
    return Boolean(mon && sensemonCore(mon, state, true));
}

// display.c newsym() needs the same sensemon expression without its
// Detect_monsters operand when it chooses PHYSICALLY_SEEN versus DETECTED.
export function sensemonWithoutDetection(mon, state = game) {
    return Boolean(mon && sensemonCore(mon, state, false));
}

// C ref: display.h _canseemon() and canspotmon().
export function canseemon(mon, state = game) {
    if (!mon) return false;
    const locationVisible = mon.wormno
        ? worm_known(mon, state)
        : (cansee(mon.mx, mon.my, state)
            || see_with_infrared(mon, state));
    return locationVisible && mon_visible(mon, state);
}

export function canspotmon(mon, state = game) {
    return Boolean(mon && (canseemon(mon, state) || sensemon(mon, state)));
}

// C ref: display.c knowninvisible() (208-212), used by zap.c:bhitm after
// turning an unseen monster invisible. See-invisible and monster detection
// count only when the hero can see that square. The telepathy arm tests
// HTelepat & ~INTRINSIC: the timed and polymorph-form bits of the intrinsic,
// not the extrinsic ETelepat a helm or amulet gives.
export function knowninvisible(mon, state = game) {
    if (!mon?.minvis) return false;
    const { mx, my } = mon;
    if (cansee(mx, my, state)
        && (See_invisible(state.u)
            || Detect_monsters(state.u)))
        return true;
    return !Blind(state.u)
        && Boolean(HTelepat(state.u) & ~INTRINSIC)
        && dist2(mx, my, state.u?.ux, state.u?.uy) <= BOLT_LIM * BOLT_LIM;
}

const WALL_TYPES = new Set([
    SDOOR, VWALL, HWALL, TLCORNER, TRCORNER, BLCORNER, BRCORNER,
    CROSSWALL, TUWALL, TDWALL, TLWALL, TRWALL,
]);

// C ref: display.c wall_matrix[] and cross_matrix[][].
const T_D = 0;
const T_L = 1;
const T_U = 2;
const T_R = 3;
const T_STONE = 0;
const T_TLCORN = T_STONE + 1;
const T_TRCORN = T_TLCORN + 1;
const T_HWALL = T_TRCORN + 1;
const T_TDWALL = T_HWALL + 1;
const WALL_MATRIX = [
    [S_stone, S_tlcorn, S_trcorn, S_hwall, S_tdwall],
    [S_stone, S_trcorn, S_brcorn, S_vwall, S_tlwall],
    [S_stone, S_brcorn, S_blcorn, S_hwall, S_tuwall],
    [S_stone, S_blcorn, S_tlcorn, S_vwall, S_trwall],
];

const C_BL = 0;
const C_TL = 1;
const C_TR = 2;
const C_BR = 3;
const C_TRCORN = 0;
const C_BRCORN = C_TRCORN + 1;
const C_BLCORN = C_BRCORN + 1;
const C_TLWALL = C_BLCORN + 1;
const C_TUWALL = C_TLWALL + 1;
const C_CRWALL = C_TUWALL + 1;
const CROSS_MATRIX = [
    [S_brcorn, S_blcorn, S_tlcorn, S_tuwall, S_trwall, S_crwall],
    [S_blcorn, S_tlcorn, S_trcorn, S_trwall, S_tdwall, S_crwall],
    [S_tlcorn, S_trcorn, S_brcorn, S_tdwall, S_tlwall, S_crwall],
    [S_trcorn, S_brcorn, S_blcorn, S_tlwall, S_tuwall, S_crwall],
];

// C ref: display.c check_pos().  Rock, corridors, and secret doors represent
// unfinished exterior terrain.  isok() deliberately excludes map column 0.
function check_pos(level, x, y, which) {
    if (!isok(x, y)) return which;
    const typ = level.at(x, y).typ;
    return IS_STWALL(typ) || typ === CORR || typ === SCORR || typ === SDOOR
        ? which
        : 0;
}

function more_than_one(a, b, c) {
    return Boolean((a && (b || c)) || (b && (a || c)) || (c && (a || b)));
}

// C ref: display.c set_twall().
function set_twall(level, x1, y1, x2, y2, x3, y3) {
    const is1 = check_pos(level, x1, y1, WM_T_LONG);
    const is2 = check_pos(level, x2, y2, WM_T_BL);
    const is3 = check_pos(level, x3, y3, WM_T_BR);
    return more_than_one(is1, is2, is3) ? 0 : is1 + is2 + is3;
}

// C ref: display.c set_wall().
function set_wall(level, x, y, horizontal) {
    const is1 = horizontal
        ? check_pos(level, x, y - 1, WM_W_TOP)
        : check_pos(level, x - 1, y, WM_W_LEFT);
    const is2 = horizontal
        ? check_pos(level, x, y + 1, WM_W_BOTTOM)
        : check_pos(level, x + 1, y, WM_W_RIGHT);
    return more_than_one(is1, is2, 0) ? 0 : is1 + is2;
}

// C ref: display.c set_corn().  The fourth coordinate is the inner quarter.
function set_corn(level, x1, y1, x2, y2, x3, y3, x4, y4) {
    const is1 = check_pos(level, x1, y1, 1);
    const is2 = check_pos(level, x2, y2, 1);
    const is3 = check_pos(level, x3, y3, 1);
    const is4 = check_pos(level, x4, y4, 1);
    if (is4) return WM_C_INNER;
    return is1 && is2 && is3 ? WM_C_OUTER : 0;
}

// C ref: display.c set_crosswall().
function set_crosswall(level, x, y) {
    const is1 = check_pos(level, x - 1, y - 1, 1);
    const is2 = check_pos(level, x + 1, y - 1, 1);
    const is3 = check_pos(level, x + 1, y + 1, 1);
    const is4 = check_pos(level, x - 1, y + 1, 1);
    const count = is1 + is2 + is3 + is4;
    if (count > 1) {
        if (is1 && is3 && !is2 && !is4) return WM_X_TLBR;
        if (is2 && is4 && !is1 && !is3) return WM_X_BLTR;
        return 0;
    }
    if (is1) return WM_X_TL;
    if (is2) return WM_X_TR;
    if (is3) return WM_X_BR;
    if (is4) return WM_X_BL;
    return 0;
}

// C ref: display.c xy_set_wall_state().  This is exported because vault wall
// repair updates individual cells through the same source boundary.
export function xy_set_wall_state(x, y, state = game) {
    const level = state.level;
    const loc = level?.at(x, y);
    if (!loc) return;

    let mode;
    switch (loc.typ) {
    case SDOOR:
        mode = set_wall(level, x, y, Boolean(loc.horizontal));
        break;
    case VWALL:
        mode = set_wall(level, x, y, false);
        break;
    case HWALL:
        mode = set_wall(level, x, y, true);
        break;
    case TDWALL:
        mode = set_twall(level, x, y - 1, x - 1, y + 1, x + 1, y + 1);
        break;
    case TUWALL:
        mode = set_twall(level, x, y + 1, x + 1, y - 1, x - 1, y - 1);
        break;
    case TLWALL:
        mode = set_twall(level, x + 1, y, x - 1, y - 1, x - 1, y + 1);
        break;
    case TRWALL:
        mode = set_twall(level, x - 1, y, x + 1, y + 1, x + 1, y - 1);
        break;
    case TLCORNER:
        mode = set_corn(
            level, x - 1, y - 1, x, y - 1, x - 1, y, x + 1, y + 1,
        );
        break;
    case TRCORNER:
        mode = set_corn(
            level, x, y - 1, x + 1, y - 1, x + 1, y, x - 1, y + 1,
        );
        break;
    case BLCORNER:
        mode = set_corn(
            level, x, y + 1, x - 1, y + 1, x - 1, y, x + 1, y - 1,
        );
        break;
    case BRCORNER:
        mode = set_corn(
            level, x + 1, y, x + 1, y + 1, x, y + 1, x - 1, y - 1,
        );
        break;
    case CROSSWALL:
        mode = set_crosswall(level, x, y);
        break;
    default:
        return;
    }

    loc.flags = (loc.flags & ~WM_MASK) | mode;
}

// C ref: display.c set_wall_state(); called once by mklev after topologize().
export function set_wall_state(state = game) {
    for (let x = 0; x < COLNO; x++) {
        for (let y = 0; y < ROWNO; y++) xy_set_wall_state(x, y, state);
    }
}

function wallMode(loc) {
    // C's wall_info macro aliases struct rm.flags.
    return loc.flags & WM_MASK;
}

function only(seenv, bits) {
    return Boolean((seenv & bits) && !(seenv & ~bits));
}

// display.c t_warn(): the impossible() a T wall whose seen vector its mode
// cannot draw gets.
function t_warn(loc) {
    const WNAMES = {
        [TUWALL]: 'tuwall', [TLWALL]: 'tlwall', [TRWALL]: 'trwall',
        [TDWALL]: 'tdwall', [VWALL]: 'vwall', [HWALL]: 'hwall',
        [TLCORNER]: 'tlcorner', [TRCORNER]: 'trcorner',
        [BLCORNER]: 'blcorner', [BRCORNER]: 'brcorner',
    };
    const wname = WNAMES[loc.typ] ?? 'unknown';
    return new ImpossibleCall(`wall_angle: ${wname}: case ${wallMode(loc)}: `
        + `seenv = 0x${((loc.seenv ?? 0) & 0xFF).toString(16)}`);
}

// display.c set_corner(): a corner's mode outside 0, WM_C_OUTER and
// WM_C_INNER is reported and drawn as stone.
function* cornerAngle(seenv, mode, which, outer, inner, name) {
    if (mode === 0) return which;
    if (mode === WM_C_OUTER) return seenv & outer ? which : S_stone;
    if (mode === WM_C_INNER) return seenv & ~inner ? which : S_stone;
    yield new ImpossibleCall(`wall_angle: unknown ${name} mode ${mode}`);
    return S_stone;
}

// C ref: display.c wall_angle(). This returns an S_* cmap index, not a
// rendered character; cmap_to_glyph() numbers it and map_glyphinfo() picks
// the symbol. A step generator (js/source_steps.js): it yields the
// impossible() C prints for a wall whose wall_info mode its type does not
// know, which a wall gets when a level program that #wizloadlua runs puts it
// on a square whose flags held something else (a closed door's D_CLOSED is
// mode 4); the synchronous form below queues the report for the next message.
// scripts/wall-angle-callers.test.mjs lists the callers that still use it.
export function* wall_angle_steps(loc) {
    let seenv = (loc.seenv ?? 0) & 0xFF;
    const mode = wallMode(loc);

    switch (loc.typ) {
    case TUWALL:
    case TLWALL:
    case TRWALL:
    case TDWALL: {
        let row;
        if (loc.typ === TUWALL) {
            row = WALL_MATRIX[T_U];
            seenv = ((seenv >> 4) | (seenv << 4)) & 0xFF;
        } else if (loc.typ === TLWALL) {
            row = WALL_MATRIX[T_L];
            seenv = ((seenv >> 2) | (seenv << 6)) & 0xFF;
        } else if (loc.typ === TRWALL) {
            row = WALL_MATRIX[T_R];
            seenv = ((seenv >> 6) | (seenv << 2)) & 0xFF;
        } else {
            row = WALL_MATRIX[T_D];
        }

        let col;
        if (mode === 0) {
            if (seenv === SV4) col = T_TLCORN;
            else if (seenv === SV6) col = T_TRCORN;
            else if ((seenv & (SV3 | SV5 | SV7))
                || ((seenv & SV4) && (seenv & SV6))) col = T_TDWALL;
            else if (seenv & (SV0 | SV1 | SV2)) {
                col = seenv & (SV4 | SV6) ? T_TDWALL : T_HWALL;
            } else {
                yield t_warn(loc);
                col = T_STONE;
            }
        } else if (mode === WM_T_LONG) {
            if ((seenv & (SV3 | SV4))
                && !(seenv & (SV5 | SV6 | SV7))) col = T_TLCORN;
            else if ((seenv & (SV6 | SV7))
                && !(seenv & (SV3 | SV4 | SV5))) col = T_TRCORN;
            else if ((seenv & SV5)
                || ((seenv & (SV3 | SV4))
                    && (seenv & (SV6 | SV7)))) col = T_TDWALL;
            else {
                /* only SV0|SV1|SV2 */
                if (!only(seenv, SV0 | SV1 | SV2)) yield t_warn(loc);
                col = T_STONE;
            }
        } else if (mode === WM_T_BL) {
            if (only(seenv, SV4 | SV5)) col = T_TLCORN;
            else if ((seenv & (SV0 | SV1 | SV2 | SV7))
                && !(seenv & (SV3 | SV4 | SV5))) col = T_HWALL;
            else if (only(seenv, SV6)) col = T_STONE;
            else col = T_TDWALL;
        } else if (mode === WM_T_BR) {
            if (only(seenv, SV5 | SV6)) col = T_TRCORN;
            else if ((seenv & (SV0 | SV1 | SV2 | SV3))
                && !(seenv & (SV5 | SV6 | SV7))) col = T_HWALL;
            else if (only(seenv, SV4)) col = T_STONE;
            else col = T_TDWALL;
        } else {
            yield new ImpossibleCall(`wall_angle: unknown T wall mode ${mode}`);
            col = T_STONE;
        }
        return row[col];
    }

    case SDOOR:
        // rm.h:224 `#define arboreal_sdoor candig`.
        if (loc.candig) return S_tree;
        if (loc.horizontal) return yield* hwallAngle(seenv, mode);
        // Non-horizontal secret doors use the vertical-wall cases.
        // falls through
    case VWALL:
        if (mode === 0) return seenv ? S_vwall : S_stone;
        if (mode === 1) {
            return seenv & (SV1 | SV2 | SV3 | SV4 | SV5)
                ? S_vwall : S_stone;
        }
        if (mode === 2) {
            return seenv & (SV0 | SV1 | SV5 | SV6 | SV7)
                ? S_vwall : S_stone;
        }
        yield new ImpossibleCall(`wall_angle: unknown vwall mode ${mode}`);
        return S_stone;

    case HWALL:
        return yield* hwallAngle(seenv, mode);

    case TLCORNER:
        return yield* cornerAngle(
            seenv, mode, S_tlcorn, SV3 | SV4 | SV5, SV4, 'tlcorn',
        );
    case TRCORNER:
        return yield* cornerAngle(
            seenv, mode, S_trcorn, SV5 | SV6 | SV7, SV6, 'trcorn',
        );
    case BLCORNER:
        return yield* cornerAngle(
            seenv, mode, S_blcorn, SV1 | SV2 | SV3, SV2, 'blcorn',
        );
    case BRCORNER:
        return yield* cornerAngle(
            seenv, mode, S_brcorn, SV7 | SV0 | SV1, SV0, 'brcorn',
        );

    case CROSSWALL: {
        if (mode === 0) {
            if (seenv === SV0) return S_brcorn;
            if (seenv === SV2) return S_blcorn;
            if (seenv === SV4) return S_tlcorn;
            if (seenv === SV6) return S_trcorn;
            if (!(seenv & ~(SV0 | SV1 | SV2))
                && ((seenv & SV1) || seenv === (SV0 | SV2))) return S_tuwall;
            if (!(seenv & ~(SV2 | SV3 | SV4))
                && ((seenv & SV3) || seenv === (SV2 | SV4))) return S_trwall;
            if (!(seenv & ~(SV4 | SV5 | SV6))
                && ((seenv & SV5) || seenv === (SV4 | SV6))) return S_tdwall;
            if (!(seenv & ~(SV0 | SV6 | SV7))
                && ((seenv & SV7) || seenv === (SV0 | SV6))) return S_tlwall;
            return S_crwall;
        }

        if (mode >= WM_X_TL && mode <= WM_X_BR) {
            let row;
            if (mode === WM_X_TL) {
                row = CROSS_MATRIX[C_TL];
                seenv = ((seenv >> 4) | (seenv << 4)) & 0xFF;
            } else if (mode === WM_X_TR) {
                row = CROSS_MATRIX[C_TR];
                seenv = ((seenv >> 6) | (seenv << 2)) & 0xFF;
            } else if (mode === WM_X_BL) {
                row = CROSS_MATRIX[C_BL];
                seenv = ((seenv >> 2) | (seenv << 6)) & 0xFF;
            } else {
                row = CROSS_MATRIX[C_BR];
            }

            if (seenv === SV4) return S_stone;
            seenv &= ~SV4;
            let col;
            if (seenv === SV0) col = C_BRCORN;
            else if (seenv & (SV2 | SV3)) {
                if (seenv & (SV5 | SV6 | SV7)) col = C_CRWALL;
                else if (seenv & (SV0 | SV1)) col = C_TUWALL;
                else col = C_BLCORN;
            } else if (seenv & (SV5 | SV6)) {
                if (seenv & (SV1 | SV2 | SV3)) col = C_CRWALL;
                else if (seenv & (SV0 | SV7)) col = C_TLWALL;
                else col = C_TRCORN;
            } else if (seenv & SV1) {
                col = seenv & SV7 ? C_CRWALL : C_TUWALL;
            } else if (seenv & SV7) {
                col = seenv & SV1 ? C_CRWALL : C_TLWALL;
            } else {
                yield new ImpossibleCall('wall_angle: bottom of crwall check');
                col = C_CRWALL;
            }
            return row[col];
        }

        if (mode === WM_X_TLBR) {
            if (only(seenv, SV1 | SV2 | SV3)) return S_blcorn;
            if (only(seenv, SV5 | SV6 | SV7)) return S_trcorn;
            if (only(seenv, SV0 | SV4)) return S_stone;
            return S_crwall;
        }
        if (mode === WM_X_BLTR) {
            if (only(seenv, SV0 | SV1 | SV7)) return S_brcorn;
            if (only(seenv, SV3 | SV4 | SV5)) return S_tlcorn;
            if (only(seenv, SV2 | SV6)) return S_stone;
            return S_crwall;
        }
        yield new ImpossibleCall('wall_angle: unknown crosswall mode');
        return S_stone;
    }

    default:
        yield new ImpossibleCall(`wall_angle: unexpected wall type ${loc.typ}`);
        return S_stone;
    }
}

// display.c wall_angle()'s HWALL case, which a horizontal secret door
// reaches through `goto horiz`.
function* hwallAngle(seenv, mode) {
    if (mode === 0) return seenv ? S_hwall : S_stone;
    if (mode === 1) {
        return seenv & (SV3 | SV4 | SV5 | SV6 | SV7)
            ? S_hwall : S_stone;
    }
    if (mode === 2) {
        return seenv & (SV0 | SV1 | SV2 | SV3 | SV7)
            ? S_hwall : S_stone;
    }
    yield new ImpossibleCall(`wall_angle: unknown hwall mode ${mode}`);
    return S_stone;
}

// wall_angle() for a caller that cannot wait: an impossible() is a gap.
export function wall_angle(loc) {
    return finish_steps(wall_angle_steps(loc), sync_impossible, game);
}

// C ref: display.c reset_glyphmap() (3078-3082), which stores NO_COLOR for
// every glyph when !iflags.use_color, or on the Rogue level without
// has_rogue_color. The symset's nocolor field is read only inside
// has_rogue_color: a roguesymset that failed to load, or "default", leaves
// it 0 through clear_symsetentry(), and the Rogue level is still colourless.
// C ref: windows.c has_color(), the colour test.
function mapColorEnabled(state) {
    return glyphmap_use_color(state)
        && !(isRogueLevelForState(state) && !hasRogueColor(state));
}

function recorderMapColor(color, state) {
    if (!mapColorEnabled(state)) return NO_COLOR;
    // Recorder patch 006 serializes terminal-default gray as NO_COLOR. Black
    // stays CLR_BLACK: use_darkgray remaps it to wire color 8 (bright black),
    // while !use_darkgray leaves zero in the shadow cell, which the
    // serializer treats as its terminal-default sentinel. GameDisplay
    // serializes either as the default, as the Phase I decoder reads SGR 90;
    // phase2-adapter.mjs tells them apart.
    if (color === CLR_GRAY) return NO_COLOR;
    return color;
}

/**
 * C ref: display.c reset_glyphmap()'s GLYPH_CMAP_B_OFF arm (2906-2928), the
 * half inside its `if (!iflags.use_color)`. Where colour is off and two pieces
 * of terrain draw the same byte, C marks the rarer one so that tty can print
 * it in inverse video and keep them apart.
 *
 * The gate is C's own, and it is not the gate MG_BW_ENGR sits behind: the
 * CMAP_A arm raises that bit whatever the colour option says. Only
 * tty_print_glyph() consults iflags.use_inverse, which is why no term for it
 * appears here.
 */
function cmapBlackAndWhiteFlags(cmap, state) {
    if (glyphmap_use_color(state)) return 0;
    const symbol = cmap_symbol_byte(cmap, state);
    switch (cmap) {
    case S_lava:
    case S_lavawall:
        return symbol === cmap_symbol_byte(S_pool, state)
            || symbol === cmap_symbol_byte(S_water, state) ? MG_BW_LAVA : 0;
    case S_ice:
        return symbol === cmap_symbol_byte(S_room, state)
            || symbol === cmap_symbol_byte(S_darkroom, state) ? MG_BW_ICE : 0;
    case S_sink:
        return symbol === cmap_symbol_byte(S_fountain, state)
            ? MG_BW_SINK : 0;
    default:
        return 0;
    }
}

function withAccessibilityMetadata(
    glyph,
    kind,
    identity,
    subject,
    description = null,
) {
    // Keep these sidecars non-enumerable so ordinary presentation copies retain
    // their established shape. Display-buffer and map-memory boundaries copy
    // the selected metadata they need explicitly.
    Object.defineProperties(glyph, {
        a11yKind: {
            configurable: true,
            value: kind,
        },
        a11yIdentity: {
            configurable: true,
            value: identity,
        },
        a11ySubject: {
            configurable: true,
            value: subject,
        },
        a11yDescription: {
            configurable: true,
            value: description,
        },
    });
    return glyph;
}

// The accessibility sidecars a cmap glyph carries. Everything in them is a
// function of the cmap index, which map_glyphinfo() recovers from the glyph
// number, so nothing about them has to be stored alongside the number.
function withCmapAccessibility(glyph, cmap, customizationName) {
    const kind = cmap >= S_stone && cmap <= S_trwall
        ? 'wall'
        : cmap >= S_room && cmap <= S_darkroom
            ? 'room'
            : cmap >= S_upstair && cmap <= S_fountain
                ? 'furniture'
                : 'cmap';
    return withAccessibilityMetadata(
        glyph,
        kind,
        `cmap:${cmap}:${customizationName ?? ''}`,
        { type: 'cmap', symbol: cmap },
    );
}

// C ref: termcap.c graph_off(), the DECgraphics flag carried on each symbol.
// C ref: termcap.c init_hilite(): for TERM=xterm-256color it sets
// iflags.colorcount to 256 and every hilites[] entry, which the port assumes.
// C ref: termcap.c term_end_color(), the colour of each cell.
// C ref: wintty.c end_glyphout(): it turns off the DECgraphics flag and colour
// after a glyph; the port carries both on each cell, so text written later is
// never DEC or coloured.
function glyphPresentation(symbol, color, state, customization = null) {
    // wintty.c tty_print_glyph() prints a glyph's gm.u sequence only while
    // SYMHANDLING(H_UTF8), the handling of gs.symset[gc.currentgraphics].
    // reset_glyphmap() leaves gm.u in place, so on the Rogue level, whose
    // set is not UTF-8, a primary-set customization is still attached but
    // g_putch() prints the symbol's byte instead.
    const customCh = state.gs?.symset?.[
        state.gc?.currentgraphics
    ]?.handling === H_UTF8 ? customization?.displayCh : undefined;
    const displayCh = customCh ?? symbol.displayCh;
    const result = {
        // tty_print_glyph() sends UTF-8 customizations through g_pututf8().
        // Recorder patch 006 does not mirror that byte sequence into its
        // shadow frame, so its existing cell stays untouched.  The browser
        // still receives the Unicode presentation independently.
        ch: customCh ? null : symbol.ch,
        color: recorderMapColor(
            customization?.basicColor ?? color,
            state,
        ),
        dec: symbol.dec,
    };
    if (Number.isInteger(symbol.ttychar)) {
        Object.defineProperty(result, 'ttychar', { value: symbol.ttychar });
    }
    if (displayCh) result.displayCh = displayCh;
    if (customization?.rgb) {
        // glyphs.c apply_customizations() stores gm.customcolor whatever
        // iflags.use_color says; tty_print_glyph() reads the option when it
        // prints the cell (print_glyph_cell()).
        result.rgb = [...customization.rgb];
        result.displayColor = `rgb(${customization.rgb.join(', ')})`;
        // wintty.c tty_print_glyph() (3893-3913) prints an RGB customcolor
        // with term_start_extracolor() and skips term_start_color(). The
        // recorder's TERM, xterm-256color, sets colorcount to 256, so this
        // is the path taken, and recorder patch 006 hooks only
        // term_start_color(): the captured cell keeps the default colour.
        result.color = NO_COLOR;
    }
    return result;
}

// C's glyph_info carries the glyph number beside its resolved presentation.
// Keep the number non-enumerable so renderer-facing records retain their
// established shape while display.c glyph_at() consumers can read identity.
function withLogicalGlyph(presentation, glyph) {
    if (!Number.isInteger(glyph)) return presentation;
    Object.defineProperty(presentation, 'glyph', { value: glyph });
    return presentation;
}

// C's glyph_info carries gm.glyphflags from glyphmap[] into gg.gbuf, and
// wintty.c tty_print_glyph() reads them there each time it prints the cell.
// Non-enumerable for the reason the glyph number is.
function withGlyphflags(presentation, glyphflags) {
    Object.defineProperty(presentation, 'glyphflags', { value: glyphflags });
    return presentation;
}

// An extension module's species has no glyphs of its own: it is drawn
// with the glyph of the native type it is `like` (phase2/extensions/API.md,
// `color`), whose index js/extension_api.js keeps as data.mod.like. Every
// monster glyph is made here, so no module index reaches a glyph number.
function genderedMonsterGlyph(mnum, female, maleOffset, femaleOffset) {
    if (mnum >= NUMMONS) mnum = game.mons[mnum]?.mod?.like ?? mnum;
    return Number.isInteger(mnum)
        ? mnum + (female ? femaleOffset : maleOffset)
        : undefined;
}

function drawbridgeMask(loc) {
    // C stores drawbridgemask in the rm union; JS owns the value in flags.
    return loc.flags ?? 0;
}

function accessibilityOverridesEnabled(state) {
    // C ref: display.c map_glyphinfo() and reset_glyphmap().  Merely defining
    // S_hero_override or S_pet_override is insufficient; sysconf must also
    // enable the accessibility glyph behavior.
    return state.sysopt?.accessibility === 1;
}

export function hero_glyph_info(state = game) {
    // C ref: display.h hero_glyph (654-656), the species half:
    // (Upolyd || !flags.showrace) ? u.umonnum : gu.urace.mnum. A polymorphed
    // hero shows her form rather than her race even with 'showrace' on, which
    // is why the disjunct is here and not only the option. Upolyd() is always
    // false while polyself is unported, so today the option alone decides.
    const showRace = Boolean(state.flags?.showrace);
    const mnum = (Upolyd(state.u) || !showRace)
        ? state.u?.umonnum : state.urace?.mnum;
    const species = state.mons?.[mnum] ?? state.youmonst?.data;
    const symbol = (accessibilityOverridesEnabled(state)
        ? optional_misc_symbol(SYM_HERO_OVERRIDE, state) : null)
        ?? monster_class_symbol(species?.mlet ?? 53, state);
    const logicalGlyph = genderedMonsterGlyph(
        mnum,
        Ugender(state),
        GLYPH_MON_MALE_OFF,
        GLYPH_MON_FEM_OFF,
    );
    const customization = numeric_glyph_customization(logicalGlyph, state);
    const glyph = glyphPresentation(
        symbol,
        monsterGlyphColor(logicalGlyph, species?.mcolor ?? CLR_WHITE, state),
        state,
        customization,
    );
    // C ref: display.c map_glyphinfo() (2620-2632). The hero's color tweak
    // replaces the stored glyphmap color, so it survives reset_glyphmap()
    // turning colors off on a Rogue level without Rogue IBM colors. It
    // changes gm.sym.color only; wintty.c tty_print_glyph() prints a
    // customcolor instead (see glyphPresentation()).
    if (state.iflags?.wc_color !== false && !Upolyd(state.u)
        && customization?.basicColor == null && !glyph.rgb) {
        if (hasRogueColor(state)) glyph.color = CLR_YELLOW;
        else if (showRace) glyph.color = HI_DOMESTIC;
    }
    // C ref: display.h hero_glyph (654-656). The hero's own square takes an
    // ordinary monster glyph, so reset_glyphmap()'s GLYPH_MON arm gives it
    // MG_MALE or MG_FEMALE like any other monster -- but from Ugender rather
    // than from a mon->female, because the hero is not a struct monst.
    // display.c map_glyphinfo() (2645) adds MG_HERO on the hero's square.
    withGlyphflags(glyph, monsterGenderFlag(Ugender(state)) | MG_HERO);
    return withLogicalGlyph(
        glyph,
        logicalGlyph,
    );
}

// C ref: display.h display_self() (251-260). Keep this as a separate helper
// because display.c newsym() uses it as the only permitted update while the
// hero is swallowed.
export function display_self(state = game) {
    if (state !== game)
        throw new TypeError('display_self() draws the global game state');
    const steed = game.u?.usteed;
    let hero;
    if (steed && mon_visible(steed, game)) {
        hero = riddenMonsterGlyphInfo(steed, game);
    } else {
        // display.h display_self(): self-disguises use direct glyphs, without
        // monster-mimic hallucination or object-memory mapping draws.
        const appearance = M_AP_TYPE(game.youmonst);
        if (appearance === M_AP_NOTHING) {
            hero = hero_glyph_info(game);
        } else {
            const glyph = appearance === M_AP_FURNITURE
                ? cmap_to_glyph(game.youmonst.mappearance, game)
                : appearance === M_AP_OBJECT
                    ? objnum_to_glyph(game.youmonst.mappearance)
                    : genderedMonsterGlyph(game.youmonst.mappearance, Ugender(game),
                        GLYPH_MON_MALE_OFF, GLYPH_MON_FEM_OFF);
            hero = map_glyphinfo(glyph, game, {x: game.u.ux, y: game.u.uy});
        }
    }
    show_glyph_cell(game.u.ux, game.u.uy, hero);
}

function withMonsterAccessibility(
    glyph,
    monster,
    species,
    state,
    identityVariant = 'monster',
) {
    if (!state.a11y?.glyph_updates) return glyph;
    return withAccessibilityMetadata(
        glyph,
        'monster',
        `monster:${identityVariant}:${species?.pmidx ?? -1}:${monster.female ? 1 : 0}`,
        { type: 'monster', monster, species },
    );
}

function actualMonsterGlyphInfo(monster, state) {
    const symbol = monster.mtame && accessibilityOverridesEnabled(state)
        ? optional_misc_symbol(SYM_PET_OVERRIDE, state)
            ?? monster_class_symbol(monster.data.mlet, state)
        : monster_class_symbol(monster.data.mlet, state);
    const mnum = monster.data?.pmidx;
    const logicalGlyph = monster.mtame
        ? genderedMonsterGlyph(
            mnum,
            monster.female,
            GLYPH_PET_MALE_OFF,
            GLYPH_PET_FEM_OFF,
        )
        : genderedMonsterGlyph(
            mnum,
            monster.female,
            GLYPH_MON_MALE_OFF,
            GLYPH_MON_FEM_OFF,
        );
    const glyph = glyphPresentation(
        symbol,
        monsterGlyphColor(logicalGlyph, monster.data.mcolor, state),
        state,
        numeric_glyph_customization(logicalGlyph, state),
    );
    // C ref: display.h pet_to_glyph() (563-565) and mon_to_glyph() (554-556),
    // resolved through reset_glyphmap()'s pet arms (3036-3049) and ordinary
    // monster arms (3050-3065). Pet highlighting is a tty presentation
    // attribute; it does not alter the remembered floor glyph.
    withGlyphflags(
        glyph,
        (monster.mtame ? MG_PET : 0) | monsterGenderFlag(monster.female),
    );
    withLogicalGlyph(glyph, logicalGlyph);
    return withMonsterAccessibility(
        glyph,
        monster,
        monster.data,
        state,
        monster.mtame ? 'pet' : 'monster',
    );
}

// C ref: detect.c map_monst() (122-133). The temporary detector display uses
// the monster's real mon_to_glyph()/pet_to_glyph() presentation, even when a
// monster is currently mimicking furniture, an object, or another monster.
// The ordinary display_monster() path intentionally does something different
// for those disguises, so keep this producer separate from monster_glyph_info.
export function map_monster_glyph_info(monster, state = game) {
    if (!monster?.data)
        throw new TypeError('map_monster_glyph_info requires monster data');
    // C's detected_mon_to_glyph()/pet_to_glyph()/mon_to_glyph() all pass
    // through what_mon(), so hallucination replaces the displayed species and
    // consumes one display-RNG draw even during a temporary detector frame.
    // mondata.h monsym() reads the default class symbol, not its index.
    if (monsterClassSymbol(monster.data.mlet) === ' ')
        return detectedMonsterGlyphInfo(monster, state);
    return presentedMonsterGlyphInfo(
        monster, state, false, Boolean(monster.mtame),
    );
}

// C ref: display.h mon_to_glyph() (554-556).  This producer is deliberately
// separate from map_monster_glyph_info(): flash_mon() calls mon_to_glyph(),
// which always uses the ordinary monster range even when the monster is tame.
// Hallucination still replaces the species with one display-RNG draw, while
// mon->female continues to choose the glyph half.
// Copies: display.h mon_to_glyph() is also ported as pager.js mon_to_glyph().
// A change to it must reach every copy.
export function mon_to_glyph(
    monster, state = game, displayRandom = rn2_on_display_rng,
) {
    if (!monster?.data)
        throw new TypeError('mon_to_glyph requires monster data');
    return presentedMonsterGlyphInfo(
        monster, state, false, false, true, displayRandom,
    );
}

function displayDraw(random, bound) {
    const result = random(bound);
    if (!Number.isInteger(result) || result < 0 || result >= bound) {
        throw new RangeError(
            `display RNG returned ${result} outside 0..${bound - 1}`,
        );
    }
    return result;
}

export function random_object_glyph_info(
    state = game,
    displayRandom = rn2_on_display_rng,
) {
    // C ref: display.h random_obj_to_glyph() (932-936). A random corpse draws
    // its displayed body in the plain body range; every other random object
    // takes objnum_to_glyph()'s plain object range, a STATUE included, which
    // is why a hallucinated statue drawn this way shows the generic rock-class
    // statue. Neither arm asks obj_is_piletop(), and neither reaches
    // statue_to_glyph(). So this cannot route through object_glyph_info():
    // that function dispatches otyp === STATUE to statue_to_glyph(), which
    // reads a corpsenm the synthetic object does not carry, and the NaN it
    // returns reaches map_glyphinfo() as an unresolvable number.
    const randomType = FIRST_OBJECT + displayDraw(
        displayRandom,
        NUM_OBJECTS - FIRST_OBJECT,
    );
    const type = state.objects?.[randomType];
    if (!type) {
        throw new Error(
            'random object display requires the complete object catalog',
        );
    }
    const randomObject = {
        otyp: randomType,
        oclass: type.oc_class,
        dknown: true,
    };
    // C's ternary draws the species only on the corpse arm, after the object
    // draw, and that order is observable in the display-RNG stream.
    if (randomType === CORPSE)
        randomObject.corpsenm = displayDraw(displayRandom, NUMMONS);
    const glyph = map_glyphinfo(
        randomType === CORPSE
            ? randomObject.corpsenm + GLYPH_BODY_OFF
            : objnum_to_glyph(randomType),
        state,
    );
    if (!state.a11y?.glyph_updates) return glyph;
    return withObjectAccessibility(glyph, randomObject, state);
}


export function hallucinated_statue_glyph_info(
    state = game,
    displayRandom = rn2_on_display_rng,
) {
    // display.h statue_to_glyph(): the random species choice precedes the
    // gender draw, and the glyph the two build lands in the ordinary monster
    // range, not in either statue range. `!(rng)(2)` picks the male half, so a
    // nonzero draw is the female one, and reset_glyphmap()'s GLYPH_MON_FEM
    // arm gives that half MG_FEMALE.
    const species = state.mons?.[displayDraw(displayRandom, NUMMONS)];
    if (!species) {
        throw new Error(
            'hallucinated statue display requires the complete monster catalog',
        );
    }
    const female = displayDraw(displayRandom, 2) !== 0;
    return actualMonsterGlyphInfo({ data: species, mtame: 0, female }, state);
}

// C ref: worm.c detect_wsegs() (523-540), the glyph for one tail segment.
// detect_wsegs() evaluates what_mon(PM_LONG_WORM_TAIL, newsym_rn2) once,
// before its loop, so a hallucinating hero draws one display-RNG species for
// the whole tail. wormTailSpeciesDraw() is that draw; every segment's glyph
// then reuses its result.
export function wormTailSpeciesDraw(state = game) {
    return Hallucination(state.u)
        ? rn2_on_display_rng(NUMMONS, state) : PM_LONG_WORM_TAIL;
}

// detected_monnum_to_glyph(), petnum_to_glyph() or monnum_to_glyph() of
// that species, with the worm's gender.
export function wormTailGlyphInfo(worm, what_tail, useDetectionGlyph,
    state = game) {
    const tail = { ...worm, data: state.mons?.[PM_LONG_WORM_TAIL] };
    if (!tail.data || !state.mons?.[what_tail]) {
        throw new Error(
            'worm-tail detection requires the complete monster catalog',
        );
    }
    return presentedMonsterGlyphInfo(
        tail,
        state,
        Boolean(useDetectionGlyph),
        !useDetectionGlyph && Boolean(worm.mtame),
        Boolean(useDetectionGlyph),
        () => what_tail,
    );
}

// C ref: display.c display_monster()'s final pet/detected/ordinary branch.
// Hallucination changes the presented species for both detected and physically
// seen monsters, but not the gender half of the range each of the three
// what_mon() macros picks: that stays mon->female whatever species is shown.
function presentedMonsterGlyphInfo(
    monster,
    state,
    detected,
    pet = false,
    forceOrdinary = false,
    displayRandom = rn2_on_display_rng,
) {
    const hallucinating = Hallucination(state.u);
    if (monster.mtame && !hallucinating && !forceOrdinary)
        return actualMonsterGlyphInfo(monster, state);
    const species = hallucinating
        ? state.mons?.[displayRandom(NUMMONS)]
        : monster.data;
    if (!species) {
        throw new Error(
            'monster display requires the complete monster catalog',
        );
    }
    const mnum = species.pmidx;
    const logicalGlyph = detected
        ? genderedMonsterGlyph(
            mnum,
            monster.female,
            GLYPH_DETECT_MALE_OFF,
            GLYPH_DETECT_FEM_OFF,
        )
        : genderedMonsterGlyph(
            mnum,
            monster.female,
            pet ? GLYPH_PET_MALE_OFF : GLYPH_MON_MALE_OFF,
            pet ? GLYPH_PET_FEM_OFF : GLYPH_MON_FEM_OFF,
        );
    const glyph = glyphPresentation(
        monster_class_symbol(species.mlet, state),
        monsterGlyphColor(logicalGlyph, species.mcolor, state),
        state,
        numeric_glyph_customization(logicalGlyph, state),
    );
    withGlyphflags(
        glyph,
        (detected ? MG_DETECT : monster.mtame && pet ? MG_PET : 0)
        | monsterGenderFlag(monster.female),
    );
    withLogicalGlyph(glyph, logicalGlyph);
    return withMonsterAccessibility(
        glyph,
        monster,
        species,
        state,
        detected ? 'detected' : 'monster',
    );
}

// C ref: display.h ridden_mon_to_glyph() (560-562), reached from
// display_self()'s maybe_display_usteed() (246-249). reset_glyphmap()
// (display.c:2986-3003) gives a ridden glyph the species symbol and mon_color()
// and sets MG_RIDDEN rather than MG_PET, so neither the SYM_PET_OVERRIDE
// accessibility symbol nor win/tty/wintty.c's hilite_pet attribute applies to
// it. what_mon() replaces the species under Hallucination, at the cost of one
// display-RNG draw.
function riddenMonsterGlyphInfo(monster, state) {
    const species = Hallucination(state.u)
        ? state.mons?.[rn2_on_display_rng(NUMMONS, state)] : monster.data;
    if (!species) {
        throw new Error(
            'ridden monster display requires the complete monster catalog',
        );
    }
    const logicalGlyph = genderedMonsterGlyph(
        species.pmidx,
        monster.female,
        GLYPH_RIDDEN_MALE_OFF,
        GLYPH_RIDDEN_FEM_OFF,
    );
    const glyph = glyphPresentation(
        monster_class_symbol(species.mlet, state),
        monsterGlyphColor(logicalGlyph, species.mcolor, state),
        state,
        numeric_glyph_customization(logicalGlyph, state),
    );
    withGlyphflags(glyph, MG_RIDDEN | monsterGenderFlag(monster.female));
    withLogicalGlyph(
        glyph,
        logicalGlyph,
    );
    return withMonsterAccessibility(
        glyph, monster, species, state, 'ridden',
    );
}

// C ref: display.c display_monster() with sightflags == DETECTED and
// win/tty/wintty.c tty_print_glyph()'s MG_DETECT handling.  Tame monsters use
// their pet presentation unless hallucination defeats that source exception.
function detectedMonsterGlyphInfo(monster, state) {
    return presentedMonsterGlyphInfo(monster, state, true);
}

function mimickedMonsterGlyphInfo(monster, state) {
    // C ref: display.c display_monster(), M_AP_MONSTER. This transient
    // disguise uses mappearance unless Hallucination replaces it with one
    // display-RNG species draw; tame highlighting does not apply.
    const speciesIndex = Hallucination(state.u)
        ? rn2_on_display_rng(NUMMONS, state) : monster.mappearance;
    const species = state.mons?.[speciesIndex];
    if (!species) {
        throw new Error(
            'mimicked monster display requires the complete monster catalog',
        );
    }
    const logicalGlyph = genderedMonsterGlyph(
        speciesIndex,
        monster.female,
        GLYPH_MON_MALE_OFF,
        GLYPH_MON_FEM_OFF,
    );
    const glyph = glyphPresentation(
        monster_class_symbol(species.mlet, state),
        monsterGlyphColor(logicalGlyph, species.mcolor, state),
        state,
        numeric_glyph_customization(logicalGlyph, state),
    );
    // display.c:578-581 passes mgendercode, which :524 read from the
    // *mimicking* monster's mon->female. The species on show is the
    // appearance's; the gender half of the range is not.
    withGlyphflags(glyph, monsterGenderFlag(monster.female));
    withLogicalGlyph(
        glyph,
        logicalGlyph,
    );
    return withMonsterAccessibility(
        glyph, monster, species, state, 'disguise',
    );
}

function mimicObject(monster, x = monster.mx, y = monster.my) {
    const storedCorpsenm = monster.mextra?.mcorpsenm;
    return {
        // display.c display_monster() initializes this temporary object from
        // zeroobj, so its class intentionally remains zero.
        otyp: monster.mappearance,
        oclass: 0,
        corpsenm: Number.isInteger(storedCorpsenm)
            && storedCorpsenm !== NON_PM
            ? storedCorpsenm : PM_TENGU,
        // display_monster() deliberately uses PM_TENGU when mextra has no
        // mcorpsenm. Corpse color and statue presentation can observe it.
        dknown: false,
        ox: x,
        oy: y,
    };
}

export function monster_glyph_info(monster, state = game) {
    if (!monster?.data)
        throw new TypeError('monster_glyph_info requires monster data');
    const appearanceType = monster.m_ap_type & M_AP_TYPMASK;
    if (appearanceType === M_AP_FURNITURE) {
        // C ref: display.c display_monster()'s M_AP_FURNITURE arm (543-562).
        // makemon.c stores an S_* index in mappearance, and this is the whole
        // of what C does with it: cmap_to_glyph(sym), independently of the
        // terrain underneath. cmap_to_glyph() gives S_altar the neutral altar
        // rather than any alignment the mimic carries.
        return map_glyphinfo(
            cmap_to_glyph(monster.mappearance, state), state,
        );
    }
    if (appearanceType === M_AP_OBJECT) {
        // map_object() observes only glyph_is_generic_object().  Class zero
        // is deliberately outside that glyph range, so even a nearby fake
        // gem or spellbook remains unobserved.
        return object_glyph_info(mimicObject(monster), state);
    }
    if (appearanceType === M_AP_MONSTER)
        return mimickedMonsterGlyphInfo(monster, state);
    return presentedMonsterGlyphInfo(monster, state, false);
}

const DISPLAY_PHYSICALLY_SEEN = 1;
const DISPLAY_DETECTED = 2;

// C ref: display.c display_monster() (514-621). Coordinates identify a worm
// segment independently of the monster's head coordinates; C's is_worm_tail
// macro is exactly this comparison and does not depend on worm.c:see_wsegs.
function display_monster(x, y, monster, sightflags, wormTail, state = game) {
    if (state !== game)
        throw new Error('display_monster requires the active display state');
    if (!monster?.data)
        throw new TypeError('display_monster requires monster data');

    const appearanceType = (monster.m_ap_type ?? M_AP_NOTHING)
        & M_AP_TYPMASK;
    const monMimic = appearanceType !== M_AP_NOTHING;
    const sensed = monMimic && (
        Protection_from_shape_changers(state.u)
        || sensemon(monster, state)
    );

    // C checks physical sight before the real monster. Each mimic appearance
    // therefore has its own memory and drawing effects before the final
    // sensed-monster arm below.
    if (monMimic && sightflags === DISPLAY_PHYSICALLY_SEEN) {
        switch (appearanceType) {
        case M_AP_FURNITURE: {
            const glyphNumber = cmap_to_glyph(monster.mappearance, state);
            const glyph = map_glyphinfo(glyphNumber, state);
            const location = state.level.at(x, y);
            // display.c writes levl[x][y].glyph even when the mimic is sensed
            // or hero_memory is disabled.
            location.remembered_glyph
                = remembered_glyph_from_presentation(glyph);
            if (!sensed) {
                show_glyph_cell(x, y, glyph);
                lastseentyp_grid(state)[x][y]
                    = cmap_to_type(monster.mappearance);
            }
            break;
        }
        case M_AP_OBJECT: {
            // display.c map_object() only observes a generic glyph, not an
            // object whose class-zero presentation is GLYPH_OBJ_OFF. Compute
            // that source gate through the existing object presenter while
            // retaining map_object()'s memory/show ordering.
            const mapped = mappedObjectGlyphInfo(
                mimicObject(monster, x, y), state,
            );
            if (state.level.flags?.hero_memory) {
                state.level.at(x, y).remembered_glyph
                    = remembered_glyph_from_presentation(mapped.remembered);
            }
            if (!sensed) show_glyph_cell(x, y, mapped.shown);
            break;
        }
        case M_AP_MONSTER:
            // The appearance is transient. display_monster() uses the
            // mimic's gender even if mappearance names another species.
            show_glyph_cell(
                x, y, mimickedMonsterGlyphInfo(monster, state),
            );
            break;
        default:
            // C: impossible("display_monster:  bad m_ap_type value [ = %d ]",
            //               (int) mon->m_ap_type);
            // The arm then falls through to mon_to_glyph().
            sync_impossible(
                `display_monster:  bad m_ap_type value [ = ${monster.m_ap_type} ]`,
                state);
            show_glyph_cell(
                x, y, presentedMonsterGlyphInfo(monster, state, false),
            );
            break;
        }
    }

    if (!monMimic || sensed) {
        const presented = wormTail
            ? { ...monster, data: state.mons?.[PM_LONG_WORM_TAIL] }
            : monster;
        if (!presented.data) {
            throw new Error(
                'worm-tail display requires PM_LONG_WORM_TAIL in the monster catalog',
            );
        }
        const detected = sightflags === DISPLAY_DETECTED;
        const glyph = presentedMonsterGlyphInfo(
            presented, state, detected,
        );

        show_mon_or_warn(x, y, glyph, state);
        monster.meverseen = 1;
    }
}

function is_worm_tail_at(monster, x, y) {
    return Boolean(monster && (x !== monster.mx || y !== monster.my));
}

// C ref: display.h mon_warning() and display.c warning_of().
function monsterWarnsHero(monster, state) {
    if (!monster || monster.mpeaceful || !Warning(state.u))
        return false;
    const warningLevel = Math.trunc((monster.m_lev ?? 0) / 4);
    const threshold = state.context.warnlevel;
    return dist2(
        monster.mx,
        monster.my,
        state.u?.ux ?? 0,
        state.u?.uy ?? 0,
    ) < 100 && warningLevel >= threshold;
}

// C ref: display.c warning_of() (654-662).  Keep the predicate in
// monsterWarnsHero(), which is also what the warning glyph uses, and expose
// the source helper for detect.c mfind0()/warnreveal callers.  This helper is
// pure: C only reads the warning property, distance, and monster level.
export function warning_of(monster, state = game) {
    if (!monsterWarnsHero(monster, state)) return 0;
    return Math.min(
        Math.trunc((monster.m_lev ?? 0) / 4),
        WARNCOUNT - 1,
    );
}

// C ref: display.h warning_to_glyph() (553), as the glyph's presentation:
// the warning symbol and colour of one warning level.
export function warning_to_glyph(warningLevel, state = game) {
    const glyph = glyphPresentation(
        symbol_at(SYM_OFF_W + warningLevel, state),
        warningGlyphColor(warningLevel, state),
        state,
        numeric_glyph_customization(warningLevel + GLYPH_WARNING_OFF, state),
    );
    withLogicalGlyph(glyph, warningLevel + GLYPH_WARNING_OFF);
    return glyph;
}

function warningGlyphInfo(monster, state) {
    const warningLevel = Hallucination(state.u)
        ? rn2_on_display_rng(WARNCOUNT - 1, state) + 1
        : Math.min(
            Math.trunc((monster.m_lev ?? 0) / 4),
            WARNCOUNT - 1,
        );
    const glyph = warning_to_glyph(warningLevel, state);
    if (!state.a11y?.glyph_updates) return glyph;
    return withAccessibilityMetadata(
        glyph,
        'warning',
        `warning:${warningLevel}`,
        { type: 'warning', index: warningLevel },
    );
}

// C ref: display.c show_mon_or_warn() (482-500). Both a monster and its
// warning glyph replace a remembered invisible marker; restore the known
// square contents first, including an object visible beneath the overlay.
function show_mon_or_warn(x, y, glyph, state = game) {
    if (state !== game)
        throw new Error('show_mon_or_warn requires the active display state');
    const location = state.level?.at(x, y);
    if (glyph_is_invisible(location?.remembered_glyph?.glyph)) {
        unmap_object(x, y, state);
        const object = vobj_at(x, y, state);
        if (cansee(x, y, state) && object)
            map_object(object, false, state);
    }
    show_glyph_cell(x, y, glyph);
}

// C ref: display.c display_warning() (630-649). newsym() calls this only for
// a warning-bearing monster; the same source helper handles its memory and
// screen update for both in-sight and out-of-sight warning glyphs.
function display_warning(monster, state = game) {
    let glyph;
    if (monsterWarnsHero(monster, state)) {
        glyph = warningGlyphInfo(monster, state);
    } else if (warningMatches(monster, state)) {
        // C: mon_to_glyph(mon, rn2_on_display_rng), as display_monster()'s
        // M_AP_NOTHING arm draws it.
        glyph = presentedMonsterGlyphInfo(monster, state, false);
    } else {
        // C: impossible("display_warning did not match warning type?");
        sync_impossible('display_warning did not match warning type?', state);
        return;
    }
    show_mon_or_warn(monster.mx, monster.my, glyph, state);
}

// C ref: display.h vobj_at() (22), the head of the floor pile at <x,y>. The
// name says "visible object", but the macro is a plain read of
// svl.level.objects[x][y]: it is a vestige of unimplemented invisible objects,
// as display.h:17-21 records, and it applies no visibility test at all.
export function vobj_at(x, y, state = game) {
    return state.level?.objects?.[x]?.[y] ?? null;
}

// C ref: display.h obj_is_generic().  Unobserved potions, real/glass gems,
// and ordinary spellbooks conceal their description color until nearby.
export function object_is_generic(obj) {
    return !obj?.dknown
        && (obj?.oclass === POTION_CLASS
            || (obj?.otyp >= FIRST_REAL_GEM && obj.otyp <= LAST_GLASS_GEM)
            || (obj?.otyp >= FIRST_SPELL && obj.otyp <= LAST_SPELL));
}

// C ref: display.h obj_is_piletop(). A top boulder conceals non-boulders
// beneath it, but two stacked boulders still use the pile-top glyph family.
export function object_is_piletop(obj, state = game) {
    const next = state.level?.objects?.[obj.ox]?.[obj.oy]?.nexthere;
    return obj.where === OBJ_FLOOR
        && Boolean(next)
        && (obj.otyp !== BOULDER || next.otyp === BOULDER);
}

// ── display.h cmap glyph numbers ──
//
// The cmap half of the same number space the object macros below occupy: one
// integer per map square, resolved into a character, a colour and a set of
// glyphflags at print time by map_glyphinfo(). The cmap ranges are not one
// block. display.h splits the eleven wall symbols into five copies, one per
// dungeon branch, and lifts the five altar alignments out of the middle of
// cmap A, so a cmap index alone does not name a glyph: cmap_to_glyph() below
// picks the range and js/glyph_offsets.js holds each range's base.

// C ref: display.h enum altar_types (346-352). The order altarcolors[] and
// the GLYPH_ALTAR_OFF arm of reset_glyphmap() are both indexed by.
export const altar_unaligned = 0;
export const altar_chaotic = 1;
export const altar_neutral = 2;
export const altar_lawful = 3;
export const altar_other = 4;

// C ref: display.h enum level_walls (353-354), wallcolors[]'s index.
export const main_walls = 0;
export const mines_walls = 1;
export const gehennom_walls = 2;
export const knox_walls = 3;
export const sokoban_walls = 4;

// C ref: display.c altarcolors[] (2666-2670) over display.h enum altar_colors
// (290-311). USE_GENERAL_ALTAR_COLORS is undefined in this build, so the three
// aligned altars share CLR_GRAY and only unaligned and sanctum differ.
const altarcolors = Object.freeze([
    CLR_RED, CLR_GRAY, CLR_GRAY, CLR_GRAY, CLR_BRIGHT_MAGENTA,
]);

// C ref: display.c zapcolors[] (2661-2665) over display.h enum zap_colors
// (279-288). Indexed by the zap type dobuzz() carries, which is why C's
// comment there says "This must be the same order as used for buzz() in
// zap.c": entry n is the colour of flash_types[n]'s beam. HI_ZAP is
// CLR_BRIGHT_BLUE (color.h:55).
const zapcolors = Object.freeze([
    CLR_BRIGHT_BLUE, CLR_ORANGE, CLR_WHITE,
    CLR_BRIGHT_BLUE, CLR_BLACK, CLR_WHITE,
    CLR_GREEN, CLR_YELLOW,
]);

// C ref: display.c wallcolors[] (2673-2678). C initializes all five branches
// to defsyms[S_vwall + n].color and leaves the per-branch colours commented
// out; nothing writes the array afterwards, so every wall is CLR_GRAY.
const wallcolors = Object.freeze([
    CLR_GRAY, CLR_GRAY, CLR_GRAY, CLR_GRAY, CLR_GRAY,
]);

// C ref: display.h NO_GLYPH (548), which is MAX_GLYPH: one past the last real
// glyph, returned by cmap_to_glyph() for an index outside every cmap range.
export const NO_GLYPH = MAX_GLYPH;

// C ref: display.h GLYPH_INVISIBLE (549), an alias for GLYPH_INVIS_OFF. The
// range is one number wide -- display.h:504 puts GLYPH_DETECT_OFF one place
// above it -- so "the hero remembers an invisible monster here" is a single
// glyph rather than a species.
export const GLYPH_INVISIBLE = GLYPH_INVIS_OFF;

// C ref: display.h altar_to_glyph() (569-579). Unaligned is the default rather
// than a tested case, because AM_MASK has three bits and only four of its
// eight values are defined.
export function altar_to_glyph(amsk) {
    if ((amsk & AM_SANCTUM) === AM_SANCTUM)
        return GLYPH_ALTAR_OFF + altar_other;
    if ((amsk & AM_MASK) === AM_LAWFUL)
        return GLYPH_ALTAR_OFF + altar_lawful;
    if ((amsk & AM_MASK) === AM_NEUTRAL)
        return GLYPH_ALTAR_OFF + altar_neutral;
    if ((amsk & AM_MASK) === AM_CHAOTIC)
        return GLYPH_ALTAR_OFF + altar_chaotic;
    return GLYPH_ALTAR_OFF + altar_unaligned;
}

/**
 * C ref: display.h cmap_walls_to_glyph() (598-604). The one glyph macro that
 * is not a function of its argument alone: it reads the hero's own position
 * through In_mines(), In_hell(), Is_knox() and In_sokoban(), so the number a
 * wall gets is fixed where the square is recorded rather than where it is
 * repainted. Store what this returns; do not re-derive it at a repaint.
 */
export function cmap_walls_to_glyph(cmap_idx, state = game) {
    const uz = state.u?.uz;
    return cmap_idx - S_vwall
        + (In_mines(uz, state) ? GLYPH_CMAP_MINES_OFF
            : In_hell(uz, state) ? GLYPH_CMAP_GEH_OFF
                : Is_knox_level(uz, state) ? GLYPH_CMAP_KNOX_OFF
                    : In_sokoban(uz, state) ? GLYPH_CMAP_SOKO_OFF
                        : GLYPH_CMAP_MAIN_OFF);
}

// C ref: display.h cmap_a_to_glyph() (613-614).
export function cmap_a_to_glyph(cmap_idx) {
    return (cmap_idx - S_ndoor) + GLYPH_CMAP_A_OFF;
}

// C ref: display.h cmap_b_to_glyph() (616-617).
export function cmap_b_to_glyph(cmap_idx) {
    return (cmap_idx - S_grave) + GLYPH_CMAP_B_OFF;
}

// C ref: display.h cmap_c_to_glyph() (619-620).
export function cmap_c_to_glyph(cmap_idx) {
    return (cmap_idx - S_digbeam) + GLYPH_CMAP_C_OFF;
}

/**
 * C ref: display.h cmap_to_glyph() (621-628). The chain that turns a defsym.h
 * index into a glyph number, in the order C tests it. S_altar takes the
 * neutral altar deliberately: an index carries no alignment, so a caller that
 * has one -- back_to_glyph() -- calls altar_to_glyph() itself instead.
 */
export function cmap_to_glyph(cmap_idx, state = game) {
    if (cmap_idx === S_stone) return GLYPH_CMAP_STONE_OFF;
    if (cmap_idx <= S_trwall) return cmap_walls_to_glyph(cmap_idx, state);
    if (cmap_idx < S_altar) return cmap_a_to_glyph(cmap_idx);
    if (cmap_idx === S_altar) return altar_to_glyph(AM_NEUTRAL);
    if (cmap_idx < S_arrow_trap + MAXTCHARS) return cmap_b_to_glyph(cmap_idx);
    if (cmap_idx <= S_goodpos) return cmap_c_to_glyph(cmap_idx);
    return NO_GLYPH;
}

// C ref: display.h trap_to_glyph() (630-631).
export function trap_to_glyph(trap, state = game) {
    return cmap_to_glyph(trap_to_defsym(trap.ttyp), state);
}

// C ref: display.h engraving_to_glyph() (633-634) over engrave.h
// engraving_to_defsym() (47-48), which reads the terrain under the engraving
// rather than anything the engraving carries.
export function engraving_to_glyph(engraving, state = game) {
    const location = state.level?.at(engraving.engr_x, engraving.engr_y);
    return cmap_to_glyph(
        location?.typ === CORR ? S_engrcorr : S_engroom, state,
    );
}

/**
 * C ref: display.h glyph_is_cmap() (723-725), the whole cmap span as one
 * contiguous range.
 *
 * The `#if 0` block directly above it (711-722) is a disjunction of the ten
 * per-range predicates, and it is not what the program compiles. The two are
 * not the same function: GLYPH_ZAP_OFF sits between GLYPH_CMAP_B_OFF and
 * GLYPH_CMAP_C_OFF in the enum (522-524), so the compiled form answers TRUE
 * for a zap glyph and the disabled one answers FALSE. glyphs.c:983 spells
 * `glyph_is_cmap(glyph) || glyph_is_cmap_zap(glyph)`, a disjunction that is
 * redundant under the compiled form and meaningful under the other, so the
 * difference was understood upstream. This transcribes the compiled form.
 */
export function glyph_is_cmap(glyph) {
    return glyph >= GLYPH_CMAP_STONE_OFF
        && glyph < GLYPH_CMAP_C_OFF + ((S_goodpos - S_digbeam) + 1);
}

// C ref: display.h glyph_is_swallow() (705-707). Swallow graphics occupy
// eight positions for every monster in the same glyph space as map cells.
// Copies: display.h glyph_is_swallow() is also ported as detect.js
// glyphIsSwallow(). A change to it must reach every copy.
export function glyph_is_swallow(glyph) {
    return glyph >= GLYPH_SWALLOW_OFF
        && glyph < GLYPH_SWALLOW_OFF + (NUMMONS << 3);
}

// C ref: display.h glyph_is_warning() (677-679). Warning glyphs occupy one
// entry per warning level immediately before the statue ranges.
export function glyph_is_warning(glyph) {
    return glyph >= GLYPH_WARNING_OFF
        && glyph < GLYPH_WARNING_OFF + WARNCOUNT;
}

// C ref: display.h glyph_is_cmap_zap() (699-700), one of the ten per-range
// predicates. It names the sub-range glyph_is_cmap() above admits along with
// every other cmap glyph, which zapdir_to_glyph() produces and
// map_glyphinfo()'s GLYPH_ZAP_OFF arm resolves.
export function glyph_is_cmap_zap(glyph) {
    return glyph >= GLYPH_ZAP_OFF && glyph < (NUM_ZAP << 2) + GLYPH_ZAP_OFF;
}

// C refs: display.h GLYPH_TRAP_OFF, glyph_is_trap(), and glyph_to_trap().
// Trap glyphs occupy the MAXTCHARS entries beginning at S_arrow_trap in the
// cmap-B range. glyph_to_trap() returns C's NO_GLYPH sentinel outside it.
function trapGlyphOffset() {
    return GLYPH_CMAP_B_OFF + (S_arrow_trap - S_grave);
}

// Copies: display.h glyph_is_trap() is also ported as detect.js
// glyphIsTrap(). A change to it must reach every copy.
export function glyph_is_trap(glyph) {
    const offset = trapGlyphOffset();
    return glyph >= offset && glyph < offset + MAXTCHARS;
}

export function glyph_to_trap(glyph) {
    if (!glyph_is_trap(glyph)) return NO_GLYPH;
    return defsym_to_trap(
        (glyph - trapGlyphOffset()) + S_arrow_trap,
    );
}

// ── display.h object glyph numbers ──
//
// C keeps one integer per map square in levl[x][y].glyph and resolves it into
// a character, a colour and a set of glyphflags at print time. The five macros
// below produce an object square's number; js/glyph_offsets.js holds the range
// bases they add, and map_glyphinfo() resolves one back.

// C ref: display.h objnum_to_glyph() (638). Unaffected by hallucination, and
// deliberately numbers CORPSE and STATUE in the plain object range, so it
// draws the generic body and the generic statue rather than the species the
// corpse_to_glyph() and statue_to_glyph() ranges carry.
export function objnum_to_glyph(onum) {
    return onum + GLYPH_OBJ_OFF;
}

// A module species' corpse or statue is drawn with the glyph of the
// native species it is `like`, as genderedMonsterGlyph() draws the monster
// (phase2/extensions/API.md: "a module type has no glyphs of its own").
const glyphSpecies = (mnum, state) => (mnum >= NUMMONS ? state.mons[mnum]?.mod?.like ?? mnum : mnum);

// C ref: display.h corpse_to_glyph() (937-939).
export function corpse_to_glyph(obj, state = game) {
    return glyphSpecies(obj.corpsenm, state) + (object_is_piletop(obj, state)
        ? GLYPH_BODY_PILETOP_OFF : GLYPH_BODY_OFF);
}

// C ref: display.h generic_obj_to_glyph() (940-942). The index is the object's
// class rather than its type, which is what hides an unseen potion's
// description colour behind the class colour.
export function generic_obj_to_glyph(obj, state = game) {
    return obj.oclass + (object_is_piletop(obj, state)
        ? GLYPH_OBJ_PILETOP_OFF : GLYPH_OBJ_OFF);
}

// C ref: display.h normal_obj_to_glyph() (943-945). An extension module's
// object type has no glyphs of its own: phase2/extensions/API.md says "it
// is drawn with the prototype's glyph", the native type it is `like`
// (js/extension_api.js keeps its index as mod.like), as
// genderedMonsterGlyph() does for a module monster.
export function normal_obj_to_glyph(obj, state = game) {
    const otyp = obj.otyp >= NUM_OBJECTS ? state.objects[obj.otyp]?.mod?.like ?? obj.otyp : obj.otyp;
    return otyp + (object_is_piletop(obj, state)
        ? GLYPH_OBJ_PILETOP_OFF : GLYPH_OBJ_OFF);
}

// C ref: display.h statue_to_glyph() (950-961), its !Hallucination arm alone.
// The hallucinating arm draws a random monster instead of a statue and spends
// two display-RNG calls doing it; hallucinated_statue_glyph_info() above holds
// it, because the number it produces lies in the monster ranges rather than in
// the object ranges map_glyphinfo() below resolves.
export function statue_to_glyph(obj, state = game) {
    const female
        = ((obj.spe ?? 0) & CORPSTAT_GENDER) === CORPSTAT_FEMALE;
    const piletop = object_is_piletop(obj, state);
    return glyphSpecies(obj.corpsenm, state) + (female
        ? (piletop ? GLYPH_STATUE_FEM_PILETOP_OFF : GLYPH_STATUE_FEM_OFF)
        : (piletop ? GLYPH_STATUE_MALE_PILETOP_OFF : GLYPH_STATUE_MALE_OFF));
}

// C refs: display.h glyph_is_body_piletop() (814-816) and glyph_is_body()
// (817-819). Each predicate below is called with levl[x][y].glyph, which is
// `undefined` for a square the hero remembers nothing of; every comparison
// against `undefined` is false, so an unremembered square answers no to all of
// them, which is the answer C's GLYPH_UNEXPLORED gives.
export function glyph_is_body_piletop(glyph) {
    return glyph >= GLYPH_BODY_PILETOP_OFF
        && glyph < GLYPH_BODY_PILETOP_OFF + NUMMONS;
}

export function glyph_is_body(glyph) {
    return (glyph >= GLYPH_BODY_OFF && glyph < GLYPH_BODY_OFF + NUMMONS)
        || glyph_is_body_piletop(glyph);
}

// C refs: display.h glyph_is_fem_statue_piletop() (821-823),
// glyph_is_male_statue_piletop() (824-826), glyph_is_fem_statue() (827-830),
// glyph_is_male_statue() (831-834) and glyph_is_statue() (835-836).
export function glyph_is_fem_statue_piletop(glyph) {
    return glyph >= GLYPH_STATUE_FEM_PILETOP_OFF
        && glyph < GLYPH_STATUE_FEM_PILETOP_OFF + NUMMONS;
}

export function glyph_is_male_statue_piletop(glyph) {
    return glyph >= GLYPH_STATUE_MALE_PILETOP_OFF
        && glyph < GLYPH_STATUE_MALE_PILETOP_OFF + NUMMONS;
}

export function glyph_is_fem_statue(glyph) {
    return (glyph >= GLYPH_STATUE_FEM_OFF
            && glyph < GLYPH_STATUE_FEM_OFF + NUMMONS)
        || glyph_is_fem_statue_piletop(glyph);
}

export function glyph_is_male_statue(glyph) {
    return (glyph >= GLYPH_STATUE_MALE_OFF
            && glyph < GLYPH_STATUE_MALE_OFF + NUMMONS)
        || glyph_is_male_statue_piletop(glyph);
}

export function glyph_is_statue(glyph) {
    return glyph_is_male_statue(glyph) || glyph_is_fem_statue(glyph);
}

// C refs: display.h glyph_is_normal_generic_obj() (839-840),
// glyph_is_piletop_generic_obj() (841-843) and glyph_is_generic_object()
// (844-846). C's comment: generic objects sit after strange object
// (GLYPH_OBJ_OFF) and before the other objects (GLYPH_OBJ_OFF +
// FIRST_OBJECT), which is the block of class placeholder rows objects[] opens
// with.
export function glyph_is_normal_generic_obj(glyph) {
    return glyph > GLYPH_OBJ_OFF
        && glyph < GLYPH_OBJ_OFF + FIRST_OBJECT - 1;
}

export function glyph_is_piletop_generic_obj(glyph) {
    return glyph > GLYPH_OBJ_PILETOP_OFF
        && glyph < GLYPH_OBJ_PILETOP_OFF + FIRST_OBJECT - 1;
}

export function glyph_is_generic_object(glyph) {
    assertGlyphNumber(glyph, 'glyph_is_generic_object');
    return glyph_is_normal_generic_obj(glyph)
        || glyph_is_piletop_generic_obj(glyph);
}

// C refs: display.h glyph_is_normal_piletop_obj() (847-850) and
// glyph_is_normal_object() (851-855). The two are not mirror images: the
// non-piletop range admits its FIRST_OBJECT - 1 entry with `>=` and the
// piletop range excludes it with `>`. Both are transcribed as written. The
// entry is objects[VENOM_CLASS], which obj_is_generic() never selects -- it
// takes only potions, gems and spellbooks -- so nothing this port produces
// lands on the asymmetry.
export function glyph_is_normal_piletop_obj(glyph) {
    return glyph === GLYPH_OBJ_PILETOP_OFF
        || (glyph > GLYPH_OBJ_PILETOP_OFF + FIRST_OBJECT - 1
            && glyph < GLYPH_OBJ_PILETOP_OFF + NUM_OBJECTS);
}

export function glyph_is_normal_object(glyph) {
    return glyph === GLYPH_OBJ_OFF
        || (glyph >= GLYPH_OBJ_OFF + FIRST_OBJECT - 1
            && glyph < GLYPH_OBJ_OFF + NUM_OBJECTS)
        || glyph_is_normal_piletop_obj(glyph);
}

// C ref: display.h glyph_is_object() (877-879), the union of the four object
// families. dogmove.c dog_move() asks it of levl[x][y].glyph, which is what
// js/dogmove.js passes.
//
// This and glyph_is_generic_object() above are the two exported entry points
// into the range predicates, so the argument check lives here. Both took a map
// location before this port stored a number, and both would answer a plain
// `false` for one, since every comparison against an object is false. That
// silence is the wrong answer rather than a missing one, so anything that is
// neither a number nor the `undefined` of an unremembered square is refused
// here, in the shape map_glyphinfo() below already uses.
function assertGlyphNumber(glyph, caller) {
    if (glyph !== undefined && !Number.isInteger(glyph)) {
        throw new TypeError(
            `${caller}() takes a glyph number, not ${typeof glyph === 'object'
                ? JSON.stringify(glyph) : glyph}`,
        );
    }
}

// C refs: display.h glyph_is_normal_monster(), glyph_is_pet(),
// glyph_is_detected_monster(), glyph_is_ridden_monster(), and their union
// glyph_is_monster(). Each family has one male and one female NUMMONS range.
export function glyph_is_monster(glyph) {
    assertGlyphNumber(glyph, 'glyph_is_monster');
    return [
        GLYPH_MON_MALE_OFF,
        GLYPH_MON_FEM_OFF,
        GLYPH_PET_MALE_OFF,
        GLYPH_PET_FEM_OFF,
        GLYPH_DETECT_MALE_OFF,
        GLYPH_DETECT_FEM_OFF,
        GLYPH_RIDDEN_MALE_OFF,
        GLYPH_RIDDEN_FEM_OFF,
    ].some((offset) => glyph >= offset && glyph < offset + NUMMONS);
}

export function glyph_is_pet(glyph) {
    assertGlyphNumber(glyph, 'glyph_is_pet');
    return [GLYPH_PET_MALE_OFF, GLYPH_PET_FEM_OFF]
        .some((offset) => glyph >= offset && glyph < offset + NUMMONS);
}

function speciesForGlyph(glyph, state) {
    const species = state.mons?.[glyph_to_mon(glyph)];
    if (!species) throw new TypeError(`unknown monster glyph ${glyph}`);
    return species;
}

export function glyph_is_object(glyph) {
    assertGlyphNumber(glyph, 'glyph_is_object');
    return glyph_is_normal_object(glyph) || glyph_is_generic_object(glyph)
        || glyph_is_statue(glyph) || glyph_is_body(glyph);
}

// C ref: display.h glyph_to_obj() (902-913). Recovers the object otyp from a
// glyph number known to be an object glyph. Bodies are CORPSE, statues are
// STATUE, generic objects subtract their class offset, and normal objects
// subtract GLYPH_OBJ_OFF (piletop or not). An unrecognized glyph returns
// NUM_OBJECTS, the fencepost entry.
export function glyph_to_obj(glyph) {
    if (glyph_is_body(glyph)) return CORPSE;
    if (glyph_is_statue(glyph)) return STATUE;
    if (glyph_is_generic_object(glyph)) {
        return glyph_is_piletop_generic_obj(glyph)
            ? glyph - GLYPH_OBJ_PILETOP_OFF
            : glyph - GLYPH_OBJ_OFF;
    }
    if (glyph_is_normal_piletop_obj(glyph))
        return glyph - GLYPH_OBJ_PILETOP_OFF;
    if (glyph_is_normal_object(glyph))
        return glyph - GLYPH_OBJ_OFF;
    return NUM_OBJECTS;
}

// C ref: display.h glyph_to_mon() (776-793). Recovers the monster index from
// a glyph number known to be a monster glyph. An unrecognized glyph returns
// NUMMONS, the fencepost entry.
export function glyph_to_mon(glyph) {
    const offsets = [
        GLYPH_MON_FEM_OFF,
        GLYPH_MON_MALE_OFF,
        GLYPH_PET_FEM_OFF,
        GLYPH_PET_MALE_OFF,
        GLYPH_DETECT_FEM_OFF,
        GLYPH_DETECT_MALE_OFF,
        GLYPH_RIDDEN_FEM_OFF,
        GLYPH_RIDDEN_MALE_OFF,
    ];
    for (const off of offsets) {
        if (glyph >= off && glyph < off + NUMMONS) return glyph - off;
    }
    return NUMMONS;
}

// C ref: display.c map_glyphinfo()'s MG_FLAG_NOOVERRIDE arm (2637-2651).
// A description override is attached to the displayed presentation, while
// this helper recovers the monster class from the stored glyph number. Reading
// the species table by glyph index preserves disguised or stale map
// presentations instead of consulting the live monster at the cell.
export function stored_monster_class_symbol(glyph, state = game) {
    if (!glyph_is_monster(glyph)) return null;
    const mnum = glyph_to_mon(glyph);
    const species = state.mons?.[mnum];
    if (!species) return null;
    return monster_class_symbol(species.mlet, state).ttychar;
}

// C ref: display.h:995-1013, the glyphflags reset_glyphmap() encodes and
// map_glyphinfo() passes on. Only the bits the object, monster and
// invisible-monster arms raise are spelled here; the rest belong with the arms
// that raise them, which are not ported.
//
// MG_INVIS is write-only in the tty window port: reset_glyphmap() (3035) is
// its only writer and `grep -rn MG_INVIS src/ include/ win/` finds no reader,
// so tty_print_glyph()'s attribute chain never sees it and the marker draws
// with ATR_NONE. It is carried because C carries it.
export const MG_HERO = 0x00001;
export const MG_CORPSE = 0x00002;
export const MG_INVIS = 0x00004;
export const MG_DETECT = 0x00008;
export const MG_PET = 0x00010;
export const MG_RIDDEN = 0x00020;
export const MG_STATUE = 0x00040;
export const MG_OBJPILE = 0x00080;
export const MG_BW_LAVA = 0x00100;
// display.h:1005-1008 gives these three the same value as each other, with the
// note that MG_BW_SINK "may become a distinct flag" some day. They are spelled
// separately because the arms that raise them are separate.
export const MG_BW_ICE = 0x00200;
export const MG_BW_SINK = 0x00200;
export const MG_BW_ENGR = 0x00200;
export const MG_NOTHING = 0x00400;
export const MG_MALE = 0x01000;
export const MG_FEMALE = 0x02000;
export const MG_FLAG_NOOVERRIDE = 0x01;

// C ref: display.c get_bkglyph_and_framecolor() (2574-2578). A map cell
// gets getpos's background frame colour while 'bgcolors' is on, getpos_sethilite()
// has set map_frame_color, and mapxy_valid() accepts the cell;
// getpos_sethilite() records the accepted cells in getpos_valid_cells.
export function map_framecolor(x, y, state = game) {
    const color = state.gw?.wsettings?.map_frame_color;
    if (!state.iflags?.bgcolors || color === undefined || color === NO_COLOR)
        return NO_COLOR;
    return state.getpos_getvalid
        && state.getpos_valid_cells?.has(x * ROWNO + y) ? color : NO_COLOR;
}

// C ref: win/tty/wintty.c tty_print_glyph() (3923-3926). A frame colour is
// the first arm of the attribute chain: with colour on, the cell gets the
// background colour, which recorder patch 006 does not capture, instead of
// any attribute print_glyph_attr() chose.
function framed_print_attr(attr, x, y, state = game) {
    return state.iflags?.wc_color !== false
        && map_framecolor(x, y, state) !== NO_COLOR ? 0 : attr;
}

/**
 * C ref: win/tty/wintty.c tty_print_glyph() (3923-3937), the ordered chain
 * that picks at most one attribute for a printed map cell. C runs it on every
 * print, from the glyphflags glyphmap[] holds, which is why toggling
 * 'hilite_pile' and repainting changes a remembered pile that no draw has
 * touched since.
 *
 * C's chain has three arms and this holds the last two, in C's order. The
 * `bkglyphinfo->framecolor` arm above them depends on the cell being printed,
 * not on the glyph; framed_print_attr() applies it where a cell is printed.
 * Order is the whole point of the
 * function: a female pet under 'hilite_pet' takes iflags.wc2_petattr, and the
 * same pet with 'hilite_pet' off falls through to the inverse arm and takes
 * ATR_INVERSE from 'wizmgender'.
 *
 * The flags are reset_glyphmap()'s for the glyph family, which map_glyphinfo()
 * and the live monster and hero presentation helpers attach to the record
 * they return (withGlyphflags()). print_glyph_cell() is the only caller: the
 * options this reads are C's print-time reads, and a record that carried the
 * attribute from the moment it was mapped would keep the old answer until
 * something mapped the glyph again. scripts/print-time-flags.test.mjs fails
 * when another caller appears.
 */
export function print_glyph_attr(glyphflags, state) {
    if ((glyphflags & MG_PET) && state.iflags?.wc_hilite_pet)
        return ttyMenuColorAttribute(state.iflags.wc2_petattr);
    if (state.iflags?.wc_inverse === false) return ATR_NONE;
    if (((glyphflags & MG_OBJPILE) && state.iflags?.hilite_pile)
        || ((glyphflags & MG_FEMALE) && state.wizard
            && state.iflags?.wizmgender)
        || (glyphflags & (MG_DETECT | MG_BW_LAVA | MG_BW_ICE | MG_BW_SINK
                          | MG_BW_ENGR))) {
        return ATR_INVERSE;
    }
    return ATR_NONE;
}

/**
 * C ref: win/tty/wintty.c tty_print_glyph() (3855-3977), the part that turns
 * one gg.gbuf glyphinfo into a terminal cell. `entry` is that glyphinfo: the
 * record show_glyph_cell() buffered, with the colour and glyphflags
 * glyphmap[] gave it when it was mapped. Two things are decided now rather
 * than then, from the options in force as the cell is printed:
 *
 * - colour: `if (iflags.use_color)` (3892) wraps every term_start_color()
 *   and term_start_extracolor(), so with 'color' off the cell is printed in
 *   the default colour whatever the entry holds;
 * - attribute: the chain at 3923-3937 (print_glyph_attr()).
 *
 * The cell keeps both until it is printed again. Every print of a map cell
 * comes through here: display.c flush_screen() for a gnew entry and
 * row_refresh() under wintty.c docorner(). The frame-colour arm of the chain
 * depends on the square, so those two apply framed_print_attr() themselves.
 *
 * A UTF-8 entry (ch === null) goes through g_pututf8(), which recorder patch
 * 006 does not mirror: the recorder-facing cell keeps what it held.
 */
function print_glyph_cell(cell, entry, state) {
    const useColor = state.iflags?.wc_color !== false;
    const color = useColor ? entry.color ?? NO_COLOR : NO_COLOR;
    const attr = print_glyph_attr(entry.glyphflags ?? 0, state);
    if (entry.ch !== null) {
        cell.ch = entry.ch;
        cell.color = color;
        cell.decgfx = printed_dec(entry, state);
        cell.attr = attr;
    }
    const displayCh = entry.displayCh ?? null;
    cell.browser_ch = displayCh;
    if (useColor)
        cell.browser_color = entry.displayColor ?? (displayCh ? color : null);
    else cell.browser_color = displayCh ? NO_COLOR : null;
    cell.browser_attr = displayCh ? attr : null;
    return { color, attr };
}

// wintty.c g_putch() decides whether a byte goes out after graph_on() when it
// prints it, from the symset handling and eight_bit_tty in force then, not
// when show_glyph() buffered the glyphinfo: an options change between the two
// (to a UTF-8 or IBM symset, say) sends a buffered DECgraphics byte as it is.
// The entry keeps the byte symbols.js symbol_at() mapped (`ttychar`); one
// without it keeps the flag it was buffered with.
function printed_dec(entry, state) {
    if (!Number.isInteger(entry.ttychar) || entry.ch === null)
        return Boolean(entry.dec);
    const handling = state.gs?.symset?.[state.gc?.currentgraphics]?.handling;
    return g_putch_graphics(entry.ttychar, handling,
        Boolean(state.iflags?.wc_eight_bit_input));
}

// C ref: display.h mon_to_glyph() (554-556) and its four siblings, each of
// which picks the male or female half of its glyph range from mon->female,
// and display.c reset_glyphmap()'s six monster arms (2986-3065), which turn
// that choice back into MG_MALE or MG_FEMALE. Live presentation helpers read
// the same gender value while selecting the glyph number.
function monsterGenderFlag(female) {
    return female ? MG_FEMALE : MG_MALE;
}

// The G_* customization names display.h's five altar glyphs carry, in
// altar_types order. glyphs.c apply_customizations() keys every customization
// by glyph number, so a name is a function of the number and nothing has to
// travel with a resolved presentation to recover it.
export const ALTAR_CUSTOMIZATION_NAMES = Object.freeze([
    'G_unaligned_altar', 'G_chaotic_altar', 'G_neutral_altar',
    'G_lawful_altar', 'G_altar_other',
]);

// The glyph ranges map_glyphinfo() has an arm for: GLYPH_NOTHING,
// GLYPH_UNEXPLORED, every monster and object range, every cmap range
// (including zap beams), and explosion frames. This is the port's own
// assertion rather than a ported predicate; the C glyph map itself resolves
// the contiguous zap range even when no gameplay producer is active.
// The JS map buffer uses `remembered_glyph === undefined` for an unexplored
// map-memory record, but the live glyph buffer still exposes C's
// GLYPH_UNEXPLORED sentinel after cls() and before a square is drawn.
function mapGlyphinfoResolves(glyph) {
    return glyph === GLYPH_NOTHING_OFF || glyph === GLYPH_UNEXPLORED_OFF
        || glyph === GLYPH_INVISIBLE
        || glyph_is_monster(glyph)
        || glyph_is_object(glyph)
        || glyph_is_cmap(glyph)
        || (glyph >= GLYPH_WARNING_OFF
            && glyph < GLYPH_WARNING_OFF + WARNCOUNT)
        || (glyph >= GLYPH_EXPLODE_DARK_OFF
            && glyph < GLYPH_WARNING_OFF)
        || glyph_is_swallow(glyph);
}

// display.c:2594-2655. The C helper receives the selected coordinates and an
// optional MG_FLAG_NOOVERRIDE bit in addition to the glyph number. Most JS
// callers only need the stored glyph presentation, so the coordinate/flag
// contract is optional and defaults to the ordinary map-glyph case.
function mapGlyphinfoOptions(options = undefined) {
    return {
        x: Number.isInteger(options?.x) ? options.x : undefined,
        y: Number.isInteger(options?.y) ? options.y : undefined,
        mgflags: options?.mgflags ?? 0,
    };
}

function hasRogueIbmGraphics(state) {
    const graphics = state.gc?.currentgraphics;
    const symset = state.gs?.symset?.[ROGUESET];
    return graphics === ROGUESET
        && symset?.handling === H_IBM;
}

function hasRogueColor(state) {
    return hasRogueIbmGraphics(state)
        && state.gs?.symset?.[ROGUESET]?.nocolor === 0;
}

// C ref: display.c cmap_to_roguecolor(). reset_glyphmap() calls it only
// under has_rogue_color, for the cmap arms that have a Rogue colour.
export function cmap_to_roguecolor(cmap, state = game) {
    if (state.gs?.symset?.[state.gc?.currentgraphics]?.nocolor)
        return NO_COLOR;
    if (cmap >= S_vwall && cmap <= S_hcdoor) return CLR_BROWN;
    if (cmap >= S_arrow_trap && cmap <= S_polymorph_trap) return CLR_MAGENTA;
    if (cmap === S_corr || cmap === S_litcorr) return CLR_GRAY;
    if (cmap >= S_room && cmap <= S_water && cmap !== S_darkroom)
        return CLR_GREEN;
    return NO_COLOR;
}

// display.c reset_glyphmap()'s monster arms (2986-3065) choose a monster
// glyph's colour: under has_rogue_color an ordinary male monster is yellow
// and every other monster glyph (female, pet, detected, ridden) has none;
// otherwise mon_color() or pet_color() gives the species colour. Every
// builder of a monster glyph's presentation takes its colour from here.
function monsterGlyphColor(glyph, mcolor, state) {
    if (!hasRogueColor(state)) return mcolor ?? NO_COLOR;
    return glyph >= GLYPH_MON_MALE_OFF && glyph < GLYPH_MON_FEM_OFF
        ? CLR_YELLOW : NO_COLOR;
}

// display.c reset_glyphmap()'s warning arm (2836-2842): warn_color(), or no
// colour under has_rogue_color.
function warningGlyphColor(level, state) {
    return hasRogueColor(state)
        ? NO_COLOR : def_warnsyms[level]?.color ?? NO_COLOR;
}

// display.c reset_glyphmap()'s object arms under has_rogue_color: gold is
// yellow, food red, and every other object bright blue.
function objectRogueColor(otyp, state) {
    switch (state.objects?.[otyp]?.oc_class) {
    case COIN_CLASS: return CLR_YELLOW;
    case FOOD_CLASS: return CLR_RED;
    default: return CLR_BRIGHT_BLUE;
    }
}

function isRogueLevelForState(state) {
    const level = state.u?.uz;
    const rogue = state.rogue_level;
    return Boolean(rogue && level
        && rogue.dnum === level.dnum && rogue.dlevel === level.dlevel);
}

function configuredMiscOverride(index, state) {
    const arrays = isRogueLevelForState(state)
        ? state.go?.ov_rogue_syms : state.go?.ov_primary_syms;
    const absolute = SYM_OFF_X + index;
    if (!arrays?.[absolute]) return null;
    // C tests the override table's nonzero byte, then reads the selected
    // symbol slot. A configured space is still a valid hero override.
    return misc_symbol(index, state);
}

function configuredPetOverride(state) {
    const arrays = isRogueLevelForState(state)
        ? state.go?.ov_rogue_syms : state.go?.ov_primary_syms;
    const petOverride = arrays?.[SYM_OFF_X + SYM_PET_OVERRIDE] ?? 0;
    // display.c reset_glyphmap() intentionally indexes showsyms by the
    // configured byte here, rather than by S_pet_override's slot.
    if (state.gs?.showsyms?.[petOverride] === ' '.charCodeAt(0)) return null;
    return misc_symbol(SYM_PET_OVERRIDE, state);
}

/**
 * C refs: display.c reset_glyphmap() (2739-3086), its object and cmap arms
 * with the closing colour clamp at 3072-3078; and display.c map_glyphinfo()
 * (2594-2655), which copies the resolved entry and turns sym.symidx into the
 * ttychar the window port prints.
 *
 * C rebuilds glyphmap[] for every glyph at once and reads the entry back at
 * print time. This port resolves one glyph on demand, which is the same thing
 * for every path a running game takes: docrt() re-runs newsym() over the whole
 * map, so the repaint after an option change re-resolves every square through
 * the values then in force, exactly as C's rebuilt table does.
 *
 * C needs no guard here: reset_glyphmap() walks the whole enum and every
 * number lands in some arm. This port resolves a subset, so the guard names
 * that subset -- see mapGlyphinfoResolves() above. C's chain is a single
 * descending run and the two families interleave within it: the eight object
 * arms straddle the cmap arms, with GLYPH_OBJ_OFF (2968) and GLYPH_BODY_OFF
 * (3004) below every one of them. Monster families are resolved separately
 * before the remaining descending range checks.
 *
 * The optional coordinate/flag arguments below cover map_glyphinfo()'s
 * coordinate-dependent hero and accessibility overrides. The remaining
 * color terms use recorderMapColor()'s mapColorEnabled() test, which carries
 * C's cmap_color()/wall_color()/altar_color() macros through the active tty
 * state.
 */
export function map_glyphinfo(glyph, state = game, options = undefined) {
    // reset_glyphmap also initializes the enum hole for piletop venom,
    // although glyph_is_object excludes it from gameplay classification.
    const rawEnumGlyph = options?.rawGlyphmap && Number.isInteger(glyph)
        && glyph >= 0 && glyph < MAX_GLYPH;
    if (!mapGlyphinfoResolves(glyph) && !rawEnumGlyph) {
        throw new TypeError(
            `map_glyphinfo() has no arm for glyph ${glyph}`,
        );
    }
    const { x, y, mgflags } = mapGlyphinfoOptions(options);
    let offset;
    let symbol;
    let color;
    let glyphflags = 0;
    const rogueColor = hasRogueColor(state);
    const isYou = x !== undefined && y !== undefined
        && u_at(x, y, state) && glyph_is_monster(glyph);
    // The defsym index the arm drew from, for the arms that drew from one.
    let cmap = null;
    let customizationName = null;
    if (glyph === GLYPH_NOTHING_OFF) {
        // display.c:2774-2777, the first arm of C's chain. The square is
        // known to hold nothing worth drawing, so it draws the blank the
        // symbol set gives SYM_NOTHING. reglyph_darkroom() is the ported
        // writer; display.c:1846 reads the number back.
        symbol = misc_symbol(SYM_NOTHING, state);
        color = NO_COLOR;
        glyphflags = MG_NOTHING;
    } else if (glyph === GLYPH_UNEXPLORED_OFF) {
        // display.c:2778-2782. The unexplored sentinel uses the active
        // SYM_UNEXPLORED byte and no color, just like the C glyph map entry.
        if (!options?.rawGlyphmap) return unexploredGlyphInfo(state);
        symbol = misc_symbol(SYM_UNEXPLORED, state);
        color = NO_COLOR;
    } else if (glyph_is_monster(glyph)) {
        // display.c:2986-3065. The glyph number already contains the
        // species, gender, and presentation family; derive the symbol from
        // it instead of consulting a live monster or rerolling hallucination.
        const species = speciesForGlyph(glyph, state);
        symbol = monster_class_symbol(species.mlet, state);
        color = species.mcolor ?? NO_COLOR;
        if (glyph >= GLYPH_RIDDEN_FEM_OFF
            && glyph < GLYPH_RIDDEN_FEM_OFF + NUMMONS) {
            glyphflags = MG_RIDDEN | MG_FEMALE;
        } else if (glyph >= GLYPH_RIDDEN_MALE_OFF
                   && glyph < GLYPH_RIDDEN_MALE_OFF + NUMMONS) {
            glyphflags = MG_RIDDEN | MG_MALE;
        } else if (glyph >= GLYPH_DETECT_FEM_OFF
                   && glyph < GLYPH_DETECT_FEM_OFF + NUMMONS) {
            glyphflags = MG_DETECT | MG_FEMALE;
        } else if (glyph >= GLYPH_DETECT_MALE_OFF
                   && glyph < GLYPH_DETECT_MALE_OFF + NUMMONS) {
            glyphflags = MG_DETECT | MG_MALE;
        } else if (glyph >= GLYPH_PET_FEM_OFF
                   && glyph < GLYPH_PET_FEM_OFF + NUMMONS) {
            glyphflags = MG_PET | MG_FEMALE;
        } else if (glyph >= GLYPH_PET_MALE_OFF
                   && glyph < GLYPH_PET_MALE_OFF + NUMMONS) {
            glyphflags = MG_PET | MG_MALE;
        } else if (glyph >= GLYPH_MON_FEM_OFF
                   && glyph < GLYPH_MON_FEM_OFF + NUMMONS) {
            glyphflags = MG_FEMALE;
        } else {
            glyphflags = MG_MALE;
        }
        color = monsterGlyphColor(glyph, color, state);
        // phase2/extensions/API.md, `color`: a module monster standing here
        // whose type declares a color, drawn with its `like` type's glyph.
        const mon = x !== undefined && !isYou && !rogueColor && !Hallucination(state.u)
            ? m_at(x, y, state) : null;
        if (mon?.data.mod?.color && mon.data.mod.like === species.pmidx)
            color = monsterGlyphColor(glyph, mon.data.mcolor, state);
    } else if ((offset = glyph - GLYPH_STATUE_FEM_PILETOP_OFF) >= 0) {
        symbol = statueSymbol(offset, state);
        color = rogueColor ? CLR_RED : statueColor(state);
        glyphflags = MG_STATUE | MG_FEMALE | MG_OBJPILE;
    } else if ((offset = glyph - GLYPH_STATUE_MALE_PILETOP_OFF) >= 0) {
        symbol = statueSymbol(offset, state);
        color = rogueColor ? CLR_RED : statueColor(state);
        glyphflags = MG_STATUE | MG_MALE | MG_OBJPILE;
    } else if ((offset = glyph - GLYPH_BODY_PILETOP_OFF) >= 0) {
        symbol = corpseSymbol(state);
        color = rogueColor ? CLR_RED : state.mons?.[offset]?.mcolor ?? NO_COLOR;
        glyphflags = MG_CORPSE | MG_OBJPILE;
    } else if ((offset = glyph - GLYPH_OBJ_PILETOP_OFF) >= 0) {
        symbol = objectSymbol(offset, state);
        color = rogueColor ? objectRogueColor(offset, state)
            : state.objects?.[offset]?.oc_color ?? NO_COLOR;
        glyphflags = MG_OBJPILE;
    } else if ((offset = glyph - GLYPH_STATUE_FEM_OFF) >= 0) {
        symbol = statueSymbol(offset, state);
        color = rogueColor ? CLR_RED : statueColor(state);
        glyphflags = MG_STATUE | MG_FEMALE;
    } else if ((offset = glyph - GLYPH_STATUE_MALE_OFF) >= 0) {
        symbol = statueSymbol(offset, state);
        color = rogueColor ? CLR_RED : statueColor(state);
        glyphflags = MG_STATUE | MG_MALE;
    } else if ((offset = glyph - GLYPH_WARNING_OFF) >= 0) {
        // display.c:2836-2842. Warning glyphs already carry their level;
        // map_glyphinfo resolves that stored level without rerolling the
        // hallucinated warning chosen by warningGlyphInfo().
        symbol = symbol_at(SYM_OFF_W + offset, state);
        color = warningGlyphColor(offset, state);
    } else if ((offset = glyph - GLYPH_EXPLODE_FROSTY_OFF) >= 0) {
        // display.c:2843-2862. Explosion glyphs use the same cmap symbol
        // sequence for each color family and choose color from explodecolors.
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_WHITE : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_FIERY_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_ORANGE : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_MAGICAL_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_MAGENTA : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_WET_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_BLUE : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_MUDDY_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_BROWN : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_NOXIOUS_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_GREEN : NO_COLOR;
    } else if ((offset = glyph - GLYPH_EXPLODE_DARK_OFF) >= 0) {
        cmap = S_expl_tl + offset;
        color = glyphmap_use_color(state) ? CLR_BLACK : NO_COLOR;
    } else if ((offset = glyph - GLYPH_SWALLOW_OFF) >= 0) {
        // display.c:2864-2872. The low three bits select one of the eight
        // stomach-wall symbols; the remaining bits select the engulfer's
        // monster colour.
        cmap = S_sw_tl + (offset & 0x7);
        color = rogueColor ? NO_COLOR
            : state.mons?.[offset >> 3]?.mcolor ?? NO_COLOR;
    } else if ((offset = glyph - GLYPH_CMAP_C_OFF) >= 0) {
        // display.c:2884-2890. region.c's gas clouds are the ported producer.
        cmap = S_digbeam + offset;
        color = rogueColor ? cmap_to_roguecolor(cmap, state)
            : CMAP_COLORS[cmap];
    } else if ((offset = glyph - GLYPH_ZAP_OFF) >= 0) {
        // display.c:2877-2883. zapdir_to_glyph() below packs the beam
        // direction into the low two bits and the zap type above them, so the
        // mask recovers the S_vbeam..S_rslant offset and the shift recovers
        // zapcolors[]'s index.
        cmap = S_vbeam + (offset & 0x3);
        color = rogueColor ? NO_COLOR : zapcolors[offset >> 2];
    } else if ((offset = glyph - GLYPH_CMAP_B_OFF) >= 0) {
        // display.c:2903-2929.
        cmap = S_grave + offset;
        color = CMAP_COLORS[cmap];
        glyphflags = cmapBlackAndWhiteFlags(cmap, state);
        // The has_rogue_color arm is the else of C's !iflags.use_color test;
        // flag.h defines use_color as wc_color.
        if (rogueColor && glyphmap_use_color(state))
            color = cmap_to_roguecolor(cmap, state);
        if (cmap === S_fountain) customizationName = 'G_fountain';
    } else if ((offset = glyph - GLYPH_ALTAR_OFF) >= 0) {
        // display.c:2930-2937. Every altar draws S_altar; only the colour and
        // the customization separate the five alignments.
        cmap = S_altar;
        color = rogueColor ? cmap_to_roguecolor(S_altar, state)
            : altarcolors[offset];
        customizationName = ALTAR_CUSTOMIZATION_NAMES[offset];
    } else if ((offset = glyph - GLYPH_CMAP_A_OFF) >= 0) {
        // display.c:2938-2959.
        cmap = S_ndoor + offset;
        color = CMAP_COLORS[cmap];
        const sym = cmap_symbol_byte(cmap, state);
        if (rogueColor) {
            color = cmap_to_roguecolor(cmap, state);
        } else if (cmap === S_litcorr
                   && sym === cmap_symbol_byte(S_corr, state)) {
            // A lit corridor drawn with the dark corridor's byte would be
            // invisible as a distinction; C brightens it instead.
            color = CLR_WHITE;
        } else if (cmap === S_engrcorr
                   && (sym === cmap_symbol_byte(S_corr, state)
                       || sym === cmap_symbol_byte(S_litcorr, state))) {
            glyphflags = MG_BW_ENGR;
        }
    } else if ((offset = glyph - GLYPH_CMAP_SOKO_OFF) >= 0) {
        // display.c:2960-2975, the four branch wall sets. Each draws the same
        // eleven symbols; only wallcolors[] separates them, and every entry of
        // that table holds CLR_GRAY.
        cmap = S_vwall + offset;
        color = wallcolors[sokoban_walls];
    } else if ((offset = glyph - GLYPH_CMAP_KNOX_OFF) >= 0) {
        cmap = S_vwall + offset;
        color = wallcolors[knox_walls];
    } else if ((offset = glyph - GLYPH_CMAP_GEH_OFF) >= 0) {
        cmap = S_vwall + offset;
        color = wallcolors[gehennom_walls];
    } else if ((offset = glyph - GLYPH_CMAP_MINES_OFF) >= 0) {
        cmap = S_vwall + offset;
        color = wallcolors[mines_walls];
    } else if ((offset = glyph - GLYPH_CMAP_MAIN_OFF) >= 0) {
        // display.c:2976-2981.
        cmap = S_vwall + offset;
        color = rogueColor ? cmap_to_roguecolor(cmap, state)
            : wallcolors[main_walls];
    } else if (glyph - GLYPH_CMAP_STONE_OFF >= 0) {
        // display.c:2982-2984. One glyph, so C uses SYM_OFF_P by itself.
        cmap = S_stone;
        color = CMAP_COLORS[cmap];
    } else if ((offset = glyph - GLYPH_OBJ_OFF) >= 0) {
        symbol = objectSymbol(offset, state);
        color = rogueColor ? objectRogueColor(offset, state)
            : state.objects?.[offset]?.oc_color ?? NO_COLOR;
    } else if ((offset = glyph - GLYPH_BODY_OFF) >= 0) {
        symbol = corpseSymbol(state);
        color = rogueColor ? CLR_RED : state.mons?.[offset]?.mcolor ?? NO_COLOR;
        glyphflags = MG_CORPSE;
    } else {
        // display.c:3029-3035, the GLYPH_INVIS_OFF arm. It sits below every
        // object and cmap arm in C's descending chain and above the pet arms.
        // The monster arm and guard leave it the only glyph reaching here.
        // invis_color() is `color = NO_COLOR` (display.c:2687),
        // one of the two arms whose colour never varies.
        symbol = misc_symbol(SYM_INVISIBLE, state);
        color = NO_COLOR;
        glyphflags = MG_INVIS;
    }
    if (cmap !== null) {
        symbol = cmap_symbol(cmap, state);
    }
    // reset_glyphmap() turns colors off for a rogue level without active
    // Rogue IBM colors, and for the ordinary no-color option. map_glyphinfo()
    // applies its hero color adjustment after this stored-map stage.
    if (!glyphmap_use_color(state)
        || (isRogueLevelForState(state) && !rogueColor)) color = NO_COLOR;

    // Symbol-set S_* Unicode belongs to the glyph before accessibility
    // replaces its base symbol. Concrete G_* customizations override it.
    const activeHandling = state.gs?.symset?.[
        state.gc?.currentgraphics
    ]?.handling;
    const symbolUnicode = activeHandling === H_UTF8
        ? symbol.displayCh : undefined;

    // reset_glyphmap() installs the pet override in the stored glyph map
    // before map_glyphinfo() applies coordinate-dependent hero handling.
    if (accessibilityOverridesEnabled(state) && glyph_is_pet(glyph)) {
        const petSymbol = configuredPetOverride(state);
        if (petSymbol) symbol = petSymbol;
    }
    // display.c map_glyphinfo() tweaks only the ordinary, non-polymorphed
    // hero glyph. A steed/ridden glyph and a polymorphed hero retain the
    // stored monster color, while showrace uses the human hero color. C
    // writes the tweak over the glyph map's color after reset_glyphmap(), so
    // a symset whose nocolor removed every other color (the Rogue level's)
    // does not remove it; it is applied after glyphPresentation() below.
    let heroColor = null;
    if (isYou) {
        const heroGlyph = hero_glyph_info(state).glyph;
        if (glyph === heroGlyph && !Upolyd(state.u)
            && state.iflags?.wc_color !== false) {
            if (rogueColor) heroColor = CLR_YELLOW;
            else if (state.flags?.showrace) heroColor = HI_DOMESTIC;
        }
        glyphflags |= MG_HERO;
        if (accessibilityOverridesEnabled(state)
            && !(mgflags & MG_FLAG_NOOVERRIDE)) {
            const arrays = isRogueLevelForState(state)
                ? state.go?.ov_rogue_syms : state.go?.ov_primary_syms;
            const absolute = SYM_OFF_X + SYM_HERO_OVERRIDE;
            if (arrays?.[absolute]) {
                const override = configuredMiscOverride(
                    SYM_HERO_OVERRIDE, state,
                );
                if (override) symbol = override;
            }
        }
    }
    if (accessibilityOverridesEnabled(state)
        && (mgflags & MG_FLAG_NOOVERRIDE) && glyph_is_pet(glyph)) {
        // display.c:2648-2651. NOOVERRIDE is used by pager.c when it
        // re-enters the monster-class pass for a pet override. The class is
        // recovered from the stored glyph species, never from m_at().
        symbol = monster_class_symbol(speciesForGlyph(glyph, state).mlet, state);
    }

    // #wizcustom reads reset_glyphmap's stored fields before Unicode or
    // custom colors are applied to presentation. Resolve them from the same
    // source branch; no coordinate-specific hero override is requested.
    if (options?.rawGlyphmap) return {
        ttychar: symbol.ttychar ?? symbol.ch.charCodeAt(0),
        color: glyphmap_use_color(state) ? color : NO_COLOR,
        unicode: symbolUnicode,
    };

    const customization = numeric_glyph_customization(glyph, state);
    const presentation = glyphPresentation(
        symbol,
        color,
        state,
        customization,
    );
    // A glyph customization's color takes precedence: tty_print_glyph()
    // replaces gm.sym.color with a basic customcolor and prints an RGB one
    // through term_start_extracolor() (see glyphPresentation()).
    if (heroColor !== null && customization?.basicColor == null
        && !presentation.rgb)
        presentation.color = heroColor;
    withGlyphflags(presentation, glyphflags);
    // The glyph number itself, which is what C stores in levl[x][y].glyph.
    // Non-enumerable, so that every existing copy of a presentation record --
    // the display buffer, map memory, the browser projection -- keeps the
    // shape it already had.
    Object.defineProperty(presentation, 'glyph', { value: glyph });
    if (!state.a11y?.glyph_updates) return presentation;
    // The GLYPH_NOTHING arm draws from no defsym index, so it takes its
    // accessibility kind directly. js/startup_a11y.js
    // queueGlyphUpdateNotice() tests `oldKind === 'nothing'`, which is its
    // transcription of display.c show_glyph()'s disjunct on the old glyph;
    // without this the arm reports no kind, the reader falls back to 'other',
    // and that disjunct can never fire for a square the repair blanked.
    if (glyph === GLYPH_NOTHING_OFF) {
        return withAccessibilityMetadata(
            presentation, 'nothing', 'nothing', { type: 'nothing' },
        );
    }
    if (cmap === null) return presentation;
    return withCmapAccessibility(presentation, cmap, customizationName);
}

// display.c reset_glyphmap()'s two statue arms: mons[offset].mlet + SYM_OFF_M
// for the symbol and obj_color(STATUE) for the colour, so every statue takes
// the statue object's colour and the depicted species' class letter.
function statueSymbol(mnum, state) {
    const species = state.mons?.[mnum];
    if (!species) {
        throw new Error(
            'statue display requires the complete monster catalog',
        );
    }
    return monster_class_symbol(species.mlet, state);
}

function statueColor(state) {
    return state.objects?.[STATUE]?.oc_color ?? NO_COLOR;
}

// display.c reset_glyphmap()'s two body arms:
// objects[CORPSE].oc_class + SYM_OFF_O. The class carries the symbol; the
// species only chooses the colour, through mon_color(offset).
function corpseSymbol(state) {
    return object_class_symbol(FOOD_CLASS, state);
}

// display.c reset_glyphmap()'s two object arms:
// objects[offset].oc_class + SYM_OFF_O, redirected to SYM_BOULDER + SYM_OFF_X
// when the offset is BOULDER. `offset` is an otyp for an ordinary object and
// an oclass for a generic one, and objects[] carries a class placeholder row
// at each class index, so one lookup answers both.
function objectSymbol(otyp, state) {
    if (otyp === BOULDER) return misc_symbol(SYM_BOULDER, state);
    const type = state.objects?.[otyp];
    if (!type) {
        throw new Error(
            'object display requires the complete object catalog',
        );
    }
    return object_class_symbol(type.oc_class, state);
}

/**
 * C ref: display.h obj_to_glyph() (963-968) with Hallucination false, followed
 * by the map_glyphinfo() resolution of the number it returns. Its four macros
 * number a statue by corpsenm and gender (950-961), a corpse by corpsenm
 * (937-939), a generic object by oclass (940-942) and every other object by
 * otyp (943-945), each in its own range or its pile-top range. Two objects
 * share a glyph number only when all of that agrees, which is what
 * same_remembered_glyph() relies on for lock.c:584.
 *
 * obj_to_glyph() below routes the hallucinating cases elsewhere, so the STATUE
 * test here reaches statue_to_glyph()'s !Hallucination arm only.
 */
export function object_glyph_info(obj, state = game) {
    if (!obj) throw new TypeError('object_glyph_info requires an object');
    const glyph = map_glyphinfo(
        obj.otyp === STATUE
            ? statue_to_glyph(obj, state)
            : obj.otyp === CORPSE
                ? corpse_to_glyph(obj, state)
                : object_is_generic(obj)
                    ? generic_obj_to_glyph(obj, state)
                    : normal_obj_to_glyph(obj, state),
        state,
    );
    if (!state.a11y?.glyph_updates) return glyph;
    return withObjectAccessibility(glyph, obj, state);
}

// The accessibility sidecars object_glyph_info() adds, kept apart from the
// glyph resolution because they describe the object rather than the number:
// glyph_to_obj() would recover an ordinary object's otyp from the number, but
// not a zeroobj mimic's mappearance.
function withObjectAccessibility(glyph, obj, state) {
    const generic = object_is_generic(obj);
    // glyph_to_obj() recovers the generic class index from a generic glyph.
    // Class zero is outside that glyph range, so zeroobj gem/spellbook
    // disguises encode STRANGE_OBJECT rather than their mappearance.
    const encodedGeneric = generic
        && obj.oclass >= ILLOBJ_CLASS
        && obj.oclass <= LAST_GENERIC;
    const encodedOtyp = encodedGeneric
        ? null : generic ? STRANGE_OBJECT : obj.otyp;
    const semanticType = state.objects?.[encodedOtyp];
    const identity = encodedGeneric
        ? `object:generic:${obj.oclass}`
        : encodedOtyp === STATUE
            ? `object:statue:${obj.corpsenm ?? NON_PM}`
            : encodedOtyp === CORPSE
                ? `object:corpse:${obj.corpsenm ?? NON_PM}`
                : `object:${encodedOtyp}`;
    return withAccessibilityMetadata(
        glyph,
        'object',
        identity,
        {
            type: 'object',
            generic: encodedGeneric,
            otyp: encodedOtyp,
            oclass: encodedGeneric
                ? obj.oclass : semanticType?.oc_class ?? obj.oclass,
            corpsenm: obj.corpsenm,
        },
    );
}

// C ref: display.h obj_to_glyph() (963-968) over statue_to_glyph() (950-961)
// and random_obj_to_glyph() (933-936). What one object looks like on screen
// right now: the statue test comes first and carries its own hallucination
// arm, so a hallucinated statue draws a random monster rather than a random
// object. Every branch consumes the display RNG exactly as the macro does.
//
// C returns the glyph number and leaves the resolution to whoever prints it;
// this returns the resolved presentation, because both consumers take one --
// show_glyph_cell(), the port's glyph buffer, and tmp_at()'s frame stack in
// js/zap.js. The number is still there, non-enumerable, on every presentation
// helper resolves. Hallucinated glyph selection happens before resolution
// so the required display RNG draws are retained.
export function obj_to_glyph(obj, state = game, displayRandom = undefined) {
    if (obj.otyp === STATUE) {
        return Hallucination(state.u)
            ? hallucinated_statue_glyph_info(state, displayRandom)
            : object_glyph_info(obj, state);
    }
    return Hallucination(state.u)
        ? random_object_glyph_info(state, displayRandom)
        : object_glyph_info(obj, state);
}

// C ref: display.c map_object(). Return the transient presentation separately
// from levl[x][y].glyph because hallucinated statues use a random monster on
// screen but a separately drawn random object in map memory. The shown half is
// obj_to_glyph() itself, which is what C passes to show_glyph() here.
function mappedObjectGlyphInfo(obj, state) {
    const shown = obj_to_glyph(obj, state);
    if (obj.otyp !== STATUE || !Hallucination(state.u))
        return { shown, remembered: shown };
    // map_object() gates this memory-only draw independently from its caller's
    // later decision to persist remembered output. The shown statue glyph has
    // already consumed every draw required when hero memory is disabled.
    const remembered = state.level?.flags?.hero_memory
        ? random_object_glyph_info(state) : shown;
    return { shown, remembered };
}

// ── display.c back_to_glyph ──
/**
 * C ref: display.c back_to_glyph() (2286-2427). The glyph number for the
 * terrain at <x,y>, ignoring everything standing on it. Every arm ends in one
 * cmap index and the tail runs it through cmap_to_glyph(); the altar arm is
 * the exception, because an altar's alignment picks one of five glyph numbers
 * that no single index can name, so it sets bypass_glyph and its `idx` is
 * dead. C's comment says so: "not really used".
 *
 * The dungeon branch enters here rather than at the repaint, through
 * cmap_walls_to_glyph(), so a wall recorded in the Mines keeps the Mines'
 * number after the hero leaves.
 */
//
// A step generator (js/source_steps.js), for wall_angle()'s impossible().
// Only the wall arm can yield, so the synchronous back_to_glyph() below runs
// every other square without a generator.
export function* back_to_glyph_steps(x, y, state = game) {
    const ptr = state.level?.at(x, y);
    if (WALL_TYPES.has(ptr.typ)) {
        // C's SDOOR case falls through to the ten wall cases unless the
        // secret door hides a tree, so the two share one arm here too.
        // rm.h:224 `#define arboreal_sdoor candig`.
        const idx = ptr.typ === SDOOR && ptr.candig
            ? S_tree
            : ptr.seenv ? yield* wall_angle_steps(ptr) : S_stone;
        return cmap_to_glyph(idx, state);
    }
    return terrain_to_glyph(ptr, x, y, state);
}

// back_to_glyph() for a caller that cannot wait: wall_angle()'s impossible()
// is a gap. scripts/wall-angle-callers.test.mjs lists its callers.
export function back_to_glyph(x, y, state = game) {
    const ptr = state.level?.at(x, y);
    if (WALL_TYPES.has(ptr.typ))
        return finish_steps(back_to_glyph_steps(x, y, state), sync_impossible, state);
    return terrain_to_glyph(ptr, x, y, state);
}

// back_to_glyph()'s arms for every square but a wall.
function terrain_to_glyph(ptr, x, y, state) {
    let idx;
    let bypass_glyph = NO_GLYPH;
    const typ = ptr.typ;
    switch (typ) {
    case SCORR:
    case STONE:
        idx = state.level?.flags?.arboreal ? S_tree : S_stone;
        break;
    case ROOM:
        idx = S_room;
        break;
    case CORR:
        idx = (ptr.waslit || state.flags?.lit_corridor) ? S_litcorr : S_corr;
        break;
    case IRONBARS:
        idx = S_bars;
        break;
    case TREE:
        idx = S_tree;
        break;
    case POOL:
    case MOAT:
        idx = S_pool;
        break;
    case STAIRS: {
        const stairway = stairway_at(x, y, state);
        const down = Boolean(ptr.flags & LA_DOWN);
        idx = known_branch_stairs(stairway, state)
            ? down ? S_brdnstair : S_brupstair
            : down ? S_dnstair : S_upstair;
        break;
    }
    case LADDER: {
        const stairway = stairway_at(x, y, state);
        const down = Boolean(ptr.flags & LA_DOWN);
        idx = known_branch_stairs(stairway, state)
            ? down ? S_brdnladder : S_brupladder
            : down ? S_dnladder : S_upladder;
        break;
    }
    case FOUNTAIN:
        idx = S_fountain;
        break;
    case SINK:
        idx = S_sink;
        break;
    case ALTAR:
        idx = S_altar; /* not really used */
        // struct rm aliases altarmask and flags; location.flags stores the
        // single altar mask in JavaScript.
        bypass_glyph = altar_to_glyph(ptr.flags ?? 0);
        break;
    case GRAVE:
        idx = S_grave;
        break;
    case THRONE:
        idx = S_throne;
        break;
    case LAVAPOOL:
        idx = S_lava;
        break;
    case LAVAWALL:
        idx = S_lavawall;
        break;
    case ICE:
        idx = S_ice;
        break;
    case AIR:
        idx = S_air;
        break;
    case CLOUD:
        idx = S_cloud;
        break;
    case WATER:
        idx = S_water;
        break;
    case DOOR:
        // rm.h's doormask is `flags`, as altarmask is.
        if (ptr.flags) {
            const doormask = ptr.flags;
            if (doormask & D_BROKEN) idx = S_ndoor;
            else if (doormask & D_ISOPEN) {
                idx = ptr.horizontal ? S_hodoor : S_vodoor;
            } else idx = ptr.horizontal ? S_hcdoor : S_vcdoor;
        } else idx = S_ndoor;
        break;
    case DBWALL:
        idx = ptr.horizontal ? S_hcdbridge : S_vcdbridge;
        break;
    case DRAWBRIDGE_UP:
        switch (drawbridgeMask(ptr) & DB_UNDER) {
        case DB_MOAT:
            idx = S_pool;
            break;
        case DB_LAVA:
            idx = S_lava;
            break;
        case DB_ICE:
            idx = S_ice;
            break;
        case DB_FLOOR:
            idx = S_room;
            break;
        default:
            // C diagnoses the invalid underlay with impossible() and still
            // uses room floor, so callers always receive a drawable glyph.
            sync_impossible(
                `Strange db-under: ${drawbridgeMask(ptr) & DB_UNDER}`, state,
            );
            idx = S_room; /* something is better than nothing */
            break;
        }
        break;
    case DRAWBRIDGE_DOWN:
        idx = ptr.horizontal ? S_hodbridge : S_vodbridge;
        break;
    default:
        // C's impossible() arm, which also settles on room floor.
        sync_impossible(
            `back_to_glyph:  unknown level type [ = ${typ} ]`, state,
        );
        idx = S_room;
        break;
    }

    return bypass_glyph !== NO_GLYPH ? bypass_glyph : cmap_to_glyph(idx, state);
}

// display.c nul_gbuf (2088-2100), the entry clear_glyph_buffer() copies into
// every gbuf cell: GLYPH_UNEXPLORED drawn as a blank with NO_COLOR and no
// customization. A gbuf entry whose glyphinfo is null holds it.
const NUL_GBUF_PRESENTATION = Object.freeze({
    glyph: GLYPH_UNEXPLORED_OFF, ch: ' ', color: NO_COLOR,
});

// display.c show_glyph() (2031-2044): the glyph number and every glyphinfo
// field tty_print_glyph() reads. `rgb` is gm.customcolor's RGB form. C
// compares gm.glyphflags, not the attribute they print as: a pet's cell is
// not marked gnew because 'hilite_pet' changed.
function glyphPresentationChanged(prior, next) {
    const priorRgb = prior.rgb?.join(',') ?? null;
    const nextRgb = next.rgb?.join(',') ?? null;
    return prior.glyph !== next.glyph
        || prior.ch !== next.ch
        || (prior.color ?? NO_COLOR) !== next.color
        || (prior.glyphflags ?? 0) !== (next.glyphflags ?? 0)
        || Boolean(prior.dec) !== next.dec
        || (prior.displayCh ?? null) !== next.displayCh
        || (prior.displayColor ?? null) !== next.displayColor
        || priorRgb !== nextRgb;
}

// One frozen buffered presentation per distinct content: nothing writes a
// gbuf glyphinfo in place, so equal ones can be the same object, and a
// redraw of an unchanged map (^R, or cls() and docrt()) then stores the
// objects already there, which undo (js/undo.js) need not record again. A
// presentation whose accessibility subject refers to a live object (a
// monster) stays its own.
const SHARED_PRESENTATIONS = new Map();
function sharedPresentation(p) {
    const subject = p.a11ySubject;
    if (subject && Object.values(subject).some((v) => v !== null && typeof v === 'object'))
        return p;
    const key = [p.ch, p.color, p.dec, p.displayCh, p.displayColor, p.a11yKind,
        p.a11yDescription, p.rgb?.join(), p.glyph, p.glyphflags, p.a11yIdentity,
        subject && JSON.stringify(subject), p.ttychar].join('\u0000');
    let shared = SHARED_PRESENTATIONS.get(key);
    if (!shared) SHARED_PRESENTATIONS.set(key, shared = Object.freeze(p));
    return shared;
}

// ── show_glyph_cell ──
export function show_glyph_cell(x, y, glyph) {
    if (!glyph || typeof glyph !== 'object'
        || !Object.hasOwn(glyph, 'dec')) {
        throw new TypeError(
            'show_glyph_cell requires a glyph-presentation record',
        );
    }
    // phase2/extensions/API.md, `api.map.reflect` and
    // `api.des.map_description`, "Drawing": a reflection target shows its
    // source, and a described square shown as its own background draws its
    // described glyph and color.
    if (game.extensionRuntime?.installed.length) glyph = extension_presentation(x, y, glyph, game);
    const {
        ch,
        color = NO_COLOR,
        dec: decgfx = false,
        displayCh = null,
        displayColor = null,
    } = glyph;
    // C ref: display.c show_glyph() (1885-1887). Level construction, save
    // and restore leave the glyph buffer untouched; premap_detect() during a
    // special level's load stores map memory only, so a message printed
    // after in_mklev clears flushes the previous level's buffered cells.
    if (suppress_map_output()) return;
    // The port's map window exists once a level does; until then, and off
    // the map, there is no cell to write.
    if (!game.level?.at(x, y)) return;
    const entry = glyph_buffer_at(x, y);
    const cell = tty_map_cell_at(x, y);
    const shadow = nomux_cell_at(x, y);
    let logicalPresentation = {
        ch,
        color,
        dec: !!decgfx,
        displayCh,
        displayColor: displayColor ?? (displayCh ? color : null),
        a11yKind: glyph.a11yKind ?? null,
        a11yDescription: glyph.a11yDescription ?? null,
    };
    if (glyph.rgb) logicalPresentation.rgb = [...glyph.rgb];
    for (const field of [
        'glyph', 'glyphflags', 'a11yIdentity', 'a11ySubject', 'ttychar',
    ]) {
        if (glyph[field] !== undefined) {
            Object.defineProperty(logicalPresentation, field, {
                configurable: true,
                value: glyph[field],
            });
        }
    }
    logicalPresentation = sharedPresentation(logicalPresentation);
    // display.c show_glyph() (2031-2044) leaves an entry alone when the new
    // glyphinfo equals the buffered one. An entry with no glyphinfo holds
    // nul_gbuf, so writing GLYPH_UNEXPLORED there is a no-op only while the
    // unexplored glyph still draws as nul_gbuf's blank; S_unexplored or a
    // G_unexplored customization makes it a real write that flush_screen()
    // prints.
    if (!entry.glyphinfo
        && !glyphPresentationChanged(NUL_GBUF_PRESENTATION, logicalPresentation))
        return;
    const previousPresentation = entry.glyphinfo ?? null;
    const previousGnew = glyphGnewSinceNotice(x, y, entry, game);
    // display.c show_glyph() (2031-2047) sets gnew only when the buffered
    // glyph or its presentation changes. cls() leaves nul_gbuf behind.
    const changed = glyphPresentationChanged(
        previousPresentation ?? NUL_GBUF_PRESENTATION, logicalPresentation);
    // C's gbuf retains logical glyph identity even when a UTF-8 customization
    // deliberately leaves the recorder-facing `ch` cell untouched. That cell
    // keeps the last ASCII glyph flush_screen() printed (the nomux_buf
    // cell), not one that show_glyph() buffered and replaced before the flush.
    entry.glyphinfo = logicalPresentation;
    // An unchanged entry is not printed again, so the screen keeps what it
    // shows; docorner() may have blanked it (display.c row_refresh()).
    if (changed) {
        if (ch === null && shadow.ch !== undefined) {
            cell.ch = shadow.ch;
            cell.color = shadow.color;
            cell.decgfx = shadow.decgfx;
            cell.attr = shadow.attr;
        }
        print_glyph_cell(cell, logicalPresentation, game);
        entry.gnew = 1;
    }
    // This order is the sparse-frame contract: install the buffer write, record
    // its mutation, then test notice eligibility and queue it. The first
    // eligible notice captures a full frame; filtered intervening writes remain
    // in the delta applied before the next eligible notice.
    noteGlyphBufferMutation(x, y, game);
    queueGlyphUpdateNotice(
        x,
        y,
        previousPresentation,
        logicalPresentation,
        previousGnew,
        game,
    );
}

// decl.c:97-100's shield_static[] order, resolving each source defsym through
// generated defsym.h data rather than duplicating its numeric indices here.
const SHIELD_STATIC_CMAP = Object.freeze([
    's_ss1', 's_ss2', 's_ss3', 's_ss2', 's_ss1', 's_ss2', 's_ss4',
    's_ss1', 's_ss2', 's_ss3', 's_ss2', 's_ss1', 's_ss2', 's_ss4',
    's_ss1', 's_ss2', 's_ss3', 's_ss2', 's_ss1', 's_ss2', 's_ss4',
].map((name) => SYMBOL_INDEX_BY_NAME[name] - SYM_OFF_P));

// C ref: display.c shieldeff() (1110-1122). Put one shield-static cmap glyph
// at the target, flush it, and wait once per source array entry, then redraw
// the remembered location. This is only terminal animation: it uses no RNG
// and changes no game state. As with flash_glyph_at(), a state other than the
// game's paints nothing, since the display buffer is the game's.
export async function shieldeff(x, y, state = game) {
    if (!state.flags?.sparkle || !cansee(x, y, state)) return;
    if (state !== game) return;

    for (const cmap of SHIELD_STATIC_CMAP) {
        const glyph = cmap_to_glyph(cmap, state);
        show_glyph_cell(x, y, map_glyphinfo(glyph, state));
        await flush_screen(1);
        await nh_delay_output(state);
    }
    newsym(x, y);
}

// C ref: display.c flash_glyph_at() (1305-1321). The caller supplies the
// first glyph as a resolved presentation in this port; accepting a glyph
// number as well keeps the C integer contract available to direct callers.
// `hero_memory` selects levl[x][y].glyph in C, represented by the remembered
// glyph number here. An unexplored JS square has no remembered record; its
// `undefined` memory is the port's representation of C's GLYPH_UNEXPLORED
// entry, including the configured SYM_UNEXPLORED presentation.
export async function flash_glyph_at(
    x, y, targetGlyph, repeatCount, state = game,
) {
    const location = state.level?.at(x, y);
    if (!location) return;

    const target = Number.isInteger(targetGlyph)
        ? map_glyphinfo(targetGlyph, state) : targetGlyph;
    if (!target || typeof target !== 'object') {
        throw new TypeError('flash_glyph_at requires a glyph presentation');
    }
    const useMemory = Boolean(state.level?.flags?.hero_memory);
    const rememberedNumber = useMemory
        ? location.remembered_glyph?.glyph : undefined;
    const background = Number.isInteger(rememberedNumber)
        ? map_glyphinfo(rememberedNumber, state)
        : useMemory
            ? unexploredGlyphInfo(state)
            : map_glyphinfo(await finish_steps(back_to_glyph_steps(x, y, state),
                impossible_printer(state)), state);

    // display.c's animation is a window-port side effect. Another state
    // still resolves the two glyphs in source order, but cannot paint the
    // terminal or consume animation hooks owned by the game.
    if (state !== game) return;

    const total = repeatCount * 2;
    for (let i = 0; i < total; ++i) {
        show_glyph_cell(x, y, i % 2 === 0 ? target : background);
        await flush_screen(1);
        await nh_delay_output(state);
    }
}

function unexploredGlyphInfo(state) {
    // C's GLYPH_UNEXPLORED map entry uses SYM_UNEXPLORED with NO_COLOR.
    // Keep the configured symbol (including any G_unexplored customization)
    // while retaining the sentinel number for animation observers.
    const presentation = glyphPresentation(
        misc_symbol(SYM_UNEXPLORED, state),
        NO_COLOR,
        state,
        numeric_glyph_customization(GLYPH_UNEXPLORED_OFF, state),
    );
    Object.defineProperty(presentation, 'glyph', {
        configurable: true,
        value: GLYPH_UNEXPLORED_OFF,
    });
    return presentation;
}

// C ref: display.c under_water() (1395-1444). The static prior position and
// delayed-update flag live once per game; resetGame() discards them. These
// erase/clear operations change the transient buffer, not remembered map cells.
export async function under_water(mode, state = game) {
    if (Is_waterlevel(state.u.uz, state) || state.u.uswallow) return;
    // Display owners use the game singleton, as shieldeff() does.
    if (state !== game) return;
    const previous = state._underWater ??= { x: 0, y: 0, dela: false };
    if (mode === 1 || previous.dela) {
        await cls();
        previous.dela = false;
    } else if (mode === 2) {
        previous.dela = true;
        return;
    } else {
        for (let y = previous.y - 1; y <= previous.y + 1; ++y)
            for (let x = previous.x - 1; x <= previous.x + 1; ++x)
                if (isok(x, y))
                    show_glyph_cell(x, y, unexploredGlyphInfo(state));
    }
    for (let x = state.u.ux - 1; x <= state.u.ux + 1; ++x)
        for (let y = state.u.uy - 1; y <= state.u.uy + 1; ++y)
            if (isok(x, y)
                && (is_pool_or_lava(x, y, state) || is_ice(x, y, state))) {
                if (Blind(state.u) && !u_at(x, y, state))
                    show_glyph_cell(x, y, unexploredGlyphInfo(state));
                else
                    newsym(x, y);
            }
    previous.x = state.u.ux;
    previous.y = state.u.uy;
}

// C ref: display.c swallow_to_glyph() (2429-2446). The monster number is
// packed above the eight stomach-wall positions; Hallucination changes only
// the displayed monster and consumes the display RNG, just like what_mon().
export function swallow_to_glyph(
    mnum,
    loc,
    state = game,
    displayRandom = rn2_on_display_rng,
) {
    const displayedMnum = Hallucination(state.u)
        ? displayDraw(displayRandom, NUMMONS) : mnum;
    let clampedLoc = loc;
    if (loc < S_sw_tl || S_sw_br < loc) {
        // C: impossible("swallow_to_glyph: bad swallow location");
        sync_impossible('swallow_to_glyph: bad swallow location', state);
        clampedLoc = S_sw_br;
    }
    return ((displayedMnum << 3) | (clampedLoc - S_sw_tl))
        + GLYPH_SWALLOW_OFF;
}

// C ref: display.c swallowed() (1330-1386). Draw the engulfer's stomach
// around the hero; first (gulpmu(), docrt()) clears the screen, and a
// continuing redraw (m_move(), moveloop_core(), newcham(), make_hallucinated())
// erases the previous stomach. The hero cell comes from display_self(), so a
// hero mimicking an object shows the mimicked glyph.
export async function swallowed(first, state = game) {
    if (state !== game) {
        throw new TypeError('swallowed() requires the live game state');
    }

    // C keeps the previous swallowed position in static locals so the
    // continuing redraw can erase the old stomach before drawing the new one.
    // A game state is the equivalent lifetime in this port.
    if (!first) {
        const previous = state._swallowedLast;
        if (previous) {
            // display.c 1343-1347: show_glyph(GLYPH_UNEXPLORED), which
            // flush_screen() prints with S_unexplored and any G_unexplored
            // customization (map_glyphinfo() 2778-2782).
            const unexplored = unexploredGlyphInfo(state);
            for (let y = previous.y - 1; y <= previous.y + 1; ++y) {
                for (let x = previous.x - 1; x <= previous.x + 1; ++x) {
                    if (isok(x, y)) show_glyph_cell(x, y, unexplored);
                }
            }
        }
    } else {
        await cls();
        await bot();
    }

    const swallower = monsndx(state.u?.ustuck?.data);
    const leftOk = isok(state.u.ux - 1, state.u.uy);
    const rightOk = isok(state.u.ux + 1, state.u.uy);
    const stomachGlyph = (loc) => map_glyphinfo(
        swallow_to_glyph(swallower, loc, state), state,
    );

    if (isok(state.u.ux, state.u.uy - 1)) {
        if (leftOk)
            show_glyph_cell(
                state.u.ux - 1, state.u.uy - 1,
                stomachGlyph(S_sw_tl),
            );
        show_glyph_cell(state.u.ux, state.u.uy - 1, stomachGlyph(S_sw_tc));
        if (rightOk)
            show_glyph_cell(
                state.u.ux + 1, state.u.uy - 1,
                stomachGlyph(S_sw_tr),
            );
    }

    if (leftOk)
        show_glyph_cell(state.u.ux - 1, state.u.uy, stomachGlyph(S_sw_ml));
    display_self(state);
    if (rightOk)
        show_glyph_cell(state.u.ux + 1, state.u.uy, stomachGlyph(S_sw_mr));

    if (isok(state.u.ux, state.u.uy + 1)) {
        if (leftOk)
            show_glyph_cell(
                state.u.ux - 1, state.u.uy + 1,
                stomachGlyph(S_sw_bl),
            );
        show_glyph_cell(state.u.ux, state.u.uy + 1, stomachGlyph(S_sw_bc));
        if (rightOk)
            show_glyph_cell(
                state.u.ux + 1, state.u.uy + 1,
                stomachGlyph(S_sw_br),
            );
    }

    state._swallowedLast = { x: state.u.ux, y: state.u.uy };
    // C prints each show_glyph() notice above as it draws the stomach, so
    // they precede whatever gulpmu() does next (a drain_en() that changes
    // the status line, for one).
    if (!state._emittingGlyphUpdateNotices)
        await emitGlyphUpdateNotices(state, { pline: ttyPline });
}

// C ref: display.c glyph_at() (2478-2482). Read the logical number from the
// transient glyph buffer rather than levl[x][y].glyph, which is only map
// memory. The out-of-bounds fallback is C's room glyph; callers may ask about
// column zero even though isok() excludes it from ordinary map movement.
export function glyph_at(x, y, state = game) {
    if (x < 0 || y < 0 || x >= COLNO || y >= ROWNO)
        return cmap_to_glyph(S_room, state);
    return glyph_buffer_at(x, y, state)?.glyphinfo?.glyph
        ?? GLYPH_UNEXPLORED_OFF;
}

/**
 * Convert a live glyph-presentation record into the persistent levl glyph
 * record used by map memory.
 *
 * Every layer now stores what C stores. levl[x][y].glyph is one integer, and
 * the character, colour and attribute are re-derived from it by
 * map_glyphinfo() at every draw, which is what lets a repaint after an option
 * change draw a remembered square under the values then in force rather than
 * the ones it was recorded under. Presentations that carry no number therefore
 * do not belong in map memory, and this refuses one rather than storing it.
 *
 * The two accessibility sidecars ride along because they describe what the
 * square holds rather than how it is drawn, and a glyph number alone cannot
 * recover a zeroobj mimic's mappearance; js/startup_a11y.js copies them into
 * its snapshots. They stay non-enumerable so that every existing copy of a
 * remembered record keeps the shape it already had.
 */
const REMEMBERED_GLYPHS = new Map();
export function remembered_glyph_from_presentation(glyph) {
    if (!Number.isInteger(glyph?.glyph)) {
        throw new TypeError(
            'remembered glyph conversion requires a resolved glyph number',
        );
    }
    // Without sidecars the record is the glyph number alone, so one frozen
    // record per number serves every square: nothing writes a remembered
    // record in place, and a redraw that leaves a square's memory as it was
    // then stores the same object (which undo, js/undo.js, need not record).
    if (glyph.a11yIdentity === undefined && glyph.a11ySubject === undefined) {
        let shared = REMEMBERED_GLYPHS.get(glyph.glyph);
        if (!shared) REMEMBERED_GLYPHS.set(glyph.glyph, shared = Object.freeze({ glyph: glyph.glyph }));
        return shared;
    }
    const remembered = { glyph: glyph.glyph };
    for (const field of ['a11yIdentity', 'a11ySubject']) {
        if (glyph[field] !== undefined) {
            Object.defineProperty(remembered, field, {
                configurable: true,
                value: glyph[field],
            });
        }
    }
    return remembered;
}

/**
 * What to draw for a square the hero only remembers: C's
 * show_glyph(x, y, levl[x][y].glyph) at newsym()'s show_mem label
 * (display.c:1094-1095), with this port's resolution step made explicit
 * because show_glyph_cell() takes a presentation rather than a number.
 */
export function remembered_glyph_presentation(remembered, state = game) {
    return map_glyphinfo(remembered.glyph, state);
}

/**
 * C ref: lock.c pick_lock() (579, 584), which holds `int oldglyph =
 * door->glyph` across a feel_location() call and asks whether it changed. C
 * compares two glyph numbers with `!=`; this port wraps each number in a
 * record, fresh whenever it carries accessibility sidecars, so `!==` could
 * answer "changed" for a square feel_location() left exactly as it found it.
 *
 * Compare the numbers instead, which is C's own comparison.
 */
export function same_remembered_glyph(before, after) {
    if (before === after) return true;
    if (!before || !after) return false;
    return before.glyph === after.glyph;
}

// C ref: display.c feel_location() (736-905). This is the complete tactile
// map update used by detect.c, hack.c and lock.c.
//
//   hack.c test_move() calls it from its obstructed arm (js/hack.js, the
//     IS_OBSTRUCTED branch), where the square is stone or a wall, and again
//     from its testdiag arm (js/hack.js, the blocksDiagonalDoorwayEntry()
//     branch), where the square is a DOOR that closed_door() has already
//     rejected and doorless_door() answers FALSE for -- an open doorway,
//     which can hold a floor object, and whose background arm draws the door
//     rather than wall or stone. Both calls need a blind hero in DO_MOVE mode.
//   lock.c pick_lock():583 calls it for any hero who has named an adjacent
//     square holding no door, who may be sighted and may be pointing at room
//     floor, an object, a seen trap or a felt engraving.
//
// Its branches retain C's source order: suppression, bounds, the accurate
// invisible marker, underwater gate, tactile map, punishment memory, and the
// final sensed monster overlay.
//
// A step generator (js/source_steps.js), for wall_angle()'s impossible(): a
// blind hero who feels a wall laid with a mode wall_angle() cannot draw
// reports it here in C. The synchronous feel_location() queues it for the next message.
export function feel_location(x, y, state = game) {
    finish_steps(feel_location_steps(x, y, state), sync_impossible, state);
}

export function* feel_location_steps(x, y, state = game) {
    if (state !== game) {
        throw new Error(
            'feel_location requires the active display state',
        );
    }
    // display.c:703-717. Level construction, save and restore suppress map
    // output before any other tactile state is inspected.
    if (suppress_map_output(state)) return;
    if (!isok(x, y)) return;
    const location = state.level?.at(x, y);
    if (!location) return;

    // display.c:763-767. An accurate memory of an invisible monster is left
    // alone so that searching does not rediscover it every turn.
    if (glyph_is_invisible(location.remembered_glyph?.glyph)
        && m_at(x, y, state)) return;

    // display.c:769-771. Underwater feeling is limited to lava, ice and
    // water-level squares. is_pool_or_lava() owns drawbridge-under behavior.
    if (state.u?.uinwater
        && !on_level(state.u?.uz, state.water_level)
        && !is_pool_or_lava(x, y, state)
        && !is_ice(x, y, state)) return;

    // display.c:774 and :3367-3377, set_seenv(). C reduces each coordinate
    // difference to its sign, because boulder pushes can ask about a square
    // beyond the eight neighbours as well as ordinary tactile callers.
    const dx = x - state.u.ux;
    const dy = y - state.u.uy;
    location.seenv = (location.seenv ?? 0)
        | seenv_matrix[Math.sign(state.u.uy - y) + 1]
            [Math.sign(x - state.u.ux) + 1];

    if (!can_reach_floor(false, state)) {
        // display.c:776-858. Levitation can identify obstructing walls and
        // closed doors, then boulders, doors, room/water squares and finally
        // corridors in that order. Boulders are checked before an open door.
        if (IS_OBSTRUCTED(location.typ)
            || (IS_DOOR(location.typ)
                && (location.flags
                    & (D_LOCKED | D_CLOSED)))) {
            yield* map_background_steps(x, y, 1, state);
        } else {
            const boulder = sobj_at(BOULDER, x, y, state);
            if (boulder) {
                map_object(boulder, 1, state);
            } else if (IS_DOOR(location.typ)) {
                yield* map_background_steps(x, y, 1, state);
            } else if (IS_ROOM(location.typ) || IS_POOL(location.typ)) {
                let doRoomGlyph = false;
                const remembered = location.remembered_glyph?.glyph;
                if (remembered === objnum_to_glyph(BOULDER)
                    || glyph_is_invisible(remembered)) {
                    if (location.typ !== ROOM && location.seenv)
                        yield* map_background_steps(x, y, 1, state);
                    else
                        doRoomGlyph = true;
                } else if (remembered >= cmap_to_glyph(S_stone, state)
                           && remembered < cmap_to_glyph(S_darkroom, state)) {
                    doRoomGlyph = true;
                }
                if (doRoomGlyph) {
                    const dark = Boolean(
                        state.flags?.dark_room
                        && state.iflags?.wc_color
                        && !on_level(state.u?.uz, state.rogue_level),
                    );
                    const cmap = dark
                        ? S_darkroom : location.waslit ? S_room : S_stone;
                    location.remembered_glyph = rememberedGlyphNumber(
                        cmap_to_glyph(cmap, state), state,
                    );
                    show_glyph_cell(
                        x, y, map_glyphinfo(cmap_to_glyph(cmap, state), state),
                    );
                }
            } else {
                yield* map_background_steps(x, y, 1, state);
                // Corridors are never felt as lit unless their memory says so.
                if (location.typ === CORR
                    && location.remembered_glyph?.glyph
                        === cmap_to_glyph(S_litcorr, state)
                    && !location.waslit) {
                    showRememberedCmap(x, y, S_corr, state);
                } else if (location.typ === ROOM
                           && state.flags?.dark_room
                           && state.iflags?.wc_color
                           && location.remembered_glyph?.glyph
                               === cmap_to_glyph(S_room, state)) {
                    showRememberedCmap(x, y, S_darkroom, state);
                }
            }
        }
    } else {
        // display.c:859-860.
        const engraving = engr_at(x, y, state);
        if (engraving && engr_can_be_felt(engraving)) engraving.erevealed = 1;

        yield* map_location_steps(x, y, 1, state);

        // display.c:865-891. C's Punished macro is the file-scope uball;
        // each object is felt only when it is the first object on this floor
        // pile. The bits are independent and clear when another object covers
        // either one.
        if (state.uball) {
            const chain = state.uchain;
            const ball = state.uball;
            const head = state.level.objects?.[x]?.[y] ?? null;
            if (chain && chain.where === OBJ_FLOOR
                && chain.ox === x && chain.oy === y && head === chain)
                state.u.bc_felt = (state.u.bc_felt ?? 0) | BC_CHAIN;
            else
                state.u.bc_felt = (state.u.bc_felt ?? 0) & ~BC_CHAIN;
            if (ball && ball.where === OBJ_FLOOR
                && ball.ox === x && ball.oy === y && head === ball)
                state.u.bc_felt = (state.u.bc_felt ?? 0) | BC_BALL;
            else
                state.u.bc_felt = (state.u.bc_felt ?? 0) & ~BC_BALL;
        }

        // display.c:893-900. C assigns levl[x][y].glyph directly here rather
        // than through map_background(), so this write ignores hero_memory.
        const darkroom = Boolean(state.flags?.dark_room);
        const remembered = location.remembered_glyph?.glyph;
        if (location.typ === ROOM
            && remembered === cmap_to_glyph(S_room, state)
            && (!location.waslit || (darkroom && state.iflags?.wc_color))) {
            showRememberedCmap(
                x, y, darkroom ? S_darkroom : S_stone, state,
            );
        } else if (location.typ === CORR
                   && remembered === cmap_to_glyph(S_litcorr, state)
                   && !location.waslit) {
            showRememberedCmap(x, y, S_corr, state);
        }
    }

    // display.c:902-905. This call is intentionally last: map memory and
    // punishment bits are already updated when the sensed monster floats over
    // the square. sensemon() excludes direct sight, matching the C macro.
    const monster = !u_at(x, y, state) ? m_at(x, y, state) : null;
    if (monster && sensemon(monster, state)) {
        // display.c:905 tests MATCH_WARN_OF_MON(), warning of this monster's
        // kind (warningMatches()), not the general Warning that mon_warning()
        // and the warning glyph use.
        const sightflags = tp_sensemon(monster, state)
            || warningMatches(monster, state)
            ? DISPLAY_PHYSICALLY_SEEN : DISPLAY_DETECTED;
        display_monster(
            x, y, monster, sightflags,
            is_worm_tail_at(monster, x, y), state,
        );
    }
}

// The shape C writes as `show_glyph(x, y, lev->glyph = cmap_to_glyph(idx))`:
// one cmap index becomes the square's memory and its next draw at once. Two
// places use it -- feel_location()'s tail and newsym()'s out-of-sight
// correction -- and both write map memory directly rather than through
// map_background(), so neither consults level.flags.hero_memory. Each has
// already made its own hero_memory decision by the time it gets here.
function showRememberedCmap(x, y, cmap, state) {
    const glyph = map_glyphinfo(cmap_to_glyph(cmap, state), state);
    state.level.at(x, y).remembered_glyph
        = remembered_glyph_from_presentation(glyph);
    show_glyph_cell(x, y, glyph);
}

// C's bare `levl[x][y].glyph = <number>`, with no draw beside it:
// unmap_object() writes two and reglyph_darkroom() five.
function rememberedGlyphNumber(glyph, state) {
    return remembered_glyph_from_presentation(map_glyphinfo(glyph, state));
}

// The same write from a cmap index, which is how most of those callers spell
// it: `levl[x][y].glyph = cmap_to_glyph(idx)`.
function rememberedCmap(cmap, state) {
    return rememberedGlyphNumber(cmap_to_glyph(cmap, state), state);
}

// C ref: display.c _map_location() (448-472), the macro map_location() wraps.
// Puts whatever is not alive at <x,y> into map memory, and onto the screen
// when `show` is set.
//
// The engraving arm is engravingGlyph(), which already folds in
// spot_shows_engravings() and the erevealed test, so it answers non-null
// exactly where C's third condition holds; the memory and screen writes below
// it are map_engraving()'s two statements.
//
// A step generator (js/source_steps.js), for wall_angle()'s impossible() in
// its background arm; the synchronous map_location() queues it for the next message.
export function map_location(x, y, show, state) {
    finish_steps(map_location_steps(x, y, show, state), sync_impossible, state ?? game);
}

export function* map_location_steps(x, y, show, state) {
    const location = state.level?.at(x, y);
    if (!location) return;
    const covered = floorLayersCovered(location, state);
    const object = covered ? null : vobj_at(x, y, state);
    const trap = covered ? null : t_at(x, y, state);
    const engraving = covered
        ? null : engravingGlyph(engr_at(x, y, state), location, state);
    if (object) {
        map_object(object, show, state);
    } else if (trap?.tseen) {
        map_trap(trap, show, state);
    } else if (engraving) {
        if (state.level?.flags?.hero_memory) {
            location.remembered_glyph
                = remembered_glyph_from_presentation(engraving);
        }
        if (show) show_glyph_cell(x, y, engraving);
    } else {
        yield* map_background_steps(x, y, show, state);
    }
    update_lastseentyp(x, y, state);
    if (show && !Blind(state.u)) {
        const region = visible_region_at(x, y, state);
        if (region) show_region(region, x, y, state);
    }
}

// C ref: display.c _map_location() (470-471), its closing arm: unless the
// hero is blind, a visible region is drawn over the location just mapped.
function showVisibleRegionAt(x, y, state = game) {
    if (Blind(state.u)) return;
    const region = visible_region_at(x, y, state);
    if (region) show_region(region, x, y, state);
}

// C ref: display.c unset_seenv() (3384-3393). Called by vault.c blackout() when
// the vault guard removes a temporary corridor; it clears the bit in
// location.seenv that records that <x1,y1> was seen from <x0,y0>.
export function unset_seenv(location, x0, y0, x1, y1) {
    const dx = x1 - x0;
    const dy = y0 - y1;
    location.seenv = (location.seenv ?? 0) & ~seenv_matrix[dy + 1][dx + 1];
}

// C ref: region.c show_region() (731-735), which is one show_glyph() of the
// number the region carries. This port stores the cmap index on the region
// rather than the number -- region.c create_gas_cloud() (1194) sets
// `cmap_to_glyph(damage ? S_poisoncloud : S_cloud)` and js/region.js keeps the
// index of that same pair -- so the conversion happens here. The colour comes
// from defsyms[] with everything else: CLR_BRIGHT_GREEN for poison gas and
// CLR_GRAY for a harmless cloud, which is what the region's damage argument
// used to select here.
function show_region(region, x, y, state) {
    show_glyph_cell(
        x, y, map_glyphinfo(cmap_to_glyph(region.glyph_cmap, state), state),
    );
}

// C ref: display.c map_object() (325-366). C calls obj_to_glyph() once, then
// again after observe_object() has possibly made a generic object specific.
// The first of those two calls draws from the display RNG only while
// hallucinating, and the branch between them requires !Hallucination, so
// observing first and drawing once is the same sequence.
export function map_object(obj, show, state = game) {
    if (state !== game) {
        throw new TypeError('map_object() draws to the global game');
    }
    const { ox: x, oy: y } = obj;
    observeNearbyObject(obj, x, y, state);
    const mapped = mappedObjectGlyphInfo(obj, state);
    if (state.level?.flags?.hero_memory) {
        const location = state.level.at(x, y);
        if (location) {
            location.remembered_glyph
                = remembered_glyph_from_presentation(mapped.remembered);
        }
    }
    if (show) show_glyph_cell(x, y, mapped.shown);
}

// display.c map_object() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function map_object_async(...args) {
    return printQueued(map_object(...args));
}

// C ref: display.c feel_newsym(). Used where the hero knows what happened to a
// square whether or not she can see it, such as the door she has just pulled
// open in lock.c doopen_indir(). The blind arm delegates the complete
// display.c feel_location() owner; its boulder-push callers may pass a square
// beyond the ordinary eight neighbours.
//
// The two arms treat `state` differently, which a later caller has to know.
// newsym() ignores it and paints the module-level `game`; feel_location()
// requires that same active display state, matching its map writes and the
// display globals that C reads.
export function feel_newsym(x, y, state = game) {
    if (Blind(state.u)) feel_location(x, y, state);
    else newsym(x, y);
}

// display.c feel_newsym() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function feel_newsym_async(...args) {
    return printQueued(feel_newsym(...args));
}

// C refs: engrave.h engraving_to_defsym()/spot_shows_engravings();
// display.c map_engraving(). Ice uses the room engraving symbol.
//
// The MG_BW_ENGR test that used to sit here belongs to map_glyphinfo()'s
// CMAP_A arm, where reset_glyphmap() keeps it, so a remembered engraving
// answers a 'use_inverse' toggle rather than replaying the attribute it was
// recorded with.
function engravingGlyph(engraving, loc, state) {
    if (!engraving?.erevealed
        || (loc.typ !== ROOM && loc.typ !== ICE && loc.typ !== CORR)) {
        return null;
    }
    return map_glyphinfo(engraving_to_glyph(engraving, state), state);
}

function sameLevel(a, b) {
    return Boolean(a && b
        && a.dnum === b.dnum && a.dlevel === b.dlevel);
}

/**
 * C ref: display.h glyph_is_invisible() (773), `((glyph) == GLYPH_INVISIBLE)`.
 * The argument is the glyph number, which every caller reads out of map
 * memory as `levl[x][y].glyph` and this port spells
 * `loc.remembered_glyph?.glyph`; an unexplored square remembers nothing and
 * answers `undefined`, which is not the marker either.
 */
export function glyph_is_invisible(glyph) {
    assertGlyphNumber(glyph, 'glyph_is_invisible');
    return glyph === GLYPH_INVISIBLE;
}

/**
 * C ref: display.c map_invisible() (377-385). "Make the hero remember that a
 * square contains an invisible monster.  This is a special case in that the
 * square will continue to be displayed this way even when the hero is close
 * enough to see it."
 *
 * Two guards, and they are not the same guard. The hero's own square is
 * skipped outright -- C's comment is "don't display I at hero's location" --
 * while svl.level.flags.hero_memory gates only the memory write, so a game
 * with hero memory off still paints the marker for one frame. No ported path
 * clears hero_memory, so the second guard is pinned by a test rather than by a
 * recording.
 *
 * The marker lives in the object layer of map memory, which is why
 * newsym()'s monster arms clear it before drawing anything on top.
 *
 * The two halves land in different places: the memory write goes to the
 * `state` handed in, and show_glyph_cell() below takes no state and paints the
 * module-global `game`. map_invisible() therefore refuses any other state,
 * and map_invisible_memory_only() below makes the memory write alone for one.
 */
function mapInvisibleMemory(x, y, state) {
    if (x === state.u?.ux && y === state.u?.uy) return;
    const location = state.level?.at(x, y);
    if (!location) return;
    if (state.level.flags?.hero_memory) {
        location.remembered_glyph
            = rememberedGlyphNumber(GLYPH_INVISIBLE, state);
    }
    return true;
}

export function map_invisible(x, y, state = game) {
    if (state !== game) {
        throw new TypeError('map_invisible() draws to the global game');
    }
    if (!mapInvisibleMemory(x, y, state)) return;
    show_glyph_cell(x, y, map_glyphinfo(GLYPH_INVISIBLE, state));
}

// display.c map_invisible() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function map_invisible_async(...args) {
    return printQueued(map_invisible(...args));
}

// C ref: display.c map_invisible()'s levl[].glyph write alone, for a state
// other than the game, such as a unit test's hand-built state. The C call
// also paints the window, which belongs to the game, so this skips that half.
// js/artifact.js Mb_hit() and js/mcastu.js mcast_disappear() call it when
// they are handed such a state.
export function map_invisible_memory_only(x, y, state) {
    if (!state || state === game) {
        throw new TypeError(
            'map_invisible_memory_only() requires a state other than the game',
        );
    }
    mapInvisibleMemory(x, y, state);
}

/**
 * C ref: display.c unmap_invisible() (387-396).  detect.c dosearch0() calls
 * this for every adjacent square with no monster on it, to clear the
 * remembered 'I' of an invisible monster which has since moved away.
 *
 * It splits its two halves the way map_invisible() does: unmap_object() writes
 * the memory of the `state` handed in, and the newsym() below takes none and
 * repaints the module-global `game`. map_invisible() refuses a foreign state
 * over that; this one does not, because every caller in the running game
 * (js/detect.js dosearch0(), js/dokick.js, js/hack.js domove_core()) passes the
 * live state, while scripts/detect.test.mjs drives dosearch0() through a
 * hand-built state whose memory half is exactly what that test reads. The
 * repaint is covered separately, against the live game, in
 * scripts/display-symbols.test.mjs.
 */
export function unmap_invisible(x, y, state = game, redraw = newsym) {
    if (!isok(x, y)) return false;
    const location = state.level?.at?.(x, y);
    if (!glyph_is_invisible(location?.remembered_glyph?.glyph)) return false;
    unmap_object(x, y, state);
    redraw(x, y);
    return true;
}

// display.c unmap_invisible() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function unmap_invisible_async(...args) {
    return printQueued(unmap_invisible(...args));
}

function floorLayersCovered(loc, state) {
    // C refs: display.h covers_objects()/covers_traps(); dbridge.c is_pool()
    // and is_lava().  A submerged hero sees through water to floor layers.
    if (loc.typ === LAVAPOOL || loc.typ === LAVAWALL) return true;
    let pool = loc.typ === POOL || loc.typ === MOAT || loc.typ === WATER;
    if (loc.typ === DRAWBRIDGE_UP
        && (drawbridgeMask(loc) & DB_UNDER) === DB_MOAT
        && !sameLevel(state.u?.uz, state.juiblex_level)) {
        pool = true;
    }
    return pool && !state.u?.uinwater;
}

// C ref: display.h trap_to_glyph(), resolved. Search discovery temporarily
// needs the canonical trap glyph even when an object or monster covers the
// square.
export function trap_glyph_info(trap, state = game) {
    const glyph = map_glyphinfo(trap_to_glyph(trap, state), state);
    if (!state.a11y?.glyph_updates) return glyph;
    return withAccessibilityMetadata(
        glyph,
        'trap',
        `trap:${trap.ttyp}`,
        { type: 'trap', trap, ttyp: trap.ttyp },
    );
}

// C ref: display.c map_trap() (295-305). Remembers the trap's own glyph and,
// when `show` is set, paints it. trap.c feeltrap() is the ported caller, and
// it follows this with newsym(), which rewrites both the paint and the memory
// from whatever layer really covers the square -- an object pile, or the hero
// standing in the trap. The two writes are therefore only observable when
// newsym() leaves them alone, which is why they are made here rather than
// folded into the caller.
export function map_trap(trap, show, state = game) {
    const glyph = trap_glyph_info(trap, state);
    if (state.level?.flags?.hero_memory) {
        const location = state.level.at(trap.tx, trap.ty);
        if (location) {
            location.remembered_glyph
                = remembered_glyph_from_presentation(glyph);
        }
    }
    if (show) show_glyph_cell(trap.tx, trap.ty, glyph);
}

// C ref: display.c map_background() (278-287). Puts the square's own terrain
// back into map memory, and paints it when `show` is set.
// A step generator (js/source_steps.js), for wall_angle()'s impossible();
// the synchronous map_background() queues it for the next message.
export function map_background(x, y, show, state = game) {
    finish_steps(map_background_steps(x, y, show, state), sync_impossible, state);
}

export function* map_background_steps(x, y, show, state = game) {
    const location = state.level?.at(x, y);
    if (!location) return;
    const glyph = map_glyphinfo(
        yield* back_to_glyph_steps(x, y, state), state);
    if (state.level?.flags?.hero_memory) {
        location.remembered_glyph = remembered_glyph_from_presentation(glyph);
    }
    if (show) show_glyph_cell(x, y, glyph);
}

// C ref: display.c magic_map_background() (233-258). Magic mapping corrects
// out-of-sight lit floor and corridor glyphs before storing terrain memory.
// A step generator (js/source_steps.js), for wall_angle()'s impossible().
export function* magic_map_background_steps(x, y, show, state = game) {
    const location = state.level?.at(x, y);
    if (!location) return;
    let glyphNumber = yield* back_to_glyph_steps(x, y, state);
    if (!cansee(x, y, state) && !location.waslit) {
        if (location.typ === ROOM
            && glyphNumber === cmap_to_glyph(S_room, state)) {
            // The JS option owner stores C's effective iflags.use_color in
            // wc_color; display.js uses the same field for every map glyph.
            glyphNumber = state.flags?.dark_room && state.iflags?.wc_color
                ? cmap_to_glyph(
                    isRogueLevelForState(state) ? S_stone : S_darkroom, state)
                : GLYPH_NOTHING_OFF;
        } else if (location.typ === CORR
                   && glyphNumber === cmap_to_glyph(S_litcorr, state)) {
            glyphNumber = cmap_to_glyph(S_corr, state);
        }
    }
    const oldNumber = location.remembered_glyph?.glyph;
    const glyph = map_glyphinfo(glyphNumber, state);
    if (state.level?.flags?.hero_memory
        && (oldNumber === undefined || glyph_is_cmap(oldNumber))) {
        location.remembered_glyph = remembered_glyph_from_presentation(glyph);
    }
    if (show) show_glyph_cell(x, y, glyph);
    update_lastseentyp(x, y, state);
}

// magic_map_background() for a caller that cannot wait.
export function magic_map_background(x, y, show, state = game) {
    return finish_steps(magic_map_background_steps(x, y, show, state),
        sync_impossible, state);
}

// C ref: display.c map_engraving() (318-325). Mapping reveals the engraving
// glyph directly; it does not require the engraving to have been read first.
export function map_engraving(engraving, show, state = game) {
    const x = engraving.engr_x;
    const y = engraving.engr_y;
    const glyph = map_glyphinfo(engraving_to_glyph(engraving, state), state);
    if (state.level?.flags?.hero_memory) {
        state.level.at(x, y).remembered_glyph
            = remembered_glyph_from_presentation(glyph);
    }
    if (show) show_glyph_cell(x, y, glyph);
}

// C ref: display.c unmap_object() (408-438). Restore known trap, engraving,
// or terrain memory without drawing; callers redraw the square when needed.
export function unmap_object(x, y, state = game) {
    if (!state.level?.flags?.hero_memory) return;
    const location = state.level.at(x, y);
    if (!location) return;

    const trap = t_at(x, y, state);
    const covered = floorLayersCovered(location, state);
    if (trap && trap.tseen && !covered) {
        map_trap(trap, 0, state);
    } else if (location.seenv) {
        const showsEngravings = location.typ === CORR
            || location.typ === ICE
            || location.typ === ROOM;
        const engraving = showsEngravings ? engr_at(x, y, state) : null;
        if (engraving && !covered) {
            if (cansee(x, y, state)) engraving.erevealed = 1;
            map_engraving(engraving, 0, state);
        } else {
            map_background(x, y, 0, state);
        }
        /* turn remembered dark room squares dark */
        if (!location.waslit
            && location.remembered_glyph?.glyph === cmap_to_glyph(S_room, state)
            && location.typ === ROOM) {
            location.remembered_glyph = rememberedCmap(S_stone, state);
        }
    } else {
        location.remembered_glyph = rememberedCmap(S_stone, state);
    }
}

/**
 * C ref: display.c see_nearby_objects() (1574-1604). Mark the top object of
 * each nearby pile as seen up close, and redraw the ones the map still
 * remembers in their generic form. dungeon.c u_on_newpos() calls this on
 * every same-level hero step, which is where a walk turns a remembered `!`
 * or `*` from its class colour into the object's own.
 *
 * C redraws each such spot with newsym_force(): newsym(), then the glyph
 * buffer entry is marked new so the next flush prints it. A caller with
 * another state supplies its own redraw callback.
 *
 * The default redraw below is newsym(), which takes no state and reads the
 * module-global `game`. Keep the foreign-state guard unless a caller supplies
 * an explicit redraw operation for that other state.
 */
export function see_nearby_objects(state = game, { redraw = null } = {}) {
    if (state !== game && typeof redraw !== 'function') {
        throw new TypeError('see_nearby_objects() redraws the global game');
    }
    const redrawCell = typeof redraw === 'function'
        ? redraw : newsym;
    const x = state.u?.ux ?? 0;
    const y = state.u?.uy ?? 0;
    // these 'r' and 'neardist' calculations match distant_name(objnam.c)
    const radius = state.u?.xray_range > 2 ? state.u.xray_range : 2;
    // neardist produces a small square with rounded corners
    const nearDistance = radius * radius * 2 - radius;

    for (let iy = y - radius; iy <= y + radius; ++iy) {
        for (let ix = x - radius; ix <= x + radius; ++ix) {
            if (!isok(ix, iy)) continue;
            // skip if no object or the object has already been marked as
            // having been seen up close
            const object = state.level?.objects?.[ix]?.[iy] ?? null;
            if (!object || object.dknown) continue;
            // skip if the spot can't be seen or is too far (diagonal)
            if (!cansee(ix, iy, state) || dist2(ix, iy, x, y) > nearDistance)
                continue;

            observe_object(object, state);
            // operate on remembered glyph rather than current one
            if (glyph_is_generic_object(
                state.level.at(ix, iy).remembered_glyph?.glyph,
            )) {
                // C newsym_force(): the redraw, then the entry is marked new
                // (a caller's foreign state may have no glyph buffer).
                redrawCell(ix, iy, state);
                const entry = state.gg ? glyph_buffer_at(ix, iy, state) : null;
                if (entry) entry.gnew = 1; // newsym_force()'s mark
            }
        }
    }
}

// C ref: display.c map_object() (339-351). C asks whether the glyph is a
// generic one, not whether the object is: glyph_is_generic_object() starts
// above GLYPH_OBJ_OFF, so the class-zero glyph that detect.c
// object_detect() gets for a mimic's gem or spellbook disguise (a copy of
// cg.zeroobj with only the type set) is left unobserved and stays ']'.
function observeNearbyObject(object, x, y, state) {
    if (Hallucination(state.u)
        || !object_is_generic(object)
        || !glyph_is_generic_object(generic_obj_to_glyph(object, state))
        || !cansee(x, y, state)) return;
    const radius = state.u?.xray_range > 2 ? state.u.xray_range : 2;
    const nearDistance = radius * radius * 2 - radius;
    if (dist2(x, y, state.u?.ux ?? 0, state.u?.uy ?? 0) <= nearDistance)
        observe_object(object, state);
}

// ── newsym ──
// C ref: display.c newsym().  This is a side-effect-only map mutation; callers
// which need the persistent map glyph must reread
// level.at(x, y).remembered_glyph afterward.
//
// A step generator (js/source_steps.js), for wall_angle()'s impossible():
// C's _map_location() reaches back_to_glyph() for a square the hero can
// see, and a seen wall whose mode wall_angle() does not know reports there,
// with the map drawn so far behind the report. vision.js vision_recalc()
// delegates to it, so a caller that can wait prints the report at C's point
// in the recalculation. The synchronous newsym() below queues it for the next message;
// scripts/wall-angle-callers.test.mjs counts its callers.
export function newsym(x, y) {
    finish_steps(newsym_steps(x, y), sync_impossible, game);
}

// newsym() for a caller that can wait, which awaits the result: it prints
// wall_angle()'s impossible() where C's newsym() reaches it, and then the
// lines the draw queued (js/startup_a11y.js queueNoticeLine()): show_glyph()
// prints its mention_map notice inside newsym(), and C waits at that line's
// --More-- before the caller's next random-number call. env.redraw is
// the newsym() a caller injected; any function but newsym itself draws
// synchronously, as vision_recalc() treats it. The result is a promise only
// when something printed. env.queuedLines false leaves the queued lines for
// the next message: see_monsters() asks for that, because some of its
// callers are synchronous and drop its result, and a wait for a notice's
// --More-- would detach the rest of its scan.
export function newsym_async(x, y, env = {}) {
    const state = env.state ?? game;
    const redraw = env.redraw ?? newsym;
    const drawn = redraw !== newsym ? redraw(x, y, state)
        : finish_steps(newsym_steps(x, y), impossible_printer(state, env));
    if (env.queuedLines === false) return drawn;
    const printLines = () => (state._glyphUpdateNotices?.length
        ? emitGlyphUpdateNotices(state).then(() => undefined) : undefined);
    return drawn && typeof drawn.then === 'function'
        ? drawn.then(printLines) : printLines();
}

export function* newsym_steps(x, y) {
    // C display.c:926-928 suppresses both map memory and output while the
    // level is in flux, before even accessing the requested location.
    if (suppress_map_output()) return;
    // display.c:928-936. Column 0 is misuse rather than a corrupt
    // coordinate: C reports it through impossible() and draws nothing, as
    // when dog.c mon_arrive() calls mon.c restore_cham() on a shapeshifter
    // that is not yet placed and normal_shape() redraws <0,0>. A coordinate
    // outside the map array reaches panic() in C; nothing is drawn for it.
    if (newsymReportsOffMap(x, y)) {
        yield new ImpossibleCall(
            `newsym: attempting screen update for <${x},${y}>`,
        );
        return;
    }
    const loc = game.level?.at(x, y);
    if (!loc) return;

    // display.c:938-943. A swallowed hero owns the transient 3x3 stomach
    // display; only repaint the hero itself, never the surrounding map.
    if (game.u?.uswallow) {
        if (u_at(x, y, game)) display_self();
        return;
    }

    // display.c:946-952. While submerged, newsym() leaves distant
    // non-liquid memory alone. On the Water Plane the underwater gate is
    // disabled; otherwise only nearby pool/lava/ice cells are redrawn.
    if (game.u?.uinwater && !Is_waterlevel(game.u?.uz)
        && !((is_pool_or_lava(x, y, game) || is_ice(x, y, game))
            && dist2(x, y, game.u?.ux ?? 0, game.u?.uy ?? 0) <= 2)) return;

    const visible = cansee(x, y);
    // C display.c:1041-1045 takes the tactile hero path directly. Do not
    // pre-map a floor object here: feel_location owns that map update and
    // its Hallucination draws before display_self paints the hero.
    if (!visible && game.u?.ux === x && game.u?.uy === y) {
        yield* feel_location_steps(x, y, game);
        if (heroCanSpotSelf(game)) display_self();
        return;
    }
    if (visible) {
        // display.c:newsym() snapshots permanent location lighting at the
        // physical-visibility boundary, before any covering layer returns.
        loc.waslit = Boolean(loc.lit);
    }
    const engraving = engr_at(x, y, game);
    // display.c:newsym() reveals a visible engraving even when an object,
    // monster, or the hero currently covers its glyph.
    if (visible && engraving) engraving.erevealed = true;

    // display.c:newsym() lets a visible gas region cover every accessible
    // location, including the hero. Visible poison and steam clouds also cover
    // pools, moats, and lava. Sensed monsters and generic monster warnings
    // override the region; ordinary visible monsters do so only when adjacent
    // (within the hero's X-ray range when that is wider),
    // and object-disguised mimics do not. The early return intentionally
    // leaves the remembered underlying glyph untouched.
    const region = visible ? visible_region_at(x, y, game) : null;
    const monster = visible ? m_at(x, y, game) : null;
    const wormTail = is_worm_tail_at(monster, x, y);
    const monsterDirectlyVisible = Boolean(
        monster && mon_visible(monster, game),
    );
    const sensedWithoutDetection = Boolean(
        monster && sensemonWithoutDetection(monster, game),
    );
    const monsterSensed = Boolean(
        monster
        && (sensedWithoutDetection || sensemon(monster, game)),
    );
    // C display.c newsym() uses see_it and Detect_monsters directly;
    // sensemon() adds an underwater gate which this source branch lacks.
    const detectMonsters = Detect_monsters(game.u);
    const seeIt = Boolean(monster && (monsterDirectlyVisible
        || (!wormTail && (tp_sensemon(monster, game)
            || warningMatches(monster, game)))));
    const detectedOnly = !seeIt && !wormTail && detectMonsters;
    const monsterWarning = Boolean(
        monster
        && !wormTail
        && x === monster.mx
        && y === monster.my
        && monsterWarnsHero(monster, game),
    );
    // newsym()'s warning arm (display.c:1029-1030): a visible monster that
    // is neither seen nor detected but warns the hero. C reaches it only in
    // the `else` of `if (u_at(x, y))`; an engulfer that mhitu.c gulpmu() has
    // just placed on the hero's square must not show its warning there.
    const warningOnly = Boolean(
        visible && monsterWarning
        && !(seeIt || (!wormTail && detectMonsters))
        && !(game.u?.ux === x && game.u?.uy === y),
    );
    if (region && (ACCESSIBLE(loc.typ)
        || (region.visible && is_pool_or_lava(x, y, game)))) {
        // display.c mon_overrides_region() (689-694): "adjacent" widens to
        // the hero's X-ray range, distu() <= r * (r + 1).
        const r = game.u?.xray_range > 1 ? game.u.xray_range : 1;
        const adjacentVisibleMonster = monster
            && !Blind(game.u)
            && monsterDirectlyVisible
            && ![M_AP_FURNITURE, M_AP_OBJECT].includes(
                monster.m_ap_type & M_AP_TYPMASK,
            )
            && dist2(x, y, game.u?.ux ?? 0, game.u?.uy ?? 0) <= r * (r + 1);
        // display.c mon_overrides_region()'s closing line (697-699): with no
        // monster to prefer, a remembered invisible monster still overrides
        // the cloud, so the marker survives a gas cloud drifting over it.
        const sensedAtMonster = Boolean(
            monster && !wormTail && x === monster.mx && y === monster.my
            && (monsterSensed || monsterWarning),
        );
        if (!sensedAtMonster && !monsterWarning
            && !adjacentVisibleMonster
            && !glyph_is_invisible(loc.remembered_glyph?.glyph)) {
            show_region(region, x, y, game);
            return;
        }
    }

    // display.c:1013, `mon && (see_it || (!worm_tail && Detect_monsters))`.
    // A physically visible tail is shown, but telepathy/warning and monster
    // detection only show the head. Keep the segment test coordinate based,
    // as display.c's is_worm_tail(mon) macro is.
    const shouldDisplayMonster = Boolean(
        monster && (seeIt || (!wormTail && detectMonsters)),
    );

    // display.c:1032-1033, `else if (glyph_is_invisible(lev->glyph))
    // map_invisible(x, y);`. The third arm of C's four-arm chain: a visible
    // square with no monster to draw and no warning, whose memory already
    // holds the marker, re-asserts the marker instead of recomputing itself
    // from its layers. Without it the layer choice below would quietly replace
    // a remembered 'I' with the floor under it on the next repaint.
    //
    // It is placed above the layer work rather than beside the draw because
    // C's arm skips _map_location() entirely, and _map_location() is what
    // reaches map_object() and its observe_object() -- so taking this arm must
    // not mark a nearby object as seen up close.
    //
    // Every term below is load-bearing, including the hero-square one. C runs
    // this chain inside the `else` of `if (u_at(x, y))`, so the flat arm here
    // needs its own exclusion to stand in for that structure. Dropping it on
    // the grounds that map_invisible() declines the hero's square anyway would
    // decline the write and the draw but not the `return` below, and newsym()
    // would then leave the hero undrawn on a square whose memory holds the
    // marker.
    //
    // Like the region arm above, it leaves lastseentyp alone: C's copy of
    // update_lastseentyp() is inside _map_location(), which neither reaches.
    if (visible && !shouldDisplayMonster && !monsterWarning
        && !(game.u?.ux === x && game.u?.uy === y)
        && glyph_is_invisible(loc.remembered_glyph?.glyph)) {
        map_invisible(x, y, game);
        return;
    }

    // display.c:1029-1030, `else if (mon && mon_warning(mon) && !worm_tail)
    // display_warning(mon);`, the second arm of the same chain. It too skips
    // _map_location(): a square seen only under a warning glyph keeps its
    // old memory, its lastseentyp, and its objects' unobserved state, so the
    // hero leaving and returning finds it as it was before.
    if (warningOnly) {
        display_warning(monster, game);
        return;
    }

    // dungeon.c update_lastseentyp(), which each of the visible square's
    // remaining arms reaches through _map_location(): the hero's square, a
    // seen or detected monster's, and an ordinary one. The region, invisible
    // marker and warning arms above return without it, so a square only ever
    // seen under a gas cloud or an 'I' keeps its last seen type, which
    // #terrain shows (detect.c reveal_terrain_getglyph()).
    if (visible) {
        update_lastseentyp(x, y, game);
    }

    const covered = floorLayersCovered(loc, game);
    const object = covered
        ? null : game.level?.objects?.[x]?.[y] ?? null;
    if (object) observeNearbyObject(object, x, y, game);
    const trapAt = t_at(x, y, game);
    // display.c:1014-1023. Seeing a monster held in a physical trap tells the
    // hero what holds it, and C writes that before _map_location() picks the
    // remembered glyph, so the first frame that shows the monster already
    // remembers the trap under it. trap.c mintrap():3742-3749 repeats the
    // write on the held monster's next move and pager.c:468-476 on a farlook,
    // but neither runs when the hero sees the monster and then empties the
    // square before it moves again.
    //
    // Two differences from the layer choice below, both C's: the trap is read
    // through t_at() rather than through covers_traps(), so water over the
    // square does not suppress the write; and the hero's own square cannot
    // reach it, because C runs this in the `else` of `if (u_at(x, y))` and the
    // port's m_at() answers null wherever the hero stands.
    const tt = trapAt ? trapAt.ttyp : NO_TRAP;
    if (shouldDisplayMonster && monster.mtrapped
        && !(game.u?.ux === x && game.u?.uy === y)
        && (tt === BEAR_TRAP || is_pit(tt) || tt === WEB))
        trapAt.tseen = true;
    const trap = covered ? null : trapAt;
    // display.c _map_location(), which C's newsym() reaches only for a square
    // the hero can see: the hero's own square out of sight returned through
    // feel_location() above, and the out-of-sight arms below draw from
    // memory. Only here does newsym() reach back_to_glyph().
    let underlying;
    let rememberedUnderlying;
    if (visible) {
        if (object) {
            const mapped = mappedObjectGlyphInfo(object, game);
            underlying = mapped.shown;
            rememberedUnderlying = mapped.remembered;
        } else if (trap?.tseen) {
            underlying = rememberedUnderlying = trap_glyph_info(trap, game);
        } else {
            underlying = engravingGlyph(engraving, loc, game)
                ?? map_glyphinfo(
                    yield* back_to_glyph_steps(x, y, game), game);
            rememberedUnderlying = underlying;
        }
    }

    if (game.u?.ux === x && game.u?.uy === y) {
        // C ref: display.h display_self() (251-260). maybe_display_usteed()
        // puts a visible steed's glyph on the hero's square. C's newsym()
        // first maps the underlying location when canspotself() is false,
        // which is what an invisible hero needs after HInvis changes.
        if (heroCanSpotSelf(game)) {
            display_self();
        } else {
            show_glyph_cell(x, y, underlying);
            // _map_location(x, y, !see_self) ends with its region arm.
            if (visible) showVisibleRegionAt(x, y);
        }
        if (game.level?.flags?.hero_memory)
            loc.remembered_glyph
                = remembered_glyph_from_presentation(rememberedUnderlying);
        return;
    }

    // display.c:1046-1056, not-visible path. C checks for monsters even
    // when the cell is NOT in sight and displays them when the hero senses
    // them through infravision, telepathy, warning-of-mon, or monster
    // detection. The remaining arm handles the general WARNING property.
    const outOfSightMon = !visible ? m_at(x, y, game) : null;
    // C ref: display.c newsym() (1047-1049). see_it covers tp_sensemon,
    // MATCH_WARN_OF_MON, and see_with_infrared with mon_visible. Do not use
    // canseemon here: worm_known can see a different segment while this
    // square is out of sight. The broader sensed test adds Detect_monsters.
    const outOfSightSeeIt = Boolean(
        outOfSightMon
        && (tp_sensemon(outOfSightMon, game)
            || warningMatches(outOfSightMon, game)
            || (see_with_infrared(outOfSightMon, game)
                && mon_visible(outOfSightMon, game))),
    );
    const outOfSightWormTail = is_worm_tail_at(outOfSightMon, x, y);
    const outOfSightSensed = Boolean(
        outOfSightSeeIt
        || (outOfSightMon && !outOfSightWormTail
            && detectMonsters),
    );
    // C ref: display.c newsym() (1055-1056). mon_warning fires only when
    // the monster was not already handled by the sensed path above.
    const outOfSightWarning = Boolean(
        outOfSightMon
        && !outOfSightSensed
        && !outOfSightWormTail
        && outOfSightMon.mx === x && outOfSightMon.my === y
        && monsterWarnsHero(outOfSightMon, game),
    );

    // Only update display/memory if cell is IN_SIGHT (lit and visible)
    if (visible) {
        if (game.level?.flags?.hero_memory) {
            loc.remembered_glyph
                = remembered_glyph_from_presentation(rememberedUnderlying);
        }
        if (shouldDisplayMonster) {
            display_monster(
                x, y, monster,
                detectedOnly ? DISPLAY_DETECTED : DISPLAY_PHYSICALLY_SEEN,
                wormTail,
            );
        } else {
            show_glyph_cell(x, y, underlying);
            // display.c:1035 _map_location(x, y, 1) ends by showing a
            // visible region over any terrain, not only the accessible
            // squares the region arm above covers: a fog cloud's vapor over
            // iron bars shows once the cloud moves on.
            showVisibleRegionAt(x, y);
        }
    } else if (outOfSightSensed) {
        // display.c:1046-1054, not-visible path: the hero senses or detects
        // the monster through infravision, telepathy, warning-of-mon, or
        // monster detection. C calls display_monster(x, y, mon,
        // see_it ? 0 : DETECTED, ...) without _map_location, so memory
        // is not updated. see_it chooses the real monster glyph; DETECTED
        // chooses the detected glyph family.
        display_monster(
            x, y, outOfSightMon,
            outOfSightSeeIt ? 0 : DISPLAY_DETECTED,
            outOfSightWormTail,
        );
    } else if (outOfSightWarning) {
        // display.c:1055-1056, display_warning() for out-of-sight monster
        display_warning(outOfSightMon, game);
    } else if (loc.remembered_glyph) {
        // display.c:1077-1097, the tail of newsym()'s "can't see the
        // location" arm. A square remembered as lit that the hero cannot see
        // now was either lit only by night vision or darkened out of sight,
        // and either way the memory is corrected before it is drawn. C's
        // comment at 1075 keeps these tests here rather than in
        // back_to_glyph(), because they hold only while the square is out of
        // sight; back_to_glyph() runs on the sighted pass too and would undo
        // its own promotion.
        const remembered = loc.remembered_glyph.glyph;
        let darkened = null;
        if (on_level(game.u?.uz, game.rogue_level)) {
            // display.c:1078-1085.
            if (remembered === cmap_to_glyph(S_litcorr, game)
                && loc.typ === CORR) darkened = S_corr;
            else if (remembered === cmap_to_glyph(S_room, game)
                     && loc.typ === ROOM && !loc.waslit) darkened = S_stone;
        } else if (!loc.waslit
                   || (game.flags?.dark_room && game.iflags?.wc_color)) {
            // display.c:1086-1093.
            if (remembered === cmap_to_glyph(S_litcorr, game)
                && loc.typ === CORR) darkened = S_corr;
            else if (remembered === cmap_to_glyph(S_room, game)
                     && loc.typ === ROOM)
                // sym.h:96 resolves DARKROOMSYM to S_darkroom here: its other
                // arm is the rogue level, which the branch above has taken.
                darkened = S_darkroom;
        }
        if (darkened !== null) {
            // C assigns levl[x][y].glyph inside the show_glyph() argument, so
            // the correction outlives the draw exactly as the promotion does.
            showRememberedCmap(x, y, darkened, game);
            return;
        }
        // display.c:1094-1095, the show_mem label: memory as it stands.
        show_glyph_cell(
            x, y, remembered_glyph_presentation(loc.remembered_glyph, game),
        );
    } else {
        // display.c:1094-1097, show_mem with lev->glyph == GLYPH_UNEXPLORED.
        // The cell has no remembered glyph (unexplored). show_glyph_cell()
        // treats an entry with no glyphinfo as nul_gbuf, as C's show_glyph()
        // does, and overwrites a stale transient glyph (e.g. a warning digit
        // for a monster that has since moved away). The presentation keeps
        // the sentinel's glyph number, which display.c show_glyph()'s
        // mention_map test reads as glyph_is_unexplored() when a later glyph
        // lands here.
        show_glyph_cell(x, y, unexploredGlyphInfo(game));
    }
}

// ── see_monsters ──
// C ref: display.c mimic_light_blocking() and set_mimic_blocking().  The
// caller has already changed See_invisible before this traversal starts.
export function set_mimic_blocking(state = game) {
    const canSeeInvisible = See_invisible(state.u);
    iter_mons((monster) => {
        if (!monster.minvis || !is_lightblocker_mappear(monster)) return;
        if (canSeeInvisible)
            block_point(monster.mx, monster.my, state);
        else
            unblock_point(monster.mx, monster.my, state);
    }, state);
}

// C ref: display.c see_monsters() (1486-1529). Redraws every monster on the
// level after something changed what the hero can perceive. `redraw` is an
// optional caller-owned seam: newsym() draws the game, while a caller with
// another state supplies its own repaint. The monster-list state changes
// (meverseen and warning count) always belong to the state passed by the
// caller.
//
export function see_monsters(state = game, env = {}) {
    if (state.gd?.defer_see_monsters) return;
    const { redraw = null } = env;
    if (state !== game && typeof redraw !== 'function') {
        throw new TypeError(
            'see_monsters() on a state other than the game requires a '
                + 'redraw callback',
        );
    }
    const repaint = redraw ?? newsym;

    let new_warn_obj_cnt = 0;

    /* steed and unseen engulfer/holder/holdee are recognized via touch */
    if (state.u.usteed) state.u.usteed.meverseen = 1;
    if (state.u.ustuck) state.u.ustuck.meverseen = 1;

    const warn_of_mon = Warn_of_mon(state.u);
    const afterRepaint = (mon) => {
        if (mon.wormno)
            see_wsegs(mon, { ...env, state, redraw: repaint });
        if (warn_of_mon
            && (state.context?.warntype?.obj & mon.data.mflags2) !== 0) {
            ++new_warn_obj_cnt;
        }
    };
    // The loop stays synchronous unless newsym() has a diagnostic to print.
    // It returns a promise only when that report or Sting's glow must wait
    // for the message window. Through newsym() itself, a monster standing on
    // a seen wall whose mode wall_angle() cannot draw (one in a wall a
    // #wizloadlua program laid) raises that impossible() where C does; a
    // caller's own redraw draws synchronously.
    const draw = (x, y) => newsym_async(x, y, {
        ...env, state, redraw: repaint, queuedLines: false,
    });
    const scan = (first) => {
        for (let mon = first; mon; mon = mon.nmon) {
            /* DEADMONSTER() || PARKEDMONSTER() */
            if (mon.mhp < 1 || PARKEDMONSTER(mon)) continue;
            if ((mon.mstate & MON_STILL_ARRIVING) !== 0) continue;
            if (newsymReportsOffMap(mon.mx, mon.my)) {
                // A vault guard parked at <0,0> by vault.c parkguard() stays
                // on fmon, so C's newsym() reports it from this loop.
                const next = mon.nmon;
                return newsymOffMapImpossible(mon.mx, mon.my, state, env)
                    .then(() => {
                        afterRepaint(mon);
                        return scan(next);
                    });
            }
            const drawn = draw(mon.mx, mon.my);
            if (drawn && typeof drawn.then === 'function') {
                const next = mon.nmon;
                return drawn.then(() => {
                    afterRepaint(mon);
                    return scan(next);
                });
            }
            afterRepaint(mon);
        }
        return tail();
    };

    const finish = () => {
        /* when mounted, hero's location gets caught by monster loop */
        if (!state.u.usteed) return draw(state.u.ux, state.u.uy);
        return undefined;
    };
    const tail = () => {
        if (new_warn_obj_cnt !== (state.warn_obj_cnt ?? 0)) {
            // C emits the glow before recording the new count and repainting
            // the hero. A pending More keeps this tail on the same source
            // call.
            return Sting_effects(new_warn_obj_cnt, state, {
                ...env,
            }).then(() => {
                state.warn_obj_cnt = new_warn_obj_cnt;
                return finish();
            });
        }
        return finish();
    };
    return scan(state.level?.monlist ?? null);
}

// display.c see_monsters() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function see_monsters_async(...args) {
    return printQueued(see_monsters(...args));
}

// C ref: display.c newsym() (928-936). A column-0 square is misuse rather
// than a corrupt coordinate: newsym() reports it through impossible() and
// draws nothing. Coordinates outside the map array reach panic() instead,
// which this test leaves to the ordinary drawing path.
export function newsymReportsOffMap(x, y) {
    return !isok(x, y) && x >= 0 && y >= 0 && x <= COLNO - 1 && y <= ROWNO - 1;
}

// newsym_steps() raises this report itself, and the synchronous newsym()
// queues it for the next message. A caller that can wait and knows it may
// hold an off-map square (a vault guard parked at <0,0>) prints the report
// through this helper instead, at C's point in its own messages, and does
// not call newsym() for that square.
export function newsymOffMapImpossible(x, y, state = game, env = {}) {
    return impossible(`newsym: attempting screen update for <${x},${y}>`,
        state, {
            ...env,
            message: env.message,
            urgentMessage: env.urgentMessage,
        });
}

// C ref: display.c see_objects() (1558-1570). Repaint the top object at each
// floor pile when hallucination changes. The inventory refresh is owned by
// the caller, just as the C helper delegates it to update_inventory().
export function see_objects(state = game) {
    if (state !== game)
        throw new TypeError('see_objects() draws the global game state');
    for (let object = state.level?.objlist ?? null;
         object; object = object.nobj) {
        if (vobj_at(object.ox, object.oy, state) === object)
            newsym(object.ox, object.oy);
    }
}

// C ref: display.c see_traps() (1611-1622). Only traps whose current glyph is
// still a trap need repainting; traps hidden beneath a newer map glyph stay
// untouched.
export function see_traps(state = game) {
    if (state !== game)
        throw new TypeError('see_traps() draws the global game state');
    for (const trap of state.level?.traps ?? []) {
        if (glyph_is_trap(glyph_at(trap.tx, trap.ty, state)))
            newsym(trap.tx, trap.ty);
    }
}

// C ref: display.c doredraw() (1694-1699), the redraw command dispatcher.
export async function doredraw() {
    await docrt();
    return ECMD_OK;
}

// C ref: display.c redraw_map() (1778-1810).  docrtRefresh resends the
// transient glyph buffer without reconstructing the remembered map or
// consuming display RNG to regenerate monster glyphs.
//
// The loop at 1799-1806 calls print_glyph() for every map cell, whatever its
// gnew bit, with the glyphinfo gg.gbuf holds.  A cell show_glyph() has not
// written since cls() holds nul_gbuf, whose ttychar is a space, so it is
// printed blank even when S_unexplored is not; a cell docorner() blanked
// gets its buffered glyph back.  Raising gnew makes the flush below print
// each cell from its glyphinfo; flush_screen() clears every gnew bit, which is
// the state C's own flush_screen() call at 1807 leaves.
export async function redraw_map(cursorOnHero = false) {
    if (!redraw_map_cells()) return;
    await flush_screen(cursorOnHero ? 1 : 0);
}

// redraw_map() up to its flush_screen(), for a synchronous caller, which
// leaves the printing to its next flush. False where C returns early.
export function redraw_map_cells() {
    if (!game.u?.ux || suppress_map_output()
        || !on_level(game.u.uz0, game.u.uz)) return false;
    if (game.level?.at) {
        for (let y = 0; y < ROWNO; ++y) {
            for (let x = 1; x < COLNO; ++x) {
                const entry = glyph_buffer_at(x, y);
                if (!entry.glyphinfo) clearTtyCell(x, y, true);
                entry.gnew = 1;
            }
        }
    }
    return true;
}

// C ref: display.c docrt()/docrt_flags() (1703-1775). Swallowed and underwater
// displays take precedence over the ordinary remembered-map redraw. cls()
// flushes pending messages before clearing the transient frame. Ordinary
// vision recalculation brackets the remembered-map pass, including when
// restore defers see_monsters(). A caller that brackets the repaint with the
// two recalculations itself (mon.js) passes no-op suspendVision and
// restoreVision; overlayMonsters=false lets a caller perform its own final
// monster overlay, and options.monsterEnv is the env see_monsters() gets.
export async function docrt(options = {}) {
    if (!game.level || !game.u?.ux || game.program_state?.in_docrt) return;
    game.program_state ??= {};
    game.program_state.in_docrt = true;
    try {
        if (options.refreshOnly) {
            // C docrt_flags(docrtRefresh) takes this arm before the swallowed,
            // underwater, and ordinary vision-redraw paths.
            await redraw_map(false);
        } else if (game.u?.uswallow) {
            // C ref: display.c docrt_flags() (1727-1731). A swallowed hero
            // gets the complete stomach redraw here; newsym()'s swallowed
            // guard cannot replace this arm.
            await swallowed(true);
        } else if (game.u.uinwater && !Is_waterlevel(game.u.uz)) {
            await under_water(1);
        } else {
            if (options.suspendVision) options.suspendVision();
            else await vision_recalc(2);
            await cls();
            const unexplored = unexploredGlyphInfo(game);
            // display.c docrt_flags() first paints remembered map glyphs,
            // without calling newsym(), and only then see_monsters() overlays
            // the live monsters in fmon order.  Keeping those as two passes
            // is observable while hallucinating because each overlay consumes
            // a display-RNG draw.
            for (let x = 1; x < COLNO; x++)
                for (let y = 0; y < ROWNO; y++) {
                    const location = game.level.at(x, y);
                    const remembered = location.remembered_glyph;
                    if (remembered) {
                        show_glyph_cell(
                            x,
                            y,
                            remembered_glyph_presentation(remembered, game),
                        );
                    } else {
                        // display.c:1750-1754 calls show_glyph() with
                        // GLYPH_UNEXPLORED here. show_glyph_cell() leaves a
                        // cell cls() reset alone unless S_unexplored or a
                        // customization makes that glyph differ from
                        // nul_gbuf's blank.
                        show_glyph_cell(x, y, unexplored);
                    }
                }
            // vision_recalc(0) redraws every square in sight through
            // newsym(), and C prints wall_angle()'s impossible() for each
            // seen wall whose mode it cannot draw, with the rest of the map
            // still showing memory behind the report.
            if (options.restoreVision) options.restoreVision();
            else await vision_recalc_async(0);
            // vision_recalc() ends with notice_all_mons(), whose lines C
            // prints here, inside docrt(), before see_monsters().
            await emitGlyphUpdateNotices(game, { pline: ttyPline });
            if (options.overlayMonsters !== false) await see_monsters(game, options.monsterEnv);
        }
        // display.c post_map marks status dirty before leaving in_docrt.
        game.disp ??= {};
        game.disp.botlx = true;
    } finally {
        game.program_state.in_docrt = false;
    }
}

// ── reglyph_darkroom ──
// C ref: display.c reglyph_darkroom() (1818-1855).
//
// C's double loop repairs levl[x][y].glyph, the remembered glyph, after
// 'dark_room' or 'color' has changed what an out-of-sight room or corridor
// square should look like. Every one of its four arms tests a condition
// map_background() and back_to_glyph() already applied when the square was
// last drawn, so the loop finds work only when one of those two options has
// moved since. options.c reaches this function from initoptions_finish()
// (7347), from reset_needed_visuals() (8999) and from goto_level() (do.c:1715);
// js/do.js:910-916 records why the goto_level() call has nothing to repair.
//
// All four arms run. Each is a comparison against a glyph number and an
// assignment of another, which is what map memory now holds; the two that
// need GLYPH_NOTHING were the reason this used to refuse three of the four
// option configurations, and the number they write is resolved by
// map_glyphinfo()'s first arm like any other.
//
// The map test is the whole of what guards the loop. initoptions_finish() runs
// before mklev() has built one, so every arm would compare against a square
// carrying no remembered glyph at all and find no work; that call must still
// reach the tail below, which is the reason this exists as a function: a
// SYMBOLS=S_room override moves S_darkroom with it, and the
// initoptions_finish() call is what first collapses the two onto one byte.
export function reglyph_darkroom(state = game) {
    const darkRoom = Boolean(state.flags?.dark_room);
    // display.c:1836-1837. On the rogue level C takes the GLYPH_NOTHING arm
    // however the two options stand.
    const keepsDarkroomGlyph = darkRoom && state.iflags?.wc_color
        && !on_level(state.u?.uz, state.rogue_level);
    if (state.level) {
        // display.c:1822-1823. The bounds are C's own, and every square
        // inside them exists: js/game.js GameMap allocates the whole
        // COLNO x ROWNO grid, so at() answers null only outside them.
        for (let x = 1; x < COLNO; x++) {
            for (let y = 0; y < ROWNO; y++) {
                const location = state.level.at(x, y);
                const remembered = () => location.remembered_glyph?.glyph;
                if (!darkRoom) {
                    // display.c:1827-1830. With 'dark_room' off a corridor the
                    // hero saw lit is drawn lit again wherever she is.
                    if (remembered() === cmap_to_glyph(S_corr, state)
                        && location.waslit) {
                        location.remembered_glyph
                            = rememberedCmap(S_litcorr, state);
                    }
                } else if (remembered() === cmap_to_glyph(S_litcorr, state)
                           && !cansee(x, y, state)) {
                    // display.c:1831-1833. A corridor remembered lit that the
                    // hero cannot see now goes back to the dark symbol.
                    location.remembered_glyph = rememberedCmap(S_corr, state);
                }
                // C re-reads lev->glyph for this pair, after the pair above
                // may have rewritten it, so this does too.
                if (!keepsDarkroomGlyph) {
                    // display.c:1838-1840. Nothing draws S_darkroom in this
                    // configuration, so a square remembered that way goes back
                    // to plain floor if the hero saw it lit and to nothing at
                    // all if she did not.
                    if (remembered() === cmap_to_glyph(S_darkroom, state)) {
                        location.remembered_glyph = location.waslit
                            ? rememberedCmap(S_room, state)
                            : rememberedGlyphNumber(GLYPH_NOTHING_OFF, state);
                    }
                } else if (remembered() === cmap_to_glyph(S_room, state)
                           && location.seenv && location.waslit
                           && !cansee(x, y, state)) {
                    // display.c:1842-1844.
                    location.remembered_glyph
                        = rememberedCmap(S_darkroom, state);
                } else if (remembered() === GLYPH_NOTHING_OFF
                           && location.typ === ROOM && location.seenv
                           && !cansee(x, y, state)) {
                    // display.c:1845-1847, the arm that takes back what
                    // 1838-1840 wrote when the options move the other way.
                    location.remembered_glyph
                        = rememberedCmap(S_darkroom, state);
                }
            }
        }
    }
    // display.c:1850-1853.
    const showsyms = state.gs?.showsyms;
    if (!showsyms) return;
    showsyms[S_darkroom] = darkRoom && state.iflags?.wc_color
        ? showsyms[S_room]
        : showsyms[SYM_OFF_X + SYM_NOTHING];
}

// ── zapdir_to_glyph ──
//
// C ref: display.c zapdir_to_glyph() (2460-2470). "Change the given zap
// direction and beam type into a glyph. Each beam type has four glyphs, one
// for each of the symbols below. The order of the zap symbols [0-3] as defined
// in defsym.h are: | S_vbeam (0,1) or (0,-1); - S_hbeam (1,0) or (-1,0);
// \ S_lslant (1,1) or (-1,-1); / S_rslant (-1,1) or (1,-1)."
//
// C returns the glyph number; this returns the resolved presentation, for the
// reason obj_to_glyph() records above: tmp_at()'s frame stack and
// show_glyph_cell() both take one. The number stays reachable on it.
//
// C's out-of-range guard is `impossible("zapdir_to_glyph:  illegal beam
// type")` followed by beam_type = 0; this synchronous port queues the
// report. Every ported caller passes dobuzz()'s hdmgtype, which is a
// wand's damage type (0..5) or Hallucination's rn2(6), so no play reaches it.
export function zapdir_to_glyph(dx, dy, beam_type, state = game) {
    if (beam_type >= NUM_ZAP) {
        sync_impossible('zapdir_to_glyph:  illegal beam type', state);
        beam_type = 0;
    }
    const dir = (dx === dy) ? 2 : (dx && dy) ? 3 : dx ? 1 : 0;
    return map_glyphinfo(((beam_type << 2) | dir) + GLYPH_ZAP_OFF, state);
}

// ── tmp_at ──
//
// C ref: display.c tmp_at() (1174-1296) over its `struct tmp_glyph` (1165-1171)
// and TMP_AT_MAX_GLYPHS (1163). Temporarily places glyphs on the screen for a
// beam, a flash, or a tethered missile, and takes them back down again. C
// calls nh_delay_output() nowhere in here; every caller decides for itself
// whether to pause between frames.
//
// The frame stack is C's function-static `tglyph`, a linked list whose head is
// the innermost effect in progress. It lives on game state for the same reason
// flush_screen()'s `delay_flushing` does: a module variable would carry one
// segment's unfinished effect into the next, and js/gstate.js resetGame()
// replaces game state for every runSegment().
const TMP_AT_MAX_GLYPHS = COLNO * 2;

function tmpAtStack(state) {
    state.tmp_at_stack ??= [];
    return state.tmp_at_stack;
}

// C ref: display.c tether_glyph() (1126-1133). A tethered missile leaves a
// beam glyph pointing from its current square back toward the hero. This is a
// pure presentation lookup; the caller's DISP_TETHER frame owns its erasure.
export function tether_glyph(x, y, state = game) {
    return zapdir_to_glyph(
        sgn(state.u?.ux - x), sgn(state.u?.uy - y), 2, state,
    );
}

export async function tmp_at(x, y, state = game) {
    const stack = tmpAtStack(state);

    switch (x) {
    case DISP_BEAM:
    case DISP_ALL:
    case DISP_TETHER:
    case DISP_FLASH:
    case DISP_ALWAYS:
        // C allocates a nested frame when one is already open and pushes it
        // onto the front of the tglyph chain; index 0 is the open frame.
        push_front(stack, { saved: [], style: x, glyph: y });
        await flush_screen(0); /* flush buffered glyphs */
        return;

    case DISP_FREEMEM: /* in case game ends with tmp_at() in progress */
        stack.length = 0;
        return;

    default:
        break;
    }

    if (!stack.length) {
        // C's panic("tmp_at: tglyph not initialized").
        throw new Error('tmp_at: tglyph not initialized');
    }
    const tglyph = stack[0];
    let suppress_show = false;

    switch (x) {
    case DISP_CHANGE:
        tglyph.glyph = y;
        break;

    case DISP_END:
        if (tglyph.style === DISP_BEAM || tglyph.style === DISP_ALL) {
            /* Erase (reset) from source to end */
            // Each newsym() can raise a mention_map notice, which C prints
            // there, before the next square (js/rng.js, "Queued output").
            for (const spot of tglyph.saved) await newsym_async(spot.x, spot.y);
        } else if (tglyph.style === DISP_TETHER) {
            if (y === BACKTRACK && tglyph.saved.length > 1) {
                // display.c:1247-1258. Retrace the tether one square at a
                // time, repainting the glyph behind the missile before the
                // final cleanup erases the saved path.
                // f08b2abe tracks shown_on_map[] so that squares the hero
                // cannot see are neither drawn nor erased.
                for (let i = tglyph.saved.length - 1; i > 0; i--) {
                    const current = tglyph.saved[i];
                    const previous = tglyph.saved[i - 1];
                    if (current.shown_on_map) {
                        await newsym_async(current.x, current.y);
                        current.shown_on_map = false;
                    }
                    if (cansee(previous.x, previous.y, state)) {
                        previous.shown_on_map = true;
                        await printQueued(show_glyph_cell(
                            previous.x, previous.y, tglyph.glyph,
                        ));
                        await flush_screen(0);
                        await nh_delay_output(state);
                    }
                }
                tglyph.saved.length = 1;
            }
            for (const spot of tglyph.saved)
                if (spot.shown_on_map) await newsym_async(spot.x, spot.y);
        } else { /* DISP_FLASH or DISP_ALWAYS */
            if (tglyph.saved.length) /* been called at least once */
                await newsym_async(tglyph.saved[0].x, tglyph.saved[0].y);
        }
        stack.shift();
        break;

    default: /* do it */
        if (!isok(x, y)) break;
        if (tglyph.style === DISP_BEAM || tglyph.style === DISP_ALL) {
            if (tglyph.style !== DISP_ALL && !cansee(x, y, state)) break;
            if (tglyph.saved.length >= TMP_AT_MAX_GLYPHS)
                break; /* too many locations */
            /* save pos for later erasing */
            tglyph.saved.push({ x, y });
        } else if (tglyph.style === DISP_TETHER) {
            if (tglyph.saved.length >= TMP_AT_MAX_GLYPHS)
                break; /* too many locations */
            if (tglyph.saved.length) {
                const prev = tglyph.saved[tglyph.saved.length - 1];
                prev.shown_on_map = cansee(prev.x, prev.y, state);
                if (prev.shown_on_map) {
                    await printQueued(show_glyph_cell(
                        prev.x, prev.y, tether_glyph(prev.x, prev.y, state),
                    ));
                } else {
                    suppress_show = true;
                }
            }
            /* save pos for later use or erasure */
            const shown_on_map = cansee(x, y, state);
            if (!shown_on_map) suppress_show = true;
            tglyph.saved.push({ x, y, shown_on_map });
        } else { /* DISP_FLASH/ALWAYS */
            if (tglyph.saved.length) {
                /* not first call, so reset previous pos */
                await newsym_async(tglyph.saved[0].x, tglyph.saved[0].y);
                tglyph.saved.length = 0; /* display is presently up to date */
            }
            if (!cansee(x, y, state) && tglyph.style !== DISP_ALWAYS) break;
            tglyph.saved.push({ x, y });
        }

        if (!suppress_show)
            await printQueued(show_glyph_cell(x, y, tglyph.glyph)); /* show it */
        await flush_screen(0);               /* make sure it shows up */
        break;
    }
}

// ── Status lines ──
const TTY_STATUS_WIDTH = COLNO - 1;
const STATUS_HP_BAR_WIDTH = 30;

export function get_strength_str(strength) {
    const value = Math.trunc(strength ?? 0);
    if (value <= 18) return `${value}`;
    if (value > STR18(100)) return `${value - 100}`;
    if (value < STR18(100)) {
        return `18/${String(value - 18).padStart(2, '0')}`;
    }
    return '18/**';
}

// C ref: botl.c weapon_status().
export function weapon_status(state = game) {
    const u = state.u;
    const weapon = state.uwep;
    if (!weapon) {
        if (state.uarmg) return 'Empty-hnd';
        const species = state.mons?.[u?.umonnum] ?? state.youmonst?.data;
        return species && (species.mflags1 & M1_HUMANOID)
            ? 'Bare-hnds' : 'No-weapon';
    }
    if (u?.twoweap) {
        const lance = weapon_type(weapon, state) === P_LANCE
            || weapon_type(state.uswapwep, state) === P_LANCE;
        return u.usteed && lance ? 'Dual+joust' : 'Dual-weps';
    }

    const skill = weapon_type(weapon, state);
    let description;
    if (u?.usteed && skill === P_LANCE) description = 'joust';
    else if (weapon.otyp === AKLYS) description = 'aklys';
    else if (weapon.oclass === WEAPON_CLASS
             && skill >= P_SHORT_SWORD && skill <= P_SABER) {
        description = 'sword';
    } else {
        switch (skill) {
        case P_QUARTERSTAFF: description = 'staff'; break;
        case P_MORNING_STAR: description = 'mrng-star'; break;
        case P_POLEARMS: description = 'pole'; break;
        case P_UNICORN_HORN: description = 'unihorn'; break;
        default:
            description = weapon_descr(weapon, state);
            if (lcase(description) === 'food'
                && weapon.otyp === CREAM_PIE) description = 'pie';
            break;
        }
    }

    description = upstart(description);
    let result = '';
    if ((weapon.oclass === WEAPON_CLASS || is_weptool(weapon, state))
        && bimanual(weapon, state)
        && !description.startsWith('2')
        && !lcase(description).startsWith('two')) result = '2H-';
    result += description;
    return result.replaceAll(' ', '-');
}

function _helmetSimpleName(helmet) {
    return [ELVEN_LEATHER_HELM, FEDORA, CORNUTHAUM, DUNCE_CAP]
        .includes(helmet.otyp) ? 'hat' : 'helm';
}

// C ref: botl.c armor_status().
export function armor_status(state = game) {
    const slots = [
        state.uarmg,
        state.uarmc,
        state.uarm,
        state.uarmu,
        state.uarmh,
        state.uarmf,
        state.uarms,
    ];
    const count = slots.filter(Boolean).length;
    let result;
    if (count === 0) {
        result = 'naked';
    } else if (count === 1) {
        result = state.uarmg ? 'gloves'
            : state.uarmc ? 'cloak'
                : state.uarm ? 'suit'
                    : state.uarmu ? 'shirt'
                        : state.uarmh ? _helmetSimpleName(state.uarmh)
                            : state.uarmf ? 'boots' : 'shield';
    } else {
        result = [
            state.uarmg && 'G',
            state.uarmc && 'C',
            state.uarm && 'A',
            state.uarmu && 'U',
            state.uarmh && 'H',
            state.uarmf && 'B',
            state.uarms && 'S',
        ].filter(Boolean).join('');
    }

    if (state.uright?.otyp === RIN_PROTECTION
        || state.uleft?.otyp === RIN_PROTECTION
        || state.uamul?.otyp === AMULET_OF_GUARDING
        || state.uarmc?.otyp === CLOAK_OF_PROTECTION
        || state.uarmh?.oartifact === ART_MITRE_OF_HOLINESS
        || state.uwep?.oartifact === ART_TSURUGI_OF_MURAMASA) result += '+';
    return upstart(result);
}

export const TERRAIN_DESCRIPTIONS = Object.freeze([
    'Stone', 'Wall', 'Wall', 'Wall', 'Wall', 'Wall', 'Wall', 'Wall',
    'Wall', 'Wall', 'Wall', 'Wall', 'Portcullis', 'Tree', 'Wall',
    'Stone', 'Pool', 'Moat', 'Water', '(gap)', 'Lava', 'LavaWall',
    'Bars', 'Doorway', 'Corridor', 'Room', 'Stairs', 'Ladder', 'Fountain',
    'Throne', 'Sink', 'Grave', 'Altar', 'Ice', 'Bridge', 'Air', 'Cloud',
    '', 'Wall', 'Floor', 'Ground', 'Open-door', 'Shut-door', 'Swamp',
    'Submerged', 'Sea', 'WaterWall',
]);

// C ref: hack.c classify_terrain(). The pseudo-types 39..46 are indices in
// botl.c terrain_descr[], not map terrain values.
export function classify_terrain(state = game) {
    const u = state.u;
    const loc = state.level?.at(u?.ux, u?.uy);
    let typ = lastseentyp_grid(state)[u?.ux]?.[u?.uy] ?? loc?.typ ?? STONE;

    if (u?.uinwater) {
        typ = 44; // xSUBMERGED
    } else {
        switch (typ) {
        case STONE:
            if (state.level?.flags?.arboreal) typ = TREE;
            break;
        case CORR:
        case ROOM:
            typ = sameLevel(u?.uz, state.earth_level) ? 40 : 39;
            break;
        case DOOR: {
            const mask = loc?.flags ?? 0;
            if (mask & D_ISOPEN) typ = 41;
            else if (mask & (D_CLOSED | D_LOCKED | D_TRAPPED)) typ = 42;
            break;
        }
        case DRAWBRIDGE_UP: {
            const under = drawbridgeMask(loc ?? {}) & DB_UNDER;
            typ = under === DB_ICE ? ICE
                : under === DB_LAVA ? LAVAPOOL
                    : under === DB_MOAT ? MOAT : STONE;
            if (typ === STONE || typ === ROOM) typ = 40;
            break;
        }
        case MOAT:
            if (sameLevel(u?.uz, state.medusa_level)) typ = 45;
            else if (sameLevel(u?.uz, state.juiblex_level)) typ = 43;
            break;
        case WATER:
            if (!sameLevel(u?.uz, state.water_level)) typ = 46;
            break;
        default:
            break;
        }
    }

    state.iflags ??= {};
    if (typ !== state.iflags.terrain_typ) {
        state.iflags.terrain_typ = typ;
        if (state.flags?.terrainstatus && !state.context?.run) {
            state.disp ??= {};
            state.disp.botl = true;
        }
    }
    return typ;
}

// C ref: botl.c bot_via_windowport() (1261-1273). The status reads the
// cached iflags.terrain_typ and classifies afresh only for MAX_TYPE, which a
// level arrival requests. blstats[][BL_TERRAIN] keeps its text until a_int
// differs from that index. Neither iflags nor blstats is saved: a restored
// game starts with the static zeros, so terrain_typ 0 (STONE) matches a_int 0
// and the field stays blank until the hero steps onto a different terrain
// type and switch_terrain() reclassifies it. C keeps two alternating blstats
// copies; their texts can differ only when terrain_typ returns to 0 before
// both copies were refreshed, so one cache serves here.
// C's gb.blstats[2][BL_TERRAIN]: bot() fills the bank that
// gn.now_or_before_idx selects, and each bank keeps the a_int and text it
// last stored. Both start zeroed (STONE, ""), so a restored game whose
// terrain_typ stays STONE shows no terrain until a bank has held another
// type.
function _terrainStatusBank(state = game) {
    state.bl_terrain ??= [{ a_int: STONE, val: '' }, { a_int: STONE, val: '' }];
    return state.bl_terrain[state.gb?.now_or_before_idx ?? 0];
}

function _terrainStatus(state = game) {
    state.iflags ??= {};
    // botl.c:1262. A new game's level arrival sets MAX_TYPE; a restored
    // process keeps the zero it started with (js/restore.js).
    if (state.iflags.terrain_typ === MAX_TYPE)
        classify_terrain(state);
    const typ = state.iflags.terrain_typ;
    const cache = _terrainStatusBank(state);
    if (cache.a_int !== typ) {
        cache.val = TERRAIN_DESCRIPTIONS[typ] ?? '';
        cache.a_int = typ;
    }
    return cache.val;
}

function _optionalStatusEntries() {
    const fields = [];
    if (game.flags?.weaponstatus) {
        fields.push({ field: 'weapon', text: weapon_status(game) });
    }
    if (game.flags?.armorstatus) {
        fields.push({ field: 'armor', text: armor_status(game) });
    }
    if (game.flags?.terrainstatus) {
        // The tty draws the text it was last sent (_deliverStatusTerrain()).
        const text = _terrainStatus(game);
        fields.push({ field: 'terrain', text: game._statusTerrainShown ?? text });
    } else {
        // botl.c:1270-1272: clear the text and mark "none of the above".
        Object.assign(_terrainStatusBank(game), { a_int: MAX_TYPE, val: '' });
    }
    return fields;
}

function _optionalStatusFields() {
    const fields = _optionalStatusEntries();
    return fields.length ? ` ${fields.map(({ text }) => text).join(' ')}` : '';
}

// C ref: botl.c bot_via_windowport() lines 991-1006. When Upolyd the title
// part is pmname(&mons[u.umonnum], Ugender) with each word capitalized;
// otherwise it is rank().
function _statusRoleText() {
    const u = game.u;
    if (u && Upolyd(u)) {
        const species = game.mons?.[u.umonnum];
        if (species) return pmname(species, Ugender(game));
    }
    return rankOf(game.urole, game.u?.ulevel ?? 1, game.flags?.female)
        || game.urole?.rank?.m || game.urole?.name?.m || 'Adventurer';
}

function _statusPlayerName() {
    // C ref: botl.c bot_via_windowport(). Capitalize only the initial ASCII
    // byte, then truncate only when the complete title exceeds 30 bytes.
    const rawName = game.plname || 'Hero';
    const role = _statusRoleText();
    const nameBytes = textBytes(rawName);
    const roleBytes = textBytes(role);
    if (nameBytes[0] >= 0x61 && nameBytes[0] <= 0x7A) {
        nameBytes[0] -= 0x20;
    }
    if (nameBytes.length + 5 + roleBytes.length > 30) {
        nameBytes.length = Math.min(
            nameBytes.length,
            Math.max(30 - 5 - roleBytes.length, BOTL_NSIZ),
        );
    }
    // The title holds the name's bytes as botl.c stores them, one character
    // a byte. wintty.c tty_putstatusfield() advances once per byte, and the
    // recorder's capture rule decides which of them reach a cell where the
    // row is printed (_statusCellSkipped()).
    return bytesText(nameBytes);
}

function _statusTitle() {
    const u = game.u;
    if (!u) return '';
    const name = _statusPlayerName();
    let role = _statusRoleText();
    // C ref: botl.c lines 1002-1006. When polymorphed, capitalize each word
    // of the monster name so the title reads "Name the Gnome" not "Name the
    // gnome".
    if (Upolyd(u)) {
        role = role.replace(/(?:^|\s)\S/g, (ch) => ucase(ch));
    }
    return `${name} the ${role}`;
}

function _statusHitpointBarTitle() {
    let bar = _statusTitle()
        .slice(0, STATUS_HP_BAR_WIDTH)
        .padEnd(STATUS_HP_BAR_WIDTH);
    // C ref: wintty.c:4539 asks critically_low_hp(TRUE) before dashing the
    // unfilled half of the bar.
    if (critically_low_hp(true)) bar = repad_with_dashes(bar);
    return bar;
}

// C ref: botl.c repad_with_dashes() (2167-2178). Working back from the end
// of the space-padded bar, replace the second space of each pair with a
// dash, and stop at the first pair that is not two spaces.
export function repad_with_dashes(inoutbuf) {
    const chars = [...inoutbuf];
    let p = chars.length;
    while (p >= 2 && chars[p - 1] === ' ' && chars[p - 2] === ' ') {
        chars[p - 1] = '-';
        p -= 2;
    }
    return chars.join('');
}

function _statusAlignment(u = game.u) {
    return u?.ualign?.type === 0
        ? 'Neutral' : u?.ualign?.type > 0 ? 'Lawful' : 'Chaotic';
}

// botl.c reads eat.c's hu_stat[] and stores the bare word in the status
// field; the eight-column padding belongs to the table, not to the field.
//
// Read per call rather than mapped into a module-scope table: js/eat.js now
// imports what the #eat command needs, and those imports reach this file, so a
// module-scope read of hu_stat[] would run while js/eat.js is still
// initializing and throw. Returns undefined for an index outside the table, as
// indexing it would.
function hungerStatusField(uhs) {
    const entry = hu_stat[uhs];
    return entry === undefined ? undefined : mungspaces(entry);
}

// C ref: botl.c enc_stat[], indexed by near_capacity(). insight.c reads it too.
export const enc_stat = Object.freeze([
    '', 'Burdened', 'Stressed',
    'Strained', 'Overtaxed', 'Overloaded',
]);
const ENC_STAT_FORMS = Object.freeze([
    enc_stat,
    Object.freeze(['', 'Burden', 'Stress', 'Strain', 'Overtax', 'Overload']),
    Object.freeze(['', 'Brd', 'Strs', 'Strn', 'Ovtx', 'Ovld']),
]);


// C ref: display.h canseeself(), senseself(), and canspotself() (164-176).
// newsym() must map the hero's square underneath an invisible hero when no
// source lets the hero perceive that square; display_self() is only legal in
// the canspotself() arm.
function heroCanSpotSelf(state) {
    const hero = state.u;
    // C Invisible is Invis && !See_invisible, not the raw invisibility.
    const invisible = Invis(hero)
        && !See_invisible(hero);
    const canSeeSelf = Blind(hero)
        || hero?.uswallow
        || (!invisible && !hero?.uundetected);
    const unblindTelepathy = Boolean(ETelepat(hero));
    const detectsMonsters = Detect_monsters(hero);
    return Boolean(canSeeSelf || unblindTelepathy || detectsMonsters);
}

function _hungerStatus(u) {
    if ((u.uhs ?? NOT_HUNGRY) === NOT_HUNGRY) return '';
    const hunger = hungerStatusField(u.uhs);
    return hunger ? ` ${hunger}` : '';
}

// C refs: botl.c enc_stat[] and wintty.c shrink_enc(). Keeping the lookup
// separate makes all source vocabulary rows independently testable.
export function tty_capacity_status(capacity, shrinkLevel) {
    return ENC_STAT_FORMS[shrinkLevel]?.[capacity] ?? '';
}

function _capacityStatus(capacity, shrinkLevel = 0) {
    return tty_capacity_status(capacity, shrinkLevel);
}

const STATUS_CONDITION_SPECS = Object.freeze([
    { option: 'barehanded', rank: 20, enabled: false,
        forms: ['Bare', 'Bar', 'Bh'] },
    { option: 'blind', rank: 10, enabled: true,
        forms: ['Blind', 'Blnd', 'Bl'] },
    { option: 'busy', rank: 20, enabled: false,
        forms: ['Busy', 'Bsy', 'By'] },
    { option: 'conf', rank: 10, enabled: true,
        forms: ['Conf', 'Cnf', 'Cf'] },
    { option: 'deaf', rank: 10, enabled: true,
        forms: ['Deaf', 'Def', 'Df'] },
    { option: 'fly', rank: 10, enabled: true,
        forms: ['Fly', 'Fly', 'Fl'] },
    { option: 'foodpois', rank: 6, enabled: true,
        forms: ['FoodPois', 'Fpois', 'Poi'] },
    { option: 'glowhands', rank: 20, enabled: false,
        forms: ['Glow', 'Glo', 'Gl'] },
    { option: 'grab', rank: 2, enabled: true,
        forms: ['Grab', 'Grb', 'Gr'] },
    { option: 'hallucinat', rank: 10, enabled: true,
        forms: ['Hallu', 'Hal', 'Hl'] },
    { option: 'held', rank: 20, enabled: false,
        forms: ['Held', 'Hld', 'Hd'] },
    { option: 'holding', rank: 20, enabled: false,
        forms: ['UHold', 'UHld', 'UHd'] },
    { option: 'ice', rank: 20, enabled: false,
        forms: ['Icy', 'Icy', 'Ic'] },
    { option: 'lava', rank: 8, enabled: true,
        forms: ['InLava', 'Lav', 'La'] },
    { option: 'levitate', rank: 10, enabled: true,
        forms: ['Lev', 'Lev', 'Lv'] },
    { option: 'paralyzed', rank: 20, enabled: false,
        forms: ['Parlyz', 'Para', 'Par'] },
    { option: 'ride', rank: 10, enabled: true,
        forms: ['Ride', 'Rid', 'Rd'] },
    { option: 'sleep', rank: 20, enabled: false,
        forms: ['Zzz', 'Zzz', 'Zz'] },
    { option: 'slime', rank: 6, enabled: true,
        forms: ['Slime', 'Slim', 'Slm'] },
    { option: 'slip', rank: 20, enabled: false,
        forms: ['Slip', 'Slp', 'Sl'] },
    { option: 'stone', rank: 6, enabled: true,
        forms: ['Stone', 'Ston', 'Sto'] },
    { option: 'strngl', rank: 4, enabled: true,
        forms: ['Strngl', 'Stngl', 'Str'] },
    { option: 'stun', rank: 10, enabled: true,
        forms: ['Stun', 'Stun', 'St'] },
    { option: 'submerged', rank: 15, enabled: false,
        forms: ['Submrg', 'Subm', 'Sm'] },
    { option: 'termill', rank: 6, enabled: true,
        forms: ['TermIll', 'Ill', 'Ill'] },
    { option: 'tethered', rank: 20, enabled: false,
        forms: ['Teth', 'Tth', 'Te'] },
    { option: 'trap', rank: 20, enabled: false,
        forms: ['Trap', 'Trp', 'Tr'] },
    { option: 'unconscious', rank: 20, enabled: false,
        forms: ['Out', 'Out', 'KO'] },
    { option: 'woundedlegs', rank: 20, enabled: false,
        forms: ['WLegs', 'Leg', 'Lg'] },
]);

// C botl.c:923 compares message/reason pointers. Keep the identity of the
// named mutable buffers, including uhitm.c:104's pointer after "m_id:".
// JS already stores that buffer and visible suffix separately (end.js).
export function status_condition_cache_keys(state) {
    const message = state.nomovemsg == null || state.nomovemsg === 0
        ? null : state.nomovemsg;
    const reason = state.multi_reason == null || state.multi_reason === 0
        ? null : state.multi_reason;
    let messageKey = message === null ? null : `literal:${message}`;
    let reasonKey = reason === null ? null : `literal:${reason}`;
    const colon = state.multireasonbuf?.indexOf(':') ?? -1;
    if (reason !== null && colon > 0
        && state.multireasonbuf.slice(colon + 1) === reason)
        reasonKey = `multireasonbuf:${colon + 1}`;
    if (message !== null) {
        if (state.eatmbuf != null && message === state.eatmbuf)
            messageKey = 'eatmbuf';
        else if (reason === 'disrobing'
            && message.startsWith('You finish taking off your '))
            messageKey = 'offdelaybuf';
        else if (reason === 'digesting something')
            messageKey = 'engulf_msgbuf';
    }
    return { messageKey, reasonKey };
}

// C botl.c:923-951,1210-1235. Static C cache and condtests[].test live in
// this game's gb so separate games cannot share classification or flags.
// The cache survives multi>=0; only the four test flags clear on recovery.
export function botl_incapacitated_conditions(state = game, u = state.u) {
    const cache = state.gb.incapacitated_conditions ??= {
        messageKey: null, reasonKey: null,
        available: [false, false], result: [false, false],
        tests: { unconscious: false, paralyzed: false, sleep: false, busy: false },
    };
    const enabled = state.iflags?.status_conditions ?? {};
    if ((state.multi ?? 0) < 0) {
        const { messageKey, reasonKey } = status_condition_cache_keys(state);
        const clear = messageKey === null && reasonKey === null;
        const refresh = !clear && (messageKey !== cache.messageKey
            || reasonKey !== cache.reasonKey);
        if (clear || refresh) {
            cache.messageKey = messageKey;
            cache.reasonKey = reasonKey;
            cache.available.fill(false);
            cache.result.fill(false);
        }
        if (enabled.unconscious && cache.messageKey !== null
            && !cache.available[0]) {
            cache.result[0] = !u.usleep && unconscious(state);
            cache.available[0] = true;
        }
        if (enabled.paralyzed && cache.reasonKey !== null
            && !cache.available[1]) {
            cache.result[1] = state.multi_reason.startsWith('paralyzed')
                || state.multi_reason.startsWith('frozen');
            cache.available[1] = true;
        }
        // C retains earlier test flags during negative multi and consults
        // cached results even if the corresponding option was disabled.
        if (cache.available[0] && cache.result[0])
            cache.tests.unconscious = true;
        else if (cache.available[1] && cache.result[1])
            cache.tests.paralyzed = true;
        else if (enabled.sleep && u.usleep)
            cache.tests.sleep = true;
        else if (enabled.busy)
            cache.tests.busy = true;
    } else {
        for (const option of Object.keys(cache.tests)) cache.tests[option] = false;
    }
    return cache.tests;
}

// C botl.c condopt(), setting branch. options.js owns initialization of
// enabled defaults; this setter also clears a potentially lingering test.
export function condopt(target, canonical, negated) {
    target.iflags.status_conditions[canonical] = !negated;
    const tests = target.gb?.incapacitated_conditions?.tests;
    if (tests && Object.hasOwn(tests, canonical)) tests[canonical] = false;
}

export function statusConditionActive(option, u) {
    switch (option) {
    case 'busy':
    case 'paralyzed':
    case 'sleep':
    case 'unconscious': return botl_incapacitated_conditions(game, u)[option];
    case 'barehanded': return !game.uarmg && !game.uwep;
    case 'blind': return Blind(u);
    case 'conf': return Boolean(Confusion(u));
    case 'deaf': return Deaf(u);
    // youprop.h:253's Flying counts a flying steed as carrying the hero, and
    // botl.c:1194 reads the whole macro. js/youprop.js Flying() ports it,
    // steed term included, for every caller.
    case 'fly':
        return Flying(u);
    case 'foodpois':
        return Boolean(Sick(u))
            && Boolean((u.usick_type ?? 0) & SICK_VOMITABLE);
    // botl.c:1195 reads the remaining confuse-monster hand charges.
    case 'glowhands': return Boolean(u.umconf);
    // botl.c:1164-1188 treats these as one mutually exclusive family.
    // Swallowing precedes sticky polymorph; a disabled Grab falls back to
    // Held even for an eel, when that optional condition is enabled.
    case 'grab':
    case 'held':
    case 'holding': {
        if (!u.ustuck) return false;
        if (u.uswallow) return option === 'held';
        if (Upolyd(u) && sticks(game.youmonst.data))
            return option === 'holding';
        const grab = (game.iflags?.status_conditions?.grab ?? true)
            && u.ustuck.data.mlet === S_EEL;
        return option === (grab ? 'grab' : 'held');
    }
    case 'hallucinat':
        return Boolean(HHallucination(u))
            && !Halluc_resistance(u);
    case 'ice':
        return game.level?.at(u.ux, u.uy)?.typ === ICE;
    // botl.c:1154-1163: enabled specific conditions suppress generic Trap.
    // The canonical option is lava; retain the historical predicate alias.
    case 'inlava':
    case 'lava':
    case 'tethered':
    case 'trap': {
        if (!u?.utrap) return false;
        const configured = game.iflags?.status_conditions ?? {};
        const lava = (configured.lava ?? true) && u.utraptype === TT_LAVA;
        const tethered = (configured.tethered ?? false)
            && u.utraptype === TT_BURIEDBALL;
        const selected = lava ? 'lava' : tethered ? 'tethered' : 'trap';
        return (option === 'inlava' ? 'lava' : option) === selected;
    }
    case 'levitate': return Levitation(u);
    case 'ride': return Boolean(u.usteed);
    case 'slime': return Boolean(Slimed(u));
    // botl.c:1207 and youprop.h:112 use intrinsic Glib only.
    case 'slip': return Boolean(Glib(u));
    case 'stone': return Boolean(Stoned(u));
    case 'strngl': return Boolean(Strangled(u));
    case 'stun': return Boolean(Stunned(u));
    // botl.c:1203 uses Underwater, defined as u.uinwater in youprop.h.
    case 'submerged': return Boolean(u.uinwater);
    case 'termill':
        return Boolean(Sick(u))
            && Boolean((u.usick_type ?? 0) & SICK_NONVOMITABLE);
    // botl.c:1208 and youprop.h:138 include both timeout and side bits,
    // including a ridden steed's wounds stored in the same hero property.
    case 'woundedlegs': return Wounded_legs(u);
    default: return false;
    }
}

// C ref: botl.c condtests[], conditions[], and cond_cmp(). Encumbrance remains
// absent at the new-game boundary because u_init_carry_attr_boost() guarantees
// that the initial inventory is within capacity.
//
// game._statusDeliveredConditions is blstats[][BL_CONDITION] as bot() last
// delivered it to wintty.c (tty_condition_bits): the options bot() found
// active. botl.c stat_update_time() delivers BL_TIME alone, so while
// _stat_update_time() re-fits the row (game._statusTimeOnlyRefit) the
// conditions come from that delivery, not from the hero's current state.
function _statusConditionEntries(u, shrinkLevel = 0) {
    const delivered = game._statusTimeOnlyRefit
        ? game._statusDeliveredConditions : null;
    if (!delivered) botl_incapacitated_conditions(game, u);
    const configured = game.iflags?.status_conditions ?? {};
    return STATUS_CONDITION_SPECS
        .filter((spec) => (configured[spec.option] ?? spec.enabled)
            && (delivered ? delivered.has(spec.option)
                : statusConditionActive(spec.option, u)))
        .sort((left, right) => left.rank - right.rank
            || strcmpi(left.option, right.option))
        .map((spec) => ({
            option: spec.option,
            text: spec.forms[shrinkLevel],
        }));
}

function _statusConditions(u, shrinkLevel = 0) {
    const conditions = _statusConditionEntries(u, shrinkLevel);
    return conditions.length
        ? ` ${conditions.map(({ text }) => text).join(' ')}` : '';
}

// C ref: botl.c describe_level() with dflgs=0 (status line, no branch name).
// Knox shows the dungeon name, quest shows "Home N", endgame shows the plane
// name, and the default shows "Dlvl:N" or "Tutorial:N".
// wintty.c shrink_dlvl() replaces text before the colon with "Dl"; quest,
// Knox, and endgame descriptions have no colon and are never shrunk.
function _statusLevelDescription(u, short = false) {
    if (Is_knox_level(u.uz))
        return dungeon_at(u.uz.dnum, game).dname;
    if (In_quest(u.uz))
        return `Home ${dunlev(u.uz)}`;
    if (In_endgame(u.uz)) {
        const d = depth(u.uz);
        if (d === -5) return 'Astral Plane';
        const planes = { [-4]: 'Water', [-3]: 'Fire', [-2]: 'Air', [-1]: 'Earth' };
        return planes[d] ?? `unknown plane #${d}`;
    }
    const tutorial = Number.isInteger(game.tutorial_dnum)
        && u.uz?.dnum === game.tutorial_dnum;
    const label = short ? 'Dl' : tutorial ? 'Tutorial' : 'Dlvl';
    return `${label}:${depth(u.uz)}`;
}

// The level description the tty shows. wintty.c shrink_dlvl(1) rewrites
// status_vals[BL_LEVELDESC] as "Dl" plus the text from its colon, and the
// next make_things_fit() undoes it with shrink_dlvl(0), which writes "Dlvl"
// whatever label the core sent ("Tutorial:1" comes back as "Dlvl:1"). The
// tty keeps that text until the core sends BL_LEVELDESC again
// (_deliverStatusLevel()); game._statusDlvlRewritten marks it.
function _statusLevelShown(u, short = false) {
    const text = _statusLevelDescription(u, short);
    const colon = text.indexOf(':');
    return !short && game._statusDlvlRewritten && colon >= 0
        ? `Dlvl${text.slice(colon)}` : text;
}

// C ref: botl.c describe_level() (441-477). dflgs bit 1 appends the
// trailing space used by status fields; bit 2 expands an ordinary dungeon
// level to the source's livelog form and appends its branch name. The result
// is returned instead of written to a caller-owned buffer.
export function describe_level(dflgs = 0, state = game) {
    const level = state.u?.uz;
    const addSpace = Boolean(dflgs & 1);
    let addBranch = Boolean(dflgs & 2);
    let result;
    const dungeon = dungeon_at(level?.dnum, state);
    const isKnox = Boolean(state.knox_level
        && level?.dnum === state.knox_level.dnum
        && level?.dlevel === state.knox_level.dlevel);
    const isQuest = Boolean(level
        && level.dnum === state.quest_dnum);
    const isEndgame = Boolean(level && state.astral_level
        && level.dnum === state.astral_level.dnum);

    if (isKnox) {
        result = dungeon?.dname ?? '';
        addBranch = false;
    } else if (isQuest) {
        result = `Home ${dunlev(level)}`;
    } else if (isEndgame) {
        result = endgamelevelname(depth(level, state));
        if (!addBranch)
            result = result.replace('Plane of ', '');
        addBranch = false;
    } else {
        result = !addBranch
            ? `${Number.isInteger(state.tutorial_dnum)
                && level?.dnum === state.tutorial_dnum
                ? 'Tutorial' : 'Dlvl'}:${String(depth(level, state)).padEnd(2, ' ')}`
            : `level ${depth(level, state)}`;
    }
    if (addBranch) {
        // phase2/extensions/API.md, "Branch name in game text".
        result += `, ${(level?.dnum === state.sokoban_dnum && extension_branch_definition(state)
            ?.displayName) || (dungeon?.dname ?? '')}`;
        // hacklib.c strsubst() replaces only the first matching prefix.
        result = result.replace('The ', 'the ');
    }
    return addSpace ? `${result} ` : result;
}

// C ref: botl.c do_statusline2() (140-142) and bot_via_windowport() (1036-1037)
// -- the same guard written twice, once for the string the two-line status
// draws and once for the BL_HP value the field-based status stores. A hero's
// hit points go below zero for exactly as long as it takes hack.c losehp() to
// reach end.c done(), and every status drawn in that window, including the one
// urgent_pline("You die...") flushes, shows zero rather than the debt.
//
// Retain the raw value here for comparisons and percentage highlights;
// botl_vital applies the display cap when measuring and rendering status.
//
// C ref: botl.c bot_via_windowport() line 1037: `i = Upolyd ? u.mh : u.uhp`.
// When polymorphed the hero's monster-form HP are shown instead of the base HP.
function _statusHitPoints(u) {
    const hp = (u && Upolyd(u)) ? (u.mh ?? 0) : (u?.uhp ?? 0);
    return hp < 0 ? 0 : hp;
}

// C ref: botl.c bot_via_windowport() line 1042: `i = Upolyd ? u.mhmax : u.uhpmax`.
function _statusMaxHitPoints(u) {
    return (u && Upolyd(u)) ? (u.mhmax ?? 0) : (u?.uhpmax ?? 0);
}

// C ref: wintty.c twolineorder[] and threelineorder[] place BL_XP, BL_EXP
// and BL_HD in that order after BL_AC. tty_status_update() ignores a field
// that status_initialize() last disabled, and render_status() draws only the
// enabled ones, so the choice between Xp and HD follows the tty's enabled set
// (gb.status_hilite_enabled), not the current Upolyd. polyself.c set_uasmon()
// reassesses that set whenever the hero's form changes, but nhlua.c
// nhl_gamestate() restores u.umonnum on leaving the tutorial without calling
// it: a hero who polymorphed in the tutorial keeps BL_HD enabled, and the tty
// keeps the HD value it was last sent (see _deliverStatusHD()).
function _experienceStatusFields(u) {
    const fields = [];
    const enabled = (key) => _statusFieldEnabled(
        STATUS_FIELDS.find(row => row.key === key), game);
    if (enabled('experience-level')) {
        fields.push(_statusField(`Xp:${u?.ulevel || 1}`,
            _fieldOwner('experience-level')));
    }
    if (enabled('experience')) {
        fields.push(
            _statusField('/'),
            _statusField(`${u?.uexp || 0}`, _fieldOwner('experience')),
        );
    }
    if (enabled('hd')) {
        // C ref: botl.c line 1086 and initblstats[] BL_HD entry " HD:%s".
        if (fields.length) fields.push(_statusField(' '));
        fields.push(_statusField(`HD:${_statusHDValue(u)}`,
            _fieldOwner('hd')));
    }
    return fields;
}

function _statusExperienceOrHD(u) {
    return _experienceStatusFields(u).map(({ text }) => text).join('');
}

// C ref: botl.c bot_via_windowport() line 1086 sets BL_HD to
// mons[u.umonnum].mlevel while Upolyd. game._statusHDShown is the
// status_vals[BL_HD] string the tty keeps; _deliverStatusHD() sets it.
function _statusHDValue(u) {
    return game._statusHDShown
        ?? ((u && Upolyd(u)) ? (game.mons?.[u.umonnum]?.mlevel ?? 0) : 0);
}

// C ref: botl.c bot_via_windowport() BL_GOLD (1050-1072). Clamp the
// displayed amount, retaining the raw nonnegative count for highlight changes.
// Both layout measurement and field rendering must use the displayed value.
export function botl_gold(money) {
    const raw = Math.max(0, money);
    return { value: Math.min(raw, 999999), compareValue: raw };
}

// C ref: botl.c bot_via_windowport() BL_HP/BL_HPMAX (1033-1045) and
// BL_ENE/BL_ENEMAX (1075-1080). All four fields cap only their displayed
// value; percentage() and change highlights retain the uncapped value.
export function botl_vital(raw) {
    return { value: Math.min(raw, 9999), compareValue: raw };
}

function _statusVitals(u) {
    return `${_statusGoldSymbol()}:${botl_gold(money_cnt(game.invent)).value} HP:${botl_vital(_statusHitPoints(u)).value}(${botl_vital(_statusMaxHitPoints(u)).value}) Pw:${botl_vital(u.uen ?? 0).value}(${botl_vital(u.uenmax ?? 0).value}) AC:${u.uac ?? 10} ${_statusExperienceOrHD(u)}`;
}

// C ref: botl.c bot_via_windowport()'s BL_GOLD value.  check_gold_symbol()
// marks symbols that cannot be used as a status prefix; otherwise encglyph()
// encodes GOLD_PIECE and wintty.c tty_status_update()'s decode_mixed() turns
// it back into the gs.showsyms[] byte of its symbol index, never a UTF-8
// sequence. The concrete object shares its class slot, so this does not
// require the full object catalog during early status-layout tests.
// tty_putstatusfield() prints that byte through putchar(); a byte
// nomux_putch() ignores leaves its cell blank where the row is printed
// (_statusCellSkipped()).
// The tty shows the prefix it was last sent (see _deliverStatusGold()).
function _statusGoldSymbol() {
    return game._statusGoldShown ?? _currentStatusGoldSymbol();
}

export function _currentStatusGoldSymbol() {
    if (game.iflags?.invis_goldsym) return '$';
    return String.fromCharCode(symbol_at(SYM_OFF_O + COIN_CLASS, game).ttychar);
}

// C ref: botl.c initblstats[]'s BL_TIME entry, whose "%ld" is filled from
// svm.moves, under the " T:" prefix wintty.c status_fieldfmt[] supplies. This
// is the one field botl.c timebot() refreshes on its own. The tty shows the
// value last delivered to it (see _deliverStatusTime()).
function _statusTimeText() {
    return `T:${game._statusTimeShown ?? (game.moves || 1)}`;
}

function _statusLine2Configuration(capacity) {
    const u = game.u;
    if (!u) return null;
    const time = game.flags?.time ? ` ${_statusTimeText()}` : '';
    const optional = _optionalStatusFields();
    const versionLength = game.flags?.showvers
        ? status_version(game.flags).length + 1 : 0;
    let conditionLevel = 0;
    let capacityLevel = 0;
    // A blank shrink_enc() left in status_vals[BL_CAP] on an earlier flush
    // still counts toward this row (see _deliverStatusCapacity()).
    let capacityPadding = game._statusCapacityBlank ? ' ' : '';
    let shortLevel = false;
    const build = () => {
        const capacityText = _capacityStatus(capacity, capacityLevel);
        return `${_statusLevelShown(u, shortLevel)} ${_statusVitals(u)}${time}${_hungerStatus(u)}${capacityText
            ? ` ${capacityText}` : ''}${capacityPadding}${_statusConditions(u, conditionLevel)}${optional}`;
    };
    let status = build();
    // wintty.c make_things_fit() first tries both abbreviated condition
    // vocabularies, then both carrying-capacity abbreviations, and finally
    // shortens "Dlvl" to "Dl" before truncating.
    while (status.length + versionLength > TTY_STATUS_WIDTH
        && conditionLevel < 2) {
        conditionLevel++;
        status = build();
    }
    if (status.length + versionLength > TTY_STATUS_WIDTH
        && _capacityStatus(capacity, capacityLevel)) {
        capacityLevel = 1;
        status = build();
    }
    if (status.length + versionLength > TTY_STATUS_WIDTH
        && _capacityStatus(capacity, capacityLevel)) {
        capacityLevel = 2;
        status = build();
    }
    if (status.length + versionLength > TTY_STATUS_WIDTH
        && !_capacityStatus(capacity, capacityLevel)) {
        // shrink_enc() reconstructs an unencumbered BL_CAP as one blank;
        // unlike tty_status_update(), it does not suppress that blank again.
        capacityPadding = ' ';
        status = build();
    }
    if (status.length + versionLength > TTY_STATUS_WIDTH) {
        shortLevel = true;
        status = build();
    }
    if (shortLevel && _statusLevelDescription(u).includes(':'))
        game._statusDlvlRewritten = true;
    // make_things_fit() begins the next flush with shrink_enc(0), which
    // writes the same blank back; only tty_status_update(BL_CAP) removes it.
    if (capacityPadding) game._statusCapacityBlank = true;
    return { capacityLevel, capacityPadding, conditionLevel, shortLevel };
}

function _statusLine3HungerPrefix(u) {
    // wintty.c check_fields() records BL_HUNGER's column before either
    // BL_HUNGER or BL_CAP contributes its current text.  The condition row
    // aligns to that stable field column, not to the rendered end of the row.
    return `${_statusAlignment(u)} ${_statusVitals(u)}`;
}

function _statusLine3DetailsConfiguration() {
    const u = game.u;
    if (!u) return null;
    const time = game.flags?.time ? ` ${_statusTimeText()}` : '';
    const optional = _optionalStatusFields();
    const version = game.flags?.showvers ? status_version(game.flags) : '';
    const versionFieldLength = version ? version.length + 1 : 0;
    let conditionLevel = 0;
    let shortLevel = false;
    const prefix = () => `${_statusLevelShown(u, shortLevel)}${time}`;
    let conditions = _statusConditions(u, conditionLevel);
    const nominalLength = () => prefix().length + conditions.length
        + optional.length + versionFieldLength;
    while (nominalLength() > TTY_STATUS_WIDTH && conditionLevel < 2) {
        conditionLevel++;
        conditions = _statusConditions(u, conditionLevel);
    }
    if (nominalLength() > TTY_STATUS_WIDTH) shortLevel = true;
    if (shortLevel && _statusLevelDescription(u).includes(':'))
        game._statusDlvlRewritten = true;

    return { conditionLevel, shortLevel, time, version };
}

// Whether patch 006's nomux_putch() ignores this status character, one byte
// as a one-character string: wintty.c tty_putstatusfield() prints each byte
// through putchar(), whose capture hook drops a control byte and, the char
// being signed, a byte above 0x7F (js/termcap.js nomux_putch_byte()). The
// cursor still advances, so the cell stays as the cleared row left it.
function _statusCellSkipped(ch) {
    return nomux_putch_byte(ch.charCodeAt(0)) === null;
}

function _newStatusRow() {
    const chars = new Array(TTY_STATUS_WIDTH).fill(' ');
    const owners = new Array(TTY_STATUS_WIDTH).fill(null);
    let extent = 0;
    const write = (start, text, owner = null) => {
        for (let index = 0; index < text.length; ++index) {
            const column = start + index;
            if (column >= 0 && column < TTY_STATUS_WIDTH) {
                const skippedByte = _statusCellSkipped(text[index]);
                chars[column] = skippedByte ? ' ' : text[index];
                owners[column] = skippedByte ? null : owner;
            }
        }
        extent = Math.max(
            extent,
            Math.min(TTY_STATUS_WIDTH, Math.max(0, start + text.length)),
        );
        return start + text.length;
    };
    const clear = (start, end) => {
        for (let column = Math.max(0, start);
            column < Math.min(TTY_STATUS_WIDTH, end);
            ++column) {
            chars[column] = ' ';
            owners[column] = null;
        }
        extent = Math.max(extent, Math.min(TTY_STATUS_WIDTH, end));
    };
    const finish = () => {
        let length = extent;
        while (length > 0 && chars[length - 1] === ' ') --length;
        return {
            text: chars.slice(0, length).join(''),
            owners: owners.slice(0, length),
        };
    };
    return { clear, finish, write };
}

// A status cell's owner is a value. Each distinct one is a single frozen
// object, so that a redrawn status line stores the owners, and the cells
// (js/wintty.js tty_putstatusfield()), it already held; undo (js/undo.js)
// then has nothing new to record.
const STATUS_OWNERS = new Map();
function sharedOwner(owner) {
    const key = JSON.stringify(owner);
    let shared = STATUS_OWNERS.get(key);
    if (!shared) STATUS_OWNERS.set(key, shared = Object.freeze(owner));
    return shared;
}

function _fieldOwner(field, value = null) {
    return sharedOwner(value === null
        ? { kind: 'field', field }
        : { kind: 'field', field, value });
}

function _conditionOwner(option) {
    return sharedOwner({ kind: 'condition', option });
}

function _hpBarOwner() {
    return sharedOwner({ kind: 'hitpoint-bar' });
}

function _writeConditions(row, start, entries) {
    let column = start;
    for (const { option, text } of entries) {
        column = row.write(column, ' ');
        column = row.write(column, text, _conditionOwner(option));
    }
    return column;
}

// One entry of the ordered list a status row is laid out from. `text` is the
// status_vals[] string the core last handed the window port and `owner` is the
// highlight owner _statusRowGroups() takes the field's color and attribute from. C ref:
// wintty.c check_fields(), which walks fieldorder[] in this order and gives
// each field the column the running total of the fields before it reaches.
//
// C's leading blanks and BL_EXP's '/' are separate entries here because
// render_status() writes them outside the field's own color and attribute.
function _statusField(text, owner = null) {
    return { owner, text };
}

// C ref: wintty.c set_condition_length(). BL_CONDITION carries no
// status_vals[] string; its length is one space plus one word per set bit, and
// render_status() writes the words itself so each can take its own color.
// `indent` marks the last row of a three-row status line, the only row whose
// conditions C lines up with a column on the row above.
function _conditionStatusField(entries, indent) {
    return {
        entries,
        indent,
        kind: 'condition',
        text: entries.map(({ text }) => ` ${text}`).join(''),
    };
}

// C ref: wintty.c tty_status_update()'s default arm under
// status_fieldfmt[BL_VERS], " %s". render_status() right justifies the field
// when it ends its row and writes that leading space unhighlighted.
function _versionStatusField(version) {
    return { kind: 'version', text: ` ${version}`, version };
}

function _optionalStatusFieldList() {
    return _optionalStatusEntries().flatMap(({ field, text }) => [
        _statusField(' '),
        _statusField(text, _fieldOwner(field)),
    ]);
}

// C ref: botl.c evaluate_and_notify_windowport() lines 1635-1636 and
// wintty.c render_status(): the tty shows BL_XP and BL_EXP, or BL_HD, as
// _experienceStatusFields() describes.
function _vitalStatusFields(u) {
    const fields = [
        _statusField(`${_statusGoldSymbol()}:${botl_gold(money_cnt(game.invent)).value}`, _fieldOwner('gold')),
        _statusField(' '),
        _statusField(`HP:${botl_vital(_statusHitPoints(u)).value}`, _fieldOwner('hitpoints')),
        _statusField(`(${botl_vital(_statusMaxHitPoints(u)).value})`, _fieldOwner('hitpoints-max')),
        _statusField(' '),
        _statusField(`Pw:${botl_vital(u.uen ?? 0).value}`, _fieldOwner('power')),
        _statusField(`(${botl_vital(u.uenmax ?? 0).value})`, _fieldOwner('power-max')),
        _statusField(' '),
        _statusField(`AC:${u.uac ?? 10}`, _fieldOwner('armor-class')),
        _statusField(' '),
        ..._experienceStatusFields(u),
    ];
    return fields;
}

// C ref: wintty.c render_status() (5036-5062). Line the conditions up with
// BL_HUNGER on the row above; where that leaves too little room, right justify
// them; where even that does not fit, leave them at the column check_fields()
// gave them. The four columns here do not share a base, so each names its own:
// `hungerX` is the one-based tty_status[BEFORE][BL_HUNGER].x; `nominal` is the
// zero-based column check_fields() gave BL_CONDITION, which is a different
// field on a different row; `x` below is C's one-based
// tty_status[NOW][BL_CONDITION].x; and the return is zero-based.
//
// C's last_col is cw->cols less BL_VERS's width when fieldorder[row][i + 1]
// is BL_VERS, as it is in threelineorder[]: `versionLength`.
function _conditionIndent(nominal, length, hungerX, versionLength) {
    const x = nominal + 1; // tty columns are one-based
    const lastColumn = TTY_STATUS_WIDTH + 1 - versionLength; // last_col
    if (hungerX !== null && x < hungerX
        && hungerX + length < lastColumn - 1) return hungerX - 1;
    if (x + length < TTY_STATUS_WIDTH) return lastColumn - length - 1;
    return nominal;
}

// C ref: wintty.c render_status() (5287-5312). BL_VERS pads with spaces from
// its column to vstart = cw->cols - lth and draws there. After BL_CONDITION
// that column is where the conditions ended, indented or not.
function _writeVersion(row, nominal, field) {
    const start = Math.max(nominal, TTY_STATUS_WIDTH - field.text.length);
    row.clear(nominal, start);
    row.write(start, ' ');
    row.write(start + 1, field.version, _fieldOwner('version'));
}

// C ref: wintty.c check_fields() (4647-4737) and render_status() (4991-5262).
// check_fields() assigns every field the column the running total of the
// fields before it reaches, and render_status() draws them there, moving only
// the two whose column does not follow from that total. Both moved fields
// leave the running total alone, so what follows a displaced BL_CONDITION
// resumes at its nominal column. This is the row a forced pass draws on a
// blank row; wintty.js render_status() draws the terminal's row, and this
// one supplies the fields and the conditions shown.
//
// Returns the unfinished row.
function _renderStatusFields(fields, hungerX = null) {
    const row = _newStatusRow();
    let nominal = 0;
    let conditionEnd = null;
    for (const [i, field] of fields.entries()) {
        if (field.kind === 'condition') {
            let start = nominal;
            if (field.entries.length && field.indent) {
                const next = fields[i + 1];
                start = _conditionIndent(nominal, field.text.length, hungerX,
                    next?.kind === 'version' ? next.text.length : 0);
            }
            if (field.entries.length)
                _writeConditions(row, start, field.entries);
            conditionEnd = start + field.text.length;
        } else if (field.kind === 'version') {
            _writeVersion(row,
                fields[i - 1]?.kind === 'condition' ? conditionEnd : nominal,
                field);
        } else if (field.kind === 'title-bar') {
            let column = nominal;
            for (const { text, owner } of field.parts)
                column = row.write(column, text, owner);
        } else {
            row.write(nominal, field.text, field.owner);
        }
        nominal += field.text.length;
    }
    return { row };
}

// The fields the first row of wintty.c twolineorder[] and threelineorder[]
// holds, in their order; `includeAlignment` is the two-row order's BL_ALIGN.
// BL_SCORE is not ported.
function _statusLine1Layout(includeAlignment = true) {
    const u = game.u;
    if (!u) return { text: '', owners: [] };
    const fields = [];
    if (game.iflags?.wc2_hitpointbar) {
        const hp = _statusFieldData('hitpoints');
        let barLength = Math.trunc(
            (STATUS_HP_BAR_WIDTH * hp.percent) / 100,
        );
        if (barLength < 1 && hp.percent > 0) barLength = 1;
        if (barLength >= STATUS_HP_BAR_WIDTH && hp.percent < 100) {
            barLength = STATUS_HP_BAR_WIDTH - 1;
        }
        const bar = _statusHitpointBarTitle();
        // C ref: wintty.c render_status() (5108-5182) draws BL_TITLE as a
        // 32-column bracketed bar, whose filled part alone is highlighted.
        fields.push({
            kind: 'title-bar',
            parts: [
                { text: '[', owner: null },
                { text: bar.slice(0, barLength), owner: _hpBarOwner() },
                { text: bar.slice(barLength), owner: null },
                { text: ']', owner: null },
            ],
            text: `[${bar}]`,
            // status_vals[BL_TITLE] holds the bare title, which wintty.c
            // check_fields() compares with cw->data from the bar's '['.
            value: bar,
        });
    } else {
        fields.push(_statusField(
            _statusTitle().padEnd(STATUS_HP_BAR_WIDTH), _fieldOwner('title'),
        ));
    }
    const attrs = [
        acurr(game, A_STR),
        acurr(game, A_INT),
        acurr(game, A_WIS),
        acurr(game, A_DEX),
        acurr(game, A_CON),
        acurr(game, A_CHA),
    ];
    for (const [field, text] of [
        ['strength', `St:${attrs[A_STR] ? get_strength_str(attrs[A_STR]) : '?'}`],
        ['dexterity', `Dx:${attrs[A_DEX] || '?'}`],
        ['constitution', `Co:${attrs[A_CON] || '?'}`],
        ['intelligence', `In:${attrs[A_INT] || '?'}`],
        ['wisdom', `Wi:${attrs[A_WIS] || '?'}`],
        ['charisma', `Ch:${attrs[A_CHA] || '?'}`],
    ]) {
        fields.push(_statusField(' '), _statusField(text, _fieldOwner(field)));
    }
    if (includeAlignment) {
        fields.push(
            _statusField(' '),
            _statusField(_statusAlignment(u), _fieldOwner('alignment')),
        );
    }
    const { row } = _renderStatusFields(fields);
    return { ...row.finish(), fields };
}

// The fields wintty.c twolineorder[]'s second row holds, in its order.
function _statusLine2Fields(capacityValue) {
    const u = game.u;
    // _statusLine2Configuration() answers null for exactly the missing hero
    // this function has no row to draw for.
    const configuration = _statusLine2Configuration(capacityValue);
    if (!configuration) return null;
    const {
        capacityLevel,
        capacityPadding,
        conditionLevel,
        shortLevel,
    } = configuration;
    const fields = [
        _statusField(
            _statusLevelShown(u, shortLevel),
            _fieldOwner('dungeon-level'),
        ),
        _statusField(' '),
        ..._vitalStatusFields(u),
    ];
    if (game.flags?.time) {
        fields.push(
            _statusField(' '),
            _statusField(_statusTimeText(), _fieldOwner('time')),
        );
    }
    fields.push(..._hungerStatusFields());
    const capacity = _capacityStatus(capacityValue, capacityLevel);
    if (capacity || !capacityPadding) {
        fields.push(..._capacityStatusFields(capacity, capacityValue));
    } else {
        fields.push({ kind: 'capacity-padding', text: capacityPadding });
    }
    fields.push(_conditionStatusField(
        _statusConditionEntries(u, conditionLevel),
        false,
    ));
    fields.push(..._optionalStatusFieldList());
    if (game.flags?.showvers) {
        fields.push(_versionStatusField(status_version(game.flags)));
    }
    return fields;
}

function _statusLine2Layout(capacity) {
    const fields = _statusLine2Fields(capacity);
    if (!fields) return { text: '', owners: [] };
    const { row } = _renderStatusFields(fields);
    return { ...row.finish(), fields };
}

// BL_HUNGER and BL_CAP stay in their row while their text is empty: a
// zero-length field still has a column in wintty.c check_fields() and an
// entry in tty_status[BEFORE][], which the third row's conditions line up
// with.
function _hungerStatusFields() {
    const hunger = _statusFieldData('hunger').text;
    return hunger
        ? [_statusField(' '), _statusField(hunger, _fieldOwner('hunger'))]
        : [_statusField('', _fieldOwner('hunger'))];
}

function _capacityStatusFields(capacity, capacityValue) {
    const owner = _fieldOwner('carrying-capacity', capacityValue);
    return capacity
        ? [_statusField(' '), _statusField(capacity, owner)]
        : [_statusField('', owner)];
}

// The fields wintty.c threelineorder[]'s second row holds, in its order.
function _statusLine3VitalsLayout(capacityValue) {
    const u = game.u;
    if (!u) return { text: '', owners: [] };
    const fields = [
        _statusField(_statusAlignment(u), _fieldOwner('alignment')),
        _statusField(' '),
        ..._vitalStatusFields(u),
        ..._hungerStatusFields(),
        ..._capacityStatusFields(_capacityStatus(capacityValue),
            capacityValue),
    ];
    const { row } = _renderStatusFields(fields);
    return { ...row.finish(), fields };
}

// The fields wintty.c threelineorder[]'s third row holds, in its order, with
// the column a three-row BL_CONDITION indents toward.
function _statusLine3DetailsFields() {
    const u = game.u;
    // As in _statusLine2Fields(): a null configuration is a missing hero.
    const configuration = _statusLine3DetailsConfiguration();
    if (!configuration) return null;
    const { conditionLevel, shortLevel, time, version } = configuration;
    const fields = [
        _statusField(
            _statusLevelShown(u, shortLevel),
            _fieldOwner('dungeon-level'),
        ),
    ];
    if (time) {
        fields.push(
            _statusField(' '),
            _statusField(time.slice(1), _fieldOwner('time')),
        );
    }
    // f08b2abe threelineorder[] puts the conditions after weapon, armor and
    // terrain, so that only the version can follow them.
    fields.push(..._optionalStatusFieldList());
    fields.push(_conditionStatusField(
        _statusConditionEntries(u, conditionLevel),
        true,
    ));
    if (version) fields.push(_versionStatusField(version));
    return {
        fields,
        // C ref: wintty.c render_status():5054-5057, tty_status[BEFORE]
        // [BL_HUNGER].x. BL_HUNGER follows the alignment and the vitals on the
        // second of three rows, and check_fields() gives it that column
        // whether or not the hunger word is currently empty.
        hungerX: _statusLine3HungerPrefix(u).length + 1,
    };
}

function _statusLine3DetailsLayout() {
    const built = _statusLine3DetailsFields();
    if (!built) return { text: '', owners: [] };
    const { fields, hungerX } = built;
    const { row } = _renderStatusFields(fields, hungerX);
    return { ...row.finish(), fields, hungerX };
}

// The status_vals[] fields of one row in fieldorder[] order, in the form
// wintty.js check_fields() and render_status() take. botl.c formats every
// field after a row's first with its leading separator (" T:%s"), so an
// unowned separator joins the field that follows it, as in check_fields()'s
// lengths. `style` is the color and attribute tty_status[NOW][] would carry;
// each part carries the color and attribute render_status() writes it in.
function _statusRowGroups(fields) {
    const groups = [];
    let prefix = [];
    const part = (text, owner = null) => ({
        text,
        owner,
        style: owner ? _recorderStatusStyle(_statusOwnerStyle(owner)) : null,
    });
    for (const field of fields) {
        if (!field.kind && !field.owner) {
            prefix.push(part(field.text));
            continue;
        }
        let key;
        let kind = 'field';
        let parts;
        if (field.kind === 'condition') {
            key = kind = 'condition';
            parts = field.entries.flatMap(({ option, text }) => [
                part(' '), part(text, _conditionOwner(option)),
            ]);
        } else if (field.kind === 'version') {
            key = kind = 'version';
            parts = [part(' '), part(field.version, _fieldOwner('version'))];
        } else if (field.kind === 'capacity-padding') {
            // The blank wintty.c shrink_enc() leaves in status_vals[BL_CAP].
            key = 'carrying-capacity';
            parts = [part(field.text)];
        } else if (field.kind === 'title-bar') {
            key = 'title';
            parts = field.parts.map(({ text, owner }) => part(text, owner));
        } else {
            key = field.owner.field ?? field.owner.kind;
            parts = [part(field.text, field.owner)];
        }
        parts = [...prefix, ...parts];
        prefix = [];
        const text = parts.map((piece) => piece.text).join('');
        groups.push({
            key,
            kind,
            parts,
            text,
            lth: text.length,
            value: field.value ?? text,
            style: JSON.stringify(parts.filter((piece) => piece.owner)
                .map((piece) => piece.style)),
        });
    }
    return groups;
}

// C ref: win/tty/wintty.c tty_status_update(). Hands one bot() or
// stat_update_time() pass to the tty status window: the fields botl.c sent
// since the last render (game._statusNotified, which _collectStatusHilites()
// fills) become dirty, and BL_FLUSH, or BL_RESET when `forced`, lays the rows
// out and draws them (wintty.js tty_status_flush()). `layouts` are the rows
// statusLayouts() built from the values the window port now holds.
//
// A field whose text or style differs from the one last drawn is treated as
// sent too. C changes a field's status_vals[] only in tty_status_update(), so
// this adds nothing where the port's botl.c side sends what C sends.
function _statusFlush(layouts, forced) {
    const tty = tty_status_state(game);
    for (const key of game._statusNotified ?? []) tty.dirty.add(key);
    game._statusNotified = null;
    const rows = layouts.map((layout) => {
        const groups = _statusRowGroups(layout.fields ?? []);
        for (const group of groups) {
            const before = tty.before.get(group.key);
            group.dirty = tty.dirty.has(group.key)
                || Boolean(before && (before.text !== group.text
                    || before.style !== group.style));
        }
        return groups;
    });
    // wintty.c make_things_fit(): the last row's requirement, rowsz - 1,
    // against cw->cols - 1, once every shrink has been tried.
    const truncation = (rows.at(-1) ?? []).reduce(
        (width, group) => width + group.lth, 0,
    ) > TTY_STATUS_WIDTH;
    tty_status_flush(rows, forced, truncation, game);
}

// game._renderedStatusLayouts and game._renderedStatusStyles: each status
// row as the terminal now shows it ({text, owners} and one {color, attr} per
// column), with the field list the row was last laid out from, which
// _stat_update_time() lays out again.
const STATUS_STYLES = new Map();
function sharedStyle(color, attr) {
    const key = `${color},${attr}`;
    let shared = STATUS_STYLES.get(key);
    if (!shared) STATUS_STYLES.set(key, shared = Object.freeze({ color, attr }));
    return shared;
}

function _recordRenderedStatus(layouts) {
    const tty = tty_status_state(game);
    const rendered = [];
    const styles = [];
    layouts.forEach((layout, row) => {
        const cells = tty.screen[row];
        let length = cells.length;
        const blank = (cell) => !cell || cell.ch === ' '
            || _statusCellSkipped(cell.ch);
        while (length > 0 && blank(cells[length - 1])) --length;
        const shown = cells.slice(0, length);
        rendered.push({
            // A byte nomux_putch() ignores leaves a blank.
            text: shown.map((cell) => (cell && !_statusCellSkipped(cell.ch)
                ? cell.ch : ' ')).join(''),
            owners: shown.map((cell) => (cell && !_statusCellSkipped(cell.ch)
                ? cell.owner : null)),
            fields: layout.fields,
            hungerX: layout.hungerX,
        });
        styles.push(shown.map((cell) => sharedStyle(
            cell?.color ?? NO_COLOR, cell?.attr ?? ATR_NONE)));
    });
    game._renderedStatusLayouts = rendered;
    game._renderedStatusStyles = styles;
}

// wintty.c's status fields drawn again from the botl.c highlight state an
// import put back after its own status redraw (js/livesnap_import.js), so
// tty_status[] holds the colours the exporting game's last render left. It
// runs no bot() pass: the banks stay as restored.
export function status_redraw_restored() {
    const layouts = statusLayouts();
    _statusFlush(layouts, true);
    _recordRenderedStatus(layouts);
}

// C ref: win/tty/wintty.c tty_create_nhwindow()'s NHW_STATUS arm (896-914),
// which clamps iflags.wc2_statuslines into 2..3 and sizes wins[WIN_STATUS] at
// that many rows, pinned to the bottom of the terminal.  Every reader of the
// status window's height goes through this: statusLayouts() produces one entry
// per row and wintty.js tty_status_paint() writes them at display.rows - count.
export function status_window_rows() {
    return game.iflags?.wc2_statuslines === 3 ? 3 : 2;
}

// `deliverCapacity` marks bot()'s pass, the one in which botl.c can send
// BL_CAP to the window port (see _deliverStatusCapacity()).
// C ref: botl.c stat_cap_indx(), the capacity index, which this function reads
// from near_capacity().
function statusLayouts({ deliverCapacity = false } = {}) {
    const count = status_window_rows();
    if (game.iflags?.status_updates === false) {
        return Array.from({ length: count }, () => ({ text: '', owners: [] }));
    }
    // botl.c computes BL_CAP once per full status update. near_capacity()
    // stores inv_weight()'s result in gw.wc, so layout retries and highlight
    // selection must reuse this snapshot rather than recomputing live state.
    const capacity = game.u ? near_capacity(game) : 0;
    game._statusCapacitySnapshot = capacity;
    if (deliverCapacity) _deliverStatusCapacity(capacity);
    return count === 3
        ? [
            _statusLine1Layout(false),
            _statusLine3VitalsLayout(capacity),
            _statusLine3DetailsLayout(),
        ]
        : [_statusLine1Layout(), _statusLine2Layout(capacity)];
}

function _statusPercentage(value, maximum) {
    if (!maximum) return 0;
    const percent = Math.trunc((100 * value) / maximum);
    return percent === 0 && value !== 0 ? 1 : percent;
}

function _statusExperiencePercentage(u) {
    const level = u.ulevel ?? 1;
    if (level >= 30) return 0;
    const levelStart = newuexp(level - 1);
    const gained = (u.uexp ?? 0) - levelStart;
    const needed = newuexp(level) - levelStart;
    return gained === needed - 1
        ? 100 : _statusPercentage(gained, needed);
}

// C ref: botl.c exp_percent_changing(). exper.c more_experienced() asks it
// whether a status redraw is needed after experience points changed but
// 'showexp' left the points off the status line: a percentage highlight rule
// on the Xp field reads those points, so its selected rule can change even
// though nothing printed does.
//
// The first term of C's test is a constant here. initblstats[] builds BL_XP
// through INIT_BLSTATP, so its percent_matters is TRUE, and nothing in the
// program writes that member afterwards. What decides the answer is
// curr->thresholds, the STATUSHILITE rules parsed for the field; with none of
// them C returns FALSE without evaluating exp_percentage() at all.
//
// C answers it by comparing get_hilite()'s choice against curr->hilite_rule,
// the rule the last draw settled on. The status renderer keeps that selected
// rule and its typed value/percentage in the two gb banks.
export function exp_percent_changing(state = game) {
    /* "if status update is already requested, skip this processing" */
    if (state.disp?.botl) return false;
    const thresholds = (state.iflags?.status_hilites ?? []).filter(
        (rule) => rule.field === 'experience-level',
    );
    if (!thresholds.length) return false;
    const field = STATUS_FIELDS.find(row => row.key === 'experience-level');
    const previousPercent = state.gb?.status_hilite_percent?.[0]?.[field.fld];
    const data = {
        value: state.u?.ulevel ?? 1,
        percent: _statusExperiencePercentage(state.u ?? {}),
        text: '',
    };
    if (previousPercent == null || previousPercent === data.percent) return false;
    const currentRule = state.gb?.status_hilite_rule?.[0]?.[field.fld] ?? null;
    const rawPrevious = state.gb?.status_hilite_value?.[0]?.[field.fld];
    // botl.c passes literal chg=0 here. Experience points may have changed,
    // but the level field itself did not change.
    return _selectStatusHilite('experience-level', data, 0, state)
        !== currentRule;
}

// C ref: botl.c xlev_to_rank(). Converts an experience level (1..30) to a
// rank index (0..8): 1..2 give 0, 3..5 give 1, and every further band of four
// levels gives the next index, with level 30 alone giving 8.
export function xlev_to_rank(xlev) {
    return xlev <= 2 ? 0 : xlev <= 30 ? Math.trunc((xlev + 2) / 4) : 8;
}

// C ref: botl.c rank_to_xlev() (313-329). Return the first experience level
// represented by a rank; insight.c stores ranks, while rank_of() takes a
// level. Values outside the documented 0..8 range follow C's conditional
// boundaries rather than being clamped by a caller.
export function rank_to_xlev(rank) {
    return rank < 1 ? 1 : rank < 2 ? 3
        : rank < 8 ? rank * 4 - 2 : 30;
}

// C ref: botl.c rank_of() (332-358). The rank title for experience level
// `lev` in the role whose monster number is `monnum`, or in the hero's own
// role when no role has that number. Walks down from xlev_to_rank(lev) to
// the first rank with a name for the gender, then falls back to the role
// name and finally to "Player".
export function rank_of(lev, monnum, female, state = game) {
    /* Find the role */
    let role = roles.find((candidate) => candidate.mnum === monnum);
    if (!role)
        role = state.urole;

    /* Find the rank */
    for (let i = xlev_to_rank(lev); i >= 0; i--) {
        if (female && role.rank[i].f)
            return role.rank[i].f;
        if (role.rank[i].m)
            return role.rank[i].m;
    }

    /* Try the role name, instead */
    if (female && role.name.f)
        return role.name.f;
    else if (role.name.m)
        return role.name.m;
    return 'Player';
}

function _statusFieldData(field, valueSnapshot = null) {
    const u = game.u;
    const attrs = [
        acurr(game, A_STR),
        acurr(game, A_INT),
        acurr(game, A_WIS),
        acurr(game, A_DEX),
        acurr(game, A_CON),
        acurr(game, A_CHA),
    ];
    const title = _statusTitle();
    switch (field) {
    case 'title':
        // text is blstats[][BL_TITLE].val (botl.c 1007), which
        // compare_blstats() compares and eval_notify_windowport_field()
        // tests for emptiness; the %-30s padding changes neither result.
        // matchText is get_hilite()'s txtstr (2536-2538), which skips the
        // complete svp.plname byte length even when bot_via_windowport()
        // cut the name to fit 30 bytes, keeping at least BOTL_NSIZ (995-998),
        // so a long name leaves it empty or, in C, past the title's end. The
        // title has one internal cell per source byte, so multibyte names
        // follow strlen(), not JavaScript code-unit indexing.
        return {
            text: title,
            matchText: title.slice(
                textBytes(game.plname || 'Hero').length + 5,
            ),
        };
    case 'strength': return { value: attrs[A_STR] ?? 0 };
    case 'dexterity': return { value: attrs[A_DEX] ?? 0 };
    case 'constitution': return { value: attrs[A_CON] ?? 0 };
    case 'intelligence': return { value: attrs[A_INT] ?? 0 };
    case 'wisdom': return { value: attrs[A_WIS] ?? 0 };
    case 'charisma': return { value: attrs[A_CHA] ?? 0 };
    case 'alignment': return { text: _statusAlignment(u) };
    case 'score': return { value: 0 };
    case 'carrying-capacity': {
        const capacity = valueSnapshot ?? near_capacity(game);
        return {
            value: capacity,
            text: enc_stat[capacity] ?? '',
        };
    }
    case 'gold': return botl_gold(money_cnt(game.invent));
    case 'power':
        {
            const raw = u?.uen ?? 0;
        return {
                ...botl_vital(raw),
                percent: _statusPercentage(raw, u?.uenmax ?? 0),
        };
        }
    case 'power-max': {
        const raw = u?.uenmax ?? 0;
        return botl_vital(raw);
    }
    case 'experience-level':
        // f08b2abe initblstats[]: Xp's idxmax is BL_XP itself, so its
        // percentage is percentage(Xp, Xp), 100.
        return { value: u?.ulevel ?? 1, percent: 100 };
    case 'armor-class': return { value: u?.uac ?? 10 };
    // C ref: botl.c line 1086: `Upolyd ? (int) mons[u.umonnum].mlevel : 0`.
    case 'hd': return {
        value: (u && Upolyd(u)) ? (game.mons?.[u.umonnum]?.mlevel ?? 0) : 0,
    };
    case 'time': return { value: game.moves ?? 1 };
    case 'hunger':
        return {
            value: u?.uhs ?? NOT_HUNGRY,
            text: hungerStatusField(u?.uhs ?? NOT_HUNGRY) ?? '',
        };
    case 'hitpoints':
        {
            const raw = _statusHitPoints(u);
        return {
                ...botl_vital(raw),
                percent: _statusPercentage(raw, _statusMaxHitPoints(u)),
        };
        }
    case 'hitpoints-max': {
        const raw = _statusMaxHitPoints(u);
        return botl_vital(raw);
    }
    case 'dungeon-level': return { text: _statusLevelDescription(u) };
    case 'experience':
        return {
            value: u?.uexp ?? 0,
            percent: _statusExperiencePercentage(u),
        };
    case 'version': return { text: status_version(game.flags) };
    case 'weapon': return { text: weapon_status(game) };
    case 'armor': return { text: armor_status(game) };
    // compare_blstats() compares BL_TERRAIN by its a_int, terrain_typ.
    case 'terrain': return { text: _terrainStatus(game), compareValue: _terrainStatusBank(game).a_int,
        compareByValue: true };
    default: return { text: '' };
    }
}

// C ref: botl.c noneoftheabove() (2336-2344). Each spelling has its own
// ignore set: "(polymorphed)" skips only quotes and parentheses, so
// "poly-morphed" names no rule there, and "none of the above" does not skip
// parentheses.
export function noneoftheabove(hl_text) {
    if (fuzzymatch(hl_text, 'none of the above', '" -_', true)
        || fuzzymatch(hl_text, '(polymorphed)', '"()', true)
        || fuzzymatch(hl_text, 'none of the above (polymorphed)',
            '" -_()', true))
        return true;
    return false;
}

// options.js preserves long thresholds beyond Number.MAX_SAFE_INTEGER as
// decimal strings.  Relational operators on two such strings compare their
// spelling, not their numeric value; C compares the underlying long values.
function _statusNumericOrder(left, right) {
    const numeric = value => typeof value === 'string' && /^-?\d+$/u.test(value)
        ? BigInt(value) : value;
    const a = numeric(left), b = numeric(right);
    return a < b ? -1 : a > b ? 1 : 0;
}

function _statusRelationMatches(actual, relation, threshold) {
    const order = _statusNumericOrder(actual, threshold);
    switch (relation) {
    case '<': return order < 0;
    case '<=': return order <= 0;
    case '>': return order > 0;
    case '>=': return order >= 0;
    default: return order === 0;
    }
}

// Read-only TTY painting consumes the selection made by the status
// notification pass. Plain flush_screen repaints never advance this history.
function _statusFieldStyle(field) {
    // C ref: wintty.c render_status() (5213-5232) draws a field's stored
    // color and attributes only while iflags.hilite_delta is nonzero.
    if (!game.iflags?.hilite_delta) return null;
    const fieldRow = STATUS_FIELDS.find(row => row.key === field);
    if (!fieldRow) return null;
    return game.gb?.status_hilite_rule?.[0]?.[fieldRow.fld]?.style ?? null;
}

function _statusHiliteChangeBanks(gb, size) {
    if (!gb.status_hilite_chg_banks) {
        const prior = Array.isArray(gb.status_hilite_chg)
            ? gb.status_hilite_chg : [];
        gb.status_hilite_chg_banks = [
            Array.from({ length: size }, (_, i) => Boolean(prior[i])),
            Array.from({ length: size }, (_, i) => Boolean(prior[i])),
        ];
    }
    gb.status_hilite_chg_banks[0] ??= Array(size).fill(false);
    gb.status_hilite_chg_banks[1] ??= Array(size).fill(false);
    gb.status_hilite_chg = gb.status_hilite_chg_banks[0];
    return gb.status_hilite_chg_banks;
}

// C ref: botl.c init_blstats(). Both banks begin with every field row
// initialized, including the zeroed any-value union. The configured threshold
// list belongs to iflags and is deliberately left intact here.
export function init_blstats(state = game) {
    const gb = state.gb;
    // C keeps a static initalready flag; gb.blinit is set by the one full
    // status_initialize() that reaches here, so it marks the same state.
    if (gb.blinit) {
        // C: impossible("init_blstats called more than once.");
        sync_impossible('init_blstats called more than once.', state);
        return false;
    }
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    for (const name of ['status_hilite_rule', 'status_hilite_value',
        'status_hilite_compare_value', 'status_hilite_percent',
        'status_hilite_text', 'status_hilite_type']) {
        gb[name] = [Array(size).fill(null), Array(size).fill(null)];
    }
    for (const field of STATUS_FIELDS) {
        for (const bank of [0, 1]) {
            gb.status_hilite_value[bank][field.fld] = 0;
            gb.status_hilite_compare_value[bank][field.fld] = 0;
            gb.status_hilite_type[bank][field.fld] = field.type;
        }
    }
    gb.status_hilite_times = [Array(size).fill(0), Array(size).fill(0)];
    gb.status_hilite_chg_banks = [Array(size).fill(false),
        Array(size).fill(false)];
    gb.status_hilite_chg = gb.status_hilite_chg_banks[0];
    statusPercentBanks(gb);
    return true;
}

// C ref: botl.c gb.blstats[2][].percent_value and gn.now_or_before_idx. Every
// bot() toggles the index and refills that bank's values, so the other bank
// holds the previous bot()'s values -- which is what the port's shifted
// status_hilite_* banks hold too. percent_value is the exception: a bank
// stores one only when eval_notify_windowport_field() recomputes it, so each
// bank keeps its own, possibly old, percentage, and a new one is compared
// with the other bank's. Both banks start zeroed, and the index at 0.
function statusPercentBanks(gb) {
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    gb.status_percent_value ??= [Array(size).fill(0), Array(size).fill(0)];
    gb.now_or_before_idx ??= 0;
    return gb.status_percent_value;
}

// C ref: botl.c status_initialize(). Full initialization owns the one-time
// banks; reassessment only requests a fresh delivered pass and repaint.
// C ref: windows.c genl_status_enablefield(): the store into
// gb.status_hilite_enabled below.
// C ref: wintty.c tty_status_enablefield(): the store into
// gb.status_hilite_enabled below.
export function status_initialize(state = game, reassessOnly = true) {
    state.disp ??= {};
    state.gu ??= {};
    if (!reassessOnly) {
        if (state.gb.blinit) {
            // C: impossible("2nd status_initialize with full init.");
            sync_impossible('2nd status_initialize with full init.', state);
        }
        init_blstats(state);
        state.gb.blinit = true;
    } else if (!state.gb.blinit) {
        throw new Error('status_initialize reassessment before init_blstats');
    }
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    state.gb.status_hilite_enabled = Array(size).fill(false);
    for (const field of STATUS_FIELDS)
        state.gb.status_hilite_enabled[field.fld]
            = _computeStatusFieldEnabled(field, state);
    state.gu.update_all = true;
    state.disp.botlx = true;
}

// C ref: botl.c status_finish(), reached from freedynamicdata() after the
// final recorder boundary. The window-port value strings correspond to the
// cached rendered layouts; raw typed values, timers and change flags are not
// reset by the C function and remain untouched.
export function status_finish(state = game) {
    for (const bank of state.gb?.status_hilite_rule ?? [])
        bank?.fill(null);
    if (state.iflags)
        state.iflags.status_hilites = [];
    state._renderedStatusLayouts = [];
    state._renderedStatusStyles = null;
}

function _setStatusHiliteChange(gb, fld, value) {
    const banks = _statusHiliteChangeBanks(gb,
        Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1);
    banks[0][fld] = value;
    banks[1][fld] = value;
}

function _beginStatusHilitePass(onlyField = null) {
    const gb = game.gb;
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    // bot_via_windowport() toggles gn.now_or_before_idx; stat_update_time()
    // does not.
    statusPercentBanks(gb);
    if (!onlyField) gb.now_or_before_idx = 1 - gb.now_or_before_idx;
    for (const name of ['status_hilite_rule', 'status_hilite_value',
        'status_hilite_compare_value', 'status_hilite_percent',
        'status_hilite_text', 'status_hilite_type']) {
        gb[name] ??= [Array(size).fill(null), Array(size).fill(null)];
        gb[name][0] ??= Array(size).fill(null);
        gb[name][1] ??= Array(size).fill(null);
        if (!onlyField) {
            gb[name][1] = [...gb[name][0]];
        }
    }
    game.gb.status_hilite_times ??= [Array(size).fill(0), Array(size).fill(0)];
    game.gb.status_hilite_times[0] ??= Array(size).fill(0);
    game.gb.status_hilite_times[1] ??= Array(size).fill(0);
    const chgBanks = _statusHiliteChangeBanks(game.gb, size);
    if (!onlyField) chgBanks[1] = [...chgBanks[0]];
    game._statusHiliteUpdateAll = !onlyField && Boolean(game.gu?.update_all);
    // C ref: botl.c eval_notify_windowport_field() (1564-1569). On reaching
    // BL_GOLD, a full pass forces gu.update_all when svc.context.rndencode
    // or the coin symbol differs from the function-static copies, so BL_GOLD
    // and every field after it in initblstats[] order is evaluated as an
    // update_all pass (chg = 0, timers cleared). moveloop_preamble() sets
    // rndencode for a new game after newgame()'s welcome bot(), so the first
    // moveloop bot() drops a temporary highlight the welcome bot() gave to,
    // say, AC rising from 0 to its find_ac() value. stat_update_time() never
    // evaluates BL_GOLD. The two statics start at zero in each process and
    // are not saved; resetGame() gives each runSegment() fresh ones.
    game._statusGoldUpdateAll = false;
    if (!onlyField) {
        const rndencode = game.context?.rndencode ?? 0;
        const goldsym = game.gs?.showsyms?.[SYM_OFF_O + COIN_CLASS] ?? 0;
        if (rndencode !== (game.botl_oldrndencode ?? 0)
            || goldsym !== (game.botl_oldgoldsym ?? 0)) {
            game._statusGoldUpdateAll = true;
            game.botl_oldrndencode = rndencode;
            game.botl_oldgoldsym = goldsym;
        }
    }
    if (!onlyField) {
        game.gb.status_hilite_times[1] = [...game.gb.status_hilite_times[0]];
        if (game._statusHiliteUpdateAll) {
            for (const field of STATUS_FIELDS) {
                // The core's skip test; see _collectStatusHilites(). C clears
                // a timer under gu.update_all in eval_notify_windowport_field()
                // (botl.c:1574-1576), which evaluate_and_notify_windowport()
                // never calls for a skipped field: BL_XP keeps its timer while
                // the hero is polymorphed, and status_eval_next_unhilite()
                // goes on finding it expired.
                if (!_computeStatusFieldEnabled(field, game)) continue;
                game.gb.status_hilite_times[0][field.fld] = 0;
                game.gb.status_hilite_times[1][field.fld] = 0;
                _setStatusHiliteChange(game.gb, field.fld, true);
            }
        }
    }
    game._statusHiliteOnlyField = onlyField;
}

function _computeStatusFieldEnabled(field, state) {
    const polymorphed = Boolean(state.u && Upolyd(state.u));
    switch (field.key) {
    case 'score': return Boolean(state.flags?.showscore);
    case 'time': return Boolean(state.flags?.time);
    case 'experience': return Boolean(state.flags?.showexp) && !polymorphed;
    case 'experience-level': return !polymorphed;
    case 'hd': return polymorphed;
    case 'version': return Boolean(state.flags?.showvers);
    case 'weapon': return Boolean(state.flags?.weaponstatus);
    case 'armor': return Boolean(state.flags?.armorstatus);
    case 'terrain': return Boolean(state.flags?.terrainstatus);
    default: return true;
    }
}

function _statusFieldEnabled(field, state) {
    const enabled = state.gb?.status_hilite_enabled;
    return Array.isArray(enabled) && field.fld < enabled.length
        ? Boolean(enabled[field.fld])
        : _computeStatusFieldEnabled(field, state);
}

// C ref: botl.c eval_notify_windowport_field(). `changed` is a nonzero
// compare_blstats(prev, curr) against the other bank, and `expired` is the
// hilite_reset_needed() timer reset; either one, or gu.update_all, makes C
// pass the field to status_update(). This reads the banks without changing
// them. The timer is compared with gb.bl_hilite_moves, the svm.moves value
// status_eval_next_unhilite() last recorded, not with the current turn: a
// bot() during the monsters' part of a turn still sees the previous one.
// C tests the timer only for an unchanged field (botl.c:1577), so a change
// leaves an old timer in place until status_eval_next_unhilite() replaces
// it; a second bot() before then finds it expired and drops the highlight.
function _statusFieldNotice(gb, fld, data, updateAll) {
    const value = data.value ?? null;
    const compareValue = data.compareValue ?? value;
    const changed = gb.status_hilite_compare_value[1][fld] !== compareValue
        || Boolean(data.percentChange)
        || (!data.compareByValue
            && gb.status_hilite_text[1][fld] !== (data.text ?? null));
    const until = gb.status_hilite_times?.[0]?.[fld] ?? 0;
    const expired = !updateAll && !changed && !game.multi && until > 0
        && until < (gb.bl_hilite_moves ?? 0)
        && gb.status_hilite_rule[1][fld]?.behavior === 'changed';
    return { changed, expired };
}

// C ref: botl.c eval_notify_windowport_field() for BL_TIME, and the
// status_vals[BL_TIME] value wintty.c keeps for it. C writes svm.moves into
// blstats[idx][BL_TIME] on every bot() and stat_update_time() call, but tells
// the window port only when that value differs from the other bank's. bot()
// toggles idx and stat_update_time() does not, so after svm.moves goes back
// (nhlua.c nhl_gamestate() on leaving the tutorial), a timebot() can write the
// value the other bank already holds: the tty then keeps showing the earlier
// turn until a later value differs. Call this after _beginStatusHilitePass()
// and before laying out the status rows.
function _deliverStatusTime() {
    const field = STATUS_FIELDS.find(row => row.key === 'time');
    if (!_statusFieldEnabled(field, game)) return;
    const gb = game.gb;
    const data = _statusFieldData('time');
    // BL_TIME follows BL_GOLD, so the gold symbol/rndencode test applies.
    const updateAll = Boolean(game._statusHiliteUpdateAll
        || game._statusGoldUpdateAll);
    const { changed, expired } = _statusFieldNotice(gb, field.fld, data,
        updateAll);
    if (updateAll || changed || expired) game._statusTimeShown = data.value;
}

// C ref: botl.c eval_notify_windowport_field() for BL_GOLD, and the
// status_vals[BL_GOLD] string wintty.c keeps for it. bot_via_windowport()
// formats the gold prefix on every bot(), but compare_blstats() compares only
// the amount, so the window port receives a new prefix only when the amount
// changes, a highlight expires, or gu.update_all is set (which a changed
// coin symbol or svc.context.rndencode forces). A goto_level() whose
// check_gold_symbol() changes iflags.invis_goldsym alone leaves the tty
// showing the earlier prefix. Call this after _beginStatusHilitePass() and
// before laying out the status rows.
function _deliverStatusGold() {
    const field = STATUS_FIELDS.find(row => row.key === 'gold');
    if (!_statusFieldEnabled(field, game)) return;
    const updateAll = Boolean(game._statusHiliteUpdateAll
        || game._statusGoldUpdateAll);
    const { changed, expired } = _statusFieldNotice(game.gb, field.fld,
        _statusFieldData('gold'), updateAll);
    if (updateAll || changed || expired)
        game._statusGoldShown = _currentStatusGoldSymbol();
}

// C ref: botl.c eval_notify_windowport_field() for BL_TERRAIN, and the
// status_vals[BL_TERRAIN] string wintty.c keeps for it. compare_blstats()
// compares terrain by a_int alone, so a bank that took the new type's text
// while the other bank holds the same a_int with older text (each bank
// starts as STONE with no text) is not sent, and the tty keeps the text it
// was last sent: a full redraw after a menu shows no "Stone" if the field
// was last sent empty. Call this after _beginStatusHilitePass() and before
// laying out the status rows.
function _deliverStatusTerrain() {
    const field = STATUS_FIELDS.find(row => row.key === 'terrain');
    if (!_statusFieldEnabled(field, game)) return;
    const updateAll = Boolean(game._statusHiliteUpdateAll
        || game._statusGoldUpdateAll);
    const data = _statusFieldData('terrain');
    const { changed, expired } = _statusFieldNotice(game.gb, field.fld, data,
        updateAll);
    if (updateAll || changed || expired) game._statusTerrainShown = data.text;
}

// C ref: botl.c eval_notify_windowport_field() for BL_LEVELDESC. When the
// core sends the field, wintty.c tty_status_update() stores the full text and
// resets dlvl_shrinklvl, which ends a shrink_dlvl() rewrite
// (_statusLevelShown()). Call this after _beginStatusHilitePass() and before
// laying out the status rows.
function _deliverStatusLevel() {
    const field = STATUS_FIELDS.find(row => row.key === 'dungeon-level');
    const updateAll = Boolean(game._statusHiliteUpdateAll
        || game._statusGoldUpdateAll);
    const { changed, expired } = _statusFieldNotice(game.gb, field.fld,
        _statusFieldData('dungeon-level'), updateAll);
    if (updateAll || changed || expired) game._statusDlvlRewritten = false;
}

// C ref: botl.c evaluate_and_notify_windowport() for BL_HD, and the
// status_vals[BL_HD] string wintty.c keeps for it. The core sends BL_HD only
// while Upolyd (line 1635), and the tty stores it only while the field is
// enabled. When the two disagree (see _experienceStatusFields()), the tty
// keeps the value it was last sent. While both hold, the field is sent on
// every change and on gu.update_all, so the kept value is the current one.
// Call this after _beginStatusHilitePass() and before laying out the rows.
function _deliverStatusHD() {
    const u = game.u;
    const field = STATUS_FIELDS.find(row => row.key === 'hd');
    if (!u || !Upolyd(u) || !_statusFieldEnabled(field, game)) return;
    game._statusHDShown = _statusFieldData('hd').value;
}

// C ref: botl.c eval_notify_windowport_field() for BL_CAP, and the
// status_vals[BL_CAP] string wintty.c keeps for it. For an unencumbered hero
// the core sends a single blank, which tty_status_update() reduces to an empty
// field. When make_things_fit() reaches shrink_enc() on a two-row status, it
// rewrites that field as " " + encvals[lvl][0], a blank of length 1, and
// every later make_things_fit() starts with shrink_enc(0), which writes the
// blank again. The blank therefore stays on the row, ahead of the conditions,
// until the core sends BL_CAP again: when the capacity changes, a temporary
// highlight expires, or gu.update_all is set. game._statusCapacityBlank is that
// blank; _statusLine2Configuration() sets it. Call this after
// _beginStatusHilitePass() and before laying out the status rows.
function _deliverStatusCapacity(capacity) {
    const field = STATUS_FIELDS.find(row => row.key === 'carrying-capacity');
    const data = _statusFieldData('carrying-capacity', capacity);
    const updateAll = Boolean(game._statusHiliteUpdateAll);
    const { changed, expired } = _statusFieldNotice(game.gb, field.fld, data,
        updateAll);
    if (updateAll || changed || expired) game._statusCapacityBlank = false;
}

// C ref: bot_via_windowport() plus evaluate_and_notify_windowport(). Collect
// every enabled typed field once per bot notification; status painting only
// consumes these delivered banks. `onlyField` is the timebot fast path.
// Adds each field it sends to game._statusNotified, when a caller set one.
function _collectStatusHilites(layouts, onlyField = null) {
    const gb = game.gb;
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    for (const name of ['status_hilite_rule', 'status_hilite_value',
        'status_hilite_compare_value', 'status_hilite_percent',
        'status_hilite_text', 'status_hilite_type']) {
        gb[name] ??= [Array(size).fill(null), Array(size).fill(null)];
        gb[name][0] ??= Array(size).fill(null);
        gb[name][1] ??= Array(size).fill(null);
    }
    _statusHiliteChangeBanks(gb, size);
    const passUpdateAll = Boolean(game._statusHiliteUpdateAll && !onlyField);
    // See _beginStatusHilitePass(): BL_GOLD and the fields after it in
    // initblstats[] order see gu.update_all when the gold test forced it.
    const goldIndex = STATUS_FIELDS.findIndex(row => row.key === 'gold');
    const fieldUpdateAll = (field) => passUpdateAll
        || (Boolean(game._statusGoldUpdateAll && !onlyField)
            && STATUS_FIELDS.indexOf(field) >= goldIndex);
    const activeConditions = new Set();
    for (const layout of layouts) {
        for (const owner of layout.owners ?? []) {
            if (owner?.kind === 'condition') activeConditions.add(owner.option);
        }
    }
    const conditionField = STATUS_FIELDS.find(row => row.key === 'condition');
    if (conditionField && (!onlyField || onlyField === 'condition')) {
        const fld = conditionField.fld;
        const previous = gb.status_hilite_text[1][fld];
        const current = [...activeConditions].sort().join('\u0000');
        gb.status_hilite_type[0][fld] = conditionField.type;
        gb.status_hilite_type[1][fld] = conditionField.type;
        gb.status_hilite_text[0][fld] = current;
        if (fieldUpdateAll(conditionField) || previous !== current) {
            _setStatusHiliteChange(gb, fld, true);
            game._statusNotified?.add('condition');
        }
    }
    for (const field of STATUS_FIELDS) {
        // evaluate_and_notify_windowport() skips a field by the current
        // flags and Upolyd, not by the tty's enabled set; the two differ
        // only as _experienceStatusFields() describes. The core banks,
        // rules and change flags follow the core's choice even when
        // tty_status_update() then drops the value.
        if (field.key === 'condition' || !_computeStatusFieldEnabled(field, game)
            || (onlyField && field.key !== onlyField)) continue;
        const fld = field.fld;
        const updateAll = fieldUpdateAll(field);
        // C ref: botl.c:1574-1576. gu.update_all clears the field's timers;
        // _beginStatusHilitePass() has already done so for a whole pass.
        if (updateAll && !passUpdateAll) {
            gb.status_hilite_times[0][fld] = 0;
            gb.status_hilite_times[1][fld] = 0;
        }
        const data = _statusFieldData(field.key,
            field.key === 'carrying-capacity'
                ? game._statusCapacitySnapshot : null);
        // C ref: botl.c eval_notify_windowport_field() (1523-1543). A
        // percentage field recomputes its percentage only while it has
        // highlight rules, and then only when its value changed, on
        // update_all, or (for BL_XP) always; 'hitpointbar' forces BL_HP.
        // A recomputed percentage that differs from the one the other bank
        // of statusPercentBanks() holds sets chg to its direction, and is
        // stored in this pass's bank. Otherwise pc is 0 for get_hilite(), and
        // the bank keeps whatever percentage it last stored.
        if (data.percent != null) {
            const hasThresholds = (game.iflags?.status_hilites ?? []).some(
                (rule) => rule.field === field.key,
            );
            const valueChanged = gb.status_hilite_compare_value[1][fld]
                !== (data.compareValue ?? data.value ?? null);
            const recompute = (hasThresholds && (valueChanged || updateAll
                    || field.key === 'experience-level'))
                || (field.key === 'hitpoints'
                    && Boolean(game.iflags?.wc2_hitpointbar));
            const banks = statusPercentBanks(gb);
            const idx = gb.now_or_before_idx;
            if (recompute) {
                const before = banks[1 - idx][fld];
                if (data.percent !== before)
                    data.percentChange = data.percent < before ? -1 : 1;
                banks[idx][fld] = data.percent;
            } else {
                data.percent = 0;
            }
        }
        const value = data.value ?? null;
        const compareValue = data.compareValue ?? value;
        const percent = data.percent ?? null;
        const text = data.text ?? null;
        const previousCompareValue = gb.status_hilite_compare_value[1][fld];
        const previousText = gb.status_hilite_text[1][fld];
        const { changed, expired } = _statusFieldNotice(gb, fld, data,
            updateAll);
        if (expired) {
            gb.status_hilite_times[0][fld] = 0;
            gb.status_hilite_times[1][fld] = 0;
        }
        const notification = updateAll || changed || expired;
        // C ref: botl.c compare_blstats(prev, curr). A number gives 1 when
        // it rose. A string field gives sgn(strcmp(prev, curr)), 1 when the
        // old text sorts after the new; status text is a byte string, so
        // code-unit order is strcmp()'s unsigned byte order. The sign of a
        // string change is not visible: parse_status_hl2() makes 'up' and
        // 'down' on a string field 'changed' rules, and tty_status_update()
        // ignores chg. BL_TERRAIN compares its terrain_typ number instead.
        let change = previousCompareValue == null || compareValue == null
            ? 0 : Math.sign(compareValue - previousCompareValue);
        if (compareValue == null && text != null && previousText != null
            && text !== previousText)
            change = previousText > text ? 1 : -1;
        if (data.percentChange) change = data.percentChange;
        // BL_XP uses a percentage to decide whether to notify, then resets
        // chg to compare_blstats() on its level value.
        if (field.key === 'experience-level' && change === 1
            && previousCompareValue != null)
            // botl.c eval_notify_windowport_field() resets an XP percentage
            // increase to compare_blstats(prev, curr), not just to zero when
            // the level is unchanged. Losing a level can raise the new-level
            // percentage while the raw BL_XP direction is still downward.
            change = Math.sign(compareValue - previousCompareValue);
        if (updateAll) change = 0;
        // C ref: botl.c 1590. eval_notify_windowport_field() asks
        // get_hilite() only when the field changed or its val is not empty;
        // otherwise both banks keep the rule they had. A field without text
        // is a number, whose val anything_to_s() never leaves empty.
        if (notification && (change !== 0 || data.text !== '')) {
            // botl.c get_hilite() picks the rule whatever 'statushilites'
            // says; the tty applies iflags.hilite_delta when it draws the
            // field (wintty.c render_status()), in _statusFieldStyle().
            const selected = _selectStatusHilite(field.key, data, change);
            gb.status_hilite_rule[0][fld] = selected;
            // eval_notify_windowport_field() writes the selected rule into
            // both banks only when it notifies the field, including on
            // stat_update_time(). An unchanged field keeps its prior rule.
            gb.status_hilite_rule[1][fld] = selected;
        }
        if (notification) {
            game._statusNotified?.add(field.key);
            // C ref: wintty.c tty_status_update(). tty_status[NOW][BL_TITLE]
            // .color and .attr, which render_status() draws the hitpointbar
            // with, are written by both the BL_TITLE update (the title's own
            // highlight) and, with 'hitpointbar' on, the BL_HP update (HP's
            // color with HL_INVERSE). The later status_update() of the two
            // wins; within one pass BL_HP follows BL_TITLE in initblstats[].
            // Either update also sets tty_status[NOW][BL_TITLE].dirty.
            if (field.key === 'title') {
                game._statusTitleBarSource = 'title';
            } else if (field.key === 'hitpoints'
                && game.iflags?.wc2_hitpointbar) {
                game._statusTitleBarSource = 'hitpoints';
                game._statusNotified?.add('title');
            }
        }
        gb.status_hilite_value[0][fld] = value;
        gb.status_hilite_compare_value[0][fld] = compareValue;
        gb.status_hilite_percent[0][fld] = percent;
        gb.status_hilite_text[0][fld] = text;
        gb.status_hilite_type[0][fld] = field.type;
        if (notification) _setStatusHiliteChange(gb, fld, true);
    }
}

// C ref: botl.c status_eval_next_unhilite(), called once after each hero
// took-time action. This owns the two timer banks and requests botl only once
// an existing temporary highlight expires.
export function status_eval_next_unhilite(state = game) {
    const gb = state.gb;
    const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
    gb.status_hilite_times ??= [Array(size).fill(0), Array(size).fill(0)];
    gb.status_hilite_times[0] ??= Array(size).fill(0);
    gb.status_hilite_times[1] ??= Array(size).fill(0);
    _statusHiliteChangeBanks(gb, size);
    const moves = state.moves ?? 0;
    // C ref: botl.c gb.bl_hilite_moves (decl.c starts it at 0; not saved).
    gb.bl_hilite_moves = moves;
    const multi = state.multi ?? 0;
    const duration = state.iflags?.hilite_delta ?? 0;
    for (const field of STATUS_FIELDS) {
        const fld = field.fld;
        const rule = gb.status_hilite_rule?.[0]?.[fld] ?? null;
        if (gb.status_hilite_chg_banks[0][fld]) {
            const until = rule?.behavior === 'changed' && duration > 0
                ? moves + duration : 0;
            gb.status_hilite_times[0][fld] = until;
            gb.status_hilite_times[1][fld] = until;
            _setStatusHiliteChange(gb, fld, false);
            state.disp ??= {};
            state.disp.botl = true;
            continue;
        }
        if (state.disp?.botl) continue;
        const until = gb.status_hilite_times[0][fld] ?? 0;
        if (!duration || multi || rule?.behavior !== 'changed' || !until
            || until >= moves)
            continue;
        state.disp ??= {};
        state.disp.botl = true;
    }
}

// C ref: botl.c get_hilite() (2364-2589). Its caller decides whether to ask
// (botl.c 1590; see _collectStatusHilites()). Given rules, an empty match
// text, such as a long name's title txtstr, still matches every rule but a
// text rule.
function _selectStatusHilite(field, data, change = 0, state = game) {
    const rules = (state.iflags?.status_hilites ?? []).filter(
        (rule) => rule.field === field,
    );
    if (!rules.length) return null;
    let selected = null;
    let exact = false;
    let persistent = false;
    let critical = false;
    let temporary = false;
    let specificChange = false;
    const percentageMin = 101;
    const percentageMax = -1;
    const fieldType = STATUS_FIELDS.find(row => row.key === field)?.type;
    const absoluteMax = fieldType === statusConstants.ANY_LONG
        || fieldType === statusConstants.ANY_ULONG
        ? Number(9223372036854775807n) : statusConstants.LARGEST_INT;
    const minimum = { percentage: percentageMin, absolute: absoluteMax };
    const maximum = { percentage: percentageMax, absolute: -absoluteMax };
    for (const rule of rules) {
        const isChangeRule = rule.behavior === 'changed';
        if (critical && rule.behavior !== 'critical') continue;
        if (temporary && !isChangeRule) continue;
        if (persistent && rule.behavior === 'always') continue;
        if (isChangeRule) {
            const matches = rule.relation === '<' ? change < 0
                : rule.relation === '>' ? change > 0 : change !== 0;
            const isSpecific = rule.relation === '<' || rule.relation === '>';
            if (matches && (isSpecific || !specificChange)) {
                selected = rule;
                temporary = true;
                specificChange ||= isSpecific;
            }
            continue;
        }
        if (rule.behavior === 'always') {
            selected = rule;
        } else if (rule.behavior === 'critical') {
            // C ref: botl.c:2555 asks critically_low_hp(FALSE) for BL_HP.
            if (field === 'hitpoints' && critically_low_hp(false, state)) {
                selected = rule;
                critical = true;
                persistent = false;
            }
        } else if (rule.behavior === 'text') {
            // C ref: botl.c get_hilite() (2540), which skips '"', ' ', '-'
            // and '_' and folds case.
            if (fuzzymatch(String(rule.text ?? ''),
                String(data.matchText ?? data.text ?? ''), '" -_', true)) {
                selected = rule;
                exact = true;
            } else if (!exact && field === 'title' && Upolyd(state.u)
                       && noneoftheabove(rule.text)) {
                selected = rule;
            }
        } else if (rule.behavior === 'percentage'
                   || rule.behavior === 'absolute') {
            const actual = rule.behavior === 'percentage'
                ? data.percent ?? 0 : data.value ?? 0;
            if (rule.relation === '='
                && _statusNumericOrder(actual, rule.value) === 0) {
                selected = rule;
                exact = persistent = true;
                minimum[rule.behavior] = rule.value;
                maximum[rule.behavior] = rule.value;
            } else if (!exact
                       && _statusRelationMatches(
                           actual, rule.relation, rule.value,
                       )) {
                if ((rule.relation === '<' || rule.relation === '<=')
                    && _statusNumericOrder(
                        rule.value, minimum[rule.behavior],
                    ) <= 0) {
                    selected = rule;
                    minimum[rule.behavior] = rule.value;
                    persistent = true;
                } else if ((rule.relation === '>' || rule.relation === '>=')
                           && _statusNumericOrder(
                               rule.value, maximum[rule.behavior],
                           ) >= 0) {
                    selected = rule;
                    maximum[rule.behavior] = rule.value;
                    persistent = true;
                }
            }
        }
    }
    return selected;
}

// C refs: win/tty/wintty.c condattr() (4920-4952) and condcolor() (4907-4918),
// which read back the gc.cond_hilites[] bits botl.c parse_condition() set.
// Those bits are cumulative across statements, so this replays every rule
// naming the condition in configuration-file order: `clearAttributes` is the
// `&= ~mask` sweep "none" performs over all six entries, `attrib` the
// `|= mask` bits.
//
// condcolor() scans the array from index 0 and returns the first entry holding
// the condition, so the lowest color index wins however the statements were
// ordered.  A rule whose color is null is a group that failed on a bad color
// after committing its attributes; C never ran its
// `gc.cond_hilites[coloridx] |= conditions_bitmask`, so it offers no index to
// find.  With none left, condcolor() falls out of its loop and answers
// NO_COLOR.
function _statusConditionStyle(option) {
    if (!game.iflags?.hilite_delta) return null;
    const colors = new Set();
    let attrib = HL_UNDEF;
    let matched = false;
    for (const rule of game.iflags.status_hilites ?? []) {
        if (rule.field !== 'condition'
            || !rule.conditions.includes(option)) continue;
        matched = true;
        if (rule.style.color !== null) colors.add(rule.style.color);
        if (rule.style.clearAttributes) attrib = HL_UNDEF;
        attrib |= rule.style.attrib;
    }
    if (!matched) return null;
    return {
        color: colors.size ? Math.min(...colors) : NO_COLOR,
        attrib,
    };
}

function _statusOwnerStyle(owner) {
    if (!owner) return null;
    if (owner.kind === 'field') {
        return _statusFieldStyle(owner.field, owner.value ?? null);
    }
    if (owner.kind === 'condition') {
        return _statusConditionStyle(owner.option);
    }
    if (owner.kind === 'hitpoint-bar') {
        // See _collectStatusHilites(): a BL_TITLE update after the last BL_HP
        // one leaves the title's color and attributes on the bar. Begin_Attr()
        // there is not gated on iflags.hilite_delta; the color is.
        if (game._statusTitleBarSource === 'title') {
            const titleRule = game.gb?.status_hilite_rule?.[0]?.[
                STATUS_FIELDS.find(row => row.key === 'title').fld];
            return {
                color: game.iflags?.hilite_delta
                    ? titleRule?.style?.color ?? NO_COLOR : NO_COLOR,
                attrib: titleRule?.style?.attrib ?? HL_UNDEF,
            };
        }
        const hpStyle = _statusFieldStyle('hitpoints');
        return {
            color: hpStyle?.color ?? NO_COLOR,
            // C ref: wintty.c:4541 sets this mask from the BL_HP update rather
            // than from the configured HP rule, as
            // `HL_INVERSE | (hpbar_crit_hp ? HL_BLINK : 0)`.  HL_BLINK adds
            // nothing the recorder can see -- see _recorderStatusAttribute()
            // -- so the port carries the inverse bit alone.
            attrib: HL_INVERSE,
        };
    }
    return null;
}

// C ref: win/tty/wintty.c Begin_Attr() (4954-4971), which turns an HL_ mask
// into term_start_attr() calls, and recorder patch 006's nomux_set_attr(),
// which records ATR_INVERSE, ATR_BOLD and ATR_ULINE and drops ATR_DIM,
// ATR_ITALIC and ATR_BLINK.  The three dropped ones therefore leave no trace
// on a captured screen, and HL_NONE and HL_UNDEF both draw nothing.
//
// term_attr_fixup() (termcap.c:1410-1427) sits between the two and rewrites
// the mask when the terminal lacks a capability: no `us` turns HL_ULINE into
// HL_BOLD, no `mb` turns HL_BLINK into HL_BOLD, and no `mh` drops HL_DIM.
// The recorder runs under TERM=xterm-256color, which has all three, so it is
// the identity there and has no port.  Measured on the reference build at
// seed 7710041 and 20010704120000: hilite_status:hitpoints/always/underline
// captures underline rather than bold, and .../blink captures nothing rather
// than bold, which is only true when `us` and `mb` are both present.
function _recorderStatusAttribute(attrib) {
    let attr = ATR_NONE;
    if (attrib & HL_BOLD) attr |= ATR_BOLD;
    if (attrib & HL_ULINE) attr |= ATR_UNDERLINE;
    if (attrib & HL_INVERSE) attr |= ATR_INVERSE;
    return attr;
}

function _recorderStatusStyle(style) {
    if (!style) return { color: NO_COLOR, attr: ATR_NONE };
    // Recorder patch 006 begins with terminal-default gray active. Selecting
    // CLR_GRAY emits no observable transition. CLR_BLACK stays, as
    // recorderMapColor() keeps it.
    return {
        color: style.color === CLR_GRAY ? NO_COLOR : style.color,
        attr: _recorderStatusAttribute(style.attrib),
    };
}

function mapViewport(state = game) {
    // win/tty/wintty.c tty_print_glyph() prints map row y only when
    // clipy <= y < clipymax, on terminal row y - clipy + 1 (tty_curs()).
    // termcap.c tty_startup() calls setclipped() only for a terminal shorter
    // than ROWNO + 3 rows, and tty_preference_update() calls newclipping()
    // only for an in-game 'statuslines' change: unixmain.c reads the rc file
    // before init_nhwindows(), while iflags.window_inited is still FALSE. So
    // an rc 'statuslines:3' leaves a 24-row map unclipped, and row ROWNO-1
    // lands on the first of three status rows, which bot() then writes over.
    const wt = state.wintty;
    if (!wt?.clipping) return { height: ROWNO, top: 0 };
    return { height: wt.clipymax - wt.clipy, top: wt.clipy };
}

// _buildScreenOutput() repaints row 0 from _pending_message, and the wrapped
// rows of a show_topl() layout from _pendingMessageLayout, at every flush.
// C keeps no such copy: once docorner()'s cl_end() erases a message cell, only
// a later message or a full redraw writes it again. Drop the cells that
// cl_end() erases on rows 0..ymax-1, from `column` rightwards, so the next
// flush does not restore them. gt.toplines (state._ttyToplines) is a separate
// C value and keeps the whole message for Ctrl-P and line sharing.
//
// A corner menu's dismissal is the case this changes: tty_display_nhwindow()
// leaves an already acknowledged (TOPLINE_EMPTY) message on row 0 beside the
// menu, and erase_menu_or_text()'s docorner(offx, ...) erases it from
// column offx - 1, one column left of the menu's leading blank.
function clipProjectedMessage(column, ymax, state) {
    const msg = state._pending_message;
    if (!msg || ymax <= 0) return;
    const layout = state._pendingMessageLayout;
    const rows = layout?.text === msg ? layout.rows : [msg];
    const clipped = rows.map((text, row) =>
        (row < ymax ? text.slice(0, column) : text));
    if (clipped.every((text, row) => text === rows[row])) return;
    // A row emptied before the last row keeps its place in the layout, so
    // the rows after it stay on their physical lines.
    while (clipped.length > 1 && clipped.at(-1) === '') clipped.pop();
    const text = clipped.join('');
    state._pending_message = text;
    if (layout?.text === msg) {
        if (text) state._pendingMessageLayout = { text, rows: clipped };
        else delete state._pendingMessageLayout;
    }
}

// C ref: win/tty/wintty.c docorner()'s ordinary map-window path and
// display.c row_refresh(). More can overwrite the top map rows with its
// wrapped prompt. Once it is dismissed, C clears each physical row and
// redraws from gg.gbuf, skipping GLYPH_UNEXPLORED unless a background frame
// colour is active. A repair that reaches the status window ends in bot().
export function docorner(xmin, ymax, ystartBetweenMenuPages = 0, state = game) {
    const display = state.nhDisplay;
    if (!display?.grid || ystartBetweenMenuPages) return;

    // wintty.c:docorner() calls cl_end() on physical terminal rows, then
    // refreshes map glyphs only once the row reaches WIN_MAP.offy. Do not
    // build status text here: C's docorner only calls bot() after the loop,
    // and a map refresh must work in small TTY fixtures without inventory
    // state just as it does before the status window is initialized.
    const statusRowCount = state.iflags?.wc2_statuslines === 3 ? 3 : 2;
    const viewport = mapViewport(state);
    const mapWindow = state.wintty?.wins?.[state.wintty.WIN_MAP];
    const mapOffy = mapWindow?.offy ?? 1;
    const lastRow = Math.min(ymax, display.rows);
    const browserGlyphs = Boolean(display.spans);
    const decMap = browserGlyphs ? DEC_TO_UNICODE : SCORER_DEC_MAP;
    // display.c row_refresh() (2147-2187) computes `force` from giptr, which
    // the build (no UNBUFFERED_GLYPHINFO) points at gg.gbuf[0][0].glyphinfo,
    // not at a freshly mapped GLYPH_UNEXPLORED. Column 0 is outside isok()
    // (cmd.c:4329), so only clear_glyph_buffer() writes that entry, always
    // with nul_gbuf. `force` is therefore false in play however S_unexplored
    // is drawn, and the cl_end() blank stays on every unexplored cell.

    const firstStatusRow = display.rows - statusRowCount;
    clipProjectedMessage(Math.max(0, xmin - 1), lastRow, state);
    for (let screenRow = 0; screenRow < lastRow; ++screenRow) {
        display.setCursor(Math.max(0, xmin - 1), screenRow);
        display.clearToEol();
        const overStatus = screenRow >= firstStatusRow;
        // The status window's cw->data keeps the erased characters.
        if (overStatus)
            tty_status_cl_end_screen_row(screenRow, Math.max(0, xmin - 1),
                state);
        // cl_end() erases every overlay cell from the cursor rightwards.
        if (state._screenOverlay) {
            for (const [key, cell] of state._screenOverlay)
                if (cell.row === screenRow && cell.column >= xmin - 1)
                    state._screenOverlay.delete(key);
        }
        const mapRow = screenRow - mapOffy;
        if (mapRow < 0 || mapRow >= viewport.height) continue;
        const mapY = viewport.top + mapRow;
        if (!state.level) continue;

        for (let x = Math.max(1, xmin); x < COLNO; ++x) {
            if (!state.level?.at(x, mapY)) continue;
            const entry = glyph_buffer_at(x, mapY, state);
            const cell = tty_map_cell_at(x, mapY, state);
            const shadow = nomux_cell_at(x, mapY, state);
            // C row_refresh reads gg.gbuf's current glyph number, never
            // levl[x][y].glyph. Remembered terrain is a separate C value.
            const glyph = entry.glyphinfo?.glyph ?? GLYPH_UNEXPLORED_OFF;
            const frameColor = map_framecolor(x, mapY, state) !== NO_COLOR;
            // cl_end() above blanked the terminal cell. A cell whose gbuf
            // glyph prints through g_pututf8() keeps that blank.
            if (entry.glyphinfo?.ch === null) clearTtyCell(x, mapY, true, state);
            if (glyph === GLYPH_UNEXPLORED_OFF && !frameColor) {
                // The gbuf entry still holds S_unexplored, which may not be
                // a blank; the physical cell keeps cl_end()'s blank.
                clearTtyCell(x, mapY, true, state);
                continue;
            }

            // row_refresh() prints this cell. tty_print_glyph() (wintty.c
            // 3882, 3976-3977) moves the cursor to the cell with tty_curs()
            // and ends with ttyDisplay->curx++, whichever of g_putch() and
            // g_pututf8() wrote it. docorner() does not move the cursor
            // again, so its caller finds it one column past the last glyph
            // row_refresh() printed, or where tty_curs() put it on a row
            // that printed none.
            display.setCursor(x, screenRow);
            // display.c row_refresh() (2182-2183) passes Glyphinfo_at(), the
            // glyphinfo gg.gbuf already holds (1641, no UNBUFFERED_GLYPHINFO),
            // so the cell is printed from the mapping show_glyph() stored
            // and under the options in force now. Only a frame colour brings
            // an entry that still holds nul_gbuf here, and nul_gbuf's
            // ttychar is a blank whatever S_unexplored is.
            const presentation = entry.glyphinfo ?? NUL_GBUF_PRESENTATION;
            const dec = printed_dec(presentation, state);
            const ch = browserGlyphs && presentation.displayCh
                ? presentation.displayCh
                : (dec
                    ? decMap[presentation.ch] || presentation.ch
                    : presentation.ch);
            // tty_print_glyph()'s UTF-8 path does not update the recorder
            // shadow cell, which is represented by a null character here.
            if (ch === null || ch === undefined) continue;
            const printed = print_glyph_cell(cell, presentation, state);
            const attr = framed_print_attr(printed.attr, x, mapY, state);
            if (presentation.ch !== null && presentation.ch !== undefined) {
                cell.attr = attr;
                shadow.ch = presentation.ch;
                shadow.color = printed.color;
                shadow.decgfx = dec;
                shadow.attr = attr;
            }
            if (cell.browser_attr !== null) cell.browser_attr = attr;
            const color = browserGlyphs
                ? cell.browser_color ?? printed.color
                : printed.color;
            // tty_print_glyph()'s g_putch(), whose capture map_glyphinfo()
            // has already applied (symbols.js symbol_at()).
            display.putCaptured(x - 1, screenRow, ch, color, attr);
            if (overStatus) {
                recordScreenOverlay(x - 1, screenRow, ch, color, attr);
            }
        }
    }
    // wintty.c:3716-3721: "we have wrecked the bottom line". ymax is tested
    // after the clamp to the terminal's rows, and reaching the status
    // window's first row is enough, although the loop stops one row short
    // of it. bot() honours gb.bot_disabled itself.
    if (lastRow >= firstStatusRow) {
        state.disp ??= {};
        state.disp.botlx = true;
        bot_now();
    }
}

// Cells of recorder patch 006's shadow screen (termcap.c nomux_buf) that the
// canonical rebuild in _buildScreenOutput() does not produce, keyed by
// terminal cell. The rebuild applies them last; the wintty.c write that
// covers a cell in C drops its entry. cls() discards them with the rest of
// the screen. Two writers put cells here:
//
// Map glyphs printed over the status window. On a 24-row terminal with three
// status lines the map is not clipped (see mapViewport()), so wintty.c
// tty_print_glyph() prints map row ROWNO-1 on the first status row. Nothing
// records that in the status window's cw->data, so the glyph stays on the
// terminal until render_status() rewrites the field covering its column:
// check_fields() marks a field for redraw only when its own text, colour,
// attribute or position changes (or every field, on a forced update), and
// tty_putstatusfield() then writes the whole field. render_status() also
// erases the rest of a row that got shorter.
//
// tty_raw_print() output while the map window is live (see
// recordRawShadowCells()). Patch 006 writes it into the shadow screen
// directly, and its nomux_enter_raw_mode() first blanks the whole shadow
// screen. Neither goes through wintty.c, so C's gg.gbuf, the status
// window's cw->data and tty_status[] still hold the cells as last printed,
// and C prints over a blanked or overwritten cell only when it would print
// there anyway: flush_screen() for a gbuf cell whose gnew bit is set, a
// status field that check_fields() redraws, docorner()'s or cls()'s erase.
function _screenOverlay() {
    game._screenOverlay ??= new Map();
    return game._screenOverlay;
}

function recordScreenOverlay(column, row, ch, color, attr) {
    _screenOverlay().set(`${row}:${column}`, { column, row, ch, color, attr });
}

// Record shadow-screen cells that tty_raw_print() wrote behind wintty.c's
// back; js/tty_rawprint.js calls this for the blanking of
// nomux_enter_raw_mode() and for each character nomux_raw_putch() stores.
// Row 0 is left out: the port projects the message line from
// _pending_message, and C's next message write there starts with home()
// and cl_end(), which erase the raw text. Raw output before the map window
// exists, or after exit_nhwindows(), needs no entry: newgame()'s or
// dorecover()'s docrt() erases the screen before the first map flush, and
// no flush follows the farewell.
export function recordRawShadowCells(cells, state = game) {
    for (const { column, row, ch, color, attr } of cells) {
        if (row < 1) continue;
        state._screenOverlay ??= new Map();
        state._screenOverlay.set(`${row}:${column}`,
            { column, row, ch, color, attr });
    }
}

// A Livesnap import of our own record (js/livesnap.js ttyScreen()): every
// cell below the message line where the exporting game's screen differs from
// the one this game's state rebuilds is one tty left there, as an overlay
// cell is, and stays until wintty.c writes or erases it. Row 0 is left to
// the message window the import restores.
// A status row the exporting game shows blank from some column on is one
// wintty.c erased there (cl_end()), with cw->data and tty_status[] kept, as
// after a screen clear that no status pass has drawn over (botl.c bot()
// draws nothing while u.uhp is -1); the status window's record of the
// terminal is erased there too, so the next pass draws only what it would
// draw over the erased row.
export function restoreScreenCells(rows, state = game) {
    rows.forEach((runs, row) => {
        let column = 0, end = 0;
        for (const [cells, , attr] of runs) for (const ch of cells) {
            column++;
            if (ch !== ' ' || attr) end = column;
        }
        tty_status_cl_end_screen_row(row, end, state);
    });
    _buildScreenOutput(false);
    const grid = state.nhDisplay.grid;
    rows.forEach((runs, row) => {
        let column = 0;
        for (const [cells, color, attr] of runs) for (const ch of cells) {
            const cell = grid[row][column];
            if (row && (cell.ch !== ch || cell.color !== color || cell.attr !== attr)) {
                recordScreenOverlay(column, row, ch, color, attr);
                state.nhDisplay.restoreCell(column, row, { ch, color, attr });
            }
            column++;
        }
    });
}

function _applyScreenOverlay(display) {
    const overlay = game._screenOverlay;
    if (!overlay?.size) return;
    for (const cell of overlay.values())
        display.restoreCell(cell.column, cell.row, cell);
}

// The three records of a map square's display, each with its own owner in C:
//
// - glyph_buffer_at(): display.c's gg.gbuf[y][x], a gbuf_entry. `gnew` is its
//   dirty bit and `glyphinfo` the glyph_info show_glyph() buffered; an entry
//   whose glyphinfo is null holds nul_gbuf.
// - tty_map_cell_at(): the terminal cell wintty.c tty_print_glyph() prints
//   from that entry. `ch`, `color`, `decgfx` and `attr` are its g_putch()
//   form, which recorder patch 006 captures; `browser_ch`, `browser_color`
//   and `browser_attr` its g_pututf8() form for a UTF-8 or IBM symbol, which
//   the patch does not mirror and only the browser terminal draws.
//   show_glyph_cell() writes the cell when it buffers a changed entry, so
//   between that and the next flush_screen() it holds what the flush will
//   print.
// - nomux_cell_at(): the map cell of recorder patch 006's shadow terminal
//   (termcap.c nomux_buf, a nomux_cell; `color` is its `fg`), the last ASCII
//   glyph printed there. `ch` stays undefined until the first flush, cls()
//   or docorner() that reaches the cell. cls() and docorner()'s cl_end()
//   blank it (null); `display` also blanks the terminal cell drawn from it
//   for a UTF-8 glyph.
//
// C keeps one glyph buffer, gg.gbuf, and one physical screen, and neither
// belongs to a level: when goto_level() or #wizmakemap replaces the level,
// both still hold the old level's cells until docrt()'s cls(). The port keeps
// all three grids on the game state (js/gstate.js), so a level change leaves
// them as they were. A show_glyph() before that cls() -- an object rotting
// away in goto_level()'s run_timers() -- then compares the new glyph with the
// old level's, as C does. scripts/screen-buffer.test.mjs fails when a
// location record holds anything but struct rm.

// Each returns undefined off the map grid (x outside 0..COLNO-1, y outside
// 0..ROWNO-1). js/gstate.js creates the grids with the game state.
// C ref: display.c newsym_force() (1904-1912). newsym(), then the glyph
// buffer entry is marked new, so the next flush_screen() prints it (and
// leaves the tty cursor there) even when its glyph did not change.
export async function newsym_force(x, y, state = game) {
    await newsym_async(x, y);
    const entry = glyph_buffer_at(x, y, state);
    if (entry) entry.gnew = 1;
}

export function glyph_buffer_at(x, y, state = game) {
    return state.gg.gbuf[y]?.[x];
}

export function tty_map_cell_at(x, y, state = game) {
    return state.tty_map_cells[y]?.[x];
}

export function nomux_cell_at(x, y, state = game) {
    return state.nomux_map[y]?.[x];
}

// The terminal and recorder patch 006's nomux_buf hold the physical screen,
// but tty_map_cells and nomux_map hold it by map location, which tty_curs()
// puts at screen column x - 1 - clipx and row y + 1 - clipy. When wintty.c
// moves the clip window from (oldx, oldy) to (newx, newy), each screen cell
// keeps what it held, so map location (x, y) now shows the cells of
// (x + oldx - newx, y + oldy - newy). redraw_map() then reprints every
// location, but a UTF-8 glyph's g_pututf8() reaches neither the recorder's
// capture nor the cell's g_putch() form, so that cell keeps the old screen's
// character. A location whose source is off the grid starts blank.
export function move_tty_clip(oldx, oldy, newx, newy, state = game) {
    const dx = oldx - newx;
    const dy = oldy - newy;
    if (!dx && !dy) return;
    const moved = (grid, blank) => grid.map((row, y) => row.map((_, x) =>
        grid[y + dy]?.[x + dx] ?? blank()));
    state.nomux_map = moved(state.nomux_map,
        () => ({ ch: null, color: NO_COLOR, decgfx: false, attr: 0 }));
    state.tty_map_cells = moved(state.tty_map_cells, () => ({
        ch: null, color: NO_COLOR, decgfx: false, attr: 0,
        browser_ch: null, browser_color: null, browser_attr: null,
    }));
}

// goto_level(), getlev(), mklev() and dorecover() replace the level; the
// display grids above stay as they are. scripts/install-level.test.mjs fails
// when other code assigns the level.
export function installLevel(level, state) {
    state.level = level;
}

// C ref: sp_lev.c flip_level() 827-829 and 848-850, `trm = levl[a];
// levl[a] = levl[b]; levl[b] = trm`. Only struct rm moves: gg.gbuf and the
// physical screen keep showing each coordinate's old cell until a newsym()
// or docrt() reaches it.
export function swap_levl_entries(level, x1, y1, x2, y2) {
    const first = level.locations[x1][y1];
    level.locations[x1][y1] = level.locations[x2][y2];
    level.locations[x2][y2] = first;
}

// termcap.c cl_end() or cls() blanks the shadow terminal's cell, and with
// `display` the terminal cell the next rebuild draws.
function clearTtyCell(x, y, display = false, state = game) {
    const shadow = nomux_cell_at(x, y, state);
    shadow.ch = null;
    shadow.color = NO_COLOR;
    shadow.decgfx = false;
    shadow.attr = 0;
    if (!display) return;
    const cell = tty_map_cell_at(x, y, state);
    cell.ch = null;
    cell.color = NO_COLOR;
    cell.decgfx = false;
    cell.attr = 0;
}

// C ref: display.c flush_screen() prints each gbuf cell whose gnew bit is set
// through wintty.c tty_print_glyph(). Only g_putch() reaches the shadow cell;
// a UTF-8 customization goes through g_pututf8() and leaves it unchanged.
function commitFlushedGlyph(entry, cell, shadow) {
    if (entry.glyphinfo?.ch === null) return;
    shadow.ch = cell.ch;
    shadow.color = cell.color;
    shadow.decgfx = cell.decgfx;
    shadow.attr = cell.attr;
}

// ── Build screen output ──
function _buildScreenOutput(cursorOnHero = true) {
    const display = game?.nhDisplay;
    if (!display) return;
    // display.c flush_screen() calls display_nhwindow() after its map loop.
    // The TTY map window leaves its cursor where curs() last placed it, so a
    // cursor_on_u == 0 flush must remember the position before this rebuild
    // clears the terminal grid. Capture it after bot()/timebot(), because
    // either status update can itself leave the terminal cursor elsewhere.
    const savedCursor = !cursorOnHero && display.grid
        ? [display.cursorCol, display.cursorRow]
        : null;
    // getline.c raises ttyDisplay->inread before custompline reaches this
    // flush. C prints only dirty gbuf cells; a prompt must keep the physical
    // menu or text window over every clean map cell.
    const bufferedOnly = (display.inread ?? 0) > 0;
    // botl.c bot() leaves the physical status window untouched while
    // gb.bot_disabled is raised.  Keep those cells across the canonical
    // rebuild so a prompt preserves an already-painted status, while a
    // full-screen menu that cleared it remains blank.
    const savedStatusCells = game.gb?.bot_disabled === true && display.grid
        ? display.grid.slice(display.rows - status_window_rows())
            .map((row) => row.map((cell) => ({ ...cell })))
        : null;
    const viewport = mapViewport();

    // Render into the canonical terminal grid.
    if (display.grid) {
        const msg = game._pending_message || '';
        // A message shown by topl.c show_topl() keeps addtopl()'s physical
        // rows; any row after the first was written over the map.
        const layout = game._pendingMessageLayout;
        const msgRows = msg && layout?.text === msg ? layout.rows : null;
        const rowZeroLength = Math.min(
            msgRows ? msgRows[0].length : msg.length, display.cols,
        );
        // Recorder patch 006 ignores a control or signed high-bit TTY byte
        // after the source cursor has advanced past it (GameDisplay.putch()),
        // so restore the physical cell which clearScreen() temporarily
        // erased instead of projecting the byte. That includes a mixed
        // line's high first byte, whose cell holds the glyph that
        // redotoplin()'s g_putch() printed (topl.js redrawTtyTopline()).
        const skipsCell = (c) => nomux_putch_byte(msg.charCodeAt(c)) === null;
        let skippedMessageCells = null;
        for (let c = 0; c < rowZeroLength; ++c) {
            if (skipsCell(c)) {
                skippedMessageCells ??= [];
                skippedMessageCells[c] = { ...display.grid[0][c] };
            }
        }
        if (!bufferedOnly) display.clearScreen();
        // Message line
        for (let c = 0; !bufferedOnly && c < rowZeroLength; c++) {
            if (skipsCell(c))
                display.restoreCell(c, 0, skippedMessageCells[c]);
            else
                display.putch(c, 0, msg[c]);
        }
        // Map — write characters to grid (DEC → Unicode for browser display)
        const browserGlyphs = Boolean(display.spans);
        const decMap = browserGlyphs ? DEC_TO_UNICODE : SCORER_DEC_MAP;
        const firstStatusRow = display.rows - status_window_rows();
        // Cells this flush prints over the status window. tty_print_glyph()
        // writes them physically, so restoring the status cells kept while
        // bot() is disabled must leave them in place.
        const printedOverStatus = new Set();
        // tty_print_glyph() moves the terminal cursor to each cell it prints
        // and writes one column there, so the cursor ends just past the last
        // cell this loop prints, in display.c flush_screen()'s row-major
        // order. A zero cursor_on_u flush leaves it there.
        let afterLastPrinted = null;
        for (let offset = 0; offset < viewport.height; ++offset) {
            const y = viewport.top + offset;
            // An unclipped map row that lands on the status window is
            // printed there only when its glyph changes; see
            // _screenOverlay().
            const overStatus = offset + 1 >= firstStatusRow;
            for (let x = 1; x < COLNO; x++) {
                if (!game.level?.at(x, y)) continue;
                const entry = glyph_buffer_at(x, y);
                if (bufferedOnly && !entry.gnew) continue;
                if (overStatus && !entry.gnew) continue;
                const cell = tty_map_cell_at(x, y);
                if (entry.gnew) {
                    // flush_screen() prints the gbuf entry itself, so a cell
                    // marked by newsym_force() without a changed glyph is
                    // printed from its glyphinfo again, not from what the
                    // screen last showed there.
                    if (entry.glyphinfo)
                        print_glyph_cell(cell, entry.glyphinfo, game);
                    // tty_print_glyph() decides the colour and the attribute
                    // as it prints; the printed cell keeps them until it is
                    // printed again.
                    cell.attr = framed_print_attr(cell.attr ?? 0, x, y);
                    if (cell.browser_attr !== null
                        && cell.browser_attr !== undefined)
                        cell.browser_attr = framed_print_attr(
                            cell.browser_attr, x, y);
                    commitFlushedGlyph(entry, cell, nomux_cell_at(x, y));
                    // tty_print_glyph()'s g_putch() covers a raw-print cell;
                    // its UTF-8 path leaves the shadow cell as it was.
                    if (game._screenOverlay && entry.glyphinfo?.ch !== null)
                        game._screenOverlay.delete(`${offset + 1}:${x - 1}`);
                    afterLastPrinted = [x, offset + 1];
                }
                const ch = browserGlyphs && cell.browser_ch
                    ? cell.browser_ch
                    : (cell.decgfx
                        ? decMap[cell.ch] || cell.ch
                        : cell.ch);
                // wintty.c tty_print_glyph() prints spaces too: detected
                // ghosts carry inverse video on their otherwise blank glyph.
                if (!ch) continue;
                if (overStatus) printedOverStatus.add(`${offset + 1}:${x - 1}`);
                if (overStatus) {
                    recordScreenOverlay(
                        x - 1,
                        offset + 1,
                        ch,
                        browserGlyphs
                            ? cell.browser_color ?? cell.color
                                ?? NO_COLOR
                            : cell.color ?? NO_COLOR,
                        browserGlyphs && cell.browser_ch
                            ? cell.browser_attr ?? 0
                            : cell.attr ?? 0,
                    );
                }
                // The cell tty_print_glyph() last printed here.
                display.putCaptured(
                    x - 1,
                    offset + 1,
                    ch,
                    browserGlyphs
                        ? cell.browser_color ?? cell.color ?? NO_COLOR
                        : cell.color ?? NO_COLOR,
                    framed_print_attr(browserGlyphs && cell.browser_ch
                        ? cell.browser_attr ?? 0
                        : cell.attr ?? 0, x, y),
                );
            }
        }
        // topl_putsym('\n') cleared each continuation row from column 0
        // before writing it, and flush_screen() reprints only changed map
        // cells, so the wrapped text stays over the map.  The capture
        // leaves a high or control byte as the cleared blank.
        for (let row = 1; !bufferedOnly && msgRows && row < msgRows.length
            && row < display.rows; ++row) {
            display.clearRow(row);
            const text = msgRows[row];
            for (let c = 0; c < Math.min(text.length, display.cols); ++c)
                display.putch(c, row, text[c]);
        }
        // C's flush_screen() still redraws the map while botl.c bot() returns
        // early with gb.bot_disabled.  Keep that suppression visible in the
        // rebuilt terminal: repainting the cached status layouts here would
        // put the covered status rows back underneath a getlin prompt.
        // The terminal's status rows hold what wintty.js render_status()
        // last drew, less what a screen clear or docorner() erased since.
        if (!bufferedOnly && game.gb?.bot_disabled !== true)
            tty_status_paint(display, game);
        else if (!bufferedOnly && savedStatusCells) {
            const firstRow = display.rows - savedStatusCells.length;
            for (let row = 0; row < savedStatusCells.length; ++row) {
                for (let column = 0; column < display.cols; ++column) {
                    if (printedOverStatus.has(`${firstRow + row}:${column}`))
                        continue;
                    display.restoreCell(column, firstRow + row,
                        savedStatusCells[row][column]);
                }
            }
        }
        // Map glyphs and raw prints over the status rows go on last.
        if (!bufferedOnly) _applyScreenOverlay(display);
        // display.c flush_screen():2261-2263 moves the cursor only for a
        // nonzero cursor_on_u. Restore the TTY cursor after clearScreen() for
        // the mode used by getpos.c and tmp_at().
        if (cursorOnHero && game.u?.ux > 0)
            display.setCursor(
                game.u.ux - 1,
                game.u.uy - viewport.top + 1,
            );
        else if (!cursorOnHero && afterLastPrinted)
            display.setCursor(afterLastPrinted[0], afterLastPrinted[1]);
        else if (!cursorOnHero && savedCursor)
            display.setCursor(savedCursor[0], savedCursor[1]);
    }
}

// ── flush_screen ──

// C ref: display.c flush_screen()'s function-static `delay_flushing`. Its only
// writer is a `flush_screen(-1)` call, and do.c goto_level() makes exactly two
// of them, at do.c:1718 and do.c:1839.
//
// C can keep it in a function-static because C never leaves goto_level()
// between that pair. This port can: js/do.js goto_level() raises fail-closed
// boundaries between its own two `await flush_screen(-1)` calls, and a
// boundary raised at any of them would strand the toggle in its delayed state.
// Those two calls are the whole window, so a refusal after the second one
// releases the toggle first and strands nothing. A module variable would
// suppress every later flush in the process, so each remaining segment of the
// session would record its cursor at the origin. The flag lives on game state,
// which js/gstate.js resetGame() replaces wholesale for each runSegment(), so
// a new segment always starts undelayed. That is a port-side correction for a
// port-side abort, not a divergence from the static's semantics within one
// level change.

// C ref: display.c flush_screen() (2208-2286). `mode` is C's cursor_on_u:
// -1 toggles delay_flushing, zero preserves the current cursor, and every
// other value selects the hero after the buffered map is displayed.
//
// A value of -1 toggles the delay: goto_level() calls flush_screen(-1) at
// do.c:1718 to postpone every map flush while it builds the destination, and
// again at do.c:1839 to release it. The second call falls past the guard below
// and flushes.
//
// C ref: display.c suppress_map_output() (715-718) and its macro
// _suppress_map_output() (702-709).
export function suppress_map_output(state = game) {
    // display.c _suppress_map_output() covers level construction, save,
    // restore, and hangup. Those phases must leave the buffered cells and the
    // terminal cursor untouched until their owning operation redraws them.
    return Boolean(
        state.in_mklev
        || state.program_state?.saving
        || state.program_state?.restoring
        || state.program_state?.done_hup,
    );
}

export async function flush_screen(mode) {
    if (suppress_map_output()) return;
    if (mode === -1) game.delay_flushing = !game.delay_flushing;
    if (game.delay_flushing) return;
    if (game.flushing) return;
    // display.c keeps this guard function-static. The state field resets with
    // resetGame(), which also prevents a completed segment's reentrant flush
    // state from affecting the next runSegment().
    game.flushing = true;
    // A flush while notices wait in the queue came after them in C; their
    // late printing must repeat it (startup_a11y.js emitGlyphUpdateNotices).
    if (game._glyphUpdateNotices?.length && !game._emittingGlyphUpdateNotices)
        game._flushAfterQueuedNotice = mode;
    if (game.program_state?.done_hup) return;
    try {
        // C ref: display.c flush_screen() (2235-2239). The turn counter has
        // its own arm, which refreshes that field alone.
        // A queued line took this step when it was queued
        // (queued_flush_screen_status()), where C printed it; the status
        // marked dirty since belongs to the next flush.
        if (game._queuedNoticeStatusSpent) {
            // nothing
        } else if (game.disp?.botl || game.disp?.botlx) {
            await bot();
        } else if (game.disp?.time_botl) {
            await timebot();
        }
        // phase2/extensions/API.md, `api.map.reflect`: every flush shows
        // each reflection target's source as it is now, except the repeat of
        // a restored boundary's flush (js/allmain.js
        // moveloop_resume_command()), the first flush after a resume.
        const runtime = game.extensionRuntime;
        if (runtime?.resumed) runtime.resumed = false;
        else if (runtime?.reflections?.size) refresh_reflections(game);
        // C ref: display.c flush_screen() (2261-2263). A zero mode leaves the
        // existing cursor in place; all other modes select the hero.
        _buildScreenOutput(mode === 0 ? false : true);
        // display.c:2265 displays WIN_MAP; the TTY window clears rawprint.
        if (game.nhDisplay?.nomuxRaw)
            game.nhDisplay.nomuxRaw.rawprint = 0;
        // C ref: display.c flush_glyph_buffer(). Once the buffered map has
        // reached the window port, each gbuf entry is clean until show_glyph()
        // writes it again. This also makes show_glyph()'s explicit gnew
        // exception precise.
        if (game.level?.at) {
            for (let x = 1; x < COLNO; ++x)
                for (let y = 0; y < ROWNO; ++y)
                    glyph_buffer_at(x, y).gnew = 0;
        }
    } finally {
        game.flushing = false;
    }
}

// C ref: display.c flush_screen() (2220-2239), for a line the port queues
// instead of printing (js/startup_a11y.js queueNoticeLine()). C's vpline()
// calls flush_screen() before it prints the line, and flush_screen() brings
// the status rows up to date first: bot() when disp.botl or disp.botlx is
// set, timebot() when only disp.time_botl is. The line then waits at
// --More-- under that status if the top line is full. Code after the line
// may change what the status shows (mon.c xkilled() awards experience after
// the newsym() whose notice this is), so the status step cannot wait for the
// queue to drain. The guards are flush_screen()'s own; the map half of the
// flush is the notice's glyph frame. Answers whether the step ran.
export function queued_flush_screen_status() {
    if (suppress_map_output()) return false;
    if (game.delay_flushing || game.flushing) return false;
    if (game.program_state?.done_hup) return false;
    if (game.disp?.botl || game.disp?.botlx) bot_now();
    else if (game.disp?.time_botl) timebot_now();
    return true;
}

// ── cls ──
export async function cls() {
    // C's static in_cls protects reentrant message/display callbacks.
    if (game._inCls) return;
    game._inCls = true;
    try {
        // C prints a vision_recalc() notice_all_mons() line at once; the
        // port queues it. docrt()'s vision_recalc(2) can queue one just
        // before this cls(), so print it before the message window below.
        await emitGlyphUpdateNotices(game, { pline: ttyPline });
        const display = game?.nhDisplay;
        // tty_display_nhwindow() returns first when WIN_CANCELLED is set,
        // and wintty.h gives it the same bit as the message window's
        // WIN_STOP. After an Escape at --More--, the call neither clears
        // rawprint nor waits; the screen erase below still empties the line.
        const cancelled = Boolean(messageWindow(game)?.flags & WIN_CANCELLED);
        // tty_display_nhwindow(WIN_MESSAGE, FALSE) clears rawprint first.
        if (display?.nomuxRaw && !cancelled)
            display.nomuxRaw.rawprint = 0;
        // C display.c cls() begins with display_nhwindow(WIN_MESSAGE, FALSE).
        // On the TTY this dismisses a pending --More-- before the old level is
        // erased.  drag_down() relies on that boundary: its caller's fall
        // message must be visible and acknowledged before the collision message
        // replaces it.  Keep the restore-to-NEED_MORE/clear sequence identical to
        // the other display-window callers so the message state is not carried
        // into the rebuilt map.
        const waitingForMore = display?.toplin === TOPLINE_NEED_MORE;
        if (!cancelled && waitingForMore
            && await dismissPendingTtyMessage(game)) {
            display.toplin = TOPLINE_NEED_MORE;
            clearTtyMessageWindow(game);
        } else if (display) {
            display.toplin = TOPLINE_EMPTY;
            clearTtyMessageWindow(game);
        }
        game.disp ??= {};
        game.disp.botlx = true;
        // clear_nhwindow(WIN_MAP).
        tty_clear_map_window(game);
        // C's cls() clears both the physical terminal and its pending glyph
        // buffer (display.c clear_glyph_buffer()).  Leaving either populated
        // lets the next flush reconstruct dungeon cells which were meant to
        // stay hidden on a temporary find_trap() display.
        if (game.level?.at) {
            for (let x = 1; x < COLNO; ++x) {
                for (let y = 0; y < ROWNO; ++y) {
                    const cell = tty_map_cell_at(x, y);
                    cell.ch = null;
                    cell.color = NO_COLOR;
                    cell.decgfx = false;
                    cell.attr = 0;
                    cell.browser_ch = null;
                    cell.browser_color = null;
                    cell.browser_attr = null;
                    const entry = glyph_buffer_at(x, y);
                    entry.glyphinfo = null;
                    entry.gnew = 0;
                    clearTtyCell(x, y);
                }
            }
        }
        game._pending_message = '';
        game._screenOverlay = null;
    } finally {
        game._inCls = false;
    }
}

// ── bot ──

// C ref: botl.c bot() (253-272).
//
// The gb.bot_disabled test at 254-256 returns before the status window is
// written *and* before disp.botl, disp.botlx and disp.time_botl are cleared,
// so the pending update survives the suppressed pass and the next enabled
// bot() still paints it.  js/windows.js select_menu() and getlin() are the two
// writers of the flag.
//
// The C gy.youmonst.data guard covers the pre-player boundary. In JS, absence
// of game.u marks that state; the global C u struct exists there but has not
// received player values. C's suppress_map_output() covers save/restore/
// hangup; the JS helper below carries those same phase flags. The
// u.uhp != -1 guard is ported below: the C comment attributes it
// to dosave(), but it also fires during normal gameplay when mdamageu reduces
// HP to exactly -1 (e.g. HP 1 minus 2 damage).  Without it, bot() would
// render HP:0 (clamped) before done() sets u.uhp = 0, and screens captured
// during the "You die..." --More-- sequence would show HP:0 instead of the
// pre-damage value that C's incremental terminal leaves on screen.
export async function bot(drawAtUhpMinusOne = false) {
    bot_now(drawAtUhpMinusOne);
}

// bot()'s whole body. It never waits, so a synchronous caller standing where
// C calls bot() -- queued_flush_screen_status() below -- runs it in place.
// A Livesnap import passes drawAtUhpMinusOne (js/livesnap_import.js redraw()).
export function bot_now(drawAtUhpMinusOne = false) {
    if (game.gb?.bot_disabled === true)
        return;
    // C botl.c bot() line 259: skip the status update when u.uhp == -1 but
    // still clear the display flags (line 270).
    if (game.u?.uhp === -1 && !drawAtUhpMinusOne) {
        if (game.disp) {
            game.disp.botl = false;
            game.disp.botlx = false;
            game.disp.time_botl = false;
        }
        return;
    }
    // botl.c bot() skips window-port updates before player initialization,
    // when status updates are disabled, or while map output is suppressed,
    // but still clears its pending flags (unless bot_disabled returned above).
    if (!game.u || game.iflags?.status_updates === false
        || suppress_map_output()) {
        if (game.disp) {
            game.disp.botl = false;
            game.disp.botlx = false;
            game.disp.time_botl = false;
        }
        return;
    }
    _beginStatusHilitePass();
    _deliverStatusGold();
    _deliverStatusTime();
    _deliverStatusHD();
    _deliverStatusTerrain();
    _deliverStatusLevel();
    game._statusDeliveredConditions = new Set(
        _statusConditionEntries(game.u).map(({ option }) => option),
    );
    const layouts = statusLayouts({ deliverCapacity: true });
    // botl.c evaluate_and_notify_windowport(): gu.update_all sends every
    // field, the BL_GOLD test's update_all sends BL_GOLD and each field after
    // it in initblstats[] order, and every other pass sends only the fields
    // whose value changed or whose highlight expired. BL_RESET follows when
    // disp.botlx is set, and makes wintty.c check_fields() redraw every
    // field; otherwise BL_FLUSH follows only if a field was sent. newgame()'s
    // explicit bot() right after flush_screen(1) (allmain.c 816-818)
    // therefore sends nothing and renders nothing.
    //
    // After a screen clear, wintty.c tty_clear_nhwindow() sets disp.botlx,
    // so the next bot() normally redraws every field over the blanked
    // cw->data. A bot() that returns early while u.uhp == -1 clears that
    // disp.botlx without drawing (as done() does at end.c:1043-1046), and a
    // later pass then draws only the fields it sends.
    game._statusNotified = new Set();
    _collectStatusHilites(layouts);
    const forced = Boolean(game.disp?.botlx);
    try {
        // render_status() leaves the terminal cursor on the last status
        // row. A caller that flushes with cursor_on_u == 0, such as
        // getpos(), waits for input there.
        if (forced || game._statusNotified.size)
            _statusFlush(layouts, forced);
        _recordRenderedStatus(layouts);
        const display = game?.nhDisplay;
        tty_status_paint(display, game);
        _applyScreenOverlay(display);
    } finally {
        game._statusNotified = null;
        game._statusHiliteOnlyField = null;
        game._statusHiliteUpdateAll = false;
    }
    if (game.disp) {
        game.disp.botl = false;
        game.disp.botlx = false;
        game.disp.time_botl = false;
    }
    if (game.gu) game.gu.update_all = false;
}

// ── timebot ──

// C ref: botl.c timebot() (274-294). allmain.c moveloop_core() and
// display.c flush_screen() reach it only when disp.time_botl is set while
// disp.botl and disp.botlx are both clear, which is the turn counter moving
// with nothing else marked dirty.
//
// The gb.bot_disabled test at 276-278 returns before disp.time_botl is
// cleared, exactly as bot() does above; suppress_map_output() covers the save,
// restore and hangup states this port does not enter.
export async function timebot() {
    timebot_now();
}

// timebot()'s whole body; see bot_now().
export function timebot_now() {
    if (game.gb?.bot_disabled === true)
        return;
    if (game.flags?.time && game.iflags?.status_updates !== false) {
        // VIA_WINDOWPORT() is true for the tty: wintty.c sets both
        // WC2_HILITE_STATUS and WC2_FLUSH_STATUS in tty_procs.wincap2, so C
        // takes stat_update_time() rather than falling back to whole bot().
        _beginStatusHilitePass('time');
        try {
            _deliverStatusTime();
            _stat_update_time();
        } finally {
            game._statusHiliteOnlyField = null;
        }
    }
    if (game.disp) game.disp.time_botl = false;
}

// C ref: botl.c stat_update_time() (1284-1299). It refreshes blstats[BL_TIME]
// alone and flushes the status window. Every other field keeps the
// status_vals[] string the last full status pass left there, so wintty.c
// make_things_fit() and render_status() lay the row out again from those
// cached strings with only BL_TIME's own length changed.
//
// game._renderedStatusLayouts is this port's status_vals[]: bot() stores the
// field list it rendered each row from, and rendering that list again with
// BL_TIME's entry replaced is the same re-layout. A field that flows keeps its
// text and moves by the difference; BL_VERS and a three-row BL_CONDITION are
// placed from the row's width instead and so do not move at all.
function _stat_update_time() {
    const rendered = game._renderedStatusLayouts;
    // Before the first full status pass there is no cached text to keep.
    // moveloop_preamble() sets disp.botlx, so a full pass always precedes the
    // first turn that can set disp.time_botl, and C's blstats[] is likewise
    // unpopulated until then.
    let layouts;
    if (!rendered) {
        layouts = statusLayouts();
    } else {
        // wintty.c make_things_fit() restarts its shrink ladder at every
        // BL_FLUSH, including the one stat_update_time() requests. Re-layout
        // the time-bearing row from the last core capacity snapshot; the
        // other row(s) have no field update and keep their cached values.
        layouts = [...rendered];
        const timeRow = layouts.length - 1;
        let refreshed;
        game._statusTimeOnlyRefit = true;
        try {
            if (layouts.length === 2) {
                const capacity = game._statusCapacitySnapshot
                    ?? near_capacity(game);
                refreshed = _statusLine2Layout(capacity);
            } else if (layouts.length === 3) {
                refreshed = _statusLine3DetailsLayout();
            }
        } finally {
            game._statusTimeOnlyRefit = false;
        }
        if (refreshed?.fields && layouts[timeRow]?.fields) {
            const freshByOwner = new Map();
            for (const field of refreshed.fields) {
                const key = field.kind === 'condition' ? 'condition'
                    : field.kind === 'capacity-padding' ? 'capacity-padding'
                        : field.owner?.field;
                if (key) freshByOwner.set(key, field);
            }
            const cachedFields = layouts[timeRow].fields;
            const timeField = freshByOwner.get('time');
            let fields = cachedFields.map((field) => {
                const key = field.kind === 'condition' ? 'condition'
                    : field.kind === 'capacity-padding' ? 'capacity-padding'
                        : field.owner?.field;
                // stat_update_time() updates only BL_TIME. Keep the rest of
                // the last supplied status values unless the wider counter
                // makes this row overflow and invokes make_things_fit().
                if (key === 'dungeon-level' && field.text?.startsWith('Dl:')
                    && !freshByOwner.get(key)?.text?.startsWith('Dl:')) {
                    // make_things_fit() first undoes the last flush's
                    // shrink_dlvl(1) with shrink_dlvl(0) (_statusLevelShown()).
                    return { ...field, text: `Dlvl${field.text.slice(2)}` };
                }
                return key === 'time' ? (timeField ?? field) : field;
            });
            const nominalWidth = (list) => list.reduce(
                (width, field) => width + (field.text?.length ?? 0), 0,
            );
            if (nominalWidth(fields) > TTY_STATUS_WIDTH) {
                // C restarts its shrink ladder at BL_FLUSH. Reuse only the
                // fields that ladder can shorten; keep core status values
                // from the previous update, even when the world changed
                // during an animation frame.
                fields = fields.map((field) => {
                    const key = field.kind === 'condition' ? 'condition'
                        : field.kind === 'capacity-padding'
                            ? 'capacity-padding' : field.owner?.field;
                    return ['condition', 'capacity-padding',
                        'carrying-capacity', 'dungeon-level'].includes(key)
                        ? (freshByOwner.get(key) ?? field)
                        : field;
                });
                const padding = freshByOwner.get('capacity-padding');
                const conditionIndex = fields.findIndex(
                    (field) => field.kind === 'condition',
                );
                if (padding && conditionIndex >= 0
                    && !cachedFields.some(
                        (field) => field.kind === 'capacity-padding',
                    )) {
                    fields.splice(conditionIndex, 0, padding);
                }
            }
            const hungerX = layouts[timeRow].hungerX ?? null;
            const { row } = _renderStatusFields(fields, hungerX);
            layouts[timeRow] = { ...row.finish(), fields, hungerX };
        }
    }
    // stat_update_time() sends BL_TIME when its value changed and always
    // sends BL_FLUSH.
    game._statusNotified = new Set();
    try {
        _collectStatusHilites(layouts, 'time');
        _statusFlush(layouts, false);
    } finally {
        game._statusNotified = null;
    }
    _recordRenderedStatus(layouts);
    tty_status_paint(game?.nhDisplay, game);
    _applyScreenOverlay(game?.nhDisplay);
}

// Bounded display.c reset_glyphmap field access for wizcmds.c diagnostics.
export function glyphmap_base_fields(glyph, state = game) {
    return map_glyphinfo(glyph, state, { rawGlyphmap: true });
}


// C ref: botl.c status-highlight editing family. Configured thresholds and
// condition writes live only in iflags.status_hilites; gb.status_hilite_str
// is C's temporary menu list and retains the threshold object identity.
const {
    ANY_STR, ANY_INT, ANY_UINT, ANY_LONG, ANY_ULONG, ANY_IPTR, ANY_UPTR,
    ANY_LPTR, ANY_ULPTR, ANY_MASK32, BL_FLUSH, BL_TITLE, BL_SCORE,
    BL_CONDITION, BL_CAP, BL_HUNGER, BL_ALIGN, BL_TIME, BL_AC, BL_HP,
    BL_TH_NONE, BL_TH_VAL_PERCENTAGE, BL_TH_VAL_ABSOLUTE,
    BL_TH_UPDOWN, BL_TH_CONDITION, BL_TH_TEXTMATCH, BL_TH_ALWAYS_HILITE,
    BL_TH_CRITICALHP, EQ_VALUE, LT_VALUE, LE_VALUE, GE_VALUE, GT_VALUE,
    NO_LTEQGT, HL_NONE, HL_DIM, HL_ITALIC, HL_BLINK, PICK_ONE, PICK_ANY,
} = statusConstants;
const BL_VERS = STATUS_FIELDS.find(row => row.name === 'version').fld;
const statusField = fld => STATUS_FIELDS.find(row => row.fld === fld);
// C ref: botl.c initblstats[fld].  The hilite code indexes the table by a
// statusfields value although the table lists version (BL_VERS, 26) before
// weapon, armor and terrain (23..25), so names, types and idxmax for those
// four come from the row at that position: initblstats[BL_VERS] is terrain's.
const initblstat = fld => STATUS_FIELDS[fld];

// C ref: botl.c s_to_anything(). Every arm reads atol() or atoi(), and
// atoi() is atol()'s low 32 bits, so one atol() result feeds the target union
// member's width; pointer members write the pointed-to value.
export function s_to_anything(a, buf, type) {
    if (buf == null || a == null) return;
    const wide = atol(buf);
    const int = Number(BigInt.asIntN(32, wide));
    switch (type) {
    case ANY_LONG: a.a_long = wide; break;
    case ANY_INT: a.a_int = int; break;
    case ANY_UINT: a.a_uint = int >>> 0; break;
    case ANY_ULONG: case ANY_MASK32: a.a_ulong = BigInt.asUintN(64, wide); break;
    case ANY_IPTR: if (a.a_iptr) a.a_iptr.value = int; break;
    case ANY_UPTR: if (a.a_uptr) a.a_uptr.value = int >>> 0; break;
    case ANY_LPTR: if (a.a_lptr) a.a_lptr.value = wide; break;
    case ANY_ULPTR: if (a.a_ulptr) a.a_ulptr.value = BigInt.asUintN(64, wide); break;
    default: a.a_void = null; break;
    }
}
export function split_clridx(idx) {
    return { color: idx & 0xFF, attrib: (idx >> 8) & 0xFF };
}
export function hlattr2attrname(attrib, buf = '', bufsz = statusConstants.BUFSZ) {
    if (!attrib || buf === null) return null;
    if (attrib === HL_NONE) return 'normal';
    const bits = [[HL_BOLD, 'bold'], [HL_DIM, 'dim'], [HL_ITALIC, 'italic'],
        [HL_ULINE, 'underline'], [HL_BLINK, 'blink'], [HL_INVERSE, 'inverse']];
    const text = bits.filter(([bit]) => attrib & bit).map(([, name]) => name).join('+');
    return text.length < bufsz - 1 ? text : buf;
}
export function conditionbitmask2str(mask) {
    if (!mask) return '';
    let alias = null;
    for (const row of STATUS_CONDITION_ALIASES.slice(1)) if (row.mask === mask) alias = row.name;
    const text = STATUS_CONDITIONS.filter(row => row.mask & mask).map(row => row.text).join('+');
    return text && alias ? alias : text;
}
function hiliteMenu(state, spec, helpers) {
    return helpers?.selectMenu ? helpers.selectMenu(spec) : select_menu(state, spec);
}
function hilitePicks(selection) {
    if (selection == null) return null;
    return (Array.isArray(selection) ? selection : [selection]).map(p => typeof p === 'object' ? p.value : p);
}
function hiliteItem(text, value, accelerator) {
    return { text, value, selector: accelerator, attr: ATR_NONE, color: NO_COLOR };
}
async function hiliteLine(state, prompt, helpers) {
    return helpers?.getlin ? helpers.getlin(prompt) : getlin(prompt, state);
}
async function hiliteMessage(state, message, helpers) {
    return helpers?.pline ? helpers.pline(message) : ttyPline(message, state);
}
export async function query_arrayvalue(state, query, arr, min, max, helpers) {
    const adj = min > 0 ? 1 : max;
    const items = [];
    for (let i = min; i < max; ++i) if (arr[i]) items.push(hiliteItem(arr[i], i + adj));
    const picks = hilitePicks(await hiliteMenu(state, { items, title: query, how: PICK_ONE }, helpers));
    return picks?.length ? picks[0] - adj : min - 1;
}
export async function query_conditions(state, helpers) {
    const picks = hilitePicks(await hiliteMenu(state, {
        items: STATUS_CONDITIONS.map(row => hiliteItem(row.text, row.mask)),
        title: 'Choose status conditions', how: PICK_ANY,
    }, helpers));
    return picks?.reduce((mask, id) => mask | id, 0) ?? 0;
}
export function reset_status_hilites(state = game) {
    if (state.iflags?.hilite_delta) {
        const size = Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1;
        state.gb.status_hilite_times = [
            Array(size).fill(0), Array(size).fill(0),
        ];
        state.gu ??= {};
        state.gu.update_all = true;
    }
    state.disp ??= {};
    state.disp.botlx = true;
}
export function status_hilite_add_threshold(state, fld, hilite) {
    if (!hilite) return;
    // Membership in this source threshold list represents hilite.set TRUE;
    // the renderer and previous/current banks share these same rule objects.
    state.iflags.status_hilites.push({ ...hilite, field: statusField(fld).key,
        style: { ...hilite.style } });
}
export function status_hilite2str(rule) {
    if (!rule) return null;
    const row = initblstat(STATUS_FIELDS.find(f => f.key === rule.field).fld);
    const rel = rule.relation;
    let behavior = '';
    if (rule.behavior === 'percentage' || rule.behavior === 'absolute') {
        // C reads value.a_int here even for an ANY_LONG threshold.
        const value = Number(BigInt.asIntN(32, BigInt(rule.value ?? 0)));
        if (['<', '<=', '=', '>=', '>'].includes(rel)) behavior = `${rel}${value}${rule.behavior === 'percentage' ? '%' : ''}`;
        else if (rule.behavior === 'percentage') {
            sync_impossible('hl->behavior=percentage, rel error', game);
        } else {
            sync_impossible('hl->behavior=absolute, rel error', game);
        }
    } else if (rule.behavior === 'changed') {
        if (rel === '<') behavior = 'down';
        else if (rel === '>') behavior = 'up';
        else if (rel === '=') behavior = 'changed';
        else sync_impossible('hl->behavior=updown, rel error', game);
    } else if (rule.behavior === 'text') {
        if (rel === '=' && rule.text) behavior = rule.text;
        else {
            sync_impossible(
                'hl->behavior=textmatch, rel or textmatch error', game);
        }
    } else if (rule.behavior === 'condition') {
        if (rel === '=') behavior = conditionbitmask2str(rule.value);
        else sync_impossible('hl->behavior=condition, rel error', game);
    } else if (rule.behavior === 'always') behavior = 'always';
    else if (rule.behavior === 'critical') behavior = 'criticalhp';
    let color = (clr2colorname(rule.style.color) ?? '').replaceAll(' ', '-');
    if (rule.style.attrib !== HL_UNDEF) {
        const attr = hlattr2attrname(rule.style.attrib);
        if (attr !== null) color += `&${attr}`;
    }
    return truncateByteString(`${row.name}/${behavior}/${color}`, statusConstants.BUFSZ - 1);
}
export function status_hilite_linestr_done(state = game) {
    state.gb.status_hilite_str = [];
}
export function status_hilite_linestr_add(state, fld, hl, mask, str) {
    const lines = state.gb.status_hilite_str;
    lines.push({ id: lines.length + 1, fld, hl, mask,
        str: fld === BL_TITLE ? str : str.replaceAll(' ', '') });
}
export function status_hilite_linestr_countfield(state, fld) {
    return (state.gb?.status_hilite_str ?? []).filter(row => fld === BL_FLUSH || row.fld === fld).length;
}
export function status_hilite_linestr_gather_conditions(state) {
    const groups = [];
    for (const row of STATUS_CONDITIONS) {
        const colors = new Set();
        let attrib = HL_UNDEF;
        for (const rule of state.iflags?.status_hilites ?? []) {
            if (rule.field !== 'condition' || !rule.conditions.includes(row.option)) continue;
            if (rule.style.clearAttributes) attrib = HL_UNDEF;
            attrib |= rule.style.attrib;
            if (rule.style.color !== null) colors.add(rule.style.color);
        }
        const color = colors.size ? Math.min(...colors) : NO_COLOR;
        attrib = attrib === HL_UNDEF ? HL_NONE : attrib & ~HL_NONE;
        if (color === NO_COLOR && attrib === HL_NONE) continue;
        const key = color | (attrib << 8);
        const group = groups.find(g => g.key === key);
        if (group) group.mask |= row.mask;
        else groups.push({ key, mask: row.mask, color, attrib });
    }
    for (const { mask, color, attrib } of groups) {
        const attr = hlattr2attrname(attrib);
        const text = `condition/${conditionbitmask2str(mask)}/${clr2colorname(color).replaceAll(' ', '-')}${attr === null ? '' : `&${attr}`}`;
        status_hilite_linestr_add(state, BL_CONDITION, null, mask, text);
    }
}
export function status_hilite_linestr_gather(state = game) {
    status_hilite_linestr_done(state);
    for (const row of [...STATUS_FIELDS].sort((a, b) => a.fld - b.fld)) {
        for (const rule of state.iflags?.status_hilites ?? []) {
            if (rule.field === row.key && rule.field !== 'condition') status_hilite_linestr_add(state, row.fld, rule, 0, status_hilite2str(rule));
        }
    }
    status_hilite_linestr_gather_conditions(state);
}
export function count_status_hilites(state = game) {
    status_hilite_linestr_gather(state);
    const count = status_hilite_linestr_countfield(state, BL_FLUSH);
    status_hilite_linestr_done(state);
    return count;
}
export async function status_hilite_menu_choose_field(state, helpers) {
    const hasScore = state.iflags.status_hilites.some(r => r.field === 'score');
    const picks = hilitePicks(await hiliteMenu(state, {
        // C uses table index+1 here, unlike the outer menu's fld+1.
        items: STATUS_FIELDS.flatMap((row, i) => row.fld === BL_SCORE && !hasScore ? [] : [hiliteItem(row.name, i + 1)]),
        title: 'Select a hilite field:', how: PICK_ONE,
    }, helpers));
    return picks?.length ? picks[0] - 1 : BL_FLUSH;
}
export async function status_hilite_menu_choose_behavior(state, fld, helpers) {
    const row = initblstat(fld);
    if (!row) return BL_TH_NONE;
    const items = [];
    const add = (text, value, key) => items.push(hiliteItem(text, value, key));
    if (fld !== BL_CONDITION) add(`Always highlight ${row.name}`, BL_TH_ALWAYS_HILITE, 'a');
    if (fld === BL_CONDITION) add('Bitmask of conditions', BL_TH_CONDITION, 'b');
    if (fld !== BL_CONDITION && fld !== BL_VERS) add(`${row.name} value changes`, BL_TH_UPDOWN, 'c');
    if (fld !== BL_CAP && fld !== BL_HUNGER && [ANY_INT, ANY_LONG].includes(row.type)) add('Number threshold', BL_TH_VAL_ABSOLUTE, 'n');
    if (row.idxmax >= 0) add('Percentage threshold', BL_TH_VAL_PERCENTAGE, 'p');
    if (fld === BL_HP) add(`Highlight critically low ${row.name}`, BL_TH_CRITICALHP, 'C');
    if (row.type === ANY_STR || fld === BL_CAP || fld === BL_HUNGER) add(`${row.name} text match`, BL_TH_TEXTMATCH, 't');
    if (items.length === 1) return items[0].value;
    const picks = hilitePicks(await hiliteMenu(state, { items, title: `Select ${row.name} field hilite behavior:`, how: PICK_ONE, emptyValue: BL_TH_NONE }, helpers));
    return picks?.length ? picks[0] : picks === null ? BL_TH_NONE - 1 : BL_TH_NONE;
}
export async function status_hilite_menu_choose_updownboth(state, fld, str, ltok, gtok, helpers) {
    const items = [];
    const add = (text, rel) => items.push(hiliteItem(text, 10 + rel));
    if (ltok) {
        add(str != null ? `${fld === BL_AC ? 'Better (lower)' : 'Less'} than ${str}` : 'Value goes down', LT_VALUE);
        if (str != null) add(`${str} or ${fld === BL_AC ? 'better (lower)' : 'less'}`, LE_VALUE);
    }
    add(str != null ? `Exactly ${str}` : 'Value changes', EQ_VALUE);
    if (gtok) {
        if (str != null) add(`${str} or ${fld === BL_AC ? 'worse (higher)' : 'more'}`, GE_VALUE);
        add(str != null ? `${fld === BL_AC ? 'Worse (higher)' : 'More'} than ${str}` : 'Value goes up', GT_VALUE);
    }
    const picks = hilitePicks(await hiliteMenu(state, { items, title: `Select field ${initblstat(fld).name} value:`, how: PICK_ONE }, helpers));
    return picks?.length ? picks[0] - 10 : NO_LTEQGT;
}

// C's labels become phases so each retry returns to the same source prompt.
export async function status_hilite_menu_add(state, origfld, helpers) {
    let fld, row, behavior, rule, cond = 0, colorqry = '', attrqry = '';
    let retry = 0, phase = 'field';
    const relText = rel => rel === LT_VALUE ? '<' : rel === LE_VALUE ? '<=' : rel === GT_VALUE ? '>' : rel === GE_VALUE ? '>=' : rel === EQ_VALUE ? '=' : '';
    for (;;) {
        if (phase === 'field') {
            fld = origfld === BL_FLUSH ? await status_hilite_menu_choose_field(state, helpers) : origfld;
            if (fld === BL_FLUSH) return false;
            row = initblstat(fld);
            rule = { field: statusField(fld).key, behavior: 'none', relation: '=', value: 0, text: '', style: {} };
            colorqry = attrqry = '';
            phase = 'behavior';
        }
        if (phase === 'behavior') {
            behavior = await status_hilite_menu_choose_behavior(state, fld, helpers);
            if (behavior === BL_TH_NONE - 1) return false;
            if (behavior === BL_TH_NONE) {
                if (origfld === BL_FLUSH) { phase = 'field'; continue; }
                return false;
            }
            rule.behavior = behavior === BL_TH_ALWAYS_HILITE ? 'always' : behavior === BL_TH_UPDOWN ? 'changed'
                : behavior === BL_TH_TEXTMATCH ? 'text' : behavior === BL_TH_VAL_PERCENTAGE ? 'percentage'
                    : behavior === BL_TH_VAL_ABSOLUTE ? 'absolute' : behavior === BL_TH_CRITICALHP ? 'critical' : 'condition';
            phase = 'value';
        }
        if (phase === 'value') {
            if (retry++ > 5) {
                await hiliteMessage(state, "That's enough tries.", helpers);
                return false;
            }
            if ([BL_TH_VAL_PERCENTAGE, BL_TH_VAL_ABSOLUTE].includes(behavior)) {
                const percent = behavior === BL_TH_VAL_PERCENTAGE;
                const answer = await hiliteLine(state, `Enter ${percent ? 'percentage ' : ''}value for ${row.name} threshold:`, helpers);
                if (!answer || answer[0] === '\x1b' || !answer.replace(/^[ \t]+|[ \t]+$/gu, '')) { phase = 'behavior'; continue; }
                // C's trimspaces() drops trailing blanks from inbuf but only
                // skips the leading ones, so inbuf, which the relation menu
                // below quotes, keeps them; `input` is inbuf after `lead`.
                const lead = answer.match(/^[ \t]*/u)[0];
                let input = answer.replace(/^[ \t]+|[ \t]+$/gu, ''), numstart = input, relation = NO_LTEQGT;
                const comparison = input.match(/^(>=|<=|>|<|=)/u);
                if (comparison) {
                    relation = ({ '>': GT_VALUE, '>=': GE_VALUE, '<': LT_VALUE, '<=': LE_VALUE, '=': EQ_VALUE })[comparison[0]];
                    numstart = numstart.slice(comparison[0].length);
                    input = ' '.repeat(comparison[0].length) + numstart;
                }
                // C accepts a '-' or else a '+' before the digits, not both.
                const sign = numstart[0] === '-' ? '-' : '';
                if (numstart[0] === '+') {
                    input = input.slice(0, input.length - numstart.length) + ' ' + numstart.slice(1);
                    numstart = numstart.slice(1);
                }
                const digits = sign + (numstart.slice(sign.length).match(/^\d*/u)?.[0] ?? '');
                const tail = numstart.slice(digits.length);
                if (tail[0] === '%') {
                    if (!percent) {
                        await hiliteMessage(state, 'Not expecting a percentage.', helpers);
                        phase = 'behavior'; continue;
                    }
                    input = input.slice(0, input.length - tail.length);
                    numstart = digits;
                } else if (tail) {
                    await hiliteMessage(state, `"${tail}" is not a recognized number.`, helpers);
                    continue;
                }
                if (!/\d/u.test(digits)) {
                    await hiliteMessage(state, 'Is that an invisible number?', helpers); continue;
                }
                const aval = {};
                const dt = percent ? ANY_INT : row.type;
                s_to_anything(aval, numstart, dt);
                const value = dt === ANY_LONG ? aval.a_long : aval.a_int;
                const op = relText(relation);
                if (percent) {
                    if (row.idxmax === -1) {
                        await hiliteMessage(state, `Field '${row.name}' does not support percentage values.`, helpers);
                        behavior = BL_TH_VAL_ABSOLUTE; rule.behavior = 'absolute'; continue;
                    }
                    if ((value < 0 && (value !== -1 || relation !== GT_VALUE)) || (value === 0 && relation === LT_VALUE)
                        || (value === 100 && relation === GT_VALUE) || (value > 100 && (value !== 101 || relation !== LT_VALUE))) {
                        await hiliteMessage(state, `'${op}${value}%' is not a valid percent value.`, helpers); continue;
                    }
                    if (!numstart.includes('%')) { numstart += '%'; input += '%'; }
                } else if (value < (dt === ANY_INT && fld === BL_AC ? -128 : relation === GT_VALUE ? -1 : relation === LT_VALUE ? 1 : 0)) {
                    await hiliteMessage(state, `hilite_status threshold '${op}${value}' is out of range`, helpers); continue;
                }
                if (relation === NO_LTEQGT) {
                    relation = await status_hilite_menu_choose_updownboth(state, fld, lead + input,
                        value > 0 || (dt === ANY_INT && fld === BL_AC), !percent || value < 100, helpers);
                    if (relation === NO_LTEQGT) continue;
                }
                const text = `${relation === LT_VALUE ? 'less than ' : relation === GT_VALUE ? 'more than ' : ''}${numstart}${relation === LE_VALUE ? ' or less' : relation === GE_VALUE ? ' or more' : ''}`;
                colorqry = `Choose a color for when ${row.name} is ${text}:`;
                attrqry = `Choose attribute for when ${row.name} is ${text}:`;
                rule.relation = relText(relation);
                rule.value = typeof value === 'bigint' && !Number.isSafeInteger(Number(value)) ? String(value) : Number(value);
            } else if (behavior === BL_TH_UPDOWN) {
                const rel = row.type === ANY_STR ? EQ_VALUE : await status_hilite_menu_choose_updownboth(state, fld, null, fld !== BL_TIME, true, helpers);
                if (rel === NO_LTEQGT) { phase = 'behavior'; continue; }
                const text = rel === EQ_VALUE ? 'changes' : rel === LT_VALUE ? 'decreases' : 'increases';
                colorqry = `Choose a color for when ${row.name} ${text}:`;
                attrqry = `Choose attribute for when ${row.name} ${text}:`;
                rule.relation = relText(rel);
            } else if (behavior === BL_TH_CONDITION) {
                cond = await query_conditions(state, helpers);
                if (!cond) {
                    if (origfld === BL_FLUSH) { phase = 'field'; continue; }
                    return false;
                }
                colorqry = `Choose a color for conditions ${conditionbitmask2str(cond)}:`;
                attrqry = `Choose attribute for conditions ${conditionbitmask2str(cond)}:`;
            } else if (behavior === BL_TH_TEXTMATCH) {
                const choose = [BL_CAP, BL_ALIGN, BL_HUNGER, BL_TITLE].includes(fld);
                const query = `${choose ? 'Choose' : 'Enter'} ${row.name} text value to match:`;
                if (choose) {
                    let values, min = 0;
                    if (fld === BL_CAP) { values = enc_stat; min = 1; }
                    else if (fld === BL_ALIGN) values = ['chaotic', 'neutral', 'lawful'];
                    else if (fld === BL_HUNGER) values = ['Satiated', null, 'Hungry', 'Weak', 'Fainting', 'Fainted', 'Starved'];
                    else {
                        values = [];
                        for (const rank of state.urole.rank) {
                            const male = `"${rank.m}"`, female = rank.f ? `"${rank.f}"` : '';
                            const both = female ? `${state.flags.female ? female : male} or ${state.flags.female ? male : female}` : '';
                            if (state.flags.female && female) values.push(female);
                            values.push(male);
                            if (!state.flags.female && female) values.push(female);
                            if (both) values.push(truncateByteString(both, 79));
                        }
                        values.push('"none of the above (polymorphed)"');
                    }
                    const selected = await query_arrayvalue(state, query, values, min, values.length, helpers);
                    if (selected < min) { phase = 'behavior'; continue; }
                    rule.text = values[selected];
                } else {
                    const text = await hiliteLine(state, query, helpers);
                    if (!text || text[0] === '\x1b') { phase = 'behavior'; continue; }
                    if (textBytes(text).length >= 80) return false;
                    rule.text = text;
                }
                rule.relation = '=';
                colorqry = `Choose a color for when ${row.name} is '${rule.text}':`;
                attrqry = `Choose attribute for when ${row.name} is '${rule.text}':`;
            } else if (behavior === BL_TH_ALWAYS_HILITE) {
                colorqry = `Choose a color to always hilite ${row.name}:`;
                attrqry = `Choose attribute to always hilite ${row.name}:`;
            }
            phase = 'color';
        }
        const color = await query_color(state, colorqry, NO_COLOR, helpers);
        if (color === -1) { phase = behavior === BL_TH_ALWAYS_HILITE ? 'behavior' : 'value'; continue; }
        const attrib = await query_attr(state, attrqry, 0, helpers);
        if (attrib === -1) continue;
        rule.style = { color, attrib };
        if (behavior === BL_TH_CONDITION) {
            state.iflags.status_hilites.push({ field: 'condition',
                conditions: STATUS_CONDITIONS.filter(row => row.mask & cond).map(row => row.option),
                style: { color, attrib: attrib === HL_NONE ? HL_UNDEF : attrib, clearAttributes: attrib === HL_NONE } });
            const attr = hlattr2attrname(attrib);
            await hiliteMessage(state, `Added hilite condition/${conditionbitmask2str(cond)}/${clr2colorname(color).replaceAll(' ', '-')}${attr === null ? '' : `&${attr}`}`, helpers);
        } else {
            if (fld === BL_TITLE && lcase(rule.text).includes(' or ')) {
                const index = lcase(rule.text).indexOf(' or '), tail = rule.text.slice(index + 4);
                rule.text = rule.text.slice(0, index);
                status_hilite_add_threshold(state, fld, rule);
                await hiliteMessage(state, `Added hilite ${status_hilite2str(rule)}`, helpers);
                rule.text = tail;
            }
            status_hilite_add_threshold(state, fld, rule);
            await hiliteMessage(state, `Added hilite ${status_hilite2str(rule)}`, helpers);
        }
        reset_status_hilites(state);
        return true;
    }
}
export function status_hilite_remove(state, id) {
    const line = state.gb?.status_hilite_str?.find(row => row.id === id);
    if (!line) return false;
    if (line.fld === BL_CONDITION) {
        const removed = STATUS_CONDITIONS.filter(row => row.mask & line.mask).map(row => row.option);
        for (const rule of state.iflags.status_hilites) if (rule.field === 'condition') rule.conditions = rule.conditions.filter(name => !removed.includes(name));
        return true;
    }
    const index = state.iflags.status_hilites.indexOf(line.hl);
    if (index < 0) return false;
    state.iflags.status_hilites.splice(index, 1);
    // C gb.blstats[0/1][fld].hilite_rule and time: discard a selected rule
    // before its threshold node is freed, and clear its timer in both banks.
    if (state.gb.status_hilite_rule?.[0]?.[line.fld] === line.hl) {
        state.gb.status_hilite_times ??= [
            Array(Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1).fill(0),
            Array(Math.max(...STATUS_FIELDS.map(row => row.fld)) + 1).fill(0),
        ];
        for (let i = 0; i < 2; ++i) {
            state.gb.status_hilite_rule[i][line.fld] = null;
            state.gb.status_hilite_times[i][line.fld] = 0;
        }
    }
    return true;
}
export async function status_hilite_menu_fld(state, fld, helpers) {
    let count = status_hilite_linestr_countfield(state, fld);
    if (!count) {
        if (!await status_hilite_menu_add(state, fld, helpers)) return false;
        status_hilite_linestr_done(state);
        status_hilite_linestr_gather(state);
        count = status_hilite_linestr_countfield(state, fld);
    }
    const items = count ? state.gb.status_hilite_str.filter(row => row.fld === fld).map(row => hiliteItem(row.str, row.id)) : [`No current hilites for ${initblstat(fld).name}`];
    items.push('');
    if (count) items.push(hiliteItem('Remove selected hilites', -1, 'X'));
    if (fld !== BL_SCORE) items.push(hiliteItem('Add new hilites', -2, 'Z'));
    const picks = hilitePicks(await hiliteMenu(state, { items, title: `Current ${initblstat(fld).name} hilites:`, how: PICK_ANY }, helpers));
    let acted = false;
    if (picks?.length) {
        if (picks.includes(-1)) for (const id of picks) if (id > 0 && status_hilite_remove(state, id)) acted = true;
        if (picks.includes(-2)) while (await status_hilite_menu_add(state, fld, helpers)) acted = true;
    }
    return acted;
}
export async function status_hilites_viewall(state, helpers) {
    const lines = state.gb.status_hilite_str.map(row => `OPTIONS=hilite_status: ${truncateByteString(row.str, statusConstants.BUFSZ - 'OPTIONS=hilite_status: '.length - 2)}`);
    if (helpers?.displayTextWindow) await helpers.displayTextWindow(lines);
    else await displayTtyTextWindow(state, lines);
}
export async function status_hilite_menu(state = game, helpers) {
    let countall;
    for (;;) {
        status_hilite_linestr_gather(state);
        countall = status_hilite_linestr_countfield(state, BL_FLUSH);
        const items = [];
        if (countall) items.push(hiliteItem('View all hilites in config format', -1), '');
        for (const row of STATUS_FIELDS) {
            const count = status_hilite_linestr_countfield(state, row.fld);
            if (row.fld === BL_SCORE && !count) continue;
            items.push(hiliteItem((state.iflags?.menu_tab_sep ? `${row.name}\t` : `${row.name.padEnd(18)} `)
                + (count ? `(${count} defined)` : ''), row.fld + 1));
        }
        const picks = hilitePicks(await hiliteMenu(state, { items, title: 'Status hilites:', how: PICK_ONE }, helpers));
        let redo = false;
        if (picks?.length) {
            const fld = picks[0] - 1;
            if (fld < 0) await status_hilites_viewall(state, helpers);
            else if (await status_hilite_menu_fld(state, fld, helpers)) reset_status_hilites(state);
            redo = true;
        }
        countall = status_hilite_linestr_countfield(state, BL_FLUSH);
        status_hilite_linestr_done(state);
        if (!redo || state.iflags.debug_fuzzer) break;
    }
    if (countall > 0 && !state.iflags.hilite_delta) state.iflags.hilite_delta = 3;
    return true;
}
