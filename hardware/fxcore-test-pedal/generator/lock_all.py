"""Lock every track and via (and drop the old FXCORE_3V3 zone), so the next Freerouting pass keeps
them and its session holds only new copper. Usage: python3 generator/lock_all.py fxcore_test_pedal"""
import sys, pcbnew
base = sys.argv[1]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
zs = b.Zones()
for z in [zs[i] for i in range(zs.size())]:
    if z.GetZoneName() == "FXCORE_3V3":
        b.Delete(z)
n = 0
for t in b.GetTracks():
    t.SetLocked(True); n += 1
pcbnew.SaveBoard(base + ".kicad_pcb", b)
print("locked", n)
