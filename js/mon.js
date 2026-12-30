// mon.js -- Runtime monster turn state, and the removal lifecycle a monster
// runs when the hero kills it.
// C refs: mon.c movemon(), movemon_singlemon(), get_iter_mons(), hideunder(),
// m_in_air(), mnearto(),
// mon_animal_list(), mcalcmove(),
// mpickstuff(), curr_mon_load(), max_mon_load(), m_consume_obj(),
// pet_sanity_check(), sanity_check_single_mon(), mon_sanity_check(),
// m_poisongas_ok(), genus(), monlineu(), mm_2way_aggression(),
// mm_aggression(), mm_displacement(), zombie_maker(), zombie_form(), unstuck(),
// m_respond_shrieker(), m_respond_medusa(), m_respond(),
// qst_guardians_respond(), peacefuls_respond(), wake_nearto_core(),
// mon_leaving_level(), m_detach(), mlifesaver(), lifesaved_monster(),
// logdeadmon(), mondead(), corpse_chance(), make_corpse(), mondied(),
// monkilled(), killed(), xkilled() and adj_erinys(); mthrowu.c m_carrying();
// do_name.c safe_oname().

import { rm_doormask } from './game.js';
import {
    ACH_MEDU,
    A_CHAOTIC,
    A_NONE,
    ALLOW_BARS,
    ALLOW_DIG,
    ALLOW_M,
    ALLOW_MDISP,
    ALLOW_ROCK,
    ALLOW_SANCT,
    ALLOW_SSM,
    ALLOW_TM,
    ALLOW_TRAPS,
    ALLOW_U,
    ALLOW_WALL,
    ARTICLE_A,
    ARTICLE_NONE,
    ARTICLE_THE,
    ARTICLE_YOUR,
    BOLT_LIM,
    QBUFSZ,
    BUSTDOOR,
    COLNO,
    COULD_SEE,
    CORPSTAT_BURIED,
    CORPSTAT_FEMALE,
    CORPSTAT_HISTORIC,
    CORPSTAT_INIT,
    CORPSTAT_MALE,
    CORPSTAT_NONE,
    NC_SHOW_MSG,
    NC_VIA_WAND_OR_SPELL,
    DOOR,
    D_CLOSED,
    D_LOCKED,
    D_NODOOR,
    D_TRAPPED,
    EXACT_NAME,
    engulfing_u,
    FIRE_RES,
    COLD_RES,
    SLEEP_RES,
    DISINT_RES,
    SHOCK_RES,
    STONE_RES,
    FULL_MOON,
    G_GENOD,
    GPCOORDS_COMFULL,
    GPCOORDS_MAP,
    GPCOORDS_NONE,
    GPCOORDS_SCREEN,
    INTRINSIC,
    KILLED_BY_AN,
    LL_KILLEDPET,
    MGIVENNAME,
    has_mcorpsenm,
    has_egd,
    has_edog,
    has_emin,
    has_epri,
    has_eshk,
    has_mgivenname,
    has_oname,
    In_endgame,
    Is_astralevel,
    I_SPECIAL,
    IS_FOUNTAIN,
    IS_WATERWALL,
    LEAVESTATUE,
    is_pit,
    ismnum,
    LL_CONDUCT,
    LL_ACHIEVE,
    LL_UMONST,
    LS_MONSTER,
    MAX_CARR_CAP,
    MAXMONNO,
    M_AP_FURNITURE,
    M_AP_MONSTER,
    M_AP_NOTHING,
    M_AP_OBJECT,
    M_AP_TYPE,
    M_AP_TYPMASK,
    M_POISONGAS_BAD,
    M_POISONGAS_MINOR,
    M_POISONGAS_OK,
    MFAST,
    MIGR_APPROX_XY,
    MIGR_RANDOM,
    MON_DETACH,
    MON_ENDGAME_MIGR,
    MON_ENDGAME_FREE,
    MON_OBLITERATE,
    MON_FLOOR,
    MON_OFF_MAP_BITS,
    TERRAIN_FALLOUT_MASK,
    candrown_vs_liquid,
    nonflyer_vs_liquid,
    MON_LIMBO,
    MON_MIGRATING,
    MON_OFFMAP,
    MOAT,
    Is_waterlevel,
    OBJ_AT,
    MSLOW,
    NATTK,
    NEUTRAL,
    NOGARLIC,
    NO_MM_FLAGS,
    NORMAL_SPEED,
    NOTONL,
    OBJ_BURIED,
    OBJ_FLOOR,
    OBJ_MINVENT,
    ONAME_NO_FLAGS,
    OPENDOOR,
    POISON_RES,
    POOL,
    RLOC_MSG,
    RLOC_NOMSG,
    ROOM,
    SHOPBASE,
    STRAT_WAITFORU,
    STRAT_WAITMASK,
    PLNMSG_GROWL,
    PLNMSG_HIDE_UNDER,
    SUPPRESS_SADDLE,
    SUPPRESS_INVISIBLE,
    SUPPRESS_IT,
    SUPPRESS_HALLUCINATION,
    SUPPRESS_NAME,
    AUGMENT_IT,
    TAINT_AGE,
    TEMPLE,
    TELEPAT,
    thats_enough_tries,
    UNLOCKDOOR,
    WATER,
    LAVAPOOL,
    LAVAWALL,
    ROWNO,
    STOMACH,
    IN_SIGHT,
    W_AMUL,
    W_ARM,
    W_ARMG,
    W_SADDLE,
    WT_HUMAN,
    XKILL_GIVEMSG,
    XKILL_NOCONDUCT,
    XKILL_NOCORPSE,
    XKILL_NOMSG,
    PARKEDMONSTER,
    helpless,
    u_at,
    Upolyd,
    plur,
    uhis,
} from './const.js';
import {
    is_pool,
    is_lava,
    is_pool_or_lava,
} from './dbridge.js';
import { isok } from './cmd_isok.js';
import { get_mleash, leashable, m_unleash, um_dist } from './apply.js';
import { artifact_exists, artifactTouchable } from './artifact.js';
import { night } from './calendar.js';
import {
    docrt,
    flash_glyph_at,
    glyph_is_invisible,
    mon_to_glyph,
    newsym,
    newsym_async,
    newsymOffMapImpossible,
    newsymReportsOffMap,
    see_monsters_async,
    shieldeff,
    swallowed,
    unmap_object,
} from './display.js';
import {
    Amonnam,
    a_monnam,
    free_mgivenname,
    hliquid,
    Mgender,
    Monnam,
    mon_nam,
    mon_pmname,
    noit_mon_nam,
    oname,
    pmname,
    noname_monnam,
    x_monnam,
    y_monnam,
    minimal_monnam,
} from './do_name.js';
import { flooreffects, revive_corpse } from './do.js';
import { cursed_object_at, finish_meating, quickmimic } from './dogmove.js';
import {
    has_ceiling,
    In_W_tower_steps,
    ledger_no,
    level_difficulty_steps,
    on_level,
    On_W_tower_level,
    surface,
} from './dungeon.js';
import { del_engr_at, sengr_at } from './engrave.js';
import { ghod_hitsu, p_coaligned } from './priest.js';
import { record_achievement } from './insight.js';
import { quest_info, stinky_nemesis } from './questpgr.js';
import { in_rooms } from './rooms.js';
import { adjalign, ALIGNLIM } from './attrib.js';
import { experience, more_experienced, newexplevel } from './exper.js';
import { growl, maybe_gasp } from './sounds.js';
import { game } from './gstate.js';
import { removed_from_icebox } from './pickup.js';
import {
    disturb_buried_zombies,
    losehp,
    NODIAG,
    spoteffects,
    u_locomotion,
} from './hack.js';
import { dist2, online2, ordin, s_suffix, upstart, lcase } from './hacklib.js';
import {
    add_to_container,
    add_to_minv,
    delobj_async,
    nxtobj,
    obj_extract_self,
    stackobj,
    update_inventory,
    sobj_at,
} from './invent.js';
import {
    any_light_source,
    del_light_source,
    del_light_source_async,
    del_light_source_steps,
    new_light_source,
} from './light.js';
import { mkcorpstat } from './corpstat.js';
import { change_luck } from './moveloop_preamble.js';
import {
    freemcorpsenm,
    grow_up,
    is_home_elemental,
    mbirth_limit,
    mkclass_poly,
    newmonhp_steps,
} from './makemon.js';
import {
    discard_minvent,
    dmonsfree,
    isRogueLevel,
    makemon_runtime,
    permanentlyInvisible,
    set_mimic_sym,
} from './makemon_create.js';
import {
    count_wsegs,
    get_wormno,
    initworm,
    place_worm_tail_randomly_steps,
    place_wsegs,
    remove_worm,
    sanity_check_worm,
    worm_known,
    wormgone,
    wormno_sanity_check,
} from './worm.js';
import { expels, gazemu, m_next2u } from './mhitu.js';
import {
    always_hostile,
    amphibious,
    amorphous,
    attacktype,
    attacktype_fordmg,
    bigmonst,
    big_little_match,
    breathless,
    can_teleport,
    ceiling_hider,
    completelyburns,
    completelyrots,
    completelyrusts,
    dmgtype,
    dmgtype_fromattack,
    emits_light,
    flesh_petrifies,
    haseyes,
    has_head,
    humanoid,
    hides_under,
    is_female,
    is_giant,
    is_golem,
    is_clinger,
    is_displacer,
    is_floater,
    is_flyer,
    is_hider,
    is_animal,
    is_human,
    is_dwarf,
    is_elf,
    is_gnome,
    is_minion,
    is_mplayer,
    is_neuter,
    is_reviver,
    is_rider,
    is_swimmer,
    is_shapeshifter,
    is_male,
    is_orc,
    is_undead,
    is_unicorn,
    is_watch,
    is_vampshifter,
    is_vampire,
    is_were,
    likes_lava,
    locomotion,
    mindless,
    poly_when_stoned,
    Resists_Elem,
    touch_petrifies,
    monsndx,
    gender,
    needspick,
    name_to_mon,
    name_to_monclass,
    nohands,
    notake,
    noncorporeal,
    nonliving,
    on_fire,
    passes_bars,
    passes_walls,
    polyok,
    regenerates,
    resist_conflict,
    is_whirly,
    sticks,
    strongmonst,
    throws_rocks,
    tunnels,
    undead_to_corpse,
    unique_corpstat,
    unsolid,
    vegan,
    verysmall,
    set_mon_data,
    slimeproof,
    dead_species,
    olfaction,
} from './mondata.js';
import {
    AD_COLD,
    AD_DCAY,
    AD_DGST,
    AD_DRST,
    AD_ELEC,
    AD_FIRE,
    AD_POLY,
    AD_RBRE,
    AD_RUST,
    AD_SEDU,
    AD_SPEL,
    AD_SSEX,
    AD_STCK,
    AT_BOOM,
    AT_BREA,
    AT_ENGL,
    AT_EXPL,
    AT_HUGS,
    AT_MAGC,
    AT_WEAP,
    G_FREQ,
    G_NOCORPSE,
    G_UNIQ,
    M1_AMPHIBIOUS,
    M1_FLY,
    M1_REGEN,
    M1_SEE_INVIS,
    M1_TPORT,
    M1_TPORT_CNTRL,
    M2_COLLECT,
    M2_NOPOLY,
    M2_SHAPESHIFTER,
    MS_GUARDIAN,
    MS_LEADER,
    MS_NEMESIS,
    MZ_MEDIUM,
    NON_PM,
    PM_ABBOT,
    PM_ACOLYTE,
    PM_ARCHEOLOGIST,
    PM_ARCHON,
    PM_ATTENDANT,
    PM_BABY_PURPLE_WORM,
    PM_BARBARIAN,
    PM_CHAMELEON,
    PM_DOPPELGANGER,
    PM_GELATINOUS_CUBE,
    PM_GARGOYLE,
    PM_KILLER_BEE,
    PM_QUEEN_BEE,
    PM_BLACK_DRAGON,
    PM_BLACK_PUDDING,
    PM_BLACK_UNICORN,
    PM_BLUE_DRAGON,
    PM_BROWN_PUDDING,
    PM_CLAY_GOLEM,
    PM_DWARF_MUMMY,
    PM_DWARF_ZOMBIE,
    PM_ELF_MUMMY,
    PM_ELF_ZOMBIE,
    PM_ELF,
    PM_ERINYS,
    PM_CHIEFTAIN,
    PM_CLERIC,
    PM_CAVE_DWELLER,
    PM_DWARF,
    PM_ETTIN,
    PM_ETTIN_MUMMY,
    PM_ETTIN_ZOMBIE,
    PM_FLESH_GOLEM,
    PM_FOG_CLOUD,
    PM_GIANT_MUMMY,
    PM_GIANT,
    PM_GIANT_ZOMBIE,
    PM_GLASS_GOLEM,
    PM_GNOME_MUMMY,
    PM_GNOME_ZOMBIE,
    PM_GNOME,
    PM_GOLD_DRAGON,
    PM_GOLD_GOLEM,
    PM_GRAY_DRAGON,
    PM_GRAY_OOZE,
    PM_GRAY_UNICORN,
    PM_GREEN_DRAGON,
    PM_GREEN_SLIME,
    PM_GHOUL,
    PM_GUIDE,
    PM_HEZROU,
    PM_HIGH_CLERIC,
    PM_HEALER,
    PM_HUMAN,
    PM_HUMAN_MUMMY,
    PM_HUMAN_WEREJACKAL,
    PM_HUMAN_WERERAT,
    PM_HUMAN_WEREWOLF,
    PM_HUMAN_ZOMBIE,
    PM_GREMLIN,
    PM_IRON_GOLEM,
    PM_JABBERWOCK,
    PM_KOBOLD_MUMMY,
    PM_KOBOLD_ZOMBIE,
    PM_HUNTER,
    PM_APPRENTICE,
    PM_KNIGHT,
    PM_GIANT_MIMIC,
    PM_PYROLISK,
    PM_LARGE_MIMIC,
    PM_LEATHER_GOLEM,
    PM_LIZARD,
    PM_LONG_WORM,
    PM_MAIL_DAEMON,
    PM_MEDUSA,
    PM_MINOTAUR,
    PM_NURSE,
    PM_ORANGE_DRAGON,
    PM_ORC_MUMMY,
    PM_ORC,
    PM_ORC_ZOMBIE,
    PM_PAGE,
    PM_PAPER_GOLEM,
    PM_PURPLE_WORM,
    PM_SHRIEKER,
    PM_RED_DRAGON,
    PM_ROPE_GOLEM,
    PM_RUST_MONSTER,
    PM_SILVER_DRAGON,
    PM_SKELETON,
    PM_SMALL_MIMIC,
    PM_MONK,
    PM_NEANDERTHAL,
    PM_RANGER,
    PM_ROGUE,
    PM_ROSHI,
    PM_SAMURAI,
    PM_STALKER,
    PM_STUDENT,
    PM_STEAM_VORTEX,
    PM_STONE_GOLEM,
    PM_VAMPIRE,
    PM_VAMPIRE_BAT,
    PM_VAMPIRE_LEADER,
    PM_VROCK,
    PM_VLAD_THE_IMPALER,
    PM_THUG,
    PM_TOURIST,
    PM_VALKYRIE,
    PM_WARRIOR,
    PM_WEREJACKAL,
    PM_WERERAT,
    PM_WEREWOLF,
    PM_WINGED_GARGOYLE,
    PM_WHITE_DRAGON,
    PM_WHITE_UNICORN,
    PM_WOLF,
    PM_WIZARD,
    PM_WIZARD_OF_YENDOR,
    PM_SANDESTIN,
    PM_WRAITH,
    PM_WOOD_GOLEM,
    PM_YELLOW_DRAGON,
    PM_ASMODEUS,
    PM_BALROG,
    PM_DISPATER,
    PM_HORNED_DEVIL,
    PM_JELLYFISH,
    PM_OWLBEAR,
    PM_ORCUS,
    PM_PONY,
    PM_ROTHE,
    PM_VIOLET_FUNGUS,
    PM_YEENOGHU,
    AT_GAZE,
    MS_SHRIEK,
    S_EEL,
    S_ELEMENTAL,
    S_BAT,
    S_DOG,
    S_DRAGON,
    S_FUNGUS,
    S_GHOST,
    S_GIANT,
    S_GNOME,
    S_HUMAN,
    S_HUMANOID,
    S_KOBOLD,
    S_KOP,
    S_LICH,
    S_LIGHT,
    S_MIMIC,
    S_ORC,
    S_UNICORN,
    S_VAMPIRE,
    S_VORTEX,
    S_ZOMBIE,
    LOW_PM,
    MR_STONE,
    MZ_TINY,
    SPECIAL_PM,
    NUMMONS,
    monsterClassSymbol,
} from './monsters.js';
import {
    isOrganic,
    accessible,
    m_can_break_boulder,
    can_hide_under_obj,
    monnear,
    monflee,
    monfleeMessage,
    monhaskey,
    onscary,
    youHear,
    mb_trapped,
    closed_door,
    set_apparxy,
} from './monmove.js';
import {
    m_at,
    mon_track_clear,
    newMonster,
    place_monster,
    remove_monster,
} from './monst.js';
import {
    impossible, impossible_printer, livelog_printf, pline_mon, youFeel, youSee,
    norep_printer,
} from './pline.js';
import { ImpossibleCall, finish_steps } from './source_steps.js';
import { SHTYPES } from './shtypes_data.js';
import {
    clear_dknown,
    clear_splitobjs,
    mkgold,
    mkobj,
    g_at,
    isMetallic,
    isRustprone,
    mksobj_at,
    obj_meld,
    obj_nexto,
    objectType,
    place_object,
    pudding_merge_message,
    splitobj,
    weight,
    Dragon_mail_to_pm,
    Dragon_scales_to_pm,
    Is_dragon_mail,
    Is_dragon_scales,
    is_mines_prize,
    is_soko_prize,
} from './mkobj.js';
import { objectGenerationEnv } from './object_generation.js';
import {
    AMULET_OF_LIFE_SAVING,
    BOULDER,
    CARROT,
    CORPSE,
    EGG,
    FIGURINE,
    FOOD_CLASS,
    GLOB_OF_GREEN_SLIME,
    POTION_CLASS,
    RANDOM_CLASS,
    AMULET_OF_STRANGULATION,
    GOLD,
    ICE_BOX,
    RIN_SLOW_DIGESTION,
    ROCK,
    STATUE,
    ROCK_CLASS,
    SCROLL_CLASS,
    SCR_MAIL,
    SCR_SCARE_MONSTER,
    SPE_EXTRA_HEALING,
    SPE_HEALING,
    TIN,
    SADDLE,
    BOOMERANG,
    BULLWHIP,
    CLUB,
    ELVEN_SPEAR,
    FIRST_GLASS_GEM,
    GRAPPLING_HOOK,
    GRAY_DRAGON_SCALES,
    GLOB_OF_BLACK_PUDDING,
    IRON_CHAIN,
    LEASH,
    LEATHER_ARMOR,
    LEATHER_CLOAK,
    NUM_GLASS_GEMS,
    QUARTERSTAFF,
    SCR_BLANK_PAPER,
    SMALL_SHIELD,
    UNICORN_HORN,
    WORM_TOOTH,
} from './objects.js';
import { makeplural, mungspaces } from './fruit.js';
import {
    distant_name,
    donameFresh,
    simple_typename,
    The,
    vtense,
    xnameFresh,
    ansimpleoname,
    an,
} from './objnam.js';
import { bury_an_obj, obj_resists } from './bury.js';
import { discover_object, objdescr_is } from './o_init.js';
import { corpse_intrinsic, should_givit } from './eat.js';
import {
    extract_from_minvent, mon_adjust_speed, mon_set_minvis,
} from './worn.js';
import { end_burn, kill_egg } from './timeout.js';
import { migrate_to_level, wary_dog } from './dog.js';
import { m_useup } from './mthrowu.js';
import { coreRandom, rn2 } from './rng.js';
import { messageAt } from './startup_a11y.js';
import {
    mdrop_special_objs,
    mpickobj,
    mpickobjRuntime,
    relobj,
    thiefdead,
} from './steal.js';
import { hot_pursuit, replshk, shkgone } from './shk.js';
import {
    control_mon_tele,
    enexto,
    goodpos,
    noteleport_level,
    rloc,
    rloc_to_async,
    rloc_to_flag,
    tele_restrict,
} from './teleport.js';
import {
    fill_pit,
    t_at,
} from './trap.js';
import {
    displayPendingTtyMessageWindow,
    printQueued,
    ttyPline,
} from './tty_message.js';
import { fmt_ptr } from './alloc.js';
import { panic } from './end.js';
import { unpunish_async } from './read.js';
import {
    aggravate_steps,
    mon_has_amulet,
    mon_has_special,
    pick_nasty,
    wizdeadorgone,
} from './wizard.js';
import { getlin } from './windows.js';
import { tt_doppel } from './topten.js';
import { mwepgone, possibly_unwield } from './weapon.js';
import {
    block_point,
    cansee,
    couldsee,
    does_block,
    is_lightblocker_mappear,
    m_canseeu,
    recalc_block_point,
    unblock_point,
    vision_recalc_async,
} from './vision.js';
import { bypass_obj, mon_break_armor, which_armor } from './worn.js';
import { body_part } from './polyself.js';
import { mon_explodes } from './explode.js';
import { canseemon, canspotmon, sensemon } from './display.js';
import {
    Blind, Blind_telepat, Conflict, Deaf, EMagical_breathing,
    EPoison_resistance, Flying, HMagical_breathing, HPoison_resistance,
    HTelepat, Hallucination, Levitation, Maybe_Half_Phys,
    Protection_from_shape_changers, Unaware,
} from './youprop.js';
import { m_everyturn_effect } from './monmove.js';
import { clear_bypasses, m_dowear } from './worn.js';
import { deferred_goto } from './do.js';
import { gd_move } from './vault.js';
import { fightm } from './mhitm.js';
import { map_invisible } from './display.js';
import { fire_damage_chain } from './trap.js';
import { emitGlyphUpdateNotices } from './startup_a11y.js';
// js/unported_monster_actions.js imports this file in turn (through
// js/dbridge.js); these are hoisted function declarations that nothing
// reads at module scope.
import {
    runSimpleMonsterAction,
    wieldMonsterItemAgainstMonster,
} from './unported_monster_actions.js';
import { sync_impossible } from './source_steps.js';
import { monster_hook } from './extension_api.js';

// movemon()'s callees default to the functions C calls; a caller may replace
// any of them.
function monsterTurnEnv(env = {}) {
    const state = env.state ?? game;
    const moveSingleMonster = env.moveSingleMonster
        ?? movemon_singlemon_with_notices;
    const clearBypasses = env.clearBypasses ?? clear_bypasses;
    const deferredGoto = env.deferredGoto
        ?? ((gotoEnv) => deferred_goto(gotoEnv.state));
    return {
        ...env,
        state,
        moveSingleMonster,
        clearBypasses,
        deferredGoto,
    };
}

// C ref: mon.c iter_mons_safe(). Snapshot identities before the first
// callback so deletion and insertion can safely mutate the live monlist.
export async function iter_mons_safe(callback, state = game) {
    if (typeof callback !== 'function')
        throw new TypeError('iter_mons_safe requires a callback');
    const monsters = [];
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        monsters.push(monster);
    }
    alloc_itermonarr(monsters.length);
    for (let i = 0; i < monsters.length; ++i)
        itermonarr[i] = monsters[i];
    for (let i = 0; i < monsters.length; ++i) {
        if (await callback(itermonarr[i])) break;
    }
}

// C ref: mon.c alloc_itermonarr() (4471-4490). JavaScript arrays do not need
// manual allocation, but keeping the same retained capacity and release rules
// makes the safe iterator's ownership explicit and mirrors freedynamicdata().
let itermonarr = [];
let itermonsiz = 0;

export function alloc_itermonarr(count) {
    if (!count || count > itermonsiz || count + 40 < itermonsiz) {
        itermonarr = [];
        itermonsiz = 0;
    }
    if (count > itermonsiz) {
        itermonsiz = count + 20;
        itermonarr.length = itermonsiz;
    }
}

// C ref: mon.c movemon(). moveSingleMonster owns movemon_singlemon(). Its
// Boolean result means "terminate traversal", not "monster moved"; like C, it
// separately maintains state.somebody_can_move for movemon()'s return value.
// The other two operations own worn.c clear_bypasses() and do.c
// deferred_goto().
export async function movemon(env = {}) {
    const normalized = monsterTurnEnv(env);
    const { state } = normalized;

    state.somebody_can_move = false;
    await iter_mons_safe(
        async (monster) => {
            const stop = await normalized.moveSingleMonster(
                monster,
                normalized,
            );
            // C's done_in_by() is NORETURN, so once a monster kills the hero
            // no later monster in the list gets a turn. js/end.js returns from
            // the end-game display instead, so that replay can capture its
            // final window; ending the traversal is what stands in for C's
            // longjmp out of the whole move loop.
            return stop || Boolean(state.program_state?.gameover);
        },
        state,
    );
    // The same NORETURN done(): C never reaches movemon()'s tail after a
    // death, and by then savebones() may already have freed the level's
    // monsters that dmonsfree() would count.
    if (state.program_state?.gameover) return false;

    if (any_light_source(state)) state.vision_full_recalc = 1;
    if (state.context?.bypasses)
        await normalized.clearBypasses(normalized);
    clear_splitobjs(state);
    dmonsfree(state);

    if (state.u?.utotype) {
        await normalized.deferredGoto(normalized);
        state.somebody_can_move = false;
    }
    return state.somebody_can_move;
}

// movemon()'s default per-monster step: movemon_singlemon(), then the
// glyph-update notices the monster queued. display.c show_glyph() prints a
// glyph-update notice through pline_xy() while the monster is still moving,
// so its vpline() flush shows the status of that moment. Drain the notices
// this monster queued before the next monster or the turn's upkeep
// (regeneration, for one) changes what that flush would show.
async function movemon_singlemon_with_notices(monster, env) {
    const stop = await movemon_singlemon(monster, env);
    if (!env.state.program_state?.gameover)
        await emitGlyphUpdateNotices(env.state, { pline: ttyPline });
    return stop;
}

// C ref: mon.c movemon_singlemon() ends in `(void) dochugw(mtmp, TRUE);`
// (mon.c:1320). The port reaches dochugw() through the `dochugwAction`
// operation, which movemon_singlemon() below invokes with the normalized
// action environment as a third argument that C's two-parameter dochugw() has
// no counterpart for. Adapt an environment-owned action to that signature
// without letting the source `chug` argument displace the environment.
export function adaptMonsterActionToDochugwSignature(action) {
    return (monster, _chug, env) => action(monster, env);
}

// C ref: mon.c minliquid(), with the env the running game gives it at its
// two monster-turn call sites, movemon_singlemon() and mcalcdistress().
// minliquid() uses rloc()'s result to decide whether its liquid effect is
// finished, so the relocation stays on the moving monster's state with the
// complete teleport.c hook set.
export function liveMinliquid(monster, env) {
    return minliquid(monster, {
        ...env,
        state: env.state,
        canSee: (x, y) => cansee(x, y, env.state),
        message: ttyPline,
        relocateMonster: (subject, flags, relocationEnv) => rloc(
            subject,
            flags,
            {
                ...relocationEnv,
                state: env.state,
                random: relocationEnv.random ?? env.random,
                message: ttyPline,
                newsym,
                onscary: (x, y, target) => onscary(
                    x,
                    y,
                    target,
                    env.state,
                ),
                setApparxy: (target, setEnv) => set_apparxy(target, {
                    ...setEnv,
                    state: env.state,
                    random: relocationEnv.random ?? env.random,
                }),
            },
        ),
        // mon.c:minliquid_core() discards this inventory-chain result.
        fireDamageChain: async (
            chain, force, here, x, y, effectEnv,
        ) => {
            await fire_damage_chain(chain, force, here, x, y, effectEnv);
        },
        hooks: {
            ...(env.hooks ?? {}),
            newsym,
        },
    });
}

// The callees movemon_singlemon() reaches after the movement debit. Each
// defaults to the function C calls, with the env the running game gives it;
// a caller may replace any of them. The resolved set is spread into the
// action env, where later readers take canSeeMonster and canSeeSquare.
function activeMonsterOperations(env, state) {
    return {
        visionRecalc: env.visionRecalc ?? vision_recalc_async,
        clearBypasses: env.clearBypasses ?? clear_bypasses,
        minLiquid: env.minLiquid ?? liveMinliquid,
        // C ref: mon.c movemon_singlemon():1268-1281. A monster whose gear
        // was flagged for reassessment reruns the complete worn.c m_dowear()
        // family before the rest of its movement turn.
        dowear: env.dowear ?? m_dowear,
        restrap: env.restrap ?? restrap,
        canSeeMonster: env.canSeeMonster
            ?? ((subject) => canseemon(subject, state)),
        // C ref: mon.c movemon_singlemon():1295-1303 and
        // hideunder():4726-4801, with the newsym() C calls when the eel's
        // mundetected changes.
        hideUnder: env.hideUnder ?? ((subject, subjectEnv) => hideunder(
            subject,
            { ...subjectEnv, redraw: newsym },
        )),
        // C ref: mon.c movemon_singlemon():1305, m_canseeu().
        canSeeHero: env.canSeeHero
            ?? ((subject) => m_canseeu(subject, state)),
        canSeeSquare: env.canSeeSquare ?? ((x, y) => cansee(x, y, state)),
        fightMonster: env.fightMonster
            ?? ((subject, subjectEnv) => fightm(subject, {
                ...subjectEnv,
                message: ttyPline,
                markInvisible: (x, y) => map_invisible(x, y, state),
                redraw: newsym,
                wieldMonsterItemAgainstMonster,
            })),
        dochugwAction: env.dochugwAction
            ?? adaptMonsterActionToDochugwSignature(runSimpleMonsterAction),
    };
}


// C ref: monst.h:255 mon_offmap(). A monster whose mstate has left MON_FLOOR
// is detached, migrating, or in limbo, and is no longer on this level's map.
export function mon_offmap(monster) {
    return ((monster.mstate ?? MON_FLOOR) & MON_OFF_MAP_BITS) !== 0;
}

// C ref: monst.h:222 is_Vlad(). Vlad the Impaler, or a shapechanger whose
// true form is Vlad.
export function is_Vlad(monster) {
    return monster.data?.pmidx === PM_VLAD_THE_IMPALER
        || monster.cham === PM_VLAD_THE_IMPALER;
}

function monsterOnMap(monster) {
    return !mon_offmap(monster);
}

// C ref: mon.c get_iter_mons(). Walks this level's monsters and answers the
// first one `bfunc` accepts, or null. C caches each monster's `nmon` before
// calling `bfunc` so that a predicate which removes the monster from the chain
// still leaves the walk somewhere valid.
export function get_iter_mons(bfunc, state = game) {
    let next = null;
    for (let mtmp = state.level?.monlist ?? null; mtmp; mtmp = next) {
        next = mtmp.nmon;
        if (mtmp.mhp < 1 /* DEADMONSTER() */ || mon_offmap(mtmp)) continue;
        if (bfunc(mtmp)) return mtmp;
    }
    return null;
}

// Async counterpart for C mon.c get_iter_mons() callers whose callbacks await
// source operations. Cache nmon before awaiting so callback mutations preserve
// the same next monster and first-match short circuit as the C loop.
export async function get_iter_mons_async(bfunc, state = game) {
    let next = null;
    for (let mtmp = state.level?.monlist ?? null; mtmp; mtmp = next) {
        next = mtmp.nmon;
        if (mtmp.mhp < 1 /* DEADMONSTER() */ || mon_offmap(mtmp)) continue;
        if (await bfunc(mtmp)) return mtmp;
    }
    return null;
}

// C ref: mon.c iter_mons(). Cache nmon before invoking the callback so a
// callback may unlink or otherwise mutate the current monster safely.
export function iter_mons(vfunc, state = game) {
    for (let mtmp = state.level?.monlist ?? null; mtmp;) {
        const next = mtmp.nmon;
        if (mtmp.mhp >= 1 && !mon_offmap(mtmp)) vfunc(mtmp);
        mtmp = next;
    }
}

// Async counterpart for C mon.c iter_mons() callers whose JS callbacks await
// message or state owners. It keeps C's cached-next order while completing one
// callback before advancing to the next monster.
export async function iter_mons_async(vfunc, state = game) {
    for (let mtmp = state.level?.monlist ?? null; mtmp;) {
        const next = mtmp.nmon;
        if (mtmp.mhp >= 1 && !mon_offmap(mtmp)) await vfunc(mtmp);
        mtmp = next;
    }
}

// C ref: mon.c get_iter_mons_xy(). The coordinate pair belongs to the
// predicate, not to the monster being visited.
export function get_iter_mons_xy(bfunc, x, y, state = game) {
    for (let mtmp = state.level?.monlist ?? null; mtmp;) {
        const next = mtmp.nmon;
        if (mtmp.mhp >= 1 && !mon_offmap(mtmp)
            && bfunc(mtmp, x, y)) return mtmp;
        mtmp = next;
    }
    return null;
}

// C ref: mon.c pet_sanity_check() (57-70). `env` passes impossible()'s
// message operations through, which a test can replace.
export async function pet_sanity_check(mtmp, msgarg, state = game, env = {}) {
    if (has_edog(mtmp)) {
        const edog = mtmp.mextra.edog;

        if (edog.droptime > state.moves)
            await impossible(`insane pet #${mtmp.m_id} has droptime`
                + ` (${edog.droptime}) in the future (${state.moves})`
                + ` (${msgarg})`, state, env);
        /* TODO: verify some of the other edog fields */
    }
}

