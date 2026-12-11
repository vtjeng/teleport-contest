// Focused tests for the pure parts of tools/synthetic/ (tools/synthetic/README.md):
// the seeded PRNG and rc helpers every generator uses, generator determinism
// against batches recorded in Phase I, the text edits recorder.mjs makes to
// the kit's recorder, and the tally's split of tool failures from port
// results. The tests that run a generator spawn it, since a generator writes
// its output when imported.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VALID_CHARACTERS, buildRc, makeRng, tokenize } from '../tools/synthetic/lib.mjs';
import { KIT_EDITS, KIT_RECORDER, editedKitSource } from '../tools/synthetic/recorder.mjs';
import { TOOL_FAILURES, summarize } from '../tools/synthetic/tally.mjs';
import { corpusGame } from '../tools/synthetic/corpus-games.mjs';
import { gainsFromLcov } from '../tools/coverage-map/game-gains.mjs';
import { cutAtMismatch, ddmin, freezeRecording, movesOf, partition, probeConfigPath, recipeFor, roundCandidates, unitsOf } from '../tools/synthetic/ddmin.mjs';
import { category, groupKey } from '../tools/synthetic/group-key.mjs';
import { annotateSegment, applyEdit, characterNeighbours, classKey, menuLetters, countChoices, editRcOption, editSites, monsterChoices, promptLetters, sampleEdits, wishBody, wishChoices } from '../tools/synthetic/neighbourhood.mjs';
import { decRecording } from '../tools/synthetic/dec-screens.mjs';
import { LAUNCH_EDITS, createReplayWorkspaces, editedJsmainSource } from '../tools/synthetic/replay-workspaces.mjs';
import { phase2LaunchFields, runJsSession } from './diff-fresh.mjs';
import { decodeScreen, renderCell } from '../frozen/screen-decode.mjs';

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

