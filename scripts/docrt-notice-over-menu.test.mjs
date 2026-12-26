// display.c docrt_flags() runs vision_recalc(2) before cls(), and the
// "You notice" lines its notice_all_mons() prints reach pline.c vpline()'s
// flush_screen(1) while the menu that wintty.c erase_menu_or_text() is
// dismissing is still on the terminal. flush_screen() prints only the gbuf
// cells marked gnew, so the menu stays around the changed map cells until
// cls() clears the screen after the --More--. The port once rebuilt the whole
// map at that flush and erased the menu (steps 70 to 73 of this recording).

import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { replaySession } from './phase2-replay.mjs';

const RECORDING = fileURLToPath(new URL(
    '../recordings/display.c/docrt-notice-over-dismissed-menu.session.json',
    import.meta.url,
));

test('a notice flushed by docrt() before cls() keeps the dismissed menu', async () => {
    const { strict, rng } = await replaySession(RECORDING, {});
    assert.equal(rng.matched, rng.total);
    assert.equal(strict.matched, strict.screens);
});
