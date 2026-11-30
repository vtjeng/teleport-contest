// Generate the C field dumpers of the hidden-state oracle from clang's AST of
// the configured recorder tree's own headers.
//
//   clang -fsyntax-only -I../include -I../nhlua/lua/src -Xclang -ast-dump=json tu.c > ast.json
//   node gen-dumper.mjs ast.json > cstate_gen.c
//
// For each struct in ROOTS, and every struct or union they contain by value,
// the output has `static void cs_<tag>(const struct <tag> *p)`, which writes
// the struct as one JSON object keyed by its C member names (cstate_rt.c has
// the JSON writer it calls). A member is written by its type:
//
// - an integer, enum or bit-field: a JSON number;
// - a plain `char` array: a string cut at its first NUL (cs_chars);
// - any other array: a JSON array, element by element;
// - a struct or union by value: a nested object;
// - a pointer: the pointee's identity (POINTERS below), never an address.
//   A pointer to an extra-data struct (mextra, oextra, egd, ...) is followed.
//   Any other pointer is left out, and listed in the generated file's
//   header comment: the members the oracle does not cover.
//
// A union's pointer members are never followed, since which member is live
// depends on a discriminator; OVERRIDES writes the unions whose
// discriminator the dump knows (timer and light-source arguments).
import fs from 'node:fs';

const ROOTS = ['you', 'flag', 'instance_flags', 'context_info', 'monst', 'obj', 'mkroom', 'trap',
    'engr', 'fe', 'ls_t', 'mapseen', 'levelflags', 'stairway', 'dest_area', 'mvitals', 'q_score',
    'dungeon', 'branch', 's_level', 'linfo', 'xlock_s', 'bubble', 'cemetery', 'damage',
    'exclusion_zone', 'spell', 'objclass', 'artifact', 'kinfo', 'nhcoord'];

// Pointers written as the identity of what they point at; cstate_rt.c has
// each helper, which checks that the pointer is live before reading it.
const POINTERS = {
    'struct monst': 'cs_monref',
    'struct obj': 'cs_objref',
    'struct permonst': 'cs_pmref',
    'struct mkroom': 'cs_roomref',
    'struct trap': 'cs_trapref',
    'struct branch': 'cs_branchref',
};
// Pointers to data the pointer's owner alone holds: written in place.
const FOLLOW = new Set(['mextra', 'oextra', 'egd', 'epri', 'eshk', 'emin', 'edog', 'ebones']);
// Chain links: the dump writes each chain in order, so a link adds nothing.
const SKIP = new Set(['monst.nmon', 'obj.nobj', 'trap.ntrap', 'engr.nxt_engr', 'fe.next',
    'ls_t.next', 'mapseen.next', 'stairway.next', 'cemetery.next', 'damage.next',
    'exclusion_zone.next', 'bubble.next', 'bubble.prev', 'q_score.next',
    // obj.v is nexthere / ocontainer / ocarry by obj.where; the dump writes
    // each object with the chain that holds it (_at), which says the same.
    'obj.v',
    // The per-option text of instance_flags that the game never changes
    // after option parsing and the window port's own settings.
    'instance_flags.wc_tile_file', 'instance_flags.wc_font_map', 'instance_flags.wc_font_message',
    'instance_flags.wc_font_text', 'instance_flags.wc_font_menu', 'instance_flags.wc_font_status',
    'instance_flags.wc_backgrnd_menu', 'instance_flags.wc_foregrnd_menu',
    'instance_flags.wc_backgrnd_message', 'instance_flags.wc_foregrnd_message',
    'instance_flags.wc_backgrnd_status', 'instance_flags.wc_foregrnd_status',
    'instance_flags.wc_backgrnd_text', 'instance_flags.wc_foregrnd_text',
    'instance_flags.wcolors']);
// Members written by hand-written code in cstate_rt.c.
const OVERRIDES = {
    // nextc points into text while an engraving is in progress; a restored
    // game holds the saved process's address, so it is written as an index
    // only when it points into text.
    'engrave_info.nextc': 'if (p->nextc >= p->text && p->nextc <= p->text + sizeof p->text) '
        + 'cs_int((long long) (p->nextc - p->text)); else cs_null();',
    'fe.arg': 'cs_timer_arg(p);',
    'ls_t.id': 'cs_light_id(p);',
    // shk.c points bill_p at bill[0], or sets the (struct bill_x *) -1000
    // sentinel; written "bill", -1000 or null.
    'eshk.bill_p': 'if (!p->bill_p) cs_null(); else if (p->bill_p == (struct bill_x *) -1000) cs_int(-1000); '
        + 'else if (p->bill_p == p->bill) cs_tag("bill"); else cs_int((long long) (p->bill_p - p->bill));',
};

const ast = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const typedefs = new Map();
const records = new Map(); // "struct x" / "union x" -> RecordDecl
for (const n of ast.inner) {
    if (n.kind === 'TypedefDecl') typedefs.set(n.name, n.type.desugaredQualType ?? n.type.qualType);
    if (n.kind === 'RecordDecl' && n.completeDefinition && n.name) records.set(`${n.tagUsed} ${n.name}`, n);
}

const INTS = new Set(['char', 'signed char', 'unsigned char', 'short', 'unsigned short', 'int',
    'unsigned int', 'long', 'unsigned long', 'long long', 'unsigned long long', '_Bool']);

