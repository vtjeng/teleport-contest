// A ported function must not drop a C impossible() or panic() without a
// trace: it ports the call, or marks it with note_unported('pline.c
// impossible') or note_unported('end.c panic'), or, for a panic() in a
// synchronous function, throws with a "panic" entry in
// scripts/throw-site-list.json. scripts/c-diagnostic-markers.mjs explains how
// the calls and the markers are counted.
//
// The exceptions below are pinned by count, each and in total, in both
// directions. Lower a count when you port or mark a call; a new deficit
// needs the port, a marker, or a new entry here with its reason.

import assert from 'node:assert/strict';
import test from 'node:test';

import { tokenizePreprocessed } from './c-message-coverage.mjs';
import {
    cDiagnosticSites,
    diagnosticDeficits,
    jsFunctionMarkers,
    scanDeficits,
} from './c-diagnostic-markers.mjs';
import { assertExceptionCount } from './exception-count.mjs';
import { requireCompiler } from './recorder-headers.mjs';

// The port reads dungeon.lua through the generated DUNGEON_DATA
// (scripts/generate-dungeon-data.mjs), not as a Lua table, so C's checks of
// the table's Lua types have no counterpart.
const DUNGEON_LUA = 'a type check of the dungeon.lua table, which the port reads as generated DUNGEON_DATA';
// The C test cannot succeed in C either.
const DEAD_IN_C = 'its condition cannot hold, in C as in the port';
// C checks a fixed-size buffer, an allocation, or a host file read that the
// port does not have.
const NO_C_RESOURCE = 'checks a C buffer, allocation or file read the port does not have';
// The port saves and restores live object graphs, without C's counting and
// writing passes, chained reads or deferred frees.
const SAVE_GRAPH = 'checks a step of C\'s save or restore stream that the port\'s object-graph save has no counterpart for';
// f08b2abe is a work-in-progress build (patchlevel.h:35 NH_DEVEL_STATUS
// NH_STATUS_WIP), so config.h:636-638 defines EXTRA_SANITY_CHECKS. Its
// rm.h:519-531 remove_monster() and place_worm_seg() report "no monster to
// remove" and "place_worm_seg over mon" when svl.level.monsters[][]
// disagrees with the caller, which only a bug causes. On 2026-11-29 no
// recording under recordings/ or sessions/, nor any of the 75,658 unpacked
// .session.json files under the lead checkout's .cache/ (synthetic batches;
// packed archives not searched), showed either report.
const MONSTER_INDEX = 'the work-in-progress build\'s rm.h remove_monster()/place_worm_seg() report of a monster index that disagrees with its caller; no recording shows one';
// Other EXTRA_SANITY_CHECKS reports, of state a correct game keeps
// consistent: wizcmds.c sanity_check() (sanity_check option, debug mode)
// calls worm.c:684-702 and worn.c:436-468.
const WIP_SANITY = 'a work-in-progress build (EXTRA_SANITY_CHECKS) check of state a correct game keeps consistent; no recording shows it';
// mkmaze.c:112-118 and :131-135 and sp_lev.c:4665-4667 report a terrain
// change off the map or with a bad type or lit value. The installed level
// files pass none; only a hand-written file run with #wizloadlua (the rc
// file) could, and the port cannot run the rc file as Lua.
const WIP_TERRAIN = 'a work-in-progress build (EXTRA_SANITY_CHECKS) report of a bad terrain argument, which no installed level file passes';

