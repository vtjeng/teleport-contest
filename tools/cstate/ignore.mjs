// Paths compare.mjs leaves out, each with its reason. A path is the
// generalised path compare-value.mjs reports (array indices and entity ids
// as []). A rule with `when` leaves out only the differences whose C and
// port values (as compare-value.mjs shows them) it accepts. Every rule was
// added after confirming that js/livesnap.js does not read the value, or
// reads it in a form in which the two agree.
export const IGNORE = [
    { pattern: /^context\.tribute\.tributesz$/u,
        reason: 'sizeof(struct tribute_info), C\'s save-format check; the export reads only enabled, bookstock and Deathnotice' },
    { pattern: /^iflags\.parse_config_file_src$/u,
        reason: 'options-file parsing state; not exported' },
    { pattern: /^misc\.(wtreserved|wreserve)$/u,
        reason: 'svw, the window port\'s reserved fields; not exported' },
    { pattern: /^level\.(xmin|xmax|ymin|ymax)$/u,
        reason: 'svx/svy level bounds that mkmaze.c sets while building a maze; not exported (the water level\'s bounds are separate)' },
    { pattern: /^misc\.omoves$/u,
        reason: 'svo.omoves is set only while a level is read back; the export writes the current turn for the current level' },
    { pattern: /^objknow\.objects\[\]\.oc_(buy|sell)_minseen$/u,
        when: (c, js) => c === '-1' && js === String(Number.MAX_SAFE_INTEGER),
        reason: 'the unseen sentinel: C\'s ULONG_MAX (dumped as -1), the port\'s MAX_SAFE_INTEGER; js/livesnap.js priceBounds() writes null for both (min > max)' },
    { pattern: /^((departed|retained|restored)\.)?objects\.lua_ref_cnt$/u,
        reason: 'C\'s count of Lua handles to the object, which its garbage collector keeps; FIELDS 7 derives it from ScriptState and the export does not write it' },
    { pattern: /^((departed|retained|restored)\.)?extras\.regions\[\]\.glyph$/u,
        reason: 'the display glyph of a visible region, which region.c derives from arg (cloud or poison cloud); js/livesnap.js RegionRecord() writes displaySymbol from arg' },
    { pattern: /^((departed|retained|restored)\.)?monsters\.mextra\.mcorpsenm$/u,
        when: (c, js) => c === '-1' && js === 'undefined',
        reason: 'NON_PM; js/livesnap.js reads mextra.mcorpsenm ?? NON_PM' },
    { pattern: /^restored\.(level\.stairs\[\]\.tolev|traps\[\]\.dst)\.dlevel$/u,
        reason: 'C\'s dorecover() and dosave0() hold a level read with getlev() with same-dungeon destinations converted '
            + 'with the hero\'s level, not the level\'s own (restore.c:1206), and convert them back when they write it; '
            + 'the in-memory value at the dump point is not the level\'s' },
    { pattern: /^context\.engraving\.stylus$/u,
        when: (c, js) => c === '"obj:dangling"' && js === 'null',
        reason: 'restgamestate() reads the stylus back as an address no restored object has, which the port keeps as null; '
            + 'js/livesnap.js writes a stylus outside the record as null either way' },
    { pattern: /^restored\.engr\[\]\.engr_txt\[\]$/u,
        when: (c, js) => {
            try { const [cv, jv] = [JSON.parse(c), JSON.parse(js)]; return jv.trimStart() === cv && jv !== cv; } catch { return false; }
        },
        reason: 'the dump follows getlev()\'s rest_engravings(), which skips leading spaces (engrave.c:1632-1635), and precedes '
            + 'restlevelfile()\'s save_engravings(), which moves each text back to the start of its buffer, spaces included; '
            + 'js/livesnap.js EngravingRecord() writes a departed level\'s text with those spaces' },
    { pattern: /^restored\.level\.doorindex$/u,
        reason: 'C\'s getlev() sets gd.doorindex from the last room (restore.c:1185-1193) while a save or restore rewrites '
            + 'the level; the level file holds none, and js/livesnap.js writes a departed level\'s doors from the same rule' },
];

export function ignored(path, c, js) {
    return IGNORE.some((r) => r.pattern.test(path) && (!r.when || r.when(c, js)));
}
