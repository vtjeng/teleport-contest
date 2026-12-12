// objnam_readobjnam.js -- the wish parser.
// C ref: objnam.c readobjnam() and the group of functions that serve only it:
// readobjnam_init(), readobjnam_preparse(), readobjnam_parse_charges(),
// readobjnam_postparse1(), readobjnam_postparse2(), readobjnam_postparse3(),
// wishymatch(), rnd_otyp_by_namedesc(), and the o_ranges[], spellings[],
// wrp[] and wrpsym[] tables those read.
//
// objnam.c's naming half -- xname(), doname(), an(), the() and their helpers
// -- is a separate group of functions and lives in js/objnam.js.

import {
    artifact_exists,
    artifact_name,
    nartifact_exist,
    permapoisoned,
    } from './artifact.js';
import {
    is_pool,
    is_lava,
} from './dbridge.js';
import { isok } from './cmd_isok.js';
import {
    A_CHAOTIC,
    A_LAWFUL,
    A_NEUTRAL,
    A_NONE,
    Align2amask,
    ALTAR,
    BEAR_TRAP,
    CLOUD,
    COLNO,
    CORPSTAT_FEMALE,
    CORPSTAT_MALE,
    CORPSTAT_HISTORIC,
    CORPSTAT_NEUTER,
    CORPSTAT_RANDOM,
    CORR,
    DB_FLOOR,
    DB_ICE,
    DB_LAVA,
    DB_MOAT,
    DB_UNDER,
    DBWALL,
    D_BROKEN,
    D_CLOSED,
    D_ISOPEN,
    D_LOCKED,
    D_NODOOR,
    D_TRAPPED,
    DOOR,
    DRAWBRIDGE_DOWN,
    DRAWBRIDGE_UP,
    FEMALE,
    F_LOOTED,
    FOUNTAIN,
    GOLD_SYM,
    HALLUC_RES,
    HWALL,
    ICE,
    ICED_MOAT,
    ICED_POOL,
    IRONBARS,
    LADDER,
    LANDMINE,
    LAVAPOOL,
    LAVAWALL,
    LOW_PM,
    MAGIC_PORTAL,
    MALE,
    MELT_ICE_AWAY,
    MOAT,
    NEUTRAL,
    NON_PM,
    NO_TRAP,
    ONAME_WISH,
    P_HAMMER,
    P_POLEARMS,
    POOL,
    ROOM,
    ROCKTRAP,
    SCORR,
    SDOOR,
    SINK,
    S_LDWASHER,
    S_LPUDDING,
    S_LRING,
    SPE_LIM,
    HAND,
    ROWNO,
    STAIRS,
    T_LOOTED,
    THRONE,
    TIMER_OBJECT,
    TREE,
    TREE_LOOTED,
    TREE_SWARM,
    TRAPNUM,
    WT_IRON_BALL_INCR,
    something,
    TT_LAVA,
    VWALL,
    WATER,
    WM_MASK,
    W_NONDIGGABLE,
    W_NONPASSWALL,
    ZOMBIFY_MON,
    IS_DOOR,
    IS_FOUNTAIN,
    IS_FURNITURE,
    IS_GRAVE,
    IS_SINK,
    IS_WALL,
    Has_contents,
    is_hole,
    ismnum,
} from './const.js';
import { lookup_novel, oname, safe_oname } from './do_name.js';
import { makeplural, makesingular } from './fruit.js';
import { game } from './gstate.js';
import {
    atoi, digit, fuzzymatch, lcase, lowc, mungspaces, str_start_is, strstri, strsubst, upstart, } from './hacklib.js';
import {
    consume_oeaten, obj_nutrition, set_tin_variety, tin_variety_txt, } from './eat.js';
import {
    delete_contents, hands_obj, obj_extract_self, obfree, } from './invent.js';
import { def_char_to_objclass } from './drawing.js';
import {
    can_be_hatched, dead_species, is_female, is_human, is_male, is_neuter, is_were, name_to_monplus, name_to_mon, verysmall, } from './mondata.js';
import {
    G_NOCORPSE,
    G_UNIQ,
    MS_GUARDIAN,
    PM_BLACK_PUDDING,
    PM_GRAY_DRAGON,
    PM_GRAY_OOZE,
    PM_LONG_WORM,
    PM_LONG_WORM_TAIL,
    PM_MAIL_DAEMON,
    PM_YELLOW_DRAGON,
    S_PUDDING,
} from './monsters.js';
import { counter_were, genus, zombie_form } from './mon.js';
import { JAPANESE_ITEMS } from './objnam_data.js';
import {
    curse,
    is_ammo,
    isBox,
    isCandle,
    isCorrodeable,
    isCrackable,
    isDamageable,
    is_flammable,
    is_missile,
    isMultigen,
    is_rottable,
    isRustprone,
    is_weptool,
    mkobj,
    mksobj,
    objectType,
    place_object,
    rnd_class,
    set_corpsenm,
    weight,
} from './mkobj.js';
import { erosion_matters } from './objnam.js';
import { is_quest_artifact } from './questpgr.js';
import { coreRandom } from './rng.js';
import { maketrap_async, reset_utrap, trapname } from './trap.js';
import { begin_burn, start_timer } from './timeout.js';
import { body_part } from './polyself.js';
import {
    ttyPline,
} from './tty_message.js';
import {
    ACID_VENOM,
    AMULET_CLASS,
    AMULET_OF_ESP,
    AMULET_OF_GUARDING,
    AMULET_OF_YENDOR,
    AMULET_VERSUS_POISON,
    AMULET_OF_FLYING,
    ARMOR_CLASS,
    BAG_OF_TRICKS,
    BELL,
    BEARTRAP,
    BELL_OF_OPENING,
    BLINDING_VENOM,
    BRASS_LANTERN,
    BULLWHIP,
    CANDELABRUM_OF_INVOCATION,
    CHEST,
    CRYSTAL_BALL,
    CRYSKNIFE,
    CLOAK_OF_DISPLACEMENT,
    CORPSE,
    CREAM_PIE,
    DUNCE_CAP,
    DWARVISH_MATTOCK,
    EGG,
    ELVEN_LEATHER_HELM,
    ELVEN_MITHRIL_COAT,
    ENORMOUS_MEATBALL,
    EUCALYPTUS_LEAF,
    EXPENSIVE_CAMERA,
    FAKE_AMULET_OF_YENDOR,
    FEDORA,
    FIGURINE,
    FLINT,
    FOOD_CLASS,
    FORTUNE_COOKIE,
    GAUNTLETS_OF_DEXTERITY,
    GAUNTLETS_OF_POWER,
    GEM_CLASS,
    GLOB_OF_BLACK_PUDDING,
    GLOB_OF_GRAY_OOZE,
    GOLD_PIECE,
    GRAPPLING_HOOK,
    GRAY_DRAGON_SCALES,
    GRAY_DRAGON_SCALE_MAIL,
    HAWAIIAN_SHIRT,
    HEAVY_IRON_BALL,
    HELM_OF_TELEPATHY,
    HORN_OF_PLENTY,
    ILLOBJ_CLASS,
    IRON_CHAIN,
    IRON_SHOES,
    KATANA,
    KELP_FROND,
    LAND_MINE,
    LARGE_BOX,
    LAST_REAL_GEM,
    LEATHER_GLOVES,
    LEMBAS_WAFER,
    LEVITATION_BOOTS,
    LOADSTONE,
    LOW_BOOTS,
    LUCKSTONE,
    MAGIC_LAMP,
    MAGIC_MARKER,
    MAXOCLASSES,
    MUMMY_WRAPPING,
    NUM_OBJECTS,
    OBJ_DESCR,
    OBJ_NAME,
    OIL_LAMP,
    ORANGE,
    PICK_AXE,
    POTION_CLASS,
    POT_OIL,
    POT_SLEEPING,
    POT_WATER,
    RING_CLASS,
    RIN_INCREASE_ACCURACY,
    RIN_GAIN_CONSTITUTION,
    RIN_GAIN_STRENGTH,
    RIN_INCREASE_DAMAGE,
    RIN_PROTECTION_FROM_SHAPE_CHAN,
    ROCK,
    SACK,
    SCALE_MAIL,
    SCROLL_CLASS,
    SCR_BLANK_PAPER,
    SCR_CHARGING,
    SCR_IDENTIFY,
    SPE_IDENTIFY,
    SCR_MAIL,
    SHIELD_OF_REFLECTION,
    SHORT_SWORD,
    SILVER_SABER,
    SKELETON_KEY,
    SLIME_MOLD,
    SMALL_SHIELD,
    SPBOOK_CLASS,
    SPE_BLANK_PAPER,
    SPE_NOVEL,
    STATUE,
    STRANGE_OBJECT,
    SPE_BOOK_OF_THE_DEAD,
    FIRST_GLASS_GEM,
    NUM_GLASS_GEMS,
    TALLOW_CANDLE,
    TIN,
    TIN_OPENER,
    TOOLED_HORN,
    TOOL_CLASS,
    TOUCHSTONE,
    TOWEL,
    TRIPE_RATION,
    T_SHIRT,
    VENOM_CLASS,
    WAND_CLASS,
    WAN_WISHING,
    WAX_CANDLE,
    WEAPON_CLASS,
    YELLOW_DRAGON_SCALES,
    YELLOW_DRAGON_SCALE_MAIL,
} from './objects.js';
import { EHalluc_resistance, Flying, Levitation } from './youprop.js';

// C ref: objnam.c's TIN_UNDEFINED, TIN_EMPTY and TIN_SPINACH (3928-3930),
// the values readobjnam_init() and readobjnam_preparse() give d.contents.
export const TIN_UNDEFINED = 0;
export const TIN_EMPTY = 1;
export const TIN_SPINACH = 2;

// C ref: hack.h:1400 RANDOM_TIN, the tin variety readobjnam_init() starts
// from.  It is negative, so readobjnam()'s `d.tvariety >= 0` test at
// objnam.c:5311 never fires for a wish that names no variety.
export const RANDOM_TIN = -2;

// C ref: objnam.c o_ranges[] (3346-3366), the wishable subranges.
export const o_ranges = Object.freeze([
    ['bag', TOOL_CLASS, SACK, BAG_OF_TRICKS],
    ['lamp', TOOL_CLASS, OIL_LAMP, MAGIC_LAMP],
    ['candle', TOOL_CLASS, TALLOW_CANDLE, WAX_CANDLE],
    ['horn', TOOL_CLASS, TOOLED_HORN, HORN_OF_PLENTY],
    ['shield', ARMOR_CLASS, SMALL_SHIELD, SHIELD_OF_REFLECTION],
    ['hat', ARMOR_CLASS, FEDORA, DUNCE_CAP],
    ['helm', ARMOR_CLASS, ELVEN_LEATHER_HELM, HELM_OF_TELEPATHY],
    ['gloves', ARMOR_CLASS, LEATHER_GLOVES, GAUNTLETS_OF_DEXTERITY],
    ['gauntlets', ARMOR_CLASS, LEATHER_GLOVES, GAUNTLETS_OF_DEXTERITY],
    ['boots', ARMOR_CLASS, LOW_BOOTS, LEVITATION_BOOTS],
    ['shoes', ARMOR_CLASS, LOW_BOOTS, IRON_SHOES],
    ['cloak', ARMOR_CLASS, MUMMY_WRAPPING, CLOAK_OF_DISPLACEMENT],
    ['shirt', ARMOR_CLASS, HAWAIIAN_SHIRT, T_SHIRT],
    ['dragon scales', ARMOR_CLASS, GRAY_DRAGON_SCALES, YELLOW_DRAGON_SCALES],
    ['dragon scale mail', ARMOR_CLASS, GRAY_DRAGON_SCALE_MAIL,
     YELLOW_DRAGON_SCALE_MAIL],
    ['sword', WEAPON_CLASS, SHORT_SWORD, KATANA],
    ['venom', VENOM_CLASS, BLINDING_VENOM, ACID_VENOM],
    ['gray stone', GEM_CLASS, LUCKSTONE, FLINT],
    ['grey stone', GEM_CLASS, LUCKSTONE, FLINT],
].map(([name, oclass, f_o_range, l_o_range]) => Object.freeze({
    name, oclass, f_o_range, l_o_range,
})));

// C ref: objnam.c spellings[] (3372-3429), the alternate spellings.  C ends
// the table with a null row that its `while (as->sp)` loops stop on;
// iterating the array here needs no such terminator.
export const spellings = Object.freeze([
    ['pickax', PICK_AXE],
    ['whip', BULLWHIP],
    ['saber', SILVER_SABER],
    ['silver sabre', SILVER_SABER],
    ['smooth shield', SHIELD_OF_REFLECTION],
    ['grey dragon scale mail', GRAY_DRAGON_SCALE_MAIL],
    ['grey dragon scales', GRAY_DRAGON_SCALES],
    ['iron ball', HEAVY_IRON_BALL],
    ['lantern', BRASS_LANTERN],
    ['mattock', DWARVISH_MATTOCK],
    ['amulet of flight', AMULET_OF_FLYING],
    ['amulet of poison resistance', AMULET_VERSUS_POISON],
    ['amulet of protection', AMULET_OF_GUARDING],
    ['amulet of telepathy', AMULET_OF_ESP],
    ['helm of esp', HELM_OF_TELEPATHY],
    ['gauntlets of ogre power', GAUNTLETS_OF_POWER],
    ['gauntlets of giant strength', GAUNTLETS_OF_POWER],
    ['elven chain mail', ELVEN_MITHRIL_COAT],
    ['silver shield', SHIELD_OF_REFLECTION],
    ['potion of sleep', POT_SLEEPING],
    ['scroll of recharging', SCR_CHARGING],
    ['scroll of identification', SCR_IDENTIFY],
    ['spellbook of identification', SPE_IDENTIFY],
    ['recharging', SCR_CHARGING],
    ['stone', ROCK],
    ['camera', EXPENSIVE_CAMERA],
    ['tee shirt', T_SHIRT],
    ['can', TIN],
    ['can opener', TIN_OPENER],
    ['kelp', KELP_FROND],
    ['eucalyptus', EUCALYPTUS_LEAF],
    ['lembas', LEMBAS_WAFER],
    ['tripe', TRIPE_RATION],
    ['cookie', FORTUNE_COOKIE],
    ['pie', CREAM_PIE],
    ['huge meatball', ENORMOUS_MEATBALL], /* likely conflated name */
    ['huge chunk of meat', ENORMOUS_MEATBALL], /* original name */
    ['marker', MAGIC_MARKER],
    ['hook', GRAPPLING_HOOK],
    ['grappling iron', GRAPPLING_HOOK],
    ['grapnel', GRAPPLING_HOOK],
    ['grapple', GRAPPLING_HOOK],
    ['protection from shape shifters', RIN_PROTECTION_FROM_SHAPE_CHAN],
    ['accuracy', RIN_INCREASE_ACCURACY],
    ['ring of constitution', RIN_GAIN_CONSTITUTION],
    ['ring of strength', RIN_GAIN_STRENGTH],
    ['ring of damage', RIN_INCREASE_DAMAGE],
    /* if we ever add other sizes, move this to o_ranges[] with "bag" */
    ['box', LARGE_BOX],
    /* normally we wouldn't have to worry about unnecessary <space>, but
       " stone" will get stripped off, preventing a wishymatch; that actually
       lets "flint stone" be a match, so we also accept bogus "flintstone" */
    ['luck stone', LUCKSTONE],
    ['load stone', LOADSTONE],
    ['touch stone', TOUCHSTONE],
    ['flintstone', FLINT],
].map(([sp, ob]) => Object.freeze({ sp, ob })));

