// Every session the corpus records from must name its clock zone and its
// options file, so a recording does not depend on the day or the machine it
// was made on (scripts/record-many.mjs):
//
// - tzOffset, in whole hours, since scripts/record-session.mjs records a
//   segment without one under America/New_York, whose DST flag recorder patch
//   001 takes from the day of recording;
// - configfile_path, /tmp/nhrc/<the file's path without .session.json>/
//   .nethackrc, since the recorder uses its directory as HOME and C prints the
//   path: one directory per file, so parallel recordings never share a HOME.
//
// The inputs are the recipes and the fixed sessions; each recording under
// recordings/ carries its recipe's fields.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('..', import.meta.url);

function inputs() {
    const listed = execFileSync('git', ['ls-files', '--', 'recipes', 'sessions'], { cwd: ROOT, encoding: 'utf8' })
        .split('\n').filter((path) => path.endsWith('.session.json'))
        .filter((path) => path.startsWith('recipes/') || /^sessions\/(holdout\/)?[^/]+$/u.test(path));
    return listed.map((path) => ({ path, session: JSON.parse(readFileSync(new URL(path, ROOT), 'utf8')) }));
}

test('every recipe and fixed session names its zone and its own options file', () => {
    const files = inputs();
    // 44 fixed sessions and the recipes, at least the 5,680 committed when
    // this test was written.
    assert.ok(files.length >= 44 + 5680, `${files.length} input files`);
    const problems = [];
    for (const { path, session } of files) {
        const expected = `/tmp/nhrc/${path.replace(/\.session\.json$/u, '')}/.nethackrc`;
        for (const [index, segment] of session.segments.entries()) {
            if (!Number.isInteger(segment.tzOffset) || segment.tzOffset % 60 !== 0)
                problems.push(`${path} segment ${index}: tzOffset ${segment.tzOffset}`);
            if (segment.configfile_path !== expected)
                problems.push(`${path} segment ${index}: configfile_path ${segment.configfile_path}, not ${expected}`);
        }
    }
    assert.deepEqual(problems.slice(0, 20), []);
});
