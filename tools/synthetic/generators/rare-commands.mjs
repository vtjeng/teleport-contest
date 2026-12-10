// Generate batch 12 game specifications for bot/play.mjs (closed-loop play).
// Usage: node rare-commands.mjs --count 100 --seed 20261112 [--out inputs/games.jsonl] [--start 1] [--prefix g] [--families a,b] [--weights a:2,b:1] [--omit-probe-kinds 0.5]
// --omit-probe-kinds p: a game's probes from other scenario families come
// from a random subset of SCENARIO_FAMILIES, each left out with probability
// p (lib.mjs omitKinds()); the sources of a game that drew one name the
// kinds kept.
// Assembled in Phase I by concatenating part files that are not kept; edit this file.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng, omitKinds, omitProbeKindsArg } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261112'));
const OUT = path.resolve(BASE, arg('--out', 'inputs/games.jsonl'));
const rng = makeRng(SEED);
const chance = (p) => rng.next() < p;
const pick = (a) => rng.pick(a);
const NAMES = ['Ansel', 'Brigid', 'Corwin', 'Delphine', 'Emrys', 'Fenna', 'Gawain', 'Halvard', 'Isolde', 'Jory', 'Katla', 'Lorcan', 'Maren', 'Niamh', 'Odo', 'Petra', 'Quill', 'Runa', 'Soren', 'Thea', 'Ulric', 'Vesna'];
const newSeed = () => 1 + rng.int(0x7fffffff);
const p2 = (n) => String(n).padStart(2, '0');
const weighted = (pairs) => { let t = 0; for (const [, w] of pairs) t += w; let r = rng.next() * t; for (const [v, w] of pairs) { r -= w; if (r < 0) return v; } return pairs.at(-1)[0]; };
function sample(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(rng.int(a.length), 1)[0]); return out; }

// ---- characters: shuffled rounds over all 73 combinations.
let charPool = [];
function nextCharacter() {
    if (!charPool.length) {
        charPool = VALID_CHARACTERS.map((c) => ({ ...c }));
        for (let i = charPool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [charPool[i], charPool[j]] = [charPool[j], charPool[i]]; }
    }
    return { ...charPool.pop(), name: pick(NAMES) };
}

// ---- dates (as batch 6). calendar.c phase_of_the_moon() (0 new, 4 full),
// friday_13th(), night() (hour < 6 or > 21), midnight() (hour 0).
function moonPhase(d) {
    const year = d.getUTCFullYear() - 1900;
    const diy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
    const goldn = (year % 19) + 1;
    let epact = (11 * goldn + 18) % 30;
    if ((epact === 25 && goldn > 11) || epact === 24) epact++;
    return (((((diy + epact) * 6) + 11) % 177) / 22 | 0) & 7;
}
const fmt = (d) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
function randomDate(lo = 2000, hi = 2030) {
    const t0 = Date.UTC(lo, 0, 1); const t1 = Date.UTC(hi, 11, 31);
    return new Date(t0 + Math.floor(rng.next() * (t1 - t0) / 1000) * 1000);
}
function nthSunday(year, month, n) { const d = new Date(Date.UTC(year, month, 1)); return (7 - d.getUTCDay()) % 7 + 1 + 7 * (n - 1); }
const DATE_KINDS = ['fullmoon', 'newmoon', 'fri13', 'dstspring', 'dstfall', 'midnight', 'night', 'summer', 'winter'];
function specialDate(kind) {
    for (let tries = 0; tries < 100000; tries++) {
        const d = randomDate();
        const safeHour = () => d.setUTCHours(rng.range(8, 19), rng.range(0, 59), rng.range(0, 59));
        switch (kind) {
        case 'fullmoon': safeHour(); if (moonPhase(d) === 4) return { dt: fmt(d), kind }; break;
        case 'newmoon': safeHour(); if (moonPhase(d) === 0) return { dt: fmt(d), kind }; break;
        case 'fri13': { d.setUTCDate(13); safeHour(); if (d.getUTCDay() === 5) return { dt: fmt(d), kind }; break; }
        case 'dstspring': case 'dstfall': {
            const y = d.getUTCFullYear(); const spring = kind === 'dstspring';
            const day = spring ? nthSunday(y, 2, 2) : nthSunday(y, 10, 1);
            const x = new Date(Date.UTC(y, spring ? 2 : 10, day + rng.range(-1, 1), rng.range(0, 4), rng.range(0, 59), rng.range(0, 59)));
            return { dt: fmt(x), kind };
        }
        case 'midnight': d.setUTCHours(0, rng.range(0, 59), rng.range(0, 59)); return { dt: fmt(d), kind };
        case 'night': d.setUTCHours(pick([22, 23, 1, 2, 3, 4, 5]), rng.range(0, 59), rng.range(0, 59)); return { dt: fmt(d), kind };
        case 'summer': d.setUTCMonth(rng.range(5, 7), rng.range(1, 28)); safeHour(); return { dt: fmt(d), kind };
        case 'winter': d.setUTCMonth(pick([0, 1, 11]), rng.range(1, 28)); safeHour(); return { dt: fmt(d), kind };
        default: break;
        }
    }
    throw new Error(`no date for ${kind}`);
}
function anyDate() { if (chance(0.2)) return specialDate(pick(DATE_KINDS)); return { dt: fmt(randomDate()), kind: 'random' }; }
function laterDatetime(dt) {
    const d = new Date(Date.UTC(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12), +dt.slice(12, 14)));
    d.setUTCSeconds(d.getUTCSeconds() + rng.range(600, 20 * 86400));
    return fmt(d);
}

