# Reduced subset: keep each family's evenly spaced share of the design lines,
# index floor((i + 0.5) * N / k), in design order, lines byte-for-byte.
import json, sys
design, alloc, out = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(design, 'rb').read().split(b'\n')
lines = [l for l in lines if l]
want = dict((f, int(n)) for f, n in (p.split(':') for p in open(alloc).read().strip().split(',')))
fam = {}
for i, l in enumerate(lines):
    fam.setdefault(json.loads(l)['family'], []).append(i)
keep = set()
for f, idx in fam.items():
    k = want.get(f, 0); N = len(idx)
    assert k <= N, f
    for j in range(k):
        keep.add(idx[int((j + 0.5) * N / k)])
assert set(want) <= set(fam), set(want) - set(fam)
with open(out, 'wb') as o:
    for i, l in enumerate(lines):
        if i in keep: o.write(l + b'\n')
print(len(keep))
