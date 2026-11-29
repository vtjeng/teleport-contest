#!/usr/bin/env node

// Shows why an in-place restore must not resume the engine's parked
// command-boundary frame unchanged. js/cmd.js parse() tests iflags.num_pad
// before it parks in readchar(): with it off, the frame waits inside
// get_count() and reads digits as a count; with it on, it reads one key as
// the command. Restoring a state whose num_pad differs from the one the
// parked frame saw leaves the frame in the other branch.
//
// The probe plays the seed0015 session to its third boundary, then
// compares "2s" (count 2, search) played there uninterrupted with the same
// keys played after: num_pad turned on (standing for an options move that
// sets number_pad), a ^R move so that the next parse() parks with it on,
// and an undo back to the boundary. Prints both; they differ while the
// problem stands.
//
// A second probe types a count ("12") after the tip capture, then restores:
// the screen keeps the count's changes, which no capture recorded, and the
// parked get_count() frame keeps the count, so the next "s" searches 12
// times.
//
// Usage: node scripts/undo-parked-frame-probe.mjs

import { readFileSync } from 'node:fs';
import { Driver, sessionSegment } from './undo-driver.mjs';
import { VersionedHistory } from './game-snapshot.mjs';
import { game } from '../js/gstate.js';
const seg = sessionSegment(JSON.parse(readFileSync(new URL('../sessions/seed0015-valk-level2-pit-dog-wait.session.json', import.meta.url),'utf8')));
const tail = [0x32, 0x73]; // "2s": count 2, search
async function run(withRestore) {
  const d = new Driver(seg); let o = await d.start(); let s = 0, b = 0;
  while (b < 3) { o = await d.step(seg.keys[s++]); if (o.phase === 'command') b++; }
  const h = new VersionedHistory(); const k = h.capture();
  if (withRestore) {
    game.iflags.num_pad = true;           // stands for an O-menu move that turns number_pad on
    o = await d.step(0x12); h.truncate(); h.capture();  // next parse() parks with num_pad on
    h.restore(k);                          // undo: num_pad is off again
    d.boundaryDispatch = game._commandDispatchCount; d.observe();
  }
  const out = [];
  for (const key of tail) { o = await d.step(key); out.push({ phase: o.phase, turn: o.turn, rng: o.rng.length, top: o.screen.split('\n')[0] }); }
  return out;
}
console.log('uninterrupted', JSON.stringify(await run(false)));
console.log('after restore', JSON.stringify(await run(true)));

// Second probe: the judge's timed undo is a counted ^Z, so digits reach the
// game first and the engine is parked inside get_count() with the count in
// its locals, and with display changes no capture has recorded. Capture,
// play ^R, capture, type "12", restore the first capture, then play "s".
// The uninterrupted run plays "s" at the first capture.
async function countRun(withCount) {
  const d = new Driver(seg); let o = await d.start(); let s = 0, b = 0;
  while (b < 3) { o = await d.step(seg.keys[s++]); if (o.phase === 'command') b++; }
  const h = new VersionedHistory(); const k = h.capture();
  const atK = game.nhDisplay.serialize();
  let restoredScreen = atK;
  if (withCount) {
    o = await d.step(0x12); h.truncate(); h.capture();
    await d.step(0x31); await d.step(0x32);  // "12": a count, parked in get_count()
    h.restore(k);
    d.boundaryDispatch = game._commandDispatchCount; d.observe();
    restoredScreen = game.nhDisplay.serialize();
  }
  o = await d.step(0x73);
  return { screenAfterRestoreEqualsK: restoredScreen === atK, afterS: { phase: o.phase, turn: o.turn, rng: o.rng.length, top: o.screen.split('\n')[0] } };
}
console.log('count: uninterrupted', JSON.stringify(await countRun(false)));
console.log('count: after "12" and restore', JSON.stringify(await countRun(true)));
process.exit(0);
