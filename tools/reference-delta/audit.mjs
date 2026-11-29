#!/usr/bin/env node

// Reference-delta audit: did the port absorb every C change between the
// Phase I reference (NetHack 5.0.0, 16ff59115) and the Phase II reference
// (f08b2abe)? See tools/reference-delta/README.md.
//
//   node tools/reference-delta/audit.mjs            rewrite audit.txt
//   node tools/reference-delta/audit.mjs --check    fail if audit.txt is stale
//   node tools/reference-delta/audit.mjs --json     every unit as JSON

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

import { blankCommentsAndStrings } from '../../scripts/check-namespace-members.mjs';
import { cRefNames } from '../../scripts/c-function-map.mjs';
import { requireCompiler } from '../../scripts/recorder-headers.mjs';
import { VERDICTS } from './verdicts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const UPSTREAM = join(ROOT, 'nethack-c', 'upstream');
const OUTPUT = join(HERE, 'audit.txt');

export const OLD = '16ff59115315917b93185d026aeefea06db9b0f4';
export const NEW = 'f08b2abe387955a52602b0e2e9495f402bd9b703';
// The port's Phase I freeze. A JS line whose last change is a commit after
// this one counts as Phase II work.
export const BASE = '1d9090a0b2a217932c32bb0ed9bde36c33c5149b';
const PATHS = ['src', 'include', 'dat', 'win/tty'];

export const CLASSES = Object.freeze({
    ported: 'ported',
    byDesign: 'no JS counterpart by design',
    skipped: 'skipped with a recorded reason',
    missing: 'missing',
});

