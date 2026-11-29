// List recordings as covrun.mjs jobs.
//
//   node tools/coverage-map/jobs.mjs <dir-or-file>... > jobs.jsonl
//
// Each directory contributes the *.session.json files directly inside it, as
// one group named after the directory's path from the current directory
// (sessions/holdout becomes sessions-holdout), or after its own name when it
// lies outside the current directory. A directory is not searched
// recursively. A file named on the command line joins the group of its
// directory. Groups hold at most 100 games, so a large directory becomes
// <name>-1, <name>-2, and so on.
import fs from 'node:fs';
import path from 'node:path';

const GROUP_SIZE = 100;
const args = process.argv.slice(2);
if (args.length === 0) {
    console.error('usage: node jobs.mjs <dir-or-file>... > jobs.jsonl');
    process.exit(2);
}
const byDir = new Map();
for (const arg of args) {
    const stat = fs.statSync(arg);
    const dir = stat.isDirectory() ? arg : path.dirname(arg);
    const files = stat.isDirectory()
        ? fs.readdirSync(arg).filter((f) => f.endsWith('.session.json')).sort().map((f) => path.join(arg, f))
        : [arg];
    const rel = path.relative(process.cwd(), path.resolve(dir));
    const key = rel.startsWith('..') || path.isAbsolute(rel) ? path.basename(path.resolve(dir)) : rel || '.';
    byDir.set(key, [...(byDir.get(key) ?? []), ...files]);
}
for (const [dir, files] of byDir) {
    const name = dir.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'root';
    files.forEach((file, i) => {
        const group = files.length > GROUP_SIZE ? `${name}-${Math.floor(i / GROUP_SIZE) + 1}` : name;
        const id = `${name}/${path.basename(file, '.session.json')}`;
        console.log(JSON.stringify({ id, group, path: path.resolve(file) }));
    });
}
