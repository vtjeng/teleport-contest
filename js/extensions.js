// extensions.js — the host side of the Phase II JavaScript extension API.
// Spec: phase2/extensions/API.md (cited below as "API.md, <section>").
//
// An extension module is a directory of ES modules plus a static
// module.json. The judge passes each configured module in
// config.jsModules as { id, entry, files }, and this file is everything the
// host does with it, apart from the hook calls at the C functions they hook
// and the operations in js/extension_api.js:
//
//   1. list_extension_modules() checks every record and its module.json
//      before the game starts (API.md, "Module identity and loading"). No
//      module code runs. The adapter calls it and refuses the launch on an
//      error, which names the module and the rule.
//   2. The listing chooses which modules are enabled: each module's
//      defaultEnabled, then the `mods` option (parse_mods_option(), called
//      from js/options.js while the .nethackrc is read), then the `?`
//      selector at "Shall I pick ...?" (extension_selector(), called from
//      js/topl.js tty_yn_function()).
//   3. load_enabled_extensions() runs once the selection is final, after
//      character creation and before newgame() builds anything
//      (js/jsmain.js). It imports each enabled module's tree in memory
//      (import_module_tree()), registers its static exports and runs its
//      install(api).
//   4. Hook sites call extension_hook(event, payload); API.md section 3
//      says where each one is and how its listeners' answers end the loop.
//
// Extension host facts at a glance (each line stands alone):
// - Refused before character creation (list_extension_modules(),
//   check_module_json()): a module.json field other than id, version,
//   name, description, defaultEnabled, entry, replaces, adds; an id not
//   matching /^[a-z][a-z0-9_-]{1,31}$/; a version that is not a positive
//   integer; a name over 60 or a description over 160 printable ASCII
//   characters; an entry that is not a module-tree .mjs path; "replaces"
//   naming any branch but "sokoban" (this host replaces Sokoban only);
//   any "adds" (added unconnected branches are not supported).
// - Refused when an enabled module is loaded, after character creation
//   (load_enabled_extensions(), module_tree_urls()): an import cycle
//   (circular imports) among its files; an import of anything outside its
//   own file tree, including bare specifiers such as 'node:fs'; an entry
//   with no install export; a `definition` export when module.json has no
//   "replaces"; an install(api) that returns a Promise (async install);
//   a definition that breaks check_definition() (at most 4 conducts, one
//   to five levels, direction "up", level ids /^[a-z][a-z0-9-]{1,31}$/).
// - Loading needs no filesystem: each file becomes a base64
//   data:text/javascript URL, relative imports rewritten to those URLs;
//   a //# sourceURL=<module id>/<path> line names it in stack traces.
// - The mods option: names split on spaces or '+', matched without case;
//   "none" alone enables nothing; an unknown name is reported and skipped;
//   a second module replacing the same branch is reported and skipped;
//   the enabled list keeps config.jsModules (installed) order
//   (parse_mods_option()).
// - Hook loops (HOOK_RULES): first-false hooks stop at false (cmd_before
//   also at 'handled'); monster_lifesave, chat and object_used stop at
//   true (object_used also at 'used_up'), but object_used with how "loot"
//   or "broken" runs every listener; door_message stops at the first
//   non-empty string, and "" falls back to NetHack's own line; every other
//   hook runs every listener and ignores the answers.
// - Replacing Sokoban (extension_dungeon_data()): the branch keeps the
//   internal name "Sokoban", has exactly n levels and is entered at the
//   bottom (entry -1); definition.levels[i] gets dungeon base n - i, so
//   levels[0], at base n, is where the stairs from the Dungeons of Doom
//   arrive, and the last level is the top.
// - Module state: install writes { __host_enabled: true } into the
//   module's moduleState entry before install(api) runs, so
//   api.state.get('__host_enabled') is true.
// - Livesnap import: check_saved_modules() needs the record's modules
//   among the configured ones in the same relative order with identical
//   entry and files; restore_extension_state() replaces each module's
//   state with its saved entry ({ __host_enabled: true } when missing) and
//   refuses a saved schema_version that differs from the module version.
// - Undo: game.extensions (enabled ids and moduleState) is part of every
//   history point and is rolled back with the game; game.extensionRuntime
//   (loaded modules, listeners, builders, types) is not.
//
// Where the extension's state lives
// ---------------------------------
// Everything a save, a Livesnap record or an undo snapshot must carry is in
// one enumerable, JSON-only object on the game, `game.extensions`:
//
//   game.extensions = {
//     enabled: ['quendor'],          // ids of the enabled modules, in
//                                    // config.jsModules order (the
//                                    // semantic selection, API.md "The
//                                    // `mods` option", "Reported value")
//     moduleState: {                 // each enabled module's api.state map
//       quendor: { __host_enabled: true, box_slot: 2, ... },
//     },
//   }
//
// moduleState is exactly the Livesnap `moduleState` of the
// ai.mazesofmenace.phase2.modules.v1 global extension (phase2/state/
// FIELDS.md 4.1.1, API.md "Persistent State"). api.state reads and writes
// it through game.extensions on every call, never through a captured
// reference, so a snapshot or an import may replace the whole object:
//
//   - undo restores a copy of game.extensions with the rest of the game;
//   - Livesnap export writes game.extensions.moduleState as moduleState and
//     extension_save_identity() as `modules`; import loads the record's
//     modules (load_enabled_extensions(), with the record's ids) and then
//     assigns the saved moduleState with restore_extension_state().
//
// The map descriptions a module gives squares are level state and live on
// each level, as level.mapDescriptions (js/extension_api.js).
//
// Nothing else is saved. The parts that are rebuilt by loading the modules
// again are kept apart, in the non-enumerable game.extensionRuntime, so a
// serializer or structuredClone() never meets a function: the listing with
// every module's files, the imported namespaces, the registered listeners,
// level builders and notices, and the api object each module got.
//
// Each module's `api` object (js/extension_api.js make_extension_api())
// holds the game object it was installed on. An undo or an import that
// replaces the game object itself must therefore install the modules again
// (load_enabled_extensions() and build_extension_types() on the new game);
// one that restores the game's fields in place keeps them working, as long
// as it carries game.extensions and leaves game.extensionRuntime alone.
//
// No state is kept at module level here: the judge runs many games in one
// process. Imported module namespaces are cached by the JavaScript engine
// under their data: URL, which depends only on the files' bytes, so the
// same module tree imported again reuses one instance (and one copy in
// memory); a module's own module-scope variables are therefore shared by
// the games that load it, and API.md, "Persistence", has them rebuilt by
// install(api) in any case.

