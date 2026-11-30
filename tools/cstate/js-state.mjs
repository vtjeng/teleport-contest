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
export function cSections(name, value) {
    return name.startsWith('loc.') ? unrle(value) : value;
}

function locColumn(game, read) {
    const out = [];
    const locs = game.level.locations;
    for (let x = 0; x < COLNO; x++) for (let y = 0; y < ROWNO; y++) out.push(read(locs[x][y], x, y));
    return out;
}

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
        context: s.context,
        youmonst: s.youmonst,
        monsters,
        objects,
        piles,
        mongrid,
        rooms: { nroom: s.level.nroom, nsubroom: s.nsubroom, rooms: rooms.slice(0, s.level.nroom),
            subrooms: subrooms.slice(0, s.nsubroom) },
        traps: first(s.level.traps, chain(s.gf?.ftrap, 'ntrap')),
        engr: chain(s.head_engr, 'nxt_engr'),
        timers: chain(s.gt?.timer_base, 'next'),
        lights: chain(s.gl?.light_base, 'next'),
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
            level_info: first(s.svl?.level_info, s.level_info),
        },
        mapseen: list(s.svm?.mapseenchn, 'next'),
        mvitals: first(s.svm?.mvitals, s.mvitals),
        objknow: { disco: first(s.svd?.disco, s.disco), objects: s.objects },
    };
    const roomIndex = new Map(rooms.map((r, i) => [r, i]));
    sections._ctx = { youmonst: s.youmonst, liveMon, liveObj, roomIndex };
    return sections;
}