// C ref: objnam.c wrp[] and wrpsym[] (2517-2528).  The two arrays are indexed
// together and hold 13 entries each, so `sizeof wrpsym` equals SIZE(wrp) and
// one bound serves both loops that read them: the class-name loop in
// readobjnam_postparse1() and the random class in readobjnam()'s `any:` arm.
export const wrp = Object.freeze([
    'wand', 'ring', 'potion', 'scroll', 'gem',
    'amulet', 'spellbook', 'spell book',
    /* for non-specific wishes */
    'weapon', 'armor', 'tool', 'food', 'comestible',
]);
export const wrpsym = Object.freeze([
    WAND_CLASS, RING_CLASS, POTION_CLASS,
    SCROLL_CLASS, GEM_CLASS, AMULET_CLASS,
    SPBOOK_CLASS, SPBOOK_CLASS, WEAPON_CLASS,
    ARMOR_CLASS, TOOL_CLASS, FOOD_CLASS,
    FOOD_CLASS,
]);

// C's `!strncmpi(str, prefix, strlen(prefix))`.  lcase() rather than
// toLowerCase(), because C folds with lowc(), which touches 'A'-'Z' alone.
export function strncmpiIsPrefix(str, prefix) {
    return lcase(str).startsWith(lcase(prefix));
}

// C's `!strcmpi(a, b)`.
export function strcmpiEqual(a, b) {
    return lcase(a) === lcase(b);
}

// C's strsubst() on a copy of the caller's string, folding case where C does
// not, deliberately.
//
// hacklib.c strsubst() (536-551) finds its target with case-sensitive
// strstr(), while the guards at objnam.c:3287 and :3291 that select it use
// case-insensitive strstri() (hacklib.c:740-779). For a wish that spells
// "Helmet" or "Gloves" with a capital, the guard therefore holds and the
// substitution finds nothing, so objnam.c:3290 and :3295 recurse on a string
// byte-identical to the one they were given. Nothing shortens it -- copynchars()
// (hacklib.c:287-297) truncates but never folds -- and no caller lowercases
// first: `grep -n 'lcase(' objnam.c` finds no hit inside readobjnam(), and
// neither zap.c makewish() nor win/tty/getline.c touches case. The recursion is
// unbounded.
//
// That is not a behavior a port can match, because C has none to match. The
// reference program dies: recorded on 8 August 2026 at seed 4471020, datetime
// 20291105071500, a Wizard wishing "Helmet of brilliance" exits on SIGSEGV
// after 23 of the 25 input boundaries, and "Gloves of power" after 18 of 20.
// The same wishes spelled in lower case complete, and the port matches them
// call for call: "helmet of brilliance" is 2314 of 2314 draws and 25 of 25
// screens. No recorded session can contain the capitalized form, because the
// recorder cannot reach the end of one.
//
// So the fold stays, and the port answers the match C's guard already
// committed to. Note that it splices in the literal lower-case replacement:
// "Helmet of brilliance" becomes "helm of brilliance", not "Helm of
// brilliance". fuzzymatch() is caseblind, so the difference cannot reach a
// caller.
function strsubstFold(str, orig, replacement) {
    const at = strstri(str, orig);
    if (at < 0) return str;
    return str.slice(0, at) + replacement + str.slice(at + orig.length);
}

// C ref: objnam.c wishymatch() (3243-3338).  `u_str` comes from the player, so
// it might be a variant spelling; `o_str` comes from objects[] and is
// canonical.  `retry_inverted` turns on the extra " of " handling.
//
// The detect_SP and ability arms write a '\0' into their caller's buffer and
// put the old byte back before returning, which JavaScript strings make
// unnecessary; the helmet and gauntlets arms copy into a scratch buffer that
// truncates at BUFSZ, which no wish this port accepts is long enough to reach.
export function wishymatch(u_str, o_str, retry_inverted) {
    const detect_SP = 'detect ';
    const SP_detection = ' detection';

    /* ignore spaces & hyphens and upper/lower case when comparing */
    if (fuzzymatch(u_str, o_str, ' -', true))
        return true;

    if (retry_inverted) {
        /* when just one of the strings is in the form "foo of bar",
           convert it into "bar foo" and perform another comparison */
        const u_of = strstri(u_str, ' of ');
        const o_of = strstri(o_str, ' of ');
        if (u_of >= 0 && o_of < 0) {
            const buf = `${u_str.slice(u_of + 4)} ${u_str.slice(0, u_of)}`;
            if (fuzzymatch(buf, o_str, ' -', true))
                return true;
        } else if (o_of >= 0 && u_of < 0) {
            const buf = `${o_str.slice(o_of + 4)} ${o_str.slice(0, o_of)}`;
            if (fuzzymatch(u_str, buf, ' -', true))
                return true;
        }
    }

    /* [note: if something like "elven speed boots" ever gets added, these
       special cases should be changed to call wishymatch() recursively in
       order to get the "of" inversion handling] */
    if (o_str.startsWith('dwarvish ')) {
        if (strncmpiIsPrefix(u_str, 'dwarven '))
            return fuzzymatch(u_str.slice(8), o_str.slice(9), ' -', true);
    } else if (o_str.startsWith('elven ')) {
        if (strncmpiIsPrefix(u_str, 'elvish '))
            return fuzzymatch(u_str.slice(7), o_str.slice(6), ' -', true);
        else if (strncmpiIsPrefix(u_str, 'elfin '))
            return fuzzymatch(u_str.slice(6), o_str.slice(6), ' -', true);
    } else if (strstri(o_str, 'helm') >= 0 && strstri(u_str, 'helmet') >= 0) {
        return wishymatch(strsubstFold(u_str, 'helmet', 'helm'), o_str, true);
    } else if (strstri(o_str, 'gauntlets') >= 0
               && strstri(u_str, 'gloves') >= 0) {
        return wishymatch(strsubstFold(u_str, 'gloves', 'gauntlets'), o_str,
                          true);
    } else if (o_str.startsWith(detect_SP)) {
        /* check for "detect <foo>" vs "<foo> detection" */
        const p = strstri(u_str, SP_detection);
        if (p >= 0 && p + SP_detection.length === u_str.length) {
            /* convert "<foo> detection" into "detect <foo>" */
            const head = u_str.slice(0, p);
            let buf = detect_SP + head;
            /* "detect monster" -> "detect monsters" */
            if (strcmpiEqual(head, 'monster'))
                buf += 's';
            return fuzzymatch(buf, o_str, ' -', true);
        }
    } else if (strstri(o_str, SP_detection) >= 0) {
        /* and the inverse, "<foo> detection" vs "detect <foo>" */
        if (strncmpiIsPrefix(u_str, detect_SP)) {
            /* convert "detect <foo>s" into "<foo> detection" */
            const p = makesingular(u_str.slice(detect_SP.length));
            return fuzzymatch(p + SP_detection, o_str, ' -', true);
        }
    } else if (strstri(o_str, 'ability') >= 0) {
        /* when presented with "foo of bar", makesingular() used to
           singularize both foo & bar, but now only does so for foo */
        /* catch "{potion(s),ring} of {gain,restore,sustain} abilities" */
        const p = strstri(u_str, 'abilities');
        if (p >= 0 && p + 'abilities'.length === u_str.length)
            return fuzzymatch(`${u_str.slice(0, p)}ability`, o_str, ' -', true);
    } else if (o_str === 'aluminum') {
        /* this special case doesn't really fit anywhere else... */
        /* (note that " wand" will have been stripped off by now) */
        if (strcmpiEqual(u_str, 'aluminium'))
            return fuzzymatch(u_str.slice(9), o_str.slice(8), ' -', true);
    }

    return false;
}

function wishEnv(env = {}) {
    const state = env.state ?? game;
    return { ...env, state, hooks: env.hooks ?? {} };
}

function wishRandom(env) {
    return env.random ?? coreRandom;
}

// What C's origbp reads: the text bp has passed over, followed by what is left
// of it.  A truncation the chain writes into the buffer lands inside bp, so
// this shows the same string C would.  Once bp points at globbuf
// (objnam.c:4406), the buffer keeps what it held then (d.globSwapBuffer).
function origbp(d) {
    return d.globSwapBuffer ?? d.consumed + d.bp;
}

// C ref: objnam.c set_wallprop_from_str() (3539-3550). The strstr() checks
// are case-sensitive, and wall_info (rm.flags) keeps its existing bits.
export function set_wallprop_from_str(bp, state = game) {
    let wallProp = 0;
    if (bp.includes('undiggable ') || bp.includes('nondiggable '))
        wallProp |= W_NONDIGGABLE;
    if (bp.includes('unphaseable ') || bp.includes('nonpasswall '))
        wallProp |= W_NONPASSWALL;
    if (wallProp) {
        const location = state.level.at(state.u.ux, state.u.uy);
        location.flags = (location.flags ?? 0) | wallProp;
    }
}

// Keep readobjnam()'s ordinary no-match result synchronous. C's trap-name
// probe uses trapname(..., TRUE), which bypasses hallucination display RNG.
function wizterrainwishMatches(d, state) {
    for (let trap = NO_TRAP + 1; trap < TRAPNUM; ++trap) {
        if (str_start_is(d.bp, trapname(trap, true, state), true)) return true;
    }
    const bp = d.bp;
    const endsWith = (suffix) => bp.length >= suffix.length
        && strcmpiEqual(bp.slice(bp.length - suffix.length), suffix);
    return endsWith('fountain') || endsWith('throne') || endsWith('sink')
        || endsWith('pool') || endsWith('moat') || endsWith('wall of water')
        || endsWith('lava') || endsWith('wall of lava') || endsWith('ice')
        || endsWith('altar') || endsWith('grave') || endsWith('headstone')
        || endsWith('tree') || endsWith('bars') || endsWith('cloud')
        || endsWith('door') || (d.doorless && endsWith('doorway'))
        || (endsWith('wall')
            && (bp.length === 4 || bp[bp.length - 5] === ' '))
        || endsWith('secret corridor') || endsWith('room')
        || endsWith('floor') || endsWith('ground');
}

// C ref: objnam.c wizterrainwish() (3554-3916). Wizard wishes are parsed
// after ordinary object lookup, at the hero's current square. Dynamic imports
// keep this parser out of the static display, terrain and level-generation
// dependency cycles it calls.
export function wizterrainwish(d, rawEnv = {}) {
    const { state } = wishEnv(rawEnv);
    if (!state.level?.at(state.u.ux, state.u.uy)
        || !wizterrainwishMatches(d, state)) return null;
    return apply_wizterrainwish(d, rawEnv);
}

