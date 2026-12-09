"""Generate the FXCore test pedal KiCad 7 schematic (label-connected, one sheet)."""
import math, os, sys, uuid
from sexp import Q, dump, find, first
from libsym import get_symbol, pins as sym_pins
import custom_syms

OUT = sys.argv[1] if len(sys.argv) > 1 else "fxcore_test_pedal"
PROJECT = os.path.basename(OUT)
ROOT_UUID = str(uuid.uuid5(uuid.NAMESPACE_URL, PROJECT))
_n = [0]
def uid():
    _n[0] += 1
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"{PROJECT}/{_n[0]}"))

G = 2.54
def snap(v): return round(v / G) * G

# ---------------------------------------------------------------- footprints
R0603 = "Resistor_SMD:R_0603_1608Metric"
C0603 = "Capacitor_SMD:C_0603_1608Metric"
C0805 = "Capacitor_SMD:C_0805_2012Metric"
C1206 = "Capacitor_SMD:C_1206_3216Metric"
CPEL = "Capacitor_SMD:CP_Elec_5x5.4"
CPEL6 = "Capacitor_SMD:CP_Elec_6.3x5.4"
TANT = "Capacitor_Tantalum_SMD:CP_EIA-3528-21_Kemet-B"
R2512 = "Resistor_SMD:R_2512_6332Metric"
LED5 = "LED_THT:LED_D5.0mm"
LED0603 = "LED_SMD:LED_0603_1608Metric"
SOT23 = "Package_TO_SOT_SMD:SOT-23"
POT = "fxcore_pedal:Pot_Alpha_16mm_RightAngle_P5.00mm"
W2 = "Connector_Wire:SolderWire-0.5sqmm_1x02_P4.6mm_D0.9mm_OD2.1mm"
W3 = "Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical"
W5 = "Connector_PinHeader_2.54mm:PinHeader_1x05_P2.54mm_Vertical"
W9 = "Connector_PinHeader_2.54mm:PinHeader_1x09_P2.54mm_Vertical"
SJ2O = "Jumper:SolderJumper-2_P1.3mm_Open_RoundedPad1.0x1.5mm"
SJ2B = "Jumper:SolderJumper-2_P1.3mm_Bridged_RoundedPad1.0x1.5mm"
SJ3 = "Jumper:SolderJumper-3_P1.3mm_Bridged12_RoundedPad1.0x1.5mm_NumberLabels"
FB = "Inductor_SMD:L_0805_2012Metric"

# ---------------------------------------------------------------- library
CUSTOM = {k: f() for k, f in custom_syms.ALL.items()}
_lib_cache = {}
def libsym(lib_id):
    if lib_id not in _lib_cache:
        lib, name = lib_id.split(":")
        _lib_cache[lib_id] = CUSTOM[name] if lib == custom_syms.LIB else get_symbol(lib, name)
    return _lib_cache[lib_id]

# ---------------------------------------------------------------- parts
groups = {}      # group -> list of parts
counters = {}
parts_all = []
def nextref(prefix):
    counters[prefix] = counters.get(prefix, 0) + 1
    return f"{prefix}{counters[prefix]}"

def part(group, prefix, lib_id, value, fp, nets, unit=1, ref=None, fields=None, dnp=False):
    """nets: {pin_number: net_name or None (no-connect)}; unlisted visible pins -> error."""
    ref = ref or nextref(prefix)
    p = dict(ref=ref, lib_id=lib_id, value=value, fp=fp, nets=nets, unit=unit,
             fields=fields or {}, dnp=dnp, group=group)
    groups.setdefault(group, []).append(p)
    parts_all.append(p)
    return ref

def R(g, v, a, b, fp=R0603, **k): return part(g, "R", "Device:R", v, fp, {"1": a, "2": b}, **k)
def C(g, v, a, b, fp=C0603, **k): return part(g, "C", "Device:C", v, fp, {"1": a, "2": b}, **k)
def CP(g, v, plus, minus, fp=CPEL, **k): return part(g, "C", "Device:C_Polarized", v, fp, {"1": plus, "2": minus}, **k)
def LED(g, v, a, k_, fp=LED5, **k): return part(g, "D", "Device:LED", v, fp, {"2": a, "1": k_}, **k)
def NFET(g, v, gate, s, d, **k): return part(g, "Q", "Transistor_FET:2N7002", v, SOT23, {"1": gate, "2": s, "3": d}, **k)
def SJ(g, v, a, b, bridged=False):
    return part(g, "JP", "Jumper:SolderJumper_2_Bridged" if bridged else "Jumper:SolderJumper_2_Open",
                v, SJ2B if bridged else SJ2O, {"1": a, "2": b})
