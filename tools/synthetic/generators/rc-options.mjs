// Generate batch 11 game specifications for bot/play.mjs (closed-loop play).
// Usage: node rc-options.mjs --count 100 --seed 20261111 [--out inputs/games.jsonl] [--start 1] [--prefix g]
//        [--families a,b,c] [--weights a:2,b:1] [--omit-probe-kinds 0.5]
// --omit-probe-kinds p: each mixall probe (also used by rcerrors and rcopts)
// comes from a random subset of MIX_POOLS, each left out with probability p
// (lib.mjs omitKinds()); the sources of a game that drew one name the kinds
// kept.
// Batch 11 aims at defect yield, not reach: every game is short (500-1,400
// keys), uses debug mode to set up a state, and reaches its family's rare
// actions within its first few hundred keys (see rc-options.mjs and README.md).
// Families: optlive (options set in play through #optionsfull or O),
// extcmd (rarely used extended commands), herostate (engulfed, held,
// trapped, blind, hallucinating, levitating... while doing ordinary
// things), polyodd (odd polymorph forms doing ordinary things), terrainx
// (objects dropped, thrown, kicked and dug into water, lava, traps and
// holes), trapsx (traps in odd states, with steeds, pets and monsters),
// saveodd (save and restore with an odd state at save time), bonesodd
// (bones of a hero who died in an odd state), menusx (menus and prompts
// with menu keys, counts and getpos), wizcmds (debug-mode commands),
// helpview (help, whatis, farlook and whatdoes), monsoddity (crowds,
// spitters, mimics, hiders, thieves, monsters following downstairs).
// Character, date and rc mixes are batch 10's. Deterministic for --seed.
import fs from 'node:fs';
import path from 'node:path';
import { BASE, VALID_CHARACTERS, makeRng, omitKinds, omitProbeKindsArg } from '../lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COUNT = Number(arg('--count', '100'));
const SEED = Number(arg('--seed', '20261111'));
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

// ---- families (batch 11): each game reaches a few rare actions early.
const ALL_FAMILIES = ['optlive', 'extcmd', 'herostate', 'polyodd', 'terrainx', 'trapsx', 'saveodd', 'bonesodd', 'menusx', 'wizcmds', 'helpview', 'monsoddity', 'itemsweep', 'bestiary', 'levels', 'rcerrors', 'dropgap', 'mixall', 'rcopts'];
// Option values C rejects in play (options.c optfn_*(): "...is invalid",
// "Bad syntax", config_error_add()).
const BAD_OPTS = [['statuslines', ['4', '1', 'x', '']], ['pile_limit', ['-3', 'many']], ['msghistory', ['abc', '-1']], ['menustyle', ['bogus', 'q']], ['msg_window', ['q', 'bogus']],
    ['runmode', ['fast', '']], ['number_pad', ['7', 'x']], ['pickup_burden', ['heavy', 'x']], ['sortloot', ['x', 'q']], ['whatis_coord', ['z', 'q']], ['menu_headings', ['blue', 'x']],
    ['boulder', ['', 'ab']], ['scores', ['abc', '99 top/bad']], ['fruit', ['', 'a very long fruit name indeed that goes on and on']], ['suppress_alert', ['1.2.3', '9.9.9', 'x', '3.4']],
    ['disclose', ['zz', 'q']], ['menuinvertmode', ['5', 'x']], ['packorder', ['xyz', '))']], ['statushilites', ['-1', 'x']], ['sortdiscoveries', ['q', '']], ['whatis_filter', ['q', '']]];
