// ball.js -- punishment ball and chain movement.
// C refs: ball.c ballrelease() (23-39), ballfall() (43-67), placebc_core() (120-145),
// unplacebc_core() (147-190), placebc()/unplacebc() (193-219),
// bc_order() (354-371), set_bc() (380-425),
// move_bc() (437-552), drag_ball() (560-830), and drag_down() (986-1031).
// The movement helpers are used by dothrow.c hurtle_step() while a jumping
// hero is punished. The pointers in drag_ball() are represented by `{ value }`
// cells.

import { in_out_region } from './region.js';
import { rm_doormask } from './game.js';
import {
    A_STR,
    BC_BALL,
    BC_CHAIN,
    D_CLOSED,
    D_LOCKED,
    IS_DOOR,
    IS_OBSTRUCTED,
    OBJ_FREE,
    OBJ_FLOOR,
    OBJ_INVENT,
    POOL,
    W_BALL,
    W_CHAIN,
    W_WEAPONS,
    SLT_ENCUMBER,
    HEAD,
    KILLED_BY,
    LEG,
    LEFT_SIDE,
    Is_waterlevel,
    RIGHT_SIDE,
    TT_BEARTRAP,
    TT_BURIEDBALL,
    TT_INFLOOR,
    TT_LAVA,
    TT_PIT,
    TT_WEB,
    KILLED_BY_AN,
    NO_KILLER_PREFIX,
    is_hole,
    is_pit,
} from './const.js';
import { GLYPH_UNEXPLORED_OFF } from './glyph_offsets.js';
import {
    is_pool,
} from './dbridge.js';
import { exercise } from './attrib.js';
import { canletgo, flooreffects, set_wounded_legs } from './do.js';
import { game } from './gstate.js';
import {
    cls,
    map_object,
    newsym,
    newsym_async,
    remembered_glyph_from_presentation,
} from './display.js';
import { freeinv } from './invent.js';
import {
    carried,
    place_object,
    remove_object,
} from './mkobj.js';
import { maybe_unhide_at } from './mon.js';
import { m_at } from './monst.js';
import { dist2, distmin } from './hacklib.js';
import {
    losehp,
    near_capacity,
    nomul,
    movobj,
    spoteffects,
    weight_cap,
} from './hack.js';
import {
    deltrap,
    fill_pit,
    reset_utrap,
    t_at,
} from './trap.js';
import { find_mac } from './worn.js';
import { hmon } from './uhitm.js';
import { miss } from './zap.js';
import { hliquid } from './do_name.js';
import { otense, safe_typename, xnameFresh, yname, Yname2 } from './objnam.js';
import { HEAVY_IRON_BALL, IRON_CHAIN } from './objects.js';
import { body_part } from './polyself.js';
import { hard_helmet } from './do_wear.js';
import { encumber_msg } from './pickup.js';
import { coreRandom, rn1, rn2, rnd } from './rng.js';
import { setnotworn, setuqwep, setuswapwep } from './worn.js';
import { setuwep, welded } from './wield.js';
import { note_unported } from './unported.js';
import {
    emitQueuedNotices,
    noticesQueued,
    printQueued,
    ttyPline,
} from './tty_message.js';
import { impossible, youFeel } from './pline.js';
import { Blind, Levitation, Maybe_Half_Phys, Punished } from './youprop.js';
import { sync_impossible } from './source_steps.js';

const BCPOS_DIFFER = 0;
const BCPOS_CHAIN = 1;
const BCPOS_BALL = 2;

function pointerValue(pointer) {
    return pointer && typeof pointer === 'object' && 'value' in pointer
        ? pointer.value : pointer;
}

function setPointer(pointer, value) {
    if (pointer && typeof pointer === 'object' && 'value' in pointer)
        pointer.value = value;
}

// C ref: ball.c bc_order() (354-371), including the swallowed guard before
// inspecting the floor pile. The invalid-pile diagnostic is a discarded call.
export function bc_order(state = game) {
    const ball = state.uball;
    const chain = state.uchain;
    if (ball.ox !== chain.ox || ball.oy !== chain.oy
        || carried(ball) || state.u.uswallow)
        return BCPOS_DIFFER;
    for (let object = state.level?.objects?.[ball.ox]?.[ball.oy] ?? null;
        object;
        object = object.nexthere) {
        if (object === chain) return BCPOS_CHAIN;
        if (object === ball) return BCPOS_BALL;
    }
    sync_impossible('bc_order:  ball&chain not in same location!', state);
    return BCPOS_DIFFER;
}

// C levl[x][y].glyph is persistent map memory, separate from the glyph
// buffer js/display.js glyph_buffer_at() holds.
// Undefined memory represents C's GLYPH_UNEXPLORED sentinel.
function memoryGlyph(x, y, state) {
    return state.level.at(x, y).remembered_glyph?.glyph
        ?? GLYPH_UNEXPLORED_OFF;
}

