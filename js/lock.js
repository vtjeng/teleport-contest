// lock.js — opening, closing, and unlocking doors and containers, owned by
// lock.c. See each header comment for the branches it covers.

import {
    A_CON,
    A_DEX,
    A_STR,
    A_WIS,
    AUTOUNLOCK_APPLY_KEY,
    AUTOUNLOCK_KICK,
    AUTOUNLOCK_UNTRAP,
    COST_BRKLCK,
    CQ_CANNED,
    D_BROKEN,
    D_CLOSED,
    D_ISOPEN,
    D_LOCKED,
    D_NODOOR,
    D_TRAPPED,
    DOOR,
    DRAWBRIDGE_DOWN,
    DRAWBRIDGE_UP,
    BLINDED,
    ECMD_CANCEL,
    ECMD_OK,
    ECMD_TIME,
    FINGER,
    IS_DOOR,
    M_AP_FURNITURE,
    M_AP_OBJECT,
    M_AP_TYPE,
    OBJ_AT,
    OBJ_FLOOR,
    OBJ_INVENT,
    SHOPBASE,
    SHOP_DOOR_COST,
    P_DAGGER,
    P_FLAIL,
    P_LANCE,
    TT_PIT,
    SDOOR,
    u_at,
} from './const.js';
import { isok } from './cmd_isok.js';
import {
    is_db_wall,
    is_drawbridge_wall,
    is_pool,
    is_lava,
} from './dbridge.js';
import { is_magic_key, touch_artifact } from './artifact.js';
import { stop_occupation } from './allmain.js';
import { acurrstr, acurr, exercise } from './attrib.js';
import {
    cmdq_add_ec,
    cmdq_add_dir,
    ext_func_tab_from_func,
    get_adjacent_loc,
    getdir,
    set_occupation,
    yn_function,
    y_n,
    ynq,
} from './cmd.js';
import {
    feel_location,
    feel_newsym_async,
    map_invisible_async,
    newsym,
    newsym_async,
    same_remembered_glyph,
} from './display.js';
import { lastseentyp_grid, update_mapseen_for } from './dungeon.js';
import { can_reach_floor, cant_reach_floor } from './engrave.js';
import { game } from './gstate.js';
import {
    delobj_async,
    obj_extract_self,
    obfree,
    stackobjRuntime,
    useup,
    currency,
} from './invent.js';
import { m_at } from './monst.js';
import { wake_nearby, wake_nearto } from './mon.js';
import { breathless, haseyes, nohands, verysmall } from './mondata.js';
import { PM_ORACLE, PM_ROGUE, PM_WIZARD } from './monsters.js';
import { obj_resists } from './bury.js';
import {
    greatest_erosion,
    costly_alteration,
    newObject,
    is_blade,
    is_pick,
    is_weptool,
    objectType,
    place_object,
} from './mkobj.js';
import {
    CHEST,
    CREDIT_CARD,
    LARGE_BOX,
    FLESH,
    GLASS,
    PAPER,
    POTION_CLASS,
    VEGGY,
    WAX,
    WOOD,
    LOCK_PICK,
    ROCK_CLASS,
    SKELETON_KEY,
    SPE_KNOCK,
    SPE_FORCE_BOLT,
    SPE_POLYMORPH,
    SPE_WIZARD_LOCK,
    WAN_STRIKING,
    WAN_LOCKING,
    WAN_OPENING,
    WAN_POLYMORPH,
    WAND_CLASS,
    WEAPON_CLASS,
} from './objects.js';
import { closed_door, mb_trapped, youHear } from './monmove.js';
import { Some_Monnam, mon_nam, hliquid } from './do_name.js';
import {
    an,
    ansimpleoname,
    donameFresh,
    safe_qbuf,
    simple_typename,
    singular,
    the,
    xnameFresh,
    yname,
    ysimple_name,
} from './objnam.js';
import { container_at, doloot, encumber_msg } from './pickup.js';
import { is_quest_artifact } from './questpgr.js';
import { coreRandom, rn2 } from './rng.js';
import {
    add_damage,
    costly_spot,
    shop_keeper,
    stolen_value,
} from './shk.js';
import {
    b_trapped,
    chest_trap,
    t_at,
    could_untrap,
    untrap,
} from './trap.js';
import { stumble_onto_mimic } from './uhitm.js';
import { maybe_absorb_item } from './steal.js';
import { impossible, verbalize } from './pline.js';
import { in_rooms } from './rooms.js';
import { messageAt } from './startup_a11y.js';
import {
    block_point,
    cansee,
    recalc_block_point,
    unblock_point,
    vision_recalc_async,
} from './vision.js';
import { dist2, s_suffix, upstart } from './hacklib.js';
import { S_hcdoor, S_vcdoor } from './symbols.js';
import {
    printQueued,
    ttyPline,
} from './tty_message.js';
import { canseemon, canspotmon } from './display.js';
import { extension_hook, has_extension_listeners } from './extensions.js';
import {
    door_line, extension_artifact_of, is_module_object, object_hook, ObjectView,
} from './extension_api.js';
import {
    BBlinded, Blind, Confusion, Deaf, HBlinded, Levitation, Passes_walls,
    Protection_from_shape_changers, Stunned, Unaware,
} from './youprop.js';

// C's gx.xlock, the lock-picking occupation's context. js/invent.js obfree()
// already reads it to decide whether deleting a container invalidates the
// occupation; this is its single owner. pick_lock() writes to it at the end
// of a new attempt (lock.c:645-654), and picklock() reads it every turn.
function xlockContext(state) {
    state.xlock ??= {
        usedtime: 0,
        chance: 0,
        picktyp: 0,
        magic_key: false,
        door: null,
        box: null,
    };
    return state.xlock;
}

// C ref: lock.c picking_lock() (17-28). Returns { x, y } of the door being
// picked when the hero is currently picking a lock, or null otherwise.
export function picking_lock(state = game) {
    if (state.go?.occupation === picklock) {
        return {
            x: state.u.ux + (state.u.dx ?? 0),
            y: state.u.uy + (state.u.dy ?? 0),
        };
    }
    return null;
}

// C ref: lock.c picking_at() (30-36). gx.xlock.door is a pointer to the
// canonical level cell, so this pure query must compare that identity rather
// than initialize xlock or substitute a coordinate comparison.
export function picking_at(x, y, state = game) {
    const door = state.xlock?.door;
    return state.go?.occupation === picklock
        && door != null
        && door === state.level?.at(x, y);
}

// C ref: lock.c reset_pick() (258-266).
export function reset_pick(state = game) {
    const xlock = xlockContext(state);
    xlock.usedtime = 0;
    xlock.chance = 0;
    xlock.picktyp = 0;
    xlock.magic_key = false;
    xlock.door = null;
    xlock.box = null;
}

// C ref: lock.c boxlock() (1056-1101). A magic effect updates the box's
// lock state and returns whether that state changed. Soundeffect() is a no-op
// in the recorder's tty build; the source messages and lock knowledge remain.
export async function boxlock(obj, effect, state = game) {
    let result = 0;

    switch (effect.otyp) {
    case WAN_LOCKING:
    case SPE_WIZARD_LOCK:
        if (!obj.olocked) {
            await ttyPline('Klunk!', state);
            obj.olocked = 1;
            obj.obroken = 0;
            obj.lknown = state.urole?.mnum === PM_WIZARD ? 1 : 0;
            result = 1;
        }
        break;
    case WAN_OPENING:
    case SPE_KNOCK:
        if (obj.olocked) {
            await ttyPline('Klick!', state);
            obj.olocked = 0;
            result = 1;
            obj.lknown = state.urole?.mnum === PM_WIZARD ? 1 : 0;
        } else {
            obj.obroken = 0;
        }
        break;
    case WAN_POLYMORPH:
    case SPE_POLYMORPH:
        if (state.xlock?.box === obj) reset_pick(state);
        break;
    }
    return result;
}

// C ref: lock.c maybe_reset_pick() (268-285). obfree() passes the container
// being deleted; do.c goto_level() passes null, which keeps the context only
// when the box the hero was picking is carried and so travels with her.
export function maybe_reset_pick(container, state = game) {
    const xlock = xlockContext(state);
    if (container
        ? container === xlock.box
        // obj.h:332 carried().
        : (!xlock.box || xlock.box.where !== OBJ_INVENT))
        reset_pick(state);
}

