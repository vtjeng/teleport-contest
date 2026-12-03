// Replay one generated game in-process on our tree and print chosen rows
// after each step in a range (for instrumenting js/ with console.error):
//   node ours.mjs <inputs.jsonl> <name> <from> <to> [rows=0,22,23]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [file, name, from, to, rowsArg] = process.argv.slice(2);
const OURS = process.env.OURS ?? process.cwd();
const { createSession } = await import(pathToFileURL(join(OURS, 'phase2-adapter.mjs')).href);
const rows = (rowsArg ?? '0,22,23').split(',').map(Number);
const g = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.name === name);
const segs = g.segments ?? [{ config: g.config, keys: g.keys }];
const values = new Map();
const storage = { getItem: (k) => values.get(String(k)) ?? null, setItem: (k, v) => values.set(String(k), String(v)), removeItem: (k) => values.delete(String(k)), key: (i) => [...values.keys()][i] ?? null, get length() { return values.size; } };
let step = 0;
globalThis.__step = 0;
for (const sg of segs) {
    const { session } = await createSession(sg.config, { storage });
    for (const k of sg.keys) {
        step++; globalThis.__step = step;
        const o = await session.step(k);
        if (step >= Number(from) && step <= Number(to)) {
            const all = [...(o.animationFrames ?? []), o.screen];
            console.log(`step ${step} key ${JSON.stringify(k)} frames ${all.length}`);
            for (const r of rows) console.log(`  ${r}|${o.screen.cells[r].map((c) => c.ch).join('').trimEnd()}`);
        }
    }
    await session.close();
}
