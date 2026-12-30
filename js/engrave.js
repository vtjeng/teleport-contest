// Engraving commands, creation, and erosion.
// C ref: engrave.c cant_reach_floor(), doengrave(), disturb_grave(),
// u_can_engrave(),
// engrave(), make_engr_at(), wipe_engr_at(), wipeout_text(), freehand(), and rloc_engr().

import { memoryLayout } from './wizcmds_data.js';
import {
    ACCESSIBLE,
    A_WIS,
    BURN,
    BUFSZ,
    CLOUD,
    COLNO,
    DUST,
    ECMD_FAIL,
    ECMD_OK,
    ENGRAVE,
    ENGR_BLOOD,
    GETOBJ_DOWNPLAY,
    GETOBJ_SUGGEST,
    HEADSTONE,
    LL_CONDUCT,
    MARK,
    N_ENGRAVE,
    NO_MM_FLAGS,
    P_BASIC,
    P_RIDING,
    ROWNO,
    IS_AIR,
    IS_FOUNTAIN,
    IS_ALTAR,
    IS_GRAVE,
    Never_mind,
    WAND_BACKFIRE_CHANCE,
    DRAWBRIDGE_DOWN,
    FINGERTIP,
    HAND,
    ECMD_TIME,
    vision_clears,
    Is_airlevel,
    Is_waterlevel,
    } from './const.js';
import {
    is_pool,
    is_lava,
    is_ice,
    is_pool_or_lava,
} from './dbridge.js';
import { exercise_nonphysical } from './attrib.js';
import { ART_FIRE_BRAND, is_art } from './artifact.js';
import { ceiling, on_level, surface, surface_typ } from './dungeon.js';
import { game } from './gstate.js';
import { newsym } from './display.js';
import {
    bytesText, textBytes, truncateByteString, xcrypt, } from './hacklib.js';
import { nomul } from './hack.js';
import {
    is_animal, is_demon, is_vampire, is_whirly, resists_blnd_steps, sticks, } from './mondata.js';
import {
    AT_HUGS, M1_CLING, M1_FLY, M1_HIDE, MZ_HUGE, PM_GHOUL, S_MIMIC, } from './monsters.js';
import { coreRandom } from './rng.js';
import {
    AMULET_CLASS,
    ARMOR_CLASS,
    BALL_CLASS,
    CHAIN_CLASS,
    COIN_CLASS,
    FOOD_CLASS,
    GEM_CLASS,
    ILLOBJ_CLASS,
    MAGIC_MARKER,
    POTION_CLASS,
    RANDOM_CLASS,
    RING_CLASS,
    ROCK_CLASS,
    SCROLL_CLASS,
    SPBOOK_CLASS,
    TOOL_CLASS,
    TOWEL,
    VENOM_CLASS,
    WAND_CLASS,
    WEAPON_CLASS,
    WAN_CANCELLATION,
    WAN_COLD,
    WAN_CREATE_MONSTER,
    WAN_DEATH,
    WAN_DIGGING,
    WAN_ENLIGHTENMENT,
    WAN_FIRE,
    WAN_LIGHT,
    WAN_LIGHTNING,
    WAN_LOCKING,
    WAN_MAGIC_MISSILE,
    WAN_MAKE_INVISIBLE,
    WAN_NOTHING,
    WAN_OPENING,
    WAN_POLYMORPH,
    WAN_PROBING,
    WAN_SECRET_DOOR_DETECTION,
    WAN_SLEEP,
    WAN_SLOW_MONSTER,
    WAN_SPEED_MONSTER,
    WAN_STASIS,
    WAN_STRIKING,
    WAN_TELEPORTATION,
    WAN_UNDEAD_TURNING,
    WAN_WISHING,
    ATHAME,
} from './objects.js';
import { more_experienced } from './exper.js';
import {
    hold_another_object, obj_extract_self, prinv, update_inventory, useup, } from './invent.js';
import { donameFresh, otense, The, Tobjnam, xnameFresh, Yname2, Yobjnam2, yname } from './objnam.js';
import { body_part } from './polyself.js';
import { make_blinded } from './potion.js';
import { wand_explode } from './read.js';
import { check_unpaid } from './shk.js';
import { learnwand, zappable, zapnodir } from './zap.js';
import {
    is_blade, is_boots, is_wet_towel, objectType, splitobj, } from './mkobj.js';

import { t_at, uescaped_shaft, uteetering_at_seen_pit } from './trap.js';
import { welded } from './wield.js';
import { bimanual } from './worn.js';
import {
    impossible, impossible_printer, livelog_printf, youSee, norep_printer,
} from './pline.js';
import { isok } from './cmd_isok.js';
import { finish_steps } from './source_steps.js';
import { dry_a_towel } from './weapon.js';
import { goodpos } from './teleport.js';
import { sanitize_name } from './bones.js';
import { rest_push_each } from './restore.js';
import {
    Blind, Confusion, Deaf, Flying, Hallucination, Levitation, Stunned,
} from './youprop.js';
import { random_engraving } from './random_engraving.js';
import {
    printQueued,
    ttyPline,
} from './tty_message.js';

const RUBOUTS = new Map([
    ['A', '^'], ['B', 'Pb['], ['C', '('], ['D', '|)['], ['E', '|FL[_'],
    ['F', '|-'], ['G', 'C('], ['H', '|-'], ['I', '|'], ['K', '|<'],
    ['L', '|_'], ['M', '|'], ['N', '|\\'], ['O', 'C('], ['P', 'F'],
    ['Q', 'C('], ['R', 'PF'], ['T', '|'], ['U', 'J'], ['V', '/\\'],
    ['W', 'V/\\'], ['Z', '/'], ['b', '|'], ['d', 'c|'], ['e', 'c'],
    ['g', 'c'], ['h', 'n'], ['j', 'i'], ['k', '|'], ['l', '|'],
    ['m', 'nr'], ['n', 'r'], ['o', 'c'], ['q', 'c'], ['w', 'v'],
    ['y', 'v'], [':', '.'], [';', ',:'], [',', '.'], ['=', '-'],
    ['+', '-|'], ['*', '+'], ['@', '0'], ['0', 'C('], ['1', '|'],
    ['6', 'o'], ['7', '/'], ['8', '3o'],
]);

const SMALL_PUNCTUATION = "?.,'`-|_";

function engravingEnv(env = {}) {
    return {
        ...env,
        state: env.state ?? game,
        random: env.random ?? coreRandom,
    };
}

export function engr_at(x, y, state = game) {
    for (let engraving = state.head_engr ?? null;
        engraving;
        engraving = engraving.nxt_engr) {
        if (engraving.engr_x === x && engraving.engr_y === y)
            return engraving;
    }
    return null;
}

// C ref: engrave.c engr_can_be_felt() (291-313). Only writing that cuts or
// scorches the floor survives being read by touch; dust, blood and a wand's
// mark do not. display.c feel_location():860 is the caller that reveals such
// an engraving to a hero who cannot see it.
export function engr_can_be_felt(engraving) {
    return [ENGRAVE, HEADSTONE, BURN].includes(engraving?.engr_type);
}

function asciiCaseFold(value) {
    return String(value).replace(/[A-Z]/g, (character) =>
        String.fromCharCode(character.charCodeAt(0) + 32));
}

