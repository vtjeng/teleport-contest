#!/bin/bash
# Build an instrumented copy of the C recorder.
#
#   bash tools/instrumented-recorder/build.sh coverage|macfort|asan <out-dir>
#
# The build is nethack-c/build-recorder.sh itself, run from a copy that
# derive-build.mjs edits: the tree goes to <out-dir> instead of
# nethack-c/recorder, and instrument.sh edits the configured tree before it is
# compiled. Every variant therefore builds the same source commit, patches,
# configuration and sysconf as the recorder; nethack-c/recorder is not
# touched. The binary is <out-dir>/install/games/lib/nethackdir/nethack; pass
# it to scripts/record-session.mjs through NETHACK_BINARY and NETHACK_INSTALL.
#
# The coverage variant also builds an uninstrumented luac from the same Lua
# source, at <out-dir>/luac/nhlua/lua/src/luac, for
# tools/coverage-map/luacov-analyze.py. Every variant writes
# <out-dir>/BUILD-INFO.json: the variant, the source commit, and hashes of
# the patches, of build-recorder.sh and of this tool's files.
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: $0 coverage|macfort|asan <out-dir>" >&2; exit 2; }
VARIANT="$1"
case "$VARIANT" in coverage|macfort|asan) ;; *) echo "unknown variant $VARIANT" >&2; exit 2 ;; esac
TOOL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$TOOL_DIR/../.." && pwd)"
mkdir -p "$2"
OUT="$(cd "$2" && pwd)"
# makedefs and the other build programs exit with leaks under ASan.
export ASAN_OPTIONS=detect_leaks=0
# build-recorder.sh deletes and recreates its recorder directory, so the
# derived script lives beside <out-dir>, not in it.
DERIVED="$OUT.build-recorder.sh"
node "$TOOL_DIR/derive-build.mjs" "$REPO/nethack-c/build-recorder.sh" "$REPO/nethack-c" "$OUT" \
    "bash '$TOOL_DIR/instrument.sh' $VARIANT" > "$DERIVED"
bash "$DERIVED"
rm -f "$DERIVED"
GAMEDIR="$OUT/install/games/lib/nethackdir"

if [ "$VARIANT" = coverage ]; then
    grep -q NETHACK_LUACOV "$GAMEDIR/nethack" || { echo "the built binary has no Lua line counter" >&2; exit 1; }
    # luac from the commit build-recorder.sh pins, without the counter.
    PINNED=$(sed -n 's/^PINNED_COMMIT="\([0-9a-f]*\)".*/\1/p' "$REPO/nethack-c/build-recorder.sh")
    [ -n "$PINNED" ] || { echo "no PINNED_COMMIT in nethack-c/build-recorder.sh" >&2; exit 1; }
    rm -rf "$OUT/luac"; mkdir -p "$OUT/luac"
    git -C "$REPO/nethack-c/upstream" archive "$PINNED" nhlua/lua/src | tar -x -C "$OUT/luac"
    make -s -C "$OUT/luac/nhlua/lua/src" CC=clang SYSCFLAGS=-DLUA_USE_POSIX luac >/dev/null
fi

node - "$OUT/BUILD-INFO.json" "$REPO" "$TOOL_DIR" "$VARIANT" <<'JS'
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const { execFileSync } = require('child_process');
const [out, repo, tool, variant] = process.argv.slice(2);
const h = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const dir = path.join(repo, 'nethack-c', 'patches');
const patches = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.patch')).sort()
    .map((f) => [f, h(path.join(dir, f))]));
const upstream = execFileSync('git', ['-C', path.join(repo, 'nethack-c', 'upstream'), 'rev-parse', 'HEAD'],
    { encoding: 'utf8' }).trim();
const toolFiles = Object.fromEntries(fs.readdirSync(tool).filter((f) => !f.endsWith('.md')).sort()
    .map((f) => [f, h(path.join(tool, f))]));
fs.writeFileSync(out, JSON.stringify({ variant, builtAt: new Date().toISOString(), upstream, patches,
    buildRecorder: h(path.join(repo, 'nethack-c', 'build-recorder.sh')), toolFiles }, null, 1) + '\n');
JS
echo "[ok] $VARIANT recorder: $GAMEDIR/nethack"
