// Per-life measurements from C's own screens in recorded sessions (not the
// bot's counters): turns, experience level, deepest Dungeons and Mines
// levels, landmarks reached and death causes.
// A life is the run of segments from a new game to its death or the end of
// the recording; a save and restore continues a life.
// Usage: node lifescan.mjs <recordings dir|files...> [--json out.json] [--games games.jsonl]
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const ji = args.indexOf('--json'); const jsonOut = ji >= 0 ? args[ji + 1] : null;
const gi = args.indexOf('--games'); const gamesPath = gi >= 0 ? args[gi + 1] : null;
const skip = new Set([...(ji >= 0 ? [ji, ji + 1] : []), ...(gi >= 0 ? [gi, gi + 1] : [])]);
const files = args.filter((a, i) => !skip.has(i)).flatMap((a) => fs.statSync(a).isDirectory() ? fs.readdirSync(a).filter((f) => f.endsWith('.session.json')).sort().map((f) => path.join(a, f)) : [a]);
const roleOf = {};
if (gamesPath) for (const l of fs.readFileSync(gamesPath, 'utf8').split('\n')) if (l.trim()) { const g = JSON.parse(l); roleOf[g.id] = g.character; }
const clean = (s) => s.replace(/\x1b\[(\d*)C/g, (m, k) => ' '.repeat(+k || 1)).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\x0e\x0f]/g, '');
const HEADS = { 'The Dungeons of Doom': 'D', 'The Gnomish Mines': 'M', Sokoban: 'S', 'The Quest': 'Q' };

export function scanRecording(f) {
    const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
    const lives = []; let life = null;
    const newLife = (seg) => { life = { segs: [], maxT: 0, maxXL: 0, maxD: 0, maxMain: 0, maxMines: 0, landmarks: {}, death: null, steps: 0, deathStep: null }; lives.push(life); };
    rec.segments.forEach((sg, si) => {
        const first = clean(sg.steps[0]?.screen || '') + clean(sg.steps[1]?.screen || '') + clean(sg.steps[2]?.screen || '');
        const restored = /Restoring save file|welcome back|Select one of your saved games/u.test(first) || sg.steps.slice(0, 8).some((s) => /welcome back to NetHack/u.test(clean(s.screen)));
        if (!life || !restored || life.death) newLife(sg);
        life.segs.push(si);
        let dlvl = null; let branch = null; // unknown until an overview says where the hero is
        sg.steps.forEach((s, k) => {
            const t = clean(s.screen);
            life.steps++;
            const rows = t.split('\n');
            const status = rows.slice(21).join(' ');
            let m;
            if ((m = status.match(/Dlvl:(\d+)/u))) { const d = Number(m[1]); if (d !== dlvl) branch = null; dlvl = d; }
            if ((m = status.match(/\bT:(\d+)/u))) life.maxT = Math.max(life.maxT, Number(m[1]));
            if ((m = status.match(/(?:Xp|Exp|XL|Lvl):(\d+)/u))) life.maxXL = Math.max(life.maxXL, Number(m[1]));
            if (dlvl) life.maxD = Math.max(life.maxD, dlvl);
            if (/<- You are here/u.test(t)) {
                let head = null; let here = null;
                for (const r of rows) {
                    const h = r.match(/(The Dungeons of Doom|The Gnomish Mines|Sokoban|The Quest|Fort Ludios|Gehennom)(?::| )/u);
                    if (h) head = h[1];
                    const lv = r.match(/Level (\d+):.*<- You are here/u);
                    if (lv) here = { head, n: Number(lv[1]) };
                    if (/Oracle of Delphi/u.test(r)) life.landmarks.oracle ??= k;
                    if (head === 'The Gnomish Mines' && !/Level \d+:/u.test(r) && /temple|shops?\b|general store|lighting|delicatessen/u.test(r)) life.landmarks.minetownOv ??= k;
                }
                if (here) {
                    branch = HEADS[here.head] || 'X';
                    if (branch === 'D') life.maxMain = Math.max(life.maxMain, here.n);
                    if (branch === 'M') { life.maxMines = Math.max(life.maxMines, here.n); life.landmarks.mines ??= k; }
                    if (branch === 'S') life.landmarks.sokoban ??= k;
                }
            }
            if (dlvl && branch === 'D') life.maxMain = Math.max(life.maxMain, dlvl);
            if (dlvl && branch === 'M') life.maxMines = Math.max(life.maxMines, dlvl);
            if (/entered the Gnomish Mines/u.test(t)) life.landmarks.mines ??= k;
            if (/entered Minetown/u.test(t)) life.landmarks.minetown ??= k;
            if (/entered Sokoban/u.test(t)) life.landmarks.sokoban ??= k;
            if (/consulted the Oracle/u.test(t)) life.landmarks.consulted ??= k;
            if (/entered a temple/u.test(t)) life.landmarks.temple ??= k;
            if (/entered a shop/u.test(t)) life.landmarks.shop ??= k;
            if (/faint telepathic message/u.test(t)) life.landmarks.portal ??= k;
            if (/entered the Big Room/u.test(t)) life.landmarks.bigroom ??= k;
            if (!life.death && /You die\.\.\.|You starve|You turn to stone|You drown|You choke|You suffocate|Do you want your possessions identified/u.test(rows[0])) {
                life.death = { seg: si, step: k, dlvl, top: rows[0].trim().slice(0, 100), prev: [] };
                for (let j = Math.max(0, k - 12); j < k; j++) { const tt = clean(sg.steps[j].screen).split('\n')[0].trim(); if (tt && life.death.prev.at(-1) !== tt) life.death.prev.push(tt.slice(0, 90)); }
            }
            if (life.death && !life.death.cause) {
                const c = t.replace(/\s*\|\s*/gu, ' ').match(/killed by ([^\n]+?)\s{2,}|(died of [^\n]+?)\s{2,}|(choked on [^\n]+?)\s{2,}|(starved)|(turned to stone)/u);
                if (c) life.death.cause = (c[1] || c[2] || c[3] || c[4] || c[5]).trim();
            }
        });
    });
    // The tombstone splits "killed by" and the monster over two lines; fall back
    // to the last messages.
    for (const l of lives) if (l.death && !l.death.cause) {
        const hit = [...l.death.prev].reverse().find((p) => /The .* (?:hits|bites|kicks|stings|butts|touches|claws|smites|thrusts|swings)|You are hit|explodes|You die/u.test(p));
        l.death.cause = hit ? `~${hit.slice(0, 60)}` : '?';
    }
    return lives;
}

