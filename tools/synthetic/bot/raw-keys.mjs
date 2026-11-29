// Batch 13 family behaviour for bot/play.mjs's Bot. Batch 13 aims at code the
// port changed in the two days before 11 November 2026 (see level-loading.mjs and
// README.md). A batch 13 probe is a 'seq' (command-probes.mjs) with three more
// operations: 'raw' (a literal agenda step from batches 7-11, whose tag and
// tag2 fields name the seq's own tags), 'ans' (scripted answers for the
// prompts the next steps open) and 'opt' as before. Installed after
// command-probes.mjs; batch 13 families reuse every batch 11 hook.
import { RC_OPTION_FAMILIES } from './rc-options.mjs';

export const RAW_KEY_FAMILIES = new Set(['makemonx', 'dropterr', 'mergex', 'timersx', 'levelx', 'detectx', 'kickx', 'luadesx', 'cfgerr', 'terrainv', 'bonesshk', 'visionx', 'msgtypex', 'utf8x', 'symx', 'endx', 'musicx', 'regexx', 'hilitex', 'perminvx', 'rcsyntax', 'wizcmdx', 'symlive', 'symrc', 'makeuniq', 'flipmake', 'symlive2', 'symrc2', 'luasave', 'symutf', 'farlookx']);

const b13s = (bot, k) => { bot.stats.b13 ??= {}; bot.stats.b13[k] = (bot.stats.b13[k] || 0) + 1; };

export function install(Bot) {
    for (const f of RAW_KEY_FAMILIES) RC_OPTION_FAMILIES.add(f);
    const P = Bot.prototype;
    const probe12 = P.probe11;
    P.probe11 = function probe13(p, K) {
        if (p.k !== 'seq' || !RAW_KEY_FAMILIES.has(this.mode)) return probe12.call(this, p, K);
        b13s(this, `seq:${p.name}`);
        const tags = {};
        const { a } = K;
        for (const op of p.ops) {
            const [k, ...x] = op;
            switch (k) {
            case 'wish': { const t = K.wish(x[0]); if (x[1]) tags[x[1]] = t; break; }
            case 'use': K.use(x[0], tags[x[1]], x[2] ? { dir: x[2] } : {}); break;
            case 'create': K.create(x[0]); break;
            case 'poly': K.poly(x[0]); break;
            case 'intrinsic': K.intrinsic(x[0], x[1]); break;
            case 'port': K.port(x[0]); break;
            case 'fight': K.fight(x[0]); break;
            case 'wait': K.wait(x[0]); break;
            case 'stepOff': K.stepOff(); break;
            case 'stepBack': K.stepBack(); break;
            case 'play': K.play(x[0]); break;
            case 'ride': a.push({ k: 'ride', glyph: x[0] || 'u', tries: 30 }); break;
            case 'keys': K.keys(x[0], x[1] || [], x[2] || [], x[3] ? { getpos: x[3], then: x[4] } : {}); break;
            case 'xcmd': K.xcmd(x[0], x[1] || [], x[2] || [], x[3] ? { getpos: x[3], then: x[4] } : {}); break;
            case 'opt': K.optSet(x[0], x[1], x[2] !== false); break;
            case 'waitFor': K.step('waitFor', { re: new RegExp(x[0], 'u'), n: x[1], stat: x[2] }); break;
            case 'key': a.push({ k: 'key', key: x[0], dir: x[1] || null, after: x[2] ?? null }); break;
            case 'ext': a.push({ k: 'ext', name: x[0], dir: x[1] || null, tag: x[2] ? tags[x[2]] : undefined }); break;
            case 'kickBack': a.push({ k: 'kickBack' }); break;
            case 'levelchange': a.push({ k: 'levelchange', n: x[0] }); break;
            case 'untrapBack': a.push({ k: 'untrapBack' }); break;
            case 'jump': a.push({ k: 'jump' }); break;
            case 'monster': a.push({ k: 'monster' }); break;
            case 'useText': K.use(x[0], tags[x[1]], { dir: x[2] || undefined, text: x[3] }); break;
            case 'goDown': K.step('goDown'); break;
            case 'map': a.push({ k: 'map' }); break;
            case 'dropAny': a.push({ k: 'dropAny' }); break;
            case 'raw': { const st = { ...x[0] }; for (const f of ['tag', 'tag2']) if (st[f] && tags[st[f]]) st[f] = tags[st[f]]; a.push(st); break; }
            case 'ans': a.push({ k: 'ans13', b13: true, ans: x[0] }); break;
            default: throw new Error(`bot13: unknown seq op ${k}`);
            }
        }
        return undefined;
    };
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda13(st, rows, hx, hy, top, done) {
        if (st.b13 && st.k === 'ans13') {
            done();
            const toRe = (r) => (r instanceof RegExp ? r : r && typeof r === 'object' && r.$re != null ? new RegExp(r.$re, 'u') : new RegExp(r, 'u'));
            this.ans11 = [...(this.ans11 || []), ...st.ans.map((y) => ({ ...y, re: toRe(y.re) }))];
            b13s(this, 'ans');
            return null;
        }
        return runAgenda7.call(this, st, rows, hx, hy, top, done);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt13(t) {
        if (this.mode === 'bonesshk' && /Save bones\?|Get bones\?/u.test(t)) { b13s(this, /Save/u.test(t) ? 'saveBones' : 'getBones'); return 'y'; }
        return prompt7.call(this, t);
    };
}
