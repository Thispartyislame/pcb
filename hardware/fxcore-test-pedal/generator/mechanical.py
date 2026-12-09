"""Single source of truth for panel positions (Hammond 1590DD) and the board outline.

Face coordinates, mm: top face viewed from above, x from the left edge, y from the jack-wall edge.
Wall coordinates, mm: jack wall viewed from OUTSIDE, x from its left edge, z down from the top-face edge.
"""
FACE_W, FACE_H, WALL_H = 188.0, 119.0, 37.5   # measured on the actual enclosure (outside)

# Depths below the outside of the top face (z). Assumed, to verify on the first build:
PCB_TOP_Z = 12.0        # board top surface, set by the 16 mm pot body + nut + lid thickness
PCB_THICK = 1.6

# panel part: name -> (x, y, hole_mm, ref or None)   (ref = part on the board at this point)
FACE = {
    "POT0": (30, 40, 7.5, "RV1"), "POT1": (65, 40, 7.5, "RV2"), "POT2": (100, 40, 7.5, "RV3"),
    "POT3": (30, 64, 7.5, "RV4"), "POT4": (65, 64, 7.5, "RV5"), "POT5": (100, 64, 7.5, "RV6"),
    "PROGRAM": (150, 50, 10.0, None),                 # moved down: body clears the input jack + plug                 # panel-mounted rotary, wired; body passes through a board cutout
    "SW0": (24, 80, 6.5, "SW2"), "SW1": (46, 80, 6.5, "SW3"), "SW2": (68, 80, 6.5, "SW4"), "SW3": (90, 80, 6.5, "SW5"),   # >= 25 mm from footswitches
    "USER0": (135, 70, 5.0, "D1"), "USER1": (150, 70, 5.0, "D2"), "OFLO": (165, 70, 5.0, "D3"),
    "BYP LED": (153, 84, 5.0, "D5"),
    "TAP": (35, 104, 12.2, None), "SW4": (100, 104, 12.2, None), "BYPASS": (153, 104, 12.2, None),
}
ROTARY_CUTOUT_D = 28.0   # Lorlin BCKS body is 26.2 mm across

# Jack wall, viewed from outside. Jacks sit BELOW the board plane (z 17..33 for a 3/8 in jack body).
USB_W, USB_H = 13.0, 7.0   # passes a typical USB-C cable overmold so the plug reaches the board-edge receptacle
USB_Z = PCB_TOP_Z - 1.6  # USB-C mouth centre: connector sits on the board's top side
WALL = {
    "INPUT": (25, 25, 9.5), "9V DC": (60, 25, 12.0), "USB-C": (94, USB_Z, None),
    "OUT L": (128, 25, 9.5), "OUT R": (163, 25, 9.5),
}
def wall_to_face_x(xw): return FACE_W - xw

# Board outline in face coordinates: clear of the walls, and clear of the footswitch bodies below y = 95
BOARD = (6.0, 5.0, 182.0, 92.0)   # x0, y0, x1, y1
CORNER_NOTCH = 10.0   # jack-wall corners notched to clear the lid-screw bosses
