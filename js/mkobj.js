// Object allocation, initialization, and weight.
// C refs: include/obj.h, src/mkobj.c mkobj(), mksobj(), mkbox_cnts(),
// init_dummyobj(), and weight().

import {
    ARTICLE_A,
    A_NONE,
    BURIED_TOO,
    CONTAINED_TOO,
    CORPSTAT_FEMALE,
    CORPSTAT_MALE,
    CORPSTAT_NEUTER,
    COST_DEGRD,
    COST_SINGLEOBJ,
    COST_UNBLSS,
    COST_UNCURS,
    COLNO,
    DB_ICE,
    DB_UNDER,
    EXACT_NAME,
    DRAWBRIDGE_UP,
    FIG_TRANSFORM,
    FIRE_RES,
    G_GONE,
    HATCH_EGG,
    I_SPECIAL,
    ICE,
    FM_FMON,
    LARGEST_INT,
    LOST_NONE,
    LS_OBJECT,
    MAX_OIL_IN_FLASK,
    MIGR_TO_SPECIES,
    NOBJ_STATES,
    NON_PM,
    OBJ_BURIED,
    OBJ_CONTAINED,
    OBJ_DELETED,
    OBJ_FLOOR,
    OBJ_FREE,
    OBJ_INVENT,
    OBJ_LUAFREE,
    OBJ_MIGRATING,
    OBJ_MINVENT,
    OBJ_ONBILL,
    PLNMSG_OBJ_GLOWS,
    P_AXE,
    P_BOOMERANG,
    P_BOW,
    P_CROSSBOW,
    P_DAGGER,
    P_DART,
    P_NONE,
    P_PICK_AXE,
    P_SABER,
    P_SHORT_SWORD,
    P_SHURIKEN,
    P_SLING,
    P_SPEAR,
    RANDOM_TIN,
    REVIVE_MON,
    ROT_CORPSE,
    ROWNO,
    SHRINK_GLOB,
    SHOPBASE,
    SPINACH_TIN,
    TIMER_OBJECT,
    W_AMUL,
    W_ARM,
    W_ARMC,
    W_ARMF,
    W_ARMG,
    W_ARMH,
    W_ARMOR,
    W_ARMS,
    W_ARMU,
    W_BALL,
    W_CHAIN,
    W_QUIVER,
    W_RING,
    W_RINGL,
    W_RINGR,
    W_SADDLE,
    W_SWAPWEP,
    W_TOOL,
    W_WEAPONS,
    W_WEP,
} from './const.js';
import {
    is_pool,
    is_ice,
    is_pool_or_lava,
} from './dbridge.js';
import { isok } from './cmd_isok.js';
// corpstat.js imports from this file; both sides use the other's exports only
// inside function bodies, so the cycle resolves.
import { get_mtraits } from './corpstat.js';
import { Mgender, mon_pmname, noveltitle, pmname, x_monnam } from './do_name.js';
import { depth, level_difficulty } from './dungeon.js';
// shrink_glob() and shrinking_glob_gone() use stop_occupation(). allmain.js
// imports from this file; both sides use the other's exports only inside
// function bodies.
import { stop_occupation } from './allmain.js';
import { eaten_stat, eating_glob, set_tin_variety } from './eat.js';
// makesingular() is used by sanity_check_worn() for class name formatting.
// fruit.js imports nothing from this file; the edge is acyclic.
import { makeplural, makesingular } from './fruit.js';
import { game } from './gstate.js';
// near_capacity() compares encumbrance with go.oldcap for shrink_glob().
// hack.js imports from this file; both sides use the other's exports only
// inside function bodies.
import { near_capacity } from './hack.js';
import { strstri, strsubst, truncateByteString } from './hacklib.js';
import {
    add_to_container, container_weight, mergable, merged,
    nxtobj, obfree, obj_extract_self,
    sobj_at as inventory_sobj_at, update_inventory,
    useupall,
} from './invent.js';
import {
    confers_luck,
    makeArtifact as mkArtifactAdapter,
    nartifact_exist,
    permapoisoned,
} from './artifact.js';
// mkobj.c:curse() calls spell.c:book_cursed(). spell.js imports object helpers
// from this module, so use this binding only inside curse(), after init.
import { book_cursed } from './spell.js';
// attrib.js imports objectType from this file; both sides use the other's
// exports only inside function bodies.
import { set_moreluck } from './attrib.js';
import {
    arti_light_radius,
    del_light_source,
    find_mid,
    obj_adjust_light_radius,
    get_obj_location,
    obj_sheds_light,
    obj_split_light_source,
} from './light.js';
// curse() needs the same hero equipment predicates and takeoff reset used by
// wielding and armor removal. These modules already form function-body-only
// cycles with mkobj.js.
import { reset_remarm } from './do_wear.js';
import { bimanual } from './worn.js';
import { rndmonnum } from './makemon.js';
import {
    can_be_hatched,
    dead_species,
    humanoid,
    is_female,
    is_male,
    is_neuter,
    mhis,
    monsndx,
    noncorporeal,
    undead_to_corpse,
} from './mondata.js';
// copy_oextra() below reads copy_mextra(), as mkobj.c:438 does. js/mon.js
// already imports this file, and both sides use the other's exports only
// inside function bodies, so this direct edge resolves the same way the
// js/mondata.js edge onto js/dungeon.js does.
import { copy_mextra, dealloc_mextra, maybe_unhide_at } from './mon.js';
// newomonst() allocates a blank monster on the oextra; newMonster() is the
// port of C's newmonst() / cg.zeromonst. monst.js does not import this file.
import { newMonster } from './monst.js';
// pudding_merge_message() composes You_hear/You_see message strings from
// pline.c helpers ported in monmove.js. monmove.js imports from this file;
// both sides use the other's exports only inside function bodies.
import { youHear } from './monmove.js';
// shrink_glob() and maybe_adjust_light() use naming functions from objnam.js.
// objnam.js imports from this file; both sides use the other's exports only
// inside function bodies.
// Naming functions in objnam.js are used only inside object helper bodies, so
// the function-body-only module cycle is safe after initialization.
import {
    Yname2, donameFresh, erosion_matters, obj_typename, otense, safe_typename,
    simpleonames,
} from './objnam.js';
import {
    coreRandom,
    coreRandomFor,
    rn2 as coreRn2,
} from './rng.js';
import {
    attach_egg_hatch_timeout,
    attach_fig_transform_timeout,
    obj_split_timers,
    obj_stop_timers,
    start_timer,
    start_corpse_timeout,
    start_glob_timeout,
    stop_timer,
} from './timeout.js';

// is_pool and is_pool_or_lava are imported for the boulder sanity check in
// obj_sanity_check(). trap.js imports from this file; both sides use the
// other's exports only inside function bodies.

// ttyPline is used by object diagnostics and naming paths.
import {
    printQueued,
    ttyPline,
} from './tty_message.js';
// add_to_migration() calls maybe_reset_pick() for containers. lock.js imports
// from this file; both sides use the other's exports only inside function
// bodies.
import { maybe_reset_pick } from './lock.js';
// mkobj.c shop_obj_sanity() calls these shk.c ownership predicates. The
// modules already form a runtime cycle through invent.js; all of these reads
// occur inside functions, after both modules have initialized.
import {
    addtobill,
    alter_cost,
    billable,
    costly_adjacent,
    costly_spot,
    find_objowner,
    globby_bill_fixup,
    onshopbill,
    shop_keeper,
    splitbill,
    subfrombill,
    stolen_value,
    unpaid_cost,
} from './shk.js';
import { in_rooms } from './rooms.js';
import {
    impossible, impossible_printer, verbalize, youSee,
} from './pline.js';
import { fmt_ptr } from './alloc.js';
import { panic } from './end.js';
import { ImpossibleCall, finish_steps } from './source_steps.js';
import { set_voice } from './sounds.js';
// encumber_msg() compares the old and new encumbrance after glob weight
// changes. pickup.js imports from this file; both sides use the other's
// exports only inside function bodies.
import { encumber_msg } from './pickup.js';
// shrinking_glob_gone() calls remove_worn_item() for wielded globs in
// inventory. steal.js imports from this file; both sides use the other's
// exports only inside function bodies.
import { remove_worn_item } from './steal.js';
import { block_point, cansee, recalc_block_point } from './vision.js';
// monster_object.js imports this file; both sides use the other's exports
// only inside function bodies.
import { monsterObject } from './monster_object.js';
// shrinking_glob_gone() needs setmnotwielded() for the OBJ_MINVENT path.
// weapon.js imports from this file; both sides use the other's exports only
// inside function bodies.
import { setmnotwielded } from './weapon.js';
import {
    S_altar,
    S_brdnstair,
    S_brupstair,
    S_dnstair,
    S_sink,
    S_throne,
    S_trwall,
    S_upstair,
    S_vwall,
} from './symbols.js';
import {
    AMULET_CLASS,
    AMULET_OF_CHANGE,
    AMULET_OF_RESTFUL_SLEEP,
    AMULET_OF_STRANGULATION,
    AMULET_OF_YENDOR,
    ARMOR_CLASS,
    ARM_BOOTS,
    ARM_CLOAK,
    ARM_GLOVES,
    ARM_HELM,
    APPLE,
    ARM_SHIELD,
    ARM_SHIRT,
    ARM_SUIT,
    BAG_OF_HOLDING,
    BAG_OF_TRICKS,
    BALL_CLASS,
    BANANA,
    BELL_OF_OPENING,
    BLINDFOLD,
    BOULDER,
    BRASS_LANTERN,
    CANDELABRUM_OF_INVOCATION,
    CANDY_BAR,
    CAN_OF_GREASE,
    CHAIN_CLASS,
    CHEST,
    COIN_CLASS,
    CORPSE,
    CRYSKNIFE,
    DILITHIUM_CRYSTAL,
    CRYSTAL_BALL,
    COPPER,
    DRAGON_HIDE,
    DRUM_OF_EARTHQUAKE,
    EGG,
    EUCALYPTUS_LEAF,
    ELVEN_SHIELD,
    EXPENSIVE_CAMERA,
    FIGURINE,
    FIRE_HORN,
    FOOD_CLASS,
    FLINT,
    FROST_HORN,
    FUMBLE_BOOTS,
    GAUNTLETS_OF_FUMBLING,
    GEMSTONE,
    GEM_CLASS,
    GLOB_OF_BLACK_PUDDING,
    GLOB_OF_BROWN_PUDDING,
    GLOB_OF_GRAY_OOZE,
    GLOB_OF_GREEN_SLIME,
    GLASS,
    GOLD_PIECE,
    GRAY_DRAGON_SCALE_MAIL,
    GRAY_DRAGON_SCALES,
    HEAVY_IRON_BALL,
    HELM_OF_OPPOSITE_ALIGNMENT,
    HORN_OF_PLENTY,
    ICE_BOX,
    IRON,
    KELP_FROND,
    LARGE_BOX,
    LEASH,
    LEATHER,
    LENSES,
    LEVITATION_BOOTS,
    LIQUID,
    LOADSTONE,
    LUCKSTONE,
    MAGIC_FLUTE,
    MAGIC_HARP,
    MAGIC_LAMP,
    MAGIC_MARKER,
    MEAT_RING,
    MINERAL,
    MITHRIL,
    OBJ_NAME,
    OILSKIN_SACK,
    OIL_LAMP,
    NODIR,
    ORANGE,
    ORCISH_SHIELD,
    PEAR,
    PLASTIC,
    POTION_CLASS,
    POT_OIL,
    POT_WATER,
    RANDOM_CLASS,
    RING_CLASS,
    RIN_AGGRAVATE_MONSTER,
    RIN_HUNGER,
    RIN_POLYMORPH,
    RIN_TELEPORTATION,
    ROCK,
    ROCK_CLASS,
    RUBBER_HOSE,
    SACK,
    SADDLE,
    SCROLL_CLASS,
    SCR_MAIL,
    SHIELD_OF_REFLECTION,
    SLIME_MOLD,
    SPE_BLANK_PAPER,
    SPE_NOVEL,
    SPBOOK_CLASS,
    SPLINT_MAIL,
    STATUE,
    TALLOW_CANDLE,
    TIN,
    TINNING_KIT,
    TOOL_CLASS,
    TOUCHSTONE,
    TOWEL,
    VENOM_CLASS,
    WAN_CANCELLATION,
    WAN_FIRE,
    WAN_LIGHT,
    WAN_LIGHTNING,
    WAN_STASIS,
    WAN_WISHING,
    WAND_CLASS,
    WAX_CANDLE,
    WEAPON_CLASS,
    WOOD,
    WORM_TOOTH,
    UNICORN_HORN,
    YELLOW_DRAGON_SCALE_MAIL,
    YELLOW_DRAGON_SCALES,
} from './objects.js';
import {
    G_NOCORPSE,
    MZ_HUGE,
    MZ_SMALL,
    PM_GRAY_DRAGON,
    PM_GRAY_OOZE,
    PM_HUMAN,
    PM_MARILITH,
    PM_WINGED_GARGOYLE,
    S_CENTAUR,
} from './monsters.js';
import {
    Blind,
    Hallucination,
} from './youprop.js';
import { dungeon_at } from './dungeon_table.js';
import { sync_impossible } from './source_steps.js';
import { emitGlyphUpdateNotices } from './startup_a11y.js';
import { isRogueLevel } from './makemon_create.js';

export const SPBOOK_NO_NOVEL = -SPBOOK_CLASS;

const MKOBJ_PROBS = Object.freeze([
    [10, WEAPON_CLASS],
    [11, ARMOR_CLASS],
    [20, FOOD_CLASS],
    [8, TOOL_CLASS],
    [7, GEM_CLASS],
    [16, POTION_CLASS],
    [16, SCROLL_CLASS],
    [4, SPBOOK_CLASS],
    [4, WAND_CLASS],
    [3, RING_CLASS],
    [1, AMULET_CLASS],
]);

const ROGUE_PROBS = Object.freeze([
    [12, WEAPON_CLASS],
    [12, ARMOR_CLASS],
    [22, FOOD_CLASS],
    [22, POTION_CLASS],
    [22, SCROLL_CLASS],
    [5, WAND_CLASS],
    [5, RING_CLASS],
]);

const HELL_PROBS = Object.freeze([
    [20, WEAPON_CLASS],
    [20, ARMOR_CLASS],
    [16, FOOD_CLASS],
    [12, TOOL_CLASS],
    [10, GEM_CLASS],
    [1, POTION_CLASS],
    [1, SCROLL_CLASS],
    [8, WAND_CLASS],
    [8, RING_CLASS],
    [4, AMULET_CLASS],
]);

const DKNOWN_CLASSES = new Set([
    WAND_CLASS,
    RING_CLASS,
    POTION_CLASS,
    SCROLL_CLASS,
    GEM_CLASS,
    SPBOOK_CLASS,
    WEAPON_CLASS,
    TOOL_CLASS,
    VENOM_CLASS,
]);

export class UnsupportedObjectOperationError extends Error {
    constructor(operation, obj) {
        const type = obj && Number.isInteger(obj.otyp) ? ` for otyp ${obj.otyp}` : '';
        super(`${operation} is not available${type}`);
        this.name = 'UnsupportedObjectOperationError';
        this.operation = operation;
        this.otyp = obj?.otyp;
    }
}

// ObjectEnv hook contract. Predicates, lookups, and calculations must be pure;
// mutators run at the corresponding upstream call boundary. Missing hooks are
// fatal integration errors, not recoverable generation outcomes (earlier
// source-ordered RNG and id changes are intentionally retained).
//
//   eatenStat(weight, obj, env) -> adjusted weight (default eat.c eaten_stat)
//   artifactCount(env) -> existing artifact count (default nartifact_exist)
//   makeArtifact(obj, { alignment, maxGiftValue, adjustSpe, env }) -> obj
//     (default artifact.c mk_artifact())
//   monsterObject(obj, 'initialize' | 'finalize', env) for the residual
//     STATUE and FIGURINE branches (default monster_object.js monsterObject())
//   isPermanentlyPoisoned(obj, env) -> boolean (default permapoisoned())
//   stopObjectTimers(obj, env) -> must clear obj.timed and its timer queue
//     (default timeout.c obj_stop_timers())
//   deleteObjectLightSource(obj, env) -> removes the remaining light source
//     (default light.c del_light_source())

// Each alias reads and writes `this[source]`, so every object can share one
// descriptor. A fresh getter and setter per object would give each object its
// own V8 hidden class, and every copy of an object would take a slow path.
const OBJ_ALIAS_DESCRIPTORS = Object.fromEntries(Object.entries({
    on_ice: 'recharged',
    orotten: 'oeroded',
    odiluted: 'oeroded',
    norevive: 'oeroded2',
    degraded_horn: 'obroken',
    opoisoned: 'otrapped',
    spestudied: 'usecount',
    wishedfor: 'usecount',
    leashmon: 'corpsenm',
    fromsink: 'corpsenm',
    novelidx: 'corpsenm',
    migr_species: 'corpsenm',
    next_boulder: 'corpsenm',
    nexthere: 'v',
    ocontainer: 'v',
    ocarry: 'v',
}).map(([alias, source]) => [alias, {
    configurable: true,
    enumerable: false,
    get() { return this[source]; },
    set(value) { this[source] = value; },
}]));

// Installed by newObject() on every new object, and by restore.c restobj()'s
// port on every object read back from a save snapshot, which keeps the
// backing fields but not these non-enumerable accessors.
export function defineObjAliases(obj) {
    return Object.defineProperties(obj, OBJ_ALIAS_DESCRIPTORS);
}

// C ref: decl.c cg.zeroobj and include/obj.h struct obj. The three location
// names alias `v`, just as nexthere, ocontainer, and ocarry alias C's union.
// Source bitfield aliases such as `opoisoned` share backing fields too.
export function newObject(overrides = {}) {
    const obj = defineObjAliases({
        nobj: null,
        v: null,
        cobj: null,
        o_id: 0,
        ox: 0,
        oy: 0,
        otyp: 0,
        owt: 0,
        quan: 0,
        spe: 0,
        oclass: 0,
        invlet: '',
        oartifact: 0,
        where: OBJ_FREE,
        timed: 0,
        cursed: false,
        blessed: false,
        unpaid: false,
        no_charge: false,
        recharged: 0,
        lamplit: false,
        known: false,
        dknown: false,
        bknown: false,
        rknown: false,
        cknown: false,
        lknown: false,
        tknown: false,
        nomerge: false,
        oeroded: 0,
        oeroded2: 0,
        oerodeproof: false,
        olocked: false,
        obroken: false,
        otrapped: false,
        globby: false,
        greased: false,
        in_use: false,
        bypass: false,
        pickup_prev: false,
        ghostly: false,
        how_lost: LOST_NONE,
        named_how: false,
        corpsenm: 0,
        usecount: 0,
        oeaten: 0,
        age: 0,
        owornmask: 0,
        lua_ref_cnt: 0,
        omigr_from_dnum: 0,
        omigr_from_dlevel: 0,
        oextra: null,
    });
    Object.assign(obj, overrides);
    return obj;
}

// C ref: decl.c hands_obj, `struct obj hands_obj = DUMMY;`. getobj() returns
// its address when the player deliberately selects hands/self; callers
// compare that identity. Its fields are C's zeros, and C code that reads them
// anyway sees those values: eat.c edibility_prompts() names the iron-bars
// sentinel floorfood() returns, which reaches objnam.c xname_flags()'s
// impossible() for class 0. xname_flags() can also set its dknown or bknown,
// as C does, so it is not frozen. js/invent.js re-exports it beside getobj().
export const hands_obj = newObject();