// C ref: mon.c sanity_check_single_mon() (73-255), in C's check order,
// including the repair of a stale mnum and the early return for a dead
// monster. Illegal species data is a panic(), which ends the game.
export async function sanity_check_single_mon(
    mtmp, chk_geno, msg, state = game, env = {},
) {
    const mptr = mtmp.data;
    let mx = mtmp.mx, my = mtmp.my;
    const mndx = monsndx(mptr);
    const legal = Number.isInteger(mndx)
        && ismnum(mndx, state) && state.mons?.[mndx] === mptr;

    if (!legal) {
        /* most sanity checks issue warnings if they detect a problem,
           but this would be too extreme to keep going */
        await panic(`illegal mon data ${fmt_ptr(mptr)}; mnum=${mtmp.mnum}`
            + ` (${msg})`, state);
        return;
    } else {
        if (mtmp.mnum !== mndx) {
            await impossible(`monster mnum=${mtmp.mnum}, monsndx=${mndx}`
                + ` (${msg})`, state, env);
            mtmp.mnum = mndx;
        }
        /* check before DEADMONSTER() because dead monsters should still
           have sane mhpmax; C has disabled the (mhpmax < m_lev) test
           because gremlins break it */
        if (mtmp.mhpmax < 1 || mtmp.mhp > mtmp.mhpmax)
            await impossible(`${msg}: level ${mtmp.m_lev}`
                + ` ${mptr.pmnames[NEUTRAL]} #${mtmp.m_id} [${fmt_ptr(mtmp)}]`
                + ` has ${mtmp.mhp} cur HP, ${mtmp.mhpmax} max HP`,
            state, env);
        if (mtmp.mhp < 1) /* DEADMONSTER(mtmp) */
            return;
        if (chk_geno && (state.mvitals[mndx].mvflags & G_GENOD) !== 0)
            await impossible(`genocided ${pmname(mptr, Mgender(mtmp))}`
                + ` in play (${msg})`, state, env);
        if (mtmp.mtame && !mtmp.mpeaceful)
            await impossible(`tame ${pmname(mptr, Mgender(mtmp))}`
                + ` is not peaceful (${msg})`, state, env);
    }
    if (mtmp.isshk && !has_eshk(mtmp))
        await impossible(`shk without eshk (${msg})`, state, env);
    if (mtmp.ispriest && !has_epri(mtmp))
        await impossible(`priest without epri (${msg})`, state, env);
    if (mtmp.isgd && !has_egd(mtmp))
        await impossible(`guard without egd (${msg})`, state, env);
    if (mtmp.isminion && !has_emin(mtmp))
        await impossible(`minion without emin (${msg})`, state, env);
    /* guardian angel on astral level is tame but has emin rather than edog */
    if (mtmp.mtame) {
        if (!has_edog(mtmp) && !mtmp.isminion)
            await impossible(`pet without edog (${msg})`, state, env);
        else
            await pet_sanity_check(mtmp, msg, state, env);
    }
    /* steed should be tame and saddled */
    if (mtmp === state.u.usteed) {
        const nt = !mtmp.mtame ? 'not tame' : null;
        const ns = !m_carrying(mtmp, SADDLE, state) ? 'no saddle'
            : !which_armor(mtmp, W_SADDLE, state) ? 'saddle not worn'
                : null;
        if (ns || nt)
            await impossible(`steed: ${ns ?? ''}${ns && nt ? ', ' : ''}`
                + `${nt ?? ''} (${msg})`, state, env);
    }

    if (mtmp.mtrapped) {
        if (mtmp.wormno) {
            /* TODO: how to check worm in trap? */
        } else if (!t_at(mx, my, state))
            await impossible(`trapped without a trap (${msg})`, state, env);
    }
    /* code that sets mfrozen needs to also clear mcanmove, otherwise the
       helpless() test will be unreliable */
    if (mtmp.mfrozen && mtmp.mcanmove)
        await impossible('frozen monster ['
            + `${mtmp.mtame ? 'tame ' : mtmp.mpeaceful ? 'peaceful ' : ''}`
            + `${pmname(mptr, Mgender(mtmp))}] is able to move (${msg})`,
        state, env);

    /* monster is hiding? */
    if (mtmp.mundetected) {
        let t;

        if (!isok(mx, my)) /* caller will have checked this but not fixed it */
            mx = my = 0;
        if (mtmp === state.u.ustuck)
            await impossible(`hiding monster stuck to you (${msg})`,
                state, env);
        if (m_at(mx, my, state) === mtmp && hides_under(mptr)
            && !OBJ_AT(mx, my, state))
            await impossible(`mon hiding under nonexistent obj (${msg})`,
                state, env);
        if (mptr.mlet === S_EEL
            && !(is_pool(mx, my, state) && !Is_waterlevel(state.u.uz, state)))
            await impossible('eel hiding '
                + `${!Is_waterlevel(state.u.uz, state) ? 'out of water'
                    : 'on Plane of Water'} (${msg})`, state, env);
        const typ = state.level.at(mx, my).typ;
        if (ceiling_hider(mptr)
            /* normally !accessible would be overridable with passes_walls,
               but not for hiding on the ceiling */
            && (!has_ceiling(state.u.uz, state)
                || !(typ === POOL || typ === MOAT || typ === WATER
                     || typ === LAVAPOOL || typ === LAVAWALL
                     || accessible(mx, my, state))))
            await impossible('ceiling hider hiding '
                + `${!has_ceiling(state.u.uz, state) ? 'without ceiling'
                    : 'in solid stone'} (${msg})`, state, env);
        if (mtmp.mtrapped && (t = t_at(mx, my, state)) && !is_pit(t.ttyp))
            await impossible(`hiding while trapped in a non-pit (${msg})`,
                state, env);
    } else if (M_AP_TYPE(mtmp) !== M_AP_NOTHING) {
        const is_mimic = mptr.mlet === S_MIMIC;
        const what = M_AP_TYPE(mtmp) === M_AP_FURNITURE ? 'furniture'
            : M_AP_TYPE(mtmp) === M_AP_MONSTER ? 'a monster'
                : M_AP_TYPE(mtmp) === M_AP_OBJECT ? 'an object'
                    : 'something strange';

        if (msg === 'migr') {
            if (M_AP_TYPE(mtmp) !== M_AP_MONSTER)
                await impossible(`migrating ${is_mimic ? 'mimic' : 'monster'}`
                    + ` mimicking ${what} ${msg}`, state, env);
        } else if (Protection_from_shape_changers(state.u)) {
            await impossible(`mimic${is_mimic ? '' : 'ker'} concealed as`
                + ` ${what} despite Prot-from-shape-changers ${msg}`,
            state, env);
        }
        /* the Wizard's clone after "double trouble" starts out mimicking
           some other monster; pet's quickmimic effect can temporarily take
           on furniture, object, or monster shape, but only until the pet
           finishes eating a mimic corpse */
        if (!(is_mimic || mtmp.meating
              || (mtmp.iswiz && M_AP_TYPE(mtmp) === M_AP_MONSTER)))
            await impossible(`non-mimic (${mptr.pmnames[NEUTRAL]}) posing as`
                + ` ${what} (${msg})`, state, env);
    }
    if (mtmp.mleashed) {
        if (!get_mleash(mtmp, state))
            await impossible(`monst ${mtmp.m_id}: leashed but no leash for`
                + ` ${mon_pmname(mtmp, state)}`, state, env);
        else if (!mtmp.mtame)
            await impossible(`monst ${mtmp.m_id}: leashed but not tame`
                + ` ${mon_pmname(mtmp, state)}`, state, env);
    }
}

// C ref: mon.c mon_sanity_check() (257-326), called by wizcmds.c
// sanity_check(). Checks fmon against the map, the map against fmon, and the
// migrating list's mstate bits, then worm.c's tail bookkeeping.
export async function mon_sanity_check(state = game, env = {}) {
    const hex08 = (mask) => (mask >>> 0).toString(16).padStart(8, '0');

    for (let mtmp = state.level.monlist; mtmp; mtmp = mtmp.nmon) {
        /* dead monsters should still have sane data */
        await sanity_check_single_mon(mtmp, true, 'fmon', state, env);
        if (mtmp.mhp < 1 && !mtmp.isgd) /* DEADMONSTER(mtmp) */
            continue;

        const x = mtmp.mx, y = mtmp.my;
        if (!isok(x, y) && !(mtmp.isgd && x === 0 && y === 0)) {
            await impossible(`mon (${fmt_ptr(mtmp)}) claims to be at`
                + ` <${x},${y}>?`, state, env);
        } else if (mtmp === state.u.usteed) {
            /* steed is in fmon list but not on the map; its
               <mx,my> coordinates should match hero's location */
            if (x !== state.u.ux || y !== state.u.uy)
                await impossible(`steed (${fmt_ptr(mtmp)}) claims to be at`
                    + ` <${x},${y}>?`, state, env);
        } else if (m_at(x, y, state) !== mtmp) {
            await impossible(`mon (${fmt_ptr(mtmp)}) at <${x},${y}> is not`
                + ' there!', state, env);
        } else if (mtmp.wormno) {
            await sanity_check_worm(mtmp, state);
        } else if (mon_offmap(mtmp)) {
            await impossible(`floor mon (${fmt_ptr(mtmp)}) with mstate set`
                + ` to 0x${hex08(mtmp.mstate)}`, state, env);
        }
    }

    for (let x = 1; x < COLNO; x++)
        for (let y = 0; y < ROWNO; y++) {
            const mtmp = m_at(x, y, state);
            if (!mtmp) continue;
            let m;
            for (m = state.level.monlist; m; m = m.nmon)
                if (m === mtmp)
                    break;
            if (!m)
                await impossible(`map mon (${fmt_ptr(mtmp)}) at <${x},${y}>`
                    + ' not in fmon list!', state, env);
            else if (mtmp === state.u.usteed)
                await impossible(`steed (${fmt_ptr(mtmp)}) is on the map at`
                    + ` <${x},${y}>!`, state, env);
            else if ((mtmp.mx !== x || mtmp.my !== y)
                     && mtmp.data !== state.mons[PM_LONG_WORM])
                await impossible(`map mon (${fmt_ptr(mtmp)}) at`
                    + ` <${mtmp.mx},${mtmp.my}> is found at <${x},${y}>?`,
                state, env);
        }

    for (let mtmp = state.gm?.migrating_mons ?? null; mtmp;
        mtmp = mtmp.nmon) {
        await sanity_check_single_mon(mtmp, false, 'migr', state, env);

        if (((mtmp.mstate ?? 0)
             & ~(MON_MIGRATING | MON_LIMBO | MON_ENDGAME_MIGR | MON_OFFMAP))
            !== 0
            || !((mtmp.mstate ?? 0) & MON_MIGRATING))
            await impossible(`migrating mon (${fmt_ptr(mtmp)}) with mstate`
                + ` set to 0x${hex08(mtmp.mstate ?? 0)}`, state, env);
    }

    wormno_sanity_check(state); /* test for bogus worm tail */
}

// C ref: mon.c m_poisongas_ok() (330-357). This only classifies tolerance;
// region.c owns the later damage/message decisions.
export function m_poisongas_ok(mtmp, state = game) {
    const species = mtmp.data;
    const isYou = mtmp === state.youmonst;
    if (nonliving(species) || is_vampshifter(mtmp)
        || breathless(species)
        || species?.pmidx === PM_HEZROU || species?.pmidx === PM_VROCK) {
        return M_POISONGAS_OK;
    }
    const px = isYou ? state.u?.ux : mtmp.mx;
    const py = isYou ? state.u?.uy : mtmp.my;
    if ((species?.mlet === S_EEL || on_level(state.u?.uz, state.water_level))
        && is_pool(px, py, state)) return M_POISONGAS_OK;
    if (attacktype_fordmg(species, AT_BREA, AD_DRST)
        || attacktype_fordmg(species, AT_BREA, AD_RBRE)) {
        return M_POISONGAS_OK;
    }
    if (isYou && (state.u?.uinvulnerable
        || HMagical_breathing(state.u) || EMagical_breathing(state.u)
        || state.u?.uinwater)) return M_POISONGAS_OK;
    if (isYou
        ? HPoison_resistance(state.u) || EPoison_resistance(state.u)
        : Resists_Elem(mtmp, POISON_RES, state)) {
        return M_POISONGAS_MINOR;
    }
    return M_POISONGAS_BAD;
}

// C ref: mon.c m_in_air() (2128-2136). Clingers count only while concealed
// against a ceiling; ordinary flyers and floaters are unconditional.
export function m_in_air(monster, state = game) {
    return is_flyer(monster.data)
        || is_floater(monster.data)
        || (is_clinger(monster.data)
            && has_ceiling(state.u?.uz, state)
            && monster.mundetected);
}

// C ref: mon.c genus() (470-532). Quest guardians map to their role in mode 1;
// ordinary humanoid species collapse to their generic race in mode 0.
export function genus(mndx, mode, state = game) {
    switch (mndx) {
    case PM_STUDENT: return mode ? PM_ARCHEOLOGIST : PM_HUMAN;
    case PM_CHIEFTAIN: return mode ? PM_BARBARIAN : PM_HUMAN;
    case PM_NEANDERTHAL: return mode ? PM_CAVE_DWELLER : PM_HUMAN;
    case PM_ATTENDANT: return mode ? PM_HEALER : PM_HUMAN;
    case PM_PAGE: return mode ? PM_KNIGHT : PM_HUMAN;
    case PM_ABBOT: return mode ? PM_MONK : PM_HUMAN;
    case PM_ACOLYTE: return mode ? PM_CLERIC : PM_HUMAN;
    case PM_HUNTER: return mode ? PM_RANGER : PM_HUMAN;
    case PM_THUG: return mode ? PM_ROGUE : PM_HUMAN;
    case PM_ROSHI: return mode ? PM_SAMURAI : PM_HUMAN;
    case PM_GUIDE: return mode ? PM_TOURIST : PM_HUMAN;
    case PM_APPRENTICE: return mode ? PM_WIZARD : PM_HUMAN;
    case PM_WARRIOR: return mode ? PM_VALKYRIE : PM_HUMAN;
    default: {
        const species = ismnum(mndx) ? state.mons?.[mndx] : null;
        if (is_human(species)) return PM_HUMAN;
        if (is_elf(species)) return PM_ELF;
        if (is_dwarf(species)) return PM_DWARF;
        if (is_gnome(species)) return PM_GNOME;
        if (is_orc(species)) return PM_ORC;
        return mndx;
    }
    }
}

// C ref: mon.c pm_to_cham(). Answers the shape a monster of species `mndx`
// reverts to, which is that species itself for a shapeshifter and NON_PM for
// everything else.
// Copies: mon.c pm_to_cham() is also ported as makemon_create.js
// pm_to_cham(). A change to it must reach every copy.
export function pm_to_cham(mndx, state = game) {
    const species = state.mons?.[mndx];
    return species && is_shapeshifter(species) ? mndx : NON_PM;
}

// C ref: mon.c restore_cham(), which dog.c mon_arrive() calls on every monster
// that reaches a level, because Protection_from_shape_changers may have
// changed while the monster was off the map.
//
// The forced-revert arm delegates to normal_shape(), which also preserves the
// cancellation bit when newcham() clears it.
export function restore_cham(monster, state = game, rawEnv = {}) {
    if (Protection_from_shape_changers(state.u) || monster.mcan) {
        return normal_shape(monster, state, rawEnv);
    }
    if (monster.cham === NON_PM)
        monster.cham = pm_to_cham(monsndx(monster.data), state);
}

// C ref: mon.c set_ustuck() (3421-3434). Clearing the holder clears the
// swallow state with it, which is why teleds() reads u.uswallow before
// calling this. Under iflags.sanity_check or the debug fuzzer, C first
// reports a holder that is not next to the hero through impossible(). This
// function has 35 synchronous callers and cannot wait for that message, so
// the port queues the report when the condition holds.
export function set_ustuck(mtmp, state = game) {
    if ((state.iflags?.sanity_check || state.iflags?.debug_fuzzer)
        && mtmp && !m_next2u(mtmp, state))
        sync_impossible(
            `Sticking to ${mon_nam(mtmp, state)} at distu ${(mtmp.mx - state.u.ux) ** 2 + (mtmp.my - state.u.uy) ** 2}?`,
            state);
    state.disp ??= {};
    state.disp.botl = true;
    state.u.ustuck = mtmp;
    if (!state.u.ustuck) {
        state.u.uswallow = 0;
        state.u.uswldtim = 0;
    }
}

// C ref: mon.c movemon_singlemon(). The operations retain the source
// subsystem boundaries for guard cleanup, liquid effects, runtime equipment,
// hiding, perception, monster combat, and dochugw(); each defaults to the
// function C calls.
export async function movemon_singlemon(monster, env = {}) {
    const state = env.state ?? game;
    const random = env.random ?? coreRandom;

    if (state.u?.utotype) {
        state.somebody_can_move = false;
        return true;
    }

    // Every callee below, the guard's and the every-turn effect's included,
    // gets the resolved operations in its env, as the action env readers of
    // canSeeMonster, canSeeSquare and visionRecalc expect.
    const operations = activeMonsterOperations(env, state);
    const normalized = {
        ...env,
        state,
        random,
        ...operations,
    };

    const parkedGuard = PARKEDMONSTER(monster)
        && !((monster.mstate ?? MON_FLOOR) & MON_MIGRATING);
    if (parkedGuard) {
        if ((state.moves ?? 0) > (monster.mlstmv ?? 0)) {
            const guardMove = env.guardMove ?? gd_move;
            await guardMove(monster, normalized);
            monster.mlstmv = state.moves;
        }
        monster.movement = 0;
        return false;
    }
    if (monster.mhp < 1 || !monsterOnMap(monster)) {
        monster.movement = 0;
        return false;
    }

    const everyTurnEffect = env.everyTurnEffect ?? m_everyturn_effect;
    const willSpendMovement = monster.movement >= NORMAL_SPEED;
    if (willSpendMovement && monster.data?.mlet === S_EEL
        && typeof random.rn2 !== 'function') {
        throw new TypeError(
            'movemon_singlemon random injection requires rn2',
        );
    }

    await everyTurnEffect(monster, normalized);
    if (!willSpendMovement) return false;

    monster.movement -= NORMAL_SPEED;
    if (monster.movement >= NORMAL_SPEED) state.somebody_can_move = true;

    if (state.vision_full_recalc)
        await operations.visionRecalc(0, normalized);
    if (state.context?.bypasses)
        await operations.clearBypasses(normalized);
    clear_splitobjs(state);
    if (await operations.minLiquid(monster, normalized)) return false;

    if (monster.misc_worn_check & I_SPECIAL) {
        const believedHeroIsDistant = dist2(
            monster.mx,
            monster.my,
            monster.mux,
            monster.muy,
        ) > 9;
        if (monster.mpeaceful || monster.mtame || believedHeroIsDistant) {
            monster.misc_worn_check &= ~I_SPECIAL;
            const oldWorn = monster.misc_worn_check;
            await operations.dowear(monster, false, normalized);
            if (monster.misc_worn_check !== oldWorn || !monster.mcanmove)
                return false;
        }
    }

    if (is_hider(monster.data)) {
        if (await operations.restrap(monster, normalized)) return false;
        const appearance = monster.m_ap_type & M_AP_TYPMASK;
        if (appearance === M_AP_FURNITURE || appearance === M_AP_OBJECT)
            return false;
        if (monster.mundetected) return false;
    } else if (monster.data?.mlet === S_EEL
        && !monster.mundetected
        && (monster.mflee
            || dist2(
                monster.mx,
                monster.my,
                state.u?.ux,
                state.u?.uy,
        ) > 2)
        && !operations.canSeeMonster(monster, normalized)) {
        if (!random.rn2(4)
            && await operations.hideUnder(monster, normalized)) {
            return false;
        }
    }

    if (Conflict(state.u) && !monster.iswiz
        && operations.canSeeHero(monster, normalized)) {
        if (operations.canSeeSquare(monster.mx, monster.my, normalized)
            && dist2(
                monster.mx,
                monster.my,
                state.u?.ux,
                state.u?.uy,
            ) <= BOLT_LIM * BOLT_LIM
            && await operations.fightMonster(monster, normalized)) {
            return false;
        }
    }
    await operations.dochugwAction(monster, true, normalized);
    return false;
}

// C ref: mthrowu.c m_carrying(). The hero-form case is retained because
// source callers can pass &youmonst even though ordinary movement passes a
// level monster.
export function m_carrying(monster, type, state = game) {
    const inventory = monster === state.youmonst
        ? state.invent
        : monster.minvent;
    for (let obj = inventory; obj; obj = obj.nobj) {
        if (obj.otyp === type) return obj;
    }
    return null;
}

// C ref: mon.c meatbox() (1354-1390). Contents of an eaten container either
// enter an engulfing monster's inventory or land on the floor.
export async function meatbox(mon, obj, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const x = mon.mx;
    const y = mon.my;
    const engulfContents = mon.data === state.mons?.[PM_GELATINOUS_CUBE];
    if (!obj?.cobj || !isok(x, y)) return;

    if (!engulfContents && cansee(x, y, state)) {
        const contents = s_suffix(The(
            distant_name(obj, xnameFresh, state),
            state,
        ));
        // C prints this with plain pline().
        await plainMessage(
            `${contents} contents spill out onto the ${surface(x, y, state)}.`,
            state,
            rawEnv,
        );
    }
    while (obj.cobj) {
        const child = obj.cobj;
        await obj_extract_self(child, objectGenerationEnv({ ...rawEnv, state }));
        if (obj.otyp === ICE_BOX)
            removed_from_icebox(child, state);
        if (engulfContents) {
            await mpickobjRuntime(mon, child, rawEnv);
        } else if (!await flooreffects(
            child,
            x,
            y,
            '',
            objectGenerationEnv({ ...rawEnv, state }),
        )) {
            const placement = place_object(
                child,
                x,
                y,
                objectGenerationEnv({ ...rawEnv, state }),
            );
            if (placement && typeof placement.then === 'function')
                await placement;
        }
    }
}

// C ref: mon.c m_consume_obj() (1392-1453). Its callers are dogmove.c
// dog_eat() and mon.c meatmetal(), meatobj() and meatcorpse(). The function
// records every effect flag before delobj() and applies them afterwards in
// source order. The uball/uchain arms use read.c unpunish().
export async function m_consume_obj(mtmp, otmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const ispet = Boolean(mtmp.mtame);

    // mon.c:1396-1399. A non-pet heals by the consumed object's weight before
    // any special corpse or container effect. healmon()'s return is discarded
    // by C, so the source owner is called directly and no result is inferred.
    if (!ispet && mtmp.mhp < mtmp.mhpmax) {
        const weight = state.objects?.[otmp.otyp]?.oc_weight ?? 0;
        healmon(mtmp, weight, 0);
    }

    if (otmp?.cobj)
        await meatbox(mtmp, otmp, { ...rawEnv, state });
    if (otmp === state.uball) {
        const objectEnv = objectGenerationEnv({ ...rawEnv, state });
        await unpunish_async(state, objectEnv);
        await delobj_async(otmp, objectEnv);
        return;
    }
    if (otmp === state.uchain) {
        await unpunish_async(state, objectGenerationEnv({ ...rawEnv, state }));
        return;
    }

    // mon.c:1406-1425. canseemon() is read before the object is deleted.
    const vis = canseemon(mtmp, state);
    // corpsenm is NON_PM for every object other than a CORPSE.
    const corpsenm = otmp.otyp === CORPSE ? otmp.corpsenm : NON_PM;
    const deadmimic = otmp.otyp === CORPSE
        && (corpsenm === PM_SMALL_MIMIC
            || corpsenm === PM_LARGE_MIMIC
            || corpsenm === PM_GIANT_MIMIC);
    const slimer = otmp.otyp === GLOB_OF_GREEN_SLIME;
    // not 'corpsenm', which is only set for corpses
    const pyroegg = otmp.otyp === EGG && otmp.corpsenm === PM_PYROLISK;
    // obj.h ofood(), polyfood(), mlevelgain() and mhealup(), and mon.c
    // mstoning(), read the object's own corpsenm: a TIN or EGG names its
    // contents' species there, or a non-index value such as NON_PM.
    const ofood = otmp.otyp === CORPSE || otmp.otyp === EGG
        || otmp.otyp === TIN;
    const foodSpecies = ofood && ismnum(otmp.corpsenm, state)
        ? state.mons?.[otmp.corpsenm] : null;
    const poly = ofood && otmp.corpsenm >= LOW_PM
        && (pm_to_cham(otmp.corpsenm, state) !== NON_PM
            || dmgtype(state.mons?.[otmp.corpsenm], AD_POLY));
    const grow = ofood && otmp.corpsenm === PM_WRAITH;
    const heal = ofood && otmp.corpsenm === PM_NURSE;
    const eyes = otmp.otyp === CARROT;
    const mstone = Boolean(foodSpecies) && flesh_petrifies(foodSpecies);
    await delobj_async(otmp, objectGenerationEnv({ ...rawEnv, state })); /* munch */

    if (poly || slimer) {
        await newcham(mtmp, slimer ? state.mons[PM_GREEN_SLIME] : null, {
            ...rawEnv,
            state,
            ncflags: vis ? NC_SHOW_MSG : 0,
        });
    }
    // C discards grow_up()'s return. The awaited port keeps its rnd(8),
    // hit-point changes, level increment, and any evolution message in
    // source order before the later effects.
    if (grow) {
        if ((ispet && mtmp.m_lev < mtmp.data.mlevel + 15) || !ispet)
            await grow_up(mtmp, null, { ...rawEnv, state });
    }
    if (mstone) {
        if (poly_when_stoned(mtmp.data, state)) {
            await mon_to_stone(mtmp, state, { ...rawEnv, state });
        } else if (!Resists_Elem(mtmp, STONE_RES, state)) {
            if (vis) {
                await monsterMessage(
                    `${Monnam(mtmp, state, rawEnv)} turns to stone!`,
                    mtmp,
                    state,
                    rawEnv,
                );
            }
            await monstone(mtmp, state, { ...rawEnv, state });
        }
    }
    if (heal)
        healmon(mtmp, mtmp.mhpmax, 0);
    if ((eyes || heal) && !mtmp.mcansee) {
        // C ref: muse.c mcureblindness() (2872-2881), called with
        // canseemon(mtmp) as its verbosity.
        const canSeeMonster = rawEnv.canSeeMonster
            ?? ((subject) => canseemon(subject, state));
        const verbos = canSeeMonster(mtmp);
        mtmp.mcansee = true;
        mtmp.mblinded = 0;
        if (verbos && haseyes(mtmp.data)) {
            await monsterMessage(
                `${Monnam(mtmp, state)} can see again.`,
                mtmp,
                state,
                rawEnv,
            );
        }
    }
    if (ispet && deadmimic)
        await quickmimic(mtmp, { ...rawEnv, state });
    if (pyroegg) {
        const { explode } = await import('./explode.js');
        await explode(mtmp.mx, mtmp.my, -11, (rawEnv.random ?? coreRandom).d(3, 6), 0, 5,
            state, { ...rawEnv, state });
    }
    if (corpsenm !== NON_PM)
        await mon_givit(mtmp, state.mons?.[corpsenm], { ...rawEnv, state });
}

// C ref: mon.c meatmetal() (1463-1531).
export async function meatmetal(mtmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    // newsym() through the caller's redraw.
    const redraw = rawEnv.redraw ?? newsym;
    const random = rawEnv.random ?? coreRandom;
    const visible = canseemon(mtmp, state);
    if (mtmp.mtame) return 0;

    for (let obj = state.level?.objects?.[mtmp.mx]?.[mtmp.my] ?? null;
        obj;
        obj = obj.nexthere) {
        if ((mtmp.data === state.mons?.[PM_RUST_MONSTER]
                && !isRustprone(obj, state))
            || obj.otyp === AMULET_OF_STRANGULATION
            || obj.otyp === RIN_SLOW_DIGESTION
            || (obj.opoisoned
                && !Resists_Elem(mtmp, POISON_RES, state))) {
            continue;
        }
        if (!isMetallic(obj, state)
            || obj_resists(obj, 5, 95, rawEnv)
            || !artifactTouchable(obj, mtmp, rawEnv)) continue;

        const rustMonster = mtmp.data === state.mons?.[PM_RUST_MONSTER];
        if (rustMonster && obj.oerodeproof) {
            if (visible && state.flags?.verbose) {
                const name = distant_name(obj, donameFresh, state);
                await monsterMessage(
                    `${Monnam(mtmp, state)} eats ${name}!`,
                    mtmp,
                    state,
                    rawEnv,
                );
            }
            obj.oerodeproof = 0;
            mtmp.mstun = 1;
            if (visible && state.flags?.verbose) {
                const name = distant_name(obj, donameFresh, state);
                await monsterMessage(
                    `${Monnam(mtmp, state)} spits ${name} out in disgust!`,
                    mtmp,
                    state,
                    rawEnv,
                );
            }
            continue;
        }

        if (cansee(mtmp.mx, mtmp.my, state)) {
            const name = distant_name(obj, donameFresh, state);
            if (state.flags?.verbose)
                await monsterMessage(
                    `${Monnam(mtmp, state)} eats ${name}!`,
                    mtmp,
                    state,
                    rawEnv,
                );
        } else if (state.flags?.verbose) {
            const heard = youHear('a crunching sound.', state);
            if (heard !== null)
                await plainMessage(heard, state, rawEnv);
        }
        mtmp.meating = Math.trunc(obj.owt / 2) + 1;
        await m_consume_obj(mtmp, obj, { ...rawEnv, state, random });
        if (mtmp.mhp < 1) return 2;
        if (random.rnd(25) < 3) {
            await mksobj_at(ROCK, mtmp.mx, mtmp.my, true, false, {
                ...objectGenerationEnv({ ...rawEnv, state, random }),
            });
        }
        await printQueued(redraw(mtmp.mx, mtmp.my, state));
        return 1;
    }
    return 0;
}

// C ref: mon.c meatobj() (1533-1653).
export async function meatobj(mtmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    // newsym() through the caller's redraw.
    const redraw = rawEnv.redraw ?? newsym;
    if (mtmp.mtame) return 0;
    const original = mtmp.data;
    let count = 0;
    let engulfed = 0;
    let messageText = '';
    let obj = state.level?.objects?.[mtmp.mx]?.[mtmp.my] ?? null;
    while (obj) {
        let nextObj = obj.nexthere;
        if (is_mines_prize(obj, state) || is_soko_prize(obj, state)) {
            obj = nextObj;
            continue;
        }
        // phase2/extensions/API.md, `fixed`: nor a fixture.
        if(state.objects[obj.otyp]?.mod?.fixed){
            obj = nextObj;
            continue;
        }
        if (obj.otyp === CORPSE
            && is_rider(state.mons?.[obj.corpsenm])) {
            const ox = obj.ox;
            const oy = obj.oy;
            const revived = await revive_corpse(obj, state, rawEnv);
            await printQueued(redraw(ox, oy, state));
            if (!revived) {
                obj = nextObj;
                continue;
            }
            break;
        }
        const species = obj.otyp === CORPSE ? state.mons?.[obj.corpsenm] : null;
        if ((species && touch_petrifies(species)
                && !Resists_Elem(mtmp, STONE_RES, state))
            || obj.oclass === ROCK_CLASS
            || obj === state.uball
            || obj === state.uchain
            || obj.otyp === SCR_SCARE_MONSTER) {
            obj = nextObj;
            continue;
        }

        const stoning = obj.otyp === CORPSE
            && ismnum(obj.corpsenm, state)
            && flesh_petrifies(state.mons[obj.corpsenm]);
        const engulf = !isOrganic(obj, state)
            || obj_resists(obj, 5, 95, rawEnv)
            || !artifactTouchable(obj, mtmp, rawEnv)
            || obj.otyp === AMULET_OF_STRANGULATION
            || obj.otyp === RIN_SLOW_DIGESTION
            || (obj.opoisoned
                && !Resists_Elem(mtmp, POISON_RES, state))
            || (stoning
                && !Resists_Elem(mtmp, STONE_RES, state))
            || (obj.otyp === GLOB_OF_GREEN_SLIME && !slimeproof(mtmp.data));
        if (engulf) {
            engulfed++;
            const name = distant_name(obj, donameFresh, state);
            if (engulfed === 1)
                messageText = `${Monnam(mtmp, state)} engulfs ${name}.`;
            else if (engulfed === 2)
                messageText = `${Monnam(mtmp, state)} engulfs several objects.`;
            await obj_extract_self(obj, objectGenerationEnv({ ...rawEnv, state }));
            await mpickobjRuntime(mtmp, obj, rawEnv);
        } else {
            count++;
            if (cansee(mtmp.mx, mtmp.my, state)) {
                const name = distant_name(obj, donameFresh, state);
                if (state.flags?.verbose)
                    await monsterMessage(
                        `${Monnam(mtmp, state)} eats ${name}!`,
                        mtmp,
                        state,
                        rawEnv,
                    );
                if (obj.oclass === SCROLL_CLASS
                    && objdescr_is(obj, 'YUM YUM', state)) {
                    await plainMessage(`Yum${obj.blessed ? '!' : '.'}`, state, rawEnv);
                }
            } else {
                if (state.flags?.verbose) {
                    const heard = youHear('a slurping sound.', state);
                    if (heard !== null)
                        await plainMessage(heard, state, rawEnv);
                }
            }
            const pyroegg = obj.otyp === EGG && obj.corpsenm === PM_PYROLISK;
            await m_consume_obj(mtmp, obj, { ...rawEnv, state });
            if (mtmp.data !== original) return mtmp.data ? 1 : 2;
            /* a pyrolisk egg's explosion can burn up nextObj, so stop */
            if (pyroegg) nextObj = null;
        }
        if (mtmp.minvis) await printQueued(redraw(mtmp.mx, mtmp.my, state));
        obj = nextObj;
    }
    if (engulfed && state.flags?.verbose) {
        // C prints the engulf line with pline1(), which has no location.
        if (cansee(mtmp.mx, mtmp.my, state) && messageText)
            await plainMessage(messageText, state, rawEnv);
        else {
            const heard = youHear(
                `${engulfed === 1 ? 'a' : 'several'} slurping sound${engulfed === 1 ? '' : 's'}.`,
                state,
            );
            if (heard !== null)
                await plainMessage(heard, state, rawEnv);
        }
    }
    return count || engulfed ? 1 : 0;
}

