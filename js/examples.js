// Small example circuits to try the editor and simulator. Original layouts.
(function () {
  const W = (window.W = window.W || {});

  function make(name, power, parts, wires) {
    let id = 1;
    const doc = { version: 1, name, power, parts: [], wires: [], nextId: 0 };
    for (const [type, pname, x, y, rot = 0, props = {}, flip = false] of parts) {
      const def = W.PARTS[type];
      const full = {};
      for (const pr of def.props) full[pr.k] = pr.def;
      doc.parts.push({ id: 'p' + id++, type, name: pname, x, y, rot, flip, labelFlip: false, props: { ...full, ...props } });
    }
    for (const [x1, y1, x2, y2] of wires) doc.wires.push({ id: 'w' + id++, x1, y1, x2, y2 });
    doc.nextId = id;
    return doc;
  }

  W.EXAMPLES = [
    {
      name: 'Transistor booster',
      about: 'One transistor, about 15 dB of clean boost.',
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
    {
      name: 'Op-amp drive with clipping diodes',
      about: 'Non-inverting op-amp gain stage with diodes in the feedback loop.',
      doc: () => make('Op-amp drive', '9V', [
        ['input', 'J1', 100, 200],
        ['capacitor', 'C1', 140, 200, 0, { value: '100n' }],
        ['resistor', 'R1', 190, 230, 1, { value: '1M' }],
        ['tag', 'T1', 190, 260, 0, { tag: 'VREF' }],
        ['opamp', 'IC1', 250, 190, 0, { model: 'TL072' }],
        ['pot', 'VR1', 250, 140, 0, { value: '500k', taper: 'A (log)', pos: 0.5, knobName: 'Drive' }],
        ['diode', 'D1', 250, 100, 0, { model: '1N4148' }],
        ['diode', 'D2', 250, 60, 0, { model: '1N4148' }, true],
        ['resistor', 'R2', 160, 150, 1, { value: '4k7' }],
        ['capacitor', 'C2', 160, 100, 1, { value: '47n' }],
        ['ground', 'G1', 160, 80, 2],
        ['capacitor', 'C3', 320, 190, 0, { value: '1u' }],
        ['resistor', 'R3', 340, 220, 1, { value: '10k' }],
        ['ground', 'G2', 340, 250],
        ['output', 'J2', 370, 190],
        ['rail', 'V1', 450, 60, 0, { rail: '+9' }],
        ['resistor', 'R4', 450, 90, 1, { value: '10k' }],
        ['resistor', 'R5', 450, 150, 1, { value: '10k' }],
        ['ground', 'G3', 450, 180],
        ['capacitor', 'C4', 490, 140, 1, { value: '10u', kind: 'Electrolytic (+ on left)' }],
        ['ground', 'G4', 490, 160],
        ['tag', 'T2', 500, 120, 0, { tag: 'VREF' }],
      ], [
        [100, 200, 120, 200], [160, 200, 220, 200],
        [220, 180, 220, 60], [220, 100, 230, 100], [220, 60, 230, 60],
        [270, 100, 280, 100], [270, 60, 280, 60], [280, 140, 280, 60],
        [280, 140, 280, 190], [250, 160, 280, 160],
        [220, 180, 160, 180],
        [280, 190, 300, 190], [340, 190, 370, 190],
        [450, 120, 490, 120], [490, 120, 500, 120],
      ]),
    },
  ];
})();
