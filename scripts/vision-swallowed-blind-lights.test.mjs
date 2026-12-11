// vision.c vision_recalc() tests u.uswallow before Blind: an engulfed hero
// takes the "do nothing" arm even when blind, so the recalculation still
// reaches do_light_sources() (vision.c:703), which marks each light source
// it can place with LSF_SHOW. Only a hero who is blind and not engulfed
// takes the Blind arm, whose `goto skip` passes over do_light_sources().
// The state oracle (tools/cstate) found C's 1 against the port's 0
// (lights[].flags) for a lit candle wished for while engulfed and blind
// (tools/synthetic/state-archive pilot, 2026-12-11). Livesnap's light
// source records carry no such flag, and do_light_sources() recomputes it
// at every recalculation, so the difference is in state only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSegmentStrict as runSegment } from '../js/jsmain.js';
import { game } from '../js/gstate.js';
import { vision_recalc } from '../js/vision.js';
import { new_light_source } from '../js/light.js';
import { BLINDED, LS_OBJECT, OBJ_INVENT } from '../js/const.js';

// light.c LSF_SHOW.
const LSF_SHOW = 0x1;

for (const [swallowed, blind, shown] of [
    // The engulfed and blind hero: C's swallow arm, then do_light_sources().
    [true, true, true],
    // Engulfed and sighted, the same arm.
    [true, false, true],
    // Blind and not engulfed: the Blind arm skips do_light_sources(), so a
    // new source keeps new_light_source()'s flags of 0.
    [false, true, false],
]) {
    test(`vision_recalc light sources swallowed=${swallowed} blind=${blind}`, async () => {
        // Any game in progress; this recipe's 51 keys end at a command.
        const recipe = JSON.parse(readFileSync(new URL('../recipes/vision.c/eyes-wear-remove.session.json', import.meta.url)));
        await runSegment(recipe.segments[0]);
        const state = game;
        const obj = state.invent;
        assert.ok(obj && obj.where === OBJ_INVENT);
        state.u.uswallow = swallowed ? 1 : 0;
        state.u.uprops[BLINDED].intrinsic = blind ? 1 : 0;
        // A light source carried by the hero, at the head of the list, so
        // no earlier source at the hero's square clears its LSF_SHOW.
        new_light_source(state.u.ux, state.u.uy, 2, LS_OBJECT, obj, state);
        const source = state.gl.light_base;
        assert.equal(source.flags, 0);
        vision_recalc(0, { state, redraw: () => {} });
        assert.equal(Boolean(source.flags & LSF_SHOW), shown);
    });
}
