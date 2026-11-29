// Snapshot static monster knowledge (what a player looks up in a wiki) from
// the port's generated monst.c table into mondata.json. The bot reads only
// this file; nothing here is game state.
// Usage: node strong-bot/mkmondata.mjs (REPO selects another checkout's js/)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { REPO } = await import('../repo.mjs');
const M = await import(pathToFileURL(path.join(REPO, 'js', 'monsters.js')).href);
const sym = {}; for (const c of M.MONSTER_CLASSES) sym[c.index] = c.symbol;
const out = [];
for (const m of M.MONSTER_TEMPLATES) {
    const names = m.pmnames.filter(Boolean);
    const atk = m.mattk.filter((a) => a.aatyp || a.adtyp || a.damn);
    const passive = atk.filter((a) => a.aatyp === M.AT_NONE).map((a) => a.adtyp);
    const dmg = atk.filter((a) => a.aatyp !== M.AT_NONE && a.aatyp !== M.AT_BOOM).reduce((s, a) => s + a.damn * (a.damd + 1) / 2, 0);
    out.push({ names, sym: sym[m.mlet], color: m.mcolor, lvl: m.mlevel, diff: m.difficulty, speed: m.mmove, ac: m.ac,
        dmg: Math.round(dmg * 10) / 10, passive, boom: atk.some((a) => a.aatyp === M.AT_BOOM),
        gaze: atk.filter((a) => a.aatyp === M.AT_GAZE).map((a) => a.adtyp), breath: atk.some((a) => a.aatyp === M.AT_BREA),
        engulf: atk.some((a) => a.aatyp === M.AT_ENGL), magic: atk.some((a) => a.aatyp === M.AT_MAGC),
        ad: [...new Set(atk.map((a) => a.adtyp))],
        pois: Boolean(m.mflags1 & M.M1_POIS), acid: Boolean(m.mflags1 & M.M1_ACID), peace: Boolean(m.mflags2 & M.M2_PEACEFUL) });
}
fs.writeFileSync(new URL('mondata.json', import.meta.url), JSON.stringify(out));
console.log(out.length, 'monsters');
