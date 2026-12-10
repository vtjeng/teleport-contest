#!/bin/bash
# Record generated games twice on the recorder and compare their state with
# the C oracle. Run from the checkout root (the cloud runner's command):
#
#   bash tools/cstate/scenarios.sh <generator> <count> <seed> <jobs> [<families>]
#
# <generator> is a file under tools/synthetic/generators/ that writes
# recipes with --count, --seed and --out. Outputs, under out/: recipes/,
# recordings/ (the first recording), rerecord.txt (rerecord-check.mjs: the
# second recording against the first, byte for byte), corpus/merged.json
# (tools/cstate/corpus.mjs) and replay.jsonl (scripts/phase2-replay.mjs).
set -uo pipefail
GEN="$1"; COUNT="$2"; SEED="$3"; JOBS="$4"; FAMILIES="${5:-}"
mkdir -p out/recordings
# The parallel make can link before Lua's library is built (an undefined
# lua_* or makedefs reference) on the 60-vCPU VMs of 10 December.
# GNU nproc honours OMP_NUM_THREADS, which build-recorder.sh passes to make
# -j: after a failed parallel attempt, build serially.
retry() { "$@" && return 0; echo "parallel build failed: $*"; OMP_NUM_THREADS=1 "$@"; }
retry bash -c 'bash nethack-c/build-recorder.sh > out/build-recorder.log 2>&1' || exit 3
retry bash -c 'rm -rf .cache/cstate/oracle; bash tools/cstate/build.sh .cache/cstate/oracle > out/build-oracle.log 2>&1' || exit 3
node "tools/synthetic/generators/$GEN" --count "$COUNT" --seed "$SEED" --out out/recipes ${FAMILIES:+--families "$FAMILIES"}
ls out/recipes/*.session.json | xargs -P "$JOBS" -I{} sh -c 'node tools/synthetic/record-session.mjs "$1" "out/recordings/$(basename "$1")" > /dev/null 2>&1' _ {}
(cd out && node ../tools/synthetic/rerecord-check.mjs --jobs "$JOBS" recordings/*.session.json > rerecord.txt 2>&1); echo "rerecord exit $?"
tail -3 out/rerecord.txt
ls out/recordings/*.session.json > out/list.txt
node tools/cstate/corpus.mjs .cache/cstate/oracle out/corpus "$JOBS" out/list.txt
# The port's own replay of each recording (screens and PRNG), as the corpus
# check compares state only while the PRNG calls match.
node scripts/phase2-replay.mjs --json out/recordings > out/replay.jsonl 2> out/replay.err
node -e 'const l=require("fs").readFileSync("out/replay.jsonl","utf8").split("\n").filter((x)=>x.startsWith("{\"session\"")).map(JSON.parse);console.log(`replay: ${l.filter((j)=>j.passed).length}/${l.length} recordings match every screen and PRNG call`)'