// C ref: engrave.c sengr_at(). NetHack's strcmpi()/strstri() comparison is
// ASCII case-insensitive; strict callers require the intact complete text.
export function sengr_at(text, x, y, strict, state = game) {
    const engraving = engr_at(x, y, state);
    if (!engraving || engraving.engr_type === HEADSTONE
        || engraving.engr_time > state.moves) {
        return null;
    }
    const actual = asciiCaseFold(engraving.engr_txt?.[0] ?? '');
    const wanted = asciiCaseFold(text);
    const matches = strict ? actual === wanted : actual.includes(wanted);
    return matches ? engraving : null;
}

// C ref: engrave.c del_engr(); with one engraving per square, del_engr_at() is
// equivalent.
export function del_engr_at(x, y, state = game) {
    let previous = null;
    for (let engraving = state.head_engr ?? null;
        engraving;
        engraving = engraving.nxt_engr) {
        if (engraving.engr_x !== x || engraving.engr_y !== y) {
            previous = engraving;
            continue;
        }
        if (previous) previous.nxt_engr = engraving.nxt_engr;
        else state.head_engr = engraving.nxt_engr;
        return;
    }
}

export function make_engr_at(
    x,
    y,
    text,
    pristineText,
    engravingTime,
    engravingType,
    env = {},
) {
    const normalized = engravingEnv(env);
    const { random, state } = normalized;
    del_engr_at(x, y, state);
    const sourceText = String(text);
    const pristine = pristineText == null ? sourceText : String(pristineText);
    const stringBytes = Math.max(
        textBytes(sourceText).length,
        textBytes(pristine).length,
    ) + 1;
    const exactElbereth = sourceText === 'Elbereth';
    if (exactElbereth && !state.in_mklev)
        exercise_nonphysical(A_WIS, true, state, random);
    const engraving = {
        nxt_engr: state.head_engr ?? null,
        engr_x: x,
        engr_y: y,
        engr_txt: [sourceText, sourceText, pristine],
        engr_time: engravingTime,
        engr_type: engravingType > 0
            ? engravingType
            : random.rnd(N_ENGRAVE - 1),
        engr_szeach: stringBytes,
        engr_alloc: stringBytes * 3,
        guardobjects: exactElbereth && Boolean(state.in_mklev),
        nowipeout: false,
        eread: false,
        erevealed: false,
    };
    state.head_engr = engraving;
    return engraving;
}



function tileAt(x, y, state) {
    return state.level?.at?.(x, y) ?? state.level?.locations?.[x]?.[y] ?? {};
}

function setText(de, field, text) {
    de[field] = String(text).slice(0, BUFSZ - 1);
}

// C ref: engrave.c doengrave_ctx_init(). This local structure is recreated
// for each command; only its `svc.context.engraving` fields survive as an
// occupation after the command returns.
export function doengrave_ctx_init(state = game) {
    const u = state.u;
    const oep = engr_at(u.ux, u.uy, state);
    const species = state.youmonst?.data;
    const holder = u.ustuck?.data;
    return {
        dengr: false,
        doblind: false,
        doknown: false,
        eow: false,
        ptext: true,
        teleengr: false,
        zapwand: false,
        disprefresh: false,
        adding: false,
        ret: ECMD_OK,
        type: is_demon(species) || is_vampire(species) ? ENGR_BLOOD : DUST,
        oetype: oep?.engr_type ?? 0,
        otmp: null,
        oep,
        buf: '',
        ebuf: '',
        fbuf: '',
        qbuf: '',
        post_engr_text: '',
        writer: null,
        jello: Boolean(u.uswallow && !(is_animal(holder) || is_whirly(holder))),
        frosted: is_ice(u.ux, u.uy, state),
    };
}

const BLIND_WRITING = [
    [0x44, 0x66, 0x6d, 0x69, 0x62, 0x65, 0x22, 0x45, 0x7b, 0x71, 0x65, 0x6d, 0x72],
    [0x51, 0x67, 0x60, 0x7a, 0x7f, 0x21, 0x40, 0x71, 0x6b, 0x71, 0x6f, 0x67, 0x63],
    [0x49, 0x6d, 0x73, 0x69, 0x62, 0x65, 0x22, 0x4c, 0x61, 0x7c, 0x6d, 0x67, 0x24, 0x42, 0x7f, 0x69, 0x6c, 0x77, 0x67, 0x7e],
    [0x4b, 0x6d, 0x6c, 0x66, 0x30, 0x4c, 0x6b, 0x68, 0x7c, 0x7f, 0x6f],
    [0x51, 0x67, 0x70, 0x7a, 0x7f, 0x6f, 0x67, 0x68, 0x64, 0x71, 0x21, 0x4f, 0x6b, 0x6d, 0x7e, 0x72],
    [0x4c, 0x63, 0x76, 0x61, 0x71, 0x21, 0x48, 0x6b, 0x7b, 0x75, 0x67, 0x63, 0x24, 0x45, 0x65, 0x6b, 0x6b, 0x65],
    [0x4c, 0x67, 0x68, 0x6b, 0x78, 0x68, 0x6d, 0x76, 0x7a, 0x75, 0x21, 0x4f, 0x71, 0x7a, 0x75, 0x6f, 0x77],
    [0x44, 0x66, 0x6d, 0x7c, 0x78, 0x21, 0x50, 0x65, 0x66, 0x65, 0x6c],
    [0x44, 0x66, 0x73, 0x69, 0x62, 0x65, 0x22, 0x56, 0x7d, 0x63, 0x69, 0x76, 0x6b, 0x66],
];

// C ref: engrave.c blengr(). ROLL_FROM(blind_writing) performs one rn2(9)
// call, then returns that row up to its NUL byte.
export function blengr(random = coreRandom) {
    const row = BLIND_WRITING[random.rn2(BLIND_WRITING.length)];
    return String.fromCharCode(...row);
}

// C ref: engrave.c stylus_ok(). Object implements remain selectable; this
// return value only changes their placement in the getobj() menu.
export function stylus_ok(obj) {
    if (!obj) return GETOBJ_SUGGEST;
    if ([WEAPON_CLASS, WAND_CLASS, GEM_CLASS, RING_CLASS].includes(obj.oclass))
        return GETOBJ_SUGGEST;
    if (obj.oclass === TOOL_CLASS
        && [TOWEL, MAGIC_MARKER].includes(obj.otyp)) {
        return GETOBJ_SUGGEST;
    }
    return GETOBJ_DOWNPLAY;
}

// C ref: engrave.c doengrave_ctx_verb(). This only chooses the text labels
// used for the command and has no game side effects.
export function doengrave_ctx_verb(de) {
    switch (de.type) {
    default:
        de.everb = de.adding ? 'add to the weird writing on'
            : 'write strangely on';
        break;
    case DUST:
        de.everb = de.adding ? 'add to the writing in' : 'write in';
        de.eloc = de.frosted ? 'frost' : 'dust';
        break;
    case HEADSTONE:
        de.everb = de.adding ? 'add to the epitaph on' : 'engrave on';
        break;
    case ENGRAVE:
        de.everb = de.adding ? 'add to the engraving in' : 'engrave in';
        break;
    case BURN:
        de.everb = de.adding
            ? (de.frosted ? 'add to the text melted into'
                : 'add to the text burned into')
            : (de.frosted ? 'melt into' : 'burn into');
        break;
    case MARK:
        de.everb = de.adding ? 'add to the graffiti on' : 'scribble on';
        break;
    case ENGR_BLOOD:
        de.everb = de.adding ? 'add to the scrawl on' : 'scrawl on';
        break;
    }
}

