// Make generated games ready to record for the regression corpus.
//
//   node corpus-games.mjs --out <games.jsonl> <entry>=<games.jsonl>...
//
// Each <entry> names the games file's generator entry in batches.json (or
// another short label). Every game is renamed <entry>-<id>, so games of
// different batches that share an id stay apart, and keeps its old id as
// `sourceId` and the label as `entry`. Every segment, scripted or bot, gets
// the two launch fields scripts/corpus-inputs.test.mjs requires of a corpus
// input:
//
// - tzOffset: the segment's own, or DEFAULT_TZ_OFFSET (recorder.mjs), so the
//   recording does not depend on the season it is made in;
// - configfile_path: /tmp/nhrc/recipes/synthetic/<new id>/.nethackrc, the
//   path the recipe will have under recipes/synthetic/. The kit's recorder
//   uses its directory as HOME, and C prints that path, so the game must be
//   recorded with the path it is committed under.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_TZ_OFFSET } from './recorder.mjs';

export const CORPUS_DIR = 'synthetic';

export function corpusGame(game, entry) {
    const out = structuredClone(game);
    out.id = `${entry}-${game.id}`;
    out.sourceId = game.id;
    out.entry = entry;
    const home = `/tmp/nhrc/recipes/${CORPUS_DIR}/${out.id}/.nethackrc`;
    for (const seg of out.bot ? out.segments : out.recipe.segments) {
        if (!Number.isInteger(seg.tzOffset)) seg.tzOffset = DEFAULT_TZ_OFFSET;
        seg.configfile_path = home;
    }
    return out;
}

function main(args) {
    const oi = args.indexOf('--out');
    if (oi < 0 || !args[oi + 1]) throw new Error('usage: node corpus-games.mjs --out <games.jsonl> <entry>=<games.jsonl>...');
    const outPath = path.resolve(args[oi + 1]);
    const inputs = args.filter((_, i) => i !== oi && i !== oi + 1);
    const seen = new Set();
    const lines = [];
    for (const input of inputs) {
        const at = input.indexOf('=');
        if (at <= 0) throw new Error(`not <entry>=<games.jsonl>: ${input}`);
        const entry = input.slice(0, at);
        if (!/^[a-z0-9][a-z0-9-]*$/u.test(entry)) throw new Error(`entry ${entry} is not lower-case letters, digits and hyphens`);
        for (const line of fs.readFileSync(input.slice(at + 1), 'utf8').split('\n')) {
            if (!line.trim()) continue;
            const game = corpusGame(JSON.parse(line), entry);
            if (seen.has(game.id)) throw new Error(`two games are named ${game.id}`);
            seen.add(game.id);
            lines.push(JSON.stringify(game));
        }
    }
    fs.writeFileSync(outPath, lines.map((l) => `${l}\n`).join(''));
    console.log(`${lines.length} games written to ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2));
