import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(SCRIPT_DIR, '..');

export const DEDICATED_TEST_SUITES = Object.freeze({});

// Test files that each run for more than 50 seconds of a checkpoint's test
// suite. `node --test` starts files in list order, so a long file late in
// alphabetical order runs on alone after every other file has finished;
// listing these first lets them overlap the rest. The rest stay alphabetical.
// A stale entry costs only speed, but a missing file fails suite construction.
export const LONG_RUNNING_TESTS = Object.freeze([
    'scripts/goal-log-cli.test.mjs',
    'scripts/worker-delivery.test.mjs',
    'scripts/checkpoint-worktree.test.mjs',
]);

export function buildTestSuites(discovered, dedicated, {
    exists = (path) => existsSync(resolve(PROJECT_ROOT, path)),
    longRunning = LONG_RUNNING_TESTS,
} = {}) {
    const suites = {};
    const dedicatedNames = Object.keys(dedicated).sort();
    const ownerByPath = new Map();
    for (const name of dedicatedNames) {
        const paths = dedicated[name];
        suites[name] = [...paths].sort();
        for (const path of suites[name]) {
            if (!exists(path))
                throw new Error(`registered test does not exist: ${path}`);
            const owner = ownerByPath.get(path);
            if (owner)
                throw new Error(
                    `${path} is registered in both ${owner} and ${name}`,
                );
            ownerByPath.set(path, name);
        }
    }

    for (const path of longRunning) {
        if (!exists(path))
            throw new Error(`long-running test does not exist: ${path}`);
    }
    const ordinary = discovered.filter((path) => !ownerByPath.has(path));
    suites.default = [
        ...longRunning.filter((path) => ordinary.includes(path)),
        ...ordinary.filter((path) => !longRunning.includes(path)).sort(),
    ];
    suites.all = [
        ...suites.default,
        ...dedicatedNames.flatMap((name) => suites[name]),
    ];
    return suites;
}

export function discoverDefaultTests() {
    return readdirSync(SCRIPT_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
        .map((entry) => join('scripts', entry.name))
        .sort();
}

// Directories the stray-test scan never enters: dependencies, git metadata
// and agent worktrees under dot-directories, the C reference tree, and the
// recorded sessions (data rather than test modules).
const STRAY_SCAN_SKIPS = new Set(['node_modules', 'nethack-c', 'sessions']);

// Shared by the filesystem scan and committed-candidate preflight. Paths use
// repository separators; directory skips must agree with the scan below.
export function strayTestPaths(paths, discoveredRoots = ['scripts']) {
    return paths.filter(path => {
        const parts = path.split('/');
        const directories = parts.slice(0, -1);
        return path.endsWith('.test.mjs')
            && !directories.some(part => part.startsWith('.') || STRAY_SCAN_SKIPS.has(part))
            && !discoveredRoots.some(root => path.startsWith(`${root}/`));
    }).sort();
}

// Every *.test.mjs file outside the discovered roots, relative to the
// project root. A test in any other directory runs under no suite, so it
// passes `npm test` by never running; this scan is what makes that a failure.
export function strayTestFiles(root = PROJECT_ROOT, discoveredRoots = ['scripts']) {
    const stray = [];
    const walk = (relative) => {
        const entries = readdirSync(resolve(root, relative), {
            withFileTypes: true,
        });
        for (const entry of entries) {
            const path = relative ? join(relative, entry.name) : entry.name;
            if (entry.isDirectory()) {
                if (entry.name.startsWith('.')
                    || STRAY_SCAN_SKIPS.has(entry.name)
                    || discoveredRoots.includes(path)) continue;
                walk(path);
            } else if (entry.isFile() && strayTestPaths([path], discoveredRoots).length) {
                stray.push(path);
            }
        }
    };
    walk('');
    return stray.sort();
}

export function testFilesForSuite(name) {
    const suites = buildTestSuites(
        discoverDefaultTests(),
        DEDICATED_TEST_SUITES,
    );
    const files = suites[name];
    if (!files) throw new Error(`unknown test suite '${name}'`);
    return files;
}

// The files of one shard, as node:test's own `shard` option selects them
// (every total-th file, starting at index - 1), so a caller knows which files
// the shard covered.
export function shardFiles(files, shard) {
    if (!shard) return files;
    const { index, total } = shard;
    if (!Number.isInteger(total) || total < 1 || !Number.isInteger(index) || index < 1 || index > total)
        throw new Error('test shard must be index/count with 1 <= index <= count');
    return files.filter((_, position) => position % total === index - 1);
}

// node:test emits 'test:fail' for a failing todo test too, with `todo` set to
// true or to its reason string. A todo failure is expected (see
// scripts/known-failures.test.mjs) and must not fail the suite.
export function failsSuite(event) {
    return event.todo === undefined || event.todo === false;
}
