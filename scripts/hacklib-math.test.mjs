// Pin hacklib.c's arithmetic helpers. Every expected value below is derived by
// reading hacklib.c, not by running the JavaScript and recording what it
// produced.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { is_in_usignarr, isqrt, strncmpi } from '../js/hacklib.js';

test('is_in_usignarr searches only the first arrlen entries', () => {
    // hacklib.c is_in_usignarr() loops i < arrlen: 7 sits at index 2, so a
    // length of 3 finds it and a length of 2 does not; 9 is absent.
    assert.equal(is_in_usignarr(7, [4, 5, 7], 3), true);
    assert.equal(is_in_usignarr(7, [4, 5, 7], 2), false);
    assert.equal(is_in_usignarr(9, [4, 5, 7], 3), false);
});

test('isqrt truncates the square root toward zero', () => {
    // hacklib.c isqrt() subtracts 1, 3, 5, ... while the remainder allows it,
    // so it counts the odd numbers below val: the floor of the square root.
    assert.deepEqual(
        [0, 1, 2, 3, 4, 8, 9, 10].map(isqrt),
        [0, 1, 1, 1, 2, 2, 3, 3],
    );
    // The two values spell.c percent_success() reaches for a level 3 spell at
    // Basic (900 * 1 + 2000) and at Unskilled (900 * 7 + 2000). 53 * 53 is
    // 2809 and 54 * 54 is 2916; 91 * 91 is 8281 and 92 * 92 is 8464.
    assert.equal(isqrt(2900), 53);
    assert.equal(isqrt(8300), 91);
});

test('isqrt answers zero for a value below one', () => {
    // The loop condition `val >= odd` is false immediately, so C returns 0
    // rather than looping forever on a negative argument.
    assert.deepEqual([-1, -900].map(isqrt), [0, 0]);
});

// C ref: hacklib.c strncmpi() (717-734). It folds ASCII letters with lowc(),
// returns early when either string ends, and treats an equal prefix as equal
// when the count reaches zero.
test('strncmpi preserves counted ASCII case-insensitive comparison', () => {
    assert.deepEqual(
        [
            strncmpi('Shopkeeper', 'shopkeeper', 32),
            strncmpi('shop', 'shopkeeper', 4),
            strncmpi('shop', 'shopkeeper', 5),
            strncmpi('shopkeeper', 'shop', 32),
            strncmpi('shopkeeper', 'shopkeepz', 32),
            strncmpi('Shop', 'shop', 0),
            strncmpi('aX', 'A\0', 32),
            strncmpi('a\0z', 'A\0q', 32),
        ],
        [0, 0, -1, 1, -1, 0, 1, 0],
    );
});
