// Generate scripted games that vary the state Livesnap writes in FIELDS 4.6
// (option lists), 11.5 (script state) and 11.6 (tutorial), for the C state
// oracle (tools/cstate/), which compares that state with the port's.
//
//   node script-and-option-state.mjs --count 100 --seed 2026120101 --out <dir> [--families a,b]
//
// Writes <dir>/<family>-<nnn>.session.json recipes, each with the launch
// fields scripts/corpus-inputs.test.mjs requires (tzOffset, and a
// configfile_path under /tmp/nhrc/recipes/synthetic/). Families:
//
// - option-lists: an options file setting MSGTYPE rules, MENUCOLOR rules,
//   AUTOPICKUP_EXCEPTION rules and BIND lines (each with some probability),
//   then play that shows messages, opens menus, walks over objects and uses
//   the bound keys.
// - tutorial-visit: the tutorial option on, so the game starts in the
//   tutorial (nhlua.c tutorial(), nhl_gamestate()); some play there,
//   sometimes a refused save, sometimes enough turns for the tutorial's
//   hunger event; then, in most games, a debug-mode level teleport out of
//   the tutorial, which runs tutorial_leave(), and more play.
// - quest-text: games that load the quest pager's Lua (questpgr.c
//   com_pager_core()): the legacy introduction, and debug-mode level
//   teleports to the quest portal level, the quest levels and the Astral
//   Plane (angel_cuss), with turns spent there.
//
// Every game runs in debug mode (playmode:debug) so that it can reach these
// places in a few keys. Deterministic for --seed.
import fs from 'node:fs';
import path from 'node:path';
import { VALID_CHARACTERS, makeRng } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '2026120101'));
const OUT = path.resolve(arg('--out', 'recipes'));
const FAMILIES = arg('--families', 'option-lists,tutorial-visit,quest-text').split(',');
const rng = makeRng(SEED);
const pick = (a) => a[rng.int(a.length)];
const chance = (p) => rng.next() < p;
const NAMES = ['Ansel', 'Brigid', 'Corwin', 'Delphine', 'Emrys', 'Fenna', 'Gawain', 'Halvard'];
const p2 = (n) => String(n).padStart(2, '0');
const ESC = '\x1b';

function date() {
    const t = Date.UTC(2001, 0, 1) + Math.floor(rng.next() * 25 * 365.25 * 86400) * 1000;
    const d = new Date(t);
    d.setUTCHours(rng.range(8, 19));
    return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
}
function character() {
    const c = pick(VALID_CHARACTERS);
    return `OPTIONS=name:${pick(NAMES)},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}\n`;
}
// Ordinary play: moves, searches, looks, inventory menus, pickups.
function play(n, extra = []) {
    const pool = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n', 's', '5s', ':', `i${ESC}`, ',', `${ESC}`, ...extra];
    let keys = '';
    for (let i = 0; i < n; i++) keys += pick(pool);
    return keys;
}

// FIELDS 4.6 rule sources, as options-file lines.
const MSGTYPES = ['hide "You see here .*"', 'norep "You hear .*"', 'stop "There is .*here"',
    'show "You.*"', 'hide "^The .* misses"', 'norep "Unknown command.*"', 'stop "You find .*"',
    'hide ".*welcome.*"', 'norep "You see no objects here."', 'show "It\'s a wall."'];
const MENUCOLORS = ['"blessed"=green', '"cursed"=red&bold', '"uncursed"=yellow', '" [Ww]and"=cyan&underline',
    '"gold"=yellow&inverse', '"[0-9]+ .*arrows?"=magenta'];
// Patterns are regular expressions (options.c add_autopickup_exception()
// compiles them); a pattern that does not compile reports the host C
// library's regerror() text, which differs between glibc and the judge's
// macOS, so every pattern here compiles.
const AP_EXCEPTIONS = ['<.*arrow', '>.*corpse', '<.*gold piece.*', '>.*boulder', '<.*gem', '>.*rock'];
const BINDS = [['v', 'search'], ['V', 'inventory'], ['^E', 'look'], ['g', 'nothing'], ['s', 'wait'],
    ['@', 'autopickup'], ['K', 'pickup'], ['M-x', 'attributes']];

