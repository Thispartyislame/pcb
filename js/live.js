// Your own guitar: audio-interface input with a level meter and automatic level, recording a DI
// take (rendered exactly through the circuit like any clip), and live playing through a fast
// approximate model of the circuit.
//
// The live model is fitted to the exact simulator: a minimum-phase filter from the circuit's
// small-signal frequency response, then a clipping curve learned from a few seconds of guitar
// rendered through ngspice, then a short least-squares correction filter for tone shaping that
// happens after the clipping. Its match to the exact simulation is measured and shown.
(function () {
  const W = (window.W = window.W || {});
  const $ = (s) => document.querySelector(s);
  const AI = () => W.audioInternals;
  const R = 48000;

  // ---------------- model ----------------
  function conv(x, h) {
    const y = new Float32Array(x.length), L = h.length;
    for (let n = 0; n < x.length; n++) { let s = 0; const kmax = Math.min(L, n + 1); for (let k = 0; k < kmax; k++) s += h[k] * x[n - k]; y[n] = s; }
    return y;
  }
  function percentile(a, p) { const s = Float32Array.from(a, Math.abs).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
  // Levinson-Durbin for a symmetric Toeplitz system R a = p
  function toeplitzSolve(r, p) {
    const n = p.length, a = new Float64Array(n), f = new Float64Array(n), b = new Float64Array(n);
    f[0] = 1 / r[0]; b[0] = 1 / r[0]; a[0] = p[0] / r[0];
    for (let k = 1; k < n; k++) {
      let ef = 0, eb = 0, ea = 0;
      for (let i = 0; i < k; i++) { ef += r[k - i] * f[i]; eb += r[i + 1] * b[i]; ea += r[k - i] * a[i]; }
      const den = 1 - ef * eb;
      const nf = new Float64Array(k + 1), nb = new Float64Array(k + 1);
      for (let i = 0; i <= k; i++) { const fi = i < k ? f[i] : 0, bi = i > 0 ? b[i - 1] : 0; nf[i] = (fi - ef * bi) / den; nb[i] = (bi - eb * fi) / den; }
      for (let i = 0; i <= k; i++) { f[i] = nf[i]; b[i] = nb[i]; }
      const c = p[k] - ea;
      for (let i = 0; i <= k; i++) a[i] += c * b[i];
    }
    return a;
  }
  // apply the fitted model offline (the live processor does exactly the same per sample)
  function gLookup(m, u) {
    const { g, lo, hi } = m;
    if (u <= lo) return Math.max(-m.vmax, g[0] + (u - lo) * m.slopeLo);
    if (u >= hi) return Math.min(m.vmax, g[g.length - 1] + (u - hi) * m.slopeHi);
    const t = ((u - lo) / (hi - lo)) * (g.length - 1), i = Math.floor(t), fr = t - i;
    return g[i] + fr * ((g[i + 1] ?? g[i]) - g[i]);
  }
  function predictStage(m, x) {
    const u = fconv(x, m.h1);
    const v = u.map((q) => gLookup(m, q));
    return conv(v, m.h2);
  }
  // a model is a chain of stages, each: filter -> clipping curve -> correction filter
  function predict(model, x) { let s = x; for (const st of model.stages) s = predictStage(st, s); return s; }
  // How alike two signals SOUND: frame by frame, compare the energy in 1/3-octave bands
  // (60 Hz-12 kHz). Waveform error is the wrong yardstick for distortion, where a tiny timing
  // difference in a clipped wave counts as a large error yet sounds the same.
  const BANDS = []; for (let fc = 63; fc <= 12500; fc *= Math.pow(2, 1 / 3)) BANDS.push(fc);
  const HANN = (() => { const n = 2048, w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); return w; })();
  function bandFrames(x) {
    const N = 2048, out = [];
    for (let s0 = 0; s0 + N <= x.length; s0 += N / 2) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[s0 + i] * HANN[i];
      W.dsp.fft(re, im);
      out.push(BANDS.map((fc) => { const lo = Math.max(1, Math.round((fc / 1.12) * N / R)), hi = Math.max(lo + 1, Math.round((fc * 1.12) * N / R)); let e = 0; for (let k = lo; k < hi; k++) e += re[k] * re[k] + im[k] * im[k]; return 10 * Math.log10(e + 1e-20); }));
    }
    return out;
  }
  function matchOf(y, yh) {
    const A = bandFrames(y), B = bandFrames(yh);
    let top = -1e9; for (const f of A) for (const v of f) top = Math.max(top, v);
    let d = 0, n = 0;
    for (let i = 1; i < A.length; i++) for (let b = 0; b < BANDS.length; b++) {
      if (A[i][b] < top - 60) continue; // ignore near-silence
      d += Math.abs(A[i][b] - B[i][b]); n++;
    }
    return n ? Math.max(0, 1 - d / n / 24) : 0; // an average of 24 dB off in every band = no match
  }
  const demean = (a) => { let m = 0; for (const v of a) m += v; m /= a.length || 1; return a.map((v) => v - m); };

  async function trainingSignal(level) {
    const S = AI().S;
    let base;
    if (S.file && S.file.length > R * 2) base = AI().normalize(S.file.slice(0, R * 4));
    else {
      const a = AI().makeClip('riff').slice(0, R * 2), b = AI().makeClip('lead').slice(0, R * 2);
      base = new Float32Array(a.length + b.length); base.set(a); base.set(b, a.length);
    }
    // cover soft and hard playing: four level steps
    const x = new Float32Array(base.length), seg = base.length / 4;
    for (let i = 0; i < base.length; i++) x[i] = base[i] * level * [0.25, 0.6, 1, 1.8][Math.min(3, Math.floor(i / seg))];
    return x;
  }

  // FFT convolution for long offline signals
  function fconv(x, h) {
    let N = 1; while (N < x.length + h.length) N <<= 1;
    const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
    ar.set(x); br.set(h);
    W.dsp.fft(ar, ai); W.dsp.fft(br, bi);
    for (let k = 0; k < N; k++) { const r = ar[k] * br[k] - ai[k] * bi[k], q = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; ai[k] = q; }
    W.dsp.fft(ar, ai, true);
    const y = new Float32Array(x.length);
    for (let n = 0; n < x.length; n++) y[n] = ar[n] / N;
    return y;
  }
  function truncate(h) {
    let tot = 0, acc = 0; for (const v of h) tot += v * v;
    for (let i = 0; i < h.length; i++) { acc += h[i] * h[i]; if (acc > tot * 0.9995) return h.slice(0, Math.max(64, i + 1)); }
    return h;
  }
  // Given a pre-filter h1, fit the clipping curve and the correction filter; return model + match.
  function fitWith(h1, x, y) {
    let u = fconv(x, h1);
    // align remaining delay; the circuit may invert the signal, so look at the size of the match
    let best = 0, bd = 0;
    const N = Math.min(u.length, R);
    for (let d = 0; d <= 96; d++) { let s = 0; for (let i = d; i < N; i++) s += u[i - d] * y[i]; if (Math.abs(s) > best) { best = Math.abs(s); bd = d; } }
    if (bd) { const z = new Float32Array(bd + h1.length); z.set(h1, bd); h1 = z; u = fconv(x, h1); }
    const K = 401, um = percentile(u, 0.999) || 1, lo = -um, hi = um;
    const sum = new Float64Array(K), cnt = new Float64Array(K);
    for (let i = 0; i < u.length; i++) { const t = Math.round(((u[i] - lo) / (hi - lo)) * (K - 1)); if (t >= 0 && t < K) { sum[t] += y[i]; cnt[t]++; } }
    const g = new Float32Array(K), filled = [];
    for (let k = 0; k < K; k++) if (cnt[k] > 2) { g[k] = sum[k] / cnt[k]; filled.push(k); }
    if (filled.length < 4) return null;
    for (let k = 0; k < K; k++) if (!(cnt[k] > 2)) {
      let a = null, b = null;
      for (const q of filled) { if (q < k) a = q; else if (q > k && b == null) b = q; }
      g[k] = a == null ? g[b] : b == null ? g[a] : g[a] + ((g[b] - g[a]) * (k - a)) / (b - a);
    }
    for (let pass = 0; pass < 3; pass++) { const s = g.slice(); for (let k = 1; k < K - 1; k++) g[k] = (s[k - 1] + s[k] + s[k + 1]) / 3; }
    const step = (hi - lo) / (K - 1), w = 8;
    const m = { h1, g, lo, hi, slopeLo: (g[w] - g[0]) / (w * step), slopeHi: (g[K - 1] - g[K - 1 - w]) / (w * step), vmax: 9, h2: new Float32Array([1]) };
    const v = u.map((q) => gLookup(m, q));
    const P = 96, r = new Float64Array(P), p = new Float64Array(P);
    for (let k = 0; k < P; k++) { let a = 0, b = 0; for (let n = k; n < v.length; n++) { a += v[n] * v[n - k]; b += y[n] * v[n - k]; } r[k] = a; p[k] = b; }
    r[0] = r[0] * 1.0005 + 1e-12;
    m.h2 = Float32Array.from(toeplitzSolve(r, p));
    const yh = conv(v, m.h2);
    let e = 0, s = 0;
    for (let i = Math.floor(y.length / 10); i < y.length; i++) { e += (y[i] - yh[i]) ** 2; s += y[i] ** 2; }
    m.match = s > 0 ? Math.max(0, 1 - e / s) : 0;
    m.taps = m.h1.length + m.h2.length;
    return m;
  }

  async function fit(doc, level, onProgress, isCancelled) {
    // 1. small-signal response from the input to every point in the circuit
    const ac = W.build(doc, '.ac dec 60 5 24000');
    if (!ac.netlist) throw new Error((ac.issues.find((i) => i.level === 'error') || { text: 'Fix the problems first.' }).text);
    if (!ac.ctx.inputNet || !ac.ctx.outputNet) throw new Error('The circuit needs a Guitar input and an Output.');
    const { result } = await W.sim.run(ac.netlist);
    if (!result) throw new Error('The frequency response could not be simulated.');
    const f = Array.from(result.data.find((d) => d.name === 'frequency').values).map((v) => (typeof v === 'object' ? v.real : v));
    const inN = ac.ctx.inputNet.toLowerCase(), outN = ac.ctx.outputNet.toLowerCase();
    const vi = Array.from(result.data.find((d) => d.name.toLowerCase() === `v(${inN})`).values);
    const H = {}; // node -> |V(node)/V(in)| per frequency
    for (const d of result.data) {
      const m = d.name.toLowerCase().match(/^v\((.+)\)$/);
      if (!m || m[1] === inN || m[1].includes('.') || /^(vp|vm)/.test(m[1])) continue;
      H[m[1]] = Array.from(d.values).map((o, i) => Math.hypot(o.real, o.img) / Math.max(1e-12, Math.hypot(vi[i].real, vi[i].img)));
    }
    const interp = (mag) => (hz) => {
      if (hz <= f[0]) return mag[0];
      if (hz >= f[f.length - 1]) return mag[mag.length - 1];
      let i = 1; while (f[i] < hz) i++;
      const t = Math.log(hz / f[i - 1]) / Math.log(f[i] / f[i - 1]);
      return Math.exp(Math.log(mag[i - 1] + 1e-12) * (1 - t) + Math.log(mag[i] + 1e-12) * t);
    };
    // filter from point a to point b (a = null: from the input)
    const firCache = {};
    const fir = (a, b) => {
      const k = a + '>' + b;
      if (firCache[k]) return firCache[k];
      let mag;
      if (!a) mag = H[b];
      else { const ha = H[a], hb = H[b], eps = (1e-3 * Math.max(...ha)) ** 2; mag = hb.map((v, i) => (v * ha[i]) / (ha[i] * ha[i] + eps)); }
      return (firCache[k] = truncate(W.dsp.minPhaseFir(interp(mag), R, 2048)));
    };
    onProgress(0.03);
    // 2. exact simulation of a training take, keeping the signal at every point
    const x = await trainingSignal(level);
    const rr = await W.renderCircuit(doc, x, 'best', (p) => onProgress(0.03 + p * 0.72), isCancelled, { allNodes: true });
    const y = demean(rr.out);
    // internal points that carry the guitar signal (not bias points), loudest first
    const sig = {};
    for (const [k, v] of Object.entries(rr.nodes)) if (H[k] && k !== outN) { const d = demean(v); const r = W.dsp.rms(d); if (r > 0.005 && Math.max(...H[k]) > 0.05) sig[k] = d; }
    const cands = Object.keys(sig).sort((a, b) => W.dsp.rms(sig[b]) - W.dsp.rms(sig[a])).slice(0, 24);
    // 3. search on a 1.5 s window: one stage, two stages split at a point, three stages
    // search window: a soft stretch and a hard stretch of the take, joined
    const q = Math.floor(x.length / 4), win = (a) => { const o = new Float32Array(Math.round(R * 0.8) + Math.round(R * 1.2)); o.set(a.slice(q, q + Math.round(R * 0.8))); o.set(a.slice(a.length - Math.round(R * 1.2)), Math.round(R * 0.8)); return o; };
    const xs = win(x), ys = win(y), ns = {};
    for (const k of cands) ns[k] = win(sig[k]);
    const tries = [];
    let step = 0, total = 1 + cands.length * 2 + 25;
    const tick = async () => { step++; onProgress(0.75 + (0.2 * step) / total); if (step % 4 === 0) { await new Promise((r) => setTimeout(r, 0)); if (isCancelled()) throw new Error('cancelled'); } };
    // one stage: best pre-filter point
    for (const k of [outN, ...cands]) { const m = fitWith(fir(null, k), xs, ys); if (m) tries.push({ path: [k], stages: [m], match: matchOf(ys, predict({ stages: [m] }, xs)) }); await tick(); }
    // two stages: input -> k (learned against the real signal at k), then k -> output
    const s1 = {}, s2 = {};
    for (const k of cands) {
      const a = fitWith(fir(null, k), xs, ns[k]);
      const b = a && fitWith(fir(k, outN), ns[k], ys);
      if (a && b) { s1[k] = a; s2[k] = b; tries.push({ path: [k, outN], stages: [a, b], match: matchOf(ys, predict({ stages: [a, b] }, xs)) }); }
      await tick();
    }
    // three stages through the most promising points
    const top = tries.filter((t) => t.stages.length === 2).sort((a, b) => b.match - a.match).slice(0, 5).map((t) => t.path[0]);
    for (const k1 of top) for (const k2 of top) {
      if (k1 === k2) continue;
      const mid = fitWith(fir(k1, k2), ns[k1], ns[k2]);
      if (mid) tries.push({ path: [k1, k2, outN], stages: [s1[k1], mid, s2[k2]], match: matchOf(ys, predict({ stages: [s1[k1], mid, s2[k2]] }, xs)) });
      await tick();
    }
    // physical models: pre-filter -> clipper that saturates at the level the real circuit
    // reaches at that point -> post-filter. Robust for high gain, where tiny timing differences
    // make learned curves average out.
    const shape = (h1, c, hard, h2) => {
      const K = 401, lo = -8 * c, hi = 8 * c, g = new Float32Array(K);
      for (let k = 0; k < K; k++) { const u = lo + ((hi - lo) * k) / (K - 1); g[k] = hard ? Math.max(-c, Math.min(c, u)) : c * Math.tanh(u / c); }
      return { h1, g, lo, hi, slopeLo: 0, slopeHi: 0, vmax: 9, h2: h2 || new Float32Array([1]) };
    };
    const clipLevel = {}, clipping = [];
    for (const k of [outN, ...cands]) {
      const actual = percentile(k === outN ? ys : ns[k], 0.99);
      const linear = percentile(fconv(xs, fir(null, k)), 0.99);
      clipLevel[k] = actual;
      if (actual > 1e-4 && linear / actual > 1.6) clipping.push({ k, ratio: linear / actual });
      await tick();
    }
    clipping.sort((a, b) => b.ratio - a.ratio);
    const ck = clipping.slice(0, 5).map((c) => c.k);
    const setLevel = (stages) => { const yh = predict({ stages }, xs); const g = W.dsp.rms(ys) / Math.max(1e-9, W.dsp.rms(yh)); const last = stages[stages.length - 1]; last.h2 = last.h2.map((v) => v * g); return stages; };
    for (const k of ck) for (const hard of [false, true]) {
      const st = setLevel([shape(fir(null, k), clipLevel[k], hard, k === outN ? null : fir(k, outN))]);
      tries.push({ path: [k], phys: true, stages: st, match: matchOf(ys, predict({ stages: st }, xs)) });
    }
    for (const k1 of ck) for (const k2 of ck) {
      if (k1 === k2 || k1 === outN) continue;
      for (const hard of [false, true]) {
        const st = setLevel([shape(fir(null, k1), clipLevel[k1], hard), shape(fir(k1, k2), clipLevel[k2], hard, k2 === outN ? null : fir(k2, outN))]);
        tries.push({ path: [k1, k2], phys: true, stages: st, match: matchOf(ys, predict({ stages: st }, xs)) });
      }
      await tick();
    }
    if (!tries.length) throw new Error('The circuit barely responds to the guitar, so there is nothing to model.');
    // prefer the simplest chain that is within 1% of the best
    tries.sort((a, b) => b.match - a.match);
    const bestMatch = tries[0].match;
    const pick = tries.filter((t) => t.match >= bestMatch - 0.01).sort((a, b) => a.stages.length - b.stages.length || b.match - a.match)[0];
    // 4. refit the chosen chain on the whole take (physical models need no refit)
    const full = (k) => (k === outN ? y : sig[k]);
    let stages = [];
    let src = null;
    if (pick.phys) stages = pick.stages;
    else for (const k of pick.path) {
      const inSig = src ? full(src) : x;
      stages.push(fitWith(fir(src, k), inSig, full(k)) || pick.stages[stages.length]);
      src = k;
    }
    const model = { stages, path: pick.path };
    // 5. tone correction: match the average spectrum of the real output (1/3-octave smoothed),
    // which is what the ear notices most in heavy distortion
    const avg = (a) => {
      const N = 4096, acc = new Float64Array(N / 2); let fr = 0;
      for (let s0 = 0; s0 + N <= a.length; s0 += N / 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = a[s0 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); W.dsp.fft(re, im); for (let k = 0; k < N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k]; fr++; }
      return (hz) => { const lo = Math.max(1, Math.round((hz / 1.12) * N / R)), hi = Math.min(N / 2 - 1, Math.max(lo + 1, Math.round((hz * 1.12) * N / R))); let e = 0; for (let k = lo; k < hi; k++) e += acc[k]; return e / (hi - lo) / Math.max(1, fr); };
    };
    {
      const pre = predict(model, x);
      const A = avg(y), B = avg(pre);
      const corr = (hz) => { if (hz < 40 || hz > 16000) return 1; const r = Math.sqrt((A(hz) + 1e-18) / (B(hz) + 1e-18)); return Math.min(8, Math.max(0.125, r)); };
      const c = truncate(W.dsp.minPhaseFir(corr, R, 1024));
      const last = model.stages[model.stages.length - 1];
      const tried = { ...last, h2: conv(Float32Array.from([...last.h2, ...new Array(c.length).fill(0)]), c) };
      const cand = { stages: [...model.stages.slice(0, -1), tried] };
      if (matchOf(y, predict(cand, x)) > matchOf(y, pre)) model.stages = cand.stages;
    }
    if (W.__liveDebug) W.__liveDebug.push({ tries: tries.slice(0, 12).map((t) => t.path.join('>') + ' ' + (t.match * 100).toFixed(1)), pick: pick.path.join('>') + ' ' + (pick.match * 100).toFixed(1), stageMatches: stages.map((m) => m && (m.match * 100).toFixed(1)) });
    model.match = matchOf(y, predict(model, x));
    if (model.match < pick.match - 0.05) { model.stages = pick.stages; model.match = matchOf(y, predict(model, x)); }
    model.taps = model.stages.reduce((t, m) => t + m.h1.length + m.h2.length, 0);
    onProgress(1);
    return model;
  }
  W.liveFit = fit;
  W.livePredict = predict;
  W.liveMatch = matchOf;

  // ---------------- real-time processing ----------------
  // ch: -1 = automatic (use the input that has the guitar on it), -2 = mix both, 0/1 = that input only
  const PROC = `
    class WamplameLive extends AudioWorkletProcessor {
      constructor() { super(); this.st = []; this.inGain = 1; this.bypass = false; this.rec = false; this.ch = -1; this.pw = [0, 0]; this.sel = 0;
        this.port.onmessage = (e) => { const d = e.data; if (d.model !== undefined) this.setModel(d.model); if (d.inGain !== undefined) this.inGain = d.inGain; if (d.bypass !== undefined) this.bypass = d.bypass; if (d.rec !== undefined) this.rec = d.rec; if (d.ch !== undefined) this.ch = d.ch; }; }
      setModel(model) {
        this.st = model ? model.stages.map((m) => ({ m, L1: m.h1.length, L2: m.h2.length, xb: new Float32Array(m.h1.length * 2), vb: new Float32Array(m.h2.length * 2), p1: 0, p2: 0 })) : [];
      }
      g(m, u) { const g = m.g; if (u <= m.lo) return Math.max(-m.vmax, g[0] + (u - m.lo) * m.slopeLo); if (u >= m.hi) return Math.min(m.vmax, g[g.length - 1] + (u - m.hi) * m.slopeHi); const t = ((u - m.lo) / (m.hi - m.lo)) * (g.length - 1), i = t | 0, f = t - i; return g[i] + f * ((i + 1 < g.length ? g[i + 1] : g[i]) - g[i]); }
      stage(s, xv) {
        const m = s.m, L1 = s.L1, L2 = s.L2;
        s.xb[s.p1] = xv; s.xb[s.p1 + L1] = xv;
        let u = 0; const h1 = m.h1, xb = s.xb, b1 = s.p1 + L1;
        for (let k = 0; k < L1; k++) u += h1[k] * xb[b1 - k];
        s.p1 = (s.p1 + 1) % L1;
        const v = this.g(m, u);
        s.vb[s.p2] = v; s.vb[s.p2 + L2] = v;
        let y = 0; const h2 = m.h2, vb = s.vb, b2 = s.p2 + L2;
        for (let k = 0; k < L2; k++) y += h2[k] * vb[b2 - k];
        s.p2 = (s.p2 + 1) % L2;
        return y;
      }
      process(inputs, outputs) {
        const inp = inputs[0], out = outputs[0][0]; if (!out) return true;
        const n = out.length, chs = inp.length;
        // automatic input: follow whichever channel carries the most signal (with hysteresis), so a
        // guitar on input 1 isn't halved by mixing in an empty input 2
        if (chs > 1 && this.ch === -1) {
          for (let c = 0; c < 2; c++) { let e = 0; const b = inp[c]; for (let i = 0; i < n; i++) e += b[i] * b[i]; this.pw[c] = 0.97 * this.pw[c] + 0.03 * (e / n); }
          if (this.pw[1 - this.sel] > 4 * this.pw[this.sel] + 1e-12) this.sel = 1 - this.sel;
        }
        const one = chs === 0 ? -1 : chs === 1 ? 0 : this.ch >= 0 ? Math.min(this.ch, chs - 1) : this.ch === -1 ? this.sel : -2;
        let peak = 0;
        const recBuf = this.rec ? new Float32Array(n) : null;
        for (let i = 0; i < n; i++) {
          const x = one === -1 ? 0 : one >= 0 ? inp[one][i] : (inp[0][i] + inp[1][i]) / 2;
          if (recBuf) recBuf[i] = x;
          const a = Math.abs(x); if (a > peak) peak = a;
          let y = x * this.inGain; // volts at the pedal input
          if (!this.bypass) for (const s of this.st) y = this.stage(s, y);
          out[i] = y; // volts at the amp input; the amp chain expects 1 V peak = full scale, as in rendering
        }
        this.port.postMessage({ peak, rec: recBuf, ch: one });
        return true;
      }
    }
    registerProcessor('wamplame-live', WamplameLive);`;

  const L = { stream: null, src: null, node: null, chain: [], model: null, modelKey: null, inGain: 2, on: false, bypass: false, recording: null, peak: 0, raf: 0, fitting: false, cancel: false,
    autoMax: 0, makeup: 1, makeupKey: '', ch: 0, amp: null };
  W.liveState = L;
  // The model's filters are designed at 48 kHz; the sound card may run at 44.1 kHz. Stretch each
  // impulse response to the card's rate so every corner frequency stays where it should be.
  function forRate(model, fs) {
    if (!model || !fs || Math.abs(fs - R) < 1) return model;
    // band-limited (windowed-sinc) resampling of each impulse response; c is the new Nyquist
    // relative to the old one when going down in rate
    const ratio = R / fs, c = Math.min(1, fs / R), A = 16, rs = (h) => {
      const n = Math.max(1, Math.round(h.length / ratio)), o = new Float32Array(n), half = A / c;
      for (let k = 0; k < n; k++) {
        const x = k * ratio; let acc = 0;
        for (let i = Math.max(0, Math.ceil(x - half)); i <= Math.min(h.length - 1, Math.floor(x + half)); i++) {
          const d = (x - i) * c, sinc = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d), w = Math.abs(d) < A ? (d === 0 ? 1 : Math.sin(Math.PI * d / A) / (Math.PI * d / A)) : 0;
          acc += h[i] * sinc * w;
        }
        o[k] = acc * c * ratio;
      }
      return o;
    };
    return { ...model, stages: model.stages.map((s) => ({ ...s, h1: rs(s.h1), h2: rs(s.h2) })) };
  }
  W.liveForRate = forRate;
  const level = () => +($('#au-level') ? $('#au-level').value : 0.3);
  const target = () => level() * 1.5; // your hardest playing lands here, in volts at the pedal input
  try { const g = parseFloat(localStorage.getItem('wamplame.inGain')); if (g > 0) L.inGain = g; } catch {}

  async function makeNode(ctx) {
    try {
      if (!ctx.__wlLive) { await ctx.audioWorklet.addModule('data:application/javascript;base64,' + btoa(PROC)); ctx.__wlLive = true; }
      const node = new AudioWorkletNode(ctx, 'wamplame-live', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = (e) => onBlock(e.data);
      return { node, post: (d) => node.port.postMessage(d), kind: 'worklet' };
    } catch (e) {
      // fallback: main-thread processing (more latency, but works everywhere)
      const sp = ctx.createScriptProcessor(1024, 2, 1);
      const P = new Function('AudioWorkletProcessor', 'registerProcessor', PROC.replace("registerProcessor('wamplame-live', WamplameLive);", 'return WamplameLive;'))(class { constructor() { this.port = {}; } }, () => {});
      const p = new P();
      p.port.postMessage = (d) => onBlock(d);
      sp.onaudioprocess = (ev) => { const ib = ev.inputBuffer, ins = []; for (let c = 0; c < ib.numberOfChannels; c++) ins.push(ib.getChannelData(c)); p.process([ins], [[ev.outputBuffer.getChannelData(0)]]); };
      return { node: sp, post: (d) => p.port.onmessage({ data: d }), kind: 'script' };
    }
  }
  // automatic level: the loudest thing you've played so far is set to the guitar level chosen in
  // Hear it. It only ever turns down, so it settles after a few hard strums.
  function autoLevel(peak) {
    if (peak < 0.003 || peak <= L.autoMax) return;
    L.autoMax = peak;
    const g = Math.min(60, target() / peak);
    if (Math.abs(20 * Math.log10(g / L.inGain)) > 0.5) {
      L.inGain = g;
      if (L.proc) L.proc.post({ inGain: g });
      try { localStorage.setItem('wamplame.inGain', String(g)); } catch {}
    }
  }
  function onBlock(d) {
    L.peak = Math.max(L.peak * 0.9, d.peak);
    if (d.ch !== undefined) L.ch = d.ch;
    autoLevel(d.peak);
    if (L.recording && d.rec) { L.recording.chunks.push(d.rec); L.recording.len += d.rec.length; if (L.recording.len >= L.recording.max) stopRecording(); }
  }
  function resetLevel() {
    L.autoMax = 0; L.inGain = target() / 0.3;
    if (L.proc) L.proc.post({ inGain: L.inGain });
    note('Level reset: play your hardest for a couple of seconds and it sets itself again.');
  }

  // amp chain for live use: the same amps as rendering (with the same input trim), cabinet included
  const ampNow = () => { const a = L.amp || ($('#au-amp') ? $('#au-amp').value : 'clean'); return AI().BUILTIN_AMPS[a] || a === 'direct' ? a : 'clean'; };
  const trimDb = () => +($('#au-trim') ? $('#au-trim').value : 0);
  function liveChain(ctx, amp) {
    const biq = (t, f, g = 0, q = 0.707) => { const x = ctx.createBiquadFilter(); x.type = t; x.frequency.value = f; x.gain.value = g; x.Q.value = q; return x; };
    const n = {
      gain: (g) => { const x = ctx.createGain(); x.gain.value = g; return x; },
      shape: (g, bias) => AI().shaperNodes(ctx, g, bias),
      hp: (f) => biq('highpass', f), lp: (f) => biq('lowpass', f), peak: (f, g, q) => biq('peaking', f, g, q), shelf: (t, f, g) => biq(t, f, g),
      cab: () => [AI().convolver(ctx, W.dsp.cabIR(ctx.sampleRate))],
    };
    const trim = n.gain(Math.pow(10, trimDb() / 20));
    if (amp === 'direct') { trim.gain.value *= 0.5; return [trim]; }
    return [trim, ...AI().BUILTIN_AMPS[amp].chain(n).flat()];
  }
  // loudness: like Hear it, a typical guitar through the amp comes out at about -20 dBFS (RMS)
  async function updateMakeup() {
    const amp = ampNow(), key = [amp, level(), trimDb(), W.cab ? W.cab.key() : ''].join('|');
    if (key === L.makeupKey) return;
    L.makeupKey = key;
    const I = AI(), ref = I.makeClip(W.CLIPS[0].id).map((v) => v * level());
    const y = amp === 'direct' ? ref.map((v) => v * 0.5 * Math.pow(10, trimDb() / 20)) : await I.runBuiltin(amp, ref, trimDb());
    if (L.makeupKey !== key) return;
    L.makeup = Math.min(30, 0.1 / Math.max(1e-6, W.dsp.rms(y)));
    setVolume();
  }
  const volume = () => +($('#lv-vol') ? $('#lv-vol').value : 60);
  function setVolume() {
    if (!L.master) return;
    const g = L.on ? L.makeup * Math.pow(volume() / 60, 2) : 0;
    L.master.gain.setTargetAtTime(g, AI().ac().currentTime, 0.02);
  }

  async function connect(deviceId) {
    disconnect();
    const ctx = AI().ac();
    if (ctx.state === 'suspended') await ctx.resume();
    L.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    L.src = ctx.createMediaStreamSource(L.stream);
    const p = await makeNode(ctx);
    L.proc = p;
    L.src.connect(p.node);
    L.autoMax = L.inGain > 0 ? target() / L.inGain : 0; // remembered level: only re-adjusts if you play louder
    p.post({ inGain: L.inGain, bypass: true, model: null, ch: +($('#lv-ch') ? $('#lv-ch').value : -1) });
    L.master = ctx.createGain(); L.master.gain.value = 0;
    // safety limiter: nothing past the amp can clip the sound card
    L.limit = ctx.createDynamicsCompressor();
    L.limit.threshold.value = -6; L.limit.knee.value = 3; L.limit.ratio.value = 20; L.limit.attack.value = 0.002; L.limit.release.value = 0.15;
    L.master.connect(L.limit); L.limit.connect(ctx.destination);
    rebuildChain();
    meter();
    return p.kind;
  }
  function rebuildChain() {
    if (!L.proc) return;
    const ctx = AI().ac();
    try { L.proc.node.disconnect(); } catch {}
    for (const n of L.chain) try { n.disconnect(); } catch {}
    L.chain = liveChain(ctx, ampNow());
    let prev = L.proc.node;
    for (const n of L.chain) { prev.connect(n); prev = n; }
    const room = AI().convolver(ctx, W.dsp.roomIR(ctx.sampleRate)), wet = ctx.createGain(); wet.gain.value = $('#au-room') && $('#au-room').checked ? 0.22 : 0;
    prev.connect(L.master); prev.connect(room); room.connect(wet); wet.connect(L.master);
    L.chain.push(room, wet);
    updateMakeup();
  }
  function disconnect() {
    cancelAnimationFrame(L.raf);
    if (L.stream) L.stream.getTracks().forEach((t) => t.stop());
    for (const n of [L.src, L.proc && L.proc.node, L.master, L.limit, ...L.chain]) if (n) try { n.disconnect(); } catch {}
    Object.assign(L, { stream: null, src: null, proc: null, master: null, limit: null, chain: [], on: false });
  }
  function setLive(on) {
    L.on = on;
    if (!L.proc) return;
    L.proc.post({ bypass: L.bypass || !L.model, model: on ? forRate(L.model, AI().ac().sampleRate) : null });
    setVolume();
    pill();
  }
  function meter() {
    cancelAnimationFrame(L.raf); // one meter loop, however often the panel is opened
    const tick = () => {
      const bar = $('#lv-meter'); if (!bar) { L.raf = requestAnimationFrame(tick); return; }
      const db = 20 * Math.log10(L.peak + 1e-9);
      bar.style.width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
      bar.classList.toggle('hot', db > -1);
      const chName = L.ch === -2 ? 'both inputs' : `input ${L.ch + 1}`;
      $('#lv-level').textContent = L.peak < 1e-4 ? 'Waiting for your guitar: play a few notes.'
        : db > -1 ? 'Too loud: your interface is clipping. Turn its gain knob down a little.'
        : db < -45 ? `Very quiet (${chName}). Turn your interface's gain knob up.`
        : `Hearing your guitar on ${chName}. Level sets itself as you play.`;
      L.raf = requestAnimationFrame(tick);
    };
    L.raf = requestAnimationFrame(tick);
  }
  function startRecording() {
    L.recording = { chunks: [], len: 0, max: Math.round(AI().ac().sampleRate * 30) };
    L.proc.post({ rec: true });
    $('#lv-rec').textContent = '■ Stop recording';
    note('Recording… play now (up to 30 seconds).');
  }
  async function stopRecording() {
    if (!L.recording) return;
    L.proc.post({ rec: false });
    const r = L.recording; L.recording = null;
    $('#lv-rec').textContent = '● Record a take';
    const x = new Float32Array(r.len); let o = 0; for (const c of r.chunks) { x.set(c, o); o += c.length; }
    const data = await AI().resample(x, AI().ac().sampleRate, R);
    const S = AI().S;
    S.file = data; S.fileName = 'My recording ' + new Date().toLocaleTimeString();
    const sel = $('#au-src'); if (sel) { sel.value = 'file'; sel.dispatchEvent(new Event('change')); }
    const fn = $('#au-file-name'); if (fn) fn.textContent = S.fileName;
    note(`Recorded ${(data.length / R).toFixed(1)} s. It's now the guitar in Hear it: press Render there for the exact sound.`);
  }
  function note(t, bad) { const m = $('#lv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }

  const docKey = () => JSON.stringify({ p: W.app.doc.parts, w: W.app.doc.wires, pw: W.app.doc.power, c: W.app.doc.customPower, l: $('#au-level') ? $('#au-level').value : '' });
  // measure the circuit for live play (first time, or after it changed); progress shows on the big button
  async function prepare(onProgress) {
    if (L.fitting) return false;
    L.fitting = true; L.cancel = false;
    try {
      const m = await fit(W.app.doc, level(), onProgress || (() => {}), () => L.cancel);
      L.model = m; L.modelKey = docKey();
      const pct = Math.round(m.match * 100);
      if (W.app.doc.parts.some((q) => W.DELAY_PARTS && W.DELAY_PARTS[q.type])) { note(`Ready, but live play can't reproduce this pedal's delay or chorus: you'll hear its tone without the echoes or shimmer. For the real thing, record a take (More options) and press Render in Hear it.`); return true; }
      note(pct >= 90 ? `Sounds ${pct}% like the exact simulation.` : `Sounds about ${pct}% like the exact simulation: this circuit is hard to approximate live. For the exact sound, record a take (More options).`);
      return true;
    } catch (e) { note(e.message === 'cancelled' ? 'Cancelled.' : e.message, true); return false; }
    finally { L.fitting = false; }
  }
  // a small indicator in the top bar while playing live, so it keeps going while you edit
  function pill() {
    let el = $('#live-pill');
    if (!L.on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'live-pill'; el.className = 'live-pill'; $('.top .spacer').after(el); }
    const stale = L.model && L.modelKey !== docKey();
    el.innerHTML = `<span class="dot"></span> Live guitar${L.bypass ? ' (pedal off)' : ''}${stale ? ' · <button data-lp="upd" title="The circuit changed; re-measure it for live play">update</button>' : ''} <button data-lp="byp" title="Switch the pedal on or off">${L.bypass ? 'turn pedal on' : 'turn pedal off'}</button> <button data-lp="stop" title="Stop live play">stop</button>`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-lp]'); if (!b) return;
      if (b.dataset.lp === 'stop') { setLive(false); updateButtons(); }
      else if (b.dataset.lp === 'byp') { toggleBypass(); }
      else if (b.dataset.lp === 'upd') { quickUpdate(); }
    };
  }
  function toggleBypass() { L.bypass = !L.bypass; if (L.proc) L.proc.post({ bypass: L.bypass || !L.model }); updateButtons(); }
  async function quickUpdate() {
    if (L.fitting) return;
    const el = $('#live-pill'); if (el) el.innerHTML = '<span class="dot"></span> Live guitar · updating…';
    if (await prepare()) { if (L.on) setLive(true); }
    updateButtons();
  }
  W.liveCircuitChanged = () => { if (L.on) pill(); };
  function updateButtons() {
    pill();
    if (!$('#lv-live')) return;
    const ok = !!L.proc;
    $('#lv-s1').hidden = ok; $('#lv-s2').hidden = !ok;
    $('#lv-playrow').hidden = !L.on;
    const btn = $('#lv-live');
    if (!L.fitting) btn.textContent = L.on ? '■ Stop' : '▶ Play through the pedal';
    btn.classList.toggle('stop', L.on);
    const byp = $('#lv-byp'); byp.textContent = L.bypass ? 'Pedal OFF' : 'Pedal ON'; byp.classList.toggle('on', !L.bypass);
    const stale = L.model && L.modelKey !== docKey();
    $('#lv-upd').hidden = !stale;
    $('#lv-rec').disabled = !ok;
  }
  async function liveButton() {
    if (L.on) { setLive(false); updateButtons(); return; }
    const btn = $('#lv-live');
    if (!L.model || L.modelKey !== docKey()) {
      btn.disabled = true;
      const ok = await prepare((p) => { btn.textContent = `Getting the pedal ready… ${Math.round(p * 100)}%`; });
      btn.disabled = false;
      if (!ok) { updateButtons(); return; }
    }
    setLive(true); updateButtons();
  }

  async function listDevices(sel) {
    const cur = sel.value; sel.innerHTML = '<option value="">Default input</option>';
    try { (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default').forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Input ${i + 1}`; sel.appendChild(o); }); } catch {}
    try { sel.value = cur || localStorage.getItem('wamplame.inputDevice') || ''; } catch {}
    if (sel.selectedIndex < 0) sel.value = '';
  }
  async function open() {
    const amps = AI().BUILTIN_AMPS;
    W.app.modal(`<h3>Play your own guitar</h3>
      <p class="muted lv-intro">Guitar → audio interface → this computer. Wear headphones. If your interface has a <i>direct monitor</i> switch, turn it off so you only hear the pedal.</p>
      <div id="lv-s1" class="lv-step">
        <label class="field"><span>Your audio interface</span><select id="lv-dev"></select></label>
        <button id="lv-connect" class="lv-big">🎸 Connect my guitar</button>
      </div>
      <div id="lv-s2" class="lv-step" hidden>
        <div class="lv-meter"><div id="lv-meter"></div></div>
        <div id="lv-level" class="muted small">Waiting for your guitar: play a few notes.</div>
        <button id="lv-live" class="lv-big">▶ Play through the pedal</button>
        <div id="lv-playrow" class="lv-playrow" hidden>
          <button id="lv-byp" class="lv-foot on" title="Switch the pedal on and off to compare">Pedal ON</button>
          <label class="field"><span>Amp</span><select id="lv-amp">${Object.entries(amps).map(([k, a]) => `<option value="${k}">${a.name}</option>`).join('')}<option value="direct">No amp</option></select></label>
          <label class="field lv-vol"><span>Volume</span><input type="range" id="lv-vol" min="0" max="100" value="60"></label>
        </div>
        <button id="lv-upd" class="lv-link" hidden>The circuit changed: update the live sound</button>
      </div>
      <p id="lv-msg" class="small au-msg"></p>
      <details class="lv-more"><summary>More options</summary>
        <label class="field"><span>Which input</span><select id="lv-ch"><option value="-1">Automatic (the one your guitar is on)</option><option value="0">Input 1</option><option value="1">Input 2</option><option value="-2">Mix both</option></select></label>
        <p><button id="lv-reset">Reset my level</button> <span class="muted small">if it got set too low by one loud bang.</span></p>
        <p><button id="lv-rec" disabled>● Record a take</button> <span class="muted small">For the exact sound: it becomes the guitar in Hear it, then press Render there.</span></p>
        <p><button id="lv-other">Use a different interface</button></p>
        <p class="note">Live play uses a fast stand-in for your circuit, measured from the exact simulation, so you can play with no waiting. Delay is usually 10–30 ms plus your interface.</p>
      </details>`);
    $('#modal .modal-box').classList.add('wide');
    await listDevices($('#lv-dev'));
    $('#lv-amp').value = ampNow();
    $('#lv-connect').addEventListener('click', async () => {
      const btn = $('#lv-connect'); btn.disabled = true; btn.textContent = 'Connecting…';
      try {
        const kind = await connect($('#lv-dev').value);
        try { localStorage.setItem('wamplame.inputDevice', $('#lv-dev').value); } catch {}
        note(kind === 'script' ? 'Connected (compatibility mode: a little more delay).' : '');
      } catch (e) { note("Couldn't open the input: " + e.message + '. Allow microphone access when the browser asks.', true); }
      btn.disabled = false; btn.textContent = '🎸 Connect my guitar';
      updateButtons();
    });
    $('#lv-live').addEventListener('click', liveButton);
    $('#lv-byp').addEventListener('click', toggleBypass);
    $('#lv-upd').addEventListener('click', quickUpdate);
    // one amp setting for both Hear it and live play: changing it here changes it there too
    $('#lv-amp').addEventListener('change', () => { const a = $('#au-amp'); if (a) { a.value = $('#lv-amp').value; a.dispatchEvent(new Event('change')); } else { L.amp = $('#lv-amp').value; rebuildChain(); } });
    $('#lv-vol').addEventListener('input', setVolume);
    $('#lv-ch').addEventListener('change', () => L.proc && L.proc.post({ ch: +$('#lv-ch').value }));
    $('#lv-reset').addEventListener('click', resetLevel);
    $('#lv-rec').addEventListener('click', () => (L.recording ? stopRecording() : startRecording()));
    $('#lv-other').addEventListener('click', async () => { setLive(false); disconnect(); await listDevices($('#lv-dev')); updateButtons(); note(''); });
    if (L.proc) meter();
    updateButtons();
  }
  W.openGuitar = open;
  // test hook: run the real-time processor code offline over x (volts in, volts out)
  W.liveTestProcess = (model, x) => {
    const P = new Function('AudioWorkletProcessor', 'registerProcessor', PROC + '; return WamplameLive;')(class { constructor() { this.port = { postMessage() {} }; } }, () => {});
    const p = new P(); p.setModel(model); p.inGain = 1;
    const y = new Float32Array(x.length);
    for (let s = 0; s < x.length; s += 128) { const inb = x.slice(s, s + 128), ob = new Float32Array(inb.length); p.process([[inb]], [[ob]]); for (let i = 0; i < ob.length; i++) y[s + i] = ob[i]; }
    return y;
  };
  W.liveRebuildChain = () => rebuildChain();
})();
