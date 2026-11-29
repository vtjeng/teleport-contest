import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    A_WIS,
    BLINDED,
    BUFSZ,
    BY_COOKIE,
    BY_ORACLE,
    BY_PAPER,
    FAINTED,
    HALLUC,
    HALLUC_RES,
    NOT_HUNGRY,
    NUM_MGENDERS,
} from '../js/const.js';
import { init_rumors } from '../js/rumors.js';
import { random_engraving } from '../js/random_engraving.js';
import {
    HCOLORS,
    HLIQUIDS,
    RANDOM_TEXT_FILES,
    RANDOM_TEXT_FILE_HASHES,
} from '../js/random_text_data.js';
import { hliquid } from '../js/do_name.js';
import {
    CapitalMon,
    get_rnd_line,
    getrumor,
    outrumor,
    xcrypt,
} from '../js/random_text.js';
import {
    NUMMONS,
    PM_ARCHON,
    PM_MEDUSA,
    PM_WIZARD_OF_YENDOR,
    monst_globals_init,
} from '../js/monsters.js';
import {
    buildDoNameTables,
    buildRandomTextFiles,
    renderRandomTextData,
} from './generate-random-text-data.mjs';

function sha256(value, encoding = undefined) {
    return createHash('sha256').update(value, encoding).digest('hex');
}

function scriptedRandom(script) {
    const remaining = [...script];
    return {
        rn2(bound) {
            const next = remaining.shift();
            assert.ok(next, `unexpected rn2(${bound})`);
            assert.equal(next.bound, bound);
            assert.ok(next.result >= 0 && next.result < bound);
            return next.result;
        },
        done() {
            assert.deepEqual(remaining, []);
        },
    };
}

test('generated random-text data matches the pinned source and byte layout', () => {
    const sourceHashes = {
        // These hashes pin the upstream data inputs at revision f08b2abe.
        // From 5.0.0 (16ff591) it changes only the $NHDT-Header$ comment line
        // of engrave.txt, epitaph.txt and bogusmon.txt, which makedefs drops,
        // so the generated files' hashes below are unchanged.
        'rumors.tru': '86464822e8e09ca653f9e588f696b7af3d986fe17145454a5c101e2bdf98b012',
        'rumors.fal': '2f1ca072a66c1ee83aa3e87762f84721c91ea97dc1949fd01d65ecc55f6fda06',
        'engrave.txt': '33c991707dfbd0411a7c8f97deb37b873585f5462785a1704c90317c1fb0a23e',
        'epitaph.txt': '26e4837a2e7f99bdd36063c46ba7bac3d9abb54fc839d32691e261b28f85e152',
        'bogusmon.txt': '444b74252156916bb60c2814bd6f8798f0b24095656c22ccc6b3f6c395092fa3',
    };
    for (const [filename, expected] of Object.entries(sourceHashes)) {
        const source = readFileSync(
            new URL(`../nethack-c/upstream/dat/${filename}`, import.meta.url),
        );
        assert.equal(sha256(source), expected, filename);
    }

    const generated = buildRandomTextFiles();
    const tables = buildDoNameTables();
    assert.deepEqual(generated, RANDOM_TEXT_FILES);
    assert.deepEqual(tables.hcolors, HCOLORS);
    assert.deepEqual(tables.hliquids, HLIQUIDS);
    const doNameSource = readFileSync(
        new URL('../nethack-c/upstream/src/do_name.c', import.meta.url),
        'utf8',
    );
    const liquidBody = doNameSource.match(
        /static\s+NEARDATA\s+const\s+char\s+\*const\s+hliquids\[\]\s*=\s*\{([\s\S]*?)\n\};/u,
    )?.[1];
    assert.ok(liquidBody);
    const colorBody = doNameSource.match(
        /static\s+NEARDATA\s+const\s+char\s+\*const\s+hcolors\[\]\s*=\s*\{([\s\S]*?)\n\};/u,
    )?.[1];
    assert.ok(colorBody);
    const sourceColors = [...colorBody
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .replace(/\/\/[^\n]*/gu, '')
        .matchAll(/"((?:\\.|[^"\\])*)"/gu)]
        .map((match) => JSON.parse(`"${match[1]}"`));
    assert.deepEqual(HCOLORS, sourceColors);
    assert.equal(HCOLORS.length, 74);
    assert.equal(HCOLORS[8], 'indigo-chartreuse');
    const uncommentedLiquidBody = liquidBody
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .replace(/\/\/[^\n]*/gu, '');
    const sourceLiquids = [...uncommentedLiquidBody.matchAll(
        /"((?:\\.|[^"\\])*)"/gu,
    )].map((match) => JSON.parse(`"${match[1]}"`));
    assert.deepEqual(HLIQUIDS, sourceLiquids);
    assert.equal(HLIQUIDS.length, 40);
    assert.equal(HLIQUIDS.at(-1), 'creosote');
    assert.equal(HLIQUIDS.includes('new coke (tm)'), false);
    assert.equal(
        readFileSync(
            new URL('../js/random_text_data.js', import.meta.url),
            'utf8',
        ),
        renderRandomTextData(generated, tables),
    );
    assert.deepEqual(RANDOM_TEXT_FILE_HASHES, {
        // These are the exact makedefs outputs used by the C recorder.
        rumors: '1e5958f52212d0792a5e62953f7a5f530dedd0f192bb4077d8faf2b848c94c30',
        engrave: '997a0b2ecc90a46f58e8c9df0682710fa3aaaacbe3464f12d0300d234159849d',
        epitaph: 'a5325ff6040e99103a245b90521dee0f47b0f64e4c628f75765e837ffcd56318',
        bogusmon: '889f9966974ad5d714d7bdd33619b4636bb751004459655d6d7c0a450b3e0681',
        // The Oracle file is byte-identical to C makedefs' header, offsets and encrypted records.
        oracles: '18e87ce1f921617678027a34d52b3228e2d63312f4d37ca9bd8756add7b41891',
    });
    for (const [filename, data] of Object.entries(RANDOM_TEXT_FILES))
        assert.equal(sha256(data, 'latin1'), RANDOM_TEXT_FILE_HASHES[filename]);
});