import { game } from './gstate.js';
import { Is_special } from './dungeon.js';
import { dungeon_at } from './dungeon_table.js';
import { lcase, utf8Text } from './hacklib.js';

// ── The static listing (API.md, "Module identity and loading") ──

const MODULE_ID = /^[a-z][a-z0-9_-]{1,31}$/;
const MODULE_JSON_FIELDS = ['id', 'version', 'name', 'description',
    'defaultEnabled', 'entry', 'replaces', 'adds'];
const MODULE_JSON_REQUIRED = ['id', 'version', 'name', 'description',
    'defaultEnabled', 'entry'];
// API.md, "Replaceable branches". Every name is valid in module.json; this
// host supports replacing Sokoban only, as the reference does.
const REPLACEABLE_BRANCHES = ['sokoban', 'mines', 'quest', 'ludios',
    'gehennom', 'vlad', 'planes', 'tutorial'];
const SUPPORTED_BRANCHES = ['sokoban'];
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

// An error that refuses a configured module before character creation.
// Its message names the module and the rule.
export class ExtensionModuleError extends Error {
    constructor(id, rule) {
        super(`extension module ${JSON.stringify(id)}: ${rule}`);
        this.name = 'ExtensionModuleError';
    }
}

// A module-tree path: letters, digits, '.', '_', '-' and '/', ending in
// .mjs, not starting with '/' and with no '..' component. An empty or '.'
// component is refused too, so that every file has one spelling.
export function is_module_tree_path(path) {
    return typeof path === 'string' && /^[A-Za-z0-9._/-]+\.mjs$/.test(path)
        && path.split('/').every((part) => part !== '' && part !== '.'
            && part !== '..');
}

function check_module_json(record, text) {
    const refuse = (rule) => { throw new ExtensionModuleError(record.id, rule); };
    let listing;
    try {
        listing = JSON.parse(text);
    } catch {
        refuse('module.json is not JSON');
    }
    if (!listing || typeof listing !== 'object' || Array.isArray(listing))
        refuse('module.json must hold one JSON object');
    for (const field of Object.keys(listing))
        if (!MODULE_JSON_FIELDS.includes(field))
            refuse(`module.json has a field "${field}" the listing does not allow`);
    for (const field of MODULE_JSON_REQUIRED)
        if (!Object.hasOwn(listing, field))
            refuse(`module.json lacks the required field "${field}"`);
    const { id, version, name, description, defaultEnabled, entry } = listing;
    if (typeof id !== 'string' || !MODULE_ID.test(id))
        refuse('module.json "id" must match /^[a-z][a-z0-9_-]{1,31}$/');
    if (id !== record.id)
        refuse(`module.json "id" is ${JSON.stringify(id)}, not the record's id`);
    if (!Number.isSafeInteger(version) || version < 1)
        refuse('module.json "version" must be a positive integer');
    if (typeof name !== 'string' || name.length < 1 || name.length > 60
        || !PRINTABLE_ASCII.test(name))
        refuse('module.json "name" must be 1 to 60 printable ASCII characters');
    if (typeof description !== 'string' || description.length > 160
        || !PRINTABLE_ASCII.test(description))
        refuse('module.json "description" must be 0 to 160 printable ASCII characters');
    if (typeof defaultEnabled !== 'boolean')
        refuse('module.json "defaultEnabled" must be true or false');
    if (!is_module_tree_path(entry))
        refuse('module.json "entry" must be a module-tree .mjs path');
    if (entry !== record.entry)
        refuse(`module.json "entry" is ${JSON.stringify(entry)}, not the record's entry`);
    if (Object.hasOwn(listing, 'replaces') && Object.hasOwn(listing, 'adds'))
        refuse('module.json may not have both "replaces" and "adds"');
    if (Object.hasOwn(listing, 'replaces')) {
        if (!REPLACEABLE_BRANCHES.includes(listing.replaces))
            refuse(`module.json "replaces" names no replaceable branch: ${JSON.stringify(listing.replaces)}`);
        if (!SUPPORTED_BRANCHES.includes(listing.replaces))
            refuse(`this host cannot replace the branch "${listing.replaces}"`);
    }
    if (Object.hasOwn(listing, 'adds')) {
        if (listing.adds !== 'unconnected')
            refuse('module.json "adds" must be "unconnected"');
        // API.md, "An added unconnected branch": optional for a host; the
        // reference refuses such a module before character creation.
        refuse('this host does not support an added unconnected branch');
    }
    return listing;
}

