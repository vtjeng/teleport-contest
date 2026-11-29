// Batch 14 family names for bot/play.mjs and coverage-directed.mjs. Batch 14 probes are
// raw-keys.mjs 'seq' probes; this module only adds the new family names to
// raw-keys.mjs's RAW_KEY_FAMILIES when it is imported (before installRawKeys() runs), so
// raw-keys.mjs's probe handler and every batch 11 hook serve them.
import { RAW_KEY_FAMILIES } from './raw-keys.mjs';

// Batch 15 adds conflx, detectx, contx, steedx, artix, movex and lookx.
export const DIRECTED14 = ['wandx', 'alchemy', 'readx', 'eatx', 'polyab', 'mattackx', 'invokex', 'trapx', 'toolx', 'talkx', 'prayx', 'shopx', 'weapx', 'kickx', 'digx', 'bridgex', 'cmdx', 'conflx', 'detectx', 'contx', 'steedx', 'artix', 'movex', 'lookx', 'escapex', 'wearx', 'invx', 'oddx', 'dogx', 'stairy', 'templey', 'shopy', 'polyz', 'insighty', 'trapmony', 'liquidy', 'chaty', 'iacty', 'sity', 'engravy', 'artiy', 'musey', 'endy', 'luay', 'vaulty', 'stealy', 'eaty', 'digy', 'oddz', 'explody', 'telez', 'weapz',
    // Batch 17 directed families (gen17-dfam-*.part.mjs).
    'shopz', 'stealz', 'vaultz', 'mfightz', 'musez', 'hitz', 'trapz', 'digz', 'movez', 'applyz', 'zapz', 'eatz', 'prayz', 'namez', 'invz', 'lookz', 'insightz', 'endz', 'miscz', 'throwz', 'soundz', 'wearz', 'planez',
    // Batch 18 directed families (gen18-dfam-*.part.mjs), reserved per design fork.
    'shopq', 'shopq2', 'billq', 'trapq', 'kickq', 'digq', 'fightq', 'mhitq', 'castq', 'objq', 'applyq', 'zapq', 'museq', 'saveq', 'levelq', 'planeq', 'statq', 'talkq', 'cmdq', 'lookq', 'monq', 'petq',
    'mstateq', 'gearq', 'artiq', 'throwq', 'spellq', 'detectq', 'prayq', 'contq', 'timerq', 'polyq',
    'startq', 'nameq', 'symq', 'regionq', 'bridgeq',
    // Batch 20 directed families (gen20-dfam-*.part.mjs), reserved per design fork.
    'trap20', 'trap20b', 'trap20c', 'trap20d', 'trap20e', 'trap20f', 'zap20', 'zap20b', 'zap20c', 'zap20d', 'zap20e', 'zap20f', 'hit20', 'hit20b', 'hit20c', 'hit20d', 'hit20e', 'hit20f', 'shop20', 'shop20b', 'shop20c', 'shop20d', 'shop20e', 'shop20f', 'apply20', 'apply20b', 'apply20c', 'apply20d', 'apply20e', 'apply20f', 'late20', 'late20b', 'late20c', 'late20d', 'late20e', 'late20f', 'plane20', 'plane20b', 'plane20c', 'plane20d', 'plane20e', 'plane20f', 'end20', 'end20b', 'end20c', 'end20d', 'end20e', 'end20f', 'muse20', 'muse20b', 'muse20c', 'muse20d', 'muse20e', 'muse20f', 'misc20', 'misc20b', 'misc20c', 'misc20d', 'misc20e', 'misc20f',
    // Batch 20 wave 2.
    'inv20', 'inv20b', 'inv20c', 'inv20d', 'inv20e', 'inv20f', 'obj20', 'obj20b', 'obj20c', 'obj20d', 'obj20e', 'obj20f', 'cmd20', 'cmd20b', 'cmd20c', 'cmd20d', 'cmd20e', 'cmd20f', 'mon20', 'mon20b', 'mon20c', 'mon20d', 'mon20e', 'mon20f', 'gear20', 'gear20b', 'gear20c', 'gear20d', 'gear20e', 'gear20f',
    // Batch 20 wave 3.
    'look20', 'look20b', 'look20c', 'look20d', 'look20e', 'look20f', 'pet20', 'pet20b', 'pet20c', 'pet20d', 'pet20e', 'pet20f', 'lev20', 'lev20b', 'lev20c', 'lev20d', 'lev20e', 'lev20f',
    // Batch 21 directed families (gen21-dfam-*.part.mjs), reserved per design fork.
    'pack21', 'pack21b', 'pack21c', 'pack21d', 'pack21e', 'pack21f', 'name21', 'name21b', 'name21c', 'name21d', 'name21e', 'name21f', 'eff21', 'eff21b', 'eff21c', 'eff21d', 'eff21e', 'eff21f', 'muse21', 'muse21b', 'muse21c', 'muse21d', 'muse21e', 'muse21f', 'poly21', 'poly21b', 'poly21c', 'poly21d', 'poly21e', 'poly21f', 'look21', 'look21b', 'look21c', 'look21d', 'look21e', 'look21f',
    // Batch 19 multi-segment families (gen19-dfam-*.part.mjs).
    'svmid', 'death19', 'names19', 'optdrift', 'bones19', 'tutor19'];
