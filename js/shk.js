// Shop admission, entry/departure, pricing, pickup billing, itemized payment,
// bill-object lifecycle, remembered-price queries, shopkeeper pursuit, and
// shopkeeper movement, shopkeeper settlement, and Kops dismissal.
// C refs: shk.c inhishop(), inside_shop(), shop_keeper(), u_entered_shop(),
// u_left_shop(), call_kops(), makekops(), getprice(), get_cost(),
// get_cost_of_shop_item(), gem_learned(),
// append_price_quote(), contained_gold(), check_unpaid(), make_happy_shk(),
// angry_shk_exists(), make_happy_shoppers(),
// use_unpaid_trapobj(), costly_spot(),
// shop_object(), shk_owns(), mon_owns(), shk_your(), shk_move(),
// shk_fixes_damage(), repair_damage(), fix_shop_damage(), litter_getpos(),
// litter_scatter(), litter_newsyms(), discard_damage_struct(), and the
// end-of-game cleanup chain next_shkp(),
// rile_shk(), kops_gone(), hot_pursuit(), onbill(), clear_unpaid(), clear_no_charge(), setpaid(),
// inherits() and paybill().

import {
    A_CHA,
    A_WIS,
    ACID_RES,
    ARM,
    ARTICLE_THE,
    BILLSZ,
    BOLT_LIM,
    MIGR_APPROX_XY,
    CANDLESHOP,
    ANY_SHOP,
    ACH_SHOP,
    BUFSZ,
    COLD_RES,
    COST_CONTENTS,
    COST_SINGLEOBJ,
    CONTAINED_TOO,
    DISINT_RES,
    ECMD_CANCEL,
    GETOBJ_EXCLUDE,
    GETOBJ_NOFLAGS,
    GETOBJ_SUGGEST,
    ECMD_OK,
    ECMD_TIME,
    D_BROKEN,
    D_CLOSED,
    ESHK,
    EYE,
    G_GONE,
    HEAD,
    helpless,
    HUNGRY,
    ismnum,
    IS_DOOR,
    IS_ROOM,
    IS_WALL,
    LL_ACHIEVE,
    LOW_PM,
    MAXULEV,
    MENU_TRADITIONAL,
    MM_NOMSG,
    M_AP_MONSTER,
    M_AP_NOTHING,
    M_AP_TYPE,
    MS_ANIMAL,
    MS_HUMANOID,
    OBJ_BURIED,
    OBJ_CONTAINED,
    OBJ_FLOOR,
    OBJ_INVENT,
    OBJ_FREE,
    OBJ_MINVENT,
    OBJ_ONBILL,
    PICK_ANY,
    PLINE_SPEECH,
    PLINE_VERBALIZE,
    PL_NSIZ,
    PRONOUN_HALLU,
    PRONOUN_NO_IT,
    ROWNO,
    REPAIR_DELAY,
    COLNO,
    HAND,
    NECK,
    RLOC_MSG,
    RLOC_NOMSG,
    ROOMOFFSET,
    SELL_DONTSELL,
    SELL_NORMAL,
    SHOPBASE,
    SVALL,
    BEAR_TRAP,
    LANDMINE,
    HOLE,
    PIT,
    SPIKED_PIT,
    ZAP_POS,
    TT_PIT,
    FIRE_RES,
    POISON_RES,
    SHOCK_RES,
    SLEEP_RES,
    STONE_RES,
    TELEPAT,
    TELEPORT,
    TELEPORT_CONTROL,
    Upolyd,
    W_QUIVER,
    W_SWAPWEP,
    plur,
    u_at,
} from './const.js';
import { isok } from './cmd_isok.js';
import { acurr, adjalign, exercise } from './attrib.js';
import { arti_cost } from './artifact.js';
import { y_n, yn_function } from './cmd.js';
import { bot, map_invisible_async, newsym, newsym_async } from './display.js';
import{obj_to_glyph}from'./display.js';
import { assign_level, depth, ledger_no, mapseen_room, on_level } from './dungeon.js';
import { migrate_to_level } from './dog.js';
import { um_dist, unleash_all } from './apply.js';
import { drop_upon_death } from './bones.js';
import { game } from './gstate.js';
import { del_engr_at } from './engrave.js';
import { getpos } from './getpos.js';
import { intrinsic_possible } from './eat.js';
import {
    dist2, textBytes, online2, sgn, s_suffix, strncmpi,
    truncateByteString, upstart,
} from './hacklib.js';
import { mattacku } from './mhitu.js';
import { PM_GRID_BUG } from './monsters.js';
import { inv_cnt, nh_delay_output } from './hack.js';
import {
    add_to_minv,
    addinv,
    carrying,
    count_contents,
    count_unpaid,
    currency,
    freeinv,
    getobj,
    money_cnt,
    INVLET_BASIC,
    merge_choice,
    obfree,
    obj_extract_self,
    o_on,
    update_inventory,
    sobj_at,
    xprname,
} from './invent.js';
import { record_achievement } from './insight.js';
import { get_obj_location } from './light.js';
import {
    angry_guards, mnearto, mnexto, mongone_async, pacify_guards, wake_nearto,
} from './mon.js';
import { search_special } from './mkroom.js';
import {
    carried,
    bill_dummy_object,
    dealloc_obj,
    hasContents,
    isCandle,
    is_pick,
    newObject,
    next_ident,
    newomid,
    objectType,
    splitobj,
    weight,
    mksobj,
    place_object,
    remove_object,
} from './mkobj.js';
import {
    AGATE,
    AMBER,
    AMETHYST,
    AMULET_CLASS,
    ARMOR_CLASS,
    BALL_CLASS,
    BAG_OF_TRICKS,
    BRASS_LANTERN,
    CANDELABRUM_OF_INVOCATION,
    CAN_OF_GREASE,
    CRYSTAL_BALL,
    DRUM_OF_EARTHQUAKE,
    EXPENSIVE_CAMERA,
    CHAIN_CLASS,
    BLACK_OPAL,
    CHRYSOBERYL,
    COIN_CLASS,
    CORPSE,
    CITRINE,
    DUNCE_CAP,
    DIAMOND,
    DWARVISH_MATTOCK,
    EMERALD,
    EGG,
    FLUORITE,
    FOOD_CLASS,
    GEM_CLASS,
    GEMSTONE,
    GLASS,
    FIRST_GLASS_GEM,
    FIRST_REAL_GEM,
    JADE,
    JACINTH,
    JASPER,
    JET,
    LARGE_BOX,
    MAGIC_FLUTE,
    MAGIC_LAMP,
    MAGIC_MARKER,
    MIRROR,
    OIL_LAMP,
    OPAL,
    POTION_CLASS,
    POT_OIL,
    POT_WATER,
    PICK_AXE,
    RUBY,
    RING_CLASS,
    SAPPHIRE,
    SCROLL_CLASS,
    SPBOOK_CLASS,
    STRANGE_OBJECT,
    TIN,
    TOPAZ,
    TINNING_KIT,
    TOOL_CLASS,
    WAND_CLASS,
    WEAPON_CLASS,
    HORN_OF_PLENTY,
    AQUAMARINE,
    LEASH,
    LAND_MINE,
    BEARTRAP,
    BOULDER,
    ROCK,
} from './objects.js';
import {
    PM_KEYSTONE_KOP,
    PM_ELF,
    PM_KOP_KAPTAIN,
    PM_KOP_LIEUTENANT,
    PM_KOP_SERGEANT,
    PM_KNIGHT,
    PM_ROGUE,
    PM_TOURIST,
    S_KOP,
} from './monsters.js';
import {
    haseyes,
    has_head,
    is_demon,
    is_elf,
    is_human,
    is_silent,
    is_vampire,
    locomotion,
    passes_walls,
    nolimbs,
    noit_mhim,
    noit_mhis,
    pronoun_gender,
    resist_conflict,
    unique_corpstat,
    type_is_pname,
} from './mondata.js';
import { Hello } from './role_init.js';
import { genders } from './roles.js';
import { in_rooms } from './rooms.js';
import { move_special } from './priest.js';
import { holetime } from './dig.js';
import { SHTYPES } from './shtypes_data.js';
import { makeplural } from './fruit.js';
import { m_at } from './monst.js';
import { deltrap, trapname, t_at } from './trap.js';
import { closed_door } from './monmove.js';
import { picking_at } from './lock.js';
import { block_point, m_canseeu } from './vision.js';
import { stop_occupation } from './allmain.js';
import { placebc, unplacebc_async } from './ball.js';
import { makemon_runtime } from './makemon_create.js';
import { enexto } from './teleport.js';
import { m_next2u } from './mhitu.js';
import { body_part, mbodypart, poly_gender } from './polyself.js';
import {
    impossible, impossible_printer, livelog_printf, verbalize, youHear, youFeel,
} from './pline.js';
import { growl, set_voice, yelp } from './sounds.js';
import { is_izchak, saleable, shkname, Shknam } from './shknam.js';
import {
    printQueued,
    ttyNorep,
    ttyPline,
} from './tty_message.js';
import { tty_wait_synch } from './tty_rawprint.js';
import { note_unported } from './unported.js';
import { finish_steps, sync_impossible } from './source_steps.js';
import {
    findgold, mdrop_special_objs, mpickobj, remove_worn_item,
} from './steal.js';
import { discover_object, observe_object } from './o_init.js';
import { Monnam, a_monnam, x_monnam, y_monnam } from './do_name.js';
import { coreRandom, rn2, rnd } from './rng.js';
import { obj_stop_timers } from './timeout.js';
import { ansimpleoname, Doname2, donameFresh, paydoname, safe_qbuf,
    obj_typename, simpleonames, the_unique_pm, thesimpleoname, The, the, xnameFresh } from './objnam.js';
import { hidden_gold } from './vault.js';
import { cansee } from './vision.js';
import { add_menu_heading, select_menu } from './windows.js';
import { displayTtyMenuTextWindow } from './tty_menu.js';
import { canseemon, canspotmon, sensemon } from './display.js';
import { choose_stairs_steps } from './wizard.js';
import { setnotworn } from './worn.js';
import {
    Blind, Conflict, Deaf, Displaced, EDetect_monsters, ETelepat, Fast,
    HDetect_monsters, HTelepat, Invis, Passes_walls,
} from './youprop.js';

// Reset the C process statics before startup or saved-game restoration.
export function shk_globals_init(state = game) {
    // shk.c's statics empty_shops[] and pickmovetime (js/gstate.js).
    state.shk_empty_shops = new Array(5).fill(0);
    state.shk_pickmovetime = 0;
    // decl.c:720-721 initializes these shk.c globals before any sale. The
    // startup caller runs this once for each new game; sellobj_state() then
    // changes them together for deliberate sales and container operations.
    state.gs ??= {};
    state.gs.sell_response = 'a';
    state.gs.sell_how = SELL_NORMAL;
}

// C ref: shk.c await money2mon() (157-184). Transfer an exact gold stack from the
// hero's inventory to a monster. The diagnostic branches are impossible in a
// valid payment.
export async function money2mon(monster, amount, state = game) {
    const gold = findgold(state.invent);
    const payment = Math.trunc(amount);
    if (payment <= 0) {
        await impossible(
            `${amount ? 'negative' : 'zero'} payment in money2mon!`, state);
        return 0;
    }
    if (!gold || gold.quan < payment) {
        await impossible(`Paying without ${gold ? 'enough' : ''} gold?`, state);
        return 0;
    }

    let paid = gold;
    if (gold.quan > payment)
        paid = await splitobj(gold, payment, { state });
    else if (gold.owornmask)
        await remove_worn_item(gold, false, state);
    await freeinv(paid, { state });
    add_to_minv(monster, paid, { state });
    state.disp ??= {};
    state.disp.botl = true;
    return payment;
}

// C ref: shk.c money2u() (186-212). Transfer gold from a monster's inventory
// to the hero, merging it when possible and dropping it when all ordinary
// inventory letters are occupied.
export async function money2u(monster, amount, state = game) {
    const gold = findgold(monster.minvent);
    const payment = Math.trunc(amount);
    if (payment <= 0) {
        await impossible(
            `${amount ? 'negative' : 'zero'} payment in money2u!`, state);
        return;
    }
    if (!gold || gold.quan < payment) {
        // C formats a_monnam(monster) while building an impossible() message;
        // the diagnostic is discarded here because this path is invalid.
        await impossible(
            `${a_monnam(monster, { state })} paying without ${gold ? 'enough' : ''} gold?`,
            state);
        return;
    }

    let paid = gold;
    if (gold.quan > payment)
        paid = await splitobj(gold, payment, { state });
    await obj_extract_self(paid, { state });

    if (!merge_choice(state.invent, paid, state)
        && inv_cnt(false, state) >= INVLET_BASIC) {
        await ttyPline('You have no room for the gold!', state);
        const { dropy } = await import('./do.js');
        await dropy(paid, { state });
    } else {
        await addinv(paid, { state });
        state.disp ??= {};
        state.disp.botl = true;
    }
}

// C ref: shk.c shkgone() (235-270). Remove the keeper's damage records and
// shop-room record, clear floor charges, and settle its bill when applicable.
export function shkgone(monster, state = game) {
    const eshk = monster.mextra.eshk;
    const room = mapseen_room(eshk.shoproom - ROOMOFFSET, state);

    if (on_level(eshk.shoplevel, state.u.uz)) {
        discard_damage_owned_by(monster, state);
        room.resident = null;
        if (!search_special(ANY_SHOP, state)) {
            state.level.flags ??= {};
            state.level.flags.has_shop = false;
        }

        for (let x = room.lx; x <= room.hx; ++x) {
            for (let y = room.ly; y <= room.hy; ++y) {
                for (let obj = state.level.objects[x][y]; obj;
                    obj = obj.nexthere) {
                    obj.no_charge = false;
                }
            }
        }

        const shops = state.u.ushops ?? [];
        const index = shops.findIndex(
            (roomno) => Math.trunc(roomno ?? 0) === eshk.shoproom,
        );
        if (index >= 0) {
            setpaid(monster, state);
            eshk.bill_p = null;
            for (let i = index; i + 1 < shops.length; ++i)
                shops[i] = shops[i + 1] ?? 0;
            if (shops.length) shops[shops.length - 1] = 0;
        }
    }
}

// C ref: shk.c set_residency() (272-278). Update the resident pointer only
// when the shopkeeper's home level is the current level.
export function set_residency(shopkeeper, zero_out, state = game) {
    const eshk = shopkeeper.mextra.eshk;
    if (on_level(eshk.shoplevel, state.u.uz)) {
        // C decl.c aliases subrooms into the second half of svr.rooms[].
        // Resolve that index through the persisted parent-room graph in JS.
        mapseen_room(eshk.shoproom - ROOMOFFSET, state).resident = zero_out
            ? null : shopkeeper;
    }
}

// C ref: shk.c replshk() (280-288). Replace a shopkeeper's monster record
// while keeping the room resident and any active bill pointer aligned.
export function replshk(oldShopkeeper, newShopkeeper, state = game) {
    const oldEshk = oldShopkeeper.mextra.eshk;
    const newEshk = newShopkeeper.mextra.eshk;
    mapseen_room(newEshk.shoproom - ROOMOFFSET, state).resident = newShopkeeper;
    if (inhishop(oldShopkeeper, state)
        && state.u.ushops?.[0] === oldEshk.shoproom) {
        newEshk.bill_p = newEshk.bill ?? [];
    }
}

// C ref: shk.c restshk() (290-308). Restore the bill-array pointer and, for a
// ghostly shopkeeper, move its home level and pacify it when it is not the
// same player recorded as its customer.
export function restshk(shopkeeper, ghostly, state = game) {
    if (state.u.uz.dlevel) {
        const eshk = shopkeeper.mextra.eshk;
        if (eshk.bill_p !== -1000)
            eshk.bill_p = eshk.bill ?? [];
        if (ghostly) {
            assign_level(eshk.shoplevel, state.u.uz);
            if (!shopkeeper.mpeaceful
                && strncmpi(
                    eshk.customer ?? '',
                    state.plname ?? '',
                    PL_NSIZ,
                ) !== 0) {
                pacify_shk(shopkeeper, true);
            }
        }
    }
}

// C ref: shk.c inhishop().
export function inhishop(shopkeeper, state) {
    const extension = shopkeeper?.mextra?.eshk;
    return Boolean(extension
        && on_level(extension.shoplevel, state.u?.uz)
        && in_rooms(
            shopkeeper.mx,
            shopkeeper.my,
            SHOPBASE,
            state,
        ).includes(extension.shoproom));
}

// C ref: shk.c tended_shop() (1117-1123).
export function tended_shop(sroom, state) {
    const mtmp = sroom?.resident;
    return mtmp ? inhishop(mtmp, state) : false;
}

// C ref: shk.c noisy_shop() (1125-1133).
export async function noisy_shop(sroom, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const mtmp = sroom?.resident;
    if (mtmp && inhishop(mtmp, state)) {
        await wake_nearto(mtmp.mx, mtmp.my, 11 * 11, rawEnv);
    }
}

// C ref: shk.c addupbill() (496-507).  bill_p is the active C bill array;
// billct, rather than the array length, determines which entries contribute.
export function addupbill(shopkeeper) {
    const eshk = shopkeeper.mextra.eshk;
    const bill = eshk.bill_p ?? [];
    let total = 0;
    for (let index = 0; index < Math.trunc(eshk.billct); ++index) {
        const entry = bill[index];
        total += entry.price * entry.bquan;
    }
    return total;
}

// C ref: shk.c make_angry_shk() (1470-1490).  The caller supplies the
// shopkeeper's former coordinates for C compatibility; the source marks both
// unused, so settlement and pursuit depend only on the initialized ESHK.
export async function make_angry_shk(
    shopkeeper, ox, oy, state = game, rawEnv = {},
) {
    void ox;
    void oy;
    const eshk = shopkeeper.mextra.eshk;
    if (eshk.billct || eshk.debit || eshk.loan || eshk.credit) {
        eshk.robbed += addupbill(shopkeeper) + eshk.debit + eshk.loan;
        eshk.robbed -= eshk.credit;
        if (eshk.robbed < 0) eshk.robbed = 0;
        setpaid(shopkeeper, state);
    }

    const env = { ...rawEnv, state };
    const message = rawEnv.message ?? ttyPline;
    await message(
        `${Shknam(shopkeeper, state, env)} ${NOTANGRY(shopkeeper)
            ? 'gets angry' : 'is furious'}!`,
        state,
        env,
    );
    hot_pursuit(shopkeeper, state);
}

// C ref: shk.c call_kops() (510-567). Soundeffect() is a no-op with the
// recorder's nosound backend; Kops generation is implemented by makekops().
async function call_kops(
    shopkeeper,
    nearshop,
    state = game,
    { message = ttyPline } = {},
) {
    if (!shopkeeper) return;

    const deaf = Deaf(state.u);
    if (!deaf) await message('An alarm sounds!', state);

    const mvitals = state.mvitals ?? state.svm?.mvitals ?? [];
    const gone = (mnum) => Boolean((mvitals[mnum]?.mvflags ?? 0) & G_GONE);
    const nokops = gone(PM_KEYSTONE_KOP)
        && gone(PM_KOP_SERGEANT)
        && gone(PM_KOP_LIEUTENANT)
        && gone(PM_KOP_KAPTAIN);

    if (!await angry_guards(deaf, { state, message }) && nokops) {
        if (state.flags?.verbose && !deaf)
            await message('But no one seems to respond to it.', state);
        return;
    }
    if (nokops) return;

    const { x: sx, y: sy } = await finish_steps(
        choose_stairs_steps(true, state), impossible_printer(state));

    if (nearshop) {
        if (state.flags?.verbose)
            await message('The Keystone Kops appear!', state);
        await makekops({ x: state.u.ux, y: state.u.uy }, state, { message });
        return;
    }
    if (state.flags?.verbose)
        await message('The Keystone Kops are after you!', state);
    if (isok(sx, sy))
        await makekops({ x: sx, y: sy }, state, { message });
    await makekops({ x: shopkeeper.mx, y: shopkeeper.my }, state, { message });
}

// C ref: shk.c makekops() (5113-5137). Keep the mutable origin coordinate:
// enexto() writes each chosen square back into C's coord pointer, so the next
// Kops placement is selected around the preceding spawn.
async function makekops(mm, state = game, { message = ttyPline } = {}) {
    const count = Math.abs(depth(state.u.uz, state)) + rnd(5);
    const counts = [count, Math.trunc(count / 3) + 1,
        Math.trunc(count / 6), Math.trunc(count / 9)];
    const speciesIds = [PM_KEYSTONE_KOP, PM_KOP_SERGEANT,
        PM_KOP_LIEUTENANT, PM_KOP_KAPTAIN];

    for (let rank = 0; rank < speciesIds.length; ++rank) {
        let remaining = counts[rank];
        if (remaining === 0) break;
        const speciesId = speciesIds[rank];
        if ((state.mvitals[speciesId].mvflags & G_GONE) !== 0) continue;

        while (remaining-- > 0) {
            const coordinate = enexto(mm.x, mm.y, state.mons[speciesId], { state });
            if (!coordinate) continue;
            mm.x = coordinate.x;
            mm.y = coordinate.y;
            // C discards makemon()'s return. The existing runtime adapter
            // completes the same Kops creation path, including its inventory.
            await makemon_runtime(state.mons[speciesId], mm.x, mm.y,
                MM_NOMSG, { state, message });
        }
    }
}

// C ref: shk.c inside_shop(). A wall, boundary square, or non-shop room is
// not strictly inside even when in_rooms() associates it with a shop.
export function inside_shop(x, y, state = game) {
    const location = state.level?.at(x, y);
    const roomno = location?.roomno ?? 0;
    const room = roomno >= ROOMOFFSET
        ? mapseen_room(roomno - ROOMOFFSET, state)
        : null;
    return room && !location.edge && room.rtype >= SHOPBASE ? roomno : 0;
}

// C ref: shk.c shop_keeper() (1052-1082). Looking up an angry keeper applies
// any missing surcharge before the caller reads the shop's state.
export function shop_keeper(roomno, state = game) {
    if (roomno < ROOMOFFSET) return null;
    const resident = mapseen_room(roomno - ROOMOFFSET, state)?.resident;
    if (resident) {
        if (!resident.mextra?.eshk) {
            note_unported('pline.c impossible');
            return null;
        }
        if (!resident.mpeaceful && !resident.mextra.eshk.surcharge)
            rile_shk(resident);
    }
    return resident ?? null;
}

// C ref: shk.c shopdig() (5019-5110). Starting downward digging warns a
// speaking keeper; falling through a shop floor lets an indebted nearby keeper
// relocate next to the hero and take inventory that is not worn, leashed, or
// the wand currently being used.
export async function shopdig(fall, state = game, rawEnv = {}) {
    const message = rawEnv.message ?? ttyPline;
    const random = rawEnv.random ?? coreRandom;
    const env = { ...rawEnv, state, message, random };
    const shkp = shop_keeper(state.u?.ushops?.[0] ?? 0, state);
    if (!shkp) return;
    if (!inhishop(shkp, state)) {
        if (state.urole?.mnum === PM_KNIGHT) {
            await message(youFeel('like a common thief.', state), state, env);
            adjalign(-sgn(state.u.ualign.type), state);
        }
        return;
    }

    // 0 cannot speak, 1 makes animal noises, and 2 speaks.
    let lang = 0;
    if (!helpless(shkp) && !is_silent(shkp.data)) {
        if (shkp.data.msound <= MS_ANIMAL) lang = 1;
        else if (shkp.data.msound >= MS_HUMANOID) lang = 2;
    }

    if (!fall) {
        if (lang === 2 && !Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            if (state.u.utraptype === TT_PIT) {
                await verbalize(
                    `Be careful, ${state.flags?.female ? 'madam' : 'sir'}, or you might fall through the floor.`,
                    state,
                    env,
                );
            } else {
                await verbalize(
                    `${state.flags?.female ? 'Madam' : 'Sir'}, do not damage the floor here!`,
                    state,
                    env,
                );
            }
        }
        if (state.urole?.mnum === PM_KNIGHT) {
            await message(youFeel('like a common thief.', state), state, env);
            adjalign(-sgn(state.u.ualign.type), state);
        }
    } else if (!um_dist(shkp.mx, shkp.my, 5, state)
        && !helpless(shkp)
        && (shkp.mextra.eshk.billct || shkp.mextra.eshk.debit)) {
        let grabs = 'grabs';
        if (nolimbs(shkp.data)) grabs = 'knocks off';

        if (!m_next2u(shkp, state)) {
            await mnexto(shkp, RLOC_MSG, env);
            if (!m_next2u(shkp, state)) {
                if (lang === 2) {
                    await message(
                        `${Shknam(shkp, state)} curses you in anger and frustration!`,
                        state,
                        env,
                    );
                } else if (lang === 1) {
                    await growl(shkp, state, random);
                }
                rile_shk(shkp);
                return;
            }
            await message(
                `${Shknam(shkp, state)} ${makeplural(locomotion(shkp.data, 'leap'))}, and ${grabs} your backpack!`,
                state,
                env,
            );
        } else {
            await message(`${Shknam(shkp, state)} ${grabs} your backpack!`, state, env);
        }

        for (let obj = state.invent; obj;) {
            const next = obj.nobj;
            if (((obj.owornmask ?? 0) & ~(W_SWAPWEP | W_QUIVER)) !== 0
                || (obj === state.uswapwep && state.u.twoweap)
                || (obj.otyp === LEASH && obj.leashmon)
                || obj === state.current_wand) {
                obj = next;
                continue;
            }
            await setnotworn(obj, env);
            await freeinv(obj, env);
            subfrombill(obj, shkp, state, env);
            add_to_minv(shkp, obj, env);
            obj = next;
        }
    }
}

