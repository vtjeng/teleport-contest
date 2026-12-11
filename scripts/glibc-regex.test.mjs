// C refs: sys/share/posixregex.c over glibc 2.39's regcomp(), regexec() and
// regerror() (js/glibc_regex.js, selected by js/recorder_host.js).
//
// experiments/host-parity/regex-oracle/results/linux-glibc-2.39.tsv is what
// regex-oracle.c printed on a Linux host with glibc 2.39
// (results/linux-host.txt) for every pattern in cases.jsonl: the regcomp()
// error code and regerror() text, or regexec()'s answer for each text. This
// file asks the port the same questions with the regex path set to linux and
// fails if any answer other than the two listed below differs.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { regex_compile, regex_error_desc, regex_init, regex_match } from '../js/posixregex.js';
import { glibc_regcomp, glibc_regexec } from '../js/glibc_regex.js';
import { recorderHost } from '../js/recorder_host.js';
import { Snapshots } from '../js/undo.js';

const ORACLE = new URL('../experiments/host-parity/regex-oracle/', import.meta.url);

// The port's answer in regex-oracle.c's format for the first `count` texts.
function answer(pattern, texts) {
    const re = regex_init();
    if (!regex_compile(pattern, re)) return `err\t${re.err}\t${regex_error_desc(re)}`;
    return `ok\t${texts.map((text) => (regex_match(text, re) ? '1' : '0')).join('')}`;
}

test('with regex set to linux, the port answers every oracle case as glibc 2.39 did', () => {
    const [header, ...cases] = readFileSync(new URL('cases.jsonl', ORACLE), 'utf8')
        .trimEnd().split('\n').map((line) => JSON.parse(line));
    const logged = new Map(readFileSync(new URL('results/linux-glibc-2.39.tsv', ORACLE), 'utf8')
        .trimEnd().split('\n').map((line) => {
            const tab = line.indexOf('\t');
            return [Number(line.slice(0, tab)), line.slice(tab + 1)];
        }));
    assert.match(readFileSync(new URL('results/linux-host.txt', ORACLE), 'utf8'), /GLIBC 2\.39/u);
    // 17,700 patterns (make-cases.mjs), each answered by the oracle.
    assert.equal(cases.length, 17700);
    assert.equal(logged.size, cases.length);
    const saved = recorderHost.regex;
    recorderHost.regex = 'linux';
    const differ = [];
    try {
        for (const { id, pattern } of cases) {
            const want = logged.get(id);
            // An isolated case's texts are a prefix of the header's list.
            const texts = header.texts.slice(0, want.startsWith('ok\t') ? want.length - 3 : 0);
            if (answer(pattern, texts) !== want) differ.push(pattern);
        }
    } finally {
        recorderHost.regex = saved;
    }
    // The one known difference (js/glibc_regex.js, header comment):
    // "((a{255}){255}){255}" needs more than 16 million NFA states, past the
    // port's 2^20, so it fails with REG_ESPACE; glibc compiles it.
    assert.deepEqual(differ, ['((a{255}){255}){255}']);
});

test('the error texts are glibc\'s', () => {
    const saved = recorderHost.regex;
    recorderHost.regex = 'linux';
    try {
        // One pattern per regcomp() error NetHack can show: "(" leaves a
        // group open (REG_EPAREN), "*" repeats nothing (REG_BADRPT), "a\"
        // ends in a backslash (REG_EESCAPE), "[" is REG_BADPAT because the
        // pattern ends right after it, and "[[:foo:]]" names no class.
        assert.equal(answer('(', []), 'err\t8\tUnmatched ( or \\(');
        assert.equal(answer('*', []), 'err\t13\tInvalid preceding regular expression');
        assert.equal(answer('a\\', []), 'err\t5\tTrailing backslash');
        assert.equal(answer('[', []), 'err\t2\tInvalid regular expression');
        assert.equal(answer('[[:foo:]]', []), 'err\t4\tInvalid character class name');
    } finally {
        recorderHost.regex = saved;
    }
});

test('a back-reference search gives up with REG_ESPACE past its budget', () => {
    // Three groups that can each capture any part of 255 bytes (the most a
    // NetHack message buffer holds) take glibc's matcher more than 2^22 state
    // lookups (REGEXEC_BUDGET), about 65 s in full, so regexec() returns
    // REG_ESPACE (12) after about a second; glibc 2.39 answers 1 (no
    // match). One group stays within the budget and answers as glibc does.
    const { preg } = glibc_regcomp('(.*)\\1(.*)\\2(.*)\\3x');
    assert.equal(glibc_regexec(preg, 'a'.repeat(255)), 12);
    assert.equal(glibc_regexec(glibc_regcomp('(.*)\\1x').preg, 'a'.repeat(255)), 1);
    // A pattern from the random oracle batch of 2026-12-11 on which glibc
    // 2.39 was still running after 5 s: check_subexp_limits() retries a node
    // that sub_epsilon_src_nodes() does not remove, and by its code can do
    // so for ever. Each retry
    // spends a step, so the port gives up with REG_ESPACE instead of hanging.
    const loops = glibc_regcomp('(a*b{0,2}\\>|((^\\W){0,1}(.{0,1}[ab]{0,2}\\3{0,1}|\\3{0,1})*)+){0,1}'
        + '(\\W?((\\1?\\3{0,1}){0,1}[ab]{1,2}){0,1})?');
    assert.equal(glibc_regexec(loops.preg, 'b aa b'), 12);
});