// ---- rc files: batch 6's plain and option-heavy mixes, plus (in 30% of
// games) options no game of batches 4-6 set (see README.md, "Options").
function charLine(c) { return `OPTIONS=name:${c.name},role:${c.role},race:${c.race},gender:${c.gender},align:${c.align}`; }
function plainTokens() {
    const t = [];
    if (chance(0.92)) t.push('!tutorial');
    if (chance(0.55)) t.push('!legacy');
    for (const [o, p] of [['symset:DECgraphics', 0.55], ['!autopickup', 0.65], ['suppress_alert:3.4.3', 0.5], ['showexp', 0.25], ['time', 0.35], ['color', 0.25], ['lit_corridor', 0.1], ['pushweapon', 0.1], ['!verbose', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.25)) t.push(pick(['disclose:-i -a -v -g -c -o', 'disclose:yi ya yv yg yc yo', 'disclose:+i +a -v -g -c -o']));
    return t;
}
const HILITES = [
    'hitpoints/100%/gray&normal', 'hitpoints/<100%/green&normal', 'hitpoints/<66%/yellow&normal', 'hitpoints/<50%/orange&normal',
    'hitpoints/<33%/red&bold', 'hitpoints/<15%/red&inverse', 'hitpoints/<=30%/bright-magenta/normal',
    'gold/up/yellow/down/brown', 'characteristics/up/green/down/red', 'wisdom/down/red/up/green',
    'condition/major/orange&inverse', 'condition/lev+fly/red&inverse', 'hunger/Hungry/yellow', 'hunger/Weak/red&bold',
    'power/<50%/cyan', 'experience-level/up/green', 'armor-class/down/green/up/red', 'dungeon-level/changed/cyan&underline',
    'alignment/Chaotic/red', 'carrying-capacity/Burdened/yellow&blink', 'title/up/bright-blue',
];
function optionLines() {
    const t = [];
    if (chance(0.9)) t.push('!tutorial');
    if (chance(0.5)) t.push('!legacy');
    const lines = [];
    if (chance(0.7)) {
        t.push(`statushilites:${pick([1, 3, 5, 10, 20])}`);
        const n = rng.range(1, 7);
        for (let i = 0; i < n; i++) lines.push(`OPTIONS=hilite_status:${pick(HILITES)}`);
    } else if (chance(0.3)) t.push('statushilites:0');
    for (const [o, p] of [['showexp', 0.5], ['time', 0.5], ['hitpointbar', 0.4], ['symset:DECgraphics', 0.45], ['rest_on_space', 0.3], ['lit_corridor', 0.25],
        ['hilite_pet', 0.3], ['hilite_pile', 0.25], ['mention_walls', 0.15], ['mention_decor', 0.1], ['!verbose', 0.15], ['pushweapon', 0.2], ['autoquiver', 0.2],
        ['!sparkle', 0.15], ['standout', 0.15], ['implicit_uncursed', 0.1], ['!implicit_uncursed', 0.1], ['showrace', 0.15], ['!autoopen', 0.1], ['!confirm', 0.1],
        ['!safe_pet', 0.08], ['suppress_alert:3.4.3', 0.4], ['silent', 0.1], ['!cmdassist', 0.1], ['sortloot:none', 0.1], ['!sortpack', 0.08], ['force_invmenu', 0.05]]) if (chance(p)) t.push(o);
    if (chance(0.6)) t.push(`statuslines:${pick([2, 3])}`);
    if (chance(0.55)) t.push(`number_pad:${pick([0, 1, 1, 2])}`);
    if (chance(0.5)) {
        t.push('autopickup');
        if (chance(0.7)) t.push(`pickup_types:${[...'$?!/="+%(*[)'].filter(() => chance(0.4)).join('') || '$'}`);
        if (chance(0.2)) t.push(`pickup_burden:${pick(['unencumbered', 'burdened', 'stressed'])}`);
    } else t.push('!autopickup');
    if (chance(0.5)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.5)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.5)) t.push(`runmode:${pick(['teleport', 'run', 'walk', 'crawl'])}`);
    if (chance(0.3)) t.push('!color'); else if (chance(0.4)) t.push('color');
    if (chance(0.25)) t.push(`pettype:${pick(['cat', 'dog', 'horse', 'none'])}`);
    if (chance(0.2)) t.push(`fruit:${pick(['mango', 'kumquat', 'slime mold', 'apricot'])}`);
    if (chance(0.15)) t.push(`dogname:${pick(['Rex', 'Fido'])}`);
    if (chance(0.15)) t.push(`catname:${pick(['Tabby', 'Mog'])}`);
    if (chance(0.2)) t.push(`disclose:${pick(['-i -a -v -g -c -o', 'yi ya yv yg yc yo', '+i +a +v +g +c +o'])}`);
    if (chance(0.15)) t.push(`paranoid_confirmation:${pick(['pray', 'attack', 'pray attack', 'quit'])}`);
    if (chance(0.1)) t.push(`whatis_coord:${pick(['compass', 'map', 'screen'])}`);
    if (chance(0.1)) t.push(`msghistory:${pick([5, 20, 60])}`);
    if (chance(0.1)) t.push(`boulder:${pick(['0', '`'])}`);
    return { tokens: t, lines };
}
const MENUCOLORS = ['MENUCOLOR=" blessed "=green', 'MENUCOLOR=" cursed "=red&bold', 'MENUCOLOR=" uncursed "=yellow', 'MENUCOLOR="(being worn)"=cyan&underline',
    'MENUCOLOR="(weapon in hand)"=magenta&inverse', 'MENUCOLOR="wand of"=bright-blue', 'MENUCOLOR="spellbook"=brown'];
// Options batches 4-6 never set (measured from their games.jsonl rc files).
function newOptions(t, lines) {
    for (const [o, p] of [['autodescribe', 0.35], ['!dark_room', 0.25], ['lootabc', 0.2], ['goldX', 0.15], ['herecmd_menu', 0.1], ['showscore', 0.25],
        ['menu_objsyms', 0.2], ['!travel', 0.02], ['autodig', 0.2], ['menu_overlay', 0.1], ['!menu_overlay', 0.1], ['quick_farsight', 0.15],
        ['!spot_monsters', 0.1], ['safe_wait', 0.1], ['!safe_wait', 0.1], ['showdamage', 0.3], ['!sounds', 0.1], ['nudist', 0.04], ['pauper', 0.04], ['!bones', 0.15],
        ['whatis_menu', 0.1], ['whatis_moveskip', 0.1], ['verbose', 0.1], ['!tips', 0.3]]) if (chance(p)) t.push(o);
    if (chance(0.25)) t.push(`pile_limit:${pick([0, 1, 3, 10])}`);
    if (chance(0.2)) t.push(`menu_headings:${pick(['bold', 'inverse', 'underline', 'none'])}`);
    if (chance(0.2)) t.push(`sortdiscoveries:${pick(['o', 's', 'c', 'a'])}`);
    if (chance(0.15)) t.push(`autounlock:${pick(['apply-key', 'kick', 'untrap', 'none', 'apply-key+kick'])}`);
    if (chance(0.2)) t.push(`menuinvertmode:${pick([0, 1, 2])}`);
    if (chance(0.3)) { t.push('menucolors'); for (const l of sample(MENUCOLORS, rng.range(1, 4))) lines.push(l); }
}
function rcText(c, tokens, lines = []) {
    const out = [charLine(c)];
    if (tokens.length) out.push(`OPTIONS=${tokens.join(',')}`);
    out.push(...lines);
    return `${out.join('\n')}\n`;
}

// ---- display and accessibility options the judge's sessions may set
// (options.c): accessiblemsg (pline.c prefixes a message with where it
// happened, in whatis_coord's form), mention_walls, mention_decor, verbose
// off, number_pad, msg_window and menustyle. numpadOk: the family does not
// walk by travel's vi-key cursor.
function a11yOptions(t, numpadOk) {
    if (chance(0.4)) { t.push('accessiblemsg'); if (chance(0.6)) t.push(`whatis_coord:${pick(['compass', 'map', 'screen', 'none'])}`); }
    if (chance(0.35)) t.push('mention_walls');
    if (chance(0.3)) t.push('mention_decor');
    if (chance(0.2)) t.push('!verbose');
    if (numpadOk && chance(0.4)) t.push(`number_pad:${pick([1, 1, 2, 0])}`);
    if (chance(0.35)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.35)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (chance(0.15)) t.push('autodescribe');
    if (chance(0.1)) t.push(`msghistory:${pick([5, 20, 60])}`);
}

