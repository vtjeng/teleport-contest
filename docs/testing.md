# Testing

This page lists the checks the project runs, where their inputs live, how
to run each one and what it compares. It also lists the cases that still
fail. `.agents/validation.md` describes when the loop runs each check;
this page describes the checks themselves. `docs/deviation-detection.md`
says which defect each check, tool and untried idea finds that plain replay
misses, and which to use in which situation.

## Set up a fresh checkout

```sh
git submodule update --init --checkout --no-fetch -- nethack-c/upstream
npm ci
```

The source-pinned tests and the generators read the C and Lua source from
`nethack-c/upstream/`, so they fail until the submodule is checked out.

## Checks

| Check | Command | Inputs | What it compares |
| --- | --- | --- | --- |
| Unit and tooling tests | `npm test` | `scripts/*.test.mjs`, directly under `scripts/` | Source-pinned function results, short replays and tooling behavior. A test file outside `scripts/` fails the suite; one in a subdirectory of `scripts/` is neither run nor flagged. |
| One test file | `node --test scripts/<name>.test.mjs` | The named file | As above, for one file. `npm test` takes no file arguments; it accepts only `-- --shard <i>/<n>`. |
| Lint | `npm run lint` | `js/`, `scripts/` | The ESLint rules in `eslint.config.js`. The pre-commit hook runs it too. |
| Generated tables | `npm run check:<name>` (14 of them) | `scripts/generate-*.mjs` | Each table equals fresh output from the C or Lua source. Tests in `npm test` guard the generators without a `check:` script. |
| Static source checks | `npm run check:namespace-members`, `check:relative-imports`, `check:fixed-datetime`, `check:constants`, `check:duplicate-symbols` | `js/` | Import, namespace and constant rules. The last two are informational in Checkpoint. |
| C constants | Part of `npm test`; also `npm run check:constants` | `js/` integer constants, the recorder's C headers and `.c` files | `scripts/check-c-constants.mjs` compiles a `_Static_assert` for each top-level integer constant in `js/`, exported or not, under its C spelling (`C_ALIASES`, or a case-only difference). A name a `.c` file defines is checked inside a copy of that file. The test fails on a mismatch that `KNOWN_MISMATCHES` does not list, on an upper-case name that matches no C constant and is missing from `PORT_ONLY`, when a pinned exception count changes, and when no C compiler is installed. |
| C message coverage | Part of `npm test` | `docs/c-message-coverage.md`, the C sources, `js/`, `scripts/c-message-exemptions.mjs` | `scripts/c-message-coverage.mjs` lists C message texts absent from the string literals of `js/`, apart from the exempt ones that `scripts/c-message-exemptions.mjs` and `scripts/not-ported-by-design.mjs` explain. The test fails when the committed report is stale, or when an exemption matches no C message, names a text `js/` now contains, or lacks a reason or approval. |
| Regression recordings | Part of Checkpoint | `recordings/**/*.session.json`, made by the C recorder from `recipes/` | Every RNG call and every 24x80 screen with its cursor. Animation frames are counted but do not fail a recording. Attributes on blank cells are ignored, as the judge ignores them. |
| Fixed sessions | `node scripts/score-development.mjs` | The 33 files in `sessions/` and the 11 in `sessions/holdout/` | The same comparison, scored by the judge's `frozen/ps_test_runner.mjs`. Checkpoint also fails if the score falls below `score-baseline.json`. |
| Session scan | Part of Checkpoint | The fixed sessions | `scan-sessions.mjs --json`, plus `check-overread.mjs`, which fails if a replay reads past the end of its input. |
| Judge entry point | Part of `npm test` | `scripts/run-segment-imports.test.mjs` | Fails if a file outside `frozen/` takes the judge's `runSegment` from `js/jsmain.js`, which ends a crashed segment instead of throwing, rather than `runSegmentStrict`. |
| Known failures | Part of `npm test` | `scripts/known-failures.test.mjs` | Recordings that do not match yet, reported as `# TODO` without failing the suite. |
| Deliberate gaps | Part of `npm test` | `scripts/deliberate-gaps.test.mjs`, `docs/testing.md` | Fails when a pin file under `scripts/` is unclassified or missing from "Deliberate gaps", when that section names a missing path, and when one of its counts differs from the pin or scan it comes from. |

## Full validation

