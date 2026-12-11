"""Custom footprints for panel parts mounted on the board."""
import os, sys
D = sys.argv[1]
def txt(kind, s, y, layer):
    return f'  (fp_text {kind} "{s}" (at 0 {y}) (layer "{layer}") (effects (font (size 1 1) (thickness 0.15))))\n'
def circle(r, layer, w=0.12):
    return f'  (fp_circle (center 0 0) (end {r} 0) (stroke (width {w}) (type solid)) (fill none) (layer "{layer}"))\n'
def pad(n, x, y, size, drill, shape="circle"):
    return f'  (pad "{n}" thru_hole {shape} (at {x} {y}) (size {size} {size}) (drill {drill}) (layers "*.Cu" "*.Mask"))\n'
def note(s, y):
    return f'  (fp_text user "{s}" (at 0 {y}) (layer "Cmts.User") (effects (font (size 0.8 0.8) (thickness 0.12))))\n'
fps = {
 "MiniToggle_SPDT_P4.70mm": (
   txt("reference", "REF**", -6.5, "F.SilkS") + txt("value", "MiniToggle_SPDT", 6.5, "F.Fab")
   + circle(3.175, "F.Fab", 0.1) + circle(6.7, "F.CrtYd", 0.05)
   + "".join(pad(n, x, 0, 3.2, 2.2, "rect" if n == "1" else "circle") for n, x in (("1", -4.7), ("2", 0), ("3", 4.7)))
   + note("E-Switch/Taiway 100-series PCB pins, 4.70 mm pitch, centered on shaft", 8.5)),
 "JackWire_TS": (
   txt("reference", "REF**", -4, "F.SilkS") + txt("value", "JackWire_TS", 4, "F.Fab")
   + pad("T", -2.3, 0, 2.1, 0.9, "rect") + pad("S", 2.3, 0, 2.1, 0.9)
   + note("wire pads: T = tip, S = sleeve", 6)),
 "Pot_Alpha_16mm_RightAngle_P5.00mm": (
   txt("reference", "REF**", -9.5, "F.SilkS") + txt("value", "Alpha_16mm_RA", 12, "F.Fab")
   + circle(8.0, "F.Fab", 0.1) + circle(3.5, "F.Fab", 0.1) + circle(9.0, "F.CrtYd", 0.05)
   + "".join(pad(n, x, 7.5, 2.2, 1.3, "rect" if n == "1" else "circle") for n, x in (("1", -5), ("2", 0), ("3", 5)))
   + note("VERIFY pin row offset (7.5 mm) against your pot before layout", 14)),
}
os.makedirs(D, exist_ok=True)
for name, body in fps.items():
    open(f"{D}/{name}.kicad_mod", "w").write(
        f'(footprint "{name}" (version 20221018) (generator fxcore_gen) (layer "F.Cu")\n  (attr through_hole)\n{body})\n')
print("ok", list(fps))
