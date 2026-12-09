"""Build JLC assembly BOM and full BOM from the generator's intent file."""
import csv, json, sys, collections, re
base = sys.argv[1]
parts = [p for p in json.load(open(base + ".intent.json")) if not p["lib_id"].startswith(("power:", "Jumper:"))]
# one row per reference (multi-unit parts appear several times)
byref = {}
for p in parts: byref.setdefault(p["ref"], p)
HAND = {  # value prefix -> (what to buy, where)
    "B10k": ("Alpha RV16AF-41-15R1-B10K (16 mm, right-angle PC pins, linear)", "pedal-parts supplier"),
    "toggle": ("Taiway 100-SP1-T200B1M2QE (SPDT on-on, PCB pins)", "Love My Switches / Small Bear"),
    "footswitch": ("SPST momentary soft-touch footswitch, 12 mm", "pedal-parts supplier"),
    "PROGRAM": ("Lorlin BCKS1002RS (16-pos BCD, M10 panel mount) or equivalent real-code hex", "RS / Newark"),
    "BYPASS 3PDT": ("3PDT latching footswitch, 12 mm", "pedal-parts supplier"),
    "INPUT": ("1/4 in mono open-frame jack, 3/8 in bushing", "pedal-parts supplier"),
    "OUT": ("1/4 in mono open-frame jack, 3/8 in bushing", "pedal-parts supplier"),
    "9V DC": ("2.1 mm panel-mount DC jack, center negative, 12 mm hole", "pedal-parts supplier"),
    "LED": ("5 mm LED + bezel", "any"),
}
def kind(p):
    fp = p["fp"]; v = p["value"]
    if p["value"] == "FXCore": return "jlc"          # consigned: you ship the chips to JLC, they place it
    if fp.startswith(("fxcore_pedal:", "LED_THT:", "Connector_Wire:", "Connector_PinHeader")): return "hand"
    if "LED" in v and fp.startswith("LED_THT"): return "hand"
    return "jlc"
def hand_desc(p):
    for k, (d, w) in HAND.items():
        if k in p["value"]: return d, w
    return "", ""
def natkey(r): return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', r)]
groups = collections.OrderedDict()
for ref in sorted(byref, key=natkey):
    p = byref[ref]
    lcsc = p.get("fields", {}).get("LCSC", "")
    key = (p["value"], p["fp"], lcsc, p["dnp"], kind(p))
    groups.setdefault(key, []).append(ref)
jlc_rows, full_rows = [], []
for (v, fp, lcsc, dnp, k), refs in groups.items():
    fpname = fp.split(":")[-1]
    if k == "jlc" and not dnp:
        jlc_rows.append([("FXCore (consigned part)" if v == "FXCore" else v), ",".join(refs), fpname, lcsc])
    d, w = hand_desc(byref[refs[0]]) if k == "hand" else ("", "")
    if v == "FXCore": d, w = "FXCore DSP, TQFP-64", "Experimental Noize; consign to JLC (send 2 spares)"
    mpn = byref[refs[0]].get("fields", {}).get("MPN", "")
    who = "not fitted (DNP)" if dnp else ("JLC assembly (you supply the chip)" if v == "FXCore" else ("JLC assembly" if k == "jlc" else "you"))
    full_rows.append([len(refs), ",".join(refs), v, fpname, mpn or d, lcsc, who, w])
with open(base + "_JLC_BOM.csv", "w", newline="") as f:
    wr = csv.writer(f); wr.writerow(["Comment", "Designator", "Footprint", "LCSC Part #"]); wr.writerows(jlc_rows)
with open(base + "_full_BOM.csv", "w", newline="") as f:
    wr = csv.writer(f); wr.writerow(["Qty", "References", "Value", "Footprint", "Part / MPN", "LCSC", "Placed by", "Source"]); wr.writerows(full_rows)
n_jlc = sum(len(r[1].split(",")) for r in jlc_rows)
n_hand = sum(r[0] for r in full_rows if r[6] == "you")
print(f"JLC lines {len(jlc_rows)} ({n_jlc} parts), hand parts {n_hand}, total refs {len(byref)}")
print("JLC lines without LCSC (JLC BOM tool will match by value+footprint):")
for r in jlc_rows:
    if not r[3]: print("  ", r[0], "|", r[2], "|", len(r[1].split(",")))
