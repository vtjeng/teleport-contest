// wintty.c tty_print_glyph() passes the ttychar buffered in gg.gbuf to
// g_putch() (3743-3779), which decides as it prints whether the byte goes out
// in the DEC line-drawing set. In #optionsfull, switching the symset from
// DECgraphics to IBMGraphics_2 does not remap the map until the command ends,
// so docorner()'s display.c row_refresh() reprints the DECgraphics bytes
// under the IBM handling: raw letters, not line drawing. The port once kept
// the line-drawing choice made when the glyph was mapped.

import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { replaySession } from './phase2-replay.mjs';

const RECORDING = fileURLToPath(new URL(
    '../recordings/wintty.c/docorner-reprints-buffered-bytes-under-new-symset.session.json',
    import.meta.url,
));

test('docorner() reprints buffered bytes under the symset in force', async () => {
    const { strict, rng } = await replaySession(RECORDING, {});
    assert.equal(rng.matched, rng.total);
    assert.equal(strict.matched, strict.screens);
});