const EXCEPTIONS = new Map([
    ['src/dungeon.c get_dgn_flags', { count: 2, reason: DUNGEON_LUA }],
    ['src/dungeon.c init_dungeon_levels', { count: 1, reason: DUNGEON_LUA }],
    ['src/dungeon.c init_dungeon_branches', { count: 1, reason: DUNGEON_LUA }],
    // dungeon.c:1062 and :1071 check the table's Lua types; :1086, :1090,
    // :1094 and :1098, new in f08b2abe, check that a name fits the fixed
    // char array it is copied into, which a JS string does not have.
    ['src/dungeon.c init_dungeon_dungeons', { count: 6, reason: `${DUNGEON_LUA}; ${NO_C_RESOURCE}` }],
    // dungeon.c:1218 is the panic1() for a failed nhl_init(), which the
    // port's Lua state setup cannot report.
    ['src/dungeon.c init_dungeons', { count: 3, reason: DUNGEON_LUA }],
    // cmdcount_nht is a typedef of long, so the cast never changes the count.
    ['src/cmd.c get_count', { count: 1, reason: DEAD_IN_C }],
    // youprop.h defines Punished as (uball != 0).
    ['src/insight.c status_enlightenment', { count: 1, reason: DEAD_IN_C }],
    // MAX_BMASK bounds C's fixed bmask[] table (mkmaze.c:1900).
    ['src/mkmaze.c mk_bubble', { count: 1, reason: NO_C_RESOURCE }],
    ['src/nhlua.c l_nhcore_init', { count: 1, reason: NO_C_RESOURCE }],
    // The sandbox's Lua version check, nhlua.c:2311-2320: the recorder builds
    // the in-tree Lua 5.5.1, whose LUA_VERSION_NUM 505
    // (nhlua/lua/src/lua.h:20-24) lies inside NHL_MIN_VERSION_NUM_EXPECTED
    // ..NHL_MAX_VERSION_NUM_EXPECTED, 505..505 (nhlua.c:10-11), so neither
    // panic() arm runs.
    ['src/nhlua.c nhl_init', { count: 2, reason: DEAD_IN_C }],
    ['src/nhlua.c nhl_loadlua', { count: 1, reason: NO_C_RESOURCE }],
    // "NULL lua_newstate" checks an allocation; "steps and perpcall both
    // non-zero" cannot hold, because every caller's nhl_sandbox_info sets
    // steps to 0.
    ['src/nhlua.c nhlL_newstate', { count: 2, reason: `${NO_C_RESOURCE}; ${DEAD_IN_C}` }],
    // js/pager.js reads the generated DATA_BASE_ENTRIES, not the data file.
    ['src/pager.c checkfile', { count: 3, reason: NO_C_RESOURCE }],
    ['src/rect.c init_rect', { count: 1, reason: NO_C_RESOURCE }],
    // f08b2abe sets NH_DEVEL_STATUS to NH_STATUS_WIP and patchlevel.h defines
    // DEBUG, so these development-build checks of C buffers are compiled in:
    // cfgfiles.c:1916-1918 reports a config error longer than buf[BIGBUFSZ],
    // files.c:1112-1116 a save file name that overflowed SAVEF[SAVESIZE].
    ['src/cfgfiles.c vconfig_error_add', { count: 1, reason: NO_C_RESOURCE }],
    ['src/files.c set_savefile_name', { count: 1, reason: NO_C_RESOURCE }],
    // C's msg[BUFSZ] read buffer; the port's save already cuts each message.
    ['src/restore.c restore_msghistory', { count: 1, reason: NO_C_RESOURCE }],
    // tty create_nhwindow() panics rather than return WIN_ERR.
    ['src/rumors.c others_check', { count: 1, reason: NO_C_RESOURCE }],
    // light.c:438 compares C's count pass with its write pass.
    ['src/light.c save_light_sources', { count: 1, reason: SAVE_GRAPH }],
    // One id lookup stands for lookup_id_mapping() and find_oid()/find_mid();
    // its "no id mapping" throw covers the miss.
    ['src/light.c relink_light_sources', { count: 1, reason: SAVE_GRAPH }],
    ['src/mkobj.c dobjsfree', { count: 1, reason: SAVE_GRAPH }],
    ['src/restore.c restobjchn', { count: 1, reason: SAVE_GRAPH }],
    ['src/restore.c restmonchn', { count: 1, reason: SAVE_GRAPH }],
    ['src/save.c savelev', { count: 1, reason: SAVE_GRAPH }],
    // save.c:945-946, new in f08b2abe: outside an idle checkpoint savelev()
    // runs dmonsfree() first (save.c:525-526), which frees every dead monster
    // but a vault guard (mon.c:2509), and grddead() drops a guard's whole
    // inventory before it sets mhp to 0 (vault.c:185-186); during an idle
    // checkpoint savemonchn() skips dead monsters before the test.
    ['src/save.c savemonchn', { count: 1, reason: DEAD_IN_C }],
    // shk.c:1092 is the wizard-mode "untrustworthy null shkp" report, new in
    // f08b2abe; recorder patch 007-phase2-visible-deviations compiles it out
    // with #if 0. js/shk.js shop_keeper() marks the other report, :1066.
    ['src/shk.c shop_keeper', { count: 1,
        reason: 'recorder patch 007 compiles out the debug impossible() (#if 0)' }],
    ['src/botl.c percentage', { count: 1,
        reason: 'js/themerooms.js percentage() is the Lua selection filter, not botl.c percentage()' }],
    ['src/windows.c choose_classes_menu', { count: 2,
        reason: 'the port has only category 1, the one its sole caller (options.c) passes' }],
    ['win/tty/topl.c topl_putsym', { count: 1,
        reason: 'the port writes through state.nhDisplay and keeps no WIN_MESSAGE record to be missing' }],
    ['win/tty/wintty.c tty_putstatusfield', { count: 1,
        reason: 'the port keeps the status window in state._ttyStatus and has no WIN_STATUS record to be missing' }],
    // cmd.c:791-795 and :869-872 are compiled in when NH_DEVEL_STATUS is
    // not NH_STATUS_RELEASED. The first needs more than MAX_EXT_CMD (200,
    // cmd.c:743) commands to list; the recorder's extcmdlist[] has 173. The
    // second needs matchlevel past QBUFSZ - 2 (126), one character per pick,
    // while two command names still share that prefix.
    ['src/cmd.c extcmd_via_menu', { count: 2, reason: DEAD_IN_C }],
    ['src/mkmaze.c set_levltyp', { count: 1, reason: WIP_TERRAIN }],
    ['src/mkmaze.c set_levltyp_lit', { count: 1, reason: WIP_TERRAIN }],
    ['src/sp_lev.c sel_set_feature', { count: 1, reason: WIP_TERRAIN }],
    ['src/worm.c wormno_sanity_check', { count: 1, reason: WIP_SANITY }],
    // worn.c:466 "Two-weapon insanity"; js/worn.js check_wornmask_slots()
    // already has the embedded-scales half of the block (406-434).
    ['src/worn.c check_wornmask_slots', { count: 1, reason: WIP_SANITY }],
    ['src/dbridge.c do_entity', { count: 1, reason: MONSTER_INDEX }],
    ['src/dogmove.c dog_move', { count: 2, reason: MONSTER_INDEX }],
    ['src/dokick.c kickdmg', { count: 1, reason: MONSTER_INDEX }],
    ['src/dothrow.c mhurtle_step', { count: 1, reason: MONSTER_INDEX }],
    ['src/hack.c domove_swap_with_pet', { count: 1, reason: MONSTER_INDEX }],
    ['src/hack.c domove_core', { count: 1, reason: MONSTER_INDEX }],
    ['src/mhitm.c mdisplacem', { count: 2, reason: MONSTER_INDEX }],
    ['src/mhitm.c gulpmm', { count: 4, reason: MONSTER_INDEX }],
    ['src/mhitm.c mdamagem', { count: 1, reason: MONSTER_INDEX }],
    ['src/mhitu.c mattacku', { count: 1, reason: MONSTER_INDEX }],
    ['src/mhitu.c gulpmu', { count: 2, reason: MONSTER_INDEX }],
    ['src/mkmaze.c movebubbles', { count: 1, reason: MONSTER_INDEX }],
    ['src/mon.c mon_leaving_level', { count: 1, reason: MONSTER_INDEX }],
    ['src/monmove.c postmov', { count: 2, reason: MONSTER_INDEX }],
    ['src/monmove.c m_move', { count: 1, reason: MONSTER_INDEX }],
    ['src/muse.c use_defensive', { count: 2, reason: MONSTER_INDEX }],
    ['src/muse.c use_misc', { count: 1, reason: MONSTER_INDEX }],
    ['src/muse.c muse_unslime', { count: 1, reason: MONSTER_INDEX }],
    ['src/priest.c move_special', { count: 1, reason: MONSTER_INDEX }],
    ['src/sp_lev.c create_monster', { count: 1, reason: MONSTER_INDEX }],
    ['src/steed.c mount_steed', { count: 1, reason: MONSTER_INDEX }],
    ['src/teleport.c rloc_to_core', { count: 1, reason: MONSTER_INDEX }],
    ['src/vault.c parkguard', { count: 1, reason: MONSTER_INDEX }],
    ['src/vault.c gd_move', { count: 1, reason: MONSTER_INDEX }],
    ['src/worm.c toss_wsegs', { count: 1, reason: MONSTER_INDEX }],
    ['src/worm.c worm_move', { count: 1, reason: MONSTER_INDEX }],
    ['src/worm.c cutworm', { count: 2, reason: MONSTER_INDEX }],
    ['src/worm.c place_wsegs', { count: 2, reason: MONSTER_INDEX }],
    ['src/worm.c remove_worm', { count: 1, reason: MONSTER_INDEX }],
    ['src/worm.c place_worm_tail_randomly', { count: 2, reason: MONSTER_INDEX }],
]);
// The sum of the counts above.
const EXCEPTION_PIN = 91;
// Known gaps the scan cannot see, so they have no entry above: rnd.c:97-101,
// 116-121, 157-161 and 179-184, compiled in by the work-in-progress build,
// report "rn2(%d) attempted", "rnl(%d) attempted", "rnd(%d) attempted" and
// "d(%d,%d) attempted" for a non-positive argument and return without a draw.
// Their one checked fragment, "attempted", appears elsewhere in js/. Only a C
// bug reaches them: the one recorded case is morguemon()'s
// rn2(level_difficulty()) on a dungeon -1 level that a wished magic portal
// leads to, a state C itself reports as program disorder
// (recordings/mkroom.c/mkundead-cursed-bell-dungeon-minus-one, which the
// port matches to screen 97 of 115). js/rng.js keeps the release build's
// behaviour.

