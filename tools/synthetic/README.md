# Synthetic test cases

These tools generate games, record them with the Phase II C recorder, replay
each recording through the port, and tally what matched. A mismatch points at
behavior the fixed sessions and recipes do not show. A generated batch is test
data: fix each mismatch from the C source or the kit's specifications, never
by special-casing a game (AGENTS.md, "Synthetic test cases").

The tools were written during Phase I as untracked files under
`.cache/c-diff-b*/tools/` and `.cache/bot2/tools/`, and were moved here on
28 November 2026. Each generator is named for the behavior its games
exercise. The Phase I batch number survives only as provenance, in
`batches.json` and in "Generators and the batches they produced" below.

## Batch runs

Run every command from a batch directory of your own, such as
`.cache/synth/<name>/` in this checkout; git ignores `.cache/`. The tools
resolve `--games`, `--results` and `--out` against that directory (or
`SYNTH_DIR`) and write `recipes/`, `recordings/`, `tmp/`, `results.jsonl` and
`run-log.jsonl` there. Keep the directory path short: NetHack ignores an
environment value over 128 bytes, and the recorder's `HOME` sits under
`<batch dir>/tmp/`.

1. Build the recorder once per checkout:

   ```
   bash nethack-c/build-recorder.sh
   ```

2. Generate the games. Every generator takes `--count`, `--seed` and
   `--out`; most also take `--prefix`, `--start`, `--families` and
   `--weights`. Use a new seed for new games.

   ```
   T=../../tools/synthetic
   node $T/generators/display-only.mjs --count 100 --seed 2026112901 --prefix d1- --out inputs/games.jsonl
   python3 $T/hazards.py inputs/games.jsonl
   ```

3. Record and replay. `run.mjs` runs `--jobs` workers (default 4). Each
   worker records one game in C, replays it in the port and, for a failing
   game, replays it again to locate the first divergence. The run resumes
   where it stopped: it skips every game already in the results file.

   ```
   node $T/run.mjs --games inputs/games.jsonl --results results.jsonl --jobs 4
   ```

4. Tally. `tally.mjs` prints the screens and RNG calls matched per family,
   and with `--games` per game; it keeps tool failures apart from port
   results. `agg.mjs` groups the failing games by first mismatch, and
   `family-groups.mjs` counts the groups per family.

   ```
   node $T/tally.mjs --games
   node $T/agg.mjs --results results.jsonl --out summary.json
   node $T/family-groups.mjs .
   ```

5. Replay the same recordings against a newer port without recording again:

   ```
   JS_ONLY=1 node $T/run.mjs --results results-<commit>.jsonl
   ```

   `REPO=<worktree>` replays another checkout's `js/` with these tools.

Run more than a few hundred games on the cloud VMs (see "Cloud runs").

### Tool checks

- `node rerecord-check.mjs --jobs 4 <recording>...` re-records each
  recording from its own keys, several at once, each in its own install
  copy, and compares the files byte for byte. A difference means the
  recording cannot be reproduced: a tool defect, or C output that varies
  between runs (see "Hazards"). Neither is a port defect.
- `node score-metrics.mjs --check <recording>...` compares the counts the
  replay reports with those of the judge's own runner
  (`frozen/ps_test_runner.mjs --worker-session`).
- `node regenerate.mjs [id...]` regenerates the Phase I batches listed in
  `batches.json` and compares each with its recorded SHA-256.
- `node --test scripts/synthetic-tools.test.mjs` runs the focused tests.

## Recording

`recorder.mjs` holds what every recording shares.

- **The kit's recorder.** A scripted game is recorded by
  `record-session.mjs` here, and a bot game by `bot/play.mjs` or
  `strong-bot/play.mjs`. All three run the kit's
  `scripts/record-session.mjs`, which exports nothing and cannot take its
  keys from a bot. `loadKitRecorder()` reads that script, applies the edits
  in `KIT_EDITS`, writes the result to the temporary directory and imports
  it. Each edit must match exactly once, so a changed kit fails loudly. The
  edits do three things:
  - `recordSegment()` takes a `controller`. After the segment's scripted
    keys, each key comes from `controller.decide(step)`, which returns
    `{key}` or `{stop}`.
  - `recordSegment()` waits for its marker queue to drain before it
    returns (next item).
  - `main()` is exported instead of run.
- **The final capture.** The kit's `recordSegment()` resolves as soon as
  the game process closes. The marker that `nh_terminate()` emits after
  the last key can still be in the queue, so the kit drops the last step
  of a game that exits by itself (a save, a death, a quit) whenever the
  close wins the race. On 29 November, `rerecord-check.mjs --verbatim`
  re-recorded the 16 pilot games with such a segment, from their own keys,
  with the unedited kit: 13 of the 17 exited segments came back one step
  short, the other 4 kept the step, and every earlier step matched. In two
  bot games recorded on 28 November, 2 of 4 saved segments were short. With
  the drain, all of them re-record byte for byte. Without it, a scripted
  game that ends early would also lose a key it read ("Early end"). The
  judge's recordings may lack that step for the same reason; the comparison
  counts only C's screens, so a missing final C screen costs the port
  nothing.
- **Install copies.** Recordings that share an install directory overwrite
  each other's level, lock and save files. `withPrivateInstall()` copies
  `nethack-c/recorder/install/games/lib/nethackdir` for each recording
  into `.cache/synthetic-install/` (`SYNTH_INSTALL_TMP` overrides it).
  The kit's recorder then runs with `NETHACK_INSTALL` and `NETHACK_BINARY`
  pointing at that copy, and removes it afterwards. A copy whose path is
  over 128 bytes is refused.
- **Time zone.** A Phase II segment carries `tzOffset`, the minutes to add
  to the local time to obtain UTC. The recorder plays a segment that has
  one in that fixed zone, so a recording does not depend on the season it
  is made in. A generated segment without `tzOffset` is recorded at 240
  (UTC-4, New York's daylight time), and the recording keeps the value. Any
  fixed value would do for C. 240 was chosen when the replay read every
  fixed datetime as New York daylight time (`js/calendar.js`
  `JUDGE_RECORDER_IS_DST`). The replay now launches each segment in its
  own `tzOffset` zone (see "Replay and tally"), so any value replays
  correctly. `SYNTH_TZ_OFFSET` sets another value.
- **Early end.** The kit's recorder stops quietly when C's game ends before
  it has read every scripted key, and it keeps the planned moves.
  `worker.mjs` cuts each such segment's moves to the keys C read (the steps
  less one), records the cut in `earlyEnd`, and rewrites the recording and
  recipe. A bot stops sending keys when the game exits, so its moves are
  already the keys C read.
- **Keys.** The kit writes each key as one byte (`latin1`) and maps CR to
  LF, as the judge's tty does. A bot's keys take the same path.

### Hazards

`hazards.py <games.jsonl>` checks a games file for the inputs that broke
Phase I recordings:

- loading `Val-goal` twice in one game makes C fail (a `place_object()`
  "off map" impossible());
- a farlook at a symbol equal to `S_pet_override` loops forever in C's
  `do_screen_description()`.

Debug mode's timeout list prints heap addresses
(`rot_corpse(0x588f4a7d3160)`), which differ between two recordings of the
same game, so no port can match that screen (see "Pilot").

An rc `boulder:I` stops every bot wish, and unbinding `m` breaks the bot's
moves; no generator writes either.

## Replay and tally

- `js-replay.mjs <recording> <workspace>` replays a recording in a scoring
  workspace, a copy of `js/` and `frozen/` with the frozen files laid over
  `js/`, through `scripts/diff-fresh.mjs` `runJsSession()`, which calls
  `runSegmentStrict()` in `js/jsmain.js` for each segment. It reports the
  first mismatch (RNG, screen, cursor or animation frame) and the judge's
  matched and total counts (`score-metrics.mjs`). C prints the recorder's
  temporary `HOME` in the options help and the rc-error summary, so the replay substitutes the
  port's path (`js/cfgfiles.js` `RECORDER_HOME`) where that turns a
  mismatch into a match, and the row is marked `hostAffected`. C draws
  DECgraphics symbols as ASCII inside shift-out spans, so the replay first
  translates every span of C's screens and animation frames to the
  port's Unicode (`dec-screens.mjs`, with `scripts/phase2-replay.mjs`
  `translateDecSpans()`), as the judge's runner does.
