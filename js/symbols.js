// symbols.js -- Primary display-symbol initialization and selection.
// C refs: drawing.c:defsyms; symbols.c:init_symbols(), assign_graphics(),
// switch_symbols();
// options.c:sym_val(); dat/symbols.

import {
    H_DEC,
    H_IBM,
    H_MAC,
    H_UTF8,
    H_UNK,
    Is_rogue_level,
    PICK_ONE,
    PRIMARYSET,
    ROGUESET,
    TRAPNUM,
    SYM_BOULDER,
} from './const.js';
import { game } from './gstate.js';
import { reset_glyphmap } from './display_glyphmap.js';
import { g_putch_graphics, nomux_g_putch_byte } from './termcap.js';
import { isDefaultSymsetName } from './files.js';
import {
    apply_customizations,
    fill_glyphid_cache, free_glyphid_cache, glyphid_cache_status,
    clear_all_glyphmap_colors,
    clear_all_glyphmap_unicode,
    numeric_glyph_customization,
    glyphrep_to_custom_map_entries,
    purge_custom_entries,
} from './glyphs.js';
import { sourceGlyphNumber, sourceSymbolNamesByIndex } from './glyph_ids.js';
import { textBytes, lcase } from './hacklib.js';
import { escapes } from './options_escapes.js';
import {
    DEFAULT_PRIMARY_SYMBOLS,
    DEFAULT_ROGUE_SYMBOLS,
    SYMBOL_INDEX_BY_NAME,
    SYMBOL_SET_DEFINITIONS,
    SYM_MAX,
    SYM_OFF_M,
    SYM_OFF_O,
    SYM_OFF_P,
    SYM_OFF_W,
    SYM_OFF_X,
} from './symbol_data.js';

export {
    SYM_MAX,
    SYM_OFF_M,
    SYM_OFF_O,
    SYM_OFF_P,
    SYM_OFF_W,
    SYM_OFF_X,
};

export const MAXPCHARS = SYM_OFF_O - SYM_OFF_P;
export const MAXOCLASSES = SYM_OFF_M - SYM_OFF_O;
export const MAXMCLASSES = SYM_OFF_W - SYM_OFF_M;
export const MAXOTHER = SYM_MAX - SYM_OFF_X;

function requiredSourceSymbol(name) {
    const index = SYMBOL_INDEX_BY_NAME[name];
    if (!Number.isInteger(index))
        throw new Error(`generated symbol data is missing ${name}`);
    return index;
}

// Keep every public defsym index tied to the generated defsym.h table.  These
// are cmap-relative today because SYM_OFF_P is zero, but retaining the offset
// makes that ownership explicit and catches a generator/layout change.
function requiredCmapSymbol(name) {
    const index = requiredSourceSymbol(name) - SYM_OFF_P;
    if (index < 0 || index >= MAXPCHARS)
        throw new Error(`${name} is outside the primary cmap range`);
    return index;
}