// C ref: ball.c set_bc() (380-425). Capture the glyph under each felt object
// before toggle_blindness rebuilds visibility. Extraction and replacement
// preserve both floor chains and their original stacking order.
export function set_bc(already_blind, state = game, rawEnv = {}) {
    const ball = state.uball;
    const chain = state.uchain;
    const ball_on_floor = !carried(ball);
    const env = { ...rawEnv, state };
    // newsym owns the live display. Callers may forward their redraw seam, as
    // toggle_blindness does; a foreign state never paints live tty.
    const redraw = rawEnv.redraw ?? (state === game ? newsym : () => {});

    state.u.bc_order = bc_order(state);
    state.u.bc_felt = ball_on_floor ? BC_BALL | BC_CHAIN : BC_CHAIN;
    if (already_blind || state.u.uswallow) {
        state.u.cglyph = state.u.bglyph = memoryGlyph(state.u.ux, state.u.uy, state);
        return;
    }

    remove_object(chain, env);
    if (ball_on_floor) remove_object(ball, env);
    redraw(chain.ox, chain.oy, state);
    state.u.cglyph = memoryGlyph(chain.ox, chain.oy, state);

    if (state.u.bc_order === BCPOS_DIFFER) {
        place_object(chain, chain.ox, chain.oy, env);
        redraw(chain.ox, chain.oy, state);
        if (ball_on_floor) {
            redraw(ball.ox, ball.oy, state);
            state.u.bglyph = memoryGlyph(ball.ox, ball.oy, state);
            place_object(ball, ball.ox, ball.oy, env);
            redraw(ball.ox, ball.oy, state);
        }
    } else {
        state.u.bglyph = state.u.cglyph;
        if (state.u.bc_order === BCPOS_CHAIN) {
            place_object(ball, ball.ox, ball.oy, env);
            place_object(chain, chain.ox, chain.oy, env);
        } else {
            place_object(chain, chain.ox, chain.oy, env);
            place_object(ball, ball.ox, ball.oy, env);
        }
        redraw(ball.ox, ball.oy, state);
    }
}


function moveObject(object, x, y, state) {
    if (!object || object.where !== OBJ_FLOOR) return;
    remove_object(object, { state });
    maybe_unhide_at(object.ox, object.oy, state);
    newsym(object.ox, object.oy);
    place_object(object, x, y, { state });
    newsym(x, y);
}

// The reverse of memoryGlyph(): u.bglyph or u.cglyph going back into map
// memory. GLYPH_UNEXPLORED goes back as undefined, the one form the port
// gives unexplored memory, which display.js magic_map_background_steps()
// tests for.
function rememberedGlyph(glyph) {
    if (glyph === GLYPH_UNEXPLORED_OFF) return undefined;
    return remembered_glyph_from_presentation({ glyph });
}

// C ref: ball.c placebc_core() (120-145), reached by placebc() after a level
// transition. The floor-effect checks are ordinary on the destination square;
// other landing effects remain owned by do.c flooreffects().
async function placebc_core(state, rawEnv = {}) {
    const ball = state.uball;
    const chain = state.uchain;
    if (!ball || !chain) {
        await impossible('Where are your ball and chain?', state, rawEnv);
        return;
    }

    const redraw = rawEnv.redraw ?? newsym;
    const effectEnv = { ...rawEnv, state };

    await flooreffects(chain, state.u.ux, state.u.uy, '', effectEnv);

    if (carried(ball)) {
        state.u.bc_order = BCPOS_DIFFER;
    } else {
        await flooreffects(ball, state.u.ux, state.u.uy, '', effectEnv);
        await place_object(ball, state.u.ux, state.u.uy, { state });
        state.u.bc_order = BCPOS_CHAIN;
    }
    await place_object(chain, state.u.ux, state.u.uy, { state });
    const glyph = memoryGlyph(state.u.ux, state.u.uy, state);
    state.u.bglyph = glyph;
    state.u.cglyph = glyph;
    await printQueued(redraw(state.u.ux, state.u.uy, state));
    state.bcrestriction = 0;
}

// C ref: ball.c placebc() (193-209). Ordinary placement cannot interrupt
// the temporary restriction held while Water bubbles relocate occupants.
export async function placebc(state = game, rawEnv = {}) {
    if (!check_restriction(0, state)) return;
    const chain = state.uchain;
    if (chain && chain.where !== OBJ_FREE) {
        // A hero who left a level swallowed, with the ball and chain on its
        // floor, gets them back from find_lev_obj() on returning, so
        // goto_level()'s placebc() finds the chain already placed.
        await impossible('bc already placed?', state);
        return;
    }
    const redraw = rawEnv.redraw ?? newsym;
    await placebc_core(state, { ...rawEnv, redraw });
}