test('each ported C function ports or marks its missing diagnostics', async () => {
    const { deficits } = await scanDeficits({
        compiler: requireCompiler('the check reads the preprocessed C sources'),
    });
    const problems = [];
    for (const d of deficits) {
        const pinned = EXCEPTIONS.get(d.key);
        const where = `${d.key}() (C lines ${d.lines.join(', ')}; ${d.js.join(', ')})`;
        if (!pinned) problems.push(`${where}: ${d.deficit} unmarked; port or mark them`);
        else if (pinned.count !== d.deficit)
            problems.push(`${where}: ${d.deficit} unmarked, pinned at ${pinned.count}`);
    }
    const observed = new Set(deficits.map((d) => d.key));
    for (const [key, { reason }] of EXCEPTIONS) {
        if (!observed.has(key)) problems.push(`${key}: no deficit now; remove its entry`);
        if (!reason) problems.push(`${key}: needs a reason`);
    }
    assert.deepEqual(problems, []);
    const total = [...EXCEPTIONS.values()].reduce((n, e) => n + e.count, 0);
    assertExceptionCount(total, EXCEPTION_PIN, {
        what: 'pinned unmarked diagnostics',
        pin: 'EXCEPTION_PIN in scripts/c-diagnostic-markers.test.mjs',
    });
});