// Configuration-file lines C reports at startup (cfgfiles.c, options.c):
// unknown options and statements, bad values, duplicates, bad patterns.
const RC_ERRORS = ['OPTIONS=frobnicate', 'OPTIONS=menustyle:bogus', 'OPTIONS=statuslines:7', 'OPTIONS=pile_limit:x', 'OPTIONS=color,!color', 'OPTIONS=color:maybe', 'OPTIONS=!fruit',
    'FROBNICATE=1', 'MENUCOLOR="(unclosed"=red', 'MENUCOLOR="x"=nosuchcolor', 'OPTIONS=hilite_status:hitpoints/<50%/nosuchcolor', 'OPTIONS=hilite_status:bogusfield/up/red',
    'AUTOPICKUP_EXCEPTION="(unclosed"', 'BIND=^X:nonsensecommand', 'BIND=zz:pray', 'SYMBOLS=S_foo:x', 'SYMBOLS=S_vwall', 'OPTIONS=runmode:fast', 'OPTIONS=msg_window:q', 'OPTIONS=number_pad:7',
    'MSGTYPE=bogus "x"', 'MSGTYPE=hide "(unclosed"', 'OPTIONS=symset:NoSuchSet', 'OPTIONS=roguesymset:NoSuchSet', 'OPTIONS=sortloot:q', 'OPTIONS=pickup_burden:heavy', 'OPTIONS=whatis_coord:z',
    'OPTIONS=suppress_alert:9.9.9', 'OPTIONS=scores:abc', 'OPTIONS=paranoid_confirmation:frob', 'OPTIONS=autounlock:frob', 'OPTIONS=disclose:zz', 'OPTIONS=menu_headings:blue', 'OPTIONS=msghistory:abc',
    'OPTIONS=boulder:ab', 'OPTIONS=packorder:xyz', 'OPTIONS=dogname:', 'OPTIONS=pettype:dragon', 'OPTIONS=gender:other', 'OPTIONS=align:sideways', 'OPTIONS=perminv_mode:q',
    'OPTIONS=menuinvertmode:5', 'OPTIONS=statushilites:-1', 'OPTIONS=whatis_filter:q', 'OPTIONS=sortdiscoveries:q', 'OPTIONS=petattr:nosuch', 'OPTIONS=windowtype:curses', 'OPTIONS=mention_walls:yes',
    'CHOOSE=a,b', '[a]', 'OPTIONS=', 'OPTIONS=,,,', 'OPTIONS=!', 'OPTIONS=autopickup,pickup_types:$,pickup_types:?', 'OPTIONS=menu_select_all:',
    'OPTIONS=role:Frobnitz', 'OPTIONS=race:dragon', 'OPTIONS=name:x,name:y', 'OPTIONS=menustyle', 'OPTIONS=statuslines', 'OPTIONS=!statuslines', 'OPTIONS=!menustyle', 'OPTIONS=pile_limit',
    'OPTIONS=hilite_status:', 'OPTIONS=hilite_status:hitpoints', 'OPTIONS=hilite_status:gold/up', 'OPTIONS=hilite_status:hitpoints/<200%/red', 'OPTIONS=hilite_status:condition/bogus/red',
    'OPTIONS=hilite_status:experience-level/always/blue', 'OPTIONS=hilite_status:title/always/red', 'MENUCOLOR=x', 'MENUCOLOR="x"', 'MENUCOLOR="x"=red&nosuchattr', 'MSGTYPE=stop', 'MSGTYPE=hide',
    'MSGTYPE=show x', 'AUTOPICKUP_EXCEPTION=x', 'AUTOPICKUP_EXCEPTION=', 'BIND=', 'BIND=x', 'BIND=x:', 'SYMBOLS=S_vwall:', 'ROGUESYMBOLS=S_foo:x', 'OPTIONS=symset:', 'OPTIONS=boulder:',
    'OPTIONS=fruit:', 'OPTIONS=number_pad:', 'OPTIONS=number_pad:-2', 'OPTIONS=msghistory:999999', 'OPTIONS=statuslines:2,statuslines:3', 'OPTIONS=pickup_types:z', 'OPTIONS=disclose:+z',
    'OPTIONS=disclose:yi yi', 'OPTIONS=scores:own/top', 'OPTIONS=scores:100', 'OPTIONS=menu_headings:bold&blink', 'OPTIONS=whatis_coord:compass,whatis_coord:map', 'OPTIONS=paranoid_confirmation:pray quit frob',
    'OPTIONS=paranoid_confirmation:', 'OPTIONS=autounlock:untrap+frob', 'OPTIONS=runmode:', 'OPTIONS=petattr:bold&inverse&blink', 'OPTIONS=petattr:', 'OPTIONS=menuinvertmode:', 'OPTIONS=sortloot:',
    'OPTIONS=gender:', 'OPTIONS=align:', 'OPTIONS=race:', 'OPTIONS=role:', 'OPTIONS=DECgraphics:yes', 'OPTIONS=IBMgraphics', 'OPTIONS=noautopickup', 'OPTIONS=no_color', 'OPTIONS=color=yes',
    'OPTIONS = color', 'OPTIONS:color', 'options=color', 'OPTIONS=Color', 'OPTIONS=COLOR', 'OPTIONS=col', 'OPTIONS=au', 'OPTIONS=menustyle:t', 'OPTIONS=msg_window:r', 'OPTIONS=runmode:t',
    'OPTIONS=pickup_burden:u', 'OPTIONS=number_pad:1,number_pad:0', 'OPTIONS=autopickup,!autopickup', 'OPTIONS=color\\', 'OPTIONS=\tcolor', 'OPTIONS=fruit:   ', 'OPTIONS=horsename:a,horsename:b',
    'OPTIONS=suppress_alert:', 'OPTIONS=suppress_alert:3', 'OPTIONS=suppress_alert:3.7.0', 'OPTIONS=versinfo:7', 'OPTIONS=menu_next_page:', 'OPTIONS=menu_first_page:>', 'OPTIONS=tips:3',
    'OPTIONS=statushilites', 'OPTIONS=!statushilites', 'OPTIONS=msg_window', 'OPTIONS=!msg_window', 'OPTIONS=pettype:', 'OPTIONS=pettype:none,pettype:cat', 'OPTIONS=playmode:normal',
    'OPTIONS=windowtype:', 'OPTIONS=hilite_status:hunger/Weak/red/Hungry/yellow', 'OPTIONS=monsters:abc', 'OPTIONS=objects:abc', 'OPTIONS=traps:abc', 'OPTIONS=dungeon:abc', 'OPTIONS=effects:abc',
    'OPTIONS=menu_next_page:xy', 'OPTIONS=fruit:a,fruit:b', 'OPTIONS=name:', 'OPTIONS=catname:a very very very very very very long cat name that keeps going', 'OPTIONS=horsename:H'];
// Valid configuration that earlier batches never set: message types,
// autopickup exceptions, symbol sets and custom symbols, status highlights,
// start-up states (blind, nudist, pauper) and display options.
const RC_VALID = ['MSGTYPE=hide "You hear .*"', 'MSGTYPE=stop "You see here .*"', 'MSGTYPE=norep "You stop.*"', 'MSGTYPE=show "It hits!"', 'MSGTYPE=hide "The .* misses.*"', 'MSGTYPE=stop "You kill .*"',
    'MSGTYPE=norep ".*"', 'MSGTYPE=hide ".*welcome.*"', 'MSGTYPE=stop "For what do you wish.*"', 'AUTOPICKUP_EXCEPTION=">.*corpse"', 'AUTOPICKUP_EXCEPTION="<.*gold"', 'AUTOPICKUP_EXCEPTION="<scroll"',
    'AUTOPICKUP_EXCEPTION=">.*boulder"', 'MENUCOLOR="gold"=yellow', 'MENUCOLOR="[0-9]+ "=cyan&bold', 'MENUCOLOR=" cursed"=red&underline&inverse',
    'SYMBOLS=S_boulder:0', 'SYMBOLS=S_vwall:\\x7c', 'SYMBOLS=S_pool:~,S_lava:~', 'SYMBOLS=S_tree:T', 'SYMBOLS=S_corr:\\x23', 'SYMBOLS=S_room:,', 'SYMBOLS=S_ghost:X', 'SYMBOLS=S_golem:\'',
    'OPTIONS=symset:curses', 'OPTIONS=symset:IBMGraphics', 'OPTIONS=symset:IBMGraphics_2', 'OPTIONS=symset:Enhanced1', 'OPTIONS=symset:plain', 'OPTIONS=roguesymset:RogueEpyx', 'OPTIONS=roguesymset:RogueIBM',
    'OPTIONS=hilite_status:hitpoints/<30%/red&blink', 'OPTIONS=hilite_status:experience-level/changed/green', 'OPTIONS=hilite_status:condition/blind+stun+conf/red', 'OPTIONS=hilite_status:gold/always/yellow',
    'OPTIONS=statushilites:4', 'OPTIONS=petattr:bold', 'OPTIONS=petattr:inverse', 'OPTIONS=timed_delay', 'OPTIONS=perm_invent', 'OPTIONS=perminv_mode:full', 'OPTIONS=mention_map', 'OPTIONS=spot_monsters',
    'OPTIONS=mon_movement', 'OPTIONS=menu_tab_sep', 'OPTIONS=!menu_overlay', 'OPTIONS=herecmd_menu', 'OPTIONS=whatis_menu', 'OPTIONS=whatis_filter:area', 'OPTIONS=scores:5 top/1 around/own',
    'OPTIONS=fruit:xyzzy', 'OPTIONS=packorder:%?!/=+([)*`0_"$', 'OPTIONS=paranoid_confirmation:Confirm quit attack pray wand-break Were-change eat swim trap', 'OPTIONS=autounlock:apply-key+kick+untrap+force',
    'OPTIONS=pickup_burden:overloaded', 'OPTIONS=pile_limit:1', 'OPTIONS=msghistory:3', 'OPTIONS=menuinvertmode:2', 'OPTIONS=menu_headings:underline', 'OPTIONS=quick_farsight', 'OPTIONS=showdamage',
    'OPTIONS=showvers', 'OPTIONS=hitpointbar', 'OPTIONS=statuslines:3', 'OPTIONS=dark_room', 'OPTIONS=nudist', 'OPTIONS=pauper', 'OPTIONS=blind', 'OPTIONS=!splash_screen', 'OPTIONS=safe_wait',
    'OPTIONS=autoquiver', 'OPTIONS=!cmdassist', 'OPTIONS=!help', 'OPTIONS=!sparkle', 'OPTIONS=standout', 'OPTIONS=!use_inverse', 'OPTIONS=lootabc', 'OPTIONS=goldX', 'OPTIONS=fixinv',
    'OPTIONS=force_invmenu', 'OPTIONS=menu_objsyms', 'OPTIONS=tombstone', 'OPTIONS=toptenwin', 'OPTIONS=sortdiscoveries:c', 'OPTIONS=sortvanquished:alpha', 'OPTIONS=autodescribe', 'OPTIONS=mention_decor',
    'OPTIONS=implicit_uncursed', 'OPTIONS=menucolors', 'OPTIONS=!autoopen', 'OPTIONS=autodig', 'OPTIONS=pickup_thrown', 'OPTIONS=!pickup_thrown', 'OPTIONS=whatis_moveskip', 'OPTIONS=tips', 'OPTIONS=!tips'];
