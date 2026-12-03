// Play keys on one engine and print the final screen: node probe.mjs <dir> '<json config>' '<json keys array>'
import { Engine } from '../oracle/p2x/lib.mjs';
const [dir, cfg, keys] = process.argv.slice(2);
const e = new Engine('x', dir).start();
let r = await e.rpc('create', { config: JSON.parse(cfg) }, 60000);
for (const k of JSON.parse(keys)) r = await e.rpc('step', { key: k });
const s = r.obs.screens.at(-1);
console.log(s.t.map((l, i) => `${String(i).padStart(2)}|${l.trimEnd()}`).join('\n'), '\nphase', r.obs.phase, 'cur', s.cur);
e.kill();
