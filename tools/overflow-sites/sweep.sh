#!/bin/bash
# Record many recipes with an overflow-checking recorder and keep each game's
# overflow log.
#
#   bash tools/overflow-sites/sweep.sh <recorder-dir> <list> <out-dir>
#
# <recorder-dir> is a macfort or asan build (tools/instrumented-recorder/
# build.sh); <list> names one recipe or recording per line, relative to the
# repository root. At most four recorders run at once, in Linux mode: a
# failed check is logged and the game plays on. Each game records from its
# own fresh copy of the install directory, because the kit's
# scripts/record-session.mjs records in the directory it is given and games
# that share one overwrite each other's lock, level, save and bones files.
# Each game leaves
#   <out-dir>/<dir>--<name>.fort        macfort checks (fortify-macos.h)
#   <out-dir>/<dir>--<name>.asan.<pid>  ASan reports (halt_on_error=0)
# and a line in <out-dir>/status.txt. Then run report.mjs on <out-dir>.
set -uo pipefail
[ $# -eq 3 ] || { echo "usage: $0 <recorder-dir> <list> <out-dir>" >&2; exit 2; }
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
B="$(cd "$1" && pwd)/install/games/lib/nethackdir"
LIST="$(readlink -f "$2")"
mkdir -p "$3"; OUT="$(cd "$3" && pwd)"
[ -x "$B/nethack" ] || { echo "no recorder at $B/nethack" >&2; exit 2; }
cd "$REPO"
run_one() {
    f="$1"; n="$(basename "$(dirname "$f")")--$(basename "$f" .session.json)"
    start=$(date +%s)
    # NetHack ignores a NETHACKDIR longer than 128 bytes (nethack-c/README.md).
    I=$(mktemp -d "${TMPDIR:-/tmp}/sweep-XXXXXX")
    [ ${#I} -le 128 ] || { echo "$n install copy path over 128 bytes: $I" >> "$OUT/status.txt"; rm -rf "$I"; return; }
    rsync -a --exclude=/nethack "$B/" "$I/"
    ASAN_OPTIONS="detect_leaks=0:halt_on_error=0:log_path=$OUT/$n.asan" \
    NH_FORTIFY_LOG="$OUT/$n.fort" NH_FORTIFY_ABORT=0 \
    NETHACK_BINARY="$B/nethack" NETHACK_INSTALL="$I" \
        timeout 600 node scripts/record-session.mjs "$f" "$OUT/$n.session.json" > "$OUT/$n.log" 2>&1
    rc=$?
    rm -rf "$I"
    echo "$n rc=$rc secs=$(( $(date +%s) - start )) $(tail -1 "$OUT/$n.log" | cut -c1-140)" >> "$OUT/status.txt"
    rm -f "$OUT/$n.session.json"
}
export -f run_one
export OUT B
xargs -P 4 -I{} bash -c 'run_one "$@"' _ {} < "$LIST"
echo "done: $(wc -l < "$OUT/status.txt") games" >> "$OUT/status.txt"
