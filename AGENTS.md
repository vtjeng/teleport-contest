# Teleport agent instructions

## How the work is organized

Vincent set this arrangement on 2026-10-31 and revised it for Phase II on
2026-11-28.

- One Claude Code session leads the work. It may delegate investigation and
  implementation to subagents, each in its own worktree, and verifies their
  results itself before integrating them.
- Run subagents on the lead session's own model. Use Fable only for a
  subagent working a case where an Opus subagent has stopped making
  progress, and record each such use in the work log with its reason.
- Keep a work log Vincent can read instead of the chat.

## Standing decisions

Vincent made these decisions between 2026-11-20 and 2026-12-01, and they
hold until he changes them. The work log at
https://claude.ai/artifact/G1KXkSFzwcJSi5qmFDtqug records each one, with
its date, under Settled. It also holds the plan for the next judge cycles.

### Priorities

- Correctness comes before code size.
- Put new work on Livesnap and Base. Extension and Undo score 25 of 25:
  give them no comparisons or agent work while they stay there
  (2026-12-01).
- Don't hold back a correctness change because of its size. Record each
  candidate's added bytes from `score-diff` in the work log, so the size
  work that follows Livesnap can find them.

### Judge cycles

The judge scores whatever `main` holds, about every eight hours. The
specifications and the C source leave some behaviour open, and the only
way to settle it is to publish one version and read the judge's score.
This file calls such a publish a judge test.

- When a change that should raise correctness is ready, publish it for
  the next cycle.
- A judge test can share that cycle only if it affects a different score
  part (Base, Livesnap, Undo or Extension). Otherwise it waits for the
  next cycle.
- Run each judge test as soon as a cycle is free for it. Don't save judge
  tests for the end of the month.
- Put several judge tests in one cycle when the score can still tell
  their effects apart, for example because each affects a different part.
- Decide each judge test by its points. When a part falls, revert the
  change. When it rises, keep it. When it stays flat, keep a change that
  makes the port match the C source, with a test that fails without it,
  even though it adds bytes. Revert a flat change that only chooses
  between readings the specifications and the C source leave open, if it
  adds bytes.
- Keep the work log's "Judge cycle plan" up to date, and say for each
  step whether it depends on an earlier cycle's result.

### Livesnap values

- When `FIELDS.md`'s wording and the value C stores disagree, write C's
  value. On 2026-11-30 the judge showed that the reference writer does
  this.

### Other decisions

- Cloud spending up to $100 in total is pre-approved. Report each run's
  cost, and keep a running total in the work log, taken from the
  `docs/cloud.md` ledger. Ask before a run that would take the total
  above $100.
- Debug mode counts as legal play. Exclude behaviour as "not legal play"
  only when it is an internal-error path, a state that no input can
  reach, or input the recorder refuses. List each exclusion in the work
  log's "Excluded as not legal play" section.
- Record known gaps in `docs/testing.md` under "Deliberate gaps". Don't
  report them to the organisers.
- You may run a competitor's public fork as a black box. Before reading
  or diffing a competitor's source, ask Vincent, and name the commit
  range and the reason.
- Compare against the two other teams that lead the score part you are
  studying, at the commits the judge last scored. Run
  `node .cache/lead/livesnap-bb/refs.mjs <livesnap|base|undo|extension>`
  first: it reads the leaderboard, checks both out and writes the
  `refs.json` that the comparison harness reads.
- When a rival's score in any part rises past ours by more than that
  part's noise, compare the rival's newly judged commit with its
  previously judged one as black boxes, beside ours, the same day
  (Vincent, 2026-12-17). A field where only the new commit differs names
  what the rival changed; check it against the C source and the
  specifications before proposing a fix. The 12-17 run (about $1, one
  hour) found the `sokobanSolved` reading this way.
- Agreement between teams is not evidence about the reference. Do not
  drop or settle a reading because the leading teams write the same value
  as ours (Vincent, 2026-12-17): settle it by the judge, the kit example
  or the governing text.
- You may build a patched C that dumps game state for comparison, such
  as `tools/cstate/`. Keep its changes out of `nethack-c/recorder/` and
  `phase2/`.