def FLAG(g, net): return part(g, "#FLG", "power:PWR_FLAG", "PWR_FLAG", "", {"1": net})

V9, V5A, V33, V33A, GND, VREF = "+9V", "+5VA", "+3V3", "+3V3A", "GND", "VREF"

# ================================================================ POWER
g = "Power"
part(g, "J", "Connector:Barrel_Jack", "9V DC (center = GND)", W2, {"1": GND, "2": "+9V_IN"})
part(g, "Q", "Device:Q_PMOS_GSD", "AO3401A", SOT23, {"1": "PFET_G", "2": "+9V_P", "3": "+9V_IN"})
R(g, "100k", "PFET_G", GND)
part(g, "D", "Device:D_Zener", "BZT52C10 (10V)", "Diode_SMD:D_SOD-123", {"1": "+9V_P", "2": "PFET_G"}, ref="D6")
part(g, "FB", "Device:FerriteBead", "600R@100MHz", FB, {"1": "+9V_P", "2": V9})
CP(g, "100uF 25V", V9, GND, fp=CPEL6)
C(g, "100nF", V9, GND)
R(g, "10k", V9, VREF); R(g, "10k", VREF, GND); CP(g, "47uF 16V", VREF, GND)
# 5 V analog (codec VCC)
part(g, "U", "Regulator_Linear:LP2985-5.0", "LP2985-5.0", "Package_TO_SOT_SMD:SOT-23-5", ref="U5", nets=
     {"1": V9, "2": GND, "3": V9, "4": "BP5", "5": V5A})
C(g, "1uF", V9, GND, fp=C0805); C(g, "10nF", "BP5", GND); C(g, "2.2uF", V5A, GND, fp=C0805)
# 3.3 V for codec VDD, from 5 V rail
part(g, "U", "Regulator_Linear:LP2985-3.3", "LP2985-3.3", "Package_TO_SOT_SMD:SOT-23-5", ref="U8", nets=
     {"1": V5A, "2": GND, "3": V5A, "4": "BP33", "5": V33A})
C(g, "10nF", "BP33", GND); C(g, "2.2uF", V33A, GND, fp=C0805)
# 3.3 V digital
R(g, "22R 1W", V9, "+9V_D", fp=R2512)
part(g, "U", "Regulator_Linear:AMS1117-3.3", "AMS1117-3.3", "Package_TO_SOT_SMD:SOT-223-3_TabPin2", ref="U6", nets=
     {"1": GND, "2": V33, "3": "+9V_D"})
C(g, "10uF", "+9V_D", GND, fp=C0805); CP(g, "22uF 10V tantalum", V33, GND, fp=TANT)
FLAG(g, GND); FLAG(g, "+9V_IN"); FLAG(g, V9); FLAG(g, "+9V_D")

# ================================================================ FXCORE
g = "FXCore"
fx = {}
for num, nm, typ in custom_syms.FXCORE_LEFT + custom_syms.FXCORE_RIGHT:
    fx[num] = None
fx.update({n: GND for n, _ in custom_syms.FXCORE_BOTTOM})
for n in ("8", "19", "26", "34", "39", "54", "60"): fx[n] = V33
fx.update({"1": "POT0", "2": "POT1", "3": "POT2", "4": "POT3", "5": "POT4", "6": "POT5",
           "9": "~{FX_RESET}", "10": "PLLR0", "11": "PLLR1",
           "12": "SW0", "13": "SW1", "14": "SW2", "15": "SW3", "16": "SW4", "23": "TAP",
           "24": "ENABLE", "21": V33, "27": "PGM0", "28": "PGM1", "29": "PGM2", "30": "PGM3",
           "31": "OSC_IN", "56": "I2CA0", "57": "I2CA1", "58": "I2CA2", "61": "I2CA3",
           "62": "I2CA4", "63": "I2CA5", "64": "I2CA6",
           "41": "SDA", "42": "SCL", "43": "LRCK", "52": "LRCK", "49": "BCK", "44": "BCK",
           "47": "MCLK_SRC", "48": "~{CODEC_RST}", "45": "DAC_DIN", "46": None,
           "50": "ADC_DOUT", "51": GND, "17": "USER0", "18": "USER1", "22": "OFLO"})
