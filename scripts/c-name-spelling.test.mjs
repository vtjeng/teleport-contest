// Keeps the C spellings that code ported from the C changes since 5.0.0
// (16ff59115..f08b2abe3) uses for its locals, constants and helpers. The
// judge's readability reader searches the comment-stripped code for the C
// names a question uses, so a JS name that stands for a C variable, macro or
// function spells it as C does; renaming one back to a JS-only name hides
// that code from the search. The scan strips comments with the kit's own
// normalizer, as the judge does, because several of these names also appear
// in comments.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { stripCommentsAndNormalize } from '../phase2/diff/code-delta.mjs';

// [JS file, C name, the C file and function or macro the JS value stands for].
const C_NAMES = [
    ['js/const.js', 'PARKEDMONSTER', 'monst.h PARKEDMONSTER()'],
    ['js/display.js', 'PARKEDMONSTER', 'display.c see_monsters()'],
    ['js/display.js', 'shown_on_map', 'display.c tmp_at() DISP_TETHER'],
    ['js/dothrow.js', 'tether_released_msg', 'dothrow.c throwit()'],
    ['js/explode.js', 'unmorphed_str', 'explode.c explode()'],
    ['js/mhitu.js', 'total_digestion', 'mhitu.c gulpmu()'],
    ['js/mkobj.js', 'oeaten_reduction', 'mkobj.c shrink_glob()'],
    ['js/mkobj.js', 'percent_reduction', 'mkobj.c shrink_glob()'],
    ['js/mon.js', 'PARKEDMONSTER', 'mon.c movemon_singlemon()'],
    ['js/mon.js', 'above_water', 'mon.c maybe_set_terrain_effects()'],
    ['js/mon.js', 'cant_drown', 'mondata.h cant_drown()'],
    ['js/mon.js', 'was_above_water', 'mon.c maybe_set_terrain_effects()'],
    ['js/nhlua.js', 'boolstr2i', 'nhlua.c get_table_boolean()'],
    ['js/options.js', 'opt_mention_decor', 'allmain.c rcfile_only_this_option(opt_mention_decor)'],
    ['js/options.js', 'txt2key', 'options.c txt2key()'],
    ['js/pager.js', 'temp_buf', 'pager.c do_screen_description()'],
    ['js/pickup.js', 'only_count_targets', 'pickup.c tipcontainer_gettarget()'],
    ['js/pickup.js', 'target_count', 'pickup.c dotip()'],
    ['js/trap.js', 'protect_oid', 'trap.c lava_effects()'],
    ['js/trap_effects.js', 'saddle_oid', 'trap.c trapeffect_landmine()'],
    ['js/zap.js', 'use_corpse_name', 'zap.c revive()'],
];

test('ported code keeps the C names of its locals, constants and helpers', () => {
    // 21 names, the full list when the check was added on 2026-12-05. Add a
    // row when a port spells another C name; the count fails in either
    // direction so that a dropped row is noticed.
    assert.equal(C_NAMES.length, 21);
    const stripped = new Map();
    const missing = [];
    for (const [file, name, origin] of C_NAMES) {
        if (!stripped.has(file))
            stripped.set(file, stripCommentsAndNormalize(file, readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')));
        if (!new RegExp(`(?<![\\w$])${name}(?![\\w$])`, 'u').test(stripped.get(file)))
            missing.push(`${file}: ${name} (${origin})`);
    }
    assert.deepEqual(missing, [], 'spell each of these C names in code, not only in comments');
});
