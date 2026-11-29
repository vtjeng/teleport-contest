// Special-level object creation.
// C ref: sp_lev.c create_object()/lspo_object().

import {
    CORPSTAT_FEMALE,
    CORPSTAT_HISTORIC,
    CORPSTAT_MALE,
    DRY,
    MM_NOCOUNTBIRTH,
    MM_NOMSG,
    NON_PM,
    ONAME,
    ONAME_LEVEL_DEF,
    ONAME_NO_FLAGS,
    SP_COORD_IS_RANDOM,
    STONE_RES,
} from './const.js';
import { artifact_exists } from './artifact.js';
import { bury_an_obj } from './bury.js';
import { lookup_novel, oname } from './do_name.js';
import { simpleonames } from './objnam.js';
import { canseemon, describe_level } from './display.js';
import { can_saddle, put_saddle_on_mon } from './dog.js';
import { on_level } from './dungeon.js';
import { game } from './gstate.js';
import { schar } from './global.js';
import { sync_impossible } from './source_steps.js';
import {
    addToContainerRuntime,
    add_to_container,
    delete_contents,
    obj_extract_self,
    obfree,
    stackobjRuntime,
} from './invent.js';
import { makemon_by_context } from './makemon_create.js';
import { mongone } from './mon.js';
import { propagate, rndmonnum } from './makemon.js';
import { Resists_Elem, poly_when_stoned } from './mondata.js';
import { objectGenerationEnv } from './object_generation.js';
import {
    mkgold,
    mkobj_at,
    mksobj_at,
    curse,
    objectType,
    remove_object,
    set_corpsenm,
    weight,
} from './mkobj.js';
import {
    BAG_OF_HOLDING,
    COIN_CLASS,
    CORPSE,
    EGG,
    FIGURINE,
    MAXOCLASSES,
    RANDOM_CLASS,
    SADDLE,
    SPE_NOVEL,
    STATUE,
    TIN,
    STRANGE_OBJECT,
} from './objects.js';
import { get_location_coord } from './room_coordinates.js';
import {
    get_table_buc,
    get_table_int_or_random,
    get_table_objclass,
    get_table_objtype,
} from './sp_lev.js';
import {
    begin_burn,
} from './timeout.js';
import { mpickobj, preflight_mpickobj } from './steal.js';
import { lcase } from './hacklib.js';

const MAX_CONTAINMENT = 10;

// The C loader keeps a process-global stack while one level is decoded. JS
// scopes the same stack to one synchronous special-level or themed-room fill.
export function new_sp_lev_object_context() {
    return {
        containers: [],
        inventCarryingMonster: null,
    };
}

function specialObjectEnvironment(rawEnv = {}) {
    const context = rawEnv.spObjectContext
        ?? new_sp_lev_object_context();
    if (!context || !Array.isArray(context.containers)) {
        throw new TypeError(
            'special-level object context requires a containers array',
        );
    }
    if (context.inventCarryingMonster != null
        && typeof context.inventCarryingMonster !== 'object') {
        throw new TypeError(
            'special-level object carrier must be a monster or null',
        );
    }
    return objectGenerationEnv({
        ...rawEnv,
        state: rawEnv.state ?? game,
        spObjectContext: context,
    });
}

function packedCoordinate(specification) {
    const coordinate = specification.coordinate;
    if (coordinate == null
        || (coordinate.x === -1 && coordinate.y === -1)) {
        return SP_COORD_IS_RANDOM;
    }
    if (!Number.isInteger(coordinate.x)
        || !Number.isInteger(coordinate.y)) {
        throw new TypeError(
            'special-level object coordinate requires integer x and y',
        );
    }
    return (coordinate.x & 0xff) | ((coordinate.y & 0xff) << 16);
}

