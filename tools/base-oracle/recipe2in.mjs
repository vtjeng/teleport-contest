// Recipe or session files to bb.mjs inputs lines: node recipe2in.mjs <file>... > x.jsonl
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
for (const f of process.argv.slice(2)) {
    const d = JSON.parse(readFileSync(f, 'utf8'));
    const segments = d.segments.map(({ moves, steps, ...config }) => ({ config: Object.fromEntries(Object.entries(config).filter(([k]) => ['seed', 'datetime', 'tzOffset', 'nethackrc', 'configfile_path'].includes(k))), keys: [...moves] }));
    const name = basename(f).replace(/\.session\.json$/, '');
    console.log(JSON.stringify(segments.length > 1 ? { name, segments } : { name, ...segments[0] }));
}
