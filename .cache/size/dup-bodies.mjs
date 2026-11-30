// Functions (top-level or nested, any form) in the scored sources whose bodies are identical
// once identifiers other than globals are renamed positionally: candidates for one shared
// helper. Prints groups that include a Phase II file, largest first.
// Usage: node .cache/size/dup-bodies.mjs [--min N]
import { readFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
const min = Number(process.argv[process.argv.indexOf('--min') + 1] || 120);
const NEW = new Set(['js/livesnap.js', 'js/livesnap_import.js', 'js/extension_api.js', 'js/extensions.js', 'js/undo.js', 'js/extension_permute.js', 'js/livesnap_registry.js', 'phase2-adapter.mjs']);
const files = ['phase2-adapter.mjs', ...readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];
const groups = new Map();
function each(node, visit) {
    if (!node || typeof node.type !== 'string') return;
    visit(node);
    for (const [k, v] of Object.entries(node)) {
        if (k === 'type' || k === 'start' || k === 'end') continue;
        if (Array.isArray(v)) for (const c of v) each(c, visit); else if (v && typeof v === 'object') each(v, visit);
    }
}
for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
    each(ast, (n) => {
        if (!/Function/.test(n.type)) return;
        const text = src.slice(n.body.start, n.body.end);
        if (text.length < min) return;
        // Rename params positionally so (a) => a.x and (b) => b.x match.
        const params = n.params.map((p) => src.slice(p.start, p.end));
        let key = text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '').replace(/\s+/g, '').replace(/,([}\])])/g, '$1');
        params.forEach((p, i) => { if (/^[A-Za-z_$][\w$]*$/.test(p)) key = key.replace(new RegExp(`\\b${p}\\b`, 'g'), `$P${i}`); });
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(`${file}:${n.loc.start.line}`);
    });
}
const rows = [...groups].filter(([, v]) => v.length > 1 && v.some((l) => NEW.has(l.split(':')[0])));
rows.sort((a, b) => b[0].length * (b[1].length - 1) - a[0].length * (a[1].length - 1));
for (const [k, v] of rows) console.log(`${k.length} x${v.length}  ${v.join(' ')}\n    ${k.slice(0, 140)}`);
