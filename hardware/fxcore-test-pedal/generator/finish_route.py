"""Finish the connections Freerouting left open, with a simple grid maze router (A*).

Works on F.Cu, In2.Cu and B.Cu (In1 is the GND plane) on a 0.05 mm grid, keeps 0.2 mm clearance
plus a small margin, 0.5 mm from the board edge, and drops 0.6/0.3 mm vias where a via fits.
Each net's copper is split into connected islands and joined island by island.
Dangling track ends and vias that connect nothing are removed first.

Usage: python3 generator/finish_route.py fxcore_test_pedal
"""
import heapq, math, sys
import numpy as np
import pcbnew
import shapely
from shapely.geometry import Point, LineString, Polygon
from shapely.ops import unary_union

base = sys.argv[1]
b = pcbnew.LoadBoard(base + ".kicad_pcb")
MM = 1e6
G = 0.05                                    # grid, mm
CLR = 0.2 + 0.01                            # clearance + margin, mm (0.5 mm pitch pins need <= 0.015)
EDGE = 0.5 + 0.05
VIA_R, DRILL_R, HOLE_GAP = 0.3, 0.15, 0.25
LAYERS = [pcbnew.F_Cu, pcbnew.In2_Cu, pcbnew.B_Cu]
POWER = {"/+3V3", "/+3V3A", "/+5VA", "/VBUS", "/+9V", "/+9V_D", "/+9V_IN", "/+9V_P", "/VREF"}
def width_of(net): return 0.3 if net in POWER else 0.2

def mm(v): return v / MM

# ---------- geometry of every copper item, per layer ----------
def pad_poly(p, layer):
    ps = pcbnew.SHAPE_POLY_SET()
    p.TransformShapeToPolygon(ps, layer, 0, int(0.005 * MM))
    polys = []
    for k in range(ps.OutlineCount()):
        o = ps.Outline(k)
        polys.append(Polygon([(mm(o.CPoint(i).x), mm(o.CPoint(i).y)) for i in range(o.PointCount())]))
    return unary_union(polys)

PADS = []
for _f in b.GetFootprints():
    for _p in _f.Pads():
        _hole = None
        if _p.GetDrillSize().x > 0:
            _c = _p.GetPosition(); _hole = (mm(_c.x), mm(_c.y), mm(max(_p.GetDrillSize().x, _p.GetDrillSize().y)) / 2)
        PADS.append(("pad", _p, _p.GetNetname(), {L: pad_poly(_p, L) for L in LAYERS if _p.IsOnLayer(L)}, _hole))

def items():
    """yield (kind, obj, net, {layer: geometry}, hole, [track meta])"""
    yield from PADS
    for t in b.GetTracks():
        if t.Type() == pcbnew.PCB_VIA_T:
            c = t.GetPosition()
            g = Point(mm(c.x), mm(c.y)).buffer(mm(t.GetWidth()) / 2, 16)
            yield ("via", t, t.GetNetname(), {L: g for L in LAYERS}, (mm(c.x), mm(c.y), mm(t.GetDrillValue()) / 2))
        elif t.GetLayer() in LAYERS:
            a, e = t.GetStart(), t.GetEnd()
            g = LineString([(mm(a.x), mm(a.y)), (mm(e.x), mm(e.y))]).buffer(mm(t.GetWidth()) / 2, 8) if a != e \
                else Point(mm(a.x), mm(a.y)).buffer(mm(t.GetWidth()) / 2, 8)
            yield ("track", t, t.GetNetname(), {t.GetLayer(): g}, None, ((mm(a.x), mm(a.y)), (mm(e.x), mm(e.y)), t.GetLayer()))

# ---------- board outline ----------
ol = pcbnew.SHAPE_POLY_SET(); b.GetBoardPolygonOutlines(ol)
o = ol.Outline(0)
holes = [ol.Hole(0, i) for i in range(ol.HoleCount(0))]
board = Polygon([(mm(o.CPoint(i).x), mm(o.CPoint(i).y)) for i in range(o.PointCount())],
                [[(mm(h.CPoint(i).x), mm(h.CPoint(i).y)) for i in range(h.PointCount())] for h in holes])
X0, Y0, X1, Y1 = board.bounds
NX, NY = int((X1 - X0) / G) + 2, int((Y1 - Y0) / G) + 2
def cell(x, y): return int(round((x - X0) / G)), int(round((y - Y0) / G))
def pos(i, j): return X0 + i * G, Y0 + j * G