const MIX_POOLS = ['extcmd', 'herostate', 'polyodd', 'trapsx', 'monsoddity', 'itemsweep', 'helpview', 'wizcmds', 'menusx', 'terrainx', 'bestiary', 'dropgap', 'optlive'];
// Special levels the debug level menu names (dungeon.lua): the bot picks the
// menu row "<name>: <level>".
const SPECIAL = [['strt', 1], ['loca', 1.5], ['goal', 2], ['fila', 1.5], ['filb', 1.5], ['oracle', 1], ['minetn', 1.5], ['minend', 2], ['soko1', 1], ['soko2', 1], ['soko3', 1], ['soko4', 0.8],
    ['bigrm', 2], ['rogue', 1.5], ['medusa', 2], ['castle', 1.5], ['valley', 1.5], ['juiblex', 1], ['orcus', 1], ['asmodeus', 1], ['baalz', 1], ['wizard1', 1.5], ['wizard2', 1], ['wizard3', 1],
    ['fakewiz1', 1], ['fakewiz2', 1], ['sanctum', 1], ['tower1', 1.5], ['tower2', 1], ['tower3', 1], ['knox', 1.5], ['earth', 1], ['air', 1], ['fire', 1], ['water', 1], ['astral', 1]];
// Object and monster names read from objects.h and monsters.h (unique and
// special monsters left out): generators/data/rc-option-data.json.
const DATA = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'rc-option-data.json'), 'utf8'));
const ITEM_HOWS = {
    WAND: [['mon', 4], ['rand', 2], ['self', 2], ['down', 1.5], ['up', 0.8], ['engrave', 2], ['break', 1]],
    SCROLL: [['plain', 5], ['confused', 3], ['blind', 0.8], ['halluc', 0.8]],
    POTION: [['quaff', 5], ['throw', 2], ['dip', 2], ['halluc', 1], ['kick', 0.5]],
    RING: [['wear', 1]], AMULET: [['wear', 1]],
    TOOL: [['mon', 4], ['self', 1.5], ['down', 1], ['rub', 0.5], ['invoke', 0.5], ['drop', 0.5]], CONTAINER: [['mon', 2], ['drop', 1]], WEPTOOL: [['mon', 2], ['down', 1]],
    SPELL: [['cast', 1]], FOOD: [['eat', 3], ['interrupt', 1]],
};
const CLASS_W = [['WAND', 3], ['SCROLL', 3], ['POTION', 3], ['RING', 1.5], ['AMULET', 0.8], ['TOOL', 3], ['CONTAINER', 0.6], ['WEPTOOL', 0.4], ['SPELL', 2.5], ['FOOD', 1.5], ['CORPSE', 2.5]];
const BEAST_HOW = [['fight', 4], ['letHit', 3], ['zap', 2], ['throw', 1.5], ['chat', 1], ['tame', 1], ['peaceful', 1], ['scroll', 1], ['apply', 1.5]];
const FAMILIES = (arg('--families', '') || ALL_FAMILIES.join(',')).split(',');
const OMIT_PROBE_KINDS = omitProbeKindsArg(args);
// The pools the current game's mixall probes draw from: all of them, or the
// subset game() keeps under --omit-probe-kinds; mixed says whether it drew one.
let mixKinds = MIX_POOLS;
let mixed = false;
const pickMixKind = () => { mixed = true; return pick(mixKinds); };
// --weights fam:w,fam:w (default equal): families assigned by weight in turn.
const WEIGHTS = Object.fromEntries((arg('--weights', '') || '').split(',').filter(Boolean).map((x) => { const [f, w] = x.split(':'); return [f, Number(w)]; }));
const ARMOR = ['blessed +3 elven mithril-coat', 'blessed +2 dwarvish mithril-coat', 'blessed +3 crystal plate mail', 'blessed +2 plate mail', 'blessed +3 studded leather armor'];