export const S_stone = requiredCmapSymbol('s_stone');
export const S_vwall = requiredCmapSymbol('s_vwall');
export const S_hwall = requiredCmapSymbol('s_hwall');
export const S_tlcorn = requiredCmapSymbol('s_tlcorn');
export const S_trcorn = requiredCmapSymbol('s_trcorn');
export const S_blcorn = requiredCmapSymbol('s_blcorn');
export const S_brcorn = requiredCmapSymbol('s_brcorn');
export const S_crwall = requiredCmapSymbol('s_crwall');
export const S_tuwall = requiredCmapSymbol('s_tuwall');
export const S_tdwall = requiredCmapSymbol('s_tdwall');
export const S_tlwall = requiredCmapSymbol('s_tlwall');
export const S_trwall = requiredCmapSymbol('s_trwall');
export const S_ndoor = requiredCmapSymbol('s_ndoor');
export const S_vodoor = requiredCmapSymbol('s_vodoor');
export const S_hodoor = requiredCmapSymbol('s_hodoor');
export const S_vcdoor = requiredCmapSymbol('s_vcdoor');
export const S_hcdoor = requiredCmapSymbol('s_hcdoor');
export const S_bars = requiredCmapSymbol('s_bars');
export const S_tree = requiredCmapSymbol('s_tree');
export const S_room = requiredCmapSymbol('s_room');
export const S_darkroom = requiredCmapSymbol('s_darkroom');
export const S_engroom = requiredCmapSymbol('s_engroom');
export const S_corr = requiredCmapSymbol('s_corr');
export const S_litcorr = requiredCmapSymbol('s_litcorr');
export const S_engrcorr = requiredCmapSymbol('s_engrcorr');
export const S_upstair = requiredCmapSymbol('s_upstair');
export const S_dnstair = requiredCmapSymbol('s_dnstair');
export const S_upladder = requiredCmapSymbol('s_upladder');
export const S_dnladder = requiredCmapSymbol('s_dnladder');
export const S_brupstair = requiredCmapSymbol('s_brupstair');
export const S_brdnstair = requiredCmapSymbol('s_brdnstair');
export const S_brupladder = requiredCmapSymbol('s_brupladder');
export const S_brdnladder = requiredCmapSymbol('s_brdnladder');
export const S_altar = requiredCmapSymbol('s_altar');
export const S_grave = requiredCmapSymbol('s_grave');
export const S_throne = requiredCmapSymbol('s_throne');
export const S_sink = requiredCmapSymbol('s_sink');
export const S_fountain = requiredCmapSymbol('s_fountain');
export const S_pool = requiredCmapSymbol('s_pool');
export const S_ice = requiredCmapSymbol('s_ice');
export const S_lava = requiredCmapSymbol('s_lava');
export const S_lavawall = requiredCmapSymbol('s_lavawall');
export const S_vodbridge = requiredCmapSymbol('s_vodbridge');
export const S_hodbridge = requiredCmapSymbol('s_hodbridge');
export const S_vcdbridge = requiredCmapSymbol('s_vcdbridge');
export const S_hcdbridge = requiredCmapSymbol('s_hcdbridge');
export const S_air = requiredCmapSymbol('s_air');
export const S_cloud = requiredCmapSymbol('s_cloud');
export const S_water = requiredCmapSymbol('s_water');
export const S_poisoncloud = requiredCmapSymbol('s_poisoncloud');
export const S_arrow_trap = requiredCmapSymbol('s_arrow_trap');
// The last trap display.c cmap_to_roguecolor() colors magenta.
export const S_polymorph_trap = requiredCmapSymbol('s_polymorph_trap');
// The two ends of defsym.h's zap/effect run. display.h's enum glyph_offsets
// spaces GLYPH_SWALLOW_OFF by ((S_goodpos - S_digbeam) + 1), so both indices
// are inputs to js/glyph_offsets.js.
export const S_digbeam = requiredCmapSymbol('s_digbeam');
export const S_flashbeam = requiredCmapSymbol('s_flashbeam');
export const S_goodpos = requiredCmapSymbol('s_goodpos');
export const S_sw_tl = requiredCmapSymbol('s_sw_tl');
export const S_sw_tc = requiredCmapSymbol('s_sw_tc');
export const S_sw_tr = requiredCmapSymbol('s_sw_tr');
export const S_sw_ml = requiredCmapSymbol('s_sw_ml');
export const S_sw_mr = requiredCmapSymbol('s_sw_mr');
export const S_sw_bl = requiredCmapSymbol('s_sw_bl');
export const S_sw_bc = requiredCmapSymbol('s_sw_bc');
export const S_sw_br = requiredCmapSymbol('s_sw_br');
export const S_expl_tl = requiredCmapSymbol('s_expl_tl');
export const S_expl_tc = requiredCmapSymbol('s_expl_tc');
export const S_expl_tr = requiredCmapSymbol('s_expl_tr');
export const S_expl_ml = requiredCmapSymbol('s_expl_ml');
export const S_expl_mc = requiredCmapSymbol('s_expl_mc');
export const S_expl_mr = requiredCmapSymbol('s_expl_mr');
export const S_expl_bl = requiredCmapSymbol('s_expl_bl');
export const S_expl_bc = requiredCmapSymbol('s_expl_bc');
export const S_expl_br = requiredCmapSymbol('s_expl_br');
// The base of the four beam directions a zap glyph carries, which
// glyphs.c glyph_to_cmap() (1003-1004) adds its remainder to.
export const S_vbeam = requiredCmapSymbol('s_vbeam');
export const S_rslant = requiredCmapSymbol('s_rslant');

// C ref: rm.h trap_to_defsym()/defsym_to_trap().
export function trap_to_defsym(ttyp) {
    if (!Number.isInteger(ttyp) || ttyp <= 0 || ttyp >= TRAPNUM)
        throw new RangeError(`trap type ${ttyp} is outside the source range`);
    return S_arrow_trap + ttyp - 1;
}

export function defsym_to_trap(defsym) {
    const ttyp = defsym - S_arrow_trap + 1;
    if (!Number.isInteger(defsym) || ttyp <= 0 || ttyp >= TRAPNUM)
        throw new RangeError(`defsym ${defsym} is not a trap symbol`);
    return ttyp;
}

// C ref: symbols.c known_handling[]; options and wizard diagnostics share it.
export const known_handling = Object.freeze([
    'UNKNOWN', 'IBM', 'DEC', 'CURS', 'MAC', 'UTF8',
]);

const HANDLING_BY_NAME = Object.freeze({
    UNKNOWN: H_UNK,
    IBM: H_IBM,
    DEC: H_DEC,
    MAC: H_MAC,
    UTF8: H_UTF8,
});

// IBMgraphics writes OEM bytes to a real tty. The deterministic recorder's
// shadow buffer stores their low seven bits (patch 006), while the browser
// needs the corresponding CP437 glyph.
const CP437_HIGH = Object.freeze(Array.from(
    'ÇüéâäàåçêëèïîìÄÅ'
    + 'ÉæÆôöòûùÿÖÜ¢£¥₧ƒ'
    + 'áíóúñÑªº¿⌐¬½¼¡«»'
    + '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐'
    + '└┴┬├─┼╞╟╚╔╩╦╠═╬╧'
    + '╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀'
    + 'αßΓπΣσµτΦΘΩδ∞φε∩'
    + '≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ',
));

