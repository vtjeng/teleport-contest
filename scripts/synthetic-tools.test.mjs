// Focused tests for the pure parts of tools/synthetic/ (tools/synthetic/README.md):
// the seeded PRNG and rc helpers every generator uses, generator determinism
// against batches recorded in Phase I, the text edits recorder.mjs makes to
// the kit's recorder, the tally's split of tool failures from port results,
// the swarm subset draw, and family-yield.mjs's yield table and weights. The tests that run a generator spawn it, since a generator writes
// its output when imported.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VALID_CHARACTERS, buildRc, makeRng, omitKinds, omitProbeKindsArg, tokenize } from '../tools/synthetic/lib.mjs';
import { KIT_EDITS, KIT_RECORDER, editedKitSource } from '../tools/synthetic/recorder.mjs';
import { TOOL_FAILURES, summarize } from '../tools/synthetic/tally.mjs';
import { corpusGame } from '../tools/synthetic/corpus-games.mjs';
import { gainsFromLcov } from '../tools/coverage-map/game-gains.mjs';
import { entryOf, markSaturated, nextWeights, parseAgg, unseenGroups, yieldTable } from '../tools/synthetic/family-yield.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = join(ROOT, 'tools', 'synthetic');
const BATCHES = JSON.parse(readFileSync(join(TOOLS, 'batches.json'), 'utf8'));

function generate(script, args) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'synthetic-test-')));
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

test('corpusGame renames a game and gives every segment the corpus launch fields', () => {
    // One bot game of two segments, the second with its own tzOffset (300,
    // New York standard time), which must be kept; the first has none and
    // takes DEFAULT_TZ_OFFSET (240).
    const bot = { id: 'g00007', bot: true, segments: [{ seed: 1, nethackrc: '' }, { seed: 2, tzOffset: 300, nethackrc: '' }] };
    const out = corpusGame(bot, 'bot-depth');
    assert.equal(out.id, 'bot-depth-g00007');
    assert.equal(out.sourceId, 'g00007');
    assert.equal(out.entry, 'bot-depth');
    assert.deepEqual(out.segments.map((s) => s.tzOffset), [240, 300]);
    for (const seg of out.segments)
        assert.equal(seg.configfile_path, '/tmp/nhrc/recipes/synthetic/bot-depth-g00007/.nethackrc');
    // The input is not changed.
    assert.equal(bot.segments[0].configfile_path, undefined);
    // A scripted game's launch fields go on its recipe's segments.
    const scripted = corpusGame({ id: 'g1', recipe: { version: 5, segments: [{ seed: 3, moves: 'h' }] } }, 'session-keys');
    assert.equal(scripted.recipe.segments[0].configfile_path, '/tmp/nhrc/recipes/synthetic/session-keys-g1/.nethackrc');
    assert.equal(scripted.recipe.segments[0].tzOffset, 240);
});

test('gainsFromLcov keeps the target lines a profile ran', () => {
    // Targets: hack.c lines 10 and 12, and tty line 5. The export runs hack.c
    // 10 (count 3) and 11 (not a target), skips 12 (count 0), and runs tty 5
    // under an absolute build path; dat/ files are not C and are ignored.
    const index = new Map([['src/hack.c:10', 0], ['src/hack.c:12', 1], ['win/tty/wintty.c:5', 2]]);
    const lcov = ['SF:/build/cov/src/hack.c', 'DA:10,3', 'DA:11,1', 'DA:12,0', 'end_of_record',
        'SF:/build/cov/win/tty/wintty.c', 'DA:5,1', 'end_of_record',
        'SF:/build/cov/dat/x.lua', 'DA:10,1', 'end_of_record'].join('\n');
    assert.deepEqual(gainsFromLcov(lcov, index), [0, 2]);
});

// A stand-in for makeRng() that returns the given next() values in turn, so
// a test can say which draws keep or drop a kind.
function scriptedRng(values) {
    let i = 0;
    const next = () => values[i++];
    return { next, int: (n) => Math.floor(next() * n) };
}

test('omitKinds drops a kind when its draw is under the omit probability', () => {
    // The draws for a and c (0.1 and 0.4) fall under 0.5, so both are
    // dropped; those for b and d (0.6 and 0.9) do not, so both stay.
    assert.deepEqual(omitKinds(scriptedRng([0.1, 0.6, 0.4, 0.9]), ['a', 'b', 'c', 'd'], 0.5), ['b', 'd']);
    // Every draw (0) drops its kind; the fallback draw 0.6 keeps kinds[2]
    // (floor(0.6 * 4) = 2), so a game always keeps one kind.
    assert.deepEqual(omitKinds(scriptedRng([0, 0, 0, 0, 0.6]), ['a', 'b', 'c', 'd'], 0.5), ['c']);
});

test('omitProbeKindsArg reads a probability and refuses anything else', () => {
    assert.equal(omitProbeKindsArg(['--count', '5']), null);
    // 0.5 is the share Groce et al. used for each feature.
    assert.equal(omitProbeKindsArg(['--omit-probe-kinds', '0.5']), 0.5);
    // 0 would omit nothing and 1 everything; neither is a swarm.
    for (const bad of ['0', '1', 'x']) assert.throws(() => omitProbeKindsArg(['--omit-probe-kinds', bad]));
});

