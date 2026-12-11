# FXCore Test Pedal: handoff for Claude Code

A sandbox pedal for trying FXCore patches through an amp: FXCore DSP soldered down, every
control broken out, patches loaded over USB-C (MCP2221A to the FXCore's I2C) without the dev board.
Mono in, stereo out, PCM3060 codec, Hammond 1590DD, JLCPCB assembly for the SMD parts.

The full design spec, review findings, simulation results and sourcing live in the
"FXCore Test Pedal — Board Spec" doc in Claude (https://claude.ai/artifact/XNiv9YaY7j2UCjAvxLYmCW).

## Status

| Step | State |
| --- | --- |
| 1. Schematic | Done. 119 nets; KiCad's netlist matches the intended connections exactly (`generator/check.py`). |
| 2. Parts | Done. LCSC numbers on every IC/connector, custom footprints for toggles, pots, jack pads. BOMs in `docs/`. |
| 3. Layout | **Routed (Dec 10).** 4-layer, GND plane on In1. KiCad 7 DRC: 0 errors, 0 warnings, 0 unconnected (`docs/DRC_report.rpt`); every pad's net matches the schematic netlist (483 pads). |
| 4. Checks | To do on your PC: DRC once in KiCad 10 (newer checks), 3D view against the enclosure. |
| 5. Export | Done: `docs/FXCore_Test_Pedal_JLC_gerbers.zip` (Gerbers + separate PTH/NPTH drill), `docs/fxcore_test_pedal_JLC_BOM.csv`, `docs/fxcore_test_pedal_JLC_CPL.csv`. FXCore is placed by JLC as a consigned part. |

## How the board was routed (Dec 10)

Freerouting alone left the FXCore and codec power pins and ~20 signals open: it routes power at
0.5 mm, which can't reach 0.5/0.65 mm pitch pins, and it doesn't drop vias to the GND plane. The
pipeline that got to zero, all in `generator/`:

1. `prepare_route.py`: clears routing, fans out every power/GND pin of U1, U2 and J3 with a short
   stub and via (on the side away from neighbouring power pins), stitches every other SMD GND pad
   to In1 with a via. Added copper is locked.
2. `route.py` -> Freerouting (`-mp 100`, ~12 min) -> `import_ses.py ... --keep` (Freerouting leaves
   the locked copper out of its session, so add to it rather than replace).
3. `finish_route.py`: grid A* maze router (0.05 mm grid, F/In2/B, 0.21 mm clearance) joins whatever
   Freerouting left open, ripping up and re-routing other nets where needed.
4. `clean_dangling.py` (deletes only what KiCad's DRC calls dangling), `finish_board.py` (silk:
   SMD refs to F.Fab except solder jumpers; other refs moved to clear spots; pot/toggle body circles
   on F.Fab), unlock everything, fill zones, `drc.py`.

Rule changes, and why:
- `fxcore_test_pedal.kicad_dru`: J3 hole clearance 0.15 mm. GCT's own USB4105 footprint puts its
  plastic locating holes 0.19 mm from the shell pads; that's how the part is made.
- `lib_footprint_issues`/`lib_footprint_mismatch` set to ignore: they compare the board with whatever
  library version is installed on the PC running DRC, not with the board itself.
- A +3V3 plane on In2 inside the FXCore was tried and dropped (Freerouting routes other nets through
  a plane on a signal layer and splits it).

Worth a look in KiCad before ordering (not DRC errors, just quality):
- The maze-routed tracks are staircased in places (many short segments). Electrically fine.
- MCLK/BCK/LRCK and the analog nets were not hand-tuned; route lengths are short but check that the
  analog nets don't run alongside MCLK for long.

## Review round (Dec 9): fixed

Two independent reviews (pin-by-pin netlist; board + manufacturing) plus re-run checks. Fixed:
- Pots were wired backwards (full clockwise read 0): pin 3 is now +3V3, pin 1 GND.
- Output mutes: a single 2N7002's body diode clipped the negative half at -0.59 V (simulated with a
  real MOSFET model). Now a back-to-back 2N7002 pair per output: full +-1.5 V swing, power-up thump < 1 mV.
- Output bias resistors use VREF buffered by the spare op-amp (U3D) instead of the bare divider.
- 47k pull-ups on SW0-SW4, TAP, ENABLE, PLL range and I2C address pins, so open = high whatever the
  FXCore's internal pull-ups are.
- MCP2221A RST divider 47k/100k (~3.4 V from VBUS); USB activity LED now sinks into GP1.
- 10 V zener across the reverse-protection P-FET gate-source.
- Input stage (U3, input RC) moved next to the input jack; the long runs are now low-impedance.
- Board: jack-wall corners notched 10 x 10 mm for the lid-screw bosses; jack-wall edge 5 mm in;
  In1.Cu is a power-plane layer, so the autorouter leaves it to GND.
- USB-C wall slot 13 x 7 mm so a cable overmold passes through and the plug seats in the
  board-edge receptacle.
- Rotary moved to y = 50 (clears the input jack/plug); toggles to y = 80 and the SW4 footswitch to
  x = 100 (>= 25 mm from every footswitch).
- Capacitor values carry voltage/dielectric; DNP parts are excluded from BOM and position files;
  smaller reference text.
Verified against TI's datasheet: all 28 PCM3060 pins, parallel-mode strapping, RST has an internal pull-down.

## Then (steps 4-5)

- Run ERC in the schematic and DRC on the board in KiCad 8 or newer (`kicad-cli sch erc`, `kicad-cli pcb drc`).
- 3D view: pots, toggles and LEDs must line up with `docs/FXCore Test Pedal 1590DD Drill Template.pdf`.
- Export Gerbers + drill and the CPL (position file) for JLC; the JLC BOM is `docs/fxcore_test_pedal_JLC_BOM.csv`.
  - CPL: `kicad-cli pcb export pos --side front --smd-only --format csv --units mm` (do NOT use
    `--exclude-fp-th`: it drops J3, which has through-hole shell legs). Rename the columns to
    Designator, Mid X, Mid Y, Layer, Rotation.
  - Check every rotation in JLC's placement preview, especially U1-U4, the SOT parts, polarised caps, D4, Y1, J3.
  - Drill: separate plated and non-plated files. Gerbers: only the copper, mask, silk, paste and Edge.Cuts layers.
- Panel wiring: solder wires straight into J7 (3PDT), SW8 (rotary), SW6/SW7 and the jack pads. Don't
  fit pin headers there: a header plus plug is taller than the gap under the lid.
- Fit the jacks after the board is in (they sit under its jack-wall edge).
- The FXCore (U1) must be placed by JLC (no hand-soldering of the 0.5 mm TQFP). It is not in JLC's
  library and was not found at Mouser or DigiKey (so Global Sourcing can't buy it), so it goes in as a **consigned part** (see "Getting the FXCore placed").

## Getting the FXCore placed

JLC only places parts it has in its warehouse. For a part it can't buy, you consign it:
1. Buy the FXCore from Experimental Noize (US/Canada; Profusion can't sell there) or an EU reseller.
   Order the board count plus 2 spares for JLC's attrition. Keep the invoice.
2. JLCPCB > Parts Manager > Consigned Parts: add "FXCore" (TQFP-64), enter the quantity and the
   price you actually paid, upload the invoice, and ship the chips to the address JLC gives
   (overseas shipments go to its Hong Kong warehouse). Use the tracking number in the form.
3. Wait until the chips show as received in "My Parts Lib". Only then place the PCBA order.
4. In the BOM step, match line "FXCore (consigned part)" / U1 to your consigned part by hand.
   The JLC BOM (`docs/fxcore_test_pedal_JLC_BOM.csv`) already lists it with no LCSC number.
5. Ship the chips in their original sealed packaging.

Fallback: PCBWay "Combo" assembly (you supply some parts, they source the rest) also works, if
JLC rejects the consignment.

## Open items before ordering

- Measure a real Alpha RV16AF-41 pot: footprint assumes its pin row 7.5 mm from the shaft, 5.0 mm pitch.
  Its body height also sets the board depth (12 mm assumed), which sets the USB-C slot height on the template.
- FXCore I2S vs left-justified (codec FMT jumper covers both), nCODEC reset polarity, I2CA bit order (jumpers cover both).
- Configure MCP2221A GP0 as GPIO output, default low, before fitting R7 (0R).
- 1590DD inside: confirm the lid-screw bosses clear the 10 x 10 mm corner notches and the jack-wall
  edge clears the wall at the board's depth (Hammond drawing not checked).
- Check the Lorlin rotary body depth and the Taiway/Alpha heights against the 12 mm board depth.
- Re-check the FXCore custom symbol's 64 pins against the datasheet pin table (the lookup needed approval).
- JLC BOM: most passives have no LCSC number yet; let JLC's BOM tool match them and check each match.
- LCSC stock for OPA1679, MCP2221A, USB4105 at order time (fallbacks: TL074CDR, MCP2221-I/SL C184842).

## How the files are made

Everything is generated; edit the generator, not the outputs.

```
cd hardware/fxcore-test-pedal
python3 generator/gen.py fxcore_test_pedal              # schematic, symbols, intent file
kicad-cli sch export netlist -o fxcore_test_pedal.net fxcore_test_pedal.kicad_sch
python3 generator/check.py fxcore_test_pedal            # connectivity, drivers, footprints, pin-to-pad
python3 generator/footprints.py fxcore_pedal.pretty     # custom footprints
python3 generator/bom.py fxcore_test_pedal              # JLC + full BOM
python3 generator/board.py fxcore_test_pedal            # board outline, cutout, placement, GND plane
python3 generator/drill_template.py "docs/FXCore Test Pedal 1590DD Drill Template.pdf"
```

`generator/mechanical.py` is the single source for panel positions, board outline and depths:
the drill template and the board both read it. Regenerating the board discards routing, so once
routing starts, make placement changes in KiCad by hand (or re-route afterwards).
`generator/sim/` holds the ngspice checks of the input and output stages (`python3 run_sims.py`).
Needs KiCad 7+ with its Python module (`pcbnew`) and symbol/footprint libraries.
