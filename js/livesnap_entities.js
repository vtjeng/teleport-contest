// ── Entity records (FIELDS 6, 7, 9.4, 9.5, 10) ──
//
// Monster, Object, LightSource and Timer records, and the global entity
// registries, orderings and scheduler. A level part's own registries call
// monsterRecord() and objectRecord() with w.part set to that level; the
// global part calls globalEntities(), globalOrdering() and scheduler() with
// w.part = 'global'. Ownership (which part holds an entity) comes from
// prepareWriter() in js/livesnap.js.
//
// The port keeps C's struct monst and struct obj members under their C
// names (js/makemon.js, js/mkobj.js), and each mextra / oextra arm under its
// C name (mon.mextra.edog is C's EDOG(mon), obj.oextra.omonst is OMONST(obj)).
// C unions keep one JS member: obj.v is ocontainer or ocarry.

import { chain, int64, key, levelAddress, levelId, monsterId, objectId, species, xy }
    from './livesnap.js';
import { CONDITION_SEMANTICS, OBJECT_CONDITION, OBJECT_STATE, VALUES }
    from './livesnap_registry.js';
import {
    I_SPECIAL, LS_OBJECT, NON_PM, OBJ_BURIED, OBJ_CONTAINED, OBJ_DELETED, OBJ_FLOOR,
    OBJ_INVENT, OBJ_MIGRATING, OBJ_MINVENT, OBJ_ONBILL, ROOMOFFSET, TIMER_LEVEL,
} from './const.js';
import { SADDLE } from './objects.js';

const bit = (value, mask) => (value & mask) !== 0;
// urooms, eshk.shoproom and epri.shroom carry ROOMOFFSET (FIELDS 8.3).
const room = (biased) => `room:${biased - ROOMOFFSET}`;
// C aligntyp (A_LAWFUL 1 .. A_NONE -128) to its registry key.
const alignment = (value) => key('alignment', value);

// The part that owns an entity: its claimed part, or the part being written.
const ownerOf = (w, entity) => w.owner.get(entity) ?? w.part;

// Lookups built once per export, kept on the writer (never on game state):
// monsters by m_id, the shopkeeper whose bill names an o_id, and the timer
// count of each object (C's obj->timed, recounted from the queues).
function index(w) {
    if (w.entityIndex) return w.entityIndex;
    const byMid = new Map();
    const billOwner = new Map();
    const timed = new Map();
    for (const entity of w.owner.keys()) {
        if (!('m_id' in entity)) continue;
        byMid.set(entity.m_id, entity);
        const eshk = entity.mextra?.eshk;
        for (const entry of eshk?.bill?.slice(0, eshk.billct) ?? [])
            billOwner.set(entry.bo_id, entity);
    }
    for (const { timer } of allTimers(w)) {
        if (timer.kind !== TIMER_LEVEL)
            timed.set(timer.arg, (timed.get(timer.arg) ?? 0) + 1);
    }
    return (w.entityIndex = { byMid, billOwner, timed });
}

// ── Monster (FIELDS 6.1) ──

// MonsterStatuses: [wire field, struct monst member].
const MONSTER_STATUSES = [
    ['female', 'female'], ['invisible', 'minvis'], ['invisibilityBlocked', 'invis_blkd'],
    ['intrinsicallyInvisible', 'perminvis'], ['cancelled', 'mcan'], ['buried', 'mburied'],
    ['undetected', 'mundetected'], ['canSee', 'mcansee'], ['revived', 'mrevived'],
    ['cloned', 'mcloned'], ['vengeful', 'mavenge'], ['fleeing', 'mflee'],
    ['sleeping', 'msleeping'], ['stunned', 'mstun'], ['canMove', 'mcanmove'],
    ['confused', 'mconf'], ['peaceful', 'mpeaceful'], ['trapped', 'mtrapped'],
    ['leashed', 'mleashed'], ['shopkeeper', 'isshk'], ['minion', 'isminion'],
    ['vaultGuard', 'isgd'], ['priest', 'ispriest'], ['wizard', 'iswiz'],
    ['temporarilyLit', 'mtemplit'], ['everSeen', 'meverseen'],
    ['currentlySpotted', 'mspotted'], ['wandExperienced', 'mwandexp'],
    ['generatedWithLevel', 'mgenmklev'],
];

