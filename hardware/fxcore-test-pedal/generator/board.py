"""Build fxcore_test_pedal.kicad_pcb: outline, cutout, placement, nets, GND plane.

Usage (from the project folder): python3 generator/board.py fxcore_test_pedal
Needs KiCad 7+ (pcbnew Python module) and the netlist exported from the schematic.
"""
import json, os, sys
import pcbnew
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mechanical as M
from sexp import parse, find, first

BASE = sys.argv[1]
PROJ = os.path.dirname(os.path.abspath(BASE))
OX, OY = 100.0, 100.0                      # face (0,0) sits at KiCad (100,100)
mm = pcbnew.FromMM
def P(x, y): return pcbnew.VECTOR2I(mm(OX + x), mm(OY + y))

intent = json.load(open(BASE + ".intent.json"))
byref = {}
for p in intent:
    if p["lib_id"].startswith("power:"): continue
    byref.setdefault(p["ref"], p)

# pad -> net from KiCad's own netlist export
net = parse(open(BASE + ".net").read())[0]
pad_net = {}
for n in find(first(net, "nets"), "net"):
    name = first(n, "name")[1]
    for node in find(n, "node"):
        pad_net[(first(node, "ref")[1], first(node, "pin")[1])] = name

board = pcbnew.NewBoard(BASE + ".kicad_pcb")
board.SetCopperLayerCount(4)
board.SetLayerType(pcbnew.In1_Cu, pcbnew.LT_POWER)      # GND plane layer: the autorouter must not route on it
ds = board.GetDesignSettings()
ds.SetBoardThickness(mm(1.6))

nets = {}
def getnet(name):
    if name not in nets:
        ni = pcbnew.NETINFO_ITEM(board, name)
        board.Add(ni)
        nets[name] = ni
    return nets[name]

# ---------------------------------------------------------------- outline + cutout
x0, y0, x1, y1 = M.BOARD
def seg(a, b):
    s = pcbnew.PCB_SHAPE(board); s.SetShape(pcbnew.SHAPE_T_SEGMENT)
    s.SetStart(P(*a)); s.SetEnd(P(*b)); s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(mm(0.1)); board.Add(s)
N = M.CORNER_NOTCH
OUTLINE = [(x0 + N, y0), (x1 - N, y0), (x1 - N, y0 + N), (x1, y0 + N), (x1, y1), (x0, y1), (x0, y0 + N), (x0 + N, y0 + N)]
for i in range(len(OUTLINE)):
    seg(OUTLINE[i], OUTLINE[(i + 1) % len(OUTLINE)])
rx, ry, _, _ = M.FACE["PROGRAM"]
c = pcbnew.PCB_SHAPE(board); c.SetShape(pcbnew.SHAPE_T_CIRCLE)
c.SetCenter(P(rx, ry)); c.SetEnd(P(rx + M.ROTARY_CUTOUT_D / 2, ry)); c.SetLayer(pcbnew.Edge_Cuts); c.SetWidth(mm(0.1))
board.Add(c)

# ---------------------------------------------------------------- footprints
def load_fp(fpid):
    lib, name = fpid.split(":")
    path = f"{PROJ}/{lib}.pretty" if lib == "fxcore_pedal" else f"/usr/share/kicad/footprints/{lib}.pretty"
    f = pcbnew.FootprintLoad(path, name)
    if f is None: raise SystemExit(f"cannot load {fpid}")
    f.SetFPIDAsString(fpid)
    return f

placed = {}
def add(ref, x, y, rot=0.0):
    p = byref[ref]
    f = load_fp(p["fp"])
    f.SetReference(ref); f.SetValue(p["value"])
    f.SetPosition(P(x, y))
    if rot: f.SetOrientationDegrees(rot)
    for pad in f.Pads():
        n = pad_net.get((ref, pad.GetNumber()))
        if n and not n.startswith("unconnected-"):
            pad.SetNet(getnet(n))
    if p.get("dnp"):
        f.SetAttributes(f.GetAttributes() | pcbnew.FP_EXCLUDE_FROM_POS_FILES | pcbnew.FP_EXCLUDE_FROM_BOM)
    for t in (f.Reference(),):
        t.SetTextSize(pcbnew.VECTOR2I(mm(0.8), mm(0.8))); t.SetTextThickness(mm(0.12))
    board.Add(f)
    placed[ref] = f
    return f

def ref_of(value=None, group=None, fp=None):
    return [r for r, p in byref.items() if (value is None or p["value"] == value)
            and (group is None or p["group"] == group) and (fp is None or p["fp"] == fp)]

# panel parts at the template coordinates
for name, (x, y, d, ref) in M.FACE.items():
    if not ref: continue
    if ref.startswith("D"): add(ref, x - 1.27, y)          # LED_D5.0mm origin is pad 1
    else: add(ref, x, y)
