// What a Quendor game's Livesnap export says about the module, checked
// against the text that governs each part (phase2/state/FIELDS.md section
// 4.1.1, phase2/extensions/API.md "Persistent State" and the api calls
// whose results travel in saves). C has no Quendor and the kit's one
// Quendor save is early in a game, so these games reach what that save
// does not: another dungeon layout, an object sent by api.sendObject, the
// pirate migrating with the marked prize, the prize achievement, and a
// game with the module installed but disabled.
//
// Neither the text nor the kit example settles a Quendor level's
// levelOverview sokobanSolved. js/livesnap.js writes the level's
// completionState, as #overview shows it; the other reading is C's
// mapseen flag, true on a branch level without the "sokoban" level flag,
// which only the quarry sets. A map description's color given by an alias
// such as "purple" is written as its canonical name, "magenta"; the other
// reading was the alias as the module gave it. The last two tests pin
// both. The migrating pirate's
// believedHeroPosition and track are written as C holds them, although
// FIELDS 4.1.1 and 6.1 give [0, 0] and an empty track (79040bdb23;
// scripts/livesnap-fields.test.mjs pins C's values).

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { content } from '../phase2/extensions/quendor/index.mjs';
import { validateRecord } from './livesnap-schema.mjs';
import { memoryStorage } from './phase2-replay.mjs';
import { QuendorGame, kitModule } from './quendor-play.mjs';

const MODULES = 'ai.mazesofmenace.phase2.modules.v1';
const DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
// definition.levels, entry (bottom) level first.
const LEVELS = ['colossal-cave', 'quarry', 'flood-dam-3', 'twisty-maze', 'white-house'];
const example = JSON.parse(readFileSync(new URL('../phase2/example/session.json', import.meta.url), 'utf8'));

async function exportOf(g) {
    assert.equal(g.error, null, g.error?.stack);
    assert.equal(g.last.phase, 'command');
    const record = await g.session.exportLivesnap();
    assert.deepEqual(validateRecord(record), []);
    return record;
}

const allObjects = (record) => Object.values(record.game.parts)
    .flatMap((part) => Object.values(part.entities?.objects ?? {}));

