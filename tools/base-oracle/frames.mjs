// Top line and cursor of every frame at one step, ours and a reference:
//   REF=<dir> OURS=<dir> node frames.mjs <inputs.jsonl> <name> <step> [row]
import { readFileSync } from 'node:fs';
import { Engine } from '../oracle/p2x/lib.mjs';
const [file, name, stepArg, rowArg] = process.argv.slice(2);
const row = Number(rowArg ?? 0);
const g = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.name === name);
const segs = g.segments ?? [{ config: g.config, keys: g.keys }];
const E = { O: new Engine('O', process.env.OURS).start(), J: new Engine('J', process.env.REF).start() };
let step = 0;
const last = {};
outer: for (const [si, sg] of segs.entries()) {
    for (const n of ['O', 'J']) await E[n].rpc('create', { config: sg.config, keepStorage: si > 0 }, 60000);
    for (const k of sg.keys) {
        step++;
        for (const n of ['O', 'J']) last[n] = await E[n].rpc('step', { key: k });
        if (step === Number(stepArg)) break outer;
    }
}
for (const n of ['O', 'J']) {
    console.log(`== ${n}`);
    last[n].obs.screens.forEach((s, i) => console.log(`${String(i).padStart(3)} ${s.cur} |${s.t[row].trimEnd()}`));
}
for (const e of Object.values(E)) e.kill();
