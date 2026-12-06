#!/bin/bash
# Add the hidden-state oracle to a configured recorder tree. build.sh runs
# this through tools/instrumented-recorder/derive-build.mjs, in the tree,
# after the recorder's patches are applied and setup.sh has run, and before
# anything is compiled.
#
#   bash hook.sh
#
# 1. gen-dumper.mjs writes src/cstate_gen.c from clang's AST of this tree's
#    own headers, so the dump follows the structs the recorder compiles.
# 2. cstate_rt.c (which includes cstate_gen.c) is included at the end of
#    src/cmd.c, so no Makefile changes.
# 3. parse() calls cstate_parse_entry() once it has flushed the screen, and
#    termcap.c nomux_capture_write_input_boundary() calls
#    cstate_input_boundary() once it has bumped the step counter. Neither
#    call changes game state, so the game plays as the recorder does.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd src
printf '#include "hack.h"\n' > cstate_tu.c
clang -fsyntax-only -I../include -I../nhlua/lua/src -Xclang -ast-dump=json cstate_tu.c > cstate_ast.json
node "$HERE/gen-dumper.mjs" cstate_ast.json > cstate_gen.c
rm -f cstate_tu.c cstate_ast.json
cp "$HERE/cstate_rt.c" cstate_rt.c
node - <<'JS'
const fs = require('fs');
function edit(p, old, replacement) {
    const s = fs.readFileSync(p, 'utf8');
    if (s.split(old).length !== 2) throw new Error(`hook.sh: expected one ${JSON.stringify(old)} in ${p}`);
    fs.writeFileSync(p, s.replace(old, () => replacement));
}
// Every edit keeps each line where it was: the recorder logs each PRNG
// call with its caller's file and line, which must not move.
edit('cmd.c', 'staticfn int\nparse(void)\n{', 'void cstate_parse_entry(void); staticfn int\nparse(void)\n{');
edit('cmd.c', '    flush_screen(1); /* Flush screen buffer. Put the cursor on the hero. */\n',
    '    flush_screen(1); /* Flush screen buffer. Put the cursor on the hero. */ cstate_parse_entry();\n');
fs.appendFileSync('cmd.c', '\n#include "cstate_rt.c"\n');
// Expose function-local statics through pointers cstate_rt.c defines
// (set on each call; assignments only).
edit('makemon.c', '    static NEARDATA s_level *lev;\n    int alshift;\n',
    '    static NEARDATA s_level *lev;\n    int alshift; extern long *cstate_align_oldmoves; extern s_level **cstate_align_lev;'
    + ' cstate_align_oldmoves = &oldmoves, cstate_align_lev = &lev;\n');
edit('eat.c', '    static boolean saved_hs = FALSE;\n    int h = u.uhunger;\n',
    '    static boolean saved_hs = FALSE;\n    int h = u.uhunger; extern unsigned *cstate_save_hs; extern boolean *cstate_saved_hs;'
    + ' cstate_save_hs = &save_hs, cstate_saved_hs = &saved_hs;\n');
edit('shk.c', '        static NEARDATA long pickmovetime = 0L;\n',
    '        static NEARDATA long pickmovetime = 0L; extern long *cstate_pickmovetime; cstate_pickmovetime = &pickmovetime;\n');
// The statics sec_statics() reads (export-reads.mjs found the export
// reading them): each pointer is set at the end of its declarations.
edit('mthrowu.c', '            static long do_not_annoy = 0;\n',
    '            static long do_not_annoy = 0; { extern long *cstate_do_not_annoy; cstate_do_not_annoy = &do_not_annoy; }\n');
edit('eat.c', '    struct permonst *fptr = &mons[pm]; /* food type */\n',
    '    struct permonst *fptr = &mons[pm]; /* food type */ { extern long *cstate_ate_brains; cstate_ate_brains = &ate_brains; }\n');
edit('mon.c', '    struct monst *mtmp, *m1, *m2, *m3, *m4, *m5, *zm;\n',
    '    struct monst *mtmp, *m1, *m2, *m3, *m4, *m5, *zm; { extern long *cstate_msgmv; cstate_msgmv = &msgmv; }\n');
