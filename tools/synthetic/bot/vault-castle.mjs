// Batch 9 family behaviour for bot/play.mjs's Bot: agendas, agenda steps,
// prompts, menus and free play for the vault, wizard, castle, spells,
// polyplay, shopbill, elbereth and wander families (see bot-vault-castle.mjs and
// README.md). Installed onto Bot.prototype after late-game.mjs and save-restore.mjs; it
// wraps their hooks and hands everything it does not handle back to them,
// and reuses bot8's agenda steps (those marked b8). Every choice reads the
// bot's own seeded PRNG, so the bot stays deterministic for a game
// specification.
export const VAULT_CASTLE_FAMILIES = new Set(['vault', 'wizard', 'castle', 'spells', 'polyplay', 'shopbill', 'elbereth', 'wander']);
const DIRS8 = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const MON_RE = /[A-HJ-Za-z&;:'@]/u;
// Spells that ask for a direction (objects.h IMMEDIATE or RAY); the others
// are NODIR. Healing spells aim at the hero ('.') most of the time.
const DIR_SPELLS = /^(?:force bolt|drain life|magic missile|cone of cold|fireball|finger of death|sleep|slow monster|teleport away|knock|wizard lock|dig|polymorph|cancellation|healing|extra healing|stone to flesh)$/u;
const SELF_SPELLS = /^(?:healing|extra healing|stone to flesh)$/u;
// Monsters that respect Elbereth (monmove.c onscary()) and ones that do
// not: humans and elves ('@'), minotaurs, shopkeepers, guards, priests.
const RESPECT = ['jackal', 'hill orc', 'gnome lord', 'soldier ant', 'giant beetle', 'wolf', 'gnoll', 'kobold lord', 'dingo', 'coyote', 'gecko', 'hobgoblin', 'Mordor orc', 'giant rat', 'dwarf zombie', 'iguana', 'brown pudding'];
const IGNORE = ['Woodland-elf', 'watchman', 'minotaur', 'human zombie', 'Grey-elf', 'soldier', 'werejackal'];
const SELL_ITEMS = ['ruby', 'diamond', '2 scrolls of identify', 'magic marker', 'wand of digging', 'crystal ball', 'elven mithril-coat', 'unicorn horn', 'magic lamp', '3 potions of healing',
    'spellbook of light', 'emerald', 'ring of free action', 'amulet of ESP', 'pair of speed boots', 'silver saber', 'expensive camera', '2 worthless pieces of red glass'];

export function install(Bot) {
    const P = Bot.prototype;

    // ---------------------------------------------------------------- hooks
    const buildAgenda7 = P.buildAgenda7;
    P.buildAgenda7 = function buildAgenda9w() { return VAULT_CASTLE_FAMILIES.has(this.mode) ? this.buildAgenda9() : buildAgenda7.call(this); };
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda9w(st, rows, hx, hy, top, done) {
        if (st.b9) return this.runAgenda9(st, rows, hx, hy, top, done);
        return runAgenda7.call(this, st, rows, hx, hy, top, done);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt9w(t) { const k = VAULT_CASTLE_FAMILIES.has(this.mode) ? this.prompt9(t) : null; return k != null ? k : prompt7.call(this, t); };
    const menu7 = P.menu7;
    P.menu7 = function menu9w(rows, all) { const k = VAULT_CASTLE_FAMILIES.has(this.mode) ? this.menu9(rows, all) : null; return k != null ? k : menu7.call(this, rows, all); };
    const modeAction7 = P.modeAction7;
    P.modeAction7 = function modeAction9w(rows, hx, hy, top, s, info) {
        if (VAULT_CASTLE_FAMILIES.has(this.mode)) return this.modeAction9(rows, hx, hy, top, s, info);
        return modeAction7.call(this, rows, hx, hy, top, s, info);
    };
    const observe = P.observe;
    P.observe = function observe9(top) {
        if (VAULT_CASTLE_FAMILIES.has(this.mode)) {
            const b9 = (k) => { this.stats.b9 ??= {}; this.stats.b9[k] = (this.stats.b9[k] || 0) + 1; };
            if (/You return to .* form|You feel like a new|You turn into|You transform into|Your new form doesn't seem|You become (?:a|an) /u.test(top) && top !== this.lastPolyTop) { this.lastPolyTop = top; b9('polyChange'); if (/You return to/u.test(top)) this.polyBack = true; }
            if (/Suddenly one of the Vault's guards enters|Someone else has entered the Vault/u.test(top)) b9('guardEnters');
            if (/drop that gold and follow me|Please follow me/u.test(top)) { this.guardSaysFollow = true; if (/drop that gold/u.test(top)) this.guardWantsGold = true; }
            // A cursed book (or a spell) blinded the hero: cure it, so the
            // other books can still be read.
            if (this.mode === 'spells' && /Being blind, you cannot read/u.test(top) && (this.cures = (this.cures || 0) + 1) <= 3) {
                const t = `cure${this.cures}`;
                this.agenda.unshift({ k: 'wish', text: 'blessed potion of extra healing', tag: t }, { k: 'use', key: 'q', tag: t });
                b9('cureBlind');
            }
            if (this.mode === 'spells' && /You don't have enough energy to cast/u.test(top) && top !== this.lastEnergyTop && (this.energyN = (this.energyN || 0) + 1) <= 4) {
                const t = `energy${this.energyN}`;
                this.agenda.unshift({ k: 'wish', text: 'blessed potion of gain energy', tag: t }, { k: 'use', key: 'q', tag: t });
                b9('moreEnergy');
            }
            this.lastEnergyTop = top;
            if (/turns to flee/u.test(top) && top !== this.lastFleeTop) b9('flee');
            this.lastFleeTop = top;
        }
        return observe.call(this, top);
    };

    // ---------------------------------------------------------------- agendas
    P.buildAgenda9 = function buildAgenda9() {
        const a = []; const o = this.opts; const R = this.rng;
        this.marks = []; this.stats.b8 = {}; this.stats.b9 = {};
        let tagN = 0;
        const tag = () => `t${tagN++}`;
        const wish = (text) => { const t = tag(); a.push({ k: 'wish', text, tag: t }); return t; };
        const use = (key, t, extra = {}) => a.push(extra.dir === 'wall' || extra.dir === 'back' || extra.dir === '>' ? { k: 'use8', b8: true, key, tag: t, ...extra } : { k: 'use', key, tag: t, ...extra });
        const ext = (name, extra = {}) => a.push({ k: 'ext', name, ...extra });
        const step = (k, extra = {}) => a.push({ k, b9: true, ...extra });
        const step8 = (k, extra = {}) => a.push({ k, b8: true, ...extra });
        const create = (text) => a.push({ k: 'create', text });
        const fight = (n) => a.push({ k: 'fight', n });
        const wait = (n) => a.push({ k: 'wait', n });
        const stepOff = () => a.push({ k: 'stepOff' });
        const port = (dest) => { a.push(typeof dest === 'number' ? { k: 'levelport', num: dest } : { k: 'levelport', name: dest }); a.push({ k: 'map' }); };
        const intrinsic = (name, count) => a.push({ k: 'intrinsic', name, count });
        const K = { a, wish, use, ext, step, step8, create, fight, wait, stepOff, port, intrinsic, tag };
        // A restored segment starts with the message history, as in batch 8.
        if (o.afterRestore) {
            for (let i = 0; i < (o.hist || 1); i++) step8('key8', { keys: ['\x10'], stat: 'histAfterRestore' });
            if (this.chance(0.4)) step8('key8', { keys: ['i'] });
        }
        if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
        if (o.armor) { const t = wish(o.armor); use('W', t); }
        switch (this.mode) {
        case 'vault': this.vaultAgenda(K); break;
        case 'wizard': this.wizardAgenda(K); break;
        case 'castle': this.castleAgenda(K); break;
        case 'spells': this.spellAgenda(K); break;
        case 'polyplay': this.polyAgenda(K); break;
        case 'shopbill': this.shopAgenda(K); break;
        case 'elbereth': this.elberethAgenda(K); break;
        default: break; // wander: ordinary play
        }
        return a;
    };

    // Vault guards (vault.c): teleport into a closed vault found on the
    // debug-mode map, wait for the guard, answer him, then follow, refuse,
    // drop the gold, dig or teleport out, or die there (end.c paygd()).
    P.vaultAgenda = function vaultAgenda({ a, wish, use, step, step8, wait, stepOff }) {
        const o = this.opts; const R = this.rng;
        if (o.vaultLevel) {
            // Not every level has a vault (mklev.c makerooms() tries one on
            // half of them): try up to ten levels from vaultLevel down.
            const lv = []; for (let n = o.vaultLevel; lv.length < 10; n++) lv.push(n);
            step('vaultHunt', { levels: lv });
            a.push({ k: 'vaultWalk' }); a.push({ k: 'vaultWalk' });
            if (o.pickGold) a.push({ k: 'pickHere' });
            a.push({ k: 'vaultWalk' });
            if (o.pickGold && this.chance(0.5)) a.push({ k: 'pickHere' });
        }
        let dig = null;
        if (o.after === 'digOut' || o.digFirst) dig = wish(this.pick(['wand of digging', 'pick-axe', 'wand of digging']));
        if (o.digFirst) { step('inVault', {}); use(null, dig, { dir: 'wall' }); }
        if (o.after === 'die') a.push({ k: 'wish', text: 'wand of death', tag: 'death' });
        // Deaf, the guard's questions take their silent forms (vault.c).
        if (o.deaf) a.push({ k: 'intrinsic', name: 'deafness', count: R.range(200, 400) });
        step('waitGuard', { n: 30 });
        switch (o.after) {
        case 'follow': case 'pickFollow': step('followGuard', { n: R.range(40, 90) }); break;
        case 'followDrop': step('followGuard', { n: R.range(40, 90), drop: true }); break;
        case 'dropFirst': step8('key8', { keys: ['d', '$'], stat: 'dropGold' }); step('followGuard', { n: R.range(40, 90) }); break;
        case 'stay': step('stayPut', { n: R.range(8, 20) }); break;
        case 'portOut': wait(R.range(2, 6)); a.push({ k: 'levelport', num: Math.max(1, (o.vaultLevel || 5) + this.pick([-2, -1, 1, 2])) }); wait(R.range(5, 15)); break;
        case 'die': step8('dieFlag'); a.push({ k: 'use', key: 'z', tag: 'death', dir: '.' }); break;
        case 'digOut': use(null, dig, { dir: 'wall' }); step('walkOut', { n: 12 }); wait(R.range(3, 10)); break;
        default: break;
        }
        if (this.chance(0.4)) { stepOff(); a.push({ k: 'pickHere' }); }
        // Still shut in the vault (the guard left, or never came): leave by
        // level teleport.
        step('leaveVault', {});
    };

    // The Wizard of Yendor (wizard.c): killing him sets u.uevent.udemigod,
    // after which allmain.c calls intervene() every 50-299 turns; carrying
    // the Amulet calls amulet() every turn and draws him to steal it.
    P.wizardAgenda = function wizardAgenda({ a, wish, use, step, step8, create, fight, wait }) {
        const o = this.opts; const R = this.rng;
        if (o.mr) { const t = wish('blessed +2 cloak of magic resistance'); use('W', t); }
        for (let i = 0; i < (o.food || 2); i++) wish(this.pick(['2 food rations', '3 cram rations', '4 lembas wafers']));
        if (o.variant === 'amulet' || o.variant === 'both') {
            wish('Amulet of Yendor'); wait(R.range(3, 10));
            // Picking the Amulet up from the floor (pickup.c, wizard.c).
            if (this.chance(0.5)) { step('dropNamed', { re: 'Amulet of Yendor' }); wait(2); a.push({ k: 'pickHere' }); }
        }
        if (o.variant !== 'loiter') {
            create('Wizard of Yendor');
            if (o.variant === 'amulet') { fight(R.range(6, 14)); wait(R.range(5, 20)); }
            else if (o.killHow === 'wizkill') step8('wizkill', { n: 2 });
            else { fight(R.range(10, 20)); step8('wizkill', { n: 2 }); }
            if (o.variant === 'amulet' && this.chance(0.5)) { create('Wizard of Yendor'); step8('wizkill', { n: 2 }); }
        }
        step('loiter', { n: Math.round(this.budget * 0.7), portAway: o.portAway });
    };

    // The Castle drawbridge (dbridge.c, zap.c, music.c, dig.c): find it on
    // the debug-mode map, stand west of it and open, close or destroy it
    // with wands, the force bolt spell, the passtune or a pick, sometimes
    // with the hero or monsters on the bridge or in the portcullis.
    P.castleAgenda = function castleAgenda({ a, wish, use, step, step8, create, wait }) {
        const o = this.opts; const R = this.rng;
        const kits = o.kits || [];
        const tags = {};
        const need = (k, text) => { if (!tags[k]) tags[k] = wish(text); return tags[k]; };
        for (const k of kits) {
            if (k === 'open' || k === 'standLock' || k === 'portcullis' || k === 'monsters') need('open', 'wand of opening');
            if (k === 'lock' || k === 'standLock' || k === 'portcullis' || k === 'monsters') need('lock', 'wand of locking');
            if (k === 'strike' || k === 'monsters') need('strike', 'wand of striking');
            if (k === 'tune' || k === 'mastermind') need('instr', o.instrument || 'wooden flute');
            if (k === 'dig') need('dig', this.pick(['wand of digging', 'wand of digging', 'pick-axe']));
            if (k === 'forcebolt') { const b = need('book', 'blessed spellbook of force bolt'); a.push({ k: 'use', key: 'r', tag: b }); }
        }
        if (o.afterRestore) a.push({ k: 'map' });
        else { a.push({ k: 'levelport', name: 'castle' }); a.push({ k: 'map' }); }
        step('toBridge', { tries: 40 });
        for (const k of kits) {
            switch (k) {
            case 'open': step('atBridge', { act: 'zap', tag: tags.open, stat: 'zapOpen' }); wait(2); break;
            case 'tune': step('atBridge', { act: 'play', tag: tags.instr, tune: 'right', stat: 'tune' }); wait(2); break;
            case 'mastermind': for (let i = 0; i < R.range(2, 4); i++) step('atBridge', { act: 'play', tag: tags.instr, tune: 'random', stat: 'mastermind' }); break;
            case 'strike': step('atBridge', { act: 'zap', tag: tags.strike, stat: 'zapStrike' }); wait(2); break;
            case 'lock': step('atBridge', { act: 'zap', tag: tags.lock, stat: 'zapLock' }); break;
            case 'standLock': step('atBridge', { act: 'zap', tag: tags.open, stat: 'zapOpen', ifClosed: true }); step('onBridge', { dx: 0, tag: tags.lock, stat: 'standLock' }); wait(2); break;
            case 'portcullis': step('atBridge', { act: 'zap', tag: tags.open, stat: 'zapOpen', ifClosed: true }); step('onBridge', { dx: 1, tag: tags.lock, stat: 'portLock' }); wait(2); break;
            case 'monsters':
                step('atBridge', { act: 'zap', tag: tags.open, stat: 'zapOpen', ifClosed: true });
                step('onBridge', { dx: 0, tag: null, stat: 'onBridge' });
                for (let i = 0; i < R.range(2, 3); i++) create(this.pick(['soldier', 'jackal', 'gnome lord', 'hill orc', 'giant beetle', 'dwarf']));
                step('backOff', {});
                step('atBridge', { act: 'zap', tag: this.chance(0.5) ? tags.lock : tags.strike, stat: 'zapMonsters' });
                break;
            case 'dig': step('atBridge', { act: 'zapOrApply', tag: tags.dig, stat: 'digBridge' }); break;
            case 'kick': step('atBridge', { act: 'kick', stat: 'kickBridge' }); break;
            case 'forcebolt': step('atBridge', { act: 'cast', spell: 'force bolt', stat: 'forceBolt' }); wait(2); break;
            default: break;
            }
        }
        if (o.enter) step('enterCastle', { tries: 40 });
    };

    // Spellcasting (spell.c): blessed books of several schools learned, then
    // each spell cast, at monsters, at the hero, down or at walls; also at
    // low energy, confused, in metal armor and after #enhance.
    P.spellAgenda = function spellAgenda({ a, wish, use, step, create, wait, intrinsic }) {
        const o = this.opts; const R = this.rng;
        if (o.metal) { const t = wish(this.pick(['plate mail', 'bronze plate mail', 'splint mail', 'iron shoes'])); use('W', t); }
        this.spellList = [...(o.books || [])];
        for (const b of o.books || []) {
            const t = wish(`${this.weighted([['blessed ', 17], ['', 2], ['cursed ', 1]])}spellbook of ${b}`);
            // Study again: a monster or the pet interrupts it often, and a
            // second read continues it (spell.c study_book()).
            a.push({ k: 'wizkill', b8: true, n: 2 });
            a.push({ k: 'use', key: 'r', tag: t });
            a.push({ k: 'wizkill', b8: true, n: 2 });
            a.push({ k: 'use', key: 'r', tag: t });
        }
        for (let i = 0; i < (o.energy || 1); i++) { const t = wish('blessed potion of gain energy'); use('q', t); }
        if (o.afterRestore) this.spellList = null; // known spells read from the menu
        for (let i = 0; i < R.range(2, 3); i++) create(this.pick(['jackal', 'hill orc', 'gnome lord', 'kobold zombie', 'gnome zombie', 'giant rat', 'homunculus', 'water moccasin']));
        const casts = o.casts || 12;
        for (let i = 0; i < casts; i++) {
            if (o.confused && i === Math.floor(casts / 2)) intrinsic('confused', R.range(10, 25));
            if (o.enhance && i === Math.floor(casts * 0.7)) a.push({ k: 'ext', name: 'enhance' });
            if (i % 5 === 4) create(this.pick(['jackal', 'hill orc', 'gnome lord', 'human zombie', 'wraith', 'gnome mummy']));
            step('castOne', { idx: i });
        }
    };

    // Long polymorphed play (polyself.c, cmd.c domonability()): forms with a
    // #monster ability, played for 80-250 commands each until the form times
    // out or dies; polypiling (zap.c poly_obj()) with a wand zapped down.
    P.polyAgenda = function polyAgenda({ a, wish, use, step, step8, stepOff, wait }) {
        const o = this.opts; const R = this.rng;
        if (o.control) { const t = wish('blessed ring of polymorph control'); use('P', t); }
        // Breath and spit cost energy (polyself.c dobreathe(), dospit()).
        for (let i = 0; i < 2; i++) { const t = wish('blessed potion of gain energy'); use('q', t); }
        this.polyForms = o.forms || ['red dragon'];
        if (o.polypile) {
            const w = wish('wand of polymorph');
            for (const p of this.pick([['8 daggers', '6 arrows'], ['3 rings', '2 amulets'], ['5 scrolls of light', '4 potions of water'], ['10 rocks', '4 orcish helms'], ['6 elven daggers', '5 darts', '3 knives']])) { const t = wish(p); step8('dropTag', { tag: t, kind: 'obj' }); }
            use(null, w, { dir: '>' });
            if (this.chance(0.5)) use(null, w, { dir: '>' });
            a.push({ k: 'pickHere' });
        }
        for (const f of this.polyForms) {
            switch (o.how) {
            case 'potion': { const t = wish('potion of polymorph'); a.push({ k: 'setPoly', text: f }); use('q', t); break; }
            case 'wand': { const t = wish('wand of polymorph'); a.push({ k: 'setPoly', text: f }); use('z', t, { dir: '.' }); break; }
            case 'trap': stepOff(); wish('polymorph trap'); a.push({ k: 'setPoly', text: f }); a.push({ k: 'stepBack' }); break;
            default: a.push({ k: 'poly', text: f }); break;
            }
            step('polyLive', { n: R.range(80, 250), form: f });
        }
    };

    // Shopkeeper billing (shk.c): a shop found on Dlvl 2-5 (mkroom.c makes
    // one on most shallow levels) or in Minetown; then items picked up and
    // used up unpaid, sold, paid for item by item, bought on credit, and
    // carried out unpaid.
    P.shopAgenda = function shopAgenda({ a, wish, use, step, step8, port }) {
        const o = this.opts; const R = this.rng;
        if (o.gold) wish(`${o.gold} gold pieces`);
        this.sellTags = [];
        for (const it of this.sample9(SELL_ITEMS, R.range(2, 4))) this.sellTags.push(wish(it));
        if ((o.acts || []).includes('sellBag') || (o.acts || []).includes('bagUnpaid')) { this.sackTag = wish('sack'); }
        if ((o.levels || []).length) step('shopHunt', { levels: [...o.levels] });
        for (const act of o.acts || []) step('shopAct', { act, tries: 12 });
        step8('shopStay', { n: R.range(10, 30), pick: true });
    };

    // Elbereth and scare monster (engrave.c, monmove.c onscary(), uhitm.c,
    // pickup.c): engrave, call up monsters that do or do not respect it,
    // then wait, fight, fire, smudge, rewrite or read it.
    P.elberethAgenda = function elberethAgenda({ a, wish, use, step, step8, create, wait, stepOff, intrinsic }) {
        const R = this.rng;
        const engr = (tool, text = 'Elbereth') => { step8('engrave', { tag: tool, text }); };
        const mons = (list, n) => { for (let i = 0; i < n; i++) create(this.pick(list)); };
        for (const kit of this.opts.kits || []) {
            stepOff(); stepOff();
            switch (kit) {
            case 'stand': engr(null); mons(RESPECT, R.range(2, 4)); for (let i = 0; i < R.range(3, 6); i++) wait(R.range(3, 8)); step8('key8', { keys: [':'] }); break;
            case 'attackFrom': engr(null); mons(RESPECT, R.range(2, 3)); step('attackAdj', { n: R.range(3, 7) }); step8('key8', { keys: [':'] }); break;
            case 'fireFrom': {
                const t = wish(this.pick(['12 darts', '8 daggers', '10 shuriken']));
                engr(null); mons(RESPECT, R.range(2, 3));
                for (let i = 0; i < R.range(2, 4); i++) a.push({ k: 'use', key: 't', tag: t, dir: 'mon' });
                step8('key8', { keys: [':'] });
                break;
            }
            case 'scare': {
                const t = wish(this.pick(['scroll of scare monster', 'cursed scroll of scare monster', 'blessed scroll of scare monster']));
                step8('dropTag', { tag: t, kind: 'obj' }); mons(RESPECT, R.range(2, 4)); wait(R.range(4, 10));
                a.push({ k: 'pickHere' }); wait(2); a.push({ k: 'dropAny' });
                step('dropNamed', { re: 'scare monster' }); a.push({ k: 'pickHere' });
                break;
            }
            case 'burned': { const w = wish(this.pick(['wand of fire', 'wand of lightning', 'athame'])); engr(w); mons(RESPECT, R.range(2, 3)); step('attackAdj', { n: R.range(2, 5) }); wait(4); step8('key8', { keys: [':'] }); break; }
            case 'blind': intrinsic('blinded', R.range(20, 40)); engr(null); step8('key8', { keys: [':'] }); mons(RESPECT, 2); wait(R.range(4, 10)); break;
            case 'levitate': { const r = wish('ring of levitation'); use('P', r); engr(null); step8('key8', { keys: [':'] }); a.push({ k: 'key', key: 'R' }); break; }
            case 'headstone': wish('grave'); step8('stepBack8'); stepOff(); wish('grave'); engr(null, this.pick(['Elbereth', 'Here lies', 'RIP'])); step8('key8', { keys: [':'] }); break;
            case 'ignorers': engr(null); mons(IGNORE, R.range(1, 3)); mons(RESPECT, 1); wait(R.range(4, 8)); step('attackAdj', { n: 2 }); break;
            case 'smudge': engr(null); mons(RESPECT, 2); step('attackAdj', { n: R.range(4, 8) }); step8('key8', { keys: [':'] }); engr(null); step8('key8', { keys: [':'] }); break;
            case 'rewrite': engr(null, this.pick(['Elbereth', 'ad aerarium', 'Elbereth Elbereth'])); engr(null, 'Elbereth'); engr(this.chance(0.5) ? null : wish('wand of fire'), 'Elbereth'); step8('key8', { keys: [':'] }); break;
            case 'peaceful': engr(null); create(this.pick(['peaceful gnome', 'peaceful dwarf', 'peaceful hill orc'])); mons(RESPECT, 1); wait(R.range(4, 8)); step('attackAdj', { n: 2 }); break;
            default: break;
            }
            if (this.chance(0.4)) step8('wizkill', { n: 3 });
        }
    };

    P.sample9 = function sample9(list, n) { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(this.rng.int(a.length), 1)[0]); return out; };

    // The drawbridge on the debug-mode map. A raised bridge shows its
    // glyph ('#') on the portcullis square in the castle wall (display.c
    // back_to_glyph() DBWALL), with wall above and below; the bridge span
    // (DRAWBRIDGE_UP, shown as moat '}') is beside it outside the wall.
    // The castle map may be flipped left to right (castle.lua sets only
    // noflipy), so the span is west or east of the wall. Returns the span
    // square; bridgeSide is the outward direction (-1 west, +1 east).
    P.findBridge = function findBridge(rows) {
        for (let y = 2; y <= 20; y++) for (let x = 2; x < 78; x++) {
            const c = this.cell(rows, x, y);
            if (c.dec || c.ch !== '#') continue;
            if (!this.isWall(this.cell(rows, x, y - 1)) || !this.isWall(this.cell(rows, x, y + 1))) continue;
            for (const side of [-1, 1]) {
                const span = this.cell(rows, x + side, y); const land = this.cell(rows, x + 2 * side, y);
                if (span.ch === '}' && !span.dec && land.ch !== '}' && !this.isWall(land)) { this.bridgeSide = side; return [x + side, y]; }
            }
        }
        return null;
    };

    // ---------------------------------------------------------------- steps
    P.runAgenda9 = function runAgenda9(st, rows, hx, hy, top, done) {
        const letter = (t) => (t ? this.tagged[t] ?? null : null);
        const s = this.status(rows);
        const b9 = (k) => { this.stats.b9[k] = (this.stats.b9[k] || 0) + 1; };
        const info = () => this.mapInfo(rows, hx, hy);
        switch (st.k) {
        // ---- vault
        case 'inVault': { done(); return null; }
        case 'vaultHunt': {
            if (this.vault) { done(); b9('vaultFound'); return null; }
            if (!st.levels.length) { done(); return null; }
            const n = st.levels.shift();
            this.agenda.splice(1, 0, { k: 'levelport', num: n }, { k: 'map' }, { k: 'vaultLook', b9: true }, st);
            done();
            return null;
        }
        case 'vaultLook': {
            // The map is drawn (^F) by the step before; a vault is a closed
            // 4x4 wall ring (bot7 findVault()). Teleport into it (^T).
            done();
            const v = this.findVault(rows);
            if (!v) return null;
            this.vault = v; this.stats.vault++;
            return this.seq('\x14', ...this.cursorKeys(hx, hy, v[0], v[1]), '.');
        }
        case 'leaveVault': {
            done();
            const v = this.vault;
            if (!v || hx < v[0] || hx > v[0] + 1 || hy < v[1] || hy > v[1] + 1) return null;
            b9('leaveVault');
            this.levelNum = Math.max(1, (s.dnum || 5) + this.pick([-2, -1, 1, 2])); return '\x16';
        }
        case 'waitGuard': {
            st.left = st.left ?? st.n;
            if (this.guardAsked || st.left-- <= 0) { done(); return null; }
            return this.seq(...this.count(this.pick([3, 5, 5, 8]), 's'));
        }
        case 'followGuard': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            if (st.drop && this.guardWantsGold && this.gold > 0 && !st.dropped) { st.dropped = true; b9('dropGold'); return this.seq('d', '$'); }
            const guards = this.findMap(rows, /@/u).filter(([x, y]) => !(x === hx && y === hy) && Math.max(Math.abs(x - hx), Math.abs(y - hy)) <= 12);
            if (!guards.length) return 's';
            const inf = info();
            guards.sort((p, q) => Math.max(Math.abs(p[0] - hx), Math.abs(p[1] - hy)) - Math.max(Math.abs(q[0] - hx), Math.abs(q[1] - hy)));
            const [gx, gy] = guards[0];
            if (Math.max(Math.abs(gx - hx), Math.abs(gy - hy)) <= 1) return 's';
            b9('follow');
            // Step to a free square beside the guard, nearest first.
            let best = null; let bd = 1e9;
            for (const [dx, dy] of DIRS8) {
                const x = gx + dx; const y = gy + dy; const d = inf.dist[y * 80 + x];
                if (d > 0 && d < bd) { bd = d; best = [x, y]; }
            }
            if (!best) return 's';
            return this.stepToward(inf, hx, hy, best[0], best[1]) || 's';
        }
        case 'stayPut': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            b9('stay');
            return this.seq(...this.count(this.pick([2, 3, 5]), 's'));
        }
        case 'walkOut': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const v = this.vault;
            if (v && (hx < v[0] - 1 || hx > v[0] + 2 || hy < v[1] - 1 || hy > v[1] + 2)) { done(); b9('outOfVault'); return null; }
            const dirs = DIRS8.filter(([dx, dy]) => { const c = this.cell(rows, hx + dx, hy + dy); return !c.dec ? /[.#]/u.test(c.ch) && !(v && hx + dx >= v[0] && hx + dx <= v[0] + 1 && hy + dy >= v[1] && hy + dy <= v[1] + 1) : c.ch === 'a' || c.ch === '~'; });
            if (dirs.length) return this.dirKey(...this.pick(dirs));
            return this.randDir();
        }
        // ---- wizard
        case 'loiter': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            if (st.portAway && st.left === Math.floor(st.n / 2)) { this.levelNum = this.rng.range(2, 20); b9('portAway'); return '\x16'; }
            const adj = this.adjMonsters(rows, hx, hy);
            if (adj.length) {
                if (this.chance(0.15)) { this.getposKeys = [this.dirKey(...this.pick(adj)), '.', '\x1b']; b9('loiterKill'); return this.ext('wizkill'); }
                return null; // fight as usual
            }
            const r = this.rng.next();
            if (r < 0.6) return this.seq(...this.count(this.pick([5, 8, 10, 15]), 's'));
            if (r < 0.62 && this.turn - this.lastPrayTurn > 300) return this.pray();
            if (r < 0.64) return this.pick(['\x18', '\x10', 'i']);
            return null;
        }
        // ---- castle
        case 'toBridge': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const br = this.findBridge(rows) || this.bridge;
            if (!br) { if (st.left === st.tries - 2) return '\x06'; return null; }
            this.bridge = br;
            const [tx, ty] = [br[0] + this.bridgeSide, br[1]];
            if (hx === tx && hy === ty) { done(); b9('atBridge'); return null; }
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            // The mazes beside the castle hold boulders that stop travel:
            // after a few tries, teleport there (debug-mode ^T ignores the
            // level's noteleport flag, teleport.c dotelecmd()).
            st.walks = (st.walks || 0) + 1;
            if (st.walks > 3 && st.walks % 3 === 1) { b9('teleBridge'); return this.seq('\x14', ...this.cursorKeys(hx, hy, tx, ty), '.'); }
            return this.goFar(info(), hx, hy, tx, ty);
        }
        case 'atBridge': {
            const br = this.bridge;
            if (!br) { done(); return null; }
            st.left = st.left ?? 12;
            if (st.left-- <= 0) { done(); return null; }
            const [tx, ty] = [br[0] + this.bridgeSide, br[1]];
            if (hx !== tx || hy !== ty) return this.goFar(info(), hx, hy, tx, ty);
            const closed = this.cell(rows, br[0] - this.bridgeSide, br[1]).ch === '#';
            done();
            if (st.ifClosed && !closed) return null;
            if (st.stat) b9(st.stat);
            const east = this.dirKey(-this.bridgeSide, 0); // toward the bridge
            const L = letter(st.tag);
            switch (st.act) {
            case 'zap': if (!L) return null; this.intent = { letters: [L] }; this.target = east; return 'z';
            case 'apply': case 'zapOrApply': {
                if (!L) return null;
                const nm = this.inv.get(L)?.name || '';
                this.intent = { letters: [L] }; this.target = east; this.digDir = east;
                return /pick|mattock/u.test(nm) ? 'a' : 'z';
            }
            case 'play': if (!L) return null; this.intent = { letters: [L] }; this.tuneMode = st.tune; return 'a';
            case 'kick': return this.seq('\x04', east);
            case 'cast': this.spellWant = st.spell; this.target = east; return 'Z';
            default: return null;
            }
        }
        case 'onBridge': {
            // Stand on the lowered bridge (dx 0) or in the open portcullis
            // (dx 1), then zap locking down: close_drawbridge() with the hero
            // there (dbridge.c do_entity(), e_missed(), e_jumps()).
            const br = this.bridge;
            if (!br) { done(); return null; }
            st.left = st.left ?? 8;
            if (st.left-- <= 0) { done(); return null; }
            const tx = br[0] - this.bridgeSide * st.dx;
            if (this.cell(rows, br[0] - this.bridgeSide, br[1]).ch === '#' && !(hx === tx && hy === br[1])) { done(); return null; }
            if (hx !== tx || hy !== br[1]) { const k = this.dirKey(Math.sign(tx - hx), Math.sign(br[1] - hy)); return k; }
            done();
            if (st.stat) b9(st.stat);
            const L = letter(st.tag);
            if (!L) return null;
            this.intent = { letters: [L] }; this.target = '>'; return 'z';
        }
        case 'backOff': {
            done();
            const br = this.bridge; if (!br) return null;
            const ax = br[0] + this.bridgeSide;
            if (hx === ax && hy === br[1]) return null;
            return this.dirKey(Math.sign(ax - hx) || this.bridgeSide, Math.sign(br[1] - hy));
        }
        case 'enterCastle': {
            st.left = st.left ?? st.tries;
            const br = this.bridge;
            if (!br || st.left-- <= 0 || (hx - br[0]) * this.bridgeSide < -6) { done(); return null; }
            if (this.cell(rows, br[0] - this.bridgeSide, br[1]).ch === '#') { done(); return null; }
            b9('enter');
            return this.goFar(info(), hx, hy, Math.max(1, Math.min(78, br[0] - 8 * this.bridgeSide)), br[1]);
        }
        // ---- spells
        case 'castOne': {
            done();
            const list = this.spellList?.length ? this.spellList : null;
            this.spellWant = list ? list[st.idx % list.length] : '*';
            b9('castTry');
            return 'Z';
        }
        // ---- polymorph
        case 'polyLive': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0 || (this.polyBack && st.left < st.n - 3)) { this.polyBack = false; done(); return null; }
            if (st.left === st.n - 1) this.polyBack = false;
            const adj = this.adjMonsters(rows, hx, hy);
            if (this.chance(adj.length ? 0.25 : 0.1)) {
                b9('monsterAbility');
                if (adj.length) this.target = this.dirKey(...this.pick(adj));
                else this.target = this.monDir || this.randDir();
                return this.ext('monster');
            }
            if (!adj.length && this.chance(0.04)) { this.createText = this.pick(['jackal', 'hill orc', 'gnome lord', 'newt', 'giant rat']); return '\x07'; }
            if (/You see here .*corpse/u.test(top) && this.chance(0.3)) return 'e';
            return null;
        }
        // ---- shops
        case 'shopHunt': {
            // One level after another: teleport there, map it, detect the
            // objects, and look for a room packed with them.
            if (this.shop) { done(); b9('shopFound'); return null; }
            if (!st.levels.length) { done(); return null; }
            const lv = st.levels.shift();
            this.agenda.splice(1, 0,
                typeof lv === 'number' ? { k: 'levelport', num: lv } : { k: 'levelport', name: lv }, { k: 'map' },
                { k: 'wish', text: 'blessed potion of object detection', tag: `od${st.levels.length}` }, { k: 'use', key: 'q', tag: `od${st.levels.length}` },
                { k: 'shopLook', b9: true }, st);
            done();
            return null;
        }
        case 'shopAct': return this.shopAct(st, rows, hx, hy, top, s, done);
        case 'shopLook': {
            // After object detection: a shop is a room packed with objects
            // (bot8 shopFind()); a level without such a cluster is skipped.
            done();
            const objs = this.findMap(rows, /[)\[%?\/=!("]/u);
            let bestN = 0;
            for (const [x, y] of objs) { const n = objs.filter(([p, q]) => Math.abs(p - x) <= 4 && Math.abs(q - y) <= 2).length; if (n > bestN) bestN = n; }
            if (bestN < 4) { b9('noShopHere'); return null; }
            this.agenda.splice(0, 0, { k: 'shopFind', b8: true, tries: 60 });
            return null;
        }
        // ---- elbereth
        case 'attackAdj': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjMonsters(rows, hx, hy);
            if (!adj.length) return this.seq(...this.count(2, 's'));
            b9('attackFrom');
            return this.seq('F', this.dirKey(...this.pick(adj)));
        }
        case 'dropNamed': {
            done();
            const re = new RegExp(st.re, 'u');
            const it = [...this.inv].find(([, v]) => re.test(v.name));
            if (!it) return null;
            this.intent = { letters: [it[0]] }; return 'd';
        }
        default: done(); return null;
        }
    };

    // One shop billing action (shk.c): each runs within a few commands or
    // is dropped; outside a shop every action is skipped.
    P.shopAct = function shopAct(st, rows, hx, hy, top, s, done) {
        const b9 = (k) => { this.stats.b9[k] = (this.stats.b9[k] || 0) + 1; };
        if (!this.shop) { done(); return null; }
        st.left = st.left ?? st.tries;
        if (st.left-- <= 0) { done(); return null; }
        // A fresh inventory first: unpaid items show "(unpaid, N zorkmids)".
        if (!st.inv) { st.inv = true; this.reading = 'inv'; return 'i'; }
        const unpaid = [...this.inv].filter(([, it]) => /unpaid/u.test(it.name));
        const own = [...this.inv].filter(([, it]) => !/unpaid|weapon in hand|being worn|on (?:left|right) hand|in use|\(lit\)/u.test(it.name) && it.cls !== 'coin');
        const shk = this.adjacentGlyph(rows, hx, hy, /@/u);
        const info = this.mapInfo(rows, hx, hy);
        const pickNear = (re) => {
            // Walk onto a shop object of the wanted class and pick it up.
            if (/for sale|You see here|There are (?:several|many) objects|Things that are here/u.test(top) && !st.walked) { st.walked = true; return ','; }
            // A target the last walk did not get nearer to (the shopkeeper's
            // square, a blocked one) is left out.
            st.bad ??= new Set();
            if (st.goal && st.from === `${hx},${hy}`) st.bad.add(st.goal);
            const objs = this.findMap(rows, re).filter(([x, y]) => info.dist[y * 80 + x] > 0 && info.dist[y * 80 + x] <= 12 && !st.bad.has(`${x},${y}`));
            if (!objs.length) return null;
            objs.sort((p, q) => info.dist[p[1] * 80 + p[0]] - info.dist[q[1] * 80 + q[0]]);
            st.walked = false; st.goal = `${objs[0][0]},${objs[0][1]}`; st.from = `${hx},${hy}`;
            return this.goTo(info, hx, hy, objs[0][0], objs[0][1]);
        };
        const useUnpaid = (cls, key, glyph) => {
            const it = unpaid.find(([, v]) => v.cls === cls);
            if (it) { done(); b9(st.act); this.intent = { letters: [it[0]] }; if (key === 'z') this.target = this.randDir(); return key; }
            const k = pickNear(glyph); if (k) { if (k === ',') st.inv = false; return k; }
            done(); return null;
        };
        switch (st.act) {
        case 'pickup': { const k = pickNear(/[)\[%?\/=!("]/u); if (k === ',') { done(); b9('pickup'); } return k || (done(), null); }
        case 'useEat': return useUnpaid('food', 'e', /%/u);
        case 'useQuaff': return useUnpaid('potion', 'q', /!/u);
        case 'useRead': return useUnpaid('scroll', 'r', /\?/u);
        case 'useZap': return useUnpaid('wand', 'z', /\//u);
        case 'useApply': return useUnpaid('tool', 'a', /\(/u);
        case 'throwPotion': return useUnpaid('potion', 't', /!/u);
        case 'dipUnpaid': {
            const p = unpaid.find(([, v]) => v.cls === 'potion');
            if (!p) { const k = pickNear(/!/u); if (k) { if (k === ',') st.inv = false; return k; } done(); return null; }
            const o = own[0]; if (!o) { done(); return null; }
            done(); b9('dipUnpaid'); this.intent = { letters: [o[0], p[0]] }; return this.ext('dip');
        }
        case 'sell': case 'credit': {
            const pick = own.find(([L]) => (this.sellTags || []).some((t) => this.tagged[t] === L)) || own[0];
            if (!pick) { done(); return null; }
            done(); b9(st.act); this.sellCredit = st.act === 'credit';
            this.intent = { letters: [pick[0]] }; return 'd';
        }
        case 'sellBag': {
            const sack = this.sackTag && this.tagged[this.sackTag];
            if (!sack || !this.inv.get(sack)) { done(); return null; }
            if (!st.filled) { st.filled = true; const c = own.find(([L]) => L !== sack); this.lootPlan = { action: 'i', letters: c ? [c[0]] : null }; this.intent = { letters: [sack] }; return 'a'; }
            done(); b9('sellBag'); this.intent = { letters: [sack] }; return 'd';
        }
        case 'bagUnpaid': {
            const sack = this.sackTag && this.tagged[this.sackTag];
            const u = unpaid[0];
            if (!sack || !this.inv.get(sack)) { done(); return null; }
            if (!u) { const k = pickNear(/[)\[%?\/=!("]/u); if (k) { if (k === ',') st.inv = false; return k; } done(); return null; }
            done(); b9('bagUnpaid'); this.lootPlan = { action: 'i', letters: [u[0]] }; this.intent = { letters: [sack] }; return 'a';
        }
        case 'dropGold': { done(); if (!s.gold) return null; b9('dropGold'); return this.seq(...String(this.rng.range(10, Math.max(11, Math.min(s.gold, 300)))), 'd', '$'); }
        case 'pay': done(); b9('pay'); this.itemized = 'n'; return 'p';
        case 'payItemized': done(); b9('payItemized'); this.itemized = 'y'; return 'p';
        case 'billList': done(); b9('billList'); return this.seq('I', 'u');
        case 'usedList': done(); b9('usedList'); return this.seq('I', 'x');
        case 'chat': {
            if (shk.length) { done(); b9('chat'); this.target = this.dirKey(...this.pick(shk)); return this.ext('chat'); }
            const ats = this.findMap(rows, /@/u).filter(([x, y]) => info.dist[y * 80 + x] > 0 && info.dist[y * 80 + x] <= 12);
            if (!ats.length) { done(); return null; }
            return this.goTo(info, hx, hy, ats[0][0], ats[0][1]);
        }
        case 'leaveOwing': {
            if (!unpaid.length) { const k = pickNear(/[)\[%?\/=!("]/u); if (k) { if (k === ',') st.inv = false; return k; } done(); return null; }
            const out = this.shop.outside;
            if (!out) { done(); return null; }
            const [ox, oy] = out.split(',').map(Number);
            if (ox === hx && oy === hy) { done(); b9('leftOwing'); return null; }
            b9('leaving');
            return this.goTo(info, hx, hy, ox, oy);
        }
        case 'teleOut': {
            if (!unpaid.length) { const k = pickNear(/[)\[%?\/=!("]/u); if (k) { if (k === ',') st.inv = false; return k; } done(); return null; }
            done(); b9('teleOut');
            const cur = s.dnum || 3; this.levelNum = cur + this.pick([-1, 1, 2]) || 2; return '\x16';
        }
        case 'digShop': {
            // A pick applied down inside the shop (shk.c shopdig()): the
            // shopkeeper warns, and grabs the pack if the hero falls through.
            if (!st.tool) { st.tool = true; st.tag = `dig${this.cmds}`; this.agenda.splice(0, 0, { k: 'wish', text: this.pick(['pick-axe', 'dwarvish mattock']), tag: st.tag }); return null; }
            const L = this.tagged[st.tag];
            done(); if (!L) return null; b9('digShop');
            this.intent = { letters: [L] }; this.digDir = '>'; return 'a';
        }
        case 'kickItem': {
            const objs = DIRS8.filter(([dx, dy]) => /[)\[%?\/=!("]/u.test(this.cell(rows, hx + dx, hy + dy).ch));
            done(); if (!objs.length) return null; b9('kickItem');
            return this.seq('\x04', this.dirKey(...this.pick(objs)));
        }
        default: done(); return null;
        }
    };

    // ---------------------------------------------------------------- prompts
    P.prompt9 = function prompt9(t) {
        const line = (s) => { this.queue.push(...s, '\n'); return this.queue.shift(); };
        const b9 = (k) => { this.stats.b9 ??= {}; this.stats.b9[k] = (this.stats.b9[k] || 0) + 1; };
        if (/Hello stranger, who are you\?|You are required to supply your name/u.test(t)) {
            this.guardAsked = true; b9('guardAsked');
            const g = this.opts.guardName || 'self';
            const self = (this.seg.nethackrc.match(/name:(\w+)/u) || [])[1] || 'Arda';
            if (g === 'blank' && (this.blankN = (this.blankN || 0) + 1) <= 2) return '\n';
            const name = g === 'self' || g === 'blank' ? self : g === 'other' ? this.pick(['Arthur', 'Rodney', 'Merlin', 'Bob', 'Thoth']) : g;
            return line(name);
        }
        if (/force (?:the )?Wizard of Yendor\? \[yn\]|Creating .* instead; force/u.test(t)) return 'y';
        if (this.tuneMode && /Improvise\?/u.test(t)) return 'n';
        if (this.tuneMode && /What tune are you playing\?/u.test(t)) {
            const mode = this.tuneMode; this.tuneMode = null;
            const tune = mode === 'right' && this.tune ? this.tune : Array.from({ length: 5 }, () => this.pick([...'ABCDEFG'])).join('');
            b9(mode === 'right' && this.tune ? 'rightTune' : 'randomTune');
            return line(tune);
        }
        // menustyle traditional or none asks for the letter on the top
        // line; '?' shows the spell menu (spell.c getspell()).
        if (this.spellWant && /^Cast which spell\? \[/u.test(t)) return '?';
        if (/Itemized billing\?/u.test(t) && this.itemized) { const k = this.itemized; this.itemized = null; return k; }
        if (/Will you accept .* credit|in credit for/u.test(t)) { b9('creditOffer'); return this.chance(0.8) ? 'y' : 'n'; }
        if (/Sell it\?|Sell them\?/u.test(t)) { b9('sellOffer'); const c = this.sellCredit; this.sellCredit = false; return c ? (this.chance(0.5) ? 'n' : 'y') : (this.chance(0.85) ? 'y' : 'n'); }
        if (/^Die\?/u.test(t) && this.mode === 'wander' && !this.wantDie) return this.chance(0.3) ? 'y' : 'n';
        // The Fort Ludios portal in a deep vault: stay for the guard.
        if (this.mode === 'vault' && /into that magic portal\?|into the magic portal\?/u.test(t)) {
            // Decline, and search for a while instead of walking straight
            // back onto it; after three declines, go through.
            if ((this.portalNo = (this.portalNo || 0) + 1) > 3) return 'y';
            this.agenda.unshift({ k: 'wait', n: 5 });
            return 'n';
        }
        if (/Really attack the (?:guard|Wizard)/u.test(t) && this.mode === 'vault' && this.opts.after === 'stay') return 'y';
        return null;
    };

    // ---------------------------------------------------------------- menus
    P.menu9 = function menu9(rows, all) {
        const b9 = (k) => { this.stats.b9 ??= {}; this.stats.b9[k] = (this.stats.b9[k] || 0) + 1; };
        if (this.spellWant && /Choose which spell to cast/u.test(all)) {
            const want = this.spellWant; this.spellWant = null;
            const spells = [];
            for (const r of rows) {
                const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+?)\s+(\d+)\*?\s+([a-z]+)\s+(\d+)%/u);
                if (m) spells.push({ letter: m[1], name: m[2].trim(), school: m[4] });
            }
            if (!spells.length) return '\x1b';
            const sp = spells.find((x) => x.name === want) || this.pick(spells);
            b9(`cast-${sp.school}`);
            if (SELF_SPELLS.test(sp.name) && this.chance(0.7)) this.target = '.';
            else if (sp.name === 'dig') this.target = this.chance(0.4) ? '>' : this.randDir();
            else if (DIR_SPELLS.test(sp.name)) this.target = this.target || this.monDir || this.randDir();
            if (sp.name === 'jumping') this.getposKeys = [this.randDir(), this.randDir(), '.'];
            return sp.letter;
        }
        return null;
    };

    // ---------------------------------------------------------------- free play
    P.modeAction9 = function modeAction9(rows, hx, hy, top, s, info) {
        switch (this.mode) {
        case 'spells':
            if (s.pw >= 5 && this.chance(0.08)) { this.spellWant = '*'; return 'Z'; }
            break;
        case 'polyplay':
            if (this.chance(0.03)) { this.target = this.monDir || this.randDir(); return this.ext('monster'); }
            break;
        case 'shopbill':
            if (this.shop && this.chance(0.5)) { const k = this.shopAction(rows, hx, hy, top, s, info); if (k) return k; }
            break;
        case 'wander':
            if (this.chance(0.012)) { const c = this.pick(['\x10', '\x18', '\x0f', '\\', '#terrain', '#overview', ':', '^']); return c.startsWith('#') ? this.ext(c.slice(1)) : c; }
            break;
        default: break;
        }
        if (this.inv.size && this.chance(0.05)) return this.useInv(rows, hx, hy);
        return null;
    };
}