// C ref: engrave.c u_can_engrave() (503-541). The caller supplies C's
// cantwield() and check_capacity() owners to avoid an engrave.js -> hack.js
// import cycle. Its terrain test is ACCESSIBLE(SURFACE_AT()), while floor
// reachability belongs later in doengrave(), after a writing implement is
// selected.
export async function u_can_engrave(
    state, { cantWield, checkCapacity, message },
) {
    const { u } = state;
    const levtyp = surface_typ(state.level.at(u.ux, u.uy));

    if (u.uswallow) {
        if (is_animal(u.ustuck.data)) {
            await message('What would you write?  "Jonah was here"?', state);
            return false;
        } else if (is_whirly(u.ustuck.data)) {
            await cant_reach_floor(
                u.ux, u.uy, false, false, false, state,
                { pline: message },
            );
            return false;
        }
        // C allows an attempt inside an amorphous engulfer; doengrave()
        // handles its later jello response after the stylus prompt.
    } else if (is_lava(u.ux, u.uy, state)) {
        await message(
            `You can't write on the ${surface(u.ux, u.uy, state)}!`, state,
        );
        return false;
    } else if (is_pool(u.ux, u.uy, state) || IS_FOUNTAIN(levtyp)) {
        await message(
            `You can't write on the ${surface(u.ux, u.uy, state)}!`, state,
        );
        return false;
    } else if (IS_AIR(levtyp)) {
        await message(
            `You can't write in ${levtyp === CLOUD ? 'cloud vapor' : 'thin air'}!`,
            state,
        );
        return false;
    } else if (!ACCESSIBLE(levtyp)) {
        await message("You can't write here.", state);
        return false;
    }

    if (cantWield(state.youmonst.data)) {
        await message("You can't even hold anything!", state);
        return false;
    }
    if (await checkCapacity(null, state))
        return false;
    return true;
}

// C ref: engrave.c doengrave_sfx_item_WAN(). NODIR effects finish before
// doengrave() prompts for text; their shared owner also handles discovery.
export async function doengrave_sfx_item_WAN(de, state = game, env = {}) {
    const otmp = de.otmp;
    const typ = otmp.otyp;
    const blind = Blind(state.u);
    const surfaceName = surface(state.u.ux, state.u.uy, state);
    const setPost = (text) => setText(de, 'post_engr_text', text);

    switch (typ) {
    default:
        break;
    case WAN_LIGHT:
    case WAN_SECRET_DOOR_DETECTION:
    case WAN_STASIS:
    case WAN_CREATE_MONSTER:
    case WAN_WISHING:
    case WAN_ENLIGHTENMENT:
        await zapnodir(otmp, state, env.random ?? coreRandom);
        break;
    case WAN_STRIKING:
        setPost('The wand unsuccessfully fights your attempt to write!');
        break;
    case WAN_SLOW_MONSTER:
        if (!blind) setPost(`The bugs on the ${surfaceName} slow down!`);
        break;
    case WAN_SPEED_MONSTER:
        if (!blind) setPost(`The bugs on the ${surfaceName} speed up!`);
        break;
    case WAN_POLYMORPH:
        if (de.oep) {
            if (!blind) {
                de.type = 0;
                const generated = random_engraving({ state,
                    random: env.random });
                de.buf = generated.text;
                de.ebuf = generated.pristine;
            } else {
                if (de.oetype) de.type = de.oetype;
                const cipher = blengr(env.random);
                de.buf = xcrypt(cipher);
            }
            de.dengr = true;
        }
        break;
    case WAN_NOTHING:
    case WAN_UNDEAD_TURNING:
    case WAN_OPENING:
    case WAN_LOCKING:
    case WAN_PROBING:
        break;
    case WAN_MAGIC_MISSILE:
        de.ptext = true;
        if (!blind) setPost(`The ${surfaceName} is riddled by bullet holes!`);
        break;
    case WAN_SLEEP:
    case WAN_DEATH:
        if (!blind) setPost(`The bugs on the ${surfaceName} stop moving!`);
        break;
    case WAN_COLD:
        if (!blind) setPost('A few ice cubes drop from the wand.');
        if (!de.oep || de.oep.engr_type !== BURN) break;
        // C falls through for a burning engraving.
        if (de.oep && de.oep.engr_type !== HEADSTONE) {
            if (!blind)
                await env.message?.(`The engraving on the ${surfaceName} vanishes!`, state);
            de.dengr = true;
        }
        break;
    case WAN_CANCELLATION:
    case WAN_MAKE_INVISIBLE:
        if (de.oep && de.oep.engr_type !== HEADSTONE) {
            if (!blind)
            {
                await env.message?.(`The engraving on the ${surfaceName} vanishes!`, state);
                de.hero_told_it_vanished = true;
            }
            de.dengr = true;
        }
        break;
    case WAN_TELEPORTATION:
        if (de.oep && de.oep.engr_type !== HEADSTONE) {
            if (!blind)
            {
                await env.message?.(`The engraving on the ${surfaceName} vanishes!`, state);
                de.hero_told_it_vanished = true;
            }
            de.teleengr = true;
        }
        break;
    case WAN_DIGGING: {
        de.ptext = true;
        de.type = ENGRAVE;
        if (!objectType(otmp.otyp, state).oc_name_known) {
            if (state.flags?.verbose)
                await env.message?.(`This ${xnameFresh(otmp, state)} is a wand of digging!`, state);
            de.doknown = true;
        }
        const deaf = Deaf(state.u);
        const levtyp = tileAt(state.u.ux, state.u.uy, state).typ;
        const text = blind
            ? (!deaf ? 'You hear drilling!' : 'You feel tremors.')
            : IS_GRAVE(levtyp) ? 'Chips fly out from the headstone.'
                : de.frosted ? 'Ice chips fly up from the ice surface!'
                    : levtyp === DRAWBRIDGE_DOWN
                        ? 'Splinters fly up from the bridge.'
                        : 'Gravel flies up from the floor.';
        setPost(text);
        break;
    }
    case WAN_FIRE:
        de.ptext = true;
        de.type = BURN;
        if (!objectType(otmp.otyp, state).oc_name_known) {
            if (state.flags?.verbose)
                await env.message?.(`This ${xnameFresh(otmp, state)} is a wand of fire!`, state);
            de.doknown = true;
        }
        setPost(blind ? 'You feel the wand heat up.' : 'Flames fly from the wand.');
        break;
    case WAN_LIGHTNING:
        de.ptext = true;
        de.type = BURN;
        if (!objectType(otmp.otyp, state).oc_name_known) {
            if (state.flags?.verbose)
                await env.message?.(`This ${xnameFresh(otmp, state)} is a wand of lightning!`, state);
            de.doknown = true;
        }
        if (!blind) {
            setPost('Lightning arcs from the wand.');
            de.doblind = true;
        } else {
            setPost(!Deaf(state.u) ? 'You hear crackling!' : 'Your hair stands up!');
        }
        break;
    }
}

