# Finding where the port deviates from C

This catalogue lists the techniques the project uses, or could use, to find
places where the JavaScript port behaves differently from the C reference.
Plain replay compares the screens, cursors and random-number calls of
recorded games, so it finds only deviations that some recorded game
reaches. Each technique below finds something replay misses, or finds it
sooner. `docs/testing.md` says how to run the committed checks; this page
says which defect each one catches and when to use it.

Statuses are as of `main` at `f264ce874` (29 November 2026), when the C
reference had just moved to NetHack `f08b2abe` for Phase II and the test
suite and Checkpoint workflow were being retargeted:

- **In CI**: the hosted Checkpoint or macOS recordings workflow runs it at
  that commit (`npm test` runs every `scripts/*.test.mjs`).
- **Manual**: committed, and run by hand.
- **Uncommitted**: a tool in the main checkout's `.cache/`, outside Git.
- **Idea only**: not built.

Each entry's "Phase II" line says whether the technique works with the
`f08b2abe` source and which command was run to find out. Unless its entry
says otherwise, each committed check was run once in the `p2-catalogue`
worktree on 29 November 2026, in a sparse checkout without `recordings/`
or `challenges/`. The 44 files under `sessions/` were still the Phase I
recordings (`git diff --stat phase1-checkpoint -- sessions` printed
nothing), so a replay result against them measures the port against the
old C.

The kit's `scripts/record-session.mjs` records in the install directory it
is given, where the Phase I script made a private copy for each session.
Recordings that run in parallel from one directory, or one after another
when a game leaves a save behind, overwrite each other's lock, level, save
and bones files and record games C did not play. A tool that records in
parallel must give each recording its own copy, as `tools/synthetic/`,
`tools/coverage-map/covrun.mjs` and `tools/overflow-sites/sweep.sh` do.
`docs/testing.md`, "Private installs", still describes the Phase I
script.

## Which technique to use

