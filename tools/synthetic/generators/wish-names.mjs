// Write data/wish-names.json: wishable object names (with the class prefix
// readobjnam() expects) and monster names, from the port's generated
// js/objects.js and js/monsters.js tables. The deep family in
// session-keys.mjs reads this file, so a generated batch does not depend on a
// later table change. Usage: node wish-names.mjs [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from '../repo.mjs';

const outIdx = process.argv.indexOf('--out');
const OUT = path.resolve(outIdx >= 0 ? process.argv[outIdx + 1] : path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'wish-names.json'));

const objMod = await import(pathToFileURL(path.join(REPO, 'js', 'objects.js')).href);
const { game } = await import(pathToFileURL(path.join(REPO, 'js', 'gstate.js')).href);
const monMod = await import(pathToFileURL(path.join(REPO, 'js', 'monsters.js')).href);
objMod.objects_globals_init(game);
const objs = objMod.getObjects(game); const descr = objMod.getObjectDescriptions(game);
const PREFIX = { 4: 'ring of ', 8: 'potion of ', 9: 'scroll of ', 10: 'spellbook of ', 11: 'wand of ' };
const CLASS = { 2: 'weapon', 3: 'armor', 4: 'ring', 5: 'amulet', 6: 'tool', 7: 'food', 8: 'potion', 9: 'scroll', 10: 'spellbook', 11: 'wand', 13: 'gem', 14: 'rock' };
const objects = [];
objs.forEach((o, i) => {
    const name = descr[i]?.oc_name;
    if (i < objMod.FIRST_OBJECT || !name || !CLASS[o.oc_class]) return;
    let wish = name;
    if (PREFIX[o.oc_class] && !/^(Book of the Dead|novel)$/u.test(name)) wish = PREFIX[o.oc_class] + name;
    objects.push({ name: wish, cls: CLASS[o.oc_class] });
});
const monsters = monMod.MONSTER_TEMPLATES
    .map((m) => m.pmnames[2] || m.pmnames[0] || m.pmnames[1])
    .filter((n) => n && !/tail/u.test(n));
fs.writeFileSync(OUT, JSON.stringify({ objects, monsters }, null, 1));
console.log(`${objects.length} objects, ${monsters.length} monsters`);
