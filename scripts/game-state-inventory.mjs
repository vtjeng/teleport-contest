#!/usr/bin/env node

// Inventory of the module-level mutable state in js/.
//
// Undo restores a whole game, and the Phase II judge runs one game after
// another in one ES-module graph, so every value a module keeps outside the
// `game` object (js/gstate.js) must be either restored by undo, reset when a
// session starts and closes, or a cache that no game can observe. This scan
// finds each such value:
//
// - a top-level `let` or `var` binding, or a top-level function or class
//   whose binding is reassigned;
// - a top-level `const` bound to an object, array, Map, Set, class instance
//   or call result, that some module mutates: assigns or deletes a member of,
//   increments a member of, calls a mutating method on (push, set, add,
//   splice, ...), or passes to Object.assign() as the target;
// - a property assigned on a top-level function or class (`f.cache = ...`).
//
// A const object that nothing mutates, a frozen table for instance, is not
// listed. The scan follows named and namespace imports, so a mutation in
// another module is attributed to the module that declares the binding. It
// does not follow aliases (`const t = TABLE; t.x = 1`) or mutation by a
// callee the object is passed to, so it is a review aid, not a proof;
// scripts/game-state-inventory.test.mjs pairs it with the registry below.
//
// REGISTRY classifies every binding the scan finds:
//   game     undo restores it: it is part of a game's state at a command
//            boundary (see js/undo.js for how);
//   session  reset when a session is created and when it closes; undo leaves
//            it alone because it cannot change between two command
//            boundaries in a way the game can observe, or it belongs to the
//            host rather than the game;
//   constant a cache or table computed from fixed data, identical in every
//            game, so neither undo nor a new session needs to touch it.
//
// Usage: node scripts/game-state-inventory.mjs [--json]

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as acorn from 'acorn';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
export const PROJECT_ROOT = resolve(dirname(SCRIPT_PATH), '..');
const JS_DIR = join(PROJECT_ROOT, 'js');

const MUTATING_METHODS = new Set([
    'push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill',
    'copyWithin', 'set', 'add', 'delete', 'clear',
]);

function parse(source) {
    return acorn.parse(source, {
        ecmaVersion: 'latest',
        sourceType: 'module',
        locations: true,
        allowHashBang: true,
    });
}

function isNode(value) {
    return value && typeof value.type === 'string';
}

// Visit every node below `node`, passing its ancestors (outermost first).
function walk(node, visit, ancestors = []) {
    visit(node, ancestors);
    ancestors.push(node);
    for (const key of Object.keys(node)) {
        if (key === 'loc' || key === 'start' || key === 'end') continue;
        const value = node[key];
        if (Array.isArray(value)) {
            for (const child of value) if (isNode(child)) walk(child, visit, ancestors);
        } else if (isNode(value)) {
            walk(value, visit, ancestors);
        }
    }
    ancestors.pop();
}

function patternNames(pattern, out = []) {
    if (!pattern) return out;
    switch (pattern.type) {
    case 'Identifier': out.push(pattern.name); break;
    case 'ObjectPattern':
        for (const p of pattern.properties)
            patternNames(p.type === 'RestElement' ? p.argument : p.value, out);
        break;
    case 'ArrayPattern': for (const e of pattern.elements) patternNames(e, out); break;
    case 'RestElement': patternNames(pattern.argument, out); break;
    case 'AssignmentPattern': patternNames(pattern.left, out); break;
    default: break;
    }
    return out;
}

