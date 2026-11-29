// The reason for every C call the port skips.
//
// A note_unported('<file>.c <function>') call in js/ stands for a C call the
// port does not make, and a note_unported('API.md <operation>') call for a
// part of a Phase II extension API operation the host does not build
// (js/unported.js). SKIPPED_CALL_REASONS gives each label
// its pinned number of calls and the reason they are skipped;
// scripts/skipped-call-reasons.test.mjs fails when js/ uses a label the
// registry lacks, when a label's calls differ from its pin in either
// direction, and when an entry has no reason or names a label js/ no longer
// uses. Lower a pin when you wire a call; a new call needs the real port, or
// a raised pin, or a new entry with its reason.
//
// Calls are found in each file's syntax tree, so the definition, comments and
// strings are not calls. A call's label is the '<file>.c <function>' prefix of
// its argument: a string, the first part of a template, or each arm of a
// conditional. A call whose argument can name two labels counts under each.
//
// The work log imports skippedCallsWithoutReason() from this file at
// origin/main, so the module does nothing but define on import.
//
//   node scripts/skipped-call-reasons.mjs          print the summary
//   node scripts/skipped-call-reasons.mjs --json   print it as JSON
//   node scripts/skipped-call-reasons.mjs --sites  print each call's site and label

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'acorn';

const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const JS_ROOT = join(PROJECT_ROOT, 'js');

// A label names the C file and the function whose call is skipped, or, for
// the Phase II extension host, which has no C source, the
// phase2/extensions/API.md operation whose part is not built
// ('API.md permuteRectangles').
const LABEL = /^([A-Za-z0-9_-]+\.c) ([A-Za-z_]\w*)|^(API\.md) ([A-Za-z_][\w.]*)/u;
// A skipped impossible() or panic() is an internal-error report.
const INTERNAL_ERROR = /^[\w-]+\.c (?:impossible|panic)$/u;

// Port code calls impossible() and panic() where C does. The markers that
// remain are the sites scripts/impossible-sites.test.mjs lists, each with
// its reason, and js/shknam.js shkname()'s panic();
// scripts/c-diagnostic-markers.test.mjs requires every ported function to
// port or mark each such call in its C function.
const LISTED_SITE = 'an internal-error report at a site that '
    + 'scripts/impossible-sites.test.mjs or scripts/note-unported-stale.test.mjs '
    + 'lists with its reason';

// Each label's pinned call count and reason. The reasons for the calls that
// are not internal-error reports restate the comment at each call site.
export const SKIPPED_CALL_REASONS = new Map([
    ['pline.c impossible', { count: 7, reason: LISTED_SITE }],
    // js/extension_api.js getmap(): nhl_getmap()'s per-square flags for
    // altars, thrones, trees, fountains and sinks; Quendor reads none of them.
    ['nhlua.c nhl_getmap', { count: 1, reason: 'the getmap flags for altars, thrones, '
        + 'trees, fountains and sinks are not built; the supplied Quendor module reads none' }],
    // js/extension_permute.js: a permuted rectangle that holds a split trap,
    // a teleport destination or launch point, or an ice-melt timer.
    ['API.md permuteRectangles', { count: 2, reason: 'moving split traps, teleport '
        + 'endpoints and ice-melt timers with a permuted rectangle is not built; no '
        + 'Quendor rectangle holds one in the worked example' }],
    // js/extension_api.js reflect(): a reflection drawn while the hero
    // hallucinates.
    ['API.md api.map.reflect', { count: 1, reason: 'hallucinated reflections are not '
        + 'built; the reflection is drawn as when the hero sees normally' }],
    ['end.c panic', { count: 1, reason: LISTED_SITE }],
    // js/files.js: a playground file other than the config file, or a name
    // outside the playground or HOME.
    ['files.c fopen_wizkit_file', { count: 2, reason: 'the port has no copy of a host wizkit '
        + 'file\'s bytes, other than the config file the segment supplies' }],
    // js/nhlua.js: a directory, a file the game wrote, or the nethack and
    // recover programs.
    ['nhlua.c nhl_loadlua', { count: 1, reason: 'C would load a host file whose bytes the '
        + 'port does not have' }],
    // js/read.js seffect_mail().
    ['mail.c readmail', { count: 1, reason: 'C runs the host\'s mail reader on the host\'s '
        + 'mailbox, whose output the judge\'s host need not reproduce' }],
    // js/wizcmds.js wiz_fuzzer().
    ['wizcmds.c wiz_fuzzer', { count: 1, reason: 'the fuzz-testing branches are not all '
        + 'ported, so the port does not enter fuzzer mode' }],
    // js/end.js done() and js/cmd.js yn_function().
    ['files.c paniclog', { count: 2, reason: 'C appends to a host log file that a game cannot '
        + 'see, and discards the result' }],
    // js/files.js plname_from_file(), for the save file a restore in progress
    // has made unreadable (unixmain.c:246).
    ['files.c docompress_file', { count: 1, reason: 'C forks the host\'s compressor on a file '
        + 'it cannot read; the child fails in the forked game process and the parent shows a '
        + '--More--, which depends on the process\'s uid and on what the child writes' }],
]);

