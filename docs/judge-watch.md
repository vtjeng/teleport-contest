# Judge watch, 2026-12-02 to 2026-12-04

A scheduled cloud agent posts each Phase II judge result as a comment on this pull request while the lead machine is off (2026-12-02 17:45 PST to about 2026-12-04 04:00 PST). It also publishes the next ready candidate to `main` once the judge has scored the current `main`, and it stops publishing if any score part falls.

Publish order. Each candidate must have a successful "Combined checkpoint result" on its exact commit and must descend from `main`:

1. `main` is `4187b825` (cycle 5), waiting for the judge.
2. Cycle 6b, `842b1f155a8ed074cda12a12ec7627f9853b5ac5` (branch `integration-checkpoint/p2-cycle6b`): the screen-decoder test, the undo PRNG-log memory fix, the zero-sign fix and undo restore speed.
3. Cycle 7d, `b9d35ae9e4f414fbf103a32142ee9cf18e026346` (branch `integration-checkpoint/p2-cycle7d`): spec2, the map-description colour name, the readability renames, and undo capture time and memory.

Last judged result before departure: `d2b09858`, generated 2026-12-02T20:05:01Z. Base 24.765 (102/116), Livesnap 21.988 (149/161), Undo 23.391 (62/64), Extension 25.000 (60/60).


This file and its pull request exist only to carry those comments. Never merge the pull request.
