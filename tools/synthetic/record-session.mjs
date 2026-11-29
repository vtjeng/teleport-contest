// Record a scripted session with the kit's recorder as recorder.mjs edits it
// (the final capture of a game that exits is kept; see recorder.mjs).
// Arguments are those of scripts/record-session.mjs:
//   node record-session.mjs <input.session.json> [output.session.json]
// With NETHACK_INSTALL and NETHACK_BINARY set, it records in that install
// directory, as worker.mjs does with its private copy. Without them it makes
// a private copy of the repository's recorder install (withPrivateInstall()),
// since the kit's own defaults are relative to the script, which here sits in
// the temporary directory.
import path from 'node:path';
import { loadKitRecorder, withPrivateInstall } from './recorder.mjs';

const { main } = await loadKitRecorder();
async function record() {
    if (process.env.NETHACK_INSTALL && process.env.NETHACK_BINARY) return main();
    return withPrivateInstall((dir) => {
        process.env.NETHACK_INSTALL = dir;
        process.env.NETHACK_BINARY = path.join(dir, 'nethack');
        return main();
    });
}
// main() reports a failure itself and sets the exit status; exit once it
// settles, since a per-key timeout can still be armed after the game exits.
record().then(() => process.exit(process.exitCode ?? 0), (err) => {
    console.error('[fail]', err.message || err);
    process.exit(1);
});
