// Batch 22: long natural games ('long22' mode). A stronger explorer that
// keeps its equipment, wears and wields what it finds, eats when hungry,
// rests and prays when hurt, waits for its pet at the stairs, advances
// skills, uses unknown items when safe, shops, and descends at a pace set
// by its experience level. Every key is still chosen from C's screen, as in
// bot/play.mjs; nothing reads game state outside the screen.
// modeOpts: pace (depth wanted per experience level), shop (enter and use
//   shops), petWait (wait on the stairs for a visible pet), useRate (share
//   of idle commands spent on items), restAt (rest below this HP fraction).
export const LONG_NATURAL_FAMILIES = new Set(['long22']);

const WORN_RE = /\((?:being worn|on (?:left|right) (?:hand|wrist)|in use|embedded in your skin|lit|attached to you)/u;
const WIELD_RE = /\((?:weapon in hands?|wielded|alternate weapon|in quiver|at the ready|wielded in other hand|weapons? in hands?)/u;
const MISSILE_RE = /\b(?:daggers?|darts?|knife|knives|shuriken|spears?|javelins?|throwing stars?)\b/u;
const BAD_CORPSE_RE = /cockatrice|chickatrice|Medusa|green slime|Rider|Death|Famine|Pestilence|werewolf|wererat|werejackal|lizard corpse.*\bno\b/u;

export function install(Bot) {
    const P = Bot.prototype;
    const is22 = (b) => LONG_NATURAL_FAMILIES.has(b.mode);
    // Boosted start (debug mode; the generator puts modeOpts.boost on a
    // game's fresh-game segments only): a level change and wished-for
    // armour and amulet, which useItem22 then wears.
    const buildAgenda0 = P.buildAgenda;
    P.buildAgenda = function buildAgenda22() {
        if (!is22(this) || !this.opts.boost) return buildAgenda0.call(this);
        const b = this.opts.boost; const a = [];
        if (b.levelchange) a.push({ k: 'levelchange', n: b.levelchange });
        for (const w of b.wishes || []) a.push({ k: 'wish', text: w });
        return a;
    };

    // ---- status: experience level, turn and depth for the report
    const command0 = P.command;
    P.command = function command22(rows, hx, hy, top) {
        if (!is22(this)) return command0.call(this, rows, hx, hy, top);
        const st = rows.slice(21).map((r) => r.text).join('\n');
        const xl = st.match(/\b(?:Xp|Exp|XL|Lvl):(\d+)/u) || st.match(/\bHD:(\d+)/u);
        if (xl) { this.xl = Number(xl[1]); this.stats.maxXL = Math.max(this.stats.maxXL ?? 0, this.xl); }
        const t = st.match(/T:(\d+)/u);
        if (t) this.stats.lastT = Number(t[1]);
        this.stats.estT = this.estTurns;
        this.stats.levels = this.levelMem.size;
        this.shopWanted = Boolean(this.opts.shop);
        // A floating eye ('e') is never meleed: mark the cells beside the
        // hero as off limits for this command (base command's peacefulAt).
        this.peacefulAt ??= new Map();
        for (const [dx, dy] of [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const c = this.cell(rows, hx + dx, hy + dy);
            // Molds and other 'F' have passive attacks that kill weak heroes:
            // meleed only when a lichen is about (it sticks to the hero).
            if (/lichen/u.test(top)) this.lichenUntil = this.cmds + 30;
            const moldOk = c.ch === 'F' && this.cmds < (this.lichenUntil ?? -1);
            if (!c.dec && (c.ch === 'e' || (c.ch === 'F' && !moldOk))) {
                const lvl = (st.match(/Dlvl:\d+/u) || [this.level])[0];
                this.peacefulAt.set(`${lvl}:${hx + dx},${hy + dy}`, this.cmds + 2);
                this.peacefulAt.set(`${this.level}:${hx + dx},${hy + dy}`, this.cmds + 2);
            }
        }
        // pray.c in_trouble(): HP at most 5 or at most a seventh of the
        // maximum is major trouble, which a prayer fixes once the prayer
        // timeout (300 at the start, rnz(350) after a prayer) is at most 200.
        const hp0 = st.match(/HP:(\d+)\((\d+)\)/u);
        const turnNow = t ? Number(t[1]) : this.estTurns;
        if (hp0 && this.sent < this.budget && (Number(hp0[1]) <= 5 || Number(hp0[1]) * 7 <= Number(hp0[2])) && turnNow - this.lastPrayTurn > 900 && turnNow > 120 && this.chance(0.9)) {
            this.turn = turnNow; this.cmds++; this.why = 'pray22'; this.stats.pray22 = (this.stats.pray22 ?? 0) + 1; return this.pray();
        }
        // Hurt, a monster beside the hero and no prayer left: drink an
        // unknown potion, or step to a square no visible monster touches.
        if (hp0 && this.sent < this.budget && Number(hp0[1]) * 5 < Number(hp0[2]) * 2 && turnNow - this.lastPrayTurn <= 900) {
            const mons = [];
            for (let y = Math.max(1, hy - 3); y <= Math.min(21, hy + 3); y++) for (let x = Math.max(0, hx - 3); x <= Math.min(79, hx + 3); x++) {
                const c = this.cell(rows, x, y);
                if ((x !== hx || y !== hy) && !c.dec && /[A-Za-z&;:'@]/u.test(c.ch) && !(this.petPos && this.petPos[0] === x && this.petPos[1] === y)) mons.push([x, y]);
            }
            const adjM = mons.filter(([x, y]) => Math.max(Math.abs(x - hx), Math.abs(y - hy)) === 1);
            if (adjM.length) {
                const pots = [...this.inv].filter(([, it]) => it.cls === 'potion');
                if (pots.length && this.chance(0.45)) { this.intent = { letters: [this.pick(pots)[0]] }; this.cmds++; this.why = 'quaff-hurt'; this.stats.quaffHurt = (this.stats.quaffHurt ?? 0) + 1; return 'q'; }
                if (this.chance(0.6)) {
                    const safe = [];
                    for (const [dx, dy] of [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                        const nx = hx + dx; const ny = hy + dy;
                        const c = this.cell(rows, nx, ny);
                        if (ny < 1 || ny > 21 || (c.dec ? !(c.ch === '~' || c.ch === 'a') : !/[.#<>_{]/u.test(c.ch))) continue;
                        if (mons.some(([x, y]) => Math.max(Math.abs(x - nx), Math.abs(y - ny)) <= 1)) continue;
                        safe.push([dx, dy]);
                    }
                    if (safe.length) { const [dx, dy] = this.pick(safe); this.cmds++; this.why = 'flee'; this.stats.flee22 = (this.stats.flee22 ?? 0) + 1; return this.dirKey(dx, dy); }
                }
            }
        }
        // Fight back: an adjacent hostile is attacked unless the hero is
        // badly hurt (the base loop would often rest or engrave instead).
        if (/You kill |You destroy |is killed!/u.test(top)) {
            this.lastKill = turnNow;
            if (this.lastFight) this.killSpot = { x: this.lastFight[0], y: this.lastFight[1], turn: turnNow, level: this.level };
        }
        // Keep the pet's position current before choosing a target (the
        // base loop does this only when it runs).
        this.trackPet(rows, hx, hy, top);
        if (/You swap places with|is in (?:the|your) way|You displace|You stop\. /u.test(top)) this.swapAt = this.cmds;
        if (hp0 && this.sent < this.budget && Number(hp0[1]) * 3 >= Number(hp0[2]) && !/--More--/u.test(top) && this.cmds - (this.swapAt ?? -99) > 2) {
            const foes = [];
            for (const [dx, dy] of [[-1, 0], [0, 1], [0, -1], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                const x = hx + dx; const y = hy + dy;
                if (y < 1 || y > 21) continue;
                const c = this.cell(rows, x, y);
                if (c.dec || !/[A-Za-z&;:'@]/u.test(c.ch)) continue;
                if (this.petPos && this.petPos[0] === x && this.petPos[1] === y) continue;
                if ((this.peacefulAt.get(`${this.level}:${x},${y}`) ?? -1) > this.cmds) continue;
                if (this.shop && c.ch === '@') continue;
                foes.push([dx, dy]);
            }
            if (foes.length && this.chance(0.9)) {
                const [dx, dy] = this.pick(foes);
                this.lastFight = [hx + dx, hy + dy]; this.stats.fight++; this.stats.fight22 = (this.stats.fight22 ?? 0) + 1; this.cmds++; this.why = 'fight22';
                // A remembered unseen monster ('I') is attacked with F.
                if (this.cell(rows, hx + dx, hy + dy).ch === 'I') return this.seq('F', this.dirKey(dx, dy));
                return this.dirKey(dx, dy);
            }
        }
        // Badly hurt with a monster beside the hero on a staircase: leave by it.
        const hp = st.match(/HP:(\d+)\((\d+)\)/u);
        const mem = this.levelMem.get(this.level);
        if (hp && this.sent < this.budget && Number(hp[1]) * 3 < Number(hp[2]) && mem && this.adjacentGlyph(rows, hx, hy, /[A-Za-z&;:'@]/u).length) {
            const pos = `${hx},${hy}`;
            const k = mem.ups.has(pos) ? '<' : mem.downs.has(pos) ? '>' : null;
            if (k && this.chance(0.85)) { this.stats.stairEscape = (this.stats.stairEscape ?? 0) + 1; this.why = 'stair-escape'; this.cmds++; return k; }
        }
        return command0.call(this, rows, hx, hy, top);
    };

    // ---- messages
    const observe0 = P.observe;
    P.observe = function observe22(top) {
        observe0.call(this, top);
        if (!is22(this)) return;
        if (/You feel more confident in your/u.test(top)) this.wantEnhance = true;
        if (/You are beginning to feel weak|You faint from lack of food/u.test(top)) this.stats.faint = (this.stats.faint ?? 0) + 1;
        if (/You feel a mild buzz|You feel that .* is (?:well-pleased|pleased)|You feel a hopeful feeling|You feel much better/u.test(top)) this.stats.prayOk = (this.stats.prayOk ?? 0) + 1;
        if (/You feel that .* is displeased|You feel guilty|smite|Thou hast angered me/u.test(top)) this.stats.prayBad = (this.stats.prayBad ?? 0) + 1;
        if (/Welcome to experience level (\d+)/u.test(top)) this.stats.levelUps = (this.stats.levelUps ?? 0) + 1;
        if (/(?:yummy|bites|nibbles|eats) .*(?:corpse|food|ration)|You feel that .* is (?:pleased|well-pleased).*sacrifice/u.test(top)) this.stats.petEats = (this.stats.petEats ?? 0) + 1;
        if (/grows up into|grows up to/u.test(top)) this.stats.petGrows = (this.stats.petGrows ?? 0) + 1;
    };

    // ---- prompts
    const prompt7 = P.prompt7;
    P.prompt7 = function prompt22(t) {
        if (!is22(this)) return prompt7.call(this, t);
        if (/^Die\?/u.test(t)) return this.chance(0.7) ? 'y' : 'n';
        if (/Really attack/u.test(t)) {
            if (this.lastFight) { this.peacefulAt ??= new Map(); this.peacefulAt.set(`${this.level}:${this.lastFight[0]},${this.lastFight[1]}`, this.cmds + 60); }
            return 'n';
        }
        if (/eat it\?|eat one\?|eat them\?/u.test(t)) {
            if (BAD_CORPSE_RE.test(t)) return 'n';
            const fresh = this.turn - (this.lastKill ?? -1e9) < 40 || /lichen|lizard|food ration|cram|lembas|fortune|apple|orange|banana|melon|carrot|egg|pancake|candy|tripe|meatball/u.test(t);
            // Weak or fainting: any corpse but the deadly ones beats fainting.
            if (this.weak) return 'y';
            return this.hungry && fresh ? 'y' : 'n';
        }
        if (/Really (?:step|move|walk)|Really (?:step onto|move into)/u.test(t)) return this.chance(0.15) ? 'y' : 'n';
        if (/You have (?:a little|much) trouble lifting|Continue\?/u.test(t)) return this.burdened ? 'n' : (this.chance(0.5) ? 'y' : 'n');
        if (/Do you want to add to the current engraving\?/u.test(t)) return 'n';
        if (/There is a .* here; (?:eat|pick)/u.test(t)) return 'n';
        // Object prompts without a planned item: answer only harmless verbs.
        const vm = t.match(/What do you want to ([a-z ]+?)(?: with| on| from| into)?\? \[([^\]]*)\]/u);
        if (vm && !this.intent?.letters?.length) {
            if (/^(?:drop|throw|put in|sacrifice|take off|remove|offer|sell|dip)$/u.test(vm[1]) && !/write/u.test(vm[1])) return '\x1b';
            if (/^eat$/u.test(vm[1])) {
                const foods = [...this.inv].filter(([, it]) => it.cls === 'food' && !BAD_CORPSE_RE.test(it.name)).map(([L]) => L).filter((L) => vm[2].includes(L) || /[a-zA-Z]-[a-zA-Z]/u.test(vm[2]));
                if (foods.length) return this.pick(foods);
            }
        }
        return prompt7.call(this, t);
    };

    // ---- menus
    const menu7 = P.menu7;
    P.menu7 = function menu22(rows, all) {
        if (!is22(this)) return menu7.call(this, rows, all);
        if (/Pick a skill to advance/u.test(all)) {
            for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z]) - /u); if (m) { this.stats.enhance = (this.stats.enhance ?? 0) + 1; return m[1]; } }
            return '\x1b';
        }
        // Drop and put-in menus: never pick worn or wielded things.
        if (/What would you like to drop\?|Drop what|Put in what\?/u.test(all)) {
            const ok = [];
            for (const r of rows) { const m = r.text.match(/(?:^|\s)([a-zA-Z]) - (.+)$/u); if (m && !WORN_RE.test(m[2]) && !WIELD_RE.test(m[2])) ok.push(m[1]); }
            if (!ok.length || this.chance(0.5)) return '\x1b';
            this.queue.push(this.pick(ok), '\n'); this.menuSeq = true; return this.queue.shift();
        }
        return menu7.call(this, rows, all);
    };

    // ---- how long to stay on a level: deeper than the experience level
    // warrants, stay a long time (fight, explore, search); shallower, move on.
    const pickLevelTarget0 = P.pickLevelTarget;
    P.pickLevelTarget = function pickLevelTarget22(s) {
        if (!is22(this)) return pickLevelTarget0.call(this, s);
        const d = s.dnum || 1;
        const want = Math.max(1, Math.floor((this.xl ?? 1) * (this.opts.pace ?? 1)) + 1);
        if (d <= 1 && (this.xl ?? 1) <= 1) return this.rng.range(120, 300);
        if (d < want) return this.rng.range(40, 140);
        return this.rng.range(350, 900);
    };

    // ---- altar drops leave equipment alone
    const useFeature0 = P.useFeature;
    P.useFeature = function useFeature22(kind, canPray) {
        if (!is22(this)) return useFeature0.call(this, kind, canPray);
        // Fountains summon water demons and moccasins: mostly just look.
        if (kind === 'fountain') return this.chance(0.15) ? 'q' : ':';
        if (kind !== 'altar') return useFeature0.call(this, kind, canPray);
        const loose = [...this.inv].filter(([, it]) => !WORN_RE.test(it.name) && !WIELD_RE.test(it.name) && it.cls !== 'coin');
        const c = this.weighted([['drop', loose.length ? 4 : 0], ['offer', 2], ['pray', canPray ? 0.5 : 0], ['look', 1], ['chat', 0.3]]);
        if (c === 'drop') { this.intent = { letters: [this.pick(loose)[0]] }; return 'd'; }
        if (c === 'offer') return this.ext('offer');
        if (c === 'pray') return this.pray();
        if (c === 'chat') return this.ext('chat');
        return ':';
    };

    // ---- purposeful item use
    P.useItem22 = function useItem22(rows, hx, hy, s) {
        const inv = [...this.inv];
        this.tried22 ??= new Set();
        const key = (verb, L, it) => `${verb}:${L}:${it.name}`;
        const untried = (verb) => ([L, it]) => !this.tried22.has(key(verb, L, it));
        const mark = (verb, L, it) => { this.tried22.add(key(verb, L, it)); this.stats.use++; this.verb(`22${verb}`); };
        const fullHp = s.hp != null && s.hp * 10 >= s.hpmax * 9;
        // Wear armor not yet worn (one try per item; C refuses a filled slot).
        const armor = inv.filter(([, it]) => it.cls === 'armor' && !WORN_RE.test(it.name) && !/\bcursed\b/u.test(it.name)).filter(untried('W'));
        if (armor.length && this.chance(0.7)) { const [L, it] = this.pick(armor); mark('W', L, it); this.intent = { letters: [L] }; this.why = 'wear'; return 'W'; }
        // Wield a weapon if none is wielded.
        const wielded = inv.some(([, it]) => /\(weapons? in hands?|\(wielded/u.test(it.name));
        const weapons = inv.filter(([, it]) => it.cls === 'weapon' && !MISSILE_RE.test(it.name) && !/arrows?|bolts?|\bcursed\b/u.test(it.name)).filter(untried('w'));
        if (!wielded && weapons.length && this.chance(0.7) && this.role !== 'Monk') { const [L, it] = this.pick(weapons); mark('w', L, it); this.intent = { letters: [L] }; this.why = 'wield'; return 'w'; }
        // Unknown potions and scrolls, when healthy.
        const r = this.weighted([['q', fullHp ? 2 : 0.3], ['r', fullHp ? 2.5 : 0.3], ['P', 0.6], ['R', 0.4], ['Ewand', 1], ['a', 0.8], ['book', this.caster ? 1.5 : 0.3], ['none', 4]]);
        switch (r) {
        case 'q': { const l = inv.filter(([, it]) => it.cls === 'potion'); if (!l.length) return null; const [L, it] = this.pick(l); mark('q', L, it); this.intent = { letters: [L] }; this.why = 'quaff'; return 'q'; }
        case 'r': { const l = inv.filter(([, it]) => it.cls === 'scroll'); if (!l.length) return null; const [L, it] = this.pick(l); mark('r', L, it); this.intent = { letters: [L] }; this.why = 'read'; return 'r'; }
        case 'book': { const l = inv.filter(([, it]) => it.cls === 'book').filter(untried('rb')); if (!l.length) return null; const [L, it] = this.pick(l); mark('rb', L, it); this.intent = { letters: [L] }; this.why = 'read book'; return 'r'; }
        case 'P': { const l = inv.filter(([, it]) => (it.cls === 'ring' || it.cls === 'amulet') && !WORN_RE.test(it.name)).filter(untried('P')); if (!l.length) return null; const [L, it] = this.pick(l); mark('P', L, it); this.intent = { letters: [L] }; this.why = 'put on'; return 'P'; }
        case 'R': { const l = inv.filter(([, it]) => (it.cls === 'ring' || it.cls === 'amulet') && WORN_RE.test(it.name)); if (!l.length) return null; const [L, it] = this.pick(l); mark('R', L, it); this.intent = { letters: [L] }; this.why = 'remove'; return 'R'; }
        case 'Ewand': { const l = inv.filter(([, it]) => it.cls === 'wand').filter(untried('E')); if (!l.length) return null; const [L, it] = this.pick(l); mark('E', L, it); this.intent = { letters: [L] }; this.why = 'engrave-test'; return 'E'; }
        case 'a': { const l = inv.filter(([, it]) => it.cls === 'tool' && !/pick-axe|mattock/u.test(it.name)); if (!l.length) return null; const [L, it] = this.pick(l); mark('a', L, it); this.intent = { letters: [L] }; this.why = 'apply'; return 'a'; }
        default: return null;
        }
    };

    // ---- the command loop's family hook
    const modeAction0 = P.modeAction;
    P.modeAction = function modeAction22(rows, hx, hy, top, s, info, canPray) {
        if (!is22(this)) return modeAction0.call(this, rows, hx, hy, top, s, info, canPray);
        this.burdened = s.burdened;
        this.weak = /\b(?:Weak|Fainting|Fainted)\b/u.test(rows.slice(21).map((r) => r.text).join(' '));
        // Remember where the last kill happened: its corpse, if it left one.
        const ks = this.killSpot;
        if ((this.hungry || this.weak) && ks && ks.level === this.level && this.turn - ks.turn < 40 && (ks.tries = (ks.tries ?? 0) + 1) < 12) {
            if (ks.x === hx && ks.y === hy) { this.killSpot = null; this.stats.eatCorpse = (this.stats.eatCorpse ?? 0) + 1; this.why = 'eat-kill'; return 'e'; }
            if (info.dist[ks.y * 80 + ks.x] > 0) { this.why = 'to-kill'; const k = this.stepToward(info, hx, hy, ks.x, ks.y); if (k) return k; }
        }
        // Hungry: eat from the pack (base command eats only now and then).
        if (this.hungry && !this.noFood && this.chance(0.4)) { this.stats.eat++; this.eatInv = true; this.why = 'eat22'; return 'e'; }
        if (this.wantEnhance) { this.wantEnhance = false; this.why = 'enhance'; return this.ext('enhance'); }
        // Rest when hurt and alone.
        // Once below restAt, keep resting until HP is back to 85%, while no
        // monster other than the pet is within five squares.
        const restAt = this.opts.restAt ?? 0.5;
        if (s.hp != null && s.hp < s.hpmax * restAt) this.resting = true;
        if (s.hp != null && s.hp >= s.hpmax * 0.85) this.resting = false;
        let near = 0;
        for (let y = Math.max(1, hy - 5); y <= Math.min(21, hy + 5); y++) for (let x = Math.max(0, hx - 5); x <= Math.min(79, hx + 5); x++) {
            if (x === hx && y === hy) continue;
            if (this.petPos && this.petPos[0] === x && this.petPos[1] === y) continue;
            const c = this.cell(rows, x, y);
            if (!c.dec && /[A-Za-z&;:'@]/u.test(c.ch)) near++;
        }
        if (this.resting && !near && this.chance(0.95)) {
            this.stats.rest22 = (this.stats.rest22 ?? 0) + 1; this.why = 'rest22';
            return this.seq(...this.count(this.pick([10, 20, 20]), 's'));
        }
        // Monsters in line: throw a missile or zap a known attack wand at them.
        if (this.monDir && this.chance(0.25)) {
            const miss = [...this.inv].filter(([, it]) => it.cls === 'weapon' && MISSILE_RE.test(it.name) && !WIELD_RE.test(it.name));
            if (miss.length) { const [L] = this.pick(miss); this.intent = { letters: [L] }; this.target = this.monDir; this.stats.throw22 = (this.stats.throw22 ?? 0) + 1; this.why = 'throw'; return 't'; }
            const wands = [...this.inv].filter(([, it]) => /wand of (?:striking|magic missile|sleep|cold|fire|lightning|slow monster|undead turning)/u.test(it.name));
            if (wands.length && s.hp * 2 < s.hpmax) { const [L] = this.pick(wands); this.intent = { letters: [L] }; this.target = this.monDir; this.why = 'zap'; return 'z'; }
        }
        // Wait on the down stairs for a visible pet before leaving.
        const mem = this.levelMem.get(this.level);
        const onDown = mem && mem.downs.has(`${hx},${hy}`);
        if (this.opts.petWait && onDown && this.levelCmds > this.levelTarget && this.petPos) {
            const d = Math.max(Math.abs(this.petPos[0] - hx), Math.abs(this.petPos[1] - hy));
            if (this.petWaitLevel !== this.level) { this.petWaitLevel = this.level; this.petWaits = 0; }
            if (d > 1 && d <= 8 && this.petWaits++ < 12) { this.stats.petWait = (this.stats.petWait ?? 0) + 1; this.why = 'pet-wait'; return 's'; }
        }
        // Shops.
        if (this.opts.shop && (this.shop || (s.dnum ?? 1) >= 2)) { const k = this.shopAction(rows, hx, hy, top, s, info); if (k) return k; }
        // Features (fountains, altars, thrones), as every family does.
        const fk = this.featureAction(rows, hx, hy, top, info, canPray);
        if (fk) return fk;
        // Keep the inventory list fresh, then use items.
        if (this.cmds - this.invAt > 40 && this.chance(0.5)) { this.reading = 'inv'; this.why = 'inv'; return 'i'; }
        if (this.chance(this.opts.useRate ?? 0.06)) { const k = this.useItem22(rows, hx, hy, s); if (k) return k; }
        // Explore the frontier first (numpad games walk; travel's cursor
        // moves one square per digit there).
        const fr = info.frontier;
        if (fr.length && this.levelCmds < this.levelTarget && this.chance(0.55)) {
            const [tx, ty] = fr[Math.min(fr.length - 1, this.chance(0.75) ? 0 : this.rng.int(3))];
            const near = Math.max(Math.abs(tx - hx), Math.abs(ty - hy)) <= 2;
            if (near || this.numpad) { const k = this.stepToward(info, hx, hy, tx, ty); if (k) { this.why = 'explore22'; return k; } }
            if (!this.numpad && this.cmds >= (this.noTravelUntil ?? 0)) { this.why = 'explore22'; return this.travelPos(hx, hy, tx, ty); }
        }
        return null;
    };

    // ---- random item use from the base command loop: route to useItem22
    const useItem0 = P.useItem;
    P.useItem = function useItem(rows, hx, hy) {
        if (!is22(this)) return useItem0.call(this, rows, hx, hy);
        const s = this.status(rows);
        const k = this.useItem22(rows, hx, hy, s);
        if (k) return k;
        return this.seq(...this.count(this.pick([5, 10]), 's'));
    };
    // ---- misc commands without equipment loss
    const misc0 = P.misc;
    P.misc = function misc22() {
        if (!is22(this)) return misc0.call(this);
        const c = this.weighted([[':', 3], ['kick', 0.5], ['open', 1], ['close', 0.5], ['^X', 0.6], ['\\', 0.3], ['sit', 0.3], ['chat', 0.6], ['loot', 0.4], ['pay', 0.3],
            ['^P', 0.6], ['^R', 0.3], ['#terrain', 0.2], ['offer', 0.2], ['enhance', 0.5], ['overview', 0.4], ['travel<', 0.4], ['^O', 0.3], ['I', 0.4], ['turn', this.role === 'Knight' || this.role === 'Priest' ? 0.3 : 0]]);
        switch (c) {
        case 'kick': return this.seq('\x04', this.randDir());
        case 'open': return this.seq('o', this.randDir());
        case 'close': return this.seq('c', this.randDir());
        case '^X': return '\x18';
        case '^P': return '\x10';
        case '^R': return '\x12';
        case '^O': return this.ext('overview');
        case 'I': return this.seq('I', this.pick(['u', 'a', '*', 'x']));
        case 'sit': return this.ext('sit');
        case 'chat': this.target = this.randDir(); return this.ext('chat');
        case 'loot': return this.ext('loot');
        case 'offer': return this.ext('offer');
        case 'enhance': return this.ext('enhance');
        case '#terrain': return this.ext('terrain');
        case 'overview': return this.ext('overview');
        case 'turn': return this.ext('turn');
        case 'pay': return 'p';
        case 'travel<': this.stats.travel++; return this.seq('_', '<', '.');
        default: return c;
        }
    };
}
