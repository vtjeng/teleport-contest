# Instrumented recorder builds

Build a copy of the C recorder that also reports which lines it ran or
which buffer overflows it made. Use one when you need to know more about a
C game than its recording holds: what code it executed
(`tools/coverage-map/`), or where it overflows a buffer that macOS's checked
C library would abort on (`tools/overflow-sites/`).

```sh
bash tools/instrumented-recorder/build.sh coverage|macfort|asan <out-dir>
```

The build takes about 30 seconds on the development machine and about
120 MB per variant. Put `<out-dir>` under `.cache/`, which Git ignores. The
binary is `<out-dir>/install/games/lib/nethackdir/nethack`. The kit's
`scripts/record-session.mjs` records in the install directory it is given,
so record each game from a fresh copy of that directory; games that share
one overwrite each other's lock, level, save and bones files:

```sh
G=<out-dir>/install/games/lib/nethackdir
I=$(mktemp -d /tmp/nh-XXXXXX)    # NetHack ignores a NETHACKDIR over 128 bytes
rsync -a --exclude=/nethack "$G/" "$I/"
NETHACK_BINARY=$G/nethack NETHACK_INSTALL=$I node scripts/record-session.mjs <in> <out>
rm -rf "$I"
```

## How the build stays equal to the recorder

`build.sh` does not keep its own copy of the build steps.
`derive-build.mjs` prints `nethack-c/build-recorder.sh` with three lines
changed: `SCRIPT_DIR` points at `nethack-c/`, `RECORDER_DIR` at
`<out-dir>`, and `instrument.sh` runs in the configured tree just before
"Step 4". Each edit must match exactly once, so a change of shape in
`build-recorder.sh` stops the build instead of producing a recorder that
differs from the reference one. `nethack-c/recorder/` is never touched.

`instrument.sh` adds flags to the game's own `CFLAGS` line in
`src/Makefile`. `util/` and the bundled Lua keep the recorder's flags.

| Variant | Added flags | Use |
| --- | --- | --- |
| `coverage` | `-O0 -fprofile-instr-generate -fcoverage-mapping -mllvm -runtime-counter-relocation`, and the Lua line counter | `tools/coverage-map/` |
| `macfort` | `-include fortify-macos.h` | Find the calls where macOS's checked `strcpy()`, `strcat()`, `sprintf()` and the `mem*` functions would abort |
| `asan` | `-fsanitize=address -fsanitize-recover=address` | Find whole-object overflows, including ones macOS does not check |

The recorder already compiles with `-g` and no `-O`, so the coverage
variant's `-O0` changes no code. Its counters run in continuous mode: each
process counts straight into an mmapped profile file, so a recorder that
`record-session.mjs` ends with SIGTERM or SIGKILL keeps every count. An
earlier build that dumped the profile from a SIGTERM handler raced
NetHack's own exit and corrupted profiles.

`lcovline.c` and `lcovline.h` are the Lua line counter. `vmfetch()` counts
each instruction against its source line, and `luaF_freeproto()` drops a
freed prototype's line table. The counter reads only the prototype and the
program counter, so the interpreter's stack, garbage collector and hooks
are unchanged; a `lua_sethook()` line hook was rejected because it would
replace the sandbox's step hook and move finalizer timing. Counts go to the
mmapped file that `NETHACK_LUACOV` names (`%p` becomes the process ID);
with the variable unset, nothing is counted. The coverage variant also
builds an uninstrumented `luac` from the pinned Lua source at
`<out-dir>/luac/nhlua/lua/src/luac`.

`fortify-macos.h` redefines the string and `printf` functions as call-site
macros that pass `__builtin_object_size(dest, 1)` (type 0 for `mem*`), as
the macOS SDK's `<secure/_string.h>` and `<secure/_stdio.h>` do. A failed
check appends a record with a backtrace to `$NH_FORTIFY_LOG`. With
`NH_FORTIFY_ABORT=1` it then aborts, as macOS does; otherwise the game plays
on, as on Linux. The checks follow Apple's `__*_chk` functions as recalled
from Apple's Libc source and have not been compared with the SDK itself.
glibc's `-D_FORTIFY_SOURCE=2` is not offered: under clang 18 its inline
wrappers lose a struct member's size, so it misses
`Strcpy(svp.plname, ...)` in `restore_menu()`.

Every variant writes `<out-dir>/BUILD-INFO.json` with the variant, the
source commit, and SHA-256 hashes of the patches, `build-recorder.sh` and
this directory's files. `tools/coverage-map/analyze.py` refuses a build
whose commit or patches differ from the checkout's.

## Checks run on 29 November 2026

- With the Phase II source (`f08b2abe`, patches 001 to 008), the coverage
  build recorded `sessions/seed0004-feeding-pony`,
  `seed2600-wizard-custom-binds` and `seed5002-wizard-coverage-pair`
  byte-for-byte as the plain recorder built by `nethack-c/build-recorder.sh`
  did.
- The coverage build recorded the 33 sessions directly under `sessions/`
  in fresh install copies; `tools/coverage-map/README.md`, "Phase II
  status", compares the result with the plain recorder.
- The macfort build ran the six player-name recipes of the Phase I
  calibration and two fixed sessions; `tools/overflow-sites/README.md` gives
  the result.
- The `asan` variant was not built under Phase II.
