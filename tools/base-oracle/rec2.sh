#!/usr/bin/env bash
# rec2.sh <recipe>...: on a run-commit.sh VM, build the Linux recorder and
# record each recipe twice; keep both recordings in out/ and say whether they
# are byte for byte the same.
set -u
mkdir -p out
bash nethack-c/build-recorder.sh > out/build.log 2>&1 || { tail out/build.log; exit 3; }
for r in "$@"; do
  n=$(basename "$r" .session.json)
  node tools/synthetic/record-session.mjs "$r" "out/$n.1.session.json" > "out/$n.log" 2>&1 &&
  node tools/synthetic/record-session.mjs "$r" "out/$n.2.session.json" >> "out/$n.log" 2>&1
  if cmp -s "out/$n.1.session.json" "out/$n.2.session.json"; then echo "$n: identical"; else echo "$n: DIFFER"; fi
done
