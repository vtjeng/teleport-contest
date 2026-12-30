import { lift_covet_and_placebc, override_restriction } from './ball.js';
import { rcfile_only_this_option } from './cfgfiles.js';
// end.js -- the end of the game.
// C ref: src/end.c.
//
// done() is the funnel every death, quit, escape and ascension passes
// through. Its head is ported: the forced status update, the killer-format
// defaults, the mortality count and the hit-point force, the wizard-and-
// explore-mode query at 1112 that asks whether the hero really dies, and
// the survive path (1113-1122) that calls savelife() and returns when the
// player declines death. The life-saving amulet reprieve at 1082-1103 is
// ported too. really_done() covers the mounted-slip prefix through cleanup, time
// bookkeeping, inventory identification, disclosure, grave creation, score
// calculation, the Save bones? prompt, and ordinary final-game display.
//
// savelife() (end.c:704-756) restores the hero to a viable state after the
// death is declined in wizard or explore mode or after the amulet fires. The
// engulfed-hero expels() call uses the shared mhitu.c transition. The debug-fuzzer
// helper fuzzer_savelife() (end.c:945-1016) is also source-ordered here; its
// discarded potion effects and wizard map rebuild remain named gaps.
// endmultishot(FALSE) is now ported.
//
// done_in_by() (end.c:185-344) sets up the killer string from a monster
// that dealt lethal damage and calls done(). losehp()'s death branch in
// hack.js is the other path into done(), one statement after
// urgent_pline("You die..."), so a segment that runs out of input at the
// query ends on the "Die? [yn] (n)" this file draws.

// js/cmd.js imports done2() and nh_terminate() back from this file. Both cycle
// edges are safe because their imported bindings are read only inside
// functions, after module initialization; neither belongs in a module-scope
// value initializer while the cycle remains.
import { acurr, adjattrib, minuhpmax, setuhpmax } from './attrib.js';
import { isok } from './cmd_isok.js';
import { getnow, midnight, night } from './calendar.js';
import { can_make_bones, savebones } from './bones.js';
import { yyyymmdd } from './calendar.js';
import {
    cmdq_add_ec,
    extcmdRow,
    paranoid_query,
    y_n,
    yn_function,
} from './cmd.js';
import {
    A_CON,
    A_CURRENT,
    A_ORIGINAL,
    ACH_BLND,
    ACH_NUDE,
    ACH_UWIN,
    ASCENDED,
    BASICENLIGHTENMENT,
    BURNING,
    CHOKING,
    CQ_CANNED,
    DIED,
    DISSOLVED,
    ECMD_OK,
    DISCLOSE_NO_WITHOUT_PROMPT,
    DISCLOSE_PROMPT_DEFAULT_NO,
    DISCLOSE_PROMPT_DEFAULT_SPECIAL,
    DISCLOSE_PROMPT_DEFAULT_YES,
    DISCLOSE_SPECIAL_WITHOUT_PROMPT,
    DISCLOSE_YES_WITHOUT_PROMPT,
    ESCAPED,
    ENL_GAMEOVERALIVE,
    ENL_GAMEOVERDEAD,
    G_GENOD,
    GENOCIDED,
    IN_SIGHT,
    IS_GRAVE,
    LEAVESTATUE,
    KILLED_BY,
    KILLED_BY_AN,
    MAGICENLIGHTENMENT,
    M_AP_MONSTER,
    M_AP_TYPE,
    NO_KILLER_PREFIX,
    NUM_DISCLOSURE_OPTIONS,
    PARANOID_QUIT,
    PICK_ONE,
    PANICKED,
    PARANOID_BONES,
    PARANOID_DIE,
    PLNMSG_OK_DONT_DIE,
    QUIT,
    OBJ_FREE,
    SICK_ALL,
    SORTLOOT_LOOT,
    SORTLOOT_PACK,
    STARVING,
    STONING,
    TIMEOUT,
    TRICKED,
    TT_LAVA,
    UNCHANGING,
    UTOTYPE_ATSTAIRS,
    Ugender,
    Upolyd,
    TURNED_SLIME,
    has_ebones,
    has_mgivenname,
    ismnum,
    MGIVENNAME,
    NON_PM,
    In_tutorial,
    LL_DUMP,
    LL_LIFESAVE,
    BUFSZ,
} from './const.js';
import { mk_named_object } from './corpstat.js';
import { bot, status_finish } from './display.js';
import { schedule_goto } from './do.js';
import { m_monnam, mon_nam, Monnam, pmname } from './do_name.js';
import { adj_lev_steps } from './makemon.js';
import { deepest_lev_reached } from './dungeon.js';
import { game } from './gstate.js';
import { make_grave } from './grave.js';
import { clearpriests } from './priest.js';
import { finish_paybill, paybill } from './shk.js';
import { contained_gold } from './shk.js';
import { extension_stashes } from './extension_api.js';
import { paygd } from './vault.js';
import { curs_on_u, nomul } from './hack.js';
import { unstuck, zombie_maker } from './mon.js';
import { gender, is_vampshifter, sticks, type_is_pname } from './mondata.js';
import { G_NOCORPSE, PM_GREEN_SLIME } from './monsters.js';
import {
    G_UNIQ,
    PM_GHOST,
    PM_GHOUL,
    PM_HIGH_CLERIC,
    PM_HOUSECAT,
    PM_HUMAN,
    PM_TOURIST,
    PM_VAMPIRE,
    PM_WRAITH,
    S_MUMMY,
    S_VAMPIRE,
    S_WRAITH,
} from './monsters.js';
import { endmultishot } from './dothrow.js';
import { upstart, lcase } from './hacklib.js';
import {
    carrying, currency, display_inventory, money_cnt, obfree, set_cknown_lknown, sortloot, stackobjRuntime,
    update_inventory, useup,
} from './invent.js';
import { bless, isContainer, mksobj, place_object } from './mkobj.js';
import { discover_object } from './o_init.js';
import {
    AMULET_OF_LIFE_SAVING,
    BAG_OF_TRICKS,
    CORPSE,
    LARGE_BOX,
    POT_RESTORE_ABILITY,
    POT_WATER,
    STATUE,
    AMULET_CLASS,
    BELL_OF_OPENING,
    CANDELABRUM_OF_INVOCATION,
    FAKE_AMULET_OF_YENDOR,
    FIRST_AMULET,
    FIRST_REAL_GEM,
    GEM_CLASS,
    LAST_GLASS_GEM,
    LAST_AMULET,
    LAST_REAL_GEM,
    SPE_BOOK_OF_THE_DEAD,
} from './objects.js';
import { arti_cost, artiname } from './artifact.js';
import {
    an, doname_with_price, the, thesimpleoname, the_unique_obj, the_unique_pm,
    xnameFresh,
} from './objnam.js';
import { OBJ_NAME } from './objects.js';
import {
    enlightenment,
    list_genocided,
    list_vanquished,
    count_achievements,
    record_achievement,
    show_conduct,
} from './insight.js';
import { impossible_printer, livelog_printf, youFeel } from './pline.js';
import { select_menu } from './windows.js';
import {
    displayTtyMenuTextWindow, displayTtyTextWindow,
} from './tty_menu.js';
import { formatkiller, topten as toptenDisplay } from './topten.js';
import { In_endgame, In_quest, Is_astralevel, plur } from './const.js';
import {
    depth, dunlev, show_overview,
    single_level_branch,
} from './dungeon.js';
import { Goodbye } from './role_init.js';
import { reset_utrap } from './trap.js';
import { force_launch_placement, launch_in_progress } from './trap_effects.js';
import {
    clearTtyMessageWindow,
    displayPendingTtyMessageWindow,
    emitQueuedNotices,
    printQueued,
    ttyPline,
} from './tty_message.js';
import { tty_raw_print, tty_wait_synch } from './tty_rawprint.js';
import { init_uhunger } from './u_init.js';
import { hidden_gold } from './u_init_inventory_attrs.js';
import { objectGenerationEnv } from './object_generation.js';
import { shkname, shkname_is_pname } from './shknam.js';
import { accessible } from './monmove.js';
import { note_unported } from './unported.js';
import { set_error_savefile } from './files.js';
import { keepdogs } from './dog.js';
import { make_sick, peffects, set_itimeout } from './potion.js';
import { coreRandom } from './rng.js';
import { d } from './rng.js';
import {
    isTerminated,
    markTerminated,
    neverSettles,
    recordTerminationViolation,
    settleTerminationNotice,
} from './rng.js';
import { timet_delta } from './allmain.js';
import { canspotmon } from './display.js';
import { term_clear_screen, tty_curs, tty_exit_nhwindows } from './wintty.js';
import {
    Blind, Hallucination, Lifesaved, Sick,
} from './youprop.js';
import { dungeon_at } from './dungeon_table.js';
import { finish_steps, sync_impossible } from './source_steps.js';
import { dungeon_display_name } from './extensions.js';

// C ref: end.c deaths[] (44-50), "the array of death". Its index is a
// game_end_types value, so the rows are in include/hack.h:483-498 order.
// done() copies a row into svk.killer.name only when the caller named no
// killer of its own; really_done():1287 reads the same table for the
// tombstone.
//
// Exported for scripts/hero-death.test.mjs alone, which reads the C
// initializer back and compares it row for row: done() reaches only the rows
// its ported caller can ask for, so nothing else would pin the other fifteen.
export const deaths = Object.freeze([
    'died', 'choked', 'poisoned', 'starvation', 'drowning', 'burning',
    'dissolving under the heat and pressure', 'crushed', 'turned to stone',
    'turned into slime', 'genocided', 'panic', 'trickery', 'quit',
    'escaped', 'ascended',
]);

// C ref: end.c ends[] (52-61), "when you %s". Separate from deaths[]: each
// entry reads naturally after "You " or "when you ", e.g. "were poisoned"
// instead of "poisoned". Indexed by game_end_types values.
const ends = Object.freeze([
    'died', 'choked', 'were poisoned', 'starved', 'drowned',
    'burned', 'dissolved in the lava', 'were crushed',
    'turned to stone', 'turned into slime', 'were genocided',
    'panicked', 'were tricked', 'quit', 'escaped', 'ascended',
]);