// Async continuation for wizterrainwish(): C calls synchronous routines, while
// several of their JavaScript ports are async because they emit game messages.
async function apply_wizterrainwish(d, rawEnv = {}) {
    const env = wishEnv(rawEnv);
    const { state } = env;
    const random = wishRandom(env);
    const x = state.u.ux;
    const y = state.u.uy;
    const lev = state.level?.at(x, y);
    if (!lev) return null;
    const bp = d.bp;
    const endsWith = (suffix) => bp.length >= suffix.length
        && strcmpiEqual(bp.slice(bp.length - suffix.length), suffix);
    const message = async (text) => {
        const emit = env.message ?? env.hooks?.message
            ?? (await import('./tty_message.js')).ttyPline;
        await emit(text, state);
    };
    const article = async (text) => {
        const { An } = await import('./objnam.js');
        return An(text);
    };
    const addDrawbridgeTerrain = (under) => {
        // C stores drawbridgemask in the same rm union as flags; JS keeps the
        // value in that single flags slot.
        const mask = lev.flags ?? 0;
        lev.flags = (mask & ~DB_UNDER) | under;
    };
    const oldtyp = lev.typ;
    const isDbridge = oldtyp === DRAWBRIDGE_DOWN
        || oldtyp === DRAWBRIDGE_UP;
    const makeHands = () => hands_obj;

    for (let trap = NO_TRAP + 1; trap < TRAPNUM; ++trap) {
        let tname = trapname(trap, true, state, random);
        if (!str_start_is(bp, tname, true)) continue;

        if (is_hole(trap)) {
            const { Can_fall_thru } = await import('./dungeon.js');
            if (!Can_fall_thru(state.u.uz, state)) trap = ROCKTRAP;
        }
        const t = await maketrap_async(x, y, trap, { ...env, state, random });
        if (t) {
            trap = t.ttyp;
            tname = trapname(trap, true, state, random);
            await message((await article(tname))
                + (trap !== MAGIC_PORTAL ? '' : ' to nowhere') + '.');
        } else {
            const { an } = await import('./objnam.js');
            await message('Creation of ' + an(tname) + ' failed.');
        }
        return makeHands();
    }

    // C's common post-mutation tail after a terrain wish.
    async function finishTerrainWish(madeTerrain, badTerrain) {
        if (madeTerrain) {
            const { feel_newsym } = await import('./display.js');
            feel_newsym(x, y, state);

            if (state.u.uinwater && !is_pool(state.u.ux, state.u.uy, state)) {
                const { docrt } = await import('./display.js');
                const { set_uinwater } = await import('./hack.js');
                await set_uinwater(0, state, env);
                await docrt({ state });
            } else {
                if (state.u.utrap && state.u.utraptype === TT_LAVA
                    && !is_lava(state.u.ux, state.u.uy, state)) {
                    reset_utrap(false, state);
                }
                const { recalc_block_point } = await import('./vision.js');
                recalc_block_point(x, y, state);
            }

            if (IS_FOUNTAIN(oldtyp) || IS_SINK(oldtyp)) {
                const { count_level_features } = await import('./terrain.js');
                count_level_features(state);
            }
            const { is_ice } = await import('./dbridge.js');
            if (!is_ice(x, y, state)) {
                const { spot_stop_timers } = await import('./timeout.js');
                spot_stop_timers(x, y, MELT_ICE_AWAY, state);
            }
            if (IS_FOUNTAIN(oldtyp) || IS_GRAVE(oldtyp)
                || IS_WALL(oldtyp) || oldtyp === IRONBARS
                || IS_DOOR(oldtyp) || oldtyp === SDOOR) {
                if (!IS_FOUNTAIN(lev.typ) && !IS_GRAVE(lev.typ)
                    && !IS_DOOR(lev.typ) && lev.typ !== SDOOR) {
                    lev.horizontal = false;
                }
            }
            const { switch_terrain } = await import('./hack.js');
            await switch_terrain(state, env);
        }
        return madeTerrain || badTerrain ? makeHands() : null;
    }

    if (endsWith('fountain')) {
        lev.typ = FOUNTAIN;
        if (oldtyp !== FOUNTAIN) state.level.flags.nfountains++;
        lev.flags = d.looted ? F_LOOTED : 0;
        lev.horizontal = Boolean(d.blessed || strncmpiIsPrefix(bp, 'magic '));
        await message('A ' + (lev.horizontal ? 'magic ' : '') + 'fountain.');
        return finishTerrainWish(true, false);
    } else if (endsWith('throne')) {
        lev.typ = THRONE;
        lev.flags = d.looted ? T_LOOTED : 0;
        await message('A throne.');
        return finishTerrainWish(true, false);
    } else if (endsWith('sink')) {
        lev.typ = SINK;
        if (oldtyp !== SINK) state.level.flags.nsinks++;
        lev.flags = d.looted ? (S_LPUDDING | S_LDWASHER | S_LRING) : 0;
        await message('A sink.');
        return finishTerrainWish(true, false);
    } else if (endsWith('pool') || endsWith('moat')
        || endsWith('wall of water')) {
        let newWater;
        const ltyp = endsWith('pool') ? POOL
            : endsWith('moat') ? MOAT : WATER;
        if (!isDbridge) {
            lev.typ = ltyp;
            lev.flags = 0;
        } else {
            addDrawbridgeTerrain(DB_MOAT);
        }
        const { del_engr_at } = await import('./engrave.js');
        del_engr_at(x, y, state);
        if (!isDbridge) {
            const savedExtrinsic = EHalluc_resistance(state.u);
            state.u.uprops[HALLUC_RES].extrinsic = 1;
            try {
                const { waterbody_name } = await import('./pager.js');
                newWater = waterbody_name(x, y, state, env);
            } finally {
                state.u.uprops[HALLUC_RES].extrinsic = savedExtrinsic;
            }
            await message((await article(newWater)) + '.');
        } else {
            await dbterrainmesg('Moat', x, y, state, env);
        }
        // C objnam.c:wizterrainwish wets this square's floor chain.
        const { water_damage_chain } = await import('./trap_water_damage.js');
        await water_damage_chain(state.level.objects[x][y], true, {
            ...env,
            state,
            random,
            message,
        });
        return finishTerrainWish(true, false);
    } else if (endsWith('lava') || endsWith('wall of lava')) {
        const ltyp = endsWith('wall of lava') ? LAVAWALL : LAVAPOOL;
        if (!isDbridge) {
            lev.typ = ltyp;
            lev.flags = 0;
        } else {
            addDrawbridgeTerrain(DB_LAVA);
        }
        const { del_engr_at } = await import('./engrave.js');
        del_engr_at(x, y, state);
        if (!isDbridge) {
            await message('A ' + (lev.typ === LAVAPOOL ? 'pool' : 'wall')
                + ' of molten lava.');
            if (!(Levitation(state.u) || Flying(state.u)) || lev.typ === LAVAWALL) {
                const { pooleffects } = await import('./hack.js');
                await pooleffects(false, state, env);
            }
        } else {
            await dbterrainmesg('Lava', x, y, state, env);
        }
        const { fire_damage_chain } = await import('./trap.js');
        await fire_damage_chain(state.level.objects[x][y], true, true, x, y, {
            ...env,
            state,
            random,
            message,
        });
        return finishTerrainWish(true, false);
    } else if (endsWith('ice')) {
        if (!isDbridge) {
            lev.typ = ICE;
            lev.flags = oldtyp === ROOM ? ICED_POOL : ICED_MOAT;
        } else {
            addDrawbridgeTerrain(DB_ICE);
        }
        const { del_engr_at } = await import('./engrave.js');
        del_engr_at(x, y, state);
        if (strncmpiIsPrefix(bp, 'melting ')) {
            // A second "melting ice" wish on this square reaches
            // start_timer()'s duplicate-timer impossible().
            // Its report prints before the terrain message below.
            const { start_melt_ice_timeout } = await import('./zap.js');
            start_melt_ice_timeout(x, y, 0, state, random);
        }
        if (!isDbridge) {
            const { ice_descr } = await import('./pager.js');
            await message(upstart(ice_descr(x, y, state)) + '.');
        } else {
            await dbterrainmesg('Ice', x, y, state, env);
        }
        return finishTerrainWish(true, false);
    } else if (endsWith('altar')) {
        let alignment;
        lev.typ = ALTAR;
        if (strncmpiIsPrefix(bp, 'chaotic ')) alignment = A_CHAOTIC;
        else if (strncmpiIsPrefix(bp, 'neutral ')) alignment = A_NEUTRAL;
        else if (strncmpiIsPrefix(bp, 'lawful ')) alignment = A_LAWFUL;
        else if (strncmpiIsPrefix(bp, 'unaligned ')) alignment = A_NONE;
        else alignment = !random.rn2(6)
            ? A_NONE : random.rn2(A_LAWFUL + 2) - 1;
        lev.flags = Align2amask(alignment);
        const { align_str } = await import('./insight.js');
        const { An } = await import('./objnam.js');
        await message(An(align_str(alignment)) + ' altar.');
        return finishTerrainWish(true, false);
    } else if (endsWith('grave') || endsWith('headstone')) {
        const { make_grave } = await import('./grave.js');
        await make_grave(x, y, null, { ...env, state, random });
        if (IS_GRAVE(lev.typ)) {
            lev.flags = 0;
            lev.horizontal = Boolean(d.looted);
            await message('A ' + (lev.horizontal ? 'disturbed ' : '')
                + 'grave.');
            return finishTerrainWish(true, false);
        }
        await message("Can't place a grave here.");
        return finishTerrainWish(false, true);
    } else if (endsWith('tree')) {
        lev.typ = TREE;
        lev.flags = d.looted ? (TREE_LOOTED | TREE_SWARM) : 0;
        set_wallprop_from_str(bp, state);
        await message('A tree.');
        return finishTerrainWish(true, false);
    } else if (endsWith('bars')) {
        lev.typ = IRONBARS;
        lev.flags = 0;
        set_wallprop_from_str(bp, state);
        await message('Iron bars.');
        return finishTerrainWish(true, false);
    } else if (endsWith('cloud')) {
        lev.typ = CLOUD;
        lev.flags = 0;
        const { del_engr_at } = await import('./engrave.js');
        del_engr_at(x, y, state);
        await message('A cloud.');
        return finishTerrainWish(true, false);
    } else if (endsWith('door')
        || (d.doorless && endsWith('doorway'))) {
        const secret = endsWith('secret door');
        if (lev.typ === DOOR || lev.typ === SDOOR
            || (IS_WALL(lev.typ) && lev.typ !== DBWALL)
            || lev.typ === IRONBARS) {
            const oldWallInfo = lev.typ !== DOOR ? lev.flags : 0;
            lev.typ = secret ? SDOOR : DOOR;
            lev.flags = 0; /* wall_info overlays 'flags' */
            if (state.rogue_level
                && state.u.uz?.dnum === state.rogue_level.dnum
                && state.u.uz?.dlevel === state.rogue_level.dlevel) {
                d.doorless = 1;
                d.locked = d.closed = d.open = d.broken = 0;
            }
            lev.flags = d.locked ? D_LOCKED
                : (d.doorless || secret) ? D_NODOOR
                    : d.open ? D_ISOPEN
                        : d.broken ? D_BROKEN : D_CLOSED;
            if (secret) lev.flags |= oldWallInfo & WM_MASK;
            if (d.trapped === 2
                || ((lev.flags & (D_LOCKED | D_CLOSED)) === 0
                    && !secret)) {
                d.trapped = 0;
            }
            if (d.trapped) lev.flags |= D_TRAPPED;

            let doorDescription = '';
            if (lev.flags & D_TRAPPED) doorDescription += 'trapped ';
            if (lev.flags & D_LOCKED) doorDescription += 'locked ';
            if (lev.typ === SDOOR) {
                doorDescription += 'secret door';
            } else {
                if (lev.flags & D_CLOSED) doorDescription += 'closed ';
                if (lev.flags & D_ISOPEN) doorDescription += 'open ';
                if (lev.flags & D_BROKEN) doorDescription += 'broken ';
                if ((lev.flags & ~D_TRAPPED) === D_NODOOR)
                    doorDescription += 'doorless doorway';
                else
                    doorDescription += 'door';
            }
            const { an } = await import('./objnam.js');
            await message(upstart(an(doorDescription)) + '.');
            return finishTerrainWish(true, false);
        }
        const label = secret ? 'secret door' : 'door';
        await message(upstart(label) + ' requires door or wall location.');
        return finishTerrainWish(false, true);
    } else if (endsWith('wall')
        && (bp.length === 4 || bp[bp.length - 5] === ' ')) {
        let wall = HWALL;
        if ((isok(x, y - 1) && IS_WALL(state.level.at(x, y - 1).typ))
            || (isok(x, y + 1) && IS_WALL(state.level.at(x, y + 1).typ))) {
            wall = VWALL;
        }
        lev.typ = wall;
        lev.flags = 0;
        set_wallprop_from_str(bp, state);
        const { fix_wall_spines } = await import('./mklev.js');
        fix_wall_spines(Math.max(0, x - 1), Math.max(0, y - 1),
            Math.min(COLNO, x + 1), Math.min(ROWNO, y + 1), state);
        await message('A wall.');
        return finishTerrainWish(true, false);
    } else if (endsWith('secret corridor')) {
        if (lev.typ === CORR) {
            lev.typ = SCORR;
            await message('Secret corridor.');
            return finishTerrainWish(true, false);
        }
        await message('Secret corridor requires corridor location.');
        return finishTerrainWish(false, true);
    } else if (endsWith('room') || endsWith('floor') || endsWith('ground')) {
        const { is_pool_or_lava } = await import('./dbridge.js');
        const { t_at, deltrap } = await import('./trap.js');
        if (oldtyp === ROOM
            || (IS_FURNITURE(oldtyp)
                && (state.iflags?.debug_overwrite_stairs
                    || (oldtyp !== STAIRS && oldtyp !== LADDER)))
            || oldtyp === ICE || is_pool_or_lava(x, y, state)) {
            lev.typ = ROOM;
            await message('Room floor.');
            if (IS_FURNITURE(oldtyp)) {
                const { count_level_features } = await import('./terrain.js');
                count_level_features(state);
            }
            const t = t_at(x, y, state);
            if (t && t.ttyp !== MAGIC_PORTAL) deltrap(t, state);
            return finishTerrainWish(true, false);
        } else if (isDbridge) {
            addDrawbridgeTerrain(DB_FLOOR);
            await dbterrainmesg('Floor', x, y, state, env);
            return finishTerrainWish(true, false);
        }
        await message('Room|floor|ground not allowed here.');
        return finishTerrainWish(false, true);
    }

    return null;
}

// C ref: objnam.c dbterrainmesg() (3920-3926).
export async function dbterrainmesg(newType, x, y, state = game, env = {}) {
    const emit = env.message ?? env.hooks?.message
        ?? (await import('./tty_message.js')).ttyPline;
    await emit(newType + ' '
        + (state.level.at(x, y).typ === DRAWBRIDGE_UP
            ? 'in front of' : 'under')
        + ' the drawbridge.', state);
}

// C's `!BSTRCMPI(base, eos(base) - n, tail)`: compares the last n characters,
// and answers "different" when the string is shorter than n.
function endsWithFold(str, tail) {
    return str.length >= tail.length
        && strcmpiEqual(str.slice(str.length - tail.length), tail);
}

// C's `!strncmpi(d->bp, w, l = strlen(w))` chains assign `l` before testing,
// so the length left behind is the matched word's.  0 means nothing matched,
// which is the only case where C's `l` goes unread.
function matchPrefix(bp, ...words) {
    for (const word of words)
        if (strncmpiIsPrefix(bp, word)) return word.length;
    return 0;
}

// C advances d->bp through the buffer; this moves the same text onto
// d.consumed, so `consumed + bp` stays what C's origbp reads and
// `consumed.length` is C's `bp - origbp`.
function advance(d, l) {
    d.consumed += d.bp.slice(0, l);
    d.bp = d.bp.slice(l);
}

// C's `while (*d->bp == ' ') d->bp++`, answering how far to advance.
function leadingSpaces(bp) {
    let count = 0;
    while (bp[count] === ' ') count++;
    return count;
}

