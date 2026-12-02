// four JFET all-pass stages swept by an LFO, mixed with the dry signal
const stages = [];
const nets = [
  ['J1.o', 'C1.1'], ['C1.2', 'R1.1', 'IC1.+'], ['R1.2', '#VREF'],
  ['IC1.-', 'IC1.o', 'R31.1', 'C11.1', 'R20.1'],
];
for (let k = 1; k <= 4; k++) {
  const x = 190 + k * 150;
  stages.push(
    ['resistor', `R${30 + k}`, x - 40, 150, 0, { value: '10k' }],
    ['resistor', `R${40 + k}`, x + 30, 110, 0, { value: '10k' }],
    ['opamp', `IC${k + 1}`, x + 30, 170, 0, { model: 'TL072' }],
    ['capacitor', `C${10 + k}`, x - 50, 230, 0, { value: '100n' }],
    ['njf', `Q${k}`, x, 280, 0, { model: 'J201' }],
    ['resistor', `R${50 + k}`, x - 50, 330, 1, { value: '470k' }],
    // half the drain signal on the gate (R6x = R5x) cancels the JFET's square-law bend: without it the
    // drain swing modulates the JFET's resistance and the phaser distorts
    ['resistor', `R${60 + k}`, x + 50, 330, 1, { value: '470k' }],
  );
  const next = k < 4 ? [`R${31 + k}.1`, `C${11 + k}.1`] : ['R21.1'];
  nets.push(
    [`R${30 + k}.2`, `IC${k + 1}.-`, `R${40 + k}.1`], [`R${40 + k}.2`, `IC${k + 1}.o`, ...next],
    [`C${10 + k}.2`, `IC${k + 1}.+`, `Q${k}.d`, `R${60 + k}.1`], [`Q${k}.s`, '#VREF'], [`Q${k}.g`, `R${50 + k}.1`, `R${60 + k}.2`], [`R${50 + k}.2`, '#GATE'],
  );
}
module.exports = {
  name: 'Four-stage phaser', power: '9V', tagNames: { 23: 'WET' },
  parts: [
    ['input', 'J1', 40, 200],
    ['capacitor', 'C1', 90, 200, 0, { value: '100n' }],
    ['resistor', 'R1', 130, 260, 1, { value: '1M' }],
    ['opamp', 'IC1', 210, 210, 0, { model: 'TL072' }],
    ...stages,
    ['resistor', 'R20', 870, 60, 0, { value: '10k' }],
    ['resistor', 'R21', 870, 170, 0, { value: '10k' }],
    // R22 half of R20/R21: dry + wet add up to about unity gain, not 2x
    ['resistor', 'R22', 960, 110, 0, { value: '4k7' }],
    ['opamp', 'IC6', 960, 180, 0, { model: 'TL072' }],
    ['capacitor', 'C4', 1040, 180, 0, { value: '1u' }],
    ['resistor', 'R11', 1080, 240, 1, { value: '100k' }],
    ['output', 'J2', 1140, 180],
    // LFO
    ['capacitor', 'C5', 300, 460, 0, { value: '2.2u' }],
    ['opamp', 'IC7', 300, 520, 0, { model: 'TL072' }],
    ['resistor', 'R12', 140, 510, 0, { value: '47k' }],
    // Speed: pin 2 to pin 3 is the active part (shrinks as the knob turns up = faster), reverse-log taper
    ['pot', 'VR1', 220, 460, 0, { value: '500k', taper: 'C (reverse log)', pos: 0.45, knobName: 'Speed' }, true],
    ['resistor', 'R5', 420, 550, 0, { value: '10k' }],
    ['opamp', 'IC8', 520, 540, 0, { model: 'TL072' }],
    ['resistor', 'R6', 520, 610, 0, { value: '22k' }],
    // LFO to the JFET gates: GATE swings about 3.0 to 3.7 V (with the drain feed the gates sit halfway
    // between GATE and VREF). The divider returns to ground and +9 V, NOT to VREF: LFO current
    // into VREF wobbles it, and that wobble comes out as a thump at the LFO rate
    ['resistor', 'R13', 640, 460, 0, { value: '27k' }],
    ['resistor', 'R14', 720, 520, 1, { value: '24k' }],
    ['resistor', 'R17', 780, 420, 1, { value: '47k' }],
    ['capacitor', 'C8', 840, 510, 1, { value: '100n' }],
    ['resistor', 'R15', 1200, 100, 1, { value: '10k' }],
    ['resistor', 'R16', 1200, 180, 1, { value: '10k' }],
    ['capacitor', 'C6', 1250, 170, 1, { value: '47u', kind: 'Electrolytic (+ on left)' }],
  ],
  nets: [
    ...nets,
    ['R20.2', 'R21.2', 'IC6.-', 'R22.1'], ['R22.2', 'IC6.o', 'C4.1'], ['IC6.+', '#VREF'],
    ['C4.2', 'R11.1', 'J2.i'], ['R11.2', '#GND'],
    ['IC7.-', 'C5.1', 'VR1.1', 'VR1.2'], ['C5.2', 'IC7.o', 'R5.1', 'R13.1'], ['IC7.+', '#VREF'],
    ['VR1.3', 'R12.2'], ['R12.1', 'IC8.o', 'R6.2'],
    ['R5.2', 'R6.1', 'IC8.+'], ['IC8.-', '#VREF'],
    ['R13.2', 'R14.1', 'R17.2', 'C8.1', '#GATE'], ['R14.2', '#GND'], ['R17.1', '#+9'], ['C8.2', '#GND'],
    ['R15.1', '#+9'], ['R15.2', 'R16.1', 'C6.1', '#VREF'], ['R16.2', '#GND'], ['C6.2', '#GND'],
  ],
};