// C ref: shk.c shkcatch() (4362-4401).  A thrown pick can be intercepted
// before bhit() reaches the square's ordinary terrain handling.  The C
// return is the keeper that caught the object, so this owner performs the
// movement, billing, pickup, and visible catch message before returning it.
export async function shkcatch(obj, x, y, state = game, rawEnv = {}) {
    const message = rawEnv.message ?? ttyPline;
    const shkp = shop_keeper(inside_shop(x, y, state), state);
    if (!shkp || !inhishop(shkp, state)) return null;

    const eshk = shkp.mextra.eshk;
    if (helpless(shkp)
        || (eshk.shoproom === (state.u?.ushops?.[0] ?? 0)
            && inside_shop(state.u.ux, state.u.uy, state))
        || dist2(shkp.mx, shkp.my, x, y) >= 3
        || (shkp.mx === x && shkp.my === y)) {
        return null;
    }

    const moved = await printQueued(mnearto(shkp, x, y, true, RLOC_NOMSG, {
        ...rawEnv,
        state,
    }));
    if (moved === 2 && !Deaf(state.u) && !muteshk(shkp)) {
        set_voice(shkp, 0, 80, 0, state);
        await verbalize('Out of my way, scum!', state);
    }
    if (cansee(x, y, state)) {
        await message(
            `${Shknam(shkp, state)} nimbly`
                + `${x === shkp.mx && y === shkp.my ? '' : ' reaches over and'}`
                + ` catches ${the(xnameFresh(obj, state), state)}.`,
            state,
            rawEnv,
        );
        if (!canspotmon(shkp, state)) await map_invisible_async(x, y, state);
        await nh_delay_output(state);
        // mark_synch() only flushes the C terminal stream and has no state;
        // the async message/flush above preserves the observable order.
    }
    subfrombill(obj, shkp, state, rawEnv);
    mpickobj(shkp, obj, { ...rawEnv, state });
    return shkp;
}

// C ref: shk.c find_objowner() (1084-1114). The caller supplies the object's
// current location because the object's stored coordinates may be stale while
// sanity checking. Used-up objects have no useful coordinates, so search every
// shopkeeper whose bill still contains them; other objects check every shop
// room at the location and retain the first keeper as a fallback owner.
export function find_objowner(obj, x, y, state = game) {
    let defaultShopkeeper = null;
    if (obj.where === OBJ_ONBILL) {
        for (let shopkeeper = next_shkp(
            shopkeeperList(state), true, state,
        ); shopkeeper; shopkeeper = next_shkp(
            shopkeeper.nmon, true, state,
        )) {
            if (onshopbill(obj, shopkeeper, true)) return shopkeeper;
        }
    } else {
        const rooms = in_rooms(x, y, SHOPBASE, state);
        for (const roomno of rooms) {
            const shopkeeper = shop_keeper(roomno, state);
            if (!shopkeeper) continue;
            if (onshopbill(obj, shopkeeper, true)) return shopkeeper;
            if (!defaultShopkeeper) defaultShopkeeper = shopkeeper;
        }
    }
    return defaultShopkeeper;
}

// C ref: shk.c u_left_shop() (579-625). The empty-leavestring boundary warning
// runs after the hero moves; an indebted departure reaches rob_shop().
export async function u_left_shop(
    leavestring,
    newlev,
    state = game,
    { message = ttyPline } = {},
) {
    const left = Array.from(leavestring ?? []).filter(Boolean);
    const from = state.level?.at(state.u?.ux0, state.u?.uy0);
    const to = state.level?.at(state.u?.ux, state.u?.uy);
    if (!left.length) {
        if (!to?.edge) return;
        if (from?.edge) return;
    }

    const roomno = left[0] ?? Math.trunc(state.u?.ushops0?.[0] ?? 0);
    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper) return;
    if (!inhishop(shopkeeper, state)) return;
    const extension = shopkeeper.mextra.eshk;
    if (!extension.billct) {
        if (!extension.debit) return;
    }
    // C's no-leavestring branch warns the debtor at the boundary and returns;
    // an explicit leavestring departure skips that warning and reaches
    // rob_shop() below.
    if (!left.length && !muteshk(shopkeeper)) {
        const notUpset = !extension.surcharge;
        if (!Deaf(state.u)) {
            // SetVoice has no effect in the recorder's tty build; preserve its
            // source position before verbalize() prints the boundary warning.
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(
                `${state.plname ?? ''}!  ${notUpset
                    ? 'Please pay before leaving.'
                    : "Don't you leave without paying!"}`,
                state,
                { message },
            );
        } else {
            await message(
                `${Shknam(shopkeeper, state)} ${notUpset
                    ? 'points out'
                    : 'makes it clear'} that you need to pay before leaving${notUpset
                    ? '.'
                    : '!'}`,
                state,
            );
        }
        return;
    }
    if (await rob_shop(shopkeeper, state, { message })) {
        await call_kops(
            shopkeeper,
            !newlev && Boolean(from?.edge),
            state,
            { message },
        );
    }
}

// C ref: shk.c block_door() (5791-5821). The caller supplies the message
// operation because the C helper prints before returning TRUE.
export async function block_door(x, y, state = game, { message = ttyPline } = {}) {
    const roomno = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    if (roomno < ROOMOFFSET || !IS_SHOP(roomno - ROOMOFFSET, state)) return false;
    if (!IS_DOOR(state.level?.at(x, y)?.typ)) return false;
    if (roomno !== (state.u?.ushops?.[0] ?? 0)) return false;
    const shopkeeper = shop_keeper(roomno, state);
    const extension = shopkeeper?.mextra?.eshk;
    if (!shopkeeper || !inhishop(shopkeeper, state) || !extension
        || shopkeeper.mx !== extension.shk.x
        || shopkeeper.my !== extension.shk.y
        || extension.shd.x !== x || extension.shd.y !== y
        || helpless(shopkeeper)
        || !(extension.debit || extension.billct || extension.robbed)) {
        return false;
    }
    await message(
        `${Shknam(shopkeeper, state)}${Invis(state.u) ? ' senses your motion and' : ''} blocks your way!`,
        state,
    );
    return true;
}

// C ref: shk.c block_entry() (5823-5858). This is the matching shop-entry
// guard for a broken door at the hero's current square.
export async function block_entry(x, y, state = game, { message = ttyPline } = {}) {
    const source = state.level?.at(state.u?.ux, state.u?.uy);
    const sourceMask = source?.flags ?? 0;
    if (!IS_DOOR(source?.typ) || sourceMask !== D_BROKEN) return false;
    const roomno = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    if (roomno < ROOMOFFSET || !IS_SHOP(roomno - ROOMOFFSET, state)) return false;
    const shopkeeper = shop_keeper(roomno, state);
    const extension = shopkeeper?.mextra?.eshk;
    if (!shopkeeper || !inhishop(shopkeeper, state) || !extension
        || extension.shd.x !== state.u.ux || extension.shd.y !== state.u.uy
        || shopkeeper.mx !== extension.shk.x
        || shopkeeper.my !== extension.shk.y
        || helpless(shopkeeper)
        || !(x === extension.shk.x - 1 || x === extension.shk.x + 1
            || y === extension.shk.y - 1 || y === extension.shk.y + 1)
        || !(Invis(state.u)
            || carrying(PICK_AXE, state)
            || carrying(DWARVISH_MATTOCK, state)
            || state.u.usteed)) return false;
    await message(
        `${Shknam(shopkeeper, state)}${Invis(state.u) ? ' senses your motion and' : ''} blocks your way!`,
        state,
    );
    return true;
}

// C ref: shk.c cad() (5908-5934). pick_pick() uses only the ordinary,
// unquoted result, but keep the alternate formatting arm in source order.
function cad(altusage, state = game) {
    let result;
    switch (is_demon(state.youmonst?.data) ? 3 : poly_gender(state)) {
    case 0:
        result = 'cad';
        break;
    case 1:
        result = 'minx';
        break;
    case 2:
        result = 'beast';
        break;
    case 3:
        result = 'fiend';
        break;
    default:
        sync_impossible('cad: unknown gender', state);
        result = 'thing';
        break;
    }
    return altusage ? `"${upstart(result)}!  `
        : result;
}

// C ref: shk.c pick_pick() (921-949). Removing a pick from a container is
// one turn's shopkeeper feedback at most, even when a sack contains many.
// Its static pickmovetime is state.shk_pickmovetime.

export async function pick_pick(
    obj,
    state = game,
    { message = ttyPline } = {},
) {
    if (obj.unpaid || !is_pick(obj, state)) return;

    const shopkeeper = shop_keeper(state.u?.ushops?.[0] ?? 0, state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return;

    const moves = Math.trunc(state.moves ?? state.svm?.moves ?? 0);
    if (moves !== state.shk_pickmovetime) {
        if (!Deaf(state.u) && !muteshk(shopkeeper)) {
            set_voice(shopkeeper, 0, 80, 0, state);
            state.gp.pline_flags |= PLINE_VERBALIZE;
            try {
                await message(
                    `"You sneaky ${cad(false, state)}!  Get out of here with that pick!"`,
                    state,
                );
            } finally {
                state.gp.pline_flags &= ~(PLINE_SPEECH | PLINE_VERBALIZE);
            }
        } else {
            await message(
                `${Shknam(shopkeeper, state)} ${haseyes(shopkeeper.data)
                    ? 'glares at' : 'is dismayed because of'} your pick!`,
                state,
            );
        }
    }
    state.shk_pickmovetime = moves;
}

function shopkeeperList(state) {
    return state.level?.monlist ?? state.fmon ?? null;
}

// C ref: shk.c same_price() (955-987). The bill entries must belong to the
// same keeper and quote the same price before inventory.c can merge them.
export function same_price(obj1, obj2, state = game) {
    let shkp1;
    let shkp2;
    let bp1 = null;
    let bp2 = null;

    for (shkp1 = next_shkp(shopkeeperList(state), true, state);
        shkp1;
        shkp1 = next_shkp(shkp1.nmon, true, state)) {
        bp1 = onbill(obj1, shkp1, true);
        if (bp1) break;
    }

    if (shkp1 && (bp2 = onbill(obj2, shkp1, true))) {
        shkp2 = shkp1;
    } else {
        for (shkp2 = next_shkp(shopkeeperList(state), true, state);
            shkp2;
            shkp2 = next_shkp(shkp2.nmon, true, state)) {
            bp2 = onbill(obj2, shkp2, true);
            if (bp2) break;
        }
    }

    if (!bp1 || !bp2) {
        sync_impossible('same_price: object wasn\'t on any bill!', state);
        return false;
    }
    return shkp1 === shkp2 && bp1.price === bp2.price;
}

// C ref: shk.c shop_debt() (990-998). The report includes every active bill
// entry and the keeper's debit, but deliberately ignores robbed merchandise.
export function shop_debt(eshkp) {
    let debt = eshkp.debit;
    const bill = eshkp.bill_p ?? [];
    for (let index = 0; index < Math.trunc(eshkp.billct); ++index) {
        const entry = bill[index];
        debt += entry.price * entry.bquan;
    }
    return debt;
}

// C ref: shk.c credit_report() (627-661).  These snapshots are static in C,
// so they intentionally belong to the module rather than to a game state.
const credit_snap = [[0, 0, 0], [0, 0, 0]];

export async function credit_report(
    shopkeeper,
    idx,
    silent,
    state = game,
    { message = ttyPline } = {},
) {
    const eshk = shopkeeper.mextra.eshk;
    if (!idx) {
        credit_snap[0].fill(0);
        credit_snap[1].fill(0);
    } else {
        idx = 1;
    }

    credit_snap[idx][0] = eshk.credit;
    credit_snap[idx][1] = eshk.debit;
    credit_snap[idx][2] = eshk.loan;

    if (idx && !silent) {
        let amount = 0;
        let text = 'debt has increased';
        if (credit_snap[1][0] < credit_snap[0][0]) {
            amount = credit_snap[0][0] - credit_snap[1][0];
            text = 'credit has been reduced';
        } else if (credit_snap[1][1] > credit_snap[0][1]) {
            amount = credit_snap[1][1] - credit_snap[0][1];
        } else if (credit_snap[1][2] > credit_snap[0][2]) {
            amount = credit_snap[1][2] - credit_snap[0][2];
        }
        if (amount) {
            await message(
                `Your ${text} by ${amount} ${currency(amount, state)}.`,
                state,
            );
        }
    }
}

// C ref: shk.c remote_burglary() (663-682).  The robbery path is shared with
// u_left_shop(), including its Kops response and credit settlement.
export async function remote_burglary(
    x,
    y,
    state = game,
    { message = ttyPline } = {},
) {
    const roomno = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return;

    const eshk = shopkeeper.mextra.eshk;
    if (!eshk.billct && !eshk.debit) return;
    if (await rob_shop(shopkeeper, state, { message }))
        await call_kops(shopkeeper, false, state, { message });
}

// C ref: shk.c rob_shop() (684-719). The robbery chronicle event stays in
// pline.c's owner; an actual theft also starts the keeper's hot pursuit.
async function rob_shop(
    shopkeeper,
    state = game,
    { message = ttyPline } = {},
) {
    const eshk = shopkeeper.mextra.eshk;
    await rouse_shk(shopkeeper, true, state, { message });
    let total = addupbill(shopkeeper) + eshk.debit;
    if (eshk.credit >= total) {
        await message(
            `Your credit of ${eshk.credit} ${currency(eshk.credit, state)}`
                + ' is used to cover your shopping bill.',
            state,
        );
        total = 0;
    } else {
        await message('You escaped the shop without paying!', state);
        total -= eshk.credit;
    }

    setpaid(shopkeeper, state);
    if (!total) return false;

    eshk.robbed += total;
    await message(
        `You stole ${total} ${currency(total, state)} worth of merchandise.`,
        state,
    );
    livelog_printf(
        LL_ACHIEVE,
        `stole ${total} ${currency(total, state)} worth of merchandise from `
            + `${s_suffix(shkname(shopkeeper, state))} `
            + `${SHTYPES[eshk.shoptype - SHOPBASE]?.name ?? ''}`,
        state,
    );
    if (state.urole?.mnum !== PM_ROGUE)
        adjalign(-sgn(state.u.ualign.type), state);
    await hot_pursuit(shopkeeper, state);
    return true;
}

// C ref: shk.c deserted_shop() (721-747).  `sensemon()` and `canseemon()`
// are the shared visibility helpers; the latter is gated by the mimic's
// appearance type exactly as in the source.
async function deserted_shop(
    enterstring,
    state = game,
    { message = ttyPline } = {},
) {
    const roomno = Math.trunc(enterstring?.[0] ?? 0);
    const room = mapseen_room(roomno - ROOMOFFSET, state);
    let sensed = 0;
    let total = 0;

    for (let x = room.lx; x <= room.hx; ++x) {
        for (let y = room.ly; y <= room.hy; ++y) {
            if (u_at(x, y, state)) continue;
            const monster = m_at(x, y, state);
            if (!monster) continue;
            ++total;
            if (sensemon(monster, state)
                || ((M_AP_TYPE(monster) === M_AP_NOTHING
                    || M_AP_TYPE(monster) === M_AP_MONSTER)
                    && canseemon(monster, state))) {
                ++sensed;
            }
        }
    }

    if (Blind(state.u)
        && !(HTelepat(state.u)
            || ETelepat(state.u)
            || HDetect_monsters(state.u)
            || EDetect_monsters(state.u))) {
        ++total;
    }
    await message(
        `This shop ${sensed < total ? 'seems to be' : 'is'} `
            + `${total ? 'untended' : 'deserted'}.`,
        state,
    );
}

// C ref: shk.c after_shk_move(). A sentinel is installed only when a hero
// enters a shop whose keeper is temporarily not on the level.
export function after_shk_move(shopkeeper, state = game, {
    defer = false,
    message = ttyPline,
    random = coreRandom,
} = {}) {
    const extension = shopkeeper?.mextra?.eshk;
    if (!extension || extension.bill_p !== -1000
        || !inhishop(shopkeeper, state)) return;

    extension.bill_p = extension.bill ?? [];
    if (state.program_state?.gameover) return;

    const check = async () => {
        const { check_special_room } = await import('./rooms.js');
        await check_special_room(false, state, { message, random });
    };
    if (defer) {
        const previous = state._paybill_message ?? Promise.resolve();
        state._paybill_message = Promise.resolve(previous).then(check);
        return;
    }
    return check();
}

// C ref: shk.c is_fshk() (5010-5015), which exists for mondata.c
// levl_follower(). `following` is set when a shopkeeper chases a debtor off
// the level; js/shknam.js never sets it, so this answers FALSE for every
// shopkeeper the port creates.
export function is_fshk(monster) {
    return Boolean(monster.isshk && monster.mextra?.eshk?.following);
}

// C ref: shk.c append_price_quote(). C writes into the caller's buffer and
// advances its end-of-string pointer; JavaScript returns the suffix instead,
// so the caller concatenates. `buf` is still needed because C drops the whole
// suffix when appending it would overrun BUFSZ.
//
// record_price_quote() is the only writer of the four seen-price fields;
// doname_with_price() records the buy half while formatting a live shop-pile
// row, before its caller displays that completed row. This formatter is the
// remembered-price consumer used by
// discoveries lines, although that caller remains outside the ported path.
export function append_price_quote(buf, otyp, state = game) {
    const type = state.objects[otyp];

    if (type.oc_sell_minseen > type.oc_sell_maxseen
        && type.oc_buy_minseen > type.oc_buy_maxseen)
        return '';

    let buf2 = ' {';
    let sep = '';

    if (type.oc_buy_minseen < type.oc_buy_maxseen) {
        buf2 += `buy ${type.oc_buy_minseen}-${type.oc_buy_maxseen}`;
        sep = ' ';
    } else if (type.oc_buy_minseen === type.oc_buy_maxseen) {
        buf2 += `buy ${type.oc_buy_minseen}`;
        sep = ' ';
    }

    if (type.oc_sell_minseen < type.oc_sell_maxseen)
        buf2 += `${sep}sell ${type.oc_sell_minseen}-${type.oc_sell_maxseen}`;
    else if (type.oc_sell_minseen === type.oc_sell_maxseen)
        buf2 += `${sep}sell ${type.oc_sell_minseen}`;

    buf2 += '}';
    // C shk.c measures both pointers as bytes.
    return textBytes(buf2).length
        < BUFSZ - textBytes(buf).length - 1 ? buf2 : '';
}

// C ref: shk.c record_price_quote(). The object catalog owns the four quote
// extrema; callers pass the per-unit price before displaying the formatted
// row to the player.
export function record_price_quote(
    otyp,
    price,
    buyprice,
    state = game,
) {
    const type = state.objects[otyp];
    const quoted = Math.trunc(price);
    if (buyprice) {
        if (quoted > type.oc_buy_maxseen) type.oc_buy_maxseen = quoted;
        if (quoted < type.oc_buy_minseen) type.oc_buy_minseen = quoted;
    } else {
        if (quoted > type.oc_sell_maxseen) type.oc_sell_maxseen = quoted;
        if (quoted < type.oc_sell_minseen) type.oc_sell_minseen = quoted;
    }
}

// C ref: shk.c get_pricing_units() (2846-2859). Ordinary items price by
// quantity. A glob prices by ceiling(weight / base object weight), using its
// stored weight when available and the canonical object weight otherwise.
export function get_pricing_units(obj, state = game) {
    let units = Math.trunc(obj.quan);
    if (obj.globby) {
        const unitWeight = Math.trunc(objectType(obj, state).oc_weight);
        const totalWeight = Math.trunc(obj.owt) > 0
            ? Math.trunc(obj.owt) : weight(obj, { state });
        if (unitWeight)
            units = Math.trunc((totalWeight + unitWeight - 1) / unitWeight);
    }
    return units;
}

// C ref: shk.c oid_price_adjustment(). The port has no discount result, just
// the source's zero-or-one arbitrary surcharge for an unidentified object.
export function oid_price_adjustment(obj, oid, state = game) {
    const type = objectType(obj, state);
    if (!(obj.dknown && type.oc_name_known)
        && (obj.oclass !== GEM_CLASS || type.oc_material !== GLASS)) {
        return Math.trunc(oid) % 4 === 0 ? 1 : 0;
    }
    return 0;
}

// C ref: shk.c getprice() (4319-4358).
export function corpsenm_price_adj(obj, state = game) {
    if (![TIN, EGG, CORPSE].includes(obj.otyp) || !ismnum(obj.corpsenm))
        return 0;

    const monster = state.mons[obj.corpsenm];
    const intrinsicCosts = [
        [FIRE_RES, 2], [SLEEP_RES, 3], [COLD_RES, 2],
        [DISINT_RES, 5], [SHOCK_RES, 4], [POISON_RES, 2],
        [ACID_RES, 1], [STONE_RES, 3], [TELEPORT, 2],
        [TELEPORT_CONTROL, 3], [TELEPAT, 5],
    ];
    let multiplier = 1;
    for (const [intrinsic, cost] of intrinsicCosts) {
        if (intrinsic_possible(intrinsic, monster)) multiplier += cost;
    }
    if (unique_corpstat(monster)) multiplier += 50;

    let value = Math.max(1, (Math.trunc(monster.mlevel) - 1) * 2);
    if (obj.otyp === CORPSE)
        value += Math.max(1, Math.trunc(monster.cnutrit / 30));
    return value * multiplier;
}

// C ref: shk.c getprice() (4319-4358). This price is shared by floor
// purchases, shop sales, bills and naming, so every object-class adjustment
// stays in the same source-owned helper.
export function getprice(obj, shk_buying, state = game) {
    const type = objectType(obj, state);
    let price = Math.trunc(type.oc_cost);
    if (obj.oartifact) {
        price = arti_cost(obj, state);
        if (shk_buying) price = Math.trunc(price / 4);
    }
    switch (obj.oclass) {
    case FOOD_CLASS:
        price += corpsenm_price_adj(obj, state);
        if (state.u.uhs >= HUNGRY && !shk_buying)
            price *= Math.trunc(state.u.uhs);
        if (obj.oeaten) price = 0;
        break;
    case WAND_CLASS:
        if (obj.spe === -1) price = 0;
        break;
    case POTION_CLASS:
        if (obj.otyp === POT_WATER && !obj.blessed && !obj.cursed)
            price = 0;
        break;
    case ARMOR_CLASS:
    case WEAPON_CLASS:
        if (obj.spe > 0) price += 10 * Math.trunc(obj.spe);
        break;
    case TOOL_CLASS:
        if (isCandle(obj) && obj.age < 20 * Math.trunc(type.oc_cost))
            price = Math.trunc(price / 2);
        break;
    default:
        break;
    }
    return price;
}

const GLASS_GEM_PRICE_TYPES = Object.freeze([
    [DIAMOND, OPAL],
    [SAPPHIRE, AQUAMARINE],
    [RUBY, JASPER],
    [AMBER, TOPAZ],
    [JACINTH, AGATE],
    [CITRINE, CHRYSOBERYL],
    [BLACK_OPAL, JET],
    [EMERALD, JADE],
    [AMETHYST, FLUORITE],
]);

// C ref: shk.c get_cost() (2877-2988). Returns one unit's sale price after
// deterministic identification, role, charisma, artifact and anger modifiers.
export function get_cost(obj, shopkeeper, state = game) {
    let price = getprice(obj, false, state);
    let multiplier = 1;
    let divisor = 1;

    if (!price) price = 5;
    const type = objectType(obj, state);
    if (!obj.dknown || !type.oc_name_known) {
        if (obj.oclass === GEM_CLASS && type.oc_material === GLASS) {
            // C hashes the birthday and object type into a stable substitute;
            // it makes no RNG call and keeps both halves of each gem family
            // equal until the hero has learned its real identity.
            const birthday = Math.trunc(state.ubirthday ?? 0) | 0;
            const pseudorand = birthday % obj.otyp
                >= Math.trunc(obj.otyp / 2);
            const pair = GLASS_GEM_PRICE_TYPES[obj.otyp - FIRST_GLASS_GEM];
            const pricedType = pair
                ? pair[pseudorand ? 0 : 1] : STRANGE_OBJECT;
            if (!pair) sync_impossible(`bad glass gem ${obj.otyp}?`, state);
            price = Math.trunc(objectType(pricedType, state).oc_cost);
        } else if (oid_price_adjustment(obj, obj.o_id, state) > 0) {
            multiplier *= 4;
            divisor *= 3;
        }
    }
    if (state.uarmh?.otyp === DUNCE_CAP) {
        multiplier *= 4;
        divisor *= 3;
    } else if ((state.urole?.mnum === PM_TOURIST
            && state.u.ulevel < Math.trunc(MAXULEV / 2))
        || (state.uarmu && !state.uarm && !state.uarmc)) {
        multiplier *= 4;
        divisor *= 3;
    }

    const charisma = acurr(state, A_CHA);
    if (charisma > 18) divisor *= 2;
    else if (charisma === 18) {
        multiplier *= 2;
        divisor *= 3;
    } else if (charisma >= 16) {
        multiplier *= 3;
        divisor *= 4;
    } else if (charisma <= 5) multiplier *= 2;
    else if (charisma <= 7) {
        multiplier *= 3;
        divisor *= 2;
    } else if (charisma <= 10) {
        multiplier *= 4;
        divisor *= 3;
    }

    price *= multiplier;
    if (divisor > 1) {
        price *= 10;
        price = Math.trunc(price / divisor);
        price += 5;
        price = Math.trunc(price / 10);
    }
    if (price <= 0) price = 1;
    if (obj.oartifact) price *= 4;
    if (shopkeeper?.mextra?.eshk?.surcharge)
        price += Math.trunc((price + 2) / 3);
    return price;
}

function firstRoom(buffer) {
    return Math.trunc(buffer?.[0] ?? 0);
}

// JavaScript's `applicable` and `noCharge` fields preserve C's `nochrg` values
// (-1, 0, 1) alongside the returned price for existing display callers.
function noShopPrice(noCharge = false) {
    return {
        applicable: false,
        cost: 0,
        contentsCost: 0,
        objectCost: 0,
        noCharge,
        pricingUnitCost: 0,
        shopkeeper: null,
    };
}

// C ref: shk.c get_cost_of_shop_item() (2809-2843). `observed` is a naming
// admission adapter: xname() runs before this C helper and may set dknown, so
// its mutation-free caller can project that earlier write for arithmetic.
export function get_cost_of_shop_item(
    obj,
    state = game,
    options = {},
) {
    const observed = Boolean(options.observed);

    // C's entire shop applicability predicate precedes get_cost() and the
    // contents walk. Non-shop objects therefore return the -1 `nochrg`
    // representation without evaluating object-specific pricing.
    const currentShop = firstRoom(state.u?.ushops);
    // shk.c tests the active shop and excludes coins/the punishment chain
    // before calling get_obj_location(). Preserve that short-circuit order.
    if (!obj || !currentShop || obj.oclass === COIN_CLASS
        || obj === state.uball || obj === state.uchain) {
        return noShopPrice();
    }
    const position = get_obj_location(obj, CONTAINED_TOO, state);
    if (!position) return noShopPrice();
    const rooms = in_rooms(position.x, position.y, SHOPBASE, state);
    if (rooms[0] !== currentShop) return noShopPrice();
    const roomno = inside_shop(position.x, position.y, state);
    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return noShopPrice();

    const keeperSquare = shopkeeper.mextra.eshk.shk;
    const top = obj.where === OBJ_CONTAINED
        ? (() => {
            let current = obj;
            while (current.where === OBJ_CONTAINED && current.ocontainer)
                current = current.ocontainer;
            return current;
        })()
        : obj;
    const freespot = top.where === OBJ_FLOOR
        && position.x === keeperSquare.x && position.y === keeperSquare.y;
    // C computes nochrg before deciding whether get_cost() is needed.  A
    // floor object on the keeper's square, or one marked no_charge, therefore
    // bypasses all object-specific pricing guards; a carried object is priced
    // only when its own unpaid bit is set.
    const noCharge = top.where === OBJ_FLOOR && (obj.no_charge || freespot);
    const needsPrice = carried(top) ? Boolean(obj.unpaid) : !noCharge;
    let objectCost = 0;
    let pricingUnitCost = 0;
    if (needsPrice) {
        // xname() observes a nearby object before doname_base() appends its price.
        // Movement admission cannot mutate discovery state, so project that one
        // source-ordered write for its arithmetic preflight.
        const pricedObject = observed && !obj.dknown
            ? { ...obj, dknown: true }
            : obj;
        pricingUnitCost = get_cost(pricedObject, shopkeeper, state);
        const units = get_pricing_units(obj, state);
        objectCost = units * pricingUnitCost;
    }
    // C adds contained_cost() after the outer-object price predicate, even when
    // the outer floor container is free.  A free container with chargeable
    // contents must therefore remain applicable and expose that live contents
    // price (or the contained-cost branch's own source gap).
    const contentsCost = hasContents(obj) && !freespot
        ? contained_cost(obj, shopkeeper, 0, false, true, state)
        : 0;
    return {
        applicable: true,
        cost: objectCost + contentsCost,
        contentsCost,
        objectCost,
        noCharge,
        pricingUnitCost,
        shopkeeper,
    };
}

// C ref: shk.c contained_gold(). `even_if_unknown` false limits the tally to
// containers whose contents the hero has seen.
export function contained_gold(obj, even_if_unknown) {
    let value = 0;
    for (let otmp = obj.cobj; otmp; otmp = otmp.nobj) {
        if (otmp.oclass === COIN_CLASS) value += otmp.quan;
        else if (hasContents(otmp) && (otmp.cknown || even_if_unknown))
            value += contained_gold(otmp, even_if_unknown);
    }
    return value;
}

// C ref: shk.c contained_cost() (2995-3047).
export function contained_cost(obj, shkp, price, usell, unpaid_only, state = game) {
    let top = obj;
    while (top.where === OBJ_CONTAINED) top = top.ocontainer;
    const onFloor = top.where === OBJ_FLOOR || top.where === OBJ_FREE;
    const location = top.where === OBJ_FREE ? null : get_obj_location(top, 0, state);
    const x = location?.x ?? state.u.ux;
    const y = location?.y ?? state.u.uy;
    const freespot = onFloor && x === shkp.mextra.eshk.shk.x
        && y === shkp.mextra.eshk.shk.y;
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        if (usell) {
            if (saleable(shkp, item, state) && !item.unpaid
                && item.oclass !== BALL_CLASS
                && !(item.oclass === FOOD_CLASS && item.oeaten)
                && !(isCandle(item)
                    && item.age < 20 * objectType(item, state).oc_cost)) {
                price += set_cost(item, shkp, state);
            }
        } else if (onFloor ? !item.no_charge && !freespot
            : item.unpaid || !unpaid_only) {
            price += get_cost(item, shkp, state)
                * get_pricing_units(item, state);
        }
        if (hasContents(item))
            price = contained_cost(item, shkp, price, usell, unpaid_only, state);
    }
    return price;
}