// Options set in play (options.c doset(), allopt[] set_in_game rows):
// [name, values or null for a boolean toggle, weight].
const LIVE_OPTS = [
    ['number_pad', ['1', '2', '0', '1'], 3], ['menustyle', ['traditional', 'combination', 'partial', 'full'], 3], ['msg_window', ['single', 'combination', 'full', 'reversed'], 3],
    ['runmode', ['teleport', 'run', 'walk', 'crawl'], 1.5], ['pickup_types', ['$', '$?!', 'all'], 1.5], ['pickup_burden', ['unencumbered', 'burdened', 'stressed', 'strained', 'overtaxed', 'overloaded'], 1],
    ['pile_limit', ['0', '1', '3', '10'], 1], ['statuslines', ['2', '3'], 2], ['fruit', ['mango', 'kumquat', 'slime mold', 'banana', 'apricot pie'], 1.5],
    ['menu_headings', ['bold', 'inverse', 'underline', 'none'], 1], ['sortloot', ['none', 'loot', 'full'], 1], ['whatis_coord', ['none', 'compass', 'map', 'screen'], 1.5],
    ['paranoid_confirmation', ['pray', 'attack', 'Confirm', 'quit', 'wand-break', 'eat', 'swim', 'trap'], 2], ['autounlock', ['untrap', 'apply-key', 'kick', 'force', 'none'], 1],
    ['symset', ['DECgraphics', 'plain', 'curses', 'IBMGraphics', 'Enhanced', 'default'], 2], ['disclose', ['+i', '-a'], 0.5], ['scores', ['10 top/2 around/own', '3 top'], 0.6],
    ['boulder', ['0', '`', '8'], 1], ['menuinvertmode', ['0', '1', '2'], 0.6], ['packorder', ['")[%?+!=/(*`0_', '$?!/="+%(*[)'], 0.8], ['suppress_alert', ['3.4.3', '3.6.0'], 0.4],
    ['statushilites', ['0', '5', '10'], 1], ['msghistory', ['5', '20'], 0.6], ['perminv_mode', ['all', 'full', 'in-use', 'none'], 1], ['sortdiscoveries', ['o', 's', 'c', 'a'], 0.8],
    ['whatis_filter', ['none', 'view', 'area'], 0.8], ['mention_moves', null, 0.5],
    // booleans
    ['color', null, 1.5], ['DECgraphics', null, 0.5], ['lit_corridor', null, 1], ['dark_room', null, 1], ['hilite_pet', null, 1], ['hilite_pile', null, 1], ['showexp', null, 1], ['time', null, 1],
    ['showscore', null, 0.8], ['hitpointbar', null, 1], ['mention_walls', null, 1.2], ['mention_decor', null, 1], ['accessiblemsg', null, 1.5], ['autodescribe', null, 1.2], ['verbose', null, 1.2],
    ['autopickup', null, 1.2], ['autoopen', null, 0.8], ['autodig', null, 0.6], ['autoquiver', null, 0.6], ['pushweapon', null, 0.6], ['safe_pet', null, 0.6], ['safe_wait', null, 0.6],
    ['confirm', null, 0.6], ['sortpack', null, 0.6], ['implicit_uncursed', null, 0.6], ['lootabc', null, 0.8], ['menu_objsyms', null, 0.8], ['menu_overlay', null, 1], ['menucolors', null, 0.8],
    ['perm_invent', null, 1.5], ['rest_on_space', null, 0.6], ['showrace', null, 0.6], ['silent', null, 0.5], ['sparkle', null, 0.6], ['standout', null, 0.6], ['use_inverse', null, 0.6],
    ['fixinv', null, 0.6], ['force_invmenu', null, 0.8], ['goldX', null, 0.6], ['herecmd_menu', null, 0.6], ['help', null, 0.4], ['cmdassist', null, 0.4], ['quick_farsight', null, 0.6],
    ['showdamage', null, 1], ['tombstone', null, 0.4], ['travel', null, 0.4], ['whatis_menu', null, 0.6], ['whatis_moveskip', null, 0.6], ['pickup_thrown', null, 0.6], ['status_updates', null, 0.5],
    ['timed_delay', null, 0.4], ['null', null, 0.3], ['extmenu', null, 0.6], ['tips', null, 0.4], ['wizweight', null, 0.6], ['splash_screen', null, 0.3], ['checkpoint', null, 0.3],
];
const OPT_AFTER = ['i', ':', '\x10', 'D', ',', '\x18', 'I', '\x0f', '\\'];

const TERRAIN_CMDS = ['known map without monsters, objects, and traps', 'known map without monsters and objects', 'known map without monsters', 'legend', 'traps'];
const NAME_ROWS = ['a monster', 'particular object', 'type of an object in inventory', 'type of an object upon the floor', 'type of an object on discoveries', 'annotation', 'the fruit'];
const ABILITY_FORMS = ['vampire lord', 'werewolf', 'mind flayer', 'dust vortex', 'tengu', 'water nymph', 'umber hulk', 'iron piercer', 'gremlin', 'master mind flayer', 'shrieker',
    'red dragon', 'purple worm', 'gelatinous cube', 'pyrolisk', 'cobra', 'succubus', 'incubus', 'unicorn', 'giant mimic', 'xorn', 'fog cloud', 'winter wolf', 'lichen', 'quantum mechanic',
    'vampire', 'wererat', 'black pudding', 'gray ooze', 'floating eye', 'hell hound', 'yellow light', 'ettin', 'titan', 'jabberwock'];
const EXT_KINDS = [['terrain', 2], ['overview', 1.5], ['annotate', 1], ['adjust', 2], ['name', 3], ['turn', 1.5], ['invoke', 2], ['rub', 2], ['force', 2], ['tip', 2], ['wipe', 1.5],
    ['sit', 3], ['pray', 2.5], ['infocmd', 2.5], ['chat', 2], ['monster', 3]];
const STATES = [['engulfed', 4], ['held', 3], ['beartrap', 1], ['web', 2], ['pit', 2.5], ['blind', 2.5], ['halluc', 2], ['lev', 3], ['confused', 2], ['punished', 2], ['buried', 1.5],
    ['underwater', 2], ['slimed', 0.8], ['stoning', 0.8], ['fumbling', 1.5], ['invisible', 1], ['stuckpoly', 1.5]];
const ACTS = [['move', 3], ['walls', 1], ['run', 1], ['travel', 1.5], ['drop', 2.5], ['dropmulti', 1], ['pickup', 2.5], ['throw', 2], ['fire', 1], ['eat', 2], ['quaff', 1.5], ['read', 2.5],
    ['zap', 2.5], ['apply', 2.5], ['wear', 1.5], ['puton', 1], ['wield', 1], ['engrave', 1.5], ['search', 1], ['look', 1.5], ['farlook', 1.5], ['whatis', 1], ['kick', 1.5], ['open', 1],
    ['close', 0.5], ['fight', 1.5], ['chat', 1], ['pray', 1.5], ['monster', 1], ['sit', 1.5], ['down', 1.5], ['up', 0.8], ['tele', 1], ['cast', 1], ['dip', 1], ['inv', 0.8], ['loot', 1],
    ['jump', 0.6], ['swap', 1], ['force', 0.6], ['untrap', 0.8], ['ride', 0.6], ['Fall', 0.6]];