// C ref: lock.c chest_shatter_msg() (1275-1318). The potion arm dynamically
// imports potion helpers to avoid making lock.js and potion.js a static cycle.
async function chest_shatter_msg(otmp, state = game) {
    if (otmp.oclass === POTION_CLASS) {
        const { bottlename, potionbreathe } = await import('./potion.js');
        await ttyPline(
            `You ${Blind(state.u) ? 'hear' : 'see'} `
                + `${an(bottlename(state), state)} shatter!`,
            state,
        );
        if (!breathless(state.youmonst.data)
            || haseyes(state.youmonst.data)) {
            await potionbreathe(otmp, state);
        }
        return;
    }
    // lock.c:1290-1317 hides the item's visual description while naming it,
    // then selects the shattering message from its source material.
    const oldIntrinsic = HBlinded(state.u);
    const oldBlocked = BBlinded(state.u);
    state.u.uprops[BLINDED].intrinsic = 1;
    state.u.uprops[BLINDED].blocked = 0;
    let thing;
    try {
        thing = singular(otmp, xnameFresh, state);
    } finally {
        state.u.uprops[BLINDED].intrinsic = oldIntrinsic;
        state.u.uprops[BLINDED].blocked = oldBlocked;
    }
    let disposition;
    switch (objectType(otmp, state).oc_material) {
    case PAPER:
        disposition = 'is torn to shreds';
        break;
    case WAX:
        disposition = 'is crushed';
        break;
    case VEGGY:
        disposition = 'is pulped';
        break;
    case FLESH:
        disposition = 'is mashed';
        break;
    case GLASS:
        disposition = 'shatters';
        break;
    case WOOD:
        disposition = 'splinters to fragments';
        break;
    default:
        disposition = 'is destroyed';
        break;
    }
    const subject = an(thing);
    await ttyPline(
        `${upstart(subject)} ${disposition}!`,
        state,
    );
}

// C ref: lock.c breakchestlock() (162-212). Called after the hero forces a
// chest lock open, and by really_kick_object(false). The false arm bills
// before it toggles the source lock flags.
// The destroyit=true arm also charges a shopkeeper for destroyed contents and
// the box before deleting it. C refs: lock.c breakchestlock() (162-212),
// shk.c costly_spot(), shop_keeper(), and stolen_value(). The false arm still
// bills only for the box before marking its lock broken.
export async function breakchestlock(box, destroyit, state = game) {
    if (destroyit) {
        // C requires the hero to have a current shop and occupy a costly spot
        // before it looks up that shop's keeper. costly_spot() performs the
        // same source lookup used to decide whether the destroyed goods incur
        // a loss.
        const shopRoom = state.u.ushops?.[0] ?? 0;
        const shkp = shopRoom
            && costly_spot(state.u.ux, state.u.uy, state)
            ? shop_keeper(shopRoom, state) : null;
        const costly = Boolean(shkp);
        const peacefulShk = Boolean(shkp?.mpeaceful);
        let loss = 0;

        await ttyPline(
            `In fact, you've totally destroyed ${the(xnameFresh(box, state), state)}.`,
            state,
        );
        while (box.cobj) {
            const otmp = box.cobj;
            // C extracts each child before deciding whether it shatters, so a
            // destroyed object is free for obfree() and a survivor is ready
            // for place_object().
            await obj_extract_self(otmp, { state });
            // lock.c:186 evaluates the random destruction gate first, but
            // potion-class contents shatter even when that gate is false.
            if (!rn2(3) || otmp.oclass === POTION_CLASS) {
                await chest_shatter_msg(otmp, state);
                if (costly)
                    loss += await stolen_value(
                        otmp, state.u.ux, state.u.uy, peacefulShk, true, state,
                    );
                if (otmp.quan === 1) {
                    obfree(otmp, null, { state });
                    continue;
                }
                // This is source-faithful for completeness, but the selected
                // slice does not admit multi-quantity witnesses yet.
                await useup(otmp, { state });
            }
            const placement = place_object(
                otmp, state.u.ux, state.u.uy, { state },
            );
            if (placement && typeof placement.then === 'function')
                await placement;
            // lock.c:204 stackobj() absorbs a spilled glob into a glob
            // already at the hero's feet, and merged() then prints
            // pudding_merge_message(); the runtime form waits for it.
            await stackobjRuntime(otmp, { state });
        }
        if (costly)
            loss += await stolen_value(
                box, state.u.ux, state.u.uy, peacefulShk, true, state,
            );
        if (loss)
            await ttyPline(
                `You owe ${loss} ${currency(loss, state)} for objects destroyed.`,
                state,
            );
        await delobj_async(box, { state, random: coreRandom });
        return;
    }
    /* bill for the box but not for its contents */
    const hideContents = box.cobj;
    box.cobj = null;
    // C discards the return but completes its message and bill before changing
    // the chest's lock state.
    await costly_alteration(box, COST_BRKLCK, { state });
    box.cobj = hideContents;
    box.olocked = 0;
    box.obroken = 1;
    box.lknown = 1;
    // phase2/extensions/API.md, `object_used` "broken": a module box's
    // lock broken, the box whole.
    if (is_module_object(box, state))
        await object_hook('object_used', box, { how: 'broken' }, state);
}

// C ref: lock.c forcelock() (216-256), the occupation callback that runs once
// per turn while the hero forces a chest lock. It checks whether the box has
// moved, enforces the 50-turn timeout, and rolls rn2(100) against the chance
// computed in doforce(). On success it prints the message and calls
// breakchestlock().
//
// Covered: the blade path (picktyp=true) where the weapon can break on
// rn2(1000-spe), the blunt-weapon path (picktyp=false) with wake_nearby(),
// the rn2(100) chance roll, the success message, and breakchestlock(destroyit)
// where destroyit = !picktyp && !rn2(3).
async function forcelock(state = game) {
    const xlock = xlockContext(state);
    const u = state.u;

    // lock.c:218-219. Box or hero moved.
    if (xlock.box.ox !== u.ux || xlock.box.oy !== u.uy)
        return (xlock.usedtime = 0);

    // lock.c:221-226. 50-turn timeout or lost weapon/hands.
    if (xlock.usedtime++ >= 50 || !state.uwep
        || nohands(state.youmonst.data)) {
        await ttyPline('You give up your attempt to force the lock.', state);
        if (xlock.usedtime >= 50) /* you made the effort */
            await exercise(
                xlock.picktyp ? A_DEX : A_STR, true, state, coreRandom,
                { encumberMessage: encumber_msg },
            );
        return (xlock.usedtime = 0);
    }

    // lock.c:228-240. Blade path: the weapon can break.
    if (xlock.picktyp) {
        const uwep = state.uwep;
        // C: rn2(1000 - (int) uwep->spe) > (992 - greatest_erosion(uwep) * 10)
        // For a +0 weapon, probability that it survives an unsuccessful
        // attempt to force the lock is (.992)^50 = .67
        if (rn2(1000 - Math.trunc(uwep.spe ?? 0))
            > (992 - greatest_erosion(uwep) * 10)
            && !uwep.cursed
            && !obj_resists(uwep, 0, 99, { state, random: coreRandom })) {
            const prefix = (uwep.quan > 1) ? 'One of y' : 'Y';
            await ttyPline(
                `${prefix}our ${xnameFresh(uwep, state)} broke!`, state,
            );
            // useup() removes one from the stack or the whole object if
            // quan == 1; useupall() runs setnotworn() for the W_WEP slot.
            await useup(uwep, { state });
            await ttyPline(
                'You give up your attempt to force the lock.', state,
            );
            await exercise(
                A_DEX, true, state, coreRandom,
                { encumberMessage: encumber_msg },
            );
            return (xlock.usedtime = 0);
        }
    } else {
        // lock.c:241-242. Blunt: wake nearby monsters due to hammering.
        await wake_nearby({ state });
    }

    // lock.c:244-245. Still busy.
    if (rn2(100) >= xlock.chance)
        return 1;

    // lock.c:247-254. Success.
    await ttyPline('You succeed in forcing the lock.', state);
    await exercise(
        xlock.picktyp ? A_DEX : A_STR, true, state, coreRandom,
        { encumberMessage: encumber_msg },
    );
    // breakchestlock() might destroy xlock.box; if so, xlock context will
    // be cleared (delobj -> obfree -> maybe_reset_pick); but it might not,
    // so explicitly clear that manually.
    // phase2/extensions/API.md, `content.artifacts`: a module artifact on a
    // box type is never destroyed by #force; the blunt weapon's !rn2(3) is
    // still drawn, and breakchestlock() gets destroyit = FALSE for it.
    const destroyit = !xlock.picktyp && !rn2(3)
        && !extension_artifact_of(xlock.box, state);
    await breakchestlock(xlock.box, destroyit, state);
    reset_pick(state);

    return 0;
}

