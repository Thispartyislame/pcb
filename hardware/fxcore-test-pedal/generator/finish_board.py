"""Finish the routed board: tidy the silkscreen and refill zones. Run after import_ses.py.
(GND pads are stitched to the In1 plane before routing, by prepare_route.py.)

Usage: python3 generator/finish_board.py fxcore_test_pedal
"""
import math, sys
import pcbnew

base = sys.argv[1]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
mm, ToMM = pcbnew.FromMM, pcbnew.ToMM
CLR = mm(0.22)                 # a little over the 0.2 mm rule
VIA_D, VIA_DRILL, TRACK_W = mm(0.6), mm(0.3), mm(0.3)
gnd = b.GetNetsByName()["/GND"]

outline = pcbnew.SHAPE_POLY_SET()
b.GetBoardPolygonOutlines(outline)
edge_chains = [outline.Outline(0)] + [outline.Hole(0, i) for i in range(outline.HoleCount(0))]
def near_edge(pt, radius):
    for ch in edge_chains:
        for i in range(ch.SegmentCount()):
            if ch.CSegment(i).Distance(pt) < radius:
                return True
    return False

# silkscreen: SMD references go to the fab layer (JLC places by file, not by silk), except solder
# jumpers, which you need to find. Every reference left on silk is moved to a clear spot next to
# its part, or to the fab layer if there is none. Silk circles in our own footprints go to fab.
for f in b.GetFootprints():
    if f.GetFPID().GetUniStringLibItemName() in ("MiniToggle_SPDT_P4.70mm", "Pot_Alpha_16mm_RightAngle_P5.00mm"):
        for g in list(f.GraphicalItems()):
            if g.GetLayer() == pcbnew.F_SilkS and g.Type() in (pcbnew.PCB_SHAPE_T, pcbnew.PCB_FP_SHAPE_T):
                g.SetLayer(pcbnew.F_Fab)

fronts = [p for f in b.GetFootprints() for p in f.Pads() if p.IsOnLayer(pcbnew.F_Mask) or p.IsOnLayer(pcbnew.F_Cu)]
silk_graphics = [g for f in b.GetFootprints() for g in f.GraphicalItems() if g.GetLayer() == pcbnew.F_SilkS
                 and g.Type() in (pcbnew.PCB_SHAPE_T, pcbnew.PCB_FP_SHAPE_T)]
placed = []
def text_clear(t):
    sh = t.GetEffectiveShape()
    for p in fronts:
        if p.GetEffectiveShape(pcbnew.F_Cu).Collide(sh, mm(0.15)):
            return False
    for g in silk_graphics:
        if g.GetEffectiveShape().Collide(sh, mm(0.1)):
            return False
    for o in placed:
        if o.GetEffectiveShape().Collide(sh, mm(0.15)):
            return False
    bb = t.GetBoundingBox()
    for x, y in [(bb.GetLeft(), bb.GetTop()), (bb.GetRight(), bb.GetBottom()), (bb.GetLeft(), bb.GetBottom()), (bb.GetRight(), bb.GetTop())]:
        pt = pcbnew.VECTOR2I(x, y)
        if not outline.Contains(pt) or near_edge(pt, mm(0.3)):
            return False
    return True

for f in sorted(b.GetFootprints(), key=lambda f: f.GetReference()):
    ref = f.Reference()
    if not ref.IsVisible() or ref.GetLayer() not in (pcbnew.F_SilkS, pcbnew.F_Fab):
        continue
    smd = bool(f.GetAttributes() & pcbnew.FP_SMD)
    if smd and not f.GetReference().startswith("JP"):
        ref.SetLayer(pcbnew.F_Fab); continue
    ref.SetLayer(pcbnew.F_SilkS)
    if text_clear(ref):
        placed.append(ref); continue
    cb = f.GetCourtyard(pcbnew.F_CrtYd).BBox() if f.GetCourtyard(pcbnew.F_CrtYd).OutlineCount() else f.GetBoundingBox(False, False)
    c = cb.GetCenter(); hw, hh = cb.GetWidth() // 2, cb.GetHeight() // 2
    tw, th = ref.GetBoundingBox().GetWidth() // 2, ref.GetBoundingBox().GetHeight() // 2
    spots = []
    for k in range(4):
        g = mm(0.25) + k * mm(0.4)
        spots += [(c.x, c.y - hh - th - g), (c.x, c.y + hh + th + g), (c.x - hw - tw - g, c.y), (c.x + hw + tw + g, c.y),
                  (c.x - hw - tw - g, c.y - hh - th - g), (c.x + hw + tw + g, c.y - hh - th - g),
                  (c.x - hw - tw - g, c.y + hh + th + g), (c.x + hw + tw + g, c.y + hh + th + g)]
    ok = False
    for x, y in spots:
        ref.SetPosition(pcbnew.VECTOR2I(int(x), int(y)))
        if text_clear(ref):
            ok = True; break
    if ok:
        placed.append(ref)
    else:
        ref.SetLayer(pcbnew.F_Fab)
        ref.SetPosition(c)
        print("reference moved to fab (no room on silk):", f.GetReference())

pcbnew.ZONE_FILLER(b).Fill(b.Zones())
pcbnew.SaveBoard(base + ".kicad_pcb", b)
print("silkscreen tidied, zones filled")
