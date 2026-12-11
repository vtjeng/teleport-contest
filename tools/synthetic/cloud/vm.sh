#!/usr/bin/env bash
# Startup script for a Phase II synthetic-batch VM (launch.sh). Reads its job
# from the VM's metadata. mode=cov records each game of b/inputs/games.jsonl
# with the coverage recorder through tools/synthetic/run.mjs (SYNTH_C_ONLY,
# SYNTH_PROFILE_DIR) while tools/coverage-map/game-gains.mjs turns each
# game's profile into its gains row and deletes the profile and recording.
# mode=covreplay does the same but keeps each recording, then replays every
# recording in the port twice: scripts/phase2-replay.mjs --json through the
# adapter, as Checkpoint scores the corpus (phase2-replay.jsonl, the verdict),
# and run.mjs with JS_ONLY (results-js.jsonl, the first mismatch agg.mjs
# groups by). The audited port filter's pilot uses it (README.md).
# mode=rec records each game with the plain recorder, then re-records every
# recording from its own keys with tools/synthetic/rerecord-check.mjs, and
# uploads recordings, recipes, results and the check's output.
# A spot VM restarted after a stop runs this again and resumes.
set -uo pipefail
md() { curl -sf -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
BUCKET=$(md bucket); JOB=$(md job); JOBS=$(md jobs); MODE=$(md mode)
W=/work; mkdir -p $W && cd $W
exec >> $W/work.log 2>&1
echo "== $(date -u +%FT%TZ) job $JOB mode $MODE jobs $JOBS"
P="gs://$BUCKET/jobs/$JOB"
fail() { echo "$1"; gcloud storage cp $W/work.log "$P/work.log" -q 2>/dev/null; echo "exit 1 ($1)" | gcloud storage cp - "$P/DONE" -q; exit 1; }
if [ ! -x $W/node/bin/node ]; then
  curl -sfL https://nodejs.org/dist/v22.23.2/node-v22.23.2-linux-x64.tar.xz | tar -xJ -C $W && mv $W/node-v22.23.2-linux-x64 $W/node || fail "node download failed"
fi
export PATH=$W/node/bin:$PATH
if [ ! -f $W/.unpacked ]; then
  gcloud storage cp "$P/bundle.tar.gz" $W/ && tar -xzf $W/bundle.tar.gz -C $W || fail "bundle fetch failed"
  sync && touch $W/.unpacked && sync
fi
COV=$W/rec-cov/install/games/lib/nethackdir
PLAIN=$W/rec-plain/install/games/lib/nethackdir
if [ "$MODE" = cov ] || [ "$MODE" = covreplay ]; then
  command -v llvm-cov-18 >/dev/null || { apt-get update -qq && apt-get install -y -qq llvm-18 libncurses6 libtinfo6; } || fail "llvm-18 install failed"
  ldd $COV/nethack | grep 'not found' && fail "recorder libraries missing"
else
  ldd $PLAIN/nethack | grep -q 'not found' && { apt-get update -qq && apt-get install -y -qq libncurses6 libtinfo6; }
  ldd $PLAIN/nethack | grep 'not found' && fail "recorder libraries missing"
fi
B=$W/b
[ -f $B/results.jsonl ] && sed -i '$ { /}$/!d }' $B/results.jsonl
[ -f $B/gains.jsonl ] && sed -i '$ { /}$/!d }' $B/gains.jsonl
( while sleep 60; do
    gcloud storage cp $B/results.jsonl "$P/results.jsonl" -q 2>/dev/null
    [ -f $B/gains.jsonl ] && gcloud storage cp $B/gains.jsonl "$P/gains.jsonl" -q 2>/dev/null
    { cut -d' ' -f1 /proc/loadavg; free -m | awk '/Mem:/{print $3}'; } | tr '\n' ' ' | gcloud storage cp - "$P/util.txt" -q 2>/dev/null
  done ) &
SYNC=$!
cd $B
if [ "$MODE" = cov ] || [ "$MODE" = covreplay ]; then
  rm -f $B/DONE
  DELETE=--delete; [ "$MODE" = covreplay ] && DELETE=
  node $W/repo/tools/coverage-map/game-gains.mjs measure --targets $B/targets.json --binary $COV/nethack \
    --batch $B --out $B/gains.jsonl --jobs 10 --follow $DELETE > $W/gains.log 2>&1 &
  GAINS=$!
  SYNTH_DIR=$B SYNTH_C_ONLY=1 SYNTH_PROFILE_DIR=$B/prof NETHACK_INSTALL=$COV \
    node $W/repo/tools/synthetic/run.mjs --games inputs/games.jsonl --results results.jsonl --jobs "$JOBS" > $W/run.log 2>&1
  rc=$?
  touch $B/DONE
  wait $GAINS || rc=$?
  cat $W/gains.log >> $W/run.log
  if [ "$MODE" = covreplay ]; then
    ls $B/recordings/*.session.json > $W/recs.txt
    split -n r/"$JOBS" $W/recs.txt $W/recs.part.
    REPLAYS=()
    for part in $W/recs.part.??; do
      (cd $W/repo && xargs -a "$part" node scripts/phase2-replay.mjs --json > "$part.out" 2> "$part.err") &
      REPLAYS+=($!)
    done
    # Wait on the replays alone: a bare wait would also wait on $SYNC.
    wait "${REPLAYS[@]}"
    cat $W/recs.part.??.out | grep '"session"' > $B/phase2-replay.jsonl
    cat $W/recs.part.??.err >> $W/run.log
    gcloud storage cp $B/phase2-replay.jsonl "$P/phase2-replay.jsonl"
    SYNTH_DIR=$B JS_ONLY=1 node $W/repo/tools/synthetic/run.mjs --games inputs/games.jsonl --results results-js.jsonl --jobs "$JOBS" >> $W/run.log 2>&1 || rc=$?
    gcloud storage cp $B/results-js.jsonl "$P/results-js.jsonl"
  fi
else
  SYNTH_DIR=$B SYNTH_C_ONLY=1 NETHACK_INSTALL=$PLAIN \
    node $W/repo/tools/synthetic/run.mjs --games inputs/games.jsonl --results results.jsonl --jobs "$JOBS" > $W/run.log 2>&1
  rc=$?
  # The second recording of each game, from its own keys, once every first
  # recording is done: two recordings of one game share its HOME.
  if [ ! -f $B/rerecord.txt.done ]; then
    SYNTH_DIR=$B NETHACK_INSTALL=$PLAIN node $W/repo/tools/synthetic/rerecord-check.mjs --jobs "$JOBS" $(ls recordings/*.session.json) > $B/rerecord.txt 2>&1
    touch $B/rerecord.txt.done
  fi
  tar -c -C $B recordings recipes results.jsonl rerecord.txt | xz -T0 -6 | gcloud storage cp - "$P/recordings.tar.xz" || echo "recordings upload failed"
fi
kill $SYNC
gcloud storage cp $B/results.jsonl "$P/results.jsonl"
[ -f $B/gains.jsonl ] && gcloud storage cp $B/gains.jsonl "$P/gains.jsonl"
gcloud storage cp $W/run.log "$P/run.log"
gcloud storage cp $W/work.log "$P/work.log"
echo "exit $rc" | gcloud storage cp - "$P/DONE"
