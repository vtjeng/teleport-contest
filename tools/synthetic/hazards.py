# Recording hazards (README.md, "Hazards") in a games file:
# 1. #wizloaddes Val-goal at most once a game (the name is typed as single
#    keys, so join every run of one-character strings before matching);
# 2. S_pet_override only as look20's '7', and nothing else mapped to '7'.
import json, sys, re
def runs(x, out):
    if isinstance(x, list):
        cur = []
        for v in x:
            if isinstance(v, str) and len(v) == 1: cur.append(v)
            else:
                if cur: out.append(''.join(cur)); cur = []
                runs(v, out)
        if cur: out.append(''.join(cur))
    elif isinstance(x, dict):
        for v in x.values(): runs(v, out)
    elif isinstance(x, str): out.append(x)
bad = 0; loads = {}; po = {}
for l in open(sys.argv[1]):
    g = json.loads(l); s = []
    segs = g['segments'] if 'segments' in g else g['recipe']['segments']
    for sg in segs: runs(sg.get('modeOpts'), s)
    n = sum(t.count('Val-goal') for t in s)
    if n: loads[g['id']] = (g['family'], n)
    if n > 1 or (n and g['family'] != 'late20'): bad += 1; print('VALGOAL', g['id'], g['family'], n)
    for sg in segs:
        rc = sg['nethackrc']
        for m in re.finditer(r'S_pet_override:([^,\n]*)', rc):
            po.setdefault(g['id'], (g['family'], m.group(1)))
            if g['family'] != 'look20' or m.group(1) != '7': bad += 1; print('PETOVR', g['id'], g['family'], m.group(1))
        if 'S_pet_override' in rc:
            others = [m.group(0) for m in re.finditer(r'S_\w+:7\b|boulder:7\b', rc) if not m.group(0).startswith('S_pet_override')]
            if others: bad += 1; print('SEVEN', g['id'], others)
fams = {}
for i, (f, n) in loads.items(): fams[f] = fams.get(f, 0) + 1
print(f'{sys.argv[1]}: Val-goal loads in {len(loads)} games {fams}; pet override in {len(po)} games {sorted(set(po.values()))}; violations {bad}')
sys.exit(1 if bad else 0)
