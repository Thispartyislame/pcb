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
6. DONE: `js/layout.js`. Stripboard: one strip per net; two-lead parts stand across strips
   (interval-packed into shared columns); TO-92/DIP parts on their own cut segments with wire
   links; off-board pads. Breadboard: 5-hole column per net (jumpers when full), rails reachable
   at any column, ICs straddle the gap. `W.verifyLayout` rebuilds connectivity from the board
   and must report no problems (it catches missing links/cuts/jumpers and moved leads); the UI
   shows the check. FV-1 needs a SOIC-28 to DIP-28 adapter on boards.

7. DONE: KiCad import (`js/kicad.js`). `.kicad_sch` (KiCad 6+): S-expression parser; pins from
   embedded lib_symbols (units, extends); ONE transform convention per file chosen by how many
   pins land on wires/labels/pins (8 candidates: rotation sense, mirror order, mirror axis);
   connectivity from wires, junction rule, labels, power symbols. Parts mapped by lib id/pin
   names. Drawing keeps KiCad positions/wires when `matches()` confirms identical connectivity,
   else `W.itemsToDoc` labelled layout. `.kicad_pcb`: nets from pads, footprints mapped by
   reference prefix/value (TO-92 order from `W.TO92`, dual op-amps split A/B).
   Trace a picture: `doc.trace` (downscaled JPEG data URL) drawn under the grid (File menu).
8. DONE: Compare (`js/compare.js`, header button). 2-4 slots (this drawing, starter, circuit
   file, KiCad), per-slot knobs, shared clip/amp; synced playback with instant switching and
   loudness matching; live spectrum (AnalyserNode), Welch average spectrum, spectrogram,
   harmonics of a pure test note (THD), .ac response overlay.
9. DONE: help (`js/help.js`): tooltips on every control (TIPS/CMD_TIPS/PART_TIPS, applied via a
   MutationObserver), Help menu (quick start, reference, tour, shortcuts), guided tour, and 8 build-along tutorials over the starters
   (steps list part names; wires come from pruning dangling wires; `W.tutorialStepDoc`).
   Starters now 8 incl. op-amp hard-clip distortion, treble booster, high-gain metal distortion
   (Metal-Zone-style recipe, original values) and dual-peak heavy distortion (HM-2-style recipe:
   resonant L-C peaks at ~120 Hz / ~1.2 kHz, Q ~1.6). Brand names are not used in the app.
