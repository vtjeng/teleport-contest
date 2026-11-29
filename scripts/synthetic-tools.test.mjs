// Focused tests for the pure parts of tools/synthetic/ (tools/synthetic/README.md):
// the seeded PRNG and rc helpers every generator uses, generator determinism
// against batches recorded in Phase I, the text edits recorder.mjs makes to
// the kit's recorder, and the tally's split of tool failures from port
// results. The tests that run a generator spawn it, since a generator writes
// its output when imported.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VALID_CHARACTERS, buildRc, makeRng, tokenize } from '../tools/synthetic/lib.mjs';
import { KIT_EDITS, KIT_RECORDER, editedKitSource } from '../tools/synthetic/recorder.mjs';
import { TOOL_FAILURES, summarize } from '../tools/synthetic/tally.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = join(ROOT, 'tools', 'synthetic');
const BATCHES = JSON.parse(readFileSync(join(TOOLS, 'batches.json'), 'utf8'));

function generate(script, args) {
    const dir = mkdtempSync(join(tmpdir(), 'synthetic-test-'));
    try {
        const out = join(dir, 'games.jsonl');
        const r = spawnSync(process.execPath, [join(TOOLS, script), ...args, '--out', out], { encoding: 'utf8', cwd: dir });
        assert.equal(r.status, 0, r.stderr);
        return readFileSync(out);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

test('makeRng gives the sequence every recorded batch was generated from', () => {
    // Seed 20261128 is arbitrary. The four values are what lib.mjs's
    // splitmix32-style generator returned when the toolchain was moved:
    // next() twice, int(100) and range(5, 9). Any change to the generator
    // changes every regenerated batch, so these pin it.
    const rng = makeRng(20261128);
    assert.equal(rng.next(), 0.29603239544667304);
    assert.equal(rng.next(), 0.4157967458013445);
    assert.equal(rng.int(100), 1);
    assert.equal(rng.range(5, 9), 9);
});

test('VALID_CHARACTERS lists every allowed role, race, gender and alignment', () => {
    // 73 is the number of combinations role.c's roles[] and races[] allow
    // masks admit (lib.mjs ROLES and RACE_ALIGNS); the generators cycle
    // through them in shuffled rounds of 73.
    assert.equal(VALID_CHARACTERS.length, 73);
    // A Valkyrie is female only and human or dwarf; a dwarf is lawful only.
    const valk = VALID_CHARACTERS.filter((c) => c.role === 'Valkyrie');
    assert.deepEqual(valk.map((c) => `${c.race}/${c.gender}/${c.align}`).sort(), ['dwarf/female/lawful', 'human/female/lawful', 'human/female/neutral']);
});

test('tokenize keeps extended commands, counts and spaced text answers whole', () => {
    // An extended command with its Enter, a run starting with a letter that
    // holds a space and ends at a CR (a text answer), then a single key.
    assert.deepEqual(tokenize('#pray\nyy12sabc def\rk'), ['#pray\n', 'yy12sabc def\r', 'k']);
    // A count prefix stays with its command; plain keys are single tokens.
    assert.deepEqual(tokenize('12sjj'), ['12s', 'j', 'j']);
});

test('buildRc writes one character line and keeps the first of each option', () => {
    // "TIME:false" repeats the option "time" in another case, and the
    // MSGTYPE line is given twice: both later copies are dropped.
    const rc = buildRc({ name: 'Ann', role: 'Valkyrie', race: 'human', gender: 'female', align: 'neutral' },
        ['time', '!autopickup', 'TIME:false', 'showexp'], ['MSGTYPE=hide "x"', 'MSGTYPE=hide "x"']);
    assert.equal(rc, 'OPTIONS=name:Ann,role:Valkyrie,race:human,gender:female,align:neutral\n'
        + 'OPTIONS=time,!autopickup,showexp\nMSGTYPE=hide "x"\n');
});

test('a generator writes the same games for the same arguments', () => {
    // display-only.mjs with 3 games and an arbitrary seed and prefix; a
    // second run must be byte-identical, and another seed must differ.
    const args = ['--count', '3', '--seed', '424242', '--prefix', 't-'];
    const first = generate('generators/display-only.mjs', args);
    assert.deepEqual(generate('generators/display-only.mjs', args), first);
    assert.notDeepEqual(generate('generators/display-only.mjs', ['--count', '3', '--seed', '424243', '--prefix', 't-']), first);
});

// Four batches whose generators run in about a second each and do not read
// the port's regex engine (batches.json `regexCommit`): bot-long-play
// (batch 5, 3,000 games), display-only (batch 23, 600 games), session-keys
// (batch 1, 5,000 games) and strong-bot (the bot2 pilot, 50 games).
// regenerate.mjs checks the rest.
for (const id of ['bot-long-play', 'display-only', 'session-keys', 'strong-bot']) {
    test(`${id} regenerates its recorded batch byte for byte`, () => {
        const entry = BATCHES.find((e) => e.id === id);
        assert.ok(entry?.sha256, `batches.json has no hash for ${id}`);
        assert.equal(sha256(generate(entry.generator, entry.args)), entry.sha256);
    });
}

test('every kit edit applies to scripts/record-session.mjs exactly once', () => {
    const kit = readFileSync(KIT_RECORDER, 'utf8');
    const edited = editedKitSource(kit);
    for (const [, replacement] of KIT_EDITS) assert.ok(edited.includes(replacement));
    // The edited module must not run the kit's main() on import.
    assert.ok(!/^main\(\)/mu.test(edited));
});

test('a changed kit recorder is refused', () => {
    // Removing the line the controller hook is inserted before stands for any
    // kit change that moves an anchor.
    const kit = readFileSync(KIT_RECORDER, 'utf8').replace('            if (nextKeyIdx < moves.length) {\n', '');
    assert.throws(() => editedKitSource(kit), /changed: an edit's anchor occurs 0 times/u);
});

test('summarize counts matches only over games the tools recorded and replayed', () => {
    // One pass, one port failure with partial metrics, and one row of each
    // tool-failure status, whose metrics (if any) must not count.
    const rows = [
        { status: 'pass', metrics: { screens: { matched: 10, total: 10 }, rng: { matched: 50, total: 50 } } },
        { status: 'fail', metrics: { screens: { matched: 3, total: 8 }, rng: { matched: 20, total: 40 } } },
        ...[...TOOL_FAILURES].map((status) => ({ status, metrics: { screens: { matched: 99, total: 99 }, rng: { matched: 99, total: 99 } } })),
    ];
    const s = summarize(rows);
    assert.equal(s.games, 2 + TOOL_FAILURES.size);
    assert.equal(s.toolFailures, TOOL_FAILURES.size);
    assert.equal(s.compared, 2);
    assert.equal(s.fullyMatched, 1);
    assert.deepEqual(s.screens, { matched: 13, total: 18 });
    assert.deepEqual(s.rng, { matched: 70, total: 90 });
});
