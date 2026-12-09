"""Analog checks for the FXCore test pedal using ngspice (batch mode)."""
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).parent
CODEC_RIN = sys.argv[1] if len(sys.argv) > 1 else "10k"   # PCM3060 VIN input impedance (verify)

COMMON = f"""
.include {HERE / 'opamp.lib'}
VCC vcc 0 9
* 4.5 V reference: 2 x 10k divider, 47 uF
Rr1 vcc vref 10k
Rr2 vref 0 10k
Cr vref 0 47u
"""

# Guitar pickup: ~8k DCR, 3 H, 150 pF; DC path to ground like a real guitar.
PICKUP = """
Vg g 0 DC 0 AC 1 SIN(0 1 1k)
Lp g gl 3
Rp gl tip 8k
Cp tip 0 150p
"""

SIMS = {
    "input_as_specced": COMMON + PICKUP + f"""
* As written in the spec: no input DC-blocking cap
Rb tip vref 1Meg
Rs tip bin 10k
Cf bin 0 220p
X1 bin bout bout vcc 0 OPAMP
.op
.control
op
print v(tip) v(bout)
.endc
.end
""",
    "input_fixed": COMMON + PICKUP + f"""
* Fixed: 1M pulldown at jack, 100n film DC block, then 1M bias to Vref
Rpd tip 0 1Meg
Cin tip t2 100n
Rb t2 vref 1Meg
Rs t2 bin 10k
Cf bin 0 220p
X1 bin bout bout vcc 0 OPAMP
* into codec: 10 uF AC coupling, codec VIN modeled as Rin to VCOM (2.5 V)
Cc bout vin 10u
Rcod vin vcom {CODEC_RIN}
Vcom vcom 0 2.5
.control
op
print v(tip) v(bout) v(vin)
ac dec 50 5 100k
meas ac g20 find vdb(vin) at=20
meas ac g1k find vdb(vin) at=1k
meas ac g20k find vdb(vin) at=20k
tran 10u 300m 200m
meas tran vinpp pp v(vin)
meas tran boutpp pp v(bout)
.endc
.end
""",
    "output_stage": COMMON + """
* DAC output: 2.5 V DC + 1 Vpk sine (signal level placeholder)
Vd dac 0 DC 2.5 AC 1 SIN(2.5 1 1k)
Rdo dac d1 100
Cd d1 oin 10u
Rbias oin vref 100k
X1 oin obuf obuf vcc 0 OPAMP
Cout obuf jack 1u
Rpdj jack 0 100k
Ramp jack 0 1Meg
.control
op
print v(oin) v(obuf) v(jack)
ac dec 50 5 100k
meas ac g20 find vdb(jack) at=20
meas ac g1k find vdb(jack) at=1k
meas ac g20k find vdb(jack) at=20k
.endc
.end
""",
    "power_up_pop": """
.include """ + str(HERE / 'opamp.lib') + """
* 9 V applied with a 1 ms ramp; codec VCOM rises with its 5 V rail
VCC vcc 0 PWL(0 0 1m 9)
Rr1 vcc vref 10k
Rr2 vref 0 10k
Cr vref 0 47u
Vcom dac 0 PWL(0 0 2m 2.5)
Cd dac oin 10u
Rbias oin vref 100k
X1 oin obuf obuf vcc 0 OPAMP
Cout obuf jack 1u
Rpdj jack 0 100k
Ramp jack 0 1Meg
* input side
Vg tip 0 0
Rpd tip 0 1Meg
.control
tran 50u 3 0 50u
meas tran jackmax max v(jack)
meas tran jackmin min v(jack)
meas tran vref_t90 when v(vref)=4.05 rise=1
.endc
.end
""",
}

for name, net in SIMS.items():
    f = HERE / f"{name}.cir"
    f.write_text(f"* {name}\n" + net)
    out = subprocess.run(["ngspice", "-b", str(f)], capture_output=True, text=True).stdout
    print(f"=== {name} ===")
    for line in out.splitlines():
        if re.match(r"\s*(v\(|g20|g1k|g20k|vinpp|boutpp|jackmax|jackmin|vref_t90)", line):
            print("  " + line.strip())
