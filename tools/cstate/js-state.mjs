// The port's state at a command boundary, shaped as the oracle's C dump
// (cstate_rt.c) shapes it: the same sections, chains and member names.
//
// Most sections are the port's own objects, which keep C's member names;
// compare-value.mjs reads each C member from them by name. Where the port
// keeps a C value elsewhere, HOME below says where. The port must not need
// changes for this: everything here reads `game` (js/gstate.js) from
// tools/, so it adds nothing to the scored sources.
import { lastseentyp_grid } from '../../js/dungeon.js';
import * as G from '../../js/glyph_offsets.js';

const COLNO = 80;
const ROWNO = 21;

export const chain = (first, next) => {
    const out = [];
    for (let x = first; x; x = x[next]) out.push(x);
    return out;
};
// A C chain the port keeps as an array or as a linked list.
const list = (v, next) => (Array.isArray(v) ? v : chain(v, next));
const first = (...vals) => vals.find((v) => v !== undefined);

// Expand a C run-length section ([value, count, ...]) to one value per
// square, x outer and y inner.
function unrle(pairs) {
    const out = [];
    for (let i = 0; i < pairs.length; i += 2) for (let n = 0; n < pairs[i + 1]; n++) out.push(pairs[i]);
    return out;
}
// trap.h struct trap's vl union: which member is live depends on ttyp
// (launch2 for a rolling boulder trap, whose first short launch_otyp
// aliases; conjoined for a pit; tnote for a squeaky board); the others
// alias it and mean nothing.
const ROLLING_BOULDER_TRAP = 7;
const PIT = 11;
const SPIKED_PIT = 12;
const SQKY_BOARD = 4;
function liveVl(ttyp, vl) {
    if (ttyp === ROLLING_BOULDER_TRAP) return { v_launch2: vl.v_launch2 };
    if (ttyp === PIT || ttyp === SPIKED_PIT) return { v_conjoined: vl.v_conjoined };
    if (ttyp === SQKY_BOARD) return { v_tnote: vl.v_tnote };
    return {};
}
// dungeon.h LFILE_EXISTS: C's own level-file bookkeeping, which the port has
// no files for; the export reads only VISITED (js/livesnap.js DungeonState()).
const LFILE_EXISTS = 0x04;

const withoutFileBit = (info) => info?.map((li) => (li ? { ...li, flags: li.flags & ~LFILE_EXISTS } : li));

// The C dump with the forms the comparison does not use taken out: the run
// lengths of map squares expanded, the dead members of trap unions dropped,
// and level_info's file bit cleared.
export function cSections(name, value) {
    if (name.startsWith('loc.')) return unrle(value);
    if (name === 'traps') return value.map((t) => ({ ...t, vl: liveVl(t.ttyp, t.vl) }));
    if (name === 'dungeon') return { ...value, level_info: withoutFileBit(value.level_info) };
    // nhcore.lua nh_callback_rm() leaves a callback's table empty rather
    // than removing it; an empty table registers nothing.
    // Of nhcore_call_available[] the port keeps, and the export writes, only
    // the two tutorial gates (NHCORE_ENTER_TUTORIAL 5, NHCORE_LEAVE_TUTORIAL
    // 6); C also turns off a call whose nhcore.lua function is missing
    // (nhlua.c:187), which no export reads.
    if (name === 'script' && value.nh_lua_variables) {
        return { ...value, nhcore_call_available: value.nhcore_call_available.slice(5, 7),
            nh_lua_variables: Object.fromEntries(Object.entries(value.nh_lua_variables)
                .filter(([, v]) => !(v && typeof v === 'object' && !Object.keys(v).length))) };
    }
    // cmdbind_get() finds a key wherever it sits in gc.Cmd.cmdbinds, and
    // each key occurs once, so the bindings are compared by key, not by
    // their place in the chain. cmdbind_add() with no command and no
    // existing binding adds a node with a null command (cmd.c:2139-2161),
    // as update_rest_on_space() does for <space> and reset_commands() for
    // keys that a number_pad change frees. Every reader tests the command
    // except handler_rebind_keys(), which dereferences it, and
    // get_changed_key_binds(), whose mark matters only for a key that is
    // some command's default, which these are not. The port keeps no such
    // node, so they are dropped.
    if (name === 'options' && value.cmdbinds) {
        return { ...value, cmdbinds: byKey(value.cmdbinds.filter((b) => b.command !== null || b.userbind)) };
    }
    return value;
}