// C ref: lock.c lock_action() (37-64). Returns a string describing the
// current lock-picking activity for set_occupation()'s occtxt and for the
// "You give up your attempt at <lock_action>." message.
function lock_action(state = game) {
    const xlock = xlockContext(state);
    /* if the target is currently unlocked, we're trying to lock it now */
    if (xlock.door && !(doorMask(xlock.door) & D_LOCKED))
        return 'locking the door';
    if (xlock.box && !xlock.box.olocked)
        return xlock.box.otyp === CHEST
            ? 'locking the chest' : 'locking the box';
    /* otherwise we're trying to unlock it */
    if (xlock.picktyp === LOCK_PICK)
        return 'picking the lock';
    if (xlock.picktyp === CREDIT_CARD)
        return 'picking the lock'; /* same as lock_pick */
    if (xlock.door)
        return 'unlocking the door';
    if (xlock.box)
        return xlock.box.otyp === CHEST
            ? 'unlocking the chest' : 'unlocking the box';
    return 'picking the lock';
}

// C ref: lock.c picklock() (68-160). This is the occupation callback installed
// by pick_lock(). A trapped door explodes before its destruction and redraw.
async function picklock(state = game) {
    const xlock = xlockContext(state);
    const u = state.u;
    // phase2/extensions/API.md, `door_message`, for a door's lines.
    const say = async (action, text) => ttyPline(xlock.door
        ? await door_line(u.ux + u.dx, u.uy + u.dy, action, 'lock', text, state) : text, state);

    if (xlock.box) {
        // lock.c:69-74. A box is picked on the hero's square, not at the
        // direction retained in u.dx/u.dy.
        if (xlock.box.where !== OBJ_FLOOR
            || xlock.box.ox !== u.ux || xlock.box.oy !== u.uy)
            return (xlock.usedtime = 0);
    } else {
        /* door */
        if (xlock.door !== state.level.at(u.ux + u.dx, u.uy + u.dy)) {
            return (xlock.usedtime = 0); /* you moved */
        }
        switch (doorMask(xlock.door)) {
        case D_NODOOR:
            await say('is_doorway', 'This doorway has no door.');
            return (xlock.usedtime = 0);
        case D_ISOPEN:
            await say('is_open', 'You cannot lock an open door.');
            return (xlock.usedtime = 0);
        case D_BROKEN:
            await say('is_broken', 'This door is broken.');
            return (xlock.usedtime = 0);
        }
    }

    if (xlock.usedtime++ >= 50 || nohands(state.youmonst.data)) {
        await say('gave_up', `You give up your attempt at ${lock_action(state)}.`);
        await exercise(A_DEX, true, state, coreRandom, {
            encumberMessage: encumber_msg,
        }); /* even if you don't succeed */
        return (xlock.usedtime = 0);
    }

    if (rn2(100) >= xlock.chance)
        return 1; /* still busy */

    // lock.c:101-136. A suitably blessed/cursed Master Key of Thievery finds
    // a trap and improves the chance for the next occupation turn. The C
    // y_n() prompt defaults to No.

    if ((xlock.door
        ? (doorMask(xlock.door) & D_TRAPPED) !== 0
        : Boolean(xlock.box?.otrapped)) && xlock.magic_key) {
        xlock.chance += 20;
        if (!xlock.door) {
            if (!xlock.box.tknown)
                await ttyPline('You find a trap!', state);
            xlock.box.tknown = 1;
        }
        if (await y_n('Do you want to try to disarm it?', state)
            === 'y') {
            let what;
            let alreadyunlocked;
            if (xlock.door) {
                setDoorMask(
                    xlock.door,
                    doorMask(xlock.door) & ~D_TRAPPED,
                );
                what = 'door';
                alreadyunlocked = !(doorMask(xlock.door) & D_LOCKED);
            } else {
                xlock.box.otrapped = 0;
                xlock.box.tknown = 1; /* known not trapped */
                what = (xlock.box.otyp === CHEST) ? 'chest' : 'box';
                alreadyunlocked = !xlock.box.olocked;
            }
            await say('disarmed',
                `You succeed in disarming the trap.  The ${what} is still `
                + `${alreadyunlocked ? 'un' : ''}locked.`,
            );
            await exercise(A_WIS, true, state, coreRandom, {
                encumberMessage: encumber_msg,
            });
        } else {
            await say('stopped', `You stop ${lock_action(state)}.`);
            await exercise(A_WIS, false, state, coreRandom, {
                encumberMessage: encumber_msg,
            });
        }
        return (xlock.usedtime = 0);
    }

    await say(!(doorMask(xlock.door ?? {}) & D_LOCKED) ? 'locked'
        : xlock.picktyp === LOCK_PICK ? 'picked' : 'unlocked',
    `You succeed in ${lock_action(state)}.`);
    if (xlock.door) {
        if (doorMask(xlock.door) & D_TRAPPED) {
            await b_trapped('door', FINGER, state,
                { door: { x: u.ux + u.dx, y: u.uy + u.dy, command: 'lock' } });
            setDoorMask(xlock.door, D_NODOOR);
            unblock_point(u.ux + u.dx, u.uy + u.dy, state);
            if (in_rooms(u.ux + u.dx, u.uy + u.dy, SHOPBASE, state).length)
                add_damage(u.ux + u.dx, u.uy + u.dy, SHOP_DOOR_COST, state);
            await newsym_async(u.ux + u.dx, u.uy + u.dy);
        } else if (doorMask(xlock.door) & D_LOCKED) {
            xlock.door.flags = D_CLOSED;
        } else {
            xlock.door.flags = D_LOCKED;
        }
    } else {
        // lock.c:148-153. C toggles first, then calls chest_trap() if this
        // was a trapped floor box. Its return is explicitly discarded.
        xlock.box.olocked = xlock.box.olocked ? 0 : 1;
        xlock.box.lknown = 1;
        if (xlock.box.otrapped)
            await chest_trap(xlock.box, FINGER, false, state);
    }
    await exercise(A_DEX, true, state, coreRandom, {
        encumberMessage: encumber_msg,
    });
    return (xlock.usedtime = 0);
}

// C ref: lock.c autokey() (288-344). Scans inventory for the best unlocking
// tool. Prefers mundane or own-role quest artifacts over another role's quest
// artifact; among mundane items, prefers skeleton key over lock pick over
// credit card. When `opening` is false, credit cards are excluded (they can
// only unlock, not lock).
//
// any_quest_artifact(o) is true when o.oartifact >= ART_ORB_OF_DETECTION (21).
// is_quest_artifact(o) is true when o.oartifact equals the hero's own role's
// quest artifact. So an item that is any_quest_artifact but not
// is_quest_artifact is another role's quest artifact.
export function autokey(opening, state = game) {
    let key = null, pick = null, card = null;
    let akey = null, apick = null, acard = null;
    const ART_ORB_OF_DETECTION = 21; // obj.h any_quest_artifact threshold

    for (let o = state.invent; o; o = o.nobj) {
        const isAnyQuestArt = o.oartifact >= ART_ORB_OF_DETECTION;
        const isOwnQuestArt = is_quest_artifact(o, state);
        if (isAnyQuestArt && !isOwnQuestArt) {
            // Another role's quest artifact.
            switch (o.otyp) {
            case SKELETON_KEY: if (!akey) akey = o; break;
            case LOCK_PICK:    if (!apick) apick = o; break;
            case CREDIT_CARD:  if (!acard) acard = o; break;
            }
        } else {
            switch (o.otyp) {
            case SKELETON_KEY:
                if (!key || is_magic_key(state.youmonst, o, state)) key = o;
                break;
            case LOCK_PICK:  if (!pick) pick = o; break;
            case CREDIT_CARD: if (!card) card = o; break;
            }
        }
    }
    if (!opening)
        card = acard = null;
    /* only resort to other role's quest artifact if no other choice */
    if (!key && !pick && !card) key = akey;
    if (!pick && !card) pick = apick;
    if (!card) card = acard;
    return key ?? pick ?? card ?? null;
}

