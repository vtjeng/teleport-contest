// Write C's state, as the hidden-state oracle dumps it at a command
// boundary (cstate_rt.c), over the port's live game, so the port continues
// from C's state instead of its own.
//
//   overlay(game, C, { scrub, sections })
//
// C is the dump's sections at one boundary (every section carried forward,
// as a reader of the dump keeps them). The port keeps most of C's state
// under C's member names (tools/cstate/js-state.mjs), so the overlay walks
// C's value as the template and writes each member onto the port's object
// of the same name, in the JS type the port's value already has
// (writeValue() reverses compare-value.mjs's equivalences). Monsters and
// objects are matched by m_id / o_id: the port's own object keeps its
// identity, so references held elsewhere (timers, light sources, the
// context) stay valid; an entity only C has is made with the port's
// allocator; one only the port has is unlinked. Every chain is then relinked
// in C's order and the two square indexes rebuilt from C's.
//
// With `scrub`, each in-scope entity is first reset to the allocator's
// zero state (newMonster() / newObject()), so that nothing the port held
// survives unless C's dump supplies it: the test of the overlay's
// completeness on a recording the port already matches.
//
// SECTIONS lists what the overlay writes. It is kept out of js/ so the
// scored sources do not change.
import { newMonster } from '../../js/monst.js';
import { newObject } from '../../js/mkobj.js';
import { remembered_glyph_from_presentation } from '../../js/display.js';
import * as G from '../../js/glyph_offsets.js';
import { create_region } from '../../js/region.js';
import { zero_room } from '../../js/mkroom.js';
import { MAXNROFROOMS } from '../../js/const.js';
import { S_cloud, S_poisoncloud } from '../../js/symbols.js';

const COLNO = 80;
const ROWNO = 21;

// The dump's sections this overlay writes, by scope. 'entities' is the
// level's monsters and objects with their chains and square indexes.
export const SCOPES = {
    core: ['entities', 'u', 'youmonst', 'misc.refs', 'rng'],
    wide: ['entities', 'u', 'youmonst', 'misc.refs', 'rng', 'wide'],
};

const REF = /^(mon|obj|trap):/u;

// The port's monster and object for every live entity, by id, walking the
// same chains as js-state.mjs jsSections().
function portEntities(game) {
    const mons = new Map();
    const objs = new Map();
    const objChain = (o) => {
        for (; o; o = o.nobj) {
            objs.set(o.o_id, o);
            if (o.cobj) objChain(o.cobj);
        }
    };
    const monChain = (m) => {
        for (const x of Array.isArray(m) ? m : chainOf(m, 'nmon')) {
            mons.set(x.m_id, x);
            objChain(x.minvent);
        }
    };
    monChain(game.level.monlist);
    monChain(game.gm?.migrating_mons);
    monChain(game.gm?.mydogs);
    objChain(game.invent);
    objChain(game.level.objlist);
    objChain(game.level.buriedobjlist);
    objChain(game.gm?.migrating_objs);
    objChain(game.gb?.billobjs);
    for (const o of [game.uball, game.uchain]) if (o) objs.set(o.o_id, o);
    return { mons, objs };
}

function chainOf(first, next) {
    const out = [];
    for (let x = first; x; x = x[next]) out.push(x);
    return out;
}

