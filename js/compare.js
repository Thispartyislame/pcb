// Compare: put the same guitar through 2-4 circuits and the same amp, then listen (instant
// switching, level matched), and look: live spectrum, average spectrum, spectrogram,
// harmonics of a pure test note, and frequency response.
(function () {
  const W = (window.W = window.W || {});
  const $ = (s) => document.querySelector(s);
  const COLORS = ['#f2a23a', '#4fa3ff', '#c07cff', '#45cc82'];
  const MAX = 4;
  const AI = () => W.audioInternals;

  // ---------------- maths ----------------
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
        }
      }
    }
  }
  W.fft = fft;
  const hann = (n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  // power spectrum of one windowed frame
  function frame(x, start, N, win) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (x[start + i] || 0) * win[i];
    fft(re, im);
    const p = new Float64Array(N / 2);
    for (let i = 0; i < N / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
    return p;
  }
  // average spectrum (Welch) smoothed to 1/12 octave, in dB
  function avgSpectrum(x, rate) {
    const N = 8192, win = hann(N), acc = new Float64Array(N / 2);
    let frames = 0;
    for (let s = 0; s + N <= x.length; s += N / 2) { const p = frame(x, s, N, win); for (let i = 0; i < N / 2; i++) acc[i] += p[i]; frames++; }
    const f = [], db = [];
    for (let fc = 25; fc <= 20000; fc *= Math.pow(2, 1 / 12)) {
      const lo = Math.max(1, Math.floor((fc / Math.pow(2, 1 / 24)) * N / rate)), hi = Math.max(lo + 1, Math.ceil((fc * Math.pow(2, 1 / 24)) * N / rate));
      let sum = 0; for (let i = lo; i < hi && i < N / 2; i++) sum += acc[i];
      f.push(fc); db.push(10 * Math.log10(sum / Math.max(1, frames) / (hi - lo) + 1e-20));
    }
    return { f, db };
  }
  function rms(x) { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / Math.max(1, x.length)); }

  // ---------------- drawing ----------------
  function css(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function setup(c) {
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return { g, w, h };
  }
  const fmtF = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : Math.round(f) + '');
  // series: [{x:[], y:[], color, label, dash}] on a log-frequency axis
  function drawLog(c, series, { lo, hi, unit = 'dB', fmin = 20, fmax = 20000, msg } = {}) {
    const { g, w, h } = setup(c);
    if (!series.length) { g.fillStyle = css('--muted'); g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText(msg || 'Render to see this.', w / 2, h / 2); return; }
    const L = 48, R = 12, T = 14, B = 24;
    const all = series.flatMap((s) => s.y).filter(isFinite);
    if (lo == null) lo = Math.floor((Math.max(...all) - 60) / 10) * 10;
    if (hi == null) hi = Math.ceil((Math.max(...all) + 3) / 10) * 10;
    const X = (f) => L + ((Math.log10(f) - Math.log10(fmin)) / (Math.log10(fmax) - Math.log10(fmin))) * (w - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
    g.strokeStyle = css('--line'); g.fillStyle = css('--muted'); g.font = '10px system-ui'; g.lineWidth = 1;
    g.textAlign = 'center';
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) if (f >= fmin && f <= fmax) { const x = Math.round(X(f)) + 0.5; g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke(); g.fillText(fmtF(f), x, h - 8); }
    g.textAlign = 'right';
    const step = hi - lo > 60 ? 20 : 10;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(v + ' ' + unit, L - 4, y + 3); }
    g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
    for (const s of series) {
      g.strokeStyle = s.color; g.lineWidth = 2; g.setLineDash(s.dash || []);
      g.beginPath();
      let started = false;
      s.x.forEach((f, i) => { if (f < fmin || f > fmax || !isFinite(s.y[i])) return; const x = X(f), y = Y(s.y[i]); if (started) g.lineTo(x, y); else { g.moveTo(x, y); started = true; } });
      g.stroke();
    }
    g.restore(); g.setLineDash([]);
    g.textAlign = 'left'; g.font = '11px system-ui';
    series.forEach((s, i) => { g.fillStyle = s.color; g.fillRect(L + 8, T + 6 + i * 15, 10, 3); g.fillText(s.label, L + 22, T + 10 + i * 15); });
  }
  // spectrogram: time x log-frequency image
  function drawSpectrogram(c, x, rate) {
    const { g, w, h } = setup(c);
    if (!x) { g.fillStyle = css('--muted'); g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText('Render to see this.', w / 2, h / 2); return; }
    const L = 48, B = 22, T = 8, R = 8, pw = w - L - R, ph = h - T - B;
    const N = 2048, win = hann(N), hop = Math.max(256, Math.floor((x.length - N) / pw));
    const cols = [];
    let mx = -1e9;
    for (let s = 0; s + N <= x.length; s += hop) { const p = frame(x, s, N, win); cols.push(p); for (const v of p) if (v > mx) mx = v; }
    const img = g.createImageData(Math.max(1, cols.length), ph);
    const fmin = 40, fmax = Math.min(16000, rate / 2);
    const cmap = (t) => { // dark -> purple -> orange -> yellow
      const s = [[10, 10, 25], [80, 20, 120], [200, 60, 70], [250, 160, 40], [255, 245, 180]];
      const k = Math.min(3.999, Math.max(0, t * 4)), i = Math.floor(k), f = k - i;
      return s[i].map((v, j) => v + (s[i + 1][j] - v) * f);
    };
    const dbmax = 10 * Math.log10(mx + 1e-30);
    for (let r = 0; r < ph; r++) {
      const f = fmin * Math.pow(fmax / fmin, 1 - r / (ph - 1)), bin = Math.min(N / 2 - 1, Math.round((f * N) / rate));
      for (let ci = 0; ci < cols.length; ci++) {
        const db = 10 * Math.log10(cols[ci][bin] + 1e-30) - dbmax;
        const [rr, gg, bb] = cmap(Math.max(0, Math.min(1, (db + 65) / 65)));
        const o = (r * cols.length + ci) * 4; img.data[o] = rr; img.data[o + 1] = gg; img.data[o + 2] = bb; img.data[o + 3] = 255;
      }
    }
    const tmp = document.createElement('canvas'); tmp.width = img.width; tmp.height = img.height; tmp.getContext('2d').putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true; g.drawImage(tmp, L, T, pw, ph);
    g.fillStyle = css('--muted'); g.font = '10px system-ui'; g.textAlign = 'right';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) if (f >= fmin && f <= fmax) { const y = T + (1 - Math.log(f / fmin) / Math.log(fmax / fmin)) * (ph - 1); g.fillText(fmtF(f) + 'Hz', L - 4, y + 3); }
    g.textAlign = 'center';
    const secs = x.length / rate;
    for (let t = 0; t <= secs; t += 1) g.fillText(t + ' s', L + (t / secs) * pw, h - 6);
  }
  // harmonics: grouped bars per harmonic number
  function drawHarmonics(c, rows) {
    const { g, w, h } = setup(c);
    if (!rows.length) { g.fillStyle = css('--muted'); g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText('Press "Measure harmonics".', w / 2, h / 2); return; }
    const L = 48, R = 12, T = 14, B = 26, K = 10, lo = -90;
    const gw = (w - L - R) / K, bw = Math.min(16, (gw - 8) / rows.length);
    const Y = (db) => T + (1 - (Math.max(lo, db) - lo) / (0 - lo)) * (h - T - B);
    g.strokeStyle = css('--line'); g.fillStyle = css('--muted'); g.font = '10px system-ui'; g.textAlign = 'right';
    for (let v = 0; v >= lo; v -= 20) { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(v + ' dB', L - 4, y + 3); }
    g.textAlign = 'center';
    for (let k = 1; k <= K; k++) g.fillText(k === 1 ? '1st (note)' : k + (k === 2 ? 'nd' : k === 3 ? 'rd' : 'th'), L + (k - 0.5) * gw, h - 8);
    rows.forEach((r, si) => r.h.forEach((db, k) => {
      const x = L + k * gw + (gw - bw * rows.length) / 2 + si * bw;
      g.fillStyle = r.color; g.fillRect(x, Y(db), bw - 2, h - B - Y(db));
    }));
    g.textAlign = 'left'; g.font = '11px system-ui';
    rows.forEach((r, i) => { g.fillStyle = r.color; g.fillRect(w - R - 210, T + 6 + i * 15, 10, 3); g.fillText(`${r.label}: THD ${r.thd < 0.1 ? r.thd.toFixed(3) : r.thd.toFixed(1)}%`, w - R - 196, T + 10 + i * 15); });
  }

  // ---------------- state ----------------
  const C = { slots: [], tab: 'listen', playing: null, sel: 0, raf: 0, cancel: false, busy: false, harm: [], harmKey: null };
  W.compareState = C;
  const slotName = (i) => String.fromCharCode(65 + i);
  const keyOf = (doc) => JSON.stringify({ p: doc.parts, w: doc.wires, pw: doc.power, c: doc.customPower });

  function addSlot(doc, source) {
    if (C.slots.length >= MAX) { alert(`You can compare up to ${MAX} circuits.`); return; }
    doc = JSON.parse(JSON.stringify(doc));
    delete doc.trace;
    const b = W.build(doc);
    const err = b.issues.find((i) => i.level === 'error') || (!b.ctx || !b.ctx.inputNet || !b.ctx.outputNet ? { text: 'It needs a Guitar input and an Output.' } : null);
    C.slots.push({ doc, name: doc.name || 'Circuit', source, color: COLORS[C.slots.length % COLORS.length], err: err ? err.text : null, out: null, outKey: null, res: null, resKey: null, spec: null, fr: null });
    renderSlots(); clearResults();
  }
  function clearResults() { C.harm = []; draw(); }

  // ---------------- UI ----------------
  function open() {
    if (!$('#compare')) build();
    $('#compare').hidden = false;
    if (!C.slots.length && W.app.doc.parts.length) addSlot(W.app.doc, 'This drawing');
    renderSlots(); draw();
    if (C.cabDirty) { C.cabDirty = false; if (C.slots.some((s) => s.res)) { msg('The cabinet changed: running the amp again…'); renderAll(); } }
  }
  function close() { stop(); $('#compare').hidden = true; }
  W.openCompare = open;

  function build() {
    const el = document.createElement('section');
    el.id = 'compare'; el.className = 'compare'; el.hidden = true;
    const amps = AI().BUILTIN_AMPS;
    el.innerHTML = `<div class="cmp-top"><b>Compare circuits</b><span class="muted small">Same guitar, same amp, different pedals.</span><span class="spacer"></span><button id="cmp-close">Close</button></div>
      <div class="cmp-body">
        <aside class="cmp-side">
          <div id="cmp-slots"></div>
          <div class="cmp-add"><div class="menu-head">Add a circuit</div>
            <button data-add="this">This drawing</button>
            <select id="cmp-starter"><option value="">A starter circuit…</option>${W.STARTERS.map((s, i) => `<option value="${i}">${W.esc(s.name)}</option>`).join('')}</select>
            <button data-add="file">A saved circuit file…</button>
            <button data-add="kicad">A KiCad schematic or board…</button>
          </div>
          <h4>Guitar and amp</h4>
          <label class="field"><span>Guitar</span><select id="cmp-src">${W.CLIPS.map((c) => `<option value="${c.id}">${W.esc(c.name)}</option>`).join('')}<option value="file">Your own recording…</option></select></label>
          <div id="cmp-file-row" class="au-file" hidden><button id="cmp-file-btn">Choose audio file</button><span id="cmp-file-name" class="muted small"></span></div>
          <label class="field"><span>Guitar level</span><select id="cmp-level"><option value="0.1">Soft (100 mV)</option><option value="0.3" selected>Humbucker (300 mV)</option><option value="1">Hot (1 V)</option></select></label>
          <label class="field"><span>Amp</span><select id="cmp-amp"><option value="direct">No amp</option>${Object.entries(amps).map(([k, a]) => `<option value="${k}">${a.name}</option>`).join('')}<option value="nam">Amp model loaded in Hear it (.nam)</option></select></label>
          ${W.cab ? cabHtml() : ''}
          <label class="field"><span>Quality</span><select id="cmp-q"><option value="fast">Fast (24 kHz)</option><option value="best">Best (48 kHz)</option></select></label>
          <label class="chk"><input type="checkbox" id="cmp-match" checked> Match loudness (fairer comparison)</label>
          <div class="row-btns" style="margin-top:8px"><button id="cmp-render" class="go">Render all</button><button id="cmp-cancel" hidden>Cancel</button></div>
          <div class="au-prog" id="cmp-prog" hidden><div id="cmp-bar"></div></div>
          <div id="cmp-msg" class="small au-msg"></div>
        </aside>
        <main class="cmp-main">
          <nav class="cmp-tabs">${[['listen', 'Listen'], ['spectrum', 'Spectrum'], ['spectrogram', 'Spectrogram'], ['harmonics', 'Harmonics'], ['response', 'Frequency response']].map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join('')}</nav>
          <div class="cmp-panel" data-panel="listen">
            <div class="cmp-transport"><button id="cmp-play" class="go">▶ Play</button><button id="cmp-stop">■ Stop</button><label class="chk"><input type="checkbox" id="cmp-loop" checked> Loop</label>
              <span class="spacer"></span><span class="muted small">Switch while it plays (keys 1–4):</span><span id="cmp-switch"></span>
              <label class="chk">Volume <input type="range" id="cmp-vol" min="0" max="100" value="70"></label></div>
            <canvas id="cmp-live" class="cmp-canvas"></canvas>
            <p class="note">Live spectrum of every circuit while it plays; the bright line is the one you're hearing.</p>
          </div>
          <div class="cmp-panel" data-panel="spectrum"><canvas id="cmp-spec" class="cmp-canvas"></canvas><p class="note">Average spectrum over the whole clip (after the amp), smoothed to 1/12 octave.</p></div>
          <div class="cmp-panel" data-panel="spectrogram"><div class="cmp-transport"><span class="muted small">Circuit</span><span id="cmp-sg-pick"></span></div><canvas id="cmp-sg" class="cmp-canvas"></canvas><p class="note">Frequency over time. Brighter = louder.</p></div>
          <div class="cmp-panel" data-panel="harmonics"><div class="cmp-transport"><label class="chk">Test note <select id="cmp-hf"><option value="110">110 Hz (A2)</option><option value="220" selected>220 Hz (A3)</option><option value="440">440 Hz (A4)</option></select></label>
              <label class="chk">Level <select id="cmp-hl"><option value="0.1">100 mV</option><option value="0.3" selected>300 mV</option><option value="1">1 V</option></select></label><button id="cmp-harm" class="go">Measure harmonics</button></div>
            <canvas id="cmp-hc" class="cmp-canvas"></canvas><p class="note">A pure note through each pedal alone (no amp). Each bar is a harmonic relative to the note itself. Strong 2nd/4th harmonics sound warmer; strong 3rd/5th sound harder and more fuzzy. THD = total harmonic distortion.</p></div>
          <div class="cmp-panel" data-panel="response"><canvas id="cmp-fr" class="cmp-canvas"></canvas><p class="note">Small-signal gain from the guitar's own signal (so its pickup's loading counts) to the output of each circuit (no amp).</p></div>
        </main>
      </div>
      <input type="file" id="cmp-file-doc" accept=".json,.wamp" hidden><input type="file" id="cmp-file-kicad" accept=".kicad_sch,.kicad_pcb" hidden><input type="file" id="cmp-file-audio" accept="audio/*" hidden>`;
    document.body.appendChild(el);
    $('#cmp-close').addEventListener('click', close);
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { C.tab = b.dataset.tab; draw(); }));
    el.querySelector('[data-add="this"]').addEventListener('click', () => addSlot(W.app.doc, 'This drawing'));
    $('#cmp-starter').addEventListener('change', (e) => { const i = e.target.value; if (i !== '') addSlot(W.STARTERS[+i].doc(), 'Starter'); e.target.value = ''; });
    el.querySelector('[data-add="file"]').addEventListener('click', () => $('#cmp-file-doc').click());
    el.querySelector('[data-add="kicad"]').addEventListener('click', () => $('#cmp-file-kicad').click());
    $('#cmp-file-doc').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.parts)) throw new Error('not a circuit file'); addSlot(d, f.name); } catch (err) { alert("That file couldn't be opened: " + err.message); }
      e.target.value = '';
    });
    $('#cmp-file-kicad').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const t = await f.text(), name = f.name.replace(/\.[^.]+$/, '');
        const r = /\.kicad_pcb$/i.test(f.name) ? W.kicadPcbToDoc(t, name) : W.kicadSchToDoc(t, name);
        addSlot(r.doc, 'KiCad: ' + f.name);
        if (r.warnings.length) msg('Imported with notes: ' + r.warnings.slice(0, 2).join(' '));
      } catch (err) { alert("That KiCad file couldn't be imported: " + err.message); }
      e.target.value = '';
    });
    $('#cmp-src').addEventListener('change', () => { $('#cmp-file-row').hidden = $('#cmp-src').value !== 'file'; });
    $('#cmp-file-btn').addEventListener('click', () => $('#cmp-file-audio').click());
    $('#cmp-file-audio').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const d = await AI().decodeFile(f); C.file = d.length > 30 * AI().RATE ? d.slice(0, 30 * AI().RATE) : d; C.fileName = f.name; $('#cmp-file-name').textContent = f.name; } catch (err) { alert("That audio file couldn't be read: " + err.message); }
      e.target.value = '';
    });
    $('#cmp-render').addEventListener('click', renderAll);
    $('#cmp-cancel').addEventListener('click', () => { C.cancel = true; });
    $('#cmp-play').addEventListener('click', play);
    $('#cmp-stop').addEventListener('click', stop);
    $('#cmp-vol').addEventListener('input', () => setGains());
    $('#cmp-match').addEventListener('change', () => { if (C.playing) { stop(); play(); } draw(); });
    $('#cmp-harm').addEventListener('click', measureHarmonics);
    if (W.cab) bindCab();
    // a different cabinet changes every result after the circuit: run the amp again (circuits are kept)
    if (W.cab) W.cab.onChange(() => {
      if (!C.slots.some((s) => s.res) || noAmp()) return; // "No amp" has no cabinet in it

      if (C.busy) { C.cabAgain = true; return; }
      if ($('#compare').hidden) { C.cabDirty = true; return; }
      msg('The cabinet changed: running the amp again…');
      renderAll();
    });
    document.addEventListener('keydown', (e) => {
      if ($('#compare').hidden || /INPUT|SELECT/.test(document.activeElement.tagName)) return;
      if (/^[1-4]$/.test(e.key) && C.slots[+e.key - 1]) { C.sel = +e.key - 1; setGains(); renderSwitch(); }
      if (e.key === 'Escape') close();
      if (e.key === ' ') { e.preventDefault(); C.playing ? stop() : play(); }
    });
    new ResizeObserver(() => { if (!$('#compare').hidden) draw(); }).observe(el);
  }

  // ---------------- speaker cabinet (W.cab: the same choice as Hear it and the pedal view) ----------------
  // Only the "Load .wav" button opens the file dialog: a closed menu fires "change" on every arrow
  // key, so landing on "Your IR file" just says to load one. "No amp" plays the circuit straight,
  // with no cabinet, so the control is switched off with a note.
  const noAmp = () => $('#cmp-amp').value === 'direct';
  const cabHtml = () => `<div class="field au-cabsel"><span>Cabinet</span><div class="au-file"><select id="cmp-cabsel" aria-label="Speaker cabinet" aria-describedby="cmp-ir-name"><option value="builtin">Built-in (designed)</option><option value="file">Your IR file</option></select><button id="cmp-ir-btn">Load .wav</button></div>
          <span id="cmp-ir-name" class="muted small"></span></div><input type="file" id="cmp-ir" accept=".wav,.wave,audio/wav,audio/x-wav,audio/*" hidden>`;
  function bindCab() {
    const sel = $('#cmp-cabsel'), btn = $('#cmp-ir-btn'), inp = $('#cmp-ir'), name = $('#cmp-ir-name');
    const show = () => {
      const c = W.cab.get(), off = noAmp();
      sel.value = c.kind; sel.disabled = btn.disabled = off;
      name.textContent = off ? 'Pick an amp to hear a cabinet.' :
        c.file ? (c.kind === 'file' ? 'Using ' : 'Loaded: ') + c.file + (c.note ? ` (${c.note})` : '') + (c.saved ? '' : ' (too big to remember for next time)') : '';
    };
    sel.addEventListener('change', () => {
      if (sel.value === 'file' && !W.cab.hasFile()) { sel.value = 'builtin'; msg('No cabinet file loaded yet: press Load .wav to choose one.'); return; }
      W.cab.use(sel.value);
    });
    btn.addEventListener('click', () => inp.click());
    inp.addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = '';
      try {
        msg('Reading ' + f.name + '…');
        const c = await W.cab.loadFile(f); // and starts using it
        msg(`Cabinet "${c.name}" loaded (${Math.round(c.seconds * 1000)} ms${c.note ? ', ' + c.note : ''}). It is used everywhere the cabinet is: Hear it, the pedal view, Compare and live play.`);
      } catch (err) { msg("That cabinet file couldn't be used: " + err.message, true); }
    });
    W.cab.onChange(show);
    $('#cmp-amp').addEventListener('change', show);
    show();
  }

  function msg(t, bad) { const m = $('#cmp-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); }
  function renderSlots() {
    const box = $('#cmp-slots'); if (!box) return;
    box.innerHTML = C.slots.map((s, i) => {
      const pots = s.doc.parts.filter((p) => p.type === 'pot' || p.type === 'spdt' || p.type === 'spst');
      return `<div class="cmp-slot" style="border-left-color:${s.color}">
        <div class="cmp-slot-h"><b style="color:${s.color}">${slotName(i)}</b> <input class="cmp-name" data-i="${i}" value="${W.esc(s.name)}" spellcheck="false"><button class="pal-x" data-rm="${i}" title="Remove">×</button></div>
        <div class="muted small">${W.esc(s.source)}</div>
        ${s.err ? `<div class="bad small">${W.esc(s.err)}</div>` : ''}
        ${pots.map((p) => p.type === 'pot' ? `<label class="cmp-knob"><span>${W.esc(p.props.knobName || p.name)}</span><input type="range" min="0" max="100" value="${Math.round(p.props.pos * 100)}" data-slot="${i}" data-part="${p.id}"></label>`
          : `<label class="cmp-knob"><span>${W.esc(p.props.knobName || p.name)}</span><select data-slot="${i}" data-part="${p.id}">${(p.type === 'spdt' ? ['A', 'B'] : ['Closed', 'Open']).map((o) => `<option${o === p.props.pos ? ' selected' : ''}>${o}</option>`).join('')}</select></label>`).join('')}
        <button class="cmp-open" data-edit="${i}">Open in the editor</button>
      </div>`;
    }).join('') || '<p class="muted small">Add two or more circuits below.</p>';
    box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { stop(); C.slots.splice(+b.dataset.rm, 1); C.slots.forEach((s, i) => (s.color = COLORS[i])); C.sel = 0; renderSlots(); clearResults(); }));
    box.querySelectorAll('.cmp-name').forEach((inp) => inp.addEventListener('change', () => { C.slots[+inp.dataset.i].name = inp.value; draw(); }));
    box.querySelectorAll('[data-part]').forEach((inp) => inp.addEventListener('change', () => {
      const s = C.slots[+inp.dataset.slot], p = s.doc.parts.find((q) => q.id === inp.dataset.part);
      p.props.pos = p.type === 'pot' ? inp.value / 100 : inp.value;
      msg('Knob changed. Press Render all to hear it.');
    }));
    box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Open this circuit in the editor? It replaces the current drawing (Ctrl Z brings it back).')) return;
      W.app.loadExternal(C.slots[+b.dataset.edit].doc); close();
    }));
    renderSwitch();
  }
  function renderSwitch() {
    const sw = $('#cmp-switch'); if (!sw) return;
    sw.innerHTML = C.slots.map((s, i) => `<button class="cmp-sw${i === C.sel ? ' on' : ''}" style="--c:${s.color}" data-sw="${i}">${slotName(i)} ${W.esc(s.name).slice(0, 18)}</button>`).join('');
    sw.querySelectorAll('[data-sw]').forEach((b) => b.addEventListener('click', () => { C.sel = +b.dataset.sw; setGains(); renderSwitch(); }));
    const pick = $('#cmp-sg-pick');
    if (pick) { pick.innerHTML = C.slots.map((s, i) => `<button class="cmp-sw${i === C.sel ? ' on' : ''}" style="--c:${s.color}" data-sg="${i}">${slotName(i)}</button>`).join(''); pick.querySelectorAll('[data-sg]').forEach((b) => b.addEventListener('click', () => { C.sel = +b.dataset.sg; renderSwitch(); draw(); })); }
  }

  // ---------------- rendering ----------------
  async function input() {
    const lvl = +$('#cmp-level').value;
    let base;
    if ($('#cmp-src').value === 'file') { if (!C.file) throw new Error('Choose an audio file first.'); base = AI().normalize(C.file.slice()); }
    else base = AI().makeClip($('#cmp-src').value);
    return base.map((v) => v * lvl);
  }
  async function renderAll() {
    if (C.busy) return;
    const ok = C.slots.filter((s) => !s.err);
    if (ok.length < 1) { msg('Add at least one working circuit.', true); return; }
    stop();
    C.busy = true; C.cancel = false; $('#cmp-render').disabled = true; $('#cmp-cancel').hidden = false; $('#cmp-prog').hidden = false;
    const srcKey = [$('#cmp-src').value, C.fileName || '', $('#cmp-level').value, $('#cmp-q').value].join('|');
    const ampKey = [$('#cmp-amp').value, W.audioState && W.audioState.nam ? W.audioState.nam.name : '', W.cab && !noAmp() ? W.cab.key() : ''].join('|');
    try {
      const x = await input();
      C.input = x;
      for (let i = 0; i < ok.length; i++) {
        const s = ok[i];
        const ck = keyOf(s.doc) + srcKey;
        const step = (f) => { $('#cmp-bar').style.width = Math.round(((i + f) / ok.length) * 100) + '%'; };
        if (s.outKey !== ck) {
          msg(`Simulating ${slotName(C.slots.indexOf(s))}: ${s.name}…`);
          s.out = await W.renderCircuit(s.doc, x, $('#cmp-q').value, (f) => step(f * 0.9), () => C.cancel);
          s.outKey = ck; s.resKey = null;
        }
        if (s.resKey !== ck + ampKey) {
          msg(`Running the amp for ${s.name}…`);
          s.res = await AI().runAmp($('#cmp-amp').value, s.out, 0, (f) => step(0.9 + f * 0.1), () => C.cancel);
          s.resKey = ck + ampKey; s.spec = null;
        }
        step(1);
        // frequency response
        if (!s.fr || s.frKey !== keyOf(s.doc)) s.fr = await response(s.doc), s.frKey = keyOf(s.doc);
      }
      msg(`Rendered ${ok.length} circuit${ok.length > 1 ? 's' : ''}. Press Play and switch between them.`);
    } catch (e) { msg(e.message === 'cancelled' ? 'Cancelled.' : e.message, e.message !== 'cancelled'); }
    C.busy = false; $('#cmp-render').disabled = false; $('#cmp-cancel').hidden = true; $('#cmp-prog').hidden = true;
    draw();
    if (C.cabAgain) { C.cabAgain = false; renderAll(); }
  }
  async function response(doc) {
    const ac = W.build(doc, '.ac dec 40 10 20000');
    if (!ac.netlist) return null;
    const { result } = await W.sim.run(ac.netlist);
    if (!result) return null;
    const vec = (n) => { const d = result.data.find((x) => x.name.toLowerCase() === n.toLowerCase()); return d ? Array.from(d.values) : null; };
    const f = vec('frequency').map((v) => (typeof v === 'object' ? v.real : v)), vo = vec(`v(${ac.ctx.outputNet})`), vi = (ac.srcNode && vec(`v(${ac.srcNode})`)) || vec(`v(${ac.ctx.inputNet})`); // from the guitar's own signal (pickup loading counts)
    return { f, db: vo.map((o, i) => 20 * Math.log10(Math.max(1e-12, Math.hypot(o.real, o.img)) / Math.max(1e-12, Math.hypot(vi[i].real, vi[i].img)))) };
  }
  async function measureHarmonics() {
    const ok = C.slots.filter((s) => !s.err);
    if (!ok.length) return;
    const f0 = +$('#cmp-hf').value, A = +$('#cmp-hl').value, R = AI().RATE;
    const n = Math.round(0.6 * R);
    const x = Float32Array.from({ length: n }, (_, i) => A * Math.sin((2 * Math.PI * f0 * i) / R) * Math.min(1, i / (0.02 * R)));
    $('#cmp-harm').disabled = true;
    C.harm = [];
    try {
      for (let i = 0; i < ok.length; i++) {
        const s = ok[i];
        msg(`Measuring ${s.name}…`);
        const y = await W.renderCircuit(s.doc, x, 'best', () => {}, () => false);
        const N = 16384, start = y.length - N, win = hann(N);
        const p = frame(y, start, N, win);
        const peak = (f) => { const b = Math.round((f * N) / R); let m = 0; for (let k = b - 4; k <= b + 4; k++) if (k > 0 && k < N / 2) m = Math.max(m, p[k]); return Math.sqrt(m); };
        const amps = Array.from({ length: 10 }, (_, k) => peak(f0 * (k + 1)));
        const h = amps.map((a) => 20 * Math.log10(a / amps[0] + 1e-12));
        const thd = (Math.sqrt(amps.slice(1).reduce((t, a) => t + a * a, 0)) / amps[0]) * 100;
        C.harm.push({ label: `${slotName(C.slots.indexOf(s))} ${s.name}`, color: s.color, h, thd });
      }
      msg('Harmonics measured.');
    } catch (e) { msg(e.message, true); }
    $('#cmp-harm').disabled = false;
    draw();
  }

  // ---------------- playback ----------------
  function gainsFor() {
    const ok = C.slots.filter((s) => s.res);
    const match = $('#cmp-match').checked;
    const target = match ? Math.min(...ok.map((s) => rms(s.res))) : null;
    return C.slots.map((s) => (s.res ? (match ? target / Math.max(1e-9, rms(s.res)) : 1) : 0));
  }
  function setGains() {
    renderSwitch();
    if (!C.playing) return;
    const vol = Math.pow(+$('#cmp-vol').value / 100, 2);
    const t = AI().ac().currentTime;
    C.playing.nodes.forEach((nd, i) => nd && nd.g.gain.setTargetAtTime(i === C.sel ? nd.k * vol : 0, t, 0.01));
  }
  async function play() {
    stop();
    if (!C.slots.some((s) => s.res)) { msg('Press Render all first (highlighted).'); const r = $('#cmp-render'); if (r) { r.scrollIntoView({ block: 'nearest' }); r.classList.remove('pulse'); void r.offsetWidth; r.classList.add('pulse'); } return; }
    if (!C.slots[C.sel] || !C.slots[C.sel].res) C.sel = C.slots.findIndex((s) => s.res);
    const c = AI().ac();
    if (c.state === 'suspended') await c.resume();
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    lim.connect(c.destination);
    const ks = gainsFor();
    const when = c.currentTime + 0.05;
    const nodes = C.slots.map((s, i) => {
      if (!s.res) return null;
      const b = c.createBuffer(1, s.res.length, AI().RATE); b.copyToChannel(s.res, 0);
      const src = c.createBufferSource(); src.buffer = b; src.loop = $('#cmp-loop').checked;
      const an = c.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0.8;
      const g = c.createGain(); g.gain.value = 0;
      src.connect(an); an.connect(g); g.connect(lim);
      src.start(when);
      return { src, an, g, k: ks[i] };
    });
    C.playing = { nodes, lim };
    setGains();
    const first = nodes.find(Boolean);
    first.src.onended = () => { if (C.playing && C.playing.nodes === nodes) stop(); };
    live();
  }
  function stop() {
    if (C.playing) { C.playing.nodes.forEach((n) => { if (n) try { n.src.stop(); } catch {} }); C.playing = null; }
    cancelAnimationFrame(C.raf);
  }
  function live() {
    const c = $('#cmp-live');
    const tick = () => {
      if (!C.playing || $('#compare').hidden) return;
      if (C.tab === 'listen') {
        const R = AI().ac().sampleRate;
        const series = [];
        C.playing.nodes.forEach((n, i) => {
          if (!n) return;
          const d = new Float32Array(n.an.frequencyBinCount); n.an.getFloatFrequencyData(d);
          const x = [], y = [];
          const off = 20 * Math.log10(n.k || 1);
          for (let fc = 25; fc < 20000; fc *= Math.pow(2, 1 / 24)) { const b = Math.round((fc / R) * n.an.fftSize); if (b < d.length) { x.push(fc); y.push(d[b] + off); } }
          series.push({ x, y, color: C.slots[i].color + (i === C.sel ? '' : '66'), label: `${slotName(i)} ${C.slots[i].name}${i === C.sel ? ' (playing)' : ''}` });
        });
        drawLog(c, series, { lo: -110, hi: -10 });
      }
      C.raf = requestAnimationFrame(tick);
    };
    C.raf = requestAnimationFrame(tick);
  }

  // ---------------- tabs ----------------
  function draw() {
    if (!$('#compare') || $('#compare').hidden) return;
    document.querySelectorAll('.cmp-tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === C.tab));
    document.querySelectorAll('.cmp-panel').forEach((p) => (p.hidden = p.dataset.panel !== C.tab));
    const R = AI().RATE;
    const ks = gainsFor();
    if (C.tab === 'listen' && !C.playing) drawLog($('#cmp-live'), [], { msg: C.slots.some((s) => s.res) ? 'Press Play to see the live spectrum.' : 'Add circuits, then press Render all.' });
    if (C.tab === 'spectrum') {
      const series = C.slots.map((s, i) => {
        if (!s.res) return null;
        if (!s.spec) s.spec = avgSpectrum(s.res, R);
        const off = 20 * Math.log10(ks[i] || 1);
        return { x: s.spec.f, y: s.spec.db.map((v) => v + off), color: s.color, label: `${slotName(i)} ${s.name}` };
      }).filter(Boolean);
      drawLog($('#cmp-spec'), series, { msg: 'Press Render all first.' });
    }
    if (C.tab === 'spectrogram') { const s = C.slots[C.sel]; drawSpectrogram($('#cmp-sg'), s && s.res, R); }
    if (C.tab === 'harmonics') drawHarmonics($('#cmp-hc'), C.harm);
    if (C.tab === 'response') {
      const series = C.slots.map((s, i) => (s.fr ? { x: s.fr.f, y: s.fr.db, color: s.color, label: `${slotName(i)} ${s.name}` } : null)).filter(Boolean);
      const all = series.flatMap((s) => s.y);
      drawLog($('#cmp-fr'), series, { lo: Math.floor((Math.min(...all, 0) - 5) / 10) * 10, hi: Math.ceil((Math.max(...all, 0) + 5) / 10) * 10, fmin: 10, msg: 'Press Render all first.' });
    }
  }
})();
