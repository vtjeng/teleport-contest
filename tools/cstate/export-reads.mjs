// Which of the port's state the Livesnap writer reads, and whether the C
// state oracle compares each such value with C.
//
//   node tools/cstate/export-reads.mjs <cValues.json> <out.json> [--every N] <file.session.json>...
//
// <cValues.json> is a corpus run's merged.json (corpus.mjs), whose cValues
// lists every C member the oracle dumped, as a generalised path
// (`monsters[].mhp`). Each session is replayed through phase2-adapter.mjs;
// at every N-th command boundary (default 10) the port's state is read
// twice through a recording Proxy of `game`:
//
//   - by js/livesnap.js exportLivesnap(), as the adapter calls it: the
//     writer's reads, each attributed to the innermost FIELDS record writer
//     (a function in js/livesnap.js named after a FIELDS record) on the
//     stack;
//   - by js-state.mjs jsSections() and a walk of its sections along every
//     cValues path, as compare-value.mjs walks them: the oracle's reads.
//
// A read is named by the object it is made on and the member: a monster,
// object, trap, engraving, map square, room or permonst by its kind
// (MON.mhp, LOC.typ), any other object by the path it was first reached by
// from `game` (game.u.uhp, game.context.travel), with array indices as [].
// out.json lists each writer read with its count, the records that make it,
// and whether the oracle reads the same member ("compared"). A writer read
// the oracle never makes is state the export copies that no C comparison
// checks.
//
// Copies: an object spread or Object.assign() reads every member, and
// jsSections() spreads a few port objects (context, traps, regions,
// rooms). Such a read (getOwnPropertyDescriptor followed by get) counts as
// compared only when some C member has the same name.
//
// Reads js/livesnap.js makes on the imported `game` binding (gstate.js)
// instead of its `state` argument, or in callees that do, are not seen.
import fs from 'node:fs';
import path from 'node:path';

import { createSession } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import { exportLivesnap } from '../../js/livesnap.js';
import { launchConfig, memoryStorage } from '../../scripts/phase2-replay.mjs';
import { normalizeSession } from '../../frozen/session_loader.mjs';
import { jsSections } from './js-state.mjs';

const args = process.argv.slice(2);
let every = 10;
const ei = args.indexOf('--every');
if (ei >= 0) { every = Number(args[ei + 1]); args.splice(ei, 2); }
const [cValuesFile, outFile, ...files] = args;
if (!files.length) {
    console.error('usage: node tools/cstate/export-reads.mjs <cValues.json> <out.json> [--every N] <file.session.json>...');
    process.exit(2);
}
const cPaths = Object.keys(JSON.parse(fs.readFileSync(cValuesFile, 'utf8')).cValues);
const cLeafNames = new Set(cPaths.map((p) => p.split('.').at(-1).replace(/\[\]$/u, '')));

// The kind an object is named by, from members only it has.
function kindOf(o) {
    if (Array.isArray(o)) return null;
    if ('m_id' in o && 'mx' in o) return 'MON';
    if ('o_id' in o && 'otyp' in o) return 'OBJ';
    if ('ttyp' in o && 'tx' in o) return 'TRAP';
    if ('engr_type' in o && 'engr_x' in o) return 'ENGR';
    if ('typ' in o && 'seenv' in o) return 'LOC';
    if ('lx' in o && 'hy' in o && 'rtype' in o) return 'ROOM';
    if ('pmidx' in o && 'mlet' in o) return 'PM';
    return null;
}

// The name of each object that is not of a named kind: the path by which
// either tracker first reached it, shared by both, so that one object read
// by two routes (game.mvitals and game.svm.mvitals) has one name, and two
// objects holding the same C value have two.
const names = new WeakMap();

