#!/usr/bin/env bash
# Run one Phase II synthetic-batch job on a GCP spot VM (vm.sh) and append its
# row to docs/cloud.md. Adapted from the Phase I launcher, the main
# checkout's .cache/lead/cloud/replay.sh (README.md, "Cloud runs").
#
#   launch.sh <job> <mode cov|covreplay|rec> <commit> <games.jsonl> [targets.json] [machine] [jobs]
#
# The bundle holds <commit>'s js frozen scripts sessions tools package.json
# phase2 phase2-adapter.mjs,
# the plain recorder (nethack-c/recorder/install) and the coverage recorder
# (.cache/instrumented/coverage/install) of this checkout, the games and the
# targets. Results land in .cache/synthetic-cloud/out/<job>/.
{
set -euo pipefail
JOB=${1:?job}; MODE=${2:?mode}; COMMIT=${3:?commit}; GAMES=${4:?games}; TARGETS=${5:-}
MACHINE=${6:-c3d-highcpu-60}; JOBS=${7:-40}
BUCKET=vtjeng-teleport-replays
export PATH="$HOME/Downloads/google-cloud-sdk/bin:$PATH"
export CLOUDSDK_CONFIG="$HOME/.gcp/teleport-gcloud"   # project vtjeng-teleport
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
STATE="$REPO/.cache/synthetic-cloud"; mkdir -p "$STATE/logs"
OUT="$STATE/out/$JOB"; mkdir -p "$OUT"
NAME="teleport-$JOB"; P="gs://$BUCKET/jobs/$JOB"
LOG="$STATE/logs/$JOB.log"
LEDGER="$REPO/docs/cloud.md"
exec > >(tee -a "$LOG") 2>&1
sha=$(git -C "$REPO" rev-parse --verify "$COMMIT^{commit}")
total=$(wc -l < "$GAMES")
echo "== $(date) $JOB mode $MODE commit ${sha:0:9} $total games on $MACHINE, $JOBS jobs"
existing=$(gcloud compute instances list --filter="name~^$NAME\$" --format='value(zone.basename())')
[ -z "$existing" ] || { echo "$NAME already exists in $existing"; exit 1; }
if ! gcloud storage ls "$P/bundle.tar.gz" > /dev/null 2>&1; then
  T=$(mktemp -d "$STATE/bundle.XXXX")
  mkdir -p "$T/repo" "$T/b/inputs" "$T/rec-plain" "$T/rec-cov"
  git -C "$REPO" archive "$sha" js frozen scripts sessions tools package.json phase2 phase2-adapter.mjs | tar -x -C "$T/repo"
  cp -r "$REPO/nethack-c/recorder/install" "$T/rec-plain/"
  cp -r "$REPO/.cache/instrumented/coverage/install" "$T/rec-cov/"
  cp "$GAMES" "$T/b/inputs/games.jsonl"
  [ -z "$TARGETS" ] || cp "$TARGETS" "$T/b/targets.json"
  tar -czf "$T/bundle.tar.gz" -C "$T" repo b rec-plain rec-cov
  gcloud storage cp "$T/bundle.tar.gz" "$P/bundle.tar.gz"
  rm -rf "$T"
fi
# Spot rates for every candidate zone in one catalog read: "<rate> <zone>" lines
# (tools/cloud/spot-rate.py). A zone it cannot price sorts last and logs "unknown".
ZONE_LIST=${ZONES:-us-central1-a us-central1-b us-central1-c us-central1-f us-east1-b us-east1-c us-east1-d us-east4-a us-east4-b us-east4-c us-west1-a us-west1-b us-west1-c}
rates=$(python3 "$REPO/tools/cloud/spot-rate.py" "$MACHINE" $ZONE_LIST 2>/dev/null || true)
rate_of() { awk -v z="$1" '$2 == z { print $1 }' <<< "$rates"; }
ordered=$(for z in $ZONE_LIST; do r=$(rate_of "$z"); echo "${r:-9999} $z"; done | sort -k1,1g | awk '{print $2}')
vcpus=$(echo "$MACHINE" | grep -o "[0-9]*$")
loads=0; nloads=0; peak=0; rate=""; start=""; start_pt=""; ZONE=""; TRYING=""
cleanup() {
  trap '' TERM INT HUP PIPE
  local zone=${ZONE:-$TRYING}
  [ -n "$zone" ] || return 0
  gcloud compute instances delete "$NAME" --zone="$zone" --quiet > /dev/null 2>&1 || true
  [ -n "$ZONE" ] || return 0
  [ -n "$rate" ] || rate=$(rate_of "$zone")
  hours=$(awk -v s="$start" -v e="$(date +%s)" 'BEGIN{printf "%.3f", (e-s)/3600}')
  cost=$(awk -v h="$hours" -v r="${rate:-}" 'BEGIN{ if (r=="") print "unknown"; else printf "%.3f", h*r }')
  use=$(awk -v t="$loads" -v n="$nloads" -v v="$vcpus" -v p="$peak" 'BEGIN{ if (n==0) print "not sampled"; else printf "load %.1f of %d mean, peak %.1f GB", t/n, v, p/1024 }')
  done_n=$( [ -f "$OUT/results.jsonl" ] && wc -l < "$OUT/results.jsonl" || echo "?")
  case "$MODE" in
    cov) what="Phase II coverage pass (coverage recorder, C only)" ;;
    covreplay) what="Phase II coverage pass with port replay (coverage recorder)" ;;
    *) what="Phase II corpus recording, twice (plain recorder)" ;;
  esac
  printf '| %s | %s | %s | %s | %s | %s | %s | %s | %s |\n' "$start_pt" "$JOB" "$MACHINE" "$zone" "$hours" "$cost" "${1:-stopped}" "$use" \
    "$what at ${sha:0:8}, $JOBS workers, $done_n of $total games" >> "$LEDGER"
  echo "== $(date) VM deleted after $hours h (${1:-stopped})"
}
trap 'cleanup "script exited early"' EXIT
trap 'exit 143' TERM INT HUP
for attempt in $(seq 1 12); do
for z in $ordered; do
  TRYING=$z
  if gcloud compute instances create "$NAME" --zone="$z" --machine-type="$MACHINE" \
      --provisioning-model=SPOT --instance-termination-action=STOP \
      --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
      --boot-disk-size="${DISK_GB:-100}GB" --boot-disk-type=pd-balanced \
      --labels=purpose=teleport-replay \
      --service-account=teleport-replay@vtjeng-teleport.iam.gserviceaccount.com --scopes=storage-rw \
      --metadata="bucket=$BUCKET,job=$JOB,jobs=$JOBS,mode=$MODE" \
      --metadata-from-file=startup-script="$HERE/vm.sh" 2> "$STATE/logs/$JOB.create.err"; then
    ZONE=$z; start=$(date +%s); start_pt=$(TZ=America/Los_Angeles date "+%F %H:%M %Z"); break
  fi
  echo "no $MACHINE in $z: $(head -c 300 "$STATE/logs/$JOB.create.err" | tr '\n' ' ')"
