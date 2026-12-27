#!/usr/bin/env node
// livesnap-quendor-audit.mjs -- audit the module parts of Quendor exports.
//
// Usage: node scripts/livesnap-quendor-audit.mjs [--out=DIR]
//
// Plays the scripted Quendor games of scripts/quendor-levels.test.mjs and
// exports a record after every level change, every undo and at each game's
// end, then walks up the branch by its stairs from the bottom, exporting
// after each climb, its undo and its redo. Each record is checked against
// the text that governs its module parts (phase2/state/FIELDS.md 4.1.1 and
// phase2/extensions/API.md) and, where the kit's Quendor save shows the
// same static value, against phase2/example/quendor.livesnap.json. It
// prints how many records each check saw, every failure, and how many
// records hold a value to watch: one the text leaves open, or one written
// as C holds it where FIELDS.md says otherwise (the header of
// scripts/livesnap-quendor-fields.test.mjs gives each). With --out it also
// writes each record to DIR. It exits non-zero on any failure.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { after } from 'node:test';
import { game } from '../js/gstate.js';
import { stairway_find_dir } from '../js/stairs.js';
import { content, definition } from '../phase2/extensions/quendor/index.mjs';
import { canonicalRecord, validateRecord } from './livesnap-schema.mjs';
import { QuendorGame, kitModule } from './quendor-play.mjs';

const MODULES = 'ai.mazesofmenace.phase2.modules.v1';
const DESCRIPTIONS = 'ai.mazesofmenace.phase2.map-descriptions.v1';
const LEVELS = ['colossal-cave', 'quarry', 'flood-dam-3', 'twisty-maze', 'white-house'];
// coloratt.c colornames[] before its NULL entry: the names the options
// themselves use. A name after it (purple, grey, bright blue ...) is an
// alias.
const COLOR_NAMES = new Set(['black', 'red', 'green', 'brown', 'blue', 'magenta', 'cyan', 'gray',
    'orange', 'light green', 'yellow', 'light blue', 'light magenta', 'light cyan', 'white', 'no color']);
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) mkdirSync(out, { recursive: true });
const example = canonicalRecord(JSON.parse(readFileSync(
    new URL('../phase2/example/quendor.livesnap.json', import.meta.url), 'utf8')));
const kit = kitModule('quendor');

const pickMod = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => k.startsWith('mod:')));
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
function sorted(v) {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
    return v;
}

const counts = new Map();
const failures = [];
const open = new Map();
let records = 0;
function check(name, label, ok, detail = '') {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (!ok) failures.push(`${name}: ${label} ${detail}`);
}
// Each record counts once for each open value it holds.
const openValue = (name, label) => open.set(name, (open.get(name) ?? new Set()).add(label));

