import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { TOU_LOCA_DOORS, TOU_LOCA_LEVEL_MAP } from '../js/tou_loca_level_data.js';
import { extractTouLocaData, renderTouLocaData } from './generate-tou-loca-level.mjs';

const lua = readFileSync('nethack-c/upstream/dat/Tou-loca.lua', 'utf8');
const nhlselC = readFileSync('nethack-c/upstream/src/nhlsel.c', 'utf8');
const shknamC = readFileSync('nethack-c/upstream/src/shknam.c', 'utf8');
const specialLevelC = readFileSync('nethack-c/upstream/src/sp_lev.c', 'utf8');
const makeLevelC = readFileSync('nethack-c/upstream/src/mklev.c', 'utf8');
const mazeC = readFileSync('nethack-c/upstream/src/mkmaze.c', 'utf8');
const wizardCommandsC = readFileSync('nethack-c/upstream/src/wizcmds.c', 'utf8');
const questLevelsJs = readFileSync('js/quest_levels.js', 'utf8');
const shknamJs = readFileSync('js/shknam.js', 'utf8');
const makeLevelJs = readFileSync('js/mklev.js', 'utf8');
const specialLevelJs = readFileSync('js/sp_lev.js', 'utf8');
const wizardCommandsJs = readFileSync('js/wizcmds.js', 'utf8');

test('Tou-loca generated map and door tables retain every Lua cell and fixed door', () => {
    const data = extractTouLocaData(lua);
    assert.deepEqual(data, { rows: TOU_LOCA_LEVEL_MAP, doors: TOU_LOCA_DOORS });
    assert.equal(renderTouLocaData(data), readFileSync('js/tou_loca_level_data.js', 'utf8'));
    assert.equal(data.rows.length, 20); // Tou-loca.lua:8–27.
    assert.ok(data.rows.every(row => row.length === 76)); // Walls and trailing cells included.
    assert.equal(data.doors.length, 35); // Tou-loca.lua:69–103.
    assert.equal(data.doors.filter(([state]) => state === 'locked').length, 4);
});

test('Tou-loca operators and natural shop fill trace to their C callers', () => {
    assert.match(wizardCommandsC, /wiz_level_tele\(void\)[\s\S]*?if \(wizard\)\s*level_tele\(\)/u);
    assert.match(wizardCommandsJs, /export async function wiz_level_tele\([\s\S]*?await level_tele\(state\)/u);
    assert.match(makeLevelC, /makelevel\(void\)[\s\S]*?if \(slev && !Is_rogue_level\(&u\.uz\)\)\s*\{\s*makemaz\(slev->proto\)/u);
    assert.match(mazeC, /makemaz\(const char \*s\)[\s\S]*?if \(load_special\(protofile\)\)/u);
    assert.match(specialLevelJs, /const \{ QUEST_LEVEL_LOADERS \} = await import\('\.\/quest_levels\.js'\)/u);
    assert.match(specialLevelJs, /\.\.\.QUEST_LEVEL_LOADERS/u);
    assert.match(nhlselC, /\{ "__bor", l_selection_or \}[\s\S]*?\{ "__add", l_selection_or \}[\s\S]*?\{ "__sub", l_selection_sub \}/u);
    assert.match(lua, /validtraps = validtraps - \(selection\.area\(15,03,20,05\) \+ selection\.area\(62,03,71,04\)\)/u);
    assert.match(questLevelsJs, /const validTraps = l_selection_sub\(floorSquares, shops\)/u);
    assert.match(questLevelsJs, /const shops = l_selection_or\([\s\S]*?selection_area\(62, 3, 71, 4\)/u);

    assert.match(shknamC, /if \(MON_AT\(sx, sy\)\)\s*\(void\) rloc\(m_at\(sx, sy\), RLOC_NOMSG\);/u);
    assert.match(shknamC, /if \(\(sh = shkinit\(shp, sroom\)\) < 0\)/u);
    assert.match(specialLevelC, /fill_special_room\(struct mkroom \*croom\)[\s\S]*?stock_room\(croom->rtype - SHOPBASE, croom\)/u);
    assert.match(makeLevelC, /makelevel\(void\)[\s\S]*?fill_special_room\(&svr\.rooms\[i\]\)/u);
    assert.match(shknamJs, /const occupant = m_at\(placement\.sx, placement\.sy, state\);\s*const moved = occupant \? rloc\(occupant, RLOC_NOMSG, normalized\) : null;/u);
    assert.match(makeLevelJs, /const fillSpecialRooms = async \(\) => \{[\s\S]*?await printQueued\(fill_special_room\(g\.level\.rooms\[i\], env\)\)/u);
});
