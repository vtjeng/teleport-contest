// How many PRNG entries each engine reports on create and a few keys:
//   node rngprobe.mjs <dir>...
import { Engine } from '../oracle/p2x/lib.mjs';
const cfg = { seed: 5, datetime: '20260414173108', tzOffset: 0, nethackrc: 'OPTIONS=name:Ab,role:Valkyrie\n', configfile_path: '/tmp/nhrc/x/.nethackrc' };
for (const dir of process.argv.slice(2)) {
    const e = new Engine('x', dir).start();
    let r = await e.rpc('create', { config: cfg }, 60000);
    const n = [r.obs.rng?.length];
    for (const k of ['\n', '\n', 's', 's', 'l']) { r = await e.rpc('step', { key: k }); n.push(r.obs.rng?.length); }
    console.log(dir.split('/').at(-1), JSON.stringify(n), JSON.stringify(r.obs.rng?.slice(0, 3)));
    e.kill();
}