// One C value written over the port's value `js` (its type template):
// returns the value to store. Objects and arrays are written in place so
// their identity is kept.
function writeValue(c, js, key, ctx) {
    if (c === null) {
        // A pointer C holds null; a char array is never null.
        return js && typeof js === 'object' && !Array.isArray(js) ? null : (js === undefined ? null : js === '' ? '' : null);
    }
    if (typeof c === 'string') {
        if (c === 'bill') return js; // eshk.bill_p at bill[0]: the port holds the bill array.
        if (REF.test(c)) return ctx.resolve(c, js);
        // A char array.
        if (ArrayBuffer.isView(js)) {
            for (let i = 0; i < js.length; i++) js[i] = i < c.length ? c.charCodeAt(i) : 0;
            return js;
        }
        if (Array.isArray(js)) {
            // The port keeps some char arrays as one-character strings
            // (flags.end_disclose), and some as their used bytes only
            // (flags.pickup_types, empty for "all"); a NUL-padded fixed
            // buffer keeps its length.
            const chars = typeof js[0] === 'string';
            const fixed = js.length > 0 && js.length >= c.length && (js.at(-1) === 0 || js.at(-1) === '\0');
            const n = fixed ? js.length : c.length;
            js.length = n;
            for (let i = 0; i < n; i++) {
                const code = i < c.length ? c.charCodeAt(i) : 0;
                js[i] = chars ? String.fromCharCode(code) : code;
            }
            return js;
        }
        if (typeof js === 'number') return c.length ? c.charCodeAt(0) : 0;
        return c;
    }
    if (typeof c === 'number') {
        if (typeof js === 'boolean') return Boolean(c);
        if (typeof js === 'bigint') return BigInt(c);
        if (typeof js === 'string') return c ? String.fromCharCode(c) : '';
        if (key === 'data') return ctx.game.mons[c];
        if (js && typeof js === 'object') {
            if ('pmidx' in js) return ctx.game.mons[c];
            if ('end1' in js) return ctx.branch(c) ?? js;
            if (ctx.roomIndex.has(js)) return ctx.game.level.rooms[c];
        }
        // A C unsigned 32-bit value the port keeps signed (mstrategy).
        if (c >= 2 ** 31 && c < 2 ** 32 && (key === 'mstrategy' || (typeof js === 'number' && js < 0))) return c | 0;
        return c;
    }
    if (Array.isArray(c)) {
        if (Array.isArray(js) || ArrayBuffer.isView(js)) {
            for (let i = 0; i < c.length; i++) js[i] = writeValue(c[i], js[i], key, ctx);
            return js;
        }
        if (js && typeof js === 'object') {
            c.forEach((v, i) => { js[i] = writeValue(v, js[i], key, ctx); });
            return js;
        }
        return c.map((v) => writeValue(v, undefined, key, ctx));
    }
    if (typeof c === 'object') {
        const keys = Object.keys(c);
        // struct attribs { schar a[A_MAX]; }, which the port keeps as the
        // bare array.
        if (keys.length === 1 && keys[0] === 'a' && Array.isArray(js)) return writeValue(c.a, js, 'a', ctx);
        const out = js && typeof js === 'object' ? js : {};
        for (const k of keys) {
            if (k === 'bill' && Array.isArray(c[k]) && typeof c.billct === 'number') {
                // eshk.bill[BILLSZ]: the port keeps the billct live entries.
                const live = c[k].slice(0, c.billct);
                out[k] = writeValue(live, Array.isArray(out[k]) ? out[k].slice(0, live.length) : undefined, k, ctx);
                continue;
            }
            out[k] = writeValue(c[k], out[k], k, ctx);
        }
        // eshk.bill_p at bill[0] (written "bill"): the port points it at the
        // bill array itself.
        if (c.bill_p === 'bill') out.bill_p = out.bill;
        return out;
    }
    return c;
}

// The zero state of a monster or object written over `x` in place, so that
// only what C's dump supplies survives.
function scrub(x, fresh) {
    for (const k of Object.keys(x)) if (!(k in fresh)) delete x[k];
    for (const [k, v] of Object.entries(fresh)) {
        x[k] = Array.isArray(v) ? v.map((e) => (e && typeof e === 'object' ? { ...e } : e)) : v;
    }
}