const POLY_FORMS = ['grid bug', 'xorn', 'earth elemental', 'fog cloud', 'dust vortex', 'energy vortex', 'giant eel', 'shark', 'jellyfish', 'piranha', 'rock piercer', 'iron piercer', 'trapper',
    'lurker above', 'giant mimic', 'purple worm', 'gelatinous cube', 'black pudding', 'brown pudding', 'lichen', 'violet fungus', 'chickatrice', 'vampire lord', 'wolf', 'umber hulk',
    'rock mole', 'dwarf', 'titan', 'storm giant', 'hill giant', 'ettin', 'minotaur', 'master mind flayer', 'succubus', 'water nymph', 'gray unicorn', 'iron golem', 'paper golem', 'straw golem',
    'ghoul', 'wraith', 'long worm', 'baby long worm', 'kraken', 'electric eel', 'tengu', 'quasit', 'homunculus', 'leprechaun', 'floating eye', 'yellow light', 'black light', 'gas spore',
    'flaming sphere', 'freezing sphere', 'quantum mechanic', 'disenchanter', 'rust monster', 'nurse', 'giant spider', 'cave spider', 'centipede', 'red mold', 'shrieker', 'gnome king',
    'hobbit', 'baby crocodile', 'crocodile', 'salamander', 'stalker', 'air elemental', 'fire elemental', 'water elemental', 'clay golem', 'wood golem', 'skeleton', 'zruty', 'Olog-hai',
    'mastodon', 'raven', 'vampire bat', 'giant bat', 'killer bee', 'queen bee', 'xan', 'owlbear', 'baby gray dragon', 'silver dragon', 'black dragon', 'yellow dragon'];
const FLOOR_WHAT = ['pool', 'moat', 'lava', 'water', 'trap door', 'hole', 'pit', 'spiked pit', 'altar', 'sink', 'fountain', 'ice', 'level teleporter', 'teleportation trap', 'web', 'bear trap',
    'land mine', 'squeaky board', 'grave', 'throne'];
const FLOOR_HOW = [['dropOn', 3], ['levDrop', 3], ['throwInto', 2], ['kickInto', 1.5], ['boulderPush', 2], ['digDown', 2], ['freeze', 1.5], ['zapDown', 2], ['explode', 1.5], ['polyDrop', 2]];
const TRAP_LIST = ['bear trap', 'web', 'rust trap', 'pit', 'spiked pit', 'squeaky board', 'magic trap', 'anti-magic field', 'sleeping gas trap', 'fire trap', 'statue trap',
    'rolling boulder trap', 'teleportation trap', 'level teleporter', 'polymorph trap', 'trap door', 'hole', 'land mine', 'dart trap', 'arrow trap', 'falling rock trap'];
const TRAP_HOW = [['step', 2], ['lev', 2], ['fly', 2.5], ['ride', 3], ['blind', 1.5], ['monster', 2], ['pet', 2], ['telemon', 2], ['untrap', 1.5], ['jump', 1]];
const MON_HOW = [['crowd', 3], ['spit', 2], ['mimic', 1.5], ['follow', 2.5], ['thief', 1.5], ['breath', 1.5], ['gaze', 1], ['summon', 1.5], ['wands', 1], ['hider', 2]];
const WIZ = [['wizwhere', 1], ['wizdetect', 1], ['wizidentify', 1], ['wizmap', 1], ['wizsmell', 1], ['wizrumorcheck', 0.5], ['lightsources', 1], ['timeout', 1.5], ['stats', 1],
    ['vision', 1], ['wizborn', 1], ['migratemons', 1.5], ['wizbury', 1.5], ['wizfliplevel', 2], ['wizseenv', 1], ['wizcustom', 0.7], ['wizmakemap', 2], ['wizkill', 1.5], ['wiztelekinesis', 1],
    ['wizcast', 1], ['wizdispmacros', 0.5], ['wizloadlua', 0.3], ['wizloaddes', 0.3], ['wizintrinsic', 1], ['wizgenesis', 1]];
// Menu and prompt probes: commands that open object menus, with menu keys.
const MENU_KEYS = ['.', ',', '-', '\\', '~', '@', '^', '|', '>', '<', ':'];
const MENU_WISHES = ['blessed +2 elven cloak', '3 potions of healing', '2 scrolls of identify', 'ruby ring', 'oak wand', 'crystal ball', 'magic marker', 'leash', 'blindfold',
    'lizard corpse', '7 darts', 'bag of holding', 'spellbook of force bolt', 'amulet of ESP', 'luckstone', 'tin opener', '3 food rations', 'dwarvish iron helm', 'pair of speed boots',
    'unicorn horn', 'wand of digging', 'expensive camera', 'towel', '2 apples', 'credit card', 'skeleton key', '20 rocks', 'ring of levitation', 'ring of see invisible'];
const HELP_KEYS = [
    [['?'], 4], [['&'], 2], [['/'], 3], [[';'], 2], [['^'], 1], [['#', ...'help', '\n'], 1.5], [['#', ...'whatdoes', '\n'], 1], [['#', ...'history', '\n'], 0.6],
    [['#', ...'version', '\n'], 0.4], [['V'], 0.6], [['#', ...'glance', '\n'], 0.6], [['#', ...'terrain', '\n'], 1], [['#', ...'lookhere', '\n'], 0.4], [[':'], 1],
];

