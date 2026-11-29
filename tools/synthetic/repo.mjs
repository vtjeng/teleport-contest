// The repository whose js/, frozen/, scripts/ and recorder these tools
// exercise: the checkout that holds this directory, or REPO when it is set
// (for replaying against another worktree's js/). The recorder is that
// repository's nethack-c/recorder build (bash nethack-c/build-recorder.sh),
// driven by its scripts/record-session.mjs. Tools that do not touch the
// repository import lib.mjs alone.
import fs from 'node:fs';
import path from 'node:path';
import { TOOLS } from './lib.mjs';

export const REPO = path.resolve(process.env.REPO || path.join(TOOLS, '..', '..'));
if (!fs.existsSync(path.join(REPO, 'scripts', 'record-session.mjs'))) {
    throw new Error(`REPO=${REPO} has no scripts/record-session.mjs`);
}
// The recorder's install directory and binary, as scripts/record-session.mjs
// finds them by default. Each recording works in a private copy of the
// directory (recorder.mjs withPrivateInstall()); NETHACK_INSTALL and
// NETHACK_BINARY name another build.
export const RECORDER_INSTALL = path.resolve(process.env.NETHACK_INSTALL
    || path.join(REPO, 'nethack-c', 'recorder', 'install', 'games', 'lib', 'nethackdir'));
export const RECORDER_BINARY = path.resolve(process.env.NETHACK_BINARY || path.join(RECORDER_INSTALL, 'nethack'));
