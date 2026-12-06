// livesnap.js -- Livesnap export: a portable JSON save of the whole game at a
// top-level command boundary.
//
// The format is specified by the Phase II kit:
//   phase2/state/FIELDS.md          the normative field registry (cited below
//                                   by section number, e.g. "FIELDS 5.1");
//   phase2/state/livesnap.schema.json   its JSON Schema;
//   phase2/state/nethack-5.0.0.json the ruleset registry, whose enum keys
//                                   js/livesnap_registry.js reads;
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
//
// Export facts at a glance (each line stands alone):
// - Export is refused (throws) unless the last observation's phase is
//   'command'; it is a pure read with no PRNG draw.
// - manifest.gameId is always "game:phase2-session"; manifest.generation
//   counts this session's exports from 1; checkpoint.inputSequence counts
//   the keys step() passed on to the game in this session (an undo key
//   that travels does not count; an imported game starts at 0);
//   checkpoint.turnSequence and TimeState.turnSequence are game.moves.
// - Every export includes the presentation part; manifest.levels is in
//   string order of levelId; requirements are sorted.
// - RNG streams: core and display are the live ISAAC64 states; lua is a
//   fresh stream seeded from config.seed, never advanced (seededStream()).
// - Fields equal to their schema default are written explicitly, not
//   elided.
// - Extension state: the global part's modules.v1 extension holds
//   `modules` (id, version, namespace in installed order) and
//   `moduleState` (each module's api.state map, with __host_enabled), and
//   the modules' objectTypes, monsterTypes and artifactTypes; with
//   no module enabled, global.extensions is {} and config.jsModules is
//   omitted.
//
// Call and order. phase2-adapter.mjs session.exportLivesnap() calls
// exportLivesnap() only when the last observation's phase is 'command'
// (phase2/README.md, `exportLivesnap()`). The export runs in four passes:
//
//   1. prepareWriter(): list the retained levels (retainedLevels()) and give
//      every object and monster its owning part (FIELDS 10.1), so that each
//      reference can be written with its part scope;
//   2. GlobalDocument(): the global part (FIELDS 4.1 GlobalDocument), from
//      IdentityState to the Phase II module extension (FIELDS 4.1.1);
//   3. LevelDocument() for each retained level (FIELDS 8.1 LevelDocument),
//      then PresentationDocument() (FIELDS 14);
//   4. the manifest (FIELDS 2.1), which lists the parts and the
//      `requirements` the module and map-description extensions add.
//
// Known gaps, each listed with its evidence in docs/testing.md, "Deliberate
// gaps": two live timers with one `tid` (a bones level's timers keep their
// ids) are written as one `timer:<tid>` entry, since FIELDS 0 allows no
// other timer id; and the screen state FIELDS 14 cannot carry (top-line
// text C has marked empty, which status fields are still highlighted, an
// attribute change C has not redrawn, raw-printed WIZKIT errors, a UTF-8
// symbol the recorder did not capture) is not written.

import SCHEMA from '../phase2/state/livesnap.schema.json' with { type: 'json' };
import { KEYS, OBJECT_CONDITION, OBJECT_STATE, VALUES } from './livesnap_registry.js';
import {
    ROOM_INDEX, depth, lastseentyp_grid, ledger_no, ledger_to_dlev, ledger_to_dnum,
} from './dungeon.js';
import { dungeon_at } from './dungeon_table.js';
import { menuOverlay } from './tty_menu.js';
import { updateToplLines } from './topl.js';
import { _currentStatusGoldSymbol, classify_terrain, status_hilite_linestr_done, status_hilite_linestr_gather } from './display.js';
import { isaac64_init } from './isaac64.js';
import { messageWindow } from './tty_message.js';
import { tty_status_rows } from './wintty.js';
import { game } from './gstate.js';
import { transparencyRowsUnlikeReset } from './vision.js';
import { isok } from './cmd_isok.js';
import { enabled_extension_records, extension_save_identity } from './extensions.js';
import { init_oracles } from './rumors.js';
import { RANDOM_TEXT_FILES } from './random_text_data.js';
import { lcase } from './hacklib.js';
import { clr2colorname, match_str2clr } from './coloratt.js';
import { changed_key_binds, key2txt } from './cmd.js';
import { AUTOCOMP_ADJ, AUTOCOMPLETE, extcmdlist } from './extcmdlist_data.js';
import {
    ALTAR, BL_HD, BL_TIME, DBWALL, DOOR, DRAWBRIDGE_DOWN, DRAWBRIDGE_UP, FOUNTAIN, G_EXTINCT, G_GENOD,
    GRAVE, I_SPECIAL, ICE, IRONBARS, LADDER, LS_OBJECT, MAX_TYPE, MGIVENNAME, MV_KNOWS_EGG,
    NHCORE_ENTER_TUTORIAL, NON_PM, OBJ_BURIED, OBJ_CONTAINED, OBJ_DELETED, OBJ_FLOOR, OBJ_INVENT, OBJ_MIGRATING,
    OBJ_MINVENT, OBJ_ONBILL, ORACLEFILE, ROOMOFFSET, SDOOR, SHOPBASE, SINK, STONE,
    THRONE, TIMER_LEVEL, TOPLINE_EMPTY, TOPLINE_NEED_MORE, TREE, TT_PIT, VISITED,
} from './const.js';
import { SADDLE, SPBOOK_CLASS, WAND_CLASS } from './objects.js';
import { PM_ERINYS } from './monsters.js';
import { WORN_SLOTS } from './worn.js';
import {
    S_altar, S_arrow_trap, S_digbeam, S_expl_tl, S_grave, S_ndoor, S_sw_tl, S_vbeam,
    S_vwall,
} from './symbols.js';
import * as G from './glyph_offsets.js';

// ── Wire helpers (FIELDS 1) ──

// int64: a canonical decimal string.
function int64(value) {
    return String(Math.trunc(Number(value ?? 0)));
}

// The registry key of a C index (KEYS) or C value (VALUES); null when the
// index names nothing, which a nullable field writes as null. An object or
// monster type an extension module appended to the game's tables
// (js/extension_api.js build_object_type(), build_monster_type()) carries
// its content id as mod_id, and its key is `mod:<content id>` (FIELDS
// 4.1.1, "Added types"). So is a module artifact's, whose index the host
// keeps in its artifact registry (js/extension_api.js make_artifact()).
const moduleArtifact = (index) => {
    for (const [id, a] of game.extensionRuntime?.types?.artifacts ?? []) if (a.index === index) return { mod_id: id };
    return null;
};
function key(table, index) {
    const keys = KEYS[table] ?? VALUES[table];
    const added = table === 'object' ? game.objects?.[index]
        : table === 'monster' ? game.mons?.[index] : table === 'artifact' ? moduleArtifact(index) : null;
    return keys?.[index] ?? (added?.mod_id ? `mod:${added.mod_id}` : null);
}

// Every object or monster index with a key: the ruleset's, then the
// enabled modules' added types.
const keyed = (table, list) => list.map((_, i) => i).filter((i) => key(table, i));

// A monster species key; C's NON_PM (-1) is null.
function species(index) {
    return index >= 0 ? key('monster', index) : null;
}

const xy = (p) => [p.x, p.y];

// Canonical identifiers (FIELDS 0 table).
const monsterId = (mon) => `monster:${mon.m_id}`;
const objectId = (obj) => `object:${obj.o_id}`;

// level:<ledger> of a C d_level { dnum, dlevel }; null for C's "no level"
// (dlevel 0, or a dnum outside the dungeon table).
function levelId(state, dlev) {
    if (!dlev || dlev.dlevel <= 0 || !(dlev.dnum >= 0 && dlev.dnum < state.n_dgns)) return null;
    return `level:${ledger_no(dlev, state)}`;
}

// LevelAddress (FIELDS 3.1) of a d_level.
function LevelAddress(state, dlev) {
    return {
        levelId: levelId(state, dlev),
        dungeon: dungeon_at(dlev.dnum, state).dname,
        depth: depth(dlev, state),
        ledger: ledger_no(dlev, state),
    };
}

