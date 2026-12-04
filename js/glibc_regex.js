// glibc_regex.js -- glibc 2.39's regcomp(), regexec() and regerror() as
// sys/share/posixregex.c calls them on Linux: regcomp(REG_EXTENDED |
// REG_NOSUB), regexec() with no match array, in the "C" locale (one byte is
// one character; the classes hold ASCII bytes only). js/recorder_host.js
// selects this or Apple Libc's TRE (js/regcomp.js).
//
// regcomp() follows posix/regcomp.c's parser for RE_SYNTAX_POSIX_EXTENDED
// (peek_token(), parse_reg_exp(), parse_branch(), parse_expression(),
// parse_sub_exp(), parse_dup_op(), fetch_number(), parse_bracket_exp() and
// its helpers), so it accepts the patterns glibc accepts and fails with the
// same code where glibc does: \w \W \s \S \b \B \< \> \` \' are GNU
// operators, \1 to \9 back-references to a group already closed in the same
// alternative, "a|" and "()" match the empty string, a repetition may
// follow a repetition, "{,n}" is "{0,n}", and a bound above RE_DUP_MAX
// (0x7fff) is REG_ESIZE.
//
// REG_NOSUB asks regexec() only whether a match exists, so the parse tree
// is not run through glibc's DFA (posix/regexec.c): an equivalent NFA is
// simulated, which decides existence exactly for a pattern without
// back-references. With them the NFA is searched depth first, carrying each
// referenced group's last capture on the path, and a back-reference to a
// group that did not take part fails; that is the POSIX rule, and glibc's
// get_subexp() can answer otherwise for groups captured more than once. A
// pattern whose NFA would pass 2^20 states fails with REG_ESPACE where
// glibc would try to build it, and so does a back-reference search past
// 2^18 steps.

// posix/regcomp.c __re_error_msgid, indexed by error code.
const MESSAGES = ['Success', 'No match', 'Invalid regular expression',
    'Invalid collation character', 'Invalid character class name',
    'Trailing backslash', 'Invalid back reference',
    'Unmatched [, [^, [:, [., or [=', 'Unmatched ( or \\(', 'Unmatched \\{',
    'Invalid content of \\{\\}', 'Invalid range end', 'Memory exhausted',
    'Invalid preceding regular expression',
    'Premature end of regular expression', 'Regular expression too big'];
export const glibc_regerror = (err) => MESSAGES[err];

