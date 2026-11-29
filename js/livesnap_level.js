// ── Level parts, remembered glyphs and the presentation part ──
//
// FIELDS 8 (LevelDocument, Map, Room, LevelOrdering), 9 (traps, engravings,
// stairs, lights, worms, regions, cemetery, shop damage, hero track, water
// level, special state) and 14 (PresentationDocument). A level part is
// written from one `lev` descriptor of retainedLevels(): the current level's
// C structures live on `state`, a level the hero has left on the snapshot
// js/save.js savelev() kept, with its stasis time relative to `lev.omoves`.

import { KEYS, VALUES } from './livesnap_registry.js';
import {
    chain, int64, key, levelAddress, levelId, monsterId, species, xy,
} from './livesnap.js';
import { monsterRecord, objectRecord, lightRecord } from './livesnap_entities.js';
import { ledger_no, ledger_to_dlev, ledger_to_dnum } from './dungeon.js';
import {
    ALTAR, DBWALL, DOOR, DRAWBRIDGE_DOWN, DRAWBRIDGE_UP, FOUNTAIN, GRAVE, ICE,
    IRONBARS, LADDER, MAXNROFROOMS, ROOMOFFSET, SDOOR, SINK, STONE, THRONE,
    TOPLINE_EMPTY, TOPLINE_NEED_MORE, TREE,
} from './const.js';
import {
    S_altar, S_arrow_trap, S_digbeam, S_expl_tl, S_grave, S_ndoor, S_sw_tl, S_vbeam,
    S_vwall,
} from './symbols.js';
import * as G from './glyph_offsets.js';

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
export function rememberedGlyph(glyph) {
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
const columnDefault = (name) => (name === 'terrain' ? 'stone'
    : name === 'terrainTransitionResidue' || name === 'seenDirections' ? 0
        : NULLABLE.has(name) ? null : false);

function mapRecord(lev) {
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

function levelFlags(lev) {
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
// roomnoidx (js/dungeon.js ROOM_INDEX()). A saved level keeps no subroom
// array of its own, so its subrooms are gathered from the rooms' sbrooms.
function roomList(state, lev) {
    const main = lev.level.rooms.slice(0, lev.level.nroom);
    const subs = lev.current ? (state.subrooms ?? []).slice(0, state.nsubroom ?? 0)
        : main.flatMap((r) => r.sbrooms ?? []).sort((a, b) => a.roomnoidx - b.roomnoidx);
    return [...main.map((r, i) => [`room:${i}`, r]),
        ...subs.map((r, i) => [`room:${r.roomnoidx ?? MAXNROFROOMS + 1 + i}`, r])];
}

function roomRecord(w, id, r, ids) {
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
        // C's roomnoidx is the slot a room was created in, left stale by
        // sort_rooms(); the port rewrites it to the sorted slot
        // (js/mklev.js sort_rooms()), so this is the slot until the port
        // keeps C's value.
        roomNumberIndex: r.roomnoidx,
        subrooms: (r.sbrooms ?? []).slice(0, r.nsubrooms).map((s) => ids.get(s)),
        resident: w.monsterRef(r.resident ?? null),
    };
}

// ── Entities (FIELDS 9.1-9.7) ──

const ENGRAVING_TYPES = [null, 'dust', 'engraving', 'burn', 'mark', 'blood', 'headstone'];

function engravingRecord(e) {
    // engr_txt[actual_text, remembered_text, pristine_text]; wipe_engr_at()
    // skips leading spaces of the actual text, kept as actual_text_offset.
    const [actual, remembered, pristine] = e.engr_txt;
    const out = { id: `engraving:${e.engr_x}:${e.engr_y}`, position: [e.engr_x, e.engr_y],
        type: ENGRAVING_TYPES[e.engr_type], completionMove: int64(e.engr_time),
        actualText: actual ?? '', rememberedText: remembered ?? '', pristineText: pristine ?? '',
        guardsObjects: Boolean(e.guardobjects), wipeproof: Boolean(e.nowipeout),
        read: Boolean(e.eread), revealed: Boolean(e.erevealed), extensions: {} };
    if (e.actual_text_offset) out.recoverableText = ' '.repeat(e.actual_text_offset) + out.actualText;
    return out;
}

const TRAP_DESTINATIONS = new Set(['level teleporter', 'magic portal', 'trap door', 'hole']);

function trapRecord(state, t) {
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
const stairRecord = (state, s) => ({ id: `stair:${s.sx}:${s.sy}`, position: [s.sx, s.sy],
    up: Boolean(s.up), ladder: Boolean(s.isladder), destinationLevel: levelId(state, s.tolev),
    traversedByHero: Boolean(s.u_traversed), extensions: {} });

// NhRegion: rects, ttl (-1 forever), attach_2_u / attach_2_m, enter_msg,
// leave_msg, hero_inside, heros_fault, monsters (m_ids), max_monst,
// visible, arg (gas damage). expirationMove is the level's last active move
// plus the stored ttl (FIELDS 9.7).
function regionRecord(w, lev, r, n, byId) {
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

// mkmaze.c bubbles (state.air_bubbles, or the saved level's waterlevel):
// x, y, dx, dy, mask { width, height, rows }; bounds are gbxmin..gbymax.
function waterLevelRecord(state, lev) {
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
export function levelDocument(w, lev) {
    const { state } = w;
    const saved = w.part;
    w.part = lev.id;
    const level = lev.level;
    const dlev = lev.current ? state.u.uz
        : { dnum: ledger_to_dnum(lev.ledger, state), dlevel: ledger_to_dlev(lev.ledger, state) };
    const monsters = w.monsters.get(lev.id) ?? [];
    const byId = new Map(monsters.map((m) => [m.m_id, m]));
    const rooms = roomList(state, lev);
    const roomIds = new Map(rooms.map(([id, r]) => [r, id]));
    const traps = level.traps ?? [];
    const engravings = chain(lev.head_engr, 'nxt_engr').map(engravingRecord);
    const stairs = chain(lev.stairs, 'next').map((s) => stairRecord(state, s));
    const regions = (level.regions ?? []).map((r, i) => regionRecord(w, lev, r, i + 1, byId));
    // light_base entries whose target this level owns, in chain order.
    const lights = lev.lights.filter((ls) => w.owner.get(ls.id) === lev.id)
        .map((ls, i) => lightRecord(w, ls, i + 1));
    // worm.c wtails..wheads per wormno (level.worms[n].segments) and wgrowtime.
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
        identity: levelAddress(state, dlev),
        lastActiveMove: int64(lev.omoves),
        // gm.max_regions on the current level, else the live count.
        regionAllocationCapacity: lev.current ? level.max_regions ?? 0 : (level.regions ?? []).length,
        flags: levelFlags(lev),
        arrival: { upDestination: arrival(lev.updest), downDestination: arrival(lev.dndest) },
        map: mapRecord(lev),
        doors: level.doors.slice(0, level.doorindex).map(xy),
        rooms: Object.fromEntries(rooms.map(([id, r]) => [id, roomRecord(w, id, r, roomIds)])),
        roomOrder: rooms.map(([id]) => id),
        entities: {
            monsters: byKey(monsters.map((m) => monsterRecord(w, m))),
            objects: byKey((w.objects.get(lev.id) ?? []).map((o) => objectRecord(w, o))),
            traps: byKey(traps.map((t) => trapRecord(state, t))),
            engravings: byKey(engravings),
            stairs: byKey(stairs),
            regions: byKey(regions),
            lightSources: byKey(lights),
            worms: byKey(worms),
            // level.bonesinfo chain: who, how, when, frpx/frpy, bonesknown.
            cemetery: chain(level.bonesinfo, 'next').map((b) => ({ who: b.who,
                deathReason: b.how, deathDatetime: b.when, position: [b.frpx, b.frpy],
                known: Boolean(b.bonesknown) })),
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
        waterLevel: waterLevelRecord(state, lev),
        specialState: { kind: 'none', data: {} },
        // ai.mazesofmenace.phase2.map-descriptions.v1 is written by the module host.
        extensions: {},
    };
    w.part = saved;
    return doc;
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

export function presentationDocument(w) {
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
        // Symbol, custom-glyph, status-highlight and menu-color overrides are
        // left at their defaults (see the report in the commit message).
        displayOptions: {
            useColor: Boolean(i.wc_color), useInverse: Boolean(i.wc_inverse),
            customColors: Boolean(i.customcolors), customSymbols: Boolean(i.customsymbols),
            primarySymbolSet: symset[0]?.name ?? null, rogueSymbolSet: symset[1]?.name ?? null,
            boulderCodePoint: i.bouldersym || 96,
            hitPointBar: Boolean(i.wc2_hitpointbar),
            statusLines: i.wc2_statuslines === 3 ? 'three' : 'two',
            statusHighlightTurns: i.hilite_delta ?? 0,
            statusConditions: CONDITIONS.filter((c) => i.status_conditions?.[c.toLowerCase()]),
            persistentInventory: Boolean(i.perm_invent),
            persistentInventoryMode: PERMINV[i.perminv_mode] ?? 'none',
            menuHeadingColor: MENU_COLORS[headings.color] ?? 'no color',
            menuHeadingAttribute: ATTRS[headings.attr] ?? 'inverse',
            menuObjectSymbols: MENU_OBJSYMS[i.menuobjsyms] ?? 'entries without headers',
            menuOverlay: Boolean(i.menu_overlay),
            useMenuColor: Boolean(i.use_menu_color),
            topScoresWindow: Boolean(i.toptenwin),
        },
        drawnGlyphs: drawn,
        // The status line's time (status_vals[BL_TIME], state._statusTimeShown)
        // when the `time` option shows one other than svm.moves.
        statusTimeShown: state.flags.time && state._statusTimeShown != null
            && Number(state._statusTimeShown) !== state.moves ? int64(state._statusTimeShown) : null,
        extensions: {},
    };
}
