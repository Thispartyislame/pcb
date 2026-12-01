---
description: Run the four Wamplame reviewers in parallel (simulation, audio, in/out, UI), then fix what they find, re-test and commit
argument-hint: "[optional: areas or a focus, e.g. 'audio ui' or 'the new phaser']"
---

Run a full independent review of Wamplame, then fix what it finds.

Focus from the user (may be empty): $ARGUMENTS

1. Run `node tests/run-all.js` first (in the background if you like) so you know the starting state.
2. Start the reviewer subagents **in parallel, in the background, in one message**: `review-sim`, `review-audio`, `review-io`, `review-ui`. If the focus names only some areas, start only those. Pass the focus to each one in its prompt. They report and never edit.
3. While they work, do not edit the files in an area whose reviewer is still running (its tests would be testing a moving target). You may start fixing an area as soon as its reviewer has reported.
4. For each finding: check it is real (reproduce it, or reason it through from the code), then fix it. Prefer root-cause fixes. Re-run the reviewer's own repro scripts (they are in its temp folder) against the fix. Skip findings that are wrong or taste-only and say why in the summary.
5. When everything is fixed, run `node tests/run-all.js` again; all must pass. Add a test to `tests/` for any bug class the suite did not catch.
6. Update CLAUDE.md (a short paragraph for the round), commit on the working branch with a message that lists what was fixed, and push. Do not merge to main without the user's go-ahead.
7. Tell the user, in plain words: what was found and fixed (most important first), what was checked, what was not fixed and why, and what could not be tested.
