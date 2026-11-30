// Name-based reachability over the scored sources (js/ and phase2-adapter.mjs).
// Roots: all of phase2-adapter.mjs, every top-level statement that is not a declaration, and
// every top-level variable whose initializer calls something at load time. A declaration is
// reached when its name occurs (as an identifier or a non-computed property) in reached code.
// Names are not scoped, so a shared name reaches every declaration of it: the result can
// miss dead code but does not report live code as dead, apart from string-keyed lookups.
// Prints unreached top-level declarations with their added bytes from by-declaration.tsv.
// Usage: node .cache/size/reach.mjs [.cache/size/by-declaration.tsv]
import { readFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';

// A minimal AST walk (acorn-walk is not installed): visit every node, skipping a subtree
// when visit() returns false.
function each(node, visit) {
    if (!node || typeof node.type !== 'string') return;
    if (visit(node) === false) return;
    for (const [k, v] of Object.entries(node)) {
        if (k === 'type' || k === 'start' || k === 'end') continue;
        if (Array.isArray(v)) for (const c of v) each(c, visit);
        else if (v && typeof v === 'object') each(v, visit);
    }
}

const added = new Map();
for (const line of readFileSync(process.argv[2] ?? '.cache/size/by-declaration.tsv', 'utf8').trim().split('\n').slice(1)) {
    const [f, fn, b] = line.split('\t'); added.set(`${f}\t${fn}`, Number(b));
}
const files = ['phase2-adapter.mjs', ...readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];
const decls = new Map(); // name -> [{file, refs}]
const roots = new Set();
function refsOf(node) {
    const out = new Set();
    each(node, (n) => {
        if (n.type === 'Identifier') out.add(n.name);
        else if (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier') out.add(n.property.name);
        else if (n.type === 'Property' && !n.computed && n.key.type === 'Identifier') out.add(n.key.name);
    });
    return out;
}
const hasLoadTimeCall = (init) => {
    let found = false;
    each(init, (n) => {
        if (/Function/.test(n.type)) return false;
        if (n.type === 'CallExpression' || n.type === 'NewExpression' || n.type === 'TaggedTemplateExpression') found = true;
    });
    return found;
};
for (const file of files) {
    const ast = acorn.parse(readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
    for (let st of ast.body) {
        if (file === 'phase2-adapter.mjs') { for (const r of refsOf(st)) roots.add(r); continue; }
        const add = (name, node, refs = refsOf(node)) => { if (!decls.has(name)) decls.set(name, []); decls.get(name).push({ file, refs }); };
        // Renaming imports and exports (import { a as b }, export { a as b }): reaching b reaches a.
        if (st.type === 'ImportDeclaration' || (st.type === 'ExportNamedDeclaration' && !st.declaration)) {
            for (const sp of st.specifiers) {
                const from = sp.imported ?? sp.local, to = sp.exported ?? sp.local;
                if (from && to && from.name !== to.name) add(to.name, null, new Set([from.name]));
            }
            continue;
        }
        if (st.type === 'ExportAllDeclaration') continue;
        if (st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration') st = st.declaration;
        if (st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') add(st.id.name, st);
        else if (st.type === 'VariableDeclaration') {
            for (const d of st.declarations) {
                if (d.id.type !== 'Identifier') { for (const r of refsOf(d)) roots.add(r); continue; }
                if (d.init && hasLoadTimeCall(d.init)) for (const r of refsOf(d.init)) roots.add(r);
                add(d.id.name, d);
            }
        } else for (const r of refsOf(st)) roots.add(r);
    }
}
const reached = new Set(); const queue = [...roots];
while (queue.length) {
    const n = queue.pop();
    if (reached.has(n)) continue;
    reached.add(n);
    for (const d of decls.get(n) ?? []) for (const r of d.refs) if (!reached.has(r)) queue.push(r);
}
const out = [];
for (const [name, ds] of decls) if (!reached.has(name)) for (const d of ds) out.push([added.get(`${d.file}\t${name}`) ?? 0, d.file, name]);
out.sort((a, b) => b[0] - a[0]);
console.log(`unreached declarations: ${out.length}; with added bytes: ${out.filter((r) => r[0]).length}, ${out.reduce((s, r) => s + r[0], 0)} bytes`);
for (const [b, f, n] of out.filter((r) => r[0])) console.log(`${String(b).padStart(7)}  ${f}  ${n}`);