// C ref: include/integer.h nowrap_add() macro.  Caps a + b at LONG_MAX to
// prevent score wrapping.  On the 64-bit reference platform long is 64 bits,
// but practical scores are far below Number.MAX_SAFE_INTEGER (2^53-1), so
// plain addition always matches C.
function nowrap_add(a, b) {
    const sum = a + b;
    return sum <= Number.MAX_SAFE_INTEGER ? sum : Number.MAX_SAFE_INTEGER;
}


// C ref: flag.h:560 ParanoidDie, over flag.h:85 PARANOID_DIE.
//
// options.c initoptions_init():7173 leaves PARANOID_DIE out of the startup
// flags.paranoia_bits, and optfn_paranoid_confirmation() writes every startup
// setting into that same field. done() reads it at the source query after
// the death-state prefix and any unsuccessful life-saving attempt.
function ParanoidDie(state) {
    return (state.flags.paranoia_bits & PARANOID_DIE) !== 0;
}

// C ref: end.c savelife() (704-756). Restores the hero to a viable state
// after being killed, when wizard or explore mode lets the player decline
// death or when the amulet of life saving fires.
//
// expels() performs the swallowed release when the hero is engulfed.
// endmultishot(FALSE) is now ported: it stops a multi-shot volley in progress
// when the hero dies on their own turn (context.mon_moving is false).
//
// js/hack.js imports done() from this file; this file imports curs_on_u()
// from js/hack.js. Both bindings are consumed only inside function bodies,
// so the cycle resolves.
async function savelife(how, state = game) {
    const u = state.u;

    // life-drain/level-loss to experience level 0 kills without actually
    // reducing ulevel below 1, but include this for bulletproofing
    if (u.ulevel < 1) u.ulevel = 1;

    const uhpmin = minuhpmax(10, state);
    if (u.uhpmax < uhpmin) setuhpmax(uhpmin, true, state);

    // ACURR(A_CON) is acurr(state, A_CON)
    const givehp = 50 + 10 * Math.trunc(acurr(state, A_CON) / 2);
    u.uhp = Math.min(u.uhpmax, givehp);

    if (Upolyd(u)) // Unchanging, or death which bypasses losing hit points
        u.mh = Math.min(u.mhmax, givehp);

    if (u.uhunger < 500 || how === CHOKING)
        await init_uhunger(state);

    // cure impending doom of sickness hero won't have time to fix
    // C ref: Sick is u.uprops[SICK].intrinsic; TIMEOUT is 0x00FFFFFF.
    if (((Sick(u)) & TIMEOUT) === 1) {
        await make_sick(0, null, false, SICK_ALL, state);
    }

    state.nomovemsg = 'You survived that attempt on your life.';
    state.context.move = 0;

    state.multi = -1; // can't move again during the current turn
    // in case being life-saved is immediately followed by being killed again
    state.multi_reason = state.urole?.mnum === PM_TOURIST
        ? 'being toyed with by Fate'
        : 'attempting to cheat Death';

    if (u.utrap && u.utraptype === TT_LAVA)
        reset_utrap(false, state);

    state.disp.botl = true;
    u.ugrave_arise = NON_PM;
    // HUnchanging = 0L: clear the intrinsic half of the Unchanging property
    u.uprops[UNCHANGING].intrinsic = 0;

    await curs_on_u(state);

    if (!state.context.mon_moving) {
        // endmultishot(FALSE) stops a multi-shot volley in progress. With
        // verbose=false it suppresses the message and only clamps m_shot.n.
        await endmultishot(false, state);
    }
    if (u.uswallow) {
        const { expels } = await import('./mhitu.js');
        await expels(u.ustuck, { state, expulsionMessage: true });
    } else if (u.ustuck) {
        // C prints before unstuck() clears u.ustuck. Keep the holder in a
        // local so the source call receives the same monster after output.
        const holder = u.ustuck;
        if (Upolyd(u) && sticks(state.youmonst.data)) {
            await ttyPline(
                `You release ${mon_nam(holder, state, { state })}.`,
                state,
            );
        } else {
            await ttyPline(
                `${Monnam(holder, state, { state })} releases you.`,
                state,
            );
        }
        await unstuck(holder, state, { state });
    }
}

// C ref: end.c fuzzer_savelife() (945-1016).  The debug fuzzer calls this
// before done() initializes the killer or mortality fields.  It is a
// return-valued source helper: TRUE returns from done(), while FALSE lets the
// ordinary death path continue.  C discards both peffects() results. The
// source-required wiz_makemap command-queue mutation
// below reaches cmd.c's queued callback without reading another command.
async function fuzzer_savelife(how, state = game, source = {}) {
    const programState = state.program_state ?? {};
    if (programState.panicking || how === PANICKED || how === TRICKED)
        return false;

    const random = source.random ?? coreRandom;
    await savelife(how, state);

    // C compares gd.done_seq with gh.hero_seq before drawing this roll.
    if (!random.rn2(
        state.done_seq > (state.hero_seq ?? 0) + 2 ? 2 : 10,
    )) {
        const u = state.u;
        let remedies = 0;
        let potion;

        // Both peffects() return values are discarded by C.
        const effectEnv = source.random ? { random: source.random } : {};
        if (ismnum(u.ulycn) && !random.rn2(3)) {
            const objectEnv = source.random
                ? { state, random: source.random }
                : { state };
            potion = mksobj(POT_WATER, true, false, objectEnv);
            await bless(potion, { state });
            await peffects(potion, state, effectEnv);
            obfree(potion, null, { state });
            ++remedies;
        }
        if (!remedies || random.rn2(3)) {
            const objectEnv = source.random
                ? { state, random: source.random }
                : { state };
            potion = mksobj(POT_RESTORE_ABILITY, true, false, objectEnv);
            await bless(potion, { state });
            await peffects(potion, state, effectEnv);
            obfree(potion, null, { state });
            ++remedies;
        }
        if (!random.rn2(3 + 3 * remedies)) {
            for (let propidx = 1; propidx <= 8; ++propidx) {
                const property = u.uprops[propidx];
                if (!property.intrinsic && !property.extrinsic) {
                    const proptim = random.rn2(3);
                    if (proptim > 0)
                        set_itimeout(property, 2 * proptim + 1);
                }
            }
            ++remedies;
        }
        if (!random.rn2(5 + 5 * remedies)) {
            // C's empty arm may confer Antimagic or Invulnerable through a
            // later fuzzer-only implementation; it deliberately has no body.
        }
    }

    // C clears the stale killer after the recovery work, before its loop
    // guard.  done() has initialized this record on every supported caller.
    state.killer ??= {};
    state.killer.name = '';
    state.killer.format = KILLED_BY_AN;

    if (state.done_seq++ > (state.hero_seq ?? 0) + 100) {
        if (!state.wizard) return false;
        // end.c:1008-1010. C queues the wizard map rebuild on the canned
        // command queue, then returns from fuzzer_savelife. The callback's
        // implementation remains at cmd.c's existing unported dispatch
        // boundary, but the queue mutation itself is observable state and
        // must happen before done() returns.
        cmdq_add_ec(CQ_CANNED, extcmdRow('wizmakemap'), state);
    }
    return true;
}