function normalizedSpe(specification, nonpmobj) {
    if (specification.id === CORPSE || specification.id === STATUE
        || specification.id === FIGURINE) {
        // A montype's neutral name (or a loader's resolved species) sets
        // spe 0. With neither flags nor such a name, spe stays the table's
        // (-127, which keeps mksobj()'s gender, by default).
        const lflags = (specification.historic ? CORPSTAT_HISTORIC : 0)
            | (specification.male ? CORPSTAT_MALE : 0)
            | (specification.female ? CORPSTAT_FEMALE : 0);
        if (lflags !== 0) return lflags;
        if ((specification.corpsenm ?? NON_PM) !== NON_PM
            && !(typeof specification.montype === 'string' && specification.montype.length === 1))
            return 0;
    }
    if (specification.id === EGG)
        return (specification.laid_by_you ?? specification.laidByYou) ? 1 : 0;
    if (specification.id === TIN && nonpmobj)
        return lcase(specification.montype) === 'spinach' ? 1 : 0;
    if (specification.id === TIN)
        return 0;
    return get_table_int_or_random(specification, 'spe', -127);
}

// The level descriptor stores spe in a signed short before create_object()
// compares its -127 sentinel.  The object itself narrows an assigned value to
// signed char afterward.
function signedShort(value) {
    const word = ((value % 0x10000) + 0x10000) % 0x10000;
    return word >= 0x8000 ? word - 0x10000 : word;
}

function unsignedThreeBits(value) {
    return ((value % 8) + 8) % 8;
}

// C ref: sp_lev.c lspo_object()'s table reading. `id` may be an object name
// and `class` a class character, which get_table_objtype() and
// get_table_objclass() resolve, or the indices the port's level loaders
// pass. The port keeps null where the C keeps STRANGE_OBJECT, -1, or a class
// of -1 for "not given".
function normalizeSpecification(specification, context, state) {
    if (!specification || typeof specification !== 'object') {
        throw new TypeError('special-level object requires a specification');
    }
    let id = get_table_objtype(specification, state);
    let objectClass = get_table_objclass(specification);
    if (objectClass === -1 && id > STRANGE_OBJECT)
        objectClass = objectType(id, state).oc_class;
    else if (objectClass > -1 && id === STRANGE_OBJECT)
        id = -1;
    // C ref: lspo_object nonpmobj. NON_PM skips create_object's setter;
    // it does not erase the species state produced by ordinary mksobj.
    const montype = typeof specification.montype === 'string'
        ? lcase(specification.montype) : null;
    const nonpmobj = (id === TIN && (montype === 'spinach' || montype === 'empty'))
        || (id === EGG && montype === 'empty');
    return {
        ...specification,
        id: id > STRANGE_OBJECT ? id : null,
        class: objectClass > -1 ? objectClass : null,
        // C keeps the class character until create_object() converts it.
        classChar: typeof specification.class === 'string'
            ? specification.class : null,
        spe: signedShort(normalizedSpe(nonpmobj ? { ...specification, id } : specification, nonpmobj)),
        buc: get_table_buc(specification),
        corpsenm: nonpmobj ? NON_PM : (specification.corpsenm ?? NON_PM),
        quantity: get_table_int_or_random(specification, 'quantity', -1),
        buried: Boolean(specification.buried),
        lit: Boolean(specification.lit),
        eroded: specification.eroded ?? 0,
        locked: specification.locked == null
            ? -1
            : Number(Boolean(specification.locked)),
        trapped: specification.trapped == null
            ? -1
            : Number(Boolean(specification.trapped)),
        trapKnown: specification.trapKnown == null
            ? -1
            : Number(Boolean(specification.trapKnown)),
        recharged: specification.recharged ?? 0,
        greased: Boolean(specification.greased),
        broken: Boolean(specification.broken),
        achievement: Boolean(specification.achievement),
        content: context.containers.length > 0,
        // Any non-nil contents, such as Tou-strt's contents=0, empties it.
        container: specification.contents != null,
        packedCoordinate: packedCoordinate(specification),
    };
}

function bagWeight(obj, env) {
    if (obj.otyp === BAG_OF_HOLDING) obj.owt = weight(obj, env);
}

function blessSpecialObject(obj, env) {
    if (obj.oclass === COIN_CLASS) return;
    obj.cursed = false;
    obj.blessed = true;
    bagWeight(obj, env);
}

function unblessSpecialObject(obj, env) {
    obj.blessed = false;
    bagWeight(obj, env);
}

function curseSpecialObject(obj, env) {
    return curse(obj, env);
}