const byKey = (binds) => Object.fromEntries([...binds].sort((a, b) => a.key - b.key)
    .map(({ key, ...rest }) => [key, rest]));

function locColumn(game, read) {
    const out = [];
    const locs = game.level.locations;
    for (let x = 0; x < COLNO; x++) for (let y = 0; y < ROWNO; y++) out.push(read(locs[x][y], x, y));
    return out;
}

// region.c callbacks[] (INSIDE_GAS_CLOUD 0, EXPIRE_GAS_CLOUD 1, NO_CALLBACK
// -1), which the port names by function; region.h player_flags
// (REG_HERO_INSIDE 1, REG_NOT_HEROS 2), which it keeps as two booleans.
const CALLBACK = { inside_gas_cloud: 0, expire_gas_cloud: 1 };
const callbackIndex = (f) => (f == null ? -1 : CALLBACK[typeof f === 'function' ? f.name : f] ?? f);
const regionView = (r) => ({ ...r,
    expire_f: callbackIndex(r.expire_f), can_enter_f: callbackIndex(r.can_enter_f),
    enter_f: callbackIndex(r.enter_f), can_leave_f: callbackIndex(r.can_leave_f),
    leave_f: callbackIndex(r.leave_f), inside_f: callbackIndex(r.inside_f),
    player_flags: (r.hero_inside ? 1 : 0) | (r.heros_fault ? 0 : 2) });
const hex64 = (v) => BigInt.asUintN(64, BigInt(v)).toString(16).padStart(16, '0');
const isaacView = (x) => (x ? { n: x.n, a: hex64(x.a), b: hex64(x.b), c: hex64(x.c),
    r: x.r.map(hex64), m: x.m.map(hex64) } : undefined);
function historyView(s) {
    const wt = s.wintty;
    const cw = wt?.wins?.[wt.messageWindow];
    const out = { toplines: s._ttyToplines ?? '', toplin: s.nhDisplay?.toplin,
        prevmsg: s._ttyPreviousMessage ?? '' };
    if (cw) Object.assign(out, { rows: cw.data?.length, maxrow: cw.maxrow, maxcol: cw.maxcol,
        flags: cw.flags, data: cw.data });
    return out;
}
// gx.xlock.door, which the port keeps as the location object itself:
// its coordinate (js/livesnap.js squareOf()).
function xlockDoor(s) {
    const door = s.xlock?.door;
    if (!door) return null;
    for (const [x, col] of s.level.locations.entries()) {
        const y = col.indexOf(door);
        if (y >= 0) return { x, y };
    }
    return { x: -1, y: -1 };
}
const roomView = (r) => (r.created_roomnoidx === undefined ? r : { ...r, roomnoidx: r.created_roomnoidx });