edit('uhitm.c', '    int count, umort, x = u.ux, y = u.uy;\n',
    '    int count, umort, x = u.ux, y = u.uy; { extern boolean *cstate_clockwise; cstate_clockwise = &clockwise; }\n');
edit('pager.c', '    char q, *reslt;\n',
    '    char q, *reslt; { extern boolean *cstate_whatdoes_once; cstate_whatdoes_once = &once; }\n');
fs.appendFileSync('allmain.c', '\nint cstate_mvl_change(void);\nint cstate_mvl_change(void) { return mvl_change; }\n');
fs.appendFileSync('zap.c', '\nconst char *cstate_wish_history(int);\nint cstate_wish_history_idx(void);\n'
    + 'const char *cstate_wish_history(int i) { return i < MAX_WISH_HISTORY ? wish_history[i] : (const char *) -1; }\n'
    + 'int cstate_wish_history_idx(void) { return wish_history_idx; }\n');
fs.appendFileSync('artifact.c', '\nconst struct arti_info *cstate_artiexist(void);\nconst xint16 *cstate_artidisco(void);\n'
    + 'const struct arti_info *cstate_artiexist(void) { return artiexist; }\nconst xint16 *cstate_artidisco(void) { return artidisco; }\n');
fs.appendFileSync('worm.c', '\nstruct wseg **cstate_wtails(void);\nlong *cstate_wgrowtime(void);\n'
    + 'coordxy cstate_wseg_x(struct wseg *);\ncoordxy cstate_wseg_y(struct wseg *);\nstruct wseg *cstate_wseg_next(struct wseg *);\n'
    + 'struct wseg **cstate_wtails(void) { return wtails; }\nlong *cstate_wgrowtime(void) { return wgrowtime; }\n'
    + 'coordxy cstate_wseg_x(struct wseg *s) { return s->wx; }\ncoordxy cstate_wseg_y(struct wseg *s) { return s->wy; }\n'
    + 'struct wseg *cstate_wseg_next(struct wseg *s) { return s->nseg; }\n');
fs.appendFileSync('track.c', '\nint cstate_track(int, coordxy *, coordxy *);\n'
    + 'int cstate_track(int i, coordxy *x, coordxy *y) { if (i < 0) return i == -1 ? utcnt : utpnt; *x = utrack[i].x; *y = utrack[i].y; return 0; }\n');
// rnd.c's rnglist[] (CORE 0, DISP 1), the two ISAAC64 streams.
fs.appendFileSync('rnd.c', '\nconst isaac64_ctx *cstate_rng(int);\n'
    + 'const isaac64_ctx *cstate_rng(int i) { return &rnglist[i].rng_state; }\n');
edit('save.c', '    program_state.saving++; /* even if current mode is FREEING */\n',
    '    program_state.saving++; /* even if current mode is FREEING */ { extern void cstate_savelev(NHFILE *, xint8); cstate_savelev(nhfp, lev); }\n');
// timeout.c's timer_is_local() and mon_is_local() (static), which decide
// the timers and light sources savelev_core() saves with the level.
fs.appendFileSync('timeout.c', '\n#ifndef SFCTOOL\nint cstate_timer_is_local(timer_element *);\nint cstate_mon_is_local(struct monst *);\n'
    + 'int cstate_timer_is_local(timer_element *t) { return timer_is_local(t); }\n'
    + 'int cstate_mon_is_local(struct monst *m) { return mon_is_local(m); }\n#endif\n');
// nhlua.c's nhcore_call_available[] and questpgr.c's questlua (statics).
fs.appendFileSync('nhlua.c', '\nint cstate_nhcore_available(int);\n'
    + 'int cstate_nhcore_available(int i) { return nhcore_call_available[i]; }\n');
fs.appendFileSync('questpgr.c', '\nint cstate_questlua(void);\nint cstate_questlua(void) { return questlua != 0; }\n');
const t = '../win/tty/termcap.c';
edit(t, 'void\nnomux_capture_write_input_boundary(void)\n{\n    nomux_seq++;\n',
    'void cstate_input_boundary(int); int cstate_nomux_seq(void) { return nomux_seq; } void\nnomux_capture_write_input_boundary(void)\n{\n    nomux_seq++; cstate_input_boundary(nomux_seq);\n');
JS
echo "[ok] cstate oracle added to $(pwd)"