// C ref: mkobj.c init_dummyobj() (3346-3371), which fills in just enough of an
// object for the obj.h predicates that take an object pointer. Its one ported
// caller is apply.c use_stethoscope()'s M_AP_OBJECT arm, which needs to know
// what a mimic's disguise is called and whether that name takes a plural verb.
//
// C's caller owns the storage -- `struct obj dummyobj` on the stack, passed by
// address -- and this function zeroes it from cg.zeroobj. The port keeps the
// parameter so the call reads the same, and the caller passes newObject(),
// which is the port's cg.zeroobj and carries the union aliases that
// `leashmon` and `next_boulder` below write through.
export function init_dummyobj(obj, otyp, oquan, state = game) {
    if (obj) {
        Object.assign(obj, newObject()); /* *obj = cg.zeroobj */
        obj.otyp = otyp;
        const ocl = objectType(otyp, state);
        obj.oclass = ocl.oc_class;
        /* obj.dknown = 0; */
        /* suppress known except for amulets (needed for fakes & real AoY) */
        obj.known = (obj.oclass === AMULET_CLASS)
            ? obj.known
            /* default is "on" for types which don't use it */
            : !ocl.oc_uses_known;
        obj.quan = oquan || 1;
        obj.corpsenm = NON_PM; /* suppress statue and figurine details */
        if (obj.otyp === LEASH)
            obj.leashmon = 0; /* overloads corpsenm, avoid NON_PM */
        if (obj.otyp === BOULDER)
            obj.next_boulder = 0; /* overloads corpsenm, avoid NON_PM */
        /* but suppressing fruit details leads to "bad fruit #0" */
        if (obj.otyp === SLIME_MOLD)
            obj.spe = state.context.current_fruit;
    }
    return obj;
}

function objectCatalog(state) {
    if (!Array.isArray(state?.objects))
        throw new Error('object catalog requires objects_globals_init()');
    return state.objects;
}

export function objectType(objOrType, state = game) {
    const otyp = typeof objOrType === 'number' ? objOrType : objOrType?.otyp;
    const type = objectCatalog(state)[otyp];
    if (!type)
        throw new RangeError(`invalid object type ${otyp}`);
    return type;
}

// C ref: rnd.c. A non-global state reads rne()'s level and rnl()'s Luck from
// its own hero.
function sourceRandom(env) {
    const injected = env?.random;
    if (injected == null) return coreRandomFor(env?.state ?? game);
    if (!['rn2', 'rnd', 'rn1', 'rne'].every((name) => typeof injected[name] === 'function'))
        throw new TypeError('random injection requires rn2, rnd, rn1, and rne');
    return injected;
}

function objectEnv(env = {}) {
    const state = env.state ?? game;
    return {
        ...env,
        state,
        hooks: env.hooks ?? {},
        random: sourceRandom({ ...env, state }),
    };
}

// C ref: mkobj.c clear_splitobjs().
export function clear_splitobjs(state = game) {
    state.context ??= {};
    state.context.objsplit ??= {};
    state.context.objsplit.parent_oid = 0;
    state.context.objsplit.child_oid = 0;
}

// C ref: shk.c oid_price_adjustment(), called by mkobj.c nextoid().
function oidPriceAdjustment(obj, oid, state) {
    const type = objectType(obj, state);
    const identityKnown = obj.dknown && type.oc_name_known;
    const glassGem = obj.oclass === GEM_CLASS
        && type.oc_material === GLASS;
    return !identityKnown && !glassGem && oid % 4 === 0 ? 1 : 0;
}

function initializedIdentContext(state) {
    const context = state?.context;
    if (!context
        || !Number.isInteger(context.ident)
        || context.ident <= 0
        || context.ident > 0xffff_ffff) {
        throw new Error('next_ident requires initialized nonzero context.ident');
    }
    return context;
}

// C ref: mkobj.c nextoid() (536-555). Assigns the new object an id that
// preserves the original object's oid_price_adjustment value.
function nextoid(source, child, normalized) {
    const context = initializedIdentContext(normalized.state);
    const adjustment = oidPriceAdjustment(
        source,
        source.o_id,
        normalized.state,
    );
    let oid = (context.ident - 1) >>> 0;
    let tries = 256;
    do {
        oid = (oid + 1) >>> 0;
        if (!oid) oid = 1;
    } while (oidPriceAdjustment(child, oid, normalized.state) !== adjustment
        && --tries >= 0);
    context.ident = oid;
    next_ident(normalized);
    return oid;
}

// C ref: mkobj.c init_oextra() (80-83). Initializes an oextra struct to the
// zero state (zerooextra). In JS an empty object literal is the zero state.
function init_oextra(oex) {
    // C: *oex = zerooextra; -- clear all fields to zero/null.
    // JS representation: oextra is a plain object; clearing means deleting
    // all properties to return it to the {} baseline.
    for (const key of Object.keys(oex)) {
        delete oex[key];
    }
}

// C ref: mkobj.c newoextra() (86-93). Allocates and initializes an oextra
// struct. Returns the new oextra.
export function newoextra() {
    const oextra = {};
    init_oextra(oextra);
    return oextra;
}

// C ref: mkobj.c dealloc_oextra() (96-111). Frees an object's oextra and
// all its sub-allocations. In JS, setting to null lets GC reclaim them.
export function dealloc_oextra(o) {
    const x = o.oextra;
    if (x) {
        // C: free oname
        if (x.oname) x.oname = null;
        // C: if (x->omonst) free_omonst(o);
        if (x.omonst) free_omonst(o);
        // C: free omailcmd
        if (x.omailcmd) x.omailcmd = null;
        o.oextra = null;
    }
}

// C ref: mkobj.c newomonst() (114-125). Ensures oextra exists and allocates
// a blank monster struct in its omonst slot.
export function newomonst(otmp) {
    if (!otmp.oextra)
        otmp.oextra = newoextra();
    if (!otmp.oextra.omonst) {
        // C: struct monst *m = newmonst(); *m = cg.zeromonst;
        const m = newMonster();
        otmp.oextra.omonst = m;
    }
}

// C ref: mkobj.c free_omonst() (128-140). Frees the monster stored in an
// object's oextra.
export function free_omonst(otmp) {
    if (otmp.oextra) {
        const m = otmp.oextra.omonst;
        if (m) {
            if (m.mextra) dealloc_mextra(m);
            otmp.oextra.omonst = null;
        }
    }
}

// C ref: mkobj.c newomid() (143-149). Ensures oextra exists and initializes
// omid to 0.
export function newomid(otmp) {
    if (!otmp.oextra)
        otmp.oextra = newoextra();
    otmp.oextra.omid = 0;
}

// C ref: mkobj.c free_omid() (151-154). Clears the monster-id association.
export function free_omid(otmp) {
    if (otmp.oextra) {
        otmp.oextra.omid = 0;
    }
}

// C ref: mkobj.c new_omailcmd() (157-164). Sets the mail response command
// on an object's oextra.
export function new_omailcmd(otmp, response_cmd) {
    if (!otmp.oextra)
        otmp.oextra = newoextra();
    if (otmp.oextra.omailcmd)
        free_omailcmd(otmp);
    otmp.oextra.omailcmd = String(response_cmd);
}

// C ref: mkobj.c free_omailcmd() (167-173). Frees the mail response command.
export function free_omailcmd(otmp) {
    if (otmp.oextra && otmp.oextra.omailcmd) {
        otmp.oextra.omailcmd = null;
    }
}

// C ref: mkobj.c may_generate_eroded() (177-192). Returns whether an object
// can be generated with random erosion. Checks for initial hero inventory,
// erodeproof status, damagability, body parts, and artifacts.
function may_generate_eroded(otmp, state) {
    // C: svm.moves <= 1 && !gi.in_mklev
    if (Math.trunc(state.moves ?? 0) <= 1 && !state.in_mklev)
        return false;
    if (otmp.oerodeproof || !erosion_matters(otmp, state)
        || !isDamageable(otmp, state))
        return false;
    if (otmp.otyp === WORM_TOOTH || otmp.otyp === UNICORN_HORN)
        return false;
    if (otmp.oartifact)
        return false;
    return true;
}

// C ref: mkobj.c mkobj_erosions() (196-226). Applies random erosion and
// grease to a newly created object.
function mkobj_erosions(otmp, env) {
    if (may_generate_eroded(otmp, env.state)) {
        if (!env.random.rn2(100)) {
            otmp.oerodeproof = true;
        } else {
            if (!env.random.rn2(80)
                && (is_flammable(otmp, env.state)
                    || isRustprone(otmp, env.state)
                    || isCrackable(otmp, env.state))) {
                do {
                    ++otmp.oeroded;
                } while (otmp.oeroded < 3 && !env.random.rn2(9));
            }
            if (!env.random.rn2(80)
                && (is_rottable(otmp, env.state)
                    || isCorrodeable(otmp, env.state))) {
                do {
                    ++otmp.oeroded2;
                } while (otmp.oeroded2 < 3 && !env.random.rn2(9));
            }
        }
        if (!env.random.rn2(1000)) otmp.greased = true;
    }
}

// C ref: mkobj.c copy_oextra() (417-448). C copies the inline monster
// structure while retaining its pointer fields, then separately copies mextra
// and clears nmon.
export function copy_oextra(target, source) {
    if (!target || !source || !source.oextra) return target;

    // C: if (!obj2->oextra) obj2->oextra = newoextra();
    if (!target.oextra)
        target.oextra = newoextra();
    const sourceExtra = source.oextra;
    if (sourceExtra.oname)
        target.oextra.oname = String(sourceExtra.oname);
    if (sourceExtra.omonst) {
        // C: if (!OMONST(obj2)) newomonst(obj2);
        if (!target.oextra.omonst)
            newomonst(target);
        const sourceMonster = sourceExtra.omonst;
        // mkobj.c:430-431 copies struct monst by value, so its two
        // struct-valued members -- `coord mtrack[MTSZ]` (monst.h:143) and
        // `coord mgoal` (monst.h:189) -- are copied too, which a JavaScript
        // spread would instead alias. js/corpstat.js save_mtraits() rebuilds
        // the same two for the same reason.
        const targetMonster = {
            ...sourceMonster,
            nmon: null,
            mtrack: Array.isArray(sourceMonster.mtrack)
                ? sourceMonster.mtrack.map((point) => ({ ...point }))
                : sourceMonster.mtrack,
            mgoal: sourceMonster.mgoal
                ? { ...sourceMonster.mgoal }
                : sourceMonster.mgoal,
            mextra: null,
        };
        // C: memcpy(OMONST(obj2), OMONST(obj1), sizeof(struct monst));
        // JS replaces the reference rather than copying into existing memory.
        target.oextra.omonst = targetMonster;
        // mkobj.c:437-438 guards this call on the source's mextra;
        // copy_mextra() makes the same test first, so the guard is left to it.
        copy_mextra(targetMonster, sourceMonster);
    }
    // C: if (has_omailcmd(obj1)) new_omailcmd(obj2, OMAILCMD(obj1));
    if (sourceExtra.omailcmd)
        new_omailcmd(target, sourceExtra.omailcmd);
    // C: if (has_omid(obj1)) { if (!OMID(obj2)) newomid(obj2); OMID(obj2) = OMID(obj1); }
    if (sourceExtra.omid != null) {
        if (!target.oextra.omid)
            newomid(target);
        target.oextra.omid = sourceExtra.omid;
    }
    return target;
}

// C ref: mkobj.c splitobj(). The child follows its parent in both ownership
// chains, receives a price-compatible object id, and clears transient worn,
// light, timer, Lua, and pickup state.
export async function splitobj(obj, quantity, env = {}) {
    const normalized = objectEnv(env);
    quantity = Math.trunc(quantity);
    if (!obj || typeof obj !== 'object')
        throw new TypeError('splitobj requires an object');
    if (obj.cobj || quantity <= 0 || Math.trunc(obj.quan) <= quantity) {
        throw new RangeError(
            `splitobj requires 0 < quantity < ${obj.quan} `
            + 'and an empty object',
        );
    }
    const child = newObject({
        ...obj,
        oextra: null,
    });
    child.o_id = nextoid(obj, child, normalized);
    child.timed = 0;
    child.lamplit = false;
    child.owornmask = 0;
    obj.quan -= quantity;
    obj.owt = weight(obj, normalized);
    child.quan = quantity;
    child.owt = weight(child, normalized);
    child.lua_ref_cnt = 0;
    child.pickup_prev = false;

    normalized.state.context.objsplit ??= {};
    normalized.state.context.objsplit.parent_oid = obj.o_id;
    normalized.state.context.objsplit.child_oid = child.o_id;
    obj.nobj = child;
    if (obj.where === OBJ_FLOOR) obj.nexthere = child;
    if (child.where === OBJ_LUAFREE) child.where = OBJ_FREE;

    if (obj.unpaid) {
        // C ref: mkobj.c splitobj() calls shk.c splitbill() here, which may
        // print impossible(). Preserve explicit provider hooks, then use the
        // canonical shop billing implementation by default.
        if (typeof normalized.hooks.splitBill === 'function')
            await normalized.hooks.splitBill(obj, child, normalized);
        else await splitbill(obj, child, normalized.state);
    }
    copy_oextra(child, obj);
    // C: if (has_omid(otmp)) free_omid(otmp); /* only one association */
    if (child.oextra && child.oextra.omid)
        free_omid(child);
    if (obj.timed) {
        if (typeof normalized.hooks.splitObjectTimers === 'function')
            normalized.hooks.splitObjectTimers(obj, child, normalized);
        else obj_split_timers(obj, child, normalized.state);
    }
    if (obj_sheds_light(obj))
        obj_split_light_source(obj, child, normalized.state);
    return child;
}

// C ref: mkobj.c unsplitobj() (556-622). Undoes a prior splitobj() by merging
// the child back into the parent using the objsplit context. Returns the
// combined object when the merge succeeds, or null.
export function unsplitobj(obj, env = {}) {
    const normalized = objectEnv(env);
    const state = normalized.state;

    // Only operates on objects in inventory, monster inventory, or containers.
    // C: 569-586.
    let list;
    switch (obj.where) {
    case OBJ_FREE:
    case OBJ_FLOOR:
    case OBJ_ONBILL:
    // OBJ_MIGRATING and OBJ_BURIED also return null in C.
    default:
        return null;
    case OBJ_INVENT:
        list = state.invent;
        break;
    case OBJ_MINVENT:
        list = obj.ocarry?.minvent ?? null;
        break;
    case OBJ_CONTAINED:
        list = obj.ocontainer?.cobj ?? null;
        break;
    }

    const split = state.context?.objsplit;
    if (!split) return null;

    let oparent = null;
    let ochild = null;
    let target_oid = 0;

    // C: 589-601. Identify parent and child from the objsplit context.
    if (obj.o_id === split.child_oid) {
        ochild = obj;
        target_oid = split.parent_oid;
        if (obj.nobj && obj.nobj.o_id === target_oid)
            oparent = obj.nobj;
    } else if (obj.o_id === split.parent_oid) {
        oparent = obj;
        target_oid = split.child_oid;
        if (obj.nobj && obj.nobj.o_id === target_oid)
            ochild = obj.nobj;
    }

    // C: 604-618. Scan the list for the missing half.
    if (ochild && !oparent) {
        for (let cur = list; cur; cur = cur.nobj)
            if (cur.o_id === target_oid) { oparent = cur; break; }
    } else if (oparent && !ochild) {
        for (let cur = list; cur; cur = cur.nobj)
            if (cur.o_id === target_oid) { ochild = cur; break; }
    }

    // C: 621. Merge if both halves were found.
    return (oparent && ochild && merged(oparent, ochild, env)) ? oparent : null;
}

// C ref: mkobj.c replace_object() (641-680). Replaces obj with otmp in
// whatever chain obj currently occupies. The caller must have already set
// any type-specific fields on otmp (otyp, spe, etc.); this function only
// moves the chain pointers.
export function replace_object(obj, otmp, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    otmp.where = obj.where;
    switch (obj.where) {
    case OBJ_FREE:
        /* do nothing */
        break;
    case OBJ_INVENT: {
        otmp.nobj = obj.nobj;
        obj.nobj = otmp;
        state.invent = extract_nobj(obj, state.invent);
        break;
    }
    case OBJ_CONTAINED: {
        otmp.nobj = obj.nobj;
        otmp.ocontainer = obj.ocontainer;
        obj.nobj = otmp;
        obj.ocontainer.cobj = extract_nobj(obj, obj.ocontainer.cobj);
        break;
    }
    case OBJ_MINVENT: {
        otmp.nobj = obj.nobj;
        otmp.ocarry = obj.ocarry;
        obj.nobj = otmp;
        obj.ocarry.minvent = extract_nobj(obj, obj.ocarry.minvent);
        break;
    }
    case OBJ_FLOOR: {
        otmp.nobj = obj.nobj;
        otmp.nexthere = obj.nexthere;
        otmp.ox = obj.ox;
        otmp.oy = obj.oy;
        obj.nobj = otmp;
        obj.nexthere = otmp;
        state.level.objlist = extract_nobj(obj, state.level.objlist ?? null);
        const grid = floorObjectGrid(state);
        grid[obj.ox][obj.oy] = extract_nexthere(
            obj, grid[obj.ox][obj.oy] ?? null,
        );
        break;
    }
    default:
        throw new Error('replace_object: obj position');
    }
}

// C ref: mkobj.c unknwn_contnr_contents() (684-695). Walks up the container
// chain from obj; returns the outermost container whose contents are not
// known (cknown is false), or null if every container is known.
export function unknwn_contnr_contents(obj) {
    let result = null;
    while (obj.where === OBJ_CONTAINED) {
        const parent = obj.ocontainer;
        if (!parent.cknown)
            result = parent;
        obj = parent;
    }
    return result;
}

// C ref: mkobj.c bill_dummy_object() (712-751). Creates a dummy copy of otmp
// and places it on the shop bill so that billing remembers the original state
// of an object being altered (eaten, charged, etc.).
export async function bill_dummy_object(otmp, env = {}) {
    const normalized = lifecycleEnv(env);
    const state = normalized.state;
    let cost = 0;
    if (otmp.unpaid) {
        cost = unpaid_cost(otmp, COST_SINGLEOBJ, state);
        subfrombill(otmp, shop_keeper(state.u.ushops[0], state), state, normalized);
        // shk.c unpaid_cost(), sub_one_frombill() and onbill() report an
        // unpaid object that is on no bill through impossible(), and C
        // waits at each report's --More-- before nextoid() draws. The
        // three are synchronous here and queue their reports
        // (js/source_steps.js sync_impossible()); nothing between them
        // draws a random number, prints or changes the status rows, so
        // printing the queue now is C's order.
        await emitGlyphUpdateNotices(state);
    }
    // C: dummy = newobj(); *dummy = *otmp; then override specific fields.
    // Copy otmp's properties first so nextoid sees the correct otyp/oclass.
    const dummy = newObject();
    Object.assign(dummy, otmp);
    dummy.oextra = null;
    dummy.where = OBJ_FREE;
    dummy.o_id = nextoid(otmp, dummy, normalized);
    dummy.timed = 0;
    copy_oextra(dummy, otmp);
    // C: if (has_omid(dummy)) free_omid(dummy);
    if (dummy.oextra && dummy.oextra.omid)
        free_omid(dummy);
    if (isCandle(dummy))
        dummy.lamplit = false;
    dummy.owornmask = 0; /* dummy object is not worn */
    await addtobill(dummy, false, true, true, normalized.state, normalized);
    if (cost && dummy.where !== OBJ_DELETED)
        alter_cost(dummy, -cost, state, normalized);
    // no_charge is only valid for some locations.
    otmp.no_charge = otmp.where === OBJ_FLOOR
        || otmp.where === OBJ_CONTAINED;
    otmp.unpaid = false;
}

