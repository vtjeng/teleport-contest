// Replay a game in-process on our tree to a step and evaluate an expression
// with `game` in scope: node inspect.mjs <inputs.jsonl> <name> <step> '<js expr>'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [file, name, stepArg, expr] = process.argv.slice(2);
const OURS = process.env.OURS ?? process.cwd();
const { createSession } = await import(pathToFileURL(join(OURS, 'phase2-adapter.mjs')).href);
const { game } = await import(pathToFileURL(join(OURS, 'js/gstate.js')).href);
const g = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.name === name);
const segs = g.segments ?? [{ config: g.config, keys: g.keys }];
const values = new Map();
const storage = { getItem: (k) => values.get(String(k)) ?? null, setItem: (k, v) => values.set(String(k), String(v)), removeItem: (k) => values.delete(String(k)), key: (i) => [...values.keys()][i] ?? null, get length() { return values.size; } };
let step = 0;
outer: for (const sg of segs) {
    const { session } = await createSession(sg.config, { storage });
    for (const k of sg.keys) { if (step === Number(stepArg)) break outer; step++; await session.step(k); }
}
console.log(eval(expr));
