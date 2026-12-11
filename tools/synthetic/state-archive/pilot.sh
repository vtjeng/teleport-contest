#!/bin/bash
# The archive pilot on one Linux VM: for each trial, a shared round of fresh
# bot games, then the archive arm and the fresh-games arm side by side with
# the same C-seconds budget (loop.mjs). Trials run at the same time, each
# arm with <jobs> workers. Run from the checkout root (the cloud runner's
# command):
#
#   bash tools/synthetic/state-archive/pilot.sh <trials> <jobs> <seed-games> <round-size> <budget-C-seconds> <families> [<work-dir>]
#
# Work goes to <work-dir> (default /work/state-archive: short paths, as the
# recorder's HOME and install copies must stay under 128 bytes). Reports,
# per-round lines and the recordings of games that showed a new difference
# cluster come back under out/.
set -uo pipefail
TRIALS="$1"; JOBS="$2"; SEEDN="$3"; ROUND="$4"; BUDGET="$5"; FAMILIES="$6"; W="${7:-/work/state-archive}"
mkdir -p out "$W"
export SYNTH_INSTALL_TMP="$W/inst"
mkdir -p "$SYNTH_INSTALL_TMP"
bash nethack-c/build-recorder.sh > out/build-recorder.log 2>&1 || exit 3
# The oracle build can lose a parallel-make race (tilemap linked before
# nh_snprintf's object, seen 2026-12-11 on c3d-highcpu-60); one clean retry.
bash tools/cstate/build.sh .cache/cstate/oracle > out/build-oracle.log 2>&1 \
    || { rm -rf .cache/cstate/oracle; bash tools/cstate/build.sh .cache/cstate/oracle > out/build-oracle2.log 2>&1; } || exit 3
L=tools/synthetic/state-archive/loop.mjs
trial() {
    local t=$1 base=$((20261211 + 1000 * $1))
    node $L seed "$W/t$t/seed" --jobs $((2 * JOBS)) --count "$SEEDN" --seed $base --families "$FAMILIES" > "out/t$t-seed.log" 2>&1
    node $L arm "$W/t$t/archive" --from "$W/t$t/seed" --arm archive --jobs "$JOBS" --budget "$BUDGET" --round-size "$ROUND" --seed $((base + 1)) > "out/t$t-archive.log" 2>&1 &
    node $L arm "$W/t$t/fresh" --from "$W/t$t/seed" --arm fresh --jobs "$JOBS" --budget "$BUDGET" --round-size "$ROUND" --seed $((base + 2)) > "out/t$t-fresh.log" 2>&1 &
    wait
}
for t in $(seq 1 "$TRIALS"); do trial "$t" & done
wait
for t in $(seq 1 "$TRIALS"); do
    for a in seed archive fresh; do
        mkdir -p "out/t$t/$a"
        cp "$W/t$t/$a/rounds.jsonl" "out/t$t/$a/" 2>/dev/null
        cp "$W/t$t/$a/report.json" "out/t$t/$a/" 2>/dev/null
        cp "$W/t$t/$a/state.json" "out/t$t/$a/" 2>/dev/null
        for d in "$W/t$t/$a"/rounds/*; do
            [ -f "$d/described.jsonl" ] && cat "$d/described.jsonl" >> "out/t$t/$a/described.jsonl"
        done
    done
done
# The recordings and comparisons of the games that first showed each
# difference cluster after the seed rounds.
node tools/synthetic/state-archive/keep.mjs "$W" out/keep
du -sh out