// C ref: ball.c unplacebc_core() (147-190), used around level transit. Object
// extraction leaves the pointers attached to the hero while making both
// objects free, so savelev()/getlev() can carry them between levels.
function unplacebc_core(state) {
    const ball = state.uball;
    const chain = state.uchain;
    if (!ball || !chain) {
        note_unported('pline.c impossible');
        return;
    }
    if (state.u.uswallow) {
        if (Is_waterlevel(state.u.uz, state)) {
            if (!carried(ball) && ball.where === OBJ_FLOOR)
                remove_object(ball, { state });
            if (chain.where === OBJ_FLOOR)
                remove_object(chain, { state });
        }
        return;
    }

    if (!carried(ball)) {
        // obj_extract_self() does nothing to a free ball, but C still
        // redraws its last square: after makemap_prepost()'s second
        // unplacebc(), that is the ball's square on the replaced level,
        // whose remembered room floor newsym() may darken.
        if (ball.where === OBJ_FLOOR)
            remove_object(ball, { state });
        if (Blind(state.u) && (state.u.bc_felt & BC_BALL))
            state.level.at(ball.ox, ball.oy).remembered_glyph = rememberedGlyph(state.u.bglyph);
        maybe_unhide_at(ball.ox, ball.oy, state);
        newsym(ball.ox, ball.oy, state);
    }
    if (chain.where === OBJ_FLOOR)
        remove_object(chain, { state });
    if (Blind(state.u) && (state.u.bc_felt & BC_CHAIN))
        state.level.at(chain.ox, chain.oy).remembered_glyph = rememberedGlyph(state.u.cglyph);
    maybe_unhide_at(chain.ox, chain.oy, state);
    newsym(chain.ox, chain.oy, state);
    state.u.bc_felt = 0;
}

// C ref: ball.c unplacebc() (212-219). The helper is intentionally a no-op
// for an already-free chain, which is the state between level save and load.
export function unplacebc(state = game) {
    if (state.bcrestriction) {
        sync_impossible('unplacebc denied, restriction in place', state);
        return;
    }
    unplacebc_core(state);
}

// ball.c unplacebc() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function unplacebc_async(...args) {
    return printQueued(unplacebc(...args));
}

// C hack.h enum bcargs and ball.c check_restriction()/covet wrappers.
export const override_restriction = -1;
function check_restriction(restriction, state) {
    return !state.bcrestriction || restriction === override_restriction
        || state.bcrestriction === restriction;
}

export function unplacebc_and_covet_placebc(state = game, rawEnv = {}) {
    if (state.bcrestriction) {
        sync_impossible(
            'unplacebc_and_covet_placebc denied, already restricted', state);
        return 0;
    }
    const restriction = (rawEnv.random?.rnd ?? rnd)(400);
    state.bcrestriction = restriction;
    unplacebc_core(state);
    return restriction;
}

export async function lift_covet_and_placebc(pin, state = game, rawEnv = {}) {
    if (!check_restriction(pin, state)) return;
    if (state.uchain && state.uchain.where !== OBJ_FREE) {
        await impossible('bc already placed?', state, rawEnv);
        return;
    }
    await placebc_core(state, rawEnv);
}

// C ref: ball.c ballrelease() (23-39). A carried, unwelded ball leaves the
// inventory without being placed on the floor and refreshes burden feedback.
export async function ballrelease(showmsg, state = game) {
    const ball = state.uball;
    if (!ball || !carried(ball) || welded(ball, state)) return;
    if (showmsg) await ttyPline('Startled, you drop the iron ball.', state);
    if (state.uwep === ball) await setuwep(null, { state });
    if (state.uswapwep === ball) await setuswapwep(null, { state });
    if (state.uquiver === ball) await setuqwep(null, { state });
    await freeinv(ball, { state });
    await encumber_msg(state);
}

// C ref: ball.c ballfall() (43-67). Compute the hit before releasing a
// carried ball; a helmet replaces damage only after its full random roll.
export async function ballfall(state = game, rawEnv = {}) {
    const ball = state.uball;
    if (!ball || (carried(ball) && welded(ball, state, rawEnv))) return;

    const random = rawEnv.random ?? coreRandom;
    const getsHit = (ball.ox !== state.u.ux || ball.oy !== state.u.uy)
        && (state.uwep === ball ? false : Boolean(random.rn2(5)));
    await ballrelease(true, state);
    if (getsHit) {
        let damage = random.rn1(7, 25);
        const message = rawEnv.message ?? ttyPline;
        await message(`The iron ball falls on your ${body_part(HEAD, state.youmonst)}.`, state);
        if (state.uarmh) {
            if (hard_helmet(state.uarmh, state)) {
                await message('Fortunately, you are wearing a hard helmet.', state);
                damage = 3;
            } else if (state.flags?.verbose) {
                await message(`${Yname2(state.uarmh, state, rawEnv)} does not protect you.`, state);
            }
        }
        await losehp(
            Maybe_Half_Phys(damage, state.u),
            'crunched in the head by an iron ball',
            NO_KILLER_PREFIX,
            state,
            rawEnv,
        );
    }
}

