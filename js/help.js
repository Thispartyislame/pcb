// Help: tooltips on everything, quick-start guide, reference, a guided tour,
// and build-along tutorials that assemble classic pedal circuits one stage at a time.
(function () {
  const W = (window.W = window.W || {});
  const $ = (s) => document.querySelector(s);

  // ---------------- tooltips ----------------
  const PART_TIPS = {
    wire: 'Wire: joins points together. Drag from the end of a pin, or press W and click corners.',
    input: 'Guitar input: where the guitar signal comes in. Its level and test note are set in its properties.',
    output: 'Output: where the signal leaves for the amp (with the amp’s 1 MΩ input as its load).',
    ground: 'Ground: the 0 V reference. Every circuit needs one.',
    rail: 'Supply rail: connects to the power supply (+9 V etc.). Pick the voltage in its properties.',
    tag: 'Net tag: everything with the same tag name is connected, without drawing a wire. A tag called GND is ground.',
    resistor: 'Resistor: limits current and sets voltages and gain. Values like 10k, 4k7, 1M.',
    capacitor: 'Capacitor: passes changing signals, blocks DC. Small values pass only treble. Electrolytics have a + side.',
    pot: 'Pot (potentiometer): a knob. Two ends and a wiper; set its taper (log for volume) and position.',
    inductor: 'Inductor: passes DC, resists high frequencies. Used in wahs and filters.',
    crystal: 'Crystal: sets a clock frequency for chips like the FV-1. Not simulated as an oscillator.',
    diode: 'Diode: lets current through one way. In pedals, pairs of diodes clip the signal (that’s the distortion). LEDs too.',
    npn: 'NPN transistor: a small current into the base controls a bigger one from collector to emitter. The heart of boosters and fuzzes.',
    pnp: 'PNP transistor: the mirror image of NPN, for circuits that run from the other polarity.',
    njf: 'JFET: a transistor controlled by voltage on its gate; very high input impedance, soft, tube-like clipping.',
    nmos: 'MOSFET: like a JFET but with an insulated gate; used in boosts and for switching.',
    opamp: 'Op-amp: a ready-made high-gain amplifier. Two resistors set its gain. Powered from the supply automatically.',
    reg: 'Voltage regulator: turns 9 V into a steady lower voltage (e.g. 3.3 V for the FV-1).',
    fv1: 'FV-1: a digital effects chip (reverb, chorus, delay). The simulator passes the dry signal through it.',
    eeprom: 'EEPROM: memory chip that holds extra FV-1 programs.',
    ota: 'OTA (CA3080): an amplifier whose gain is set by a control current. Used in compressors, envelope filters and some phasers.',
    opto: 'Optocoupler: an LED shining on a light-dependent resistor. Light up the LED and the resistance drops; used for tremolo and compressors.',
    xfmr: 'Transformer: two coupled coils. Used in classic octave-up fuzzes and for impedance matching.',
    triode: 'Tube (triode): one half of a 12AX7-type tube. Grid in, plate out, cathode to a resistor. Needs its heater powered too.',
    bbd: 'BBD delay: a bucket-brigade chip that delays the signal a few milliseconds. Wobble its clock (CV pin) with an LFO for chorus or flanger.',
    echo: 'Echo chip (PT2399 type): a digital delay chip for echo pedals. A resistor from TIME to ground sets the delay (about 30 to 340 ms).',
    spdt: 'Switch with two positions (A/B), e.g. to swap clipping diodes.',
    spst: 'On/off switch.',
  };
  const TIPS = {
    '.brand': 'Wamplame: draw a pedal circuit, run it, hear it, build it.',
    '#circuit-name': 'The circuit’s name (used for saved files and exports). Click to rename.',
    '#save-state': 'Your circuit saves itself in this browser. Use File → Save file to keep a copy.',
    '#power': 'The power supply your circuit runs from. Supply rails pick from these voltages.',
    '.live': 'Live: re-run the simulation after every change, so knobs and edits update straight away.',
    '#run': 'Run the simulation (Ctrl Enter): voltages on every wire, graphs, and plain-English checks.',
    '.hdr-btn': 'Compare 2–4 circuits: listen A/B, spectrum, spectrogram, harmonics and frequency response.',
    '.pal-starters': 'Ready-made pedals to open, play with and learn from.',
    '#issues': 'Problems and tips in plain English. Hover one to light up the parts involved; click to select them.',
    '#props': 'Properties of what you’ve selected. With nothing selected: the circuit summary and its knobs.',
    '#freq-scale': 'How much of the dB range the graph shows.',
    '#freq-center': 'Keep 0 dB (no change in level) in the middle of the graph.',
    '#live': 'Live: run the circuit again by itself after every change. Knob moves redraw the frequency response at once; the waveform follows a moment later.',
    '#freq-knob': 'What does this knob do? Draws the response with the knob at 0, 50 and 100% (the other knobs stay as they are), so you can see its effect before you hear it.',
    '[data-cmd="snapFreq"]': 'Keep the current curve on the graph (dashed) to compare against after a change.',
    '[data-cmd="clearFreq"]': 'Remove saved curves.',
    '[data-cmd="snapWave"]': 'Keep the current waveform (dashed) to compare against after a change.',
    '[data-cmd="clearWave"]': 'Remove saved waveforms.',
    '#wave-input': 'Show the guitar signal going in, to compare with what comes out.',
    '#freq': 'Frequency response: how much each frequency is boosted or cut (small signals, before clipping), measured from the guitar\'s own signal, so the pickup set in the Guitar input\'s “Plugged into it” counts too. Click to enlarge; hover to read values.',
    '#wave': 'The test note at the output, in real volts. Clipping shows as flattened tops. Click to enlarge.',
    '#clip-toggle': 'Show where it clips: after Run, every op-amp, transistor, tube and diode is marked by how close it gets to its limits on the test note. Hover or click a part to read why.',
    '#clip-sum': 'Which part clips first on the test note, and when (the dashed line on the waveform).',
    '#clip-legend': 'Green ✓ stays inside its limits, amber ! is close, red ✕ clips. Purple ~ clips on purpose: clipping diodes, oscillators and JFETs used as resistors.',
    '[data-prop="source"]': 'What is plugged into the pedal. A guitar pickup is not an ideal source: its resistance and inductance load the input, which changes the sound of fuzzes and treble boosters a lot. Pick “Buffer” if a buffered pedal or active guitar comes first.',
    '[id$="-cabsel"]': 'Cabinet: the built-in designed speaker cabinet, or your own impulse-response .wav file.',
    '[id$="-ir-btn"]': 'Load a speaker-cabinet impulse response (.wav).',
    '#pv-graph summary': 'The pedal’s tone: how much each frequency is boosted or cut. It redraws as soon as you turn a knob, before the new sound is ready.',
    '#pv-fr': 'Frequency response: how much each frequency is boosted or cut (small signals, before clipping). Thin lines: the knob you turned at 0, 50 and 100%.',
    '#pv-ov': 'Draw the knob you turned last at 0, 50 and 100%, so you can see what it does.',
    '.pv-load': 'The pedal is being simulated part by part; each new knob setting takes a few seconds the first time, then switches instantly.',
    '#zoom-pct': 'Zoom level. Mouse wheel zooms; Space fits the circuit on screen.',
    '#au-src': 'What gets played through the circuit: a built-in guitar clip or your own recording.',
    '#au-level': 'How hot the guitar signal is. Pedals with diodes clip more with hotter pickups.',
    '#au-amp': 'What the pedal plays into: nothing, a built-in amp, or your own .nam amp model.',
    '#au-trim': 'Drive the amp harder or softer.',
    '#au-q': 'Fast simulates at 24 kHz (quicker); Best at 48 kHz (cleaner highs, about twice as slow).',
    '#au-render': 'Simulate the clip through your circuit and the amp (takes a few seconds per second of audio).',
    '#au-play': 'Play the rendered sound.',
    '#au-dry': 'Play the same guitar through the same amp without your pedal, to hear the difference.',
    '#au-stop': 'Stop playback.',
    '#au-loop': 'Repeat playback.',
    '#au-wav': 'Save the rendered sound as a WAV file.',
    '#au-vol': 'Listening volume.',
    '#au-guitar': 'Connect your guitar through an audio interface: check your level, record a take, or play live through this circuit.',
    '#au-room': 'Add a little natural room sound, like hearing an amp in a real room.',
    '#au-cab': 'Run the amp model through a speaker cabinet. Turn off if your amp model already includes one.',
    '#cmp-render': 'Simulate every circuit with the same guitar and amp.',
    '#cmp-match': 'Make every circuit equally loud so you compare tone, not volume.',
    '#cmp-play': 'Play all circuits in sync; switch between them with the buttons or keys 1–4.',
    '#cmp-harm': 'Send a pure note through each pedal and measure the harmonics it adds.',
  };
  const CMD_TIPS = {
    new: 'Start an empty circuit.', open: 'Open a circuit file saved from Wamplame.', save: 'Save the circuit to a file (Ctrl S).',
    starters: 'Ready-made pedals to open and learn from.', importKicad: 'Bring in a KiCad schematic (.kicad_sch) or board (.kicad_pcb).',
    importSpice: 'Bring in an LTspice or SPICE netlist (in LTspice: View → SPICE Netlist, then save it).', trace: 'Put a picture of a schematic behind the drawing and draw over it.',
    netlist: 'See exactly what is sent to the simulator.', undo: 'Undo (Ctrl Z).', redo: 'Redo (Ctrl Shift Z).',
    cut: 'Cut (Ctrl X).', copy: 'Copy (Ctrl C).', paste: 'Paste (Ctrl V).', delete: 'Delete the selection (Delete).', selectAll: 'Select everything (Ctrl A).',
    saveBlock: 'Keep the selected parts as your own reusable block under My blocks.', rotate: 'Rotate the selection (R).', flipH: 'Flip left to right (H).',
    flipV: 'Flip top to bottom (V).', labelSide: 'Put the part’s name and value on the other side (F).',
    printSchematic: 'A printable schematic with a parts list. Choose “Save as PDF” to get a PDF.', bom: 'Every part you need, grouped, with links to search Tayda, Mouser and DigiKey.',
    exportKicad: 'A netlist for KiCad’s PCB editor: every part with a footprint and every connection.', exportSpice: 'A netlist LTspice or ngspice can open directly.',
    stripboard: 'An automatic, checked stripboard layout with a printable build sheet.', breadboard: 'An automatic, checked breadboard layout with a printable build sheet.',
    calcs: 'Work out values: dividers, filters, gain, bias, LED resistors and more (C).', compare: 'Compare 2–4 circuits by ear and by measurement.',
    fit: 'Fit the whole circuit on screen (Space).', toggleVolts: 'Show or hide the voltage labels.', toggleClip: 'Show or hide the clipping marks: green ✓ fine, amber ! close to its limits, red ✕ clipping, purple ~ clipping by design.', toggleGrid: 'Show or hide the grid dots.',
    theme: 'Switch between light and dark.', togglePlots: 'Show or hide the graphs under the drawing.', help: 'Every keyboard shortcut (?).',
    zoomIn: 'Zoom in.', zoomOut: 'Zoom out.', quickstart: 'The basics in two minutes.', reference: 'What every part of the screen does.',
    tour: 'A short guided tour of the screen.', tutorials: 'Build classic pedals step by step, with explanations.', exportBlocks: 'Save My blocks to a file.', importBlocks: 'Load blocks from a file.',
  };
  function applyTips(root) {
    for (const [sel, t] of Object.entries(TIPS)) root.querySelectorAll(sel).forEach((el) => { if (!el.title) el.title = t; });
    root.querySelectorAll('[data-cmd]').forEach((el) => { const t = CMD_TIPS[el.dataset.cmd]; if (t && !el.title) el.title = t; });
    root.querySelectorAll('[data-place]').forEach((el) => { const t = PART_TIPS[el.dataset.place]; if (t) el.title = t + ' Click it, then click the drawing, or drag it in.'; });
  }
  W.applyTips = applyTips;

  // ---------------- guides ----------------
  const QUICK = `<h3>Quick start</h3>
    <ol class="guide">
      <li><b>Open a starter</b> (orange button, top left) to see a working pedal, or start drawing.</li>
      <li><b>Place parts</b>: click one on the left, then click the grid. <kbd>R</kbd> rotates, <kbd>H</kbd> flips. Or drag it straight onto the drawing.</li>
      <li><b>Wire them</b>: drag from the end of a pin to another pin. Red circles are pins that aren't connected yet.</li>
      <li><b>Every circuit needs</b> a <b>Ground</b>, a <b>Supply rail</b> (if it needs power), a <b>Guitar input</b> and an <b>Output</b>.</li>
      <li><b>Set values</b> in the panel on the right when a part is selected: <code>4k7</code> = 4.7 kΩ, <code>100n</code> = 100 nF, <code>2M2</code> = 2.2 MΩ.</li>
      <li><b>Press Run</b>. Voltages appear on every wire, the graphs fill in, and any problems are explained in plain English at the top right.</li>
      <li><b>Turn the knobs</b> (right panel, with nothing selected) and watch the graphs change live.</li>
      <li><b>Hear it</b>: at the bottom right, pick a guitar clip and an amp, press Render, then Play.</li>
      <li><b>Build it</b>: the Export menu has a parts list with buy links, a printable schematic, stripboard and breadboard layouts, and a KiCad netlist for making a PCB.</li>
    </ol>
    <p class="note">New to pedals? Try Help → Tutorials: each one builds a classic circuit a stage at a time and explains why every part is there.</p>`;
  const REFERENCE = `<h3>What everything does</h3>
    <h4>Top bar</h4><ul class="guide">
      <li><b>File</b>: new, open and save circuits; starter circuits; open KiCad files and LTspice/SPICE netlists; trace over a schematic picture.</li>
      <li><b>Edit</b>: undo, copy/paste, rotate/flip, and save a selection as your own block.</li>
      <li><b>Export</b>: printable schematic (PDF), parts list with buy links and CSV, KiCad netlist, SPICE netlist, stripboard and breadboard layouts with build sheets.</li>
      <li><b>Tools</b>: circuit calculators and Compare. <b>View</b>: zoom, voltages, grid, graphs, light/dark. <b>Help</b>: these guides, the tour and tutorials.</li>
      <li><b>Power</b>: the supply voltage(s). <b>Live</b>: re-run after every change. <b>Compare</b>: A/B several circuits. <b>Run</b>: simulate.</li></ul>
    <h4>Left: parts and blocks</h4><ul class="guide">
      <li><b>Parts</b>: click then click the drawing, or drag. Hover any part for what it does.</li>
      <li><b>Circuit blocks</b>: finished stages (buffers, gain stages, clipping, tone, the FV-1 chip with its support parts). Drop one in and wire it up.</li>
      <li><b>My blocks</b>: your own saved selections, for every circuit after this one.</li></ul>
    <h4>Middle: the drawing and graphs</h4><ul class="guide">
      <li>Green labels on wires are DC voltages after a run. Hover a wire or pin to see its voltage and what it joins.</li>
      <li>Parts outlined in yellow or red are involved in a warning or error.</li>
      <li><b>Frequency response</b>: boost or cut at each frequency (small signals). <b>Waveform</b>: the test note at the output in volts.</li>
      <li><b>Show where it clips</b> (by the waveform, or View menu): after Run, each op-amp, transistor, tube and diode is marked green ✓ (fine), amber ! (close to its limits), red ✕ (clipping) or purple ~ (clipping on purpose, like clipping diodes or an LFO). The line under the chip says which part clips first; hover or click a part to read why.</li>
      <li><b>Snapshot</b> keeps a curve so you can compare before and after a change.</li></ul>
    <h4>Right: checks, properties, sound</h4><ul class="guide">
      <li><b>Checks</b>: plain-English problems (⛔ errors, ⚠ warnings, ℹ tips). Click one to select the parts involved.</li>
      <li><b>Properties</b>: values for the selected part, and what it measured after a run. With nothing selected: the circuit summary and all its knobs.</li>
      <li><b>Hear it</b>: guitar clip or your recording → your circuit → an amp (none, built-in, or your .nam model). Render, play, compare with the pedal bypassed, save a WAV.</li></ul>
    <p class="note">Everything works offline and is saved in your browser. Nothing is ever uploaded.</p>`;

  // ---------------- tour ----------------
  const TOUR = [
    ['.pal-starters', 'Starter circuits', 'Open a ready-made pedal here. A good way to begin is to open one and press Run.'],
    ['#palette', 'Parts and blocks', 'Click a part, then click the drawing to place it, or drag it in. Further down are ready-made circuit blocks and your own saved blocks.'],
    ['#canvas-wrap', 'The drawing', 'Drag from a pin end to draw a wire. Scroll to zoom, right-drag to pan, Space to fit. After a run, every wire shows its voltage.'],
    ['#run', 'Run', 'Simulates the circuit. With Live ticked, it re-runs after every change.'],
    ['#issues', 'Plain-English checks', 'Problems show up here and the parts involved light up on the drawing.'],
    ['#props', 'Properties and knobs', 'Set values for the selected part. Click empty space to see the circuit’s knobs and turn them.'],
    ['#plots', 'Graphs', 'Frequency response and the waveform of a test note. Snapshot keeps a curve to compare.'],
    ['#audio', 'Hear it', 'Play a guitar through your circuit and an amp, and compare with the pedal switched off.'],
    ['.menus', 'Menus', 'Export has parts lists, PDFs, stripboard and KiCad. Tools has calculators and Compare. Help has tutorials.'],
  ];
  let tourI = -1;
  function tour(i) {
    endTour();
    if (i < 0 || i >= TOUR.length) return;
    tourI = i;
    const [sel, title, text] = TOUR[i];
    const el = $(sel);
    if (!el) return tour(i + 1);
    el.scrollIntoView({ block: 'nearest' }); // on a phone the panel may be below the fold
    const r = el.getBoundingClientRect();
    const ring = document.createElement('div'); ring.className = 'tour-ring'; ring.id = 'tour-ring';
    Object.assign(ring.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
    const tip = document.createElement('div'); tip.className = 'tour-tip'; tip.id = 'tour-tip';
    tip.innerHTML = `<div class="muted small">${i + 1} of ${TOUR.length}</div><b>${title}</b><p>${text}</p><div class="row-btns">${i ? '<button data-t="back">Back</button>' : ''}<button data-t="next" class="go">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button><button data-t="end">Skip</button></div>`;
    document.body.append(ring, tip);
    const tw = 300, th = tip.offsetHeight || 150;
    let x = r.right + 14, y = r.top;
    if (x + tw > innerWidth - 8) x = Math.max(8, r.left - tw - 14);
    if (x < 8 || r.width > innerWidth * 0.5) { x = Math.min(innerWidth - tw - 8, Math.max(8, r.left + 20)); y = r.bottom + 12 > innerHeight - th ? Math.max(8, r.top - th - 12) : r.bottom + 12; }
    Object.assign(tip.style, { left: x + 'px', top: Math.min(Math.max(8, y), innerHeight - th - 8) + 'px' });
    tip.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t === 'next') tour(i + 1); else if (b.dataset.t === 'back') tour(i - 1); else endTour(); });
  }
  function endTour() { const a = $('#tour-ring'), b = $('#tour-tip'); if (a) a.remove(); if (b) b.remove(); }

  // ---------------- tutorials ----------------
  // Each builds one of the starter circuits a stage at a time. Steps list the parts they add;
  // wires appear once both their ends exist.
  const S = (name) => W.STARTERS.findIndex((s) => s.name === name);
  W.TUTORIALS = [
    {
      title: 'Your first pedal: a transistor booster', level: 'Beginner', starter: 'Transistor booster',
      intro: 'One transistor, five resistors and capacitors. It makes your guitar louder and a little fatter, and it’s the building block of almost every fuzz and overdrive.',
      steps: [
        { t: 'The way in', parts: ['J1', 'C1'], x: 'The guitar input, then a capacitor. The capacitor lets the guitar’s wiggling signal through but blocks DC, so the transistor’s settings can’t leak back into your guitar.' },
        { t: 'The transistor', parts: ['Q1'], x: 'An NPN transistor. A small current into its base (left) controls a bigger current from collector (top) to emitter (bottom). That’s where the gain comes from.' },
        { t: 'Bias: setting the starting point', parts: ['R1', 'V1', 'R2', 'G1'], x: 'R1 and R2 form a voltage divider that holds the base at about 1.2 V. That keeps the transistor half on, so the signal can swing both up and down without being cut off. The warnings about the unfinished parts are expected.' },
        { t: 'Collector and emitter resistors', parts: ['R3', 'V2', 'R4', 'G2'], x: 'R3 feeds the collector from +9 V; R4 sits under the emitter. The gain is roughly R3 ÷ R4: 4.7k ÷ 1k ≈ 4.7 times, about 13 dB.' },
        { t: 'The way out', parts: ['C2', 'J2'], x: 'Another capacitor blocks the collector’s DC (about 6 V) from reaching your amp. Press Run: the base should read about 1.2 V and the collector about 6.3 V, nicely in the middle.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Now hear it: render a clip in Hear it (bottom right) and use “Without the pedal” to compare.', action: 'hear' },
      ],
      outro: ['Change R4 to 470 for about twice the gain (and a little dirt).', 'Change C1 to 4n7 and listen: you’ve made a treble booster.', 'Try a 2N5088 transistor in Q1’s properties.'],
    },
    {
      title: 'Treble booster', level: 'Beginner', starter: 'Treble booster',
      intro: 'The same idea as the booster, but a tiny input capacitor lets only the upper frequencies through, and an emitter capacitor adds lots of gain. Into a loud amp it gives bright, cutting overdrive.',
      steps: [
        { t: 'A small input capacitor', parts: ['J1', 'C1'], x: '4.7 nF is small: low notes struggle to get through, treble passes easily. This single part makes it a treble booster.' },
        { t: 'Transistor and bias', parts: ['Q1', 'R1', 'V1', 'R2', 'G1'], x: 'R1 and R2 set the base voltage (about 1.1 V) so the transistor idles at a good point.' },
        { t: 'Collector and emitter', parts: ['R3', 'V2', 'R4', 'G2'], x: 'R3 is the collector load; R4 sets the current through the transistor.' },
        { t: 'The emitter capacitor', parts: ['C3', 'G3'], x: 'C3 bypasses R4 for audio, so for the signal the emitter is almost grounded: gain jumps from about 2.5× to over 30×.' },
        { t: 'Out, and run it', parts: ['C2', 'J2'], x: 'Press Run and look at the frequency response: it climbs steeply with frequency. That’s the treble boost.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render it into the Crunch amp to hear why players use these to push an amp.', action: 'hear' },
      ],
      outro: ['C1 at 10n gives a fuller “range” boost; 2n2 is even brighter.', 'Use a Snapshot on the frequency graph before changing C1, to see the difference.'],
    },
    {
      title: 'JFET booster', level: 'Beginner', starter: 'JFET booster',
      intro: 'A JFET behaves a bit like a tube: very high input impedance and soft, smooth clipping when pushed.',
      steps: [
        { t: 'Input and gate resistor', parts: ['J1', 'C1', 'R1', 'G1'], x: 'R1 (1 MΩ) holds the JFET’s gate at 0 V. Because it’s so large, the guitar sees a very light load and keeps its sparkle.' },
        { t: 'The JFET', parts: ['Q1'], x: 'A J201: gate on the left, drain on top, source at the bottom. The voltage between gate and source controls the drain current.' },
        { t: 'Drain resistor', parts: ['R2', 'V1'], x: 'R2 feeds the drain from +9 V. The signal appears here, amplified.' },
        { t: 'Source resistor and capacitor', parts: ['R3', 'G2', 'C2', 'G3'], x: 'Current through R3 raises the source above the gate, which sets how hard the JFET conducts (self-bias). C2 bypasses it for audio to get more gain.' },
        { t: 'Level control and output', parts: ['C3', 'VR1', 'G4', 'J2'], x: 'Run it: the drain should sit somewhere between 4 and 7 V. Tools → Calculators → JFET self-bias helps pick R3 for a perfect centre.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render a clip and compare with the transistor booster.', action: 'hear' },
      ],
      outro: ['Lower R3 to 470 for more gain and earlier clipping.', 'Try the 2N5457 model: different JFETs need different bias.'],
    },
    {
      title: 'Two-transistor fuzz', level: 'Intermediate', starter: 'Two-transistor fuzz',
      intro: 'The classic 1960s fuzz: two transistors with feedback between them, turned up until the signal turns into a thick, buzzing square wave.',
      steps: [
        { t: 'A big input capacitor', parts: ['J1', 'C1'], x: '2.2 µF passes even the lowest notes. Fuzzes like a low-impedance guitar: try it with the volume knob rolled back.' },
        { t: 'First transistor', parts: ['Q1', 'G1', 'R1', 'V1'], x: 'Q1’s emitter goes straight to ground, so it has as much gain as it can. R1 is its collector load.' },
        { t: 'Second transistor', parts: ['Q2', 'R2', 'R3', 'V2'], x: 'Q1’s collector drives Q2’s base directly, with no capacitor. R2 and R3 are Q2’s collector load; the output is taken between them.' },
        { t: 'The Fuzz control', parts: ['VR2', 'G3', 'C3', 'G4'], x: 'VR2 sits under Q2’s emitter, and C3 bypasses part of it. More bypass = more gain = more fuzz.' },
        { t: 'Feedback: the clever bit', parts: ['R4'], x: 'R4 runs from Q2’s emitter back to Q1’s base. It biases both transistors at once and keeps them stable. Before this step Q1 had no bias at all, which is why the checks complained.' },
        { t: 'Output and level', parts: ['C2', 'VR1', 'G2', 'J2'], x: 'Run it and look at the waveform: almost square. Q2’s collector should be near half the supply.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render the riff through the Crunch amp. Then try Tools → Compare against the overdrive.', action: 'hear' },
      ],
      outro: ['Try germanium: swap both transistors for a PNP germanium design (and reverse the supply).', 'Change R3 to tune the bias; Q2’s collector around 4.5 V is the classic sweet spot.'],
    },
    {
      title: 'Green overdrive (TS-style)', level: 'Intermediate', starter: 'Green overdrive (TS-style)',
      intro: 'The most copied overdrive circuit there is: an op-amp with clipping diodes in its feedback loop, and a mid-hump that cuts through a band.',
      steps: [
        { t: 'A half-supply reference', parts: ['V1', 'R5', 'R6', 'G4', 'C6', 'G5', 'T2'], x: 'Op-amps on a single 9 V supply need a middle point to swing around. Two equal resistors make 4.5 V; C6 keeps it steady. The net tag VREF lets other parts connect without long wires.' },
        { t: 'Input, biased to VREF', parts: ['J1', 'C1', 'R1', 'T1'], x: 'R1 ties the input to 4.5 V, so the op-amp’s + input sits in the middle of the supply.' },
        { t: 'The op-amp', parts: ['IC1'], x: 'A JRC4558, the chip in the original. On its own it has enormous gain; the next parts tame it.' },
        { t: 'The gain leg: the mid hump', parts: ['R3', 'C3', 'G1'], x: 'R3 and C3 go from the − input to ground. C3 means low frequencies (below about 720 Hz) get no extra gain. That’s the famous tight bass and mid hump.' },
        { t: 'Feedback: the Drive knob', parts: ['VR1', 'R2', 'C2'], x: 'Gain = 1 + (Drive + 51k) ÷ 4.7k: from about 12× up to over 100×. C2 rolls off fizz.' },
        { t: 'Clipping diodes in the feedback loop', parts: ['D1', 'D2'], x: 'When the output passes about ±0.6 V around VREF, the diodes conduct and the gain drops. Clipping inside the loop like this is soft and smooth.' },
        { t: 'Tone', parts: ['R4', 'C4', 'VR2', 'G2'], x: 'A simple treble cut: R4 and C4 form a low-pass filter, and the Tone pot sets how much of it you get.' },
        { t: 'Level and output', parts: ['C5', 'VR3', 'G3', 'J2'], x: 'Run it: the op-amp output should sit at 4.5 V. Look at the frequency response: the hump around 1 kHz.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render a clip into the Crunch amp: this is the classic way it’s used, as a push into an amp that’s already a bit dirty.', action: 'hear' },
      ],
      outro: ['Swap D1/D2 for LEDs in their properties: louder and more open.', 'Change C3 to 220n for more bass in the drive.'],
    },
    {
      title: 'Op-amp distortion (hard clipping)', level: 'Intermediate', starter: 'Op-amp distortion (hard clipping)',
      intro: 'Like the overdrive, but the diodes go to ground after the op-amp instead of inside its feedback loop. That clips much harder: a classic distortion sound.',
      steps: [
        { t: 'Half-supply reference', parts: ['V1', 'R5', 'R6', 'G5', 'C6', 'G6', 'T2'], x: 'The same 4.5 V VREF as the overdrive, for the op-amp to swing around.' },
        { t: 'Input and op-amp', parts: ['J1', 'C1', 'R1', 'T1', 'IC1'], x: 'Input biased to VREF, into the + input of the op-amp.' },
        { t: 'Lots of gain', parts: ['VR1', 'R2', 'C2', 'G1'], x: 'Gain = 1 + Gain pot ÷ 560 Ω: up to about 180×. C2 sets the bass corner of the gain.' },
        { t: 'Hard clipping to ground', parts: ['C3', 'R3', 'D1', 'D2', 'G2'], x: 'C3 removes the DC, R3 limits the current, and D1 (silicon) clamps at about 0.6 V one way and D2 (germanium) at about 0.3 V the other. Uneven clipping like this adds some even harmonics. Far squarer than clipping in the feedback loop.' },
        { t: 'Tone', parts: ['R4', 'C4', 'VR2', 'G3'], x: 'A treble cut to tame the fizz that hard clipping creates.' },
        { t: 'Level and output', parts: ['C5', 'VR3', 'G4', 'J2'], x: 'Run it and look at the waveform: flat-topped.', action: 'run' },
        { t: 'Listen and compare', parts: [], x: 'Render it, then open Tools → Compare with the Green overdrive and measure harmonics: both make mostly odd harmonics, but this one makes far more.', action: 'hear' },
      ],
      outro: ['Try germanium diodes for earlier, softer clipping, or LEDs for more volume.', 'Use one diode one way and two the other (the Asymmetric clipping block) for a different character.'],
    },
    {
      title: 'High-gain metal distortion', level: 'Advanced', starter: 'High-gain metal distortion',
      intro: 'Modern high-gain pedals stack several gain stages with clipping between them, then scoop the mids. This one has three op-amp stages and two rounds of hard clipping.',
      steps: [
        { t: 'Half-supply reference', parts: ['V1', 'R13', 'R14', 'G9', 'C10', 'G10', 'T4', 'IC4', 'T7', 'T8'], x: 'The divider makes 4.5 V (VBIAS); the spare half of the op-amp chip copies it as VREF for all three stages and the clipping diodes. That buffer matters: with this much gain, stages sharing a plain divider pull it around and the pedal oscillates slowly (“motorboating”).' },
        { t: 'Stage 1: tight first gain stage', parts: ['J1', 'C1', 'R1', 'T1', 'IC1', 'R2', 'R3', 'C2', 'G1'], x: 'About 22× gain, but only above roughly 1.5 kHz (R3 with C2). Cutting the lows before the distortion keeps palm mutes tight instead of farty.' },
        { t: 'Stage 2: the Dist knob', parts: ['C3', 'R4', 'T2', 'IC2', 'VR1', 'R5', 'C4', 'G2'], x: 'Gain up to about 500×. Together with stage 1 that’s far more gain than any guitar signal needs: everything is going to clip.' },
        { t: 'First clipping', parts: ['R6', 'D1', 'D2', 'T5'], x: 'Diodes from the signal to VREF clamp it at ±0.6 V. They return to VREF, not ground, because the op-amp output sits at 4.5 V.' },
        { t: 'Stage 3: more gain', parts: ['C5', 'R7', 'T3', 'IC3', 'R8', 'R9', 'C6', 'G4', 'C11'], x: 'About 6× more gain (1 + 47k ÷ 10k) after the first clipping. C11 across R8 rolls off the first clipping’s fizz above about 5 kHz before it is clipped again.' },
        { t: 'Second clipping', parts: ['R10', 'D3', 'D4', 'T6'], x: 'Clipping twice in a row is what gives high-gain pedals their dense, compressed sound.' },
        { t: 'Scooped tone', parts: ['R11', 'C7', 'G6', 'C8', 'R12', 'G7', 'VR2', 'R15', 'C12', 'G11'], x: 'A low-pass path and a high-pass path, blended by one pot. In the middle the mids dip: the classic scooped metal sound. R15 feeds the treble path, so C12 can cut the clipped wave’s fizz above about 5 kHz without losing the scoop.' },
        { t: 'Level and output', parts: ['C9', 'VR3', 'G8', 'J2'], x: 'Run it: all three op-amp outputs should sit at 4.5 V. The frequency response shows the low cut and the scoop.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render the low-E chug into the Clean amp (the pedal supplies all the gain) and compare with the other distortions in Tools → Compare.', action: 'hear' },
      ],
      outro: ['Commercial metal pedals add an active 3-band EQ with a sweepable mid; try building one from the op-amp blocks.', 'Raise C2 to 100n for more low end in the drive.'],
    },
    {
      title: 'Dual-peak heavy distortion (the “chainsaw” sound)', level: 'Advanced', starter: 'Dual-peak heavy distortion',
      intro: 'A famous old-school metal sound comes from a high-gain distortion followed by two resonant boosts, one low and one in the upper mids, turned all the way up. This builds that recipe from scratch.',
      steps: [
        { t: 'Half-supply reference', parts: ['V1', 'R11', 'R12', 'G4', 'C9', 'G5', 'T7', 'IC4', 'T8', 'T9'], x: 'The divider makes 4.5 V (VBIAS); the spare half of the op-amp chip copies it as VREF for the three stages and the clipping diodes. With this much gain, a plain divider gets pulled around and the pedal oscillates slowly (“motorboating”): the buffer stops that.' },
        { t: 'Stage 1: gain and the Dist knob', parts: ['J1', 'C1', 'R1', 'T1', 'IC1', 'VR1', 'R2', 'C2', 'G1'], x: 'Up to about 500× gain. R2 and C2 trim the deepest bass out of the gain so the low end stays tight.' },
        { t: 'First clipping', parts: ['R3', 'D1', 'D2', 'T2'], x: 'Two diodes to VREF clip the signal hard at ±0.6 V.' },
        { t: 'Stage 2: gain with diodes in the loop', parts: ['C3', 'R4', 'T3', 'IC2', 'R5', 'D3', 'D4', 'R6', 'C4', 'G2'], x: 'Another gain stage, this time with diodes in its feedback loop: a second, smoother round of clipping that adds density and sustain.' },
        { t: 'Stage 3: the resonant boosts', parts: ['C5', 'R7', 'T4', 'IC3', 'R8'], x: 'This op-amp starts with a gain of 1. The next two steps add branches to its gain leg that only work at one frequency each.' },
        { t: 'The low peak', parts: ['R9', 'VR2', 'L1', 'C6', 'T5'], x: 'An inductor and a capacitor in series pass easily only near their resonant frequency: here about 120 Hz. At that frequency this branch raises the gain; turning Low up lowers the resistance and makes the peak taller (up to about +20 dB).' },
        { t: 'The upper-mid peak', parts: ['R10', 'VR3', 'L2', 'C7', 'T6'], x: 'The same trick at about 1.2 kHz. In a real pedal the inductors are usually “gyrators”: an op-amp and a few parts that behave like an inductor, because real 1 H coils are big.' },
        { t: 'Level and output', parts: ['C8', 'VR4', 'G3', 'J2'], x: 'Run it and look at the frequency response: two humps, one in the lows and one in the upper mids. Turn Low and High up and down to see them move.', action: 'run' },
        { t: 'Listen', parts: [], x: 'Render the low-E chug or the power-chord riff into the Clean amp with Low and High at 100%: that’s the buzzsaw. Then try them at 50%.', action: 'hear' },
      ],
      outro: ['Compare it with the High-gain metal distortion in Tools → Compare: one is scooped, this one boosts the lows and upper mids.', 'Try C7 at 100n to move the upper peak up to about 1.6 kHz.'],
    },
  ];

  function stepDoc(tut, k) {
    const full = W.STARTERS[S(tut.starter)].doc();
    const names = new Set(tut.steps.slice(0, k + 1).flatMap((s) => s.parts));
    const parts = full.parts.filter((p) => names.has(p.name));
    const pts = new Set();
    for (const p of parts) for (const q of W.pinsOf(p)) pts.add(q.x + ',' + q.y);
    // start from every wire, then keep removing wires with a loose end (an end that touches
    // no placed pin and no other remaining wire) until none are left dangling
    let wires = full.wires.slice();
    const touches = (x, y, self) => pts.has(x + ',' + y) || wires.some((o) => o !== self && ((o.x1 === x && o.y1 === y) || (o.x2 === x && o.y2 === y) || W.onSegment(x, y, o)));
    let removed = true;
    while (removed) {
      removed = false;
      const keep = wires.filter((w) => touches(w.x1, w.y1, w) && touches(w.x2, w.y2, w) && (pts.has(w.x1 + ',' + w.y1) || pts.has(w.x2 + ',' + w.y2) || wires.some((o) => o !== w && (W.onSegment(o.x1, o.y1, w) || W.onSegment(o.x2, o.y2, w) || (o.x1 === w.x1 && o.y1 === w.y1) || (o.x2 === w.x2 && o.y2 === w.y2) || (o.x1 === w.x2 && o.y1 === w.y2) || (o.x2 === w.x1 && o.y2 === w.y1)))));
      if (keep.length !== wires.length) { wires = keep; removed = true; }
    }
    const doc = { ...full, parts, wires, name: full.name };
    const prev = new Set(tut.steps.slice(0, k).flatMap((s) => s.parts));
    return { doc, added: parts.filter((p) => !prev.has(p.name)).map((p) => p.id) };
  }
  W.tutorialStepDoc = stepDoc;

  // Tutorials run in two modes. "build": each step shows glowing outlines of the new parts
  // and dashed guide wires; the learner places the parts (they snap onto the outlines and get
  // the right values) and draws the wires; the step completes when the connections are right,
  // whatever route the wires take. "show": each step simply adds its parts.
  const T = { tut: null, k: -1, mode: 'build', target: null, prev: null, ghosts: [], gwires: [], claimed: new Set(), done: false };
  const PART_NAMES = { resistor: 'resistor', capacitor: 'capacitor', pot: 'pot (knob)', diode: 'diode', npn: 'NPN transistor', pnp: 'PNP transistor', njf: 'JFET', nmos: 'MOSFET', opamp: 'op-amp', input: 'guitar input', output: 'output jack', ground: 'ground', rail: 'supply rail', tag: 'net tag', inductor: 'inductor', spdt: 'switch', spst: 'switch' };
  const pinKey = (p) => W.pinsOf(p).map((q) => q.x + ',' + q.y).sort().join(';');

  function startTutorial(i) {
    // keep the user's own circuit; it comes back when they leave the lesson
    if (!T.tut && W.app.doc.parts.length) T.saved = W.app.docJson();
    T.tut = W.TUTORIALS[i]; T.k = -1; T.ghosts = []; T.gwires = []; T.done = false;
    $('#modal').hidden = true;
    const home = $('#home'); if (home) home.hidden = true;
    const empty = W.STARTERS[S(T.tut.starter)].doc();
    W.app.tutorialShow({ ...empty, parts: [], wires: [] }, []);
    showCard();
  }
  function gotoStep(k) {
    T.k = k;
    const st = T.tut.steps[k];
    if (T.mode === 'show') {
      T.ghosts = []; T.gwires = []; T.done = true;
      const { doc, added } = stepDoc(T.tut, k); W.app.tutorialShow(doc, added);
    } else {
      T.target = stepDoc(T.tut, k).doc;
      T.prev = k > 0 ? stepDoc(T.tut, k - 1).doc : { ...T.target, parts: [], wires: [] };
      // start each step from the finished previous step, so a wrong turn can't carry over
      if (k > 0 && !prevComplete()) W.app.tutorialShow(T.prev, []);
      const names = new Set(st.parts);
      T.ghosts = T.target.parts.filter((p) => names.has(p.name));
      const had = new Set(T.prev.wires.map((w) => [w.x1, w.y1, w.x2, w.y2].join(',')));
      T.gwires = T.target.wires.filter((w) => !had.has([w.x1, w.y1, w.x2, w.y2].join(',')));
      T.claimed = new Set();
      T.done = false;
      T.placed = -1;
      // zoom to this step's new parts and whatever they connect to, not the whole circuit (stays readable on small screens)
      const tc = W.connect(T.target), ghostIds = new Set(T.ghosts.map((p) => p.id));
      const nets = new Set(); for (const [k, n] of tc.pinNet) if (ghostIds.has(k.split(':')[0])) nets.add(n);
      const near = T.target.parts.filter((p) => ghostIds.has(p.id) || W.PARTS[p.type].pins.some((q) => nets.has(tc.pinNet.get(p.id + ':' + q.n))));
      W.app.fitTo(near.length ? near : T.target.parts, near.length ? [] : T.target.wires);
      check();
      W.app.redraw();
    }
    showCard();
    if (st && st.action === 'run' && (T.mode === 'show' || T.done)) W.app.runNow();
  }
  function prevComplete() {
    // does the drawing already contain every part of the previous steps, by name?
    const have = new Set(W.app.doc.parts.map((p) => p.name));
    return T.prev.parts.every((p) => have.has(p.name));
  }
  // compare the learner's connections with the target, for every part placed so far
  function connectionsRight() {
    const doc = W.app.doc, tc = W.connect(T.target), uc = W.connect(doc);
    const byName = new Map(doc.parts.map((p) => [p.name, p]));
    const t2u = new Map(), u2t = new Map();
    for (const tp of T.target.parts) {
      const up = byName.get(tp.name);
      if (!up || up.type !== tp.type) return false;
      for (const pin of W.PARTS[tp.type].pins) {
        const tn = tc.pinNet.get(tp.id + ':' + pin.n), un = uc.pinNet.get(up.id + ':' + pin.n);
        if (!tn || !un) return false;
        // a lone pin in the target (not connected yet in this step) must be lone too
        const tr = tn.pins.length > 1 || tn.ground || tn.rails.size || tn.tags.size ? tn.root : 'lone:' + tp.name + pin.n;
        const ur = un.pins.length > 1 || un.ground || un.rails.size || un.tags.size ? un.root : 'lone:' + tp.name + pin.n;
        if ((t2u.has(tr) && t2u.get(tr) !== ur) || (u2t.has(ur) && u2t.get(ur) !== tr)) return false;
        t2u.set(tr, ur); u2t.set(ur, tr);
      }
    }
    return true;
  }
  // called after every edit while a build-mode step is open
  function check() {
    if (!T.tut || T.mode !== 'build' || T.k < 0 || T.k >= T.tut.steps.length) return;
    const doc = W.app.doc;
    let renamed = false;
    for (const g of T.ghosts) {
      const same = doc.parts.find((p) => p.name === g.name && p.type === g.type && pinKey(p) === pinKey(g));
      if (same) {
        // right place: make sure it also has the lesson's value
        if (JSON.stringify(same.props) !== JSON.stringify(g.props)) { same.props = JSON.parse(JSON.stringify(g.props)); renamed = true; }
        continue;
      }
      const key = pinKey(g);
      const p = doc.parts.find((q) => q.type === g.type && !T.claimed.has(q.id) && pinKey(q) === key && !T.ghosts.some((o) => o !== g && o.name === q.name));
      if (p) { p.name = g.name; p.props = JSON.parse(JSON.stringify(g.props)); T.claimed.add(p.id); renamed = true; }
    }
    const placed = T.ghosts.filter((g) => doc.parts.some((p) => p.name === g.name && p.type === g.type));
    const wasDone = T.done, wasPlaced = T.placed;
    T.placed = placed.length;
    T.done = placed.length === T.ghosts.length && connectionsRight();
    if (renamed) W.app.redraw();
    if (T.done !== wasDone || renamed || T.placed !== wasPlaced) showCard();
    if (T.done && !wasDone) { const st = T.tut.steps[T.k]; if (st.action === 'run') W.app.runNow(); }
    hintPalette();
  }
  W.tutorialOnChange = () => check();
  // while a lesson is half built, its warnings are expected; say so instead of alarming people
  W.tutorialActive = () => !!T.tut;
  W.tutorialBusy = () => {
    if (!T.tut || T.k < -1 || T.k >= T.tut.steps.length) return false;
    if (T.k === -1) return true; // lesson intro: the board is still empty
    return !(T.tut.steps[T.k].action && (T.done || T.mode === 'show'));
  };
  // clicking near an outline with the matching part places it exactly on the outline
  W.tutorialSnap = (type, x, y) => {
    if (!T.tut || T.mode !== 'build' || T.k < 0) return null;
    let best = null, bd = 45;
    for (const g of T.ghosts) {
      if (g.type !== type || W.app.doc.parts.some((p) => p.name === g.name)) continue;
      const d = Math.hypot(g.x - x, g.y - y);
      if (d < bd) { bd = d; best = g; }
    }
    return best && { x: best.x, y: best.y, rot: best.rot || 0, flip: !!best.flip };
  };
  W.tutorialGhostSvg = () => {
    if (!T.tut || T.mode !== 'build' || T.k < 0 || T.k >= T.tut.steps.length || T.done) return '';
    const have = new Set(W.app.doc.parts.map((p) => p.name));
    let s = '';
    for (const w of T.gwires) s += `<line class="tut-gwire" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/>`;
    for (const g of T.ghosts) if (!have.has(g.name)) s += `<g class="tut-ghost">${W.app.partSvg(g, true)}</g>`;
    return s;
  };
  function hintPalette() {
    document.querySelectorAll('.tut-hint').forEach((el) => el.classList.remove('tut-hint'));
    if (!T.tut || T.mode !== 'build' || T.done || T.k < 0) return;
    const have = new Set(W.app.doc.parts.map((p) => p.name));
    const next = T.ghosts.find((g) => !have.has(g.name));
    if (next) { const el = document.querySelector(`.pal-item[data-place="${next.type}"]`); if (el) el.classList.add('tut-hint'); }
  }
  function doForMe() {
    const { doc, added } = stepDoc(T.tut, T.k);
    W.app.tutorialShow(doc, added);
    check();
  }

  function checklist() {
    const have = new Set(W.app.doc.parts.map((p) => p.name));
    const items = T.ghosts.map((g) => `<li class="${have.has(g.name) ? 'ok' : ''}">${have.has(g.name) ? '✓' : '○'} Place a <b>${PART_NAMES[g.type] || g.type}</b>${W.PARTS[g.type].noName ? '' : ` (${W.esc(g.name)}${g.props.value ? ' ' + W.esc(g.props.value) : g.props.model ? ' ' + W.esc(g.props.model) : ''})`}</li>`);
    if (T.gwires.length) items.push(`<li class="${T.done ? 'ok' : ''}">${T.done ? '✓' : '○'} Draw the wires along the dashed lines <span class="muted">(drag from a pin end)</span></li>`);
    return `<ul class="tut-list">${items.join('')}</ul>`;
  }
  function showCard() {
    let card = $('#tut');
    if (!card) { card = document.createElement('div'); card.id = 'tut'; card.className = 'tut-card'; $('#canvas-wrap').appendChild(card); }
    const t = T.tut, k = T.k, n = t.steps.length;
    const bar = `<div class="tut-bar"><div style="width:${Math.round((Math.max(0, k) / n) * 100)}%"></div></div>`;
    let body, nav;
    if (k < 0) {
      body = `<div class="muted small">${t.level} · ${n} steps</div><h3>${W.esc(t.title)}</h3><p>${t.intro}</p>`;
      nav = `<button data-tc="build" class="go">Build it myself (recommended)</button><button data-tc="show">Just show me</button><button data-tc="close">Leave</button>`;
    } else if (k < n) {
      const st = t.steps[k];
      const building = T.mode === 'build' && (T.ghosts.length || T.gwires.length);
      body = bar + `<div class="muted small">Step ${k + 1} of ${n}</div><h3>${W.esc(st.t)}</h3><p>${st.x}</p>` +
        (building ? checklist() + (T.done ? '<p class="tut-yay">✓ Nicely done.</p>' : `<p class="muted small">Pick the glowing part on the left, then click on its outline in the drawing.</p>`) : '') +
        (st.action === 'run' && (T.done || T.mode === 'show') ? '<div class="row-btns"><button data-tc="run">Run it again</button></div>' : '') +
        (st.action === 'hear' ? '<div class="row-btns"><button data-tc="hear" class="go">🔊 Render and play</button></div>' : '');
      const ready = T.mode === 'show' || T.done || !building;
      nav = `<button data-tc="back">Back</button>` + (building && !T.done ? '<button data-tc="forme">Do this step for me</button>' : '') +
        `<button data-tc="next" class="go"${ready ? '' : ' disabled title="Finish the checklist first, or use Do this step for me"'}>${k === n - 1 ? 'Finish' : 'Next step'}</button><button data-tc="close">Leave</button>`;
    } else {
      body = `<h3>🎉 You built it: ${W.esc(t.title)}</h3><p>Things to try next:</p><ul>${t.outro.map((o) => `<li>${o}</li>`).join('')}</ul>`;
      nav = `<button data-tc="pedal" class="go">🎛 Play it as a pedal</button><button data-tc="close">Close</button>`;
    }
    card.innerHTML = body + `<div class="row-btns tut-nav">${nav}</div>`;
    card.onclick = (e) => {
      const b = e.target.closest('[data-tc]'); if (!b || b.disabled) return;
      const a = b.dataset.tc;
      if (a === 'build' || a === 'show') { T.mode = a; gotoStep(0); }
      else if (a === 'next') { if (T.k + 1 >= n) { T.k = n; T.ghosts = []; T.gwires = []; W.app.redraw(); showCard(); hintPalette(); } else gotoStep(T.k + 1); }
      // back: show the previous step as finished (its work is kept), ready to look at again
      else if (a === 'back') { if (T.k <= 0) startTutorial(W.TUTORIALS.indexOf(T.tut)); else { W.app.tutorialShow(stepDoc(T.tut, T.k - 1).doc, []); gotoStep(T.k - 1); } }
      else if (a === 'forme') doForMe();
      else if (a === 'close') { const finished = T.k >= n, sv = T.saved; card.remove(); T.tut = null; T.saved = null; W.app.redraw(); hintPalette(); W.app.tutorialRestore(sv, finished); if (sv && !finished) W.app.status && W.app.status('Lesson closed: your own circuit is back.'); }
      else if (a === 'run') W.app.runNow();
      else if (a === 'hear') { const r = $('#au-render'); if (r) { r.scrollIntoView({ block: 'center' }); r.click(); } }
      else if (a === 'pedal') { const sv = T.saved; card.remove(); T.tut = null; T.saved = null; W.app.tutorialRestore(sv, true); W.showPedal(); }
    };
  }

  function tutorialsList() {
    return `<h3>Learn to build a pedal</h3><p class="muted small">Each lesson builds a real, working pedal one stage at a time. You place each part yourself on a glowing outline and find out what it does, then hear the result. Start at the top if you're new. These are original drawings of classic, widely published circuit ideas with generic names.</p>
      <div class="cards">${W.TUTORIALS.map((t, i) => `<button class="card" data-tut="${i}"><b>${W.esc(t.title)}</b><span>${t.level} · ${t.steps.length} steps</span><span>${W.esc(t.intro)}</span></button>`).join('')}</div>`;
  }

  // ---------------- wiring up ----------------
  W.helpCmd = {
    quickstart: () => W.app.modal(QUICK),
    reference: () => { W.app.modal(REFERENCE); $('#modal .modal-box').classList.add('wide'); },
    tour: () => { $('#modal').hidden = true; tour(0); },
    tutorials: () => { W.app.modal(tutorialsList()); $('#modal .modal-box').classList.add('wide'); },
  };
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-tut]'); if (b) startTutorial(+b.dataset.tut); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') endTour(); });

  W.helpInit = function () {
    applyTips(document);
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) applyTips(n.parentNode || n); }).observe(document.body, { childList: true, subtree: true });
    // the home screen shows at every start unless its "Show this screen" box is unticked
    let atStart = true;
    try { atStart = localStorage.getItem('wamplame.homeAtStart') !== '0'; } catch {}
    if (atStart) setTimeout(() => W.showHome(), 50);
  };
})();
