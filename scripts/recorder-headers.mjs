// Prepare the C sources the recorder build compiles, for scripts that run the
// real C compiler over NetHack's source or read its tables.
//
// nethack-c/build-recorder.sh compiles with CFLAGS=-I../include and no other
// game defines, after applying nethack-c/patches/*.patch. This module copies
// nethack-c/upstream/include, and any other paths a caller names, into a
// temporary directory and applies the same patches' hunks for those paths in
// the same order, so a macro or table row that a patch changes (for example
// REPRODUCIBLE_BUILD in config.h, or patch 007's undo option and #undo row)
// has the recorder's value.
//
// include/nhlua.h includes Lua's own headers, which the pinned source ships
// under nhlua/lua/src; they are copied beside the patched headers.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const UPSTREAM_ROOT = join(PROJECT_ROOT, 'nethack-c', 'upstream');

const PATCH_DIR = join(PROJECT_ROOT, 'nethack-c', 'patches');
const LUA_SOURCE = join(UPSTREAM_ROOT, 'nhlua', 'lua', 'src');

// The recorder is built with clang (build-recorder.sh requires it for its
// argument-evaluation order). Prefer it; any C11 compiler handles the
// preprocessing and _Static_assert these scripts need.
export function findCompiler() {
    for (const name of ['clang', 'cc', 'gcc']) {
        const probe = spawnSync(name, ['--version'], { encoding: 'utf8' });
        if (probe.status === 0) return name;
    }
    return null;
}

// For a check that needs a C compiler: returns the compiler's name, or throws.
// A check never skips itself (AGENTS.md, "Fix a repeated defect at its
// source"), and building the C recorder needs a compiler anyway.
export function requireCompiler(why) {
    const compiler = findCompiler();
    if (!compiler) throw new Error(`no C compiler (clang, cc, or gcc) on PATH; ${why}`);
    return compiler;
}

function git(cwd, args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.status !== 0)
        throw new Error(`git ${args.join(' ')} failed in ${cwd}:\n${result.stderr}`);
}

// Returns { dir, includeDir, cleanup }. dir holds include/ and each of
// extraPaths (relative to nethack-c/upstream) with the recorder patches
// applied; includeDir also holds Lua's headers.
export function prepareRecorderSource(extraPaths = []) {
    const dir = mkdtempSync(join(tmpdir(), 'recorder-source-'));
    const includeDir = join(dir, 'include');
    const paths = ['include', ...extraPaths];
    for (const path of paths) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        cpSync(join(UPSTREAM_ROOT, path), join(dir, path), { recursive: true });
    }
    // build-recorder.sh commits a baseline before `git apply --recount`;
    // without an index, git apply can skip a hunk whose counts are off.
    git(dir, ['init', '-q']);
    git(dir, ['-c', 'gc.auto=0', 'add', '-A']);
    git(dir, ['-c', 'user.email=build@local', '-c', 'user.name=build',
        'commit', '-q', '-m', 'baseline']);
    const patches = readdirSync(PATCH_DIR)
        .filter((name) => name.endsWith('.patch'))
        .sort()
        .map((name) => join(PATCH_DIR, name));
    const includes = paths.map((path) => `--include=${path === 'include' ? 'include/*' : path}`);
    for (const patch of patches)
        git(dir, ['apply', '--recount', ...includes, patch]);
    for (const header of readdirSync(LUA_SOURCE).filter((name) => name.endsWith('.h')))
        cpSync(join(LUA_SOURCE, header), join(includeDir, header));
    return {
        dir,
        includeDir,
        cleanup: () => rmSync(dir, { recursive: true, force: true }),
    };
}

export function prepareRecorderIncludes() {
    return prepareRecorderSource();
}