- `js-diag.mjs` replays a failing game a second time, in a workspace whose
  `js/rng.js` records the stack at the first differing RNG call, and
  reports the JavaScript site, any crash, and the `note_unported()` labels
  the game reached.
- A result row's `status` is `pass`, `hostOnly` (a pass after host
  substitution), `fail` (with `failKind`), `crash` or `refusal` when the
  port was compared. It is a tool failure when it is `cfail` (no recording:
  the recorder or the bot failed or timed out), `workerError`,
  `jsRunnerError` or `jsTimeout`. `tally.mjs` counts the matched screens
  and RNG calls only over compared games.
- `screen-diffs.mjs <recording>` lists every screen the port draws
  differently from C. `bot-stats.mjs` and `game-stats.mjs` summarize bot
  play and a games file.

The replay uses `runSegmentStrict()`, the Phase I entry point, and does
not go through `phase2-adapter.mjs`. The checked-in `runSegmentStrict()`
drops a segment's `tzOffset`, so the port would read every datetime as New
York time and a winter game's clock would be an hour off C's.
`replay-workspaces.mjs` therefore edits each scoring workspace's copy of
`js/jsmain.js` (never the repository's) to pass `tzOffset` on to
`NethackGame`, as the adapter does, and `js-replay.mjs` and `js-diag.mjs`
both pass it through `scripts/diff-fresh.mjs` `phase2LaunchFields()`. If
`js/jsmain.js` changes so that the edit's anchor no longer matches, the
workspace setup throws and `scripts/synthetic-tools.test.mjs` fails.

## Reducing a failing game

`reduce.mjs` shrinks a failing game to a smaller one that fails the same
way, by delta debugging over its keys (Zeller and Hildebrandt, 2002, the
`ddmin` algorithm). It records C, so run it on a Linux cloud VM, from the
batch directory, after `run.mjs`:

```
node $T/reduce.mjs --per-group 2 --limit 10 --jobs 50
node $T/reduce.mjs --ids vc-00003,ll-00007 --jobs 50
node $T/reduce.mjs --out reduce-corpus ../../recordings/synthetic/<name>.session.json
```

Without names, it takes the failing games of `results.jsonl` (not the
tool failures), up to `--per-group` from each `agg.mjs` group, largest
groups first, at most `--limit` games. For each game it does the following:

1. **Freeze.** The recording's launch fields and keys become a scripted
   recipe. A bot game's recording holds the keys the bot sent, so the
   reduced game replays without the bot.
2. **Group key.** It replays the original recording in the port (no C) and
   takes the row's group key (`group-key.mjs`, the key `agg.mjs` groups by).
3. **Cut.** It drops the keys after the first mismatch: the segments after
   it, and in its segment the keys after the one that led to the
   mismatching step. Probe 0 records the cut game. If that game is not in
   the same group, the game is reported as "cut game does not reproduce"
   and left alone.
4. **ddmin.** The units are the tokens of `lib.mjs` `tokenize()` (an
   extended command, a count with its command or a spaced text answer is
   one unit), plus an empty marker at the start of each segment, so that a
   trailing segment can be dropped. Each probe records the candidate in C
   and replays it in the port through `worker.mjs`, as `run.mjs` does. A
   probe fails, and is kept, when its first mismatch has the original's
   group key; the step can move, since deleting keys shifts the
   random-number stream. A kept probe is cut again at its own first
   mismatch. A round's candidates (the subsets, then the complements) run
   in waves of `--wave` (16) probes, and the round takes the first failing
   candidate in that order. The empty game is tried first.
5. **Check.** The reduced game is recorded once more; its recording and row
   are kept, and a game whose final recording does not fail the same way is
   reported as such.

Each game's directory under `--out` (`reduce/`) holds
`original.session.json`, `original-row.json`, `reduced.session.json`,
`reduced-recording.session.json`, `reduced-row.json` and `probes.jsonl` (a
line per probe: keys per segment, status, group key, time).
`summary.jsonl` holds a line per game: the key counts per segment of the
original, the cut and the reduced game, the probes run and answered from
the cache, the wall time, and whether the result is 1-minimal (deleting any
one unit loses the failure) or `--max-probes` (300) stopped the search.
At the end the reducer lists, for each group, how many of its games
reduced to distinct key sequences.

- The predicate is the group key, not the screen. A reduced game can reach
  the same group by another path than its original; read its first
  mismatch before taking it as the original's cause.
- Probes of a game that has a `configfile_path` each get their own
  directory under `/tmp/nhrc/`, of the same length (`probeConfigPath()`),
  since `worker.mjs` empties a game's HOME before recording and C prints
  the path. Probe 0 checks that the change keeps the group.
- `--probe-timeout` (180 s) bounds each probe's recording and each replay.
  A probe that times out or fails to record counts as not failing.
- `node --test scripts/synthetic-tools.test.mjs` tests the pure parts
  (`ddmin.mjs`, `group-key.mjs`).

### First reductions

On 10 December 2026 (PST), cloud run `reduce-smoke-b98ad0b9` recorded 48
new games at `b98ad0b9`, 8 from each of six generators (`interface-probes`,
`rc-options`, `display-only`, `bot-vault-castle`, `level-loading`,
`bot-late-game`; seeds 2026121101 to 2026121106). Its replays failed
(`js-replay.mjs` was broken; fixed in the next commit), so the 48
recordings were replayed again on the development machine with
`JS_ONLY=1`: 31 matched and 17 failed. Six of the failures are the
`interface-probes` games' config-error count, which names the recorder's
temporary HOME on the VM and so cannot match off it. Of the other 11, the
10 in multi-game groups or with long prefixes were reduced on one
60-vCPU VM with `--jobs 56 --max-probes 300` (runs
`reduce-proof-457a82a7` and `reduce-proof2-c3e2a9c7`; the first reduced 5
games and then hung on a ddmin loop, which `c3e2a9c7` fixed). All are
bot games; every first mismatch is a map glyph that C draws in ASCII and
the port in a DEC or Unicode symbol, at segment 0.

| Game | Group (map glyph, C vs JS) | Keys: original | after cut | reduced | Probes | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `rc-00006` | `{` vs `π` | 1,595 | 39 | 7 | 29 | 25 |
| `lg-00003` | `{` vs `π` | 2,900 | 237 | 17 | 106 | 45 |
| `vc-00006` | `{` vs `π` | 2,790 | 161 | 94 | 141 | 49 |
| `ll-00005` | `` ` `` vs `◆` | 1,001 | 174 | 11 | 92 | 38 |
| `ll-00008` | `` ` `` vs `◆` | 1,239 | 71 | 57 | 76 | 39 |
| `lg-00001` | `` ` `` vs `◆` | 3,496 | 190 | 62 | 64 | 40 |
| `vc-00008` | `` ` `` vs `◆` | 1,905 | 218 | 206 | 302 | 58 |
| `rc-00007` | `g` vs `±` | 594 | 61 | 57 | 79 | 30 |
| `lg-00007` | `g` vs `±` | 2,195 | 734 | 7 | 103 | 49 |
| `ll-00007` | `\|` vs `≠` | 790 | 146 | 13 | 67 | 28 |

Nine reductions are 1-minimal; `vc-00008` stopped at its probe budget.
Each reduced game, recorded once more, failed in its group. The probes
counted include probe 0 and the final recording; the cache answered 2 to
102 more per game. Each run reduced its five games in under a minute of
command time.

**The ten failures are not port failures.** Every one of these games sets
`symset:DECgraphics`, and at each first mismatch C draws the cell inside a
shift-out span (`\x0e`): `` ` ``, `{`, `g` and `|` are the DEC line-drawing
set's diamond, pi, plus-minus and not-equal, which the port draws in
Unicode. `js-replay.mjs` compared through `frozen/screen-decode.mjs`, which
translates only part of the DEC set. Since `a3cf49d2` it first translates
every span of C's screens and animation frames with
`scripts/phase2-replay.mjs` `translateDecSpans()` (`dec-screens.mjs`), as
the judge's runner does.

Replayed again with that fix (`JS_ONLY=1`), the port matches 40 of the 48
games (before: 31) and all 10 reduced games. None of the 8 failures left
is a port failure:

- The six `interface-probes` games fail off the VM only: their config-error
  count names the recorder's HOME under the VM's batch directory. Replayed
  on a VM at that path (run `reduce-proof3-a3cf49d2`), all six are
  `hostOnly`.
- `vc-00008` differed at segment 0, step 381, where C prints "It is
  nighttime." and the port "It is the midnight hour.": `js-replay.mjs`
  dropped the segment's `tzOffset` of 240 and read the December datetime as
  New York winter time. `phase2-replay.mjs`, which honours it, matches every
  strict screen and PRNG call. Since the replay passes `tzOffset` (see
  "Replay and tally"), `vc-00008` passes with all 1,906 screens and 84,369
  PRNG calls matched, and it was the only one of the 48 results to change.
- `ll-00005` differs at segment 1, step 0: C restores a saved game (its
  first PRNG calls are `shuffle()` in `nhlib.lua`, "welcome back") where the
  port starts a new one (`randomize_gem_colors()`, `o_init.c`). The
  recording does not reproduce: `rerecord-check.mjs` and four scripted
  cuts of it (run `reduce-cuts-a3cf49d2`) all start a new game in segment
  1, and the port matches all four. The bot recorder left a save at the end
  of segment 0 that a scripted recording of the same keys does not; why was
  not traced.

The reductions still show what the reducer does: the 10 games gave 10
distinct reduced games, each a short way to put such a glyph on the map,
such as a level teleport through the `^V` menu (`^V?` then a level letter;
`rc-00006`, `lg-00007`, `lg-00001`, `rc-00007`) or a debug-mode wish for
terrain (`^W` then `pool`, `iron bars` or `chaotic altar`; `ll-00005`,
`ll-00007`, `lg-00003`). Probes that showed the artefact on another glyph
fell in another group and were rejected (`vc-00006`, `rc-00007`,
`lg-00007`). The results are in
`.cache/lead/cloud/runs/reduce-proof2-c3e2a9c7/out/reduce/` of the main
checkout and, for the first run, in
`gs://vtjeng-teleport-replays/runs/reduce-proof-457a82a7/result/salvaged-out-reduce.tgz`.

## Bots

A bot game (`"bot": true`) gives each segment a key budget, a mode and
options instead of keys. `bot/play.mjs` reads C's screen at every input
boundary and chooses the next key from it and from its own seeded PRNG, so
a game replays identically for the same specification and recorder. It
installs these modules in order; each wraps the hooks of those before it
for its own families:

| Module | Families it plays |
| --- | --- |
| `bot/play.mjs` | explore and dive play, items, shops, places, magic and debug-mode kits |
| `bot/late-game.mjs` | deep, poly, gods, artifacts, hazards, tools |
| `bot/save-restore.mjs` | saveload, revisit, bones, menus, town, gadgets, roam |
| `bot/vault-castle.mjs` | vault, wizard, castle, spells, polyplay, shopbill, elbereth, wander |
| `bot/depth.mjs` | descent, quest, minetown, polydeep, kits, spellmind, steed |
| `bot/rc-options.mjs` | rcopts, rcerrors, optlive, terrainx: debug-mode set-up, then probes |
| `bot/command-probes.mjs` | the `seq` probe: a list of agenda steps written by the generator |
| `bot/raw-keys.mjs` | `raw` and `ans` steps inside a `seq` |
| `bot/directed.mjs` | the coverage-directed family names, and `fwd` directions |
| `bot/saved-games.mjs` | the saved-game menu and the name prompt of a nameless segment |
| `bot/long-natural.mjs` | `long22` mode: a longer-lived explorer for normal play |
| `bot/display-probes.mjs` | display-only probes between `long22` play |
| `bot/interface-probes.mjs` | interface probes on the display-probe machinery |

`strong-bot/` is a separate, stronger player (`strong-bot/bot.mjs`) with its
own recorder (`strong-bot/play.mjs`), screen reader (`screen.mjs`) and
static monster table (`mondata.json`, written by `mkmondata.mjs` from the
port's `js/monsters.js`). Run its games with
`SYNTH_BOT=strong-bot/play.mjs node run.mjs`. `strong-bot/lifescan.mjs`
measures each life from C's screens.

## Generators and the batches they produced

`batches.json` records, for each Phase I batch, the generator, its exact
arguments, the commit whose `js/posixregex.js` it used (`regexCommit`, for the
coverage-directed batches only), the game count, the SHA-256 of the games file and the `.cache` file it came
from. `node regenerate.mjs` reproduces 23 of the 25 entries byte for byte
(checked 28 November 2026); the other two have no recorded hash, as each
entry's `note` explains.

The coverage-directed generators drop rc lines (regexes,
highlight rules and others) that C would reject, so that C does not stop on
its "N errors" summary and leave the bot playing blind. They decide with the
port's regex engine, standing in for glibc `regcomp()`: `--regex-js`
(default: this checkout's `js/posixregex.js`). Their output therefore
changes when that engine does. `regenerate.mjs` extracts each batch's
`regexCommit` with `git archive`. Each also takes
`--coverage-map <coverage-functions.json>`, which narrows each family's
target list for `--targets-out`; the games do not depend on it.

"Phase II" says which families have run under the Phase II recorder:
"piloted" in the 50-game pilot, "smoked" in the 84-game smoke test (both
under "Pilot"). Every generator has now run; a family not named in its row
has not.

### `generators/session-keys.mjs`: scripted keys from the fixed sessions

Scripted games (no bot) built from the keys of the fixed sessions'
segments (`generators/data/session-sources.json`): `verbatim` replays a
segment's keys, `tsplice` splices two, and `tmarkov` draws keys from an
order-2 Markov chain over all of them. Each game gets a new seed, date,
character and options. `--deep-share <p>` makes that share of games `deep`:
debug-mode dives that wish for items and create monsters named in
`generators/data/wish-names.json`. A tenth of the games have two segments.

| Entry | Batches | Arguments | Games | Phase II |
| --- | --- | --- | ---: | --- |
| `session-keys` | 1 (`.cache/c-diff`) | `--count 5000 --seed 20261031` | 5,000 | piloted |
| `session-keys-reseed-a` | 2 (`.cache/c-diff-b2`) | `--count 5000 --seed 20261101` | 5,000 | as batch 1 |
| `session-keys-reseed-b` | 3 (`.cache/c-diff-b3`) | `--count 5000 --seed 20261102` | 5,000 | as batch 1 |
| `wizard-deep-dive` | 4 (`.cache/c-diff-b4`) | `--count 5000 --deep-share 0.8`, seed unknown | 5,000 | smoked (`deep`, 3 games) |

The source and name files were made from the Phase I sessions
(`session-sources.mjs`, `wish-names.mjs` rebuild them). Rebuilding them
from the Phase II sessions changes every game these seeds give.

### Bot generators, one per behavior

Each writes bot games whose families run in equal, interleaved shares.

| Generator | Batch | Families: what the games exercise | Arguments | Games | Phase II |
| --- | --- | --- | --- | ---: | --- |
| `bot-long-play.mjs` | 5 | `long` play, `saverestore` chains with bones, rc-heavy `options`, special `calendar` dates; no debug mode | `--count 3000 --seed 20261105` | 3,000 | smoked (all four) |
| `bot-active-play.mjs` | 6 | `items` use, `shops`, `places` (fountains, altars, thrones, sinks, the Mines), `magic`, debug-mode `wizard` kits (riding, digging, traps, terrain) | `--count 3000 --seed 20261106` | 3,000 | piloted (all five) |
| `bot-late-game.mjs` | 7 | `deep` (Medusa to the Planes), `poly`, `gods`, `artifacts`, `hazards`, `tools`, in debug mode | `--count 3000 --seed 20261107` | 3,000 | smoked (all six) |
| `bot-save-restore.mjs` | 8 | `saveload`, `revisit`, `bones`, `menus`, `town` (Minetown), `gadgets`, `roam` | `--count 3000 --seed 20261108` | 3,000 | smoked (all seven) |
| `bot-vault-castle.mjs` | 9 | `vault` guard, the `wizard` of Yendor, the `castle` drawbridge, `spells`, `polyplay`, `shopbill`, `elbereth`, `wander`, with the judge's display options | `--count 3000 --seed 20261109` | 3,000 | smoked (all eight) |
| `bot-depth.mjs` | 10 | `descent`, `quest`, `minetown` billing, `polydeep`, `kits`, `spellmind`, `steed`, played for real at depth | `--count 3000 --seed 20261110` | 3,000 | smoked (all seven) |
| `bot-long-natural.mjs` | 22 (pilot round r2) | long normal-mode games (`long22-*`), a third boosted in debug mode (`boost22-*`) | `--count 50 --seed 2026220202 --prefix r2- --keys 8000:16000 --pace 1.0:2,1.4:3,2.0:3,3.0:2 --boost 0.3` | 50 | smoked (`long22-few`, `boost22-many`, `--keys 1500:2500`) |
| `strong-bot.mjs` | bot2 pilot (`.cache/bot2`) | long normal-mode games for `strong-bot/play.mjs` | `--count 50 --seed 2026111550 --prefix p1- --keys 30000:40000` | 50 | smoked (`bot2-one`, `bot2-few`, `--keys 1500:2500`) |

Long-play games are large: batch 22's ran about 8,600 keys a game and 2 GB
of recordings per 50 games, and the strong-bot pilot 107 MB a game.

### Probe generators

These write bot games whose segments carry an agenda of probes: debug-mode
set-up, then short scripted key sequences with answers for the prompts they
open, between stretches of bot play.

| Generator | Batch | Families: what the games exercise | Arguments | Games | Phase II |
| --- | --- | --- | --- | ---: | --- |
| `rc-options.mjs` | 11 | `rcopts` (options set in the rc file), `rcerrors` (bad rc lines), `optlive` (options changed in play), `terrainx` (objects on water, lava, holes) | `--count 1500 --seed 20261111 --families rcopts,rcerrors,optlive,terrainx --weights rcopts:41,rcerrors:23,optlive:18,terrainx:18 --prefix g` | 1,500 | piloted (`rcopts`, `rcerrors`), smoked (`optlive`, `terrainx`) |
| `rc-options.mjs` + `rare-commands.mjs` | 12 | the batch 11 families, then `cmdsx` (rarely used commands) and `questx` (quest characters in debug mode); concatenated | `rc-options.mjs --count 900 --start 1 --seed 20261112 --families rcopts,terrainx,optlive,rcerrors --weights rcopts:30,terrainx:12,optlive:9,rcerrors:9 --prefix g`, then `rare-commands.mjs --count 600 --start 901 --seed 20261113 --families cmdsx,questx --weights cmdsx:25,questx:15 --prefix g` | 1,500 | smoked (`cmdsx`, `questx`) |
| `level-loading.mjs` | 13 | `luadesx` (`#wizloaddes`, `#wizloadlua`), `flipmake` (`#wizmakemap`, `#wizfliplevel`), `symutf`, `symlive2`, `symrc2` (symbol sets) | `--count 1500 --seed 20261114 --families luadesx,flipmake,symutf,symlive2,symrc2 --weights luadesx:45,flipmake:35,symutf:10,symlive2:5,symrc2:5 --prefix g` | 1,500 | smoked (all five) |
| `display-only.mjs` | 23 | commands that draw but change no state, between normal play: `inv23`, `look23`, `info23`, `help23`, `msg23` (`^P`), `opt23` (the options menus and editors), `name23`, `menu23`, `stat23`, `dbg23` | `--count 600 --seed 2026230303 --prefix f23-` | 600 | piloted and smoked (nine families; not `help23`) |
| `interface-probes.mjs` | 24 (unfinished pilot) | leaving the game, character selection, the here/there menus, counts at prompts, highlight editing, symbol sets, key bindings | none recorded; see `batches.json` | 40 a round | smoked (seven of ten families) |

### `generators/coverage-directed.mjs`: families aimed at unexecuted C code

Each family is a set of probes aimed at C functions that no earlier
recorded game had executed, by the C coverage map of the time; most play in
debug mode at depth. The family names carry their Phase I round (`trapq`
for batch 18, `look20b` for batch 20). One generator holds every family of
batches 14 to 21, and `--families` and `--weights` choose among them. Batch
14 was made by an earlier copy, `coverage-directed-v1.mjs`, whose games
differ.

| Entry | Batch | What the families aim at | Arguments | Regex commit | Games | Phase II |
| --- | --- | --- | --- | --- | ---: | --- |
| `coverage-directed-early` | 14 | talking monsters, whips and kicking, drawbridges, paying, prayer, recharging, potions, polymorph abilities (`coverage-directed-v1.mjs`) | `--count 1500 --seed 20261116`, 17 families in `batches.json` | `388394a14` | 1,500 | smoked (`wandx`, `polyab`, `bridgex`) |
| `coverage-directed-depth` | 15 | prayer and crowning, conflict, monster attacks, steeds, containers, artifacts, shops | `--count 1500 --seed 20261117`, 21 families | `c07c80ad2` | 1,500 (618 recorded) | smoked (`prayx`, `steedx`) |
| `coverage-directed-lua` | 16 | quest and Gehennom level files, `hellfill.lua` (only the Lua family was recorded) | `--count 1500 --seed 20261218`, 20 families | `d102307da` | 1,500 | smoked (`luay`) |
| `coverage-directed-commands` | 17 | commands and menus, monster item use, fights and skills, sounds, the Planes | `--count 1500 --seed 20261225 --prefix g17-`, 19 families | `b80073b07` | 1,500 (605 recorded) | smoked (`throwz`, `planez`) |
| `coverage-directed-traps-shops` | 18 | traps, kicks and digging, shops and temples, combat, wands, tools, status, pets, spells, save and bones | `--count 1500 --seed 20261226 --prefix g18-`, 34 families | `da8843836` | 1,500 (605 recorded) | piloted (`trapq`, `shopq`) |
| `multi-segment` | 19 (pilot round h4) | games of two or more segments: states saved mid-action, names, option drift, deaths, bones | `--count 100 --seed 20261304 --prefix h4-`, 5 families | `8dad6be44` | 100 | smoked (all five) |
| `coverage-directed-late-game` | 20 | combat, tools, traps, shops, the late game (Val-goal, the invocation, the Planes, the score list), screen descriptions | `--count 1500 --seed 20262011 --prefix g20-`, 45 families | `7c2780882` | 1,500 (605 recorded) | piloted (`look20b`, `pet20d`) |
| `item-knowledge` | 21 (pilot round h3) | items, naming, discoveries and their use | `--count 100 --seed 20262103 --prefix h3-`, 21 families | `7c2780882` | 100 | smoked (`name21`, `eff21`, `pack21`) |

`batches.json` holds each entry's full `--families` and `--weights` lists.
Batches 17, 18 and 20 recorded a reduced subset of the 1,500-game design:
`python3 subset.py <design.jsonl> <alloc.txt> <out.jsonl>` with the entry's
`reducedAlloc` reproduces each recorded subset (`reducedSha256`).

### `generators/script-and-option-state.mjs`: script, option and tutorial state

Scripted debug-mode games that vary the state Livesnap writes in FIELDS
4.6 (option lists), 11.5 (script state) and 11.6 (tutorial), for the C
state oracle (`tools/cstate/`). It writes recipes directly, one per game,
in three families: `option-lists` (MSGTYPE, MENUCOLOR,
AUTOPICKUP_EXCEPTION and BIND lines), `tutorial-visit` (the tutorial
taken, played and left by level teleport) and `quest-text` (the legacy
introduction and level teleports to the quest levels, the portal level
and the Astral Plane). `bash tools/cstate/scenarios.sh
script-and-option-state.mjs <count> <seed> <jobs>` records each game
twice and compares it with the oracle.

The cloud run `cstate-scen-2` (`--count 1500 --seed 2026120102`) recorded
1,500 games, each equal to its re-recording.
`recipes/synthetic/option-lists-035` and `quest-text-034` are two of
them, kept because the oracle found a difference in each.

The families `tutorial-exit` and `quest-text-restore` are chosen only with
`--families`. Cloud run `cstate-scen-5` (`--count 800 --seed 2026120109
--families tutorial-exit,quest-text-restore`) recorded 800 games, each
equal to its re-recording; 130 fired the tutorial's hunger event and 183
loaded the quest text again after the restore. The corpus keeps the
shortest game of five variants: `tutorial-exit-245` (accepted at the
menu, left by #quit), `tutorial-exit-320` (the option, hunger event,
switch declined, left by #quit), `tutorial-exit-012` (accepted at the
menu, hunger event, left by level teleport), and `quest-text-restore-303`
and `quest-text-restore-195` (quest text reloaded on the goal and home
levels after a restore).

## Pilot

On 28 and 29 November 2026 (PST), 50 new games from six generators of four
eras were recorded with the Phase II recorder (`f08b2abe`, built in this
checkout) and replayed against `f7e341ae6`, whose `js/` has not yet taken
in the C changes. The commands, from `.cache/synth-pilot/`:

```
G=../../tools/synthetic/generators
node $G/bot-active-play.mjs --count 10 --seed 20261128 --prefix pa- --out inputs/active.jsonl
node $G/rc-options.mjs --count 10 --seed 20261129 --families rcopts,rcerrors --weights rcopts:1,rcerrors:1 --prefix pr- --out inputs/rc.jsonl
node $G/coverage-directed.mjs --count 8 --seed 20261130 --families trapq,shopq --weights trapq:1,shopq:1 --prefix pq- --out inputs/cov18.jsonl
node $G/coverage-directed.mjs --count 6 --seed 20261131 --families look20b,pet20d --weights look20b:1,pet20d:1 --prefix pz- --out inputs/cov20.jsonl
node $G/display-only.mjs --count 10 --seed 20261132 --prefix pd- --out inputs/display.jsonl
node $G/session-keys.mjs --count 6 --seed 20261133 --out inputs/keys-raw.jsonl
sed 's/"id":"g0/"id":"ps-0/' inputs/keys-raw.jsonl > inputs/keys.jsonl
cat inputs/active.jsonl inputs/rc.jsonl inputs/cov18.jsonl inputs/cov20.jsonl inputs/display.jsonl inputs/keys.jsonl > inputs/games.jsonl
python3 ../../tools/synthetic/hazards.py inputs/games.jsonl
RECORD_TIMEOUT_MS=600000 JS_TIMEOUT_MS=900000 node ../../tools/synthetic/run.mjs --jobs 3
node ../../tools/synthetic/tally.mjs --games
node ../../tools/synthetic/rerecord-check.mjs --jobs 4 recordings/*.session.json
node ../../tools/synthetic/score-metrics.mjs --check recordings/pa-00001.session.json recordings/pa-00006.session.json recordings/pd-00006.session.json recordings/pq-00002.session.json recordings/ps-00005.session.json recordings/pz-00001.session.json recordings/pr-00002.session.json
```

The run took 368 s at 3 jobs, with the machine's load average about 31 on
10 CPUs. It recorded 58,050 keys in 72 segments (55 ended live, 13 on a
save, 4 on a game over) and 214 MB of recordings. The median recording
took 3.2 s and the longest 21.3 s.

**No tool failure.** All 50 games recorded and replayed: none was `cfail`,
`workerError`, `jsRunnerError` or `jsTimeout`. One scripted game ended
early (`ps-00005`, 12 of 35 keys, on a save) and was cut as "Early end"
describes. `rerecord-check.mjs` re-recorded 49 of the 50 byte for byte,
four at a time. The 50th, `pr-00007`, differs at segment 0, step 83,
because C's debug-mode timeout list prints a heap address
(`rot_corpse(0x588f4a7d3160)`), which changes from run to run; no port can
match that screen. For seven recordings, the counts the replay reported
equaled the judge's runner's (`score-metrics.mjs --check`).

**Port results.** The port fully matched 19 games, all the scripted ones
among them. One of the 19, `pa-00002` (`hostOnly`), matches only after
js-replay.mjs substitutes the port's "Delicious!  Must be a Macintosh!"
for C's "Core dumped." (the pear message, which depends on the host C was
built for); whether the Phase II judge recorded on Linux or macOS is not
known here.

| Generator | Families | Games | Fully matched | Screens matched | RNG calls matched |
| --- | --- | ---: | ---: | ---: | ---: |
| bot-active-play (batch 6) | places, shops, items, magic, wizard | 10 | 5 | 17,871 of 25,566 (69.9%) | 710,385 of 1,085,525 (65.4%) |
| rc-options (batch 11) | rcopts, rcerrors | 10 | 1 | 2,123 of 12,328 (17.2%) | 319,667 of 592,363 (54.0%) |
| coverage-directed, batch 18 families | trapq, shopq | 8 | 3 | 3,752 of 8,270 (45.4%) | 112,627 of 276,451 (40.7%) |
| coverage-directed, batch 20 families | look20b, pet20d | 6 | 3 | 4,766 of 6,009 (79.3%) | 91,012 of 107,495 (84.7%) |
| display-only (batch 23) | opt23, name23, msg23, dbg23, stat23, look23 | 10 | 1 | 4,310 of 5,551 (77.6%) | 104,800 of 132,701 (79.0%) |
| session-keys (batch 1) | verbatim, tmarkov, tsplice | 6 | 6 | 390 of 390 (100.0%) | 21,079 of 21,079 (100.0%) |
| All | | 50 | 19 | 33,212 of 58,114 (57.1%) | 1,359,570 of 2,215,614 (61.4%) |

The 31 failing games' first mismatches, grouped by what the recordings show
(observations, not traced causes; steps are zero-based):

- Level creation: C calls `rn2(14)` or `rn2(15)` in `themerms.lua` line
  1057 where the port draws something else (7 games: `pa-00006`,
  `pr-00003`, `pr-00005`, `pq-00004`, `pz-00003`, `pz-00005`, `pd-00009`).
- The first screens: C shows no `--More--` where the port does, or the
  cursor sits elsewhere (10 games: `pr-00001`, `pr-00004`, `pr-00006`,
  `pr-00007`, `pr-00008`, `pr-00009`, `pq-00006`, `pq-00007`, `pq-00008`,
  `pd-00007`). Five of the `pr-` games open on C's rc-error summary, which
  prints the config file's path under the recorder's `HOME`. To rule out
  that path, `pr-00001`, `pr-00004` and `pr-00008` were recorded again
  with `TMPDIR=/tmp/s`, a `HOME` 62 bytes shorter: C's cursor positions and
  screens after the summary were unchanged, and the port still differed
  from step 1 (the port keeps its cursor on the summary's last row and, in
  two of them, shows a `--More--` C does not). These are port results.
- The options menu lists `perm_invent`, a Phase II recording-build
  difference (4 games: `pr-00002`, `pd-00001`, `pd-00003`, `pd-00008`).
- The extended-command list holds `#undo` and `#redo` (`pd-00006`) and
  shifts the entries and page counts after them (`pd-00005`, and probably
  `pd-00004`'s "1 of 7").
- The version banner names `Teleport` (`pd-00010`); "tip it onto the
  floor?" (`pq-00002`).
- Later in play: RNG in `dog_move()` (`pa-00007`), `eatcorpse()`
  (`pa-00008`), `start_corpse_timeout()` (`pa-00010`) and
  `wipeout_text()` (`pz-00001`), and a `--More--` after swapping places
  with a pet (`pa-00009`).

The results, recordings and the per-game tally are in
`.cache/synth-pilot/` in the worktree that ran them (`tally.json`,
`rerecord-check.txt`).

### Smoke test

On 29 November 2026, 84 more games covered every generator and family the
pilot left out, one to ten games each (124,142 keys in the 82 games other than the strong bot's), from
`.cache/synth-p2/` with new seeds 2026112911-2026112929 (the commands are
the pilot's, with the generators and families below; `bot-long-natural`
and `strong-bot` ran with `--keys 1500:2500`, and `session-keys` with
`--deep-share 1`). The 82 `bot/play.mjs` and scripted games took 526 s at 3
jobs, and the two strong-bot games 17 s at 2 jobs
(`SYNTH_BOT=strong-bot/play.mjs`).

**No tool failure.** Every game recorded and replayed. All 84 recordings
re-record byte for byte (`rerecord-check.mjs`; three only after the
temporary `HOME` is masked). One bot segment ended at the bot's hard cap of
its budget plus 400 keys (`vc-00008`, `wander`, 2,355 keys) rather than by
the budget or a game exit, which suggests a loop on some screen; its
recording is still valid.

| Generator | Families | Games | Fully matched | Screens matched | RNG calls matched |
| --- | --- | ---: | ---: | ---: | ---: |
| bot-long-play | options, saverestore, long, calendar | 4 | 0 | 3,286 of 11,838 (27.8%) | 148,942 of 521,913 (28.5%) |
| bot-late-game | poly, deep, artifacts, gods, hazards, tools | 6 | 2 | 6,370 of 13,355 (47.7%) | 172,696 of 592,110 (29.2%) |
| bot-save-restore | saveload, bones, revisit, menus, town, roam, gadgets | 7 | 3 | 10,700 of 12,777 (83.7%) | 644,179 of 727,355 (88.6%) |
| bot-vault-castle | wizard, vault, spells, castle, shopbill, elbereth, polyplay, wander | 8 | 1 | 4,196 of 19,567 (21.4%) | 194,257 of 1,066,205 (18.2%) |
| bot-depth | quest, minetown, descent, polydeep, spellmind, kits, steed | 7 | 1 | 10,944 of 20,717 (52.8%) | 535,431 of 1,109,095 (48.3%) |
| rare-commands | cmdsx, questx | 2 | 0 | 1,021 of 1,672 (61.1%) | 93,394 of 115,329 (81.0%) |
| rc-options | optlive, terrainx | 2 | 1 | 1,982 of 2,699 (73.4%) | 117,663 of 131,273 (89.6%) |
| level-loading | symutf, flipmake, luadesx, symlive2, symrc2 | 5 | 0 | 1,242 of 5,535 (22.4%) | 112,851 of 323,102 (34.9%) |
| coverage-directed-v1 | wandx, polyab, bridgex | 3 | 1 | 819 of 2,876 (28.5%) | 57,279 of 147,457 (38.8%) |
| coverage-directed, batch 15 families | prayx, steedx | 2 | 1 | 1,485 of 2,483 (59.8%) | 91,471 of 128,216 (71.3%) |
| coverage-directed, batch 16 family | luay | 1 | 1 | 1,136 of 1,136 (100.0%) | 75,272 of 75,272 (100.0%) |
| coverage-directed, batch 17 families | throwz, planez | 2 | 1 | 1,641 of 2,451 (67.0%) | 72,762 of 95,159 (76.5%) |
| coverage-directed, batch 19 families | svmid, optdrift, bones19, death19, names19 | 5 | 2 | 4,287 of 4,994 (85.8%) | 249,779 of 332,743 (75.1%) |
| coverage-directed, batch 21 families | name21, eff21, pack21 | 3 | 1 | 1,516 of 2,681 (56.5%) | 60,168 of 113,212 (53.1%) |
| display-only | look23, opt23, dbg23, info23, inv23, msg23, menu23, name23 | 10 | 0 | 3,715 of 5,821 (63.8%) | 81,738 of 113,510 (72.0%) |
| interface-probes | opts24, start24, hl24, end24, count24, ins24, here24 | 10 | 0 | 1,053 of 7,696 (13.7%) | 68,745 of 128,593 (53.5%) |
| session-keys `--deep-share 1` | deep | 3 | 2 | 1,460 of 2,239 (65.2%) | 52,714 of 80,978 (65.1%) |
| bot-long-natural | long22-few, boost22-many | 2 | 2 | 3,747 of 3,747 (100.0%) | 128,774 of 128,774 (100.0%) |
| strong-bot | bot2-one, bot2-few | 2 | 2 | 3,466 of 3,466 (100.0%) | 101,255 of 101,255 (100.0%) |
| All | | 84 | 21 | 64,066 of 127,750 (50.1%) | 3,059,370 of 6,031,551 (50.7%) |

The 63 failing games' first mismatches were not grouped.

## Phase II corpus

On 29 November 2026 Vincent decided to re-record the interesting Phase I
batch games with the Phase II recorder and add them to the regression
corpus, in place of the Phase I synthetic cases under `challenges/`, which
were deleted with the Admission workflow. The games are
`recipes/synthetic/<entry>-<id>.session.json` and
`recordings/synthetic/<entry>-<id>.session.json`; the hosted Checkpoint
replays them with the rest of `recordings/` and ratchets each one in
`score-baseline.json`. Each recipe's `comment` names its batch entry, its
Phase I id and family, and why it was chosen.

How they were chosen (`tools/coverage-map/README.md`, "What a game adds"):

1. **Pool.** Every game of the 25 entries in `batches.json`, as recorded
   in Phase I (batches 15, 16, 17, 18 and 20 the subsets they recorded; 19,
   21 and 22 their pilot rounds; 24 its three pilot rounds), the 1,342 gate pilot
   games of `.cache/c-diff-pilots/`, and the 2,055 admitted cases of
   `challenges/` as scripted games (their recipes' keys): 50,967 games.
   `hazards.py` removed 20. The 50 `strong-bot` and 50 `bot-long-natural`
   games were left out, as each records 8,000 to 40,000 keys, far over the
   size cap below; 6 new games of each generator with `--keys 1500:2500`
   (seeds 2026112941 and 2026112942, entries `bot-long-natural-short` and
   `strong-bot-short`) stand in for them. `corpus-games.mjs` renamed every
   game `<entry>-<id>` and gave each segment its `tzOffset` (240 where the
   specification had none) and its corpus `configfile_path`.
2. **Coverage pass.** Each game was recorded once with the coverage
   recorder, `SYNTH_C_ONLY=1` and `SYNTH_PROFILE_DIR` on four cloud VMs
   (`cloud/launch.sh ... cov`; the strong-bot games locally, with
   `SYNTH_BOT`): 50,855 of the 50,859 games recorded; four bot games failed
   in the bot (three `coverage-directed-early` games in
   `bot/rc-options.mjs`, and `pilots-b14-v2-p2-00045`, a key above U+00FF).
   `game-gains.mjs` listed, for each game, the target lines it ran: the
   36,266 unexecuted `gameplay` lines of the map of the 44 fixed sessions
   and the 4,823 regression recordings.
3. **Selection.** `select-games.mjs --per-step --overhead 300 --max-steps
   300000 --max-games 400 --min-gain 10 --draw 2 --every-family` over the
   games of at most
   3,000 steps and 12 MB (44,700 of the 50,855): greedy set cover by new
   lines per recorded step (plus 300), until the best game added fewer than
   10 lines, took 199 games, which add 12,605 target lines; then 2 games
   drawn at random from each of the 27 entries that had eligible games, 54
   games, which add 306 more; then, from each of the 157 game families
   (`family`) with eligible games and none among those 253, its eligible
   game with the fewest steps, 157 games, which add 925 more. 410 games,
   337,964 steps, 1.35 GB; together they add 13,836 target lines. The first
   253 were committed on 29 November 2026 and the 157 family games the same
   day, after Vincent chose to cover every family.
4. **Two recordings.** `cloud/launch.sh ... rec` recorded the games other
   than the three strong-bot games with the plain recorder through
   `run.mjs` (jobs `p2rec-1`, 251 games, and `p2rec-fam`, 156), then
   re-recorded every recording from its own keys with `rerecord-check.mjs`;
   the strong-bot games ran the same way locally. All 410 re-recorded byte
   for byte, and every one sent the keys its coverage pass sent, so the
   lines measured are the lines the committed recording runs.

`scripts/phase2-replay.mjs` (three processes on the development machine;
2,279 s of CPU for the first 253 games, 1,390 s for the 157 family games)
fully matched 386 of the 410 games: strict screens 329,559 of 337,964
(97.5%), PRNG calls 12,527,195 of 12,956,893 (96.7%). These figures are
their entries in `score-baseline.json`. The 24 others, with the first
screen or PRNG call that differs (zero-based steps; PRNG calls compared
step by step):

- Step 0, the cursor only: `interface-probes-p1-00020`, `-p1-00040`,
  `-p2-00030` and `-p3-00010` (one screen each), and `-p2-00040` and
  `-p3-00040` (two screens each); every PRNG call matches.
- Step 0, the screen, and no PRNG call where C calls `rn2(2)` in
  `randomize_gem_colors()`: `coverage-directed-depth-g00423` and
  `-g01380`, `coverage-directed-late-game-g20-00158`, `-g20-00465` and
  `-g20-00961`, and `pilots-b13-v1-p1-00076`.
- `pilots-b13-v2-p2-00009`: the screen at step 0 (one screen); the PRNG
  calls all match.
- `coverage-directed-traps-shops-g18-00379`: the screen at step 67, after
  `i`; the PRNG calls all match.
- `coverage-directed-late-game-g20-01021`: segment 12, step 91, the cursor
  only (3 screens); the PRNG calls all match.
- `pilots-b14-v3-p3-00090`: the screen at step 2; at step 18 the port makes
  an `rnd(6)` call after C's last call of that step.
- `strong-bot-short-s2-00001`: segment 4, the screen at step 57 (one
  screen), and C's `rn2()` in `wipeout_text()` draws another range at
  step 58.
- `coverage-directed-commands-g17-01410`: the screen at step 1; C's
  `rnd(8)` in `newhp()` at step 17 is missing.
- `coverage-directed-commands-g17-00719`: step 320, C's `rn2(3)` in
  `mhitm_knockback()`.
- `coverage-directed-depth-g00306` (segment 1, step 25) and
  `coverage-directed-early-g01062` (segment 1, step 94): C's `rn2()` in
  `wipeout_text()` draws another range; every screen matches in both.
- `level-loading-g01046`: the port throws "Cannot read properties of
  undefined (reading 'hx')" at step 337; C calls `somey()` at step 339.
- `pilots-b14-d1-d1-00020`: the screen at step 83, after `i`; the PRNG
  calls all match.
- `pilots-b14-v3-p3-00010`: step 485, the port makes an `rn2(100)` call
  after C's last call of that step.

### Livesnap rare-state games

On 1 December 2026 a count of Livesnap fields over the corpus
(`tools/livesnap-coverage/coverage.mjs`, an export at every second command
boundary) found fields that few records set. `generators/livesnap-rare-state.mjs`
writes short debug-mode games aimed at them: interrupted lock attempts,
with a Rogue's Master Key of Thievery too; fountain, sink, throne and tree
results, with a Minetown fountain and thrones kicked under a full moon;
Oracle consultations; artifact naming; cancelled and photographed
monsters; chats with the quest leader; and rc options no other game sets.
Unlike the other generators, it plays the port to choose its keys (for
example, the direction of the Oracle it created); the C recording is still
the reference. `recipes/synthetic/livesnap-rare-state-*` holds 48 games
and `recordings/synthetic/` their recordings:

- 36 from `--count 36 --seed 20261201 --prefix livesnap-rare-state-
  --families quest-leader,lock-attempt,terrain-loot,oracle,artifact-naming,monster-status`;
- 12 from `--count 12 --seed 20261202 --prefix livesnap-rare-state-
  --families throne-kick,master-key,town-fountain,option-flags`.

Each was recorded twice with `scripts/record-many.mjs`, byte for byte the
same, and the port matched all 48 fully on 1 December 2026.

## Audited port filter

Most candidate games add nothing, and each costs a C recording on a Linux
cloud VM. Playing a candidate in the port first is cheap, but the port is
the system under test: a filter that trusts it can discard exactly the
games where C would show a divergence. The audited filter therefore sends
every candidate the port rejects to C with a small known probability and
logs that probability, so the games it recorded estimate, without bias,
what the filter loses (active statistical inference; Zrnic and Candès,
2024; Kossen et al., "Active Testing", ICML 2021).

1. `port-screen.mjs --games <games.jsonl> --out <screen.jsonl>` plays each
   candidate in the port alone and writes the named `js/` functions it
   entered (V8 precise coverage), the error or boundary that ended it, its
   `note_unported()` labels and its time. Only a game whose keys are fixed
   before play can be screened, so the tool refuses bot games.
2. `audit-sample.mjs open-functions` lists the C functions holding open
   target lines: lines of `targets.json` that no earlier game ran
   (`--reference-gains`), mapped to functions in the recorder's patched
   source. Make that source with
   `git -C nethack-c/upstream archive --format=tar HEAD src win/tty include sys -o <tar>`,
   unpack it under `.cache/` and apply `nethack-c/patches/*.patch` with
   `git apply --recount --directory=<that dir>`.
3. `audit-sample.mjs sample` predicts a candidate worthwhile when the port
   threw or reached an unported call (`error`), or entered a `js/` function
   named after a C function with open lines that at most `--max-share` of
   the batch entered (`open-fn`). It sends a predicted game to C with
   probability `--accept` (1) and any other with `--epsilon` (0.05), from a
   hash of `--seed` and the game id, and logs `pi` with every candidate.
4. Record the selected games (`cloud/launch.sh ... covreplay` gives cost,
   target lines and the port's verdict in one run).
5. `audit-estimate.mjs report --log <log> --results <results.jsonl>
   --verdicts <phase2-replay.jsonl> --gains <gains.jsonl> --targets
   <targets.json> --reference-gains <...> [--host-results <run.mjs rows>]
   [--groups <agg summary>]`
   prints, per family, the filter's recall with an exact binomial
   interval, the yield per C core-hour with and without the filter, and
   the core-hours saved. Its header defines each figure.
   `audit-estimate.mjs simulate` redraws the sampler on a pilot that
   recorded every candidate and reports how often the interval holds the
   true recall.

Which families qualify: those whose keys exist before C runs. These are
`session-keys.mjs` (`verbatim`, `tsplice`, `tmarkov`, `deep`),
`script-and-option-state.mjs` (`option-lists`, `tutorial-visit`,
`quest-text` and the two named-only families) and
`livesnap-rare-state.mjs`, which already plays the port to choose its keys.
No bot family qualifies: each bot (`bot/play.mjs`, `strong-bot/`, and the
probe generators that run on them) chooses its keys from C's screen, so the
port cannot play the game alone until a port backend for the bots exists.
Those families are also the expensive ones; the scripted families cost
0.3 to 0.8 s of C a game, about what the port takes to screen them.

### Pilot, 11 December 2026

8,900 candidates: `session-keys.mjs --count 8000 --seed 2026121101
--deep-share 0.5` and `script-and-option-state.mjs --count 900 --seed
2026121102`, ids prefixed `apf-sk-` and `apf-sos-`. They were screened on a
cloud VM (`apf-screen`) and sampled with rules fixed before any C result:
`--rules error,open-fn --min-open 1 --max-share 0.01 --epsilon 0.05
--accept 1 --seed 2026121103`, against open lines of the coverage jobs'
56,903-line `targets.json` that no `p2cov-1` to `p2cov-4` game ran. On 2,500
held-out earlier `session-keys` games those rules accepted 48% and kept all
14 games with an open line; 14 is too few to tune on. The port threw in 1
of the 8,900 games and reached no `note_unported()` call, so `error` added
nothing. The filter accepted 3,525 games (40%) and the draw selected 3,800.

Every candidate was then recorded (`apf-pilot`, covreplay), so the census
gives the true figures the sampled estimate should bracket.

- **Divergences are too rare to measure recall.** `phase2-replay.mjs`
  marked 1,855 games failed, but 1,791 of them failed only its frozen
  Phase I decoder comparison, with every strict screen, cursor and PRNG
  call matching; `audit-estimate.mjs` now ignores that comparison. Of the
  other 62, re-recorded at the reducer's fixed `js-replay.mjs`
  (`apf-regroup`), 60 differ only where C printed the recorder's temporary
  HOME in the options help (`run.mjs` hostOnly; the candidates carry no
  `configfile_path`). That leaves 2 real divergences in 8,900 games, both
  `deep` and both accepted: a map row and a port crash in
  `obj_is_local()`.
- **Open lines.** 33 games ran a pool-open line, 32 of them `deep`.

| Label | Positives | Census recall (Clopper-Pearson 95%) | Sampled estimate (exact 95%) | Accepted share of C cost |
| --- | ---: | --- | --- | ---: |
| line, all families | 33 | 0.79 [0.61, 0.91] | 0.57 [0.19, 0.96] | 0.56 |
| line, `deep` | 32 | 0.78 [0.60, 0.91] | 0.56 [0.19, 0.96] | 0.71 |
| fail | 2 | 1 [0.16, 1] | 1 [0.03, 1] | 0.56 |

The last column is the recall that dropping games at random by C cost
would give. Over all families the filter beats it (0.79 against 0.56), but
mostly because it rejects the scripted families that hold no positive
game; within `deep`, where the positives are, it barely does (0.78 against
0.71). The accepted games ran 76 of the 79 distinct open lines. 500 redraws
of the sampler over the census put the `line` interval around the census
recall in 99.6% of draws; the mean point estimate was 0.87 against 0.79,
because a draw that sees no rejected positive reads as recall 1, so use the
interval, not the point.

Cost: recording all 8,900 games in C took 1.46 core-hours (median 0.44 s a
game), and the sampler would have skipped about 0.61 core-hours of it.
Screening took 2.65 core-hours (median 0.78 s a game, 56 workers on 60
vCPUs). For these families the filter spends more CPU than it saves and
keeps about four fifths of the games with new lines. It pays only where C
costs much more than the port, which today means the bot families it
cannot screen.

## Cloud runs

`cloud/launch.sh <job> cov|covreplay|rec <commit> <games.jsonl> [targets.json]
[machine] [jobs]` boots one spot VM in the `vtjeng-teleport` project, as the
Phase I `replay.sh` in the main checkout's `.cache/lead/cloud/` did, and
appends the job's row to `docs/cloud.md` when the VM is deleted. Its
startup script, `cloud/vm.sh`, runs `run.mjs` from a bundle of `<commit>`'s
`js frozen scripts sessions tools package.json phase2 phase2-adapter.mjs`
and this checkout's two
recorders (`nethack-c/recorder/` and the coverage build in
`.cache/instrumented/coverage/`). `cov` records with the coverage recorder
while `game-gains.mjs measure --follow --delete` turns each game's profile
into its row; `rec` records with the plain recorder and then runs
`rerecord-check.mjs` over every recording. `covreplay` records as `cov`
does but keeps the recordings, then replays them all with
`scripts/phase2-replay.mjs --json` (`phase2-replay.jsonl`, the verdict
Checkpoint would give) and with `JS_ONLY=1 run.mjs` (`results-js.jsonl`,
the first mismatch `agg.mjs` groups by). Take the verdict from
`phase2-replay.jsonl`, which replays through the adapter as Checkpoint
does. The
recorders must be Linux builds; on a Mac, copy them from an earlier job's
bundle (`rec-plain/install`, `rec-cov/install`) to the two paths above.
Results land in
`.cache/synthetic-cloud/out/<job>/`. A bundle mixes no bot kinds: run
strong-bot games (`SYNTH_BOT`) on their own.

On 29 November 2026 a 60-vCPU VM with 40 workers recorded about 12,700
coverage-pass games in 0.52 to 0.58 hours, held back by the 10 `game-gains`
workers at the end; the four cost about $1.20 by the ledger.

The bucket's Phase I recording archives
(`gs://vtjeng-teleport-replays/data/<batch>-recordings.tar.xz`) and the
Phase I scripts in `.cache/lead/cloud/` (`gate.sh`, `publish.sh`,
`nightly.sh`, the tracker) serve only Phase I batch directories.

## Tools not moved

- Assembled copies that are not the generator of any batch: the forks'
  private builds (`gen18-A.mjs`…`M`, `gen20-A.mjs`…`O`, `gen21-P.mjs`…`T`,
  `gen18-noD.mjs`), the round snapshots (`gen17d-h*`, `gen19d-h*`,
  `gen20d*`, `gen21d-h*`) and the per-batch builds `gen14d.mjs` to
  `gen21d.mjs`, which `coverage-directed.mjs` (the last of them, unchanged
  apart from its paths) reproduces for batches 15 to 21.
- The part files and build scripts (`gen*-dfam-*.part.mjs`,
  `build-gen*.sh`) from which the large generators were assembled: each
  generator here already contains them.
- Earlier copies of one script: batch 22 round r1's `gen22.mjs` (before
  `--boost` and `--pace`), the bot2 pilot's `bot2-pilot1.mjs`, and batch
  24's round snapshots of `gen24.mjs`. Those rounds cannot be regenerated
  byte for byte.
- The unported-site census (`census-*.mjs`, `gaplist*.mjs`,
  `code-gaps.mjs`, `gap-inventory.mjs`), which counted `note_unported()`
  sites and `Unsupported*Error` refusals the Phase II rules retire.
- One-off diagnostics and per-batch measurements: `measure*.mjs`,
  `reach*`, `deaths*.mjs`, `fails*.mjs`, `msgreach.mjs`, `creach.mjs`,
  `never.mjs`, `luastats.mjs`, `savestate19.mjs`, `stats22.mjs`,
  `classify23.py`, `g20*.mjs`, `firsts.py`, `expo22.py`, the batch 24
  target scripts, and the viewers (`peek.mjs`, `show.mjs`, `screen.mjs`,
  `tops.mjs`, `segview.mjs`, `tail-trace.mjs`, `jsscreens.mjs`,
  `lastscreens.mjs`, `grepscreens.mjs`); `tools/session-viewer/` shows a
  recording.
- The shell wrappers (`pilot*.sh`, `replay-round.sh`, `botonly*.sh`,
  `botdir.sh`, `trial.sh`, `trynow.sh`, `stackcheck.sh`) and the coverage
  trial scripts (`covtry.sh`, `reduce*.py`, `cov*.py`), which depend on the
  Phase I recorder and the coverage store in `.cache/lead/cov`. "Batch runs"
  gives the commands they wrapped.
- `.cache/c-diff-pilots/`: the gate's set of batch 13 and 14 pilot games,
  made by those generators, not a generator of its own.
