// The Phase II recorder runs on Linux, whose ext4 volume stores a file name
// as the bytes C passed and compares names exactly: fopen("Castle.lua") in
// the playground fails where castle.lua is installed (nhlua.c nhl_loadlua()
// -> dlb.c dlb_fopen() -> files.c fopen_datafile()), "$HOME/.NETHACKRC" is
// not the config file (files.c fopen_wizkit_file()), and save/<uid><plname>
// written as "Agent" is not restored as "AGENT" (files.c
// set_savefile_name() and its openers). js/files.js makes every such lookup
// under one fold, fileNameFold(); these tests pin it and fail if a caller
// compares file names another way.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { DAT_LUA_FILES } from '../js/dat_files.js';
import {
    fileNameFold, playgroundCanCreate, playgroundReadFile, playgroundWriteFile,
    resolvePlaygroundPath, resolveRecorderHomePath,
} from '../js/files.js';
import { game } from '../js/gstate.js';
import { InMemoryStorage, setStorageForTesting, vfsListFiles } from '../js/storage.js';

const JS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'js');

test('every installed Lua file opens under its own name only', () => {
    for (const file of DAT_LUA_FILES) {
        assert.deepEqual(resolvePlaygroundPath(file), { kind: 'lua', file }, file);
        // An initial capital, a spelling batch games typed ("Castle"), is
        // another name on ext4: ENOENT (2).
        const capital = file[0].toUpperCase() + file.slice(1);
        if (capital !== file)
            assert.deepEqual(resolvePlaygroundPath(capital), { kind: 'absent', errno: 2 }, capital);
    }
});

test('HOME\'s config file opens under its own name only', () => {
    // fopen_wizkit_file()'s $HOME/<name> (files.c:2516-2521).
    assert.deepEqual(resolveRecorderHomePath('.nethackrc', '.nethackrc'), { kind: 'file' });
    assert.deepEqual(resolveRecorderHomePath('.NETHACKRC', '.nethackrc'),
        { kind: 'absent', errno: 2 });
});

test('stored names compare and are created as exact bytes', () => {
    const saved = game.mockStorage;
    setStorageForTesting(new InMemoryStorage());
    try {
        assert.equal(fileNameFold('save/1000AGENT'), 'save/1000AGENT');
        // ext4 takes a byte that is not UTF-8 in a name.
        assert.equal(playgroundCanCreate('save/0\x80'), true);
        playgroundWriteFile('save/1000Agent', 'first');
        assert.equal(playgroundReadFile('save/1000AGENT'), null);
        playgroundWriteFile('save/1000agent', 'second');
        assert.deepEqual(vfsListFiles('save/').sort(), ['save/1000Agent', 'save/1000agent']);
        assert.equal(playgroundReadFile('save/1000Agent'), 'first');
    } finally {
        setStorageForTesting(saved);
    }
});

// Comments and strings aside, the source of a js/ file.
function code(file) {
    return readFileSync(join(JS_DIR, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .split('\n').map((line) => line.replace(/\/\/.*$/u, '')).join('\n');
}

test('file names are compared only in js/files.js', () => {
    const offenders = [];
    for (const file of readdirSync(JS_DIR).filter((name) => name.endsWith('.js'))) {
        if (file === 'storage.js' || file === 'files.js') continue;
        const source = code(file);
        // The storage calls take the name exactly; js/files.js's
        // playground*File() wrappers compare it under fileNameFold().
        if (/\bvfs(?:ReadFile|WriteFile|DeleteFile|ListFiles)\b/u.test(source))
            offenders.push(`${file}: a storage call outside js/files.js`);
        if (/\bDAT_LUA_FILES\b/u.test(source) && file !== 'dat_files.js')
            offenders.push(`${file}: DAT_LUA_FILES outside js/files.js`);
    }
    // Inside js/files.js the installed names are looked up only through
    // their folded map.
    if (/\b(?:DAT_LUA_FILES|PLAYGROUND_NON_LUA_FILES)\.has\(/u.test(code('files.js')))
        offenders.push('files.js: an exact lookup of an installed name');
    assert.deepEqual(offenders, []);
});