async function litter(state) {
    const capacity = weight_cap(state);
    for (let obj = state.invent; obj;) {
        const next = obj.nobj;
        if (obj !== state.uball && rnd(capacity) <= (obj.owt ?? 0)
            && await canletgo(obj, '', state)) {
            await ttyPline(
                `You drop ${yname(obj, state)} and `
                    + `${obj.quan === 1 ? 'it' : 'they'} `
                    + `${otense(obj, 'fall', state)} down the stairs with you.`,
                state,
            );
            await setnotworn(obj, { state });
            await freeinv(obj, { state });
            const { hitfloor } = await import('./dothrow.js');
            await hitfloor(obj, false, state);
        }
        obj = next;
    }
}

// C ref: ball.c drag_down() (986-1031). This runs while a punished hero
// descends a stairway; the selected holdout reaches the collision arm.
export async function drag_down(state = game) {
    const ball = state.uball;
    if (!ball) return;
    let forward = false;
    let dragchance = 3;
    if (carried(ball))
        forward = state.uwep === ball || !state.uwep || !rn2(3);

    if (carried(ball) && !welded(ball, state))
        await ttyPline('You lose your grip on the iron ball.', state);

    await cls();
    if (forward) {
        if (rn2(6)) {
            await ttyPline('The iron ball drags you downstairs!', state);
            await losehp(
                Maybe_Half_Phys(rnd(6), state.u),
                'dragged downstairs by an iron ball',
                NO_KILLER_PREFIX,
                state,
            );
            if (state.program_state?.gameover) return;
            await litter(state);
        }
    } else {
        if (rn2(2)) {
            await ttyPline('The iron ball smacks into you!', state);
            await losehp(
                Maybe_Half_Phys(rnd(20), state.u),
                'iron ball collision',
                KILLED_BY_AN,
                state,
            );
            if (state.program_state?.gameover) return;
            await exercise(A_STR, false, state, coreRandom, {
                encumberMessage: encumber_msg,
            });
            dragchance -= 2;
        }
        if (dragchance >= rnd(6)) {
            await ttyPline('The iron ball drags you downstairs!', state);
            await losehp(
                Maybe_Half_Phys(rnd(3), state.u),
                'dragged downstairs by an iron ball',
                NO_KILLER_PREFIX,
                state,
            );
            if (state.program_state?.gameover) return;
            await exercise(A_STR, false, state, coreRandom, {
                encumberMessage: encumber_msg,
            });
            await litter(state);
        }
    }
}

// C ref: ball.c move_bc() (437-552). Move the attached objects before or
// after the hero's movement, preserving blind glyph memory and floor order.
export function move_bc(before, control, ballx, bally, chainx, chainy, state = game) {
    const ball = state.uball;
    const chain = state.uchain;
    if (!ball || !chain) return;

    if (Blind(state.u)) {
        if (!before) {
            if ((control & BC_CHAIN) && (control & BC_BALL)) {
                if (state.u.bc_felt & BC_BALL)
                    state.level.at(ball.ox, ball.oy).remembered_glyph
                        = rememberedGlyph(state.u.bglyph);
                if (state.u.bc_felt & BC_CHAIN)
                    state.level.at(chain.ox, chain.oy).remembered_glyph
                        = rememberedGlyph(state.u.cglyph);
                state.u.bc_felt = 0;
                state.u.bglyph = memoryGlyph(ballx, bally, state);
                state.u.cglyph = memoryGlyph(chainx, chainy, state);
                moveObject(ball, ballx, bally, state);
                moveObject(chain, chainx, chainy, state);
            } else if (control & BC_BALL) {
                if (state.u.bc_felt & BC_BALL) {
                    if (state.u.bc_order === BCPOS_DIFFER) {
                        state.level.at(ball.ox, ball.oy).remembered_glyph
                            = rememberedGlyph(state.u.bglyph);
                    } else if (state.u.bc_order === BCPOS_BALL) {
                        if (state.u.bc_felt & BC_CHAIN) map_object(chain, false, state);
                        else state.level.at(ball.ox, ball.oy).remembered_glyph
                            = rememberedGlyph(state.u.bglyph);
                    }
                    state.u.bc_felt &= ~BC_BALL;
                }
                state.u.bglyph = ballx !== chainx || bally !== chainy
                    ? memoryGlyph(ballx, bally, state) : state.u.cglyph;
                moveObject(ball, ballx, bally, state);
            } else if (control & BC_CHAIN) {
                if (state.u.bc_felt & BC_CHAIN) {
                    if (state.u.bc_order === BCPOS_DIFFER) {
                        state.level.at(chain.ox, chain.oy).remembered_glyph
                            = rememberedGlyph(state.u.cglyph);
                    } else if (state.u.bc_order === BCPOS_CHAIN) {
                        if (state.u.bc_felt & BC_BALL) map_object(ball, false, state);
                        else state.level.at(chain.ox, chain.oy).remembered_glyph
                            = rememberedGlyph(state.u.cglyph);
                    }
                    state.u.bc_felt &= ~BC_CHAIN;
                }
                state.u.cglyph = ballx !== chainx || bally !== chainy
                    ? memoryGlyph(chainx, chainy, state) : state.u.bglyph;
                moveObject(chain, chainx, chainy, state);
            }
            state.u.bc_order = bc_order(state);
        }
        return;
    }

    if (before) {
        if (!control) state.u.bc_order = bc_order(state);
        if (chain.where === OBJ_FLOOR) {
            remove_object(chain, { state });
            maybe_unhide_at(chain.ox, chain.oy, state);
            newsym(chain.ox, chain.oy);
        }
        if (!carried(ball) && ball.where === OBJ_FLOOR) {
            remove_object(ball, { state });
            maybe_unhide_at(ball.ox, ball.oy, state);
            newsym(ball.ox, ball.oy);
        }
        return;
    }

    const onFloor = !carried(ball) && ball.where === OBJ_FREE;
    if ((control & BC_CHAIN) || (!control && state.u.bc_order === BCPOS_CHAIN)) {
        if (onFloor) place_object(ball, ballx, bally, { state });
        place_object(chain, chainx, chainy, { state });
    } else {
        place_object(chain, chainx, chainy, { state });
        if (onFloor) place_object(ball, ballx, bally, { state });
    }
    newsym(chainx, chainy);
    if (onFloor) newsym(ballx, bally);
}