part(g, "U", "fxcore_pedal:FXCore", "FXCore", "Package_QFP:TQFP-64_10x10mm_P0.5mm", fx, ref="U1")
for _ in range(7): C(g, "100nF", V33, GND, fp="Capacitor_SMD:C_0402_1005Metric")
C(g, "10uF", V33, GND, fp=C0805)
# reset
R(g, "10k", V33, "~{FX_RESET}"); C(g, "100nF", "~{FX_RESET}", GND)
part(g, "SW", "Switch:SW_Push", "RESET", "Button_Switch_SMD:SW_Push_1P1T_XKB_TS-1187A", {"1": "~{FX_RESET}", "2": GND})
NFET(g, "2N7002", "RST_GATE", GND, "~{FX_RESET}")
R(g, "100k", "RST_GATE", GND)
R(g, "0R (fit after GP0 config)", "GP0", "RST_GATE", dnp=True)
# clock
part(g, "Y", "Oscillator:ASE-xxxMHz", "12.288MHz", "Oscillator:Oscillator_SMD_Abracon_ASE-4Pin_3.2x2.5mm",
     {"1": V33, "2": GND, "3": "OSC_OUT", "4": V33})
C(g, "100nF", V33, GND); R(g, "33R", "OSC_OUT", "OSC_IN")
# PLL range: open = 48 kHz (internal pull-ups)
SJ(g, "PLL0 (open=48k)", "PLLR0", GND); SJ(g, "PLL1 (open=48k)", "PLLR1", GND)
# I2C address 0x30: A4, A5 open; others bridged to GND
for i in range(7):
    SJ(g, f"I2CA{i}", f"I2CA{i}", GND, bridged=i not in (4, 5))
# enable
SJ(g, "ENABLE (open=on)", "ENABLE", GND)
# 47k pull-ups: these inputs are read high when open; don't depend on internal pull-ups
for n in ["ENABLE", "PLLR0", "PLLR1"] + [f"I2CA{i}" for i in range(7)]:
    R(g, "47k", V33, n)
# I2C pull-ups + header
R(g, "1.5k", V33, "SDA"); R(g, "1.5k", V33, "SCL")
part(g, "J", "Connector_Generic:Conn_01x04", "I2C (DNP)", "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical",
     {"1": V33, "2": "SDA", "3": "SCL", "4": GND}, dnp=True)

# ================================================================ CONTROLS
g = "Controls"
for i in range(6):
    part(g, "RV", "Device:R_Potentiometer", "B10k", POT, {"1": GND, "2": f"POT{i}", "3": V33})
    C(g, "100nF", f"POT{i}", GND)
for i in range(4):
    part(g, "SW", "Switch:SW_SPDT", f"SW{i} toggle", "fxcore_pedal:MiniToggle_SPDT_P4.70mm", {"1": GND, "2": f"SW{i}", "3": None})
for nm in ("SW4", "TAP"):
    part(g, "SW", "Switch:SW_Push", f"{nm} footswitch", W2, {"1": f"FS_{nm}", "2": GND})
    R(g, "1k", f"FS_{nm}", nm); C(g, "100nF", nm, GND)
for n in ("SW0", "SW1", "SW2", "SW3", "SW4", "TAP"):
    R(g, "47k", V33, n)
part(g, "SW", "Switch:SW_Coded", "PROGRAM hex (real code)", W5,
     {"1": V33, "2": "PGM0", "3": "PGM1", "4": "PGM2", "5": "PGM3"})
for i in range(4): R(g, "10k", f"PGM{i}", GND)
for nm in ("USER0", "USER1", "OFLO"):
    R(g, "470R", nm, f"{nm}_LED"); LED(g, f"{nm} LED", f"{nm}_LED", GND)