def raster(geom, grid):
    """mark grid cells whose centres are inside geom"""
    if geom.is_empty: return
    x0, y0, x1, y1 = geom.bounds
    i0, j0 = max(0, int((x0 - X0) / G)), max(0, int((y0 - Y0) / G))
    i1, j1 = min(NX - 1, int((x1 - X0) / G) + 1), min(NY - 1, int((y1 - Y0) / G) + 1)
    if i1 < i0 or j1 < j0: return
    xs = X0 + np.arange(i0, i1 + 1) * G; ys = Y0 + np.arange(j0, j1 + 1) * G
    XX, YY = np.meshgrid(xs, ys, indexing="ij")
    grid[i0:i1 + 1, j0:j1 + 1] |= shapely.contains_xy(geom, XX, YY)

def build_maps(net, w, soft_tracks=False):
    """blocked[l] for track centres of width w; viablock for via centres. With soft_tracks, other
    nets' tracks (not pads, vias or GND) go in soft[l] instead: crossing them costs extra, and the
    caller rips them up."""
    infl = CLR + w / 2
    blocked = [np.zeros((NX, NY), bool) for _ in LAYERS]
    soft = [np.zeros((NX, NY), bool) for _ in LAYERS]
    viablock = np.zeros((NX, NY), bool)
    inner_t = board.buffer(-(EDGE + w / 2))
    inner_v = board.buffer(-(EDGE + VIA_R))
    out_t = np.ones((NX, NY), bool); tmp = np.zeros((NX, NY), bool); raster(inner_t, tmp); out_t &= ~tmp
    out_v = np.ones((NX, NY), bool); tmp = np.zeros((NX, NY), bool); raster(inner_v, tmp); out_v &= ~tmp
    for li in range(len(LAYERS)):
        blocked[li] |= out_t
    viablock |= out_v
    for kind, obj, n, geo, hole, *_ in items():
        if hole is not None:      # drill-to-drill spacing applies to every net
            raster(Point(hole[0], hole[1]).buffer(hole[2] + HOLE_GAP + DRILL_R, 12), viablock)
        if n == net:
            continue
        ripable = soft_tracks and kind in ("track", "via") and n != "/GND"
        for L, g in geo.items():
            li = LAYERS.index(L)
            raster(g.buffer(infl, 8), soft[li] if ripable else blocked[li])
            if not ripable:
                raster(g.buffer(CLR + VIA_R, 8), viablock)
    for li in range(len(LAYERS)):
        soft[li] &= ~blocked[li]
    return blocked, viablock, soft

# ---------- islands of a net ----------
def islands(net):
    its = [(kind, obj, geo) for kind, obj, n, geo, hole, *_ in items() if n == net]
    parent = list(range(len(its)))
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for L in LAYERS:
        idx = [i for i in range(len(its)) if L in its[i][2]]
        if not idx: continue
        geoms = [its[i][2][L] for i in idx]
        tree = shapely.STRtree(geoms)
        a, c = tree.query(geoms, predicate="intersects")
        for x, y in zip(a, c):
            parent[find(idx[x])] = find(idx[y])
    groups = {}
    for i in range(len(its)):
        groups.setdefault(find(i), []).append(its[i])
    return list(groups.values())

def island_cells(isl):
    cells = set()
    for kind, obj, geo in isl:
        for L, g in geo.items():
            grid = np.zeros((NX, NY), bool)
            raster(g.buffer(-0.02) if g.area > 0.02 else g, grid)
            for i, j in zip(*np.nonzero(grid)):
                cells.add((LAYERS.index(L), int(i), int(j)))
    return cells

# ---------- A* ----------
STEPS = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0),
         (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)]
VIA_COST = 40.0
LAYER_PEN = [1.0, 1.15, 1.05]          # prefer outer layers a little