// C ref: mon.c meatcorpse() (1656-1723).
export async function meatcorpse(mtmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    // newsym() through the caller's redraw.
    const redraw = rawEnv.redraw ?? newsym;
    if (mtmp.mtame) return 0;
    const original = mtmp.data;
    const x = mtmp.mx;
    const y = mtmp.my;
    for (let obj = sobj_at(CORPSE, x, y, state); obj;
        obj = nxtobj(obj, CORPSE, true)) {
        const species = state.mons?.[obj.corpsenm];
        if (vegan(species)
            || (flesh_petrifies(species)
                && !Resists_Elem(mtmp, STONE_RES, state))) continue;
        if (is_rider(species)) {
            const revived = await revive_corpse(obj, state, rawEnv);
            await printQueued(redraw(x, y, state));
            if (!revived) continue;
            break;
        }
        if (obj.quan > 1)
            obj = await splitobj(obj, 1, objectGenerationEnv({ ...rawEnv, state }));
        if (cansee(x, y, state) && canseemon(mtmp, state)) {
            const name = distant_name(obj, donameFresh, state);
            if (state.flags?.verbose)
                await monsterMessage(
                    `${Monnam(mtmp, state, { displayRandom: rawEnv.displayRandom })} eats ${name}!`,
                    mtmp,
                    state,
                    rawEnv,
                );
        } else {
            if (state.flags?.verbose) {
                const heard = youHear('a masticating sound.', state);
                if (heard !== null)
                    await plainMessage(heard, state, rawEnv);
            }
        }
        await m_consume_obj(mtmp, obj, { ...rawEnv, state });
        if (mtmp.data !== original) return mtmp.data ? 1 : 2;
        if (mtmp.minvis) await printQueued(redraw(x, y, state));
        return 1;
    }
    return 0;
}

// C ref: mon.c mon_give_prop() (1726-1775).
export async function mon_give_prop(mtmp, prop, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    let msg;
    switch (prop) {
    case FIRE_RES:
        msg = '%s shivers slightly.';
        break;
    case COLD_RES:
        msg = '%s looks quite warm.';
        break;
    case SLEEP_RES:
        msg = '%s looks wide awake.';
        break;
    case DISINT_RES:
        msg = '%s looks very firm.';
        break;
    case SHOCK_RES:
        msg = '%s crackles with static electricity.';
        break;
    case POISON_RES:
        msg = '%s looks healthy.';
        break;
    default:
        return; /* can't give it */
    }
    const intrinsic = 1 << (prop - FIRE_RES);
    const oldResistance = (mtmp.data?.mresists ?? 0) | (mtmp.mintrinsics ?? 0);
    if (oldResistance & intrinsic) msg = null;
    mtmp.mintrinsics = (mtmp.mintrinsics ?? 0) | intrinsic;
    if (canseemon(mtmp, state) && msg) {
        await monsterMessage(
            msg.replace('%s', Monnam(mtmp, state, { displayRandom: rawEnv.displayRandom })),
            mtmp,
            state,
            rawEnv,
        );
    }
}

// C ref: mon.c mon_givit() (1778-1824).
export async function mon_givit(mtmp, ptr, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    if (mtmp.mhp < 1) return;
    const visible = canseemon(mtmp, state);
    if (ptr === state.mons?.[PM_STALKER]) {
        if (!mtmp.perminvis || mtmp.invis_blkd) {
            const oldName = Monnam(mtmp, state, { displayRandom: rawEnv.displayRandom });
            await printQueued(mon_set_minvis(mtmp, false, state, rawEnv));
            if (visible) {
                const text = !canspotmon(mtmp, state)
                    ? `${oldName} vanishes.`
                    : mtmp.invis_blkd
                        ? `${oldName} seems to flicker.`
                        : `${oldName} becomes invisible.`;
                await monsterMessage(text, mtmp, state, rawEnv);
            }
        }
        mtmp.mstun = 1;
        return;
    }
    const prop = corpse_intrinsic(ptr, rawEnv.random ?? coreRandom);
    if (!prop || !should_givit(prop, ptr, rawEnv.random ?? coreRandom)) return;
    await mon_give_prop(mtmp, prop, rawEnv);
}

// C ref: mon.c mpickgold() (1827-1845).
export function mpickgold(mtmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const gold = g_at(mtmp.mx, mtmp.my, state);
    if (!gold) return;
    const material = objectType(gold, state).oc_material;
    obj_extract_self(gold, objectGenerationEnv({ ...rawEnv, state }));
    add_to_minv(mtmp, gold, rawEnv);
    if (cansee(mtmp.mx, mtmp.my, state)) {
        if (state.flags?.verbose && !mtmp.isgd) {
            const message = rawEnv.message ?? ttyPline;
            message(
                messageAt(
                    `${Monnam(mtmp, state)} picks up some ${material === GOLD ? 'gold' : 'money'}.`,
                    mtmp.mx,
                    mtmp.my,
                    state,
                ),
                state,
            );
        }
        newsym(mtmp.mx, mtmp.my, state);
    }
}

// C pline_mon(): the line records the monster's square for accessiblemsg.
async function monsterMessage(text, monster, state, env) {
    const message = env.message ?? ttyPline;
    await message(messageAt(text, monster.mx, monster.my, state), state, env);
}

// C pline() and You_hear(): no location.
async function plainMessage(text, state, env) {
    await (env.message ?? ttyPline)(text, state, env);
}

// C ref: mon.c check_gear_next_turn(). Setting misc_worn_check's I_SPECIAL bit
// marks this monster's gear for reassessment on its next move. The consumer is
// movemon_singlemon(), not dochug(), which never reads misc_worn_check.
export function check_gear_next_turn(monster) {
    monster.misc_worn_check |= I_SPECIAL;
}

// C ref: mon.c mpickstuff() (1847-1912), the effect half: everything from the
// stack split at 1888 through `return TRUE` at 1910.
//
// The decision half is ported in monmove.js select_postmove_object_action():
// the shopkeeper and shop-draw returns, could_reach_item(), and the loop's
// prize, mon_would_take_item(), corpse, can_touch_safely() and can_carry()
// filters. It lives there because the fail-closed monster boundary has to
// choose between postmov()'s meatmetal(), meatobj(), meatcorpse() and
// mpickstuff() arms before any of them changes state, and only mpickstuff()'s
// arm is ported. This function is handed the object that loop selected and the
// can_carry() amount it computed, and takes over where the loop stopped.
//
// The caller returns MMOVE_DONE on a true result, as postmov() does at
// monmove.c:1680.
export async function mpickstuff(monster, obj, carryamt, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const env = { ...rawEnv, state, random };
    // pline_mon() and newsym(), through the caller's owners when supplied.
    const message = rawEnv.message ?? ttyPline;
    const redraw = rawEnv.redraw ?? newsym;
    // splitobj(), remove_object() and add_to_minv() each reach owners that
    // mkobj.js expects the caller to supply.
    const objectEnv = objectGenerationEnv(env);

    // splitobj() normalizes through js/mkobj.js objectEnv(), which needs the
    // whole source random set because next_ident() draws rnd(2). State that
    // here, at the split, rather than up front where it is not yet true.
    if (carryamt !== obj.quan) {
        for (const name of ['rn1', 'rn2', 'rnd', 'rne']) {
            if (typeof random[name] !== 'function') {
                throw new TypeError(
                    'mpickstuff splitting requires rn2, rnd, rn1, and rne',
                );
            }
        }
    }
    const taken = carryamt !== obj.quan
        ? await splitobj(obj, carryamt, objectEnv)
        : obj;
    if (cansee(monster.mx, monster.my, state)) {
        // C ref: mon.c:1893-1901. distant_name() runs for its side effects
        // even when verbose is off and the name is discarded, and it runs
        // before the extract so that doname() -> xname() -> find_artifact()
        // still sees the object on the floor. C names `otmp`, the stack that
        // stays behind, not `otmp3`, the portion the monster takes, so a
        // partial pickup announces the quantity left on the floor.
        // dogmove.c's carry arm names the taken portion instead.
        const remainingName = distant_name(obj, donameFresh, state);
        if (state.flags?.verbose) {
            await message(
                messageAt(
                    `${Monnam(monster, state, env)}`
                    + ` picks up ${remainingName}.`,
                    monster.mx,
                    monster.my,
                    state,
                ),
                state,
            );
        }
    }
    await obj_extract_self(taken, objectEnv);
    await mpickobjRuntime(monster, taken, objectEnv);
    // let them try to equip it on the next turn
    check_gear_next_turn(monster);
    await printQueued(redraw(monster.mx, monster.my, state));
    return true;
}

// C ref: mon.c curr_mon_load(). Boulder throwers' boulders do not contribute
// to their current load, matching their unlimited-boulder carrying rule.
export function curr_mon_load(monster) {
    let currentLoad = 0;
    for (let obj = monster.minvent; obj; obj = obj.nobj) {
        if (obj.otyp !== BOULDER || !throws_rocks(monster.data))
            currentLoad += obj.owt;
    }
    return currentLoad;
}

// C ref: mon.c max_mon_load(). MZ_HUMAN is the source alias for MZ_MEDIUM.
// All operands are nonnegative, so Math.trunc reproduces C integer division.
export function max_mon_load(monster) {
    const species = monster.data;
    const strong = strongmonst(species);
    let maxLoad;

    if (!species.cwt) {
        maxLoad = Math.trunc(
            MAX_CARR_CAP * species.msize / MZ_MEDIUM,
        );
    } else if (!strong || (strong && species.cwt > WT_HUMAN)) {
        maxLoad = Math.trunc(MAX_CARR_CAP * species.cwt / WT_HUMAN);
    } else {
        maxLoad = MAX_CARR_CAP;
    }

    if (!strong) maxLoad = Math.trunc(maxLoad / 2);
    return Math.max(maxLoad, 1);
}

// C ref: mon.c monlineu(). The remembered monster target is the hero's
// apparent position, not necessarily the hero's current position.
export function monlineu(monster, nx, ny) {
    return online2(nx, ny, monster.mux, monster.muy);
}

// C ref: mon.c mm_2way_aggression() (2388-2420). The Wizard's Tower partition
// is treated as a separate level so monsters do not attack across its
// boundary. In_W_tower() can print an impossible(), so this is a step
// generator (js/source_steps.js) run through mfndpos_steps(); C evaluates
// the tower tests in this order and stops at the first that settles the
// conditional.
function* mm_2way_aggression_steps(magr, mdef, state = game) {
    const level = state.u?.uz;
    if (On_W_tower_level(level, state)) {
        /* treat inside the Wizard's tower as if it were a separate level
           from outside so when hero is inside Wizard's tower, both monsters
           need to be too; when outside, the monsters need to be too */
        if ((yield* In_W_tower_steps(state.u.ux, state.u.uy, level, state))
            ? (!(yield* In_W_tower_steps(magr.mx, magr.my, level, state))
               || !(yield* In_W_tower_steps(mdef.mx, mdef.my, level, state)))
            : ((yield* In_W_tower_steps(magr.mx, magr.my, level, state))
               || (yield* In_W_tower_steps(mdef.mx, mdef.my, level, state))))
            return 0;
    }
    if (zombie_maker(magr) && zombie_form(mdef.data) !== NON_PM) {
        if (magr.mgenmklev && mdef.mgenmklev) return 0;
        if (!on_level(level, state.stronghold_level)
            && !unique_corpstat(magr.data)
            && !unique_corpstat(mdef.data)) {
            return ALLOW_M | ALLOW_TM;
        }
    }
    return 0;
}

// C ref: mon.c mm_aggression() (2428-2447). This is deliberately symmetric
// only for the cases C marks as two-way; ordinary monster pairings remain
// non-aggressive. A step generator, as mm_2way_aggression_steps() is.
export function* mm_aggression_steps(magr, mdef, state = game) {
    const mndx = monsndx(magr.data);
    if (magr.mtame && mdef.mtame) return 0;
    if ((mndx === PM_PURPLE_WORM || mndx === PM_BABY_PURPLE_WORM)
        && monsndx(mdef.data) === PM_SHRIEKER) {
        return ALLOW_M | ALLOW_TM;
    }
    return (yield* mm_2way_aggression_steps(magr, mdef, state))
        | (yield* mm_2way_aggression_steps(mdef, magr, state));
}

// C ref: mon.c mm_displacement(). count_wsegs() is the worm.c helper that
// counts visible tail segments; a worm with only its hidden head segment is
// therefore displaceable, while a multi-location worm is not.
export function mm_displacement(magr, mdef, state = game) {
    const pa = magr.data;
    const pd = mdef.data;
    if (is_displacer(pa)
        && (!is_displacer(pd) || magr.m_lev > mdef.m_lev)
        && !(magr.mx !== mdef.mx && magr.my !== mdef.my
            && NODIAG(monsndx(pd)))
        && !mdef.mtrapped
        && (!mdef.wormno || !count_wsegs(mdef, state))
        && (is_rider(pa) || pa.msize >= pd.msize)) {
        return ALLOW_MDISP;
    }
    return 0;
}

// C ref: mon.c mon_allowflags() (2062-2126). This returns only movement
// capabilities; mfndpos() owns applying them to individual neighboring
// squares. When Conflict is active, the source always makes exactly one
// resistance draw, even for a hostile monster which already has ALLOW_U.
//
// monhaskey() and m_can_break_boulder() stay in js/monmove.js, where their C
// homes at monmove.c:96 and :133 put them.
export function mon_allowflags(monster, env = {}) {
    const state = env.state ?? game;
    const random = env.random ?? coreRandom;
    const species = monster.data;
    const conflict = Conflict(state.u);
    const canOpen = !(nohands(species) || verysmall(species));
    const canUnlock = (canOpen && monhaskey(monster, true, state))
        || monster.iswiz || is_rider(species);
    const doorbuster = is_giant(species);
    let canTunnel = tunnels(species)
        && !on_level(state.u?.uz, state.rogue_level);

    if (canTunnel && needspick(species)
        && ((!monster.mpeaceful || conflict)
            && dist2(monster.mx, monster.my, monster.mux, monster.muy) <= 8)) {
        canTunnel = false;
    }

    let allowflags = 0;
    if (monster.mtame) {
        allowflags |= ALLOW_M | ALLOW_TRAPS | ALLOW_SANCT | ALLOW_SSM;
    } else if (monster.mpeaceful) {
        allowflags |= ALLOW_SANCT | ALLOW_SSM;
    } else {
        allowflags |= ALLOW_U;
    }
    if (conflict && !resist_conflict(monster, state, random))
        allowflags |= ALLOW_U;
    if (monster.isshk) allowflags |= ALLOW_SSM;
    if (monster.ispriest) allowflags |= ALLOW_SSM | ALLOW_SANCT;
    if (passes_walls(species)) allowflags |= ALLOW_ROCK | ALLOW_WALL;
    if (throws_rocks(species) || m_can_break_boulder(monster))
        allowflags |= ALLOW_ROCK;
    if (canTunnel) allowflags |= ALLOW_DIG;
    if (doorbuster) allowflags |= BUSTDOOR;
    if (canOpen) allowflags |= OPENDOOR;
    if (canUnlock) allowflags |= UNLOCKDOOR;
    if (passes_bars(species)
        && (monster !== state.u?.ustuck
            || unsolid(state.youmonst?.data)
            || verysmall(state.youmonst?.data))) {
        allowflags |= ALLOW_BARS;
    }
    if (is_minion(species) || is_rider(species))
        allowflags |= ALLOW_SANCT;
    if (is_unicorn(species) && !noteleport_level(monster, state))
        allowflags |= NOTONL;
    if (is_human(species) || species === state.mons?.[PM_MINOTAUR])
        allowflags |= ALLOW_SSM;
    if ((is_undead(species) && species?.mlet !== S_GHOST)
        || is_vampshifter(monster)) {
        allowflags |= NOGARLIC;
    }
    return allowflags;
}

function liquidCanSee(monster, env) {
    const state = env.state ?? game;
    return typeof env.canSee === 'function'
        ? Boolean(env.canSee(monster.mx, monster.my, env))
        : cansee(monster.mx, monster.my, state);
}

function liquidCanSeeMonster(monster, env) {
    const state = env.state ?? game;
    return typeof env.canSeeMonster === 'function'
        ? Boolean(env.canSeeMonster(monster, env))
        : canseemon(monster, state);
}

// C pline_mon(): the line records the monster's square for accessiblemsg.
async function liquidMessage(text, monster, env) {
    const state = env.state ?? game;
    await liquidPlainMessage(messageAt(text, monster.mx, monster.my, state), env);
}

// C pline() and You(): no location.
async function liquidPlainMessage(text, env) {
    const state = env.state ?? game;
    const message = env.message ?? ttyPline;
    await message(text, state, env);
}

async function liquidTeleportRestricted(monster, env) {
    const state = env.state ?? game;
    // C minliquid_core() calls the canonical teleport.c tele_restrict()
    // owner. Keep its raw environment so names/messages use the same seams
    // as every other teleport restriction callsite.
    return tele_restrict(monster, state, env);
}

// C minliquid_core() calls teleport.c rloc() and deal_with_overcrowding()
// directly. A caller that supplies neither gets those owners.
function liquidLiveOperation(env, name, owner) {
    if (typeof env[name] === 'function')
        return env[name];
    return owner;
}

async function liquidRelocate(monster, flags, env) {
    const relocate = liquidLiveOperation(env, 'relocateMonster', rloc);
    return Boolean(await relocate(monster, flags, env));
}

async function liquidDamageInventory(monster, lava, env) {
    const operationName = lava ? 'fireDamageChain' : 'waterDamageChain';
    const operation = env[operationName];
    // C discards both chain results. Forward the lava chain through the same
    // trap.c function whether minliquid was reached live or from a test caller.
    if (typeof operation !== 'function') {
        if (lava) {
            const { fire_damage_chain } = await import('./trap.js');
            await fire_damage_chain(
                monster.minvent,
                false,
                false,
                monster.mx,
                monster.my,
                env,
            );
        } else if (!lava) {
            const { water_damage_chain } = await import(
                './trap_water_damage.js'
            );
            await water_damage_chain(monster.minvent, false, env);
        }
        return;
    }
    if (lava) {
        await operation(
            monster.minvent,
            false,
            false,
            monster.mx,
            monster.my,
            env,
        );
    } else {
        await operation(monster.minvent, false, env);
    }
}

async function liquidDeath(monster, water, env) {
    const state = env.state ?? game;
    if (state.context?.mon_moving) {
        const operationName = water ? 'mondied' : 'mondead';
        const operation = env[operationName];
        if (typeof operation === 'function') {
            await operation(monster, state, env);
        } else if (water) {
            await mondied(monster, state, env);
        } else {
            await mondead(monster, state, env);
        }
    } else {
        const operation = env.xkilled;
        if (typeof operation === 'function') {
            await operation(monster, XKILL_NOMSG, state, env);
        } else {
            await xkilled(monster, XKILL_NOMSG, state, env);
        }
    }
}

async function liquidOvercrowding(monster, env) {
    await liquidLiveOperation(
        env,
        'dealWithOvercrowding',
        (subject, subjectEnv) => deal_with_overcrowding(
            subject, subjectEnv.state ?? game, subjectEnv,
        ),
    )(monster, env);
}

// C ref: mon.c minliquid() and minliquid_core() (945-1122). This includes the
// source-specific gremlin, iron-golem, and stranded-eel arms before the
// ordinary non-flying/non-floating pool and lava paths. The liquid inventory
// chains remain named discarded-call gaps when a nonempty inventory reaches
// them, because C ignores their return values.
export async function minliquid(monster, env = {}) {
    const state = env.state ?? game;
    state.iflags ??= {};
    // mon.c:952-955.
    state.iflags.sad_feeling = Boolean(
        monster.mtame && !liquidCanSeeMonster(monster, env),
    );
    try {
        return await minliquid_core(monster, { ...env, state });
    } finally {
        state.iflags.sad_feeling = false;
    }
}

export async function minliquid_core(monster, env = {}) {
    const state = env.state ?? game;
    const namingEnv = { ...env, state };
    const random = env.random ?? coreRandom;
    const location = state.level?.at?.(monster.mx, monster.my);
    const waterwall = Boolean(location && IS_WATERWALL(location.typ));
    const inpool = is_pool(monster.mx, monster.my, state)
        && (!(is_flyer(monster.data) || is_floater(monster.data))
            || on_level(state.u?.uz, state.water_level));
    const inlava = is_lava(monster.mx, monster.my, state)
        && !(is_flyer(monster.data) || is_floater(monster.data));
    const infountain = Boolean(location && IS_FOUNTAIN(location.typ));

    // C's steed exception is a hero property, not a monster species branch,
    // and it is needed before the liquid-specific tests below.
    if (monster === state.u?.usteed
        && (Flying(state.u) || Levitation(state.u))
        && !waterwall) {
        return 0;
    }

    // C mon.c:987-991. Gremlins split in a pool or fountain on a nonzero
    // rn2(3), dry a fountain only when a clone was made, then damage a pool
    // inventory. split_mon()'s returned clone is part of this branch's source
    // contract, so it is awaited rather than replaced by a trace draw.
    if (monsndx(monster.data) === PM_GREMLIN
        && (inpool || infountain)
        && random.rn2(3)) {
        const { split_mon } = await import('./potion.js');
        const clone = await split_mon(monster, null, {
            ...env,
            state,
            random,
        });
        if (clone) {
            const { dryup } = await import('./fountain.js');
            await dryup(monster.mx, monster.my, false, state, {
                ...env,
                state,
                random,
            });
        }
        if (inpool)
            await liquidDamageInventory(monster, false, env);
        return 0;
    } else if (monsndx(monster.data) === PM_IRON_GOLEM
        && inpool
        && !random.rn2(5)) {
        // C mon.c:993-1009. Rust consumes d(2,6), lowers both current and
        // maximum hit points, and lets mondied() decide whether the golem
        // survives before its inventory chain is reached.
        const dam = random.d(2, 6);
        if (liquidCanSee(monster, env)) {
            await liquidMessage(
                Monnam(monster, state, namingEnv) + ' rusts.',
                monster,
                env,
            );
        }
        monster.mhp -= dam;
        if (monster.mhpmax > dam) monster.mhpmax -= dam;
        if (monster.mhp < 1) {
            await (env.mondied ?? mondied)(monster, state, env);
            if (monster.mhp < 1) return 1;
        }
        await liquidDamageInventory(monster, false, env);
        return 0;
    }

    if (inlava) {
        if (!is_clinger(monster.data) && !likes_lava(monster.data)) {
            if (can_teleport(monster.data)
                && !(await liquidTeleportRestricted(monster, env))
                && await liquidRelocate(monster, RLOC_MSG, env)) {
                return 0;
            }

            if (!Resists_Elem(monster, FIRE_RES, state)) {
                if (liquidCanSee(monster, env)) {
                    const how = on_fire(
                        monster.data,
                        monster.data?.mattk?.[0],
                    );
                    const verb = how === 'boiling'
                        ? 'boils away'
                        : how === 'melting'
                            ? 'melts away'
                            : 'burns to a crisp';
                    await liquidMessage(
                        Monnam(monster, state, namingEnv)
                            + ' ' + verb + '.',
                        monster,
                        env,
                    );
                }
                await liquidDeath(monster, false, env);
            } else {
                monster.mhp -= 1;
                if (monster.mhp < 1) {
                    if (liquidCanSee(monster, env)) {
                        await liquidMessage(
                            Monnam(monster, state, namingEnv)
                                + ' surrenders to the fire.',
                            monster,
                            env,
                        );
                    }
                    await mondead(monster, state, env);
                } else if (liquidCanSee(monster, env)) {
                    await liquidMessage(
                        Monnam(monster, state, namingEnv)
                            + ' burns slightly.',
                        monster,
                        env,
                    );
                }
            }

            if (monster.mhp >= 1) {
                if (!m_in_air(monster, state) && !likes_lava(monster.data)) {
                    await liquidDamageInventory(monster, true, env);
                    if (!await liquidRelocate(monster, RLOC_MSG, env))
                        await liquidOvercrowding(monster, env);
                }
                return 0;
            }
            return 1;
        }
    } else if (inpool || waterwall) {
        if ((waterwall || !is_clinger(monster.data))
            && !is_swimmer(monster.data)
            && !amphibious(monster.data)
            && !breathless(monster.data)) {
            if (can_teleport(monster.data)
                && !(await liquidTeleportRestricted(monster, env))
                && await liquidRelocate(monster, RLOC_MSG, env)) {
                return 0;
            }

            if (liquidCanSee(monster, env)) {
                if (state.context?.mon_moving) {
                    await liquidMessage(
                        Monnam(monster, state, namingEnv)
                            + ' drowns.',
                        monster,
                        env,
                    );
                } else {
                    // C prints this with You(), which records no location.
                    await liquidPlainMessage(
                        'You drown '
                            + mon_nam(monster, state, namingEnv) + '.',
                        env,
                    );
                }
            }
            if (engulfing_u(monster, state)) {
                // C prints this with plain pline().
                await liquidPlainMessage(
                    Monnam(monster, state, namingEnv)
                        + ' sinks as ' + hliquid('water', namingEnv)
                        + ' rushes in and flushes you out.',
                    env,
                );
            }
            await liquidDeath(monster, true, env);
            if (monster.mhp >= 1) {
                if (!m_in_air(monster, state)) {
                    await liquidDamageInventory(monster, false, env);
                    if (!await liquidRelocate(monster, RLOC_NOMSG, env))
                        await liquidOvercrowding(monster, env);
                }
                return 0;
            }
            return 1;
        }
    } else if (monster.data?.mlet === S_EEL
        && !on_level(state.u?.uz, state.water_level)
        && !breathless(monster.data)) {
        // C mon.c:1111-1119. A stranded eel loses one hit point when its
        // two source draws pass, then refreshes fleeing without a message.
        if (monster.mhp > 1
            && random.rn2(monster.mhp) > random.rn2(8)) {
            monster.mhp--;
        }
        await monflee(monster, 2, false, false, {
            ...env,
            state,
            random,
        });
    }
    return 0;
}

// C ref: mon.c mcalcmove(). Adjust a monster's base speed, then randomly
// round a moving monster to a multiple of NORMAL_SPEED. The rounding draw is
// unconditional, including when the adjusted speed already has no remainder.
export function mcalcmove(
    monster,
    monsterMoving,
    state = game,
    random = rn2,
) {
    let movement = monster.data.mmove;

    if (monster.mspeed === MSLOW) {
        movement = movement < NORMAL_SPEED
            ? Math.trunc((2 * movement + 1) / 3)
            : 4 + Math.trunc(movement / 3);
    } else if (monster.mspeed === MFAST) {
        movement = Math.trunc((4 * movement + 2) / 3);
    }

    if (monster === state.u?.usteed && state.u.ugallop
        && state.context?.mv) {
        movement = Math.trunc((random(2) ? 4 : 5) * movement / 3);
    }

    if (monsterMoving) {
        const adjustment = movement % NORMAL_SPEED;
        movement -= adjustment;
        if (random(NORMAL_SPEED) < adjustment)
            movement += NORMAL_SPEED;
    }
    return movement;
}

// C ref: monmove.c mon_regen() (307-320). Its one caller, mon.c
// mcalcdistress(), passes digest_meal FALSE; the digestion arm is ported for
// completeness.
export function mon_regen(monster, digestMeal = false, state = game) {
    if (!(Math.trunc(state.moves ?? 0) % 20)
        || regenerates(monster.data)) {
        monster.mhp = Math.min(
            Math.trunc(monster.mhp ?? 0) + 1,
            Math.trunc(monster.mhpmax ?? 0),
        );
    }
    if (monster.mspec_used) monster.mspec_used--;
    if (digestMeal) {
        if (monster.meating) {
            monster.meating--;
            if (monster.meating <= 0)
                finish_meating(monster, { state });
        }
    }
}

function distressRandom(env = {}) {
    const random = env.random ?? coreRandom;
    for (const name of ['d', 'rn1', 'rn2', 'rnd', 'rne']) {
        if (typeof random[name] !== 'function') {
            throw new TypeError(
                `monster distress random injection requires ${name}`,
            );
        }
    }
    return random;
}




function normalizedDistressEnv(rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = distressRandom(rawEnv);
    const seeMonster = rawEnv.canSeeMonster
        ?? ((monster) => canseemon(monster, state));
    const spotMonster = rawEnv.canSpotMonster
        ?? ((monster) => canspotmon(monster, state));
    const message = rawEnv.message ?? ttyPline;
    const redrawSquare = rawEnv.redrawSquare
        ?? (state === game ? newsym : null);
    return {
        ...rawEnv,
        state,
        random,
        canSeeMonster: seeMonster,
        canSpotMonster: spotMonster,
        message,
        redrawSquare,
    };
}

function locationDoorMask(location) {
    return location?.flags ?? 0;
}

function closedDoorAt(x, y, state) {
    const location = state.level?.at(x, y);
    return location?.typ === DOOR
        && Boolean(locationDoorMask(location) & (D_LOCKED | D_CLOSED));
}

function newchamDistressEnv(normalized) {
    return {
        ...normalized,
        hooks: {
            ...normalized.hooks,
            newsym: normalized.redrawSquare
                ? (x, y) => normalized.redrawSquare(
                    x,
                    y,
                    normalized.state,
                    normalized,
                )
                : normalized.hooks?.newsym,
        },
    };
}

/*
 * C ref: mon.c select_newcham_form(), accept_newcham_form(),
 * mgender_from_permonst(), and newcham().  These functions live with the
 * other mon.c code in this module.  makemon_create.js keeps only the level
 * builder's call adapter; it must not own a second shape-change
 * implementation.
 */
function newchamEnv(rawEnv = {}) {
    const normalized = normalizedDistressEnv(rawEnv);
    return {
        ...normalized,
        message: rawEnv.message ?? ttyPline,
        hooks: rawEnv.hooks ?? {},
    };
}

function newchamIsRogue(state) {
    return isRogueLevel(state);
}

// C ref: mon.c select_newcham_form() (5157-5225).  The optional flag lets
// newcham() pause after the species-specific arm for the wizard query, before
// entering this function's ordinary random fallback.
export function select_newcham_form(monster, normalized, { allowFallback = true } = {}) {
    const { random, state } = normalized;
    let mndx = NON_PM;
    let tryct;
    // C applies monpolycontrol after the species-specific choice and before
    // the ordinary random fallback.  The caller owns the prompt because it
    // is asynchronous; this selector only performs the source's
    // species-specific arm.
    if (monster.cham === PM_SANDESTIN) {
        if (random.rn2(7)) {
            mndx = pick_nasty(
                state.mons[PM_ARCHON].difficulty - 1,
                normalized,
            );
        }
    } else if (monster.cham === PM_DOPPELGANGER) {
        if (!random.rn2(7)) {
            mndx = pick_nasty(
                state.mons[PM_JABBERWOCK].difficulty - 1,
                normalized,
            );
        } else if (random.rn2(3)) {
            mndx = tt_doppel(monster, normalized);
        } else if (!random.rn2(3)) {
            mndx = random.rn1(
                PM_APPRENTICE - PM_STUDENT + 1,
                PM_STUDENT,
            );
            if (mndx === state.urole?.guardnum) mndx = NON_PM;
        } else {
            tryct = 5;
            do {
                mndx = random.rn1(SPECIAL_PM - LOW_PM, LOW_PM);
                if (humanoid(state.mons[mndx])
                    && polyok(state.mons[mndx])) break;
            } while (--tryct > 0);
            if (!tryct) mndx = NON_PM;
        }
    } else if (monster.cham === PM_CHAMELEON) {
        if (!random.rn2(3)) {
            mndx = pick_animal(normalized);
            // mon.c:4855-4868 retries one animal on Rogue when its glyph is
            // lowercase; the second choice is accepted regardless of case.
            if (newchamIsRogue(state) && !isUpperMonster(state.mons[mndx]))
                mndx = pick_animal(normalized);
        }
    } else if (monster.cham === PM_VLAD_THE_IMPALER
               || monster.cham === PM_VAMPIRE
               || monster.cham === PM_VAMPIRE_LEADER) {
        mndx = pickvampshape(monster, normalized);
    } else if (monster.cham === NON_PM) {
        const armor = which_armor(monster, W_ARM, state);
        if (armor && Is_dragon_scales(armor)) {
            mndx = Dragon_scales_to_pm(armor, state).pmidx;
        } else if (armor && Is_dragon_mail(armor)) {
            mndx = Dragon_mail_to_pm(armor, state).pmidx;
        }
    }
    if (mndx === NON_PM && !allowFallback) return NON_PM;
    if (mndx === NON_PM) {
        tryct = 50;
        do {
            mndx = random.rn1(SPECIAL_PM - LOW_PM, LOW_PM);
        } while (--tryct > 0
                 && !validspecmon(monster, mndx, state)
                 && (tryct > 40 && newchamIsRogue(state)
                     && !isUpperMonster(state.mons[mndx])));
    }
    return mndx;
}

// C's random fallback is part of select_newcham_form(), but must be callable
// separately when monpolycontrol is active: the prompt sits between the
// species-specific selection and this fallback in the C source.
function random_newcham_form(monster, normalized) {
    const { random, state } = normalized;
    let mndx = NON_PM;
    let tryct = 50;
    do {
        mndx = random.rn1(SPECIAL_PM - LOW_PM, LOW_PM);
    } while (--tryct > 0
             && !validspecmon(monster, mndx, state)
             && (tryct > 40 && newchamIsRogue(state)
                 && !isUpperMonster(state.mons[mndx])));
    return mndx;
}

function pick_animal(normalized) {
    const { state } = normalized;
    if (!state.ga?.animal_list) mon_animal_list(true, state);
    if (!state.ga?.animal_list_count) return NON_PM;
    return state.ga.animal_list[
        normalized.random.rn2(state.ga.animal_list_count)
    ];
}

function isUpperMonster(species) {
    const symbol = monsterClassSymbol(species?.mlet);
    return typeof symbol === 'string'
        ? symbol >= 'A' && symbol <= 'Z' : false;
}

// C ref: mon.c accept_newcham_form() (5229-5252).
export function accept_newcham_form(monster, mndx, state = game) {
    if (!Number.isInteger(mndx) || mndx < LOW_PM
        || mndx >= state.mons.length) return null;
    const species = state.mons[mndx];
    if ((state.mvitals?.[mndx]?.mvflags ?? 0) & G_GENOD) return null;
    if (mndx === PM_ORC || mndx === PM_GIANT
        || mndx === PM_ELF || mndx === PM_HUMAN) return null;
    if (is_mplayer(species)) return species;
    if ((species.mflags2 & M2_SHAPESHIFTER)
        && mndx === monster.cham) return species;
    return species.mflags2 & M2_NOPOLY ? null : species;
}