// C ref: mkobj.c next_ident(). Object and monster ids share context.ident.
export function next_ident(env = {}) {
    const normalized = objectEnv(env);
    const context = initializedIdentContext(normalized.state);
    const result = context.ident >>> 0;
    context.ident = (result + normalized.random.rnd(2)) >>> 0;
    if (!context.ident)
        context.ident = (normalized.random.rnd(2) + 1) >>> 0;
    return result;
}

function lifecycleEnv(env = {}) {
    return {
        ...env,
        state: env.state ?? game,
        hooks: env.hooks ?? {},
    };
}

// C ref: mkobj.c dealloc_obj(). JS collapses C's deferred OBJ_DELETED queue
// into immediate oextra release; Lua-held objects retain oextra until their
// references are released. Lifecycle hooks are resolved at their source
// boundaries because timer cleanup determines whether a light remains.
export function dealloc_obj(obj, env = {}) {
    const normalized = lifecycleEnv(env);
    if (obj.otyp === BOULDER) obj.next_boulder = 0;
    // mkobj.c dealloc_obj():2749-2751 reports an object freed twice through
    // impossible() and returns; 2752-2759 panic for any other object that
    // is not free or is still linked.
    if (obj.where === OBJ_DELETED) {
        sync_impossible(
            `dealloc_obj: obj already deleted (type=${obj.otyp})`, env.state ?? game);
        return obj;
    } else if (obj.where !== OBJ_FREE && obj.where !== OBJ_LUAFREE) {
        throw new Error(
            `dealloc_obj: object where=${obj.where}, expected free`,
        );
    }
    if (obj.nobj)
        throw new Error('dealloc_obj with nobj');
    if (obj.cobj)
        throw new Error('dealloc_obj with cobj');
    // mkobj.c dealloc_obj():2760-2763
    if (obj === hands_obj) {
        sync_impossible('dealloc_obj with hands_obj', env.state ?? game);
        return obj;
    }

    // C calls timeout.c obj_stop_timers() here; the optional hook is a test
    // seam, and scripts/lifecycle-hook-defaults.test.mjs keeps js/ from
    // supplying it or deleteObjectLightSource.
    if (obj.timed) {
        const hook = normalized.hooks.stopObjectTimers;
        if (typeof hook === 'function') hook(obj, normalized);
        else obj_stop_timers(obj, normalized.state, normalized);
        if (obj.timed)
            throw new Error('stopObjectTimers must clear obj.timed');
    }
    // A burn timer can own and remove the light source, so recheck after all
    // object timers have stopped, matching dealloc_obj()'s source order. An
    // untimed light (a magic lamp, or a lit artifact) reaches C's direct
    // del_light_source() call here; the optional hook is a test seam.
    if (obj_sheds_light(obj)) {
        if (typeof normalized.hooks.deleteObjectLightSource === 'function')
            normalized.hooks.deleteObjectLightSource(obj, normalized);
        else del_light_source(LS_OBJECT, obj, normalized.state);
        obj.lamplit = false;
    }

    if (normalized.state.gt?.thrownobj === obj)
        normalized.state.gt.thrownobj = null;
    if (normalized.state.gk?.kickedobj === obj)
        normalized.state.gk.kickedobj = null;
    if (normalized.state.current_wand === obj)
        normalized.state.current_wand = null;
    if (normalized.state.context?.tin?.tin === obj) {
        normalized.state.context.tin.tin = null;
        normalized.state.context.tin.o_id = 0;
    }
    const split = normalized.state.context?.objsplit;
    if (split
        && (split.parent_oid === obj.o_id || split.child_oid === obj.o_id)) {
        split.parent_oid = 0;
        split.child_oid = 0;
    }

    if (obj.lua_ref_cnt) {
        obj.where = OBJ_LUAFREE;
        return obj;
    }
    obj.nobj = null;
    obj.nexthere = null;
    obj.oextra = null;
    obj.where = OBJ_DELETED;
    return obj;
}

export function isPudding(obj) {
    return obj.otyp === GLOB_OF_GRAY_OOZE
        || obj.otyp === GLOB_OF_BROWN_PUDDING
        || obj.otyp === GLOB_OF_GREEN_SLIME
        || obj.otyp === GLOB_OF_BLACK_PUDDING;
}

// A type an extension module makes like a large box or chest is a box too
// (phase2/extensions/API.md, "Box types").
const module_box = (obj) => Boolean(game.objects?.[obj.otyp]?.mod?.isBox);

export function isContainer(obj) {
    return (obj.otyp >= LARGE_BOX && obj.otyp <= BAG_OF_TRICKS) || module_box(obj);
}

// C ref: obj.h Is_box().
// Copies: obj.h Is_box() is also ported as lock.js Is_box(). A change to it
// must reach every copy.
export function isBox(obj) {
    return obj.otyp === LARGE_BOX || obj.otyp === CHEST || module_box(obj);
}

// C ref: obj.h Has_contents(). The commented-out class test in C is left out
// there too, so any object with a contents chain answers true.
// Copies: obj.h Has_contents() is also ported as const.js Has_contents(). A
// change to it must reach every copy.
export function hasContents(obj) {
    return Boolean(obj.cobj);
}

export function isCandle(obj) {
    return obj.otyp === TALLOW_CANDLE || obj.otyp === WAX_CANDLE;
}

// C ref: obj.h carried() (332). Answers whether the hero holds the object, as
// opposed to a monster, the floor, a container, or the ground under a grave.
export function carried(obj) {
    return obj.where === OBJ_INVENT;
}

// C ref: obj.h is_weptool() (249-250).
export function is_weptool(obj, state = game) {
    return obj.oclass === TOOL_CLASS && objectType(obj, state).oc_subtyp !== P_NONE;
}

// C ref: obj.h is_launcher() (235-237). The closed skill window P_BOW through
// P_CROSSBOW; is_ammo() below is its negated mirror.
export function is_launcher(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return obj.oclass === WEAPON_CLASS
        && skill >= P_BOW && skill <= P_CROSSBOW;
}

// C ref: obj.h is_ammo().
export function is_ammo(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return (obj.oclass === WEAPON_CLASS || obj.oclass === GEM_CLASS)
        && skill >= -P_CROSSBOW
        && skill <= -P_BOW;
}

// C ref: obj.h matching_launcher() (242-243). C's oc_skill is negative for
// ammunition and positive for the launcher that fires it, so the two match
// when one negates the other. Stored here under the union alias oc_subtyp, as
// is_ammo() above reads it.
export function matching_launcher(ammo, launcher, state = game) {
    return Boolean(launcher)
        && objectType(ammo, state).oc_subtyp
            === -objectType(launcher, state).oc_subtyp;
}

// C ref: obj.h ammo_and_launcher() (244).
export function ammo_and_launcher(ammo, launcher, state = game) {
    return is_ammo(ammo, state) && matching_launcher(ammo, launcher, state);
}

// C ref: obj.h uslinging() (269). Whether the hero holds a sling, which is
// what makes a gem worth throwing and an ordinary weapon not. The macro reads
// the global uwep rather than taking an object, so the hero state is the only
// argument here.
export function uslinging(state = game) {
    return Boolean(state.uwep)
        && objectType(state.uwep, state).oc_subtyp === P_SLING;
}

// C ref: obj.h is_flimsy() (418-420). Whether an object is too soft to make a
// noticeable impact when it lands; hack.c impact_disturbs_zombies() is the
// caller. LEATHER is the material enum's dividing line: everything at or below
// it is liquid, wax, vegetable, flesh, paper, cloth or leather.
export function is_flimsy(obj, state = game) {
    return objectType(obj, state).oc_material <= LEATHER
        || obj.otyp === RUBBER_HOSE;
}

// C ref: obj.h is_missile() (245-248). A tool qualifies here where is_launcher()
// and is_ammo() admit only weapons, because a boomerang is a TOOL_CLASS object.
export function is_missile(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return (obj.oclass === WEAPON_CLASS || obj.oclass === TOOL_CLASS)
        && skill >= -P_BOOMERANG && skill <= -P_DART;
}

// C ref: obj.h stone_missile() (274-277). Whether a thrown or dropped object
// is made of rock, which is what a rock-passing monster shrugs off. The
// RING_CLASS exclusion is there because an explosion can scatter rings as
// missiles; the 'missile' aspect is the caller's to decide.
export function stone_missile(obj, state = game) {
    const material = objectType(obj, state).oc_material;
    return (material === GEMSTONE || material === MINERAL)
        && obj.oclass !== RING_CLASS;
}

// C ref: obj.h is_wet_towel() (256). `spe` counts a towel's remaining wetness
// rather than an enchantment.
export function is_wet_towel(obj) {
    return obj.otyp === TOWEL && obj.spe > 0;
}

// C ref: obj.h is_shield() (280-282). oc_armcat is the objects[] field's
// armor-category alias, over the same storage is_ammo() above reads as
// oc_subtyp; C spells this test with oc_armcat.
export function is_shield(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_SHIELD;
}

// The other six armor-category macros obj.h spells the same way as
// is_shield() above: obj.h is_helmet() (283-284), is_boots() (285-287),
// is_gloves() (288-290), is_cloak() (291-293), is_shirt() (294-296) and
// is_suit() (297-298). do_wear.c canwearobj() tests all seven in one chain, so
// they arrive together.
export function is_helmet(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_HELM;
}

export function is_boots(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_BOOTS;
}

export function is_gloves(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_GLOVES;
}

export function is_cloak(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_CLOAK;
}

export function is_shirt(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_SHIRT;
}

export function is_suit(obj, state = game) {
    return obj.oclass === ARMOR_CLASS
        && objectType(obj, state).oc_armcat === ARM_SUIT;
}

// C ref: obj.h WrappingAllowed() (443-446). A mummy wrapping fits more forms
// than any other cloak, so do_wear.c canwearobj() exempts it from the
// cantweararm() refusal for every form listed here.
export function WrappingAllowed(species) {
    return humanoid(species)
        && species.msize >= MZ_SMALL && species.msize <= MZ_HUGE
        && !noncorporeal(species) && species.mlet !== S_CENTAUR
        && monsndx(species) !== PM_WINGED_GARGOYLE
        && monsndx(species) !== PM_MARILITH;
}

// C ref: obj.h is_sword() (223-226). The objects[] field C calls oc_skill is
// stored under its union alias oc_subtyp here, as is_axe() below also reads
// it. P_SHORT_SWORD through P_SABER is the contiguous run of sword skills;
// do_wear.c canwearobj() uses this only to choose between "sword" and "weapon"
// in the messages that refuse a suit, a shirt, a shield or gloves to a hero
// holding a welded weapon.
export function is_sword(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return obj.oclass === WEAPON_CLASS
        && skill >= P_SHORT_SWORD && skill <= P_SABER;
}

// C ref: obj.h is_blade() (213-216). The contiguous run of bladed-weapon
// skills spans P_DAGGER through P_SABER, which is a superset of the sword
// range is_sword() above tests.
export function is_blade(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return obj.oclass === WEAPON_CLASS
        && skill >= P_DAGGER && skill <= P_SABER;
}

// C ref: obj.h Is_dragon_scales() (347-348), Is_dragon_mail() (349-351) and
// Is_dragon_armor() (352), which ORs the other two. objects.h lists the ten
// scale mails at otyp 101-110 and the ten scale heaps at 111-120, so those two
// ranges abut and one test over the pair answers the same for every otyp.
// scripts/take-off-armor.test.mjs pins that adjacency, which is the whole of
// what the merge assumes. Only the combined macro has a caller here:
// do_wear.c Armor_off() needs it to tell the suits dragon_armor_handling()
// acts on from the ones it takes `default: break;` for.
export function Is_dragon_armor(obj) {
    return obj.otyp >= GRAY_DRAGON_SCALE_MAIL
        && obj.otyp <= YELLOW_DRAGON_SCALES;
}

// C ref: obj.h Is_dragon_scales() (347-348).
export function Is_dragon_scales(obj) {
    return obj.otyp >= GRAY_DRAGON_SCALES
        && obj.otyp <= YELLOW_DRAGON_SCALES;
}

// C ref: obj.h Is_dragon_mail() (349-351).
export function Is_dragon_mail(obj) {
    return obj.otyp >= GRAY_DRAGON_SCALE_MAIL
        && obj.otyp <= YELLOW_DRAGON_SCALE_MAIL;
}

// C ref: obj.h Dragon_scales_to_pm() (353-354). Returns the permonst entry
// for the dragon whose scales this object represents.
export function Dragon_scales_to_pm(obj, state = game) {
    return state.mons[PM_GRAY_DRAGON + obj.otyp - GRAY_DRAGON_SCALES];
}

// C ref: obj.h Dragon_mail_to_pm() (355-356). Returns the permonst entry
// for the dragon whose scale mail this object represents.
export function Dragon_mail_to_pm(obj, state = game) {
    return state.mons[PM_GRAY_DRAGON + obj.otyp - GRAY_DRAGON_SCALE_MAIL];
}

// C ref: obj.h is_axe() (217-219). Reads the same field is_pick() below does.
// Copies: obj.h is_axe() is also ported as monmove.js isAxe(). A change to it
// must reach every copy.
export function is_axe(obj, state = game) {
    return (obj.oclass === WEAPON_CLASS || obj.oclass === TOOL_CLASS)
        && objectType(obj, state).oc_subtyp === P_AXE;
}

// C ref: obj.h is_pick(). The objects[] field C calls oc_skill is stored under
// its union alias oc_subtyp here, as is_ammo() above also reads it.
// Copies: obj.h is_pick() is also ported as monmove.js isPick(). A change to
// it must reach every copy.
export function is_pick(obj, state = game) {
    return (obj.oclass === WEAPON_CLASS || obj.oclass === TOOL_CLASS)
        && objectType(obj, state).oc_subtyp === P_PICK_AXE;
}

// C ref: obj.h is_spear() (233-234). Unlike is_axe() and is_pick() above, a
// weapon-tool does not qualify: C tests WEAPON_CLASS alone.
export function is_spear(obj, state = game) {
    return obj.oclass === WEAPON_CLASS
        && objectType(obj, state).oc_subtyp === P_SPEAR;
}

// C ref: obj.h greatest_erosion().
export function greatest_erosion(obj) {
    const rusted = Math.trunc(obj.oeroded ?? 0);
    const corroded = Math.trunc(obj.oeroded2 ?? 0);
    return rusted > corroded ? rusted : corroded;
}

// C ref: hack.h ARM_BONUS(). Both armor-class calculations read it:
// do_wear.c find_ac() for the hero and worn.c find_mac() for a monster.
export function ARM_BONUS(obj, state = game) {
    const base = Math.trunc(objectType(obj, state).a_ac);
    return base + Math.trunc(obj.spe ?? 0)
        - Math.min(greatest_erosion(obj), base);
}

// C ref: obj.h is_graystone().
export function is_graystone(obj) {
    return obj.otyp === LUCKSTONE || obj.otyp === LOADSTONE
        || obj.otyp === FLINT || obj.otyp === TOUCHSTONE;
}

export function isMultigen(obj, state = game) {
    const skill = objectType(obj, state).oc_subtyp;
    return obj.oclass === WEAPON_CLASS
        && skill >= -P_SHURIKEN
        && skill <= -P_BOW;
}

export function is_flammable(obj, state = game) {
    const type = objectType(obj, state);
    if (isCandle(obj)) return false;
    if (type.oc_oprop === FIRE_RES || obj.otyp === WAN_FIRE) return false;
    return (type.oc_material <= WOOD && type.oc_material !== LIQUID)
        || type.oc_material === PLASTIC;
}

export function is_rottable(obj, state = game) {
    const material = objectType(obj, state).oc_material;
    return (material <= WOOD && material !== LIQUID)
        || material === DRAGON_HIDE;
}

// C ref: objclass.h is_metallic().
// Copies: objclass.h is_metallic() is also ported as dogfood.js isMetallic().
// A change to it must reach every copy.
export function isMetallic(obj, state = game) {
    const material = objectType(obj, state).oc_material;
    return material >= IRON && material <= MITHRIL;
}

// Copies: objclass.h is_rustprone() is also ported as dogfood.js
// isRustprone(). A change to it must reach every copy.
export function isRustprone(obj, state = game) {
    return objectType(obj, state).oc_material === IRON;
}

export function isCorrodeable(obj, state = game) {
    const material = objectType(obj, state).oc_material;
    return material === COPPER || material === IRON;
}

export function isCrackable(obj, state = game) {
    return objectType(obj, state).oc_material === GLASS
        && obj.oclass === ARMOR_CLASS;
}

export function isDamageable(obj, state = game) {
    return isRustprone(obj, state)
        || is_flammable(obj, state)
        || is_rottable(obj, state)
        || isCorrodeable(obj, state)
        || isCrackable(obj, state);
}

// C ref: mkobj.c clear_dknown() and unknow_object().
export function clear_dknown(obj, state = game) {
    const type = objectType(obj, state);
    obj.dknown = !DKNOWN_CLASSES.has(obj.oclass);
    if ((obj.otyp >= ELVEN_SHIELD && obj.otyp <= ORCISH_SHIELD)
        || obj.otyp === SHIELD_OF_REFLECTION
        || type.oc_merge) {
        obj.dknown = false;
    }
    if (isPudding(obj)) obj.dknown = true;
    return obj;
}

export function unknow_object(obj, state = game) {
    const type = objectType(obj, state);
    clear_dknown(obj, state);
    obj.bknown = false;
    obj.rknown = false;
    obj.cknown = false;
    obj.lknown = false;
    obj.tknown = false;
    obj.known = !type.oc_uses_known;
    return obj;
}

// C ref: mkobj.c bless() (1745-1765).  Keep the common free-object startup
// path synchronous, while also preserving the carried-object side effects
// used by gameplay callers: carried luck, bag weight, figurine timers, and
// artifact light changes.  A light change returns maybe_adjust_light()'s
// Promise so callers that can reach that branch can await its message.
export function bless(obj, env = {}) {
    const state = env.state ?? game;
    if (obj.oclass === COIN_CLASS) return obj;

    let oldLight = 0;
    if (obj.lamplit)
        oldLight = arti_light_radius(obj, state);
    obj.cursed = false;
    obj.blessed = true;

    if (carried(obj) && confers_luck(obj, state))
        set_moreluck(state);
    else if (obj.otyp === BAG_OF_HOLDING)
        obj.owt = weight(obj, env);
    else if (obj.otyp === FIGURINE && obj.timed)
        stop_timer(FIG_TRANSFORM, obj, state, env);

    if (obj.lamplit)
        return maybe_adjust_light(obj, oldLight, env);
    return obj;
}

// C ref: mkobj.c unbless() (1767-1782). Full BUC-change function that handles
// carried luck items, bag-of-holding weight, and artifact light radius.
export async function unbless(obj, env = {}) {
    const state = env.state ?? game;
    let old_light = 0;
    if (obj.lamplit)
        old_light = arti_light_radius(obj, state);
    obj.blessed = false;
    if (carried(obj) && confers_luck(obj, state))
        set_moreluck(state);
    else if (obj.otyp === BAG_OF_HOLDING)
        obj.owt = weight(obj, env);
    if (obj.lamplit)
        await maybe_adjust_light(obj, old_light, env);
}