// ball.c move_bc() for a caller that can wait: the draw, then the lines it
// queued (js/tty_message.js printQueued()).
export function move_bc_async(...args) {
    return printQueued(move_bc(...args));
}

function chainRock(x, y, state) {
    const location = state.level.at(x, y);
    return IS_OBSTRUCTED(location.typ)
        || (IS_DOOR(location.typ)
            && Boolean(rm_doormask(location) & (D_CLOSED | D_LOCKED)));
}

// C ref: ball.c drag_ball() (560-830). The return value tells the caller to
// place the moved objects after the hero moves; false means the hero was
// pulled back or the movement was refused.
export async function drag_ball(
    x,
    y,
    bcControl,
    ballx,
    bally,
    chainx,
    chainy,
    causeDelay,
    allowDrag,
    state = game,
) {
    const ball = state.uball;
    const chain = state.uchain;
    if (!ball || !chain) return false;
    setPointer(ballx, ball.ox);
    setPointer(bally, ball.oy);
    setPointer(chainx, chain.ox);
    setPointer(chainy, chain.oy);
    setPointer(bcControl, 0);
    setPointer(causeDelay, false);

    if (dist2(x, y, chain.ox, chain.oy) <= 2) {
        await move_bc_async(1, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally), pointerValue(chainx), pointerValue(chainy), state);
        return true;
    }

    if (carried(ball) || distmin(x, y, ball.ox, ball.oy) <= 2) {
        const oldChainX = chain.ox;
        const oldChainY = chain.oy;
        setPointer(bcControl, BC_CHAIN);
        await move_bc_async(1, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally), pointerValue(chainx), pointerValue(chainy), state);
        if (carried(ball)) {
            if (distmin(x, y, chain.ox, chain.oy) > 1) {
                setPointer(chainx, state.u.ux);
                setPointer(chainy, state.u.uy);
            }
            return true;
        }

        const chainInMiddle = (cx, cy) =>
            distmin(x, y, cx, cy) <= 1
            && distmin(cx, cy, ball.ox, ball.oy) <= 1;
        const isChainRock = (cx, cy) => chainRock(cx, cy, state);
        const alreadyInRock = chainRock(state.u.ux, state.u.uy, state)
            || isChainRock(pointerValue(chainx), pointerValue(chainy))
            || isChainRock(ball.ox, ball.oy);
        const skipToDrag = () => {
            setPointer(chainx, oldChainX);
            setPointer(chainy, oldChainY);
            move_bc(0, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally),
                pointerValue(chainx), pointerValue(chainy), state);
            return dragBallTail(
                x, y, bcControl, ballx, bally, chainx, chainy,
                causeDelay, state,
            );
        };
        // skipToDrag() for this async caller: move_bc() can queue a
        // mention_map notice, which C prints before the drag goes on.
        const skipToDragPrinted = async () => {
            const dragged = await printQueued(skipToDrag());
            return dragged;
        };

        switch (dist2(x, y, ball.ox, ball.oy)) {
        case 8:
            setPointer(chainx, Math.trunc((ball.ox + x) / 2));
            setPointer(chainy, Math.trunc((ball.oy + y) / 2));
            if (isChainRock(pointerValue(chainx), pointerValue(chainy))
                && !alreadyInRock) return skipToDragPrinted();
            if (noticesQueued()) await emitQueuedNotices();
            break;
        case 5: {
            let tempx;
            let tempy;
            let tempx2;
            let tempy2;
            if (Math.abs(x - ball.ox) === 1) {
                tempx = x;
                tempx2 = ball.ox;
                tempy = tempy2 = Math.trunc((ball.oy + y) / 2);
            } else {
                tempx = tempx2 = Math.trunc((ball.ox + x) / 2);
                tempy = y;
                tempy2 = ball.oy;
            }
            if (isChainRock(tempx, tempy) && !isChainRock(tempx2, tempy2)
                && !alreadyInRock) {
                if (allowDrag
                    && ((dist2(state.u.ux, state.u.uy, ball.ox, ball.oy) === 5
                        && dist2(x, y, tempx, tempy) === 1)
                    || (dist2(state.u.ux, state.u.uy, ball.ox, ball.oy) === 4
                        && dist2(x, y, tempx, tempy) === 2)))
                    return skipToDragPrinted();
                if (noticesQueued()) await emitQueuedNotices();
                setPointer(chainx, tempx2);
                setPointer(chainy, tempy2);
            } else if (!isChainRock(tempx, tempy)
                && isChainRock(tempx2, tempy2) && !alreadyInRock) {
                if (allowDrag
                    && ((dist2(state.u.ux, state.u.uy, ball.ox, ball.oy) === 5
                        && dist2(x, y, tempx2, tempy2) === 1)
                    || (dist2(state.u.ux, state.u.uy, ball.ox, ball.oy) === 4
                        && dist2(x, y, tempx2, tempy2) === 2)))
                    return skipToDragPrinted();
                if (noticesQueued()) await emitQueuedNotices();
                setPointer(chainx, tempx);
                setPointer(chainy, tempy);
            } else if (isChainRock(tempx, tempy) && isChainRock(tempx2, tempy2)
                && !alreadyInRock) {
                return skipToDragPrinted();
            } else {
                const d1 = dist2(tempx, tempy, chain.ox, chain.oy);
                const d2 = dist2(tempx2, tempy2, chain.ox, chain.oy);
                if (d1 < d2 || (d1 === d2 && rn2(2))) {
                    setPointer(chainx, tempx);
                    setPointer(chainy, tempy);
                } else {
                    setPointer(chainx, tempx2);
                    setPointer(chainy, tempy2);
                }
            }
            break;
        }
        case 4:
            if (chainInMiddle(chain.ox, chain.oy)) break;
            setPointer(chainx, Math.trunc((x + ball.ox) / 2));
            setPointer(chainy, Math.trunc((y + ball.oy) / 2));
            if (isChainRock(pointerValue(chainx), pointerValue(chainy))
                && !alreadyInRock) return skipToDragPrinted();
            if (noticesQueued()) await emitQueuedNotices();
            break;
        case 2:
            if (dist2(x, y, ball.ox, ball.oy) === 2
                && dist2(x, y, chain.ox, chain.oy) === 4) {
                if (chain.oy === y) setPointer(chainx, ball.ox);
                else setPointer(chainy, ball.oy);
                if (isChainRock(pointerValue(chainx), pointerValue(chainy))
                    && !alreadyInRock) return skipToDragPrinted();
                if (noticesQueued()) await emitQueuedNotices();
                break;
            }
            // falls through
        case 1:
        case 0:
            if (chainInMiddle(chain.ox, chain.oy)) break;
            if (chainInMiddle(state.u.ux, state.u.uy)) {
                setPointer(chainx, state.u.ux);
                setPointer(chainy, state.u.uy);
            } else {
                setPointer(chainx, x);
                setPointer(chainy, y);
            }
            break;
        default:
            await impossible('bad chain movement', state);
            break;
        }
        return true;
    }

    return dragBallTail(
        x, y, bcControl, ballx, bally, chainx, chainy, causeDelay, state,
    );
}