// C ref: mon.c mgender_from_permonst() (5254-5272).
export function mgender_from_permonst(monster, species, random) {
    if (is_male(species)) monster.female = false;
    else if (is_female(species)) monster.female = true;
    else if (!is_neuter(species) && !random.rn2(10)
             // C's is_vampshifter() includes Vlad, even while it is in a
             // non-vampire visible form.
             && !is_vampire(species)
             && !is_vampshifter(monster)) {
        monster.female = !monster.female;
    }
}

function shapeRedraw(x, y, normalized) {
    if (typeof normalized.redrawSquare === 'function') {
        normalized.redrawSquare(x, y, normalized.state, normalized);
    } else if (typeof normalized.hooks?.newsym === 'function') {
        normalized.hooks.newsym(x, y, normalized);
    } else if (normalized.state === game) {
        newsym(x, y, normalized.state);
    }
}

function shapeObjectNext(obj) {
    return obj?.nobj ?? null;
}

function shapeOldNames(monster, state, msg, env = {}) {
    const oldname = msg
        ? x_monnam(monster, monster.mtame ? ARTICLE_YOUR : ARTICLE_THE,
            null, SUPPRESS_SADDLE, false, state, env)
        : '';
    const l_oldname = x_monnam(
        monster,
        ARTICLE_THE,
        null,
        has_mgivenname(monster) ? SUPPRESS_SADDLE : 0,
        false,
        state,
        env,
    );
    return {
        oldname: oldname ? upstart(oldname) : '',
        l_oldname,
    };
}

function shapeIsDigesting(species) {
    return Boolean(attacktype_fordmg(species, AT_ENGL, AD_DGST));
}

function apply_newcham(
    monster,
    target,
    normalized,
    ncflags = 0,
    capturedNames = null,
) {
    const steps = apply_newcham_steps(
        monster,
        target,
        normalized,
        ncflags,
        capturedNames,
    );
    // makemon.c newmonhp() and light.c del_light_source() can report through
    // impossible() (dungeon.c builds_up() on a level of dungeon -1, a missing
    // light source). A caller that can wait passes impossible_printer() as
    // env.onImpossible (makemon_runtime(), makemon_revival()), and the report
    // prints where C prints it; any other queues it. The `async` callers that
    // reach newcham() during play (newcham_distress(), vamp_shift(), zap.c
    // bhitm() and others: 28 calls in 21 functions) pass none yet, and they
    // do not print the notice queue after newcham()'s draws either, which
    // scripts/queued-output-calls.mjs reports once this driver is a
    // finish_steps() call.
    const onImpossible = normalized.onImpossible ?? sync_impossible;
    const advance = (value, failed = false) => {
        const step = failed ? steps.throw(value) : steps.next(value);
        if (step.done) return step.value;
        const result = step.value instanceof ImpossibleCall
            ? onImpossible(step.value.text, normalized.state)
            : step.value;
        if (result && typeof result.then === 'function') {
            return Promise.resolve(result).then(
                (settled) => advance(settled),
                (error) => advance(error, true),
            );
        }
        return advance(result);
    };
    return advance(undefined);
}

function* apply_newcham_steps(
    monster,
    target,
    normalized,
    ncflags = 0,
    capturedNames = null,
) {
    const { random, state } = normalized;
    const polyspot = Boolean(ncflags & NC_VIA_WAND_OR_SPELL);
    let msg = Boolean(ncflags & NC_SHOW_MSG);
    const seenorsensed = Boolean(normalized.canSpotMonster(monster, normalized));
    const olddata = monster.data;
    if (target === olddata) {
        normalized.syncResult = false;
        return false;
    }

    const names = capturedNames
        ?? shapeOldNames(monster, state, msg, normalized);
    const oldname = names.oldname;
    const l_oldname = names.l_oldname;

    mgender_from_permonst(monster, target, random);
    if (In_endgame(state.u?.uz, state) && is_mplayer(olddata)
        && has_mgivenname(monster)) {
        const given = monster.mextra?.mgivenname;
        if (typeof given === 'string') {
            const index = given.indexOf(' the ');
            if (index >= 0) monster.mextra.mgivenname = given.slice(0, index);
        }
    }

    if (monster.wormno) {
        const mx = monster.mx;
        const my = monster.my;
        // C mon.c:newcham() calls wormgone() directly. It clears wormno before
        // toss_wsegs() removes and redraws the tail, so redraw observers see
        // the released head state while the old slot is still being freed.
        wormgone(monster, {
            ...normalized,
            state,
            newsym: (x, y) => shapeRedraw(x, y, normalized),
        });
        place_monster(monster, mx, my, state);
    }
    if (M_AP_TYPE(monster) && target.mlet !== S_MIMIC)
        seemimic(monster, state, { newsym: (x, y) => shapeRedraw(x, y, normalized) });

    const hpn = monster.mhp;
    const hpd = monster.mhpmax;
    yield* newmonhp_steps(monster, target.pmidx, normalized);
    monster.mhp = Math.trunc(hpn * monster.mhp / hpd);
    if (monster.mhp < 0 || monster.mhp > monster.mhpmax)
        monster.mhp = monster.mhpmax;
    if (!monster.mhp) monster.mhp = 1;
    set_mon_data(monster, target, state);

    if (monster.mleashed) {
        if (!leashable(monster)) {
            yield m_unleash(monster, true, { ...normalized, state });
        } else {
            update_inventory(normalized);
        }
    }

    if (emits_light(olddata) !== emits_light(target)) {
        if (emits_light(olddata))
            yield* del_light_source_steps(LS_MONSTER, monster, state);
        if (emits_light(target)) {
            new_light_source(monster.mx, monster.my, emits_light(target),
                LS_MONSTER, monster, state);
        }
    }
    if (!monster.perminvis || permanentlyInvisible(olddata))
        monster.perminvis = permanentlyInvisible(target);
    monster.minvis = monster.invis_blkd ? false : monster.perminvis;
    if (monster.mundetected) {
        // C discards hideunder()'s return value.  Do not catch an error after
        // partially applying this state transition: the canonical helper (or
        // an explicitly supplied complete owner) must own the whole call.
        yield (normalized.hideunder ?? hideunder)(monster, {
            ...normalized,
            state,
            redraw: normalized.redraw
                ?? ((x, y) => shapeRedraw(x, y, normalized)),
        });
    }

    if (state.u?.ustuck === monster) {
        if (state.u.uswallow) {
            if (!attacktype(target, AT_ENGL)
                && !noncorporeal(target) && !is_whirly(target)
                && !(amorphous(target) || target.mlet === S_LIGHT)) {
                let trail = '';
                if (is_vampshifter(monster)) {
                    trail = ` which was a shapeshifted ${
                        noname_monnam(monster, ARTICLE_NONE,
                            state, normalized)}`;
                } else if (shapeIsDigesting(target)) {
                    trail = "'s stomach";
                }
                yield normalized.message(
                    `You ${amorphous(olddata) || is_whirly(olddata)
                        ? 'emerge from' : 'break out of'} ${l_oldname}${trail}!`,
                    state,
                    normalized,
                );
                msg = false;
                monster.mhp = 1;
            }
            if (attacktype(target, AT_ENGL)) {
                // C calls display.c swallowed(FALSE) to refresh the stomach
                // glyphs after a swallowed monster changes form.  Its return
                // is discarded, but its asynchronous redraw must finish in
                // source order.
                yield swallowed(false, state);
            } else {
                yield expels(monster, {
                    ...normalized,
                    state,
                    expulsionMessage: false,
                });
            }
        } else if ((!sticks(target) && !sticks(state.youmonst?.data))
                   || unsolid(target)) {
            // A12 owns the asynchronous cleanup contract; pass the complete
            // environment so its ball/chain and vision order remain intact.
            yield unstuck(monster, state, { ...normalized });
        }
    }

    if (target.pmidx === PM_LONG_WORM
        && (monster.wormno = get_wormno(state)) !== 0) {
        initworm(monster, random.rn2(5), { ...normalized, state });
        yield* place_worm_tail_randomly_steps(
            monster, monster.mx, monster.my, normalized);
    }
    monster.meverseen = false;
    shapeRedraw(monster.mx, monster.my, normalized);

    if (msg) {
        const seenNow = Boolean(normalized.canSpotMonster(monster, normalized));
        if (!seenNow) {
            if (seenorsensed)
                yield normalized.message(messageAt(`${oldname} disappears!`,
                    monster.mx, monster.my, state), state, normalized);
            yield usmellmon(target, normalized);
        } else if (!seenorsensed) {
            const current = x_monnam(
                monster,
                monster.mtame ? ARTICLE_YOUR : ARTICLE_A,
                null,
                0,
                false,
                state,
                normalized,
            );
            yield normalized.message(messageAt(`${upstart(current)} appears!`,
                monster.mx, monster.my, state), state, normalized);
        } else {
            yield normalized.message(messageAt(
                `${oldname} turns into ${noname_monnam(
                    monster,
                    ARTICLE_A,
                    state,
                    normalized,
                )}!`,
                monster.mx,
                monster.my,
                state,
            ), state, normalized);
        }
    }

    if (monster.cham === NON_PM && target.mlet === S_VAMPIRE
        && !Protection_from_shape_changers(state.u)) {
        monster.cham = pm_to_cham(monsndx(target), state);
    }

    // C mon.c:newcham() discards possibly_unwield()'s result and completes it
    // before armor breakage.
    yield possibly_unwield(monster, polyspot, { ...normalized, state });
    yield mon_break_armor(monster, polyspot, {
        ...normalized,
        state,
        random,
    });
    const weapon = monster.mw;
    if (!(monster.misc_worn_check & W_ARMG)
        && weapon?.otyp === CORPSE
        && touch_petrifies(state.mons?.[weapon.corpsenm])
        && !Resists_Elem(monster, STONE_RES, state)) {
        // mon.c passes !mon_moving so a hero-caused shape change keeps kill
        // credit. The source void call is a synchronous no-op unless this
        // exact corpse-contact branch can petrify the monster.
        yield import('./trap_effects.js').then(({ mselftouch }) => mselftouch(
            monster,
            'No longer petrify-resistant, ',
            !state.context?.mon_moving,
            { ...normalized, state },
        ));
    }
    // a wielded cockatrice corpse petrifies the new form outright
    if (monster.mhp < 1) {
        normalized.syncResult = true;
        return true;
    }
    maybe_set_terrain_effects(monster, olddata, state);
    check_gear_next_turn(monster);

    if (monster.minvent && !throws_rocks(target)) {
        for (let object = monster.minvent;
            object && monster.mhp > 0;) {
            // mon.c saves otmp2 before extraction.  flooreffects() may kill
            // the monster or change the extracted object's nobj link, but C
            // still advances to that saved successor.
            const next = shapeObjectNext(object);
            if (object.otyp !== BOULDER) {
                object = next;
                continue;
            }
            if (polyspot) bypass_obj(object, state);
            yield obj_extract_self(object, normalized);
            const floorEffects = normalized.floorEffects ?? flooreffects;
            const effect = floorEffects(object, monster.mx, monster.my, '', {
                ...normalized,
                state,
            });
            if (effect && typeof effect.then === 'function') {
                if (yield effect) {
                    object = next;
                    continue;
                }
            } else if (effect) {
                object = next;
                continue;
            }
            place_object(object, monster.mx, monster.my, {
                ...normalized,
                state,
            });
            object = next;
        }
    }
    if (monster === state.u?.usteed) {
        // C mon.c:newcham() calls poly_steed() after armor breakage and waits
        // for its dismount or saddle-adjustment effects before continuing.
        yield import('./steed.js').then(({ poly_steed }) => poly_steed(
            monster, olddata, state, normalized,
        ));
    }

    if (state.context?.mon_moving) {
        if (!u_at(monster.mux, monster.muy, state)) set_apparxy(monster, normalized);
        if (!monster.mpeaceful
            && onscary(monster.mux, monster.muy, monster, state)
            && monnear(monster, monster.mux, monster.muy, state)) {
            yield monflee(monster, random.rn1(9, 2), true, true, {
                ...normalized,
                state,
                random,
                canSeeMonster: normalized.canSeeMonster,
                fleeMessage: normalized.fleeMessage ?? monfleeMessage,
            });
        }
    }
    normalized.syncResult = true;
    return true;
}

// C ref: mon.c maybe_set_terrain_effects(). Flag a monster that polymorph or
// revival left in liquid it cannot fly over or breathe in; terrain_effects()
// resolves the flags in the next monster-moving phase.
export function maybe_set_terrain_effects(mtmp, oldmdat, state = game) {
    const mdat = mtmp.data;
    const cant_drown = (p) => is_swimmer(p) || amphibious(p) || breathless(p);
    const above = (p) => (is_flyer(p) || is_floater(p))
        && !(mtmp === state.u.usteed && (Flying(state.u) || Levitation(state.u)));
    let changed = false;
    const { mx, my } = mtmp;
    if (is_pool(mx, my, state) || Is_waterlevel(state.u.uz, state)
        || is_lava(mx, my, state) || IS_FOUNTAIN(state.level.at(mx, my)?.typ)) {
        const above_water = above(mdat);
        const was_above_water = Boolean(oldmdat) && above(oldmdat);
        if (!above_water) {
            changed = !oldmdat || above_water !== was_above_water;
            state.gp.pending_terrain_effects |= nonflyer_vs_liquid;
            mtmp.mstate |= nonflyer_vs_liquid;
        }
        if (!cant_drown(mdat)) {
            if (!changed)
                changed = !oldmdat || cant_drown(oldmdat) !== cant_drown(mdat);
            state.gp.pending_terrain_effects |= candrown_vs_liquid;
            mtmp.mstate |= candrown_vs_liquid;
        }
    }
    return changed;
}

// C ref: mon.c terrain_effects(). Run minliquid() for each monster that
// maybe_set_terrain_effects() flagged, and clear every monster's flags.
export async function terrain_effects(state = game, env = {}) {
    for (let mtmp = state.level?.monlist, mtmp2; mtmp; mtmp = mtmp2) {
        mtmp2 = mtmp.nmon;
        if (mtmp.mstate & TERRAIN_FALLOUT_MASK) {
            if (mtmp.mhp >= 1
                && (mtmp.mstate & (nonflyer_vs_liquid | candrown_vs_liquid)))
                await liveMinliquid(mtmp, { ...env, state });
            mtmp.mstate &= ~TERRAIN_FALLOUT_MASK;
        }
    }
}

function newchamSourceGate(monster, state) {
    const olddata = monster.data;
    // C checks ordinary-monster immunity and uncancellation before it names
    // the old form or draws a replacement shape.
    if (monster.cham !== NON_PM) return true;
    if (is_rider(olddata)) return false;
    if (mbirth_limit(monsndx(olddata)) < MAXMONNO) return false;
    if (monster.mcan && !Protection_from_shape_changers(state.u)) {
        monster.cham = pm_to_cham(monsndx(olddata), state);
        if (monster.cham !== NON_PM) monster.mcan = false;
    }
    return true;
}

// C ref: mon.c newcham() (5278-5534), including the NULL target selector.
// This is deliberately a hybrid return: source paths with no asynchronous
// owner finish synchronously, while wizard control, messages, floor effects,
// and attachment cleanup return the Promise for their caller to await.  This
// lets the synchronous level constructor preserve its contract without
// launching an unfinished shape transition.
export function newcham(monster, target = null, rawEnv = {}) {
    const normalized = newchamEnv(rawEnv);
    const { state } = normalized;
    if (!monster || !monster.data) return false;
    if (!newchamSourceGate(monster, state)) return false;
    const ncflags = rawEnv.ncflags ?? 0;
    const capturedNames = shapeOldNames(
        monster,
        state,
        Boolean(ncflags & NC_SHOW_MSG),
        normalized,
    );
    const applyTarget = (selected) => {
        if (!selected) return false;
        return apply_newcham(
            monster,
            selected,
            normalized,
            ncflags,
            capturedNames,
        );
    };
    const chooseTarget = () => {
        let tryct = 20;
        do {
            let mndx = select_newcham_form(monster, normalized, {
                allowFallback: false,
            });
            if (mndx === NON_PM)
                mndx = random_newcham_form(monster, normalized);
            const selected = accept_newcham_form(monster, mndx, state);
            if (selected && tryct > 15 && newchamIsRogue(state)
                && !isUpperMonster(selected)) {
                // Keep C's retry countdown and selection order intact.
                continue;
            }
            if (selected) return selected;
        } while (--tryct > 0);
        return null;
    };
    if (target == null) {
        // C calls wiz_force_cham_form after every species-specific selector,
        // even when that selector already supplied a valid form.  The prompt
        // is therefore part of the transition rather than an optional test
        // override.
        if (state.wizard && state.iflags?.mon_polycontrol) {
            const chooseWithWizard = async () => {
                let tryct = 20;
                do {
                    const speciesChoice = select_newcham_form(
                        monster,
                        normalized,
                        { allowFallback: false },
                    );
                    const forced = await wiz_force_cham_form(
                        monster,
                        normalized,
                    );
                    let mndx = forced;
                    if (mndx === NON_PM)
                        mndx = random_newcham_form(monster, normalized);
                    const selected = accept_newcham_form(
                        monster,
                        mndx,
                        state,
                    );
                    // `speciesChoice` is intentionally evaluated first even
                    // though wizard control replaces it, matching C's
                    // source call/RNG order.
                    void speciesChoice;
                    if (selected && tryct > 15 && newchamIsRogue(state)
                        && !isUpperMonster(selected)) continue;
                    if (selected) return applyTarget(selected);
                } while (--tryct > 0);
                return false;
            };
            return chooseWithWizard();
        }
        target = chooseTarget();
        if (!target) return false;
    } else if (state.mons?.[target.pmidx] !== target) {
        throw new TypeError('newcham target must be a catalog monster');
    } else if (state.mvitals?.[target.pmidx]?.mvflags & G_GENOD) {
        return false;
    }
    return applyTarget(target);
}

export function newcham_initial(monster, rawEnv = {}) {
    // makemon.c invokes the same NULL-target newcham selector.  In particular,
    // wizard mon_polycontrol owns the prompt here; forcedForm is not a
    // production input and is intentionally ignored.
    return newcham(monster, null, { ...rawEnv, ncflags: 0 });
}

// C ref: mon.c newcham(..., NC_SHOW_MSG), the monster-turn caller. Its
// selected target is passed through unchanged so only one selector consumes
// random calls.
export async function newcham_distress(monster, target = null, rawEnv = {}) {
    const normalized = newchamEnv(rawEnv);
    preflight_newcham_distress(monster, normalized);
    return newcham(monster, target, {
        ...normalized,
        ncflags: NC_SHOW_MSG,
    });
}

export function preflight_newcham_distress(monster, rawEnv = {}) {
    // newchamEnv() rejects an incomplete random injection before mutation.
    newchamEnv(rawEnv);
    if (!Number.isInteger(monster.mhpmax) || monster.mhpmax <= 0
        || !Number.isInteger(monster.mhp) || monster.mhp <= 0) {
        throw new TypeError('newcham_distress requires positive integer hit points');
    }
    return true;
}

function coordinateDescriptionForPrompt(x, y, state, mode) {
    const dx = x - (state.u?.ux ?? 0);
    const dy = y - (state.u?.uy ?? 0);
    if (mode === GPCOORDS_MAP) return `<${x},${y}>`;
    if (mode === GPCOORDS_SCREEN) {
        return `[${String(y + 2).padStart(2, '0')},${String(x).padStart(2, '0')}]`;
    }
    const full = mode === GPCOORDS_COMFULL;
    if (!dx && !dy) return '(here)';
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
        const vertical = dy < 0 ? 'north' : dy > 0 ? 'south' : '';
        const horizontal = dx < 0 ? 'west' : dx > 0 ? 'east' : '';
        return `(${vertical}${horizontal})`;
    }
    const parts = [];
    if (dy) parts.push(`${Math.abs(dy)}${dy < 0
        ? (full ? 'north' : 'n') : (full ? 'south' : 's')}`);
    if (dx) parts.push(`${Math.abs(dx)}${dx < 0
        ? (full ? 'west' : 'w') : (full ? 'east' : 'e')}`);
    return `(${parts.join(',')})`;
}

// C ref: mon.c pickvampshape(). The initial form is selected from the true
// vampire species, then a genocided result or a failed 25% shape-change roll
// returns the true form. The Vlad special-item guard deliberately skips the
// wolf and bat/fog draws, matching the fall-through structure in C.
export function pickvampshape(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const uppercaseOnly = on_level(state.u?.uz, state.rogue_level);
    let mndx = monster.cham;
    let wolfchance = 10;
    switch (monster.cham) {
    case PM_VLAD_THE_IMPALER:
        if (mon_has_special(monster)) break;
        wolfchance = 3;
        // FALLTHROUGH
    case PM_VAMPIRE_LEADER:
        if (!random.rn2(wolfchance) && !uppercaseOnly
            && !is_pool_or_lava(monster.mx, monster.my, state)) {
            mndx = PM_WOLF;
            break;
        }
        // FALLTHROUGH
    case PM_VAMPIRE:
        mndx = !random.rn2(4) && !uppercaseOnly
            ? PM_FOG_CLOUD : PM_VAMPIRE_BAT;
        break;
    default:
        break;
    }
    const mvitals = state.svm?.mvitals ?? state.mvitals ?? [];
    if ((mvitals[mndx]?.mvflags ?? 0) & G_GENOD
        || (monster.data !== state.mons?.[monster.cham]
            && !random.rn2(4))) {
        return monster.cham;
    }
    return mndx;
}

// C ref: mon.c isspecmon(). Quest leader identity is stored separately from
// the ordinary special-monster flags, so all four predicates remain visible.
export function isspecmon(monster, state = game) {
    const leaderId = state.svq?.quest_status?.leader_m_id;
    return Boolean(monster.isshk || monster.ispriest || monster.isgd
        || (Number.isInteger(monster.m_id)
            && Number.isInteger(leaderId)
            && monster.m_id === leaderId));
}

// C ref: mon.c validspecmon(). A special monster may only become a form that
// has a head and does not reject taking items; ordinary forms use the shared
// accept_newcham_form() catalog checks.
export function validspecmon(monster, mndx, state = game) {
    if (mndx === NON_PM) return true;
    const species = accept_newcham_form(monster, mndx, state);
    if (!species) return false;
    if (isspecmon(monster, state)
        && (notake(species) || !has_head(species))) return false;
    return true;
}

// C ref: mon.c validvamp(). The mndxRef object carries C's int *mndx_p so
// vampire class fallback can replace the requested form in place.
export function validvamp(monster, mndxRef, monclass, state = game) {
    if (!mndxRef || !Number.isInteger(mndxRef.value))
        throw new TypeError('validvamp requires an mndx reference');
    let mndx = mndxRef.value;
    if (!is_vampshifter(monster)) return validspecmon(monster, mndx, state);
    if (monster.cham === PM_VLAD_THE_IMPALER
        && mon_has_special(monster)) {
        mndxRef.value = PM_VLAD_THE_IMPALER;
        return true;
    }
    if (ismnum(mndx) && is_shapeshifter(state.mons[mndx])) {
        mndxRef.value = monster.cham;
        return true;
    }
    if (mndx === PM_WOLF) return monster.cham !== PM_VAMPIRE;
    if (mndx === PM_FOG_CLOUD || mndx === PM_VAMPIRE_BAT) return true;
    switch (monclass) {
    case S_VAMPIRE:
        mndx = monster.cham;
        break;
    case S_BAT:
        mndx = PM_VAMPIRE_BAT;
        break;
    case S_VORTEX:
        mndx = PM_FOG_CLOUD;
        break;
    case S_DOG:
        if (monster.cham !== PM_VAMPIRE) {
            mndx = PM_WOLF;
            break;
        }
        // FALLTHROUGH
    default:
        mndx = NON_PM;
        break;
    }
    mndxRef.value = mndx;
    return mndx !== NON_PM;
}

// C ref: mon.c wiz_force_cham_form(). The getlin operation is injected for
// replay and unit tests; the normal caller reaches windows.c getlin().
export async function wiz_force_cham_form(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const input = rawEnv.getlin ?? getlin;
    const message = rawEnv.message ?? ttyPline;
    // mon.c:5087-5088.
    const mode = state.iflags.getpos_coords !== GPCOORDS_NONE
        ? state.iflags.getpos_coords : GPCOORDS_MAP;
    let prompt = `Change ${noit_mon_nam(monster, state, rawEnv)}`;
    const suffix = ` @ ${coordinateDescriptionForPrompt(
        monster.mx,
        monster.my,
        state,
        mode,
    )} into what?`;
    const promptLength = prompt.length + suffix.length;
    if (promptLength >= QBUFSZ) {
        prompt = prompt.slice(0, prompt.length - (promptLength - (QBUFSZ - 1)));
    }
    prompt += suffix;

    let buf = '';
    let prevbuf = '';
    let monclass = 0;
    let mndx = NON_PM;
    let tryct = 5;
    do {
        if (tryct === 4
            && prompt.length + ' kind of monster'.length < QBUFSZ) {
            prompt = `${prompt.slice(0, -1)} kind of monster?`;
        }
        monclass = 0;
        buf = mungspaces(await input(prompt, state));
        if (buf === '\x1b') break;
        if (buf === '*' || lcase(buf) === 'random') {
            mndx = NON_PM;
            break;
        }
        const mndxRef = { value: name_to_mon(buf, { state }) };
        mndx = mndxRef.value;
        if (mndx === NON_PM) {
            monclass = name_to_monclass(buf, mndxRef, { state });
            mndx = mndxRef.value;
            if (monclass && mndx === NON_PM) {
                mndx = mkclass_poly(monclass, { state, random });
                mndxRef.value = mndx;
            }
        }
        if (ismnum(mndx) && validvamp(monster, mndxRef, monclass, state)) {
            mndx = mndxRef.value;
            break;
        }
        mndx = NON_PM;
        await message("It can't become that.", state, rawEnv);
    } while (--tryct > 0);
    if (!tryct) await message(thats_enough_tries, state, rawEnv);
    const finalRef = { value: mndx };
    if (is_vampshifter(monster)
        && !validvamp(monster, finalRef, monclass, state)) {
        mndx = pickvampshape(monster, { state, random });
    } else {
        mndx = finalRef.value;
    }
    // EDIT_GETLIN is disabled in this build, so C's nhUse(prevbuf) branch is
    // absent. Keep the local to document that the previous answer is scoped
    // to that compile-time branch.
    void prevbuf;
    return mndx;
}

// C ref: mon.c decide_to_shapeshift(). The only naturally live initial-D:1
// shifters are restored Mausoleum vampires with STRAT_WAITFORU, which exit
// without RNG. The remaining empty-inventory chameleon/vampire cases are
// retained for the same source boundary. An amorphous shifted vampire that
// changes inside a closed door is moved through the canonical teleport owner
// before the shape transition, as in C.
export async function decide_to_shapeshift(monster, rawEnv = {}) {
    const normalized = normalizedDistressEnv(rawEnv);
    const { random, state } = normalized;
    const vampireShifter = is_vampshifter(monster);
    if (vampireShifter
        && (monster.mstrategy & STRAT_WAITFORU)) {
        return false;
    }
    const shapeEnv = await printQueued(newchamDistressEnv(normalized));
    preflight_newcham_distress(monster, shapeEnv);
    let target = null;
    let change = false;
    const wasFemale = Boolean(monster.female);

    if (!vampireShifter) {
        if (!monster.mspec_used && !random.rn2(6)) {
            change = true;
            monster.mspec_used = 3 + random.rn2(10);
        }
    } else if (monster.data?.mlet !== S_VAMPIRE) {
        if (monster.mhp <= Math.trunc((monster.mhpmax + 5) / 6)
            && random.rn2(4)
            && ismnum(monster.cham)) {
            target = state.mons[monster.cham];
            change = true;
        } else if (monster.data === state.mons?.[PM_FOG_CLOUD]
            && monster.mhp === monster.mhpmax
            && !random.rn2(4)
            && (!normalized.canSeeMonster(monster, normalized)
                || dist2(
                    monster.mx,
                    monster.my,
                    state.u?.ux,
                    state.u?.uy,
                ) > BOLT_LIM * BOLT_LIM)) {
            const mndx = pickvampshape(monster, shapeEnv);
            if (ismnum(mndx)) {
                target = state.mons[mndx];
                change = target !== monster.data;
            }
        }
    } else if (monster.mhp >= Math.trunc(9 * monster.mhpmax / 10)
        && !random.rn2(6)
        && (!normalized.canSeeMonster(monster, normalized)
            || dist2(
                monster.mx,
                monster.my,
                state.u?.ux,
                state.u?.uy,
            ) > BOLT_LIM * BOLT_LIM)) {
        change = true;
    }

    if (change && vampireShifter && monster.data?.mlet !== S_VAMPIRE
        && amorphous(monster.data)
        && closedDoorAt(monster.mx, monster.my, state)) {
        const destination = enexto(
            monster.mx,
            monster.my,
            target ?? monster.data,
            { ...shapeEnv, state },
        );
        if (destination) {
            await rloc_to_async(monster, destination.x, destination.y, {
                ...shapeEnv,
                state,
                // Teleport reads newsym, while shape upkeep owns redrawSquare.
                // Keep a door escape on that same map owner.
                newsym: (x, y) => shapeRedraw(x, y, shapeEnv),
            });
        }
    }
    if (!change) return false;
    const changed = await newcham_distress(monster, target, shapeEnv);
    if (changed && is_vampshifter(monster)) {
        const species = monster.data;
        if (!is_male(species) && !is_female(species)
            && !is_neuter(species)) {
            monster.female = wasFemale;
        }
    }
    return changed;
}

// C ref: were.c counter_were().
export function counter_were(mndx) {
    switch (mndx) {
    case PM_WEREWOLF:
        return PM_HUMAN_WEREWOLF;
    case PM_HUMAN_WEREWOLF:
        return PM_WEREWOLF;
    case PM_WEREJACKAL:
        return PM_HUMAN_WEREJACKAL;
    case PM_HUMAN_WEREJACKAL:
        return PM_WEREJACKAL;
    case PM_WERERAT:
        return PM_HUMAN_WERERAT;
    case PM_HUMAN_WERERAT:
        return PM_WERERAT;
    default:
        return -1;
    }
}

const UNKNOWN_LYCANTHROPE = Symbol('unknown lycanthrope');

function preflightNewWere(monster, normalized) {
    const { state } = normalized;
    if (Protection_from_shape_changers(state.u)
        && is_human(monster.data)) {
        return null;
    }
    const targetIndex = counter_were(monster.data?.pmidx);
    const target = state.mons?.[targetIndex];
    // new_were() prints C's impossible() for an unknown lycanthrope.
    if (!target || target.pmidx !== targetIndex) return UNKNOWN_LYCANTHROPE;
    return target;
}

function applyNewWereForm(monster, target, state, redrawSquare) {
    set_mon_data(monster, target, state);
    if (helpless(monster)) {
        monster.msleeping = false;
        monster.mfrozen = 0;
        monster.mcanmove = true;
    }
    const healing = Math.trunc((monster.mhpmax - monster.mhp) / 4);
    healmon(monster, healing, 0);
    redrawSquare(monster.mx, monster.my, state);
    return true;
}

function newWereTargetName(target) {
    return is_human(target)
        ? 'human'
        : (target.pmnames?.[2] ?? '').slice(4);
}

async function announceNewWere(monster, target, normalized) {
    if (normalized.canSeeMonster(monster, normalized)
        && !Hallucination(normalized.state.u)) {
        await normalized.message(
            `${Monnam(monster, normalized.state, normalized)} changes into a ${newWereTargetName(target)}.`,
            normalized.state,
            normalized,
        );
    }
}

// C ref: were.c new_were() (95-138). Feedback precedes set_mon_data(); the
// source then wakes helpless monsters, heals a quarter of lost HP, redraws,
// checks equipment, and finally handles the monster-moving fear branch.
export async function new_were(monster, rawEnv = {}) {
    const normalized = normalizedDistressEnv(rawEnv);
    const { state } = normalized;
    const target = preflightNewWere(monster, normalized);
    if (target === UNKNOWN_LYCANTHROPE) {
        await impossible(
            `unknown lycanthrope ${monster.data.pmnames[NEUTRAL]}.`,
            state, normalized);
        return false;
    }
    if (!target) return false;

    await announceNewWere(monster, target, normalized);

    // were.c new_were() calls newsym(). normalizedDistressEnv() supplies it
    // for the live game; a synthetic state with no redraw of its own must
    // not repaint the live map.
    const changed = applyNewWereForm(
        monster,
        target,
        state,
        (x, y, owner) => normalized.redrawSquare?.(x, y, owner, normalized),
    );
    await mon_break_armor(monster, false, {
        ...normalized,
        state,
        random: normalized.random,
    });
    // C were.c:new_were() discards this result after armor breakage.
    await possibly_unwield(monster, false, { ...normalized, state });

    const onScary = normalized.onScary ?? onscary;
    const nearMonster = normalized.monNear ?? monnear;
    if (state.context?.mon_moving && !monster.mpeaceful
        && onScary(monster.mux, monster.muy, monster, state)
        && nearMonster(monster, monster.mux, monster.muy, state)) {
        const flee = normalized.monFlee ?? monflee;
        await flee(
            monster,
            normalized.random.rn1(9, 2),
            true,
            true,
            {
                ...normalized,
                canSeeMonster: normalized.canSeeMonster,
                fleeMessage: normalized.fleeMessage ?? monfleeMessage,
            },
        );
    }

    return changed;
}

