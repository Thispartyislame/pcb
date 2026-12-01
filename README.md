# Wamplame

A personal guitar-pedal circuit designer and simulator. Draw a circuit, press **Run**, and see the
voltage at every point, with plain-English warnings that light up the part causing a problem.
No accounts, no limits, no paid features.

## Use it

Wamplame opens on a home screen: **Play a pedal** (pick one, press Play, and turn its knobs while
it plays: each new setting is simulated in the background and fades in after a few seconds),
**Learn to build one** (hands-on lessons where you place each part yourself), or **Design your
own** (the full workbench). Hover anything for a tip.

**Your own guitar:** connect it through an audio interface with **🎸 Plug in your own guitar**
(in Hear it, or on the home screen): choose the interface, **Connect**, then **Play through the
pedal**. The input follows whichever interface input your guitar is on and the level sets itself
as you play. Live play uses a fast stand-in model of the circuit (how closely it matches the
exact simulation is shown; it can't reproduce delay or chorus). **More options** has the input
choice, a level reset, and **Record a take**, which becomes the guitar in Hear it for the exact
sound. Use headphones, and turn off your interface's direct monitoring.


Double-click `index.html`. It opens in your browser and works offline; nothing to install.
Your circuit is saved in the browser automatically; use **File → Save file** to keep a copy.

- Pick a part on the left, click the grid to place it. `R` rotates, `H`/`V` flip.
- Drag from the end of a pin to draw a wire (or press `W`).
- Values: `4k7` = 4.7 kΩ, `100n` = 100 nF, `2M2` = 2.2 MΩ, `M` = mega, `m` = milli.
- Press **Run** (or `Ctrl Enter`). With **Live** ticked it re-runs after every change.
- The graphs under the drawing show the **frequency response** and the **waveform** of a test
  note at the output (set the note and level on the Guitar input). **Snapshot** keeps a curve to
  compare against; click a graph to enlarge it. Knob changes update everything live.
- **Hear it** (bottom of the right panel): pick a guitar clip or your own recording, an amp
  (none, three built-in amps, or your own `.nam` amp model), press **Render**, then play, compare
  with the pedal bypassed, loop, or download a WAV. Rendering takes roughly 2–4 seconds per second
  of audio; "Best" quality is slower.
- **Export** menu: schematic PDF (print, then "Save as PDF"), parts list with Tayda / Mouser /
  DigiKey search links and CSV, KiCad netlist (PCB Editor → File → Import → Netlist), and a SPICE
  netlist that LTspice and ngspice open directly. **File → Open LTspice / SPICE netlist** brings a
  netlist back in (in LTspice: View → SPICE Netlist, then save it).
- **Export → Stripboard / Breadboard layout**: an automatic, checked layout with a printable
  build sheet (track cuts, wire links or jumpers, where every part goes, off-board wiring).
- **File → Open KiCad schematic or board**: brings in a `.kicad_sch` (keeping KiCad's layout
  when it can be reproduced exactly) or a `.kicad_pcb` (connections from the board's nets).
- **File → Trace over a schematic picture**: put a photo or screenshot of a schematic behind the
  drawing (fade, size, move) and draw over it.
- **Compare** (header button): run 2–4 circuits through the same guitar and amp, switch between
  them while playing (keys 1–4), with loudness matching, live and average spectrum,
  spectrogram, harmonics of a test note, and frequency response.
- **Tools → Circuit calculators** (`C`): dividers, filters, op-amp gain, transistor and JFET bias,
  LED resistor and more. Results can be applied to the selected part.
- **Starter circuits** (top of the left panel): transistor booster, treble booster, JFET booster,
  two-transistor fuzz, TS-style overdrive, op-amp hard-clipping distortion, a high-gain metal
  distortion, a dual-peak "chainsaw" heavy distortion, a BBD chorus, a PT2399-type echo, a
  four-stage JFET phaser and an octave-up. They are original drawings of classic,
  widely published circuit ideas with generic names; the two metal ones follow the well-known
  recipes of famous pedals with original values, not factory schematics.
- **Parts for every kind of pedal**: resistors, capacitors, pots, inductors, transformers; diodes,
  LEDs, Zeners, silicon and germanium transistors, JFETs, MOSFETs, tubes (12AX7/12AT7/12AU7);
  op-amps, an OTA (CA3080), an LED/LDR optocoupler, regulators, the FV-1, and two delay parts: a
  bucket-brigade delay with its clock (chorus, flanger, analog delay) and a PT2399-type echo
  chip. The delay parts' pins are named by job (IN, OUT, CV/TIME, power) rather than chip pin
  numbers, which haven't been checked against a datasheet yet: wire them for real from the
  chip's datasheet. Their delay is heard in Hear it; the graphs treat them as a straight wire.
- **Circuit blocks** (left panel): finished stages such as buffers, gain stages, clipping and tone
  controls, plus an LFO, a JFET phase-shift stage, an opto tremolo, an envelope follower and an
  octave-up rectifier. Click one then click the drawing, or drag it in. Select part of your own drawing and
  use **Edit → Save selection as a block** to keep it under **My blocks**, which you can export
  and import.
- Press `?` for all keyboard shortcuts.

## Tests and reviews

`node tests/run-all.js` runs the browser test suite (see `tests/README.md` for the one-time setup).
In Claude Code, `/build <what you want>` hands the work to four specialist builder agents
(simulation and parts, sound, files and layouts, interface) coordinated by the main session, and
`/review` runs four matching reviewer agents in parallel; either way the main session runs the tests
and commits. See `tests/README.md`.

## How it works

Plain HTML/CSS/JS, no build step. The simulator is ngspice compiled to WebAssembly
(`vendor/eecircuit-engine.umd.js`, from the MIT-licensed EEcircuit-engine package, which bundles
the BSD-licensed ngspice).

| File | What it does |
|---|---|
| `js/units.js` | Parse/format values (`4k7`, `2M2`) |
| `js/parts.js` | Part library: pins, symbols, properties, SPICE models and netlist output |
| `js/circuit.js` | Connectivity, netlist building, pre-run and post-run plain-English checks |
| `js/sim.js` | Runs the ngspice engine |
| `js/examples.js` | Starter circuits |
| `js/chips.js` | FV-1, EEPROM, regulator, crystal, on/off switch |
| `js/fxparts.js` | OTA, optocoupler, transformer, tube, BBD and echo-chip delay parts |
| `js/exports.js` | Parts list, KiCad/SPICE export, printing, SPICE/LTspice import |
| `js/layout.js` | Stripboard and breadboard layouts, build sheets, layout checker |
| `js/kicad.js` | KiCad schematic and board import |
| `js/compare.js` | Compare view: A/B listening, spectrum, spectrogram, harmonics |
| `js/dsp.js` | FFT, filter design, speaker cabinet and room responses |
| `js/live.js` | Guitar interface input, recording, live play model |
| `js/home.js` | Home screen, pedal gallery, pedal view |
| `js/help.js` | Tooltips, guides, tour, tutorials |
| `js/blocks.js` | Circuit blocks (with their intended connections for checking) |
| `js/plots.js` | Frequency-response and waveform graphs |
| `js/calculators.js` | Circuit calculators |
| `js/audio.js` | Guitar clips, rendering audio through the circuit, amps, playback, WAV |
| `js/nam.js` | Neural Amp Modeler (.nam) WaveNet player |
| `js/app.js` | Editor, panels, menus, keyboard |

Device models are approximate (pedal-level accuracy). The op-amp is a behavioural model with
gain-bandwidth and output swing per part number.

### Vendor patch

`vendor/eecircuit-engine.umd.js` is version 1.9.0 with one change so it loads from a local file:
in `function se()`, `new URL(\`data:application/wasm;base64,...\`,\`\`+{}.url)` had its second
argument removed (an invalid base URL threw under `file://`). Reapply if the file is updated.