test('CapitalMon matches catalog titles and non-personal bogus names', () => {
    const state = {};
    monst_globals_init(state);

    // rumors.c init_CapMons(): actual capitalized types and titles are kept,
    // while a unique personal name is skipped through the_unique_pm().
    assert.equal(state.mons[PM_ARCHON].pmnames[2], 'Archon');
    assert.equal(CapitalMon('Archon', state), true);
    assert.equal(CapitalMon('Archon corpse', state), true);
    assert.equal(CapitalMon('Archonette', state), false);
    assert.equal(
        CapitalMon(state.mons[PM_WIZARD_OF_YENDOR].pmnames[2], state),
        true,
    );
    assert.equal(state.mons[PM_MEDUSA].pmnames[2], 'Medusa');
    assert.equal(CapitalMon('Medusa', state), false);
    assert.equal(CapitalMon('newt', state), false);

    // The generated bogusmon file carries all five prefix-code families.
    // Uncoded and '_' names are general types; '+' marks a personal name.
    assert.equal(CapitalMon('Y2K bug', state), true);
    assert.equal(CapitalMon('Semigorgon', state), true);
    assert.equal(CapitalMon('Dudley', state), false);
});

test('CapitalMon stops at both source catalog bounds and a missing data file',
    () => {
        const state = {};
        monst_globals_init(state);
        const noBogons = { files: {} };

        state.mons[NUMMONS] = {
            geno: 0,
            pmnames: ['Past monster bound', null, 'Past monster bound'],
        };
        assert.equal(CapitalMon('Past monster bound', state, noBogons), false);

        state.mons[PM_ARCHON].pmnames[NUM_MGENDERS] = 'Past gender bound';
        assert.equal(CapitalMon('Past gender bound', state, noBogons), false);
        assert.equal(CapitalMon('Missing bogus type', state, noBogons), false);
    });