function uncurseSpecialObject(obj, env) {
    obj.cursed = false;
    bagWeight(obj, env);
}

function blessorcurseSpecialObject(obj, env) {
    if (obj.blessed || obj.cursed) return;
    // Source quirk: blessorcurse(otmp, 1) deliberately consumes rn2(1)
    // before its independent blessed-versus-cursed rn2(2) draw.
    if (!env.random.rn2(1)) {
        if (env.random.rn2(2)) blessSpecialObject(obj, env);
        else curseSpecialObject(obj, env);
    }
}

function applyBuc(obj, buc, env) {
    // C ref: sp_lev.c create_object()'s curse_state switch; get_table_buc()
    // produces the numbers.
    switch (buc) {
    case 1: /* blessed */
        blessSpecialObject(obj, env);
        break;
    case 2: /* uncursed */
        unblessSpecialObject(obj, env);
        uncurseSpecialObject(obj, env);
        break;
    case 3: /* cursed */
        curseSpecialObject(obj, env);
        break;
    case 4: /* not cursed */
        uncurseSpecialObject(obj, env);
        break;
    case 5: /* not uncursed */
        blessorcurseSpecialObject(obj, env);
        break;
    case 6: /* not blessed */
        unblessSpecialObject(obj, env);
        break;
    default: /* random */
        break; /* keep what mkobj gave us */
    }
}

function constructObject(specification, coordinate, env) {
    const named = specification.name != null;
    if (specification.id != null) {
        return mksobj_at(
            specification.id,
            coordinate.x,
            coordinate.y,
            true,
            !named,
            env,
        );
    }
    const objectClass = specification.class ?? RANDOM_CLASS;
    if (objectClass === MAXOCLASSES) {
        throw new Error('create_object:  unexpected object class '
            + `'${specification.classChar}'`);
    }
    if (objectClass === COIN_CLASS) {
        return mkgold(0, coordinate.x, coordinate.y, env);
    }
    return mkobj_at(
        objectClass,
        coordinate.x,
        coordinate.y,
        !named,
        env,
    );
}

function applyObjectFields(obj, specification, env) {
    if (specification.spe !== -127)
        obj.spe = schar(specification.spe);
    applyBuc(obj, specification.buc, env);

    if (specification.corpsenm !== NON_PM) {
        const species = specification.corpsenm === NON_PM - 1
            ? rndmonnum(env)
            : specification.corpsenm;
        set_corpsenm(obj, species, env);
    }

    if (specification.name != null) {
        // C assigns oname()'s result back to otmp; oname() returns its
        // argument, and returns a promise only for uwep or uswapwep, which
        // a just-made level object never is. A test may supply the hook to
        // observe the object at this point.
        if (env.hooks.nameObject)
            env.hooks.nameObject(obj, String(specification.name), env);
        else
            oname(obj, String(specification.name), ONAME_LEVEL_DEF, env);
        if (obj.otyp === SPE_NOVEL) {
            const lookedUp = lookup_novel(
                String(specification.name),
                obj.novelidx,
                env,
            );
            obj.novelidx = lookedUp.novelidx;
        }
    }

    if (specification.eroded) {
        if (specification.eroded < 0) {
            obj.oerodeproof = true;
        } else {
            obj.oeroded = specification.eroded % 4;
            obj.oeroded2 = (specification.eroded >> 2) % 4;
        }
    } else {
        obj.oeroded = 0;
        obj.oeroded2 = 0;
        obj.oerodeproof = false;
    }
    if (specification.recharged)
        obj.recharged = unsignedThreeBits(specification.recharged);
    if (specification.locked === 0 || specification.locked === 1) {
        obj.olocked = Boolean(specification.locked);
    } else if (specification.broken) {
        obj.obroken = true;
        obj.olocked = false;
    }
    if (specification.trapped === 0 || specification.trapped === 1)
        obj.otrapped = Boolean(specification.trapped);
    if (specification.trapped
        && (specification.trapKnown === 0
            || specification.trapKnown === 1)) {
        obj.tknown = Boolean(specification.trapKnown);
    }
    obj.greased = specification.greased;

    const type = objectType(obj, env.state);
    if (specification.quantity > 0 && type.oc_merge) {
        obj.quan = specification.quantity;
        obj.owt = weight(obj, env);
    }
    return obj;
}

