#!/bin/bash
# Edit a configured recorder tree for one instrumented variant. build.sh runs
# this through derive-build.mjs, in the tree, after setup.sh has written
# src/Makefile and before anything is compiled.
#
#   bash instrument.sh coverage|macfort|asan
#
# Only the game (src/) is instrumented: util/ and the bundled Lua keep the
# recorder's flags, so the game's behaviour and RNG are those of the
# recorder. The coverage variant adds the Lua line counter (lcovline.c) to
# the bundled Lua, which reads only the prototype and pc it is given.
set -euo pipefail
VARIANT="$1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
case "$VARIANT" in
    # Source-based coverage at -O0 in continuous mode: counters live in the
    # mmapped profile file, so SIGTERM and SIGKILL lose nothing.
    coverage) EXTRA_CFLAGS="-O0 -fprofile-instr-generate -fcoverage-mapping -mllvm -runtime-counter-relocation"
              EXTRA_LFLAGS="-fprofile-instr-generate" ;;
    # The checks macOS libc makes at -O0 (fortify-macos.h).
    macfort)  EXTRA_CFLAGS="-include $HERE/fortify-macos.h -Wno-unused-function"
              EXTRA_LFLAGS="" ;;
    asan)     EXTRA_CFLAGS="-fsanitize=address -fsanitize-recover=address -fno-omit-frame-pointer"
              EXTRA_LFLAGS="-fsanitize=address" ;;
    *) echo "instrument.sh: unknown variant $VARIANT" >&2; exit 2 ;;
esac

# src/Makefile's own CFLAGS line, as setup.sh writes it from the hints file.
LINE=$(grep -c '^CFLAGS=-g -I../include' src/Makefile || true)
[ "$LINE" = 1 ] || { echo "instrument.sh: expected one 'CFLAGS=-g -I../include' line in src/Makefile, found $LINE" >&2; exit 1; }
sed -i -e "s|^\(CFLAGS=-g -I../include.*\)\$|\1 $EXTRA_CFLAGS|" src/Makefile
[ -z "$EXTRA_LFLAGS" ] || printf '\nLFLAGS = %s\n' "$EXTRA_LFLAGS" >> src/Makefile
grep -n '^CFLAGS=\|^LFLAGS' src/Makefile

if [ "$VARIANT" = coverage ]; then
    LSRC=nhlua/lua/src
    cp "$HERE/lcovline.c" "$HERE/lcovline.h" "$LSRC/"
    node - "$LSRC" <<'JS'
const fs = require('fs');
const dir = process.argv[2];
function edit(name, old, replacement) {
    const p = `${dir}/${name}`, s = fs.readFileSync(p, 'utf8');
    if (s.split(old).length !== 2) throw new Error(`instrument.sh: expected one ${JSON.stringify(old)} in ${p}`);
    fs.writeFileSync(p, s.replace(old, replacement));
}
edit('lvm.c', '#include "lvm.h"\n', '#include "lvm.h"\n#include "lcovline.h"\n');
// vmfetch(): count the instruction before it is fetched.
edit('lvm.c', '  } \\\n  i = *(pc++); \\\n', '  } \\\n  luacov_hit(cl->p, pc); \\\n  i = *(pc++); \\\n');
edit('lfunc.c', '#include "lgc.h"\n', '#include "lgc.h"\n#include "lcovline.h"\n');
edit('lfunc.c', 'void luaF_freeproto (lua_State *L, Proto *f) {\n',
    'void luaF_freeproto (lua_State *L, Proto *f) {\n  luacov_forget(f);\n');
edit('Makefile', 'lundump.o lvm.o lzio.o', 'lundump.o lvm.o lzio.o lcovline.o');
JS
fi
