// Compare two v5 sessions step by step (key, rng, screen, cursor).
// Usage: node cmp-sessions.mjs a.json b.json  -> prints JSON verdict, exit 0 if identical.
// match: every field identical. valueMatch: identical once the RNG entries'
// caller annotations (" @ fn(file.c:line)") are dropped; older recordings
// carry line numbers from an earlier recorder build.
import fs from 'node:fs';
const strip = (rng) => (rng || []).map(e => typeof e === 'string' ? e.replace(/ @ .*$/u, '') : e);
export function compareSessions(a, b) {
    const exact = compareSteps(a, b, false);
    if (exact.match) return {...exact, valueMatch: true};
    const values = compareSteps(a, b, true);
    return {...exact, valueMatch: values.match, ...(values.match ? {} : {valueWhy: values.why})};
}
function compareSteps(a, b, stripCallers) {
    const sa = a.segments, sb = b.segments;
    if (sa.length !== sb.length) return {match: false, why: `segments ${sa.length} vs ${sb.length}`};
    let steps = 0, rng = 0;
    for (let i = 0; i < sa.length; i++) {
        const x = sa[i].steps || [], y = sb[i].steps || [];
        if (x.length !== y.length) return {match: false, why: `seg ${i} steps ${x.length} vs ${y.length}`, steps, rng};
        for (let j = 0; j < x.length; j++) {
            for (const f of ['key', 'rng', 'screen', 'cursor']) {
                const xv = stripCallers && f === 'rng' ? strip(x[j][f]) : x[j][f];
                const yv = stripCallers && f === 'rng' ? strip(y[j][f]) : y[j][f];
                if (JSON.stringify(xv) !== JSON.stringify(yv))
                    return {match: false, why: `seg ${i} step ${j} ${f}`, steps, rng};
            }
            steps++; rng += (x[j].rng || []).length;
        }
    }
    return {match: true, steps, rng};
}
if (process.argv[1] && process.argv[1].endsWith('cmp-sessions.mjs')) {
    const [a, b] = process.argv.slice(2).map(p => JSON.parse(fs.readFileSync(p, 'utf8')));
    const v = compareSessions(a, b);
    console.log(JSON.stringify(v));
    process.exitCode = v.match ? 0 : 1;
}
