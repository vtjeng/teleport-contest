// livesnap.js -- Livesnap export: a portable JSON save of the whole game at a
// top-level command boundary.
//
// The format is specified by the Phase II kit:
//   phase2/state/FIELDS.md          the normative field registry (cited below
//                                   by section number, e.g. "FIELDS 5.1");
//   phase2/state/livesnap.schema.json   its JSON Schema;
//   phase2/state/nethack-5.0.0.json the ruleset registry, whose enum keys
//                                   js/livesnap_registry.js copies;
//   phase2/state/authority.json     which field owns each fact;
//   phase2/state/derivations.json   what an importer rebuilds.
//
// exportLivesnap(state, launch, counters) returns one `mazes-phase2-session-3`
// record (FIELDS 0): { format, config, settings, game }, where `game` is a
// `nethack-livesnap-bundle-1` bundle of a manifest and parts:
//   global        hero, flags, dungeon topology, knowledge, global entities;
//   level:<n>     one part per retained level, keyed by its ledger number:
//                 the current level (state.level) and each level the hero
//                 has left (state._savedLevels[ledger], written by
//                 js/save.js savelev());
//   presentation  what the screen shows (message window, drawn glyphs).
//
// The port keeps C's structures under C's names, so most fields are one
// read: `state.u.uhp` is C's u.uhp, `state.context` is svc.context,
// `state.flags` and `state.iflags` are flags and iflags, `state.level` is
// svl.level, and so on. Each mapping below names the C value it reads.
//
// The export is a pure read. It draws no random number (the display RNG
// included), changes no game state and calls nothing that does: js/save.js
// savelev() and its helpers unlink timers and lights, and accessors such as
// js/dungeon.js level_info() create entries, so the chains are walked here
// directly. A command boundary has no occupation, prompt or pending level
// change, so call-stack state needs no field (FIELDS 12.1).
//
// Every record is written with explicit values for fields that have a
// schema default; the judge expands defaults before comparing (FIELDS 0),
// so explicit and elided defaults compare equal. Only members marked
// "O, absent", fields that an object's type does not select, and all-default
// map columns are left out.

import { KEYS, VALUES } from './livesnap_registry.js';
import { ledger_no, depth } from './dungeon.js';
import { isaac64_init } from './isaac64.js';
import { messageWindow } from './tty_message.js';
// The sections below are being written in their own files and will be
// merged into this module.
import * as entities from './livesnap_entities.js';
// TEMP until js/livesnap_level.js lands.
const level = { rememberedGlyph: () => ({ kind: 'unexplored' }), levelDocument: () => ({ roomOrder: [] }), presentationDocument: () => ({}) };
import * as dungeon from './livesnap_dungeon.js';

// ── Wire helpers (FIELDS 1) ──

// int64: a canonical decimal string.
export function int64(value) {
    return String(Math.trunc(Number(value ?? 0)));
}

// The registry key of a C index (KEYS) or C value (VALUES); null when the
// index names nothing, which a nullable field writes as null.
export function key(table, index) {
    const keys = KEYS[table] ?? VALUES[table];
    return keys?.[index] ?? null;
}

// A monster species key; C's NON_PM (-1) is null.
export function species(index) {
    return index >= 0 ? key('monster', index) : null;
}

export const xy = (p) => [p.x, p.y];

// Canonical identifiers (FIELDS 0 table).
export const monsterId = (mon) => `monster:${mon.m_id}`;
export const objectId = (obj) => `object:${obj.o_id}`;

// level:<ledger> of a C d_level { dnum, dlevel }; null for C's "no level"
// (dlevel 0, or a dnum outside the dungeon table).
export function levelId(state, dlev) {
    if (!dlev || dlev.dlevel <= 0 || !state.dungeons?.[dlev.dnum]) return null;
    return `level:${ledger_no(dlev, state)}`;
}

// LevelAddress (FIELDS 3.1) of a d_level.
export function levelAddress(state, dlev) {
    return {
        levelId: levelId(state, dlev),
        dungeon: state.dungeons[dlev.dnum].dname,
        depth: depth(dlev, state),
        ledger: ledger_no(dlev, state),
    };
}

// Walk a C linked list: `next` names the link member (nobj, nmon, ...).
export function chain(first, next) {
    const out = [];
    for (let node = first; node; node = node[next]) out.push(node);
    return out;
}

// ── Ownership ──
//
// Every object and monster belongs to exactly one part (FIELDS 10.1): the
// level part whose chains hold it, or global for the hero's inventory,
// migrating entities, bill objects and anything else off every level. A
// reference to an entity is `#/entities/<kind>/<id>` inside its own part and
// `<partId>#/entities/<kind>/<id>` from another part (FIELDS 0). Writer
// records each entity's owner once, before any part is written, so every
// reference can be scoped.
export class Writer {
    constructor(state) {
        this.state = state;
        this.owner = new Map();   // monster or object -> part id
        this.objects = new Map(); // part id -> objects in claim order
        this.monsters = new Map(); // part id -> top-level monsters
        this.part = 'global';     // the part being written
    }

    // Claim an object and, recursively, its container contents.
    claimObject(obj, part) {
        if (this.owner.has(obj)) return;
        this.owner.set(obj, part);
        if (!this.objects.has(part)) this.objects.set(part, []);
        this.objects.get(part).push(obj);
        for (const inner of chain(obj.cobj, 'nobj')) this.claimObject(inner, part);
    }

    // Claim a top-level monster and its inventory.
    claimMonster(mon, part) {
        if (this.owner.has(mon)) return;
        this.owner.set(mon, part);
        if (!this.monsters.has(part)) this.monsters.set(part, []);
        this.monsters.get(part).push(mon);
        for (const obj of chain(mon.minvent, 'nobj')) this.claimObject(obj, part);
    }

    // { $ref } to an entity of `kind` ('objects', 'monsters', ...) owned by
    // `owner`, scoped from the part being written; null for no entity.
    refTo(kind, id, owner) {
        const scope = owner === this.part ? '' : owner;
        return { $ref: `${scope}#/entities/${kind}/${id}` };
    }

    objectRef(obj) {
        if (!obj) return null;
        return this.refTo('objects', objectId(obj), this.owner.get(obj) ?? this.part);
    }

    monsterRef(mon) {
        if (!mon) return null;
        return this.refTo('monsters', monsterId(mon), this.owner.get(mon) ?? this.part);
    }
}