// C ref: mkobj.c curse() (1783-1820). Keep its state changes and special-item
// effects in source order. Its ordinary branches return synchronously; a JS
// Promise propagates only when an existing asynchronous source callee needs it.
export function curse(obj, env = {}) {
    const state = env.state ?? game;
    if (obj.oclass === COIN_CLASS) return obj;
    let old_light = 0;
    if (obj.lamplit)
        old_light = arti_light_radius(obj, state);
    const already_cursed = Boolean(obj.cursed);
    obj.blessed = false;
    obj.cursed = true;

    // A welded two-handed weapon changes the delayed armor-removal context.
    if (obj === state.uwep && bimanual(state.uwep, state))
        reset_remarm(state);
    const completeCurse = () => {
        if (carried(obj) && confers_luck(obj, state)) {
            set_moreluck(state);
        } else if (obj.otyp === BAG_OF_HOLDING) {
            obj.owt = weight(obj, env);
        } else if (obj.otyp === FIGURINE) {
            if (obj.corpsenm !== NON_PM
                && !dead_species(obj.corpsenm, true, { ...env, state })
                && (carried(obj) || obj.where === OBJ_MINVENT)) {
                attach_fig_transform_timeout(obj, { ...env, state });
            }
        } else if (obj.oclass === SPBOOK_CLASS && !already_cursed) {
            // The exact active-occupation guard lives in book_cursed(); its
            // no-effect arms return synchronously, while an interrupted study
            // preserves the C message, BUC-known, occupation-stop order.
            const pending = book_cursed(obj, state, env);
            if (pending) {
                return pending.then(() => {
                    if (obj.lamplit) {
                        const new_light = arti_light_radius(obj, state);
                        if (new_light !== old_light)
                            return maybe_adjust_light(obj, old_light, env);
                    }
                    return obj;
                });
            }
        }

        if (obj.lamplit) {
            const new_light = arti_light_radius(obj, state);
            // maybe_adjust_light() has no effects when the range is unchanged;
            // preserve synchronous callers in that common case and return its
            // Promise only when the source emits a brightness update.
            if (new_light !== old_light)
                return maybe_adjust_light(obj, old_light, env);
        }
        return obj;
    };

    // C mkobj.c calls drop_uswapwep() synchronously between resetting the
    // primary weapon context and the later carried-item/light effects. Most
    // curse() callers retain their synchronous return; only this equipped
    // secondary branch propagates the JS drop's awaited message and placement.
    if (obj === state.uswapwep && state.u?.twoweap) {
        return import('./wield.js').then(({ drop_uswapwep }) =>
            drop_uswapwep(state, { ...env, state })
        ).then(completeCurse);
    }
    return completeCurse();
}

// C ref: mkobj.c uncurse() (1822-1840).
export async function uncurse(obj, env = {}) {
    const state = env.state ?? game;
    let old_light = 0;
    if (obj.lamplit)
        old_light = arti_light_radius(obj, state);
    obj.cursed = false;
    if (carried(obj) && confers_luck(obj, state))
        set_moreluck(state);
    else if (obj.otyp === BAG_OF_HOLDING)
        obj.owt = weight(obj, env);
    else if (obj.otyp === FIGURINE && obj.timed)
        stop_timer(FIG_TRANSFORM, obj, state);
    if (obj.lamplit)
        await maybe_adjust_light(obj, old_light, env);
}

export function bcsign(obj) {
    return Number(Boolean(obj.blessed)) - Number(Boolean(obj.cursed));
}

// C ref: mkobj.c blessorcurse() (1841-1856). The first draw decides whether
// BUC changes; the second draw only occurs on that arm. Initialization callers
// receive the same synchronous result for free objects, while carried gameplay
// callers can await curse()/bless() when their source side effects emit text.
export function blessorcurse(obj, chance, env = {}) {
    if (obj.blessed || obj.cursed) return obj;
    const normalized = objectEnv(env);
    if (normalized.random.rn2(chance)) return obj;
    if (!normalized.random.rn2(2)) return curse(obj, normalized);
    return bless(obj, normalized);
}

// C ref: mkobj.c set_bknown() (1862-1873). Records that the hero has learned
// an object's bless/curse state, and refreshes the permanent-inventory window
// when the object she learned it about is one she is carrying.
//
// C's guard is `svm.moves > 1L`, which suppresses the refresh during the first
// turn while u_init() is still building the pack; update_inventory() applies
// its own program_state.in_moveloop test on top of that.
export function set_bknown(obj, onoff, env = {}) {
    if (Boolean(obj.bknown) !== Boolean(onoff)) {
        obj.bknown = onoff;
        if (obj.where === OBJ_INVENT && ((env.state ?? game).moves ?? 0) > 1)
            update_inventory(env);
    }
}

// C ref: mkobj.c weight() calls eat.c eaten_stat() directly for partly
// eaten food; a caller's eatenStat hook remains a test seam.
function eatenStat(env) {
    return env.hooks.eatenStat ?? eaten_stat;
}

// C ref: mkobj.c weight().
export function weight(obj, env = {}) {
    const normalized = objectEnv(env);
    const { state } = normalized;
    const type = objectType(obj, state);
    let wt = Math.trunc(type.oc_weight);

    // mkobj.c weight():1892-1896
    if (obj.quan < 1) {
        sync_impossible(
            `Calculating weight of ${obj.quan} ${simpleonames(obj, env.state ?? game)}?`,
            env.state ?? game);
        return 0;
    }
    if (obj.globby) return Math.trunc(obj.owt);

    if (isContainer(obj) || obj.otyp === STATUE) {
        if (obj.otyp === STATUE && obj.corpsenm !== NON_PM) {
            const monster = state.mons[obj.corpsenm];
            const size = Math.trunc(monster.msize);
            const minimum = (size + size + 1) * 100;
            wt = Math.trunc(3 * Math.trunc(monster.cwt) / 2);
            if (wt < minimum) wt = minimum;
            wt *= Math.trunc(obj.quan);
        }

        let contentsWeight = 0;
        for (let contents = obj.cobj; contents; contents = contents.nobj)
            contentsWeight += weight(contents, normalized);
        if (obj.otyp === BAG_OF_HOLDING) {
            contentsWeight = obj.cursed
                ? contentsWeight * 2
                : obj.blessed
                    ? Math.trunc((contentsWeight + 3) / 4)
                    : Math.trunc((contentsWeight + 1) / 2);
        }
        return wt + contentsWeight;
    }

    if (obj.otyp === CORPSE && obj.corpsenm !== NON_PM) {
        const monster = state.mons[obj.corpsenm];
        wt = Math.min(obj.quan * Math.trunc(monster.cwt), LARGEST_INT);
        if (obj.oeaten) wt = eatenStat(normalized)(wt, obj, normalized);
        return Math.trunc(wt);
    }
    if (obj.oclass === FOOD_CLASS && obj.oeaten)
        return Math.trunc(eatenStat(normalized)(obj.quan * wt, obj, normalized));
    if (obj.oclass === COIN_CLASS)
        return Math.max(Math.trunc((obj.quan + 50) / 100), 1);
    if (obj.otyp === HEAVY_IRON_BALL && obj.owt)
        return Math.trunc(obj.owt);
    if (obj.otyp === CANDELABRUM_OF_INVOCATION && obj.spe)
        return wt + obj.spe * objectType(TALLOW_CANDLE, state).oc_weight;
    return wt ? wt * Math.trunc(obj.quan) : Math.trunc((obj.quan + 1) / 2);
}

// Check the object types weight() would read, without applying
// an eaten-stat calculation. Callers use this before mutations that would be
// difficult to roll back if weight() then threw.
export function preflightWeight(obj, env = {}) {
    const normalized = objectEnv(env);
    objectType(obj, normalized.state);
    // weight() reports a quantity below 1 and returns 0, as C does.
    if (obj.quan < 1 || obj.globby) return;

    if (isContainer(obj) || obj.otyp === STATUE) {
        for (let contents = obj.cobj; contents; contents = contents.nobj)
            preflightWeight(contents, normalized);
    }
}

// C ref: mkobj.c treefruits[] (1978-1980).
const treefruits = [APPLE, ORANGE, PEAR, BANANA, EUCALYPTUS_LEAF];

// C ref: mkobj.c rnd_treefruit_at() (1983-1987). Called when a tree is kicked;
// picks a random tree fruit and places it at the given location.
export function rnd_treefruit_at(x, y, env = {}) {
    const normalized = objectEnv(env);
    return mksobj_at(
        treefruits[normalized.random.rn2(treefruits.length)],
        x,
        y,
        true,
        false,
        normalized,
    );
}

// C ref: mkobj.c is_treefruit() (1990-1998). For describing objects embedded
// in trees: returns true when the object is one of the tree fruits.
export function is_treefruit(otmp) {
    return treefruits.includes(otmp.otyp);
}

function isInitialInventoryPhase(state) {
    return Math.trunc(state.moves ?? 0) <= 1 && !state.in_mklev;
}

function inQuest(state) {
    const dnum = state.u?.uz?.dnum;
    return Number.isInteger(dnum) && dnum === state.quest_dnum;
}

function inHell(state) {
    const dnum = state.u?.uz?.dnum;
    return Number.isInteger(dnum)
        && Boolean(dungeon_at(dnum, state)?.flags?.hellish);
}

function makeArtifact(obj, env, adjustSpe) {
    // C ref: mkobj.c mksobj_init() calls artifact.c mk_artifact() directly;
    // a caller's makeArtifact hook remains a test seam.
    // mkobj.c:890, :1099: "mk_artifact() with otmp and A_NONE will never
    // return NULL".
    return (env.hooks.makeArtifact ?? mkArtifactAdapter)(obj, {
        adjustSpe,
        alignment: A_NONE,
        maxGiftValue: 99,
        env,
    });
}

function maybeGenerateArtifact(obj, artif, divisorBase, env) {
    if (!artif) return obj;
    // C ref: mkobj.c mksobj_init() calls artifact.c nartifact_exist()
    // directly; a caller's artifactCount hook remains a test seam.
    const artifactCount = env.hooks.artifactCount
        ? env.hooks.artifactCount(env)
        : nartifact_exist(env.state);
    if (!env.random.rn2(divisorBase + 10 * artifactCount))
        return makeArtifact(obj, env, true);
    return obj;
}

// C ref: mkobj.c boxiprobs[]. Probability table for non-ice-box container
// contents, selecting by object class; entries must sum to 100.
const boxiprobs = Object.freeze([
    [18, GEM_CLASS],
    [15, FOOD_CLASS],
    [18, POTION_CLASS],
    [18, SCROLL_CLASS],
    [12, SPBOOK_CLASS],
    [7, COIN_CLASS],
    [6, WAND_CLASS],
    [5, RING_CLASS],
    [1, AMULET_CLASS],
]);

// C ref: mkobj.c mkbox_cnts(). Populates a container with random contents
// when it is first created. Ice boxes receive corpses whose rot, revive,
// and shrink timers are stopped; ordinary boxes select from boxiprobs;
// bags of holding reject magic bags and cancellation wands.
//
// An env.hooks.populateContainer override, when present, replaces the item
// creation loop: it receives (box, count, env) after mkbox_cnts selects the
// count, and is responsible for adding the items. Tests use this to suppress
// or control container contents without scripting every interior RNG draw.
function mkbox_cnts(box, env) {
    const { state, random } = env;

    box.cobj = null;

    let n;
    switch (box.otyp) {
    case ICE_BOX:
        n = 20;
        break;
    case CHEST:
        n = box.olocked ? 7 : 5;
        break;
    case LARGE_BOX:
        n = box.olocked ? 5 : 3;
        break;
    case SACK:
    case OILSKIN_SACK:
        // initial inventory: sack starts out empty
        if (isInitialInventoryPhase(state)) {
            n = 0;
            break;
        }
        // FALLTHROUGH
    case BAG_OF_HOLDING:
        n = 1;
        break;
    default:
        n = 0;
        break;
    }

    const count = random.rn2(n + 1);
    if (!count) return;

    // Allow callers to override the item creation loop.
    const populateHook = env.hooks?.populateContainer;
    if (typeof populateHook === 'function') {
        populateHook(box, count, env);
        return;
    }

    for (let i = count; i > 0; i--) {
        let otmp;
        if (box.otyp === ICE_BOX) {
            otmp = mksobj(CORPSE, true, false, env);
            // Note: setting age to 0 is correct. Age has a different
            // from usual meaning for objects stored in ice boxes. -KAA
            otmp.age = 0;
            if (otmp.timed) {
                stop_timer(ROT_CORPSE, otmp, state, env);
                stop_timer(REVIVE_MON, otmp, state, env);
                stop_timer(SHRINK_GLOB, otmp, state, env);
            }
        } else {
            let tprob = random.rnd(100);
            let selectedClass;
            for (const [prob, oclass] of boxiprobs) {
                tprob -= prob;
                if (tprob <= 0) {
                    selectedClass = oclass;
                    break;
                }
            }
            otmp = mkobj(selectedClass, false, env);

            // handle a couple of special cases
            if (otmp.oclass === COIN_CLASS) {
                // 2.5 x level's usual amount; weight adjusted below
                otmp.quan = random.rnd(level_difficulty(state) + 2)
                    * random.rnd(75);
                otmp.owt = weight(otmp, env);
            } else {
                while (otmp.otyp === ROCK) {
                    otmp.otyp = rnd_class(
                        DILITHIUM_CRYSTAL, LOADSTONE, env);
                    if (otmp.quan > 2) otmp.quan = 1;
                    otmp.owt = weight(otmp, env);
                }
            }
            if (box.otyp === BAG_OF_HOLDING) {
                // Is_mbag(): bag of holding or bag of tricks
                if (otmp.otyp === BAG_OF_HOLDING
                    || otmp.otyp === BAG_OF_TRICKS) {
                    otmp.otyp = SACK;
                    otmp.spe = 0;
                    otmp.owt = weight(otmp, env);
                } else {
                    while (otmp.otyp === WAN_CANCELLATION)
                        otmp.otyp = rnd_class(
                            WAN_LIGHT, WAN_LIGHTNING, env);
                }
            }
        }
        add_to_container(box, otmp, env);
    }
    // caller will update box->owt
}

// C ref: mkobj.c mksobj_init() statue and figurine branches and mksobj()'s
// corpse/statue/figurine finalization; a caller's monsterObject hook remains
// a test seam, and scripts/lifecycle-hook-defaults.test.mjs keeps js/ from
// supplying it.
function initializeResidualMonsterObject(obj, phase, env) {
    return (env.hooks.monsterObject ?? monsterObject)(obj, phase, env);
}

function monsterVital(state, mnum) {
    const vital = state.svm?.mvitals?.[mnum] ?? state.mvitals?.[mnum];
    if (!vital || !Number.isInteger(vital.mvflags))
        throw new Error('monster object creation requires initialized mvitals');
    return vital;
}

function initializeCorpse(obj, env) {
    let attempts = 50;
    do {
        obj.corpsenm = undead_to_corpse(rndmonnum(env));
    } while ((monsterVital(env.state, obj.corpsenm).mvflags & G_NOCORPSE)
             && --attempts > 0);
    if (!attempts) obj.corpsenm = PM_HUMAN;
}

function initializeEgg(obj, env) {
    obj.corpsenm = NON_PM;
    if (!env.random.rn2(3)) {
        for (let attempts = 200; attempts > 0; --attempts) {
            const mnum = can_be_hatched(rndmonnum(env), env);
            if (mnum !== NON_PM && !dead_species(mnum, true, env)) {
                obj.corpsenm = mnum;
                break;
            }
        }
    }
}

function initializeTin(obj, env) {
    obj.corpsenm = NON_PM;
    if (!env.random.rn2(6)) {
        set_tin_variety(obj, SPINACH_TIN, env);
    } else {
        for (let attempts = 200; attempts > 0; --attempts) {
            const mnum = undead_to_corpse(rndmonnum(env));
            if (env.state.mons[mnum].cnutrit
                && !(monsterVital(env.state, mnum).mvflags & G_NOCORPSE)) {
                obj.corpsenm = mnum;
                set_tin_variety(obj, RANDOM_TIN, env);
                break;
            }
        }
    }
    blessorcurse(obj, 10, env);
}

function initializeMonsterFood(obj, env) {
    switch (obj.otyp) {
    case CORPSE:
        initializeCorpse(obj, env);
        break;
    case EGG:
        initializeEgg(obj, env);
        break;
    case TIN:
        initializeTin(obj, env);
        break;
    }
}

// C ref: mkobj.c stone_object_type().
// Potential mimic shapes that should be undone by stone-to-flesh;
// not used for objects that will be transformed when hit by stone-to-flesh.
export function stone_object_type(mappearance) {
    const otyp = mappearance | 0;
    return (otyp === BOULDER || otyp === STATUE || otyp === FIGURINE);
}

// C ref: mkobj.c stone_furniture_type().
// Possible mimic shapes that are affected by stone-to-flesh;
// mappearance for furniture is a display symbol rather than a terrain type.
export function stone_furniture_type(mappearance) {
    const sym = mappearance | 0;
    switch (sym) {
    case S_upstair:
    case S_dnstair:
    case S_brupstair:
    case S_brdnstair:
    case S_altar:
    case S_throne:
    case S_sink: // stone sink is iffy; metal might be more appropriate
        return true;
    default:
        if (sym >= S_vwall && sym <= S_trwall)
            return true;
        break;
    }
    return false;
}

// C ref: mkobj.c set_corpsenm().
export function set_corpsenm(obj, id, env = {}) {
    const normalized = objectEnv(env);
    const { state } = normalized;
    const oldId = obj.corpsenm;
    let when = 0;
    if (obj.timed) {
        if (obj.otyp === EGG)
            when = stop_timer(HATCH_EGG, obj, state);
        else
            obj_stop_timers(obj, state);
    }

    if (obj.otyp === CORPSE && obj.oeaten) {
        const oldNutrition = state.mons[oldId].cnutrit;
        const newNutrition = state.mons[id].cnutrit;
        if (oldNutrition !== newNutrition) {
            obj.oeaten = Math.trunc(
                obj.oeaten * newNutrition / oldNutrition,
            );
        }
    }

    obj.corpsenm = id;
    switch (obj.otyp) {
    case CORPSE:
        start_corpse_timeout(obj, normalized);
        obj.owt = weight(obj, normalized);
        break;
    case FIGURINE:
        if (obj.corpsenm !== NON_PM
            && !dead_species(obj.corpsenm, true, normalized)
            && (obj.where === OBJ_INVENT || obj.where === OBJ_MINVENT)) {
            attach_fig_transform_timeout(obj, normalized);
        }
        obj.owt = weight(obj, normalized);
        break;
    case EGG:
        if (obj.corpsenm !== NON_PM
            && !dead_species(obj.corpsenm, true, normalized)) {
            attach_egg_hatch_timeout(obj, when, normalized);
        }
        break;
    default:
        obj.owt = weight(obj, normalized);
        break;
    }
}

function finalizeCorpse(obj, env) {
    if (obj.corpsenm === NON_PM) {
        obj.corpsenm = undead_to_corpse(rndmonnum(env));
        if (monsterVital(env.state, obj.corpsenm).mvflags
            & (G_NOCORPSE | G_GONE)) {
            obj.corpsenm = env.state.urole.mnum;
        }
    }
    const monster = env.state.mons[obj.corpsenm];
    obj.spe = is_neuter(monster) ? CORPSTAT_NEUTER
        : is_female(monster) ? CORPSTAT_FEMALE
            : is_male(monster) ? CORPSTAT_MALE
                : env.random.rn2(2) ? CORPSTAT_FEMALE : CORPSTAT_MALE;
    set_corpsenm(obj, obj.corpsenm, env);
}