// MonsterTransitState: [wire field, mstate bit] (monst.h MON_*).
const TRANSIT_BITS = [
    ['bubbleMoving', 0x10], // MON_BUBBLEMOVE
    ['endgameFree', 0x20], // MON_ENDGAME_FREE
    ['endgameMigrating', 0x40], // MON_ENDGAME_MIGR
    ['obliterate', 0x80], // MON_OBLITERATE
    ['stillArriving', 0x100], // MON_STILL_ARRIVING
];
// mstate bits that placement and transitState represent: MON_DETACH,
// MON_MIGRATING, MON_LIMBO and the five transit bits. Any other bit
// (MON_OFFMAP left on a migrating monster, MON_PARKED, the terrain-fallout
// bits 0x70000000) is residue: then unmodeledState.mstate carries the whole
// word (FIELDS 6.1).
const MSTATE_MODELED = 0x02 | 0x04 | 0x08 | 0x1f0;

const SPEEDS = ['normal', 'slowed', 'fast']; // mspeed 0, MSLOW 1, MFAST 2

// placement (FIELDS 6.1) from the chain and mstate: C's limbo is
// MON_LIMBO | MON_MIGRATING; a monster on gm.mydogs travels with the hero;
// one dead on its level's list (DEADMONSTER, mhp < 1) awaits dmonsfree().
function monsterPlacement(w, mon) {
    if (bit(mon.mstate, 0x08)) return 'limbo';
    if (bit(mon.mstate, 0x04)) return 'migrating';
    if (chain(w.state.gm?.mydogs, 'nmon').includes(mon)) return 'following';
    if (mon.mhp < 1) return 'deleted';
    if (bit(mon.mstate, 0x02)) return 'detached';
    return 'floor';
}

// MonsterAppearance (FIELDS 6.1) from m_ap_type (M_AP_TYPMASK 7, flag
// M_AP_F_DKNOWN 8), mappearance and mextra.mcorpsenm. Also the polymorphed
// hero's disguise (youmonst).
export function monsterAppearance(w, mon) {
    const value = mon.mappearance;
    const corpsenm = mon.mextra?.mcorpsenm ?? NON_PM;
    const out = { kind: 'self', value: null, descriptionKnown: bit(mon.m_ap_type, 8) };
    switch (mon.m_ap_type & 7) {
    case 1: // M_AP_FURNITURE: a map symbol; an altar's AM_* mask is in mcorpsenm
        out.kind = 'map feature';
        out.value = key('mapSymbol', value);
        // Amask2align(): AM_MASK 7 holds 0 none, 1 chaotic, 2 neutral, 4 lawful.
        if (out.value === 'altar')
            out.altarAlignment = ['unaligned', 'chaotic', 'neutral', , 'lawful'][corpsenm & 7];
        break;
    case 2: // M_AP_OBJECT: an object type; mcorpsenm its species or fruit id
        out.kind = 'object';
        out.value = key('object', value);
        if (['figurine', 'corpse', 'egg', 'tin', 'statue'].includes(out.value))
            out.objectSpecies = species(corpsenm);
        else if (out.value === 'slime mold') out.fruit = `fruit:${corpsenm}`;
        break;
    case 3: // M_AP_MONSTER
        out.kind = 'monster';
        out.value = species(value);
        break;
    }
    return out;
}

