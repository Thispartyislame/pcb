// Value parsing and formatting. Pedal convention: "M" is mega, "m" is milli,
// and a letter can stand in for the decimal point ("4k7", "2M2", "4R7", "2n2").
(function () {
  const W = (window.W = window.W || {});

  const MULT = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, R: 1, r: 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

  W.parseValue = function (input) {
    if (typeof input === 'number') return input;
    let s = String(input || '').trim().replace(/\s+/g, '');
    if (!s) return NaN;
    s = s.replace(/(ohms?|Ω|F|H|V|A|Hz)$/i, (m) => (/^hz$/i.test(m) ? '' : '')); // drop units
    s = s.replace(/meg$/i, 'M');
    // "4k7" style: letter as decimal point
    let m = s.match(/^(\d+)([pnuµmRrkKMG])(\d+)$/);
    if (m) return parseFloat(m[1] + '.' + m[3]) * MULT[m[2]];
    m = s.match(/^([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)([pnuµmRrkKMG])?$/);
    if (!m) return NaN;
    return parseFloat(m[1]) * (m[2] ? MULT[m[2]] : 1);
  };

  const PREFIX = [
    [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
  ];

  // 4700 -> "4.7k", 1e-7 -> "100n"
  W.formatValue = function (n, unit = '') {
    if (!isFinite(n)) return '—';
    if (n === 0) return '0' + unit;
    const a = Math.abs(n);
    for (const [f, p] of PREFIX) {
      if (a >= f * 0.9995) {
        let v = n / f;
        let t = Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
        if (t.includes('.')) t = t.replace(/\.?0+$/, '');
        return t + p + unit;
      }
    }
    return n.toExponential(2) + unit;
  };

  W.formatVolts = function (v) {
    if (!isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a < 0.0005) return '0 V';
    if (a < 1) return (v * 1000).toFixed(0) + ' mV';
    return v.toFixed(2) + ' V';
  };

  W.formatAmps = function (i) {
    if (!isFinite(i)) return '—';
    const a = Math.abs(i);
    if (a < 1e-9) return '0 A';
    if (a < 1e-6) return (i * 1e9).toFixed(0) + ' nA';
    if (a < 1e-3) return (i * 1e6).toFixed(a < 1e-5 ? 1 : 0) + ' µA';
    if (a < 1) return (i * 1e3).toFixed(a < 1e-2 ? 2 : 1) + ' mA';
    if (a > 1000) return 'over 1000 A (a dead short)';
    return i.toFixed(2) + ' A';
  };

  W.formatWatts = function (p) {
    const a = Math.abs(p);
    if (a < 1e-3) return (p * 1e6).toFixed(0) + ' µW';
    if (a < 1) return (p * 1e3).toFixed(0) + ' mW';
    return p.toFixed(2) + ' W';
  };

  // Plain number for the netlist, never a SPICE suffix (SPICE reads "M" as milli).
  W.spiceNum = function (n) {
    let s = Number(n).toPrecision(6);
    // trim zeros after a decimal point only ("4.70000e+5" -> "4.7e+5", "470000" stays)
    s = s.replace(/(\.\d*?)0+(e|$)/, '$1$2').replace(/\.(e|$)/, '$1');
    return s;
  };
})();