// C ref: engrave.c doengrave_sfx_item(). C's true/false return determines
// whether doengrave() proceeds to its setup and text prompt.
export async function doengrave_sfx_item(de, state = game, env = {}) {
    const otmp = de.otmp;
    const blind = Blind(state.u);
    const surfaceName = surface(state.u.ux, state.u.uy, state);
    const message = async (text) => env.message?.(text, state);

    switch (otmp.oclass) {
    default:
    case AMULET_CLASS:
    case CHAIN_CLASS:
    case POTION_CLASS:
    case COIN_CLASS:
        break;
    case RING_CLASS:
    case GEM_CLASS:
        if (objectType(otmp.otyp, state).oc_tough) de.type = ENGRAVE;
        break;
    case ARMOR_CLASS:
        if (is_boots(otmp, state)) {
            de.type = DUST;
            break;
        }
        // C falls through to the too-large object cases.
    case BALL_CLASS:
    case ROCK_CLASS:
        await message("You can't engrave with such a large object!");
        de.ptext = false;
        break;
    case FOOD_CLASS:
    case SCROLL_CLASS:
    case SPBOOK_CLASS:
        await message(`${Yname2(otmp, state)} would get ${de.frosted ? 'all frosty' : 'too dirty'}.`);
        de.ptext = false;
        break;
    case RANDOM_CLASS:
        break;
    case WAND_CLASS:
        if (await zappable(otmp, state)) {
            await check_unpaid(otmp, state, env);
            if (otmp.cursed && !env.random.rn2(WAND_BACKFIRE_CHANCE)) {
                await wand_explode(otmp, 0, state);
                de.ret = env.ECMD_TIME ?? ECMD_TIME;
                return false;
            }
            de.zapwand = true;
            if (!can_reach_floor(true, state)) de.ptext = false;
            await doengrave_sfx_item_WAN(de, state, env);
        } else {
            de.ptext = false;
            if (can_reach_floor(true, state)) {
                if (otmp.spe < 0) de.zapwand = true;
                else await message('The wand is too worn out to engrave.');
            }
        }
        break;
    case WEAPON_CLASS:
        if (is_art(otmp, ART_FIRE_BRAND)) {
            de.type = BURN;
        } else if (is_blade(otmp, state)) {
            if (welded(otmp, state)) {
                await message(`${Yname2(otmp, state)} can only scratch the ${surfaceName}.`);
            } else if (Math.trunc(otmp.spe) <= -3) {
                await message(`${Yobjnam2(otmp, 'are', state)} too dull for engraving.`);
            } else {
                de.type = ENGRAVE;
            }
        }
        break;
    case TOOL_CLASS:
        if (otmp === state.ublindf) {
            await message("That is a bit difficult to engrave with, don't you think?");
            de.ret = env.ECMD_FAIL ?? ECMD_FAIL;
            return false;
        }
        switch (otmp.otyp) {
        case MAGIC_MARKER:
            if (otmp.spe <= 0) await message('Your marker has dried out.');
            else de.type = MARK;
            break;
        case TOWEL:
            de.ptext = false;
            if (de.oep) {
                if ([DUST, ENGR_BLOOD, MARK].includes(de.oep.engr_type)) {
                    if (is_wet_towel(otmp))
                        await dry_a_towel(otmp, -1, true, state, env);
                    if (!blind) await message('You wipe out the message here.');
                    else await message(`${Yobjnam2(otmp, 'get', state)} ${de.frosted ? 'frosty' : 'dusty'}.`);
                    de.dengr = true;
                } else {
                    await message(`${Yname2(otmp, state)} can't wipe out this engraving.`);
                }
            } else {
                await message(`${Yobjnam2(otmp, 'get', state)} ${de.frosted ? 'frosty' : 'dusty'}.`);
            }
            break;
        default:
            break;
        }
        break;
    case VENOM_CLASS:
        await message('Writing a poison pen letter?');
        break;
    case ILLOBJ_CLASS:
        await impossible("You're engraving with an illegal object!", state, env);
        break;
    }
    return true;
}

function engravingContext(state) {
    state.context ??= {};
    state.context.engraving ??= {};
    return state.context.engraving;
}

// C ref: engrave.c engrave(). `context.nextc` is represented as the remaining
// byte string at that C pointer; this keeps C's byte-counting behavior for
// rates, BUFSZ truncation and malformed UTF-8 without storing a JS pointer.
export async function engrave(state = game, env = {}) {
    const context = engravingContext(state);
    const say = async (text) => env.message?.(text, state);
    const sameSquare = context.pos?.x === state.u.ux
        && context.pos?.y === state.u.uy;
    if (!sameSquare) {
        await say('You are unable to continue engraving.');
        return 0;
    }

    let stylus;
    if (context.stylus === env.handsObject) {
        stylus = null;
    } else {
        for (let object = state.invent; object; object = object.nobj) {
            if (object === context.stylus) {
                stylus = object;
                break;
            }
        }
        if (!stylus) {
            await say('You are unable to continue engraving.');
            return 0;
        }
    }

    const firsttime = Math.trunc(context.actionct ?? 0) === 0;
    const neweng = firsttime;
    const carving = context.type === ENGRAVE || context.type === HEADSTONE;
    const dullingWep = Boolean(carving && stylus
        && stylus.oclass === WEAPON_CLASS
        && (stylus.otyp !== ATHAME || stylus.cursed));
    const marker = Boolean(stylus && stylus.otyp === MAGIC_MARKER
        && context.type === MARK);
    let rate = 10;
    let truncate = false;
    context.actionct = Math.trunc(context.actionct ?? 0) + 1;

    if (dullingWep && !is_blade(stylus, state)) {
        await impossible('carving with non-bladed weapon', state, env);
    } else if (context.type === MARK && !marker) {
        await impossible('making graffiti with non-marker stylus', state, env);
    }

    if (carving && stylus
        && (dullingWep || stylus.oclass === RING_CLASS
            || stylus.oclass === GEM_CLASS)) {
        rate = 1;
    } else if (marker) {
        rate = Math.min(rate, Math.trunc(stylus.spe) * 2);
    }

    const originalText = textBytes(context.text ?? '');
    const remaining = textBytes(context.nextc ?? '');
    const pointerOffset = Math.max(0, originalText.length - remaining.length);
    const remainingLength = remaining.length;
    let end = 0;
    let count = rate;
    while (end < remaining.length && count > 0) {
        if (remaining[end] !== 0x20) count--;
        end++;
    }
    // C's endc points at the NUL when the whole string fits; trailing spaces
    // are consumed because the loop walks through them before testing NUL.

    if (dullingWep) {
        let splitstack = false;
        let dulled = false;
        if (stylus.quan > 1) {
            if (firsttime) await say(`One of ${yname(stylus, state)} gets dull.`);
            // The command caller injects only engraving's rn2/rnd pair, and
            // mkobj.c splitobj() draws nothing. Leave the random source to
            // js/mkobj.js, which uses the shared RNG module when none is given,
            // as C's splitobj() uses the global RNG.
            stylus = context.stylus = await splitobj(stylus, 1, {
                state,
                hooks: env.objectHooks ?? {},
            });
            stylus.owornmask = 0;
            splitstack = true;
        } else if (firsttime) {
            await say(`${Yname2(stylus, state)} gets dull.`);
        }
        if (context.actionct % 2 === 1) {
            if (stylus.spe <= -3) {
                if (firsttime) await impossible('<= -3 weapon valid for engraving', state, env);
                truncate = true;
            } else if (end < remaining.length || context.actionct === 1) {
                stylus.spe -= 1;
                dulled = true;
            }
        }
        if (splitstack) {
            await obj_extract_self(stylus, { state, hooks: env.inventoryHooks ?? {} });
            stylus = await hold_another_object(
                stylus,
                'You drop one %s!',
                donameFresh(stylus, state),
                null,
                { state, hooks: env.inventoryHooks ?? {} },
            );
        } else if (dulled && stylus.known) {
            await prinv(null, stylus, 1, { state, hooks: env.inventoryHooks ?? {} });
            update_inventory({ state, hooks: env.inventoryHooks ?? {} });
        }
    } else if (marker) {
        let inkCost = Math.max(Math.trunc(rate / 2), 1);
        if (stylus.spe < inkCost) {
            await impossible('overly dry marker valid for graffiti?', state, env);
            inkCost = stylus.spe;
            truncate = true;
        }
        stylus.spe -= inkCost;
        update_inventory({ state, hooks: env.inventoryHooks ?? {} });
        if (stylus.spe === 0) {
            await say('Your marker dries out.');
            truncate = true;
        }
    }

    let finishVerb;
    switch (context.type) {
    default: finishVerb = 'your weird engraving'; break;
    case DUST:
        finishVerb = is_ice(state.u.ux, state.u.uy, state)
            ? 'writing in the frost' : 'writing in the dust';
        break;
    case HEADSTONE:
    case ENGRAVE: finishVerb = 'engraving'; break;
    case BURN:
        finishVerb = is_ice(state.u.ux, state.u.uy, state)
            ? 'melting your message into the ice'
            : 'burning your message into the floor';
        break;
    case MARK: finishVerb = 'defacing the dungeon'; break;
    case ENGR_BLOOD: finishVerb = 'scrawling'; break;
    }

    let buf = '';
    let oep = engr_at(state.u.ux, state.u.uy, state);
    if (oep) buf = oep.engr_txt?.[0] ?? '';
    const existingBytes = textBytes(buf);
    const spaceLeft = Math.max(BUFSZ - existingBytes.length - 1, 0);
    if (end > spaceLeft) {
        await say('You run out of room to write.');
        end = spaceLeft;
        truncate = true;
    }
    if (truncate && end < remaining.length) {
        // C writes NUL at endc in context.text, so the persistent source text
        // is shortened through the pointer position rather than replacing
        // only the `nextc` suffix.
        context.text = bytesText(
            originalText.slice(0, pointerOffset + end),
        );
        remaining.length = end;
        await say(`You are only able to write "${context.text}".`);
    } else {
        truncate = false;
    }
    buf = bytesText(textBytes(buf)
        .concat(remaining.slice(0, Math.min(spaceLeft, end))));
    make_engr_at(
        state.u.ux,
        state.u.uy,
        buf,
        null,
        (state.moves ?? 0) - (state.multi ?? 0),
        context.type,
        { state, random: env.random },
    );
    oep = engr_at(state.u.ux, state.u.uy, state);
    if (oep) {
        oep.eread = true;
        oep.erevealed = true;
    }

    if (end < remainingLength && !truncate) {
        context.nextc = bytesText(remaining.slice(end));
        if (neweng) await printQueued(env.redraw?.(context.pos.x, context.pos.y, state));
        return 1;
    }

    if (truncate) {
        await say('You cannot write any more.');
    } else if (!firsttime) {
        await say(`You finish ${finishVerb}.`);
    }
    context.text = '';
    context.nextc = null;
    context.stylus = null;
    if (neweng) await printQueued(env.redraw?.(context.pos.x, context.pos.y, state));
    return 0;
}