# ================================================================ USB
g = "USB"
part(g, "J", "Connector:USB_C_Receptacle_USB2.0_16P", "USB-C",
     "Connector_USB:USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal",
     {"A1": GND, "A4": "VBUS", "A5": "CC1", "A6": "USB_DP", "A7": "USB_DM", "A8": None,
      "B5": "CC2", "B6": "USB_DP", "B7": "USB_DM", "B8": None, "S1": GND})
R(g, "5.1k", "CC1", GND); R(g, "5.1k", "CC2", GND)
part(g, "U", "Power_Protection:USBLC6-2SC6", "USBLC6-2SC6", "Package_TO_SOT_SMD:SOT-23-6", ref="U7", nets=
     {"1": "USB_DP", "6": "USB_DP", "3": "USB_DM", "4": "USB_DM", "2": GND, "5": "VBUS"})
part(g, "U", "Interface_USB:MCP2221AxSL", "MCP2221A-I/SL", "Package_SO:SOIC-14_3.9x8.7mm_P1.27mm", ref="U4", nets=
     {"1": V33, "11": V33, "14": GND, "13": "USB_DP", "12": "USB_DM", "4": "USB_RSTN",
      "9": "SDA", "10": "SCL", "2": "GP0", "3": "GP1", "7": None, "8": None, "5": "URX", "6": None})
C(g, "100nF", V33, GND)
R(g, "47k", "VBUS", "USB_RSTN"); R(g, "100k", "USB_RSTN", GND)
R(g, "10k", V33, "URX")
LED(g, "USB activity", V33, "USB_LED", fp=LED0603); R(g, "1k", "USB_LED", "GP1")
FLAG(g, "VBUS")

# ================================================================ CODEC
g = "Codec"
part(g, "U", "fxcore_pedal:PCM3060", "PCM3060PW", "Package_SO:TSSOP-28_4.4x9.7mm_P0.65mm", ref="U2", nets=
     {"24": V5A, "7": V33A, "25": "ADC_INL", "26": "ADC_INR", "21": "VCOM", "28": "MODE",
      "27": GND, "1": "FMT", "2": GND, "15": "~{CODEC_RST}",
      "6": "MCLK", "9": "MCLK", "5": "BCK", "10": "BCK", "4": "LRCK", "11": "LRCK",
      "3": "ADC_DOUT", "12": "DAC_DIN", "20": "DAC_L", "18": "DAC_R", "19": None, "17": None,
      "14": None, "13": None, "8": GND, "16": GND, "22": GND, "23": GND})
R(g, "33R", "MCLK_SRC", "MCLK")
R(g, "220k 5%", V33A, "MODE")
part(g, "JP", "Jumper:SolderJumper_3_Bridged12", "FMT (1-2 = I2S)", SJ3, {"1": GND, "2": "FMT", "3": V33A})
C(g, "100nF", V5A, GND); CP(g, "10uF 16V", V5A, GND)
C(g, "100nF", V33A, GND); CP(g, "10uF 16V", V33A, GND)
C(g, "100nF", "VCOM", GND); CP(g, "10uF 16V", "VCOM", GND)
CP(g, "10uF 16V", "ADC_INR", GND)   # VINR AC-grounded; pin sits at VCOM (+)

