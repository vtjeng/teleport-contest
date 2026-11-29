// Batch 12 family behaviour for bot/play.mjs's Bot. Batch 12 aims each game at
// the port's stand-in sites: note_unported() calls and Unsupported*Error
// refusals (see rare-commands.mjs, the removed census and README.md). A batch 12 probe is
// a 'seq': a list of agenda operations the generator writes directly, each
// one a batch 7-11 step (wish, use, create, poly, intrinsic, levelport,
// keys with scripted answers...). Installed after rc-options.mjs; batch 12
// families reuse every batch 11 hook (RC_OPTION_FAMILIES gates them).
import { RC_OPTION_FAMILIES } from './rc-options.mjs';

export const COMMAND_PROBE_FAMILIES = new Set(['questx', 'mix12', 'steedx', 'missiles', 'covet', 'dropz', 'castx', 'genesisx', 'cmdsx', 'hiders', 'regions', 'wearx']);

const b12s = (bot, k) => { bot.stats.b12 ??= {}; bot.stats.b12[k] = (bot.stats.b12[k] || 0) + 1; };

export function install(Bot) {
    for (const f of COMMAND_PROBE_FAMILIES) RC_OPTION_FAMILIES.add(f);
    const P = Bot.prototype;
    const probe11 = P.probe11;
    P.probe11 = function probe12(p, K) {
        if (p.k !== 'seq') return probe11.call(this, p, K);
        b12s(this, `seq:${p.name}`);
        const tags = {};
        const { a } = K;
        for (const op of p.ops) {
            const [k, ...x] = op;
            switch (k) {
            case 'wish': { const t = K.wish(x[0]); if (x[1]) tags[x[1]] = t; break; }
            case 'use': K.use(x[0], tags[x[1]], x[2] ? { dir: x[2] } : {}); break;
            case 'useText': K.use(x[0], tags[x[1]], { dir: x[2] || undefined, text: x[3] }); break;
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
            case 'levelchange': a.push({ k: 'levelchange', n: x[0] }); break;
            case 'key': a.push({ k: 'key', key: x[0], dir: x[1] || null, after: x[2] ?? null }); break;
            case 'ext': a.push({ k: 'ext', name: x[0], dir: x[1] || null, tag: x[2] ? tags[x[2]] : undefined }); break;
            case 'kickBack': a.push({ k: 'kickBack' }); break;
            case 'untrapBack': a.push({ k: 'untrapBack' }); break;
            case 'jump': a.push({ k: 'jump' }); break;
            case 'goDown': K.step('goDown'); break;
            case 'map': a.push({ k: 'map' }); break;
            case 'dropAny': a.push({ k: 'dropAny' }); break;
            case 'monster': a.push({ k: 'monster' }); break;
            default: throw new Error(`bot12: unknown seq op ${k}`);
            }
        }
        return undefined;
    };
}