// A recording Proxy over `root`: reads.get(name) counts each read and the
// writers making it (attribute() names the writer).
function tracker(root, attribute) {
    const reads = new Map();
    const copyReads = new Map();
    const proxies = new WeakMap();
    const raws = new WeakSet();
    let lastDescriptor = null;
    const note = (map, name) => {
        let r = map.get(name);
        if (!r) { r = { n: 0, by: new Set() }; map.set(name, r); }
        r.n++;
        if (attribute) r.by.add(attribute());
    };
    const leaf = (v) => v === null || typeof v !== 'object' || ArrayBuffer.isView(v) || v instanceof Map
        || v instanceof Set || v instanceof WeakMap || v instanceof WeakSet || v instanceof Date
        || v instanceof RegExp || v instanceof Promise || v instanceof ArrayBuffer;
    function wrap(v, name) {
        if (leaf(v) || raws.has(v)) return v;
        let p = proxies.get(v);
        if (p) return p;
        if (!names.has(v)) names.set(v, kindOf(v) ?? name);
        const base = names.get(v);
        p = new Proxy(v, {
            get(t, k) {
                const val = Reflect.get(t, k, t);
                if (typeof k === 'symbol') return val;
                // A chain's repeated link (branches.next.next...) is one name.
                const member = `${base}.${/^\d+$/u.test(k) ? '[]' : k}`.replace(/(\.[\w$]+)(?:\1(?![\w$]))+/gu, '$1');
                const copy = lastDescriptor && lastDescriptor.t === t && lastDescriptor.k === k;
                lastDescriptor = null;
                if (typeof val === 'function') return val;
                // Only a value is a read: an object reached on the way to
                // its members is not.
                // A read past an array's end is not a value either.
                if (leaf(val) && !(val === undefined && Array.isArray(t))) note(copy ? copyReads : reads, member);
                const d = Object.getOwnPropertyDescriptor(t, k);
                if (d && !d.configurable && !d.writable) return val;
                return wrap(val, member);
            },
            getOwnPropertyDescriptor(t, k) {
                lastDescriptor = { t, k };
                return Reflect.getOwnPropertyDescriptor(t, k);
            },
            has(t, k) {
                if (typeof k !== 'symbol') note(reads, `${base}.${/^\d+$/u.test(k) ? '[]' : k}`);
                return Reflect.has(t, k);
            },
        });
        proxies.set(v, p);
        raws.add(p);
        return p;
    }
    return { proxy: wrap(root, 'game'), reads, copyReads };
}

// The innermost FIELDS record writer on the stack: a js/livesnap.js
// function whose name starts with a capital letter (HeroRecord,
// CommandContextState, ...), or the innermost livesnap.js function.
function writer() {
    const lines = new Error().stack.split('\n');
    let inner = null;
    for (const l of lines) {
        const m = /at (?:Object\.)?([\w$]+) \(.*\/js\/livesnap\.js/u.exec(l);
        if (!m) continue;
        inner ??= m[1];
        if (/^[A-Z]/u.test(m[1])) return m[1];
    }
    return inner ?? '?';
}

// Walk jsSections() output along one generalised C path, as
// compare-value.mjs does: sections first (some names hold a dot), entity
// lists through each entity's `_`, [] over every element.
const SECTIONS = ['loc.glyph', 'loc.typ', 'loc.seenv', 'loc.flags', 'loc.horizontal', 'loc.lit',
    'loc.waslit', 'loc.roomno', 'loc.edge', 'loc.candig', 'loc.lastseentyp'];
function walk(sections, cPath) {
    const sec = SECTIONS.find((s) => cPath === s || cPath.startsWith(`${s}.`))
        ?? cPath.split(/[.[]/u)[0];
    let rest = cPath.slice(sec.length).replace(/^\./u, '');
    let vals = [sections[sec]];
    if (sec === 'monsters' || sec === 'objects') {
        vals = (sections[sec] ?? []).map((e) => e._);
        rest = rest.replace(/^\[\]\.?/u, '');
    }
    for (const tok of rest ? rest.split('.') : []) {
        const name = tok.replace(/\[\]$/gu, '');
        const arrays = (tok.match(/\[\]/gu) ?? []).length;
        const next = [];
        for (const v of vals) {
            if (v === null || typeof v !== 'object') continue;
            // struct attribs { a[] }, which the port keeps as the bare array.
            let w = name && !(name === 'a' && Array.isArray(v)) ? [v[name]] : [v];
            for (let a = 0; a < arrays; a++) {
                w = w.flatMap((x) => (x && typeof x === 'object' ? Array.from(x, (_, i) => x[i]) : []));
            }
            next.push(...w);
        }
        vals = next;
    }
    // A C leaf the port keeps as an array (a char array) or as the object a
    // C reference names: compare-value.mjs reads its elements, or the
    // members that identify it.
    const touch = (v, depth) => {
        if (v === null || typeof v !== 'object' || depth > 3) return;
        if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) touch(v[i], depth + 1); return; }
        for (const k of ['m_id', 'o_id', 'pmidx', 'id', 'x', 'y']) touch(v[k], depth + 1);
    };
    for (const v of vals) touch(v, 0);
}

