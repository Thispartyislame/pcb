"""Prepare the board for autorouting: clear old routing, fan out power and ground pins with short
stubs and vias, and stitch every surface-mount GND pad to the In1 plane. The added copper is locked so the router keeps it.

(A +3V3 plane on In2 inside the FXCore was tried and dropped: Freerouting routes other nets
straight through a plane on a signal layer and chops it into islands.)

Why: Freerouting routes power nets at 0.5 mm, which cannot reach 0.5/0.65 mm pitch pins, and it
does not drop vias to the GND plane by itself. Without this the FXCore and codec power pins stay
unrouted.

Usage: python3 generator/prepare_route.py fxcore_test_pedal
"""
import math, sys
import pcbnew

mm, ToMM = pcbnew.FromMM, pcbnew.ToMM
VIA_D, VIA_DRILL = mm(0.6), mm(0.3)
CLR = mm(0.21)                         # copper clearance (rule 0.2 mm)
HOLE_GAP = mm(0.26)                    # drill to drill (rule 0.25 mm)
EDGE = mm(0.55)                        # copper to board edge (rule 0.5 mm)
POWER = {"/+3V3", "/+3V3A", "/+5VA", "/VBUS", "/+9V", "/VREF"}
FANOUT_PARTS = {"U1": "in", "U2": "in", "J3": "board"}   # fine-pitch parts and the way their vias go