function graphicsState(state) {
    state.gp ??= {};
    state.gr ??= {};
    state.go ??= {};
    state.gc ??= {};
    state.gs ??= {};
    state.gs.symset ??= [];
    state.gs.symset[PRIMARYSET] ??= {};
    state.gs.symset[ROGUESET] ??= {};
}

function slotArrays(set, state) {
    if (set === ROGUESET) {
        return {
            base: state.gr.rogue_syms,
            baseUtf8: state.gr.rogue_utf8_syms,
            overrides: state.go.ov_rogue_syms,
            overrideUtf8: state.go.ov_rogue_utf8_syms,
        };
    }
    return {
        base: state.gp.primary_syms,
        baseUtf8: state.gp.primary_utf8_syms,
        overrides: state.go.ov_primary_syms,
        overrideUtf8: state.go.ov_primary_utf8_syms,
    };
}

function purgeSlotCustomizations(set, oldHandling, state) {
    purge_custom_entries(set, state);
    clear_all_glyphmap_colors(state);
    const otherSet = set === PRIMARYSET ? ROGUESET : PRIMARYSET;
    if (oldHandling === H_UTF8
        && state.gs.symset[otherSet]?.handling !== H_UTF8) {
        clear_all_glyphmap_unicode(state);
    }
}

function resetSymbolSlot(set, state) {
    const rogue = set === ROGUESET;
    const previous = state.gs.symset[set];
    if (previous && Object.hasOwn(previous, 'handling')) {
        purgeSlotCustomizations(set, previous.handling, state);
    }
    // init_primary_symbols() and init_rogue_symbols() fill the P, O, M and
    // W slots with defaults, but each "other" slot with get_othersym(), which
    // reads the override and then the slot's current value before falling
    // back to a default. A symbol a previous set or override gave S_boulder,
    // S_invisible and the rest therefore survives the reset, and a new set
    // that does not name it keeps it: Blank's blank boulder stays blank after
    // Enhanced2 is chosen.
    const { base: previousBase, overrides } = slotArrays(set, state);
    const symbols = [...(rogue ? DEFAULT_ROGUE_SYMBOLS : DEFAULT_PRIMARY_SYMBOLS)];
    for (let index = SYM_OFF_X; index < SYM_MAX; ++index) {
        symbols[index] = overrides?.[index] || previousBase?.[index]
            || symbols[index];
    }
    if (rogue) {
        state.gr.rogue_syms = symbols;
        state.gr.rogue_utf8_syms = Array(SYM_MAX).fill(null);
    } else {
        state.gp.primary_syms = symbols;
        state.gp.primary_utf8_syms = Array(SYM_MAX).fill(null);
    }
    state.gs.symset[set] = {
        name: null,
        explicitly: false,
        desc: null,
        handling: H_UNK,
        // init_rogue_symbols() makes this table colorless after clearing the
        // symset metadata. Named Rogue sets start through that same path.
        nocolor: rogue ? 1 : 0,
        primary: 0,
        rogue: 0,
        glyphs: Object.freeze({}),
    };
}

// C ref: symbols.c clear_symsetentry().  In particular, this does not restore
// primary_syms[] or showsyms[]: a failed selection after a successful one
// clears the selected name and handling while leaving the earlier byte table
// displayed.  init_primary_symbols() is the separate operation that resets it.
export function clear_symsetentry(set, nameToo, state = game) {
    graphicsState(state);
    const entry = state.gs.symset[set];
    const oldHandling = entry.handling;
    entry.desc = null;
    entry.handling = H_UNK;
    entry.nocolor = 0;
    entry.primary = 0;
    entry.rogue = 0;
    entry.glyphs = Object.freeze({});
    if (nameToo) entry.name = null;
    purgeSlotCustomizations(set, oldHandling, state);
}

function symbolSetDefinition(name) {
    const folded = lcase(String(name));
    return SYMBOL_SET_DEFINITIONS.find((definition) => (
        lcase(definition.name) === folded
    ));
}

// Configuration-time selection of one symbol set. The read itself is
// readSymbolSetFile() below; the customization pass that follows it here is
// what symbols.c load_symset() runs after read_sym_file() succeeds.
function loadSymbolSet(name, set, state) {
    if (readSymbolSetFile(name, set, state))
        apply_customizations(state.gc.currentgraphics, state);
}