// pline.c impossible() through the caller's hook. A level program's des.*
// env (js/sp_lev.js createSpecialLevelApi()) prints and returns the promise,
// which a caller that can wait settles before it goes on, as C's
// create_object() does; a hook may also just record the text.
// Copies: pline.c impossible() is also ported as pline.js impossible() and
// themeroom_fill.js impossible(). A change to it must reach every copy.
function impossible(message, env) {
    if (typeof env.hooks.impossible === 'function')
        return env.hooks.impossible(message, env);
    sync_impossible(message, env.state ?? game);
    return undefined;
}

function isThenable(value) {
    return Boolean(value) && typeof value.then === 'function';
}

function achievementTracking(state) {
    const tracking = state.context?.achieveo;
    if (!tracking) {
        throw new Error(
            'special-level achievement objects require initialized achieveo',
        );
    }
    return tracking;
}

// C ref: sp_lev.c create_object() achievement branch.  Prize creation only
// registers identity and prevents floor stacking; invent.addinv() owns the
// later achievement award, oid clearing, and nomerge reset.  Returns the
// promise of an impossible() the hook printed, or undefined.
function initializeAchievementObject(obj, env) {
    const { state } = env;
    const tracking = achievementTracking(state);
    let oidField;
    let typeField;
    let levelName;
    if (on_level(state.u?.uz, state.mineend_level)) {
        oidField = 'mines_prize_oid';
        typeField = 'mines_prize_otyp';
        levelName = 'mines end';
    } else if (on_level(state.u?.uz, state.sokoend_level)) {
        oidField = 'soko_prize_oid';
        typeField = 'soko_prize_otyp';
        levelName = 'sokoban end';
    } else {
        if (!state.iflags?.lua_testing) {
            // describe_level(lbuf, 1 | 2): "level N, <dungeon> ".
            return impossible(
                `create_object: unknown achievement (${
                    describe_level(1 | 2, state)}"${
                    simpleonames(obj, state)}")`,
                env,
            );
        }
        return undefined;
    }

    if (tracking[oidField])
        return impossible(`multiple prizes on ${levelName} level`, env);
    tracking[oidField] = obj.o_id;
    tracking[typeField] = obj.otyp;
    obj.nomerge = true;
    return undefined;
}

function putInCurrentContainer(obj, context, env) {
    // A null entry is an active tombstone: the intended parent was destroyed
    // after being pushed (for example, a buried rock), so subsequent children
    // are created and then uncreated at the source's normal boundary.
    const parent = context.containers[context.containers.length - 1];
    remove_object(obj, env);
    if (!parent) {
        if (obj.oartifact) {
            artifact_exists(
                obj,
                ONAME(obj),
                false,
                ONAME_NO_FLAGS,
                env.state,
            );
        }
        obfree(obj, null, env);
        return null;
    }
    const placed = addToContainerRuntime(parent, obj, env);
    const finishPlacement = (survivor) => {
        parent.owt = weight(parent, env);
        return survivor;
    };
    return placed && typeof placed.then === 'function'
        ? Promise.resolve(placed).then(finishPlacement)
        : finishPlacement(placed);
}

// C calls canseemon() for the carrier. Every special-level load runs inside
// level creation (mklev() and lspo_reset_level() set in_mklev), while map
// visibility is suppressed, so the carrier is not visible there. A test may
// supply the hook.
function heroCanSeeCarrier(monster, env) {
    const canSeeMonster = env.hooks.canSeeMonster;
    if (typeof canSeeMonster === 'function')
        return Boolean(canSeeMonster(monster, env));
    if (env.state.in_mklev) return false;
    return canseemon(monster, env.state);
}