// TerrainFlagState (FIELDS 9.8) of a vault guard's fake-corridor cell
// (struct fakecorridor ftyp and flags). The level part decomposes map cells
// the same way; at a merge this should become that one function.
function terrainFlagState(typ, flags) {
    const out = { terrain: key('terrain', typ) };
    let named = 0;
    const take = (mask, field, value) => {
        named |= mask;
        out[field] = value;
    };
    if (typ <= 13 || typ === 22) { // STONE, walls, DBWALL, TREE, IRONBARS
        if (typ >= 1 && typ <= 12) take(7, 'wallMode', flags & 7); // WM_MASK
        if (typ === 13) { // TREE_LOOTED 1, TREE_SWARM 2
            take(1, 'treeLooted', bit(flags, 1));
            take(2, 'treeSwarmReleased', bit(flags, 2));
        }
        take(8, 'wallNonDiggable', bit(flags, 8)); // W_NONDIGGABLE
        take(16, 'wallNonPassable', bit(flags, 16)); // W_NONPASSWALL
    } else if (typ === 14) { // SDOOR: wall mode, D_LOCKED 8, D_TRAPPED 16
        take(7, 'wallMode', flags & 7);
        take(8, 'doorState', bit(flags, 8) ? 'locked' : null);
        take(16, 'doorTrapped', bit(flags, 16));
    } else if (typ === 23) { // DOOR: D_BROKEN 1, D_ISOPEN 2, D_CLOSED 4, D_LOCKED 8
        take(15, 'doorState', ['locked', 'closed', 'open', 'broken']
            .find((_, i) => bit(flags, 8 >> i)) ?? 'doorway');
        take(16, 'doorTrapped', bit(flags, 16));
    }
    out.terrainTransitionResidue = flags & ~named & 31;
    return out;
}

// `part` is the part whose chains hold the monster; an embedded remnant
// (OMONST) takes its object's part.
export function monsterRecord(w, mon, part = ownerOf(w, mon)) {
    const placement = monsterPlacement(w, mon);
    const migrating = placement === 'migrating' || placement === 'limbo';
    // A level the hero left keeps pet times relative to the move it was left
    // (js/save.js shift_level_edog_times()); the wire holds absolute moves.
    const lev = w.levels.find((l) => l.id === part);
    const away = lev && !lev.current ? lev.omoves : 0;
    const record = {
        id: monsterId(mon),
        species: species(mon.mnum), // mnum: the mons[] index of mon.data
        originalShapechangerSpecies: species(mon.cham),
        placement,
        position: placement === 'floor' || mon.mx || mon.my ? [mon.mx, mon.my] : null,
        // mux/muy and mtrack[] hold migration data while migrating (dog.c
        // migrate_to_level()).
        believedHeroPosition: migrating ? [0, 0] : [mon.mux, mon.muy],
        track: migrating ? [] : mon.mtrack.map(xy),
        goal: xy(mon.mgoal),
        hitPoints: mon.mhp,
        maximumHitPoints: mon.mhpmax,
        level: mon.m_lev,
        alignmentValue: mon.malign,
        movement: mon.movement,
        speed: SPEEDS[mon.mspeed],
        intrinsicSpeed: SPEEDS[mon.permspeed],
        lastMove: int64(mon.mlstmv),
        specialCooldown: mon.mspec_used,
        eatingTurns: mon.meating,
        tameness: mon.mtame,
        fleeTurns: mon.mfleetim,
        blindTurns: mon.mblinded,
        frozenTurns: mon.mfrozen,
        strategy: int64(mon.mstrategy >>> 0), // unsigned long
        trapKnowledge: int64(mon.mtrapseen | 0), // signed long; ~0L is -1
        transitState: Object.fromEntries(TRANSIT_BITS.map(([f, m]) => [f, bit(mon.mstate, m)])),
        speciesLeftovers: bit(mon.migflags, 8192), // MIGR_LEFTOVERS
        intrinsicResistances: int64(mon.mintrinsics),
        extrinsicResistances: int64(mon.mextrinsics),
        observedHeroResistances: int64(mon.seen_resistance),
        statuses: Object.fromEntries(MONSTER_STATUSES.map(([f, m]) => [f, Boolean(mon[m])])),
        appearance: monsterAppearance(w, mon),
        inventory: chain(mon.minvent, 'nobj').map(objectId),
        wielded: w.objectRef(mon.mw),
        // misc_worn_check, without I_SPECIAL, which asks for a later
        // m_dowear() reassessment (FIELDS 10.4).
        wornMask: int64(mon.misc_worn_check & ~I_SPECIAL),
        gearRecheckPending: bit(mon.misc_worn_check, I_SPECIAL),
        weaponPreference: key('weaponCheck', mon.weapon_check),
        // wormno is the level worm's number, or the segment count while
        // migrating (dog.c migrate_to_level()).
        wormState: !mon.wormno ? { kind: 'none' }
            : migrating ? { kind: 'detached segments', segmentCount: mon.wormno }
                : { kind: 'level worm', wormId: `worm:${mon.wormno}` },
        extra: monsterExtra(w, mon, away),
        extensions: {},
    };
    if (migrating) {
        // dog.c migrate_to_level(): (mux, muy) is the destination d_level,
        // mtrack[0] the MIGR_* arrival and xyflags (1 from deeper, 2 from
        // the Wizard's Tower), mtrack[1] the arrival square, mtrack[2] the
        // origin d_level.
        const [arrive, square, origin] = mon.mtrack;
        Object.assign(record, {
            destinationLevel: levelId(w.state, { dnum: mon.mux, dlevel: mon.muy }),
            arrivalMode: key('migrationArrival', arrive.x),
            preferredPosition: xy(square),
            originLevel: levelAddress(w.state, { dnum: origin.x, dlevel: origin.y }),
            arrivingFromDeeperLevel: bit(arrive.y, 1),
            originWasWizardTower: bit(arrive.y, 2),
        });
    }
    if (mon.mstate & ~MSTATE_MODELED) record.unmodeledState = { mstate: mon.mstate };
    return record;
}