// C ref: shk.c picked_container() (3085-3100). Coins keep their own flag.
export function picked_container(obj) {
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        if (item.no_charge) item.no_charge = 0;
        if (hasContents(item)) picked_container(item);
    }
}

// C ref: shk.c set_cost() (3148-3193). Shopkeeper's buying price.
export function set_cost(obj, shkp, state = game) {
    let price = get_pricing_units(obj, state) * getprice(obj, true, state);
    let multiplier = 1;
    let divisor = 1;
    if (state.uarmh?.otyp === DUNCE_CAP
        || (state.urole?.mnum === PM_TOURIST && state.u.ulevel < MAXULEV / 2)
        || (state.uarmu && !state.uarm && !state.uarmc)) {
        divisor *= 3;
    } else {
        divisor *= 2;
    }
    const type = objectType(obj, state);
    if (!obj.dknown || !type.oc_name_known) {
        if (obj.oclass === GEM_CLASS) {
            if (type.oc_material === GEMSTONE || type.oc_material === GLASS) {
                price = (obj.otyp - FIRST_REAL_GEM) % (6 - shkp.m_id % 3);
                price = (price + 3) * obj.quan;
                divisor = 1;
            }
        } else if (price > 1 && !(shkp.m_id % 4)) {
            multiplier *= 3;
            divisor *= 4;
        }
    }
    if (price >= 1) {
        price *= multiplier;
        if (divisor > 1) {
            price = Math.trunc(price * 10 / divisor);
            price = Math.trunc((price + 5) / 10);
        }
        if (price < 1) price = 1;
    }
    return price;
}

// C ref: shk.c add_one_tobill() (3309-3367).
async function add_one_tobill(obj, dummy, shkp, state, env) {
    const eshk = shkp.mextra.eshk;
    if (!eshk.bill_p) eshk.bill_p = eshk.bill;
    const owner = { value: shkp };
    let unbilled = !billable(owner, obj, firstRoom(state.u.ushops), true, state);
    if (!unbilled && eshk.billct === BILLSZ) {
        await (env.message ?? ttyPline)('You got that for free!', state);
        unbilled = true;
    }
    if (unbilled) {
        if (obj.where === OBJ_FREE) dealloc_obj(obj, { ...env, state });
        return;
    }
    const bill = { bo_id: obj.o_id, bquan: obj.quan, useup: Boolean(dummy) };
    eshk.bill_p[eshk.billct] = bill;
    if (dummy) add_to_billobjs(obj, state, env);
    bill.price = get_cost(obj, shkp, state);
    if (obj.globby) {
        bill.price *= get_pricing_units(obj, state);
        newomid(obj);
        obj.oextra.omid = obj.owt;
    }
    eshk.billct++;
    obj.unpaid = 1;
    record_price_quote(obj.otyp, bill.price, true, state);
}

// C ref: shk.c add_to_billobjs() (3370-3388). gb.billobjs owns used objects
// until setpaid frees the chain; the active bill still references their IDs.
function add_to_billobjs(obj, state = game, env = {}) {
    if (obj.where !== OBJ_FREE) throw new Error('add_to_billobjs: obj not free');
    if (obj.timed) obj_stop_timers(obj, state, env);
    obj.nobj = state.gb.billobjs ?? null;
    state.gb.billobjs = obj;
    obj.where = OBJ_ONBILL;
    obj.in_use = 0;
    obj.bypass = 0;
}

// C ref: shk.c bill_box_content() (3392-3414).
async function bill_box_content(obj, ininv, dummy, shkp, state, env) {
    if (obj.otyp === LARGE_BOX && obj.spe === 1) return;
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        if (!item.no_charge) await add_one_tobill(item, dummy, shkp, state, env);
        if (hasContents(item))
            await bill_box_content(item, ininv, dummy, shkp, state, env);
    }
}

// C ref: shk.c billable() (3451-3487). owner.value represents struct monst **.
export function billable(owner, obj, roomno, reset_nocharge, state = game) {
    let shkp = owner.value;
    if (!shkp) {
        if (!roomno) return false;
        shkp = shop_keeper(roomno, state);
        if (!shkp || !inhishop(shkp, state)) return false;
        owner.value = shkp;
    }
    if (onbill(obj, shkp, false, state)
        || (obj.oclass === FOOD_CLASS && obj.oeaten))
        return false;
    if (obj.no_charge) {
        if (!hasContents(obj) || (contained_gold(obj, true) === 0
            && contained_cost(obj, shkp, 0, false, !reset_nocharge, state) === 0)) {
            shkp = null;
        }
        if (reset_nocharge && !shkp && obj.oclass !== COIN_CLASS) {
            obj.no_charge = 0;
            if (hasContents(obj)) picked_container(obj);
        }
    }
    return Boolean(shkp);
}

// C ref: shk.c addtobill() (3490-3601). Bill before addinv so unpaid objects
// merge only with objects on the same-priced bill; callers await all output.
export async function addtobill(obj, ininv, dummy, silent, state = game, env = {}) {
    const owner = { value: null };
    if (!billable(owner, obj, firstRoom(state.u.ushops), true, state)) return;
    const shkp = owner.value;
    const message = env.message ?? ttyPline;
    if (obj.oclass === COIN_CLASS) {
        await costly_gold(obj.ox, obj.oy, obj.quan, silent, state, env);
        return;
    } else if (shkp.mextra.eshk.billct === BILLSZ) {
        if (!silent) await message('You got that for free!', state);
        return;
    }
    let price = 0;
    let contentsPrice = 0;
    let gold = 0;
    let contentsCount;
    const container = hasContents(obj);
    if (!obj.no_charge) {
        price = get_cost(obj, shkp, state);
        if (obj.globby) price *= get_pricing_units(obj, state);
    }
    if (obj.no_charge && !container) {
        obj.no_charge = 0;
        return;
    }
    if (container) {
        contentsPrice = contained_cost(obj, shkp, contentsPrice, false, false, state);
        gold = contained_gold(obj, true);
        if (price) await add_one_tobill(obj, dummy, shkp, state, env);
        if (contentsPrice) await bill_box_content(obj, ininv, dummy, shkp, state, env);
        picked_container(obj);
        price += contentsPrice;
        if (gold) {
            await costly_gold(obj.ox, obj.oy, gold, silent, state, env);
            if (!price) return;
        }
        if (obj.no_charge) obj.no_charge = 0;
        contentsCount = count_unpaid(obj.cobj);
    } else {
        await add_one_tobill(obj, dummy, shkp, state, env);
        contentsCount = 0;
    }
    if (!Deaf(state.u) && !muteshk(shkp) && !silent) {
        if (!price) {
            await message(`${Shknam(shkp, state)} has no interest in ${
                the(xnameFresh(obj, state), state)}.`, state);
            return;
        }
        if (!ininv) {
            await message(`${The(xnameFresh(obj, state), state)} will cost you ${
                price} ${currency(price, state)}${obj.quan > 1 ? ' each' : ''}.`, state);
        } else {
            const quantity = obj.quan;
            let prefix = '"For you,';
            if (!NOTANGRY(shkp)) prefix += ' scum;';
            else if (!shkp.mextra.eshk.surcharge)
                prefix += ` ${append_honorific(state, env)}; only`;
            obj.quan = 1;
            try {
                set_voice(shkp, 0, 80, 0, state);
                await message(`${prefix} ${price} ${currency(price, state)} ${
                    quantity > 1 ? 'per' : contentsCount && !obj.unpaid
                        ? 'for the contents of this' : 'for this'} ${
                    xnameFresh(obj, state)}${
                    contentsCount && obj.unpaid ? ' and its contents' : ''}."`, state);
            } finally {
                obj.quan = quantity;
            }
        }
    } else if (!silent) {
        if (price) {
            set_voice(shkp, 0, 80, 0, state);
            await message(`The list price of ${
                contentsCount && !obj.unpaid ? 'the contents of ' : ''}${
                the(xnameFresh(obj, state), state)}${
                contentsCount && obj.unpaid ? ' and its contents' : ''} is ${
                price} ${currency(price, state)}${obj.quan > 1 ? ' each' : ''}.`, state);
        } else {
            await message(`${Shknam(shkp, state)} does not notice.`, state);
        }
    }
}

// C ref: shk.c append_honorific() (3604-3625).
function append_honorific(state, env) {
    const honored = ['good', 'honored', 'most gracious', 'esteemed',
        'most renowned and sacred'];
    let result = honored[(env.random?.rn2 ?? rn2)(honored.length - 1)
        + Number(Boolean(state.u.uevent.udemigod))];
    const species = state.youmonst.data;
    if (is_vampire(species)) result += state.flags.female ? ' dark lady' : ' dark lord';
    else if (Upolyd(state.u) ? is_elf(species) : state.urace.mnum === PM_ELF)
        result += state.flags.female ? ' hiril' : ' hir';
    else result += !is_human(species) ? ' creature' : state.flags.female ? ' lady' : ' sir';
    return result;
}

// C ref: shk.c costly_gold() (5745-5787).
export async function costly_gold(x, y, amount, silent, state = game, env = {}) {
    if (!costly_spot(x, y, state)) return;
    const shkp = shop_keeper(firstRoom(in_rooms(x, y, SHOPBASE, state)), state);
    if (!shkp) return;
    const eshk = shkp.mextra.eshk;
    const message = env.message ?? ttyPline;
    if (eshk.credit >= amount) {
        if (!silent) await message(eshk.credit > amount
            ? `Your credit is reduced by ${amount} ${currency(amount, state)}.`
            : 'Your credit is erased.', state);
        eshk.credit -= amount;
    } else {
        const delta = amount - eshk.credit;
        if (!silent) {
            if (eshk.credit) await message('Your credit is erased.', state);
            await message(eshk.debit
                ? `Your debt increases by ${delta} ${currency(delta, state)}.`
                : `You owe ${shkname(shkp, state)} ${delta} ${currency(delta, state)}.`, state);
        }
        eshk.debit += delta;
        eshk.loan += delta;
        eshk.credit = 0;
    }
}

// C ref: shk.c billitem_status and PAY_* definitions (17-29). Each partly
// used stack has two itemized rows pointing at one shop bill entry.
export const FullyUsedUp = 1, PartlyUsedUp = 2, PartlyIntact = 3,
    FullyIntact = 4, KnownContainer = 5, UndisclosedContainer = 6;
const PAY_BUY = 1, PAY_CANT = 0, PAY_SKIP = -1, PAY_BROKE = -2;

// C ref: shk.c bp_to_obj() (2759-2769), find_oid() (2777-2804).
export function bp_to_obj(bp, state = game) {
    return bp.useup ? o_on(bp.bo_id, state.gb?.billobjs)
        : find_oid(bp.bo_id, state);
}

// C ref: shk.c doinvbill() (4197-4275). Mode zero tells invent.c whether the
// used-up category exists; mode one shows its itemized bill in a text window.
export async function doinvbill(mode, state = game) {
    const shkp = shop_keeper(firstRoom(state.u?.ushops), state);
    if (!shkp || !inhishop(shkp, state)) {
        if (mode) await impossible('doinvbill: no shopkeeper?', state);
        return 0;
    }
    const eshk = shkp.mextra.eshk;
    const bill = (eshk.bill_p ?? []).slice(0, eshk.billct);
    if (!mode) {
        return Number(Boolean(eshk.debit)) + bill.reduce((count, bp) => {
            const obj = bp.useup ? null : bp_to_obj(bp, state);
            return count + Number(Boolean(bp.useup || (obj && obj.quan < bp.bquan)));
        }, 0);
    }
    const lines = ['Unpaid articles already used up:', ''];
    let total = 0;
    for (const bp of bill) {
        const obj = bp_to_obj(bp, state);
        if (!obj) {
            await impossible('Bad shopkeeper administration.', state);
            break;
        }
        if (!bp.useup && bp.bquan <= obj.quan) continue;
        const used = bp.useup ? bp.bquan : bp.bquan - obj.quan;
        const cost = bp.price * used;
        total += cost;
        state.iflags ??= {};
        const previous = state.iflags.suppress_price ?? 0;
        state.iflags.suppress_price = previous + 1;
        try { lines.push(xprname(obj, null, 'x', false, cost, used, state)); }
        finally { state.iflags.suppress_price = previous; }
    }
    if (eshk.debit) {
        if (total) lines.push('');
        total += eshk.debit;
        lines.push(xprname(null, 'usage charges and/or other fees', '$',
            false, eshk.debit, 0, state));
    }
    lines.push('', xprname(null, 'Total:', '*', false, total, 0, state));
    await displayTtyMenuTextWindow(state, lines);
    return 0;
}

export function find_oid(id, state = game) {
    for (const root of [state.invent, state.level.objlist,
        state.level.buriedobjlist, state.gm?.migrating_objs]) {
        const obj = o_on(id, root);
        if (obj) return obj;
    }
    for (const root of [state.level.monlist, state.gm?.migrating_mons,
        state.gm?.mydogs]) {
        for (let mon = root; mon; mon = mon.nmon) {
            const obj = o_on(id, mon.minvent);
            if (obj) return obj;
        }
    }
    return null;
}

// C ref: shk.c sortbill_cmp() (1499-1518), cheapest_item() (1522-1539).
export function sortbill_cmp(left, right) {
    const used1 = Number(left.usedup <= PartlyUsedUp);
    const used2 = Number(right.usedup <= PartlyUsedUp);
    if (used1 !== used2) return used2 - used1;
    if (left.cost !== right.cost) return (right.cost - left.cost) | 0;
    return left.bidx - right.bidx;
}

export function cheapest_item(ibillct, ibill) {
    let price = ibill[0].cost;
    for (let i = 1; i < ibillct; ++i)
        if (ibill[i].cost < price) price = ibill[i].cost;
    return price;
}

// C ref: shk.c make_itemized_bill() (1545-1663). Return the C count and
// output-pointer array together; the final zero row is the source sentinel.
export function make_itemized_bill(shkp, state = game) {
    const eshk = shkp.mextra.eshk;
    const ibill = [];
    for (let i = 0; i < eshk.billct; ++i) {
        const bp = eshk.bill_p[i];
        let obj = bp_to_obj(bp, state);
        if (!obj) {
            sync_impossible(
                `Can't find shop bill entry for #${bp.bo_id}`, state);
            continue;
        }
        let bidx = i;
        if (obj.quan === 0 || obj.where === OBJ_ONBILL) {
            obj.quan = bp.bquan;
            bp.useup = true;
        } else if (obj.quan < bp.bquan) {
            const quan = bp.bquan - obj.quan;
            ibill.push({ obj, quan, cost: bp.price * quan, bidx,
                usedup: PartlyUsedUp, queuedpay: false });
        }
        let quan, cost, usedup;
        if (obj.where === OBJ_ONBILL) {
            quan = bp.bquan;
            cost = bp.price * quan;
            usedup = FullyUsedUp;
        } else if (obj.where === OBJ_CONTAINED || hasContents(obj)) {
            const item = obj;
            let known = true;
            while (obj.where === OBJ_CONTAINED) {
                obj = obj.ocontainer;
                if (!obj.cknown) known = false;
            }
            const previous = ibill.find(row => row.obj === obj);
            if (previous) {
                if (previous.usedup === FullyIntact)
                    previous.usedup = known ? KnownContainer : UndisclosedContainer;
                continue;
            }
            quan = 1;
            cost = unpaid_cost(obj, COST_CONTENTS, state);
            if (!obj.unpaid) bidx = -1;
            usedup = obj === item ? FullyIntact
                : known ? KnownContainer : UndisclosedContainer;
        } else {
            quan = obj.quan;
            cost = bp.price * quan;
            usedup = quan < bp.bquan ? PartlyIntact : FullyIntact;
        }
        ibill.push({ obj, quan, cost, bidx, usedup, queuedpay: false });
    }
    if (ibill.length > 1) ibill.sort(sortbill_cmp);
    const ibillct = ibill.length;
    ibill.push({ obj: null, quan: 0, cost: 0, bidx: -1, usedup: 0,
        queuedpay: false });
    return { ibillct, ibill };
}

// C ref: shk.c menu_pick_pay_items() (1668-1739).
async function menu_pick_pay_items(ibillct, ibill, state, env) {
    let largest = 0;
    for (let i = 0; i < ibillct; ++i)
        if (ibill[i].cost > largest) largest = ibill[i].cost;
    const width = String(largest).length;
    const items = [];
    if (ibill[0].usedup <= PartlyUsedUp)
        items.push(add_menu_heading(`Used up item${ibillct > 1
            && ibill[1].usedup <= PartlyUsedUp ? 's' : ''}:`, state));
    for (let i = 0; i < ibillct; ++i) {
        if (i > 0 && ibill[i - 1].usedup <= PartlyUsedUp
            && ibill[i].usedup >= PartlyIntact) {
            items.push(add_menu_heading(`Unpaid item${i < ibillct - 1 ? 's' : ''}:`, state));
        }
        const obj = ibill[i].obj;
        const quantity = obj.quan;
        obj.quan = ibill[i].quan;
        let name;
        try { name = paydoname(obj, state); }
        finally { obj.quan = quantity; }
        // C passes each item's obj_to_glyph(otmp, rn2_on_display_rng), which
        // draws on the display RNG while hallucinating.
        items.push({ label: `${String(ibill[i].cost).padStart(width)} Zm, ${name}`,
            value: i + 1, glyphInfo: obj_to_glyph(obj, state) });
    }
    const selected = await (env.selectMenu ?? select_menu)(state, {
        title: 'Pay for which items?', items, how: PICK_ANY, cancelValue: null,
    });
    for (const choice of selected ?? []) ibill[choice.value - 1].queuedpay = true;
    return selected?.length ?? 0;
}

// C ref: shk.c check_credit() (1278-1294), pay() (1297-1313).
async function check_credit(amount, shkp, state, env) {
    const credit = shkp.mextra.eshk.credit;
    const message = env.message ?? ttyPline;
    if (credit === 0) return amount;
    if (credit >= amount) {
        await message('The price is deducted from your credit.', state);
        shkp.mextra.eshk.credit -= amount;
        return 0;
    }
    await message('The price is partially covered by your credit.', state);
    shkp.mextra.eshk.credit = 0;
    return amount - credit;
}

async function pay(amount, shkp, state, env) {
    let robbed = shkp.mextra.eshk.robbed;
    const balance = amount <= 0 ? amount : await check_credit(amount, shkp, state, env);
    if (balance > 0) await money2mon(shkp, balance, state);
    else if (balance < 0) await money2u(shkp, -balance, state);
    state.disp.botl = true;
    if (robbed) {
        robbed -= amount;
        if (robbed < 0) robbed = 0;
        shkp.mextra.eshk.robbed = robbed;
    }
}

// C ref: shk.c shk_names_obj() (3413-3445). All source callers supply the
// same four conversions: object name, amount, plural suffix, extra text.
async function shk_names_obj(shkp, obj, fmt, amount, arg, state, env) {
    let unknown = !obj.dknown;
    observe_object(obj, state);
    const type = objectType(obj, state);
    if (!type.oc_magic && saleable(shkp, obj, state)
        && ([WEAPON_CLASS, ARMOR_CLASS, SCROLL_CLASS, SPBOOK_CLASS].includes(obj.oclass)
            || obj.otyp === MIRROR)) {
        unknown ||= !type.oc_name_known;
        discover_object(obj.otyp, true, true, true, state);
    }
    const name = paydoname(obj, state);
    const subject = unknown ? `${upstart(name)}; you` : 'You';
    const args = [unknown ? obj.quan > 1 ? 'them' : 'it' : name,
        amount, plur(amount), arg];
    const text = fmt.replace(/%ld|%s/gu, () => String(args.shift()));
    await (env.message ?? ttyPline)(`${subject} ${text}`, state);
}

