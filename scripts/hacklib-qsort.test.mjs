// C refs: nethack-c/patches/002-deterministic-qsort.patch, hacklib.c
// nh_deterministic_qsort() and nh_qsort_idx_cmp(); glibc 2.39
// stdlib/qsort.c msort_with_tmp() (js/hacklib.js msort()).
//
// The patched NetHack sorts an index array with the C library's qsort(),
// breaking ties by index. The sorted result is the same on every host; the
// order of the comparator calls is the library's, and invent.c
// sortloot_cmp() makes it visible (docs/testing.md, "The qsort() call
// order"). The Phase II recorder links glibc, so the port makes glibc's
// calls.
//
// experiments/host-parity/qsort-oracle/results/linux-calls.txt is the log
// of a Linux host with glibc 2.39 (results/linux-host.txt): qsort-oracle.c
// sorted every key array in cases.txt with that host's qsort() and printed
// each comparator call. This file fails if the log is missing or if the
// port's calls differ from the log in any case, in order or in argument
// order.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { nh_deterministic_qsort } from '../js/hacklib.js';

const ORACLE = new URL('../experiments/host-parity/qsort-oracle/', import.meta.url);

// Sort elements whose keys are `keys` and return the comparator calls and
// the sorted element indexes in qsort-oracle.c's output format. The
// comparator returns 0 for equal keys, as a NetHack comparator may; the
// wrapper breaks the tie.
function traced(keys) {
    const calls = [];
    const items = keys.map((key, idx) => ({ key, idx }));
    const sorted = nh_deterministic_qsort(items, (a, b) => {
        calls.push([a.idx, b.idx]);
        return (a.key > b.key) - (a.key < b.key);
    });
    assert.equal(sorted, items);
    return { calls, order: items.map((item) => item.idx) };
}

function oracleLine({ calls, order }) {
    return `${calls.map(([a, b]) => `${a},${b} `).join('')}| ${order.join(' ')}`;
}

test('fewer than two elements make no call', () => {
    // The patch's wrapper returns before qsort() when nmemb < 2: an empty
    // array and a single element are its two cases.
    assert.deepEqual(traced([]), { calls: [], order: [] });
    assert.deepEqual(traced([3]), { calls: [], order: [0] });
});

test('the port makes the comparator calls a glibc 2.39 host logged, for every case', () => {
    const cases = readFileSync(new URL('cases.txt', ORACLE), 'utf8')
        .trimEnd().split('\n').map((line) => line.split(' ').map(Number));
    const logged = readFileSync(new URL('results/linux-calls.txt', ORACLE), 'utf8')
        .trimEnd().split('\n');
    assert.equal(logged.length, cases.length);
    // 1,184 cases: 18 for each n from 1 to 64 and 8 for each of 4 larger
    // sizes. A shorter file would test less than the oracle was asked.
    assert.equal(cases.length, 64 * 18 + 4 * 8);
    assert.match(readFileSync(new URL('results/linux-host.txt', ORACLE), 'utf8'),
        /GLIBC 2\.39/u);

    let calls = 0;
    cases.forEach((keys, index) => {
        const result = traced(keys);
        calls += result.calls.length;
        assert.equal(oracleLine(result), logged[index],
            `case ${index + 1} (n = ${keys.length}, keys ${keys.join(' ')})`);
        // The result is the stable order, worked out without the port.
        const stable = keys.map((_, idx) => idx)
            .sort((a, b) => keys[a] - keys[b] || a - b);
        assert.deepEqual(result.order, stable, `case ${index + 1} is sorted stably`);
    });
    assert.ok(calls > 0);
});