- Never commit or publish readability question banks or the reader's
  answers, because the judge's reader could find them.

## Resuming on another machine

The work's state lives in five places. Restore all five before you
continue, and keep them current as you work.

- **GitHub** (`vtjeng/teleport-contest`): `main`, each candidate under
  `integration-checkpoint/*`, and the other work branches. Push a branch
  as soon as it holds work worth keeping. Never push `p2-readability-2`,
  which holds the readability question bank.
- **The work log:** https://claude.ai/artifact/G1KXkSFzwcJSi5qmFDtqug,
  published from `.cache/lead/worklog/phase2-work-log.html`. Its Now and
  Judge cycle plan sections say what is running and what comes next.
- **The lead cache** (`.cache/lead/`, ignored by Git): the work log's
  source, the publish-gate scripts (`cloud/run-commit.sh`,
  `cloud/waitrun.sh`, `source-checks.mjs`), the judge watcher
  (`judge/scores.mjs --watch`), the comparison harnesses and their
  results. At the end of each work session, run
  `bash .cache/lead/mirror.sh push` from the repository root. It packs
  every file changed since the previous push into one compressed archive
  in `gs://vtjeng-teleport-replays/lead-cache-archive/`, and copies
  `mirror.sh` itself to `gs://vtjeng-teleport-replays/lead-cache/`.
  Archives only add files, so a file deleted locally comes back on the
  next pull. Step 3 of "Setting up a new machine" restores the cache.
- **The private bucket** (`gs://vtjeng-teleport-replays/private/`): a Git
  bundle of `p2-readability-2`. Restore it with
  `git fetch <bundle> p2-readability-2:p2-readability-2`.
  `archive/phase1-era-branches-2026-12-01/` holds the 285 Phase I-era
  branches removed on 2026-12-01. Resuming doesn't need it, so leave it
  alone. It exists only in case an old branch's commits are wanted again;
  its README says how to restore one.
- **Claude's memory**, which is kept per machine:
  `.cache/lead/claude-memory/` holds a copy, and `mirror.sh push` updates
  it. Copy it into the new machine's
  `~/.claude/projects/<checkout path with / as ->/memory/`.

### Setting up a new machine

Do these steps in order. The checkout can live at any path.

1. Clone the repository, run
   `git submodule update --init nethack-c/upstream`, confirm that
   `git -C nethack-c/upstream rev-parse --short HEAD` prints `f08b2abe3`,
   and run `npm ci`.
2. Create the `gcloud` profile that the cloud scripts use, named
   `teleport`. It runs every call as the `teleport-replay` service account,
   which your own account may impersonate:

   ```
   gcloud config configurations create teleport --no-activate
   export CLOUDSDK_ACTIVE_CONFIG_NAME=teleport
   gcloud auth login
   gcloud config set project vtjeng-teleport
   gcloud config set auth/impersonate_service_account teleport-replay@vtjeng-teleport.iam.gserviceaccount.com
   ```

   To check, run `gcloud storage ls gs://vtjeng-teleport-replays/`.
3. Restore the lead cache. Install `zstd` first (on macOS,
   `brew install zstd`), then run these commands from the repository root:

   ```
   export CLOUDSDK_ACTIVE_CONFIG_NAME=teleport
   mkdir -p .cache/lead
   gcloud storage cp gs://vtjeng-teleport-replays/lead-cache/mirror.sh .cache/lead/
   bash .cache/lead/mirror.sh pull
   ```

   `pull` downloads every archive in
   `gs://vtjeng-teleport-replays/lead-cache-archive/` and unpacks each
   one into `.cache/lead/`, oldest first, so a newer copy of a file
   replaces an older one. The archives hold 3.9 GB, which unpacks to
   about 19 GB. If `pull` stops with an error, run it again: it
   overwrites what the failed run unpacked. If the previous machine's
   last push was still running, run `pull` again after that push ends,
   because a pull doesn't see archives uploaded after it starts.