export function jsSections(game) {
    const s = game;
    const liveMon = new Set();
    const liveObj = new Set();
    const monsters = [];
    const objects = [];
    const objChain = (head, at) => {
        chain(head, 'nobj').forEach((o, i) => {
            objects.push({ _at: at, _i: i, _: o });
            liveObj.add(o);
            if (o.cobj) objChain(o.cobj, `in:${o.o_id}`);
        });
    };
    const monChain = (head, at) => list(head, 'nmon').forEach((m, i) => {
        monsters.push({ _at: at, _i: i, _: m });
        liveMon.add(m);
    });
    monChain(s.level.monlist, 'fmon');
    monChain(s.gm?.migrating_mons, 'migrating_mons');
    monChain(s.gm?.mydogs, 'mydogs');
    objChain(s.invent, 'invent');
    objChain(s.level.objlist, 'fobj');
    objChain(s.level.buriedobjlist, 'buriedobjlist');
    objChain(s.gm?.migrating_objs, 'migrating_objs');
    objChain(s.gb?.billobjs, 'billobjs');
    for (const m of monsters) if (m._.minvent) objChain(m._.minvent, `minvent:${m._.m_id}`);
    for (const o of [s.uball, s.uchain]) if (o) liveObj.add(o);

    const piles = {};
    const mongrid = {};
    for (let y = 0; y < ROWNO; y++) {
        for (let x = 0; x < COLNO; x++) {
            const top = s.level.objects?.[x]?.[y];
            if (top) piles[`${x},${y}`] = chain(top, 'nexthere').map((o) => o.o_id);
            const m = s.level.monsters?.[x]?.[y];
            if (m) mongrid[`${x},${y}`] = m;
        }
    }
    const rooms = s.level.rooms ?? [];
    const subrooms = s.subrooms ?? [];
    const lst = lastseentyp_grid(s);
    const unexplored = G.GLYPH_UNEXPLORED_OFF ?? G.GLYPH_UNEXPLORED;
    const sections = {
        misc: {
            moves: s.moves, hero_seq: s.hero_seq, multi: s.multi,
            omoves: first(s.svo?.omoves, s.omoves),
            timer_id: s.svt?.timer_id, tune: first(s.svt?.tune, s.tune),
            inv_pos: first(s.svi?.inv_pos, s.inv_pos),
            plname: first(s.svp?.plname, s.plname), pl_character: first(s.svp?.pl_character, s.pl_character),
            pl_fruit: first(s.svp?.pl_fruit, s.pl_fruit),
            oracle_cnt: s.svo?.oracle_cnt, wreserve: s.svw?.wreserve, wtreserved: s.svw?.wtreserved,
            bases: first(s.svb?.bases, s.bases),
            uball: s.uball, uchain: s.uchain, uwep: s.uwep, uswapwep: s.uswapwep, uquiver: s.uquiver,
            uarm: s.uarm, uarmc: s.uarmc, uarmh: s.uarmh, uarms: s.uarms, uarmg: s.uarmg, uarmf: s.uarmf,
            uarmu: s.uarmu, uamul: s.uamul, uleft: s.uleft, uright: s.uright, ublindf: s.ublindf,
            unweapon: s.unweapon,
            xlock: first(s.gx?.xlock, s.xlock),
            killer: first(s.svk?.killer, s.killer),
            quest_status: first(s.svq?.quest_status, s.quest_status),
            spl_book: first(s.svs?.spl_book, s.spl_book),
        },
        u: s.u,
        flags: s.flags,
        iflags: s.iflags,
        // The port keeps context.engraving.nextc as the rest of text from
        // C's nextc (js/engrave.js); the oracle writes C's index.
        context: { ...s.context, engraving: { ...s.context.engraving,
            nextc: s.context.engraving?.nextc == null ? null
                : s.context.engraving.text.length - s.context.engraving.nextc.length } },
        youmonst: s.youmonst,
        monsters,
        objects,
        piles,
        mongrid,
        // The port keeps C's roomnoidx, which sort_rooms() leaves stale, as
        // created_roomnoidx (js/mklev.js add_room()); roomnoidx is the slot.
        rooms: { nroom: s.level.nroom, nsubroom: s.nsubroom,
            rooms: rooms.slice(0, s.level.nroom).map(roomView),
            subrooms: subrooms.slice(0, s.nsubroom).map(roomView) },
        // The port keeps the vl union's members on the trap itself.
        traps: first(s.level.traps, chain(s.gf?.ftrap, 'ntrap')).map((t) => ({ ...t,
            vl: liveVl(t.ttyp, { v_launch_otyp: t.launch_otyp, v_launch2: t.launch2,
                v_conjoined: t.conjoined, v_tnote: t.tnote }) })),
        engr: chain(s.head_engr, 'nxt_engr'),
        // A level the hero has left keeps its batch as an array
        // (savedLevelState()).
        timers: list(s.gt?.timer_base, 'next'),
        lights: list(s.gl?.light_base, 'next'),
        level: {
            flags: s.level.flags, stairs: chain(s.stairs, 'next'),
            updest: first(s.svu?.updest, s.updest), dndest: first(s.svd?.dndest, s.dndest),
            exclusion_zones: list(s.exclusion_zones, 'next'),
            damagelist: chain(s.level.damagelist, 'next'),
            bonesinfo: chain(s.level.bonesinfo, 'next'),
            doorindex: s.level.doorindex, doors: (s.level.doors ?? []).slice(0, s.level.doorindex),
            xmin: first(s.svx?.xmin, s.xmin), xmax: first(s.svx?.xmax, s.xmax),
            ymin: first(s.svy?.ymin, s.ymin), ymax: first(s.svy?.ymax, s.ymax),
            n_regions: first(s.svn?.n_regions, s.level.regions?.length),
        },
        'loc.glyph': locColumn(s, (l) => first(l.glyph, l.remembered_glyph?.glyph, unexplored)),
        'loc.typ': locColumn(s, (l) => l.typ),
        'loc.seenv': locColumn(s, (l) => l.seenv),
        'loc.flags': locColumn(s, (l) => l.flags),
        'loc.horizontal': locColumn(s, (l) => l.horizontal),
        'loc.lit': locColumn(s, (l) => l.lit),
        'loc.waslit': locColumn(s, (l) => l.waslit),
        'loc.roomno': locColumn(s, (l) => l.roomno),
        'loc.edge': locColumn(s, (l) => l.edge),
        'loc.candig': locColumn(s, (l) => l.candig),
        'loc.lastseentyp': locColumn(s, (l, x, y) => lst?.[x]?.[y]),
        dungeon: {
            n_dgns: first(s.svn?.n_dgns, s.n_dgns), dungeons: first(s.svd?.dungeons, s.dungeons),
            branches: list(first(s.svb?.branches, s.branches), 'next'),
            sp_levchn: list(first(s.svs?.sp_levchn, s.sp_levchn), 'next'),
            level_info: withoutFileBit(first(s.svl?.level_info, s.level_info)),
        },
        mapseen: list(s.svm?.mapseenchn, 'next'),
        mvitals: first(s.svm?.mvitals, s.mvitals),
        objknow: { disco: first(s.svd?.disco, s.disco), objects: s.objects },
        // Homes as js/livesnap.js CommandContextState() reads them.
        cmdctx: {
            bldrpush_oid: s.gb?.bldrpush_oid, bldrpushtime: s.gb?.bldrpushtime,
            noisetime: s.gn?.noisetime, far_noise: s.gf?.far_noise, wailmsg: s.wailmsg,
            followmsg: s.gf?.followmsg, oldcap: s.go?.oldcap, lastinvnr: s.lastinvnr,
            did_nothing_flag: s.did_nothing_flag, already_found_flag: s.already_found_flag,
            bhitpos: s.gb?.bhitpos, disintegested: s.gd?.disintegested, last_hider: s.gl?.last_hider,
            align_oldmoves: s.align_shift_static?.oldmoves,
            align_lev: s.align_shift_static?.lev?.dlevel ?? s.align_shift_static?.lev ?? null,
            save_hs: s.save_hs, saved_hs: s.saved_hs, pickmovetime: s.shk_pickmovetime,
        },
        // Each level worm as worm.c holds it: segments tail to head.
        extras: {
            regions: (s.level.regions ?? []).map(regionView),
            worms: (s.level.worms ?? []).flatMap((w, n) => (w && n ? [{ wormno: n, growtime: w.growtime,
                segments: w.segments }] : [])),
            fruits: chain(s.gf?.ffruit, 'nextf'),
            // track.c utrack[] has UTSZ (100) slots; the port's array holds
            // the ones written so far, and the rest are C's zeroed slots.
            track: s.track ? { utcnt: s.track.utcnt, utpnt: s.track.utpnt,
                utrack: Array.from({ length: 100 }, (_, i) => s.track.utrack[i] ?? { x: 0, y: 0 }) } : undefined,
        },
        // js/tty_message.js messageWindow(): the port's copy of the tty
        // message window; gt.toplines is state._ttyToplines and gp.prevmsg
        // state._ttyPreviousMessage.
        history: historyView(s),
        // js/nhlua.js nhl_gamestate()'s copies, under C's gg.gmst_* names.
        tutorial: { gmst_stored: s.gmst_stored ?? false, gmst_moves: s.gmst_moves ?? 0,
            gmst_ubak: s.gmst_ubak, gmst_invent: chain(s.gmst_invent, 'nobj'), gmst_disco: s.gmst_disco,
            gmst_mvitals: s.gmst_mvitals, gmst_spl_book: s.gmst_spl_book,
            // nhlib.lua's tutorial_events: js/mklev.js l_nhcore_init() makes
            // it with the hunger entry, which js/nhlua.js tutorial_turn()
            // clears when the event fires.
            tutorial_events: s.tutorial_events ? (s.tutorial_events.hunger ? 1 : 0) : null },
        // The option lists js/livesnap.js GameplayFlags() reads; the key
        // bindings are js/cmd.js's binding model.
        options: {
            apelist: chain(s.ga?.apelist, 'next'),
            plinemsg_types: chain(s.gp?.plinemsg_types, 'next'),
            menu_colorings: chain(s.gm?.menu_colorings, 'next'),
            cmdbinds: byKey((s.commandBindings?.bindings ?? []).map((b) => ({ key: b.key & 0xFF,
                userbind: b.userbind, param: b.param ?? null, command: b.command }))),
        },
        // js/nhlua.js keeps the tutorial's two callbacks as
        // state.tutorialCallbacks and the tutorial gates of
        // nhcore_call_available[] (the others it treats as available).
        script: {
            nh_lua_variables: s.tutorialCallbacks ? {
                _CB_cmd_before: s.tutorialCallbacks.cmd_before ? { tutorial_cmd_before: 1 } : {},
                _CB_end_turn: s.tutorialCallbacks.end_turn ? { tutorial_turn: 1 } : {},
            } : {},
            nhcore_call_available: [5, 6].map((i) => s.gl?.nhcore_call_available?.[i] ?? true),
            questlua: Boolean(s.questlua),
        },
        // cstate_rt.c sec_statics(): the globals and statics js/livesnap.js
        // exports that no other section holds, under the homes it reads.
        statics: {
            do_not_annoy: s._returnDoNotAnnoy ?? 0, ate_brains: s.ate_brains ?? 0,
            msgmv: s.elemental_clog_msgmv ?? 0, clockwise: Boolean(s.cleaverClockwise),
            whatdoes_once: Boolean(s._dowhatdoesAsked), mvl_change: s.mvl_change ?? 0,
            // zap.c wish_history[MAX_WISH_HISTORY], NULL in unused slots.
            wish_history: Array.from({ length: 20 }, (_, i) => s.wish_history?.[i] ?? null),
            wish_history_idx: s.wish_history_idx ?? 0,
            A_first_hint: s.ga?.A_first_hint ?? 0, A_second_hint: s.ga?.A_second_hint ?? 0,
            lua_ver_set: Boolean(s.gl?.lua_ver), mkot_trap_warn_count: s.mkot_trap_warn_count,
            oracle_flg: s.go?.oracle_flg, simple_options_help: s.gs?.simple_options_help,
            warn_obj_cnt: s.warn_obj_cnt, max_regions: s.level.max_regions ?? 0,
            catname: s.catname, dogname: s.dogname, horsename: s.horsename,
            preferred_pet: s.gp?.preferred_pet, ubirthday: s.ubirthday, uskin: s.uskin,
            a11y: s.a11y,
            // gx.xlock.door, a pointer into levl[][]: the square's coordinate.
            xlock_door: xlockDoor(s),
        },
        // The ISAAC64 contexts as the oracle writes them (hex words).
        rng: { core: isaacView(s.coreCtx), display: isaacView(s.displayCtx) },
        progress: {
            artiexist: s.artiexist, artidisco: s.artidisco,
            killers: chain(s.killer, 'next'),
            gamelog: s.gamelog,
        },
    };
    const roomIndex = new Map(rooms.map((r, i) => [r, i]));
    sections._ctx = { youmonst: s.youmonst, liveMon, liveObj, roomIndex };
    return sections;
}