# ================================================================ ANALOG
g = "Analog"
OPA = "Amplifier_Operational:OPA1679"
OPA_FP = "Package_SO:SOIC-14_3.9x8.7mm_P1.27mm"
g = "AnalogIn"   # input stage sits by the input jack
# input
part(g, "J", "Connector_Audio:AudioJack2", "INPUT", "fxcore_pedal:JackWire_TS", {"T": "IN_TIP", "S": GND})
R(g, "1M", "IN_TIP", GND)
C(g, "100nF 50V C0G", "IN_TIP", "IN_AC", fp=C1206)
R(g, "1M", "IN_AC", VREF); R(g, "10k", "IN_AC", "BUF_IN"); C(g, "220pF 50V C0G", "BUF_IN", GND)
part(g, "U", OPA, "OPA1679", OPA_FP, {"3": "BUF_IN", "2": "BUF_OUT", "1": "BUF_OUT"}, unit=1, ref="U3")
CP(g, "10uF 16V", "BUF_OUT", "ADC_INL")
g = "Analog"
# outputs
for side, unit, pins_ in (("L", 2, ("5", "6", "7")), ("R", 3, ("10", "9", "8"))):
    CP(g, "10uF 16V", f"OUT{side}_C", f"DAC_{side}")
    R(g, "2.7k", f"OUT{side}_C", f"OUT{side}_IN"); R(g, "8.2k", f"OUT{side}_IN", "VREF_BUF")
    part(g, "U", OPA, "OPA1679", OPA_FP,
         {pins_[0]: f"OUT{side}_IN", pins_[1]: f"OUT{side}_BUF", pins_[2]: f"OUT{side}_BUF"}, unit=unit, ref="U3")
    R(g, "220R", f"OUT{side}_BUF", f"OUT{side}_R")
    C(g, "1uF 50V X7R", f"OUT{side}_R", f"OUT{side}_DC", fp=C1206)
    R(g, "1k", f"OUT{side}_DC", f"FX_OUT{side}")
    R(g, "100k", f"FX_OUT{side}", GND)
    NFET(g, "2N7002", "MUTE", f"MUTE{side}_S", f"FX_OUT{side}")
    NFET(g, "2N7002", "MUTE", f"MUTE{side}_S", GND)
# unused amp: follower on VREF
part(g, "U", OPA, "OPA1679", OPA_FP, {"12": VREF, "13": "VREF_BUF", "14": "VREF_BUF"}, unit=4, ref="U3")
part(g, "U", OPA, "OPA1679", OPA_FP, {"4": V9, "11": GND}, unit=5, ref="U3")
C(g, "100nF", V9, GND)
# mute timer
C(g, "1uF", V9, "MUTE", fp=C0805); R(g, "1M", "MUTE", GND)
# output jacks + 3PDT bypass
part(g, "J", "Connector_Audio:AudioJack2", "OUT L", "fxcore_pedal:JackWire_TS", {"T": "OUTL_TIP", "S": GND})
part(g, "J", "Connector_Audio:AudioJack2", "OUT R", "fxcore_pedal:JackWire_TS", {"T": "OUTR_TIP", "S": GND})
part(g, "J", "fxcore_pedal:3PDT_Wiring", "BYPASS 3PDT", W9,
     {"1": "OUTL_TIP", "2": "IN_TIP", "3": "FX_OUTL", "4": "OUTR_TIP", "5": "IN_TIP",
      "6": "FX_OUTR", "7": GND, "8": "BYP_LED_K", "9": None})
R(g, "4.7k", V9, "BYP_LED_A"); LED(g, "BYPASS LED", "BYP_LED_A", "BYP_LED_K")

# fix U3 refs: other prefixes counted 'U' for U3 — keep counters honest
# ---------------------------------------------------------------- layout
LABEL_W = 1.0   # mm per character for label length estimate
def geometry(p):
    sym = libsym(p["lib_id"])
    ps = [q for q in sym_pins(sym, p["unit"]) if not q["hidden"]]
    xs, ys = [0.0], [0.0]
    for q in ps:
        net = p["nets"].get(q["number"])
        L = 2 * G + (len(net) * LABEL_W + 2 if net else 0)
        a = math.radians(q["ang"] + 180)
        ex, ey = q["x"] + math.cos(a) * L, -(q["y"] + math.sin(a) * L)
        xs += [-q["x"] if False else q["x"], ex]; ys += [-q["y"], ey]
    m = max(abs(v) for v in [q['x'] for q in ps] + [0]); xs += [-m, m]
    return min(xs), max(xs), min(ys), max(ys)

def layout_group(parts, width):
    x = y = 0.0; row_h = 0.0; pos = []
    for p in parts:
        x0, x1, y0, y1 = geometry(p)
        w, h = max(x1 - x0 + 2 * G, 16.0), y1 - y0 + 3 * G
        if x + w > width and x > 0:
            x = 0; y += row_h; row_h = 0
        pos.append((p, snap(x - x0), snap(y - y0 + 8)))
        x += w; row_h = max(row_h, h)
    return pos, y + row_h