// The parts of FIELDS 4.1.1 every Quendor export must meet, whatever the
// game has done.
function checkModuleParts(record) {
    const g = record.game.parts.global;
    // "modules lists them with exact keys {id, version, namespace} ... in
    // config.jsModules order"; "moduleState maps each listed module id to
    // a JSON object holding __host_enabled (always true in a save)
    // alongside the values the module stored with api.state".
    const x = g.extensions[MODULES];
    assert.deepEqual(Object.keys(g.extensions), [MODULES]);
    assert.deepEqual(x.modules, [{ id: 'quendor', version: 5, namespace: 'quendor' }]);
    assert.deepEqual(Object.keys(x.moduleState), ['quendor']);
    assert.equal(x.moduleState.quendor.__host_enabled, true);
    assert.deepEqual(x.moduleState.quendor, game.extensions.moduleState.quendor);
    // "objectTypes and monsterTypes contain the {key, like} records ... in
    // registration order, and artifactTypes the {key} records"; a key is
    // `mod:` and the content id.
    assert.deepEqual(x.objectTypes, content.objects.map((o) => ({ key: `mod:${o.id}`, like: o.like })));
    assert.deepEqual(x.monsterTypes, content.monsters.map((m) => ({ key: `mod:${m.id}`, like: m.like })));
    assert.deepEqual(x.artifactTypes, content.artifacts.map((a) => ({ key: `mod:${a.id}` })));
    // "List ai.mazesofmenace.phase2.modules.v1 in manifest.requirements";
    // the map-descriptions id "if and only if at least one retained level
    // part carries it".
    const described = Object.values(record.game.parts).some((p) => p.extensions?.[DESCRIPTIONS]);
    assert.deepEqual(record.game.manifest.requirements, [...(described ? [DESCRIPTIONS] : []), MODULES].sort());
    // "Every added object type MUST appear in staticOverlays.objectDefinitions
    // with its own declared material override (not its like type's
    // material), omitted/null descriptionSource, no unidentifiedDescription,
    // generationProbability 0"; "it MUST also appear in
    // knowledge.objectTypeKnowledge starting {encountered: true, nameKnown:
    // true}, and never appears in knowledge.objectDiscoveries".
    const definitions = g.staticOverlays.objectDefinitions;
    for (const o of content.objects) {
        const d = definitions[`mod:${o.id}`];
        assert.equal(d.material, o.material ?? definitions[o.like].material, o.id);
        assert.equal(d.descriptionSource ?? null, null);
        assert.equal(d.unidentifiedDescription ?? null, null);
        assert.equal(d.generationProbability, 0);
        const k = g.knowledge.objectTypeKnowledge[`mod:${o.id}`];
        assert.equal(k.encountered, true);
        assert.equal(k.nameKnown, true);
    }
    assert.equal(g.knowledge.objectDiscoveries.filter((key) => key.startsWith('mod:')).length, 0);
    // "its progress.monsterVitality entry starts as every monster's does";
    // an added artifact has the ruleset's artifact flags.
    for (const m of content.monsters) assert.ok(g.progress.monsterVitality[`mod:${m.id}`], m.id);
    assert.ok(g.progress.artifacts['mod:quendor:egg_artifact']);
    // The map-descriptions record: exactly {descriptions}, entries
    // {position, text, glyph?, color?} with no null member, unique by
    // position and sorted by y, then x.
    for (const [id, part] of Object.entries(record.game.parts)) {
        const md = part.extensions?.[DESCRIPTIONS];
        if (!md) continue;
        assert.deepEqual(Object.keys(md), ['descriptions'], id);
        assert.ok(md.descriptions.length > 0);
        let previous = null;
        for (const entry of md.descriptions) {
            assert.ok(Object.keys(entry).every((k) => ['position', 'text', 'glyph', 'color'].includes(k)));
            assert.ok(entry.glyph !== null && entry.color !== null);
            const [x, y] = entry.position;
            if (previous) assert.ok(previous[1] < y || (previous[1] === y && previous[0] < x), `${id} order`);
            previous = [x, y];
        }
    }
    // "Objects and monsters the module creates or moves are ordinary
    // records": an added type's key wherever the ruleset's own key may be.
    for (const obj of allObjects(record))
        if (obj.artifact === 'mod:quendor:egg_artifact') assert.equal(obj.type, 'mod:quendor:jeweled_egg');
}

test('the branch keeps Sokoban\'s identity, its ids computed from the layout (FIELDS 4.1.1)', async () => {
    // Seed 7 lays the dungeon out apart from the worked example's seed
    // 2026: Sokoban's ledgerStart is 62 and its depthStart 1 here, 67 and
    // 5 there, so the level ids come from this game's layout.
    const config = { ...example.segments[2].config, seed: 7, jsModules: [kitModule('quendor')] };
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of '?\nnny ') o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(validateRecord(record), []);
    const d = record.game.parts.global.dungeon;
    const sokoban = d.dungeons.Sokoban;
    assert.equal(sokoban.displayName, 'Sokoban');
    assert.equal(sokoban.levelCount, LEVELS.length);
    assert.equal(sokoban.ledgerStart, 62);
    // "definition.levels[i] is dungeon level n - i, saved as part
    // level:<L + n - i>", and "A special-level entry names its level even
    // before the hero visits it": the branch's entries run through
    // specialLevelOrder from dungeon level 1 to the entry level.
    const entries = d.specialLevelOrder.map((id) => d.specialLevels[id]).filter((s) => LEVELS.includes(s.key));
    assert.deepEqual(entries.map((s) => s.key), [...LEVELS].reverse());
    for (const s of entries)
        assert.equal(s.level, `level:${sokoban.ledgerStart + LEVELS.length - LEVELS.indexOf(s.key)}`);
    checkModuleParts(record);
});

