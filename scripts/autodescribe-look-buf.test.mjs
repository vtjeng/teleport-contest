// getpos.c auto_describe() passes firstmatch to custompline() as a pointer.
// When it points at pager.c do_screen_description()'s static look_buf, the
// validity checks evaluated as the other arguments can rewrite it: with
// travel_debug and mention_map, is_valid_travelpt()'s findtravelpath()
// redraws the map through tmp_at(), and the glyph-update notice describes
// the changed furniture with do_screen_description() before custompline()
// formats the line. The port once ran the travel check before the
// description and printed the target's own text.

import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { replaySession } from './phase2-replay.mjs';

const RECORDING = fileURLToPath(new URL(
    '../recordings/getpos.c/autodescribe-look-buf-rewritten-by-travel-check.session.json',
    import.meta.url,
));

test('autodescribe prints look_buf as the travel check leaves it', async () => {
    const { strict, rng } = await replaySession(RECORDING, {});
    assert.equal(rng.matched, rng.total);
    assert.equal(strict.matched, strict.screens);
});
