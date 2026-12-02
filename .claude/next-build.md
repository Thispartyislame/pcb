# Next /build: pedal sound quality and loading

Status: **built 2026-12-02** (see "Outcome" at the end and CLAUDE.md "Sound-quality round (12)").

## What the user asked for (their words, lightly tidied)

1. **Loading in the pedal view.** Hearing the guitar loop (bypassed) while the circuit loads is
   really annoying. Streamline loading the circuit.
2. **Pre-calculate?** Would it be possible to pre-calculate the simulator results so each turn of a
   knob loads a pre-made result and saves loading time? If not, the simulation should at least
   finish loading before the sample plays (no bypassed loop first).
3. **Octave up** still distorts even with both knobs all the way down.
4. **Four-stage phaser** seems to be clipping pretty hard.
5. **Distortions** still sound a little on the fake side.
6. **Two-transistor fuzz** doesn't sound great.
7. **A full review of every pedal and its settings, and of the simulator.**
8. **"Where is it clipping?" view.** When Run finishes, mark each op-amp and transistor green /
   amber / red by how close it gets to its limits during the test note (op-amp output vs its
   rail limits from the model's dhi/dlo, transistor near saturation or cut-off, diodes conducting),
   and say which part clips first. The voltages are already computed by the .tran run. Use it on
   the phaser (item 4).
9. **Load your own speaker-cabinet IR.** Let the user load a `.wav` impulse response (like loading
   a `.nam` amp model) and use it instead of the designed cabinet in Hear it, the pedal view,
   Compare and live play; remember the choice. Real cabinet IRs are the most likely single fix
   for "sounds fake" (item 5). Resample IRs that aren't 48 kHz; keep the built-in cab as default.
10. **Instant knob feedback on the graphs.** While audio renders (seconds), redraw the frequency
    response for a knob change at once (AC runs take a fraction of a second), and offer an overlay
    of each knob at 0 / 50 / 100% so the user sees what it does before hearing it.

**Priority: prefer fixes that help user-designed circuits** (items 1, 2, 5, 8, 9, 10, and any
simulator finding from 3, 4, 6, 7). Starter-only polish comes last; pre-rendered audio for fixed
starter settings is optional, since a user's own design changes with every edit and can't have it.

(More to come from the user.)

## What is already known (from the previous session)

- **Render cost** is ngspice itself, about 100 µs per sample per time step; JS is under 1 ms per
  50 ms chunk. Loosening tolerance only saves 10-20%. A 4 s clip takes about 5-25 s at 24 kHz
  depending on the pedal (the chorus about a minute at 48 kHz, since delay parts need 2 passes).
  The pedal view already renders 24 kHz first, then 48 kHz, and caches every setting it has heard.
- **Things already ruled out for "sounds fake"** (on the dual-peak): no aliasing (identical at
  48/96/192 kHz), no chunk seams (chunked matches one uninterrupted transient within about 1%),
  output is a clean near-square wave. The built-in guitar was made more natural, and two
  high-gain starters had a real motorboating fault (unbuffered VREF), now fixed; see "Circuit
  design rules" in CLAUDE.md. Remaining suspects for "fake": the clean amp + designed cabinet IR
  after the pedal, perfectly symmetric and matched diode models (no component tolerance, so only
  odd harmonics), op-amp model behaviour when clipping, and the starter circuits' own values.
- **Octave up:** a full-wave rectifier is nonlinear by nature, so some "distortion" is the effect
  itself. But with Gain and Level at minimum the signal should be quiet and fairly clean; check
  the gain floor (Gain pot plus 4k7 gives a gain of at least about 2), whether the germanium diodes
  are biased so small signals stay clean, and whether a clean/octave blend knob is needed.
- **Phaser:** check every op-amp output's swing against its rails (the TL072 model clips about
  1.5 V from each rail), the JFET gate drive (the LFO swing on the gates) and the gate-to-drain
  feedthrough, and the dry/wet mix gain.
- **Stability:** every starter passes `tests/stability.js` (steady note in, steady sound out).

## Ideas for item 2 (to evaluate, not decided)

- **Pre-rendered settings shipped with the app:** a grid of knob positions per starter, rendered
  ahead of time and stored as compressed audio (decodeAudioData works from `file://`). A full grid
  grows fast (5 positions on 4 knobs is 625 renders per clip), so options are a coarse grid,
  one knob at a time with the others at default, or only the pedal view's default clip. Cost: repo
  size and the files going stale whenever a starter changes (they would need a regeneration
  script and a test that checks they match the current circuit).
- **Instant preview from a fast model:** live play already fits a fast stand-in model of the
  circuit (`js/live.js`, 93-99% match on most starters, weaker on fuzz and high gain). Fitting
  per knob position, or a model with the knob as a parameter, could give instant knob response,
  with the exact render replacing it when ready.
- **Background pre-rendering:** after the first render, quietly render neighbouring knob
  positions while the user listens, so the next turn is often already cached.
- **Simplest fallback the user accepts:** no bypassed loop. Show progress, then start playing the
  pedal sound when it is ready (quick 24 kHz version first is fine), and keep the old sound
  playing during later knob changes only if the user prefers that.
- Also worth measuring: a shorter clip or loop for the pedal view, and whether 'fast' quality is
  good enough to skip the 48 kHz pass for previews.

## Done means

- The user's items above are addressed, or each one not done is explained.
- Every starter reviewed at minimum, default and maximum knob settings (sound measured, not
  guessed: levels, clipping at every op-amp and transistor, spectra), with fixes to circuits or
  models where they are wrong, and the design rules in CLAUDE.md updated with what was learned.
- `node tests/run-all.js` passes, with new tests for anything that broke unnoticed (for example a
  check that pedals at minimum settings stay clean where they should).
- Changes committed on the working branch; merged to main only when the user says so.

## Outcome (2026-12-02)

1. DONE: no bypassed loop while loading; silent wait with a progress bar and time estimate, then the
   pedal plays; previous pedal sound kept during knob renders; shorter seamless loops.
2. DONE (partly): background pre-render of neighbouring knob settings + 5% knob-step cache, so a
   one-notch turn is often instant. Shipped pre-rendered audio: not done (optional; user designs
   can't use it). Instant preview from the live model: measured and rejected (slower than a render).
3. DONE: octave Level pot was wired backwards ("both down" was really full level); new Blend knob;
   all-down is silent, Blend down is clean.
4. DONE: phaser JFETs linearised (worst THD 4.3% -> 0.8%), LFO thump 60 -> 5 mV, Speed knob fixed.
5. DONE (partly): diode tolerance (even harmonics), guitar pickup impedance on the input, uneven
   clipping in the op-amp distortion, metal fizz filtered, designed cab less dark, own cab IRs.
   Listening still needed.
6. CHECKED: the two-transistor fuzz measures as a working classic fuzz; it sounds different now
   because of the pickup impedance on the input. Circuit unchanged. Listening still needed.
7. DONE: every starter measured at min/default/max; six backwards knobs + metal Tone fixed; new test.
8. DONE: "Show where it clips" marks after Run.
9. DONE: load your own cabinet IR (.wav) in Hear it, pedal view, Compare, live play.
10. DONE: instant response redraw on knob moves + 0/50/100% knob overlay (also in the pedal view).