PAGE_W, PAGE_H = 1189, 841
COLS = [("Power", 395), ("FXCore", 395), ("USB", 395), ("Controls", 395), ("Codec", 395), ("AnalogIn", 395), ("Analog", 395)]
placed = []
missing_groups = set(groups) - {n for n, _ in COLS}
if missing_groups: raise SystemExit(f'groups not laid out: {missing_groups}')
col_x = [15, 425]; col_y = [25, 25]
texts = []
for name, width in COLS:
    pos, h = layout_group(groups[name], width)
    c = 0 if col_y[0] <= col_y[1] else 1
    ox, oy = col_x[c], col_y[c]
    texts.append((name, ox, oy + 2))
    for p, x, y in pos:
        placed.append((p, snap(ox + x), snap(oy + y)))
    col_y[c] += h + 20
page_h = max(col_y) + 20
paper = "A1" if page_h <= 580 else None

# ---------------------------------------------------------------- sourcing
SOURCING = {   # value -> (MPN, LCSC)
    "PCM3060PW": ("PCM3060PWR", "C2651841"),
    "OPA1679": ("OPA1679IDR", "C2878631"),
    "MCP2221A-I/SL": ("MCP2221A-I/SL", "C640876"),
    "LP2985-5.0": ("LP2985-50DBVR", "C74511"),
    "LP2985-3.3": ("LP2985-33DBVR", "C95414"),
    "AMS1117-3.3": ("AMS1117-3.3", "C6186"),
    "AO3401A": ("AO3401A", "C15127"),
    "12.288MHz": ("OT322512.288MJBA4SL", "C2896602"),
    "USB-C": ("USB4105-GF-A", "C3020560"),
    "USBLC6-2SC6": ("USBLC6-2SC6", ""),
    "FXCore": ("FXCore", ""),
}
for p in parts_all:
    if p["value"] in SOURCING:
        mpn, lcsc = SOURCING[p["value"]]
        p["fields"].update({"MPN": mpn, "LCSC": lcsc})

# ---------------------------------------------------------------- emit
items = []
used_libs = []
for p, X, Y in placed:
    sym = libsym(p["lib_id"])
    if p["lib_id"] not in used_libs: used_libs.append(p["lib_id"])
    allp = sym_pins(sym, p["unit"])
    vis = [q for q in allp if not q["hidden"]]
    # check net coverage
    missing = [q["number"] for q in vis if q["number"] not in p["nets"]]
    if missing: raise SystemExit(f"{p['ref']} ({p['lib_id']} u{p['unit']}) pins without nets: {missing}")
    is_flag = p["lib_id"].startswith("power:")
    hide_ref = is_flag
    props = [
        ["property", Q("Reference"), Q(p["ref"]), ["at", X, Y - 3.81, 0], ["effects", ["font", ["size", 1.27, 1.27]]] + (["hide"] if hide_ref else [])],
        ["property", Q("Value"), Q(p["value"]), ["at", X, Y + 3.81, 0], ["effects", ["font", ["size", 1.27, 1.27]]]],
        ["property", Q("Footprint"), Q(p["fp"]), ["at", X, Y, 0], ["effects", ["font", ["size", 1.27, 1.27]], "hide"]],
        ["property", Q("Datasheet"), Q("~"), ["at", X, Y, 0], ["effects", ["font", ["size", 1.27, 1.27]], "hide"]],
    ]
    for k, v in p["fields"].items():
        props.append(["property", Q(k), Q(v), ["at", X, Y, 0], ["effects", ["font", ["size", 1.27, 1.27]], "hide"]])
    inst = ["symbol", ["lib_id", Q(p["lib_id"])], ["at", X, Y, 0], ["unit", p["unit"]],
            ["in_bom", "no" if (is_flag or p["lib_id"].startswith("Jumper:")) else "yes"], ["on_board", "no" if is_flag else "yes"],
            ["dnp", "yes" if p["dnp"] else "no"], ["uuid", uid()]] + props
    inst += [["pin", Q(q["number"]), ["uuid", uid()]] for q in allp]
    inst.append(["instances", ["project", Q(PROJECT), ["path", Q("/" + ROOT_UUID), ["reference", Q(p["ref"])], ["unit", p["unit"]]]]])
    items.append(inst)
    for q in vis:
        net = p["nets"][q["number"]]
        px, py = X + q["x"], Y - q["y"]
        if net is None:
            if q["type"] != "no_connect":
                items.append(["no_connect", ["at", round(px, 2), round(py, 2)], ["uuid", uid()]])
            continue
        if is_flag:
            ex, ey = px, py
        else:
            a = math.radians(q["ang"] + 180)
            ex, ey = px + round(math.cos(a)) * G, py - round(math.sin(a)) * G
            items.append(["wire", ["pts", ["xy", round(px, 2), round(py, 2)], ["xy", round(ex, 2), round(ey, 2)]],
                          ["stroke", ["width", 0], ["type", "default"]], ["uuid", uid()]])
        out = (q["ang"] + 180) % 360
        ang = {0: 0, 90: 90, 180: 180, 270: 270}[int(out)]
        just = "left" if ang in (0, 90) else "right"
        items.append(["label", Q(net), ["at", round(ex, 2), round(ey, 2), ang], ["fields_autoplaced"],
                      ["effects", ["font", ["size", 1.27, 1.27]], ["justify", just, "bottom"]], ["uuid", uid()]])