// rm.h's doormask is struct rm's `flags`.
export function doorMask(location) {
    return location?.flags ?? 0;
}

function setDoorMask(location, mask) {
    location.flags = mask;
}

// C ref: lock.c:352-354, pick_lock()'s three return values. The caller reads
// only whether the value is zero. C's own comment (349-352) hedges: giving a
// direction or resuming an interrupted attempt "usually" costs the hero a
// move, and being told "can't do that" before the prompt, or cancelling it
// with ESC, does not. Two arms of this port sit on the "usually" rather than
// the rule: a cancelled prompt answers PICKLOCK_DID_NOTHING (lock.c:427), and
// so does the pit refusal at lock.c:551-556, which follows the prompt but
// answers no time anyway -- C's comment there says #open does the same for the
// similar situation. Read each C return statement rather than deriving it.
export const PICKLOCK_LEARNED_SOMETHING = -1;
export const PICKLOCK_DID_NOTHING = 0;
export const PICKLOCK_DID_SOMETHING = 1;

// C ref: lock.c pick_lock() (358-659). Manual apply, container autounlock,
// and door autounlock share the same selection and occupation context.
// phase2/extensions/API.md, `pick_lock`: asked once an attempt on a box
// or door has passed every native refusal and question, before its chance
// is set; a false refuses it with no time spent.
async function pick_lock_hook(pick, dummypick, target, cc, box, state) {
    if (!has_extension_listeners('pick_lock', state)) return undefined;
    return extension_hook('pick_lock', {
        tool: pick === dummypick ? null : ObjectView(pick, state), target, x: cc.x, y: cc.y,
        ...(box && { object: ObjectView(box, state) }),
    }, state);
}

export async function pick_lock(pick, rx, ry, container, state = game, env = {}) {
    const u = state.u;
    const message = env.message ?? ttyPline;
    const ask = env.ynq ?? ((query) => ynq(query, state));
    const yes = 'y';
    const no = 'n';
    const quit = 'q';
    const autounlock = rx !== 0 || container != null;
    const dummypick = pick ? null : newObject(); // C cg.zeroobj stack copy.
    if (!pick) pick = dummypick;
    const picktyp = pick.otyp;
    const xlock = xlockContext(state);

    if (xlock.usedtime && picktyp === xlock.picktyp) {
        if (nohands(state.youmonst.data)) {
            const what = picktyp === CREDIT_CARD ? 'card'
                : picktyp === LOCK_PICK ? 'pick' : 'key';
            await message(`Unfortunately, you can no longer hold the ${what}.`, state);
            reset_pick(state);
            return PICKLOCK_LEARNED_SOMETHING;
        } else if (u.uswallow || (xlock.box && !can_reach_floor(true, state))) {
            await message('Unfortunately, you can no longer reach the lock.', state);
            reset_pick(state);
            return PICKLOCK_LEARNED_SOMETHING;
        } else {
            const action = lock_action(state);
            await message(`You resume your attempt at ${action}.`, state);
            xlock.magic_key = is_magic_key(state.youmonst, pick, state);
            set_occupation(picklock, action, 0, state);
            return PICKLOCK_DID_SOMETHING;
        }
    }
    if (nohands(state.youmonst.data)) {
        await message(`You can't hold ${donameFresh(pick, state)} -- you have no hands!`, state);
        return PICKLOCK_DID_NOTHING;
    } else if (u.uswallow) {
        await message(`You can't ${picktyp === CREDIT_CARD ? '' : 'lock or '}unlock ${mon_nam(u.ustuck, state)}.`, state);
        return PICKLOCK_DID_NOTHING;
    }
    if (pick !== dummypick && picktyp !== SKELETON_KEY
        && picktyp !== LOCK_PICK && picktyp !== CREDIT_CARD) {
        await impossible(`picking lock with object ${picktyp}?`, state, env);
        return PICKLOCK_DID_NOTHING;
    }
    let ch = 0;
    const cc = { x: 0, y: 0 };
    if (rx !== 0) {
        cc.x = rx;
        cc.y = ry;
    } else if (!await get_adjacent_loc(null, 'Invalid location!', u.ux, u.uy, cc, state)) {
        return PICKLOCK_DID_NOTHING;
    }

    if (u_at(cc.x, cc.y, state)) {
        if (u.dz < 0 && !autounlock) {
            await message(`There isn't any sort of lock up ${Levitation(state.u) ? 'here' : 'there'}.`, state);
            return PICKLOCK_LEARNED_SOMETHING;
        } else if (is_lava(u.ux, u.uy, state)) {
            await message(`Doing that would probably melt ${yname(pick, state)}.`, state);
            return PICKLOCK_LEARNED_SOMETHING;
        } else if (is_pool(u.ux, u.uy, state) && !u.uinwater) {
            await message(`The ${hliquid('water', { state })} has no lock.`, state);
            return PICKLOCK_LEARNED_SOMETHING;
        }
        let count = 0;
        let c = no;
        for (let otmp = state.level.objects[cc.x][cc.y]; otmp; otmp = otmp.nexthere) {
            if (autounlock && otmp !== container) continue;
            if (!Is_box(otmp)) continue;
            ++count;
            if (!can_reach_floor(true, state)) {
                await message(`You can't reach ${the(xnameFresh(otmp, state), state)} from up here.`, state);
                return PICKLOCK_LEARNED_SOMETHING;
            }
            let verb;
            let it = false;
            if (otmp.obroken) verb = 'fix';
            else if (!otmp.olocked) { verb = 'lock'; it = true; }
            else if (picktyp !== LOCK_PICK) { verb = 'unlock'; it = true; }
            else verb = 'pick';
            if (autounlock && (state.flags.autounlock & AUTOUNLOCK_UNTRAP)
                && await could_untrap(false, true, state)
                && (c = otmp.tknown ? (otmp.otrapped ? yes : no)
                    : await ask(safe_qbuf('Check ', ' for a trap?', otmp,
                        yname, ysimple_name, 'this', state))) !== no) {
                if (c === quit) return PICKLOCK_DID_NOTHING;
                await untrap(false, 0, 0, otmp, state);
                return PICKLOCK_DID_SOMETHING;
            } else if (autounlock && (state.flags.autounlock & AUTOUNLOCK_APPLY_KEY)) {
                c = quit;
                if (pick !== dummypick)
                    c = await ask(safe_qbuf('Unlock it with ', '?', pick,
                        yname, ysimple_name, 'that', state));
                if (c !== yes) return PICKLOCK_DID_NOTHING;
            } else {
                const qbuf = safe_qbuf('There is ', ` here; ${verb} ${it ? 'it' : 'its lock'}?`,
                    otmp, donameFresh, ansimpleoname, 'a box', state);
                otmp.lknown = 1;
                c = await ask(qbuf);
                if (c === quit) return PICKLOCK_DID_NOTHING;
                if (c === no) continue;
            }
            if (otmp.obroken) {
                await message(`You can't fix its broken lock with ${ansimpleoname(pick, state)}.`, state);
                return PICKLOCK_LEARNED_SOMETHING;
            } else if (picktyp === CREDIT_CARD && !otmp.olocked) {
                await message(`You can't do that with ${an(simple_typename(picktyp, state))}.`, state);
                return PICKLOCK_LEARNED_SOMETHING;
            } else if (autounlock && !await touch_artifact(pick, state.youmonst, state)) {
                return PICKLOCK_DID_SOMETHING;
            }
            if (await pick_lock_hook(pick, dummypick, 'box', cc, otmp, state) === false)
                return PICKLOCK_DID_NOTHING;
            switch (picktyp) {
            case CREDIT_CARD: ch = acurr(state, A_DEX) + 20 * Number(state.urole.mnum === PM_ROGUE); break;
            case LOCK_PICK: ch = 4 * acurr(state, A_DEX) + 25 * Number(state.urole.mnum === PM_ROGUE); break;
            case SKELETON_KEY: ch = 75 + acurr(state, A_DEX); break;
            default: ch = 0;
            }
            if (otmp.cursed) ch = Math.trunc(ch / 2);
            xlock.box = otmp;
            xlock.door = null;
            break;
        }
        if (c !== yes) {
            if (!count) await message("There doesn't seem to be any sort of lock here.", state);
            return PICKLOCK_LEARNED_SOMETHING;
        }
    } else {
        if (u.utrap && u.utraptype === TT_PIT) {
            await message("You can't reach over the edge of the pit.", state);
            return PICKLOCK_DID_NOTHING;
        }
        const door = state.level.at(cc.x, cc.y);
        const mtmp = m_at(cc.x, cc.y, state);
        if (mtmp && canseemon(mtmp, state) && M_AP_TYPE(mtmp) !== M_AP_FURNITURE
            && M_AP_TYPE(mtmp) !== M_AP_OBJECT) {
            if (picktyp === CREDIT_CARD && (mtmp.isshk || mtmp.data === state.mons[PM_ORACLE])) {
                // SetVoice has no output/state effect in the reference tty build.
                await verbalize('No checks, no credit, no problem.', state, { message });
            } else {
                await message(`I don't think ${mon_nam(mtmp, state)} would appreciate that.`, state);
            }
            return PICKLOCK_LEARNED_SOMETHING;
        } else if (mtmp && is_door_mappear(mtmp)) {
            await stumble_onto_mimic(mtmp, state, { state, pline: message });
            await maybe_absorb_item(mtmp, pick, 50, 10, {
                ...env,
                state,
                message,
            });
            return PICKLOCK_LEARNED_SOMETHING;
        }
        if (!IS_DOOR(door.typ)) {
            let res = PICKLOCK_DID_NOTHING;
            const oldglyph = door.remembered_glyph;
            const oldlastseentyp = update_mapseen_for(cc.x, cc.y, state);
            await printQueued(feel_location(cc.x, cc.y, state));
            if (!same_remembered_glyph(oldglyph, door.remembered_glyph)
                || lastseentyp_grid(state)[cc.x][cc.y] !== oldlastseentyp)
                res = PICKLOCK_LEARNED_SOMETHING;
            const blind = Blind(state.u);
            if (is_drawbridge_wall(cc.x, cc.y, state) >= 0)
                await message(`You ${blind ? 'feel' : 'see'} no lock on the drawbridge.`, state);
            else await message(await door_line(cc.x, cc.y, 'no_door', 'lock',
                `You ${blind ? 'feel' : 'see'} no door there.`, state), state);
            return res;
        }
        // phase2/extensions/API.md, `door_message`, for these lines.
        const say = async (action, text) => message(await door_line(cc.x, cc.y, action, 'lock',
            text, state), state);
        switch (doorMask(door)) {
        case D_NODOOR:
            await say('is_doorway', 'This doorway has no door.');
            return PICKLOCK_LEARNED_SOMETHING;
        case D_ISOPEN:
            await say('is_open', 'You cannot lock an open door.');
            return PICKLOCK_LEARNED_SOMETHING;
        case D_BROKEN:
            await say('is_broken', 'This door is broken.');
            return PICKLOCK_LEARNED_SOMETHING;
        default: {
            let c;
            if ((state.flags.autounlock & AUTOUNLOCK_UNTRAP) && await could_untrap(false, false, state)
                && (c = await ask('Check this door for a trap?')) !== no) {
                if (c === quit) return PICKLOCK_DID_NOTHING;
                await untrap(false, cc.x, cc.y, null, state);
                return PICKLOCK_DID_SOMETHING;
            }
            if (picktyp === CREDIT_CARD && !(doorMask(door) & D_LOCKED)) {
                await say('card_refused', "You can't lock a door with a credit card.");
                return PICKLOCK_LEARNED_SOMETHING;
            }
            const lockverb = doorMask(door) & D_LOCKED ? 'Unlock' : 'Lock';
            // a long key name gets shortened to fit
            const qbuf = autounlock
                ? safe_qbuf(`${lockverb} it with `, '?', pick, yname,
                    ysimple_name, 'that', state)
                : `${lockverb} it?`;
            c = await ask(qbuf);
            if (c !== yes) return PICKLOCK_DID_NOTHING;
            if (autounlock && !await touch_artifact(pick, state.youmonst, state))
                return PICKLOCK_DID_SOMETHING;
            if (await pick_lock_hook(pick, dummypick, 'door', cc, null, state) === false)
                return PICKLOCK_DID_NOTHING;
            switch (picktyp) {
            case CREDIT_CARD: ch = 2 * acurr(state, A_DEX) + 20 * Number(state.urole.mnum === PM_ROGUE); break;
            case LOCK_PICK: ch = 3 * acurr(state, A_DEX) + 30 * Number(state.urole.mnum === PM_ROGUE); break;
            case SKELETON_KEY: ch = 70 + acurr(state, A_DEX); break;
            default: ch = 0;
            }
            xlock.door = door;
            xlock.box = null;
        }
        }
    }
    state.context.move = 0;
    xlock.chance = ch;
    xlock.picktyp = picktyp;
    xlock.magic_key = is_magic_key(state.youmonst, pick, state);
    xlock.usedtime = 0;
    set_occupation(picklock, lock_action(state), 0, state);
    return PICKLOCK_DID_SOMETHING;
}