// C ref: mkobj.c item_on_ice() (1443-1472) and the obj_on_ice enum (1434-1441).
// Returns whether an object (or its outermost container) sits on or under ice.
export const NOT_ON_ICE = 0;
export const SET_ON_ICE = 1;
export const BURIED_UNDER_ICE = 2;

export function item_on_ice(item, state = game) {
    let otmp = item;
    // If in a container, it might be nested; find the outermost one since
    // that is the item whose location needs to be checked.
    while (otmp.where === OBJ_CONTAINED)
        otmp = otmp.ocontainer;

    const loc = get_obj_location(otmp, BURIED_TOO, state);
    if (loc) {
        switch (otmp.where) {
        case OBJ_FLOOR:
            if (is_ice(loc.x, loc.y, state))
                return SET_ON_ICE;
            break;
        case OBJ_BURIED:
            if (is_ice(loc.x, loc.y, state))
                return BURIED_UNDER_ICE;
            break;
        default:
            break;
        }
    }
    return NOT_ON_ICE;
}

// C ref: mkobj.c shrink_glob() (1500-1669). Timer callback: reduces the
// glob's weight by 1 each firing, messages about shrinking at key thresholds,
// and destroys the glob when its weight reaches 0. A catch-up path handles
// missed firings after returning to a level.
//
// env carries: state, message (pline function), newsym, and hooks.
export async function shrink_glob(obj, expire_time, env = {}) {
    const state = env.state ?? game;
    const message = env.message ?? (async () => {});
    const globloc = item_on_ice(obj, state);
    const ininv = obj.where === OBJ_INVENT;
    let shrink = false, gone = false, updinv = false;
    const contnr = obj.where === OBJ_CONTAINED ? obj.ocontainer : null;
    let topcontnr = null;
    let old_top_owt = 0;
    const old_owt = obj.owt;

    if (!obj.globby) {
        await impossible(
            `shrink_glob for non-glob [${obj.otyp}: ${simpleonames(obj, state)}]?`,
            state,
        );
        return; /* old timer is gone, don't start a new one */
    }
    /* note: if check_glob() complains about a problem, the " obj " here
       will be replaced in the feedback with info about this glob */
    await check_glob(obj, 'shrink obj ', state);

    /* If shrinkage occurred while on another level, catch up now. */
    if (expire_time < (state.moves ?? 0) && globloc !== BURIED_UNDER_ICE) {
        let delta = Math.trunc(((state.moves ?? 0) - expire_time + 24) / 25);
        const moddelta = 25 - (delta % 25);

        if (globloc === SET_ON_ICE)
            delta = Math.trunc((delta + 2) / 3);

        if (delta >= obj.owt) {
            obj.owt = 0;
            await shrinking_glob_gone(obj, env);
        } else {
            obj.owt -= delta;
            // reduce remaining nutrition by the same percentage
            if (old_owt && obj.oeaten) {
                const percent_reduction = 100 - Math.trunc((obj.owt * 100) / old_owt);
                const oeaten_reduction = Math.trunc((percent_reduction * obj.oeaten + 50) / 100);
                if (oeaten_reduction <= obj.oeaten) obj.oeaten -= oeaten_reduction;
            }
            if (contnr)
                container_weight(contnr, env);
            start_glob_timeout(obj, moddelta, env);
        }
        return;
    }

    /* When on ice, only shrink every third try. If buried under ice,
       don't shrink at all. If actively being eaten, skip. */
    if (eating_glob(obj, state)
        || globloc === BURIED_UNDER_ICE
        || (globloc === SET_ON_ICE && ((state.moves ?? 0) % 3) === 1)) {
        start_glob_timeout(obj, 0, env);
        return;
    }

    /* Format the glob name before shrinking; the hack flag asks xname()
       to include "partly eaten" when appropriate. */
    state.iflags ??= {};
    state.iflags.partly_eaten_hack = true;
    const globnambuf = Yname2(obj, state);
    state.iflags.partly_eaten_hack = false;

    if (obj.owt > 0) {
        const basewt = objectType(obj, state).oc_weight; /* 20 */
        const msgwt = Math.trunc((Math.max(basewt, 1) + 1) / 2); /* 10 */

        shrink = (obj.owt % msgwt) === 0;
        obj.owt -= 1;
        if (obj.oeaten > 1)
            obj.oeaten -= 1;
    }
    gone = !obj.owt;

    if (ininv) {
        if (shrink || gone)
            await message(
                `${globnambuf} ${gone ? 'dissolves completely' : 'shrinks'}.`,
                state,
            );
        updinv = true;
    } else if (contnr) {
        topcontnr = contnr;
        while (topcontnr.where === OBJ_CONTAINED)
            topcontnr = topcontnr.ocontainer;
        old_top_owt = topcontnr.owt;
        container_weight(contnr, env);

        if (topcontnr.where === OBJ_INVENT) {
            if (gone || (shrink && topcontnr.owt !== old_top_owt)
                || near_capacity(state) !== (state.go?.oldcap ?? 0))
                await message(
                    `${Yname2(topcontnr, state)} `
                    + `${topcontnr.owt !== old_top_owt ? 'becomes' : 'seems'}`
                    + `${!gone ? ' slightly' : ''} lighter.`,
                    state,
                );
            updinv = true;
        }
    }

    if (gone) {
        let ox = 0, oy = 0;
        let seeit = false;
        if (obj.where === OBJ_FLOOR) {
            const loc = get_obj_location(obj, 0, state);
            if (loc && cansee(loc.x, loc.y, state)) {
                ox = loc.x;
                oy = loc.y;
                seeit = true;
            }
        }

        await shrinking_glob_gone(obj, env);

        if (seeit) {
            if (typeof env.newsym === 'function')
                await printQueued(env.newsym(ox, oy, env));
            let fadeName = globnambuf;
            if ((ox !== (state.u?.ux ?? -1) || oy !== (state.u?.uy ?? -1))
                && fadeName.startsWith('The '))
                fadeName = strsubst(fadeName, 'The ', 'A ');
            await message(`${fadeName} fades away.`, state);
        }
    } else {
        start_glob_timeout(obj, 0, env);
    }
    if (updinv) {
        update_inventory(env);
        await encumber_msg(state, { message });
    }
}

// C ref: mkobj.c shrinking_glob_gone() (1672-1701). A glob has shrunk to
// nothing; handle owornmask, then delete the glob.
async function shrinking_glob_gone(obj, env = {}) {
    const state = env.state ?? game;
    const owhere = obj.where;

    if (owhere === OBJ_INVENT) {
        if (obj.owornmask) {
            await remove_worn_item(obj, false, state);
            await stop_occupation(state, { message: env.message });
        }
        await useupall(obj, env);
    } else {
        if (owhere === OBJ_MIGRATING) {
            // destination flag overloads owornmask; clear it so obfree()'s
            // check for freeing a worn object doesn't get a false hit
            obj.owornmask = 0;
        } else if (owhere === OBJ_MINVENT) {
            if (obj.owornmask && obj === obj.ocarry?.mw)
                await setmnotwielded(obj.ocarry, obj, env);
        }
        await obj_extract_self(obj, env);
        if (owhere === OBJ_FLOOR)
            maybe_unhide_at(obj.ox, obj.oy, state);
        obfree(obj, null, env);
    }
}

// C ref: mkobj.c maybe_adjust_light() (1703-1736). After a BUC state change,
// adjust the light radius of a light-emitting artifact and message the hero
// about the brightness change.
export async function maybe_adjust_light(obj, old_range, env = {}) {
    const state = env.state ?? game;
    const message = env.message ?? ((text) => ttyPline(text, state));
    const new_range = arti_light_radius(obj, state);
    const delta = new_range - old_range;

    if (delta) {
        // C: obj_adjust_light_radius(obj, new_range) -- void, result discarded
        obj_adjust_light_radius(obj, new_range, state);
        const heroIsBlind = Boolean(
            Blind(state.u),
        );
        if (!heroIsBlind) {
            const loc = get_obj_location(obj, 0, state);
            if (loc) {
                let buf = '';
                if (state.iflags?.last_msg === PLNMSG_OBJ_GLOWS)
                    buf = obj.quan === 1 ? 'It' : 'They';
                else if (carried(obj) || cansee(loc.x, loc.y, state))
                    buf = Yname2(obj, state);
                if (buf) {
                    const much = Math.abs(delta) > 1 ? 'much ' : '';
                    const brightness = delta > 0
                        ? 'brighter' : 'less brightly';
                    await message(
                        `${buf} ${otense(obj, 'shine', state)} ${much}${brightness}.`,
                        state,
                    );
                }
            }
        }
    }
}

// C ref: mkobj.c mksobj_init(). Implemented branches stay local; artifacts,
// nonempty containers, statues, and figurines enter explicit subsystem seams
// rather than consuming guessed RNG.
// C ref: read.c assign_candy_wrapper(); the port hard-codes rn2(12) rather
// than deriving it from the table.
function mksobj_init(obj, artif = false, env = {}) {
    let normalized = objectEnv(env);
    const { random, state } = normalized;
    const type = objectType(obj, state);

    switch (type.oc_class) {
    case WEAPON_CLASS:
        obj.quan = isMultigen(obj, state) ? random.rn1(6, 6) : 1;
        if (!random.rn2(11)) {
            obj.spe = random.rne(3);
            obj.blessed = Boolean(random.rn2(2));
        } else if (!random.rn2(10)) {
            curse(obj, normalized);
            obj.spe = -random.rne(3);
        } else {
            blessorcurse(obj, 10, normalized);
        }
        if (isMultigen(obj, state) && !random.rn2(100))
            obj.opoisoned = true;
        obj = maybeGenerateArtifact(obj, artif, 20, normalized);
        break;

    case FOOD_CLASS:
        obj.oeaten = 0;
        switch (obj.otyp) {
        case CORPSE:
        case EGG:
        case TIN:
            initializeMonsterFood(obj, normalized);
            break;
        case SLIME_MOLD:
            obj.spe = state.context.current_fruit;
            state.flags ??= {};
            state.flags.made_fruit = true;
            break;
        case KELP_FROND:
            obj.quan = random.rnd(2);
            break;
        case CANDY_BAR:
            // read.c candy_wrappers has twelve nonempty entries.
            obj.spe = 1 + random.rn2(12);
            break;
        default:
            break;
        }
        if (isPudding(obj)) {
            obj.globby = true;
            obj.quan = 1;
            obj.owt = type.oc_weight;
            obj.known = true;
            obj.dknown = true;
            obj.corpsenm = PM_GRAY_OOZE
                + (obj.otyp - GLOB_OF_GRAY_OOZE);
            start_glob_timeout(obj, 0, normalized);
        } else if (obj.otyp !== CORPSE
                   && obj.otyp !== MEAT_RING
                   && obj.otyp !== KELP_FROND
                   && !random.rn2(6)) {
            obj.quan = 2;
        }
        break;

    case GEM_CLASS:
        obj.corpsenm = 0;
        if (obj.otyp === LOADSTONE) {
            curse(obj, normalized);
        } else if (obj.otyp === ROCK) {
            obj.quan = random.rn1(6, 6);
        } else if (obj.otyp !== LUCKSTONE && !random.rn2(6)) {
            obj.quan = 2;
        } else {
            obj.quan = 1;
        }
        break;

    case TOOL_CLASS:
        switch (obj.otyp) {
        case TALLOW_CANDLE:
        case WAX_CANDLE:
            obj.spe = 1;
            obj.age = 20 * type.oc_cost;
            obj.lamplit = false;
            obj.quan = 1 + (random.rn2(2) ? random.rn2(7) : 0);
            blessorcurse(obj, 5, normalized);
            break;
        case BRASS_LANTERN:
        case OIL_LAMP:
            obj.spe = 1;
            obj.age = random.rn1(500, 1000);
            obj.lamplit = false;
            blessorcurse(obj, 5, normalized);
            break;
        case MAGIC_LAMP:
            obj.spe = 1;
            obj.lamplit = false;
            blessorcurse(obj, 2, normalized);
            break;
        case CHEST:
        case LARGE_BOX:
            obj.olocked = Boolean(random.rn2(5));
            obj.otrapped = !random.rn2(10);
            obj.tknown = obj.otrapped && !random.rn2(100);
            mkbox_cnts(obj, normalized);
            break;
        case ICE_BOX:
        case SACK:
        case OILSKIN_SACK:
        case BAG_OF_HOLDING:
            mkbox_cnts(obj, normalized);
            break;
        case EXPENSIVE_CAMERA:
        case TINNING_KIT:
        case MAGIC_MARKER:
            obj.spe = random.rn1(70, 30);
            break;
        case CAN_OF_GREASE:
            obj.spe = random.rn1(21, 5);
            blessorcurse(obj, 10, normalized);
            break;
        case CRYSTAL_BALL:
            obj.spe = random.rn1(5, 3);
            blessorcurse(obj, 2, normalized);
            break;
        case HORN_OF_PLENTY:
        case BAG_OF_TRICKS:
            obj.spe = random.rn1(18, 3);
            break;
        case FIGURINE:
            initializeResidualMonsterObject(obj, 'initialize', normalized);
            blessorcurse(obj, 4, normalized);
            break;
        case BELL_OF_OPENING:
            obj.spe = 3;
            break;
        case MAGIC_FLUTE:
        case MAGIC_HARP:
        case FROST_HORN:
        case FIRE_HORN:
        case DRUM_OF_EARTHQUAKE:
            obj.spe = random.rn1(5, 4);
            break;
        default:
            break;
        }
        break;

    case AMULET_CLASS:
        if (obj.otyp === AMULET_OF_YENDOR) {
            state.context ??= {};
            state.context.made_amulet = true;
        }
        if (random.rn2(10)
            && (obj.otyp === AMULET_OF_STRANGULATION
                || obj.otyp === AMULET_OF_CHANGE
                || obj.otyp === AMULET_OF_RESTFUL_SLEEP)) {
            curse(obj, normalized);
        } else {
            blessorcurse(obj, 10, normalized);
        }
        break;

    case VENOM_CLASS:
    case CHAIN_CLASS:
    case BALL_CLASS:
    case COIN_CLASS:
        break;

    case POTION_CLASS:
    case SCROLL_CLASS:
        // MAIL_STRUCTURES is unconditional in NetHack 5.0 global.h.
        if (obj.otyp !== SCR_MAIL)
            blessorcurse(obj, 4, normalized);
        break;

    case SPBOOK_CLASS:
        obj.usecount = 0;
        blessorcurse(obj, 17, normalized);
        break;

    case ARMOR_CLASS:
        if (random.rn2(10)
            && (obj.otyp === FUMBLE_BOOTS
                || obj.otyp === LEVITATION_BOOTS
                || obj.otyp === HELM_OF_OPPOSITE_ALIGNMENT
                || obj.otyp === GAUNTLETS_OF_FUMBLING
                || !random.rn2(11))) {
            curse(obj, normalized);
            obj.spe = -random.rne(3);
        } else if (!random.rn2(10)) {
            obj.blessed = Boolean(random.rn2(2));
            obj.spe = random.rne(3);
        } else {
            blessorcurse(obj, 10, normalized);
        }
        obj = maybeGenerateArtifact(obj, artif, 40, normalized);
        if (state.urole?.filecode === 'Sam'
            && obj.otyp === SPLINT_MAIL
            && (Math.trunc(state.moves ?? 0) <= 1 || inQuest(state))) {
            obj.oerodeproof = true;
            obj.rknown = true;
        }
        break;

    case WAND_CLASS:
        if (obj.otyp === WAN_WISHING)
            obj.spe = 1;
        else if (obj.otyp === WAN_STASIS)
            obj.spe = random.rn1(4, 3);
        else
            obj.spe = random.rn1(5, type.oc_dir === NODIR ? 11 : 4);
        blessorcurse(obj, 17, normalized);
        obj.recharged = 0;
        break;

    case RING_CLASS:
        if (type.oc_charged) {
            blessorcurse(obj, 3, normalized);
            if (random.rn2(10)) {
                if (random.rn2(10) && bcsign(obj))
                    obj.spe = bcsign(obj) * random.rne(3);
                else
                    obj.spe = random.rn2(2) ? random.rne(3) : -random.rne(3);
            }
            if (!obj.spe)
                obj.spe = random.rn2(4) - random.rn2(3);
            if (obj.spe < 0 && random.rn2(5))
                curse(obj, normalized);
        } else if (random.rn2(10)
                   && (obj.otyp === RIN_TELEPORTATION
                       || obj.otyp === RIN_POLYMORPH
                       || obj.otyp === RIN_AGGRAVATE_MONSTER
                       || obj.otyp === RIN_HUNGER
                       || !random.rn2(9))) {
            curse(obj, normalized);
        }
        break;

    case ROCK_CLASS:
        if (obj.otyp === STATUE)
            initializeResidualMonsterObject(obj, 'initialize', normalized);
        break;

    default:
        throw new RangeError(
            `mksobj_init: unsupported class ${type.oc_class} for otyp ${obj.otyp}`,
        );
    }

    mkobj_erosions(obj, normalized);
    if (obj.oartifact) {
        // C ref: mkobj.c mksobj_init():1173 calls artifact.c permapoisoned().
        const poisoned = normalized.hooks.isPermanentlyPoisoned
            ? normalized.hooks.isPermanentlyPoisoned(obj, normalized)
            : permapoisoned(obj);
        if (poisoned) obj.opoisoned = true;
    }
    return obj;
}

// C ref: mkobj.c mksobj().
export function mksobj(otyp, init = true, artif = false, env = {}) {
    const normalized = objectEnv(env);
    const type = objectType(otyp, normalized.state);
    let obj = newObject({
        age: Math.max(Math.trunc(normalized.state.moves ?? 0), 1),
        o_id: next_ident(normalized),
        quan: 1,
        oclass: type.oc_class,
        otyp,
        where: OBJ_FREE,
        corpsenm: NON_PM,
        lua_ref_cnt: 0,
        pickup_prev: false,
    });
    unknow_object(obj, normalized.state);

    if (init)
        obj = mksobj_init(obj, artif, normalized);

    // The source deliberately routes every non-oil potion through the
    // POT_WATER finalization case so the fromsink/corpsenm union becomes 0.
    const finalType = obj.oclass === POTION_CLASS && obj.otyp !== POT_OIL
        ? POT_WATER
        : obj.otyp;
    switch (finalType) {
    case STATUE:
    case FIGURINE:
        initializeResidualMonsterObject(obj, 'finalize', normalized);
        break;
    case CORPSE:
        finalizeCorpse(obj, normalized);
        break;
    case EGG:
        set_corpsenm(obj, obj.corpsenm, normalized);
        break;
    case BOULDER:
        obj.next_boulder = 0;
        break;
    case POT_OIL:
        obj.age = MAX_OIL_IN_FLASK;
        obj.fromsink = 0;
        break;
    case POT_WATER:
        obj.fromsink = 0;
        break;
    case LEASH:
        obj.leashmon = 0;
        break;
    case SPE_NOVEL: {
        obj.novelidx = -1;
        const named = noveltitle(obj.novelidx, normalized);
        obj.novelidx = named.novelidx;
        obj.oextra ??= {};
        obj.oextra.oname = named.title;
        break;
    }
    default:
        break;
    }

    if (type.oc_unique && !obj.oartifact)
        obj = makeArtifact(obj, normalized, false);
    obj.owt = weight(obj, normalized);
    return obj;
}

export function rnd_class(first, last, env = {}) {
    const normalized = objectEnv(env);
    const catalog = objectCatalog(normalized.state);
    if (last > first) {
        let sum = 0;
        for (let index = first; index <= last; ++index)
            sum += catalog[index].oc_prob;
        if (!sum)
            return normalized.random.rn1(last - first + 1, first);

        let choice = normalized.random.rnd(sum);
        for (let index = first; index <= last; ++index) {
            choice -= catalog[index].oc_prob;
            if (choice <= 0) return index;
        }
    }
    return first === last ? first : 0;
}

