# Reference-delta audit

Checks that the port absorbed every C change between the Phase I reference
(NetHack 5.0.0, `16ff59115`) and the Phase II reference (`f08b2abe`). It is
the technique `docs/deviation-detection.md` calls the reference-delta audit.

```sh
node tools/reference-delta/audit.mjs           # rewrite audit.txt
node tools/reference-delta/audit.mjs --check   # fail when audit.txt is stale
node tools/reference-delta/audit.mjs --json --lines   # every unit, with its changed lines
```

It needs a C compiler and `nethack-c/upstream` at `f08b2abe` with `16ff59115`
in its object store. A run takes about a minute.

## What it does

1. **Hunks.** It reads `git diff -w -U0 16ff59115 f08b2abe -- src include dat
   win/tty`. With no context lines, each changed line is attributed on its
   own side: a removed line to the old file, an added line to the new one.
2. **Units.** Each changed line belongs to one unit:
   - in a C source or header, the function whose return type, signature or
     body holds it; otherwise the file-scope declaration (a table, struct,
     variable or prototype, named by what it declares), the `#define` it
     belongs to (continuation lines included), the file's other
     preprocessor lines, its leading header comment, or its other comments;
   - in `dat/*.lua`, the Lua program; in another `dat/` file, the file.
3. **Exclusions**, decided mechanically and listed at the end of
   `audit.txt`:
   - the header comment that opens a file (the `$NHDT-Header$` lines);
   - a unit whose code, with comments and whitespace removed, is the same
     on both sides (string literals count as code);
   - `.gitignore` and `.gitattributes`;
   - code outside the Unix tty build. Every `src/*.c` and `win/tty/*.c` of
     each tree is preprocessed with `-E -dD` against that tree's own
     `include/`. A header that no file includes is excluded. So is a unit
     whose every changed code line (other than `#if`/`#else`/`#endif`)
     leaves neither a token nor a `#define` in the output. 5.0.0 generated
     `include/nhlua.h` at build time, so the old tree borrows the checked-out
     copy. The recorder patches are not applied; they add their own macros
     and do not switch any upstream `#if` arm.
4. **Counterparts.** A C function's JS counterpart is the function of the
   same name (preferring the JS file named after the C file) or one that a
   `C ref: <file>.c <name>(` comment sits in or directly above. A macro's
   counterpart is a JS `const` or object key of the same name. A Lua
   program's is any `js/` file that names it.
5. **Classes.** `tools/reference-delta/verdicts.mjs` decides a unit first.
   Otherwise:
   - **ported**: `git blame` puts some line of the counterpart in a commit
     after `1d9090a0b`, the commit's message names the C file or the
     function, and the counterpart contains every name (four or more
     characters, not a C keyword) and message fragment the change adds. For
     a macro, every JS port of a C function that uses the macro must also
     use the name. For a Lua program, a Phase II commit that names the
     program must have changed JS that cites it.
   - **no JS counterpart by design**: a prototype in `include/`.
   - **missing**: everything else, with the reason the rule failed.

A verdict records a person's decision: `ported` (with the commit),
`byDesign`, `skipped` (with the reason), or `missing`. The audit lists
verdicts whose unit no longer exists.

## Limits

- The name check is a screen, not a proof. A counterpart can hold every new
  name and still differ, and a port can use other names than C's.
- Blame shows only each line's last commit, so a later commit that touched
  the same lines can stand in for the porting commit.
- The audit sees only changed text. f08b2abe sets `NH_DEVEL_STATUS` to
  `NH_STATUS_WIP`, which also compiles unchanged code: `EXTRA_SANITY_CHECKS`
  (config.h) and every `#if (NH_DEVEL_STATUS != NH_STATUS_RELEASED)` block,
  such as rm.h `remove_monster()`'s "no monster to remove" check and
  wintty.c `status_sanity_check()`. No unit covers those;
  `scripts/c-diagnostic-markers.test.mjs` lists the diagnostics among them.
- `audit.txt` cites commits on `HEAD`; regenerate it after each port commit.
