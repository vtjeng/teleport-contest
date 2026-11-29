#!/usr/bin/env node

// Run the Phase II worked example (phase2/run-example.mjs) and compare how far
// it gets with the "example" entry of score-baseline.json
// (scripts/score-baseline.mjs). Writes the result to
// .cache/example-result.json, which `score-baseline.mjs update example` reads.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyExample, compareExample, readBaseline } from './score-baseline.mjs';
import { PROJECT_ROOT } from './scoring-workspace.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

export function runExample(root = PROJECT_ROOT) {
    const child = spawnSync(process.execPath, ['phase2/run-example.mjs'], {
        cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    process.stdout.write(child.stdout);
    process.stderr.write(child.stderr);
    return classifyExample(child.stdout, child.stderr);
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