// C ref: files.c read_sym_file() for the named set, preceded by the
// clear_symsetentry() and init_*_symbols() that every caller runs first.
// Returns true when a named set's Start record was read. It applies no
// customizations: symbols.c do_symset() calls read_sym_file() directly and
// applies only its own set's customizations afterward, so a menu choice for
// the rogue set leaves the primary set's colors cleared.
// C ref: symbols.c proc_symset_line(), the symbol-set file read, from embedded
// data.
function readSymbolSetFile(name, set, state) {
    if (set === ROGUESET && isDefaultSymsetName(name)) {
        const arrays = slotArrays(set, state);
        // optfn_roguesymset() asks read_sym_file() for "default"; no Start
        // record matches, so clear_symsetentry() clears metadata and UTF-8
        // customizations without re-running init_rogue_symbols(). Preserve
        // the previously loaded byte table, including this source quirk.
        clear_symsetentry(set, true, state);
        arrays.baseUtf8.fill(null);
        arrays.overrideUtf8.fill(null);
        state.gs.symset[set].explicitly = true;
        return false;
    }

    resetSymbolSlot(set, state);
    // clear_symsetentry() purges UTF-8 glyph customizations associated with
    // the previous set. Byte overrides live in separate ov_* arrays.
    slotArrays(set, state).overrideUtf8.fill(null);
    if (isDefaultSymsetName(name)) {
        state.gs.symset[set].explicitly = true;
        return false;
    }

    // symbols.c do_symset1072 fills before read_sym_file.
    if (!glyphid_cache_status(state)) fill_glyphid_cache(state);
    const definition = symbolSetDefinition(name);
    if (!definition) {
        // do_symset frees the cache even when read_sym_file fails.
        if (glyphid_cache_status(state)) free_glyphid_cache(state);
        throw new Error(`unknown symbol set '${name}'`);
    }
    const arrays = slotArrays(set, state);
    for (const [index, byte] of Object.entries(definition.bytes)) {
        arrays.base[Number(index)] = byte;
    }
    // symbols.c parse_sym_line() sends every S_* line of a UTF8-handling set
    // through glyphrep_to_custom_map_entries(), never to showsyms[], so each
    // becomes a glyph customization below, once the set has its name. The
    // glyphs it reaches are parse_id()'s: every glyph of a map symbol or a
    // monster class, but for an object class only the glyphs of object
    // index class - 1 (find_oc compares the entry's loadsyms[] offset with
    // glyph_to_obj()), so S_amulet marks the generic ring.
    const utf8Lines = [];
    for (const [index, symbol] of Object.entries(definition.utf8)) {
        if (definition.handling === 'UTF8')
            utf8Lines.push([Number(index), symbol]);
        else
            arrays.baseUtf8[Number(index)] = symbol;
    }
    const entry = state.gs.symset[set];
    entry.explicitly = true;
    entry.name = String(name);
    entry.handling = HANDLING_BY_NAME[definition.handling] ?? H_UNK;
    // parse_sym_line() records Restrictions metadata for a selected set, but
    // read_sym_file() does not consult it. The interactive picker is the only
    // source path that filters by primary/rogue compatibility.
    entry.primary = definition.restrictions.includes('primary') ? 1 : 0;
    entry.rogue = definition.restrictions.includes('rogue') ? 1 : 0;
    // Concrete G_* customizations come only from the selected symbols file.
    // symbols.c:parsesymbols() validates and saves standalone G_* entries but
    // deliberately does not pass them to glyphrep_to_custom_map_entries().
    entry.glyphs = { ...definition.glyphs };
    if (definition.color !== null) entry.nocolor = definition.color ? 0 : 1;
    for (const [slot, symbol] of utf8Lines) {
        const name = sourceSymbolNamesByIndex()[slot];
        const codepoint = symbol.codePointAt(0).toString(16);
        glyphrep_to_custom_map_entries(`S_${name}:U+${codepoint}`, state);
    }
    for (const [glyphName, value] of Object.entries(definition.glyphs)) {
        glyphrep_to_custom_map_entries(`${glyphName}:${value}`, state);
    }
    if (glyphid_cache_status(state)) free_glyphid_cache(state);
    return true;
}

// The glyph customizations a named set's own symbols file gives slot `set`
// (files.c read_sym_file()), read into a scratch state. FIELDS 14 writes a
// CustomGlyphOverride only where a game's differ from them.
export function symset_file_customizations(name, set) {
    const scratch = {};
    init_symbols(scratch);
    scratch.gs.symset_which_set = set;
    readSymbolSetFile(name, set, scratch);
    return scratch.gs.sym_customizations?.[set];
}

// C refs: symbols.c:do_symset() and files.c:read_sym_file()'s list-building
// path. The generated data keeps each list row beside its symbol data.
const INTERACTIVE_SYMSET_HANDLINGS = Object.freeze(new Set([
    'UNKNOWN', 'IBM', 'DEC', 'UTF8',
]));

function interactiveSymbolSets(rogueFlag) {
    return SYMBOL_SET_DEFINITIONS
        .map((definition, index) => ({ ...definition, index }))
        .filter(({ restrictions, handling }) => (
            !(rogueFlag
                ? restrictions.includes('primary')
                : restrictions.includes('rogue'))
            && INTERACTIVE_SYMSET_HANDLINGS.has(handling)
        ));
}

// Pure projection of symbols.c:do_symset()'s source-ordered PICK_ONE list.
export function symsetMenuItems(rogueFlag, state = game) {
    const definitions = interactiveSymbolSets(rogueFlag);
    const currentName = state.gs?.symset?.[
        rogueFlag ? ROGUESET : PRIMARYSET
    ]?.name;
    let defaultIndex = currentName ? 0 : 1;
    const biggest = Math.max(
        'Default Symbols'.length,
        ...definitions.map(({ name }) => name.length),
    );
    const items = [{
        value: 1,
        text: 'Default Symbols',
        selected: !currentName,
    }];
    for (const definition of definitions) {
        const value = definition.index + 2;
        if (currentName
            && lcase(definition.name) === lcase(currentName)) {
            defaultIndex = value;
        }
        items.push({
            value,
            // C formats `%-Nname description`; retain the separator and
            // trailing padding for rows whose Description is missing.
            text: `${state.iflags?.menu_tab_sep ? `${definition.name}\t`
                : `${definition.name.padEnd(biggest + 2)} `}${definition.description ?? ''}`,
            selected: Boolean(currentName)
                && lcase(definition.name) === lcase(currentName),
        });
    }
    return { items, defaultIndex, count: definitions.length };
}

