// Compare one C value from the oracle's dump with the port's value at the
// same place, appending each difference to `diffs` as
//   { path, at, kind, c, js }
// where `path` generalises array indices and entity ids to [] and `at` is
// the concrete place. `kind` is
//   'value'          both sides have a value and they differ;
//   'js-missing'     the port has no value (undefined) where C's is not 0,
//                    null or empty;
//   'js-undefined'   the port has no value where C's is 0, null or empty
//                    (a reader that defaults it reads the same);
//   'only-c' / 'only-js'   an entity (monster, object) on one side only.
//
// The C side is the template: each member C wrote is looked up by the same
// name on the port's object. Value forms the two sides spell differently
// are made equal here, and only here:
//   - a C integer equals a JS boolean of the same truth value (bit-fields
//     and booleans), and a one-character JS string of that character code
//     (a C `char` the port keeps as a string);
//   - a C string (a char array) equals a JS string, ignoring trailing NULs,
//     or a JS array of character codes;
//   - a C reference "mon:<m_id>", "obj:<o_id>", "trap:<x>,<y>" or
//     "mon:you" equals the JS object it names; a C permonst index equals a
//     JS permonst (its pmidx), and a C room index a JS room object;
//   - C null equals JS null, undefined or ''.
const show = (v) => {
    if (v === undefined) return 'undefined';
    if (typeof v === 'object' && v !== null) {
        if ('m_id' in v) return `{monster m_id ${v.m_id}}`;
        if ('o_id' in v) return `{object o_id ${v.o_id}}`;
    }
    try {
        const t = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? Number(x) : x));
        return t === undefined ? String(v) : t.length > 160 ? `${t.slice(0, 160)}...` : t;
    } catch { return String(v); }
};

function jsRef(v, ctx) {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'object') return v;
    if (v === ctx.youmonst) return 'mon:you';
    if ('m_id' in v && 'mx' in v) return ctx.liveMon.has(v) ? `mon:${v.m_id}` : 'mon:dangling';
    if ('o_id' in v && 'otyp' in v) return ctx.liveObj.has(v) ? `obj:${v.o_id}` : 'obj:dangling';
    if ('tx' in v && 'ttyp' in v) return `trap:${v.tx},${v.ty}`;
    if ('end1' in v && 'id' in v) return v.id; // a branch: C writes its id
    return v;
}

const isDefault = (c) => c === 0 || c === null || c === '' || (Array.isArray(c) && c.every(isDefault))
    || (typeof c === 'object' && c !== null && !Array.isArray(c) && Object.values(c).every(isDefault));

function push(diffs, path, at, kind, c, js) {
    diffs.push({ path, at, kind, c: show(c), js: show(js) });
}

const REF = /^(mon|obj|trap):/;

