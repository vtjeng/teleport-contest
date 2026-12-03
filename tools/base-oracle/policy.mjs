// Base game policy, driven only by the driving engine's screen (ours), so
// the same keys replay on any engine and in the C recorder.
// genConfig(seed): a launch config (role, race, alignment, options, date).
// playGame(p, job): a long game of mixed actions; never sends ^V ? followed
// by an unreachable level's letter (Fort Ludios before its portal).

export function prng(seed) {
    let s = (seed >>> 0) || 1;
    const next = (n) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s % n; };
    return { rnd: next, pick: (arr) => arr[next(arr.length)], chance: (pct) => next(1000) < pct * 10 };
}

// Valid role/race/alignment combinations (role.c races[] and roles[]).
const ROLES = {
    Archeologist: { races: ['human', 'dwarf', 'gnome'], aligns: ['lawful', 'neutral'] },
    Barbarian: { races: ['human', 'orc'], aligns: ['neutral', 'chaotic'] },
    Caveman: { races: ['human', 'dwarf', 'gnome'], aligns: ['lawful', 'neutral'] },
    Healer: { races: ['human', 'gnome'], aligns: ['neutral'] },
    Knight: { races: ['human'], aligns: ['lawful'] },
    Monk: { races: ['human'], aligns: ['lawful', 'neutral', 'chaotic'] },
    Priest: { races: ['human', 'elf'], aligns: ['lawful', 'neutral', 'chaotic'] },
    Rogue: { races: ['human', 'orc'], aligns: ['chaotic'] },
    Ranger: { races: ['human', 'elf', 'gnome', 'orc'], aligns: ['neutral', 'chaotic'] },
    Samurai: { races: ['human'], aligns: ['lawful'] },
    Tourist: { races: ['human'], aligns: ['neutral'] },
    Valkyrie: { races: ['human', 'dwarf'], aligns: ['lawful', 'neutral'] },
    Wizard: { races: ['human', 'elf', 'gnome', 'orc'], aligns: ['neutral', 'chaotic'] },
};
const RACE_ALIGN = { human: null, elf: ['chaotic'], dwarf: ['lawful'], gnome: ['neutral'], orc: ['chaotic'] };
const NAMES = ['Ada', 'Brom', 'Cleo', 'Dax', 'Elin', 'Fen', 'Gus', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lior', 'Mira', 'Nox', 'Oslo', 'Pia', 'Quill', 'Rhea', 'Sol', 'Tam'];

export function genConfig(seed) {
    const R = prng(seed * 7919 + 101);
    const role = R.pick(Object.keys(ROLES));
    const { races, aligns } = ROLES[role];
    const race = R.pick(races);
    const okAligns = aligns.filter((a) => !RACE_ALIGN[race] || RACE_ALIGN[race].includes(a));
    const align = R.pick(okAligns);
    const gender = role === 'Valkyrie' ? 'female' : R.pick(['male', 'female']);
    const mode = R.rnd(100);
    const playmode = mode < 45 ? 'debug' : mode < 50 ? 'explore' : 'normal';
    const lines = [];
    const facets = R.rnd(10) ? `role:${role},race:${race},gender:${gender},align:${align}` : `role:${role}`;
    lines.push(`OPTIONS=name:${R.pick(NAMES)},${facets}${playmode !== 'normal' ? `,playmode:${playmode}` : ''}`);
    const flags = [];
    flags.push(R.rnd(4) ? '!autopickup' : R.pick(['autopickup,pickup_types:$', 'autopickup,pickup_types:%', 'autopickup,pickup_types:$?!/="+', 'autopickup']));
    if (R.rnd(2)) flags.push('!tutorial');
    if (R.rnd(3) === 0) flags.push('!legacy');
    if (R.rnd(4) === 0) flags.push('!splash_screen');
    if (R.rnd(4) === 0) flags.push('pushweapon,showexp,time,color,lit_corridor');
    if (R.rnd(8) === 0) flags.push('!verbose');
    if (R.rnd(8) === 0) flags.push('mention_walls');
    if (R.rnd(6) === 0) flags.push('pettype:none');
    else if (R.rnd(6) === 0) flags.push(`pettype:${R.pick(['cat', 'dog', 'horse'])}`);
    if (R.rnd(10) === 0) flags.push('time,showscore');
    if (R.rnd(10) === 0) flags.push('number_pad:1');
    if (R.rnd(10) === 0) flags.push('!rest_on_space');
    if (R.rnd(10) === 0) flags.push('safe_pet');
    if (R.rnd(12) === 0) flags.push('confirm');
    if (R.rnd(12) === 0) flags.push('hilite_pet');
    if (R.rnd(12) === 0) flags.push('sortloot:none');
    if (R.rnd(12) === 0) flags.push('autodig');
    if (R.rnd(12) === 0) flags.push('autoquiver');
    if (R.rnd(12) === 0) flags.push('!cmdassist');
    if (R.rnd(15) === 0) flags.push('fruit:mango');
    if (R.rnd(15) === 0) flags.push('packorder:")[%?+!=/(*`0_');
    lines.push(`OPTIONS=${flags.join(',')}`);
    if (R.rnd(3)) lines.push(R.pick(['OPTIONS=disclose:yi ya yv yg yc yo', 'OPTIONS=disclose:-i -a -v -g -c -o', 'OPTIONS=disclose:+i +a +v +g +c +o', 'OPTIONS=disclose:ni na nv ng nc no']));
    lines.push(`OPTIONS=suppress_alert:${R.pick(['3.4.3', '3.3.1'])}`);
    if (R.rnd(5)) lines.push('OPTIONS=symset:DECgraphics');
    if (R.rnd(8) === 0) lines.push(`OPTIONS=msg_window:${R.pick(['reversed', 'full', 'single', 'combination'])}`);
    if (R.rnd(8) === 0) lines.push(`OPTIONS=runmode:${R.pick(['walk', 'crawl', 'teleport', 'run'])}`);
    if (R.rnd(10) === 0) lines.push('OPTIONS=horsename:Shadowfax,dogname:Rex,catname:Tom');
    if (R.rnd(12) === 0) lines.push('OPTIONS=statushilites:0');
    // A date anywhere in 2020..2031: moon phase, Friday 13th, night.
    const y = 2020 + R.rnd(12), mo = 1 + R.rnd(12), d = 1 + R.rnd(28), h = R.rnd(24), mi = R.rnd(60), s = R.rnd(60);
    const p2 = (n) => String(n).padStart(2, '0');
    return { seed: 1 + R.rnd(99999999), datetime: `${y}${p2(mo)}${p2(d)}${p2(h)}${p2(mi)}${p2(s)}`, tzOffset: R.pick([240, 300, 240, 300, 0, 480, -60, -540]), nethackrc: `${lines.join('\n')}\n` };
}

const DIRS = 'hjklyubn';
const INV = 'abcdefghijklmnopqrstuvwxyz';
const WISHES = ['blessed +2 gray dragon scale mail', 'wand of digging', 'wand of striking', 'wand of fire', 'wand of cold', 'wand of sleep',
    'wand of teleportation', 'wand of create monster', 'wand of polymorph', 'wand of wishing', 'scroll of genocide', 'scroll of teleportation',
    'blessed scroll of remove curse', 'potion of gain level', 'cursed potion of gain level', 'potion of healing', 'potion of see invisible',
    'magic lamp', 'oil lamp', 'pick-axe', 'bag of holding', 'bag of tricks', 'unicorn horn', 'magic marker', 'stethoscope', 'tinning kit',
    'ring of levitation', 'ring of conflict', 'ring of regeneration', 'amulet of life saving', 'amulet of strangulation', 'cockatrice corpse',
    'lizard corpse', 'tin', 'egg', 'food ration', 'fortune cookie', 'cream pie', '10 daggers', 'silver saber', 'Excalibur', 'Mjollnir',
    'spellbook of force bolt', 'spellbook of magic missile', 'spellbook of identify', 'crystal ball', 'figurine', 'saddle', 'leash',
    'blindfold', 'towel', 'mirror', 'tooled horn', 'drum of earthquake', 'land mine', 'beartrap', 'boulder', 'large box', 'chest', 'iron safe',
    'gold piece', '2000 gold pieces', 'luckstone', 'loadstone', 'touchstone', 'crystal plate mail', 'speed boots', 'levitation boots',
    'helm of opposite alignment', 'cloak of invisibility', 'gauntlets of power', 'expensive camera', 'candelabrum', 'holy water', 'unholy water'];
const CREATE = ['newt', 'jackal', 'kitten', 'pony', 'little dog', 'gnome lord', 'dwarf', 'hill orc', 'soldier ant', 'floating eye', 'nymph',
    'leprechaun', 'shopkeeper', 'watchman', 'priest', 'gelatinous cube', 'cockatrice', 'chameleon', 'mind flayer', 'vampire bat',
    'rust monster', 'disenchanter', 'giant mimic', 'werewolf', 'unicorn', 'white unicorn', 'black unicorn', 'gray unicorn', 'lich', 'ghost',
    'water demon', 'succubus', 'incubus', 'troll', 'Medusa', 'minotaur', 'purple worm', 'gremlin', 'tengu', 'quantum mechanic'];

// Answer whatever the game asks until it waits for a command.
export async function settle(p, R, opt, limit = 60) {
    while (!p.ended && limit-- > 0) {
        const s = p.text, top = p.top;
        if (p.phase === 'command' && !/--More--/.test(s)) return;
        if (/--More--/.test(s)) { await p.key(R.rnd(20) ? '\n' : '\x1b'); continue; }
        if (/Shall I pick .* for you\?/.test(s)) { await p.key('y'); continue; }
        if (/Is this ok\?/.test(s)) { await p.key('y'); continue; }
        if (/Do you want a tutorial\?/.test(s)) { await p.key(R.rnd(5) ? 'n' : 'y'); continue; }
        if (/Die\?/.test(top)) { await p.key(R.chance(opt.die) ? 'y' : 'n'); continue; }
        if (/Really quit\?/.test(top)) { await p.key(opt.quitting ? 'y' : 'n'); continue; }
        if (/Do you want your possessions identified|Do you want to see/.test(top)) { await p.key(R.pick(['y', 'n', 'q', 'y'])); continue; }
        if (/Beware, there will be no return|Really save|Overwrite/.test(top)) { await p.key('n'); continue; }
        if (/For what do you wish\?/.test(top)) { await p.keysOf(`${R.pick(WISHES)}\n`); continue; }
        if (/Create what kind of monster\?/.test(top)) { await p.keysOf(`${R.pick(CREATE)}\n`); continue; }
        if (/In what direction/.test(top)) { await p.key(R.pick(`${DIRS}.<>`)); continue; }
        if (/What do you want to (write|engrave|burn|scribble|melt)/.test(top)) { await p.keysOf(`${R.pick(['Elbereth', 'x', 'Elbereth', 'hello'])}\n`); continue; }
        if (/Do you want to add to the current engraving/.test(top)) { await p.key(R.pick(['y', 'n'])); continue; }
        if (/What do you want to (call|name)|Call |What do you want to annotate|What is your name/.test(top)) { await p.keysOf(`${R.pick(['foo', 'x', 'bar'])}\n`); continue; }
        if (/Level teleport to where|To what level do you want/.test(s)) {
            // ^V's menu: choose a listed level but never Fort Ludios.
            if (/\(\d+ of \d+\)|\(end\)/.test(s)) {
                const letters = p.s.t.map((l) => l.match(/^ ?([a-zA-Z]) - (.*)/)).filter(Boolean).filter((m) => !/knox|Ludios/i.test(m[2])).map((m) => m[1]);
                if (letters.length && R.rnd(4)) { await p.key(R.pick(letters)); continue; }
                await p.key('\x1b'); continue;
            }
            await p.keysOf(`${1 + R.rnd(12)}\n`); continue;
        }
        const m = top.match(/\[([^\]]+)\](?: \(\w+\))?\s*$/);
        if (m) {
            let choices = m[1].replace(/ or \?\*?/, '').replace(/[- ]/g, '');
            if (/ynaq|yn/.test(choices)) choices = 'yn';
            await p.key(R.pick([...choices, '\x1b'].filter((c) => c !== '?' && c !== '*')));
            continue;
        }
        if (/\(end\)|\(\d+ of \d+\)/.test(s)) {
            // A menu: choose one of its listed letters, or leave it.
            const letters = p.s.t.flatMap((l) => [...l.matchAll(/(?:^|\s)([a-zA-Z]) - /g)].map((m) => m[1]));
            if (R.rnd(3) === 0 || !letters.length) await p.key('\x1b');
            else { await p.key(R.pick(letters)); await p.key('\n'); }
            continue;
        }
        if (/(Where do you want|Pick an object|Pick a monster|select a location|move the cursor)/i.test(s)) {
            await p.key(R.rnd(2) ? '.' : '\x1b'); continue;
        }
        await p.key('\x1b');
    }
}