test('a generator run with --omit-probe-kinds records the kinds each game kept', () => {
    // Seed 7 and 20 games are arbitrary; 0.5 as above. Every game that drew
    // a mixed probe lists a non-empty subset of display-only.mjs's mixable
    // kinds (FAMILY_WEIGHTS less dbg23) in its sources, and the same
    // arguments give the same bytes.
    const args = ['--count', '20', '--seed', '7', '--omit-probe-kinds', '0.5'];
    const out = generate('generators/display-only.mjs', args);
    assert.equal(sha256(out), sha256(generate('generators/display-only.mjs', args)));
    const mixable = new Set(['inv23', 'look23', 'info23', 'help23', 'msg23', 'opt23', 'name23', 'menu23', 'stat23']);
    let labelled = 0;
    for (const line of out.toString().trim().split('\n')) {
        const label = JSON.parse(line).sources.find((s) => s.startsWith('kinds:'));
        if (!label) continue;
        labelled++;
        const kept = label.slice(6).split('+');
        assert.ok(kept.length >= 1 && kept.every((k) => mixable.has(k)), kept.join('+'));
    }
    // A game has 18 or more probes, three in ten of them mixed, so nearly
    // every game draws one; 15 of 20 is a loose lower bound.
    assert.ok(labelled >= 15, `${labelled} of 20 games labelled`);
});

test('--omit-probe-kinds narrows the probes a mixing family draws', () => {
    // rare-commands' mix12 family draws every probe from the other scenario
    // families. With 0.99 nearly every kind is left out, so a game's probes
    // come from about one kind and their distinct names fall. Seed 7 and 20
    // games are arbitrary; on 11 December 2026 the means were 13.75 distinct
    // names without the option and 4.1 with it, so half is a loose bound.
    const distinct = (buf) => {
        const counts = buf.toString().trim().split('\n').map((l) => new Set(JSON.parse(l).segments.flatMap((s) => s.modeOpts.probes.map((p) => p.name.split(':')[0]))).size);
        return counts.reduce((a, b) => a + b, 0) / counts.length;
    };
    const base = ['--count', '20', '--seed', '7', '--families', 'mix12'];
    assert.ok(distinct(generate('generators/rare-commands.mjs', [...base, '--omit-probe-kinds', '0.99'])) < 0.5 * distinct(generate('generators/rare-commands.mjs', base)));
});

test('entryOf takes the longest batch entry that prefixes a game id', () => {
    const order = ['session-keys', 'session-keys-reseed-a'];
    assert.equal(entryOf('session-keys-reseed-a-g00001', order), 'session-keys-reseed-a');
    assert.equal(entryOf('session-keys-g00001', order), 'session-keys');
    // A name must be followed by '-': 'session-keysx-1' is no entry's.
    assert.equal(entryOf('session-keysx-1', order), 'other');
});

test('parseAgg reads agg.mjs groups, Python-repr copies included, and drops tool failures', () => {
    const agg = parseAgg({
        counts: { overall: { games: 3 }, f: { games: 3 } }, groupCount: 3,
        groups: [
            { key: 'k1', category: 'fail:screen', ids: ['g1', 'g2'] },
            // The tracker's copy of batch 18 holds ids as a Python repr.
            { key: 'k2', category: 'crash', ids: "['g3']" },
            { key: 'c', category: 'cfail', ids: ['g4'] },
        ],
    });
    assert.deepEqual(agg, { games: { f: 3 }, overall: 3, groups: [{ key: 'k1', ids: ['g1', 'g2'] }, { key: 'k2', ids: ['g3'] }] });
    // A summary cut short by agg's --top would undercount the groups.
    assert.throws(() => parseAgg({ counts: {}, groupCount: 2, groups: [] }));
});

test('yieldTable credits lines and groups to the first entry that found them', () => {
    // Half an hour (1,800,000 ms) a game makes each two-game family one
    // core-hour, its late half (the second game by id) half an hour.
    const ms = 1800000;
    const games = [
        { id: 'A-1', family: 'f', ms, gains: [1, 2] },
        { id: 'A-2', family: 'f', ms, gains: [2, 3] },
        { id: 'B-1', family: 'f', ms, gains: [1, 4] },
        { id: 'B-2', family: 'f', ms, gains: [4] },
    ];
    const groups = {
        A: { games: { f: 2 }, overall: 2, groups: [{ key: 'k1', ids: ['1'] }, { key: 'k2', ids: ['2'] }] },
        // k1 was A's, so only k3 is new to B; '9' names no game.
        B: { games: { f: 2 }, overall: 2, groups: [{ key: 'k1', ids: ['2'] }, { key: 'k3', ids: ['1', '2', '9'] }] },
    };
    const t = yieldTable(games, groups, ['A', 'B']);
    const [a, b] = t.rows;
    // A: lines 1, 2, 3 are new; its late game adds 3. Groups k1 and k2 are
    // new, and k2's only member is the late game.
    assert.deepEqual([a.newLines, a.lateNewLines, a.coreHours, a.lateCoreHours, a.newGroups, a.lateNewGroups], [3, 1, 1, 0.5, 2, 1]);
    // B: only line 4 is new, and its first game ran it. k3 is new but has a
    // member in the first half, so the late half adds no group.
    assert.deepEqual([b.newLines, b.lateNewLines, b.newGroups, b.lateNewGroups], [1, 0, 1, 0]);
    assert.deepEqual(t.entries.map((e) => [e.entry, e.newLines, e.newGroups, e.groupCoreHours]), [['A', 3, 2, 1], ['B', 1, 1, 1]]);
    assert.deepEqual(t.unresolved, ['B-9']);
});