// MonsterExtra (FIELDS 6.1): every mextra arm, null when absent. Each arm's
// parentMonster comes from containment, never from C's parentmid.
function monsterExtra(w, mon, away) {
    const x = mon.mextra ?? {};
    const parentMonster = monsterId(mon);
    const { egd, epri, eshk, emin, edog, ebones } = x;
    return {
        givenName: x.mgivenname || null, // MGIVENNAME
        vaultGuard: egd ? { // EGD
            parentMonster,
            restoreCursor: egd.fcbeg,
            constructedLength: egd.fcend,
            vaultRoom: `room:${egd.vroom}`, // an unbiased rooms[] index
            goal: [egd.gdx, egd.gdy],
            previousPosition: [egd.ogx, egd.ogy],
            homeLevel: levelId(w.state, egd.gdlevel),
            warningCount: egd.warncnt,
            dropGoldDemandCount: egd.dropgoldcnt,
            released: Boolean(egd.gddone),
            witnessFlags: int64(egd.witness),
            fakeCorridor: egd.fakecorr.slice(0, egd.fcend).map((c) => ({
                position: [c.fx, c.fy], state: terrainFlagState(c.ftyp, c.flags),
            })),
        } : null,
        priest: epri ? { // EPRI
            parentMonster,
            shrineAlignment: alignment(epri.shralign),
            shrineRoom: room(epri.shroom),
            shrinePosition: xy(epri.shrpos),
            shrineLevel: levelId(w.state, epri.shrlevel),
            cheapskateCount: epri.cheapskate_count ?? 0,
            lastIntoneMove: int64(epri.intone_time),
            lastEnterMove: int64(epri.enter_time),
            lastHostileMove: int64(epri.hostile_time),
            lastPeacefulMove: int64(epri.peaceful_time),
        } : null,
        shopkeeper: eshk ? { // ESHK
            parentMonster,
            robbed: int64(eshk.robbed),
            credit: int64(eshk.credit),
            debit: int64(eshk.debit),
            loan: int64(eshk.loan),
            shopType: key('roomType', eshk.shoptype),
            shopRoom: room(eshk.shoproom),
            following: Boolean(eshk.following),
            surcharge: Boolean(eshk.surcharge),
            dismissKops: Boolean(eshk.dismiss_kops),
            homePosition: xy(eshk.shk),
            doorPosition: xy(eshk.shd),
            shopLevel: levelId(w.state, eshk.shoplevel),
            // bill[0 .. billct), struct bill_x { bo_id, useup, price, bquan }.
            bill: eshk.bill.slice(0, eshk.billct).map((b) => ({
                objectId: `object:${b.bo_id}`, usedUp: Boolean(b.useup),
                unitPrice: int64(b.price), usedQuantity: int64(b.bquan),
            })),
            // C's (struct bill_x *) -1000 sentinel in bill_p (shk.c).
            occupancyRecheckPending: eshk.bill_p === -1000,
            breakSequence: eshk.break_seq,
            sequenceWasPeaceful: Boolean(eshk.seq_peaceful),
            visitCount: eshk.visitct,
            customerName: eshk.customer,
            shopkeeperName: eshk.shknam,
        } : null,
        minion: emin ? { // EMIN
            parentMonster, alignment: alignment(emin.min_align), renegade: Boolean(emin.renegade),
        } : null,
        pet: edog ? { // EDOG
            parentMonster,
            lastDropMove: int64(edog.droptime + away),
            lastDropDistance: edog.dropdist,
            apport: edog.apport,
            lastWhistleMove: int64(edog.whistletime),
            hungryAtMove: int64(edog.hungrytime + away),
            previousGoal: xy(edog.ogoal),
            abuse: edog.abuse,
            revivals: edog.revivals,
            maximumHpPenalty: edog.mhpmax_penalty,
            heroTriedToKill: Boolean(edog.killed_by_u),
        } : null,
        bones: ebones ? { // EBONES; oldalign is the dead hero's u.ualign
            parentMonster,
            role: key('role', ebones.role),
            race: key('race', ebones.race),
            oldAlignment: {
                type: alignment(ebones.oldalign?.type ?? 0),
                record: ebones.oldalign?.record ?? 0,
                abuse: ebones.oldalign?.abuse ?? 0,
            },
            experienceLevelAtDeath: ebones.deathlevel,
            luck: ebones.luck,
            species: species(ebones.mnum),
            female: Boolean(ebones.female),
            demigod: Boolean(ebones.demigod),
            crowned: Boolean(ebones.crowned),
        } : null,
    };
}