// C ref: objnam.c's `struct _readobjnam_data`, as readobjnam_init()
// (3933-3961) leaves it.
//
// C's `bp` and `origbp` are two pointers into one buffer, and the chain both
// advances `bp` past consumed text and writes '\0' into the buffer to truncate
// it.  This port keeps `bp` as the string `bp` points at and `consumed` as the
// text between `origbp` and `bp`, so `consumed + bp` is what C's `origbp`
// reads and `consumed.length` is C's `bp - origbp`.
export function readobjnam_init(bp, state) {
    return {
        otmp: null,
        cnt: 0, spe: 0, spesgn: 0, typ: 0,
        very: 0, rechrg: 0, blessed: 0, uncursed: 0, iscursed: 0,
        ispoisoned: 0, isgreased: 0, eroded: 0, eroded2: 0,
        erodeproof: 0, halfeaten: 0, islit: 0, unlabeled: 0,
        ishistoric: 0, isdiluted: 0, /* statues, potions */
        /* box/chest and wizard mode door */
        trapped: 0, locked: 0, unlocked: 0, broken: 0,
        open: 0, closed: 0, doorless: 0, /* wizard mode door */
        looted: 0, /* wizard mode fountain/sink/throne/tree and grave */
        real: 0, fake: 0, /* Amulet */
        tvariety: RANDOM_TIN,
        mgend: -1, /* not specified, aka random */
        mntmp: NON_PM,
        contents: TIN_UNDEFINED,
        oclass: 0,
        actualn: null, dn: null, un: null,
        // Not fields of C's struct.  C's d->name, d->un and d->dn point into
        // the wish buffer after readobjnam_postparse1() cuts it at " named ",
        // " called " and " labeled "; these are their distances from origbp.
        // readobjnam_postparse2() writes the canonical glass name over the
        // buffer, and tailsAfterCopy() uses them to read what C then reads.
        nameAt: -1, unAt: -1, dnAt: -1,
        wetness: 0,
        gsize: 0,
        zombify: false,
        bp, consumed: '',
        name: null,
        // Not a field of C's struct.  C's d->name is a pointer, and the
        // typfnd: tail at objnam.c:5361 asks which string it points at: the
        // wish buffer, where readobjnam_postparse1() leaves the text after
        // " named ", or an artilist[] entry's own name, where
        // artifact_name() leaves the artifact the player spelled.  Two equal
        // JavaScript strings cannot answer that, so the provenance is carried
        // beside the name.  Every assignment to d.name sets this too.
        nameIsArtiName: false,
        ftype: state?.context?.current_fruit ?? 0,
        globbuf: '',
        // origbp(d) once bp points at globbuf; null while it points into the
        // caller's line.
        globSwapBuffer: null,
        fruitbuf: '',
    };
}

// C's `atoi(p)` followed by `while (digit(*p)) p++`.  atoi() skips leading
// whitespace and accepts a sign, while the digit loop that follows advances
// only over digits, so it stops where atoi() started when the number carried
// either.  Answering both keeps that quirk visible.  The value is hacklib.js
// atoi()'s, so a count past 2^31 keeps C's low 32 bits.
export function scanCount(str, from) {
    const value = atoi(str.slice(from));
    let end = from;
    // Indexing past the end answers undefined, and every comparison against it
    // is false, so this stops where C's digit loop stops at the '\0'.
    while (str[end] >= '0' && str[end] <= '9') end++;
    return { value, end };
}

// C ref: objnam.c readobjnam_parse_charges() (4178-4237).  Consumes a
// parenthesised "(n)", "(n:m)" or "(lit)" suffix from the end of d.bp and then
// clamps spe and rechrg.  C splices the text after the ')' back onto the
// truncated buffer; this rebuilds the same string.
export function readobjnam_parse_charges(d) {
    const at = d.bp.length > 1 ? d.bp.lastIndexOf('(') : -1;
    if (at >= 0) {
        let keeptrailingchars = true;
        /* drop the space before '(' along with the parenthesised text */
        const head = d.bp.slice(0, at > 0 && d.bp[at - 1] === ' ' ? at - 1 : at);
        let p = at + 1; /* advance past '(' */
        if (strncmpiIsPrefix(d.bp.slice(p), 'lit)')) {
            d.islit = 1;
            p += 4 - 1; /* point at ')' */
        } else {
            const charges = scanCount(d.bp, p);
            d.spe = charges.value;
            p = charges.end;
            if (d.bp[p] === ':') {
                p++;
                d.rechrg = d.spe;
                const recharges = scanCount(d.bp, p);
                d.spe = recharges.value;
                p = recharges.end;
            }
            if (d.bp[p] !== ')') {
                d.spe = 0;
                d.rechrg = 0;
                /* mis-matched parentheses; rest of string will be ignored
                 * [probably we should restore everything back to '('
                 * instead since it might be part of "named ..."]
                 */
                keeptrailingchars = false;
            } else {
                d.spesgn = 1;
            }
        }
        d.bp = keeptrailingchars ? head + d.bp.slice(p + 1) : head;
    }
    /*
     * otmp->spe is type schar, so we don't want spe to be any bigger or
     * smaller.  Also, spe should always be positive --some cheaters may
     * try to confuse atoi().
     */
    if (d.spe < 0) {
        d.spesgn = -1; /* cheaters get what they deserve */
        d.spe = Math.abs(d.spe);
    }
    /* cap on obj->spe is independent of (and less than) SCHAR_LIM */
    if (d.spe > SPE_LIM)
        d.spe = SPE_LIM; /* slime mold uses d.ftype, so not affected */
    if (d.rechrg < 0 || d.rechrg > 7)
        d.rechrg = 7; /* recharge_limit */
    return d;
}

// C ref: objnam.c rnd_otyp_by_namedesc() (3454-3529).  Answers the objects[]
// entry a typed name selects, or STRANGE_OBJECT for none.  `xtra_prob` is
// added to each candidate's generation chance, and a nonzero one lets a type
// that is never generated randomly be chosen at all.
//
// The rn2() at 3522 fires even when exactly one type matched, because the loop
// after it never runs for n == 1; omitting it desynchronizes the stream.
export function rnd_otyp_by_namedesc(name, oclass, xtra_prob, env = {}) {
    const { state } = wishEnv(env);
    const random = wishRandom(env);
    const objects = state.objects;
    const validobjs = [];
    let maxprob = 0;

    if (!name)
        return STRANGE_OBJECT;

    /* only skip "foo of" for "foo of bar" if target doesn't contain " of " */
    const check_of = strstri(name, ' of ') < 0;
    const minglob = GLOB_OF_GRAY_OOZE;
    const maxglob = GLOB_OF_BLACK_PUDDING;

    let lo;
    let hi;
    if (oclass) {
        const bases = state.svb?.bases;
        if (!Array.isArray(bases))
            throw new Error('rnd_otyp_by_namedesc requires init_objects()');
        lo = bases[oclass];
        hi = bases[oclass + 1] - 1;
    } else {
        lo = MAXOCLASSES; /* STRANGE_OBJECT + 1; */
        // phase2/extensions/API.md, "Never random, never genocided, no
        // bones": with no class word the search runs to the end of the
        // table, so a wish names a module object type (numbered after the
        // native table) by its name. C stops at NUM_OBJECTS - 1.
        hi = objects.length - 1;
    }
    /* FIXME:
     * When this spans classes (the !oclass case), the item
     * probabilities are not very useful because they don't take
     * the class generation probability into account.
     */
    for (let i = lo; i <= hi; ++i) {
        /* don't match extra descriptions (w/o real name) */
        let zn = OBJ_NAME(objects[i], state);
        if (zn == null) continue;
        let of;
        if (wishymatch(name, zn, true) /* objects[] name */
            /* let "<bar>" match "<foo> of <bar>" ... with a few exceptions */
            || (check_of
                && i !== BELL_OF_OPENING
                && (i < minglob || i > maxglob)
                && (of = strstri(zn, ' of ')) >= 0
                && wishymatch(name, zn.slice(of + 4), false)) /* partial name */
            || ((zn = OBJ_DESCR(objects[i], state)) != null
                && wishymatch(name, zn, false)) /* objects[] description */
            /* "cloth" should match "piece of cloth" */
            || (zn != null && check_of && (of = strstri(zn, ' of ')) >= 0
                && wishymatch(name, zn.slice(of + 4), false))
            || ((zn = objects[i].oc_uname ?? null) != null
                && wishymatch(name, zn, false)) /* user-called name */
        ) {
            validobjs.push(i);
            maxprob += objects[i].oc_prob + xtra_prob;
        }
    }

    if (validobjs.length > 0 && maxprob) {
        let prob = random.rn2(maxprob);
        let i = 0;
        for (; i < validobjs.length - 1; i++)
            if ((prob -= objects[validobjs[i]].oc_prob + xtra_prob) < 0)
                break;
        return validobjs[i];
    }
    return STRANGE_OBJECT;
}

// C ref: objnam.c rnd_otyp_by_wpnskill() (3432-3459). The helper scans the
// weapon-class slice in svb.bases order, draws once over matching skills, and
// returns that ordinal match. C falls back to STRANGE_OBJECT without a draw
// when the skill has no matching weapon.
export function rnd_otyp_by_wpnskill(skill, env = {}) {
    const { state } = wishEnv(env);
    const random = wishRandom(env);
    const objects = state.objects;
    const bases = state.svb?.bases;
    if (!Array.isArray(bases))
        throw new Error('rnd_otyp_by_wpnskill requires init_objects()');

    let count = 0;
    let otyp = STRANGE_OBJECT;
    for (let i = bases[WEAPON_CLASS]; i < NUM_OBJECTS
         && objects[i].oc_class === WEAPON_CLASS; i++) {
        if (objects[i].oc_skill === skill) {
            count++;
            otyp = i;
        }
    }
    if (count > 0) {
        let n = random.rn2(count);
        for (let i = bases[WEAPON_CLASS]; i < NUM_OBJECTS
             && objects[i].oc_class === WEAPON_CLASS; i++) {
            if (objects[i].oc_skill === skill && --n < 0)
                return i;
        }
    }
    return otyp;
}

// C ref: objnam.c shiny_obj() (3531-3535).  This deliberately delegates to
// the complete weighted name/description selector so object shuffling and
// zero-probability handling stay identical to wishes.
export function shiny_obj(oclass, env = {}) {
    return rnd_otyp_by_namedesc('shiny', oclass, 0, env);
}

// C ref: objnam.c readobjnam_preparse() (3965-4175).  Consumes a count and
// every leading qualifier, answering 1 when the line held nothing but
// qualifiers and 0 when anything else remains.
//
// The corpse/statue/figurine gender phrase saves its prefix while parsing the
// monster name, then restores the buffer position with the gender word
// removed, matching C's strsubst() on the shared wish buffer.
export function readobjnam_preparse(d, state, randomSource = null) {
    let res = 1;
    let saveBp = null;
    const random = randomSource ?? coreRandom;

    for (;;) {
        let l;

        if (!d.bp) break;
        res = 0;

        if ((l = matchPrefix(d.bp, 'an ', 'a '))) {
            d.cnt = 1;
        } else if ((l = matchPrefix(d.bp, 'the '))) {
            /* just increment `bp' by `l' below */
        } else if (!d.cnt && digit(d.bp[0]) && d.bp !== '0') {
            const count = scanCount(d.bp, 0);
            d.cnt = count.value;
            advance(d, count.end);
            advance(d, leadingSpaces(d.bp));
            l = 0;
        } else if (d.bp[0] === '+' || d.bp[0] === '-') {
            d.spesgn = d.bp[0] === '+' ? 1 : -1;
            advance(d, 1);
            const enchantment = scanCount(d.bp, 0);
            d.spe = enchantment.value;
            advance(d, enchantment.end);
            advance(d, leadingSpaces(d.bp));
            l = 0;
        } else if ((l = matchPrefix(d.bp, 'blessed ', 'holy '))) {
            d.blessed = 1;
            d.uncursed = d.iscursed = 0;
        } else if ((l = matchPrefix(d.bp, 'cursed ', 'unholy '))) {
            d.iscursed = 1;
            d.blessed = d.uncursed = 0;
        } else if ((l = matchPrefix(d.bp, 'uncursed '))) {
            d.uncursed = 1;
            d.blessed = d.iscursed = 0;
        } else if ((l = matchPrefix(d.bp, 'rustproof ', 'erodeproof ',
                                    'corrodeproof ', 'fixed ', 'fireproof ',
                                    'rotproof ', 'tempered ', 'crackproof '))) {
            d.erodeproof = 1;
        } else if ((l = matchPrefix(d.bp, 'lit ', 'burning '))) {
            d.islit = 1;
        } else if ((l = matchPrefix(d.bp, 'unlit ', 'extinguished '))) {
            d.islit = 0;

        /* "wet" and "moist" are only applicable for towels */
        } else if ((l = matchPrefix(d.bp, 'moist ', 'wet '))) {
            // objnam.c:4022-4027 rolls wetness before the later name lookup.
            d.wetness = l === 4 ? 3 + random.rn2(3) : random.rnd(2);

        /* "unlabeled" and "blank" are synonymous */
        } else if ((l = matchPrefix(d.bp, 'unlabeled ', 'unlabelled ',
                                    'blank '))) {
            d.unlabeled = 1;
        } else if ((l = matchPrefix(d.bp, 'poisoned '))) {
            d.ispoisoned = 1;

        /* "trapped" recognized but not honored outside wizard mode */
        } else if ((l = matchPrefix(d.bp, 'trapped '))) {
            d.trapped = 0; /* undo any previous "untrapped" */
            if (state.wizard) d.trapped = 1;
        } else if ((l = matchPrefix(d.bp, 'untrapped '))) {
            d.trapped = 2; /* not trapped */

        /* locked, unlocked, broken: box/chest lock states, also door states;
           open, closed, doorless: additional door states */
        } else if ((l = matchPrefix(d.bp, 'locked '))) {
            d.locked = d.closed = 1;
            d.unlocked = d.broken = d.open = d.doorless = 0;
        } else if ((l = matchPrefix(d.bp, 'unlocked '))) {
            d.unlocked = d.closed = 1;
            d.locked = d.broken = d.open = d.doorless = 0;
        } else if ((l = matchPrefix(d.bp, 'broken '))) {
            d.broken = 1;
            d.locked = d.unlocked = d.open = d.closed = d.doorless = 0;
        } else if ((l = matchPrefix(d.bp, 'open '))) {
            d.open = 1;
            d.closed = d.locked = d.broken = d.doorless = 0;
        } else if ((l = matchPrefix(d.bp, 'closed '))) {
            d.closed = 1;
            d.open = d.locked = d.broken = d.doorless = 0;
        } else if ((l = matchPrefix(d.bp, 'doorless '))) {
            d.doorless = 1;
            d.open = d.closed = d.locked = d.unlocked = d.broken = 0;
        /* looted: fountain/sink/throne/tree; disturbed: grave */
        } else if ((l = matchPrefix(d.bp, 'looted ', 'disturbed '))) {
            d.looted = 1;
        } else if ((l = matchPrefix(d.bp, 'greased '))) {
            d.isgreased = 1;
        } else if ((l = matchPrefix(d.bp, 'zombifying '))) {
            d.zombify = true;
        } else if ((l = matchPrefix(d.bp, 'very '))) {
            /* very rusted very heavy iron ball */
            d.very = 1;
        } else if ((l = matchPrefix(d.bp, 'thoroughly '))) {
            d.very = 2;
        } else if ((l = matchPrefix(d.bp, 'rusty ', 'rusted ', 'burnt ',
                                    'burned ', 'cracked '))) {
            d.eroded = 1 + d.very;
            d.very = 0;
        } else if ((l = matchPrefix(d.bp, 'corroded ', 'rotted '))) {
            d.eroded2 = 1 + d.very;
            d.very = 0;
        } else if ((l = matchPrefix(d.bp, 'partly eaten ',
                                    'partially eaten '))) {
            d.halfeaten = 1;
        } else if ((l = matchPrefix(d.bp, 'historic '))) {
            d.ishistoric = 1;
        } else if ((l = matchPrefix(d.bp, 'diluted '))) {
            d.isdiluted = 1;
        } else if ((l = matchPrefix(d.bp, 'empty '))) {
            d.contents = TIN_EMPTY;
        } else if ((l = matchPrefix(d.bp, 'small '))) { /* glob sizes */
            /* "small" might be part of a monster name rather than a prefix */
            if (!strncmpiIsPrefix(d.bp.slice(l), 'glob')
                && strstri(d.bp.slice(l), ' glob') < 0)
                break;
            d.gsize = 1;
        } else if ((l = matchPrefix(d.bp, 'medium '))) {
            d.gsize = 2;
        } else if ((l = matchPrefix(d.bp, 'large '))) {
            /* "large" might be part of a monster or object name */
            if (!strncmpiIsPrefix(d.bp.slice(l), 'glob')
                && strstri(d.bp.slice(l), ' glob') < 0)
                break;
            /* "very large " had "very " peeled off on previous iteration */
            d.gsize = (d.very !== 1) ? 3 : 4;
        } else if ((l = matchPrefix(d.bp, 'real '))) {
            /* accept "real Amulet of Yendor" with "blessed" or "cursed"
               or useless "erodeproof" before or after "real" ... */
            d.real = 1;
        } else if ((l = matchPrefix(d.bp, 'fake '))) {
            d.fake = 1;
            d.real = 0;
        } else if ((l = matchPrefix(d.bp, 'female '))) {
            d.mgend = FEMALE;
            if (saveBp) {
                d.bp = strsubst(d.bp, 'female ', '');
                saveBp.body = strsubst(saveBp.body, 'female ', '');
                l = 0;
            }
        } else if ((l = matchPrefix(d.bp, 'male '))) {
            d.mgend = MALE;
            if (saveBp) {
                d.bp = strsubst(d.bp, 'male ', '');
                saveBp.body = strsubst(saveBp.body, 'male ', '');
                l = 0;
            }
        } else if ((l = matchPrefix(d.bp, 'neuter '))) {
            d.mgend = NEUTRAL;
            if (saveBp) {
                d.bp = strsubst(d.bp, 'neuter ', '');
                saveBp.body = strsubst(saveBp.body, 'neuter ', '');
                l = 0;
            }
        } else if ((l = matchPrefix(d.bp, 'corpse ', 'statue ', 'figurine '))
                   && strncmpiIsPrefix(d.bp.slice(l), 'of ')) {
            /*
             * Corpse/statue/figurine gender hack:  in order to accept
             * "statue of a female gnome ruler" for gnome queen we need
             * to recognize and skip over "statue of [a ]".
             */
            const articleStart = l + 3;
            let articleLength = 0;
            if (strncmpiIsPrefix(d.bp.slice(articleStart), 'a '))
                articleLength = 2;
            else if (strncmpiIsPrefix(d.bp.slice(articleStart), 'an '))
                articleLength = 3;
            else if (strncmpiIsPrefix(d.bp.slice(articleStart), 'the '))
                articleLength = 4;
            const prefixLength = articleStart + articleLength;
            saveBp = {
                prefix: d.bp.slice(0, prefixLength),
                body: d.bp.slice(prefixLength),
                consumed: d.consumed.slice(),
            };
            l = prefixLength;
        } else {
            break;
        }
        advance(d, l);
    }
    if (saveBp) {
        d.bp = saveBp.prefix + saveBp.body;
        d.consumed = saveBp.consumed;
    }
    return res;
}