function run(cmd, args, cwd = ROOT) {
    const r = spawnSync(cmd, args, { cwd, encoding: 'latin1', maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr}`);
    return r.stdout;
}
const git = (args, cwd = ROOT) => run('git', args, cwd);
const show = (rev, path) => git(['show', `${rev}:${path}`], UPSTREAM);

// ------------------------------------------------------------ the diff

/** Each changed file's -U0 hunks: `{ path, hunks: [{ old: [[line, text]], new: [...] }] }`. */
export function parseDiff(text) {
    const files = [];
    let file = null;
    let hunk = null;
    let oldLine = 0;
    let newLine = 0;
    for (const line of text.split('\n')) {
        if (line.startsWith('diff --git ')) {
            file = { path: /^diff --git a\/(\S+) b\//u.exec(line)[1], hunks: [], added: false };
            files.push(file);
            hunk = null;
        } else if (!file) {
            continue;
        } else if (line.startsWith('new file mode')) {
            file.added = true;
        } else if (line.startsWith('@@')) {
            const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(line);
            oldLine = Number(m[1]) - (m[2] === '0' ? -1 : 0);
            newLine = Number(m[3]) - (m[4] === '0' ? -1 : 0);
            hunk = { header: line.replace(/^(@@[^@]*@@).*/u, '$1'), old: [], new: [] };
            file.hunks.push(hunk);
        } else if (hunk && line.startsWith('-') && !line.startsWith('---')) {
            hunk.old.push([oldLine++, line.slice(1)]);
        } else if (hunk && line.startsWith('+') && !line.startsWith('+++')) {
            hunk.new.push([newLine++, line.slice(1)]);
        }
    }
    return files;
}

// ------------------------------------------------------------ C attribution

const C_DEFINITION = /^([A-Za-z_][A-Za-z0-9_]*)\(/u;

/**
 * Where each line of a C source or header belongs: an array, indexed by
 * 1-based line, of `{ kind, name }`. Kinds: function (a definition, from
 * its return type to its closing brace), macro (#define), directive (other
 * preprocessor lines), declaration (a file-scope statement: a table, struct,
 * prototype or variable, named by the identifier it declares), comment
 * (lines that are only comments or blank), header (the comment block that
 * opens the file).
 */
export function cLineUnits(text) {
    const blanked = blankCommentsAndStrings(text);
    const lines = blanked.split('\n');
    const raw = text.split('\n');
    const units = new Array(lines.length + 1).fill(null);
    // The header: leading lines that hold only comments.
    let h = 0;
    while (h < lines.length && lines[h].trim() === '' && raw[h].trim() !== '') units[++h] = { kind: 'header', name: '(header comment)' };
    // Functions: a name at column 0 followed by a parameter list and a body.
    const isDirective = (i) => /^\s*#/u.test(lines[i]);
    const continued = (i) => i > 0 && /\\\s*$/u.test(raw[i - 1]) && units[i]?.kind !== 'function';
    for (let i = 0; i < lines.length; i++) {
        const m = C_DEFINITION.exec(lines[i]);
        if (!m || isDirective(i)) continue;
        // Find the end of the parameter list, then require a '{' before any ';'.
        let depth = 0;
        let j = i;
        let col = m[0].length - 1;
        let closed = false;
        for (; j < lines.length && !closed; j++, col = 0) {
            for (; col < lines[j].length; col++) {
                const ch = lines[j][col];
                if (ch === '(') depth++;
                else if (ch === ')' && --depth === 0) { closed = true; col++; break; }
            }
            if (closed) break;
        }
        if (!closed) continue;
        // Between ')' and '{': nothing, old-style parameter declarations, or
        // directives (alternate signatures under #if).
        let k = j;
        let c = col;
        let body = null;
        let ok = true;
        let between = '';
        for (; k < lines.length && body === null; k++, c = 0) {
            if (k > j && isDirective(k)) continue;
            for (; c < lines[k].length; c++) {
                const ch = lines[k][c];
                if (ch === '{') { body = [k, c]; break; }
                between += ch;
            }
            if (body) break;
        }
        between = between.trim();
        if (!body) continue;
        if (between !== '' && !/^[\w\s*,;[\]]+;$/u.test(between)
            && !/^[A-Za-z_]\w*\([^(){};]*\)$/u.test(between)) ok = false;
        if (!ok) continue;
        // Match the body's braces, skipping directive lines.
        let d = 0;
        let end = null;
        for (let r = body[0], cc = body[1]; r < lines.length && end === null; r++, cc = 0) {
            if (r > body[0] && isDirective(r)) continue;
            for (; cc < lines[r].length; cc++) {
                const ch = lines[r][cc];
                if (ch === '{') d++;
                else if (ch === '}' && --d === 0) { end = r; break; }
            }
        }
        if (end === null) continue;
        // The return type: up to two lines directly above the name.
        let start = i;
        for (let up = 1; up <= 2 && i - up >= 0; up++) {
            const prev = lines[i - up];
            if (prev.trim() === '' || isDirective(i - up) || /[;{}]\s*$/u.test(prev)) break;
            if (!/^[A-Za-z_][\w\s*()]*$/u.test(prev.trim())) break;
            start = i - up;
        }
        for (let r = start; r <= end; r++) units[r + 1] = { kind: 'function', name: m[1] };
        i = end;
    }
    // Everything else at file scope.
    let stmt = null; // { lines: [], head: '' , depth }
    let depth = 0;
    const finish = () => {
        if (!stmt) return;
        const { name, kind } = declarationName(stmt.head);
        for (const r of stmt.lines) units[r] = { kind, name };
        stmt = null;
    };
    for (let i = 0; i < lines.length; i++) {
        const lineNo = i + 1;
        if (units[lineNo]) { if (units[lineNo].kind === 'function') finish(); continue; }
        if (isDirective(i) || continued(i)) {
            if (continued(i) && units[i]) { units[lineNo] = units[i]; continue; }
            const def = /^\s*#\s*define\s+([A-Za-z_]\w*)/u.exec(lines[i]);
            units[lineNo] = def ? { kind: 'macro', name: def[1] } : { kind: 'directive', name: '(preprocessor)' };
            continue;
        }
        const code = lines[i];
        if (code.trim() === '' && !stmt) { units[lineNo] = { kind: 'comment', name: '(comment)' }; continue; }
        if (!stmt) stmt = { lines: [], head: '' };
        stmt.lines.push(lineNo);
        for (const ch of code) {
            if (depth === 0 && ch !== '{' && ch !== ';') stmt.head += ch;
            if (ch === '{' || ch === '(') depth++;
            else if (ch === '}' || ch === ')') depth--;
            else if (ch === ';' && depth === 0) { finish(); if (ch === ';') break; }
            if (ch === '{' && depth === 1) stmt.head += '{';
        }
        if (stmt) stmt.head += ' ';
    }
    finish();
    return units;
}

/**
 * The identifier a file-scope declaration's head declares, and whether it is
 * a prototype (a function declared without a body) or another declaration.
 */
function declarationName(head) {
    let h = head.replace(/\{.*$/su, ' {').replace(/\s+/gu, ' ').trim();
    const tag = /^(?:typedef\s+)?(struct|union|enum)\s+([A-Za-z_]\w*)\s*\{/u.exec(h);
    if (tag) return { kind: 'declaration', name: `${tag[1]} ${tag[2]}` };
    const initialized = /[={]/u.test(h);
    h = h.replace(/=.*$/u, '').replace(/\[[^\]]*\]/gu, '');
    // A prototype: the name before the first '(' of a statement with no
    // initializer or body. A pointer to a function, `int (*name)(...)`, is
    // a variable.
    const pointer = /\(\s*\*\s*([A-Za-z_]\w*)\s*\)/u.exec(h);
    if (pointer) return { kind: 'declaration', name: pointer[1] };
    const proto = /([A-Za-z_]\w*)\s*\(/u.exec(h);
    if (proto && !initialized) return { kind: 'prototype', name: proto[1] };
    const ids = h.match(/[A-Za-z_]\w*/gu);
    return { kind: 'declaration', name: ids ? ids.at(-1) : '(file scope)' };
}

// ------------------------------------------------------------ other files

function scriptLineUnits(text, path) {
    const lines = text.split('\n');
    const units = new Array(lines.length + 1).fill(null);
    const comment = path.endsWith('.lua') ? /^\s*--/u : /^\s*#/u;
    let i = 0;
    while (i < lines.length && comment.test(lines[i])) { units[i + 1] = { kind: 'header', name: '(header comment)' }; i++; }
    const program = path.endsWith('.lua') ? `${basename(path)}` : `${basename(path)}`;
    for (; i < lines.length; i++) units[i + 1] = { kind: path.endsWith('.lua') ? 'lua' : 'data', name: program };
    return units;
}

/**
 * Each line's code once comments are dropped, for a whole file (a C
 * comment can span lines). Strings stay, so a changed message is code.
 */
export function codeLines(text, path) {
    if (path.endsWith('.lua')) return text.split('\n').map((l) => l.replace(/--.*$/u, ''));
    if (!/\.[ch]$/u.test(path)) return text.split('\n').map((l) => l.replace(/^\s*#.*$/u, ''));
    let out = '';
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        const next = text[i + 1];
        if (ch === '/' && next === '*') {
            const end = text.indexOf('*/', i + 2);
            const stop = end === -1 ? text.length : end + 2;
            out += text.slice(i, stop).replace(/[^\n]/gu, ' ');
            i = stop;
        } else if (ch === '/' && next === '/') {
            let stop = text.indexOf('\n', i);
            if (stop === -1) stop = text.length;
            out += ' '.repeat(stop - i);
            i = stop;
        } else if (ch === '"' || ch === '\'') {
            let j = i + 1;
            while (j < text.length && text[j] !== ch && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
            out += text.slice(i, j + 1);
            i = j + 1;
        } else {
            out += ch;
            i++;
        }
    }
    return out.split('\n');
}

// ------------------------------------------------------------ compiled lines

/**
 * For one tree (the files of `rev` under nethack-c/upstream), which lines of
 * each C source and header the Unix tty build compiles. Every src/*.c and
 * win/tty/*.c is preprocessed with -dD against that tree's own include/ and
 * Lua's headers. A line counts as compiled when the output keeps a token or
 * a #define from it. Returns { lines: Map(path -> Set), headers: Set }.
 */
async function compiledLines(rev, compiler) {
    const dir = mkdtempSync(join(tmpdir(), 'reference-delta-'));
    try {
        const tar = spawnSync('sh', ['-c', `git archive ${rev} src include win/tty | tar -x -C '${dir}'`], { cwd: UPSTREAM });
        if (tar.status !== 0) throw new Error(`git archive ${rev} failed: ${tar.stderr}`);
        // 5.0.0 generated include/nhlua.h at build time; f08b2abe tracks it.
        // Supply the checked-out copy of any header the tree lacks.
        for (const h of readdirSync(join(UPSTREAM, 'include')))
            if (!existsSync(join(dir, 'include', h))) cpSync(join(UPSTREAM, 'include', h), join(dir, 'include', h));
        const lua = join(UPSTREAM, 'nhlua', 'lua', 'src');
        const luaDir = join(dir, 'lua');
        mkdirSync(luaDir);
        for (const h of readdirSync(lua).filter((n) => n.endsWith('.h'))) cpSync(join(lua, h), join(luaDir, h));
        const sources = [
            ...readdirSync(join(dir, 'src')).filter((n) => n.endsWith('.c')).map((n) => `src/${n}`),
            ...readdirSync(join(dir, 'win/tty')).filter((n) => n.endsWith('.c')).map((n) => `win/tty/${n}`),
        ];
        const lines = new Map();
        const headers = new Set();
        const one = (source) => new Promise((resolve, reject) => {
            const child = spawn(compiler, ['-E', '-dD', '-Iinclude', '-Ilua', '-DLUA_USE_POSIX', source], { cwd: dir });
            const out = [];
            const err = [];
            child.stdout.on('data', (c) => out.push(c));
            child.stderr.on('data', (c) => err.push(c));
            child.on('error', reject);
            child.on('close', (code) => code === 0 ? resolve(Buffer.concat(out).toString('latin1'))
                : reject(new Error(`${compiler} -E ${source} (${rev}):\n${Buffer.concat(err)}`)));
        });
        const record = (text) => {
            let file = '';
            let line = 1;
            for (const row of text.split('\n')) {
                const marker = /^#\s*(\d+)\s+"((?:[^"\\]|\\.)*)"/u.exec(row);
                if (marker) {
                    line = Number(marker[1]);
                    file = marker[2].replace(/^\.\//u, '');
                    if (file.startsWith('include/')) headers.add(file);
                    continue;
                }
                if (row.trim() !== '' && !/^#\s*(pragma|undef\s+__)/u.test(row)) {
                    if (!lines.has(file)) lines.set(file, new Set());
                    lines.get(file).add(line);
                }
                line++;
            }
        };
        let next = 0;
        await Promise.all(Array.from({ length: 4 }, async () => {
            while (next < sources.length) record(await one(sources[next++]));
        }));
        return { lines, headers };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// ------------------------------------------------------------ JS side

function jsFiles(dir = join(ROOT, 'js'), out = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) jsFiles(p, out);
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out.sort();
}

function walk(node, visit) {
    if (!node || typeof node.type !== 'string') return;
    visit(node);
    for (const key of Object.keys(node)) {
        if (key === 'loc') continue;
        const v = node[key];
        if (Array.isArray(v)) v.forEach((c) => walk(c, visit));
        else if (v && typeof v.type === 'string') walk(v, visit);
    }
}

/**
 * Every named JS function: `{ path, name, start, end }` (1-based lines,
 * the definition statement through its closing brace), and the `C ref:`
 * comments in each file with the function they sit in or above.
 */
export function jsIndex() {
    const functions = [];
    const refs = [];
    const texts = new Map();
    for (const full of jsFiles()) {
        const path = relative(ROOT, full);
        const source = readFileSync(full, 'utf8');
        texts.set(path, source);
        const comments = [];
        let ast;
        try {
            ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', onComment: comments, locations: true });
        } catch {
            continue;
        }
        const here = [];
        const add = (name, node, outer = node) => {
            if (!name) return;
            here.push({ path, name, start: outer.loc.start.line, end: node.loc.end.line });
        };
        const isFn = (n) => n && /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/u.test(n.type);
        const keyName = (k) => k?.type === 'Identifier' ? k.name : k?.type === 'Literal' ? String(k.value) : null;
        walk(ast, (n) => {
            if (n.type === 'FunctionDeclaration') add(n.id?.name, n);
            else if (n.type === 'VariableDeclarator' && isFn(n.init)) add(keyName(n.id), n.init, n);
            else if ((n.type === 'Property' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') && isFn(n.value)) add(keyName(n.key), n.value, n);
            else if (n.type === 'AssignmentExpression' && isFn(n.right)) add(keyName(n.left.type === 'MemberExpression' ? n.left.property : n.left), n.right, n);
        });
        functions.push(...here);
        // Group consecutive comments into blocks, as c-function-map.mjs does.
        const blocks = [];
        for (const c of comments) {
            const last = blocks.at(-1);
            if (last && /^[ \t\r]*\n?[ \t\r]*$/u.test(source.slice(last.endOffset, c.start))) {
                last.endOffset = c.end; last.end = c.loc.end.line; last.text += `\n${c.value}`;
            } else blocks.push({ start: c.loc.start.line, end: c.loc.end.line, endOffset: c.end, text: c.value });
        }
        for (const b of blocks) {
            const names = cRefNames(b.text);
            if (!names.length) continue;
            // The innermost function holding the block, else the one starting right below it.
            const inside = here.filter((f) => f.start <= b.start && f.end >= b.end)
                .sort((x, y) => (x.end - x.start) - (y.end - y.start))[0];
            const below = here.filter((f) => f.start > b.end && f.start <= b.end + 1)[0];
            const fn = inside ?? below;
            if (!fn) continue;
            for (const { file, name } of names) refs.push({ file, name, fn });
        }
    }
    const byName = new Map();
    for (const f of functions) {
        if (!byName.has(f.name)) byName.set(f.name, []);
        byName.get(f.name).push(f);
    }
    const byRef = new Map();
    for (const r of refs) {
        const key = `${r.file} ${r.name}`;
        if (!byRef.has(key)) byRef.set(key, []);
        if (!byRef.get(key).includes(r.fn)) byRef.get(key).push(r.fn);
    }
    return { byName, byRef, texts };
}

// git blame per JS file, once: line -> commit.
const blameCache = new Map();
function blame(path) {
    if (!blameCache.has(path)) {
        const out = git(['blame', '--porcelain', 'HEAD', '--', path]);
        const lines = [];
        let commit = null;
        for (const row of out.split('\n')) {
            const m = /^([0-9a-f]{40}) \d+ (\d+)/u.exec(row);
            if (m) { commit = m[1]; lines[Number(m[2])] = commit; }
        }
        blameCache.set(path, lines);
    }
    return blameCache.get(path);
}

let phase2Commits = null;
const subjects = new Map();
function phaseTwo() {
    if (!phase2Commits) {
        phase2Commits = new Set();
        for (const row of git(['log', '--format=%H %s', `${BASE}..HEAD`]).split('\n')) {
            if (!row) continue;
            phase2Commits.add(row.slice(0, 40));
            subjects.set(row.slice(0, 40), row.slice(41));
        }
    }
    return phase2Commits;
}

/** The Phase II commits that last changed some line of `fn`, newest first. */
function touchingCommits(fn) {
    const lines = blame(fn.path);
    const set = phaseTwo();
    const found = new Set();
    for (let l = fn.start; l <= fn.end; l++) if (set.has(lines[l])) found.add(lines[l]);
    const order = [...set];
    return [...found].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** Phase II commits that changed a whole JS file, newest first. */
function fileCommits(path) {
    return git(['log', '--format=%H', `${BASE}..HEAD`, '--', path]).split('\n').filter(Boolean);
}

// ------------------------------------------------------------ the audit

export async function audit() {
    const compiler = requireCompiler('the audit preprocesses both C trees');
    const diff = parseDiff(git(['diff', '-w', '-U0', '--no-color', '--no-renames', OLD, NEW, '--', ...PATHS], UPSTREAM));
    const [oldBuild, newBuild] = await Promise.all([compiledLines(OLD, compiler), compiledLines(NEW, compiler)]);
    const js = jsIndex();
    const cIndex = cUseIndex();
    const units = new Map();
    const fileSides = new Map();
    for (const file of diff) {
        const { path } = file;
        const isC = /\.[ch]$/u.test(path);
        const oldText = file.added ? '' : show(OLD, path);
        const newText = show(NEW, path);
        const map = (text) => (isC ? cLineUnits(text) : scriptLineUnits(text, path));
        const sides = { old: map(oldText), new: map(newText) };
        const builds = { old: oldBuild, new: newBuild };
        const texts = { old: oldText.split('\n'), new: newText.split('\n') };
        const codes = { old: codeLines(oldText, path), new: codeLines(newText, path) };
        fileSides.set(path, { sides, codes });
        for (const hunk of file.hunks) {
            for (const side of ['old', 'new']) {
                for (const [line, text] of hunk[side]) {
                    const u = sides[side][line] ?? { kind: 'comment', name: '(comment)' };
                    const kind = ['header', 'comment'].includes(u.kind) ? u.kind : u.kind === 'function' ? 'function' : u.kind;
                    const key = `${path}\t${u.name}`;
                    if (!units.has(key)) units.set(key, { path, name: u.name, kind, hunks: new Set(), old: [], new: [], code: { old: [], new: [] }, raw: { old: [], new: [] }, compiled: { old: [], new: [] } });
                    const unit = units.get(key);
                    if (unit.kind !== kind && unit.kind !== 'function') unit.kind = kind;
                    unit.hunks.add(hunk.header);
                    unit[side].push(text);
                    unit.code[side].push(codes[side][line - 1].replace(/\s+/gu, ''));
                    unit.raw[side].push(codes[side][line - 1]);
                    if (isC) {
                        const code = codes[side][line - 1].trim();
                        const conditional = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b/u.test(text);
                        if (code !== '' && !conditional) {
                            // A continuation line counts with the line that starts it.
                            let first = line;
                            while (first > 1 && /\\\s*$/u.test(texts[side][first - 2])) first--;
                            unit.compiled[side].push(builds[side].lines.get(path)?.has(first) ?? false);
                        }
                    }
                }
            }
        }
    }
    const out = [];
    for (const unit of units.values()) {
        const entry = {
            path: unit.path, name: unit.name, kind: unit.kind,
            hunks: [...unit.hunks], removed: unit.old.length, added: unit.new.length,
        };
        Object.defineProperty(entry, 'lines', { value: { old: unit.old, new: unit.new }, enumerable: false });
        const code = (side) => unit.code[side].join('');
        const isHeader = unit.path.startsWith('include/');
        const headerIncluded = !isHeader || oldBuild.headers.has(unit.path) || newBuild.headers.has(unit.path);
        const compiledFlags = [...unit.compiled.old, ...unit.compiled.new];
        if (/(^|\/)\.git(ignore|attributes)$/u.test(unit.path)) {
            entry.excluded = 'repository metadata (.gitignore, .gitattributes)';
        } else if (unit.kind === 'header') {
            entry.excluded = 'header comment';
        } else if (code('old') === code('new')) {
            entry.excluded = 'comment only';
        } else if (!headerIncluded) {
            entry.excluded = 'not in the Unix tty build: no src/ or win/tty/ file includes this header';
        } else if (compiledFlags.length > 0 && compiledFlags.every((c) => !c)) {
            entry.excluded = 'not in the Unix tty build: every changed code line is in an #if arm the build drops';
        }
        if (!entry.excluded) {
            const { sides, codes } = fileSides.get(unit.path);
            const body = (side) => codes[side].filter((_, i) => sides[side][i + 1]?.name === unit.name).join('\n');
            entry.newTokens = newTokens(unit.raw.new, body('old'), unit.path);
            classifyUnit(entry, js, cIndex);
        }
        out.push(entry);
    }
    out.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
    const keys = new Set(out.map((e) => `${e.path} ${e.name}`));
    const staleVerdicts = Object.keys(VERDICTS).filter((k) => !keys.has(k));
    return { units: out, staleVerdicts };
}

/** The JS functions that port one C function: same name, else a C ref. */
function counterparts(entry, js) {
    const cfile = basename(entry.path);
    const refs = js.byRef.get(`${cfile} ${entry.name}`) ?? [];
    const same = js.byName.get(entry.name) ?? [];
    const jsBase = cfile.replace(/\.[ch]$/u, '.js');
    const preferred = same.filter((f) => basename(f.path) === jsBase);
    const all = [...new Set([...preferred, ...refs, ...(preferred.length ? [] : same)])];
    return all;
}

function classifyUnit(entry, js, cIndex) {
    const verdict = VERDICTS[`${entry.path} ${entry.name}`];
    const fns = entry.kind === 'function' ? counterparts(entry, js) : [];
    entry.js = fns.map((f) => `${f.path}:${f.start} ${f.name}`);
    if (verdict) {
        entry.class = verdict.class;
        entry.reason = verdict.reason;
        if (verdict.commit) entry.commits = [verdict.commit];
        if (verdict.class === 'ported' && !verdict.commit)
            throw new Error(`${entry.path} ${entry.name}: a ported verdict must cite a commit`);
        return;
    }
    if (entry.kind === 'function') {
        const touching = [...new Set(fns.flatMap(touchingCommits))];
        const commits = touching.filter((c) => names(c, basename(entry.path), entry.name));
        const absent = absentTokens(entry.newTokens, fns, js);
        if (commits.length && absent.length === 0) {
            entry.class = 'ported';
            entry.commits = commits;
            entry.reason = 'a Phase II commit that names the C file or function changed the JS counterpart, which has every name and string the change adds';
            return;
        }
        if (commits.length) {
            entry.class = 'missing';
            entry.commits = commits;
            entry.reason = `a Phase II commit changed the JS counterpart, but it lacks what the change adds: ${absent.join(', ')}`;
            return;
        }
        entry.class = 'missing';
        entry.reason = touching.length
            ? `Phase II commits changed the JS counterpart without naming ${basename(entry.path)} or ${entry.name}: ${touching.map((c) => c.slice(0, 10)).join(', ')}`
            : fns.length ? 'no Phase II commit changed the JS counterpart' : 'no JS function by this name or C ref';
        return;
    }
    if (entry.kind === 'prototype' && entry.path.startsWith('include/')) {
        entry.class = 'byDesign';
        entry.reason = 'a prototype; JS declares none, and the definition is audited in its own file';
        return;
    }
    if (entry.kind === 'macro') {
        const sites = macroSites(entry.name, js);
        entry.js = sites.map((s) => `${s.path}:${s.start} ${entry.name}`);
        const commits = [...new Set(sites.flatMap(touchingCommits))]
            .filter((c) => names(c, basename(entry.path), entry.name));
        // Each C function that uses the macro should use it in JS too.
        const unused = [];
        for (const user of cIndex.users(entry.name)) {
            const ports = counterparts({ path: user.path, name: user.name }, js);
            if (ports.length && !ports.some((f) => fnText(f, js).includes(entry.name))) unused.push(`${basename(user.path)} ${user.name}`);
        }
        if (commits.length && unused.length === 0) {
            entry.class = 'ported';
            entry.commits = commits;
            entry.reason = 'a Phase II commit changed the JS definition of this name, and every JS port of a C function that uses it uses it';
            return;
        }
        if (commits.length) {
            entry.class = 'missing';
            entry.commits = commits;
            entry.reason = `the JS definition changed, but these C users' JS ports do not use ${entry.name}: ${unused.join(', ')}`;
            return;
        }
        entry.class = 'missing';
        entry.reason = sites.length ? 'no Phase II commit changed the JS definition of this name' : 'no JS definition of this name';
        return;
    }
    if (entry.kind === 'lua') {
        const program = basename(entry.path);
        const files = [...js.texts.keys()].filter((p) => js.texts.get(p).includes(program));
        entry.js = files;
        const stem = program.replace(/\.lua$/u, '');
        const commits = [...new Set(files.flatMap(fileCommits))]
            .filter((c) => commitMessage(c).includes(stem));
        if (commits.length) {
            entry.class = 'ported';
            entry.commits = commits;
            entry.reason = `a Phase II commit that names ${stem} changed JS that cites ${program}`;
            return;
        }
        entry.class = 'missing';
        entry.reason = files.length ? `no Phase II commit naming ${stem} changed the JS that cites ${program}` : `no JS cites ${program}`;
        return;
    }
    entry.class = 'missing';
    entry.reason = 'file-scope change with no verdict';
}