// C ref: engrave.c disturb_grave() (1707-1721). makemon()'s return is
// discarded, but await its runtime completion so creation messages and state
// effects precede the Wisdom exercise exactly as they do in C.
export async function disturb_grave(x, y, state = game, env = {}) {
    const maploc = tileAt(x, y, state);
    if (!IS_GRAVE(maploc.typ)) {
        await impossible(
            `Disturbing grave that isn't a grave? (${maploc.typ})`, state, env);
        return;
    }
    if (maploc.horizontal) {
        await impossible('Disturbing already disturbed grave?', state, env);
        return;
    }

    const ttyMessage = await import('./tty_message.js');
    const message = env.message ?? ttyMessage.ttyPline;
    const norepMessage = norep_printer(env);
    await message('You disturb the undead!', state);
    maploc.horizontal = true;

    const { makemon_runtime } = await import('./makemon_create.js');
    // C's makemon() draws d(), rn1() and rne() as well as rn2() and rnd().
    const random = env.random ?? coreRandom;
    await makemon_runtime(
        state.mons[PM_GHOUL], x, y, NO_MM_FLAGS,
        { ...env, state, message, norepMessage, random },
    );
    exercise_nonphysical(
        A_WIS, false, state, env.random ?? coreRandom,
    );
}

// C ref: engrave.c doengrave() (956-1264), including its local setup,
// item effects, overwrite decision, text corruption order and occupation
// installation. Unported calls whose C results are discarded are skipped at
// their call sites and recorded by note_unported().
export async function doengrave(state = game, env = {}) {
    const say = async (text) => env.message?.(text, state);
    if (!await u_can_engrave(state, env)) return env.ECMD_FAIL ?? ECMD_FAIL;

    const de = doengrave_ctx_init(state);
    de.ret = env.ECMD_OK ?? ECMD_OK;
    state.multi = 0;
    state.nomovemsg = null;
    let initialMsgGiven = false;
    de.otmp = await env.getObject(
        'write with', stylus_ok, env.GETOBJ_PROMPT, state,
    );
    if (!de.otmp) {
        de.ret = env.ECMD_CANCEL;
        return de.ret;
    }

    if (de.otmp === env.handsObject) {
        de.fbuf = `your ${body_part(FINGERTIP, state.youmonst)}`;
        de.writer = de.fbuf;
    } else {
        de.writer = yname(de.otmp, state);
    }

    if (!freehand(state, env) && de.otmp !== state.uwep
        && !de.otmp.owornmask) {
        await say(`You have no free ${body_part(HAND, state.youmonst)} to write with!`);
        return de.ret;
    }
    if (de.jello) {
        await say(`You tickle ${env.monName?.(state.u.ustuck, state) ?? 'it'} with ${de.writer}.`);
        await say('Your message dissolves...');
        return de.ret;
    }
    if (!can_reach_floor(true, state)) {
        if (de.otmp.oclass !== WAND_CLASS) {
            await cant_reach_floor(
                state.u.ux, state.u.uy, false, true, false, state,
                { pline: env.message },
            );
            return de.ret;
        }
        await say(`You gesture, with your wand, towards the ${surface(state.u.ux, state.u.uy, state)} below you.`);
        initialMsgGiven = true;
    }

    const currentTyp = tileAt(state.u.ux, state.u.uy, state).typ;
    if (IS_ALTAR(currentTyp)) {
        if (!initialMsgGiven)
            await say(`You make a motion towards the altar with ${de.writer}.`);
        const { altar_wrath } = await import('./pray.js');
        await altar_wrath(state.u.ux, state.u.uy, state);
        return de.ret;
    }
    if (IS_GRAVE(currentTyp)) {
        if (de.otmp === env.handsObject) {
            await say(`You would only make a small smudge on the ${surface(state.u.ux, state.u.uy, state)}.`);
            return de.ret;
        }
        if (!tileAt(state.u.ux, state.u.uy, state).horizontal) {
            await disturb_grave(state.u.ux, state.u.uy, state, env);
            return de.ret;
        }
    }

    if (!await doengrave_sfx_item(de, state, env)) return de.ret;
    if (IS_GRAVE(currentTyp)) {
        if (de.type === ENGRAVE || de.type === 0) {
            de.type = HEADSTONE;
        } else {
            de.type = DUST;
            de.dengr = false;
            de.teleengr = false;
            de.buf = '';
        }
    }

    if (de.doknown) {
        learnwand(de.otmp, state);
        if (objectType(de.otmp.otyp, state).oc_name_known)
            more_experienced(0, 10, state);
    }
    if (de.teleengr) {
        await printQueued(rloc_engr(de.oep, state, env));
        de.oep.eread = false;
        de.oep.erevealed = false;
        // the old engraving indicator may still show (an invisible hero)
        if (de.hero_told_it_vanished) newsym(state.u.ux, state.u.uy, state);
        de.disprefresh = true;
        de.oep = null;
    }
    if (de.dengr) {
        del_engr_at(state.u.ux, state.u.uy, state);
        de.oep = null;
        if (de.hero_told_it_vanished) newsym(state.u.ux, state.u.uy, state);
        de.disprefresh = true;
    }
    if (de.buf) {
        make_engr_at(
            state.u.ux, state.u.uy, de.buf, de.ebuf, state.moves, de.type,
            { state, random: env.random },
        );
        const tmpEp = engr_at(state.u.ux, state.u.uy, state);
        if (!Blind(state.u) && tmpEp) {
            await say(`The engraving now reads: "${de.buf}".`);
            tmpEp.eread = true;
            tmpEp.erevealed = true;
            de.disprefresh = true;
        }
        de.ptext = false;
    }
    if (de.zapwand && de.otmp.spe < 0) {
        await say(`${The(xnameFresh(de.otmp, state), state)} ${Blind(state.u) ? '' : 'glows violently, then '}turns to dust.`);
        if (!IS_GRAVE(currentTyp))
            await say(`You are not going to get anywhere trying to write in the ${de.frosted ? 'frost' : 'dust'} with your dust.`);
        await useup(de.otmp, { state, hooks: env.inventoryHooks ?? {} });
        de.otmp = null;
        de.ptext = false;
    }

    if (!de.ptext) {
        if (de.otmp && de.otmp.oclass === WAND_CLASS
            && !can_reach_floor(true, state)) {
            await cant_reach_floor(
                state.u.ux, state.u.uy, false, true, true, state,
                { pline: env.message },
            );
        }
        de.ret = env.ECMD_TIME ?? ECMD_TIME;
        if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
        return de.ret;
    }

    if (de.oep) {
        let choice = 'n';
        if (de.type === HEADSTONE) choice = 'y';
        else if (de.type === de.oep.engr_type
            && (!Blind(state.u) || [BURN, ENGRAVE].includes(de.oep.engr_type))) {
            choice = await env.yesNo(
                'Do you want to add to the current engraving?', 'ynq', 'y',
                true, state,
            );
            if (choice === 'q') {
                await say(Never_mind);
                if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
                return de.ret;
            }
        }

        if (choice === 'n' || Blind(state.u)) {
            if ([DUST, ENGR_BLOOD, MARK].includes(de.oep.engr_type)) {
                if (!Blind(state.u)) {
                    const description = de.oep.engr_type === DUST
                        ? (de.frosted ? 'written in the frost' : 'written in the dust')
                        : de.oep.engr_type === ENGR_BLOOD
                            ? 'scrawled in blood' : 'written';
                    await say(`You wipe out the message that was ${description} here.`);
                    del_engr_at(state.u.ux, state.u.uy, state);
                    de.oep = null;
                    de.disprefresh = true;
                } else {
                    de.eow = true;
                }
            } else if ([DUST, MARK, ENGR_BLOOD].includes(de.type)) {
                const verb = de.oep.engr_type === BURN
                    ? (de.frosted ? 'melted into' : 'burned into')
                    : 'engraved in';
                await say(`You cannot wipe out the message that is ${verb} the ${surface(state.u.ux, state.u.uy, state)} here.`);
                de.ret = env.ECMD_TIME ?? ECMD_TIME;
                if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
                return de.ret;
            } else if (de.type !== de.oep.engr_type || choice === 'n') {
                if (!Blind(state.u) || can_reach_floor(true, state))
                    await say('You will overwrite the current message.');
                de.eow = true;
            }
        } else if (textBytes(de.oep.engr_txt?.[0] ?? '').length >= BUFSZ - 1) {
            await say('There is no room to add anything else here.');
            de.ret = env.ECMD_TIME ?? ECMD_TIME;
            if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
            return de.ret;
        }
    }

    de.eloc = surface(state.u.ux, state.u.uy, state);
    de.adding = Boolean(de.oep && !de.eow);
    doengrave_ctx_verb(de);
    if (de.otmp !== env.handsObject) {
        const oneOf = de.type === ENGRAVE && de.otmp.quan > 1 ? '1 of ' : '';
        await say(`You ${de.everb} the ${de.eloc} with ${oneOf}${donameFresh(de.otmp, state)}.`);
    } else {
        await say(`You ${de.everb} the ${de.eloc} with your ${body_part(FINGERTIP, state.youmonst)}.`);
    }

    de.qbuf = `What do you want to ${de.everb} the ${de.eloc} here?`;
    de.ebuf = env.mungspaces(await env.getLine(de.qbuf, state));
    const bytes = textBytes(de.ebuf);
    let length = bytes.length;
    for (const byte of bytes) if (byte === 0x20) length--;
    if (!length || bytes.includes(0x1b)) {
        if (de.zapwand) {
            if (!Blind(state.u))
                await say(`${Tobjnam(de.otmp, 'glow', state)}, then ${otense(de.otmp, 'fade', state)}.`);
            de.ret = env.ECMD_TIME ?? ECMD_TIME;
        } else {
            await say(Never_mind);
        }
        if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
        return de.ret;
    }

    state.u.uconduct ??= {};
    if (length !== 1 || (!de.ebuf.includes('x') && !de.ebuf.includes('X'))) {
        if (!state.u.uconduct.literate++)
            livelog_printf(LL_CONDUCT,
                `became literate by engraving "${de.ebuf}"`, state);
    }
    const corrupted = [...bytes];
    for (let i = 0; i < corrupted.length; i++) {
        if (corrupted[i] === 0x20) continue;
        const damage = (de.type === DUST || de.type === ENGR_BLOOD)
            && !env.random.rn2(25)
            || Blind(state.u) && !env.random.rn2(11)
            || Boolean(Confusion(state.u))
                && !env.random.rn2(7)
            || Boolean(Stunned(state.u))
                && !env.random.rn2(4)
            || Hallucination(state.u)
                && !env.random.rn2(2);
        if (damage) corrupted[i] = 0x20 + env.random.rnd(94);
    }
    de.ebuf = bytesText(corrupted);

    if (de.eow) {
        del_engr_at(state.u.ux, state.u.uy, state);
        de.oep = null;
        de.disprefresh = true;
    }
    const context = engravingContext(state);
    context.text = de.ebuf;
    context.nextc = context.text;
    context.stylus = de.otmp;
    context.type = de.type;
    context.pos = { x: state.u.ux, y: state.u.uy };
    context.actionct = 0;
    env.setOccupation((current) => engrave(current, env), 'engraving', 0, state);

    if (de.post_engr_text) await say(de.post_engr_text);
    if (de.doblind && !await finish_steps(resists_blnd_steps(state.youmonst, state),
        impossible_printer(state))) {
        await say('You are blinded by the flash!');
        await make_blinded(env.random.rnd(50), false, state, env.blindingEnv ?? {});
        if (!Blind(state.u)) await say(`Your ${vision_clears}`);
    }
    if (de.disprefresh) await printQueued(env.redraw?.(state.u.ux, state.u.uy, state));
    return de.ret;
}