SOFT_COST = 60.0
def astar(src, dst, blocked, viablock, box, soft=None):
    i0, j0, i1, j1 = box
    dl = np.array([d for d in dst])
    def h(l, i, j):
        d = np.min(np.hypot(dl[:, 1] - i, dl[:, 2] - j))
        return d
    dst_s = set(dst)
    # heuristic: distance to the target set's bounding box (admissible, cheap)
    ti0, ti1 = dl[:, 1].min(), dl[:, 1].max(); tj0, tj1 = dl[:, 2].min(), dl[:, 2].max()
    def hb(i, j):
        dx = max(ti0 - i, 0, i - ti1); dy = max(tj0 - j, 0, j - tj1)
        return math.hypot(dx, dy)
    openq = []; g = {}; came = {}
    for s in src:
        g[s] = 0.0; heapq.heappush(openq, (hb(s[1], s[2]), 0.0, s))
    n = 0
    while openq:
        f, gc, cur = heapq.heappop(openq)
        if gc > g.get(cur, 1e18): continue
        if cur in dst_s:
            path = [cur]
            while cur in came:
                cur = came[cur]; path.append(cur)
            return path[::-1]
        n += 1
        if n > 4_000_000: return None
        l, i, j = cur
        for di, dj, c in STEPS:
            ni, nj = i + di, j + dj
            if ni < i0 or nj < j0 or ni > i1 or nj > j1: continue
            if blocked[l][ni, nj] and (l, ni, nj) not in dst_s: continue
            nxt = (l, ni, nj); ng = gc + c * LAYER_PEN[l]
            if soft is not None and soft[l][ni, nj]: ng += SOFT_COST
            if ng < g.get(nxt, 1e18):
                g[nxt] = ng; came[nxt] = cur; heapq.heappush(openq, (ng + hb(ni, nj), ng, nxt))
        if not viablock[i, j]:
            for nl in range(len(LAYERS)):
                if nl == l or blocked[nl][i, j]: continue
                if soft is not None and any(soft[k][i, j] for k in range(len(LAYERS))): continue
                nxt = (nl, i, j); ng = gc + VIA_COST
                if ng < g.get(nxt, 1e18):
                    g[nxt] = ng; came[nxt] = cur; heapq.heappush(openq, (ng + hb(i, j), ng, nxt))
    return None

def commit(path, net, w):
    ni = b.GetNetsByName()[net]
    def P(i, j):
        x, y = pos(i, j); return pcbnew.VECTOR2I(int(round(x * MM)), int(round(y * MM)))
    # split into runs on one layer, simplify collinear points
    runs, cur = [], [path[0]]
    for a, c in zip(path, path[1:]):
        if c[0] != a[0]:
            runs.append(cur); cur = [c]
            v = pcbnew.PCB_VIA(b); v.SetPosition(P(c[1], c[2])); v.SetWidth(int(0.6 * MM)); v.SetDrill(int(0.3 * MM))
            v.SetViaType(pcbnew.VIATYPE_THROUGH); v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu); v.SetNet(ni); v.SetLocked(True); b.Add(v)
        else:
            cur.append(c)
    runs.append(cur)
    nseg = 0
    for run in runs:
        pts = [run[0]]
        for k in range(1, len(run) - 1):
            a, m, c = pts[-1], run[k], run[k + 1]
            d1 = (m[1] - a[1], m[2] - a[2]); d2 = (c[1] - m[1], c[2] - m[2])
            if d1[0] * d2[1] - d1[1] * d2[0] != 0 or d1[0] * d2[0] + d1[1] * d2[1] < 0:
                pts.append(m)
        if len(run) > 1: pts.append(run[-1])
        for a, c in zip(pts, pts[1:]):
            t = pcbnew.PCB_TRACK(b); t.SetStart(P(a[1], a[2])); t.SetEnd(P(c[1], c[2])); t.SetWidth(int(w * MM))
            t.SetLayer(LAYERS[a[0]]); t.SetNet(ni); t.SetLocked(True); b.Add(t); nseg += 1
    return nseg

def path_geoms(path, w):
    """per-layer corridor of a grid path, buffered for clearance"""
    out = {}
    for a, c in zip(path, path[1:]):
        if a[0] == c[0]:
            out.setdefault(a[0], []).append(LineString([pos(a[1], a[2]), pos(c[1], c[2])]))
        else:
            for l in range(len(LAYERS)):
                out.setdefault(l, []).append(Point(*pos(c[1], c[2])).buffer(VIA_R - w / 2))
    return {l: unary_union(g).buffer(w / 2 + CLR - 0.01) for l, g in out.items()}

