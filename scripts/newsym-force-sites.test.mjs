// C's newsym_force() is newsym() plus marking the glyph buffer entry new, so
// the next flush_screen() prints that cell, and leaves the tty cursor there,
// even when its glyph is unchanged. The port once called plain newsym() at
// these sites, which moved the cursor in animation frames after a pickup
// (recipes/pickup.c/pickup-then-unseen-missile-frame-cursor). This check
// pins every C call site and requires the JavaScript file that ports it to
// keep as many: a call of js/display.js newsym_force(), or a `gnew = 1`
// marking whose line or the three before it name newsym_force.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const ROOT = join(import.meta.dirname, '..');
const C_SRC = join(ROOT, 'nethack-c', 'upstream', 'src');

// C file -> the JavaScript file that ports its newsym_force() sites. selvar.c
// selection_force_newsyms() is ported in js/getpos.js.
const PORTS = {
    'display.c': 'display.js',
    'pickup.c': 'pickup.js',
    'selvar.c': 'getpos.js',
    'sit.c': 'sit.js',
    'zap.c': 'zap.js',
};
// Read from f08b2abe: display.c counts its definition and see_nearby_objects();
// sit.c has the two throne removals.
const EXPECTED = { 'display.c': 2, 'pickup.c': 1, 'selvar.c': 1, 'sit.c': 2, 'zap.c': 1 };

function cSites() {
    const counts = {};
    for (const file of readdirSync(C_SRC).filter((f) => f.endsWith('.c'))) {
        const n = readFileSync(join(C_SRC, file), 'utf8').split('\n')
            .filter((line) => /\bnewsym_force\(/.test(line)).length;
        if (n) counts[file] = n;
    }
    return counts;
}

function jsSites(file) {
    const lines = readFileSync(join(ROOT, 'js', file), 'utf8').split('\n');
    let n = 0;
    lines.forEach((line, i) => {
        if (/\bfunction newsym_force\(|\bnewsym_force\([^)]*\);/.test(line) && !/^\s*(\/\/|\*)/.test(line)) n++;
        else if (/\bgnew = 1\b/.test(line)) {
            const window = lines.slice(Math.max(0, i - 3), i + 1).join('\n');
            if (/newsym_force/.test(window) && !/function newsym_force/.test(window)) n++;
        }
    });
    return n;
}

test('the C newsym_force() call sites are the ones this check knows', () => {
    assert.deepEqual(cSites(), EXPECTED);
});

test('each ported file keeps every newsym_force() site', () => {
    for (const [cFile, jsFile] of Object.entries(PORTS)) {
        assert.equal(jsSites(jsFile), EXPECTED[cFile], `${jsFile} ports ${cFile}`);
    }
});