async function dragBallTail(
    x,
    y,
    bcControl,
    ballx,
    bally,
    chainx,
    chainy,
    causeDelay,
    state,
) {
    const ball = state.uball;
    const chain = state.uchain;
    if (near_capacity(state) > SLT_ENCUMBER
        && dist2(x, y, state.u.ux, state.u.uy) <= 2) {
        await ttyPline(
            `You cannot ${state.invent ? 'carry all that and also ' : ''}drag the heavy iron ball.`,
            state,
        );
        nomul(0, state);
        return false;
    }

    const chainTrap = t_at(chain.ox, chain.oy, state);
    const chainInWater = is_pool(chain.ox, chain.oy, state)
        && (state.level.at(chain.ox, chain.oy).typ === POOL
            || !is_pool(ball.ox, ball.oy, state)
            || state.level.at(ball.ox, ball.oy).typ === POOL);
    if (chainInWater || (chainTrap && (is_pit(chainTrap.ttyp)
        || is_hole(chainTrap.ttyp)))) {
        if (Levitation(state.u)) {
            await ttyPline(youFeel('a tug from the iron ball.', state), state);
            if (chainTrap) chainTrap.tseen = true;
        } else {
            await ttyPline('You are jerked back by the iron ball!', state);
            const victim = m_at(chain.ox, chain.oy, state);
            if (victim) {
                const dieroll = rnd(20);
                const { omon_adj } = await import('./dothrow.js');
                const tmp = -2 + (state.u.uluck ?? 0)
                    + (state.u.moreluck ?? 0)
                    + find_mac(victim, state)
                    + omon_adj(victim, ball, true, { state });
                if (tmp >= dieroll)
                    await hmon(victim, ball, 4 /* HMON_DRAGGED */, dieroll, state);
                else await miss(xnameFresh(ball, state), victim, state);
            }
            if (!m_at(chain.ox, chain.oy, state)) {
                if(await in_out_region(chain.ox,chain.oy,{state})){
                    state.u.ux = chain.ox;
                    state.u.uy = chain.oy;
                    await newsym_async(state.u.ux0, state.u.uy0);
                }
            }
            nomul(0, state);
            setPointer(bcControl, BC_BALL);
            await move_bc_async(1, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally), pointerValue(chainx), pointerValue(chainy), state);
            setPointer(ballx, chain.ox);
            setPointer(bally, chain.oy);
            await move_bc_async(0, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally), pointerValue(chainx), pointerValue(chainy), state);
            await spoteffects(true, state);
            return false;
        }
    }

    setPointer(bcControl, BC_BALL | BC_CHAIN);
    await move_bc_async(1, pointerValue(bcControl), pointerValue(ballx), pointerValue(bally), pointerValue(chainx), pointerValue(chainy), state);
    if (dist2(x, y, state.u.ux, state.u.uy) > 2) {
        setPointer(ballx, x);
        setPointer(bally, y);
        setPointer(chainx, x);
        setPointer(chainy, y);
    } else {
        let newChainX = state.u.ux;
        let newChainY = state.u.uy;
        if (dist2(x, y, chain.ox, chain.oy) === 4
            && !chainRock(newChainX, newChainY, state)) {
            newChainX = Math.trunc((x + chain.ox) / 2);
            newChainY = Math.trunc((y + chain.oy) / 2);
            if (chainRock(newChainX, newChainY, state)) {
                newChainX = state.u.ux;
                newChainY = state.u.uy;
            }
        }
        setPointer(ballx, chain.ox);
        setPointer(bally, chain.oy);
        setPointer(chainx, newChainX);
        setPointer(chainy, newChainY);
    }
    setPointer(causeDelay, true);
    return true;
}

