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
4. DONE: 4 starter circuits (`js/examples.js`, `W.STARTERS`), 20 circuit blocks
   (`js/blocks.js`; each lists its intended nets and `W.fragmentNets` checks the drawing),
   My Blocks (save selection; localStorage `wamplame.myblocks`; export/import), click-or-drag
   placement from the palette for parts and blocks.
   FV-1: `js/chips.js` (FV-1, 24LC32A, 3-pin regulator, crystal, SPST). Pinout and support
   values from the user-supplied datasheet SPN1001-DS-170829 (its pin table lists POT0 as "10";
   it is pin 20 per the package drawing). Simulated as a black box: datasheet loads/bias, dry
   pass-through, ROM program shown from S0-S2/T0. Block "FV-1 effects chip (complete)".
   Net tags named GND (or 0) join ground. Chip pins can be `optional` (no open-pin warning).
5. DONE: `js/exports.js`. `W.packages` maps drawn parts to physical parts (KiCad footprints,
   TO-92 lead order table `W.TO92`, op-amps packed two per DIP-8). Parts list grouped with
   Tayda/Mouser/DigiKey search links + CSV. KiCad netlist (S-expr version E) for PCB Editor's
   Import Netlist. SPICE export (LTspice/ngspice) with `* wamplame:part {json}` marker comments so
   pots/switches/chips round-trip; SPICE/LTspice netlist import (tags per pin, packed layout).
   Print view (`#print`, body.printing) for schematic PDF via the browser's print dialog.
   Round trip verified: all starters and the FV-1 block re-import with identical results.
6. Stripboard / breadboard layout with printable build sheet.
(Schematic-from-picture dropped: it needs a paid AI service.)