// Write C's dump `C` over `game`. Returns { created, dropped, portOnly }:
// the entities each side alone had, and the port members C does not dump.
export function overlay(game, C, { scrub: doScrub = false, scopes = SCOPES.core, skipRng = false, skipEntityWrite = false, skipParts = [] } = {}) {
    const report = { created: [], dropped: [], unresolved: [], keptFromPort: [], noHome: [] };
    const keptOmonst = new Map();
    const { mons, objs } = portEntities(game);
    const roomIndex = new Map((game.level.rooms ?? []).map((r, i) => [r, i]));
    const cMon = new Map();
    const cObj = new Map();
    const ctx = {
        game, roomIndex, unexplored: G.GLYPH_UNEXPLORED_OFF,
        remembered: remembered_glyph_from_presentation,
        resolve(c, js) {
            if (c === 'mon:you') return game.youmonst;
            if (c === 'mon:dangling' || c === 'obj:dangling') return js;
            const [kind, id] = [c.slice(0, 4), c.slice(4)];
            if (kind === 'mon:') {
                const m = cMon.get(Number(id)) ?? null;
                if (!m) report.unresolved.push(c);
                return m;
            }
            if (kind === 'obj:') {
                const o = cObj.get(Number(id)) ?? null;
                if (!o) report.unresolved.push(c);
                return o;
            }
            if (c.startsWith('trap:')) {
                const [x, y] = c.slice(5).split(',').map(Number);
                const t = (game.level.traps ?? []).find((tr) => tr.tx === x && tr.ty === y) ?? null;
                if (!t) report.unresolved.push(c);
                return t;
            }
            return js;
        },
        branch(id) {
            const b = game.svb?.branches ?? game.branches;
            const list = Array.isArray(b) ? b : chainOf(b, 'next');
            return list.find((x) => x.id === id);
        },
    };

    if (scopes.includes('entities')) {
        // Allocate (or take over) every entity before any member is written,
        // so a reference resolves whatever order the entries come in.
        for (const e of C.monsters) {
            const id = e._.m_id;
            let m = mons.get(id);
            if (!m) { m = newMonster({ m_id: id }); report.created.push(`mon:${id}`); }
            else if (doScrub) scrub(m, newMonster({ m_id: id }));
            cMon.set(id, m);
        }
        for (const e of C.objects) {
            const id = e._.o_id;
            let o = objs.get(id);
            if (!o) { o = newObject({ o_id: id }); report.created.push(`obj:${id}`); }
            else if (doScrub) {
                // oextra.omonst (a corpse's or statue's monster) is a
                // pointer to a monster on no chain, which the dump writes
                // as "mon:dangling": the one member the port keeps that
                // C's dump cannot supply.
                const omonst = o.oextra?.omonst;
                scrub(o, newObject({ o_id: id }));
                if (omonst) keptOmonst.set(o, omonst);
            }
            cObj.set(id, o);
        }
        // uball and uchain can be off every chain (a ball left behind on
        // another level is on its floor chain; a chain is only placed).
        for (const r of [C.misc?.uball, C.misc?.uchain]) {
            if (typeof r === 'string' && r.startsWith('obj:') && !cObj.has(Number(r.slice(4)))) {
                const o = objs.get(Number(r.slice(4)));
                if (o) cObj.set(o.o_id, o);
            }
        }
        for (const [id] of mons) if (!cMon.has(id)) report.dropped.push(`mon:${id}`);
        for (const [id] of objs) if (!cObj.has(id)) report.dropped.push(`obj:${id}`);

        // skipEntityWrite (a control): the entities stay as scrub() left them.
        for (const e of skipEntityWrite ? [] : C.monsters) writeValue(e._, cMon.get(e._.m_id), 'monst', ctx);
        for (const e of skipEntityWrite ? [] : C.objects) writeValue(e._, cObj.get(e._.o_id), 'obj', ctx);
        for (const [o, omonst] of keptOmonst) {
            if (o.oextra && o.oextra.omonst === undefined) { o.oextra.omonst = omonst; report.keptFromPort.push(`obj:${o.o_id}.oextra.omonst`); }
        }

        // Chains, in C's order: nmon / nobj links and their heads; v is the
        // union obj.where selects (nexthere for a floor object, the
        // container or the carrying monster).
        const byChain = new Map();
        for (const e of [...C.monsters, ...C.objects]) {
            if (!byChain.has(e._at)) byChain.set(e._at, []);
            byChain.get(e._at)[e._i] = e;
        }
        for (const m of cMon.values()) m.minvent = null;
        for (const o of cObj.values()) { o.cobj = null; o.v = null; }
        const link = (entries, next, lookup) => {
            const nodes = entries.filter(Boolean).map(lookup);
            nodes.forEach((n, i) => { n[next] = nodes[i + 1] ?? null; });
            return nodes[0] ?? null;
        };
        const monHead = (at) => link(byChain.get(at) ?? [], 'nmon', (e) => cMon.get(e._.m_id));
        const objHead = (at) => link(byChain.get(at) ?? [], 'nobj', (e) => cObj.get(e._.o_id));
        game.level.monlist = monHead('fmon');
        game.gm ??= {};
        game.gm.migrating_mons = monHead('migrating_mons');
        game.gm.mydogs = monHead('mydogs');
        game.invent = objHead('invent');
        game.level.objlist = objHead('fobj');
        game.level.buriedobjlist = objHead('buriedobjlist');
        game.gm.migrating_objs = objHead('migrating_objs');
        game.gb ??= {};
        game.gb.billobjs = objHead('billobjs');
        for (const [at] of byChain) {
            let m = /^minvent:(\d+)$/u.exec(at);
            if (m) {
                const owner = cMon.get(Number(m[1]));
                owner.minvent = objHead(at);
                for (let o = owner.minvent; o; o = o.nobj) o.v = owner;
                continue;
            }
            m = /^in:(\d+)$/u.exec(at);
            if (m) {
                const box = cObj.get(Number(m[1]));
                box.cobj = objHead(at);
                for (let o = box.cobj; o; o = o.nobj) o.v = box;
            }
        }
        // The square indexes: svl.level.monsters[][] and objects[][] with
        // each pile's nexthere (obj.v) links.
        for (let x = 0; x < COLNO; x++) {
            for (let y = 0; y < ROWNO; y++) {
                game.level.monsters[x][y] = null;
                game.level.objects[x][y] = null;
            }
        }
        for (const [xy, r] of Object.entries(C.mongrid ?? {})) {
            const [x, y] = xy.split(',').map(Number);
            game.level.monsters[x][y] = ctx.resolve(r, null);
        }
        for (const [xy, ids] of Object.entries(C.piles ?? {})) {
            const [x, y] = xy.split(',').map(Number);
            const pile = ids.map((id) => cObj.get(id));
            pile.forEach((o, i) => { o.v = pile[i + 1] ?? null; });
            game.level.objects[x][y] = pile[0] ?? null;
        }
    }

    if (scopes.includes('u')) writeValue(C.u, game.u, 'you', ctx);
    if (scopes.includes('youmonst')) writeValue(C.youmonst, game.youmonst, 'monst', ctx);
    if (scopes.includes('misc.refs')) {
        for (const k of ['uball', 'uchain', 'uwep', 'uswapwep', 'uquiver', 'uarm', 'uarmc', 'uarmh', 'uarms',
            'uarmg', 'uarmf', 'uarmu', 'uamul', 'uleft', 'uright', 'ublindf']) {
            game[k] = C.misc[k] === null ? null : ctx.resolve(C.misc[k], game[k]);
        }
    }
    if (scopes.includes('rng') && !skipRng) {
        const word = (s) => BigInt.asUintN(64, BigInt(`0x${s}`));
        for (const [name, ctxName] of [['core', 'coreCtx'], ['display', 'displayCtx']]) {
            const x = C.rng[name];
            Object.assign(game[ctxName], { n: x.n, a: word(x.a), b: word(x.b), c: word(x.c),
                r: x.r.map(word), m: x.m.map(word) });
        }
    }
    if (scopes.includes('wide')) writeWide(game, C, ctx, report, new Set(skipParts));
    return report;
}