// C ref: lock.c u_have_forceable_weapon() (659-670). Pure: no RNG, no output,
// no state change. Returns true when the hero wields a weapon that can #force
// a lock. Weapons whose skill is in [P_DAGGER..P_LANCE] excluding P_FLAIL are
// accepted; rocks (gray stones, etc.) are also accepted, but tools that are
// not weptools and non-weapon-class items other than rocks are rejected.
export function u_have_forceable_weapon(state = game) {
    const uwep = state.uwep;
    if (!uwep) return false;
    if (uwep.oclass === WEAPON_CLASS || is_weptool(uwep, state)) {
        const skill = objectType(uwep, state).oc_subtyp;
        if (skill < P_DAGGER || skill === P_FLAIL || skill > P_LANCE)
            return false;
    } else if (uwep.oclass !== ROCK_CLASS) {
        return false;
    }
    return true;
}

// C ref: obj.h Is_box() (195-196). True for chests and large boxes.
// Copies: obj.h Is_box() is also ported as mkobj.js isBox(). A change to it
// must reach every copy.
export function Is_box(obj) {
    // A module type like a box is one (phase2/extensions/API.md, "Box types").
    return obj.otyp === CHEST || obj.otyp === LARGE_BOX
        || Boolean(game.objects?.[obj.otyp]?.mod?.isBox);
}