function probesFor(family, n, segIdx) {
    const out = [];
    const acts = (lo, hi) => Array.from({ length: rng.range(lo, hi) }, () => weighted(ACTS));
    for (let i = 0; i < n; i++) {
        switch (family) {
        case 'optlive': {
            if (chance(0.3)) { const [name, vals] = pick(BAD_OPTS); out.push({ k: 'opt', name, value: pick(vals), full: true, then: sample(OPT_AFTER, rng.range(0, 2)) }); break; }
            const [name, vals] = weighted(LIVE_OPTS.map((o) => [o, o[2]]));
            out.push({ k: 'opt', name, value: vals ? pick(vals) : null, full: chance(0.65), then: sample(OPT_AFTER, rng.range(1, 3)) });
            break;
        }
        case 'dropgap': out.push({ k: 'floor', what: pick(FLOOR_WHAT), how: weighted([['shipHole', 4], ['throwHole', 2], ['kickHole', 2], ['digHole', 2], ['boulderPool', 3], ['engulfWish', 3], ['levDrop', 2], ['polyDrop', 1.5]]) }); break;
        case 'mixall': out.push(...probesFor(pickMixKind(), 1, segIdx)); break;
        case 'extcmd': {
            const k = weighted(EXT_KINDS);
            const p = { k };
            if (k === 'terrain') p.item = pick(TERRAIN_CMDS);
            if (k === 'overview') p.annotate = chance(0.5);
            if (k === 'adjust') p.split = chance(0.6);
            if (k === 'name') p.row = pick(NAME_ROWS);
            if (k === 'monster') p.form = pick(ABILITY_FORMS);
            out.push(p);
            break;
        }
        case 'herostate': out.push({ k: 'state', state: weighted(STATES), acts: acts(3, 6) }); break;
        case 'polyodd': out.push({ k: 'polyform', form: pick(POLY_FORMS), acts: acts(4, 7) }); break;
        case 'terrainx': out.push({ k: 'floor', what: pick(FLOOR_WHAT), how: weighted(FLOOR_HOW) }); break;
        case 'trapsx': out.push({ k: 'trap', trap: pick(TRAP_LIST), how: weighted(TRAP_HOW) }); break;
        case 'monsoddity': out.push({ k: 'mons', how: weighted(MON_HOW) }); break;
        case 'itemsweep': {
            const cls = weighted(CLASS_W);
            const buc = weighted([['', 4], ['blessed ', 2], ['cursed ', 2], ['uncursed ', 0.5]]);
            if (cls === 'CORPSE') { out.push({ k: 'item', cls: 'FOOD', name: `${pick(DATA.MONS)} corpse`, buc, how: weighted(ITEM_HOWS.FOOD) }); break; }
            const name = pick(DATA[cls].filter((n) => !/^(wishing|corpse|mail|blank paper|genocide)$/u.test(n)));
            out.push({ k: 'item', cls, name, buc, how: weighted(ITEM_HOWS[cls]) });
            break;
        }
        case 'bestiary': out.push({ k: 'beast', mon: pick(DATA.MONS), how: weighted(BEAST_HOW) }); break;
        case 'levels': out.push({ k: 'level', name: weighted(SPECIAL), acts: Array.from({ length: rng.range(2, 5) }, () => weighted(ACTS)) }); break;
        case 'wizcmds': {
            const cmd = weighted(WIZ);
            out.push({ k: 'wiz', cmd });
            break;
        }
        case 'helpview': {
            const ks = weighted(HELP_KEYS);
            const p = { k: 'help', keys: ks, getpos: [pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '<', '>', '_', '@', 'z', 'Z'])] };
            // The help menu: one of its rows (pager.c dohelp()).
            if (ks[0] === '?' || ks.includes('l')) p.mans = [{ re: /Select one item|help|Help/u, item: new RegExp(pick(['long description', 'command summary', 'list of game options', 'symbols', 'extended commands', 'keyboard', 'history', 'license', 'mailing', 'support', 'version', 'tips', 'Guidebook', 'options', 'wizard', 'debug', 'using the', 'Introduction', 'What']), 'iu') }];
            if (ks[0] === '&' || ks.includes('a')) p.ans = [{ re: /What command\?/u, keys: [pick(['a', 'b', 'Z', '#', 'q', '\x04', '\x14', 'F', 'm', 'g', '_', '<', 'E'])] }];
            if (ks[0] === '/') p.ans = [{ re: /Specify|What do you|look at/u, keys: [pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '/', ';', 'y', 'n', '<', '>', '^', '_', '{', '@', 'q'])] }];
            if (ks[0] === '^') p.ans = [{ re: /direction|Trap|where/u, keys: [pick(['h', 'j', 'k', 'l', '.'])] }];
            out.push(p);
            break;
        }
        case 'menusx': {
            const kind = weighted([['D', 3], ['A', 1.5], ['pickup', 3], ['loot', 2], ['I', 1.5], ['multi', 1.5], ['count', 1.5], ['adjust', 1], ['getpos', 2.5], ['hist', 2], ['enhance', 0.8], ['spells', 0.8], ['discover', 1]]);
            const mk = () => pick(MENU_KEYS);
            switch (kind) {
            case 'D': out.push({ k: 'menu', keys: ['D'], mans: [{ re: /Drop what type|What would you like to drop/u, send: [mk(), mk(), '\n'] }, { re: /What would you like to drop/u, send: [mk(), '\n'] }] }); break;
            case 'A': out.push({ k: 'menu', keys: ['A'], mans: [{ re: /What do you want to take off|Take off what/u, send: [mk(), '\n'] }] }); break;
            case 'pickup': out.push({ k: 'raw', keys: [','], mans: [{ re: /Pick up what/u, send: [mk(), mk(), mk(), '\n'] }] }); break;
            case 'loot': out.push({ k: 'raw', keys: ['#', ...'loot', '\n'], ans: [{ re: /loot it\?/u, keys: ['y'] }], mans: [{ re: /Do what with|What would you like to do/u, item: /take something out|put something in|both/u }, { re: /Take out what|Put in what/u, send: [mk(), mk(), '\n'] }] }); break;
            case 'I': out.push({ k: 'raw', keys: ['I'], mans: [{ re: /What type of object|Inventory/u, send: [mk(), '\n'] }] }); break;
            case 'multi': out.push({ k: 'raw', keys: [pick(['P', 'R', 'W', 'T', 'w', 'q', 'r', 'z', 'a', 'E', 'e'])], ans: [{ re: /What do you want to .*\[/u, keys: ['?'] }], mans: [{ re: /./u, send: [mk(), '\n'] }] }); break;
            case 'count': out.push({ k: 'raw', keys: [',',], mans: [{ re: /Pick up what/u, send: '@count' }] }); break;
            case 'adjust': out.push({ k: 'raw', keys: ['#', ...'adjust', '\n'], ans: [{ re: /What do you want to adjust\?/u, keys: ['?'] }], mans: [{ re: /./u, send: [mk(), '\n'] }] }); break;
            case 'getpos': out.push({ k: 'raw', keys: [pick([';', '_', '\x14'])], getpos: Array.from({ length: rng.range(2, 6) }, () => pick(['m', 'M', 'o', 'O', 'd', 'D', 'x', 'X', 'a', 'A', 't', 'T', '<', '>', '_', '@', '^', 'z', 'Z', '#', 'H', 'J', 'K', 'L'])) }); break;
            case 'hist': out.push({ k: 'raw', keys: Array.from({ length: rng.range(1, 4) }, () => '\x10') }); break;
            case 'enhance': out.push({ k: 'raw', keys: ['#', ...'enhance', '\n'] }); break;
            case 'spells': out.push({ k: 'raw', keys: ['+'], mans: [{ re: /spell/iu, send: [pick(['a', '+', '?', '\x1b'])] }] }); break;
            case 'discover': out.push({ k: 'raw', keys: [pick(['\\', '`'])], mans: [{ re: /./u, send: [pick(['a', '*', '\x1b', '\n'])] }] }); break;
            default: break;
            }
            break;
        }
        default: break;
        }
    }
    return out;
}