const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
if (import.meta.url === `file://${process.argv[1]}`) {
    const games = []; const allLives = [];
    for (const f of files) {
        const id = path.basename(f).replace('.session.json', '');
        const lives = scanRecording(f);
        const best = lives.reduce((a, b) => (b.maxT > a.maxT ? b : a), lives[0]);
        const lm = {}; for (const l of lives) for (const k of Object.keys(l.landmarks)) lm[k] = true;
        allLives.push(...lives);
        games.push({ id, ch: roleOf[id] ? `${roleOf[id].role.slice(0, 3)}-${roleOf[id].race.slice(0, 3)}` : '', lives: lives.length, deaths: lives.filter((l) => l.death).length,
            longestT: best?.maxT ?? 0, maxXL: Math.max(...lives.map((l) => l.maxXL)), maxD: Math.max(...lives.map((l) => l.maxD)), maxMain: Math.max(...lives.map((l) => l.maxMain)),
            maxMines: Math.max(...lives.map((l) => l.maxMines)), landmarks: lm, steps: lives.reduce((s, l) => s + l.steps, 0), causes: lives.filter((l) => l.death).map((l) => `${l.death.cause} (D${l.death.dlvl} T${l.maxT} XL${l.maxXL})`) });
    }
    for (const g of games) console.log(`${g.id} ${g.ch.padEnd(8)} lives ${g.lives} deaths ${g.deaths} longestT ${String(g.longestT).padStart(5)} XL ${String(g.maxXL).padStart(2)} D ${String(g.maxD).padStart(2)} main ${String(g.maxMain).padStart(2)} mines ${String(g.maxMines).padStart(2)} [${Object.keys(g.landmarks).join(',')}] ${g.causes.join(' ; ').slice(0, 300)}`);
    const n = games.length;
    const cnt = (k) => games.filter((g) => g.landmarks[k]).length;
    console.log(`\nGAMES ${n}  median longest life T ${med(games.map((g) => g.longestT))}  deaths/game ${(games.reduce((s, g) => s + g.deaths, 0) / n).toFixed(2)}  median maxXL ${med(games.map((g) => g.maxXL))}  median deepest Dlvl ${med(games.map((g) => g.maxD))}  median main ${med(games.map((g) => g.maxMain))}  max D ${Math.max(...games.map((g) => g.maxD))}`);
    console.log(`landmarks: mines ${cnt('mines')} minetown ${cnt('minetown')} oracle ${cnt('oracle')} sokoban ${cnt('sokoban')} portal ${cnt('portal')} bigroom ${cnt('bigroom')} temple ${cnt('temple')} shop ${cnt('shop')}  XL>=10: ${games.filter((g) => g.maxXL >= 10).length}  D>=8: ${games.filter((g) => g.maxD >= 8).length}`);
    const turns = allLives.reduce((x, l) => x + l.maxT, 0); const dd = allLives.filter((l) => l.death).length;
    const steps = allLives.reduce((x, l) => x + l.steps, 0);
    console.log(`minetown by overview (a Mines level listing a temple or shop): ${games.filter((g) => g.landmarks.minetownOv || g.landmarks.minetown).length} games; deaths per 10k steps ${(1e4 * dd / Math.max(1, steps)).toFixed(2)}`);
    console.log(`lives ${allLives.length}: median life T ${med(allLives.map((l) => l.maxT))}, deaths per 10k turns ${(1e4 * dd / Math.max(1, turns)).toFixed(2)}, median life max Dlvl ${med(allLives.map((l) => l.maxD))}, median life XL ${med(allLives.map((l) => l.maxXL))}; main Dlvl>=5 in ${games.filter((g) => g.maxMain >= 5).length} games`);
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(games, null, 1));
}