// ── Retained levels ──
//
// One descriptor per level part, in ascending ledger order with the current
// level first. The current level's pieces live on `state` (C's svl.level,
// gs.stairs, head_engr, ...); a level the hero has left keeps the same
// pieces in the snapshot js/save.js savelev() stored, whose turn stamps
// (level flags' stasis_until, pets' edog times) savelev() made relative to
// `omoves`, the move the hero left it (C's saved level timestamp).
export function retainedLevels(state) {
    const here = ledger_no(state.u.uz, state);
    const levels = [{
        ledger: here,
        id: `level:${here}`,
        current: true,
        level: state.level,
        stairs: state.stairs,
        head_engr: state.head_engr,
        lastseentyp: state.lastseentyp,
        track: state.track,
        updest: state.updest,
        dndest: state.dndest,
        exclusion_zones: state.exclusion_zones,
        billobjs: state.gb?.billobjs ?? null,
        omoves: state.moves,
        lights: chain(state.gl?.light_base, 'next'),
    }];
    const saved = state._savedLevels ?? {};
    for (const ledger of Object.keys(saved).map(Number).sort((a, b) => a - b)) {
        if (ledger === here) continue;
        levels.push({ ...saved[ledger], ledger, id: `level:${ledger}`, current: false,
            lights: saved[ledger].lights ?? [] });
    }
    return levels;
}

// Assign every monster and object its owning part. Level chains first, so a
// level entity is never mistaken for a global one; then the global chains:
// hero inventory (C invent), the migration chains (gm.migrating_objs,
// gm.migrating_mons), each level's used-up bill objects (gb.billobjs, which
// FIELDS 10.2 makes global), a free ball and chain, and the tutorial's
// sequestered inventory (gmst_invent).
export function prepareWriter(state) {
    const w = new Writer(state);
    w.levels = retainedLevels(state);
    w.currentLevel = w.levels[0];
    for (const lev of w.levels) {
        for (const mon of chain(lev.level?.monlist, 'nmon')) w.claimMonster(mon, lev.id);
        for (const obj of chain(lev.level?.objlist, 'nobj')) w.claimObject(obj, lev.id);
        for (const obj of chain(lev.level?.buriedobjlist, 'nobj')) w.claimObject(obj, lev.id);
    }
    for (const obj of chain(state.invent, 'nobj')) w.claimObject(obj, 'global');
    for (const obj of chain(state.gm?.migrating_objs, 'nobj')) w.claimObject(obj, 'global');
    for (const mon of chain(state.gm?.migrating_mons, 'nmon')) w.claimMonster(mon, 'global');
    for (const lev of w.levels) {
        for (const obj of chain(lev.billobjs, 'nobj')) w.claimObject(obj, 'global');
    }
    for (const obj of [state.uball, state.uchain]) if (obj) w.claimObject(obj, 'global');
    for (const obj of chain(state.gmst_invent, 'nobj')) w.claimObject(obj, 'global');
    return w;
}

// ── Global part: identity, time, RNG, player, flags (FIELDS 4.2-4.6) ──

// FIELDS 4.2. nextEntity is C's context.ident, the one m_id/o_id counter;
// nextTimer is svt.timer_id; dungeon.c add_branch()'s static branch_id is
// the branch count, since every branch is made at dungeon set-up;
// heroSequence is C's hero_seq. No light is anonymous in 5.0, so
// nextLightSource equals nextEntity.
function identityState(w, gameId) {
    const s = w.state;
    return {
        gameId,
        nextEntity: int64(s.context.ident),
        nextTimer: int64(s.svt.timer_id),
        nextLightSource: int64(s.context.ident),
        nextDungeonBranch: int64(chain(s.branches?.[0] ?? s.branches, 'next').length),
        heroSequence: int64(s.hero_seq),
    };
}

// FIELDS 4.3. The clock is pinned, so both elapsed counters are 0; the
// birth instant is config.datetime as local time shifted by tzOffset.
function timeState(w, launch, turns) {
    const d = launch.datetime;
    const local = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8),
        +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14));
    const birth = new Date(local + (launch.tzOffset ?? 0) * 60000);
    return {
        moves: int64(w.state.moves),
        turnSequence: int64(turns),
        elapsedSimulationSeconds: '0',
        birthDatetime: birth.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        realTimeSeconds: '0',
    };
}

// FIELDS 4.4. js/isaac64.js keeps C's ISAAC64 state as BigInts:
// a (accumulator), b (lastResult), c (counter), n (remaining), m (memory),
// r (results). state.coreCtx is the core stream, state.displayCtx the
// display one; `lua` is a fresh, never-advanced stream from the seed.
const hex64 = (v) => BigInt.asUintN(64, BigInt(v)).toString(16).padStart(16, '0');

function rngStream(ctx) {
    return {
        algorithm: 'isaac64', algorithmVersion: 1, wordEncoding: 'u64-lower-hex-16',
        accumulator: hex64(ctx.a), lastResult: hex64(ctx.b), counter: hex64(ctx.c),
        remaining: ctx.n, memory: ctx.m.map(hex64), results: ctx.r.map(hex64),
    };
}

// rng.js initRng(): the 8 little-endian bytes of the seed.
function seededStream(seed) {
    let v = BigInt.asUintN(64, BigInt(seed));
    const bytes = new Uint8Array(8);
    for (let i = 0; i < 8; i++, v >>= 8n) bytes[i] = Number(v & 0xffn);
    return rngStream(isaac64_init(bytes));
}

// FIELDS 4.5. plname, the role/race/alignment of u_init, flags.female and
// flags.initgend (the gender chosen at start), pl_character, the rc file's
// pettype (gp.preferred_pet), pet names and gp.pl_fruit.
const PREFERRED_PET = { d: 'little dog', c: 'kitten', h: 'pony' };

function playerIdentity(w, launch) {
    const s = w.state;
    const gender = (female) => (female ? 'female' : 'male');
    return {
        name: s.plname,
        role: key('role', s.flags.initrole),
        race: key('race', s.flags.initrace),
        gender: gender(s.flags.female),
        initialGender: gender(s.flags.initgend === 1),
        alignment: key('alignment', s.u.ualignbase[1]),
        characterCode: s.pl_character,
        preferredPet: PREFERRED_PET[s.gp?.preferred_pet] ?? null,
        dogName: s.dogname ?? '',
        catName: s.catname ?? '',
        horseName: s.horsename ?? '',
        fruitName: s.svp.pl_fruit,
        gameSeed: String(launch.seed),
    };
}