// ---- families (batch 12): each probe aims at a group of the port's
// note_unported() and refusal sites (measure/gaplist.txt). A probe is a
// 'seq' of agenda operations (command-probes.mjs). The comment on each scenario names
// the JavaScript site and the C function behind it.
const ALL_FAMILIES = ['steedx', 'missiles', 'covet', 'dropz', 'castx', 'genesisx', 'cmdsx', 'hiders', 'regions', 'wearx', 'questx', 'mix12'];
const SCENARIO_FAMILIES = ['steedx', 'missiles', 'covet', 'dropz', 'castx', 'genesisx', 'cmdsx', 'hiders', 'regions', 'wearx', 'questx'];
const FAMILIES = (arg('--families', '') || ALL_FAMILIES.join(',')).split(',');
const OMIT_PROBE_KINDS = omitProbeKindsArg(args);
// The scenario families the current game may mix in: all of them, or the
// subset game() keeps under --omit-probe-kinds.
let mixKinds = SCENARIO_FAMILIES;
// Whether the current game drew a probe from mixKinds: only then does its
// sources name them. Many families never mix.
let mixed = false;
const pickMixKind = () => { mixed = true; return pick(mixKinds); };
const WEIGHTS = Object.fromEntries((arg('--weights', '') || '').split(',').filter(Boolean).map((x) => { const [f, w] = x.split(':'); return [f, Number(w)]; }));
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor'];
const line = (s) => [...s, '\n'];
const seq = (name, ops) => ({ k: 'seq', name, ops });
const FIGHT = ['jackal', 'hill orc', 'gnome lord', 'giant rat', 'hobgoblin', 'coyote', 'newt', 'kobold', 'sewer rat', 'gecko'];
const ENGULFERS = ['fog cloud', 'dust vortex', 'ice vortex', 'energy vortex', 'steam vortex', 'ochre jelly', 'lurker above', 'trapper', 'fire vortex', 'air elemental'];
const STEEDS = ['tame saddled pony', 'tame saddled horse', 'tame saddled warhorse', 'tame saddled pony', 'tame saddled horse'];
const TRAPS = ['bear trap', 'web', 'rust trap', 'pit', 'spiked pit', 'squeaky board', 'magic trap', 'anti-magic field', 'sleeping gas trap', 'fire trap', 'statue trap',
    'rolling boulder trap', 'teleportation trap', 'level teleporter', 'polymorph trap', 'trap door', 'hole', 'land mine', 'dart trap', 'arrow trap', 'falling rock trap'];
const dirKeys = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n'];
const wizkill = (gp) => ['xcmd', 'wizkill', [], [], gp, '\x1b'];

// steedx: riding (steed.c, dog.c keepdogs(), wizcmds.c wiz_kill() on the
// steed, polyself.c polymon() and worn.c with a steed, trap.c with a steed).
function steedScenario() {
    const mount = [['create', pick(STEEDS)], ['ride']];
    switch (weighted([['wizkill', 3], ['stairs', 2.5], ['port', 2], ['poly', 2.5], ['engulf', 1.5], ['trap', 1.5], ['dismountTerrain', 2], ['killed', 2], ['acts', 3], ['levitate', 1.5], ['cloud', 1]])) {
    // wizcmds.js:947 wiz_kill() kills u.usteed at the hero's square; C calls
    // steed.c dismount_steed() (messages, placement).
    case 'wizkill': return seq('wizkillSteed', [...mount, ['wait', rng.range(1, 3)], wizkill(['.'])]);
    // dog.c keepdogs() / mon_arrive() with a steed: stairs and level teleport.
    case 'stairs': return seq('steedStairs', [...mount, ['map'], ['goDown'], ['wait', 2], ['keys', ['<']]]);
    case 'port': return seq('steedPort', [...mount, ['port', pick([rng.range(2, 9), 'minetn', 'oracle', 'bigrm', 'soko4', 'medusa', 'castle', 'valley'])], ['wait', 3]]);
    // polyself.js:1140 polymon() with a steed; worn.c break_armor(); steed.c dismount_steed() by polymorph.
    case 'poly': return seq('steedPoly', [...mount, ['poly', pick(['xorn', 'dog', 'fog cloud', 'titan', 'grid bug', 'giant eel', 'purple worm', 'vampire bat', 'gelatinous cube', 'cockatrice', 'iron golem', 'hill giant', 'mind flayer', 'umber hulk'])], ['wait', 2], ['keys', ['#', ...'ride', '\n']]]);
    case 'engulf': return seq('steedEngulf', [...mount, ['create', pick(ENGULFERS)], ['waitFor', 'engulfs you|swallows you|You are engulfed', 12, 'engulfed'], ['fight', 4]]);
    case 'trap': return seq('steedTrap', [...mount, ['stepOff'], ['wish', pick(TRAPS)], ['stepBack'], ['wait', 2], ['stepOff'], ['stepBack']]);
    // steed.c dismount_steed() choosing a landing square beside water, lava or walls.
    case 'dismountTerrain': { const ops = [...mount]; for (let i = 0; i < rng.range(2, 5); i++) ops.push(['stepOff'], ['wish', pick(['pool', 'moat', 'lava', 'tree', 'iron bars', 'boulder', 'water', 'fountain'])]); ops.push(['keys', ['#', ...'ride', '\n']], ['wait', 2]); return seq('dismountTerrain', ops); }
    // mon.c m_detach()/xkilled() of the steed by monsters.
    case 'killed': return seq('steedKilled', [...mount, ['create', pick(['soldier ant', 'owlbear', 'troll', 'winter wolf', 'cockatrice', 'gnome lord'])], ['create', pick(['soldier ant', 'fire ant', 'hill orc'])], ['wait', rng.range(6, 14)], ['fight', 4]]);
    case 'levitate': return seq('steedLev', [...mount, ['wish', 'ring of levitation', 'r'], ['use', 'P', 'r'], ['wait', 2], ['keys', ['>']], ['keys', ['#', ...'ride', '\n']]]);
    case 'cloud': return seq('steedCloud', [...mount, ['wish', 'scroll of stinking cloud', 's'], ['use', 'r', 's'], ['wait', 4]]);
    default: { const ops = [...mount]; for (let i = 0; i < rng.range(3, 6); i++) ops.push(pick([['keys', ['\x04', pick(dirKeys)]], ['xcmd', 'sit'], ['xcmd', 'pray', [{ re: 'Are you sure you want to pray', keys: ['y'] }]], ['wish', 'dagger', 'd'], ['keys', ['#', ...'jump', '\n', pick(dirKeys), pick(dirKeys), '.']], ['keys', ['>']], ['keys', [',']], ['dropAny'], ['xcmd', 'chat', [{ re: 'direction', keys: [pick(dirKeys)] }]], ['keys', ['#', ...'untrap', '\n', pick(dirKeys)]]])); return seq('steedActs', ops); }
    }
}

