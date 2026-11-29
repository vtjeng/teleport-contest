// livesnap_dungeon.js -- the dungeon, knowledge, progress and static-overlay
// records of the Livesnap global part (phase2/state/FIELDS.md sections 11.1
// to 11.4). A section of js/livesnap.js; see that module's header for the
// conventions (pure reads, explicit defaults, registry keys).

import { KEYS } from './livesnap_registry.js';
import { int64, key, chain, levelId, levelAddress } from './livesnap.js';
import { ledger_to_dnum, ledger_to_dlev } from './dungeon.js';
import { init_oracles } from './rumors.js';
import { RANDOM_TEXT_FILES } from './random_text_data.js';
import { ORACLEFILE, G_GENOD, G_EXTINCT, MV_KNOWS_EGG, SHOPBASE, VISITED } from './const.js';
import { SPBOOK_CLASS, WAND_CLASS } from './objects.js';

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
    KEYS.object.forEach((name, i) => {
        if (name !== null) (state.obj_descr[i]?.oc_name ? objects : appearances).push(i);
    });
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
export function dungeonState(w) {
    const state = w.state;
    const dungeons = {};
    state.dungeons.slice(0, state.n_dgns).forEach((d, dnum) => {
        const order = state._luathemes_loaded?.[dnum] && state.themeroom_align?.[dnum];
        dungeons[d.dname] = {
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
            address: levelAddress(state, ledgerLevel(state, ledger)),
            visited: Boolean(info[ledger]?.flags & VISITED),
            partExists: parts.has(ledger),
            annotation: mapseen.get(id)?.custom ?? null,   // mapseen.custom
        };
    }
    const name = (dnum) => state.dungeons[dnum].dname;
    const pos = state.inv_pos;                             // svi.inv_pos
    return {
        dungeons,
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
export const cemeteryEntry = (c) => ({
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
        finalRestingPlaces: chain(m.final_resting_place, 'next').map(cemeteryEntry),
        knownBranch: m.br ? `branch:${m.br.id}` : null,      // mapseen.br
    };
}

// Price-seen bounds (shk.c): C's unseen state is min > max, written null.
function priceBounds(min, max) {
    return min > max ? [null, null] : [int64(min), int64(max)];
}

// KnowledgeState (FIELDS 11.2).
export function knowledgeState(w) {
    const state = w.state;
    const objectTypeKnowledge = {};
    for (const i of objectSlots(state).objects) {
        const o = state.objects[i];
        const [sellMin, sellMax] = priceBounds(o.oc_sell_minseen, o.oc_sell_maxseen);
        const [buyMin, buyMax] = priceBounds(o.oc_buy_minseen, o.oc_buy_maxseen);
        objectTypeKnowledge[KEYS.object[i]] = {
            nameKnown: Boolean(o.oc_name_known),
            encountered: Boolean(o.oc_encountered),
            userName: o.oc_uname ?? null,
            sellPriceMinimumSeen: sellMin, sellPriceMaximumSeen: sellMax,
            buyPriceMinimumSeen: buyMin, buyPriceMaximumSeen: buyMax,
        };
    }
    const eggKnowledge = {};
    KEYS.monster.forEach((name, i) => {
        if (state.mvitals[i]?.mvflags & MV_KNOWS_EGG) eggKnowledge[name] = true;
    });
    const levelOverview = {};
    for (const m of state.svm?.mapseenchn ?? []) {
        const memory = levelMemory(state, m);
        levelOverview[memory.level] = memory;
    }
    return {
        // svd.disco[], already grouped by class in bases[] order; 0 is empty.
        objectDiscoveries: (state.svd?.disco ?? []).filter(Boolean).map((i) => KEYS.object[i]),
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

// ProgressState (FIELDS 11.3).
export function progressState(w) {
    const state = w.state;
    const q = state.svq?.quest_status ?? {};
    // ldrgend etc.: 0 male, 1 female, 2 neuter (quest.h).
    const gender = (g) => ['male', 'female', 'neuter'][g ?? 0];
    const artifacts = {};
    KEYS.artifact.forEach((name, i) => {
        if (name) artifacts[name] = bools(state.artiexist?.[i], ARTIFACT_ROWS);
    });
    const monsterVitality = {};
    KEYS.monster.forEach((name, i) => {
        const mv = state.mvitals[i];                      // svm.mvitals[]
        monsterVitality[name] = {
            born: mv.born, died: mv.died,
            genocided: Boolean(mv.mvflags & G_GENOD), extinct: Boolean(mv.mvflags & G_EXTINCT),
            seenClose: Boolean(mv.seen_close), photographed: Boolean(mv.photographed),
        };
    });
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
        artifactDiscoveryOrder: (state.artidisco ?? []).filter(Boolean).map((i) => KEYS.artifact[i]),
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
        descriptionSource: o.oc_descr_idx === i ? null : KEYS.object[o.oc_descr_idx],
    };
}

// StaticOverlays (FIELDS 11.4).
export function staticOverlays(w) {
    const state = w.state;
    const slots = objectSlots(state);
    const objectDefinitions = {};
    for (const i of slots.objects) {
        const o = state.objects[i];
        const ray = o.oc_class === WAND_CLASS || o.oc_class === SPBOOK_CLASS;
        objectDefinitions[KEYS.object[i]] = {
            ...appearance(state, i),
            generationProbability: o.oc_prob,
            directionBehavior: (ray ? RAY_DIRS : STRIKE_DIRS)[o.oc_dir],
        };
    }
    const appearanceDefinitions = {};
    for (const i of slots.appearances) appearanceDefinitions[KEYS.object[i]] = appearance(state, i);
    return {
        // gf.ffruit chain; save.c savefruitchn() skips negative fids.
        fruits: chain(state.gf?.ffruit, 'nextf').filter((f) => f.fid >= 0)
            .map((f) => ({ id: `fruit:${f.fid}`, name: f.fname })),
        objectDefinitions,
        appearanceDefinitions,
        extensions: {},
    };
}