// The C locale's <ctype.h> classes, which build_charclass() reads.
const CLASSES = {
    alnum: /[0-9A-Za-z]/, alpha: /[A-Za-z]/, upper: /[A-Z]/, lower: /[a-z]/,
    digit: /[0-9]/, xdigit: /[0-9A-Fa-f]/, space: /[\t-\r ]/, blank: /[\t ]/,
    punct: /[!-/:-@[-`{-~]/, print: /[ -~]/, graph: /[!-~]/,
    cntrl: /[\0-\x1f\x7f]/,
};
const isWord = (c) => c === 95 || CLASSES.alnum.test(String.fromCharCode(c));

// A regcomp() failure: thrown with the error code and caught in regcomp().
class RegcompFailure { constructor(err) { this.err = err; } }
const fail = (err) => { throw new RegcompFailure(err); };

// Token types, as posix/regex_internal.h names them.
const END = 0, CHARACTER = 1, ALT = 2, DUP = 3, OPEN_DUP = 4, CLOSE_DUP = 5,
    OPEN = 6, CLOSE = 7, BRACKET = 8, PERIOD = 9, ANCHOR = 10, BACK_REF = 11,
    CLASS_OP = 12, BACK_SLASH = 13;

// An anchor's constraint as a test of the word bytes either side of a
// position; regexec() runs without REG_NOTBOL or REG_NOTEOL and without
// REG_NEWLINE, so ^ and $ hold only at the ends.
const ANCHOR_TESTS = {
    '^': (t, p) => p === 0, '`': (t, p) => p === 0,
    $: (t, p) => p === t.length, "'": (t, p) => p === t.length,
    '<': (t, p) => !wordAt(t, p - 1) && wordAt(t, p),
    '>': (t, p) => wordAt(t, p - 1) && !wordAt(t, p),
    b: (t, p) => wordAt(t, p - 1) !== wordAt(t, p),
    B: (t, p) => wordAt(t, p - 1) === wordAt(t, p),
};
const wordAt = (t, p) => p >= 0 && p < t.length && isWord(t.charCodeAt(p));

// A set of bytes as a 256-character string: character b is \x01 when byte b
// is in the set and \0 when it is not. A string, not a Uint8Array, because
// the compiled pattern sits in game state (the rules of options.c and
// pickup.c), which js/undo.js compares at every move: a string is one
// value it compares by reference, while each byte array would be read in
// full at every capture (see glibc_regcomp()).
const setText = (bytes) => String.fromCharCode(...bytes);
const inSet = (set, b) => set.charCodeAt(b) === 1;

// A set of the bytes `test` accepts, complemented when `negate` is set.
function byteSet(test, negate = false) {
    const set = new Uint8Array(256);
    for (let b = 0; b < 256; b++) set[b] = Number(Boolean(test(b)) !== negate);
    return setText(set);
}

// build_charclass(): REG_ECTYPE for a name that is not a C class.
function charClass(name) {
    if (!Object.hasOwn(CLASSES, name)) fail(4);
    return (b) => b < 128 && CLASSES[name].test(String.fromCharCode(b));
}

// The parse tree: null matches the empty string; otherwise an array whose
// first element is its kind: ['set', set string], ['cat', a, b], ['alt', a, b],
// ['rep', a, min, max] (max -1 for no bound), ['group', index, a],
// ['ref', index] and ['anchor', test].
function parser(pattern) {
    let pos = 0;
    let token;
    let nsub = 0;
    let completed = 0; // dfa->completed_bkref_map
    let backrefs = 0; // dfa->used_bkref_map

    // peek_token() and fetch_token() outside a bracket expression.
    function next() {
        const c = pattern[pos];
        if (c === undefined) return (token = { type: END });
        if (c === '\\') {
            const c2 = pattern[pos + 1];
            if (c2 === undefined) { pos++; return (token = { type: BACK_SLASH }); }
            pos += 2;
            if (c2 >= '1' && c2 <= '9') return (token = { type: BACK_REF, idx: c2 - 1 });
            if ('<>bB`\''.includes(c2)) return (token = { type: ANCHOR, c: c2 });
            if ('wWsS'.includes(c2)) return (token = { type: CLASS_OP, c: c2 });
            return (token = { type: CHARACTER, c: c2 });
        }
        pos++;
        const type = { '|': ALT, '*': DUP, '+': DUP, '?': DUP, '{': OPEN_DUP,
            '}': CLOSE_DUP, '(': OPEN, ')': CLOSE, '[': BRACKET, '.': PERIOD,
            '^': ANCHOR, $: ANCHOR }[c] ?? CHARACTER;
        return (token = { type, c });
    }

    // parse_reg_exp(): each later alternative starts from the groups
    // completed before the first, so "(a)|\1" is REG_ESUBREG.
    function regExp(nest) {
        const initial = completed;
        let tree = branch(nest);
        while (token.type === ALT) {
            next();
            let right = null;
            if (token.type !== ALT && token.type !== END
                && (nest === 0 || token.type !== CLOSE)) {
                const accumulated = completed;
                completed = initial;
                right = branch(nest);
                completed |= accumulated;
            }
            tree = ['alt', tree, right];
        }
        return tree;
    }

    // parse_branch()
    function branch(nest) {
        let tree = expression(nest);
        while (token.type !== ALT && token.type !== END
            && (nest === 0 || token.type !== CLOSE)) {
            const expr = expression(nest);
            tree = tree && expr ? ['cat', tree, expr] : tree ?? expr;
        }
        return tree;
    }

    // parse_expression(); RE_CONTEXT_INVALID_OPS makes a leading
    // repetition REG_BADRPT, and RE_UNMATCHED_RIGHT_PAREN_ORD a ')' that
    // closes nothing an ordinary character.
    function expression(nest) {
        let tree;
        const { type, c } = token;
        if (type === CHARACTER || type === CLOSE || type === CLOSE_DUP) {
            tree = ['set', byteSet((b) => b === c.charCodeAt(0))];
        } else if (type === OPEN) {
            tree = subExp(nest + 1);
        } else if (type === BRACKET) {
            tree = bracket();
        } else if (type === BACK_REF) {
            if (!(completed & (1 << token.idx))) fail(6);
            backrefs |= 1 << token.idx;
            tree = ['ref', token.idx];
        } else if (type === DUP || type === OPEN_DUP) {
            fail(13);
        } else if (type === ANCHOR) {
            // An anchor takes no repetition: "^*" is ^ then a literal '*'.
            next();
            return ['anchor', ANCHOR_TESTS[c]];
        } else if (type === PERIOD) {
            // RE_DOT_NOT_NULL; RE_DOT_NEWLINE lets '.' match a newline.
            tree = ['set', byteSet((b) => b !== 0)];
        } else if (type === CLASS_OP) {
            // build_charclass_op(): \w is [[:alnum:]_], \s is [[:space:]];
            // peek_token() gives \w and \W (OP_WORD, OP_NOTWORD) their own
            // cases, so no letter case is folded here.
            const word = 'wW'.includes(c);
            const cls = charClass(word ? 'alnum' : 'space');
            tree = ['set', byteSet((b) => cls(b) || (word && b === 95), 'WS'.includes(c))];
        } else if (type === BACK_SLASH) {
            fail(5);
        } else {
            return null; // ALT or END
        }
        next();
        while (token.type === DUP || token.type === OPEN_DUP) tree = dupOp(tree);
        return tree;
    }

    // parse_sub_exp(): only the first nine groups can be referred to.
    function subExp(nest) {
        const idx = nsub++;
        next();
        let tree = null;
        if (token.type !== CLOSE) {
            tree = regExp(nest);
            if (token.type !== CLOSE) fail(8);
        }
        if (idx <= 8) completed |= 1 << idx;
        return ['group', idx, tree];
    }

    // fetch_number(): -1 for an empty field, -2 for a bad one, at most
    // RE_DUP_MAX + 1.
    function fetchNumber() {
        let num = -1;
        for (;;) {
            next();
            if (token.type === END) return -2;
            if (token.type === CLOSE_DUP || token.c === ',') return num;
            num = token.type !== CHARACTER || !/[0-9]/.test(token.c) || num === -2
                ? -2 : Math.min(0x8000, Math.max(num, 0) * 10 + Number(token.c));
        }
    }

    // parse_dup_op(): "{n}" is "{n,n}", "{,m}" is "{0,m}", and "{0}" or
    // "{0,0}" matches the empty string.
    function dupOp(elem) {
        let start = token.c === '+' ? 1 : 0;
        let end = token.c === '?' ? 1 : -1;
        if (token.type === OPEN_DUP) {
            start = fetchNumber();
            if (start === -1) {
                if (token.c !== ',') fail(10);
                start = 0;
            }
            if (start !== -2) {
                end = token.type === CLOSE_DUP ? start
                    : token.c === ',' ? fetchNumber() : -2;
            }
            if (start === -2 || end === -2) fail(token.type === END ? 9 : 10);
            if ((end !== -1 && start > end) || token.type !== CLOSE_DUP) fail(10);
            if (0x7fff < (end === -1 ? start : end)) fail(15);
        }
        next();
        if (elem === null || (start === 0 && end === 0)) return null;
        return ['rep', elem, start, end];
    }

    // peek_token_bracket(): '[' opens a class, collating symbol or
    // equivalence class only before ':', '.' or '='; a backslash is an
    // ordinary byte in a list.
    function bracketToken() {
        const c = pattern[pos];
        if (c === undefined) return { type: END };
        if (c === '[' && '.=:'.includes(pattern[pos + 1] ?? '\0'))
            return { type: '[', c: pattern[pos + 1], len: 2 };
        return { type: c === '-' || c === ']' || c === '^' ? c : CHARACTER, c, len: 1 };
    }

    // parse_bracket_symbol(): the name before ":]", ".]" or "=]", at most
    // 31 bytes.
    function bracketSymbol(delim) {
        let name = '';
        if (pos >= pattern.length) fail(7);
        for (let i = 0; ; i++) {
            if (i >= 32) fail(7);
            const ch = pattern[pos++];
            if (pos >= pattern.length) fail(7);
            if (ch === delim && pattern[pos] === ']') break;
            name += ch;
        }
        pos++;
        return { kind: delim, name: name.split('\0')[0] };
    }

    // parse_bracket_element(): a '-' that does not start a range must come
    // just before the closing bracket.
    function bracketElement(tok, acceptHyphen) {
        pos += tok.len;
        if (tok.type === '[') return bracketSymbol(tok.c);
        if (tok.type === '-' && !acceptHyphen && bracketToken().type !== ']') fail(11);
        return { kind: 'char', ch: tok.c.charCodeAt(0) };
    }

    // The byte a range end names: a byte or a one-byte collating symbol
    // (lookup_collation_sequence_value() with no collation rules).
    function collationValue(elem) {
        if (elem.kind === 'char') return elem.ch;
        if (elem.kind === '.' && elem.name.length === 1) return elem.name.charCodeAt(0);
        return -1;
    }

    // parse_bracket_exp() with build_range_exp(), build_collating_symbol(),
    // build_equiv_class() and build_charclass() for no collation rules.
    function bracket() {
        const set = new Uint8Array(256);
        let tok = bracketToken();
        if (tok.type === END) fail(2);
        const negate = tok.type === '^';
        if (negate) {
            pos += tok.len;
            tok = bracketToken();
            if (tok.type === END) fail(2);
        }
        if (tok.type === ']') tok.type = CHARACTER;
        let first = true;
        for (;;) {
            const startElem = bracketElement(tok, first);
            first = false;
            tok = bracketToken();
            let endElem = null;
            if (startElem.kind !== ':' && startElem.kind !== '=') {
                if (tok.type === END) fail(7);
                if (tok.type === '-') {
                    pos += tok.len;
                    const tok2 = bracketToken();
                    if (tok2.type === END) fail(7);
                    if (tok2.type === ']') {
                        pos -= tok.len;
                        tok.type = CHARACTER;
                    } else {
                        endElem = bracketElement(tok2, true);
                        tok = bracketToken();
                    }
                }
            }
            if (endElem) {
                if ([startElem.kind, endElem.kind].some((k) => k === ':' || k === '='))
                    fail(11);
                const lo = collationValue(startElem), hi = collationValue(endElem);
                if (lo < 0 || hi < 0) fail(3);
                if (lo > hi) fail(11);
                set.fill(1, lo, hi + 1);
            } else if (startElem.kind === 'char') {
                set[startElem.ch] = 1;
            } else if (startElem.kind === ':') {
                const cls = charClass(startElem.name);
                for (let b = 0; b < 256; b++) if (cls(b)) set[b] = 1;
            } else {
                if (startElem.name.length !== 1) fail(3);
                set[startElem.name.charCodeAt(0)] = 1;
            }
            if (tok.type === END) fail(7);
            if (tok.type === ']') break;
        }
        pos += tok.len;
        return ['set', setText(negate ? set.map((b) => 1 - b) : set)];
    }

    next();
    const tree = regExp(0);
    return { tree, backrefs };
}

// NFA state kinds.
const S_SET = 0, S_SPLIT = 1, S_ANCHOR = 2, S_OPEN = 3, S_CLOSE = 4,
    S_REF = 5, S_MATCH = 6;
const MAX_STATES = 1 << 20;

// Thompson's construction, built from the end: compile(node, next) returns
// the state that matches `node` and goes on to `next`.
function buildNfa(tree) {
    const states = [[S_MATCH]];
    const add = (state) => {
        if (states.length >= MAX_STATES) fail(12);
        return states.push(state) - 1;
    };
    function compile(node, next) {
        if (node === null) return next;
        switch (node[0]) {
        case 'set': return add([S_SET, next, node[1]]);
        case 'cat': return compile(node[1], compile(node[2], next));
        case 'alt': return add([S_SPLIT, compile(node[1], next), compile(node[2], next)]);
        case 'group':
            return add([S_OPEN, compile(node[2], add([S_CLOSE, next, node[1]])), node[1]]);
        case 'ref': return add([S_REF, next, node[1]]);
        case 'anchor': return add([S_ANCHOR, next, node[1]]);
        default: { // 'rep': min copies, then max - min optional ones or a loop
            const [, elem, min, max] = node;
            let s = next;
            if (max === -1) {
                s = add([S_SPLIT, 0, next]);
                states[s][1] = compile(elem, s);
            } else {
                for (let i = min; i < max; i++) s = add([S_SPLIT, compile(elem, s), next]);
            }
            for (let i = 0; i < min; i++) s = compile(elem, s);
            return s;
        }
        }
    }
    const start = compile(tree, 0);
    // An unanchored search: skip any number of bytes, then match.
    const search = add([S_SPLIT, start, 0]);
    states[search][2] = add([S_SET, search, byteSet(() => true)]);
    return { states, start: search };
}

// regcomp(pattern, REG_EXTENDED | REG_NOSUB) for a byte string. Returns
// { err, preg } as js/regcomp.js does.
export function glibc_regcomp(pattern) {
    try {
        const { tree, backrefs } = parser(pattern.split('\0')[0]);
        const { states, start } = buildNfa(tree);
        // Frozen, so that js/undo.js never walks the automaton: it skips a
        // frozen object whose slots hold no objects (Snapshots.kidsOf()), and
        // the states hold only numbers, set strings and the ANCHOR_TESTS
        // functions. regexec() only reads it.
        for (const state of states) Object.freeze(state);
        return { err: 0, preg: Object.freeze({ states: Object.freeze(states), start, backrefs }) };
    } catch (e) {
        if (e instanceof RegcompFailure) return { err: e.err, preg: null };
        throw e;
    }
}

// regexec(preg, text, 0, NULL, 0): 0 for a match, REG_NOMATCH (1)
// otherwise. Without back-references the NFA is simulated one position at
// a time, visiting each state once per position, so time and memory stay
// within states x positions and states.
export function glibc_regexec({ states, start, backrefs }, text) {
    if (backrefs) return searchWithCaptures(states, start, backrefs, text);
    const mark = new Int32Array(states.length).fill(-1);
    let current = [start];
    for (let p = 0; ; p++) {
        const following = [];
        while (current.length) {
            const s = current.pop();
            if (mark[s] === p) continue;
            mark[s] = p;
            const [kind, out, arg] = states[s];
            if (kind === S_MATCH) return 0;
            if (kind === S_SET) {
                if (p < text.length && inSet(arg, text.charCodeAt(p))) following.push(out);
            } else if (kind === S_SPLIT) {
                current.push(arg, out);
            } else if (kind !== S_ANCHOR || arg(text, p)) {
                current.push(out);
            }
        }
        if (p === text.length) return 1;
        current = following;
    }
}

// The depth-first search for a pattern with back-references: a state is
// visited once per position and set of captures, a capture being
// [open, start, end] for each group a back-reference names. Past 2^18
// visits it gives up with REG_ESPACE, as glibc's regexec() does when it
// runs out of memory.
function searchWithCaptures(states, start, backrefs, text) {
    const seen = new Set();
    const stack = [[start, 0, []]];
    while (stack.length) {
        const [s, p, caps] = stack.pop();
        const key = `${s},${p},${caps}`;
        if (seen.has(key)) continue;
        if (seen.add(key).size > 1 << 18) return 12;
        const [kind, out, arg] = states[s];
        if (kind === S_MATCH) return 0;
        if (kind === S_SET) {
            if (p < text.length && inSet(arg, text.charCodeAt(p))) stack.push([out, p + 1, caps]);
        } else if (kind === S_SPLIT) {
            stack.push([arg, p, caps], [out, p, caps]);
        } else if (kind === S_ANCHOR) {
            if (arg(text, p)) stack.push([out, p, caps]);
        } else if (kind === S_OPEN || kind === S_CLOSE) {
            let next = caps;
            if ((backrefs >> arg) & 1) {
                next = caps.slice();
                const cap = next[arg] ?? [-1, -1, -1];
                next[arg] = kind === S_OPEN ? [p, cap[1], cap[2]] : [cap[0], cap[0], p];
            }
            stack.push([out, p, next]);
        } else {
            const cap = caps[arg];
            const sub = cap && cap[2] >= 0 ? text.slice(cap[1], cap[2]) : null;
            if (sub !== null && text.startsWith(sub, p)) stack.push([out, p + sub.length, caps]);
        }
    }
    return 1;
}