// Where the port keeps a value C keeps in one of its global structs: the
// first of these containers holding a member of that name.
const homes = (game) => [game, game.svt, game.svi, game.svp, game.svo, game.svw, game.svb, game.gx,
    game.svk, game.svq, game.svs, game.gb, game.gn, game.gf, game.go, game.gd, game.gl, game.gw];
function writeHome(game, key, c, ctx, report) {
    const box = homes(game).find((h) => h && Object.hasOwn(h, key));
    if (!box) {
        if (c !== 0 && c !== null && c !== '') report.noHome.push(key);
        return;
    }
    box[key] = writeValue(c, box[key], key, ctx);
}

// A C chain written as a list of the port's nodes: each C entry over the
// port node `match` finds (or a new one), in C's order.
function writeList(cList, portList, match, ctx, key) {
    return cList.map((c) => {
        const node = portList.find((n) => match(n, c)) ?? {};
        return writeValue(c, node, key, ctx);
    });
}
const linkList = (nodes, next) => {
    nodes.forEach((n, i) => { n[next] = nodes[i + 1] ?? null; });
    return nodes[0] ?? null;
};
const listOf = (v, next) => (Array.isArray(v) ? v : chainOf(v, next));
const unrle = (pairs) => {
    const out = [];
    for (let i = 0; i < pairs.length; i += 2) for (let n = 0; n < pairs[i + 1]; n++) out.push(pairs[i]);
    return out;
};

