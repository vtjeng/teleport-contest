// Equivalence oracle for size-only changes: prints one hash per session over
//   - every observation of every segment (as scripts/phase2-replay.mjs digests them),
//   - every K-th command-boundary Livesnap export (manifest.generation zeroed),
//   - every M-th export imported back, once as exported and once per foreign encoding
//     (scripts/livesnap-transform.mjs), with the import observation, the next N keys'
//     observations and a re-export,
//   - every contained engine error and the game.unported set at each segment's end.
// Run it on two trees and diff the output: a change that removes only unused bytes must
// print identical lines.
// Usage: node .cache/size/oracle.mjs [--every=K] [--import-every=M] [--keys=N] [--modules] FILE...
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createSession, importLivesnap } from '../../phase2-adapter.mjs';
import { game } from '../../js/gstate.js';
import { launchConfig, memoryStorage, kitModule } from '../../scripts/phase2-replay.mjs';
import { transformRecord } from '../../scripts/livesnap-transform.mjs';

const args = process.argv.slice(2);
const num = (name, d) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? d);
const every = num('every', 10), importEvery = num('import-every', 5), nkeys = num('keys', 12);
const modules = args.includes('--modules');
const files = args.filter((a) => !a.startsWith('--'));
const FOREIGN = [['canonical'], ['explicit'], ['local', 'shuffle'], ['stone', 'eggs', 'blanks']];

const snapshotStorage = (s) => { const out = []; for (let i = 0; i < s.length; i++) out.push([s.key(i), s.getItem(s.key(i))]); return out; };
const canon = (rec) => { const c = structuredClone(rec); if (c?.game?.manifest) c.game.manifest.generation = 0; return JSON.stringify(c); };

async function importCheck(h, record, config, files, keys) {
    for (const t of [[], ...FOREIGN]) {
        const rec = t.length ? transformRecord(structuredClone(record), t) : structuredClone(record);
        const storage = memoryStorage();
        for (const [k, v] of files) storage.setItem(k, v);
        let opened;
        try { opened = await importLivesnap(JSON.parse(JSON.stringify(rec)), config, { storage }); }
        catch (e) { h.update(`import threw ${t} ${e.message}`); continue; }
        const { session } = opened;
        h.update(JSON.stringify(opened.observation));
        try { h.update(canon(await session.exportLivesnap())); } catch (e) { h.update(`reexport ${e.message}`); }
        for (const key of keys) {
            const o = await session.step(key);
            h.update(JSON.stringify(o));
            if (o.phase === 'terminal') break;
        }
        h.update(String(session.segmentError?.message ?? ''));
        await session.close();
    }
}

for (const path of files) {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    const segments = data.segments ?? [data];
    const storage = memoryStorage();
    const h = createHash('sha256');
    let exports = 0;
    const saves = []; // imported after the play pass: only one session may be open at a time
    for (const segment of segments) {
        const config = launchConfig(segment, {});
        // --modules installs Quendor and enables it (API.md: the `mods` option), so the
        // extension host, its dungeon changes and its Livesnap state run in every game.
        if (modules) {
            config.jsModules = [kitModule({ id: 'quendor', entry: 'index.mjs', source: 'extensions/quendor/' })];
            config.nethackrc = `${config.nethackrc ?? ''}\nOPTIONS=mods:quendor\n`;
        }
        const { session, observation } = await createSession(config, { storage });
        h.update(JSON.stringify(observation));
        const keys = [...(segment.moves || '')];
        let boundary = 0;
        for (const [i, key] of keys.entries()) {
            const o = await session.step(key);
            h.update(JSON.stringify(o));
            if (o.phase === 'terminal') break;
            if (o.phase !== 'command' || boundary++ % every) continue;
            let record;
            try { record = await session.exportLivesnap(); } catch (e) { h.update(`export threw ${e.message}`); continue; }
            h.update(canon(record));
            if (exports++ % importEvery) continue;
            saves.push([record, config, snapshotStorage(storage), keys.slice(i + 1, i + 1 + nkeys)]);
        }
        h.update(String(session.segmentError?.message ?? ''));
        h.update(JSON.stringify([...(game.unported ?? [])].sort()));
        await session.close();
    }
    for (const save of saves) await importCheck(h, ...save);
    console.log(`${h.digest('hex').slice(0, 16)}  exports ${exports} imports ${saves.length}  ${path}`);
}
