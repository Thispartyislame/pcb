// Circuit calculators. Each takes values typed like the editor ("4k7", "100n")
// and returns result rows; resistor/capacitor results can be sent to a selected part.
(function () {
  const W = (window.W = window.W || {});
  const P = W.parseValue;
  const TAU = 2 * Math.PI;

  const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
  const E6C = [1.0, 1.5, 2.2, 3.3, 4.7, 6.8]; // common capacitor values
  function nearest(v, series) {
    if (!(v > 0) || !isFinite(v)) return NaN;
    const dec = Math.pow(10, Math.floor(Math.log10(v)));
    let best = NaN, bd = Infinity;
    for (const d of [dec / 10, dec, dec * 10]) for (const m of series) {
      const c = +(m * d).toPrecision(3);
      const e = Math.abs(Math.log(c / v));
      if (e < bd) { bd = e; best = c; }
    }
    return best;
  }
  W.nearestStd = nearest;
  const dB = (r) => 20 * Math.log10(r);

  const R = (label, v, note) => ({ label, v, unit: 'Ω', kind: 'resistor', note });
  const C = (label, v, note) => ({ label, v, unit: 'F', kind: 'capacitor', note });
  const N = (label, v, unit = '', note) => ({ label, v, unit, note });
  const T = (label, text) => ({ label, text });

  W.CALCS = [
    {
      id: 'divider', name: 'Voltage divider', blurb: 'Two resistors in series from a voltage to ground.',
      inputs: [['vin', 'Input voltage', '9', 'V'], ['r1', 'Top resistor (R1)', '10k', 'Ω'], ['r2', 'Bottom resistor (R2)', '10k', 'Ω']],
      run: (v) => {
        const out = v.vin * v.r2 / (v.r1 + v.r2);
        return [N('Output voltage', out, 'V'), N('Current through the pair', v.vin / (v.r1 + v.r2), 'A'),
          R('Output impedance (R1 ∥ R2)', v.r1 * v.r2 / (v.r1 + v.r2))];
      },
    },
    {
      id: 'rcfilter', name: 'RC filter cutoff', blurb: 'Corner frequency of a resistor–capacitor low-pass or high-pass filter (−3 dB point).',
      inputs: [['r', 'Resistor', '10k', 'Ω'], ['c', 'Capacitor', '100n', 'F']],
      run: (v) => [N('Cutoff frequency', 1 / (TAU * v.r * v.c), 'Hz')],
    },
    {
      id: 'rcsolve', name: 'Capacitor for a cutoff', blurb: 'Pick the capacitor that puts an RC filter’s corner at the frequency you want.',
      inputs: [['f', 'Wanted cutoff', '720', 'Hz'], ['r', 'Resistor', '4k7', 'Ω']],
      run: (v) => {
        const c = 1 / (TAU * v.r * v.f), cs = nearest(c, E6C);
        return [C('Exact capacitor', c), C('Nearest common value', cs), N('Cutoff with that value', 1 / (TAU * v.r * cs), 'Hz')];
      },
    },
    {
      id: 'noninv', name: 'Op-amp gain (non-inverting)', blurb: 'Gain = 1 + Rf / Rg. Rf goes from output to − input, Rg from − input to ground (or Vref).',
      inputs: [['rf', 'Feedback resistor (Rf)', '100k', 'Ω'], ['rg', 'Resistor to ground (Rg)', '4k7', 'Ω'], ['cg', 'Capacitor in series with Rg (optional)', '', 'F']],
      run: (v) => {
        const gn = 1 + v.rf / v.rg;
        const rows = [N('Gain', gn, '×'), N('Gain in dB', dB(gn), 'dB')];
        if (v.cg > 0) rows.push(N('Bass rolls off below', 1 / (TAU * v.rg * v.cg), 'Hz', 'Below this the gain falls toward 1×.'));
        return rows;
      },
    },
    {
      id: 'inv', name: 'Op-amp gain (inverting)', blurb: 'Gain = −Rf / Rin. The signal comes in through Rin to the − input.',
      inputs: [['rf', 'Feedback resistor (Rf)', '100k', 'Ω'], ['rin', 'Input resistor (Rin)', '10k', 'Ω']],
      run: (v) => [N('Gain', -v.rf / v.rin, '×'), N('Gain in dB', dB(v.rf / v.rin), 'dB'), R('Input impedance', v.rin)],
    },
    {
      id: 'led', name: 'LED resistor', blurb: 'Series resistor for an indicator LED.',
      inputs: [['vs', 'Supply voltage', '9', 'V'], ['vf', 'LED forward voltage', '2', 'V'], ['i', 'LED current', '2m', 'A']],
      run: (v) => {
        const r = (v.vs - v.vf) / v.i, rs = nearest(r, E12);
        return [R('Exact resistor', r), R('Nearest standard value', rs), N('Current with that value', (v.vs - v.vf) / rs, 'A'),
          N('Power in the resistor', (v.vs - v.vf) ** 2 / rs, 'W'), T('Tip', 'Modern LEDs are bright at 1–3 mA; 4k7 on 9 V is a common choice.')];
      },
    },
    {
      id: 'ohm', name: "Ohm's law", blurb: 'Fill in any two of voltage, current and resistance; leave the third blank.',
      inputs: [['v', 'Voltage', '9', 'V'], ['i', 'Current', '', 'A'], ['r', 'Resistance', '1k', 'Ω']],
      run: (v) => {
        let { v: V, i: I, r: Rr } = v;
        if (!(V > 0) && I > 0 && Rr > 0) V = I * Rr;
        else if (!(I > 0) && V > 0 && Rr > 0) I = V / Rr;
        else if (!(Rr > 0) && V > 0 && I > 0) Rr = V / I;
        return [N('Voltage', V, 'V'), N('Current', I, 'A'), R('Resistance', Rr), N('Power', V * I, 'W')];
      },
    },
    {
      id: 'rcomb', name: 'Resistors in series / parallel', blurb: 'Combine up to four resistors (leave unused boxes blank).',
      inputs: [['a', 'R a', '10k', 'Ω'], ['b', 'R b', '10k', 'Ω'], ['c', 'R c', '', 'Ω'], ['d', 'R d', '', 'Ω']],
      run: (v) => {
        const xs = [v.a, v.b, v.c, v.d].filter((x) => x > 0);
        return [R('In series', xs.reduce((s, x) => s + x, 0)), R('In parallel', 1 / xs.reduce((s, x) => s + 1 / x, 0))];
      },
    },
    {
      id: 'ccomb', name: 'Capacitors in series / parallel', blurb: 'Combine up to four capacitors (leave unused boxes blank).',
      inputs: [['a', 'C a', '100n', 'F'], ['b', 'C b', '100n', 'F'], ['c', 'C c', '', 'F'], ['d', 'C d', '', 'F']],
      run: (v) => {
        const xs = [v.a, v.b, v.c, v.d].filter((x) => x > 0);
        return [C('In parallel', xs.reduce((s, x) => s + x, 0)), C('In series', 1 / xs.reduce((s, x) => s + 1 / x, 0))];
      },
    },
    {
      id: 'bjt', name: 'Transistor bias (common emitter)', blurb: 'Voltage-divider bias: R1 from supply to base, R2 base to ground, Rc to collector, Re emitter to ground.',
      inputs: [['vcc', 'Supply', '9', 'V'], ['r1', 'R1 (to supply)', '470k', 'Ω'], ['r2', 'R2 (to ground)', '100k', 'Ω'], ['rc', 'Collector resistor', '4k7', 'Ω'], ['re', 'Emitter resistor', '1k', 'Ω'], ['beta', 'Transistor gain (hFE)', '300', '']],
      run: (v) => {
        const vth = v.vcc * v.r2 / (v.r1 + v.r2), rth = v.r1 * v.r2 / (v.r1 + v.r2);
        const ie = Math.max(0, (vth - 0.65) / (v.re + rth / (v.beta + 1)));
        const ic = ie * v.beta / (v.beta + 1);
        const vb = 0.65 + ie * v.re, vc = v.vcc - ic * v.rc;
        const rows = [N('Base voltage', vb, 'V'), N('Emitter voltage', ie * v.re, 'V'), N('Collector current', ic, 'A'), N('Collector voltage', vc, 'V'),
          N('Gain (approx., Re not bypassed)', v.rc / (v.re + 0.026 / Math.max(ic, 1e-9)), '×')];
        if (vc < ie * v.re + 0.3) rows.push(T('Warning', 'The transistor is saturated. Use a smaller collector resistor or less base current.'));
        else if (Math.abs(vc - (v.vcc + ie * v.re) / 2) > v.vcc * 0.15) rows.push(T('Tip', `For the most headroom the collector should sit near ${W.formatVolts((v.vcc + ie * v.re) / 2)}.`));
        return rows;
      },
    },
    {
      id: 'jfet', name: 'JFET self-bias', blurb: 'Source resistor for a JFET gain stage (gate to ground through a large resistor).',
      inputs: [['idss', 'IDSS (from datasheet or tester)', '1m', 'A'], ['vp', 'Pinch-off voltage (negative)', '-0.8', 'V'], ['id', 'Wanted drain current', '0.4m', 'A'], ['vdd', 'Supply', '9', 'V']],
      run: (v) => {
        const vp = -Math.abs(v.vp);
        if (v.id >= v.idss) return [T('Problem', 'The wanted current must be less than IDSS.')];
        const vgs = vp * (1 - Math.sqrt(v.id / v.idss));
        const rs = -vgs / v.id, rd = (v.vdd - (v.vdd + -vgs) / 2) / v.id;
        return [N('Gate–source voltage', vgs, 'V'), R('Source resistor', rs), R('Nearest standard', nearest(rs, E12)),
          R('Drain resistor for mid-swing', rd), R('Nearest standard', nearest(rd, E12))];
      },
    },
    {
      id: 'db', name: 'dB ↔ ratio', blurb: 'Convert between a voltage ratio and decibels.',
      inputs: [['ratio', 'Voltage ratio (leave blank to use dB)', '2', '×'], ['db', 'Decibels', '', 'dB']],
      run: (v) => (v.ratio > 0 ? [N('Decibels', dB(v.ratio), 'dB')] : [N('Voltage ratio', Math.pow(10, v.db / 20), '×'), N('Power ratio', Math.pow(10, v.db / 10), '×')]),
      allowNeg: true,
    },
    {
      id: 'pot', name: 'Pot taper', blurb: 'Resistance between the wiper and each end at a knob position.',
      inputs: [['r', 'Pot value', '100k', 'Ω'], ['pos', 'Knob position (0–100 %)', '50', '%']],
      run: (v) => ['A (log)', 'B (linear)', 'C (reverse log)'].flatMap((t) => {
        const f = W.taper(t, v.pos / 100);
        return [T(t, `lug 1 to wiper ${W.formatValue(v.r * f, 'Ω')} · wiper to lug 3 ${W.formatValue(v.r * (1 - f), 'Ω')}`)];
      }),
    },
    {
      id: 'std', name: 'Nearest standard value', blurb: 'Round a calculated value to parts you can buy.',
      inputs: [['x', 'Value', '5k3', '']],
      run: (v) => [N('E12 (resistors, 10 %)', nearest(v.x, E12)), N('E24 (resistors, 5 %)', nearest(v.x, E24)), N('Common capacitor values', nearest(v.x, E6C))],
    },
    {
      id: 'lfo', name: 'Op-amp LFO speed', blurb: 'Triangle/square LFO built from an integrator and a comparator (common in tremolo and phaser pedals).',
      inputs: [['r', 'Integrator resistor (incl. speed pot)', '100k', 'Ω'], ['c', 'Integrator capacitor', '1u', 'F'], ['r1', 'Comparator input resistor', '10k', 'Ω'], ['r2', 'Comparator feedback resistor', '22k', 'Ω']],
      run: (v) => [N('LFO frequency', v.r2 / (4 * v.r * v.c * v.r1), 'Hz'), N('Period', 4 * v.r * v.c * v.r1 / v.r2, 's')],
    },
    {
      id: 'impedance', name: 'Capacitor impedance', blurb: 'How much a capacitor resists a signal at a given frequency.',
      inputs: [['c', 'Capacitor', '100n', 'F'], ['f', 'Frequency', '1k', 'Hz']],
      run: (v) => [R('Impedance', 1 / (TAU * v.f * v.c))],
    },
    {
      id: 'tonestack', name: 'Treble-bleed / tone control corner', blurb: 'Corner frequency of a simple tone control (resistor + capacitor to ground) with the pot setting.',
      inputs: [['rs', 'Series resistor', '1k', 'Ω'], ['pot', 'Tone pot', '25k', 'Ω'], ['pos', 'Knob (0–100 %)', '50', '%'], ['c', 'Capacitor', '220n', 'F']],
      run: (v) => {
        const rr = v.rs + v.pot * (1 - v.pos / 100);
        return [N('Corner frequency', 1 / (TAU * rr * v.c), 'Hz'), N('Fully bright (knob max)', 1 / (TAU * v.rs * v.c), 'Hz'), N('Fully dark (knob min)', 1 / (TAU * (v.rs + v.pot) * v.c), 'Hz')];
      },
    },
  ];

  W.calcFormat = function (row) {
    if (row.text != null) return row.text;
    if (!isFinite(row.v)) return '—';
    if (row.unit === 'V') return W.formatVolts(row.v);
    if (row.unit === 'A') return W.formatAmps(row.v);
    if (row.unit === 'W') return W.formatWatts(row.v);
    if (row.unit === 'dB') return (row.v >= 0 ? '+' : '') + row.v.toFixed(1) + ' dB';
    if (row.unit === '×') return (Math.abs(row.v) >= 100 ? row.v.toFixed(0) : row.v.toFixed(2)) + '×';
    if (row.unit === 'Hz' && row.v < 10) return row.v.toFixed(2) + ' Hz';
    if (row.unit === 's') return row.v < 1 ? (row.v * 1000).toFixed(0) + ' ms' : row.v.toFixed(2) + ' s';
    return W.formatValue(row.v, row.unit);
  };

  // parse a calculator's inputs (blank -> NaN)
  W.calcValues = function (calc, raw) {
    const out = {};
    for (const [k] of calc.inputs) out[k] = String(raw[k] ?? '').trim() === '' ? NaN : P(raw[k]);
    return out;
  };
})();
