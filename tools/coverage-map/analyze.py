#!/usr/bin/env python3
"""Turn a coverage run's profiles into the per-file and per-function map.

  python3 tools/coverage-map/analyze.py <rundir> <outdir> --recorder <dir>

<rundir>/prof/<group>/*.profraw come from covrun.mjs; <dir> is the coverage
build the run used (tools/instrumented-recorder/build.sh coverage). The
script refuses a build whose BUILD-INFO.json names another source commit or
patch set than this checkout's, because its line numbers would not match.
Writes into <outdir>:
  profdata/<group>.profdata, all.profdata
  coverage.lcov                 llvm-cov lcov export of every game
  coverage-files.json           per C file: lines, branches, functions
  coverage-functions.json       per function: lines, branches, entry count,
                                largest unexecuted block, port status
  uncovered-functions.json      src/*.c functions no game entered, by size
  thin-functions.json           entered src/*.c functions, by unexecuted lines
  totals.json                   src/*.c totals over every game
"""
import json, os, re, subprocess, sys, glob, collections, hashlib

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
JSREPO = os.environ.get('JSREPO', REPO)  # whose js/ gives the port status
PROFDATA, LLVMCOV = 'llvm-profdata-18', 'llvm-cov-18'

if len(sys.argv) != 5 or sys.argv[3] != '--recorder':
    sys.exit('usage: analyze.py <rundir> <outdir> --recorder <dir>')
rundir, outdir, REC = sys.argv[1], sys.argv[2], os.path.abspath(sys.argv[4])
BIN = REC + '/src/nethack'
UP = REPO + '/nethack-c/upstream'
PATCHES = REPO + '/nethack-c/patches'
os.makedirs(outdir + '/profdata', exist_ok=True)


def sh(args, **kw):
    return subprocess.run(args, check=True, capture_output=True, text=True, **kw).stdout


# 0. The build must come from this checkout's source and patches.
info = json.load(open(REC + '/BUILD-INFO.json'))
head = sh(['git', '-C', UP, 'rev-parse', 'HEAD']).strip()
patches = {f: hashlib.sha256(open(os.path.join(PATCHES, f), 'rb').read()).hexdigest()
           for f in sorted(os.listdir(PATCHES)) if f.endswith('.patch')}
if info.get('variant') != 'coverage' or info['upstream'] != head or info['patches'] != patches:
    sys.exit(f'{REC} was built from another source commit or patch set; rebuild it')


# 1. One indexed profile per group, then their union.
groups = sorted(os.listdir(rundir + '/prof'))
for g in groups:
    raws = glob.glob(f'{rundir}/prof/{g}/*.profraw')
    sh([PROFDATA, 'merge', '-sparse', '-o', f'{outdir}/profdata/{g}.profdata', *raws])
allprof = f'{outdir}/profdata/all.profdata'
sh([PROFDATA, 'merge', '-sparse', '-o', allprof, *[f'{outdir}/profdata/{g}.profdata' for g in groups]])

# 2. Gameplay files: src/*.c. win/tty/*.c reported separately.
src_files = sorted(glob.glob(REC + '/src/*.c'))
tty_files = sorted(glob.glob(REC + '/win/tty/*.c'))


def totals(prof, files):
    d = json.loads(sh([LLVMCOV, 'export', '-summary-only', BIN, '-instr-profile=' + prof, *files]))
    t = d['data'][0]['totals']
    return {k: {'count': t[k]['count'], 'covered': t[k]['covered']} for k in ('lines', 'branches', 'functions', 'regions')}


json.dump({'groups': groups, 'src': totals(allprof, src_files)}, open(outdir + '/totals.json', 'w'), indent=1)

# 4. Line and branch data (lcov) and function extents (JSON).
lcov = sh([LLVMCOV, 'export', '-format=lcov', BIN, '-instr-profile=' + allprof, *src_files, *tty_files])
open(outdir + '/coverage.lcov', 'w').write(lcov)
DA = collections.defaultdict(dict)      # file -> line -> count
BR = collections.defaultdict(list)      # file -> [(line, taken)]
cur = None
for l in lcov.splitlines():
    if l.startswith('SF:'):
        cur = l[3:]
    elif l.startswith('DA:'):
        ln, c = l[3:].split(',')[:2]
        DA[cur][int(ln)] = int(c)
    elif l.startswith('BRDA:'):
        ln, _, _, t = l[5:].split(',')
        BR[cur].append((int(ln), 0 if t == '-' else int(t)))

fj = json.loads(sh([LLVMCOV, 'export', '-skip-expansions', BIN, '-instr-profile=' + allprof,
                    *src_files, *tty_files]))['data'][0]


# 5. Functions the recorder patches add: absent from the upstream file.
def upstream_text(rel):
    p = os.path.join(UP, rel)
    return open(p, errors='replace').read() if os.path.exists(p) else ''