// missiles: monsters that throw, fire and thrust at range (mthrowu.c
// thrwmu() polearms, m_throw() poisoned missiles, thitu(), stop_occupation()).
function missileScenario() {
    const away = () => [['stepOff'], ['stepOff'], ['stepOff']];
    switch (weighted([['polearm', 3], ['poisoned', 3], ['archers', 2.5], ['giants', 1.5], ['occupied', 2], ['wands', 1.5]])) {
    case 'polearm': { const ops = []; for (let i = 0; i < rng.range(2, 4); i++) ops.push(['create', pick(['soldier', 'sergeant', 'lieutenant', 'watchman', 'watch captain', 'captain'])]); ops.push(['stepOff'], ['stepOff'], ['wait', rng.range(4, 10)], ['fight', 3]); return seq('polearm', ops); }
    // Weapon-collecting monsters pick up the poisoned darts (monmove.c) and throw them.
    case 'poisoned': { const ops = [['wish', pick(['20 poisoned darts', '15 poisoned daggers', '30 poisoned orcish arrows', '20 poisoned shuriken', '20 poisoned elven arrows']), 'p'], ['use', 'd', 'p']]; if (chance(0.5)) ops.push(['wish', pick(['orcish bow', 'bow', 'elven bow', 'crossbow']), 'b'], ['use', 'd', 'b']); for (let i = 0; i < rng.range(2, 4); i++) ops.push(['create', pick(['hill orc', 'Mordor orc', 'Uruk-hai', 'kobold lord', 'large kobold', 'hobgoblin', 'gnome lord', 'dwarf', 'Woodland-elf', 'orc shaman', 'snaga'])]); ops.push(...away(), ['wait', rng.range(6, 14)], ['fight', 3]); return seq('poisoned', ops); }
    case 'archers': { const ops = []; for (let i = 0; i < rng.range(2, 3); i++) ops.push(['create', pick(['forest centaur', 'plains centaur', 'mountain centaur', 'Woodland-elf', 'Green-elf', 'Grey-elf', 'elf-lord', 'gnome lord', 'soldier', 'Uruk-hai'])]); ops.push(...away(), ['wait', rng.range(5, 12)]); return seq('archers', ops); }
    case 'giants': { const ops = [['wish', '2 boulders', 'b'], ['use', 'd', 'b']]; ops.push(['create', pick(['hill giant', 'stone giant', 'ettin', 'frost giant', 'fire giant'])]); ops.push(...away(), ['wait', rng.range(5, 10)]); return seq('giants', ops); }
    // A missile arriving while the hero is occupied (eating, searching with a count).
    case 'occupied': { const ops = []; for (let i = 0; i < 2; i++) ops.push(['create', pick(['soldier', 'watchman', 'forest centaur', 'Woodland-elf', 'kobold lord', 'hill orc'])]); ops.push(['stepOff'], ['stepOff'], ['wish', pick(['food ration', 'cram ration', 'lembas wafer', 'tin'])], ['keys', ['e'], [{ re: 'What do you want to eat', keys: ['\x1b'] }]], ['keys', ['2', '0', 's']], ['wait', 4]); return seq('occupied', ops); }
    default: { const ops = []; for (let i = 0; i < 2; i++) ops.push(['create', pick(['gnome lord', 'dwarf', 'hill orc', 'kobold shaman', 'soldier', 'gnome king'])]); ops.push(['wish', pick(['wand of striking', 'wand of sleep', 'wand of magic missile', 'wand of fire', 'wand of create monster', 'wand of digging', 'wand of teleportation']), 'w'], ['use', 'd', 'w'], ...away(), ['wait', rng.range(6, 12)]); return seq('monWands', ops); }
    }
}

// covet: covetous monsters (wizard.c tactics(), strategy(), nasty(),
// mcastu.c summon nasties, steal.c stealamulet(), mpickobj()).
function covetScenario() {
    const who = pick(['Wizard of Yendor', 'Wizard of Yendor', 'arch-lich', 'master lich', 'Vlad the Impaler', 'Medusa', 'Croesus', 'Dark One', 'Master Kaen', 'Nalzok', 'Scorpius', 'Ixoth', 'Master Assassin', 'Thoth Amon', 'Lord Surtur', 'Chromatic Dragon', 'Cyclops', 'Minion of Huhetotl', 'Master of Thieves']);
    const item = pick(['Amulet of Yendor', 'Candelabrum of Invocation', 'Bell of Opening', 'Book of the Dead', 'the Eye of the Aethiopica', 'the Orb of Detection', 'the Heart of Ahriman', 'the Master Key of Thievery', 'the Platinum Yendorian Express Card', 'the Sceptre of Might']);
    switch (weighted([['floor', 3], ['carry', 3], ['wounded', 2], ['plain', 2]])) {
    // wizard.c tactics(): the monster teleports to the item on the floor and picks it up.
    case 'floor': return seq('covetFloor', [['wish', item, 'i'], ['stepOff'], ['stepOff'], ['use', 'd', 'i'], ['stepOff'], ['stepOff'], ['create', who], ['wait', rng.range(6, 14)], ['fight', 4]]);
    case 'carry': return seq('covetCarry', [['wish', item], ['create', who], ['wait', rng.range(4, 10)], ['fight', 6], ['wait', 4]]);
    // wizard.c tactics() STRAT_HEAL: a hurt covetous monster flees to the stairs (rloc).
    case 'wounded': return seq('covetHurt', [['create', who], ['wish', pick(['wand of striking', 'wand of magic missile', 'wand of fire', 'wand of cold', 'wand of lightning']), 'w'], ['use', 'z', 'w', 'mon'], ['use', 'z', 'w', 'mon'], ['wait', rng.range(4, 8)], ['fight', 4]]);
    default: return seq('covetPlain', [['create', who], ['wait', rng.range(8, 16)], ['fight', 6]]);
    }
}