// ── Object (FIELDS 7.1) ──

// Boolean object fields: [wire field, struct obj member].
const OBJECT_FLAGS = [
    ['blessed', 'blessed'], ['cursed', 'cursed'], ['knownExact', 'known'],
    ['knownDescription', 'dknown'], ['knownBuc', 'bknown'], ['knownErosionProof', 'rknown'],
    ['knownContents', 'cknown'], ['knownLock', 'lknown'], ['knownTrap', 'tknown'],
    ['unpaid', 'unpaid'], ['noCharge', 'no_charge'], ['lit', 'lamplit'],
    ['greased', 'greased'], ['globby', 'globby'], ['pickedUpPreviously', 'pickup_prev'],
    ['ghostly', 'ghostly'],
];

// how_lost (obj.h LOST_NONE, LOST_THROWN, LOST_DROPPED, LOST_STOLEN,
// LOST_EXPLODING) to lossReason.
const LOSS_REASONS = ['none', 'other', 'dropped', 'stolen', 'destroyed'];
// spe & CORPSTAT_GENDER: CORPSTAT_RANDOM 0, FEMALE 1, MALE 2, NEUTER 3.
const CORPSE_GENDERS = ['unspecified', 'female', 'male', 'neuter'];

// ObjectPlacement (FIELDS 7.1) from obj.where and the owning chain.
function objectPlacement(w, obj) {
    const level = ownerOf(w, obj);
    switch (obj.where) {
    case OBJ_FLOOR: return { kind: 'floor', level };
    case OBJ_BURIED: return { kind: 'buried', level };
    case OBJ_CONTAINED: return { kind: 'contained', container: w.objectRef(obj.v) };
    case OBJ_INVENT: return { kind: 'hero-inventory' };
    case OBJ_MINVENT: return { kind: 'monster-inventory', monster: w.monsterRef(obj.v) };
    case OBJ_ONBILL:
        return { kind: 'shop-bill', shopkeeper: w.monsterRef(index(w).billOwner.get(obj.o_id)) };
    case OBJ_DELETED: return { kind: 'deleted' };
    case OBJ_MIGRATING: {
        // (ox, oy) is the destination d_level (zero for none), owornmask
        // the MIGR_* arrival plus MIGR_NOBREAK 1024, MIGR_NOSCATTER 2048,
        // MIGR_TO_SPECIES 4096 and MIGR_LEFTOVERS 8192, and migr_species
        // (corpsenm) the M2_* trait mask a receiving monster must have.
        const mask = obj.owornmask;
        const toSpecies = bit(mask, 4096);
        return {
            kind: 'migrating',
            destination: obj.ox || obj.oy
                ? levelAddress(w.state, { dnum: obj.ox, dlevel: obj.oy }) : null,
            migrationOrigin: levelAddress(w.state,
                { dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel }),
            arrival: key('migrationArrival', mask & 1023),
            doNotBreak: bit(mask, 1024),
            doNotScatter: bit(mask, 2048),
            toSpecies,
            leftovers: bit(mask, 8192),
            migrationTraits: toSpecies ? Object.entries(VALUES.migrationTrait)
                .filter(([v]) => bit(obj.corpsenm, Number(v))).map(([, k]) => k) : [],
        };
    }
    default: return { kind: 'free' }; // OBJ_FREE, OBJ_LUAFREE
    }
}

