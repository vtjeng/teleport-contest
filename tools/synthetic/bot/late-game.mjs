// Batch 7 family behaviour for bot/play.mjs's Bot: start-of-game agendas for
// the deep, poly, gods, artifacts, hazards and tools families, their agenda
// steps, the prompts and menus they raise, and their free play. Installed
// onto Bot.prototype by install(); every method reads the bot's own seeded
// PRNG, so the bot stays deterministic for a game specification.
export const LATE_GAME_FAMILIES = new Set(['deep', 'poly', 'gods', 'artifacts', 'hazards', 'tools']);
const DIRS8 = [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const MONSTER_RE = /[A-HJ-Za-z&;:'@]/u;
const ENGULFERS = ['purple worm', 'fog cloud', 'fire vortex', 'air elemental', 'ochre jelly', 'lurker above', 'trapper', 'dust vortex', 'ice vortex', 'energy vortex', 'steam vortex'];
const DRAINERS = ['wraith', 'vampire', 'vampire lord', 'vampire', 'wraith'];
const SEDUCERS = ['succubus', 'incubus', 'water nymph', 'mountain nymph', 'wood nymph'];
const CURSED = ['cursed potion of gain level', 'cursed scroll of teleportation', 'cursed potion of hallucination', 'cursed scroll of amnesia', 'cursed scroll of create monster',
    'cursed potion of sleeping', 'cursed scroll of fire', 'cursed potion of blindness', 'cursed scroll of destroy armor', 'cursed ring of teleportation', 'cursed ring of hunger',
    'cursed gauntlets of fumbling', 'cursed levitation boots', 'cursed helm of opposite alignment', 'cursed potion of polymorph', 'cursed scroll of remove curse', 'cursed potion of levitation',
    'cursed scroll of genocide', 'cursed potion of confusion', 'cursed scroll of enchant armor', 'cursed ring of aggravate monster', 'cursed amulet of restful sleep', 'cursed amulet of change'];
const SCROLL_WRITE = ['enchant armor', 'genocide', 'identify', 'fire', 'magic mapping', 'charging', 'teleportation', 'light', 'mail', 'amnesia', 'zorkmid', 'remove curse', 'enchant weapon', 'gold detection'];
const keyFor = (name) => (/\bamulet\b|\bring\b|\blenses\b|blindfold|towel|Eye of the Aethiopica|Eyes of the Overworld/iu.test(name) ? 'P'
    : /boots|gauntlets|gloves|helm|shield|cloak|armor|mail|scales|Mitre/iu.test(name) ? 'W'
        : /potion/iu.test(name) ? 'q' : /scroll|spellbook/iu.test(name) ? 'r' : /\bwand\b/iu.test(name) ? 'z'
            : /Orb|Heart|Mirror|Key|Card|crystal|bag|horn|lamp|whistle|camera|stethoscope|towel|leash|figurine|drum|harp|flute|bugle|marker|grease|kit|unicorn|pick-axe|mattock/iu.test(name) ? 'a'
                : 'w');

export function install(Bot) {
    const P = Bot.prototype;

    // ---------------------------------------------------------------- agendas
    P.buildAgenda7 = function buildAgenda7() {
        const a = []; const o = this.opts; const R = this.rng;
        let tagN = 0;
        const tag = () => `t${tagN++}`;
        const wish = (text) => { const t = tag(); a.push({ k: 'wish', text, tag: t }); return t; };
        const use = (key, t, extra = {}) => a.push({ k: 'use', key, tag: t, ...extra });
        const ext = (name, extra = {}) => a.push({ k: 'ext', name, ...extra });
        const create = (text) => a.push({ k: 'create', text });
        const fight = (n) => a.push({ k: 'fight', n });
        const wait = (n) => a.push({ k: 'wait', n });
        const stepOff = () => a.push({ k: 'stepOff' });
        if (o.levelchange) a.push({ k: 'levelchange', n: o.levelchange });
        switch (this.mode) {
        case 'deep': {
            for (const g of o.gear || []) { const t = wish(g); use(keyFor(g), t); }
            if (o.potions) wish(o.potions);
            // Level numbers and most names only reach levels of the current
            // dungeon branch's side of the game, so go deeper as the game goes:
            // the vault (a Dungeons level by number) first, the planes last.
            const rank = (n) => (n === 'vault' ? 0 : ['astral', 'water', 'fire', 'air', 'earth'].includes(n) ? 4 : /^(?:valley|asmodeus|juiblex|baalz|orcus|wizard\d|fakewiz\d|sanctum)$/u.test(n) ? 2 : /^tower\d$/u.test(n) ? 3 : 1);
            const lv = [...(o.levels || [])].sort((x, y) => rank(x) - rank(y));
            lv.forEach((name, i) => {
                const atKey = Math.floor(this.budget * (0.04 + 0.8 * i / Math.max(1, lv.length)));
                if (name === 'vault') {
                    a.push({ k: 'levelport', num: o.vaultLevel, atKey });
                    a.push({ k: 'map' }); a.push({ k: 'vault', tries: 6 });
                    for (let j = 0; j < 3; j++) a.push({ k: 'vaultWalk' });
                    for (let j = 0; j < 4; j++) wait(R.range(8, 15));
                } else {
                    a.push({ k: 'levelport', name, atKey });
                    if (name === '-strt') a.push({ k: 'chatNear', tries: 80 });
                    if (name === 'castle' && this.chance(0.5)) { const t = wish(this.pick(['wooden flute', 'magic flute', 'tooled horn', 'wooden harp', 'bugle'])); use('a', t); }
                    if (name === 'soko1' || name === 'minend') { const t = wish('blessed potion of object detection'); use('q', t); }
                }
            });
            break;
        }
        case 'poly': {
            const forms = [...(o.forms || [])];
            const form = () => forms.shift() || 'newt';
            for (const kit of o.kits || []) {
                switch (kit) {
                case 'self': {
                    a.push({ k: 'poly', text: form() });
                    create(this.pick(['newt', 'jackal', 'gnome', 'hill orc', 'kobold', 'giant rat', 'gecko']));
                    a.push({ k: 'monster' }); fight(R.range(3, 8)); a.push({ k: 'monster' });
                    if (this.chance(0.4)) a.push({ k: 'eatHere' });
                    if (this.chance(0.4)) a.push({ k: 'poly', text: this.race || 'human' });
                    break;
                }
                case 'trap': stepOff(); wish('polymorph trap'); stepOff(); a.push({ k: 'stepBack' }); a.push({ k: 'monster' }); fight(3); break;
                case 'potion': { const t = wish(this.chance(0.3) ? '2 cursed potions of polymorph' : 'potion of polymorph'); use('q', t); a.push({ k: 'monster' }); fight(4); break; }
                case 'wand': { const t = wish('wand of polymorph'); use('z', t, { dir: '.' }); a.push({ k: 'monster' }); fight(3); break; }
                case 'control': { const r = wish('blessed ring of polymorph control'); use('P', r); a.push({ k: 'setPoly', text: form() }); const p = wish('potion of polymorph'); use('q', p); a.push({ k: 'monster' }); fight(4); break; }
                case 'were': { const t = wish(`${o.were || 'werewolf'} corpse`); use('e', t); for (let i = 0; i < 4; i++) wait(R.range(15, 30)); a.push({ k: 'monster' }); if (this.chance(0.6)) a.push({ k: 'pray' }); break; }
                case 'sink': { stepOff(); wish('sink'); const r = wish(this.chance(0.6) ? 'ring of polymorph' : this.pick(['ring of levitation', 'ring of hunger', 'ring of searching', 'ring of see invisible'])); use('d', r); break; }
                case 'objects': { const w = wish('wand of polymorph'); for (let i = 0; i < 3; i++) a.push({ k: 'dropAny' }); use('z', w, { dir: '>' }); a.push({ k: 'pickHere' }); break; }
                case 'unchanging': { a.push({ k: 'poly', text: form() }); const t = wish('amulet of unchanging'); use('P', t); a.push({ k: 'poly', text: form() }); a.push({ k: 'monster' }); break; }
                default: break;
                }
            }
            break;
        }
        case 'gods': {
            if (o.luckstone) wish('blessed luckstone');
            const altars = o.altars || [''];
            const per = Math.ceil((o.sacrifices || 4) / altars.length);
            const corpses = [...(o.corpses || [])];
            let n = 0;
            for (const al of altars) {
                stepOff(); stepOff(); wish(al ? `${al} altar` : 'altar');
                a.push({ k: 'markAltar' });
                for (let j = 0; j < per; j++) {
                    const t = wish(`${corpses.shift() || 'jackal'} corpse`);
                    a.push({ k: 'ext', name: 'offer', tag: t });
                    if (o.prayEvery && ++n % o.prayEvery === 0) a.push({ k: 'pray' });
                }
                if (o.holyWater) { const w = wish('4 potions of water'); use('d', w); a.push({ k: 'pray' }); a.push({ k: 'pickHere' }); }
                if (this.chance(0.5)) a.push({ k: 'dropAny' });
                a.push({ k: 'pray' });
            }
            if (o.turn) ext('turn');
            break;
        }
        case 'artifacts': {
            const arts = o.artifacts || [];
            const tags = [];
            arts.forEach((name, i) => {
                const ph = (o.phrasing || [])[i] || 'plain';
                const text = ph === 'blessed' ? `blessed ${name}` : ph === 'enchanted' ? `blessed +${this.rng.range(1, 5)} ${name}` : ph === 'the' ? (name.startsWith('The ') ? name : `the ${name}`)
                    : ph === 'fixed' ? `fixed ${name}` : ph === 'cursed' ? `cursed ${name}` : ph === 'lower' ? name.toLowerCase() : name;
                const t = wish(text); tags.push([t, name]);
                use(keyFor(name), t);
                ext('invoke', { tag: t, dir: 'mon' });
            });
            for (const w of o.wishes || []) wish(w);
            for (const foe of o.foes || []) {
                const weap = tags.filter(([, n]) => keyFor(n) === 'w');
                if (weap.length && this.chance(0.6)) use('w', this.pick(weap)[0]);
                create(foe); fight(R.range(4, 10));
                if (tags.length) ext('invoke', { tag: this.pick(tags)[0], dir: 'mon' });
            }
            if (this.chance(0.4)) { const t = wish(this.pick(['elven dagger', 'elven broadsword', 'runesword', 'long sword'])); a.push({ k: 'nameObj', tag: t, text: this.pick(['Sting', 'Orcrist', 'Stormbringer', 'Excalibur', 'Fluffy']) }); }
            this.artTags = tags.map(([t]) => t);
            break;
        }
        case 'hazards': {
            (o.hazards || []).forEach((h, i) => {
                const cure = (o.cures || [])[i] || 'item';
                const pray = () => { if (cure === 'pray') a.push({ k: 'pray' }); };
                const intrinsic = (name) => a.push({ k: 'intrinsic', name, count: this.chance(0.5) ? null : this.rng.range(3, 12) });
                switch (h) {
                case 'stone':
                    if (this.chance(0.7)) intrinsic('petrifying'); else { create('chickatrice'); fight(3); }
                    if (cure === 'item') { const c = this.pick(['lizard corpse', 'potion of acid', 'acidic corpse']); const t = wish(c); use(/potion/u.test(c) ? 'q' : 'e', t); }
                    pray(); wait(5); break;
                case 'slime':
                    intrinsic('becoming slime');
                    if (cure === 'item') { if (this.chance(0.5)) { const t = wish('wand of fire'); use('z', t, { dir: '.' }); } else { const t = wish('scroll of fire'); use('r', t); } }
                    pray(); wait(5); break;
                case 'strangle': {
                    const t = wish(this.chance(0.6) ? 'cursed amulet of strangulation' : 'amulet of strangulation'); use('P', t);
                    if (cure === 'item') { const r = wish('blessed scroll of remove curse'); use('r', r); a.push({ k: 'key', key: 'R' }); }
                    pray(); wait(3); break;
                }
                case 'sick':
                    intrinsic('fatally sick');
                    if (cure === 'item') { const t = wish('blessed unicorn horn'); use('a', t); use('a', t); }
                    pray(); wait(5); break;
                case 'engulf': create(this.pick(ENGULFERS)); fight(10); wait(3); break;
                case 'drain': create(this.pick(DRAINERS)); fight(10); if (cure === 'item') { const t = wish('blessed potion of restore ability'); use('q', t); } pray(); break;
                case 'seduce': create(this.pick(SEDUCERS)); fight(6); wait(4); break;
                case 'drown':
                    if (this.chance(0.7)) { wish('pool'); wait(2); } else { stepOff(); wish('pool'); stepOff(); create(this.pick(['giant eel', 'electric eel', 'shark'])); fight(6); }
                    break;
                case 'punish': { const t = wish('cursed scroll of punishment'); use('r', t); for (let j = 0; j < 4; j++) stepOff(); a.push({ k: 'pickHere' }); break; }
                case 'were': create(this.pick(['werewolf', 'werejackal', 'wererat'])); fight(8); if (cure === 'pray') a.push({ k: 'pray' }); break;
                case 'cursed': { const t = wish(this.pick(CURSED)); a.push({ k: 'use', key: null, tag: t }); wait(2); break; }
                case 'lava': if (this.chance(0.5)) { const r = wish('ring of fire resistance'); use('P', r); } stepOff(); wish('lava'); a.push({ k: 'stepBack' }); break;
                case 'cube': create('gelatinous cube'); fight(8); break;
                case 'disenchant': create('disenchanter'); fight(8); break;
                case 'flayer': create(this.pick(['mind flayer', 'master mind flayer'])); fight(8); break;
                case 'hunger': intrinsic('voracious hunger'); wait(20); break;
                case 'blind': intrinsic(this.pick(['blinded', 'hallucinating', 'stunned', 'confused', 'deafness', 'vomiting', 'slippery fingers', 'wounded legs', 'sleepy'])); wait(10); stepOff(); break;
                case 'steal': create(this.pick(['leprechaun', 'water nymph', 'monkey'])); fight(6); break;
                case 'gas': { const t = wish('scroll of stinking cloud'); use('r', t); wait(5); break; }
                case 'traps': {
                    const lev = this.chance(0.35) ? wish('blessed ring of levitation') : null;
                    if (lev) use('P', lev);
                    for (let j = 0; j < this.rng.range(2, 3); j++) {
                        stepOff(); wish(this.pick(['bear trap', 'land mine', 'web', 'rust trap', 'fire trap', 'pit', 'spiked pit', 'hole', 'trap door', 'teleportation trap', 'magic trap',
                            'anti-magic field', 'sleeping gas trap', 'rolling boulder trap', 'dart trap', 'arrow trap', 'falling rock trap', 'squeaky board', 'polymorph trap', 'level teleporter']));
                        stepOff(); a.push({ k: 'stepBack' }); if (this.chance(0.4)) a.push({ k: 'untrapBack' });
                    }
                    if (lev) a.push({ k: 'key', key: 'R' });
                    break;
                }
                case 'wrap': create(this.pick(['python', 'giant eel', 'rope golem', 'owlbear'])); fight(8); break;
                default: break;
                }
            });
            break;
        }
        case 'tools': {
            for (const tool of o.tools || []) this.toolAgenda(tool, a, wish, use, ext, create, fight, wait, stepOff);
            break;
        }
        default: break;
        }
        return a;
    };
    P.toolAgenda = function toolAgenda(tool, a, wish, use, ext, create, fight, wait, stepOff) {
        const pick = (l) => this.pick(l);
        switch (tool) {
        case 'bag': { const b = wish(pick(['bag of holding', 'bag of holding', 'sack', 'oilskin sack', 'bag of tricks', 'cursed bag of holding'])); wish(pick(['3 rocks', 'potion of water', 'scroll of light', 'wand of cancellation', 'bag of holding'])); use('a', b); use('a', b); ext('loot'); break; }
        case 'box': { const b = wish(pick(['large box', 'chest', 'locked chest', 'trapped large box', 'ice box'])); use('d', b); ext('loot'); ext('force'); ext('tip', { here: true }); a.push({ k: 'key', key: '\x04', dir: 'rand' }); break; }
        case 'marker': { const m = wish('magic marker'); const u = wish(pick(['3 unlabeled scrolls', 'blank paper', '2 unlabeled spellbooks'])); a.push({ k: 'use', key: 'a', tag: m, tag2: u, text: pick(SCROLL_WRITE) }); a.push({ k: 'use', key: 'r', tag: u }); break; }
        case 'camera': { const c = wish('expensive camera'); create(pick(['jackal', 'gnome', 'hill orc'])); use('a', c, { dir: 'mon' }); use('a', c, { dir: '.' }); break; }
        case 'towel': { const t = wish('towel'); use('a', t); use('P', t); a.push({ k: 'key', key: 'R' }); break; }
        case 'stethoscope': { const t = wish('stethoscope'); use('a', t, { dir: '.' }); create('newt'); use('a', t, { dir: 'mon' }); break; }
        case 'whistle': { const t = wish(pick(['magic whistle', 'tin whistle'])); use('a', t); use('a', t); break; }
        case 'leash': { const t = wish('leash'); create(pick(['tame kitten', 'tame little dog'])); use('a', t, { dir: 'pet' }); stepOff(); stepOff(); use('a', t, { dir: 'pet' }); break; }
        case 'mirror': { const t = wish('mirror'); create(pick(['newt', 'floating eye', 'nymph', 'gnome'])); use('a', t, { dir: 'mon' }); use('a', t, { dir: '.' }); break; }
        case 'lamp': { const t = wish(pick(['oil lamp', 'brass lantern', 'magic lamp'])); use('a', t); use('a', t); ext('rub', { tag: t }); break; }
        case 'horn': { const t = wish(pick(['tooled horn', 'fire horn', 'frost horn'])); create('jackal'); use('a', t, { dir: 'mon' }); break; }
        case 'figurine': { const t = wish(`figurine of ${pick(['a lichen', 'a kitten', 'a troll', 'a gnome', 'an owlbear'])}`); use('a', t, { dir: 'rand' }); break; }
        case 'trap': { stepOff(); const t = wish(pick(['beartrap', 'land mine'])); use('a', t); wait(3); stepOff(); a.push({ k: 'stepBack' }); break; }
        case 'coin': { wish('20 gold pieces'); a.push({ k: 'key', key: 'a', after: '$' }); break; }
        case 'drum': { const t = wish(pick(['drum of earthquake', 'leather drum'])); use('a', t); use('a', t); break; }
        case 'music': { const t = wish(pick(['wooden flute', 'magic flute', 'wooden harp', 'magic harp', 'bugle', 'tooled horn'])); create('jackal'); use('a', t); use('a', t); break; }
        case 'crystal': { const t = wish('crystal ball'); use('a', t, { text: pick(['^', '$', 'i', 'a', 'gnome', 'altar']) }); break; }
        case 'grease': { const t = wish('can of grease'); use('a', t); use('a', t); break; }
        case 'tinning': { const k = wish('tinning kit'); const c = wish(pick(['newt corpse', 'lichen corpse', 'cockatrice corpse', 'floating eye corpse'])); use('d', c); use('a', k); break; }
        case 'alchemy': {
            const [x, y] = pick([['potion of healing', 'potion of speed'], ['potion of gain level', 'potion of confusion'], ['potion of sickness', 'potion of fruit juice'],
                ['potion of extra healing', 'potion of see invisible'], ['potion of enlightenment', 'potion of booze'], ['potion of water', 'potion of oil'], ['potion of acid', 'potion of levitation']]);
            const p = wish(x); const q = wish(y); a.push({ k: 'ext', name: 'dip', tag: p, tag2: q }); break;
        }
        case 'charging': { const w = wish(pick(['wand of digging (0:1)', 'wand of striking (0:2)', 'wand of create monster (0:0)', 'magic marker (0:5)'])); const s = wish(pick(['blessed scroll of charging', 'scroll of charging', 'cursed scroll of charging'])); a.push({ k: 'use', key: 'r', tag: s, tag2: w }); break; }
        case 'scrolls': for (const s of [pick(['scroll of magic mapping', 'scroll of destroy armor', 'blessed scroll of light', 'scroll of earth', 'scroll of gold detection']), pick(['scroll of fire', 'scroll of taming', 'scroll of scare monster', 'scroll of food detection', 'confused scroll of gold detection'])]) { const t = wish(s); use('r', t); } break;
        case 'breakwand': { const t = wish(pick(['wand of striking', 'wand of fire', 'wand of cold', 'wand of digging', 'wand of create monster', 'wand of sleep'])); use('a', t); break; }
        case 'whip': { const t = wish('bullwhip'); create(pick(['jackal', 'gnome lord', 'hill orc'])); use('a', t, { dir: 'mon' }); use('a', t, { dir: 'mon' }); use('a', t, { dir: '>' }); break; }
        case 'zapself': {
            for (const w of [pick(['wand of sleep', 'wand of fire', 'wand of cold', 'wand of lightning', 'wand of striking', 'wand of magic missile']),
                pick(['wand of probing', 'wand of make invisible', 'wand of teleportation', 'wand of opening', 'wand of locking', 'wand of slow monster', 'wand of speed monster', 'wand of undead turning', 'wand of light', 'wand of secret door detection', 'wand of enlightenment']),
                pick(['wand of digging', 'wand of create monster', 'wand of polymorph', 'wand of cancellation', 'wand of nothing'])]) {
                const t = wish(w); use('z', t, { dir: pick(['.', '.', '>', '<', 'rand']) });
            }
            break;
        }
        case 'statue': { stepOff(); const s = wish(`statue of ${pick(['a newt', 'a knight', 'a gnome lord', 'a forest centaur', 'a soldier ant'])}`); use('d', s); const t = wish(pick(['wand of striking', 'spellbook of stone to flesh', 'pick-axe'])); use(null, t, { dir: 'rand' }); break; }
        case 'boomerang': { const t = wish('boomerang'); use('t', t, { dir: 'rand' }); break; }
        case 'revive': { const c = wish(pick(['newt corpse', 'jackal corpse', 'gnome corpse'])); use('d', c); const w = wish('wand of undead turning'); use('z', w, { dir: '>' }); break; }
        case 'digdown': { const t = wish(pick(['pick-axe', 'dwarvish mattock'])); use('a', t, { dir: '>' }); break; }
        case 'sinkring': { stepOff(); wish('sink'); const r = wish(pick(['ring of searching', 'ring of teleportation', 'ring of hunger', 'ring of levitation', 'ring of see invisible', 'ring of free action'])); use('d', r); ext('sit'); break; }
        case 'jump': { const t = wish('jumping boots'); use('W', t); a.push({ k: 'jump' }); a.push({ k: 'jump' }); break; }
        case 'blindfold': { const t = wish('blindfold'); use('P', t); wait(3); a.push({ k: 'key', key: 'R' }); break; }
        case 'candles': { const t = wish(pick(['7 wax candles', '3 tallow candles'])); use('a', t); use('a', t); break; }
        case 'horn of plenty': { const t = wish('horn of plenty'); use('a', t); use('a', t); break; }
        default: break;
        }
    };

    // ---------------------------------------------------------------- steps
    // One agenda step at the command prompt; returns keys or null (no
    // action this time). done() pops the step.
    P.runAgenda7 = function runAgenda7(st, rows, hx, hy, top, done) {
        const letter = (t) => (t ? this.tagged[t] ?? null : null);
        const dirFor = (d) => {
            if (!d) return null;
            if (d === 'mon') { const adj = this.adjMonsters(rows, hx, hy); if (adj.length) return this.dirKey(...this.pick(adj)); return this.monDir || this.randDir(); }
            if (d === 'pet') { if (this.petPos && Math.max(Math.abs(this.petPos[0] - hx), Math.abs(this.petPos[1] - hy)) === 1) return this.dirKey(this.petPos[0] - hx, this.petPos[1] - hy); return this.randDir(); }
            if (d === 'rand') return this.randDir();
            return d;
        };
        switch (st.k) {
        case 'use': {
            const L = letter(st.tag); done();
            if (!L) return null;
            const nm = this.inv.get(L)?.name || '';
            const key = st.key || keyFor(nm);
            this.stats.tool++;
            this.intent = { letters: st.tag2 && letter(st.tag2) ? [L, letter(st.tag2)] : [L] };
            this.target = dirFor(st.dir);
            if (st.text) this.lineText = st.text;
            return key;
        }
        case 'ext': {
            done();
            // A corpse too heavy to carry lands underfoot: #offer finds it there.
            if (st.tag && !letter(st.tag) && st.name !== 'offer') return null;
            if (st.tag && letter(st.tag)) this.intent = { letters: st.tag2 && letter(st.tag2) ? [letter(st.tag), letter(st.tag2)] : [letter(st.tag)] };
            this.target = dirFor(st.dir);
            if (st.name === 'offer') this.stats.offer++;
            if (st.name === 'invoke') this.stats.invoke++;
            return this.ext(st.name);
        }
        case 'key': { done(); this.target = dirFor(st.dir); return st.after ? this.seq(st.key, st.after) : st.key; }
        case 'poly': { done(); this.polyText = st.text; this.stats.poly++; return this.ext('polyself'); }
        case 'setPoly': { done(); this.polyText = st.text; return null; }
        case 'intrinsic': { done(); this.intrinsicPick = { name: st.name, count: st.count }; this.stats.intrinsic++; return this.ext('wizintrinsic'); }
        case 'wait': { done(); return this.seq(...this.count(st.n, 's')); }
        case 'monster': { done(); this.target = dirFor('mon'); return this.ext('monster'); }
        case 'pray': { done(); return this.pray(); }
        case 'map': { done(); return '\x06'; }
        case 'markAltar': { done(); this.altarPos = [hx, hy]; return null; }
        case 'eatHere': { done(); return 'e'; }
        case 'pickHere': { done(); return ','; }
        case 'dropAny': {
            done();
            const items = [...this.inv].filter(([, it]) => it.cls !== 'coin' && !/being worn|weapon in hand|on (?:left|right) hand|in use/u.test(it.name));
            if (!items.length) return null;
            this.intent = { letters: [this.pick(items)[0]] }; return 'd';
        }
        case 'nameObj': {
            const L = letter(st.tag); done();
            if (!L) return null;
            this.menuPick = /particular object|individual item|a specific/u; this.intent = { letters: [L] }; this.lineText = st.text;
            return this.ext('name');
        }
        case 'jump': {
            done();
            const ds = DIRS8.filter(([dx, dy]) => this.walkable(this.cell(rows, hx + 2 * dx, hy + 2 * dy)) && this.walkable(this.cell(rows, hx + dx, hy + dy)));
            if (!ds.length) return null;
            const [dx, dy] = this.pick(ds);
            const k = this.dirKey(dx, dy);
            return this.seq('#', ...'jump', '\n', k, k, '.');
        }
        case 'fight': {
            st.left = st.left ?? st.n;
            if (st.left-- <= 0) { done(); return null; }
            const adj = this.adjMonsters(rows, hx, hy);
            if (adj.length) { this.stats.fight++; return this.seq('F', this.dirKey(...this.pick(adj))); }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (let y = 1; y <= 21; y++) for (let x = 0; x < 80; x++) {
                if (x === hx && y === hy) continue;
                const c = this.cell(rows, x, y);
                if (c.dec || !MONSTER_RE.test(c.ch) || (this.petPos && this.petPos[0] === x && this.petPos[1] === y)) continue;
                const d = info.dist[y * 80 + x];
                if (d > 0 && d < bd && d <= 8) { bd = d; best = [x, y]; }
            }
            if (best) { const k = this.stepToward(info, hx, hy, best[0], best[1]); if (k) return k; }
            return this.seq(...this.count(2, 's'));
        }
        case 'chatNear': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            // Chat with up to three different '@'s (the leader is one of them).
            st.chatted ??= [];
            const near = (x, y) => st.chatted.some(([a, b]) => Math.abs(a - x) <= 1 && Math.abs(b - y) <= 1);
            const adj = this.adjacentGlyph(rows, hx, hy, /@/u).filter(([dx, dy]) => !near(hx + dx, hy + dy));
            if (adj.length) {
                const [dx, dy] = this.pick(adj);
                st.chatted.push([hx + dx, hy + dy]);
                if (st.chatted.length >= 3) done();
                this.target = this.dirKey(dx, dy); this.stats.chat++; return this.ext('chat');
            }
            const info = this.mapInfo(rows, hx, hy);
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /@/u)) { if ((x === hx && y === hy) || near(x, y)) continue; const d = info.dist[y * 80 + x]; if (d > 0 && d < bd) { bd = d; best = [x, y]; } }
            if (best) return this.goTo(info, hx, hy, best[0], best[1]);
            return null; // explore as usual meanwhile
        }
        case 'vault': {
            st.left = st.left ?? st.tries;
            if (st.left-- <= 0) { done(); return null; }
            const v = this.findVault(rows, hx, hy);
            if (!v) {
                if (st.left === st.tries - 1) return '\x06';
                // No vault here (not every level has one): try the next level down.
                if (st.left <= 0 && (st.hops ?? 0) < 4) {
                    done();
                    const n = (st.level ?? this.opts.vaultLevel ?? 12) + 1;
                    this.agenda.unshift({ k: 'levelport', num: n }, { k: 'map' }, { k: 'vault', tries: st.tries, hops: (st.hops ?? 0) + 1, level: n });
                }
                return null;
            }
            done();
            this.vault = v; this.stats.vault++;
            return this.seq('\x14', ...this.cursorKeys(hx, hy, v[0], v[1]), '.');
        }
        case 'vaultWalk': {
            done();
            const v = this.vault;
            if (!v || hx < v[0] || hx > v[0] + 1 || hy < v[1] || hy > v[1] + 1) return null;
            const cells = [[v[0], v[1]], [v[0] + 1, v[1]], [v[0], v[1] + 1], [v[0] + 1, v[1] + 1]].filter(([x, y]) => !(x === hx && y === hy) && !this.vaultSeen?.has(`${x},${y}`));
            if (!cells.length) return null;
            const [x, y] = cells.at(-1);
            (this.vaultSeen ??= new Set()).add(`${x},${y}`);
            return this.dirKey(x - hx, y - hy);
        }
        default: done(); return null;
        }
    };
    // Monsters beside the hero, not the pet.
    P.adjMonsters = function adjMonsters(rows, hx, hy) {
        const out = [];
        for (const [dx, dy] of DIRS8) {
            const x = hx + dx; const y = hy + dy;
            if (y < 1 || y > 21) continue;
            if (this.petPos && this.petPos[0] === x && this.petPos[1] === y) continue;
            const c = this.cell(rows, x, y);
            if (!c.dec && MONSTER_RE.test(c.ch)) out.push([dx, dy]);
        }
        return out;
    };
    // getpos cursor keys from the hero to (tx, ty): '@' first (getpos.c
    // moves the cursor to the hero), then 8-square jumps where vi-keys allow.
    P.cursorKeys = function cursorKeys(hx, hy, tx, ty) {
        const keys = ['@'];
        let dx = tx - hx; let dy = ty - hy;
        while (dx || dy) {
            const sx = Math.sign(dx); const sy = Math.sign(dy);
            const big = !this.numpad && ((!sy && Math.abs(dx) >= 8) || (!sx && Math.abs(dy) >= 8) || (sx && sy && Math.abs(dx) >= 8 && Math.abs(dy) >= 8));
            const k = this.dirKey(sx, sy);
            keys.push(big ? k.toUpperCase() : k);
            const n = big ? 8 : 1; dx -= sx * n; dy -= sy * n;
        }
        return keys;
    };
    // A vault: a 4x4 ring of wall glyphs around a 2x2 interior (mklev.c
    // create_vault), as the debug-mode map (^F) shows it. Returns the
    // interior's top-left square.
    P.findVault = function findVault(rows) {
        const wall = (x, y) => this.isWall(this.cell(rows, x, y));
        for (let y = 1; y <= 18; y++) for (let x = 0; x <= 76; x++) {
            let ring = true;
            for (let i = 0; i < 4 && ring; i++) if (!wall(x + i, y) || !wall(x + i, y + 3) || !wall(x, y + i) || !wall(x + 3, y + i)) ring = false;
            if (!ring) continue;
            if (wall(x + 1, y + 1) || wall(x + 2, y + 1) || wall(x + 1, y + 2) || wall(x + 2, y + 2)) continue;
            // Not part of a bigger wall run (a corner of two rooms).
            if (wall(x - 1, y + 1) && wall(x - 1, y + 2)) continue;
            return [x + 1, y + 1];
        }
        return null;
    };

    // ---------------------------------------------------------------- prompts
    // Batch 7 prompts on the top line; null if not one of them.
    P.prompt7 = function prompt7(t) {
        const line = (s) => { this.queue.push(...s, '\n'); return this.queue.shift(); };
        if (/Are you really sure you want to break/u.test(t)) return this.chance(this.mode === 'tools' ? 0.85 : 0.1) ? 'y' : 'n';
        if (/Force the gods to be pleased\?/u.test(t)) return this.chance(this.mode === 'gods' ? 0.3 : 0.5) ? 'y' : 'n';
        if (/into that magic portal\?|into the magic portal\?/u.test(t)) return this.chance(0.9) ? 'y' : 'n';
        if (/Become what kind of monster\?/u.test(t)) { const s = this.polyText || this.pick(this.opts.forms || ['newt']); this.polyText = null; return line(s); }
        if (/What tune are you playing\?/u.test(t)) return line(this.tune && this.chance(0.8) ? this.tune : Array.from({ length: 5 }, () => this.pick([...'ABCDEFG'])).join(''));
        if (/Improvise\?/u.test(t)) return this.tune ? (this.chance(0.8) ? 'n' : 'y') : (this.chance(0.6) ? 'y' : 'n');
        if (/Hello stranger, who are you\?/u.test(t)) {
            this.stats.guard++;
            const g = this.opts.guardName || 'self';
            const name = g === 'self' ? ((this.seg.nethackrc.match(/name:(\w+)/u) || [])[1] || 'Arda') : g;
            this.followGuard = this.cmds + 80;
            return line(name);
        }
        if (/What type of (?:scroll|spellbook) do you want to write\?|What do you want to write\?/u.test(t)) { const s = this.lineText || this.pick(SCROLL_WRITE); this.lineText = null; return line(s); }
        if (/What do you look for\?/u.test(t)) { const s = this.lineText || this.pick(['^', '$', 'a']); this.lineText = null; return line(s); }
        if (/What do you want to (?:name|call) this|What do you want to name th/u.test(t) && this.lineText) { const s = this.lineText; this.lineText = null; return line(s); }
        if (/To what level do you want to teleport\?/u.test(t) && this.levelNum) { const n = this.levelNum; this.levelNum = null; this.stats.levelport++; return line(String(n)); }
        return null;
    };
    // Batch 7 menus; null if not one of them.
    P.menu7 = function menu7(rows, all) {
        const tune = all.match(/castle: \d+ \(tune ([A-G]{5})\)/u);
        if (tune) this.tune = tune[1];
        // The title shows on the first page only.
        if (this.intrinsicPick && (/Which intrinsics\?/u.test(all) || this.intrinsicPick.open)) {
            const want = this.intrinsicPick;
            want.open = true;
            for (const r of rows) {
                const m = r.text.match(/(?:^|\s)([a-zA-Z]) - ([a-z][a-z ():+/-]*?)\s*(?:\[\d+\])?\s*$/u);
                if (m && m[2].trim() === want.name) { this.intrinsicPick = null; this.menuSeq = true; return this.seq(...(want.count ? String(want.count) : ''), m[1], '\n'); }
            }
            const pg = all.match(/\((\d+) of (\d+)\)/u);
            if (pg && Number(pg[1]) < Number(pg[2])) return '>';
            this.intrinsicPick = null;
            return '\x1b';
        }
        if (this.menuPick) {
            const re = this.menuPick;
            for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.*)$/u); if (m && re.test(m[2])) { this.menuPick = null; return m[1]; } }
            const pg = all.match(/\((\d+) of (\d+)\)/u);
            if (pg && Number(pg[1]) < Number(pg[2])) return '>';
            this.menuPick = null;
        }
        return null;
    };

    // ---------------------------------------------------------------- free play
    P.modeAction7 = function modeAction7(rows, hx, hy, top, s, info) {
        // Following a vault guard out through its corridor.
        if (this.followGuard && this.cmds < this.followGuard) {
            if (/drop that gold|Please drop/u.test(top) && this.gold && this.chance(0.8)) { this.intent = { letters: ['$'] }; return 'd'; }
            let best = null; let bd = 1e9;
            for (const [x, y] of this.findMap(rows, /@/u)) { if (x === hx && y === hy) continue; const d = info.dist[y * 80 + x]; if (d > 0 && d < bd) { bd = d; best = [x, y]; } }
            if (best && bd > 1) { const k = this.stepToward(info, hx, hy, best[0], best[1]); if (k) return k; }
            if (best) return 's';
        }
        switch (this.mode) {
        case 'deep': {
            if (/\bHome\b/u.test(s.dlvl || '') && this.chance(0.12)) {
                const adj = this.adjacentGlyph(rows, hx, hy, /@/u);
                if (adj.length) { this.target = this.dirKey(...this.pick(adj)); return this.ext('chat'); }
            }
            if (this.chance(0.005)) return '\x06';
            if (this.inv.size && this.chance(0.03)) return this.useInv(rows, hx, hy);
            return null;
        }
        case 'poly':
            if (this.chance(0.05)) { this.target = this.monDir || this.randDir(); return this.ext('monster'); }
            if (this.inv.size && this.chance(0.03)) return this.useInv(rows, hx, hy);
            return null;
        case 'artifacts':
            if (this.artTags?.length && this.chance(0.04)) {
                const L = this.tagged[this.pick(this.artTags)];
                if (L) { this.intent = { letters: [L] }; this.target = this.monDir || this.randDir(); this.stats.invoke++; return this.ext('invoke'); }
            }
            if (this.inv.size && this.chance(0.04)) return this.useInv(rows, hx, hy);
            return null;
        case 'tools':
            if (this.inv.size && this.chance(0.12)) return this.useInv(rows, hx, hy);
            return null;
        default:
            if (this.inv.size && this.chance(0.04)) return this.useInv(rows, hx, hy);
            return null;
        }
    };
}