// C ref: mon.c m_respond_shrieker(). makemon() ignores its return here, but
// its creation side effects and random calls remain part of the shriek.
async function m_respond_shrieker(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const message = rawEnv.message ?? ttyPline;
    if (!Deaf(state.u)) {
        await message(`${Monnam(monster, state)} shrieks.`, state, rawEnv);
        // mon.c:4110. stop_occupation() runs on every shriek the hero hears,
        // even with no occupation: its nomul(0) ends a finished travel's
        // context.run, so the next turn refreshes T: on the status line.
        // allmain.js imports this file, so its stop_occupation() is loaded
        // when a caller supplies none.
        const stopOccupation = rawEnv.stopOccupation
            ?? (async (env) => (await import('./allmain.js'))
                .stop_occupation(env.state, env));
        await stopOccupation({ ...rawEnv, state, message });
    }
    if (!random.rn2(10)) {
        // mon.c:4098-4101. The conditional draws rn2(13) first, and only
        // its purple worm arm calls monmax_difficulty_lev(), whose
        // level_difficulty() can print builds_up()'s report.
        let species = null;
        if (!random.rn2(13)) {
            const strong = state.mons?.[PM_PURPLE_WORM]?.difficulty
                > Math.trunc((await finish_steps(
                    level_difficulty_steps(state), impossible_printer(state))
                    + state.u.ulevel) / 2);
            species = state.mons?.[strong
                ? PM_BABY_PURPLE_WORM : PM_PURPLE_WORM];
        }
        const makeMonster = rawEnv.makemon ?? makemon_runtime;
        await makeMonster(species, 0, 0, 0, {
            ...rawEnv,
            state,
            random,
            message,
            // makemon.c:1492 prints the appearance line with Norep().
            norepMessage: norep_printer(rawEnv),
            hooks: {
                ...(rawEnv.hooks ?? {}),
                ...(rawEnv.stopOccupation
                    ? { stopOccupation: rawEnv.hooks?.stopOccupation
                        ?? ((_monster, hookEnv) =>
                            rawEnv.stopOccupation(hookEnv)) }
                    : {}),
            },
        });
    }
    await finish_steps(aggravate_steps(state, random),
        impossible_printer(state));
}

// C ref: mon.c m_respond_medusa() (4109-4120). The first gaze slot is run in
// attack order; C discards gazemu()'s result but completes its effects before
// m_respond() continues to the Erinys branch.
async function m_respond_medusa(monster, rawEnv = {}) {
    for (const attack of monster.data?.mattk ?? []) {
        if (attack.aatyp === AT_GAZE) {
            await gazemu(monster, attack, rawEnv);
            break;
        }
    }
}

// C ref: mon.c m_respond(). The predicates are deliberately kept in source
// order: an adjacent shrieker can summon before the Medusa and Erinys tests.
export async function m_respond(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    if (monster.data?.msound === MS_SHRIEK
        && !um_dist(monster.mx, monster.my, 1, state)) {
        await m_respond_shrieker(monster, rawEnv);
    }
    if (monster.data === state.mons?.[PM_MEDUSA]
        && couldsee(monster.mx, monster.my, state)) {
        await m_respond_medusa(monster, rawEnv);
    }
    if (monster.data === state.mons?.[PM_ERINYS]
        && !monster.mpeaceful && m_canseeu(monster, state)) {
        await finish_steps(aggravate_steps(state, rawEnv.random ?? coreRandom),
            impossible_printer(state));
    }
}

// C ref: mon.c qst_guardians_respond(). The role's guardian species is the
// JavaScript equivalent of quest_info(MS_GUARDIAN), even after a shape change.
export async function qst_guardians_respond(rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const message = rawEnv.message ?? ttyPline;
    const qGuardian = state.mons[quest_info(MS_GUARDIAN, state)];
    let gotMad = 0;
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1) continue;
        if (monster.data === qGuardian && monster.mpeaceful) {
            monster.mpeaceful = false;
            if (canseemon(monster, state)) ++gotMad;
        }
    }
    if (gotMad && !Hallucination(state.u)) {
        const who = gotMad > 1
            ? makeplural(pmname(qGuardian, NEUTRAL))
            : pmname(qGuardian, NEUTRAL);
        await message(
            `The ${who} ${vtense(who, 'appear')} to be angry too...`,
            state,
            rawEnv,
        );
    }
}

function responseMessage(text, monster, state, rawEnv) {
    const message = rawEnv.message ?? ttyPline;
    return message(messageAt(text, monster.mx, monster.my, state), state, rawEnv);
}

// C ref: mon.c peacefuls_respond(). This is asynchronous because the port's
// message and monster-noise owners are asynchronous; all source predicates,
// draws, and state writes remain in C order.
export async function peacefuls_respond(attacked, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const message = rawEnv.message ?? ttyPline;
    const attackedIndex = monsndx(attacked.data);
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1 || monster === attacked) continue;
        if (mindless(monster.data) || !monster.mpeaceful
            || !couldsee(monster.mx, monster.my, state)
            || monster.msleeping || !monster.mcansee
            || !m_canseeu(monster, state)) continue;

        let buf = '';
        let exclaimed = false;
        let needPunct = false;
        if (humanoid(monster.data) || monster.isshk || monster.ispriest) {
            if (is_watch(monster.data)) {
                await message('"Halt!  You\'re under arrest!"', state, rawEnv);
                await angry_guards(
                    Deaf(state.u),
                    { ...rawEnv, state, message },
                );
            } else {
                if (!Deaf(state.u) && !random.rn2(5)) {
                    const gasp = maybe_gasp(monster, state, random);
                    if (gasp) {
                        if (lcase(gasp.slice(0, 4)) === 'gasp') {
                            buf = `${Monnam(monster, state)} gasps`;
                            needPunct = true;
                        } else {
                            buf = `${Monnam(monster, state)} exclaims "${gasp}"`;
                        }
                        exclaimed = true;
                    }
                }
                const isLeader = monster.data === state.mons[quest_info(MS_LEADER, state)];
                const isOwnGuardian = attacked.data
                    === state.mons?.[state.urole?.guardnum];
                if (monster.isshk || monster.ispriest
                    || (isLeader && !isOwnGuardian)) {
                    if (exclaimed)
                        await responseMessage(`${buf} then shrugs.`, monster,
                            state, rawEnv);
                    continue;
                }
                if (monster.data.mlevel < random.rn2(10)
                    && monster.data !== state.mons?.[state.urole?.guardnum]) {
                    const alreadyFleeing = monster.mflee || monster.mfleetim;
                    await monflee(monster, random.rn2(50) + 25, true,
                        !exclaimed, {
                            ...rawEnv,
                            state,
                            random,
                            canSeeMonster: rawEnv.canSeeMonster
                                ?? ((subject) => canseemon(subject, state)),
                            fleeMessage: rawEnv.fleeMessage
                                ?? monfleeMessage,
                        });
                    if (exclaimed) {
                        if (state.flags?.verbose && !alreadyFleeing) {
                            buf += ' and then turns to flee.';
                            needPunct = false;
                        }
                    } else {
                        exclaimed = true;
                    }
                }
                if (buf)
                    await responseMessage(buf + (needPunct ? '.' : ''),
                        monster, state, rawEnv);
                if (!monster.mtame) {
                    monster.mpeaceful = false;
                    monster.mstrategy &= ~STRAT_WAITMASK;
                    adjalign(-1, state);
                    if (!exclaimed)
                        await responseMessage(`${Monnam(monster, state)} gets angry!`,
                            monster, state, rawEnv);
                }
            }
        } else if (monster.data.mlet === attacked.data.mlet
            && big_little_match(attackedIndex, monsndx(monster.data), state)
            && !random.rn2(3)) {
            if (!random.rn2(4)) {
                await growl(monster, state, random);
                exclaimed = state.iflags?.last_msg === PLNMSG_GROWL;
            }
            if (random.rn2(6)) {
                const alreadyFleeing = monster.mflee || monster.mfleetim;
                await monflee(monster, random.rn2(25) + 15, true,
                    !exclaimed, {
                        ...rawEnv,
                        state,
                        random,
                        canSeeMonster: rawEnv.canSeeMonster
                            ?? ((subject) => canseemon(subject, state)),
                        fleeMessage: rawEnv.fleeMessage
                            ?? monfleeMessage,
                    });
                if (exclaimed && !alreadyFleeing)
                    await message('And then starts to flee.', state, rawEnv);
            }
        }
    }
}

// C ref: mon.c wake_msg(). The caller owns clearing msleeping after this
// visibility-dependent message has completed.
export async function wake_msg(monster, interesting, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const seeMonster = rawEnv.canSeeMonster
        ?? ((subject) => canseemon(subject, state));
    const message = rawEnv.message ?? ttyPline;
    if (!monster.msleeping || !seeMonster(monster, rawEnv)) return;

    const alive = (monster.data === state.mons?.[PM_FLESH_GOLEM]
        || monster.data?.pmidx === PM_FLESH_GOLEM)
        ? " It's alive!" : '';
    // C uses pline_mon() here (mon.c:4325), which performs set_msg_xy, so the
    // line carries a coordinate prefix under accessiblemsg. new_were()'s
    // sibling at were.c:113 uses plain pline() and must NOT be wrapped.
    await message(
        messageAt(
            `${Monnam(monster, state, rawEnv)} wakes up${interesting ? '!' : '.'}${alive}`,
            monster.mx,
            monster.my,
            state,
        ),
        state,
        rawEnv,
    );
}

// C ref: mon.c setmangry(). Elbereth hypocrisy is checked even when the
// target is already hostile or tame; only the peaceful non-pet arm angers
// the target and its witnesses. Message waits preserve the C output order.
export async function setmangry(monster, via_attack, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const random = rawEnv.random ?? coreRandom;
    const message = rawEnv.message ?? ttyPline;
    const { ux, uy } = state.u;

    if (via_attack && sengr_at('Elbereth', ux, uy, true, state)
        && (onscary(ux, uy, monster, state) || monster.mpeaceful)) {
        await message(youFeel('like a hypocrite.', state), state, rawEnv);
        adjalign(state.u.ualign.record > 5 ? -5 : -random.rnd(5), state);
        if (!Blind(state.u))
            await message('The engraving beneath you fades.', state, rawEnv);
        del_engr_at(ux, uy, state);
    }

    monster.mstrategy &= ~STRAT_WAITMASK;
    if (!monster.mpeaceful || monster.mtame) return;
    monster.mpeaceful = 0;
    adjalign(monster.ispriest ? (p_coaligned(monster, state) ? -5 : 2) : -1,
        state);
    if (humanoid(monster.data) || monster.isshk || monster.isgd) {
        if (couldsee(monster.mx, monster.my, state))
            await responseMessage(`${Monnam(monster, state, rawEnv)} gets angry!`,
                monster, state, rawEnv);
    } else {
        await growl(monster, state, random);
    }
    if (monster.data === state.mons[quest_info(MS_LEADER, state)])
        await qst_guardians_respond(rawEnv);
    if (!state.context.mon_moving)
        await peacefuls_respond(monster, rawEnv);
}

// C ref: mon.c wakeup(). Clear sleep, reveal hiding and finish the meal
// before attack reactions; priest and shop reactions use the old peacefulness.
export async function wakeup(monster, via_attack, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const was_sleeping = monster.msleeping;

    await wake_msg(monster, via_attack, rawEnv);
    monster.msleeping = 0;
    if (((monster.m_ap_type ?? 0) & M_AP_TYPMASK) !== M_AP_NOTHING) {
        // C ref: mon.c:4339-4343. Mimics come out of hiding, but a disguised
        // Wizard (M_AP_MONSTER) keeps his disguise.
        if (((monster.m_ap_type ?? 0) & M_AP_TYPMASK) !== M_AP_MONSTER) {
            await seemimic_async(monster, state, {});
        }
    } else if (state.context?.forcefight && !state.context?.mon_moving
               && monster.mundetected) {
        monster.mundetected = 0;
        await printQueued(newsym(monster.mx, monster.my, state));
    }
    // End the meal in this state; a state other than the live game must not
    // repaint the live map.
    await printQueued(finish_meating(monster, {
        ...rawEnv,
        redraw: rawEnv.redraw
            ?? (state === game ? newsym : () => {}),
    }));
    if (via_attack) {
        const was_peaceful = monster.mpeaceful;

        if (was_sleeping)
            await growl(monster, state, rawEnv.random ?? coreRandom);
        await setmangry(monster, true, rawEnv);
        if (was_peaceful) {
            if (monster.ispriest
                && in_rooms(monster.mx, monster.my, TEMPLE, state).length)
                await ghod_hitsu(monster, { ...rawEnv, state });
            if (monster.isshk && !state.u.ushops?.[0])
                hot_pursuit(monster, state);
        }
    }
}

// C ref: mon.c wake_nearto_core(). Frontend sound is cosmetic; wake messages,
// sleep and wait-strategy state, pet whistle tracking, and buried-zombie
// disturbance are observable.
export async function wake_nearto_core(
    x,
    y,
    distance,
    petcall,
    rawEnv = {},
) {
    const state = rawEnv.state ?? game;
    const seeMonster = rawEnv.canSeeMonster
        ?? ((monster) => canseemon(monster, state));
    const message = rawEnv.message ?? ttyPline;
    const disturbBuriedZombies = rawEnv.disturbBuriedZombies
        ?? ((nearX, nearY) =>
            disturb_buried_zombies(nearX, nearY, state));
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1
            || (distance !== 0
                && dist2(monster.mx, monster.my, x, y) >= distance)) {
            continue;
        }
        await wake_msg(monster, false, {
            ...rawEnv,
            state,
            canSeeMonster: seeMonster,
            message,
        });
        monster.msleeping = false;
        if (!(monster.data?.geno & G_UNIQ))
            monster.mstrategy &= ~STRAT_WAITMASK;
        if (state.context?.mon_moving || !petcall) continue;
        if (monster.mtame) {
            if (!monster.isminion) {
                monster.mextra ??= {};
                monster.mextra.edog ??= {};
                monster.mextra.edog.whistletime = state.moves;
            }
            mon_track_clear(monster);
        }
    }
    await disturbBuriedZombies(x, y, rawEnv);
}

// C ref: mon.c wake_nearby() (4366-4370). Accept the old object-only call
// shape used by existing JavaScript callers as well as C's explicit boolean.
export async function wake_nearby(petcallOrEnv = false, rawEnv = {}) {
    const env = petcallOrEnv && typeof petcallOrEnv === 'object'
        ? petcallOrEnv : rawEnv;
    const petcall = typeof petcallOrEnv === 'boolean'
        ? petcallOrEnv : false;
    const state = env.state ?? game;
    return wake_nearto_core(state.u.ux, state.u.uy, state.u.ulevel * 20,
        petcall, { ...env, state });
}

export async function wake_nearto(x, y, distance, rawEnv = {}) {
    return wake_nearto_core(x, y, distance, false, rawEnv);
}

// C ref: mon.c seemimic() (4406-4426), which strips a mimic's disguise. C's
// own comment above it says the caller must have checked for mimicry first,
// and the one ported caller -- apply.c use_stethoscope()'s monster arm -- does.
//
// is_blocker_appear is read before the appearance is cleared and used after,
// because the point of the pair is that a mimic which was blocking light as a
// boulder or a door stops blocking it once it is recognized. does_block() is
// asked again afterwards so that a square blocked by something else as well --
// a real boulder lying there, a cloud -- keeps its block.
export function seemimic(mtmp, state = game, env = {}) {
    const is_blocker_appear = is_lightblocker_mappear(mtmp);

    if (has_mcorpsenm(mtmp))
        freemcorpsenm(mtmp);

    mtmp.m_ap_type = M_AP_NOTHING;
    mtmp.mappearance = 0;

    /*
     *  Discovered mimics don't block light.
     */
    if (is_blocker_appear
        && !does_block(mtmp.mx, mtmp.my, state.level.at(mtmp.mx, mtmp.my),
                       state))
        (env.unblockPoint ?? unblock_point)(mtmp.mx, mtmp.my, state);

    (env.newsym ?? newsym)(mtmp.mx, mtmp.my);
}

// mon.c seemimic() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function seemimic_async(...args) {
    return printQueued(seemimic(...args));
}

// C ref: mon.c normal_shape() (4434-4464). Revert a chameleon or vampire to
// its recorded natural form, turn a werecreature back into human form, and
// reveal a mimic. A Promise is returned whenever the shared transition crosses
// an asynchronous owner, so callers can preserve C's state and output order.
export function normal_shape(mon, state = game, rawEnv = {}) {
    const mcham = Number(mon.cham);
    const redrawSquare = rawEnv.redrawSquare
        ?? rawEnv.redraw
        ?? newsym;
    const finishMimic = () => {
        if (M_AP_TYPE(mon) !== M_AP_NOTHING) {
            if (!mon.meating) {
                if (M_AP_TYPE(mon) !== M_AP_MONSTER) mon.msleeping = 1;
                seemimic(mon, state, {
                    ...rawEnv,
                    newsym: redrawSquare,
                });
            } else {
                finish_meating(mon, { ...rawEnv, redraw: redrawSquare });
            }
        }
        return undefined;
    };
    const finishWere = () => {
        if (!(is_were(mon.data) && mon.data.mlet !== S_HUMAN))
            return finishMimic();
        return new_were(mon, {
            ...rawEnv,
            state,
            redrawSquare,
        }).then(finishMimic);
    };
    if (ismnum(mcham)) {
        const mcan = mon.mcan;
        const target = state.mons?.[mcham];
        if (!target) return finishWere();
        const pending = newcham(
            mon,
            target,
            { ...rawEnv, state, ncflags: NC_SHOW_MSG, redrawSquare },
        );
        const afterShape = () => {
            /* reverting might have killed it */
            if (mon.mhp < 1) return undefined;
            mon.cham = NON_PM;
            // newcham() may uncancel a polymorphing monster; C overrides that.
            if (mcan) mon.mcan = 1;
            // mon.c:4443. Every caller waits, so display.c newsym()'s
            // impossible() reports print here, where C prints them.
            const drawn = redrawSquare === newsym
                ? newsym_async(mon.mx, mon.my, { state })
                : redrawSquare(mon.mx, mon.my);
            return drawn && typeof drawn.then === 'function'
                ? drawn.then(finishWere) : finishWere();
        };
        if (pending && typeof pending.then === 'function')
            return pending.then(afterShape);
        return afterShape();
    }
    return finishWere();
}

// C ref: mon.c rescham() (4621-4626). Protection from shape changers applies
// to every living monster currently on the level, including mimics. Await each
// normal_shape() result so a Promise-returning transition cannot be dropped.
export async function rescham(state = game, rawEnv = {}) {
    const monsters = [];
    iter_mons((monster) => monsters.push(monster), state);
    for (const monster of monsters) {
        await printQueued(normal_shape(monster, state, rawEnv));
    }
}

// C ref: mon.c m_restartcham() (4629-4638). A cancelled shapechanger stays
// natural, while a sleeping mimic gets its disguise rebuilt before redraw.
export function m_restartcham(mon, state = game, rawEnv = {}) {
    if (!mon.mcan) mon.cham = pm_to_cham(monsndx(mon.data), state);
    if (mon.data?.mlet === S_MIMIC && mon.msleeping) {
        set_mimic_sym(mon, {
            ...rawEnv,
            state,
            random: rawEnv.random ?? coreRandom,
        });
        newsym(mon.mx, mon.my);
    }
}

// C ref: mon.c restartcham() (4640-4644). Re-enable shape changing and
// hiding for every living, on-map monster.
export function restartcham(state = game, rawEnv = {}) {
    iter_mons(
        (monster) => m_restartcham(monster, state, rawEnv),
        state,
    );
}

async function wakeNearForWereHowl(x, y, distance, normalized) {
    return wake_nearto(x, y, distance, {
        ...normalized,
        canSeeMonster: (monster) =>
            normalized.canSeeMonster(monster, normalized),
        message: normalized.message,
    });
}

// C ref: were.c were_change(). The chance denominator and draw placement
// retain day/night and full-moon behavior. The optional soundEffect hook owns
// frontend audio only; the screen message and wake_nearto() state are handled
// here for the ordinary initial-level monster list.
export async function were_change(monster, rawEnv = {}) {
    if (!is_were(monster?.data)) return false;
    const normalized = normalizedDistressEnv(rawEnv);
    const { random, state } = normalized;
    if (!state.gw || !Number.isInteger(state.gw.were_changes)) {
        throw new TypeError(
            'were_change requires initialized gw.were_changes',
        );
    }
    const protection = Protection_from_shape_changers(state.u);
    const humanForm = is_human(monster.data);
    if (humanForm && protection) return false;

    let change = false;
    if (humanForm) {
        const fullMoon = state.flags?.moonphase === FULL_MOON;
        const denominator = night(state)
            ? (fullMoon ? 3 : 30)
            : (fullMoon ? 10 : 50);
        change = !random.rn2(denominator);
    } else {
        change = !random.rn2(30) || protection;
    }
    if (!change) return false;

    await new_were(monster, normalized);
    state.gw.were_changes++;
    if (humanForm && !Deaf(state.u)
        && !normalized.canSeeMonster(monster, normalized)) {
        let howler = null;
        if (monster.data?.pmidx === PM_WEREWOLF) howler = 'wolf';
        else if (monster.data?.pmidx === PM_WEREJACKAL) howler = 'jackal';
        if (howler) {
            if (typeof normalized.soundEffect === 'function') {
                await normalized.soundEffect(
                    'canine-howl',
                    50,
                    normalized,
                );
            }
            const heard = youHear(`a ${howler} howling at the moon.`, state);
            if (heard !== null)
                await normalized.message(heard, state, normalized);
            await wakeNearForWereHowl(
                monster.mx,
                monster.my,
                4 * 4,
                normalized,
            );
        }
    }
    return true;
}

// C ref: mon.c m_calcdistress(). The per-monster callback handles the
// once-per-turn upkeep after mcalcdistress() has selected its downstream
// operation owners.
export async function m_calcdistress(monster, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const visionRecalc = rawEnv.visionRecalc ?? vision_recalc_async;
    const minLiquid = rawEnv.minLiquid ?? minliquid;
    const decideToShapeshift = rawEnv.decideToShapeshift
        ?? decide_to_shapeshift;
    const wereChange = rawEnv.wereChange ?? were_change;

    // C checks immobile monsters for liquid effects before applying any of
    // the ordinary once-per-turn upkeep. A liquid effect can kill the
    // monster, so the callback returns immediately when it reports death.
    if (!monster.data?.mmove) {
        if (state.vision_full_recalc)
            await visionRecalc(0, { ...rawEnv, state });
        if (await minLiquid(monster, { ...rawEnv, state })) return;
    }

    await printQueued(mon_regen(monster, false, state));

    // C calls were_change() after shapechanging; a new were form therefore
    // reaches the lycanthropy check in the same callback.
    if (ismnum(monster.cham))
        await decideToShapeshift(monster, { ...rawEnv, state });
    await wereChange(monster, { ...rawEnv, state });

    if (monster.mblinded && !--monster.mblinded)
        monster.mcansee = true;
    if (monster.mfrozen && !--monster.mfrozen)
        monster.mcanmove = true;
    if (monster.mfleetim && !--monster.mfleetim)
        monster.mflee = false;

    // FIXME: C's mtmp->mlstmv ought to be updated here.
}

// C refs: mon.c mcalcdistress() and m_calcdistress(). The list is taken
// before the first callback; m_calcdistress() supplies each callee a caller
// does not name.
export async function mcalcdistress(state = game, env = {}) {
    const monsters = [];
    for (let monster = state.level?.monlist ?? null;
        monster;
        monster = monster.nmon) {
        if (monster.mhp < 1
            ||mon_offmap(monster)){
            continue;
        }
        monsters.push(monster);
    }
    for (const monster of monsters)
        await m_calcdistress(monster, { ...env, state });
}

// ---------------------------------------------------------------------------
// mon.c's removal lifecycle. A monster the hero kills runs killed() ->
// xkilled() -> mondead() -> m_detach() -> mon_leaving_level(), leaving a
// corpse, perhaps an object, and the experience and alignment it was worth.
//
// mon.c mongone() uses these same removal functions when a monster disappears.
// The vault-guard arm waits for vault.c:grddead() before continuing removal.
// ---------------------------------------------------------------------------

// Match js/makemon_create.js redrawSquare(): a caller that supplies its own
// newsym owns the redraw, and a synthetic state must not repaint the live map.
function killRedraw(x, y, env) {
    if (typeof env.hooks?.newsym === 'function')
        return env.hooks.newsym(x, y, env);
    if ((env.state ?? game) === game) newsym(x, y);
    return undefined;
}

// killRedraw() for a caller that can wait: display.c newsym() can reach
// wall_angle()'s impossible() for a seen wall, and show_glyph() can print
// a mention_map notice; both then print at C's point, before the caller's
// next random-number call (js/display.js newsym_async()). The result is a
// promise only then.
function killRedrawAsync(x, y, env) {
    if (typeof env.hooks?.newsym === 'function') return killRedraw(x, y, env);
    const state = env.state ?? game;
    if (state === game) return newsym_async(x, y, { state });
    return undefined;
}

// make_corpse()'s newsym(x, y) calls. A dead vault guard that vault.c
// parkguard() moved to <0,0> leaves x and y at 0, and display.c newsym()
// reports column 0 through impossible() instead of drawing.
async function corpseRedraw(x, y, env) {
    if (typeof env.hooks?.newsym !== 'function'
        && (env.state ?? game) === game && newsymReportsOffMap(x, y)) {
        await newsymOffMapImpossible(x, y, env.state ?? game, env);
        return;
    }
    await printQueued(killRedraw(x, y, env));
}

// C ref: mon.c zombie_maker() (362-380). "return True if mon is capable of
// converting other monsters into zombies". mon.c:3620 passes &gy.youmonst, so
// this answers for the hero as well as for a monster.
export function zombie_maker(mon) {
    const pm = mon.data;

    if (mon.mcan) return false;

    switch (pm?.mlet) {
    case S_ZOMBIE:
        /* "Z-class monsters that aren't actually zombies go here" */
        if (pm.pmidx === PM_GHOUL || pm.pmidx === PM_SKELETON) return false;
        return true;
    case S_LICH:
        /* "all liches will create zombies as well" */
        return true;
    default:
        return false;
    }
}

// C ref: mon.c zombie_form() (386-413). Return the zombie species
// corresponding to this monster, or NON_PM when no direct counterpart exists.
export function zombie_form(pm) {
    if (!pm || !Number.isInteger(pm.mlet) || !Number.isInteger(pm.mflags2))
        return NON_PM;

    switch (pm.mlet) {
    case S_ZOMBIE:
        return NON_PM;
    case S_KOBOLD:
        return PM_KOBOLD_ZOMBIE;
    case S_ORC:
        return PM_ORC_ZOMBIE;
    case S_GIANT:
        return pm.pmidx === PM_ETTIN ? PM_ETTIN_ZOMBIE : PM_GIANT_ZOMBIE;
    case S_HUMAN:
    case S_KOP:
        return is_elf(pm) ? PM_ELF_ZOMBIE : PM_HUMAN_ZOMBIE;
    case S_HUMANOID:
        return is_dwarf(pm) ? PM_DWARF_ZOMBIE : NON_PM;
    case S_GNOME:
        return PM_GNOME_ZOMBIE;
    default:
        return NON_PM;
    }
}

// C ref: mon.c unstuck() (3437-3467). Releases a monster that is holding the
// hero, and re-arms its holding attack so it cannot grab again immediately.
//
// set_ustuck() clears both u.ustuck and the swallowed timer before any redraw,
// exactly as C requires so docrt() sees the released state. The ordinary
// holder path completes synchronously; a swallowed release returns a Promise
// because punished-ball placement and the full redraw are asynchronous JS
// operations. Callers that receive that Promise must await it before moving
// the monster on to another level.
export function unstuck(mtmp, state = game, env = {}) {
    if (state.u.ustuck !== mtmp) return;
    const random = env.random ?? coreRandom;
    const ptr = mtmp.data;
    const swallowed = Boolean(state.u.uswallow);

    /* do this first so that docrt()'s botl update is accurate; clears
       u.uswallow as well as setting u.ustuck to Null */
    set_ustuck(null, state);

    if (swallowed) {
        state.gm ??= {};
        state.gm.mswallower = null;
        state.u.ux = mtmp.mx;
        state.u.uy = mtmp.my;
        return (async () => {
            if (state.uball && state.uchain
                && state.uchain.where !== OBJ_FLOOR) {
                const place = env.placebc
                    ?? (await import('./ball.js')).placebc;
                await place(state, {
                    ...env,
                    state,
                    redraw: env.redraw,
                });
            }
            state.vision_full_recalc = 1;
            // display.c docrt_flags() first shuts down the old vision buffer.
            // Keep that phase ahead of the map redraw; a state other than the
            // live game receives a local no-op redraw so the live terminal and
            // vision buffers stay untouched.
            const redraw = state === game
                ? env.redraw
                : env.redraw ?? (() => {});
            const visionRecalc = env.visionRecalc ?? vision_recalc_async;
            const visionEnv = redraw
                ? { ...env, state, redraw } : { ...env, state };
            // display.c docrt_flags() raises program_state.in_docrt before
            // its vision_recalc(2) and lowers it only after see_monsters(),
            // so show_glyph() reports no glyph-update notice for any of the
            // redraw. The port runs the vision phases and the monster overlay
            // outside its docrt(), which would lower the flag in between.
            state.program_state ??= {};
            state.program_state.in_docrt = true;
            await visionRecalc(2, visionEnv);
            state.program_state.in_docrt = false;
            if (typeof env.docrt === 'function') {
                await env.docrt({ ...env, state, overlayMonsters: false });
            } else {
                // This caller already brackets the remembered-map redraw
                // with C's vision phases; docrt must not repeat them.
                await docrt({
                    overlayMonsters: false,
                    suspendVision: () => {},
                    restoreVision: () => {},
                });
            }
            // display.c restores vision and only then overlays monsters. The
            // explicit redraw option is required for a state other than the
            // live game because see_monsters() otherwise paints the live map.
            // C runs both inside docrt_flags(), whose program_state.in_docrt
            // keeps show_glyph() from reporting mention_map glyph changes.
            // docrt() above has already cleared its own bracket, so restore it
            // for this tail.
            state.program_state ??= {};
            const outerInDocrt = state.program_state.in_docrt;
            state.program_state.in_docrt = true;
            try {
                await visionRecalc(0, visionEnv);
                const monsterOverlay = {
                    ...env, ...(redraw ? { redraw } : {}),
                };
                await see_monsters_async(state, monsterOverlay);
            } finally {
                state.program_state.in_docrt = outerInDocrt;
            }

            /* "prevent holder/engulfer from immediately re-holding/re-engulfing
               [note: this call to unstuck() might be because u.ustuck has just
               changed shape and doesn't have a holding attack any more, hence
               don't set mspec_used unconditionally]" */
            const needsCooldown = !mtmp.mspec_used
                && (dmgtype(ptr, AD_STCK) || attacktype(ptr, AT_ENGL)
                    || attacktype(ptr, AT_HUGS));
            if (needsCooldown)
                mtmp.mspec_used = random.rnd(2);
        })();
    }

    /* "prevent holder/engulfer from immediately re-holding/re-engulfing
       [note: this call to unstuck() might be because u.ustuck has just
       changed shape and doesn't have a holding attack any more, hence
       don't set mspec_used unconditionally]" */
    const needsCooldown = !mtmp.mspec_used
        && (dmgtype(ptr, AD_STCK) || attacktype(ptr, AT_ENGL)
            || attacktype(ptr, AT_HUGS));
    if (needsCooldown)
        mtmp.mspec_used = random.rnd(2);
    return undefined;
}

// C ref: mon.c relmon() (2558-2594), the replacement path used by replmon().
// dog.c owns the migration variant of this same C helper; this copy keeps the
// null-list arm that removes an old monster permanently from the live list.
// Copies: mon.c relmon() is also ported as dog.js relmon(). A change to it
// must reach every copy.
async function relmon(mon, state = game) {
    if (!state.level?.monlist)
        await panic('relmon: no fmon available.', state);

    await printQueued(mon_leaving_level(mon, state));
    let previous = null;
    let current = state.level?.monlist ?? null;
    while (current && current !== mon) {
        previous = current;
        current = current.nmon;
    }
    if (!current) throw new Error('relmon: monster is not in the list');
    if (previous) previous.nmon = mon.nmon;
    else state.level.monlist = mon.nmon;
    mon.nmon = null;
}

// C ref: mon.c replmon() (2515-2556). Replace a live monster record while
// preserving the inventory and the references held by combat, riding, and
// swallowing state. Worm segments are moved with the replacement record.
export async function replmon(mtmp, mtmp2, state = game) {
    for (let obj = mtmp2.minvent; obj; obj = obj.nobj) {
        // mon.c replmon():2521-2522 reports an inconsistent object through
        // impossible() and transfers it anyway. An unset where or ocarry
        // (an object record a test builds) is not reported.
        if ((obj.where !== undefined && obj.where !== OBJ_MINVENT)
            || (obj.ocarry !== undefined && obj.ocarry !== mtmp))
            await impossible('replmon: minvent inconsistency', state);
        obj.ocarry = mtmp2;
    }
    mtmp.minvent = null;

    state.context ??= {};
    state.context.polearm ??= {};
    if (state.context.polearm.hitmon === mtmp)
        state.context.polearm.hitmon = mtmp2;

    await relmon(mtmp, state);

    if (mtmp !== state.u?.usteed)
        place_monster(mtmp2, mtmp2.mx, mtmp2.my, state);
    if (mtmp2.wormno) await place_wsegs(mtmp2, mtmp, { state });
    if (emits_light(mtmp2.data)) {
        new_light_source(
            mtmp2.mx,
            mtmp2.my,
            emits_light(mtmp2.data),
            LS_MONSTER,
            mtmp2,
            state,
        );
        await del_light_source_async(LS_MONSTER, mtmp, state);
    }
    mtmp2.nmon = state.level.monlist;
    state.level.monlist = mtmp2;
    if (state.u?.ustuck === mtmp) set_ustuck(mtmp2, state);
    if (state.u?.usteed === mtmp) state.u.usteed = mtmp2;
    if (mtmp2.isshk)
        replshk(mtmp, mtmp2, state);
    dealloc_monst(mtmp);
    return mtmp2;
}

