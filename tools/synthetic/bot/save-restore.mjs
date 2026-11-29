// Batch 8 family behaviour for bot/play.mjs's Bot: agendas, agenda steps,
// prompts, menus and free play for the saveload, revisit, bones, menus,
// town, gadgets and roam families (see bot-save-restore.mjs and README.md). Installed
// onto Bot.prototype after late-game.mjs; it wraps bot7's hooks and hands
// everything it does not handle back to them. Every choice reads the bot's
// own seeded PRNG, so the bot stays deterministic for a game specification.
export const SAVE_RESTORE_FAMILIES = new Set(['saveload', 'revisit', 'bones', 'menus', 'town', 'gadgets', 'roam']);
const DIRS8 = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const OBJ_RE = /[)\[%?\/=!("*$0`]/u;
const ENGRAVE_TEXTS = ['Elbereth', 'Elbereth', 'ad aerarium', 'Vlad was here', 'X marks the spot', 'HELP', 'Owlbreath', 'x', 'Elbcreth', 'They say that', 'ad astra'];
const ENGRAVE_TOOLS = [['dust', 6], ['wand of fire', 1.5], ['wand of lightning', 1], ['wand of digging', 1.5], ['athame', 1], ['wand of teleportation', 0.5],
    ['wand of cancellation', 0.5], ['wand of make invisible', 0.5], ['wand of polymorph', 0.5], ['wand of slow monster', 0.4], ['wand of speed monster', 0.4],
    ['wand of striking', 0.4], ['wand of cold', 0.4], ['wand of sleep', 0.3], ['wand of light', 0.3], ['wand of nothing', 0.2], ['wand of opening', 0.2],
    ['wand of locking', 0.2], ['wand of probing', 0.2], ['wand of undead turning', 0.2], ['wand of create monster', 0.2], ['wand of enlightenment', 0.2],
    ['wand of secret door detection', 0.2], ['diamond', 0.4], ['ruby', 0.3], ['magic marker', 0.6], ['towel', 0.2]];
const LIGHTS = ['lit oil lamp', 'lit brass lantern', 'lit wax candle', '2 lit tallow candles', 'lit magic lamp', '3 lit wax candles', 'lit oil lamp', 'lit tallow candle'];
// Menu commands for the menus family: inventory, class and drop menus,
// discoveries, skills, terrain, attributes, overview and others. Most open
// a menu in the top right corner when the inventory is short.
const MENU_CMDS = [['i', 8], ['I', 3], ['D', 3], ['A', 1.5], ['\\', 1], ['`', 1], ['#enhance', 1.5], ['#terrain', 1], ['\x18', 0.8], ['\x0f', 0.8], ['*', 1.5], ['(', 1],
    ['[', 1], ['=', 0.8], ['"', 0.6], ['+', 0.5], ['#adjust', 1], ['#name', 1], ['#conduct', 0.5], ['#chronicle', 0.6], ['#vanquished', 0.4], ['#annotate', 0.3],
    [',', 1.5], ['#loot', 0.8], ['#tip', 0.4], ['$', 0.5], ['#known', 0.4], ['#overview', 0.5], ['#seeall', 0.6], ['#attributes', 0.4], ['#genocided', 0.2], ['#wizintrinsic', 0.3]];
// Options the menus family may toggle with 'O': never ones that change the
// keys the bot sends (number_pad, extmenu, menu_* keys, rest_on_space) or
// the character.
const OPT_BLOCK = /number_pad|extmenu|menu_[a-z_]*page|menu_(?:invert|select|deselect|search)|windowtype|keybinding|altkey|align|^role|^race|gender|^name|playmode|pettype|catname|dogname|horsename|rest_on_space|^help|view help|cmdassist|perm_invent|whatis|herecmd|mouse|autounlock|paranoid|symset|roguesymset|^scores|^fruit|wizweight|^runmode|quick_farsight|^boulder|msg_window|menustyle|travel|autopickup|pickup_types|^sounds|^voices|^tutorial/u;
const GOOD_FOOD = ['food ration', 'cram ration', 'lembas wafer', 'fortune cookie', 'apple', 'carrot', 'melon', 'tin of spinach', 'pancake', 'cream pie'];

export function install(Bot) {
    const P = Bot.prototype;

    // ---------------------------------------------------------------- hooks
    const buildAgenda7 = P.buildAgenda7;
    P.buildAgenda7 = function buildAgenda7w() { return SAVE_RESTORE_FAMILIES.has(this.mode) ? this.buildAgenda8() : buildAgenda7.call(this); };
    const runAgenda7 = P.runAgenda7;
    P.runAgenda7 = function runAgenda7w(st, rows, hx, hy, top, done) {
        if (st.b8) return this.runAgenda8(st, rows, hx, hy, top, done);
        return runAgenda7.call(this, st, rows, hx, hy, top, done);
    };
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt7w(t) { const k = this.prompt8(t); return k != null ? k : prompt7.call(this, t); };
    const menu7 = P.menu7;
    P.menu7 = function menu7w(rows, all) { const k = this.menu8(rows, all); return k != null ? k : menu7.call(this, rows, all); };
    // The level a named level teleport went to, for returning by name.
    const runAgenda = P.runAgenda;
    P.runAgenda = function runAgendaw(rows, hx, hy, top) {
        const st = this.agenda[0];
        if (st?.k === 'levelport' && !(st.atKey != null && this.sent < st.atKey)) this.lastPortName = st.name ?? null;
        return runAgenda.call(this, rows, hx, hy, top);
    };
    // Just survived a debug-mode death ("Die?" n): slay what stands beside
    // the hero (#wizkill) before anything else, so the game does not die
    // again and again in the same fight.
    const observe = P.observe;
    P.observe = function observew(top) {
        if (SAVE_RESTORE_FAMILIES.has(this.mode) && this.mode !== 'roam' && !this.wantDie && /OK, so you don't die\./u.test(top) && top !== this.lastSurvivedTop) {
            this.agenda.unshift({ k: 'wizkill', b8: true, n: 3 });
            // A third death in this segment: leave for a shallow level too
            // (revisit and saveload plans come back by their own steps).
            this.survivedN = (this.survivedN || 0) + 1;
            if (this.survivedN % 3 === 0 && ['saveload', 'revisit', 'gadgets', 'menus', 'bones'].includes(this.mode)) {
                this.agenda.splice(1, 0, { k: 'levelport', num: this.rng.range(1, 4) }, { k: 'map' });
                this.stats.b8 ??= {}; this.stats.b8.escape = (this.stats.b8.escape || 0) + 1;
            }
        }
        this.lastSurvivedTop = /OK, so you don't die/u.test(top) ? top : null;
        return observe.call(this, top);
    };
    const modeAction7 = P.modeAction7;
    P.modeAction7 = function modeAction7w(rows, hx, hy, top, s, info) {
        if (SAVE_RESTORE_FAMILIES.has(this.mode)) return this.modeAction8(rows, hx, hy, top, s, info);
        return modeAction7.call(this, rows, hx, hy, top, s, info);
    };

    // ---------------------------------------------------------------- agendas
    P.buildAgenda8 = function buildAgenda8() {
        const a = []; const o = this.opts; const R = this.rng;
        this.marks = []; this.stats.b8 = {};
        let tagN = 0;
        const tag = () => `t${tagN++}`;
        const wish = (text) => { const t = tag(); a.push({ k: 'wish', text, tag: t }); return t; };
        const use = (key, t, extra = {}) => a.push(extra.dir === 'wall' || extra.dir === 'back' || extra.dir === '>' ? { k: 'use8', b8: true, key, tag: t, ...extra } : { k: 'use', key, tag: t, ...extra });
        const ext = (name, extra = {}) => a.push({ k: 'ext', name, ...extra });
        const step = (k, extra = {}) => a.push({ k, b8: true, ...extra });
        const create = (text) => a.push({ k: 'create', text });
        const fight = (n) => a.push({ k: 'fight', n });
        const wait = (n) => a.push({ k: 'wait', n });
        const stepOff = () => a.push({ k: 'stepOff' });
        // Every level teleport maps the new level (^F), so travel finds
        // paths and the shops, altars and fountains are on the screen.
        const port = (dest) => { a.push(typeof dest === 'number' ? { k: 'levelport', num: dest } : { k: 'levelport', name: dest }); a.push({ k: 'map' }); };
        const kitArgs = { a, wish, use, ext, step, create, fight, wait, stepOff, port, tag };
        // A restored segment starts with the message history (^P), as a
        // player checking what happened before the save would.
        if (o.afterRestore) {
            for (let i = 0; i < (o.hist || 1); i++) step('key8', { keys: ['\x10'], stat: 'histAfterRestore' });
            if (this.chance(0.5)) step('key8', { keys: ['i'] });
            if (this.chance(0.3)) step('key8', { keys: [this.pick(['\x18', ':', '\x0f'])] });
        }
        if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
        if (o.armor) { const t = wish(o.armor); use('W', t); }
        switch (this.mode) {
        case 'saveload': {
            if (o.dest != null) { port(o.dest); step('home'); }
            for (const kit of o.kits || []) this.stateKit(kit, kitArgs);
            if (o.leaveAndReturn) { step('away', { how: o.leaveAndReturn }); wait(R.range(5, 20)); step('goHome'); step('visit'); }
            break;
        }
        case 'revisit': {
            if (o.dest != null) port(o.dest);
            step('home');
            for (const kit of o.kits || []) this.stateKit(kit, kitArgs);
            for (let r = 0; r < (o.returns || 1); r++) {
                const how = (o.away || [])[r] || 'port';
                step('away', { how });
                if (this.chance(0.5)) { create(this.pick(['jackal', 'newt', 'gnome', 'hill orc', 'kobold'])); fight(R.range(2, 5)); }
                wait(R.range(3, 30));
                if (this.chance(0.3)) step('key8', { keys: ['\x06'] });
                step('goHome');
                a.push({ k: 'map' });
                step('visit');
                if (this.chance(0.4)) step('key8', { keys: ['\x06'] });
            }
            break;
        }
        case 'bones': {
            if (o.dest != null) { port(o.dest); step('home'); }
            if (o.role === 'die') {
                for (const kit of o.kits || []) this.stateKit(kit, kitArgs);
                if (o.stairs) { a.push({ k: 'map' }); step('toStairs', { sym: o.stairs }); }
                this.deathKit(o.death || 'wod', kitArgs);
            } else {
                // A later game on the dead hero's level: the bones, its ghost,
                // the cursed possessions; sometimes a death there too.
                step('getBonesCheck');
                if (this.chance(0.5)) { const t = wish('blessed potion of object detection'); use('q', t); }
                if (o.stairs) { a.push({ k: 'map' }); step('toStairs', { sym: o.stairs }); } else step('pile', { tries: 40 });
                fight(R.range(3, 8));
                step('pickAll');
                if (this.chance(0.6)) step('key8', { keys: ['i'] });
                if (this.chance(0.4)) step('wearAny');
                if (this.chance(0.5)) step('visit');
                for (const kit of o.kits || []) this.stateKit(kit, kitArgs);
                if (o.death) { if (o.stairs) step('toStairs', { sym: o.stairs }); this.deathKit(o.death, kitArgs); }
            }
            break;
        }
        case 'menus': {
            for (const w of o.wishes || []) wish(w);
            break;
        }
        case 'town': {
            for (const place of o.places || []) {
                port(place); step('home');
                if (place === 'oracle') {
                    wish(`${R.range(1, 3) * 500} gold pieces`);
                    step('chatAt', { tries: 60, glyph: '@', near: '{', stat: 'oracle' });
                    if (this.chance(0.5)) step('chatAt', { tries: 30, glyph: '@', near: '{', stat: 'oracle' });
                    if (this.chance(0.4)) { const t = wish('fortune cookie'); use('e', t); }
                    continue;
                }
                for (const kit of o.kits || []) this.townKit(kit, kitArgs);
            }
            break;
        }
        case 'gadgets': {
            for (const kit of o.kits || []) this.gadgetKit(kit, kitArgs);
            break;
        }
        default: break; // roam: ordinary play
        }
        return a;
    };

    // State that save files and level changes carry: engravings, light
    // sources, timers, regions, pets, traps, punishment, polymorph,
    // levitation, a shop bill, worms, named objects, containers, holes.
    P.stateKit = function stateKit(kit, { a, wish, use, ext, step, create, fight, wait, stepOff, port }) {
        const R = this.rng;
        switch (kit) {
        case 'engrave': {
            const n = R.range(2, 5);
            for (let i = 0; i < n; i++) {
                stepOff(); if (this.chance(0.5)) stepOff();
                const tool = this.weighted(ENGRAVE_TOOLS);
                const t = tool === 'dust' ? null : wish(tool === 'magic marker' ? 'magic marker (0:30)' : tool);
                step('engrave', { tag: t, text: this.pick(ENGRAVE_TEXTS) });
                if (this.chance(0.3)) step('engrave', { tag: this.chance(0.5) ? null : wish(this.weighted(ENGRAVE_TOOLS.filter(([x]) => x !== 'dust'))), text: this.pick(ENGRAVE_TEXTS) });
            }
            break;
        }
        case 'lights': {
            const n = R.range(2, 4);
            for (let i = 0; i < n; i++) { stepOff(); stepOff(); const t = wish(this.pick(LIGHTS)); if (this.chance(0.3)) use('a', t); if (this.chance(0.3)) use('a', t); step('dropTag', { tag: t, kind: 'light' }); }
            if (this.chance(0.3)) { const t = wish('lit candelabrum'); step('dropTag', { tag: t, kind: 'light' }); }
            if (this.chance(0.3)) { create(this.pick(['yellow light', 'fire elemental', 'fire vortex', 'black light'])); }
            if (this.chance(0.3)) { const t = wish('potion of oil'); use('a', t); step('dropTag', { tag: t, kind: 'light' }); }
            break;
        }
        case 'timers': {
            const t = wish(this.pick(['3 cockatrice eggs', '2 eggs', 'egg', 'figurine of a gnome', 'cursed figurine of a jackal']));
            step('dropTag', { tag: t, kind: 'obj' });
            for (const c of [this.pick(['newt corpse', 'lichen corpse', 'acid blob corpse', 'jackal corpse', 'troll corpse']), this.pick(['lizard corpse', 'gnome corpse', 'rat corpse'])]) { stepOff(); const ct = wish(c); step('dropTag', { tag: ct, kind: 'obj' }); }
            if (this.chance(0.4)) { create('tame gremlin'); }
            break;
        }
        case 'cloud': { const t = wish('scroll of stinking cloud'); use('r', t); wait(2); break; }
        case 'pets': {
            const n = R.range(1, 3);
            for (let i = 0; i < n; i++) create(`tame ${this.pick(['kitten', 'little dog', 'pony', 'gnome', 'hill orc', 'giant ant', 'dingo', 'imp', 'homunculus', 'rock piercer'])}`);
            if (this.chance(0.5)) step('namePet');
            if (this.chance(0.4)) { const t = wish('leash'); use('a', t, { dir: 'pet' }); }
            break;
        }
        case 'traps': for (let j = 0; j < R.range(2, 3); j++) { stepOff(); stepOff(); wish(this.pick(['bear trap', 'web', 'rust trap', 'pit', 'spiked pit', 'squeaky board', 'magic trap', 'anti-magic field', 'sleeping gas trap', 'fire trap', 'statue trap', 'rolling boulder trap'])); step('mark', { kind: 'trap' }); } break;
        case 'punish': { const t = wish('cursed scroll of punishment'); use('r', t); stepOff(); stepOff(); break; }
        case 'poly': a.push({ k: 'poly', text: this.pick(['vampire bat', 'gnome lord', 'hill giant', 'red naga', 'xorn', 'dog', 'yeti', 'imp', 'wood nymph', 'owlbear']) }); break;
        case 'lev': { const t = wish('ring of levitation'); use('P', t); stepOff(); break; }
        case 'invis': { const t = wish(this.pick(['potion of invisibility', 'blessed potion of invisibility', 'potion of see invisible'])); use('q', t); break; }
        case 'worm': create('long worm'); wait(4); break;
        case 'named': { const t = wish(this.pick(['elven dagger', 'long sword', 'crystal ball', 'ruby'])); a.push({ k: 'nameObj', tag: t, text: this.pick(['keeper', 'Fluffy', 'Sting', 'x']) }); step('key8', { keys: ['#', ...'annotate', '\n'], text: this.pick(['stash', 'altar here', 'x']) }); break; }
        case 'container': { const b = wish(this.pick(['bag of holding', 'sack', 'oilskin sack', 'large box', 'ice box'])); const c = wish(this.pick(['3 potions of water', '2 scrolls of light', 'lichen corpse', '5 rocks'])); step('putIn', { tag: b, tag2: c }); step('dropTag', { tag: b, kind: 'obj' }); break; }
        case 'hole': {
            const t = wish(this.pick(['wand of digging', 'pick-axe']));
            for (let i = 0; i < R.range(1, 3); i++) step('dropAny8');
            use(null, t, { dir: '>' });
            break;
        }
        case 'shop': {
            port('minetn');
            const t = wish('blessed potion of object detection'); use('q', t);
            step('shopFind', { tries: 40 });
            step('shopStay', { n: R.range(6, 20), pick: true });
            break;
        }
        case 'shopdmg': {
            port('minetn');
            const t = wish('blessed potion of object detection'); use('q', t);
            const d = wish(this.pick(['wand of digging', 'wand of digging', 'wand of striking', 'pick-axe']));
            step('shopFind', { tries: 40 });
            step('shopStay', { n: R.range(2, 6), pick: this.chance(0.5) });
            step('shopDamage', { tag: d, n: R.range(1, 3) });
            step('home');
            break;
        }
        case 'engulf': create(this.pick(['fog cloud', 'dust vortex', 'ochre jelly', 'lurker above'])); wait(3); break;
        case 'light': { const t = wish(this.pick(['scroll of light', 'blessed scroll of light', 'cursed scroll of light'])); use('r', t); break; }
        default: break;
        }
    };

    // Ways to die for the bones family (a debug-mode death asks "Die?").
    P.deathKit = function deathKit(how, { wish, use, step, create, fight, wait, stepOff }) {
        step('dieFlag');
        switch (how) {
        case 'wod': { const t = wish('wand of death'); use('z', t, { dir: '.' }); break; }
        case 'cockatrice': { const t = wish('cockatrice corpse'); step('unglove'); use('w', t); wait(3); break; }
        case 'lava': { stepOff(); wish('lava'); step('stepBack8'); wait(2); break; }
        case 'undead': {
            for (let i = 0; i < 3; i++) create(this.pick(['ettin mummy', 'giant mummy', 'human mummy', 'elf mummy', 'wraith', 'vampire lord', 'vampire', 'ghoul', 'human zombie', 'ettin zombie', 'barrow wight']));
            step('takeHits', { n: 60 });
            break;
        }
        case 'monster': {
            for (let i = 0; i < 3; i++) create(this.pick(['soldier ant', 'troll', 'owlbear', 'minotaur', 'purple worm', 'master mind flayer', 'cockatrice', 'gnome lord', 'Uruk-hai', 'soldier']));
            step('takeHits', { n: 60 });
            break;
        }
        case 'drown': { stepOff(); wish('pool'); step('stepBack8'); wait(2); break; }
        default: { const t = wish('wand of death'); use('z', t, { dir: '.' }); break; }
        }
        // Still alive (gloves, resistance, a rescue): the wand of death.
        if (how !== 'wod') { const t = wish('wand of death'); use('z', t, { dir: '.' }); }
    };

    // Minetown: the temple priest, shops, the watch, the fountains.
    P.townKit = function townKit(kit, { wish, use, step, create, fight, wait, stepOff }) {
        const R = this.rng; const xl = this.opts.levelchange || 1;
        switch (kit) {
        case 'temple': {
            const amounts = this.opts.donations || [400 * xl];
            const total = amounts.reduce((x, y) => x + y, 0);
            if (total) wish(`${total} gold pieces`);
            for (const amt of amounts) step('chatAt', { tries: 60, glyph: '@', amount: amt, stat: 'priest', altar: true });
            if (this.chance(0.3)) step('key8', { keys: ['#', ...'pray', '\n'] });
            if (this.chance(0.25)) { const t = wish(this.pick(['jackal corpse', 'gnome corpse', 'newt corpse'])); step('altarOffer', { tag: t }); }
            break;
        }
        case 'shop': {
            const t = wish('blessed potion of object detection'); use('q', t);
            if (this.chance(0.5)) wish(`${R.range(1, 8) * 100} gold pieces`);
            if (this.chance(0.3)) wish(this.pick(['pick-axe', 'dwarvish mattock']));
            step('shopFind', { tries: 30 });
            step('shopStay', { n: R.range(15, 45), pick: true, steal: this.chance(0.15), credit: this.chance(0.3) });
            break;
        }
        case 'watch': {
            step('key8', { keys: ['_', '{', '.'], stat: 'toFountain' });
            for (let i = 0; i < R.range(2, 5); i++) step('key8', { keys: [this.pick(['q', '#dip', 'q'])].flatMap((k) => (k === '#dip' ? ['#', ...'dip', '\n'] : [k])) });
            if (this.chance(0.4)) step('chatAt', { tries: 25, glyph: '@', stat: 'watchChat' });
            break;
        }
        case 'kickdoor': { step('kickDoor', { tries: 30 }); break; }
        case 'cookies': { for (let i = 0; i < R.range(1, 3); i++) { const t = wish('fortune cookie'); use('e', t); } break; }
        default: break;
        }
    };

    // Containers, traps, digging, boulders, confusion, odd wishes and texts.
    P.gadgetKit = function gadgetKit(kit, { a, wish, use, ext, step, create, fight, wait, stepOff }) {
        const R = this.rng;
        switch (kit) {
        case 'box': {
            stepOff();
            const b = wish(this.pick(['trapped chest', 'trapped large box', 'locked chest', 'locked large box', 'chest', 'large box', 'locked trapped chest']));
            step('dropTag', { tag: b, kind: 'obj' });
            for (const act of [this.pick(['untrap', 'force', 'loot']), this.pick(['loot', 'kick', 'tip', 'force', 'untrap'])]) {
                if (act === 'kick') { stepOff(); step('kickBack8'); step('stepBack8'); } else ext(act, { here: true });
            }
            break;
        }
        case 'bag': {
            const b = wish(this.pick(['bag of holding', 'bag of holding', 'cursed bag of holding', 'sack', 'oilskin sack', 'bag of tricks']));
            const w = wish(this.pick(['wand of cancellation', 'bag of holding', 'bag of tricks', '3 potions of water', 'scroll of light']));
            step('putIn', { tag: b, tag2: w });
            if (this.chance(0.5)) step('takeOut', { tag: b });
            ext('tip', { tag: b });
            break;
        }
        case 'settrap': { const t = wish(this.pick(['beartrap', 'land mine'])); use('a', t); wait(4); stepOff(); if (this.chance(0.5)) step('untrapBack8'); else step('stepBack8'); break; }
        case 'untrap': { for (let i = 0; i < R.range(1, 3); i++) { stepOff(); wish(this.pick(['bear trap', 'land mine', 'web', 'squeaky board', 'dart trap', 'arrow trap', 'rust trap'])); stepOff(); step('untrapBack8'); if (this.chance(0.5)) step('untrapBack8'); } break; }
        case 'petTrap': { create('tame little dog'); stepOff(); wish('bear trap'); wait(10); step('untrapAdj'); break; }
        case 'dig': {
            const t = wish(this.pick(['pick-axe', 'dwarvish mattock', 'pick-axe']));
            use('a', t, { dir: 'wall' }); wait(5);
            use('a', t, { dir: 'wall' });
            if (this.chance(0.4)) { stepOff(); wish(this.pick(['grave', 'tree', 'throne', 'fountain', 'sink', 'altar'])); step('stepBack8'); use('a', t, { dir: '>' }); }
            if (this.chance(0.4)) use('a', t, { dir: '>' });
            break;
        }
        case 'boulder': { stepOff(); wish('boulder'); step('stepBack8'); step('stepBack8'); step('stepBack8'); if (this.chance(0.4)) { const t = wish('wand of striking'); use('z', t, { dir: 'back' }); } break; }
        case 'sokoban': { a.push({ k: 'levelport', name: 'soko4' }); step('push', { n: R.range(15, 40) }); break; }
        case 'confused': {
            a.push({ k: 'intrinsic', name: this.pick(['confused', 'stunned', 'confused']), count: R.range(20, 40) });
            const w = wish(this.pick(['wand of striking', 'wand of digging', 'wand of sleep', 'wand of light']));
            use('z', w, { dir: 'rand' });
            const s = wish(this.pick(['scroll of gold detection', 'scroll of gold detection', 'scroll of magic mapping', 'scroll of teleportation', 'scroll of remove curse', 'scroll of enchant armor', 'scroll of fire', 'scroll of food detection', 'scroll of light']));
            use('r', s);
            if (this.chance(0.5)) { const d = wish('dagger'); use('t', d, { dir: 'rand' }); }
            break;
        }
        case 'classwish': for (let i = 0; i < R.range(2, 4); i++) wish(this.pick(['ring', 'wand', 'potion', 'scroll', 'amulet', 'spellbook', 'gem', 'tool', 'food', 'armor', 'weapon', 'boots', 'helmet', 'cloak', 'gloves', 'shield', 'random', 'blessed ring', 'cursed wand', '2 potions', 'rock', 'stone', 'glass'])); break;
        case 'texts': {
            for (const [w, key] of this.pick([[['novel', 'r']], [['scroll of mail', 'r']], [['T-shirt', 'r'], ['Hawaiian shirt', 'r']], [['fortune cookie', 'e']], [['candy bar', 'r']], [['Book of the Dead', 'r']], [['novel', 'r'], ['scroll of mail', 'r']]])) { const t = wish(w); use(key, t); }
            break;
        }
        case 'armor': {
            const t = wish(this.pick(['+2 leather armor', 'cursed -1 ring mail', 'elven mithril-coat', '+1 studded leather armor']));
            use('W', t);
            const s = wish(this.pick(['scroll of destroy armor', 'cursed scroll of destroy armor', 'confused scroll of destroy armor', 'scroll of enchant armor', 'blessed scroll of enchant armor']));
            use('r', s);
            break;
        }
        case 'weapon': { const t = wish(this.pick(['+6 long sword', '+7 dagger', '+5 elven dagger', '-3 mace'])); use('w', t); const s = wish(this.pick(['scroll of enchant weapon', 'blessed scroll of enchant weapon', 'cursed scroll of enchant weapon'])); use('r', s); break; }
        case 'charging': { const w = wish(this.pick(['wand of striking (1:4)', 'wand of digging (2:3)', 'wand of light (3:10)', 'wand of create monster (1:2)'])); const s = wish(this.pick(['cursed scroll of charging', 'blessed scroll of charging', 'scroll of charging'])); a.push({ k: 'use', key: 'r', tag: s, tag2: w }); break; }
        case 'were': { create(this.pick(['werewolf', 'wererat', 'werejackal'])); fight(10); wait(20); const cure = this.pick(['sprig of wolfsbane', 'holy water']); const t = wish(cure); use(/water/u.test(cure) ? 'q' : 'e', t); break; }
        case 'whistle': { create('tame kitten'); stepOff(); stepOff(); const t = wish(this.pick(['magic whistle', 'tin whistle'])); use('a', t); use('a', t); break; }
        case 'towel': { const g = wish('can of grease'); use('a', g); const t = wish('towel'); use('a', t); use('a', t); break; }
        case 'figurine': { const t = wish(this.pick(['cursed figurine of a jackal', 'blessed figurine of a kitten', 'figurine of a gnome'])); use('a', t, { dir: 'rand' }); wait(10); break; }
        case 'boomerang': { const t = wish('+2 boomerang'); use('t', t, { dir: 'rand' }); use('t', t, { dir: 'rand' }); break; }
        case 'mirror': { const t = wish('mirror'); create(this.pick(['floating eye', 'water nymph', 'vampire', 'yellow light'])); use('a', t, { dir: 'mon' }); break; }
        case 'horn': { const t = wish('unicorn horn'); a.push({ k: 'intrinsic', name: this.pick(['confused', 'stunned', 'blinded', 'hallucinating']), count: R.range(20, 40) }); use('a', t); use('a', t); break; }
        case 'readmix': {
            // Scrolls read confused, blind or hallucinating, cursed or not
            // (read.c seffect_* branches for each state).
            const state = this.pick(['confused', 'blinded', 'hallucinating', null, 'confused']);
            if (state) a.push({ k: 'intrinsic', name: state, count: R.range(25, 50) });
            for (let i = 0; i < R.range(2, 4); i++) {
                const t = wish(`${this.pick(['', '', 'cursed ', 'blessed '])}${this.pick(['scroll of light', 'scroll of fire', 'scroll of amnesia', 'scroll of magic mapping', 'scroll of gold detection', 'scroll of teleportation',
                    'scroll of create monster', 'scroll of earth', 'scroll of food detection', 'scroll of identify', 'scroll of remove curse', 'scroll of scare monster', 'scroll of taming', 'scroll of enchant armor',
                    'scroll of destroy armor', 'scroll of confuse monster', 'scroll of stinking cloud', 'blank paper', 'scroll of charging', 'spellbook of light', 'spellbook of blank paper'])}`);
                use('r', t);
            }
            break;
        }
        case 'leash': {
            create('tame kitten'); create(this.pick(['jackal', 'peaceful gnome', 'newt']));
            const t = wish('leash');
            use('a', t, { dir: 'pet' }); use('a', t, { dir: 'pet' }); use('a', t, { dir: 'mon' });
            for (let i = 0; i < 4; i++) stepOff();
            use('a', t, { dir: 'pet' });
            break;
        }
        case 'mirrorSelf': {
            const t = wish('mirror');
            if (this.chance(0.5)) a.push({ k: 'intrinsic', name: this.pick(['hallucinating', 'blinded', 'invisible']), count: R.range(20, 40) });
            use('a', t, { dir: '.' });
            if (this.chance(0.5)) { a.push({ k: 'poly', text: this.pick(['vampire', 'floating eye', 'nymph', 'umber hulk']) }); use('a', t, { dir: '.' }); }
            break;
        }
        case 'tins': {
            const k = wish('tinning kit');
            const c = wish(this.pick(['partly eaten newt corpse', 'lichen corpse', 'ghoul corpse', 'floating eye corpse', 'acid blob corpse']));
            step('dropTag', { tag: c, kind: 'obj' }); use('a', k);
            const tin = wish(this.pick(['tin of spinach', 'tin', 'tin of newt meat', 'cursed tin']));
            use('e', tin);
            break;
        }
        case 'gems': { create(this.pick(['white unicorn', 'gray unicorn', 'black unicorn'])); const g = wish(this.pick(['ruby', 'emerald', 'worthless piece of glass', 'diamond', 'luckstone'])); use('t', g, { dir: 'mon' }); break; }
        default: break;
        }
    };

    // ---------------------------------------------------------------- steps
    P.runAgenda8 = function runAgenda8(st, rows, hx, hy, top, done) {
        const letter = (t) => (t ? this.tagged[t] ?? null : null);
        const s = this.status(rows);
        const b8 = (k) => { this.stats.b8[k] = (this.stats.b8[k] || 0) + 1; };
        const here = () => ({ x: hx, y: hy, level: s.dlvl });
        switch (st.k) {
        case 'key8': { done(); if (st.stat) b8(st.stat); if (st.text) this.lineText = st.text; return this.seq(...st.keys); }
        case 'wizkill': {
            st.left = st.left ?? st.n;
            const adj = this.adjMonsters(rows, hx, hy);
            if (st.left-- <= 0 || !adj.length) { done(); return null; }
            b8('wizkill');
            this.getposKeys = [this.dirKey(...this.pick(adj)), '.', '\x1b'];
            return this.ext('wizkill');
        }
        case 'use8': {
            const L = letter(st.tag); done();
            if (!L) return null;
            const nm = this.inv.get(L)?.name || '';
            let d = st.dir;
            if (d === 'wall') {
                const walls = DIRS8.filter(([dx, dy]) => this.isWall(this.cell(rows, hx + dx, hy + dy)) || this.cell(rows, hx + dx, hy + dy).ch === ' ');
                d = walls.length ? this.dirKey(...this.pick(walls)) : this.randDir();
            } else if (d === 'back') d = this.offDir ? this.dirKey(-this.offDir[0], -this.offDir[1]) : this.randDir();
            this.intent = { letters: [L] }; this.target = d; this.digDir = d; this.stats.tool++;
            return st.key || (/wand/u.test(nm) ? 'z' : 'a');
        }
        case 'toStairs': {
            // Travel to the up (or down) staircase: a fixed place both the
            // dying game and the later bones game can find.
            st.left = st.left ?? 25;
            const mem = this.levelMem.get(this.level);
            const known = mem ? [...(st.sym === '<' ? mem.ups : mem.downs)].map((k) => k.split(',').map(Number)) : [];
            if (known.some(([x, y]) => x === hx && y === hy)) { done(); b8('atStairs'); return null; }
            if (st.left-- <= 0) { done(); return null; }
            return this.seq('_', st.sym, '.');
        }
        case 'home': { done(); this.home = { dlvl: s.dlvl, name: this.lastPortName ?? null }; return null; }
        case 'mark': { done(); this.marks.push({ ...here(), kind: st.kind }); return null; }
        case 'engrave': {
            done();
            const L = st.tag ? letter(st.tag) : '-';
            if (!L) return null;
            this.intent = { letters: [L] }; this.engraveText = st.text; b8('engrave');
            this.marks.push({ ...here(), kind: 'engr' });
            return 'E';
        }
        case 'dropTag': {
            done();
            const L = letter(st.tag); if (!L) return null;
            this.marks.push({ ...here(), kind: st.kind || 'obj' }); b8(`drop-${st.kind || 'obj'}`);
            this.intent = { letters: [L] }; return 'd';
        }
        case 'dropAny8': {
            done();
            const items = [...this.inv].filter(([, it]) => it.cls !== 'coin' && !/being worn|weapon in hand|on (?:left|right) hand|in use|lit\)/u.test(it.name));
            if (!items.length) return null;
            this.intent = { letters: [this.pick(items)[0]] }; return 'd';
        }
        case 'namePet': {
            done();
            if (!this.petPos && !this.adjacentGlyph(rows, hx, hy, /[dfuCGahi:]/u).length) return null;
            const adj = this.adjacentGlyph(rows, hx, hy, /[dfuCGahi:]/u);
            if (!adj.length) return null;
            const [dx, dy] = this.pick(adj);
            this.menuPick = /a monster/u; this.lineText = this.pick(['Rex', 'Fluffy', 'Spot', 'Tib']); this.getposKeys = [this.dirKey(dx, dy), '.'];
            return this.ext('name');
        }
        case 'away': {
            done();
            b8('away');
            const how = st.how;
            if (how === 'down' || how === 'up') { this.agenda.unshift({ k: 'stairs8', b8: true, sym: how === 'down' ? '>' : '<', tries: 10 }); return null; }
            const cur = s.dnum || 5;
            let n = cur + this.pick([-3, -2, -1, 1, 2, 3, 4]);
            if (n < 1) n = cur + 2;
            if (n === cur) n++;
            this.levelNum = n; this.lastPortName = null;
            return '\x16';
        }
        case 'stairs8': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0 || s.dlvl !== (st.from ??= s.dlvl)) {
                done();
                // No usable stairs: level-teleport instead.
                if (s.dlvl === st.from) { this.levelNum = (s.dnum || 5) + (st.sym === '>' ? 1 : -1) || 2; this.lastPortName = null; return '\x16'; }
                return null;
            }
            const sym = st.sym;
            const c = this.cell(rows, hx, hy);
            if (st.onIt) { st.onIt = false; return sym; }
            st.onIt = true;
            if (c.ch === sym) return sym;
            return this.seq('_', sym, '.');
        }
        case 'goHome': {
            done();
            const h = this.home; if (!h) return null;
            if (h.dlvl === s.dlvl) return null;
            b8('goHome');
            if (h.name) { this.levelName = h.name; this.lastPortName = h.name; } else { const m = String(h.dlvl || '').match(/(\d+)/u); if (!m) return null; this.levelNum = Number(m[1]); }
            return '\x16';
        }
        case 'visit': {
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            st.list ??= (this.marks || []).filter((m) => m.level === s.dlvl).slice(0, 8);
            st.tries ??= 0;
            if (!st.list.length) { done(); return null; }
            const m = st.list[0];
            if (m.x === hx && m.y === hy) {
                st.list.shift(); st.tries = 0; b8('visited');
                if (m.kind === 'light' && this.chance(0.6)) return ',';
                if (m.kind === 'engr' && this.chance(0.2)) { this.intent = { letters: ['-'] }; this.engraveText = this.pick(ENGRAVE_TEXTS); return 'E'; }
                return ':';
            }
            if (++st.tries > 6) { st.list.shift(); st.tries = 0; return null; }
            const info = this.mapInfo(rows, hx, hy);
            return this.goTo(info, hx, hy, m.x, m.y);
        }
        case 'dieFlag': { done(); this.wantDie = true; return null; }
        case 'unglove': {
            done();
            const g = [...this.inv].find(([, it]) => /gloves|gauntlets/u.test(it.name) && /being worn/u.test(it.name));
            if (!g) return null;
            this.intent = { letters: [g[0]] }; return 'T';
        }
        case 'stepBack8': { done(); if (!this.offDir) return null; return this.dirKey(-this.offDir[0], -this.offDir[1]); }
        case 'kickBack8': { done(); if (!this.offDir) return null; return this.seq('\x04', this.dirKey(-this.offDir[0], -this.offDir[1])); }
        case 'untrapBack8': { done(); if (!this.offDir) return null; this.stats.untrap++; this.target = this.dirKey(-this.offDir[0], -this.offDir[1]); return this.ext('untrap'); }
        case 'untrapAdj': {
            done();
            const adj = this.adjacentGlyph(rows, hx, hy, /[\^dfu]/u);
            if (!adj.length) return null;
            this.target = this.dirKey(...this.pick(adj)); this.stats.untrap++; return this.ext('untrap');
        }
        case 'takeHits': {
            // Stand and fight (or wait) until the death the agenda planned.
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjMonsters(rows, hx, hy);
            if (adj.length && this.chance(0.5)) return this.seq('F', this.dirKey(...this.pick(adj)));
            return this.seq(...this.count(3, 's'));
        }
        case 'getBonesCheck': { done(); return null; }
        case 'pile': {
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            if (/There are (?:several|many) objects here|You see here|Things that are here/u.test(top) && st.left < st.tries - 1) { done(); b8('pileFound'); return null; }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, OBJ_RE)) {
                if (x === hx && y === hy) continue;
                const d = info.dist[y * 80 + x];
                if (d > 0 && d < bd) { bd = d; best = [x, y]; }
            }
            if (!best) { done(); return null; }
            return this.goTo(info, hx, hy, best[0], best[1]);
        }
        case 'pickAll': { done(); this.pickAll = true; return ','; }
        case 'wearAny': {
            done();
            const it = [...this.inv].find(([, v]) => /\b(?:armor|mail|helmet|helm|cloak|boots|gloves|gauntlets|shield|amulet|ring)\b/u.test(v.name) && !/being worn|on (?:left|right) hand/u.test(v.name));
            if (!it) return null;
            this.intent = { letters: [it[0]] }; return /amulet|ring/u.test(it[1].name) ? 'P' : 'W';
        }
        case 'chatAt': {
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            // Chat with a '@' beside the hero (a priest, the Oracle, a
            // watchman); walk toward the nearest one meanwhile. With
            // st.altar, first walk to within two squares of the altar (the
            // temple), and chat only with a '@' there.
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            if (st.altar) {
                const alt = this.findAltar(rows);
                if (alt && Math.max(Math.abs(alt[0] - hx), Math.abs(alt[1] - hy)) > 2) return this.goFar(this.mapInfo(rows, hx, hy), hx, hy, alt[0], alt[1]);
            }
            const adj = this.adjacentGlyph(rows, hx, hy, /@/u);
            if (adj.length) {
                done(); if (st.stat) b8(st.stat);
                if (st.amount != null) this.offerAmount = st.amount;
                this.target = this.dirKey(...this.pick(adj)); return this.ext('chat');
            }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /@/u)) { if (x === hx && y === hy) continue; const d = info.dist[y * 80 + x]; if (d > 0 && d < bd) { bd = d; best = [x, y]; } }
            if (best) return this.goTo(info, hx, hy, best[0], best[1]);
            return this.seq(...this.count(2, 's'));
        }
        case 'altarOffer': { done(); const L = letter(st.tag); if (L) this.intent = { letters: [L] }; return this.seq('_', '_', '.'); }
        case 'shopFind': {
            { const dk = this.doorKey(rows, hx, hy, top); if (dk) return dk; }
            st.left = st.left ?? st.tries;
            this.shopWanted = true;
            if (this.shop) { done(); b8('shopEntered'); return null; }
            if (st.left-- <= 0) { done(); return null; }
            const info = this.mapInfo(rows, hx, hy);
            // A shop is a room packed with objects: 8 or more within a 9x5
            // box (gems and boulders left out: Grotto-style towns strew
            // them about), or 5 after 15 tries.
            const objs = this.findMap(rows, /[)\[%?\/=!("]/u).filter(([x, y]) => !(x === hx && y === hy));
            let best = null; let bestN = 0;
            for (const [x, y] of objs) {
                const n = objs.filter(([p, q]) => Math.abs(p - x) <= 4 && Math.abs(q - y) <= 2).length;
                if (n > bestN && !(st.tried ?? []).includes(`${x},${y}`)) { bestN = n; best = [x, y]; }
            }
            if (!best || bestN < (st.left > st.tries - 15 ? 8 : 5)) return this.chance(0.5) ? this.seq(...this.count(2, 's')) : this.randDir();
            (st.tried ??= []);
            if (st.goal && st.goalTries++ > 5) { st.tried.push(st.goal); st.goal = null; }
            if (!st.goal) { st.goal = `${best[0]},${best[1]}`; st.goalTries = 0; }
            const [gx, gy] = st.goal.split(',').map(Number);
            return this.goFar(info, hx, hy, gx, gy);
        }
        case 'shopStay': {
            st.left = st.left ?? st.n;
            if (!this.shop || st.left-- <= 0) { done(); return null; }
            this.shopOpts = { steal: st.steal, credit: st.credit };
            const info = this.mapInfo(rows, hx, hy);
            b8('shopCmd');
            if (st.steal && st.left === 1) { b8('steal'); return '\x14'; }
            if (st.credit && this.gold && this.chance(0.15)) { this.intent = { letters: ['$'] }; return 'd'; }
            if (st.pick && /for sale|You see here|There are several objects|There are many objects/u.test(top) && this.chance(0.7)) return ',';
            return this.shopAction(rows, hx, hy, top, s, info) || this.randDir();
        }
        case 'shopDamage': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0 || !this.shop) { done(); return null; }
            const L = letter(st.tag); if (!L) { done(); return null; }
            const nm = this.inv.get(L)?.name || '';
            // Aim at the nearest wall or door from inside the shop.
            let bestDir = null; let bd = 99;
            for (const [dx, dy] of DIRS8) {
                for (let r = 1; r <= 8; r++) {
                    const c = this.cell(rows, hx + dx * r, hy + dy * r);
                    if (this.isWall(c) || c.ch === '+' || this.openDoorAt(rows, hx + dx * r, hy + dy * r)) { if (r < bd) { bd = r; bestDir = [dx, dy]; } break; }
                    if (c.ch === ' ') break;
                }
            }
            b8('shopDamage');
            this.intent = { letters: [L] };
            if (/pick-axe|mattock/u.test(nm)) {
                if (bestDir && bd === 1) { this.digDir = this.dirKey(...bestDir); this.target = this.digDir; return 'a'; }
                if (bestDir) return this.dirKey(...bestDir);
                this.digDir = '>'; return 'a';
            }
            this.target = bestDir ? this.dirKey(...bestDir) : this.randDir();
            return 'z';
        }
        case 'kickDoor': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const doors = DIRS8.filter(([dx, dy]) => (!dx || !dy) && this.cell(rows, hx + dx, hy + dy).ch === '+' && !this.cell(rows, hx + dx, hy + dy).dec);
            if (doors.length) { done(); b8('kickDoor'); return this.seq('\x04', this.dirKey(...this.pick(doors))); }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /\+/u)) { const d = info.dist[y * 80 + x]; if (d < 0) continue; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const dd = info.dist[(y + dy) * 80 + x + dx]; if (dd > 0 && dd < bd) { bd = dd; best = [x + dx, y + dy]; } } }
            if (best) return this.goTo(info, hx, hy, best[0], best[1]);
            return this.randDir();
        }
        case 'putIn': case 'takeOut': {
            done();
            const B = letter(st.tag); if (!B) return null;
            const C = st.tag2 ? letter(st.tag2) : null;
            this.lootPlan = { action: st.k === 'putIn' ? 'i' : 'o', letters: C ? [C] : null };
            this.intent = { letters: [B] }; b8(st.k);
            return 'a';
        }
        case 'push': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const bould = this.adjacentGlyph(rows, hx, hy, /[0`]/u).filter(([dx, dy]) => !dx || !dy);
            if (bould.length) { b8('push'); return this.dirKey(...this.pick(bould)); }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /[0`]/u)) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const d = info.dist[(y + dy) * 80 + x + dx]; if (d > 0 && d < bd) { bd = d; best = [x + dx, y + dy]; } }
            if (best) return this.goTo(info, hx, hy, best[0], best[1]);
            return this.randDir();
        }
        default: done(); return null;
        }
    };

    // A closed or locked door beside the hero that the last move bumped:
    // open it, or kick it when locked (agenda steps run before the batch 6
    // door handling in command()).
    P.doorKey = function doorKey(rows, hx, hy, top) {
        if (!/door is closed|This door is locked|door is locked|You can't move diagonally out of an intact doorway/u.test(top)) return null;
        const doors = DIRS8.filter(([dx, dy]) => (!dx || !dy) && this.cell(rows, hx + dx, hy + dy).ch === '+' && !this.cell(rows, hx + dx, hy + dy).dec);
        if (!doors.length) return null;
        const d = this.dirKey(...this.pick(doors));
        return /locked/u.test(top) ? this.seq('\x04', d) : this.seq('o', d);
    };
    // Walk to (tx, ty): by the known map when it has a path, else by
    // travel, which also heads for squares the map does not show yet.
    P.goFar = function goFar(info, hx, hy, tx, ty) {
        if (info.dist[ty * 80 + tx] > 0) return this.goTo(info, hx, hy, tx, ty);
        return this.travelPos(hx, hy, tx, ty);
    };
    // The altar on the map: '_', or DECgraphics' altar glyph.
    P.findAltar = function findAltar(rows) {
        for (let y = 1; y <= 21; y++) for (let x = 0; x < 80; x++) { const c = this.cell(rows, x, y); if ((c.ch === '_' && !c.dec) || (c.ch === '{' && c.dec)) return [x, y]; }
        return null;
    };

    // ---------------------------------------------------------------- prompts
    P.prompt8 = function prompt8(t) {
        const line = (s) => { this.queue.push(...s, '\n'); return this.queue.shift(); };
        const b8 = (k) => { this.stats.b8 ??= {}; this.stats.b8[k] = (this.stats.b8[k] || 0) + 1; };
        if (!SAVE_RESTORE_FAMILIES.has(this.mode)) return null;
        // Only planned deaths (bones) and some roam and gadget deaths end the
        // game: an unplanned death would cut a save, revisit or bones plan short.
        // A peaceful or tame monster in the way: decline, and leave that
        // square out of the fighting for a while (paranoid_confirmation
        // asks "[yes|n]").
        if (/^Really attack /u.test(t) && !this.angerIntent) {
            if (this.lastFight) (this.peacefulAt ??= new Map()).set(`${this.level}:${this.lastFight[0]},${this.lastFight[1]}`, this.cmds + 40);
            if (/\[yes\|n\]/u.test(t)) return 'n';
            return this.chance(0.03) ? 'y' : 'n';
        }
        if (/^Die\?/u.test(t)) { if (this.wantDie) { b8('die'); return 'y'; } return this.chance(this.mode === 'roam' ? 0.3 : this.mode === 'gadgets' || this.mode === 'menus' ? 0.02 : 0) ? 'y' : 'n'; }
        if (/Save bones\?/u.test(t)) { b8('saveBones'); return this.mode === 'bones' ? (this.chance(0.97) ? 'y' : 'n') : (this.chance(0.3) ? 'y' : 'n'); }
        if (/Bones file already exists/u.test(t)) { b8('replaceBones'); return this.chance(0.6) ? 'y' : 'n'; }
        if (/Get bones\?/u.test(t)) { b8('getBones'); return this.chance(0.97) ? 'y' : 'n'; }
        if (/Unlink bones\?/u.test(t)) { b8('unlinkBones'); return this.chance(0.5) ? 'y' : 'n'; }
        if (/Shall I pick /u.test(t)) { b8('shallPick'); return this.chance(this.opts.pickMode === 'menus' ? 0.15 : 0.85) ? 'y' : 'n'; }
        if (/Is this ok\? \[ynq\]/u.test(t)) return this.chance(0.85) ? 'y' : 'n';
        if (this.target && /what direction/iu.test(t) && !/In what direction\??/u.test(t)) { const k = this.target; this.target = null; return k; }
        if (/How much will you offer/u.test(t)) {
            const n = this.offerAmount ?? this.rng.range(1, 400); this.offerAmount = null; b8('offerGold');
            return line(String(n));
        }
        if (/Do you want to add to the current engraving\?/u.test(t)) return this.chance(0.4) ? 'y' : 'n';
        if (this.engraveText && /What do you want to (?:write|engrave|burn|melt|scrawl|etch|scribble|carve|add)[a-z ]* here\?|write in the frost|graffiti on/u.test(t)) { const s = this.engraveText; this.engraveText = null; return line(s); }
        if (/Do you want your possessions identified\?|Do you want to see your attributes|Do you want an account of creatures|Do you want to see your conduct|Do you want to see the dungeon overview|Do you want to see your chronicle/u.test(t) && this.mode === 'bones') return this.chance(0.4) ? 'y' : 'n';
        if (/Check it for traps\?|Disarm it\?|force its lock\?|loot it\?|open it\?|Loot it\?/u.test(t)) return this.chance(0.85) ? 'y' : 'n';
        if (/Really attack|Really dig/u.test(t) && this.mode === 'town' && this.angerOk) return 'y';
        if (/Do you want to keep the save file\?/u.test(t)) return this.chance(0.25) ? 'y' : 'n';
        if (/minor oracle|major one|consultation/u.test(t)) { b8('oracleAsk'); return this.chance(0.75) ? 'y' : 'n'; }
        if (/What do you want to (?:call|name)|What do you want to annotate|Replace annotation/u.test(t) && this.lineText) { const s = this.lineText; this.lineText = null; return line(s); }
        return null;
    };

    // ---------------------------------------------------------------- menus
    P.menu8 = function menu8(rows, all) {
        if (!SAVE_RESTORE_FAMILIES.has(this.mode)) return null;
        const b8 = (k) => { this.stats.b8 ??= {}; this.stats.b8[k] = (this.stats.b8[k] || 0) + 1; };
        const items = [];
        for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z*]) - (.*)$/u); if (m) items.push([m[1], m[2]]); }
        const pg = all.match(/\((\d+) of (\d+)\)/u);
        const more = pg && Number(pg[1]) < Number(pg[2]);
        // Character selection (roam): never quit.
        if (/Pick a role|Pick the race|Pick a race|Pick the gender|Pick a gender|Pick the alignment|Pick an alignment|Choosing Character's/u.test(all)) {
            const ok = items.filter(([L, txt]) => L !== 'q' && !/Quit/u.test(txt));
            b8('charMenu');
            if (ok.length) return this.pick(ok)[0];
            return more ? '>' : '\n';
        }
        if ((this.lootPlan || this.pickAll) && /what type of objects|What kinds of thing/iu.test(all)) {
            const hit = items.find(([, txt]) => /All types|Auto-select every/u.test(txt));
            if (hit) { this.menuSeq = true; return this.seq(hit[0], '\n'); }
        }
        if (/Do you want a tutorial\?/u.test(all)) { b8('tutorialMenu'); return this.opts.tutorial ? 'y' : 'n'; }
        // The options menu: toggle a few booleans or set a compound.
        // 'O' shows the short "Options" menu (options.c doset_simple);
        // #optionsfull the long one ("Set what options?").
        if (this.optPick && (/Set what options\?|Booleans \(selecting|Compounds \(selecting|Other settings/u.test(all) || /^ ?Options\s*$/mu.test(all) || this.optPick.open)) {
            this.optPick.open = true;
            const op = this.optPick;
            const cand = items.filter(([L, txt]) => /^[a-zA-Z]$/u.test(L) && !OPT_BLOCK.test(txt.trim()));
            if (cand.length && op.left > 0 && this.chance(0.35)) { op.left--; const [L, txt] = this.pick(cand); b8('optToggle'); (this.stats.b8.opts ??= []).push(txt.trim().split(/\s+/u)[0]); return L; }
            if (more && op.left > 0 && this.chance(0.75)) return '>';
            this.optPick = null; this.menuSeq = true; return '\n';
        }
        // Loot menus: the action, then the letters to put in or take out.
        if (this.lootPlan && /Do what with|What would you like to do with/u.test(all)) {
            const want = this.lootPlan.action;
            const hit = items.find(([L]) => L === want) || items.find(([, txt]) => (want === 'i' ? /put something in/u : /take something out/u).test(txt));
            if (hit) { this.lootPlan.stage = 'pick'; return this.seq(hit[0], ...(/full|partial|combination/u.test(this.seg.nethackrc) ? [] : [])); }
            this.lootPlan = null; return '\x1b';
        }
        if (this.lootPlan && /Put in what|Take out what|Put what in/u.test(all)) {
            const ls = this.lootPlan.letters; this.lootPlan = null;
            if (ls) { const hit = items.filter(([L]) => ls.includes(L)); if (hit.length) { this.menuSeq = true; return this.seq(...hit.map(([L]) => L), '\n'); } }
            if (items.length) { this.menuSeq = true; return this.seq(this.pick(items)[0], '\n'); }
            return '\x1b';
        }
        if (this.pickAll && /Pick up what\?/u.test(all)) {
            this.pickAll = false; b8('pickAll');
            this.menuSeq = true; return this.seq(',', '\n');
        }
        if (this.menuPick && /What do you want to name\?|What do you wish to name/u.test(all)) {
            const re = this.menuPick;
            const hit = items.find(([, txt]) => re.test(txt));
            this.menuPick = null;
            if (hit) return hit[0];
        }
        return null;
    };

    // ---------------------------------------------------------------- free play
    P.modeAction8 = function modeAction8(rows, hx, hy, top, s, info) {
        switch (this.mode) {
        case 'menus': {
            // A menu command right after a message: the menu is drawn over
            // (or, with menu_overlay off, beside) what the top line shows.
            const msg = top.length > 0 && !/--More--/u.test(top);
            if ((this.opts.optToggles || 0) > (this.optCount || 0) && this.cmds > 40 && this.chance(0.02)) {
                this.optCount = (this.optCount || 0) + 1;
                this.optPick = { left: this.rng.range(1, 3) }; this.stats.b8 ??= {}; this.stats.b8.optMenu = (this.stats.b8.optMenu || 0) + 1;
                return this.chance(0.35) ? this.ext('optionsfull') : 'O';
            }
            if (this.chance(msg ? 0.4 : 0.12)) {
                const c = this.weighted(MENU_CMDS);
                this.stats.b8 ??= {}; this.stats.b8[msg ? 'menuAfterMsg' : 'menuCmd'] = (this.stats.b8[msg ? 'menuAfterMsg' : 'menuCmd'] || 0) + 1;
                if (c === 'D' || c === 'A') this.dropMenu = true;
                return c.startsWith('#') ? this.ext(c.slice(1)) : c;
            }
            if (this.inv.size && this.chance(0.08)) return this.useInv(rows, hx, hy);
            if (this.chance(0.03)) { this.wishText = this.pick(['blessed +2 elven cloak', '3 potions of healing', 'scroll of identify', 'ruby ring', 'oak wand', 'crystal ball', 'tin opener', 'magic marker', '2 lumps of royal jelly', 'leash', 'blindfold', 'lizard corpse', '7 darts']); return '\x17'; }
            return null;
        }
        case 'town': {
            if (this.shop && this.chance(0.6)) { const k = this.shopAction(rows, hx, hy, top, s, info); if (k) return k; }
            if (this.inv.size && this.chance(0.04)) return this.useInv(rows, hx, hy);
            return null;
        }
        case 'roam':
            if (this.inv.size && this.chance(0.05)) return this.useInv(rows, hx, hy);
            if (this.chance(0.01)) { const c = this.pick(['\x10', '\x18', '\x0f', '\\', '#terrain', '#overview']); return c.startsWith('#') ? this.ext(c.slice(1)) : c; }
            return null;
        default:
            if (this.inv.size && this.chance(0.05)) return this.useInv(rows, hx, hy);
            return null;
        }
    };
}
