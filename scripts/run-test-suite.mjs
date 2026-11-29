#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { run } from 'node:test';
import { spec, tap } from 'node:test/reporters';

import { failsSuite, shardFiles, testFilesForSuite } from './test-suites.mjs';

const USAGE = 'run-test-suite needs a suite name, an optional --shard index/count'
    + ' and an optional --failures <file>';
const args = process.argv.slice(2);
const [suite, ...options] = args;
let shard;
let failuresPath;
for (let index = 0; index < options.length; index += 2) {
    const [option, value] = options.slice(index, index + 2);
    if (option === '--shard' && /^\d+\/\d+$/u.test(value ?? '') && !shard) {
        const [shardIndex, total] = value.split('/').map(Number);
        shard = { index: shardIndex, total };
    } else if (option === '--failures' && value && !failuresPath) failuresPath = value;
    else throw new Error(USAGE);
}
if (!suite) throw new Error(USAGE);

const files = shardFiles(testFilesForSuite(suite), shard);
// `node --test` sorts the files it is given, which would start the
// LONG_RUNNING_TESTS that test-suites.mjs lists first in alphabetical order
// instead; run() keeps the given order. Like `node --test`, it runs
// availableParallelism() - 1 files at a time and reports with spec on a
// terminal and TAP otherwise.
//
// --failures writes the files this run covered and the number of failing
// tests in each, which scripts/checkpoint-checks.mjs compares with
// score-baseline.json. A suite that fails only because subtests failed is not
// counted again.
const failures = {};
process.exitCode = await new Promise((resolve, reject) => {
    let failed = false;
    // Every test file selects throwing for a js/youprop.js macro given the
    // wrong argument (scripts/strict-argument-misuses.mjs), so a use fails the
    // test that made it instead of being recorded and let through, as
    // js/gstate.js does by default for the judge's entry points.
    const execArgv = ['--import', new URL('./strict-argument-misuses.mjs', import.meta.url).href];
    run({ files, concurrency: true, execArgv })
        .on('test:fail', (event) => {
            if (!failsSuite(event)) return;
            failed = true;
            if (event.details?.error?.failureType === 'subtestsFailed') return;
            const file = event.file ?? 'unknown file';
            failures[file] = (failures[file] ?? 0) + 1;
        })
        .compose(process.stdout.isTTY ? new spec() : tap)
        .on('error', reject)
        .on('end', () => resolve(failed ? 1 : 0))
        .pipe(process.stdout);
});
if (failuresPath) {
    const root = new URL('..', import.meta.url).pathname;
    const relative = (file) => (file.startsWith(root) ? file.slice(root.length) : file);
    mkdirSync(dirname(failuresPath), { recursive: true });
    writeFileSync(failuresPath, `${JSON.stringify({ files,
        failures: Object.fromEntries(Object.entries(failures).map(([file, count]) => [relative(file), count])),
    }, null, 1)}\n`);
}
