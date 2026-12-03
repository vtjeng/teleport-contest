#!/usr/bin/env bash
# Wait until the project has 60 free vCPUs under its 256 global quota, then
# run cloud-gen.sh on a run-commit.sh VM at <commit>.
#   launch-when-free.sh <commit> <job> <policy.mjs> <batch> <firstSeed> <count> <procs> <par> <keys>
set -u
COMMIT=$1; JOB=$2; shift 2
export CLOUDSDK_CONFIG="$HOME/.gcp/teleport-gcloud" PATH="$HOME/Downloads/google-cloud-sdk/bin:$PATH"
MAIN=/Users/vtjeng/Documents/development/vtjeng/teleport-contest
W=/Users/vtjeng/Documents/development/vtjeng/teleport-contest/.claude/worktrees/agent-ac85e43dd1e192133
while true; do
  used=$(gcloud compute instances list --filter='status=RUNNING OR status=STAGING OR status=PROVISIONING' --format='value(machineType.basename())' 2>/dev/null \
    | sed -E 's/.*-([0-9]+)$/\1/' | awk '{s+=$1} END {print s+0}')
  [ "$used" -le 196 ] && break
  echo "$(date +%T) $used vCPUs in use; waiting"; sleep 240
done
cd "$MAIN" || exit 2
M=.cache/lead
MAX_MINUTES=${MAX_MINUTES:-100} bash $M/cloud/run-commit.sh \
  --with $M/oracle/Teoman21-p2-c7c82fc4:.cache/lead/oracle/Teoman21-p2-c7c82fc4 \
  --with $M/oracle/serteal-p2-3029d70f:.cache/lead/oracle/serteal-p2-3029d70f \
  --with $M/oracle/p2x/lib.mjs:.cache/lead/oracle/p2x/lib.mjs \
  --with $M/oracle/p2x/worker.mjs:.cache/lead/oracle/p2x/worker.mjs \
  --with $M/node25/node-v25.6.0-linux-x64:.cache/lead/node25/node-v25.6.0-linux-x64 \
  --with $W/.cache/lead/base-bb/bb.mjs:.cache/lead/base-bb/bb.mjs \
  --with $W/.cache/lead/base-bb/policy.mjs:.cache/lead/base-bb/policy.mjs \
  --with $W/.cache/lead/base-bb/policy-chargen-menus.mjs:.cache/lead/base-bb/policy-chargen-menus.mjs \
  --with $W/.cache/lead/base-bb/policy-segments.mjs:.cache/lead/base-bb/policy-segments.mjs \
  --with $W/.cache/lead/base-bb/cloud-gen.sh:.cache/lead/base-bb/cloud-gen.sh \
  "$COMMIT" "$JOB" -- bash .cache/lead/base-bb/cloud-gen.sh "$@"