// C ref: shk.c reject_purchase() (2419-2451).
async function reject_purchase(shkp, obj, billedQuantity, state, env) {
    const intact = obj.quan;
    obj.quan = billedQuantity - intact;
    try {
        if (!Deaf(state.u) && !muteshk(shkp)) {
            const which = obj.where === OBJ_CONTAINED
                ? `the one${plur(intact)} in ${thesimpleoname(obj.ocontainer, state)}`
                : intact > 1 ? 'these' : 'this one';
            set_voice(shkp, 0, 80, 0, state);
            await verbalize(`${NOTANGRY(shkp) ? 'Please pay' : 'Pay'} for the other ${
                simpleonames(obj, state)} before buying ${which}.`, state, env);
        } else {
            await (env.message ?? ttyPline)(`${Shknam(shkp, state)} ${NOTANGRY(shkp)
                ? '' : 'angrily '}${nolimbs(shkp.data) ? 'motions to' : 'points out'} your bill for the other ${
                simpleonames(obj, state)} first.`, state);
        }
    } finally { obj.quan = intact; }
}

// C ref: shk.c insufficient_funds() (2455-2481).
async function insufficient_funds(shkp, item, cost, state, env) {
    const money = money_cnt(state.invent), credit = shkp.mextra.eshk.credit;
    const message = env.message ?? ttyPline;
    if (!cost && money + credit === 0) {
        await message(`You ${hidden_gold(true, state) > 0 ? 'seem to ' : ''}have no gold or credit left.`, state);
        return true;
    }
    if (cost && money + credit < cost) {
        const stashed = hidden_gold(true, state);
        await message(`You don't${stashed > 0 ? ' seem to' : ''} have gold${credit > 0
            ? ' or credit' : ''} enough to pay for ${paydoname(item, state)}.`, state);
        return true;
    }
    return false;
}

// C ref: shk.c says().
export function says(state = game) {
    return Deaf(state.u) ? 'signs' : 'says';
}

// C ref: shk.c dopayobj() (2220-2302).
export async function dopayobj(shkp, bp, obj, which, itemize, unseen,
    state = game, env = {}) {
    const consumed = which === 0;
    if (!obj.unpaid && !bp.useup
        && !(hasContents(obj) && unpaid_cost(obj, COST_CONTENTS, state))) {
        await impossible('Paid object on bill??', state, env);
        return PAY_BUY;
    }
    if (itemize && await insufficient_funds(shkp, obj, 0, state, env)) return PAY_BROKE;
    const savedQuantity = obj.quan;
    let quantity;
    if (consumed) {
        quantity = bp.bquan;
        if (quantity > obj.quan) quantity -= obj.quan;
    } else quantity = obj.quan;
    const cost = bp.price * quantity;
    obj.quan = quantity;
    state.iflags.suppress_price = (state.iflags.suppress_price ?? 0) + 1;
    let buy = PAY_BUY;
    try {
        if (itemize) {
            const suffix = ` for ${cost} ${currency(cost, state)}.  Pay?`;
            const query = safe_qbuf(null, suffix, obj,
                quantity === 1 ? Doname2 : donameFresh, ansimpleoname,
                quantity === 1 ? 'that' : 'those', state);
            if (await (env.yn ?? yn_function)(query, 'yn', 'n', true, state) === 'n')
                buy = PAY_SKIP;
        }
        if (quantity < bp.bquan && !consumed) {
            await reject_purchase(shkp, obj, bp.bquan, state, env);
            buy = PAY_SKIP;
        }
        if (buy === PAY_BUY && await insufficient_funds(shkp, obj, cost, state, env))
            buy = itemize ? PAY_SKIP : PAY_CANT;
        if (buy === PAY_BUY) {
            await pay(cost, shkp, state, env);
            if (!unseen) await shk_names_obj(shkp, obj,
                consumed ? 'paid for %s at a cost of %ld gold piece%s.%s'
                    : 'bought %s for %ld gold piece%s.%s', cost, '', state, env);
        }
    } finally {
        obj.quan = savedQuantity;
        --state.iflags.suppress_price;
    }
    return buy;
}

// C ref: shk.c update_bill() (2171-2211).
export function update_bill(indx, ibillct, ibill, eshk, bp, paiditem, state = game) {
    if (indx >= 0 && ibill[indx].usedup === PartlyUsedUp) {
        bp.bquan = paiditem.quan;
        for (let j = 0; j < ibillct; ++j) {
            if (ibill[j].obj === paiditem && ibill[j].usedup === PartlyIntact) {
                ibill[j].usedup = FullyIntact;
                break;
            }
        }
    } else {
        paiditem.unpaid = 0;
        if (paiditem.where === OBJ_ONBILL) {
            obj_extract_self(paiditem, { state });
            dealloc_obj(paiditem, { state });
        }
        const last = eshk.billct - 1;
        const index = eshk.bill_p.indexOf(bp);
        Object.assign(bp, eshk.bill_p[last]);
        for (let j = 0; j < ibillct; ++j)
            if (ibill[j].bidx === last) ibill[j].bidx = index;
        eshk.billct = last;
    }
}

// C ref: shk.c buy_container() (2309-2411).
async function buy_container(shkp, indx, ibillct, ibill, state, env) {
    const eshk = shkp.mextra.eshk;
    const ebillct = eshk.billct;
    const container = ibill[indx].obj;
    const unpaid = container.unpaid;
    const total = ibill[indx].cost;
    const unseen = ibill[indx].usedup === UndisclosedContainer
        || ibill[indx].usedup === KnownContainer;
    if (await insufficient_funds(shkp, container, 0, state, env)
        || await insufficient_funds(shkp, container, total, state, env)) return 1;
    const ids = [];
    for (let i = 0; i < ebillct; ++i) {
        const bp = eshk.bill_p[i];
        const obj = bp_to_obj(bp, state);
        if (!obj) {
            await impossible(
                `Can't find contained item on shop bill (#${bp.bo_id}).`,
                state, env);
            return 2;
        }
        if (obj.where !== OBJ_CONTAINED && !hasContents(obj)) continue;
        let top = obj;
        while (top.where === OBJ_CONTAINED) top = top.ocontainer;
        if (top !== container) continue;
        if (obj.quan < bp.bquan) {
            await reject_purchase(shkp, obj, bp.bquan, state, env);
            return 1;
        }
        if (bp.bo_id !== container.o_id) ids.push(bp.bo_id);
    }
    if (unpaid) ids.push(container.o_id);
    let bought = 0;
    for (const id of ids) {
        let index = 0;
        for (; index < ebillct; ++index)
            if (eshk.bill_p[index].bo_id === id) break;
        if (index === ebillct) {
            await impossible(
                `Buying ${simpleonames(container, state)} contents: item #${id} disappeared from bill.`,
                state, env);
            return 2;
        }
        const bp = eshk.bill_p[index];
        const obj = bp_to_obj(bp, state);
        const buy = await dopayobj(shkp, bp, obj, 1, false, unseen, state, env);
        if (buy !== PAY_BUY) {
            await impossible(
                `Buying ${simpleonames(container, state)} contents failed unexpectedly (#${obj.o_id} ${buy}).`,
                state, env);
            continue;
        }
        ibill[indx].cost -= bp.price * bp.bquan;
        update_bill(id === container.o_id ? indx : -1,
            ibillct, ibill, eshk, bp, obj, state);
        ++bought;
    }
    if (bought && unseen) {
        if (unpaid) container.unpaid = container.no_charge = 1;
        await shk_names_obj(shkp, container, 'bought %s for %ld gold piece%s.%s',
            total, '', state, env);
        container.unpaid = container.no_charge = 0;
    }
    return bought ? 0 : 2;
}

// C ref: shk.c pay_billed_items() (2045-2167).
async function pay_billed_items(shkp, ibillct, ibill, stashed, paid, state, env,
    purchase = null) {
    const eshk = shkp.mextra.eshk;
    const money = money_cnt(state.invent);
    const message = env.message ?? ttyPline;
    if (!money && !eshk.credit) {
        await message(`You ${stashed ? 'seem to ' : ''}have no gold or credit${paid.value
            ? ' left' : ''}.`, state);
        return true;
    }
    const bp = eshk.bill_p[0];
    const obj = bp_to_obj(bp, state);
    const ebillct = eshk.billct;
    const multiple = ebillct > 1 || obj.quan < bp.bquan
        || ibill[0].usedup === UndisclosedContainer;
    if(!purchase)
    if (money + eshk.credit < cheapest_item(ibillct, ibill)) {
        await message(`You don't have enough gold to buy${multiple ? ' any of' : ''} the item${
            plur(multiple ? 2 : 1)} ${ebillct > 1 ? "you've picked" : 'on your bill'}.`, state);
        if (stashed) await message('Maybe you have some gold stashed away?', state);
        return true;
    }
    let viaMenu = state.flags.menu_style !== MENU_TRADITIONAL;
    if (state.iflags.menu_requested) viaMenu = !viaMenu;
    let queued = false, itemize;
    do {
        if (purchase) {
            // A partly used stack can have two bill lines.
            let price = 0;
            for (const entry of ibill.slice(0, ibillct)) {
                if (entry.obj === purchase) {
                    entry.queuedpay = true;
                    price += entry.cost;
                }
            }
            if (await insufficient_funds(shkp, purchase, price, state, env))
                return false;
            queued = true;
            itemize = false;
            viaMenu = false;
        }else
        if (viaMenu) {
            if (!await menu_pick_pay_items(ibillct, ibill, state, env)) return true;
            queued = true;
            itemize = false;
            viaMenu = false;
        } else {
            const answer = !multiple ? 'y'
                : await (env.yn ?? yn_function)('Itemized billing?', 'ynq m', 'q', true, state);
            if (answer === 'q') return true;
            itemize = answer === 'y';
            viaMenu = answer === 'm';
        }
    } while (viaMenu);
    for (let i = 0; i < ibillct; ++i) {
        if (queued && !ibill[i].queuedpay) continue;
        const item = ibill[i].obj;
        let buy;
        if (ibill[i].usedup >= KnownContainer) {
            const result = await buy_container(shkp, i, ibillct, ibill, state, env);
            if (result === 0) buy = PAY_BUY;
            else {
                if (result === 2)
                    await verbalize(`You need to remove any unpaid items from that ${
                        simpleonames(item, state)} and buy them separately.`, state, env);
                buy = PAY_CANT;
            }
        } else {
            const bill = eshk.bill_p[ibill[i].bidx];
            const pass = ibill[i].usedup <= PartlyUsedUp ? 0 : 1;
            buy = await dopayobj(shkp, bill, item, pass, itemize, false, state, env);
            if (buy === PAY_BUY) update_bill(i, ibillct, ibill, eshk, bill, item, state);
        }
        if (buy === PAY_CANT) return false;
        if (buy === PAY_BROKE) { paid.value = true; return true; }
        if (buy === PAY_SKIP) continue;
        if (buy === PAY_BUY) {
            paid.value = true;
            if (itemize || queued) {
                update_inventory({ ...env, state });
                await (env.bot ?? bot)();
            }
        }
    }
    return true;
}

// C ref: shk.c buy_ok().
const buy_ok = (obj) => (obj?.unpaid ? GETOBJ_SUGGEST : GETOBJ_EXCLUDE);

// C ref: shk.c ia_buy(), #altbuy: the inventory action buys the selected item.
export async function ia_buy(state = game, env = {}) {
    const obj = await getobj('buy', buy_ok, GETOBJ_NOFLAGS, state);
    return obj?.unpaid ? pay_for(obj, state, env) : ECMD_CANCEL;
}

// C ref: shk.c dopay(), the #pay command.
export async function dopay(state = game, env = {}) {
    return pay_for(null, state, env);
}

// C ref: shk.c pay_for() (1743-2035), dopay()'s body; a purchase from the
// inventory menu pays only for that item. Payment is a live hero command:
// object quantities and billing flags stay changed across the prompts.
async function pay_for(purchase, state, env) {
    const message = env.message ?? ttyPline;
    const random = env.random ?? coreRandom;
    const pronoun = (mon, key) => genders[pronoun_gender(mon,
        PRONOUN_NO_IT | PRONOUN_HALLU, { state, random })][key];
    const paid = { value: false };
    const stashed = hidden_gold(true, state) > 0;
    state.multi = 0;
    let count = 0, seen = 0, nearby = 0, next = null, resident = null;
    for (let mon = next_shkp(state.level.monlist, false, state);
        mon; mon = next_shkp(mon.nmon, false, state)) {
        ++count;
        if (m_next2u(mon, state)) {
            if (next && !NOTANGRY(next)) continue;
            ++nearby;
            next = mon;
        }
        if (canspotmon(mon, state)) ++seen;
        if (inhishop(mon, state) && state.u.ushops[0] === mon.mextra.eshk.shoproom)
            resident = mon;
    }
    let shkp;
    if (purchase) {
        if (!resident || !onbill(purchase, resident, true)) {
            await message("This item is not on this shop's bill.", state);
            return ECMD_OK;
        }
        if (!m_next2u(resident, state) && !canspotmon(resident, state)) {
            await message('You cannot see the shopkeeper to pay.', state);
            return ECMD_OK;
        }
        if (resident.mextra.eshk.debit) {
            await message('You must settle your shop debt first.', state);
            return ECMD_OK;
        }
        shkp = resident;
    }else
    if (next && nearby === 1) shkp = next;
    else {
        const blind = Blind(state.u);
        if ((!count && (!blind || HTelepat(state.u) || ETelepat(state.u)))
            || (!blind && !seen)) {
            await message('There appears to be no shopkeeper here to receive your payment.', state);
            return ECMD_OK;
        }
        if (!seen) { await message("You can't see...", state); return ECMD_OK; }
        if (count === 1 && resident) shkp = resident;
        else if (seen === 1) {
            for (shkp = next_shkp(state.level.monlist, false, state);
                shkp; shkp = next_shkp(shkp.nmon, false, state))
                if (canspotmon(shkp, state)) break;
            if (shkp !== resident && !m_next2u(shkp, state)) {
                await message(`${Shknam(shkp, state)} is not near enough to receive your payment.`, state);
                return ECMD_OK;
            }
        } else {
            await message('Pay whom?', state);
            const cc = { x: state.u.ux, y: state.u.uy };
            if (await (env.getpos ?? getpos)(cc, true, 'the creature you want to pay', state) < 0)
                return ECMD_CANCEL;
            if (cc.x < 0) { await message('Try again...', state); return ECMD_OK; }
            if (u_at(cc.x, cc.y, state)) {
                await message('You are generous to yourself.', state);
                return ECMD_OK;
            }
            const mon = m_at(cc.x, cc.y, state);
            if (!cansee(cc.x, cc.y, state) && (!mon || !canspotmon(mon, state))) {
                await message(`You can't ${blind ? 'sense' : 'see'} anyone there.`, state);
                return ECMD_OK;
            }
            if (!mon) {
                await message('There is no one there to receive your payment.', state);
                return ECMD_OK;
            }
            if (!mon.isshk) {
                await message(`${Monnam(mon, state)} is not interested in your payment.`, state);
                return ECMD_OK;
            }
            if (mon !== resident && !m_next2u(mon, state)) {
                await message(`${Shknam(mon, state)} is too far to receive your payment.`, state);
                return ECMD_OK;
            }
            shkp = mon;
        }
        // C shk.c:1852 debugpline0() prints only when sysopt.debugfiles names the file, and the recorder's sysconf leaves DEBUGFILES unset (files.c:3138-3141, sys/unix/sysconf:127).
        if (!shkp) return ECMD_OK;
    }
    const eshk = shkp.mextra.eshk;
    const robbed = eshk.robbed;
    if (robbed || eshk.billct || eshk.debit) await rouse_shk(shkp, true, state, env);
    if (helpless(shkp)) {
        await message(`${Shknam(shkp, state)} ${random.rn2(2)
            ? 'seems to be napping' : "doesn't respond"}.`, state);
        return ECMD_OK;
    }
    if (shkp !== resident && NOTANGRY(shkp)) {
        const money = money_cnt(state.invent);
        if (!robbed) await message(`You do not owe ${shkname(shkp, state)} anything.`, state);
        else if (!money) {
            await message(`You ${stashed ? 'seem to ' : ''}have no gold.`, state);
            if (stashed) await message('But you have some gold stashed away.', state);
        } else {
            if (money > robbed) {
                await message(`You give ${shkname(shkp, state)} the ${robbed} gold piece${plur(robbed)} ${
                    pronoun(shkp, 'he')} asked for.`, state);
                await pay(robbed, shkp, state, env);
            } else {
                await message(`You give ${shkname(shkp, state)} all your${stashed ? ' openly kept' : ''} gold.`, state);
                await pay(money, shkp, state, env);
                if (stashed) await message('But you have hidden gold!', state);
            }
            if (money < Math.trunc(robbed / 2) || (money < robbed && stashed))
                await message(`Unfortunately, ${pronoun(shkp, 'he')} doesn't look satisfied.`, state);
            else await make_happy_shk(shkp, false, state, env);
        }
        return ECMD_TIME;
    }
    if (!eshk.billct && !eshk.debit) {
        const money = money_cnt(state.invent);
        const noMoney = `Moreover, you${stashed ? ' seem to' : ''} have no gold.`;
        if (!robbed && NOTANGRY(shkp)) {
            await message(`You do not owe ${shkname(shkp, state)} anything.`, state);
            if (!money) await message(noMoney, state);
        } else if (robbed) {
            await message(`${shkname(shkp, state)} is after blood, not gold!`, state);
            if (money < Math.trunc(robbed / 2) || (money < robbed && stashed)) {
                if (!money) await message(noMoney, state);
                else await message(`Besides, you don't have enough to interest ${pronoun(shkp, 'him')}.`, state);
                return ECMD_TIME;
            }
            await message(`But since ${pronoun(shkp, 'his')} shop has been robbed recently,`, state);
            await message(`you ${money < robbed ? 'partially ' : ''}compensate ${shkname(shkp, state)} for ${
                pronoun(shkp, 'his')} losses.`, state);
            await pay(money < robbed ? money : robbed, shkp, state, env);
            await make_happy_shk(shkp, false, state, env);
        } else {
            await message(`${Shknam(shkp, state)} is after your hide, not your gold!`, state);
            if (money < 1000) {
                if (!money) await message(noMoney, state);
                else await message(`Besides, you don't have enough to interest ${pronoun(shkp, 'him')}.`, state);
                return ECMD_TIME;
            }
            await message(`You try to appease ${canspotmon(shkp, state)
                ? x_monnam(shkp, ARTICLE_THE, 'angry', 0, false, state) : shkname(shkp, state)} by giving ${
                pronoun(shkp, 'him')} 1000 gold pieces.`, state);
            await pay(1000, shkp, state, env);
            if (String(eshk.customer ?? '').slice(0, PL_NSIZ)
                !== String(state.plname ?? '').slice(0, PL_NSIZ) || random.rn2(3))
                await make_happy_shk(shkp, false, state, env);
            else await message(`But ${shkname(shkp, state)} is as angry as ever.`, state);
        }
        return ECMD_TIME;
    }
    if (shkp !== resident) {
        // Reached when the keeper was moved out of his shop without
        // make_angry_shk()'s setpaid(), as mhurtle() does, and is billing.
        await impossible('dopay: not to shopkeeper?', state);
        if (resident) setpaid(resident, state);
        return ECMD_OK;
    }
    if (eshk.debit) {
        let debt = eshk.debit;
        const loan = eshk.loan;
        const money = money_cnt(state.invent);
        await message(`You owe ${shkname(shkp, state)} ${debt} ${currency(debt, state)} ${loan
            ? loan === debt ? 'you picked up in the store.'
                : 'for gold picked up and the use of merchandise.'
            : 'for the use of merchandise.'}`, state);
        if (money + eshk.credit < debt) {
            await message(`But you don't${stashed ? ' seem to' : ''} have enough gold${
                eshk.credit ? ' or credit' : ''}.`, state);
            return ECMD_TIME;
        }
        if (eshk.credit >= debt) {
            eshk.credit -= debt;
            eshk.debit = eshk.loan = 0;
            await message('Your debt is covered by your credit.', state);
        } else if (!eshk.credit) {
            await money2mon(shkp, debt, state);
            eshk.debit = eshk.loan = 0;
            await message('You pay that debt.', state);
            state.disp.botl = true;
        } else {
            debt -= eshk.credit;
            eshk.credit = 0;
            await money2mon(shkp, debt, state);
            eshk.debit = eshk.loan = 0;
            await message('That debt is partially offset by your credit.', state);
            await message('You pay the remainder.', state);
            state.disp.botl = true;
        }
        paid.value = true;
    }
    let done = true;
    if (eshk.billct) {
        const { ibillct, ibill } = make_itemized_bill(shkp, state);
        if (!await pay_billed_items(shkp, ibillct, ibill, stashed, paid, state, env,
            purchase)) done = false;
    }
    if (done && NOTANGRY(shkp) && paid.value) {
        const shop = SHTYPES[eshk.shoptype - SHOPBASE].name;
        const punctuation = eshk.surcharge ? '.' : '!';
        if (!Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize(`Thank you for shopping in ${s_suffix(shkname(shkp, state))} ${shop}${punctuation}`,
                state, env);
        } else {
            await message(`${Shknam(shkp, state)} nods${eshk.surcharge ? '' : ' appreciatively'} at you for shopping in ${
                pronoun(shkp, 'his')} ${shop}${punctuation}`, state);
        }
    }
    if (paid.value) update_inventory({ ...env, state });
    state.iflags.menu_requested = false;
    return paid.value ? ECMD_TIME : ECMD_OK;
}

// C ref: shk.c cost_per_charge() (5627-5684). Keep each special use rate
// beside the normal item price; all integer divisions truncate as C long does.
export function cost_per_charge(shopkeeper, otmp, altusage, state = game) {
    if (!shopkeeper || !inhishop(shopkeeper, state)) return 0;

    let price = get_cost(otmp, shopkeeper, state);
    if (otmp.otyp === MAGIC_LAMP) {
        if (!altusage) price = Math.trunc(objectType(OIL_LAMP, state).oc_cost);
        else price += Math.trunc(price / 3);
    } else if (otmp.otyp === MAGIC_MARKER) {
        price = Math.trunc(price / 2);
    } else if (otmp.otyp === BAG_OF_TRICKS || otmp.otyp === HORN_OF_PLENTY) {
        if (!altusage) price = Math.trunc(price / 5);
    } else if (otmp.otyp === CRYSTAL_BALL || otmp.otyp === OIL_LAMP
        || otmp.otyp === BRASS_LANTERN
        || (otmp.otyp >= MAGIC_FLUTE
            && otmp.otyp <= DRUM_OF_EARTHQUAKE)
        || otmp.oclass === WAND_CLASS) {
        if (otmp.spe > 1) price = Math.trunc(price / 4);
    } else if (otmp.oclass === SPBOOK_CLASS) {
        price -= Math.trunc(price / 5);
    } else if (otmp.otyp === CAN_OF_GREASE || otmp.otyp === TINNING_KIT
        || otmp.otyp === EXPENSIVE_CAMERA) {
        price = Math.trunc(price / 10);
    } else if (otmp.otyp === POT_OIL) {
        price = Math.trunc(price / 5);
    }
    return price;
}