// Check every configured module and return the listing: one frozen record
// per module, in config.jsModules order, holding its module.json fields and
// its files. Throws an ExtensionModuleError for the first rule a record or
// its module.json breaks. No module code runs.
export function list_extension_modules(jsModules) {
    if (jsModules === undefined) return [];
    if (!Array.isArray(jsModules))
        throw new TypeError('config.jsModules must be an array');
    const seen = new Set();
    return Object.freeze(jsModules.map((record, index) => {
        const label = typeof record?.id === 'string' ? record.id : `#${index}`;
        const refuse = (rule) => { throw new ExtensionModuleError(label, rule); };
        if (!record || typeof record !== 'object' || Array.isArray(record))
            refuse('a config.jsModules entry must be an object');
        const keys = Object.keys(record).sort().join(',');
        if (keys !== 'entry,files,id')
            refuse('a config.jsModules entry has exactly the fields id, entry and files');
        if (!MODULE_ID.test(record.id))
            refuse('its id must match /^[a-z][a-z0-9_-]{1,31}$/');
        if (seen.has(record.id)) refuse('two configured modules share this id');
        seen.add(record.id);
        if (!is_module_tree_path(record.entry))
            refuse('its entry must be a module-tree .mjs path');
        const { files } = record;
        if (!files || typeof files !== 'object' || Array.isArray(files))
            refuse('its files must be an object mapping paths to text');
        for (const [path, text] of Object.entries(files)) {
            if (path !== 'module.json' && !is_module_tree_path(path))
                refuse(`its file ${JSON.stringify(path)} is neither module.json nor a module-tree .mjs path`);
            if (typeof text !== 'string')
                refuse(`its file ${JSON.stringify(path)} is not text`);
        }
        if (!Object.hasOwn(files, 'module.json')) refuse('its files lack module.json');
        if (!Object.hasOwn(files, record.entry))
            refuse(`its files lack its entry ${JSON.stringify(record.entry)}`);
        const listing = check_module_json(record, files['module.json']);
        return Object.freeze({
            id: listing.id,
            version: listing.version,
            name: listing.name,
            description: listing.description,
            defaultEnabled: listing.defaultEnabled,
            entry: listing.entry,
            replaces: listing.replaces ?? null,
            // The record exactly as configured: its files are the bytes a
            // save stores and an import compares (README, `jsModules`).
            record: Object.freeze({ id: record.id, entry: record.entry,
                files: Object.freeze({ ...files }) }),
        });
    }));
}

// ── Importing a module tree in memory ──
//
// Each file becomes a data: URL, so import() runs it with no filesystem,
// network or Node-only loader hook, in Node and in a browser alike. A data:
// URL has no directory to resolve a relative import against, so every
// module specifier is first rewritten to the data: URL of the file it
// names. That needs each file's dependencies encoded before the file
// itself, so the files are encoded in dependency order, and an import cycle
// within a tree (which no supplied module has) refuses the module.

const IDENTIFIER_START = /[A-Za-z_$\u0080-￿]/;
const IDENTIFIER_PART = /[\w$\u0080-￿]/;
// A '/' after one of these words starts a regular expression, not a
// division.
const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'instanceof', 'in',
    'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield',
    'await']);

// The module specifiers of an ES module's source: each string literal that
// follows `from` (import ... from, export ... from), `import` (a bare
// `import './x.mjs'`) or `import(` (a dynamic import of a literal), as
// { start, end, text } with start and end bounding the literal, quotes
// included. The scan skips comments, strings, template literals (with their
// ${} parts) and regular expressions, so a specifier-like text inside one
// of them is never taken for an import.
export function module_specifiers(source) {
    const found = [];
    // The two significant tokens before the current one: a word, a
    // punctuator character, or 'string' / 'value' for a literal.
    let prev = '';
    let prevPrev = '';
    const token = (value) => { prevPrev = prev; prev = value; };
    // Open braces, with 'template' marking one that began a ${} part.
    const braces = [];
    let i = 0;
    const n = source.length;
    // Scan a template literal's text from i (just past '`' or '}') to its
    // closing '`' or its next '${'.
    const scanTemplate = () => {
        while (i < n) {
            const c = source[i];
            if (c === '\\') { i += 2; continue; }
            if (c === '`') { i++; token('value'); return; }
            if (c === '$' && source[i + 1] === '{') {
                i += 2;
                braces.push('template');
                token('{');
                return;
            }
            i++;
        }
    };
    while (i < n) {
        const c = source[i];
        if (/\s/.test(c)) { i++; continue; }
        if (c === '/' && source[i + 1] === '/') {
            while (i < n && source[i] !== '\n') i++;
            continue;
        }
        if (c === '/' && source[i + 1] === '*') {
            const close = source.indexOf('*/', i + 2);
            i = close < 0 ? n : close + 2;
            continue;
        }
        if (c === '"' || c === "'") {
            const start = i;
            i++;
            while (i < n && source[i] !== c) i += source[i] === '\\' ? 2 : 1;
            i++;
            if (prev === 'from' || prev === 'import'
                || (prev === '(' && prevPrev === 'import')) {
                found.push({ start, end: i, text: source.slice(start + 1, i - 1) });
            }
            token('string');
            continue;
        }
        if (c === '`') { i++; scanTemplate(); continue; }
        if (c === '{') { braces.push('{'); i++; token('{'); continue; }
        if (c === '}') {
            i++;
            if (braces.pop() === 'template') scanTemplate();
            else token('}');
            continue;
        }
        if (c === '/') {
            const division = prev === 'value' || prev === 'string' || prev === ')'
                || prev === ']' || prev === '}'
                || (/^[\w$]/.test(prev) && !REGEX_AFTER_WORDS.has(prev));
            i++;
            if (!division) {
                let inClass = false;
                while (i < n && source[i] !== '\n') {
                    const r = source[i];
                    if (r === '\\') { i += 2; continue; }
                    if (r === '[') inClass = true;
                    else if (r === ']') inClass = false;
                    else if (r === '/' && !inClass) break;
                    i++;
                }
                i++;
                while (i < n && IDENTIFIER_PART.test(source[i])) i++;
                token('value');
            } else {
                token('/');
            }
            continue;
        }
        if (IDENTIFIER_START.test(c)) {
            const start = i;
            while (i < n && IDENTIFIER_PART.test(source[i])) i++;
            // A property name such as `x.from` or `x.import` is not the
            // keyword.
            const word = source.slice(start, i);
            token(prev === '.' ? 'value' : word);
            continue;
        }
        if (/[0-9]/.test(c)) {
            while (i < n && /[\w.]/.test(source[i])) i++;
            token('value');
            continue;
        }
        i++;
        token(c);
    }
    return found;
}