10. DONE (refinement round): `js/dsp.js` (FFT, minimum-phase FIR from a magnitude curve,
   designed cabinet IR, room IR, biquads). Better synthetic guitar (pick-shaped excitation, pickup
   resonance), cab convolution for every amp, room option, defaults clean amp + 48 kHz, fair
   loudness. `js/live.js`: audio-interface input (device/channel, meter, level calibration,
   record a take), live play through a model fitted to the exact simulator: searches 1-3 stage
   chains (stages fitted against the simulated waveform at internal nodes via
   `renderCircuit(..., {allNodes:true})`) and physical pre-filter/clipper/post-filter models,
   scored by per-frame 1/3-octave band match (not waveform error), plus a tone-correction FIR.
   Runs in an AudioWorklet loaded from a data: URL (blob URLs fail on file://), ScriptProcessor
   fallback. `W.liveTestProcess` checks the worklet against the model.
   `js/home.js`: home screen (shown at start unless unticked), pedal gallery, pedal view
   (stompbox SVG, draggable knobs, footswitch A/B, cached renders). Tutorials are hands-on:
   ghost outlines + guide wires, parts snap onto outlines and get the lesson's values, steps
   complete when connectivity matches (`W.tutorialSnap/OnChange/GhostSvg/Busy`).

UI review round: header stays one row down to 1024 px (labels hide/shrink), wraps on tablets
(menus get their own row), stacks on phones; no sideways page scroll at any width. Home screen and
pedal view make the workbench `inert` while open and move focus in (to the first choice only for
keyboard users); dialogs take focus; `:focus-visible` ring everywhere. Pedal-view audio cache key
covers the whole circuit. KiCad netlist names lone pins `unconnected-(REF-PadN)` like KiCad.

11. DONE (pedal types round): `js/fxparts.js`: OTA CA3080 (pinout known), LED/LDR optocoupler
   (B-source LDR, asymmetric light lag), transformer (coupled L, K=0.99), triode (Koren model,
   12AX7/AT7/AU7; packed two per 9-pin tube), and FUNCTIONAL delay parts `bbd` (IN/OUT/CV/V+/GND,
   tau = stages/2f, f exponential in CV between fmin..fmax) and `echo` (PT2399-type; TIME pin fed
   100 uA, tau ~ 30 + 112*V(TIME) ms, darker with longer delay). Their real pinouts were NOT
   checked (datasheet sites blocked): exported as off-board modules; ask the user for datasheets
   to make them pin-accurate like the FV-1. DC/AC treat them as a wire. `W.renderCircuit` runs
   delay parts via `delaySetup`: output PWL from input history, chunk re-run until input stops
   changing (no feedback: 2 passes; tau > chunk: 1). Renders start from the .op state nudged
   +-1 mV per node so LFOs start. Starters 12 (+ Chorus, Echo delay, Four-stage phaser, Octave up;
   laid out with a generator that routes L-wires and verifies nets), blocks 25 (+ LFO, phase
   stage, opto tremolo, envelope follower, octave rectifier). JFET with Vds ~ 0 is treated as a
   voltage-controlled resistor (no amplifier warnings). KiCad netlist net names are kept distinct
   ignoring case. Live guitar: amp shapers have headroom (curve over +-8, `shaperNodes`), output
   makeup to -20 dBFS like Hear it plus limiter, auto input channel and auto level; simple panel.

Pedal view playback (`js/home.js`): Play starts the dry loop at once; the circuit renders in the
background (24 kHz quick pass, then 48 kHz) and crossfades in at the same loop position; knob
changes debounce 450 ms and re-render while the old sound plays; cache keyed by the whole circuit.
`W.renderCircuit` yields a real task (MessageChannel) after every chunk, so the page paints and
takes input during renders (longest freeze ~ one chunk, 0.1-0.25 s; before: the whole render).
Render cost is ngspice itself (~100 us per sample per step), not JS.

Four-agent review round (simulation, audio, import/export, UI), all fixed and re-tested:
bipolar supplies (distinct VRAIL_P/N names); tags match ignoring case; 1 ohm coil resistance
(inductor is a MARKED part now); floating gates/grids reported; single-use tag warns; OTA/opto
checks read branch currents (checks get `amps` as 7th arg). Start-state nudge skips coil nets
and internal nodes; renders snapshot the doc; pedal-view cache/job races fixed; live filters
resampled to the card's rate (`W.liveForRate`); NAM runs serialised. KiCad: rails exported as
+9V/-9V, own jacks (value IN/OUT) and power pads recognised, settings kept in values
(transformer H, opto speed, BBD clock range), switches/crystals/CA3080/tubes import, no ghost
op-amp halves; SPICE markers work for names with spaces/underscores; jacks are MARKED. Editor:
flips/rotations/drags keep connectivity (`netSignature` before/after; bridge wires; a wired-in
part dropped onto another net is put back), group rotate/flip, Space/Enter press focused
buttons, Esc closes menus/home/pedal view, Enter places in place mode, lessons keep and restore
the user's circuit (autosave paused), Back keeps work, step-focused zoom.

## Circuit design rules (learned the hard way)
- **Buffer VREF in high-gain designs.** Several high-gain op-amp stages sharing a plain
  10k/10k + 47u divider pull it around and the pedal oscillates slowly ("motorboating"): it sounds
  right for about a second, then turns into a sputtering, lopsided fuzz. This is real circuit
  behaviour (an uninterrupted ngspice run does it too), not a simulator artifact. Fix: an op-amp
  follower (a spare half is usually free) makes VREF from the divider's VBIAS. The high-gain metal
  and dual-peak starters do this. `tests/stability.js` feeds every starter a steady note for 3 s
  and fails on drift, slow oscillation or moving bias nets; run it for any new or changed pedal.
- **Octave-up (full-wave rectifier) circuits are for single notes.** On chords they produce harsh,
  ring-modulator-like intermodulation, as real ones do. The octave starter opens the pedal view on
  the single-note lead clip (`doc.clip`, set via the third argument of `color()` in examples.js).
- **Judge "it sounds wrong" with measurements before changing models:** a steady tone (drift,
  `tests/stability.js`), a pure tone's spectrum (only harmonics = no aliasing or oscillation; the
  same result at `renderCircuit(..., { rate: 96000 })` = no aliasing), and chunked vs one
  uninterrupted `.tran` (seams). All three were clean for the dual-peak; its buzz at extreme
  settings is a near-square wave, as designed. The built-in guitar was made more natural (tuning
  spread, pick bend, vibrato, two polarisations) because perfectly regular strings sound synthetic
  under heavy distortion. Coil currents are carried between audio chunks (`IC=` with `uic`).