// C ref: lock.c doforce() (676-756), the #force command handler. Scans the
// floor for locked boxes, prompts the hero with ynq(), and sets up the
// forcelock() occupation.
//
// Covered: the uswallow guard, u_have_forceable_weapon() refusal with all
// three message variants, can_reach_floor() refusal, the blunt-weapon path
// (picktyp=false), the box-scan loop with already-broken/unlocked messages,
// the ynq prompt, the "start bashing" message, and the set_occupation() tail.
//
// Not covered: the blade path (picktyp=true) is computed but reaches the same
// set_occupation() call. The resume path (xlock.usedtime nonzero) is wired.
export async function doforce(state = game) {
    const u = state.u;

    // lock.c:687-690.
    if (u.uswallow) {
        await ttyPline("You can't force anything from inside here.", state);
        return ECMD_OK;
    }
    // lock.c:691-700.
    if (!u_have_forceable_weapon(state)) {
        const uwep = state.uwep;
        const usePlural = uwep && uwep.quan > 1;
        let adj;
        if (!uwep) {
            adj = 'when not wielding a';
        } else if (uwep.oclass !== WEAPON_CLASS
            && !is_weptool(uwep, state)) {
            adj = usePlural ? 'without proper' : 'without a proper';
        } else {
            adj = usePlural ? 'with those' : 'with that';
        }
        await ttyPline(
            `You can't force anything ${adj} weapon${usePlural ? 's' : ''}.`,
            state,
        );
        return ECMD_OK;
    }
    // lock.c:702-704.
    if (!can_reach_floor(true, state)) {
        await cant_reach_floor(u.ux, u.uy, false, true, false, state, {
            pline: ttyPline,
        });
        return ECMD_OK;
    }

    const xlock = xlockContext(state);
    const uwep = state.uwep;
    const picktyp = is_blade(uwep, state) && !is_pick(uwep, state) ? 1 : 0;

    // lock.c:708-712. Resume an interrupted attempt.
    if (xlock.usedtime && xlock.box && picktyp === xlock.picktyp) {
        await ttyPline(
            'You resume your attempt to force the lock.', state,
        );
        set_occupation(forcelock, 'forcing the lock', 0, state);
        return ECMD_TIME;
    }

    // lock.c:715-748. Scan floor objects for a lockable box.
    xlock.box = null;
    const floorObjs = state.level?.objects?.[u.ux]?.[u.uy];
    for (let otmp = floorObjs ?? null; otmp; otmp = otmp.nexthere) {
        if (!Is_box(otmp)) continue;

        if (otmp.obroken || !otmp.olocked) {
            // lock.c:719-727. Already broken or unlocked.
            otmp.lknown = 0;
            await ttyPline(
                `There is ${donameFresh(otmp, state)} here, but its lock`
                + ` is already ${otmp.obroken ? 'broken' : 'unlocked'}.`,
                state,
            );
            otmp.lknown = 1;
            continue;
        }

        // lock.c:729-730.
        const qbuf = safe_qbuf(
            'There is ', ' here; force its lock?',
            otmp, donameFresh, donameFresh, 'a box', state,
        );
        otmp.lknown = 1;

        // lock.c:733-737.
        const c = await ynq(qbuf, state);
        if (c === 'q') return ECMD_OK;
        if (c === 'n') continue;

        // lock.c:739-748. Accepted.
        if (picktyp)
            await ttyPline(
                `You force ${yname(uwep, state)} into a crack and pry.`,
                state,
            );
        else
            await ttyPline(
                `You start bashing it with ${yname(uwep, state)}.`, state,
            );
        xlock.box = otmp;
        xlock.door = null;
        xlock.chance = objectType(uwep, state).oc_wldam * 2;
        xlock.picktyp = picktyp;
        xlock.magic_key = false;
        xlock.usedtime = 0;
        break;
    }

    // lock.c:751-755.
    if (xlock.box)
        set_occupation(forcelock, 'forcing the lock', 0, state);
    else
        await ttyPline('You decide not to force the issue.', state);
    return ECMD_TIME;
}

// C ref: lock.c doopen() (773-776), explicit command wrapper.
// doopen_indir(0, 0).
export async function doopen(state = game) {
    return doopen_indir(0, 0, state);
}

// C ref: lock.c doopen_indir() (780-921), translated whole. doopen()
// prompts for a direction; hack.c test_move() passes the walking target.
// A queued autokick returns ECMD_OK so time waits for that command, while
// explicit opening (including its trap) returns ECMD_TIME.
export async function doopen_indir(x, y, state = game, env = {}) {
    // Reject unknown keys so a test substitution cannot silently fall through
    // to the real operation.
    for (const name of Object.keys(env)) {
        if (name !== 'message' && name !== 'random')
            throw new TypeError(`doopen_indir does not read env.${name}`);
    }
    const message = env.message ?? ttyPline;
    const random = env.random ?? coreRandom;
    const u = state.u;

    // lock.c:788-791. nohands check.
    if (nohands(state.youmonst.data)) {
        await message("You can't open anything -- you have no hands!", state);
        return ECMD_OK;
    }

    // lock.c:793-806. Direction: either passed or prompted.
    let dirprompt = null;
    if (u.utrap && u.utraptype === TT_PIT
        && container_at(u.ux, u.uy, false, state))
        dirprompt = 'Open where? [.>]';

    const cc = { x: 0, y: 0 };
    if (x > 0 && y >= 0) {
        // Nonzero <x,y> from the auto-open path.
        cc.x = x;
        cc.y = y;
    } else if (!await get_adjacent_loc(
        dirprompt, null, u.ux, u.uy, cc, state,
    )) {
        return ECMD_OK;
    }

    // lock.c:810-811. Open at yourself/up/down: delegate to loot unless there
    // is a closed door here (possible with Passes_walls) and direction is not
    // 'down'.
    if (u_at(cc.x, cc.y, state)
        && (u.dz > 0 || !closed_door(u.ux, u.uy, state)))
        return doloot(state);

    // lock.c:815-818. Pit check after direction.
    if (u.utrap && u.utraptype === TT_PIT) {
        await message("You can't reach over the edge of the pit.", state);
        return ECMD_OK;
    }

    // lock.c:820-821. Door mimic check.
    if (await stumble_on_door_mimic(cc.x, cc.y, state))
        return ECMD_TIME;

    // lock.c:825-826. When choosing a direction is impaired, use a turn
    // regardless of whether a door is successfully targeted.
    let res = ECMD_OK;
    if (Confusion(state.u) || Stunned(state.u))
        res = ECMD_TIME;

    // lock.c:828-829.
    const door = state.level?.at(cc.x, cc.y);
    if (!door) throw new TypeError('doopen_indir requires a door location');
    const portcullis = is_drawbridge_wall(cc.x, cc.y, state) >= 0;

    // lock.c:831-839. The glyph-comparison block: "this used to be 'if (Blind)'
    // but using a key skips that so we do too". update_mapseen_for() and
    // newsym() may change the remembered glyph; if so, the hero learned
    // something and the attempt costs a turn.
    {
        const oldglyph = door.remembered_glyph;
        const oldlastseentyp = update_mapseen_for(cc.x, cc.y, state);
        await newsym_async(cc.x, cc.y);
        if (!same_remembered_glyph(oldglyph, door.remembered_glyph)
            || lastseentyp_grid(state)[cc.x][cc.y] !== oldlastseentyp)
            res = ECMD_TIME;
    }

    // lock.c:841-853. Portcullis or not a door.
    if (portcullis || !IS_DOOR(door.typ)) {
        if (is_db_wall(cc.x, cc.y, state) || door.typ === DRAWBRIDGE_UP)
            await message(
                'There is no obvious way to open the drawbridge.', state,
            );
        else if (portcullis || door.typ === DRAWBRIDGE_DOWN)
            await message('The drawbridge is already open.', state);
        else if (container_at(cc.x, cc.y, true, state))
            await message(
                `${Blind(state.u) ? 'Feels' : 'Seems'}`
                + ' like something lootable over there.',
                state,
            );
        else
            await message(
                await door_line(cc.x, cc.y, 'no_door', 'open',
                    `You ${Blind(state.u) ? 'feel' : 'see'} no door there.`,
                    state,
                ), state,
            );
        return res;
    }

    // lock.c:855-896. Door is not closed.
    if (!(doorMask(door) & D_CLOSED)) {
        let mesg, locked = false;
        let action;
        switch (doorMask(door)) {
        case D_BROKEN: mesg = ' is broken'; action = 'is_broken'; break;
        case D_NODOOR: mesg = 'way has no door'; action = 'is_doorway'; break;
        case D_ISOPEN: mesg = ' is already open'; action = 'is_open'; break;
        default: mesg = ' is locked'; locked = true; action = 'is_locked'; break;
        }
        await message(messageAt(await door_line(cc.x, cc.y, action, 'open',
            `This door${mesg}.`, state), cc.x, cc.y, state), state);
        if (locked && state.flags?.autounlock) {
            const autounlockFlags = state.flags.autounlock;
            u.dz = 0; /* should already be 0 since hero moved toward door */
            const unlocktool = (autounlockFlags & AUTOUNLOCK_APPLY_KEY) !== 0
                ? autokey(true, state) : null;
            if (unlocktool) {
                res = (await pick_lock(unlocktool, cc.x, cc.y, null, state))
                    ? ECMD_TIME : ECMD_OK;
            } else if ((autounlockFlags & AUTOUNLOCK_KICK) !== 0
                       && !u.usteed
                       && await yn_function('Kick it?', 'ynq', 'q', true, state)
                          === 'y') {
                cmdq_add_ec(CQ_CANNED, ext_func_tab_from_func('dokick'), state);
                cmdq_add_dir(CQ_CANNED,
                    Math.sign(cc.x - u.ux), Math.sign(cc.y - u.uy), 0, state);
                res = ECMD_OK;
            }
        }
        return res;
    }

    // lock.c:898-901. Too small to pull the door.
    if (verysmall(state.youmonst.data)) {
        await message(await door_line(cc.x, cc.y, 'too_small', 'open',
            "You're too small to pull the door open.", state), state);
        return res;
    }

    // lock.c:904-921. Door is known to be CLOSED. ACURRSTR folds Strength's
    // 3..125 encoding down to 3..25 before the three attributes are averaged
    // with C's truncating integer division.
    const threshold = Math.trunc((
        acurrstr(state)
        + acurr(state, A_DEX)
        + acurr(state, A_CON)
    ) / 3);
    if (random.rnl(20) < threshold) {
        await message(
            messageAt(await door_line(cc.x, cc.y, 'opened', 'open',
                'The door opens.', state), cc.x, cc.y, state), state,
        );
        if (doorMask(door) & D_TRAPPED) {
            await b_trapped('door', FINGER, state, { ...env, random, message,
                door: { x: cc.x, y: cc.y, command: 'open' } });
            setDoorMask(door, D_NODOOR);
            if (in_rooms(cc.x, cc.y, SHOPBASE, state).length)
                add_damage(cc.x, cc.y, SHOP_DOOR_COST, state);
        } else {
            setDoorMask(door, D_ISOPEN);
        }
        await feel_newsym_async(cc.x, cc.y, state);
        recalc_block_point(cc.x, cc.y, state);
    } else {
        await exercise(A_STR, true, state, random, {
            encumberMessage: encumber_msg,
        });
        await message(
            messageAt(await door_line(cc.x, cc.y, 'resisted', 'open',
                'The door resists!', state), cc.x, cc.y, state), state,
        );
    }

    return ECMD_TIME;
}