function resolve_in_tree(fromPath, specifier) {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
    const parts = fromPath.split('/').slice(0, -1);
    for (const part of specifier.split('/')) {
        if (part === '.' || part === '') continue;
        if (part === '..') {
            if (!parts.length) return null;
            parts.pop();
        } else parts.push(part);
    }
    return parts.join('/');
}

const DATA_URL_PREFIX = 'data:text/javascript;base64,';

// The data: URL of every file reachable from the module's entry, keyed by
// path, with each relative import rewritten to its target's URL. Throws an
// ExtensionModuleError for an import that leaves the tree (a bare
// specifier such as 'node:fs' included), names a missing or non-.mjs file,
// or closes a cycle: circular imports among a module's files refuse it.
export function module_tree_urls(listing) {
    const { files } = listing.record;
    const urls = new Map();
    const visiting = new Set();
    const encode = (path) => {
        if (urls.has(path)) return urls.get(path);
        if (visiting.has(path)) {
            throw new ExtensionModuleError(listing.id,
                `its import of ${path} closes a cycle, which this host cannot load`);
        }
        visiting.add(path);
        const source = files[path];
        let rewritten = '';
        let last = 0;
        for (const { start, end, text } of module_specifiers(source)) {
            const target = resolve_in_tree(path, text);
            if (target === null || !is_module_tree_path(target)
                || !Object.hasOwn(files, target)) {
                throw new ExtensionModuleError(listing.id,
                    `${path} imports ${JSON.stringify(text)}, which is not a file of its module tree`);
            }
            rewritten += source.slice(last, start) + JSON.stringify(encode(target));
            last = end;
        }
        rewritten += source.slice(last);
        // Names the file in stack traces in place of its data: URL.
        rewritten += `\n//# sourceURL=${listing.id}/${path}\n`;
        visiting.delete(path);
        // Base64 of the UTF-8 bytes: a file's URL is nested inside every
        // file that imports it, and base64 grows by a third per level where
        // percent-encoding would triple each escape.
        const url = DATA_URL_PREFIX + globalThis.btoa(utf8Text(rewritten));
        urls.set(path, url);
        return url;
    };
    encode(listing.entry);
    return urls;
}

// Import a listed module's tree and return its entry's namespace.
export async function import_module_tree(listing) {
    const urls = module_tree_urls(listing);
    return import(urls.get(listing.entry));
}

// ── The selection (API.md, "The `mods` option", "Several modules for one
// branch") ──

// The modules enabled with no `mods` option and no selector: each module's
// defaultEnabled, except that of several enabled modules replacing one
// branch only the first listed stays.
export function default_enabled_ids(listing) {
    const enabled = [];
    const branches = new Set();
    for (const module of listing) {
        if (!module.defaultEnabled) continue;
        if (module.replaces && branches.has(module.replaces)) continue;
        if (module.replaces) branches.add(module.replaces);
        enabled.push(module.id);
    }
    return enabled;
}

// The value of a `mods` option against the listing: { enabled, errors },
// with enabled the ids it enables in installed order, or null for the
// default selection (`!mods` or an empty value), and errors the startup
// configuration errors it reports. The value never holds a comma; the
// options parser has already split the line at commas.
export function parse_mods_option(value, negated, listing) {
    const errors = [];
    const names = negated ? [] : String(value ?? '').split(/[\s+]+/)
        .filter(Boolean);
    if (!names.length) return { enabled: null, errors };
    if (names.length === 1 && lcase(names[0]) === 'none')
        return { enabled: [], errors };
    const chosen = [];
    for (const name of names) {
        const module = listing.find((m) => m.id === lcase(name));
        if (!module) {
            errors.push(`mods: no extension named '${name}'`);
            continue;
        }
        if (chosen.includes(module)) continue;
        const rival = module.replaces
            && chosen.find((m) => m.replaces === module.replaces);
        if (rival) {
            errors.push(`mods: '${module.id}' replaces the same branch as '${rival.id}'`);
            continue;
        }
        chosen.push(module);
    }
    return { enabled: listing.filter((m) => chosen.includes(m)).map((m) => m.id),
        errors };
}

// The `mods` option's reported value (API.md, "Reported value"), or null
// when no module is installed, which leaves the option unreported.
export function mods_option_value(state = game) {
    if (!extension_listing(state).length) return null;
    return state.extensions.enabled.length ? state.extensions.enabled.join(' ')
        : 'none';
}

// ── The game's extension state ──

// The non-enumerable runtime part (see the header). Its listing is set by
// begin_extension_game() before the options are read.
export function extension_runtime(state = game) {
    return state.extensionRuntime ?? null;
}

export function extension_listing(state = game) {
    return extension_runtime(state)?.listing ?? [];
}