function randomObjectClass(env) {
    const probabilities = isRogueLevel(env.state)
        ? ROGUE_PROBS
        : inHell(env.state)
            ? HELL_PROBS
            : MKOBJ_PROBS;
    let choice = env.random.rnd(100);
    for (const [probability, objectClass] of probabilities) {
        choice -= probability;
        if (choice <= 0) return objectClass;
    }
    throw new RangeError('mkobj: random class probabilities did not total 100');
}

// C ref: mkobj.c mkobj(). init_objects() must already have populated bases
// and probability totals; failing that precondition is preferable to silently
// drawing from the unshuffled generated templates.
export function mkobj(oclass, artif = false, env = {}) {
    const normalized = objectEnv(env);
    const { state, random } = normalized;
    const catalog = objectCatalog(state);
    const bases = state.svb?.bases;
    const totals = state.go?.oclass_prob_totals;
    if (!Array.isArray(bases) || !Array.isArray(totals))
        throw new Error('mkobj requires init_objects()');

    if (oclass === RANDOM_CLASS)
        oclass = randomObjectClass(normalized);

    let otyp;
    if (oclass === SPBOOK_NO_NOVEL) {
        otyp = rnd_class(bases[SPBOOK_CLASS], SPE_BLANK_PAPER, normalized);
        oclass = SPBOOK_CLASS;
    } else {
        let probability = random.rnd(totals[oclass]);
        otyp = bases[oclass];
        while ((probability -= catalog[otyp].oc_prob) > 0)
            ++otyp;
    }

    // mkobj.c mkobj():295-298
    if (catalog[otyp]?.oc_class !== oclass || !OBJ_NAME(catalog[otyp], state)) {
        sync_impossible(`probtype error, oclass=${oclass} i=${otyp}`, state);
        otyp = bases[oclass];
    }
    return mksobj(otyp, true, artif, normalized);
}

function floorObjectGrid(state) {
    const grid = state.level?.objects;
    if (!Array.isArray(grid)
        || grid.length !== COLNO
        || !grid.every((column) => Array.isArray(column)
            && column.length === ROWNO)) {
        throw new Error('floor object operations require a GameMap object grid');
    }
    return grid;
}

// C ref: mkobj.c costly_alteration(). Preserve its carried/free unpaid path,
// floor-shop check, wording, knowledge update and billing order.
const alterationVerbs = [
    'cancel', 'drain', 'uncharge', 'unbless', 'uncurse', 'disenchant',
    'degrade', 'dilute', 'erase', 'burn', 'neutralize', 'destroy', 'splatter',
    'bite', 'open', 'break the lock on', 'rust', 'rot', 'tarnish', 'crack',
];

export function costly_alteration(obj, alterType, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    if (!Number.isInteger(alterType) || alterType < 0
        || alterType >= alterationVerbs.length) {
        // C: impossible("invalid alteration type (%d)", alter_type)
        // (mkobj.c 761), then alter_type = 0.
        return impossible(`invalid alteration type (${alterType})`, state)
            .then(() => costly_alteration(obj, 0, normalized));
    }

    let ox = 0;
    let oy = 0;
    let objroom = '';
    let shkp = null;
    if (obj.where === OBJ_INVENT || obj.where === OBJ_MINVENT
        || obj.where === OBJ_FREE) {
        // OBJ_FREE includes an unpaid crysknife before place_object() or
        // add_to_container() gives it its new location.
        if (!obj.unpaid) return;
    } else {
        const location = get_obj_location(obj, CONTAINED_TOO, state);
        if (location) {
            ox = location.x;
            oy = location.y;
        } else {
            ox = state.u.ux;
            oy = state.u.uy;
        }
        if (!costly_spot(ox, oy, state)) return;
        objroom = in_rooms(ox, oy, SHOPBASE, state)[0] ?? '';
        const owner = { value: null };
        if (!billable(owner, obj, objroom, false, state)) return;
        shkp = owner.value;
    }

    const those = obj.quan === 1 ? 'that' : 'those';
    const them = obj.quan === 1 ? 'it' : 'them';
    const learnBknown = alterType === COST_UNCURS || alterType === COST_UNBLSS;
    if (learnBknown) obj.bknown = true;

    if (obj.where === OBJ_FREE || obj.where === OBJ_INVENT) {
        if (shkp) set_voice(shkp, 0, 80, 0, state);
        return verbalize(
            `You ${alterationVerbs[alterType]} ${those} ${simpleonames(obj, state)}, you pay for ${them}!`,
            state,
            { message: normalized.message ?? ttyPline },
        ).then(() => bill_dummy_object(obj, normalized));
    } else if (obj.where === OBJ_FLOOR) {
        if (costly_spot(state.u.ux, state.u.uy, state)
            && objroom === Math.trunc(state.u.ushops?.[0] ?? 0)) {
            if (shkp) set_voice(shkp, 0, 80, 0, state);
            return verbalize(
                `You ${alterationVerbs[alterType]} ${those}, you pay for ${them}!`,
                state,
                { message: normalized.message ?? ttyPline },
            ).then(() => bill_dummy_object(obj, normalized));
        } else {
            return stolen_value(obj, ox, oy, false, false, state);
        }
    }
}

// C ref: do.c obj_no_longer_held(). Contents are released before their
// container, and erosion-proof crysknives alone consume the rn2(10) draw.
export function obj_no_longer_held(obj, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    let random;

    const releaseSelf = (current) => {
        if (current.otyp !== CRYSKNIFE) return;
        if (current.oerodeproof) {
            random ??= sourceRandom(normalized);
            if (random.rn2(10)) return;
        }
        const transform = () => {
            current.otyp = WORM_TOOTH;
            current.oerodeproof = false;
        };
        if (!state.context?.mon_moving && !state.program_state?.gameover) {
            const billing = costly_alteration(current, COST_DEGRD, normalized);
            if (billing && typeof billing.then === 'function')
                return billing.then(transform);
        }
        transform();
    };
    const releaseContents = (current, contents = current.cobj) => {
        while (contents) {
            const next = contents.nobj;
            const result = release(contents);
            if (result && typeof result.then === 'function')
                return result.then(() => releaseContents(current, next));
            contents = next;
        }
        return releaseSelf(current);
    };
    const release = (current) => current && releaseContents(current);

    return release(obj);
}

// C ref: mkobj.c place_object(). This owns the two source floor indexes: the
// per-square nexthere pile and the level-wide nobj chain. New non-boulders go
// below consecutive boulders so the pile head remains the displayed boulder.
export function place_object(obj, x, y, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    // mkobj.c place_object():2309-2321 reports a spot that fails isok()
    // through panic() when it lies outside the level arrays and through
    // impossible() otherwise (column 0), and then places the object there.
    if (!Number.isInteger(x) || !Number.isInteger(y)
        || x < 0 || x >= COLNO || y < 0 || y >= ROWNO) {
        throw new RangeError(`place_object: off-map location <${x},${y}>`);
    }
    if (!isok(x, y)) sync_impossible(
        `place_object: "${safe_typename(obj.otyp, env.state ?? game)}" [${obj.where}] off map <${x},${y}>`,
        env.state ?? game);
    if (obj.where !== OBJ_FREE)
        throw new Error(`place_object: object where=${obj.where}, expected free`);
    // C ref: mkobj.c place_object():2331-2334, `block_point(x, y)` for a
    // boulder; a caller's blockPoint hook remains a test seam, and
    // scripts/lifecycle-hook-defaults.test.mjs keeps js/ from supplying it.
    // block_point() takes the state, not this lifecycle env: passed the env,
    // vision_reset() would find no level on it and return in silence.
    const oldHead = floorObjectGrid(state)[x][y];
    const blockPoint = obj.otyp === BOULDER && oldHead?.otyp !== BOULDER
        ? (normalized.hooks.blockPoint
            ?? ((bx, by, placeEnv) => block_point(bx, by, placeEnv.state)))
        : null;

    const insert = () => {
        const grid = floorObjectGrid(state);
        let pile = grid[x][y];
        if (pile?.otyp === BOULDER && obj.otyp !== BOULDER) {
            while (pile.nexthere?.otyp === BOULDER) pile = pile.nexthere;
            obj.nexthere = pile.nexthere;
            pile.nexthere = obj;
        } else {
            obj.nexthere = pile;
            grid[x][y] = obj;
        }

        obj.ox = x;
        obj.oy = y;
        obj.where = OBJ_FLOOR;
        // mkobj.c:2374-2377: placed outside a shop, no_charge no longer
        // applies. level_status.shkready keeps the shop tests from running
        // before the level's shopkeepers are known. A test's hand-built
        // state without level_status reads it as C's zero.
        if (state.level_status?.shkready && obj.no_charge
            && !costly_spot(x, y, state)
            && !costly_adjacent(find_objowner(obj, x, y, state), x, y, state))
            obj.no_charge = 0;
        obj.nobj = state.level.objlist ?? null;
        state.level.objlist = obj;
        // block_point rebuilds from the floor grid, so run it after insertion.
        // Its C first-boulder guard uses the pile head captured before insertion.
        if (blockPoint) blockPoint(x, y, normalized);
        if (obj.timed) obj_timer_checks(obj, x, y, 0, normalized);
        return obj;
    };
    // objects read back from a level file were already on the floor, so a
    // fixed crysknife gets no new chance to revert
    const released = state.program_state?.in_getlev
        ? null : obj_no_longer_held(obj, normalized);
    return released && typeof released.then === 'function'
        ? released.then(insert) : insert();
}

function objectLocationIsIce(x, y, state) {
    const location = state.level?.at(x, y);
    return location?.typ === ICE
        || (location?.typ === DRAWBRIDGE_UP
            && ((location.flags ?? 0) & DB_UNDER) === DB_ICE);
}

// C ref: mkobj.c ROT_ICE_ADJUSTMENT (2391), "rotting on ice takes 2 times as
// long". obj_timer_checks() below multiplies a pending timeout by it.
const ROT_ICE_ADJUSTMENT = 2;

// C ref: mkobj.c peek_at_iced_corpse_age() (2422-2438). The age a rot
// calculation should use: a corpse resting on ice has aged at half speed, so
// the stored age is moved forward by the half of the elapsed time that did not
// count. "must be same as obj_timer_checks() for off ice".
export function peek_at_iced_corpse_age(otmp, state = game) {
    let retval = Math.trunc(otmp.age ?? 0);

    if (otmp.otyp === CORPSE && otmp.on_ice) {
        /* Adjust the age; must be same as obj_timer_checks() for off ice */
        const age = Math.trunc(state.moves ?? 0) - Math.trunc(otmp.age ?? 0);
        retval += Math.trunc(age * (ROT_ICE_ADJUSTMENT - 1)
            / ROT_ICE_ADJUSTMENT);
    }
    return retval;
}

// C ref: mkobj.c obj_timer_checks(). Corpse rot and revival timers run at
// half speed on ice; moving a corpse onto or off ice adjusts both its pending
// timeout and age so later source calculations see the same elapsed time.
export function obj_timer_checks(obj, x, y, force = 0, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const onFloor = obj.where === OBJ_FLOOR;
    const buried = obj.where === OBJ_BURIED;
    const onIce = (onFloor || buried) && objectLocationIsIce(x, y, state);

    let action = ROT_CORPSE;
    let timeLeft = 0;
    let restartTimer = false;

    if (obj.otyp === CORPSE && onIce) {
        timeLeft = stop_timer(action, obj, state, rawEnv);
        if (timeLeft === 0) {
            action = REVIVE_MON;
            timeLeft = stop_timer(action, obj, state, rawEnv);
        }
        if (timeLeft !== 0) {
            // C's integer bitfield: recharged, which Livesnap writes as the
            // integer rechargeCount (FIELDS 7.1).
            obj.on_ice = 1;
            timeLeft *= 2;
            restartTimer = true;
            const age = Math.trunc(state.moves ?? 0)
                - Math.trunc(obj.age ?? 0);
            obj.age = Math.trunc(state.moves ?? 0) - age * 2;
        }
    } else if (force < 0
        || (obj.otyp === CORPSE && obj.on_ice && !onIce)) {
        timeLeft = stop_timer(action, obj, state, rawEnv);
        if (timeLeft === 0) {
            action = REVIVE_MON;
            timeLeft = stop_timer(action, obj, state, rawEnv);
        }
        if (timeLeft !== 0) {
            obj.on_ice = 0;
            timeLeft = Math.trunc(timeLeft / 2);
            restartTimer = true;
            const age = Math.trunc(state.moves ?? 0)
                - Math.trunc(obj.age ?? 0);
            obj.age += Math.trunc(age / 2);
        }
    }

    if (restartTimer)
        start_timer(timeLeft, TIMER_OBJECT, action, obj, state);
}

// C ref: mkobj.c obj_ice_effects(). Terrain changes recheck every timed floor
// object at the square and, when requested, every timed buried object there.
export function obj_ice_effects(x, y, doBuried, rawEnv = {}) {
    const state = rawEnv.state ?? game;
    const grid = floorObjectGrid(state);

    for (let obj = grid[x][y]; obj; obj = obj.nexthere) {
        if (obj.timed) obj_timer_checks(obj, x, y, 0, rawEnv);
    }
    if (doBuried) {
        for (let obj = state.level.buriedobjlist; obj; obj = obj.nobj) {
            if (obj.ox === x && obj.oy === y && obj.timed)
                obj_timer_checks(obj, x, y, 0, rawEnv);
        }
    }
}

// C ref: mkobj.c remove_object(). Removes a floor object from both the
// per-square nexthere pile and the level-wide nobj list.
export function remove_object(obj, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    if (!obj || typeof obj !== 'object')
        throw new TypeError('remove_object requires an object');
    if (obj.where !== OBJ_FLOOR) {
        throw new Error(
            `remove_object: object where=${obj.where}, expected floor`,
        );
    }
    const { ox: x, oy: y } = obj;
    if (!Number.isInteger(x) || !Number.isInteger(y)
        || x < 0 || x >= COLNO || y < 0 || y >= ROWNO) {
        throw new RangeError(`remove_object: off-map location <${x},${y}>`);
    }

    const grid = floorObjectGrid(state);
    // mkobj.c remove_object():2518 calls vision.c recalc_block_point() for a
    // boulder leaving its square. A test may supply the hook to observe the
    // call; game code relies on this default. The hook takes the lifecycle
    // env, which has the state that recalc_block_point() needs.
    const recalcBlockPoint = obj.otyp === BOULDER
        ? (normalized.hooks.recalcBlockPoint
            ?? ((bx, by, removeEnv) =>
                recalc_block_point(bx, by, removeEnv.state)))
        : null;

    // C ref: mkobj.c remove_object() calls extract_nexthere() then
    // extract_nobj().
    grid[x][y] = extract_nexthere(obj, grid[x][y]);
    state.level.objlist = extract_nobj(obj, state.level.objlist ?? null);

    if (recalcBlockPoint) recalcBlockPoint(x, y, normalized);
    if (obj.timed) obj_timer_checks(obj, x, y, 0, normalized);
    return obj;
}

// C ref: mkobj.c recreate_pile_at() (2371-2389). Tear down the object pile at
// <x,y> and rebuild it so that place_object() forces boulders to the top.
export function recreate_pile_at(x, y, env = {}) {
    const normalized = lifecycleEnv(env);
    const { state } = normalized;
    const grid = floorObjectGrid(state);

    let reversed = null;

    // Remove all objects at <x,y>, saving a reversed temporary list.
    let otmp = grid[x][y];
    while (otmp) {
        const nextObj = otmp.nexthere;
        remove_object(otmp, normalized);
        otmp.nobj = reversed;
        reversed = otmp;
        otmp = nextObj;
    }

    // Pile at <x,y> is now empty; create new one, re-reversing to restore
    // original order; place_object() handles making boulders be on top.
    const restore = (current) => {
        while (current) {
            const nextObj = current.nobj;
            current.nobj = null; // obj.where is OBJ_FREE
            const placement = place_object(current, x, y, normalized);
            if (placement && typeof placement.then === 'function')
                return placement.then(() => restore(nextObj));
            current = nextObj;
        }
    };
    return restore(reversed);
}

// C ref: mkobj.c extract_nobj() (2596-2615). Remove obj from a chain linked
// through nobj. Since JavaScript cannot modify a head pointer in place, the
// caller must assign the returned value back to the chain head. Sets
// obj.where = OBJ_FREE and obj.nobj = null.
export function extract_nobj(obj, head) {
    let prev = null;
    for (let curr = head; curr; curr = curr.nobj) {
        if (curr === obj) {
            if (prev) prev.nobj = curr.nobj;
            else head = curr.nobj;
            obj.where = OBJ_FREE;
            obj.nobj = null;
            return head;
        }
        prev = curr;
    }
    throw new Error('extract_nobj: object lost');
}

// C ref: mkobj.c extract_nexthere() (2623-2647). Remove obj from a chain
// linked through nexthere. Returns the new head. Does not set obj.where;
// the C comment says this function is expected to be called in tandem with
// extract_nobj, which does set it.
export function extract_nexthere(obj, head) {
    let prev = null;
    for (let curr = head; curr; curr = curr.nexthere) {
        if (curr === obj) {
            if (prev) prev.nexthere = curr.nexthere;
            else head = curr.nexthere;
            obj.nexthere = null;
            return head;
        }
        prev = curr;
    }
    throw new Error('extract_nexthere: object lost');
}

// C ref: mkobj.c add_to_migration() (2697-2717), written once as
// add_to_migration_steps() (js/source_steps.js). Transfers a free object to
// the gm.migrating_objs chain, recording the level it came from. An unpaid
// object is reported through impossible() first; the caller should have
// changed it to stolen.
function* add_to_migration_steps(obj, state) {
    if (obj.where !== OBJ_FREE)
        throw new Error(
            `add_to_migration: obj where=${obj.where}, not free`,
        );

    if (obj.unpaid) {
        yield new ImpossibleCall('unpaid object migrating to another level?'
            + ` [${simpleonames(obj, state)}]`);
    }
    obj.no_charge = 0; // was only relevant while inside a shop

    // lock picking context becomes stale if it's for this object
    if (isContainer(obj))
        maybe_reset_pick(obj, state);

    obj.where = OBJ_MIGRATING;
    state.gm ??= {};
    obj.nobj = state.gm.migrating_objs ?? null;
    obj.omigr_from_dnum = state.u.uz.dnum;
    obj.omigr_from_dlevel = state.u.uz.dlevel;
    state.gm.migrating_objs = obj;
}

// add_to_migration() for a caller that cannot wait: sync_impossible() queues
// the report and the transfer goes on as in C.
export function add_to_migration(obj, state = game) {
    finish_steps(add_to_migration_steps(obj, state), sync_impossible, state);
}

// add_to_migration() for a caller that can wait on the result: it prints
// the report where C makes it.
export function add_to_migration_async(obj, state = game, env = {}) {
    return finish_steps(add_to_migration_steps(obj, state),
        impossible_printer(state, env));
}

// C ref: invent.c g_at().
export function g_at(x, y, state = game) {
    const grid = floorObjectGrid(state);
    for (let obj = grid[x]?.[y] ?? null; obj; obj = obj.nexthere) {
        if (obj.oclass === COIN_CLASS) return obj;
    }
    return null;
}

// C ref: mkobj.c mksobj_at() and mkobj_at().
export function mksobj_at(otyp, x, y, init = true, artif = false, env = {}) {
    const normalized = objectEnv(env);
    return place_object(
        mksobj(otyp, init, artif, normalized),
        x,
        y,
        normalized,
    );
}

