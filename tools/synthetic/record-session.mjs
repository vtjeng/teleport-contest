// Record a scripted session with the kit's recorder as recorder.mjs edits it
// (the final capture of a game that exits is kept; see recorder.mjs).
// Arguments and environment are those of scripts/record-session.mjs:
//   NETHACK_INSTALL=<install copy> NETHACK_BINARY=<copy>/nethack \
//     node record-session.mjs <input.session.json> [output.session.json]
import { loadKitRecorder } from './recorder.mjs';

const { main } = await loadKitRecorder();
// main() reports a failure itself and sets the exit status; exit once it
// settles, since a per-key timeout can still be armed after the game exits.
main().then(() => process.exit(process.exitCode ?? 0), (err) => {
    console.error('[fail]', err.message || err);
    process.exit(1);
});
