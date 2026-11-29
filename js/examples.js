// Starter circuits: ready-made pedals to open and hear. Original layouts of
// classic, widely published circuit ideas, with generic names.
(function () {
  const W = (window.W = window.W || {});

  // parts: [type, name, x, y, rot, props, flip]; wires: [x1, y1, x2, y2]
  function make(name, power, parts, wires) {
    let id = 1;
    const doc = { version: 1, name, power, parts: [], wires: [], nextId: 0 };
    for (const [type, pname, x, y, rot = 0, props = {}, flip = false, labelFlip = false] of parts) {
      const def = W.PARTS[type];
      const full = {};
      for (const pr of def.props) full[pr.k] = pr.def;
      doc.parts.push({ id: 'p' + id++, type, name: pname, x, y, rot, flip, labelFlip, props: { ...full, ...props } });
    }
    for (const [x1, y1, x2, y2] of wires) doc.wires.push({ id: 'w' + id++, x1, y1, x2, y2 });
    doc.nextId = id;
    return doc;
  }
  W.makeDoc = make;

  W.STARTERS = [
    {
      name: 'Green overdrive (TS-style)',
      about: 'The classic mid-hump op-amp overdrive: soft clipping diodes in the feedback loop, a simple tone control and volume. Bare bones, nine-volt.',
      doc: () => make('Green overdrive', '9V', [
        ['input', 'J1', 100, 200],
        ['capacitor', 'C1', 140, 200, 0, { value: '47n' }],
        ['resistor', 'R1', 190, 230, 1, { value: '510k' }],
        ['tag', 'T1', 190, 260, 0, { tag: 'VREF' }],
        ['opamp', 'IC1', 250, 190, 0, { model: 'JRC4558' }],
        ['pot', 'VR1', 250, 140, 0, { value: '500k', taper: 'A (log)', pos: 0.5, knobName: 'Drive' }],
        ['resistor', 'R2', 310, 140, 0, { value: '51k' }, false, true],
        ['diode', 'D1', 280, 100, 0, { model: '1N914' }],
        ['diode', 'D2', 280, 60, 0, { model: '1N914' }, true],
        ['capacitor', 'C2', 280, 20, 0, { value: '51p' }],
        ['resistor', 'R3', 160, 150, 1, { value: '4k7' }],
        ['capacitor', 'C3', 160, 100, 1, { value: '47n' }],
        ['ground', 'G1', 160, 80, 2],
        ['resistor', 'R4', 370, 190, 0, { value: '1k' }],
        ['capacitor', 'C4', 400, 210, 1, { value: '220n' }],
        ['pot', 'VR2', 400, 260, 1, { value: '20k', taper: 'B (linear)', pos: 0.5, knobName: 'Tone' }],
        ['ground', 'G2', 400, 290],
        ['capacitor', 'C5', 440, 190, 0, { value: '1u' }],
        ['pot', 'VR3', 480, 220, 3, { value: '100k', taper: 'A (log)', pos: 0.6, knobName: 'Level' }],
        ['ground', 'G3', 480, 250],
        ['output', 'J2', 540, 270],
        ['rail', 'V1', 600, 60, 0, { rail: '+9' }],
        ['resistor', 'R5', 600, 90, 1, { value: '10k' }],
        ['resistor', 'R6', 600, 150, 1, { value: '10k' }],
        ['ground', 'G4', 600, 180],
        ['capacitor', 'C6', 640, 140, 1, { value: '47u', kind: 'Electrolytic (+ on left)' }],
        ['ground', 'G5', 640, 160],
        ['tag', 'T2', 650, 120, 0, { tag: 'VREF' }],
      ], [
        [100, 200, 120, 200], [160, 200, 220, 200],
        [220, 180, 220, 20], [340, 190, 340, 20],
        [220, 100, 260, 100], [300, 100, 340, 100],
        [220, 60, 260, 60], [300, 60, 340, 60],
        [220, 20, 260, 20], [300, 20, 340, 20],
        [250, 160, 280, 160], [280, 160, 280, 140],
        [280, 190, 340, 190],
        [220, 180, 160, 180],
        [400, 190, 420, 190],
        [380, 260, 380, 290], [380, 290, 400, 290],
        [460, 190, 480, 190], [500, 220, 500, 270], [500, 270, 540, 270],
        [600, 120, 640, 120], [640, 120, 650, 120],
      ]),
    },
    {
      name: 'Two-transistor fuzz',
      about: 'The classic two-transistor feedback fuzz, built with silicon NPN transistors. Fuzz sets the gain, Level sets the output.',
      doc: () => make('Two-transistor fuzz', '9V', [
        ['input', 'J1', 100, 200],
        ['capacitor', 'C1', 140, 200, 0, { value: '2.2u' }],
        ['npn', 'Q1', 200, 200, 0, { model: 'BC549C' }],
        ['ground', 'G1', 210, 220],
        ['resistor', 'R1', 210, 130, 1, { value: '33k' }],
        ['rail', 'V1', 210, 100, 0, { rail: '+9' }],
        ['npn', 'Q2', 260, 170, 0, { model: 'BC549C' }],
        ['resistor', 'R2', 270, 120, 1, { value: '470' }],
        ['resistor', 'R3', 270, 60, 1, { value: '6k2' }],
        ['rail', 'V2', 270, 30, 0, { rail: '+9' }],
        ['capacitor', 'C2', 310, 90, 0, { value: '10n' }],
        ['pot', 'VR1', 350, 120, 3, { value: '500k', taper: 'A (log)', pos: 0.6, knobName: 'Level' }],
        ['ground', 'G2', 350, 150],
        ['output', 'J2', 410, 170],
        ['pot', 'VR2', 270, 250, 3, { value: '1k', taper: 'B (linear)', pos: 0.8, knobName: 'Fuzz' }, false, true],
        ['ground', 'G3', 270, 280],
        ['capacitor', 'C3', 290, 270, 1, { value: '22u', kind: 'Electrolytic (+ on left)' }],
        ['ground', 'G4', 290, 290],
        ['resistor', 'R4', 240, 320, 0, { value: '100k' }],
      ], [
        [100, 200, 120, 200], [160, 200, 180, 200],
        [210, 160, 210, 180], [210, 170, 240, 170],
        [270, 90, 290, 90], [330, 90, 350, 90], [370, 120, 370, 170], [370, 170, 410, 170],
        [270, 190, 270, 220], [270, 190, 320, 190], [320, 190, 320, 320], [270, 320, 320, 320],
        [210, 320, 180, 320], [180, 320, 180, 200],
      ]),
    },
    {
      name: 'JFET booster',
      about: 'A single JFET gain stage: clean, warm boost with a level control.',
      doc: () => make('JFET booster', '9V', [
        ['input', 'J1', 100, 200],
        ['capacitor', 'C1', 140, 200, 0, { value: '100n' }],
        ['njf', 'Q1', 200, 200, 0, { model: 'J201' }],
        ['resistor', 'R1', 170, 230, 1, { value: '1M' }],
        ['ground', 'G1', 170, 260],
        ['resistor', 'R2', 210, 130, 1, { value: '6k8' }],
        ['rail', 'V1', 210, 100, 0, { rail: '+9' }],
        ['resistor', 'R3', 210, 250, 1, { value: '1k' }],
        ['ground', 'G2', 210, 280],
        ['capacitor', 'C2', 240, 240, 1, { value: '22u', kind: 'Electrolytic (+ on left)' }],
        ['ground', 'G3', 240, 260],
        ['capacitor', 'C3', 250, 170, 0, { value: '1u' }],
        ['pot', 'VR1', 290, 200, 3, { value: '100k', taper: 'A (log)', pos: 0.7, knobName: 'Level' }],
        ['ground', 'G4', 290, 230],
        ['output', 'J2', 330, 200],
      ], [
        [100, 200, 120, 200], [160, 200, 180, 200],
        [210, 160, 210, 180], [210, 220, 240, 220],
        [210, 170, 230, 170], [270, 170, 290, 170], [310, 200, 330, 200],
      ]),
    },
    {
      name: 'Transistor booster',
      about: 'One transistor, about 13 dB of clean boost. A good first circuit to explore.',
      doc: () => make('Transistor booster', '9V', [
        ['input', 'J1', 100, 200],
        ['capacitor', 'C1', 140, 200, 0, { value: '100n' }],
        ['npn', 'Q1', 200, 200, 0, { model: '2N3904' }],
        ['resistor', 'R1', 180, 140, 1, { value: '470k' }],
        ['rail', 'V1', 180, 110, 0, { rail: '+9' }],
        ['resistor', 'R2', 180, 260, 1, { value: '100k' }],
        ['ground', 'G1', 180, 290],
        ['resistor', 'R3', 210, 130, 1, { value: '4k7' }],
        ['rail', 'V2', 210, 100, 0, { rail: '+9' }],
        ['resistor', 'R4', 210, 270, 1, { value: '1k' }],
        ['ground', 'G2', 210, 300],
        ['capacitor', 'C2', 250, 170, 0, { value: '1u' }],
        ['output', 'J2', 290, 170],
      ], [
        [100, 200, 120, 200], [160, 200, 180, 200], [180, 170, 180, 200], [180, 200, 180, 230],
        [210, 160, 210, 180], [210, 220, 210, 240], [210, 170, 230, 170], [270, 170, 290, 170],
      ]),
    },
  ];
  W.EXAMPLES = W.STARTERS;
})();
