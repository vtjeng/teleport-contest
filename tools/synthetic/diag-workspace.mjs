// The workspace js-diag.mjs replays in: a scoring workspace whose js/rng.js
// also records the stack at one chosen RNG call (globalThis.__teleportTarget).
// run.mjs and reduce.mjs prepare one each.
import fs from 'node:fs';
import path from 'node:path';

// The diagnostic workspace's rng.js records a stack at the target RNG call.
export function prepareDiagWorkspace(root) {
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