// FIELDS 4.6: [wire field, C flag] for every boolean GameplayFlags field.
// `flags.x` is state.flags.x, `iflags.x` state.iflags.x and `a11y.x`
// state.a11y.x; `!` inverts.
const FLAG_BOOLEANS = [
    ['acoustics', 'flags.acoustics'], ['autoDig', 'flags.autodig'],
    ['autoQuiver', 'flags.autoquiver'], ['autoOpen', 'flags.autoopen'],
    ['beginner', 'flags.beginner'], ['mailEnabled', 'flags.biff'],
    ['bonesEnabled', 'flags.bones'], ['confirmTameAttack', 'flags.confirm'],
    ['debugMode', 'flags.debug'], ['exploreMode', 'flags.explore'],
    ['helpEnabled', 'flags.help'], ['tipsEnabled', 'flags.tips'],
    ['tutorialEnabled', 'flags.tutorial'], ['ignoreInterrupts', 'flags.ignintr'],
    ['insuranceCheckpoint', 'flags.ins_chkpt'],
    ['constantInventoryLetters', 'flags.invlet_constant'],
    ['mentionDecor', 'flags.mention_decor'], ['mentionWalls', 'flags.mention_walls'],
    ['timedDelay', 'flags.nap'], ['pickupDropped', '!flags.nopick_dropped'],
    ['pickup', 'flags.pickup'], ['pickupStolen', 'flags.pickup_stolen'],
    ['pickupThrown', 'flags.pickup_thrown'], ['pushOldWeapon', 'flags.pushweapon'],
    ['quickFarsight', 'flags.quick_farsight'], ['restOnSpace', 'flags.rest_on_space'],
    ['safePet', 'flags.safe_dog'], ['safeWait', 'flags.safe_wait'],
    ['armorStatus', 'flags.armorstatus'], ['darkRoom', 'flags.dark_room'],
    ['goldUsesUnknownClass', 'flags.goldX'], ['implicitUncursed', 'flags.implicit_uncursed'],
    ['litCorridor', 'flags.lit_corridor'], ['showOwnScores', 'flags.end_own'],
    ['showExperience', 'flags.showexp'], ['showScore', 'flags.showscore'],
    ['showVersion', 'flags.showvers'], ['silentBell', 'flags.silent'],
    ['sortInventory', 'flags.sortpack'], ['sparkleEffects', 'flags.sparkle'],
    ['standoutMore', 'flags.standout'], ['terrainStatus', 'flags.terrainstatus'],
    ['showTime', 'flags.time'], ['tombstone', 'flags.tombstone'],
    ['verboseCombat', 'flags.verbose'], ['weaponStatus', 'flags.weaponstatus'],
    ['showHeroAsRace', 'flags.showrace'], ['travelCommandEnabled', 'flags.travelcmd'],
    ['fruitCreated', 'flags.made_fruit'], ['commandAssistance', 'iflags.cmdassist'],
    ['fireAssist', 'iflags.fireassist'], ['autoDescribe', 'iflags.autodescribe'],
    ['statusUpdates', 'iflags.status_updates'], ['accessibleMessages', 'a11y.accessiblemsg'],
    ['combineMetaEscape', 'iflags.altmeta'], ['eightBitInput', 'iflags.wc_eight_bit_input'],
    ['extendedCommandMenu', 'iflags.extmenu'], ['inventorySelectionMenus', 'iflags.force_invmenu'],
    ['locationCommandMenu', 'iflags.herecmd_menu'], ['queryMenus', 'iflags.query_menu'],
    ['popupDialogs', 'iflags.wc_popup_dialog'], ['showDamageMessages', 'iflags.showdamage'],
    ['showPriceQuotes', 'iflags.pricequotes'], ['announceMonsterSpots', 'a11y.mon_notices'],
    ['announceMonsterMovement', 'a11y.mon_movement'], ['announceMapChanges', 'a11y.glyph_updates'],
];

function cFlag(state, path) {
    const invert = path.startsWith('!');
    const [group, name] = path.replace('!', '').split('.');
    return Boolean(state[group]?.[name]) !== invert;
}

// flags.end_disclose characters, in the slot order of C's disclosure
// options (end.c: inventory, attributes, vanquished, genocided, conduct,
// overview).
const DISCLOSE = { '-': 'never', '+': 'always', y: 'prompt yes', n: 'prompt no',
    '#': 'always choose order', '?': 'prompt choose order' };
// flags.discosort and flags.sortloot characters.
const DISCO_SORT = { o: 'discovery order', s: 'loot order', c: 'alphabetical within class',
    a: 'alphabetical across classes' };
const LOOT_SORT = { n: 'none', l: 'loot', f: 'full' };
// flags.vanq_sortmode 0..7, in the registry's order.
const VANQUISHED_SORT = ['traditional monster level', 'monster difficulty',
    'alphabetical with uniques separate', 'alphabetical with uniques intermixed',
    'monster class high-to-low', 'monster class low-to-high', 'count high-to-low',
    'count low-to-high'];
// iflags.num_pad / num_pad_mode (options.c number_pad): off with mode 1
// swaps y and z; on with mode bit 1 the PC layout, bit 2 the phone layout.
function directionKeyLayout(iflags) {
    if (!iflags.num_pad) return iflags.num_pad_mode & 1 ? 'vi with y-z swap' : 'vi';
    const pc = iflags.num_pad_mode & 1 ? ' with pc compatibility' : '';
    return (iflags.num_pad_mode & 2 ? 'phone keypad' : 'numeric keypad') + pc;
}
const MENU_INVERT = ['toggle every row', 'skip protected rows when selecting',
    'never toggle protected rows'];
const PREVMSG = { s: 'single message', c: 'combination', f: 'full history', r: 'reversed history' };

