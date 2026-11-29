// Cover js/extensions.js's module loader: the listing's checks of a
// config.jsModules record and its module.json (phase2/extensions/API.md,
// "Module identity and loading"), the in-memory import of a module tree,
// the `mods` option and the hook loop rules. Recorded play
// (scripts/phase2-replay.mjs --example) checks a Quendor game itself.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
    ExtensionModuleError,
    check_saved_modules,
    default_enabled_ids,
    extension_hook,
    import_module_tree,
    list_extension_modules,
    module_specifiers,
    module_tree_urls,
    parse_mods_option,
} from '../js/extensions.js';

// A kit module as the judge passes it: module.json and every .mjs file.
function kitModule(id) {
    const root = new URL(`../phase2/extensions/${id}/`, import.meta.url);
    const files = {};
    const walk = (url, prefix) => {
        for (const item of readdirSync(url, { withFileTypes: true })) {
            const rel = `${prefix}${item.name}`;
            if (item.isDirectory()) walk(new URL(`${item.name}/`, url), `${rel}/`);
            else if (item.name.endsWith('.mjs') || rel === 'module.json')
                files[rel] = readFileSync(new URL(item.name, url), 'utf8');
        }
    };
    walk(root, '');
    return { id, entry: 'index.mjs', files };
}

// A small synthetic module tree, so the tests do not depend on Quendor's
// contents: an entry importing a sibling and a nested file, with a
// specifier-like string in a comment, a string and a template literal that
// must not be taken for imports. `version` 3 and the description are
// arbitrary valid values; `replaces` is omitted, the module adding no
// branch.
function syntheticModule(overrides = {}, listing = {}) {
    const moduleJson = {
        id: 'sample', version: 3, name: 'Sample', description: 'A test module.',
        defaultEnabled: false, entry: 'main.mjs', ...listing,
    };
    return {
        id: 'sample',
        entry: 'main.mjs',
        files: {
            'module.json': JSON.stringify(moduleJson),
            'main.mjs': [
                "import { part } from './lib/part.mjs';",
                "// import { nothing } from './missing.mjs';",
                "const text = \"from './missing.mjs'\";",
                'const tmpl = `${text} from \'./missing.mjs\'`;',
                'const ratio = 4 / 2 / 1;',
                "export const content = { namespace: 'sample', objects: [], monsters: [] };",
                'export function install(api) { api.state.set("ready", part + ratio); }',
                'export const sizes = [text.length, tmpl.length];',
            ].join('\n'),
            'lib/part.mjs': "export { leaf as part } from '../leaf.mjs';",
            'leaf.mjs': 'export const leaf = 40;',
        },
        ...overrides,
    };
}

function refusal(pattern) {
    return (error) => error instanceof ExtensionModuleError && pattern.test(error.message);
}

test('the kit modules list from their module.json without running code', () => {
    const listing = list_extension_modules([kitModule('quendor'), kitModule('frobozz')]);
    // module.json values: Quendor is version 5 and replaces Sokoban;
    // Frobozz is version 1 and replaces nothing. Neither is on by default.
    assert.deepEqual(listing.map(({ id, version, name, replaces, defaultEnabled }) =>
        ({ id, version, name, replaces, defaultEnabled })), [
        { id: 'quendor', version: 5, name: 'Quendor', replaces: 'sokoban', defaultEnabled: false },
        { id: 'frobozz', version: 1, name: 'Frobozz', replaces: null, defaultEnabled: false },
    ]);
    assert.deepEqual(default_enabled_ids(listing), []);
    // No config.jsModules at all is an empty listing, not an error.
    assert.deepEqual(list_extension_modules(undefined), []);
});