/** JS definitions of a C macro name: a const/let/var, or an object key. */
function macroSites(name, js) {
    const sites = [];
    const pattern = new RegExp(`(?:\\b(?:const|let|var)\\s+${name}\\b|^\\s*${name}\\s*:)`, 'u');
    for (const [path, text] of js.texts) {
        if (!text.includes(name)) continue;
        text.split('\n').forEach((line, i) => {
            if (pattern.test(line)) sites.push({ path, start: i + 1, end: i + 1 });
        });
    }
    return sites;
}

// ------------------------------------------------------------ token checks

const C_WORDS = new Set(('auto break case char const continue default do double else enum extern float for goto if '
    + 'int long register return short signed sizeof static struct switch typedef union unsigned void volatile while '
    + 'ifdef ifndef elif endif define undef include defined '
    + 'staticfn boolean schar uchar xchar coordxy s_level winid TRUE FALSE NULL nhUse Strcpy Strcat Sprintf Snprintf strcpy strcat '
    + 'strlen strcmp strncmp strcmpi strncmpi sprintf snprintf index eos BUFSZ QBUFSZ BUFSIZ FDECL NDECL '
    + 'mtmp otmp obj mon ptr buf tmp idx cnt res ret result count gv gw gx gy gz ga gb gc gd ge gf gg gh gi gj gk gl gm gn go gp gq gr gs gt gu').split(' '));