// C ref: objnam.c readobjnam_postparse1() (4239-4663).  Every block runs for
// the plainest wish and merely takes no branch.  Answers C's goto code: 0 to
// fall through to readobjnam_postparse2(), 1 for `srch:`, 2 for `typfnd:`, 3
// to return d.otmp, 4 for `any:` and 5 for `wiztrap:`.
export function readobjnam_postparse1(d, env) {
    const normalized = wishEnv(env);
    const { state } = normalized;
    const random = wishRandom(normalized);
    let p;

    /* now we have the actual name, as delivered by xname, say
     *  green potions called whisky
     *  scrolls labeled "QWERTY"
     *  wand of wishing
     *  elven cloak
     */
    if ((p = strstri(d.bp, ' named ')) >= 0) {
        /* note: if 'name' is too long, oname() will truncate it */
        d.name = d.bp.slice(p + 7);
        d.nameAt = d.consumed.length + p + 7;
        d.nameIsArtiName = false; /* C's pointer lands in the wish buffer */
        d.bp = d.bp.slice(0, p);
    }
    if ((p = strstri(d.bp, ' called ')) >= 0) {
        /* note: if 'un' is too long, obj lookup just won't match anything */
        d.un = d.bp.slice(p + 8);
        d.unAt = d.consumed.length + p + 8;
        d.bp = d.bp.slice(0, p);
        /* "helmet called telepathy" is not "helmet" (a specific type)
         * "shield called reflection" is not "shield" (a general type)
         */
        for (const row of o_ranges)
            if (strcmpiEqual(d.bp, row.name)) {
                d.oclass = row.oclass;
                return 1; /*goto srch;*/
            }
    }
    if ((p = strstri(d.bp, ' labeled ')) >= 0) {
        d.dn = d.bp.slice(p + 9);
        d.dnAt = d.consumed.length + p + 9;
        d.bp = d.bp.slice(0, p);
    } else if ((p = strstri(d.bp, ' labelled ')) >= 0) {
        d.dn = d.bp.slice(p + 10);
        d.dnAt = d.consumed.length + p + 10;
        d.bp = d.bp.slice(0, p);
    }
    if ((p = strstri(d.bp, ' of spinach')) >= 0) {
        d.bp = d.bp.slice(0, p);
        d.contents = TIN_SPINACH;
    }
    /* real vs fake is only useful for wizard mode but we'll accept its
       parsing in normal play */
    p = strstri(d.bp, OBJ_DESCR(state.objects[AMULET_OF_YENDOR], state));
    if (p >= 0 && (p === 0 || d.bp[p - 1] === ' ')) {
        /* "Amulet of Yendor" matches two items, name of real Amulet and
           description of fake one; also accept partial specification of the
           full name of the fake, which unlike the prefixes above has to come
           in the right order */
        let s = d.bp;
        if (strncmpiIsPrefix(s, 'cheap ')) {
            d.fake = 1;
            s = s.slice(6);
        }
        if (strncmpiIsPrefix(s, 'plastic ')) {
            d.fake = 1;
            s = s.slice(8);
        }
        if (strncmpiIsPrefix(s, 'imitation ')) {
            d.fake = 1;
            s = s.slice(10);
        }
        /* when 'fake' is True, it overrides 'real' if both were given;
           when it is False, force 'real' whether that was specified or not */
        d.real = d.fake ? 0 : 1;
        d.typ = d.real ? AMULET_OF_YENDOR : FAKE_AMULET_OF_YENDOR;
        return 2; /*goto typfnd;*/
    }

    /*
     * Skip over "pair of ", "pairs of", "set of" and "sets of".
     *
     * We should only double count if the object in question is not
     * referred to as a "pair of".
     */
    if (strncmpiIsPrefix(d.bp, 'pair of ')) {
        advance(d, 8);
        d.cnt *= 2;
    } else if (strncmpiIsPrefix(d.bp, 'pairs of ')) {
        advance(d, 9);
        if (d.cnt > 1) d.cnt *= 2;
    } else if (strncmpiIsPrefix(d.bp, 'set of ')) {
        advance(d, 7);
    } else if (strncmpiIsPrefix(d.bp, 'sets of ')) {
        advance(d, 8);
    }

    /* Intercept pudding globs here; they're a valid wish target,
     * but we need them to not get treated like a corpse.
     * If a count is specified, it magnifies weight rather than quantity.
     */
    /* check for "glob", "<foo> glob", and "glob of <foo>" */
    const globOf = strstri(d.bp, 'glob of ');
    const globsOf = strstri(d.bp, 'globs of ');
    const isGlob = strcmpiEqual(d.bp, 'glob') || endsWithFold(d.bp, ' glob')
        || strcmpiEqual(d.bp, 'globs') || endsWithFold(d.bp, ' globs')
        || globOf >= 0 || globsOf >= 0;
    if (isGlob) {
        let monsterName = d.bp;
        const phrase = globOf >= 0 ? globOf : globsOf;
        if (phrase >= 0) {
            const of = strstri(d.bp.slice(phrase), ' of ');
            monsterName = d.bp.slice(phrase + of + 4);
        }
        d.mntmp = name_to_mon(monsterName, { state });
        /* if we didn't recognize monster type, pick a valid one at random */
        if (d.mntmp === NON_PM)
            d.mntmp = random.rn1(
                PM_BLACK_PUDDING - PM_GRAY_OOZE, PM_GRAY_OOZE,
            );
        /* normally makesingular() would do this, but the canonical form is
           already singular here */
        if (d.cnt < 2 && strstri(d.bp, 'globs') >= 0)
            d.cnt = 2;
        /* name_to_mon() accepts variants such as "grey ooze"; use the
           canonical monster spelling for the object lookup */
        d.globbuf = `glob of ${state.mons[d.mntmp].pmnames[NEUTRAL]}`;
        d.globSwapBuffer = origbp(d);
        d.bp = d.globbuf;
        d.mntmp = NON_PM; /* not useful for "glob of <foo>" lookup */
        d.oclass = FOOD_CLASS;
        d.actualn = d.bp;
        d.dn = null; d.dnAt = -1;
        return 1; /*goto srch;*/
    } else {
        /*
         * Find corpse type using "of" (figurine of an orc, tin of orc meat).
         * Don't check if it's a wand or spellbook, and don't match "ogre" or
         * "giant" inside "gauntlets of ogre power" and its alternates.
         */
        if (strstri(d.bp, 'wand ') < 0 && strstri(d.bp, 'spellbook ') < 0
            && strstri(d.bp, 'gauntlets ') < 0 && strstri(d.bp, 'gloves ') < 0
            && strstri(d.bp, 'finger ') < 0) {
            if ((p = strstri(d.bp, 'tin of ')) >= 0) {
                if (strcmpiEqual(d.bp.slice(p + 7), 'spinach')) {
                    d.contents = TIN_SPINACH;
                    d.mntmp = NON_PM;
                } else {
                    const tinv = { value: -1 };
                    d.tmp = tin_variety_txt(d.bp.slice(p + 7), tinv);
                    d.tinv = tinv.value;
                    d.tvariety = d.tinv;
                    const found = name_to_monplus(
                        d.bp.slice(p + 7 + d.tmp),
                        { state, gender: d.mgend },
                    );
                    d.mntmp = found.mnum;
                    d.mgend = found.gender;
                }
                d.typ = TIN;
                return 2; /*goto typfnd;*/
            } else if ((p = strstri(d.bp, ' of ')) >= 0) {
                const found = name_to_monplus(d.bp.slice(p + 4),
                                              { state, gender: d.mgend });
                d.mntmp = found.mnum;
                d.mgend = found.gender;
                if (d.mntmp >= LOW_PM)
                    d.bp = d.bp.slice(0, p);
            }
        }
    }
    /* Find corpse type w/o "of" (red dragon scale mail, yeti corpse) */
    if (!strncmpiIsPrefix(d.bp, 'samurai sword') /* not the "samurai" monster */
        && !strncmpiIsPrefix(d.bp, 'wizard lock') /* not the "wizard" monster */
        && !strncmpiIsPrefix(d.bp, 'death wand') /* 'of inversion', not Rider */
        && !strncmpiIsPrefix(d.bp, 'master key') /* not the "master" rank */
        && !strncmpiIsPrefix(d.bp, 'ninja-to') /* not the "ninja" rank */
        && !strncmpiIsPrefix(d.bp, 'magenta')) { /* not the "mage" rank */
        if (d.mntmp < LOW_PM && d.bp.length > 2) {
            const found = name_to_monplus(d.bp, { state, gender: d.mgend });
            d.mntmp = found.mnum;
            d.mgend = found.gender;
            if (d.mntmp >= LOW_PM) {
                const obp = d.bp;
                const obpConsumed = d.consumed;

                /* 'rest' is a pointer past the matching portion; if that was
                   an alternate name or a rank title rather than the canonical
                   monster name we wouldn't otherwise know how much to skip */
                if (typeof found.remainder !== 'string')
                    throw new Error('name_to_monplus matched with no remainder');
                advance(d, d.bp.length - found.remainder.length);

                if (d.bp[0] === ' ') {
                    advance(d, 1);
                } else if (strncmpiIsPrefix(d.bp, 's ')
                           || (d.consumed.length > 0
                               && strncmpiIsPrefix(
                                   `${d.consumed.at(-1)}${d.bp}`, "s' "))) {
                    advance(d, 2);
                } else if (strncmpiIsPrefix(d.bp, 'es ')
                           || strncmpiIsPrefix(d.bp, "'s ")) {
                    advance(d, 3);
                } else if (!d.bp && !d.actualn && !d.dn && !d.un && !d.oclass) {
                    /* no referent; they don't really mean a monster type */
                    d.bp = obp;
                    d.consumed = obpConsumed;
                    d.mntmp = NON_PM;
                }
            }
        }
    }

    /* first change to singular if necessary */
    if (d.bp
        /* we want "tricks" to match "bag of tricks" but that wouldn't work
           if it gets singularized to "trick" */
        && !strcmpiEqual(d.bp, 'tricks')
        /* an odd potential wish; fail rather than get a false match with
           "cloth" because it might yield a "cloth spellbook" */
        && !strcmpiEqual(d.bp, 'clothes')) {
        const sng = makesingular(d.bp);

        if (d.bp !== sng) {
            if (d.cnt === 1) d.cnt = 2;
            d.bp = sng;
        }
    }

    /* Alternate spellings (pick-ax, silver sabre, &c) */
    for (const as of spellings) {
        if (wishymatch(d.bp, as.sp, true)) {
            d.typ = as.ob;
            return 2; /*goto typfnd;*/
        }
    }
    /* can't use spellings list for this one due to shuffling */
    if (strncmpiIsPrefix(d.bp, 'grey spell'))
        d.bp = `${d.bp.slice(0, 2)}a${d.bp.slice(3)}`;

    if ((p = strstri(d.bp, 'armour')) >= 0) {
        /* skip past "armo", then copy remainder beyond "u" */
        d.bp = d.bp.slice(0, p + 4) + d.bp.slice(p + 5);
    }

    /* dragon scales - assumes order of dragons */
    if (strcmpiEqual(d.bp, 'scales')
        && d.mntmp >= PM_GRAY_DRAGON && d.mntmp <= PM_YELLOW_DRAGON) {
        d.typ = GRAY_DRAGON_SCALES + d.mntmp - PM_GRAY_DRAGON;
        d.mntmp = NON_PM; /* no monster */
        return 2; /*goto typfnd;*/
    }

    d.p = d.bp.length; /* C's d->p = eos(d->bp) */
    if (endsWithFold(d.bp, 'holy water')) {
        /* neither "holy water" nor "unholy water" is an actual potion type,
           and adjective parsing stops at "potion of ..." */
        if (endsWithFold(d.bp, 'unholy water')) {
            d.iscursed = 1;
            d.blessed = d.uncursed = 0; /* unholy water */
        } else {
            d.blessed = 1;
            d.iscursed = d.uncursed = 0; /* holy water */
        }
        d.typ = POT_WATER;
        return 2; /*goto typfnd;*/
    }
    /* accept "paperback" or "paperback book", reject "paperback spellbook" */
    if (strncmpiIsPrefix(d.bp, 'paperback')) {
        const dbp = d.bp.slice(9); /* just past "paperback" */

        if (!dbp || strncmpiIsPrefix(dbp, ' book')) {
            d.typ = SPE_NOVEL;
            return 2; /*goto typfnd;*/
        }
        d.otmp = null;
        return 3;
    }
    if (d.unlabeled && endsWithFold(d.bp, 'scroll')) {
        d.typ = SCR_BLANK_PAPER;
        return 2; /*goto typfnd;*/
    }
    if (d.unlabeled && endsWithFold(d.bp, 'spellbook')) {
        d.typ = SPE_BLANK_PAPER;
        return 2; /*goto typfnd;*/
    }
    /* specific food rather than color of gem/potion/spellbook[/scales] */
    if (endsWithFold(d.bp, 'orange') && d.mntmp === NON_PM) {
        d.typ = ORANGE;
        return 2; /*goto typfnd;*/
    }
    if (endsWithFold(d.bp, 'gold piece') || endsWithFold(d.bp, 'zorkmid')
        || strcmpiEqual(d.bp, 'gold') || strcmpiEqual(d.bp, 'money')
        || strcmpiEqual(d.bp, 'coin') || d.bp[0] === GOLD_SYM) {
        if (d.cnt > 5000 && !state.wizard)
            d.cnt = 5000;
        else if (d.cnt < 1)
            d.cnt = 1;
        d.otmp = mksobj(GOLD_PIECE, false, false, normalized);
        d.otmp.quan = d.cnt;
        d.otmp.owt = weight(d.otmp, normalized);
        state.disp ??= {};
        state.disp.botl = true;
        return 3; /*return otmp;*/
    }

    /* check for single character object class code ("/" for wand, &c) */
    if (d.bp.length === 1) {
        const objectClass = def_char_to_objclass(d.bp[0]);
        if (objectClass < MAXOCLASSES && objectClass > ILLOBJ_CLASS
            && (objectClass !== VENOM_CLASS || state.wizard)) {
            d.oclass = objectClass;
            return 4; /*goto any;*/
        }
    }

    /* Search for class names: XXXXX potion, scroll of XXXXX.
       Avoid false hits on, e.g., rings for "ring mail". */
    if (!strncmpiIsPrefix(d.bp, 'enchant ')
        && !strncmpiIsPrefix(d.bp, 'destroy ')
        && !strncmpiIsPrefix(d.bp, 'detect food')
        && !strncmpiIsPrefix(d.bp, 'food detection')
        && !strncmpiIsPrefix(d.bp, 'ring mail')
        && !strncmpiIsPrefix(d.bp, 'studded leather armor')
        && !strncmpiIsPrefix(d.bp, 'leather armor')
        && !strncmpiIsPrefix(d.bp, 'tooled horn')
        && !strncmpiIsPrefix(d.bp, 'food ration')
        && !strncmpiIsPrefix(d.bp, 'meat ring')) {
        for (let i = 0; i < wrpsym.length; i++) {
            const j = wrp[i].length;

            /* check for "<class> [ of ] something" */
            if (strncmpiIsPrefix(d.bp, wrp[i])) {
                d.oclass = wrpsym[i];
                if (d.oclass !== AMULET_CLASS) {
                    advance(d, j);
                    if (strncmpiIsPrefix(d.bp, ' of '))
                        d.actualn = d.bp.slice(4);
                    /* else if(*bp) ?? */
                } else {
                    d.actualn = d.bp;
                }
                return 1; /*goto srch;*/
            }
            /* check for "something <class>" */
            if (endsWithFold(d.bp, wrp[i])) {
                d.oclass = wrpsym[i];
                /* for "foo amulet", leave the class name so that wishymatch()
                   can do "of inversion" to try matching "amulet of foo" */
                if (d.oclass !== AMULET_CLASS) {
                    d.p -= j;
                    let cut = d.p;
                    if (cut > 0 && d.bp[cut - 1] === ' ') cut -= 1;
                    d.bp = d.bp.slice(0, cut);
                } else {
                    /* amulet without "of"; convoluted wording but better a
                       special case that's handled than one that's missing */
                    if (strncmpiIsPrefix(d.bp, 'versus poison ')) {
                        d.typ = AMULET_VERSUS_POISON;
                        return 2; /*goto typfnd;*/
                    }
                    /* check for "<shape> amulet" without changing d.bp */
                    const length = d.bp.length - j;
                    const shapeLength = length > 0 && d.bp[length - 1] === ' '
                        ? length - 1 : length;
                    const amubuf = d.bp.slice(0, shapeLength)
                        .slice(0, 255);
                    const objectType = rnd_otyp_by_namedesc(
                        amubuf, AMULET_CLASS, 0, normalized,
                    );
                    if (objectType !== STRANGE_OBJECT) {
                        d.typ = objectType;
                        return 2; /*goto typfnd;*/
                    }
                }
                d.actualn = d.dn = d.bp;
                return 1; /*goto srch;*/
            }
        }
    }

    /* Wishing in wizard mode can create traps and furniture.
     * Part I:  distinguish between trap and object for the two types of traps
     * which have corresponding objects:  bear trap and land mine.
     */
    if (state.wizard && (strncmpiIsPrefix(d.bp, 'bear')
                         || strncmpiIsPrefix(d.bp, 'land'))) {
        const beartrap = lowc(d.bp[0]) === 'b';
        let zp = d.bp.slice(4); /* skip "bear"/"land" */

        if (zp[0] === ' ') zp = zp.slice(1); /* embedded space is optional */
        if (strncmpiIsPrefix(zp, beartrap ? 'trap' : 'mine')) {
            zp = zp.slice(4);
            if (d.trapped === 2 || strcmpiEqual(zp, ' object')) {
                /* "untrapped <foo>" or "<foo> object" */
                d.typ = beartrap ? BEARTRAP : LAND_MINE;
                return 2; /*goto typfnd;*/
            } else if (d.trapped === 1 || zp !== '') {
                // objnam.c:4653-4658 goes to wiztrap:, where wizterrainwish()
                // builds a trap rather than an object.
                d.bp = trapname(beartrap ? BEAR_TRAP : LANDMINE, true, state);
                return 5; /*goto wiztrap;*/
            }
            /* [no prefix or suffix; we're going to end up matching
               the object name and getting a disarmed trap object] */
        }
    }

    return 0;
}