test('hliquid preserves its preferred value or consumes one display draw', () => {
    const state = {
        program_state: {},
        u: { uprops: [] },
    };
    state.u.uprops[HALLUC] = { intrinsic: 0 };
    state.u.uprops[HALLUC_RES] = { intrinsic: 0, extrinsic: 0 };
    assert.equal(
        hliquid('water', { state, displayRandom: () => assert.fail('unexpected draw') }),
        'water',
    );

    state.u.uprops[HALLUC].intrinsic = 1;
    const draws = [];
    assert.equal(
        hliquid('water', {
            state,
            displayRandom(bound) {
                draws.push(bound);
                return 39;
            },
        }),
        'creosote',
    );
    assert.deepEqual(draws, [41]);

    state.program_state.gameover = true;
    assert.equal(
        hliquid('water', { state, displayRandom: () => assert.fail('unexpected draw') }),
        'water',
    );
});

test('rumor header retains the generated section offsets and byte bounds', () => {
    const state = {};
    init_rumors({ data: RANDOM_TEXT_FILES.rumors, position: 0 }, state);
    assert.deepEqual(state.gt, {
        // C's true section starts after the generated two-line header.
        true_rumor_size: 24924, true_rumor_start: 109, true_rumor_end: 25033,
    });
    assert.deepEqual(state.gf, {
        // C's false section ends at the generated file's byte50795.
        false_rumor_size: 25762, false_rumor_start: 25033, false_rumor_end: 50795,
    });
    // The random-access files have one 60-byte generated comment record.
    assert.equal(RANDOM_TEXT_FILES.engrave.length - 60, 2894);
    assert.equal(RANDOM_TEXT_FILES.epitaph.length - 60, 24075);
    // Hallucinatory monster names use makedefs' separate 20-byte padding.
    assert.equal(RANDOM_TEXT_FILES.bogusmon.length - 60, 7640);
});

test('xcrypt resets its five-bit mask and decrypts its own output', () => {
    // This literal is the first ordinary engraving and appears encrypted as
    // these eight bytes in the generated file.
    assert.equal(xcrypt('Elbereth'), 'Dnfmbdvl');
    assert.equal(xcrypt(xcrypt('Elbereth')), 'Elbereth');
});

test('get_rnd_line retries a long-line prefix and then uses the next line', () => {
    // A 100-byte line leaves 101 bytes including newline at offset zero, but
    // exactly 61 at offset 40; 61 is padlength+1 and therefore accepted.
    const longLine = `${'A'.repeat(100)}\n`;
    const nextLine = `next${'_'.repeat(55)}\n`;
    const data = xcrypt(longLine) + xcrypt(nextLine);
    const random = scriptedRandom([
        { bound: 161, result: 0 },
        { bound: 161, result: 40 },
    ]);

    assert.equal(get_rnd_line(data, random, 0, 0, 60), 'next');
    random.done();
});

test('get_rnd_line stops after ten long-line retries', () => {
    const longLine = `${'A'.repeat(100)}\n`;
    const nextLine = `next${'_'.repeat(55)}\n`;
    const data = xcrypt(longLine) + xcrypt(nextLine);
    const random = scriptedRandom(
        // Offset zero leaves the 101-byte long line and exhausts every try.
        Array.from({ length: 10 }, () => ({ bound: 161, result: 0 })),
    );

    assert.equal(get_rnd_line(data, random, 0, 0, 60), 'next');
    random.done();
});

test('get_rnd_line wraps at a section boundary instead of crossing it', () => {
    const firstLine = `first${'_'.repeat(54)}\n`;
    const outsideLine = `outside${'_'.repeat(52)}\n`;
    const data = xcrypt(firstLine) + xcrypt(outsideLine);
    const random = scriptedRandom([
        // The first padded line is exactly the whole 60-byte section.
        { bound: 60, result: 0 },
    ]);

    assert.equal(get_rnd_line(data, random, 0, 60, 60), 'first');
    random.done();
});