// Set up a new game's extension state from the launch's listing, before
// the .nethackrc is read: the selection starts at the defaults.
export function begin_extension_game(state, listing) {
    Object.defineProperty(state, 'extensionRuntime', {
        value: {
            listing,
            // Filled by load_enabled_extensions(): one entry per enabled
            // module, in installed order.
            installed: [],
            // definition.levels builders, and `levels` replacements, by
            // level name.
            builders: new Map(),
            // The enabled module whose definition replaces Sokoban.
            branch: null,
            notices: [],
            loaded: false,
            // Set while a resumed command chain has not yet repeated its
            // boundary's flush (js/allmain.js moveloop_resume_command()).
            resumed: false,
        },
        enumerable: false,
        configurable: true,
        writable: true,
    });
    state.extensions = { enabled: default_enabled_ids(listing), moduleState: {} };
}

// Apply a parsed `mods` option (js/options.js keeps the last one, as for
// every string option).
export function apply_mods_option(state, enabled) {
    if (!state.extensions) return;
    state.extensions.enabled = enabled ?? default_enabled_ids(extension_listing(state));
}

// ── The selector (API.md, "Module identity and loading": "The selector is
// a page of its own") ──
//
// js/topl.js tty_yn_function() calls this when `?` answers role.c's
// "Shall I pick ...?" prompt while at least one module is configured
// (extension_selector_active()). The prompt itself never changes, and
// nothing shows that modules are configured until `?` is pressed. The page
// takes no turn and draws no random number; closing it, by Enter or Escape,
// puts back the screen as it was when `?` was typed, and the prompt goes on
// waiting for its answer.
export function extension_selector_active(state = game) {
    return extension_listing(state).length > 0
        && !extension_runtime(state).loaded;
}

export async function extension_selector(state = game) {
    const { select_menu } = await import('./windows.js');
    const { PICK_ANY } = await import('./const.js');
    const display = state.nhDisplay;
    const listing = extension_listing(state);
    const { messageWindow } = await import('./tty_message.js');
    const cw = messageWindow(state);
    // The message window's cursor is screen state too: a "Shall I pick"
    // prompt that wrapped leaves cw->cury on row 1, and the answer's
    // clear_nhwindow(WIN_MESSAGE) erases down to it (wintty.c:1052-1055).
    const saved = {
        cells: display.grid.map((row) => row.map((cell) => ({ ...cell }))),
        cursor: [display.cursorCol, display.cursorRow],
        toplin: display.toplin,
        message: cw && [cw.curx, cw.cury],
    };
    display.clearScreen();
    const items = [
        { text: 'Selected extensions are enabled for this game.' },
        { text: '' },
    ];
    listing.forEach((module, index) => {
        items.push({
            selector: index < 26 ? String.fromCharCode(0x61 + index) : undefined,
            label: module.name,
            value: module.id,
            selected: state.extensions.enabled.includes(module.id),
        });
        if (module.description) items.push({ text: `    ${module.description}` });
    });
    const picks = await select_menu(state, {
        title: 'Enable which game extensions?',
        items,
        how: PICK_ANY,
        cancelValue: null,
    });
    if (picks) {
        const before = state.extensions.enabled;
        const chosen = listing.filter((m) => picks.some((p) => p.value === m.id));
        // Of several chosen modules replacing one branch, one stays: a
        // newly selected one before one already enabled, else the first
        // listed.
        const kept = chosen.filter((module) => {
            if (!module.replaces) return true;
            const rivals = chosen.filter((m) => m.replaces === module.replaces);
            const fresh = rivals.filter((m) => !before.includes(m.id));
            return (fresh.length ? fresh : rivals)[0] === module;
        });
        state.extensions.enabled = kept.map((m) => m.id);
    }
    for (let row = 0; row < saved.cells.length; row++)
        for (let col = 0; col < saved.cells[row].length; col++)
            display.restoreCell(col, row, saved.cells[row][col]);
    display.setCursor(...saved.cursor);
    display.toplin = saved.toplin;
    if (cw) [cw.curx, cw.cury] = saved.message;
}

// ── Loading the enabled modules (API.md, "Loading", section 2) ──

const DEFINITION_FIELDS = ['id', 'nativeRole', 'displayName', 'rulesName',
    'conducts', 'direction', 'levels'];
const LEVEL_FIELDS = ['id', 'displayName', 'completionState', 'waterNames',
    'stashState', 'floatState', 'reflectionState', 'build'];
const DEFINITION_ID = /^[a-z][a-z0-9-]{1,31}$/;
const STATE_KEY = /^[a-z][a-z0-9_]{1,31}$/;
const LEVEL_NAME = /^[A-Za-z0-9_-]{1,31}$/;