// C's Strcpy(d->bp, tbuf) at objnam.c:4715 writes the canonical glass name
// and its '\0' into the wish buffer at bp.  The name is longer than the text
// it replaces unless the player typed "worthless piece of", so the copy runs
// past the old end of bp into the " named ", " called " and " labeled " tails
// that readobjnam_postparse1() cut off.  A pointer the copy reaches then
// reads the rest of the canonical name: "shiny white glass called x" leaves
// d->un reading "white glass", which is what grants the gem.  d.bp already
// holds the copied name when this runs.
function tailsAfterCopy(d) {
    const start = d.consumed.length;
    for (const [field, at] of [['name', 'nameAt'], ['un', 'unAt'], ['dn', 'dnAt']]) {
        const offset = d[at] - start;
        if (d[at] >= 0 && offset >= 0 && offset <= d.bp.length)
            d[field] = d.bp.slice(offset);
    }
}

// C ref: objnam.c readobjnam_postparse2() (4665-4724).
export function readobjnam_postparse2(d, env) {
    const { state } = wishEnv(env);
    /* "grey stone" check must be before general "stone" */
    for (const row of o_ranges)
        if (strcmpiEqual(d.bp, row.name)) {
            d.typ = rnd_class(row.f_o_range, row.l_o_range, env);
            return 2; /*goto typfnd;*/
        }

    if (endsWithFold(d.bp, ' stone') || endsWithFold(d.bp, ' gem')) {
        d.bp = d.bp.slice(0,
                          d.p - (strcmpiEqual(d.bp.slice(d.p - 4), ' gem')
                                 ? 4 : 6));
        d.oclass = GEM_CLASS;
        d.dn = d.actualn = d.bp;
        return 1; /*goto srch;*/
    } else if (strcmpiEqual(d.bp, 'looking glass')) {
        /* avoid false hit on "* glass" */
    } else if (endsWithFold(d.bp, ' glass') || strcmpiEqual(d.bp, 'glass')) {
        let s = d.bp;

        // objnam.c:4689-4693. `broken` can have been stripped as a prefix,
        // while the substring check catches it when it is part of the name.
        if (d.broken || strstri(s, 'broken') >= 0) {
            d.otmp = null;
            return 3; /* return otmp */
        }
        if (strncmpiIsPrefix(s, 'worthless ')) s = s.slice(10);
        if (strncmpiIsPrefix(s, 'piece of ')) s = s.slice(9);
        if (strncmpiIsPrefix(s, 'colored ')) s = s.slice(8);
        else if (strncmpiIsPrefix(s, 'coloured ')) s = s.slice(9);
        if (strcmpiEqual(s, 'glass')) {
            d.typ = FIRST_GLASS_GEM + wishRandom(env).rn2(NUM_GLASS_GEMS);
            if (state.objects[d.typ].oc_class === GEM_CLASS)
                return 2; /*goto typfnd;*/
            d.typ = 0;
        } else { /* try to construct canonical form */
            d.bp = `worthless piece of ${s}`;
            tailsAfterCopy(d);
        }
    }

    d.actualn = d.bp;
    if (!d.dn)
        d.dn = d.actualn; /* ex. "skull cap" */

    return 0;
}