function putInCurrentMonster(obj, monster, env) {
    const saddlePickup = obj.otyp === SADDLE && can_saddle(monster);
    let pickupEnv;
    let pickupPlan;
    if (!saddlePickup) {
        pickupEnv = {
            ...env,
            canSeeMonster: (candidate) => heroCanSeeCarrier(candidate, env),
        };
        pickupPlan = preflight_mpickobj(monster, obj, pickupEnv);
    }
    remove_object(obj, env);
    if (saddlePickup) {
        put_saddle_on_mon(obj, monster, {
            ...env,
            canseemon: (candidate) => heroCanSeeCarrier(candidate, env),
        });
        return obj;
    }

    // Source intentionally ignores mpickobj()'s "incoming object was freed"
    // result.  Keep this reference even when add_to_minv() merged and deleted
    // it; the callback and later source-ordered finalization observe that quirk.
    mpickobj(monster, obj, pickupEnv, pickupPlan);
    return obj;
}

function placeSpecialObject(obj, specification, context, env) {
    if (!specification.content && !context.inventCarryingMonster)
        return obj;
    if (context.containers.length)
        return putInCurrentContainer(obj, context, env);
    if (context.inventCarryingMonster) {
        return putInCurrentMonster(
            obj,
            context.inventCarryingMonster,
            env,
        );
    }
    // A legal monster descriptor can outlive a failed unique-monster
    // creation.  With no container or carrier, C leaves its objects on floor.
    return obj;
}

function pushContainer(obj, context, env) {
    delete_contents(obj, env);
    if (context.containers.length < MAX_CONTAINMENT) {
        context.containers.push(obj);
    } else {
        // create_object() reports the depth error without pushing.  The
        // enclosing lspo_object() still pops one descriptor slot afterward.
        impossible('create_object: too deeply nested containers.', env);
    }
}

// C ref: sp_lev.c create_object() (2352-2390). Random Medusa-level statues
// are petrified monsters: create each candidate with its normal inventory,
// reject candidates that would survive petrification, then move the accepted
// monster's inventory into the statue before discarding the temporary body.
function populateMedusaStatue(obj, specification, env) {
    const { state } = env;
    if (specification.id !== STATUE
        || !on_level(state.u?.uz, state.medusa_level)
        || specification.corpsenm !== NON_PM) {
        return obj;
    }

    let speciesIndex = obj.corpsenm;
    const finishMonster = (monster, attempts) => {
        if (monster) {
            const survivesPetrification = Resists_Elem(
                monster,
                STONE_RES,
                state,
            ) || poly_when_stoned(state.mons[speciesIndex], state);
            if (!survivesPetrification) {
                propagate(speciesIndex, true, false, env);
                return finishAccepted(monster);
            }
            // C finishes mongone() before it picks the next species.
            const gone = mongone(monster, env);
            if (isThenable(gone)) {
                return gone.then(() => {
                    speciesIndex = rndmonnum(env);
                    return tryMonster(attempts + 1);
                });
            }
        }
        speciesIndex = rndmonnum(env);
        return tryMonster(attempts + 1);
    };
    const tryMonster = (attempts = 0) => {
        if (attempts >= 1000) return finishAccepted(null);
        // A Promise when a level program that #wizloadlua runs on Medusa's
        // level makes the statue outside level creation.
        const maybeMonster = makemon_by_context(
            state.mons[speciesIndex],
            0,
            0,
            MM_NOCOUNTBIRTH | MM_NOMSG,
            env,
        );
        const next = (resolvedMonster) => {
            return finishMonster(resolvedMonster, attempts);
        };
        return maybeMonster && typeof maybeMonster.then === 'function'
            ? maybeMonster.then(next) : next(maybeMonster);
    };
    const finishAccepted = (monster) => {
        if (!monster) return obj;
        set_corpsenm(obj, speciesIndex, env);
        while (monster.minvent) {
            const carried = monster.minvent;
            carried.owornmask = 0;
            obj_extract_self(carried, env);
            add_to_container(obj, carried, env);
        }
        obj.owt = weight(obj, env);
        const gone = mongone(monster, env);
        return isThenable(gone) ? gone.then(() => obj) : obj;
    };
    return tryMonster();
}

function finalizeTopLevelObject(obj, specification, context, env) {
    const finishPlacement = (stacked) => {
        if (specification.lit) begin_burn(stacked, false, env);
        if (!specification.buried) return stacked;

        return bury_an_obj(stacked, env).then(({ deallocated }) => {
            if (!deallocated) return stacked;
            if (context.containers.length) {
                context.containers[context.containers.length - 1] = null;
            }
            return null;
        });
    };
    const stacked = stackobjRuntime(obj, env);
    return stacked && typeof stacked.then === 'function'
        ? Promise.resolve(stacked).then(finishPlacement)
        : finishPlacement(stacked);
}

