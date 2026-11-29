# Wamplame — handoff notes

Personal, free, single-user pedal circuit designer/simulator. Inspired by a commercial app's
feature set, but all code, names, art and circuits here are original. Never copy another product's
code, branding or assets. No accounts, trials, tokens, limits or paid features — ever.

Stack: plain classic scripts (no modules, no bundler) so `index.html` works from `file://`.
Global namespace `W`. ngspice via `vendor/eecircuit-engine.umd.js` (patched, see README).

## Roadmap
1. DONE: editor, parts, Run, plain-English warnings, DC voltages on the drawing.
2. DONE: frequency response (.ac, small-signal) and test-note waveform (.tran) with snapshots,
   live knobs re-run everything, 17 circuit calculators (Tools menu, `C`), results can be applied
   to the selected part.
3. DONE: audio. `js/audio.js` renders a clip through the circuit with ngspice in 50 ms chunks
   (1 ms overlap, state carried with `.ic` + `uic`; a single long PWL is O(n^2) in ngspice), at
   24 kHz (fast) or 48 kHz (best). Clips are synthesized (plucked-string), or the user's file.
   Amps: direct, three original built-in amps (Web Audio), or a .nam WaveNet model (`js/nam.js`,
   checked against a numpy port of the reference PyTorch code to ~1e-7). 1 V peak = 0 dBFS at
   the amp input unless the model states input_level_dbu.
4. Starter circuits (incl. a TS-style drive), circuit blocks, My Blocks (save selection as block).
   **FV-1 block** (user request): FV-1 DSP chip part plus a drag-and-drop support block
   (3.3 V regulator, crystal, EEPROM, input/output filtering, 3 pot inputs). The FV-1 itself is
   digital: not SPICE-simulatable; treat as a black box (pass-through, later emulate simple
   programs in JS). Get the pinout from the official datasheet before drawing it — do not guess.
5. Exports: schematic PDF, parts list with supplier search links, netlist, KiCad, LTspice
   import/export, circuit file.
6. Stripboard / breadboard layout with printable build sheet.
(Schematic-from-picture dropped: it needs a paid AI service.)
