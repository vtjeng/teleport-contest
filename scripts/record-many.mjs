#!/usr/bin/env node
// record-many.mjs — Record many sessions at once with the kit's recorder.
//
// Each job runs tools/synthetic/record-session.mjs, which is the kit's
// scripts/record-session.mjs with the edits tools/synthetic/recorder.mjs makes.
// The one that matters here: it waits for the marker queue to drain before a
// segment returns. The unedited kit returns when the game closes, which on a
// busy machine drops the final step of a game that exits by itself (a death, a
// save, a quit), so the same input could record a different number of steps.
//
// NetHack keeps each game's lock, level, save and score files in its install
// directory, so two recordings that share one install overwrite each other's
// files. Each job here records from its own copy of the install, under a short
// temporary path: NetHack ignores a NETHACKDIR longer than BUFSZ / 2 = 128
// characters (options.c nh_getenv()) and would read another install.
//
// Usage:
//   node scripts/record-many.mjs [--jobs N] <pairs-file>
//
// <pairs-file> holds one "<input>\t<output>" pair per line. An input is any
// v5 session or recipe; the output is written only when its recording
// succeeds. Failures are listed at the end with the tail of their log, and
// the command exits 1 when any recording failed.
//
// Every segment must carry tzOffset and configfile_path. Without tzOffset the
// recorder plays in America/New_York, and recorder patch 001 takes the DST
// flag from the day of recording, so the same input records differently in
// summer and winter. Without configfile_path the recorder puts the options
// file, whose path C prints (option help, options-file errors), in a random
// temporary HOME. The recorder uses the path's directory as HOME, so no two
// session files may name the same one (scripts/corpus-inputs.test.mjs).
//
// Env: NETHACK_INSTALL names the install to copy (default: the one
// nethack-c/build-recorder.sh writes).

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INSTALL = process.env.NETHACK_INSTALL
    || join(ROOT, 'nethack-c/recorder/install/games/lib/nethackdir');
// options.c nh_getenv() discards an environment value longer than BUFSZ / 2.
const NETHACKDIR_MAX_LENGTH = 128;
// Where the corpus's configfile_path directories live; record-many clears
// one before recording into it, and nothing outside this root.
const HOME_ROOT = '/tmp/nhrc/';

/** Why `session` cannot be recorded deterministically, or null. */
export function launchProblem(session) {
    for (const [index, segment] of (session.segments ?? []).entries()) {
        if (!Number.isInteger(segment.tzOffset)) return `segment ${index} has no tzOffset`;
        if (typeof segment.configfile_path !== 'string') return `segment ${index} has no configfile_path`;
    }
    return null;
}

function parseArgs(args) {
    let jobs = availableParallelism();
    const rest = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--jobs' && /^[1-9]\d*$/u.test(args[i + 1] ?? '')) jobs = Number(args[++i]);
        else rest.push(args[i]);
    }
    if (rest.length !== 1) throw new Error('usage: node scripts/record-many.mjs [--jobs N] <pairs-file>');
    const pairs = readFileSync(rest[0], 'utf8').split('\n').filter(Boolean).map((line) => {
        const [input, output] = line.split('\t');
        if (!input || !output) throw new Error(`not an "<input>\\t<output>" line: ${line}`);
        return { input: resolve(input), output: resolve(output) };
    });
    return { jobs, pairs };
}

function recordOne({ input, output }) {
    const session = JSON.parse(readFileSync(input, 'utf8'));
    const problem = launchProblem(session);
    if (problem) return Promise.resolve({ input, ok: false, why: problem });
    // A HOME left from an earlier recording could hold files C reads (an
    // options file #saveoptions wrote). Start each recording without them.
    for (const { configfile_path: path } of session.segments)
        if (path.startsWith(HOME_ROOT)) rmSync(dirname(path), { recursive: true, force: true });
    const work = mkdtempSync(join(tmpdir(), 'nhrec-'));
    const install = join(work, 'i');
    if (install.length > NETHACKDIR_MAX_LENGTH) throw new Error(`install path too long: ${install}`);
    cpSync(INSTALL, install, { recursive: true });
    const partial = join(work, 'out.session.json');
    return new Promise((done) => {
        let log = '';
        const child = spawn(process.execPath, [join(ROOT, 'tools/synthetic/record-session.mjs'), input, partial], {
            env: { ...process.env, NETHACK_INSTALL: install, NETHACK_BINARY: join(install, 'nethack'),
                TMPDIR: work },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        child.stdout.on('data', (chunk) => { log += chunk; });
        child.stderr.on('data', (chunk) => { log += chunk; });
        child.on('close', (code, signal) => {
            const ok = code === 0 && existsSync(partial);
            if (ok) {
                mkdirSync(dirname(output), { recursive: true });
                writeFileSync(output, readFileSync(partial));
            }
            rmSync(work, { recursive: true, force: true });
            done({ input, ok, why: ok ? '' : `exit ${signal ?? code}: ${log.trim().split('\n').slice(-3).join(' | ')}` });
        });
    });
}

async function main() {
    const { jobs, pairs } = parseArgs(process.argv.slice(2));
    const started = Date.now();
    const failures = [];
    let next = 0, finished = 0;
    async function worker() {
        while (next < pairs.length) {
            const result = await recordOne(pairs[next++]);
            finished += 1;
            if (!result.ok) failures.push(result);
            if (finished % 100 === 0 || finished === pairs.length)
                console.error(`[${finished}/${pairs.length}] ${Math.round((Date.now() - started) / 1000)} s, ${failures.length} failed`);
        }
    }
    await Promise.all(Array.from({ length: Math.min(jobs, pairs.length) }, worker));
    for (const { input, why } of failures) console.log(`FAIL\t${input}\t${why}`);
    console.log(`recorded ${pairs.length - failures.length}/${pairs.length} in ${Math.round((Date.now() - started) / 1000)} s with ${jobs} jobs`);
    if (failures.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    main().catch((error) => { console.error(`record-many: ${error.message}`); process.exitCode = 1; });