function hasAttackType(species, attackType) {
    return Boolean(species?.mattk?.some(
        (attack) => attack.aatyp === attackType,
    ));
}

// Copies: mondata.h ceiling_hider() is also ported as mondata.js
// ceiling_hider(). A change to it must reach every copy.
function ceilingHider(species) {
    return Boolean(species?.mflags1 & M1_HIDE)
        && ((Boolean(species.mflags1 & M1_CLING)
                && species.mlet !== S_MIMIC)
            || Boolean(species.mflags1 & M1_FLY));
}


// C ref: engrave.c can_reach_floor(), mondata.c sticks(), and trap.c
// uteetering_at_seen_pit()/uescaped_shaft().
export function can_reach_floor(checkPit = true, state = game) {
    const hero = state.u;
    const species = state.youmonst?.data;
    if (!hero || !species || !Number.isInteger(species.mflags1)
        || !Number.isInteger(species.msize)
        || !Array.isArray(species.mattk)) {
        throw new Error('can_reach_floor requires initialized hero form');
    }

    const holderSpecies = hero.ustuck?.data;
    const levitating = Levitation(hero);
    if (hero.uswallow
        || (holderSpecies && !sticks(species)
            && hasAttackType(holderSpecies, AT_HUGS))
        || (levitating
            && !(on_level(hero.uz, state.air_level)
                || on_level(hero.uz, state.water_level)))) {
        return false;
    }

    const ridingSkill = hero.weapon_skills?.[P_RIDING]?.skill ?? 0;
    if (hero.usteed && ridingSkill < P_BASIC) return false;
    if (hero.uundetected && ceilingHider(species)) return false;
    if (Flying(state.u) || species.msize >= MZ_HUGE) return true;

    if (checkPit) {
        const trap = t_at(hero.ux, hero.uy, state);
        if (uteetering_at_seen_pit(trap, state) || uescaped_shaft(trap, state))
            return false;
    }
    return true;
}