function gameplayFlags(w) {
    const s = w.state;
    const f = s.flags;
    const out = Object.fromEntries(FLAG_BOOLEANS.map(([wire, c]) => [wire, cFlag(s, c)]));
    // flags.suppress_alert packs a version as (major << 24 | minor << 16 |
    // patch << 8), version.c; 0 is unset.
    const alert = f.suppress_alert >>> 0;
    const disclose = (i) => DISCLOSE[f.end_disclose[i]] ?? 'prompt no';
    return Object.assign(out, {
        paranoidConfirmations: int64(f.paranoia_bits),
        versionComponents: int64(f.versinfo),
        autoUnlockActions: int64(f.autounlock),
        pileLimit: f.pile_limit,
        scoreListTop: f.end_top,
        scoreListAround: f.end_around,
        // iflags.msg_history, the message window's history capacity.
        messageHistoryLimit: s.iflags.msg_history || 20,
        pickupBurden: key('burden', f.pickup_burden),
        vanquishedSort: VANQUISHED_SORT[f.vanq_sortmode],
        selectedPantheon: key('pantheon', f.pantheon),
        suppressAlertsBefore: alert
            ? `${alert >>> 24}.${(alert >> 16) & 0xff}.${(alert >> 8) & 0xff}` : '',
        discoverySort: DISCO_SORT[f.discosort],
        lootSort: LOOT_SORT[f.sortloot],
        inventoryClassOrder: f.inv_order.filter(Boolean).map((c) => key('objectClass', c)),
        pickupClasses: [...f.pickup_types].map((c) => key('objectClass', c)),
        menuStyle: key('menuStyle', f.menu_style),
        lootLetterStyle: f.lootabc ? 'a/b/c' : 'object/inventory/both',
        runDisplayMode: key('runDisplayMode', f.runmode),
        disclosurePolicy: {
            inventory: disclose(0), attributes: disclose(1), vanquished: disclose(2),
            genocided: disclose(3), conduct: disclose(4), overview: disclose(5),
        },
        directionKeyLayout: directionKeyLayout(s.iflags),
        menuInvertBehavior: MENU_INVERT[s.iflags.menuinvertmode ?? 1],
        previousMessageDisplay: PREVMSG[s.iflags.prevmsg_window] ?? 'single message',
        // The rule chains and key bindings: options.c apelist, the MSGTYPE
        // chain and non-default BIND/AUTOCOMPLETE entries. Not yet mapped
        // from the port's tables; empty means no per-game overrides.
        autopickupExceptions: [],
        messageRules: [],
        commandBindings: [],
        commandAutocompletions: [],
    });
}

// ── Hero (FIELDS 5.1): C's struct you, state.u ──

const ATTRIBUTES = ['strength', 'intelligence', 'wisdom', 'dexterity', 'constitution',
    'charisma']; // A_STR..A_CHA
const HUNGER = ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted',
    'starved']; // u.uhs: SATIATED..STARVED
const HERO_TRAP = ['none', 'bear trap', 'pit', 'web', 'lava', 'embedded in floor',
    'buried ball']; // u.utraptype: TT_NONE..TT_BURIEDBALL
// HeroEquipment slot -> the port's global (C's uwep, uswapwep, ...).
const EQUIPMENT = [['primaryWeapon', 'uwep'], ['secondaryWeapon', 'uswapwep'],
    ['quiver', 'uquiver'], ['armor', 'uarm'], ['cloak', 'uarmc'], ['helmet', 'uarmh'],
    ['shield', 'uarms'], ['gloves', 'uarmg'], ['boots', 'uarmf'], ['shirt', 'uarmu'],
    ['amulet', 'uamul'], ['leftRing', 'uleft'], ['rightRing', 'uright'],
    ['facewear', 'ublindf'], ['skin', 'uskin']];
// ConductState counter -> u.uconduct member.
const CONDUCT = [['animalFood', 'unvegetarian'], ['animalProduct', 'unvegan'],
    ['food', 'food'], ['gnostic', 'gnostic'], ['weaponHits', 'weaphit'],
    ['kills', 'killer'], ['literate', 'literate'], ['objectPolymorphs', 'polypiles'],
    ['selfPolymorphs', 'polyselfs'], ['wishes', 'wishes'], ['artifactWishes', 'wisharti'],
    ['historicElbereth', 'hf_reserved1'], ['sokobanCheats', 'sokocheat'],
    ['petsObtained', 'pets'], ['reserved1', 'reserved1'], ['reserved2', 'reserved2'],
    ['reserved3', 'reserved3'], ['reserved4', 'reserved4']];
// HeroEventState field -> u.uevent member (you.h:39).
const EVENTS = [['minorOracle', 'minor_oracle'], ['majorOracle', 'major_oracle'],
    ['readTribute', 'read_tribute'], ['questCalled', 'qcalled'],
    ['questExpelled', 'qexpelled'], ['questCompleted', 'qcompleted'],
    ['castleTuneKnowledge', 'uheard_tune'], ['openedCastleDrawbridge', 'uopened_dbridge'],
    ['invoked', 'invoked'], ['enteredGehennom', 'gehennom_entered'],
    ['handOfElbereth', 'uhand_of_elbereth'], ['demigod', 'udemigod'],
    ['vibratingSquare', 'uvibrated'], ['ascended', 'ascended'], ['amuletWish', 'amulet_wish']];
const RANK_ACHIEVEMENTS = [23, 30]; // ACH_RNK1..ACH_RNK8

// Room-slot IDs from one of C's ROOMOFFSET-biased room strings (u.urooms
// etc.), up to its NUL.
function roomSlots(chars) {
    const out = [];
    for (const c of chars) {
        if (!c) break;
        out.push(`room:${c - 3}`);
    }
    return out;
}

