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
open(dsn, "w").write(s)
print(f"{dsn}: {len(default)} signal nets at 0.2 mm, {len(POWER)} power nets at 0.5 mm")
