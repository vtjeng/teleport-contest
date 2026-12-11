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
// REG_NOSUB asks regexec() only whether a match exists, so a pattern
// without back-references is not run through glibc's DFA
// (posix/regexec.c): an equivalent NFA is simulated, which decides
// existence exactly. A pattern with back-references runs through glibc's
// own NFA and matcher (from compile_backref_pattern() on), because glibc's
// get_subexp() answers otherwise than the POSIX rule for a group captured
// more than once. A pattern whose NFA would pass 2^20 states fails with
// REG_ESPACE where glibc would try to build it, and so does a
// back-reference search past REGEXEC_BUDGET steps.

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
    return (b) => CLASSES[name].test(String.fromCharCode(b));
}

// The parse tree: null matches the empty string; otherwise an array whose
// first element is its kind: ['set', set string] (['set', set string,
// 'period'] for '.'), ['cat', a, b], ['alt', a, b], ['rep', a, min, max]
// (max -1 for no bound), ['group', index, a], ['ref', index] and
// ['anchor', c], c being the anchor's character in ANCHOR_TESTS.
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
            return ['anchor', c];
        } else if (type === PERIOD) {
            // RE_DOT_NOT_NULL; RE_DOT_NEWLINE lets '.' match a newline.
            tree = ['set', byteSet((b) => b !== 0), 'period'];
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
        return { kind: delim, name };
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
    return { tree, backrefs, nsub };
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
        case 'anchor': return add([S_ANCHOR, next, ANCHOR_TESTS[node[1]]]);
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
// { err, preg } as js/regcomp.js does. A pattern with back-references is
// compiled to glibc's own NFA (analyze() below), the rest to the NFA
// above.
export function glibc_regcomp(pattern) {
    try {
        const { tree, backrefs, nsub } = parser(pattern.split('\0')[0]);
        if (backrefs) return { err: 0, preg: compile_backref_pattern(tree, nsub, backrefs) };
        const { states, start } = buildNfa(tree);
        // Frozen, so that js/undo.js never walks the automaton: it skips a
        // frozen object whose slots hold no objects (Snapshots.kidsOf()), and
        // the states hold only numbers, set strings and the ANCHOR_TESTS
        // functions. regexec() only reads it.
        for (const state of states) Object.freeze(state);
        return { err: 0, preg: Object.freeze({ states: Object.freeze(states), start }) };
    } catch (e) {
        if (e instanceof RegcompFailure) return { err: e.err, preg: null };
        throw e;
    }
}

// regexec(preg, text, 0, NULL, 0): 0 for a match, REG_NOMATCH (1)
// otherwise. Without back-references the NFA is simulated one position at
// a time, visiting each state once per position, so time and memory stay
// within states x positions and states. With them, glibc's matcher runs
// until REGEXEC_BUDGET is spent, then the answer is REG_ESPACE (12).
export function glibc_regexec(preg, text) {
    if (preg.dfa) {
        const table = STATE_TABLES.get(preg);
        table.budget = REGEXEC_BUDGET;
        try {
            return re_search_internal(preg, table, text);
        } catch (e) {
            if (e === BUDGET_SPENT) return 12;
            throw e;
        }
    }
    const { states, start } = preg;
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

// ---------------------------------------------------------------------------
// Patterns with back-references: glibc's own matcher.
//
// glibc answers these with an algorithm whose results differ from the POSIX
// rule when a group is captured more than once: get_subexp() pairs each
// '(' with only the first ')' of the group in a state (find_subexp_node()),
// so "l(.*){0,2}\1" never matches. Matching it needs glibc's NFA, node for
// node and in glibc's node order, and its matcher function for function,
// so this part is a translation of posix/regcomp.c's analyze() and of the
// parts of posix/regexec.c that regexec() runs for a pattern with
// back-references, REG_NOSUB, no match array and the "C" locale. The
// multibyte branches are left out: in the C locale dfa->mb_cur_max is 1, so
// no node accepts multibyte input and the i18n guards are all false.
// ---------------------------------------------------------------------------

// re_token_type_t, as the bin_tree_t and NFA nodes below name it: a 'set'
// node is CHARACTER or SIMPLE_BRACKET, which every step below treats alike
// in the C locale, and 'period' is OP_PERIOD, which differs from them only
// in re_compile_fastmap_iter(). The others are END_OF_RE, OP_BACK_REF,
// OP_OPEN_SUBEXP, OP_CLOSE_SUBEXP, OP_ALT, OP_DUP_ASTERISK, ANCHOR, and
// the tree-only CONCAT and SUBEXP.
const EPSILON_TYPES = new Set(['open', 'close', 'alt', 'star', 'anchor']);
const IS_EPSILON_NODE = (type) => EPSILON_TYPES.has(type);

// posix/regex_internal.h's contexts and constraints.
const CONTEXT_WORD = 1, CONTEXT_NEWLINE = 2, CONTEXT_BEGBUF = 4, CONTEXT_ENDBUF = 8;
const PREV_WORD_CONSTRAINT = 0x1, PREV_NOTWORD_CONSTRAINT = 0x2,
    NEXT_WORD_CONSTRAINT = 0x4, NEXT_NOTWORD_CONSTRAINT = 0x8,
    PREV_NEWLINE_CONSTRAINT = 0x10, NEXT_NEWLINE_CONSTRAINT = 0x20,
    PREV_BEGBUF_CONSTRAINT = 0x40, NEXT_ENDBUF_CONSTRAINT = 0x80;
const INSIDE_WORD = PREV_WORD_CONSTRAINT | NEXT_WORD_CONSTRAINT,
    WORD_FIRST = PREV_NOTWORD_CONSTRAINT | NEXT_WORD_CONSTRAINT,
    WORD_LAST = PREV_WORD_CONSTRAINT | NEXT_NOTWORD_CONSTRAINT,
    INSIDE_NOTWORD = PREV_NOTWORD_CONSTRAINT | NEXT_NOTWORD_CONSTRAINT;
// peek_token()'s ctx_type for each anchor; parse_expression() turns \b and
// \B into the alternatives of two anchors.
const ANCHOR_CONTEXT_TYPES = {
    '^': PREV_NEWLINE_CONSTRAINT, $: NEXT_NEWLINE_CONSTRAINT,
    '`': PREV_BEGBUF_CONSTRAINT, "'": NEXT_ENDBUF_CONSTRAINT,
    '<': WORD_FIRST, '>': WORD_LAST, b: [WORD_FIRST, WORD_LAST], B: [INSIDE_WORD, INSIDE_NOTWORD],
};
const NOT_SATISFY_PREV_CONSTRAINT = (constraint, context) =>
    ((constraint & PREV_WORD_CONSTRAINT) && !(context & CONTEXT_WORD))
    || ((constraint & PREV_NOTWORD_CONSTRAINT) && (context & CONTEXT_WORD))
    || ((constraint & PREV_NEWLINE_CONSTRAINT) && !(context & CONTEXT_NEWLINE))
    || ((constraint & PREV_BEGBUF_CONSTRAINT) && !(context & CONTEXT_BEGBUF));
const NOT_SATISFY_NEXT_CONSTRAINT = (constraint, context) =>
    ((constraint & NEXT_WORD_CONSTRAINT) && !(context & CONTEXT_WORD))
    || ((constraint & NEXT_NOTWORD_CONSTRAINT) && (context & CONTEXT_WORD))
    || ((constraint & NEXT_NEWLINE_CONSTRAINT) && !(context & CONTEXT_NEWLINE))
    || ((constraint & NEXT_ENDBUF_CONSTRAINT) && !(context & CONTEXT_ENDBUF));
const REG_NOERROR = 0, REG_NOMATCH = 1;
// A bit of a bitset_word_t subexpression map. glibc's maps have
// BITSET_WORD_BITS (64) bits; only groups 1 to 9 can be referred to, so the
// bits used are 0 to 8, and a higher index has no bit.
const subexpBit = (idx) => (idx < 32 ? 1 << idx : 0);

// re_node_set: a sorted array of node indices without repeats.
function re_node_set_insert(set, elem) {
    let i = set.length;
    while (i > 0 && set[i - 1] > elem) i--;
    if (set[i - 1] !== elem) set.splice(i, 0, elem);
}
const re_node_set_contains = (set, elem) => set.includes(elem);
// re_node_set_merge(): DEST gets every node of SRC.
function re_node_set_merge(dest, src) {
    if (src.length === 0) return;
    const merged = [];
    let i = 0;
    let j = 0;
    while (i < dest.length || j < src.length) {
        if (j === src.length || (i < dest.length && dest[i] < src[j])) {
            merged.push(dest[i++]);
        } else {
            if (i < dest.length && dest[i] === src[j]) i++;
            merged.push(src[j++]);
        }
    }
    dest.splice(0, dest.length, ...merged);
}
const re_node_set_init_union = (src1, src2) => {
    const set = src1.slice();
    re_node_set_merge(set, src2);
    return set;
};
// re_node_set_add_intersect(): DEST gets the nodes in both SRC1 and SRC2.
function re_node_set_add_intersect(dest, src1, src2) {
    for (const elem of src1) if (re_node_set_contains(src2, elem)) re_node_set_insert(dest, elem);
}
function re_node_set_remove(set, elem) {
    const i = set.indexOf(elem);
    if (i >= 0) set.splice(i, 1);
}
const re_node_set_compare = (a, b) => a.length === b.length && a.every((elem, i) => elem === b[i]);

// The pattern's bin_tree_t, built as parse_reg_exp(), parse_branch(),
// parse_expression() and parse_sub_exp() build it from the parse tree
// above: each repetition is written out as parse_dup_op() writes it, with
// a fresh copy of the repeated tree for every copy duplicate_tree() makes,
// and \b and \B become two anchors. Every node of such a copy is marked
// duplicated, as duplicate_tree() marks it; search_duplicated_node() and
// calc_eclosure_iter() read the mark. A tree past MAX_STATES nodes fails
// with REG_ESPACE, as the NFA above does.
function create_tree(dfa, left, right, type, opr, duplicated = false) {
    if (++dfa.tree_nodes > MAX_STATES) fail(12);
    const tree = { type, opr, duplicated, left, right, parent: null, first: null, next: null, node_idx: -1 };
    if (left) left.parent = tree;
    if (right) right.parent = tree;
    return tree;
}

// DUPLICATED says the tree is a copy duplicate_tree() made.
function bin_tree(dfa, node, duplicated = false) {
    if (node === null) return null;
    const tree = (left, right, type, opr) => create_tree(dfa, left, right, type, opr, duplicated);
    switch (node[0]) {
    case 'set': return tree(null, null, node[2] ?? 'set', node[1]);
    case 'cat': return tree(bin_tree(dfa, node[1], duplicated), bin_tree(dfa, node[2], duplicated), 'cat');
    case 'alt': return tree(bin_tree(dfa, node[1], duplicated), bin_tree(dfa, node[2], duplicated), 'alt');
    case 'group': return tree(bin_tree(dfa, node[2], duplicated), null, 'subexp', node[1]);
    case 'ref': return tree(null, null, 'ref', node[1]);
    case 'anchor': {
        // init_word_char() for the anchors that look at word bytes.
        if ('<>bB'.includes(node[1])) dfa.word_ops_used = true;
        const ctx = ANCHOR_CONTEXT_TYPES[node[1]];
        if (!Array.isArray(ctx)) return tree(null, null, 'anchor', ctx);
        return tree(tree(null, null, 'anchor', ctx[0]), tree(null, null, 'anchor', ctx[1]), 'alt');
    }
    default: { // parse_dup_op(): only the first copy is the parsed tree itself.
        const [, elem, start, end] = node;
        let dup = null;
        let old_tree = null;
        if (start > 0) {
            dup = bin_tree(dfa, elem, duplicated);
            for (let i = 2; i <= start; ++i) dup = tree(dup, bin_tree(dfa, elem, true), 'cat');
            if (start === end) return dup;
            old_tree = dup;
        }
        dup = tree(bin_tree(dfa, elem, duplicated || start > 0), null, end === -1 ? 'star' : 'alt');
        for (let i = start + 2; i <= end; ++i) {
            dup = tree(dup, bin_tree(dfa, elem, true), 'cat');
            dup = tree(dup, null, 'alt');
        }
        return old_tree ? tree(old_tree, dup, 'cat') : dup;
    }
    }
}

// posix/regcomp.c postorder() and preorder(): the trees are very
// unbalanced, so they are walked with parent pointers, not recursion.
function postorder(root, fn) {
    for (let node = root; ;) {
        while (node.left || node.right) node = node.left ?? node.right;
        let prev;
        do {
            fn(node);
            if (node.parent === null) return;
            prev = node;
            node = node.parent;
        } while (node.right === prev || node.right === null);
        node = node.right;
    }
}

function preorder(root, fn) {
    for (let node = root; ;) {
        fn(node);
        if (node.left) {
            node = node.left;
        } else {
            let prev = null;
            while (node.right === prev || node.right === null) {
                prev = node;
                node = node.parent;
                if (!node) return;
            }
            node = node.right;
        }
    }
}

// optimize_subexps(): a group that is all of another group's body takes
// that group's place, and back-references follow.
function optimize_subexps(dfa, subexp_map, node) {
    if (node.type === 'ref') {
        node.opr = subexp_map[node.opr];
        dfa.used_bkref_map |= subexpBit(node.opr);
    } else if (node.type === 'subexp' && node.left && node.left.type === 'subexp') {
        const other_idx = node.left.opr;
        node.left = node.left.left;
        if (node.left) node.left.parent = node;
        subexp_map[other_idx] = subexp_map[node.opr];
        dfa.used_bkref_map &= ~subexpBit(other_idx);
    }
}

// lower_subexps() and lower_subexp(): with REG_NOSUB a group that no
// back-reference names is just its body; the others become '(' body ')'.
function lower_subexps(dfa, node) {
    if (node.left && node.left.type === 'subexp') {
        node.left = lower_subexp(dfa, node.left);
        if (node.left) node.left.parent = node;
    }
    if (node.right && node.right.type === 'subexp') {
        node.right = lower_subexp(dfa, node.right);
        if (node.right) node.right.parent = node;
    }
}

function lower_subexp(dfa, node) {
    const body = node.left;
    if (node.left !== null && !(dfa.used_bkref_map & subexpBit(node.opr))) return node.left;
    const op = create_tree(dfa, null, null, 'open', node.opr);
    const cls = create_tree(dfa, null, null, 'close', node.opr);
    const tree1 = body ? create_tree(dfa, body, cls, 'cat') : cls;
    return create_tree(dfa, op, tree1, 'cat');
}

// re_dfa_add_node(): a new NFA node from TOKEN (a tree node or another NFA
// node), with no constraint, links or closure yet.
function re_dfa_add_node(dfa, token) {
    if (dfa.nodes.length >= MAX_STATES) fail(12);
    dfa.nodes.push({ type: token.type, opr: token.opr, constraint: 0, duplicated: token.duplicated ?? false });
    dfa.nexts.push(-1);
    dfa.edests.push([]);
    dfa.eclosures.push([]);
    dfa.org_indices.push(-1);
    return dfa.nodes.length - 1;
}

// calc_first(): creates the NFA nodes, in postorder.
function calc_first(dfa, node) {
    if (node.type === 'cat') {
        node.first = node.left.first;
        node.node_idx = node.left.node_idx;
    } else {
        node.first = node;
        node.node_idx = re_dfa_add_node(dfa, node);
        if (node.type === 'anchor') dfa.nodes[node.node_idx].constraint = node.opr;
    }
}

// calc_next()
function calc_next(node) {
    if (node.type === 'star') {
        node.left.next = node;
    } else if (node.type === 'cat') {
        node.left.next = node.right.first;
        node.right.next = node.next;
    } else {
        if (node.left) node.left.next = node.next;
        if (node.right) node.right.next = node.next;
    }
}

// link_nfa_nodes()
function link_nfa_nodes(dfa, node) {
    const idx = node.node_idx;
    switch (node.type) {
    case 'cat': case 'end':
        break;
    case 'star': case 'alt': {
        const left = node.left !== null ? node.left.first.node_idx : node.next.node_idx;
        const right = node.right !== null ? node.right.first.node_idx : node.next.node_idx;
        dfa.edests[idx] = left === right ? [left] : [Math.min(left, right), Math.max(left, right)];
        break;
    }
    case 'anchor': case 'open': case 'close':
        dfa.edests[idx] = [node.next.node_idx];
        break;
    case 'ref':
        dfa.nexts[idx] = node.next.node_idx;
        dfa.edests[idx] = [dfa.nexts[idx]];
        break;
    default:
        dfa.nexts[idx] = node.next.node_idx;
    }
}

// duplicate_node_closure(): copies the epsilon closure of a node with a
// constraint, each copy carrying the constraint.
function duplicate_node_closure(dfa, top_org_node, top_clone_node, root_node, init_constraint) {
    let constraint = init_constraint;
    for (let org_node = top_org_node, clone_node = top_clone_node; ;) {
        let org_dest, clone_dest;
        if (dfa.nodes[org_node].type === 'ref') {
            org_dest = dfa.nexts[org_node];
            dfa.edests[clone_node] = [];
            clone_dest = duplicate_node(dfa, org_dest, constraint);
            dfa.nexts[clone_node] = dfa.nexts[org_node];
            re_node_set_insert(dfa.edests[clone_node], clone_dest);
        } else if (dfa.edests[org_node].length === 0) {
            dfa.nexts[clone_node] = dfa.nexts[org_node];
            break;
        } else if (dfa.edests[org_node].length === 1) {
            org_dest = dfa.edests[org_node][0];
            dfa.edests[clone_node] = [];
            if (org_node === root_node && clone_node !== org_node) {
                re_node_set_insert(dfa.edests[clone_node], org_dest);
                break;
            }
            constraint |= dfa.nodes[org_node].constraint;
            clone_dest = duplicate_node(dfa, org_dest, constraint);
            re_node_set_insert(dfa.edests[clone_node], clone_dest);
        } else {
            const org_edests = dfa.edests[org_node];
            org_dest = org_edests[0];
            dfa.edests[clone_node] = [];
            clone_dest = search_duplicated_node(dfa, org_dest, constraint);
            if (clone_dest === -1) {
                clone_dest = duplicate_node(dfa, org_dest, constraint);
                re_node_set_insert(dfa.edests[clone_node], clone_dest);
                duplicate_node_closure(dfa, org_dest, clone_dest, root_node, constraint);
            } else {
                re_node_set_insert(dfa.edests[clone_node], clone_dest);
            }
            // The C reads elems[1] again after the copy above; when the
            // clone is the node itself, emptying its set left elems[1] as
            // it was.
            org_dest = org_node === clone_node ? org_edests[1] : dfa.edests[org_node][1];
            clone_dest = duplicate_node(dfa, org_dest, constraint);
            re_node_set_insert(dfa.edests[clone_node], clone_dest);
        }
        org_node = org_dest;
        clone_node = clone_dest;
    }
}

// search_duplicated_node()
function search_duplicated_node(dfa, org_node, constraint) {
    for (let idx = dfa.nodes.length - 1; dfa.nodes[idx].duplicated && idx > 0; --idx) {
        if (org_node === dfa.org_indices[idx] && constraint === dfa.nodes[idx].constraint) return idx;
    }
    return -1;
}

// duplicate_node()
function duplicate_node(dfa, org_idx, constraint) {
    const dup_idx = re_dfa_add_node(dfa, dfa.nodes[org_idx]);
    dfa.nodes[dup_idx].constraint = constraint | dfa.nodes[org_idx].constraint;
    dfa.nodes[dup_idx].duplicated = true;
    dfa.org_indices[dup_idx] = org_idx;
    return dup_idx;
}

// calc_inveclosure()
function calc_inveclosure(dfa) {
    dfa.inveclosures = dfa.nodes.map(() => []);
    for (let src = 0; src < dfa.nodes.length; ++src) {
        for (const elem of dfa.eclosures[src]) dfa.inveclosures[elem].push(src);
    }
}

// calc_eclosure() and calc_eclosure_iter(). CALCULATING stands for the
// closure glibc marks with nelem -1 while it is being built; an empty
// array is one not built yet.
const CALCULATING = Object.freeze([-1]);
function calc_eclosure(dfa) {
    let incomplete = false;
    for (let node_idx = 0; ; ++node_idx) {
        if (node_idx === dfa.nodes.length) {
            if (!incomplete) break;
            incomplete = false;
            node_idx = 0;
        }
        if (dfa.eclosures[node_idx].length !== 0) continue;
        calc_eclosure_iter(dfa, node_idx, true);
        if (dfa.eclosures[node_idx].length === 0) incomplete = true;
    }
}

function calc_eclosure_iter(dfa, node, root) {
    let incomplete = false;
    const eclosure = [node];
    dfa.eclosures[node] = CALCULATING;
    if (dfa.nodes[node].constraint && dfa.edests[node].length
        && !dfa.nodes[dfa.edests[node][0]].duplicated) {
        duplicate_node_closure(dfa, node, node, node, dfa.nodes[node].constraint);
    }
    if (IS_EPSILON_NODE(dfa.nodes[node].type)) {
        for (let i = 0; i < dfa.edests[node].length; ++i) {
            const edest = dfa.edests[node][i];
            if (dfa.eclosures[edest] === CALCULATING) {
                incomplete = true;
                continue;
            }
            const eclosure_elem = dfa.eclosures[edest].length === 0
                ? calc_eclosure_iter(dfa, edest, false) : dfa.eclosures[edest];
            re_node_set_merge(eclosure, eclosure_elem);
            if (dfa.eclosures[edest].length === 0) incomplete = true;
        }
    }
    dfa.eclosures[node] = incomplete && !root ? [] : eclosure;
    return eclosure;
}

// re_compile_internal() from parse() on, for a pattern with
// back-references: analyze(), then create_initial_state()'s set of initial
// nodes. The NFA is frozen like the other automaton; the DFA states glibc
// keeps in dfa->state_table are kept beside it (STATE_TABLES).
function compile_backref_pattern(tree, nsub, used_bkref_map) {
    const dfa = {
        nodes: [], nexts: [], edests: [], eclosures: [], org_indices: [],
        inveclosures: null, init_nodes: null, used_bkref_map, word_ops_used: false, tree_nodes: 0,
    };
    // parse(): the pattern, then END_OF_RE.
    const body = bin_tree(dfa, tree);
    const eor = create_tree(dfa, null, null, 'end');
    const root = body ? create_tree(dfa, body, eor, 'cat') : eor;
    // analyze()
    const subexp_map = Array.from({ length: nsub }, (_, i) => i);
    if (nsub > 0) preorder(root, (node) => optimize_subexps(dfa, subexp_map, node));
    postorder(root, (node) => lower_subexps(dfa, node));
    postorder(root, (node) => calc_first(dfa, node));
    preorder(root, calc_next);
    preorder(root, (node) => link_nfa_nodes(dfa, node));
    calc_eclosure(dfa);
    calc_inveclosure(dfa);
    // create_initial_state(): a back-reference in the initial state can
    // match the empty string when its group's ')' is there too.
    const init_nodes = dfa.eclosures[root.first.node_idx].slice();
    for (let i = 0; i < init_nodes.length; ++i) {
        const node_idx = init_nodes[i];
        if (dfa.nodes[node_idx].type !== 'ref') continue;
        let clexp_idx;
        for (clexp_idx = 0; clexp_idx < init_nodes.length; ++clexp_idx) {
            const clexp_node = dfa.nodes[init_nodes[clexp_idx]];
            if (clexp_node.type === 'close' && clexp_node.opr === dfa.nodes[node_idx].opr) break;
        }
        if (clexp_idx === init_nodes.length) continue;
        const dest_idx = dfa.edests[node_idx][0];
        if (!re_node_set_contains(init_nodes, dest_idx)) {
            re_node_set_merge(init_nodes, dfa.eclosures[dest_idx]);
            i = 0;
        }
    }
    dfa.init_nodes = init_nodes;
    delete dfa.tree_nodes;
    for (const key of ['nodes', 'nexts', 'edests', 'eclosures', 'inveclosures', 'org_indices']) {
        for (const elem of dfa[key]) if (typeof elem === 'object') Object.freeze(elem);
        Object.freeze(dfa[key]);
    }
    Object.freeze(init_nodes);
    Object.freeze(dfa);
    const table = { by_entrance: new Map(), by_nodes: new Map() };
    create_initial_state(dfa, table);
    const { fastmap, can_be_null } = re_compile_fastmap(dfa, table);
    const preg = Object.freeze({ dfa, fastmap, can_be_null });
    STATE_TABLES.set(preg, table);
    return preg;
}

// The DFA states of each compiled pattern: dfa->state_table, which glibc
// keeps until regfree(), so that a state built by one regexec() call is
// found by the next. A lookup by re_acquire_state() can return a state
// that re_acquire_state_context() built for context 0, and the reverse,
// which can change an answer, so the table outlives each call as glibc's
// does. The compiled pattern stays frozen (see glibc_regcomp()).
const STATE_TABLES = new WeakMap();

// create_initial_state(): the initial states, the first in the table.
function create_initial_state(dfa, table) {
    table.init_state = re_acquire_state_context(dfa, table, dfa.init_nodes, 0);
    if (table.init_state.has_constraint) {
        table.init_state_word = re_acquire_state_context(dfa, table, dfa.init_nodes, CONTEXT_WORD);
        table.init_state_nl = re_acquire_state_context(dfa, table, dfa.init_nodes, CONTEXT_NEWLINE);
        table.init_state_begbuf = re_acquire_state_context(dfa, table, dfa.init_nodes,
            CONTEXT_NEWLINE | CONTEXT_BEGBUF);
    } else {
        table.init_state_word = table.init_state_nl = table.init_state_begbuf = table.init_state;
    }
}

// re_compile_fastmap() and re_compile_fastmap_iter(): the bytes a match
// can start with, as a set string, and whether the pattern can match the
// empty string from the start.
function re_compile_fastmap(dfa, table) {
    const fastmap = new Uint8Array(256);
    let can_be_null = false;
    const iter = (init_state) => {
        for (const node of init_state.nodes) {
            const { type, opr } = dfa.nodes[node];
            if (type === 'set') {
                for (let b = 0; b < 256; b++) if (inSet(opr, b)) fastmap[b] = 1;
            } else if (type === 'period' || type === 'end') {
                fastmap.fill(1);
                if (type === 'end') can_be_null = true;
                return;
            }
        }
    };
    iter(table.init_state);
    if (table.init_state !== table.init_state_word) iter(table.init_state_word);
    if (table.init_state !== table.init_state_nl) iter(table.init_state_nl);
    if (table.init_state !== table.init_state_begbuf) iter(table.init_state_begbuf);
    return { fastmap: setText(fastmap), can_be_null };
}

// A DFA state: its nodes after the context's constraints, the nodes it was
// asked for (entrance_nodes), and register_state()'s non-epsilon nodes.
function new_state(nodes, context) {
    const state = {
        nodes: nodes.slice(), entrance_nodes: null, non_eps_nodes: null, context,
        halt: false, has_backref: false, has_constraint: false, trtable: null, inveclosure: null,
    };
    state.entrance_nodes = state.nodes;
    return state;
}

function register_state(dfa, table, state) {
    state.non_eps_nodes = state.nodes.filter((node) => !IS_EPSILON_NODE(dfa.nodes[node].type));
    // The state table's two lookups, each finding the earliest state that
    // matches (see re_acquire_state() and re_acquire_state_context()).
    const entrance_key = `${state.context}:${state.entrance_nodes}`;
    if (!table.by_entrance.has(entrance_key)) table.by_entrance.set(entrance_key, state);
    if (state.context === 0 && re_node_set_compare(state.nodes, state.entrance_nodes)
        && !table.by_nodes.has(`${state.nodes}`)) table.by_nodes.set(`${state.nodes}`, state);
}

// create_ci_newstate()
function create_ci_newstate(dfa, table, nodes) {
    const newstate = new_state(nodes, 0);
    for (const elem of nodes) {
        const { type, constraint } = dfa.nodes[elem];
        if (type === 'end') newstate.halt = true;
        else if (type === 'ref') newstate.has_backref = true;
        else if (type === 'anchor' || constraint) newstate.has_constraint = true;
    }
    register_state(dfa, table, newstate);
    return newstate;
}

// create_cd_newstate(): drops the nodes whose constraint on the previous
// byte the context does not meet.
function create_cd_newstate(dfa, table, nodes, context) {
    const newstate = new_state(nodes, context);
    let nctx_nodes = 0;
    for (let i = 0; i < nodes.length; i++) {
        const { type, constraint } = dfa.nodes[nodes[i]];
        if (type === 'end') newstate.halt = true;
        else if (type === 'ref') newstate.has_backref = true;
        if (constraint) {
            if (newstate.entrance_nodes === newstate.nodes) {
                newstate.entrance_nodes = nodes.slice();
                nctx_nodes = 0;
                newstate.has_constraint = true;
            }
            if (NOT_SATISFY_PREV_CONSTRAINT(constraint, context)) {
                newstate.nodes.splice(i - nctx_nodes, 1);
                ++nctx_nodes;
            }
        }
    }
    register_state(dfa, table, newstate);
    return newstate;
}

// regexec()'s budget: past this many steps in one call it gives up with
// REG_ESPACE. A step is a state lookup or one retry in
// check_subexp_limits(). glibc would go on: "(.*)\1(.*)\2(.*)\3x" against 255
// bytes takes 65 s here. The port spends about a second on 2^22 steps.
const REGEXEC_BUDGET = 1 << 22;
const BUDGET_SPENT = {};
function spend(table) {
    if (--table.budget === 0) throw BUDGET_SPENT;
}

// re_acquire_state(): the state whose nodes are NODES, under any context
// whose hash matches, which only context 0 does.
function re_acquire_state(dfa, table, nodes) {
    spend(table);
    if (nodes.length === 0) return null;
    return table.by_nodes.get(`${nodes}`) ?? create_ci_newstate(dfa, table, nodes);
}

// re_acquire_state_context(): the state built from NODES in CONTEXT.
function re_acquire_state_context(dfa, table, nodes, context) {
    spend(table);
    if (nodes.length === 0) return null;
    return table.by_entrance.get(`${context}:${nodes}`) ?? create_cd_newstate(dfa, table, nodes, context);
}

// The input, as re_string_t presents it from the current start: byte IDX
// of the text after the start.
const byte_at = (mctx, idx) => mctx.string.charCodeAt(mctx.offset + idx);

// re_string_context_at()
function re_string_context_at(mctx, idx) {
    if (idx < 0) return mctx.tip_context;
    if (idx === mctx.len) return CONTEXT_NEWLINE | CONTEXT_ENDBUF;
    return mctx.dfa.word_ops_used && isWord(byte_at(mctx, idx)) ? CONTEXT_WORD : 0;
}

// re_string_reconstruct(): the input from byte IDX on.
function re_string_reconstruct(mctx, idx) {
    mctx.offset = idx;
    mctx.len = mctx.string.length - idx;
    mctx.tip_context = idx === 0 ? CONTEXT_NEWLINE | CONTEXT_BEGBUF
        : mctx.dfa.word_ops_used && isWord(mctx.string.charCodeAt(idx - 1)) ? CONTEXT_WORD : 0;
    mctx.cur_idx = 0;
}

// re_search_internal() for regexec(): tries each start in turn, skipping
// bytes the fastmap rules out, until a match survives
// prune_impossible_nodes().
function re_search_internal(preg, table, string) {
    const { dfa, fastmap, can_be_null } = preg;
    const length = string.length;
    let start = 0;
    let last_start = length;
    const use_fastmap = start !== last_start && !can_be_null;
    // An anchored pattern is tried only at the start.
    if (table.init_state.nodes.length === 0 && table.init_state_word.nodes.length === 0) {
        start = last_start = 0;
    }
    const mctx = {
        dfa, table, string, offset: 0, len: 0, tip_context: 0, cur_idx: 0,
        state_log: [], state_log_top: 0, bkref_ents: [], sub_tops: [],
        max_mb_elem_len: 1, match_last: -1, last_node: 0,
    };
    for (let match_first = start; ; ++match_first) {
        if (match_first < start || last_start < match_first) return REG_NOMATCH;
        if (use_fastmap) {
            while (match_first < last_start && !inSet(fastmap, string.charCodeAt(match_first))) ++match_first;
            if (match_first === last_start
                && !inSet(fastmap, match_first >= length ? 0 : string.charCodeAt(match_first))) {
                return REG_NOMATCH;
            }
        }
        re_string_reconstruct(mctx, match_first);
        mctx.state_log_top = mctx.max_mb_elem_len = 0;
        mctx.bkref_ents.length = 0;
        const match_last = check_matching(mctx);
        if (match_last !== -1) {
            mctx.match_last = match_last;
            mctx.last_node = check_halt_state_context(mctx, mctx.state_log[match_last], match_last);
            if (prune_impossible_nodes(mctx) === REG_NOERROR) return 0;
        }
        // match_ctx_clean()
        mctx.sub_tops.length = 0;
        mctx.bkref_ents.length = 0;
    }
}

// prune_impossible_nodes(): REG_NOERROR when the match the forward pass
// found survives sifting the state log backwards, trying shorter matches
// in turn.
function prune_impossible_nodes(mctx) {
    let match_last = mctx.match_last;
    let halt_node = mctx.last_node;
    const sifted_states = [];
    let lim_states;
    for (;;) {
        lim_states = new Array(match_last + 1).fill(null);
        const sctx = sift_ctx_init(sifted_states, lim_states, halt_node, match_last);
        sift_states_backward(mctx, sctx);
        if (sifted_states[0] || lim_states[0]) break;
        do {
            --match_last;
            if (match_last < 0) return REG_NOMATCH;
        } while (!mctx.state_log[match_last] || !mctx.state_log[match_last].halt);
        halt_node = check_halt_state_context(mctx, mctx.state_log[match_last], match_last);
    }
    merge_state_array(mctx, sifted_states, lim_states, match_last + 1);
    return REG_NOERROR;
}

// acquire_init_state_context()
function acquire_init_state_context(mctx, idx) {
    const { table } = mctx;
    if (!table.init_state.has_constraint) return table.init_state;
    const context = re_string_context_at(mctx, idx - 1);
    if (context & CONTEXT_WORD) return table.init_state_word;
    if (context === 0) return table.init_state;
    if ((context & CONTEXT_BEGBUF) && (context & CONTEXT_NEWLINE)) return table.init_state_begbuf;
    if (context & CONTEXT_NEWLINE) return table.init_state_nl;
    if (context & CONTEXT_BEGBUF) {
        return re_acquire_state_context(mctx.dfa, table, table.init_state.entrance_nodes, context);
    }
    return table.init_state;
}

// check_matching() for the longest match, as a pattern with
// back-references asks: the end of the last match found from this start,
// or -1.
function check_matching(mctx) {
    let match = 0;
    let match_last = -1;
    const cur_str_idx = mctx.cur_idx;
    let cur_state = acquire_init_state_context(mctx, cur_str_idx);
    mctx.state_log[cur_str_idx] = cur_state;
    check_subexp_matching_top(mctx, cur_state.nodes, 0);
    if (cur_state.has_backref) transit_state_bkref(mctx, cur_state.nodes);
    if (cur_state.halt
        && (!cur_state.has_constraint || check_halt_state_context(mctx, cur_state, cur_str_idx))) {
        match_last = cur_str_idx;
        match = 1;
    }
    while (mctx.cur_idx < mctx.len) {
        cur_state = merge_state_with_log(mctx, transit_state(mctx, cur_state));
        if (cur_state === null) {
            cur_state = find_recover_state(mctx);
            if (cur_state === null) break;
        }
        if (cur_state.halt
            && (!cur_state.has_constraint || check_halt_state_context(mctx, cur_state, mctx.cur_idx))) {
            match_last = mctx.cur_idx;
            match = 1;
        }
    }
    return match ? match_last : -1;
}

// check_halt_node_context()
function check_halt_node_context(dfa, node, context) {
    const { type, constraint } = dfa.nodes[node];
    if (type !== 'end') return false;
    return !constraint || !NOT_SATISFY_NEXT_CONSTRAINT(constraint, context);
}

// check_halt_state_context(): the END_OF_RE node that holds here, or 0.
function check_halt_state_context(mctx, state, idx) {
    const context = re_string_context_at(mctx, idx);
    for (const node of state.nodes) if (check_halt_node_context(mctx.dfa, node, context)) return node;
    return 0;
}

// sift_ctx_init()
const sift_ctx_init = (sifted_states, limited_states, last_node, last_str_idx) =>
    ({ sifted_states, limited_states, last_node, last_str_idx, limits: [] });

const STATE_NODE_CONTAINS = (state, node) => state != null && re_node_set_contains(state.nodes, node);

// sift_states_backward(): keeps in SIFTED_STATES only the nodes on some path
// to LAST_NODE at LAST_STR_IDX.
function sift_states_backward(mctx, sctx) {
    let null_cnt = 0;
    let str_idx = sctx.last_str_idx;
    update_cur_sifted_state(mctx, sctx, str_idx, [sctx.last_node]);
    while (str_idx > 0) {
        null_cnt = sctx.sifted_states[str_idx] == null ? null_cnt + 1 : 0;
        if (null_cnt > mctx.max_mb_elem_len) {
            sctx.sifted_states.fill(null, 0, str_idx);
            return;
        }
        const cur_dest = [];
        --str_idx;
        if (mctx.state_log[str_idx]) build_sifted_states(mctx, sctx, str_idx, cur_dest);
        update_cur_sifted_state(mctx, sctx, str_idx, cur_dest);
    }
}

// build_sifted_states()
function build_sifted_states(mctx, sctx, str_idx, cur_dest) {
    const { dfa } = mctx;
    for (const prev_node of mctx.state_log[str_idx].non_eps_nodes) {
        let naccepted = 0;
        if (check_node_accept(mctx, dfa.nodes[prev_node], str_idx)
            && STATE_NODE_CONTAINS(sctx.sifted_states[str_idx + 1], dfa.nexts[prev_node])) {
            naccepted = 1;
        }
        if (naccepted === 0) continue;
        if (sctx.limits.length && check_dst_limits(mctx, sctx.limits, dfa.nexts[prev_node],
            str_idx + naccepted, prev_node, str_idx)) continue;
        re_node_set_insert(cur_dest, prev_node);
    }
}

// clean_state_log_if_needed()
function clean_state_log_if_needed(mctx, next_state_log_idx) {
    const top = mctx.state_log_top;
    if (top < next_state_log_idx) {
        mctx.state_log.fill(null, top + 1, next_state_log_idx + 1);
        mctx.state_log_top = next_state_log_idx;
    }
}

// merge_state_array()
function merge_state_array(mctx, dst, src, num) {
    for (let st_idx = 0; st_idx < num; ++st_idx) {
        if (dst[st_idx] == null) {
            dst[st_idx] = src[st_idx];
        } else if (src[st_idx] != null) {
            dst[st_idx] = re_acquire_state(mctx.dfa, mctx.table,
                re_node_set_init_union(dst[st_idx].nodes, src[st_idx].nodes));
        }
    }
}

// update_cur_sifted_state()
function update_cur_sifted_state(mctx, sctx, str_idx, dest_nodes) {
    const candidates = mctx.state_log[str_idx] == null ? null : mctx.state_log[str_idx].nodes;
    if (dest_nodes.length === 0) {
        sctx.sifted_states[str_idx] = null;
    } else {
        if (candidates) {
            add_epsilon_src_nodes(mctx, dest_nodes, candidates);
            if (sctx.limits.length) {
                check_subexp_limits(mctx.dfa, mctx.table, dest_nodes, candidates, sctx.limits, mctx.bkref_ents, str_idx);
            }
        }
        sctx.sifted_states[str_idx] = re_acquire_state(mctx.dfa, mctx.table, dest_nodes);
    }
    if (candidates && mctx.state_log[str_idx].has_backref) sift_states_bkref(mctx, sctx, str_idx, candidates);
}

// add_epsilon_src_nodes()
function add_epsilon_src_nodes(mctx, dest_nodes, candidates) {
    const state = re_acquire_state(mctx.dfa, mctx.table, dest_nodes);
    if (!state.inveclosure) {
        state.inveclosure = [];
        for (const node of dest_nodes) re_node_set_merge(state.inveclosure, mctx.dfa.inveclosures[node]);
    }
    re_node_set_add_intersect(dest_nodes, candidates, state.inveclosure);
}

// sub_epsilon_src_nodes()
function sub_epsilon_src_nodes(dfa, node, dest_nodes, candidates) {
    const inv_eclosure = dfa.inveclosures[node];
    const except_nodes = [];
    for (const cur_node of inv_eclosure) {
        if (cur_node === node) continue;
        if (IS_EPSILON_NODE(dfa.nodes[cur_node].type)) {
            const edst1 = dfa.edests[cur_node][0];
            const edst2 = dfa.edests[cur_node].length > 1 ? dfa.edests[cur_node][1] : -1;
            if ((!re_node_set_contains(inv_eclosure, edst1) && re_node_set_contains(dest_nodes, edst1))
                || (edst2 > 0 && !re_node_set_contains(inv_eclosure, edst2)
                    && re_node_set_contains(dest_nodes, edst2))) {
                re_node_set_add_intersect(except_nodes, candidates, dfa.inveclosures[cur_node]);
            }
        }
    }
    for (const cur_node of inv_eclosure) {
        if (!re_node_set_contains(except_nodes, cur_node)) re_node_set_remove(dest_nodes, cur_node);
    }
}

// check_dst_limits(): whether going from SRC_NODE at SRC_IDX to DST_NODE at
// DST_IDX crosses the bounds of a group a limiting back-reference matched.
function check_dst_limits(mctx, limits, dst_node, dst_idx, src_node, src_idx) {
    const dst_bkref_idx = search_cur_bkref_entry(mctx, dst_idx);
    const src_bkref_idx = search_cur_bkref_entry(mctx, src_idx);
    for (const limit of limits) {
        const subexp_idx = mctx.dfa.nodes[mctx.bkref_ents[limit].node].opr;
        const dst_pos = check_dst_limits_calc_pos(mctx, limit, subexp_idx, dst_node, dst_idx, dst_bkref_idx);
        const src_pos = check_dst_limits_calc_pos(mctx, limit, subexp_idx, src_node, src_idx, src_bkref_idx);
        if (src_pos !== dst_pos) return true;
    }
    return false;
}

// check_dst_limits_calc_pos_1()
function check_dst_limits_calc_pos_1(mctx, boundaries, subexp_idx, from_node, bkref_idx) {
    const { dfa } = mctx;
    for (const node of dfa.eclosures[from_node]) {
        switch (dfa.nodes[node].type) {
        case 'ref':
            if (bkref_idx !== -1) {
                let e = bkref_idx;
                do {
                    const ent = mctx.bkref_ents[e];
                    if (ent.node !== node) continue;
                    if (!(ent.eps_reachable_subexps_map & subexpBit(subexp_idx))) continue;
                    // Not into the back-reference's own destination: "()\1*\1*".
                    const dst = dfa.edests[node][0];
                    if (dst === from_node) return boundaries & 1 ? -1 : 0;
                    const cpos = check_dst_limits_calc_pos_1(mctx, boundaries, subexp_idx, dst, bkref_idx);
                    if (cpos === -1) return -1;
                    if (cpos === 0 && (boundaries & 2)) return 0;
                    ent.eps_reachable_subexps_map &= ~subexpBit(subexp_idx);
                } while (mctx.bkref_ents[e++].more);
            }
            break;
        case 'open':
            if ((boundaries & 1) && subexp_idx === dfa.nodes[node].opr) return -1;
            break;
        case 'close':
            if ((boundaries & 2) && subexp_idx === dfa.nodes[node].opr) return 0;
            break;
        default:
            break;
        }
    }
    return boundaries & 2 ? 1 : 0;
}

// check_dst_limits_calc_pos(): -1, 0 or 1 for a node before, inside or
// after the group the limit's back-reference matched.
function check_dst_limits_calc_pos(mctx, limit, subexp_idx, from_node, str_idx, bkref_idx) {
    const lim = mctx.bkref_ents[limit];
    if (str_idx < lim.subexp_from) return -1;
    if (lim.subexp_to < str_idx) return 1;
    const boundaries = (str_idx === lim.subexp_from ? 1 : 0) | (str_idx === lim.subexp_to ? 2 : 0);
    if (boundaries === 0) return 0;
    return check_dst_limits_calc_pos_1(mctx, boundaries, subexp_idx, from_node, bkref_idx);
}

// check_subexp_limits(): removes from DEST_NODES the nodes that break a
// limit.
function check_subexp_limits(dfa, table, dest_nodes, candidates, limits, bkref_ents, str_idx) {
    for (const limit of limits) {
        const ent = bkref_ents[limit];
        if (str_idx <= ent.subexp_from || ent.str_idx < str_idx) continue;
        const subexp_idx = dfa.nodes[ent.node].opr;
        if (ent.subexp_to === str_idx) {
            let ops_node = -1;
            let cls_node = -1;
            for (const node of dest_nodes) {
                const { type, opr } = dfa.nodes[node];
                if (type === 'open' && subexp_idx === opr) ops_node = node;
                else if (type === 'close' && subexp_idx === opr) cls_node = node;
            }
            if (ops_node >= 0) sub_epsilon_src_nodes(dfa, ops_node, dest_nodes, candidates);
            if (cls_node >= 0) {
                for (let node_idx = 0; node_idx < dest_nodes.length; ++node_idx) {
                    const node = dest_nodes[node_idx];
                    if (!re_node_set_contains(dfa.inveclosures[node], cls_node)
                        && !re_node_set_contains(dfa.eclosures[node], cls_node)) {
                        sub_epsilon_src_nodes(dfa, node, dest_nodes, candidates);
                        // glibc looks at this index again, and loops for
                        // ever when NODE was not removed; spend a step.
                        spend(table);
                        --node_idx;
                    }
                }
            }
        } else {
            for (let node_idx = 0; node_idx < dest_nodes.length; ++node_idx) {
                const node = dest_nodes[node_idx];
                const { type, opr } = dfa.nodes[node];
                if ((type === 'close' || type === 'open') && subexp_idx === opr) {
                    sub_epsilon_src_nodes(dfa, node, dest_nodes, candidates);
                }
            }
        }
    }
}

// sift_states_bkref(): sifts again from each back-reference at STR_IDX
// whose match leads to a node still sifted in, limited to that match.
function sift_states_bkref(mctx, sctx, str_idx, candidates) {
    const { dfa } = mctx;
    const first_idx = search_cur_bkref_entry(mctx, str_idx);
    if (first_idx === -1) return;
    let local_sctx = null;
    for (const node of candidates) {
        // Not again from where this sift started: "()\1+".
        if (node === sctx.last_node && str_idx === sctx.last_str_idx) continue;
        if (dfa.nodes[node].type !== 'ref') continue;
        let enabled_idx = first_idx;
        do {
            const entry = mctx.bkref_ents[enabled_idx];
            if (entry.node !== node) continue;
            const subexp_len = entry.subexp_to - entry.subexp_from;
            const to_idx = str_idx + subexp_len;
            const dst_node = subexp_len ? dfa.nexts[node] : dfa.edests[node][0];
            if (to_idx > sctx.last_str_idx || sctx.sifted_states[to_idx] == null
                || !STATE_NODE_CONTAINS(sctx.sifted_states[to_idx], dst_node)
                || check_dst_limits(mctx, sctx.limits, node, str_idx, dst_node, to_idx)) continue;
            // A copy of SCTX that shares its state arrays, as the C's
            // structure copy does.
            if (local_sctx === null) local_sctx = { ...sctx, limits: sctx.limits.slice() };
            local_sctx.last_node = node;
            local_sctx.last_str_idx = str_idx;
            re_node_set_insert(local_sctx.limits, enabled_idx);
            const cur_state = local_sctx.sifted_states[str_idx];
            sift_states_backward(mctx, local_sctx);
            if (sctx.limited_states != null) {
                merge_state_array(mctx, sctx.limited_states, local_sctx.sifted_states, str_idx + 1);
            }
            local_sctx.sifted_states[str_idx] = cur_state;
            re_node_set_remove(local_sctx.limits, enabled_idx);
        } while (mctx.bkref_ents[enabled_idx++].more);
    }
}

// transit_state(): the state after the next byte, from the state's
// transition table.
function transit_state(mctx, state) {
    const ch = byte_at(mctx, mctx.cur_idx++);
    if (state.trtable === null) build_trtable(mctx.dfa, mctx.table, state);
    return state.trtable[ch];
}

// merge_state_with_log(): joins the state the bytes lead to with any a
// back-reference already logged here, then follows the back-references.
function merge_state_with_log(mctx, next_state) {
    const cur_idx = mctx.cur_idx;
    if (cur_idx > mctx.state_log_top) {
        mctx.state_log[cur_idx] = next_state;
        mctx.state_log_top = cur_idx;
    } else if (mctx.state_log[cur_idx] == null) {
        mctx.state_log[cur_idx] = next_state;
    } else {
        const log_nodes = mctx.state_log[cur_idx].entrance_nodes;
        const next_nodes = next_state !== null
            ? re_node_set_init_union(next_state.entrance_nodes, log_nodes) : log_nodes;
        const context = re_string_context_at(mctx, mctx.cur_idx - 1);
        next_state = mctx.state_log[cur_idx] = re_acquire_state_context(mctx.dfa, mctx.table, next_nodes, context);
    }
    if (next_state !== null) {
        check_subexp_matching_top(mctx, next_state.nodes, cur_idx);
        if (next_state.has_backref) {
            transit_state_bkref(mctx, next_state.nodes);
            next_state = mctx.state_log[cur_idx];
        }
    }
    return next_state;
}

// find_recover_state(): after a dead end, the next logged state.
function find_recover_state(mctx) {
    let cur_state;
    do {
        const max = mctx.state_log_top;
        let cur_str_idx = mctx.cur_idx;
        do {
            if (++cur_str_idx > max) return null;
            mctx.cur_idx++;
        } while (mctx.state_log[cur_str_idx] == null);
        cur_state = merge_state_with_log(mctx, null);
    } while (cur_state === null);
    return cur_state;
}

// check_subexp_matching_top(): logs each '(' of a group a back-reference
// names.
function check_subexp_matching_top(mctx, cur_nodes, str_idx) {
    const { dfa } = mctx;
    for (const node of cur_nodes) {
        if (dfa.nodes[node].type === 'open' && (dfa.used_bkref_map & subexpBit(dfa.nodes[node].opr))) {
            // match_ctx_add_subtop()
            mctx.sub_tops.push({ node, str_idx, lasts: [], path: null });
        }
    }
}

// transit_state_bkref(): logs where each back-reference in NODES can lead.
function transit_state_bkref(mctx, nodes) {
    const { dfa } = mctx;
    const cur_str_idx = mctx.cur_idx;
    for (const node_idx of nodes) {
        const node = dfa.nodes[node_idx];
        if (node.type !== 'ref') continue;
        if (node.constraint
            && NOT_SATISFY_NEXT_CONSTRAINT(node.constraint, re_string_context_at(mctx, cur_str_idx))) continue;
        let bkc_idx = mctx.bkref_ents.length;
        get_subexp(mctx, node_idx, cur_str_idx);
        for (; bkc_idx < mctx.bkref_ents.length; ++bkc_idx) {
            const bkref_ent = mctx.bkref_ents[bkc_idx];
            if (bkref_ent.node !== node_idx || bkref_ent.str_idx !== cur_str_idx) continue;
            const subexp_len = bkref_ent.subexp_to - bkref_ent.subexp_from;
            const new_dest_nodes = subexp_len === 0
                ? dfa.eclosures[dfa.edests[node_idx][0]] : dfa.eclosures[dfa.nexts[node_idx]];
            const dest_str_idx = cur_str_idx + subexp_len;
            const context = re_string_context_at(mctx, dest_str_idx - 1);
            const dest_state = mctx.state_log[dest_str_idx];
            const prev_nelem = mctx.state_log[cur_str_idx] == null ? 0 : mctx.state_log[cur_str_idx].nodes.length;
            mctx.state_log[dest_str_idx] = re_acquire_state_context(dfa, mctx.table, dest_state == null
                ? new_dest_nodes : re_node_set_init_union(dest_state.entrance_nodes, new_dest_nodes), context);
            // An empty match leaves us here: follow it again.
            if (subexp_len === 0 && mctx.state_log[cur_str_idx].nodes.length > prev_nelem) {
                check_subexp_matching_top(mctx, new_dest_nodes, cur_str_idx);
                transit_state_bkref(mctx, new_dest_nodes);
            }
        }
    }
}

// get_subexp(): logs each match of the group BKREF_NODE names that the
// text at BKREF_STR_IDX repeats, from the group's logged '(' and the first
// ')' of the group in a logged state (find_subexp_node()). The C leaves
// some of these to prune_impossible_nodes() to reject.
function get_subexp(mctx, bkref_node, bkref_str_idx) {
    const { dfa } = mctx;
    const cache_idx = search_cur_bkref_entry(mctx, bkref_str_idx);
    if (cache_idx !== -1) {
        let e = cache_idx;
        do if (mctx.bkref_ents[e].node === bkref_node) return; while (mctx.bkref_ents[e++].more);
    }
    const subexp_num = dfa.nodes[bkref_node].opr;
    for (const sub_top of mctx.sub_tops) {
        if (dfa.nodes[sub_top.node].opr !== subexp_num) continue;
        let sl_str = sub_top.str_idx;
        let bkref_str_off = bkref_str_idx;
        // First the ')' already found for this '('.
        let sub_last_idx;
        for (sub_last_idx = 0; sub_last_idx < sub_top.lasts.length; ++sub_last_idx) {
            const sub_last = sub_top.lasts[sub_last_idx];
            const sl_str_diff = sub_last.str_idx - sl_str;
            if (sl_str_diff > 0) {
                if (bkref_str_off + sl_str_diff > mctx.len) break;
                if (mctx.string.substr(mctx.offset + bkref_str_off, sl_str_diff)
                    !== mctx.string.substr(mctx.offset + sl_str, sl_str_diff)) break;
            }
            bkref_str_off += sl_str_diff;
            sl_str += sl_str_diff;
            get_subexp_sub(mctx, sub_top, sub_last, bkref_node, bkref_str_idx);
        }
        if (sub_last_idx < sub_top.lasts.length) continue;
        if (sub_last_idx > 0) ++sl_str;
        // Then the others.
        for (; sl_str <= bkref_str_idx; ++sl_str) {
            if (sl_str - sub_top.str_idx > 0) {
                if (bkref_str_off >= mctx.len) break;
                if (byte_at(mctx, bkref_str_off++) !== byte_at(mctx, sl_str - 1)) break;
            }
            if (mctx.state_log[sl_str] == null) continue;
            const cls_node = find_subexp_node(dfa, mctx.state_log[sl_str].nodes, subexp_num, 'close');
            if (cls_node === -1) continue;
            if (sub_top.path === null) sub_top.path = { next_idx: 0, array: [] };
            if (check_arrival(mctx, sub_top.path, sub_top.node, sub_top.str_idx, cls_node, sl_str,
                'close') !== REG_NOERROR) continue;
            // match_ctx_add_sublast()
            const sub_last = { node: cls_node, str_idx: sl_str, path: { next_idx: 0, array: [] } };
            sub_top.lasts.push(sub_last);
            get_subexp_sub(mctx, sub_top, sub_last, bkref_node, bkref_str_idx);
        }
    }
}

// get_subexp_sub(): logs the match if the ')' can reach the back-reference.
function get_subexp_sub(mctx, sub_top, sub_last, bkref_node, bkref_str) {
    const err = check_arrival(mctx, sub_last.path, sub_last.node, sub_last.str_idx, bkref_node, bkref_str, 'open');
    if (err !== REG_NOERROR) return err;
    match_ctx_add_entry(mctx, bkref_node, bkref_str, sub_top.str_idx, sub_last.str_idx);
    clean_state_log_if_needed(mctx, bkref_str + sub_last.str_idx - sub_top.str_idx);
    return REG_NOERROR;
}

// find_subexp_node(): the first node of TYPE for group SUBEXP_IDX in NODES.
function find_subexp_node(dfa, nodes, subexp_idx, type) {
    for (const cls_node of nodes) {
        if (dfa.nodes[cls_node].type === type && dfa.nodes[cls_node].opr === subexp_idx) return cls_node;
    }
    return -1;
}

// check_arrival(): whether TOP_NODE at TOP_STR reaches LAST_NODE at
// LAST_STR without passing a node of TYPE for TOP_NODE's group. The
// states on the way are kept in PATH and reused by the next call.
function check_arrival(mctx, path, top_node, top_str, last_node, last_str, type) {
    const { dfa } = mctx;
    const subexp_num = dfa.nodes[top_node].opr;
    let str_idx = path.next_idx ? path.next_idx : top_str;
    // The path's states stand in for the state log meanwhile.
    const backup_state_log = mctx.state_log;
    mctx.state_log = path.array;
    let context = re_string_context_at(mctx, str_idx - 1);
    let next_nodes;
    let cur_state = null;
    if (str_idx === top_str) {
        next_nodes = check_arrival_expand_ecl(dfa, [top_node], subexp_num, type);
    } else {
        cur_state = mctx.state_log[str_idx] ?? null;
        next_nodes = cur_state && cur_state.has_backref ? cur_state.nodes.slice() : [];
    }
    if (str_idx === top_str || (cur_state && cur_state.has_backref)) {
        if (next_nodes.length) expand_bkref_cache(mctx, next_nodes, str_idx, subexp_num, type);
        cur_state = re_acquire_state_context(dfa, mctx.table, next_nodes, context);
        mctx.state_log[str_idx] = cur_state;
    }
    for (let null_cnt = 0; str_idx < last_str && null_cnt <= mctx.max_mb_elem_len;) {
        next_nodes = [];
        if (mctx.state_log[str_idx + 1]) re_node_set_merge(next_nodes, mctx.state_log[str_idx + 1].nodes);
        if (cur_state) check_arrival_add_next_nodes(mctx, str_idx, cur_state.non_eps_nodes, next_nodes);
        ++str_idx;
        if (next_nodes.length) {
            next_nodes = check_arrival_expand_ecl(dfa, next_nodes, subexp_num, type);
            expand_bkref_cache(mctx, next_nodes, str_idx, subexp_num, type);
        }
        context = re_string_context_at(mctx, str_idx - 1);
        cur_state = re_acquire_state_context(dfa, mctx.table, next_nodes, context);
        mctx.state_log[str_idx] = cur_state;
        null_cnt = cur_state === null ? null_cnt + 1 : 0;
    }
    const cur_nodes = mctx.state_log[last_str] == null ? null : mctx.state_log[last_str].nodes;
    path.next_idx = str_idx;
    mctx.state_log = backup_state_log;
    return cur_nodes !== null && re_node_set_contains(cur_nodes, last_node) ? REG_NOERROR : REG_NOMATCH;
}

// check_arrival_add_next_nodes(): adds to NEXT_NODES where each node that
// accepts the byte at STR_IDX leads.
function check_arrival_add_next_nodes(mctx, str_idx, cur_nodes, next_nodes) {
    for (const cur_node of cur_nodes) {
        if (check_node_accept(mctx, mctx.dfa.nodes[cur_node], str_idx)) {
            re_node_set_insert(next_nodes, mctx.dfa.nexts[cur_node]);
        }
    }
}

// check_arrival_expand_ecl(): the epsilon closures of CUR_NODES, stopping
// at a node of TYPE for group EX_SUBEXP.
function check_arrival_expand_ecl(dfa, cur_nodes, ex_subexp, type) {
    const new_nodes = [];
    for (const cur_node of cur_nodes) {
        const eclosure = dfa.eclosures[cur_node];
        if (find_subexp_node(dfa, eclosure, ex_subexp, type) === -1) re_node_set_merge(new_nodes, eclosure);
        else check_arrival_expand_ecl_sub(dfa, new_nodes, cur_node, ex_subexp, type);
    }
    return new_nodes;
}

// check_arrival_expand_ecl_sub()
function check_arrival_expand_ecl_sub(dfa, dst_nodes, target, ex_subexp, type) {
    for (let cur_node = target; !re_node_set_contains(dst_nodes, cur_node);) {
        if (dfa.nodes[cur_node].type === type && dfa.nodes[cur_node].opr === ex_subexp) {
            if (type === 'close') re_node_set_insert(dst_nodes, cur_node);
            break;
        }
        re_node_set_insert(dst_nodes, cur_node);
        if (dfa.edests[cur_node].length === 0) break;
        if (dfa.edests[cur_node].length === 2) {
            check_arrival_expand_ecl_sub(dfa, dst_nodes, dfa.edests[cur_node][1], ex_subexp, type);
        }
        cur_node = dfa.edests[cur_node][0];
    }
}

// expand_bkref_cache(): follows the logged back-reference matches from
// CUR_NODES at CUR_STR.
function expand_bkref_cache(mctx, cur_nodes, cur_str, subexp_num, type) {
    const { dfa } = mctx;
    const cache_idx_start = search_cur_bkref_entry(mctx, cur_str);
    if (cache_idx_start === -1) return;
    for (let restart = true; restart;) {
        restart = false;
        let e = cache_idx_start;
        do {
            const ent = mctx.bkref_ents[e];
            if (!re_node_set_contains(cur_nodes, ent.node)) continue;
            const to_idx = cur_str + ent.subexp_to - ent.subexp_from;
            if (to_idx === cur_str) {
                // An empty match: everything here must be checked again.
                const next_node = dfa.edests[ent.node][0];
                if (re_node_set_contains(cur_nodes, next_node)) continue;
                re_node_set_merge(cur_nodes, check_arrival_expand_ecl(dfa, [next_node], subexp_num, type));
                restart = true;
                break;
            }
            const next_node = dfa.nexts[ent.node];
            let union_set;
            if (mctx.state_log[to_idx]) {
                if (re_node_set_contains(mctx.state_log[to_idx].nodes, next_node)) continue;
                union_set = mctx.state_log[to_idx].nodes.slice();
                re_node_set_insert(union_set, next_node);
            } else {
                union_set = [next_node];
            }
            mctx.state_log[to_idx] = re_acquire_state(dfa, mctx.table, union_set);
        } while (mctx.bkref_ents[e++].more);
    }
}

// build_trtable() and group_nodes_into_DFAstates(): the state's transition
// table, one destination state per group of bytes that lead to the same
// nodes.
function build_trtable(dfa, table, state) {
    const dests_node = [];
    const dests_ch = [];
    const ndests = group_nodes_into_DFAstates(dfa, state, dests_node, dests_ch);
    state.trtable = new Array(256).fill(null);
    if (ndests === 0) return;
    const dest_states = [];
    const dest_states_word = [];
    const dest_states_nl = [];
    const acceptable = new Uint8Array(256);
    for (let i = 0; i < ndests; ++i) {
        const follows = [];
        for (const node of dests_node[i]) {
            const next_node = dfa.nexts[node];
            if (next_node !== -1) re_node_set_merge(follows, dfa.eclosures[next_node]);
        }
        dest_states[i] = re_acquire_state_context(dfa, table, follows, 0);
        if (dest_states[i].has_constraint) {
            dest_states_word[i] = re_acquire_state_context(dfa, table, follows, CONTEXT_WORD);
            dest_states_nl[i] = re_acquire_state_context(dfa, table, follows, CONTEXT_NEWLINE);
        } else {
            dest_states_word[i] = dest_states_nl[i] = dest_states[i];
        }
        for (let ch = 0; ch < 256; ch++) acceptable[ch] |= dests_ch[i][ch];
    }
    for (let ch = 0; ch < 256; ch++) {
        if (!acceptable[ch]) continue;
        let j = 0;
        while (!dests_ch[j][ch]) ++j;
        // dfa->word_char holds the word bytes only after init_word_char().
        state.trtable[ch] = dfa.word_ops_used && isWord(ch) ? dest_states_word[j] : dest_states[j];
    }
    // A newline leads to the newline context's state.
    if (acceptable[10]) {
        for (let j = 0; j < ndests; ++j) {
            if (dests_ch[j][10]) {
                state.trtable[10] = dest_states_nl[j];
                break;
            }
        }
    }
}

const isEmpty = (bitset) => bitset.every((b) => b === 0);
function group_nodes_into_DFAstates(dfa, state, dests_node, dests_ch) {
    let ndests = 0;
    const cur_nodes = state.nodes;
    for (let i = 0; i < cur_nodes.length; ++i) {
        const { type, opr, constraint } = dfa.nodes[cur_nodes[i]];
        if (type !== 'set' && type !== 'period') continue;
        let accepts = new Uint8Array(256);
        for (let ch = 0; ch < 256; ch++) accepts[ch] = inSet(opr, ch) ? 1 : 0;
        // Only the bytes the constraint on the next byte allows.
        if (constraint) {
            if (constraint & NEXT_NEWLINE_CONSTRAINT) {
                const accepts_newline = accepts[10];
                accepts.fill(0);
                if (!accepts_newline) continue;
                accepts[10] = 1;
            }
            if (constraint & NEXT_ENDBUF_CONSTRAINT) continue;
            if (constraint & NEXT_WORD_CONSTRAINT) {
                for (let ch = 0; ch < 256; ch++) if (!(dfa.word_ops_used && isWord(ch))) accepts[ch] = 0;
                if (isEmpty(accepts)) continue;
            }
            if (constraint & NEXT_NOTWORD_CONSTRAINT) {
                for (let ch = 0; ch < 256; ch++) if (dfa.word_ops_used && isWord(ch)) accepts[ch] = 0;
                if (isEmpty(accepts)) continue;
            }
        }
        // Split the groups that the bytes cut across.
        let j;
        for (j = 0; j < ndests; ++j) {
            const intersec = accepts.map((b, ch) => b & dests_ch[j][ch]);
            if (isEmpty(intersec)) continue;
            const remains = accepts.map((b, ch) => ~b & dests_ch[j][ch] & 1);
            accepts = accepts.map((b, ch) => b & ~dests_ch[j][ch] & 1);
            if (!isEmpty(remains)) {
                dests_ch[ndests] = remains;
                dests_ch[j] = intersec;
                dests_node[ndests] = dests_node[j].slice();
                ++ndests;
            }
            re_node_set_insert(dests_node[j], cur_nodes[i]);
            if (isEmpty(accepts)) break;
        }
        if (j === ndests) {
            dests_ch[ndests] = accepts;
            dests_node[ndests] = [cur_nodes[i]];
            ++ndests;
        }
    }
    return ndests;
}

// check_node_accept(): whether the node accepts the byte at IDX and the
// byte after it meets its constraint.
function check_node_accept(mctx, node, idx) {
    if (node.type !== 'set' && node.type !== 'period') return false;
    if (!inSet(node.opr, byte_at(mctx, idx))) return false;
    return !node.constraint
        || !NOT_SATISFY_NEXT_CONSTRAINT(node.constraint, re_string_context_at(mctx, idx));
}

// match_ctx_add_entry(): logs that back-reference NODE at STR_IDX can
// match the text from FROM to TO. eps_reachable_subexps_map caches what
// check_dst_limits_calc_pos_1() finds; a non-empty match reaches nothing.
function match_ctx_add_entry(mctx, node, str_idx, from, to) {
    const ents = mctx.bkref_ents;
    if (ents.length > 0 && ents[ents.length - 1].str_idx === str_idx) ents[ents.length - 1].more = true;
    ents.push({ node, str_idx, subexp_from: from, subexp_to: to,
        eps_reachable_subexps_map: from === to ? -1 : 0, more: false });
    if (mctx.max_mb_elem_len < to - from) mctx.max_mb_elem_len = to - from;
}

// search_cur_bkref_entry(): the first logged back-reference match at
// STR_IDX, or -1.
function search_cur_bkref_entry(mctx, str_idx) {
    const ents = mctx.bkref_ents;
    let left = 0;
    let right = ents.length;
    while (left < right) {
        const mid = (left + right) >> 1;
        if (ents[mid].str_idx < str_idx) left = mid + 1;
        else right = mid;
    }
    return left < ents.length && ents[left].str_idx === str_idx ? left : -1;
}