## Working with agents
Specialist builders in .claude/agents own areas of the code and edit only their own files:
dev-sim (units, parts, chips, fxparts, circuit, sim), dev-audio (audio, dsp, nam, live, pedal-view
playback engine in home.js), dev-io (exports, layout, kicad, blocks, examples, tools/), dev-ui
(index.html, css, app, help, compare, calculators, plots, home-screen/pedal-view interface in
home.js). `/build <request>` makes the main session the orchestrator: plan by area, brief the
builders (parallel when independent, never two on one file), integrate, run the tests, run the
matching reviewers for bigger changes, commit. Small single-area jobs can go to one builder or be
done directly. Reviewers (review-*) only report; `/review` runs them all.
New starters are drawn with `node tools/layout-gen.js tools/starters/<spec>.js out.txt` (routes
wires around part bodies, verifies every net; specs for the four generated starters are there).

## Testing
`node tests/run-all.js` runs the browser tests in `tests/` (Playwright + Chromium; see
tests/README.md): data (starters, blocks, layouts, KiCad boards, tutorials, calculators),
roundtrip (SPICE and own-KiCad-netlist board, per pin), stability (steady note, no drift), ui,
pedal, pedal-cache, audio. All must
pass before committing. Multi-agent review: `/review` (.claude/commands/review.md) runs the four
reviewers in .claude/agents/ in parallel (they only report), then the main session fixes, re-runs
the tests and commits. What the tests and earlier rounds established: every block's `nets` match
`W.fragmentNets`; starters simulate with no warnings; SPICE export -> import round trip gives
identical DC and AC results; `W.verifyLayout` passes for every starter and the FV-1 block.
KiCad: real KiCad-saved test schematics (kicad-sch-api reference projects) import correctly;
synthetic schematics with every rotation/mirror under all 8 conventions (40 cases) give the
intended netlist; .kicad_pcb generated from the starters imports with identical AC results.
Tutorials: every step list covers each starter part exactly once and the final step reproduces
all wires. Compare SPICE/KiCad round trips per part pin, not by net name, and build test boards from the
app's own KiCad netlist (not hand-renamed nets) (auto names n1.. can
refer to different nets after re-import). Delay pedals: steady 1 kHz tone through the chorus
swings ~8 dB; a burst through the echo repeats every ~180 ms at about 0.36x. UI tests must set localStorage `wamplame.homeAtStart` = '0' (addInitScript) or the home screen
blocks clicks. Live-model match (sound-based): boosters/overdrive/distortion 93-99%, fuzz ~84%,
dual-peak ~67%, high-gain metal ~45%.
(Schematic-from-picture dropped: it needs a paid AI service.)