4. Copy `.cache/lead/claude-memory/*.md` into this machine's memory folder.
5. Put Node 25.6.0, the judge's version, in `.cache/lead/node25/`, which
   `mirror.sh` doesn't copy. Use `node-v25.6.0-linux-x64` for the cloud VMs
   and the build for the local platform. Check each archive against
   `SHASUMS256.txt` from nodejs.org.
6. On macOS, install `bash`, `coreutils`, `gnu-sed`, `findutils` and
   `flock` with Homebrew. Put the `gnubin` folders of the three GNU
   packages first in `PATH`. The scripts call `mapfile` (bash 4 or later),
   `sed -i`, `find -printf` and `xargs -r`.
7. Start the judge watcher in the background:
   `node .cache/lead/judge/scores.mjs --watch`.

Record C games only on the Linux cloud VMs, because the judge's recorder
runs on Linux. A recorder built on macOS links a different C library and
gives different output. `livesnap-bb/cloud/launch.sh`, `vm.sh`,
`cloud/publish.sh` and `oracle/p2x/lib.mjs` take their paths from where
they are stored. Older scripts under `.cache/lead/` still use
`/home/vtjeng/...`; when you use one of those, change it the same way.

The cloud scripts price each run with `tools/cloud/spot-rate.py`, which
reads the spot rate from the Cloud Billing Catalog. When it fails, the
run's ledger row says "unknown"; fill in the cost by hand.

## Goal and authoritative sources

Phase II extends our Phase I JavaScript port of NetHack in four parts, each
worth 25 correctness points: Base parity with the updated C, the Quendor
extension, Livesnap portable saves, and undo/redo. The total is that
correctness score multiplied by a maintainability factor computed from the
diff against our Phase I commit. `phase2/README.md` holds the contract and
the scoring rules.

- `phase2/` is the organiser's kit. Its specifications are normative:
  `phase2/README.md` (the adapter contract), `phase2/UNDO.md`,
  `phase2/state/FIELDS.md` (Livesnap) and `phase2/extensions/API.md`. Keep
  `phase2/` identical to `upstream/phase2`.
- `nethack-c/upstream/` is the NetHack C source at the Phase II reference
  commit `f08b2abe`. Implement game behavior from it.
  `phase2/BUGFIXES.md` lists what changed since Phase I's 5.0.0.
- `nethack-c/patches/` turns that source into the recorder build. Match the
  behavior and output these patches produce, including the five visible
  recording-build differences listed in `phase2/README.md`.
- Our Phase I commit is `1d9090a0b2a217932c32bb0ed9bde36c33c5149b`, tagged
  `phase1-checkpoint`. The judge scores only revisions whose history
  contains it, so never rewrite, delete or force-push over it.

## Scoring the change size

The maintainability factor's code-size half counts the bytes added to the
files under `"phase2": {"sources": [...]}` in `package.json` (`js/`) and
`phase2-adapter.mjs`, after stripping comments and collapsing whitespace.
Deletions cost nothing.

- Run `node phase2/score-diff.mjs 1d9090a0b2a217932c32bb0ed9bde36c33c5149b`
  on every candidate and record its added bytes in the work log.
- The diff is computed per file, so code moved to another file counts in
  full. Change code in place, and don't refactor beyond what a task needs.