/**
 * Names (identifiers of four or more characters that are not C words) and
 * message fragments (the longest run of a string literal between
 * conversions, eight or more characters) on a unit's added lines that its
 * old body lacks.
 */
function newTokens(addedCode, oldBody, path) {
    if (!/\.[ch]$/u.test(path)) return [];
    const tokens = new Set();
    const added = addedCode.join('\n');
    for (const m of added.matchAll(/"((?:[^"\\]|\\.)*)"/gu)) {
        const fragment = m[1].split(/%[-+ #0-9.]*[a-zA-Z]|\\[ntr]/u).sort((a, b) => b.length - a.length)[0];
        if (fragment.trim().length >= 8 && !oldBody.includes(fragment)) tokens.add(`"${fragment}"`);
    }
    const withoutStrings = added.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, ' ');
    for (const [id] of withoutStrings.matchAll(/[A-Za-z_]\w*/gu)) {
        if (id.length < 4 || C_WORDS.has(id) || /^[gs][a-z]$/u.test(id)) continue;
        if (!new RegExp(`\\b${id}\\b`, 'u').test(oldBody)) tokens.add(id);
    }
    return [...tokens];
}

function fnText(fn, js) {
    return js.texts.get(fn.path).split('\n').slice(fn.start - 1, fn.end).join('\n');
}