// A level the hero has left, as js/save.js savelev() keeps it in
// game._savedLevels[ledger], dressed as a game state so jsSections() reads
// it as it reads the current level: no hero inventory or migration chains,
// gs.subrooms gathered from the rooms' sbrooms in slot order, and the
// level's own timer and light batches and used-up bill objects in place of
// the live chains. `stamp` holds its two timestamps as cstate_rt.c
// sec_level_stamp() names them: the port keeps a separate region stamp
// only after a restore (js/save.js, regionMoves).
export function savedLevelState(game, saved) {
    const nested = (r) => (r.sbrooms ?? []).slice(0, r.nsubrooms).flatMap((sub) => [sub, ...nested(sub)]);
    const subrooms = saved.level.rooms.slice(0, saved.level.nroom).flatMap(nested)
        .sort((a, b) => a.roomnoidx - b.roomnoidx);
    return { ...game, level: saved.level, stairs: saved.stairs, head_engr: saved.head_engr,
        lastseentyp: saved.lastseentyp, track: saved.track, updest: saved.updest, dndest: saved.dndest,
        exclusion_zones: saved.exclusion_zones ?? null, invent: null, gm: {},
        gb: { billobjs: saved.billobjs ?? null },
        gt: { ...game.gt, timer_base: saved.timers ?? [] },
        gl: { ...game.gl, light_base: saved.lights ?? [] },
        subrooms, nsubroom: subrooms.length, uball: null, uchain: null };
}

// cstate_rt.c sec_level_stamp() for a level the hero has left.
export const savedLevelStamp = (saved) => ({ omoves: saved.omoves, regionMoves: saved.regionMoves ?? saved.omoves });