// Parse a C type string into { kind, ... }.
function parse(t) {
    t = t.replace(/\b(const|volatile)\s+/g, '').trim();
    if (t.includes('(*)')) return { kind: 'func' };
    const arr = t.match(/^(.*?)((?:\[\d+\])+)$/);
    if (arr) {
        const dims = [...arr[2].matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
        let elem = parse(arr[1].trim());
        for (const d of dims.reverse()) elem = { kind: 'array', n: d, elem };
        return elem;
    }
    if (t.endsWith('*')) return { kind: 'ptr', to: parse(t.slice(0, -1).trim()) };
    if (INTS.has(t) || t.startsWith('enum ')) return { kind: 'int', c: t };
    if (t === 'float' || t === 'double') return { kind: 'float' };
    if (t === 'void') return { kind: 'void' };
    const rec = t.match(/^(struct|union) (\w+)$/);
    if (rec) return { kind: 'record', key: t };
    if (/^(struct|union) \(/.test(t)) return { kind: 'anon' };
    if (typedefs.has(t)) return parse(typedefs.get(t));
    return { kind: 'unknown', c: t };
}

const generated = new Set();
const queue = [];
const skipped = new Set();
const bodies = [];
function need(key) {
    if (!generated.has(key)) { generated.add(key); queue.push(key); }
    return `cs_${key.replace(' ', '_')}`;
}

let loopDepth = 0;
// C statements writing value `expr` of parsed type `t`; null to leave it out.
function emit(expr, t, where, inUnion, anonDecl) {
    switch (t.kind) {
    case 'int': return `cs_int((long long) (${expr}));`;
    case 'float': return `cs_float((double) (${expr}));`;
    case 'array': {
        if (t.elem.kind === 'int' && t.elem.c === 'char') return `cs_chars(${expr}, ${t.n});`;
        const i = `i${loopDepth++}`;
        const inner = emit(`${expr}[${i}]`, t.elem, where, inUnion, anonDecl);
        loopDepth--;
        if (!inner) return null;
        return `cs_arr_begin(); for (int ${i} = 0; ${i} < ${t.n}; ${i}++) { ${inner} } cs_arr_end();`;
    }
    case 'record': {
        if (!records.has(t.key)) { skipped.add(`${where} (incomplete ${t.key})`); return null; }
        return `${need(t.key)}(&(${expr}));`;
    }
    case 'anon': {
        if (!anonDecl) { skipped.add(`${where} (anonymous record)`); return null; }
        return recordBody(anonDecl, (m) => `${expr}.${m}`, where, inUnion || anonDecl.tagUsed === 'union');
    }
    case 'ptr': {
        const to = t.to;
        if (inUnion) { skipped.add(`${where} (pointer in a union)`); return null; }
        if (to.kind === 'int' && to.c === 'char') return `cs_str(${expr});`;
        if (to.kind === 'record') {
            if (POINTERS[to.key]) return `${POINTERS[to.key]}(${expr});`;
            const tag = to.key.split(' ')[1];
            if (FOLLOW.has(tag)) return `if (${expr}) ${need(to.key)}(${expr}); else cs_null();`;
        }
        skipped.add(`${where} (pointer)`);
        return null;
    }
    default:
        skipped.add(`${where} (${t.kind}${t.c ? ` ${t.c}` : ''})`);
        return null;
    }
}

// The statements writing one record's members as a JSON object.
function recordBody(decl, member, where, inUnion) {
    const lines = ['cs_obj_begin();'];
    const inner = decl.inner ?? [];
    for (let i = 0; i < inner.length; i++) {
        const f = inner[i];
        if (f.kind !== 'FieldDecl' || !f.name) continue;
        const path = `${where}.${f.name}`;
        const recName = `${decl.name ?? ''}.${f.name}`;
        if (SKIP.has(recName)) { skipped.add(`${path} (skipped: chain link or settings)`); continue; }
        if (OVERRIDES[recName]) { lines.push(`cs_key("${f.name}"); ${OVERRIDES[recName]}`); continue; }
        const prev = inner[i - 1];
        const anonDecl = prev?.kind === 'RecordDecl' && !prev.name ? prev : null;
        const code = emit(member(f.name), parse(f.type.desugaredQualType ?? f.type.qualType), path,
            inUnion, anonDecl);
        if (code) lines.push(`cs_key("${f.name}"); ${code}`);
    }
    lines.push('cs_obj_end();');
    return lines.join('\n    ');
}

for (const r of ROOTS) {
    const key = records.has(`struct ${r}`) ? `struct ${r}` : `union ${r}`;
    if (!records.has(key)) throw new Error(`gen-dumper: no complete definition of ${r}`);
    need(key);
}
const protos = [];
while (queue.length) {
    const key = queue.shift();
    const decl = records.get(key);
    const fn = `cs_${key.replace(' ', '_')}`;
    protos.push(`static void ${fn}(const ${key} *p);`);
    bodies.push(`static void\n${fn}(const ${key} *p)\n{\n    ${recordBody(decl, (m) => `p->${m}`, decl.name, decl.tagUsed === 'union')}\n}\n`);
}

process.stdout.write(`/* Generated by tools/cstate/gen-dumper.mjs from the recorder tree's headers.
 * Do not edit.
 *
 * Members left out of the dump:
${[...skipped].sort().map((s) => ` *   ${s}`).join('\n')}
 */
${protos.join('\n')}

${bodies.join('\n')}`);