// The direct fields that the type's registry stateKind selects (FIELDS 7.1
// table), written into `out`. A spe outside a typed field's range writes
// the range minimum's typed value and puts the raw spe in `raw`
// (unmodeledState).
function typeFields(w, obj, kind, out, raw) {
    const { spe, corpsenm } = obj;
    const within = (lo, hi) => {
        if (spe >= lo && spe <= hi) return spe;
        raw.spe = spe;
        return lo;
    };
    switch (kind) {
    case 'enchantment': out.enchantment = spe; break;
    case 'charges': out.charges = spe; break;
    case 'statue': out.historic = bit(spe, 4); // CORPSTAT_HISTORIC
    // falls through
    case 'corpse': case 'figurine':
        out.species = species(corpsenm);
        out.gender = CORPSE_GENDERS[spe & 3];
        if (spe & ~(kind === 'statue' ? 7 : 3)) raw.spe = spe;
        break;
    case 'egg': // spe 1 laid by the hero, 2 upgraded with royal jelly
        out.species = species(corpsenm);
        out.laidByHero = within(0, 2) === 1;
        out.royalJellyUpgraded = spe === 2;
        break;
    case 'tin': // eat.c set_tin_variety(): spe 1 spinach, -(variety + 1)
        out.species = species(corpsenm);
        out.preparation = null;
        if (spe === 1) out.tinContents = 'spinach';
        else if (corpsenm === NON_PM) {
            out.tinContents = 'empty';
            if (spe) raw.spe = spe;
        } else {
            out.tinContents = 'monster';
            out.preparation = spe < 0 ? key('tinPreparation', -spe - 1) : null;
            if (spe && !out.preparation) raw.spe = spe;
        }
        break;
    case 'fruit': out.fruit = `fruit:${spe}`; break; // the fid of its fruit name
    case 'candy wrapper': out.wrapper = key('candyWrapper', within(1, 12)); break;
    case 'towel': out.wetness = within(0, 7); break;
    case 'candelabrum': out.attachedCandles = within(0, 7); break;
    case 'magic lamp': out.djinniPresent = within(0, 1) === 1; break;
    case 'special container':
        out.specialContents = ['ordinary', "Schrodinger's cat", 'royal coffers'][within(0, 2)];
        break;
    case 'leash': // leashmon: the m_id of the leashed monster, or 0
        out.leashedMonster = corpsenm ? w.monsterRef(index(w).byMid.get(corpsenm)) : null;
        break;
    case 'potion origin': // fromsink
        out.fromSink = corpsenm === 1;
        if (corpsenm !== 0 && corpsenm !== 1) raw.corpsenm = corpsenm;
        break;
    case 'spellbook study': out.studyCount = obj.usecount; break; // spestudied
    case 'novel': out.novelIndex = corpsenm; out.studyCount = obj.usecount; break; // novelidx
    case 'scare monster scroll': out.pickupState = within(0, 1) ? 'picked up' : 'untouched'; break;
    case 'mail scroll': out.provenance = ['normal', 'bones or wish', 'written'][within(0, 2)]; break;
    case 'venom': out.createdByHero = within(0, 1) === 1; break;
    case 'light origin': out.transformedFromSpecialLight = within(0, 1) === 0; break;
    case 'stack variant': out.stackVariant = within(0, 7); break;
    default: if (spe) raw.spe = spe; // 'none'
    }
}

