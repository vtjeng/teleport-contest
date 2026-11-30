#!/bin/bash
# Run the equivalence oracle over the 44 fixed sessions (base game) and the first 12 with
# the Quendor module enabled, in parallel; print sorted lines to stdout.
# Usage: bash .cache/size/oracle-all.sh > out.txt   (from the repository root)
{ ls sessions/*.session.json sessions/holdout/*.session.json | xargs -P 8 -n 1 node .cache/size/oracle.mjs
  ls sessions/*.session.json | head -12 | xargs -P 8 -n 1 node .cache/size/oracle.mjs --modules | sed 's/^/modules /'
} 2>&1 | sort -k5