test('getrumor selects the adjusted truth section in source call order', () => {
    const random = scriptedRandom([
        // truth=0 plus one chooses the true-rumor section.
        { bound: 2, result: 1 },
        // Offset zero discards its first line and selects the second true rumor.
        { bound: 24924, result: 0 },
    ]);
    const exercises = [];

    assert.equal(
        getrumor(0, true, {
            random,
            state: { in_mklev: false },
            exercise: (...args) => exercises.push(args),
        }),
        'A candelabrum affixed with seven candles shows the way with a magical light.',
    );
    random.done();
    assert.deepEqual(exercises, [[A_WIS, true]]);
});

test('getrumor excludes a cookie marker by retrying both random choices', () => {
    const random = scriptedRandom([
        { bound: 2, result: 0 },
        // Relative byte 1457 begins the padded line before the first cookie.
        { bound: 25762, result: 1457 },
        { bound: 2, result: 0 },
        // Ten bytes into the long first false rumor makes its suffix acceptable;
        // the following line is the non-cookie result.
        { bound: 25762, result: 10 },
    ]);

    assert.equal(
        getrumor(-1, true, { random, state: { in_mklev: true } }),
        '1st Law of Hacking:  leaving is much more difficult than entering.',
    );
    random.done();
});

test('getrumor strips an allowed cookie marker after selection', () => {
    const random = scriptedRandom([
        { bound: 2, result: 0 },
        // This selects "[cookie] A wish?..." from the false section.
        { bound: 25762, result: 1457 },
    ]);

    assert.equal(
        getrumor(-1, false, { random, state: { in_mklev: true } }),
        'A wish?  Okay, make me a fortune cookie!',
    );
    random.done();
});

test('getrumor preserves the postfix 50-retry limit', () => {
    let phase = 0;
    let calls = 0;
    const messages = [];
    const random = {
        rn2(bound) {
            ++calls;
            if (phase++ % 2 === 0) {
                assert.equal(bound, 2);
                return 0;
            }
            assert.equal(bound, 25762);
            // Always select the same cookie-prefixed false rumor.
            return 1457;
        },
    };

    assert.match(
        getrumor(-1, true, {
            random,
            state: { in_mklev: true },
            impossible: (message) => messages.push(message),
        }),
        /^\[cookie\] /u,
    );
    // count++ < 50 allows 51 bodies, each with a truth and byte-offset draw.
    assert.equal(calls, 102);
    assert.deepEqual(messages, ["Can't find non-cookie rumor?"]);
});

test('random_engraving bypasses rumors and keeps pristine text', () => {
    const random = scriptedRandom([
        // Zero bypasses getrumor() and selects from the engraving file.
        { bound: 4, result: 0 },
        // Offset zero skips the generated default and selects "Elbereth".
        { bound: 2894, result: 0 },
        // Two wipe selections replace the first and last of eight bytes.
        { bound: 8, result: 0 }, { bound: 4, result: 0 },
        { bound: 8, result: 7 }, { bound: 4, result: 0 },
    ]);

    assert.deepEqual(
        random_engraving({ random, state: { in_mklev: true } }),
        { text: '?lberet?', pristine: 'Elbereth' },
    );
    random.done();
});

test('random_engraving short-circuits its file fallback for a rumor', () => {
    const random = scriptedRandom([{ bound: 4, result: 3 }]);
    const calls = [];
    const result = random_engraving({
        random,
        state: { in_mklev: true },
        getRumor(truth, excludeCookie) {
            calls.push(['rumor', truth, excludeCookie]);
            return 'abcd efgh';
        },
        getRandomText() {
            assert.fail('a nonempty rumor must bypass get_rnd_text');
        },
        wipeoutText(text, count, seed) {
            calls.push(['wipe', text, count, seed]);
            return 'wiped';
        },
    });

    assert.deepEqual(result, { text: 'wiped', pristine: 'abcd efgh' });
    assert.deepEqual(calls, [
        ['rumor', 0, true],
        // Nine source bytes use integer division to request two rubouts.
        ['wipe', 'abcd efgh', 2, 0],
    ]);
    random.done();
});