// C ref: end.c done_in_by() (185-344). Sets up the killer string from the
// monster that dealt lethal damage and calls done(how). The name is built
// from the monster's permonst data, with special handling for shapechangers,
// ghosts, shopkeepers, priests, and minions. monhealthdescr() is behind
// #if 0 in C (pager.c:140) and returns the empty string; skipped here.
// mark_synch() is tty_mark_synch(), an fflush() with no JS counterpart.
//
// The priest/minion branch uses m_monnam from do_name.c. Every other branch is
// ported, including the shopkeeper naming path, imitator/shapechanger path,
// ghosts with given names, the multi_reason fixup, and ugrave_arise.
export async function done_in_by(mtmp, how, state = game) {
    const mons = state.mons;
    const mptr = mtmp.data;
    const champtr = ismnum(mtmp.cham) ? mons[mtmp.cham] : mptr;
    // C ref: display.h:129 canspotmon(). Hallucination is youprop.h:116-120:
    // the intrinsic timeout defeated by either half of Halluc_resistance.
    const hallucinating = Hallucination(state.u);
    const distorted = hallucinating && canspotmon(mtmp, state);
    const mimicker = M_AP_TYPE(mtmp) === M_AP_MONSTER;
    const imitator = mptr !== champtr || mimicker;

    // C end.c:195 You("die...") is a regular pline, not urgent_pline.
    await ttyPline(
        how === STONING ? 'You turn to stone...' : 'You die...',
        state,
    );
    // mark_synch() -- no JS counterpart (fflush of buffered screen output).

    let buf = '';
    state.killer ??= {};
    state.killer.format = KILLED_BY_AN;

    // "killed by the high priest of Crom" is OK,
    // "killed by the high priest" alone is not.
    let effectiveMptr = mptr;
    if ((mptr.geno & G_UNIQ) !== 0 && !(imitator && !mimicker)
        && !(mptr === mons[PM_HIGH_CLERIC] && !mtmp.ispriest)) {
        if (!type_is_pname(mptr))
            buf += 'the ';
        state.killer.format = KILLED_BY;
    }
    // _the_ <invisible> <distorted> ghost of Dudley
    if (mptr === mons[PM_GHOST] && has_mgivenname(mtmp)) {
        buf += 'the ';
        state.killer.format = KILLED_BY;
    }
    // monhealthdescr() is behind #if 0 in C -- returns empty string.
    if (mtmp.minvis)
        buf += 'invisible ';
    if (distorted)
        buf += 'hallucinogen-distorted ';

    if (imitator) {
        const realnm = pmname(champtr, gender(mtmp));
        let fakenm = pmname(mptr, gender(mtmp));
        const alt = is_vampshifter(mtmp);

        if (mimicker) {
            // realnm is already correct because champtr===mptr;
            // set up fake mptr for type_is_pname/the_unique_pm.
            effectiveMptr = mons[mtmp.mappearance];
            fakenm = pmname(effectiveMptr, gender(mtmp));
        } else if (alt && lcase(realnm).includes('vampire')
                   && fakenm === 'vampire bat') {
            // Special case: use "vampire in bat form" in preference
            // to redundant looking "vampire in vampire bat form".
            fakenm = 'bat';
        }
        let shape;
        if (alt || type_is_pname(effectiveMptr)) {
            shape = fakenm;
        } else if (the_unique_pm(effectiveMptr)) {
            shape = `the ${fakenm}`;
        } else {
            shape = an(fakenm);
        }
        if (alt) {
            buf += `${realnm} in ${shape} form`;
        } else if (mimicker) {
            buf += `${realnm} disguised as ${shape}`;
        } else {
            buf += `${realnm} imitating ${shape}`;
        }
        // mptr is not reassigned here; effectiveMptr was used for the
        // article lookup and is no longer needed.
    } else if (mptr === mons[PM_GHOST]) {
        buf += 'ghost';
        if (has_mgivenname(mtmp))
            buf += ` of ${MGIVENNAME(mtmp)}`;
    } else if (mtmp.isshk) {
        // C evaluates shkname() before shkname_is_pname() in this declaration.
        const shknm = shkname(mtmp, state);
        const honorific = shkname_is_pname(mtmp)
            ? '' : mtmp.female ? 'Ms. ' : 'Mr. ';
        buf += `${honorific}${shknm}, the shopkeeper`;
        state.killer.format = KILLED_BY;
    } else if (mtmp.ispriest || mtmp.isminion) {
        // m_monnam() suppresses the article, invisible marker, and
        // hallucination for priests and minions, as end.c requires here.
        buf += m_monnam(mtmp, state);
    } else {
        buf += pmname(mptr, gender(mtmp));
        if (has_mgivenname(mtmp)) {
            buf += ` ${has_ebones(mtmp) ? 'of' : 'called'} ${MGIVENNAME(mtmp)}`;
        }
    }

    state.killer.name = buf;
    // phase2/extensions/API.md, `killer`: a module type's own death notice.
    if (mptr.mod?.killer) {
        state.killer.name = mptr.mod.killer;
        state.killer.format = KILLED_BY_AN;
    }

    // Might need to fix up multi_reason if mtmp caused the reason.
    // C ref: end.c:287-314. JS stores the visible reason separately from
    // the "id:reason" buffer; only a matching killer loses the redundant
    // "by a monster" suffix in the final death description.
    const colonIndex = state.multireasonbuf?.indexOf(':') ?? -1;
    if (state.multi_reason && colonIndex > 0
        && state.multireasonbuf.slice(colonIndex + 1) === state.multi_reason
        && Number(state.multireasonbuf.slice(0, colonIndex)) === mtmp.m_id) {
        const spaceIndex = state.multi_reason.indexOf(' ');
        if (spaceIndex >= 0) {
            state.multi_reason = state.multi_reason.slice(0, spaceIndex);
            state.multireasonbuf = state.multireasonbuf.slice(0, colonIndex + 1)
                + state.multi_reason;
        }
    }

    // Undead transformation: ugrave_arise.
    // C ref: end.c:326-340.
    if (mptr.mlet === S_WRAITH)
        state.u.ugrave_arise = PM_WRAITH;
    else if (mptr.mlet === S_MUMMY
        && state.urace?.mummynum !== undefined
        && state.urace.mummynum !== NON_PM)
        state.u.ugrave_arise = state.urace.mummynum;
    else if (zombie_maker(mtmp)
        && state.urace?.zombienum !== undefined
        && state.urace.zombienum !== NON_PM)
        state.u.ugrave_arise = state.urace.zombienum;
    else if (mptr.mlet === S_VAMPIRE
        && state.urace?.mnum === PM_HUMAN)
        state.u.ugrave_arise = PM_VAMPIRE;
    else if (mptr === mons[PM_GHOUL])
        state.u.ugrave_arise = PM_GHOUL;

    // This could happen if a high-end vampire kills the hero when ordinary
    // vampires are genocided; ditto for wraiths.
    if (state.u.ugrave_arise >= 0  // LOW_PM = 0
        && (state.mvitals?.[state.u.ugrave_arise]?.mvflags & G_GENOD))
        state.u.ugrave_arise = NON_PM;

    await done(how, state, { fromMonster: true });
}

// C ref: end.c done2() (90-153), the #quit command and keyboard-interrupt
// handler. The browser has no signal disposition to restore, so the
// source's SIGINT writes have no state counterpart. The two confirmation
// prompts retain their C response queues and the cancellation arm preserves
// the prompt cleanup, wait, multi-turn interruption, and tutorial transition.
export async function done2(state = game) {
    state.flags ??= {};
    // svk.killer is a zero-initialized global in C. The command has no death
    // caller to initialize its JavaScript equivalent before done(QUIT).
    state.killer ??= { name: '', format: KILLED_BY_AN };

    let abandonTutorial = false;
    if (In_tutorial(state.u?.uz, state)
        && await y_n(
            'Switch from the tutorial back to regular play?', state,
        ) === 'y') {
        abandonTutorial = true;
    }

    if (abandonTutorial || !await paranoid_query(
        (state.flags.paranoia_bits & PARANOID_QUIT) !== 0,
        'Really quit without saving?',
        state,
    )) {
        // end.c:102-113. The query has left its prompt on WIN_MESSAGE;
        // clear it before restoring the cursor and synchronizing the map.
        clearTtyMessageWindow(state);
        await curs_on_u(state);
        await tty_wait_synch(state);
        if ((state.multi ?? 0) > 0)
            nomul(0, state);
        if ((state.multi ?? 0) === 0) {
            state.u.uinvulnerable = false;
            state.u.usleep = 0;
        }
        if (abandonTutorial) {
            // mention_decor can be processed now
            await rcfile_only_this_option(state);
            schedule_goto(
                state.u.ucamefrom,
                UTOTYPE_ATSTAIRS,
                'Resuming regular play.',
                null,
                state,
            );
        }
        return ECMD_OK;
    }

    // C ref: end.c done2() 119-145. The recorder is a UNIX build, where
    // wizard mode offers a core dump query before done(QUIT). On 'y' C
    // resets SIGINT to done1() (the port has no signals), skips the absent
    // sound library's exit hook, shuts the windows down and aborts, so the
    // recorder captures no screen after the answer.
    if (state.wizard) {
        const coreAnswer = await yn_function(
            'Dump core?', 'ynq', 'q', true, state,
        );
        if (coreAnswer === 'y') {
            tty_exit_nhwindows(null, state);
            await NH_abort(state);
        }
        if (coreAnswer === 'q') {
            state.program_state ??= {};
            state.program_state.stopprint =
                (state.program_state.stopprint ?? 0) + 1;
        }
    }

    // C's done(QUIT) performs the final-game path and then returns only after
    // the terminal has been shut down. Keep the return for ECMD_OK's command
    // signature.
    await done(QUIT, state);
    return ECMD_OK;
}

// C ref: end.c done() (1019-1126), "Be careful not to call panic from here!".
//
// `how` is a game_end_types value. Before calling, a direct caller must ensure
// state.killer exists; use { name: '', format: KILLED_BY_AN } when C supplied
// no killer, or preserve the source-supplied name and format. done() applies
// the deaths[] name and format defaults below.
//
// C's `boolean survive` variable at 1048 tracks whether savelife() ran. The
// port inlines the survive path: the query's "no" arm at 1113-1116 calls
// savelife(), clears the killer at 1120-1121, and returns. The life-saving
// amulet's arm at 1082-1103 performs the same state restoration and returns
// through the source's `survive` flag for every death through GENOCIDED except
// a still-genocided hero.
//
// C keeps gd.done_seq alongside gh.hero_seq. done() refreshes it before the
// debug-fuzzer branch and the HANGUPHANDLING query guard reads/increments it;
// keep the same state owner so a hangup cannot accidentally ask for input.