test('a record or module.json that breaks a rule is refused, naming the module and the rule', () => {
    // Each case breaks exactly one rule of API.md's listing.
    const cases = [
        [{ ...syntheticModule(), extra: 1 }, /exactly the fields id, entry and files/],
        [syntheticModule({ id: 'Sample' }), /its id must match/],
        [syntheticModule({ entry: '../main.mjs' }), /entry must be a module-tree/],
        [syntheticModule({ entry: 'other.mjs' }), /lack its entry "other.mjs"/],
        [syntheticModule({ files: { 'main.mjs': '' } }), /its files lack module.json/],
        [syntheticModule({}, { id: 'other' }), /not the record's id/],
        [syntheticModule({}, { version: 0 }), /"version" must be a positive integer/],
        [syntheticModule({}, { version: 2.5 }), /"version" must be a positive integer/],
        // 61 characters: one over the name limit.
        [syntheticModule({}, { name: 'n'.repeat(61) }), /"name" must be 1 to 60/],
        // 161 characters: one over the description limit.
        [syntheticModule({}, { description: 'd'.repeat(161) }), /"description" must be 0 to 160/],
        [syntheticModule({}, { defaultEnabled: 'yes' }), /"defaultEnabled" must be true or false/],
        [syntheticModule({}, { author: 'me' }), /field "author" the listing does not allow/],
        [syntheticModule({}, { replaces: 'castle' }), /names no replaceable branch/],
        // A replaceable branch this host does not support.
        [syntheticModule({}, { replaces: 'mines' }), /cannot replace the branch "mines"/],
        [syntheticModule({}, { adds: 'unconnected' }), /added unconnected branch/],
        [syntheticModule({}, { replaces: 'sokoban', adds: 'unconnected' }), /both "replaces" and "adds"/],
    ];
    for (const [record, rule] of cases) {
        assert.throws(() => list_extension_modules([record]), (error) => refusal(rule)(error)
            && error.message.startsWith(`extension module ${JSON.stringify(record.id)}:`),
        `${rule}`);
    }
    // module.json that is not JSON.
    const broken = syntheticModule();
    broken.files = { ...broken.files, 'module.json': '{ id: sample' };
    assert.throws(() => list_extension_modules([broken]), refusal(/module.json is not JSON/));
    // A file path with a '..' component.
    const escaping = syntheticModule();
    escaping.files = { ...escaping.files, '../x.mjs': '' };
    assert.throws(() => list_extension_modules([escaping]), refusal(/neither module.json nor/));
    // Two records with one id.
    assert.throws(() => list_extension_modules([syntheticModule(), syntheticModule()]),
        refusal(/share this id/));
});

test('module_specifiers finds imports and skips comments, strings and templates', () => {
    const { files } = syntheticModule();
    const found = module_specifiers(files['main.mjs']).map((s) => s.text);
    // Only the real import; the commented, quoted and templated
    // './missing.mjs' are not imports, and `4 / 2 / 1` is division.
    assert.deepEqual(found, ['./lib/part.mjs']);
    assert.deepEqual(module_specifiers(files['lib/part.mjs']).map((s) => s.text),
        ['../leaf.mjs']);
    // A multi-line import, as Quendor's levels/sliding_maze.mjs has, and a
    // regular expression holding a quote.
    const source = "import {\n  a,\n  b,\n} from './x.mjs';\nconst r = /'/g;\nimport('./y.mjs');";
    assert.deepEqual(module_specifiers(source).map((s) => s.text), ['./x.mjs', './y.mjs']);
});

test('a module tree imports in memory, each file as a data: URL', async () => {
    const [listing] = list_extension_modules([syntheticModule()]);
    const urls = module_tree_urls(listing);
    // Every reachable file, and only those, gets a URL.
    assert.deepEqual([...urls.keys()].sort(), ['leaf.mjs', 'lib/part.mjs', 'main.mjs']);
    for (const url of urls.values()) assert.match(url, /^data:text\/javascript;charset=utf-8,/);
    const namespace = await import_module_tree(listing);
    assert.equal(typeof namespace.install, 'function');
    const stored = {};
    namespace.install({ state: { set: (key, value) => { stored[key] = value; } } });
    // part is leaf's 40, plus 4 / 2 / 1 = 2.
    assert.deepEqual(stored, { ready: 42 });
    // The same bytes give the same URL, so a second import reuses the
    // engine's cached instance rather than growing the heap.
    assert.equal(await import_module_tree(listing), namespace);
});

test('an import that leaves the tree, names no file or closes a cycle refuses the module', () => {
    const outside = syntheticModule();
    outside.files = { ...outside.files, 'leaf.mjs': "import fs from 'node:fs'; export const leaf = fs;" };
    assert.throws(() => module_tree_urls(list_extension_modules([outside])[0]),
        refusal(/imports "node:fs", which is not a file of its module tree/));
    const missing = syntheticModule();
    missing.files = { ...missing.files, 'leaf.mjs': "export * from './gone.mjs';" };
    assert.throws(() => module_tree_urls(list_extension_modules([missing])[0]),
        refusal(/imports ".\/gone.mjs"/));
    const cycle = syntheticModule();
    cycle.files = { ...cycle.files, 'leaf.mjs': "import './main.mjs'; export const leaf = 1;" };
    assert.throws(() => module_tree_urls(list_extension_modules([cycle])[0]),
        refusal(/closes a cycle/));
});

test('a disabled module is listed but never imported', () => {
    // Its entry would throw if it ran; listing it reads module.json only.
    const record = syntheticModule();
    record.files = { ...record.files, 'main.mjs': 'throw new Error("ran");' };
    const listing = list_extension_modules([record]);
    assert.equal(listing.length, 1);
    assert.deepEqual(default_enabled_ids(listing), []);
});

test('the mods option enables exactly the modules it lists', () => {
    const second = syntheticModule({ id: 'second' }, { id: 'second', replaces: 'sokoban' });
    const listing = list_extension_modules([kitModule('quendor'), kitModule('frobozz'), second]);
    // Ids compare without regard to case, '+' and spaces separate them, and
    // the result keeps installed order.
    assert.deepEqual(parse_mods_option('Frobozz + QUENDOR', false, listing),
        { enabled: ['quendor', 'frobozz'], errors: [] });
    assert.deepEqual(parse_mods_option('none', false, listing), { enabled: [], errors: [] });
    // !mods and an empty value give the default selection.
    assert.deepEqual(parse_mods_option('quendor', true, listing), { enabled: null, errors: [] });
    assert.deepEqual(parse_mods_option('', false, listing), { enabled: null, errors: [] });
    // A display name is not an id; the rest of the list applies.
    assert.deepEqual(parse_mods_option('Sample frobozz', false, listing),
        { enabled: ['frobozz'], errors: ["mods: no extension named 'Sample'"] });
    // Two Sokoban replacements: the first listed stays.
    assert.deepEqual(parse_mods_option('second quendor', false, listing), {
        enabled: ['second'],
        errors: ["mods: 'quendor' replaces the same branch as 'second'"],
    });
});

test('a saved game must name configured modules with the same bytes', () => {
    const listing = list_extension_modules([kitModule('quendor'), kitModule('frobozz')]);
    const [quendor] = listing;
    check_saved_modules([quendor.record], listing);
    const edited = { ...quendor.record, files: { ...quendor.record.files, 'index.mjs': '' } };
    assert.throws(() => check_saved_modules([edited], listing), refusal(/files differ/));
    // The configured order must hold: Frobozz before Quendor is refused.
    assert.throws(() => check_saved_modules([listing[1].record, quendor.record], listing),
        refusal(/not configured, in this order/));
});

test('each hook ends its loop by its own rule', async () => {
    const calls = [];
    const state = {};
    Object.defineProperty(state, 'extensionRuntime', { value: { listeners: {
        // An admission hook stops at the first false.
        hero_step: [() => { calls.push('a'); return true; }, () => { calls.push('b'); return false; },
            () => { calls.push('c'); }],
        // A first-true hook passes a false on.
        chat: [() => { calls.push('d'); return false; }, () => { calls.push('e'); return true; }],
        // Every end_turn listener runs, each on its own payload copy.
        end_turn: [(event) => { event.timeSpent = 'changed'; }, (event) => { calls.push(event.timeSpent); }],
    } } });
    assert.equal(await extension_hook('hero_step', { from: { x: 1, y: 1 } }, state), false);
    assert.equal(await extension_hook('chat', { mid: 1 }, state), true);
    assert.equal(await extension_hook('end_turn', { timeSpent: true }, state), undefined);
    assert.deepEqual(calls, ['a', 'b', 'd', 'e', true]);
});
