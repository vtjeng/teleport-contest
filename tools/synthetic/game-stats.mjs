// Sanity statistics for a games file: node game-stats.mjs [inputs/games.jsonl]
import path from 'node:path';
import { BASE, readJsonl } from './lib.mjs';

const games = readJsonl(path.join(BASE, process.argv[2] || 'inputs/games.jsonl'));
const tally = (f) => { const m = {}; for (const g of games) { const k = f(g); m[k] = (m[k] || 0) + 1; } return m; };
console.log('family', tally((g) => g.family));
console.log('twoSeg', tally((g) => `${g.family}:${g.twoSeg}`));
console.log('role', tally((g) => g.character.role));
console.log('race', tally((g) => g.character.race));
console.log('gender', tally((g) => g.character.gender));
console.log('align', tally((g) => g.character.align));
let dupOpt = 0; let dupLine = 0;
for (const g of games) for (const s of g.recipe.segments) {
    const lines = s.nethackrc.split('\n').filter(Boolean);
    if (new Set(lines).size !== lines.length) dupLine++;
    const names = [];
    for (const l of lines) { const m = l.match(/^OPTIONS=(.*)$/u); if (m) for (const t of m[1].split(',')) names.push(t.replace(/^!/u, '').split(/[:=]/u)[0].toLowerCase()); }
    if (new Set(names).size !== names.length) dupOpt++;
}
console.log('segments with duplicated rc lines', dupLine, 'with an option named twice', dupOpt);
for (const fam of ['verbatim', 'tmarkov', 'tsplice']) {
    const ks = games.filter((g) => g.family === fam).map((g) => g.recipe.segments.reduce((a, s) => a + s.moves.length, 0)).sort((a, b) => a - b);
    console.log(fam, 'keys: min', ks[0], 'median', ks[ks.length >> 1], 'mean', Math.round(ks.reduce((a, b) => a + b, 0) / ks.length), 'max', ks.at(-1), 'total', ks.reduce((a, b) => a + b, 0));
}
console.log('example rc:', JSON.stringify(games[1].recipe.segments[0].nethackrc));
console.log('example markov moves:', JSON.stringify(games[1].recipe.segments[0].moves.slice(0, 200)));
console.log('example splice moves:', JSON.stringify(games[2].recipe.segments[0].moves.slice(0, 200)));