function heroRecord(w) {
    const s = w.state;
    const u = s.u;
    const lid = (d) => levelId(s, d);
    const ent = (obj) => w.objectRef(obj);
    const attributes = Object.fromEntries(ATTRIBUTES.map((name, i) => [name, {
        current: u.acurr.a[i], maximum: u.amax.a[i], bonus: u.abon[i],
        exercise: u.aexe[i], temporary: u.atemp[i], temporaryTimeout: u.atime[i],
    }]));
    const attributeSet = (set) => Object.fromEntries(ATTRIBUTES.map((n, i) => [n, set.a[i]]));
    // u.uprops[p] for every ruleset property p (cIndex 1..LAST_PROP).
    const properties = {};
    KEYS.property.forEach((name, p) => {
        if (!name) return;
        const prop = u.uprops[p];
        properties[name] = { intrinsic: int64(prop.intrinsic), extrinsic: int64(prop.extrinsic),
            blocked: int64(prop.blocked) };
    });
    const skills = {};
    KEYS.skill.forEach((name, i) => {
        const sk = u.weapon_skills[i];
        skills[name] = { current: sk.skill, maximum: sk.max_skill, advance: sk.advance };
    });
    const totype = u.utotype;
    // u.uachieved: ACH_* codes up to the first 0; a rank achievement is
    // negated when the hero was female (insight.c achieve_rank()).
    const achievements = [];
    for (const a of u.uachieved) {
        if (!a) break;
        const rank = Math.abs(a) >= RANK_ACHIEVEMENTS[0] && Math.abs(a) <= RANK_ACHIEVEMENTS[1];
        achievements.push({ achievement: key('achievement', Math.abs(a)),
            gender: rank ? (a < 0 ? 'female' : 'male') : null });
    }
    // BCPOS_DIFFER 0, BCPOS_CHAIN 1 (chain on top), BCPOS_BALL 2 (ball on top).
    const displayOrder = [[], ['ball', 'chain'], ['chain', 'ball']][u.bc_order] ?? [];
    const self = { kind: 'self', value: null };
    return {
        position: [u.ux, u.uy],
        previousPosition: [u.ux0, u.uy0],
        direction: { dx: u.dx, dy: u.dy, dz: u.dz },
        // (u.tx, u.ty) only while context.travel is set.
        travelTarget: s.context.travel ? [u.tx, u.ty] : null,
        level: lid(u.uz),
        previousLevel: lid(u.uz0),
        // u.utolev / u.utotype (UTOTYPE_* bits): a pending level change.
        destinationLevel: totype ? lid(u.utolev) : null,
        destinationType: {
            mechanism: totype & 4 ? 'portal' : totype & 2 ? 'falling'
                : totype & 1 ? 'stairs' : 'ordinary',
            removePortal: Boolean(totype & 0x10),
            deferred: Boolean(totype & 0x20),
        },
        cameFromLevel: lid(u.ucamefrom),
        moved: Boolean(u.umoved),
        corridorTurnBias: u.last_str_turn,
        movementPoints: u.umovement,
        experience: {
            currentLevel: u.ulevel, highestRecoverableLevel: u.ulevelmax,
            highestLevelEver: u.ulevelpeak, experiencePoints: int64(u.uexp),
            scoreExperience: int64(u.urexp), levelHpGains: [...u.uhpinc],
            levelEnergyGains: [...u.ueninc],
        },
        health: { current: u.uhp, maximum: u.uhpmax, peakMaximum: u.uhppeak },
        energy: { current: u.uen, maximum: u.uenmax, peakMaximum: u.uenpeak },
        polymorph: {
            baseSpecies: species(u.umonster), currentSpecies: species(u.umonnum),
            chameleonBaseSpecies: u.mcham > 0 ? species(u.mcham) : null,
            currentHp: u.mh, maximumHp: u.mhmax, remainingTurns: u.mtimedone,
            savedHumanCurrentAttributes: attributeSet(u.macurr),
            savedHumanMaximumAttributes: attributeSet(u.mamax),
            savedHumanGender: u.mfemale ? 'female' : 'male',
            // youmonst's m_ap_type / mappearance: the hero's disguise.
            appearance: s.youmonst?.m_ap_type
                ? entities.monsterAppearance?.(w, s.youmonst) ?? self : self,
        },
        attributes,
        properties,
        visionRanges: { night: u.nv_range, xray: u.xray_range,
            unblindTelepathy: u.unblind_telepat_range },
        hunger: { nutrition: u.uhunger, category: HUNGER[u.uhs] },
        // u.ualignbase[A_CURRENT 0] and [A_ORIGINAL 1].
        alignment: { type: key('alignment', u.ualign.type), record: u.ualign.record,
            abuse: u.ualign.abuse, baseOriginal: key('alignment', u.ualignbase[1]),
            baseCurrent: key('alignment', u.ualignbase[0]) },
        luck: { base: u.uluck, carriedBonus: u.moreluck },
        combatBonuses: { toHit: u.uhitinc, damage: u.udaminc, armorClass: u.uac,
            spellProtection: u.uspellprot, spellProtectionRemaining: u.usptime,
            spellProtectionInterval: u.uspmtime },
        prayer: { godAnger: u.ugangr, artifactGifts: u.ugifts, blessing: u.ublessed,
            blessingCooldown: u.ublesscnt, invulnerable: Boolean(u.uinvulnerable),
            demigodTurns: u.udg_cnt },
        rooms: {
            currentRooms: roomSlots(u.urooms), previousRooms: roomSlots(u.urooms0),
            enteredRooms: roomSlots(u.uentered), currentShops: roomSlots(u.ushops),
            previousShops: roomSlots(u.ushops0), enteredShops: roomSlots(u.ushops_entered),
            leftShops: roomSlots(u.ushops_left),
        },
        trap: { kind: u.utrap ? HERO_TRAP[u.utraptype] : 'none', remainingTurns: u.utrap },
        swallowing: { active: Boolean(u.uswallow), swallowedTurns: u.uswldtim,
            stuckTo: w.monsterRef(u.ustuck) },
        riding: { steed: w.monsterRef(u.usteed), gallopTurns: u.ugallop,
            totalRidingTurns: int64(u.urideturns) },
        punishment: {
            ball: ent(s.uball), chain: ent(s.uchain), feltMask: u.bc_felt,
            displayOrder: s.uball && s.uchain ? displayOrder : [],
            ballUnderlyingGlyph: level.rememberedGlyph(u.bglyph),
            chainUnderlyingGlyph: level.rememberedGlyph(u.cglyph),
        },
        equipment: {
            ...Object.fromEntries(EQUIPMENT.map(([slot, g]) => [slot, ent(s[g])])),
            // gu.unweapon: the next attack announces bashing.
            showBashingReminder: Boolean(s.unweapon),
        },
        inventory: chain(s.invent, 'nobj').map(objectId),
        skills: {
            slots: u.weapon_slots, advances: u.skills_advanced,
            advancementHistory: u.skill_record.slice(0, u.skills_advanced)
                .map((sk) => key('skill', sk)),
            skills, twoWeaponing: Boolean(u.twoweap),
        },
        // svs.spl_book[]: learned slots up to the first NO_SPELL (0).
        spells: (s.svs?.spl_book ?? []).filter((sp) => sp?.sp_id > 0).map((sp) => ({
            spell: key('object', sp.sp_id), level: sp.sp_lev, knowledge: sp.sp_know })),
        conduct: Object.fromEntries(CONDUCT.map(([wire, c]) => [wire, u.uconduct[c]])),
        roleplay: { blind: u.uroleplay.blind, nudist: u.uroleplay.nudist,
            deaf: u.uroleplay.deaf, pauper: u.uroleplay.pauper,
            rerollEnabled: u.uroleplay.reroll, bonesFilesLoaded: u.uroleplay.numbones,
            rerollsUsed: u.uroleplay.numrerolls },
        // uheard_tune and uhand_of_elbereth are 0..3; the rest are booleans.
        events: Object.fromEntries(EVENTS.map(([wire, c]) => [wire,
            wire === 'castleTuneKnowledge' || wire === 'handOfElbereth'
                ? u.uevent[c] : Boolean(u.uevent[c])])),
        possessions: { amulet: Boolean(u.uhave.amulet), bell: Boolean(u.uhave.bell),
            book: Boolean(u.uhave.book), candelabrum: Boolean(u.uhave.menorah),
            questArtifact: Boolean(u.uhave.questart) },
        achievements,
        mortality: u.umortality,
        graveAriseSpecies: species(u.ugrave_arise),
        moneyAtStart: int64(u.umoney0),
        vaultTurns: u.uinvault,
        sleepStartMove: int64(u.usleep),
        lycanthropeSpecies: species(u.ulycn),
        // u.usick_type: SICK_VOMITABLE 1, SICK_NONVOMITABLE 2.
        sicknessKinds: [[1, 'food poisoning'], [2, 'illness']]
            .filter(([bit]) => u.usick_type & bit).map(([, k]) => k),
        confuseMonsterCharges: u.umconf,
        creamBlindnessTurns: u.ucreamed,
        inWater: Boolean(u.uinwater),
        canSenseUnsafeFood: Boolean(u.uedibility),
        lastCleansedMove: int64(u.ucleansed),
        buried: Boolean(u.uburied),
        undetected: Boolean(u.uundetected),
        handedness: u.uhandedness ? 'left-handed' : 'right-handed', // LEFT_HANDED 1
        extensions: {},
    };
}

