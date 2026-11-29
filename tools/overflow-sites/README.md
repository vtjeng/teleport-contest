# Overflow sites

Find the C calls where a recorded game overflows a buffer. A Linux recorder
plays on after such an overflow, while macOS's checked C library aborts the
process, so these are places where the judge's macOS recordings and Linux
recordings can differ (`docs/testing.md`, "Local recordings and the judge's
host"). An overflow also makes C's later behaviour depend on memory layout,
which no port can match.

1. Build a `macfort` or `asan` recorder with
   `tools/instrumented-recorder/build.sh`.
2. Record a list of recipes or recordings, one path per line, with at most
   four recorders at once:

   ```sh
   bash tools/overflow-sites/sweep.sh <recorder-dir> <list> <out-dir>
   ```

   The sweep runs in Linux mode: a failed check is logged and the game plays
   on. To see where macOS would stop, record one game with
   `NH_FORTIFY_ABORT=1` set.
3. List the distinct sites, each with its game count and call chain:

   ```sh
   node tools/overflow-sites/report.mjs --recorder <recorder-dir> <out-dir>
   ```

   Line numbers are those of the patched tree in `<recorder-dir>`. ASan
   reports each program counter once per process, so its counts are games,
   not hits.

## Results

In Phase I, on 21 November 2026, the macfort build with
`NH_FORTIFY_ABORT=1` aborted on the player-name recipes with names of 16,
17, 24 and 31 characters and recorded those of 12 and 15, as the macOS
runner did, and stopped three batch-18 travel games at the key where macOS
stopped. glibc's fortify build and the ASan build reported nothing for the
name recipes. The work log reports that a sweep of all 5,395 committed
recipes, 200 fuzz cases and batch 18's 605 games found no site other than
those three travel games (`pager.c` `do_screen_description()`, an engraving
of 219 or more characters). Both sites are listed in `docs/testing.md`,
"Known differences".

On 29 November 2026 the same six recipes and two fixed sessions were swept
with a macfort build of the Phase II source, each game in a fresh install
copy. The report listed one site, `strcpy` at `restore.c:1738` in
`restore_menu()` (`dstlen=32 need=33`), in the 16-, 17-, 24- and
31-character recipes, the same four as in Phase I. A first sweep that let
the four parallel games share one install directory reported the site in a
fixed session and not in the 31-character recipe; the private copies
removed both differences.