// dropz: do.c dropx()/dropz() and invent.c refusals: a swallowed hero, a
// lit/timed/globby floor pile, the attached iron ball, trap doors and holes,
// liquid terrain; pickup.c query_objlist() while engulfed.
function dropScenario() {
    switch (weighted([['engulfed', 4], ['pile', 4], ['ball', 3], ['hole', 1.5], ['liquid', 1.5], ['underwater', 1.5]])) {
    case 'engulfed': { const ops = [['wish', pick(['dagger', 'apple', 'rock', 'scroll of light', '3 darts', 'potion of water']), 'a'], ['wish', pick(['egg', 'cream pie', 'wand of striking', 'wand of digging', 'expensive camera', 'scroll of fire'])], ['create', pick(ENGULFERS)], ['waitFor', 'engulfs you|swallows you|You are engulfed|totally engulfed', 14, 'engulfed']];
        for (let i = 0; i < rng.range(2, 4); i++) ops.push(pick([['use', 'd', 'a'], ['keys', [',']], ['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]], ['use', 't', 'a', 'h'], ['keys', [':']], ['keys', ['#', ...'pray', '\n'], [{ re: 'Are you sure you want to pray', keys: ['y'] }]], ['keys', ['\x04', 'h']], ['keys', ['#', ...'terrain', '\n']], ['keys', ['s']], ['dropAny']]));
        return seq('engulfedDrop', ops); }
    // do.js:2016 a lit, timed or globby member of the floor pile mergable with the drop.
    case 'pile': { const [a, b, lightA] = pick([['oil lamp', 'oil lamp', true], ['potion of oil', 'potion of oil', true], ['brass lantern', 'brass lantern', true], ['egg', 'egg', false], ['cockatrice egg', 'cockatrice egg', false], ['troll corpse', 'troll corpse', false], ['glob of gray ooze', 'glob of gray ooze', false], ['glob of brown pudding', 'glob of black pudding', false], ['tallow candle', 'tallow candle', true], ['lizard corpse', 'lizard corpse', false], ['acid blob corpse', 'acid blob corpse', false]]);
        const ops = [['wish', a, 'a']];
        if (lightA) ops.push(['use', 'a', 'a']);
        ops.push(['use', 'd', 'a'], ['wish', b, 'b']);
        if (lightA && chance(0.6)) ops.push(['use', 'a', 'b']);
        ops.push(['use', 'd', 'b'], ['keys', [',']], ['wait', 2]);
        return seq('timedPile', ops); }
    // do.js:1933 the carried iron ball (ball.c drop_ball()), dragging it.
    case 'ball': { const ops = [['wish', 'cursed scroll of punishment', 's'], ['use', 'r', 's'], ['keys', [',']]];
        for (let i = 0; i < rng.range(2, 4); i++) ops.push(pick([['keys', ['D'], [], [{ re: 'Drop what type|What would you like to drop', item: 'All types|Auto-select every', confirm: true }]], ['keys', ['d'], [{ re: 'What do you want to drop', keys: ['*'] }], [{ re: 'heavy iron ball', item: 'heavy iron ball' }]], ['stepOff'], ['stepOff'], ['keys', ['t'], [{ re: 'What do you want to throw', keys: ['*'] }, { re: 'In what direction', keys: [pick(dirKeys)] }], [{ re: 'heavy iron ball', item: 'heavy iron ball' }]], ['stepOff'], ['keys', ['>']]]));
        if (chance(0.4)) ops.push(['stepOff'], ['wish', pick(['pool', 'hole', 'trap door', 'pit', 'lava'])], ['stepBack'], ['stepOff']);
        return seq('ballDrop', ops); }
    case 'hole': { const ops = [['intrinsic', 'levitation', rng.range(30, 50)], ['stepOff'], ['wish', pick(['hole', 'trap door'])]]; for (let i = 0; i < 2; i++) { ops.push(['wish', pick(['dagger', 'rock', 'apple', 'egg', 'boulder'])], ['dropAny']); } return seq('holeDrop', ops); }
    case 'liquid': { const ops = [['intrinsic', 'levitation', rng.range(30, 50)], ['stepOff'], ['wish', pick(['pool', 'moat', 'lava', 'water'])]]; for (let i = 0; i < 2; i++) { ops.push(['wish', pick(['boulder', 'dagger', 'scroll of light', 'potion of water', 'cockatrice corpse'])], ['dropAny']); } return seq('liquidDrop', ops); }
    default: return seq('underwaterDrop', [['wish', 'amulet of magical breathing', 'm'], ['use', 'P', 'm'], ['stepOff'], ['wish', 'pool'], ['stepBack'], ['stepOff'], ['wish', pick(['boulder', 'dagger', 'scroll of light', 'egg'])], ['dropAny'], ['keys', [',']], ['dropAny']]);
    }
}

// castx: spells, scrolls, wands and tools whose arms the port refuses
// (spell.c spelleffects() flame and freeze sphere, apply.c doapply() towel,
// flint and gray stones, read.c scroll branches, zap.c weffects()).
const SPELLS = ['flame sphere', 'freeze sphere', 'flame sphere', 'freeze sphere', 'force bolt', 'drain life', 'stone to flesh', 'create familiar', 'cancellation', 'polymorph', 'teleport away', 'chain lightning', 'turn undead', 'charm monster', 'cause fear', 'detect unseen', 'clairvoyance', 'jumping', 'wizard lock', 'knock', 'dig', 'cone of cold', 'fireball', 'finger of death'];
function castScenario() {
    switch (weighted([['spell', 4], ['applyStone', 3], ['scrollState', 3], ['engrave', 2], ['wandSelf', 2]])) {
    case 'spell': { const sp = pick(SPELLS); return seq(`cast:${sp}`, [['wish', `blessed spellbook of ${sp}`, 'b'], ['use', 'r', 'b'], ['use', 'r', 'b'], ['use', 'r', 'b'], ['keys', ['Z'], [{ re: 'In what direction', keys: [pick(dirKeys)] }, { re: 'Where do you want', keys: ['.'] }], [{ re: 'Choose which spell', item: sp.replace(/ /gu, ' ') }]], ['wait', 2]]); }
    case 'applyStone': { const t = pick(['towel', 'flint stone', 'luckstone', 'loadstone', 'touchstone', 'blessed towel', 'cursed towel']); const ops = [['wish', t, 't']]; if (/stone/u.test(t) && chance(0.6)) ops.push(['wish', pick(['ruby', 'worthless piece of red glass', 'diamond', 'emerald', 'flint stone'])]); ops.push(['use', 'a', 't'], ['wait', 1]); return seq(`apply:${t}`, ops); }
    case 'scrollState': { const st = pick(['confused', 'confused', 'stunned', 'hallucinating', 'blinded']); const sc = pick(['scroll of light', 'cursed scroll of light', 'scroll of destroy armor', 'cursed scroll of destroy armor', 'scroll of punishment', 'blessed scroll of punishment', 'scroll of stinking cloud', 'scroll of fire', 'scroll of earth', 'scroll of taming', 'scroll of create monster', 'scroll of teleportation', 'scroll of gold detection', 'scroll of amnesia', 'scroll of charging', 'scroll of enchant armor', 'scroll of remove curse', 'scroll of magic mapping', 'scroll of food detection', 'scroll of genocide', 'scroll of scare monster']); return seq(`read:${sc}`, [['intrinsic', st, rng.range(10, 30)], ['wish', sc, 's'], ['use', 'r', 's'], ['keys', ['\x1b']], ['wait', 1]]); }
    case 'engrave': { const w = pick(['wand of lightning', 'wand of fire', 'wand of digging', 'wand of teleportation', 'wand of cancellation', 'wand of make invisible', 'wand of polymorph', 'wand of slow monster', 'wand of speed monster', 'wand of striking', 'wand of nothing', 'wand of opening', 'wand of locking', 'wand of probing', 'wand of undead turning', 'wand of create monster', 'wand of secret door detection', 'wand of enlightenment', 'wand of light', 'wand of sleep', 'wand of cold', 'wand of magic missile', 'wand of death', 'wand of wishing']); return seq(`engrave:${w}`, [['wish', w, 'w'], ['keys', ['E'], [{ re: 'Do you want to add to the current engraving', keys: ['n'] }, { re: 'What do you want to (?:engrave|write|burn|scribble)', keys: line('Elbereth') }, { re: 'For what do you wish', keys: line('blessed scroll of light') }, { re: 'What do you want to write with', keys: ['*'] }], [{ re: 'wand', item: 'wand' }]], ['wait', 1]]); }
    default: { const w = pick(['wand of digging', 'wand of create monster', 'wand of wishing', 'wand of secret door detection', 'wand of enlightenment', 'wand of light', 'wand of opening', 'wand of locking', 'wand of probing', 'wand of undead turning', 'wand of teleportation', 'wand of polymorph', 'wand of cancellation', 'wand of make invisible', 'wand of striking']); return seq(`zap:${w}`, [['wish', w, 'w'], ['use', 'z', 'w', pick(['.', '<', '>', '.'])], ['keys', ['\x1b']], ['wait', 1]]); }
    }
}

// genesisx: creation and death of special monsters (makemon.c refusals for
// shopkeepers, guards, priests and minions; mon.c m_detach() branches:
// a hidden mimic, the quest leader; mon.c newcham() for vampires).
const SPECIALS = ['shopkeeper', 'guard', 'aligned cleric', 'high cleric', 'Angel', 'Aleax', 'ki-rin', 'Archon', 'Oracle', 'watchman', 'watch captain', 'vampire lord', 'vampire', 'Vlad the Impaler', 'doppelganger', 'chameleon', 'sandestin', 'giant mimic', 'large mimic', 'small mimic', 'djinni', 'water demon', 'succubus', 'incubus', 'mail daemon', 'Juiblex', 'Orcus', 'Yeenoghu', 'Demogorgon', 'Death', 'Famine', 'Pestilence', 'minotaur', 'Croesus', 'Medusa', 'King Arthur', 'Lord Sato', 'Pelias', 'Hippocrates', 'Grand Master', 'Arch Priest', 'Thoth Amon', 'Norn', 'Orion', 'Neferet the Green', 'Shaman Karnov', 'Lord Carnarvon', 'Master of Thieves', 'Twoflower', 'elvenking', 'dwarf king', 'gnome king', 'ogre king', 'Elvenking', 'nurse', 'shrieker', 'purple worm', 'long worm'];
function genesisScenario() {
    const who = pick(SPECIALS);
    const tame = chance(0.3) ? 'tame ' : chance(0.3) ? 'peaceful ' : '';
    switch (weighted([['kill', 3], ['fight', 2], ['chat', 2], ['taming', 1.5], ['watch', 2]])) {
    case 'kill': return seq(`kill:${who}`, [['create', `${tame}${who}`], ['wait', rng.range(1, 3)], wizkill(['m'])]);
    case 'fight': return seq(`fight:${who}`, [['create', `${tame}${who}`], ['fight', rng.range(4, 8)], ['wait', 3]]);
    case 'chat': return seq(`chat:${who}`, [['create', `peaceful ${who}`], ['ext', 'chat', 'mon'], ['wait', 2], ['ext', 'chat', 'mon']]);
    case 'taming': return seq(`tame:${who}`, [['create', who], ['wish', pick(['scroll of taming', 'blessed scroll of taming', 'spellbook of charm monster', 'magic harp'])], ['wish', 'scroll of taming', 's'], ['use', 'r', 's'], ['wait', rng.range(4, 10)]]);
    default: return seq(`watch:${who}`, [['create', `${tame}${who}`], ['create', `${tame}${pick(SPECIALS)}`], ['wait', rng.range(8, 16)]]);
    }
}

// cmdsx: commands and interface paths the port refuses (cmd.c doextlist(),
// dobugreport(), commandMenuResult(), counted commands; pager.c dohelp()
// rows, do_look() and getpos listing coordinates; options booleans).
function cmdScenario() {
    switch (weighted([['ext', 1], ['count', 2], ['heremenu', 6], ['help', 1.5], ['look', 2], ['opts', 2], ['quitno', 0.5]])) {
    case 'ext': return seq('extOdd', [pick([['keys', ['#', '?']], ['keys', ['#', ...'bugreport', '\n']], ['keys', ['#', '?', '\n']], ['keys', ['#', ...'alttakeoff', '\n']], ['keys', ['#', ...'altunwield', '\n']], ['keys', ['#', ...'clicklook', '\n']], ['keys', ['#', ...'mouseaction', '\n']]]), ['keys', ['\x1b']], ['keys', ['\x1b']]]);
    case 'count': { const c = pick(['E', 'a', 'r', 'q', 'z', 'Z', 'e', '#', 'i', 'o', 'c', 'p', 'x', 'w', 'W', 'T', 'R', 'P', '^', 'f', 't', 'F', 'n', 'D', 'd', '\x04', 'v', ':', '@', '\\', '+']); return seq(`count:${c}`, [['keys', [...String(rng.range(2, 30)), c], [{ re: 'What do you want|In what direction|direction', keys: ['\x1b'] }]], ['keys', ['\x1b']]]); }
    // cmd.js:4447/4451 commandMenuResult(): #herecmdmenu and #therecmdmenu rows.
    // cmd.js:4447/4451 commandMenuResult(): cmd.c here_cmd_menu() and
    // there_cmd_menu() rows for what is underfoot or next to the hero.
    case 'heremenu': {
        const ops = [];
        const under = weighted([['none', 2], ['fountain', 1], ['sink', 1], ['altar', 1], ['throne', 1], ['grave', 1], ['tree', 0.5], ['large box', 1], ['chest', 1], ['ice box', 0.5], ['5 daggers', 1], ['boulder', 0.5], ['bear trap', 0.5], ['web', 0.5]]);
        const next = weighted([['pet', 3], ['namedPet', 2], ['peaceful', 2], ['hostile', 1], ['steed', 1.5], ['object', 1], ['door', 1], ['trap', 1], ['shopkeeper', 0.5], ['none', 1]]);
        if (under !== 'none') ops.push(['wish', under]);
        ops.push(['stepOff']);
        if (next === 'pet') ops.push(['create', pick(['tame kitten', 'tame little dog', 'tame pony', 'tame jackal'])]);
        if (next === 'namedPet') ops.push(['create', pick(['tame kitten', 'tame little dog', 'tame pony'])], ['keys', ['#', ...'name', '\n'], [{ re: 'What do you want to name|Call|name', keys: line(pick(['Rex', 'Tib', 'Fluffy'])) }], [{ re: 'What do you want to name', item: 'monster' }], ['m']]);
        if (next === 'peaceful') ops.push(['create', `peaceful ${pick(['gnome', 'dwarf', 'hobbit', 'watchman', 'priest', 'Woodland-elf', 'centaur', 'shopkeeper'])}`]);
        if (next === 'hostile') ops.push(['create', pick(FIGHT)]);
        if (next === 'steed') ops.push(['create', pick(STEEDS)]);
        if (next === 'object') ops.push(['wish', pick(['dagger', 'large box', 'boulder', 'chest', 'apple'])]);
        if (next === 'door') ops.push(['wish', pick(['door', 'closed door', 'locked door', 'open door', 'broken door'])]);
        if (next === 'trap') ops.push(['wish', pick(TRAPS)]);
        ops.push(['stepBack']);
        if (next === 'steed' && chance(0.5)) ops.push(['ride']);
        const which = chance(0.55) ? 'therecmdmenu' : 'herecmdmenu';
        const row = pick(['.', 'Rename', 'Name', 'Call', 'loot', 'Loot', 'sit', 'kick', 'Kick', 'chat', 'Chat', 'drink', 'Quaff', 'look', 'Look', 'search', 'pick', 'Pick', 'offer', 'pray', 'dig', 'untrap', 'Untrap', 'open', 'Open', 'close', 'Close', 'ride', 'Ride', 'fight', 'Fight', 'Attack', 'tip', 'force', 'lock', 'unlock', 'Read', 'engrave', 'Engrave', 'apply', 'leash', 'Swap', 'Dismount', 'Mount']);
        ops.push(['ext', which, 'mon'], ['keys', ['\x1b']]);
        // The menu opened by the extended command above: one of its rows.
        ops.splice(ops.length - 2, 2, ['keys', ['#', ...which, '\n'], [{ re: 'direction|Where', keys: [pick(dirKeys)] }, { re: 'What do you want to (?:name|call)|Call|name', keys: line('Bo') }], [{ re: '.', item: row }]]);
        return seq(`cmdMenu:${which}`, ops);
    }
    case 'help': return seq('helpRows', [['keys', ['?'], [], [{ re: 'Select one item|help|Help', item: pick(['long description', 'command summary', 'list of game options', 'symbols', 'extended commands', 'keyboard', 'history', 'license', 'mailing', 'support', 'version', 'tips', 'Guidebook', 'options', 'wizard', 'debug', 'using the', 'Introduction', 'What', 'compile', 'port', 'contact', 'news', 'menu', 'opt']) }]], ['keys', ['\x1b', '\x1b']]]);
    // pager.js:945 alternate list coordinates (whatis_coord), do_look() modes.
    case 'look': return seq('lookOdd', [['create', pick(FIGHT)], ['wish', pick(['fountain', 'altar', 'grave', 'tree', 'sink', 'throne', 'iron bars', 'cloud', 'ice', 'lava', 'pool'])], pick([['keys', [';'], [], [], [pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '<', '>', '_', '^', '@']), pick(['m', 'o', '<', '.'])]], ['keys', ['/'], [{ re: 'Specify|What do you want to identify|type', keys: [pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '^', '<', '>', '_', '/', ';', 'y'])] }], [{ re: '.', item: '.' }], ['.']], ['keys', ['^', pick(dirKeys)]], ['xcmd', 'terrain', [], [{ re: 'View which|known map|Terrain', item: pick(['known map', 'legend', 'traps']) }]]])]);
    case 'opts': { const [name, value] = pick([['rest_on_space', null], ['pauper', null], ['female', null], ['nudist', null], ['blind', null], ['autodescribe', null], ['mention_walls', null], ['mention_decor', null], ['whatis_menu', null], ['whatis_moveskip', null], ['verbose', null], ['sparkle', null], ['standout', null], ['travel', null], ['lootabc', null], ['sortpack', null], ['implicit_uncursed', null], ['safe_pet', null], ['confirm', null], ['force_invmenu', null], ['herecmd_menu', null], ['menucolors', null], ['tombstone', null], ['dark_room', null], ['hilite_pile', null], ['showrace', null], ['silent', null], ['splash_screen', null], ['status_updates', null], ['quick_farsight', null]]); return seq(`opt:${name}`, [['opt', name, value, chance(0.65)], ['keys', [pick(['s', ' ', 'i', ':', 'j', 'k'])]], ['keys', [' ']], ['keys', ['s']]]); }
    default: return seq('quitNo', [['keys', ['#', ...'quit', '\n'], [{ re: 'Really quit', keys: ['n'] }]]]);
    }
}