test('an object api.sendObject sends migrates at random, unbroken (FIELDS 4.1.1)', async () => {
    const g = await QuendorGame.start('quarry');
    try {
        // Kicking the golden tree (26, 17) drops the egg; picked up and
        // dropped, it is abandoned on the quarry. With no pirate on the
        // level (thief_mid cleared here, as before he first comes),
        // thief.mjs claimDroppedEgg() sends it to his lair, the twisty
        // maze, by api.sendObject when the hero leaves.
        await g.place(26, 16);
        await g.keys('\x04j');
        await g.settle();
        await g.keys(',');
        await g.settle();
        const egg = [];
        for (let obj = game.invent; obj; obj = obj.nobj) if (obj.o_id === g.state.clockwork_oid) egg.push(obj);
        await g.keys(`d${egg[0].invlet}`);
        await g.settle();
        g.state.thief_mid = null;
        await g.keys('\x16?\n>B');
        await g.settle();
        assert.equal(g.state.egg_home, 'sent');
        const record = await exportOf(g);
        checkModuleParts(record);
        const global = record.game.parts.global;
        const sent = global.ordering.migratingObjects.map((id) => global.entities.objects[id])
            .filter((obj) => obj.type === 'mod:quendor:jeweled_egg');
        assert.equal(sent.length, 1);
        // "placement migrating (random arrival, doNotBreak true) until the
        // hero arrives at its destination"; it left from the quarry
        // (definition.levels[1], level:71 here) for the maze (level:69).
        const { placement } = sent[0];
        assert.equal(placement.kind, 'migrating');
        assert.equal(placement.arrival, 'random location');
        assert.equal(placement.doNotBreak, true);
        assert.equal(placement.destination.levelId, 'level:69');
        assert.equal(placement.migrationOrigin.levelId, 'level:71');
        assert.equal(sent[0].artifact, 'mod:quendor:egg_artifact');
    } finally {
        await g.close();
    }
});

test('the pirate\'s name, his migration and the marked prize (FIELDS 4.1.1, 12.1)', async () => {
    const g = await QuendorGame.start(null);
    try {
        // The worked example's game wishes for the egg and takes it to the
        // twisty maze, the pirate's lair; he steals it, bags it, marks it
        // the prize (thief.mjs openAndBag()) and is sent to the White
        // House kitchen (48, 10) by api.monster.transfer.
        await g.keys('\x17locked The Jewel-Encrusted Egg\r');
        await g.settle();
        await g.keys('\x16?\n>C');
        await g.settle();
        for (let i = 0; i < 40 && g.state.thief_stage !== 'house'; i++) {
            await g.keys('s');
            await g.settle();
        }
        assert.equal(g.state.thief_stage, 'house');
        const record = await exportOf(g);
        checkModuleParts(record);
        const global = record.game.parts.global;
        const mid = `monster:${g.state.thief_mid}`;
        const pirate = global.entities.monsters[mid];
        // "his existing monster:<mid> moves into the global monster
        // registry and ordering.migratingMonsters ... Write the target
        // ledger ID in destinationLevel, "exact coordinates" in
        // arrivalMode, and the landing square in preferredPosition"; "a
        // name given with api.monster.name is the monster's given name".
        assert.deepEqual(global.ordering.migratingMonsters, [mid]);
        assert.equal(pirate.species, 'mod:quendor:dread_pirate');
        assert.equal(pirate.placement, 'migrating');
        assert.equal(pirate.position, null);
        assert.equal(pirate.destinationLevel, 'level:68');
        assert.equal(pirate.arrivalMode, 'exact coordinates');
        assert.deepEqual(pirate.preferredPosition, [48, 10]);
        assert.equal(pirate.originLevel.levelId, 'level:69');
        assert.equal(pirate.extra.givenName, 'the dread pirate');
        // "His bag and its contents move into the global object registry
        // with their IDs and ownership intact."
        for (const id of pirate.inventory)
            assert.deepEqual(global.entities.objects[id].placement,
                { kind: 'monster-inventory', monster: { $ref: `#/entities/monsters/${mid}` } });
        // "a prize marked with api.markPrize is the native Sokoban prize in
        // CommandContext.achievementTracking".
        const tracking = global.commandContext.achievementTracking;
        assert.equal(tracking.sokobanPrize, `object:${g.state.thief_egg_oid}`);
        assert.equal(tracking.sokobanPrizeType, 'mod:quendor:jeweled_egg');
        assert.deepEqual(global.hero.achievements.map((a) => a.achievement), ['entered Sokoban']);
    } finally {
        await g.close();
    }
});