// C ref: objnam.c readobjnam_postparse3() (4726-4899).
export function readobjnam_postparse3(d, env) {
    const { state } = env;

    /* check real names of gems first */
    if (!d.oclass && d.actualn) {
        for (let i = state.svb.bases[GEM_CLASS]; i <= LAST_REAL_GEM; i++) {
            const zn = OBJ_NAME(state.objects[i], state);

            if (zn != null && strcmpiEqual(d.actualn, zn)) {
                d.typ = i;
                return 2; /*goto typfnd;*/
            }
        }
        /* "tin of foo" would be caught above, but plain "tin" has
           a random chance of yielding "tin wand" unless we do this */
        if (strcmpiEqual(d.actualn, 'tin')) {
            d.typ = TIN;
            return 2; /*goto typfnd;*/
        }
    }

    // C compares d->dn and d->origbp with d->actualn by pointer, because all
    // three point into the one wish buffer; this port holds them as separate
    // strings and compares text.  The general argument, which does not rest on
    // any one example: a lookup the port skips repeats one d.actualn just made
    // with the same string and the same oclass, and rnd_otyp_by_namedesc()
    // answers STRANGE_OBJECT without drawing when nothing matches, so the
    // repeat cannot match, cannot draw and cannot be seen.
    //
    // Both directions of the deviation are safe for that reason, and both
    // occur.  Distinct pointers can carry equal text, where C makes a lookup
    // the port skips: "cap labeled cap" leaves dn and actualn reading the
    // same.  A leading class word does not produce that case, because
    // readobjnam_postparse1()'s prefix arm consumes it, returns 1 and leaves
    // d.actualn null, so postparse2's tail never equalises the two.  In the
    // other direction the ARMOR_CLASS arm below appends " mail" to d.bp while
    // d.dn keeps the pre-append snapshot, so on the retry the port's dn and
    // actualn compare unequal where C's pointers compare equal, and the port
    // runs a lookup C skips -- with the same string pass one already passed
    // and the same answer.
    if (((d.typ = rnd_otyp_by_namedesc(d.actualn, d.oclass, 1, env))
         !== STRANGE_OBJECT)
        || (d.dn !== d.actualn
            && ((d.typ = rnd_otyp_by_namedesc(d.dn, d.oclass, 1, env))
                !== STRANGE_OBJECT))
        || ((d.typ = rnd_otyp_by_namedesc(d.un, d.oclass, 1, env))
            !== STRANGE_OBJECT)
        || (origbp(d) !== d.actualn
            && ((d.typ = rnd_otyp_by_namedesc(origbp(d), d.oclass, 1, env))
                !== STRANGE_OBJECT)))
        return 2; /*goto typfnd;*/
    d.typ = 0;

    if (d.actualn) {
        for (const j of JAPANESE_ITEMS) {
            if (strcmpiEqual(d.actualn, j.name)) {
                d.typ = j.otyp;
                return 2; /*goto typfnd;*/
            }
        }
    }
    /* if we've stripped off "armor" and failed to match anything
       in objects[], append "mail" and try again to catch misnamed
       requests like "plate armor" and "yellow dragon scale armor" */
    if (d.oclass === ARMOR_CLASS && strstri(d.bp, 'mail') < 0) {
        /* modifying bp's string is ok; we're about to resort
           to random armor if this also fails to match anything */
        d.bp += ' mail';
        return 6; /*goto retry;*/
    }
    if (strcmpiEqual(d.bp, 'spinach')) {
        d.contents = TIN_SPINACH;
        d.typ = TIN;
        return 2; /*goto typfnd;*/
    }
    /* Fruits must not mess up the ability to wish for real objects (since
     * you can leave a fruit in a bones file and it will be added to
     * another person's game), so they must be checked for last, after
     * stripping all the possible prefixes and seeing if there's a real
     * name in there.  So we have to save the full original name.  However,
     * it's still possible to do things like "uncursed burnt Alaska",
     * or worse yet, "2 burned 5 course meals", so we need to loop to
     * strip off the prefixes again, this time stripping only the ones
     * possible on food.
     */
    /* Note: not strcmpi.  2 fruits, one capital, one not, are possible.
       Also not strncmp.  We used to ignore trailing text with it, but
       that resulted in "grapefruit" matching "grape" if the latter came
       earlier than the former in the fruit list. */
    {
        let blessedf = 0, iscursedf = 0, uncursedf = 0, halfeatenf = 0;
        let cntf = 0;

        let fp = d.fruitbuf;
        for (;;) {
            let l;
            // C's `!fp || !*fp`; an empty JavaScript string is falsy too.
            if (!fp) break;
            if (strncmpiIsPrefix(fp, 'an ')) {
                l = 3;
                cntf = 1;
            } else if (strncmpiIsPrefix(fp, 'a ')) {
                l = 2;
                cntf = 1;
            } else if (!cntf && digit(fp[0])) {
                const scan = scanCount(fp, 0);
                cntf = scan.value;
                let at = scan.end;
                while (fp[at] === ' ') at++;
                fp = fp.slice(at);
                l = 0;
            } else if (strncmpiIsPrefix(fp, 'blessed ')) {
                l = 8;
                blessedf = 1;
            } else if (strncmpiIsPrefix(fp, 'cursed ')) {
                l = 7;
                iscursedf = 1;
            } else if (strncmpiIsPrefix(fp, 'uncursed ')) {
                l = 9;
                uncursedf = 1;
            } else if (strncmpiIsPrefix(fp, 'partly eaten ')) {
                l = 13;
                halfeatenf = 1;
            } else if (strncmpiIsPrefix(fp, 'partially eaten ')) {
                l = 16;
                halfeatenf = 1;
            } else {
                break;
            }
            fp = fp.slice(l);
        }

        for (let f = state.gf?.ffruit ?? null; f; f = f.nextf) {
            /* match type: 0=none, 1=exact, 2=singular, 3=plural */
            let ftyp = 0;

            if (fp === f.fname) ftyp = 1;
            else if (fp === makesingular(f.fname)) ftyp = 2;
            else if (fp === makeplural(f.fname)) ftyp = 3;
            if (ftyp) {
                d.typ = SLIME_MOLD;
                d.blessed = blessedf;
                d.iscursed = iscursedf;
                d.uncursed = uncursedf;
                d.halfeaten = halfeatenf;
                /* adjust count if user explicitly asked for
                   singular amount (can't happen unless fruit
                   has been given an already pluralized name)
                   or for plural amount */
                if (ftyp === 2 && !cntf) cntf = 1;
                else if (ftyp === 3 && !cntf) cntf = 2;
                d.cnt = cntf;
                d.ftype = f.fid;
                return 2; /*goto typfnd;*/
            }
        }
    }

    if (!d.oclass && d.actualn) {
        const objtyp = {};

        /* Perhaps it's an artifact specified by name, not type */
        d.name = artifact_name(d.actualn, objtyp, true, state);
        // C's d->name now points at the artilist[] entry's own name rather
        // than into the wish buffer, and readobjnam()'s typfnd: tail reads
        // that difference; see the note on d.nameIsArtiName.  A miss clears
        // both, exactly as C's assignment of a null pointer does.
        d.nameIsArtiName = d.name != null;
        if (d.name) {
            d.typ = objtyp.otyp;
            return 2; /*goto typfnd;*/
        }
    }

    /* got a class, but not specific type;
       check alternate spellings of items with matching classes */
    if (d.oclass && !d.typ) {
        for (const as of spellings) {
            if (state.objects[as.ob].oc_class === d.oclass
                && wishymatch(d.bp, as.sp, true)) {
                d.typ = as.ob;
                return 2; /*goto typfnd;*/
            }
        }
    }

    return 0;
}

// C ref: objnam.c readobjnam() (4909-5400).  `no_wish` is the caller's
// sentinel object, answered for "nothing", "nil" and "none"; C compares its
// address, so identity is what matters here too.  C edits the caller's line
// in place; a caller that reads it afterwards, as files.c
// proc_wizkit_line() does, passes env.buffer and calls its text().
export function readobjnam(bp, no_wish, env = {}) {
    const normalized = wishEnv(env);
    const { state } = normalized;
    const random = wishRandom(normalized);
    const d = readobjnam_init(bp, state);
    if (env.buffer) env.buffer.text = () => origbp(d);

    let label = 'any';
    if (bp != null) {
        /* first, remove extra whitespace they may have typed */
        d.bp = mungspaces(bp);
        /* allow wishing for "nothing" to preserve wishless conduct...
           [now requires "wand of nothing" if that's what was really wanted] */
        if (strcmpiEqual(d.bp, 'nothing') || strcmpiEqual(d.bp, 'nil')
            || strcmpiEqual(d.bp, 'none'))
            return no_wish;
        /* save the [nearly] unmodified choice string */
        d.fruitbuf = d.bp;

        // C reaches the tail through two labels and they behave differently,
        // so which one the parse jumped to has to survive the jump. `goto
        // typfnd` steps over `any:`; `goto any` runs it.
        // objnam.c:4924-4925. An empty line goes straight to `any:`, past the
        // count default, charge parse, and whole lookup chain.
        if (!readobjnam_preparse(d, state, random))
            label = readobjnam_lookup(d, normalized);
    }

    if (label === 'wiztrap') {
        if (state.wizard && !state.program_state?.wizkit_wishing
            && !d.oclass) {
            // objnam.c:4976-4980 offers the unmatched line to the terrain
            // wish parser before the polearm/hammer fallback and null return.
            const terrainWish = wizterrainwish(d, normalized);
            if (terrainWish) return terrainWish;
        }
        if (!d.oclass && !d.typ) {
            if (strncmpiIsPrefix(d.bp, 'polearm'))
                d.typ = rnd_otyp_by_wpnskill(P_POLEARMS, normalized);
            else if (strncmpiIsPrefix(d.bp, 'hammer'))
                d.typ = rnd_otyp_by_wpnskill(P_HAMMER, normalized);
            else
                return null;
        }
        label = 'typfnd';
    }

    if (label === 'result')
        return d.otmp;

    if (label === 'any') {
        /* any: */
        // objnam.c:4994-4996.  wrpsym[] has 13 entries and C indexes it with
        // `rn2((int) sizeof wrpsym)`, the byte count of a char array.
        if (!d.oclass)
            d.oclass = wrpsym[random.rn2(wrpsym.length)];
    }

    return readobjnam_typfnd(d, normalized);
}

// C ref: the part of objnam.c readobjnam() between the count default at
// 4927-4928 and the `any:` label at 4994, which is everything the parse chain
// drives.  Answers the label C jumps to: 'typfnd' for `goto typfnd`, 'any' for
// falling off the end of readobjnam_postparse3() with a class word set.
function readobjnam_lookup(d, normalized) {
    if (!d.cnt)
        d.cnt = 1; /* will be changed to 2 if makesingular() changes string */

    readobjnam_parse_charges(d);

    let action = readobjnam_postparse1(d, normalized);
    if (action === 3)
        return 'result'; /* return d.otmp */
    if (action === 4)
        return 'any'; /* goto any */
    if (action === 5)
        return 'wiztrap'; /* goto wiztrap */
    for (;;) {
        /* retry: */
        if (action === 0) /* C breaks out of the switch into retry: */
            action = readobjnam_postparse2(d, normalized);
        if (action === 2) return 'typfnd'; /* goto typfnd */
        if (action === 3) return 'result'; /* return d.otmp */
        if (action === 4) return 'any'; /* goto any */
        if (action === 5) return 'wiztrap'; /* goto wiztrap */
        /* srch: */
        if (action === 0 || action === 1) /* 1 is C's goto srch: */
            action = readobjnam_postparse3(d, normalized);
        if (action === 2) return 'typfnd'; /* goto typfnd */
        if (action === 3) return 'result'; /* return d.otmp */
        if (action === 4) return 'any'; /* goto any */
        if (action === 5) return 'wiztrap'; /* goto wiztrap */
        if (action !== 6) break;
        // readobjnam_postparse3()'s ARMOR_CLASS arm has appended " mail" to
        // d.bp and asked for another pass.  C's `goto retry:` re-enters
        // readobjnam_postparse2() unconditionally, which is what a 0 here
        // arranges.  The loop terminates because the arm that returns 6
        // requires d.bp to hold no "mail" and leaves it holding some.
        action = 0;
    }
    if (action === 0 && !d.oclass) {
        // objnam.c:4959-4986 falls through wiztrap: before the later
        // polearm/hammer skills and null return.
        return 'wiztrap';
    }
    if (action === 0) {
        // The same fall-through with a class word set.  wiztrap:'s guard, the
        // "polearm" and "hammer" block and the null return at 4992-4993 all
        // read `!d.oclass`, so C passes every one of them and reaches `any:`,
        // whose own guard reads it too.  What is left is typfnd: with d.typ 0,
        // where objnam.c:5037 grants mkobj(d.oclass, FALSE).
        return 'any';
    }
    if (action !== 2) {
        // Each of C's other codes is refused where its branch is raised: 3
        // returns d.otmp, 4 goes to `any:` and 5 to wiztrap:.  This is the
        // fail-closed backstop.
        throw new Error(`readobjnam returned impossible action ${action}`);
    }
    return 'typfnd';
}

// C ref: objnam.c readobjnam()'s typfnd: tail (4997-5400).
function readobjnam_typfnd(d, normalized) {
    const { state } = normalized;
    const random = wishRandom(normalized);

    /* typfnd: */
    if (d.typ)
        d.oclass = state.objects[d.typ].oc_class;

    const named = d.typ !== 0;
    if (named && !state.wizard) {
        // objnam.c:4999-5023. Debug-only objects become their normal
        // counterparts outside wizard mode; any remaining oc_nowish type
        // returns NULL before mksobj() can draw or mutate state.
        switch (d.typ) {
        case AMULET_OF_YENDOR:
            d.typ = FAKE_AMULET_OF_YENDOR;
            break;
        case CANDELABRUM_OF_INVOCATION:
            d.typ = rnd_class(TALLOW_CANDLE, WAX_CANDLE, normalized);
            break;
        case BELL_OF_OPENING:
            d.typ = BELL;
            break;
        case SPE_BOOK_OF_THE_DEAD:
            d.typ = SPE_BLANK_PAPER;
            break;
        case MAGIC_LAMP:
            d.typ = OIL_LAMP;
            break;
        default:
            if (state.objects[d.typ].oc_nowish) return null;
            break;
        }
    }

    // objnam.c:5026-5030 replaces a requested pudding corpse with its glob
    // counterpart before object construction; the monster index is no longer
    // consulted by the tail for that result.
    if (d.typ === CORPSE && ismnum(d.mntmp)
        && state.mons[d.mntmp].mlet === S_PUDDING) {
        d.typ = GLOB_OF_GRAY_OOZE + (d.mntmp - PM_GRAY_OOZE);
        d.mntmp = NON_PM;
    }

    /*
     * Create the object, then fine-tune it.
     */
    d.otmp = named
        ? mksobj(d.typ, true, false, normalized)
        : mkobj(d.oclass, false, normalized);
    d.typ = d.otmp.otyp;
    d.oclass = d.otmp.oclass; /* what we actually got */
    /* if player specified a reasonable count, maybe honor it */
    if (d.otmp.globby) {
        // objnam.c:5042-5070. Globs always have quantity 1; the requested
        // count changes weight, after a possible wizard confirmation.
        d.otmp.quan = 1;
        d.otmp.owt = weight(d.otmp, normalized);
        if (d.gsize > 1)
            d.otmp.owt += (5 + (d.gsize - 2) * 10) * d.otmp.owt;
        if (d.cnt > 1) {
            let rn1cnt = random.rn1(5, 2);
            if (rn1cnt > 6 - d.gsize)
                rn1cnt = 6 - d.gsize;
            if (d.cnt > rn1cnt && state.wizard
                && !state.program_state?.wizkit_wishing) {
                const answer = typeof normalized.askYesNo === 'function'
                    ? normalized.askYesNo(
                        'Override glob weight limit?', state,
                    )
                    : import('./cmd.js').then(({ y_n }) => y_n(
                        'Override glob weight limit?', state,
                    ));
                if (answer && typeof answer.then === 'function') {
                    return answer.then((response) => {
                        if (response !== 'y') d.cnt = rn1cnt;
                        d.otmp.owt *= d.cnt;
                        d.cnt = 0;
                        return readobjnam_typfnd_finish(d, normalized);
                    });
                }
                if (answer !== 'y') d.cnt = rn1cnt;

            } else if (d.cnt > rn1cnt) {
                d.cnt = rn1cnt;
            }
            d.otmp.owt *= d.cnt;
        }
        d.cnt = 0;
    } else if (d.cnt > 0) {
        if (objectType(d.typ, state).oc_merge
            && (state.wizard || d.cnt < random.rnd(6)
                || (d.cnt <= 7 && isCandle(d.otmp))
                || (d.cnt <= 20
                    && (d.typ === ROCK || d.typ === FLINT
                        || is_missile(d.otmp, state)
                        || (d.oclass === WEAPON_CLASS
                            && is_ammo(d.otmp, state)))))) {
            d.otmp.quan = d.cnt;
        }
    }

    return readobjnam_typfnd_finish(d, normalized);
}