The hosted **Checkpoint** workflow (`.github/workflows/checkpoint-trial.yml`)
runs every check above in parallel. It took 10 minutes in run
[41171076629](https://github.com/vtjeng/teleport-contest/actions/runs/41171076629).
A push to any `integration-checkpoint/**` branch starts it.
It can also be started by hand (`workflow_dispatch`).

The same push starts the **macOS recordings** workflow
(`.github/workflows/macos-recordings.yml`). It runs
`experiments/host-parity/check-changed-recordings.sh origin/main <out-dir>`
on a macOS runner: every recipe the candidate adds or changes is recorded
there, and the run fails when a recording differs from the committed one or
a recipe fails to record. A candidate that changes no recipe passes without
building the recorder. See "Local recordings and the judge's host" for what
to do when the two hosts differ.

```sh
git push -- https://github.com/vtjeng/teleport-contest.git HEAD:refs/heads/integration-checkpoint/<name>
node scripts/fetch-hosted-checkpoint.mjs <run-id>
```

`fetch-hosted-checkpoint.mjs` needs `gh`. It imports the result into
`.git/checkpoint-results/<commit>/` and prints a summary. HEAD must be the
run's commit, and the tree must have no changes other than report files.

`node scripts/checkpoint-report.mjs [revision] [--json]` prints the archived
result for a commit (HEAD by default): each check's verdict, recording and
fixed-session totals, synthetic totals and every failing synthetic case.

`npm run checkpoint` runs the same checks in a new worktree of HEAD under
`/tmp`. Nobody has run it since lint joined its checks on 2026-10-12, and it
may fail there because the new worktree has no `node_modules`. Use the
hosted run.

## Known failures

A known failure is either a port defect, where the port does not yet
reproduce a correct recording, or an invalid reference, where the recording
itself is wrong.

### Port defects

| Case | Observed failing on | First difference | Cause |
| --- | --- | --- | --- |

Update this table in the commit that fixes or adds a known failure.

### Invalid references

Phase I kept `challenges/invalid-references.json`, a list of the admitted
synthetic cases whose recording, not the port, was wrong. It was deleted
with the rest of `challenges/` when Phase II replaced the synthetic batches
with recordings under `recordings/`; it remains in Git history.
`scripts/checkpoint-report.mjs` still reports a list's entries apart from
port failures when a caller passes one, but no longer reads a default list.

## Deliberate gaps

Read this section to find which C behaviour the port does not reproduce on
purpose, why, how far it reaches and which file holds the exact list. A
known failure is a case the port should match and does not yet; a known
difference (see "Local recordings and the judge's host") is output that
depends on the recorder's host, where the port follows Linux in three
differences judge tests settled (`qsort()` call order, `SIGABRT` paths and
file names) and macOS elsewhere, including the regex (see "The regex
difference"). A deliberate gap is behaviour left out after a decision, usually
because only debug play or an internal error reaches it, or because C's
result depends on memory that no input fixes.

`scripts/deliberate-gaps.test.mjs`, part of `npm test`, keeps this section
complete. It fails when a pin file under `scripts/` is not named here, when
a path named here does not exist, and when a count below differs from the
file it is taken from. `scripts/deliberate-gaps.mjs` defines a pin file and
classifies each one; `node scripts/deliberate-gaps.mjs` prints the
classification and the current counts.

| Behaviour | Why | Reach | Exact list |
| --- | --- | --- | --- |
| An `impossible()` report or a `mention_map` notice raised in synchronous port code prints at the next message, prompt or turn boundary. C prints it at once and waits at its `--More--`. | Synchronous port code cannot wait for a key, so it queues the line (`sync_impossible()` in `js/source_steps.js`; `js/startup_a11y.js`). Printing at C's point needs each path's callers converted to `*_steps` generators or `async` forms. Vincent decided on 2026-11-24 to leave the remaining sites. | The output differs only when C draws a random number or reads a key before the port prints the line. `checkQueuedOutput()` in `js/rng.js` records each such draw or read, `runSegmentStrict()` in `js/jsmain.js` throws on it, and `scripts/score-recordings.mjs` fails the recording. The listed sites run only in debug play or on internal-error paths. On a dungeon −1 level, which only a wished magic portal reaches, `dungeon.c` `builds_up()` reports through 28 `newcham()` calls in 21 `async` functions, which the comment on `apply_newcham()` in `js/mon.js` says pass no printer yet, through object creation (`mksobj()`, `mkobj()`, `mksobj_at()`, `mkobj_at()`) for a wished statue, box or gold, and through level programs loaded by `#wizloadlua`. Light deletions (`dealloc_obj()`, `end_burn()`, and `m_detach()` under `mongone()`) report only a missing light source. Besides these, internal-error reports are queued by 163 `sync_impossible()` calls in 130 functions and by each synchronous driver that hands `sync_impossible` to `finish_steps()`. A map notice needs the `mention_map` option, which is off by default. | `scripts/level-difficulty-steps.test.mjs`: 25 entries holding 28 calls (`ALLOWED`, the synchronous callers of the `level_difficulty()` family and `del_light_source()`). `scripts/queued-output-calls.test.mjs`: 12 entries holding 22 calls in `ALLOWED`, and 393 calls in `SYNC_CALLERS`. `scripts/discarded-promise-allowlist.json`: 120 entries holding 172 calls, pinned by `scripts/discarded-promises.test.mjs`; most entries show that the dropped promise never exists, and those whose reason names `sync_impossible()` queue a report. `LAGGING_RECORDINGS` in `scripts/rng-step-compare.mjs`: 0 recordings, pinned by `scripts/rng-step-compare.test.mjs`. |
| A `MENUCOLOR`, `MSGTYPE` or `AUTOPICKUP_EXCEPTION` pattern that Apple Libc's and glibc's regex read differently. The port compiles, matches and reports errors as macOS does; the judge's recorder runs glibc. | Phase I's port of macOS's regex adds no bytes to the scored diff, where a port of glibc's adds about 11.5 KB. Judge test 6 used macOS's regex and scored flat. Vincent approved the switch on 2026-12-14. | A pattern from the config file or typed in the options menu; see "The regex difference". | `scripts/posixregex.test.mjs` and `experiments/host-parity/regex-oracle/results/`. |
| `level_info()` for a ledger past `svl.level_info[MAXLINFO]`. The port models only the bytes that fall in a spare subroom record of `svr.rooms[]` in the Linux recorder's build, and throws a `RangeError` for any other ledger. | C does not check the ledger (`dungeon.c`), so it reads and writes the global that follows the array. The judge's macOS build lays out its globals differently. | Debug play: a wished magic portal leads to ledger 16704 to 18246 for a tune of two or more notes. Batch 12 game g00163 reaches an address outside the model, so no port can match it; its recording is kept outside the repository. | `level_info_in_spare_subroom()` in `js/dungeon.js`; `scripts/level-arrival.test.mjs`; the `guard` entry for `js/dungeon.js \| level_info` in `scripts/throw-site-list.json`. |
| A segment whose `datetime` is before 1900. The port uses the requested date, as the Linux recorder does. | On macOS the game shows the real clock instead, probably because `mktime()` returns −1 for such a date and recorder patch 001 then falls back to `time()` (not traced in the macOS source). No port can match a recording of the real clock. | A judged session with such a `datetime`. The public sessions use 2000 to 2026. | `experiments/host-parity/sample2/README.md`, "Dates before 1900". |
| A `hilite_status` value with 21 or more `/`-separated fields. The port reports a fixed configuration error. | `botl.c` `parse_status_hl1()` fills `hsbuf[0]` to `hsbuf[20]`, and a parser then reads `hsbuf[21]`, past the array. Two Linux recordings of the same input show different text. | A `hilite_status` line in the nethackrc, or the value typed at the `hilite_status` prompt of `#optionsfull`. | The comment above `STATUS_HILITE_BOUNDARY_ERROR` in `js/options.js`; `experiments/host-parity/sample2/README.md`, "`hsbuf[21]`". |
| The race step after "Pick race first" with no role chosen and every race filtered out. The port treats the missing role as allowing no race and picks race 0 without a menu. | `role.c` `validrace(-1, i)` reads `roles[-1].allow` (`role.c:778-784`), bytes of a relocated pointer that change with the load address. Six recordings of one recipe gave six outcomes; the port's is one of them. | The role menu's `/` after the filters leave no role. | `recipes/role.c/race-first-no-role-every-race-filtered-blocked.session.json`, a blocked recipe with no recording; `js/player_selection.js`. |
| `strprepend()`'s `PREFIX too short` report and `doname()`'s `long object description overflow` panic (`objnam.c:123-135`, `1727-1732`). The port prints the report and throws at the panic. | Each test is true only after C has written past an array: `doname_base()` builds its prefix in the 80-byte `prefix[PREFIX]` (`objnam.c:1233`) and the description in a 256-byte `nextobuf()` buffer. What C does after the overrun depends on the build. | An object description longer than C's buffers. No recording reaches it. | `strprepend()` in `js/objnam.js`; the `panic` entry for `js/objnam.js \| doname_base` in `scripts/throw-site-list.json`. |
| A C call that `note_unported('<file>.c <function>')` stands for (`js/unported.js`). The port skips the call and records the label in `game.unported`. | `SKIPPED_CALL_REASONS` gives the reason for each label: a host file, program or log whose content the port does not have (`files.c`, `nhlua.c`, `mail.c`), the debug fuzzer (`wizcmds.c` `wiz_fuzzer()`), or an internal-error report at a site that `scripts/impossible-sites.test.mjs` and `scripts/note-unported-stale.test.mjs` list with a reason. | Debug play, host files and internal-error paths. | `scripts/skipped-call-reasons.mjs`: 16 calls under 8 labels, pinned by `scripts/skipped-call-reasons.test.mjs`. `node scripts/skipped-call-reasons.mjs --sites` prints each call's site and label. `scripts/option-statement-sources.test.mjs` pins the calls in `js/options.js` (none). |
| `files.c` `fopen_wizkit_file()` for a name whose result depends on the host's files. For an absolute name, `resolveHostRootPath()` in `js/files.js` answers for the root directory, `/dev/null`, `/etc/sudoers` and names it takes to be missing; the port records any other name with `note_unported()`. | The port cannot see the recording host's files. | A new game in debug mode with a `WIZKIT` line in the nethackrc. | 2 of the `note_unported()` calls above; `scripts/wizkit.test.mjs`. |
| A synchronous port function throws where C calls `panic()`, so the segment ends without C's panic report. A `guard` throw ends the segment on a state C reads on regardless. | A synchronous function cannot wait on `panic()` in `js/end.js`. No known C caller creates a guard's state. | Internal-error paths: 96 `panic` throws. No known input: 87 `guard` throws, one of them the dungeon −1 ledger above. | `scripts/throw-site-list.json`, pinned by `scripts/throw-sites.test.mjs`; `node scripts/throw-sites.mjs` lists the current throws. Its `invariant` and `lua-error` classes are not gaps: they test JavaScript-only conditions or unwind a Lua error as C does. |
| A Livesnap import of another writer's save taken while C's top line shows text it has marked empty. The import shows a blank top line where C still shows the text. Our own records carry the text in the presentation extension `io.github.vtjeng.teleport.tty-screen.v1` (`js/livesnap.js` `ttyScreen()` `staleTopLine`), so the judge's reload of our own save shows it. | After a look popup closes, C's tty marks the top line empty but leaves its text on screen. `phase2/state/FIELDS.md` stores top-line text only for a line marked as holding a message, so no save that follows the spec carries it. This is read from the C source, not confirmed by running C. Vincent decided on 2026-11-29 to leave it and not report it to the organiser. | A save made after a look popup and before anything redraws the top line: 1 of 315 save-and-reload checks across the 44 sessions, `sessions/holdout/seed4500-knight-coverage.session.json` at boundary 1324. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| Two live timers with the same `tid`, which a bones level brings: the export writes one `timer:<tid>` entry for both, and an import makes both timers from it. | `timeout.c` `restore_timers()` keeps each bones timer's `tid` (it adjusts only the deadline), so a bones level's timers can repeat the ids of the current game's. `phase2/state/FIELDS.md` section 0 allows only the form `timer:<tid>` for a timer id, compared literally with the reference save, so no record that follows the spec can tell the two apart. This is a gap in the specification; it was found in the Livesnap round-two survey and has not yet been put to Vincent. | A game that loads a bones level holding a timer (a corpse or an egg, for example) whose `tid` is also a live timer's. The record then lists one id twice in `scheduler.timerQueue`, which FIELDS 10.3 forbids. Four `recordings/bones.c` recordings reach it at the first boundary after the bones level loads: `bones-pile-order-object-detection`, `bones-artifact-recorded-on-restore`, `bones-engraving-wiped-by-minotaur` and `bones-invocation-items-become-ordinary`.. Four synthetic games reach it on a bones level that an earlier segment of the same session left: `recordings/synthetic/bot-save-restore-g01060.session.json` from boundary 335, `recordings/synthetic/pilots-b13-v1-p1-00026.session.json` from 267, `recordings/synthetic/coverage-directed-depth-g00744.session.json` from 564 and `recordings/synthetic/coverage-directed-early-g00837.session.json` from 729, 68 of the 72,146 boundaries of the reload sweep of 2026-12-01. | | `node scripts/livesnap-roundtrip.mjs` reports each as a re-export difference. |
| A Livesnap import of a game that C restored from a save whose `rest_on_space` differs from the rc file's. The import binds Space as the saved flag says; C keeps the binding the rc file made. | `restore.c` restores the flag without rebinding Space, while toggling the option in play rebinds it (`options.c`, `update_rest_on_space()`). The two games give the same record (FIELDS 4.6 `restOnSpace` and `commandBindings`, which lists only user bindings, as `get_changed_key_binds()` does), and FIELDS 4.6 has a continuous reader apply the saved `restOnSpace`, which is right for the toggled game. It was found in the Livesnap round-two survey and has not yet been put to Vincent. | `recordings/restore.c/rest-on-space-bound-by-rc-saved-flag-off.session.json`, 3 of 9 boundaries, and `recordings/restore.c/rest-on-space-unbound-by-rc-saved-flag-on.session.json`, 2 of 7. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A status line that shows what C has not redrawn: a field still highlighted for a change (a `hilite_status` `up`, `down` or `changed` rule, kept for `statushilites` turns), a terrain field left blank by a restore, or the turn C keeps showing after the tutorial resets the clock. The import draws the status from the game's state. Our own records carry the highlight state in the presentation extension `io.github.vtjeng.teleport.status-highlights.v1` (`js/livesnap.js` `statusHighlights()`), so the judge's reload of our own save keeps a highlight lit and times it out as the exporting game would. | FIELDS 14 records the highlight rules and duration, the status line count and the shown turn (`statusTimeShown`), but not which fields are lit, when their highlight expires, or what the status banks held, so no save can carry it. It was found in the Livesnap round-two survey and has not yet been put to Vincent. | For another writer's save, `recordings/botl.c/hilite-title-long-typed-name.session.json` at boundary 29; for any save, `recordings/botl.c/terrainstatus-blank-after-restore.session.json` at 6, `recordings/botl.c/time-after-tutorial-reset.session.json` at 17, `recordings/botl.c/gold-rndencode-update-all-clears-ac-rise.session.json` at 5 and `recordings/botl.c/version-change-new-text.session.json` at 30; sixteen debug-mode `recordings/botl.c` games whose status C erased, left unchanged or still highlights show the same. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game whose coin symbol is a space or a control character, set by a `SYMBOLS` line, after the hero has changed level. The exporting game shows `$` before the gold amount on the status line; the import shows the coin symbol until the hero changes level again. | `botl.c` `check_gold_symbol()` sets `iflags.invis_goldsym`, which makes the status line show `$` in place of an invisible coin symbol. C calls it from `do.c` `goto_level()`, from an `OPTIONS` line that sets an `S_` symbol and from the options menu when it redraws the screen, but not for a `SYMBOLS` line, so the flag records whether one of those calls has run since the symbol was set. `phase2/state/FIELDS.md` has no field for it, and no recorded fact is equivalent: the levels the hero has visited do not show an options-menu redraw or a level change that `goto_level()` left early. The import starts it false, as a fresh C process does. It was found in the Livesnap round-three comparison of 2026-12-01 and has not yet been put to Vincent. | `recordings/botl.c/gold-prefix-kept-until-amount-changes.session.json` at boundary 6, the one game of the 5,032 corpus segments of the round-four comparison of 2026-12-02 that shows it. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of another writer's record of a debug-mode game that set `debug_mongen` or `debug_hunger` in the options menu, or of a game that `#wizloadlua` left with a migrating monster bound for a portal the level lacks. The import starts with the two flags off, as a configuration file cannot set them, so monster generation and hunger resume, and stops at the `mon_arrive: no corresponding portal?` report. | Both options are settable only in debug mode (`optlist.h` `set_wiznofuz`) and `phase2/state/FIELDS.md` 4.6 carries neither. Our own records carry them while either is on in the presentation extension `io.github.vtjeng.teleport.wizard-options.v1`, which the semantic comparison leaves out (`js/livesnap.js` `wizardOptions()`), so the judge's reload of our own save keeps them. The report comes from a level a debug command loaded. Debug mode is in the judge's scope (14 of the 44 fixed sessions use it), so this is a gap in the specification, not play the judge cannot reach. | `recordings/dog.c/portal-nowhere-jingle-monster-arrival.session.json`. The 15 debug-flag recordings (nine `c121-burn-` games under `recordings/timeout.c` and six `energy-` and `hp-` cap games under `recordings/botl.c`) reload their own saves 993 of 993 times since the extension. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A highlight the options menu changed that C has not drawn yet: a pet after `petattr` is set while `hilite_pet` is off, or a status field after a `hilite_status` rule is added while highlighting is on. A Livesnap save taken then reloads with the highlight drawn. | Setting `petattr` turns `hilite_pet` on (`options.c` `optfn_petattr()`), and a new status rule applies, but C redraws neither the pet nor the field until it changes, so the screen keeps the old attribute. `phase2/state/FIELDS.md` section 14 records each drawn square's glyph (`drawnGlyphs`) and the status line's time, but no attribute, so no save can carry it. It was found in the Livesnap round-two survey and has not yet been put to Vincent. | The boundaries before the pet or field is next drawn: 2 of 32 and 30 of 33 boundaries of two synthetic games, recorded in C, that set `petattr` and add the rule `gold/always/red` from the full options menu. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| With `statuslines:3`, a Livesnap import of a screen where map row 20 and the first status line overlap. The import draws the map and then the status lines, so screen row 21 shows status text where the exporting game had drawn map glyphs over it, or the reverse. | The tty map's last row and a three-line status block share screen row 21, and whichever C drew last shows. `phase2/state/FIELDS.md` section 14 records the map's drawn glyphs and the status line's state, but not which of the two covers each cell of that row, so no save can carry it. Drawing the map after the status lines, as one `flush_screen()` does and as jon-bell's and serteal's engines import, failed 2,823 of the 3,859 reloads of the 74 `statuslines:3` recordings, against 2,653 with the status drawn last (reload sweep of 2026-12-01, every fifth boundary, 60 keys). On 2026-12-02 the import screen alone, at every fifth boundary of the same 74 recordings, differed at 511 of the 3,859 imports with the status drawn last and at 690 with the whole map redrawn after it (`display.c` `redraw_map()`). In the first 20 of the 511 inspected, the exporting game showed map row 20 across the whole row, because the map was redrawn there after the status line was last drawn; in the port's replay of `recordings/synthetic/rc-options-g00540.session.json` the first status line showed only from the level change at step 1281 to the magic mapping at step 1282. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | 18 of the 410 synthetic games, all with `statuslines:3`, for example `recordings/synthetic/level-loading-g00492.session.json` at boundary 113 and `recordings/synthetic/rc-options-g00540.session.json` at 1063. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game that has entered a shop with its shopkeeper away. On entering that shop again the import repeats "This shop seems to be untended." (or "deserted"), which C does not. | `shk.c` `u_entered_shop()` keeps the shops it has reported in the function-static `empty_shops[]`, which no save holds and `phase2/state/FIELDS.md` has no field for; a C restore starts it empty, as the import does. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | `recordings/synthetic/bot-depth-g00027.session.json` at boundary 545, twelfth key, and `recordings/synthetic/coverage-directed-late-game-g20-00819.session.json` at 513, 63rd key ("This shop is deserted."). | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of another writer's save of a debug-mode game whose `WIZKIT` file could not be read, taken before anything has redrawn the map since the error. The exporting game's map rows still show C's error text, or are blank where the error was cleared, and its cursor stays at recorder patch 006's raw cursor; the import shows the map with the cursor on the hero. Our own records carry the screen and the raw cursor in the presentation extension `io.github.vtjeng.teleport.tty-screen.v1` (`js/livesnap.js` `ttyScreen()`), so the judge's reload of our own save keeps both. | The error is raw-printed before play and stays on screen until a redraw covers it, and the screen it leaves can stay blank although the screen buffer (`gg.gbuf`) holds the map. `phase2/state/FIELDS.md` section 14 records the buffer's drawn glyphs and the message window, not raw-printed text or what the terminal shows, so no save can carry it. At each of these boundaries, every map cell where the import differs from the exporting game equals what `^R` draws in the exporting game, and the exporting game's screen equals C's recording. Debug mode is in the judge's scope. It was found in the differential Livesnap sweep of 2026-11-29 and widened on 2026-12-02; it has not yet been put to Vincent. | 24 of the 148 `import map` failures of the reload sweep of 2026-12-02 at 55db6f89 (every fifth boundary), in 15 recordings under `recordings/files.c/` whose names start with `wizkit-`, `recordings/quest.c/artitouch-wizkit-startup.session.json` and `recordings/questpgr.c/wizkit-own-quest-artifact-skips-pager.session.json`; for example `recordings/files.c/wizkit-home-config-choose.session.json` at boundaries 2 and 8. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| The slot of a wrapped message-history ring. A Livesnap import puts the next write slot at 1, so with `msg_window:combination` a second `^P` shows the previous message, where C opens the full history if its next write slot was 0. | `topl.c` `tty_doprev_message()` compares `maxcol` with `maxrow - 1`, which never holds while `maxrow` is 0. `phase2/state/FIELDS.md` 12.2 records the ring's order but not its slots, and every other slot behaves alike; a continuous game is at slot 0 once in each ring's length of messages. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | An import of a game whose ring has wrapped and whose next write slot was 0; none of the swept games. | The comment in `js/livesnap_import.js` `restoreHistoryState()`. |
| A Livesnap import of a game whose rc file named a symbol set that does not exist after one that does (`symset:DECgraphics` then `symset:nosuchset`), once the game has chosen the default symbols in play. The import shows the rc file's set again. | `symbols.c` `clear_symsetentry()`: the failed selection clears the set's name and handling but leaves the earlier set's symbols displayed, so the game shows DECgraphics under no set name, as the default symbols do. `phase2/state/FIELDS.md` 14 `primarySymbolSet` is null in both states, and an import that keeps the rc file's symbols for a null set is right before the change and wrong after it. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | `recordings/synthetic/interface-probes-p3-00010.session.json` at boundaries 245, 256, 275, 284, 327, 340, 347 and 377, after the `O` menu, closed at step 245, chooses the default symbols: 8 of the 148 `import map` failures of the reload sweep of 2026-12-02 at 55db6f89 (every fifth boundary). | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of another writer's record of a game whose last travel command ended without travelling ("You are already here.", or no destination set), once the travel prompt has left the message history. Later position prompts in the import omit "(no travel path)" from their autodescribe text. Our own records carry the flag in the presentation extension `io.github.vtjeng.teleport.tty-screen.v1` (`js/livesnap.js` `ttyScreen()` `getlocTravelMode`), so the judge's reload of our own save keeps it. | `cmd.c` `dotravel()` sets `iflags.getloc_travelmode` and `dotravel_target()` returns before clearing it on those two paths, so C keeps describing every later `getpos()` square as a travel destination. `phase2/state/FIELDS.md` has no field for the flag, so the import derives it from the message history (`travelModeFromHistory()` in `js/livesnap_import.js`): set when the newest "Where do you want to travel to?" is followed, past `getpos()`'s own messages, by one of those two lines. A prompt that has left the ring, a menu-picked travel and a later `#therecmdmenu` travel leave no such trace, and the flag then stays clear. It was found in the differential Livesnap sweep of 2026-11-29 and narrowed in the reload sweep of 2026-12-01; it has not yet been put to Vincent. | Measured on 2026-12-01 at every command boundary of the 491 synthetic games, sessions and recordings that press `_` and of the 669 p2x games: the flag was set at 35,883 boundaries, the derivation set it at 21,331 of them and at no boundary where it was clear. The p2x reload check (every 30th boundary, 30 keys) went from 43 to 24 differing reloads of 1,754, all 24 of this kind. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game that chose "look at" from a `#herecmdmenu` or `#therecmdmenu` menu. A later `#therecmdmenu` in the import asks "In what direction?"; C opens the menu for the square looked at. | `cmd.c` sets `gc.clicklook_cc` for that menu entry and only `dotherecmdmenu()` clears it, which then uses the square instead of asking. `phase2/state/FIELDS.md` has no field for it. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | `recordings/synthetic/interface-probes-p3-00013.session.json` at boundary 933. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a screen where the recorder drew a symbol its capture does not copy: a UTF-8 customization or set (`SYMBOLS=...:U+...`, `Enhanced1`, `Enhanced2`), or a byte the capture skips (a control byte such as `SYMBOLS=S_room:^A`, or one of the high bytes `js/symbols.js` `nomux_g_putch_byte()` lists). The import shows the square as its symbol draws it, usually blank, where the exporting game still showed the character drawn there before. | The recorder's capture (`nethack-c/patches/006-nomux-capture.patch`) does not copy the UTF-8 byte sequence into its screen, and its `nomux_putch()` skips every byte it reads as below 32, so the square keeps its previous character (`js/display.js` `glyphPresentation()`). `phase2/state/FIELDS.md` 14 records the glyph drawn there, not the character left on the screen, so no save can carry it. At each of these boundaries, every map cell where the import differs from the exporting game equals what `^R` draws in the exporting game, and the exporting game's screen equals C's recording. It was found in the differential Livesnap sweep of 2026-11-29 and widened on 2026-12-02; it has not yet been put to Vincent. | 106 of the 148 `import map` failures of the reload sweep of 2026-12-02 at 55db6f89 (every fifth boundary), in 10 recordings: `recordings/synthetic/level-loading-g00372.session.json` (87, among them boundary 522, a warning digit left under an `S_unexplored` customization), `recordings/synthetic/level-loading-g00105.session.json` (6), `recordings/synthetic/pilots-b13-v4-p4-00081.session.json` (3, from 277), `recordings/wintty.c/control-byte-map-symbols.session.json` (3), `recordings/synthetic/interface-probes-p1-00026.session.json` (2), and one each in `recordings/display.c/utf8-shadow-unflushed-pet-trail.session.json`, `recordings/wintty.c/legacy-utf8-symset-first-byte.session.json`, `recordings/pager.c/farlook-ibm-high-byte-with-control-low-bits.session.json`, `recordings/pager.c/look-lists-control-byte-SYMBOLS.session.json` and `recordings/display.c/rogue-epyx-glyph-colors.session.json`. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game whose `S_unexplored` symbol is not blank (`SYMBOLS=S_unexplored:...`), saved while squares the hero has never seen are blank on the screen. The import draws them with the symbol. While the hero is engulfed it is the reverse: squares the engulfing box left showing the symbol are blank after the import. | C leaves some never-seen squares blank: `display.c` `row_refresh()`, which `wintty.c` `docorner()` calls when a window closes over the map, skips a square whose glyph is `GLYPH_UNEXPLORED`, while a full redraw (`docrt()`) draws it with the symbol. `phase2/state/FIELDS.md` 14 records drawn glyphs, and a blank never-seen square and one drawn with the symbol have the same glyph, so no save can tell them apart. At each of these boundaries, every map cell where the import differs from the exporting game equals what `^R` draws in the exporting game, and the exporting game's screen equals C's recording. It was found in the reload sweep of 2026-12-02 and has not yet been put to Vincent. | 9 of the 148 `import map` failures of the reload sweep of 2026-12-02 at 55db6f89 (every fifth boundary), in 7 recordings: `recordings/wintty.c/docorner-story-window-leaves-unexplored-blank.session.json` at boundaries 1 and 7, `recordings/pager.c/do_screen_description-symbol-overrides.session.json` at 33 and 61, and one each in `recordings/wintty.c/docorner-story-window-leaves-unexplored-blank-decgraphics.session.json`, `recordings/display.c/redraw-map-reprints-unexplored-getdir.session.json`, `recordings/display.c/redraw-map-reprints-unexplored-getpos.session.json`, `recordings/detect.c/unexplored-symbol-terrain-view.session.json` and `recordings/display.c/swallowed-erase-shows-unexplored-symbol.session.json` (engulfed). | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of another writer's record of a game that set `statuslines` in play on a 24-row terminal, after which C clips the map. The import shows the map unclipped, so its rows are offset from the exporting game's. Our own records carry the clipping in the presentation extension `io.github.vtjeng.teleport.tty-screen.v1` (`js/livesnap.js` `ttyScreen()` `clip`), so the judge's reload of our own save keeps it. | `wintty.c` `tty_preference_update()` calls `newclipping()` for a `statuslines` change made in play, which turns clipping on when the terminal has fewer than `1 + ROWNO + statuslines` rows, and `tty_cliparound()` then scrolls the map to keep the hero in view. A game whose rc file sets `statuslines:3` never calls it and does not clip. `phase2/state/FIELDS.md` 14 records `statusLines` but no clipping state, so the two games give the same record, and the import, like a C restore, does not clip. It was found in the reload sweep of 2026-12-02 and has not yet been put to Vincent. | `recordings/wintty.c/statuslines-in-game-clips-map.session.json` at boundary 15: 1 of the 148 `import map` failures of the reload sweep of 2026-12-02 at 55db6f89 (every fifth boundary). | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a debug-mode game after `#wizloadlua` loaded a level script over the current level. The import sees the level as its terrain blocks sight; the exporting game still sees through the vision table the old level left. | `#wizloadlua` rebuilds the map without a vision reset, so `vision.c`'s clear table (`viz_clear`) disagrees with `does_block()` on 679 squares, and monsters seen by infravision across them show in C and not in the import. `phase2/state/FIELDS.md` holds no vision table, so the import rebuilds it from the terrain (`vision.c` `vision_reset()`). Debug mode is in the judge's scope. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | `recordings/synthetic/pilots-b14-v3-p3-00010.session.json` at boundaries 486, 635 and 854, after `#wizloadlua minefill` at step 163. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game whose vision table is older than its terrain: a door, boulder, cloud or other blocker changed out of sight since the last vision recalculation. The import sees what a new recalculation sees, and monsters shown, hallucinated names and later screens can differ. | `vision.c` `block_point()` and `unblock_point()` ask for a full recalculation only when the square is in sight, so C keeps the old could-see table (`viz_array`) until something else asks for one. `phase2/state/FIELDS.md` holds no vision table, so the import rebuilds it from the terrain (`vision.c` `vision_reset()` and `vision_recalc()`). It was found in the reload sweep of 2026-12-01 and has not yet been put to Vincent. | `recordings/synthetic/level-loading-g00492.session.json` at boundaries 1092 and 1102, where the hallucinated names then differ and `recordings/synthetic/coverage-directed-late-game-g20-00151.session.json` at 741; in both, squares became clear after the last recalculation. | `node scripts/livesnap-roundtrip.mjs --deep` shows `viz_array` differing at the import. |
| A Livesnap import of a game that has dismissed a `--More--` with ESC. Afterwards C also accepts `^A` at a `--More--`; the import does not until ESC dismisses one again. | `getline.c` `xwaitforspace()` sets `ttyDisplay->dismiss_more` to 1 when ESC answers `--More--`, and only the `^P` paths of `topl.c` and `tty_message_menu()` reset it; 1 is `^A`, the key `xwaitforspace()` then also accepts. `phase2/state/FIELDS.md` has no field for it, and the import starts it at 0, as a C restore in a new process does. It was found in the reload sweep of 2026-12-01 and has not yet been put to Vincent. | At 80,418 of 90,856 command boundaries of the 461 synthetic games and sessions the flag is 1. A reload differs only when `^A` is then pressed at a `--More--`: `recordings/cmd.c/named-movement-commands.session.json` at boundary 137 and `recordings/wintty.c/legacy-escape-arms-ctrl-a.session.json` at 3. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import that would print something: a debug-mode game with a wished-for wall that `display.c` `wall_angle()` cannot draw, or a debug command that left a report pending. The import refuses it with "the Livesnap import waited for a key", so the judge would stop the session there. | The import's redraw recalculates vision, and `wall_angle()` reports the wall with `impossible()`, which waits at `--More--`. A generic player name such as `player` no longer stops an import: since 2026-12-02 the import keeps the name the exporting game accepted, where `restore.c` `restgamestate()` would ask again. It was found in the reload sweep of 2026-12-01 and has not yet been put to Vincent. | 7 of the 72,224 boundaries of the reload sweep of 2026-12-02 at 7e6bc05c, in 5 recordings: `recordings/display.c/wall-wish-turns-closed-door-wall-into-tee.session.json` at boundary 50, `recordings/display.c/wall-wishes-turn-closed-door-wall-into-corner.session.json` at 50 and 95, `recordings/dog.c/portal-nowhere-jingle-monster-arrival.session.json` (two boundaries), `recordings/mon.c/wizmakemap-removes-newt-from-secret-door.session.json` and `recordings/pline.c/wizloadlua-tut1-sensed-appearance-lines.session.json`. | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap import of a game whose alignment abuse rose after its first class-specific monster creation. Monster classes are then filled in another order, so `mkclass()` weighs other candidates and makes other monsters. | `makemon.c` sorts `mongen_order[]` by class and difficulty once, at the first `mkclass()` of the process, and `mon.c` `adj_erinys()` later raises the erinys's difficulty with `u.ualign.abuse` without sorting again. `phase2/state/FIELDS.md` has no field for the order, so the import sorts with the current difficulty, as a C restore in a new process does. It was found in the differential Livesnap sweep of 2026-11-29 and has not yet been put to Vincent. | `recordings/synthetic/coverage-directed-depth-g01199.session.json` at boundary 281, 51st key, where the erinys has moved from among difficulty 11 to difficulty 18.. In the reload sweep of 2026-12-01 the same order drew a different demon in `msummon()` in `recordings/mthrowu.c/aklys-return-throttle-return.session.json`, `recordings/muse.c/monster-djinni-verbalize-quoted.session.json`, `recordings/mhitu.c/mswings-display-owner-swing.session.json`, `recordings/muse.c/reflection-discovery-owner-reflection.session.json` and `recordings/minion.c/msummon-species-cross-seed.session.json`, and in the recordings that share their games. Sorting at import with the erinys difficulty of abuse 0 instead was measured and rejected: over the 461 synthetic games and sessions, at 7,022 boundaries with abuse 3 or more and the order already sorted it matches the exporter at 5,861 where the current sort matches at 1,128, but at 8,484 such boundaries the order is not yet sorted, and there the current sort is the one the exporter will make. | | `node scripts/livesnap-roundtrip.mjs` reports it. |
| A Livesnap save on a level of dungeon -1, which a debug-mode wish for a magic portal reaches: `maketrap()` keeps the portal's destination at {-1, -1}, and stepping back onto it arrives there. `exportLivesnap()` throws, so the save fails. | C reaches the level only through `impossible()` reports (`dungeon.c` `builds_up()` finds no branch for dungeon -1), so its state there is an internal error, and FIELDS 0's `level:<ledger number>` has no ledger for it; any record the port wrote would be invented. A failed export leaves the session unrestored (FIELDS, "How reloads are scored"), as for any save the port cannot write. Decided by the lead on 12-01. | 100 command boundaries in 7 recordings, found by the Livesnap field-coverage survey (`.cache/lead/livesnap-coverage/`), among them `recordings/do.c/tourist-arrives-in-dungeon-minus-one.session.json` from boundary 51 and `recordings/dungeon.c/level-info-ledger-17987-wished-portal-arrival.session.json` from boundary 277. | `node scripts/livesnap-roundtrip.mjs --judge-config --every=1 <recording>` prints `export at <boundary> failed` for each; its summary counts only the imports. |
| 10 C changes between 5.0.0 and the Phase II reference `f08b2abe` that the port does not follow. | Each has a recorded reason: the change cannot show in tty play driven by keys, or it changes an order that no visible code reads. | No tty game shows a difference. | `tools/reference-delta/audit.txt`, "skipped with a recorded reason"; the reasons are in `tools/reference-delta/verdicts.mjs`. The same file's "missing" units are unfinished ports, not deliberate gaps. |
| 5 C files that the port does not port, and 60 C messages whose text it does not hold. | Each entry gives its reason and Vincent's approval. For example, the port keeps state between segments in `input.storage`, not in NetHack's save files. | No recorded game: the build leaves the code out, or the recorder refuses the input that reaches it. | `scripts/not-ported-by-design.mjs`; `scripts/c-message-exemptions.mjs`. |

One gap is in the kit's tools, not the port. The kit's
`scripts/record-session.mjs` returns when NetHack exits, often before the
game's last screen arrives, so a recording of a game that ends by itself
can lack its final step. It lost the final step in 13 of 17 game endings
tried on 2026-11-29. Record with `scripts/record-many.mjs` or
`tools/synthetic/record-session.mjs`, which wait for that screen, and leave
the kit's script unchanged. A final step missing from a judge recording
costs nothing, because the judge scores only the screens its recording
holds. Vincent decided on 2026-11-29 not to report it to the organiser.

The other pin files hold no deliberate gap. `NOT_GAP_LISTS` in
`scripts/deliberate-gaps.mjs` gives each one's reason:

- Reviewed equivalences, where the port does what C does by another route:
  `scripts/check-c-constants.test.mjs`, `scripts/front-pushed-lists.test.mjs`,
  `scripts/half-physical-damage.test.mjs`,
  `scripts/level-relative-times.test.mjs`,
  `scripts/menu-overlay-source.test.mjs`, `scripts/print-time-flags.test.mjs`,
  `scripts/rm-flags-overlay.test.mjs`, `scripts/room-index-lookup.test.mjs`,
  `scripts/visibility-predicate-reviewed.json`,
  `scripts/you-feel-literal.test.mjs`, `scripts/you-see-prefix.test.mjs` and
  `scripts/youprop-reads.test.mjs`. The `REVIEWED` and `REVIEWED_UNPORTED`
  lists in `scripts/column-zero-guard.test.mjs` record that each listed
  function tests a drawn column as C does, and claim nothing about other
  behaviour; the pin-file rule does not find them.
- C diagnostics that test a resource or state the port does not have, that
  cannot fire in C either, or that only a C bug fires:
  `scripts/c-diagnostic-markers.test.mjs`.
- Sites a source scan cannot read: `scripts/check-fixed-datetime.test.mjs`,
  `scripts/check-namespace-members.test.mjs`,
  `scripts/missile-callee-defaults.test.mjs` and
  `scripts/scatter-operations.test.mjs`.
- Tooling: `scripts/run-segment-imports.test.mjs`,
  `scripts/exception-count.test.mjs` and `scripts/deliberate-gaps.test.mjs`.
- Failures and unfinished ports: `scripts/known-failures.test.mjs` ("Known
  failures"), and `scripts/unreachable-guards.test.mjs` and
  `scripts/unsupported-operation.test.mjs`, which pin refusals of unported
  paths. The `Unsupported*Error` throws and the `unported` class of
  `scripts/throw-site-list.json` are unfinished ports as well.

### Fixes left out of the submitted code

Read this table before you investigate a difference it describes, because a
fix already exists. The judge scored each change flat or lower, and the added
bytes lower the maintainability factor, so on 2026-12-26 Vincent chose the
code of `9a5b343a` without them. Each commit below is in the history of
`main`, up to `edfbed49`, with a test or a recording of the behavior. To
restore a fix, cherry-pick its commits in the order given. Some fixes edit
the same code, so restore several in the order `git log --reverse` lists
them. "Our own records" are Livesnap records that this port wrote, which can
carry extra state in a presentation extension.

| Part | What the port does without the fix | Source | Commits |
| --- | --- | --- | --- |
| Base | Dismissing a full-screen menu redraws the whole map before "You notice" lines are answered. C keeps the menu on screen, with only the changed map cells drawn over it. | `display.c` `docrt_flags()`, `vision.c` `notice_all_mons()` | `17eb50d9` |
| Base | Turning `customsymbols` off in `#optionsfull` drops installed Unicode glyphs at once. C keeps them until the command ends. | `wintty.c` `tty_print_glyph()`, `options.c` `reset_needed_visuals()` | `d1cfd543`, then `322bb51d` and `0dba1ed7` for reloads and `7ac3d497` for a pinned count |
| Base | After `rest_on_space` binds Space and `#optionsfull` rebinds it, `&` still describes Space as `#wait`, and turning `rest_on_space` off unbinds the new command. | `cmd.c` `cmdbind_add()`, `update_rest_on_space()` | `aacff7d5` |
| Base | The parameter of an rc file's `BIND` is lowercased (`toggle(TiMe)`), and an empty one is not listed as `(null)`. | `cmd.c` `bind_key()` | `2bd0528b` |
| Base, Livesnap | A message that contains its own newlines, such as an options-file error, loses them after a save and restore or a Livesnap reload, so `^P` draws it differently. | `topl.c` `save_msghistory()`, `tty_putmsghistory()` | `8bbb386f` |
| Undo | With `AUTOCOMPLETE=undo,redo` in the rc file, or the same choice in the options menu, `#und` completes to `#undo`, and the `extmenu` menu lists both commands. | `UNDO.md`: the two commands "are never autocompleted" | `7508bf8c` |
| Livesnap export | `travelTarget` is null once travel ends, as FIELDS 5.1 words it. C keeps `u.tx` and `u.ty`. The judge scored both readings alike. | `cmd.c` `dotravel_target()` | `47ed1aa5` |
| Livesnap export | `commandBindings` omits a movement key, an alias such as `^L`, or Space unbound in play, so a reload binds it again. | FIELDS 4.6, `cmd.c` `reset_commands()` | `a1a35a95` |
| Livesnap export and import | `primarySymbolOverrides`, `rogueSymbolOverrides` and `warningCodePoints` always hold their defaults, and an import ignores the record's values. | FIELDS 14, `symbols.c`, `options.c` `assign_warnings()` | `0c516463` |
| Livesnap export and import | `recoverableRememberedText`, the leading spaces hidden before an engraving's remembered text, is neither written nor read. | FIELDS 9.2, `engrave.c` `rest_engravings()` | `3f35853a` |
| Livesnap export | A wrapped pending message appears in `stagedMessages` without its newlines. | FIELDS 14, `topl.c` `update_topl()` | `357f7256` |
| Livesnap export | After an ordinary restore, an interrupted engraving keeps its text position and stylus. C holds neither. | `restore.c` `restgamestate()` | `ebed8041`, then `edfbed49` for its recording and test |
| Livesnap export and import | The record shares the status-highlight arrays with the running game, so play after an export or import changes the record. | `botl.c` `status_hilite_times` and the arrays saved with it | `4a777a02` |
| Livesnap import | A key bound in play to `h`, `K`, `y` or Space comes back unbound, because the import applies the keyboard layout after the bindings. | FIELDS 4.6, `cmd.c` `reset_commands()` | `25cc583d` |
| Livesnap import of our own records | Four values that FIELDS does not record return to their defaults: the extended-command key, the key that dismisses `--More--`, the `#therecmdmenu` square and the next message-history slot. The command that Space had before `rest_on_space` is also lost. | `cmd.c`, `getline.c`, `topl.c` | `0b703670`, `3cea204f` |
| Livesnap import | A title highlight rule added in play is lowercased. | `botl.c` `status_hilite2str()`, `parse_status_hl1()` | `26eb13a2`, then `8712acf0` for a pinned count |
| Livesnap import | A coalesced condition highlight rule that names 16 or more conditions is dropped. | FIELDS 14, `botl.c` `splitsubfields()` | `65b39f60` |
| Livesnap import | An engraving or message that holds a non-ASCII byte is sized one byte too long per such byte, which `#stats` shows for engravings. | `engrave.c` `make_engr_at()`, `topl.c` `remember_topl()` | `0ec158ca` |
| Livesnap import | A genocided species gets `G_GENOD` without `G_NOCORPSE`, so later random calls can differ. | `read.c` `do_genocide()`, `do_class_genocide()` | `43a1e9b0` |
| Livesnap import | The import's redraw can record a discovery that the exporting game had not made. | FIELDS 6.1 and 7.1, `display.c` `map_object()` | `0ac7e091` |

### Differences found in December without a published fix

These differences were found between 2026-12-22 and 2026-12-25. "Audit" marks
one that a Codex audit reproduced and that has not been reproduced separately.
Each affects Livesnap only, except where the row says otherwise.

| Difference | Source | Reach |
| --- | --- | --- |
| `#wizloaddes` of a tower level on dungeon level 1 creates an up ladder whose destination is level 0. The export writes null, which the kit's schema rejects, so every later record of that game is invalid. | `sp_lev.c`; FIELDS 9.3 gives no value for it. | Debug mode: 26 save points in 2 generated games. |
| After an import on the Rogue level with the `RogueEpyx` symbol set, the status line's gold symbol is blank. The exporting game shows `$`. | `do.c` `goto_level()` calls `check_gold_symbol()` after `assign_graphics()`; the import does not. | A save on the Rogue level with that symbol set. |
| The port reads `customcolors`, and its table of UTF-8 symbols, each time it draws a glyph. C reads the installed customizations. This affects Base. | `wintty.c` `tty_print_glyph()`, `glyphs.c` | An option changed in `#optionsfull` before the screen is redrawn. No recording reaches it. |
| The magic portal out of Fort Ludios has a null destination level in the export while the fort's entrance is unplaced. C's trap already holds a copy of the unplaced destination, whose ledger number equals a real level's. FIELDS does not say which to write. | `mklev.c` `place_branch()`, `mkmaze.c` `mkportal()` | A debug-mode level teleport to the fort before its entrance exists. |
| After a reload, a later `#wizloadlua` can build a different level, because the free rectangles, room groups and Lua state counter are not saved. Audit. | `rect.c` `rnd_rect()`, `mklev.c` `makecorridors()`, `nhlua.c` | Debug mode: 6 of 52 early Lua reloads. |
| Some keyboard changes made in play reload differently, including direction keys and several bindings of one command. Audit. | `cmd.c` `reset_commands()`, `get_changed_key_binds()` | 76 differences in the audit's keyboard probes, before the fixes in the table above. |
| A status-highlight threshold of 2147483648 or more wraps in the saved rule. Audit. | `botl.c` `status_hilite2str()` | 20 of 112 probes changed the screen or the saved rule. |
| Removing the name of an object or monster leaves an empty structure in C, which `#stats` counts. A reload drops it. Audit. | `do_name.c` `free_oname()`, `free_mgivenname()` | `#stats` after a reload: 15 probes. |
| After a hero who quit the tutorial while in another form is reloaded, the hero's speed can differ. Audit. | FIELDS has no field for the separate form C keeps. | One probe: speed 12 after the reload, 16 before it. |

## Local recordings and the judge's host

Read this section before comparing the port with a recording you made
locally. The judge's reference recordings were made by a recorder built and
run on macOS (`docs/recording-environment.md`). Local recordings come from
the same patched source, usually built on Linux. A few strings in NetHack
are chosen when the program is compiled or depend on the environment it
runs in, so a recording can show text that depends on its host, although
the game, its RNG calls and the rest of its screens are the same. The port
prints the judge's macOS text. The recorder now prints that text too: on
Linux, `nethack-c/build-recorder.sh` applies a macOS-output profile (see
"Linux output profile"), and on every host the recorder prints the judge's
`HOME` (patch 008). Four measured differences remain: a key binding that
depends on uninitialized memory, the C library's regular expressions, the
order in which the C library's `qsort()` calls its comparator, and three
paths on which macOS ends the process with `SIGABRT` where Linux does not.
The port follows macOS in the key binding. Judge tests settled the regex,
the `qsort()` order, the `SIGABRT` at the saved-games menu and APFS's
case-insensitive file names on Linux: the port has no macOS code for them,
and the macOS recordings of those paths no longer match it.

### macOS-only recipes

A recipe whose committed recording must come from the macOS recorder,
because a Linux recorder records it differently or not at all, has the
top-level field `"recordOn": "macos"` beside its comment. A recipe without
the field records alike on every host. `scripts/recipe-host.mjs` defines
the field; everything that asks whether a recipe is macOS-only calls its
`isMacosOnly()`, or its command line from a shell script:

```sh
node scripts/recipe-host.mjs recipes/cmd.c/bind-new-key-live.session.json
```

It prints each named recipe that is macOS-only and exits 1 on a recipe it
cannot read. `scripts/record-session.mjs` copies top-level recipe fields
into the recording, so the recording carries the field too; the judge's
scorer reads only each segment's `seed`, `datetime`, `nethackrc` and
`moves`, so the field does not affect scoring. On a host other than macOS,
`experiments/host-parity/check-changed-recordings.sh` lists the changed
macOS-only recipes in `<out-dir>/macos-only.txt` and leaves them to the
macOS recordings workflow instead of recording them, and
`record-session.mjs` warns when it records one.

Give a new recipe the field when its recording must come from macOS, and
say why in its comment. `scripts/recipe-host.test.mjs` fails when a
comment says to record the recipe on macOS and the field is missing, when
a recipe and its recording disagree about the field, and when a
macOS-only recipe falls under none of the host differences it names: the
regex and `qsort()` recipes listed for the macOS recorder, the key
binding, `SIGABRT`, and file names on APFS, which ignores case and
refuses names that are not UTF-8 (`scripts/playground-case.test.mjs`).
The tests
that pin macOS recordings (`scripts/macos-abort-recordings.test.mjs`,
`bind-keys-live.test.mjs`, `posixregex-recordings.test.mjs`,
`sortloot-order-recordings.test.mjs` and `playground-case.test.mjs`) also
fail when one of their recordings lacks the field or a control has it.

### Known differences

These differ for host reasons. The first three are compile-time choices:
`include/config1.h:43-44` defines `MACOS` when the compiler defines
`__APPLE__` and `__MACH__`, and the C source picks a different branch for it.
The last column says what a recorder built from this repository prints.

| Where it shows | macOS (judge) | Linux, upstream build | Source | This repository's recorder |
| --- | --- | --- | --- | --- |
| The `v` and `#version` text | `MacOS NetHack Version 5.0.0 ...` | `Unix NetHack Version 5.0.0 ...` | `PORT_ID` in `include/global.h:191-193` (`__APPLE__`) and `:217-219` (`UNIX`), put into the version string by `src/mdlib.c:341` | macOS text on both hosts (Linux profile) |
| Eating an apple | `Delicious!  Must be a Macintosh!` | `Core dumped.` | `src/eat.c:2179-2185`, `fprefx()`: the `MACOS` branch comes before the `UNIX` one. A pear prints `Core dumped.` on both hosts. | macOS text on both hosts (Linux profile) |
| The build options in `#version` | `strong PRNG seed from /dev/random` | `strong PRNG seed from /dev/urandom` | `DEV_RANDOM` in `include/unixconf.h:424-430`, printed by `src/mdlib.c:511-513`. The extra letter can move a line break in the paragraph that follows. | macOS text on both hosts (Linux profile) |
| Binding a key from the options menu to `nothing` or to a command without a parameter | `Key binding failed?!` | The key is bound | `handler_rebind_keys_add()` in `src/cmd.c` appends the command name to an uninitialized buffer, so the result depends on stack contents; see below | Differs: Linux binds the key. The port fails as macOS does, and the recordings of this path are made on macOS. |
| A `MENUCOLOR`, `MSGTYPE` or `AUTOPICKUP_EXCEPTION` pattern, from the config file or typed in the options menu | Apple Libc's regex (TRE): BSD error texts, `\w` and `\1` literal, `[[:<:]]` accepted | glibc's regex | `sys/share/posixregex.c` calls the host's `regcomp()`, `regexec()` and `regerror()`; see below | Differs. The port follows macOS (`js/regcomp.js`), as in Phase I, although the judge's recorder runs Linux; see below. |
| The order of the discoveries list (`\`) within a class, after a sorted object list first shows objects the hero had not yet seen | The order in which Apple Libc's `qsort()` first compares the objects | The order in which glibc's merge sort first compares them | `sortloot_cmp()` in `src/invent.c` marks an object encountered the first time the sort compares it; see below | Differs. The port follows Linux (`js/hacklib.js` `msort()`); the committed recordings of these paths are the macOS ones. |
| Picking a saved game whose name has 16 or more characters from the saved-games menu, or moving a position prompt's cursor onto an engraving with 219 or more remembered characters (221 on a headstone) | The process ends in `SIGABRT`: Apple Libc's checked `strcpy()` and `strcat()` (`__strcpy_chk`, `__strcat_chk`) call `abort()` | The copy overflows and the game goes on | `Strcpy(svp.plname, ...)` in `restore_menu()` (`src/restore.c:1599`); `Strcat(temp_buf, ")")` in `do_screen_description()` (`src/pager.c:1613`) | Differs. The port goes on as Linux does at `restore_menu()` and never modelled the `do_screen_description()` abort; the committed recordings of these paths are the macOS ones. |
| `:` (menu search) at the saved-games menu | The prompt opens, typed text appears where the menu left the cursor, and Return or Escape ends in `SIGABRT` | The process dies at `:` | `hooked_tty_getlin()` (`win/tty/getline.c:50`) reads `wins[WIN_MESSAGE]` before `WIN_MESSAGE` exists, which is undefined behaviour; the macOS build has `ttyDisplay` in that slot, a Linux build a null pointer | Differs. The port dies at `:` as Linux does; the committed recording is the macOS one. |
| The options help text (`Set options as OPTIONS=<options> in ...`) and other messages that name the config file | The judge's `HOME`, given in `docs/recording-environment.md` | The `HOME` the game runs with | `src/options.c:9471` prints `get_configfile()`, which is `$HOME/.nethackrc`. The path's length decides how many lines the help text takes, and so which lines fall on each page of the pager. | The judge's path on every host (patch 008) |

Save files are compressed with `/usr/bin/compress`, as on macOS
(`COMPRESS` in `include/config.h`). Most Linux hosts lack that program;
there `nethack-c/build-recorder.sh` points `COMPRESS` at gzip instead,
because a missing compressor makes NetHack print an error and an extra
`--More--` after every save. With gzip the save file is named `.gz`
rather than `.Z`; no recorded screen has shown that name. On Debian or
Ubuntu, `sudo apt install ncompress` provides `/usr/bin/compress`, and
the next build uses it.

### The judge's HOME

`scripts/record-session.mjs` runs each game with `HOME` set to a directory
it creates with `mkdtemp()`, and writes the segment's `nethackrc` there.
NetHack would print that path, `/tmp/nh-rec-XXXXXX/home/.nethackrc`,
wherever it names its config file. Patch 008
(`nethack-c/patches/008-shown-config-home.patch`) adds
`shown_configfile()` to `src/cfgfiles.c`: once `fopen_config_file()` has
opened `$HOME/.nethackrc`, it stores the file's name as
`$NETHACK_SHOWN_HOME/.nethackrc`. The game still reads the local file.
`record-session.mjs` sets `NETHACK_SHOWN_HOME` to `RECORDER_HOME` from
`js/cfgfiles.js`, the value the port prints, so C prints the judge's path
and the two cannot drift apart. `#saveoptions` writes to the stored name,
as the judge's recorder did; where that directory does not exist, its
`fopen()` fails without a message.

Patch 010 (`nethack-c/patches/010-shown-wizkit-home.patch`) does the same
for the one other message that names a file under `HOME`. In debug mode,
`fopen_wizkit_file()` in `src/files.c` falls back to `$HOME/<WIZKIT>` and,
when that open fails with an error other than ENOENT, prints the name it
tried. The patch prints that name with `$NETHACK_SHOWN_HOME` in place of
`$HOME`; the open itself still uses the local `HOME`.

The macOS measurement below predates patch 008, so its recordings show
the temporary `HOME`. Re-run the macOS workflow after this change reaches
`main` to measure the patch on macOS.

### Measurements

The macOS workflow below measured the differences on 1 November 2026
(run [41280653286](https://github.com/vtjeng/teleport-contest/actions/runs/41280653286),
commit `7ca77caf`, macOS 26.6.2, Apple clang 21.0.0), against a Linux
recording of the same 500 recipes at the same commit, both in standard
time:

- The RNG logs were identical in 498 of the 500 recipes. Screens differed
  in 223.
- Every differing screen falls into one of four kinds: `/dev/random` (192
  recipes) and `MacOS` (192, the same `#version` and banner screens), the
  apple message (33), and one key-binding difference (1, below). In one
  apple game (`g00203`) the RNG log also diverges from the step where the
  apple is eaten: the longer macOS message takes its own `--More--`
  before the rest of that turn's RNG calls.
- `CRASHREPORT` and `PANICTRACE` do not differ:
  `include/config.h:244-285` defines both for `MACOS` and for
  `__linux__`.
- No other compile-time branch or C library difference appeared in this
  sample. A difference in code the sample does not reach would not show.

The same 500 recipes, recorded on Linux with the profile and patch 008 and
compared with the same macOS recordings, also in standard time:

- The RNG logs were identical in 499 of the 500 recipes; `g04439` is the
  exception. Screens differed in 52.
- None of the three compile-time kinds remain.
- 51 recipes differ in the options help, because the macOS recordings show
  the temporary `HOME` and the Linux ones the judge's. The change of path
  also moves the help text's line breaks and pages, which the comparison
  reports as many small kinds.
- `g04439` still differs at the key binding.

`experiments/host-parity/README.md`, "Results", gives the counts and the
replays of both sets with the port.

### The key-binding difference

In `g04439` the player opens the options menu, chooses `bind keys`, then
`a - bind key to a command`, presses `o`, and at `Bind 'o' to what
command?` picks `r - down`. The macOS recorder prints `Key binding
failed?!`; the Linux recorder binds `o` to `down` and returns to the `Do
what?` menu, and the later keys play differently, so the RNG logs diverge
from step 396.

`handler_rebind_keys_add()` in `src/cmd.c` declares `char
cmdstr[BUFSZ];` without initializing it (line 2356), then builds the
command name with `Strcat(cmdstr, ec->ef_txt)` (line 2379), or
`Strcat(cmdstr, "nothing")` for unbinding (line 2363). `strcat()` appends
after the first zero byte, so the result is the command name only when
the buffer happens to start with a zero. Otherwise `bind_key()` finds no
command of that name and the menu prints `Key binding failed?!`. The
buffer holds whatever earlier calls left at that place on the stack. That
depends on the compiler and on the C library's own use of the stack, so
it can differ between macOS and Linux even though `strcat()` behaves the
same on both. A command that takes a parameter, such as `toggle`, writes
the buffer whole with `Snprintf()` (line 2376) and is unaffected.

macOS runs [41286167639](https://github.com/vtjeng/teleport-contest/actions/runs/41286167639)
(the probes in `experiments/host-parity/README.md`) and
[44607258217](https://github.com/vtjeng/teleport-contest/actions/runs/44607258217)
(the `recipes/cmd.c/*bind*-live` recipes; run 44605509215 recorded the
same steps) measured every path:

- Key first or command first, unbinding or binding a command without a
  parameter, to a bound or an unbound key: `Key binding failed?!`, and
  the binding is unchanged. A Linux recorder binds the key in every case.
- A bind without a parameter straight after a parameter bind in the same
  visit to the menu fails as well, on macOS only.
- A command with a parameter binds on both hosts; the macOS and Linux
  recordings of the three parameter recipes are identical.
- The RNG log is the same on both hosts in every one of these recipes;
  the screens differ from the failing bind on.

Those runs used the Phase I (5.0.0) source. The Phase II reference
includes curated fix 582c2955c (`phase2/BUGFIXES.md`, fix 29), which sets
`cmdstr[0] = '\0'` and remembers the previous command before
`bind_key()`, so every arm binds on both hosts and the menu prints
`Bound key ...` or `Changed key ...`. `handler_rebind_keys_add()` in
`js/cmd.js` follows the Phase II source, and
`recipes/cmd.c/rebind-keys-menu-plain-and-nothing.session.json` records it.
Bindings from the config file (`BIND=`, read by `options.c`
`parsebindings()`) never used this buffer.
The committed recordings of the options-menu rebind recipes,
`recordings/cmd.c/*bind*-live`, are therefore macOS recordings, made by
`macos-recorder.yml`, which records them into `cmd.c/` in its artifact.
Record them again on macOS, not with a Linux recorder;
`scripts/bind-keys-live.test.mjs` fails when a recording under
`recordings/` shows a `Strcat()` bind succeeding.

Recordings made on Linux disagree with the port on these paths. That
includes `g04439` in batch 1, which the port now fails against its Linux
recording and matches against macOS. A line-preserving edit to the Linux
profile that starts `cmdstr` with a nonzero byte could make Linux record
what macOS does.

### The regex difference

`sys/share/posixregex.c` compiles every `MENUCOLOR`, `MSGTYPE` and
`AUTOPICKUP_EXCEPTION` pattern with the host C library's
`regcomp(REG_EXTENDED | REG_NOSUB)` (line 70), matches with `regexec()`
and reports errors with `regerror()` (line 84). NetHack never calls
`setlocale()`, so the library runs in the "C" locale. macOS uses Apple
Libc's regex, TRE with FreeBSD's `regerror()`; Linux uses glibc's. They
differ:

- Every error text. For example, macOS prints `parentheses not balanced`,
  `repetition-operator operand invalid` and `trailing backslash (\)` where
  glibc prints `Unmatched ( or \(`, `Invalid preceding regular expression`
  and `Trailing backslash`.
- Patterns only macOS rejects: an empty pattern or alternative (`a|`,
  `|a`, `(a|)`: `empty (sub)expression`) and a repetition after another
  (`a**`, `a+?`, `a{1}{2}`), which TRE reserves.
- Patterns only glibc rejects: `[[:<:]]` and `[[:>:]]` (word start and
  end on macOS), `[[.space.]]` and the other character names of
  FreeBSD's `cname.h`, and `{,1}`.
- Meaning. Without `REG_ENHANCED`, which NetHack does not pass, TRE reads
  a backslash before any character as that character, so `\w`, `\s`,
  `\b`, `\<` and `\1` are the letters and digit; glibc reads them as
  operators and a back-reference. A `{` not followed by a digit is a
  literal brace on macOS, so `a{,2}` is the text `a{,2}`; glibc reads it
  as `a{0,2}`. A bound above 255 is `maximum repetition exceeds 255` on
  macOS.

The port follows macOS: `js/regcomp.js`, `js/regexec.js` and
`js/regerror.js` translate Apple Libc, unchanged since Phase I. The
judge's recorder runs Linux, but judge test 6 (commit 4498f99a, judged
flat on 10 December 2026) switched the port to macOS's regex with no
change in score, so no judged case reaches a pattern the two read
differently. Phase I's files add no bytes to the scored diff, so on 14
December 2026 the port of glibc 2.39 (`js/glibc_regex.js`) was removed
and the regex returned to them. The glibc port came back the next day,
when the judge's Undo score fell, and was removed again on 29 December
2026 as a size trial. To check the port against each host,
`experiments/host-parity/regex-oracle/` builds a small program that calls
the three functions as `posixregex.c` does and asks it 17,700 patterns
against 76 texts. `macos-recorder.yml` runs it and records the committed
recipes whose games compile a pattern, listed in
`experiments/host-parity/regex-oracle/recipes.txt`. In run
[44628090866](https://github.com/vtjeng/teleport-contest/actions/runs/44628090866)
glibc 2.39 differed from macOS on 10,422 patterns. The answers are in
`experiments/host-parity/regex-oracle/results/`, and
`scripts/posixregex.test.mjs` fails if the port's answer differs from
macOS's for any pattern.

`recipes.txt` lists 159 recipes. 38 are earlier recipes whose games
compile a pattern from a config line or the options menu; 32 of them
record alike on both hosts, and the other six differ:
`recordings/options.c/autopickup-exception-regex-errors`,
`handler_menu_colors-unmatched-bracket-and-paren-regex-errors-elf-priest`,
`handler_msgtype-trailing-backslash-regex-error-dwarf-valkyrie`, and
`recordings/posixregex.c/msgtype-fixed-repeat-backref`,
`trial-repeated-greeting` and `trial-simple-greeting-control`. The other
119 are the regex recipes of the second host-parity sample, committed as
`recipes/posixregex.c/re-*`; 75 of them differ
between the hosts. Two later additions,
`recipes/pline.c/tutorial-msgtype-stop-gnu-space-class-healer` and
`tutorial-msgtype-stop-word-boundary-monk`, stop on the tutorial's
pre-message only under glibc, which reads `\s` and `\b` as operators; the
screens are the same on both hosts and the random-number calls fall in
different steps. Each one that differs between the hosts still has
`"recordOn": "macos"` ("macOS-only recipes").

With the regex following macOS, the port matches 63 recordings less well
than the glibc port did, and one better; `score-baseline.json` holds
their figures. 49 are under `recordings/posixregex.c/`, 2 under
`recordings/options.c/` (the menu-colour and message-type regex-error
handlers above) and 12 under `recordings/synthetic/`, games whose
nethackrc holds a pattern the two libraries read differently. Judge
test 6 changed the same 63 recordings by the same amounts.

### The qsort() call order

Patch 002 (`nethack-c/patches/002-deterministic-qsort.patch`) replaces
every `qsort()` in NetHack with `nh_deterministic_qsort()`, which sorts an
array of element indexes with the C library's `qsort()` and breaks ties by
index. The sorted result is therefore the same on every host. The order in
which the library calls the comparator is not: glibc's `qsort()` is a merge
sort, and Apple Libc's is an insertion sort up to seven elements and a
quicksort above that, with a heapsort fallback.

One comparator has a side effect that shows the order. `sortloot_cmp()` in
`src/invent.c` classifies an object the first time it is compared, and
`loot_classify()` calls `observe_object()` when the hero is not blind,
which appends a type not yet encountered to the discoveries of its class.
The discoveries list (`\`) then shows the types in the order the sort
first compared them. Every sorted object list reaches this: the inventory
(`display_pickinv()`), and the pick-up, container and multiple-drop menus
(`query_objlist()` in `src/pickup.c`). It needs two or more types of one
class that the hero has not encountered, first observed by one sort: the
objects under the top of a pile the hero steps onto, or the contents of a
container. Objects acquired while blind qualify only in part. When
blindness ends, `learn_unseen_invent()` observes the inventory in its own
order, before any sort, except objects created with `dknown` set
(`clear_dknown()` in `src/mkobj.c`): armor other than the elven-to-orcish
shields and the shield of reflection, and amulets. Only those reach the
inventory sort unobserved. The other 13 comparators passed to `qsort()`
have no side effect.

The port follows Linux: `js/hacklib.js` `nh_deterministic_qsort()` sorts
with `msort()`, glibc's merge sort. The macOS translation of Apple Libc's
`qsort.c` and `heapsort.c` was removed on 11 December 2026, after a judge
test showed it lost a case. `experiments/host-parity/qsort-oracle/` builds
a program that sorts the wrapper's index struct with the host's `qsort()`
and prints every comparator call, for the 1,184 key arrays of 1 to 333
elements in `cases.txt`, and `scripts/hacklib-qsort.test.mjs` fails if the
port's calls differ from the glibc 2.39 log
(`experiments/host-parity/qsort-oracle/results/linux-calls.txt`).

`experiments/host-parity/qsort-oracle/recipes.txt` lists 17 recipes,
`recipes/invent.c/sortloot-blind-wishes-classify-order` and
`recipes/invent.c/sortloot-order-*`. In the same run, 15 of them recorded
differently on the two hosts, each in the order of one class on a
discoveries page, and two controls recorded alike. Their committed
recordings are the macOS ones, which the port no longer matches. The 15
that differ still have `"recordOn": "macos"` ("macOS-only recipes"), and
`scripts/sortloot-order-recordings.test.mjs` still fails when one of the
recordings lists a pair of discoveries in the Linux order. Re-recording
them on Linux and retiring those markers is outstanding.

### Private installs

`scripts/record-session.mjs` records every session from its own copy of
the recorder install, under its temporary directory. NetHack keeps each
game's lock and level files, its save file, bones files and the score files
in the install directory. Recordings that shared one directory could stop
after the first screen because another game held the lock, lose the save
file that their restore segment needed, or list another game on the
tombstone's score list. The copy leaves out those per-game files and lasts
for the whole session, so a save from one segment is still there for the
next. Concurrent recordings from one install are therefore safe.

Before each segment after the first, `record-session.mjs` also deletes the
lock and level files the previous segment left in its copy and keeps
`save/`. A segment that stops at a live prompt leaves its lock behind, and
without this the next segment's NetHack asks "There is already a game in
progress under your name. Destroy old game?" and exits. The judge's
recordings start such a segment as a new game
(`sessions/seed5002-wizard-coverage-pair`, segment 1), so their recorder
must have cleared the locks as well. A segment that saved its game leaves
no level files, and its save file stays for the restore.

### Daylight time and recordings

Without patch 009, a recording depends on whether New York is on daylight
time when it is made, not only on the recipe. The patched `calendar.c`
`time_from_yyyymmddhhmmss()` (patch 001) turns the recipe's `datetime` into
a clock time with `mktime()`, and copies `tm_isdst` from the current local
time first. The same `datetime` therefore becomes two clock times an hour
apart, and night, midnight, shopkeeper names (`shknam.c`, from
`ubirthday`) and some RNG calls can differ. Two local recordings of the 500
host-parity recipes, made on either side of the change at 06:00 UTC on
1 November 2026, differed in 39 recipes (5 of them in RNG). All 39 were
among the 372 recorded under different flags; the 128 recorded under the
same flag on both runs were identical.

The judge's reference recordings were all made on daylight time. The
judge's scorer, `frozen/ps_test_runner.mjs`, builds each segment's input
in `replayInputFor()` from `seed`, `datetime`, `nethackrc` and `moves`
only, so `runSegment()` never receives `recorderIsDst` and the port uses
its default, `JUDGE_RECORDER_IS_DST` in `js/calendar.js` (`true`). The
judge therefore replays every segment as a daylight-time recording, and
fails a recording that C made on standard time even when the recording
stores `recorderIsDst: false`.

`scripts/record-session.mjs` records every segment with the judge's
flag, whatever the date. It sets `NETHACK_FIXED_ISDST` to `1`, and
recorder patch 009 (`nethack-c/patches/009-fixed-isdst.patch`) uses that
value in place of the `tm_isdst` that patch 001 copies. `mktime()` reads
no other field of the copied time on Linux, so C produces what it
produced when the recorder ran in summer; this has not been checked on
macOS, whose `mktime()` may also read `tm_gmtoff`. `record-session.mjs` writes
`recorderIsDst: true` from the same constant. A recorder built before
patch 009 ignores the variable, so rebuild it with
`bash nethack-c/build-recorder.sh` before recording.

`scripts/diff-fresh.mjs` `runJsSession()`, which the
`.cache/tools/replay-check.mjs` helper also calls, and
`scripts/scan-sessions.mjs` pass the judge's four fields only, so they
replay as the judge does. Some `scripts/run-*.mjs` matrices still pass
each recording's own `recorderIsDst`; for a recording made with patch 009
that value is the default. Unit tests that pass `recorderIsDst: false`
exercise the standard-time branch of `time_from_yyyymmddhhmmss()` and are
unaffected.

The patch was checked on 1 November 2026, on standard time, against the
shared recorder, which was built without it:

- Recordings made with patch 009 of the three shop recipes withdrawn in
  89a6169d9 pass the judge's scorer. The withdrawn recordings, made
  without it on standard time, failed (`kick-shop-door-pay-damage-5520005`:
  RNG 5738 of 5771, screens 24 of 29).
- `kick-shop-door-pay-damage-5520005`, recorded with patch 009 as normal
  and under a `time()` shim (`LD_PRELOAD`) set to 15 July and to
  15 January 2026, gave three byte-identical recordings. Without the
  patch, the July recording was byte-identical to those three, and the
  January recording matched one made on the current date and differed
  from the July one.
- Recipes for committed recordings made on daylight time were recorded
  again with patch 009. All 96 recordings committed between 04:12 and
  23:00 PDT on 31 October, among them 14 two-segment recordings that are
  mostly save and restore pairs, had
  identical steps, and 94 were byte-identical; the other 2 differ only
  in a recipe comment edited later. Ten `shk.c` recordings that the
  recorder without the patch failed to reproduce on standard time were
  reproduced with identical steps. Older recordings that differ in both
  builds differ in RNG source line numbers or screens, from earlier
  recorder builds.

`cmd.c/toggle-bound-param-config` and `cmd.c/toggle-bound-param-menu`
were recorded on 1 November before patch 009 and store
`recorderIsDst: false`. Both pass the judge's scorer, and recording them
again with patch 009 changes only that field.

### Measuring the differences on macOS

The `macos-recorder.yml` workflow builds the recorder on a GitHub macOS
runner with `nethack-c/build-recorder.sh`, records the 500 recipes in
`experiments/host-parity/recipes/` and uploads the recordings as the
`macos-recordings` artifact. `experiments/host-parity/README.md` describes
how those recipes were chosen. The workflow runs only when started by hand,
from a branch that GitHub has seen, such as `main`.

To record from a throwaway branch (e.g., for a changed workflow, or extra
recipes), push it as `recorder/<name>`. This enables us to avoid the
automatically created Checkpoint workflow on branches named
`integration-checkpoint/<name>`.

```sh
git push -- https://github.com/vtjeng/teleport-contest.git HEAD:refs/heads/recorder/<name>
gh workflow run macos-recorder.yml --ref recorder/<name>
```

1. Start the workflow and find its run:

   ```sh
   gh workflow run macos-recorder.yml --ref main
   gh run list --workflow macos-recorder.yml --limit 1
   ```

2. When the run has finished, download its recordings into an empty
   directory:

   ```sh
   gh run download <run-id> --name macos-recordings --dir .cache/host-parity/macos
   ```

   `host.txt` in the artifact names the commit, the macOS version and the
   compiler. A recipe that failed to record is listed in `failed.txt`, and
   its log is under `logs/`.

3. Check out the commit that `host.txt` names, build the recorder if you
   have not (`bash nethack-c/build-recorder.sh`) and record the same recipes
   on Linux:

   ```sh
   experiments/host-parity/record-sample.sh .cache/host-parity/linux
   ```

   Both hosts use this script. A Linux build applies the macOS-output
   profile, so every kind the comparison still reports is a difference
   the profile does not cover. The script sets `TMPDIR=/tmp` so that both
   hosts record alike; a recorder built before patch 008 prints the
   temporary `HOME`, whose length is then the same on both hosts. A
   recorder built before patch 009 takes the current daylight-time flag,
   so compare its recordings only with ones made during the same
   daylight-time period (see "Daylight time and recordings").

4. Compare the two sets:

   ```sh
   node scripts/compare-host-recordings.mjs .cache/host-parity/macos .cache/host-parity/linux \
       --labels macOS,Linux --json .cache/host-parity/report.json
   ```

`compare-host-recordings.mjs` pairs recordings by file name. For each recipe
it reports whether the RNG logs are identical and which screens and cursors
differ, comparing screens only before the first RNG difference. It then
groups the differing words of every screen into host-difference kinds,
ordered by the number of recipes each affects. It lists recipes whose two
recordings have different `recorderIsDst` values but leaves them out of
the kinds. A difference that moves text
from one pager page to the next appears as several kinds, one for each run
of words that moved; the example step of each kind shows where to look.

### Linux output profile

`nethack-c/host-profiles/linux-macos-output.patch` makes a Linux build of
the recorder print the judge's macOS text for the three compile-time
differences above. `nethack-c/build-recorder.sh` applies it after the
`nethack-c/patches/` series whenever it builds on Linux; a macOS build
does not need it. Its three edits add `__linux__` to the condition that
chooses `PORT_ID "MacOS"` (`include/global.h`) and the apple message
(`src/eat.c`), and set `DEV_RANDOM` to `/dev/random` for Linux
(`include/unixconf.h`). It does not define `MACOS`, which would also
compile macOS-only code. The patch file's header explains each edit and
gives the measurement behind it.

The profile covers the measured list only. A compile-time difference in
code the 500-recipe sample does not reach would not have been measured;
when the macOS comparison reports a new kind, trace it in the C source
and add an edit to the profile.

Every edit to the profile, and patches 008 and 009, keeps the line numbers
of the file it changes. The RNG log names the C file and line of every
call (patch 003), so an added line in `eat.c`, `cfgfiles.c` or
`calendar.c` would change the logged line of every later call and
committed recordings would no longer record again identically.
`scripts/linux-macos-profile.test.mjs`,
`scripts/shown-config-home-patch.test.mjs` and
`scripts/fixed-isdst-patch.test.mjs` fail when a hunk moves a line
(`scripts/recorder-patch-lines.mjs`).

Recordings made with the profile and patch 008 need no host substitution
before they are compared with the port. Older Linux recordings still do:
`substituteHostStrings()` in `scripts/fresh-matrix.mjs`, which the matrix
runners `scripts/run-eat-one-turn.mjs` and
`scripts/run-help-version-information.mjs` apply, and the untracked
tooling under `.cache/c-diff/tools/` (`js-replay.mjs`), which also
replaces the temporary `HOME` path with the judge's. On a recording made
with the profile these substitutions find nothing to replace, so they are
left in place.

## Other workflows and scripts

- `lint.yml` runs ESLint on pushes to `main` and on pull requests.
- Three workflows run only by hand: `coverage.yml` reports the `js/` lines
  that neither the tests nor the fixed sessions execute, `score.yml` scores the
  fixed sessions, and `macos-recorder.yml` records the host-parity sample on
  macOS (see "Local recordings and the judge's host").
- `npm run score` runs `frozen/score.sh`, the judge's scorer.
- `npm run test:all` runs the same tests as `npm test`.
- A full local `npm test` on `ee49a85f0` took 15 minutes on the development
  machine (13,876 tests on 2026-10-31).
