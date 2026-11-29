"""Rank dat/*.lua files by Lua lines no game executed.

    python3 tools/coverage-map/luacov-analyze.py <outdir> --recorder <dir> <lua.jsonl>...

Reads covrun.mjs's lua.jsonl rows and counts each row's group as one game
set. Executable lines are the lines that carry at least one instruction in
`luac -p -l -l` of the bundled Lua (the uninstrumented luac that
tools/instrumented-recorder/build.sh coverage builds), not counting
VARARGPREP, which every vararg function, including each chunk's main
function, executes on its first line. Sources are the installed copies the
recorder loads (<dir>/install/games/lib/nethackdir).

Writes <outdir>/lua-ranked.json (every file, by unexecuted lines),
never-run.json (files no game loaded), summary.json and lua-coverage.lcov.
An executed line that luac does not list as executable means the counter and
the listing disagree; summary.json lists such lines under
executedLinesNotExecutable, and the script exits 1.
"""
import collections
import json
import os
import re
import subprocess
import sys

if len(sys.argv) < 5 or sys.argv[2] != '--recorder':
    sys.exit('usage: luacov-analyze.py <outdir> --recorder <dir> <lua.jsonl>...')
REC = os.path.abspath(sys.argv[3])
LUAC = f'{REC}/luac/nhlua/lua/src/luac'
SRC = f'{REC}/install/games/lib/nethackdir'

INS = re.compile(r'^\t\d+\t\[(\d+)\]\t(\w+)')
FUNC = re.compile(r'^(main|function) <[^:]*:(\d+),(\d+)>')
NAMED = [re.compile(r'^\s*(?:local\s+)?function\s+([\w.:]+)\s*\('),
         re.compile(r'([\w.\[\]"]+)\s*=\s*function\s*\('),
         re.compile(r'^\s*(?:local\s+)?([\w.]+)\s*=\s*function\b')]


def listing(path):
    """Executable lines and function extents [(first, last)] of one file."""
    out = subprocess.run([LUAC, '-p', '-l', '-l', path], capture_output=True, text=True, check=True).stdout
    lines, funcs, prep = set(), [], set()
    for l in out.splitlines():
        m = FUNC.match(l)
        if m and m.group(1) == 'function':
            funcs.append((int(m.group(2)), int(m.group(3))))
            continue
        m = INS.match(l)
        if m:
            (prep if m.group(2) == 'VARARGPREP' else lines).add(int(m.group(1)))
    return lines, funcs, prep - lines


def ranges(lines):
    out, run = [], None
    for x in sorted(lines):
        if run and x == run[1] + 1:
            run[1] = x
        else:
            run = [x, x]
            out.append(run)
    return out


def func_name(src, first):
    text = src[first - 1] if 0 < first <= len(src) else ''
    for r in NAMED:
        m = r.search(text)
        if m:
            return m.group(1)
    return f'function@{first}'


def blocks(unexec, executable, src, funcs):
    """Unexecuted runs, joining lines with no executable line between them,
    each named by the innermost function holding it."""
    exe = sorted(executable)
    pos = {x: i for i, x in enumerate(exe)}
    out, cur = [], None
    for x in exe:
        if x in unexec:
            if cur and pos[x] == pos[cur['last']] + 1:
                cur['last'] = x
                cur['lines'] += 1
            else:
                cur = {'first': x, 'last': x, 'lines': 1}
                out.append(cur)
    for b in out:
        inner = [f for f in funcs if f[0] <= b['first'] and b['last'] <= f[1]]
        if inner:
            f = min(inner, key=lambda f: f[1] - f[0])
            b['function'] = func_name(src, f[0])
            b['functionLines'] = [f[0], f[1]]
        else:
            b['function'] = '(main chunk)'
    return sorted(out, key=lambda b: -b['lines'])


