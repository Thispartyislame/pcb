"""1:1 drill template for the FXCore test pedal in a Hammond 1590DD."""
import sys
from reportlab.lib.pagesizes import letter, landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

OUT = sys.argv[1]
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mechanical as M
W, H, WALL_H = M.FACE_W, M.FACE_H, M.WALL_H
FACE = [(name, x, y, d) for name, (x, y, d, _) in M.FACE.items()]
JACKS = [(name, x, z, d) for name, (x, z, d) in M.WALL.items()]
USB_W, USB_H = M.USB_W, M.USB_H

pw, ph = landscape(letter)
c = canvas.Canvas(OUT, pagesize=(pw, ph))
c.setTitle("FXCore Test Pedal - 1590DD Drill Template")

def P(v):
    return v * mm

ox = (pw - P(W)) / 2
face_top = ph - P(22)          # top edge of face outline
wall_top = face_top - P(H) - P(7)

def hole(x0, y0_top, label, x, y, d):
    cx, cy = x0 + P(x), y0_top - P(y)
    c.setLineWidth(0.4)
    if d:
        c.circle(cx, cy, P(d / 2))
    c.setLineWidth(0.25)
    a = P(3)
    c.line(cx - a, cy, cx + a, cy)
    c.line(cx, cy - a, cx, cy + a)
    c.setFont("Helvetica", 6.5)
    r = P((d or USB_H) / 2) + P(1.6)
    c.drawCentredString(cx, cy - r - P(2.4), label)
    if d:
        c.drawCentredString(cx, cy - r - P(5.0), f"{d:g} mm")

# header
c.setFont("Helvetica-Bold", 11)
c.drawString(P(10), ph - P(10), "FXCore Test Pedal  -  Hammond 1590DD drill template")
c.setFont("Helvetica", 7.5)
c.drawString(P(10), ph - P(15),
             "Print at 100% / Actual size (no 'fit to page'). Check the 50 mm bar before drilling. "
             "Pilot every hole at 3 mm, then step-drill to size.")

# top face
c.setLineWidth(0.6)
c.roundRect(ox, face_top - P(H), P(W), P(H), P(5))
c.setFont("Helvetica-Bold", 8)
c.drawString(ox, face_top + P(2), f"TOP FACE (viewed from above)  {W:g} x {H:g} mm  -  jack wall is this edge")
for lab, x, y, d in FACE:
    hole(ox, face_top, lab, x, y, d)

# jack wall
c.setLineWidth(0.6)
c.rect(ox, wall_top - P(WALL_H), P(W), P(WALL_H))
c.setFont("Helvetica-Bold", 8)
c.drawString(ox, wall_top + P(2),
             f"JACK WALL (viewed from outside)  {W:g} x {WALL_H:g} mm  -  this edge meets the top face")
for lab, x, z, d in JACKS:
    if d is None:
        cx, cy = ox + P(x), wall_top - P(z)
        c.setLineWidth(0.4)
        c.rect(cx - P(USB_W / 2), cy - P(USB_H / 2), P(USB_W), P(USB_H))
        c.setLineWidth(0.25)
        c.line(cx - P(3), cy, cx + P(3), cy)
        c.line(cx, cy - P(1.5), cx, cy + P(1.5))
        c.setFont("Helvetica", 6.5)
        c.drawCentredString(cx, cy - P(USB_H / 2) - P(4), f"USB-C  {USB_W:g} x {USB_H:g} mm slot")
    else:
        hole(ox, wall_top, lab, x, z, d)

# scale bar
sx, sy = P(10), P(10)
c.setLineWidth(0.8)
c.line(sx, sy, sx + P(50), sy)
for t in (0, 10, 20, 30, 40, 50):
    c.line(sx + P(t), sy, sx + P(t), sy + P(2 if t % 50 else 3.5))
c.setFont("Helvetica", 7)
c.drawString(sx + P(52), sy - P(0.8), "50 mm - measure this to confirm 1:1 scale")
c.drawString(sx, sy + P(6),
                  "Dimensions are outside nominal; check against your enclosure. Hole sizes assume "
                  "16 mm Alpha pots, 1/4in mini toggles, 12 mm footswitches, 3/8in jacks, M10 rotary.")
c.drawString(sx, sy + P(10.5),
             f"Jacks sit {M.WALL['INPUT'][1]:g} mm down, below the board. USB-C slot at {M.USB_Z:g} mm assumes the board top "
             f"{M.PCB_TOP_Z:g} mm below the face: confirm with a pot fitted before drilling the slot.")
c.showPage()
c.save()
print("ok")
