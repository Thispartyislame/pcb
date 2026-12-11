"""Run KiCad's DRC on the board and summarise it. Usage: python3 generator/drc.py fxcore_test_pedal [report]"""
import sys, re, collections, pcbnew
base = sys.argv[1]; rpt = sys.argv[2] if len(sys.argv) > 2 else "/tmp/drc.rpt"
b = pcbnew.LoadBoard(base + ".kicad_pcb")
pcbnew.WriteDRCReport(b, rpt, pcbnew.EDA_UNITS_MILLIMETRES, True)
txt = open(rpt).read()
c = collections.Counter(re.findall(r"^\[(\w+)\]", txt, re.M))
for k, v in c.most_common(): print(f"{v:4d} {k}")
print(re.findall(r"\*\* Found .*", txt))