// API.md, "export const definition": refuse a definition that breaks a
// rule, naming the module.
function check_definition(module, definition) {
    const refuse = (rule) => { throw new ExtensionModuleError(module.id, rule); };
    if (!definition || typeof definition !== 'object')
        refuse('its definition must be an object');
    for (const field of Object.keys(definition))
        if (!DEFINITION_FIELDS.includes(field))
            refuse(`its definition has a field "${field}" the API does not allow`);
    if (!DEFINITION_ID.test(definition.id ?? ''))
        refuse('its definition id must match /^[a-z][a-z0-9-]{1,31}$/');
    if (definition.nativeRole !== module.replaces)
        refuse(`its definition's nativeRole ${JSON.stringify(definition.nativeRole)} disagrees with module.json "replaces"`);
    const printable = (text, max) => typeof text === 'string' && text.length >= 1
        && text.length <= max && PRINTABLE_ASCII.test(text);
    if (!printable(definition.displayName, 40))
        refuse('its definition displayName must be 1 to 40 printable ASCII characters');
    if (definition.rulesName !== undefined && !printable(definition.rulesName, 40))
        refuse('its definition rulesName must be 1 to 40 printable ASCII characters');
    if (definition.direction !== 'up')
        refuse('a Sokoban replacement climbs: its direction must be "up"');
    const { levels } = definition;
    if (!Array.isArray(levels) || levels.length < 1 || levels.length > 5)
        refuse('a Sokoban replacement has one to five levels');
    const ids = new Set();
    const keys = new Set();
    const stateKey = (level, field) => {
        if (level[field] === undefined) return;
        if (!STATE_KEY.test(level[field]) || keys.has(level[field]))
            refuse(`level ${level.id}'s ${field} must match /^[a-z][a-z0-9_]{1,31}$/ and be distinct`);
        keys.add(level[field]);
    };
    for (const level of levels) {
        for (const field of Object.keys(level ?? {}))
            if (!LEVEL_FIELDS.includes(field))
                refuse(`a level has a field "${field}" the API does not allow`);
        if (!DEFINITION_ID.test(level.id ?? '') || ids.has(level.id))
            refuse('level ids must match /^[a-z][a-z0-9-]{1,31}$/ and be distinct');
        ids.add(level.id);
        if (level.displayName !== undefined && !printable(level.displayName, 40))
            refuse(`level ${level.id}'s displayName must be 1 to 40 printable ASCII characters`);
        if (level.completionState === undefined)
            refuse(`level ${level.id} lacks its completionState`);
        for (const field of ['completionState', 'floatState', 'reflectionState',
            'stashState']) stateKey(level, field);
        if (typeof level.build !== 'function')
            refuse(`level ${level.id}'s build must be a function`);
        if (level.waterNames !== undefined && (!Array.isArray(level.waterNames)
            || !level.waterNames.length
            || !level.waterNames.every((w) => /^[a-z][a-z ]{0,29}$/.test(w?.name ?? ''))))
            refuse(`level ${level.id}'s waterNames must be a nonempty list of { name, area? }`);
    }
    for (const conduct of definition.conducts ?? []) {
        if (!STATE_KEY.test(conduct?.state ?? '') || keys.has(conduct.state)
            || !printable(conduct.text, 60))
            refuse('each conduct is { state, text } with a distinct state key and 1 to 60 characters of text');
        keys.add(conduct.state);
    }
    if ((definition.conducts ?? []).length > 4) refuse('a definition has at most four conducts');
}

// API.md, "export const notices".
function check_notices(module, notices) {
    const refuse = (rule) => { throw new ExtensionModuleError(module.id, rule); };
    if (!Array.isArray(notices)) refuse('its notices must be an array');
    for (const notice of notices) {
        if (typeof notice?.title !== 'string' || notice.title.length < 1
            || notice.title.length > 60 || !PRINTABLE_ASCII.test(notice.title))
            refuse('a notice title must be 1 to 60 printable characters');
        const lines = typeof notice.text === 'string' ? notice.text.split('\n') : null;
        if (!lines || !lines.every((line) => line.length <= 79 && PRINTABLE_ASCII.test(line)))
            refuse(`notice "${notice.title}" must be printable ASCII in lines of at most 79 characters`);
    }
}

// Import every enabled module, in config.jsModules order, and install it
// (API.md, "Loading", step 3): register its content, its definition and
// its levels, run install(api), then register its notices. None of this
// draws a random number. `ids` names the modules to load in place of the
// game's selection, for a restored game, which loads the ones its save
// records. Runs once per game.
export async function load_enabled_extensions(state = game, ids = null) {
    const runtime = extension_runtime(state);
    if (!runtime || runtime.loaded) return;
    runtime.loaded = true;
    if (ids) state.extensions.enabled = [...ids];
    const enabled = runtime.listing.filter((m) => state.extensions.enabled.includes(m.id));
    if (!enabled.length) return;
    const { make_extension_api } = await import('./extension_api.js');
    for (const module of enabled) {
        const namespace = await import_module_tree(module);
        if (typeof namespace.install !== 'function')
            throw new ExtensionModuleError(module.id, 'its entry does not export install(api)');
        const installed = { module, namespace, content: namespace.content ?? null };
        if (namespace.definition !== undefined) {
            // A definition without module.json "replaces" is refused here,
            // at load, not by check_module_json().
            if (!module.replaces)
                throw new ExtensionModuleError(module.id,
                    'it exports a definition, so module.json must say which branch it "replaces"');
            check_definition(module, namespace.definition);
            runtime.branch = installed;
            for (const level of namespace.definition.levels)
                runtime.builders.set(level.id, { installed, build: level.build });
        }
        if (namespace.levels !== undefined) {
            for (const [name, build] of Object.entries(namespace.levels ?? {})) {
                if (!LEVEL_NAME.test(name) || typeof build !== 'function')
                    throw new ExtensionModuleError(module.id,
                        `its levels export maps ${JSON.stringify(name)} to no builder`);
                runtime.builders.set(name, { installed, build });
            }
        }
        if (namespace.notices !== undefined) check_notices(module, namespace.notices);
        // The host's own key, written as the module is installed (API.md,
        // "Where it is saved").
        state.extensions.moduleState[module.id] = { __host_enabled: true };
        installed.api = make_extension_api(state, installed);
        runtime.installed.push(installed);
        const result = namespace.install(installed.api);
        if (result && typeof result.then === 'function')
            throw new ExtensionModuleError(module.id, 'install(api) must run synchronously');
        for (const notice of namespace.notices ?? []) runtime.notices.push(notice);
    }
}

// API.md, "Where types go": the types are built once every enabled
// module's install(api) has run. js/allmain.js newgame_pre_mklev() calls
// this once NetHack's own tables are initialized and before the first
// level is made (a restored game, after it loads the modules).
export async function build_extension_types(state = game) {
    const runtime = extension_runtime(state);
    // Once per game: the types are appended to the game's own tables.
    if (!runtime?.installed.length || runtime.types) return;
    const { register_extension_content } = await import('./extension_api.js');
    register_extension_content(state, runtime.installed);
}