// C select_menu(PICK_ONE) can return both a preselected row and a newly
// selected row. do_symset() prefers the second only when the first is current.
export function selectedSymsetMenuValue(selection, defaultIndex) {
    if (selection === null || selection === undefined) return null;
    const values = (Array.isArray(selection) ? selection : [selection])
        .map((entry) => typeof entry === 'object' ? entry?.value : entry)
        .filter((value) => Number.isInteger(value));
    if (values.length > 0) {
        return values.length > 1 && values[0] === defaultIndex
            ? values[1] : values[0];
    }
    return defaultIndex > 0 ? defaultIndex : null;
}

// C ref: symbols.c:do_symset(). The JavaScript picker uses the generated
// symbols-file projection instead of mutating global symset_list while parsing.
// `selectMenu` defaults to the tty select_menu() with the menu-heading style.
export async function do_symset(
    rogueFlag,
    state = game,
    { selectMenu, message, preferenceUpdate } = {},
) {
    graphicsState(state);
    const whichSet = rogueFlag ? ROGUESET : PRIMARYSET;
    state.gs.symset_list = null;
    state.gs.symset_which_set = whichSet;
    const { items, defaultIndex, count } = symsetMenuItems(rogueFlag, state);
    if (!count) {
        await message?.(
            `There are no appropriate ${rogueFlag ? 'rogue level ' : 'primary '}`
                + 'symbol sets available.',
        );
        return true;
    }

    const title = `Select ${rogueFlag ? 'rogue level ' : ''}symbol set:`;
    if (!selectMenu) {
        // windows.js and tty_menu.js import display.js, which imports this
        // module; a static import would read display.js's bindings before
        // they are initialized when this module loads first.
        const [{ select_menu }, { menuTitleStyle }] = await Promise.all([
            import('./windows.js'),
            import('./tty_menu.js'),
        ]);
        selectMenu = (spec) => select_menu(state, {
            ...spec,
            ...menuTitleStyle(state),
        });
    }
    const selection = await selectMenu({
        items,
        how: PICK_ONE,
        title,
        cancelValue: null,
        returnSelections: true,
    });
    const selectedValue = selectedSymsetMenuValue(selection, defaultIndex);
    if (selectedValue === null) return true;

    const chosenIndex = selectedValue - 2;
    let readyToSwitch = false;
    if (chosenIndex > -1) {
        const definition = SYMBOL_SET_DEFINITIONS[chosenIndex];
        if (definition) {
            readSymbolSetFile(definition.name, whichSet, state);
            readyToSwitch = true;
        }
    } else if (chosenIndex === -1) {
        resetSymbolSlot(whichSet, state);
    } else {
        return true;
    }

    if (readyToSwitch) switch_symbols(state, true);
    if (Is_rogue_level(state.u?.uz, state)) {
        if (rogueFlag) assign_graphics(ROGUESET, state);
    } else if (!rogueFlag) {
        assign_graphics(PRIMARYSET, state);
    }
    apply_customizations(whichSet, state, { symbols: true, colors: true });
    await preferenceUpdate?.('symset');
    return true;
}

// C ref: symbols.c load_symset(), for js/livesnap_import.js: the symbol
// set a game chose in play (FIELDS 14 primarySymbolSet, rogueSymbolSet),
// selected by name as do_symset()'s menu choice is, through its tail above;
// a null name is that menu's "Default Symbols" row.
export function load_symset(name, set, state = game) {
    graphicsState(state);
    state.gs.symset_which_set = set;
    if (name === null) resetSymbolSlot(set, state);
    else if (readSymbolSetFile(name, set, state)) switch_symbols(state, true);
    if (glyphid_cache_status(state)) free_glyphid_cache(state);
    if (Is_rogue_level(state.u?.uz, state) ? set === ROGUESET : set === PRIMARYSET) assign_graphics(set, state);
    apply_customizations(set, state, { symbols: true, colors: true });
}

// C ref: symbols.c:init_symbols(), init_primary_symbols(),
// init_rogue_symbols(), and the two override initializers.
// C refs: symbols.c init_showsyms(), init_ov_rogue_symbols(),
// init_ov_primary_symbols(), the symbol tables.
export function init_symbols(state = game) {
    graphicsState(state);
    state.go.ov_primary_syms = Array(SYM_MAX).fill(0);
    state.go.ov_primary_utf8_syms = Array(SYM_MAX).fill(null);
    state.go.ov_rogue_syms = Array(SYM_MAX).fill(0);
    state.go.ov_rogue_utf8_syms = Array(SYM_MAX).fill(null);
    // C's tables are zero-filled statics when initoptions() first runs, so
    // get_othersym() finds no earlier symbol to keep.
    state.gp.primary_syms = null;
    state.gr.rogue_syms = null;
    resetSymbolSlot(PRIMARYSET, state);
    resetSymbolSlot(ROGUESET, state);
    state.gc.currentgraphics = PRIMARYSET;
    state.gs.showsyms = [...state.gp.primary_syms];
    state.gs.showutf8 = [...state.gp.primary_utf8_syms];
}

