// The key by which agg.mjs groups failing games: the kind of the first
// mismatch and where it shows (the C function of the first differing RNG
// call, the screen row's text with digits masked, the crash or refusal
// site). reduce.mjs uses the same key as its predicate, so that a reduced
// game stays in its original's group.

// A result row's category: its status, with the failure kind for 'fail'.
export const category = (r) => (r.status === 'fail' ? `fail:${r.failKind}` : r.status);

// A row's text with the hero's name, the recorder's temporary HOME
// (mkdtemp's nh-rec-XXXXXX, new for every recording) and digits masked.
const norm = (s, name) => {
    let t = String(s ?? '');
    if (name) t = t.split(name).join('<name>');
    t = t.replace(/nh-rec-[A-Za-z0-9]{6}/gu, 'nh-rec-*');
    return t.replace(/\d+/gu, '#').replace(/\s+/gu, ' ').trim().slice(0, 72);
};
const fnOf = (caller) => (caller ? caller.replace(/src=([\w.]+):\d+/u, 'src=$1').replace(/\(.*$/u, '') : null);
const fileOf = (caller) => (caller ? (caller.match(/\(([^:()]+):\d+\)/u)?.[1] ?? '') : '');
const siteFn = (site) => (site ? site.replace(/\s*\(.*$/u, '').replace(/^async /u, '') : null);
const siteFile = (site) => (site ? (site.match(/([\w.-]+\.js):\d+/u)?.[1] ?? '') : '');
function tokenAt(row, col) {
    if (!row) return '';
    let a = col; let b = col;
    while (a > 0 && row[a - 1] !== ' ') a--;
    while (b < row.length && row[b] !== ' ') b++;
    return row.slice(a, b);
}
function screenKey(r) {
    const f = r.first; const name = r.character?.name;
    if (f.cellKind === 'js-missing' || f.cellKind === 'c-missing') return `screen ${f.cellKind}`;
    const c = f.cRow ?? ''; const j = f.jsRow ?? '';
    const sameText = c === j;
    if (f.row >= 22) {
        if (sameText) return `status row ${f.row + 1}: ${f.cellKind} at "${norm(tokenAt(c, f.column))}"`;
        return `status row ${f.row + 1}: C "${norm(tokenAt(c, f.column))}" vs JS "${norm(tokenAt(j, f.column))}"`;
    }
    const wordy = (s) => /[A-Za-z]{4,}/u.test(s);
    if (f.row === 0 || wordy(c) || wordy(j)) {
        const where = f.row === 0 ? 'top line' : 'text row';
        if (sameText) return `${where}: ${f.cellKind} in "${norm(c, name)}"`;
        if (!c.trim()) return `${where}: C blank, JS "${norm(j, name)}"`;
        return `${where}: C "${norm(c, name)}"${wordy(j) || !j ? '' : ' (JS map)'}`;
    }
    const cc = c[f.column] ?? ' '; const jc = j[f.column] ?? ' ';
    return `map: ${sameText ? f.cellKind : 'glyph'} C '${cc}' vs JS '${jc}'`;
}
export function groupKey(r) {
    const f = r.first;
    switch (category(r)) {
    case 'fail:rng':
        if (f.cCaller) return `rng: C ${fnOf(f.cCaller)} (${fileOf(f.cCaller)})`;
        return `rng: C has no call; JS ${siteFn(r.jsRngHit?.site) || '?'} (${siteFile(r.jsRngHit?.site)})`;
    case 'fail:screen': return screenKey(r);
    case 'fail:cursor': return `cursor: top "${norm(f && r.first?.cTop, r.character?.name) || ''}"`;
    case 'fail:anim': return f.row != null ? `anim: frame row C "${norm(f.cRow)}"` : 'anim: frame count';
    case 'refusal': return `refusal: ${norm(r.refusal?.message)} @ ${r.refusal?.site?.replace(/:\d+:\d+\)?$/u, '')}`;
    case 'crash': {
        const c = r.crash || {};
        return `crash: ${norm(c.message || r.jsError)} @ ${(c.site || '?').replace(/:\d+:\d+\)?$/u, '')}`;
    }
    case 'cfail': return `C failure: ${norm(r.cError)}`;
    default: return category(r);
    }
}