// ── Command context (FIELDS 12.1): C's svc.context, state.context, and the
// cross-command statics FIELDS names ──

const ENGRAVING_TYPE = ['none', 'dust', 'engraving', 'burn', 'mark', 'blood',
    'headstone']; // context.engraving.type: 0, DUST..HEADSTONE
const LOCK_TOOL = { skeleton: 'skeleton key', 'lock pick': 'lock pick', 'credit card': 'credit card' };
// A ruleset monster-trait mask (M2_* bits) as its ordered trait keys.
const traits = (mask) => Object.entries(VALUES.migrationTrait)
    .filter(([bit]) => mask & bit).map(([, k]) => k);
const historicalId = (kind, n) => (n ? `${kind}:${n}` : null);

function lockAttempt(w) {
    // gx.xlock (js/lock.js state.xlock): picktyp is the tool's otyp while
    // picking, or is_blade (1) / 0 while forcing.
    const x = w.state.xlock;
    if (!x || (!x.box && !x.door && !x.usedtime)) return null;
    const tool = x.picktyp > 1 ? LOCK_TOOL[key('object', x.picktyp)] : null;
    return {
        usedTurns: x.usedtime, successChance: x.chance,
        method: tool ? { kind: 'picking', tool }
            : { kind: 'forcing', force: x.picktyp ? 'blade' : 'blunt' },
        magicKey: Boolean(x.magic_key), box: w.objectRef(x.box),
        door: x.door ? [x.door.x, x.door.y] : null,
    };
}

// gc.command_queue[CQ_REPEAT] nodes (js/cmd.js): CMDQ_KEY, CMDQ_EXTCMD,
// CMDQ_DIR, CMDQ_USER_INPUT, CMDQ_INT.
function repeatEntry(node) {
    switch (node.typ) {
    case 0: return { kind: 'key', character: String.fromCharCode(node.key) };
    case 1: return { kind: 'command', command: node.ec_entry.ef_txt };
    case 2: return { kind: 'direction', direction: { dx: node.dx, dy: node.dy, dz: node.dz } };
    case 3: return { kind: 'user input' };
    default: return { kind: 'integer', value: node.value };
    }
}