// Walk a C linked list: `next` names the link member (nobj, nmon, ...).
function chain(first, next) {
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
class Writer {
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
function retainedLevels(state) {
    const here = ledger_no(state.u.uz, state);
    const levels = [{
        ledger: here,
        id: `level:${here}`,
        current: true,
        level: state.level,
        stairs: state.stairs,
        head_engr: state.head_engr,
        lastseentyp: lastseentyp_grid(state),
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
// gm.migrating_mons, gm.mydogs), each level's used-up bill objects (gb.billobjs, which
// FIELDS 10.2 makes global), a free ball and chain, and the tutorial's
// sequestered inventory (gmst_invent).
function prepareWriter(state) {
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
    // gm.mydogs: pets in transit with the hero, empty between commands.
    for (const mon of chain(state.gm?.mydogs, 'nmon')) w.claimMonster(mon, 'global');
    for (const lev of w.levels) {
        for (const obj of chain(lev.billobjs, 'nobj')) w.claimObject(obj, 'global');
    }
    for (const obj of [state.uball, state.uchain]) if (obj) w.claimObject(obj, 'global');
    for (const obj of chain(state.gmst_invent, 'nobj')) w.claimObject(obj, 'global');
    return w;
}

// ── Global part: identity, time, RNG, player, flags (FIELDS 4.2-4.6) ──

// IdentityState (FIELDS 4.2). nextEntity is C's context.ident, the one m_id/o_id counter;
// nextTimer is svt.timer_id; dungeon.c add_branch()'s static branch_id is
// the branch count, since every branch is made at dungeon set-up;
// heroSequence is C's hero_seq. No light is anonymous in 5.0, so
// nextLightSource equals nextEntity.
function IdentityState(w, gameId) {
    const s = w.state;
    return {
        gameId,
        nextEntity: int64(s.context.ident),
        nextTimer: int64(s.svt.timer_id),
        nextLightSource: int64(s.context.ident),
        nextDungeonBranch: int64(chain(s.branches?.[0], 'next').length),
        heroSequence: int64(s.hero_seq),
    };
}

// TimeState (FIELDS 4.3). The clock is pinned, so both elapsed counters are 0. The
// birth instant is u.ubirthday, a time_t: in a new game it is
// config.datetime read as local time and shifted by tzOffset, but a game
// restored from a save keeps the birthday its save holds (restore.c
// restgamestate()), which shirt designs (read.c hawaiian_design()) read.
function TimeState(w, turns) {
    const birth = new Date(w.state.ubirthday * 1000);
    return {
        moves: int64(w.state.moves),
        turnSequence: int64(turns), // game.moves again (see exportLivesnap())
        elapsedSimulationSeconds: '0',
        birthDatetime: birth.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        realTimeSeconds: '0',
    };
}

// RngState (FIELDS 4.4). js/isaac64.js keeps C's ISAAC64 state as BigInts:
// a (accumulator), b (lastResult), c (counter), n (remaining), m (memory),
// r (results). state.coreCtx is the core stream, state.displayCtx the
// display one; `lua` is a fresh, never-advanced stream from the seed, since
// FIELDS 4.4 reserves it and Lua's random calls draw from core. The streams
// are copied word for word, so an import continues the same sequences.
const hex64 = (v) => BigInt.asUintN(64, BigInt(v)).toString(16).padStart(16, '0');

function RngStream(ctx) {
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
    return RngStream(isaac64_init(bytes));
}

// PlayerIdentity (FIELDS 4.5). plname, the role/race/alignment of u_init, flags.female and
// flags.initgend (the gender chosen at start), pl_character, the rc file's
// pettype (gp.preferred_pet), pet names and gp.pl_fruit.
const PREFERRED_PET = { d: 'little dog', c: 'kitten', h: 'pony' };

function PlayerIdentity(w, launch) {
    const s = w.state;
    const gender = (female) => (female ? 'female' : 'male');
    return {
        name: s.plname,
        role: key('role', s.flags.initrole),
        race: key('race', s.flags.initrace),
        // flags.female as C holds it: the polymorphed form's gender while
        // Upolyd, when the human form's is u.mfemale (savedHumanGender).
        // FIELDS 4.5 words this as the human-form gender, but the kit's
        // example saves copy C's raw values: their savedHumanGender is
        // u.mfemale's 0, "male", for a female hero who never polymorphed.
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
// MSGTYP_NORMAL 0, NOREP 1, NOSHOW 2, STOP 3 (hack.h). A rule is negative
// only inside hide_unhide_msgtypes()'s bracket, never at a command boundary.
export const MSGTYPE_ACTIONS = ['show', 'suppress repeats', 'hide', 'stop for acknowledgement'];

function GameplayFlags(w) {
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
        menuInvertBehavior: MENU_INVERT[s.iflags.menuinvertmode],
        previousMessageDisplay: PREVMSG[s.iflags.prevmsg_window] ?? 'single message',
        // ga.apelist (AUTOPICKUP_EXCEPTION, options.c): C prepends each new
        // exception and check_autopickup_exceptions() takes the first match
        // from the head, so list order is FIELDS 4.6's rule-test order.
        autopickupExceptions: chain(s.ga?.apelist, 'next').map((ape) => ({
            pattern: ape.pattern, action: ape.grab ? 'always pick up' : 'never pick up' })),
        // gp.plinemsg_types (MSGTYPE): likewise prepended, and msgtype_type()
        // returns the first match from the head, FIELDS 4.6's first-match order.
        messageRules: chain(s.gp?.plinemsg_types, 'next').map((rule) => ({
            pattern: rule.pattern, action: MSGTYPE_ACTIONS[Math.abs(rule.msgtype)] })),
        // The non-default bindings exactly as cmd.c get_changed_key_binds()
        // lists them for #saveoptions: the player's BINDs off their
        // compiled-in key, then `nothing` for each unbound default key. The
        // key is cmd.c key2txt()'s spelling, which is FIELDS 4.6's.
        commandBindings: changed_key_binds(s).map(([k, command]) => ({ key: key2txt(k), command })),
        // cmd.c all_options_autocomplete(): every extcmdlist[] row whose
        // autocompletion the player changed (AUTOCOMP_ADJ), in table order.
        commandAutocompletions: (s.extcmdFlags ?? []).flatMap((fl, i) => (fl & AUTOCOMP_ADJ
            ? [{ command: extcmdlist[i].ef_txt, enabled: Boolean(fl & AUTOCOMPLETE) }] : [])),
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

function HeroRecord(w) {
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
        // FIELDS 5.1: (u.tx, u.ty) only while context.travel is set; null
        // once travel ends, although C keeps u.tx and u.ty.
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
                ? MonsterAppearance(s.youmonst) : self,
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
            ballUnderlyingGlyph: rememberedGlyph(u.bglyph),
            chainUnderlyingGlyph: rememberedGlyph(u.cglyph),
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
// A ruleset monster-trait mask (M2_* bits) as its ordered trait keys.
const traits = (mask) => Object.entries(VALUES.migrationTrait)
    .filter(([bit]) => mask & bit).map(([, k]) => k);
const historicalId = (kind, n) => (n ? `${kind}:${n}` : null);

// The coordinate of a square's location record (js/game.js holds them in
// level.locations[x][y] and they carry no coordinate of their own), as C's
// gx.xlock.door is a pointer into levl[][].
function squareOf(state, loc) {
    for (const [x, col] of state.level.locations.entries()) {
        const y = col.indexOf(loc);
        if (y >= 0) return [x, y];
    }
    return null;
}

function lockAttempt(w) {
    // gx.xlock (js/lock.js state.xlock): picktyp is the tool's otyp while
    // picking, or is_blade (1) / 0 while forcing.
    const x = w.state.xlock;
    if (!x || (!x.box && !x.door && !x.usedtime)) return null;
    // FIELDS 12.1: a picking method's `tool` (`skeleton key`, `lock pick`
    // or `credit card`) is the tool's own ruleset object key.
    const tool = x.picktyp > 1 ? key('object', x.picktyp) : null;
    return {
        usedTurns: x.usedtime, successChance: x.chance,
        method: tool ? { kind: 'picking', tool }
            : { kind: 'forcing', force: x.picktyp ? 'blade' : 'blunt' },
        magicKey: Boolean(x.magic_key), box: w.objectRef(x.box),
        door: x.door ? squareOf(w.state, x.door) : null,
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

function CommandContextState(w) {
    const s = w.state;
    const c = s.context;
    const v = c.victual;
    const a = c.achieveo;
    const hs = (i) => ['satiated', 'not hungry', 'hungry', 'weak', 'fainting', 'fainted',
        'starved'][i];
    // makemon.c align_shift()'s statics oldmoves and lev (a special level).
    const align = s.align_shift_static;
    // C's string ends at its NUL; music.c improvised_notes() leaves a longer
    // earlier tune's notes after it.
    const end = c.jingle.indexOf(0);
    const jingle = String.fromCharCode(...(end < 0 ? c.jingle : c.jingle.slice(0, end)));
    const travelcc = s.iflags.travelcc;
    return {
        wizardCount: c.no_of_wizards,
        runMode: key('commandRunMode', c.run),
        startingPet: historicalId('monster', c.startingpet_mid),
        startingPetSpecies: species(c.startingpet_typ),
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
        tin: { object: w.objectRef(c.tin.tin ?? leftBehind(w, 'o_id', c.tin.o_id)), usedTurns: c.tin.usedtime,
            requiredTurns: c.tin.reqtime },
        spellbook: { object: w.objectRef(c.spbook.book ?? leftBehind(w, 'o_id', c.spbook.o_id)), remainingDelay: c.spbook.delay },
        takeoff: { remainingMask: int64(c.takeoff.mask), currentMask: int64(c.takeoff.what),
            remainingDelay: c.takeoff.delay, cancelledPuttingOn: Boolean(c.takeoff.cancelled_don),
            verb: c.takeoff.disrobing ?? '' },
        meal: { object: w.objectRef(v.piece ?? leftBehind(w, 'o_id', v.o_id)), usedTurns: v.usedtime, requiredTurns: v.reqtime,
            nutritionPerTurnCode: v.nmod, couldChoke: Boolean(v.canchoke),
            fullWarningGiven: Boolean(v.fullwarn), eating: Boolean(v.eating),
            resetAtTurnEnd: Boolean(v.doreset) },
        // context.engraving.nextc points into text; the port holds the rest
        // of text from there (js/engrave.js), so its index is the length
        // engraved so far (FIELDS 12.1 nextCharacterIndex, an int).
        // A reference must name an entity of the record, and a bare finger
        // is C's &hands_obj, which is none (a restored game holds a copy of
        // it), so a stylus outside the record is written as null (FIELDS
        // 12.1, nullable `stylus`); the import reads a null stylus with text
        // left to engrave as the finger again.
        engraving: { text: c.engraving.text,
            nextCharacterIndex: c.engraving.nextc == null ? 0 : c.engraving.text.length - c.engraving.nextc.length,
            stylus: w.owner.has(c.engraving.stylus) ? w.objectRef(c.engraving.stylus) : null, type: ENGRAVING_TYPE[c.engraving.type],
            position: xy(c.engraving.pos), actionCount: c.engraving.actionct },
        warningTarget: { objectTraits: traits(c.warntype.obj),
            polymorphedTraits: traits(c.warntype.polyd),
            species: species(c.warntype.speciesidx) },
        // A target on a level the hero left is known by its m_id alone.
        polearm: { lastTarget: w.monsterRef(c.polearm.hitmon ?? leftBehind(w, 'm_id', c.polearm.m_id)) },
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
        // shk.c pick_pick()'s static pickmovetime (js/shk.js).
        lastShopkeeperPickComplaintMove: int64(s.shk_pickmovetime),
        deferredDecorPending: Boolean(s.iflags.defer_decor),
        monsterAlignmentCacheMove: int64(align?.oldmoves),
        monsterAlignmentCacheSpecialLevel: align?.lev ? levelId(s, align.lev.dlevel) : null,
        lastReportedBurden: key('burden', s.go?.oldcap ?? 0), // hack.c encumber_msg() oldcap
        inventoryLetterCursor: s.lastinvnr,
        // iflags.travelcc; x 0 is C's "no remembered target".
        rememberedTravelTarget: travelcc?.x ? xy(travelcc) : null,
        // The int counters do.c cmd_safety_prevention() bumps while
        // cmdassist is off and a monster or danger refuses the command:
        // gd.did_nothing_flag for donull(), ga.already_found_flag for
        // dosearch() (js/cmd.js cmdSafetyPrevention()).
        unsafeWaitWarningCount: s.did_nothing_flag ?? 0,
        unsafeSearchWarningCount: s.already_found_flag ?? 0,
        lastHitPosition: [s.gb.bhitpos.x, s.gb.bhitpos.y],
        lastMonsterCorpseDestroyed: Boolean(s.gd?.disintegested),
        // eat.c's statics save_hs / saved_hs.
        savedMealHungerCategory: s.saved_hs ? hs(s.save_hs) : null,
        // api.transfer's pending `at` landing (js/extension_api.js
        // transfer()), which phase2/extensions/API.md keeps "in the command
        // context" and FIELDS.md gives no field. The key is this host's own
        // convention, which the spec does not define; it is written only
        // while a transfer is pending.
        extensions: s.extensions?.transferAt
            ? { [TRANSFER_LANDING]: { at: [...s.extensions.transferAt] } } : {},
    };
}

export const TRANSFER_LANDING = 'ai.mazesofmenace.phase2.transfer-landing';

// ── History (FIELDS 12.2) ──
//
// The tty message window (js/tty_message.js messageWindow()) keeps C's
// circular history: cw.data[] with cw.maxrow the next write slot, cw.maxcol
// the ^P recall cursor, and cw.moves[] the move each line started on.
// gt.toplines (state._ttyToplines) is the pending line.
function HistoryState(w) {
    const s = w.state;
    const cw = messageWindow(s);
    const rows = cw?.data?.length ?? 0;
    const messages = [];
    // topl.c update_topl() puts a newline in gt.toplines where it wraps a
    // long line, and remember_topl() keeps it; the port keeps the text
    // unwrapped, with cw.unsplit marking lines written directly (no
    // newline), so the text is written as C holds it.
    const cols = s.nhDisplay?.cols ?? 80;
    const asC = (text, unsplit) => (unsplit ? text : updateToplLines(text, cols).join('\n'));
    for (let i = 0, idx = cw?.maxrow ?? 0; i < rows; ++i, idx = (idx + 1) % rows) {
        if (cw.data[idx]) messages.push({ text: asC(cw.data[idx], cw.unsplit?.[idx]), move: moveOf(cw.moves?.[idx]) });
    }
    const pending = s._ttyToplines && asC(s._ttyToplines, s._ttyToplines === s._ttyUnsplitToplines);
    const wishes = s.wish_history ?? [];
    const idx = s.wish_history_idx ?? 0;
    return {
        messages,
        pendingMessage: pending ? { text: pending, move: moveOf(s._ttyToplinesMove) } : null,
        messageRecallOffset: rows ? (cw.maxrow - cw.maxcol + rows) % rows : 0,
        oldestAtNextWrite: Boolean(rows && cw.data[cw.maxrow]),
        repeatSuppressionMessage: s._ttyPreviousMessage ?? '', // gp.prevmsg
        lastMessageKind: MESSAGE_KIND[s.iflags.last_msg] ?? 'none',
        lastHidingMonster: historicalId('monster', s.gl.last_hider), // mon.c hideunder()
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
function ScriptState(w) {
    const cb = w.state.tutorialCallbacks;
    return {
        kind: 'upstream-5.0.0',
        data: {
            callbacks: {
                commandBefore: cb?.cmd_before ? ['tutorial command filter'] : [],
                levelEnter: [], levelLeave: [],
                endTurn: cb?.end_turn ? ['tutorial turn'] : [],
            },
            // nhlua.c tutorial() clears both nhcore_call_available[] gates
            // on leaving the tutorial (js/nhlua.js tutorial()).
            tutorialTransitionAvailable: w.state.gl?.nhcore_call_available?.[NHCORE_ENTER_TUTORIAL] !== false,
            // The quest pager's cached script state (js/questpgr.js
            // initializeQuestPagerLua() keeps it in state.questlua).
            questTextLoaded: Boolean(w.state.questlua),
        },
    };
}

function TutorialState(w) {
    return {
        hungerWarningCompleted: Boolean(w.state.tutorial_events && !w.state.tutorial_events.hunger),
        suspension: w.state.gmst_stored ? TutorialSuspension(w) : null,
    };
}

// TutorialSuspension (FIELDS 11.6): the real game js/nhlua.js
// nhl_gamestate() put aside on entering the tutorial: gmst_moves, the hero
// gmst_ubak with the inventory gmst_invent (each object keeping its worn
// mask, from which the equipment slots come, since setnotworn() cleared
// them) and spells gmst_spl_book, and the discoveries gmst_disco and counts
// gmst_mvitals. The hero record is written from a view of the game with
// those in place of the live ones, and FIELDS 11.6's neutral values for
// what nh.gamestate() does not keep.
function TutorialSuspension(w) {
    const s = w.state;
    const view = { ...s, invent: s.gmst_invent, unweapon: false,
        // FIELDS 11.6: the suspended hero's travelTarget is null.
        svs: { ...s.svs, spl_book: s.gmst_spl_book }, u: { ...s.gmst_ubak, tx: 0, ty: 0 },
        youmonst: { ...s.youmonst, m_ap_type: 0 }, uball: null, uchain: null };
    for (const [, g] of EQUIPMENT) view[g] = null;
    for (const obj of chain(s.gmst_invent, 'nobj')) {
        for (const slot of WORN_SLOTS) if (obj.owornmask & slot.mask) view[slot.field] = obj;
    }
    return {
        moves: int64(s.gmst_moves),
        hero: HeroRecord(Object.create(w, { state: { value: view } })),
        objectDiscoveries: s.gmst_disco.filter(Boolean).map((i) => key('object', i)),
        monsterVitality: MonsterVitality(s, s.gmst_mvitals),
        eggKnowledge: eggs(s, s.gmst_mvitals),
    };
}

// ── Dungeon, knowledge, progress and static overlays (FIELDS 11.1-11.4) ──

// Copy C bit fields to wire booleans: [wireName, cField] rows read `src`.
function bools(src, rows) {
    return Object.fromEntries(rows.map(([wire, c]) => [wire, Boolean(src?.[c])]));
}

// C's Amask2align() of a dungeon or special level's flags.align
// (align.h AM_NONE/AM_CHAOTIC/AM_NEUTRAL/AM_LAWFUL), as an alignment key.
const AMASK = { 0: 'unaligned', 1: 'chaotic', 2: 'neutral', 4: 'lawful' };
const amaskAlignment = (mask) => AMASK[mask & 7];

// d_flags (dungeon.h) -> wire booleans, shared by Dungeon and
// SpecialLevelFlags (which adds `town`).
const LEVEL_FLAG_ROWS = [['hellish', 'hellish'], ['mazeLike', 'maze_like'],
    ['rogueLike', 'rogue_like'], ['unconnected', 'unconnected']];

// The base ruleset's object keys by C index. KEYS.object also holds the
// appearance-only slots (scroll labels, spare wand appearances), which have
// no oc_name in C's objects[]/obj_descr[]; FIELDS 11.4 keeps them apart.
function objectSlots(state) {
    const objects = [];
    const appearances = [];
    for (const i of keyed('object', state.objects))
        (state.obj_descr[i]?.oc_name ? objects : appearances).push(i);
    return { objects, appearances };
}

// A d_level as a GeneratedLevel address from its ledger number
// (dungeon.c ledger_to_dnum()/ledger_to_dlev(), both pure).
function ledgerLevel(state, ledger) {
    return { dnum: ledger_to_dnum(ledger, state), dlevel: ledger_to_dlev(ledger, state) };
}

// BranchEndpoint (FIELDS 14): a branch end whose dnum names no dungeon (the
// Fort Ludios portal before it is placed) is "unplaced".
function branchEnd(state, end) {
    const level = levelId(state, end);
    return level ? { kind: 'level', level, position: null } : { kind: 'unplaced' };
}

// branch.type (TBR_STAIR, TBR_NO_UP, TBR_NO_DOWN, TBR_PORTAL in dungeon.h).
const BRANCH_TYPES = ['stairs', 'no endpoint A', 'no endpoint B', 'portal'];

// levelAnchors (FIELDS 11.1): the d_level globals dungeon.c sets up
// (svd.dungeon_topology's d_oracle_level etc.), held on `state` by their
// C names.
const ANCHORS = [['oracle', 'oracle_level'], ['medusa', 'medusa_level'],
    ['castle', 'stronghold_level'], ['valley', 'valley_level'],
    ['sanctum', 'sanctum_level'], ['waterPlane', 'water_level'],
    ['firePlane', 'fire_level'], ['airPlane', 'air_level'],
    ['earthPlane', 'earth_level'], ['astralPlane', 'astral_level'],
    ['questHome', 'qstart_level'], ['questLocate', 'qlocate_level'],
    ['questGoal', 'nemesis_level'], ['minesEnd', 'mineend_level'],
    ['sokobanEnd', 'sokoend_level'], ['asmodeus', 'asmodeus_level'],
    ['baalzebub', 'baalzebub_level'], ['bigRoom', 'bigroom_level'],
    ['fakeWizardPortal', 'portal_level'], ['juiblex', 'juiblex_level'],
    ['knox', 'knox_level'], ['orcus', 'orcus_level'], ['rogueLevel', 'rogue_level'],
    ['wizardTower1', 'wiz1_level'], ['wizardTower2', 'wiz2_level'],
    ['wizardTower3', 'wiz3_level']];

// nhlib.lua's align[] names for the themed-room shuffle (gl.luathemes
// state; the port keeps the shuffled order in state.themeroom_align[dnum]).
const LUA_ALIGN = { law: 'lawful', neutral: 'neutral', chaos: 'chaotic' };

// DungeonState (FIELDS 11.1).
function DungeonState(w) {
    const state = w.state;
    const records = {};
    state.dungeons.slice(0, state.n_dgns).forEach((d, dnum) => {
        const order = state._luathemes_loaded?.[dnum] && state.themeroom_align?.[dnum];
        records[d.dname] = {
            displayName: d.dname,           // dungeon.dname
            prototype: d.proto,             // dungeon.proto
            bonesKey: d.boneid || '',       // dungeon.boneid ('\0' -> "")
            fillLevel: d.fill_lvl,          // dungeon.fill_lvl
            themedRooms: d.themerms,        // dungeon.themerms
            themedRoomsAlignmentOrder: order ? order.map((a) => LUA_ALIGN[a]) : null,
            entryLevelNumber: d.entry_lev,  // dungeon.entry_lev
            reachedLevelNumber: d.dunlev_ureached,
            levelCount: d.num_dunlevs,
            ledgerStart: d.ledger_start,
            depthStart: d.depth_start,
            alignment: amaskAlignment(d.flags.align),
            ...bools(d.flags, LEVEL_FLAG_ROWS),
        };
    });
    // svd.branches chain (dungeon.c add_branch()), head first; state.branches
    // holds the head at [0].
    const branchList = chain(state.branches?.[0], 'next');
    const branches = {};
    for (const b of branchList) {
        branches[`branch:${b.id}`] = {
            id: `branch:${b.id}`,
            endpointA: branchEnd(state, b.end1),
            endpointB: branchEnd(state, b.end2),
            type: BRANCH_TYPES[b.type],
            endOrientation: b.end1_up ? 'endpoint A upward' : 'endpoint B upward',
        };
    }
    // svs.sp_levchn special-level chain (dungeon.c init_level()), ids by
    // 1-based chain position.
    const specials = chain(state.sp_levchn, 'next');
    const specialLevels = {};
    specials.forEach((s, i) => {
        specialLevels[`special:${i + 1}`] = {
            key: s.proto,                   // s_level.proto
            level: levelId(state, s.dlevel),
            bonesKey: s.boneid || '',
            variantCount: s.rndlevs,        // s_level.rndlevs
            alignment: amaskAlignment(s.flags.align),
            flags: { town: Boolean(s.flags.town), ...bools(s.flags, LEVEL_FLAG_ROWS) },
        };
    });
    // One GeneratedLevel per level with a part, a mapseen record
    // (svm.mapseenchn) or the VISITED bit of svl.level_info[ledger].flags.
    const parts = new Set(w.levels.map((l) => l.ledger));
    // The port keeps svm.mapseenchn as an array in chain order.
    const mapseen = new Map((state.svm?.mapseenchn ?? []).map((m) => [levelId(state, m.lev), m]));
    const info = state.svl?.level_info ?? [];
    const ledgers = new Set(parts);
    for (const id of mapseen.keys()) ledgers.add(Number(id.slice(6)));
    info.forEach((li, ledger) => { if (li && (li.flags & VISITED)) ledgers.add(ledger); });
    const generatedLevels = {};
    for (const ledger of [...ledgers].sort((a, b) => a - b)) {
        const id = `level:${ledger}`;
        generatedLevels[id] = {
            level: id,
            address: LevelAddress(state, ledgerLevel(state, ledger)),
            visited: Boolean(info[ledger]?.flags & VISITED),
            partExists: parts.has(ledger),
            annotation: mapseen.get(id)?.custom ?? null,   // mapseen.custom
        };
    }
    const name = (dnum) => dungeon_at(dnum, state).dname;
    const pos = state.inv_pos;                             // svi.inv_pos
    return {
        dungeons: records,
        branches,
        branchOrder: branchList.map((b) => `branch:${b.id}`),
        specialLevels,
        specialLevelOrder: specials.map((_, i) => `special:${i + 1}`),
        generatedLevels,
        mainDungeon: name(0),
        minesDungeon: name(state.mines_dnum),
        questDungeon: name(state.quest_dnum),
        sokobanDungeon: name(state.sokoban_dnum),
        tutorialDungeon: name(state.tutorial_dnum),
        towerDungeon: name(state.tower_dnum),
        levelAnchors: Object.fromEntries(ANCHORS.map(([wire, c]) => [wire, levelId(state, state[c])])),
        // mkmaze.c movebubbles()'s function-static `up`, which starts FALSE;
        // the port keeps it as state.air_bubbles_up.
        planeBubbleTraversal: state.air_bubbles_up ? 'forward' : 'reverse',
        invocationPosition: pos && (pos.x || pos.y) ? [pos.x, pos.y] : null,
    };
}

// mapseen_feat (dungeon.h) counts -> LevelMemoryFeatures.
const FEATURE_ROWS = [['fountains', 'nfount'], ['sinks', 'nsink'], ['altars', 'naltar'],
    ['thrones', 'nthrone'], ['graves', 'ngrave'], ['trees', 'ntree'], ['water', 'water'],
    ['lava', 'lava'], ['ice', 'ice'], ['shops', 'nshop'], ['temples', 'ntemple']];
// mapseen_feat.msalign: MSA_NONE 0, then chaotic, neutral, lawful.
const MSALIGN = [null, 'chaotic', 'neutral', 'lawful'];
// mapseen_flags (dungeon.h) -> LevelMemoryFlags.
const MAPSEEN_FLAG_ROWS = [['notReachable', 'notreachable'], ['forgotten', 'forgot'],
    ['knownBones', 'knownbones'], ['oracle', 'oracle'], ['sokobanSolved', 'sokosolved'],
    ['bigRoom', 'bigroom'], ['castle', 'castle'], ['castleTuneKnown', 'castletune'],
    ['valley', 'valley'], ['sanctum', 'msanctum'], ['ludios', 'ludios'],
    ['rogueLevel', 'roguelevel'], ['questSummons', 'quest_summons'],
    ['questing', 'questing'], ['vibratingSquare', 'vibrating_square']];

// CemeteryEntry (FIELDS 9.8) of a C `struct cemetery` (bonesinfo) record.
const CemeteryEntry = (c) => ({
    who: c.who, deathReason: c.how, deathDatetime: c.when,
    position: [c.frpx, c.frpy], known: Boolean(c.bonesknown),
});

// LevelMemory (FIELDS 11.2) of one mapseen record.
function levelMemory(state, m) {
    const f = m.feat;
    return {
        level: levelId(state, m.lev),
        features: {
            ...Object.fromEntries(FEATURE_ROWS.map(([wire, c]) => [wire, f[c]])),
            altarAlignment: MSALIGN[f.msalign],
            // shoptype: 0 none or mixed, SHOPBASE - 1 untended, else rtype.
            shopType: !f.shoptype ? null
                : f.shoptype === SHOPBASE - 1 ? 'untended' : key('roomType', f.shoptype),
        },
        flags: bools(m.flags, MAPSEEN_FLAG_ROWS),
        customName: m.custom ?? null,
        // msrooms[] by unbiased room-number slot, only seen/untended ones.
        rooms: (m.msrooms ?? []).flatMap((r, i) => (r.seen || r.untended
            ? [{ room: `room:${i}`, seen: Boolean(r.seen), untended: Boolean(r.untended) }] : [])),
        finalRestingPlaces: chain(m.final_resting_place, 'next').map(CemeteryEntry),
        knownBranch: m.br ? `branch:${m.br.id}` : null,      // mapseen.br
    };
}

// Price-seen bounds (shk.c): C's unseen state is min > max, written null.
function priceBounds(min, max) {
    return min > max ? [null, null] : [int64(min), int64(max)];
}

// KnowledgeState (FIELDS 11.2).
function KnowledgeState(w) {
    const state = w.state;
    const objectTypeKnowledge = {};
    for (const i of objectSlots(state).objects) {
        const o = state.objects[i];
        const [sellMin, sellMax] = priceBounds(o.oc_sell_minseen, o.oc_sell_maxseen);
        const [buyMin, buyMax] = priceBounds(o.oc_buy_minseen, o.oc_buy_maxseen);
        objectTypeKnowledge[key('object', i)] = {
            nameKnown: Boolean(o.oc_name_known),
            encountered: Boolean(o.oc_encountered),
            userName: o.oc_uname ?? null,
            sellPriceMinimumSeen: sellMin, sellPriceMaximumSeen: sellMax,
            buyPriceMinimumSeen: buyMin, buyPriceMaximumSeen: buyMax,
        };
    }
    const eggKnowledge = eggs(state, state.mvitals);
    const levelOverview = {};
    for (const m of state.svm?.mapseenchn ?? []) {
        const memory = levelMemory(state, m);
        levelOverview[memory.level] = memory;
    }
    return {
        // svd.disco[], already grouped by class in bases[] order; 0 is empty.
        objectDiscoveries: (state.svd?.disco ?? []).filter(Boolean).map((i) => key('object', i)),
        objectTypeKnowledge,
        levelOverview,
        eggKnowledge,
        extensions: {},
    };
}

// struct q_score (quest.h) in svq.quest_status -> QuestState; missing port
// members are C's zero.
const QUEST_ROWS = [['firstHomeReached', 'first_start'], ['metLeader', 'met_leader'],
    ['leaderAngry', 'pissed_off'], ['questAssigned', 'got_quest'],
    ['leaderKilled', 'killed_leader'], ['firstLocateReached', 'first_locate'],
    ['metIntermediary', 'met_intermed'], ['finalQuestAssigned', 'got_final'],
    ['metNemesis', 'met_nemesis'], ['nemesisKilled', 'killed_nemesis'],
    ['fightingNemesis', 'in_battle'], ['cheatingDetected', 'cheater'],
    ['touchedArtifact', 'touched_artifact'], ['offeredArtifact', 'offered_artifact'],
    ['receivedThanks', 'got_thanks'], ['leaderDead', 'leader_is_dead']];
// struct arti_info (artifact.c artiexist[]) -> ArtifactState.
const ARTIFACT_ROWS = [['exists', 'exists'], ['found', 'found'], ['gift', 'gift'],
    ['wish', 'wish'], ['named', 'named'], ['viaDip', 'viadip'],
    ['levelDefined', 'lvldef'], ['bones', 'bones'], ['randomlyGenerated', 'rndm']];
// killer.format (KILLED_BY_AN, KILLED_BY, NO_KILLER_PREFIX).
const KILLER_FORMATS = ['killed by an', 'killed by', 'no prefix'];

// The oracle keys by file offset: rumors.c init_oracles() reads the
// offsets from the oracles file in entry order, the first being the
// reserved scornful entry. Parsing into a scratch state leaves the game's
// svo alone.
function oracleKeys() {
    const scratch = { svo: {} };
    init_oracles({ data: RANDOM_TEXT_FILES[ORACLEFILE], position: 0 }, scratch);
    return new Map((scratch.svo.oracle_loc ?? []).map((off, i) =>
        [off, i ? `oracle ${i}` : 'scornful oracle']));
}

// MonsterVitality (FIELDS 11.3) and egg knowledge (FIELDS 11.2) of an
// svm.mvitals[] array.
function MonsterVitality(state, mvitals) {
    return Object.fromEntries(keyed('monster', state.mons).map((i) => {
        const mv = mvitals[i] ?? {};
        return [key('monster', i), {
            genocided: Boolean(mv.mvflags & G_GENOD), extinct: Boolean(mv.mvflags & G_EXTINCT),
            born: mv.born ?? 0, died: mv.died ?? 0,
            seenClose: Boolean(mv.seen_close), photographed: Boolean(mv.photographed),
        }];
    }));
}

function eggs(state, mvitals) {
    return Object.fromEntries(keyed('monster', state.mons)
        .filter((i) => mvitals[i]?.mvflags & MV_KNOWS_EGG).map((i) => [key('monster', i), true]));
}

// ProgressState (FIELDS 11.3).
function ProgressState(w) {
    const state = w.state;
    const q = state.svq?.quest_status ?? {};
    // ldrgend etc.: 0 male, 1 female, 2 neuter (quest.h).
    const gender = (g) => ['male', 'female', 'neuter'][g ?? 0];
    const artifacts = {};
    KEYS.artifact.forEach((name, i) => {
        if (name) artifacts[name] = bools(state.artiexist?.[i], ARTIFACT_ROWS);
    });
    // A module's artifacts follow, with the same flags (FIELDS 4.1.1,
    // "Added artifacts"), from the artiexist[] entry at the index the host
    // gave each (js/extension_api.js make_artifact()).
    for (const [id, a] of state.extensionRuntime?.types?.artifacts ?? [])
        artifacts[`mod:${id}`] = bools(state.artiexist?.[a.index], ARTIFACT_ROWS);
    const monsterVitality = MonsterVitality(state, state.mvitals);
    // svk.killer: the head is the immediate killer, `next` the delayed
    // ones, newest first (end.c delayed_killer()).
    const head = state.killer;
    const killer = (k) => ({ format: KILLER_FORMATS[k.format ?? 0], name: k.name });
    // svo.oracle_loc[0 .. oracle_cnt), [] until the file is loaded or when
    // go.oracle_flg < 0.
    const keys = state.go?.oracle_flg > 0 && oracleKeys();
    const oracles = keys
        ? (state.svo?.oracle_loc ?? []).slice(0, state.svo.oracle_cnt).map((off) => keys.get(off)) : [];
    return {
        quest: {
            ...bools(q, QUEST_ROWS),
            readinessRejections: q.not_ready ?? 0,
            goalVisits: q.made_goal ?? 0,
            leaderGender: gender(q.ldrgend),
            nemesisGender: gender(q.nemgend),
            deityGender: gender(q.godgend),
            leader: q.leader_m_id ? `monster:${q.leader_m_id}` : null,
        },
        artifacts,
        // svd.artidisco[], 0-terminated discovery order of artifact indexes.
        artifactDiscoveryOrder: (state.artidisco ?? []).filter(Boolean).map((i) => key('artifact', i)),
        monsterVitality,
        remainingOracles: oracles,
        castleTune: state.svt?.tune ?? state.tune ?? '',   // svt.tune
        immediateKiller: head?.name ? killer(head) : null,
        delayedKillers: chain(head?.next, 'next').map((k) => ({
            property: key('property', k.id), ...killer(k) })),
        extensions: {},
    };
}

// objects[].oc_dir by class (FIELDS 11.4): wands and spellbooks use
// NODIR/IMMEDIATE/RAY; every other class the PIERCE|SLASH|WHACK mask
// (objclass.h), which is 0 outside weapons, weapon-tools, balls and chains.
const RAY_DIRS = ['not applicable', 'non-directional', 'immediate', 'ray'];
const STRIKE_DIRS = ['none', 'piercing', 'slashing', 'piercing and slashing', 'whacking',
    'piercing and whacking', 'slashing and whacking', 'piercing, slashing, and whacking'];

// The appearance part of an object-table slot: objects[i] after
// o_init.c shuffle_all() (oc_descr_idx, oc_color, oc_material, oc_tough),
// with the phrase from obj_descr[oc_descr_idx].
function appearance(state, i) {
    const o = state.objects[i];
    return {
        unidentifiedDescription: state.obj_descr[o.oc_descr_idx]?.oc_descr ?? null,
        color: key('color', o.oc_color),
        material: key('material', o.oc_material),
        tough: Boolean(o.oc_tough),
        descriptionSource: o.oc_descr_idx === i ? null : key('object', o.oc_descr_idx),
    };
}

// StaticOverlays (FIELDS 11.4).
function StaticOverlays(w) {
    const state = w.state;
    const slots = objectSlots(state);
    const objectDefinitions = {};
    for (const i of slots.objects) {
        const o = state.objects[i];
        const ray = o.oc_class === WAND_CLASS || o.oc_class === SPBOOK_CLASS;
        objectDefinitions[key('object', i)] = {
            ...appearance(state, i),
            generationProbability: o.oc_prob,
            directionBehavior: (ray ? RAY_DIRS : STRIKE_DIRS)[o.oc_dir],
        };
    }
    const appearanceDefinitions = {};
    for (const i of slots.appearances) appearanceDefinitions[key('object', i)] = appearance(state, i);
    return {
        // gf.ffruit chain; save.c savefruitchn() skips negative fids.
        fruits: chain(state.gf?.ffruit, 'nextf').filter((f) => f.fid >= 0)
            .map((f) => ({ id: `fruit:${f.fid}`, name: f.fname })),
        objectDefinitions,
        appearanceDefinitions,
        extensions: {},
    };
}

// ── Entity records (FIELDS 6, 7, 9.4, 9.5, 10) ──
//
// Monster, Object, LightSource and Timer records, and the global entity
// registries, orderings and scheduler. A level part's own registries call
// MonsterRecord() and ObjectRecord() with w.part set to that level; the
// global part calls GlobalEntities(), GlobalOrdering() and Scheduler() with
// w.part = 'global'. Ownership (which part holds an entity) comes from
// prepareWriter() above.
//
// The port keeps C's struct monst and struct obj members under their C
// names (js/makemon.js, js/mkobj.js), and each mextra / oextra arm under its
// C name (mon.mextra.edog is C's EDOG(mon), obj.oextra.omonst is OMONST(obj)).
// C unions keep one JS member: obj.v is ocontainer or ocarry.


const hasBits = (value, mask) => (value & mask) !== 0;
// urooms, eshk.shoproom and epri.shroom carry ROOMOFFSET (FIELDS 8.3).
const room = (biased) => `room:${biased - ROOMOFFSET}`;
// C aligntyp (A_LAWFUL 1 .. A_NONE -128) to its registry key.
const alignment = (value) => key('alignment', value);

// The part that owns an entity: its claimed part, or the part being written.
const ownerOf = (w, entity) => w.owner.get(entity) ?? w.part;

// save.c saveobjchn() and savemonchn() keep a context pointer to an entity
// on a level the hero leaves by its id alone (victual, tin and spbook by
// o_id, polearm by m_id), and restore.c points it back when that level is
// read again: the entity with that id on such a level, or null.
function leftBehind(w, key, id) {
    if (!id) return null;
    for (const [entity, part] of w.owner)
        if (entity[key] === id && part !== w.currentLevel.id && part !== 'global') return entity;
    return null;
}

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
// An object's embedded remnant (OMONST) is no such node (FIELDS 6.1:
// "Embedded remnants inside objects are nested records"): save_mtraits()
// zeroes a dead monster's hit points and clears MON_DETACH, so its state
// word, and thus its placement, is `floor`.
function monsterPlacement(w, mon, remnant) {
    if (hasBits(mon.mstate, 0x08)) return 'limbo';
    if (hasBits(mon.mstate, 0x04)) return 'migrating';
    if (chain(w.state.gm?.mydogs, 'nmon').includes(mon)) return 'following';
    if (mon.mhp < 1 && !remnant) return 'deleted';
    if (hasBits(mon.mstate, 0x02)) return 'detached';
    return 'floor';
}

// MonsterAppearance (FIELDS 6.1) from m_ap_type (M_AP_TYPMASK 7, flag
// M_AP_F_DKNOWN 8), mappearance and mextra.mcorpsenm. Also the polymorphed
// hero's disguise (youmonst).
function MonsterAppearance(mon) {
    const value = mon.mappearance;
    const corpsenm = mon.mextra?.mcorpsenm ?? NON_PM;
    const out = { kind: 'self', value: null, descriptionKnown: hasBits(mon.m_ap_type, 8) };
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


// `part` is the part whose chains hold the monster; an embedded remnant
// (OMONST) takes its object's part.
function MonsterRecord(w, mon, part = ownerOf(w, mon), remnant = false) {
    const placement = monsterPlacement(w, mon, remnant);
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
        transitState: Object.fromEntries(TRANSIT_BITS.map(([f, m]) => [f, hasBits(mon.mstate, m)])),
        speciesLeftovers: hasBits(mon.migflags, 8192), // MIGR_LEFTOVERS
        intrinsicResistances: int64(mon.mintrinsics),
        extrinsicResistances: int64(mon.mextrinsics),
        observedHeroResistances: int64(mon.seen_resistance),
        statuses: Object.fromEntries(MONSTER_STATUSES.map(([f, m]) => [f, Boolean(mon[m])])),
        appearance: MonsterAppearance(mon),
        inventory: chain(mon.minvent, 'nobj').map(objectId),
        wielded: w.objectRef(mon.mw),
        // misc_worn_check, without I_SPECIAL, which asks for a later
        // m_dowear() reassessment (FIELDS 10.4).
        wornMask: int64(mon.misc_worn_check & ~I_SPECIAL),
        gearRecheckPending: hasBits(mon.misc_worn_check, I_SPECIAL),
        weaponPreference: key('weaponCheck', mon.weapon_check),
        // wormno is the level worm's number, or the segment count while
        // migrating (dog.c migrate_to_level()).
        wormState: !mon.wormno ? { kind: 'none' }
            : migrating ? { kind: 'detached segments', segmentCount: mon.wormno }
                : { kind: 'level worm', wormId: `worm:${mon.wormno}` },
        extra: MonsterExtra(w, mon, away),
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
            originLevel: LevelAddress(w.state, { dnum: origin.x, dlevel: origin.y }),
            arrivingFromDeeperLevel: hasBits(arrive.y, 1),
            originWasWizardTower: hasBits(arrive.y, 2),
        });
    }
    if (mon.mstate & ~MSTATE_MODELED) record.unmodeledState = { mstate: mon.mstate };
    return record;
}

// MonsterExtra (FIELDS 6.1): every mextra arm, null when absent. Each arm's
// parentMonster comes from containment, never from C's parentmid.
function MonsterExtra(w, mon, away) {
    const x = mon.mextra ?? {};
    const parentMonster = monsterId(mon);
    const { egd, epri, eshk, emin, edog, ebones } = x;
    return {
        givenName: MGIVENNAME(mon) || null,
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
function ObjectPlacement(w, obj) {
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
        const toSpecies = hasBits(mask, 4096);
        return {
            kind: 'migrating',
            destination: obj.ox || obj.oy
                ? LevelAddress(w.state, { dnum: obj.ox, dlevel: obj.oy }) : null,
            migrationOrigin: LevelAddress(w.state,
                { dnum: obj.omigr_from_dnum, dlevel: obj.omigr_from_dlevel }),
            arrival: key('migrationArrival', mask & 1023),
            doNotBreak: hasBits(mask, 1024),
            doNotScatter: hasBits(mask, 2048),
            toSpecies,
            leftovers: hasBits(mask, 8192),
            migrationTraits: toSpecies ? Object.entries(VALUES.migrationTrait)
                .filter(([v]) => hasBits(obj.corpsenm, Number(v))).map(([, k]) => k) : [],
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
    case 'statue': out.historic = hasBits(spe, 4); // CORPSTAT_HISTORIC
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

function ObjectRecord(w, obj) {
    // A module's added type takes the record shape of the base type it is
    // like (FIELDS 4.1.1; js/extension_api.js record.mod.like).
    const shape = w.state.objects[obj.otyp]?.mod?.like ?? obj.otyp;
    const kind = OBJECT_STATE[shape];
    const semantics = OBJECT_CONDITION[shape];
    const raw = {};
    const placement = ObjectPlacement(w, obj);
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
        inventoryLetter: obj.invlet || '', // C invlet, which a dropped object keeps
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
            attachedMonster: oextra.omonst ? MonsterRecord(w, oextra.omonst, ownerOf(w, obj), true) : null,
            // OMID: a glob's billing weight, otherwise a ghost's m_id.
            associatedIdentity: !obj.globby && oextra.omid ? `monster:${oextra.omid}` : null,
            billingWeight: obj.globby && oextra.omid ? oextra.omid : null,
        },
        extensions: {},
    };
    // Unless toSpecies reuses corpsenm as a trait mask, the type fields stand.
    if (!placement.toSpecies) {
        const before = new Set(Object.keys(record));
        typeFields(w, obj, kind, record, raw);
        // A module's type is outside the schema's own type enums, so a
        // reader that expands defaults by the base schema leaves its typed
        // fields unexpanded (phase2/run-example.mjs canonicalPortable());
        // write them as the reference does, with each default left out.
        if (shape !== obj.otyp) {
            const branch = SCHEMA.$defs.object.oneOf.find((b) => b.properties.type.const === key('object', shape)
                || b.properties.type.enum?.includes(key('object', shape)));
            for (const k of Object.keys(record)) {
                const d = branch?.properties[k]?.default;
                if (!before.has(k) && d !== undefined && JSON.stringify(record[k]) === JSON.stringify(d)) delete record[k];
            }
        }
    }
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

function LightSourceRecord(w, ls) {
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

// Timer (FIELDS 9.5). Its id is `timer:<tid>` (FIELDS 0); a bones level's
// timer can share a tid with a live one, and the two then write one id
// (docs/testing.md, "Deliberate gaps").
// struct timer: timeout is the absolute move it fires, tid its id,
// func_index its timeout_funcs[] row, arg the object (TIMER_OBJECT) or, for
// melt_ice_away (TIMER_LEVEL), the square packed as (x << 16) | y.
function TimerRecord(w, timer, level) {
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

// ── Global collections (FIELDS 10.1 GlobalEntities, 10.2 GlobalOrdering,
// 10.3 Scheduler) ──

// Every light, in order: the live chain (gl.light_base, the current level's
// and the global lights together), then each level the hero left, in
// ascending ledger order (w.levels order).
const allLights = (w) => w.levels.flatMap((lev) => lev.lights ?? []);

const registry = (w, list, write) => Object.fromEntries(list.map((entity) => {
    const record = write(w, entity);
    return [record.id, record];
}));

function GlobalEntities(w) {
    return {
        monsters: registry(w, w.monsters.get('global') ?? [], MonsterRecord),
        objects: registry(w, w.objects.get('global') ?? [], ObjectRecord),
        timers: Object.fromEntries(allTimers(w).map(({ timer, level }) =>
            [`timer:${timer.tid}`, TimerRecord(w, timer, level)])),
        lightSources: registry(w, allLights(w).filter((ls) => lightTarget(w, ls).owner === 'global'),
            LightSourceRecord),
    };
}

function GlobalOrdering(w) {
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
function Scheduler(w) {
    return { timerQueue: allTimers(w).map(({ timer }) => `timer:${timer.tid}`), extensions: {} };
}


// ── Level parts, remembered glyphs and the presentation part ──
//
// FIELDS 8 (LevelDocument, Map, Room, LevelOrdering), 9 (traps, engravings,
// stairs, lights, worms, regions, cemetery, shop damage, hero track, water
// level, special state) and 14 (PresentationDocument). A level part is
// written from one `lev` descriptor of retainedLevels(): the current level's
// C structures live on `state`, a level the hero has left on the snapshot
// js/save.js savelev() kept, with its stasis time relative to `lev.omoves`.


const rect = (lx, ly, hx, hy) => ({ lowX: lx ?? 0, highX: hx ?? 0, lowY: ly ?? 0, highY: hy ?? 0 });

// ── TerrainFlagState (FIELDS 9.8) ──
//
// C keeps every terrain-dependent bit in the 5-bit rm.flags (alias doormask,
// wall_info, altarmask, drawbridgemask, looted, ladder, icedpool,
// emptygrave). The current terrain names some bits; the rest is
// terrainTransitionResidue. Each row: [terrain test, named mask, fields].
const bit = (b) => (f) => Boolean(f & b);
const WALL_BITS = { wallNonDiggable: bit(8), wallNonPassable: bit(16) }; // W_NONDIGGABLE, W_NONPASSWALL
const isWall = (t) => t >= 1 && t <= DBWALL;
const FLAG_ARMS = [
    // walls: WM_MASK wall mode plus the two wall_info bits.
    [isWall, 31, { wallMode: (f) => f & 7, ...WALL_BITS }],
    // secret door: wall mode; doormask D_LOCKED as "locked", D_TRAPPED.
    [(t) => t === SDOOR, 31, { wallMode: (f) => f & 7,
        doorState: (f) => (f & 8 ? 'locked' : null), doorTrapped: bit(16) }],
    // door: doormask D_BROKEN 1, D_ISOPEN 2, D_CLOSED 4, D_LOCKED 8, D_TRAPPED 16.
    [(t) => t === DOOR, 31, { doorState: (f) => (f & 8 ? 'locked' : f & 4 ? 'closed'
        : f & 2 ? 'open' : f & 1 ? 'broken' : 'doorway'), doorTrapped: bit(16) }],
    // drawbridgemask: DB_DIR (3) and DB_UNDER (28).
    [(t) => t === DRAWBRIDGE_UP || t === DRAWBRIDGE_DOWN, 31, {
        drawbridgeDirection: (f) => key('drawbridgeDirection', f & 3),
        drawbridgeSubstrate: (f) => key('drawbridgeSubstrate', f & 28) }],
    // altarmask: AM_MASK alignment via Amask2align(), AM_SHRINE, AM_SANCTUM.
    [(t) => t === ALTAR, 31, {
        altarAlignment: (f) => key('alignment', (f & 7) === 0 ? -128 : (f & 7) === 4 ? 1 : (f & 7) - 2),
        altarShrine: bit(8), altarSanctum: bit(16) }],
    [(t) => t === STONE || t === IRONBARS, 24, WALL_BITS],
    // tree: T_LOOTED, TREE_SWARM, and the wall_info bits.
    [(t) => t === TREE, 27, { treeLooted: bit(1), treeSwarmReleased: bit(2), ...WALL_BITS }],
    // sink: S_LPUDDING, S_LDWASHER, S_LRING.
    [(t) => t === SINK, 7, { sinkLootedPudding: bit(1), sinkLootedDishwasher: bit(2),
        sinkLootedRing: bit(4) }],
    // fountain: F_LOOTED, F_WARNED.
    [(t) => t === FOUNTAIN, 3, { fountainLooted: bit(1), fountainWarned: bit(2) }],
    // ladder: LA_UP, LA_DOWN.
    [(t) => t === LADDER, 3, { ladderDirection: (f) => key('ladderDirection', f & 3) }],
    // ice: ICED_POOL, ICED_MOAT.
    [(t) => t === ICE, 24, { iceOrigin: (f) => key('iceOrigin', f & 24) }],
    [(t) => t === THRONE, 1, { throneLooted: bit(1) }], // T_LOOTED
    [(t) => t === GRAVE, 1, { graveEmpty: bit(1) }],    // emptygrave
];

// The named fields of (typ, flags), plus the residue; neutral fields omitted.
export function terrainFlagState(typ, flags = 0) {
    const out = { terrain: KEYS.terrain[typ] };
    const arm = FLAG_ARMS.find(([test]) => test(typ));
    for (const [name, read] of Object.entries(arm?.[2] ?? {})) out[name] = read(flags);
    out.terrainTransitionResidue = flags & ~(arm?.[1] ?? 0) & 31;
    return out;
}

// ── RememberedGlyph (FIELDS 5.1, 8.2) and DrawnGlyph (FIELDS 14) ──
//
// Decodes a display.h glyph number by its glyph_offsets range, the way
// display.h's glyph_is_*() and glyph_to_*() macros do.
const WALL_SETS = ['main', 'Mines', 'Gehennom', 'Fort Ludios', 'Sokoban'];
const ALTARS = ['unaligned', 'chaotic', 'neutral', 'lawful', null]; // enum altar_types; altar_other is the Sanctum
const mon = (s, female, presentation) => ({ kind: 'monster', species: species(s),
    gender: female ? 'female' : 'male', presentation });
const terrain = (symbol, more = {}) => ({ kind: 'terrain', symbol: KEYS.mapSymbol[symbol], ...more });
function objectGlyph(otyp, pileTop) {
    const name = KEYS.object[otyp];
    // display.h glyph_is_normal_generic_obj(): otyp 1..FIRST_OBJECT-2 are the
    // class-only generic objects; appearance-only slots name an appearance.
    const detail = otyp > 0 && otyp < 17 ? { kind: 'object class', objectClass: KEYS.objectClass[otyp] }
        : / appearance: /.test(name) ? { kind: 'appearance', appearance: name }
            : { kind: 'object', object: name };
    return { kind: 'object', detail, pileTop };
}
const body = (s, pileTop) => ({ kind: 'object', detail: { kind: 'corpse', species: species(s) }, pileTop });
const statue = (s, female, pileTop) => ({ kind: 'object', pileTop,
    detail: { kind: 'statue', species: species(s), gender: female ? 'female' : 'male' } });

// [first glyph of range, decoder of the offset into the range], highest first.
const GLYPH_RANGES = [
    [G.GLYPH_NOTHING_OFF, () => ({ kind: 'nothing' })],
    [G.GLYPH_UNEXPLORED_OFF, () => ({ kind: 'unexplored' })],
    [G.GLYPH_STATUE_FEM_PILETOP_OFF, (i) => statue(i, true, true)],
    [G.GLYPH_STATUE_MALE_PILETOP_OFF, (i) => statue(i, false, true)],
    [G.GLYPH_BODY_PILETOP_OFF, (i) => body(i, true)],
    [G.GLYPH_OBJ_PILETOP_OFF, (i) => objectGlyph(i, true)],
    [G.GLYPH_STATUE_FEM_OFF, (i) => statue(i, true, false)],
    [G.GLYPH_STATUE_MALE_OFF, (i) => statue(i, false, false)],
    [G.GLYPH_WARNING_OFF, (i) => ({ kind: 'warning', level: i })],
    [G.GLYPH_EXPLODE_OFF, (i) => terrain(S_expl_tl + (i % 9))],
    [G.GLYPH_SWALLOW_OFF, (i) => ({ kind: 'swallow', species: species(i >> 3),
        symbol: KEYS.mapSymbol[S_sw_tl + (i & 7)] })],
    [G.GLYPH_CMAP_C_OFF, (i) => terrain(S_digbeam + i)],
    [G.GLYPH_ZAP_OFF, (i) => terrain(S_vbeam + (i & 3))],
    // CMAP_B: S_grave onwards; the trap symbols are trap glyphs.
    [G.GLYPH_CMAP_B_OFF, (i) => (S_grave + i >= S_arrow_trap
        ? { kind: 'trap', trap: KEYS.trap[S_grave + i - S_arrow_trap + 1] } : terrain(S_grave + i))],
    [G.GLYPH_ALTAR_OFF, (i) => terrain(S_altar, { altarAlignment: ALTARS[i] })],
    [G.GLYPH_CMAP_A_OFF, (i) => terrain(S_ndoor + i)],
    ...[G.GLYPH_CMAP_SOKO_OFF, G.GLYPH_CMAP_KNOX_OFF, G.GLYPH_CMAP_GEH_OFF,
        G.GLYPH_CMAP_MINES_OFF, G.GLYPH_CMAP_MAIN_OFF].map((off, n) =>
        [off, (i) => terrain(S_vwall + i, { wallSet: WALL_SETS[4 - n] })]),
    [G.GLYPH_CMAP_STONE_OFF, () => terrain(0)],
    [G.GLYPH_OBJ_OFF, (i) => objectGlyph(i, false)],
    [G.GLYPH_RIDDEN_FEM_OFF, (i) => mon(i, true, 'ridden')],
    [G.GLYPH_RIDDEN_MALE_OFF, (i) => mon(i, false, 'ridden')],
    [G.GLYPH_BODY_OFF, (i) => body(i, false)],
    [G.GLYPH_DETECT_FEM_OFF, (i) => mon(i, true, 'detected')],
    [G.GLYPH_DETECT_MALE_OFF, (i) => mon(i, false, 'detected')],
    [G.GLYPH_INVIS_OFF, () => ({ kind: 'invisible monster' })],
    [G.GLYPH_PET_FEM_OFF, (i) => mon(i, true, 'pet')],
    [G.GLYPH_PET_MALE_OFF, (i) => mon(i, false, 'pet')],
    [G.GLYPH_MON_FEM_OFF, (i) => mon(i, true, 'normal')],
    [G.GLYPH_MON_MALE_OFF, (i) => mon(i, false, 'normal')],
];

// Any glyph, swallow-box squares included (a DrawnGlyph).
export function drawnGlyph(glyph) {
    const [start, decode] = GLYPH_RANGES.find(([off]) => glyph >= off);
    return decode(glyph - start);
}

// C's NO_GLYPH (-1) is "unexplored" (FIELDS 5.1 PunishmentState).
function rememberedGlyph(glyph) {
    return glyph < 0 || glyph >= G.MAX_GLYPH ? { kind: 'unexplored' } : drawnGlyph(glyph);
}

// ── Map (FIELDS 8.2) ──
//
// One column per field, row-major by y then x. A column whose every cell is
// its schema default is left out (FIELDS 8.2: absent is the constant
// column). rm members: typ, flags, horizontal, lit, waslit, seenv, roomno,
// edge, candig (arboreal_sdoor on a secret door); the remembered glyph is
// rm.glyph (loc.remembered_glyph.glyph) and the last-seen terrain is
// svl.lastseentyp[x][y] (lev.lastseentyp).
const ORIENTED = (t) => isWall(t) || t === DOOR || t === SDOOR || t === IRONBARS
    || t === DRAWBRIDGE_UP || t === DRAWBRIDGE_DOWN;
// MapColumns in schema order; nullable columns default to null, the rest
// to false unless listed.
const COLUMNS = ['terrain', 'orientation', 'wallMode', 'wallNonDiggable', 'wallNonPassable',
    'doorState', 'doorTrapped', 'terrainTransitionResidue', 'drawbridgeDirection',
    'drawbridgeSubstrate', 'sinkLootedPudding', 'sinkLootedDishwasher', 'sinkLootedRing',
    'treeLooted', 'treeSwarmReleased', 'throneLooted', 'fountainLooted', 'fountainWarned',
    'fountainBlessed', 'ladderDirection', 'iceOrigin', 'graveEmpty', 'graveDisturbed',
    'altarAlignment', 'altarShrine', 'altarSanctum', 'digDownAllowed', 'arborealSecretDoor',
    'lit', 'wasLit', 'seenDirections', 'roomMembershipSearch', 'room', 'roomEdge'];
const NULLABLE = new Set(['orientation', 'wallMode', 'doorState', 'drawbridgeDirection',
    'drawbridgeSubstrate', 'ladderDirection', 'iceOrigin', 'altarAlignment',
    'roomMembershipSearch', 'room']);
// The value a FIELDS 8.2 map column takes when it is left out; the importer
// fills absent columns with it.
const columnDefault = (name) => (name === 'terrain' ? 'stone'
    : name === 'terrainTransitionResidue' || name === 'seenDirections' ? 0
        : NULLABLE.has(name) ? null : false);

function MapRecord(lev) {
    const columns = Object.fromEntries(COLUMNS.map((name) => [name, []]));
    const memory = { rememberedGlyph: [], lastSeenTerrain: [] };
    for (let y = 0; y < 21; y++) {
        for (let x = 0; x < 80; x++) {
            const loc = lev.level.locations[x][y];
            const cell = terrainFlagState(loc.typ, loc.flags);
            const h = Boolean(loc.horizontal);
            // rm.horizontal: orientation, or blessedftn / disturbed on a
            // fountain / grave.
            cell.orientation = ORIENTED(loc.typ) ? (h ? 'horizontal' : 'vertical')
                : loc.typ === FOUNTAIN || loc.typ === GRAVE || !h ? null : 'horizontal';
            cell.fountainBlessed = loc.typ === FOUNTAIN && h;
            cell.graveDisturbed = loc.typ === GRAVE && h;
            cell.digDownAllowed = loc.typ !== SDOOR && Boolean(loc.candig);
            cell.arborealSecretDoor = loc.typ === SDOOR && Boolean(loc.candig);
            cell.lit = Boolean(loc.lit);
            cell.wasLit = Boolean(loc.waslit);
            cell.seenDirections = loc.seenv ?? 0;
            // rm.roomno: NO_ROOM 0, SHARED 1, SHARED_PLUS 2, else ROOMOFFSET + index.
            const roomno = loc.roomno ?? 0;
            cell.roomMembershipSearch = key('roomMembershipSearch', roomno);
            cell.room = roomno >= ROOMOFFSET ? `room:${roomno - ROOMOFFSET}` : null;
            cell.roomEdge = Boolean(loc.edge);
            for (const name of COLUMNS) columns[name].push(cell[name] ?? columnDefault(name));
            memory.rememberedGlyph.push(rememberedGlyph(loc.remembered_glyph?.glyph ?? G.GLYPH_UNEXPLORED_OFF));
            memory.lastSeenTerrain.push(KEYS.terrain[lev.lastseentyp?.[x]?.[y] ?? 0]);
        }
    }
    for (const name of COLUMNS)
        if (columns[name].every((v) => v === columnDefault(name))) delete columns[name];
    if (memory.lastSeenTerrain.every((t) => t === 'stone')) delete memory.lastSeenTerrain;
    if (memory.rememberedGlyph.every((g) => g.kind === 'unexplored')) delete memory.rememberedGlyph;
    return { width: 80, height: 21, cellOrder: 'row-major-yx', columns, memory };
}

// ── Level flags (FIELDS 8.1): [wire, C svl.level.flags member] ──
const LEVEL_FLAGS = [
    ['hasShop', 'has_shop'], ['hasVault', 'has_vault'], ['hasZoo', 'has_zoo'],
    ['hasCourt', 'has_court'], ['hasMorgue', 'has_morgue'], ['hasBeehive', 'has_beehive'],
    ['hasBarracks', 'has_barracks'], ['hasTemple', 'has_temple'], ['hasSwamp', 'has_swamp'],
    ['noTeleport', 'noteleport'], ['hardFloor', 'hardfloor'], ['noMagicMapping', 'nommap'],
    ['heroMemory', 'hero_memory'], ['shortSightedMonsters', 'shortsighted'],
    ['graveyard', 'graveyard'], ['sokobanRules', 'sokoban_rules'], ['maze', 'is_maze_lev'],
    ['cavernous', 'is_cavernous_lev'], ['arboreal', 'arboreal'], ['hasTown', 'has_town'],
    ['wizardBones', 'wizard_bones'], ['corridorMaze', 'corrmaze'],
    ['randomMonsterGeneration', 'rndmongen'], ['deathDrops', 'deathdrops'],
    ['noAutoSearch', 'noautosearch'], ['fumaroles', 'fumaroles'], ['stormy', 'stormy'],
];

function LevelFlags(lev) {
    const f = lev.level.flags;
    const out = { fountainCount: f.nfountains, sinkCount: f.nsinks, temperature: f.temperature,
        // stasis_until is absolute here and relative to omoves in a saved
        // level (js/save.js save_adjust_levelflags()).
        stasisUntilMove: int64((f.stasis_until ?? 0) + (lev.current ? 0 : lev.omoves)) };
    for (const [wire, c] of LEVEL_FLAGS) out[wire] = Boolean(f[c]);
    return out;
}

// svu.updest / svd.dndest: lx..hy the arrival area, nlx..nhy its exclusion.
const arrival = (d = {}) => ({ area: rect(d.lx, d.ly, d.hx, d.hy),
    exclusionArea: rect(d.nlx, d.nly, d.nhx, d.nhy) });

// ── Rooms (FIELDS 8.3) ──
//
// svr.rooms[0..nroom) then gs.subrooms[] in slot order; room:<n> is the
// rooms[] slot, a subroom's from MAXNROFROOMS + 1, which the port keeps in
// roomnoidx (js/dungeon.js ROOM_INDEX()). Every level's subrooms are
// gathered from its rooms' sbrooms: a saved level keeps no subroom array.
function roomList(lev) {
    const main = lev.level.rooms.slice(0, lev.level.nroom);
    // A subroom can hold subrooms of its own, so gather them all.
    const nested = (r) => (r.sbrooms ?? []).slice(0, r.nsubrooms).flatMap((sub) => [sub, ...nested(sub)]);
    const subs = main.flatMap(nested).sort((a, b) => ROOM_INDEX(a) - ROOM_INDEX(b));
    return [...main.map((r, i) => [`room:${i}`, r]),
        ...subs.map((r) => [`room:${ROOM_INDEX(r)}`, r])];
}

function RoomRecord(w, id, r, ids) {
    return {
        id,
        bounds: rect(r.lx, r.ly, r.hx, r.hy),
        type: KEYS.roomType[r.rtype],            // rtype
        originalType: KEYS.roomType[r.orig_rtype], // orig_rtype
        lit: Boolean(r.rlit),
        needsFilling: Boolean(r.needfill),       // needfill: FILL_NONE 0, FILL_NORMAL 1
        ...(r.needfill === 2 ? { fillingMode: 'level flags only' } : {}), // FILL_LVFLAGS
        needsJoining: Boolean(r.needjoining),
        firstDoorIndex: r.fdoor,
        doorCount: r.doorct,
        irregular: Boolean(r.irregular),
        // C's roomnoidx: the slot add_room() gave the room, left stale by
        // sort_rooms() (js/mklev.js add_room() created_roomnoidx); a
        // subroom's never moves.
        roomNumberIndex: r.created_roomnoidx ?? ROOM_INDEX(r),
        subrooms: (r.sbrooms ?? []).slice(0, r.nsubrooms).map((s) => ids.get(s)),
        resident: w.monsterRef(r.resident ?? null),
    };
}

// ── Level entities (FIELDS 9.1 Trap, 9.2 Engraving, 9.3 Stairway, 9.7
// Region, 9.10 WaterLevelState; LongWorm (9.6) is in LevelDocument()) ──

const ENGRAVING_TYPES = [null, 'dust', 'engraving', 'burn', 'mark', 'blood', 'headstone'];

function EngravingRecord(e, current) {
    // engr_txt[actual_text, remembered_text, pristine_text]; wipe_engr_at()
    // skips leading spaces of the actual text, kept as actual_text_offset.
    // A level the hero has left is C's level file: savelev()'s
    // save_engravings() moved each pointer back to the start of its buffer,
    // spaces included. The port keeps that level in memory unchanged, so
    // the spaces are put back here (and stripped again on import).
    let [actual, remembered, pristine] = e.engr_txt;
    if (!current) {
        actual = ' '.repeat(e.actual_text_offset ?? 0) + (actual ?? '');
        remembered = ' '.repeat(e.remembered_text_offset ?? 0) + (remembered ?? '');
        e = { ...e, actual_text_offset: 0 };
    }
    const out = { id: `engraving:${e.engr_x}:${e.engr_y}`, position: [e.engr_x, e.engr_y],
        type: ENGRAVING_TYPES[e.engr_type], completionMove: int64(e.engr_time),
        actualText: actual ?? '', rememberedText: remembered ?? '', pristineText: pristine ?? '',
        guardsObjects: Boolean(e.guardobjects), wipeproof: Boolean(e.nowipeout),
        read: Boolean(e.eread), revealed: Boolean(e.erevealed), extensions: {} };
    if (e.actual_text_offset) out.recoverableText = ' '.repeat(e.actual_text_offset) + out.actualText;
    return out;
}

const TRAP_DESTINATIONS = new Set(['level teleporter', 'magic portal', 'trap door', 'hole']);

function TrapRecord(state, t) {
    const type = KEYS.trap[t.ttyp];
    const out = { id: `trap:${t.tx}:${t.ty}`, position: [t.tx, t.ty], type,
        destinationLevel: TRAP_DESTINATIONS.has(type) ? levelId(state, t.dst) : null,
        seen: Boolean(t.tseen), triggeredOnce: Boolean(t.once), madeByHero: Boolean(t.madeby_u),
        extensions: {} };
    // The launch / vlaunchinfo union, by type; teledest aliases launch.
    if (type === 'teleportation trap' && t.launch?.x >= 0) out.destinationPosition = xy(t.launch);
    if (type === 'rolling boulder trap') {
        out.launchPosition = xy(t.launch);
        out.secondaryLaunchPosition = xy(t.launch2);
    }
    if (type === 'pit' || type === 'spiked pit') out.adjacentPitMask = t.conjoined ?? 0;
    if (type === 'squeaky board') out.noteIndex = t.tnote ?? 0;
    return out;
}

// gs.stairs: sx, sy, up, isladder, tolev, u_traversed.
const StairwayRecord = (state, s) => ({ id: `stair:${s.sx}:${s.sy}`, position: [s.sx, s.sy],
    up: Boolean(s.up), ladder: Boolean(s.isladder), destinationLevel: levelId(state, s.tolev),
    traversedByHero: Boolean(s.u_traversed), extensions: {} });

// NhRegion: rects, ttl (-1 forever), attach_2_u / attach_2_m, enter_msg,
// leave_msg, hero_inside, heros_fault, monsters (m_ids), max_monst,
// visible, arg (gas damage). expirationMove is the level's last active move
// plus the stored ttl (FIELDS 9.7).
function RegionRecord(w, lev, r, n, byId) {
    const damage = r.arg ?? 0;
    return {
        id: `region:${n}`, kind: 'gas cloud',
        rectangles: r.rects.map((q) => rect(q.lx, q.ly, q.hx, q.hy)),
        attachment: r.attach_2_u ? { kind: 'hero' }
            : r.attach_2_m ? { kind: 'monster', monster: w.monsterRef(byId.get(r.attach_2_m)) }
                : { kind: 'none' },
        enterMessage: r.enter_msg ?? null, leaveMessage: r.leave_msg ?? null,
        expirationMove: r.ttl === -1 ? null : int64(lev.omoves + r.ttl),
        heroInside: Boolean(r.hero_inside), blamedOnHero: Boolean(r.heros_fault),
        monstersInside: r.monsters.map((id) => `monster:${id}`),
        monsterRosterCapacity: lev.current ? r.max_monst : r.monsters.length,
        visible: Boolean(r.visible), displaySymbol: damage > 0 ? 'poison cloud' : 'cloud',
        damage, extensions: {},
    };
}

// WaterLevelState (FIELDS 9.10; LevelDocument.waterLevel, FIELDS 8.1) for
// the Planes of Water and Air:
// mkmaze.c bubbles (state.air_bubbles, or the saved level's waterlevel):
// x, y, dx, dy, mask { width, height, rows }. bounds are C's
// gbxmin..gbymax, which setup_waterlevel() sets on the 80x21 map to
// lowX 4, lowY 2, highX 77, highY 19 (js/mkmaze.js). heroSteeringBubble is
// non-null only on the current level when it is the Plane of Water.
function WaterLevelState(state, lev) {
    const saved = lev.current ? (state.air_bubbles?.length
        ? { bounds: state.waterlevel_bounds ?? { xmin: 4, ymin: 2, xmax: 77, ymax: 19 },
            bubbles: state.air_bubbles } : null) : lev.waterlevel;
    if (!saved) return null;
    const water = state.water_level && ledger_no(state.water_level, state) === lev.ledger;
    const ids = saved.bubbles.map((_, i) => `bubble:${i + 1}`);
    const steering = lev.current && water ? saved.bubbles.indexOf(state.hero_bubble) : -1;
    const { xmin, ymin, xmax, ymax } = saved.bounds;
    return {
        kind: water ? 'water bubbles' : 'air clouds',
        bounds: rect(xmin, ymin, xmax, ymax),
        bubbles: Object.fromEntries(saved.bubbles.map((b, i) => [ids[i], {
            id: ids[i], origin: [b.x, b.y], velocity: { dx: b.dx, dy: b.dy },
            width: b.mask.width, height: b.mask.height, rows: [...b.mask.rows], extensions: {} }])),
        order: ids,
        heroSteeringBubble: steering >= 0 ? ids[steering] : null,
    };
}

const EXCLUSION_TYPES = ['down stair', 'up stair', 'portal', 'branch', 'teleport',
    'up teleport', 'down teleport', 'monster generation']; // LR_DOWNSTAIR..LR_MONGEN

const byKey = (records) => Object.fromEntries(records.map((r) => [r.id, r]));

// ── LevelDocument (FIELDS 8.1) ──
function LevelDocument(w, lev) {
    const { state } = w;
    w.part = lev.id;
    const level = lev.level;
    const dlev = lev.current ? state.u.uz
        : { dnum: ledger_to_dnum(lev.ledger, state), dlevel: ledger_to_dlev(lev.ledger, state) };
    const monsters = w.monsters.get(lev.id) ?? [];
    const byId = new Map(monsters.map((m) => [m.m_id, m]));
    const rooms = roomList(lev);
    const roomIds = new Map(rooms.map(([id, r]) => [r, id]));
    const traps = level.traps ?? [];
    const engravings = chain(lev.head_engr, 'nxt_engr').map((e) => EngravingRecord(e, lev.current));
    const stairs = chain(lev.stairs, 'next').map((s) => StairwayRecord(state, s));
    const regions = (level.regions ?? []).map((r, i) => RegionRecord(w, lev, r, i + 1, byId));
    // light_base entries whose target this level owns, in chain order.
    const lights = lev.lights.filter((ls) => w.owner.get(ls.id) === lev.id)
        .map((ls) => LightSourceRecord(w, ls));
    // LongWorm (FIELDS 9.6): worm.c wtails..wheads per wormno
    // (level.worms[n].segments) and wgrowtime.
    const worms = [];
    (level.worms ?? []).forEach((worm, n) => {
        const m = worm && monsters.find((x) => x.wormno === n);
        if (m) worms.push({ id: `worm:${n}`, monster: w.monsterRef(m),
            segments: worm.segments.map(xy), nextGrowthMove: int64(worm.growtime) });
    });
    const piles = [];
    for (let y = 0; y < 21; y++) {
        for (let x = 0; x < 80; x++) {
            const top = level.objects?.[x]?.[y];
            if (top) piles.push({ at: [x, y], objects: chain(top, 'nexthere').map((o) => `object:${o.o_id}`) });
        }
    }
    const track = lev.track ?? { utcnt: 0, utpnt: 0, utrack: [] };
    const exclusions = lev.current ? chain(lev.exclusion_zones, 'next') : lev.exclusion_zones ?? [];
    const doc = {
        format: 'nethack-livesnap-level-1', schemaVersion: 1,
        ruleset: { name: 'NetHack', version: '5.0.0', variant: 'upstream' },
        partId: lev.id, levelId: lev.id,
        identity: LevelAddress(state, dlev),
        lastActiveMove: int64(lev.omoves),
        // gm.max_regions on the current level, else the live count.
        regionAllocationCapacity: lev.current ? level.max_regions ?? 0 : (level.regions ?? []).length,
        flags: LevelFlags(lev),
        arrival: { upDestination: arrival(lev.updest), downDestination: arrival(lev.dndest) },
        map: MapRecord(lev),
        // A level the hero left has no gd.doorindex of its own: C's level
        // file holds none, and restore.c getlev() derives it from the last
        // room (fdoor + doorct), as js/mkroom.js rest_rooms() does on return.
        doors: level.doors.slice(0, lev.current ? level.doorindex : level.nroom
            ? rooms[level.nroom - 1][1].fdoor + rooms[level.nroom - 1][1].doorct : 0).map(xy),
        rooms: Object.fromEntries(rooms.map(([id, r]) => [id, RoomRecord(w, id, r, roomIds)])),
        roomOrder: rooms.map(([id]) => id),
        entities: {
            monsters: byKey(monsters.map((m) => MonsterRecord(w, m))),
            objects: byKey((w.objects.get(lev.id) ?? []).map((o) => ObjectRecord(w, o))),
            traps: byKey(traps.map((t) => TrapRecord(state, t))),
            engravings: byKey(engravings),
            stairs: byKey(stairs),
            regions: byKey(regions),
            lightSources: byKey(lights),
            worms: byKey(worms),
            // level.bonesinfo chain: who, how, when, frpx/frpy, bonesknown.
            cemetery: chain(level.bonesinfo, 'next').map(CemeteryEntry),
            // level.damagelist chain: when, cost, place, typ + flags.
            shopDamage: chain(level.damagelist, 'next').map((d) => ({ createdMove: int64(d.when),
                repairCost: int64(d.cost), position: xy(d.place),
                originalTerrain: terrainFlagState(d.typ, d.flags) })),
        },
        ordering: {
            monsters: monsters.map(monsterId),
            floorObjects: chain(level.objlist, 'nobj').map((o) => `object:${o.o_id}`),
            buriedObjects: chain(level.buriedobjlist, 'nobj').map((o) => `object:${o.o_id}`),
            piles,
            traps: traps.map((t) => `trap:${t.tx}:${t.ty}`),
            engravings: engravings.map((e) => e.id),
            stairs: stairs.map((s) => s.id),
            regions: regions.map((r) => r.id),
            lightSources: lights.map((l) => l.id),
            worms: worms.map((x) => x.id),
        },
        // sve.exclusion_zones: zonetype, lx..hy.
        exclusions: exclusions.map((z) => ({ type: EXCLUSION_TYPES[z.zonetype],
            rectangle: rect(z.lx, z.ly, z.hx, z.hy) })),
        // track.c utrack[UTSZ], utcnt, utpnt.
        heroTrack: { capacity: 100, count: track.utcnt, nextIndex: track.utpnt,
            slots: Array.from({ length: 100 }, (_, i) => (track.utrack[i] ? xy(track.utrack[i]) : [0, 0])) },
        waterLevel: WaterLevelState(state, lev),
        specialState: { kind: 'none', data: {} },
        extensions: mapDescriptions(level),
    };
    return doc;
}

// ai.mazesofmenace.phase2.map-descriptions.v1 (FIELDS 4.1.1): the farlook
// texts a module gave squares, which js/extension_api.js keeps on the level
// as level.mapDescriptions { "x,y": { text, glyph?, color? } }; sorted by
// y, then x, and left out when the level has none. FIELDS 4.1.1's `color` is
// "a color name of the game's color options", so an alias the module gave
// ("purple", "grey") is written as coloratt.c clr2colorname() names its
// color number: the canonical name ("magenta", "gray").
function mapDescriptions(level) {
    const entries = Object.entries(level.mapDescriptions ?? {}).map(([at, d]) =>
        ({ position: at.split(',').map(Number), ...d,
            ...(d.color != null && { color: clr2colorname(match_str2clr(d.color, true)) }) }));
    if (!entries.length) return {};
    entries.sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
    return { 'ai.mazesofmenace.phase2.map-descriptions.v1': { descriptions: entries } };
}

// ── PresentationDocument (FIELDS 14) ──

const ATTRS = { 0: 'none', 1: 'bold', 2: 'dim', 3: 'italic', 4: 'underline', 5: 'blink', 7: 'inverse' };
const MENU_COLORS = ['black', 'red', 'green', 'brown', 'blue', 'magenta', 'cyan', 'gray',
    'no color', 'orange', 'light green', 'yellow', 'light blue', 'light magenta', 'light cyan', 'white'];
const COORDS = { n: 'none', m: 'map', c: 'compass', f: 'full compass', s: 'screen' };
const PERMINV = { 0: 'none', 1: 'all except gold', 2: 'full including gold',
    5: 'all except gold with unused letters', 6: 'full including gold with unused letters', 8: 'items in use' };
const MENU_OBJSYMS = ['none', 'headers', 'entries', 'headers and entries',
    'entries without headers', 'headers or entries'];
// Status-condition keys in condition-table order (iflags.status_conditions).
const CONDITIONS = ['barehanded', 'blind', 'busy', 'conf', 'deaf', 'iron', 'fly', 'foodPois',
    'glowhands', 'grab', 'hallucinat', 'held', 'ice', 'lava', 'levitate', 'paralyzed', 'ride',
    'sleep', 'slime', 'slip', 'stone', 'strngl', 'stun', 'submerged', 'termIll', 'tethered',
    'trap', 'unconscious', 'woundedlegs', 'holding'];

function PresentationDocument(w) {
    const { state } = w;
    const i = state.iflags;
    const display = state.nhDisplay;
    // Message window (wins[WIN_MESSAGE]): rows 0..cury while ttyDisplay->toplin
    // is not TOPLINE_EMPTY; gt.toplines (state._ttyToplines) is staged.
    const toplin = display?.toplin ?? TOPLINE_EMPTY;
    const cury = state.wintty?.wins?.[state.wintty.messageWindow]?.cury ?? 0;
    const rows = (display?.grid ?? []).slice(0, cury + 1)
        .map((row) => row.map((c) => c.ch || ' ').join('').replace(/ +$/, ''));
    const shown = toplin !== TOPLINE_EMPTY ? rows.join('\n') : '';
    const staged = state._ttyToplines ?? '';
    // gg.gbuf[y][x].glyphinfo.glyph (nul_gbuf when null: unexplored) where
    // it differs from rm.glyph, columns 1..79.
    const drawn = [];
    for (let y = 0; y < 21; y++) {
        for (let x = 1; x < 80; x++) {
            const g = state.gg.gbuf[y][x].glyphinfo?.glyph ?? G.GLYPH_UNEXPLORED_OFF;
            const r = state.level.locations[x][y].remembered_glyph?.glyph ?? G.GLYPH_UNEXPLORED_OFF;
            if (g !== r) drawn.push({ x, y, glyph: drawnGlyph(g) });
        }
    }
    const symset = state.gs?.symset ?? [];
    const headings = i.menu_headings ?? { color: 8, attr: 7 };
    return {
        format: 'nethack-livesnap-presentation-1', schemaVersion: 1, partId: 'presentation',
        terminal: { columns: display?.cols ?? 80, rows: display?.rows ?? 24 },
        messageWindow: {
            currentMessages: shown ? [shown] : [],
            requiresAcknowledgement: Boolean(shown) && toplin === TOPLINE_NEED_MORE,
            stagedMessages: staged ? [staged] : [],
        },
        mapWindow: {
            highlightPets: Boolean(i.wc_hilite_pet),
            highlightObjectPiles: Boolean(i.hilite_pile),
            useLocationMenus: Boolean(i.getloc_usemenu),
            coordinateDisplay: COORDS[i.getpos_coords] ?? 'none',
            locationFilter: ['none', 'view', 'area'][i.getloc_filter] ?? 'none',
            skipSimilarTerrain: Boolean(i.getloc_moveskip),
            petHighlightAttribute: ATTRS[i.wc2_petattr] ?? 'inverse',
        },
        // Symbol and custom-glyph overrides are left at their defaults: the
        // options menu cannot change them, and an import reads them again
        // from the record's own rc file (SYMBOLS). Status highlights and
        // menu colours, which the menu can add and remove, are written.
        displayOptions: {
            useColor: Boolean(i.wc_color), useInverse: Boolean(i.wc_inverse),
            customColors: Boolean(i.customcolors), customSymbols: Boolean(i.customsymbols),
            primarySymbolSet: symset[0]?.name ?? null, rogueSymbolSet: symset[1]?.name ?? null,
            boulderCodePoint: i.bouldersym || 96,
            hitPointBar: Boolean(i.wc2_hitpointbar),
            statusLines: i.wc2_statuslines === 3 ? 'three' : 'two',
            statusHighlightTurns: i.hilite_delta ?? 0,
            statusConditions: CONDITIONS.filter((c) => i.status_conditions?.[lcase(c)]),
            // botl.c cond_menu() sorts by gc.condmenu_sortorder (FIELDS 14).
            statusConditionSort: state.gc?.condmenu_sortorder ? 'ranking' : 'alphabetical',
            persistentInventory: Boolean(i.perm_invent),
            persistentInventoryMode: PERMINV[i.perminv_mode] ?? 'none',
            menuHeadingColor: MENU_COLORS[headings.color] ?? 'no color',
            menuHeadingAttribute: ATTRS[headings.attr] ?? 'inverse',
            menuObjectSymbols: MENU_OBJSYMS[i.menuobjsyms] ?? 'entries without headers',
            menuOverlay: menuOverlay(state),
            useMenuColor: Boolean(i.use_menu_color),
            topScoresWindow: Boolean(i.toptenwin),
            statusHighlightRules: statusHighlightRules(state),
            menuColorRules: menuColorRules(state),
        },
        drawnGlyphs: drawn,
        // The status line's time (status_vals[BL_TIME], state._statusTimeShown)
        // when the `time` option shows one other than svm.moves.
        statusTimeShown: state.flags.time && state._statusTimeShown != null
            && Number(state._statusTimeShown) !== state.moves ? int64(state._statusTimeShown) : null,
        extensions: { ...wizardOptions(w), ...statusHighlights(state), ...sharedTimerIds(w), ...mongenOrder(w), ...emptyShops(w), ...statusGold(state), ...statusForm(state), ...statusUpdateAll(state), ...statusData(state), ...visionIndex(state), ...pitView(state), ...terrainStatus(state), ...regionStamps(state), ...jingleBytes(state), ...levelRegions(state), ...freeRects(state), ...desCoder(state), ...roomJoins(state), ...clickPosition(state),
            ...display?.grid ? { [TTY_SCREEN]: ttyScreen(display, state) } : {} },
    };
}

// A presentation extension of this port's own: the status-highlight state
// botl.c keeps from one bot() to the next, which FIELDS 14 leaves out (it has
// the rules and statusHighlightTurns only). Without it a field still
// highlighted for a change comes back plain after a reload, and the
// up/down comparisons that follow differ. Both banks of gb.blstats[2][] are
// written, each an array indexed by field (BL_*):
// - `rules`: .hilite_rule (gb.status_hilite_rule), as the rule's position
//   among its field's rules, which is its place in C's .thresholds list;
// - STATUS_BANKS: .time (gb.status_hilite_times), .chg
//   (gb.status_hilite_chg_banks), .percent_value (gb.status_percent_value),
//   and .a and .val as the port splits them (gb.status_hilite_value,
//   _compare_value, _percent, _text);
// - `index`: gn.now_or_before_idx, the bank the last bot() filled;
// - `moves`: gb.bl_hilite_moves, the turn status_eval_next_unhilite() last ran;
// - `titleBar`: whether the BL_TITLE or the BL_HP update last set
//   tty_status[NOW][BL_TITLE]'s colour, which the hitpointbar is drawn in
//   (js/display.js game._statusTitleBarSource).
// The import restores them after its own status redraw
// (js/livesnap_import.js). Only a field rule, or 'hitpointbar', which makes
// eval_notify_windowport_field() compare BL_HP's percentage with the other
// bank's, lets this state change what is drawn; without either an import
// rebuilds what matters of it, unless the bank the last bot() filled holds
// a BL_TIME other than svm.moves (a time not yet shown, or moves gone back
// on leaving the tutorial): when the status line next shows the turn then
// depends on both banks (js/display.js _deliverStatusTime()). So the
// extension is written only while a field rule exists, 'hitpointbar' is on,
// or that bank's time is set and is not svm.moves (an import leaves it
// unset while its status line stays erased), and other records stay as
// they were.
export const STATUS_HIGHLIGHTS = 'io.github.vtjeng.teleport.status-highlights.v1';
export const STATUS_BANKS = ['status_hilite_times', 'status_hilite_chg_banks', 'status_percent_value',
    'status_hilite_value', 'status_hilite_compare_value', 'status_hilite_percent', 'status_hilite_text'];
function statusHighlights(state) {
    const { gb, iflags } = state;
    const rules = (iflags.status_hilites ?? []).filter((r) => r.field !== 'condition');
    const time = gb.status_hilite_value?.[gb.now_or_before_idx]?.[BL_TIME];
    const staleTime = state.flags.time && time && time !== state.moves;
    if (!rules.length && !iflags.wc2_hitpointbar && !staleTime) return {};
    return { [STATUS_HIGHLIGHTS]: { index: gb.now_or_before_idx, moves: gb.bl_hilite_moves,
        titleBar: state._statusTitleBarSource ?? null,
        rules: gb.status_hilite_rule.map((bank) => bank.map((r) => (r ? rules.filter((o) => o.field === r.field).indexOf(r) : null))),
        ...Object.fromEntries(STATUS_BANKS.map((name) => [name, gb[name]])) } };
}

// A presentation extension of this port's own: the terminal's cells as the
// exporting game shows them. The judge's reload check compares the screen an
// import returns with the screen the exporting game showed (FIELDS.md, "How
// reloads are scored"), and some of what tty shows is not game state that
// FIELDS 14 records: a status field still highlighted for a change, text C
// marked erased but left on screen, map row 20 drawn over the first of three
// status lines, a symbol the recorder's capture skipped (docs/testing.md,
// "Deliberate gaps"). The comparison drops parts.presentation, so the
// extension never decides an export's score; FIELDS 1 puts fields of our own
// only under `extensions`. A record from another writer has none, and its
// import draws the screen from the game state alone.
// Each row is a list of runs [cells, color, attr] of cells that share both:
// `cells` is a string of one code point per cell, or, for a cell holding
// some other string (a symbol with a variation selector, say), a one-element
// array, so that iterating `cells` yields one cell each time either way.
// `rawCursor` [row, col] is present while recorder patch 006's raw mode is on
// (js/tty_rawprint.js nomux_enter_raw_mode()): the mode is sticky once a
// startup message, such as a WIZKIT or options-file error, went out through
// tty_raw_print(), and the reported cursor is then its raw cursor for the
// rest of the game.
// `staleTopLine` is the text row 0 still shows while the message window is
// empty (ttyDisplay->toplin TOPLINE_EMPTY): tty_clear_nhwindow() erases row 0
// only when toplin is set, so the text stays until a message replaces it.
// `clip` [clipx, clipy, clipxmax, clipymax] is wintty.c's map clipping while
// it is on: a `statuslines` change made in play can turn it on (wintty.c
// tty_preference_update() newclipping()), which a restore, reading the rc
// file, does not.
// `getlocTravelMode` is iflags.getloc_travelmode, which cmd.c dotravel()
// leaves set when travel ends at once ("You are already here."), so that a
// later getpos() autodescribe adds " (no travel path)"; FIELDS has no field
// for it, and another writer's record is read from the message history
// (js/livesnap_import.js travelModeFromHistory()).
export const TTY_SCREEN = 'io.github.vtjeng.teleport.tty-screen.v1';
function ttyScreen(display, state) {
    const raw = display.nomuxRaw;
    const stale = display.toplin === TOPLINE_EMPTY && state._pending_message
        && display.grid[0].map((c) => c.ch).join('').trimEnd() === state._pending_message.trimEnd() && state._pending_message;
    const wt = state.wintty;
    return { ...raw?.active ? { rawCursor: [raw.row, raw.col] } : {}, ...stale ? { staleTopLine: stale } : {},
        ...wt?.clipping ? { clip: [wt.clipx, wt.clipy, wt.clipxmax, wt.clipymax] } : {},
        ...state.iflags.getloc_travelmode ? { getlocTravelMode: true } : {},
        rows: display.grid.map((row) => {
        const runs = [];
        for (const { ch, color, attr } of row) {
            const last = runs.at(-1);
            const single = [...ch].length === 1;
            if (single && typeof last?.[0] === 'string' && last[1] === color && last[2] === attr) last[0] += ch;
            else runs.push([single ? ch : [ch], color, attr]);
        }
        return runs;
    }) };
}

// FIELDS 14 statusHighlightRules: botl.c status_hilite_linestr_gather()'s
// rule strings, which are in the order FIELDS names (fields in status-field
// order, each field's rules in add order, then the condition rules grouped
// by colour and attributes), as the options menu lists them.
// The list is a scratch one that C frees after each use, as done() does.
function statusHighlightRules(state) {
    status_hilite_linestr_gather(state);
    const rules = state.gb.status_hilite_str.map((row) => row.str);
    status_hilite_linestr_done(state);
    return rules;
}

// FIELDS 14 menuColorRules, in declaration order: coloratt.c
// add_menu_coloring_parsed() prepends each rule to gm.menu_colorings.
function menuColorRules(state) {
    const rules = [];
    for (let rule = state.gm?.menu_colorings; rule; rule = rule.next) {
        rules.push({ pattern: rule.origstr,
            colorSpec: MENU_COLORS[rule.color] + (rule.attr ? `&${ATTRS[rule.attr]}` : '') });
    }
    return rules.reverse();
}

// ── Global part (FIELDS 4.1 GlobalDocument) ──

const RULESET = { name: 'NetHack', version: '5.0.0', variant: 'upstream' };

function GlobalDocument(w, launch, counters) {
    w.part = 'global';
    return {
        format: 'nethack-livesnap-global-1', schemaVersion: 1, ruleset: { ...RULESET },
        partId: 'global',
        identity: IdentityState(w, counters.gameId),
        time: TimeState(w, counters.turns),
        rng: { core: RngStream(w.state.coreCtx), display: RngStream(w.state.displayCtx),
            lua: seededStream(launch.seed) },
        player: PlayerIdentity(w, launch),
        gameplayFlags: GameplayFlags(w),
        hero: HeroRecord(w),
        dungeon: DungeonState(w),
        knowledge: KnowledgeState(w),
        progress: ProgressState(w),
        entities: GlobalEntities(w),
        ordering: GlobalOrdering(w),
        scheduler: Scheduler(w),
        commandContext: CommandContextState(w),
        history: HistoryState(w),
        staticOverlays: StaticOverlays(w),
        scriptState: ScriptState(w),
        tutorial: TutorialState(w),
        extensions: moduleExtensions(w),
    };
}

// The debug-mode options debug_hunger and debug_mongen (iflags, settable in
// play only in debug mode: optlist.h set_wiznofuz). FIELDS has no field for
// them, so our records carry them in the presentation part, which the
// semantic comparison leaves out (FIELDS, "Semantic comparison"), for our
// own import to set again: after the judge's reload check (FIELDS, "How
// reloads are scored") play goes on as the exporting game did, with hunger
// and monster generation still off when they were. A configuration file cannot set either, so an
// import starts with both off, and the extension is written only while
// either is on; other records stay ordinary.
export const WIZARD_OPTIONS = 'io.github.vtjeng.teleport.wizard-options.v1';
function wizardOptions(w) {
    const { debug_hunger: hunger, debug_mongen: mongen } = w.state.iflags;
    return hunger || mongen ? { [WIZARD_OPTIONS]: {
        debugHunger: Boolean(hunger), debugMonsterGeneration: Boolean(mongen) } } : {};
}

// A presentation extension of this port's own: the timers whose `tid` a
// later timer of the queue repeats. timeout.c restore_timers() keeps a bones
// level's tids, so two live timers can share one, and FIELDS 0 gives both
// the one id `timer:<tid>`: entities.timers then holds the queue's last
// timer of that id (Scheduler, GlobalEntities), and an import would build
// every earlier one from it, onto the wrong object. Keyed by the timer's
// position in scheduler.timerQueue, each value is that timer's own record.
// Written only while two timers share a tid; other records stay as they were.
export const SHARED_TIMER_IDS = 'io.github.vtjeng.teleport.shared-timer-ids.v1';
function sharedTimerIds(w) {
    const all = allTimers(w);
    const last = new Map(all.map(({ timer }, i) => [timer.tid, i]));
    const earlier = all.map((t, i) => [i, t]).filter(([i, { timer }]) => last.get(timer.tid) !== i);
    return earlier.length ? { [SHARED_TIMER_IDS]: Object.fromEntries(earlier.map(([i, { timer, level }]) =>
        [i, TimerRecord(w, timer, level)])) } : {};
}

// A presentation extension of this port's own: where makemon.c's
// mongen_order[] (state._mongen_order) puts the erinys. C sorts the table
// once per process, at the first mkclass(), by class and difficulty, and
// mon.c adj_erinys() raises the erinys's difficulty as alignment abuse grows,
// so a game that sorted before that keeps the erinys at its old place, which
// a restore, sorting afresh, would not. No other entry's difficulty or class
// changes in play, so the erinys's index is all that the order can differ
// by. Written while the table is sorted, which a fresh restore never is
// (FIELDS has no field for it); the import sorts it and moves the erinys
// back to this index (js/livesnap_import.js restoreMongenOrder()).
export const MONGEN_ORDER = 'io.github.vtjeng.teleport.mongen-order.v1';
function mongenOrder(w) {
    const order = w.state._mongen_order;
    return order ? { [MONGEN_ORDER]: { erinysIndex: order.indexOf(PM_ERINYS) } } : {};
}

// A presentation extension of this port's own: shk.c u_entered_shop()'s
// function-static empty_shops[] (state.shk_empty_shops), the room numbers
// of the shops last found without their keeper, whose "This shop seems to
// be untended." C does not repeat on entering them again. FIELDS has no
// field for it, and a restore starts it empty, as a new process does (shk.js
// shk_globals_init()); so it is written only while it holds a room.
export const EMPTY_SHOPS = 'io.github.vtjeng.teleport.empty-shops.v1';
function emptyShops(w) {
    const rooms = (w.state.shk_empty_shops ?? []).filter(Boolean);
    return rooms.length ? { [EMPTY_SHOPS]: rooms } : {};
}

// A presentation extension of this port's own: the status line's coin
// prefix. botl.c check_gold_symbol() sets iflags.invis_goldsym, which shows
// `$` for a coin symbol that is a space or a control character; do.c
// goto_level(), an OPTIONS S_ line and the options menu call it, a SYMBOLS
// line does not, so the flag is not a function of the symbol, and FIELDS has
// no field for it. `shown` is the prefix the tty was last sent
// (game._statusGoldShown, wintty.c's status_vals[BL_GOLD]), which a changed
// flag alone does not resend (js/display.js _deliverStatusGold()). A restore
// starts the flag clear and sends the current prefix, so this is written
// only while the flag is set or the shown prefix is another.
export const STATUS_GOLD = 'io.github.vtjeng.teleport.status-gold.v1';
function statusGold(state) {
    const shown = state._statusGoldShown ?? null;
    return state.iflags.invis_goldsym || (shown !== null && shown !== _currentStatusGoldSymbol())
        ? { [STATUS_GOLD]: { invisible: Boolean(state.iflags.invis_goldsym), shown } } : {};
}

// A presentation extension of this port's own: the status fields botl.c
// status_initialize() last enabled for the hero's form, and the HD value the
// tty keeps. status_initialize() enables BL_HD, and disables BL_XP and
// BL_EXP, by Upolyd as it is when it runs, and leaving the tutorial returns
// the hero to his own form without running it, so the fields stay as they
// were. botl.c sends BL_HD only while Upolyd, so a field left enabled keeps
// showing the last form's level (game._statusHDShown, wintty.c's
// status_vals[BL_HD]; js/display.js _deliverStatusHD()). A restore assesses
// the fields for the current form and sends BL_HD only while Upolyd, so this
// is written only when either differs: `polymorphed` is whether BL_HD is
// enabled, and `hd` the kept value or null.
export const STATUS_FORM = 'io.github.vtjeng.teleport.status-form.v1';
function statusForm(state) {
    const u = state.u;
    const upolyd = u.umonnum !== u.umonster;
    const polymorphed = Boolean(state.gb.status_hilite_enabled?.[BL_HD]);
    const hd = state._statusHDShown ?? null;
    const stale = hd !== null && hd !== (upolyd ? state.mons[u.umonnum].mlevel : null);
    return polymorphed !== upolyd || stale ? { [STATUS_FORM]: { polymorphed, hd } } : {};
}

// A presentation extension of this port's own: botl.c gu.update_all, which
// status_initialize() sets for the next status pass to send every field.
// bot() clears it only when it draws, which it does not while u.uhp is -1
// (read.c do_genocide()), so a form change then leaves it set for the pass
// after. A restore's own status pass clears it, so this is written only
// while it is set.
export const STATUS_UPDATE_ALL = 'io.github.vtjeng.teleport.status-update-all.v1';
function statusUpdateAll(state) {
    return state.gu.update_all ? { [STATUS_UPDATE_ALL]: true } : {};
}

// A presentation extension of this port's own: the status window's
// cw->data, the characters wintty.c last wrote to each status row, which
// render_status() compares with a field's new text to decide what to print.
// A screen clear empties it with the terminal, but docorner() and cl_end()
// erase only the terminal (js/wintty.js). The import takes the data from
// the screen it shows, so this is written only while some row differs from
// it, as an array of rows of one-cell strings.
export const STATUS_DATA = 'io.github.vtjeng.teleport.status-data.v1';
function statusData(state) {
    const { data, shown } = tty_status_rows(state);
    return data.some((row, i) => row.join('') !== shown[i].join('')) ? { [STATUS_DATA]: data } : {};
}

// A presentation extension of this port's own: the current level's rows of
// vision.c's transparency index (viz_clear, left_ptrs and right_ptrs) that
// differ from what vision_reset() rebuilds from the map, keyed by row
// (js/vision.js transparencyRowsUnlikeReset()). FIELDS has no vision table,
// and a restore rebuilds it, but C leaves squares clear that the map says
// block, such as a Plane of Water bubble's squares under a gas cloud
// (mkmaze.c mv_bubble()), and clear_path() and the vision scan read the
// index as it is. Written only while a row differs; the import sets the
// rows again after its vision_reset() (js/livesnap_import.js).
export const VISION_INDEX = 'io.github.vtjeng.teleport.vision-index.v1';
function visionIndex(state) {
    const rows = state.level ? transparencyRowsUnlikeReset(state) : {};
    return Object.keys(rows).length ? { [VISION_INDEX]: rows } : {};
}

// A presentation extension of this port's own: true while the hero's view
// is still the one vision.c vision_recalc() gives a hero in a pit (sight of
// the adjacent squares only, 609-622) although he is in none, as when
// trap.c maketrap() replaces the pit under him (reset_utrap() asks for no
// recalculation). FIELDS has no view; a restore calculates it afresh, and
// the next recalculation newsym()s each square whose sight changed from the
// view before, so the import calculates the pit's (js/livesnap_import.js).
export const PIT_VIEW = 'io.github.vtjeng.teleport.pit-view.v1';
function pitView(state) {
    const u = state.u;
    return state.vision_pit_view && !(u.utrap && u.utraptype === TT_PIT) ? { [PIT_VIEW]: true } : {};
}

// A presentation extension of this port's own: iflags.terrain_typ, the
// terrain class hack.c classify_terrain() last gave the status line. C
// does not reclassify on every change of the hero's square or its terrain
// (on the Planes of Air and Water as bubbles move, for one), and the status
// line goes on naming the old terrain. FIELDS has no field for it, and a
// restore classifies afresh, so it is written only while it differs from what
// classify_terrain() gives now (worked out on copies, leaving the game as
// it was); the import sets it again (js/livesnap_import.js).
export const TERRAIN_STATUS = 'io.github.vtjeng.teleport.terrain-status.v1';
function terrainStatus(state) {
    const typ = state.iflags.terrain_typ;
    if (!state.level || typ === MAX_TYPE) return {};
    const fresh = classify_terrain({ ...state, iflags: { ...state.iflags }, disp: {}, context: { run: 1 } });
    return typ !== fresh ? { [TERRAIN_STATUS]: typ } : {};
}

// A presentation extension of this port's own: region.c's region-tmstamp
// of each level the hero has left (`regionMoves` of its js/save.js
// snapshot), the move save_regions() last stamped its regions with, from
// which rest_regions() ages them on arrival. FIELDS 13 writes a region's
// expiry from the level's lastActiveMove, which a reader also takes as the
// stamp; a save and restore in the game re-stamps every level with the
// move of the save, so the two can differ. Keyed by ledger, written only
// for a level with regions whose stamp is not its lastActiveMove; the
// import puts it back on the level's snapshot (js/livesnap_import.js).
export const REGION_STAMPS = 'io.github.vtjeng.teleport.region-stamps.v1';
function regionStamps(state) {
    const stamps = Object.entries(state._savedLevels ?? {}).filter(([ledger, s]) => Number(ledger) !== ledger_no(state.u.uz, state)
        && s.level?.regions?.length && s.regionMoves !== undefined && s.regionMoves !== s.omoves);
    return stamps.length ? { [REGION_STAMPS]: Object.fromEntries(stamps.map(([ledger, s]) => [ledger, s.regionMoves])) } : {};
}

// A presentation extension of this port's own: all of svc.context.jingle,
// whose FIELDS 12 `jingle` is the string up to its first NUL. music.c
// do_improvisation() writes a shorter tune's NUL over a longer one and
// leaves the bytes after it, and C reads them: the dungeon -1 that a wished
// magic portal reaches takes its depth_start from jingle[4..5]
// (js/dungeon_table.js dungeon_before_table()), which the status line's
// Dlvl shows. Written only while a byte after the first NUL is nonzero;
// the import puts the bytes back (js/livesnap_import.js).
export const JINGLE_BYTES = 'io.github.vtjeng.teleport.jingle-bytes.v1';
function jingleBytes(state) {
    const j = state.context.jingle;
    const end = j.indexOf(0);
    return end >= 0 && j.slice(end).some(Boolean) ? { [JINGLE_BYTES]: [...j] } : {};
}

// A presentation extension of this port's own: sp_lev.c's gl.lregions
// (state.lregions), the level regions (stairs, portals, branch and
// teleport areas) a level script declared. mkmaze.c fixup_special()
// places and empties them at the end of making a level, but #wizloadlua
// runs a script on a made level and leaves them, so the next level made
// places them ("Couldn't place lregion type 6!"). FIELDS has no field for
// them, and a restore starts with none (js/gstate.js); written only while
// some are left, and the import puts them back (js/livesnap_import.js).
export const LEVEL_REGIONS = 'io.github.vtjeng.teleport.level-regions.v1';
function levelRegions(state) {
    return state.lregions?.length ? { [LEVEL_REGIONS]: structuredClone(state.lregions) } : {};
}

// A presentation extension of this port's own: rect.c's free rectangles
// (state.nhrect, the first state.rect_cnt), [lx, ly, hx, hy] each. Making
// a level leaves the ones its rooms did not take, and a #wizloadlua room
// that sp_lev.c create_room() places at random picks among them
// (rnd_rect()), since nothing calls init_rect() first. FIELDS has no field
// for them, and a restore starts with none (js/gstate.js); written only
// while some are left, and the import puts them back
// (js/livesnap_import.js).
export const FREE_RECTS = 'io.github.vtjeng.teleport.free-rects.v1';
function freeRects(state) {
    return state.rect_cnt > 0
        ? { [FREE_RECTS]: state.nhrect.slice(0, state.rect_cnt).map((r) => [r.lx, r.ly, r.hx, r.hy]) } : {};
}

// A presentation extension of this port's own: sp_lev.c gc.coder and the
// file statics beside it (js/sp_lev.js sp_lev_frame()), which a #wizloadlua
// program (nhlua.c load_lua()) creates on its first des.* call and leaves.
// The next special level loaded reuses them (create_des_coder() does not
// initialize a coder it finds), so the program's flags apply to it: a
// premapped, solidified or unflipped level. FIELDS has no field for them,
// and a restore starts with none; written only while the coder exists:
// `coder` its scalar fields and failed_room[], `frame` the frame's, and
// `map` the squares SpLev_Map marks. A program ends outside its rooms, so
// croom and tmproomlist[] are empty and are not written.
export const DES_CODER = 'io.github.vtjeng.teleport.des-coder.v1';
const CODER_FIELDS = ['premapped', 'solidify', 'check_inaccessibles', 'allow_flips', 'lvl_is_joined', 'n_subroom', 'room_stack', 'failed_room'];
const FRAME_FIELDS = ['xstart', 'ystart', 'xsize', 'ysize', 'splev_init_present', 'icedpools'];
function desCoder(state) {
    const coder = state.gc?.coder;
    if (!coder) return {};
    const frame = state.sp_lev_frame;
    const map = frame.splevMap.flatMap((column, x) => [...column.keys()].filter((y) => column[y]).map((y) => [x, y]));
    return { [DES_CODER]: { coder: Object.fromEntries(CODER_FIELDS.map((k) => [k, coder[k]])),
        frame: Object.fromEntries(FRAME_FIELDS.map((k) => [k, frame[k]])), map } };
}

// A presentation extension of this port's own: gs.smeq[] (state.smeq), the
// group mklev.c join() last merged each room into. Nothing resets it, so a
// #wizloadlua program's fixed des.room() rooms keep the values the level's
// own makecorridors() left, and its random_corridors() joins rooms by them
// (js/gstate.js). FIELDS has no field for it, and a restore starts it at
// zeros; written up to its last nonzero entry while it has one.
export const ROOM_JOINS = 'io.github.vtjeng.teleport.room-joins.v1';
function roomJoins(state) {
    const end = state.smeq.findLastIndex(Boolean) + 1;
    return end ? { [ROOM_JOINS]: state.smeq.slice(0, end) } : {};
}

// A presentation extension of this port's own: cmd.c gc.clicklook_cc
// (state.clicklook_cc), the square a here/there command menu's "look"
// entry or a click last named. doclicklook() leaves it set, and the next
// #therecmdmenu acts on it at once instead of asking for a direction
// (dotherecmdmenu()). FIELDS has no field for it, and a restore starts it
// off the map; written only while it is on the map, and the import puts
// it back (js/livesnap_import.js).
export const CLICK_POSITION = 'io.github.vtjeng.teleport.click-position.v1';
function clickPosition(state) {
    const cc = state.clicklook_cc;
    return cc && isok(cc.x, cc.y) ? { [CLICK_POSITION]: [cc.x, cc.y] } : {};
}

// ai.mazesofmenace.phase2.modules.v1 (FIELDS 4.1.1): the enabled extension
// modules (js/extensions.js extension_save_identity()), their api.state
// maps (state.extensions.moduleState, already JSON) and the types they
// added, in registration order, each with the base type it is `like`
// (js/extension_api.js keeps an object type's like index in
// record.mod.like). A game
// with no module enabled carries no such extension.
function moduleExtensions(w) {
    const s = w.state;
    const modules = extension_save_identity(s);
    if (!modules.length) return {};
    // A monster type keeps no like index; its declaration (runtime
    // types.specs, the spec's JSON) names the base type.
    const specs = s.extensionRuntime?.types?.specs;
    const added = (table, list, like) => keyed(table, list).filter((i) => list[i].mod_id)
        .map((i) => ({ key: key(table, i), like: like(list[i]) }));
    return { 'ai.mazesofmenace.phase2.modules.v1': {
        modules,
        moduleState: structuredClone(s.extensions.moduleState),
        objectTypes: added('object', s.objects, (o) => key('object', o.mod.like)),
        monsterTypes: added('monster', s.mons, (m) => JSON.parse(specs.get(m.mod_id)).like),
        artifactTypes: [...(s.extensionRuntime?.types?.artifacts.keys() ?? [])]
            .map((id) => ({ key: `mod:${id}` })),
    } };
}

// ── Manifest and envelope (FIELDS 0 session record; FIELDS 2.1 Manifest,
// 2.4 Checkpoint, 2.5 PartReference) ──

// `launch` is the createSession() config; `counters` holds the
// process-local facts the judge ignores (gameId, generation, inputSequence)
// and turns. phase2-adapter.mjs session.exportLivesnap() passes:
//   gameId         always the fixed string 'game:phase2-session';
//   generation     this session's export count, 1 for its first export;
//   inputSequence  keys step() passed on to the game in this session: not
//                  an undo key that travels, nor a key after the game
//                  ended; an imported game's session starts again at 0;
//   turns          game.moves, the move counter (C svm.moves), written as both
//                  checkpoint.turnSequence and TimeState.turnSequence.
// Every export writes all three part kinds: global, one level part per
// retained level, and the presentation part (never optional here).
export function exportLivesnap(state, launch, counters) {
    const w = prepareWriter(state);
    const global = GlobalDocument(w, launch, counters);
    const parts = { global };
    const levels = [];
    for (const lev of w.levels) {
        const doc = LevelDocument(w, lev);
        parts[lev.id] = doc;
        levels.push({ levelId: lev.id,
            part: { partId: lev.id, format: 'nethack-livesnap-level-1' },
            roomOrder: doc.roomOrder });
    }
    // The presentation part is written in every export (FIELDS 14).
    w.part = 'presentation';
    parts.presentation = PresentationDocument(w);
    // manifest.levels: string order of levelId, so "level:10" sorts before
    // "level:2" (not numeric ledger order).
    levels.sort((a, b) => (a.levelId < b.levelId ? -1 : a.levelId > b.levelId ? 1 : 0));
    // manifest.requirements: the modules.v1 id when the global part carries
    // the module extension (some module enabled), and the
    // map-descriptions.v1 id when any part, current level or not, carries
    // map descriptions; sorted.
    const requirements = [];
    if (Object.keys(global.extensions).length)
        requirements.push('ai.mazesofmenace.phase2.modules.v1');
    if (Object.values(parts).some((p) => p.extensions?.['ai.mazesofmenace.phase2.map-descriptions.v1']))
        requirements.push('ai.mazesofmenace.phase2.map-descriptions.v1');
    const config = { seed: launch.seed, datetime: launch.datetime,
        tzOffset: launch.tzOffset ?? 0, nethackrc: launch.nethackrc };
    for (const k of ['unix_username', 'configfile_path']) if (k in launch) config[k] = launch[k];
    // The enabled modules' { id, entry, files }, verbatim; omitted when none.
    const jsModules = enabled_extension_records(state);
    if (jsModules.length) config.jsModules = jsModules;
    return {
        format: 'mazes-phase2-session-3',
        config,
        // The `undo` option (phase2/UNDO.md, "The `undo` option";
        // js/optlist_data.js), iflags.undo, which is on by default.
        settings: { historyEnabled: state.iflags.undo !== false },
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

// ── Import ──
//
// js/livesnap_import.js import_livesnap() is the inverse of the export
// above; phase2-adapter.mjs importLivesnap() refuses a record whose config
// differs from the launch's, and enters the command loop at the restored
// boundary as an undo does (js/allmain.js moveloop_resume_command()).

// The tables above, for the importer (js/livesnap_import.js), which reads
// each of them backwards.
export {
    FLAG_BOOLEANS, DISCLOSE, DISCO_SORT, LOOT_SORT, VANQUISHED_SORT, MENU_INVERT, PREVMSG,
    PREFERRED_PET, ATTRIBUTES, HUNGER, HERO_TRAP, EQUIPMENT, CONDUCT, EVENTS, ENGRAVING_TYPE,
    MESSAGE_KIND, LEVEL_FLAG_ROWS, BRANCH_TYPES, ANCHORS, LUA_ALIGN, AMASK, FEATURE_ROWS,
    MSALIGN, MAPSEEN_FLAG_ROWS, QUEST_ROWS, ARTIFACT_ROWS, KILLER_FORMATS, RAY_DIRS, STRIKE_DIRS,
    MONSTER_STATUSES, TRANSIT_BITS, SPEEDS, OBJECT_FLAGS, LOSS_REASONS, CORPSE_GENDERS, COLUMNS,
    LEVEL_FLAGS, ENGRAVING_TYPES, EXCLUSION_TYPES, ATTRS, MENU_COLORS, COORDS, PERMINV,
    MENU_OBJSYMS, CONDITIONS, oracleKeys, columnDefault,
};