// For a Livesnap export (phase2/state/FIELDS.md 4.1.1, `modules`): each
// enabled module's { id, version, namespace }, in installed order; and the
// records a save stores in record.config.jsModules (README, "An exported
// record's config.jsModules lists only the modules enabled in the game").
export function extension_save_identity(state = game) {
    return (extension_runtime(state)?.installed ?? []).map(({ module, content }) => ({
        id: module.id, version: module.version, namespace: content?.namespace ?? null,
    }));
}

export function enabled_extension_records(state = game) {
    return (extension_runtime(state)?.installed ?? []).map(({ module }) => module.record);
}

// For a Livesnap import (README, `importLivesnap`): refuse a record whose
// modules are not configured in the same order with the same bytes and
// identity. `saved` is the record's config.jsModules, `listing` the
// configuration's.
export function check_saved_modules(saved, listing) {
    let at = 0;
    for (const record of saved ?? []) {
        while (at < listing.length && listing[at].id !== record.id) at++;
        const module = listing[at++];
        if (!module) throw new ExtensionModuleError(record.id,
            'the save names a module that is not configured, in this order');
        const files = module.record.files;
        const same = module.record.entry === record.entry
            && Object.keys(files).length === Object.keys(record.files ?? {}).length
            && Object.entries(files).every(([path, text]) => record.files[path] === text);
        if (!same) throw new ExtensionModuleError(record.id,
            'the save\'s module files differ from the configured module\'s');
    }
}

// Replace each loaded module's api.state map with its saved entry (API.md,
// "On import"): no defaults are merged in. A saved schema_version that
// differs from the installed module's version refuses the restore.
export function restore_extension_state(state, moduleState) {
    for (const { module } of extension_runtime(state)?.installed ?? []) {
        const saved = moduleState?.[module.id] ?? { __host_enabled: true };
        if (Object.hasOwn(saved, 'schema_version') && saved.schema_version !== module.version)
            throw new TypeError(`extension module ${module.id}: saved schema_version ${saved.schema_version} differs from version ${module.version}`);
        state.extensions.moduleState[module.id] = JSON.parse(JSON.stringify(saved));
    }
}

// ── Hook dispatch (API.md, section 3) ──
//
// Each hook's loop ends by one of four rules; only the listed answers end
// it, and any other return value passes to the next listener.
const HOOK_RULES = {
    cmd_before: 'first-false', hero_step: 'first-false', hero_kick: 'first-false',
    hero_climb: 'first-false', pick_lock: 'first-false', monster_action: 'first-false',
    monster_attack_hero: 'first-false', attack_monster: 'first-false',
    hero_attack_monster: 'first-false',
    monster_lifesave: 'first-true', chat: 'first-true', object_used: 'first-true',
    door_message: 'first-string',
    hero_bump: 'every', pickup: 'every', monster_killed: 'every', level_leave: 'every',
    level_travel: 'every', end_turn: 'every',
};

export function is_extension_hook(event) {
    return Object.hasOwn(HOOK_RULES, event);
}

// Whether any enabled module listens to `event`. A hook site tests this
// first, so a game with no listener runs exactly as NetHack does.
export function has_extension_listeners(event, state = game) {
    return (extension_runtime(state)?.listeners?.[event]?.length ?? 0) > 0;
}

// Run `event`'s listeners in installed order (config.jsModules order),
// then registration order, each on its own copy of the payload, and answer
// what ended the loop: false (or 'handled' for cmd_before) for an
// admission hook, true (or 'used_up' for object_used) for a first-true
// hook, the replacement line for door_message, or undefined when no
// listener ended it. The host awaits each listener before the next.
//
// The answer is used only at the hook site, which acts on it as API.md,
// section 3, gives each hook's "Returns": for example a false from
// hero_step cancels the step with no time spent (js/hack.js), a false
// from hero_kick replaces the kick but keeps its one-turn cost, a
// 'handled' from cmd_before skips the command and spends one turn
// (js/cmd.js), and a door_message string replaces NetHack's line. An "every" hook's answers
// are ignored. object_used is first-true for "apply", "dip", "invoke" and
// "read" but "every" for "loot" and "broken" (API.md, section 3).
export async function extension_hook(event, payload, state = game) {
    const listeners = extension_runtime(state)?.listeners?.[event];
    if (!listeners?.length) return undefined;
    const rule = event === 'object_used'
        && (payload.how === 'loot' || payload.how === 'broken') ? 'every'
        : HOOK_RULES[event];
    for (const listener of [...listeners]) {
        const copy = payload === undefined ? undefined : structuredClone(payload);
        const answer = await listener(copy);
        if (rule === 'first-false' && (answer === false
            || (event === 'cmd_before' && answer === 'handled'))) return answer;
        if (rule === 'first-true' && (answer === true
            || (event === 'object_used' && answer === 'used_up'))) return answer;
        if (rule === 'first-string' && typeof answer === 'string' && answer !== '')
            return answer;
    }
    return undefined;
}

// ── The replaced branch (API.md, "Replacing Sokoban during dungeon setup") ──

// The enabled module's definition that replaces Sokoban, or null.
export function extension_branch_definition(state = game) {
    return extension_runtime(state)?.branch?.namespace.definition ?? null;
}