// When the player declines death in wizard or explore mode, done() calls
// savelife() and returns normally. When the player accepts death or quits,
// done() continues into really_done(), preserving the source call for every
// killer format and end reason.
export async function done(how, state = game, source = {}) {
    state.killer ??= { name: '', format: KILLED_BY_AN };
    const killer = state.killer;
    const programState = state.program_state;
    if (how === TRICKED) {
        // end.c:1024-1034. paniclog()'s return is discarded by C and its
        // filesystem side effect has no browser owner, so retain the named
        // gap while keeping the killer clear and the wizard return branch.
        if (killer.name) {
            note_unported('files.c paniclog');
            killer.name = '';
        }
        if (state.wizard) {
            await ttyPline('You are a very tricky wizard, it seems.', state);
            killer.format = KILLED_BY_AN;
            return;
        }
    }
    let survive = false;
    state.done_seq ??= 0;
    if (programState?.panicking
        || programState?.done_hup
        || (how === QUIT && programState?.stopprint)) {
        /* skip status update if panicking or disconnected
           or answer of 'q' to "Really quit?" */
        state.disp.botl = false;
        state.disp.botlx = false;
        state.disp.time_botl = false;
    } else {
        /* otherwise force full status update */
        state.disp.botlx = true;
        // bot() paints the canonical game for hero and monster damage.
        await bot();
    }

    // C end.c:1044-1046. Refresh the death sequence before the debug-fuzzer
    // branch; HANGUPHANDLING below compares and increments this value.
    if (state.done_seq < (state.hero_seq ?? 0))
        state.done_seq = state.hero_seq ?? 0;

    // end.c:1056-1059. fuzzer_savelife() owns the return used by this branch;
    // a successful recovery returns from done before killer/mortality work.
    if (state.iflags.debug_fuzzer
        && await fuzzer_savelife(how, state, source))
        return;

    if (how === ASCENDED || (!killer.name && how === GENOCIDED))
        killer.format = NO_KILLER_PREFIX;
    /* Avoid killed by "a" burning or "a" starvation */
    if (!killer.name && (how === STARVING || how === BURNING))
        killer.format = KILLED_BY;
    if (!killer.name || how >= PANICKED)
        killer.name = deaths[how];

    if (how < PANICKED) {
        state.u.umortality++;
        /* in case caller hasn't already done this */
        if (state.u.uhp !== 0 || (Upolyd(state.u) && state.u.mh !== 0)) {
            /* force HP to zero in case it is still positive (some
               deaths aren't triggered by loss of hit points), or
               negative (-1 is used as a flag in some circumstances
               which don't apply when actually dying due to HP loss) */
            state.u.uhp = 0;
            state.u.mh = 0;
            state.disp.botl = true;
        }
    }
    if (Lifesaved(state.u) && how <= GENOCIDED) {
        // end.c:1082-1103. Keep discovery, the four messages, object
        // consumption, constitution adjustment, and savelife() in C order.
        await ttyPline('But wait...', state);
        const lifeEnv = { ...source, state };
        discover_object(
            AMULET_OF_LIFE_SAVING, true, true, true, state, lifeEnv,
        );
        await ttyPline(
            `Your medallion ${Blind(state.u)
                ? 'feels warm' : 'begins to glow'}!`,
            state,
        );
        if (how === CHOKING)
            await ttyPline('You vomit ...', state);
        // C end.c:1088 calls You_feel before savelife clears the faint.
        await ttyPline(youFeel('much better!', state), state);
        await ttyPline('The medallion crumbles to dust!', state);
        if (state.uamul)
            await useup(state.uamul, lifeEnv);
        const attributeEnv = {
            ...source,
            ...(source.random ? { random: source.random } : {}),
            encumberMessage: source.encumberMessage ?? (async (subject) => {
                const { encumber_msg } = await import('./pickup.js');
                return encumber_msg(subject, {
                    message: source.message ?? ttyPline,
                });
            }),
        };
        await adjattrib(
            A_CON, -1, true, state, attributeEnv,
        );
        await savelife(how, state);
        if (how === GENOCIDED) {
            await ttyPline(
                'Unfortunately you are still genocided...', state,
            );
        } else {
            const killbuf = formatkiller(how, false, state, BUFSZ);
            // topten.c formatkiller() can report through impossible():
            // objnam.c an() for a killer name a nested done() cleared
            // (end.c:1120). C prints it here, while timeout.c
            // done_timeout()'s I_SPECIAL bit still shows on the status
            // line; print the queued report (source_steps.js
            // sync_impossible()) before returning.
            await emitQueuedNotices(state);
            livelog_printf(
                LL_LIFESAVE, `averted death (${killbuf})`, state,
            );
            survive = true;
        }
    }
    /* explore and wizard modes offer player the option to keep playing */
    if (!survive && (state.wizard || state.discover) && how <= GENOCIDED) {
        // end.c:1110-1112. HANGUPHANDLING's post-increment is part of the
        // condition; when it suppresses the query the source falls through
        // to really_done() with no input read. paranoid_query() receives the
        // actual ParanoidDie bit, so its line-reader arm is source-faithful.
        const skipHungupQuery = Boolean(
            state.program_state?.done_hup
            && state.done_seq++ === (state.hero_seq ?? 0),
        );
        if (!skipHungupQuery && !await paranoid_query(
            ParanoidDie(state), 'Die?', state,
        )) {
            // 1113-1116. "OK, so you don't die/choke.", PLNMSG_OK_DONT_DIE,
            // savelife(), then the survive return path at 1119-1122.
            await ttyPline(
                `OK, so you don't ${how === CHOKING ? 'choke' : 'die'}.`,
                state,
            );
            state.iflags.last_msg = PLNMSG_OK_DONT_DIE;
            await savelife(how, state);
            // survive path: clear the killer and return to the move loop.
            killer.name = '';
            killer.format = KILLED_BY_AN; // reset to 0
            return;
        }
    }
    if (survive) {
        // end.c:1118-1122. A life-saving amulet clears the killer only after
        // savelife() and its optional life-log event have completed.
        killer.name = '';
        killer.format = KILLED_BY_AN;
        return;
    }
    // end.c:1124. really_done() is a NORETURN call whose result is discarded;
    // preserve it for every killer string and game-end reason rather than
    // filtering admission by the spelling produced by a particular caller.
    await really_done(how, state);
}

const DISCLOSURE_OPTIONS = 'iavgco';

// C ref: end.c should_query_disclose_option() (475-515). The returned
// `defquery` is the answer used when the option suppresses the prompt and the
// default passed to yn_function() when it does not.
// Every caller passes a literal from DISCLOSURE_OPTIONS, so neither of C's
// impossible() arms can run.
function should_query_disclose_option(category, state) {
    // strchr() also finds the string's terminating NUL, one past the last
    // option letter.
    const index = category === '\0' ? DISCLOSURE_OPTIONS.length
        : DISCLOSURE_OPTIONS.indexOf(category);
    if (index >= 0) {
        if (index >= NUM_DISCLOSURE_OPTIONS) {
            // C: impossible("should_query_disclose_option: bad disclosure index %d %c", idx, category);
            sync_impossible(
                `should_query_disclose_option: bad disclosure index ${index} ${category}`,
                state);
            return { ask: true, defquery: DISCLOSE_PROMPT_DEFAULT_YES };
        }
        const disclose = state.flags.end_disclose[index];
        switch (disclose) {
        case DISCLOSE_YES_WITHOUT_PROMPT:
            return { ask: false, defquery: 'y' };
        case DISCLOSE_SPECIAL_WITHOUT_PROMPT:
            return { ask: false, defquery: 'a' };
        case DISCLOSE_NO_WITHOUT_PROMPT:
            return { ask: false, defquery: 'n' };
        case DISCLOSE_PROMPT_DEFAULT_YES:
            return { ask: true, defquery: 'y' };
        case DISCLOSE_PROMPT_DEFAULT_SPECIAL:
            return { ask: true, defquery: 'a' };
        case DISCLOSE_PROMPT_DEFAULT_NO:
            return { ask: true, defquery: 'n' };
        default:
            return { ask: true, defquery: 'n' };
        }
    }
    // C: impossible("should_query_disclose_option: bad category %c", category);
    sync_impossible(
        `should_query_disclose_option: bad category ${category}`, state);
    return { ask: true, defquery: 'n' };
}

function disclosureStopprint(state) {
    return Boolean(state.program_state?.stopprint);
}

function discloseStop(state) {
    state.program_state.stopprint = (state.program_state.stopprint ?? 0) + 1;
}

// C ref: end.c disclose() (619-699). Walks each disclosure category in order.
async function disclose(how, taken, state) {
    // phase2/extensions/API.md, `level.stashState`: a stash with contents
    // asks the possessions question too, and its contents follow the
    // inventory's.
    const stashes = extension_stashes(state).filter((box) => box.cobj);
    if ((state.invent || stashes.length) && !disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('i', state);
        const query = taken
            ? `Do you want to see what you had when you ${how === QUIT ? 'quit' : 'died'}?`
            : 'Do you want your possessions identified?';
        const c = ask ? await yn_function(
            query,
            'ynq',
            defquery,
            true,
            state,
        ) : defquery;
        if (c === 'y') {
            state.iflags.force_invmenu = false;
            await display_inventory(null, true, state, {
                menu: (items) => select_menu(state, {
                        items,
                        how: PICK_ONE,
                        cancelValue: null,
                    }),
            });
            await container_contents(state.invent, true, true, false, state);
            // Each stash alone, cut off from its siblings' nobj chain.
            for (const box of stashes) {
                const next = box.nobj;
                box.nobj = null;
                await container_contents(box, true, true, false, state);
                box.nobj = next;
            }
        }
        if (c === 'q') discloseStop(state);
    }

    if (!disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('a', state);
        const c = ask ? await yn_function(
            'Do you want to see your attributes?',
            'ynq',
            defquery,
            true,
            state,
        ) : defquery;
        if (c === 'y') {
            const lines = await enlightenment(
                BASICENLIGHTENMENT | MAGICENLIGHTENMENT,
                how >= PANICKED ? ENL_GAMEOVERALIVE : ENL_GAMEOVERDEAD,
                state,
            );
            await displayTtyMenuTextWindow(state, lines);
        }
        if (c === 'q') discloseStop(state);
    }

    if (!disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('v', state);
        await list_vanquished(defquery, ask, state);
    }
    if (!disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('g', state);
        await list_genocided(defquery, ask, state, {
            queryFunction: yn_function,
        });
    }
    if (!disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('c', state);
        let c;
        if (ask) {
            const acnt = count_achievements(state);
            const query = `Do you want to see your conduct${acnt > 0
                ? ' and achievements' : ''}?`;
            c = await yn_function(query, 'ynq', defquery, true, state);
        } else {
            c = defquery;
        }
        if (c === 'y') {
            await show_conduct(
                how >= PANICKED ? ENL_GAMEOVERALIVE : ENL_GAMEOVERDEAD,
                state,
            );
        }
        if (c === 'q') discloseStop(state);
    }
    if (!disclosureStopprint(state)) {
        const { ask, defquery } = should_query_disclose_option('o', state);
        const c = ask ? await yn_function(
            'Do you want to see the dungeon overview?',
            'ynq',
            defquery,
            true,
            state,
        ) : defquery;
        if (c === 'y') {
            // C ref: end.c disclose():696. Final disclosure passes 1 for a
            // living ending (escape, ascension, panic) and 2 for death;
            // `how` remains the death reason for the current level row.
            await show_overview(how >= PANICKED ? 1 : 2, how, state);
        }
        if (c === 'q') discloseStop(state);
    }
}

// C ref: restore.c inven_inuse() (113-128), called by end.c's
// done_object_cleanup(). Store the next link before useup() because consuming
// the last item in a stack removes it from the inventory chain.
async function finishInUseInventory(state) {
    // useup()'s obfree() stops the timers and light source of an item still
    // in use, such as a lit potion of oil whose quaff killed the hero.
    const env = objectGenerationEnv({ state });
    for (let obj = state.invent; obj;) {
        const next = obj.nobj;
        // invent.c useup() -> freeinv() can print and wait (an artifact's
        // intrinsic, a loadstone's curse); C finishes it before the next
        // object.
        if (obj.in_use)
            await useup(obj, env);
        obj = next;
    }
}