test('random_engraving falls back after an empty rumor', () => {
    const random = scriptedRandom([{ bound: 4, result: 2 }]);
    const calls = [];
    const result = random_engraving({
        random,
        state: { in_mklev: true },
        getRumor() {
            calls.push('rumor');
            return '';
        },
        getRandomText(filename, _rng, padlength) {
            calls.push(['file', filename, padlength]);
            return 'abcd';
        },
        wipeoutText(text, count, seed) {
            calls.push(['wipe', text, count, seed]);
            return 'abc?';
        },
    });

    assert.deepEqual(result, { text: 'abc?', pristine: 'abcd' });
    assert.deepEqual(calls, [
        'rumor',
        ['file', 'engrave', 60],
        // Four source bytes request one rubout.
        ['wipe', 'abcd', 1, 0],
    ]);
    random.done();
});


// Source-pinned tests for rumors.c outrumor(). The recorded Fortune Cookie
// matrix covers its production meal caller; these focused cases pin the
// source-order reading guards and the mechanism-specific message sequences.

function outrumorState({ blind = false, hunger = NOT_HUNGRY } = {}) {
    return {
        in_mklev: false,
        gp: {},
        u: {
            uhs: hunger,
            uprops: {
                [BLINDED]: blind ? { intrinsic: 1 } : {},
            },
        },
    };
}

function capturedOutrumorRandom(values = []) {
    const draws = [];
    let index = 0;
    return {
        draws,
        rn2(bound) {
            draws.push(bound);
            return values[index++] ?? 0;
        },
    };
}

test('outrumor reads a visible cookie in C message and RNG order', async () => {
    const game = outrumorState();
    const messages = [];
    const exercises = [];
    const random = capturedOutrumorRandom([0, 0]);

    await outrumor(1, BY_COOKIE, game, {
        files: RANDOM_TEXT_FILES,
        random,
        message: async (line) => { messages.push(line); },
        exercise: (index, increase) => exercises.push({ index, increase }),
    });

    assert.deepEqual(random.draws, [2, 24924]);
    assert.deepEqual(messages, [
        'This cookie has a scrap of paper inside.',
        'It reads:',
        'A candelabrum affixed with seven candles shows the way with a magical light.',
    ]);
    assert.deepEqual(exercises, [{ index: 2, increase: true }]);
});

test('outrumor returns before random selection for fainted cookies', async () => {
    const random = capturedOutrumorRandom();
    const messages = [];

    await outrumor(1, BY_COOKIE, outrumorState({ hunger: FAINTED }), {
        random,
        message: async (line) => { messages.push(line); },
    });

    assert.deepEqual(random.draws, []);
    assert.deepEqual(messages, []);
});

test('outrumor blind reading prints only the source guard messages', async () => {
    const cookieRandom = capturedOutrumorRandom();
    const cookieMessages = [];
    await outrumor(1, BY_COOKIE, outrumorState({ blind: true }), {
        random: cookieRandom,
        message: async (line) => { cookieMessages.push(line); },
    });
    assert.deepEqual(cookieRandom.draws, []);
    assert.deepEqual(cookieMessages, [
        'This cookie has a scrap of paper inside.',
        'What a pity that you cannot read it!',
    ]);

    const paperRandom = capturedOutrumorRandom();
    const paperMessages = [];
    await outrumor(1, BY_PAPER, outrumorState({ blind: true }), {
        random: paperRandom,
        message: async (line) => { paperMessages.push(line); },
    });
    assert.deepEqual(paperRandom.draws, []);
    assert.deepEqual(paperMessages, ['What a pity that you cannot read it!']);
});

test('outrumor Oracle wording draws after getrumor and quotes the line', async () => {
    const game = outrumorState();
    const messages = [];
    const random = capturedOutrumorRandom([0, 0, 0]);

    await outrumor(1, BY_ORACLE, game, {
        files: RANDOM_TEXT_FILES,
        random,
        message: async (line) => { messages.push(line); },
        exercise: () => {},
    });

    assert.deepEqual(random.draws, [2, 24924, 4]);
    assert.deepEqual(messages, [
        'True to her word, the Oracle offhandedly says: ',
        '"A candelabrum affixed with seven candles shows the way with a magical light."',
    ]);
});