function segOpts(family, segIdx, nSegs, ctx) {
    const o = { levelchange: segIdx === 0 && chance(0.8) ? rng.range(6, 18) : null, armor: segIdx === 0 && chance(0.6) ? pick(ARMOR) : null };
    if (segIdx > 0) { o.afterRestore = true; o.hist = rng.range(1, 2); }
    // A level to play on: mostly shallow (faster levels, fewer deaths).
    if (segIdx === 0 && chance(0.5)) o.dest = weighted([[rng.range(2, 12), 6], ['minetn', 1], ['oracle', 0.6], ['bigrm', 0.4], ['soko4', 0.3], ['medusa', 0.2], ['castle', 0.2], ['valley', 0.2]]);
    o.before = segIdx === 0 ? rng.range(0, 15) : 0;
    o.between = [0, 6];
    const dense = segIdx === 0 ? 1 : 0.5;
    const N = (lo, hi) => Math.max(1, Math.round(rng.range(lo, hi) * dense));
    switch (family) {
    case 'optlive': o.probes = probesFor(family, N(8, 14), segIdx); o.between = [4, 15]; break;
    case 'extcmd': o.probes = probesFor(family, N(10, 16), segIdx); break;
    case 'herostate': o.probes = probesFor(family, N(5, 8), segIdx); break;
    case 'polyodd': o.probes = probesFor(family, N(4, 6), segIdx); break;
    case 'terrainx': o.probes = probesFor(family, N(8, 12), segIdx); break;
    case 'trapsx': o.probes = probesFor(family, N(8, 12), segIdx); break;
    case 'monsoddity': o.probes = probesFor(family, N(6, 10), segIdx); o.between = [3, 12]; break;
    case 'wizcmds': o.probes = probesFor(family, N(10, 16), segIdx); break;
    case 'helpview': o.probes = probesFor(family, N(10, 16), segIdx); break;
    case 'itemsweep': o.probes = probesFor(family, N(14, 22), segIdx); o.between = [0, 3]; break;
    case 'bestiary': o.probes = probesFor(family, N(10, 16), segIdx); o.between = [0, 3]; break;
    case 'dropgap': o.probes = probesFor(family, N(8, 12), segIdx); break;
    case 'mixall': o.probes = probesFor(family, N(16, 26), segIdx); o.between = [0, 3]; break;
    case 'rcerrors': o.probes = probesFor('mixall', N(8, 14), segIdx); o.between = [0, 3]; break;
    case 'rcopts': o.probes = probesFor('mixall', N(10, 16), segIdx); o.between = [0, 4]; break;
    case 'levels': o.probes = probesFor(family, N(5, 8), segIdx); o.between = [3, 12]; o.levelchange = rng.range(14, 24); o.armor = pick(ARMOR); o.dest = null; break;
    case 'menusx': o.probes = probesFor(family, N(10, 16), segIdx); { const w = sample(MENU_WISHES, rng.range(4, 9)); o.probes.unshift(...w.map((x) => ({ k: 'raw', keys: ['\x17'], ans: [{ re: /For what do you wish/u, keys: [...x, '\n'] }] }))); } break;
    case 'saveodd': {
        // State at save time: a hero state, a form, a trap or a floor.
        const kind = segIdx === 0 ? weighted([['state', 5], ['polyform', 2.5], ['trap', 1.5], ['floor', 1]]) : weighted([['state', 2], ['polyform', 1], ['none', 2]]);
        if (kind === 'state') o.probes = [{ k: 'state', state: weighted(STATES), acts: segIdx === 0 ? Array.from({ length: rng.range(0, 2) }, () => weighted(ACTS)) : Array.from({ length: rng.range(2, 5) }, () => weighted(ACTS)) }];
        if (kind === 'state' && chance(0.6)) o.probes.push({ k: 'state', state: weighted(STATES), acts: [] });
        else if (kind === 'polyform') o.probes = [{ k: 'polyform', form: pick(POLY_FORMS), acts: Array.from({ length: rng.range(1, 3) }, () => weighted(ACTS)) }];
        else if (kind === 'trap') o.probes = [{ k: 'trap', trap: pick(TRAP_LIST), how: weighted(TRAP_HOW) }];
        else if (kind === 'floor') o.probes = [{ k: 'floor', what: pick(FLOOR_WHAT), how: weighted(FLOOR_HOW) }];
        else o.probes = [];
        // Restored: a few actions in whatever state was saved.
        if (segIdx > 0) o.probes.unshift({ k: 'state', state: 'none', acts: Array.from({ length: rng.range(3, 6) }, () => weighted(ACTS)) });
        o.saveAfter = segIdx < nSegs - 1;
        o.between = [0, 3];
        break;
    }
    case 'bonesodd': {
        o.dest = ctx.bonesLevel; o.stairs = ctx.stairs; o.levelchange = segIdx === 0 ? rng.range(3, 14) : (chance(0.8) ? rng.range(10, 20) : null);
        if (segIdx === 0) {
            o.role = 'die'; o.armor = null;
            o.deathState = weighted([['poly', 3], ['ride', 2.5], ['engulfed', 2], ['punished', 1.5], ['lit', 1.5], ['pets', 2], ['halluc', 1], ['lev', 1.5], ['trapped', 1.5], ['invisible', 1], ['shop', 1], ['none', 1]]);
            o.death = weighted([['wod', 4], ['monster', 2], ['digest', 1.5], ['cockatrice', 1], ['drown', 1], ['lava', 1]]);
        } else {
            o.role = 'visit';
            o.probes = [{ k: 'state', state: 'none', acts: Array.from({ length: rng.range(3, 6) }, () => weighted([['pickup', 3], ['chat', 2], ['look', 2], ['fight', 3], ['wear', 1], ['read', 1], ['farlook', 1.5], ['Fall', 1], ['loot', 1], ['drop', 1]])) }];
        }
        o.before = 0; o.between = [3, 10];
        break;
    }
    default: break;
    }
    return o;
}

