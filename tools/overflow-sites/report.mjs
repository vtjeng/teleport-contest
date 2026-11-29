// List every distinct overflow site that sweep.sh found, with the number of
// games (and hits) at each.
//
//   node tools/overflow-sites/report.mjs --recorder <dir> <sweep-out>...
//
// <dir> is the macfort or asan build the sweep ran
// (tools/instrumented-recorder/build.sh).
//   .fort files (macfort): the site is the file:line of the checked call; the
//     call chain is symbolized with addr2line from the logged backtrace.
//   .asan.* files (asan): the site is the first frame in the recorder's own
//     source, past the ASan interceptor and libc.
// Line numbers are those of the patched tree in <dir>.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const args = process.argv.slice(2);
const ri = args.indexOf('--recorder');
if (ri < 0 || !args[ri + 1] || args.length < 3) {
    console.error('usage: node report.mjs --recorder <dir> <sweep-out>...');
    process.exit(2);
}
const RECORDER = path.resolve(args[ri + 1]) + path.sep;
const dirs = args.filter((_, i) => i !== ri && i !== ri + 1);
const sites = new Map();
const add = (key, game, chain, extra) => {
    let s = sites.get(key);
    if (!s) sites.set(key, s = {games: new Set(), hits: 0, chain, extra});
    s.games.add(game);
    s.hits++;
};
const symCache = new Map();
function symbolize(bin, offs) {
    const need = offs.filter(o => !symCache.has(bin + o));
    if (need.length) {
        // backtrace() records return addresses; step back one byte so the
        // line is the call's, not the next statement's.
        const out = execFileSync('addr2line', ['-f', '-C', '-e', bin,
            ...need.map(o => '0x' + (parseInt(o, 16) - 1).toString(16))], {encoding: 'utf8'}).split('\n');
        need.forEach((o, i) => symCache.set(bin + o,
            `${out[2 * i]} ${path.basename(out[2 * i + 1] || '?').replace(/ \(discriminator.*/, '')}`));
    }
    return offs.map(o => symCache.get(bin + o));
}
for (const dir of dirs) {
    for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (f.endsWith('.fort')) {
            const game = f.replace(/\.fort$/, '');
            const recs = fs.readFileSync(p, 'utf8').split('END\n').filter(r => r.trim());
            for (const r of recs) {
                const lines = r.trim().split('\n');
                const m = lines[0].match(/^NHFORTIFY (\S+) (\S+) (\S+) dstlen=(\d+) need=(\d+)/);
                if (!m) continue;
                const frames = lines.slice(1).map(l => l.match(/^(.*nethack)\(\+0x([0-9a-f]+)\)/)).filter(Boolean);
                const chain = frames.length
                    ? symbolize(frames[0][1], frames.map(x => x[2])).slice(1, 7).join(' <- ') : '';
                add(`macfort ${m[1]} ${m[2]} ${m[3]}`, game, chain, `dstlen=${m[4]} need=${m[5]}`);
            }
        } else if (/\.asan\.\d+$/.test(f)) {
            const game = f.replace(/\.asan\.\d+$/, '');
            const text = fs.readFileSync(p, 'utf8');
            for (const rep of text.split(/^={10,}$/m)) {
                const e = rep.match(/ERROR: AddressSanitizer: (\S+)/);
                if (!e) continue;
                const acc = (rep.match(/^(READ|WRITE) of size \d+/m) || [''])[0];
                const fr = [...rep.matchAll(/^\s+#\d+ 0x[0-9a-f]+ in (\S+) (\S+)/gm)]
                    .filter(x => !x[2].includes('libc.so') && x[2].startsWith(RECORDER));
                const first = fr[0] ? `${fr[0][1]} ${path.basename(fr[0][2])}` : '?';
                const iceptor = (rep.match(/^\s+#0 0x[0-9a-f]+ in (\S+)/m) || [])[1];
                const obj = (rep.match(/<== Memory access at offset \d+ (?:overflows|underflows|partially overflows) this variable/) && rep.match(/\[\d+, \d+\) '([^']+)'[^\n]*<==/)) || null;
                const glob = rep.match(/is located \d+ bytes (?:after|before) global variable '([^']+)'[^\n]*of size (\d+)/);
                add(`asan ${e[1]} ${acc} ${first}`, game,
                    fr.slice(1, 7).map(x => `${x[1]} ${path.basename(x[2])}`).join(' <- '),
                    `via ${iceptor}${obj ? ` var ${obj[1]}` : ''}${glob ? ` global ${glob[1]} size ${glob[2]}` : ''}`);
            }
        }
    }
}
const rows = [...sites.entries()].sort((a, b) => b[1].games.size - a[1].games.size);
for (const [k, s] of rows) {
    console.log(`${s.games.size} games, ${s.hits} hits: ${k} (${s.extra})`);
    console.log(`    chain: ${s.chain}`);
    console.log(`    games: ${[...s.games].slice(0, 8).join(' ')}${s.games.size > 8 ? ' ...' : ''}`);
}
if (!rows.length) console.log('no overflow reports');