test('getrumor uses the shared source cache and remembers failed initialization', () => {
    const state = { in_mklev: true }; // Avoid the unrelated Wisdom exercise.
    const random = scriptedRandom([
        { bound: 2, result: 1 }, { bound: 24924, result: 0 },
        { bound: 2, result: 1 }, { bound: 24924, result: 0 },
    ]); // Same source true-section selection on both calls.
    const env = { state, random };
    const first = getrumor(0, true, env);
    assert.equal(state.gt.true_rumor_size, 24924);
    const cache = structuredClone({ gt: state.gt, gf: state.gf });
    // A damaged header would fail init; existing offsets make it irrelevant.
    const files = { ...RANDOM_TEXT_FILES, rumors: RANDOM_TEXT_FILES.rumors.replace(/390/u, 'bad') };
    assert.equal(getrumor(0, true, { ...env, files }), first);
    assert.deepEqual({ gt: state.gt, gf: state.gf }, cache);
    random.done();
    const failed = { in_mklev: true };
    const noDraw = { rn2: () => assert.fail('failed initialization cannot draw') };
    assert.equal(getrumor(1, true, { state: failed, random: noDraw, files: { rumors: '# comment\nbad\n' } }),
        'Error reading "rumors".');
    assert.equal(failed.gt.true_rumor_size, -1);
    const inaccessible = { get rumors() { assert.fail('failed cache must guard before file access'); } };
    assert.equal(getrumor(1, true, { state: failed, random: noDraw, files: inaccessible }), '');
});

test('getrumor subtracts accepted wide LP64 offsets before passing the bounded chunk to RNG', () => {
    const source = readFileSync(new URL('../nethack-c/upstream/src/rumors.c', import.meta.url), 'utf8');
    assert.match(source, /filechunksize = endpos - startpos;/u);
    assert.match(source, /chunkoffset = \(long\) \(\*rng\)\(\(int\) filechunksize\);/u);
    // Reviewer counterexample: both offsets round to 2^53+4 as Numbers,
    // although C's exact start 2^53+3 leaves a one-byte positive chunk.
    const state = { in_mklev: true };
    const random = scriptedRandom([{ bound: 2, result: 1 }, { bound: 1, result: 0 }]);
    assert.equal(getrumor(0, true, { state, random,
        files: { rumors: '# generated\n1,1,20000000000003;1,1,30;0,0,90\n' },
    }), '', 'the byte-file adapter accepts positive seeks beyond EOF; reads leave the initialized output empty');
    assert.equal(state.gt.true_rumor_start, 0x20000000000003n);
    assert.equal(state.gt.true_rumor_end, 0x20000000000004n);
    random.done(); // Must observe rn2(1), despite both reads reaching EOF.
});

test('get_rnd_line retains stdio cursor and buffer when source seeks or reads fail', () => {
    // A negative signed seek fails without moving the already-open cursor.
    // The successful first read must survive the second failed read at EOF.
    const file = { position: 0 };
    const data = `${xcrypt('retained')}\n`;
    const random = scriptedRandom([{ bound: 4, result: 0 }]);
    assert.equal(get_rnd_line(data, random, -16n, -12n, 0, BUFSZ, file), 'retained');
    assert.equal(file.position, BigInt(data.length));
    random.done();

    // A positive seek past EOF succeeds at its exact LP64 position. Neither
    // failed fgets replaces the initially empty buffer or rounds the cursor.
    const wideFile = { position: 0 };
    const wideRandom = scriptedRandom([{ bound: 1, result: 0 }]);
    assert.equal(get_rnd_line(data, wideRandom, 0x20000000000003n,
        0x20000000000004n, 0, BUFSZ, wideFile), '');
    assert.equal(wideFile.position, 0x20000000000003n);
    wideRandom.done();
});