// C ref: mon.c copy_mextra() (2596-2646). Copies whichever of the eight
// extension records the source carries onto the target, allocating the
// target's mextra on demand. js/corpstat.js save_mtraits() is the caller this
// port was written for.
//
// C assigns each record by value, so the copy shares nothing with the
// original; structuredClone() is that assignment for the plain scalar-and-
// coordinate records this port stores. The one C field that points inside its
// own record is eshk's bill_p, which a clone would leave pointing at the
// source's bill array: `grep -rn "bill_p" js/` finds three writers, and
// js/shk.js:580 is the only one that sets it to anything but null, so a
// shopkeeper billing a customer is the case that would need repair here.
export function copy_mextra(mtmp2, mtmp1) {
    if (!mtmp2 || !mtmp1 || !mtmp1.mextra) return;

    const source = mtmp1.mextra;
    mtmp2.mextra ??= {};
    const target = mtmp2.mextra;
    if (mtmp1.mextra.mgivenname)
        mtmp2.mextra.mgivenname = String(mtmp1.mextra.mgivenname);
    for (const record of ['egd', 'epri', 'eshk', 'emin', 'edog', 'ebones'])
        if (source[record]) target[record] = structuredClone(source[record]);
    // mextra.h:234 has_mcorpsenm() is the record's presence plus a species
    // that is not NON_PM, so a monster carrying the cleared overlay copies
    // nothing and the target keeps no mcorpsenm at all.
    if (source.mcorpsenm != null && source.mcorpsenm !== NON_PM)
        target.mcorpsenm = source.mcorpsenm;
}

// C ref: mon.c dealloc_mextra() (2649-2674). JavaScript has garbage
// collection rather than individual frees, but clearing every owned record
// preserves the C lifetime boundary for callers that retain the monster
// object briefly while its list links are being repaired.
export function dealloc_mextra(mon) {
    const extra = mon.mextra;
    if (!extra) return;
    for (const field of [
        'mgivenname', 'egd', 'epri', 'eshk', 'emin', 'edog', 'ebones',
    ]) {
        if (extra[field]) extra[field] = null;
    }
    extra.mcorpsenm = NON_PM;
    mon.mextra = null;
}

// C ref: mon.c dealloc_monst() (2676-2692). The object is zeroed in place so
// stale references observe the same cleared storage that C leaves behind
// before free().
export function dealloc_monst(mon) {
    if (mon.nmon) {
        throw new Error('dealloc_monst with nmon still linked');
    }
    if (mon.mextra) dealloc_mextra(mon);
    Object.assign(mon, newMonster());
}

// C ref: mon.c mon_leaving_level() (2695-2730). "'mon' is being removed from
// level due to migration [relmon from keepdogs or migrate_to_level] or due to
// death [m_detach from mondead or mongone]".
//
// 2721-2722 reveal a disguised mimic after its grid slot is removed. The
// departure adapter keeps that redraw on the caller-selected owner.
//
// js/dog.js relmon() calls this same lifecycle before transferring the
// monster between the level and migration lists.
export function mon_leaving_level(mon, state = game, env = {}) {
    const mx = mon.mx;
    const my = mon.my;
    const onmap = isok(mx, my) && m_at(mx, my, state) === mon;

    /* "to prevent an infinite relobj-flooreffects-hmon-killed loop" */
    mon.mtrapped = 0;
    /* "mon is not swallowing or holding you nor held by you" */
    const forgetTarget = () => {
        /* "if mon is a remembered target, forget it since it isn't here anymore".
           apply.c use_pole() is the only C writer that stores a monster here and
           none of it is ported, so in production this pointer is null and the
           test cannot hold. */
        if (state.context?.polearm?.hitmon === mon)
            state.context.polearm.hitmon = null;
    };
    // Every caller of mon_leaving_level() waits for a promise it returns.
    const finishAfterSettling = () => {
        const redraw = onmap ? killRedrawAsync(mx, my, { ...env, state }) : null;
        return redraw && typeof redraw.then === 'function'
            ? redraw.then(forgetTarget)
            : forgetTarget();
    };
    const finishLeaving = () => {
        /* "vault guard might be at <0,0>" */
        if (onmap || mon === m_at(0, 0, state)) {
            if (mon.wormno) remove_worm(mon, { ...env, state });
            else remove_monster(mx, my, state);
        }
        if (onmap) {
            /* "for migration; doesn't matter for death" */
            mon.mundetected = 0;
            /* "unhide mimic in case its shape has been blocking line of sight
               or it is accompanying the hero to another level" */
            if (M_AP_TYPE(mon) !== M_AP_NOTHING
                && M_AP_TYPE(mon) !== M_AP_MONSTER) {
                seemimic(mon, state, {
                    ...env,
                    state,
                    newsym: (x, y) => killRedraw(x, y, { ...env, state }),
                });
            }
            /* "if mon is pinned by a boulder, removing mon lets boulder drop" */
            const settling = fill_pit(mx, my, state, env);
            if (settling && typeof settling.then === 'function')
                return settling.then(finishAfterSettling);
        }
        return finishAfterSettling();
    };
    const release = unstuck(mon, state, env);
    return release && typeof release.then === 'function'
        ? release.then(finishLeaving)
        : finishLeaving();
}

// C ref: mon.c mnearto() (4019-4085). Put a monster at or near the requested
// coordinate, optionally moving an occupant aside. A failed destination
// follows C's overcrowding recovery path.
export function mnearto(
    monster,
    x,
    y,
    moveOther,
    rlocflags,
    stateOrEnv = game,
) {
    // Existing callers pass the bare game state.  Covetous tactics passes
    // the full operation environment in this final position and keeps its
    // redraw/message seams intact.
    const env = stateOrEnv?.state
        ? stateOrEnv
        : { state: stateOrEnv };
    const state = env.state ?? game;
    if (monster.mx === x && monster.my === y
        && m_at(x, y, state) === monster) return 1;

    // C completes overcrowding recovery before returning 0 or 2. Some
    // relocation paths wait for messages or redraws in the JavaScript port.
    const recover = (displaced, result) => {
        const recovery = deal_with_overcrowding(displaced, state, env);
        return recovery && typeof recovery.then === 'function'
            ? recovery.then(() => result)
            : result;
    };
    let other = null;
    if (moveOther) other = m_at(x, y, state);
    const finishLeaving = () => {
        if (other) {
            other.mx = 0;
            other.my = 0;
            other.mstate &= ~TERRAIN_FALLOUT_MASK;
            other.mstate = (other.mstate ?? 0) | MON_OFFMAP;
        }

        let destination = { x, y };
        if (!goodpos(x, y, monster, 0, env)) {
            destination = enexto(x, y, monster.data, env);
            if (!destination || !isok(destination.x, destination.y)) {
                return other
                    ? recover(other, 0)
                    : 0;
            }
        }
        const placement = rloc_to_flag(monster, destination.x, destination.y,
            rlocflags, {
                ...env,
                state,
                rlocflags,
            });

        const finish = () => {
            if (!(moveOther && other)) return 1;
            const nested = mnearto(other, x, y, false, rlocflags, env);
            if (nested && typeof nested.then === 'function') {
                return nested.then((result) => result
                    ? 2
                    : recover(other, 2));
            }
            return nested
                ? 2
                : recover(other, 2);
        };
        if (placement && typeof placement.then === 'function')
            return placement.then(finish);
        return finish();
    };
    if (!other) return finishLeaving();
    const leaving = mon_leaving_level(other, state, env);
    return leaving && typeof leaving.then === 'function'
        ? leaving.then(finishLeaving)
        : finishLeaving();
}

// C ref: mon.c m_detach() (2733-2803). "'mtmp' is going away; remove effects
// of mtmp from other data structures". `mptr` is mtmp->data as it stood before
// the death, which mondead() saves before restoring a chameleon's true form.
//
// m_unleash(), thiefdead(), shkgone(), wormgone(), MON_ENDGAME_FREE, and the detach flag update follow
// C order. The due_to_death branch awaits its
// inventory drop; either death or departure can then await the generic steed
// release so its caller observes the completed source-order effects.
//
// C's impossible() at 2791-2793 becomes a throw. A monster detached twice
// would be counted twice against iflags.purge_monsters, and dmonsfree() checks
// that count against what it actually unlinks, so limping past it corrupts the
// monster list instead of merely logging.
export function m_detach(
    mtmp,
    mptr,
    due_to_death,
    state = game,
    env = {},
) {
    const mx = mtmp.mx;
    const my = mtmp.my;

    if (mtmp.mleashed) m_unleash(mtmp, false, { ...env, state });

    if (mx > 0 && emits_light(mptr))
        del_light_source(LS_MONSTER, mtmp, state);

    /*
     * "Take mtmp off map but not out of fmon list yet (dmonsfree does that).
     *
     * Sequencing issue:  mtmp's inventory should be dropped before taking
     * it off the map but if that includes a boulder and mtmp is at a pit
     * location, dropping minvent ought to be deferred until its corpse
     * gets placed.  We compromise and just make sure mtmp is off the map
     * before dropping its former belongings."
     */
    const finishDetach = () => {
        /* "foodead() might give quest feedback for foo having died; skip that
           if we're called for mongone() rather than mondead()" */
        /* gs.stealmid is 0 while no theft is in progress, and makemon() assigns
           m_id from svc.context.ident, which starts at 1, so the nonzero test
           keeps an unset stealmid from matching a monster with no identity. */
        if (state.gs?.stealmid && mtmp.m_id === state.gs.stealmid)
            thiefdead(state);
        if (mtmp.isshk) shkgone(mtmp, state);
        if (mtmp.wormno) wormgone(mtmp, { state });
        mtmp.mstate &= ~TERRAIN_FALLOUT_MASK;
        if (In_endgame(state.u.uz, state))
            mtmp.mstate = (mtmp.mstate ?? 0) | MON_ENDGAME_FREE;

        // mon.c m_detach():2791-2797
        if ((mtmp.mstate ?? 0) & MON_DETACH) {
            sync_impossible(
                `m_detach: ${minimal_monnam(mtmp, false, state)} is already detached?`,
                state);
        } else {
            mtmp.mstate |= MON_DETACH;
            state.iflags ??= {};
            state.iflags.purge_monsters = (state.iflags.purge_monsters ?? 0) + 1;
        }

        /* "hero is thrown from his steed when it dies or gets genocided" */
        if (mtmp === state.u.usteed) {
            // C's void call is synchronous. Return its promise here so mondead()
            // preserves the same order across JavaScript's async boundary.
            // Keep the monster pass's random source attached to the helper's
            // landing_spot() tie-breaks.
            return import('./steed.js').then(({ dismount_steed }) =>
                import('./const.js').then(({ DISMOUNT_GENERIC }) =>
                    dismount_steed(DISMOUNT_GENERIC, state, {
                        random: env.random,
                    })));
        }
    };

    const finishAfterLeaving = () => {
        mtmp.mhp = 0; /* "simplify some tests: force mhp to 0" */
        /* mon.c:2758-2762. This bookkeeping also applies when mongone()
           removes the Wizard alive, and precedes due-to-death effects. */
        if (mtmp.iswiz) wizdeadorgone(state, env.random);

        if (due_to_death) {
            const finishDeathEffects = async () => {
                if (mtmp.data.msound === MS_NEMESIS) {
                    // mon.c:2769-2773. nemdead() displays and records the
                    // role's quest message before stinky_nemesis() reads its
                    // unconverted text; only then can a cloud be created.
                    const { nemdead, nemesis_stinks } = await import('./quest.js');
                    const random = env.random ?? coreRandom;
                    await nemdead(state, {
                        random,
                        output: env.output,
                    });
                    if (await stinky_nemesis(mtmp, state, random.rn2)) {
                        await nemesis_stinks(mx, my, state, {
                            ...env,
                            random,
                        });
                    }
                }
                if (mtmp.data.msound === MS_LEADER) {
                    const { leaddead } = await import('./quest.js');
                    leaddead(state);
                }
                /* "release (drop onto map) all objects carried by mtmp; assumes that
                   mtmp->mx,my contains the appropriate location" */
                await relobj(mtmp, 1, false, { ...env, state });
                const detached = await printQueued(finishDetach());
                return detached;
            };
            return finishDeathEffects();
        }
        return finishDetach();
    };
    const leaving = mon_leaving_level(mtmp, state, env);
    return leaving && typeof leaving.then === 'function'
        ? leaving.then(finishAfterLeaving)
        : finishAfterLeaving();
}

function monsterOnLevelChain(monster, state) {
    for (let current = state.level?.monlist ?? null;
        current;
        current = current.nmon) {
        if (current === monster) return true;
    }
    return false;
}

// C ref: mon.c mongone() (3267-3283). The vault guard must remain on the
// monster chain until grddead() has removed its temporary corridor. Keep the
// ordinary path synchronous; protected-object transfer and guard work return
// promises only on their corresponding source branches.
export function mongone(monster, env = {}) {
    const state = env.state ?? game;
    if (!monster || typeof monster !== 'object')
        throw new TypeError('mongone requires a monster instance');
    if (!monsterOnLevelChain(monster, state))
        throw new Error('mongone: monster is not on the level chain');

    monster.mhp = 0;

    // mon.c mongone() releases a holder before object handling; m_detach()
    // repeats this call after inventory disposal, where it is then a no-op.
    // The swallowed arm of JS unstuck() awaits the vision redraw before it
    // rolls the holding cooldown. Keep the ordinary path synchronous, but
    // preserve C's order by continuing inventory and detach only after that
    // redraw/cooldown promise settles.
    const finishAfterSpecialDrops = () => {
        // discard_minvent() answers a promise only when an extraction step
        // must wait, such as a wielded light source's "stops shining"
        // message, which has to finish before m_detach().
        const discarded = discard_minvent(monster, false, { ...env, state });
        if (discarded && typeof discarded.then === 'function')
            return discarded.then(detachMonster);
        return detachMonster();
    };
    const detachMonster = () => {
        // C passes due_to_death=false, so this stays synchronous after the
        // optional swallowed release; source-site failures reach the caller.
        return m_detach(monster, monster.data, false, state, {
            ...env,
            state,
        });
    };
    const finishRemoval = () => {
        // C drops protected objects before discard_minvent(). Await only when
        // a protected object actually enters the async transfer lifecycle.
        const dropping = mdrop_special_objs(monster, { ...env, state });
        return dropping && typeof dropping.then === 'function'
            ? dropping.then(finishAfterSpecialDrops)
            : finishAfterSpecialDrops();
    };
    const releaseAndFinish = () => {
        const release = unstuck(monster, state, env);
        return release && typeof release.then === 'function'
            ? release.then(finishRemoval)
            : finishRemoval();
    };
    if (!monster.isgd) return releaseAndFinish();

    // C mon.c:3273 uses grddead's return value to decide whether it may
    // release inventory and detach the guard. vault.js already imports this
    // module for the reverse direction, so resolve it only on this rare arm.
    return import('./vault.js').then(({ grddead }) =>
        grddead(monster, state, env)).then((dispose) => {
        if (!dispose) return;
        return releaseAndFinish();
    });
}

// mon.c mongone() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function mongone_async(...args) {
    return printQueued(mongone(...args));
}

// C ref: mon.c mlifesaver() (2825-2836). "find the worn amulet of life saving
// which will save a monster".
export function mlifesaver(mtmp, state) {
    if (!nonliving(mtmp.data) || is_vampshifter(mtmp)) {
        const otmp = which_armor(mtmp, W_AMUL, state);

        if (otmp && otmp.otyp === AMULET_OF_LIFE_SAVING) return otmp;
    }
    return null;
}

// C ref: mon.c lifesaved_monster() (2838-2884). The consumed amulet is
// removed before restoring movement and HP; callers await this because the
// canonical m_useup() and pet wary_dog() paths are asynchronous.
async function lifesaved_monster(mtmp, state, env) {
    const lifesave = mlifesaver(mtmp, state);
    if (!lifesave) {
        // phase2/extensions/API.md, `monster_lifesave`: where C does
        // nothing, a listener's true saves the monster, with no message
        // and no genocide check.
        if (await monster_hook('monster_lifesave', mtmp, {}, state) === true) {
            mtmp.mcanmove = 1;
            mtmp.mfrozen = 0;
            set_mon_min_mhpmax(mtmp, 10);
            mtmp.mhp = mtmp.mhpmax;
        }
        return;
    }

    const message = env.message ?? ttyPline;
    if (cansee(mtmp.mx, mtmp.my, state)) {
        await message('But wait...', state, env);
        await message(
            `${s_suffix(Monnam(mtmp, state, env))} medallion begins to glow!`,
            state,
            env,
        );
        discover_object(
            AMULET_OF_LIFE_SAVING,
            true,
            true,
            true,
            state,
            env,
        );
        if (canseemon(mtmp, state)) {
            const verb = attacktype(mtmp.data, AT_EXPL)
                || attacktype(mtmp.data, AT_BOOM)
                ? 'reconstitutes'
                : 'looks much better';
            await message(
                `${Monnam(mtmp, state, env)} ${verb}!`,
                state,
                env,
            );
        }
        await message('The medallion crumbles to dust!', state, env);
    }

    await m_useup(mtmp, lifesave, { ...env, state });
    check_gear_next_turn(mtmp);

    const surviver = !(state.svm.mvitals[monsndx(mtmp.data)].mvflags
        & G_GENOD);
    mtmp.mcanmove = 1;
    mtmp.mfrozen = 0;
    if (mtmp.mtame && !mtmp.isminion)
        await wary_dog(mtmp, !surviver, { ...env, state });
    set_mon_min_mhpmax(mtmp, 10);
    mtmp.mhp = mtmp.mhpmax;

    if (!surviver) {
        if (cansee(mtmp.mx, mtmp.my, state)) {
            await message(
                `Unfortunately, ${mon_nam(mtmp, state, env)} is still genocided...`,
                state,
                env,
            );
        }
        mtmp.mhp = 0;
    }
}

// C ref: mon.c set_mon_min_mhpmax() (2808-2823). A life-saved monster or a
// vampire that returns to its base form cannot be left with a zero maximum.
export function set_mon_min_mhpmax(mon, minimum_mhpmax) {
    if (mon.mhpmax < mon.m_lev + 1) mon.mhpmax = mon.m_lev + 1;
    if (mon.mhpmax < minimum_mhpmax) mon.mhpmax = minimum_mhpmax;
}


// C ref: mon.c vamprises() (2890-2994). A shifted vampire revives in its
// natural form, then breaks a door or its trapped door if necessary. The
// existing explicit-target vampire shape helper supplies newcham()'s form,
// HP, light, and redraw work for this supported monster state.
export async function vamprises(mtmp, state = game, env = {}) {
    const mndx = mtmp.cham;
    if (!ismnum(mndx) || mndx === monsndx(mtmp.data)
        || (state.svm.mvitals[mndx].mvflags & G_GENOD)) return false;

    const message = env.message ?? ttyPline;
    const unaware = Unaware(state);
    const specMon = nonliving(mtmp.data)
        || noncorporeal(mtmp.data)
        || amorphous(mtmp.data);
    const specDeath = Boolean(state.gd?.disintegested)
        || noncorporeal(mtmp.data)
        || amorphous(mtmp.data);
    const x = mtmp.mx;
    const y = mtmp.my;
    const action = `${unaware ? 'you dream that ' : ''}`
        + `${x_monnam(mtmp, ARTICLE_THE, specMon ? null : 'seemingly dead',
            SUPPRESS_INVISIBLE | AUGMENT_IT, false, state, env)} `
        + `${unaware ? '' : 'suddenly '}`
        + `${specDeath ? 'reconstitutes' : 'transforms'} and rises as`;

    mtmp.mcanmove = true;
    mtmp.mfrozen = 0;
    set_mon_min_mhpmax(mtmp, 10);
    mtmp.mhp = mtmp.mhpmax;
    if (mtmp === state.u?.ustuck) {
        if (state.u.uswallow)
            await expels(mtmp, {
                ...env,
                state,
                expulsionMessage: false,
            });
        else
            await import('./polyself.js').then(({ uunstick }) => uunstick(state));
    }

    const revived = await newcham(mtmp, state.mons[mndx], { ...env, state });
    if (!revived) return mtmp.mhp >= 1;
    mtmp.cham = mtmp.data === state.mons[mndx] ? NON_PM : mndx;

    if (canspotmon(mtmp, state)) {
        // pline_mon() reads the monster's square now: expels() above has
        // moved an engulfing fog cloud next to the hero.
        await pline_mon(
            mtmp,
            `${upstart(action)} ${x_monnam(
                mtmp,
                ARTICLE_A,
                null,
                SUPPRESS_NAME | SUPPRESS_IT | SUPPRESS_INVISIBLE,
                false,
                state,
                env,
            )}!`,
            state,
            { ...env, message },
        );
        state.gv ??= {};
        state.gv.vamp_rise_msg = true;
    }

    if (closed_door(x, y, state)) {
        const door = state.level.at(x, y);
        const trapped = Boolean(rm_doormask(door) & D_TRAPPED);
        const seen = cansee(x, y, state);
        state.msg_xy = { x, y };
        if (!seen) {
            const heard = youHear(
                trapped ? 'an explosion.' : 'a door being smashed.',
                state,
            );
            if (heard) await message(messageAt(heard, x, y, state), state, env);
        } else if (!canspotmon(mtmp, state)) {
            await message(
                messageAt(
                    youSee(`${trapped ? 'a door exploding'
                        : 'a door being smashed'}.`, state),
                    x,
                    y,
                    state,
                ),
                state,
                env,
            );
        } else if (!unaware) {
            await message(
                messageAt(
                    `The door is smashed${trapped ? ' and it explodes!' : '.'}`,
                    x,
                    y,
                    state,
                ),
                state,
                env,
            );
        }
        state.msg_xy = null;
        door.flags = D_NODOOR;
        recalc_block_point(x, y, state);
        if (trapped) {
            state.flags ??= {};
            const oldVerbose = state.flags.verbose;
            state.flags.verbose = false;
            let trapKilled;
            try {
                trapKilled = await mb_trapped(mtmp, seen, { ...env, state });
            } finally {
                state.flags.verbose = oldVerbose;
            }
            if (trapKilled && canspotmon(mtmp, state) && !unaware) {
                await message(
                    messageAt(`${Monnam(mtmp, state)} is destroyed!`, x, y, state),
                    state,
                    env,
                );
            }
        }
    }
    if (state === game) await printQueued(newsym(x, y));
    return true;
}

// C ref: mon.c logdeadmon() (2996-3076). "when a mon has died, maybe record an
// achievement or issue livelog message". The source intentionally uses the
// exact killed monster name even when an unseen or hallucinated display would
// have shown another form; x_monnam's EXACT_NAME combination owns that rule.
function logdeadmon(mtmp, mndx, state, env) {
    const howmany = state.svm.mvitals[mndx].died;

    if (mndx === PM_MEDUSA && howmany === 1) {
        // record_achievement() also appends the LL_UMONST/LL_ACHIEVE event.
        record_achievement(ACH_MEDU, state);
    } else if ((unique_corpstat(mtmp.data)
                && (mndx !== PM_HIGH_CLERIC || !mtmp.mrevived))
               || (mtmp.isshk && !mtmp.mrevived)) {
        let shopDetail = '';
        let eventCount = howmany;
        const herodidit = !state.context?.mon_moving;
        if (mtmp.isshk) {
            // A shopkeeper's shared species death count cannot distinguish
            // shopkeepers, so C treats this as the first death of this one.
            eventCount = 1;
            const shop = SHTYPES[mtmp.mextra?.eshk?.shoptype - SHOPBASE]?.name
                ?? '';
            shopDetail = `, the ${shop} ${mtmp.female ? 'proprietrix' : 'proprietor'}`
                + (herodidit ? '' : ',');
        } else if (mndx === PM_HIGH_CLERIC) {
            // The high priest is not unique; !mrevived above guarantees that
            // this is the first death for this individual.
            eventCount = 1;
        }
        if (eventCount <= 3 || eventCount === 5 || eventCount === 10
            || eventCount === 25 || eventCount % 50 === 0) {
            let flags = LL_UMONST;
            if (eventCount === 1 || mtmp.iswiz || is_rider(mtmp.data))
                flags |= LL_ACHIEVE;
            const ordinal = eventCount > 1
                ? ` (${eventCount}${ordin(eventCount)} time)` : '';
            const killed = nonliving(mtmp.data) ? 'destroyed' : 'killed';
            const name = x_monnam(
                mtmp,
                ARTICLE_THE,
                null,
                EXACT_NAME,
                false,
                state,
                env,
            );
            const text = herodidit
                ? `${killed} ${name}${shopDetail}${ordinal}`
                : `${name}${shopDetail} has been ${killed}${ordinal}`;
            livelog_printf(flags, text, state);
        }
    }
}

// C ref: mon.c anger_quest_guardians() (3072-3077). The quest guardian
// species is the role's guardnum, not the guardian's current shape.
export async function anger_quest_guardians(mtmp, state = game, env = {}) {
    if (mtmp.data === state.mons?.[state.urole?.guardnum])
        await setmangry(mtmp, true, { ...env, state });
}

// C ref: mon.c mondead() (3080-3177). "monster 'mtmp' has died; maybe
// life-save, otherwise unshapeshift and update vanquished stats and update
// map". The ordinary path draws nothing: both of its random-number calls are
// species-gated, the rn2(10) at 3104 to a steam vortex and the rnd(5) at 3149
// to a Keystone Kop.
//
// Source effects before detach:
//
//   3096-3097  vamprises(), when a shape-shifted vampire reverts rather than
//              dying. The guard is is_vampshifter() alone, which is the outer
//              half of C's `&&` and so the condition for reaching vamprises().
//   3100-3101  print the sad-pet message when monkilled() set the flag.
//   3103-3104  create_gas_cloud(), the steam vortex's parting cloud.
//   3108-3109  grddead(), which may park a dead vault guard at <0,0>.
//   3147-3166  the Kop resurrection, whose rnd(5) controls makemon() at a
//              staircase or random spot.
//   3170-3171  unmap_object(), for a monster on a remembered invisible glyph.
//              display.c's engraving refusal remains its own boundary.
//
// gd.disintegested and gv.vamp_rise_msg, which xkilled() sets around this
// call, are read by vamprises() and by the life-saved return at 3558.
export async function mondead(mtmp, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    const message = env.message ?? ttyPline;

    /* "potential pet message; always clear global flag" */
    const be_sad = state.iflags?.sad_feeling;
    state.iflags ??= {};
    state.iflags.sad_feeling = false;

    mtmp.mhp = 0; /* "in case caller hasn't done this" */
    await lifesaved_monster(mtmp, state, env);
    if (mtmp.mhp >= 1) return; /* !DEADMONSTER() */

    /* "vampire in bat/fog/wolf form reverts to vampire instead of dying" */
    if (is_vampshifter(mtmp) && await vamprises(mtmp, state, env)) return;

    if (be_sad)
        await message('You have a sad feeling for a moment, then it passes.',
                      state, env);

    if (mtmp.data === state.mons[PM_STEAM_VORTEX])
        await (await import('./region.js')).create_gas_cloud(
            mtmp.mx,
            mtmp.my,
            random.rn2(10) + 5,
            0,
            {
                ...env, state, random, message,
                blockPoint: env.blockPoint
                    ?? ((x, y) => block_point(x, y, state)),
                canSee: env.canSee ?? ((x, y) => cansee(x, y, state)),
                newsym: env.newsym ?? env.redraw
                    ?? (state === game ? newsym : () => {}),
            },
        );

    /* "dead vault guard is actually kept at coordinate <0,0> until his
       temporary corridor to/from the vault has been removed; need to do this
       after life-saving and before m_detach()" */
    if (mtmp.isgd) {
        const { grddead } = await import('./vault.js');
        if (!await grddead(mtmp, state, env)) return;
    }

    const mptr = mtmp.data; /* "save this for m_detach()" */
    /* "restore chameleon, lycanthropes to true form at death" */
    if (ismnum(mtmp.cham)) {
        set_mon_data(mtmp, state.mons[mtmp.cham], state);
        mtmp.cham = NON_PM;
    } else if (mtmp.data === state.mons[PM_WEREJACKAL]) {
        set_mon_data(mtmp, state.mons[PM_HUMAN_WEREJACKAL], state);
    } else if (mtmp.data === state.mons[PM_WEREWOLF]) {
        set_mon_data(mtmp, state.mons[PM_HUMAN_WEREWOLF], state);
    } else if (mtmp.data === state.mons[PM_WERERAT]) {
        set_mon_data(mtmp, state.mons[PM_HUMAN_WERERAT], state);
    }

    /*
     * "svm.mvitals[].died does double duty as total number of dead monsters
     * and as experience factor for the player killing more monsters."
     */
    const mndx = monsndx(mtmp.data);
    if (state.svm.mvitals[mndx].died < 255) state.svm.mvitals[mndx].died++;

    /* "if it's a (possibly polymorphed) quest leader, mark him as dead".
       leader_m_id is 0 until the leader is created; see the note on
       gs.stealmid in m_detach() above for why the nonzero test is needed. */
    if (state.svq?.quest_status?.leader_m_id
        && mtmp.m_id === state.svq.quest_status.leader_m_id)
        state.svq.quest_status.leader_is_dead = true;
    /* "if the mail daemon dies, no more mail delivery.  -3."
       include/global.h:430 defines MAIL_STRUCTURES unconditionally, so this
       arm is compiled even though MAIL is not and no daemon is generated. */
    if (mndx === PM_MAIL_DAEMON)
        state.svm.mvitals[mndx].mvflags |= G_GENOD;

    if (mtmp.data.mlet === S_KOP) {
        const { stairway_find_type_dir } = await import('./stairs.js');
        const stway = stairway_find_type_dir(false, false, state);
        switch (random.rnd(5)) {
        case 1: /* Dead Kops may return near the stairs. */
            if (stway) {
                const makeMonster = env.makemon ?? makemon_runtime;
                await makeMonster(mtmp.data, stway.sx, stway.sy, NO_MM_FLAGS, {
                    ...env,
                    state,
                    random,
                    message,
                });
                break;
            }
            /* C falls through when there is no down staircase. */
        case 2: {
            const makeMonster = env.makemon ?? makemon_runtime;
            await makeMonster(mtmp.data, 0, 0, NO_MM_FLAGS, {
                ...env,
                state,
                random,
                message,
            });
            break;
        }
        default:
            break;
        }
    }

    /* "achievement and/or livelog" */
    logdeadmon(mtmp, mndx, state, env);

    /* mon.c:3170-3171. The marker goes before m_detach()'s newsym() repaints
       the square, so a monster that dies where the hero was only told
       something invisible stood leaves no stray 'I' behind. */
    if (glyph_is_invisible(
        state.level.at(mtmp.mx, mtmp.my).remembered_glyph?.glyph,
    )) {
        await printQueued(unmap_object(mtmp.mx, mtmp.my, state));
    }

    /* "remove 'mtmp' from play; it will stay on the fmon list until end of
       current move, then dmonsfree() will get rid of it". */
    await printQueued(m_detach(mtmp, mptr, true, state, env));
}

// C ref: mon.c LEVEL_SPECIFIC_NOCORPSE() (44-47), the macro xkilled() tests at
// 3574 and corpse_chance() tests again at 3241. Its rn2(3) is drawn only in a
// graveyard and only for undead; an ordinary level short-circuits on
// level.flags.graveyard before reaching it.
function LEVEL_SPECIFIC_NOCORPSE(mdat, state, random) {
    return on_level(state.u?.uz, state.rogue_level)
        || !state.level.flags.deathdrops
        || Boolean(state.level.flags.graveyard && is_undead(mdat)
                   && random.rn2(3));
}

// C ref: mon.c corpse_chance() (3181-3252). Decide corpse eligibility after
// death, including the explosion that can kill a monster's engulfer.
export async function corpse_chance(
    mon,
    magr,
    was_swallowed,
    state = game,
    env = {},
) {
    const random = env.random ?? coreRandom;
    const message = env.message ?? ttyPline;
    const mdat = mon.data;
    let i;
    let tmp;

    /* "for gas spore boom" */
    if (!magr && state.gm?.mswallower
        && attacktype(state.gm.mswallower.data, AT_ENGL)) {
        magr = state.gm.mswallower;
        was_swallowed = true;
    }

    if (mdat === state.mons[PM_VLAD_THE_IMPALER] || mdat.mlet === S_LICH) {
        if (cansee(mon.mx, mon.my, state) && !was_swallowed)
            await message(messageAt(
                `${s_suffix(Monnam(mon, state, env))} body crumbles into dust.`,
                mon.mx, mon.my, state,
            ), state, env);
        return false;
    }

    /* "Gas spores always explode upon death" */
    for (i = 0; i < NATTK; i++) {
        if (mdat.mattk[i].aatyp !== AT_BOOM) continue;
        const attack = mdat.mattk[i];
        if (attack.damn) tmp = random.d(attack.damn, attack.damd);
        else if (attack.damd) tmp = random.d((mdat.mlevel ?? 0) + 1,
                                              attack.damd);
        else tmp = 0;

        if (was_swallowed && magr) {
            if (magr === state.youmonst) {
                await message(
                    `There is an explosion in your ${body_part(STOMACH,
                        state.youmonst)}!`,
                    state,
                    env,
                );
                state.killer ??= {};
                state.killer.name = `${s_suffix(mon_pmname(mon, state))} explosion`;
                await losehp(
                    Maybe_Half_Phys(tmp, state.u),
                    state.killer.name,
                    KILLED_BY_AN,
                    state,
                    env,
                );
            } else {
                const heard = youHear('an explosion.', state);
                if (heard) await message(heard, state, env);
                magr.mhp -= tmp;
                if (magr.mhp < 1) await mondied(magr, state, env);
                if (magr.mhp < 1) {
                    if (canspotmon(magr, state))
                        await message(messageAt(
                            `${Monnam(magr, state, env)} rips open!`,
                            magr.mx, magr.my, state,
                        ), state, env);
                } else if (canseemon(magr, state)) {
                    await message(messageAt(
                        `${Monnam(magr, state, env)} seems to have indigestion.`,
                        magr.mx, magr.my, state,
                    ), state, env);
                }
            }
            return false;
        }
        await mon_explodes(mon, attack, state, { ...env, random });
        return false;
    }

    /* "must duplicate this below check in xkilled() since it results in
        creating no objects as well as no corpse" */
    if (LEVEL_SPECIFIC_NOCORPSE(mdat, state, random)) return false;

    if (((bigmonst(mdat) || mdat === state.mons[PM_LIZARD]) && !mon.mcloned)
        || is_golem(mdat) || is_mplayer(mdat) || is_rider(mdat) || mon.isshk)
        return true;
    tmp = 2 + ((mdat.geno & G_FREQ) < 2 ? 1 : 0) + (verysmall(mdat) ? 1 : 0);
    return !random.rn2(tmp);
}

