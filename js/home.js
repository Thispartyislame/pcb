// Home screen (play a pedal / learn to build / design your own), a pedal gallery, and the
// pedal view: a stompbox with real knobs, a footswitch and one Play button.
(function () {
  const W = (window.W = window.W || {});
  const $ = (s) => document.querySelector(s);
  const AI = () => W.audioInternals;
  const R = 48000;

  // ---------------- a stompbox drawing (original, generic) ----------------
  const COLORS = ['#2e8b57', '#c0392b', '#d4a017', '#2c6fbb', '#7d3c98', '#e67e22', '#34495e', '#16a085', '#b03060', '#5d6d7e'];
  const colorFor = (name) => { if (/green/i.test(name)) return '#2e8b57'; if (/treble/i.test(name)) return '#d4a017'; let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  W.pedalColorFor = colorFor;
  function controls(doc) {
    return doc.parts.filter((p) => p.type === 'pot' || p.type === 'spdt' || p.type === 'spst')
      .filter((p) => !(p.type === 'spst' && /S\d|ROM/.test(p.props.knobName || '')));
  }
  // knob angle: -135° (min) to +135° (max)
  const ang = (v) => -135 + 270 * v;
  let uid = 0;
  function pedalSvg(doc, { width = 260, interactive = false, on = true } = {}) {
    const u = 'p' + ++uid; // unique gradient ids per drawing
    const ctl = controls(doc), knobs = ctl.filter((p) => p.type === 'pot'), sw = ctl.filter((p) => p.type !== 'pot');
    const col = doc.color || colorFor(doc.name), W0 = 200, perRow = knobs.length <= 3 ? Math.max(1, knobs.length) : Math.ceil(knobs.length / 2);
    const rows = Math.ceil(knobs.length / perRow) || 0, kr = knobs.length > 4 ? 17 : 21, H0 = 300;
    let s = `<svg viewBox="0 0 ${W0} ${H0}" width="${width}" class="pedal-svg" role="img" aria-label="${W.esc(doc.name)} pedal">
      <defs><linearGradient id="${u}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${col}" stop-opacity="1"/><stop offset="1" stop-color="${col}" stop-opacity=".78"/></linearGradient>
      <radialGradient id="${u}k" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#4a4a4a"/><stop offset="1" stop-color="#111"/></radialGradient>
      <radialGradient id="${u}f" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#f4f4f4"/><stop offset="1" stop-color="#8d8d8d"/></radialGradient></defs>
      <rect x="6" y="6" width="${W0 - 12}" height="${H0 - 12}" rx="16" fill="url(#${u}g)" stroke="rgba(0,0,0,.35)" stroke-width="2"/>
      <rect x="0" y="40" width="8" height="22" rx="2" fill="#888"/><rect x="${W0 - 8}" y="40" width="8" height="22" rx="2" fill="#888"/>
      <circle cx="${W0 / 2}" cy="30" r="6" fill="${on ? '#ff3b3b' : '#4a1010'}" stroke="#300" stroke-width="1.5" ${on ? 'filter="drop-shadow(0 0 5px #ff3b3b)"' : ''} class="pedal-led"/>`;
    knobs.forEach((p, i) => {
      const r = Math.floor(i / perRow), c = i % perRow, n = Math.min(perRow, knobs.length - r * perRow);
      const cx = W0 / 2 + (c - (n - 1) / 2) * (W0 / (n + 0.4)), cy = 72 + r * (kr * 2 + 30);
      const v = +p.props.pos;
      s += `<g class="pedal-knob${interactive ? ' live' : ''}" data-knob="${p.id}" transform="translate(${cx} ${cy})">
        <circle r="${kr + 4}" fill="rgba(0,0,0,.18)"/><circle r="${kr}" fill="url(#${u}k)" stroke="#000" stroke-width="1"/>
        <line x1="0" y1="${-kr + 3}" x2="0" y2="${-kr * 0.35}" stroke="#fff" stroke-width="2.6" stroke-linecap="round" transform="rotate(${ang(v)})" class="knob-ptr"/>
        <text y="${kr + 13}" text-anchor="middle" class="pedal-txt">${W.esc((p.props.knobName || p.name).toUpperCase())}</text></g>`;
    });
    const sy = 72 + rows * (kr * 2 + 30) + (sw.length ? 4 : 0);
    sw.forEach((p, i) => {
      const cx = W0 / 2 + (i - (sw.length - 1) / 2) * 60, up = p.type === 'spdt' ? p.props.pos === 'A' : p.props.pos === 'Closed';
      s += `<g class="pedal-switch${interactive ? ' live' : ''}" data-switch="${p.id}" transform="translate(${cx} ${sy})"><rect x="-9" y="-6" width="18" height="12" rx="3" fill="#222"/>
        <line x1="0" y1="0" x2="0" y2="${up ? -14 : 14}" stroke="#ddd" stroke-width="4" stroke-linecap="round"/>
        <text y="24" text-anchor="middle" class="pedal-txt">${W.esc((p.props.knobName || p.name).toUpperCase())}</text></g>`;
    });
    const name = String(doc.name || 'Pedal').replace(/\s*\(.*\)$/, '');
    // wrap long names onto two lines at the space nearest the middle
    let lines = [name];
    if (name.length > 18) { const sp = [...name.matchAll(/ /g)].map((m) => m.index); const mid = sp.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0]; if (mid) lines = [name.slice(0, mid), name.slice(mid + 1)]; }
    s += lines.map((l, i) => `<text x="${W0 / 2}" y="${H0 - 92 - (lines.length - 1) * 9 + i * 18}" text-anchor="middle" class="pedal-name">${W.esc(l.length > 20 ? l.slice(0, 19) + '…' : l)}</text>`).join('') + `
      <g class="pedal-foot${interactive ? ' live' : ''}" data-foot="1"><circle cx="${W0 / 2}" cy="${H0 - 48}" r="22" fill="url(#${u}f)" stroke="#555" stroke-width="2"/><circle cx="${W0 / 2}" cy="${H0 - 48}" r="12" fill="none" stroke="#777"/></g></svg>`;
    return s;
  }
  W.pedalSvg = pedalSvg;

  // ---------------- home ----------------
  function home() {
    let el = $('#home');
    if (!el) { el = document.createElement('section'); el.id = 'home'; el.className = 'home'; document.body.appendChild(el); }
    let show = true; try { show = localStorage.getItem('wamplame.homeAtStart') !== '0'; } catch {}
    el.innerHTML = `<div class="home-inner">
      <div class="home-hero"><div class="home-logo">Wamplame</div><p>Guitar pedals you can play, understand and build.</p></div>
      <div class="home-cards">
        <button class="home-card" data-h="play"><div class="hc-art">${pedalSvg(W.STARTERS[0].doc(), { width: 110 })}</div><b>Play a pedal</b><span>Pick a classic pedal, turn its knobs and hear it, with built-in guitar or your own.</span></button>
        <button class="home-card" data-h="learn"><div class="hc-art hc-icon">🔧</div><b>Learn to build one</b><span>Step-by-step lessons: put each part in place yourself and find out what it does.</span></button>
        <button class="home-card" data-h="design"><div class="hc-art hc-icon">✏️</div><b>Design your own</b><span>The full workbench: draw any circuit, simulate it, then get a parts list and board layout.</span></button>
      </div>
      <div class="home-links"><button data-h="guitar">🎸 Plug in your guitar</button><button data-h="open">📂 Open a saved circuit</button><button data-h="tour">❓ Show me around the workbench</button></div>
      <label class="chk home-start"><input type="checkbox" id="home-start"${show ? ' checked' : ''}> Show this screen when Wamplame starts</label>
    </div>`;
    el.hidden = false;
    el.onclick = (e) => {
      const b = e.target.closest('[data-h]'); if (!b) return;
      const h = b.dataset.h;
      if (h === 'play') gallery();
      else if (h === 'learn') { el.hidden = true; W.helpCmd.tutorials(); }
      else if (h === 'design') { el.hidden = true; }
      else if (h === 'guitar') { el.hidden = true; W.openGuitar(); }
      else if (h === 'open') { el.hidden = true; $('#file-in').click(); }
      else if (h === 'tour') { el.hidden = true; W.helpCmd.tour(); }
    };
    $('#home-start').onchange = (e) => { try { localStorage.setItem('wamplame.homeAtStart', e.target.checked ? '1' : '0'); } catch {} };
  }
  function gallery() {
    const el = $('#home');
    el.innerHTML = `<div class="home-inner"><div class="home-bar"><button data-g="back">← Back</button><b>Pick a pedal</b><span></span></div>
      <div class="gallery">${W.STARTERS.map((s, i) => `<button class="gal-item" data-g="${i}">${pedalSvg(s.doc(), { width: 150 })}<b>${W.esc(s.name)}</b><span>${W.esc(s.about)}</span></button>`).join('')}</div>
      <p class="note">Each one is a real, working circuit you can open, change and build. Names are generic: these are original drawings of classic circuit ideas.</p></div>`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      if (b.dataset.g === 'back') return home();
      el.hidden = true;
      W.app.loadExternal(W.STARTERS[+b.dataset.g].doc());
      pedal();
    };
  }
  W.showHome = home;

  // ---------------- pedal view ----------------
  const P = { on: true, playing: null, cache: new Map(), busy: false, cancel: false };
  const keyOf = () => JSON.stringify({ k: W.app.doc.parts.filter((p) => ['pot', 'spdt', 'spst'].includes(p.type)).map((p) => [p.id, p.props.pos]), clip: $('#pv-src').value, amp: $('#pv-amp').value, lvl: $('#pv-level').value, n: W.app.doc.name, c: W.app.doc.parts.length });
  function pedal() {
    let el = $('#pedalview');
    if (!el) { el = document.createElement('section'); el.id = 'pedalview'; el.className = 'pedalview'; document.body.appendChild(el); }
    const amps = AI().BUILTIN_AMPS;
    el.innerHTML = `<div class="pv-top"><button data-pv="home">← Home</button><b>${W.esc(W.app.doc.name)}</b><span class="spacer"></span><button data-pv="inside">🔍 Look inside (open the circuit)</button><button data-pv="close">Workbench</button></div>
      <div class="pv-body">
        <div class="pv-pedal" id="pv-pedal"></div>
        <div class="pv-ctrl">
          <p class="pv-help">Drag a knob up or down (or scroll on it). Click the footswitch to turn the pedal on and off while it plays.</p>
          <label class="field"><span>Guitar</span><select id="pv-src">${W.CLIPS.map((c) => `<option value="${c.id}">${W.esc(c.name)}</option>`).join('')}${AI().S.file ? `<option value="file">${W.esc(AI().S.fileName || 'Your recording')}</option>` : ''}</select></label>
          <label class="field"><span>How hard you play</span><select id="pv-level"><option value="0.1">Gently</option><option value="0.3" selected>Normally</option><option value="1">Hard, hot pickups</option></select></label>
          <label class="field"><span>Amp</span><select id="pv-amp">${Object.entries(amps).map(([k, a]) => `<option value="${k}"${k === 'clean' ? ' selected' : ''}>${a.name}</option>`).join('')}</select></label>
          <button id="pv-play" class="pv-play">▶ Play</button>
          <div class="pv-prog" hidden><div id="pv-bar"></div></div>
          <p id="pv-msg" class="pv-msg"></p>
          <button id="pv-guitar" class="pv-guitar">🎸 Play it with my own guitar</button>
          <p class="note">The sound comes from simulating every part of the real circuit. The first play of each knob setting takes a little while; settings you've heard before play instantly.</p>
        </div>
      </div>`;
    el.hidden = false;
    drawPedal();
    el.onclick = (e) => {
      const b = e.target.closest('[data-pv]'); if (!b) return;
      const a = b.dataset.pv;
      stop();
      if (a === 'home') { el.hidden = true; home(); } else { el.hidden = true; }
      if (a === 'inside') W.app.runNow();
    };
    $('#pv-play').onclick = () => (P.playing ? stop() : play());
    $('#pv-guitar').onclick = () => { stop(); W.openGuitar(); };
    for (const id of ['#pv-src', '#pv-amp', '#pv-level']) $(id).onchange = () => { if (P.playing) { stop(); play(); } };
  }
  W.showPedal = pedal;
  function drawPedal() {
    const box = $('#pv-pedal'); if (!box) return;
    box.innerHTML = pedalSvg(W.app.doc, { width: 300, interactive: true, on: P.on });
    // knobs: drag vertically or scroll
    box.querySelectorAll('[data-knob]').forEach((g) => {
      const id = g.dataset.knob;
      const set = (v) => { v = Math.max(0, Math.min(1, v)); W.app.setKnob(id, v); g.querySelector('.knob-ptr').setAttribute('transform', `rotate(${ang(v)})`); onKnob(); };
      g.addEventListener('pointerdown', (e) => {
        e.preventDefault(); g.setPointerCapture(e.pointerId);
        const p0 = W.app.doc.parts.find((p) => p.id === id), y0 = e.clientY, v0 = +p0.props.pos;
        const mv = (ev) => set(v0 + (y0 - ev.clientY) / 160);
        const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); };
        g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
      });
      g.addEventListener('wheel', (e) => { e.preventDefault(); const p0 = W.app.doc.parts.find((p) => p.id === id); set(+p0.props.pos - Math.sign(e.deltaY) * 0.05); }, { passive: false });
    });
    box.querySelectorAll('[data-switch]').forEach((g) => g.addEventListener('click', () => {
      const p = W.app.doc.parts.find((q) => q.id === g.dataset.switch);
      W.app.setKnob(p.id, p.type === 'spdt' ? (p.props.pos === 'A' ? 'B' : 'A') : (p.props.pos === 'Closed' ? 'Open' : 'Closed'));
      drawPedal(); onKnob();
    }));
    const foot = box.querySelector('[data-foot]');
    foot.addEventListener('click', () => { P.on = !P.on; setGains(); drawPedal(); msg(P.on ? 'Pedal on.' : 'Pedal off (bypassed): you hear the guitar straight into the amp.'); });
  }
  function onKnob() {
    if (P.playing) msg('Knob moved. Press Play to hear the new setting' + (P.cache.has(keyOf()) ? ' (ready instantly).' : '.'));
    $('#pv-play').textContent = P.playing ? '■ Stop' : '▶ Play';
  }
  function msg(t, bad) { const m = $('#pv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }
  async function play() {
    if (P.busy) return;
    const key = keyOf();
    let pair = P.cache.get(key);
    if (!pair) {
      P.busy = true; P.cancel = false;
      $('.pv-prog').hidden = false; $('#pv-play').textContent = 'Working…'; $('#pv-play').disabled = true;
      try {
        const id = $('#pv-src').value;
        let x = id === 'file' ? AI().normalize(AI().S.file.slice(0, R * 8)) : AI().makeClip(id).slice(0, R * 5);
        x = x.map((v) => v * +$('#pv-level').value);
        const out = await W.renderCircuit(W.app.doc, x, 'best', (f) => { $('#pv-bar').style.width = Math.round(f * 90) + '%'; msg(`Simulating the circuit… ${Math.round(f * 100)}%`); }, () => P.cancel);
        msg('Running the amp…');
        const amp = $('#pv-amp').value;
        const wet = await AI().runAmp(amp, out, 0, null, () => false), dry = await AI().runAmp(amp, x, 0, null, () => false);
        pair = { wet, dry, norm: 0.1 / Math.max(1e-6, W.dsp.rms(wet)) };
        P.cache.set(key, pair);
        if (P.cache.size > 12) P.cache.delete(P.cache.keys().next().value);
      } catch (e) { msg(e.message === 'cancelled' ? 'Cancelled.' : e.message, true); }
      P.busy = false; $('.pv-prog').hidden = true; $('#pv-play').disabled = false;
      if (!pair) { $('#pv-play').textContent = '▶ Play'; return; }
    }
    stop();
    const c = AI().ac(); if (c.state === 'suspended') await c.resume();
    const mk = (data) => { const b = c.createBuffer(1, data.length, R); b.copyToChannel(data, 0); const s = c.createBufferSource(); s.buffer = b; s.loop = true; const g = c.createGain(); g.gain.value = 0; s.connect(g); return { s, g }; };
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1; lim.connect(c.destination);
    const a = mk(pair.wet), b = mk(pair.dry);
    a.g.connect(lim); b.g.connect(lim);
    const t = c.currentTime + 0.03; a.s.start(t); b.s.start(t);
    P.playing = { a, b, norm: pair.norm, lim };
    setGains();
    $('#pv-play').textContent = '■ Stop';
    msg(P.on ? 'Playing. Click the footswitch to compare with the pedal off.' : 'Playing with the pedal off. Click the footswitch to turn it on.');
  }
  function setGains() {
    if (!P.playing) return;
    const t = AI().ac().currentTime, k = P.playing.norm;
    P.playing.a.g.gain.setTargetAtTime(P.on ? k : 0, t, 0.01);
    P.playing.b.g.gain.setTargetAtTime(P.on ? 0 : k, t, 0.01);
  }
  function stop() {
    if (P.playing) { for (const n of [P.playing.a, P.playing.b]) try { n.s.stop(); } catch {} P.playing = null; }
    const b = $('#pv-play'); if (b && !P.busy) b.textContent = '▶ Play';
  }
})();
