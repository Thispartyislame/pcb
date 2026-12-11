"""Import a Freerouting Specctra session (.ses) into the board: tracks and vias only.

Usage: python3 generator/import_ses.py fxcore_test_pedal routed.ses [--keep]
Removes existing tracks/vias first (with --keep it adds to them: Freerouting leaves the fixed,
pre-placed copper out of the session, so use --keep after prepare_route.py), keeps footprints where they are (placement in the .ses is ignored),
then refills the zones and saves the board.
"""
import os, sys
import pcbnew
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sexp import parse, find, first

base, ses = sys.argv[1], sys.argv[2]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
root = parse(open(ses).read())[0]
routes = first(root, "routes")
res = first(routes, "resolution")
scale = float(res[2])                       # units per um
def pt(x, y):                               # DSN y points up
    return pcbnew.VECTOR2I(int(float(x) / scale * 1000), int(-float(y) / scale * 1000))

layers = {b.GetLayerName(l): l for l in range(pcbnew.PCB_LAYER_ID_COUNT)}
nets = b.GetNetsByName()

if "--keep" not in sys.argv:
    for t in list(b.GetTracks()):
        b.Delete(t)

n_seg = n_via = 0
for net in find(first(routes, "network_out"), "net"):
    name = net[1]
    ni = nets[name] if nets.has_key(name) else None
    if ni is None:
        raise SystemExit(f"net {name} from the session is not on the board")
    for w in find(net, "wire"):
        path = first(w, "path")
        layer, width = path[1], float(path[2]) / scale * 1000
        xy = [v for v in path[3:] if not isinstance(v, list)]
        pts = [pt(xy[i], xy[i + 1]) for i in range(0, len(xy), 2)]
        for a, c in zip(pts, pts[1:]):
            if a == c: continue
            t = pcbnew.PCB_TRACK(b)
            t.SetStart(a); t.SetEnd(c); t.SetWidth(int(width)); t.SetLayer(layers[layer]); t.SetNet(ni)
            b.Add(t); n_seg += 1
    for v in find(net, "via"):
        padstack = v[1]                       # e.g. Via[0-3]_600:300_um
        dia, drill = [int(s) for s in padstack.split("_")[1].split(":")]
        via = pcbnew.PCB_VIA(b)
        via.SetPosition(pt(v[2], v[3])); via.SetWidth(dia * 1000); via.SetDrill(drill * 1000)
        via.SetViaType(pcbnew.VIATYPE_THROUGH); via.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu); via.SetNet(ni)
        b.Add(via); n_via += 1

pcbnew.ZONE_FILLER(b).Fill(b.Zones())
pcbnew.SaveBoard(base + ".kicad_pcb", b)
print(f"imported {n_seg} track segments and {n_via} vias")
