// Your own guitar: audio-interface input with a level meter and calibration, recording a DI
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
  function predict(m, x) {
    const u = conv(x, m.h1);
    const v = u.map((q) => gLookup(m, q));
    return conv(v, m.h2);
  }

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
    const vi = Array.from(result.data.find((d) => d.name.toLowerCase() === `v(${ac.ctx.inputNet})`.toLowerCase()).values);
    const magFn = (vo) => {
      const mag = vo.map((o, i) => Math.hypot(o.real, o.img) / Math.max(1e-12, Math.hypot(vi[i].real, vi[i].img)));
      return (hz) => {
        if (hz <= f[0]) return mag[0];
        if (hz >= f[f.length - 1]) return mag[mag.length - 1];
        let i = 1; while (f[i] < hz) i++;
        const t = Math.log(hz / f[i - 1]) / Math.log(f[i] / f[i - 1]);
        return Math.exp(Math.log(mag[i - 1] + 1e-12) * (1 - t) + Math.log(mag[i] + 1e-12) * t);
      };
    };
    // candidate points: the output, plus internal nodes that carry the signal
    const outName = `v(${ac.ctx.outputNet})`.toLowerCase();
    const cands = [];
    for (const d of result.data) {
      const nm = d.name.toLowerCase();
      if (!/^v\(/.test(nm) || nm === `v(${ac.ctx.inputNet})`.toLowerCase() || /^v\((vp|vm)/.test(nm)) continue;
      const vals = Array.from(d.values);
      const peak = Math.max(...vals.map((o, i) => Math.hypot(o.real, o.img) / Math.max(1e-12, Math.hypot(vi[i].real, vi[i].img))));
      if (peak < 0.05 && nm !== outName) continue;
      cands.push({ nm, vals, peak, out: nm === outName });
    }
    cands.sort((a, b) => (b.out - a.out) || (b.peak - a.peak));
    const pick = cands.slice(0, 30);
    onProgress(0.03);
    // 2. exact simulation of a training take
    const x = await trainingSignal(level);
    const y = await W.renderCircuit(doc, x, 'best', (p) => onProgress(0.03 + p * 0.8), isCancelled);
    // 3. try each point as the place where the clipping happens; keep the best
    const n = Math.min(x.length, Math.round(R * 1.5)), xs = x.slice(x.length - n), ys = y.slice(y.length - n);
    let best = null;
    for (let i = 0; i < pick.length; i++) {
      if (isCancelled()) throw new Error('cancelled');
      const h1 = truncate(W.dsp.minPhaseFir(magFn(pick[i].vals), R, 2048));
      const m = fitWith(h1, xs, ys);
      if (m && (!best || m.match > best.match)) best = m;
      onProgress(0.83 + (0.12 * (i + 1)) / pick.length);
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    if (!best) throw new Error('The circuit barely responds to the guitar, so there is nothing to model.');
    // 4. refit the winner on the whole take and measure the match
    const m = fitWith(best.h1, x, y) || best;
    onProgress(1);
    return m;
  }
  W.liveFit = fit;
  W.livePredict = predict;

  // ---------------- real-time processing ----------------
  const PROC = `
    class WamplameLive extends AudioWorkletProcessor {
      constructor() { super(); this.m = null; this.inGain = 1; this.bypass = false; this.rec = false; this.ch = -1;
        this.port.onmessage = (e) => { const d = e.data; if (d.model !== undefined) this.setModel(d.model); if (d.inGain !== undefined) this.inGain = d.inGain; if (d.bypass !== undefined) this.bypass = d.bypass; if (d.rec !== undefined) this.rec = d.rec; if (d.ch !== undefined) this.ch = d.ch; }; }
      setModel(m) { this.m = m; if (!m) return; this.L1 = m.h1.length; this.L2 = m.h2.length; this.xb = new Float32Array(this.L1 * 2); this.vb = new Float32Array(this.L2 * 2); this.p1 = 0; this.p2 = 0; }
      g(u) { const m = this.m, g = m.g; if (u <= m.lo) return Math.max(-m.vmax, g[0] + (u - m.lo) * m.slopeLo); if (u >= m.hi) return Math.min(m.vmax, g[g.length - 1] + (u - m.hi) * m.slopeHi); const t = ((u - m.lo) / (m.hi - m.lo)) * (g.length - 1), i = t | 0, f = t - i; return g[i] + f * ((i + 1 < g.length ? g[i + 1] : g[i]) - g[i]); }
      process(inputs, outputs) {
        const inp = inputs[0], out = outputs[0][0]; if (!out) return true;
        const n = out.length, chs = inp.length;
        const peak = [0];
        const recBuf = this.rec ? new Float32Array(n) : null;
        for (let i = 0; i < n; i++) {
          let x = 0;
          if (chs) x = this.ch >= 0 && this.ch < chs ? inp[this.ch][i] : (inp[0][i] + (chs > 1 ? inp[1][i] : 0)) / Math.min(2, chs);
          if (recBuf) recBuf[i] = x;
          const a = Math.abs(x); if (a > peak[0]) peak[0] = a;
          const xv = x * this.inGain; // volts at the pedal input
          let y = xv;
          if (this.m && !this.bypass) {
            const m = this.m, L1 = this.L1, L2 = this.L2;
            this.xb[this.p1] = xv; this.xb[this.p1 + L1] = xv;
            let u = 0; const h1 = m.h1, xb = this.xb, b1 = this.p1 + L1;
            for (let k = 0; k < L1; k++) u += h1[k] * xb[b1 - k];
            this.p1 = (this.p1 + 1) % L1;
            const v = this.g(u);
            this.vb[this.p2] = v; this.vb[this.p2 + L2] = v;
            let s = 0; const h2 = m.h2, vb = this.vb, b2 = this.p2 + L2;
            for (let k = 0; k < L2; k++) s += h2[k] * vb[b2 - k];
            this.p2 = (this.p2 + 1) % L2;
            y = s;
          }
          out[i] = y * 0.5; // 1 V peak at the amp input = 0 dBFS, as in rendering
        }
        this.port.postMessage({ peak: peak[0], rec: recBuf });
        return true;
      }
    }
    registerProcessor('wamplame-live', WamplameLive);`;

  const L = { stream: null, src: null, node: null, chain: [], model: null, modelKey: null, inGain: 2, on: false, bypass: false, recording: null, peak: 0, raf: 0, fitting: false, cancel: false };
  W.liveState = L;
  try { const g = parseFloat(localStorage.getItem('wamplame.inGain')); if (g > 0) L.inGain = g; } catch {}

  async function makeNode(ctx) {
    try {
      if (!ctx.__wlLive) { await ctx.audioWorklet.addModule('data:application/javascript;base64,' + btoa(PROC)); ctx.__wlLive = true; }
      const node = new AudioWorkletNode(ctx, 'wamplame-live', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = (e) => onBlock(e.data);
      return { node, post: (d) => node.port.postMessage(d), kind: 'worklet' };
    } catch (e) {
      // fallback: main-thread processing (more latency, but works everywhere)
      const sp = ctx.createScriptProcessor(512, 2, 1);
      const P = new Function('AudioWorkletProcessor', 'registerProcessor', PROC.replace("registerProcessor('wamplame-live', WamplameLive);", 'return WamplameLive;'))(class { constructor() { this.port = {}; } }, () => {});
      const p = new P();
      p.port.postMessage = (d) => onBlock(d);
      sp.onaudioprocess = (ev) => { const ib = ev.inputBuffer, ins = []; for (let c = 0; c < ib.numberOfChannels; c++) ins.push(ib.getChannelData(c)); p.process([ins], [[ev.outputBuffer.getChannelData(0)]]); };
      return { node: sp, post: (d) => p.port.onmessage({ data: d }), kind: 'script' };
    }
  }
  function onBlock(d) {
    L.peak = Math.max(L.peak * 0.9, d.peak);
    if (L.recording && d.rec) { L.recording.chunks.push(d.rec); L.recording.len += d.rec.length; if (L.recording.len >= L.recording.max) stopRecording(); }
  }

  // amp chain for live use (same amps as rendering, plus cabinet and room)
  function liveChain(ctx, amp) {
    const B = AI().BUILTIN_AMPS;
    const biq = (t, f, g = 0, q = 0.707) => { const x = ctx.createBiquadFilter(); x.type = t; x.frequency.value = f; x.gain.value = g; x.Q.value = q; return x; };
    const n = {
      gain: (g) => { const x = ctx.createGain(); x.gain.value = g; return x; },
      shape: (g, bias) => { const x = ctx.createWaveShaper(); x.curve = AI().curve(g, bias); x.oversample = '4x'; return x; },
      hp: (f) => biq('highpass', f), lp: (f) => biq('lowpass', f), peak: (f, g, q) => biq('peaking', f, g, q), shelf: (t, f, g) => biq(t, f, g),
      cab: () => [AI().convolver(ctx, W.dsp.cabIR(ctx.sampleRate))],
    };
    const nodes = amp === 'direct' ? [] : B[amp] ? B[amp].chain(n) : B.clean.chain(n);
    return nodes;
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
    p.post({ inGain: L.inGain, bypass: true, model: null, ch: +($('#lv-ch') ? $('#lv-ch').value : -1) });
    L.master = ctx.createGain(); L.master.gain.value = 0;
    L.master.connect(ctx.destination);
    rebuildChain();
    meter();
    return p.kind;
  }
  function rebuildChain() {
    if (!L.proc) return;
    const ctx = AI().ac();
    try { L.proc.node.disconnect(); } catch {}
    for (const n of L.chain) try { n.disconnect(); } catch {}
    const amp = $('#au-amp') ? $('#au-amp').value : 'clean';
    L.chain = liveChain(ctx, amp === 'nam' ? 'clean' : amp);
    let prev = L.proc.node;
    for (const n of L.chain) { prev.connect(n); prev = n; }
    const room = AI().convolver(ctx, W.dsp.roomIR(ctx.sampleRate)), wet = ctx.createGain(); wet.gain.value = $('#au-room') && $('#au-room').checked ? 0.22 : 0;
    prev.connect(L.master); prev.connect(room); room.connect(wet); wet.connect(L.master);
    L.chain.push(room, wet);
  }
  function disconnect() {
    cancelAnimationFrame(L.raf);
    if (L.stream) L.stream.getTracks().forEach((t) => t.stop());
    for (const n of [L.src, L.proc && L.proc.node, L.master, ...L.chain]) if (n) try { n.disconnect(); } catch {}
    Object.assign(L, { stream: null, src: null, proc: null, master: null, chain: [], on: false });
  }
  function setLive(on) {
    L.on = on;
    if (!L.proc) return;
    L.proc.post({ bypass: L.bypass || !L.model, model: on ? L.model : null });
    L.master.gain.setTargetAtTime(on ? Math.pow(+($('#lv-vol') ? $('#lv-vol').value : 60) / 100, 2) * 0.6 : 0, AI().ac().currentTime, 0.02);
    pill();
  }
  function meter() {
    const tick = () => {
      const bar = $('#lv-meter'); if (!bar) { L.raf = requestAnimationFrame(tick); return; }
      const db = 20 * Math.log10(L.peak + 1e-9), v = L.peak * L.inGain;
      bar.style.width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
      bar.classList.toggle('hot', db > -3);
      $('#lv-level').textContent = L.peak < 1e-4 ? 'No signal yet: play a few notes.' : `${db.toFixed(0)} dBFS · about ${W.formatVolts(v)} at the pedal input${db > -3 ? ' · too hot, turn the interface gain down' : ''}`;
      L.raf = requestAnimationFrame(tick);
    };
    L.raf = requestAnimationFrame(tick);
  }
  // calibration: the loudest strum in 4 seconds is set to the chosen guitar level
  function calibrate() {
    const target = +($('#au-level') ? $('#au-level').value : 0.3) * 1.5;
    let max = 0; const t0 = performance.now();
    const btn = $('#lv-cal'); btn.disabled = true;
    const tick = () => {
      max = Math.max(max, L.peak);
      const left = 4 - (performance.now() - t0) / 1000;
      if (left > 0) { btn.textContent = `Strum hard… ${left.toFixed(1)} s`; requestAnimationFrame(tick); return; }
      btn.disabled = false; btn.textContent = 'Set my level';
      if (max < 0.003) { note('No guitar heard. Check the interface input and its gain knob.', true); return; }
      L.inGain = target / max;
      try { localStorage.setItem('wamplame.inGain', String(L.inGain)); } catch {}
      if (L.proc) L.proc.post({ inGain: L.inGain });
      note(`Level set: your hardest strum is now about ${W.formatVolts(target)} at the pedal, like ${target > 1 ? 'hot' : 'typical'} pickups.`);
    };
    requestAnimationFrame(tick);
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
    note(`Recorded ${(data.length / R).toFixed(1)} s. It's now the guitar in Hear it: press Render for the exact sound through your circuit.`);
  }
  function note(t, bad) { const m = $('#lv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }

  const docKey = () => JSON.stringify({ p: W.app.doc.parts, w: W.app.doc.wires, pw: W.app.doc.power, c: W.app.doc.customPower, l: $('#au-level') ? $('#au-level').value : '' });
  async function prepare() {
    if (L.fitting) return;
    L.fitting = true; L.cancel = false;
    $('#lv-fit').disabled = true;
    try {
      const m = await fit(W.app.doc, +($('#au-level') ? $('#au-level').value : 0.3), (p) => note(`Measuring your circuit for live play… ${Math.round(p * 100)}%`), () => L.cancel);
      L.model = m; L.modelKey = docKey();
      const pct = Math.round(m.match * 100);
      note(`Live model ready: it matches the exact simulation ${pct}%${pct >= 90 ? ' (very close)' : pct >= 75 ? ' (close; Render for the exact sound)' : ' (rough: this circuit is hard to approximate, so use Render for the real thing)'}.`);
      if (L.on) setLive(true);
      updateButtons();
    } catch (e) { note(e.message === 'cancelled' ? 'Cancelled.' : e.message, true); }
    L.fitting = false; $('#lv-fit').disabled = false;
  }
  // a small indicator in the top bar while playing live, so it keeps going while you edit
  function pill() {
    let el = $('#live-pill');
    if (!L.on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'live-pill'; el.className = 'live-pill'; $('.top .spacer').after(el); }
    const stale = L.model && L.modelKey !== docKey();
    el.innerHTML = `<span class="dot"></span> Live guitar${L.bypass ? ' (pedal off)' : ''}${stale ? ' · <button data-lp="upd" title="The circuit changed; re-measure it for live play">update</button>' : ''} <button data-lp="byp" title="Switch the pedal on or off">${L.bypass ? 'pedal on' : 'pedal off'}</button> <button data-lp="stop" title="Stop live play">stop</button>`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-lp]'); if (!b) return;
      if (b.dataset.lp === 'stop') { setLive(false); pill(); if ($('#lv-live')) updateButtons(); }
      else if (b.dataset.lp === 'byp') { L.bypass = !L.bypass; L.proc && L.proc.post({ bypass: L.bypass }); pill(); }
      else if (b.dataset.lp === 'upd') { quickUpdate(); }
    };
  }
  async function quickUpdate() {
    if (L.fitting) return;
    L.fitting = true;
    const el = $('#live-pill'); if (el) el.innerHTML = '<span class="dot"></span> Live guitar · updating…';
    try { L.model = await fit(W.app.doc, +($('#au-level') ? $('#au-level').value : 0.3), () => {}, () => false); L.modelKey = docKey(); if (L.on) setLive(true); }
    catch (e) { W.app.status && W.app.status('Live update failed: ' + e.message); }
    L.fitting = false; pill();
  }
  W.liveCircuitChanged = () => { if (L.on) pill(); };
  function updateButtons() {
    pill();
    if (!$('#lv-live')) return;
    const ok = !!L.proc;
    $('#lv-cal').disabled = !ok; $('#lv-rec').disabled = !ok; $('#lv-live').disabled = !ok || !L.model; $('#lv-byp').disabled = !ok || !L.model;
    $('#lv-live').textContent = L.on ? '■ Stop live play' : '▶ Play live through the pedal';
    $('#lv-byp').textContent = L.bypass ? 'Pedal: OFF (bypassed)' : 'Pedal: ON';
    const stale = L.model && L.modelKey !== docKey();
    $('#lv-fit').textContent = !L.model ? 'Prepare live mode' : stale ? 'The circuit changed: update live mode' : 'Update live mode';
  }

  async function open() {
    W.app.modal(`<h3>Play your own guitar</h3>
      <p class="muted small">Plug your guitar into an audio interface (or any input) and wear headphones, or the speakers will feed back into the input.</p>
      <ol class="guide">
        <li><b>Connect</b>: <select id="lv-dev"><option value="">Default input</option></select> <select id="lv-ch"><option value="-1">Both channels</option><option value="0">Input 1 only</option><option value="1">Input 2 only</option></select> <button id="lv-connect" class="go">Connect</button></li>
        <li><b>Check the level</b>: <div class="lv-meter"><div id="lv-meter"></div></div><span id="lv-level" class="muted small">Not connected.</span><br><button id="lv-cal" disabled>Set my level</button> <span class="muted small">Strum as hard as you play for 4 seconds.</span></li>
        <li><b>Record a take</b> (exact sound): <button id="lv-rec" disabled>● Record a take</button> <span class="muted small">It becomes the guitar in Hear it; then press Render.</span></li>
        <li><b>Play live</b> (approximate, instant): <button id="lv-fit">Prepare live mode</button> <button id="lv-live" disabled>▶ Play live through the pedal</button> <button id="lv-byp" disabled>Pedal: ON</button>
          <label class="chk">Volume <input type="range" id="lv-vol" min="0" max="100" value="60"></label></li>
      </ol>
      <p id="lv-msg" class="small au-msg"></p>
      <p class="note">Live mode uses a fast stand-in for your circuit, measured from the exact simulation; the match is shown when it's ready. The amp and room settings from Hear it apply. Recording plus Render always gives the exact sound.</p>`);
    $('#modal .modal-box').classList.add('wide');
    try { (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Input ${i + 1}`; $('#lv-dev').appendChild(o); }); } catch {}
    $('#lv-connect').addEventListener('click', async () => {
      try {
        const kind = await connect($('#lv-dev').value);
        note(`Connected${kind === 'script' ? ' (compatibility mode: a little more delay)' : ''}. Latency about ${Math.round((AI().ac().baseLatency + (AI().ac().outputLatency || 0)) * 1000) || 10} ms plus your interface.`);
        // device names appear only after permission
        const sel = $('#lv-dev'); const cur = sel.value; sel.innerHTML = '<option value="">Default input</option>';
        (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Input ${i + 1}`; sel.appendChild(o); });
        sel.value = cur;
      } catch (e) { note("Couldn't open the input: " + e.message + '. Allow microphone access when the browser asks.', true); }
      updateButtons();
    });
    $('#lv-ch').addEventListener('change', () => L.proc && L.proc.post({ ch: +$('#lv-ch').value }));
    $('#lv-cal').addEventListener('click', calibrate);
    $('#lv-rec').addEventListener('click', () => (L.recording ? stopRecording() : startRecording()));
    $('#lv-fit').addEventListener('click', prepare);
    $('#lv-live').addEventListener('click', () => { if (!L.on && L.modelKey !== docKey()) note('The circuit changed since live mode was prepared; press Update live mode for an accurate sound.'); setLive(!L.on); updateButtons(); });
    $('#lv-byp').addEventListener('click', () => { L.bypass = !L.bypass; if (L.proc) L.proc.post({ bypass: L.bypass }); updateButtons(); });
    $('#lv-vol').addEventListener('input', () => { if (L.on && L.master) L.master.gain.value = Math.pow(+$('#lv-vol').value / 100, 2) * 0.6; });
    if (L.proc) { $('#lv-level').textContent = ''; meter(); }
    updateButtons();
  }
  W.openGuitar = open;
  W.liveRebuildChain = () => rebuildChain();
})();
