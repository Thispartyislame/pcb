// Small signal-processing toolkit: FFT, minimum-phase FIR design from a magnitude curve,
// biquads, a speaker-cabinet impulse response and a small-room impulse response.
(function () {
  const W = (window.W = window.W || {});

  // in-place radix-2 complex FFT (inverse when inv = true, unscaled)
  function fft(re, im, inv = false) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }

  // Minimum-phase FIR (causal, no added latency) whose magnitude follows mag(f).
  // magAt: f(Hz) -> linear gain. Returns Float32Array of `taps` samples.
  function minPhaseFir(magAt, rate, taps = 1024, N = 16384) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k <= N / 2; k++) {
      const f = (k * rate) / N;
      re[k] = Math.log(Math.max(1e-9, magAt(f)));
      if (k > 0 && k < N / 2) re[N - k] = re[k];
    }
    // real cepstrum
    fft(re, im, true);
    for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
    // fold to make it causal (minimum phase)
    for (let i = 1; i < N / 2; i++) { re[i] *= 2; im[i] *= 2; }
    for (let i = N / 2 + 1; i < N; i++) { re[i] = 0; im[i] = 0; }
    fft(re, im, false);
    // exp of complex spectrum
    for (let i = 0; i < N; i++) { const m = Math.exp(re[i]); const p = im[i]; re[i] = m * Math.cos(p); im[i] = m * Math.sin(p); }
    fft(re, im, true);
    const h = new Float32Array(taps);
    for (let i = 0; i < taps; i++) {
      const w = i < taps * 0.75 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - taps * 0.75)) / (taps * 0.25));
      h[i] = (re[i] / N) * w;
    }
    return h;
  }

  // magnitude curve through (Hz, dB) points, interpolated on a log-frequency axis
  function curveFn(points) {
    return (f) => {
      if (f <= points[0][0]) return Math.pow(10, points[0][1] / 20);
      for (let i = 1; i < points.length; i++) {
        if (f <= points[i][0]) {
          const [f0, d0] = points[i - 1], [f1, d1] = points[i];
          const t = Math.log(f / f0) / Math.log(f1 / f0);
          return Math.pow(10, (d0 + (d1 - d0) * t) / 20);
        }
      }
      return Math.pow(10, points[points.length - 1][1] / 20);
    };
  }

  // A typical closed-back guitar speaker cabinet: low resonance, a mid dip, presence peak,
  // steep roll-off above about 5 kHz, plus small cone-breakup ripples. Original curve.
  // The roll-off follows typical close-miked 4x12 measurements (about -12 dB at 6.5 kHz, -24 dB at
  // 8.5 kHz re 1 kHz); it used to fall about 10 dB further, which made everything dull and boxy.
  const CABS = {
    '4x12 closed back': [[30, -30], [50, -14], [70, -5], [95, 1], [115, 3], [160, 1], [250, -1], [450, -4], [800, -2], [1200, 0], [1800, 1], [2600, 4], [3300, 3], [4200, 0], [5200, -5], [6500, -12], [8500, -24], [12000, -38], [20000, -55]],
    '1x12 open back': [[30, -30], [60, -12], [90, -4], [130, 0], [250, 0], [500, -2], [900, -1], [1500, 0], [2200, 2], [3000, 3], [3800, 0], [4800, -8], [6000, -18], [8000, -32], [12000, -48], [20000, -60]],
  };
  const cabCache = {};
  // The cabinet used everywhere (Hear it, pedal view, Compare, live play). When the user has chosen
  // their own impulse response (W.cab, in audio.js) that is returned instead of the designed one;
  // asking for a designed cabinet by name always gives the designed one.
  function cabIR(rate, name) {
    if (!name && W.cab) { const u = W.cab.ir(rate); if (u) return u; }
    return designedCabIR(rate, name || '4x12 closed back');
  }
  function designedCabIR(rate, name = '4x12 closed back') {
    const key = name + rate;
    if (cabCache[key]) return cabCache[key];
    const base = curveFn(CABS[name]);
    // cone break-up: gentle ripples that grow above 1 kHz
    const mag = (f) => base(f) * (1 + (f > 1000 ? 0.18 * Math.min(1, (f - 1000) / 3000) : 0) * Math.sin(f / 470));
    const h = minPhaseFir(mag, rate, 2048);
    // normalise to unity gain at 1 kHz
    let re = 0, im = 0;
    for (let i = 0; i < h.length; i++) { const a = (-2 * Math.PI * 1000 * i) / rate; re += h[i] * Math.cos(a); im += h[i] * Math.sin(a); }
    const g = 1 / Math.hypot(re, im);
    for (let i = 0; i < h.length; i++) h[i] *= g;
    return (cabCache[key] = h);
  }

  // Small room: decaying, slightly darkened noise (stereo-decorrelated not needed: mono app)
  let roomCache = null;
  function roomIR(rate) {
    if (roomCache && roomCache.rate === rate) return roomCache.h;
    const n = Math.round(rate * 0.45), h = new Float32Array(n);
    let seed = 12345, lp = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      lp += (0.35 - 0.25 * Math.min(1, t / 0.3)) * (rnd() - lp);
      h[i] = lp * Math.exp(-t / 0.09) * (t < 0.004 ? 0 : 1);
    }
    let s = 0; for (const v of h) s += v * v;
    const g = 1 / Math.sqrt(s);
    for (let i = 0; i < n; i++) h[i] *= g;
    roomCache = { rate, h };
    return h;
  }

  // RBJ biquad coefficients and a simple in-place filter for offline use
  function biquad(type, f, q, rate, gainDb = 0) {
    const w = (2 * Math.PI * f) / rate, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; } // peaking
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  function filter(x, [b0, b1, b2, a1, a2]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  // Band-limited (windowed-sinc) resampling, synchronous, for short signals needed right away.
  // ir = true: the signal is an impulse response, so keep its frequency response (filter gain)
  // rather than its sample values (an IR at a lower rate has fewer, proportionally larger taps).
  function resampleSync(h, from, to, ir = false, A = 24) {
    if (Math.abs(from - to) < 1e-6) return Float32Array.from(h);
    const ratio = from / to, c = Math.min(1, to / from), n = Math.max(1, Math.round(h.length / ratio)), o = new Float32Array(n), half = A / c;
    for (let k = 0; k < n; k++) {
      const x = k * ratio; let acc = 0;
      const i0 = Math.max(0, Math.ceil(x - half)), i1 = Math.min(h.length - 1, Math.floor(x + half));
      for (let i = i0; i <= i1; i++) {
        const d = (x - i) * c;
        if (d === 0) { acc += h[i]; continue; }
        const pd = Math.PI * d, w = Math.abs(d) < A ? Math.sin(pd / A) / (pd / A) : 0;
        acc += h[i] * (Math.sin(pd) / pd) * w;
      }
      o[k] = acc * c * (ir ? ratio : 1);
    }
    return o;
  }
  // average power gain of an impulse response over the guitar range (log-spaced 150 Hz-5 kHz):
  // used to make a loaded cabinet as loud as the designed one
  function bandPower(h, rate, lo = 150, hi = 5000) {
    let N = 1; while (N < Math.max(4096, h.length)) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N); re.set(h.subarray ? h.subarray(0, N) : h.slice(0, N));
    fft(re, im);
    let s = 0, n = 0;
    for (let f = lo; f <= hi; f *= Math.pow(2, 1 / 12)) { const k = Math.round((f * N) / rate); s += re[k] * re[k] + im[k] * im[k]; n++; }
    return s / n;
  }
  function rms(x) { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / Math.max(1, x.length)); }

  W.dsp = { fft, minPhaseFir, curveFn, cabIR, designedCabIR, roomIR, biquad, filter, rms, resampleSync, bandPower, CABS };
})();