// C ref: ball.c drop_ball() (882-961). The ball is already on the floor at
// (x,y); if it has moved away from the hero, the chain pulls the hero behind
// it, then refreshes the old square and runs arrival effects.
export async function drop_ball(x, y, state = game) {
    const { u } = state;
    if (Blind(state.u)) {
        u.bc_order = bc_order(state);
        u.bglyph = u.bc_order ? u.cglyph : memoryGlyph(x, y, state);
    }

    if (x === u.ux && y === u.uy) return;

    const pullmsg = 'The ball pulls you out of the ';
    let trap;
    if (u.utrap && u.utraptype !== TT_INFLOOR
        && u.utraptype !== TT_BURIEDBALL) {
        switch (u.utraptype) {
        case TT_PIT:
            await ttyPline(`${pullmsg}pit!`, state);
            break;
        case TT_WEB:
            await ttyPline(`${pullmsg}web!`, state);
            // Soundeffect(se_destroy_web, 30) has no recorder-visible effect.
            await ttyPline('The web is destroyed!', state);
            deltrap(t_at(u.ux, u.uy, state), state);
            break;
        case TT_LAVA:
            await ttyPline(`${pullmsg}${hliquid('lava', { state })}!`, state);
            break;
        case TT_BEARTRAP: {
            const side = rn2(3) ? LEFT_SIDE : RIGHT_SIDE;
            await ttyPline(`${pullmsg}bear trap!`, state);
            await set_wounded_legs(side, rn1(1000, 500), state);
            if (!u.usteed) {
                await ttyPline(
                    `Your ${(side === LEFT_SIDE ? 'left' : 'right')} `
                        + `${body_part(LEG, state.youmonst)} is severely damaged.`,
                    state,
                );
                await losehp(
                    Maybe_Half_Phys(2, state.u),
                    'leg damage from being pulled out of a bear trap',
                    KILLED_BY,
                    state,
                );
            }
            break;
        }
        default:
            break;
        }
        await reset_utrap(true, state);
        await fill_pit(u.ux, u.uy, state);
    }

    u.ux0 = u.ux;
    u.uy0 = u.uy;
    if (!Levitation(state.u) && !m_at(x, y, state) && !u.utrap
        && (is_pool(x, y, state)
            || ((trap = t_at(x, y, state))
                && (is_pit(trap.ttyp) || is_hole(trap.ttyp))))
        && await in_out_region(x, y, { state })) {
        u.ux = x;
        u.uy = y;
    } else if (await in_out_region(x - u.dx, y - u.dy, { state })) {
        u.ux = x - u.dx;
        u.uy = y - u.dy;
    }
    state.vision_full_recalc = 1;

    if (Blind(state.u)) {
        if (u.bc_felt & BC_CHAIN) {
            state.level.at(state.uchain.ox, state.uchain.oy).remembered_glyph =
                rememberedGlyph(u.cglyph);
        }
        u.bc_felt = 0;
        u.cglyph = u.bc_order ? u.bglyph : memoryGlyph(u.ux, u.uy, state);
    }
    await printQueued(movobj(state.uchain, u.ux, u.uy, state));
    if (Blind(state.u)) u.bc_order = bc_order(state);
    await newsym_async(u.ux0, u.uy0);
    if (u.ux0 !== u.ux || u.uy0 !== u.uy)
        await spoteffects(true, state);
}

