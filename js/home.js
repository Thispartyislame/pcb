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
      const kn = W.esc(p.props.knobName || p.name);
      s += `<g class="pedal-knob${interactive ? ' live' : ''}" data-knob="${p.id}" transform="translate(${cx} ${cy})"${interactive ? ` tabindex="0" role="slider" aria-label="${kn}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}"` : ''}>
        <circle r="${kr + 4}" fill="rgba(0,0,0,.18)"/><circle r="${kr}" fill="url(#${u}k)" stroke="#000" stroke-width="1"/>
        <line x1="0" y1="${-kr + 3}" x2="0" y2="${-kr * 0.35}" stroke="#fff" stroke-width="2.6" stroke-linecap="round" transform="rotate(${ang(v)})" class="knob-ptr"/>
        <text y="${kr + 13}" text-anchor="middle" class="pedal-txt">${W.esc((p.props.knobName || p.name).toUpperCase())}</text></g>`;
    });
    const sy = 72 + rows * (kr * 2 + 30) + (sw.length ? 4 : 0);
    sw.forEach((p, i) => {
      const cx = W0 / 2 + (i - (sw.length - 1) / 2) * 60, up = p.type === 'spdt' ? p.props.pos === 'A' : p.props.pos === 'Closed';
      s += `<g class="pedal-switch${interactive ? ' live' : ''}" data-switch="${p.id}" transform="translate(${cx} ${sy})"${interactive ? ` tabindex="0" role="button" aria-label="${W.esc(p.props.knobName || p.name)} switch: ${W.esc(p.props.pos)}"` : ''}><rect x="-9" y="-6" width="18" height="12" rx="3" fill="#222"/>
        <line x1="0" y1="0" x2="0" y2="${up ? -14 : 14}" stroke="#ddd" stroke-width="4" stroke-linecap="round"/>
        <text y="24" text-anchor="middle" class="pedal-txt">${W.esc((p.props.knobName || p.name).toUpperCase())}</text></g>`;
    });
    const name = String(doc.name || 'Pedal').replace(/\s*\(.*\)$/, '');
    // wrap long names onto two lines at the space nearest the middle
    let lines = [name];
    if (name.length > 18) { const sp = [...name.matchAll(/ /g)].map((m) => m.index); const mid = sp.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0]; if (mid) lines = [name.slice(0, mid), name.slice(mid + 1)]; }
    s += lines.map((l, i) => `<text x="${W0 / 2}" y="${H0 - 92 - (lines.length - 1) * 9 + i * 18}" text-anchor="middle" class="pedal-name">${W.esc(l.length > 20 ? l.slice(0, 19) + '…' : l)}</text>`).join('') + `
      <g class="pedal-foot${interactive ? ' live' : ''}" data-foot="1"${interactive ? ` tabindex="0" role="button" aria-label="Footswitch: pedal ${on ? 'on' : 'off'}"` : ''}><circle cx="${W0 / 2}" cy="${H0 - 48}" r="22" fill="url(#${u}f)" stroke="#555" stroke-width="2"/><circle cx="${W0 / 2}" cy="${H0 - 48}" r="12" fill="none" stroke="#777"/></g></svg>`;
    return s;
  }
  W.pedalSvg = pedalSvg;


  // small drawings for the home cards, in the same flat style as the pedals
  const learnArt = () => {
    let holes = '';
    for (let r = 0; r < 6; r++) for (let c = 0; c < 11; c++) holes += `<rect x="${20 + c * 11}" y="${30 + r * 11 + (r > 2 ? 10 : 0)}" width="4" height="4" rx="1" fill="#b9b4a6"/>`;
    return `<svg width="160" height="130" viewBox="0 0 160 130" aria-hidden="true">
      <rect x="8" y="14" width="144" height="104" rx="8" fill="#ece8dc" stroke="#cfc9b8"/>
      <rect x="14" y="18" width="132" height="4" rx="2" fill="#d9534f" opacity=".7"/><rect x="14" y="110" width="132" height="4" rx="2" fill="#3b7dd8" opacity=".7"/>
      <rect x="12" y="62" width="136" height="4" fill="#d8d3c4"/>${holes}
      <line x1="33" y1="44" x2="33" y2="54" stroke="#888" stroke-width="2"/><line x1="66" y1="44" x2="66" y2="54" stroke="#888" stroke-width="2"/>
      <rect x="38" y="38" width="24" height="12" rx="5" fill="#d8b98a"/><rect x="43" y="38" width="3" height="12" fill="#7a4a1d"/><rect x="49" y="38" width="3" height="12" fill="#222"/><rect x="55" y="38" width="3" height="12" fill="#c43"/>
      <path d="M32 44 h6 M62 44 h4" stroke="#888" stroke-width="2"/>
      <path d="M84 84 h22 v-6 a11 11 0 0 0 -22 0 z" fill="#2b2b2b"/><line x1="89" y1="84" x2="89" y2="96" stroke="#888" stroke-width="2"/><line x1="95" y1="84" x2="95" y2="96" stroke="#888" stroke-width="2"/><line x1="101" y1="84" x2="101" y2="96" stroke="#888" stroke-width="2"/>
      <rect x="108" y="30" width="28" height="22" rx="6" fill="none" stroke="#f2a23a" stroke-width="2.5" stroke-dasharray="5 4"/>
      <rect x="114" y="36" width="16" height="10" rx="3" fill="#f2a23a" opacity=".25"/>
      <path d="M140 64 l-12 -10" stroke="#f2a23a" stroke-width="2.5" stroke-linecap="round"/><path d="M127 50 l1 6 5 -3" fill="#f2a23a"/>
    </svg>`;
  };
  const designArt = () => `<svg width="170" height="130" viewBox="0 0 170 130" aria-hidden="true">
      <rect x="4" y="8" width="162" height="114" rx="10" fill="#15171c" stroke="#333845"/>
      <g fill="#3a4050">${Array.from({ length: 70 }, (_, i) => `<circle cx="${14 + (i % 14) * 11}" cy="${18 + Math.floor(i / 14) * 11}" r=".9"/>`).join('')}</g>
      <g fill="none" stroke="#7fc3ff" stroke-width="2" stroke-linejoin="round">
        <path d="M14 46 h18"/><path d="M32 46 l3 -5 4 10 4 -10 4 10 4 -10 3 5"/><path d="M54 46 h14"/>
        <path d="M68 34 v24 l22 -12 z" fill="#1d2027"/><path d="M90 46 h18"/><path d="M98 46 v-20 h-38 v12 h8"/>
      </g>
      <text x="72" y="44" font-size="8" fill="#e6e8ee" font-family="system-ui">−</text><text x="72" y="56" font-size="8" fill="#e6e8ee" font-family="system-ui">+</text>
      <rect x="108" y="40" width="22" height="12" rx="2" fill="#12301f"/><text x="111" y="49" font-size="7" fill="#8ff0b5" font-family="system-ui">4.5V</text>
      <path d="M14 112 C 40 112, 50 82, 80 80 S 130 76, 156 86" fill="none" stroke="#f2a23a" stroke-width="2.5"/>
      <line x1="14" y1="98" x2="156" y2="98" stroke="#333845"/>
    </svg>`;

  // ---------------- home ----------------
  function home() {
    let el = $('#home');
    if (!el) { el = document.createElement('section'); el.id = 'home'; el.className = 'home'; document.body.appendChild(el); }
    let show = true; try { show = localStorage.getItem('wamplame.homeAtStart') !== '0'; } catch {}
    el.innerHTML = `<div class="home-inner">
      <div class="home-hero"><div class="home-logo">Wamplame</div><p>Guitar pedals you can play, understand and build.</p></div>
      <div class="home-cards">
        <button class="home-card" data-h="play"><div class="hc-art" aria-hidden="true">${pedalSvg(W.STARTERS[0].doc(), { width: 110 })}</div><b>Play a pedal</b><span>Pick a classic pedal, turn its knobs and hear it, with built-in guitar or your own.</span></button>
        <button class="home-card" data-h="learn"><div class="hc-art" aria-hidden="true">${learnArt()}</div><b>Learn to build one</b><span>Step-by-step lessons: put each part in place yourself and find out what it does.</span></button>
        <button class="home-card" data-h="design"><div class="hc-art" aria-hidden="true">${designArt()}</div><b>Design your own</b><span>The full workbench: draw any circuit, simulate it, then get a parts list and board layout.</span></button>
      </div>
      <div class="home-links"><button data-h="guitar">🎸 Plug in your guitar</button><button data-h="open">📂 Open a saved circuit</button><button data-h="tour">❓ Show me around the workbench</button></div>
      <label class="chk home-start"><input type="checkbox" id="home-start"${show ? ' checked' : ''}> Show this screen when Wamplame starts</label>
    </div>`;
    el.hidden = false;
    focusFirst(el, '.home-card');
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
      <div class="gallery">${W.STARTERS.map((s, i) => `<button class="gal-item" data-g="${i}"><span aria-hidden="true">${pedalSvg(s.doc(), { width: 150 })}</span><b>${W.esc(s.name)}</b>${noKnobs(s) ? '<span class="gal-note">No knobs: just switch it on and play</span>' : ''}<span>${W.esc(s.about)}</span></button>`).join('')}</div>
      <p class="note">Each one is a real, working circuit you can open, change and build. Names are generic: these are original drawings of classic circuit ideas.</p></div>`;
    focusFirst(el, '.gal-item');
    el.onclick = (e) => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      if (b.dataset.g === 'back') return home();
      el.hidden = true;
      W.app.loadExternal(W.STARTERS[+b.dataset.g].doc());
      pedal();
    };
  }
  W.showHome = home;
  function noKnobs(s) { return !s.doc().parts.some((p) => ['pot', 'spdt', 'spst'].includes(p.type)); }
  // keyboard users land on the first choice; mouse users get no stray focus ring, but Tab still starts inside the screen
  let usingKeys = false;
  addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) usingKeys = true; }, true);
  addEventListener('pointerdown', () => { usingKeys = false; }, true);
  function focusFirst(el, sel) {
    requestAnimationFrame(() => {
      const b = el.querySelector(sel);
      if (usingKeys && b) b.focus({ preventScroll: true });
      else { el.tabIndex = -1; el.focus({ preventScroll: true }); }
    });
  }

  // while the home screen or pedal view covers the workbench, keyboard and screen readers skip what's behind it
  function syncCover() {
    const open = ['#home', '#pedalview'].some((s) => { const e = $(s); return e && !e.hidden; });
    for (const s of ['header.top', 'main', 'footer.status']) { const e = $(s); if (e) e.inert = open; }
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('#modal').hidden) return;
    const pv = $('#pedalview'), hm = $('#home');
    if (pv && !pv.hidden) { stop(true); pv.hidden = true; }
    else if (hm && !hm.hidden) hm.hidden = true;
  });
  new MutationObserver(syncCover).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

  // ---------------- pedal view ----------------
  // Playback: the guitar loop starts straight away (bypassed) while the circuit is simulated in the
  // background; the pedal's sound crossfades in at the same point of the loop when it's ready.
  // Knob changes re-simulate in the background (quick 24 kHz first, then full quality) while the
  // current sound keeps playing. Every render is cached, so settings you've heard swap instantly.
  const P = { on: true, playing: null, cache: new Map(), dryCache: new Map(), job: null, timer: 0 };
  const CLIP_SECS = 4;
  // the whole circuit is in the key (values, wiring, supply), so any change re-renders instead of replaying old audio
  const dryKeyOf = () => JSON.stringify({ clip: $('#pv-src').value, amp: $('#pv-amp').value, lvl: $('#pv-level').value, f: $('#pv-src').value === 'file' ? AI().S.fileName : '', room: !!($('#au-room') && $('#au-room').checked) });
  const keyOf = () => { const d = W.app.doc; return JSON.stringify({ parts: d.parts.map((p) => [p.type, p.x, p.y, p.rot, p.flip, p.props]), wires: d.wires, pw: d.power, cp: d.customPower, dry: dryKeyOf() }); };
  function pedal() {
    let el = $('#pedalview');
    if (!el) { el = document.createElement('section'); el.id = 'pedalview'; el.className = 'pedalview'; document.body.appendChild(el); }
    const amps = AI().BUILTIN_AMPS;
    el.innerHTML = `<div class="pv-top"><button data-pv="home">← Home</button><b>${W.esc(W.app.doc.name)}</b><span class="spacer"></span><button data-pv="inside" title="Open this circuit on the workbench to see and change every part">🔍 Look inside</button></div>
      <div class="pv-body">
        <div class="pv-pedal" id="pv-pedal"></div>
        <div class="pv-ctrl">
          <p class="pv-help">${W.app.doc.parts.some((p) => ['pot', 'spdt', 'spst'].includes(p.type)) ? 'Drag a knob up or down (or scroll on it). ' : 'This pedal has no knobs: it does one thing, always the same way. '}Click the footswitch to turn the pedal on and off while it plays.</p>
          <label class="field"><span>Guitar</span><select id="pv-src">${W.CLIPS.map((c) => `<option value="${c.id}">${W.esc(c.name)}</option>`).join('')}${AI().S.file ? `<option value="file">${W.esc(AI().S.fileName || 'Your recording')}</option>` : ''}</select></label>
          <label class="field"><span>How hard you play</span><select id="pv-level"><option value="0.1">Gently</option><option value="0.3" selected>Normally</option><option value="1">Hard, hot pickups</option></select></label>
          <label class="field"><span>Amp</span><select id="pv-amp">${Object.entries(amps).map(([k, a]) => `<option value="${k}"${k === 'clean' ? ' selected' : ''}>${a.name}</option>`).join('')}</select></label>
          <button id="pv-play" class="pv-play">▶ Play</button>
          <div class="pv-prog" hidden><div id="pv-bar"></div></div>
          <p id="pv-status" class="pv-status small" aria-live="polite"></p>
          <p id="pv-msg" class="pv-msg"></p>
          <button id="pv-guitar" class="pv-guitar">🎸 Play it with my own guitar</button>
          <p class="note">The sound comes from simulating every part of the real circuit, which takes a few seconds for each knob setting. You'll hear the guitar straight away while it works; turn the knobs while it plays and the new sound fades in when it's ready. Settings you've heard before switch instantly.</p>
        </div>
      </div>`;
    // some pedals sound best with a particular clip (octave-up: single notes)
    if (W.app.doc.clip && W.CLIPS.some((c) => c.id === W.app.doc.clip)) $('#pv-src').value = W.app.doc.clip;
    el.hidden = false;
    drawPedal();
    focusFirst(el, '#pv-play');
    el.onclick = (e) => {
      const b = e.target.closest('[data-pv]'); if (!b) return;
      const a = b.dataset.pv;
      stop(true);
      if (a === 'home') { el.hidden = true; home(); } else { el.hidden = true; }
      if (a === 'inside') W.app.runNow();
    };
    $('#pv-play').onclick = () => (P.playing ? stop(true) : play());
    $('#pv-guitar').onclick = () => { stop(true); W.openGuitar(); };
    for (const id of ['#pv-src', '#pv-amp', '#pv-level']) $(id).onchange = () => { if (P.playing) { stop(true); play(); } };
  }
  W.showPedal = pedal;
  W.__pvCache = () => P.cache; // test hook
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
      g.addEventListener('keydown', (e) => {
        const p0 = W.app.doc.parts.find((p) => p.id === id), step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
        if (step == null && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault(); set(e.key === 'Home' ? 0 : e.key === 'End' ? 1 : +p0.props.pos + step); g.setAttribute('aria-valuenow', Math.round(+p0.props.pos * 100));
      });
    });
    box.querySelectorAll('[data-switch]').forEach((g) => g.addEventListener('click', () => {
      const p = W.app.doc.parts.find((q) => q.id === g.dataset.switch);
      W.app.setKnob(p.id, p.type === 'spdt' ? (p.props.pos === 'A' ? 'B' : 'A') : (p.props.pos === 'Closed' ? 'Open' : 'Closed'));
      drawPedal(); onKnob();
    }));
    // Enter or Space presses a focused switch or the footswitch, like a click
    box.querySelectorAll('[data-switch], [data-foot]').forEach((g) => g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } }));
    const foot = box.querySelector('[data-foot]');
    foot.addEventListener('click', () => { const hadFocus = document.activeElement === foot; P.on = !P.on; setGains(); drawPedal(); if (hadFocus) { const f = $('#pv-pedal [data-foot]'); if (f) f.focus(); } msg(!P.on ? 'Pedal off (bypassed): you hear the guitar straight into the amp.' : P.playing && !P.playing.a ? 'Pedal on: its sound fades in as soon as the circuit is simulated.' : 'Pedal on.'); });
  }
  function onKnob() {
    // wait until the knob settles, then re-simulate in the background
    clearTimeout(P.timer);
    if (!P.playing) return;
    const hit = P.cache.get(keyOf());
    if (hit) { useWet(hit); settle(hit); return; }
    status('Knob moved: working out the new sound…');
    P.timer = setTimeout(update, 450);
  }
  function msg(t, bad) { const m = $('#pv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }
  function status(t) { const m = $('#pv-status'); if (m) m.textContent = t; }
  function progress(f) { const pr = $('.pv-prog'); if (!pr) return; pr.hidden = f == null; if (f != null) $('#pv-bar').style.width = Math.round(f * 100) + '%'; }

  // the guitar clip, and the clip through the amp with no pedal (quick: no circuit simulation)
  async function getDry() {
    const k = dryKeyOf();
    if (P.dryCache.has(k)) return P.dryCache.get(k);
    const id = $('#pv-src').value;
    let x = id === 'file' ? AI().normalize(AI().S.file.slice(0, R * 8)) : AI().makeClip(id).slice(0, R * CLIP_SECS);
    x = x.map((v) => v * +$('#pv-level').value);
    const amp = $('#pv-amp').value;
    const dry = await AI().runAmp(amp, x, 0, null, () => false);
    const d = { x, dry, amp, norm: 0.1 / Math.max(1e-6, W.dsp.rms(dry)) };
    P.dryCache.set(k, d);
    return d;
  }

  // after jumping to a cached sound: stop work on other settings, and finish this one if only the quick version exists
  function settle(hit) {
    if (P.job && P.job.key !== keyOf()) { P.job.cancel = true; P.job = null; progress(null); }
    if (hit.q !== 'best') update();
  }
  async function play() {
    const c = AI().ac(); if (c.state === 'suspended') await c.resume();
    stop(true);
    const tok = P.tok;
    $('#pv-play').textContent = '■ Stop';
    const d = await getDry();
    if (tok !== P.tok) return; // stopped (or Play pressed again) while the guitar loop was being prepared
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1; lim.connect(c.destination);
    const b = loop(d.dry, lim, c.currentTime + 0.05);
    P.playing = { b, a: null, lim, t0: b.t0, dur: d.dry.length / R, norm: d.norm, dryNorm: d.norm, wetKey: null };
    setGains();
    const hit = P.cache.get(keyOf());
    if (hit) { useWet(hit); settle(hit); return; }
    msg(P.on ? 'Playing your guitar with the pedal bypassed while the circuit warms up…' : 'Playing with the pedal off. Click the footswitch to turn it on.');
    update();
  }
  // a looping buffer, started so it lines up with the loop already playing
  function loop(data, dest, when) {
    const c = AI().ac(), buf = c.createBuffer(1, data.length, R); buf.copyToChannel(data, 0);
    const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
    const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(dest);
    let offset = 0, t = when;
    if (P.playing) { const dur = data.length / R; offset = ((when - P.playing.t0) % dur + dur) % dur; }
    s.start(t, offset);
    return { s, g, t0: when - offset };
  }
  // swap in a rendered pedal sound, crossfading at the same point of the loop
  function useWet(pair) {
    if (!P.playing) return;
    const c = AI().ac(), when = c.currentTime + 0.03;
    const old = P.playing.a;
    const a = loop(pair.wet, P.playing.lim, when);
    P.playing.a = a; P.playing.norm = pair.norm; P.playing.wetKey = pair.key;
    if (old) { old.g.gain.setTargetAtTime(0, when, 0.03); setTimeout(() => { try { old.s.stop(); } catch {} }, 400); }
    setGains();
    status(pair.q === 'fast' ? 'Quick preview of this setting; full quality on its way…' : '');
    msg(P.on ? 'Playing. Turn the knobs, or click the footswitch to compare with the pedal off.' : 'Playing with the pedal off. Click the footswitch to turn it on.');
  }
  function setGains() {
    if (!P.playing) return;
    const t = AI().ac().currentTime, pl = P.playing, wetOn = P.on && !!pl.a;
    if (pl.a) pl.a.g.gain.setTargetAtTime(wetOn ? pl.norm : 0, t, 0.02);
    // the bypassed guitar plays at the pedal's level once that's known, so on/off compares fairly
    pl.b.g.gain.setTargetAtTime(wetOn ? 0 : pl.a ? pl.norm : pl.dryNorm, t, 0.02);
  }

  // simulate the current setting: a quick 24 kHz pass first, then full quality
  async function update() {
    clearTimeout(P.timer);
    if (!P.playing) return;
    const key = keyOf();
    if (P.job && P.job.key === key) return; // already on it
    if (P.job) P.job.cancel = true;
    const job = { key, cancel: false, doc: JSON.parse(JSON.stringify(W.app.doc)) }; // the circuit exactly as the key describes it
    P.job = job;
    try {
      const d = await getDry();
      for (const q of ['fast', 'best']) {
        const have = P.cache.get(key);
        if (have && (have.q === 'best' || q === 'fast')) { if (P.playing && P.playing.wetKey !== key + have.q) useWet(have); continue; }
        const first = q === 'fast';
        if (first) status('Simulating the circuit…');
        const out = await W.renderCircuit(job.doc, d.x, q, (f) => { if (P.job === job) { progress(f); if (first) status(`Simulating the circuit… ${Math.round(f * 100)}%`); } }, () => job.cancel || P.job !== job);
        const wet = await AI().runAmp(d.amp, out, 0, null, () => false);
        const pair = { wet, norm: 0.1 / Math.max(1e-6, W.dsp.rms(wet)), q, key: key + q };
        P.cache.set(key, pair);
        if (P.cache.size > 16) P.cache.delete(P.cache.keys().next().value);
        if (P.job !== job || !P.playing) return;
        useWet(pair);
      }
    } catch (e) {
      if (e.message !== 'cancelled') { msg(e.message, true); status(''); }
    } finally {
      if (P.job === job) { P.job = null; progress(null); }
    }
  }
  function stop(cancel) {
    P.tok = (P.tok || 0) + 1;
    clearTimeout(P.timer);
    if (cancel && P.job) { P.job.cancel = true; P.job = null; progress(null); }
    if (P.playing) { for (const n of [P.playing.a, P.playing.b]) if (n) try { n.s.stop(); } catch {} try { P.playing.lim.disconnect(); } catch {} P.playing = null; }
    const b = $('#pv-play'); if (b) b.textContent = '▶ Play';
    status('');
  }

})();