function isCWhitespace(byte) {
    return byte === 0x09 || byte === 0x0A || byte === 0x0B
        || byte === 0x0C || byte === 0x0D || byte === 0x20;
}

// C ref: options.c:sym_val(). Configuration arrives at C as UTF-8 bytes;
// parsing code units would choose the wrong byte for every non-ASCII value.
export function sym_val(value) {
    let bytes = textBytes(String(value ?? ''));
    if (bytes.length <= 1) {
        return !bytes.length || isCWhitespace(bytes[0]) ? 0 : bytes[0];
    }
    if (bytes[0] === 0x27) {
        if (bytes.length === 3 && bytes[2] === 0x27) return bytes[1];
        if (bytes.length === 4 && bytes[1] === 0x5C
            && bytes[3] === 0x27
            && [0x27, 0x22, 0x5C].includes(bytes[2])) {
            return bytes[2];
        }
        const closingQuote = bytes.lastIndexOf(0x27);
        if (closingQuote <= 0) return 0;
        bytes = bytes.slice(1, closingQuote);
    }
    return escapes(bytes)[0] ?? 0;
}

function symbolIndex(name) {
    return SYMBOL_INDEX_BY_NAME[name];
}

// C refs: symbols.c update_ov_primary_symset(), update_ov_rogue_symset(), the
// symbol tables.
function applySymbolAssignments(operation, state) {
    const set = operation.set === 'rogue' ? ROGUESET : PRIMARYSET;
    const arrays = slotArrays(set, state);
    const utf8Handling = state.gs.symset[set].handling === H_UTF8;
    for (const assignment of operation.assignments) {
        if (assignment.kind === 'glyph') {
            // C ref: symbols.c parsesymbols().  match_glyph() validates this
            // name and savedsym_add() retains it for config serialization,
            // but the mutation block is guarded by symp and G_* has none.
            continue;
        }
        const index = symbolIndex(assignment.name);
        if (index === undefined) continue;
        const explicitUnicode = /^[Uu]\+/u.test(assignment.rawValue);
        if (utf8Handling || explicitUnicode) {
            // parsesymbols() chooses this path from the requested slot, then
            // glyphrep_to_custom_map_entries() records against the last slot
            // read_sym_file() selected. Preserve the original S_* spelling:
            // match_sym() accepts aliases and prefixes that parse_id() does
            // not, and the ignored glyphrep result is part of that behavior.
            glyphrep_to_custom_map_entries(
                `${assignment.glyphrepName}:${assignment.rawValue}`,
                state,
            );
            continue;
        }
        arrays.overrides[index] = sym_val(assignment.rawValue);
    }
}

function applyBoulderOverride(operation, state) {
    const index = SYM_OFF_X + SYM_BOULDER;
    state.go.ov_primary_syms[index] = operation.byte;
    state.go.ov_rogue_syms[index] = operation.byte;
}

function applyLegacyBoulderOverride(operation, state) {
    state.go.ov_primary_syms[SYM_OFF_X + SYM_BOULDER] = operation.byte;
}

function selectSymbolSet(operation, state) {
    const set = operation.set === 'rogue' ? ROGUESET : PRIMARYSET;
    if (operation.legacyIBM) {
        let failed = false;
        if (state.gs.symset[PRIMARYSET].name) failed = true;
        else {
            state.gs.symset_which_set = PRIMARYSET;
            loadSymbolSet('IBMgraphics', PRIMARYSET, state);
        }
        if (state.gs.symset[ROGUESET].name) failed = true;
        else {
            state.gs.symset_which_set = ROGUESET;
            loadSymbolSet('RogueIBM', ROGUESET, state);
        }
        if (!failed) switch_symbols(state, true);
        return;
    }
    if (operation.legacyIfUnset && state.gs.symset[set].name) return;
    // files.c read_sym_file() records this before opening the file. A later
    // OPTIONS=glyph line therefore belongs to the last selected slot, even
    // when that slot is not the currently displayed primary set.
    state.gs.symset_which_set = set;
    loadSymbolSet(operation.name, set, state);
    if (set === PRIMARYSET) {
        switch_symbols(state, !isDefaultSymsetName(operation.name));
    }
}

function fallbackOperations(options) {
    const operations = [];
    if (options.symset) {
        operations.push({
            kind: 'select', set: 'primary', name: options.symset,
        });
    } else if (options.flags?.decgraphics) {
        operations.push({
            kind: 'select', set: 'primary', name: 'DECgraphics',
            legacyIfUnset: true,
        });
    } else if (options.flags?.ibmgraphics) {
        operations.push({
            kind: 'select', set: 'primary', name: 'IBMgraphics',
            legacyIfUnset: true, legacyIBM: true,
        });
    }
    if (options.roguesymset) {
        operations.push({
            kind: 'select', set: 'rogue', name: options.roguesymset,
        });
    }
    const primary = Object.entries(options.flags ?? {})
        .filter(([name]) => symbolIndex(name) !== undefined)
        .map(([name, rawValue]) => ({ name, rawValue }));
    if (primary.length) {
        operations.push({ kind: 'override', set: 'primary', assignments: primary });
    }
    const rogue = Object.entries(options.rogueSymbols ?? {})
        .filter(([name]) => symbolIndex(name) !== undefined)
        .map(([name, rawValue]) => ({ name, rawValue }));
    if (rogue.length) {
        operations.push({ kind: 'override', set: 'rogue', assignments: rogue });
    }
    return operations;
}