export function objectRecord(w, obj) {
    const kind = OBJECT_STATE[obj.otyp];
    const semantics = CONDITION_SEMANTICS[OBJECT_CONDITION[obj.otyp]];
    const raw = {};
    const placement = objectPlacement(w, obj);
    // otrapped, obroken and olocked are typed only where the registry's
    // conditionSemantics names a meaning; otherwise unmodeledState holds them.
    const shared = (member, meaningful) => {
        if (meaningful) return Boolean(obj[member]);
        if (obj[member]) raw[member] = 1;
        return false;
    };
    const oextra = obj.oextra ?? {};
    const record = {
        id: objectId(obj),
        type: key('object', obj.otyp),
        placement,
        position: placement.kind === 'floor' || placement.kind === 'buried'
            ? [obj.ox, obj.oy] : null,
        quantity: int64(obj.quan),
        weight: obj.owt,
        inventoryLetter: obj.invlet || '',
        artifact: obj.oartifact ? key('artifact', obj.oartifact) : null,
        age: int64(obj.age),
        // A migrating object's owornmask holds its arrival (placement above).
        wornMask: int64(placement.kind === 'migrating' ? 0 : obj.owornmask),
        propertiesMask: '0', // struct obj has no property mask in 5.0
        nutritionRemaining: obj.oeaten,
        timersAttached: index(w).timed.get(obj) ?? 0,
        condition: {
            primaryDamage: obj.oeroded,
            secondaryDamage: obj.oeroded2,
            damageProof: Boolean(obj.oerodeproof),
            rechargeCount: obj.recharged, // also a corpse's on_ice
            onIce: semantics.recharge === 'on ice' && obj.recharged !== 0,
            locked: shared('olocked', semantics.broken === 'broken lock'),
            broken: shared('obroken', semantics.broken !== 'none'),
            hazardActive: shared('otrapped', semantics.hazard !== 'none'),
        },
        ...Object.fromEntries(OBJECT_FLAGS.map(([f, m]) => [f, Boolean(obj[m])])),
        lossReason: LOSS_REASONS[obj.how_lost],
        nameSource: !oextra.oname ? 'none' : obj.oartifact ? 'artifact'
            : obj.ghostly ? 'bones' : 'player',
        contents: chain(obj.cobj, 'nobj').map(objectId),
        extra: {
            givenName: oextra.oname || null, // ONAME
            // OMONST: the remembered monster of a corpse, statue or figurine,
            // a nested record in this object's part.
            attachedMonster: oextra.omonst ? monsterRecord(w, oextra.omonst, ownerOf(w, obj)) : null,
            // OMID: a glob's billing weight, otherwise a ghost's m_id.
            associatedIdentity: !obj.globby && oextra.omid ? `monster:${oextra.omid}` : null,
            billingWeight: obj.globby && oextra.omid ? oextra.omid : null,
        },
        extensions: {},
    };
    // Unless toSpecies reuses corpsenm as a trait mask, the type fields stand.
    if (!placement.toSpecies) typeFields(w, obj, kind, record, raw);
    // usecount is spestudied on books and novels, wishedfor on the rest.
    if (obj.usecount && kind !== 'spellbook study' && kind !== 'novel') raw.usecount = obj.usecount;
    if (obj.bypass) raw.bypass = 1;
    if (obj.otyp === SADDLE && placement.kind !== 'migrating' && obj.corpsenm !== NON_PM) {
        record.extensions['org.nethack.saddle-carrier-history']
            = { formerCarrier: `monster:${obj.corpsenm}` };
    }
    if (Object.keys(raw).length) record.unmodeledState = raw;
    return record;
}

// ── Light sources (FIELDS 9.4) and timers (FIELDS 9.5) ──