function readobjnam_typfnd_finish(d, normalized) {
    const { state } = normalized;
    const random = wishRandom(normalized);

    // objnam.c:5086-5091 lights a wished-for source while it is on the floor,
    // then extracts it again for the caller.
    if (d.islit && (d.typ === OIL_LAMP || d.typ === MAGIC_LAMP
                    || d.typ === BRASS_LANTERN || isCandle(d.otmp)
                    || d.typ === POT_OIL)) {
        place_object(d.otmp, state.u.ux, state.u.uy, normalized);
        begin_burn(d.otmp, false, normalized);
        obj_extract_self(d.otmp, normalized);
    }

    if (d.spesgn === 0) {
        /* spe not specified; retain the randomly assigned value */
        d.spe = d.otmp.spe;
    } else if (state.wizard) {
        /* objnam.c:5097-5098: wizard wishes have no further spe restriction. */
    } else if (d.oclass === ARMOR_CLASS || d.oclass === WEAPON_CLASS
               || is_weptool(d.otmp, state)
               || (d.oclass === RING_CLASS
                   && objectType(d.typ, state).oc_charged)) {
        if (d.spe > random.rnd(5) && d.spe > d.otmp.spe)
            d.spe = 0;
        const luck = Number(state.u.uluck ?? 0)
            + Number(state.u.moreluck ?? 0);
        if (d.spe > 2 && luck < 0) d.spesgn = -1;
    } else {
        if (d.oclass === WAND_CLASS || d.typ === CRYSTAL_BALL) {
            if (d.spe > 1 && d.spesgn === -1) d.spe = 1;
        } else if (d.spe > 0 && d.spesgn === -1) {
            d.spe = 0;
        }
        if (d.spe > d.otmp.spe) d.spe = d.otmp.spe;
    }
    if (d.spesgn === -1)
        d.spe = -d.spe;

    /* set otmp->spe.  This may, or may not, use d.spe... */
    switch (d.typ) {
    case TIN:
        d.otmp.spe = 0; /* default: not spinach */
        if (d.contents === TIN_EMPTY) {
            d.otmp.corpsenm = NON_PM;
        } else if (d.contents === TIN_SPINACH) {
            d.otmp.corpsenm = NON_PM;
            d.otmp.spe = 1;
        }
        break;
    case TOWEL:
        if (d.wetness)
            d.otmp.spe = d.wetness;
        break;
    case SLIME_MOLD:
        // The postparse fruit scan supplies d.ftype for a named slime mold.
        d.otmp.spe = d.ftype;
        /* FALLTHRU */
    case SKELETON_KEY:
    case CHEST:
    case LARGE_BOX:
    case HEAVY_IRON_BALL:
    case IRON_CHAIN:
        /* objnam.c:5141-5146 breaks without assigning otmp->spe */
        break;
    case STATUE: /* otmp->cobj already done in mksobj() */
    case FIGURINE:
    case CORPSE:
        // objnam.c:5147-5165 selects corpse/statue/figurine gender before the
        // corpsenm tail normalizes a long-worm tail or werecreature.
        if (ismnum(d.mntmp)) {
            const monster = state.mons[d.mntmp];
            d.otmp.spe = is_neuter(monster) ? CORPSTAT_NEUTER
                : d.mgend === FEMALE && !is_male(monster)
                    ? CORPSTAT_FEMALE
                    : d.mgend === MALE && !is_female(monster)
                        ? CORPSTAT_MALE
                        : is_male(monster) ? CORPSTAT_MALE
                            : is_female(monster) ? CORPSTAT_FEMALE
                                : random.rn2(2) ? CORPSTAT_MALE
                                    : CORPSTAT_FEMALE;
        } else {
            d.otmp.spe = CORPSTAT_RANDOM;
        }
        if (d.ishistoric && d.typ === STATUE)
            d.otmp.spe |= CORPSTAT_HISTORIC;
        break;
    /* scroll of mail:  0: delivered in-game via external event (or randomly
       for fake mail); 1: from bones or wishing; 2: written with marker */
    case SCR_MAIL:
        // objnam.c:5168-5174 wraps this arm in #ifdef MAIL_STRUCTURES, which
        // include/global.h:430 defines unconditionally.  include/objects.h
        // gates the SCR_MAIL row on the same macro, and js/objects.js carries
        // that row, so the comparison build has both.
        d.otmp.spe = 1;
        break;
    /* splash of venom:  0: normal, and transitory; 1: wishing */
    case ACID_VENOM:
    case BLINDING_VENOM:
        d.otmp.spe = 1;
        break;
    case WAN_WISHING:
        if (!state.wizard) {
            d.otmp.spe = random.rn2(10) ? -1 : 0;
            break;
        }
        // fall through
    default:
        d.otmp.spe = d.spe;
        break;
    }

    /* set otmp->corpsenm or dragon scale [mail] */
    if (ismnum(d.mntmp)) {
        // objnam.c:5195-5203. Keep these rewrites after the carrier gender
        // branch above: that is the source's observable order.
        if (d.mntmp === PM_LONG_WORM_TAIL)
            d.mntmp = PM_LONG_WORM;
        const monster = state.mons[d.mntmp];
        if (d.typ !== FIGURINE && is_were(monster)
            && (state.svm.mvitals[d.mntmp].mvflags & G_NOCORPSE) !== 0) {
            const humanWere = counter_were(d.mntmp);
            if (humanWere !== NON_PM)
                d.mntmp = humanWere;
        }

        switch (d.typ) {
        case TIN:
            if (dead_species(d.mntmp, false, normalized)) {
                d.otmp.corpsenm = NON_PM;
            } else if ((!(state.mons[d.mntmp].geno & G_UNIQ)
                        || state.wizard)
                       && !(state.svm.mvitals[d.mntmp].mvflags & G_NOCORPSE)
                       && state.mons[d.mntmp].cnutrit !== 0) {
                d.otmp.corpsenm = d.mntmp;
            }
            break;
        case CORPSE:
            if ((!(state.mons[d.mntmp].geno & G_UNIQ) || state.wizard)
                && !(state.svm.mvitals[d.mntmp].mvflags & G_NOCORPSE)) {
                if (state.mons[d.mntmp].msound === MS_GUARDIAN)
                    d.mntmp = genus(d.mntmp, 1, state);
                set_corpsenm(d.otmp, d.mntmp, normalized);
            }
            // Preserve C's truth test here: zombie_form() returns NON_PM as
            // -1, which is truthy in C, while timeout.c's other caller checks
            // explicitly against NON_PM. This source arm can therefore start
            // a timer even when the species has no zombie form.
            if (d.zombify && zombie_form(state.mons[d.mntmp])) {
                start_timer(
                    random.rn1(5, 10), TIMER_OBJECT, ZOMBIFY_MON,
                    d.otmp, state,
                );
            }
            break;
        case EGG:
            d.mntmp = can_be_hatched(d.mntmp, normalized);
            set_corpsenm(d.otmp, d.mntmp, normalized);
            break;
        case FIGURINE:
            if (!(state.mons[d.mntmp].geno & G_UNIQ)
                && (!is_human(state.mons[d.mntmp])
                    || is_were(state.mons[d.mntmp]))
                && d.mntmp !== PM_MAIL_DAEMON) {
                d.otmp.corpsenm = d.mntmp;
            }
            break;
        case STATUE:
            d.otmp.corpsenm = d.mntmp;
            if (Has_contents(d.otmp) && verysmall(state.mons[d.mntmp]))
                delete_contents(d.otmp, normalized);
            break;
        case SCALE_MAIL:
            /* Dragon mail - depends on the order of objects & dragons. */
            if (d.mntmp >= PM_GRAY_DRAGON && d.mntmp <= PM_YELLOW_DRAGON)
                d.otmp.otyp = GRAY_DRAGON_SCALE_MAIL + d.mntmp
                              - PM_GRAY_DRAGON;
            break;
        default:
            break;
        }
    }

    /* set blessed/cursed -- setting the fields directly is safe
     * since weight() is called below and addinv() will take care
     * of luck */
    let curseResult = null;
    if (d.iscursed) {
        curseResult = curse(d.otmp, normalized);
    } else if (d.uncursed) {
        d.otmp.blessed = false;
        const luck = Number(state.u.uluck ?? 0)
            + Number(state.u.moreluck ?? 0);
        d.otmp.cursed = luck < 0 && !state.wizard;
    } else if (d.blessed) {
        const luck = Number(state.u.uluck ?? 0)
            + Number(state.u.moreluck ?? 0);
        d.otmp.blessed = luck >= 0 || state.wizard;
        d.otmp.cursed = luck < 0 && !state.wizard;
    } else if (d.spesgn < 0) {
        curseResult = curse(d.otmp, normalized);
    }

    // curse() is synchronous unless an already-lit artifact changes radius
    // and needs maybe_adjust_light()'s ordered message. Continue the parser
    // tail only after that source-side effect completes.
    if (curseResult && typeof curseResult.then === 'function')
        return curseResult.then(() => readobjnam_finish_after_buc(
            d, normalized,
        ));
    return readobjnam_finish_after_buc(d, normalized);
}

function readobjnam_finish_after_buc(d, normalized) {
    const { state } = normalized;
    const random = wishRandom(normalized);
    /* set eroded and erodeproof */
    if (erosion_matters(d.otmp, state)) {
        /* wished-for item shouldn't be eroded unless specified */
        d.otmp.oeroded = 0;
        d.otmp.oeroded2 = 0;
        if (d.eroded && (is_flammable(d.otmp, state)
                         || isRustprone(d.otmp, state)
                         || isCrackable(d.otmp, state))) {
            d.otmp.oeroded = d.eroded;
        }
        if (d.eroded2 && (isCorrodeable(d.otmp, state)
                          || is_rottable(d.otmp, state))) {
            d.otmp.oeroded2 = d.eroded2;
        }
        const luck = Number(state.u.uluck ?? 0)
            + Number(state.u.moreluck ?? 0);
        if (d.erodeproof
            && (isDamageable(d.otmp, state) || d.otmp.otyp === CRYSKNIFE)) {
            d.otmp.oerodeproof = luck >= 0 || state.wizard;
        }
    }

    /* set otmp->recharged */
    if (d.oclass === WAND_CLASS) {
        /* prevent wishing abuse */
        if (d.otmp.otyp === WAN_WISHING && !state.wizard)
            d.rechrg = 1;
        d.otmp.recharged = d.rechrg;
    }

    // C ref: objnam.c:5292-5310 applies poisoned and trapped state only to
    // objects whose source predicates admit it.
    if (d.ispoisoned) {
        if (isMultigen(d.otmp, state) || permapoisoned(d.otmp)) {
            const luck = Number(state.u.uluck ?? 0)
                + Number(state.u.moreluck ?? 0);
            d.otmp.opoisoned = luck >= 0;
        } else if (d.oclass === FOOD_CLASS) {
            d.otmp.age = 1;
        }
    }
    if (d.trapped && (isBox(d.otmp) || d.typ === TIN))
        d.otmp.otrapped = d.trapped === 1;

    // C ref: objnam.c:5312-5321. An empty bag of tricks or horn of plenty
    // loses its charges; other populated containers lose their contents and
    // are then reweighed.
    if (d.contents === TIN_EMPTY) {
        if (d.otmp.otyp === BAG_OF_TRICKS || d.otmp.otyp === HORN_OF_PLENTY) {
            if (d.otmp.spe > 0)
                d.otmp.spe = 0;
        } else if (Has_contents(d.otmp)) {
            delete_contents(d.otmp, normalized);
            d.otmp.owt = weight(d.otmp, normalized);
        }
    }
    // C ref: objnam.c:5324-5333 applies these three states to boxes only.
    if (isBox(d.otmp)) {
        if (d.locked) {
            d.otmp.olocked = 1;
            d.otmp.obroken = 0;
        } else if (d.unlocked) {
            d.otmp.olocked = 0;
            d.otmp.obroken = 0;
        } else if (d.broken) {
            d.otmp.olocked = 0;
            d.otmp.obroken = 1;
        }
        if (d.otmp.obroken) d.otmp.otrapped = 0;
    }

    if (d.isgreased) d.otmp.greased = 1;
    if (d.isdiluted && d.otmp.oclass === POTION_CLASS)
        d.otmp.odiluted = d.otmp.otyp !== POT_WATER ? 1 : 0;

    // C ref: objnam.c:5343 consumes the rn2 before reading wizard mode because
    // the disjunction is ordered that way in the source.
    if (d.otmp.otyp === TIN && d.tvariety >= 0
        && (random.rn2(4) || state.wizard)) {
        set_tin_variety(d.otmp, d.tvariety, normalized);
    }

    if (d.name) {
        let aname;

        /* an artifact name might need capitalization fixing */
        {
            const objtyp = {};
            aname = artifact_name(d.name, objtyp, true, state);
            if (aname && objtyp.otyp === d.otmp.otyp) {
                d.name = aname;
                d.nameIsArtiName = true;
            }
        }

        /* 3.6 tribute - fix up novel */
        if (d.otmp.otyp === SPE_NOVEL) {
            const novel = lookup_novel(d.name, d.otmp.novelidx, { state });
            if (novel.title != null) {
                d.otmp.novelidx = novel.novelidx;
                d.name = novel.title;
                // C's d->name now points into the novel catalog, so the
                // pointer test below can no longer see the artifact name.
                d.nameIsArtiName = false;
            }
        }

        d.otmp = oname(d.otmp, d.name, ONAME_WISH, { state });
        /* name==aname => wished for artifact (otmp->oartifact => got it) */
        if (d.otmp.oartifact || d.nameIsArtiName) {
            d.otmp.quan = 1;
            state.u.uconduct.wisharti++; /* KMH, conduct */
        }
    }

    if (permapoisoned(d.otmp))
        d.otmp.opoisoned = 1;

    /* more wishing abuse: don't allow wishing for certain artifacts */
    /* and make them pay; charge them for the wish anyway! */
    if ((is_quest_artifact(d.otmp, state)
         || (d.otmp.oartifact && random.rn2(nartifact_exist(state)) > 1))
        && !state.wizard) {
        // objnam.c:5350-5356 destroys the object and answers hands_obj.
        artifact_exists(
            d.otmp, safe_oname(d.otmp), false, 0, state,
        );
        obfree(d.otmp, null, normalized);
        d.otmp = hands_obj;
        const hands = makeplural(body_part(HAND, state.youmonst));
        const message = `For a moment, you feel ${something} in your ${hands}, `
            + 'but it disappears!';
        const pline = normalized.pline ?? ttyPline;
        return pline(message, state).then(() => d.otmp);
    }

    if (d.halfeaten && d.otmp.oclass === FOOD_CLASS) {
        const nutrition = obj_nutrition(d.otmp, state);
        if (nutrition > 1) {
            d.otmp.oeaten = nutrition;
            consume_oeaten(d.otmp, 1, state);
        }
    }
    d.otmp.owt = weight(d.otmp, normalized);
    if (d.very && d.otmp.otyp === HEAVY_IRON_BALL)
        d.otmp.owt += WT_IRON_BALL_INCR;

    return d.otmp;
}