export function compareValue(c, js, path, diffs, ctx, at = path) {
    if (/^((departed|retained|restored)\.)?(monsters|objects)$/.test(path)) return compareEntities(c, js, path, diffs, ctx);
    if (js === undefined) {
        push(diffs, path, at, isDefault(c) ? 'js-undefined' : 'js-missing', c, js);
        return;
    }
    if (c === null) {
        const r = jsRef(js, ctx);
        if (r === null || r === '' || r === 0 || r === false) return;
        push(diffs, path, at, 'value', c, js);
        return;
    }
    if (typeof c === 'string') {
        // eshk.bill_p at bill[0]; the port holds the bill array itself.
        if (c === 'bill' && Array.isArray(js)) return;
        if (REF.test(c)) {
            const r = jsRef(js, ctx);
            if (r !== c) push(diffs, path, at, 'value', c, r && typeof r === 'object' ? js : r);
            return;
        }
        let j = js;
        if (Array.isArray(js) || ArrayBuffer.isView(js)) {
            j = '';
            for (const ch of js) {
                if (!ch) break;
                j += typeof ch === 'string' ? ch : String.fromCharCode(ch);
            }
        } else if (typeof js === 'number') j = js ? String.fromCharCode(js) : '';
        if (typeof j !== 'string') { push(diffs, path, at, 'value', c, js); return; }
        const nul = j.indexOf('\0');
        if (nul >= 0) j = j.slice(0, nul);
        // C writes a character above 0x7e as \u00XX of its byte.
        if (j !== c) push(diffs, path, at, 'value', c, js);
        return;
    }
    if (typeof c === 'number') {
        let j = js;
        if (typeof js === 'object' && js !== null && ('end1' in js || 'm_id' in js)) j = jsRef(js, ctx);
        if (typeof js === 'boolean') j = Number(js);
        else if (typeof js === 'bigint') j = Number(js);
        else if (typeof js === 'string') j = js.length === 1 ? js.charCodeAt(0) : js === '' ? 0 : js;
        else if (js === null) j = 0;
        else if (typeof js === 'object') {
            if ('pmidx' in js) j = js.pmidx;
            else if (ctx.roomIndex.has(js)) j = ctx.roomIndex.get(js);
            // A subroom: its svr.rooms[] slot is its roomnoidx.
            else if ('roomnoidx' in js && 'sbrooms' in js) j = js.roomnoidx;
        }
        // A C unsigned 32-bit value (mstrategy) the port keeps signed.
        if (typeof j === 'number' && j < 0 && c >= 2 ** 31 && (j >>> 0) === c) return;
        if (j !== c) push(diffs, path, at, 'value', c, js);
        return;
    }
    if (Array.isArray(c)) {
        const isArr = Array.isArray(js) || ArrayBuffer.isView(js);
        if (!isArr) {
            // A C array the port keeps as an object keyed by index.
            if (js && typeof js === 'object') {
                c.forEach((v, i) => compareValue(v, js[i], `${path}[]`, diffs, ctx, `${at}[${i}]`));
                return;
            }
            push(diffs, path, at, 'value', c, js);
            return;
        }
        c.forEach((v, i) => compareValue(v, js[i], `${path}[]`, diffs, ctx, `${at}[${i}]`));
        return;
    }
    if (typeof c === 'object') {
        // struct attribs { schar a[A_MAX]; }, which the port keeps as the
        // bare array.
        const keys = Object.keys(c);
        if (keys.length === 1 && keys[0] === 'a' && Array.isArray(js)) {
            compareValue(c.a, js, `${path}.a`, diffs, ctx, `${at}.a`);
            return;
        }
        if (js === null || typeof js !== 'object') { push(diffs, path, at, isDefault(c) ? 'js-undefined' : 'value', c, js); return; }
        for (const k of Object.keys(c)) compareValue(c[k], js[k], `${path}.${k}`, diffs, ctx, `${at}.${k}`);
        return;
    }
    push(diffs, path, at, 'value', c, js);
}

// Monsters and objects: match the two sides' entries by m_id / o_id, then
// compare the chain each is on (_at), its place in it (_i) and its members.
function compareEntities(c, js, path, diffs, ctx) {
    const idOf = path.endsWith('monsters') ? (e) => e._.m_id : (e) => e._.o_id;
    const jsById = new Map(js.map((e) => [idOf(e), e]));
    const seen = new Set();
    for (const ce of c) {
        const id = idOf(ce);
        const je = jsById.get(id);
        seen.add(id);
        if (!je) { push(diffs, `${path}`, `${path}[${id}]`, 'only-c', `${ce._at}`, undefined); continue; }
        if (ce._at !== je._at) push(diffs, `${path}._at`, `${path}[${id}]._at`, 'value', ce._at, je._at);
        else if (ce._i !== je._i) push(diffs, `${path}._i`, `${path}[${id}]._i`, 'value', ce._i, je._i);
        for (const k of Object.keys(ce._))
            compareValue(ce._[k], je._[k], `${path}.${k}`, diffs, ctx, `${path}[${id}].${k}`);
    }
    for (const je of js) {
        if (!seen.has(idOf(je))) push(diffs, `${path}`, `${path}[${idOf(je)}]`, 'only-js', undefined, je._at);
    }
}
