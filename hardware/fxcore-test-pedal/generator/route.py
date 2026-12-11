"""Export a Specctra DSN for Freerouting, with a wider 'power' net class.

Usage: python3 generator/route.py fxcore_test_pedal fxcore_test_pedal.dsn
Then route it with Freerouting (or KiCad's Freerouting plugin) and import the .ses in KiCad:
PCB Editor -> File -> Import -> Specctra Session.
"""
import re, sys, pcbnew
base, dsn = sys.argv[1], sys.argv[2]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
assert pcbnew.ExportSpecctraDSN(b, dsn)
s = open(dsn).read()
POWER = ["/+3V3", "/+3V3A", "/+5VA", "/+9V", "/+9V_D", "/+9V_IN", "/+9V_P", "/VBUS", "/VREF"]
m = re.search(r'\(class kicad_default "" (.*?)\n\s*\(circuit', s, re.S)
names = m.group(1).split()
default = [n for n in names if n not in POWER]
s = s[:m.start()] + '(class kicad_default "" ' + " ".join(default) + "\n      (circuit" + s[m.end():]
power = ('    (class power ' + " ".join(POWER) +
         '\n      (circuit\n        (use_via Via[0-3]_600:300_um)\n      )\n'
         '      (rule\n        (width 500)\n        (clearance 250)\n      )\n    )\n')
i = s.index('    (class kicad_default')
s = s[:i] + power + s[i:]
# Keep copper away from routed edges: shrink the boundary and grow the cutout keepout by EDGE_MARGIN.
EDGE_MARGIN = 400          # um; KiCad's copper-to-edge check is 0.5 mm, Freerouting already keeps ~0.2 mm
try:
    from shapely.geometry import Polygon
    def nums(txt): return [float(v) for v in txt.split()]
    mb = re.search(r'\(boundary\s*\(path pcb 0\s+([-0-9.\s]+)\)', s)
    xy = nums(mb.group(1)); poly = Polygon(list(zip(xy[0::2], xy[1::2])))
    inner = poly.buffer(-EDGE_MARGIN, join_style=2)
    ring = " ".join(f"{x:.0f} {y:.0f}" for x, y in list(inner.exterior.coords))
    s = s[:mb.start(1)] + ring + s[mb.end(1):]
    mk = re.search(r'\(keepout "" \(polygon signal 0\s+([-0-9.\s]+)\)\)', s)
    if mk:
        xy = nums(mk.group(1)); kp = Polygon(list(zip(xy[0::2], xy[1::2]))).buffer(EDGE_MARGIN)
        ring = " ".join(f"{x:.0f} {y:.0f}" for x, y in list(kp.exterior.coords))
        s = s[:mk.start(1)] + ring + s[mk.end(1):]
except ImportError:
    print("shapely not installed: no extra edge margin")
open(dsn, "w").write(s)
print(f"{dsn}: {len(default)} signal nets at 0.2 mm, {len(POWER)} power nets at 0.5 mm")