// C ref: mon.c KEEPTRAITS() (549-556), "for deciding whether corpse will carry
// along full monster data". A TRUE result sends the monster itself into
// mkcorpstat(), which then calls mkobj.c save_mtraits() on it; a pet is the
// common case, because every tame monster answers TRUE here.
function KEEPTRAITS(mon, state) {
    return Boolean(mon.isshk) || Boolean(mon.mtame)
        || unique_corpstat(mon.data)
        || is_reviver(mon.data)
        /* "normally quest leader will be unique, but he or she might have
            been polymorphed" */
        || Boolean(state.svq?.quest_status?.leader_m_id
                   && mon.m_id === state.svq.quest_status.leader_m_id)
        /* "special cancellation handling for these" */
        || dmgtype(mon.data, AD_SEDU) || dmgtype(mon.data, AD_SSEX);
}

// C ref: do_name.c safe_oname() (94-100). "" for an unnamed object, which is
// the only value the caller below can hand artifact_exists().
// Copies: do_name.c safe_oname() is also ported as do_name.js safe_oname(). A
// change to it must reach every copy.
function safe_oname(obj) {
    return has_oname(obj) ? obj.oextra.oname : '';
}

// C ref: mon.c make_corpse() (563-941). Creates a monster corpse, a special
// object, or nothing if that species leaves no corpse. The work-in-progress
// f08b2abe build lists every remaining species by name (mon.c:735-888)
// instead of `default:`; the list names all 382 PM_ values, so the port's
// default arm is equivalent. Dragons, unicorns and long worms
// create their special drops before jumping to `default_1`, while the undead
// and golem cases break out of the switch with their own objects.
async function make_corpse(mtmp, corpseflags, state, env) {
    // C's global RNG exposes every draw primitive. Caller environments can
    // carry only the subset their own function uses, so fill this source
    // function's defaults before honoring supplied overrides.
    const random = env.random ?? coreRandom;
    const objectEnv = objectGenerationEnv({ ...env, state, random });
    const message = env.message ?? ttyPline;
    const mdat = mtmp.data;
    const x = mtmp.mx;
    const y = mtmp.my;
    const mndx = monsndx(mdat);
    let corpstatflags = corpseflags;
    const burythem = (corpstatflags & CORPSTAT_BURIED) !== 0;
    let obj = null;
    let num = 0;
    let defaultOne = true;

    if (mtmp.female) corpstatflags |= CORPSTAT_FEMALE;
    else if (!is_neuter(mdat)) corpstatflags |= CORPSTAT_MALE;

    switch (mndx) {
    case PM_GRAY_DRAGON:
    case PM_GOLD_DRAGON:
    case PM_SILVER_DRAGON:
    case PM_RED_DRAGON:
    case PM_ORANGE_DRAGON:
    case PM_WHITE_DRAGON:
    case PM_BLACK_DRAGON:
    case PM_BLUE_DRAGON:
    case PM_GREEN_DRAGON:
    case PM_YELLOW_DRAGON:
        // mon.c:594-599 relies on dragon and scale order matching.
        if (!random.rn2(mtmp.mrevived ? 20 : 3)) {
            obj = mksobj_at(
                GRAY_DRAGON_SCALES + mndx - PM_GRAY_DRAGON,
                x,
                y,
                false,
                false,
                objectEnv,
            );
            obj.spe = 0;
            obj.cursed = false;
            obj.blessed = false;
        }
        break; // C jumps to default_1 and also makes the ordinary corpse.
    case PM_WHITE_UNICORN:
    case PM_GRAY_UNICORN:
    case PM_BLACK_UNICORN:
        if (mtmp.mrevived && random.rn2(2)) {
            if (canseemon(mtmp, state)) {
                await message(messageAt(
                    `${s_suffix(Monnam(mtmp, state))} recently regrown horn crumbles to dust.`,
                    mtmp.mx, mtmp.my, state,
                ), state, env);
            }
        } else {
            obj = mksobj_at(UNICORN_HORN, x, y, true, false, objectEnv);
            if (obj && mtmp.mrevived) obj.degraded_horn = 1;
        }
        break; // C jumps to default_1 and also makes the ordinary corpse.
    case PM_LONG_WORM:
        // C discards mksobj_at()'s result but still leaves the tooth on floor.
        await mksobj_at(WORM_TOOTH, x, y, true, false, objectEnv);
        break; // C jumps to default_1 and also makes the ordinary corpse.
    case PM_VAMPIRE:
    case PM_VAMPIRE_LEADER:
        num = undead_to_corpse(mndx);
        corpstatflags |= CORPSTAT_INIT;
        obj = await mkcorpstat(CORPSE, mtmp, state.mons[num], x, y,
                         corpstatflags, objectEnv);
        obj.age -= (TAINT_AGE + 1);
        defaultOne = false;
        break;
    case PM_KOBOLD_MUMMY:
    case PM_DWARF_MUMMY:
    case PM_GNOME_MUMMY:
    case PM_ORC_MUMMY:
    case PM_ELF_MUMMY:
    case PM_HUMAN_MUMMY:
    case PM_GIANT_MUMMY:
    case PM_ETTIN_MUMMY:
    case PM_KOBOLD_ZOMBIE:
    case PM_DWARF_ZOMBIE:
    case PM_GNOME_ZOMBIE:
    case PM_ORC_ZOMBIE:
    case PM_ELF_ZOMBIE:
    case PM_HUMAN_ZOMBIE:
    case PM_GIANT_ZOMBIE:
    case PM_ETTIN_ZOMBIE:
        num = undead_to_corpse(mndx);
        corpstatflags |= CORPSTAT_INIT;
        obj = await mkcorpstat(CORPSE, mtmp, state.mons[num], x, y,
                         corpstatflags, objectEnv);
        obj.age -= (TAINT_AGE + 1);
        defaultOne = false;
        break;
    case PM_IRON_GOLEM:
        num = random.d(2, 6);
        while (num--) obj = mksobj_at(IRON_CHAIN, x, y, true, false,
                                      objectEnv);
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_GLASS_GOLEM:
        num = random.d(2, 4);
        while (num--) {
            obj = mksobj_at(FIRST_GLASS_GEM + random.rn2(NUM_GLASS_GEMS),
                            x, y, true, false, objectEnv);
        }
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_CLAY_GOLEM:
        obj = mksobj_at(ROCK, x, y, false, false, objectEnv);
        obj.quan = random.rn2(20) + 50;
        obj.owt = weight(obj, objectEnv);
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_STONE_GOLEM:
        corpstatflags &= ~CORPSTAT_INIT;
        obj = await mkcorpstat(STATUE, null, mdat, x, y,
                         corpstatflags, objectEnv);
        defaultOne = false;
        break;
    case PM_WOOD_GOLEM:
        num = random.d(2, 4);
        while (num--) {
            const otyp = random.rn2(2) ? QUARTERSTAFF
                : random.rn2(3) ? SMALL_SHIELD
                    : random.rn2(3) ? CLUB
                        : random.rn2(3) ? ELVEN_SPEAR : BOOMERANG;
            obj = mksobj_at(otyp, x, y, true, false, objectEnv);
        }
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_ROPE_GOLEM:
        num = random.rn2(3);
        while (num-- > 0) {
            const otyp = random.rn2(2) ? LEASH
                : random.rn2(3) ? BULLWHIP : GRAPPLING_HOOK;
            obj = mksobj_at(otyp, x, y, true, false, objectEnv);
        }
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_LEATHER_GOLEM:
        num = random.d(2, 4);
        while (num--) {
            const otyp = random.rn2(4) ? LEATHER_ARMOR
                : random.rn2(3) ? LEATHER_CLOAK : SADDLE;
            obj = mksobj_at(otyp, x, y, true, false, objectEnv);
        }
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_GOLD_GOLEM:
        obj = mkgold(200 - random.rnl(101), x, y, objectEnv);
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_PAPER_GOLEM:
        num = random.rnd(4);
        while (num--)
            obj = mksobj_at(SCR_BLANK_PAPER, x, y, true, false, objectEnv);
        free_mgivenname(mtmp);
        defaultOne = false;
        break;
    case PM_GRAY_OOZE:
    case PM_BROWN_PUDDING:
    case PM_GREEN_SLIME:
    case PM_BLACK_PUDDING:
        obj = mksobj_at(
            GLOB_OF_BLACK_PUDDING - (PM_BLACK_PUDDING - mndx),
            x,
            y,
            true,
            false,
            objectEnv,
        );
        while (obj) {
            const other = obj_nexto(obj, state, objectEnv.random);
            if (!other) break;
            await pudding_merge_message(obj, other, state, objectEnv);
            obj = await obj_meld(obj, other, state, {
                ...objectEnv,
                newsym: (sx, sy) => killRedraw(sx, sy, { ...env, state }),
            });
        }
        free_mgivenname(mtmp);
        await corpseRedraw(x, y, { ...env, state });
        return obj;
    case NON_PM:
    case LEAVESTATUE:
    case NUMMONS:
        defaultOne = false;
        break;
    default:
        break;
    }

    // C's goto default_1 arms create the regular corpse after their special
    // drops. Cases that break from the switch keep the object they made.
    if (defaultOne) {
        if (state.svm.mvitals[mndx].mvflags & G_NOCORPSE) return null;
        corpstatflags |= CORPSTAT_INIT;
        obj = await mkcorpstat(
            CORPSE,
            KEEPTRAITS(mtmp, state) ? mtmp : null,
            mdat,
            x,
            y,
            corpstatflags,
            objectEnv,
        );
        if (burythem) {
            const { deallocated } = await bury_an_obj(obj, objectEnv);
            await corpseRedraw(x, y, { ...env, state });
            return deallocated ? null : obj;
        }
    }

    if (!obj) return null;
    if (state.context?.bypasses) bypass_obj(obj, state);
    if (has_mgivenname(mtmp))
        obj = oname(obj, MGIVENNAME(mtmp), ONAME_NO_FLAGS, objectEnv);

    /* Avoid naming an unseen corpse while blind: hitmu() calls it "something". */
    if (Blind(state.u) && !sensemon(mtmp, state)) clear_dknown(obj, state);

    stackobj(obj, objectGenerationEnv(objectEnv));
    await corpseRedraw(x, y, { ...env, state });
    if (obj.ox !== x || obj.oy !== y)
        await corpseRedraw(obj.ox, obj.oy, { ...env, state });
    return obj;
}

// C ref: mon.c mondied() (3251-3262). Drop a cadaver after mondead() has
// decided the monster did not survive. The pet-ranged production route reaches
// this call through dog_move() -> mattackm() -> monkilled(); other C callers
// remain separately source-traced gaps. Await make_corpse() so pudding merge
// messages finish before the death lifecycle returns.
export async function mondied(mdef, state = game, env = {}) {
    await mondead(mdef, state, env);
    if (mdef.mhp >= 1) return; /* !DEADMONSTER(): "lifesaved" */

    /* "this assumes that the dead monster's map coordinates remain
       accurate" */
    if (await corpse_chance(mdef, null, false, state, env)
        && (accessible(mdef.mx, mdef.my, state)
            || is_pool(mdef.mx, mdef.my, state)))
        await make_corpse(mdef, CORPSTAT_NONE, state, env);
}

// C ref: mon.c monstone() (3287-3374). Drop a statue or rock and remove the
// petrified monster. Object extraction and corpse construction retain C's
// source order: inventory is detached before the statue is made, and the
// dead monster is detached only after the square has been redrawn.
export async function monstone(mdef, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    // C uses the process-global random functions in both monstone() and
    // mkobj.c's statue creation. Keep the internal rn2 fallback local; the
    // object helpers need the caller's complete provider or their own
    // state-aware defaults.
    const objectEnv = objectGenerationEnv({ ...env, state });
    const x = mdef.mx;
    const y = mdef.my;
    let wasinside = false;

    /* A shifted vampire or sandestin reverts instead of becoming a statue. */
    if (!await vamp_stone(mdef, state, env)) return;

    mdef.mhp = 0;
    await lifesaved_monster(mdef, state, env);
    if (mdef.mhp >= 1) return;
    mdef.mtrapped = 0;

    let statue;
    if (mdef.data.msize > MZ_TINY
        || !random.rn2(2 + ((mdef.data.geno & G_FREQ) > 2 ? 1 : 0))) {
        let oldminvent = null;
        while (mdef.minvent) {
            const obj = mdef.minvent;
            await extract_from_minvent(mdef, obj, true, true, {
                ...env,
                state,
                hooks: {
                    ...(env.hooks ?? {}),
                    mwepgone: env.hooks?.mwepgone
                        ?? ((target, actionEnv) => mwepgone(target, actionEnv)),
                },
            });
            if (obj.otyp === BOULDER
                || obj_resists(obj, 0, 0, objectEnv)) {
                if (await flooreffects(obj, x, y, 'fall', { ...env, state }))
                    continue;
                const placement = place_object(obj, x, y, objectEnv);
                if (placement && typeof placement.then === 'function')
                    await placement;
            } else {
                if (obj.lamplit) end_burn(obj, true, { ...env, state });
                obj.nobj = oldminvent;
                oldminvent = obj;
            }
        }

        let corpstatflags = CORPSTAT_NONE;
        if (mdef.female) corpstatflags |= CORPSTAT_FEMALE;
        else if (!is_neuter(mdef.data)) corpstatflags |= CORPSTAT_MALE;
        if (mdef.data.geno & G_UNIQ) corpstatflags |= CORPSTAT_HISTORIC;
        statue = mkcorpstat(
            STATUE,
            mdef,
            mdef.data,
            x,
            y,
            corpstatflags,
            objectEnv,
        );
        if (has_mgivenname(mdef))
            statue = oname(statue, MGIVENNAME(mdef),
                           ONAME_NO_FLAGS, { ...env, state });
        while (oldminvent) {
            const obj = oldminvent;
            oldminvent = obj.nobj;
            obj.nobj = null;
            await add_to_container(
                statue,
                obj,
                objectEnv,
            );
        }
        statue.owt = weight(statue, { ...env, state });
    } else {
        statue = mksobj_at(
            ROCK,
            x,
            y,
            true,
            false,
            objectEnv,
        );
    }

    stackobj(statue, objectEnv);
    if (glyph_is_invisible(state.level.at(x, y).remembered_glyph?.glyph))
        await printQueued(unmap_object(x, y, state));
    // A state other than the live game gets a no-op redraw; the live state
    // keeps the ordinary newsym owner.
    const redraw = env.redraw ?? (state === game ? newsym : () => {});
    if (cansee(x, y, state)) await printQueued(redraw(x, y, state));
    if (engulfing_u(mdef, state)) wasinside = true;
    await mondead(mdef, state, env);
    if (wasinside && monsterDigests(mdef.data)) {
        const message = env.message ?? ttyPline;
        await message(
            `You ${u_locomotion('jump', state)} through an opening in the new `
                + `${xnameFresh(statue, state)}.`,
            state,
            env,
        );
    }
}

// C ref: mondata.h digests(). It is a macro in C, so keeping this local avoids
// creating a second owner for the mondata.js attack-table primitive.
function monsterDigests(species) {
    return Boolean(dmgtype_fromattack(species, AD_DGST, AT_ENGL));
}

// C ref: mon.c monkilled() (3376-3418). "another monster has killed the
// monster mdef". This is the kill path for a death the hero did not deal;
// xkilled() is the one that did, and the two share mondead() below.
//
// C's `fltxt` is a pointer, and its `if (fltxt && ...)` tests the pointer
// rather than the text: trap.c thitm() passes the empty string, which is a
// live pointer and so takes the message arm with nothing between "killed" and
// the exclamation mark. `fltxt != null` is that pointer test; `fltxt` on its
// own would be the later `*fltxt` one and would silence the trap's message.
//
// C stores the disintegration test in gd.disintegested, a global, which
// vamprises() reads while mondead() handles a shape-shifted vampire.
//
// The extra farewell is restricted to a pet which completely burns, rusts
// or rots. C names that pet even when the hero cannot see it.
export async function monkilled(mdef, fltxt, how, state = game, env = {}) {
    // C prints through pline(), as xkilled() below does; a caller may route
    // the line elsewhere with env.message.
    const message = env.message ?? ttyPline;
    env = { ...env, state, message };
    const mptr = mdef.data;

    if (fltxt != null && (mdef.wormno
        ? worm_known(mdef, state) : cansee(mdef.mx, mdef.my, state))) {
        await message(
            messageAt(
                `${Monnam(mdef, state, { displayRandom: env.displayRandom })} is`
                + ` ${nonliving(mptr) ? 'destroyed' : 'killed'}`
                + `${fltxt ? ' by the ' : ''}${fltxt}!`,
                mdef.mx,
                mdef.my,
                state,
            ),
            state,
        );
    } else {
        /* "sad feeling is deferred until after potential life-saving" */
        state.iflags ??= {};
        state.iflags.sad_feeling = Boolean(mdef.mtame);
    }

    /* "no corpse if digested or disintegrated or flammable golem burnt up" */
    const disintegested = how === AD_DGST || how === -AD_RBRE
        || (how === AD_FIRE && completelyburns(mptr));
    state.gd ??= {};
    state.gd.disintegested = disintegested;
    if (disintegested)
        await mondead(mdef, state, env); /* "never leaves a corpse" */
    else
        await mondied(mdef, state, env); /* "and maybe leaves a corpse" */
    // C leaves gd.disintegested set (only xkilled() resets it), so a later
    // vamprises() outside monkilled()/xkilled() reads this kill's value.

    if (mdef.mhp >= 1) return; /* !DEADMONSTER(): "life-saved" */

    /* "extra message if pet golem is completely destroyed" */
    if (mdef.mtame) {
        const rxt = (how === AD_FIRE && completelyburns(mptr)) ? 'roast'
            : (how === AD_RUST && completelyrusts(mptr)) ? 'rust'
                : (how === AD_DCAY && completelyrots(mptr)) ? 'rot'
                    : null;
        if (rxt)
            await message(`May ${noit_mon_nam(mdef, state, env)} ${rxt} in peace.`, state, env);
    }
    // API.md, `monster_killed`: a death the hero did not cause.
    await monster_hook('monster_killed', mdef, { how: 'other' }, state);
}

// C ref: mon.c killed() (3469-3473).
export async function killed(mtmp, state = game, env = {}) {
    await xkilled(mtmp, XKILL_GIVEMSG, state, env);
}

// C ref: mon.c xkilled() (3476-3740). "the player has killed the monster
// mtmp". `xkill_flags` is 1 to suppress the message, 2 the corpse and 4 the
// conduct. Production callers include killed(), combat, zaps, spells, monster
// attacks and explosions.
//
// Two random-number calls sit between the kill message and experience(), and
// an ordinary kill makes both: the `!rn2(6)` treasure drop at 3587 and
// corpse_chance()'s closing rn2(tmp) at 3248. That is why this function cannot
// be ported in halves -- stopping short of either desyncs the stream for the
// rest of the turn.
//
// 3514-3522 is ported: a trapped monster in a bare pit is killed like any
// other. A boulder on the square sets `nocorpse`; a boulder in the monster's
// pack can set `burycorpse`, which selects make_corpse()'s CORPSTAT_BURIED
// arm. The helper now buries the ordinary corpse and returns null only when
// bury_an_obj() deallocates it; xkilled() awaits that result before deciding
// whether to print the buried-corpse message.
//
// The ordinary kill path and cleanup arms are translated in C order,
// including thrown-object transfer, lifesaving, the compiled mail-daemon
// branch, murder and unicorn penalties, quest/nemesis/guardian/priest
// alignment, pets, and peaceful monsters. Remaining helper boundaries are
// explicit: monstone()/mondead(), corpse_chance(), and flooreffects() still
// have their own unported species or object branches. In the wasinside arm,
// C copies the monster before the discarded-void spoteffects() call and then
// uses that copy for the remaining cleanup; this call now follows that order.
// The buried-corpse message now reads the actual return from make_corpse().
//
// C's `goto cleanup` at 3571 and 3575 jumps over the corpse-and-drop half, so
// that half becomes the `if (!skipCorpseAndDrops)` block below and the cleanup
// label's own work runs either way. The newsym() at 3642 is jumped over too,
// so it belongs inside the guard rather than to cleanup.
export async function xkilled(mtmp, xkill_flags, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    env = { ...env, state, message };
    const random = env.random ?? coreRandom;
    const x = mtmp.mx;
    const y = mtmp.my;
    const wasinside = engulfing_u(mtmp, state);
    const nomsg = (xkill_flags & XKILL_NOMSG) !== 0;
    let nocorpse = (xkill_flags & XKILL_NOCORPSE) !== 0;
    const noconduct = (xkill_flags & XKILL_NOCONDUCT) !== 0;
    let burycorpse = false;

    /* "potential pet message; always clear global flag" */
    const be_sad = state.iflags?.sad_feeling;
    state.iflags ??= {};
    state.iflags.sad_feeling = false;

    mtmp.mhp = 0; /* "caller will usually have already done this" */
    if (!noconduct) { /* "KMH, conduct" */
        if (!state.u.uconduct.killer)
            livelog_printf(LL_CONDUCT, 'killed for the first time', state);
        state.u.uconduct.killer++;
    }
    if (!nomsg) {
        /* mon.c:3504. A hallucinating hero cannot read a pet's collar, so a
           named pet is named only while the hallucination is off; that is
           what decides both the article and the saddle suppression below. */
        const namedpet = has_mgivenname(mtmp) && !Hallucination(state.u);

        await message(
            `You ${nonliving(mtmp.data) ? 'destroy' : 'kill'} `
            + `${!(wasinside || canspotmon(mtmp, state)) ? 'it'
                : !mtmp.mtame ? mon_nam(mtmp, state)
                    : x_monnam(mtmp, namedpet ? ARTICLE_NONE : ARTICLE_THE,
                               'poor', namedpet ? SUPPRESS_SADDLE : 0,
                               false, state, env)}!`,
            state,
        );
    }

    if (mtmp.mtrapped) {
        const t = t_at(x, y, state);
        if (t && is_pit(t.ttyp)) {
            /* "Prevent corpses/treasure being created 'on top' of boulder
                that is about to fall in.  This is out of order, but cannot be
                helped unless this whole routine is rearranged." */
            if (sobj_at(BOULDER, x, y, state)) nocorpse = true;
            if (m_carrying(mtmp, BOULDER, state)) burycorpse = true;
        }
    }

    /* "your pet knows who just killed it...watch out" */
    if (mtmp.mtame && !mtmp.isminion) {
        /* EDOG(mtmp) is include/edog.h:22, `(mon)->mextra->edog`. Every tame
           non-minion carries one; dog.c newedog() creates it. dog.c
           wary_dog() (1291-1360) is the only reader, and it runs on revival
           or life-saving, so the flag outlives this kill without changing
           anything the hero can see today. */
        mtmp.mextra.edog.killed_by_u = true;
    }

    if (wasinside && state.gt?.thrownobj && state.gt.thrownobj !== state.uball
        /* "don't give to mon if missile is going to be destroyed" */
        && state.gt.thrownobj.oclass !== POTION_CLASS
        /* "don't give to mon if missile is going to return to hero" */
        && state.gt.thrownobj !== state.iflags?.returning_missile) {
        // mon.c:3533-3541. mpickobj() consumes the source global itself in
        // this port, then the explicit assignment mirrors gt.thrownobj = 0.
        mpickobj(mtmp, state.gt.thrownobj, { ...env, state });
        state.gt.thrownobj = null;
    }

    state.gv ??= {};
    state.gv.vamp_rise_msg = false; /* "might get set in mondead(); checked below" */
    /* "dispose of monster and make cadaver" */
    const stoned = Boolean(state.gs?.stoned);
    state.gd ??= {};
    state.gd.disintegested = nocorpse;
    if (stoned) await monstone(mtmp, state, env);
    else await mondead(mtmp, state, env);
    state.gd.disintegested = false;

    if (mtmp.mhp >= 1) { /* !DEADMONSTER(): "monster lifesaved" */
        // mon.c:3552-3561. This cleanup/message also runs when the monster
        // survived for a reason other than the stoning path.
        state.gs.stoned = false;
        if (!cansee(x, y, state) && !state.gv?.vamp_rise_msg)
            await message('Maybe not...', state);
        return;
    }

    if (be_sad) {
        await message(
            'You have a sad feeling for a moment, then it passes.',
            state,
        );
    }

    const mdat = mtmp.data; /* "note: mondead can change mtmp->data" */
    const mndx = monsndx(mdat);

    const skipCorpseAndDrops = stoned || nocorpse
        || LEVEL_SPECIFIC_NOCORPSE(mdat, state, random);
    if (stoned) state.gs.stoned = false;
    if (!skipCorpseAndDrops) {
        if (mdat === state.mons[PM_MAIL_DAEMON]) {
            // MAIL_STRUCTURES is enabled in the recorder build. The daemon is
            // not normally generated, but preserve the compiled source arm.
            const mail = mksobj_at(
                SCR_MAIL,
                x,
                y,
                false,
                false,
                objectGenerationEnv({ ...env, state, random }),
            );
            stackobj(mail, objectGenerationEnv({ ...env, state, random }));
        }
        if (accessible(x, y, state) || is_pool(x, y, state)) {
            /* "illogical but traditional 'treasure drop'" */
            if (!random.rn2(6)
                && !(state.svm.mvitals[mndx].mvflags & G_NOCORPSE)
                /* "no extra item from swallower or steed" */
                && (x !== state.u.ux || y !== state.u.uy)
                /* "no extra item from kops--too easy to abuse" */
                && mdat.mlet !== S_KOP
                /* "no items from cloned monsters" */
                && !mtmp.mcloned) {
                const dropEnv = { ...env, state, random };
                const otmp = mkobj(RANDOM_CLASS, true,
                                   objectGenerationEnv(dropEnv));
                /* "don't create large objects from small monsters" */
                const otyp = otmp.otyp;
                if (otmp.oclass === FOOD_CLASS
                    && !(mdat.mflags2 & M2_COLLECT)
                    && !otmp.oartifact) {
                    /* "don't drop newly created permafood from kills, unless
                        the monster collects food; it creates too much
                        nutrition in the late game" */
                    await delobj_async(otmp, dropEnv);
                } else if (mdat.msize < MZ_MEDIUM /* MZ_HUMAN */
                           && otyp !== FIGURINE
                           /* "oc_big is also oc_bimanual and oc_bulky" */
                           && (otmp.owt > 30
                               || objectType(otyp, state).oc_big)) {
                    if (otmp.oartifact) { /* "un-create" */
                        artifact_exists(otmp, safe_oname(otmp), false,
                                        ONAME_NO_FLAGS, state);
                    }
                    await delobj_async(otmp, dropEnv);
                } else if (!await flooreffects(otmp, x, y, nomsg ? '' : 'fall',
                                         dropEnv)) {
                    const placement = place_object(otmp, x, y, dropEnv);
                    if (placement && typeof placement.then === 'function')
                        await placement;
                    stackobj(otmp, objectGenerationEnv(dropEnv));
                }
            }
            /* "corpse--none if hero was inside the monster" */
            const leavesCorpse = !wasinside
                && await corpse_chance(mtmp, null, false, state, env);
            // C corpse_chance can recursively explode a gas spore and reach
            // nonreturning done(). Do not award experience or redraw afterward.
            if (state.program_state?.gameover) return;
            if (leavesCorpse) {
                /* gz.zombify decides whether mkobj.c start_corpse_timeout()
                   turns the corpse into a zombie; js/corpstat.js and
                   js/timeout.js read it and this is its only writer. */
                state.gz ??= {};
                state.gz.zombify = Boolean(
                    !state.gt?.thrownobj && !state.gs?.stoned && !state.uwep
                    && zombie_maker(state.youmonst)
                    && zombie_form(mtmp.data) !== NON_PM,
                );
                const cadaver = await make_corpse(
                    mtmp,
                    burycorpse ? CORPSTAT_BURIED : CORPSTAT_NONE,
                    state,
                    env,
                );
                state.gz.zombify = false; /* "reset" */
                if (burycorpse && cadaver && cansee(x, y, state)
                    && !mtmp.minvis && cadaver.where === OBJ_BURIED && !nomsg) {
                    await message(
                        `${s_suffix(Monnam(mtmp, state))} corpse ends up buried.`,
                        state,
                    );
                }
            }
        }

        if (wasinside) {
            // C copies the engulfer before spoteffects() can clear or move
            // monsters, then continues cleanup through that saved copy.
            const museum = { ...mtmp, nmon: null, minvent: null, mextra: null };
            await spoteffects(true, state, env);
            mtmp = museum;
        }
        /* "monster is gone, corpse or other object might now be visible" */
        await printQueued(killRedraw(x, y, { ...env, state }));
    }

    /* cleanup: "Punish bad behavior." */
    if (is_human(mdat)
        && (!always_hostile(mdat) && mtmp.malign <= 0)
        /* "exclude role monsters" */
        && (mndx < PM_ARCHEOLOGIST || mndx > PM_WIZARD)
        /* "exclude plain 'human', which isn't flagged as always hostile" */
        && mndx !== PM_HUMAN
        /* "only applicable if hero is lawful or neutral" */
        && state.u.ualign.type !== A_CHAOTIC) {
        // mon.c:3650-3663. HTelepat is intrinsic telepathy and ETelepat is
        // equipment-granted telepathy; only the former is removed here.
        state.u.uprops[TELEPAT].intrinsic = HTelepat(state.u) & ~INTRINSIC;
        change_luck(-2, state);
        await message('You murderer!', state);
        if (Blind(state.u) && !Blind_telepat(state.u))
            await see_monsters_async(state, { ...env });
    }
    if ((mtmp.mpeaceful && !random.rn2(2)) || mtmp.mtame)
        change_luck(-1, state);
    if (is_unicorn(mdat)
        && Math.sign(state.u.ualign.type) === Math.sign(mdat.maligntyp)) {
        change_luck(-5, state);
        await message(youFeel('guilty...', state), state);
    }

    /* "give experience points" */
    const tmp = experience(mtmp, state.svm.mvitals[mndx].died, state);
    more_experienced(tmp, 0, state);
    await newexplevel(state, env); /* "will decide if you go up" */

    /* "adjust alignment points" */
    if (state.svq?.quest_status?.leader_m_id
        && mtmp.m_id === state.svq.quest_status.leader_m_id) {
        adjalign(-(state.u.ualign.record + Math.trunc(ALIGNLIM(state) / 2)), state);
        state.u.ugangr += 7;
        change_luck(-20, state);
        await message(`That was ${state.u.uevent.qcompleted ? 'probably ' : ''}a bad idea...`, state);
        if (!state.context.mon_moving) {
            // C iter_mons(anger_quest_guardians), with each callback awaited.
            for (let guardian = state.level.monlist; guardian;) {
                const next = guardian.nmon;
                if (guardian.mhp >= 1 && !mon_offmap(guardian))
                    await anger_quest_guardians(guardian, state, env);
                guardian = next;
            }
        }
    } else if (mdat.msound === MS_NEMESIS) {
        if (!state.svq?.quest_status?.killed_leader)
            adjalign(Math.trunc(ALIGNLIM(state) / 4), state);
    } else if (mdat.msound === MS_GUARDIAN) {
        adjalign(-Math.trunc(ALIGNLIM(state) / 8), state);
        state.u.ugangr++;
        change_luck(-4, state);
        await message(
            Hallucination(state.u)
                ? 'Whoopsie-daisy!'
                : 'That was probably a bad idea...',
            state,
        );
    } else if (mtmp.ispriest) {
        const coaligned = p_coaligned(mtmp, state);
        adjalign(coaligned ? -2 : 2, state);
        if (coaligned) state.u.ublessed = 0;
        if (mdat.maligntyp === A_NONE)
            adjalign(Math.trunc(ALIGNLIM(state) / 4), state);
    }
    else if (mtmp.mtame) {
        adjalign(-15, state); /* "bad!!" */
        /* "your god is mighty displeased..." C's Soundeffect() is a no-op in
           this port, as js/sounds.js yelp() records. The LL_KILLEDPET event
           remains in the canonical in-memory chronicle. */
        const heard = youHear(
            Hallucination(state.u)
                ? 'the studio audience applaud!'
                : 'the rumble of distant thunder...',
            state,
        );
        if (heard) await message(heard, state);
        if (!unique_corpstat(mdat)) {
            const named = has_mgivenname(mtmp);
            const given = named ? MGIVENNAME(mtmp) : '';
            const comma = named ? ', ' : '';
            livelog_printf(
                LL_KILLEDPET,
                `murdered ${given}${comma}${uhis(state)} faithful ${pmname(
                    mdat,
                    gender(mtmp),
                )}`,
                state,
            );
        }
    } else if (mtmp.mpeaceful) adjalign(-5, state);

    /* "malign was already adjusted for u.ualign.type and randomization" */
    adjalign(mtmp.malign, state);
    // API.md, `monster_killed`: the hero's kill, once it is complete.
    await monster_hook('monster_killed', mtmp, { how: 'hero' }, state);
}

// C ref: mon.c mon_to_stone() (3748-3764). Only a golem can be changed by
// this helper; all other callers are an impossible polymorph request.
export async function mon_to_stone(mtmp, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    if (is_golem(mtmp.data)) {
        if (canseemon(mtmp, state)) {
            await message(
                messageAt(`${Monnam(mtmp, state)} solidifies...`,
                          mtmp.mx, mtmp.my, state),
                state,
                env,
            );
        }
        if (await newcham(mtmp, state.mons[PM_STONE_GOLEM], { ...env, state })) {
            if (canseemon(mtmp, state)) {
                await message(
                    `Now it's ${an(pmname(mtmp.data, gender(mtmp)))}.`,
                    state,
                    env,
                );
            }
        } else if (canseemon(mtmp, state)) {
            await message('... and returns to normal.', state, env);
        }
    } else {
        await impossible(
            `Can't polystone ${a_monnam(mtmp, { ...env, state })}!`, state, env);
    }
}