function createOneObject(specification, croom, env) {
    const context = env.spObjectContext;
    const deadParent = specification.content
        && context.containers.at(-1) === null;
    const coordinate = { x: -1, y: -1 };
    get_location_coord(
        coordinate,
        DRY,
        croom,
        specification.packedCoordinate,
        env,
    );

    let obj = constructObject(specification, coordinate, env);
    obj = applyObjectFields(obj, specification, env);

    const continueCreation = (placed) => {
        obj = placed;
        if (!obj) return null;
        if (specification.container)
            pushContainer(obj, context, env);

        const finalize = () => {
            if (!specification.content && obj)
                obj = finalizeTopLevelObject(obj, specification, context, env);
            return obj;
        };
        const finish = (populated) => {
            obj = populated;
            if (specification.achievement) {
                const reported = initializeAchievementObject(obj, env);
                if (isThenable(reported)) return reported.then(finalize);
            }
            return finalize();
        };
        const maybeObj = populateMedusaStatue(obj, specification, env);
        return maybeObj && typeof maybeObj.then === 'function'
            ? maybeObj.then(finish) : finish(maybeObj);
    };
    if (specification.content || context.inventCarryingMonster) {
        const placed = placeSpecialObject(obj, specification, context, env);
        return placed && typeof placed.then === 'function'
            ? Promise.resolve(placed).then(continueCreation)
            : continueCreation(placed);
    }
    return continueCreation(obj);
}

// Source-shaped single-object primitive. A caller using this directly owns
// any container-stack pop, just as lspo_object() does around create_object().
export function create_object(specification, croom, rawEnv = {}) {
    const env = specialObjectEnvironment(rawEnv);
    const normalized = normalizeSpecification(
        specification,
        env.spObjectContext,
        env.state,
    );
    return createOneObject(normalized, croom, env);
}

// C ref: sp_lev.c spo_pop_container(). Drops the innermost container slot
// when one is open; the JS stack's length stands for C's container_idx.
function spo_pop_container(context) {
    if (context.containers.length > 0)
        context.containers.pop();
}

// Lua-facing semantic operation: nonmergeable exact quantities create one
// object per unit, the callback sees the final result, then one container slot
// is popped when the descriptor declared contents.  That final pop also
// preserves the source quirk when MAX_CONTAINMENT rejected the corresponding
// push.
export function lspo_object(specification, croom, rawEnv = {}) {
    const env = specialObjectEnvironment(rawEnv);
    const context = env.spObjectContext;
    const entryDepth = context.containers.length;
    const normalized = normalizeSpecification(specification, context, env.state);
    const exactType = normalized.id == null
        ? null
        : objectType(normalized.id, env.state);
    let remaining = normalized.id == null ? 0 : normalized.quantity;
    let obj;
    let completed = false;
    const cleanup = () => {
        if (normalized.container
            && (completed || context.containers.length > entryDepth)) {
            spo_pop_container(context);
        }
    };
    const finish = (created) => {
        obj = created;
        --remaining;
        if (remaining > 0 && exactType && !exactType.oc_merge) {
            const next = createOneObject(normalized, croom, env);
            return next && typeof next.then === 'function'
                ? next.then(finish) : finish(next);
        }

        if (typeof normalized.contents === 'function') {
            const maybeContents = normalized.contents(obj, env);
            const finishContents = () => {
                completed = true;
                return obj;
            };
            if (maybeContents && typeof maybeContents.then === 'function')
                return maybeContents.then(finishContents);
        }
        completed = true;
        return obj;
    };
    try {
        const first = createOneObject(normalized, croom, env);
        const result = first && typeof first.then === 'function'
            ? first.then(finish) : finish(first);
        if (result && typeof result.then === 'function')
            return result.finally(cleanup);
        cleanup();
        return result;
    } catch (error) {
        cleanup();
        throw error;
    }
}