done
[ -n "$ZONE" ] && break
echo "$(date +%T) no zone had capacity (pass $attempt); retrying in 5 minutes"
sleep 300 & wait $!
done
TRYING=""
[ -n "$ZONE" ] || { echo "no zone had capacity"; exit 1; }
rate=$(rate_of "$ZONE")
echo "VM $NAME in $ZONE (spot rate ${rate:-unknown} \$/h)"
while ! gcloud storage ls "$P/DONE" > /dev/null 2>&1; do
  sleep 120 & wait $!
  status=$(gcloud compute instances describe "$NAME" --zone="$ZONE" --format='value(status)' 2>/dev/null || echo GONE)
  if [ "$status" = TERMINATED ] || [ "$status" = STOPPED ]; then
    echo "$(date +%T) VM TERMINATED in $ZONE (status $status); starting it again"
    gcloud compute instances start "$NAME" --zone="$ZONE" --quiet || true
  fi
  n=$(gcloud storage cat "$P/results.jsonl" 2>/dev/null | wc -l || echo 0)
  g=$(gcloud storage cat "$P/gains.jsonl" 2>/dev/null | wc -l || echo 0)
  util=$(gcloud storage cat "$P/util.txt" 2>/dev/null || true)
  if [ "$status" = RUNNING ] && [ -n "$util" ]; then
    read -r l m <<< "$util"
    loads=$(awk -v a="$loads" -v b="$l" 'BEGIN{print a+b}'); nloads=$((nloads+1))
    [ "${m:-0}" -gt "$peak" ] && peak=$m
  fi
  echo "$(date +%T) $status $n/$total recorded, $g gains; load, MB used: $util"
done
gcloud storage cp "$P/results.jsonl" "$OUT/results.jsonl"
gcloud storage cp "$P/run.log" "$OUT/run.log" || true
gcloud storage cp "$P/work.log" "$OUT/work.log" || true
[ "$MODE" = rec ] || gcloud storage cp "$P/gains.jsonl" "$OUT/gains.jsonl"
if [ "$MODE" = covreplay ]; then
  gcloud storage cp "$P/phase2-replay.jsonl" "$OUT/phase2-replay.jsonl" || true
  gcloud storage cp "$P/results-js.jsonl" "$OUT/results-js.jsonl" || true
fi
if [ "$MODE" = rec ]; then
  gcloud storage cat "$P/recordings.tar.xz" | xz -dc -T0 | tar -x -C "$OUT" || echo "recordings download failed; they stay at $P/recordings.tar.xz"
fi
echo "results: $OUT ($(wc -l < "$OUT/results.jsonl") rows); $(gcloud storage cat "$P/DONE")"
trap - EXIT
cleanup "$(gcloud storage cat "$P/DONE")"
exit
}
