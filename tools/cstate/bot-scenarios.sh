#!/bin/bash
# Record bot games (tools/synthetic/bot/play.mjs through run.mjs) and
# compare their state with the C oracle. Run from the checkout root on a
# Linux VM (the cloud runner's command):
#
#   bash tools/cstate/bot-scenarios.sh <jobs> <generator>:<count>:<seed> ...
#
# Each <generator> is a bot generator under tools/synthetic/generators/
# taking --count, --seed, --prefix and --out (bot-depth.mjs and the like);
# its games are named <generator>-<seed>-. Outputs, under out/: the batch
# directory bots/ (inputs/games.jsonl, recordings/, results.jsonl: the
# port's replay of each game), list.txt and corpus/merged.json
# (tools/cstate/corpus.mjs; CSTATE_WIRE and CSTATE_KEEP_DUMPS pass
# through).
set -uo pipefail
JOBS="$1"; shift
mkdir -p out/bots/inputs
# The parallel make can link before Lua's library is built (an undefined
# lua_* or makedefs reference) on the 60-vCPU VMs of 10 December.
# GNU nproc honours OMP_NUM_THREADS, which build-recorder.sh passes to make
# -j: after a failed parallel attempt, build serially.
retry() { "$@" && return 0; echo "parallel build failed: $*"; OMP_NUM_THREADS=1 "$@"; }
retry bash -c 'bash nethack-c/build-recorder.sh > out/build-recorder.log 2>&1' || exit 3
retry bash -c 'rm -rf .cache/cstate/oracle; bash tools/cstate/build.sh .cache/cstate/oracle > out/build-oracle.log 2>&1' || exit 3
: > out/bots/inputs/games.jsonl
for spec in "$@"; do
    IFS=: read -r gen count seed <<< "$spec"
    node "tools/synthetic/generators/$gen.mjs" --count "$count" --seed "$seed" --prefix "$gen-$seed-" \
        --out "$PWD/out/bots/inputs/$gen.jsonl" || exit 4
    cat "out/bots/inputs/$gen.jsonl" >> out/bots/inputs/games.jsonl
done
wc -l out/bots/inputs/games.jsonl
(cd out/bots && node ../../tools/synthetic/run.mjs --games inputs/games.jsonl --results results.jsonl --jobs "$JOBS" > run.log 2>&1)
echo "run.mjs exit $?"
ls out/bots/recordings/*.session.json > out/list.txt
echo "$(wc -l < out/list.txt) recordings"
node tools/cstate/corpus.mjs .cache/cstate/oracle out/corpus "$JOBS" out/list.txt
