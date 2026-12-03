# Base black-box oracle run (2026-12-02)

Lockstep differential play of our port (O) against Teoman21 at c7c82fc40
(J, a C oracle run only as a black box) and serteal 3029d70f (S). The
driver and generators are in `tools/base-oracle/`; copy them to
`.cache/lead/base-bb/` beside `oracle/` before running. Results are in
`.cache/lead/base-bb/oracle-r1/<batch>/{inputs,results}/`.

## Games

| Batch | Generator | Seeds | Games | O-J divergences |
|---|---|---|---|---|
| cm1 | policy.mjs (O/J/S) | local | 110 | Dl/Dlvl (fixed) |
| cm3 | policy-chargen-menus.mjs | 20001.. | ~58 | extmenu (fixed) |
| cm5 | policy-chargen-menus.mjs | local | 141 | none new |
| sg2, wt1, wt2 | policy-segments.mjs, policy-world-tour.mjs | local | 1,397 | none |
| cm4 (cloud, partial) | policy-chargen-menus.mjs | 100001-104000 | 1,778 | 4 open classes |
| sg3 (cloud, partial) | policy-segments.mjs | 60001-62500 | 807 | none |

Known J artifacts, not divergences: `#stats` "base size 80" (32-bit
build), regex error text, and J crashing with "getdents FS.readdir" when a
segment starts after a save or quit.

## Fixed

- `efcac18c` wintty.c make_things_fit(): a shrunk "Dl:" level field
  reverts to "Dlvl" on the next flush (cm1-1043, step 550).
- `01e76db0` cmd.c extcmd_via_menu(): list commands by the game's mutable
  AUTOCOMPLETE flags (cm3-20020, step 959).
- `6ce5ca6d` recipes and recordings for both.

## Open (O and J differ; S differs from both)

Inputs are in `oracle-r1/cm4/inputs/cm4-*.jsonl`. Reproduce with
`OURS=<tree> REF=<oracle>/Teoman21-p2-c7c82fc4 node fd.mjs <inputs> <name>`.

- cm4-0-100167, step 624: after setting `versinfo` from `#options`, the
  next key opens "Which commands autocomplete?" in J; we show nothing.
  Not yet examined; start from options.c handling of the autocomplete menu entry
  (optfn_autocomplete / doset_simple flow).
- cm4-1-100514, step 1814: getpos autodescribe (`;` then `_` to jump to
  an altar) in DECgraphics. J describes the spot as "grave", we say
  "unaligned altar". The glyph at the cursor is an altar (pi); check
  getpos.c gather_locs()/auto_describe() and pager.c do_screen_description()
  symbol matching for the `_` (altar) target.
- cm4-1-100614, step 2266: map row 2 shows a wall segment in O only,
  after a run of Enter keys in an options flow. Not yet examined.
- cm4-2-101157, step 527: J draws a room's walls as `x` and floor as `~`
  (raw DEC bytes), we draw line-drawing characters. Not yet examined;
  start from the symset or options change just before.

## Cloud

base-oracle-rec1 $0.006. base-oracle-cm4 and base-oracle-sg3
(c3d-highcpu-60 spot, $0.396 and $0.349) were deleted by hand at shutdown; see the ledger
rows in docs/cloud.md.
