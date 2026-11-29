// Circuit blocks: finished stages to drop into a drawing. Each lists the
// connections it is meant to have ("nets") so a test can check the drawing.
// Net tokens: Part.pin, GND, rail name (e.g. +9), tag name (e.g. VREF).
(function () {
  const W = (window.W = window.W || {});
  const B = (id, group, name, about, parts, wires, nets) => ({ id, group, name, about, parts, wires, nets });
  const E = 'Electrolytic (+ on left)';

  W.BLOCKS = [
    // ---- input / output / power ----
    B('in-couple', 'Input & output', 'Input coupling', 'Blocks DC from the guitar and gives the input a defined DC level.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['resistor', 'R1', 40, 30, 1, { value: '1M' }], ['ground', 'G1', 40, 60]],
      [], ['C1.2 R1.1', 'R1.2 GND']),
    B('out-level', 'Input & output', 'Output level control', 'Output capacitor and a volume pot. Take the output from the pot’s wiper.',
      [['capacitor', 'C1', 20, 0, 0, { value: '1u' }], ['pot', 'VR1', 60, 30, 3, { value: '100k', taper: 'A (log)', pos: 0.7, knobName: 'Level' }], ['ground', 'G1', 60, 60]],
      [[40, 0, 60, 0]], ['C1.2 VR1.3', 'VR1.1 GND']),
    B('vref', 'Input & output', 'Half-supply bias (VREF)', 'Makes a steady half-supply voltage called VREF for biasing op-amps and buffers. Use net tags named VREF to connect to it.',
      [['rail', 'V1', 0, 0, 0, { rail: '+9' }], ['resistor', 'R1', 0, 30, 1, { value: '10k' }], ['resistor', 'R2', 0, 90, 1, { value: '10k' }], ['ground', 'G1', 0, 120],
        ['capacitor', 'C1', 40, 80, 1, { value: '47u', kind: E }], ['ground', 'G2', 40, 100], ['tag', 'T1', 50, 60, 0, { tag: 'VREF' }]],
      [[0, 60, 40, 60], [40, 60, 50, 60]], ['+9 R1.1', 'R1.2 R2.1 C1.1 VREF', 'R2.2 C1.2 GND']),
    B('led', 'Input & output', 'LED indicator', 'An on/off light with a current-limiting resistor (about 1.5 mA).',
      [['rail', 'V1', 0, 0, 0, { rail: '+9' }], ['resistor', 'R1', 0, 30, 1, { value: '4k7' }], ['diode', 'D1', 0, 80, 1, { model: 'LED (red)' }], ['ground', 'G1', 0, 100]],
      [], ['+9 R1.1', 'R1.2 D1.a', 'D1.k GND']),
    // ---- buffers ----
    B('buf-bjt', 'Buffers', 'Transistor buffer', 'Emitter follower: high input impedance, low output impedance, no gain. Needs the VREF block.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['npn', 'Q1', 60, 0, 0, { model: '2N3904' }], ['resistor', 'R1', 40, 30, 1, { value: '1M' }], ['tag', 'T1', 40, 60, 0, { tag: 'VREF' }],
        ['rail', 'V1', 70, -20, 0, { rail: '+9' }], ['resistor', 'R2', 70, 50, 1, { value: '10k' }], ['ground', 'G1', 70, 80], ['capacitor', 'C2', 110, 20, 0, { value: '1u' }]],
      [[70, 20, 90, 20]], ['C1.2 Q1.b R1.1', 'R1.2 VREF', 'Q1.c +9', 'Q1.e R2.1 C2.1', 'R2.2 GND']),
    B('buf-jfet', 'Buffers', 'JFET buffer', 'Source follower with a JFET: very high input impedance. Needs the VREF block.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['njf', 'Q1', 60, 0, 0, { model: 'J201' }], ['resistor', 'R1', 40, 30, 1, { value: '1M' }], ['tag', 'T1', 40, 60, 0, { tag: 'VREF' }],
        ['rail', 'V1', 70, -20, 0, { rail: '+9' }], ['resistor', 'R2', 70, 50, 1, { value: '10k' }], ['ground', 'G1', 70, 80], ['capacitor', 'C2', 110, 20, 0, { value: '1u' }]],
      [[70, 20, 90, 20]], ['C1.2 Q1.g R1.1', 'R1.2 VREF', 'Q1.d +9', 'Q1.s R2.1 C2.1', 'R2.2 GND']),
    B('buf-opamp', 'Buffers', 'Op-amp buffer', 'Unity-gain op-amp buffer. Needs the VREF block.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['opamp', 'IC1', 90, -10, 0, { model: 'TL072' }], ['resistor', 'R1', 50, 30, 1, { value: '1M' }], ['tag', 'T1', 50, 60, 0, { tag: 'VREF' }]],
      [[40, 0, 60, 0], [120, -10, 120, -40], [120, -40, 60, -40], [60, -40, 60, -20]],
      ['C1.2 R1.1 IC1.+', 'R1.2 VREF', 'IC1.o IC1.-']),
    // ---- gain stages ----
    B('gain-noninv', 'Gain stages', 'Op-amp gain stage', 'Non-inverting gain of 1 + Rf/Rg (11× as drawn). Swap Rf for a pot to make a gain knob. Needs the VREF block.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['opamp', 'IC1', 90, -10, 0, { model: 'TL072' }], ['resistor', 'R1', 50, 30, 1, { value: '1M' }], ['tag', 'T1', 50, 60, 0, { tag: 'VREF' }],
        ['resistor', 'R2', 90, -50, 0, { value: '100k' }], ['resistor', 'R3', 30, -50, 1, { value: '10k' }], ['capacitor', 'C2', 30, -100, 1, { value: '10u', kind: E }], ['ground', 'G1', 30, -120, 2]],
      [[40, 0, 60, 0], [60, -20, 60, -50], [120, -10, 120, -50], [60, -20, 30, -20]],
      ['C1.2 R1.1 IC1.+', 'R1.2 VREF', 'IC1.- R2.1 R3.2', 'IC1.o R2.2', 'R3.1 C2.2', 'C2.1 GND']),
    B('gain-inv', 'Gain stages', 'Inverting op-amp stage', 'Inverting gain of Rf/Rin (10× as drawn). Needs the VREF block.',
      [['capacitor', 'C1', -20, -20, 0, { value: '100n' }], ['resistor', 'R1', 30, -20, 0, { value: '10k' }], ['opamp', 'IC1', 90, -10, 0, { model: 'TL072' }],
        ['tag', 'T1', 60, 30, 0, { tag: 'VREF' }], ['resistor', 'R2', 90, -50, 0, { value: '100k' }]],
      [[60, 0, 60, 30], [60, -20, 60, -50], [120, -10, 120, -50]],
      ['C1.2 R1.1', 'R1.2 IC1.- R2.1', 'IC1.+ VREF', 'IC1.o R2.2']),
    B('gain-bjt', 'Gain stages', 'Transistor gain stage', 'Common-emitter stage, about 4.5× (13 dB). Gain is roughly R3 ÷ R4.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['npn', 'Q1', 80, 0, 0, { model: '2N3904' }], ['resistor', 'R1', 60, -60, 1, { value: '470k' }], ['rail', 'V1', 60, -90, 0, { rail: '+9' }],
        ['resistor', 'R2', 60, 60, 1, { value: '100k' }], ['ground', 'G1', 60, 90], ['resistor', 'R3', 90, -70, 1, { value: '4k7' }], ['rail', 'V2', 90, -100, 0, { rail: '+9' }],
        ['resistor', 'R4', 90, 70, 1, { value: '1k' }], ['ground', 'G2', 90, 100], ['capacitor', 'C2', 130, -30, 0, { value: '1u' }]],
      [[40, 0, 60, 0], [60, -30, 60, 0], [60, 0, 60, 30], [90, -40, 90, -20], [90, 20, 90, 40], [90, -30, 110, -30]],
      ['C1.2 Q1.b R1.2 R2.1', 'R1.1 R3.1 +9', 'R3.2 Q1.c C2.1', 'Q1.e R4.1', 'R2.2 R4.2 GND']),
    B('gain-jfet', 'Gain stages', 'JFET gain stage', 'Common-source JFET stage, about 10× with the source capacitor.',
      [['capacitor', 'C1', 20, 0, 0, { value: '100n' }], ['njf', 'Q1', 80, 0, 0, { model: 'J201' }], ['resistor', 'R1', 50, 30, 1, { value: '1M' }], ['ground', 'G1', 50, 60],
        ['resistor', 'R2', 90, -70, 1, { value: '6k8' }], ['rail', 'V1', 90, -100, 0, { rail: '+9' }], ['resistor', 'R3', 90, 50, 1, { value: '1k' }], ['ground', 'G2', 90, 80],
        ['capacitor', 'C2', 120, 40, 1, { value: '22u', kind: E }], ['ground', 'G3', 120, 60], ['capacitor', 'C3', 130, -30, 0, { value: '1u' }]],
      [[40, 0, 60, 0], [90, -40, 90, -20], [90, 20, 120, 20], [90, -30, 110, -30]],
      ['C1.2 R1.1 Q1.g', 'R1.2 R3.2 C2.2 GND', 'R2.1 +9', 'R2.2 Q1.d C3.1', 'Q1.s R3.1 C2.1']),
    B('fuzz-core', 'Gain stages', 'Two-transistor fuzz', 'The classic feedback fuzz pair. The pot sets how much fuzz.',
      [['capacitor', 'C1', 20, 0, 0, { value: '2.2u' }], ['npn', 'Q1', 80, 0, 0, { model: 'BC549C' }], ['ground', 'G1', 90, 20], ['resistor', 'R1', 90, -70, 1, { value: '33k' }],
        ['rail', 'V1', 90, -100, 0, { rail: '+9' }], ['npn', 'Q2', 140, -30, 0, { model: 'BC549C' }], ['resistor', 'R2', 150, -80, 1, { value: '470' }], ['resistor', 'R3', 150, -140, 1, { value: '6k2' }],
        ['rail', 'V2', 150, -170, 0, { rail: '+9' }], ['capacitor', 'C2', 190, -110, 0, { value: '10n' }], ['pot', 'VR1', 150, 20, 3, { value: '1k', taper: 'B (linear)', pos: 0.8, knobName: 'Fuzz' }],
        ['ground', 'G2', 150, 50], ['capacitor', 'C3', 170, 40, 1, { value: '22u', kind: E }], ['ground', 'G3', 170, 60], ['resistor', 'R4', 120, 100, 0, { value: '100k' }]],
      [[40, 0, 60, 0], [90, -40, 90, -20], [90, -30, 120, -30], [150, -110, 170, -110], [150, -10, 180, -10], [180, -10, 180, 100], [150, 100, 180, 100], [90, 100, 60, 100], [60, 100, 60, 0]],
      ['C1.2 Q1.b R4.1', 'Q1.e VR1.1 C3.2 GND', 'Q1.c R1.2 Q2.b', 'R1.1 R3.1 +9', 'Q2.c R2.2', 'R2.1 R3.2 C2.1', 'Q2.e VR1.3 R4.2', 'VR1.2 C3.1']),
    // ---- clipping ----
    B('clip-si', 'Clipping', 'Silicon clipping diodes', 'Two diodes to ground: hard, bright clipping at about ±0.6 V.',
      [['resistor', 'R1', -30, 0, 0, { value: '1k' }], ['diode', 'D1', 0, 20, 1, { model: '1N4148' }], ['diode', 'D2', 30, 20, 3, { model: '1N4148' }], ['ground', 'G1', 0, 40]],
      [[0, 0, 30, 0], [0, 40, 30, 40]], ['R1.2 D1.a D2.k', 'D1.k D2.a GND']),
    B('clip-led', 'Clipping', 'LED clipping', 'Two LEDs to ground: louder, more open clipping at about ±1.8 V.',
      [['resistor', 'R1', -30, 0, 0, { value: '1k' }], ['diode', 'D1', 0, 20, 1, { model: 'LED (red)' }], ['diode', 'D2', 30, 20, 3, { model: 'LED (red)' }], ['ground', 'G1', 0, 40]],
      [[0, 0, 30, 0], [0, 40, 30, 40]], ['R1.2 D1.a D2.k', 'D1.k D2.a GND']),
    B('clip-ge', 'Clipping', 'Germanium clipping', 'Two germanium diodes: soft, early clipping at about ±0.3 V.',
      [['resistor', 'R1', -30, 0, 0, { value: '1k' }], ['diode', 'D1', 0, 20, 1, { model: '1N34A (germanium)' }], ['diode', 'D2', 30, 20, 3, { model: '1N34A (germanium)' }], ['ground', 'G1', 0, 40]],
      [[0, 0, 30, 0], [0, 40, 30, 40]], ['R1.2 D1.a D2.k', 'D1.k D2.a GND']),
    B('clip-asym', 'Clipping', 'Asymmetric clipping', 'One diode one way, two the other: uneven clipping that adds even harmonics.',
      [['resistor', 'R1', -30, 0, 0, { value: '1k' }], ['diode', 'D1', 0, 20, 1, { model: '1N4148' }], ['ground', 'G1', 0, 40],
        ['diode', 'D2', 30, 20, 3, { model: '1N4148' }], ['diode', 'D3', 30, 60, 3, { model: '1N4148' }], ['ground', 'G2', 30, 80]],
      [[0, 0, 30, 0]], ['R1.2 D1.a D2.k', 'D2.a D3.k', 'D1.k D3.a GND']),
    // ---- tone ----
    B('tone-cut', 'Tone', 'Treble-cut tone control', 'A resistor and capacitor to ground through a pot. Turn up for brighter.',
      [['resistor', 'R1', 30, 0, 0, { value: '1k' }], ['capacitor', 'C1', 60, 20, 1, { value: '100n' }], ['pot', 'VR1', 60, 70, 1, { value: '25k', taper: 'B (linear)', pos: 0.5, knobName: 'Tone' }], ['ground', 'G1', 60, 100]],
      [[40, 70, 40, 100], [40, 100, 60, 100]], ['R1.2 C1.1', 'C1.2 VR1.1', 'VR1.2 VR1.3 GND']),
    B('bass-cut', 'Tone', 'Bass cut', 'A small series capacitor with a resistor to ground removes low end (about 70 Hz as drawn).',
      [['capacitor', 'C1', 20, 0, 0, { value: '22n' }], ['resistor', 'R1', 40, 30, 1, { value: '100k' }], ['ground', 'G1', 40, 60]],
      [], ['C1.2 R1.1', 'R1.2 GND']),
    B('tone-tilt', 'Tone', 'Bass/treble blend tone', 'A low-pass and a high-pass path blended by one pot, as used in many fuzz pedals.',
      [['resistor', 'R1', 30, 0, 0, { value: '22k' }], ['capacitor', 'C1', 60, 20, 1, { value: '10n' }], ['ground', 'G1', 60, 40],
        ['capacitor', 'C2', 20, 80, 0, { value: '4n7' }], ['resistor', 'R2', 40, 110, 1, { value: '22k' }], ['ground', 'G2', 40, 140],
        ['pot', 'VR1', 100, 40, 3, { value: '100k', taper: 'B (linear)', pos: 0.5, knobName: 'Tone' }]],
      [[0, 0, 0, 80], [60, 0, 100, 0], [100, 0, 100, 10], [40, 80, 100, 80], [100, 80, 100, 70]],
      ['R1.1 C2.1', 'R1.2 C1.1 VR1.3', 'C2.2 R2.1 VR1.1', 'C1.2 R2.2 GND']),
  ];

  // Connectivity of a fragment as sets of tokens, for checking.
  W.fragmentNets = function (frag) {
    const doc = W.makeDoc('check', '9V', frag.parts, frag.wires);
    const conn = W.connect(doc);
    const nets = [];
    for (const n of conn.nets) {
      const t = new Set();
      for (const { part, pin } of n.pins) {
        if (part.type === 'ground') t.add('GND');
        else if (part.type === 'rail') t.add(part.props.rail);
        else if (part.type === 'tag') t.add(part.props.tag);
        else t.add(part.name + '.' + pin.n);
      }
      if (t.size > 1) nets.push([...t].sort().join(' '));
    }
    return nets.sort();
  };
})();