// C ref: shk.c check_unpaid_usage() (5688-5733). C bills a partial use only
// after the unpaid/shop/charge guards, then selects its message and RNG branch,
// speaks when the resident keeper can be heard, and adds the fee to shop debt.
export async function check_unpaid_usage(otmp, altusage, state = game, env = {}) {
    if (!otmp.unpaid || !state.u?.ushops?.[0]
        || (otmp.spe <= 0 && objectType(otmp, state).oc_charged))
        return;

    const shopkeeper = shop_keeper(state.u.ushops[0], state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return;
    const price = cost_per_charge(shopkeeper, otmp, altusage, state);
    if (price === 0) return;

    const random = env.random ?? coreRandom;
    let first = '';
    let second = '';
    let line;
    if (otmp.oclass === SPBOOK_CLASS) {
        const scolding = `This is no free library, ${cad(false, state)}!  `;
        first = random.rn2(2) ? scolding : '';
        second = shopkeeper.mextra.eshk.debit > 0 ? ' an additional' : '';
        line = `${first}You owe${second} ${price} ${currency(price, state, env)}.`;
    } else if (otmp.otyp === POT_OIL) {
        line = `That will cost you ${price} ${currency(price, state, env)} (Yendorian Fuel Tax).`;
    } else if (altusage
        && (otmp.otyp === BAG_OF_TRICKS || otmp.otyp === HORN_OF_PLENTY)) {
        if (!random.rn2(3)) first = 'Whoa!  ';
        if (!random.rn2(3)) first = 'Watch it!  ';
        line = `${first}Emptying that will cost you ${price} ${currency(price, state, env)}.`;
    } else {
        if (!random.rn2(3)) first = 'Hey!  ';
        if (!random.rn2(3)) second = 'Ahem.  ';
        // fmt "%s%sUsage fee, %ld %s." takes arg1 then arg2.
        line = `${first}${second}Usage fee, ${price} ${currency(price, state, env)}.`;
    }

    if (!Deaf(state.u) && !muteshk(shopkeeper)) {
        set_voice(shopkeeper, 0, 80, 0, state);
        await verbalize(line, state, { message: env.message ?? ttyPline });
        await exercise(A_WIS, true, state, random);
    }
    shopkeeper.mextra.eshk.debit += price;
}

// C ref: shk.c check_unpaid() (5737-5742), the normal-use adapter.
export async function check_unpaid(otmp, state = game, env = {}) {
    await check_unpaid_usage(otmp, false, state, env);
}

// C ref: shk.c use_unpaid_trapobj() (6101-6114). Applying an unpaid trap uses
// it up for billing before the set_trap occupation begins.
export async function use_unpaid_trapobj(otmp, x, y, state = game, env = {}) {
    if (!otmp.unpaid) return;
    if (!Deaf(state.u)) {
        const shopkeeper = find_objowner(otmp, x, y, state);
        if (shopkeeper && !muteshk(shopkeeper)) {
            // SetVoice is an empty macro in this recorder's no-sound build.
            await verbalize('You set it, you buy it!', state, {
                message: env.message ?? ttyPline,
            });
        }
    }
    // C discards bill_dummy_object()'s void result but observes its billing
    // records, generated ID, and otmp unpaid/no_charge mutation.
    await bill_dummy_object(otmp, { ...env, state });
}

// C ref: shk.c costly_spot().
export function costly_spot(x, y, state = game) {
    if (!state.level?.flags?.has_shop) return false;
    const roomno = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return false;
    const extension = shopkeeper.mextra.eshk;
    return inside_shop(x, y, state) === roomno
        && !(x === extension.shk.x && y === extension.shk.y);
}

// C ref: shk.c costly_adjacent() (5369-5381). Boundary squares and the free
// spot immediately inside a shop door retain shop ownership for sanity checks.
export function costly_adjacent(shopkeeper, x, y, state = game) {
    if (!shopkeeper || !inhishop(shopkeeper, state) || !isok(x, y))
        return false;
    const extension = shopkeeper.mextra.eshk;
    const location = state.level?.at(x, y);
    return Boolean(location?.edge
        || (x === extension.shk.x && y === extension.shk.y));
}

// C ref: shk.c NOTANGRY() (54). Peacefulness is the whole test; shk.c also
// assigns through this macro, which is why it is written as a field read.
function NOTANGRY(monster) {
    return Boolean(monster.mpeaceful);
}

// C ref: shk.c muteshk() (58). MS_ANIMAL is the last animal noise of
// monflag.h's `enum ms_sounds`, so `<=` covers every species that grunts
// rather than talks.
function muteshk(shopkeeper) {
    return helpless(shopkeeper) || shopkeeper.data.msound <= MS_ANIMAL;
}

// C ref: shk.c shop_object() (5386-5402). sounds.c dochat() calls it to decide
// whether standing on shop goods turns #chat into a price quote, so it answers
// an object only when the square is charged and the resident shopkeeper is
// present, peaceful, awake and able to speak.
//
// The loop leaves otmp holding the first object of the pile that is not gold,
// or null when the pile is empty or holds nothing but gold.
export function shop_object(x, y, state = game) {
    const roomno = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return null;

    let otmp = state.level?.objects?.[x]?.[y] ?? null;
    for (; otmp; otmp = otmp.nexthere)
        if (otmp.oclass !== COIN_CLASS) break;
    /* note: otmp might have ->no_charge set, but that's ok */
    return (otmp && costly_spot(x, y, state) && NOTANGRY(shopkeeper)
            && !muteshk(shopkeeper))
        ? otmp
        : null;
}

// C ref: shk.c price_quote() (5406-5464). #chat uses this before requesting
// a direction when the hero stands on sale goods. The TTY menu helper owns
// the NHW_MENU creation, line writes, blocking display, and destruction.
export async function price_quote(firstObj, state = game, env = {}) {
    let shopkeeper = shop_keeper(inside_shop(state.u.ux, state.u.uy, state), state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) return;

    const lines = ['Fine goods for sale:', ''];
    let cost = 0;
    let contentsOnly = false;
    let count = 0;
    let quotedLine = '';
    for (let obj = firstObj; obj; obj = obj.nexthere) {
        if (obj.oclass === COIN_CLASS) continue;
        cost = obj.no_charge || obj === state.uball || obj === state.uchain
            ? 0 : get_cost(obj, shopkeeper, state);
        contentsOnly = !cost;
        if (hasContents(obj))
            cost += contained_cost(obj, shopkeeper, 0, false, false, state);
        if (obj.globby) cost *= get_pricing_units(obj, state);

        if (!cost) contentsOnly = false;
        const price = cost
            ? `${cost} ${currency(cost, state)}${obj.quan > 1 ? ' each' : ''}`
            : 'no charge';
        const objectName = `${contentsOnly ? 'the contents of ' : ''}`
            + donameFresh(obj, state);
        quotedLine = `${objectName}, ${price}`;
        lines.push(quotedLine);
        count++;
    }

    if (count > 1) {
        await displayTtyMenuTextWindow(state, lines);
    } else if (count === 1) {
        if (!cost) {
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(`${upstart(quotedLine)}!`, state, env);
        } else {
            const name = `${contentsOnly ? 'the contents of ' : ''}${donameFresh(firstObj, state)}`;
            set_voice(shopkeeper, 0, 80, 0, state);
            // verbalize()'s arguments draw in the order written: currency()
            // before shk_embellish().
            const unit = currency(cost, state);
            const embellishment = contentsOnly ? '.'
                : shk_embellish(firstObj, cost, state, env);
            await verbalize(`${upstart(name)}, price ${cost} ${unit}`
                + `${firstObj.quan > 1 ? ' each' : ''}${embellishment}`, state, env);
        }
    }
}

// C ref: shk.c shk_embellish() (5468-5504). Its rn2 calls are part of the
// core gameplay stream; the remaining branch is an artifact-only fallback.
function shk_embellish(item, cost, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    if (!random.rn2(3)) {
        let choice = random.rn2(5);
        if (choice === 0)
            choice = cost < 100 ? 1 : cost < 500 ? 2 : 3;
        switch (choice) {
        case 4: {
            if (cost < 10) break;
            const oc = objectType(item, state);
            if (item.oclass === FOOD_CLASS) return ", gourmets' delight!";
            if (oc.oc_name_known
                ? oc.oc_magic
                : [AMULET_CLASS, RING_CLASS, WAND_CLASS, POTION_CLASS,
                    SCROLL_CLASS, SPBOOK_CLASS].includes(item.oclass))
                return ', painstakingly developed!';
            return ', superb craftsmanship!';
        }
        case 3: return ', finest quality.';
        case 2: return ', an excellent choice.';
        case 1: return ', a real bargain.';
        default: break;
        }
    } else if (item.oartifact) {
        return ', one of a kind!';
    }
    return '.';
}

// C ref: decl.c c_common_strings.c_the_your (39-52), indexed by carried().
const the_your = ['the', 'your'];

// C ref: shk.c shk_owns() (5884-5898). C answers the shopkeeper's possessive,
// or "the" where the shop has no resident, for an unpaid object and for one
// lying on a charged shop square.
function shk_owns(obj, state) {
    const spot = get_obj_location(obj, 0, state);
    if (spot && (obj.unpaid
        || (obj.where === OBJ_FLOOR && !obj.no_charge
            && costly_spot(spot.x, spot.y, state)))) {
        const shopkeeper = shop_keeper(
            inside_shop(spot.x, spot.y, state),
            state,
        );
        return shopkeeper
            ? s_suffix(shkname(shopkeeper, state))
            : 'the';
    }
    return null;
}

// C ref: shk.c mon_owns() (5899-5905).
function mon_owns(obj, state, env = {}) {
    if (obj.where === OBJ_MINVENT)
        return s_suffix(y_monnam(obj.ocarry, state, env));
    return null;
}

// C ref: shk.c shk_your() (5860-5873). Writes the ownership prefix, with its
// trailing space, that objnam.c yname() and ysimple_name() put in front of an
// object's name.
//
// Personal-name corpses need no prefix, and a unique unnamed corpse gets
// "the". Other objects try shop ownership, monster ownership, and then the
// ordinary carried or uncarried prefix in C's short-circuit order.
export function shk_your(obj, state = game, env = {}) {
    const corpseSpecies = obj?.otyp === CORPSE && ismnum(obj.corpsenm)
        ? state.mons?.[obj.corpsenm] : null;
    const namedCorpse = Boolean(corpseSpecies);
    if (namedCorpse && type_is_pname(corpseSpecies)) return '';
    if (namedCorpse && the_unique_pm(corpseSpecies)) return 'the ';

    const shopOwner = shk_owns(obj, state);
    if (shopOwner) return shopOwner + ' ';
    const monsterOwner = mon_owns(obj, state, env);
    if (monsterOwner) return monsterOwner + ' ';
    return the_your[carried(obj) ? 1 : 0] + ' ';
}

// C ref: shk.c Shk_Your() (5877-5882). Capitalize only the first byte of
// shk_your()'s source-owned prefix; names such as "Ozzy's " retain their case.
export function Shk_Your(obj, state = game, env = {}) {
    return upstart(shk_your(obj, state, env));
}



function roomNumbers(buffer) {
    const result = [];
    for (let index = 0; index < 5; ++index) {
        const roomno = Math.trunc(buffer?.[index] ?? 0);
        if (!roomno) break;
        result.push(roomno);
    }
    return result;
}

function copyRoomNumbers(target, source) {
    const rooms = roomNumbers(source);
    target.fill(0);
    for (let index = 0; index < rooms.length && index < target.length; ++index)
        target[index] = rooms[index];
}

// C ref: shk.c pacify_shk() (1344-1360). Make the keeper peaceful and, when
// requested, remove the surcharge from each active bill entry.
function pacify_shk(shopkeeper, clearSurcharge) {
    const eshk = shopkeeper.mextra.eshk;
    shopkeeper.mpeaceful = true;
    if (clearSurcharge && eshk.surcharge) {
        const bill = eshk.bill_p ?? [];
        const count = Math.trunc(eshk.billct ?? 0);
        eshk.surcharge = false;
        for (let index = 0; index < count; ++index) {
            const entry = bill[index];
            const reduction = Math.trunc((entry.price + 3) / 4);
            entry.price -= reduction;
        }
    }
}

// C ref: shk.c angry_shk_exists() (1275-1284). next_shkp() may restore a
// missing anger surcharge while this scan visits living shopkeepers.
export function angry_shk_exists(state = game) {
    for (let shopkeeper = next_shkp(
        state.level?.monlist ?? null, false, state,
    ); shopkeeper;
        shopkeeper = next_shkp(shopkeeper.nmon, false, state)) {
        if (!shopkeeper.mpeaceful)
            return true;
    }
    return false;
}

// C ref: shk.c kops_gone() (5606-5622). Save nmon before mongone() detaches
// each Keystone Kop from the current level chain.
async function kops_gone(silent, state, env) {
    let visible = 0;
    let monster = state.level?.monlist ?? null;
    while (monster) {
        const next = monster.nmon;
        if (monster.mhp > 0 && monster.data?.mlet === S_KOP) {
            if (canspotmon(monster, state)) ++visible;
            await mongone_async(monster, { ...env, state });
        }
        monster = next;
    }
    if (visible && !silent) {
        await (env.message ?? ttyPline)(
            `The Kop${plur(visible)} (disappointed) vanish${visible === 1 ? 'es' : ''} into thin air.`,
            state,
        );
    }
}

// C ref: shk.c make_happy_shoppers() (1438-1447).
export async function make_happy_shoppers(
    silentKops = false,
    state = game,
    env = {},
) {
    if (!angry_shk_exists(state)) {
        await kops_gone(silentKops, state, env);
        await pacify_guards(state);
    }
}

// C ref: shk.c make_happy_shk() (1394-1436). Covers payment and taming
// callers, including returning a settled shopkeeper to another level.
export async function make_happy_shk(
    shopkeeper,
    silentKops = false,
    state = game,
    env = {},
) {
    const eshk = shopkeeper.mextra.eshk;
    const wasMad = !shopkeeper.mpeaceful;

    pacify_shk(shopkeeper, false);
    eshk.following = 0;
    eshk.robbed = 0;
    if (state.urole?.mnum !== PM_ROGUE)
        adjalign(sgn(state.u.ualign.type), state);

    if (!inhishop(shopkeeper, state)) {
        const shopkeeperName = shkname(shopkeeper, state);
        let vanished = canseemon(shopkeeper, state);
        if (on_level(eshk.shoplevel, state.u.uz)) {
            await home_shk(shopkeeper, false, state, env);
            if (canspotmon(shopkeeper, state)) {
                await (env.message ?? ttyPline)(Shknam(shopkeeper, state)
                    + ' returns to '
                    + noitPronoun(shopkeeper, 'his', state, coreRandom)
                    + ' shop.', state);
                vanished = false;
            }
        } else {
            if (sensemon(shopkeeper, state)) vanished = true;
            const dropping = mdrop_special_objs(shopkeeper, { ...env, state });
            if (dropping && typeof dropping.then === 'function') await dropping;
            await migrate_to_level(shopkeeper,
                ledger_no(eshk.shoplevel, state), MIGR_APPROX_XY, eshk.shd,
                { ...env, state });
            eshk.dismiss_kops = true;
        }
        if (vanished)
            await (env.message ?? ttyPline)('Satisfied, '
                + shopkeeperName + ' suddenly disappears!', state);
    } else if (wasMad) {
        await (env.message ?? ttyPline)(
            Shknam(shopkeeper, state) + ' calms down.', state);
    }

    await make_happy_shoppers(silentKops, state, env);
}

function noitPronoun(shopkeeper, field, state, random) {
    const gender = genders[pronoun_gender(
        shopkeeper,
        PRONOUN_NO_IT | PRONOUN_HALLU,
        { state, random },
    )];
    return gender[field];
}


// C ref: shk.c u_entered_shop() (751-917). The source's void helper is
// exposed as a boolean for the existing JavaScript callers; every non-empty
// source path answers true after applying the same state and message order.
export async function u_entered_shop(
    enterstring,
    state = game,
    { message = ttyPline, random = coreRandom, directDochug = null } = {},
) {
    const roomno = Math.trunc(enterstring?.[0] ?? 0);
    if (!roomno) return false;

    const shopkeeper = shop_keeper(roomno, state);
    if (!shopkeeper) {
        const currentRooms = in_rooms(
            state.u.ux,
            state.u.uy,
            SHOPBASE,
            state,
        );
        const previousRooms = in_rooms(
            state.u.ux0,
            state.u.uy0,
            SHOPBASE,
            state,
        );
        // C compares the pointers returned by in_rooms(), whose offset in its
        // static buffer is determined by the number of matching rooms.
        if (!state.shk_empty_shops.includes(roomno)
            && currentRooms.length !== previousRooms.length) {
            await deserted_shop(enterstring, state, { message });
        }
        copyRoomNumbers(state.shk_empty_shops, state.u.ushops);
        state.u.ushops[0] = 0;
        return true;
    }

    const extension = shopkeeper.mextra.eshk;
    if (!inhishop(shopkeeper, state)) {
        // C installs the same diagnostic sentinel used by restshk() before
        // announcing a displaced keeper; no valid follow-up bill operation
        // consumes this sentinel in the supported path.
        extension.bill_p = -1000;
        if (!state.shk_empty_shops.includes(roomno))
            await deserted_shop(enterstring, state, { message });
        copyRoomNumbers(state.shk_empty_shops, state.u.ushops);
        state.u.ushops[0] = 0;
        return true;
    }

    record_achievement(ACH_SHOP, state);
    extension.bill_p = extension.bill ?? [];
    const playerName = String(state.plname ?? '').slice(0, PL_NSIZ - 1);
    if ((!extension.visitct || extension.customer)
        && strncmpi(extension.customer ?? '', playerName, PL_NSIZ) !== 0) {
        extension.visitct = 0;
        extension.following = false;
        extension.customer = playerName;
        pacify_shk(shopkeeper, true);
    }

    if (muteshk(shopkeeper) || extension.following)
        return true;

    const roll = random.rn2;
    const namingEnv = { random };
    if (Invis(state.u)) {
        await message(
            `${Shknam(shopkeeper, state, namingEnv)} senses your presence.`, state,
        );
        if (!Deaf(state.u) && !muteshk(shopkeeper)) {
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(
                'Invisible customers are not welcome!', state, { message },
            );
        } else {
            await message(
                `${Shknam(shopkeeper, state, namingEnv)} stands firm as if `
                + `${noitPronoun(
                    shopkeeper, 'he', state, random,
                )} knows you are there.`,
                state,
            );
        }
        return true;
    }

    const room = mapseen_room(roomno - ROOMOFFSET, state);
    const shopName = SHTYPES[room.rtype - SHOPBASE].name;
    if (!NOTANGRY(shopkeeper)) {
        if (!Deaf(state.u) && !muteshk(shopkeeper)) {
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(
                `So, ${playerName}, you dare return to `
                + `${s_suffix(shkname(shopkeeper, state, namingEnv))} ${shopName}?!`,
                state, { message },
            );
        } else {
            await message(
                `${Shknam(shopkeeper, state, namingEnv)} seems ${[
                    'quite upset', 'ticked off', 'furious',
                ][roll(3)]} over your return to ${noitPronoun(
                    shopkeeper, 'his', state, random,
                )} ${shopName}!`,
                state,
            );
        }
    } else if (extension.surcharge) {
        if (!Deaf(state.u) && !muteshk(shopkeeper)) {
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(
                `Back again, ${playerName}?  I've got my ${mbodypart(
                    shopkeeper, EYE,
                )} on you.`,
                state, { message },
            );
        } else {
            await message(
                `The atmosphere at ${s_suffix(shkname(shopkeeper, state, namingEnv))} `
                + `${shopName} seems unwelcoming.`,
                state,
            );
        }
    } else if (extension.robbed) {
        if (!Deaf(state.u)) {
            // Soundeffect(se_mutter_imprecations, 50) is compiled out by the
            // recorder's no-sound backend, so only the pline remains.
            await message(
                `${Shknam(shopkeeper, state, namingEnv)} `
                + 'mutters imprecations against shoplifters.',
                state,
            );
        } else {
            await message(
                `${Shknam(shopkeeper, state, namingEnv)} is combing through `
                + `${noitPronoun(
                    shopkeeper, 'his', state, random,
                )} inventory list.`,
                state,
            );
        }
    } else if (!Deaf(state.u) && !muteshk(shopkeeper)) {
        set_voice(shopkeeper, 0, 80, 0, state);
        await verbalize(
            `${Hello(state.urole, shopkeeper)}, ${playerName}!  `
            + `Welcome${extension.visitct++ ? ' again' : ''} to `
            + `${s_suffix(shkname(shopkeeper, state, namingEnv))} ${shopName}!`,
            state, { message },
        );
    } else {
        await message(
            `You enter ${s_suffix(shkname(shopkeeper, state, namingEnv))} `
            + `${shopName}${extension.visitct++ ? ' again' : ''}!`,
            state,
        );
    }

    // Teleporting into a shop skips the block_door path. A walking arrival
    // can still be outside the strict interior, where C gives the keeper an
    // extra direct dochug() turn to block entry.
    if (!inside_shop(state.u.ux, state.u.uy, state)) {
        let shouldBlock = false;
        let count = 0;
        let tool;
        let pick = carrying(PICK_AXE, state);
        let mattock = carrying(DWARVISH_MATTOCK, state);
        const notUpset = !extension.surcharge;

        if (pick || mattock) {
            count = 1;
            if (pick && mattock) {
                tool = 'digging tool';
                count = 2;
            } else if (pick) {
                tool = 'pick-axe';
                for (pick = pick.nobj; pick; pick = pick.nobj)
                    if (pick.otyp === PICK_AXE) ++count;
            } else {
                tool = 'mattock';
                for (mattock = mattock.nobj; mattock; mattock = mattock.nobj)
                    if (mattock.otyp === DWARVISH_MATTOCK) ++count;
                if (!Blind(state.u)) {
                    discover_object(
                        DWARVISH_MATTOCK,
                        true,
                        true,
                        true,
                        state,
                        { random },
                    );
                }
            }
            if (!Deaf(state.u) && !muteshk(shopkeeper)) {
                set_voice(shopkeeper, 0, 80, 0, state);
                await verbalize(
                    `${notUpset ? 'Will you please leave your' : 'Leave the'} `
                    + `${tool}${plur(count)} outside${notUpset ? '?' : '.'}`,
                    state, { message },
                );
            } else {
                await message(
                    `${Shknam(shopkeeper, state, namingEnv)} ${notUpset ? 'is hesitant' : 'refuses'} `
                    + `to let you in with your ${tool}${plur(count)}.`,
                    state,
                );
            }
            shouldBlock = true;
        } else if (state.u.usteed) {
            if (!Deaf(state.u) && !muteshk(shopkeeper)) {
                set_voice(shopkeeper, 0, 80, 0, state);
                await verbalize(
                    `${notUpset ? 'Will you please leave' : 'Leave'} `
                    + `${y_monnam(state.u.usteed, state, namingEnv)} outside`
                    + `${notUpset ? '?' : '.'}`,
                    state, { message },
                );
            } else {
                await message(
                    `${Shknam(shopkeeper, state, namingEnv)} ${notUpset ? "doesn't want" : 'refuses'} `
                    + `to let you in while you're riding ${y_monnam(state.u.usteed, state, namingEnv)}.`,
                    state,
                );
            }
            shouldBlock = true;
        } else {
            shouldBlock = Fast(state.u)
                && Boolean(
                    sobj_at(PICK_AXE, state.u.ux, state.u.uy, state)
                    || sobj_at(
                        DWARVISH_MATTOCK,
                        state.u.ux,
                        state.u.uy,
                        state,
                    ),
                );
        }
        if (shouldBlock) {
            if (typeof directDochug !== 'function')
                throw new TypeError('u_entered_shop requires direct dochug for should_block');
            await directDochug(shopkeeper);
        }
    }
    return true;
}

// C ref: shk.c sellobj_state() (3913-3924). Switches the shopkeeper's billing
// mode. SELL_NORMAL primes sell_response to 'a' for automatic selling; other
// values clear it so the next deliberate sale can ask for a response.
// use_container() calls sellobj_state(SELL_NORMAL) at containerdone to restore
// the default state after in_container() may have changed it.
export function sellobj_state(deliberate, state = game) {
    state.gs ??= {};
    state.gs.sell_response = (deliberate !== 0) ? '\0' : 'a';
    state.gs.sell_how = deliberate;
    state.ga ??= {};
    state.ga.auto_credit = false;
}

// C ref: shk.c dropped_container() (3064-3083). The top-level container's
// ownership is decided by sellobj(); this recursive walk updates only nested
// non-coin objects, preserving billed contents and saleable stock.
function dropped_container(obj, shkp, sale, state = game) {
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        if (!item.unpaid && !(sale && saleable(shkp, item, state)))
            item.no_charge = 1;
        if (hasContents(item)) dropped_container(item, shkp, sale, state);
    }
}

// C ref: shk.c special_stock() (3103-3144). The C helper returns TRUE only
// for the Invocation candelabrum in a candle shop; its caller suppresses the
// ordinary uninterested message for that case.
async function special_stock(obj, shkp, quietly, state = game, env = {}) {
    if (shkp.mextra.eshk.shoptype !== CANDLESHOP
        || obj.otyp !== CANDELABRUM_OF_INVOCATION)
        return false;

    if (!quietly) {
        const message = env.message ?? ttyPline;
        if (is_izchak(shkp, true, state) && !state.u.uevent?.invoked) {
            if (Deaf(state.u) || muteshk(shkp)) {
                await message(`${Shknam(shkp, state, env)} seems ${
                    obj.spe < 7 ? 'horrified' : 'concerned'} that you want to sell that.`, state);
            } else {
                set_voice(shkp, 0, 80, 0, state);
                await verbalize("No thanks, I'd hang onto that if I were you.", state, env);
                if (obj.spe < 7) {
                    set_voice(shkp, 0, 80, 0, state);
                    await verbalize(`You'll need ${7 - obj.spe}${
                        obj.spe > 0 ? ' more' : ''} candle${plur(7 - obj.spe)} to go along with it.`, state, env);
                }
            }
        } else if (!Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize("I won't stock that.  Take it out of here!", state, env);
        } else {
            // 3135-3137: pline()'s arguments draw in the order written,
            // Shknam() before noit_mhis().
            await message(`${Shknam(shkp, state, env)} shakes ${
                noitPronoun(shkp, 'his', state, env.random ?? coreRandom)} ${
                mbodypart(shkp, HEAD)} in refusal.`, state);
        }
    }
    return true;
}

// C ref: shk.c donate_gold() (3877-3910). `selling` distinguishes gold the
// hero drops from gold refunded after a kick; both paths update the same
// debit, loan and credit fields before printing the source message.
export async function donate_gold(gold, shkp, selling, state = game, env = {}) {
    const eshk = shkp.mextra.eshk;
    const message = env.message ?? ttyPline;
    if (eshk.debit >= gold) {
        if (eshk.loan) eshk.loan = Math.max(eshk.loan - gold, 0);
        eshk.debit -= gold;
        await message(`Your debt is ${eshk.debit ? 'partially ' : ''}paid off.`, state);
    } else {
        const delta = gold - eshk.debit;
        eshk.credit += delta;
        if (eshk.debit) {
            eshk.debit = 0;
            eshk.loan = 0;
            await message('Your debt is paid off.', state);
        }
        if (eshk.credit === delta) {
            await message(`You have ${selling ? '' : 're-'}established ${delta} ${
                currency(delta, state)} credit.`, state);
        } else {
            await message(`${delta} ${currency(delta, state)} added${
                selling ? '' : ' back'} to your credit; total is now ${eshk.credit} ${
                currency(eshk.credit, state)}.`, state);
        }
    }
}