// C ref: end.c done_object_cleanup() (851-906). The C globals gt.thrownobj
// and gk.kickedobj live at state.gt.thrownobj and state.gk.kickedobj.
export async function done_object_cleanup(state) {
    await finishInUseInventory(state);

    const ox0 = state.u.ux + state.u.dx;
    const oy0 = state.u.uy + state.u.dy;
    const [ox, oy] = (!isok(ox0, oy0) || !accessible(ox0, oy0, state))
        ? [state.u.ux, state.u.uy]
        : [ox0, oy0];
    const placeFreeTransitObject = async (obj, container, field) => {
        if (!obj || obj.where !== OBJ_FREE) return;
        // mkobj.c place_object() block_point()s a landed boulder, such as
        // one a giant threw at the hero.
        await place_object(obj, ox, oy, { state });
        // A thrown or kicked glob merges with a glob already there, and
        // merged() prints pudding_merge_message(); the runtime form waits.
        await stackobjRuntime(obj, { state });
        if (container?.[field] === obj) container[field] = null;
    };

    await placeFreeTransitObject(state.gt?.thrownobj, state.gt, 'thrownobj');
    await placeFreeTransitObject(state.gk?.kickedobj, state.gk, 'kickedobj');

    const uchain = state.uchain;
    if (uchain && uchain.where === OBJ_FREE) {
        await lift_covet_and_placebc(override_restriction, state);
    }

    // The TTY build has no persistent inventory window to destroy; clearing
    // the corresponding option is the complete effect available in JS.
    if (state.iflags.perm_invent)
        state.iflags.perm_invent = false;
}

async function identifyInventoryForDisclosure(state) {
    await identifyChainForDisclosure(state.invent, state);
    // phase2/extensions/API.md, `level.stashState`: each end-of-game stash
    // and everything nested in it is identified right after the inventory.
    const nested = async (box) => {
        await identifyChainForDisclosure(box.cobj, state);
        for (let obj = box.cobj; obj; obj = obj.nobj) if (obj.cobj) await nested(obj);
    };
    for (const box of extension_stashes(state)) {
        const next = box.nobj;
        box.nobj = null;
        await identifyChainForDisclosure(box, state);
        box.nobj = next;
        await nested(box);
    }
}

async function identifyChainForDisclosure(chain, state) {
    for (let obj = chain; obj; obj = obj.nobj) {
        discover_object(obj.otyp, true, true, false, state);
        obj.known = obj.bknown = obj.dknown = obj.rknown = 1;
        set_cknown_lknown(obj); /* set flags when applicable */
        if (obj.otyp === LARGE_BOX && obj.spe === 1) {
            // C resolves the coin flip once here so disclosure and dumplog
            // see the same cat.  Keep pickup.c as the sole owner; the
            // dynamic import avoids turning pickup.js's existing
            // container_contents cycle into a module initializer cycle.
            if (state.schroedingers_cat) {
                // A prior live-cat observation already fixed this global
                // coin flip; later boxes become ordinary boxes containing
                // their stored cat corpse.
                obj.spe = 0;
            } else {
                const { observe_quantum_cat } = await import('./pickup.js');
                await observe_quantum_cat(obj, false, false, { state });
                if (obj.spe === 1)
                    state.schroedingers_cat = true;
            }
        }
    }
}

// phase2/extensions/API.md, `level.stashState`: on ESCAPED and ASCENDED the
// stashes' real gems, non-artifact amulets and artifacts count as the pack's
// (get_valuables, artifact_score), after it. Each stash is walked alone, cut
// from the objects beside it on its floor.
function each_stash(state, visit) {
    for (const box of extension_stashes(state)) {
        const next = box.nobj;
        box.nobj = null;
        visit(box);
        box.nobj = next;
    }
}

// phase2/extensions/API.md, `level.stashState`: the gold in the end-of-game
// stashes counts as the hero's (contained_gold(box, TRUE)).
function stash_gold(state) {
    return extension_stashes(state).reduce((sum, box) => sum + contained_gold(box, true), 0);
}

// C ref: end.c fixup_death() (366-381).  The multi-reason string is kept in
// the game state rather than a C buffer pointer.  These two source fixups
// remove the misleading helplessness suffix when the death itself caused it.
export function fixup_death(how, state) {
    const reason = state.multi_reason;
    if (!reason) return;

    if (how === STONING && reason === 'getting stoned') {
        state.multi_reason = null;
        state.multi = 0;
    } else if (how === STARVING
               && reason === 'fainted from lack of food') {
        state.multi_reason = 'fainted';
    } else {
        return;
    }
    if (state.multireasonbuf !== undefined)
        state.multireasonbuf = '';
}

// C ref: end.c panic() (392-472). The recorder's build defines CRASHREPORT
// (config.h:244-250 for __linux__) and not NOTIFY_NETHACK_BUGS (WIN32
// without SYSCF only), so every panic ends in NH_abort() and really_done()
// is never reached. tty_wait_synch() takes its getret() arm after the
// raw_print() and waits for a key; the recorder captures that wait, and
// nothing after it, because abort() writes no input boundary.
export async function panic(str, state = game) {
    state.program_state ??= {};
    const panicking = Number(state.program_state.panicking ?? 0);
    state.program_state.panicking = panicking + 1;
    if (panicking)
        await NH_abort(state); /* avoid loops - this should never happen*/

    state.gb.bot_disabled = true;
    if (state.iflags?.window_inited) {
        tty_raw_print(state, '\r\nOops...');
        await tty_wait_synch(state); /* make sure all pending output gets flushed */
        // soundprocs.sound_exit_nhsound is null: the build has no sound
        // library.
        tty_exit_nhwindows(null, state);
        state.iflags.window_inited = false; /* they're gone; force raw_print()ing */
    }

    tty_raw_print(state, state.program_state.gameover
        ? 'Postgame wrapup disrupted.'
        : !state.program_state.something_worth_saving
            ? 'Program initialization has failed.'
            : 'Suddenly, the dungeon collapses.');
    if (!state.wizard) {
        const maybe_rebuild = !state.program_state.something_worth_saving
            ? '.'
            : '\nand it may be possible to rebuild.';

        if (state.sysopt?.support)
            tty_raw_print(state,
                `To report this error, ${state.sysopt.support}${maybe_rebuild}`);
        else if (state.sysopt?.fmtd_wizard_list) /* formatted SYSCF WIZARDS */
            tty_raw_print(state, 'To report this error, contact '
                + `${state.sysopt.fmtd_wizard_list}${maybe_rebuild}`);
        else
            tty_raw_print(state, `Report error to "wizard"${maybe_rebuild}`);
    }
    // set_error_savefile() points gs.SAVEF at the ".e" panic save file, but
    // dosave0()'s set_savefile_name() (save.c:102) resets it, so the panic
    // save is written as the hero's regular save file.
    if (state.program_state.something_worth_saving
        && !state.iflags?.debug_fuzzer) {
        // Loaded on use: js/save.js imports this module.
        const { dosave0 } = await import('./save.js');
        set_error_savefile(state);
        if (await dosave0(state)) {
            /* os/win port specific recover instructions */
            if (state.sysopt?.recover)
                tty_raw_print(state, state.sysopt.recover);
        }
    }

    tty_raw_print(state, str);
    // paniclog() appends only to the paniclog file, which the port does not
    // keep.
    await NH_abort(state); /* generate core dump */
}

// C ref: end.c NH_abort() (1895-1946). With PANICTRACE and no
// sysopt.crashreporturl, submit_web_report() returns FALSE and the libc
// backtrace goes to stderr; then abort() ends the process. Unlike
// nh_terminate(), no screen is captured on the way out.
export async function NH_abort(state = game) {
    if (isTerminated()) {
        recordTerminationViolation('NH_abort',
            'NH_abort() called after the segment terminated');
        await neverSettles();
    }
    state.program_state.in_moveloop = 0;
    markTerminated();
    state.program_state.exiting = 1;
    state.program_state.gameover = true;
    settleTerminationNotice();
    await neverSettles();
}

// C ref: end.c get_valuables() (763-791).  C keeps the inventory linked list
// intact and accumulates ordinary amulets and gems into two fixed tables.  The
// JavaScript tables live on the game because a scorer can run more than one
// end-of-game disclosure against one cloned state.
export function get_valuables(list, state = game) {
    state.end_valuables ??= {
        amulets: Array.from(
            { length: LAST_AMULET - FIRST_AMULET + 1 },
            () => ({ count: 0, typ: 0 }),
        ),
        // The extra gem slot combines all glass after LAST_REAL_GEM.
        gems: Array.from(
            { length: LAST_REAL_GEM + 1 - FIRST_REAL_GEM + 1 },
            () => ({ count: 0, typ: 0 }),
        ),
    };
    const values = state.end_valuables;
    for (let obj = list; obj; obj = obj.nobj) {
        if (obj.cobj) {
            get_valuables(obj.cobj, state);
        } else if (obj.oartifact) {
            continue;
        } else {
            const type = state.objects?.[obj.otyp];
            if (type?.oc_class === AMULET_CLASS
                && obj.otyp >= FIRST_AMULET
                && obj.otyp <= FIRST_AMULET + values.amulets.length - 1) {
                const entry = values.amulets[obj.otyp - FIRST_AMULET];
                entry.typ = entry.typ || obj.otyp;
                entry.count += obj.quan;
            } else if (type?.oc_class === GEM_CLASS
                       && obj.otyp <= LAST_GLASS_GEM
                       && obj.otyp >= FIRST_REAL_GEM) {
                const index = Math.min(obj.otyp, LAST_REAL_GEM + 1)
                    - FIRST_REAL_GEM;
                const entry = values.gems[index];
                entry.typ = entry.typ || obj.otyp;
                entry.count += obj.quan;
            }
        }
    }
    return values;
}

// C ref: end.c sort_valuables() (798-823).  Insertion sort preserves the
// source's stable ordering for ties.
export function sort_valuables(list, size = list.length) {
    for (let i = 1; i < size; ++i) {
        if (!list[i].count) continue;
        const saved = list[i];
        let j = i;
        for (; j > 0 && list[j - 1].count < saved.count; --j)
            list[j] = list[j - 1];
        list[j] = saved;
    }
    return list;
}