// Fill gs.showsyms (and its UTF-8 shadow) from one slot's tables, each entry
// the override when one is set, else the set's own symbol.
function showSlotSymbols(set, state, useOverrides = true) {
    const arrays = slotArrays(set, state);
    state.gs.showsyms = arrays.base.map((symbol, index) => (
        useOverrides && arrays.overrides[index]
            ? arrays.overrides[index] : symbol
    ));
    state.gs.showutf8 = arrays.baseUtf8.map((symbol, index) => {
        if (!useOverrides) return symbol;
        // UTF-8 glyph customizations are independent of the byte override
        // table. A byte override retained from a previous non-UTF8 set does
        // not suppress the selected UTF-8 set's glyph mapping.
        return arrays.overrideUtf8[index] ?? symbol;
    });
}

// C ref: symbols.c:switch_symbols(). Both arms read the primary tables
// whatever gc.currentgraphics says: on the Rogue level, a primary symset
// chosen through #optionsfull's do_symset(FALSE), or a SYMBOLS or
// ROGUESYMBOLS line, puts the primary symbols on the map until the next
// assign_graphics(). A false useOverrides value is distinct from clearing
// overrides: symset:default can hide and a later assignment can reveal the
// same stored customization.
export function switch_symbols(state = game, useOverrides = true) {
    graphicsState(state);
    showSlotSymbols(PRIMARYSET, state, useOverrides);
}

// C ref: symbols.c assign_graphics().  A level change selects the primary or
// Rogue symbol table, then rebuilds the active display symbols and, at 249,
// the glyph map (reset_glyphmap(gm_symchange)).
export function assign_graphics(whichSet, state = game) {
    graphicsState(state);
    state.gc.currentgraphics = whichSet === ROGUESET
        ? ROGUESET : PRIMARYSET;
    showSlotSymbols(state.gc.currentgraphics, state);
    reset_glyphmap(state);
}

export function initialize_symbols_from_options(options, state = game) {
    init_symbols(state);
    replay_symbol_operations(options, state);
}

// Replay the ordered effects of one configuration parse into initialized
// symbols.c state.  initialize_symbols_from_options() is the production owner;
// this narrower seam lets lifecycle tests exercise consecutive set changes
// without rebuilding the state that clear_symsetentry() must purge.
export function replay_symbol_operations(options, state = game) {
    const operations = Array.isArray(options.symbolOperations)
        ? options.symbolOperations : fallbackOperations(options);
    for (const operation of operations) {
        switch (operation.kind) {
        case 'select':
            selectSymbolSet(operation, state);
            break;
        case 'clear': {
            const set = operation.set === 'rogue' ? ROGUESET : PRIMARYSET;
            clear_symsetentry(set, operation.nameToo, state);
            // files.c read_sym_file() restores explicitly to false before it
            // reports a failed named selection; clear_symsetentry() itself
            // deliberately leaves the field alone.
            state.gs.symset[set].explicitly = false;
            break;
        }
        case 'override':
            applySymbolAssignments(operation, state);
            // Both SYMBOLS and ROGUESYMBOLS call switch_symbols(TRUE) when
            // parsesymbols() succeeds.
            if (operation.switchSymbols !== false) switch_symbols(state, true);
            // options.c parseoptions() (663-666): an S_ assignment in an
            // OPTIONS line also runs botl.c check_gold_symbol(), against
            // the symbols the lines before it have left displayed.
            if (operation.switchSymbols !== false)
                operation.afterSwitch?.(state);
            break;
        case 'glyph-customization': {
            const set = operation.set === 'rogue' ? ROGUESET : PRIMARYSET;
            state.gs.symset_which_set = set;
            glyphrep_to_custom_map_entries(operation.raw, state);
            break;
        }
        case 'boulder':
            // options.c optfn_boulder() defers the active showsyms write
            // during initial parsing, but owns both override tables now.
            applyBoulderOverride(operation, state);
            break;
        case 'legacy-boulder':
            // cfgfiles.c cnf_line_BOULDER() predates the compound option and
            // changes only the primary override table.
            applyLegacyBoulderOverride(operation, state);
            break;
        default:
            throw new Error(
                `unknown symbol operation '${String(operation.kind)}'`,
            );
        }
    }
}

// C ref: symbols.c get_othersym().  DEFAULT_* already contains the four
// fallback symbols that the source switch supplies when an override and the
// selected set both have zero; the other two miscellaneous slots remain zero.
export function get_othersym(index, set = PRIMARYSET, state = game) {
    if (!Number.isInteger(index) || index < 0 || index >= MAXOTHER)
        throw new RangeError(`other symbol ${index} is outside MAXOTHER`);
    const absolute = SYM_OFF_X + index;
    const arrays = slotArrays(set === ROGUESET ? ROGUESET : PRIMARYSET, state);
    return arrays.overrides[absolute]
        || arrays.base[absolute]
        || DEFAULT_PRIMARY_SYMBOLS[absolute]
        || 0;
}

