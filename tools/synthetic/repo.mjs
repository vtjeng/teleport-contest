// The repository whose scripts/ and js/ these tools exercise, from REPO.
// REPO is required: the main checkout can sit on a stale branch whose
// scripts/record-session.mjs once wrote UTF-8 keys, and the judge's sessions
// give each key one byte. Point REPO at a worktree of the commit under test.
// Tools that do not touch the repository import lib.mjs alone and run
// without REPO.
import fs from 'node:fs';
import path from 'node:path';

if (!process.env.REPO) throw new Error('set REPO to the repository worktree under test (no default)');
export const REPO = path.resolve(process.env.REPO);
if (!fs.existsSync(path.join(REPO, 'scripts', 'record-session.mjs'))) {
    throw new Error(`REPO=${REPO} has no scripts/record-session.mjs`);
}