// C ref: end.c artifact_score() (907-956).  The counting call contributes
// points to u.urexp; the display call emits the same description into the
// final text window.  Object contents recurse in source order.
export function artifact_score(list, counting, state, textLines = null) {
    for (let obj = list; obj; obj = obj.nobj) {
        if (obj.oartifact || obj.otyp === BELL_OF_OPENING
            || obj.otyp === SPE_BOOK_OF_THE_DEAD
            || obj.otyp === CANDELABRUM_OF_INVOCATION) {
            const value = arti_cost(obj, state);
            const points = Math.trunc(value * 5 / 2);
            if (counting) {
                state.u.urexp = nowrap_add(state.u.urexp, points);
            } else if (textLines && !disclosureStopprint(state)) {
                discover_object(obj.otyp, true, true, false, state);
                obj.known = obj.dknown = obj.bknown = obj.rknown = 1;
                const name = obj.oartifact
                    ? artiname(obj.oartifact, state)
                    : OBJ_NAME(state.objects[obj.otyp], state);
                textLines.push({
                    text: `${the_unique_obj(obj, state) ? 'The ' : ''}${name}`
                        + ` (worth ${value} ${currency(value, state)}`
                        + ` and ${points} points)`,
                });
            }
        }
        if (obj.cobj)
            artifact_score(obj.cobj, counting, state, textLines);
    }
}