// C ref: lock.c stumble_on_door_mimic() (759-769).
export async function stumble_on_door_mimic(x, y, state = game) {
    const mtmp = m_at(x, y, state);
    if (mtmp && is_door_mappear(mtmp)
        && !Protection_from_shape_changers(state.u)) {
        await stumble_onto_mimic(mtmp, state, { state, pline: ttyPline });
        return true;
    }
    return false;
}

// C ref: monst.h is_door_mappear(): TRUE when the monster is mimicking a
// closed door (horizontal or vertical).
// Copies: monst.h is_door_mappear() is also ported as hack.js
// is_door_mappear(). A change to it must reach every copy.
function is_door_mappear(mtmp) {
    return M_AP_TYPE(mtmp) === M_AP_FURNITURE
        && (mtmp.mappearance === S_hcdoor || mtmp.mappearance === S_vcdoor);
}


// C ref: lock.c obstructed() (926-953). A non-furniture monster blocks the
// ray; object mimics continue through C's objhere label to OBJ_AT.
export { obstructed };
async function obstructed(x, y, quietly, state = game, rawEnv = {}) {
    const message = rawEnv.message ?? ttyPline;
    const mtmp = m_at(x, y, state);
    if (mtmp && M_AP_TYPE(mtmp) !== M_AP_FURNITURE) {
        if (M_AP_TYPE(mtmp) === M_AP_OBJECT) {
            // C: goto objhere -- fall through to the OBJ_AT arm below.
        } else {
            if (!quietly) {
                let name = Some_Monnam(mtmp, state, rawEnv);
                if ((mtmp.mx !== x || mtmp.my !== y)
                    && canspotmon(mtmp, state)) {
                    name = `${s_suffix(name)} tail`;
                }
                await message(`${name} blocks the way!`, state, rawEnv);
            }
            if (!canspotmon(mtmp, state)) await map_invisible_async(x, y, state);
            return true;
        }
    } else if (OBJ_AT(x, y, state)) {
        // objhere:
        if (!quietly)
            await message("Something's in the way.", state, rawEnv);
        return true;
    } else {
        return false;
    }
    // Reached only from the M_AP_OBJECT fall-through above.
    // objhere:
    if (!quietly)
        await message("Something's in the way.", state, rawEnv);
    return true;
}

// C ref: lock.c doorlock() (1103-1275). Shared by hero and monster rays:
// return true means the effect acted on this door and its caller may reveal
// the wand. Shop damage remains a named gap.
export async function doorlock(obj, x, y, state = game, rawEnv = {}) {
    const door = state.level.at(x, y);
    const message = rawEnv.message ?? ttyPline;
    // A caller may supply its own newsym() for the door square.
    const redraw = rawEnv.newsym ?? newsym;
    const mysterywand = obj.oclass === WAND_CLASS && !obj.dknown;
    let result = true;
    let loudness = 0;
    let messageText = null;
    const dustcloud = 'A cloud of dust';
    const dissipates = 'quickly dissipates';

    if (door.typ === SDOOR) {
        switch (obj.otyp) {
        case WAN_OPENING:
        case SPE_KNOCK:
        case WAN_STRIKING:
        case SPE_FORCE_BOLT:
            door.typ = DOOR;
            setDoorMask(door, D_CLOSED | (doorMask(door) & D_TRAPPED));
            await printQueued(redraw(x, y, state));
            if (cansee(x, y, state))
                await message(await door_line(x, y, 'revealed', 'magic',
                    'A door appears in the wall!', state), state, rawEnv);
            if (obj.otyp === WAN_OPENING || obj.otyp === SPE_KNOCK)
                return true;
            break;
        case WAN_LOCKING:
        case SPE_WIZARD_LOCK:
        default:
            return false;
        }
    }

    switch (obj.otyp) {
    case WAN_LOCKING:
    case SPE_WIZARD_LOCK: {
        const level = state.u?.uz;
        const rogueLevel = state.rogue_level;
        const onRogueLevel = Boolean(rogueLevel && level
            && rogueLevel.dnum === level.dnum
            && rogueLevel.dlevel === level.dlevel);
        if (onRogueLevel) {
            const visible = cansee(x, y, state);
            if (visible) {
                await message(
                    `${dustcloud} springs up in the older, more primitive doorway.`,
                    state,
                    rawEnv,
                );
            } else {
                const heard = youHear('a swoosh.', state);
                if (heard) await message(heard, state, rawEnv);
            }
            if (await obstructed(x, y, mysterywand, state, rawEnv)) {
                if (visible)
                    await message(`The cloud ${dissipates}.`, state, rawEnv);
                return false;
            }
            block_point(x, y, state);
            door.typ = SDOOR;
            setDoorMask(door, D_NODOOR);
            if (visible)
                await message('The doorway vanishes!', state, rawEnv);
            await printQueued(redraw(x, y, state));
            return true;
        }
        if (await obstructed(x, y, mysterywand, state, rawEnv)) return false;
        // C keeps dust from assembling across a trap, even though maketrap()
        // normally clears the door mask before this point.
        if (t_at(x, y, state)) {
            await message(
                `${dustcloud} springs up in the doorway, but ${dissipates}.`,
                state,
                rawEnv,
            );
            return false;
        }

        switch (doorMask(door) & ~D_TRAPPED) {
        case D_CLOSED:
            messageText = 'The door locks!';
            break;
        case D_ISOPEN:
            messageText = 'The door swings shut, and locks!';
            break;
        case D_BROKEN:
            messageText = 'The broken door reassembles and locks!';
            break;
        case D_NODOOR:
            messageText = 'A cloud of dust springs up and assembles itself into a door!';
            break;
        default:
            result = false;
            break;
        }
        block_point(x, y, state);
        setDoorMask(door, D_LOCKED | (doorMask(door) & D_TRAPPED));
        await printQueued(redraw(x, y, state));
        break;
    }
    case WAN_OPENING:
    case SPE_KNOCK:
        if (doorMask(door) & D_LOCKED) {
            messageText = 'The door unlocks!';
            setDoorMask(door, D_CLOSED | (doorMask(door) & D_TRAPPED));
        } else {
            result = false;
        }
        break;
    case WAN_STRIKING:
    case SPE_FORCE_BOLT:
        if (doorMask(door) & (D_LOCKED | D_CLOSED)) {
            if (doorMask(door) & D_TRAPPED) {
                const monster = m_at(x, y, state);
                const sawit = monster
                    ? canseemon(monster, state) : cansee(x, y, state);
                setDoorMask(door, D_NODOOR);
                unblock_point(x, y, state);
                await printQueued(redraw(x, y, state));
                const seeit = monster
                    ? canseemon(monster, state) : cansee(x, y, state);
                if (monster) {
                    // lock.c:1216 calls monmove.c:mb_trapped() for its
                    // message and monster-state effects; C discards the
                    // return value and keeps doorlock's true result.
                    await mb_trapped(monster, sawit || seeit, {
                        ...rawEnv,
                        state,
                        random: rawEnv.random ?? coreRandom,
                        message,
                    });
                } else {
                    loudness = 40;
                    if (state.flags?.verbose) {
                        if ((sawit || seeit) && !Unaware(state)) {
                            await message(
                                'KABOOM!!  You see a door explode.',
                                state,
                                rawEnv,
                            );
                        } else if (!Deaf(state.u)) {
                            const distance = dist2(
                                state.u.ux, state.u.uy, x, y,
                            ) > 7 * 7 ? 'distant' : 'nearby';
                            const heard = youHear(
                                `a ${distance} explosion.`, state,
                            );
                            if (heard) await message(heard, state, rawEnv);
                        }
                    }
                }
                break;
            }
            const sawit = cansee(x, y, state);
            setDoorMask(door, D_BROKEN);
            recalc_block_point(x, y, state);
            const seeit = cansee(x, y, state);
            await printQueued(redraw(x, y, state));
            if (state.flags?.verbose) {
                if ((sawit || seeit) && !Unaware(state)) {
                    await message(await door_line(x, y, 'crashed_open', 'magic',
                        'The door crashes open!', state), state, rawEnv);
                } else if (!Deaf(state.u)) {
                    const heard = youHear('a crashing sound.', state);
                    if (heard) await message(await door_line(x, y, 'crashed_open', 'magic',
                        heard, state), state, rawEnv);
                }
            }
            if (state.vision_full_recalc)
                await vision_recalc_async(0, { state, redraw });
            loudness = 20;
        } else {
            result = false;
        }
        break;
    default:
        await impossible(`magic (${obj.otyp}) attempted on door.`, state);
        break;
    }

    if (messageText && cansee(x, y, state))
        await message(await door_line(x, y, messageText.includes('unlocks') ? 'unlocked'
            : 'locked', 'magic', messageText, state), state, rawEnv);
    if (loudness > 0) {
        await wake_nearto(x, y, loudness, { ...rawEnv, state });
        if (in_rooms(x, y, SHOPBASE, state).length)
            add_damage(x, y, 0, state);
    }

    if (result && picking_at(x, y, state)) {
        await stop_occupation(state, { ...rawEnv, message });
        reset_pick(state);
    }
    return result;
}