for name, x, y in texts:
    items.append(["text", Q(name.upper()), ["at", x, y, 0], ["effects", ["font", ["size", 3, 3], "bold"], ["justify", "left", "bottom"]], ["uuid", uid()]])
items.append(["text", Q("FXCore Test Pedal - net-label schematic generated from the board spec. Pins connect through labels with the same name."),
              ["at", 15, 15, 0], ["effects", ["font", ["size", 2, 2]], ["justify", "left", "bottom"]], ["uuid", uid()]])

lib_symbols = ["lib_symbols"] + [libsym(l) for l in used_libs]
paper_expr = ["paper", Q("A1")] if paper else ["paper", Q("User"), 841, snap(page_h)]
sch = ["kicad_sch", ["version", 20230121], ["generator", "eeschema"], ["uuid", ROOT_UUID], paper_expr,
       ["title_block", ["title", Q("FXCore Test Pedal")], ["date", Q("2026-12-09")], ["rev", Q("A")]],
       lib_symbols] + items + [["sheet_instances", ["path", Q("/"), ["page", Q("1")]]]]
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
open(OUT + ".kicad_sch", "w").write(dump(sch) + "\n")

# custom library + tables + project
lib = ["kicad_symbol_lib", ["version", 20220914], ["generator", "fxcore_gen"]] + list(CUSTOM.values())
d = os.path.dirname(OUT) or "."
open(os.path.join(d, "fxcore_pedal.kicad_sym"), "w").write(dump(lib) + "\n")
open(os.path.join(d, "fp-lib-table"), "w").write(
    '(fp_lib_table\n  (lib (name "fxcore_pedal")(type "KiCad")(uri "${KIPRJMOD}/fxcore_pedal.pretty")(options "")(descr "FXCore pedal panel-part footprints"))\n)\n')
open(os.path.join(d, "sym-lib-table"), "w").write(
    '(sym_lib_table\n  (lib (name "fxcore_pedal")(type "KiCad")(uri "${KIPRJMOD}/fxcore_pedal.kicad_sym")(options "")(descr "FXCore pedal custom symbols"))\n)\n')
import json
open(OUT + ".kicad_pro", "w").write(json.dumps({"meta": {"filename": PROJECT + ".kicad_pro", "version": 1},
                                                 "schematic": {}, "boards": [], "sheets": [[ROOT_UUID, ""]]}, indent=2))
print(f"{len(parts_all)} symbol units, {sum(1 for i in items if i[0]=='label')} labels, page height {page_h:.0f} mm")
json.dump([dict(ref=p["ref"], lib_id=p["lib_id"], unit=p["unit"], fp=p["fp"], nets=p["nets"], dnp=p["dnp"], value=p["value"], fields=p["fields"], group=p["group"])
           for p in parts_all], open(OUT + ".intent.json", "w"), indent=1)
