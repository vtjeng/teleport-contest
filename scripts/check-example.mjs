#!/usr/bin/env node

// Run the Phase II worked example (phase2/run-example.mjs), and compare its
// first game with the reference (scripts/phase2-replay.mjs --example), and
// compare both with the "example" entry of score-baseline.json
// (scripts/score-baseline.mjs). Writes the result to
// .cache/example-result.json, which `score-baseline.mjs update example` reads.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyExample, compareExample, readBaseline } from './score-baseline.mjs';
import { PROJECT_ROOT } from './scoring-workspace.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

function run(root, args) {
    const child = spawnSync(process.execPath, args, {
        cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    process.stdout.write(child.stdout);
    process.stderr.write(child.stderr);
    return child;
}

export function runExample(root = PROJECT_ROOT) {
    const example = run(root, ['phase2/run-example.mjs']);
    const replay = run(root, ['scripts/phase2-replay.mjs', '--example']);
    return classifyExample(example.stdout, example.stderr, replay.stdout);
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
    try {
        const current = runExample();
        mkdirSync(join(PROJECT_ROOT, '.cache'), { recursive: true });
        writeFileSync(join(PROJECT_ROOT, '.cache', 'example-result.json'), `${JSON.stringify(current)}\n`);
        const { passed, detail } = compareExample(current, readBaseline().example);
        console.log(`example: ${detail}`);
        if (!passed) process.exitCode = 1;
    } catch (error) {
        console.error(`check-example: ${error.message}`);
        process.exitCode = 1;
    }
}
