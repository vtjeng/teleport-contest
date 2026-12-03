// Add recording figures to score-baseline.json through its own update path:
//   node addfig.mjs <name>=<screens>/<rng>...
import { readBaseline, updateSection, writeBaseline } from '../../scripts/score-baseline.mjs';
const current = {};
for (const a of process.argv.slice(2)) {
    const [name, v] = a.split('='); const [s, r] = v.split('/').map(Number);
    current[name] = { screens: s, rng: r };
}
const b = readBaseline();
writeBaseline(updateSection(b, 'recordings', { ...b.recordings, ...current }));
console.log('added', Object.keys(current));
