// Batch 11 family behaviour for bot/play.mjs's Bot. Batch 11 is designed for
// defect yield: each game reaches, early and directly, an action the port
// skips (note_unported()) or refuses (Unsupported*Error), or an interface
// or state path no earlier batch drove (see rc-options.mjs and README.md).
// Every game uses debug mode to set up a state, then runs a short list of
// probes drawn from its family's catalog, with a little ordinary play
// between them. Installed after depth.mjs; wraps the batch 7-10 hooks and
// reuses their agenda steps (b8 key8, dropTag, putIn, dieFlag, takeHits,
// home, pile, pickAll; b7 use, ext, poly, intrinsic, wait, monster).
// New here: 'keys' (raw keys with scripted answers for the prompts and
// menus they open), 'optSet' (an option set through #optionsfull or O),
// 'play', 'saveNow', 'getpos'. Deterministic for a game specification.
export const RC_OPTION_FAMILIES = new Set(['optlive', 'extcmd', 'herostate', 'polyodd', 'terrainx', 'trapsx', 'saveodd', 'bonesodd', 'menusx', 'wizcmds',
    'helpview', 'monsoddity', 'itemsweep', 'bestiary', 'levels', 'rcerrors', 'dropgap', 'mixall', 'rcopts']);

const ENGULFERS = ['fog cloud', 'dust vortex', 'ice vortex', 'energy vortex', 'steam vortex', 'ochre jelly', 'lurker above', 'trapper', 'fire vortex', 'air elemental'];
const HOLDERS = ['lichen', 'owlbear', 'python', 'rope golem', 'giant mimic', 'violet fungus', 'water moccasin', 'large mimic'];
const UNDEAD = ['human zombie', 'gnome mummy', 'ghoul', 'kobold zombie', 'wraith', 'vampire bat', 'elf zombie'];
const FIGHT = ['jackal', 'hill orc', 'gnome lord', 'giant rat', 'hobgoblin', 'coyote', 'newt', 'kobold', 'sewer rat', 'gecko'];
const TRAPS = ['bear trap', 'web', 'rust trap', 'pit', 'spiked pit', 'squeaky board', 'magic trap', 'anti-magic field', 'sleeping gas trap', 'fire trap', 'statue trap',
    'rolling boulder trap', 'teleportation trap', 'level teleporter', 'polymorph trap', 'trap door', 'hole', 'land mine', 'dart trap', 'arrow trap', 'falling rock trap'];
const TERRAIN = ['pool', 'moat', 'lava', 'ice', 'fountain', 'sink', 'throne', 'altar', 'grave', 'tree', 'iron bars', 'cloud', 'water'];
const ARTIFACTS = ['the Orb of Detection', 'the Heart of Ahriman', 'the Sceptre of Might', 'the Staff of Aesculapius', 'the Magic Mirror of Merlin', 'the Eyes of the Overworld',
    'the Mitre of Holiness', 'the Longbow of Diana', 'the Master Key of Thievery', 'the Orb of Fate', 'the Eye of the Aethiopica', 'the Yendorian Express Card', 'the Platinum Yendorian Express Card'];
const GEMS = ['ruby', 'emerald', 'worthless piece of green glass', 'diamond', 'flint stone', 'luckstone', 'loadstone', 'touchstone', 'sapphire', 'jade'];
const NAME_TEXT = ['Fluffy', 'stash', 'x', 'Sting', 'keep', 'here be dragons', 'Ralph', 'B'];

const b11s = (bot, k) => { bot.stats.b11 ??= {}; bot.stats.b11[k] = (bot.stats.b11[k] || 0) + 1; };
const line = (s) => [...s, '\n'];

