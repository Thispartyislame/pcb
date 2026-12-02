// Hearing the circuit: guitar clips, file loading, chunked ngspice rendering,
// built-in amps, .nam amp models, playback and WAV export.
(function () {
  const W = (window.W = window.W || {});
  const RATE = 48000;
  const $ = (s) => document.querySelector(s);

  // ---------------- synthesized guitar clips (plucked-string synthesis) ----------------
  const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // One plucked string: a delay-line (Karplus-Strong) string read at a moving fractional position,
  // so its pitch can bend. Real-guitar details matter most under distortion, which flattens every
  // note to the same loudness and makes anything too perfect sound like a synth:
  //  - each string a few cents out of tune, and slightly sharp at the pick attack, settling
  //  - two vibration directions, a hair apart in pitch, so the tone shimmers as it decays
  //  - vibrato on long notes, a short pick scrape, and the pickup's comb filtering
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;
  // notes starting at or after noteCut seconds are left out (makeClip's `until`, for seamless loops)
  let noteCut = Infinity;
  function pluck(out, rate, t0, midi, dur, amp, o = {}) {
    if (t0 >= noteCut) return;
    const cents = (o.detune ?? 4) * gauss(); // this string's tuning error
    const f = midiHz(midi) * Math.pow(2, cents / 1200);
    amp *= 0.85 + 0.3 * Math.random(); // players never hit two notes exactly the same
    const decay = o.mute ? 0.93 : o.decay ?? 0.9975;
    const start = Math.floor(t0 * rate), total = Math.floor((dur + (o.mute ? 0.05 : 0.12)) * rate);
    const relAt = Math.floor(dur * rate);
    const soft = o.mute ? 0.25 : o.bright ?? 0.55;
    const pickPos = o.pick ?? 0.13;
    const vib = !o.mute && dur > 0.6 ? (o.vib ?? 5) : 0; // cents of vibrato on long notes
    const vibRate = 4.8 + Math.random() * 1.4, vibPh = Math.random() * 6.28;
    // two polarisations: the second is weaker, slightly detuned and decays a little faster
    const pols = [{ gain: 1, det: 0, dec: decay }, { gain: o.mute ? 0.15 : 0.32, det: 0.6 + 0.6 * Math.random(), dec: decay * 0.9996 }];
    const mix = new Float32Array(total);
    for (const pz of pols) {
      const f1 = f * Math.pow(2, pz.det / 1200), N0 = rate / f1;
      const L = Math.ceil(N0 * 1.02) + 4, buf = new Float32Array(L);
      // excitation: the string's shape when the pick lets go (a triangle peaking at the pick point)
      // plus a little noise for the pick scrape, softened for palm mutes
      let lp = 0;
      const n0 = Math.floor(N0), pk = Math.max(2, Math.round(n0 * pickPos));
      for (let q = 0; q < n0; q++) {
        const tri = q < pk ? q / pk : (n0 - q) / (n0 - pk);
        lp += soft * ((Math.random() * 2 - 1) - lp);
        buf[q] = 0.8 * (tri - 0.5) + 0.35 * lp;
      }
      let w = n0 % L, prev = 0;
      for (let q = 0; q < total; q++) {
        const tsec = q / rate;
        // pitch: a few cents sharp right after the pick (the string is stretched), then vibrato
        const bend = (o.mute ? 3 : 7) * Math.exp(-tsec / 0.07) + (vib ? vib * Math.min(1, Math.max(0, (tsec - 0.25) / 0.3)) * Math.sin(2 * Math.PI * vibRate * tsec + vibPh) : 0);
        const N = N0 / Math.pow(2, bend / 1200);
        let r = w - N; while (r < 0) r += L;
        const ri = Math.floor(r), fr = r - ri;
        const y = buf[ri] + fr * (buf[(ri + 1) % L] - buf[ri]);
        let d = pz.dec;
        if (q > relAt) d *= 0.985; // note released: damp quickly
        const nv = d * 0.5 * (y + prev);
        prev = y;
        buf[w] = nv;
        w = (w + 1) % L;
        mix[q] += pz.gain * y;
      }
    }
    // pick scrape: a few milliseconds of bright noise at the attack
    const scrape = Math.floor(rate * 0.004);
    for (let q = 0, hp = 0, last = 0; q < scrape && q < total; q++) { const nz = Math.random() * 2 - 1; hp = nz - last; last = nz; mix[q] += (o.mute ? 0.03 : 0.06) * hp * (1 - q / scrape); }
    // pickup sees the string minus its reflection from the pick point (comb filter)
    const pickD = Math.max(1, Math.round((rate / f) * pickPos));
    for (let q = 0; q < total && start + q < out.length; q++) out[start + q] += amp * (mix[q] - (q >= pickD ? mix[q - pickD] : 0));
  }
  function strum(out, rate, t, notes, dur, amp, o = {}) {
    if (t >= noteCut) return; // a strum is in or out as a whole, by where it is meant to start
    const cut = noteCut; noteCut = Infinity;
    try { strumNotes(out, rate, t, notes, dur, amp, o); } finally { noteCut = cut; }
  }
  function strumNotes(out, rate, t, notes, dur, amp, o) {
    const order = o.up ? notes.slice().reverse() : notes;
    t += 0.004 * gauss(); // nobody strums exactly on the grid
    const sp = (o.spread ?? 0.012) * (0.8 + 0.4 * Math.random());
    order.forEach((m, i) => pluck(out, rate, t + i * sp + 0.0015 * gauss(), m, dur - i * 0.012, amp * (o.up ? 0.8 : 1) * (1 - 0.05 * i * Math.random()), o));
  }
  const CH = {
    G: [43, 47, 50, 55, 59, 67], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66], Am: [45, 52, 57, 60, 64], Em: [40, 47, 52, 55, 59, 64],
    E5: [40, 47, 52], A5: [45, 52, 57], D5: [50, 57, 62], G5: [43, 50, 55], C5: [48, 55, 60], F5: [41, 48, 53],
  };
  // loop: seconds of a short musical phrase at the start (a bar, two chords...), used by the pedal
  // view so the first sound and every knob change render quickly
  const CLIPS = [
    {
      id: 'riff', name: 'Power-chord riff', secs: 6.2, loop: 2.05,
      make(o, r) {
        const q = 0.25; let t = 0.05;
        for (let bar = 0; bar < 2; bar++) {
          for (let i = 0; i < 4; i++) { strum(o, r, t, CH.E5, q * 0.9, 0.9, { mute: true, spread: 0.006 }); t += q; }
          strum(o, r, t, CH.G5, q * 2, 1, { spread: 0.008 }); t += q * 2;
          strum(o, r, t, CH.A5, q * 2, 1, { spread: 0.008 }); t += q * 2;
        }
        strum(o, r, t, CH.C5, q * 2, 1); t += q * 2; strum(o, r, t, CH.D5, q * 2, 1); t += q * 2;
        strum(o, r, t, CH.E5, 1.1, 1, { spread: 0.01 });
      },
    },
    {
      id: 'chords', name: 'Open chords, strummed', secs: 6.6, loop: 2.13,
      make(o, r) {
        let t = 0.05; const q = 0.4;
        for (const c of ['G', 'C', 'D', 'G']) {
          strum(o, r, t, CH[c], q * 1.6, 0.8); t += q;
          strum(o, r, t, CH[c], q * 0.9, 0.5, { up: true }); t += q * 0.5;
          strum(o, r, t, CH[c], q * 1.2, 0.7); t += q * 0.5;
          strum(o, r, t, CH[c], q * 0.9, 0.5, { up: true }); t += q * 0.6;
        }
        strum(o, r, t, CH.G, 1.6, 0.9);
      },
    },
    {
      id: 'lead', name: 'Single-note lead', secs: 6, loop: 2.3,
      make(o, r) {
        const ph = [[57, 0.25], [60, 0.25], [62, 0.25], [64, 0.5], [67, 0.25], [69, 0.75], [67, 0.25], [64, 0.25], [62, 0.5], [60, 0.25], [57, 1.0], [64, 0.25], [62, 0.25], [60, 0.25], [57, 1.1]];
        let t = 0.05;
        for (const [m, d] of ph) { pluck(o, r, t, m, d * 1.05, 1, { bright: 0.7, decay: 0.998 }); t += d; }
      },
    },
    {
      id: 'arp', name: 'Clean arpeggio', secs: 6.5, loop: 3.09,
      make(o, r) {
        let t = 0.05; const q = 0.19;
        for (const c of ['Am', 'C', 'G', 'D']) {
          const ns = CH[c].slice(-4);
          for (const m of [ns[0], ns[1], ns[2], ns[3], ns[2], ns[1], ns[3], ns[2]]) { pluck(o, r, t, m, 1.3, 0.7, { bright: 0.45 }); t += q; }
        }
        strum(o, r, t, CH.Am, 1.4, 0.7);
      },
    },
    {
      id: 'chug', name: 'Low E chug', secs: 4.4, loop: 2.05,
      make(o, r) {
        const q = 0.125; let t = 0.05;
        const pat = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 2, 2];
        for (let rep = 0; rep < 2; rep++) for (const a of pat) {
          if (a === 2) strum(o, r, t, CH.F5, q * 0.95, 1, { spread: 0.005 });
          else pluck(o, r, t, 40, q * 0.9, a ? 1.1 : 0.75, { mute: true });
          t += q;
        }
        strum(o, r, t, CH.E5, 0.4, 1, { spread: 0.006 });
      },
    },
    {
      id: 'sustain', name: 'Sustained notes', secs: 6, loop: 2.95,
      make(o, r) { pluck(o, r, 0.05, 57, 2.9, 1, { decay: 0.9993, bright: 0.6 }); pluck(o, r, 3.0, 64, 2.9, 1, { decay: 0.9993, bright: 0.6 }); },
    },
  ];
  W.CLIPS = CLIPS;
  // opts.until: leave out notes that start at or after this many seconds (they still ring on)
  function makeClip(id, opts = {}) {
    const c = CLIPS.find((x) => x.id === id);
    const out = new Float32Array(Math.ceil(c.secs * RATE));
    noteCut = opts.until ?? Infinity;
    try { c.make(out, RATE); } finally { noteCut = Infinity; }
    // a magnetic pickup: resonant peak from its coil and cable, rolling off above it
    const D = W.dsp;
    D.filter(out, D.biquad('highpass', 75, 0.7, RATE));
    D.filter(out, D.biquad('peaking', 3200, 1.4, RATE, 5));
    D.filter(out, D.biquad('lowpass', 5500, 0.6, RATE));
    D.filter(out, D.biquad('peaking', 220, 1, RATE, 1.5));
    return normalize(out);
  }
  // The clip's `loop` seconds as a seamless loop: only the notes played inside the loop, and whatever
  // still rings past its end wraps round onto the start (as it would when the phrase repeats), so the
  // loop has no cut-off notes and no click where it wraps.
  function loopClip(id) {
    const c = CLIPS.find((x) => x.id === id), n = Math.round(c.loop * RATE);
    const full = makeClip(id, { until: c.loop - 0.02 }), o = new Float32Array(n);
    for (let i = 0; i < full.length; i++) o[i % n] += full[i];
    return normalize(o);
  }
  // a recording as a loop of n samples: the end crossfades into the start (30 ms) so it wraps smoothly
  function loopRecording(f, n) {
    const xf = Math.round(0.03 * RATE);
    if (f.length < n + xf) {
      // shorter than the loop: play it all, with short fades so the wrap doesn't click
      const o = normalize(Float32Array.from(f)), m = Math.min(o.length >> 2, Math.round(0.01 * RATE));
      for (let i = 0; i < m; i++) { const w = i / m; o[i] *= w; o[o.length - 1 - i] *= w; }
      return o;
    }
    const o = Float32Array.from(f.subarray(0, n));
    for (let i = 0; i < xf; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / xf); o[i] = f[i] * w + f[n + i] * (1 - w); }
    return normalize(o);
  }
  function normalize(a) {
    let m = 0; for (const v of a) m = Math.max(m, Math.abs(v));
    if (m > 0) for (let i = 0; i < a.length; i++) a[i] /= m;
    return a;
  }

  // ---------------- browser audio helpers ----------------
  let actx = null;
  const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
  async function resample(data, from, to) {
    if (from === to) return data;
    const len = Math.max(1, Math.round((data.length * to) / from));
    const oc = new OfflineAudioContext(1, len, to);
    const b = oc.createBuffer(1, data.length, from);
    b.copyToChannel(data, 0);
    const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start();
    return (await oc.startRendering()).getChannelData(0).slice();
  }
  async function decodeFile(file) {
    const buf = await ac().decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels; }
    return resample(mono, buf.sampleRate, RATE);
  }

  // ---------------- your own speaker cabinet (impulse response file) ----------------
  // The designed cabinet (W.dsp.cabIR) is the default. A loaded .wav impulse response replaces it
  // everywhere the cabinet is used once chosen. Stored at 48 kHz (first channel, silence trimmed,
  // at most IR_MAX seconds, as loud as the designed cabinet) and remembered in localStorage.
  const IR_MAX = 0.5, IR_STORE = 'wamplame.cabIR', BUILTIN_CAB = 'Built-in (designed)';
  const CAB = { ir: null, name: '', note: '', hash: '', use: false, byRate: {}, subs: new Set(), saved: true };
  const b64 = { enc(f32) { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
    dec(str) { const s = atob(str), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); } };
  function irHash(h) { let x = 2166136261 >>> 0; for (let i = 0; i < h.length; i += 7) { x ^= Math.round(h[i] * 1e6) & 0xffff; x = Math.imul(x, 16777619) >>> 0; } return (x >>> 0).toString(36) + h.length; }
  // first channel at 48 kHz -> trimmed, capped, faded and level-matched impulse response
  function prepareIR(d) {
    for (let i = 0; i < d.length; i++) if (!Number.isFinite(d[i])) throw new Error('That file looks damaged: some of its samples are not valid numbers, so it could not be used safely.');
    let peak = 0, pk = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) { peak = a; pk = i; } }
    if (!(peak > 1e-5)) throw new Error('That file is silent, so there is no cabinet sound in it.');
    // leading silence adds delay (and latency when playing live): start just before the sound does
    let a = 0; while (a < pk && Math.abs(d[a]) < peak * 0.01) a++;
    a = Math.max(0, a - 16);
    // trailing silence: stop where it has died away to -60 dB of the peak, and at IR_MAX seconds
    let e = d.length - 1; while (e > pk && Math.abs(d[e]) < peak * 1e-3) e--;
    e = Math.min(e + 1, a + Math.round(IR_MAX * RATE), d.length);
    const h = Float32Array.from(d.subarray(a, e));
    const fade = Math.min(h.length >> 2, Math.round(0.005 * RATE));
    for (let i = 0; i < fade; i++) h[h.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    const ref = W.dsp.bandPower(W.dsp.designedCabIR(RATE), RATE), mine = W.dsp.bandPower(h, RATE);
    if (!(mine > 1e-14)) throw new Error('That file has almost no sound in the guitar range (150 Hz to 5 kHz), so it does not look like a speaker cabinet.');
    let g = Math.sqrt(ref / mine), limited = false;
    // Loudness is matched over the guitar range, but a file with lots of deep bass or a DC offset (a
    // step rather than a click) can then be far louder outside it. Keep its worst-case peak gain (the
    // sum of |h|, which also bounds the bass/DC gain) within 3x the designed cabinet's.
    const l1 = (a) => { let s = 0; for (const v of a) s += Math.abs(v); return s; };
    const cap = (3 * l1(W.dsp.designedCabIR(RATE))) / Math.max(1e-12, l1(h));
    if (g > cap) { g = cap; limited = true; }
    for (let i = 0; i < h.length; i++) h[i] *= g;
    return { h, limited };
  }
  function wavInfo(bytes) {
    // the sample rate and format from a WAV header, only to tell the user what was converted
    const v = new DataView(bytes);
    if (bytes.byteLength < 44 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) return null;
    for (let o = 12; o + 8 <= bytes.byteLength;) {
      const id = v.getUint32(o), len = v.getUint32(o + 4, true);
      if (id === 0x666d7420) return { ch: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true), fmt: v.getUint16(o + 8, true) };
      o += 8 + len + (len & 1);
    }
    return null;
  }
  function cabChanged() { for (const cb of CAB.subs) try { cb(W.cab.get()); } catch (e) { console.error(e); } }
  function cabSave() {
    try {
      if (!CAB.ir) localStorage.removeItem(IR_STORE);
      else localStorage.setItem(IR_STORE, JSON.stringify({ name: CAB.name, note: CAB.note, use: CAB.use, data: b64.enc(CAB.ir) }));
      CAB.saved = true;
    } catch { CAB.saved = false; }
  }
  function setIR(h, name, note) { CAB.ir = h; CAB.name = name; CAB.note = note || ''; CAB.hash = irHash(h); CAB.byRate = { [RATE]: h }; CAB.use = true; }
  try {
    const st = JSON.parse(localStorage.getItem(IR_STORE) || 'null');
    if (st && st.data) { setIR(b64.dec(st.data), st.name || 'Cabinet IR', st.note); CAB.use = st.use !== false; }
  } catch {}
  W.cab = {
    // { kind: 'builtin' | 'file', name, file (name of the loaded file, even while the built-in one is in use), seconds, note, saved }
    get: () => ({ kind: CAB.use && CAB.ir ? 'file' : 'builtin', name: CAB.use && CAB.ir ? CAB.name : BUILTIN_CAB, file: CAB.ir ? CAB.name : null, seconds: CAB.ir ? CAB.ir.length / RATE : 0, note: CAB.note, saved: CAB.saved }),
    name: () => (CAB.use && CAB.ir ? CAB.name : BUILTIN_CAB),
    hasFile: () => !!CAB.ir,
    // goes into every cache key that covers the amp/cabinet sound
    key: () => (CAB.use && CAB.ir ? 'ir:' + CAB.hash : 'designed'),
    // the impulse response at a sample rate, or null when the designed cabinet is in use
    ir(rate) {
      if (!CAB.use || !CAB.ir) return null;
      rate = Math.round(rate || RATE);
      return CAB.byRate[rate] || (CAB.byRate[rate] = W.dsp.resampleSync(CAB.ir, RATE, rate, true));
    },
    async loadFile(file) {
      if (!file) throw new Error('No file chosen.');
      if (file.size > 25e6) throw new Error(`"${file.name}" is ${(file.size / 1e6).toFixed(0)} MB. A cabinet impulse response is a short recording (usually well under 1 MB).`);
      const bytes = await file.arrayBuffer();
      const info = wavInfo(bytes);
      let buf;
      // decoding in a 48 kHz context converts any sample rate to 48 kHz
      try { buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.slice(0)); }
      catch { throw new Error(`"${file.name}" isn't an audio file this browser can read. Cabinet impulse responses are usually .wav files.`); }
      if (buf.duration > 10) throw new Error(`"${file.name}" is ${buf.duration.toFixed(0)} seconds long. A cabinet impulse response is a click-like recording, usually under a second: this looks like music or a long recording instead.`);
      const { h, limited } = prepareIR(buf.getChannelData(0));
      const parts = [];
      if (limited) parts.push('turned down: it has a lot of very deep bass or a DC offset');
      if (info && info.rate && info.rate !== RATE) parts.push(`converted from ${info.rate / 1000} kHz`);
      if (buf.numberOfChannels > 1 || (info && info.ch > 1)) parts.push('first channel used');
      if (buf.duration > IR_MAX + 0.02 && h.length >= IR_MAX * RATE - 1) parts.push(`shortened to ${IR_MAX} s`);
      setIR(h, file.name.replace(/\.(wav|wave|aiff?|flac)$/i, ''), parts.join(', '));
      cabSave(); cabChanged();
      return W.cab.get();
    },
    // 'builtin' or 'file' (keeps a loaded file so you can switch back and forth)
    use(kind) {
      const u = kind === 'file' && !!CAB.ir;
      if (u === CAB.use) return;
      CAB.use = u; cabSave(); cabChanged();
    },
    // forget the loaded file and go back to the designed cabinet
    clear() { const had = !!CAB.ir; CAB.ir = null; CAB.name = ''; CAB.note = ''; CAB.hash = ''; CAB.byRate = {}; CAB.use = false; cabSave(); if (had) cabChanged(); },
    onChange(cb) { CAB.subs.add(cb); return () => CAB.subs.delete(cb); },
    BUILTIN: BUILTIN_CAB,
  };

  // ---------------- circuit rendering (chunked transient) ----------------
  // opts.allNodes: also return every node's waveform ({ out, nodes: { name: Float32Array } }, 48 kHz only)
  // opts.chunk: seconds per ngspice run (default 0.05; shorter = shorter main-thread freezes)
  // opts.targetMs: adapt the chunk length so each ngspice run takes about this long
  // opts.pause: async function awaited between chunks instead of a plain yield (low-priority work)
  W.renderCircuit = async function (doc, volts, quality, onProgress, isCancelled, opts = {}) {
    doc = JSON.parse(JSON.stringify(doc)); // a snapshot: knob moves during the render must not mix settings
    const rate = opts.rate || (quality === 'best' ? 48000 : 24000);
    const pre = W.build(doc);
    if (!pre.netlist) throw new Error((pre.issues.find((i) => i.level === 'error') || { text: 'Fix the problems in the list first.' }).text);
    if (!pre.ctx.inputNet || !pre.ctx.outputNet) throw new Error('Add a Guitar input and an Output so there is somewhere for the sound to go in and come out.');
    const x = await resample(volts, RATE, rate);
    const n = x.length, PRE = Math.round(rate * 0.001);
    // samples per ngspice run; with opts.targetMs it adapts so each run takes about that long
    // (ngspice's cost per sample varies a lot with the signal: loud attacks need more time steps)
    let CHK = Math.round(rate * (opts.chunk || 0.05));
    const CHK_MIN = Math.max(PRE * 3, Math.round(rate * 0.003)), CHK_MAX = Math.round(rate * 0.05);
    const out = new Float32Array(n);
    const nodes = opts.allNodes ? {} : null;
    const D = delaySetup(doc, pre, n);
    W.__lastDelay = D;
    let icLine = null, lIc = null; // node voltages and coil currents carried from one chunk to the next
    // Start from the resting state (.op) nudged by 1 uV on every node of the drawing. A real pedal
    // gets this from noise at power-on; without it an oscillator (like a chorus or phaser LFO) can sit
    // balanced and never start. The first chunk uses 'uic' with every node (internal ones too, not
    // nudged) and every coil current from the .op: without 'uic' ngspice works out its own transient
    // operating point, which can fail ("gmin stepping failed") where .op succeeds, and then the
    // render starts from about 0 V and drifts for a second while bias networks charge.
    // (1 uV: enough to start an LFO; the 1 mV used before made high-gain pedals thump at the start,
    // about 0.2 V at the output of the dual-peak.)
    const NUDGE = 1e-6;
    let startIc = null, startLIc = null;
    {
      const op = await W.sim.run(pre.netlist);
      if (op.result) {
        const skip = new Set(['0', String(pre.ctx.inputNet).toLowerCase()]);
        const railNets = new Set(pre.conn.nets.filter((x) => x.rails && x.rails.size).map((x) => x.name.toLowerCase()));
        // only nets of the drawing (not parts' internal nodes) are nudged, and none touching a coil:
        // two different voltages across an inductor (a DC short) blow up the starting point
        const real = new Set(pre.conn.nets.map((x) => x.name.toLowerCase()));
        for (const p of doc.parts) if (p.type === 'inductor' || p.type === 'xfmr') for (const q of W.PARTS[p.type].pins) { const x = pre.conn.pinNet.get(p.id + ':' + q.n); if (x) skip.add(x.name.toLowerCase()); }
        const ic = [];
        let k = 0;
        startLIc = {};
        for (const d of op.result.data) {
          const li = d.name.match(/^i\((l[^)]*)\)$/i);
          if (li) { startLIc[li[1].toLowerCase()] = d.values[0]; continue; }
          const m = d.name.match(/^v\((.+)\)$/i);
          if (!m || !Number.isFinite(d.values[0])) continue;
          const nm = m[1].toLowerCase(), nudge = real.has(nm) && !skip.has(nm) && !railNets.has(nm);
          ic.push(`v(${m[1]})=${(d.values[0] + (nudge ? (k++ % 2 ? NUDGE : -NUDGE) : 0)).toPrecision(12)}`);
        }
        if (ic.length) startIc = '.ic ' + ic.join(' ');
      }
    }
    for (let s = 0, len = 0; s < n; s += len) {
      if (isCancelled()) throw new Error('cancelled');
      len = Math.min(CHK, n - s);
      const st = s ? s - PRE : 0, ln = len + (s ? PRE : 0), tRun = performance.now();
      const pts = new Array(ln + 1);
      for (let i = 0; i <= ln; i++) pts[i] = (i / rate).toExponential(7) + ' ' + (x[st + i] || 0).toFixed(6);
      const inputPwl = pts.join(' ');
      // delay parts: their outputs come from what went into them earlier. If a chunk needs input it
      // hasn't produced yet (a delay shorter than the chunk, or feedback), run it again with the new input.
      let result, b, pass = 0;
      for (;;) {
        const delayOut = D ? D.outputs(st, ln, s, rate) : null;
        b = W.build(doc, `.tran ${W.spiceNum(1 / rate)} ${W.spiceNum(ln / rate)} 0 ${W.spiceNum(1 / rate)}${icLine || startIc ? ' uic' : ''}`, { inputPwl, interp: true, ic: icLine || startIc, lIc: icLine ? lIc : startLIc, delayOut: delayOut && delayOut.pwl, reltol: opts.reltol || W.__reltol });
        const r = await W.sim.run(b.netlist);
        if (!r.result) throw new Error(W.explainSimError(r.errors, b).text);
        result = r.result; pass++;
        // with 'uic' ngspice solves no operating point, so the results start one step after t = 0.
        // Later chunks don't need t = 0 (it is in their overlap); the first one copies its first step there.
        if (s === 0 && startIc) {
          const t0 = result.data.find((d) => d.name.toLowerCase() === 'time');
          if (t0 && t0.values.length && t0.values[0] > 0) for (const d of result.data) { const v = Array.from(d.values); v.unshift(d === t0 ? 0 : v[0]); d.values = v; }
        }
        if (D) D.passes.push(pass);
        if (!D || !D.record(result, st, s, len, rate) || pass >= D.maxPass) break;
      }
      const vec = (name) => result.data.find((d) => d.name.toLowerCase() === name.toLowerCase());
      const tt = vec('time').values, vo = vec(`v(${b.ctx.outputNet})`).values;
      let kIc = -1;
      for (let j = 0; j < tt.length; j++) {
        const idx = st + Math.round(tt[j] * rate);
        if (idx >= s && idx < s + len) {
          out[idx] = vo[j];
          if (nodes) for (const d of result.data) { const m = d.name.match(/^v\((.+)\)$/i); if (!m || m[1].includes('.')) continue; (nodes[m[1].toLowerCase()] = nodes[m[1].toLowerCase()] || new Float32Array(n))[idx] = d.values[j]; }
        }
        if (idx === s + len - PRE) kIc = j;
      }
      if (kIc < 0) kIc = tt.length - 1;
      const ic = [];
      for (const d of result.data) { const m = d.name.match(/^v\((.+)\)$/i); if (m) ic.push(`v(${m[1]})=${W.spiceNum(d.values[kIc])}`); }
      icLine = '.ic ' + ic.join(' ');
      // coils: 'uic' would restart every inductor at zero current, a small kick each chunk that
      // resonant circuits turn into a 20 Hz buzz; carry their currents over instead
      lIc = {};
      for (const d of result.data) { const m = d.name.match(/^i\((l[^)]*)\)$/i); if (m) lIc[m[1].toLowerCase()] = d.values[kIc]; }
      if (D) D.commit(s, len);
      if (opts.targetMs && s) { const ms = performance.now() - tRun; CHK = Math.round(Math.max(CHK_MIN, Math.min(CHK_MAX, CHK * Math.max(0.5, Math.min(1.5, opts.targetMs / Math.max(1, ms)))))); }
      onProgress((s + len) / n);
      // let the page repaint and handle clicks between chunks (opts.pause: background work waits longer)
      await (opts.pause ? opts.pause() : yieldToBrowser());
    }
    if (nodes) return { out: await resample(out, rate, RATE), nodes };
    return resample(out, rate, RATE);
  };

  // A real task boundary (not just a resolved promise), so the browser can paint and handle input.
  const yieldToBrowser = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
  W.yieldToBrowser = yieldToBrowser;

  // Delay parts (BBD, echo chip) during rendering. Keeps each one's input and control-pin history and
  // produces its output: the input from tau seconds ago (tau set by the control pin), band-limited.
  function delaySetup(doc, built, n) {
    const parts = doc.parts.filter((p) => W.DELAY_PARTS && W.DELAY_PARTS[p.type]);
    if (!parts.length) return null;
    const netOf = (p, pin) => { const x = built.conn.pinNet.get(p.id + ':' + pin); return x ? x.name : '0'; };
    const S = parts.map((p) => {
      const M = W.DELAY_PARTS[p.type];
      return { p, M, ctl: p.type === 'bbd' ? 'cv' : 'time', nin: netOf(p, 'in'), nctl: netOf(p, p.type === 'bbd' ? 'cv' : 'time'), nvdd: netOf(p, 'vdd'), ngnd: netOf(p, 'gnd'),
        hin: new Float32Array(n), hctl: new Float32Array(n), hout: new Float32Array(n), vdd: 0, mid: 0, known: 0, cur: null, first: true };
    });
    const minTau = Math.min(...S.map((d) => d.M.minTau(d.p)));
    const api = {
      S, passes: [],
      maxPass: 8,
      outputs(st, ln, s, rate) {
        const pwl = {};
        for (const d of S) {
          // until a chunk is simulated, assume its input and control pin carry on as they were
          if (d.known < s + ln + 1) { const lastIn = d.known ? d.hin[d.known - 1] : d.hin[0], lastC = d.known ? d.hctl[d.known - 1] : d.hctl[0]; for (let g = d.known; g < Math.min(n, s + ln + 1); g++) { d.hin[g] = lastIn; d.hctl[g] = lastC; } }
          const vals = new Float32Array(ln + 1);
          let y = st > 0 ? d.hout[st - 1] : d.hin[0];
          for (let i = 0; i <= ln; i++) {
            const g = Math.min(n - 1, st + i);
            const tau = d.M.tau(d.p, d.hctl[g], d.vdd), pos = g - tau * rate;
            let xin;
            if (pos <= 0) xin = d.hin[0];
            else { const k = Math.floor(pos), f = pos - k; xin = d.hin[k] + f * ((k + 1 < n ? d.hin[k + 1] : d.hin[k]) - d.hin[k]); }
            const a = 1 - Math.exp((-2 * Math.PI * d.M.cutoff(d.p, tau)) / rate);
            y += a * (xin - y);
            vals[i] = d.M.shape ? d.mid + d.M.shape(y - d.mid) : y;
            if (g < n) d.hout[g] = y;
          }
          d.cur = vals;
          pwl[d.p.id] = Array.from(vals, (v, i) => (i / rate).toExponential(7) + ' ' + v.toFixed(6)).join(' ');
        }
        return { pwl };
      },
      // store what actually arrived at each delay part; returns true if the chunk should be run again
      record(result, st, s, len, rate) {
        const vec = (net) => (net === '0' ? null : result.data.find((d) => d.name.toLowerCase() === `v(${net})`.toLowerCase()));
        const tt = result.data.find((d) => d.name.toLowerCase() === 'time').values;
        let again = false;
        for (const d of S) {
          const vi = vec(d.nin), vc = vec(d.nctl), vv = vec(d.nvdd), vg = vec(d.ngnd);
          let change = 0;
          for (let j = 0; j < tt.length; j++) {
            const g = st + Math.round(tt[j] * rate);
            if (g < s || g >= s + len) continue;
            const gnd = vg ? vg.values[j] : 0;
            const nin = vi ? vi.values[j] : 0, nc = (vc ? vc.values[j] : 0) - gnd;
            change = Math.max(change, Math.abs(nin - d.hin[g]), Math.abs(nc - d.hctl[g]) * 0.1);
            d.hin[g] = nin; d.hctl[g] = nc;
            d.vdd = (vv ? vv.values[j] : 0) - gnd; d.mid = gnd + d.vdd / 2;
          }
          d.known = Math.max(d.known, Math.min(n, s + len));
          // the first chunk starts with the delay line full of the resting input; settle it once
          if (d.first) { d.first = false; d.hin.fill(d.hin[s] || 0, 0, s); again = true; }
          if (change > 2e-4) again = true;
        }
        return again;
      },
      commit() {},
    };
    api.maxPass = Math.min(10, 2 + Math.ceil(0.05 / Math.max(1e-4, minTau)));
    return api;
  }

  // ---------------- amps ----------------
  // Signal reference: 1 V peak at the amp input = 0 dBFS.
  // A WaveShaper hard-clips anything outside -1..1, so each shaper gets headroom: its input is scaled
  // down by SHAPE_RANGE and the curve spans -SHAPE_RANGE..SHAPE_RANGE. Inside -1..1 the result is the
  // same as before; louder signals saturate smoothly instead of clipping (live guitars can be hot).
  const SHAPE_RANGE = 8;
  function curve(gain, bias = 0, range = 1) {
    const c = new Float32Array(range > 1 ? 16385 : 4097), off = Math.tanh(bias), norm = Math.tanh(gain + bias) - off;
    for (let i = 0; i < c.length; i++) { const x = ((i / (c.length - 1)) * 2 - 1) * range; c[i] = (Math.tanh(gain * x + bias) - off) / Math.abs(norm); }
    return c;
  }
  // shaper with headroom, as two nodes: [scale down, curve]
  function shaperNodes(ctx, g, bias) {
    const pre = ctx.createGain(); pre.gain.value = 1 / SHAPE_RANGE;
    const x = ctx.createWaveShaper(); x.curve = curve(g, bias, SHAPE_RANGE); x.oversample = '4x';
    return [pre, x];
  }
  const BUILTIN_AMPS = {
    clean: { name: 'Clean combo', chain: (n) => [n.gain(2), n.shape(1.2), n.shelf('lowshelf', 120, 2), n.peak(700, -2, 0.8), n.shelf('highshelf', 3000, 2), n.gain(0.8), n.shape(0.8), ...n.cab()] },
    crunch: { name: 'Crunch', chain: (n) => [n.hp(110), n.gain(10), n.shape(2.5, 0.2), n.peak(900, 4, 0.9), n.gain(0.5), n.shape(1.5), n.shelf('highshelf', 3500, -2), n.gain(0.7), ...n.cab()] },
    high: { name: 'High gain', chain: (n) => [n.hp(250), n.gain(30), n.shape(3, 0.25), n.lp(6500), n.hp(160), n.gain(6), n.shape(3), n.peak(650, -6, 0.7), n.shelf('lowshelf', 110, 3), n.shelf('highshelf', 2800, 3), n.gain(0.5), ...n.cab()] },
  };
  async function runBuiltin(type, data, trimDb) {
    const oc = new OfflineAudioContext(1, data.length, RATE);
    const b = oc.createBuffer(1, data.length, RATE); b.copyToChannel(data, 0);
    const src = oc.createBufferSource(); src.buffer = b;
    const biq = (t, f, g = 0, q = 0.707) => { const x = oc.createBiquadFilter(); x.type = t; x.frequency.value = f; x.gain.value = g; x.Q.value = q; return x; };
    const n = {
      gain: (g) => { const x = oc.createGain(); x.gain.value = g; return x; },
      shape: (g, bias) => shaperNodes(oc, g, bias),
      hp: (f) => biq('highpass', f), lp: (f) => biq('lowpass', f),
      peak: (f, g, q) => biq('peaking', f, g, q), shelf: (t, f, g) => biq(t, f, g),
      cab: () => [convolver(oc, W.dsp.cabIR(RATE))],
    };
    const nodes = [n.gain(Math.pow(10, trimDb / 20)), ...BUILTIN_AMPS[type].chain(n).flat()];
    let prev = src; for (const x of nodes) { prev.connect(x); prev = x; }
    prev.connect(oc.destination); src.start();
    return (await oc.startRendering()).getChannelData(0).slice();
  }
  function convolver(ctx, ir) {
    const c = ctx.createConvolver(); c.normalize = false;
    const b = ctx.createBuffer(1, ir.length, ctx.sampleRate); b.copyToChannel(ir, 0);
    c.buffer = b; return c;
  }
  // speaker cabinet and/or a small room, applied after the amp
  async function finish(y, { cab, room }) {
    if (!cab && !room) return y;
    const oc = new OfflineAudioContext(1, y.length, RATE);
    const b = oc.createBuffer(1, y.length, RATE); b.copyToChannel(y, 0);
    const src = oc.createBufferSource(); src.buffer = b;
    let node = src;
    if (cab) { const c = convolver(oc, W.dsp.cabIR(RATE)); node.connect(c); node = c; }
    if (room) {
      const r = convolver(oc, W.dsp.roomIR(RATE)), wet = oc.createGain(); wet.gain.value = 0.22;
      node.connect(oc.destination); node.connect(r); r.connect(wet); wet.connect(oc.destination);
    } else node.connect(oc.destination);
    src.start();
    return (await oc.startRendering()).getChannelData(0).slice();
  }
  async function runAmp(amp, volts, trimDb, onProgress, isCancelled, opts = {}) {
    const room = opts.room ?? (document.querySelector('#au-room') ? document.querySelector('#au-room').checked : true);
    if (amp === 'direct') { const g = 0.5 * Math.pow(10, trimDb / 20); return finish(volts.map((v) => v * g), { room }); }
    if (BUILTIN_AMPS[amp]) return finish(await runBuiltin(amp, volts, trimDb), { room });
    const m = S.nam;
    if (!m) throw new Error('Load a .nam amp model first.');
    // calibrate: the model's input level if it states one, else 1 V peak = 0 dBFS
    const fsPeak = m.inputDbu != null ? 0.7746 * Math.pow(10, m.inputDbu / 20) * Math.SQRT2 : 1;
    const g = Math.pow(10, trimDb / 20) / fsPeak;
    let x = volts.map((v) => v * g);
    x = await resample(x, RATE, m.rate);
    const y = await m.process(x, onProgress, isCancelled);
    const cab = opts.cab ?? (document.querySelector('#au-cab') ? document.querySelector('#au-cab').checked : true);
    return finish(await resample(y, m.rate, RATE), { cab, room });
  }

  // ---------------- WAV ----------------
  function wav(data, rate) {
    const b = new ArrayBuffer(44 + data.length * 2), v = new DataView(b);
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true);
    return new Blob([b], { type: 'audio/wav' });
  }

  // ---------------- panel ----------------
  const S = { file: null, fileName: '', nam: null, result: null, dry: null, circuitOut: null, input: null, key: null, ampKey: null, busy: false, cancel: false, playing: null };
  W.audioState = S;

  function panelHtml() {
    return `<h4 class="au-h">Hear it</h4>
      <p class="muted small au-p">Play a guitar through your circuit and an amp.</p>
      <button id="au-guitar" class="au-guitar">🎸 Plug in your own guitar</button>
      <label class="field"><span>1. Guitar</span><select id="au-src">${CLIPS.map((c) => `<option value="${c.id}">${W.esc(c.name)}</option>`).join('')}<option value="file">Your own recording…</option></select></label>
      <div id="au-file-row" class="au-file" hidden><button id="au-file-btn">Choose audio file</button><span id="au-file-name" class="muted small"></span></div>
      <input type="file" id="au-file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg" hidden>
      <label class="field"><span>Guitar level</span><select id="au-level">
        <option value="0.1">Soft single-coil (100 mV peaks)</option><option value="0.3" selected>Humbucker (300 mV peaks)</option><option value="1">Hot pickups, hard playing (1 V peaks)</option></select></label>
      <label class="field"><span>2. Amp</span><select id="au-amp">
        ${Object.entries(BUILTIN_AMPS).map(([k, a]) => `<option value="${k}"${k === 'clean' ? ' selected' : ''}>${a.name}</option>`).join('')}<option value="direct">No amp (raw pedal output, sounds harsh)</option><option value="nam">Your amp model (.nam)</option></select></label>
      <div id="au-nam-row" class="au-file" hidden><button id="au-nam-btn">Load .nam file</button><span id="au-nam-name" class="muted small"></span></div>
      <div id="au-cab-row" hidden><label class="chk"><input type="checkbox" id="au-cab" checked> Add a speaker cabinet (turn off if your model already includes one)</label></div>
      <div class="field au-cabsel"><span>Cabinet</span><div class="au-file"><select id="au-cabsel" aria-label="Speaker cabinet"><option value="builtin">Built-in (designed)</option><option value="file">Your IR file</option></select><button id="au-ir-btn">Load .wav</button></div>
        <span id="au-ir-name" class="muted small"></span></div>
      <input type="file" id="au-ir" accept=".wav,.wave,audio/wav,audio/x-wav,audio/*" hidden>
      <label class="chk au-room"><input type="checkbox" id="au-room" checked> Room sound (a little natural space)</label>
      <input type="file" id="au-nam" accept=".nam,.json" hidden>
      <label class="field"><span>Amp input level <b id="au-trim-v">0 dB</b></span><div class="knob"><input type="range" id="au-trim" min="-24" max="24" step="1" value="0"></div></label>
      <label class="field"><span>Quality</span><select id="au-q"><option value="best" selected>Best (48 kHz, recommended)</option><option value="fast">Fast (24 kHz, quicker but harsher on distortion)</option></select></label>
      <div class="row-btns"><button id="au-render" class="go">3. Render</button><button id="au-cancel" hidden>Cancel</button></div>
      <div class="au-prog" id="au-prog" hidden><div id="au-bar"></div></div>
      <div id="au-msg" class="small au-msg"></div>
      <div class="row-btns au-play">
        <button id="au-play" disabled>▶ Play result</button><button id="au-dry" disabled>▶ Without the pedal</button><button id="au-stop">■ Stop</button>
      </div>
      <div class="row-btns au-play"><label class="chk"><input type="checkbox" id="au-loop"> Loop</label><button id="au-wav" disabled>Download WAV</button></div>
      <label class="field"><span>Volume</span><div class="knob"><input type="range" id="au-vol" min="0" max="100" value="70"></div></label>`;
  }

  function msg(t, bad) { const m = $('#au-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); }
  function progress(f, label) {
    $('#au-prog').hidden = f == null;
    if (f != null) $('#au-bar').style.width = Math.round(f * 100) + '%';
    if (label) msg(label);
  }
  const docKey = () => JSON.stringify({ p: W.app.doc.parts, w: W.app.doc.wires, pw: W.app.doc.power, c: W.app.doc.customPower });
  const srcKey = () => [$('#au-src').value, $('#au-src').value === 'file' ? S.fileName : '', $('#au-level').value, $('#au-q').value].join('|');
  const ampKey = () => [$('#au-amp').value, $('#au-trim').value, S.nam ? S.nam.name : '', $('#au-room').checked, $('#au-cab').checked, W.cab.key()].join('|');

  async function getInput() {
    const lvl = +$('#au-level').value;
    let base;
    if ($('#au-src').value === 'file') {
      if (!S.file) throw new Error('Choose an audio file first.');
      base = normalize(S.file.slice());
    } else base = makeClip($('#au-src').value);
    return base.map((v) => v * lvl);
  }

  async function render() {
    if (S.busy) return;
    stop();
    S.busy = true; S.cancel = false;
    $('#au-render').disabled = true; $('#au-cancel').hidden = false;
    const cancelled = () => S.cancel;
    const t0 = performance.now();
    try {
      const key = docKey() + '#' + srcKey();
      if (S.key !== key || !S.circuitOut) {
        progress(0, 'Simulating the circuit…');
        const input = await getInput();
        S.circuitOut = null;
        const out = await W.renderCircuit(W.app.doc, input, $('#au-q').value, (f) => progress(f * 0.98, `Simulating the circuit… ${Math.round(f * 100)}%`), cancelled);
        S.input = input; S.circuitOut = out;
        S.key = key; S.dry = null;
      }
      const amp = $('#au-amp').value, trim = +$('#au-trim').value;
      progress(0.99, amp === 'nam' ? 'Running the amp model…' : 'Running the amp…');
      S.result = await runAmp(amp, S.circuitOut, trim, (f) => progress(f, `Running the amp model… ${Math.round(f * 100)}%`), cancelled);
      S.ampKey = ampKey();
      S.norm = 0.1 / Math.max(1e-6, W.dsp.rms(S.result)); // about -20 dBFS; the dry version gets the same gain
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      let peak = 0; for (const v of S.circuitOut) peak = Math.max(peak, Math.abs(v));
      msg(`Done in ${secs} s. The pedal's output peaks at ${W.formatVolts(peak)}.`);
      progress(null);
      $('#au-play').disabled = $('#au-dry').disabled = $('#au-wav').disabled = false;
      play('result');
    } catch (e) {
      progress(null);
      msg(e.message === 'cancelled' ? 'Cancelled.' : e.message, e.message !== 'cancelled');
    }
    S.busy = false;
    $('#au-render').disabled = false; $('#au-cancel').hidden = true;
  }

  async function play(which) {
    stop();
    let data = S.result;
    if (which === 'dry') {
      if (!S.dry || S.dryAmp !== ampKey()) {
        msg('Preparing the guitar without the pedal…');
        try { S.dry = await runAmp($('#au-amp').value, S.input, +$('#au-trim').value, null, () => false); S.dryAmp = ampKey(); }
        catch (e) { msg(e.message, true); return; }
        msg('Playing the guitar straight into the amp, without the pedal.');
      }
      data = S.dry;
    }
    if (!data) return;
    const c = ac();
    if (c.state === 'suspended') await c.resume();
    const b = c.createBuffer(1, data.length, RATE); b.copyToChannel(data, 0);
    const src = c.createBufferSource(); src.buffer = b; src.loop = $('#au-loop').checked;
    const g = c.createGain(); g.gain.value = Math.pow(+$('#au-vol').value / 100, 2) * (S.norm || 1);
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    src.connect(g).connect(lim).connect(c.destination);
    src.start();
    S.playing = { src, g };
    src.onended = () => { if (S.playing && S.playing.src === src) S.playing = null; };
    if (which === 'result' && S.ampKey !== ampKey()) msg('The amp settings changed. Press Render to hear them.');
  }
  function stop() { if (S.playing) { try { S.playing.src.stop(); } catch {} S.playing = null; } }

  function markStale() {
    if (W.liveCircuitChanged) W.liveCircuitChanged();
    if (!S.result) return;
    if (S.key && S.key !== docKey() + '#' + srcKey()) msg('The circuit has changed since the last render. Press Render to hear it.');
  }
  W.audioCircuitChanged = markStale;

  function init() {
    const box = document.createElement('section');
    box.className = 'audio-panel'; box.id = 'audio';
    box.innerHTML = panelHtml();
    document.querySelector('.side').appendChild(box);
    $('#au-src').addEventListener('change', () => { $('#au-file-row').hidden = $('#au-src').value !== 'file'; markStale(); });
    $('#au-file-btn').addEventListener('click', () => $('#au-file').click());
    $('#au-file').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        msg('Reading ' + f.name + '…');
        const d = await decodeFile(f);
        const max = 30 * RATE;
        S.file = d.length > max ? d.slice(0, max) : d; S.fileName = f.name;
        $('#au-file-name').textContent = f.name + (d.length > max ? ' (first 30 s)' : '');
        msg(`Loaded ${(S.file.length / RATE).toFixed(1)} s of audio. Longer clips take longer to render.`);
      } catch (err) { msg("That audio file couldn't be read: " + err.message, true); }
      e.target.value = '';
    });
    $('#au-amp').addEventListener('change', () => { $('#au-nam-row').hidden = $('#au-cab-row').hidden = $('#au-amp').value !== 'nam'; W.liveRebuildChain && W.liveRebuildChain(); });
    $('#au-nam-btn').addEventListener('click', () => $('#au-nam').click());
    $('#au-nam').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const text = await f.text();
        S.nam = W.loadNam(text);
        S.nam.name = S.nam.name === 'NAM model' ? f.name.replace(/\.(nam|json)$/i, '') : S.nam.name;
        $('#au-nam-name').textContent = S.nam.name;
        msg(`Loaded amp model "${S.nam.name}" (${S.nam.rate / 1000} kHz${S.nam.inputDbu != null ? `, calibrated for ${S.nam.inputDbu} dBu input` : ''}).`);
        try { localStorage.setItem('wamplame.nam', JSON.stringify({ name: S.nam.name, text })); } catch {}
      } catch (err) { msg("That amp model couldn't be loaded: " + err.message, true); }
      e.target.value = '';
    });
    try {
      const saved = JSON.parse(localStorage.getItem('wamplame.nam') || 'null');
      if (saved) { S.nam = W.loadNam(saved.text); S.nam.name = saved.name; $('#au-nam-name').textContent = saved.name; }
    } catch {}
    $('#au-trim').addEventListener('input', () => { $('#au-trim-v').textContent = (+$('#au-trim').value > 0 ? '+' : '') + $('#au-trim').value + ' dB'; });
    $('#au-trim').addEventListener('change', () => W.liveRebuildChain && W.liveRebuildChain());
    $('#au-level').addEventListener('change', () => W.liveRebuildChain && W.liveRebuildChain());
    $('#au-render').addEventListener('click', render);
    $('#au-cancel').addEventListener('click', () => { S.cancel = true; });
    $('#au-play').addEventListener('click', () => play('result'));
    $('#au-dry').addEventListener('click', () => play('dry'));
    $('#au-stop').addEventListener('click', stop);
    $('#au-loop').addEventListener('change', () => { if (S.playing) S.playing.src.loop = $('#au-loop').checked; });
    $('#au-vol').addEventListener('input', () => { if (S.playing) S.playing.g.gain.value = Math.pow(+$('#au-vol').value / 100, 2) * (S.norm || 1); });
    $('#au-room').addEventListener('change', () => { msg('Press Render to hear the change.'); W.liveRebuildChain && W.liveRebuildChain(); });
    $('#au-guitar').addEventListener('click', () => W.openGuitar());
    // cabinet: designed one, or the user's impulse response file
    const showCab = () => {
      const c = W.cab.get();
      $('#au-cabsel').value = c.kind;
      $('#au-ir-name').textContent = c.file ? (c.kind === 'file' ? 'Using ' : 'Loaded: ') + c.file + (c.note ? ` (${c.note})` : '') + (c.saved ? '' : ' (too big to remember for next time)') : '';
    };
    showCab();
    W.cab.onChange(() => { showCab(); if (S.result) msg('The cabinet changed. Press Render to hear it.'); W.liveRebuildChain && W.liveRebuildChain(); });
    $('#au-cabsel').addEventListener('change', () => {
      if ($('#au-cabsel').value === 'file' && !W.cab.hasFile()) { $('#au-cabsel').value = 'builtin'; msg('No cabinet file loaded yet: press Load .wav to choose one.'); return; }
      W.cab.use($('#au-cabsel').value);
    });
    $('#au-ir-btn').addEventListener('click', () => $('#au-ir').click());
    $('#au-ir').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = '';
      try {
        msg('Reading ' + f.name + '…');
        const c = await W.cab.loadFile(f);
        msg(`Cabinet "${c.name}" loaded (${Math.round(c.seconds * 1000)} ms${c.note ? ', ' + c.note : ''}). It is used everywhere the cabinet is: here, the pedal view, Compare and live play.`);
      } catch (err) { msg("That cabinet file couldn't be used: " + err.message, true); }
    });
    $('#au-wav').addEventListener('click', () => {
      if (!S.result) return;
      const k = (S.norm || 1) * 2, peak = S.result.reduce((m, v) => Math.max(m, Math.abs(v * k)), 0) || 1;
      const scaled = S.result.map((v) => (v * k) / Math.max(1, peak / 0.98));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(wav(scaled, RATE));
      a.download = (W.app.doc.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() + ' - ' + $('#au-src').selectedOptions[0].textContent.replace(/[^\w\- ]+/g, '').trim() + '.wav';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });
  }
  W.audioInit = init;
  W.audioInternals = { makeClip, loopClip, loopRecording, runAmp, runBuiltin, wav, decodeFile, resample, normalize, ac, BUILTIN_AMPS, RATE, convolver, curve, shaperNodes, S };
})();