def run(b):
    zs = b.Zones()
    for z in [zs[i] for i in range(zs.size())]:
        if z.GetZoneName() == "FXCORE_3V3":
            b.Remove(z)
    gnd = b.GetNetsByName()["/GND"]

    outline = pcbnew.SHAPE_POLY_SET()
    b.GetBoardPolygonOutlines(outline)
    chains = [outline.Outline(0)] + [outline.Hole(0, i) for i in range(outline.HoleCount(0))]
    bb = b.GetBoardEdgesBoundingBox()
    board_c = bb.GetCenter()

    def edge_ok(pt, r):
        if not outline.Contains(pt):
            return False
        return all(ch.CSegment(i).Distance(pt) >= r + EDGE for ch in chains for i in range(ch.SegmentCount()))

    pads = [p for f in b.GetFootprints() for p in f.Pads()]

    def clear_of(shape, layers, net):
        for p in pads:
            if p.GetNetCode() == net.GetNetCode():
                continue
            for L in layers:
                if p.IsOnLayer(L) and p.GetEffectiveShape(L).Collide(shape, CLR):
                    return False
        for t in b.GetTracks():
            if t.GetNetCode() == net.GetNetCode():
                continue
            for L in layers:
                if t.IsOnLayer(L) and t.GetEffectiveShape(L).Collide(shape, CLR):
                    return False
        return True

    def holes_ok(v):
        for t in b.GetTracks():
            if t.Type() == pcbnew.PCB_VIA_T:
                if (t.GetPosition() - v).EuclideanNorm() < VIA_DRILL + HOLE_GAP:
                    return False
        for p in pads:
            if p.GetDrillSize().x > 0:
                if (p.GetPosition() - v).EuclideanNorm() < (VIA_DRILL + p.GetDrillSize().x) / 2 + HOLE_GAP:
                    return False
        return True

    def has_via(p):
        return any(t.Type() == pcbnew.PCB_VIA_T and t.GetNetCode() == p.GetNetCode() and
                   p.HitTest(t.GetPosition()) for t in b.GetTracks())

    def add(p, path, width):
        net = p.GetNet()
        for a, e in zip(path, path[1:]):
            if a == e: continue
            t = pcbnew.PCB_TRACK(b); t.SetStart(a); t.SetEnd(e); t.SetWidth(width)
            t.SetLayer(pcbnew.F_Cu); t.SetNet(net); t.SetLocked(True); b.Add(t)
        v = path[-1]
        via = pcbnew.PCB_VIA(b); via.SetPosition(v); via.SetWidth(VIA_D); via.SetDrill(VIA_DRILL)
        via.SetViaType(pcbnew.VIATYPE_THROUGH); via.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
        via.SetNet(net); via.SetLocked(True); b.Add(via)

    def try_points(p, points, width, knee=None):
        """points: via positions to try; knee: optional point the stub goes straight to first."""
        c = p.GetPosition()
        all_cu = [pcbnew.F_Cu, pcbnew.In1_Cu, pcbnew.In2_Cu, pcbnew.B_Cu]
        for v in points:
            v = pcbnew.VECTOR2I(int(v[0]), int(v[1]))
            if not edge_ok(v, VIA_D // 2) or not holes_ok(v):
                continue
            via_shape = pcbnew.SHAPE_CIRCLE(v, VIA_D // 2)
            if not clear_of(via_shape, all_cu, p.GetNet()):
                continue
            path = [c, knee, v] if knee is not None else [c, v]
            if not all(clear_of(pcbnew.SHAPE_SEGMENT(a, e, width), [pcbnew.F_Cu], p.GetNet())
                       for a, e in zip(path, path[1:]) if a != e):
                continue
            add(p, path, width)
            return True
        return False

    done, failed = 0, []
    # 1. fine-pitch power and ground pins: a stub along the pad's long axis to a via
    for ref, way in FANOUT_PARTS.items():
        f = b.FindFootprintByReference(ref)
        fc = f.GetPosition()
        for p in f.Pads():
            name = p.GetNetname()
            if (name != "/GND" and name not in POWER) or p.GetAttribute() != pcbnew.PAD_ATTRIB_SMD or has_via(p):
                continue
            if ref == "J3" and name == "/GND" and p.GetNumber() == "S1":
                continue                       # shell tabs: plated, stitched separately
            c = p.GetPosition()
            sx, sy = p.GetSize().x, p.GetSize().y
            ang = math.radians(p.GetOrientation().AsDegrees())
            long_ax = (math.cos(ang), -math.sin(ang)) if sx >= sy else (math.sin(ang), math.cos(ang))
            target = fc if way == "in" else board_c
            d = (target.x - c.x) * long_ax[0] + (target.y - c.y) * long_ax[1]
            ax = long_ax if d >= 0 else (-long_ax[0], -long_ax[1])
            perp = (-ax[1], ax[0])
            half = max(sx, sy) / 2
            width = mm(0.25) if min(sx, sy) <= mm(0.3) else mm(0.3)
            # which side has neighbouring pins that also need vias? put this via on the other side
            side = {1: 0, -1: 0}
            for q in f.Pads():
                if q is p or q.GetNetCode() == p.GetNetCode() or (q.GetNetname() != "/GND" and q.GetNetname() not in POWER):
                    continue
                dq = q.GetPosition() - c
                lat = dq.x * perp[0] + dq.y * perp[1]
                along = dq.x * ax[0] + dq.y * ax[1]
                if abs(along) < mm(0.3) and 0 < abs(lat) < mm(0.9):
                    side[1 if lat > 0 else -1] += 1
            if side[1] and side[-1]:
                order = [0, 0.75, -0.75]
            elif side[1]:
                order = [-0.75, -1.0, -1.4, 0]
            elif side[-1]:
                order = [0.75, 1.0, 1.4, 0]
            else:
                order = [0, 0.75, -0.75, 1.0, -1.0]
            ok = False
            for off in order:                  # preferred side first, at any depth
                for kd in [half + VIA_D / 2 + mm(0.05) + k * mm(0.25) for k in range(10)]:
                    knee = pcbnew.VECTOR2I(int(c.x + ax[0] * kd), int(c.y + ax[1] * kd))
                    if try_points(p, [(knee.x + perp[0] * mm(off), knee.y + perp[1] * mm(off))], width, knee):
                        ok = True; break
                if ok: break
            if ok:
                done += 1
            else:
                failed.append(f"{ref}.{p.GetNumber()}")

    # 2. every other surface-mount GND pad: a via close by, in any direction
    for f in b.GetFootprints():
        for p in f.Pads():
            if p.GetNetCode() != gnd.GetNetCode() or p.GetAttribute() != pcbnew.PAD_ATTRIB_SMD or has_via(p):
                continue
            if f.GetReference() in FANOUT_PARTS and not (f.GetReference() == "J3" and p.GetNumber() == "S1"):
                continue
            c = p.GetPosition()
            box = p.GetBoundingBox()
            reach = max(box.GetWidth(), box.GetHeight()) / 2
            pts = []
            for k in range(10):
                dist = reach + VIA_D / 2 + mm(0.1) + k * mm(0.2)
                for a in range(0, 360, 15):
                    pts.append((c.x + dist * math.cos(math.radians(a)), c.y + dist * math.sin(math.radians(a))))
            if try_points(p, pts, mm(0.3)):
                done += 1
            else:
                failed.append(f"{f.GetReference()}.{p.GetNumber()}")

    pcbnew.ZONE_FILLER(b).Fill(b.Zones())
    return done, failed


if __name__ == "__main__":
    base = sys.argv[1]
    # clear the old routing in its own process (KiCad 7's SWIG types break after a second LoadBoard)
    import subprocess
    subprocess.run([sys.executable, "-c", "import pcbnew,sys;b=pcbnew.LoadBoard(sys.argv[1])\n"
                    "for t in list(b.GetTracks()): b.Remove(t)\npcbnew.SaveBoard(sys.argv[1], b)",
                    base + ".kicad_pcb"], check=True, stderr=subprocess.DEVNULL)
    b = pcbnew.LoadBoard(base + ".kicad_pcb")
    done, failed = run(b)
    pcbnew.SaveBoard(base + ".kicad_pcb", b)
    print(f"fanout/stitch vias: {done}; no room: {failed}")