function game(i, family) {
    const id = `${arg('--prefix', 'g')}${String(i).padStart(5, '0')}`;
    mixed = false;
    if (OMIT_PROBE_KINDS != null) mixKinds = omitKinds(rng, MIX_POOLS, OMIT_PROBE_KINDS);
    const character = nextCharacter();
    const botSeed = newSeed();
    let tokens; let lines = []; let rcKind = 'plain';
    if (chance(0.3)) { const o = optionLines(); tokens = o.tokens; lines = o.lines; rcKind = 'options'; } else tokens = plainTokens();
    if (chance(0.25)) { newOptions(tokens, lines); rcKind += '+new'; }
    if (chance(family === 'menusx' || family === 'helpview' ? 0.6 : 0.45)) { a11yOptions(tokens, family === 'menusx'); rcKind += '+a11y'; }
    // accessiblemsg (pline.c's location prefixes) in half the games: the
    // prefix logic is per message, so every new message site tests it.
    if (chance(0.5) && !tokens.includes('accessiblemsg')) { tokens.push('accessiblemsg'); if (chance(0.6)) tokens.push(`whatis_coord:${pick(['compass', 'map', 'screen', 'none'])}`); rcKind += '+amsg'; }
    { const seen = new Set(); const kept = []; for (let j = tokens.length - 1; j >= 0; j--) { const nm = tokens[j].replace(/^!/u, '').replace(/:.*$/u, ''); if (!seen.has(nm)) { seen.add(nm); kept.unshift(tokens[j]); } } tokens = kept; }
    // Only menusx plays with the number pad from the start (optlive turns
    // it on in play); the others' cursor and travel keys are the vi keys.
    if (family !== 'menusx') tokens = tokens.filter((t) => !/^number_pad/u.test(t));
    tokens = tokens.filter((t) => t !== '!travel' && !(family === 'bonesodd' && t === '!bones'));
    tokens = tokens.map((t) => (/^runmode:(?:walk|crawl)$/u.test(t) && chance(0.7) ? `runmode:${pick(['run', 'teleport'])}` : t));
    if (!tokens.some((t) => /tutorial/u.test(t))) tokens.unshift('!tutorial');
    tokens.unshift('playmode:debug');
    const ctx = {};
    if (family === 'bonesodd') {
        ctx.bonesLevel = weighted([[5, 4], ['minetn', 2], ['oracle', 2], ['valley', 1], [rng.range(6, 9), 2]]);
        ctx.stairs = chance(0.6) ? '<' : '>';
    }
    // rcerrors: one to three lines C reports when it reads the file.
    if (family === 'rcerrors') { for (const l of sample(RC_ERRORS, rng.range(1, 2))) lines.splice(rng.int(lines.length + 1), 0, l); rcKind += '+errors'; }
    if (family === 'rcopts') {
        const named = new Set([...tokens, ...lines].flatMap((t) => [...String(t).matchAll(/(?:^|[=,])!?([a-z_]+)/gu)].map((m) => m[1])));
        for (const l of sample(RC_VALID, rng.range(4, 9))) {
            const nm = (l.match(/^OPTIONS=!?([a-z_]+)/u) || [])[1];
            if (nm && named.has(nm)) continue;
            if (nm) named.add(nm);
            lines.push(l);
        }
        rcKind += '+valid';
    }
    const rcFor = (c) => `${[charLine(c), `OPTIONS=${tokens.join(',')}`, ...lines].join('\n')}\n`;
    const rc = rcFor(character);
    const date = anyDate();
    const base = { style: 'explore', mode: family };
    const segments = [];
    const short = { optlive: [900, 1600], extcmd: [1000, 1700], herostate: [900, 1600], polyodd: [900, 1600], terrainx: [900, 1600], trapsx: [900, 1600], monsoddity: [900, 1600],
        wizcmds: [700, 1300], helpview: [700, 1300], menusx: [900, 1600], itemsweep: [1100, 1800], bestiary: [1000, 1700], levels: [900, 1600], dropgap: [900, 1600], mixall: [1400, 2200], rcerrors: [800, 1500], rcopts: [1000, 1700] }[family] || [900, 1500];
    if (family === 'saveodd') {
        const n = weighted([[2, 5], [3, 3]]);
        let dt = date.dt;
        for (let s = 0; s < n; s++) {
            let segRc = rc;
            if (s > 0 && chance(0.4)) { const extra = []; restoreChange(extra, rc); segRc = `${rc}${extra.join('\n')}${extra.length ? '\n' : ''}`; }
            segments.push({ seed: newSeed(), datetime: dt, keys: s === n - 1 ? rng.range(300, 700) : rng.range(250, 600), end: s === n - 1 ? 'stop' : 'save', nethackrc: segRc, ...base, modeOpts: segOpts(family, s, n, ctx) });
            dt = laterDatetime(dt);
        }
    } else if (family === 'bonesodd') {
        const n = 2;
        let dt = date.dt;
        for (let s = 0; s < n; s++) {
            const c = s === 0 ? character : { ...nextCharacter(), name: chance(0.35) ? character.name : pick(NAMES) };
            segments.push({ seed: newSeed(), datetime: dt, keys: s === 0 ? rng.range(500, 900) : rng.range(500, 1000), end: 'stop', nethackrc: rcFor(c), ...base, modeOpts: segOpts(family, s, n, ctx), character: c });
            dt = laterDatetime(dt);
        }
    } else {
        const total = rng.range(short[0], short[1]);
        if (chance(0.12)) {
            const k0 = Math.round(total * (0.4 + 0.3 * rng.next()));
            segments.push({ seed: newSeed(), datetime: date.dt, keys: k0, end: 'save', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 2, ctx) });
            segments.push({ seed: newSeed(), datetime: laterDatetime(date.dt), keys: total - k0, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 1, 2, ctx) });
        } else segments.push({ seed: newSeed(), datetime: date.dt, keys: total, end: 'stop', nethackrc: rc, ...base, modeOpts: segOpts(family, 0, 1, ctx) });
    }
    const m0 = segments[0].modeOpts;
    const kinds = family === 'bonesodd' ? [m0.deathState, m0.death] : (m0.probes || []).map((p) => p.name || p.state || p.form || p.how || p.cmd || p.k);
    const variant = `${family}-${[...new Set(kinds)].slice(0, 3).join('+')}`.replace(/\s+/gu, '_');
    return { id, family, variant, bot: true, continueOnDeath: family !== 'bonesodd', twoSeg: segments.length > 1, rcSource: rcKind, sources: OMIT_PROBE_KINDS != null && mixed ? [variant, `kinds:${mixKinds.join('+')}`] : [variant], dateKind: date.kind, character, botSeed, segments };
}

// Options a restored segment's rc changes (batch 8's restoreChange()).
function restoreChange(lines, rc) {
    const named = new Set([...rc.matchAll(/[=,]!?([a-z_]+)/gu)].map((m) => m[1]));
    const t = [];
    const push0 = t.push.bind(t);
    t.push = (...xs) => { for (const x of xs) if (!named.has(x.replace(/^!/u, '').replace(/:.*$/u, ''))) push0(x); return t.length; };
    for (const [o, p] of [['time', 0.3], ['showexp', 0.3], ['!verbose', 0.15], ['hilite_pet', 0.2], ['lit_corridor', 0.2], ['!color', 0.15], ['color', 0.15], ['symset:DECgraphics', 0.25],
        ['statuslines:3', 0.2], ['hitpointbar', 0.2], ['showscore', 0.15], ['!autopickup', 0.2], ['mention_walls', 0.1], ['accessiblemsg', 0.15], ['perm_invent', 0.1]]) if (chance(p)) t.push(o);
    if (chance(0.35)) t.push(`msg_window:${pick(['single', 'combination', 'full', 'reversed'])}`);
    if (chance(0.2)) t.push(`menustyle:${pick(['traditional', 'combination', 'full', 'partial'])}`);
    if (t.length) lines.unshift(`OPTIONS=${t.join(',')}`);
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
