"""Custom KiCad symbols: FXCore (TQFP-64) and PCM3060 (TSSOP-28)."""
from sexp import Q

LIB = "fxcore_pedal"

# (number, name, type) — left column then right column, top to bottom
FXCORE_LEFT = [
    ("1", "POT0", "input"), ("2", "POT1", "input"), ("3", "POT2", "input"),
    ("4", "POT3", "input"), ("5", "POT4", "input"), ("6", "POT5", "input"),
    ("9", "~{RESET}", "input"), ("10", "PLLRANGE0", "input"), ("11", "PLLRANGE1", "input"),
    ("12", "SW0", "input"), ("13", "SW1", "input"), ("14", "SW2", "input"),
    ("15", "SW3", "input"), ("16", "SW4", "input"), ("23", "TAP", "input"),
    ("24", "ENABLE/~{BYPASS}", "input"), ("21", "MASTER/~{SLAVE}", "input"),
    ("27", "PGM0", "input"), ("28", "PGM1", "input"), ("29", "PGM2", "input"),
    ("30", "PGM3", "input"), ("31", "OSC_IN", "input"),
    ("56", "I2CA0", "input"), ("57", "I2CA1", "input"), ("58", "I2CA2", "input"),
    ("61", "I2CA3", "input"), ("62", "I2CA4", "input"), ("63", "I2CA5", "input"),
    ("64", "I2CA6", "input"),
]
FXCORE_RIGHT = [
    ("8", "VDD", "power_in"), ("19", "VDD", "power_in"), ("26", "VDD", "power_in"),
    ("34", "VDD", "power_in"), ("39", "VDD", "power_in"), ("54", "VDD", "power_in"),
    ("60", "VDD", "power_in"),
    ("41", "SDA", "bidirectional"), ("42", "SCL", "input"),
    ("43", "LRCK0", "bidirectional"), ("52", "LRCK1", "input"),
    ("49", "SCK0", "bidirectional"), ("44", "SCK1", "input"),
    ("47", "MCLKOUT", "output"), ("48", "~{CODEC_RST}", "output"),
    ("45", "SDO0", "output"), ("46", "SDO1", "output"),
    ("50", "SDI0", "input"), ("51", "SDI1", "input"),
    ("17", "USER0", "output"), ("18", "USER1", "output"), ("22", "OFLO", "output"),
    ("32", "I_TESTO_4", "no_connect"), ("33", "I_TESTO_1", "no_connect"),
    ("36", "I_TESTO_2", "no_connect"), ("37", "I_TESTO_3", "no_connect"),
    ("38", "TEST1", "no_connect"), ("53", "TEST2", "no_connect"),
]
FXCORE_BOTTOM = [("7", "GND"), ("20", "GND"), ("25", "GND"), ("35", "GND"),
                 ("40", "GND"), ("55", "GND"), ("59", "GND")]

PCM_LEFT = [
    ("24", "VCC", "power_in"), ("7", "VDD", "power_in"),
    ("25", "VINL", "input"), ("26", "VINR", "input"), ("21", "VCOM", "passive"),
    ("28", "MODE", "input"), ("27", "MS/IFMD", "input"), ("1", "FMT", "input"),
    ("2", "DEMP", "input"), ("15", "~{RST}", "input"),
]
PCM_RIGHT = [
    ("6", "SCKI1", "input"), ("5", "BCK1", "input"), ("4", "LRCK1", "input"),
    ("3", "DOUT", "output"),
    ("9", "SCKI2", "input"), ("10", "BCK2", "input"), ("11", "LRCK2", "input"),
    ("12", "DIN", "input"),
    ("20", "VOUTL+", "output"), ("19", "VOUTL-", "output"),
    ("18", "VOUTR+", "output"), ("17", "VOUTR-", "output"),
    ("14", "ZEROL", "output"), ("13", "ZEROR", "output"),
]
PCM_BOTTOM = [("8", "DGND"), ("16", "SGND"), ("22", "AGND2"), ("23", "AGND1")]

# 3PDT footswitch wiring pads: pole A (Out L), pole B (Out R), pole C (LED)
TPDT = [("1", "A_COM"), ("2", "A_BYP"), ("3", "A_FX"), ("4", "B_COM"), ("5", "B_BYP"),
        ("6", "B_FX"), ("7", "C_COM"), ("8", "C_ON"), ("9", "C_OFF")]

P = 2.54
FONT = ["effects", ["font", ["size", 1.27, 1.27]]]


def _prop(name, val, x, y, hide=False):
    eff = ["effects", ["font", ["size", 1.27, 1.27]]]
    if hide:
        eff.append("hide")
    return ["property", Q(name), Q(val), ["at", x, y, 0], eff]


def _pin(num, name, typ, x, y, ang, length=P * 2):
    return ["pin", typ, "line", ["at", x, y, ang], ["length", length],
            ["name", Q(name), FONT], ["number", Q(num), FONT]]


def _ic(name, ref, value, fp, left, right, bottom, width):
    n = max(len(left), len(right))
    h = (n + 1) * P
    top = round((h / 2) / P) * P
    pins = []
    for i, (num, nm, typ) in enumerate(left):
        pins.append(_pin(num, nm, typ, -width / 2 - 2 * P, top - (i + 1) * P, 0))
    for i, (num, nm, typ) in enumerate(right):
        pins.append(_pin(num, nm, typ, width / 2 + 2 * P, top - (i + 1) * P, 180))
    bot = top - h
    nb = len(bottom)
    for i, (num, nm) in enumerate(bottom):
        x = round((i - (nb - 1) / 2) * P, 2)
        pins.append(_pin(num, nm, "power_in", x, bot - 2 * P, 90))
    body = ["rectangle", ["start", -width / 2, top], ["end", width / 2, bot],
            ["stroke", ["width", 0.254], ["type", "default"]], ["fill", ["type", "background"]]]
    return ["symbol", Q(f"{LIB}:{name}"), ["in_bom", "yes"], ["on_board", "yes"],
            _prop("Reference", ref, 0, top + 1.27),
            _prop("Value", value, 0, bot - 2 * P - 2.54),
            _prop("Footprint", fp, 0, 0, True),
            _prop("Datasheet", "", 0, 0, True),
            ["symbol", Q(f"{name}_0_1"), body],
            ["symbol", Q(f"{name}_1_1")] + pins]


def fxcore():
    return _ic("FXCore", "U", "FXCore", "Package_QFP:TQFP-64_10x10mm_P0.5mm",
               FXCORE_LEFT, FXCORE_RIGHT, FXCORE_BOTTOM, 30.48)


def pcm3060():
    return _ic("PCM3060", "U", "PCM3060", "Package_SO:TSSOP-28_4.4x9.7mm_P0.65mm",
               PCM_LEFT, PCM_RIGHT, PCM_BOTTOM, 20.32)


def tpdt():
    left = [(n, nm, "passive") for n, nm in TPDT]
    return _ic("3PDT_Wiring", "J", "3PDT", "", left, [], [], 15.24)


ALL = {"FXCore": fxcore, "PCM3060": pcm3060, "3PDT_Wiring": tpdt}