// dat/dungeon.lua's dungeons as init_dungeons() reads them, with the
// Sokoban entry rewritten for an enabled replacement: exactly n levels,
// entered at the bottom, the definition's levels listed entry first, and
// nothing else set (no bonetag, range, chainlevel, per-level chance or
// flags). The internal name stays "Sokoban"; the display name is only
// shown. The Dungeons of Doom's branch to it is unchanged.
export function extension_dungeon_data(dungeons, state = game) {
    const definition = extension_branch_definition(state);
    if (!definition) return dungeons;
    const n = definition.levels.length;
    return dungeons.map((dungeon) => (dungeon.name !== 'Sokoban' ? dungeon : {
        name: 'Sokoban',
        base: n,
        alignment: 'neutral',
        flags: ['mazelike'],
        entry: -1,
        levels: definition.levels.map((level, i) => ({ name: level.id, base: n - i })),
    }));
}

// API.md, "Module identity and loading", "In the game": the #version
// window's line right below the version banner, naming each enabled
// module by name and version in installed order, or null when none is
// enabled (the window is then NetHack's own).
export function extensions_version_line(state = game) {
    const enabled = extension_listing(state)
        .filter((m) => state.extensions.enabled.includes(m.id));
    if (!enabled.length) return null;
    return `Extensions: ${enabled.map((m) => `${m.name} ${m.version}`).join(', ')}`;
}

// ── Level builders (API.md, "The first visit to a level", step 4) ──

// The module builder that runs in place of the level program `file`
// (`<name>.lua`, as makemaz() names it), or null: a definition level is
// found by its id, as NetHack finds <name>.lua, and a `levels` export
// entry by the native special level's name.
export function extension_level_builder(file, state = game) {
    const name = String(file).replace(/\.lua$/, '');
    return extension_runtime(state)?.builders.get(name) ?? null;
}

// Run a module builder where load_special() would run the level's .lua
// program: after the coder exists and nhlib.lua's shuffle, before the
// post-processing. `des` is the coder's des.* (js/sp_lev.js
// createSpecialLevelApi()); api.des.* reaches it while build(api) runs.
export async function run_extension_builder(builder, des, state = game) {
    const runtime = extension_runtime(state);
    runtime.building = des;
    try {
        await builder.build(builder.installed.api);
    } finally {
        runtime.building = null;
    }
}

// The extension level id of the level `uz` (API.md, `api.hero().level` and
// the hooks' `level`), or null outside the replaced branch.
export function extension_level_id(uz, state = game) {
    if (!extension_runtime(state)?.branch || uz?.dnum !== state.sokoban_dnum) return null;
    return Is_special(uz, state)?.proto ?? null;
}

// API.md, "`definition.displayName` and `level.completionState`": whether
// #overview calls the branch level `uz` solved, which is its module's
// api.state value of the level's completionState being true, read without
// running module code; null for a level outside the branch.
export function extension_level_solved(uz, state = game) {
    const id = extension_level_id(uz, state);
    const { branch } = extension_runtime(state) ?? {};
    const level = id && branch.namespace.definition.levels.find((l) => l.id === id);
    if (!level) return null;
    return state.extensions.moduleState[branch.module.id]?.[level.completionState] === true;
}

// API.md, "Branch name in game text" and `level.displayName`: the name the
// game shows for dungeon `dnum`, which for the replaced Sokoban is the
// definition's displayName (its internal name stays "Sokoban"), and the
// label of the special level `proto` in the wizard's level lists.
export function dungeon_display_name(dnum, state = game) {
    const definition = extension_branch_definition(state);
    const name = dungeon_at(dnum, state)?.dname;
    return definition && dnum === state.sokoban_dnum ? definition.displayName : name;
}

// API.md, "Branch name in game text": the replaced Sokoban's name in a
// sentence, or before a noun (`adjective`, a leading "The " dropped);
// "Sokoban" with no replacement.
export function branch_text_name(adjective = false, state = game) {
    const name = extension_branch_definition(state)?.displayName ?? 'Sokoban';
    return adjective ? name.replace(/^The /, '') : name.replace(/^The /, 'the ');
}

export function special_level_label(proto, state = game) {
    const level = extension_branch_definition(state)?.levels.find((l) => l.id === proto);
    return level?.displayName ?? proto;
}

// API.md, `level.waterNames`: what the current level's definition calls
// its deep water at (x, y), or null.
export function extension_water_name(x, y, state = game) {
    const id = extension_level_id(state.u.uz, state);
    const level = id && extension_branch_definition(state).levels.find((l) => l.id === id);
    return level?.waterNames?.find(({ area: a }) => !a
        || (x >= a[0] && x <= a[2] && y >= a[1] && y <= a[3]))?.name ?? null;
}

// API.md, `level.reflectionState`: the active level's reflection overlays
// are display state (extensionRuntime.reflections, js/extension_api.js
// api.map.reflect). goto_level() clears them after the level_leave
// listeners; a restore rebuilds them from the module state.
export function clear_extension_reflections(state = game) {
    extension_runtime(state)?.reflections?.clear();
    state.extensions?.reflectionBase?.clear();
}

// For a restore (a save, a Livesnap import, an undo): rebuild the current
// level's overlays from its reflectionState key, the
// [sourceX, sourceY, targetX, targetY] tuples the module keeps, with no
// module code run and no random number drawn. The screen redraw that
// follows a restore draws them.
export function restore_extension_reflections(state = game) {
    const runtime = extension_runtime(state);
    if (!runtime?.branch) return;
    runtime.reflections = new Map();
    const id = extension_level_id(state.u.uz, state);
    const level = runtime.branch.namespace.definition.levels.find((l) => l.id === id);
    const tuples = level?.reflectionState
        ? state.extensions.moduleState[runtime.branch.module.id]?.[level.reflectionState] : null;
    for (const [sx, sy, tx, ty] of Array.isArray(tuples) ? tuples : [])
        runtime.reflections.set(`${tx},${ty}`, [sx, sy]);
}
