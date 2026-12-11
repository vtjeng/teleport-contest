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

const COLNO = 80;
const ROWNO = 21;

// The dump's sections this overlay writes, by scope. 'entities' is the
// level's monsters and objects with their chains and square indexes.
export const SCOPES = {
    core: ['entities', 'u', 'youmonst', 'misc.refs', 'rng'],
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
        if (Array.isArray(js) || ArrayBuffer.isView(js)) {
            const out = js;
            for (let i = 0; i < out.length; i++) out[i] = i < c.length ? c.charCodeAt(i) : 0;
            return out;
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
export function overlay(game, C, { scrub: doScrub = false, scopes = SCOPES.core, skipRng = false, skipEntityWrite = false } = {}) {
    const report = { created: [], dropped: [], unresolved: [], keptFromPort: [] };
    const keptOmonst = new Map();
    const { mons, objs } = portEntities(game);
    const roomIndex = new Map((game.level.rooms ?? []).map((r, i) => [r, i]));
    const cMon = new Map();
    const cObj = new Map();
    const ctx = {
        game, roomIndex,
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
    return report;
}