const camel = (name) => name.replace(/_([a-z0-9])/gu, (_, c) => c.toUpperCase());

/** The new names and strings no JS counterpart's text holds. */
function absentTokens(tokens, fns, js) {
    if (!tokens?.length || !fns.length) return [];
    const text = fns.map((f) => fnText(f, js)).join('\n');
    const lower = text.toLowerCase();
    return tokens.filter((t) => {
        if (t.startsWith('"')) return !text.includes(t.slice(1, -1));
        // A struct member or function may be camelCase in JS, or upper-case.
        return !text.includes(t) && !text.includes(camel(t)) && !lower.includes(t.toLowerCase());
    });
}

/** Which C functions of the new tree use an identifier. */
function cUseIndex() {
    const cache = new Map();
    const files = [];
    for (const dir of ['src', 'win/tty']) {
        for (const name of git(['ls-tree', '--name-only', `${NEW}:${dir}`], UPSTREAM).split('\n'))
            if (name.endsWith('.c')) files.push(`${dir}/${name}`);
    }
    const parsed = files.map((path) => {
        const text = show(NEW, path);
        return { path, lines: codeLines(text, path), units: cLineUnits(text) };
    });
    return {
        users(id) {
            if (!cache.has(id)) {
                const re = new RegExp(`\\b${id}\\b`, 'u');
                const found = [];
                for (const { path, lines, units } of parsed) {
                    lines.forEach((line, i) => {
                        const u = units[i + 1];
                        if (u?.kind === 'function' && re.test(line) && !found.some((f) => f.path === path && f.name === u.name))
                            found.push({ path, name: u.name });
                    });
                }
                cache.set(id, found);
            }
            return cache.get(id);
        },
    };
}