// hiders: attacking hidden monsters (hack.c domove_attackmon_at() ceiling
// hiders), held and trapped movement (hack.c trapmove() web, lava, buried
// ball), swaps with a pet onto a trap (hack.c domove_swap_with_pet()).
function hiderScenario() {
    switch (weighted([['ceiling', 3.5], ['trapped', 3], ['held', 2], ['swapTrap', 2], ['teleDest', 1.5]])) {
    case 'ceiling': { const ops = [['create', pick(['piercer', 'rock piercer', 'iron piercer', 'glass piercer', 'lurker above', 'trapper'])]]; if (chance(0.4)) ops.push(['intrinsic', 'blinded', rng.range(10, 20)]); ops.push(['wait', rng.range(2, 5)]); for (let i = 0; i < rng.range(3, 6); i++) ops.push(['keys', [pick(['F', 'F', 'm']), pick(dirKeys)]]); ops.push(['fight', 3]); return seq('ceilingHider', ops); }
    case 'trapped': { const t = pick(['web', 'web', 'lava', 'pit', 'spiked pit', 'bear trap']); const ops = []; if (t === 'lava') ops.push(['intrinsic', 'fire resistance', 0]); ops.push(['stepOff'], ['wish', t], ['stepBack'], ['stepOff'], ['stepBack']); for (let i = 0; i < rng.range(3, 6); i++) ops.push(['keys', [pick(dirKeys)]]); return seq(`trapped:${t}`, ops); }
    case 'held': { const ops = [['create', pick(['owlbear', 'lichen', 'python', 'rope golem', 'giant mimic', 'violet fungus', 'water moccasin', 'large mimic', 'brown pudding'])], ['waitFor', 'sticks to you|grabs you|swings itself around you|being crushed|stuck to', 10, 'held']]; for (let i = 0; i < rng.range(3, 6); i++) ops.push(['keys', [pick(dirKeys)]]); return seq('heldMove', ops); }
    case 'swapTrap': return seq('swapTrap', [['create', pick(['tame kitten', 'tame little dog', 'tame pony'])], ['wish', pick(TRAPS)], ['stepOff'], ['key', 'h', 'pet'], ['wait', 2], ['key', 'h', 'pet']]);
    // trap_effects.js:4027 a monster standing on a fixed teleport trap's destination.
    default: return seq('teleDest', [['stepOff'], ['wish', 'teleportation trap'], ['create', pick(FIGHT)], ['create', pick(FIGHT)], ['create', pick(FIGHT)], ['stepBack'], ['stepOff'], ['wait', 2]]);
    }
}