test('partition splits a list into n contiguous parts of near-equal size', () => {
    // 10 units in 3 parts: the cut points are floor(i * 10 / 3) = 0, 3, 6, 10,
    // so the last part takes the remainder.
    assert.deepEqual(partition([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3), [[1, 2, 3], [4, 5, 6], [7, 8, 9, 10]]);
    // n equal to the length gives single units (ddmin's finest granularity).
    assert.deepEqual(partition(['a', 'b', 'c'], 3), [['a'], ['b'], ['c']]);
});

test('a ddmin round tests the subsets, then the complements unless n is 2', () => {
    // n = 2: the complement of each half is the other half, so only the two
    // halves are tested.
    assert.deepEqual(roundCandidates([1, 2, 3, 4], 2).map((c) => [c.kind, c.units]),
        [['subset', [1, 2]], ['subset', [3, 4]]]);
    // n = 3 over 6 units: three subsets, then three complements in order.
    assert.deepEqual(roundCandidates([1, 2, 3, 4, 5, 6], 3).map((c) => [c.kind, c.units]), [
        ['subset', [1, 2]], ['subset', [3, 4]], ['subset', [5, 6]],
        ['complement', [3, 4, 5, 6]], ['complement', [1, 2, 5, 6]], ['complement', [1, 2, 3, 4]],
    ]);
});

test('ddmin finds the 1-minimal failing input of Zeller and Hildebrandt\'s example', async () => {
    // The paper's example: of the units 1..8 the test fails only when 1, 7
    // and 8 are all present, so [1, 7, 8] is the one 1-minimal result.
    const fails = (c) => [1, 7, 8].every((x) => c.includes(x));
    const check = async (cands) => cands.map((c) => ({ fails: fails(c) }));
    // wave 1 is sequential ddmin: 18 tests (the empty input, then six
    // rounds), with 10 repeats answered from the cache.
    const seq = await ddmin([1, 2, 3, 4, 5, 6, 7, 8], check, { wave: 1 });
    assert.deepEqual([seq.units, seq.minimal, seq.probes, seq.cacheHits, seq.rounds], [[1, 7, 8], true, 18, 10, 6]);
    // wave 16 tests each round at once: the same result in 6 waves, at the
    // cost of 5 more tests than the sequential run.
    const par = await ddmin([1, 2, 3, 4, 5, 6, 7, 8], check, { wave: 16 });
    assert.deepEqual([par.units, par.minimal, par.probes, par.waves], [[1, 7, 8], true, 23, 6]);
});

test('ddmin stops at maxProbes and says the result is not minimal', async () => {
    // A budget of 5 tests runs out in the second round, before any candidate
    // fails, so the input comes back whole and not 1-minimal.
    const check = async (cands) => cands.map((c) => ({ fails: [1, 7, 8].every((x) => c.includes(x)) }));
    const r = await ddmin([1, 2, 3, 4, 5, 6, 7, 8], check, { wave: 1, maxProbes: 5 });
    assert.deepEqual([r.units, r.minimal, r.probes], [[1, 2, 3, 4, 5, 6, 7, 8], false, 5]);
});

test('ddmin continues from the cut a failing test returns, and tries the empty input first', async () => {
    // The test fails when 5 is present and cuts everything after 5, as
    // reduce.mjs cuts a probe after its first mismatch: the second half
    // [5..8] fails and is cut to [5], three tests in all.
    const cutting = async (cands) => cands.map((c) => (c.includes(5) ? { fails: true, units: c.filter((x) => x <= 5) } : { fails: false }));
    const r = await ddmin([1, 2, 3, 4, 5, 6, 7, 8], cutting, { wave: 16 });
    assert.deepEqual([r.units, r.probes], [[5], 3]);
    // A failure that needs no units (a mismatch on the first screen) ends
    // after the single test of the empty input.
    const always = await ddmin([1, 2, 3], async (cands) => cands.map(() => ({ fails: true })));
    assert.deepEqual([always.units, always.probes], [[], 1]);
});

test('ddmin keeps shrinking when a smaller candidate shares a cached test', { timeout: 5000 }, async () => {
    // 'm' stands for a segment marker: a unit that changes no recipe, so the
    // cache key ignores it. ['m', 5] fails first; its subset [5] then has the
    // same key, and its cached outcome names the larger ['m', 5]. Taking that
    // as the next input looped forever on the cloud run reduce-proof-457a82a7.
    const keyOf = (u) => JSON.stringify(u.filter((x) => x !== 'm'));
    // Each failing test returns its input as its cut, as reduce.mjs does.
    const check = async (cands) => cands.map((c) => ({ fails: c.includes(5), units: c }));
    const r = await ddmin(['m', 5, 6, 7], check, { wave: 16, keyOf });
    // Tests: the empty input, ['m', 5] and [6, 7]; then [5] from the cache.
    assert.deepEqual([r.units, r.probes, r.minimal], [[5], 3, true]);
});

test('a game\'s key units are cut after a row\'s first mismatch and rebuilt into a recipe', () => {
    // Three segments; segment 1 starts with an extended command, which
    // tokenize() keeps whole as one unit of 6 keys.
    const frozen = freezeRecording({ segments: [
        { seed: 1, nethackrc: 'OPTIONS=name:Ann', moves: 'ab', steps: [{}, {}, {}] },
        { seed: 2, nethackrc: 'OPTIONS=name:Ann', moves: '#pray\nyz', steps: [] },
        { seed: 3, nethackrc: 'OPTIONS=name:Ann', moves: 'q', steps: [] },
    ] });
    assert.equal(frozen[0].steps, undefined);
    const units = unitsOf(frozen);
    // One empty marker unit starts each segment.
    assert.deepEqual(units.map((u) => `${u.seg}:${JSON.stringify(u.text)}`),
        ['0:""', '0:"a"', '0:"b"', '1:""', '1:"#pray\\n"', '1:"y"', '1:"z"', '2:""', '2:"q"']);
    // A mismatch at segment 1, step 3 (the screen after its third key) keeps
    // segment 0 whole, the first 3 keys of segment 1 (splitting the command)
    // and no later segment.
    assert.deepEqual(movesOf(cutAtMismatch(units, { first: { segment: 1, step: 3 } })), ['ab', '#pr']);
    // A game that ended early keeps only the keys C read in each segment
    // (cKeys): 1 of segment 0, and 7 of segment 1 before its step-7 mismatch.
    assert.deepEqual(movesOf(cutAtMismatch(units, { first: { segment: 1, step: 7 }, cKeys: [1, 7, 1] })), ['a', '#pray\ny']);
    // Step 0 keeps no key of the segment, but keeps the segment itself.
    assert.deepEqual(movesOf(cutAtMismatch(units, { first: { segment: 1, step: 0 } })), ['ab', '']);
    // Deleting segment 2's units drops the segment; segment 0 always stays.
    assert.deepEqual(recipeFor(frozen, units.filter((u) => u.seg < 2)).segments.map((s) => [s.seed, s.moves]), [[1, 'ab'], [2, '#pray\nyz']]);
    assert.deepEqual(recipeFor(frozen, []).segments.map((s) => [s.seed, s.moves]), [[1, '']]);
});

test('a probe\'s configfile_path is its own and as long as the original\'s', () => {
    // The corpus path of a 7-character id; the tag replaces the tail of the
    // directory, keeping the length C prints.
    const original = '/tmp/nhrc/recipes/synthetic/abc-001/.nethackrc';
    const a = probeConfigPath(original, '-r0p0001');
    const b = probeConfigPath(original, '-r0p0002');
    assert.equal(a, '/tmp/nhrc/recipes/synthetic-r0p0001/.nethackrc');
    assert.equal(a.length, original.length);
    assert.notEqual(a, b);
    assert.throws(() => probeConfigPath('/home/x/.nethackrc', '-r0p0001'), /not under \/tmp\/nhrc\//u);
    // recipeFor() applies it to each segment that has a configfile_path.
    const recipe = recipeFor([{ seed: 1, moves: 'a', configfile_path: original }], [{ seg: 0, text: 'a' }], (p) => probeConfigPath(p, '-r0p0003'));
    assert.equal(recipe.segments[0].configfile_path, '/tmp/nhrc/recipes/synthetic-r0p0003/.nethackrc');
});

test('the reducer\'s predicate key masks the hero\'s name and the digits of a screen row', () => {
    // Two top-line mismatches that differ only in the hero's name and a
    // count: deleting keys changes such numbers, and the key must not.
    const row = (name, gold) => ({ status: 'fail', failKind: 'screen', character: { name },
        first: { row: 0, column: 0, cellKind: 'char', cRow: `Hello ${name}, ${gold} gold`, jsRow: `Hello ${name}, ${gold + 1} gold` } });
    assert.equal(groupKey(row('Ann', 12)), 'top line: C "Hello <name>, # gold"');
    assert.equal(groupKey(row('Bob', 7)), groupKey(row('Ann', 12)));
    assert.equal(category(row('Ann', 1)), 'fail:screen');
    // C's config-error count names the recorder's temporary HOME, whose
    // six-character mkdtemp suffix differs in every recording: the two
    // suffixes here, one with a digit, give one key.
    const rcError = (dir) => ({ status: 'fail', failKind: 'screen', character: { name: 'Ann' },
        first: { row: 3, column: 0, cellKind: 'char', cRow: `2 errors in /w/tmp/${dir}/home/.nethackrc.`, jsRow: '' } });
    assert.equal(groupKey(rcError('nh-rec-jWvoES')), 'text row: C "# errors in /w/tmp/nh-rec-*/home/.nethackrc."');
    assert.equal(groupKey(rcError('nh-rec-VW4pEQ')), groupKey(rcError('nh-rec-jWvoES')));
});

// A recorded segment for the failure-neighbourhood operators: each step's
// screen is the top line plus a map row, and the cursor sits on the top line
// (row 0) while C waits for an answer there, on the map (row 5) otherwise.
// Step i is the screen before key i.
function neighbourhoodSegment() {
    const moves = '\x17dagger\rzbh20s#pray\ry';
    const at = (top, row = 0) => ({ screen: `${top}\n\n\n\n\n     @`, cursor: [top.length, row, 1] });
    const map = at('', 5);
    const steps = [
        map, // \x17: the wish command, at the map
        ...['', 'd', 'da', 'dag', 'dagg', 'dagge', 'dagger'].map((t) => at(`For what do you wish? ${t}`.trimEnd())), // dagger\r
        map, // z
        at('What do you want to zap? [a-cf or ?*]'), // b
        at('In what direction?'), // h
        map, map, map, // 2 0 s
        map, at('#'), at('# p'), at('# pr'), at('# pra'), at('# pray'), // #pray\r
        at('Are you sure you want to pray? [yn] (n)'), // y
        map, // the screen after the last key
    ];
    return { seed: 9, datetime: '20260615120000', nethackrc: 'OPTIONS=name:Ann,role:Valkyrie,race:human,gender:female,align:lawful\nOPTIONS=!autopickup,time\n', moves, steps };
}
// A small wish-names.json: two weapons and a food.
const NB_VOCAB = { objects: [{ name: 'dagger', cls: 'weapon' }, { name: 'knife', cls: 'weapon' }, { name: 'apple', cls: 'food' }], monsters: ['jackal', 'fox', 'coyote', 'werejackal', 'little dog'] };

test('a recorded segment is read as the commands and answers C asked for', () => {
    const units = annotateSegment(neighbourhoodSegment());
    assert.deepEqual(units.map((u) => [u.kind, u.text]), [
        ['command', '\x17'], ['wish', 'dagger\r'], ['command', 'z'], ['item', 'b'], ['dir', 'h'],
        ['command', '20s'], ['command', '#pray\r'], ['yn', 'y'],
    ]);
    // The zap prompt's "[a-cf or ?*]" offers a, b, c and f.
    assert.deepEqual(units[3].choices, ['a', 'b', 'c', 'f']);
    // "20s" is a count of 20 for the search command.
    assert.deepEqual([units[5].count, units[5].after], [20, 's']);
    assert.equal(units[6].ext, 'pray');
    // "[yn] (n)" offers y and n.
    assert.deepEqual(units[7].choices, ['y', 'n']);
    // A key C did not read (no step before it) is left out.
    const seg = neighbourhoodSegment();
    seg.steps = seg.steps.slice(0, 3); // C read 2 keys: \x17 and d
    assert.deepEqual(annotateSegment(seg).map((u) => u.text), ['\x17', 'd']);
});

test('the value helpers of the neighbourhood operators', () => {
    // A range, a single letter and gold, as invent.c getobj() prints them.
    assert.deepEqual(promptLetters('a-cf$ or'), ['a', 'b', 'c', 'f', '$']);
    // A menu drawn over the map from column 5: the map's "q - x" left of it
    // is not a menu row.
    assert.deepEqual(menuLetters(['@··  Pick one', 'q - xa - apple', '·    b - box', '·    (end)']), ['a', 'b']);
    // readobjnam() strips a count, a blessing and an enchantment.
    assert.equal(wishBody('2 blessed +3 long sword'), 'long sword');
    // Other weapons than the dagger, then the dagger blessed, cursed, ...
    const w = wishChoices('dagger', NB_VOCAB.objects);
    assert.deepEqual(w.same, ['knife']);
    assert.equal(w.variants[0], 'blessed dagger');
    // The names one place either side of 'coyote' with near = 1.
    assert.deepEqual(monsterChoices('coyote', NB_VOCAB.monsters, 1).close, ['fox', 'werejackal']);
    // 20 becomes 1, 19, 21, 40 or 30; a count of 1 never stays 1 or goes to 0.
    assert.deepEqual(countChoices(20), [1, 19, 21, 40, 30]);
    assert.deepEqual(countChoices(1), [2, 11]);
    // A lawful human female Valkyrie has 8 valid characters one field away:
    // 6 other lawful human roles (Archeologist, Caveman, Knight, Monk,
    // Priest, Samurai), a dwarf, and a neutral Valkyrie; a male Valkyrie and
    // a chaotic one are invalid (role.c).
    const c = characterNeighbours({ role: 'Valkyrie', race: 'human', gender: 'female', align: 'lawful' });
    assert.equal(c.length, 8);
    assert.ok(c.some((x) => x.role === 'Valkyrie' && x.race === 'dwarf'));
    assert.ok(c.some((x) => x.role === 'Valkyrie' && x.align === 'neutral'));
    // A toggle edits the token in place; an addition gets its own line.
    assert.equal(editRcOption('OPTIONS=a,!autopickup,b\n', '!autopickup', 'autopickup'), 'OPTIONS=a,autopickup,b\n');
    assert.equal(editRcOption('OPTIONS=a\n', null, 'time'), 'OPTIONS=a\nOPTIONS=time\n');
});

test('each neighbourhood edit changes one unit, option or character field', () => {
    const seg = neighbourhoodSegment();
    const recording = { segments: [seg] };
    const recipe = { version: 5, segments: freezeRecording(recording) };
    const witness = { recipe, recording };
    const sites = editSites(witness, NB_VOCAB);
    // The dagger can become the knife (same class) and keeps its Return.
    assert.deepEqual(sites['wish-object'][0].choices, ['knife\r']);
    assert.deepEqual(sites['item-letter'][0].choices, ['a', 'c', 'f']);
    assert.equal(sites.direction[0].choices.length, 10); // DIRECTIONS less h
    assert.deepEqual(sites['yes-no'][0].choices, ['n']);
    // One insertion site before each of the 4 actions, none after the last
    // key of the last segment; one deletion per action.
    assert.equal(sites['command-insert'].length, 4);
    assert.deepEqual(sites['action-delete'].map((s) => s.from), ['\x17dagger\r', 'zbh', '20s', '#pray\ry']);
    // The rc has !autopickup and time to toggle, and the Valkyrie 8 neighbours.
    assert.deepEqual(sites.option[0].choices.slice(0, 2), [{ from: '!autopickup', to: 'autopickup' }, { from: 'time', to: '!time' }]);
    assert.equal(sites.character[0].choices.length, 8);
    const edit = (op, to) => applyEdit(recipe, { op, ...sites[op][0], to }).segments[0];
    assert.equal(edit('wish-object', 'knife\r').moves, '\x17knife\rzbh20s#pray\ry');
    assert.equal(edit('count', '40s').moves, '\x17dagger\rzbh40s#pray\ry');
    assert.equal(edit('command-insert', 's').moves, 's\x17dagger\rzbh20s#pray\ry');
    assert.ok(sites['command-insert'].every((x) => x.start < seg.moves.length));
    assert.equal(applyEdit(recipe, { op: 'action-delete', ...sites['action-delete'][1], to: '' }).segments[0].moves, '\x17dagger\r20s#pray\ry');
    assert.match(edit('character', { role: 'Valkyrie', race: 'dwarf', gender: 'female', align: 'lawful' }).nethackrc, /role:Valkyrie,race:dwarf,gender:female,align:lawful/u);
    // The seed and date never change.
    assert.equal(edit('direction', 'k').seed, 9);
    assert.equal(edit('direction', 'k').datetime, '20260615120000');
    // Sampling: deterministic for a seed, distinct recipes, none equal to the
    // witness, and every operator with a site drawn before any twice.
    const a = sampleEdits(witness, sites, 12, makeRng(5));
    const b = sampleEdits(witness, sites, 12, makeRng(5));
    assert.deepEqual(a, b);
    const keys = a.map((e) => JSON.stringify(e.recipe));
    assert.equal(new Set(keys).size, 12);
    assert.ok(!keys.includes(JSON.stringify(recipe)));
    const ops = Object.keys(sites);
    assert.deepEqual(new Set(a.slice(0, ops.length).map((e) => e.edit.op)), new Set(ops));
    // An operator of weight 0 is never drawn.
    assert.ok(sampleEdits(witness, sites, 20, makeRng(6), { 'command-insert': 0 }).every((e) => e.edit.op !== 'command-insert'));
});

test('a defect class key ignores where on the map a wrong glyph shows', () => {
    // The pilot's DECgraphics boulder: one wrong cell ('o' drawn as '⎺') on
    // two rows of an animation frame gives two group keys but one class.
    const anim = (cRow, jsRow) => ({ status: 'fail', failKind: 'anim', character: { name: 'Ann' }, first: { kind: 'anim', row: 5, cRow, jsRow } });
    const a = anim('       │··/o\\··│', '       │··/⎺\\··│');
    const b = anim('       ┐·/o\\···│', '       ┐·/⎺\\···│');
    assert.notEqual(groupKey(a), groupKey(b));
    assert.equal(classKey(a, groupKey(a)), "cell: C 'o' vs JS '⎺'");
    assert.equal(classKey(b, groupKey(b)), classKey(a, groupKey(a)));
    // A text row's class is what the port printed, digits masked: two C
    // experience lines that differ in wording, where the port printed the
    // same line, are one class.
    const text = (cRow) => ({ status: 'fail', failKind: 'screen', character: { name: 'Ann' }, first: { kind: 'screen', row: 3, column: 2, cRow, jsRow: '  It is nighttime.' } });
    const x = text('  You have 0 experience points, 20 needed to attain level 2.');
    const y = text('  You have 50 experience points.');
    assert.equal(classKey(x, groupKey(x)), 'screen text: JS "It is nighttime."');
    assert.equal(classKey(y, groupKey(y)), classKey(x, groupKey(x)));
    // A row one side left blank is one class whatever the other side shows:
    // the pilot's welcome line, which names the role, that C had cleared.
    const blank = (jsRow) => ({ status: 'fail', failKind: 'screen', character: { name: 'Ann' }, first: { kind: 'screen', row: 0, column: 0, cRow: '', jsRow } });
    const w1 = blank('Hello Ann, welcome to NetHack!  You are a neutral male human Healer.');
    const w2 = blank('Aloha Ann, welcome to NetHack!  You are a neutral male human Tourist.');
    assert.equal(classKey(w1, groupKey(w1)), 'screen top line: C blank');
    assert.equal(classKey(w2, groupKey(w2)), classKey(w1, groupKey(w1)));
    // A map cell the port left blank, an object in one game and a staircase
    // in another (the pilot's sd-00059 and a neighbour), whether or not the
    // rest of the row is blank too.
    const cell = (ch, jsRow) => ({ status: 'fail', failKind: 'screen', character: { name: 'Ann' }, first: { kind: 'screen', row: 9, column: 48, cRow: `##${' '.repeat(46)}${ch}`, jsRow } });
    assert.equal(classKey(cell('%', '##'), groupKey(cell('%', '##'))), 'cell: JS blank');
    assert.equal(classKey(cell('<', ''), groupKey(cell('<', ''))), 'cell: JS blank');
    // A passing row has no class.
    assert.equal(classKey({ status: 'pass' }, null), null);
});

test('js-replay.mjs reads every DECgraphics symbol in a C screen as the port draws it', () => {
    // Row 14 of the screen after the 7th key of the reduced game rc-00006
    // (symset:DECgraphics, cloud run reduce-proof-457a82a7): a fountain
    // beside a door, among water and walls inside shift-out spans. C sends
    // the fountain as '{' at column 43, which the DEC set draws as 'π', the
    // character the port reports.
    const row = '\u001b[5C#\u001b[16C#\u001b[33m\u000ex\u001b[90m~~\u001b[33mx\u001b[90m~~~\u001b[33mx\u001b[90m~~\u001b[33mx\u001b[90m~~\u001b[33mx\u001b[90m~~\u001b[33mx\u001b[90m~\u001b[33m\u000f+\u001b[90m\u000e~\u001b[39m{\u001b[90m~\u001b[33mx\u001b[90m~\u001b[33mx\u001b[90m~~\u001b[33mx\u001b[90m~~\u001b[33mx\u001b[90m~\u001b[33mx\u001b[39m\u000f\u001b[14C#';
    const charAt = (screen, col) => renderCell(decodeScreen(screen)[0][col]);
    // frozen/screen-decode.mjs alone leaves the fountain as '{': the old
    // js-replay.mjs reading, a false mismatch against the port.
    assert.equal(charAt(row, 43), '{');
    // decRecording() translates the whole DEC set, as the judge's runner does.
    const translated = decRecording({ segments: [{ steps: [{ screen: row }, { key: 'a' }] }] });
    const screen = translated.segments[0].steps[0].screen;
    assert.equal(charAt(screen, 43), 'π');
    // The door at column 41 is outside the span and stays as sent; the
    // water after the fountain ('~', DEC '·') translates too.
    assert.equal(charAt(screen, 41), '+');
    assert.equal(charAt(screen, 44), '·');
    // A step without a screen is left alone.
    assert.deepEqual(translated.segments[0].steps[1], { key: 'a' });
    // Animation frames are C screens too: the same row as a frame of a step
    // (rc-00006's first mismatch after the fix above was such a frame).
    const framed = decRecording({ segments: [{ steps: [{ screen: '', animation_frames: [{ screen: row }] }] }] });
    assert.equal(charAt(framed.segments[0].steps[0].animation_frames[0].screen, 43), 'π');
});

test('the replay workspaces launch each segment in its tzOffset zone, as the adapter does', async () => {
    // The anchors must match the checked-in js/jsmain.js, so a change there
    // fails here rather than on a cloud VM.
    const source = readFileSync(join(ROOT, 'js', 'jsmain.js'), 'utf8');
    assert.match(editedJsmainSource(source), /recorderIsDst,\n {8}tzOffset,\n/u);
    assert.equal(LAUNCH_EDITS.length, 1);
    // phase2LaunchFields() passes only an integer tzOffset; a Phase I
    // segment, which has none, keeps the Phase I launch.
    assert.deepEqual(phase2LaunchFields({ tzOffset: 240 }), { tzOffset: 240 });
    assert.deepEqual(phase2LaunchFields({}), {});

    // Batch b1's game vc-00008, segment 0 (cloud run
    // reduce-proof3-a3cf49d2): seed 624710568, datetime 2023-12-27
    // 01:05:39, tzOffset 240 (UTC-4), as a human male chaotic Monk in
    // explore mode. At UTC-4 the clock reads 01:05, so C's ^X says
    // "It is nighttime." (recorded at step 381). Read as New York winter
    // time (UTC-5) it is 00:05, and the port said "It is the midnight hour."
    // The clock line depends only on the datetime, so the two Returns that
    // dismiss the welcome and explore-mode messages, then ^X, reach it at
    // turn 1. The options are the game's own, less the display ones.
    const segment = {
        seed: 624710568, datetime: '20231227010539', tzOffset: 240,
        nethackrc: 'OPTIONS=name:Dagny,role:Monk,race:human,gender:male,align:chaotic\nOPTIONS=playmode:explore,!tutorial,!legacy,time\n',
        moves: '\r\r\u0018', steps: [],
    };
    const clockLine = async (root) => {
        const out = await runJsSession({ version: 5, segments: [segment] }, root);
        assert.equal(out.error, null);
        return out.screens.at(-1).split('\n').map((line) => line.trim()).find((line) => /^It is /u.test(line));
    };
    const workspaces = await createReplayWorkspaces();
    try {
        assert.equal(await clockLine(workspaces.normalRoot), 'It is nighttime.');
        assert.equal(await clockLine(workspaces.diagRoot), 'It is nighttime.');
    } finally {
        workspaces.remove();
    }
    // The unedited js/ (the old js-replay.mjs launch) drops tzOffset.
    assert.equal(await clockLine(ROOT), 'It is the midnight hour.');
});
