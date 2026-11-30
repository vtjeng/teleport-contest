#!/usr/bin/env node
// livesnap-states.mjs -- Livesnap round trips at the boundaries where a
// game is in a state an import can get wrong.
//
// Usage:
//   node scripts/livesnap-states.mjs [--keys=N] [--per=K] [--deep]
//       [--judge-config] [--modules] [--out=FILE] SESSION.json ...
//
// For each session it plays every segment once and, at each command
// boundary, tests the STATES predicates below on the game (inside a shop
// with a bill, engulfed, riding, on the Planes, polymorphed, with timers or
// light sources, with monsters or objects migrating, after a prayer, and so
// on). It picks the first K boundaries (--per, default 1) of each run of
// each state, and the first boundary after each of the first four level
// changes, then round-trips exactly those boundaries with
// scripts/livesnap-roundtrip.mjs checkSession(): import, re-export and the
// next --keys keys (default 20). Each session gives one JSON line (to
// --out, or printed): the states it reached, the boundaries chosen and why,
// and each failure labelled with the state it was chosen for.
import { readFileSync, appendFileSync } from 'node:fs';
import { createSession } from '../phase2-adapter.mjs';
import { game } from '../js/gstate.js';
import { recordedInputCodes } from '../js/jsmain.js';
import { launchConfig, memoryStorage, kitModule } from './phase2-replay.mjs';
import { checkSession } from './livesnap-roundtrip.mjs';
import { In_endgame, Upolyd } from '../js/const.js';
import { Blind, Hallucination } from '../js/youprop.js';

const chain = (first, link) => { const out = []; for (let x = first; x; x = x[link]) out.push(x); return out; };
export const STATES = {
    shopBill: (g) => chain(g.level?.monlist, 'nmon').some((m) => m.isshk && m.mextra?.eshk?.billct > 0),
    inShop: (g) => { const s = g.u?.ushops; return Boolean(s && (typeof s === 'string' ? s.charCodeAt(0) : s[0])); },
    engulfed: (g) => Boolean(g.u?.uswallow),
    // A vault guard killed before his corridor cleared (vault.c grddead()).
    parkedGuard: (g) => chain(g.level?.monlist, 'nmon').some((m) => m.isgd && m.mhp < 1),
    riding: (g) => Boolean(g.u?.usteed),
    planes: (g) => In_endgame(g.u?.uz, g),
    polymorphed: (g) => Upolyd(g.u),
    timers: (g) => Boolean(g.gt?.timer_base),
    lights: (g) => Boolean(g.gl?.light_base),
    migrating: (g) => Boolean(g.gm?.migrating_mons || g.gm?.migrating_objs),
    prayed: (g) => (g.u?.uconduct?.gnostic ?? 0) > 0,
    achieved: (g) => (g.u?.uachieved ?? []).some(Boolean),
    hallucinating: (g) => Hallucination(g.u),
    blind: (g) => Blind(g.u),
    trapped: (g) => (g.u?.utrap ?? 0) > 0,
    punished: (g) => Boolean(g.uball),
    stuck: (g) => Boolean(g.u?.ustuck) && !g.u?.uswallow,
    underwater: (g) => Boolean(g.u?.uinwater),
    regions: (g) => (g.level?.regions?.length ?? 0) > 0,
    lowHp: (g) => g.u && g.u.uhp * 3 < g.u.uhpmax,
    hungry: (g) => (g.u?.uhs ?? 0) > 1,
    occupied: (g) => Boolean(g.go?.occupation || g.occupation),
};

const opts = { keys: 20, per: 1, deep: false, judgeConfig: false, modules: false, out: null, files: [] };
for (const a of process.argv.slice(2)) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(a);
    if (!m) opts.files.push(a);
    else if (m[1] === 'keys' || m[1] === 'per') opts[m[1]] = Number(m[2]);
    else if (m[1] === 'out') opts.out = m[2];
    else if (m[1] === 'judge-config') opts.judgeConfig = true;
    else opts[m[1]] = true;
}

async function choose(path) {
    const session = JSON.parse(readFileSync(path, 'utf8'));
    const storage = memoryStorage();
    const chosen = new Map();
    const reached = {};
    let index = 0;
    const quendor = kitModule({ id: 'quendor', entry: 'index.mjs', source: 'extensions/quendor/' });
    for (const segment of session.segments) {
        const config = launchConfig(segment);
        if (opts.modules) config.jsModules ??= [quendor];
        const { session: s, observation } = await createSession(config, { storage });
        const obs = [observation];
        let levelKey = null;
        const run = {};
        let levels = 0;
        const consider = (o, step) => {
            if (o.phase !== 'command') return;
            const here = `${game.u?.uz?.dnum}:${game.u?.uz?.dlevel}`;
            if (levelKey !== null && here !== levelKey && levels++ < 4) chosen.set(index + step, 'levelChange');
            levelKey = here;
            for (const [name, test] of Object.entries(STATES)) {
                let holds = false;
                try { holds = Boolean(test(game)); } catch { holds = false; }
                if (!holds) { run[name] = 0; continue; }
                reached[name] = (reached[name] ?? 0) + 1;
                run[name] = (run[name] ?? 0) + 1;
                if (run[name] <= opts.per && !chosen.has(index + step)) chosen.set(index + step, name);
            }
        };
        consider(observation, 0);
        for (const [i, key] of recordedInputCodes(segment.moves ?? '').entries()) {
            if (obs.at(-1).phase === 'terminal') break;
            const o = await s.step(key);
            obs.push(o);
            consider(o, i + 1);
        }
        await s.close();
        index += obs.length;
    }
    return { chosen, reached };
}

for (const path of opts.files) {
    let line;
    try {
        const { chosen, reached } = await choose(path);
        const spec = [...chosen.keys()].sort((a, b) => a - b);
        const logs = [];
        const log = console.log;
        console.log = (...a) => logs.push(a.join(' '));
        let result = { checked: 0, failed: 0 };
        try {
            if (spec.length) result = await checkSession(path, spec.join(','), { keys: opts.keys, every: 50, paths: 20,
                strip: false, deep: opts.deep, transforms: [[]], judgeConfig: opts.judgeConfig, modules: opts.modules });
        } finally { console.log = log; }
        // Label each failing boundary with the state it was chosen for.
        const failures = logs.filter((l) => /^ {2}boundary/.test(l)).map((l) => {
            const b = Number(/boundary (\d+)/.exec(l)[1]);
            return `[${chosen.get(b)}] ${l.trim().slice(0, 400)}`;
        });
        line = { path, reached, chosen: Object.fromEntries(chosen), ...result, failures };
    } catch (error) {
        line = { path, error: String(error.stack).slice(0, 800) };
    }
    if (opts.out) appendFileSync(opts.out, `${JSON.stringify(line)}\n`);
    else console.log(JSON.stringify(line, null, 1));
}