// C ref: ball.c bc_sanity_check() (1033-1102). Punishment needs both the ball
// and the chain; each must have its own type, a legal location and its worn
// bit; and a non-free chain lies under or beside the hero, with the ball on
// or beside the chain unless carried.
export async function bc_sanity_check(state = game) {
    const { u } = state;
    const uball = state.uball ?? null;
    const uchain = state.uchain ?? null;
    const hex08 = (mask) => (mask >>> 0).toString(16).padStart(8, '0');

    if (Punished(state) && (!uball || !uchain)) {
        await impossible(`Punished without ${!uball ? 'iron ball' : ''}`
            + `${!uball && !uchain ? ' and ' : ''}`
            + `${!uchain ? 'attached chain' : ''}?`, state);
    } else if (!Punished(state) && (uball || uchain)) {
        await impossible(`Attached ${uchain ? 'chain' : ''}`
            + `${uchain && uball ? ' and ' : ''}`
            + `${uball ? 'iron ball' : ''} without being Punished?`, state);
    }
    const freechain = !uchain || uchain.where === OBJ_FREE;
    const freeball = !uball || uball.where === OBJ_FREE
        /* lie to simplify the testing logic */
        || (freechain && uball.where === OBJ_INVENT);
    if (uball && (uball.otyp !== HEAVY_IRON_BALL
                  || (uball.where !== OBJ_FLOOR
                      && uball.where !== OBJ_INVENT
                      && uball.where !== OBJ_FREE)
                  || (freeball !== freechain)
                  || (uball.owornmask & W_BALL) === 0
                  || (uball.owornmask & ~(W_BALL | W_WEAPONS)) !== 0)) {
        const otyp = uball.otyp;
        const onam = safe_typename(otyp, state);
        await impossible(`uball: type ${otyp} (${onam}), where ${uball.where},`
            + ` wornmask=0x${hex08(uball.owornmask)}`, state);
    }
    /* similar check to ball except can't be in inventory */
    if (uchain && (uchain.otyp !== IRON_CHAIN
                   || (uchain.where !== OBJ_FLOOR
                       && uchain.where !== OBJ_FREE)
                   || (freechain !== freeball)
                   || (uchain.owornmask & W_CHAIN) === 0
                   || (uchain.owornmask & ~W_CHAIN) !== 0)) {
        const otyp = uchain.otyp;
        const onam = safe_typename(otyp, state);
        await impossible(`uchain: type ${otyp} (${onam}), where ${uchain.where},`
            + ` wornmask=0x${hex08(uchain.owornmask)}`, state);
    }
    if (uball && uchain && !(freeball && freechain)) {
        /* non-free chain should be under or next to the hero;
           non-free ball should be on or next to the chain or else carried */
        const cx = uchain.ox, cy = uchain.oy;
        const cdx = Math.abs(cx - u.ux), cdy = Math.abs(cy - u.uy);
        let bx, by;
        if (uball.where === OBJ_INVENT) /* carried(uball) */
            bx = u.ux, by = u.uy; /* get_obj_location() */
        else
            bx = uball.ox, by = uball.oy;
        const bdx = Math.abs(bx - cx), bdy = Math.abs(by - cy);
        if (cdx > 1 || cdy > 1 || bdx > 1 || bdy > 1)
            await impossible(`b&c distance: you@<${u.ux},${u.uy}>,`
                + ` chain@<${cx},${cy}>, ball@<${bx},${by}>`, state);
    }
}