def main():
    outdir, jsonl = sys.argv[1], sys.argv[4:]
    executed = collections.defaultdict(set)     # file -> lines run by some game
    setlines = collections.defaultdict(set)     # set -> {(file, line)}
    insns = collections.Counter()                # file -> instructions run
    ngames = collections.Counter()               # file -> games that ran it
    byset = collections.defaultdict(collections.Counter)
    sets = collections.Counter()
    other = 0
    rows = {}  # a resumed run can repeat a row; keep the last one of each id
    for path in jsonl:
        for line in open(path):
            if line.strip():
                row = json.loads(line)
                rows[row['id']] = row
    for row in rows.values():
        st = row['group']
        sets[st] += 1
        other += row['other']
        for f, lines in row['files'].items():
            executed[f] |= {int(x) for x in lines}
            setlines[st] |= {(f, int(x)) for x in lines}
            insns[f] += sum(lines.values())
            ngames[f] += 1
            byset[f][st] += 1
    files = sorted(f for f in os.listdir(SRC) if f.endswith('.lua'))
    unknown = sorted(set(executed) - set(files))
    ranked, lcov, strays = [], [], {}
    T = E = 0
    exeset = set()
    for f in files:
        src = open(os.path.join(SRC, f), encoding='utf8', errors='replace').read().split('\n')
        exe, funcs, prep = listing(os.path.join(SRC, f))
        run = executed.get(f, set())
        hit = run & exe
        stray = sorted(run - exe - prep)  # lines with only VARARGPREP are expected
        if stray:
            strays[f] = stray
        un = exe - hit
        exeset |= {(f, x) for x in exe}
        T += len(exe)
        E += len(hit)
        ranked.append({
            'file': f, 'executable': len(exe), 'executed': len(hit), 'unexecuted': len(un),
            'pct': round(100 * len(hit) / len(exe), 2) if exe else None,
            'games': ngames[f], 'gamesBySet': dict(sorted(byset[f].items())),
            'instructions': insns[f],
            'functions': len(funcs),
            'functionsEntered': sum(1 for a, b in funcs if any(a <= x <= b for x in hit)),
            'unexecutedRanges': ranges(un),
            'largestBlocks': blocks(un, exe, src, funcs)[:10],
        })
        lcov.append(f'SF:{f}\n' + ''.join(f'DA:{x},{1 if x in hit else 0}\n' for x in sorted(exe))
                    + f'LF:{len(exe)}\nLH:{len(hit)}\nend_of_record\n')
    ranked.sort(key=lambda r: (-r['unexecuted'], r['file']))
    never = [{'file': r['file'], 'executable': r['executable']} for r in ranked if r['games'] == 0]
    os.makedirs(outdir, exist_ok=True)
    json.dump(ranked, open(os.path.join(outdir, 'lua-ranked.json'), 'w'), indent=1)
    json.dump(never, open(os.path.join(outdir, 'never-run.json'), 'w'), indent=1)
    open(os.path.join(outdir, 'lua-coverage.lcov'), 'w').write(''.join(lcov))
    nsets = collections.Counter(x for ls in setlines.values() for x in ls & exeset)
    summary = {
        'games': sum(sets.values()), 'sets': dict(sorted(sets.items())),
        'files': len(files), 'filesRun': sum(1 for r in ranked if r['games']),
        'executableLines': T, 'executedLines': E, 'pct': round(100 * E / T, 2),
        'instructionsOutsideFiles': other,
        # executable lines each set ran, and those no other set ran
        'bySet': {st: {'executed': len(ls & exeset), 'only': sum(1 for x in ls & exeset if nsets[x] == 1)}
                  for st, ls in sorted(setlines.items())},
        'chunksNotInDat': unknown, 'executedLinesNotExecutable': strays,
    }
    json.dump(summary, open(os.path.join(outdir, 'summary.json'), 'w'), indent=1)
    print(json.dumps({k: v for k, v in summary.items() if k != 'executedLinesNotExecutable'}))
    print('strays:', {k: len(v) for k, v in strays.items()})
    if strays:
        sys.exit(1)


main()