test('deficits count missing calls less markers and listed panic throws', () => {
    // Hand-written preprocessor output for src/x.c; the marker numbers the
    // line after it as line 1, where f() starts.
    const text = [
        '# 1 "src/x.c"',
        'void f(int n) {', // 1
        '    if (n < 0) impossible("f: negative count %d", n);', // 2: missing
        '    if (n > 9) impossible("f: count far too big %d", n);', // 3: missing
        '    if (n == 5) impossible("f: text the port has", n);', // 4: covered
        '    if (n == 6) panic("f: panic with a listed throw");', // 5: listed throw
        '    if (n == 7) impossible("%s", buf);', // 6: no checked fragment
        '}',
        'void g(void) { impossible("g: not ported at all"); }', // 8: no JS g()
        'void h(void) { impossible("h: ported as h_steps"); }', // 9
    ].join('\n');
    const sources = [{ source: 'src/x.c', tokens: tokenizePreprocessed(text) }];
    const corpus = ['f: text the port has'].join('\0');
    const sites = cDiagnosticSites(sources, corpus, () => null);
    // Line 6 has no fragment of MIN_FRAGMENT_LENGTH, so it is not a site.
    assert.deepEqual(sites.map((s) => [s.function, s.line, s.missing]), [
        ['f', 2, true], ['f', 3, true], ['f', 4, false], ['f', 5, true],
        ['g', 8, true], ['h', 9, true],
    ]);
    const js = [
        // x.js f() marks one arm, inside a nested arrow, which counts.
        ...jsFunctionMarkers('x.js', [
            'export function f(n) {',
            "    const arm = () => note_unported('pline.c impossible');",
            '    if (n < 0) arm();',
            "    note_unported('other.c thing');", // not a diagnostic label
            '}',
            'export async function h_steps() {}', // ports C h() under _steps
        ].join('\n')),
        // Another file's f() is not x.c's port, since x.js has one.
        ...jsFunctionMarkers('y.js', [
            "export function f() { note_unported('pline.c impossible'); }",
        ].join('\n')),
    ];
    const deficits = diagnosticDeficits(sites, js, new Set(['src/x.c:5']));
    assert.deepEqual(deficits.map((d) => [d.key, d.lines, d.markers, d.deficit, d.js]), [
        ['src/x.c f', [2, 3], 1, 1, ['js/x.js:1']],
        ['src/x.c h', [9], 0, 1, ['js/x.js:6']],
    ]);
});