// C ref: engrave.c cant_reach_floor() (217-228). Emits the refusal message
// after the caller has already determined that can_reach_floor() is false.
// A caller may pass its own message seam as `pline`.
export async function cant_reach_floor(
    x, y, up, checkPit, wandEngraving, state = game, { pline = ttyPline } = {},
) {
    const who = wandEngraving
        ? 'The wand does nothing more, and the tip of the wand'
        : 'You';
    let what;
    if (up) {
        what = ceiling(x, y, state);
    } else {
        what = (checkPit && can_reach_floor(false, state))
            ? 'bottom of the pit'
            : surface(x, y, state);
    }
    await pline(`${who} can't reach the ${what}.`, state);
}

// C ref: engrave.c freehand() (469-477). Answers whether the hero has a hand
// free for something other than her weapon. A weapon that is not welded leaves
// one free whatever else she wears; a welded one leaves the off hand free
// unless the weapon is two-handed or a cursed shield occupies it.
export function freehand(state = game, env = {}) {
    const uwep = state.uwep;
    return !uwep || !welded(uwep, state, env)
        || (!bimanual(uwep, state) && (!state.uarms || !state.uarms.cursed));
}

// C ref: engrave.c read_engr_at(). A caller may pass its own message seam as
// `pline`. Blind tactile ENGRAVE, HEADSTONE, and BURN paths call
// can_reach_floor(TRUE).
export async function read_engr_at(
    x,
    y,
    state = game,
    { pline = ttyPline } = {},
) {
    const engraving = engr_at(x, y, state);
    // C obtains `eloc` from dungeon.c:surface() before inspecting the
    // engraving type. This matters for HEADSTONE text on grave terrain.
    const surfaceName = surface(x, y, state);
    const text = engraving?.engr_txt?.[0] ?? '';
    if (!text) return false;

    const blind = Blind(state.u);
    const onIce = is_ice(x, y, state);
    const tactileFloor = () => {
        if (!blind) return true;
        return can_reach_floor(true, state);
    };
    let sensed = false;
    switch (engraving.engr_type) {
    case DUST:
        if (!blind) {
            sensed = true;
            await pline(
                `Something is written here in the ${onIce ? 'frost' : 'dust'}.`,
                state,
            );
        }
        break;
    case ENGRAVE:
    case HEADSTONE:
        if (tactileFloor()) {
            sensed = true;
            await pline(`Something is engraved here on the ${surfaceName}.`, state);
        }
        break;
    case BURN:
        if (tactileFloor()) {
            sensed = true;
            await pline(
                `Some text has been ${onIce ? 'melted' : 'burned'} into the ${surfaceName} here.`,
                state,
            );
        }
        break;
    case MARK:
        if (!blind) {
            sensed = true;
            await pline(`There's some graffiti on the ${surfaceName} here.`, state);
        }
        break;
    case ENGR_BLOOD:
        if (!blind) {
            sensed = true;
            await pline(
                youSee('a message scrawled in blood here.', state), state);
        }
        break;
    default:
        await impossible('Something is written in a very strange way.', state);
        sensed = true;
    }
    if (!sensed) return false;

    // engrave.c:371-384: the text is cut to fit buf[BUFSZ] beside the
    // longer of the two message frames, sizeof "You feel the words: \"\"."
    // = 24 with its NUL, before the message and the punctuation test.
    // Engraving text is a byte string.
    const maxelen = BUFSZ - 24;
    const et = truncateByteString(text, maxelen);
    const pristine = engraving.engr_txt[2] ?? text;
    const finalCharacter = et.at(-1) ?? '';
    // C compares against the pristine character at the same buffer position:
    // engr_txt[actual_text] - engr_text_space(ep) plus the current length.
    const off = engraving.actual_text_offset ?? 0;
    const hasOriginalPunctuation = et.length >= 2
        && '.!?'.includes(finalCharacter)
        && pristine[off + et.length - 1] === finalCharacter;
    await pline(
        `You ${blind ? 'feel the words' : 'read'}: "${et}"${hasOriginalPunctuation ? '' : '.'}`,
        state,
    );
    engraving.engr_txt[1] = text;
    engraving.eread = true;
    engraving.erevealed = true;
    // C ref: engrave.c read_engr_at():400-402. Reading an engraving while
    // running interrupts the run after the messages and remembered text.
    if (state.context?.run > 0) {
        nomul(0, state);
    }
    return true;
}

// Degrade exactly `count` character selections. A selected space still uses
// the position and rubout draws, matching the source's continue statement.
export function wipeout_text(text, count, seed = 0, env = {}) {
    const { random } = engravingEnv(env);
    // C indexes the bytes of its char array, and rubbing out one byte of a
    // UTF-8 sequence leaves the others as they were.
    const bytes = textBytes(text);
    const length = bytes.length;
    let currentSeed = seed >>> 0;

    if (length && count > 0) {
        while (count-- > 0) {
            let next;
            let useRubout;
            if (!currentSeed) {
                next = random.rn2(length);
                useRubout = random.rn2(4);
            } else {
                next = currentSeed % length;
                currentSeed = Math.imul(currentSeed, 31) >>> 0;
                currentSeed %= BUFSZ - 1;
                useRubout = currentSeed & 3;
            }

            const character = String.fromCharCode(bytes[next]);
            if (character === ' ') continue;
            if (SMALL_PUNCTUATION.includes(character)) {
                bytes[next] = ' '.charCodeAt(0);
                continue;
            }

            const replacements = useRubout ? RUBOUTS.get(character) : null;
            if (!replacements) {
                bytes[next] = '?'.charCodeAt(0);
                continue;
            }

            let replacementIndex;
            if (!currentSeed) {
                replacementIndex = random.rn2(replacements.length);
            } else {
                currentSeed = Math.imul(currentSeed, 31) >>> 0;
                currentSeed %= BUFSZ - 1;
                replacementIndex = currentSeed % replacements.length;
            }
            bytes[next] = replacements.charCodeAt(replacementIndex);
        }
    }
    while (bytes.at(-1) === ' '.charCodeAt(0)) bytes.pop();
    return bytesText(bytes);
}