const writerReads = new Map();
const oracleReads = new Set();
const oracleCopyReads = new Set();
let boundaries = 0;
let errors = 0;
let differs = 0; // exports the proxy changed
const merge = (into, from) => {
    for (const [k, r] of from) {
        let m = into.get(k);
        if (!m) { m = { n: 0, by: new Set() }; into.set(k, m); }
        m.n += r.n;
        for (const b of r.by) m.by.add(b);
    }
};

for (const file of files) {
    const { segments } = normalizeSession(JSON.parse(fs.readFileSync(file, 'utf8')));
    const storage = memoryStorage();
    let n = 0;
    for (const segment of segments) {
        let session = null;
        try {
            const launch = launchConfig(segment, {});
            const opened = await createSession(launch, { storage });
            session = opened.session;
            let obs = opened.observation;
            const keys = [...(segment.moves || '')];
            for (let k = 0; ; k++) {
                if (obs.phase === 'command' && n++ % every === 0) {
                    boundaries++;
                    const w = tracker(game, writer);
                    const counters = { gameId: 'game:phase2-session', generation: 1, inputSequence: k, turns: game.moves };
                    try {
                        const traced = JSON.stringify(exportLivesnap(w.proxy, launch, counters));
                        if (traced !== JSON.stringify(exportLivesnap(game, launch, counters))) {
                            differs++;
                            if (differs < 5) console.error(`${file}:${k} the export under the proxy differs`);
                        }
                    } catch (err) {
                        errors++;
                        if (errors < 5) console.error(`${file}:${k} export under the proxy: ${err.stack}`);
                    }
                    merge(writerReads, w.reads);
                    merge(writerReads, w.copyReads);
                    const o = tracker(game, null);
                    const sections = jsSections(o.proxy);
                    for (const p of cPaths) walk(sections, p);
                    for (const name of o.reads.keys()) oracleReads.add(name);
                    for (const name of o.copyReads.keys()) oracleCopyReads.add(name);
                }
                if (obs.phase === 'terminal' || k >= keys.length) break;
                obs = await session.step(keys[k]);
            }
        } catch (err) {
            console.error(`${file}: ${err.stack ?? err}`);
        } finally {
            await session?.close();
        }
    }
    console.error(`${path.basename(file)}: ${boundaries} boundaries so far`);
}

const compared = (name) => oracleReads.has(name)
    || (oracleCopyReads.has(name) && cLeafNames.has(name.split('.').at(-1)));
const rows = [...writerReads].map(([name, r]) => ({ name, n: r.n, by: [...r.by].sort(), compared: compared(name) }))
    .sort((a, b) => Number(a.compared) - Number(b.compared) || a.name.localeCompare(b.name));
fs.writeFileSync(outFile, `${JSON.stringify({ boundaries, every, errors, differs, files: files.length,
    uncompared: rows.filter((r) => !r.compared).length, reads: rows }, null, 1)}\n`);
console.error(`${boundaries} boundaries, ${errors} export errors, ${differs} changed by the proxy; ${rows.length} members read, `
    + `${rows.filter((r) => !r.compared).length} never read by the oracle; wrote ${outFile}`);