const isMarker = (node) => node.type === 'CallExpression'
    && node.callee.type === 'Identifier' && node.callee.name === 'note_unported';

function children(node) {
    return Object.entries(node).filter(([key]) => key !== 'type')
        .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
        .filter((value) => value && typeof value.type === 'string');
}

function walk(node, visit) {
    visit(node);
    for (const child of children(node)) walk(child, visit);
}

// The texts an argument can start with, or null for a form that has none.
function labelTexts(arg) {
    if (arg?.type === 'Literal' && typeof arg.value === 'string') return [arg.value];
    if (arg?.type === 'TemplateLiteral') return [arg.quasis[0].value.cooked ?? ''];
    if (arg?.type === 'ConditionalExpression') {
        const arms = [labelTexts(arg.consequent), labelTexts(arg.alternate)];
        return arms.includes(null) ? null : arms.flat();
    }
    return null;
}

// Each note_unported() call in `jsFiles`, an array of { path, source }, as
// { site, labels }: `labels` holds the distinct labels its argument can name,
// or is null when its argument is not a label.
export function skippedCalls(jsFiles) {
    const calls = [];
    for (const { path, source } of jsFiles) {
        // A file that never spells the name cannot call it.
        if (!source.includes('note_unported')) continue;
        const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
        walk(ast, (node) => {
            if (!isMarker(node)) return;
            const texts = labelTexts(node.arguments[0]);
            const labels = texts?.map((text) => LABEL.exec(text))
                .map((m) => m && (m[1] ? `${m[1]} ${m[2]}` : `${m[3]} ${m[4]}`));
            calls.push({
                site: `${path}:${node.loc.start.line}`,
                labels: labels && !labels.includes(null) ? [...new Set(labels)] : null,
            });
        });
    }
    return calls;
}

// Every .js file under `jsRoot`, as { path, source } with `path` relative to
// the project root, in path order.
export function readJsFiles(jsRoot = JS_ROOT) {
    return readdirSync(jsRoot, { recursive: true }).filter((name) => name.endsWith('.js')).sort()
        .map((name) => join(jsRoot, name))
        .map((file) => ({ path: relative(PROJECT_ROOT, file), source: readFileSync(file, 'utf8') }));
}

// The sites of each label's calls in `calls` (from skippedCalls()), and the
// sites of calls whose argument is not a label.
export function callsByLabel(calls) {
    const byLabel = new Map();
    const unlabelled = [];
    for (const { site, labels } of calls) {
        if (!labels) unlabelled.push(site);
        for (const label of labels ?? []) {
            if (!byLabel.has(label)) byLabel.set(label, []);
            byLabel.get(label).push(site);
        }
    }
    return { byLabel, unlabelled };
}

// The number of skipped C calls in `jsFiles` (as readJsFiles() returns) with
// no recorded reason, and a summary of the skips that have one. A call has
// no reason when its argument is not a label or names a label the registry
// lacks; so does each call of a label beyond its pin.
export function skippedCallsWithoutReason(jsFiles, registry = SKIPPED_CALL_REASONS) {
    const calls = skippedCalls(jsFiles);
    const { byLabel } = callsByLabel(calls);
    let count = calls.filter(({ labels }) => !labels
        || labels.some((label) => !registry.get(label)?.reason)).length;
    const internalErrors = { calls: 0, reason: LISTED_SITE, labels: {} };
    const other = [];
    for (const [label, { count: pinned, reason }] of registry) {
        if (!reason) continue;
        const sites = byLabel.get(label) ?? [];
        count += Math.max(0, sites.length - pinned);
        if (INTERNAL_ERROR.test(label)) internalErrors.labels[label] = sites.length;
        else other.push({ label, calls: sites.length, reason, sites });
    }
    internalErrors.calls = calls.filter(({ labels }) => labels?.length
        && labels.every((label) => INTERNAL_ERROR.test(label) && registry.get(label)?.reason)).length;
    return { count, calls: calls.length, internalErrors, other };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const jsFiles = readJsFiles();
    const summary = skippedCallsWithoutReason(jsFiles);
    if (process.argv.includes('--sites')) {
        for (const { site, labels } of skippedCalls(jsFiles))
            console.log(`${site} ${labels ? labels.join(' | ') : '(no label)'}`);
    } else if (process.argv.includes('--json')) {
        console.log(JSON.stringify(summary, null, 2));
    } else {
        console.log(`${summary.count} of ${summary.calls} skipped C calls have no recorded reason`);
        console.log(`${summary.internalErrors.calls} internal-error reports: ${summary.internalErrors.reason}`);
        for (const { label, calls, reason } of summary.other) console.log(`${calls} ${label}: ${reason}`);
    }
}