// C ref: shk.c sellobj() (3927-4194). This is the complete floor-sale
// decision tree; its callers place the object first and stack it only after
// this function has finished changing billing and shop ownership.
export async function sellobj(obj, x, y, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    state.gs ??= {};
    state.ga ??= {};
    const rooms = in_rooms(x, y, SHOPBASE, state);
    if (!state.u?.ushops?.[0]) return;
    const shkp = shop_keeper(rooms[0] ?? 0, state);
    if (!shkp || !inhishop(shkp, state) || !costly_spot(x, y, state)) return;

    const container = hasContents(obj);
    const isgold = obj.oclass === COIN_CLASS;
    if (obj.unpaid && !container && !isgold) {
        sub_one_frombill(obj, shkp, state, env);
        return;
    }

    let cltmp = 0, gltmp = 0;
    let cgold = false;
    if (container) {
        cltmp = contained_cost(obj, shkp, cltmp, true, false, state);
        gltmp += contained_gold(obj, true);
        cgold = gltmp > 0;
    }
    const saleitem = saleable(shkp, obj, state);
    let ltmp = 0;
    if (!isgold && !obj.unpaid && saleitem)
        ltmp = set_cost(obj, shkp, state);
    let offer = ltmp + cltmp;

    // The source wakes the keeper before reading anger and every later branch.
    await rouse_shk(shkp, true, state, env);
    const eshk = shkp.mextra.eshk;
    if (!NOTANGRY(shkp)) {
        if (!Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize('Thank you, scum!', state, env);
        } else {
            await message(`${Shknam(shkp, state, env)} smirks with satisfaction.`, state);
        }
        subfrombill(obj, shkp, state, env);
        return;
    }

    if (!(isgold || cgold)
        && ((offer + gltmp) === 0 || state.gs.sell_how === SELL_DONTSELL)) {
        const unpaid = is_unpaid(obj);
        if (container) {
            dropped_container(obj, shkp, false, state);
            if (!obj.unpaid) obj.no_charge = 1;
            if (unpaid) subfrombill(obj, shkp, state, env);
        } else obj.no_charge = 1;
        if (!unpaid && state.gs.sell_how !== SELL_DONTSELL
            && !await special_stock(obj, shkp, false, state, env)) {
            await message(`${Shknam(shkp, state, env)} seems uninterested.`, state);
        }
        return;
    }

    if (eshk.robbed) {
        if (isgold) offer = obj.quan;
        else if (cgold) offer += cgold;
        eshk.robbed -= offer < 0 ? 1 : 0;
        if (eshk.robbed) eshk.robbed = 0;
        if (offer && !Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize(
                'Thank you for your contribution to restock this recently plundered shop.',
                state,
                env,
            );
        }
        subfrombill(obj, shkp, state, env);
        return;
    }

    if (isgold || cgold) {
        if (!cgold) gltmp = obj.quan;
        await donate_gold(gltmp, shkp, true, state, env);
        if (!offer || state.gs.sell_how === SELL_DONTSELL) {
            if (!isgold) {
                if (container) dropped_container(obj, shkp, false, state);
                if (!obj.unpaid) obj.no_charge = 1;
                subfrombill(obj, shkp, state, env);
            }
            return;
        }
    }

    if ((!saleitem && !(container && cltmp > 0)) || eshk.billct === BILLSZ
        || obj.oclass === BALL_CLASS || obj.oclass === CHAIN_CLASS
        || offer === 0 || (obj.oclass === FOOD_CLASS && obj.oeaten)
        || (isCandle(obj)
            && obj.age < 20 * objectType(obj, state).oc_cost)) {
        await message(`${Shknam(shkp, state, env)} seems uninterested${
            cgold ? ' in the rest' : ''}.`, state);
        if (container) dropped_container(obj, shkp, false, state);
        obj.no_charge = 1;
        return;
    }

    const shkmoney = money_cnt(shkp.minvent, state);
    if (!shkmoney) {
        const tmpcr = Math.trunc(offer * 9 / 10) + (offer <= 1 ? 1 : 0);
        let answer;
        if (state.gs.sell_how === SELL_NORMAL || state.ga.auto_credit) {
            answer = state.gs.sell_response = 'y';
        } else if (state.gs.sell_response !== 'n') {
            await message(`${Shknam(shkp, state, env)} cannot pay you at present.`, state);
            const prefix = `Will you accept ${tmpcr} ${currency(tmpcr, state)} in credit for `;
            record_price_quote(obj.otyp, Math.trunc(tmpcr / obj.quan), false, state);
            const query = safe_qbuf(prefix, '?', obj, donameFresh,
                thesimpleoname, obj.quan === 1 ? 'that' : 'those', state);
            answer = await yn_function(query, 'ynaq', 'y', true, state);
            if (answer === 'a') {
                answer = 'y';
                state.ga.auto_credit = true;
            }
        } else answer = 'n';

        if (answer === 'y') {
            await shk_names_obj(shkp, obj,
                state.gs.sell_how !== SELL_NORMAL
                    ? 'traded %s for %ld zorkmid%s in %scredit.'
                    : 'relinquish %s and acquire %ld zorkmid%s in %scredit.',
                tmpcr, eshk.credit > 0 ? 'additional ' : '', state, env);
            eshk.credit += tmpcr;
            if (container) dropped_container(obj, shkp, true, state);
            subfrombill(obj, shkp, state, env);
        } else {
            if (answer === 'q') state.gs.sell_response = 'n';
            if (container) dropped_container(obj, shkp, false, state);
            if (!obj.unpaid) obj.no_charge = 1;
            subfrombill(obj, shkp, state, env);
        }
        return;
    }

    const shortFunds = offer > shkmoney;
    if (shortFunds) offer = shkmoney;
    let onlyPartiallyYourContents = false;
    let query = null;
    const hasSellResponse = Boolean(state.gs.sell_response
        && state.gs.sell_response !== '\0');
    if (!hasSellResponse) {
        let yourc = 0;
        let shksc = 0;
        if (container) {
            shksc = count_contents(obj, true, true, false, true, state);
            yourc = count_contents(obj, true, true, true, true, state) - shksc;
            onlyPartiallyYourContents = Boolean(shksc && yourc);
        }
        const prefix = `${Shknam(shkp, state, env)} offers${
            shortFunds ? ' only' : ''} ${offer} gold piece${plur(offer)} for ${
            cltmp && !ltmp ? yourc === 1 ? 'your item in ' : 'your items in ' : ''}${
            obj.unpaid ? 'the' : 'your'} `;
        const one = !ltmp ? yourc === 1 : obj.quan === 1 && !cltmp;
        const suffix = `${cltmp && ltmp
            ? onlyPartiallyYourContents
                ? yourc === 1 ? ' and item inside' : ' and items inside'
                : ' and its contents'
            : ''}.  Sell ${one ? 'it' : 'them'}?`;
        record_price_quote(obj.otyp, Math.trunc(offer / obj.quan), false, state);
        query = safe_qbuf(prefix, suffix, obj, xnameFresh,
            simpleonames, one ? 'that' : 'those', state);
    }

    // C builds qbuf only for the initial query; a cached sell_response skips
    // both object naming and its observation side effects.
    const answer = hasSellResponse
        ? state.gs.sell_response
        : await yn_function(query, 'ynaq', 'n', true, state);
    if (answer === 'q') {
        state.gs.sell_response = 'n';
        if (container) dropped_container(obj, shkp, false, state);
        if (!obj.unpaid) obj.no_charge = 1;
        subfrombill(obj, shkp, state, env);
    } else if (answer === 'n') {
        if (container) dropped_container(obj, shkp, false, state);
        if (!obj.unpaid) obj.no_charge = 1;
        subfrombill(obj, shkp, state, env);
    } else if (answer === 'a') {
        state.gs.sell_response = 'y';
        if (container) dropped_container(obj, shkp, true, state);
        if (!obj.unpaid && !saleitem) obj.no_charge = 1;
        subfrombill(obj, shkp, state, env);
        await pay(-offer, shkp, state, env);
        await shk_names_obj(shkp, obj,
            state.gs.sell_how !== SELL_NORMAL
                ? (!ltmp && cltmp && onlyPartiallyYourContents
                    ? 'sold some items inside %s for %ld gold piece%s.%s'
                    : 'sold %s for %ld gold piece%s.%s')
                : 'relinquish %s and receive %ld gold piece%s in compensation.%s',
            offer, '', state, env);
    } else if (answer === 'y') {
        if (container) dropped_container(obj, shkp, true, state);
        if (!obj.unpaid && !saleitem) obj.no_charge = 1;
        subfrombill(obj, shkp, state, env);
        await pay(-offer, shkp, state, env);
        await shk_names_obj(shkp, obj,
            state.gs.sell_how !== SELL_NORMAL
                ? (!ltmp && cltmp && onlyPartiallyYourContents
                    ? 'sold some items inside %s for %ld gold piece%s.%s'
                    : 'sold %s for %ld gold piece%s.%s')
                : 'relinquish %s and receive %ld gold piece%s in compensation.%s',
            offer, '', state, env);
    } else {
        await impossible('invalid sell response', state, env);
    }
}

// C ref: shk.c shk_chat() (5521-5601). sounds.c:domonnoise() reaches this
// conversation when MS_SELL passes its existing hallucination and silence gate.
export async function shk_chat(shkp, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    const random = env.random ?? coreRandom;
    if (!shkp.isshk) {
        await message(`${Monnam(shkp, state, env)} asks whether you've seen any untended shops recently.`, state);
        return;
    }
    const eshk = shkp.mextra.eshk;
    const speaks = () => !Deaf(state.u) && !muteshk(shkp);
    if (!NOTANGRY(shkp)) {
        await message(`${Shknam(shkp, state, env)} ${
            speaks() ? 'mentions' : 'indicates'} how much ${
            noitPronoun(shkp, 'he', state, random)} dislikes ${
            eshk.robbed ? 'non-paying' : 'rude'} customers.`, state);
    } else if (eshk.following) {
        const customer = textBytes(eshk.customer ?? '').slice(0, PL_NSIZ);
        const player = textBytes(state.plname ?? '').slice(0, PL_NSIZ);
        const isCustomer = customer.length === player.length
            && customer.every((byte, i) => byte === player[i]);
        if (!isCustomer) {
            if (speaks()) {
                set_voice(shkp, 0, 80, 0, state);
                await verbalize(`${Hello(state.urole, shkp)} ${
                    state.plname}!  I was looking for ${eshk.customer}.`, state, env);
            }
            eshk.following = 0;
        } else if (speaks()) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize(`${Hello(state.urole, shkp)} ${
                state.plname}!  Didn't you forget to pay?`, state, env);
        } else {
            await message(`${Shknam(shkp, state, env)} taps you on the ${
                body_part(ARM, state.youmonst)}.`, state);
        }
    } else if (eshk.billct) {
        const total = addupbill(shkp) + eshk.debit;
        await message(`${Shknam(shkp, state, env)} ${
            speaks() ? 'says' : 'indicates'} that your bill comes to ${total} ${
            currency(total, state)}.`, state);
    } else if (eshk.debit) {
        await message(`${Shknam(shkp, state, env)} ${
            speaks() ? 'reminds you' : 'indicates'} that you owe ${
            noitPronoun(shkp, 'him', state, random)} ${eshk.debit} ${
            currency(eshk.debit, state)}.`, state);
    } else if (eshk.credit) {
        await message(`${Shknam(shkp, state, env)} encourages you to use your ${
            eshk.credit} ${currency(eshk.credit, state)} of credit.`, state);
    } else if (eshk.robbed) {
        await message(`${Shknam(shkp, state, env)} ${
            speaks() ? 'complains' : 'indicates concern'} about a recent robbery.`, state);
    } else if (eshk.surcharge) {
        await message(`${Shknam(shkp, state, env)} ${
            speaks() ? 'warns you' : 'indicates'} that ${
            noitPronoun(shkp, 'he', state, random)} is watching you carefully.`, state);
    } else {
        const shopMoney = money_cnt(shkp.minvent, state);
        if (shopMoney < 50) {
            await message(`${Shknam(shkp, state, env)} ${
                speaks() ? 'complains' : 'indicates'} that business is bad.`, state);
        } else if (shopMoney > 4000) {
            await message(`${Shknam(shkp, state, env)} ${
                speaks() ? 'says' : 'indicates'} that business is good.`, state);
        } else if (is_izchak(shkp, false, state)) {
            if (speaks()) {
                const line = IZCHAK_SPEAKS[random.rn2(IZCHAK_SPEAKS.length)];
                await message(line.replace('%s', shkname(shkp, state, env)), state);
            }
        } else if (speaks()) {
            await message(`${Shknam(shkp, state, env)} talks about the problem of shoplifters.`, state);
        }
    }
}

const IZCHAK_SPEAKS = [
    "%s says: 'These shopping malls give me a headache.'",
    "%s says: 'Slow down.  Think clearly.'",
    "%s says: 'You need to take things one at a time.'",
    "%s says: 'I don't like poofy coffee... give me Colombian Supremo.'",
    '%s says that getting the devteam\'s agreement on anything is difficult.',
    '%s says that he has noticed those who serve their deity will prosper.',
    "%s says: 'Don't try to steal from me - I have friends in high places!'",
    "%s says: 'You may well need something from this shop in the future.'",
    '%s comments about the Valley of the Dead as being a gateway.',
];

// C ref: shk.c shk_impaired() (4441-4452). A keeper cannot repair shop
// damage while absent, helpless or already following a customer.
export function shk_impaired(shkp, state = game) {
    return !shkp || !shkp.isshk || !inhishop(shkp, state)
        || helpless(shkp) || Boolean(shkp.mextra?.eshk?.following);
}

// C ref: shk.c repairable_damage() (4454-4487). Damage becomes eligible only
// after REPAIR_DELAY and when no hero, non-wallwalking monster or trap blocks
// the damaged square; it must still belong to this keeper's shop.
export function repairable_damage(damage, shkp, state = game) {
    if (!damage || shk_impaired(shkp, state)) return false;

    const { x, y } = damage.place;
    if ((state.moves ?? 0) - damage.when < REPAIR_DELAY) return false;
    if (!IS_ROOM(damage.typ)) {
        if ((u_at(x, y, state)
                && !Passes_walls(state.u))
            || (x === shkp.mx && y === shkp.my)) {
            return false;
        }
        const monster = m_at(x, y, state);
        if (monster && !passes_walls(monster.data)) return false;
    }

    const trap = t_at(x, y, state);
    if (trap && (u_at(x, y, state)
        || (m_at(x, y, state)?.mtrapped ?? false))) {
        return false;
    }
    return in_rooms(x, y, SHOPBASE, state)
        .includes(shkp.mextra.eshk.shoproom);
}

// C ref: shk.c find_damage() (4489-4506). Keep list order: the first damage
// record this keeper can repair is the one the following helper considers.
export function find_damage(shkp, state = game) {
    if (shk_impaired(shkp, state)) return null;
    for (let damage = state.level?.damagelist ?? null;
        damage;
        damage = damage.next ?? null) {
        if (repairable_damage(damage, shkp, state)) return damage;
    }
    return null;
}

// C ref: shk.c discard_damage_struct() (4509-4528). Keep the damage list's
// link structure identical when a keeper finishes one repair.
function discard_damage_struct(damage, state = game) {
    if (!damage) return;
    if (damage === state.level?.damagelist) {
        state.level.damagelist = damage.next ?? null;
    } else {
        let previous = state.level?.damagelist ?? null;
        while (previous && previous.next !== damage)
            previous = previous.next ?? null;
        if (previous) previous.next = damage.next ?? null;
    }
    damage.next = null;
}

// C ref: shk.c discard_damage_owned_by() (4530-4553). Remove every damage
// record whose tile belongs to this keeper's shop, preserving other links.
function discard_damage_owned_by(shopkeeper, state = game) {
    const shoproom = shopkeeper.mextra.eshk.shoproom;
    let damage = state.level?.damagelist ?? null;
    let previous = null;

    while (damage) {
        const next = damage.next ?? null;
        const { x, y } = damage.place;
        const owned = in_rooms(x, y, SHOPBASE, state).includes(shoproom);
        if (owned) {
            if (previous) previous.next = next;
            else state.level.damagelist = next;
            // C clears and frees each unlinked node; sever its JS list link.
            damage.next = null;
        } else {
            previous = damage;
        }
        damage = next;
    }
}

const LITTER_UPDATE = 0x01;
const LITTER_OPEN = 0x02;
const LITTER_INSHOP = 0x04;
const litterHoriz = (i) => (i % 3) - 1;
const litterVert = (i) => Math.trunc(i / 3) - 1;

// C ref: shk.c litter_getpos() (4591-4619). Return the number of adjacent
// open squares belonging to this shop while preserving each square's flags.
function litter_getpos(litter, x, y, shkp, state = game) {
    litter.fill(0);
    const location = state.level?.at(x, y);
    if (!state.level?.objects?.[x]?.[y] || !location || IS_ROOM(location.typ))
        return 0;

    let count = 0;
    for (let i = 0; i < 9; ++i) {
        const ix = x + litterHoriz(i);
        const iy = y + litterVert(i);
        if (i === 4 || !isok(ix, iy)) continue;
        const adjacent = state.level.at(ix, iy);
        if (!adjacent || !ZAP_POS(adjacent.typ)) continue;
        litter[i] = LITTER_OPEN;
        if (inside_shop(ix, iy, state)
            === shkp.mextra.eshk.shoproom) {
            litter[i] |= LITTER_INSHOP;
            ++count;
        }
    }
    return count;
}

// C ref: shk.c litter_scatter() (4622-4709). Move the objects out of the
// repaired wall into adjacent open shop squares, retaining billing behavior.
async function litter_scatter(litter, x, y, shkp, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    const chain = state.uchain;
    const ball = state.uball;
    if (ball && !state.u?.uswallow
        && ((chain?.ox === x && chain?.oy === y)
            || (ball.where === OBJ_FLOOR && ball.ox === x && ball.oy === y))) {
        if (!Deaf(state.u) && !muteshk(shkp)) {
            set_voice(shkp, 0, 80, 0, state);
            await verbalize('Get your junk out of my wall!', state, env);
        }
        await unplacebc_async(state);
        await placebc(state, env);
    }

    while (state.level.objects[x][y]) {
        const object = state.level.objects[x][y];
        if (object.otyp === BOULDER || object.otyp === ROCK) {
            await obj_extract_self(object, { ...env, state });
            obfree(object, null, { ...env, state });
            continue;
        }

        let trylimit = 10;
        let i = random.rn2(9);
        do {
            i = (i + 1) % 9;
        } while (--trylimit && !(litter[i] & LITTER_INSHOP));

        let ix;
        let iy;
        if (litter[i] & (LITTER_OPEN | LITTER_INSHOP)) {
            ix = x + litterHoriz(i);
            iy = y + litterVert(i);
        } else {
            ix = shkp.mx;
            iy = shkp.my;
        }

        if (object.unpaid) {
            let owner = shkp;
            if (costly_spot(ix, iy, state)
                && (onbill(object, owner, true)
                    || ((owner = find_objowner(object, ix, iy, state))
                        && await onbill_async(object, owner, false, state)))) {
                subfrombill(object, owner, state, env);
            }
        }
        if (object.no_charge
            && !costly_spot(ix, iy, state)
            && !costly_adjacent(shkp, ix, iy, state)) {
            object.no_charge = false;
        }

        remove_object(object, { ...env, state });
        await place_object(object, ix, iy, { ...env, state });
        litter[i] |= LITTER_UPDATE;
    }
}

// C ref: shk.c litter_newsyms() (4712-4720). Redraw only squares to which
// litter was moved.
function litter_newsyms(litter, x, y) {
    for (let i = 0; i < 9; ++i) {
        if (litter[i] & LITTER_UPDATE)
            newsym(x + litterHoriz(i), y + litterVert(i));
    }
}

// C ref: shk.c repair_damage() (4732-4847). `catchup` suppresses messages
// and returns one as soon as the terrain is restored for an off-level repair.
async function repair_damage(shkp, damage, catchup, state = game, env = {}) {
    if (!repairable_damage(damage, shkp, state)) return 0;
    const message = ttyPline;

    const { x, y } = damage.place;
    const seeit = cansee(x, y, state);
    const trap = t_at(x, y, state);
    let disposition = 1;
    let stopPicking = false;

    if (trap) {
        let objectTypeForTrap = null;
        switch (trap.ttyp) {
        case LANDMINE:
            objectTypeForTrap = LAND_MINE;
            break;
        case BEAR_TRAP:
            objectTypeForTrap = BEARTRAP;
            break;
        case HOLE:
        case PIT:
        case SPIKED_PIT:
            break;
        default:
            break;
        }

        if (objectTypeForTrap !== null) {
            const object = mksobj(objectTypeForTrap, true, false, {
                ...env,
                state,
            });
            object.quan = 1;
            object.owt = weight(object, { ...env, state });
            if (!catchup) {
                if (canseemon(shkp, state)
                    && dist2(x, y, shkp.mx, shkp.my) <= 2) {
                    await message(
                        `${Shknam(shkp, state, env)} untraps ${
                            ansimpleoname(object, state)}.`,
                        state,
                        env,
                    );
                } else if (trap.tseen && cansee(trap.tx, trap.ty, state)) {
                    await message(
                        `The ${trapname(trap.ttyp, true, state, randomFor(env))} vanishes.`,
                        state,
                        env,
                    );
                }
            }
            mpickobj(shkp, object, { ...env, state });
        } else if (!catchup && trap.tseen && cansee(trap.tx, trap.ty, state)) {
            const verb = trap.ttyp === HOLE || trap.ttyp === PIT
                || trap.ttyp === SPIKED_PIT ? 'is filled in' : 'vanishes';
            await message(
                `The ${trapname(trap.ttyp, true, state, randomFor(env))} ${verb}.`,
                state,
                env,
            );
        }

        deltrap(trap, state);
        del_engr_at(x, y, state);
        if (seeit) await newsym_async(x, y);
        if (!catchup) disposition = 3;
    }

    const location = state.level.at(x, y);
    if (IS_ROOM(damage.typ)
        || (damage.typ === location.typ
            && (!IS_DOOR(damage.typ) || location.flags > D_BROKEN))) {
        return disposition;
    }

    if (closed_door(x, y, state))
        stopPicking = picking_at(x, y, state);

    location.typ = damage.typ;
    if (IS_DOOR(damage.typ)) {
        // levl[x][y].doormask = D_CLOSED; rm.h's doormask is `flags`.
        location.flags = D_CLOSED;
    }
    else location.flags = damage.flags;

    const litter = new Array(9).fill(0);
    if (litter_getpos(litter, x, y, shkp, state))
        await litter_scatter(litter, x, y, shkp, state, env);
    del_engr_at(x, y, state);

    if (seeit) await newsym_async(x, y);
    block_point(x, y, state);
    if (catchup) return 1;

    if (seeit) {
        if (IS_WALL(damage.typ)) {
            location.seenv = SVALL;
            await message('Suddenly, a section of the wall closes up!', state, env);
        } else if (IS_DOOR(damage.typ)) {
            await message('Suddenly, the shop door reappears!', state, env);
        }
        await newsym_async(x, y);
    } else if (IS_WALL(damage.typ)) {
        if (inside_shop(state.u.ux, state.u.uy, state)
            === shkp.mextra.eshk.shoproom) {
            await message(youFeel('more claustrophobic than before.', state),
                state, env);
        } else if (!Deaf(state.u) && !randomFor(env).rn2(10)) {
            await ttyNorep(
                'The dungeon acoustics noticeably change.', state, env);
        }
    }

    // shk.c:4838.
    if (stopPicking)
        await stop_occupation(state, {
            ...env,
            message: env.message ?? ttyPline,
        });
    await printQueued(litter_newsyms(litter, x, y));
    if (disposition < 3) disposition = 2;
    return disposition;
}

function randomFor(env) {
    return env.random ?? coreRandom;
}

// C ref: shk.c shk_fixes_damage() (4556-4577). Fresh shop damage is ignored
// until the C repair delay and occupancy checks in find_damage() permit it.
async function shk_fixes_damage(shkp, state, env = {}) {
    const damage = find_damage(shkp, state);
    if (!damage) return;
    const message = ttyPline;

    const closeby = dist2(shkp.mx, shkp.my, state.u.ux, state.u.uy)
        <= Math.trunc(BOLT_LIM / 2) ** 2;
    if (canseemon(shkp, state)) {
        await message(
            `${Shknam(shkp, state, env)} whispers ${
                closeby ? 'an incantation' : 'something'}.`,
            state,
            env,
        );
    } else if (closeby && !Deaf(state.u)) {
        const heard = youHear('someone muttering an incantation.', state);
        if (heard) await message(heard, state, env);
    }

    await repair_damage(shkp, damage, false, state, env);
    discard_damage_struct(damage, state);
}

// C ref: shk.c fix_shop_damage() (4850-4877). Catch-up repairs are silent and
// retain a record only when repair_damage() reports that it could not repair.
export async function fix_shop_damage(state = game, env = {}) {
    if (!state.level?.damagelist) return;
    for (let shkp = next_shkp(state.level.monlist ?? null, false, state);
        shkp;
        shkp = next_shkp(shkp.nmon, false, state)) {
        if (shk_impaired(shkp, state)) continue;
        for (let damage = state.level.damagelist; damage;) {
            const nextDamage = damage.next ?? null;
            if (await repair_damage(shkp, damage, true, state, env))
                discard_damage_struct(damage, state);
            damage = nextDamage;
        }
    }
}