| Situation | Start with |
| --- | --- |
| A recording or session fails, and you need the first difference and its C owner | [Recorded replay](#recorded-replay), [step-aligned RNG comparison](#step-aligned-rng-comparison), the [session scan](#session-scan-and-over-read-check) |
| A screen differs with RNG intact, and the C function is unknown | [Charging a screen difference to the C function that prints it](#charging-a-screen-difference-to-the-c-function-that-prints-it) (idea), then a [directed hunt](#directed-hunts) |
| Every recording passes, but hidden sessions fail | [Coverage map](#c-and-lua-coverage-map), then [coverage-directed recipes](#coverage-directed-recipes-and-batches), [synthetic batches](#synthetic-batches), [source review](#source-review-of-unexecuted-lines) |
| You found one defect and suspect its class | A [directed hunt](#directed-hunts) over many fresh C recordings |
| The defect comes from a convention the port follows in many places | A [convention check](#convention-checks) that fails when the convention returns |
| You ported or changed a C function | [Per-function sequence comparisons](#per-function-sequence-comparisons), [call-graph edge diff](#call-graph-edge-diff) (idea), [C diagnostic markers](#per-function-sequence-comparisons) |
| The C reference changed (Phase II) | [Reference-delta audit](#reference-delta-audit), [generated tables](#generated-tables-from-source), [C constants](#c-constants-checked-by-the-compiler) |
| A recording made on Linux may not match the judge's macOS host | [Host-parity recordings](#host-parity-recordings), [overflow sites](#overflow-sites), [C-library oracle programs](#c-library-oracle-programs) |
| Code keeps running after the game ends, or runs out of order | [Discarded promises](#discarded-promises), [runtime termination and queued-output guards](#runtime-termination-and-queued-output-guards) |
| Hidden state (hit points, tameness, timers) differs without showing yet | [Hidden-state oracle](#hidden-state-oracle) (idea), [Livesnap round trip and invariants](#livesnap-round-trip-and-invariant-checks) (idea) |
| A small pure function must equal C for every input | [Source-pinned tests](#source-pinned-tests), [formal equivalence proofs](#formal-equivalence-proofs-of-rng-primitives) (idea) |

## Runtime replay comparison

These techniques run the C program and the port on the same input and
compare what they produce.

### Recorded replay

**Detects.** Any difference in a recorded game's screens, cursors or RNG
calls. This is the baseline every other entry supplements.

**How.** The patched C recorder records a session's seed, date, options and
keys with every RNG call and screen. The port replays the same input and the
scorer compares the two streams. Animation frames are counted but do not
fail a recording.

**Run.** `node scripts/score-recordings.mjs` (the `recordings/` corpus),
`node scripts/score-development.mjs` (the 44 fixed sessions, scored by the
judge's `frozen/ps_test_runner.mjs`), and
`node scripts/phase2-replay.mjs <file-or-dir>` (through
`phase2-adapter.mjs`, as the Phase II judge drives the port).
`tools/session-viewer/` shows a recording's divergences on a timeline in a
browser.

**Status.** In CI.

**Phase II.** Works. `node scripts/phase2-replay.mjs sessions` passed 30 of
33 sessions (RNG 610,816 of 610,816; screens 7,732 of 7,765), measured
against the Phase I recordings. The references need re-recording with the
Phase II recorder before a result means parity with `f08b2abe`.

**Source.** The contest's own method (organiser's announcement,
<https://mazesofmenace.ai/announcement/>).

### Step-aligned RNG comparison

**Detects.** The right random numbers drawn at the wrong input step. The
judge compares a session's whole RNG log, so a port that draws before a key
what C draws after it scores every call. This happens when C prints a line
and waits at its `--More--` inside code the port runs synchronously.

**How.** `scripts/rng-step-compare.mjs` compares each recorded step's calls
with the port's calls for that step. The recordings replay runs it inside
the judge's worker (`scripts/segment-error-preload.mjs`), and
`score-recordings.mjs` fails a recording that differs. `LAGGING_RECORDINGS`
pins the exceptions; it held eight when the check was added (`a8d432d18`)
and holds none now.

**Run.** `node scripts/rng-step-compare.mjs [--port <dir>] <session.json>...`

**Status.** In CI.

**Phase II.** Works. Run on `sessions/seed0004-feeding-pony`: 409 steps, 0
differing.

**Source.** Our own work.

### Session scan and over-read check

**Detects.** For each fixed session, the first mismatch and the C function
that owns it, taken from the RNG log's caller annotation or from the
refusal the port raised; and a replay that reads past the end of its input
after skipping an unported callee, which a recording that ends at a prompt
can hide.

**How.** `scripts/scan-sessions.mjs` replays each session and records the
first divergence, the command issued at each step and any refusal.
`scripts/mismatch-queue.mjs` ranks the results by source owner.
`scripts/check-overread.mjs` flags segments that both called
`note_unported()` and consumed all input before an extra read.

**Run.** `node scripts/scan-sessions.mjs --json`,
`node scripts/mismatch-queue.mjs`, `node scripts/check-overread.mjs`

**Status.** In CI (scan and over-read).

**Phase II.** Works. The scan ran over the 44 sessions and reported a first
divergence in 10 of them, against Phase I references; the over-read check
reported "44 sessions checked, none over-read".

**Source.** Our own work.

### Runtime termination and queued-output guards

**Detects.** Two defects that leave the screens right until later. A
promise that keeps running after `nh_terminate()` ends a game draws random
numbers or reads keys C never does. A notice that the port queues (an
`impossible()` report or a `mention_map` notice raised in synchronous code)
prints after a random-number draw or key read that C makes only after
printing it.

**How.** `js/rng.js` ("Segment termination" and "Queued output") records
each draw or read that happens after termination or while a notice is
queued. `runSegmentStrict()` in `js/jsmain.js` throws on it, so the
recording fails even when its screens match. The pin files
`scripts/queued-output-calls.test.mjs` and
`scripts/level-difficulty-steps.test.mjs` list the synchronous callers that
are allowed to queue.

**Run.** Part of every recordings replay; `node --test
scripts/queued-output-calls.test.mjs`.

**Status.** In CI.

**Phase II.** Works: both pin tests passed.

**Source.** Our own work.

### Fresh differential cases

**Detects.** A deviation on an input no committed recording uses.

**How.** `scripts/diff-fresh.mjs` records a new case with the C recorder,
replays it in the port and prints the first strict divergence. The
`scripts/run-*.mjs` matrices do the same over many variations of one
scenario. `scripts/scan-port.mjs` searches seeds in the port alone (about
13 ms a seed) for one whose state reaches a branch, so that only the chosen
seeds are recorded in C (about 0.65 s each). `scripts/explore-c.mjs` drives
the C recorder adaptively, replaying the whole prefix for each action.

**Run.** `node scripts/diff-fresh.mjs ...`; see each script's header.

**Status.** Manual.

**Phase II.** `scripts/diff-fresh.test.mjs` and `scripts/scan-port.test.mjs`
passed. These scripts and the `run-*.mjs` matrices were not checked for
the shared-install problem above. A fresh case needs a recorder built with
`bash nethack-c/build-recorder.sh`; that build succeeded.

**Source.** Our own work.

### Synthetic batches

**Detects.** Deviations in behaviour that neither the fixed sessions nor the
recipes reach, across many seeds, characters and options.

**How.** A generator writes many games from a seed, the C recorder records
them, and the port replays every game. `tools/synthetic/README.md` says what
each generator, bot and replay script tests.

**Status.** Being moved from `.cache/c-diff-b*/` and `.cache/bot2/` into
`tools/synthetic/` by another branch (`p2-synthetic`); see that directory.
In Phase I, 98 admitted batches replayed in hosted Checkpoint.

**Phase II.** Not checked here.

**Source.** Our own work.

### Failure tracker

**Detects.** Nothing new by itself; it turns batch replays into a ranked
list of distinct defects, so that one defect failing hundreds of games is
counted once and a fixed defect that returns is seen.

**How.** `.cache/lead/tracker/gen-failures.mjs` groups each batch's failing
games by first mismatch with that batch's `tools/agg.mjs`, keeps a row per
group across replays, and joins hand-kept status, fix and recording notes
from `overrides.json`. The rows feed a dashboard artifact.

**Status.** Uncommitted, and left in `.cache/`: it reads the Phase I batch
results under `.cache/c-diff-b*/` and the batch list in its own
`batches.json`. `tools/synthetic/agg.mjs` and `family-groups.mjs` (on
`p2-synthetic`) do the grouping for new batches.

**Phase II.** Not rerun; it needs Phase II batch results.

**Source.** Our own work.

### Directed hunts

**Detects.** Every instance of a defect class once one instance is known.
A hunt trades a generator's breadth for a few thousand C recordings that
vary only the inputs the class depends on.

**How.** A small generator writes cases that combine the suspect context
with every variant of the other inputs (prompt kind, symbol set, option
value, prefix, count). The C recorder records each case, the port replays
it before and after the fix, and a tally counts mismatches. The figures
below are the hunting agents' own reports in the work log, not rechecked.

| Hunt (in `.cache/lead/`) | Class | Cases | Mismatched before, after |
| --- | --- | ---: | --- |
| `highbyte-hunt-1121` | A key byte above 0x7F at each kind of prompt, across symbol sets; it found a position-prompt defect (fix `f2d040bd7`) | 3,056 before, 3,288 after | 173, 0 |
| `prevmsg-hunt` | `^P` message recall at every prompt kind under five `msg_window` values | 1,512 and 179 baselines | 148, 5 |
| `reqmenu-hunt` | Prefix commands by name and by key, and chains of them | 1,792 | 264, 0 |
| `menukeys-hunt` | Every menu command key in the menus a game reaches | 5,866 | 66, 0 |
| `cursor-hunt` | The cursor after a menu followed by a prompt, with and without `^A` | 3,544 | 718, 0 |
| `repeat-hunt` | `^A` after window, count, prefix and `#` commands | 404 | 19, 1 |
| `named-command-hunt` | All 170 rows of `extcmdlist[]` by name and by key, with counts, prefixes and `^A` | 6,954 | 0, 0 |
| `unexplored-role-hunt` | `SYMBOLS=S_unexplored`, symbol sets, redraws and windows (fix `b99255ed6`) | 98 | 39, 0 |
| `counted-hunt` | Counted timed commands at the start of a segment | 236 | 5, 0 (the directory is empty) |

**Run.** Each directory's `gen*.mjs`, `run.mjs` and `tally.mjs`; none has a
README.

**Status.** Uncommitted, and left in `.cache/`: each hunt is a one-off
whose generator encodes one defect class and whose fix is committed with
recordings. `tools/synthetic/` holds the reusable record-and-replay
harness a new hunt should build on.

**Phase II.** Not rerun. A hunt needs regenerating for any class the
Phase II C changed.

**Source.** Our own work.

### Differential fuzzing against reference ports

**Detects.** A deviation on random mutations of the public sessions, found
without a C recording for each case: the C recorder is needed only to
confirm a difference.

**How.** Two other contestants' Phase I forks that scored every screen of
the judge's sessions ran as black-box oracles: each in its own directory,
through its `runSegment()`, under `bwrap` with no network and a read-only
filesystem (`oracle/tools/run.sh`, `tri.mjs`). Their source was not read.
A generator mutated the public sessions (save and restore inserted, random
keys, high-byte keys, counts, extended commands, prompt answers), and a
case where the forks agreed with each other but not with the port was
recorded in C and traced from the source. 21 rounds ran from 20 to 23
November 2026; the fourth found 3 differences in 20,000 cases. Two samples
of 382 and 384 cases recorded in C found no disagreement between a fork
and C.

**Run.** `.cache/lead/oracle/tools/gen-fuzz*.mjs`, `run.sh`, `tri.mjs`.

**Status.** Uncommitted, and left in `.cache/`: the generators are
round-specific, the runner hard-codes the main checkout's path, and the
oracles are Phase I ports of NetHack 5.0.0.

**Phase II.** Does not apply: the forks implement the old C. It would apply
again if a reference port of `f08b2abe` became available. Reading or
copying a contestant's code needs Vincent's permission each time.

**Source.** Our own work.

### Host-parity recordings

**Detects.** Output that depends on the recorder's host: compile-time
choices (`MacOS` in the version text), C-library behaviour (regular
expressions, `qsort()` call order) and undefined behaviour. In Phase I the
judge's reference recordings came from macOS, while local recordings
usually come from Linux.

**How.** The `macOS recordings` workflow records every recipe a candidate
adds or changes on a macOS runner and fails when a recording differs from
the committed one. `macos-recorder.yml` records a 500-recipe sample, and
`scripts/compare-host-recordings.mjs` groups the differing words of each
screen into kinds of host difference.

**Run.** See `docs/testing.md`, "Local recordings and the judge's host".

**Status.** In CI (`macos-recordings.yml`); the sample comparison is
manual.

**Phase II.** `scripts/compare-host-recordings.test.mjs` passed;
`scripts/recipe-host.test.mjs` failed only because the sparse checkout has
no `recordings/`. The workflows were not run. Phase II removed the Linux
output profile
(`nethack-c/host-profiles/`), and `phase2/README.md` lists five visible
recording-build differences, so the known differences need measuring again.

**Source.** Our own work.

### Overflow sites

**Detects.** C calls that overflow a buffer in a recorded game. Linux plays
on after the overflow, while macOS's checked C library aborts, so the
judge's recording ends where a Linux recording does not.

**How.** `tools/instrumented-recorder/build.sh macfort` builds a recorder
whose string and `printf` functions check the destination size at the call
site, as the macOS SDK's do. `tools/overflow-sites/sweep.sh` records many
games with it and `report.mjs` lists each site with its call chain. An
`asan` variant finds whole-object overflows. In Phase I the macfort build
reproduced the known macOS abort in `restore_menu()` (a player name of 16
or more characters), and the ASan build located a second one in
`do_screen_description()` (an engraving of 219 or more characters).

**Run.** `tools/overflow-sites/README.md`.

**Status.** Manual (moved from `.cache/lead/fortify/` in this change).

**Phase II.** Works. A macfort build of `f08b2abe` swept six name recipes
and two sessions, each game in a fresh install copy, and reported
`restore.c:1738` in the same four name recipes as in Phase I.

**Source.** Our own work.

### C-library oracle programs

**Detects.** A port of a C-library function (regular expressions,
`qsort()`, `mktime()`) that differs from the judge's host library on some
input.

**How.** A small C program calls the library function as NetHack does over
thousands of inputs, on the judge's host. The port must give the same
answer for each. `experiments/host-parity/regex-oracle/` (17,700 patterns
against 76 texts) and `qsort-oracle/` (every comparator call for 1,184
arrays) are committed with their results, which `scripts/posixregex.test.mjs`
and `scripts/hacklib-qsort.test.mjs` pin. `.cache/lead/macos-clock/` did the
same for the calendar functions over 339,212 dates and stays in `.cache/` as
a one-off.

**Status.** In CI (the pinned results); the oracle runs are manual.

**Phase II.** Judge tests settled the host as Linux. The qsort port was
removed on 11 December 2026, and `scripts/hacklib-qsort.test.mjs` pins the
glibc 2.39 log. The regex keeps Phase I's macOS port, which adds no bytes
to the scored diff, and `scripts/posixregex.test.mjs` pins macOS's answers;
the glibc 2.39 answers stay in `results/` (see `docs/testing.md`, "The
regex difference").

**Source.** Our own work.

### Hidden-state oracle

**Detects.** State that differs between C and the port before any screen
shows it: a monster's hit points, tameness or position in the dark, a
timer. "Hunting Zombies" shows a contestant's port removing a kobold zombie
without counting down its hit points, and another port placing a grid bug
three squares away, where it stayed unseen for sixty keystrokes.

**How.** Patch the C recorder to dump a set of hidden fields after every
key, have the port emit the same fields, and stop at the first field on
which they disagree, reporting the step, entity, field, both values and the
nearby C call site. Disabling the dump must leave behaviour unchanged. It
compares only the fields chosen for the dump.

**Status.** Idea only. Our nearest tools compare the port with itself:
`scripts/second-turn-snapshot.mjs` and the state-digest fixtures pin a
state digest at fixed points.

**Phase II.** Phase II makes the port side cheaper: `exportLivesnap()`
must already describe the whole game state in the implementation-neutral
format of `phase2/state/FIELDS.md`, so a C-side dump of the same fields
could be compared directly. The C side would be new code in a recorder
variant.

**Source.** "Hunting Zombies", <https://mazesofmenace.ai/hunting-zombies/>
(lockwo's oracle).

### Livesnap round trip and invariant checks

**Detects.** State the port keeps but does not save, or saves
inconsistently: a resumed game that does not continue as the original
would, or a record in which two copies of one fact disagree.

**How.** At each command boundary of a recording, export a Livesnap, import
it into a fresh session, continue with the remaining keys and compare the
screens and RNG with the uninterrupted replay. Separately, check each
exported record against the invariants of `phase2/state/authority.json`
(for example, an object the hero carries appears exactly once in the
inventory). Undo and redo can be checked the same way: undo a move, replay
its keys, and compare with the original continuation.

**Status.** Idea only. The judge scores Livesnap and undo this way, but
only at its own marked moments.

**Phase II.** New in Phase II. It needs `exportLivesnap()`, which
`phase2-adapter.mjs` does not implement yet (`node phase2/run-example.mjs`
fails with "Livesnap export is not implemented in this adapter yet").

**Source.** Our own idea, from the Phase II kit's specifications.

### Undo against a straight replay

**Detects.** State that undo or redo puts back wrongly, wherever it is
kept: in the game, in a module-level variable, in storage, or in the
adapter. `scripts/undo-exactness.mjs` compares a restored game with the
snapshot's own records, so it cannot see state that no snapshot covers.

**How.** `node scripts/undo-differential.mjs <session-file-or-dir>...` plays
each segment twice through `phase2-adapter.mjs`. The reference run types the
recorded keys. The probed run types the same keys and, at command
boundaries chosen by a seeded generator, undoes some moves and either types
their keys again or redoes them. After an undo or redo, the observation
must be the reference's at that boundary, with no PRNG calls and no frames,
and storage must hold what it held there. Each key typed again must give
the reference's observation, PRNG calls and frames included. At the end
both runs export a Livesnap record, and the two may differ only in the undo
conduct and the export counters. `--import-at=B` starts the compared part
from the port's own save of the segment's Bth command boundary, `--example`
adds the kit example's four segments (Quendor and both reference saves),
and `--limit=L` sets `config.historyLimit`. The script's header lists the
other options.

**Status.** Run by hand. On 2026-12-02 it found no difference in the 44
fixed sessions (from new games and from imports), in the kit example with
a 400-key random walk after each segment, or in 1,078 recordings: all 474
under `recordings/synthetic/` and every eighth of the others. That last
sweep made 42,253 undo or redo operations over 1,259 segments. A screen
that shows the undo conduct (`#conduct`, the end-of-game disclosure)
rightly differs, and the script stops comparing that segment there. Its
last line counts the segments that ended that way, those that compared a
final export, and those that did not end at a command boundary (890, 46
and 323 in the recordings sweep).

**Phase II.** New in Phase II.

**Source.** Our own, from `phase2/README.md`, "Undo and redo": undoing and
playing on must give the same game as never having played the undone moves.

### Live-game access during a dry run

**Detects.** A screen write, message or random-number draw made on the live
game while the port rehearsed a turn on a cloned state.

**How.** `.cache/lead/leak-detector/` instrumented a copy of `js/` to record
every live effect inside the rehearsal, then swept 3,124 recordings and
5,000 batch games; 131 games showed such access (5 November 2026).

**Status.** Uncommitted and obsolete: the dry run was deleted on
7 November 2026 (`b9df62c28`). `grep -rn "planningState\|preflightSimpleMonsterActions" js/`
prints nothing.

**Source.** Our own work.

### Leaderboard score analysis

**Detects.** Which held-out session fails, from the judge's published
figures: score steps of our runs and other teams' runs, held-out totals,
and the commit messages of approved forks.

**How.** `.cache/lead/judge-watch/watch.mjs` polls the judge until it scores
a new snapshot and compares the figures with a baseline.
`.cache/lead/competitors/` matches other teams' score steps on the 12
added held-out sessions with their commit messages, without reading their
code, to suggest which session held our last missing screens (24 November
2026).

**Status.** Uncommitted, and left in `.cache/`: both read the Phase I
leaderboard's data format, and each analysis answered one question.

**Phase II.** Not checked. Phase II scores four parts and a
maintainability factor, so the data format probably changed.

**Source.** Our own work.

## Static source comparison

These techniques read the C source and the port's source and compare them
without running a game.

### C constants checked by the compiler

**Detects.** An integer constant in `js/` whose value differs from C's.
The first run found 28 mismatches; for example `BURNING_OIL`,
`MON_EXPLODE` and `TRAP_EXPLODE` held NetHack 3.6's values instead of
`MAXOCLASSES + 1` to `+ 3` (`ed34cd2c4`).

**How.** `scripts/check-c-constants.mjs` writes one
`_Static_assert((NAME) == (value), "NAME")` per top-level integer constant
in `js/` and compiles it against the recorder's patched headers; a name a
`.c` file defines is checked inside a copy of that file.

**Run.** `npm run check:constants`

**Status.** In CI (informational); its test is part of `npm test`.

**Phase II.** Fails. `scripts/recorder-headers.mjs` applies
`nethack-c/host-profiles/linux-macos-output.patch`, which Phase II removed:
"error: can't open patch ...". Needs retargeting.

**Source.** "Seeing the Snakes",
<https://mazesofmenace.ai/seeing-snakes/> (rohitgandikota's
compiler-checked constants: 45 wrong values among 1,661 names, by that
team's count).

### C message coverage

**Detects.** C message texts that no string literal in `js/` contains,
which marks C branches the port has not written, whether or not any game
reaches them.

**How.** `scripts/c-message-coverage.mjs` runs each C file the recorder
links through the real preprocessor, collects the string arguments of
`pline()`, `You()` and the other message calls, keeps literals of 14 or
more characters, splits each at its `printf` conversions and searches for
the longest piece in `js/`. `docs/c-message-coverage.md` holds the result;
`scripts/c-message-exemptions.mjs` gives each accepted miss a reason.

**Run.** `node scripts/c-message-coverage.mjs [--check]`

**Status.** In CI (its test fails when the report is stale).

**Phase II.** Fails, for the same missing patch as the constants check.

**Source.** "Seeing the Snakes" (richie3366's `c-literal-coverage.py`).
The article's corrected run counted 239 of 4,075 C messages absent from our
port in October 2026.

### Charging a screen difference to the C function that prints it

**Detects.** The owner of a screen-only divergence. An RNG divergence names
its C caller through the RNG log's annotation; a screen difference names
nothing.

**How.** Match the first differing line of a screen against every C string
literal, and charge the divergence to the function that prints the matching
string. `scripts/mismatch-queue.mjs` already charges RNG divergences and
refusals to their owners, and `tools/coverage-map/rank.py` matches literals
of unexecuted lines against `js/`; neither matches a screen line.

**Status.** Idea only.

**Source.** "Seeing the Snakes" (richie3366's held-out proxy).

### Call-graph ranking of unported functions

**Detects.** C functions that have no port, ordered by how much play
reaches them.

**How.** `scripts/c-function-map.mjs` classifies every C function that has
no same-named JS function: ported under another name, recorded with
`note_unported()`, not ported by design, or missing, with verdicts for the
cases no rule settles in `scripts/c-function-verdicts.mjs`. The article's
version also ranks unported functions by call-graph distance from the main
turn loop, caller count and how often they roll dice or print; the ranking
part is not built.

**Run.** `node scripts/c-function-map.mjs`

**Status.** In CI (the classification's test); the ranking is an idea.

**Phase II.** Fails, for the same missing patch as the constants check.

**Source.** Our own classification; the ranking is from "Seeing the
Snakes" (richie3366).

### Call-graph edge diff

**Detects.** A call C makes that the port's function of the same name does
not, function by function. The article's example is `mount_steed()`, whose
C version calls about 45 functions; after renames it found six calls
missing from some ports, among them `test_move()` and `m_unleash()`.

**How.** Build the static call graph of the C source (from the
preprocessed source or clang's syntax tree) and of `js/`, map each JS
function to its C function (`scripts/c-function-map.mjs` and its verdicts
give the renamed ones), and list every edge C has and the port lacks. A raw
diff that ignores helpers and macros gave each hand port between 2,800 and
6,600 missing edges, so the useful version must resolve renames, macros and
code moved into callers.

**Status.** Idea only. `scripts/visibility-predicate.mjs` and
`scripts/column-zero-guard.mjs` (below) already pair C and JS functions by
name and compare a chosen set of calls.

**Source.** "Seeing the Snakes" (the organiser's own analysis).

### Keystroke-reachability agreement

**Detects.** A JS function that can wait for a key where C's cannot, or
the reverse. In the port such a function must be `async` or a generator,
and a mismatch shows up as a missed `--More--` or a key read too early.

**How.** Compute over the call graph which functions can reach a keystroke
read, once on the C source and once on `js/`, and fail where the two sets
disagree for functions of the same name. The article describes a
transpiler that makes this check on its own output.

**Status.** Idea only. `scripts/queued-output-calls.mjs` and
`scripts/discarded-promises.mjs` analyse the port's async structure but do
not compare it with C.

**Source.** "Seeing the Snakes" (NoahBPeterson's transpiler).

### Discarded promises

**Detects.** A call to an async function whose promise no caller awaits.
The callee runs only to its first pause, so its later effects happen out of
order or after the game has ended.

**How.** `scripts/discarded-promises.mjs` parses `js/` with acorn and lists
every statement-level call whose callee is async or returns a promise on
some path. `scripts/discarded-promise-allowlist.json` gives each accepted
call a reason, and the test fails on an unlisted call or a changed count.

**Run.** `node scripts/discarded-promises.mjs`

**Status.** In CI.

**Phase II.** Works: the script and its test passed.

**Source.** Our own work, built to find code that runs after
`nh_terminate()`. "Seeing the Snakes" describes the same check by
rohitgandikota (`tools/unawaited.mjs`) and daoa0601 (the type checker's
`no-floating-promises`).

### Namespace members and strict typing

**Detects.** A read of `ns.NAME` on an imported module that exports no such
name, which evaluates to `undefined` without an error. The article's
stricter forms also catch a function that C declares as returning a value
falling off its end: the organiser's port found eight commands returning
`undefined` where C returns `ECMD_OK`.

**How.** `scripts/check-namespace-members.mjs` imports each module and
checks every namespace member read against its exports. The stricter
forms are TypeScript or JSDoc checking with `noImplicitReturns`, an
exhaustive-switch check, and a ban on `any`.

**Run.** `npm run check:namespace-members`

**Status.** In CI; the stricter typing is an idea.

**Phase II.** Fails: the kit's `scripts/record-session.mjs` runs its
command line when imported, so the check prints that script's usage line
and exits 2.

**Source.** Our own work, cited in "Seeing the Snakes"; strict typing is
daoa0601's in that article.

### Duplicate symbols

**Detects.** A C function ported more than once. Of 13 duplicates found in
August 2026, three disagreed: `artifact_light()` had five copies whose null
checks differed, so one threw where C returns `FALSE` (`b4993fe2e`).

**How.** `scripts/check-duplicate-symbols.mjs` collects every top-level
definition in `js/` from comment-blanked source, folds case and
underscores, and prints each name defined more than once.

**Run.** `npm run check:duplicate-symbols`

**Status.** In CI (informational).

**Phase II.** Works: it exited 0.

**Source.** Our own work, cited in "Seeing the Snakes".

### Per-function sequence comparisons

**Detects.** A function whose port tests a different predicate, guard or
diagnostic than C's in the same position. For example, `minion.c`
`demon_talk()` tested `canseemon()` where C tests `canspotmon()`
(`39640fb17`), a swap that only a hero who senses an unseen monster at that
line would show.

**How.** Each script extracts one kind of call or test from every C
function and from the same-named JS function, in order, and fails where the
sequences differ and no reviewed exception covers it.

| Script | Compares | Phase II run |
| --- | --- | --- |
| `scripts/visibility-predicate.mjs` | `canspotmon()`, `canseemon()`, `sensemon()`, `cansee()`, `couldsee()`, `mon_visible()` and `flags.verbose` | Test fails: `display.c` `tmp_at()` now makes five `cansee()` tests to the port's two |
| `scripts/column-zero-guard.mjs` | Tests of a drawn column against zero or `isok()` around drawing calls | Test fails: `monmove.c` `postmov()` is new in the list |
| `scripts/front-pushed-lists.mjs` | Lists C builds by pushing onto the front, which the port must not append | Passes |
| `scripts/glyph-read-sites.mjs` | Which of a square's two glyphs (remembered or displayed) each function reads | Passes |
| `scripts/message-location.mjs` | Whether each message carries a map location where C's `pline` variant gives one | Fails: missing patch |
| `scripts/c-diagnostic-markers.mjs` | `impossible()` and `panic()` calls a ported function drops without a `note_unported()` marker | Fails: missing patch |

**Run.** `node --test scripts/<name>.test.mjs`; most scripts also print
their findings when run directly.

**Status.** In CI.

**Phase II.** The first two fail because the C changed, which is what they
are for: each failure names a function to compare with `f08b2abe`. The last
two need `scripts/recorder-headers.mjs` retargeted.

**Source.** Our own work.

### Convention checks

**Detects.** The return of a defect that comes from a convention the port
follows in many places, such as a value held in another type than C's or a
C value kept in two places. AGENTS.md, "Fix a repeated defect at its
source", requires one when three or more sites share the convention.

**How.** Each check scans `js/` for the convention's shape and fails on a
new site. A check that allows exceptions pins their count, and fails when
the count changes in either direction (`scripts/exception-count.mjs`).

| Check | Convention |
| --- | --- |
| `scripts/yn-answer-type.test.mjs` | A yes/no answer compared with a key code instead of a one-character string |
| `scripts/key-char-type.test.mjs` (`key-char-range-tests.mjs`) | A one-sided range test on a key byte, which differs from C's signed `char` above 0x7F |
| `scripts/cmdq-key-type.test.mjs` | A queued command key read as a string, where C's queue holds a `char` |
| `scripts/youprop-reads.test.mjs` | A hero property test spelled out instead of through `js/youprop.js` |
| `scripts/you-feel-literal.test.mjs` | A hand-written "You feel" instead of `youFeel()`, which C's `You_feel()` turns into "You dream that you feel" |
| `scripts/random-source.test.mjs` | A caller building its own partial set of random functions |
| `scripts/separator-stripping.test.mjs` | A hand-written stand-in for `hacklib.c` `fuzzymatch()` |
| `scripts/room-index-lookup.test.mjs` | Indexing the room array outside the files that build it |
| `scripts/svc-context-state.test.mjs`, `flags-state`, `iflags-state` and `program-state` (`state-field-uses.mjs`) | A struct field read before any write, where `undefined` and C's zero differ |
| `scripts/boolean-narrowing.test.mjs` | A value stored into C's `boolean`, a `schar`, without keeping only its low byte; the sites came from `clang -Wimplicit-int-conversion` over the recorder's source |

**Run.** `node --test scripts/<name>.test.mjs`

**Status.** In CI.

**Phase II.** All listed tests passed.

**Source.** Our own work.

### Pinned gap lists

**Detects.** A new place where the port departs from C on purpose, added
without a decision: a skipped C call, a throw where C reports and carries
on, a queued report, an unported file.

**How.** Each list names every accepted gap with a reason and a count, and
its test fails when `js/` gains or loses one. `scripts/deliberate-gaps.mjs`
classifies the lists and `docs/testing.md`, "Deliberate gaps", summarizes
them.

| List | Gap |
| --- | --- |
| `scripts/skipped-call-reasons.mjs` | `note_unported()` calls (17 calls under 8 labels) |
| `scripts/throw-site-list.json` | Throws in `js/` by class |
| `scripts/discarded-promise-allowlist.json` | Discarded promises |
| `scripts/queued-output-calls.test.mjs`, `level-difficulty-steps.test.mjs` | Synchronous callers that queue output |
| `scripts/impossible-sites.test.mjs`, `note-unported-stale.test.mjs` | Internal-error sites and stale markers |
| `scripts/not-ported-by-design.mjs`, `c-message-exemptions.mjs` | Unported C files and missing messages, each with Vincent's approval |

**Run.** `node scripts/deliberate-gaps.mjs`; `node --test` on each list's
test.

**Status.** In CI.

**Phase II.** Works: `deliberate-gaps.mjs`, `skipped-call-reasons.mjs`,
`throw-sites.mjs` and their tests passed.

**Source.** Our own work.

### Generated tables from source

**Detects.** A large fixed table (monsters, objects, options, symbols,
extended commands, help text) that differs from the C or Lua source,
whether copied wrongly or left behind when the source changed.

**How.** A `scripts/generate-*.mjs` script produces the JavaScript table
deterministically from the source, and its `--check` form fails when the
committed table differs from fresh output.

**Run.** `npm run check:<name>` (18 of the `check:` scripts in `package.json`)

**Status.** In CI.

**Phase II.** Fails as designed. 16 of the 18 refuse to run because they
pin the Phase I source: "expected NetHack source 16ff5911...; found
f08b2abe". `check:lua-load-errors` looks for the Phase I Lua tree
(`nethack-c/recorder/lib/lua-5.4.8/src`), which the Phase II build no longer
has. `scripts/instance-globals.test.mjs` fails on a new field
(`gp.pending_terrain_effects`). Only `check:dat-files` passed. Each
generator needs its pin moved and its output regenerated, which changes
`js/`.

**Source.** Our own work; "Seeing the Snakes" notes that nearly every strong
entry extracts its tables with the C preprocessor or a small C program.

### Reference-delta audit

**Detects.** Port code that still follows the Phase I C where the Phase II C
changed.

**How.** List every C function whose body differs between `16ff5911` and
`f08b2abe` (from `git diff` of `nethack-c/upstream` and function extents
from `scripts/c-functions.mjs`), map each one to its JS function through
`scripts/c-function-map.mjs`, and rank them by how much play reaches them
in the coverage map. Each entry is then compared with the new C, and
`phase2/BUGFIXES.md` explains the intent of most changes.

**Status.** Built: `tools/reference-delta/audit.mjs` (README beside it)
attributes every changed line to its unit, excludes header comments,
comment-only changes and code the Unix tty build drops, and classifies the
rest from `tools/reference-delta/verdicts.mjs`; `audit.txt` is its output.
It does not rank units by coverage.

**Phase II.** New in Phase II.

**Source.** Our own idea.

## Coverage

These techniques measure what a set of games executes, to find the code no
comparison has checked.

### C and Lua coverage map

**Detects.** C and Lua lines that no recorded game executes, and so code
whose port no replay has compared with C. In Phase I the map of 52,492
games covered 91.47% of 135,136 gameplay lines (14 November 2026), and the
standing rule was to aim new batches and recipes at the rest.

**How.** `tools/instrumented-recorder/build.sh coverage` builds a recorder
with clang source-based coverage and a Lua line counter.
`tools/coverage-map/covrun.mjs` records each game again through it, and
`analyze.py`, `rank.py` and `luacov-analyze.py` turn the profiles into
per-file, per-function and per-Lua-file tables of unexecuted lines, with a
category for code judged input cannot reach.

**Run.** `tools/coverage-map/README.md`.

**Status.** Manual (moved from `.cache/lead/cov/` in this change).

**Phase II.** Works. Built on `f08b2abe` for the 33 sessions directly under
`sessions/`: 62,094 of 158,157 gameplay lines (39.3%), Lua 5,587 of 10,340
(54.0%). The category rules were audited against the Phase I source and
need auditing again; the Phase I store and its incremental updater stay in
`.cache/lead/cov/`.

**Source.** Our own work.

### Port coverage

**Detects.** Lines in `js/` that neither the tests nor the fixed sessions
execute. It does not report a percentage or fail on anything, because
execution is not checking: a test once gave `js/zap.js:599` full coverage
while asserting the inverse of C's `!rn2(3)`.

**How.** `scripts/coverage-report.mjs` runs the test suite and the scorer
under V8 coverage. `scripts/replay-coverage.mjs` records, for one pinned
session, which blocks of chosen functions ran.

**Run.** `npm run coverage-report`; `node scripts/replay-coverage.mjs --sha
<commit> --session <file> --target js/<file>.js:<function>`

**Status.** Manual (`coverage.yml` runs by hand).

**Phase II.** `replay-coverage.mjs` works: on `seed0004-feeding-pony` it
reported `js/hack.js` `domove` executed 399 times. The full report was not
run; its test passed.

**Source.** Our own work.

### Coverage-directed recipes and batches

**Detects.** Deviations in the C code the coverage map shows unexecuted.

**How.** Rank unexecuted functions, write a recipe or a generator family
that reaches each, record it in C and replay it. `.cache/lead/covrecipes/`,
`gapsort/` and `targets2-tools/` to `targets5-tools/` hold the Phase I
rounds, including probes that classified unexecuted sites as reachable or
not. `tools/synthetic/generators/coverage-directed.mjs` (on
`p2-synthetic`) generates batch 14's coverage-directed families.

**Status.** Uncommitted rounds, left in `.cache/` because each targeted one
map's line numbers; the generator is being committed with
`tools/synthetic/`.

**Phase II.** Needs a Phase II map of the whole corpus first.

**Source.** Our own work.

### Saturation estimate

**Detects.** Whether more games from the same generators would still reach
new code. In Phase I, a Chao2 estimate over half-batch samples put the
generators' reach at about 118,300 lines against 113,100 observed.

**How.** `.cache/lead/cov/tools/chao.py` counts lines seen in exactly one
and exactly two sample groups.

**Status.** Uncommitted, and left in `.cache/`: it reads the Phase I
batch-sample groups.

**Source.** Our own work.

## Review

These techniques compare the port with C by reading both.

### Source review of unexecuted lines

**Detects.** Deviations in code no recording executes, which only reading
can reach. Round 1 reviewed 1,195 unexecuted lines in `shk.c`, `trap.c`,
`uhitm.c` and `zap.c` in about an hour and a half and found three proven
defects, among them blindness tested without `!BBlinded` at four sites.

**How.** Reviewers took each block of unexecuted gameplay lines from the
coverage map, compared it with the port branch by branch, and classified
it in a ledger. A difference counted only when a C recording or a
constructed-state test proved it. A blind second review re-decided the 517
verdicts that rested on one reading without seeing them, and found 81 rows
proven reachable among them and six port defects.

**Run.** `docs/source-review/README.md`.

**Status.** Manual; the ledgers are committed.

**Phase II.** Needs retargeting. The ledgers name lines of the Phase I
source and its coverage map; a new review needs a Phase II map.

**Source.** Our own work. "Seeing the Snakes" describes daoa0601's
per-file audits, below.

### Test-first per-file audits with a second reviewer

**Detects.** Deviations in a C file the corpus barely runs, such as RNG
draws and messages in the wrong order: C prints the familiar-level message
before the quest leader's summons, so its random draws come in another
order.

**How.** An agent audits one C file against the port, every fix comes with
a test that fails before it, and a second model reviews each fix against
the C. It differs from our source review in taking a whole file rather than
its unexecuted lines.

**Status.** Idea only as a per-file practice. `.agents/review.md` defines
the project's correctness review of a change.

**Source.** "Seeing the Snakes" (daoa0601).

### Focused audits

**Detects.** One class of defect across the whole port, found by reading
rather than by a scan.

**How.** An agent reads every site of one kind and reports each finding
with its evidence. Examples in `.cache/lead/`: `utf8-audit/findings.md`
(ways the UTF-8 key-encoding defect could return, 12 November 2026),
`randsrc-review-notes/` (every injected random source),
`reports/2026-11-13/` (the function map's verdicts, the message exemptions
and the diagnostic markers), `cov/category-audit.md` (the coverage map's
category rules) and `cleanup/SCAN.md` (dead code and stale tests). A
finding that holds becomes a fix and often a convention check.

**Status.** Uncommitted. Each audit is a record of one review, so it stays
in `.cache/`; the checks it led to are committed.

**Source.** Our own work.

## Proof

These techniques establish equality for every input rather than for the
inputs tried.

### Source-pinned tests

**Detects.** A pure function, one with no random-number call, output or
state change, that returns a different value from C's.

**How.** AGENTS.md requires a test for every pure function that pins its
result to values read from the C source.

**Status.** In CI.

**Phase II.** Tests pinned to NetHack 5.0.0 are retired; a pinned value
that the Phase II C changed must be read again.

**Source.** Our own work.

### Formal equivalence proofs of RNG primitives

**Detects.** Any input in a stated domain, and any random sequence, on
which a small function returns a different value, consumes a different
number of draws or logs differently from C.

**How.** A symbolic executor for C (working from clang's syntax tree) and
one for JavaScript share an abstract random stream, and Z3 proves the two
sides equal. daoa0601 proved ten functions this way (`rn2`, `rnd`, `rn1`,
`rnl`, `d`, `rne`, `rnz`, the display RNG and two distance functions),
checked that mutated versions fail the proof, and asked the solver whether
each of about 2,353 RNG call sites keeps its arguments in the proved
domain.

**Status.** Idea only.

**Phase II.** The kit fixes the canonical RNG log format
(`phase2/README.md`, `observation.rng`), which such a proof would cover.

**Source.** "Seeing the Snakes" (daoa0601).

## Sources

- "Seeing the Snakes", David Bau, 25 October 2026,
  <https://mazesofmenace.ai/seeing-snakes/>.
- "Hunting Zombies", David Bau, 16 July 2026,
  <https://mazesofmenace.ai/hunting-zombies/>.
- "The Teleport Contest (and Dealing With LLM Religion)", 6 May 2026,
  <https://mazesofmenace.ai/announcement/>: the replay method itself.

The site's index page links neither of the first two articles, so other
technique articles may exist. Other contestants' methods are described here
only as the organiser published them.
