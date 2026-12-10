// Return to an archived game state by replaying its key prefix, then let a
// bot play on from there (Go-Explore's "return, then explore").
//
// A cell's location is a recorded game (a .session.json the recorder or
// bot/play.mjs wrote) and a point in it: segment `seg`, after `k` keys of
// that segment. Recordings are deterministic, so replaying the same keys
// from the same seed, date, options and time zone reaches the same state.
// childGame() writes a bot/play.mjs game whose segments before `seg` replay
// their recorded keys whole (`prefix`, with no bot keys after them), and
// whose segment `seg` replays its first `k` keys and then hands the game to
// the bot for `keys` more.
//
// sameReturn() checks the return: the child's recorded steps up to the
// cut must equal the parent's (screen, cursor and PRNG calls).
import { isDeepStrictEqual } from 'node:util';

// The fields bot/play.mjs passes to the recorder (play.mjs main loop), as
// the parent recording holds them.
const SEGMENT_SETUP = ['seed', 'datetime', 'nethackrc', 'tzOffset', 'configfile_path'];

// parent: the parent's recording; parentGame: the game spec bot/play.mjs
// played (its segment `style`, `mode` and `modeOpts` choose the bot's
// behaviour); at: {seg, k}; id, botSeed, keys: the child's.
export function childGame({ parent, parentGame, at, id, botSeed, keys }) {
    const segments = [];
    for (let i = 0; i <= at.seg; i++) {
        const rec = parent.segments[i];
        const spec = parentGame.segments[Math.min(i, parentGame.segments.length - 1)];
        const seg = {};
        for (const f of SEGMENT_SETUP) if (rec[f] !== undefined) seg[f] = rec[f];
        const last = i === at.seg;
        Object.assign(seg, {
            style: spec.style, mode: spec.mode, modeOpts: spec.modeOpts,
            prefix: last ? rec.moves.slice(0, at.k) : rec.moves,
            keys: last ? keys : 0,
            end: 'stop',
        });
        segments.push(seg);
    }
    return {
        id, family: parentGame.family, variant: parentGame.variant, bot: true,
        // A child that dies plays no new game: its budget is the explore step.
        continueOnDeath: false, twoSeg: segments.length > 1, rcSource: parentGame.rcSource,
        sources: parentGame.sources, character: parentGame.character, botSeed,
        parent: { id: parentGame.id, seg: at.seg, k: at.k },
        segments,
    };
}

// Whether the child's recording replays the parent's up to the cut: every
// earlier segment in full and segment `seg` through step `k` (the state
// after k keys). Returns null when it does, else where it first differs.
export function sameReturn(parent, child, at) {
    for (let i = 0; i <= at.seg; i++) {
        const a = parent.segments[i]?.steps ?? [];
        const b = child.segments[i]?.steps ?? [];
        const n = i === at.seg ? at.k + 1 : a.length;
        if (b.length < n) return { seg: i, step: b.length, field: 'length' };
        for (let s = 0; s < n; s++) {
            for (const f of ['screen', 'cursor', 'rng']) {
                if (!isDeepStrictEqual(a[s]?.[f] ?? null, b[s]?.[f] ?? null)) return { seg: i, step: s, field: f };
            }
        }
    }
    return null;
}