test('a module installed but disabled leaves an ordinary record (FIELDS 0, 4.1.1)', async () => {
    // The worked example's Quendor launch without OPTIONS=mods:quendor:
    // Quendor's defaultEnabled is false, so the selector's default leaves
    // it off. "A module installed but disabled ... is left out entirely";
    // config holds jsModules "only when at least one module is enabled".
    const segment = example.segments[2].config;
    const config = { ...segment, nethackrc: segment.nethackrc.replace('OPTIONS=mods:quendor\n', ''),
        jsModules: [kitModule('quendor')] };
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of '?\nnny ') o = await session.step(key);
    assert.equal(o.phase, 'command');
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(validateRecord(record), []);
    assert.equal('jsModules' in record.config, false);
    assert.deepEqual(record.game.parts.global.extensions, {});
    assert.deepEqual(record.game.manifest.requirements, []);
    const text = JSON.stringify(record.game);
    assert.equal(/mod:|quendor/i.test(text), false);
});

test('a map description\'s color alias is saved as its canonical name (FIELDS 4.1.1)', async () => {
    // FIELDS 4.1.1: `color` is "a color name of the game's color options".
    // The writer names the color number as coloratt.c clr2colorname() does,
    // the first colornames[] entry, so an alias a module gives comes back
    // canonical. Quendor's reservoir and boards give "purple" (CLR_MAGENTA);
    // "grey" is the other alias of a basic color, CLR_GRAY's "gray".
    const config = { ...example.segments[2].config, jsModules: [kitModule('quendor')] };
    const { session } = await createSession(config, { storage: memoryStorage() });
    let o;
    for (const key of '?\nnny ') o = await session.step(key);
    assert.equal(o.phase, 'command');
    // Squares (10, 3), (11, 3) and (12, 3): arbitrary on-map positions.
    game.level.mapDescriptions = { '10,3': { text: 'a purple gate', color: 'purple' },
        '11,3': { text: 'a grey stone', color: 'grey' }, '12,3': { text: 'a plain square' } };
    const record = await session.exportLivesnap();
    await session.close();
    assert.deepEqual(validateRecord(record), []);
    const part = Object.values(record.game.parts).find((p) => p.extensions?.[DESCRIPTIONS]);
    assert.deepEqual(part.extensions[DESCRIPTIONS].descriptions, [
        { position: [10, 3], text: 'a purple gate', color: 'magenta' },
        { position: [11, 3], text: 'a grey stone', color: 'gray' },
        { position: [12, 3], text: 'a plain square' }]);
});

test('a branch level\'s sokobanSolved is its completionState (FIELDS 4.1.1, API.md)', async () => {
    // C sets mapseen sokosolved on leaving any branch level without the
    // "sokoban" level flag, and the colossal cave lacks it. The writer
    // gives what #overview shows instead (API.md "definition.displayName
    // and level.completionState"): the cave's mirror_complete.
    const g = await QuendorGame.start('colossal-cave');
    try {
        await g.keys('\x16?\n>E'); // ^V to the quarry, leaving the cave
        await g.settle();
        const solved = async () => {
            const overview = (await exportOf(g)).game.parts.global.knowledge.levelOverview;
            return Object.fromEntries(Object.values(overview).map((m) => [m.level, m.flags.sokobanSolved]));
        };
        // The worked example's seed 2026 starts Sokoban at ledger 67, so the
        // cave (definition.levels[0]) is level:72 and the quarry level:71.
        const cave = game.svm.mapseenchn.find((m) => m.lev.dnum === game.sokoban_dnum && m.lev.dlevel === 5);
        assert.equal(cave.flags.sokosolved, 1);
        assert.deepEqual(await solved(), { 'level:1': false, 'level:72': false, 'level:71': false });
        g.state.mirror_complete = true;
        assert.deepEqual(await solved(), { 'level:1': false, 'level:72': true, 'level:71': false });
    } finally {
        await g.close();
    }
});