// C ref: end.c really_done() (1130-1593). Covers ordinary death and quit
// finalization through disclosure, score calculation, the final display, and
// the score-file display path. Bones creation and post-score-file persistence
// remain outside this port.
// C ref: windows.c dump_forward_putstr(): really_done() calls it outside
// DUMPLOG for each farewell line; with no dumplog file it is putstr() unless
// done_stopprint, and really_done() pushes the same lines.
async function really_done(how, state) {
    const programState = state.program_state;
    const haveWindows = Boolean(state.iflags?.window_inited);
    programState.gameover = 1;
    programState.something_worth_saving = 0;
    // HANGUPHANDLING sets done_stopprint in C and carries on through the
    // final bookkeeping without trying to read another terminal key.
    if (programState.done_hup)
        discloseStop(state);
    state.iflags.vision_inited = false;

    // Panic has no browser-side signal cleanup, but C still reaches the
    // finalizer.  Its object cleanup and disclosure are deliberately skipped.
    if (!programState.panicking)
        await done_object_cleanup(state);
    // C clears this even when panic skipped done_object_cleanup().
    if (state.iflags)
        state.iflags.perm_invent = false;

    const endtime = getnow(state);
    state.urealtime.finish_time = endtime;
    state.urealtime.realtime += timet_delta(
        endtime, state.urealtime.start_timing,
    );
    state.iflags.at_night = night(state);
    state.iflags.at_midnight = midnight(state);

    if ((state.u.uachieved?.[0] || !state.flags.beginner)) {
        if (state.u.uroleplay?.blind)
            record_achievement(ACH_BLND, state);
        if (state.u.uroleplay?.nudist)
            record_achievement(ACH_NUDE, state);
    }
    if (how === ASCENDED)
        record_achievement(ACH_UWIN, state);

    // C's first-move consolation is an ordinary message and is suppressed by
    // stopprint.  currency() is pure for this amount and preserves the
    // source's double space after "Go.".
    if (state.moves <= 1 && how < PANICKED
        && !disclosureStopprint(state)) {
        await ttyPline(
            `Do not pass Go.  Do not collect 200 ${currency(200, state)}.`,
            state,
        );
    }

    // C ref: end.c:1189. Flush the final death message before asking
    // can_make_bones(). The live map-window arm draws no --More-- marker;
    // display_nhwindow(WIN_MESSAGE, FALSE) at end.c:1246 does.
    if (haveWindows)
        await tty_wait_synch(state);

    // C ref: end.c:1201. QUIT and later reasons skip can_make_bones() and its
    // random draw because only deaths before GENOCIDED can create bones.
    const bonesOk = how < GENOCIDED && can_make_bones(state);
    if (bonesOk && launch_in_progress(state))
        force_launch_placement(state);

    // C ref: end.c:1206-1230. A regular quit has no grave-arise state. If the
    // hero was already below one hit point, C changes it into an ordinary
    // death and records the additional mortality here because done() skipped
    // that work for QUIT.
    if (how === QUIT) {
        state.killer.format = NO_KILLER_PREFIX;
        if (state.u.uhp < 1) {
            how = DIED;
            state.u.umortality++;
            state.killer.name = 'quit while already on Charon\'s boat';
        }
    }
    if (how === ESCAPED || how === PANICKED)
        state.killer.format = NO_KILLER_PREFIX;

    // C keeps a bones/grave reason even when no bones can be made.  These
    // assignments happen before fixup_death and before payment/disclosure.
    if (how === PANICKED)
        state.u.ugrave_arise = NON_PM - 3;
    else if (how === BURNING || how === DISSOLVED)
        state.u.ugrave_arise = NON_PM - 2;
    else if (how === STONING)
        state.u.ugrave_arise = LEAVESTATUE;
    else if (how === TURNED_SLIME
             && !((state.mvitals?.[PM_GREEN_SLIME]?.mvflags ?? 0) & G_GENOD))
        state.u.ugrave_arise = PM_GREEN_SLIME;

    // C ref: end.c:1232 fixup_death().
    fixup_death(how, state);
    // clearlocks() unlinks on-disk level files; the port holds levels in
    // memory and writes no files, so it has no counterpart.
    const silently = disclosureStopprint(state);
    const taken = how === PANICKED
        ? false
        : await paybill(how === ESCAPED ? -1 : (how !== QUIT), silently, state);
    if (how !== PANICKED) {
        await paygd(silently, state);
        await printQueued(clearpriests(state));
    }

    // C end.c really_done() calls display_nhwindow(WIN_MESSAGE, FALSE) at
    // 1247 before disclosure.
    if (haveWindows)
        await displayPendingTtyMessageWindow(state);
    if (how !== PANICKED) {
        await identifyInventoryForDisclosure(state);
    }
    // C: if (strcmp(flags.end_disclose, "none")) disclose(how, taken);
    // The "none" sentinel is a special all-suppress setting.  The option
    // parser above never stores it; the test therefore always passes.
    if (how !== PANICKED)
        await disclose(how, taken, state);

    // C ref: end.c:1285-1290. formatkiller() builds the same death text that
    // the final dump records, and livelog_printf() keeps the LL_DUMP event in
    // the in-memory Chronicle even though the external dump file is absent.
    if (how !== PANICKED) {
        const deathBuf = formatkiller(how, true, state, BUFSZ);
        livelog_printf(LL_DUMP, deathBuf || deaths[how] || '', state);
    }

    // C ref: end.c:1297-1298 keepdogs for ESCAPED/ASCENDED. The call's result
    // is discarded, but its pet transfer and state updates precede cleanup.
    if (how === ESCAPED || how === ASCENDED)
        await keepdogs(true, { state });

    // C ref: end.c:1300-1302. Keep the keeper's inventory transfer after
    // disclosure and before grave and bones creation.
    if (bonesOk && taken) await finish_paybill(state);

    // -- Grave creation (C ref: end.c:1306-1319) --
    let corpse = null;
    if (bonesOk && state.u.ugrave_arise === NON_PM
        && !((state.mvitals?.[state.u.umonnum]?.mvflags ?? 0) & G_NOCORPSE)) {
        // Base corpse on race when not polymorphed, since the original
        // umonnum is based on role and all role monsters are human.
        const mnum = !Upolyd(state.u) ? state.urace.mnum : state.u.umonnum;
        const wasAlreadyGrave = IS_GRAVE(
            state.level.at(state.u.ux, state.u.uy)?.typ ?? 0,
        );

        corpse = mk_named_object(
            CORPSE, mnum, state.u.ux, state.u.uy, state.plname, { state },
        );
        // C: Sprintf(pbuf, "%s, ", plname) then formatkiller(eos(pbuf),
        // sizeof pbuf - Strlen(pbuf), ...).
        const gravePrefix = `${state.plname}, `;
        const graveText = gravePrefix + formatkiller(
            how, true, state, BUFSZ - gravePrefix.length,
        );
        make_grave(state.u.ux, state.u.uy, graveText, { state });
        const loc = state.level.at(state.u.ux, state.u.uy);
        if (loc && IS_GRAVE(loc.typ) && !wasAlreadyGrave) {
            loc.flags = 1; // emptygrave: corpse is on the surface, not buried
        }
    }

    // -- Score calculation (C ref: end.c:1322-1348) --
    {
        const deepest = deepest_lev_reached(state);
        let umoney = money_cnt(state.invent);
        let tmp = state.u.umoney0;
        umoney += hidden_gold(true, state);
        umoney+=stash_gold(state);
        tmp = umoney - tmp; // net gain
        if (tmp < 0) tmp = 0;
        if (how < PANICKED) tmp -= Math.trunc(tmp / 10);
        tmp += 50 * (deepest - 1);
        if (deepest > 20)
            tmp += 1000 * ((deepest > 30) ? 10 : deepest - 20);
        state.u.urexp = nowrap_add(state.u.urexp, tmp);

        // Ascension bonus (only when offering to original deity).
        if (how === ASCENDED
            && state.u.ualign?.type === state.u.ualignbase?.[A_ORIGINAL]) {
            tmp = (state.u.ualignbase?.[A_CURRENT]
                === state.u.ualignbase?.[A_ORIGINAL])
                ? state.u.urexp
                : Math.trunc(state.u.urexp / 2);
            state.u.urexp = nowrap_add(state.u.urexp, tmp);
        }
    }

    // C ref: end.c:1351-1361.  A death that sets ugrave_arise leaves a valid
    // monster number there even when bones are disabled; this feedback is
    // shown before the bones prompt so it cannot reveal whether a corpse was
    // saved.  display_nhwindow(WIN_MESSAGE, FALSE) waits at the message's
    // --More-- here, before savebones() runs, as the call at end.c:1247 does.
    if (ismnum(state.u.ugrave_arise) && !disclosureStopprint(state)) {
        // monst_globals_init() stores permonst records directly in mons;
        // live monsters carry their template in .data, but ugrave_arise is a
        // monster number and indexes this canonical catalog.
        const species = state.mons?.[state.u.ugrave_arise];
        if (species) {
            const feedback = state.u.ugrave_arise === PM_GREEN_SLIME
                ? 'revenant persists'
                : 'body rises from the dead';
            await ttyPline(
                `Your ${feedback} as ${an(pmname(species, Ugender(state)))}...`,
                state,
            );
            await displayPendingTtyMessageWindow(state);
        }
    }

    // C ref: end.c:1326 — compute done_money before savebones drains
    // the inventory. C stores done_money at end.c:1373 but reads the
    // inventory at end.c:1326, before the savebones call at 1363.
    let umoney = money_cnt(state.invent) + hidden_gold(true, state);
    umoney+=stash_gold(state);

    // -- Bones saving (C ref: end.c:1363-1369) --
    if (bonesOk) {
        if (!state.wizard
            || await paranoid_query(
                (state.flags.paranoia_bits & PARANOID_BONES) !== 0,
                'Save bones?',
                state,
            )) {
            await savebones(how, endtime, corpse, state);
        }
        corpse = null;
    }

    // C ref: end.c:1373.
    state.gd ??= {};
    state.gd.done_money = umoney;

    // -- Window cleanup and tombstone (C ref: end.c:1376-1396) --
    //
    // C destroys the inventory, map, status, and message windows, then creates
    // a NHW_TEXT window for the tombstone and farewell text. The port's text
    // window is displayTtyTextWindow.

    // C waits for the pending message and displays WIN_MESSAGE(TRUE) here,
    // after score, disclosure, and bones work.  With no windows, C sets
    // done_stopprint in this same cleanup arm; keeping that timing matters
    // because earlier payment and disclosure code still sees its old value.
    if (haveWindows)
        await tty_wait_synch(state);
    else
        discloseStop(state);

    // C: display_nhwindow(WIN_MESSAGE, TRUE) -- consume the pending message
    // boundary after the synchronous wait, before the tombstone window.
    if (haveWindows) {
        await displayPendingTtyMessageWindow(state);
        // end.c:1385 destroy_nhwindow(WIN_MAP): tty_destroy_nhwindow() ends
        // the map window with term_clear_screen() (wintty.c:2023-2024).
        // Each of the three windows is dismissed first, which leaves
        // BASE_WINDOW's cursor on the terminal's last row
        // (tty_dismiss_nhwindow(), wintty.c:1977).
        term_clear_screen(state);
        tty_curs(state.wintty.BASE_WINDOW, 1, state.nhDisplay.rows - 1, state);
        // end.c:1388 destroy_nhwindow(WIN_MESSAGE): tty_destroy_nhwindow()
        // clears iflags.window_inited for the message window
        // (wintty.c:2021-2022), so a pline() from here on is raw_print()ed
        // (js/tty_message.js vplineRawPrint()).
        state.iflags.window_inited = false;
    }

    // C: if (how < GENOCIDED && flags.tombstone && endwin != WIN_ERR)
    //        outrip(endwin, how, endtime);
    const textLines = [];

    if (how < GENOCIDED && state.flags.tombstone) {
        genl_outrip(textLines, how, endtime, state);
    }

    // C ref: end.c:1402-1415.  This suffix is added after outrip() has
    // captured the tombstone and before the farewell text.  An Astral escape
    // with the wrong deity and an escape carrying a fake amulet have distinct
    // source messages.
    if (state.u.uhave?.amulet) {
        state.killer.name += ' (with the Amulet)';
    } else if (how === ESCAPED) {
        if (Is_astralevel(state.u.uz, state)) {
            state.killer.name += ' (in celestial disgrace)';
        } else if (carrying(FAKE_AMULET_OF_YENDOR, state)) {
            state.killer.name += ' (with a fake Amulet)';
        }
    }

    // C ref: end.c:1418-1424. Farewell text.
    const roleName = (how !== ASCENDED)
        ? ((state.flags.female && state.urole?.name?.f)
            ? state.urole.name.f : state.urole?.name?.m ?? 'Adventurer')
        : (state.flags.female ? 'Demigoddess' : 'Demigod');
    const goodbye = Goodbye(state.urole);
    textLines.push({ text: `${goodbye} ${state.plname} the ${roleName}...` });
    textLines.push({ text: '' });

    if (how === ESCAPED || how === ASCENDED) {
        // C computes valuables and artifact points only after the farewell
        // window has been prepared.  Keep this source order: these helpers
        // can discover objects and therefore are not harmless formatting.
        const values = get_valuables(null, state);
        for (const entry of [...values.gems, ...values.amulets]) {
            entry.count = 0;
            entry.typ = 0;
        }
        get_valuables(state.invent, state);
        each_stash(state, (box) => get_valuables(box, state));
        for (const entry of [...values.gems, ...values.amulets]) {
            if (entry.count) {
                const type = state.objects?.[entry.typ];
                state.u.urexp = nowrap_add(
                    state.u.urexp,
                    entry.count * (type?.oc_cost ?? 0),
                );
            }
        }
        artifact_score(state.invent, true, state);
        each_stash(state, (box) => artifact_score(box, true, state));

        // C marks the origin cell visible before mon_nam() names pets.
        if (state.viz_array?.[0])
            state.viz_array[0][0] |= IN_SIGHT;
        const pets = [];
        for (let mon = state.gm?.mydogs ?? null; mon; mon = mon.nmon) {
            pets.push(mon_nam(mon, state));
            if (mon.mtame)
                state.u.urexp = nowrap_add(state.u.urexp, mon.mhp);
        }
        if (state.schroedingers_cat) {
            const cat = state.mons?.[PM_HOUSECAT];
            // end.c:1464. adj_lev() reaches level_difficulty(), whose
            // builds_up() report prints before d(m_lev, 8).
            const catLevel = cat
                ? await finish_steps(adj_lev_steps(cat, state),
                    impossible_printer(state))
                : 1;
            state.u.urexp = nowrap_add(state.u.urexp, d(catLevel, 8));
            pets.push("Schroedinger's cat");
        }
        if (pets.length) {
            textLines.push({ text: `You and ${pets.join(' and ')}` });
        }
        textLines.push({
            text: `${pets.length ? '' : 'You '}`
                + `${how === ASCENDED ? 'went to your reward' : 'escaped from the dungeon'}`
                + ` with ${state.u.urexp} point${plur(state.u.urexp)},`,
        });
        artifact_score(state.invent, false, state, textLines);
        each_stash(state, (box) => artifact_score(box, false, state, textLines));
        for (const list of [values.gems, values.amulets]) {
            sort_valuables(list);
            for (const entry of list) {
                if (disclosureStopprint(state)) break;
                if (!entry.count) continue;
                const type = state.objects?.[entry.typ];
                if (!type) continue;
                const value = entry.count * (type.oc_cost ?? 0);
                let name;
                if (type.oc_class !== GEM_CLASS || entry.typ <= LAST_REAL_GEM) {
                    const object = mksobj(entry.typ, false, false, { state });
                    discover_object(object.otyp, true, true, false, state);
                    object.dknown = object.known = object.bknown = object.rknown = 1;
                    object.quan = entry.count;
                    name = xnameFresh(object, state);
                    obfree(object, null, { state });
                } else {
                    name = `worthless piece${entry.count === 1 ? '' : 's'} of colored glass`;
                }
                const valueText = type.oc_class !== GEM_CLASS
                    || entry.typ <= LAST_REAL_GEM
                    ? ` (worth ${value} ${currency(2, state)}),`
                    : ',';
                textLines.push({
                    text: `${String(entry.count).padStart(8, ' ')} ${name}${valueText}`,
                });
            }
        }
    }

    // C ref: end.c:1521-1542. Death summary for non-escaped, non-ascended.
    if (how !== ESCAPED && how !== ASCENDED) {
        const uz = state.u.uz;
        let pbuf;
        if (uz.dnum === 0 && uz.dlevel <= 0) {
            pbuf = `You ${uz.dlevel < 0 ? 'passed away' : ends[how]}`
                + ' beyond the confines of the dungeon';
        } else {
            // phase2/extensions/API.md, "Branch name in game text".
            let where = (uz.dnum === state.sokoban_dnum ? dungeon_display_name(uz.dnum, state)
                :dungeon_at(uz.dnum,state)?.dname)
                ?? 'The Dungeons of Doom';
            if (Is_astralevel(uz, state)) where = 'The Astral Plane';
            pbuf = `You ${ends[how]} in ${where}`;
            if (!In_endgame(uz, state) && !single_level_branch(uz, state)) {
                const dlevel = In_quest(uz, state)
                    ? dunlev(uz) : depth(uz, state);
                pbuf += ` on dungeon level ${dlevel}`;
            }
        }
        pbuf += ` with ${state.u.urexp} point${plur(state.u.urexp)},`;
        textLines.push({ text: pbuf });
    }

    // C ref: end.c:1544-1551. Gold, moves, level, hit points.
    textLines.push({
        text: `and ${umoney} piece${plur(umoney)} of gold, `
            + `after ${state.moves} move${plur(state.moves)}.`,
    });
    textLines.push({
        text: `You were level ${state.u.ulevel} with a maximum of `
            + `${state.u.uhpmax} hit point${plur(state.u.uhpmax)} `
            + `when you ${ends[how]}.`,
    });
    textLines.push({ text: '' });

    // C ref: end.c:1552-1555 display_nhwindow(endwin, TRUE).  HANGUP and
    // the wizard's "q" core-dump answer set stopprint, which suppresses this
    // window while still allowing the later raw-print tail.
    if (!disclosureStopprint(state))
        await displayTtyTextWindow(state, textLines);

    // C ref: end.c:1579-1583 exit_nhwindows + topten. Without toptenwin
    // the windows close before topten() raw-prints. exit_nhwindows() clears
    // the screen and, when an earlier raw print has already put the recorder
    // in raw mode, ends that raw line; otherwise topten's first
    // tty_raw_print() enters raw mode at the top left. With toptenwin they
    // close after topten() has shown its window.
    let windowsUp = haveWindows;
    if (windowsUp && !state.iflags?.toptenwin) {
        tty_exit_nhwindows(null, state);
        windowsUp = false;
    }
    await toptenDisplay(how, endtime, state);
    if (windowsUp) tty_exit_nhwindows(null, state);

    // C ref: end.c:1589-1591.  raw_print() is deliberately after topten;
    // use the canonical TTY owner so these two newline records are visible
    // to the recorder and do not consume a gameplay RNG draw.
    if (disclosureStopprint(state)) {
        tty_raw_print(state, '');
        tty_raw_print(state, '');
    }

    // C ref: end.c:1589 nh_terminate(EXIT_SUCCESS), which does not return.
    await nh_terminate(state);
}

