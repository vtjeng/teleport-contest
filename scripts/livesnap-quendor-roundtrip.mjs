#!/usr/bin/env node
// livesnap-quendor-roundtrip.mjs -- check Livesnap import on Quendor states.
//
// Usage: node scripts/livesnap-quendor-roundtrip.mjs [--transform=none,a,b+c|all]
//
// No recorded session plays the Quendor extension, so the round trip of
// scripts/livesnap-roundtrip.mjs has no Quendor states beyond the worked
// example's. This script reaches them through the scripted games of
// scripts/quendor-levels.test.mjs (the thief migrating with the egg, the
// mirror box, the raft, the canary, a grue corpse and so on). When each
// game ends at a command boundary with no engine error, it exports a
// record, plays CONTINUATION on, then imports the record (once per listed
// transform of scripts/livesnap-transform.mjs, with the config the judge
// passes) and plays the same keys. The import must return the exporting
// game's screen with no PRNG calls, and every later observation must match
// (phase, turn, screen, PRNG calls, animation frames). It prints one line
// per import and exits non-zero on any failure.

import { after } from 'node:test';
import { importLivesnap } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { QuendorGame } from './quendor-play.mjs';
import { observationDifference } from './livesnap-roundtrip.mjs';
import { memoryStorage } from './phase2-replay.mjs';
import { TRANSFORMS, transformRecord } from './livesnap-transform.mjs';

// Searches, single steps in all eight directions, a redraw, a look, the
// inventory and its dismissal: moves that take a turn, so monsters move
// and the random numbers run, and moves that only draw.
const CONTINUATION = ['s', 's', 'h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', '\x12', ':', 'i', '\x1b',
    's', 'l', 'h', '.', 's', 's'];

const arg = process.argv.find((a) => a.startsWith('--transform='))?.slice(12) ?? 'canonical';
const names = Object.keys(TRANSFORMS).filter((n) => n !== 'undrawn');
const transforms = (arg === 'all' ? [[], ...names.map((n) => [n]), names] : arg.split(',').map((t) => (t === 'none' ? [] : t.split('+'))));

const results = [];
const close = QuendorGame.prototype.close;
QuendorGame.prototype.close = async function closeAfterRoundTrip() {
    const label = `${results.length}`;
    if (this.error || this.ended || this.last?.phase !== 'command') {
        results.push({ label, skipped: this.error ? 'engine error' : 'not at a command boundary' });
        return close.call(this);
    }
    const record = await this.session.exportLivesnap();
    const config = record.config;
    const expected = [this.last];
    for (const key of CONTINUATION) expected.push(await this.session.step(key));
    const unportedBefore = new Set(game.unported ?? []);
    await close.call(this);
    for (const transform of transforms) {
        const name = transform.join('+') || 'as exported';
        const problems = [];
        let opened;
        try {
            opened = await importLivesnap(JSON.parse(JSON.stringify(transformRecord(record, transform))),
                { ...config, historyLimit: 100 }, { storage: memoryStorage() });
        } catch (error) {
            results.push({ label, name, problems: [`import threw ${error.stack}`] });
            continue;
        }
        const { session, observation } = opened;
        if (observation.rng.length) problems.push(`import drew ${observation.rng.length} PRNG calls`);
        const first = observationDifference({ ...observation, rng: [], animationFrames: [] },
            { ...expected[0], phase: 'command', rng: [], animationFrames: [] });
        if (first) problems.push(`import screen: ${first}`);
        for (const [i, key] of CONTINUATION.entries()) {
            const got = await session.step(key);
            const d = observationDifference(got, expected[i + 1]);
            if (d) {
                problems.push(`key ${i + 1} (${JSON.stringify(key)}): ${d}`
                    + (session.segmentError ? `\n      engine error: ${session.segmentError.stack}` : ''));
                break;
            }
        }
        const added = [...(game.unported ?? [])].filter((f) => !unportedBefore.has(f));
        if (added.length) problems.push(`noted unported: ${added.join(', ')}`);
        await session.close();
        results.push({ label, name, turn: record.game.manifest.checkpoint.moves,
            level: record.game.manifest.currentLevel, problems });
    }
};

after(() => {
    let failed = 0;
    for (const r of results) {
        if (r.skipped) {
            console.log(`skip game ${r.label}: ${r.skipped}`);
            continue;
        }
        if (r.problems.length) failed++;
        console.log(`${r.problems.length ? 'FAIL' : 'ok  '} game ${r.label} (${r.level}, turn ${r.turn}) [${r.name}]`);
        for (const p of r.problems) console.log(`  ${p}`);
    }
    const checked = results.filter((r) => !r.skipped).length;
    console.log(`${checked - failed}/${checked} Quendor imports passed`);
    if (failed) process.exitCode = 1;
});

await import('./quendor-levels.test.mjs');