// C ref: shk.c shk_move() (4880-4993). Covers the ordinary peaceful path and
// hands candidate selection to priest.c move_special(), which is shared by
// both special movers.
//
// Return values match C: 1 = moved, 0 = didn't, -1 = let m_move do it,
// -2 = died.
export async function shk_move(shkp, state, rawEnv = {}) {
    const env = { ...rawEnv, state };
    const eshkp = shkp.mextra.eshk;
    const omx = shkp.mx;
    const omy = shkp.my;

    if (inhishop(shkp, state)) await shk_fixes_damage(shkp, state, env);

    const hero = state.u;
    const udist = dist2(omx, omy, hero?.ux ?? 0, hero?.uy ?? 0);
    if (udist < 3 && (shkp.data !== state.mons[PM_GRID_BUG]
        || omx === hero.ux || omy === hero.uy)) {
        const conflictActive = Conflict(state.u);
        const random = env.random ?? coreRandom;
        if (!shkp.mpeaceful
            || (conflictActive
                && !resist_conflict(shkp, state, random))) {
            // C discards the result, but completes mattacku before returning.
            // Only this impure arm needs a promise; peaceful movement stays
            // synchronous and m_move awaits either mover result.
            return (async () => {
                if (Displaced(hero)) {
                    await (env.message ?? ttyPline)(
                        `Your displaced image doesn't fool ${shkname(shkp, state)}!`,
                        state, env,
                    );
                }
                await (env.attackHero ?? mattacku)(shkp, env);
                return 0;
            })();
        }
        if (eshkp.following) {
            // C shk.c:4903-4931. The customer differs from plname only for a
            // bones shopkeeper who was following the dead hero.
            if (truncateByteString(eshkp.customer ?? '', PL_NSIZ)
                !== truncateByteString(state.plname ?? '', PL_NSIZ)) {
                if (!Deaf(state.u) && !muteshk(shkp)) {
                    set_voice(shkp, 0, 80, 0, state);
                    await verbalize(
                        `${Hello(state.urole, shkp)}, ${state.plname}!  I was looking for ${eshkp.customer}.`,
                        state, { message: env.message ?? ttyPline },
                    );
                }
                eshkp.following = 0;
                return 0;
            }
            const globals = state.gf ??= {};
            if ((state.moves ?? 0) > (globals.followmsg ?? 0) + 4) {
                if (!Deaf(state.u) && !muteshk(shkp)) {
                    set_voice(shkp, 0, 80, 0, state);
                    await verbalize(
                        `${Hello(state.urole, shkp)}, ${state.plname}!  Didn't you forget to pay?`,
                        state, { message: env.message ?? ttyPline },
                    );
                } else {
                    await (env.message ?? ttyPline)(
                        `${Shknam(shkp, state)} holds out ${noit_mhis(shkp, { state })} upturned ${mbodypart(shkp, HAND)}.`,
                        state, env,
                    );
                }
                globals.followmsg = state.moves;
                if (!(env.random?.rn2 ?? rn2)(9)) {
                    await (env.message ?? ttyPline)(
                        `${Shknam(shkp, state)} doesn't like customers who don't pay.`,
                        state, env,
                    );
                    rile_shk(shkp);
                }
            }
            if (udist < 2) return 0;
        }
    }

    let appr = 1;
    let gtx = eshkp.shk?.x ?? omx;
    let gty = eshkp.shk?.y ?? omy;
    const satdoor = gtx === omx && gty === omy;
    const holeTime = typeof env.holeTime === 'function'
        ? env.holeTime(shkp, state) : holetime(state);

    if (eshkp.following || (holeTime >= 0 && holeTime * holeTime <= udist)) {
        if (udist > 4 && eshkp.following && !eshkp.billct)
            return -1;
        gtx = hero.ux;
        gty = hero.uy;
    } else if (!shkp.mpeaceful) {
        if (shkp.mcansee
            && (env.canSeeHero?.(shkp, state) ?? m_canseeu(shkp, state))) {
            gtx = hero.ux;
            gty = hero.uy;
        }
    } else {
        const invisible = Invis(hero);
        if (invisible || hero.usteed) {
            // C leaves appr at 1: the keeper still approaches its guard
            // square, but no longer avoids the unseen or mounted hero.
            env._shopAvoid = false;
        } else {
            const door = eshkp.shd ?? {};
            const uondoor = hero.ux === door.x && hero.uy === door.y;
            let badinv = false;
            if (uondoor) {
                badinv = Boolean(
                    carrying(PICK_AXE, state)
                    || carrying(DWARVISH_MATTOCK, state),
                );
                if (Fast(hero)) {
                    badinv = badinv || Boolean(
                        sobj_at(PICK_AXE, hero.ux, hero.uy, state)
                        || sobj_at(DWARVISH_MATTOCK, hero.ux, hero.uy, state),
                    );
                }
            }
            if (satdoor && badinv) return 0;
            env._shopAvoid = uondoor
                ? !badinv
                : Boolean((hero.ushops ?? []).some(Boolean)
                    // C shk.c:4972 compares distu() directly with 8;
                    // distu() is the squared distance from hack.h:1531.
                    && dist2(gtx, gty, hero.ux, hero.uy) > 8);
            const gdist = dist2(omx, omy, gtx, gty);
            if (((!eshkp.robbed && !eshkp.billct && !eshkp.debit)
                || env._shopAvoid) && gdist < 3) {
                if (!badinv && !online2(omx, omy, hero.ux, hero.uy))
                    return 0;
                if (satdoor) {
                    appr = 0;
                    gtx = 0;
                    gty = 0;
                }
            }
        }
    }

    const result = await move_special(
        shkp,
        inhishop(shkp, state),
        appr,
        hero.ux === (eshkp.shd?.x ?? -1)
            && hero.uy === (eshkp.shd?.y ?? -1),
        Boolean(env._shopAvoid),
        omx,
        omy,
        gtx,
        gty,
        env,
    );
    if (result > 0) await after_shk_move(shkp, state, {
        message: env.message ?? ttyPline,
        random: env.random ?? coreRandom,
    });
    return result;
}

// C ref: shk.c IS_SHOP() (56). `x` is a room index, not a room number.
function IS_SHOP(x, state) {
    // svr.rooms[x] includes the subrooms after the top-level rooms.
    return (mapseen_room(x, state)?.rtype ?? -1) >= SHOPBASE;
}

// C ref: shk.c rile_shk() (1362-1379). Each active bill price rises by the
// rounded-up third once, until pacify_shk() removes the surcharge.
function rile_shk(shopkeeper) {
    shopkeeper.mpeaceful = false; /* NOTANGRY(shkp) = FALSE */
    const eshkp = shopkeeper.mextra.eshk;
    if (!eshkp.surcharge) {
        eshkp.surcharge = true;
        const bill = eshkp.bill_p;
        for (let index = 0; index < eshkp.billct; ++index) {
            const entry = bill[index];
            entry.price += Math.trunc((entry.price + 2) / 3);
        }
    }
}

// C ref: shk.c hot_pursuit() (1449-1469). A theft makes this shopkeeper
// angry, follows the current player, and clears unowned floor and pet objects.
export function hot_pursuit(shopkeeper, state = game) {
    if (!shopkeeper.isshk) return;

    rile_shk(shopkeeper);
    shopkeeper.mextra.eshk.customer = truncateByteString(
        state.plname ?? '', PL_NSIZ,
    );
    shopkeeper.mextra.eshk.following = true;
    clear_no_charge(null, state.level?.objlist ?? null, state);
    clear_no_charge_pets(shopkeeper, state);
}

// C ref: shk.c next_shkp() (214-231). Walks the monster chain from `shopkeeper`
// to the next live shopkeeper, riling one that is already angry on the way past.
function next_shkp(shopkeeper, withbill, state) {
    let shkp = shopkeeper;
    for (; shkp; shkp = shkp.nmon) {
        if (shkp.mhp < 1) continue; /* DEADMONSTER() */
        if (shkp.isshk && (shkp.mextra?.eshk?.billct || !withbill)) break;
    }
    if (shkp && !NOTANGRY(shkp)) {
        if (!shkp.mextra.eshk.surcharge) rile_shk(shkp);
    }
    return shkp;
}

// C ref: shk.c gem_learned() (3198-3236). Identifying or forgetting one gem
// reprices matching unpaid objects on every live shopkeeper's bill.
export function gem_learned(oindx, state = game) {
    for (let shkp = next_shkp(state.level?.monlist ?? null, true, state); shkp;
        shkp = next_shkp(shkp.nmon, true, state)) {
        const eshk = shkp.mextra.eshk;
        // used-up items are on the billobjs list, which find_oid() does
        // not search, so they are not repriced
        for (let ct = eshk.billct, bpIndex = 0; ct > 0; --ct, ++bpIndex) {
            const bp = eshk.bill_p[bpIndex];
            const obj = find_oid(bp.bo_id, state);
            if (!obj) continue;
            if (oindx !== STRANGE_OBJECT
                ? obj.otyp === oindx : obj.oclass === GEM_CLASS) {
                bp.price = get_cost(obj, shkp, state);
            }
        }
    }
}

// C ref: shk.c onbill() (1135-1155). C returns the bill entry; this returns
// it or null, which is the same test for every ported caller. When silent is
// FALSE, C prints impossible() for an unpaid object it does not find. An
// async caller uses onbill_async(), which prints it there; the synchronous
// callers that scripts/onbill-async-callers.test.mjs lists queue it through
// sync_impossible(), and the next output prints it. Both report C's
// "paid obj on bill?" through sync_impossible().
export function onbill(obj, shopkeeper, silent, state = game) {
    const eshkp = shopkeeper?.mextra?.eshk;
    if (eshkp) {
        for (let ct = 0; ct < eshkp.billct; ++ct) {
            const bp = (eshkp.bill_p ?? [])[ct];
            if (bp && bp.bo_id === obj.o_id) {
                if (!obj.unpaid)
                    sync_impossible('onbill: paid obj on bill?', state);
                return bp;
            }
        }
    }
    if (obj.unpaid && !silent) {
        sync_impossible(`onbill: unpaid obj ${!shopkeeper
            ? 'without shopkeeper' : "not on shk's bill"}?`, state);
    }
    return null;
}

// C ref: shk.c onbill() (1135-1155), whole. An unpaid object missing from the
// bill is reachable: a shopkeeper whom mhurtle() moved out of his shop keeps
// his bill but no longer bills a split-off child (splitbill()), and an unpaid
// stack carried into another shop is not on its keeper's bill.
export async function onbill_async(obj, shopkeeper, silent, state = game) {
    const bp = onbill(obj, shopkeeper, true);
    if (bp) return bp;
    if (obj.unpaid && !silent) {
        await impossible(`onbill: unpaid obj ${!shopkeeper
            ? 'without shopkeeper' : "not on shk's bill"}?`, state);
    }
    return null;
}

// C ref: shk.c splitbill() (3623-3658). mkobj.c splitobj() calls this after
// reducing the parent and creating its child, and awaits it there.
export async function splitbill(obj, child, state = game) {
    const shopkeeper = shop_keeper(firstRoom(state.u?.ushops), state);
    if (!shopkeeper || !inhishop(shopkeeper, state)) {
        await impossible('splitbill: no resident shopkeeper??', state);
        return;
    }
    const bill = await onbill_async(obj, shopkeeper, false, state);
    if (!bill) {
        await impossible('splitbill: not on bill?', state);
        return;
    }
    if (bill.bquan < child.quan)
        await impossible('Negative quantity on bill??', state); // negative bill quantity
    if (bill.bquan === child.quan)
        await impossible('Zero quantity on bill??', state); // zero bill quantity
    bill.bquan -= child.quan;

    const eshk = ESHK(shopkeeper);
    if (eshk.billct === BILLSZ) {
        child.unpaid = 0;
        return;
    }
    const childBill = {
        bo_id: child.o_id,
        bquan: child.quan,
        useup: false,
        price: bill.price,
    };
    eshk.bill_p ??= eshk.bill ?? [];
    eshk.bill_p[eshk.billct] = childBill;
    eshk.billct++;
}

// C ref: shk.c obfree() (1207-1258), the billing branch of the lifecycle
// function in invent.js. The result selects its existing deletion tail.
export function obfree_shop_bill(obj, merge, env = {}) {
    const state = env.state ?? game;
    let shkp = null;
    if (obj.unpaid) {
        for (shkp = next_shkp(state.level?.monlist ?? null, true, state);
            shkp; shkp = next_shkp(shkp.nmon, true, state)) {
            if (onbill(obj, shkp, true)) break;
        }
    }
    if (!shkp) shkp = shop_keeper(firstRoom(state.u.ushops), state);
    const bill = onbill(obj, shkp, false, state);
    if (!bill) return 'unbilled';
    if (!merge) {
        bill.useup = true;
        obj.unpaid = 0;
        if (obj.globby && !obj.owt && obj.oextra?.omid)
            obj.owt = obj.oextra.omid;
        add_to_billobjs(obj, state, env);
        return 'retained';
    }
    const targetBill = onbill(merge, shkp, false, state);
    if (!targetBill) {
        sync_impossible(
            `obfree: not on bill, otyp,where,quan,unpaid = (${obj.otyp},${obj.where},${obj.quan},${obj.unpaid ? 1 : 0}) (${merge.otyp},${merge.where},${merge.quan},${merge.unpaid ? 1 : 0})?`,
            state);
        return 'preserved'; // C returns before deallocating either object.
    }
    targetBill.bquan += bill.bquan;
    const eshk = shkp.mextra.eshk;
    --eshk.billct;
    Object.assign(bill, eshk.bill_p[eshk.billct]);
    return 'billed';
}

// C ref: shk.c unpaid_cost() (3260-3305). Bill entries store a per-unit
// price and a billed quantity; the inventory display asks for either one
// object or the complete stack. The caller supplies the object known to be
// unpaid, so a missing bill remains an explicit source diagnostic.
export function unpaid_cost(obj, costType = 0, state = game) {
    let amount = 0;
    let found = null;
    // C's shkp keeps the last shop_keeper() result of the loop.
    let shkp = null;
    for (const room of state.u?.ushops ?? []) {
        if (!room) continue;
        const shopkeeper = shkp = shop_keeper(room, state);
        if (!shopkeeper) continue;
        const bill = onbill(obj, shopkeeper, true);
        if (bill) {
            found = bill;
            amount = Math.trunc(bill.price ?? 0);
            if (costType !== COST_SINGLEOBJ)
                amount *= Math.trunc(obj.quan ?? 1);
        }
        if (costType === COST_CONTENTS && hasContents(obj)) {
            amount = contained_cost(obj, shopkeeper, amount, false, true, state);
        }
        if (found || (!obj.unpaid && amount)) break;
    }
    /* onbill() gave no message if unexpected problem occurred */
    if (!shkp || (obj.unpaid && !found))
        sync_impossible('unpaid_cost: object wasn\'t on any bill.', state);
    return amount;
}

// C ref: shk.c alter_cost() (3237-3256). A negative amount forces the saved
// original price when bill_dummy_object replaces an altered object.
export function alter_cost(obj, amount, state = game, env = {}) {
    for (let shkp = next_shkp(state.level.monlist, true, state);
        shkp; shkp = next_shkp(shkp.nmon, true, state)) {
        const bill = onbill(obj, shkp, true);
        if (bill) {
            const price = !amount ? get_cost(obj, shkp, state)
                : amount < 0 ? -amount : amount;
            if (price > bill.price || amount < 0) {
                bill.price = price;
                update_inventory({ ...env, state });
            }
            break;
        }
    }
}

// C ref: shk.c sub_one_frombill() (3661-3690).
function sub_one_frombill(obj, shkp, state, env) {
    const bill = onbill(obj, shkp, false, state);
    if (bill) {
        obj.unpaid = 0;
        if (bill.bquan > obj.quan) {
            const used = newObject();
            Object.assign(used, obj);
            used.oextra = null;
            bill.bo_id = used.o_id = next_ident({ ...env, state });
            used.where = OBJ_FREE;
            used.quan = (bill.bquan -= obj.quan);
            used.owt = 0;
            bill.useup = true;
            add_to_billobjs(used, state, env);
            return;
        }
        const eshk = shkp.mextra.eshk;
        --eshk.billct;
        Object.assign(bill, eshk.bill_p[eshk.billct]);
    } else if (obj.unpaid) {
        sync_impossible('sub_one_frombill: unpaid object not on bill', state);
        obj.unpaid = 0;
    }
}

// C ref: shk.c subfrombill() (3694-3710).
export function subfrombill(obj, shkp, state = game, env = {}) {
    sub_one_frombill(obj, shkp, state, env);
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        if (hasContents(item)) subfrombill(item, shkp, state, env);
        else sub_one_frombill(item, shkp, state, env);
    }
}

// C ref: shk.c stolen_container() (3713-3751). Add the shop's claim on each
// nested item, removing billed objects from the bill so the debt is charged
// exactly once. `ininv` selects the source's unpaid test for carried items.
async function stolen_container(obj, shkp, price, ininv, state) {
    for (let item = obj.cobj; item; item = item.nobj) {
        if (item.oclass === COIN_CLASS) continue;
        let billamt = 0;
        const owner = { value: shkp };
        if (!billable(owner, item, shkp.mextra.eshk.shoproom, true, state)) {
            const bill = await onbill_async(item, owner.value, false, state);
            if (!bill) continue;
            billamt = bill.bquan * bill.price;
            sub_one_frombill(item, owner.value, state, {});
        }

        if (billamt) price += billamt;
        else if (ininv ? item.unpaid : !item.no_charge)
            price += get_pricing_units(item, state) * get_cost(item, shkp, state);

        if (hasContents(item))
            price = await stolen_container(item, shkp, price, ininv, state);
    }
    return price;
}

// C ref: shk.c stolen_value() (3754-3891). Return the complete amount that
// the pickup.c magic-bag loss path charges or records as shop theft.
export async function stolen_value(
    obj,
    x,
    y,
    peaceful,
    silent,
    state = game,
) {
    let value = 0;
    let gvalue = 0;
    let billamt = 0;
    const objowner = find_objowner(obj, x, y, state);
    const roomno = objowner?.mextra?.eshk?.shoproom
        ?? in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
    const wasUnpaid = Boolean(obj.unpaid);
    const cCount = hasContents(obj)
        ? count_contents(obj, true, false, true, false, state) : 0;
    const uCount = hasContents(obj)
        ? count_contents(obj, true, false, false, false, state) : 0;

    let shkp = null;
    const owner = { value: shkp };
    if (!billable(owner, obj, roomno, true, state)) {
        shkp = owner.value;
        const bill = await onbill_async(obj, shkp, false, state);
        if (bill) {
            billamt = bill.bquan * bill.price;
            sub_one_frombill(obj, shkp, state, {});
        }
        if (!bill && !uCount) return 0;
    } else {
        shkp = owner.value;
    }

    if (obj.oclass === COIN_CLASS) {
        gvalue += obj.quan;
    } else {
        if (billamt) value += billamt;
        else if (!obj.no_charge)
            value += get_pricing_units(obj, state) * get_cost(obj, shkp, state);

        if (hasContents(obj)) {
            // a container in transit is off the hero's person
            const ininv = obj.where === OBJ_INVENT;
            value += await stolen_container(obj, shkp, 0, ininv, state);
            if (!ininv) gvalue += contained_gold(obj, true);
        }
    }

    if (gvalue + value === 0) return 0;
    value += gvalue;

    if (peaceful) {
        const creditUsed = Boolean(shkp.mextra.eshk.credit);
        value = await check_credit(value, shkp, state, {});
        if (!NOTANGRY(shkp)) shkp.mextra.eshk.robbed += value;
        else shkp.mextra.eshk.debit += value;

        if (!silent) {
            let still = '';
            if (creditUsed) {
                if (shkp.mextra.eshk.credit) {
                    await ttyPline(
                        `You have ${shkp.mextra.eshk.credit} `
                        + `${currency(shkp.mextra.eshk.credit, state)} `
                        + `credit remaining.`,
                        state,
                    );
                    return value;
                } else if (!value) {
                    await ttyPline('You have no credit remaining.', state);
                    return 0;
                }
                still = 'still ';
            }
            let message = `${still}owe ${shkname(shkp, state)} ${value} `
                + `${currency(value, state)}`;
            if (uCount) {
                message += ` for ${wasUnpaid ? 'it and ' : ''}`
                    + `${cCount > uCount ? 'some of ' : ''}its contents`;
            } else if (obj.oclass !== COIN_CLASS) {
                message += ` for ${obj.quan > 1 ? 'them' : 'it'}`;
            }
            await ttyPline(`You ${message}!`, state);
        }
    } else {
        shkp.mextra.eshk.robbed += value;
        if (!silent) {
            if (canseemon(shkp, state)) {
                await ttyNorep(
                    `${Shknam(shkp, state)} booms: `
                    + `"${state.plname}, you are a thief!"`,
                    state,
                );
            } else if (!Deaf(state.u)) {
                await ttyNorep('You hear a scream, "Thief!"', state);
            }
        }
        hot_pursuit(shkp, state);
        await angry_guards(false, { state });
    }
    return value;
}

// C ref: shk.c onshopbill() (1160-1163). Expose only the boolean answer; the
// bill entry itself remains private to this file, as it is in the C split
// between onbill() and this wrapper.
export function onshopbill(obj, shopkeeper, silent) {
    return Boolean(onbill(obj, shopkeeper, silent));
}

// C ref: shk.c is_unpaid() (1167-1171). A container is unpaid when it is
// marked unpaid itself or when any recursively nested object is unpaid.
export function is_unpaid(obj) {
    return Boolean(obj.unpaid
        || (hasContents(obj) && count_unpaid(obj.cobj)));
}

// C ref: shk.c clear_unpaid_obj() (307-315) and clear_unpaid() (317-323).
function clear_unpaid_obj(shopkeeper, otmp) {
    if (hasContents(otmp)) clear_unpaid(shopkeeper, otmp.cobj);
    if (onbill(otmp, shopkeeper, true)) otmp.unpaid = 0;
}

// C ref: shk.c globby_bill_fixup() (5976-6120). Keep this helper async so
// callers cannot free the absorbed object before billing and its messages
// have completed. Bill rows are fixed slots; callers retain row references.
export async function globby_bill_fixup(obj_absorber, obj_absorbed, state = game, env = {}) {
    let x = 0, y = 0;
    let bp, bp_absorber = null, shkp = null;
    const floor_absorber = obj_absorber.where === OBJ_FLOOR;

    if (!obj_absorber.globby) {
        await impossible(
            'globby_bill_fixup called for non-globby object', state, env);
    }
    if (floor_absorber) {
        x = obj_absorber.ox;
        y = obj_absorber.oy;
    }
    if (obj_absorber.unpaid) {
        for (shkp = next_shkp(state.level?.monlist ?? null, true, state); shkp;
            shkp = next_shkp(shkp.nmon, true, state)) {
            if (onbill(obj_absorber, shkp, true)) break;
        }
    } else if (obj_absorbed.unpaid) {
        if (obj_absorbed.where === OBJ_FREE && floor_absorber
            && costly_spot(x, y, state)) {
            const room = in_rooms(x, y, SHOPBASE, state)[0] ?? 0;
            shkp = shop_keeper(room, state);
        }
    }
    // C's first-ushops fallback is explicitly a sanity check when bill state
    // and the unpaid flag disagree.
    if (!shkp) shkp = shop_keeper(firstRoom(state.u?.ushops), state);
    if (!shkp) return;

    bp_absorber = await onbill_async(obj_absorber, shkp, false, state);
    bp = await onbill_async(obj_absorbed, shkp, false, state);
    const eshk = shkp.mextra?.eshk;
    if (!eshk) return;
    const per_unit_cost = set_cost(obj_absorbed, shkp, state);

    // Scenario 1: a billed glob is absorbed by a billable glob. Preserve the
    // C fixed-slot copy and captured-pointer ordering, including its reverse
    // order behavior when bp_absorber aliases the former last slot.
    if (bp && (!obj_absorber.no_charge
        || billable({ value: shkp }, obj_absorber, eshk.shoproom, false, state))) {
        const amount = bp.price;
        eshk.billct--;
        Object.assign(bp, eshk.bill_p[eshk.billct]);
        clear_unpaid_obj(shkp, obj_absorbed);
        if (bp_absorber) bp_absorber.price += amount;
        return;
    }

    // Scenario 2: player-owned glob absorbed by a shop-owned glob.
    if (!bp_absorber && !bp && !obj_absorber.no_charge) {
        const amount = get_pricing_units(obj_absorbed, state) * per_unit_cost;
        if (saleable(shkp, obj_absorbed, state)) {
            const name = The(obj_typename(obj_absorbed.otyp, state), state);
            if (eshk.debit >= amount) {
                if (eshk.loan) eshk.loan = Math.max(0, eshk.loan - amount);
                eshk.debit -= amount;
                await (env.message ?? ttyPline)(
                    `The donated ${obj_typename(obj_absorbed.otyp, state)} `
                    + `${eshk.debit ? 'partially ' : ''}pays off your debt.`, state,
                );
            } else {
                const delta = amount - eshk.debit;
                eshk.credit += delta;
                if (eshk.debit) {
                    eshk.debit = 0;
                    eshk.loan = 0;
                    await (env.message ?? ttyPline)('Your debt is paid off.', state);
                }
                if (eshk.credit === delta) {
                    await (env.message ?? ttyPline)(
                        `${name} established ${delta} ${currency(delta, state)} credit.`, state,
                    );
                } else {
                    await (env.message ?? ttyPline)(
                        `${name} added ${delta} ${currency(delta, state)} to your credit; `
                        + `total is now ${eshk.credit} ${currency(eshk.credit, state)}.`, state,
                    );
                }
            }
        }
        return;
    } else if (bp_absorber) {
        bp_absorber.price += per_unit_cost * get_pricing_units(obj_absorbed, state);
        return;
    }

    // Scenario 3: a billed shop glob is absorbed into a non-billable glob.
    if (bp && (obj_absorber.no_charge
        || (floor_absorber && !costly_spot(x, y, state)))) {
        const amount = bp.price;
        await bill_dummy_object(obj_absorbed, { ...env, state });
        set_voice(shkp, 0, 80, 0, state);
        await verbalize(
            `You owe me ${amount} ${currency(amount, state)} for my `
            + `${obj_typename(obj_absorbed.otyp, state)} that you `
            + `${NOTANGRY(shkp) ? 'just mixed with yours.' : 'had the audacity to mix with your stinking batch!'}`,
            state,
            { message: env.message ?? ttyPline },
        );
    }
    // Scenario 4 is intentionally a no-op.
}