uptext = {}


patchtext = '\n'.join(l for p in glob.glob(PATCHES + '/*.patch')
                      for l in open(p, errors='replace').read().splitlines() if l.startswith('+'))


def patch_added(rel, name):
    # Absent from the upstream file and named on a line the patches add.
    # (sfbase.c's sfo_/sfi_ functions are macro-generated upstream code.)
    if rel not in uptext:
        uptext[rel] = upstream_text(rel)
    pat = r'\b' + re.escape(name) + r'\s*\('
    return not re.search(pat, uptext[rel]) and bool(re.search(pat, patchtext))


# 6. Port status: JavaScript definitions and note_unported sites.
jsdefs = collections.defaultdict(set)
unported = collections.defaultdict(set)
defre = re.compile(r'(?:function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|(?:^|[\s,{])([A-Za-z_$][\w$]*)\s*[:=]\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)|^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{)', re.M)
unre = re.compile(r"note_unported\(\s*['\"`]([\w.\-/]+\.c)\s+([\w]+)")
for p in glob.glob(JSREPO + '/js/**/*.js', recursive=True):
    rel = os.path.relpath(p, REPO)
    t = open(p, errors='replace').read()
    for m in defre.finditer(t):
        n = m.group(1) or m.group(2) or m.group(3)
        if n not in ('if', 'for', 'while', 'switch', 'catch', 'function', 'return'):
            jsdefs[n].add(rel)
    for m in unre.finditer(t):
        unported[(m.group(1), m.group(2))].add(rel)

# 7. Per-file and per-function tables.
files_out = {}
for f in fj['files']:
    rel = os.path.relpath(f['filename'], REC)
    s = f['summary']
    files_out[rel] = {k: {'count': s[k]['count'], 'covered': s[k]['covered']}
                      for k in ('lines', 'branches', 'functions', 'regions')}
json.dump(files_out, open(outdir + '/coverage-files.json', 'w'), indent=1)

funcs = []
for fn in fj['functions']:
    path = fn['filenames'][0]
    rel = os.path.relpath(path, REC)
    if not (rel.startswith('src/') or rel.startswith('win/tty/')):
        continue
    name = fn['name'].split(':')[-1]
    own = [r for r in fn['regions'] if r[5] == 0 and r[7] == 0]  # code regions in the function's own file
    if not own:
        continue
    start, end = own[0][0], own[0][2]
    da = sorted((ln, c) for ln, c in DA[path].items() if start <= ln <= end)
    lines = len(da)
    covered = sum(1 for _, c in da if c > 0)
    br = [t for ln, t in BR[path] if start <= ln <= end]
    # Largest run of consecutive instrumented lines none of which ran.
    best, run = (0, None, None), [0, None, None]
    for ln, c in da:
        if c == 0:
            run = [run[0] + 1, run[1] or ln, ln]
            if run[0] > best[0]:
                best = tuple(run)
        else:
            run = [0, None, None]
    cfile = os.path.basename(rel)
    js = sorted(jsdefs.get(name, ()))
    un = sorted(unported.get((cfile, name), ()))
    funcs.append({
        'file': rel, 'function': name, 'start': start, 'end': end, 'entries': fn['count'],
        'lines': lines, 'linesCovered': covered, 'linesUncovered': lines - covered,
        'branches': len(br), 'branchesCovered': sum(1 for t in br if t > 0),
        'largestUncoveredBlock': {'lines': best[0], 'from': best[1], 'to': best[2]},
        'patchAdded': patch_added(rel, name),
        'js': js, 'noteUnported': un,
        'portStatus': 'js' if js else ('note_unported' if un else 'none'),
    })
# A static function compiled into several objects appears once per object; keep one.
seen, uniq = set(), []
for f in funcs:
    k = (f['file'], f['function'], f['start'])
    if k not in seen:
        seen.add(k)
        uniq.append(f)
funcs = uniq
json.dump(funcs, open(outdir + '/coverage-functions.json', 'w'), indent=0)

game = [f for f in funcs if f['file'].startswith('src/') and not f['patchAdded']]
unc = sorted([f for f in game if f['entries'] == 0], key=lambda f: -f['lines'])
thin = sorted([f for f in game if f['entries'] > 0 and f['linesUncovered'] > 0],
              key=lambda f: (-f['linesUncovered'], -f['largestUncoveredBlock']['lines']))
json.dump(unc, open(outdir + '/uncovered-functions.json', 'w'), indent=0)
json.dump(thin, open(outdir + '/thin-functions.json', 'w'), indent=0)
print(json.dumps(totals(allprof, src_files)))
print('gameplay functions', len(game), 'never entered', len(unc), 'entered with gaps', len(thin))