test('yieldTable gives no late-half groups when the replay missed some games', () => {
    // Batch 5's first replay covered 1,203 of 3,000 games; here agg counts
    // one of the family's two games, so the late half's groups are unknown
    // and the group cost is half the family's hour.
    const games = [{ id: 'A-1', family: 'f', ms: 1800000, gains: [] }, { id: 'A-2', family: 'f', ms: 1800000, gains: [] }];
    const [row] = yieldTable(games, { A: { games: { f: 1 }, overall: 1, groups: [] } }, ['A']).rows;
    assert.equal(row.lateNewGroups, null);
    assert.equal(row.groupCoreHours, 0.5);
});

test('markSaturated flags families far below the median late-half rate', () => {
    // Every family has 10 late games and one late core-hour. Lines: a, b and
    // d add 100 and c, g and h add 5, so the median is 52.5 and 5 is under a
    // tenth of it. Groups: a, b, d and g add 2, h 1 and c 0, so the median
    // is 2. c adds no group: saturated. g's 2 groups are not under a tenth
    // of 2: not saturated. h's single group does not clear it: saturated.
    // 'small' has 9 late games, too few to judge. The two pilots-b13 rows
    // are in EXTRA_ENTRIES, so their zeros do not lower the medians.
    const row = (family, lateNewLines, lateNewGroups, lateGames = 10, entry = 'x') => ({ entry, family, lateGames, lateCoreHours: 1, lateNewLines, lateNewGroups });
    const rows = [row('a', 100, 2), row('b', 100, 2), row('d', 100, 2), row('c', 5, 0), row('g', 5, 2), row('h', 5, 1),
        row('small', 0, 0, 9), row('p1', 0, 0, 10, 'pilots-b13'), row('p2', 0, 0, 10, 'pilots-b13')];
    assert.deepEqual(markSaturated(rows), { lineMedian: 52.5, groupMedian: 2 });
    assert.deepEqual(rows.map((r) => r.saturated), [false, false, false, true, false, true, null, true, true]);
});

test('unseenGroups gives the Good-Turing singleton share and the Chao1 total', () => {
    // Keys of 7 failing games out of 20 replayed: k1 three times, k2 twice,
    // k3 and k4 once. f1 = 2 and f2 = 1: singletons 2/20 = 0.1 and Chao1
    // 4 + 2 * 2 / (2 * 1) = 6.
    assert.deepEqual(unseenGroups(['k1', 'k1', 'k1', 'k2', 'k2', 'k3', 'k4'], 20), { singletons: 0.1, chao1: 6 });
    // No doubleton: the bias-corrected form, 3 + 3 * 2 / 2 = 6.
    assert.deepEqual(unseenGroups(['a', 'b', 'c'], 10), { singletons: 0.3, chao1: 6 });
});

test('nextWeights shares core-hours by late-half yield and converts them to games', () => {
    // f1 found 30 of the 40 late new lines and 1 of the 2 late new groups:
    // share (0.75 + 0.5) / 2 = 0.625 per late core-hour. f2: (0.25 + 0.5) /
    // 2 = 0.375. f3 found nothing, so its rate 0 is raised to the floor, a
    // tenth of the mean rate (1/3): 1/30. f4 has no row and gets the mean.
    // Core-hour shares are those rates over their sum (1.3667); dividing by
    // core-hours per game (0.02, 0.01, 0.01, and for f4 their mean 0.01333)
    // and scaling to a mean of 10 (40 for four families) gives 12.9, 15.4,
    // 1.4 and 10.3.
    const row = (family, lateNewLines, lateNewGroups, coreHours, lateGames = 10) => ({ entry: 'x', family, games: 100, coreHours, lateGames, lateCoreHours: 1, lateNewLines, lateNewGroups });
    const w = nextWeights([row('f1', 30, 1, 2), row('f2', 10, 1, 1), row('f3', 0, 0, 1)], { entries: ['x'], families: ['f1', 'f2', 'f3', 'f4'], floor: 0.1 });
    assert.equal(w.useGroups, true);
    assert.equal(w.arg, 'f1:13,f2:15,f3:1,f4:10');
    // A late half of 9 games, under MIN_LATE_GAMES, is too small to rate,
    // however much it found: its family gets the mean rate, as f4 did.
    const small = nextWeights([row('f1', 30, 1, 2), row('f5', 500, 9, 1, 9)], { entries: ['x'], floor: 0.1 });
    assert.equal(small.families.find((x) => x.family === 'f5').rate, null);
});