function clear_unpaid(shopkeeper, list) {
    for (let obj = list; obj; obj = obj.nobj) clear_unpaid_obj(shopkeeper, obj);
}

// C ref: shk.c clear_no_charge_obj() (325-372) and clear_no_charge() (374-383).
// The source's long disjunction clears the bit unless the object sits on the
// floor of, or in a container in, some *other* shopkeeper's shop.
function clear_no_charge_obj(shopkeeper, otmp, state) {
    if (hasContents(otmp)) clear_no_charge(shopkeeper, otmp.cobj, state);
    if (!otmp.no_charge) return;

    let keep = false;
    if (shopkeeper
        && (otmp.where === OBJ_FLOOR || otmp.where === OBJ_CONTAINED
            || otmp.where === OBJ_BURIED)) {
        // shk.c passes `OBJ_CONTAINED | OBJ_BURIED` (2 | 6 == 6), but
        // get_obj_location() reads its locflags as obj.h's CONTAINED_TOO
        // (0x1) and BURIED_TOO (0x2). Six therefore asks for buried objects
        // and not for contained ones, so a no_charge object inside a
        // container never resolves a location and always loses the bit.
        // Preserved verbatim: it is behavior, however accidental.
        const spot = get_obj_location(
            otmp,
            OBJ_CONTAINED | OBJ_BURIED,
            state,
        );
        if (spot && isok(spot.x, spot.y)) {
            const rno = state.level?.at(spot.x, spot.y)?.roomno ?? 0;
            if (rno >= ROOMOFFSET && IS_SHOP(rno - ROOMOFFSET, state)) {
                const rmShkp = mapseen_room(rno - ROOMOFFSET, state).resident;
                keep = Boolean(rmShkp) && rmShkp !== shopkeeper;
            }
        }
    }
    if (!keep) otmp.no_charge = false;
}

function clear_no_charge(shopkeeper, list, state) {
    for (let obj = list; obj; obj = obj.nobj) {
        clear_no_charge_obj(shopkeeper, obj, state);
    }
}

// C ref: shk.c clear_no_charge_pets() (389-399). Walks fmon and clears
// no_charge from the inventories of tame monsters only.
export function clear_no_charge_pets(shopkeeper, state = game) {
    for (let mtmp = state.level?.monlist ?? null;
        mtmp;
        mtmp = mtmp.nmon) {
        if (mtmp.mtame && mtmp.minvent)
            clear_no_charge(shopkeeper, mtmp.minvent, state);
    }
}

// C ref: shk.c setpaid() (397-433). Clears one shopkeeper's claim on every
// object list the game holds, then discards the bill itself.
//
// gb.billobjs holds objects the hero used up while unpaid. C drains the
// entire chain here, including when one shopkeeper's bill is being cleared.
export function setpaid(shopkeeper, state = game) {
    clear_unpaid(shopkeeper, state.invent);
    clear_unpaid(shopkeeper, state.level?.objlist ?? null);
    if (state.level?.buriedobjlist)
        clear_unpaid(shopkeeper, state.level.buriedobjlist);
    if (state.gt?.thrownobj) clear_unpaid_obj(shopkeeper, state.gt.thrownobj);
    if (state.gk?.kickedobj) clear_unpaid_obj(shopkeeper, state.gk.kickedobj);
    for (let mtmp = state.level?.monlist ?? null; mtmp; mtmp = mtmp.nmon)
        if (mtmp.minvent) clear_unpaid(shopkeeper, mtmp.minvent);
    for (let mtmp = state.gm?.migrating_mons ?? null; mtmp; mtmp = mtmp.nmon)
        if (mtmp.minvent) clear_unpaid(shopkeeper, mtmp.minvent);

    /* clear obj->no_charge for all obj in shkp's shop */
    clear_no_charge(shopkeeper, state.level?.objlist ?? null, state);
    clear_no_charge(shopkeeper, state.level?.buriedobjlist ?? null, state);

    while (state.gb?.billobjs) {
        const obj = state.gb.billobjs;
        obj_extract_self(obj, { state });
        dealloc_obj(obj, { state });
    }

    if (shopkeeper) {
        const eshkp = shopkeeper.mextra.eshk;
        eshkp.billct = 0;
        eshkp.credit = 0;
        eshkp.debit = 0;
        eshkp.loan = 0;
    }
}

// C ref: shk.c set_repo_loc() (2682-2720). Save the square where a
// shopkeeper's takings will be deposited after disclosure. The first
// repository location wins even when several shopkeepers are present.
function set_repo_loc(shopkeeper, state) {
    state.gr ??= {};
    state.gr.repo ??= { location: { x: 0, y: 0 }, shopkeeper: null };
    if (state.gr.repo.shopkeeper) return;

    const eshkp = shopkeeper.mextra.eshk;
    let x = state.u.ux || state.u.ux0;
    let y = state.u.uy || state.u.uy0;
    if (!(state.u.ushops ?? []).includes(eshkp.shoproom)
        || costly_adjacent(shopkeeper, x, y, state)) {
        const shk = eshkp.shk ?? { x, y };
        const shd = eshkp.shd ?? shk;
        x = shk.x;
        y = shk.y;
        x += sgn(x - shd.x);
        y += sgn(y - shd.y);
    }
    state.gr.repo.location = { x, y };
    state.gr.repo.shopkeeper = shopkeeper;
}

// C ref: shk.c rouse_shk() (1381-1392). inherits() uses FALSE, so its
// synchronous cleanup still receives these mutations without an await.
async function rouse_shk(shopkeeper, verbosely = false, state = game, env = {}) {
    if (helpless(shopkeeper)) {
        if (verbosely && canspotmon(shopkeeper, state))
            await (env.message ?? ttyPline)(`${Shknam(shopkeeper, state)} ${
                shopkeeper.msleeping ? 'wakes up' : 'can move again'}.`, state);
        shopkeeper.msleeping = 0;
        shopkeeper.mfrozen = 0;
        shopkeeper.mcanmove = 1;
    }
}

// C ref: shk.c home_shk() (1317-1330). Return a keeper to the square at its
// shop door; the no-message relocation flag is the only observable work on
// this death path.
async function home_shk(shopkeeper, _killkops, state, env = {}) {
    await printQueued(mnearto(shopkeeper, shopkeeper.mextra.eshk.shk.x,
        shopkeeper.mextra.eshk.shk.y, true, RLOC_NOMSG, { ...env, state }));
    state.level.flags ??= {};
    state.level.flags.has_shop = true;
    await after_shk_move(shopkeeper, state);
}

// C ref: shk.c inherits() (2570-2676). The ordinary death path below ports
// the hostile/following arm as well as the clear arm. Inventory stays in the
// hero's list until finish_paybill(), after disclosure, just as in C.
async function inherits(shopkeeper, numsk, croaked, silently, state) {
    const eshkp = shopkeeper.mextra.eshk;
    const uinshop = (state.u.ushops ?? []).includes(eshkp.shoproom);

    /* not strictly consistent; affects messages and prevents next player
       (if bones are saved) from blundering into or being ambushed by an
       invisible shopkeeper */
    shopkeeper.minvis = 0;
    shopkeeper.perminvis = 0;

    if (numsk > 1) {
        if (cansee(shopkeeper.mx, shopkeeper.my, state) && croaked && !silently) {
            let gesture = '';
            if (has_head(shopkeeper.data) && !rn2(2)) {
                gesture = `, shakes ${noit_mhis(shopkeeper, { state })} ${mbodypart(shopkeeper, HEAD)},`;
            }
            await ttyPline(
                `${Shknam(shopkeeper, state)} ${helpless(shopkeeper) ? 'wakes up, ' : ''}looks at your corpse${gesture} and ${!inhishop(shopkeeper, state) ? 'disappears' : 'sighs'}.`,
                state,
            );
        }
        const taken = uinshop;
        await rouse_shk(shopkeeper, false, state);
        if (!inhishop(shopkeeper, state))
            await home_shk(shopkeeper, false, state);
        setpaid(shopkeeper, state);
        if (taken) set_repo_loc(shopkeeper, state);
        return taken;
    }
    if (uinshop && inhishop(shopkeeper, state) && !eshkp.billct
        && !eshkp.robbed && !eshkp.debit && NOTANGRY(shopkeeper)
        && !eshkp.following && state.u.ugrave_arise < LOW_PM) {
        const taken = Boolean(state.invent);
        if (taken && !silently)
            await ttyPline(`${Shknam(shopkeeper, state)} gratefully inherits all your possessions.`, state);
        setpaid(shopkeeper, state);
        if (taken) set_repo_loc(shopkeeper, state);
        return taken;
    }
    let taken = false;
    let loss = 0;
    let take = false;
    if (eshkp.billct || eshkp.debit || eshkp.robbed) {
        if (uinshop && inhishop(shopkeeper, state))
            loss = addupbill(shopkeeper) + eshkp.debit;
        if (loss < eshkp.robbed) loss = eshkp.robbed;
        take = true;
    }

    if (eshkp.following || !NOTANGRY(shopkeeper) || take) {
        if (!state.invent) {
            await rouse_shk(shopkeeper);
            if (!inhishop(shopkeeper, state))
                await home_shk(shopkeeper, false, state);
        } else {
            const umoney = money_cnt(state.invent);
            let takes = '';
            if (helpless(shopkeeper)) takes += 'wakes up and ';
            // C's m_next2u() is dist2() <= 2. dist2 is already the squared
            // coordinate distance used by this module's shop logic.
            if (dist2(shopkeeper.mx, shopkeeper.my, state.u.ux, state.u.uy) > 2)
                takes += 'comes and ';
            takes += 'takes';

            if (loss > umoney || !loss || uinshop) {
                eshkp.robbed = Math.max(0, eshkp.robbed - umoney);
                if (umoney > 0) {
                    await money2mon(shopkeeper, umoney, state);
                    state.disp ??= {};
                    state.disp.botl = true;
                }
                if (!silently)
                    await ttyPline(
                        `${Shknam(shopkeeper, state)} ${takes} all your possessions.`,
                        state,
                    );
                taken = true;
            } else {
                await money2mon(shopkeeper, loss, state);
                state.disp ??= {};
                state.disp.botl = true;
                if (!silently) {
                    const customer = eshkp.customer ?? '';
                    const owesYou = customer.startsWith(state.plname ?? '');
                    await ttyPline(
                        `${Shknam(shopkeeper, state)} ${takes} the ${loss} ${currency(loss, state)} ${owesYou ? 'you ' : ''}owed ${noit_mhim(shopkeeper, { state })}.`,
                        state,
                    );
                }
                pacify_shk(shopkeeper, false);
                eshkp.following = 0;
                eshkp.robbed = 0;
            }
            await rouse_shk(shopkeeper);
            if (!inhishop(shopkeeper, state))
                await home_shk(shopkeeper, false, state);
        }
    }

    /* clear: */
    setpaid(shopkeeper, state); /* clear this shk's bill */
    if (taken) set_repo_loc(shopkeeper, state);
    return taken;
}

// C ref: shk.c paybill() (2483-2566). Called from end.c really_done() after
// the hero dies, quits, or escapes. Returns whether a shopkeeper took the
// hero's inventory, which decides whether finish_paybill() later moves it.
export async function paybill(croaked, silently, state = game) {
    /* if we escaped from the dungeon, shopkeepers can't reach us */
    if (croaked < 0) return false;

    /* this is where inventory will end up if any shk takes it */
    state.gr ??= {};
    state.gr.repo = { location: { x: 0, y: 0 }, shopkeeper: null };

    /*
     * Scan all shopkeepers on the level, to prioritize them:
     * 1) keeper of shop hero is inside and who is owed money,
     * 2) keeper of shop hero is inside who isn't owed any money,
     * 3) other shk who is owed money, 4) other shk who is angry,
     * 5) any shk local to this level, and if none is found,
     * 6) first shk on monster list.
     */
    let resident = null;
    let creditor = null;
    let hostile = null;
    let localshk = null;
    let taken = false;
    let numsk = 0;
    let mtmp2 = null;

    for (let mtmp = next_shkp(state.level?.monlist ?? null, false, state);
        mtmp;
        mtmp = next_shkp(mtmp2, false, state)) {
        mtmp2 = mtmp.nmon;
        const eshkp = mtmp.mextra.eshk;
        const local = on_level(eshkp.shoplevel, state.u.uz);
        if (local && (state.u.ushops ?? []).includes(eshkp.shoproom)) {
            if (!resident || eshkp.billct || eshkp.debit || eshkp.robbed)
                resident = mtmp;
        } else if (eshkp.billct || eshkp.debit || eshkp.robbed) {
            if (!creditor) creditor = mtmp;
        } else if (eshkp.following || !NOTANGRY(mtmp)) {
            if (!hostile) hostile = mtmp;
        } else if (local) {
            if (!localshk) localshk = mtmp;
        }
    }

    /* give highest priority shopkeeper first crack */
    const firstshk = resident ?? creditor ?? hostile ?? localshk;
    if (firstshk) {
        numsk++;
        taken = await inherits(firstshk, numsk, croaked, silently, state);
    }

    /* now handle the rest */
    mtmp2 = null;
    for (let mtmp = next_shkp(state.level?.monlist ?? null, false, state);
        mtmp;
        mtmp = next_shkp(mtmp2, false, state)) {
        mtmp2 = mtmp.nmon;
        const eshkp = mtmp.mextra.eshk;
        const local = on_level(eshkp.shoplevel, state.u.uz);
        if (mtmp !== firstshk) {
            numsk++;
            taken = (await inherits(mtmp, numsk, croaked, silently, state)) || taken;
        }
        /* for bones: we don't want a shopless shk around */
        if (!local) await mongone_async(mtmp, { state });
    }
    return taken;
}

// C ref: shk.c finish_paybill() (2723-2756). After disclosure and before
// bones, move any remaining money to the keeper and the pack to its shop.
export async function finish_paybill(state = game) {
    const repo = state.gr?.repo ?? {};
    const shkp = repo.shopkeeper;
    let { x, y } = repo.location ?? {};
    if (!isok(x, y)) {
        if (shkp)
            await impossible(
                `finish_paybill: bad location <${x},${y}>.`, state);
        /* force a valid location */
        x = state.u.ux || state.u.ux0;
        y = state.u.ux ? state.u.uy : state.u.uy0;
    }
    unleash_all(state);
    if (shkp) {
        const umoney = money_cnt(state.invent);
        if (umoney) await money2mon(shkp, umoney, state);
    }
    await drop_upon_death(null, null, x, y, state);
}

// C ref: shk.c add_damage() (4399-4433). Keep the repair record in the
// level's canonical damage list so pay_for_damage() and shk_fixes_damage()
// observe the same accumulated state as the C program.
export function add_damage(x, y, cost, state = game) {
    const location = state.level?.at(x, y);
    if (!location) return;

    if (IS_DOOR(location.typ)) {
        let isShopEntrance = false;
        for (const roomno of in_rooms(x, y, SHOPBASE, state)) {
            const keeper = shop_keeper(roomno, state);
            const door = keeper?.mextra?.eshk?.shd;
            if (door?.x === x && door?.y === y) {
                isShopEntrance = true;
                break;
            }
        }
        if (!isShopEntrance) return;
    }

    for (let damage = state.level.damagelist ?? null;
        damage;
        damage = damage.next ?? null) {
        if (damage.place?.x === x && damage.place?.y === y) {
            damage.cost = (damage.cost ?? 0) + cost;
            damage.when = state.moves ?? 0;
            return;
        }
    }

    state.level.damagelist = {
        when: state.moves ?? 0,
        place: { x, y },
        cost,
        typ: location.typ,
        flags: location.flags ?? 0,
        next: state.level.damagelist ?? null,
    };
    // C marks a seen tile SVALL so a repaired wall displays as a wall again.
    if (cansee(x, y, state)) location.seenv = SVALL;
}

// C ref: shk.c getcad() (5138-5176). Reproach the hero for damage before the
// unconditional pursuit transition, preserving the source's sound/RNG order.
async function getcad(shopkeeper, dmgstr, x, y, uinshp, animal, pursue, state, env) {
    const dugwall = dmgstr === 'dig into' || dmgstr === 'damage';
    const message = env.message ?? ttyPline;
    const random = env.random ?? coreRandom;
    const roll = random.rn2;
    if (muteshk(shopkeeper)) {
        if (animal && !helpless(shopkeeper))
            await yelp(shopkeeper, state, random);
    } else if (pursue || uinshp || !um_dist(x, y, 1, state)) {
        if (!Deaf(state.u)) {
            set_voice(shopkeeper, 0, 80, 0, state);
            await verbalize(`How dare you ${dmgstr} my ${dugwall ? 'shop' : 'door'}?`, state, env);
        } else {
            const angrytexts = ['quite upset', 'ticked off', 'furious'];
            await message(`${Shknam(shopkeeper, state)} is ${angrytexts[roll(angrytexts.length)]} that you decided to ${dmgstr} ${noitPronoun(shopkeeper, 'his', state, random)} ${dugwall ? 'shop' : 'door'}!`, state);
        }
    } else if (!Deaf(state.u)) {
        await message(`${Shknam(shopkeeper, state)} shouts:`, state);
        set_voice(shopkeeper, 0, 80, 0, state);
        await verbalize(`Who dared ${dmgstr} my ${dugwall ? 'shop' : 'door'}?`, state, env);
    } else {
        const angrytexts = ['quite upset', 'ticked off', 'furious'];
        await message(`${Shknam(shopkeeper, state)} is ${angrytexts[roll(angrytexts.length)]} that someone decided to ${dmgstr} ${noitPronoun(shopkeeper, 'his', state, random)} ${dugwall ? 'shop' : 'door'}!`, state);
    }
    await hot_pursuit(shopkeeper, state);
}

// C ref: shk.c pay_for_damage() (5174-5346). Damage records are charged to
// the nearest shopkeeper who is still inside their shop; movement, payment,
// and pursuit then follow the source branch order.
export async function pay_for_damage(
    dmgstr,
    cant_mollify,
    state = game,
    rawEnv = {},
) {
    const random = rawEnv.random ?? coreRandom;
    const roll = random.rn2;
    const message = rawEnv.message ?? ttyPline;
    const env = { ...rawEnv, state, message, random };
    const moves = Math.trunc(state.moves ?? state.svm?.moves ?? 0);
    const inShop = Boolean(state.u?.ushops?.[0]);
    let shopkeeper = null;
    let nearestKeeper = ROWNO * ROWNO + COLNO * COLNO;
    let nearestDamage = nearestKeeper;
    let picks = 0;
    let appearHere = null;
    let damageCost = 0;

    for (let damage = state.level?.damagelist ?? null;
        damage;
        damage = damage.next ?? null) {
        if (damage.when !== moves || !damage.cost) continue;
        damageCost += damage.cost;
        for (const roomno of in_rooms(
            damage.place.x, damage.place.y, SHOPBASE, state,
        )) {
            const candidate = shop_keeper(roomno, state);
            if (!candidate) continue;
            if (candidate === shopkeeper) {
                const damageDistance = dist2(
                    damage.place.x, damage.place.y, state.u.ux, state.u.uy,
                );
                if (damageDistance < nearestDamage) {
                    nearestDamage = damageDistance;
                    appearHere = damage;
                }
                continue;
            }
            if (!inhishop(candidate, state)) continue;
            const keeperDistance = dist2(
                candidate.mx, candidate.my, state.u.ux, state.u.uy,
            );
            if (keeperDistance > nearestKeeper) continue;
            if (keeperDistance === nearestKeeper && picks) {
                if (roll(++picks)) continue;
            } else {
                picks = 1;
            }
            shopkeeper = candidate;
            nearestKeeper = keeperDistance;
            appearHere = damage;
            nearestDamage = dist2(
                damage.place.x, damage.place.y, state.u.ux, state.u.uy,
            );
        }
    }

    if (!damageCost || !shopkeeper) return;

    const animal = shopkeeper.data.msound <= MS_ANIMAL;
    let pursue = false;
    const x = appearHere.place.x;
    const y = appearHere.place.y;
    shopkeeper.mextra.eshk.customer = truncateByteString(
        state.plname ?? '', PL_NSIZ,
    );

    if (!shopkeeper.mpeaceful || shopkeeper.mextra.eshk.following) {
        hot_pursuit(shopkeeper, state);
        return;
    }

    if (!in_rooms(shopkeeper.mx, shopkeeper.my, SHOPBASE, state).length) {
        if (!cansee(shopkeeper.mx, shopkeeper.my, state)) return;
        pursue = true;
        await getcad(shopkeeper, dmgstr, x, y, inShop, animal, pursue, state, env);
        return;
    }

    if (inShop) {
        if (um_dist(shopkeeper.mx, shopkeeper.my, 1, state)
            && !um_dist(shopkeeper.mx, shopkeeper.my, 3, state)) {
            await message(`${Shknam(shopkeeper, state)} leaps towards you!`, state, env);
            await mnexto(shopkeeper, RLOC_NOMSG, env);
        }
        pursue = Boolean(um_dist(shopkeeper.mx, shopkeeper.my, 1, state));
        if (pursue) {
            await getcad(shopkeeper, dmgstr, x, y, inShop, animal, pursue, state, env);
            return;
        }
    } else {
        if (m_at(x, y, state)) {
            if (!animal) {
                if (!Deaf(state.u) && !muteshk(shopkeeper)) {
                    const heard = youHear('an angry voice:', state);
                    if (heard) await message(heard, state, env);
                    set_voice(shopkeeper, 0, 80, 0, state);
                    await verbalize('Out of my way, scum!', state, env);
                }
                await tty_wait_synch(state);
            } else {
                await growl(shopkeeper, state, env.random);
            }
            // sleep(1) in shk.c is a platform pacing delay with no game-state
            // effect; the following monster relocation remains awaited.
        }
        await printQueued(mnearto(shopkeeper, x, y, true, RLOC_MSG, env));
    }

    if ((um_dist(x, y, 1, state) && !inShop)
        || cant_mollify
        || money_cnt(state.invent) + shopkeeper.mextra.eshk.credit < damageCost
        || !roll(50)) {
        await getcad(shopkeeper, dmgstr, x, y, inShop, animal, pursue, state, env);
        return;
    }

    if (Invis(state.u))
        await message(`Your invisibility does not fool ${shkname(shopkeeper, state)}!`, state, env);
    const query = `${!animal ? `${cad(true, state)}` : ''}`
        + `You did ${damageCost} ${currency(damageCost, state)} worth of damage!`
        + `${!animal ? '"' : ''}  Pay?`;
    if (await y_n(query, state) !== 'n') {
        const wasSeen = canseemon(shopkeeper, state);
        const wasOutside = !inhishop(shopkeeper, state);
        const oldX = shopkeeper.mx;
        const oldY = shopkeeper.my;
        damageCost = await check_credit(damageCost, shopkeeper, state, env);
        if (damageCost > 0) {
            await money2mon(shopkeeper, damageCost, state);
            state.disp.botl = true;
        }
        await message(`Mollified, ${shkname(shopkeeper, state)} accepts your restitution.`, state, env);
        await home_shk(shopkeeper, false, state, env);
        pacify_shk(shopkeeper, false);
        if (shopkeeper.mx !== oldX || shopkeeper.my !== oldY) {
            if (wasOutside && canspotmon(shopkeeper, state)) {
                await message(`${Shknam(shopkeeper, state)} returns to ${noitPronoun(shopkeeper, 'his', state, random)} shop.`, state, env);
            } else {
                const isSeen = canseemon(shopkeeper, state);
                if (isSeen || wasSeen) {
                    await message(
                        `${Shknam(shopkeeper, state)} ${!wasSeen ? 'appears' : isSeen ? 'shifts location' : 'disappears'}.`,
                        state,
                        env,
                    );
                }
            }
        }
    } else {
        if (!animal) {
            if (!Deaf(state.u) && !muteshk(shopkeeper)) {
                set_voice(shopkeeper, 0, 80, 0, state);
                await verbalize("Oh, yes!  You'll pay!", state, env);
            } else {
                await message(
                    `${Shknam(shopkeeper, state)} lunges ${noitPronoun(shopkeeper, 'his', state, random)} ${mbodypart(shopkeeper, HAND)} toward your ${mbodypart(state.youmonst, NECK)}!`,
                    state,
                    env,
                );
            }
        } else {
            await growl(shopkeeper, state, env.random);
        }
        hot_pursuit(shopkeeper, state);
        adjalign(-sgn(state.u.ualign.type), state);
    }
}