// C ref: lock.c doclose() (957-1051), the #close command handler. Prompts for
// a direction, checks preconditions, and attempts to close the door.
//
// Covered: nohands, pit, getdir prompt, self-square with Passes_walls guard,
// isok, drawbridge messages, door-state checks (D_NODOOR, obstructed,
// D_BROKEN, already closed/locked), the verysmall refusal, the rn2(25) close
// roll with both outcomes, and the exercise/resist path.
//
// Not covered, each throwing: Confusion/Stunned (confdir throws first),
// and obstructed's visible-monster arm. The source door-mimic check calls
// the canonical reveal owner before it consumes a turn.
export async function doclose(state = game) {
    const u = state.u;

    // lock.c:964-967
    if (nohands(state.youmonst.data)) {
        await ttyPline("You can't close anything -- you have no hands!", state);
        return ECMD_OK;
    }

    // lock.c:969-972
    if (u.utrap && u.utraptype === TT_PIT) {
        await ttyPline("You can't reach over the edge of the pit.", state);
        return ECMD_OK;
    }

    // lock.c:974-975
    if (!await getdir(null, state))
        return ECMD_CANCEL;

    const x = u.ux + u.dx;
    const y = u.uy + u.dy;
    let res = ECMD_OK;

    // lock.c:979-982. u_at checks whether the target is the hero's own square.
    // Passes_walls heroes can close from their own square.
    if (u_at(x, y, state) && !Passes_walls(state.u)) {
        await ttyPline('You are in the way!', state);
        return ECMD_TIME;
    }

    // lock.c:984-985. isok rejects coordinates outside the map.
    if (!isok(x, y)) {
        const blind = Blind(state.u);
        await ttyPline(
            await door_line(x, y, 'no_door', 'close',
                `You ${blind ? 'feel' : 'see'} no door there.`, state,
            ), state,
        );
        return res;
    }

    // lock.c:987-988. Revealing a door mimic consumes a turn.
    if (await stumble_on_door_mimic(x, y, state))
        return ECMD_TIME;

    // lock.c:992-993. Unreachable in this port: getdir() calls confdir(), which
    // throws for a confused or stunned hero. Written out so the branch exists
    // when confdir is ported.
    if (Confusion(state.u) || Stunned(state.u))
        res = ECMD_TIME;

    const door = state.level.at(x, y);
    const portcullis = is_drawbridge_wall(x, y, state) >= 0;

    // lock.c:997-1005. Blind hero feels the location to learn what is there.
    if (Blind(state.u)) {
        const oldglyph = door.remembered_glyph;
        const oldlastseentyp = update_mapseen_for(x, y, state);

        await printQueued(feel_location(x, y, state));
        if (!same_remembered_glyph(oldglyph, door.remembered_glyph)
            || lastseentyp_grid(state)[x][y] !== oldlastseentyp)
            res = ECMD_TIME; /* learned something */
    }

    // lock.c:1007-1018. Not a door.
    if (portcullis || !IS_DOOR(door.typ)) {
        if (is_db_wall(x, y, state) || door.typ === DRAWBRIDGE_UP)
            await ttyPline('The drawbridge is already closed.', state);
        else if (portcullis || door.typ === DRAWBRIDGE_DOWN)
            await ttyPline(
                'There is no obvious way to close the drawbridge.', state,
            );
        else {
            // nodoor:
            const blind = Blind(state.u);
            await ttyPline(
                await door_line(x, y, 'no_door', 'close',
                    `You ${blind ? 'feel' : 'see'} no door there.`, state,
                ), state,
            );
        }
        return res;
    }

    // lock.c:1020-1031. Door-state checks.
    if (doorMask(door) === D_NODOOR) {
        await ttyPline(await door_line(x, y, 'is_doorway', 'close',
            'This doorway has no door.', state), state);
        return res;
    }
    if (await obstructed(x, y, false, state)) return res;
    if (doorMask(door) === D_BROKEN) {
        await ttyPline(await door_line(x, y, 'is_broken', 'close',
            'This door is broken.', state), state);
        return res;
    }
    if (doorMask(door) & (D_CLOSED | D_LOCKED)) {
        await ttyPline(await door_line(x, y, 'is_closed', 'close',
            'This door is already closed.', state), state);
        return res;
    }

    // lock.c:1033-1048. The door is D_ISOPEN; try to close it.
    if (doorMask(door) === D_ISOPEN) {
        // lock.c:1034-1037
        if (verysmall(state.youmonst.data) && !u.usteed) {
            await ttyPline(
                await door_line(x, y, 'too_small', 'close',
                    "You're too small to push the door closed.", state,
                ), state,
            );
            return res;
        }
        // lock.c:1038-1047. Mounted heroes always succeed; otherwise roll
        // rn2(25) against the average of ACURRSTR, ACURR(A_DEX), ACURR(A_CON).
        const threshold = Math.trunc((
            acurrstr(state)
            + acurr(state, A_DEX)
            + acurr(state, A_CON)
        ) / 3);
        if (u.usteed || rn2(25) < threshold) {
            await ttyPline(await door_line(x, y, 'closed', 'close',
                'The door closes.', state), state);
            door.flags = D_CLOSED;
            await feel_newsym_async(x, y, state);
            block_point(x, y, state);
        } else {
            await exercise(A_STR, true, state, coreRandom, {
                encumberMessage: encumber_msg,
            });
            await ttyPline(await door_line(x, y, 'resisted', 'close',
                'The door resists!', state), state);
        }
    }

    return ECMD_TIME;
}