def rip_up(path, w, net):
    corr = path_geoms(path, w)
    hit = set(); dead = []
    for t in b.GetTracks():
        if t.GetNetname() in (net, "/GND"):
            continue
        if t.Type() == pcbnew.PCB_VIA_T:
            c = t.GetPosition(); vg = Point(mm(c.x), mm(c.y)).buffer(mm(t.GetWidth()) / 2)
            if any(g.intersects(vg) for g in corr.values()):
                dead.append(t); hit.add(t.GetNetname())
            continue
        if t.GetLayer() not in LAYERS:
            continue
        g = corr.get(LAYERS.index(t.GetLayer()))
        if g is None: continue
        a, e = t.GetStart(), t.GetEnd()
        tg = LineString([(mm(a.x), mm(a.y)), (mm(e.x), mm(e.y))]).buffer(mm(t.GetWidth()) / 2) if a != e else Point(mm(a.x), mm(a.y))
        if tg.intersects(g):
            dead.append(t); hit.add(t.GetNetname())
    for t in dead:
        b.Delete(t)
    return hit

def clean_dangling():
    """remove track ends and vias that connect nothing (repeat until stable), not on GND"""
    removed = 0
    while True:
        its = [(kind, obj, n, geo, (m[0] if m else None)) for kind, obj, n, geo, hole, *m in items()]
        bynet = {}
        for it in its: bynet.setdefault(it[2], []).append(it)
        dead = []
        for kind, obj, n, geo, meta in its:
            if n == "/GND" or kind == "pad": continue
            others = [o for o in bynet[n] if o[1] is not obj]
            if kind == "track":
                L = meta[2]
                for end in meta[:2]:
                    pt = Point(*end)
                    if not any(L in o[3] and o[3][L].buffer(0.005).contains(pt) for o in others):
                        dead.append(obj); break
            else:
                touch = sum(1 for o in others if any(L in o[3] and o[3][L].intersects(g) for L, g in geo.items()))
                if touch <= 1: dead.append(obj)
        if not dead: return removed
        for o in dead:
            b.Delete(o); removed += 1

def join(net, allow_rip):
    w = width_of(net); ripped = set()
    for attempt in range(30):
        isl = islands(net)
        if len(isl) <= 1: return True, ripped
        isl.sort(key=lambda s: -len(s))
        src = island_cells(isl[0])
        dst = set().union(*[island_cells(s) for s in isl[1:]])
        if not src or not dst: return False, ripped
        pts = np.array([[c[1], c[2]] for c in src | dst]); m = int(8 / G)
        box = (max(0, pts[:, 0].min() - m), max(0, pts[:, 1].min() - m), min(NX - 1, pts[:, 0].max() + m), min(NY - 1, pts[:, 1].max() + m))
        blocked, viablock, _ = build_maps(net, w)
        path = astar(list(src), list(dst), blocked, viablock, box)
        if path is None and allow_rip:
            blocked, viablock, soft = build_maps(net, w, soft_tracks=True)
            path = astar(list(src), list(dst), blocked, viablock, box, soft)
            if path is not None:
                hit = rip_up(path, w, net); ripped |= hit
                print(f"  {net}: ripped up part of {sorted(hit)}", flush=True)
        if path is None: return False, ripped
        print(f"{net}: joined an island ({commit(path, net, w)} segments)", flush=True)
    return False, ripped

print("dangling items removed:", clean_dangling(), flush=True)
for net in sorted({n for kind, obj, n, geo, hole, *_ in items() if n and n != "/GND"}):
    if len(islands(net)) > 1:
        join(net, allow_rip=False)
print("first pass done", flush=True)
queue = sorted({n for kind, obj, n, geo, hole, *_ in items() if n and n != "/GND"})
failed, rounds = [], 0
while queue and rounds < 600:
    net = queue.pop(0); rounds += 1
    ok, ripped = join(net, allow_rip=True)
    print("dangling items removed:", clean_dangling(), flush=True) if ripped else None
    for r in sorted(ripped):
        if r not in queue: queue.append(r)
    if not ok: failed.append(net)
failed = [n for n in dict.fromkeys(failed) if len(islands(n)) > 1]
failed += [n for n in queue if len(islands(n)) > 1]          # left over if the round limit hit

pcbnew.ZONE_FILLER(b).Fill(b.Zones())
pcbnew.SaveBoard(base + ".kicad_pcb", b)
print("not routed:", failed)
