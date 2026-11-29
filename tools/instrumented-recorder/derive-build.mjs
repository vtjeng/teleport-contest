// Print a copy of nethack-c/build-recorder.sh that builds into another
// directory and runs a hook between configuring and building.
//
//   node derive-build.mjs <build-recorder.sh> <nethack-c-dir> <out-dir> <hook-command>
//
// The copy differs from the original in three lines, and nowhere else:
//   * SCRIPT_DIR is <nethack-c-dir>, because the copy does not live there;
//   * RECORDER_DIR is <out-dir>, so nethack-c/recorder is never touched;
//   * <hook-command> runs in the configured tree just before "Step 4", after
//     setup.sh has written src/Makefile and before anything is compiled.
// Each edit must match exactly once. When build-recorder.sh changes shape,
// this fails instead of building something that differs from the recorder.
import fs from 'node:fs';

const [source, nethackDir, outDir, hook] = process.argv.slice(2);
if (!hook) {
    console.error('usage: node derive-build.mjs <build-recorder.sh> <nethack-c-dir> <out-dir> <hook-command>');
    process.exit(2);
}
const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
let text = fs.readFileSync(source, 'utf8');
function replaceOnce(pattern, replacement, what) {
    const matches = text.match(new RegExp(pattern.source, 'gm')) ?? [];
    if (matches.length !== 1) {
        console.error(`derive-build.mjs: expected one ${what} line in ${source}, found ${matches.length}`);
        process.exit(1);
    }
    text = text.replace(new RegExp(pattern.source, 'm'), replacement);
}
replaceOnce(/^SCRIPT_DIR=.*$/, `SCRIPT_DIR=${quote(nethackDir)}`, 'SCRIPT_DIR=');
replaceOnce(/^RECORDER_DIR=.*$/, `RECORDER_DIR=${quote(outDir)}`, 'RECORDER_DIR=');
replaceOnce(/^# --- Step 4:/,
    `( cd "$RECORDER_DIR" && ${hook} )\n# --- Step 4:`, '"# --- Step 4:"');
process.stdout.write(text);