export function mkobj_at(oclass, x, y, artif = false, env = {}) {
    const normalized = objectEnv(env);
    return place_object(mkobj(oclass, artif, normalized), x, y, normalized);
}

// C ref: mkobj.c mksobj_migr_to_species(). Used for extra orctown loot.
export function mksobj_migr_to_species(otyp, mflags2, init = true, artif = false, env = {}) {
    const normalized = objectEnv(env);
    const otmp = mksobj(otyp, init, artif, normalized);
    add_to_migration(otmp, normalized.state);
    otmp.owornmask = MIGR_TO_SPECIES;
    otmp.migr_species = mflags2;
    return otmp;
}

// C ref: mkobj.c mkgold(). Existing floor gold absorbs the new amount without
// allocating another object, which also means that next_ident() consumes no
// PRNG draw on a repeated fill of the same square.
export function mkgold(amount, x, y, env = {}) {
    const normalized = objectEnv(env);
    const { random, state } = normalized;
    let gold = g_at(x, y, state);
    if (amount <= 0) {
        const divisor = Math.max(12 - depth(state.u?.uz, state), 2);
        const multiplier = random.rnd(Math.trunc(30 / divisor));
        amount = 1 + random.rnd(level_difficulty(state) + 2) * multiplier;
    }
    if (gold) {
        gold.quan += amount;
    } else {
        gold = mksobj_at(GOLD_PIECE, x, y, true, false, normalized);
        gold.quan = amount;
    }
    gold.owt = weight(gold, normalized);
    return gold;
}

// C ref: mkobj.c fixup_oil() (2025-2049). Adjust a potion's age when its
// otyp changes to or from POT_OIL, because oil potions store remaining burn
// time in age rather than the creation turn.
export function fixup_oil(potion, source, env = {}) {
    const state = env.state ?? game;
    if (potion.otyp === POT_OIL) {
        if (source && source.otyp === POT_OIL) {
            // source is already oil; copy its remaining burn time
            potion.age = source.age;
        } else {
            // non-oil becoming oil; set full burn time
            potion.age = MAX_OIL_IN_FLASK;
        }
    } else if (source && source.otyp === POT_OIL) {
        // oil becoming non-oil; restore absolute age (creation turn)
        if (potion.age === source.age)
            potion.age = Math.trunc(state.moves ?? 0);
        // partly used oil marks the result as diluted
        if (source.age < MAX_OIL_IN_FLASK)
            potion.odiluted = 1;
    }
}

// C ref: mkobj.c corpse_revive_type() (2129-2141). Return the monster index
// a corpse would revive as: the stored traits species if saved, else the
// corpse's corpsenm.
export function corpse_revive_type(obj) {
    let revivetype = obj.corpsenm;
    // has_omonst: obj->oextra && OMONST(obj)
    if (obj.oextra?.omonst) {
        const mtmp = get_mtraits(obj, false);
        if (mtmp) {
            revivetype = mtmp.mnum;
        }
    }
    return revivetype;
}

// C ref: mkobj.c obj_attach_mid() (2147-2155). Attach a monster id to an
// object so that the two stay associated (e.g. a ghost corpse on the bones
// level).
export function obj_attach_mid(obj, mid) {
    if (!mid || !obj)
        return null;
    // C: newomid(obj); OMID(obj) = mid;
    newomid(obj);
    obj.oextra.omid = mid;
    return obj;
}

// C ref: mkobj.c dealloc_obj_real() (2815-2827). In C, this releases oextra,
// zeros the struct, and calls free(). The JS port uses garbage collection,
// and the existing dealloc_obj() already clears oextra and sets
// where = OBJ_DELETED. This function is a no-op in JS; it exists to complete
// the C file's function list.
export function dealloc_obj_real(_obj) {
    // JS garbage collection handles deallocation.
}

// C ref: mkobj.c dobjsfree() (2831-2843). In C, this walks go.objs_deleted
// and calls dealloc_obj_real() on each. The JS port's dealloc_obj() does not
// queue objects into go.objs_deleted (it marks them OBJ_DELETED and lets GC
// reclaim them), so this function has nothing to process.
export function dobjsfree(_state) {
    // JS garbage collection handles deallocation; no deferred-free queue exists.
}

// ── Sanity-check functions (wizard mode only) ──
//
// mkobj.c's object sanity checks run from wizcmds.c sanity_check() when the
// wizard-mode `sanity_check` option or the debug fuzzer is on. They report
// problems through insane_object() and impossible(); fmt_ptr() prints the
// "<ptr>"/"<null>" spelling that the recorder's patch 007 gives it.

// C ref: mkobj.c pline formats for insane_object() (2940-2945).
const ofmt0 = '%s obj %s %s: %s';
const ofmt3 = '%s [not null] %s %s: %s';
const mfmt1 = '%s obj %s %s (%s)';
const mfmt2 = '%s obj %s %s (%s) *not*';

// The C formats above take only %s conversions; fill them in order, without
// rescanning the substituted text, as Sprintf() does.
function format_s(fmt, ...args) {
    let next = 0;
    return fmt.replace(/%[s%]/g, (spec) => (spec === '%%'
        ? '%' : String(args[next++])));
}

const hex08 = (mask) => (mask >>> 0).toString(16).padStart(8, '0');

// C ref: mkobj.c obj_state_names[] (3289-3293).
const OBJ_STATE_NAMES = [
    'free', 'floor', 'contained', 'invent',
    'minvent', 'migrating', 'buried', 'onbill',
    'luafree', 'deleted',
];

// C ref: mkobj.c where_name() (3296-3311). Returns a human-readable name
// for an object's location state. Pure function.
export function where_name(obj) {
    if (!obj) return 'nowhere';
    const where = obj.where;
    if (where < 0 || where >= NOBJ_STATES || !OBJ_STATE_NAMES[where])
        return `unknown[${where}]`;
    return OBJ_STATE_NAMES[where];
}

// C ref: mkobj.c obj_sanity_check() (2947-3029). Checks all object lists
// for consistency. go.objs_deleted is always empty here: dealloc_obj()
// frees at once rather than queueing for dobjsfree(), which C runs before
// sanity_check() in moveloop_core(), so that list is empty in C too.
export async function obj_sanity_check(state = game) {
    await objlist_sanity(state.level.objlist ?? null, OBJ_FLOOR,
        'floor sanity', state);

    /* check that the map's record of floor objects is consistent;
       those objects should have already been sanity checked via
       the floor list so container contents are skipped here */
    for (let x = 0; x < COLNO; x++)
        for (let y = 0; y < ROWNO; y++) {
            const otop = state.level.objects[x][y];
            let prevo = null;
            for (let obj = otop; obj; prevo = obj, obj = prevo.nexthere) {
                /* <ox,oy> should match <x,y>; <0,*> should always be empty */
                if (obj.where !== OBJ_FLOOR || x === 0
                    || obj.ox !== x || obj.oy !== y) {
                    const at_fmt = `%s obj@<${x},${y}> %s %s:`
                        + ` %s@<${obj.ox},${obj.oy}>`;
                    await insane_object(obj, at_fmt, 'location sanity', null,
                        state);

                /* when one or more boulders are present, they should always
                   be at the top of their pile; also never in water or lava */
                } else if (obj.otyp === BOULDER) {
                    if (prevo && prevo.otyp !== BOULDER) {
                        const at_fmt = `%s boulder@<${x},${y}> %s %s:`
                            + ' not on top';
                        await insane_object(obj, at_fmt, 'boulder sanity',
                            null, state);
                    }
                    if (is_pool_or_lava(x, y, state)) {
                        const at_fmt = `%s boulder@<${x},${y}> %s %s:`
                            + ` on/in ${is_pool(x, y, state) ? 'water' : 'lava'}`;
                        await insane_object(obj, at_fmt, 'boulder sanity',
                            null, state);
                    }
                }
            }
        }

    await objlist_sanity(state.invent ?? null, OBJ_INVENT, 'invent sanity',
        state);
    await objlist_sanity(state.gm?.migrating_objs ?? null, OBJ_MIGRATING,
        'migrating sanity', state);
    await objlist_sanity(state.level.buriedobjlist ?? null, OBJ_BURIED,
        'buried sanity', state);
    await objlist_sanity(state.gb?.billobjs ?? null, OBJ_ONBILL,
        'bill sanity', state);
    await objlist_sanity(state.go?.objs_deleted ?? null, OBJ_DELETED,
        'deleted object sanity', state);

    await mon_obj_sanity(state.level.monlist, 'minvent sanity', state);
    await mon_obj_sanity(state.gm?.migrating_mons ?? null,
        'migrating minvent sanity', state);
    /* monsters temporarily in transit;
       they should have arrived with hero by the time we get called */
    if (state.gm?.mydogs) {
        await impossible('gm.mydogs sanity [not empty]', state);
        await mon_obj_sanity(state.gm.mydogs, 'mydogs minvent sanity', state);
    }

    /* objects temporarily freed from invent/floor lists;
       they should have arrived somewhere by the time we get called */
    if (state.gt?.thrownobj)
        await insane_object(state.gt.thrownobj, ofmt3, 'thrownobj sanity',
            null, state);
    if (state.gk?.kickedobj)
        await insane_object(state.gk.kickedobj, ofmt3, 'kickedobj sanity',
            null, state);
    /* returning_missile temporarily remembers thrownobj and should be
       Null in between moves; C reports gk.kickedobj here */
    if (state.iflags?.returning_missile)
        await insane_object(state.gk?.kickedobj ?? null, ofmt3,
            'returning_missile sanity', null, state);
    /* gc.current_wand isn't removed from invent while in use, but should
       be Null between moves when we're called */
    if (state.current_wand)
        await insane_object(state.current_wand, ofmt3, 'current_wand sanity',
            null, state);
}

// C ref: mkobj.c objlist_sanity() (3031-3130). Sanity check for objects on
// a specified list (fobj, invent, and so on).
export async function objlist_sanity(objlist, wheretype, mesg, state = game) {
    for (let obj = objlist; obj; obj = obj.nobj) {
        if (obj.where !== wheretype)
            await insane_object(obj, ofmt0, mesg, null, state);
        if (obj.where === OBJ_INVENT && obj.how_lost !== LOST_NONE) {
            const lostbuf = `how_lost=${obj.how_lost} obj in inventory!`;
            await insane_object(obj, ofmt0, lostbuf, null, state);
        }
        if (hasContents(obj)) {
            if (wheretype === OBJ_ONBILL)
                /* containers on shop bill should always be empty */
                await insane_object(obj,
                    '%s obj contains something! %s %s: %s', mesg, null,
                    state);
            await check_contained(obj, mesg, state);
        }
        if (obj.unpaid || obj.no_charge)
            await shop_obj_sanity(obj, mesg, state);
        if (obj.owornmask) {
            let bc_ok = false;

            switch (obj.where) {
            case OBJ_INVENT:
            case OBJ_MINVENT:
                await sanity_check_worn(obj, state);
                break;
            case OBJ_MIGRATING:
                /* migrating objects overload the owornmask field
                   with a destination code; skip attempt to check it */
                break;
            case OBJ_FLOOR:
                /* note: ball and chain can also be OBJ_FREE, but not across
                   turns so this sanity check shouldn't encounter that */
                bc_ok = true;
                // FALLTHROUGH
            default:
                if ((obj !== state.uchain && obj !== state.uball) || !bc_ok) {
                    /* discovered an object not in inventory which
                       erroneously has worn mask set */
                    const maskbuf = `worn mask 0x${hex08(obj.owornmask)}`;
                    await insane_object(obj, ofmt0, maskbuf, null, state);
                }
                break;
            }
        }
        if (obj.otyp === LEASH && obj.leashmon) {
            const mtmp = find_mid(obj.leashmon, FM_FMON, state);

            if (obj.where === OBJ_INVENT) {
                if (!mtmp) { /* found leash with phantom mon */
                    const buf = `leashmon=${obj.leashmon >>> 0} no monst,`;
                    await insane_object(obj, ofmt0, buf, null, state);
                } else if (!mtmp.mleashed) { /* found leashed mon
                                              * not flagged as leashed */
                    const buf = `leashmon=${obj.leashmon >>> 0}`
                        + ` ${mon_pmname(mtmp, state)} not leashed,`;
                    await insane_object(obj, ofmt0, buf, null, state);
                }

            /* have to explicitly exclude migrating_objs because the
               obj->migr_species field overlays obj->corpsenm just like
               obj->leashmon does */
            } else if (obj.where !== OBJ_MIGRATING) {
                const mtmp2 = obj.where === OBJ_MINVENT ? obj.ocarry : null;

                if (mtmp) { /* found monst leashed by non-invent leash */
                    const buf = `leashmon:${obj.leashmon >>> 0}`
                        + ` ${mon_pmname(mtmp, state)} leashed by`
                        + ` ${where_name(obj)} leash,`;
                    await insane_object(obj, ofmt0, buf, mtmp2, state);
                } else { /* found non-invent leash with m_id of phantom mon */
                    const buf = `leashmon:${obj.leashmon >>> 0} no monst for`
                        + ` ${where_name(obj)} leash,`;
                    await insane_object(obj, ofmt0, buf, mtmp2, state);
                }
            }
        }
        if (obj.globby)
            await check_glob(obj, mesg, state);
        /* temporary flags that might have been set but which should
           be clear by the time this sanity check is taking place */
        if (obj.in_use || obj.bypass || obj.nomerge
            || (obj.otyp === BOULDER && obj.next_boulder))
            await insane_obj_bits(obj, null, state);
    }
}

// C ref: mkobj.c shop_obj_sanity() (3132-3200). Checks obj->unpaid and
// obj->no_charge for shop sanity; the caller has verified that at least one
// of them is set.
export async function shop_obj_sanity(obj, mesg, state = game) {
    /* if contained, get top-most container; we needs its location */
    let otop = obj;
    while (otop.where === OBJ_CONTAINED)
        otop = otop.ocontainer;
    /* get obj's or its container's location; do not update obj->ox,oy
       or otop->ox,oy because that would cause sanity checking to
       produce side-effects that won't occur when not sanity checking */
    const location = get_obj_location(otop, BURIED_TOO, state);
    let x = location?.x ?? 0;
    let y = location?.y ?? 0;

    const shkp = find_objowner(obj, x, y, state);
    if (shkp && obj.where === OBJ_ONBILL) {
        x = shkp.mx;
        y = shkp.my;
    }
    const costly = costly_spot(x, y, state);
    const costlytoo = costly_adjacent(shkp, x, y, state);

    let why = null;
    if (obj.no_charge && obj.unpaid) {
        why = '%s obj both unpaid and no_charge! %s %s: %s';
    } else if (obj.unpaid) {
        /* unpaid is only applicable for directly carried objects, for
           objects inside carried containers, for used up items on the
           billobjs list, and for floor items outside the shop proper
           but within the shop boundary (walls, door, "free spot") and
           for objects moved from such spots into the shop proper by
           repair of shop walls or items buried while on boundary */
        if (otop.where !== OBJ_INVENT
            && obj.where !== OBJ_ONBILL /* when on bill, obj==otop */
            && ((otop.where !== OBJ_FLOOR && obj.where !== OBJ_BURIED)
                || !(costly || costlytoo)))
            why = '%s unpaid obj not carried! %s %s: %s';
        else if (!costly && !costlytoo)
            why = '%s unpaid obj not inside tended shop! %s %s: %s';
        else if (!shkp)
            why = '%s unpaid obj inside untended shop! %s %s: %s';
        else if (!onshopbill(obj, shkp, true))
            why = '%s unpaid obj not on shop bill! %s %s: %s';
    } else if (obj.no_charge) {
        /* no_charge is only applicable for floor objects in shops, for
           objects inside floor containers in shops, and for objects buried
           beneath the shop floor or carried by a monster (usually pet) */
        if (otop.where !== OBJ_FLOOR
            && otop.where !== OBJ_BURIED
            && otop.where !== OBJ_MINVENT)
            why = '%s no_charge obj not on floor! %s %s: %s';
        else if (!costly && !costlytoo)
            why = '%s no_charge obj not inside tended shop! %s %s: %s';
        else if (!shkp)
            why = '%s no_charge obj inside untended shop! %s %s: %s';
        else if (onshopbill(obj, shkp, true))
            why = '%s no_charge obj on shop bill! %s %s: %s';
    }
    if (why)
        await insane_object(obj, why, mesg,
            otop.where === OBJ_MINVENT ? otop.ocarry : null, state);
}

// C ref: mkobj.c mon_obj_sanity() (3202-3246). Sanity check for objects
// carried by all monsters in the specified list.
export async function mon_obj_sanity(monlist, mesg, state = game) {
    for (let mon = monlist; mon; mon = mon.nmon) {
        if (mon.mhp < 1) /* DEADMONSTER(mon) */
            continue;
        let mwep = mon.mw ?? null; /* MON_WEP(mon) */
        if (mwep) {
            if (mwep.where !== OBJ_MINVENT) /* !mcarried(mwep) */
                await insane_object(mwep, mfmt1, mesg, mon, state);
            if (mwep.ocarry !== mon)
                await insane_object(mwep, mfmt2, mesg, mon, state);
        }
        for (let obj = mon.minvent; obj; obj = obj.nobj) {
            if (obj.where !== OBJ_MINVENT)
                await insane_object(obj, mfmt1, mesg, mon, state);
            if (obj.ocarry !== mon)
                await insane_object(obj, mfmt2, mesg, mon, state);
            if (obj.globby)
                await check_glob(obj, mesg, state);
            await check_contained(obj, mesg, state);
            if (obj.unpaid || obj.no_charge)
                await shop_obj_sanity(obj, mesg, state);
            if (obj.in_use || obj.bypass || obj.nomerge
                || (obj.otyp === BOULDER && obj.next_boulder))
                await insane_obj_bits(obj, mon, state);
            if (obj === mwep)
                mwep = null;
        }
        if (mwep) {
            /* if the full pass through minvent hasn't reset mwep to Null,
               then mwep isn't in that list where it should be */
            await impossible(`monst (${pmname(mon.data, Mgender(mon, state))}:`
                + ` ${mon.m_id}) wielding ${safe_typename(mwep.otyp, state)}`
                + ` (${mwep.o_id}) not in ${mhis(mon, { state })} inventory`,
            state);
        }
    }
}

// C ref: mkobj.c insane_obj_bits() (3248-3276).
export async function insane_obj_bits(obj, mon, state = game) {
    if (obj.where === OBJ_DELETED) return; /* skip bit checking */

    const o_in_use = obj.in_use;
    const o_bypass = obj.bypass;
    /* having obj->nomerge be set might be intentional */
    const o_nomerge = obj.nomerge && !nomerge_exception(obj, state);
    /* next_boulder is only for object name formatting when pushing
       boulders and should be reset by time of next sanity check */
    const o_boulder = obj.otyp === BOULDER && obj.next_boulder;

    if (o_in_use || o_bypass || o_nomerge || o_boulder) {
        const infobuf = 'flagged'
            + (o_in_use ? ' in_use' : '')
            + (o_bypass ? ' bypass' : '')
            + (o_nomerge ? ' nomerge' : '')
            + (o_boulder ? ' nxtbldr' : '');
        await insane_object(obj, ofmt0, infobuf, mon, state);
    }
}

