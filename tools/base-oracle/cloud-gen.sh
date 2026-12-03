#!/usr/bin/env bash
# Runs on a run-commit.sh VM in the checkout root: bb.mjs gen over a seed
# range split into <procs> processes of <par> games each, ours = the
# checkout, J and S from the trees shipped with --with.
#   cloud-gen.sh <policy.mjs> <batch> <firstSeed> <count> <procs> <par> <keys>
set -u
POL=$1; B=$2; FIRST=$3; COUNT=$4; N=$5; PAR=$6; KEYS=$7
BB=$PWD/.cache/lead/base-bb; O=$PWD/.cache/lead/oracle
export OURS=$PWD POLICY=./$POL REFS="J=$O/Teoman21-p2-c7c82fc4,S=$O/serteal-p2-3029d70f"
chmod +x .cache/lead/node25/node-v25.6.0-linux-x64/bin/node
mkdir -p out
per=$(( (COUNT + N - 1) / N ))
cd "$BB" && mkdir -p inputs results
for k in $(seq 0 $((N - 1))); do
  s=$((FIRST + k * per)); c=$per; [ $((k * per + per)) -gt "$COUNT" ] && c=$((COUNT - k * per))
  [ "$c" -gt 0 ] || continue
  node bb.mjs gen "$B-$k" "$s" "$c" --par "$PAR" --keys "$KEYS" > "results/$B-$k.log" 2>&1 &
done
wait
cp inputs/$B-*.jsonl results/$B-* "$OLDPWD/out/"
echo "$(cat results/$B-*.jsonl | wc -l) games"