// regions: gas clouds (region.c add_region(), region_safety(),
// update_monster_region(), m_in_out_region(); read.c valid_cloud_pos()).
function regionScenario() {
    const ops = [['wish', pick(['scroll of stinking cloud', 'blessed scroll of stinking cloud', 'cursed scroll of stinking cloud']), 's']];
    if (chance(0.4)) ops.push(['intrinsic', 'confused', rng.range(5, 10)]);
    for (let i = 0; i < rng.range(1, 3); i++) ops.push(['create', pick([...FIGHT, 'tame kitten', 'gas spore', 'fog cloud', 'jackal'])]);
    ops.push(['keys', ['r'], [{ re: 'What do you want to read', keys: ['*'] }], [{ re: 'stinking cloud', item: 'stinking cloud' }], [...Array.from({ length: rng.range(0, 3) }, () => pick(dirKeys)), '.']]);
    for (let i = 0; i < rng.range(2, 5); i++) ops.push(pick([['wait', rng.range(2, 6)], ['stepOff'], ['stepBack'], ['keys', [pick(dirKeys)]], ['fight', 2]]));
    return seq('gasCloud', ops);
}

// wearx: armor arms (do_wear.c Boots_on(), Shield_on/off(), Shirt_on/off(),
// cursed()), polymorph breaking worn armor (polyself.c break_armor(),
// worn.c mon_break_armor()), retouching artifacts (artifact.c retouch_equipment()).
function wearScenario() {
    switch (weighted([['wear', 3], ['polyBreak', 3], ['monPoly', 2], ['retouch', 2]])) {
    case 'wear': { const it = pick(['speed boots', 'water walking boots', 'jumping boots', 'elven boots', 'kicking boots', 'fumble boots', 'levitation boots', 'cursed levitation boots', 'iron shoes', 'high boots', 'small shield', 'elven shield', 'Uruk-hai shield', 'orcish shield', 'large shield', 'dwarvish roundshield', 'shield of reflection', 'Hawaiian shirt', 'T-shirt', 'cursed T-shirt', 'cursed small shield', 'cursed fumble boots']); return seq(`wear:${it}`, [['wish', it, 'w'], ['use', 'W', 'w'], ['wait', 1], ['use', 'T', 'w'], ['keys', ['A'], [], [{ re: 'What do you want to take off|Take off what', item: '.' , confirm: true }]]]); }
    case 'polyBreak': return seq('polyBreak', [['wish', pick(['Hawaiian shirt', 'elven cloak', 'small shield', 'speed boots', 'leather gloves', 'orcish helm'])], ['keys', ['W'], [{ re: 'What do you want to wear', keys: ['\x1b'] }]], ['poly', pick(['titan', 'hill giant', 'xorn', 'fog cloud', 'grid bug', 'marilith', 'purple worm', 'black dragon', 'jabberwock', 'giant mimic', 'werewolf', 'minotaur'])], ['wait', 2]]);
    // worn.c mon_break_armor() for a monster polymorphed while armored.
    case 'monPoly': return seq('monPoly', [['create', pick(['soldier', 'dwarf', 'Woodland-elf', 'watchman', 'hill orc', 'gnome lord', 'lieutenant'])], ['wish', 'wand of polymorph', 'w'], ['use', 'z', 'w', 'mon'], ['use', 'z', 'w', 'mon'], ['wait', 3]]);
    default: return seq('retouch', [['wish', pick(['Excalibur', 'Stormbringer', 'Grayswandir', 'Magicbane', 'Mjollnir', 'the Staff of Aesculapius', 'Vorpal Blade', 'Sting', 'Orcrist', 'Snickersnee', 'Fire Brand', 'Frost Brand', 'Cleaver', 'Demonbane', 'Werebane', 'Trollsbane'])], ['wish', 'helm of opposite alignment', 'h'], ['use', 'W', 'h'], ['wait', 2], ['poly', pick(['vampire lord', 'werewolf', 'imp', 'succubus', 'lich'])], ['wait', 2]]);
    }
}