fx = lambda wall_name: M.wall_to_face_x(M.WALL[wall_name][0])
J = {p["value"]: r for r, p in byref.items() if r.startswith(("J", "SW"))}
add(J["9V DC (center = GND)"], fx("9V DC"), 9.5)
add(J["INPUT"], fx("INPUT"), 9.5)
add(J["OUT L"], fx("OUT L"), 9.5)
add(J["OUT R"], fx("OUT R"), 9.5)
add(J["BYPASS 3PDT"], 153 - 10.16, 89.6, 90)              # 1x09 header laid along the bottom edge
add(J["SW4 footswitch"], 100 - 2.3, 89.6)
add(J["TAP footswitch"], 35 - 2.3, 89.6)
add(J["PROGRAM hex (real code)"], 176, 52)
add(J["I2C (DNP)"], 176, 75)
# USB4105 footprint: mouth faces +y, its "PCB Edge" line is at y = +3.675. Turn it to face the
# jack wall and put that line on the board edge.
usb = add(J["USB-C"], fx("USB-C"), y0 + 3.675, 180)
add("U1", 121.5, 50)                                       # FXCore

# ---------------------------------------------------------------- pack the rest by group
def bbox_mm(f, margin=0.4):
    b = f.GetBoundingBox(False, False)
    return (pcbnew.ToMM(b.GetLeft()) - OX - margin, pcbnew.ToMM(b.GetTop()) - OY - margin,
            pcbnew.ToMM(b.GetRight()) - OX + margin, pcbnew.ToMM(b.GetBottom()) - OY + margin)
occupied = [bbox_mm(f) for f in placed.values()]
for name, (x, y, d, ref) in M.FACE.items():                # panel bodies on the top side
    if name.startswith("POT"): occupied.append((x - 9, y - 9, x + 9, y + 9))
r = M.ROTARY_CUTOUT_D / 2 + 1
occupied.append((rx - r, ry - r, rx + r, ry + r))
occupied += [(x0, y0, x0 + N, y0 + N), (x1 - N, y0, x1, y0 + N)]   # corner notches

def free(b):
    if b[0] < x0 + 1 or b[1] < y0 + 1 or b[2] > x1 - 1 or b[3] > y1 - 1: return False
    return all(b[2] <= o[0] or b[0] >= o[2] or b[3] <= o[1] or b[1] >= o[3] for o in occupied)

REGIONS = {   # face-coordinate rectangles, tried in order, then the whole board
    "Codec":    [(73, 31, 92, 80)],                        # between pots, next to the FXCore (short I2S/MCLK)
    "FXCore":   [(106, 31, 136, 92), (164, 50, 181, 92)],
    "Power":    [(108, 5, 150, 31)],                        # by the DC jack
    "USB":      [(68, 5, 108, 31)],                         # by the USB-C connector
    "AnalogIn": [(146, 5, 172, 31), (164, 5, 181, 48)],          # by the input jack: short high-impedance input
    "Analog":   [(17, 5, 68, 31), (38, 31, 57, 76), (7, 15, 17, 60)],
    "Controls": [(106, 62, 136, 92), (38, 31, 57, 80), (7, 70, 22, 92), (164, 50, 181, 92)],
}
def place_in(ref, regions, step=0.5):
    p = byref[ref]
    f = load_fp(p["fp"])
    f.SetPosition(P(0, 0))
    bx = bbox_mm(f)
    w, h = bx[2] - bx[0], bx[3] - bx[1]
    for (ax, ay, bxr, byr) in regions + [M.BOARD]:
        y = ay
        while y + h <= byr:
            x = ax
            while x + w <= bxr:
                cand = (x, y, x + w, y + h)
                if free(cand):
                    occupied.append(cand)
                    add(ref, x - bx[0], y - bx[1])
                    return True
                x += step
            y += step
    return False

rest = [r for r in byref if r not in placed]
order = ["Codec", "FXCore", "AnalogIn", "Power", "USB", "Analog", "Controls"]
def size_key(r):
    f = load_fp(byref[r]["fp"]); b = f.GetBoundingBox(False, False)
    return -(b.GetWidth() * b.GetHeight())
failed = []
for g in order:
    refs = sorted([r for r in rest if byref[r]["group"] == g], key=size_key)
    for r in refs:
        if not place_in(r, REGIONS[g]): failed.append(r)
if failed: print("COULD NOT PLACE:", failed)

# ---------------------------------------------------------------- GND plane on In1
def zone(layer, netname, pri=0):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer); z.SetNet(getnet(netname)); z.SetAssignedPriority(pri)
    z.SetLocalClearance(mm(0.3)); z.SetMinThickness(mm(0.25))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
    ol = z.Outline(); ol.NewOutline()
    for (x, y) in OUTLINE:
        ol.Append(mm(OX + x), mm(OY + y))
    board.Add(z)
    return z
zone(pcbnew.In1_Cu, "/GND")

pcbnew.SaveBoard(BASE + ".kicad_pcb", board)
print(f"placed {len(placed)} footprints, {len(nets)} nets")