test('a back-reference to a repeated group answers as glibc\'s get_subexp() does', () => {
    // Each answer is what glibc 2.39 returned on a Linux VM (Ubuntu 24.04,
    // regcomp(REG_EXTENDED | REG_NOSUB), regexec() with no match array) on
    // 2026-12-11, except the first, which the recording
    // msgtype-finite-repeat-backref shows. A repetition with an upper bound
    // writes out one copy of the group per repeat, and get_subexp() pairs a
    // '(' only with the first ')' of the group in a state, so a later copy's
    // ')' is never paired. 0 is a match, 1 (REG_NOMATCH) none.
    const cases = [
        // The recording's MSGTYPE=stop pattern and its welcome message, which
        // the recorder shows without a stop: by the POSIX rule the empty
        // group and an empty \1 match after the 'l'. On the VM glibc
        // matched this pattern against none of 13 texts, "l", "lll" and
        // "laa" among them.
        ['l(.*){0,2}\\1{1,}', 'Hello Rebel, welcome to NetHack!  You are a neutral male human Wizard.', 1],
        ['l(.*){0,2}\\1{1,}', 'lll', 1],
        // The same without the repeat on \1, and against "l" alone.
        ['l(.*){0,2}\\1', 'l', 1],
        // One copy of the group: its ')' is the only one, so the empty
        // group and \1 match.
        ['l(.*)\\1', 'l', 0],
        // {2} writes two copies, both required; still no match.
        ['l(.*){2}\\1', 'lll', 1],
        // "laa" is 'l', one 'a' in the group and \1 = "a" by the POSIX rule;
        // glibc says no.
        ['l(a){0,2}\\1', 'laa', 1],
        // Without the repeat the group is captured once, and both agree.
        ['l(a)\\1', 'laa', 0],
        // A group under '+' after its first copy is one copy looping on
        // itself: the second pass takes "a" without (b), and \2 still
        // matches the first pass's "b".
        ['(a(b)?)+\\2', 'abab', 0],
        // Anchors give the nodes after them constraints (copies of the
        // closure); "abab" is "ab" twice.
        ['^(.*)\\1$', 'abab', 0],
        // Groups captured once: "a", "bcd", "d", then \3 = "d".
        ['(a|ab)(c|bcd)(d*)\\3', 'abcdd', 0],
        // The second copy of the group, holding the \> constraint, must be
        // marked duplicated as duplicate_tree() marks it: calc_eclosure_iter()
        // and search_duplicated_node() read the mark. Without it the port
        // answered 1. From the random oracle batch of 2026-12-11.
        ['(\\>b{1,2}){0,2}\\1', 'abba', 0],
    ];
    const saved = recorderHost.regex;
    recorderHost.regex = 'linux';
    try {
        for (const [pattern, text, want] of cases) {
            const { err, preg } = glibc_regcomp(pattern);
            assert.equal(err, 0, pattern);
            assert.equal(glibc_regexec(preg, text), want, `${pattern} against ${text}`);
        }
    } finally {
        recorderHost.regex = saved;
    }
});

test('js/undo.js never walks a compiled pattern', () => {
    // A compiled pattern stays in game state for the rest of the game (each
    // MENUCOLOR, MSGTYPE and AUTOPICKUP_EXCEPTION rule holds one), and
    // js/undo.js's capture compares every object it can reach at every move.
    // It skips an object that is frozen and holds no objects
    // (Snapshots.kidsOf()), so the automaton must be built that way. When
    // each byte set was a Uint8Array, 40 short rules put 668 byte arrays
    // (171,008 bytes) in every capture. The pattern has a bracket, a class
    // operator, an anchor, a repetition, a group and a back-reference, so
    // every kind of state appears.
    const { err, preg } = glibc_regcomp('^(a[b-d]\\w*)x{2,3}\\1');
    assert.equal(err, 0);
    const holder = new Snapshots().holderOf(preg);
    assert.ok(holder.frozen, 'the compiled pattern is frozen');
    assert.equal(holder.frozen.kids.length, 0, 'the walk reaches nothing below it');
});