const LOC_FIELDS = ['typ', 'seenv', 'flags', 'horizontal', 'lit', 'waslit', 'roomno', 'edge', 'candig'];

// Every other section the dump writes for the hero's level and the game,
// each into the port's home for it (js-state.mjs jsSections() says where).
// Left to the port: rooms, regions, the dungeon's branches and special
// levels, the option lists, script and tutorial state.
function writeWide(game, C, ctx, report, skip) {
    const part = (name, write) => { if (!skip.has(name)) write(); };
    const L = game.level;
    part('misc', () => {
    // misc: scalars in their homes (the worn-slot refs are 'misc.refs').
    for (const [k, v] of Object.entries(C.misc)) {
        if (/^u(ball|chain|wep|swapwep|quiver|arm[cshgfu]?|amul|left|right|blindf)$/u.test(k)) continue;
        // svk.killer is written with its chain from `progress` below.
        if (['plname', 'pl_character', 'pl_fruit', 'wreserve', 'wtreserved', 'omoves', 'bases', 'killer'].includes(k)) continue;
        // js/lock.js xlockContext() makes game.xlock on first use.
        if (k === 'xlock') { game.xlock = writeValue(v, game.xlock ?? {}, k, ctx); continue; }
        if (k === 'inv_pos' && !v.x && !v.y) continue;
        writeHome(game, k, v, ctx, report);
    }
    });
    part('flags', () => {
    writeValue(C.flags, game.flags, 'flag', ctx);
    });
    part('iflags', () => {
    writeValue(C.iflags, game.iflags, 'instance_flags', ctx);
    });
    part('context', () => {
    // context.engraving.nextc: C's index into text; the port keeps the rest
    // of text from there (js/engrave.js).
    const { engraving, ...context } = C.context;
    writeValue(context, game.context, 'context_info', ctx);
    const { nextc, ...eng } = engraving;
    game.context.engraving = writeValue(eng, game.context.engraving ?? {}, 'engraving', ctx);
    game.context.engraving.nextc = nextc === null ? null : game.context.engraving.text.slice(nextc);
    });
    part('cmdctx', () => {
    // cmdctx: each in its home (js-state.mjs jsSections() cmdctx).
    for (const [k, v] of Object.entries(C.cmdctx)) {
        if (k === 'align_oldmoves') { (game.align_shift_static ??= { oldmoves: 0, lev: null }).oldmoves = v; continue; }
        if (k === 'align_lev') {
            if (v === null) { if (game.align_shift_static) game.align_shift_static.lev = null; }
            else if (!game.align_shift_static?.lev) report.noHome.push('cmdctx.align_lev');
            continue;
        }
        if (k === 'save_hs' || k === 'saved_hs') { game[k] = writeValue(v, game[k] ?? 0, k, ctx); continue; }
        if (k === 'pickmovetime') { game.shk_pickmovetime = v; continue; }
        writeHome(game, k, v, ctx, report);
    }
    });
    part('level', () => {
    // The level.
    writeValue(C.level.flags, L.flags, 'levelflags', ctx);
    L.doorindex = C.level.doorindex;
    L.doors = C.level.doors.map((d) => ({ x: d.x, y: d.y }));
    game.stairs = linkList(writeList(C.level.stairs, chainOf(game.stairs, 'next'),
        (n, c) => n.sx === c.sx && n.sy === c.sy, ctx, 'stairway'), 'next');
    const area = (d) => (Object.values(d).some(Boolean) ? { ...d } : {});
    game.updest = area(C.level.updest);
    game.dndest = area(C.level.dndest);
    for (const k of ['damagelist', 'bonesinfo']) {
        if (C.level[k].length || L[k]) L[k] = linkList(writeList(C.level[k], chainOf(L[k], 'next'), () => false, ctx, k), 'next');
    }
    if (C.level.exclusion_zones.length || game.exclusion_zones) {
        game.exclusion_zones = linkList(C.level.exclusion_zones.map((z) => writeValue(z, {}, 'exclusion_zone', ctx)), 'next');
    }
    });
    part('rooms', () => {
        // svr.rooms[] and gs.subrooms[], which C allocates as one array
        // (decl.h rooms[(MAXNROFROOMS + 1) * 2]), so a room pointer's index
        // past MAXNROFROOMS names a subroom. The port keeps C's roomnoidx
        // of a main room, which sort_rooms() leaves stale, as
        // created_roomnoidx, and its slot as roomnoidx (js/mklev.js
        // add_room()); a subroom's roomnoidx is C's.
        const R = C.rooms;
        const SUB = MAXNROFROOMS + 1;
        const rooms = R.rooms.map((r, i) => {
            const old = L.rooms?.[i];
            return old && old.hx !== -1 ? old : { ...zero_room() };
        });
        const subs = R.subrooms.map((r, i) => game.subrooms?.[i] ?? { ...zero_room() });
        const byIndex = (n) => (n >= SUB ? subs[n - SUB] : rooms[n]) ?? null;
        const fill = (node, r, slot) => {
            const { sbrooms, roomnoidx, ...rest } = r;
            writeValue(rest, node, 'mkroom', ctx);
            node.sbrooms = sbrooms.slice(0, r.nsubrooms).map(byIndex);
            if (slot === null) node.roomnoidx = roomnoidx;
            else {
                node.roomnoidx = slot;
                node.created_roomnoidx = roomnoidx;
            }
            return node;
        };
        R.rooms.forEach((r, i) => fill(rooms[i], r, i));
        R.subrooms.forEach((r, i) => fill(subs[i], r, null));
        L.rooms = R.nroom ? [...rooms, { hx: -1 }] : [];
        L.nroom = R.nroom;
        game.subrooms = subs;
        game.nsubroom = R.nsubroom;
    });
    part('map', () => {
    // The map: each square's members, its remembered glyph, lastseentyp.
    for (const f of LOC_FIELDS) {
        const col = unrle(C[`loc.${f}`]);
        for (let x = 0; x < COLNO; x++) {
            for (let y = 0; y < ROWNO; y++) {
                const loc = L.locations[x][y];
                loc[f] = writeValue(col[x * ROWNO + y], loc[f], f, ctx);
            }
        }
    }
    const glyphs = unrle(C['loc.glyph']);
    const lst = unrle(C['loc.lastseentyp']);
    const grid = game.lastseentyp;
    for (let x = 0; x < COLNO; x++) {
        for (let y = 0; y < ROWNO; y++) {
            const g = glyphs[x * ROWNO + y];
            const loc = L.locations[x][y];
            if (g === ctx.unexplored) loc.remembered_glyph = undefined;
            else if (loc.remembered_glyph?.glyph !== g) loc.remembered_glyph = ctx.remembered({ glyph: g });
            if (grid) grid[x][y] = lst[x * ROWNO + y];
        }
    }
    });
    part('traps', () => {
    // Traps: the port keeps the vl union's members on the trap.
    L.traps = C.traps.map((t) => {
        const node = (L.traps ?? []).find((n) => n.tx === t.tx && n.ty === t.ty)
            ?? { vl: {}, launch: { x: -1, y: -1 }, dst: { dnum: -1, dlevel: -1 }, teledest: { x: -1, y: -1 } };
        const { vl, ...rest } = t;
        writeValue(rest, node, 'trap', ctx);
        Object.assign(node, { launch_otyp: vl.v_launch_otyp, launch2: { ...vl.v_launch2 },
            conjoined: vl.v_conjoined, tnote: vl.v_tnote });
        return node;
    });
    });
    part('engr', () => {
    game.head_engr = linkList(writeList(C.engr, chainOf(game.head_engr, 'nxt_engr'),
        (n, c) => n.engr_x === c.engr_x && n.engr_y === c.engr_y, ctx, 'engr'), 'nxt_engr');
    });
    part('timers', () => {
    // Timers and light sources (refs resolve to the entities above).
    const timers = writeList(C.timers, listOf(game.gt.timer_base, 'next'), (n, c) => n.tid === c.tid, ctx, 'fe');
    game.gt.timer_base = Array.isArray(game.gt.timer_base) ? timers : linkList(timers, 'next');
    const lights = writeList(C.lights, listOf(game.gl.light_base, 'next'),
        (n, c) => n.x === c.x && n.y === c.y && n.type === c.type, ctx, 'ls_t');
    game.gl.light_base = Array.isArray(game.gl.light_base) ? lights : linkList(lights, 'next');
    });
    part('knowledge', () => {
    // Knowledge and progress.
    writeValue(C.mvitals, game.svm?.mvitals ?? game.mvitals, 'mvitals', ctx);
    // oc_*_minseen's unseen sentinel: C's ULONG_MAX (dumped as -1), the
    // port's MAX_SAFE_INTEGER (ignore.mjs).
    const unseen = (o) => ({ ...o,
        ...o.oc_buy_minseen === -1 ? { oc_buy_minseen: Number.MAX_SAFE_INTEGER } : {},
        ...o.oc_sell_minseen === -1 ? { oc_sell_minseen: Number.MAX_SAFE_INTEGER } : {} });
    writeValue(C.objknow.objects.map(unseen), game.objects, 'objclass', ctx);
    writeValue(C.objknow.disco, game.svd?.disco ?? game.disco, 'disco', ctx);
    });
    part('dungeon', () => {
    const li = game.svl?.level_info ?? game.level_info;
    C.dungeon.level_info.forEach((c, i) => {
        if (li[i] || c.flags) li[i] = writeValue(c, li[i] ?? {}, 'linfo', ctx);
    });
    writeValue(C.dungeon.dungeons, game.dungeons, 'dungeon', ctx);
    });
    part('mapseen', () => {
    const ms = game.svm?.mapseenchn;
    if (Array.isArray(ms)) {
        const nodes = writeList(C.mapseen, ms, (n, c) => n.lev?.dnum === c.lev.dnum && n.lev?.dlevel === c.lev.dlevel, ctx, 'mapseen');
        ms.length = 0;
        ms.push(...nodes);
    }
    });
    part('progress', () => {
    writeValue(C.progress.artiexist, game.artiexist, 'artiexist', ctx);
    writeValue(C.progress.artidisco, game.artidisco, 'artidisco', ctx);
    game.gamelog = C.progress.gamelog.map((g) => ({ ...g }));
    // killers: svk.killer and its delayed chain.
    const killers = writeList(C.progress.killers, chainOf(game.killer, 'next'), () => false, ctx, 'kinfo');
    game.killer = linkList(killers, 'next') ?? game.killer;
    });
    part('extras', () => {
    // extras: the track, worms, fruits (regions are left to the port).
    const t = C.extras.track;
    game.track = { utcnt: t.utcnt, utpnt: t.utpnt,
        utrack: t.utrack.map((p) => ({ ...p })) }; // track.c utrack[UTSZ], as js/track.js initrack() makes it
    for (const w of C.extras.worms) L.worms[w.wormno] = { segments: w.segments.map((p) => ({ ...p })), growtime: w.growtime };
    // Regions (gas clouds): js/region.js create_region()'s shape. The port
    // reads C's callbacks[] indices as they are (callbackName()); it keeps
    // player_flags as two booleans (REG_HERO_INSIDE 1, REG_NOT_HEROS 2) and
    // the defsym its glyph wraps, which create_gas_cloud() picks by arg.
    L.regions = C.extras.regions.map((r, i) => {
        const old = L.regions?.[i];
        const keep = old && old.bounding_box.lx === r.bounding_box.lx && old.bounding_box.ly === r.bounding_box.ly;
        const cb = (f) => (f === -1 ? null : f);
        return Object.assign(keep ? old : create_region(), {
            bounding_box: { ...r.bounding_box }, rects: r.rects.map((q) => ({ ...q })), ttl: r.ttl,
            attach_2_u: Boolean(r.attach_2_u), attach_2_m: r.attach_2_m, enter_msg: r.enter_msg, leave_msg: r.leave_msg,
            expire_f: cb(r.expire_f), can_enter_f: cb(r.can_enter_f), enter_f: cb(r.enter_f),
            can_leave_f: cb(r.can_leave_f), leave_f: cb(r.leave_f), inside_f: cb(r.inside_f),
            hero_inside: Boolean(r.player_flags & 1), heros_fault: !(r.player_flags & 2),
            monsters: [...r.monsters], max_monst: Math.max(keep ? old.max_monst : 0, r.monsters.length),
            arg: r.arg, visible: Boolean(r.visible), glyph_cmap: r.arg > 0 ? S_poisoncloud : S_cloud });
    });
    game.gf.ffruit = linkList(C.extras.fruits.map((f) => {
        const node = chainOf(game.gf.ffruit, 'nextf').find((n) => n.fid === f.fid) ?? {};
        return Object.assign(node, { fname: f.fname, fid: f.fid });
    }), 'nextf');
    });
    // The tty message window and the message state around it.
    const h = C.history;
    const wt = game.wintty;
    const cw = wt?.wins?.[wt.messageWindow];
    part('history.ring', () => {
        if (cw && h.data) {
            // In place, in the port's types (an empty slot is null or '').
            cw.data = writeValue(h.data, cw.data ?? [], 'data', ctx);
            // wintty.h WIN_STOP (1): C clears it in tty_nhgetch() when the
            // next key is read, which is after the dump point; the port
            // clears it before its boundary, so C's set bit is not written.
            Object.assign(cw, { maxrow: h.maxrow, maxcol: h.maxcol, flags: h.flags & ~1 });
        }
    });
    part('history.toplines', () => { game._ttyToplines = h.toplines ?? ''; });
    part('history.prevmsg', () => { game._ttyPreviousMessage = h.prevmsg ?? ''; });
    part('history.toplin', () => { if (game.nhDisplay) game.nhDisplay.toplin = h.toplin; });
}
