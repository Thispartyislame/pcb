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
| `roundtrip.js` | SPICE export then import, and Wamplame's own KiCad netlist made into a board then imported, give identical voltages at every part pin for every starter. |
| `stability.js` | Every starter gives a steady sound for a steady note over 3 s (no drift, no slow oscillation, bias nets hold still). Catches high-gain designs with an unbuffered VREF. |
| `ui.js` | Menus, files, exports, layouts, calculators, Compare, and two tutorials built by hand with the mouse. |
| `pedal.js` | Home screen, gallery, pedal view (play, footswitch, knobs), Hear it, guitar panel. |
| `pedal-cache.js` | The pedal view re-renders after a part changes instead of replaying old audio. |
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