// C ref: mon.c vamp_stone() (3766-3831). A shifted vampire or sandestin
// resumes its innate form rather than leaving a statue behind.
export async function vamp_stone(mtmp, state = game, env = {}) {
    const redraw = env.redraw ?? newsym;
    if (is_vampshifter(mtmp)) {
        const mndx = mtmp.cham;
        const x = mtmp.mx;
        const y = mtmp.my;
        if (mndx >= LOW_PM && mndx !== monsndx(mtmp.data)
            && !(state.svm.mvitals[mndx].mvflags & G_GENOD)) {
            const message = env.message ?? ttyPline;
            const description = `The lapidifying ${x_monnam(
                mtmp,
                ARTICLE_NONE,
                null,
                SUPPRESS_SADDLE | SUPPRESS_HALLUCINATION
                    | SUPPRESS_INVISIBLE | SUPPRESS_IT,
                false,
                state,
                env,
            )} ${amorphous(mtmp.data) ? 'coalesces on the'
                : is_flyer(mtmp.data) ? 'drops to the' : 'writhes on the'} `
                + `${surface(x, y, state)}`;
            mtmp.mcanmove = true;
            mtmp.mfrozen = 0;
            set_mon_min_mhpmax(mtmp, 10);
            mtmp.mhp = mtmp.mhpmax;
            if (engulfing_u(mtmp, state))
                await expels(mtmp, { ...env, state, expulsionMessage: false });
            if (amorphous(mtmp.data) && closed_door(x, y, state)) {
                const newXY = enexto(x, y, state.mons[mndx], { state });
                if (newXY)
                    await rloc_to_async(mtmp, newXY.x, newXY.y, { ...env, state });
            }
            if (canspotmon(mtmp, state)) {
                await message(
                    messageAt(`${description}!`, x, y, state),
                    state,
                    env,
                );
                await displayPendingTtyMessageWindow(state);
            }
            await newcham(mtmp, state.mons[mndx], { ...env, state });
            mtmp.cham = mtmp.data === state.mons[mndx] ? NON_PM : mndx;
            if (canspotmon(mtmp, state)) {
                await message(
                    messageAt(
                        `${Amonnam(mtmp, { ...env, state })} rises from the `
                            + `${surface(mtmp.mx, mtmp.my, state)} with renewed agility!`,
                        mtmp.mx,
                        mtmp.my,
                        state,
                    ),
                    state,
                    env,
                );
            }
            await printQueued(redraw(mtmp.mx, mtmp.my, state));
            return false;
        }
    } else if (ismnum(mtmp.cham)
               && (state.mons[mtmp.cham].mresists & MR_STONE)) {
        mtmp.mcanmove = true;
        mtmp.mfrozen = 0;
        set_mon_min_mhpmax(mtmp, 10);
        mtmp.mhp = mtmp.mhpmax;
        // C mon.c:3825 passes NC_SHOW_MSG: "<old> turns into <new>!".
        await newcham(mtmp, state.mons[mtmp.cham], {
            ...env, state, ncflags: NC_SHOW_MSG,
        });
        await printQueued(redraw(mtmp.mx, mtmp.my, state));
        return false;
    }
    return true;
}

// C ref: mon.c m_into_limbo() (3834-3837). The limbo bit is set before the
// migration wrapper records the destination, exactly as in C.
export function m_into_limbo(mtmp, state = game, env = {}) {
    const targetLev = ledger_no(state.u.uz, state);
    mtmp.mstate = (mtmp.mstate ?? 0) | MON_LIMBO;
    return migrate_mon(mtmp, targetLev, MIGR_APPROX_XY, state, env);
}

// C ref: mon.c migrate_mon() (3839-3863). Preserve the helper's object order
// before migrating the monster, awaiting only when a protected item enters
// the drop or relocation lifecycle.
export function migrate_mon(
    mtmp,
    target_lev,
    xyloc,
    state = game,
    env = {},
) {
    const finishMigration = () => migrate_to_level(
        mtmp,
        target_lev,
        xyloc,
        null,
        { ...env, state },
    );
    const preserveSpecialObjects = () => {
        const dropping = mdrop_special_objs(mtmp, { ...env, state });
        return dropping && typeof dropping.then === 'function'
            ? dropping.then(finishMigration)
            : finishMigration();
    };
    if (mtmp.mx) {
        const release = unstuck(mtmp, state, env);
        if (release && typeof release.then === 'function') {
            return release.then(preserveSpecialObjects);
        }
        return preserveSpecialObjects();
    }
    return finishMigration();
}

// C ref: mon.c ok_to_obliterate() (3864-3874). These monsters must survive
// an elemental-plane overcrowding purge: the Wizard, Riders, quest/minion
// special records, and either monster attached to the hero.
export function ok_to_obliterate(mtmp, state = game) {
    if (mtmp.data?.pmidx === PM_WIZARD_OF_YENDOR
        || is_rider(mtmp.data)
        || has_emin(mtmp)
        || has_epri(mtmp)
        || has_eshk(mtmp)
        || mtmp === state.u?.ustuck
        || mtmp === state.u?.usteed) {
        return false;
    }
    return true;
}

// C ref: mon.c elemental_clog() (3877-3952). Finish the message and monster
// removal before relocation, preserving C's order across tty/redraw waits.
// C's function-static msgmv starts at zero in each process. Keep it on
// the game state so resetGame() also resets it between runSegment() calls.
// It is not part of the saved game, matching the C function static.

export async function elemental_clog(mon, state = game, env = {}) {
    if (!In_endgame(state.u?.uz, state)) return;

    let m1 = null;
    let m2 = null;
    let m3 = null;
    let m4 = null;
    let m5 = null;
    let mLevel = 0;
    const random = env.random ?? coreRandom;

    const messageMove = state.elemental_clog_msgmv ?? 0;
    if (!messageMove
        || (state.moves - messageMove) > 200) {
        if (!messageMove || random.rn2(2)) {
            const message = env.message ?? ttyPline;
            await message(youFeel('besieged.', state), state, env);
        }
        state.elemental_clog_msgmv = state.moves;
    }

    for (let mtmp = state.level?.monlist ?? null;
        mtmp;
        mtmp = mtmp.nmon) {
        if (mtmp.mhp < 1 || mtmp === mon) continue;
        if (mtmp.mx === 0 && mtmp.my === 0) continue;
        if (mon_has_amulet(mtmp) || !ok_to_obliterate(mtmp, state)) continue;

        if (mtmp.data?.mlet === S_ELEMENTAL) {
            if (!is_home_elemental(mtmp.data, state)) {
                if (!m1) m1 = mtmp;
            } else if (!m2) {
                m2 = mtmp;
            }
        } else if (!mtmp.mtame) {
            if (!mLevel || mtmp.m_lev < mLevel) {
                mLevel = mtmp.m_lev;
                m3 = mtmp;
            } else if (!m4) {
                m4 = mtmp;
            }
        } else {
            if (!m5) m5 = mtmp;
            break;
        }
    }

    const target = m1 ?? m2 ?? m3 ?? m4 ?? m5;
    if (target) {
        const mx = target.mx;
        const my = target.my;
        target.mstate &= ~TERRAIN_FALLOUT_MASK;
        target.mstate = (target.mstate ?? 0) | MON_OBLITERATE;
        await mongone_async(target, { ...env, state });
        // C intentionally relocates `mon`, not the monster just obliterated.
        const moved = await rloc_to_async(mon, mx, my, { ...env, state });
        return moved;
    } else if (!Is_astralevel(state.u?.uz, state)) {
        const destination = {
            ...state.u.uz,
            dlevel: state.u.uz.dlevel - 1,
        };
        const targetLev = ledger_no(destination, state);
        mon.mstate = (mon.mstate ?? 0) | MON_ENDGAME_MIGR;
        return migrate_mon(mon, targetLev, MIGR_RANDOM, state, env);
    }
}

// C ref: mon.c deal_with_overcrowding() (3986-3993). The two debugpline1()
// calls are empty under this build's lint.h configuration; the state-changing
// branches are the complete function body here.
export function deal_with_overcrowding(mtmp, state = game, env = {}) {
    if (In_endgame(state.u?.uz, state))
        return elemental_clog(mtmp, state, env);
    else
        return m_into_limbo(mtmp, state, env);
}

// C ref: mon.c mnexto(). The source's mon_telecontrol path may prompt, so its
// relocation and overcrowding continuations are awaited before this returns.
export async function mnexto(mtmp, rlocflags = 0, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const env = { ...rawEnv, state };
    if (mtmp === state.u?.usteed) {
        mtmp.mx = state.u.ux;
        mtmp.my = state.u.uy;
        return;
    }

    let coordinate = enexto(
        state.u.ux,
        state.u.uy,
        mtmp.data,
        env,
    );
    if (!coordinate || !isok(coordinate.x, coordinate.y)) {
        await deal_with_overcrowding(mtmp, state, env);
        return;
    }

    if (state.iflags?.mon_telecontrol) {
        const saved = { ...coordinate };
        if (!await control_mon_tele(
            mtmp,
            coordinate,
            rlocflags,
            false,
            env,
        )) {
            coordinate = saved;
        }
    }

    await printQueued(rloc_to_flag(
        mtmp,
        coordinate.x,
        coordinate.y,
        rlocflags,
        env,
    ));
    return;
}

// C ref: mon.c maybe_mnexto() (3997-4016). Unlike mnexto(), this helper
// accepts only a square that is currently visible and preserves the grid bug's
// no-diagonal restriction. The twenty attempts intentionally remain bounded.
export async function maybe_mnexto(mtmp, state = game, env = {}) {
    const ptr = mtmp.data;
    const diagok = !NODIAG(monsndx(ptr));
    let tryct = 20;

    do {
        const coordinate = enexto(
            state.u?.ux,
            state.u?.uy,
            ptr,
            { ...env, state },
        );
        if (!coordinate) return;
        if (couldsee(coordinate.x, coordinate.y, state)
            && (diagok
                || coordinate.x === mtmp.mx
                || coordinate.y === mtmp.my)) {
            await rloc_to_async(mtmp, coordinate.x, coordinate.y, { ...env, state });
            return;
        }
    } while (--tryct > 0);
}

// C ref: mon.c:4670-4672, restrap()'s trapped term,
// `(mtmp->mtrapped && (t = t_at(mtmp->mx, mtmp->my)) != 0 && !is_pit(t->ttyp))`.
// It is spelled as a function because C assigns inside the condition; t_at() is
// a pure lookup, so the only thing that matters is that an untrapped monster
// and a monster in a pit both answer false.
function trappedOutsideAPit(monster, state) {
    if (!monster.mtrapped) return false;
    const trap = t_at(monster.mx, monster.my, state);
    return trap !== null && !is_pit(trap.ttyp);
}

// C ref: mon.c restrap() (4661-4693), "unwatched hiders may hide again; if so,
// returns True". movemon_singlemon() above is its only caller, and it calls it
// for every M1_HIDE monster that has a movement ration to spend.
//
// The guard chain's order is the whole of this function's correctness, because
// rn2(3) is its fourth term. Every term above it short-circuits with no draw,
// and every term below it is only reached once the draw has happened. A port
// that rolls before it tests cansee() draws the same screens as this one and
// diverges on the random-number log from the first watched hider onward, which
// is why scripts/monster-hiding.test.mjs asserts on the draws each call spends
// rather than on anything it prints.
//
// The success is silent: cansee() being false is a precondition, so nothing
// newsym() would repaint is on screen, and C calls no display function here.
// A hidden monster is observed through what it stops doing -- movemon_singlemon
// returns immediately for a monster whose mundetected this set -- and through
// the rn2(3) it keeps drawing on every action afterwards, because C calls
// restrap() before it reads mundetected.
//
// C's S_MIMIC arm re-disguises a waking mimic through makemon.c
// set_mimic_sym(), which draws randomness and rewrites m_ap_type and
// mappearance. The msleeping and mfrozen return above it leaves a sleeping or
// frozen mimic revealed after spending only restrap()'s rn2(3).
export function restrap(monster, env = {}) {
    const state = env.state ?? game;
    const random = env.random ?? coreRandom;
    if (monster.mcan
        || M_AP_TYPE(monster)
        || cansee(monster.mx, monster.my, state)
        || random.rn2(3)
        || monster === state.u?.ustuck
        /* can't hide while trapped except in pits */
        || trappedOutsideAPit(monster, state)
        /* can't hide on ceiling if there isn't one */
        || (ceiling_hider(monster.data) && !has_ceiling(state.u?.uz, state))
        /* won't hide when adjacent to hero */
        || (sensemon(monster, state) && m_next2u(monster, state))) {
        return false;
    }

    if (monster.data?.mlet === S_MIMIC) {
        /* "The mimic needs to be awake to disguise itself as something else." */
        if (monster.msleeping || monster.mfrozen) return false;
        // C ref: makemon.c set_mimic_sym(); a caller may replace it.
        (env.setMimicSym ?? set_mimic_sym)(monster, { ...env, state, random });
        return true;
    } else if (state.level?.at(monster.mx, monster.my)?.typ === ROOM) {
        monster.mundetected = 1;
        return true;
    }

    return false;
}

// C ref: mon.c hideunder() (4726-4801). Monster and hero concealment use this
// helper, including newcham() clearing concealment after a change of form.
//
// The boundary is `seeit` alone rather than `seeit && undetected`, because C
// evaluates `seenmon = y_monnam(mtmp)` for every visible monster, whether or
// not it ends up hidden, and y_monnam() draws randomness for a hallucinating
// hero. Only the message below it needs `undetected`. movemon_singlemon()
// tests !canseemon(mtmp) before it calls this, so its own eels never reach the
// visible-message arm. Other callers can see the monster, so this function
// owns the message, PLNMSG_HIDE_UNDER last_msg, and gl.last_hider updates.
//
// `redraw` defaults to the newsym() C calls, so an omission repaints rather
// than silently skipping a square the live display owes.
export async function hideunder(monster, env = {}) {
    const state = env.state ?? game;
    const is_u = monster === state.youmonst;
    const isEel = monster.data?.mlet === S_EEL;

    const seeit = state.in_mklev ? false : canseemon(monster, state);

    const x = is_u ? state.u.ux : monster.mx;
    const y = is_u ? state.u.uy : monster.my;
    let undetected = false;
    let seenmon = null;
    let seenobj = null;
    let locomo = null;
    // C's `(is_u ? u.utrap : mtmp->mtrapped) || ((t = t_at(x, y)) != 0 &&
    // !is_pit(t->ttyp))` skips the lookup for a monster already recorded as
    // trapped. t_at() is a pure lookup, so the skip only spells out that a
    // trapped monster answers false whatever it is trapped in.
    let trap = null;
    if (monster === state.u?.ustuck) {
        /* can't hide if holding you or held by you */
    } else if ((is_u ? state.u.utrap : monster.mtrapped)
               || ((trap = t_at(x, y, state)) && !is_pit(trap.ttyp))) {
        /* can't hide while trapped or on a non-pit trap */
    } else if (isEel) {
        // "aquatic creatures only hide under water, not under objects; they
        // don't do so on the Plane of Water or when hero is also under water
        // unless some obstacle blocks line-of-sight". Is_waterlevel(&u.uz) and
        // Underwater (youprop.h:279, the bare u.uinwater field) are spelled
        // out against `state`.
        undetected = is_pool(x, y, state)
            && !on_level(state.u?.uz, state.water_level)
            && (!state.u?.uinwater || !couldsee(x, y, state));
        if (seeit) {
            seenobj = 'the water';
            locomo = 'dive';
        }
    } else if (hides_under(monster.data)) {
        let object = state.level?.objects?.[x]?.[y] ?? null;
        if (can_hide_under_obj(object, state)
            && (!monster.mtame || !cursed_object_at(x, y, state))
            && !is_pool_or_lava(x, y, state)) {
            if (seeit) seenobj = ansimpleoname(object, state);
            // C's hider branch skips cockatrice corpses unless the pile has a
            // second object the monster can hide beneath.
            if (!Resists_Elem(monster, STONE_RES, state)) {
                while (object?.otyp === CORPSE
                    && touch_petrifies(state.mons?.[object.corpsenm])) {
                    object = object.nexthere;
                }
            }
            undetected = Boolean(object);
        }
    }

    // C names the monster before it changes mundetected. Calling y_monnam()
    // after that assignment would make its canspotmon() check answer "it".
    let oldundetctd;
    if (is_u) {
        oldundetctd = Boolean(state.u.uundetected);
        state.u.uundetected = undetected ? 1 : 0;
    } else {
        if (seeit) seenmon = y_monnam(monster, state, env);
        oldundetctd = Boolean(monster.mundetected);
        monster.mundetected = undetected ? 1 : 0;
        if (undetected && seenmon && seenobj) {
            if (!locomo) locomo = locomotion(monster.data, 'hide');
            const message = env.message ?? ttyPline;
            state.msg_xy = { x, y };
            try {
                await message(
                    messageAt(
                        youSee(`${seenmon} ${locomo} under ${seenobj}.`, state),
                        x,
                        y,
                        state,
                    ),
                    state,
                    env,
                );
            } finally {
                state.msg_xy = null;
            }
            state.iflags ??= {};
            state.iflags.last_msg = PLNMSG_HIDE_UNDER;
            state.gl.last_hider = monster.m_id;
        }
    }
    if (undetected !== oldundetctd) (env.redraw ?? newsym)(x, y);
    return undetected;
}

// C ref: mon.c mon_animal_list() (4829-4854). The C helper owns a cached
// array of polymorphable animal species in ga; JavaScript uses an array in the
// owning game's state and lets garbage collection replace free().
export function mon_animal_list(construct, state = game) {
    state.ga ??= {};

    if (construct) {
        const animalList = [];
        for (let mndx = LOW_PM; mndx < SPECIAL_PM; ++mndx) {
            if (is_animal(state.mons[mndx])) animalList.push(mndx);
        }
        state.ga.animal_list = animalList;
        state.ga.animal_list_count = animalList.length;
    } else {
        // decl.c initializes this UNDEFINED_PTR field to NULL before the
        // first release, so keep an explicit null-equivalent in JS too.
        state.ga.animal_list = null;
        state.ga.animal_list_count = 0;
    }
}

// C ref: mon.c maybe_unhide_at() (4696-4720), "reveal a hiding monster at x,y,
// either under nonexistent object, or an eel out of water".
//
// The lookup and guard are ported whole. A hidden monster is never visible
// through canseemon(), and the hero branch changes u.uundetected without a
// message, so this source caller can discard hideunder()'s result directly.
export function maybe_unhide_at(x, y, state = game, rawEnv = {}) {
    const monster = m_at(x, y, state);
    if (monster) {
        const trapped = Boolean(monster.mtrapped);
        const object = state.level?.objects?.[x]?.[y] ?? null;
        const shouldReevaluate = monster.mundetected
            && ((hides_under(monster.data)
                && (!OBJ_AT(x, y, state)
                    || trapped
                    || !can_hide_under_obj(object, state)))
                || (monster.data?.mlet === S_EEL && !is_pool(x, y, state)));
        if (shouldReevaluate) {
            hideunder(monster, { ...rawEnv, state });
            return;
        }
        // C returns here when a hidden monster is neither an object hider
        // whose cover disappeared nor an eel that left water.  Its other
        // concealment modes are owned by their callers and stay unchanged.
        return;
    }
    if (!u_at(x, y, state)) return;
    // The hero takes the same test with u.uundetected and u.utrap: a hero
    // hiding under a pile that still has a cover object stays hidden.
    const object = state.level?.objects?.[x]?.[y] ?? null;
    if (state.u?.uundetected) {
        if((hides_under(state.youmonst.data)
            && (!OBJ_AT(x, y, state)
                || state.u.utrap
                || !can_hide_under_obj(object, state)))
            ||(state.youmonst.data?.mlet===S_EEL&&!is_pool(x,y,state))){
            hideunder(state.youmonst, { ...rawEnv, state });
        }
    }
}

// C ref: mon.c adj_erinys() (5921-5966), "make erinyes more dangerous based on
// your alignment abuse". Nine thresholds rewrite mons[PM_ERINYS] in place, and
// the level and difficulty at the end are recomputed from u.ualign.abuse on
// every call rather than from the argument. Its two callers are attrib.c
// adjalign() and restore.c:727 (js/restore.js dorestore()), which replays the
// whole rewrite after a restore because none of it is saved.
//
// The rewrite is a game-state change rather than a pure calculation, so it
// belongs to whichever game owns the catalog: monsters.js monst_globals_init()
// gives each game its own deep copy of the frozen templates, which is what
// makes a write here as private to one game as C's mons[] is to one process.
export function adj_erinys(abuse, state = game) {
    const pm = state.mons[PM_ERINYS];

    if (abuse > 5) {
        pm.mflags1 |= M1_SEE_INVIS;
    }
    if (abuse > 10) {
        pm.mflags1 |= M1_AMPHIBIOUS;
    }
    if (abuse > 15) {
        pm.mflags1 |= M1_FLY;
    }
    if (abuse > 20) {
        /* more powerful attack */
        pm.mattk[0].damn = 3;
    }
    if (abuse > 25) {
        pm.mflags1 |= M1_REGEN;
    }
    if (abuse > 30) {
        pm.mflags1 |= M1_TPORT_CNTRL;
    }
    if (abuse > 35) {
        /* second attack */
        pm.mattk[1].aatyp = AT_WEAP;
        pm.mattk[1].adtyp = AD_DRST;
        pm.mattk[1].damn = 3;
        pm.mattk[1].damd = 4;
    }
    if (abuse > 40) {
        pm.mflags1 |= M1_TPORT;
    }
    if (abuse > 50) {
        /* third (spellcasting) attack */
        pm.mattk[2].aatyp = AT_MAGC;
        pm.mattk[2].adtyp = AD_SPEL;
        pm.mattk[2].damn = 3;
        pm.mattk[2].damd = 4;
    }

    /* also adjust level and difficulty;
       mlevel >= 50 has a special meaning, so don't exceed 49 */
    pm.mlevel = Math.min(7 + state.u.ualign.abuse, 49);
    pm.difficulty = Math.min(10 + Math.trunc(state.u.ualign.abuse / 3), 25);
}

// C ref: mon.c healmon() (4596-4614). Heal a monster by amt, optionally
// allowing overheal past mhpmax.  The youmonst branch calls healup() which
// is not ported; this implementation covers only the monster case.
export function healmon(mtmp, amt, overheal) {
    const oldhp = mtmp.mhp;
    if (mtmp.mhp + amt > mtmp.mhpmax + overheal) {
        mtmp.mhpmax += overheal;
        mtmp.mhp = mtmp.mhpmax;
    } else {
        mtmp.mhp += amt;
        if (mtmp.mhp > mtmp.mhpmax)
            mtmp.mhpmax = mtmp.mhp;
    }
    return mtmp.mhp - oldhp;
}

// C ref: mon.c egg_type_from_parent() (5569-5586). A queen bee or winged
// gargoyle normally produces its ordinary offspring, except for the one-in-77
// breeder-egg result. Forced ordinary eggs skip that draw, as C's short-circuit
// expression does.
export function egg_type_from_parent(mnum, force_ordinary = false, rawEnv = {}) {
    const random = rawEnv.random ?? coreRandom;
    if (force_ordinary || random.rn2(77) !== 0) {
        if (mnum === PM_QUEEN_BEE) return PM_KILLER_BEE;
        if (mnum === PM_WINGED_GARGOYLE) return PM_GARGOYLE;
    }
    return mnum;
}

// C ref: mon.c kill_eggs() (5609-5638). The TIN/CORPSE arms are under #if 0;
// the recursive container arm and timeout.c egg-timer cancellation are active.
export function kill_eggs(obj_list, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    for (let obj = obj_list; obj; obj = obj.nobj) {
        if (obj.otyp === EGG && dead_species(obj.corpsenm, true, { state }))
            kill_egg(obj, state, rawEnv);
        else if (obj.cobj)
            kill_eggs(obj.cobj, { ...rawEnv, state });
    }
}

// C ref: mon.c kill_genocided_monsters() (5639-5677). Save the next
// monster before death or shapechange; both operations can change its state.
export async function kill_genocided_monsters(state = game, env = {}) {
    const deathEnv = {
        ...env,
        state,
        random: env.random ?? coreRandom,
        message: env.message ?? ttyPline,
    };
    let next;
    for (let monster = state.level.monlist; monster; monster = next) {
        next = monster.nmon;
        if (monster.mhp <= 0) continue; // C DEADMONSTER().
        const mndx = monsndx(monster.data);
        const killCham = ismnum(monster.cham)
            && (state.svm.mvitals[monster.cham].mvflags & G_GENOD);
        if ((state.svm.mvitals[mndx].mvflags & G_GENOD) || killCham) {
            if (ismnum(monster.cham) && !killCham)
                await newcham(monster, null, { ...deathEnv, ncflags: NC_SHOW_MSG });
            else
                await mondead(monster, state, deathEnv);
        }
        if (monster.minvent) kill_eggs(monster.minvent, { ...env, state });
    }
    kill_eggs(state.invent, { ...env, state });
    // C fobj is level.objlist; the per-square object grid is a separate index.
    kill_eggs(state.level.objlist, { ...env, state });
    kill_eggs(state.gm?.migrating_objs, { ...env, state });
    kill_eggs(state.level.buriedobjlist, { ...env, state });
}

// C ref: mon.c golemeffects() (5680-5708). Elemental damage can heal or slow
// a flesh or iron golem. The speed mutation is owned by worn.c
// mon_adjust_speed(); the source call's return value is discarded.
export async function golemeffects(mon, damtype, dam, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    let heal = 0;
    let slow = false;
    const mnum = mon?.data?.pmidx;

    if (mnum === PM_FLESH_GOLEM) {
        if (damtype === AD_ELEC) heal = Math.trunc((dam + 5) / 6);
        else if (damtype === AD_FIRE || damtype === AD_COLD) slow = true;
    } else if (mnum === PM_IRON_GOLEM) {
        if (damtype === AD_ELEC) slow = true;
        else if (damtype === AD_FIRE) heal = dam;
    } else {
        return;
    }

    if (slow && mon.mspeed !== MSLOW)
        await mon_adjust_speed(mon, -1, null, state, rawEnv);
    if (heal && healmon(mon, heal, 0)) {
        if (cansee(mon.mx, mon.my, state)) {
            await monsterMessage(
                `${Monnam(mon, state, rawEnv)} seems healthier.`,
                mon,
                state,
                rawEnv,
            );
        }
    }
}

// C ref: mon.c angry_guards() (5711-5767). This deliberately walks the live
// level list directly: fmon contains every current-level guard, and the C loop
// clears sleep/freeze before changing peacefulness.
export async function angry_guards(silent = false, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const message = rawEnv.message ?? ttyPline;
    let count = 0;
    let nearby = 0;
    let distant = 0;
    let sleeping = 0;

    for (let mon = state.level?.monlist ?? null; mon; mon = mon.nmon) {
        if (mon.mhp < 1 || !is_watch(mon.data) || !mon.mpeaceful)
            continue;
        ++count;
        if (canspotmon(mon, state) && mon.mcanmove) {
            if (m_next2u(mon, state)) ++nearby;
            else ++distant;
        }
        if (mon.msleeping || mon.mfrozen) {
            ++sleeping;
            mon.msleeping = 0;
            mon.mfrozen = 0;
        }
        mon.mpeaceful = false;
    }

    if (!count) return false;
    if (!silent) {
        if (sleeping) {
            const buf = `guard${plur(sleeping)}`;
            await message(
                `${The(buf, state)} ${vtense(buf, 'wake')} up.`,
                state,
                rawEnv,
            );
        }
        if (nearby) {
            const buf = `guard${plur(nearby)}`;
            await message(
                `${The(buf, state)} ${vtense(buf, 'get')} angry!`,
                state,
                rawEnv,
            );
        } else if (distant) {
            const buf = `guard${plur(distant)}`;
            await message(
                `${distant === 1 ? 'An angry' : 'Angry'} ${buf} `
                    + `${vtense(buf, 'are')} approaching!`,
                state,
                rawEnv,
            );
        } else {
            const possessive = count === 1 ? "a guard's" : "guards'";
            const heard = youHear(
                `the shrill sound of ${possessive} whistle${plur(count)}.`,
                state,
            );
            if (heard) await message(heard, state, rawEnv);
        }
    }
    return true;
}

// C ref: mon.c pacify_guard() and pacify_guards() (5769-5774).
export function pacify_guard(mon) {
    if (is_watch(mon.data)) mon.mpeaceful = true;
}

export function pacify_guards(state = game) {
    iter_mons(pacify_guard, state);
}

const cObjColors = Object.freeze([
    'black', 'red', 'green', 'brown', 'blue', 'magenta', 'cyan', 'gray',
    'transparent', 'orange', 'bright green', 'yellow', 'bright blue',
    'bright magenta', 'bright cyan', 'white',
]);

// C ref: mon.c mimic_hit_msg() (5776-5794). Healing spellbooks reveal a
// mimic's object disguise by describing the object type and its catalog color.
export async function mimic_hit_msg(mon, otyp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    switch (M_AP_TYPE(mon)) {
    case M_AP_NOTHING:
    case M_AP_FURNITURE:
    case M_AP_MONSTER:
        return;
    case M_AP_OBJECT: {
        if (otyp !== SPE_HEALING && otyp !== SPE_EXTRA_HEALING) return;
        const appearance = mon.mappearance;
        const color = cObjColors[state.objects?.[appearance]?.oc_color ?? 0];
        await monsterMessage(
            `${The(simple_typename(appearance, state), state)} seems a more `
                + `vivid ${color} than before.`,
            mon,
            state,
            rawEnv,
        );
        return;
    }
    default:
        return;
    }
}

// C ref: mon.c usmellmon() (5796-5914). This reports only species or class
// smells that C recognizes; an ordinary unrecognized species returns FALSE.
export async function usmellmon(mdat, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    if (!mdat || !olfaction(state.youmonst?.data)) return false;

    const message = rawEnv.message ?? ttyPline;
    const mndx = monsndx(mdat);
    let nonspecific = false;
    let given = false;
    const you = (text) => message(`You ${text}`, state, rawEnv);
    const line = (text) => message(text, state, rawEnv);

    switch (mndx) {
    case PM_ROTHE:
    case PM_MINOTAUR:
        await you('notice a bovine smell.');
        given = true;
        break;
    case PM_CAVE_DWELLER:
    case PM_BARBARIAN:
    case PM_NEANDERTHAL:
        await you('smell body odor.');
        given = true;
        break;
    case PM_HORNED_DEVIL:
    case PM_BALROG:
    case PM_ASMODEUS:
    case PM_DISPATER:
    case PM_YEENOGHU:
    case PM_ORCUS:
        break;
    case PM_HUMAN_WEREJACKAL:
    case PM_HUMAN_WERERAT:
    case PM_HUMAN_WEREWOLF:
    case PM_WEREJACKAL:
    case PM_WERERAT:
    case PM_WEREWOLF:
    case PM_OWLBEAR:
        await you("detect an odor reminiscent of an animal's den.");
        given = true;
        break;
    case PM_STEAM_VORTEX:
        await you('smell steam.');
        given = true;
        break;
    case PM_GREEN_SLIME:
        await line('Something stinks.');
        given = true;
        break;
    case PM_VIOLET_FUNGUS:
    case PM_SHRIEKER:
        await you('smell mushrooms.');
        given = true;
        break;
    case PM_WHITE_UNICORN:
    case PM_GRAY_UNICORN:
    case PM_BLACK_UNICORN:
    case PM_JELLYFISH:
        break;
    default:
        nonspecific = true;
        break;
    }

    if (nonspecific) {
        switch (mdat.mlet) {
        case S_DOG:
            await you('notice a dog smell.');
            given = true;
            break;
        case S_DRAGON:
            await you('smell a dragon!');
            given = true;
            break;
        case S_FUNGUS:
            await line('Something smells moldy.');
            given = true;
            break;
        case S_UNICORN:
            await you(
                `${mndx === PM_PONY ? 'detect an' : 'detect a strong'} `
                    + 'odor reminiscent of a stable.',
            );
            given = true;
            break;
        case S_ZOMBIE:
            await you('smell rotting flesh.');
            given = true;
            break;
        case S_EEL:
            await you('smell fish.');
            given = true;
            break;
        case S_ORC: {
            const ownOrc = Upolyd(state.u)
                ? is_orc(state.youmonst?.data)
                : state.urace?.mnum === PM_ORC;
            if (ownOrc) await you('notice an attractive smell.');
            else await line(
                'A foul stench makes you feel a little nauseated.',
            );
            given = true;
            break;
        }
        default:
            break;
        }
    }
    return given;
}

// C ref: mon.c shieldeff_mon() (6058-6065). A monster's magic resistance
// always invokes the shield animation first; the visible message is the only
// non-display effect owned by this file.
export async function shieldeff_mon(mtmp, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    await shieldeff(mtmp.mx, mtmp.my, state);
    if (!cansee(mtmp.mx, mtmp.my, state)) return;

    const message = rawEnv.message ?? ttyPline;
    await message(
        messageAt(
            `${Monnam(mtmp, state, rawEnv)} resists!`,
            mtmp.mx,
            mtmp.my,
            state,
        ),
        state,
        rawEnv,
    );
}

// C ref: mon.c flash_mon() (6067-6079). The temporary vision bits make the
// monster's square drawable while flash_glyph_at() alternates its glyph; the
// bits are restored before newsym() redraws the remembered square. The
// display.c flash_glyph_at() resolves the alternating frames and waits after
// each flush. Its mon_to_glyph() argument is evaluated before the animation,
// because it can consume display-RNG draws under hallucination.
export async function flash_mon(mtmp, state = game, env = {}) {
    const mx = mtmp.mx;
    const my = mtmp.my;
    let count = couldsee(mx, my, state) ? 8 : 4;
    const saveviz = state.viz_array[my][mx];

    if (!state.flags?.sparkle) count = Math.trunc(count / 2);
    state.viz_array[my][mx] |= IN_SIGHT | COULD_SEE;
    const glyph = mon_to_glyph(mtmp, state, env.displayRandom);
    await flash_glyph_at(mx, my, glyph, count, state);
    state.viz_array[my][mx] = saveviz;
    // newsym() is a live-game display owner. Another state still restores
    // its temporary vision byte, but must not repaint the live game on return.
    if (state === game)
        await printQueued(newsym(mx, my));
}