// C ref: obj.h is_mines_prize() and is_soko_prize(). The prize object's
// o_id lives in svc.context.achieveo (this port's state.context.achieveo).
// An unset id is zero. Every object mksobj() numbers has an o_id of at least
// 1, so C never matches an unset id; the explicit test keeps an unnumbered
// object (o_id 0) from matching here either.
export function is_mines_prize(obj, state) {
    const id = state.context?.achieveo?.mines_prize_oid ?? 0;
    return id !== 0 && obj.o_id === id;
}

export function is_soko_prize(obj, state) {
    const id = state.context?.achieveo?.soko_prize_oid ?? 0;
    return id !== 0 && obj.o_id === id;
}

// C ref: mkobj.c nomerge_exception() (3280-3288). Returns true for objects
// that use the nomerge flag persistently (special prize objects for
// achievement tracking). Pure function.
export function nomerge_exception(obj, state = game) {
    return is_mines_prize(obj, state) || is_soko_prize(obj, state);
}

// C ref: mkobj.c insane_object() (3312-3346). Format a diagnostic for one
// object: mesg, fmt_ptr(obj), where_name(obj) and doname(obj), plus
// fmt_ptr(mon) and the monster's name for a carried object.
export async function insane_object(obj, fmt, mesg, mon, state = game) {
    let objnm = 'null!';
    let monnm = 'null!';
    if (obj) {
        // doname() can itself call impossible() (a leash whose monster is
        // gone, an unpaid object on no bill); its queued report prints
        // first, as C's does.
        state.iflags.override_ID = (state.iflags.override_ID ?? 0) + 1;
        try {
            objnm = donameFresh(obj, state);
        } finally {
            state.iflags.override_ID -= 1;
        }
    }
    if (mon || (strstri(mesg, 'minvent') && !strstri(mesg, 'contained'))) {
        const altfmt = `${fmt} held by mon %s (%s)`;
        if (mon)
            monnm = x_monnam(mon, ARTICLE_A, null, EXACT_NAME, true, state);
        await impossible(format_s(altfmt, mesg, fmt_ptr(obj), where_name(obj),
            objnm, fmt_ptr(mon), monnm), state);
    } else {
        await impossible(format_s(fmt, mesg, fmt_ptr(obj), where_name(obj),
            objnm), state);
    }
}

// C ref: mkobj.c check_contained() (3372-3416). Check objects inside a
// container, recursing into nested containers.
export async function check_contained(container, mesg, state = game) {
    if (!hasContents(container))
        return;
    /* change "invent sanity" to "contained invent sanity"
       but leave "nested contained invent sanity" as is */
    if (!strstri(mesg, 'contained'))
        mesg = `contained ${mesg}`;

    for (let obj = container.cobj; obj; obj = obj.nobj) {
        /* catch direct cycle to avoid unbounded recursion */
        if (obj === container)
            await panic('failed sanity check: container holds itself', state);
        if (obj.where !== OBJ_CONTAINED)
            await insane_object(obj, '%s obj %s %s: %s', mesg, null, state);
        else if (obj.ocontainer !== container)
            await impossible(`${mesg} obj ${fmt_ptr(obj)} in container`
                + ` ${fmt_ptr(obj.ocontainer)}, not ${fmt_ptr(container)}`,
            state);
        if (obj.globby)
            await check_glob(obj, mesg, state);

        if (hasContents(obj)) {
            /* catch most likely indirect cycle */
            if (obj.cobj === container)
                await panic('failed sanity check: container holds its parent',
                    state);
            /* change "contained... sanity" to "nested contained... sanity"
               and "nested contained..." to "nested nested contained...";
               copynchars() copies at most 120 - 7 - 1 bytes of mesg */
            const nestedmesg = `nested ${truncateByteString(mesg, 112)}`;
            await check_contained(obj, nestedmesg, state);
        }
    }
}

// C ref: mkobj.c check_glob() (3418-3444). Called when obj->globby is set.
export async function check_glob(obj, mesg, state = game) {
    if (obj.quan !== 1 || obj.owt === 0
        || obj.otyp < GLOB_OF_GRAY_OOZE || obj.otyp > GLOB_OF_BLACK_PUDDING) {
        const globbuf = ` glob ${obj.otyp},quan=${obj.quan},owt=${obj.owt} `;
        mesg = strsubst(mesg, ' obj ', globbuf);
        await insane_object(obj, ofmt0, mesg,
            obj.where === OBJ_MINVENT ? obj.ocarry : null, state);
    }
}

// C ref: drawing.c def_oc_syms[].name. Maps object class index to the
// plural class name used in sanity_check_worn() diagnostics.
const DEF_OC_SYMS_NAMES = Object.freeze([
    '', 'illegal objects', 'weapons', 'armor', 'rings', 'amulets', 'tools',
    'food', 'potions', 'scrolls', 'spellbooks', 'wands', 'coins', 'rocks',
    'large stones', 'iron balls', 'chains', 'venoms',
]);

// C ref: mkobj.c sanity_check_worn() (3446-3628). Check an object in the
// hero's or a monster's inventory that has a worn mask set. DEBUG is defined
// unconditionally (patchlevel.h:35-37), so the recorder compiles the checks.
export async function sanity_check_worn(obj, state = game) {
    const wearbits = [
        W_ARM, W_ARMC, W_ARMH, W_ARMS, W_ARMG, W_ARMF, W_ARMU,
        W_WEP, W_QUIVER, W_SWAPWEP, W_AMUL, W_RINGL, W_RINGR, W_TOOL,
        W_SADDLE, W_BALL, W_CHAIN,
    ];
    /* use owornmask for testing and bit twiddling, but use original
       obj->owornmask for printing */
    let owornmask = obj.owornmask;
    let allmask = 0;
    let embedded = false;
    let n = 0;
    let what;

    /* figure out how many bits are set, and also which are viable */
    for (const bit of wearbits) {
        if ((owornmask & bit) !== 0)
            ++n;
        allmask |= bit;
    }
    if (obj === state.uskin) {
        /* embedded dragon scales have an extra bit set;
           make sure it's set, then suppress it */
        embedded = true;
        if ((owornmask & (W_ARM | I_SPECIAL)) === (W_ARM | I_SPECIAL))
            owornmask &= ~I_SPECIAL;
        else {
            n = 0;
            owornmask = ~0; /* force insane_object("bogus") below */
        }
    }
    if (n === 2 && carried(obj)
        && obj === state.uball && (owornmask & W_BALL) !== 0
        && (owornmask & W_WEAPONS) !== 0) {
        /* chained ball can be wielded/alt-wielded/quivered; if so,
          pretend it's not chained in order to check the weapon pointer */
        owornmask &= ~W_BALL;
        n = 1;
    }
    if (n > 1) {
        /* multiple bits set */
        const maskbuf = `worn mask (multiple) 0x${hex08(obj.owornmask)}`;
        await insane_object(obj, ofmt0, maskbuf, null, state);
    }
    if ((owornmask & ~allmask) !== 0
        || (carried(obj) && (owornmask & W_SADDLE) !== 0)) {
        /* non-wearable bit(s) set */
        const maskbuf = `worn mask (bogus)) 0x${hex08(obj.owornmask)}`;
        await insane_object(obj, ofmt0, maskbuf, null, state);
    }
    if (n === 1 && (carried(obj) || (owornmask & (W_BALL | W_CHAIN)) !== 0)) {
        what = null;
        /* verify that obj in hero's invent (or ball/chain elsewhere)
           with owornmask of W_foo is the object pointed to by ufoo */
        switch (owornmask) {
        case W_ARM:
            if (obj !== (embedded ? state.uskin : state.uarm))
                what = embedded ? 'skin' : 'suit';
            break;
        case W_ARMC:
            if (obj !== state.uarmc) what = 'cloak';
            break;
        case W_ARMH:
            if (obj !== state.uarmh) what = 'helm';
            break;
        case W_ARMS:
            if (obj !== state.uarms) what = 'shield';
            break;
        case W_ARMG:
            if (obj !== state.uarmg) what = 'gloves';
            break;
        case W_ARMF:
            if (obj !== state.uarmf) what = 'boots';
            break;
        case W_ARMU:
            if (obj !== state.uarmu) what = 'shirt';
            break;
        case W_WEP:
            if (obj !== state.uwep) what = 'primary weapon';
            break;
        case W_QUIVER:
            if (obj !== state.uquiver) what = 'quiver';
            break;
        case W_SWAPWEP:
            if (obj !== state.uswapwep)
                what = state.u.twoweap
                    ? 'secondary weapon' : 'alternate weapon';
            break;
        case W_AMUL:
            if (obj !== state.uamul) what = 'amulet';
            break;
        case W_RINGL:
            if (obj !== state.uleft) what = 'left ring';
            break;
        case W_RINGR:
            if (obj !== state.uright) what = 'right ring';
            break;
        case W_TOOL:
            if (obj !== state.ublindf) what = 'blindfold';
            break;
        /* case W_SADDLE: */
        case W_BALL:
            if (obj !== state.uball) what = 'ball';
            break;
        case W_CHAIN:
            if (obj !== state.uchain) what = 'chain';
            break;
        default:
            break;
        }
        if (what) {
            const maskbuf = `worn mask 0x${hex08(obj.owornmask)} != ${what}`;
            await insane_object(obj, ofmt0, maskbuf, null, state);
        }
    }
    const mcarried = obj.where === OBJ_MINVENT;
    if (n === 1 && (carried(obj) || (owornmask & (W_BALL | W_CHAIN)) !== 0
                    || mcarried)) {
        /* check for items worn in invalid slots; practically anything can
           be wielded/alt-wielded/quivered, so tests on those are limited */
        what = null;
        if (owornmask & W_ARMOR) {
            if (obj.oclass !== ARMOR_CLASS)
                what = 'armor';
            /* 3.6: dragon scale mail reverts to dragon scales when
               becoming embedded in poly'd hero's skin */
            if (embedded && !Is_dragon_scales(obj))
                what = 'skin';
        } else if (owornmask & W_WEAPONS) {
            /* monsters don't maintain alternate weapon or quiver */
            if (mcarried && (owornmask & (W_SWAPWEP | W_QUIVER)) !== 0)
                what = (owornmask & W_SWAPWEP) !== 0
                    ? 'monst alt weapon?' : 'monst quiver?';
            /* hero can quiver gold but not wield it (hence not alt-wield
               it either); also catches monster wielding gold */
            else if (obj.oclass === COIN_CLASS
                     && (owornmask & (W_WEP | W_SWAPWEP)) !== 0)
                what = (owornmask & W_WEP) !== 0 ? 'weapon' : 'alt weapon';
        } else if (owornmask & W_AMUL) {
            if (obj.oclass !== AMULET_CLASS)
                what = 'amulet';
        } else if (owornmask & W_RING) {
            if (obj.oclass !== RING_CLASS && obj.otyp !== MEAT_RING)
                what = 'ring';
        } else if (owornmask & W_TOOL) {
            if (obj.otyp !== BLINDFOLD && obj.otyp !== TOWEL
                && obj.otyp !== LENSES)
                what = 'blindfold';
        } else if (owornmask & W_BALL) {
            if (obj.oclass !== BALL_CLASS)
                what = 'chained ball';
        } else if (owornmask & W_CHAIN) {
            if (obj.oclass !== CHAIN_CLASS)
                what = 'chain';
        } else if (owornmask & W_SADDLE) {
            if (obj.otyp !== SADDLE)
                what = 'saddle';
        }
        if (what) {
            const mon = mcarried ? obj.ocarry : null;
            /* if we've found a potion worn in the amulet slot,
               this yields "worn (potion amulet)" */
            const oclassname = DEF_OC_SYMS_NAMES[obj.oclass] ?? '';
            const maskbuf = `worn (${makesingular(oclassname)} ${what})`;
            await insane_object(obj, ofmt0, maskbuf, mon, state);
        }
    }
}

// C ref: mkobj.c obj_nexto() (3643-3654). Wrapper to find a matching
// object near the given object's location.
export function obj_nexto(otmp, state = game, random = null) {
    if (!otmp) {
        sync_impossible("obj_nexto: wasn't given an object to check", state);
        return null;
    }
    return obj_nexto_xy(otmp, otmp.ox, otmp.oy, true, state, random);
}

// C ref: mkobj.c obj_nexto_xy() (3656-3693). Looks for objects of a
// particular type next to (x, y), skipping over the given object.
// Searches the current square first, then adjacent squares in a random
// order. Makes two rn2(2) calls when recurs is true.
export function obj_nexto_xy(obj, x, y, recurs, state = game, random = null) {
    const drawRn2 = random?.rn2 ?? coreRn2;
    let otmp = inventory_sobj_at(obj.otyp, x, y, state);
    while (otmp) {
        if (otmp !== obj && mergable(otmp, obj, { state }))
            return otmp;
        otmp = nxtobj(otmp, obj.otyp, true);
    }

    if (!recurs)
        return null;

    // search in a random order
    const dx = drawRn2(2) ? -1 : 1;
    const dy = drawRn2(2) ? -1 : 1;
    const ex = x - dx;
    const ey = y - dy;

    for (let fx = ex; Math.abs(fx - ex) < 3; fx += dx) {
        for (let fy = ey; Math.abs(fy - ey) < 3; fy += dy) {
            if (isok(fx, fy) && (fx !== x || fy !== y)) {
                otmp = obj_nexto_xy(obj, fx, fy, false, state, random);
                if (otmp) return otmp;
            }
        }
    }
    return null;
}

// C ref: mkobj.c obj_absorb() (3695-3748). Causes one glob object to
// absorb another, increasing weight and averaging ages. Frees the second
// object and returns the augmented first one.
export async function obj_absorb(otmp1, otmp2, state = game, env = {}) {
    if (otmp1 && otmp2 && otmp1 !== otmp2) {
        await globby_bill_fixup(otmp1, otmp2, state, env);
        if (otmp1.bknown !== otmp2.bknown)
            otmp1.bknown = otmp2.bknown = 0;
        if (otmp1.rknown !== otmp2.rknown)
            otmp1.rknown = otmp2.rknown = 0;
        if (otmp1.greased !== otmp2.greased)
            otmp1.greased = otmp2.greased = 0;
        if (otmp1.orotten || otmp2.orotten)
            otmp1.orotten = otmp2.orotten = 1;
        const o1wt = otmp1.oeaten ? otmp1.oeaten : otmp1.owt;
        const o2wt = otmp2.oeaten ? otmp2.oeaten : otmp2.owt;
        // averaging the relative ages is less likely to overflow
        // than averaging the absolute ages directly
        const moves = state.moves ?? 0;
        const agetmp = Math.trunc(
            ((moves - otmp1.age) * o1wt + (moves - otmp2.age) * o2wt)
            / (o1wt + o2wt),
        );
        otmp1.age = moves - agetmp;
        otmp1.owt += o2wt;
        if (otmp1.oeaten || otmp2.oeaten)
            otmp1.oeaten = o1wt + o2wt;
        otmp1.quan = 1;
        if (otmp1.globby && otmp2.globby) {
            // average the two globs' shrink timers
            let tm1 = stop_timer(SHRINK_GLOB, otmp1, state, env);
            let tm2 = stop_timer(SHRINK_GLOB, otmp2, state, env);
            tm1 = Math.trunc(
                ((tm1 ? tm1 : 25) + (tm2 ? tm2 : 25) + 1) / 2,
            );
            start_glob_timeout(otmp1, tm1, env);
        }
        // get rid of second glob, return augmented first one
        await obj_extract_self(otmp2, env);
        dealloc_obj(otmp2, env);
        return otmp1;
    }

    await impossible(
        'obj_absorb: not called with two actual objects', state, env);
    return null;
}

// C ref: mkobj.c obj_meld() (3768-3814). High-level glob merge wrapper that
// chooses which glob absorbs which (heavier wins, coin flip on tie), then
// updates the display and unhides monsters where the absorbed glob stood.
// C takes struct obj **; JS takes the objects directly and returns the survivor.
export async function obj_meld(otmp1, otmp2, state = game, env = {}) {
    const random = env.random ?? coreRandom;
    let result = null;
    if (otmp1 && otmp2) {
        if (otmp1 !== otmp2) {
            let ox = 0, oy = 0;
            /*
             * FIXME?
             *  If one of the objects is free because it's being dropped,
             *  we should really finish a full drop and then absorb/meld
             *  if it survives the flooreffects().  Then lighter-melds-into-
             *  heavier will be true even when heavier is the one dropped.
             */
            if (!(otmp2.where === OBJ_FLOOR && otmp1.where === OBJ_FREE)
                && (otmp1.owt > otmp2.owt
                    || (otmp1.owt === otmp2.owt && random.rn2(2)))) {
                if (otmp2.where === OBJ_FLOOR) {
                    ox = otmp2.ox;
                    oy = otmp2.oy;
                }
                result = await obj_absorb(otmp1, otmp2, state, env);
            } else {
                if (otmp1.where === OBJ_FLOOR) {
                    ox = otmp1.ox;
                    oy = otmp1.oy;
                }
                result = await obj_absorb(otmp2, otmp1, state, env);
            }
            /* callers really ought to take care of this; glob melding is
               a bookkeeping issue rather than a display one */
            if (ox) {
                if (cansee(ox, oy, state)) {
                    if (typeof env.newsym === 'function')
                        await printQueued(env.newsym(ox, oy, env));
                }
                /* a hides-under monster might be hiding under the glob
                   that went away; if there's nothing else there to hide
                   under, force it out of hiding */
                maybe_unhide_at(ox, oy, state);
            }
        }
    } else {
        // C: impossible("obj_meld: not called with two actual objects")
        await impossible(
            'obj_meld: not called with two actual objects', state, env);
    }
    return result;
}

// C ref: mkobj.c pudding_merge_message() (3818-3849). Message when two globs
// merge; handles visible, hallucinating, in-pack, and unseen-but-heard cases.
// C's You_see, Your, pline, and You_hear compose message strings and call
// vpline; JS composes the same strings and awaits the env.message function.
export async function pudding_merge_message(otmp, otmp2, state = game, env = {}) {
    const message = env.message ?? ttyPline;
    const visible = cansee(otmp.ox, otmp.oy, state)
        || cansee(otmp2.ox, otmp2.oy, state);
    const onfloor = otmp.where === OBJ_FLOOR || otmp2.where === OBJ_FLOOR;
    const inpack = carried(otmp) || carried(otmp2);

    const blind = Boolean(
        Blind(state.u),
    );
    const hallucinating = Hallucination(state.u);

    /* the player will know something happened inside his own inventory */
    if ((!blind && visible) || inpack) {
        if (hallucinating) {
            if (onfloor) {
                // C: You_see("parts of the floor melting!")
                const line = youSee('parts of the floor melting!', state);
                await message(line, state);
            } else if (inpack) {
                // C: Your("pack reaches out and grabs something!")
                await message(
                    'Your pack reaches out and grabs something!', state,
                );
            }
            /* even though we can see where they should be,
               they'll be out of our view (minvent or container)
               so don't actually show anything */
        } else if (onfloor || inpack) {
            const adj = (otmp.ox !== (state.u?.ux ?? -1)
                         || otmp.oy !== (state.u?.uy ?? -1))
                && (otmp2.ox !== (state.u?.ux ?? -1)
                    || otmp2.oy !== (state.u?.uy ?? -1));
            const typename = makeplural(obj_typename(otmp.otyp, state));
            const prefix = (onfloor && adj) ? 'adjacent ' : '';
            const suffix = inpack ? ' inside your pack' : '';
            await message(`The ${prefix}${typename} coalesce${suffix}.`, state);
        }
    } else {
        // C: Soundeffect(se_faint_sloshing, 25) -- no-op in tty build
        // C: You_hear("a faint sloshing sound.")
        const line = youHear('a faint sloshing sound.', state);
        if (line) await message(line, state);
    }
}
