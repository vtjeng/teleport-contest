// Screen model for bot2: decodes the recorder's screen (ANSI SGR colours,
// run-length cursor moves, SO/SI DEC line drawing) into 24 rows of cells and
// classifies map cells. Everything here is read from the screen C showed.
//
// Colours are NetHack colour indexes (0-15): SGR 30-37 give 0-7, 90-97 give
// 8-15, the default foreground is 7 (gray). NetHack's black (0) can appear
// as 8 (dark gray); callers treat them alike.

export function decode(screen) {
    const rows = [];
    let dec = false; let fg = 7; let inv = false; let ul = false; let bold = false;
    for (const line of String(screen || '').split('\n')) {
        const cells = [];
        let i = 0;
        while (i < line.length) {
            const c = line[i];
            if (c === '\x1b') {
                const m = line.slice(i).match(/^\x1b\[([0-9;?]*)([A-Za-z])/u);
                if (m) {
                    if (m[2] === 'C') { const n = Number(m[1] || 1); for (let k = 0; k < n; k++) cells.push({ ch: ' ', fg: 7, inv: false, ul: false, dec: false }); }
                    else if (m[2] === 'm') {
                        const ps = (m[1] || '0').split(';').map(Number);
                        for (let j = 0; j < ps.length; j++) {
                            const p = ps[j];
                            if (p === 0) { fg = 7; inv = false; ul = false; bold = false; }
                            else if (p === 1) bold = true;
                            else if (p === 22) bold = false;
                            else if (p === 4) ul = true;
                            else if (p === 24) ul = false;
                            else if (p === 7) inv = true;
                            else if (p === 27) inv = false;
                            else if (p >= 30 && p <= 37) fg = p - 30;
                            else if (p === 39) fg = 7;
                            else if (p >= 90 && p <= 97) fg = p - 90 + 8;
                            else if (p === 38 && ps[j + 1] === 5) { fg = ps[j + 2] & 15; j += 2; }
                        }
                    }
                    i += m[0].length; continue;
                }
                i++; continue;
            }
            if (c === '\x0e') { dec = true; i++; continue; }
            if (c === '\x0f') { dec = false; i++; continue; }
            cells.push({ ch: c, fg: bold && fg < 8 && fg !== 0 ? fg : fg, inv, ul, dec });
            i++;
        }
        while (cells.length < 80) cells.push({ ch: ' ', fg: 7, inv: false, ul: false, dec: false });
        rows.push({ cells, text: cells.map((x) => x.ch).join('') });
    }
    while (rows.length < 24) rows.push({ cells: Array.from({ length: 80 }, () => ({ ch: ' ', fg: 7, inv: false, ul: false, dec: false })), text: ' '.repeat(80) });
    return rows;
}

// Map cell kinds.
export const K = {
    BLANK: 0, WALL: 1, FLOOR: 2, CORR: 3, DOORWAY: 4, DOOR: 5, CDOOR: 6, UP: 7, DOWN: 8, FOUNTAIN: 9, ALTAR: 10, WATER: 11,
    TRAP: 12, TREE: 13, BARS: 14, SINK: 15, THRONE: 16, GRAVE: 17, ICE: 18, MON: 19, OBJ: 20, BOULDER: 21, HERO: 22, UNSEEN: 23, WEB: 24, LAVA: 25,
};
const DEC_WALL = new Set([...'xqlkmjnvwut']);

// Classify one map cell (screen row y in the map area). Returns
// {k, ch, fg}; for monsters `ch` is the letter.
export function classify(cell) {
    const { ch, fg, dec } = cell;
    if (dec) {
        if (DEC_WALL.has(ch)) return K.WALL;
        if (ch === '~') return fg === 6 || fg === 14 ? K.ICE : K.FLOOR; // room, doorway, ice (cyan), drawbridge
        if (ch === 'a') return K.DOOR;
        if (ch === '|') return K.BARS;
        if (ch === 'g') return K.TREE;
        if (ch === 'y') return K.UP;
        if (ch === 'z') return K.DOWN;
        if (ch === '{') return K.ALTAR;
        if (ch === '`') return fg === 1 || fg === 9 ? K.LAVA : K.WATER;
        if (ch === 'o' || ch === 's') return K.MON; // beams, explosions: transient
        return K.FLOOR;
    }
    switch (ch) {
    case ' ': return K.BLANK;
    case '|': case '-': return fg === 3 || fg === 11 ? K.DOOR : K.WALL;
    case '.': return fg === 6 || fg === 14 ? K.ICE : K.FLOOR;
    case '#':
        if (fg === 2 || fg === 10) return K.TREE;
        if (fg === 6 || fg === 14) return K.BARS;
        return K.CORR; // also a sink (gray #) in rooms; see refine()
    case '+': return fg === 3 || fg === 11 ? K.CDOOR : K.OBJ; // door or spellbook
    case '<': return K.UP;
    case '>': return K.DOWN;
    case '{': return K.FOUNTAIN;
    case '}': return fg === 1 || fg === 9 ? K.LAVA : K.WATER;
    case '_': return K.ALTAR;
    case '\\': return K.THRONE;
    case '^': return K.TRAP;
    case '"': return K.WEB; // web trap or amulet; see refine()
    case '0': case '`': return K.BOULDER;
    case 'I': return K.UNSEEN;
    case '@': return K.MON;
    default:
        if (/[A-Za-z&;:']/u.test(ch)) return K.MON;
        if (/[)[%?/=!(*$]/u.test(ch)) return K.OBJ;
        if (ch === '~') return K.MON; // long worm tail
        return K.FLOOR;
    }
}

export const PASSABLE = new Set([K.FLOOR, K.CORR, K.DOORWAY, K.DOOR, K.UP, K.DOWN, K.FOUNTAIN, K.ALTAR, K.SINK, K.THRONE, K.GRAVE, K.ICE, K.OBJ, K.TRAP, K.WEB, K.HERO]);

// Status lines: the bottom rows that carry status fields.
export function parseStatus(rows) {
    const st = {};
    let text = '';
    for (let y = 21; y < 24; y++) {
        const t = rows[y].text;
        if (/Dlvl:|HP:|St:\d|\bT:\d/u.test(t)) { text += ` ${t}`; st.firstRow ??= y; }
    }
    st.text = text;
    let m;
    if ((m = text.match(/Dlvl:(\d+)/u))) st.dlvl = Number(m[1]);
    else if (/Home \d|Fort Ludios|Astral|Plane|Sokoban|Mines|Quest|Gehennom/u.test(text)) st.dlvl = null;
    if ((m = text.match(/HP:(-?\d+)\((\d+)\)/u))) { st.hp = Number(m[1]); st.hpmax = Number(m[2]); }
    if ((m = text.match(/Pw:(\d+)\((\d+)\)/u))) { st.pw = Number(m[1]); st.pwmax = Number(m[2]); }
    if ((m = text.match(/AC:(-?\d+)/u))) st.ac = Number(m[1]);
    if ((m = text.match(/(?:Xp|Exp|XL|Lvl):(\d+)(?:\/(\d+))?/u))) { st.xl = Number(m[1]); if (m[2]) st.exp = Number(m[2]); }
    if ((m = text.match(/HD:(\d+)/u))) { st.hd = Number(m[1]); st.poly = true; }
    if ((m = text.match(/\bT:(\d+)/u))) st.t = Number(m[1]);
    if ((m = text.match(/\$:(\d+)/u))) st.gold = Number(m[1]);
    st.hunger = /Fainting|Fainted/u.test(text) ? 'faint' : /\bWeak\b/u.test(text) ? 'weak' : /\bHungry\b/u.test(text) ? 'hungry' : /Satiated/u.test(text) ? 'satiated' : '';
    st.burden = (text.match(/\b(Burdened|Stressed|Strained|Overtaxed|Overloaded)\b/u) || [])[1] || '';
    for (const [k, re] of [['blind', /\bBlind\b/u], ['conf', /\bConf\b/u], ['stun', /\bStun\b/u], ['hallu', /\bHallu\b/u], ['ill', /\bIll\b|FoodPois|TermIll/u],
        ['stone', /\bStone\b/u], ['slime', /\bSlime\b/u], ['strngl', /\bStrngl\b/u], ['lev', /\bLev\b/u], ['fly', /\bFly\b/u], ['held', /\bHeld\b/u], ['trapped', /\bTrapped\b/u],
        ['deaf', /\bDeaf\b/u], ['ride', /\bRide\b/u], ['legs', /\bWounded\b/u]]) st[k] = re.test(text);
    st.ok = st.hp !== undefined;
    return st;
}

export function cellText(rows) { return rows.map((r) => r.text).join('\n'); }