// This is the symbol-owned portion of options.c initoptions_finish().  It
// runs after every symset and S_* operation, so the final primary override is
// the byte the first ordinary or tutorial map displays.
export function finish_boulder_symbol(state = game) {
    const symbol = get_othersym(SYM_BOULDER, PRIMARYSET, state);
    if (symbol) state.gs.showsyms[SYM_OFF_X + SYM_BOULDER] = symbol;
}

function rawSymbol(index, state) {
    return state.gs?.showsyms?.[index]
        ?? state.gp?.primary_syms?.[index]
        ?? DEFAULT_PRIMARY_SYMBOLS[index]
        ?? '?'.charCodeAt(0);
}

// display.c:reset_glyphmap() compares gs.showsyms bytes before the tty port
// interprets their high bit. Keep that comparison distinct from presentation.
export function cmap_symbol_byte(index, state = game) {
    if (!Number.isInteger(index) || index < 0 || index >= MAXPCHARS)
        throw new RangeError(`cmap index ${index} is outside MAXPCHARS`);
    return rawSymbol(SYM_OFF_P + index, state);
}

/** Convert any absolute symbols.c index to recorder/browser presentation. */
export function symbol_at(
    index,
    state = game,
    { allowUnicode = true } = {},
) {
    if (!Number.isInteger(index) || index < 0 || index >= SYM_MAX)
        throw new RangeError(`symbol index ${index} is outside SYM_MAX`);
    const activeSet = state.gc?.currentgraphics;
    const handling = state.gs?.symset?.[activeSet]?.handling ?? H_UNK;
    const unicode = allowUnicode && handling === H_UTF8
        && state.iflags?.customsymbols !== false
        ? state.gs?.showutf8?.[index]
        : null;
    if (unicode) {
        // NOMUX_CAPTURE doesn't intercept g_pututf8(). A null capture
        // character leaves the recorder-facing cell untouched while the
        // browser still receives the source glyph.
        const result = { ch: null, dec: false, displayCh: unicode };
        Object.defineProperty(result, 'ttychar', {
            value: rawSymbol(index, state),
        });
        return result;
    }
    const byte = rawSymbol(index, state);
    const high = (byte & 0x80) !== 0;
    const low = byte & 0x7F;
    const eightBit = Boolean(state.iflags?.wc_eight_bit_input);
    const dec = g_putch_graphics(byte, handling, eightBit);
    // tty_print_glyph() prints the byte through g_putch(). A byte whose
    // capture nomux_putch() ignores -- a control byte, or a high byte whose
    // low seven bits are one, as AmigaFont's door bytes \x91-\x94 are --
    // leaves the recorder-facing cell untouched, as a null `ch` does for
    // g_pututf8().
    const stored = nomux_g_putch_byte(byte);
    const result = {
        ch: stored === null ? null : String.fromCharCode(stored),
        dec,
    };
    if (high && handling === H_IBM) result.displayCh = CP437_HIGH[low];
    Object.defineProperty(result, 'ttychar', { value: byte });
    return result;
}

export function cmap_symbol(index, state = game) {
    if (!Number.isInteger(index) || index < 0 || index >= MAXPCHARS)
        throw new RangeError(`cmap index ${index} is outside MAXPCHARS`);
    return symbol_at(SYM_OFF_P + index, state);
}

export function monster_class_symbol(mlet, state = game) {
    if (!Number.isInteger(mlet) || mlet < 0 || mlet >= MAXMCLASSES)
        throw new RangeError(`monster class ${mlet} is outside MAXMCLASSES`);
    return symbol_at(SYM_OFF_M + mlet, state);
}

// An object class's symbol. A Unicode S_* object-class entry never reaches
// this table: it becomes a glyph customization (readSymbolSetFile() and
// applySymbolAssignments()), so the class symbol is its byte.
export function object_class_symbol(oclass, state = game) {
    if (!Number.isInteger(oclass) || oclass < 0 || oclass >= MAXOCLASSES)
        throw new RangeError(`object class ${oclass} is outside MAXOCLASSES`);
    return symbol_at(SYM_OFF_O + oclass, state, { allowUnicode: false });
}

export function misc_symbol(index, state = game) {
    if (!Number.isInteger(index) || index < 0 || index >= MAXOTHER)
        throw new RangeError(`misc symbol ${index} is outside MAXOTHER`);
    return symbol_at(SYM_OFF_X + index, state);
}

export function optional_misc_symbol(index, state = game) {
    const absolute = SYM_OFF_X + index;
    const symbol = symbol_at(absolute, state);
    if (!symbol.displayCh && rawSymbol(absolute, state) === 0) return null;
    return symbol;
}

/** Named G_* customization for a concrete glyph family. */
export function named_glyph_customization(name, state = game) {
    const glyph = sourceGlyphNumber(name);
    return glyph === null ? null : numeric_glyph_customization(glyph, state);
}