// Whether a commit's message names a C file (`lock.c`) or a function name
// as a whole word.
function names(commit, file, name) {
    const text = commitMessage(commit);
    return text.includes(file) || new RegExp(`\\b${name}\\b`, 'u').test(text);
}

const messages = new Map();
function commitMessage(commit) {
    if (!messages.has(commit)) messages.set(commit, git(['log', '-1', '--format=%B', commit]));
    return messages.get(commit);
}

// ------------------------------------------------------------ report

function short(commit) {
    return `${commit.slice(0, 10)} ${subjects.get(commit) ?? git(['log', '-1', '--format=%s', commit]).trim()}`;
}

export function report({ units, staleVerdicts }) {
    const rows = [];
    const counts = Object.fromEntries(Object.keys(CLASSES).map((c) => [c, 0]));
    const excluded = {};
    for (const u of units) {
        if (u.excluded) excluded[u.excluded] = (excluded[u.excluded] ?? 0) + 1;
        else counts[u.class]++;
    }
    rows.push('# Reference-delta audit', '');
    rows.push(`C diff: git diff -w -U0 ${OLD.slice(0, 9)} ${NEW.slice(0, 9)} -- ${PATHS.join(' ')}`);
    rows.push(`Port: Phase II commits are ${BASE.slice(0, 9)}..HEAD`);
    rows.push('Regenerate: node tools/reference-delta/audit.mjs', '');
    rows.push(`Changed units: ${units.length}`);
    for (const [c, label] of Object.entries(CLASSES)) rows.push(`  ${label}: ${counts[c]}`);
    rows.push(`  excluded: ${units.length - Object.values(counts).reduce((a, b) => a + b, 0)}`);
    for (const [why, n] of Object.entries(excluded).sort()) rows.push(`    ${why}: ${n}`);
    if (staleVerdicts.length) rows.push('', `Stale verdicts (no such unit): ${staleVerdicts.join(', ')}`);
    const section = (title, list, line) => {
        rows.push('', `## ${title} (${list.length})`, '');
        for (const u of list) rows.push(line(u));
    };
    const where = (u) => `${u.path}\t${u.name}\t${u.kind}\t-${u.removed} +${u.added}`;
    for (const c of ['missing', 'skipped', 'byDesign', 'ported']) {
        section(CLASSES[c], units.filter((u) => !u.excluded && u.class === c), (u) => {
            const parts = [where(u)];
            if (u.js?.length) parts.push(`    js: ${u.js.join(', ')}`);
            if (u.commits?.length) parts.push(...u.commits.map((k) => `    commit: ${short(k)}`));
            parts.push(`    ${u.reason}`);
            return parts.join('\n');
        });
    }
    section('excluded', units.filter((u) => u.excluded), (u) => `${where(u)}\t${u.excluded}`);
    return `${rows.join('\n')}\n`;
}

async function main(args) {
    const result = await audit();
    if (args.includes('--json')) {
        // --json --lines also prints each unit's changed lines.
        const withLines = args.includes('--lines');
        console.log(JSON.stringify({ ...result, units: result.units.map((u) => (withLines ? { ...u, lines: u.lines } : u)) }, null, 1));
        return;
    }
    const text = report(result);
    if (args.includes('--check')) {
        const current = readFileSync(OUTPUT, 'utf8');
        if (current !== text) {
            console.error('tools/reference-delta/audit.txt is stale; run node tools/reference-delta/audit.mjs');
            process.exitCode = 1;
        }
        return;
    }
    writeFileSync(OUTPUT, text);
    console.log(text.split('\n').slice(0, 16).join('\n'));
}

if (process.argv[1] && basename(process.argv[1]) === 'audit.mjs') await main(process.argv.slice(2));