function commandContext(w) {
    const s = w.state;
    const c = s.context;
    const v = c.victual;
    const a = c.achieveo;
    const hs = (i) => ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted',
        'starved'][i];
    // makemon.c align_shift()'s statics oldmoves and lev (a special level).
    const align = s.align_shift_static;
    const jingle = String.fromCharCode(...c.jingle.filter(Boolean));
    const travelcc = s.iflags.travelcc;
    return {
        wizardCount: c.no_of_wizards,
        runMode: key('commandRunMode', c.run),
        startingPet: historicalId('monster', c.startingpet_mid),
        startingPetSpecies: species(c.startingpet_typ ?? -1),
        currentFruit: historicalId('fruit', c.current_fruit),
        mysteriousForceCounter: c.mysteryforce,
        randomizedEscapeIntroducer: c.rndencode,
        warningLevel: c.warnlevel,
        nextAttributeCheckMove: int64(c.next_attrib_check),
        nextClairvoyanceMove: int64(c.seer_turn),
        lastSnickersneeMove: int64(c.snickersnee_turn),
        lastStethoscopeMove: int64(c.stethoscope_seq),
        makeObjectTrapWarningCount: s.mkot_trap_warn_count,
        travel: Boolean(c.travel), firstTravelStep: Boolean(c.travel1),
        forceFight: Boolean(c.forcefight), suppressPickup: Boolean(c.nopick),
        madeAmulet: Boolean(c.made_amulet), monstersMoving: Boolean(c.mon_moving),
        heroMovesThisCycle: true, // context.move, always set at the boundary
        movementInProgress: Boolean(c.mv), objectBypassesPresent: Boolean(c.bypasses),
        doorOpenedThisMonsterTurn: Boolean(c.door_opened), resumeWish: Boolean(c.resume_wish),
        tipsShown: int64(c.tips),
        jingle,
        digging: {
            effort: c.digging.effort, level: levelId(s, c.digging.level),
            position: xy(c.digging.pos), lastDigMove: int64(c.digging.lastdigtime),
            down: Boolean(c.digging.down), chewing: Boolean(c.digging.chew),
            warned: Boolean(c.digging.warned), quiet: Boolean(c.digging.quiet),
        },
        lockAttempt: lockAttempt(w),
        tin: { object: w.objectRef(c.tin.tin), usedTurns: c.tin.usedtime,
            requiredTurns: c.tin.reqtime },
        spellbook: { object: w.objectRef(c.spbook.book), remainingDelay: c.spbook.delay },
        takeoff: { remainingMask: int64(c.takeoff.mask), currentMask: int64(c.takeoff.what),
            remainingDelay: c.takeoff.delay, cancelledPuttingOn: Boolean(c.takeoff.cancelled_don),
            verb: c.takeoff.disrobing ?? '' },
        meal: { object: w.objectRef(v.piece), usedTurns: v.usedtime, requiredTurns: v.reqtime,
            nutritionPerTurnCode: v.nmod, couldChoke: Boolean(v.canchoke),
            fullWarningGiven: Boolean(v.fullwarn), eating: Boolean(v.eating),
            resetAtTurnEnd: Boolean(v.doreset) },
        // context.engraving.nextc points into text; the port holds its index.
        engraving: { text: c.engraving.text, nextCharacterIndex: c.engraving.nextc ?? 0,
            stylus: w.objectRef(c.engraving.stylus), type: ENGRAVING_TYPE[c.engraving.type],
            position: xy(c.engraving.pos), actionCount: c.engraving.actionct },
        warningTarget: { objectTraits: traits(c.warntype.obj),
            polymorphedTraits: traits(c.warntype.polyd),
            species: species(c.warntype.speciesidx ?? -1) },
        polearm: { lastTarget: w.monsterRef(c.polearm.hitmon) },
        splitObjects: { parent: historicalId('object', c.objsplit.parent_oid),
            child: historicalId('object', c.objsplit.child_oid) },
        tribute: { enabled: Boolean(c.tribute.enabled), bookStocked: Boolean(c.tribute.bookstock),
            deathNoticed: Boolean(c.tribute.Deathnotice) },
        novel: { object: historicalId('object', c.novel.id), passageCount: c.novel.count,
            passageIndices: c.novel.pasg.slice(0, c.novel.count) },
        achievementTracking: {
            minesPrize: historicalId('object', a.mines_prize_oid),
            sokobanPrize: historicalId('object', a.soko_prize_oid),
            castlePrize: historicalId('object', a.castle_prize_old), // sic, C's name
            minesPrizeType: a.mines_prize_oid ? key('object', a.mines_prize_otyp) : null,
            sokobanPrizeType: a.soko_prize_oid ? key('object', a.soko_prize_otyp) : null,
            castlePrizeType: a.castle_prize_old ? key('object', a.castle_prize_otyp) : null,
            minetownReached: Boolean(a.minetn_reached),
        },
        lifeLists: { seenUpClose: int64(c.lifelist.total_seen_upclose),
            photographed: int64(c.lifelist.total_photographed) },
        repeatCommand: (s.command_queue?.[1] ?? []).map(repeatEntry), // CQ_REPEAT
        lastPushedBoulder: historicalId('object', s.gb.bldrpush_oid),
        lastBoulderPushMessageMove: int64(s.gb.bldrpushtime),
        lastMonsterCombatNoiseMove: int64(s.gn?.noisetime),
        lastMonsterCombatNoiseWasFar: Boolean(s.gf?.far_noise),
        lastWarningWailMove: int64(s.wailmsg),
        lastShopkeeperFollowMessageMove: int64(s.gf?.followmsg),
        // shk.c's static pickmovetime is a module binding of js/shk.js the
        // export cannot read yet (it is moving onto `state`).
        lastShopkeeperPickComplaintMove: '0',
        deferredDecorPending: Boolean(s.iflags.defer_decor),
        monsterAlignmentCacheMove: int64(align?.oldmoves),
        monsterAlignmentCacheSpecialLevel: align?.lev ? levelId(s, align.lev.dlevel) : null,
        lastReportedBurden: key('burden', s.go?.oldcap ?? 0), // hack.c encumber_msg() oldcap
        inventoryLetterCursor: s.lastinvnr,
        // iflags.travelcc; x 0 is C's "no remembered target".
        rememberedTravelTarget: travelcc?.x ? xy(travelcc) : null,
        // No such counters in the port's C source.
        unsafeWaitWarningCount: 0,
        unsafeSearchWarningCount: 0,
        lastHitPosition: xy(s.gb.bhitpos),
        lastMonsterCorpseDestroyed: Boolean(s.gd?.disintegested),
        // eat.c's statics save_hs / saved_hs.
        savedMealHungerCategory: s.saved_hs ? hs(s.save_hs) : null,
        extensions: {},
    };
}

// ── History (FIELDS 12.2) ──
//
// The tty message window (js/tty_message.js messageWindow()) keeps C's
// circular history: cw.data[] with cw.maxrow the next write slot, cw.maxcol
// the ^P recall cursor, and cw.moves[] the move each line started on.
// gt.toplines (state._ttyToplines) is the pending line.
function historyState(w) {
    const s = w.state;
    const cw = messageWindow(s);
    const rows = cw?.data?.length ?? 0;
    const messages = [];
    for (let i = 0, idx = cw?.maxrow ?? 0; i < rows; ++i, idx = (idx + 1) % rows) {
        if (cw.data[idx]) messages.push({ text: cw.data[idx], move: moveOf(cw.moves?.[idx]) });
    }
    const pending = s._ttyToplines;
    const wishes = s.wish_history ?? [];
    const idx = s.wish_history_idx ?? 0;
    return {
        messages,
        pendingMessage: pending ? { text: pending, move: moveOf(s._ttyToplinesMove) } : null,
        messageRecallOffset: rows ? (cw.maxrow - cw.maxcol + rows) % rows : 0,
        oldestAtNextWrite: Boolean(rows && cw.data[cw.maxrow]),
        repeatSuppressionMessage: s._ttyPreviousMessage ?? '', // gp.prevmsg
        lastMessageKind: MESSAGE_KIND[s.iflags.last_msg] ?? 'none',
        lastHidingMonster: historicalId('monster', s.gl?.last_hider),
        whatDoesIntroShown: Boolean(s._dowhatdoesAsked), // pager.c dowhatdoes() once
        versionInformationInitialized: Boolean(s.gl?.lua_ver),
        simpleOptionsHelpEnabled: Boolean(s.gs?.simple_options_help),
        warningArtifactVisibleMonsterCount: s.warn_obj_cnt,
        autoSelectHintWithoutConfirmationCount: s.ga?.A_first_hint ?? 0,
        autoSelectHintWithConfirmationCount: s.ga?.A_second_hint ?? 0,
        returningWeaponMessageCooldownMove: int64(s._returnDoNotAnnoy), // mthrowu.c do_not_annoy
        elementalSiegeMessageCooldownMove: int64(s.elemental_clog_msgmv), // mon.c msgmv
        // uhitm.c's static clockwise, the direction of the last sweep.
        nextCleaverSweepDirection: s.cleaverClockwise ? 'clockwise' : 'counterclockwise',
        pendingDelayedShapeChange: ['none', 'polymorph', 'lycanthropy'][s.mvl_change ?? 0],
        lastCannibalismCheckMove: int64(s.ate_brains), // eat.c ate_brains
        lastMentionedDecor: key('terrain', s.iflags.prev_decor ?? 0),
        // gg.gamelog: { turn, flags (LL_* bits), text }.
        gameLog: (s.gamelog ?? []).map((g) => ({ move: int64(g.turn), text: g.text,
            attributes: Object.entries(VALUES.gameLogAttribute)
                .filter(([bit]) => g.flags & bit).map(([, k]) => k) })),
        // zap.c wish_history[], a ring whose next slot is wish_history_idx.
        wishHistory: [...wishes.slice(idx), ...wishes.slice(0, idx)].filter((t) => t != null),
    };
}

