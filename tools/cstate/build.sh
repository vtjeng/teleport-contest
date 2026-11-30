#!/bin/bash
# Build the hidden-state oracle: the C recorder plus a dump of its state at
# every top-level command boundary (cstate_rt.c describes the dump).
#
#   bash tools/cstate/build.sh <out-dir>
#
# The build is nethack-c/build-recorder.sh itself, run from the copy that
# tools/instrumented-recorder/derive-build.mjs makes: the tree goes to
# <out-dir>, and hook.sh adds the dump before anything is compiled.
# nethack-c/recorder is not touched. The binary is
# <out-dir>/install/games/lib/nethackdir/nethack.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: $0 <out-dir>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$1"
OUT="$(cd "$1" && pwd)"
DERIVED="$OUT.build-recorder.sh"
node "$REPO/tools/instrumented-recorder/derive-build.mjs" "$REPO/nethack-c/build-recorder.sh" \
    "$REPO/nethack-c" "$OUT" "bash '$HERE/hook.sh'" > "$DERIVED"
bash "$DERIVED"
rm -f "$DERIVED"
echo "[ok] cstate oracle: $OUT/install/games/lib/nethackdir/nethack"