export async function cursorTo(p, x, y, pick = '.') {
    const row = y + 1;
    let { row: r, col: c } = p.cursor;
    let keys = '';
    while (c - x >= 8) { keys += 'H'; c -= 8; }
    while (x - c >= 8) { keys += 'L'; c += 8; }
    while (c > x) { keys += 'h'; c--; }
    while (c < x) { keys += 'l'; c++; }
    while (r - row >= 8) { keys += 'K'; r -= 8; }
    while (row - r >= 8) { keys += 'J'; r += 8; }
    while (r > row) { keys += 'k'; r--; }
    while (r < row) { keys += 'j'; r++; }
    await p.keysOf(keys + pick);
}

function openSquare(p, R) {
    const walk = /[.·#<>_{}%)\[(*?!/=+"$`]/;
    for (let i = 0; i < 300; i++) {
        const x = 1 + R.rnd(78), y = 1 + R.rnd(20);
        if (walk.test(p.s.t[y + 1][x])) return [x, y];
    }
    return [1 + R.rnd(78), 1 + R.rnd(20)];
}

const EXT = ['#pray\n', '#pray\n', '#chat\n', '#offer\n', '#sit\n', '#loot\n', '#force\n', '#enhance\n', '#turn\n', '#monster\n', '#dip\n',
    '#ride\n', '#jump\n', '#untrap\n', '#terrain\n', '#overview\n', '#chronicle\n', '#conduct\n', '#attributes\n', '#tip\n', '#rub\n',
    '#wipe\n', '#invoke\n', '#name\n', '#annotate\n', '#known\n', '#vanquished\n', '#genocided\n', '#twoweapon\n', '#swap\n', '#retravel\n'];
const WIZ = ['\x17', '\x17', '\x17', '\x07', '\x06', '\x05', '\x09', '\x0f', '#wizintrinsic\n', '#wizmakemap\n', '#levelchange\n',
    '#wizlevelport\n', '#wizdetect\n', '#wizgenesis\n', '#wizsmell\n', '#wizwhere\n', '#wizrumorcheck\n'];

export async function action(p, R, opt) {
    const r = R.rnd(1000);
    if (r < 330) { const d = R.pick(DIRS); return p.key(R.rnd(8) ? d : d.toUpperCase()); }
    if (r < 360) { await p.key('_'); if (/Where do you want to travel/.test(p.text)) { await p.key(R.pick(['<', '>', '_', '<', '>', 'm', '@'])); await p.key(R.pick(['.', ',', ';', '.'])); } return; }
    if (r < 400) return p.key(R.pick(['>', '>', '<']));
    if (r < 430) return p.keysOf(R.pick(['s', '5s', '20s', 'n20s', '.']));
    if (r < 460) return p.key(',');
    if (r < 470) return p.keysOf(`d${R.pick(INV)}`);
    if (r < 475) return p.key('D');
    if (r < 490) return p.keysOf(`e${R.pick(INV)}`);
    if (r < 505) return p.keysOf(`q${R.pick(INV)}`);
    if (r < 520) return p.keysOf(`r${R.pick(INV)}`);
    if (r < 535) return p.keysOf(`z${R.pick(INV)}`);
    if (r < 550) return p.keysOf(`t${R.pick(INV)}${R.pick(DIRS)}`);
    if (r < 558) return p.keysOf(`f${R.pick(DIRS)}`);
    if (r < 575) return p.keysOf(`a${R.pick(INV)}`);
    if (r < 585) return p.keysOf(`W${R.pick(INV)}`);
    if (r < 595) return p.keysOf(`w${R.pick(INV + '-')}`);
    if (r < 600) return p.keysOf(`P${R.pick(INV)}`);
    if (r < 605) return p.keysOf(`R${R.pick(INV)}`);
    if (r < 610) return p.keysOf(`T${R.pick(INV)}`);
    if (r < 618) return p.keysOf(`E${R.pick('-' + INV)}`);
    if (r < 630) return p.keysOf(`\x04${R.pick(DIRS)}`);
    if (r < 640) return p.keysOf(`o${R.pick(DIRS)}`);
    if (r < 645) return p.keysOf(`c${R.pick(DIRS)}`);
    if (r < 655) return p.keysOf(`F${R.pick(DIRS)}`);
    if (r < 665) return p.key('p');
    if (r < 715) return p.keysOf(R.pick(EXT));
    if (r < 745) return p.key(R.pick(['i', ':', 'I', '\\', '\x10', '\x12', '\x18', 'x', '@', '^', ')', '[', '=', '"', '(', '$', '+', 'C', '`']));
    if (r < 750) return p.keysOf(`m${R.pick(DIRS)}`);
    if (r < 752) { opt.quitting = R.chance(50); return p.keysOf('#quit\n'); }
    if (opt.debug) {
        if (r < 820) {
            const [x, y] = openSquare(p, R);
            await p.key('\x14');
            if (!/Where do you want to be teleported/.test(p.text)) return;
            for (let i = 0; i < 4 && /--More--/.test(p.text); i++) await p.key('\n');
            if (p.cursor.row < 1 || p.ended) return p.key('\x1b');
            return cursorTo(p, x, y);
        }
        if (r < 840) return p.keysOf('\x16?\n');
        if (r < 940) return p.keysOf(R.pick(WIZ));
    }
    return p.key(R.pick(DIRS));
}

export async function playGame(p, job) {
    const R = prng(job.seed * 104729 + 3);
    const opt = { debug: /playmode:debug/.test(job.config.nethackrc), die: R.pick([2, 10, 30]), quitting: false };
    await settle(p, R, opt);
    while (!p.ended) {
        await action(p, R, opt);
        await settle(p, R, opt);
    }
}
