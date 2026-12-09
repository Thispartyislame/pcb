import pathlib, subprocess, re
H = pathlib.Path(__file__).parent
lib = H/'opamp.lib'
nets = {
"input_circuit_only": f"""
.include {lib}
VCC vcc 0 9
Rr1 vcc vref 10k
Rr2 vref 0 10k
Cr vref 0 47u
Vg tip 0 DC 0 AC 1
Rpd tip 0 1Meg
Cin tip t2 100n
Rb t2 vref 1Meg
Rs t2 bin 10k
Cf bin 0 220p
X1 bin bout bout vcc 0 OPAMP
Cc bout vin 10u
Rcod vin vcom 10k
Vcom vcom 0 2.5
.control
ac dec 50 5 100k
meas ac g20 find vdb(vin) at=20
meas ac g20k find vdb(vin) at=20k
meas ac f3db_hi when vdb(vin)=-3 fall=1
.endc
.end
""",
"power_up_with_mute": f"""
.include {lib}
VCC vcc 0 PWL(0 0 1m 9)
Rr1 vcc vref 10k
Rr2 vref 0 10k
Cr vref 0 47u
Vcom dac 0 PWL(0 0 2m 2.5)
Cd dac oin 10u
Rbias oin vref 100k
X1 oin obuf obuf vcc 0 OPAMP
Cout obuf o2 1u
Rser o2 jack 1k
Rpdj jack 0 100k
Ramp jack 0 1Meg
* mute: 1 uF from 9 V to gate, 1M gate to GND -> gate high ~1 s after power-up
Cm vcc gate 1u
Rm gate 0 1Meg
Smute jack 0 gate 0 swmod
.model swmod sw vt=2.0 vh=0.1 ron=5 roff=1e9
.control
tran 50u 3 0 50u
meas tran jackmax max v(jack)
meas tran jackmin min v(jack)
meas tran unmute when v(gate)=2.0 fall=1
.endc
.end
""",
}
for n, net in nets.items():
    f = H/f"{n}.cir"; f.write_text(f"* {n}\n"+net)
    out = subprocess.run(["ngspice","-b",str(f)],capture_output=True,text=True).stdout
    print("===", n)
    for l in out.splitlines():
        if re.match(r"\s*(g20|g20k|f3db|jack|unmute)", l): print("  "+l.strip())
