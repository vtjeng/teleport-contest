// The two scoring workspaces (copies of js/ and frozen/,
// scripts/scoring-workspace.mjs) that run.mjs and reduce.mjs replay in:
// js-replay.mjs replays in the normal one, js-diag.mjs in the diagnostic
// one, whose js/rng.js also records the stack at one chosen RNG call
// (globalThis.__teleportTarget). createReplayWorkspaces() makes and
// prepares both, so the two tools always replay the same game.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './repo.mjs';

// [anchor, replacement] edits to each workspace's copy of js/jsmain.js (the
// repository's js/ is not changed). runSegmentStrict() builds its game in
// createSegmentGame(), which passes on only the Phase I launch fields; the
// edit also passes tzOffset, the Phase II segment's fixed time zone
// (phase2/README.md, "Launch config"), which NethackGame already takes and
// phase2-adapter.mjs passes. Without it the port reads every datetime in
// New York time, so a winter game's clock is an hour off C's. Each anchor
// must occur exactly once; a changed js/jsmain.js fails loudly
// (scripts/synthetic-tools.test.mjs checks the checked-in file).
export const LAUNCH_EDITS = [
    ['    const { seed, datetime, nethackrc, recorderIsDst, storage } = input;\n    return new NethackGame({\n        seed,\n        datetime,\n        nethackrc,\n        recorderIsDst,\n',
        '    const { seed, datetime, nethackrc, recorderIsDst, storage, tzOffset } = input;\n    return new NethackGame({\n        seed,\n        datetime,\n        nethackrc,\n        recorderIsDst,\n        tzOffset,\n'],
];

export function editedJsmainSource(source) {
    let src = source;
    for (const [anchor, replacement] of LAUNCH_EDITS) {
        const n = src.split(anchor).length - 1;
        if (n !== 1) throw new Error(`js/jsmain.js changed: a launch edit's anchor occurs ${n} times, not once: ${JSON.stringify(anchor.slice(0, 60))}`);
        src = src.replace(anchor, () => replacement);
    }
    return src;
}

function prepareLaunchWorkspace(root) {
    const file = path.join(root, 'js', 'jsmain.js');
    fs.writeFileSync(file, editedJsmainSource(fs.readFileSync(file, 'utf8')));
}

// Make both workspaces from REPO's js/ and frozen/; remove() deletes them.
export async function createReplayWorkspaces() {
    const { createScoringWorkspace, removeScoringWorkspace } = await import(pathToFileURL(path.join(REPO, 'scripts', 'scoring-workspace.mjs')).href);
    const normalRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
    const diagRoot = createScoringWorkspace(path.join(REPO, 'sessions'), []);
    prepareLaunchWorkspace(normalRoot);
    prepareLaunchWorkspace(diagRoot);
    prepareDiagWorkspace(diagRoot);
    return { normalRoot, diagRoot, remove: () => { removeScoringWorkspace(normalRoot); removeScoringWorkspace(diagRoot); } };
}

// The diagnostic workspace's rng.js records a stack at the target RNG call.
function prepareDiagWorkspace(root) {
    const file = path.join(root, 'js', 'rng.js');
    let src = fs.readFileSync(file, 'utf8');
    const pushes = src.split('_rngLog.push(').length - 1;
    const resets = src.split('_rngLog = [];').length - 1;
    if (pushes !== 2 || resets !== 3) throw new Error(`rng.js shape changed: ${pushes} pushes, ${resets} resets`);
    src = src.split('_rngLog.push(').join('__teleportPush(');
    src = src.split('_rngLog = [];').join('_rngLog = []; globalThis.__teleportCount = 0;');
    src += `
function __teleportPush(e) {
    _rngLog.push(e);
    if (/^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\\(/u.test(String(e).replace(/^\\d+\\s+/u, ''))) {
        const n = globalThis.__teleportCount++;
        if (n === globalThis.__teleportTarget) {
            const lim = Error.stackTraceLimit; Error.stackTraceLimit = 40;
            globalThis.__teleportStack = new Error('rng').stack; globalThis.__teleportEntry = e;
            Error.stackTraceLimit = lim;
        }
    }
}
`;
    fs.writeFileSync(file, src);
}
