"""Delete the track pieces and vias that KiCad's DRC reports as dangling, repeating until it reports
none. Only items DRC itself names are touched. Usage: python3 generator/clean_dangling.py fxcore_test_pedal"""
import re, sys, pcbnew
base = sys.argv[1]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
pat = re.compile(r"^\[(track_dangling|via_dangling)\].*?\n.*?\n\s+@\(([-0-9.]+) mm, ([-0-9.]+) mm\): (Track|Via) \[([^\]]*)\](?: on ([^,\s]+)(?:, length ([0-9.]+) mm)?)?", re.M)
total = 0
for _ in range(200):
    pcbnew.WriteDRCReport(b, "/tmp/_dangling.rpt", pcbnew.EDA_UNITS_MILLIMETRES, True)
    hits = pat.findall(open("/tmp/_dangling.rpt").read())
    if not hits: break
    dead = []
    for kind, x, y, typ, net, layer, length in hits:
        p = pcbnew.VECTOR2I(pcbnew.FromMM(float(x)), pcbnew.FromMM(float(y)))
        for t in b.GetTracks():
            if t.GetNetname() != net or t in dead: continue
            if typ == "Via" and t.Type() == pcbnew.PCB_VIA_T and (t.GetPosition() - p).EuclideanNorm() < 2000:
                dead.append(t); break
            if typ == "Track" and t.Type() != pcbnew.PCB_VIA_T and t.GetLayerName() == layer and \
               abs(pcbnew.ToMM(t.GetLength()) - float(length)) < 0.001 and \
               min((t.GetStart() - p).EuclideanNorm(), (t.GetEnd() - p).EuclideanNorm(), (t.GetCenter() - p).EuclideanNorm()) < 2000:
                dead.append(t); break
    if not dead: break
    for t in dead: b.Delete(t)
    total += len(dead)
pcbnew.SaveBoard(base + ".kicad_pcb", b)
print("dangling pieces removed:", total)