// C's light_source: `id` is the object or monster (`type` LS_OBJECT 1 or
// LS_MONSTER 2) and `range` its radius; the hero's own light names
// youmonst. Its owner part follows the target's.
function lightTarget(w, ls) {
    const hero = ls.id === w.state.youmonst;
    const id = hero ? 'light:hero'
        : ls.type === LS_OBJECT ? `light:object:${ls.id.o_id}` : `light:monster:${ls.id.m_id}`;
    return { id, hero, owner: hero ? 'global' : ownerOf(w, ls.id) };
}

export function lightRecord(w, ls) {
    const { id, hero } = lightTarget(w, ls);
    return {
        id,
        target: hero ? null : ls.type === LS_OBJECT ? w.objectRef(ls.id) : w.monsterRef(ls.id),
        radius: ls.range,
        heroAttached: hero,
        extensions: {},
    };
}

// Every timer, with the level part a TIMER_LEVEL timer belongs to: the live
// queue (gt.timer_base) holds the current level's and the global timers;
// each level the hero left keeps the batch js/save.js savelev() unlinked.
function allTimers(w) {
    return w.levels.flatMap((lev) => (lev.current ? chain(w.state.gt?.timer_base, 'next')
        : lev.timers ?? []).map((timer) => ({ timer, level: lev.id })));
}

// struct timer: timeout is the absolute move it fires, tid its id,
// func_index its timeout_funcs[] row, arg the object (TIMER_OBJECT) or, for
// melt_ice_away (TIMER_LEVEL), the square packed as (x << 16) | y.
export function timerRecord(w, timer, level = w.currentLevel.id) {
    const isLevel = timer.kind === TIMER_LEVEL;
    return {
        id: `timer:${timer.tid}`,
        deadline: int64(timer.timeout),
        kind: isLevel ? 'level' : 'object',
        action: key('timerAction', timer.func_index),
        target: isLevel ? { level, position: [(timer.arg >>> 16) & 0xffff, timer.arg & 0xffff] }
            : w.objectRef(timer.arg),
        extensions: {},
    };
}

// ── Global collections (FIELDS 10) ──

// Every light, in order: the live chain (gl.light_base, the current level's
// and the global lights together), then each level the hero left, in
// ascending ledger order (w.levels order).
const allLights = (w) => w.levels.flatMap((lev) => lev.lights ?? []);

const registry = (w, list, write) => Object.fromEntries(list.map((entity) => {
    const record = write(w, entity);
    return [record.id, record];
}));

export function globalEntities(w) {
    return {
        monsters: registry(w, w.monsters.get('global') ?? [], monsterRecord),
        objects: registry(w, w.objects.get('global') ?? [], objectRecord),
        timers: Object.fromEntries(allTimers(w).map(({ timer, level }) =>
            [`timer:${timer.tid}`, timerRecord(w, timer, level)])),
        lightSources: registry(w, allLights(w).filter((ls) => lightTarget(w, ls).owner === 'global'),
            lightRecord),
    };
}

export function globalOrdering(w) {
    const ids = (first, link, id) => chain(first, link).map(id);
    return {
        migratingMonsters: ids(w.state.gm?.migrating_mons, 'nmon', monsterId),
        migratingObjects: ids(w.state.gm?.migrating_objs, 'nobj', objectId),
        // gb.billobjs of the current level, then of each level left.
        billObjects: w.levels.flatMap((lev) => ids(lev.billobjs, 'nobj', objectId)),
        followersInTransit: ids(w.state.gm?.mydogs, 'nmon', monsterId), // gm.mydogs
        lightSources: allLights(w).map((ls) => {
            const { id, owner } = lightTarget(w, ls);
            return w.refTo('lightSources', id, owner);
        }),
    };
}

// timerQueue: the live queue first, then each left level's saved batch.
export function scheduler(w) {
    return { timerQueue: allTimers(w).map(({ timer }) => `timer:${timer.tid}`), extensions: {} };
}

// The lights a level part owns, in its local order, for its
// LevelEntities.lightSources and LevelOrdering.lightSources.
export function levelLights(w, lev) {
    return allLights(w).filter((ls) => lightTarget(w, ls).owner === lev.id);
}
