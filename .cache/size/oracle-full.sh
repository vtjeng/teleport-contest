#!/bin/bash
# Run the equivalence oracle over the 44 fixed sessions twice: as recorded, and with the
# Quendor module installed and enabled. Prints sorted lines; diff two trees' outputs.
# Usage: bash .cache/size/oracle-full.sh > out.txt   (from the repository root)
{ ls sessions/*.session.json sessions/holdout/*.session.json | xargs -P 8 -n 1 node .cache/size/oracle.mjs
  ls sessions/*.session.json sessions/holdout/*.session.json | xargs -P 8 -n 1 node .cache/size/oracle.mjs --modules | sed 's/^/modules /'
} 2>&1 | sort
