# C and Lua coverage map

Measure which C lines and which `dat/*.lua` lines the recorded games
execute. A replay compares the port with C only where a recorded game goes,
so an unexecuted line is code whose port no test has compared with C. Use
the map to aim recipes and synthetic batches at code that has not run, and
to choose lines for a source review (`docs/source-review/`).

The map measures the C program, not the port. `scripts/coverage-report.mjs`
measures which `js/` lines the tests and sessions run.

## Build a map

1. Build the coverage recorder (about 30 seconds):

   ```sh
   bash tools/instrumented-recorder/build.sh coverage .cache/instrumented/coverage
   ```

2. List the games, one group per directory, at most 100 games a group:

   ```sh
   node tools/coverage-map/jobs.mjs sessions recipes/hack.c > <run>/jobs.jsonl
   ```

3. Record every game again through the coverage recorder, four at a time:

   ```sh
   node tools/coverage-map/covrun.mjs <run>/jobs.jsonl <run> --recorder .cache/instrumented/coverage
   ```

   Each game records from its own fresh copy of the install directory,
   because the kit's `scripts/record-session.mjs` records in the directory
   it is given. It writes one C profile per worker and group under
   `<run>/prof/`, one Lua row per game to `<run>/lua.jsonl`, and a verdict
   per game to `<run>/results.jsonl`: whether the new recording equals the
   input (`match`) or equals it apart from the RNG log's caller annotations
   (`valueMatch`). A mismatch means the input came from another recorder
   build, is a recipe, or shows something that varies between recordings
   (below); the counts still describe the game C played. A stopped run
   resumes where it left off.

4. Build the C map, rank its gaps and build the Lua map:

   ```sh
   R=.cache/instrumented/coverage
   python3 tools/coverage-map/analyze.py <run> <map> --recorder $R
   python3 tools/coverage-map/rank.py <map> --recorder $R
   python3 tools/coverage-map/luacov-analyze.py <map>/lua --recorder $R <run>/lua.jsonl
   ```

   `analyze.py` refuses a recorder built from another source commit or patch
   set than the checkout's, because its line numbers would not match.

## What the map holds

`analyze.py` merges the profiles with `llvm-profdata-18` and exports them
with `llvm-cov-18`:

- `coverage.lcov`: per-line and per-branch counts for `src/` and `win/tty/`.
  `genhtml`, or `llvm-cov-18 show <recorder>/src/nethack
  -instr-profile=<map>/profdata/all.profdata <recorder>/src/<file>.c`,
  annotates a source file.
- `coverage-functions.json`: per function, its extent, entry count, lines
  and branches run, largest run of unexecuted lines, and a port status:
  `js` when a function of the same name exists under `js/` (a name match,
  not proof that the unexecuted branches are ported), `note_unported` when
  `js/` records the call with `note_unported()`, and `none` otherwise.
  Functions that only the recorder patches add are marked `patchAdded`.
- `uncovered-functions.json` and `thin-functions.json`: `src/*.c` functions
  no game entered, and entered functions with unexecuted lines.

`rank.py` gives each function a category and writes `gaps-ranked.json`
(the `gameplay` functions with unexecuted lines, most unexecuted first) and
`categories.json` (the unexecuted lines of each category). Only `gameplay`
counts toward a coverage figure. The other categories hold code that judged
input cannot run or whose effect no screen or RNG log shows: save-file byte
encoding, argv and sysconf handling, Lua bindings no game calls, window
procedures tty does not use, command-line dumps, the `#saveoptions` file
body, mail, `DUMPLOG` procedures, dead code, the allocator and ISAAC64, and
the recorder's RNG logging. A function belongs in `gameplay` when judged
input (seed, date, `nethackrc`, keys) can run it and its effect reaches the
screen, the cursor or the RNG log; an exclusion must name what stops judged
input from reaching it. The rules in `rank.py` were last audited against
the Phase I source on 15 November 2026; audit them again against the
Phase II source before quoting a figure. `rank.py` also counts, for each
function, how many string literals of eight or more characters on its
unexecuted lines appear verbatim in `js/` (`uncoveredStringsInJs`), a hint
of whether the port holds that code.

`luacov-analyze.py` lists, per Lua file, the executable lines no game ran.
Executable lines are those that carry an instruction in `luac -p -l -l` of
the bundled Lua, apart from `VARARGPREP`, which every chunk runs on its
first line. It exits 1 when a counted line is not executable, which means
the counter and the listing disagree.

## Phase II status

On 29 November 2026 the 33 sessions directly under `sessions/` were
recorded with the plain Phase II recorder (`f08b2abe`), each in a fresh
install copy, and those recordings were run through `covrun.mjs`; the run
took 11 seconds. 30 of the 33 coverage recordings equalled the plain ones.
Two differed by one step at the end of a segment that ends the game, a race
in the kit recorder's final capture that also makes two plain recordings
differ. `seed2200-wizard-quaff-zap-read` differed on one screen, which
prints the recorder's temporary `HOME` in the options help; two plain
recordings of it differ the same way. `gameplay` covered 62,094 of 158,157
lines (39.3%), and the Lua map 5,587 of 10,340 executable lines (54.0%).
These figures cover 33 games and are not comparable with Phase I's corpus
figure. The 11 sessions in `sessions/holdout/` were left out.

## What a game adds

`game-gains.mjs` and `select-games.mjs` choose games for the regression
corpus by what they add to a map (`tools/synthetic/README.md`, "Phase II
corpus"):

```sh
node tools/coverage-map/game-gains.mjs targets <map> > targets.json
node tools/coverage-map/game-gains.mjs measure --targets targets.json \
    --binary <recorder>/install/games/lib/nethackdir/nethack --batch <dir> --out gains.jsonl
node tools/coverage-map/select-games.mjs --games <games.jsonl>... --gains gains.jsonl \
    --targets targets.json [--per-step] > selection.json
```

`targets` lists the unexecuted lines of the map's `gameplay` functions.
`measure` reads a `tools/synthetic` batch recorded with the coverage
recorder and `SYNTH_PROFILE_DIR`, which gives each game its own profile,
and writes the target lines each game runs. `select-games.mjs` takes games
by greedy set cover over those lines, then draws a few from every generator
entry and, with `--every-family`, the shortest game of every family still
missing; each script's header gives its options.

On 29 November 2026 the 44 fixed sessions and the 4,823 regression
recordings, run through `covrun.mjs` with the coverage recorder (5,270 s at
3 jobs on the development machine; 4,654 of the 4,867 re-recordings equal
their inputs), covered 121,895 of 158,161 `gameplay` lines (77.1%, by
`rank.py`'s categories, last audited against the Phase I source), leaving
36,266 targets.

## Kept out of this directory

The Phase I map, its 775 MB profile store and the incremental updater
(`update-map.mjs`, which replayed only changed games and merged them into
the store) are in the main checkout's `.cache/lead/cov/`. The store was
built from the Phase I source and its line numbers do not apply to
Phase II. The updater reads the Phase I batch list, bucket archives and
cloud scripts. The saturation estimate (`chao.py`, Chao2 over half-batch
samples) is there too.