export function install(Bot) {
    const P = Bot.prototype;

    // ---------------------------------------------------------------- hooks
    const buildAgenda7 = P.buildAgenda7;
    P.buildAgenda7 = function buildAgenda11w() { return RC_OPTION_FAMILIES.has(this.mode) ? this.buildAgenda11() : buildAgenda7.call(this); };
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda11w(st, rows, hx, hy, top, done) {
        if (st.b11) return this.runAgenda11(st, rows, hx, hy, top, done);
        return runAgenda7.call(this, st, rows, hx, hy, top, done);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt11w(t) { const k = RC_OPTION_FAMILIES.has(this.mode) ? this.prompt11(t) : null; return k != null ? k : prompt7.call(this, t); };
    const menu7 = P.menu7;
    P.menu7 = function menu11w(rows, all) { const k = RC_OPTION_FAMILIES.has(this.mode) ? this.menu11(rows, all) : null; return k != null ? k : menu7.call(this, rows, all); };
    const modeAction7 = P.modeAction7;
    P.modeAction7 = function modeAction11w(rows, hx, hy, top, s, info) {
        if (RC_OPTION_FAMILIES.has(this.mode)) return this.modeAction11(rows, hx, hy, top, s, info);
        return modeAction7.call(this, rows, hx, hy, top, s, info);
    };
    const chooseStairs0 = P.chooseStairs0;
    P.chooseStairs0 = function chooseStairs11(...a) {
        if (RC_OPTION_FAMILIES.has(this.mode) && this.noStairs) return null;
        return chooseStairs0.apply(this, a);
    };
    const onNewLevel = P.onNewLevel;
    P.onNewLevel = function onNewLevel11(s, prev, now) {
        if (RC_OPTION_FAMILIES.has(this.mode) && this.chance(0.6)) return '\x06';
        return onNewLevel.call(this, s, prev, now);
    };
    // Free play keeps what a probe set up (rings of levitation, blindfolds).
    const PROTECT = /levitation|blindfold|towel|saddle|polymorph control|unchanging|leash|iron ball|heavy iron/u;
    const useInv = P.useInv;
    P.useInv = function useInv11(...a) {
        if (!RC_OPTION_FAMILIES.has(this.mode)) return useInv.apply(this, a);
        const saved = this.inv;
        this.inv = new Map([...saved].filter(([, v]) => !PROTECT.test(v.name)));
        try { return useInv.apply(this, a); } finally { this.inv = saved; }
    };

    // ---------------------------------------------------------------- agenda
    P.buildAgenda11 = function buildAgenda11() {
        const a = []; const o = this.opts; const R = this.rng;
        this.marks = []; this.stats.b8 = {}; this.stats.b9 = {}; this.stats.b10 = {}; this.stats.b11 = {};
        let tagN = 0;
        const tag = () => `u${tagN++}`;
        const wish = (text) => { const t = tag(); a.push({ k: 'wish', text, tag: t }); return t; };
        const use = (key, t, extra = {}) => a.push(extra.dir === 'wall' || extra.dir === 'back' || extra.dir === '>' ? { k: 'use8', b8: true, key, tag: t, ...extra } : { k: 'use', key, tag: t, ...extra });
        const ext = (name, extra = {}) => a.push({ k: 'ext', name, ...extra });
        const step = (k, extra = {}) => a.push({ k, b11: true, ...extra });
        const step8 = (k, extra = {}) => a.push({ k, b8: true, ...extra });
        const create = (text) => a.push({ k: 'create', text });
        const fight = (n) => a.push({ k: 'fight', n });
        const wait = (n) => a.push({ k: 'wait', n });
        const stepOff = () => a.push({ k: 'stepOff' });
        const stepBack = () => step8('stepBack8');
        const port = (dest) => { a.push(typeof dest === 'number' ? { k: 'levelport', num: dest } : { k: 'levelport', name: dest }); a.push({ k: 'map' }); };
        const intrinsic = (name, count) => a.push({ k: 'intrinsic', name, count });
        const poly = (text) => a.push({ k: 'poly', text });
        const play = (n, stairs = false) => step('play', { n, stairs });
        // Raw keys; ans: [{re, keys}] answers prompts, mans: [{re, item}]
        // picks menu rows, both for the prompts and menus these keys open.
        const keys = (ks, ans = [], mans = [], extra = {}) => step('keys', { keys: ks, ans, mans, ...extra });
        const xcmd = (name, ans = [], mans = [], extra = {}) => keys(['#', ...name, '\n'], ans, mans, extra);
        const optSet = (name, value, full = true) => step('optSet', { name, value, full });
        const K = { a, wish, use, ext, step, step8, create, fight, wait, stepOff, stepBack, port, intrinsic, poly, play, keys, xcmd, optSet, tag, R };
        if (o.afterRestore) {
            for (let i = 0; i < (o.hist || 1); i++) step8('key8', { keys: ['\x10'] });
            if (this.chance(0.5)) step8('key8', { keys: ['i'] });
            if (this.chance(0.3)) step8('key8', { keys: [this.pick(['\x18', ':', '\x0f'])] });
        }
        if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
        if (o.armor) { const t = wish(o.armor); use('W', t); }
        if (o.dest != null) port(o.dest);
        if (o.before) play(o.before);
        if (this.mode === 'bonesodd') this.bones11(K);
        const probes = o.probes || [];
        for (const p of probes) {
            if (this.chance(0.7)) stepOff();
            this.probe11(p, K);
            if (o.between) play(R.range(o.between[0], o.between[1]));
        }
        if (o.saveAfter) step('saveNow');
        play(1e6, true);
        return a;
    };

    // Bones (bones.c savebones(), getbones()): a hero who dies in an odd
    // state on the bones level, then a new game there (batch 8's bones
    // steps: home, toStairs, dieFlag, takeHits, getBonesCheck, pile, pickAll).
    P.bones11 = function bones11(K) {
        const { a, wish, use, step8, create, wait, stepOff, stepBack, intrinsic, poly, R } = K;
        const o = this.opts; const pick = (x) => this.pick(x);
        step8('home');
        const kitArgs = { a, wish, use, ext: K.ext, step: step8, create, fight: K.fight, wait, stepOff, port: K.port, tag: K.tag };
        if (o.role !== 'die') {
            step8('getBonesCheck');
            if (this.chance(0.5)) { const t = wish('blessed potion of object detection'); use('q', t); }
            if (o.stairs && this.chance(0.5)) { a.push({ k: 'map' }); step8('toStairs', { sym: o.stairs }); } else step8('pile', { tries: 40 });
            K.fight(R.range(2, 6));
            step8('pickAll');
            return;
        }
        if (o.stairs) { a.push({ k: 'map' }); step8('toStairs', { sym: o.stairs }); }
        switch (o.deathState) {
        case 'poly': poly(pick(['vampire bat', 'gnome lord', 'hill giant', 'xorn', 'dog', 'imp', 'owlbear', 'red dragon', 'mind flayer', 'iron golem', 'purple worm'])); break;
        case 'ride': create('tame saddled pony'); a.push({ k: 'ride', glyph: 'u', tries: 30 }); break;
        case 'engulfed': create(pick(ENGULFERS)); K.step('waitFor', { re: /engulfs you|swallows you|You are engulfed/u, n: 12, stat: 'engulfed' }); break;
        case 'punished': { const t = wish('cursed scroll of punishment'); use('r', t); break; }
        case 'lit': { const t = wish(pick(['oil lamp', 'brass lantern', '3 wax candles', 'magic lamp'])); use('a', t); if (this.chance(0.5)) { const c = wish('lit candelabrum'); } break; }
        case 'pets': for (let i = 0; i < R.range(2, 4); i++) create(`tame ${pick(['kitten', 'little dog', 'pony', 'gnome', 'hill orc', 'dingo', 'imp'])}`); break;
        case 'halluc': intrinsic('hallucinating', 60); break;
        case 'lev': { const t = wish('ring of levitation'); use('P', t); break; }
        case 'trapped': stepOff(); wish(pick(['bear trap', 'web', 'pit'])); stepBack(); break;
        case 'invisible': { const t = wish('potion of invisibility'); use('q', t); break; }
        default: break;
        }
        if (o.death === 'digest') { step8('dieFlag'); create('purple worm'); create('purple worm'); step8('takeHits', { n: 40 }); this.deathKit('wod', kitArgs); }
        else this.deathKit(o.death || 'wod', kitArgs);
    };

    // ---------------------------------------------------------------- probes
    P.probe11 = function probe11(p, K) {
        const { a, wish, use, ext, step, step8, create, fight, wait, stepOff, stepBack, port, intrinsic, poly, play, keys, xcmd, optSet, R } = K;
        const pick = (x) => this.pick(x);
        const mon = (n = 1) => { for (let i = 0; i < n; i++) create(pick(FIGHT)); };
        b11s(this, `probe:${p.k}`);
        switch (p.k) {
        // ---- options changed in play (options.c doset(), doset_simple())
        case 'opt': optSet(p.name, p.value, p.full !== false); if (p.then) for (const k of p.then) step8('key8', { keys: [k] }); break;
        // ---- extended commands
        case 'terrain': xcmd('terrain', [], [{ re: /View which\?|known map|levltyp|Terrain/u, item: new RegExp(p.item || 'known map', 'u') }]); break;
        case 'overview': {
            if (p.annotate) xcmd('annotate', [{ re: /annotat|call this|What do you want to/u, keys: line(pick(NAME_TEXT)) }]);
            keys([this.chance(0.5) ? '\x0f' : '#', ...(this.lastKeysCtrl ? [] : [])].flatMap((k) => (k === '#' ? ['#', ...'overview', '\n'] : [k])));
            break;
        }
        case 'annotate': xcmd('annotate', [{ re: /annotat|call this|What do you want to|Replace/u, keys: line(p.text || pick(NAME_TEXT)) }, { re: /Replace annotation/u, keys: ['y'] }]); break;
        case 'adjust': {
            const t = wish(p.what || pick(['7 daggers', '5 darts', '3 potions of water', '4 apples', '6 arrows', '2 scrolls of light']));
            const to = pick([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']);
            const cnt = p.split ? String(R.range(1, 3)) : '';
            keys(['#', ...'adjust', '\n'], [
                { re: /What do you want to adjust\?/u, keys: (bot) => [...cnt, bot.tagged[t] || 'a'] },
                { re: /Adjust letter to what|to what \[/u, keys: [to] },
            ]);
            break;
        }
        case 'name': {
            // cmd.c docallcmd(): the #name menu's rows.
            const row = p.row || pick(['a monster', 'particular object', 'type of an object in inventory', 'type of an object upon the floor', 'type of an object on discoveries', 'annotation', 'dungeon level', 'the fruit']);
            if (/monster/u.test(row)) create(`peaceful ${pick(['gnome', 'dwarf', 'hobbit', 'kitten', 'pony'])}`);
            if (/particular|inventory/u.test(row)) wish(pick(['elven dagger', 'crystal ball', 'oak wand', 'ruby ring', 'scroll labeled FOOBIE BLETCH', 'murky potion']));
            if (/floor/u.test(row)) { const t = wish(pick(['oak wand', 'scroll labeled ZELGO MER', 'murky potion'])); step8('dropTag', { tag: t, kind: 'obj' }); }
            const txt = pick(NAME_TEXT);
            xcmd('name', [
                { re: /What do you want to (?:name|call)|Call (?:a|an|the)|What do you want to annotate|annotat/u, keys: line(txt) },
                { re: /Replace annotation|Replace/u, keys: ['y'] },
            ], [{ re: /What do you want to name\?|What would you like to name/u, item: new RegExp(row, 'u') }], { getpos: ['m', '.'] });
            break;
        }
        case 'turn': create(pick(UNDEAD)); create(pick(UNDEAD)); ext('turn'); wait(3); fight(4); break;
        case 'invoke': {
            const t = wish(p.what || pick([...ARTIFACTS, 'crystal ball', 'magic lamp', 'Excalibur', 'Magicbane', 'Bell of Opening', 'Candelabrum of Invocation']));
            ext('invoke', { tag: t });
            if (this.chance(0.5)) ext('invoke', { tag: t });
            break;
        }
        case 'rub': {
            if (this.chance(0.5)) { const s = wish(pick(['touchstone', 'blessed touchstone', 'cursed touchstone'])); const g = wish(pick(GEMS)); ext('rub', { tag: s, tag2: g }); if (this.chance(0.5)) { const g2 = wish(pick(GEMS)); ext('rub', { tag: s, tag2: g2 }); } }
            else { const l = wish(pick(['blessed magic lamp', 'magic lamp', 'oil lamp', 'brass lantern', 'cursed magic lamp'])); ext('rub', { tag: l }); ext('rub', { tag: l }); }
            break;
        }
        case 'force': {
            const w = wish(pick(['dagger', 'mace', 'long sword', 'club', 'orcish dagger', 'war hammer', 'cursed dagger']));
            use('w', w);
            const b = wish(pick(['locked large box', 'locked chest', 'large box', 'locked chest']));
            step8('dropTag', { tag: b, kind: 'obj' });
            for (let i = 0; i < R.range(1, 3); i++) xcmd('force', [{ re: /There is .* here; force its lock\?|force its lock/u, keys: ['y'] }]);
            break;
        }
        case 'tip': {
            const c = wish(pick(['bag of tricks', 'horn of plenty', 'sack', 'bag of holding', 'cursed bag of holding', 'oilskin sack', 'large box', 'ice box']));
            const s = wish(pick(['3 potions of water', '5 rocks', '2 scrolls of light', '4 eggs', 'cream pie']));
            step8('putIn', { tag: c, tag2: s });
            if (this.chance(0.4)) { intrinsic('levitation', R.range(20, 40)); }
            ext('tip', { tag: c });
            if (this.chance(0.5)) { step8('dropTag', { tag: c, kind: 'obj' }); xcmd('tip', [{ re: /tip it\?|There is .* here; tip/u, keys: ['y'] }]); }
            break;
        }
        case 'wipe': {
            const pie = wish('cream pie');
            use('a', pie, { dir: '.' });
            if (this.chance(0.5)) { const g = wish('can of grease'); use('a', g); }
            ext('wipe'); ext('wipe');
            break;
        }
        case 'sit': {
            const what = p.what || pick([...TERRAIN, ...TRAPS.slice(0, 12)]);
            stepOff();
            if (/pool|moat|lava|water/u.test(what)) { intrinsic('levitation', R.range(15, 30)); if (/lava/u.test(what)) intrinsic('fire resistance', 0); }
            wish(what);
            if (!/pool|moat|lava|water|tree|iron bars/u.test(what)) { /* standing on it */ }
            if (this.chance(0.3)) { const t = wish(pick(['cockatrice corpse', 'egg', 'boulder', '20 gold pieces'])); step8('dropTag', { tag: t, kind: 'obj' }); }
            ext('sit'); if (this.chance(0.5)) ext('sit');
            break;
        }
        case 'pray': {
            switch (p.how || pick(['twice', 'undead', 'engulfed', 'gehennom', 'crossaltar', 'lowluck', 'polyd'])) {
            case 'twice': keys(['#', ...'pray', '\n']); wait(3); keys(['#', ...'pray', '\n']); break;
            case 'undead': poly(pick(['vampire', 'wraith', 'ghoul', 'human zombie', 'lich'])); keys(['#', ...'pray', '\n']); break;
            case 'engulfed': create(pick(ENGULFERS)); wait(4); keys(['#', ...'pray', '\n']); break;
            case 'gehennom': port('valley'); keys(['#', ...'pray', '\n']); break;
            case 'crossaltar': wish(pick(['chaotic altar', 'lawful altar', 'neutral altar'])); keys(['#', ...'pray', '\n']); break;
            case 'lowluck': { const m = wish('mirror'); use('a', m, { dir: '.' }); intrinsic('hallucinating', 20); keys(['#', ...'pray', '\n']); break; }
            default: poly(pick(['dog', 'gnome lord', 'xorn', 'red dragon'])); keys(['#', ...'pray', '\n']); break;
            }
            break;
        }
        case 'infocmd': keys(p.keys || pick([['#', ...'conduct', '\n'], ['#', ...'achievements', '\n'], ['#', ...'vanquished', '\n'], ['#', ...'genocided', '\n'], ['#', ...'known', '\n'], ['`'], ['#', ...'chronicle', '\n'], ['#', ...'version', '\n'], ['#', ...'versionshort', '\n'], ['#', ...'attributes', '\n'], ['\x18'], ['#', ...'seeall', '\n'], ['#', ...'herecmdmenu', '\n'], ['#', ...'therecmdmenu', '\n'], ['#', ...'saveoptions', '\n'], ['#', ...'exploremode', '\n'], ['#', ...'retravel', '\n'], ['#', ...'showgold', '\n'], ['#', ...'showspells', '\n'], ['#', ...'showtrap', '\n'], ['#', ...'sounds', '\n'], ['#', ...'perminv', '\n'], ['#', ...'repeat', '\n'], ['#', ...'history', '\n']]), [{ re: /Overwrite|really|Are you sure|Do you want/u, keys: [pick(['y', 'n'])] }]); break;
        case 'chat': create(p.who || pick(['peaceful watchman', 'peaceful nurse', 'peaceful gnome', 'peaceful dwarf', 'peaceful hobbit', 'peaceful elf', 'peaceful soldier', 'peaceful priest', 'peaceful kitten', 'peaceful pony', 'peaceful leprechaun', 'peaceful dingo', 'peaceful shopkeeper'])); a.push({ k: 'ext', name: 'chat', dir: 'mon' }); break;
        case 'monster': poly(p.form); for (let i = 0; i < R.range(1, 3); i++) { if (this.chance(0.6)) create(pick(FIGHT)); a.push({ k: 'monster' }); wait(2); } break;
        // ---- unusual hero states (hack.c, trap.c, mhitu.c)
        case 'state': this.state11(p, K); break;
        // ---- polymorphed into odd forms, then ordinary actions
        case 'polyform': {
            poly(p.form);
            for (const act of p.acts || []) this.act11(act, K);
            break;
        }
        // ---- terrain and floor effects (do.c flooreffects(), dropx())
        case 'floor': this.floor11(p, K); break;
        // ---- traps
        case 'trap': this.trap11(p, K); break;
        // ---- menus and prompts
        case 'menu': keys(p.keys, p.ans || [], p.mans || []); break;
        // ---- debug-mode commands (wizcmds.c)
        case 'wiz': keys(['#', ...p.cmd, '\n'], p.ans || [{ re: /\[yn/u, keys: [pick(['y', 'n'])] }, { re: /What|Which|Enter|Type/u, keys: line(p.text || pick(['x', 'a', '1', 'newt'])) }], p.mans || [{ re: /./u, item: /./u }]); break;
        // ---- help and look commands (pager.c)
        case 'help': keys(p.keys, p.ans || [], p.mans || [], { getpos: p.getpos }); break;
        // ---- monsters doing unusual things
        case 'mons': this.mons11(p, K); break;
        case 'raw': keys(p.keys, p.ans || [], p.mans || [], { getpos: p.getpos }); break;
        // ---- every object class used every way (itemsweep)
        case 'item': this.item11(p, K); break;
        // ---- special levels by the debug level menu (sp_lev.c, dat/*.lua)
        case 'level': port(p.name); for (const act of p.acts || []) this.act11(act, K); break;
        // ---- every monster species met every way (bestiary)
        case 'beast': this.beast11(p, K); break;
        default: break;
        }
    };

    // One object used one way: wands zapped, engraved or broken; scrolls
    // read plain, confused or blind; potions quaffed, thrown or dipped;
    // rings and amulets worn; tools applied; books read and cast; corpses
    // and food eaten.
    P.item11 = function item11(p, K) {
        const { a, wish, use, ext, step8, create, fight, wait, intrinsic, keys, xcmd, R } = K;
        const pick = (x) => this.pick(x);
        const buc = p.buc || '';
        const near = () => { if (this.chance(0.6)) create(pick(FIGHT)); };
        switch (p.cls) {
        case 'WAND': {
            const t = wish(`${buc}wand of ${p.name}`);
            if (p.how === 'engrave') a.push({ k: 'engrave', b8: true, tag: t, text: pick(['Elbereth', 'x', 'ad aerarium']) });
            else if (p.how === 'break') keys((bot) => ['a', bot.tagged[t] || 'a'], [{ re: /really (?:sure|want) to break|Break it\?/u, keys: ['y'] }]);
            else { near(); a.push({ k: 'use', key: 'z', tag: t, dir: p.how === 'self' ? '.' : p.how === 'down' ? '>' : p.how === 'up' ? '<' : p.how === 'mon' ? 'mon' : 'rand' }); }
            break;
        }
        case 'SCROLL': {
            const t = wish(`${buc}scroll of ${p.name}`);
            if (p.how === 'confused') intrinsic('confused', R.range(8, 15));
            if (p.how === 'blind') intrinsic('blinded', R.range(8, 15));
            if (p.how === 'halluc') intrinsic('hallucinating', R.range(8, 15));
            near();
            use('r', t);
            break;
        }
        case 'POTION': {
            const t = wish(`${buc}potion of ${p.name}`);
            if (p.how === 'throw') { create(pick(FIGHT)); a.push({ k: 'use', key: 't', tag: t, dir: 'mon' }); }
            else if (p.how === 'dip') { const o = wish(pick(['dagger', 'scroll of light', 'potion of water', 'elven cloak', 'long sword', 'apple', 'unicorn horn', 'ring of adornment'])); a.push({ k: 'ext', name: 'dip', tag: o, tag2: t }); }
            else if (p.how === 'kick') { step8('dropTag', { tag: t, kind: 'obj' }); a.push({ k: 'stepOff' }); a.push({ k: 'kickBack' }); }
            else { if (p.how === 'halluc') intrinsic('hallucinating', 10); use('q', t); }
            break;
        }
        case 'RING': case 'AMULET': {
            const t = wish(p.cls === 'RING' ? `${buc}ring of ${p.name}` : `${buc}${p.name}`);
            use('P', t); wait(R.range(3, 12)); near(); fight(2);
            if (this.chance(0.6)) use('R', t);
            break;
        }
        case 'TOOL': case 'CONTAINER': case 'WEPTOOL': {
            const t = wish(`${buc}${p.name}`);
            near();
            if (p.how === 'rub') ext('rub', { tag: t });
            else if (p.how === 'invoke') ext('invoke', { tag: t });
            else if (p.how === 'drop') { step8('dropTag', { tag: t, kind: 'obj' }); keys([',']); }
            else { a.push({ k: 'use', key: 'a', tag: t, dir: p.how === 'self' ? '.' : p.how === 'down' ? '>' : 'mon' }); if (this.chance(0.4)) a.push({ k: 'use', key: 'a', tag: t, dir: 'rand' }); }
            break;
        }
        case 'SPELL': {
            const t = wish(`blessed spellbook of ${p.name}`);
            use('r', t);
            near();
            const nm = p.name;
            keys(['Z'], [], [{ re: /Choose which spell/u, item: new RegExp(`^${nm.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'u'), confirm: false }]);
            break;
        }
        case 'FOOD': {
            const t = wish(`${buc}${p.name}`);
            if (p.how === 'interrupt') { create(pick(FIGHT)); }
            use('e', t);
            if (p.how === 'interrupt') use('e', t);
            break;
        }
        default: break;
        }
    };

    // One monster species, met one way.
    P.beast11 = function beast11(p, K) {
        const { a, wish, use, create, fight, wait, keys, R } = K;
        const pick = (x) => this.pick(x);
        const pre = p.how === 'peaceful' ? 'peaceful ' : p.how === 'tame' ? 'tame ' : '';
        create(`${pre}${p.mon}`);
        if (this.chance(0.3)) create(`${pre}${p.mon}`);
        switch (p.how) {
        case 'fight': fight(R.range(3, 8)); break;
        case 'letHit': wait(R.range(4, 10)); break;
        case 'zap': { const t = wish(`wand of ${pick(['striking', 'sleep', 'fire', 'cold', 'lightning', 'magic missile', 'slow monster', 'speed monster', 'polymorph', 'cancellation', 'teleportation', 'make invisible', 'probing', 'undead turning', 'opening', 'locking', 'digging', 'death'])}`); a.push({ k: 'use', key: 'z', tag: t, dir: 'mon' }); fight(3); break; }
        case 'throw': { const t = wish(pick(['6 daggers', '5 darts', '3 cream pies', '2 potions of blindness', '3 eggs', '4 rocks', '2 potions of sleeping', '5 elven arrows'])); a.push({ k: 'use', key: 't', tag: t, dir: 'mon' }); a.push({ k: 'use', key: 't', tag: t, dir: 'mon' }); fight(3); break; }
        case 'chat': a.push({ k: 'ext', name: 'chat', dir: 'mon' }); wait(2); fight(3); break;
        case 'tame': wait(R.range(3, 8)); a.push({ k: 'key', key: 'h', dir: 'mon' }); break;
        case 'peaceful': a.push({ k: 'ext', name: 'chat', dir: 'mon' }); a.push({ k: 'key', key: 'F', after: null, dir: 'mon' }); fight(3); break;
        case 'scroll': { const t = wish(pick(['scroll of taming', 'scroll of scare monster', 'scroll of create monster', 'scroll of fire', 'scroll of earth', 'scroll of stinking cloud', 'scroll of light'])); use('r', t); fight(3); break; }
        case 'apply': { const t = wish(pick(['expensive camera', 'mirror', 'tooled horn', 'bugle', 'magic whistle', 'stethoscope', 'bullwhip', 'leash', 'figurine of a kitten', 'magic flute', 'wooden harp', 'drum of earthquake', 'crystal ball'])); a.push({ k: 'use', key: 'a', tag: t, dir: 'mon' }); fight(3); break; }
        default: fight(4); break;
        }
        if (this.chance(0.7)) a.push({ k: 'wizkill', b8: true, n: 3 });
    };

    // A hero state, then a few ordinary actions in it.
    P.state11 = function state11(p, K) {
        const { a, wish, use, create, wait, stepOff, stepBack, intrinsic, poly, keys, R } = K;
        const pick = (x) => this.pick(x);
        switch (p.state) {
        case 'engulfed': create(pick(ENGULFERS)); create(pick(ENGULFERS)); K.step('waitFor', { re: /engulfs you|swallows you|You are engulfed|totally engulfed|whirls you around|It engulfs you|You are swallowed/u, n: 14, stat: 'engulfed' }); break;
        case 'held': create(pick(HOLDERS)); K.step('waitFor', { re: /sticks to you|grabs you|swings itself around you|You are being crushed|being held|stuck to/u, n: 12, stat: 'held' }); break;
        case 'beartrap': stepOff(); wish('bear trap'); stepBack(); break;
        case 'web': stepOff(); wish('web'); stepBack(); break;
        case 'pit': stepOff(); wish(pick(['pit', 'spiked pit'])); stepBack(); break;
        case 'blind': if (this.chance(0.5)) { const t = wish(pick(['blindfold', 'towel'])); use('P', t); } else intrinsic('blinded', R.range(40, 80)); break;
        case 'halluc': intrinsic('hallucinating', R.range(40, 90)); break;
        case 'lev': if (this.chance(0.5)) { const t = wish(pick(['ring of levitation', 'cursed ring of levitation'])); use('P', t); } else { const t = wish(pick(['potion of levitation', 'blessed potion of levitation', 'cursed potion of levitation'])); use('q', t); } break;
        case 'confused': intrinsic(pick(['confused', 'stunned']), R.range(20, 40)); break;
        case 'punished': { const t = wish('cursed scroll of punishment'); use('r', t); break; }
        case 'buried': { const t = wish('scroll of earth'); use('r', t); break; }
        case 'underwater': { stepOff(); wish('pool'); const t = wish('amulet of magical breathing'); use('P', t); stepBack(); break; }
        case 'slimed': create('green slime'); K.fight(4); break;
        case 'stoning': { create(pick(['chickatrice', 'cockatrice'])); K.fight(4); break; }
        case 'fumbling': intrinsic(pick(['fumbling', 'wounded legs', 'slippery fingers', 'glib']), R.range(20, 40)); break;
        case 'invisible': { const t = wish('potion of invisibility'); use('q', t); break; }
        case 'stuckpoly': poly(pick(['lichen', 'giant mimic'])); create(pick(FIGHT)); K.fight(3); break;
        default: break;
        }
        for (const act of p.acts || []) this.act11(act, K);
    };

    // One ordinary action (used in odd states and forms).
    P.act11 = function act11(act, K) {
        const { a, wish, use, ext, create, fight, wait, stepOff, keys, xcmd, R } = K;
        const pick = (x) => this.pick(x);
        const dir = () => this.randDir();
        b11s(this, `act:${act}`);
        switch (act) {
        case 'move': for (let i = 0; i < R.range(3, 6); i++) keys((bot) => [bot.randDir()]); break;
        case 'Fall': for (const d of [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) keys((bot) => ['F', bot.dirKey(...d)]); break;
        case 'walls': a.push({ k: 'wallWalk', b11: true, n: R.range(2, 5) }); break;
        case 'run': keys([pick(['H', 'J', 'K', 'L', 'Y', 'U', 'B', 'N'])]); break;
        case 'travel': keys(['_'], [], [], { getpos: [pick(['<', '>', '_', 'm', 'o', 'd'])], then: '.' }); break;
        case 'drop': { const t = wish(pick(['dagger', 'rock', 'apple', '3 darts', 'scroll of light', 'potion of water'])); use('d', t); break; }
        case 'dropmulti': { wish('2 apples'); wish('dagger'); keys(['D'], [], [{ re: /Drop what type|What would you like to drop/u, item: /All types|Auto-select every/u, confirm: true }]); break; }
        case 'pickup': { const t = wish(pick(['dagger', 'apple', 'rock', '5 gold pieces'])); K.step8('dropTag', { tag: t, kind: 'obj' }); keys([',']); break; }
        case 'throw': { const t = wish(pick(['dagger', '3 darts', 'apple', 'rock', 'egg', 'potion of water', 'cream pie'])); a.push({ k: 'use', key: 't', tag: t, dir: 'rand' }); break; }
        case 'fire': { const t = wish(pick(['5 darts', '6 daggers'])); a.push({ k: 'use', key: 'Q', tag: t }); keys((bot) => ['f', bot.randDir()]); break; }
        case 'eat': { const t = wish(pick(['apple', 'food ration', 'lichen corpse', 'tin', 'fortune cookie', 'egg', 'cram ration'])); use('e', t); break; }
        case 'quaff': { const t = wish(pick(['potion of water', 'potion of see invisible', 'potion of confusion', 'potion of sleeping', 'potion of booze', 'potion of fruit juice'])); use('q', t); break; }
        case 'read': { const t = wish(pick(['scroll of light', 'scroll of identify', 'scroll of teleportation', 'scroll of gold detection', 'scroll of magic mapping', 'scroll of fire', 'scroll of food detection', 'scroll of remove curse', 'scroll of create monster', 'scroll of enchant weapon', 'scroll of scare monster', 'scroll of earth', 'scroll of taming'])); use('r', t); break; }
        case 'zap': { const t = wish(pick(['wand of striking', 'wand of digging', 'wand of light', 'wand of cold', 'wand of fire', 'wand of sleep', 'wand of locking', 'wand of opening', 'wand of make invisible', 'wand of slow monster', 'wand of teleportation', 'wand of create monster', 'wand of secret door detection', 'wand of enlightenment'])); a.push({ k: 'use', key: 'z', tag: t, dir: pick(['rand', '.', '>', '<', 'rand']) }); break; }
        case 'apply': { const t = wish(pick(['tooled horn', 'bugle', 'wooden flute', 'expensive camera', 'mirror', 'stethoscope', 'tin whistle', 'magic whistle', 'crystal ball', 'oil lamp', 'pick-axe', 'bullwhip', 'unicorn horn', 'leash', 'towel', 'blindfold', 'drum of earthquake', 'figurine of a kitten', 'land mine', 'can of grease'])); a.push({ k: 'use', key: 'a', tag: t, dir: 'rand' }); break; }
        case 'wear': { const t = wish(pick(['elven cloak', 'leather armor', 'pair of leather gloves', 'pair of low boots', 'orcish helm', 'small shield', 'ring mail', 'hawaiian shirt'])); use('W', t); break; }
        case 'puton': { const t = wish(pick(['ring of adornment', 'ring of protection', 'amulet of ESP', 'ring of see invisible', 'blindfold', 'lenses'])); use('P', t); break; }
        case 'wield': { const t = wish(pick(['long sword', 'dagger', 'two-handed sword', 'bow', 'pick-axe', 'aklys', 'cockatrice corpse'])); use('w', t); break; }
        case 'engrave': a.push({ k: 'engrave', b8: true, tag: null, text: pick(['Elbereth', 'x', 'hello']) }); break;
        case 'search': wait(R.range(3, 10)); break;
        case 'look': keys([':']); break;
        case 'farlook': keys([';'], [], [], { getpos: [pick(['m', 'o', '<', '>', '@', 'd', 'x', 'a', 't'])], then: '.' }); break;
        case 'whatis': keys(['/'], [{ re: /Specify|What do you want to identify|type/u, keys: [pick(['m', 'M', 'o', 'O', 'd', '/', 'y', 'a', 't', '^', '>', '<'])] }], [{ re: /What do you want to look at|Specify/u, item: /./u }], { getpos: ['m', '.'] }); break;
        case 'kick': keys((bot) => ['\x04', bot.randDir()]); break;
        case 'open': keys((bot) => ['o', bot.randDir()]); break;
        case 'close': keys((bot) => ['c', bot.randDir()]); break;
        case 'fight': create(pick(FIGHT)); fight(R.range(3, 6)); break;
        case 'chat': a.push({ k: 'ext', name: 'chat', dir: 'rand' }); break;
        case 'pray': keys(['#', ...'pray', '\n']); break;
        case 'monster': a.push({ k: 'monster' }); break;
        case 'sit': ext('sit'); break;
        case 'down': keys(['>']); break;
        case 'up': keys(['<']); break;
        case 'tele': keys((bot) => ['\x14', bot.randDir(), bot.randDir(), '.']); break;
        case 'cast': { const t = wish(pick(['blessed spellbook of force bolt', 'blessed spellbook of light', 'blessed spellbook of detect monsters', 'blessed spellbook of healing', 'blessed spellbook of sleep', 'blessed spellbook of jumping'])); use('r', t); K.a.push({ k: 'castOne', b9: true, idx: 0 }); break; }
        case 'dip': { const t = wish(pick(['dagger', 'potion of water', 'scroll of light'])); const p2 = wish(pick(['potion of water', 'holy water', 'unholy water', 'potion of oil', 'potion of acid'])); a.push({ k: 'ext', name: 'dip', tag: t, tag2: p2 }); break; }
        case 'inv': keys(['i']); break;
        case 'loot': { const b = wish(pick(['large box', 'sack', 'chest'])); K.step8('dropTag', { tag: b, kind: 'obj' }); xcmd('loot', [{ re: /loot it\?|There is .* here; loot/u, keys: ['y'] }]); break; }
        case 'jump': { const t = wish('jumping boots'); use('W', t); a.push({ k: 'jump' }); break; }
        case 'swap': { create('tame kitten'); a.push({ k: 'key', key: 'h', dir: 'pet' }); break; }
        case 'force': { const b = wish('locked chest'); K.step8('dropTag', { tag: b, kind: 'obj' }); xcmd('force', [{ re: /force/u, keys: ['y'] }]); break; }
        case 'untrap': ext('untrap', { dir: 'rand' }); break;
        case 'ride': create('tame saddled pony'); a.push({ k: 'ride', glyph: 'u', tries: 20 }); break;
        default: break;
        }
    };

    // Terrain and objects on it: water, lava, traps and holes under objects.
    P.floor11 = function floor11(p, K) {
        const { a, wish, use, step8, create, wait, stepOff, stepBack, intrinsic, keys, xcmd, R } = K;
        const pick = (x) => this.pick(x);
        const what = p.what || pick(['pool', 'moat', 'lava', 'water', 'trap door', 'hole', 'pit', 'spiked pit', 'altar', 'sink', 'fountain', 'ice', 'magic portal', 'level teleporter', 'teleportation trap', 'web', 'bear trap', 'land mine', 'squeaky board', 'grave', 'throne']);
        const obj = () => wish(pick(['dagger', 'rock', 'boulder', 'apple', '3 darts', 'scroll of light', 'potion of water', 'iron chain', 'egg', 'cream pie', 'heavy iron ball', 'ice box', 'large box', 'glob of gray ooze', 'tallow candle', 'lit oil lamp', 'figurine of a kitten', 'statue of a gnome', 'cockatrice corpse', 'lichen corpse', 'ring of levitation', 'blindfold', 'wand of striking', '50 gold pieces', 'crystal ball']));
        switch (p.how || pick(['dropOn', 'throwInto', 'kickInto', 'levDrop', 'boulderPush', 'digDown', 'freeze', 'zapDown', 'explode', 'polyDrop'])) {
        case 'dropOn': { // stand on it, then drop things
            stepOff();
            if (/pool|moat|lava|water|hole|trap door/u.test(what)) { intrinsic('levitation', R.range(20, 40)); if (/lava/u.test(what)) intrinsic('fire resistance', 0); }
            wish(what);
            for (let i = 0; i < R.range(1, 3); i++) { const t = obj(); use('d', t); }
            if (this.chance(0.5)) keys(['D'], [], [{ re: /Drop what type|What would you like to drop/u, item: /All types|Auto-select every/u, confirm: true }]);
            if (this.chance(0.4)) keys([',']);
            break;
        }
        case 'levDrop': { // levitate over it, drop, then come down
            const r = wish('ring of levitation'); use('P', r); stepOff(); if (/lava/u.test(what)) intrinsic('fire resistance', 0); wish(what);
            for (let i = 0; i < R.range(1, 3); i++) { const t = obj(); use('d', t); }
            a.push({ k: 'key', key: 'R' }); wait(2); keys([',']);
            break;
        }
        case 'throwInto': stepOff(); wish(what); stepBack(); for (let i = 0; i < R.range(1, 3); i++) { const t = obj(); a.push({ k: 'use8', b8: true, key: 't', tag: t, dir: 'back' }); } break;
        case 'kickInto': { stepOff(); wish(what); stepBack(); const t = obj(); use('d', t); stepOff(); a.push({ k: 'kickBack' }); break; }
        case 'boulderPush': stepOff(); wish(what); stepBack(); stepOff(); wish('boulder'); a.push({ k: 'stepBack' }); a.push({ k: 'stepBack' }); a.push({ k: 'stepBack' }); break;
        case 'digDown': { stepOff(); wish(pick(['ice', 'moat', 'pool', 'grave', 'altar', 'fountain', 'throne', 'drawbridge'])); stepBack(); const t = wish(pick(['pick-axe', 'wand of digging', 'dwarvish mattock'])); a.push({ k: 'use8', b8: true, key: null, tag: t, dir: 'back' }); a.push({ k: 'use8', b8: true, key: null, tag: t, dir: '>' }); break; }
        case 'freeze': { stepOff(); wish(pick(['pool', 'moat', 'lava', 'water', 'ice'])); stepBack(); const t = wish(pick(['wand of cold', 'wand of fire', 'wand of digging', 'wand of striking', 'frost horn', 'fire horn'])); a.push({ k: 'use8', b8: true, key: null, tag: t, dir: 'back' }); break; }
        case 'zapDown': { stepOff(); if (/pool|moat|lava|water/u.test(what)) intrinsic('levitation', R.range(20, 40)); wish(what); const t = obj(); use('d', t); const w = wish(pick(['wand of digging', 'wand of striking', 'wand of cold', 'wand of fire', 'wand of polymorph', 'wand of cancellation', 'wand of teleportation', 'wand of opening', 'wand of locking', 'wand of probing', 'wand of undead turning'])); a.push({ k: 'use8', b8: true, key: null, tag: w, dir: '>' }); break; }
        case 'explode': { stepOff(); wish(pick(['pool', 'moat', 'lava', 'water'])); stepBack(); for (let i = 0; i < 3; i++) { const t = obj(); use('d', t); } const ws = pick(['scroll of fire', 'wand of fire', 'potion of oil', 'wand of striking', 'wand of digging']); const w = wish(ws); if (/wand/u.test(ws)) a.push({ k: 'use8', b8: true, key: null, tag: w, dir: '>' }); else use(null, w); create(pick(['gas spore', 'gas spore', 'yellow light', 'flaming sphere'])); K.fight(4); break; }
        // dropgap: the floor effects behind do.c dropx()/dropz() and
        // flooreffects(): objects shipped down holes and trap doors
        // (dokick.c ship_object()), boulders into pools and lava
        // (do.c boulder_hits_pool()), drops while engulfed
        // (invent.c hold_another_object()).
        case 'shipHole': {
            if (this.chance(0.5)) K.poly(pick(['hill giant', 'titan', 'purple worm', 'mastodon', 'storm giant', 'ettin', 'iron golem']));
            else intrinsic('levitation', R.range(30, 60));
            stepOff(); wish(pick(['hole', 'trap door', 'hole']));
            for (let i = 0; i < R.range(2, 4); i++) { const t = obj(); a.push(this.chance(0.7) ? { k: 'use', key: 'd', tag: t } : { k: 'use', key: 't', tag: t, dir: '>' }); }
            if (this.chance(0.4)) keys(['D'], [], [{ re: /Drop what type|What would you like to drop/u, item: /All types|Auto-select every/u, confirm: true }]);
            break;
        }
        case 'throwHole': { stepOff(); wish(pick(['hole', 'trap door', 'level teleporter', 'teleportation trap', 'magic portal', 'pit'])); stepBack(); for (let i = 0; i < R.range(1, 3); i++) { const t = obj(); a.push({ k: 'use8', b8: true, key: 't', tag: t, dir: 'back' }); } break; }
        case 'kickHole': { stepOff(); wish(pick(['hole', 'trap door', 'pool', 'lava', 'moat'])); stepBack(); const t = obj(); use('d', t); stepOff(); a.push({ k: 'kickBack' }); a.push({ k: 'kickBack' }); break; }
        case 'digHole': { const t = wish(pick(['pick-axe', 'wand of digging', 'dwarvish mattock'])); for (let i = 0; i < R.range(1, 3); i++) { const o = obj(); use('d', o); } a.push({ k: 'use8', b8: true, key: null, tag: t, dir: '>' }); if (this.chance(0.5)) a.push({ k: 'use8', b8: true, key: null, tag: t, dir: '>' }); break; }
        case 'boulderPool': {
            K.poly(pick(['hill giant', 'stone giant', 'titan', 'storm giant', 'frost giant', 'fire giant']));
            const r = wish('ring of levitation'); use('P', r);
            stepOff(); if (/lava/u.test(what)) intrinsic('fire resistance', 0);
            wish(pick(['pool', 'moat', 'lava', 'water', 'pool', 'pit', 'hole']));
            for (let i = 0; i < R.range(1, 2); i++) { const b = wish('boulder'); use('d', b); }
            a.push({ k: 'key', key: 'R' });
            break;
        }
        case 'engulfWish': {
            create(pick(['fog cloud', 'dust vortex', 'ochre jelly', 'lurker above', 'trapper', 'ice vortex', 'energy vortex']));
            K.step('waitFor', { re: /engulfs you|swallows you|You are engulfed|totally engulfed/u, n: 14, stat: 'engulfed' });
            for (let i = 0; i < R.range(2, 4); i++) wish(pick(['boulder', 'heavy iron ball', '300 rocks', 'iron chain', 'large box', 'chest', 'statue of a knight', '500 gold pieces', 'loadstone', 'crystal plate mail']));
            keys(['d'], [{ re: /What do you want to drop/u, keys: ['a'] }]);
            keys([',']);
            break;
        }
        case 'polyDrop': { K.poly(pick(['xorn', 'giant', 'hill giant', 'iron golem', 'earth elemental', 'titan', 'purple worm'])); stepOff(); if (/pool|moat|lava|water/u.test(what)) intrinsic('levitation', R.range(20, 40)); if (/lava/u.test(what)) intrinsic('fire resistance', 0); wish(what); for (let i = 0; i < 2; i++) { const t = obj(); use('d', t); } break; }
        default: break;
        }
    };

    // Traps stepped on in odd states; monsters and steeds in traps.
    P.trap11 = function trap11(p, K) {
        const { a, wish, use, create, wait, stepOff, stepBack, intrinsic, poly, keys, R } = K;
        const pick = (x) => this.pick(x);
        const trap = p.trap || pick(TRAPS);
        switch (p.how || pick(['step', 'lev', 'fly', 'ride', 'blind', 'monster', 'pet', 'untrap', 'jump', 'telemon'])) {
        case 'step': stepOff(); wish(trap); stepBack(); wait(2); if (this.chance(0.5)) { stepOff(); stepBack(); } break;
        case 'lev': intrinsic('levitation', R.range(15, 30)); stepOff(); wish(trap); stepBack(); keys(['>']); keys([',']); break;
        case 'fly': poly(pick(['vampire bat', 'giant bat', 'raven', 'yellow light', 'fog cloud', 'xorn', 'grid bug', 'gelatinous cube', 'iron golem', 'titan', 'hill giant', 'eel'])); stepOff(); wish(trap); stepBack(); wait(2); break;
        case 'ride': create('tame saddled pony'); a.push({ k: 'ride', glyph: 'u', tries: 30 }); stepOff(); wish(trap); stepBack(); wait(2); stepOff(); stepBack(); break;
        case 'blind': intrinsic('blinded', R.range(20, 40)); stepOff(); wish(trap); stepBack(); wait(3); break;
        case 'monster': stepOff(); wish(trap); create(pick(FIGHT)); create(pick(['gnome lord', 'hill orc', 'soldier ant', 'giant beetle', 'rock piercer', 'owlbear', 'leprechaun'])); wait(R.range(5, 12)); break;
        case 'pet': create(pick(['tame kitten', 'tame little dog', 'tame pony'])); stepOff(); wish(trap); wait(R.range(6, 15)); break;
        case 'telemon': { // a teleport trap whose destination may hold a monster
            stepOff(); wish(pick(['teleportation trap', 'level teleporter', 'magic trap', 'hole', 'trap door']));
            for (let i = 0; i < R.range(3, 6); i++) create(pick(FIGHT));
            K.step8('stepBack8'); wait(2);
            break;
        }
        case 'untrap': stepOff(); wish(trap); stepOff(); a.push({ k: 'untrapBack' }); a.push({ k: 'untrapBack' }); break;
        case 'jump': { const t = wish('jumping boots'); use('W', t); stepOff(); wish(trap); stepBack(); a.push({ k: 'jump' }); break; }
        default: break;
        }
    };

    // Monsters doing what earlier batches did not drive: crowds
    // (mon.c deal_with_overcrowding), spitters (mthrowu.c spitmm), mimics,
    // monsters following down stairs (dog.c migrate_to_level).
    P.mons11 = function mons11(p, K) {
        const { a, wish, use, create, fight, wait, stepOff, keys, port, R } = K;
        const pick = (x) => this.pick(x);
        switch (p.how || pick(['crowd', 'spit', 'mimic', 'follow', 'thief', 'breath', 'gaze', 'summon', 'wands', 'hider'])) {
        case 'crowd': { const m = pick(['newt', 'jackal', 'sewer rat', 'grid bug', 'lichen']); keys(['#', ...'wizgenesis', '\n'], [{ re: /How many|Create what|What kind/u, keys: line(`${R.range(30, 120)} ${m}`) }]); wait(5); fight(6); break; }
        case 'spit': create(pick(['cobra', 'red naga', 'black naga', 'guardian naga', 'golden naga'])); create(pick(['cobra', 'red naga'])); stepOff(); stepOff(); wait(R.range(6, 12)); fight(5); break;
        case 'mimic': create(pick(['small mimic', 'large mimic', 'giant mimic'])); wait(3); keys(['s']); fight(6); break;
        case 'follow': for (let i = 0; i < R.range(2, 4); i++) create(pick(['tame kitten', 'jackal', 'hill orc', 'tame little dog', 'gnome lord'])); a.push({ k: 'goDown', b11: true }); wait(4); break;
        case 'thief': create(pick(['leprechaun', 'water nymph', 'monkey', 'wood nymph', 'mountain nymph'])); wish('100 gold pieces'); fight(6); wait(6); break;
        case 'breath': create(pick(['baby red dragon', 'red dragon', 'white dragon', 'winter wolf cub', 'hell hound pup', 'blue dragon'])); stepOff(); stepOff(); wait(R.range(4, 8)); fight(4); break;
        case 'gaze': create(pick(['floating eye', 'umber hulk', 'Medusa', 'archon'])); fight(4); break;
        case 'summon': create(pick(['werewolf', 'wererat', 'werejackal', 'vampire lord', 'kobold shaman', 'gnome king'])); fight(6); break;
        case 'wands': for (let i = 0; i < 2; i++) create(pick(['gnome lord', 'hill orc', 'soldier', 'dwarf', 'kobold'])); keys(['#', ...'wizintrinsic', '\n'], [], []); fight(8); break;
        case 'hider': create(pick(['piercer', 'rock piercer', 'iron piercer', 'trapper', 'lurker above', 'garter snake', 'snake'])); wait(4); a.push({ k: 'key', key: 'F', after: 'h' }); fight(5); break;
        default: break;
        }
    };

    // number_pad changed in play: the bot's direction keys follow it.
    P.setNumpad11 = function setNumpad11(ow) {
        if (!ow || ow.name !== 'number_pad') return;
        const on = /^[12]/u.test(String(ow.value));
        this.numpad = on;
        this.dirKeys = on ? { 4: [-1, 0], 6: [1, 0], 8: [0, -1], 2: [0, 1], 7: [-1, -1], 9: [1, -1], 1: [-1, 1], 3: [1, 1] }
            : { h: [-1, 0], l: [1, 0], k: [0, -1], j: [0, 1], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
    };

    P.sample11 = function sample11(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(this.rng.int(a.length), 1)[0]); return out; };

    // ---------------------------------------------------------------- steps
    P.runAgenda11 = function runAgenda11(st, rows, hx, hy, top, done) {
        switch (st.k) {
        case 'play': {
            st.until ??= this.sent + st.n * 3;
            if (this.sent >= st.until) { this.noStairs = false; done(); return null; }
            this.noStairs = !st.stairs;
            return null;
        }
        case 'keys': {
            done();
            // Specifications from rc-options.mjs carry regexes as {$re: source}.
            const toRe = (r) => (r instanceof RegExp ? r : r && typeof r === 'object' && r.$re != null ? new RegExp(r.$re, 'u') : typeof r === 'string' ? new RegExp(r, 'u') : r);
            const countSend = (bot, items) => (items.length ? [...String(1 + bot.rng.int(5)), items[0][0], '\n'] : ['\x1b']);
            this.ans11 = (st.ans || []).map((x) => ({ ...x, re: toRe(x.re) }));
            this.mans11 = (st.mans || []).map((x) => ({ ...x, re: toRe(x.re), item: toRe(x.item), send: x.send === '@count' ? countSend : x.send }));
            this.ansAt = this.cmds;
            if (st.getpos) this.getposKeys = [...st.getpos, st.then || '.'];
            const ks = typeof st.keys === 'function' ? st.keys(this) : st.keys;
            b11s(this, 'keys');
            return this.seq(...ks);
        }
        case 'optSet': {
            done();
            this.optWant = { name: st.name, value: st.value, at: this.cmds };
            b11s(this, `opt:${st.name}`);
            return st.full ? this.ext('optionsfull') : 'O';
        }
        case 'saveNow': { done(); this.budget = Math.min(this.budget, this.sent); return null; }
        case 'waitFor': {
            st.left ??= st.n;
            if (st.re.test(top) || this.stateSeen11?.[st.stat]) { b11s(this, st.stat); done(); return null; }
            if (st.left-- <= 0) { done(); return null; }
            return 's';
        }
        case 'wallWalk': {
            // Walk into the nearest wall or rock, several times.
            st.left ??= st.n;
            if (st.left-- <= 0) { done(); return null; }
            const DIRS = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
            const walls = DIRS.filter(([dx, dy]) => { const c = this.cell(rows, hx + dx, hy + dy); return this.isWall(c) || c.ch === ' ' || c.ch === '+' || c.ch === '#'; });
            const [dx, dy] = walls.length ? this.pick(walls) : this.pick(DIRS);
            return this.dirKey(dx, dy);
        }
        case 'goDown': {
            done();
            if (this.down) { this.levelTarget = 0; return this.seq('_', '>', '.'); }
            return this.seq('#', ...'wizlevelport', '\n');
        }
        default: return null;
        }
    };

    // ---------------------------------------------------------------- prompts
    P.prompt11 = function prompt11(t) {
        if (this.ans11?.length) {
            const i = this.ans11.findIndex((x) => x.re.test(t));
            if (i >= 0) {
                const x = this.ans11[i];
                if (!x.keep) this.ans11.splice(i, 1);
                const ks = typeof x.keys === 'function' ? x.keys(this) : x.keys;
                b11s(this, 'answered');
                return this.seq(...ks);
            }
        }
        // An option's value (options.c doset(): "Set <name> to what?").
        if (this.optWant?.picked && /Set .* to what\?|to what\?|Enter .*:|What .* \?|new value/iu.test(t)) {
            const v = this.optWant.value; this.setNumpad11(this.optWant); this.optWant = null; b11s(this, 'optValue');
            return this.seq(...line(String(v ?? '')));
        }
        if (/\[yes\|n\]/u.test(t)) return '\x1b';
        if (/Die\?/u.test(t) && !this.wantDie) return 'n';
        return null;
    };

    // ---------------------------------------------------------------- menus
    P.menu11 = function menu11(rows, all) {
        const items = [];
        for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z0-9]) - (.+?)\s*$/u); if (m) items.push([m[1], m[2]]); }
        const more = (() => { const pg = all.match(/\((\d+) of (\d+)\)/u); return pg && Number(pg[1]) < Number(pg[2]); })();
        // The options menu: find the wanted option's row on its page.
        if (this.optWant && !this.optWant.picked && (this.optWant.open || /Set what options\?|Booleans|Compounds|Other settings|Options/u.test(all))) {
            const ow = this.optWant;
            ow.open = true;
            const re = new RegExp(`^(?:\\[[ x]\\] )?${ow.name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'u');
            const hit = items.find(([, txt]) => re.test(txt.trim()));
            if (hit) { ow.picked = true; b11s(this, 'optPicked'); if (ow.value == null) this.optWant = null; this.menuSeq = true; return this.seq(hit[0], '\n'); }
            if (more) return '>';
            this.optWant = null; b11s(this, 'optMissing'); return '\x1b';
        }
        // A compound option's own menu (number_pad, menustyle, msg_window...).
        if (this.optWant?.picked && items.length) {
            const v = String(this.optWant.value ?? '');
            const lv = v.toLowerCase();
            const hit = items.find(([, txt]) => txt.trim().toLowerCase().startsWith(lv)) || items.find(([, txt]) => txt.toLowerCase().includes(lv)) || (v ? null : items[0]);
            if (hit) { b11s(this, 'optMenuValue'); this.setNumpad11(this.optWant); this.optWant = null; this.menuSeq = true; return this.seq(hit[0], ...(/PICK_ANY|\(end\)|--More--/u.test(all) ? [] : [])); }
            if (more) return '>';
            this.optWant = null; return '\x1b';
        }
        if (this.mans11?.length) {
            const i = this.mans11.findIndex((x) => x.re.test(all));
            if (i >= 0) {
                const x = this.mans11[i];
                if (x.selected) { this.mans11.splice(i, 1); this.menuSeq = true; return '\n'; }
                if (x.send) { this.mans11.splice(i, 1); this.menuSeq = true; b11s(this, 'menuSend'); return this.seq(...(typeof x.send === 'function' ? x.send(this, items) : x.send)); }
                const hit = items.find(([, txt]) => x.item.test(txt));
                if (hit) {
                    b11s(this, 'menuPicked');
                    if (x.confirm) { this.mans11.splice(i, 1); this.menuSeq = true; return this.seq(hit[0], '\n'); }
                    x.selected = true; return hit[0];
                }
                if (more) return '>';
                this.mans11.splice(i, 1);
            }
        }
        return null;
    };

    // ---------------------------------------------------------------- free play
    P.modeAction11 = function modeAction11(rows, hx, hy, top, s, info) {
        if (/You are engulfed|swallows you|engulfs you/u.test(top)) { (this.stateSeen11 ??= {}).engulfed = true; }
        // Menus families: menu commands now and then during free play.
        if ((this.mode === 'menusx' || this.mode === 'helpview') && this.chance(0.08)) {
            const c = this.weighted([['i', 4], ['I', 2], ['D', 1], ['A', 1], ['\\', 1], ['`', 1], ['\x18', 1], ['\x0f', 1], ['*', 1], ['+', 1], ['\x10', 2], [':', 2], ['#terrain', 1]]);
            return c.startsWith('#') ? this.ext(c.slice(1)) : c;
        }
        return null;
    };
}