function optionLists(id) {
    let rc = character() + 'OPTIONS=playmode:debug,!tutorial,!legacy,!tips,pettype:none,autopickup,pickup_types:$?!/="+\n';
    const extra = [];
    const used = [];
    if (chance(0.7)) for (const m of new Set(Array.from({ length: rng.range(1, 4) }, () => pick(MSGTYPES)))) { rc += `MSGTYPE=${m}\n`; used.push('msgtype'); }
    if (chance(0.6)) {
        rc += 'OPTIONS=menucolors\n';
        for (const m of new Set(Array.from({ length: rng.range(1, 3) }, () => pick(MENUCOLORS)))) rc += `MENUCOLOR=${m}\n`;
        used.push('menucolor');
    }
    if (chance(0.6)) for (const a of new Set(Array.from({ length: rng.range(1, 3) }, () => pick(AP_EXCEPTIONS)))) { rc += `AUTOPICKUP_EXCEPTION="${a}"\n`; used.push('autopickup-exception'); }
    if (chance(0.6)) {
        for (const [k, c] of new Set(Array.from({ length: rng.range(1, 3) }, () => pick(BINDS)))) {
            rc += `BIND=${k}:${c}\n`;
            if (k.length === 1) extra.push(k);
        }
        used.push('bind');
    }
    // Wizard-mode objects underfoot give the pickup rules work: ^W wishes.
    const wish = chance(0.5) ? `\x17${pick(['3 arrows', 'blessed ring mail', 'cursed dagger', '2 uncursed gems', 'boulder'])}\n${ESC}` : '';
    return { id, comment: `option lists: ${[...new Set(used)].join(', ') || 'none'}`, rc, moves: ` ${wish}${play(rng.range(30, 120), extra)}` };
}

function tutorialVisit(id) {
    const rc = character() + 'OPTIONS=playmode:debug,tutorial,!legacy,!tips,pettype:none\n';
    let moves = ` ${ESC}${ESC}${ESC}${play(rng.range(5, 40))}`;
    const notes = [];
    if (chance(0.3)) { moves += `S${ESC}${ESC}`; notes.push('refused save'); }
    if (chance(0.25)) { moves += `${'400s'.repeat(2)}${ESC}${ESC}${ESC}`; notes.push('hunger event'); }
    if (chance(0.8)) {
        // ^V, the level menu, one of the first entries (a main-dungeon level).
        moves += `\x16?\n${pick(['a', 'b', 'c', 'd'])}${ESC}${ESC}${ESC}${play(rng.range(5, 40))}`;
        notes.push('left by level teleport');
        if (chance(0.3)) { moves += `\x16?\n${pick(['b', 'c'])}${ESC}${ESC}${play(5)}`; notes.push('second teleport'); }
    }
    return { id, comment: `tutorial visit: ${notes.join(', ') || 'stays'}`, rc, moves };
}

function questText(id) {
    const legacy = chance(0.5);
    const rc = character() + `OPTIONS=playmode:debug,!tutorial,${legacy ? 'legacy' : '!legacy'},!tips,pettype:none\n`;
    let moves = ` ${ESC}${ESC}${ESC}`;
    const notes = legacy ? ['legacy intro'] : [];
    for (let i = rng.range(1, 2); i > 0; i--) {
        // Page 1's 'f' is usually the quest portal level; page 2's y, z and A
        // the quest's home, locate and goal levels; J the Astral Plane.
        const [dest, note] = pick([[`f`, 'portal level'], [`>y`, 'quest home'], [`>z`, 'quest locate'], [`>A`, 'quest goal'], [`>J`, 'astral']]);
        moves += `\x16?\n${dest}${ESC}${ESC}${ESC}${ESC}${play(rng.range(5, 30), ['#chat\nh', '#chat\nl', '20s'])}`;
        notes.push(note);
    }
    return { id, comment: `quest text: ${notes.join(', ')}`, rc, moves };
}

const MAKERS = { 'option-lists': optionLists, 'tutorial-visit': tutorialVisit, 'quest-text': questText };
fs.mkdirSync(OUT, { recursive: true });
for (let n = 0; n < COUNT; n++) {
    const family = FAMILIES[n % FAMILIES.length];
    const id = `${family}-${String(Math.floor(n / FAMILIES.length) + 1).padStart(3, '0')}`;
    const g = MAKERS[family](id);
    const recipe = { version: 5, comment: `tools/synthetic/generators/script-and-option-state.mjs --seed ${SEED}: ${g.comment}`,
        segments: [{ seed: 1 + rng.int(0x7fffffff), datetime: date(), nethackrc: g.rc, moves: g.moves,
            tzOffset: 240, configfile_path: `/tmp/nhrc/recipes/synthetic/${id}/.nethackrc` }] };
    fs.writeFileSync(path.join(OUT, `${id}.session.json`), `${JSON.stringify(recipe, null, 2)}\n`);
}
console.log(`${COUNT} recipes in ${OUT}`);
