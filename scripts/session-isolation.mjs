#!/usr/bin/env node

// Checks that one game leaves nothing behind that changes the next game run
// in the same process and module graph, as the Phase II judge runs them
// (phase2/README.md, Livesnap: "leaving no stale module-level state after
// close()").
//
// For each ordered pair (A, B) it plays B alone in a fresh process, then A
// followed by B in another fresh process, and compares B's observations
// (screen, cursor, phase, RNG calls at every step) and its state fingerprint
// (scripts/undo-fingerprint.mjs) at every tenth command boundary and at the
// end. There is no close() yet: B starts the way runSegment() starts every
// game, so this measures what that start-up already resets.
//
// Usage: node scripts/session-isolation.mjs A.json B.json [C.json ...]
//        (checks A->B, B->C, ..., and the last -> A)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);

async function play(file) {
    const { Driver, sessionSegment } = await import('./undo-driver.mjs');
    const { fingerprint } = await import('./undo-fingerprint.mjs');
    const seg = sessionSegment(JSON.parse(readFileSync(file, 'utf8')));
    const d = new Driver(seg);
    const lines = [];
    const obsHash = createHash('sha256');
    let o = await d.start();
    obsHash.update(JSON.stringify(o));
    let boundary = 0;
    for (const key of seg.keys) {
        if (o.phase === 'terminal') break;
        o = await d.step(key);
        obsHash.update(JSON.stringify(o));
        if (o.phase === 'command' && ++boundary % 10 === 0)
            lines.push(`boundary ${boundary} ${fingerprint()}`);
    }
    if (o.phase !== 'terminal') lines.push(`end ${fingerprint()}`);
    lines.push(`observations ${obsHash.digest('hex')}`);
    return lines;
}

if (process.argv[2] === '--child') {
    const files = process.argv.slice(3);
    let lines = [];
    for (const f of files) lines = await play(f);
    // Only the last game's lines are compared.
    console.log(lines.join('\n'));
    process.exit(0);
}

function child(files) {
    const r = spawnSync(process.execPath, ['--max-old-space-size=4096', SCRIPT, '--child', ...files],
        { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim().split('\n');
}

const files = process.argv.slice(2);
let failures = 0;
for (let i = 0; i < files.length; i++) {
    const a = files[i];
    const b = files[(i + 1) % files.length];
    if (a === b) continue;
    const alone = child([b]);
    const after = child([a, b]);
    const diff = alone.filter((line, j) => line !== after[j]);
    const name = (f) => f.replace(/^.*\//, '').replace('.session.json', '');
    if (diff.length || alone.length !== after.length) {
        failures++;
        console.log(`FAIL ${name(b)} after ${name(a)}: ${diff.length} of ${alone.length} lines differ; first: ${diff[0] ?? '(length)'}`);
    } else {
        console.log(`ok   ${name(b)} after ${name(a)}: ${alone.length} lines equal`);
    }
}
process.exit(failures ? 1 : 0);
