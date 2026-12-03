// First divergence between ours and a reference on one generated game, with
// both full screens (text, and colour/attr rows that differ):
//   REF=<dir> OURS=<dir> node fd.mjs <inputs.jsonl> <name> [--upto N] [--rng]
import { readFileSync } from 'node:fs';
import { Engine, obsDiff } from '../oracle/p2x/lib.mjs';
const [file, name, ...rest] = process.argv.slice(2);
const upto = rest.includes('--upto') ? Number(rest[rest.indexOf('--upto') + 1]) : Infinity;
const g = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.name === name);
const segs = g.segments ?? [{ config: g.config, keys: g.keys }];
const O = new Engine('O', process.env.OURS).start(), J = new Engine('J', process.env.REF).start();
const show = (s) => s.t.map((l, i) => `${String(i).padStart(2)}|${l.trimEnd()}`).join('\n') + `\ncursor ${s.cur}`;
let step = 0, ro = [], rj = [];
const recent = [];
outer: for (const [si, sg] of segs.entries()) {
    let [a, b] = await Promise.all([O.rpc('create', { config: sg.config, keepStorage: si > 0 }, 60000), J.rpc('create', { config: sg.config, keepStorage: si > 0 }, 60000)]);
    for (let i = -1; i < sg.keys.length; i++) {
        if (i >= 0) { recent.push(sg.keys[i]); [a, b] = await Promise.all([O.rpc('step', { key: sg.keys[i] }), J.rpc('step', { key: sg.keys[i] })]); step++; }
        if (!a.ok || !b.ok) { console.log('error', step, a.error, b.error); break outer; }
        ro.push(...(a.obs.rng ?? [])); rj.push(...(b.obs.rng ?? []));
        const d = obsDiff({ ...a.obs, rng: [], turn: 0, phase: 0 }, { ...b.obs, rng: [], turn: 0, phase: 0 });
        let rd = -1;
        if (rest.includes('--rng')) for (let k = 0; k < Math.min(ro.length, rj.length); k++) if (ro[k] !== rj[k]) { rd = k; break; }
        if (d || rd >= 0 || step >= upto) {
            console.log(`segment ${si} step ${step} (key ${i} of segment) last keys ${JSON.stringify(recent.slice(-30).join(''))}`);
            if (rd >= 0) console.log('rng differs at call', rd, ro.slice(Math.max(0, rd - 3), rd + 3), rj.slice(Math.max(0, rd - 3), rd + 3));
            const fa = a.obs.screens, fb = b.obs.screens;
            console.log(`frames O ${fa.length} J ${fb.length}`);
            if (!d) console.log(show(fa.at(-1)));
            for (let f = 0; f < Math.max(fa.length, fb.length); f++) {
                const x = fa[f], y = fb[f];
                if (x && y && JSON.stringify(x) === JSON.stringify(y)) continue;
                console.log(`--- frame ${f} O`); if (x) console.log(show(x));
                console.log(`--- frame ${f} J`); if (y) console.log(show(y));
                if (x && y) for (let r = 0; r < 24; r++) { if (x.c[r] !== y.c[r]) console.log(`colour row ${r}\n O ${x.c[r]}\n J ${y.c[r]}`); if (x.a[r] !== y.a[r]) console.log(`attr row ${r}\n O ${x.a[r]}\n J ${y.a[r]}`); }
                break;
            }
            break outer;
        }
    }
}
O.kill(); J.kill();