// C ref: end.c nh_terminate() (1672-1702) with recorder patch 006, which
// makes the final input-boundary capture right after in_moveloop = 0. C exits
// the process; the port cannot, because the judge's runSegment() must return.
// So this marks the segment terminated in js/rng.js, takes the final capture,
// releases what freedynamicdata() releases that the port models, settles the
// segment's termination notice, and then suspends its caller on a promise
// that never settles: no caller resumes, and no catch or finally on the way
// up runs, as in C. NethackGame.start() and moveloop_core() race their bodies
// against the notice and return once it settles.
//
// l_nhcore_call(NHCORE_GAME_EXIT), dlb_cleanup() and l_nhcore_done() follow
// the capture in C and change nothing the next segment reads; they are not
// called. Setting gameover after the capture stands in for the process
// exiting; playSegment() reads it as its stop signal.
export async function nh_terminate(state = game) {
    if (isTerminated()) {
        // A second call can come only from a chain some caller discarded,
        // which kept running after the first. It takes no second capture.
        recordTerminationViolation('nh_terminate',
            'nh_terminate() called after the segment terminated');
        await neverSettles();
    }
    state.program_state ??= {};
    state.program_state.in_moveloop = 0;
    markTerminated();
    if (state._preNhgetchHook)
        await state._preNhgetchHook();
    // save.c freedynamicdata() reaches botl.c status_finish(); panic skips it.
    if (!state.program_state.panicking)
        status_finish(state);
    state.program_state.exiting = 1;
    state.program_state.gameover = true;
    settleTerminationNotice();
    await neverSettles();
}

// C ref: rip.c genl_outrip() (86-163). Builds the tombstone as text lines
// and pushes them into the lines array for the NHW_TEXT window. The
// tombstone has a fixed ASCII-art frame with the hero's name, gold, death
// description, and year centered on specific lines.
const rip_txt = [
    '                       ----------',
    '                      /          \\',
    '                     /    REST    \\',
    '                    /      IN      \\',
    '                   /     PEACE      \\',
    '                  /                  \\',
    '                  |                  |', // NAME_LINE  6
    '                  |                  |', // GOLD_LINE  7
    '                  |                  |', // DEATH_LINE 8
    '                  |                  |', // 9
    '                  |                  |', // 10
    '                  |                  |', // 11
    '                  |       1001       |', // YEAR_LINE 12
    '                 *|     *  *  *      | *',
    '        _________)/\\\\_//(\\/(/\\)/\\//\\/|_)_______',
];
const STONE_LINE_CENT = 28;
const STONE_LINE_LEN = 16;
const NAME_LINE = 6;
const GOLD_LINE = 7;
const DEATH_LINE = 8;
const YEAR_LINE = 12;

function center(lines, line, text) {
    const row = [...lines[line]];
    const start = STONE_LINE_CENT - ((text.length + 1) >> 1);
    for (let i = 0; i < text.length; i++) {
        row[start + i] = text[i];
    }
    lines[line] = row.join('');
}

function genl_outrip(textLines, how, when, state) {
    const dp = rip_txt.map((line) => line);

    // Put name on stone
    const name = (state.plname ?? '').substring(0, STONE_LINE_LEN);
    center(dp, NAME_LINE, name);

    // Put gold on stone
    let cash = Math.max(state.gd?.done_money ?? 0, 0);
    if (cash > 999999999) cash = 999999999;
    center(dp, GOLD_LINE, `${cash} Au`);

    // Put death description on stone
    const deathBuf = formatkiller(how, false, state, BUFSZ);
    let dpx = deathBuf;
    for (let line = DEATH_LINE; line < YEAR_LINE; line++) {
        let i0 = dpx.length;
        if (i0 > STONE_LINE_LEN) {
            for (let i = STONE_LINE_LEN; i > 0 && i0 > STONE_LINE_LEN; i--) {
                if (dpx[i] === ' ') i0 = i;
            }
            if (i0 > STONE_LINE_LEN) i0 = STONE_LINE_LEN;
        }
        const chunk = dpx.substring(0, i0);
        center(dp, line, chunk);
        if (dpx[i0] !== ' ') {
            dpx = dpx.substring(i0);
        } else {
            dpx = dpx.substring(i0 + 1);
        }
    }

    // Put year on stone
    const year = Math.trunc((yyyymmdd(state, when) / 10000) % 10000);
    center(dp, YEAR_LINE, String(year).padStart(4, ' '));

    // Add to output: blank line, tombstone lines, two trailing blanks.
    textLines.push({ text: '' });
    for (const line of dp) {
        textLines.push({ text: line });
    }
    textLines.push({ text: '' });
    textLines.push({ text: '' });
}

// C ref: end.c find_delayed_killer() (1726-1735). Walk the delayed-killer
// chain hanging off svk.killer for the entry with the given id. The port
// keeps that chain, when it has one, as state.killer.next, and returns null
// where C returns a null pointer.
export function find_delayed_killer(id, state = game) {
    let k;
    for (k = state.killer?.next ?? null; k; k = k.next ?? null) {
        if (k.id === id)
            break;
    }
    return k;
}

// C ref: end.c delayed_killer() (1707-1723). The shared state.killer object
// is the C svk.killer head; its next link owns delayed records. Reuse a record
// with the same property id, prepend a new one otherwise, and clear the
// immediate death name as C does before the delayed effect can expire.
export function delayed_killer(id, format, killername, state = game) {
    state.killer ??= { name: '', format: KILLED_BY_AN };
    let killer = find_delayed_killer(id, state);
    if (!killer) {
        killer = {
            id,
            next: state.killer.next ?? null,
        };
        state.killer.next = killer;
    }
    killer.format = format;
    killer.name = killername ?? '';
    state.killer.name = '';
}

// C ref: end.c dealloc_killer() (1738-1762). Unlink the supplied record from
// the delayed list; the C caller passes a pointer returned by
// find_delayed_killer(), so a non-null record is present in this chain.
export function dealloc_killer(killer, state = game) {
    if (!killer || !state.killer) return;
    let previous = state.killer;
    let current = previous.next ?? null;
    while (current && current !== killer) {
        previous = current;
        current = current.next ?? null;
    }
    if (!current) {
        // C: impossible("dealloc_killer (#%d) not on list", kptr->id);
        sync_impossible(`dealloc_killer (#${killer.id}) not on list`, state);
    } else {
        previous.next = current.next ?? null;
    }
}

// C ref: end.c save_killers() (1759-1775). savegamestate() (save.c:293)
// writes svk.killer and then each delayed-killer record linked from it, in
// chain order. The snapshot keeps them as an array, head first; the release
// half of the C function only frees the chain, which the port leaves to the
// garbage collector.
export function save_killers(state = game) {
    // svk.killer always exists in C; a port state that has not named a
    // killer yet holds its zero value.
    const head = state.killer ?? { id: 0, format: KILLED_BY_AN, name: '' };
    const saved = [];
    for (let kptr = head; kptr; kptr = kptr.next ?? null) {
        saved.push({
            id: kptr.id ?? 0,
            format: kptr.format ?? KILLED_BY_AN,
            name: kptr.name ?? '',
        });
    }
    return saved;
}

// C ref: end.c restore_killers() (1778-1789). restgamestate()
// (restore.c:653) reads svk.killer over the head and allocates a record for
// each link the saved chain had, so the delayed killers come back in order.
// With no saved head, svk.killer keeps its zero value.
export function restore_killers(saved, state = game) {
    const records = saved ?? [];
    const head = records[0] ?? { id: 0, format: KILLED_BY_AN, name: '' };
    state.killer = { ...head, next: null };
    let prev = state.killer;
    for (let i = 1; i < records.length; i++) {
        prev.next = { ...records[i], next: null };
        prev = prev.next;
    }
}

// C ref: end.c container_contents() (1594-1670). Iterates `list` via nobj,
// creating a NHW_MENU text window listing the contents of each container or
// statue found. When `all_containers` is TRUE, iterates the full list and
// recurses into nested containers; when FALSE, processes only the first
// matching item. When `identified` is TRUE, calls discover_object and sets
// knowledge flags on each contained object.
export async function container_contents(
    list, identified, all_containers, reportempty, state = game,
) {
    for (let box = list; box; box = box.nobj) {
        if (isContainer(box) || box.otyp === STATUE) {
            if (!box.cknown || (identified && !box.lknown)) {
                box.cknown = 1;
                if (identified) box.lknown = 1;
                update_inventory({ state });
            }
            if (box.otyp === BAG_OF_TRICKS) {
                continue;
            }

            if (box.cobj) {
                // SchroedingersBox: ordinary containers have spe !== 1 or
                // are not LARGE_BOX, so this is always false for reachable
                // cases.
                const cat = (box.otyp === LARGE_BOX && box.spe === 1);

                const header = `Contents of ${the(xnameFresh(box, state), state)}:`;
                const lines = [header, ''];

                if (box.cobj && !cat) {
                    const sortflags = (((state.flags?.sortloot === 'l'
                        || state.flags?.sortloot === 'f')
                        ? SORTLOOT_LOOT : 0)
                        | (state.flags?.sortpack ? SORTLOOT_PACK : 0));
                    const sorted = sortloot(box.cobj, sortflags, false, null, state);
                    for (const entry of sorted) {
                        if (identified) {
                            discover_object(entry.obj.otyp, true, true, false, state);
                            entry.obj.dknown = 1;
                            entry.obj.known = entry.obj.bknown = entry.obj.rknown = 1;
                            if (isContainer(entry.obj) || entry.obj.otyp === STATUE) {
                                entry.obj.cknown = entry.obj.lknown = 1;
                            }
                        }
                        lines.push(`  ${doname_with_price(entry.obj, state)}`);
                    }
                } else if (cat) {
                    lines.push("  Schroedinger's cat!");
                }

                await displayTtyMenuTextWindow(state, lines);
                if (all_containers) {
                    await container_contents(box.cobj, identified, true,
                        reportempty, state);
                }
            } else if (reportempty) {
                await ttyPline(
                    `${upstart(thesimpleoname(box, state))} is empty.`,
                    state,
                );
                // C: display_nhwindow(WIN_MESSAGE, FALSE) waits at the
                // message's --More--.
                await displayPendingTtyMessageWindow(state);
            }
        }
        if (!all_containers) break;
    }
}