// questx: quest characters met outside their own quest (sounds.c
// domonnoise() -> quest.c quest_chat(), whose default arm is impossible()
// "Unknown quest character", printed in debug mode; questpgr.c leaddead()
// on a leader's death; quest.c leader_speaks() for the hero's own leader).
const Q_LEADERS = ['Lord Carnarvon', 'Pelias', 'Shaman Karnov', 'Hippocrates', 'King Arthur', 'Grand Master', 'Arch Priest', 'Orion', 'Master of Thieves', 'Lord Sato', 'Twoflower', 'Norn', 'Neferet the Green'];
const Q_GUARDS = ['student', 'chieftain', 'neanderthal', 'attendant', 'page', 'abbot', 'acolyte', 'hunter', 'thug', 'ninja', 'roshi', 'guide', 'warrior', 'apprentice'];
const Q_NEMESES = ['Minion of Huhetotl', 'Thoth Amon', 'Chromatic Dragon', 'Cyclops', 'Ixoth', 'Master Kaen', 'Nalzok', 'Scorpius', 'Master Assassin', 'Ashikaga Takauji', 'Lord Surtur', 'Dark One'];
function questScenario() {
    const who = weighted([[pick(Q_LEADERS), 3], [pick(Q_GUARDS), 3], [pick(Q_NEMESES), 2]]);
    switch (weighted([['chat', 5], ['chatTwice', 2], ['kill', 1.5], ['home', 1.5], ['artifact', 1.5]])) {
    case 'chat': return seq(`qchat:${who}`, [['create', `peaceful ${who}`], ['ext', 'chat', 'mon'], ['wait', 1]]);
    case 'chatTwice': return seq(`qchat2:${who}`, [['create', `peaceful ${who}`], ['create', `peaceful ${pick([...Q_LEADERS, ...Q_GUARDS])}`], ['ext', 'chat', 'mon'], ['ext', 'chat', 'mon'], ['wait', 2]]);
    case 'kill': return seq(`qkill:${who}`, [['create', `peaceful ${who}`], ['wait', 1], wizkill(['m'])]);
    // The hero's own quest start level (dungeon.lua "home 1"): its leader.
    case 'home': return seq('qhome', [['port', 'strt'], ['wait', 2], ['play', rng.range(20, 50)]]);
    default: return seq('qartifact', [['wish', pick(['the Orb of Detection', 'the Heart of Ahriman', 'the Sceptre of Might', 'the Staff of Aesculapius', 'the Magic Mirror of Merlin', 'the Eyes of the Overworld', 'the Mitre of Holiness', 'the Longbow of Diana', 'the Master Key of Thievery', 'the Tsurugi of Muramasa', 'the Platinum Yendorian Express Card', 'the Orb of Fate', 'the Eye of the Aethiopica']), 'a'], ['use', 'a', 'a'], ['keys', ['#', ...'invoke', '\n'], [{ re: 'What do you want to invoke', keys: ['*'] }], [{ re: '.', item: 'the ' }]], ['create', `peaceful ${pick(Q_LEADERS)}`], ['ext', 'chat', 'mon']]);
    }
}

const SCENARIO = { steedx: steedScenario, missiles: missileScenario, covet: covetScenario, dropz: dropScenario, castx: castScenario, genesisx: genesisScenario, cmdsx: cmdScenario, hiders: hiderScenario, regions: regionScenario, wearx: wearScenario, questx: questScenario, mix12: () => SCENARIO[pickMixKind()]() };
// Probes a game: its family's scenarios, with a few from other families.
const PROBES = { steedx: [5, 8], missiles: [5, 8], covet: [3, 5], dropz: [6, 9], castx: [8, 12], genesisx: [6, 10], cmdsx: [8, 12], hiders: [5, 8], regions: [3, 5], wearx: [5, 8], questx: [6, 10], mix12: [12, 18] };

function segOpts(family, segIdx) {
    const o = { levelchange: segIdx === 0 && chance(0.8) ? rng.range(8, 20) : null, armor: segIdx === 0 && chance(0.6) ? pick(ARMOR) : null };
    if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); }
    if (segIdx === 0 && chance(0.4)) o.dest = weighted([[rng.range(2, 10), 6], ['minetn', 1], ['oracle', 0.6], ['bigrm', 0.4]]);
    o.before = segIdx === 0 ? rng.range(0, 8) : 0;
    o.between = [0, 4];
    const [lo, hi] = PROBES[family];
    const n = segIdx === 0 ? rng.range(lo, hi) : Math.max(1, Math.round(rng.range(lo, hi) / 2));
    o.probes = Array.from({ length: n }, () => (chance(0.85) ? SCENARIO[family]() : SCENARIO[pickMixKind()]()));
    return o;
}

function game(i, family) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    mixed = false;
    if (OMIT_PROBE_KINDS != null) mixKinds = omitKinds(rng, SCENARIO_FAMILIES, OMIT_PROBE_KINDS);
    const character = nextCharacter();
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.3)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.2)) { newOptions(tokens, lines); rcKind += '+new'; }
    if (chance(0.35)) { a11yOptions(tokens, false); rcKind += '+a11y'; }
    if (family === 'cmdsx' && chance(0.6)) { tokens.push(`whatis_coord:${pick(['compass', 'screen', 'compass', 'map'])}`); rcKind += '+coord'; }
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    // Number pad, perm_invent and travel off stay out: the bot's direction
    // keys are the vi keys, and perm_invent stops at a known refusal.
    tokens = tokens.filter((t) => !/^number_pad|^perm_invent|^!travel$/u.test(t));
    lines = lines.filter((l) => !/perm_invent|number_pad/u.test(l));
    if (!tokens.some((t) => /tutorial/u.test(t))) tokens.unshift('!tutorial');
    tokens.unshift('playmode:debug');
    const rc = `${[charLine(character), `OPTIONS=${tokens.join(',')}`, ...lines].join('\n')}\n`;
    const date = anyDate();
    const base = { style: 'explore', mode: family };
    const segments = [];
    const total = rng.range(700, 1400);
    if (chance(0.1)) {
        const k0 = Math.round(total * (0.4 + 0.3 * rng.next()));
        segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0) });
        segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1) });
    } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0) });
    const kinds = (segments[0].modeOpts.probes || []).map((p) => p.name);
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`.replace(/\s+/gu, '_');
    return { id, family, variant, bot: true, continueOnDeath: true, twoSeg: segments.length > 1, rcSource: rcKind, sources: [variant, ...(OMIT_PROBE_KINDS != null && mixed ? [`kinds:${mixKinds.join('+')}`] : []), ...new Set(kinds)].slice(0, 12), dateKind: date.kind, character, botSeed, segments };
}

// Families in turn by weight (deterministic): a smooth weighted round robin.
const out = [];
const start = Number(arg('--start', '1'));
const credit = Object.fromEntries(FAMILIES.map((f) => [f, 0]));
const wsum = FAMILIES.reduce((s, f) => s + (WEIGHTS[f] ?? 1), 0);
for (let i = start; i < start + COUNT; i++) {
    for (const f of FAMILIES) credit[f] += (WEIGHTS[f] ?? 1);
    const f = FAMILIES.reduce((b, x) => (credit[x] > credit[b] ? x : b), FAMILIES[0]);
    credit[f] -= wsum;
    out.push(JSON.stringify(game(i, f), (k, v) => (v instanceof RegExp ? { $re: v.source } : v)));
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${out.join('\n')}\n`);
console.log(`wrote ${out.length} games to ${OUT}`);