export const DIRECTED_FAMILIES = new Set(['luaprog', 'branchsv', 'towerx', 'minvmake', 'statusopt', 'regex2', 'deepplay', 'longsave', 'census14', 'usym', 'msghide', 'u8text', 'punish', ...DIRECTED14]);
for (const f of DIRECTED_FAMILIES) RAW_KEY_FAMILIES.add(f);
export { RAW_KEY_FAMILIES };

// Batch 14 directed families: a direction 'fwd' (or the key '@fwd' in a
// 'keys' step) means toward the square the last stepOff moved to, after
// stepBack: the square a probe put terrain or a trap on.
export function install(Bot) {
    const P = Bot.prototype;
    const fwd = (bot) => (bot.offDir ? bot.dirKey(bot.offDir[0], bot.offDir[1]) : bot.randDir());
    const back = (bot) => (bot.offDir ? bot.dirKey(-bot.offDir[0], -bot.offDir[1]) : bot.randDir());
    // Batch 15: '@mon' is the direction of an adjacent monster (bot7's
    // adjMonsters(), else the last monster direction, else random).
    const monDir = (bot) => { const r = bot.lastRows; const adj = r ? bot.adjMonsters(r.rows, r.hx, r.hy) : []; return adj.length ? bot.dirKey(...bot.pick(adj)) : (bot.monDir || bot.randDir()); };
    const mapKeys = (bot, ks) => ks.map((k) => (k === '@fwd' ? fwd(bot) : k === '@back' ? back(bot) : k === '@cin' ? (bot.castleIn || 'l') : k === '@cout' ? (bot.castleOut || 'h') : k === '@mon' ? monDir(bot) : k));
    const hasTok = (ks) => Array.isArray(ks) && ks.some((k) => /^@(?:fwd|back|cin|cout|mon)$/u.test(k));
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda14(st, rows, hx, hy, top, done) {
        this.lastRows = { rows, hx, hy };
        if (st.b14) return this.runAgenda14(st, rows, hx, hy, top, done);
        const rest = [rows, hx, hy, top, done];
        if (st.dir === 'fwd') st = { ...st, dir: fwd(this) };
        // Batch 15: 'g:<chars>' is the direction of an adjacent square
        // showing one of those characters (a unicorn 'u', a leader '@'),
        // else the 'mon' rule.
        if (typeof st.dir === 'string' && st.dir.startsWith('g:')) {
            const want = st.dir.slice(2); const ds = [];
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && want.includes(this.cell(rows, hx + dx, hy + dy).ch) && !this.cell(rows, hx + dx, hy + dy).dec) ds.push([dx, dy]);
            st = { ...st, dir: ds.length ? this.dirKey(...this.pick(ds)) : 'mon' };
        }
        if (st.dir === 'cin' || st.dir === 'cout') st = { ...st, dir: (st.dir === 'cin' ? this.castleIn : this.castleOut) || this.randDir() };
        if (st.k === 'keys' && (hasTok(st.keys) || hasTok(st.getpos))) st = { ...st, keys: hasTok(st.keys) ? mapKeys(this, st.keys) : st.keys, getpos: hasTok(st.getpos) ? mapKeys(this, st.getpos) : st.getpos };
        return runAgenda7.call(this, st, ...rest);
    };
    // Directed raw steps (b14: true).
    P.runAgenda14 = function runAgenda14b(st, rows, hx, hy, top, done) {
        switch (st.k) {
        case 'toVibrating': {
            // ^V to the Sanctum (by name), ^V to the level above it (the
            // vibrating-square level, Invocation_lev()), #wizmap to see the
            // square, then a wizard-mode ^T with getpos '~' onto it.
            st.ph ??= 0; st.n ??= 0;
            if (++st.n > 40) { done(); return null; }
            if (st.ph === 0) { st.ph = 1; this.levelName = 'sanctum'; return '\x16'; }
            if (st.ph === 1) {
                const m = rows.map((r) => r.text).join('\n').match(/Dlvl:(\d+)/u);
                if (!m) return null;
                st.ph = 2; this.levelNum = Number(m[1]) - 1; return '\x16';
            }
            if (st.ph === 2) { st.ph = 3; return '\x06'; }
            done(); this.getposKeys = ['~', '.']; return '\x14';
        }
        case 'castleFront': {
            // On the castle level: #wizmap, then ^T to the square in front
            // of the drawbridge: the only fountain, then 6 squares out (the
            // level may be flipped: out is toward the hero's side).
            st.ph ??= 0;
            if (st.ph === 0) { st.ph = 1; return '\x06'; }
            // A wizard-mode ^T there fails (castle.lua's teleport regions):
            // travel instead, three times (travel stops when interrupted).
            if (st.ph === 1) { this.castleOut = hx < 40 ? 'h' : 'l'; this.castleIn = hx < 40 ? 'l' : 'h'; }
            st.ph++;
            if (st.ph > 4) { done(); return null; }
            this.getposKeys = ['{', ...Array(st.out ?? 6).fill(this.castleOut), '.'];
            return '_';
        }
        case 'shopTele': {
            // After object detection: a wizard-mode ^T onto the object
            // with the most objects near it (a shop's stock), as bot9's
            // shopLook() finds shops, without walking there.
            done();
            const objs = this.findMap(rows, /[)\[%?\/=!("*]/u);
            let best = null; let bestN = 0;
            for (const [x, y] of objs) { const n = objs.filter(([p, q]) => Math.abs(p - x) <= 3 && Math.abs(q - y) <= 2).length; if (n > bestN) { bestN = n; best = [x, y]; } }
            if (!best || bestN < 4) return null;
            const keys = [];
            let dx = best[0] - hx; let dy = best[1] - hy;
            while (Math.abs(dx) >= 8) { keys.push(dx > 0 ? 'L' : 'H'); dx -= Math.sign(dx) * 8; }
            while (dx) { keys.push(dx > 0 ? 'l' : 'h'); dx -= Math.sign(dx); }
            while (Math.abs(dy) >= 8) { keys.push(dy > 0 ? 'J' : 'K'); dy -= Math.sign(dy) * 8; }
            while (dy) { keys.push(dy > 0 ? 'j' : 'k'); dy -= Math.sign(dy); }
            this.getposKeys = [...keys, '.'];
            return '\x14';
        }
        case 'gp': { done(); this.getposKeys = mapKeys(this, st.keys); return null; }
        case 'vaultTele': {
            // Batch 16: after gold detection, a wizard-mode ^T into a
            // vault: the top-left square of a 2x2 block of '$' (vault.c
            // gold), else no step.
            done();
            const golds = this.findMap(rows, /\$/u);
            const has = (x, y) => golds.some(([p, q]) => p === x && q === y);
            const v = golds.find(([x, y]) => has(x + 1, y) && has(x, y + 1) && has(x + 1, y + 1));
            if (!v) return null;
            const keys = [];
            let dx = v[0] - hx; let dy = v[1] - hy;
            while (Math.abs(dx) >= 8) { keys.push(dx > 0 ? 'L' : 'H'); dx -= Math.sign(dx) * 8; }
            while (dx) { keys.push(dx > 0 ? 'l' : 'h'); dx -= Math.sign(dx); }
            while (Math.abs(dy) >= 8) { keys.push(dy > 0 ? 'J' : 'K'); dy -= Math.sign(dy) * 8; }
            while (dy) { keys.push(dy > 0 ? 'j' : 'k'); dy -= Math.sign(dy); }
            this.getposKeys = [...keys, '.'];
            return '\x14';
        }
        case 'stepOrth': {
            // stepOff restricted to orthogonal moves (out of a doorway).
            done();
            const ds = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => { const c = this.cell(rows, hx + dx, hy + dy); return !c.dec ? /[.#]/u.test(c.ch) : c.ch === '~' || c.ch === 'a'; });
            if (!ds.length) return null;
            const d = this.pick(ds); this.offDir = d; return this.dirKey(...d);
        }
        default: done(); return null;
        }
    };
    // '@tune' in a scripted answer: the castle passtune #wizwhere showed.
    const prompt11 = P.prompt11;
    P.prompt11 = function prompt14(t) {
        if (this.ans11?.length) for (const x of this.ans11) if (Array.isArray(x.keys) && x.keys.includes('@tune')) x.keys = [...(this.tune || 'CDEFG'), '\n'];
        return prompt11.call(this, t);
    };
    const runAgenda11 = P.runAgenda11;
    if (runAgenda11) P.runAgenda11 = function runAgenda11f(st, ...rest) {
        this.lastRows = { rows: rest[0], hx: rest[1], hy: rest[2] };
        if (st.k === 'keys' && (hasTok(st.keys) || hasTok(st.getpos))) st = { ...st, keys: hasTok(st.keys) ? mapKeys(this, st.keys) : st.keys, getpos: hasTok(st.getpos) ? mapKeys(this, st.getpos) : st.getpos };
        return runAgenda11.call(this, st, ...rest);
    };
}