function audit(raw, label) {
    records++;
    if (out) writeFileSync(`${out}/${String(records).padStart(4, '0')}-${label}.json`, JSON.stringify(raw));
    check('schema', label, validateRecord(raw).length === 0);
    const r = canonicalRecord(raw);
    const parts = r.game.parts;
    const g = parts.global;
    const x = g.extensions[MODULES];
    // FIELDS 0: config.jsModules holds the enabled modules' sources verbatim.
    check('config.jsModules', label, same(r.config.jsModules, [kit]));
    check('global extensions', label, same(Object.keys(g.extensions), [MODULES]));
    if (!x) return;
    // FIELDS 4.1.1, the modules.v1 record.
    check('modules', label, same(x.modules, [{ id: 'quendor', version: 5, namespace: 'quendor' }]));
    check('moduleState', label, same(Object.keys(x.moduleState), ['quendor'])
        && x.moduleState.quendor.__host_enabled === true && x.moduleState.quendor.schema_version === 5);
    check('added types', label, same(x.objectTypes, content.objects.map((o) => ({ key: `mod:${o.id}`, like: o.like })))
        && same(x.monsterTypes, content.monsters.map((m) => ({ key: `mod:${m.id}`, like: m.like })))
        && same(x.artifactTypes, content.artifacts.map((a) => ({ key: `mod:${a.id}` }))));
    const described = Object.values(parts).some((p) => p.extensions?.[DESCRIPTIONS]);
    check('manifest.requirements', label,
        same(r.game.manifest.requirements, [...(described ? [DESCRIPTIONS] : []), MODULES].sort()));
    // Added object types in staticOverlays and knowledge, monster types in
    // monsterVitality: static values, which the kit's save shows.
    const ex = example.game.parts.global;
    check('objectDefinitions', label, same(pickMod(g.staticOverlays.objectDefinitions),
        pickMod(ex.staticOverlays.objectDefinitions)));
    check('objectTypeKnowledge', label, Object.values(pickMod(g.knowledge.objectTypeKnowledge))
        .every((k) => k.encountered && k.nameKnown) && Object.keys(pickMod(g.knowledge.objectTypeKnowledge)).length
        === content.objects.length && !g.knowledge.objectDiscoveries.some((k) => k.startsWith('mod:')));
    check('monsterVitality', label, content.monsters.every((m) => g.progress.monsterVitality[`mod:${m.id}`]));
    check('artifacts', label, same(Object.keys(pickMod(g.progress.artifacts)), ['mod:quendor:egg_artifact']));
    // Replacing Sokoban: the dungeon keeps its name; definition.levels[i]
    // is part level:<L + n - i>, in specialLevelOrder from dungeon level 1.
    const sokoban = g.dungeon.dungeons.Sokoban;
    const n = LEVELS.length;
    const branch = g.dungeon.specialLevelOrder.map((id) => g.dungeon.specialLevels[id])
        .filter((s) => LEVELS.includes(s.key));
    check('Sokoban dungeon', label, sokoban.displayName === 'Sokoban' && sokoban.levelCount === n
        && same(branch.map((s) => s.key), [...LEVELS].reverse())
        && branch.every((s) => s.level === `level:${sokoban.ledgerStart + n - LEVELS.indexOf(s.key)}`));
    for (const [id, part] of Object.entries(parts)) {
        if (!id.startsWith('level:')) continue;
        const ledger = Number(id.slice(6));
        if (ledger > sokoban.ledgerStart && ledger <= sokoban.ledgerStart + n) {
            const dlevel = ledger - sokoban.ledgerStart;
            check('branch level identity', label, part.identity.dungeon === 'Sokoban' && part.identity.ledger === ledger
                && part.identity.depth === sokoban.depthStart + dlevel - 1);
            // The level's completionState (API.md) when recalc_mapseen() last
            // ran, so a level solved since then may still be written unsolved.
            const memory = g.knowledge.levelOverview[id];
            const { completionState } = definition.levels.find((l) => l.id === LEVELS[n - dlevel]);
            if (memory) check('sokobanSolved only on a completed level', label, !memory.flags.sokobanSolved
                || (g.extensions[MODULES].moduleState.quendor[completionState] === true));
        }
        check('level extensions', label, Object.keys(part.extensions ?? {}).every((k) => k === DESCRIPTIONS));
        const md = part.extensions?.[DESCRIPTIONS];
        if (!md) continue;
        let previous = null;
        for (const e of md.descriptions) {
            const [px, py] = e.position;
            check('map description', label, Object.keys(e).every((k) => ['position', 'text', 'glyph', 'color'].includes(k))
                && px >= 1 && px <= 79 && py >= 0 && py <= 20
                && typeof e.text === 'string' && e.text.length >= 1 && e.text.length <= 160 && !/[\0\r\n]/.test(e.text)
                && (!('glyph' in e) || /^[!-~]$/.test(e.glyph) || /^S_[a-z_]+$/.test(e.glyph))
                && (!previous || previous[1] < py || (previous[1] === py && previous[0] < px)), JSON.stringify(e));
            if ('color' in e && !COLOR_NAMES.has(e.color)) openValue(`map description color alias "${e.color}" (open: as given or its canonical name)`, label);
            previous = e.position;
        }
    }
    const objects = Object.values(parts).flatMap((p) => Object.values(p.entities?.objects ?? {}));
    check('egg artifact', label, objects.every((o) => o.artifact !== 'mod:quendor:egg_artifact'
        || o.type === 'mod:quendor:jeweled_egg'));
    const monsters = Object.values(parts).flatMap((p) => Object.values(p.entities?.monsters ?? {}));
    // FIELDS 4.1.1, "A monster between levels": [0, 0] and an empty track.
    for (const m of monsters.filter((m) => m.placement === 'migrating' && m.species.startsWith('mod:')))
        check('migrating module monster', label, same(m.believedHeroPosition, [0, 0]) && same(m.track, []), JSON.stringify([m.believedHeroPosition, m.track]));
    // api.transfer's pending landing is this host's own key; Quendor never
    // leaves a transfer pending at a command boundary.
    check('commandContext.extensions', label, Object.keys(g.commandContext.extensions ?? {}).length === 0);
}

async function exportFrom(g, label) {
    if (g.ended || g.error || g.last?.phase !== 'command') return;
    audit(await g.session.exportLivesnap(), label);
}

// The scripted games: after each level change, each undo, and at the end.
const place = () => `${game.u?.uz?.dnum}_${game.u?.uz?.dlevel}`;
let gameNumber = 0;
const keys = QuendorGame.prototype.keys;
QuendorGame.prototype.keys = async function exportingKeys(text) {
    if (this.number === undefined) [this.number, this.at] = [gameNumber++, place()];
    for (const key of text) {
        await keys.call(this, key);
        if (this.last?.phase !== 'command') continue;
        if (place() !== this.at) {
            this.at = place();
            await exportFrom(this, `g${this.number}-arrive-${this.at}`);
        }
        if (key === '\x1a') await exportFrom(this, `g${this.number}-undo`);
    }
    return this;
};
const close = QuendorGame.prototype.close;
QuendorGame.prototype.close = async function exportingClose() {
    if (this.number !== undefined && !this.walking) await exportFrom(this, `g${this.number}-end`);
    return close.call(this);
};

after(async () => {
    // The stair walk: up from the entry level, each climb undone and redone.
    const g = await QuendorGame.start('colossal-cave');
    g.walking = true;
    for (let i = 0; i < LEVELS.length - 1 && !g.ended; i++) {
        const up = stairway_find_dir(true, game);
        if (!up) break;
        await g.place(up.sx, up.sy);
        await keys.call(g, 's<');
        await g.settle();
        if (g.last.phase !== 'command') break;
        await exportFrom(g, `walk-climb-${place()}`);
        await keys.call(g, '\x1a');
        await exportFrom(g, `walk-undo-${place()}`);
        await keys.call(g, '#redo\n');
        await g.settle();
        await exportFrom(g, `walk-redo-${place()}`);
    }
    await g.close();
    for (const [name, n] of [...counts].sort()) console.log(`checked ${name}: ${n}`);
    for (const [name, labels] of [...open].sort()) console.log(`watch, ${name}: ${labels.size} of ${records} records`);
    for (const f of failures) console.log(`FAIL ${f}`);
    console.log(`${records} records, ${failures.length} failures`);
    if (failures.length) process.exitCode = 1;
});

await import('./quendor-levels.test.mjs');
