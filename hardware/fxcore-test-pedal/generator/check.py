"""Independent connectivity checks on the KiCad-exported netlist."""
import json, os, sys, collections
from sexp import parse, find, first
base = sys.argv[1]
net = parse(open(base + ".net").read())[0]
intent = json.load(open(base + ".intent.json"))
problems = []
# KiCad's view: (ref, pin) -> net, plus pin types
k_pin_net, k_types, k_nets = {}, {}, collections.defaultdict(list)
for n in find(first(net, "nets"), "net"):
    name = first(n, "name")[1]
    for node in find(n, "node"):
        ref, pin = first(node, "ref")[1], first(node, "pin")[1]
        pt = first(node, "pintype"); typ = pt[1] if pt else "?"
        k_pin_net[(ref, pin)] = name; k_types[(ref, pin)] = typ
        k_nets[name].append((ref, pin, typ))
def norm(n): return n.lstrip("/")
# 1. intended connections match KiCad's
for p in intent:
    if p["lib_id"].startswith("power:"): continue
    for pin, want in p["nets"].items():
        got = k_pin_net.get((p["ref"], pin))
        if got is None:
            problems.append(f"{p['ref']}.{pin}: not in netlist"); continue
        if want is None:
            if not got.startswith("unconnected-"):
                problems.append(f"{p['ref']}.{pin}: meant NC but on {got}")
        elif norm(got) != want:
            problems.append(f"{p['ref']}.{pin}: meant {want}, KiCad has {got}")
# 2. single-node nets
for name, nodes in k_nets.items():
    if not name.startswith("unconnected-") and len(nodes) < 2:
        problems.append(f"net {name} has only one connection: {nodes}")
# 3. power_in needs a power_out driver (or PWR_FLAG, which KiCad does not export: use intent)
flagged = {p["nets"]["1"] for p in intent if p["lib_id"] == "power:PWR_FLAG"}
for name, nodes in k_nets.items():
    types = [t for _, _, t in nodes]
    if "power_in" in types and "power_out" not in types and norm(name) not in flagged:
        problems.append(f"net {name}: power input with no driver or PWR_FLAG")
    outs = [f"{r}.{p}" for r, p, t in nodes if t == "output"]
    if len(outs) > 1:
        problems.append(f"net {name}: several outputs {outs}")
    if [t for t in types if t == "power_out"].__len__() > 1:
        problems.append(f"net {name}: several power outputs")
    ins = [t for t in types if t in ("input",)]
    drivers = [t for t in types if t in ("output", "bidirectional", "power_out", "passive", "tri_state")]
    if ins and not drivers and norm(name) not in flagged:
        problems.append(f"net {name}: inputs with nothing driving them")
# 4. footprints exist
import re
FP = "/usr/share/kicad/footprints"
pins_by_ref = collections.defaultdict(set)
for (ref, pin) in k_pin_net: pins_by_ref[ref].add(pin)
for p in intent:
    if not p["fp"]: continue
    lib, name = p["fp"].split(":")
    path = f"{os.path.dirname(os.path.abspath(base))}/{lib}.pretty/{name}.kicad_mod" if lib == "fxcore_pedal" else f"{FP}/{lib}.pretty/{name}.kicad_mod"
    if not os.path.exists(path):
        problems.append(f"{p['ref']}: footprint missing {p['fp']}"); continue
    pads = set(re.findall(r'\(pad "?([^\s")]+)"?\s', open(path).read()))
    missing = sorted(pins_by_ref[p["ref"]] - pads)
    if missing: problems.append(f"{p['ref']}: symbol pins {missing} have no pad in {name}")
print(f"{len(k_nets)} nets, {sum(len(v) for v in k_nets.values())} pin connections, {len(intent)} symbol units")
print("PROBLEMS:" if problems else "No problems found.")
for x in sorted(set(problems)): print("  " + x)