const moveOf = (m) => (m == null ? null : int64(m));
const MESSAGE_KIND = ['none', 'one item here', 'tower of flame', 'caught in explosion',
    'enveloped in gas', 'object glows', 'object name only', 'okay do not die',
    'back on ground', 'growl', 'hide under', 'monster removes item',
    'not a specific message']; // iflags.last_msg: PLNMSG_UNKNOWN..PLNMSG_enum

// ── Script and tutorial state (FIELDS 11.5, 11.6) ──
//
// The only persistent Lua variables of 5.0 are the tutorial's callbacks
// (state.tutorialCallbacks, set by js/nhlua.js tutorial_enter()) and the
// hunger entry of nhlib.lua's tutorial_events (state.tutorial_events).
function scriptState(w) {
    const cb = w.state.tutorialCallbacks;
    return {
        kind: 'upstream-5.0.0',
        data: {
            callbacks: {
                commandBefore: cb?.cmd_before ? ['tutorial command filter'] : [],
                levelEnter: [], levelLeave: [],
                endTurn: cb?.end_turn ? ['tutorial turn'] : [],
            },
            tutorialTransitionAvailable: true,
            // questpgr.c: the welcome's quest pager has run by the first
            // command boundary.
            questTextLoaded: true,
        },
    };
}

function tutorialState(w) {
    return {
        hungerWarningCompleted: Boolean(w.state.tutorial_events && !w.state.tutorial_events.hunger),
        // The suspended real-game hero (gmst_ubak, gmst_invent) is not
        // exported yet; a game inside the tutorial exports without it.
        suspension: null,
    };
}

// ── Global part (FIELDS 4.1) ──

const RULESET = { name: 'NetHack', version: '5.0.0', variant: 'upstream' };

function globalDocument(w, launch, counters) {
    w.part = 'global';
    return {
        format: 'nethack-livesnap-global-1', schemaVersion: 1, ruleset: { ...RULESET },
        partId: 'global',
        identity: identityState(w, counters.gameId),
        time: timeState(w, launch, counters.turns),
        rng: { core: rngStream(w.state.coreCtx), display: rngStream(w.state.displayCtx),
            lua: seededStream(launch.seed) },
        player: playerIdentity(w, launch),
        gameplayFlags: gameplayFlags(w),
        hero: heroRecord(w),
        dungeon: dungeon.dungeonState(w),
        knowledge: dungeon.knowledgeState(w),
        progress: dungeon.progressState(w),
        entities: entities.globalEntities?.(w) ?? { monsters: {}, objects: {}, timers: {}, lightSources: {} }, // TEMP
        ordering: entities.globalOrdering?.(w) ?? {}, // TEMP
        scheduler: entities.scheduler?.(w) ?? {}, // TEMP
        commandContext: commandContext(w),
        history: historyState(w),
        staticOverlays: dungeon.staticOverlays(w),
        scriptState: scriptState(w),
        tutorial: tutorialState(w),
        extensions: moduleExtensions(w),
    };
}

// ai.mazesofmenace.phase2.modules.v1 (FIELDS 4.1.1): the enabled extension
// modules, their api.state values and the types they add. The extension
// host is not built yet, and a game with no module enabled carries no such
// extension, so this is empty; the host will supply the record here, and
// manifest.requirements then lists the extension key.
function moduleExtensions(_w) {
    return {};
}

// ── Manifest and envelope (FIELDS 0, 2) ──

// `launch` is the createSession() config; `counters` holds the
// process-local facts the judge ignores (gameId, generation, inputSequence)
// and turns, the completed engine turns.
export function exportLivesnap(state, launch, counters) {
    const w = prepareWriter(state);
    const global = globalDocument(w, launch, counters);
    const parts = { global };
    const levels = [];
    for (const lev of w.levels) {
        const doc = level.levelDocument(w, lev);
        parts[lev.id] = doc;
        levels.push({ levelId: lev.id,
            part: { partId: lev.id, format: 'nethack-livesnap-level-1' },
            roomOrder: doc.roomOrder });
    }
    w.part = 'presentation';
    parts.presentation = level.presentationDocument(w);
    levels.sort((a, b) => (a.levelId < b.levelId ? -1 : a.levelId > b.levelId ? 1 : 0));
    const requirements = [];
    if (Object.keys(global.extensions).length)
        requirements.push('ai.mazesofmenace.phase2.modules.v1');
    if (Object.values(parts).some((p) => p.extensions?.['ai.mazesofmenace.phase2.map-descriptions.v1']))
        requirements.push('ai.mazesofmenace.phase2.map-descriptions.v1');
    const config = { seed: launch.seed, datetime: launch.datetime,
        tzOffset: launch.tzOffset ?? 0, nethackrc: launch.nethackrc };
    for (const k of ['unix_username', 'configfile_path']) if (k in launch) config[k] = launch[k];
    return {
        format: 'mazes-phase2-session-3',
        config,
        // The `undo` option (phase2/README.md): on unless the game set it off.
        settings: { historyEnabled: state.flags.undo !== false },
        game: {
            format: 'nethack-livesnap-bundle-1', schemaVersion: 1,
            manifest: {
                format: 'nethack-livesnap-manifest-1', schemaVersion: 1, profile: 'continuous',
                ruleset: { ...RULESET }, gameId: counters.gameId,
                generation: int64(counters.generation),
                checkpoint: { kind: 'top-level-command-boundary', moves: int64(state.moves),
                    inputSequence: int64(counters.inputSequence), turnSequence: int64(counters.turns) },
                currentLevel: global.hero.level,
                global: { partId: 'global', format: 'nethack-livesnap-global-1' },
                levels,
                presentation: { partId: 'presentation', format: 'nethack-livesnap-presentation-1' },
                requirements: requirements.sort(),
                extensions: {},
            },
            parts,
        },
    };
}
