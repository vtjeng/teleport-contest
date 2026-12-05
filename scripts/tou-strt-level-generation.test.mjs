import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TOU_STRT_LEVEL_MAP, TOU_STRT_DOORS, TOU_STRT_GUIDES } from '../js/tou_strt_level_data.js';
import { extractTouStrtData, renderTouStrtData } from './generate-tou-strt-level.mjs';
const source = readFileSync('nethack-c/upstream/dat/Tou-strt.lua', 'utf8');
test('Tou-strt generated map and placement tables retain the Lua literals', () => {
    const data = extractTouStrtData(source);
    assert.deepEqual(TOU_STRT_LEVEL_MAP, data.rows);
    assert.deepEqual(TOU_STRT_DOORS, data.doors);
    assert.deepEqual(TOU_STRT_GUIDES, data.guides);
    assert.equal(renderTouStrtData(data), readFileSync('js/tou_strt_level_data.js', 'utf8'));
    // Lua15–36: the throne backslash at 64/3 must survive JS escaping.
    assert.equal(data.rows[3][64], '\\');
    assert.equal(data.doors.length, 18); // Lua54–71 fixed doors, including secrets.
    assert.equal(data.guides.length, 11); // Lua105–115 fixed audience guides.
});
test('special room filling belongs to makelevel or post-topology direct finalization', () => {
    const js = readFileSync('js/mklev.js', 'utf8');
    const luaSource = readFileSync('nethack-c/upstream/src/sp_lev.c', 'utf8');
    const makeSource = readFileSync('nethack-c/upstream/src/mklev.c', 'utf8');
    const cLoader = luaSource.slice(luaSource.indexOf('load_special(const char *name)'));
    assert.ok(!cLoader.includes('fill_special_room(')); // sp_lev.c6454–6503 ends at premap_detect.
    const spJs = readFileSync('js/sp_lev.js', 'utf8');
    const jsFinish = spJs.slice(spJs.indexOf('        async finish() {'), spJs.indexOf('// C ref: sp_lev.c lspo_map(), array form.'));
    assert.ok(!jsFinish.includes('fill_special_room('));
    const cMake = makeSource.slice(makeSource.indexOf('makelevel(void)\n{'), makeSource.indexOf('makelevel(void)\n{') + 8500);
    assert.match(cMake, /Fill all special rooms now, regardless[\s\S]*fill_special_room\(&svr\.rooms\[i\]\);/u); // mklev.c1414–1418 common tail.
    const jsMake = js.slice(js.indexOf('async function makelevel('), js.indexOf('// C ref: mklev.c mk_knox_portal()'));
    // Five special-generation returns and the ordinary common tail all use
    // the shared fill-then-theme helper, which sets level_status.shkready
    // between the two (mklev.c:1423) and marks the level ready after them
    // (mklev.c:1433).
    assert.match(jsMake,
        /const finishLevelGeneration = async \(\) => \{\s*await fillSpecialRooms\(\);\s*(?:\/\/[^\n]*\n\s*)?g\.level_status\.shkready = 1;\s*(?:\/\/[^\n]*\n\s*)?themerooms_post_level_generate\(g\);\s*(?:\/\/[^\n]*\n\s*)?g\.level_status\.making = 0, g\.level_status\.ready = 1;\s*\};/u);
    assert.equal((jsMake.match(/await fillSpecialRooms\(\);/gu) ?? []).length, 1);
    // The below-Medusa procedural maze is another makemaz() branch which
    // needs the same post-generation filling as named special levels.
    assert.equal((jsMake.match(/await finishLevelGeneration\(\);/gu) ?? []).length, 7);
    assert.equal((jsMake.match(/await (?:makemaz|specialLevelApi\.finish)\([^;]*;\n\s+await finishLevelGeneration\(\);\n\s+return;/gu) ?? []).length, 6);
    const finalize = spJs.slice(spJs.indexOf('export async function lspo_finalize_level('), spJs.indexOf('async function finishFixupSpecial('));
    assert.ok(finalize.indexOf('level_finalize_topology();') < finalize.indexOf('await printQueued(fill_special_room(')); // sp_lev.c6055–6059: mineralize first.
});
