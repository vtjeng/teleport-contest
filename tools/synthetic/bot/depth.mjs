// Batch 10 family behaviour for bot/play.mjs's Bot: agendas, agenda steps,
// prompts, menus and free play for the descent, quest, minetown, polydeep,
// kits, spellmind and steed families (see bot-depth.mjs and README.md).
// Installed onto Bot.prototype after late-game.mjs, save-restore.mjs and vault-castle.mjs; it
// wraps their hooks and hands everything it does not handle back to them,
// and reuses their agenda steps (b8 and b9 steps). Every family plays for
// real at depth: the `play` and `descend` steps hand control to the
// ordinary bot (exploring, fighting, eating, praying, taking stairs) for a
// number of commands. Every choice reads the bot's own seeded PRNG, so the
// bot stays deterministic for a game specification.
export const DEPTH_FAMILIES = new Set(['descent', 'quest', 'minetown', 'polydeep', 'kits', 'spellmind', 'steed']);
const DIRS8 = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const MON_RE = /[A-HJ-Za-z&;:'@]/u;
const OBJ_RE = /[)\[%?\/=!("]/u;
const SELL_ITEMS = ['ruby', 'diamond', '2 scrolls of identify', 'magic marker', 'wand of digging', 'crystal ball', 'elven mithril-coat', 'unicorn horn', 'magic lamp', '3 potions of healing',
    'spellbook of light', 'emerald', 'ring of free action', 'amulet of ESP', 'pair of speed boots', 'silver saber', 'expensive camera', '2 worthless pieces of red glass'];
// Corpses whose eat.c cpostfx() branches call the RNG or change state.
const CORPSES = ['newt corpse', 'wraith corpse', 'giant mimic corpse', 'chameleon corpse', 'stalker corpse', 'lizard corpse', 'floating eye corpse', 'nurse corpse', 'quantum mechanic corpse',
    'tengu corpse', 'mind flayer corpse', 'displacer beast corpse', 'small mimic corpse', 'violet fungus corpse', 'yellow mold corpse', 'leprechaun corpse', 'giant corpse', 'doppelganger corpse'];
// Corpses ordinary play should not eat (stoning, sliming, lycanthropy).
const BAD_CORPSE = /cockatrice|chickatrice|Medusa|green slime|were|Riders|Death|Famine|Pestilence|lizard corpse.*\bno\b/u;
const HUMANOIDS = ['hill orc', 'Mordor orc', 'gnome lord', 'hobbit', 'dwarf', 'Uruk-hai', 'kobold lord', 'bugbear'];
const PLAYER_MONS = ['valkyrie', 'samurai', 'barbarian', 'knight', 'archeologist', 'caveman', 'priestess', 'wizard', 'rogue', 'ranger', 'monk', 'tourist', 'healer'];
const HATS = ['fedora', 'dented pot', 'elven leather helm', 'orcish helm', 'cornuthaum', 'dwarvish iron helm'];
const LEADERS = { Archeologist: 'Lord Carnarvon', Barbarian: 'Pelias', Caveman: 'Shaman Karnov', Cavewoman: 'Shaman Karnov', Healer: 'Hippocrates', Knight: 'King Arthur', Monk: 'Grand Master',
    Priest: 'Arch Priest', Priestess: 'Arch Priest', Ranger: 'Orion', Rogue: 'Master of Thieves', Samurai: 'Lord Sato', Tourist: 'Twoflower', Valkyrie: 'Norn', Wizard: 'Neferet the Green' };
const FIGHTERS = ['jackal', 'hill orc', 'gnome lord', 'giant rat', 'hobgoblin', 'gnoll', 'coyote', 'giant beetle', 'soldier ant', 'wolf', 'ogre', 'dingo', 'Mordor orc', 'bugbear'];

export function install(Bot) {
    const P = Bot.prototype;
    const b10s = (bot, k) => { bot.stats.b10 ??= {}; bot.stats.b10[k] = (bot.stats.b10[k] || 0) + 1; };

    // ---------------------------------------------------------------- hooks
    const buildAgenda7 = P.buildAgenda7;
    P.buildAgenda7 = function buildAgenda10w() { return DEPTH_FAMILIES.has(this.mode) ? this.buildAgenda10() : buildAgenda7.call(this); };
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda10w(st, rows, hx, hy, top, done) {
        if (st.b10) return this.runAgenda10(st, rows, hx, hy, top, done);
        return runAgenda7.call(this, st, rows, hx, hy, top, done);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt10w(t) { const k = DEPTH_FAMILIES.has(this.mode) ? this.prompt10(t) : null; return k != null ? k : prompt7.call(this, t); };
    const menu7 = P.menu7;
    P.menu7 = function menu10w(rows, all) { const k = DEPTH_FAMILIES.has(this.mode) ? this.menu10(rows, all) : null; return k != null ? k : menu7.call(this, rows, all); };
    const modeAction7 = P.modeAction7;
    P.modeAction7 = function modeAction10w(rows, hx, hy, top, s, info) {
        if (DEPTH_FAMILIES.has(this.mode)) return this.modeAction10(rows, hx, hy, top, s, info);
        return modeAction7.call(this, rows, hx, hy, top, s, info);
    };
    // descent borrows batch 6's places logic (the Mines branch, the
    // Oracle and Sokoban): run those methods as if the mode were places.
    const asPlaces = (bot, f) => { if (bot.mode !== 'descent') return f(); bot.mode = 'places'; try { return f(); } finally { bot.mode = 'descent'; } };
    const chooseStairs0 = P.chooseStairs0;
    P.chooseStairs0 = function chooseStairs10(...a) {
        if (DEPTH_FAMILIES.has(this.mode) && this.noStairs) return null;
        // Debug-mode families head down, never back up.
        if (DEPTH_FAMILIES.has(this.mode) && this.mode !== 'descent') this.wantUp = false;
        return asPlaces(this, () => chooseStairs0.apply(this, a));
    };
    const onNewLevel = P.onNewLevel;
    P.onNewLevel = function onNewLevel10(s, prev, now) {
        if (DEPTH_FAMILIES.has(this.mode)) {
            this.levelsSeen = (this.levelsSeen || 0) + 1;
            this.stats.b10 ??= {};
            this.stats.b10.maxLevels = this.levelsSeen;
            // Debug-mode families map most new levels (^F), so travel finds
            // the stairs; the rest explore them unmapped.
            if (this.mode !== 'descent' && this.chance(0.7)) return '\x06';
        }
        return asPlaces(this, () => onNewLevel.call(this, s, prev, now));
    };
    const observe = P.observe;
    P.observe = function observe10(top) {
        if (DEPTH_FAMILIES.has(this.mode)) this.observe10(top);
        return asPlaces(this, () => observe.call(this, top));
    };
    const pickLevelTarget = P.pickLevelTarget;
    P.pickLevelTarget = function pickLevelTarget10(s) {
        if (!DEPTH_FAMILIES.has(this.mode)) return pickLevelTarget.call(this, s);
        const R = this.rng;
        const mult = this.pace || 1;
        let lo; let hi;
        const d = s.dnum || 1;
        if (this.mode === 'descent') {
            // Head down briskly to Dlvl 5 (or Minetown), then play there.
            if (this.inMines) [lo, hi] = this.minesDepth >= 3 && this.minesDepth <= 4 ? [120, 260] : [30, 90];
            else if (d <= 2) [lo, hi] = [20, 60];
            else if (d <= 4) [lo, hi] = [30, 90];
            else [lo, hi] = [80, 200];
        } else [lo, hi] = this.levelPace || [60, 160];
        return Math.round(R.range(lo, hi) * mult);
    };

    // Free play leaves alone what a family's plan depends on (a ring of
    // polymorph control or slow digestion, a blindfold for the long rest).
    const PROTECT = /polymorph control|slow digestion|blindfold|saddle|Amulet of Yendor|wand of sleep/u;
    const useInv = P.useInv;
    P.useInv = function useInv10(...a) {
        if (!DEPTH_FAMILIES.has(this.mode)) return useInv.apply(this, a);
        const saved = this.inv;
        this.inv = new Map([...saved].filter(([, v]) => !PROTECT.test(v.name)));
        try { return useInv.apply(this, a); } finally { this.inv = saved; }
    };

    // ...nor takes off rings and blindfolds by a bare R or T (one worn
    // accessory comes off without a prompt).
    const useItem = P.useItem;
    P.useItem = function useItem10(...a) {
        const k = useItem.apply(this, a);
        if (DEPTH_FAMILIES.has(this.mode) && (this.mode === 'polydeep' || this.mode === 'spellmind') && (k === 'R' || k === 'T' || k === 'A')) return ':';
        return k;
    };

    // ---------------------------------------------------------------- messages
    P.observe10 = function observe10(top) {
        const b = (k) => b10s(this, k);
        if (top === this.lastTop10) return;
        this.lastTop10 = top;
        if (/You return to .* form|You feel like a new|You turn into|You transform into|Your new form doesn't seem|You become (?:a|an) /u.test(top)) { b('polyChange'); if (/You return to/u.test(top)) this.polyBack = true; }
        // The farlook answer naming the quest leader (questFind).
        if (this.lookingAt && LEADERS[this.roleName()] && top.includes(LEADERS[this.roleName()])) { this.leaderPos = this.lookingAt; this.lookingAt = null; b('leaderFound'); }
        if (/You can't do that while carrying so much stuff|You collapse under your load|You can barely move a handspan/u.test(top) && (this.lightenAt ?? -99) < this.cmds - 20) {
            this.lightenAt = this.cmds; b('lighten');
            this.agenda.unshift({ k: 'dropAny8', b8: true }, { k: 'dropAny8', b8: true }, { k: 'dropAny8', b8: true });
        }
        if (/A mysterious force prevents you from descending/u.test(top)) { this.questExpelled = (this.questExpelled || 0) + 1; b('questBlocked'); }
        if (/You are expelled|not yet worthy|You are not yet ready|You have been expelled|return when you are ready|Go back and prove|sends you back/u.test(top)) { this.questExpelled = (this.questExpelled || 0) + 1; b('questRejected'); }
        if (/stole .* worth of merchandise|You escaped the shop without paying|Keystone Kops|You stole/u.test(top)) b('theft');
        if (/You mount|You are now riding/u.test(top)) { b('mounted'); this.riding = true; }
        if (/You gaze|seems not to notice your gaze/u.test(top)) b('gaze');
        if (/You feel a little sleepy|Your brain is eaten|forget|Who was that Maud person anyway|Thinking of Maud you forget/u.test(top)) b('forget');
        if (/knowledge of this spell is twisted|strain to recall|difficulty remembering|growing faint|gradually fading/u.test(top)) b('retention');
        // Low energy while casting: drink gain energy (as batch 9).
        if (this.mode === 'spellmind' && /You don't have enough energy to cast/u.test(top) && (this.energyN = (this.energyN || 0) + 1) <= 4) {
            const t = `energy${this.energyN}`;
            this.agenda.unshift({ k: 'wish', text: 'blessed potion of gain energy', tag: t }, { k: 'use', key: 'q', tag: t });
        }
        if (this.mode === 'spellmind' && /Being blind, you cannot read/u.test(top) && (this.cures = (this.cures || 0) + 1) <= 3) {
            const t = `cure${this.cures}`;
            this.agenda.unshift({ k: 'wish', text: 'blessed potion of extra healing', tag: t }, { k: 'use', key: 'q', tag: t });
        }
    };

    // ---------------------------------------------------------------- agendas
    P.buildAgenda10 = function buildAgenda10() {
        const a = []; const o = this.opts; const R = this.rng;
        this.marks = []; this.stats.b8 = {}; this.stats.b9 = {}; this.stats.b10 = {};
        let tagN = 0;
        const tag = () => `t${tagN++}`;
        const wish = (text) => { const t = tag(); a.push({ k: 'wish', text, tag: t }); return t; };
        const use = (key, t, extra = {}) => a.push(extra.dir === 'wall' || extra.dir === 'back' || extra.dir === '>' ? { k: 'use8', b8: true, key, tag: t, ...extra } : { k: 'use', key, tag: t, ...extra });
        const ext = (name, extra = {}) => a.push({ k: 'ext', name, ...extra });
        const step = (k, extra = {}) => a.push({ k, b10: true, ...extra });
        const step9 = (k, extra = {}) => a.push({ k, b9: true, ...extra });
        const step8 = (k, extra = {}) => a.push({ k, b8: true, ...extra });
        const create = (text) => a.push({ k: 'create', text });
        const fight = (n) => a.push({ k: 'fight', n });
        const wait = (n) => a.push({ k: 'wait', n });
        const stepOff = () => a.push({ k: 'stepOff' });
        const port = (dest) => { a.push(typeof dest === 'number' ? { k: 'levelport', num: dest } : { k: 'levelport', name: dest }); a.push({ k: 'map' }); };
        const intrinsic = (name, count) => a.push({ k: 'intrinsic', name, count });
        // Ordinary play for n commands; stairs: may leave the level.
        const play = (n, stairs = false, extra = {}) => step('play', { n, stairs, ...extra });
        const food = (n) => { for (let i = 0; i < n; i++) wish(this.pick(['2 food rations', '3 cram rations', '4 lembas wafers', '2 food rations'])); };
        const K = { a, wish, use, ext, step, step9, step8, create, fight, wait, stepOff, port, intrinsic, play, food, tag };
        if (o.afterRestore) {
            for (let i = 0; i < (o.hist || 1); i++) step8('key8', { keys: ['\x10'], stat: 'histAfterRestore' });
            if (this.chance(0.4)) step8('key8', { keys: ['i'] });
        }
        if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
        if (o.armor) { const t = wish(o.armor); use('W', t); }
        this.pace = 1;
        switch (this.mode) {
        case 'descent': this.pace = { steady: 1, brisk: 0.7, slow: 1.3 }[o.pace] || 1; break; // ordinary play
        case 'quest': this.questAgenda(K); break;
        case 'minetown': this.minetownAgenda(K); break;
        case 'polydeep': this.polydeepAgenda(K); break;
        case 'kits': this.kitsAgenda(K); break;
        case 'spellmind': this.spellmindAgenda(K); break;
        case 'steed': this.steedAgenda(K); break;
        default: break;
        }
        // Whatever is left of the budget: ordinary play, stairs allowed.
        if (this.mode !== 'descent') play(1e6, true);
        return a;
    };

    // The Quest (quest.c, questpgr.c, the x-strt, x-fila, x-loca and
    // x-filb levels): play on the portal levels first (alignment from
    // kills), then the home level by the debug level menu, the leader
    // (debug mode asks "adjust?" when the alignment record is short), and
    // down by stairs through the filler levels to the locate level.
    P.questAgenda = function questAgenda({ a, wish, use, step, food, play, port }) {
        const o = this.opts; const R = this.rng;
        food(3);
        if (o.start) { port(o.start); play(o.before); }
        if (!o.afterRestore) { a.push({ k: 'levelport', name: 'strt' }); a.push({ k: 'map' }); }
        // Blessed monster detection lasts some turns (potion.c): the leader
        // and his guardians show wherever they stand.
        { const t = wish('blessed potion of monster detection'); use('q', t); }
        step('questFind', { tries: 90 });
        // Expelled, or never let past the home level (quest.c
        // expulsion(), do.c goto_level()): the locate level by name.
        step('questRetry', {});
        // Straight for the stairs once the leader has spoken: the record
        // he checked can slip below 20 again in a few fights (a knight's
        // conduct, a peaceful hit), and do.c then shuts the home stairs.
        this.levelPace = [50, 140];
        step('descend', { quest: true, levels: o.down || 2, n: Math.round(this.budget * 0.6) });
        play(R.range(80, 200));
    };

    // Minetown by stairs (mines.lua, minefill.lua, minetn-*.lua; Orcish
    // Town is one of the variants), then shop billing (shk.c): theft by
    // teleport and the Kops, leaving owing, a napping shopkeeper, credit,
    // unpaid items used up, an angry shopkeeper paid off.
    P.minetownAgenda = function minetownAgenda({ a, wish, use, step, step9, step8, food, play, port }) {
        const o = this.opts; const R = this.rng;
        // Any shop entered counts, even one walked into before shopFind.
        this.shopWanted = true;
        food(2);
        if (o.gold) wish(`${o.gold} gold pieces`);
        this.sellTags = [];
        for (const it of this.sample10(SELL_ITEMS, R.range(2, 4))) this.sellTags.push(wish(it));
        if ((o.acts || []).includes('napping')) this.sleepTag = wish('wand of sleep');
        if (!o.afterRestore) {
            step('minesInfo', {});
            step('toBranch', {});
            a.push({ k: 'map' });
            step('minesEntry', { tries: 40 });
            this.levelPace = [30, 80];
            step('descend', { mines: true, n: Math.round(this.budget * 0.4) });
            // Too slow: the rest of the way by the debug level menu.
            step('toMinetown', {});
        }
        play(R.range(60, 150));
        if (o.temple) step8('chatAt', { tries: 50, glyph: '@', amount: R.range(1, 6) * 100 * (o.levelchange || 1), stat: 'priest', altar: true });
        { const t = wish('blessed potion of object detection'); use('q', t); }
        step('shopFind10', { tries: 6 });
        for (const act of o.acts || []) step('shopAct10', { act, tries: 14 });
        play(R.range(60, 150), Boolean(o.deeper));
    };

    // Polymorphed play at depth (polyself.c, cmd.c domonability()): gazing
    // forms with monsters in view (dogaze()), others with #monster, eating
    // and fighting; big polypiles (zap.c do_osshock(), create_polymon()).
    P.polydeepAgenda = function polydeepAgenda({ a, wish, use, step, step9, step8, create, stepOff, food, play, port }) {
        const o = this.opts; const R = this.rng;
        food(2);
        if (o.control) { const t = wish('blessed ring of polymorph control'); use('P', t); }
        for (let i = 0; i < 2; i++) { const t = wish('blessed potion of gain energy'); use('q', t); }
        if (o.dlvl) { port(o.dlvl); play(o.before); }
        if ((o.piles || []).length) {
            const w = wish('wand of polymorph');
            for (const p of o.piles) {
                stepOff();
                const t = wish(p); step8('dropTag', { tag: t, kind: 'obj' });
                for (let i = 0; i < R.range(3, 4); i++) use(null, w, { dir: '>' });
                step('polyStat', {});
                play(R.range(20, 50));
            }
        }
        this.polyForms = o.forms || ['umber hulk'];
        for (const f of this.polyForms) {
            switch (o.how) {
            case 'potion': { const t = wish('potion of polymorph'); a.push({ k: 'setPoly', text: f }); use('q', t); break; }
            case 'wand': { const t = wish('wand of polymorph'); a.push({ k: 'setPoly', text: f }); use('z', t, { dir: '.' }); break; }
            default: a.push({ k: 'poly', text: f }); break;
            }
            for (let i = 0; i < R.range(1, 3); i++) create(this.pick(FIGHTERS));
            step('polyLive10', { n: R.range(100, 200), form: f });
            play(R.range(20, 60));
        }
        play(R.range(80, 200), true);
    };

    // Dlvl 10-20 play with actions batches 4-9 never reached.
    P.kitsAgenda = function kitsAgenda(K) {
        const o = this.opts; const R = this.rng;
        K.food(2);
        if (o.dlvl) { K.port(o.dlvl); K.play(o.before); }
        for (const kit of o.kits || []) {
            K.stepOff(); K.stepOff();
            this.kit10(kit, K);
            K.play(R.range(40, 110));
        }
        K.play(R.range(100, 250), true);
    };
    P.kit10 = function kit10(kit, { a, wish, use, ext, step, step8, create, fight, wait, stepOff }) {
        const R = this.rng;
        switch (kit) {
        case 'sacrifice': {
            // pray.c dosacrifice(), consume_offering(): a fresh corpse on an
            // altar made under the hero (a debug-mode terrain wish).
            wish(this.pick(['altar', 'altar', 'chaotic altar', 'lawful altar', 'neutral altar']));
            // consume_offering() calls the RNG only while hallucinating.
            a.push({ k: 'intrinsic', name: 'hallucinating', count: R.range(30, 80) });
            for (let i = 0; i < R.range(1, 2); i++) { const c = wish(this.pick(['jackal corpse', 'hill orc corpse', 'gnome lord corpse', 'newt corpse', 'giant rat corpse', 'kobold corpse', 'dingo corpse'])); ext('offer', { tag: c }); }
            if (this.chance(0.5)) { create(this.pick(FIGHTERS)); fight(R.range(4, 10)); step('offerHere', {}); }
            if (this.chance(0.25)) step8('key8', { keys: ['#', ...'pray', '\n'] });
            break;
        }
        case 'tiphat': {
            // sounds.c dotip(), tiphat(): at a hostile humanoid, a peaceful
            // one, and at nothing.
            const h = wish(this.pick(HATS)); use('W', h);
            create(this.pick(HUMANOIDS));
            if (this.chance(0.5)) create(`peaceful ${this.pick(['gnome', 'dwarf', 'hobbit', 'gnome lord'])}`);
            for (let i = 0; i < R.range(2, 3); i++) step('tipHat', { tag: h });
            fight(R.range(3, 8));
            break;
        }
        case 'bars': {
            // mthrowu.c hit_bars(): objects thrown into iron bars.
            // A war hammer (wielded or thrown) may break them.
            wish('iron bars'); stepOff();
            const h = wish(this.pick(['war hammer', '+3 war hammer', '2 war hammers'])); use('w', h);
            for (let i = 0; i < R.range(2, 4); i++) step('fightBack', {});
            a.push({ k: 'use8', b8: true, key: 't', tag: h, dir: 'back' });
            const t = wish(this.pick(['8 daggers', '6 darts', '4 eggs', '3 potions of water', '5 rocks', '4 orcish daggers']));
            for (let i = 0; i < R.range(1, 3); i++) a.push({ k: 'use8', b8: true, key: 't', tag: t, dir: 'back' });
            if (this.chance(0.5)) { const p = wish(this.pick(['2 potions of oil', '3 eggs', '2 cream pies'])); a.push({ k: 'use8', b8: true, key: 't', tag: p, dir: 'back' }); }
            break;
        }
        case 'mplayer': {
            // mplayer.c mplayer_talk(): #chat with a player monster.
            create(`hostile ${this.pick(PLAYER_MONS)}`);
            step('chatMon', { tries: 2, glyph: '@', adjOnly: true });
            fight(R.range(6, 14));
            break;
        }
        case 'punish': {
            // ball.c drag_ball(), drop_ball(): drag the ball, then fall
            // through a trap door with it.
            const t = wish(this.pick(['cursed scroll of punishment', 'scroll of punishment'])); use('r', t);
            step('walkAbout', { n: R.range(15, 35) });
            stepOff(); wish(this.pick(['trap door', 'hole', 'trap door'])); stepOff(); a.push({ k: 'stepBack' });
            break;
        }
        // apply.c use_towel() calls the RNG only for a cursed towel.
        case 'towel': { const t = wish('cursed towel'); use('a', t); use('a', t); break; }
        case 'beartrap': { const t = wish(this.pick(['cursed beartrap', 'cursed land mine', 'cursed beartrap'])); use('a', t); wait(3); stepOff(); a.push({ k: 'stepBack' }); wait(4); break; }
        case 'eggbox': {
            // dokick.c container_impact_dmg(): eggs and potions in a kicked box.
            const b = wish(this.pick(['unlocked large box', 'unlocked chest', 'unlocked large box']));
            const e = wish(this.pick(['4 eggs', '6 eggs', '3 potions of water']));
            step8('putIn', { tag: b, tag2: e });
            step8('dropTag', { tag: b, kind: 'obj' }); stepOff();
            for (let i = 0; i < R.range(1, 3); i++) a.push({ k: 'kickBack' });
            break;
        }
        case 'corpses': {
            // eat.c cpostfx(): corpses with after-effects.
            // Eating is often interrupted: eat again to resume the meal.
            const list = [this.pick(['displacer beast corpse', 'stalker corpse', 'mind flayer corpse']), ...this.sample10(CORPSES, R.range(2, 3))];
            for (const c of list) { a.push({ k: 'wizkill', b8: true, n: 3 }); const t = wish(c); use('e', t); a.push({ k: 'wizkill', b8: true, n: 3 }); use('e', t); use('e', t); wait(2); }
            break;
        }
        case 'worm': create('long worm'); if (this.chance(0.5)) create('long worm'); fight(R.range(12, 25)); break;
        case 'statue': {
            stepOff();
            const s = wish(`statue of ${this.pick(['a knight', 'a forest centaur', 'a soldier', 'a gnome king', 'an owlbear'])}`); step8('dropTag', { tag: s, kind: 'obj' }); stepOff();
            const t = wish(this.pick(['wand of striking', 'spellbook of stone to flesh', 'pick-axe', 'wand of striking'])); use(null, t, { dir: 'back' }); fight(5);
            break;
        }
        case 'boxtrap': {
            // trap.c untrap(), disarm_box(): #untrap a trapped box underfoot.
            const b = wish(this.pick(['trapped chest', 'trapped large box', 'trapped chest'])); step8('dropTag', { tag: b, kind: 'obj' });
            for (let i = 0; i < R.range(3, 4); i++) ext('untrap', { dir: '.' });
            step8('key8', { keys: ['#', ...'force', '\n'] });
            break;
        }
        default: break;
        }
    };

    // Spells at real monsters on Dlvl 8-14 (spell.c), then amnesia (read.c
    // forget(), spell.c losespells()) or a mind flayer, then the forgotten
    // spells cast and their books read again. The retention variant rests
    // about 20,000 turns so spell knowledge fades (spelleffects()).
    P.spellmindAgenda = function spellmindAgenda({ a, wish, use, step, step8, create, intrinsic, food, play, port }) {
        const o = this.opts; const R = this.rng;
        food(o.retention ? 6 : 2);
        this.spellList = [...(o.books || [])];
        this.bookTags = [];
        for (const b of o.books || []) {
            const t = wish(`blessed spellbook of ${b}`); this.bookTags.push(t);
            a.push({ k: 'wizkill', b8: true, n: 2 }); a.push({ k: 'use', key: 'r', tag: t });
            a.push({ k: 'wizkill', b8: true, n: 2 }); a.push({ k: 'use', key: 'r', tag: t });
        }
        for (let i = 0; i < 2; i++) { const t = wish('blessed potion of gain energy'); use('q', t); }
        if (o.afterRestore) this.spellList = null;
        if (o.dlvl) { port(o.dlvl); play(o.before); }
        if (o.retention) {
            // Long rest: slow digestion, a burned Elbereth, and a blindfold so
            // monsters coming into view do not interrupt the searching.
            const r = wish('ring of slow digestion'); use('P', r);
            const w = wish('wand of fire'); step8('engrave', { tag: w, text: 'Elbereth' });
            const bf = wish('blindfold'); use('P', bf);
            step('restUntil', { after: 17900 + R.range(0, 500) });
            for (let i = 0; i < R.range(6, 10); i++) { step('restUntil', { more: R.range(150, 350) }); a.push({ k: 'castOne', b9: true, idx: i }); }
            return;
        }
        for (let i = 0; i < (o.casts || 8); i++) { a.push({ k: 'castOne', b9: true, idx: i }); if (i % 3 === 2) play(R.range(10, 30)); }
        // Amnesia forgets rn2(n + 1) of n spells (spell.c losespells()), so
        // two scrolls; a mind flayer's tentacles (mhitu.c eat_brains())
        // come first in the flayer variant but forget no spells themselves.
        if (o.forget === 'flayer') { create(this.pick(['mind flayer', 'mind flayer', 'master mind flayer'])); step('letHit', { n: R.range(8, 16) }); }
        if (o.forget === 'confusedAmnesia') intrinsic('confused', R.range(10, 20));
        if (o.forget) for (let i = 0; i < 2; i++) { const t = wish(`${o.forget === 'cursedAmnesia' ? 'cursed ' : ''}scroll of amnesia`); use('r', t); }
        this.spellList = null;
        for (let i = 0; i < (o.recast || 4); i++) { step('castForgotten', {}); if (i % 2 === 1) play(R.range(5, 20)); }
        if (o.reread) for (const t of this.bookTags.slice(0, 2)) a.push({ k: 'use', key: 'r', tag: t });
        play(R.range(60, 150), true);
    };

    // Riding (steed.c, dog.c): a tame steed saddled and mounted, then
    // down by stairs fighting mounted; #loot to take the saddle off, #jump.
    P.steedAgenda = function steedAgenda({ a, wish, use, step, step8, create, food, play, port }) {
        const o = this.opts; const R = this.rng;
        food(2);
        this.steedKind = o.steed || 'pony';
        const glyph = 'u';
        if (!o.afterRestore) {
            // Half the steeds come saddled (debug-mode "saddled"); the others
            // are saddled by applying a wished saddle (steed.c use_saddle()).
            if (this.chance(0.5)) a.push({ k: 'create', text: `tame saddled ${this.steedKind}` });
            else { a.push({ k: 'create', text: `tame ${this.steedKind}` }); wish('saddle'); a.push({ k: 'applyTo', match: /saddle/u, glyph, tries: 40 }); }
        }
        a.push({ k: 'ride', glyph, tries: 60 });
        if (o.start) port(o.start);
        play(R.range(80, 160));
        this.levelPace = [60, 160];
        step('descend', { levels: o.down || 3, n: Math.round(this.budget * 0.55) });
        if (o.jump && this.role !== 'Knight') { const t = wish('jumping boots'); use('W', t); }
        if (o.jump) for (let i = 0; i < R.range(2, 4); i++) a.push({ k: 'jump' });
        if (o.loot) { step('dismount', {}); step('lootSteed', { tries: 10 }); a.push({ k: 'ride', glyph, tries: 30 }); }
        play(R.range(60, 150), true);
    };

    P.sample10 = function sample10(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(this.rng.int(a.length), 1)[0]); return out; };

    // ---------------------------------------------------------------- steps
    P.runAgenda10 = function runAgenda10(st, rows, hx, hy, top, done) {
        const letter = (t) => (t ? this.tagged[t] ?? null : null);
        const s = this.status(rows);
        const b = (k) => b10s(this, k);
        switch (st.k) {
        case 'play': {
            // st.n commands' worth of keys (about three keys a command).
            st.until ??= this.sent + st.n * 3;
            if (this.sent >= st.until) { this.noStairs = false; done(); return null; }
            this.noStairs = !st.stairs;
            return null; // ordinary play
        }
        case 'descend': {
            // Ordinary play with stairs until the hero is st.levels levels
            // below where the step began (the Quest's Home N, the Mines down
            // to Minetown), or st.n commands.
            st.until ??= this.sent + st.n;
            const lv = this.levelNumber(s);
            if (st.from == null) st.from = lv;
            if (st.quest && /Home 1\b/u.test(s.dlvl || '')) this.levelTarget = 0;
            this.noStairs = false;
            const goal = st.mines ? (this.minetnDepth ?? (st.from + 3)) : st.from + (st.levels || 2);
            // The Quest's home stairs stay shut until the leader says so:
            // go to the locate level by name instead (once).
            // An alignment record that slipped below 20 shuts them again:
            // chat with the leader once more (debug mode's "adjust?" sets it
            // back to 20), then head straight for the stairs. Expelled to
            // the dungeon: the locate level by name (once).
            // Sent back to the dungeon (expulsion() for a hero not yet
            // ready or not pure enough): the locate level by name, once.
            if (st.quest && /Dlvl/u.test(s.dlvl || '') && !this.questRetried) {
                this.questRetried = true; b('questLoca');
                this.agenda.splice(0, 0, { k: 'levelport', name: 'loca' }, { k: 'map' });
                st.from = null; return null;
            }
            if (st.quest && this.questExpelled > (st.seenBlocked || 0)) {
                st.seenBlocked = this.questExpelled;
                if (/Home 1\b/u.test(s.dlvl || '') && (st.rechats = (st.rechats || 0) + 1) <= 1) {
                    b('questRechat'); this.levelTarget = 0;
                    this.agenda.splice(0, 0, { k: 'questFind', b10: true, tries: 40, maxChats: 1 });
                    return null;
                }
                // Still shut: leave the Quest by level number, then return to
                // its locate level by name (do.c only guards the home level).
                if (/Home 1\b/u.test(s.dlvl || '') && !this.questRetried) {
                    this.questRetried = true; b('questLocaViaDungeon');
                    // A shallow number: deeper ones can still fall within the
                    // Quest's own depth range and stay guarded.
                    this.agenda.splice(0, 0, { k: 'levelport', num: Math.max(2, (this.opts.start || 12) - 8) }, { k: 'levelport', name: 'loca' }, { k: 'map' });
                    return null;
                }
                if (/Dlvl/u.test(s.dlvl || '') && !this.questRetried) {
                    this.questRetried = true; b('questLoca');
                    this.agenda.splice(0, 0, { k: 'levelport', name: 'loca' }, { k: 'map' });
                    st.from = null; return null;
                }
            }
            if (lv >= goal || this.sent >= st.until) { done(); b(lv >= goal ? 'descended' : 'descendTimeout'); return null; }
            // Debug mode: a level explored a while with no way down seen is
            // mapped (^F) once.
            if (this.mode !== 'descent' && !this.down && this.levelCmds > 25) {
                st.mapped ??= {};
                if (!st.mapped[this.level]) { st.mapped[this.level] = true; b('mapForStairs'); return '\x06'; }
            }
            // Debug mode: stairs that travel cannot reach (boulders, a closed
            // region) are reached by ^T after a while.
            if (this.mode !== 'descent' && this.levelCmds > this.levelTarget + 40 && this.down && !(this.down[0] === hx && this.down[1] === hy)) {
                st.tele ??= {};
                const k = `${this.level}`;
                if ((st.tele[k] = (st.tele[k] || 0) + 1) % 25 === 0) { b('teleStairs'); return this.seq('\x14', ...this.cursorKeys(hx, hy, this.down[0], this.down[1]), '.'); }
            }
            return null;
        }
        case 'questFind': {
            // Find the leader: farlook (';') at each '@' in turn, those with
            // the most '@'s about them first (the leader stands among his
            // guardians), until the top line names him; then walk, or
            // debug-mode ^T, beside him and #chat. Three chats at most.
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0 || (st.chats || 0) >= (st.maxChats || 3)) { this.lookingAt = null; done(); return null; }
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            const ats = this.findMap(rows, /@/u).filter(([x, y]) => !(x === hx && y === hy));
            if (this.leaderPos) {
                // He may have moved a square or two: the '@' nearest his spot.
                const [lx, ly] = this.leaderPos;
                const near = ats.filter(([x, y]) => Math.max(Math.abs(x - lx), Math.abs(y - ly)) <= 2)
                    .sort((p, q) => Math.max(Math.abs(p[0] - lx), Math.abs(p[1] - ly)) - Math.max(Math.abs(q[0] - lx), Math.abs(q[1] - ly)));
                if (near.length) this.leaderPos = near[0];
                const [tx, ty] = this.leaderPos;
                if (Math.max(Math.abs(tx - hx), Math.abs(ty - hy)) === 1) {
                    if ((st.lastChat ?? -9) >= this.cmds - 2) return this.seq(...this.count(2, 's'));
                    st.chats = (st.chats || 0) + 1; st.lastChat = this.cmds; b('leaderChat');
                    this.target = this.dirKey(tx - hx, ty - hy); return this.ext('chat');
                }
                return this.goOrTele(rows, hx, hy, tx, ty, st, true);
            }
            st.looked ??= [];
            const fresh = ats.filter(([x, y]) => !st.looked.includes(`${x},${y}`));
            if (!fresh.length || st.looked.length >= 10) {
                // No leader found: chat with whoever stands nearest.
                const adj = this.adjacentGlyph(rows, hx, hy, /@/u);
                if (adj.length) { st.chats = (st.chats || 0) + 1; b('questChat'); this.target = this.dirKey(...this.pick(adj)); return this.ext('chat'); }
                if (!ats.length) return st.left % 4 ? null : this.seq(...this.count(3, 's'));
                return this.goOrTele(rows, hx, hy, ats[0][0], ats[0][1], st, true);
            }
            const score = ([x, y]) => ats.filter(([p, q]) => Math.abs(p - x) <= 4 && Math.abs(q - y) <= 3).length * 100 - Math.max(Math.abs(x - hx), Math.abs(y - hy));
            fresh.sort((p, q) => score(q) - score(p));
            const [tx, ty] = fresh[0];
            st.looked.push(`${tx},${ty}`);
            this.lookingAt = [tx, ty]; b('farlook');
            return this.seq(';', ...this.cursorKeys(hx, hy, tx, ty), '.');
        }
        case 'questRetry': {
            done();
            if (this.questOk || !this.questExpelled || this.questRetried) return null;
            this.questRetried = true; b('questLoca');
            this.agenda.splice(1, 0, { k: 'levelport', name: 'loca' }, { k: 'map' });
            return null;
        }
        case 'minesInfo': {
            // Open the debug-mode level menu to read where the Mines and
            // Minetown are (dungeon.c print_dungeon()), then cancel it.
            done(); this.readMines = true; return '\x16';
        }
        case 'toBranch': {
            done();
            if (!this.minesTop) return null;
            this.levelNum = this.minesTop - 1; this.stats.levelport++; return '\x16';
        }
        case 'minesEntry': {
            // On the branch level: take a down staircase; on arrival, look
            // (':') at the up staircase underfoot. "branch staircase up to
            // the Dungeons of Doom" means the Mines; otherwise go back up
            // and try the other one. Stairs under the hero are not drawn,
            // so their places are remembered.
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const lv = s.dnum || 0;
            st.branch ??= lv;
            if (lv > st.branch) {
                if (/branch (?:staircase|ladder) up to the Dungeons of Doom/u.test(top)) { done(); this.inMines = true; this.minesDepth = 1; b('minesEntered'); return null; }
                if (st.phase === 'looked') { st.phase = 'back'; st.bad.push(st.tried); return '<'; }
                st.phase = 'looked'; return ':';
            }
            st.phase = 'go';
            st.downs ??= [];
            for (const [x, y] of this.findMap(rows, />/u)) if (!st.downs.some(([p, q]) => p === x && q === y)) st.downs.push([x, y]);
            st.bad ??= [];
            const cand = st.downs.filter(([x, y]) => !st.bad.includes(`${x},${y}`));
            if (!cand.length) { done(); return null; }
            const [tx, ty] = cand[0];
            if (tx === hx && ty === hy) { st.tried = `${hx},${hy}`; return '>'; }
            return this.goOrTele(rows, hx, hy, tx, ty, st, false);
        }
        case 'shopAct10': return this.shopAct10(st, rows, hx, hy, top, s, done);
        case 'polyStat': {
            done();
            if (/golem|appears|You feel shuddering vibrations/u.test(top)) b('polypileSeen');
            return null;
        }
        case 'polyLive10': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0 || (this.polyBack && st.left < st.n - 3)) { this.polyBack = false; done(); return null; }
            if (st.left === st.n - 1) this.polyBack = false;
            const adj = this.adjMonsters(rows, hx, hy);
            // A monster in view within 7 squares: gazers gaze (dogaze()
            // needs one the hero can see), others use #monster on it.
            const seen = this.findMap(rows, MON_RE).filter(([x, y]) => !(x === hx && y === hy) && Math.max(Math.abs(x - hx), Math.abs(y - hy)) <= 7 && !(this.petPos && this.petPos[0] === x && this.petPos[1] === y));
            const gazer = /umber hulk|pyrolisk/u.test(st.form || '');
            if (this.chance(seen.length ? (gazer ? 0.75 : 0.3) : 0.06)) {
                b('monsterAbility');
                if (adj.length) this.target = this.dirKey(...this.pick(adj));
                else this.target = this.monDir || this.randDir();
                return this.ext('monster');
            }
            if (!seen.length && this.chance(0.05)) { this.createText = this.pick(FIGHTERS); return '\x07'; }
            if (/You see here .*corpse/u.test(top) && !BAD_CORPSE.test(top) && this.chance(0.3)) return 'e';
            return null;
        }
        case 'offerHere': {
            done();
            if (!/corpse/u.test(top)) return null;
            b('offerHere'); return this.ext('offer');
        }
        case 'tipHat': {
            done();
            const adj = this.adjMonsters(rows, hx, hy);
            this.tipTarget = adj.length ? this.dirKey(...this.pick(adj)) : (this.monDir || this.randDir());
            // The hat worn: the wished one, or one worn already (the wish
            // then said "You are already wearing a hat").
            const worn = [...this.inv].find(([, v]) => /\b(?:helm|hat|fedora|pot|cornuthaum|helmet|cap|kabuto|Mitre)\b.*being worn/u.test(v.name));
            this.tipHat = worn ? worn[0] : letter(st.tag) || '?';
            b('tip'); return this.ext('tip');
        }
        case 'chatMon': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjacentGlyph(rows, hx, hy, new RegExp(st.glyph || '@', 'u'));
            if (adj.length) { done(); b('chatMon'); this.target = this.dirKey(...this.pick(adj)); return this.ext('chat'); }
            if (st.adjOnly) return this.seq(...this.count(1, 's'));
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, new RegExp(st.glyph || '@', 'u'))) { if (x === hx && y === hy) continue; const d = info.dist[y * 80 + x]; if (d > 0 && d < bd) { bd = d; best = [x, y]; } }
            if (best) return this.stepToward(info, hx, hy, best[0], best[1]) || this.seq(...this.count(2, 's'));
            return this.seq(...this.count(2, 's'));
        }
        case 'fightBack': {
            done();
            if (!this.offDir) return null;
            b('fightBack'); return this.seq('F', this.dirKey(-this.offDir[0], -this.offDir[1]));
        }
        case 'walkAbout': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const dirs = DIRS8.filter(([dx, dy]) => { const c = this.cell(rows, hx + dx, hy + dy); return this.walkable(c) && !MON_RE.test(c.ch); });
            b('walk');
            return dirs.length ? this.dirKey(...this.pick(dirs)) : this.randDir();
        }
        case 'restUntil': {
            // Rest (searching) until the turn counter passes a mark; monsters
            // that come are fought by ordinary play.
            const t = s.turn ?? 0;
            st.mark ??= st.after != null ? st.after : t + (st.more || 200);
            if (t >= st.mark) { done(); b('rested'); return null; }
            if (this.adjMonsters(rows, hx, hy).length) return null;
            if (s.hunger === 'Hungry' || s.hunger === 'Weak') return null;
            return this.seq(...this.count(Math.min(200, Math.max(5, st.mark - t)), 's'));
        }
        case 'letHit': {
            // Stand still beside a mind flayer and let its tentacles reach.
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            return 's';
        }
        case 'toMinetown': {
            done();
            if (!this.minetnDepth || (s.dnum || 0) >= this.minetnDepth) return null;
            b('portMinetown'); this.agenda.splice(0, 0, { k: 'levelport', name: 'minetn' }, { k: 'map' });
            return null;
        }
        case 'shopFind10': {
            // After object detection a shop is a room packed with objects:
            // debug-mode ^T onto an object in the densest cluster (five or
            // more within 4 columns and 2 rows), another if that one fails.
            if (this.shop) { done(); b('shopFound'); return null; }
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            st.tried ??= [];
            const objs = this.findMap(rows, OBJ_RE).filter(([x, y]) => !(x === hx && y === hy));
            let best = null; let bestN = 0;
            for (const [x, y] of objs) {
                if (st.tried.some(([p, q]) => Math.abs(p - x) <= 2 && Math.abs(q - y) <= 1)) continue;
                const n = objs.filter(([p, q]) => Math.abs(p - x) <= 4 && Math.abs(q - y) <= 2).length;
                if (n > bestN) { bestN = n; best = [x, y]; }
            }
            if (!best || bestN < 5) { done(); b('noShopCluster'); return null; }
            st.tried.push(best); b('teleShop');
            return this.seq('\x14', ...this.cursorKeys(hx, hy, best[0], best[1]), '.');
        }
        case 'castForgotten': {
            // A spell the spell menu marks forgotten ('*' after its level)
            // first (spell.c spelleffects(): "knowledge ... is twisted").
            done(); this.spellWant = '*'; this.wantForgotten = true; b('castForgotten'); return 'Z';
        }
        case 'dismount': { done(); if (!this.riding) return null; b('dismount'); return this.ext('ride'); }
        case 'lootSteed': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjacentGlyph(rows, hx, hy, /u/u);
            if (!adj.length) return this.seq(...this.count(2, 's'));
            done(); b('lootSteed');
            this.lootDir = this.dirKey(...this.pick(adj));
            return this.ext('loot');
        }
        default: done(); return null;
        }
    };

    // Walk or travel to (tx, ty); after three tries that left the hero
    // where he was, debug-mode ^T there (beside it when `beside`).
    P.goOrTele = function goOrTele(rows, hx, hy, tx, ty, st, beside) {
        const key = `${tx},${ty}`;
        if (st.goal !== key) { st.goal = key; st.walks = 0; st.from = null; }
        if (st.from === `${hx},${hy}`) st.walks++;
        st.from = `${hx},${hy}`;
        if (st.walks >= 3) {
            st.walks = 0;
            let dest = [tx, ty];
            if (beside) {
                const free = DIRS8.map(([dx, dy]) => [tx + dx, ty + dy]).filter(([x, y]) => y >= 1 && y <= 21 && /[.#<>{_]/u.test(this.cell(rows, x, y).ch) && !this.cell(rows, x, y).dec);
                if (free.length) dest = free[(st.teleN = (st.teleN || 0) + 1) % free.length];
            }
            b10s(this, 'tele');
            return this.seq('\x14', ...this.cursorKeys(hx, hy, dest[0], dest[1]), '.');
        }
        { const dk = this.doorKey(rows, hx, hy, rows[0].text); if (dk) return dk; }
        if (/You bump into a door|Ouch!  You bump/u.test(rows[0].text)) {
            const doors = DIRS8.filter(([dx, dy]) => (!dx || !dy) && this.cell(rows, hx + dx, hy + dy).ch === '+' && !this.cell(rows, hx + dx, hy + dy).dec);
            if (doors.length) return this.seq('o', this.dirKey(...this.pick(doors)));
        }
        return this.goFar(this.mapInfo(rows, hx, hy), hx, hy, tx, ty);
    };

    P.roleName = function roleName() {
        const r = this.role; const g = (this.seg.nethackrc.match(/gender:(\w+)/u) || [])[1] || '';
        if (r === 'Caveman' || r === 'Priest') return g === 'female' ? (r === 'Caveman' ? 'Cavewoman' : 'Priestess') : r;
        return r;
    };

    // The level number on the status line: Dlvl N, or the Quest's Home N.
    P.levelNumber = function levelNumber(s) {
        if (s.dnum) return s.dnum;
        const m = String(s.dlvl || '').match(/Home (\d+)/u);
        return m ? Number(m[1]) : 0;
    };

    // One shop billing action: batch 9's shopAct(), plus theft by
    // teleport (the Kops: shk.c u_left_shop(), call_kops()), a napping
    // shopkeeper (dopay()) and paying an angry one.
    P.shopAct10 = function shopAct10(st, rows, hx, hy, top, s, done) {
        const b = (k) => b10s(this, k);
        if (!this.shop) { done(); return null; }
        const unpaid = [...this.inv].filter(([, it]) => /unpaid/u.test(it.name));
        const info = this.mapInfo(rows, hx, hy);
        switch (st.act) {
        case 'teleOutShop': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            if (!st.inv) { st.inv = true; this.reading = 'inv'; return 'i'; }
            if (!unpaid.length) {
                if (/for sale|You see here|There are (?:several|many) objects|Things that are here/u.test(top) && !st.picked) { st.picked = true; st.inv = false; return ','; }
                st.picked = false;
                const objs = this.findMap(rows, OBJ_RE).filter(([x, y]) => info.dist[y * 80 + x] > 0 && info.dist[y * 80 + x] <= 10);
                if (!objs.length) { done(); return null; }
                objs.sort((p, q) => info.dist[p[1] * 80 + p[0]] - info.dist[q[1] * 80 + q[0]]);
                return this.goTo(info, hx, hy, objs[0][0], objs[0][1]);
            }
            const out = this.shop.outside;
            if (!out) { done(); return null; }
            const [ox, oy] = out.split(',').map(Number);
            // Two squares beyond the square outside the door.
            const ex = this.shop.entry.split(',').map(Number);
            const tx = Math.max(1, Math.min(78, ox + 2 * Math.sign(ox - ex[0]))); const ty = Math.max(1, Math.min(20, oy + 2 * Math.sign(oy - ex[1])));
            done(); b('teleOutShop'); this.shopAngry = true;
            this.getposKeys = [...this.cursorKeys(hx, hy, tx, ty), '.'];
            return '\x14';
        }
        case 'napping': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const L = this.sleepTag && this.tagged[this.sleepTag];
            const shks = this.findMap(rows, /@/u).filter(([x, y]) => !(x === hx && y === hy) && Math.max(Math.abs(x - hx), Math.abs(y - hy)) <= 8);
            if (!L || !shks.length) { done(); return null; }
            const [sx, sy] = shks[0];
            const dx = sx - hx; const dy = sy - hy;
            if (st.zapped) { done(); b('payNapping'); this.itemized = this.chance(0.5) ? 'y' : 'n'; return 'p'; }
            if (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) {
                st.zapped = true; b('zapShk'); this.angerIntent = true;
                this.intent = { letters: [L] }; this.target = this.dirKey(Math.sign(dx), Math.sign(dy)); return 'z';
            }
            return this.stepToward(info, hx, hy, sx, sy + (Math.abs(dy) > Math.abs(dx) ? 0 : 0)) || this.seq(...this.count(2, 's'));
        }
        case 'payAngry': {
            // Walk back to the shopkeeper (angry, or following the hero)
            // and pay.
            st.left = st.left ?? 30;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjacentGlyph(rows, hx, hy, /@/u);
            if (adj.length || st.left < 5) { done(); b('payAngry'); this.itemized = this.chance(0.5) ? 'y' : 'n'; return 'p'; }
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /@/u)) { if (x === hx && y === hy) continue; const d = info.dist[y * 80 + x]; if (d > 0 && d < bd) { bd = d; best = [x, y]; } }
            if (best) return this.goFar(info, hx, hy, best[0], best[1]);
            done(); return null;
        }
        default: return this.shopAct(st, rows, hx, hy, top, s, done);
        }
    };

    // ---------------------------------------------------------------- prompts
    P.prompt10 = function prompt10(t) {
        const b = (k) => b10s(this, k);
        // paranoid_confirmation: a "yes" typed in full or anything else; the
        // bot declines with ESC rather than typing into the line.
        if (/\[yes\|n\]/u.test(t)) { b('paranoidNo'); return '\x1b'; }
        if (/Force the mount to succeed\?/u.test(t)) { const y = this.chance(0.75); if (y) { this.riding = true; b('forceMount'); } return y ? 'y' : 'n'; }
        if (/^adjust\?/u.test(t)) { b('adjustAsked'); return this.opts.adjust === false && !this.questExpelled ? 'n' : 'y'; }
        if (this.readMines && /To what level do you want to teleport\?/u.test(t)) {
            if (this.readMinesOpened) { this.readMines = false; this.readMinesOpened = false; return '\x1b'; }
            this.readMinesOpened = true; return this.seq('?', '\n');
        }
        // #tip: the hat if it is offered (the one worn), else the first letter.
        if (this.tipHat && /What do you want to tip\? \[([^\]]*)\]/u.test(t)) {
            const spec = t.match(/\[([^\]]*)\]/u)[1].split(' or ')[0].replace(/[^a-zA-Z]/gu, '');
            // A worn hat is accepted although the prompt lists only containers.
            const L = /^[a-zA-Z]$/u.test(this.tipHat) ? this.tipHat : spec[0];
            this.tipHat = null; if (L) return L;
        }
        if (/What do you want to (?:remove|take off)\?/u.test(t) && !this.intent && (this.mode === 'polydeep' || this.mode === 'spellmind')) return '\x1b';
        if (this.tipTarget && /At whom\? \(in what direction\)|In what direction/u.test(t)) { const k = this.tipTarget; this.tipTarget = null; return k; }
        if (/Do you want to remove the saddle from/u.test(t)) { b('removeSaddle'); return 'y'; }
        if (this.lootDir && /Loot in what direction\?|In what direction/u.test(t)) { const k = this.lootDir; this.lootDir = null; return k; }
        if (/There is .* here; (?:sacrifice|offer) it\?|sacrifice it\?/u.test(t)) return this.chance(0.9) ? 'y' : 'n';
        if (/You are currently \d+ and require/u.test(t)) return null;
        // Normal-mode descent: the Mines branch staircase looked at.
        return null;
    };

    // ---------------------------------------------------------------- menus
    P.menu10 = function menu10(rows, all) {
        if (this.wantForgotten && /Choose which spell to cast/u.test(all)) {
            this.wantForgotten = false;
            const gone = [];
            for (const r of rows) { const m = r.text.match(/(?:^|\s)[a-zA-Z] - (.+?)\s+\d+\*\s+[a-z]+\s+\d+%/u); if (m) gone.push(m[1].trim()); }
            if (gone.length) { this.spellWant = this.pick(gone); b10s(this, 'forgottenPicked'); }
            return null; // batch 9's menu9 casts spellWant
        }
        if (this.readMines && /Level teleport to where|\w+: \d+|The Dungeons of Doom/u.test(all)) {
            for (const r of rows) {
                const m = r.text.match(/The Gnomish Mines: levels? (\d+)(?: to (\d+))?/u);
                if (m) this.minesTop = Number(m[1]);
                const t = r.text.match(/\bminetn: (\d+)/u);
                if (t) this.minetnDepth = Number(t[1]);
                const e = r.text.match(/\bminend: (\d+)/u);
                if (e) this.minendDepth = Number(e[1]);
            }
            const pg = all.match(/\((\d+) of (\d+)\)/u);
            if (pg && Number(pg[1]) < Number(pg[2]) && !(this.minesTop && this.minetnDepth)) return '>';
            b10s(this, this.minesTop ? 'minesInfo' : 'minesInfoMissing');
            this.readMines = false; this.readMinesOpened = false;
            return '\x1b';
        }
        return null;
    };

    // ---------------------------------------------------------------- free play
    P.modeAction10 = function modeAction10(rows, hx, hy, top, s, info) {
        // Real play eats fresh corpses underfoot now and then (eat.c).
        if (/You see here .*corpse|There is .*corpse here/u.test(top) && !BAD_CORPSE.test(top) && !this.satiated && this.turn - (this.lastKill ?? -1e9) < 40 && this.chance(this.mode === 'descent' ? 0.5 : 0.3)) {
            b10s(this, 'eatCorpse'); return 'e';
        }
        switch (this.mode) {
        case 'spellmind':
            if (s.pw >= 5 && this.chance(0.06)) { this.spellWant = '*'; return 'Z'; }
            break;
        case 'polydeep':
            if (this.chance(0.03)) { this.target = this.monDir || this.randDir(); return this.ext('monster'); }
            break;
        case 'minetown':
            if (this.shop && this.chance(0.4)) { const k = this.shopAction(rows, hx, hy, top, s, info); if (k) return k; }
            break;
        case 'steed':
            if (!this.riding) {
                const steeds = this.adjacentGlyph(rows, hx, hy, /u/u);
                if (steeds.length && this.chance(0.3)) { const [dx, dy] = this.pick(steeds); this.target = this.dirKey(dx, dy); b10s(this, 'remount'); return this.ext('ride'); }
            }
            break;
        case 'descent':
            if (this.chance(0.01)) { const c = this.pick(['\x10', '\x18', '\x0f', ':', '#overview', '#terrain']); return c.startsWith('#') ? this.ext(c.slice(1)) : c; }
            break;
        default: break;
        }
        if (this.inv.size && this.chance(this.mode === 'descent' ? 0.04 : 0.03)) return this.useInv(rows, hx, hy);
        return null;
    };
}