- The other half is an LLM reader answering questions about how the
  Livesnap, Undo and Extension changes work. The judge shows it the diff
  with comments removed (`conditions: ["comments-removed"]` in the
  leaderboard's `benchmark`), so only names and structure help it. Never
  shorten names or compress code to save bytes. Comments cost no bytes;
  keep writing them for human readers.
- The judge measures readability about once a week, on whatever `main`
  holds then. Check a change to the Livesnap, Undo or Extension code
  against the local readability bank before publishing it.

## Recorded test sessions

The kit's recorder is the ground truth. Build it with
`bash nethack-c/build-recorder.sh` and record with
`node scripts/record-many.mjs`, or with
`node tools/synthetic/record-session.mjs <in> <out>` for one file.
Both keep a game's final screen and give each recording its own install
directory. Leave the kit's `scripts/record-session.mjs` unchanged; it can
drop the final screen of a game that exits.

- Give every segment of a recipe or session a `tzOffset` in whole hours
  and a `configfile_path` of
  `/tmp/nhrc/<file path without .session.json>/.nethackrc`.
  `scripts/corpus-inputs.test.mjs` names each segment that lacks them.
- The fixed workload is the 33 sessions directly under `sessions/` and the
  11 directly under `sessions/holdout/`, re-recorded with the Phase II
  recorder. All 44 are ordinary development inputs. List each directory
  directly rather than recursively.
- `recipes/<source-file>/` holds the inputs for the regression corpus, and
  `recordings/<source-file>/` holds their Phase II recordings.
- `recipes/synthetic/` and `recordings/synthetic/` hold generated games
  that run C code the other recordings miss. Each was recorded twice,
  with identical output both times (`tools/synthetic/README.md`,
  "Phase II corpus").
- Phase I recordings and 5.0.0-pinned tests are retired. A divergence from
  them is not a regression.
- The judge's sessions are private. Use a failing recording to locate the
  missing behavior, then implement it from the C source and the kit's
  specifications. Never special-case a session, seed, input sequence,
  expected output or replay position.
- Choose inputs for a new recipe independently of existing sessions, and
  vary only the inputs that can affect the behavior being checked.

## Synthetic test cases

The judge's sessions are private, so the fixed sessions and recipes show
only part of what it tests. Synthetic batches fill that gap: a generator
writes many games from a seed, the Phase II recorder records them where C
has a reference, and the port replays every game. Each mismatch points to
missing behavior.

- Generate a batch when the fixed sessions and recipes pass but some of the
  C or Lua source, or of the kit's specifications, has never run in any
  recording, or when a change needs evidence across many seeds, characters
  and options. Aim each batch at what has not run yet.
- `tools/synthetic/` holds the generators, bots and replay scripts, and its
  README says what each one tests and how to run it. Run batches of more
  than a few hundred games on the cloud VMs described in `docs/cloud.md`.
- Name each new generator, bot, identifier and family label after the
  behaviour it tests, never after a batch or step number. Keep the
  existing numbered names: the old batches regenerate byte for byte from
  them.
- A batch is test data. Never special-case a generated game, and fix each
  mismatch from the C source or the kit's specifications.

## Validation and publication

A passing hosted Checkpoint run on the exact candidate commit is the full
validation gate. It compares the port's results with the figures stored
in `score-baseline.json`: the screens and PRNG calls each session and
recording matches, how far the worked example gets, and how many tests
fail in each test file. The run fails if any result differs, even one
that improved. So when your change alters a result, update
`score-baseline.json` in the same commit with
`node scripts/score-baseline.mjs update`; the top of that script gives
the arguments. A recording the port does not yet match fully is allowed.

- Before committing, run lint and the focused tests near the files you
  changed with `node --test <file>`. Leave the full suite to Checkpoint.
- When a part of the port is unverified although every recording passes,
  or a difference has no obvious C owner, pick a technique from
  `docs/deviation-detection.md`. Each entry gives what it catches, its
  tool and its status. Add new techniques and ideas there.
- Push `integration-checkpoint/*` branches for hosted validation without
  asking. Publish a candidate to `main`, without force, once Checkpoint
  passes on that exact commit. The judge checks `main` about every eight
  hours, and the last push before 2026-12-31 16:00 PST is final.
- For a standalone push, use
  `git push -- https://github.com/vtjeng/teleport-contest.git <refspec>`.
  This authorization covers `vtjeng/teleport-contest` only. Do not
  force-push or delete refs. If automatic review rejects an authorized
  push, report the exact request and denial so the user can approve it.

## Local command execution

- Check the project documentation before using an unfamiliar command or
  interface. If it is undocumented, consult an existing example or its
  implementation. Reuse syntax already established in the session.
- For multiline JavaScript, use a heredoc with a quoted opening delimiter,
  such as `node --input-type=module <<'JS'`, and an unquoted closing `JS`
  on its own line. Quoting the opening delimiter prevents the shell from
  interpreting JavaScript backticks, dollar signs, and backslashes.
- The default shell in this workspace is zsh. Capture exit status with
  command_rc=$?; status is read-only. Preserve the command's exit code
  when displaying its logs.
- Under Codex, when wrapping exec_command or write_stdin in functions.exec,
  return session_id, exit_code, and output, and wait on that session with
  write_stdin until it exits. If the sandbox denies a subprocess launch
  (`spawnSync … EPERM`) or a Git metadata write, request escalation for
  that command and carry the finding forward for the session.

## Implementation rules

`.agents/glossary.md` defines the project's terms.

### Implement NetHack behavior from source

- Translate whole C functions or self-contained groups of related functions.
  Match branches, loops, state changes, integer arithmetic, expression order,
  random-number calls, screen updates, and points where the game waits for
  input. Preserve behavior even when it appears accidental.
- Choose JavaScript module and function names that make the corresponding C or
  Lua code easy to find. If the JavaScript structure differs substantially,
  add a comment naming the original file and function.
- Generalize behavior across inputs and derive it from the C function. Use a
  message, screen, or recorded trace to locate the upstream branch; the C
  source defines behavior for every valid input.
- Behavior the kit adds beyond the C (undo, Livesnap, the extension host)
  follows the kit's specifications. Cite the section you implement in a
  comment.

### Port whole source units and wire their callers

1. When porting a C function or Lua program, port the whole unit and wire
   it where the source calls it, in the same task.
2. When a ported function calls a C function that is not ported yet, port the
   callee in the same task if the C uses its return value. If the C discards
   the result, record the gap and skip the call:
   `note_unported('<file.c> <function>')`. Never invent a random-number call,
   message, screen write, or state change to stand in for unported code, and
   never use the return value of `note_unported()` as data.
3. A function is pure when it makes no random-number call, writes no message
   or screen output, and changes no game state. Confirm purity by reading the
   C source, not the name. Give every pure function a test that pins its
   result to values read from the C source. An impure function's evidence is
   a matching recording.
4. When a ported function replaces a stub, an injected operation, or an
   `Unsupported*Error` refusal that stood in for it, delete the placeholder in
   the same task.

### Keep each game value in one place

Store each C state value in one JavaScript location. When the correspondence is
not obvious, comment which C value it represents and when it is initialized,
reset, changed, saved, restored, or discarded. Create separate JavaScript values
only when the C code treats them as separate, keep their update logic together,
and test that values the C code changes together change together in JavaScript.

### Fix a repeated defect at its source

When a defect comes from a convention the port follows in many places rather
than from one function's logic, search `js/` for every site that follows it
before you fix the defect, and put the search and its count in the commit
message. Such conventions include a value held in another type than C's, one C
value kept in two places, and an injected random source or environment that a
caller can pass incomplete.

- If three or more sites share the convention, fix the convention instead of
  each site, and add a check that fails if the defect returns, as
  `scripts/yn-answer-type.test.mjs` does. Add a recording for each site whose
  behavior changes.
- If a check allows exceptions, record their count in its test and fail when
  the count changes in either direction, as `scripts/message-location.test.mjs`
  does. Lower the count when you remove exceptions; specify a reason for each
  one you add.
- A check must never skip itself. If it needs a tool, such as a C compiler,
  it fails when the tool is missing.
- If that change is too large for the current task, fix the one site, then ask
  the user whether to schedule the larger fix, giving the convention, the
  search and the count. A subagent gives these to the lead, which asks the user.

When you finish a task, report what checks were added or explain why no new
checks were needed.

### Keep each source file's port in one place

- Put everything ported from one C file into one JavaScript file with the same
  name, so the C file name tells you which JavaScript file to open.
  `monmove.c` becomes `js/monmove.js`.
- Give each function the name of the C function it comes from. If it covers
  only part of that function, keep the name and say which branches it covers
  in a comment.
- `js/unported.js` holds `note_unported()` and the `game.unported` set it
  fills; keep them there. Do not add an `Unsupported*Error` class or throw
  site.
- Do not name a file or function after a task, a goal, or the work that added
  it. Those names stop making sense once that work is done.
- Split a ported file only where the C file has separate groups of functions.

### Generate large fixed tables from source

When copying a large fixed table from C or Lua, write a script that produces
the JavaScript table deterministically. Commit the script, the generated file,
and a check that compares it with freshly generated output. Keep generated
lines under 400 characters (`scripts/js-line-length.test.mjs`).

### Keep the game compatible with the judge

- `phase2-adapter.mjs` at the repository root is the judge's only entry
  point, as `phase2/README.md` specifies. Keep it small; put game behavior
  in `js/`.
- The judge runs Node 25.6.0 on Linux with a 768 MiB heap, a 1 GiB RSS
  limit, 60 seconds per session, and Node's `--permission` filesystem
  sandbox limited to the declared sources. It runs sequential sessions in
  one process and one module graph, so `close()` must leave no module-level
  state behind.
- An engine error must never escape the adapter. When the engine throws,
  `createSession` and `session.step(key)` return the observations captured
  before the error and keep returning the final screen, as `runSegment()`
  in `js/jsmain.js` does for a crashed segment.
- Submit JavaScript ES modules that run directly in Node and modern Chrome,
  with no build step. Game code must not perform filesystem or network
  operations, start other programs, load native extensions, create threads,
  or run WebAssembly. Keep files and games in `context.storage`.
- Leave `js/isaac64.js`, `js/terminal.js`, `js/storage.js` and the files
  under `frozen/` unchanged.

## Commit and report the work

Keep progress updates short. Create or update a note or report only when
the user or this file asks for one.

### Remove inactive worktrees

The lead session checks `git worktree list --porcelain` at task start
and after integration or temporary validation work. Remove worktrees
that are no longer needed without asking for routine cleanup approval.
Several worktrees may be open at once while their work is in progress;
remove each one as soon as its work is integrated or abandoned.

- Keep the current checkout and worktrees reserved for ongoing work.
  Confirm that no live agent or process uses a checkout before removal;
  age or a clean Git status alone does not establish inactivity.
- Keep worktrees with uncommitted changes, including untracked files or
  submodule changes. Preserve required evidence outside temporary
  worktrees before removing them.
- Preserve branches and commits. Before removing a detached worktree,
  ensure its HEAD is reachable from a retained branch or tag.
- Use `git worktree remove`. Clear stale locks only after verifying
  their owners have exited. Use `--force` only when clean submodules
  require it, after checking the worktree and submodules for changes.
- Prune missing entries with `git worktree prune`, verify the remaining
  worktrees, and briefly report removals and any worktrees retained.

### Check out the C source in a new worktree

Create every worktree under `../.teleport-worktrees/<name>`, a hidden
folder beside the checkout, never directly beside it. Make an agent's
worktree sparse unless its task needs the recordings:

```
git worktree add --no-checkout -b <branch> ../.teleport-worktrees/<name> <commit>
git -C ../.teleport-worktrees/<name> sparse-checkout set --no-cone '/*' '!/recordings/' '!/challenges/'
git -C ../.teleport-worktrees/<name> checkout
```

`git worktree add` leaves the `nethack-c/upstream` submodule empty, and the
generated-data checks and source-pinned tests fail until it is checked out.
The shared submodule store may lack the pinned commit, so fetch it from a
checkout that has it if the update fails:

```
git submodule update --init --checkout --no-fetch -- nethack-c/upstream
```

Confirm: `git -C nethack-c/upstream rev-parse --short HEAD` prints
`f08b2abe3`, and `git status` reports a clean tree.

### Stage paths by name

Stage the paths that the current work changed:

`git add path/one path/two`

Avoid the whole-tree forms (`git add -A`, `git add --all`, `git add -u`,
`git add --update`, `git add .`); they stage in-progress changes from other
agents in the shared working tree. `.claude/settings.json` denies these and
the whole-tree reset forms (`git checkout -- .`, `git restore .`).

Before committing, inspect `git diff --cached --name-only` and confirm that
every staged path belongs to the commit.

### When to stop and ask the user

Stop and ask only for a decision this file does not cover. Report progress
when the user asks and when the work stops.
