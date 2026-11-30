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
edit('cmd.c', 'staticfn int\nparse(void)\n{', 'void cstate_parse_entry(void);\nstaticfn int\nparse(void)\n{');
edit('cmd.c', '    flush_screen(1); /* Flush screen buffer. Put the cursor on the hero. */\n',
    '    flush_screen(1); /* Flush screen buffer. Put the cursor on the hero. */\n    cstate_parse_entry();\n');
fs.appendFileSync('cmd.c', '\n#include "cstate_rt.c"\n');
const t = '../win/tty/termcap.c';
edit(t, 'void\nnomux_capture_write_input_boundary(void)\n{\n    nomux_seq++;\n',
    'void cstate_input_boundary(int);\nvoid\nnomux_capture_write_input_boundary(void)\n{\n    nomux_seq++;\n    cstate_input_boundary(nomux_seq);\n');
JS
echo "[ok] cstate oracle added to $(pwd)"