// C ref: engrave.c u_wipe_engr() (264-268). Rubs out part of whatever the hero
// is standing on. With nothing engraved there wipe_engr_at() returns before
// its first draw, so an ordinary square costs nothing.
export function u_wipe_engr(count, env = {}) {
    const { state } = engravingEnv(env);
    if (can_reach_floor(true, state))
        wipe_engr_at(state.u.ux, state.u.uy, count, false, env);
}

export function wipe_engr_at(x, y, count, magical = false, env = {}) {
    const normalized = engravingEnv(env);
    const { random, state } = normalized;
    const engraving = engr_at(x, y, state);
    if (!engraving || engraving.engr_type === HEADSTONE || engraving.nowipeout)
        return engraving;

    const onIce = is_ice(x, y, state);
    if (engraving.engr_type === BURN && !onIce
        && !(magical && !random.rn2(2))) {
        return engraving;
    }
    if (engraving.engr_type !== DUST && engraving.engr_type !== ENGR_BLOOD) {
        const bound = 1 + Math.trunc(50 / (count + 1));
        count = random.rn2(bound) ? 0 : 1;
    }

    const wiped = wipeout_text(engraving.engr_txt[0], count, 0, normalized);
    // C advances the engr_txt[actual_text] pointer past leading spaces; the
    // buffer keeps them, and save_engravings() moves the pointer back.
    const text = wiped.replace(/^ +/u, '');
    engraving.actual_text_offset = (engraving.actual_text_offset ?? 0)
        + (wiped.length - text.length);
    engraving.engr_txt[0] = text;
    if (!engraving.engr_txt[0])
        del_engr_at(x, y, state);
    return engr_at(x, y, state);
}

// C ref: engrave.c save_engravings() (1551-1580) in WRITING mode, which
// do.c save_currentstate() reaches for the insurance checkpoint. Writing
// resets every non-empty engraving's engr_txt[actual_text] to the start of
// its text buffer, so the leading spaces that wipe_engr_at() skipped become
// part of the text again; engr_txt[remembered_text] goes back to the start
// of its buffer too (engrave.c:1588), taking back the spaces
// rest_engravings() skipped. Nothing is written here: the port keeps the
// level in memory, and FREEING-mode teardown lives in save.js.
export function save_engravings(state = game) {
    for (let ep = state.head_engr ?? null; ep; ep = ep.nxt_engr) {
        if (!ep.engr_txt[0]) continue;
        if (ep.remembered_text_offset) {
            ep.engr_txt[1] = ' '.repeat(ep.remembered_text_offset) + ep.engr_txt[1];
            ep.remembered_text_offset = 0;
        }
        if (!ep.actual_text_offset) continue;
        ep.engr_txt[0] = ' '.repeat(ep.actual_text_offset) + ep.engr_txt[0];
        ep.actual_text_offset = 0;
    }
}

// C ref: engrave.c rest_engravings() (1606-1652). Each engraving read is
// pushed onto head_engr, and the chain is then reversed once, so it comes
// back in the order save_engravings() wrote it (phase2/BUGFIXES.md #30,
// 410ddee8d); `saved` is that chain, or an array of its engravings, head
// first. A level file holds each text buffer from its
// start, leading spaces included (save_engravings() writes it that way);
// reading it back skips those spaces again for the actual and remembered
// texts and marks the engraving finished at the current turn. The port
// keeps the chain in memory, so each buffer is the text with
// actual_text_offset (remembered_text_offset) spaces in front of it; the
// next save_engravings() puts them back.
export function rest_engravings(saved, state = game) {
    state.head_engr = null;
    rest_push_each(saved, (ep) => {
        ep.nxt_engr = state.head_engr;
        state.head_engr = ep;
        const buffer = ' '.repeat(ep.actual_text_offset ?? 0)
            + (ep.engr_txt[0] ?? '');
        const text = buffer.replace(/^ +/u, '');
        ep.engr_txt[0] = text;
        ep.actual_text_offset = buffer.length - text.length;
        if (typeof ep.engr_txt[1] === 'string')
        {
            const memory = ' '.repeat(ep.remembered_text_offset ?? 0) + ep.engr_txt[1];
            ep.engr_txt[1] = memory.replace(/^ +/u, '');
            ep.remembered_text_offset = memory.length - ep.engr_txt[1].length;
        }
        ep.engr_time = state.moves;
    }, 'nxt_engr');
    // Reverse the pushed chain back into saved order (engrave.c:1641-1651).
    let prev = null;
    for (let cur = state.head_engr, next; cur; cur = next) {
        next = cur.nxt_engr;
        cur.nxt_engr = prev;
        prev = cur;
    }
    state.head_engr = prev;
}

// C ref: engrave.c sanitize_engravings() (1498-1505). While loading bones,
// clean each engraving's actual text, which could otherwise disrupt the
// player's terminal when displayed.
export function sanitize_engravings(state = game) {
    for (let ep = state.head_engr ?? null; ep; ep = ep.nxt_engr)
        ep.engr_txt[0] = sanitize_name(ep.engr_txt[0], state);
}

// C ref: engrave.c rloc_engr() (1667-1681). The caller refreshes the old square;
// relocation preserves the linked engraving and redraws only its new location.
export function rloc_engr(ep, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    let tx, ty, tryct = 200;
    do {
        if (--tryct < 0) return;
        tx = random.rn2(COLNO - 3) + 2; // C rn1(n, base) is rn2(n) + base.
        ty = random.rn2(ROWNO);
    } while (engr_at(tx, ty, state)
        || !goodpos(tx, ty, null, NO_MM_FLAGS, { ...env, state, random }));
    ep.engr_x = tx;
    ep.engr_y = ty;
    (env.redraw ?? newsym)(tx, ty, state);
}

// C ref: engrave.c:1626-1640. Return the source header/count/size output parameters.
export function engr_stats(headerFormat, state = game) {
    let count = 0, size = 0;
    for (let entry = state.head_engr; entry; entry = entry.nxt_engr) {
        count++;
        size += memoryLayout.engr + entry.engr_alloc;
    }
    return { header: headerFormat.replace('%ld', String(memoryLayout.engr)), count, size };
}

// C ref: engrave.c engraving_sanity_check() (1523-1548). No engraving may
// exist on the Planes of Air or Water, off the map, or on terrain that cannot
// hold one: pool, lava, air, or anything ACCESSIBLE() rejects.
export async function engraving_sanity_check(state = game) {
    const head = state.head_engr ?? null;
    if (head && (Is_airlevel(state.u.uz, state)
                 || Is_waterlevel(state.u.uz, state))) {
        await impossible('engraving sanity: on plane of air/water', state);
        return;
    }

    for (let ep = head; ep; ep = ep.nxt_engr) {
        const x = ep.engr_x, y = ep.engr_y;

        if (!isok(x, y)) {
            await impossible(`engraving sanity: !isok <${x},${y}>`, state);
            continue;
        }
        // C's SURFACE_AT(x, y) is surface_typ(levl[x][y]).
        const levtyp = surface_typ(state.level.at(x, y));
        if (is_pool_or_lava(x, y, state) || IS_AIR(levtyp)
            || !ACCESSIBLE(levtyp)) {
            await impossible('engraving sanity: illegal surface '
                + `(${levtyp}: "${surface(x, y, state)}")`, state);
            continue;
        }
    }
}
