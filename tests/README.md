# Tests

Browser tests for Wamplame. The app itself needs nothing installed; only these tests do.

## Run them

```bash
cd tests
npm install
npx playwright install chromium
cd ..
node tests/run-all.js
```

`node tests/run-all.js data ui` runs only some. Each prints details; `run-all` prints PASS/FAIL per
file and exits with an error if anything failed. Screenshots and `data.json` go to `tests/out/`.
A full run takes 10 to 20 minutes (audio rendering is slow).

| File | What it checks |
|---|---|
| `data.js` | Every starter simulates with no warnings; every block's drawing makes the connections it declares; stripboard and breadboard layouts pass `W.verifyLayout` (and it catches faults); KiCad boards from the starters re-import; tutorials cover every part and wire; calculators never give NaN. Set `KICAD_SCH_DIR` to a folder of KiCad projects to also import real schematics. |
| `roundtrip.js` | SPICE export then import, and Wamplame's own KiCad netlist made into a board then imported, give identical voltages at every part pin for every starter, renamed parts ("Clip D1"), and the FV-1 block; diode/LED model names come back exactly; a plain netlist's input imports as an ideal source. |
| `stability.js` | Every starter gives a steady sound for a steady note over 3 s (no drift, no slow oscillation, bias nets hold still). Catches high-gain designs with an unbuffered VREF. |
| `starters-clean.js` | Every starter's knobs measured: boosters, modulation pedals, the octave with Blend down and the op-amp distortion with Gain at 0 stay clean (THD limits, no op-amp/transistor clipping); the phaser stays clean across its whole sweep with a hot 0.4 V input; Level knobs are silent at 0 and louder turned up; Rate/Speed knobs speed the LFO up, Depth widens it; Tone/Treble knobs brighten when turned up; and every knob changes the sound, the response, an LFO or a DC voltage (no dead or backwards knobs). |
| `ui.js` | Menus, files, exports, layouts, calculators, Compare, and two tutorials built by hand with the mouse. |
| `knobs.js` | A knob change redraws the frequency response from a quick .ac before the slow runs (at most one in flight while dragging, the graph ends on the final position); "What does this knob do?" overlay (3 .ac runs, cached while that knob moves, follows the knob in use, snapshots unaffected). Screenshots to `tests/out/` (and `SHOTS=<dir>`). |
| `pedal.js` | Home screen, gallery, pedal view (play, footswitch, knobs), Hear it, guitar panel. |
| `pedal-cache.js` | The pedal view re-renders after a part changes instead of replaying old audio. |
| `start-state.js` | Renders start from the circuit's resting state: the first chunk uses `uic` with every node and coil current from the .op; a germanium-rectifier-at-VREF fixture (`fixtures/`) starts at its bias; no start thump on high gain; chorus and phaser LFOs still start by themselves. |
| `pedal-playback.js` | The pedal view never plays the bypassed guitar before the first render (footswitch on), reports loading progress/ETA, keeps the previous setting playing during a knob change, plays dry with the footswitch off, uses pre-rendered neighbouring knob settings at once; your own cabinet IR (.wav): bad files refused, 44.1 kHz stereo and 48 kHz float files loaded, in the cache key, remembered, and back to the built-in cabinet. |
| `pedal-engine.js` | Pedal-view playback engine: the loop wraps without a jump (wet and dry); the latest knob swap wins (a slower cache hit can't replace a quicker later one); turning back to a cached setting cancels the other render; Level changes what you hear (one playback gain per circuit); an amp change keeps the render in progress; background pre-rendering has no long freezes and pauses when you reach for a knob; the cache byte count stays right. |
| `audio.js` | Clips, rendering through starters, amps, and the live guitar model against its worklet. |

## Building and reviewing with agents

`.claude/agents/` also holds four builders (`dev-sim`, `dev-audio`, `dev-io`, `dev-ui`), each the owner of
one part of the code. `/build <what you want>` makes the main session an orchestrator that splits
the work between them, runs these tests, runs the matching reviewers for bigger changes, and commits.

### Reviews

`.claude/agents/` holds four reviewers (`review-sim`, `review-audio`, `review-io`, `review-ui`), each
covering one area. In Claude Code, type `/review` to run all four at once; the main session then
checks their findings, fixes them, re-runs these tests and commits. `/review audio ui` runs only
those areas. The reviewers only report; they never edit the code.