// Names a function, block or catch clause declares, which shadow a
// module-level binding of the same name inside it.
function scopeNames(node) {
    const names = new Set();
    const addDecl = (stmt) => {
        if (stmt.type === 'VariableDeclaration')
            for (const d of stmt.declarations) for (const n of patternNames(d.id)) names.add(n);
        else if ((stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') && stmt.id)
            names.add(stmt.id.name);
    };
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression'
        || node.type === 'ArrowFunctionExpression') {
        for (const p of node.params) for (const n of patternNames(p)) names.add(n);
        if (node.type === 'FunctionExpression' && node.id) names.add(node.id.name);
        // `var` hoists to the function; collect it from the whole body.
        if (node.body.type === 'BlockStatement') {
            walk(node.body, (inner, anc) => {
                if (inner.type === 'VariableDeclaration' && inner.kind === 'var') {
                    const crossesFunction = anc.some((a) => a !== node.body
                        && /Function/.test(a.type));
                    if (!crossesFunction)
                        for (const d of inner.declarations) for (const n of patternNames(d.id)) names.add(n);
                }
            });
        }
    } else if (node.type === 'BlockStatement' || node.type === 'Program'
        || node.type === 'StaticBlock') {
        for (const stmt of node.body) addDecl(stmt);
    } else if (node.type === 'SwitchCase') {
        for (const stmt of node.consequent) addDecl(stmt);
    } else if (node.type === 'ForStatement' || node.type === 'ForInStatement'
        || node.type === 'ForOfStatement') {
        const init = node.init ?? node.left;
        if (init?.type === 'VariableDeclaration') addDecl(init);
    } else if (node.type === 'CatchClause' && node.param) {
        for (const n of patternNames(node.param)) names.add(n);
    }
    return names;
}

const scopeCache = new WeakMap();
function shadowed(name, ancestors) {
    // ancestors[0] is the Program; a top-level name is shadowed only by an
    // inner scope.
    for (let i = ancestors.length - 1; i >= 1; i--) {
        const a = ancestors[i];
        let names = scopeCache.get(a);
        if (!names) { names = scopeNames(a); scopeCache.set(a, names); }
        if (names.has(name)) return true;
    }
    return false;
}

// The innermost object of a member chain: `a` in `a.b[c].d`.
function memberRoot(node) {
    let n = node;
    while (n.type === 'MemberExpression') n = n.object;
    return n;
}

// How a member chain `ns.X.y` or `X.y` names a tracked binding: returns the
// local identifier for X (or for the namespace) and, through a namespace,
// the member name.
function chainTarget(node) {
    const parts = [];
    let n = node;
    while (n.type === 'MemberExpression') {
        parts.unshift(n);
        n = n.object;
    }
    if (n.type !== 'Identifier') return null;
    const first = parts[0];
    const member = first && !first.computed && first.property.type === 'Identifier'
        ? first.property.name : null;
    return { root: n.name, member, depth: parts.length };
}

function initKind(init) {
    if (!init) return null;
    switch (init.type) {
    case 'ObjectExpression': return 'object';
    case 'ArrayExpression': return 'array';
    case 'NewExpression': return init.callee.type === 'Identifier' ? `new ${init.callee.name}` : 'new';
    case 'CallExpression': return 'call';
    default: return null;
    }
}

function collectFile(file) {
    const source = readFileSync(join(JS_DIR, file), 'utf8');
    const ast = parse(source);
    const declared = new Map(); // name -> { kind, line, exported, init }
    const imports = new Map(); // local -> { from, imported } | { from, namespace: true }
    for (const stmt of ast.body) {
        let decl = stmt;
        let exported = false;
        if (stmt.type === 'ExportNamedDeclaration' && stmt.declaration) {
            decl = stmt.declaration;
            exported = true;
        }
        if (decl.type === 'VariableDeclaration') {
            for (const d of decl.declarations) {
                for (const name of patternNames(d.id)) {
                    declared.set(name, {
                        kind: decl.kind,
                        line: d.loc.start.line,
                        exported,
                        init: d.id.type === 'Identifier' ? initKind(d.init) : 'destructured',
                    });
                }
            }
        } else if ((decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') && decl.id) {
            declared.set(decl.id.name, {
                kind: decl.type === 'ClassDeclaration' ? 'class' : 'function',
                line: decl.loc.start.line,
                exported,
                init: null,
            });
        } else if (stmt.type === 'ImportDeclaration') {
            const from = stmt.source.value.replace(/^\.\//, '');
            for (const s of stmt.specifiers) {
                if (s.type === 'ImportNamespaceSpecifier')
                    imports.set(s.local.name, { from, namespace: true });
                else if (s.type === 'ImportSpecifier')
                    imports.set(s.local.name, { from, imported: s.imported.name ?? s.imported.value });
                else imports.set(s.local.name, { from, imported: 'default' });
            }
        }
        if (stmt.type === 'ExportNamedDeclaration' && !stmt.declaration) {
            for (const s of stmt.specifiers) {
                const local = declared.get(s.local.name);
                if (local) local.exported = true;
            }
        }
    }
    return { file, ast, declared, imports };
}

function recordMutation(mutations, key, how, file, line) {
    let list = mutations.get(key);
    if (!list) { list = []; mutations.set(key, list); }
    list.push({ how, file, line });
}

// Resolve `root` (a local name in `mod`) and optional namespace member to a
// declaring `file:name` key, or null when it names nothing tracked.
function resolveBinding(mod, root, member, modules) {
    if (mod.declared.has(root)) return `${mod.file}:${root}`;
    const imp = mod.imports.get(root);
    if (!imp || !modules.has(imp.from)) return null;
    const target = modules.get(imp.from);
    const name = imp.namespace ? member : imp.imported;
    if (name && target.declared.has(name)) return `${target.file}:${name}`;
    return null;
}

export function scanModuleState() {
    const files = readdirSync(JS_DIR).filter((f) => f.endsWith('.js')).sort();
    const modules = new Map(files.map((f) => [f, collectFile(f)]));
    const mutations = new Map();

    for (const mod of modules.values()) {
        walk(mod.ast, (node, ancestors) => {
            const line = node.loc.start.line;
            // Reassignment of a top-level binding (its own module only;
            // imports are read-only).
            const reassigned = (target) => {
                if (target.type === 'Identifier' && mod.declared.has(target.name)
                    && !shadowed(target.name, ancestors))
                    recordMutation(mutations, `${mod.file}:${target.name}`, 'reassigned', mod.file, line);
            };
            const memberMutated = (target, how) => {
                if (target.type !== 'MemberExpression') return;
                const chain = chainTarget(target);
                if (!chain || shadowed(chain.root, ancestors)) return;
                const viaNamespace = mod.imports.get(chain.root)?.namespace;
                if (viaNamespace && chain.depth < 2) return; // ns.X = is a TypeError
                const key = resolveBinding(mod, chain.root, chain.member, modules);
                if (key) recordMutation(mutations, key, how, mod.file, line);
            };
            if (node.type === 'AssignmentExpression') {
                if (node.left.type === 'Identifier') reassigned(node.left);
                else if (node.left.type === 'MemberExpression') memberMutated(node.left, 'member assigned');
                else for (const n of patternNames(node.left)) reassigned({ type: 'Identifier', name: n });
            } else if (node.type === 'UpdateExpression') {
                if (node.argument.type === 'Identifier') reassigned(node.argument);
                else memberMutated(node.argument, 'member updated');
            } else if (node.type === 'UnaryExpression' && node.operator === 'delete') {
                memberMutated(node.argument, 'member deleted');
            } else if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression'
                && !node.callee.computed && node.callee.property.type === 'Identifier') {
                const method = node.callee.property.name;
                if (MUTATING_METHODS.has(method)) {
                    const obj = node.callee.object;
                    if (obj.type === 'Identifier') {
                        if (!shadowed(obj.name, ancestors) && mod.declared.has(obj.name))
                            recordMutation(mutations, `${mod.file}:${obj.name}`, `.${method}()`, mod.file, line);
                        else if (!shadowed(obj.name, ancestors)) {
                            const key = resolveBinding(mod, obj.name, null, modules);
                            if (key) recordMutation(mutations, key, `.${method}()`, mod.file, line);
                        }
                    } else if (obj.type === 'MemberExpression') {
                        memberMutated(obj, `.${method}()`);
                    }
                }
                if (method === 'assign' && node.callee.object.type === 'Identifier'
                    && node.callee.object.name === 'Object' && node.arguments[0]) {
                    const first = node.arguments[0];
                    if (first.type === 'Identifier' && !shadowed(first.name, ancestors)) {
                        const key = resolveBinding(mod, first.name, null, modules);
                        if (key) recordMutation(mutations, key, 'Object.assign()', mod.file, line);
                    } else if (first.type === 'MemberExpression') {
                        memberMutated(first, 'Object.assign()');
                    }
                }
            }
        });
    }

    const found = [];
    for (const mod of modules.values()) {
        for (const [name, info] of mod.declared) {
            const key = `${mod.file}:${name}`;
            const muts = mutations.get(key) ?? [];
            let reason = null;
            if (info.kind === 'let' || info.kind === 'var') reason = info.kind;
            else if (muts.some((m) => m.how === 'reassigned')) reason = `${info.kind} reassigned`;
            else if (muts.length && (info.init || info.kind === 'function' || info.kind === 'class'))
                reason = `mutated ${info.init ?? info.kind}`;
            if (!reason) continue;
            found.push({
                key,
                file: mod.file,
                name,
                line: info.line,
                reason,
                exported: info.exported,
                mutationSites: muts.length,
                mutatedFrom: [...new Set(muts.map((m) => m.file))].sort(),
            });
        }
    }
    found.sort((a, b) => a.key.localeCompare(b.key));
    return found;
}

// Every module-level mutable binding in js/, classified as
// [category, reason]. A new binding the scan finds must be added here, and
// scripts/game-state-inventory.test.mjs pins the count of each category.
//
// "transient" in a reason means C's code sets the value before every read
// within one command, so at a command boundary it holds nothing a later
// command reads; it still needs resetting when a session starts, because a
// game can end partway through the command that set it.
export const REGISTRY = {
    // The game state root. resetGame() replaces it at each session start;
    // undo restores its contents in place (js/undo.js).
    'gstate.js:game': ['game', 'The whole game state object; everything reachable from it except HOST_FIELDS.'],

    // vision.c file statics. Reachable through liveVisionBufferViews() and
    // transparencyIndexViews(), which js/undo.js adds to its roots.
    'vision.js:viz_clear': ['game', 'vision.c viz_clear[][]: the transparency map of the current level, rebuilt by vision_reset() and edited by block_point()/unblock_point().'],
    'vision.js:left_ptrs': ['game', 'vision.c left_ptrs[][], derived with viz_clear.'],
    'vision.js:right_ptrs': ['game', 'vision.c right_ptrs[][], derived with viz_clear.'],
    'vision.js:liveVisionBuffers': ['game', 'vision.c cs_rows0/cs_rows1 and their rmin/rmax: the could-see bitmaps; game.viz_array points at one of the two.'],


    // Transient C statics, dead at every command boundary.
    'artifact.js:touch_blasted': ['session', 'artifact.c static; transient: touch_artifact() sets it and retouch_object() reads it in the same call chain.'],
    'eat.js:getobj_else': ['session', 'eat.c static; transient: floorfood() clears it at every entry.'],
    'getline.js:suppress_history': ['session', 'getline.c static; transient: both entry points set it before every use.'],
    'invent.js:safeq_xprn_ctx': ['session', 'invent.c static context; transient: set around one askchain() call.'],
    'mon.js:itermonarr': ['session', 'mon.c iterator scratch array; transient within one iteration.'],
    'mon.js:itermonsiz': ['session', 'Capacity paired with itermonarr.'],
    'pickup.js:autopickCostly': ['session', 'pickup.c static; transient: autopick() refreshes it at the start of each operation.'],
    'potion.js:drink_ok_extra': ['session', 'potion.c static; transient: each command resets it.'],
    'room_coordinates.js:is_ok_location_func': ['session', 'sp_lev.c static; transient: set and cleared around one level-creation call.'],
    'shk.js:credit_snap': ['session', 'shk.c credit_report() statics; transient: written and compared within one action (js/explode.js).'],
    'sp_lev.js:floodfillchk_match_under_typ': ['session', 'sp_lev.c static; transient: set before each flood fill.'],
    'teleport.js:in_tele_trap': ['session', 'teleport.c recursion guard; false at every boundary; NethackGame.start() resets it.'],
    'hack.js:spoteffectsStatics': ['session', 'hack.c spoteffects() recursion statics, one record per state object (WeakMap); transient.'],
    'glibc_regex.js:STATE_TABLES': ['session', 'posix/regex_internal.c dfa->state_table, one per compiled back-reference pattern (WeakMap keyed by the frozen preg), living as long as the pattern does, as in glibc; a new session compiles new patterns. Undo leaves it alone: it caches DFA states, and on 85,821 searches over 1,984 patterns repeated in varying order no answer depended on what it held.'],
    'do_name.js:nextMbufIndex': ['session', 'do_name.c nextmbuf() ring index; the ring holds immutable strings, so the index is unobservable.'],

    // Host diagnostics and process plumbing.
    'gstate.js:misuseLog': ['session', 'Argument-misuse diagnostics; runSegment() resets it.'],
    'gstate.js:recordingArgumentMisuses': ['session', 'Diagnostics mode switch set by the entry point.'],
    'jsmain.js:argumentMisuseReporter': ['session', 'Local tooling callback; the judge never sets it.'],
    'jsmain.js:queuedOutputReporter': ['session', 'Local tooling callback; the judge never sets it.'],
    'jsmain.js:rngSlicesReporter': ['session', 'Local tooling callback; the judge never sets it.'],
    'jsmain.js:segmentErrorReporter': ['session', 'Local tooling callback; the judge never sets it.'],
    'jsmain.js:terminationViolationReporter': ['session', 'Local tooling callback; the judge never sets it.'],
    'rng.js:_rngLog': ['session', 'The RNG call log the host slices into observations; undo reports rng [] and leaves it alone. initRng()/enableRngLog() replace it.'],
    'rng.js:_rngLogEnabled': ['session', 'Logging switch, set by enableRngLog() at session start.'],
    'rng.js:_termination': ['session', 'Segment termination state and its pending race waiters; resetTermination() at start.'],
    'rng.js:_queuedOutput': ['session', 'Queued-output diagnostics; resetQueuedOutput() at start.'],
    'rng.js:syncImpossible': ['constant', 'source_steps.js sync_impossible(), which that module installs once when it loads.'],

    // Caches and tables built from fixed data.
    'glyph_ids.js:SOURCE_GLYPH_NUMBER_BY_FOLDED_ID': ['constant', 'Index built once at module load from the glyph ID catalog.'],
    'tre_internal.js:RUNETYPE': ['constant', 'C-locale character class table filled at module load.'],
    'sounds.js:semap_basenames': ['constant', 'Lazily filled copy of SOUND_EFFECT_BASE_FILENAMES.'],
    'sounds.js:basenames_initialized': ['constant', 'Lazy-init flag for semap_basenames.'],
    'sp_lev.js:SPECIAL_LEVEL_LOADERS': ['constant', 'Lazily imported table of level loader modules.'],
    'const.js:gs': ['constant', 'Autotranslated symbol-set globals; the functions that write them have no callers.'],
    'const.js:gp': ['constant', 'As const.js:gs.'],
    'const.js:gr': ['constant', 'As const.js:gs.'],
    'undo.js:KIND': ['constant', 'Record kind cached per prototype; a prototype\'s kind never changes.'],
    'undo.js:KEY_LISTS': ['constant', 'Interned key lists shared by records of the same shape; a list never changes once made.'],
    'display.js:REMEMBERED_GLYPHS': ['constant', 'One frozen remembered-glyph record per glyph number; a value, identical in every game.'],
    'display.js:SHARED_PRESENTATIONS': ['constant', 'One frozen gbuf presentation per distinct content; values, identical in every game.'],
    'display.js:STATUS_OWNERS': ['constant', 'One frozen status-cell owner per distinct owner; values.'],
    'display.js:STATUS_STYLES': ['constant', 'One frozen {color, attr} per pair; values.'],
    'wintty.js:STATUS_CELLS': ['constant', 'One frozen status cell per content and shared owner; values.'],
    'livesnap_registry.js:KEYS': ['constant', 'Registry keys read once from phase2/state/nethack-5.0.0.json at module load.'],
    'livesnap_registry.js:VALUES': ['constant', 'As livesnap_registry.js:KEYS.'],
    'livesnap_registry.js:OBJECT_STATE': ['constant', 'As livesnap_registry.js:KEYS.'],
    'livesnap_registry.js:OBJECT_CONDITION': ['constant', 'As livesnap_registry.js:KEYS.'],
    'livesnap_import.js:GLYPHS': ['constant', 'Every glyph number by its Livesnap record, built once from fixed tables.'],
    'livesnap_import.js:TERRAIN': ['constant', 'Every (typ, flags) pair by its Livesnap record, built once from fixed tables.'],
    'livesnap_import.js:INDEX': ['session', 'Registry keys to C indexes for the import in progress; import_livesnap() rebuilds it at its start, since module types extend the tables.'],
    'livesnap_import.js:WRITTEN_GLYPHS': ['session', 'Glyph numbers by record as written, for the import in progress; import_livesnap() clears it at its start.'],
    'livesnap_import.js:WRITTEN_TERRAIN': ['session', 'Terrain bits by cell as written, for the import in progress; import_livesnap() clears it at its start.'],
    'livesnap_import.js:GLYPH_LIKE': ['session', 'Module type keys to their like keys, for the import in progress; import_livesnap() replaces it at its start.'],
    'livesnap_import.js:likeKeys': ['session', 'transient: expandParts() sets it and clears it in the same call.'],
};

// State the scan cannot see because it lives on instances, registered by
// hand as 'Owner#field': [category, reason, snapshot]. snapshot 'skip' means
// js/undo.js leaves the field out of every capture and restore; its
// HOST_FIELDS must list exactly these rows (HOST_FIELDS below, derived from
// them, is compared with it in the test).
export const INSTANCE_REGISTRY = {
    'game#_preNhgetchHook': ['session', 'NethackGame capture hook (a closure over the host).', 'skip'],
    'game#_animationFrameHook': ['session', 'NethackGame animation hook (a closure over the host).', 'skip'],
    'game#_undoHook': ['session', 'The host\'s answer to a history request from the \'#\' prompt (js/undo.js requestHistory()).', 'skip'],
    'game#mockStorage': ['session', 'The host storage handle (context.storage); its files outlive undo. Whether undo must roll back a file a move wrote is open.', 'skip'],
    'Terminal#_inputResolver': ['session', 'Resolver of the pending readKey(); restoring an old one would strand the parked game.', 'skip'],
    'Terminal#_inputQueue': ['session', 'Keys pushed but not yet read.', 'skip'],
    'Terminal#_activeOptions': ['session', 'Options of the pending readKey().', 'skip'],
    'Terminal#_waitEpoch': ['session', 'readKey() call counter for the parity debugger.', 'skip'],
    'Terminal#_keyHandler': ['session', 'Browser keyboard listener.', 'skip'],
    'Terminal#_keyTarget': ['session', 'Browser keyboard target.', 'skip'],
    'Terminal#_keyboardInstalled': ['session', 'Browser keyboard flag.', 'skip'],
    'Terminal#spans': ['session', 'Browser DOM cells (null headless).', 'skip'],
    'Terminal#_pre': ['session', 'Browser DOM node.', 'skip'],
    'Terminal#_canvas': ['session', 'Browser DOM node.', 'skip'],
    'Terminal#_cursorSpan': ['session', 'Browser DOM node.', 'skip'],
    'Terminal#container': ['session', 'Browser DOM node.', 'skip'],
    'GameDisplay#keyMapper': ['session', 'Host key mapper callback.', 'skip'],
    'GameDisplay#onInterrupt': ['session', 'Host Ctrl-C callback.', 'skip'],
    'GameDisplay#onEmptyQueue': ['session', 'Host end-of-replay callback.', 'skip'],
    'Terminal#grid': ['game', 'The 24x80 screen cells; later output draws over them, so undo restores them.', 'capture'],
    'GameDisplay#nomuxRaw': ['game', 'Recorder patch 006 raw-print cursor; selects the reported cursor.', 'capture'],
    'GameDisplay#toplin': ['game', 'tty message-line state.', 'capture'],
    'NethackGame#_screens': ['session', 'Per-boundary screen stream for runSegment(); grows without bound.', 'host'],
    'NethackGame#_cursors': ['session', 'Per-boundary cursor stream; grows without bound.', 'host'],
    'NethackGame#_rngSlices': ['session', 'Per-boundary RNG slices; grows without bound.', 'host'],
    'NethackGame#_animFramesByStep': ['session', 'Per-boundary animation frames; grows without bound.', 'host'],
    'NethackGame#_pendingAnimFrames': ['session', 'Frames since the last boundary.', 'host'],
    'NethackGame#_lastRngIdx': ['session', 'RNG log index of the last boundary.', 'host'],
};

// Per owner, the fields js/undo.js must leave out.
export const HOST_FIELDS = (() => {
    const out = { game: [], Terminal: [], GameDisplay: [] };
    for (const [key, [, , snapshot]] of Object.entries(INSTANCE_REGISTRY)) {
        if (snapshot !== 'skip') continue;
        const [owner, field] = key.split('#');
        out[owner].push(field);
    }
    return out;
})();

function report(found) {
    const byCategory = {};
    for (const entry of found) {
        const reg = REGISTRY[entry.key];
        const cat = reg?.[0] ?? 'UNREGISTERED';
        byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    }
    return byCategory;
}

if (process.argv[1] === SCRIPT_PATH) {
    const found = scanModuleState();
    if (process.argv.includes('--json')) {
        console.log(JSON.stringify(found.map((e) => ({
            ...e, category: REGISTRY[e.key]?.[0] ?? null, note: REGISTRY[e.key]?.[1] ?? null,
        })), null, 2));
    } else {
        for (const e of found) {
            const reg = REGISTRY[e.key];
            console.log(`${(reg?.[0] ?? '??').padEnd(8)} ${e.key}:${e.line}  [${e.reason}; ${e.mutationSites} sites from ${e.mutatedFrom.join(',') || '-'}]`);
        }
        console.log(JSON.stringify(report(found)));
    }
}
