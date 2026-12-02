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
      s += `<g class="pedal-knob${interactive ? ' live' : ''}" data-knob="${p.id}" transform="translate(${cx} ${cy})"${interactive ? ` tabindex="0" role="slider" aria-label="${kn}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}"` : ''}>${interactive ? `<title>${kn}: drag up or down, scroll, or use the arrow keys</title>` : ''}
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
    const pv = $('#pedalview');
    if (pvUi.open && (!pv || pv.hidden)) pvClose();
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('#modal').hidden) return;
    const pv = $('#pedalview'), hm = $('#home');
    if (pv && !pv.hidden) { stop(true); pv.hidden = true; }
    else if (hm && !hm.hidden) hm.hidden = true;
  });
  new MutationObserver(syncCover).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

  // ---------------- pedal view ----------------
  // Playback (see "pedal view playback" below): Play renders the circuit first and starts the
  // pedal's sound when it is ready (a quick 24 kHz pass, then 48 kHz swapped in seamlessly at the
  // same point of the loop). With the footswitch off you hear the guitar straight into the amp.
  // Knob changes re-render while the previous setting keeps playing; every render is cached, and
  // while you listen the settings next to the current one are rendered in the background.
  const P = { on: true, playing: null, cache: new Map(), srcCache: new Map(), dryCache: new Map(), job: null, bg: null, bgTimer: 0, timer: 0, tok: 0,
    subs: new Set(), st: { phase: 'idle', progress: 0, etaSeconds: null, quality: null, hearing: 'none', prefetch: null }, speed: {}, bytes: 0, prefetchOn: true,
    levels: new Map(), swapSeq: 0, quietUntil: 0 };
  function pedal() {
    let el = $('#pedalview');
    if (!el) { el = document.createElement('section'); el.id = 'pedalview'; el.className = 'pedalview'; document.body.appendChild(el); }
    const amps = AI().BUILTIN_AMPS;
    el.innerHTML = `<div class="pv-top"><button data-pv="home">← Home</button><b>${W.esc(W.app.doc.name)}</b><span class="spacer"></span><button data-pv="inside" title="Open this circuit on the workbench to see and change every part">🔍 Look inside</button></div>
      <div class="pv-body">
        <div class="pv-left"><div class="pv-pedal" id="pv-pedal"></div>
          <details class="pv-graph" id="pv-graph">
            <summary>Tone graph <span class="muted small">(updates as you turn a knob)</span></summary>
            <div class="pv-graph-cv"><canvas id="pv-fr" aria-label="Frequency response of the pedal"></canvas></div>
            <label class="chk"><input type="checkbox" id="pv-ov" checked> Also show the knob you turned at 0, 50 and 100%</label>
          </details>
        </div>
        <div class="pv-ctrl">
          <p class="pv-help">${W.app.doc.parts.some((p) => ['pot', 'spdt', 'spst'].includes(p.type)) ? 'Drag a knob up or down (or scroll on it). ' : 'This pedal has no knobs: it does one thing, always the same way. '}Click the footswitch to turn the pedal on and off while it plays.</p>
          <label class="field"><span>Guitar</span><select id="pv-src">${W.CLIPS.map((c) => `<option value="${c.id}">${W.esc(c.name)}</option>`).join('')}${AI().S.file ? `<option value="file">${W.esc(AI().S.fileName || 'Your recording')}</option>` : ''}</select></label>
          <label class="field"><span>How hard you play</span><select id="pv-level"><option value="0.1">Gently</option><option value="0.3" selected>Normally</option><option value="1">Hard, hot pickups</option></select></label>
          <label class="field"><span>Amp</span><select id="pv-amp">${Object.entries(amps).map(([k, a]) => `<option value="${k}"${k === 'clean' ? ' selected' : ''}>${a.name}</option>`).join('')}</select></label>
          ${W.cabControl.html('pv')}
          <button id="pv-play" class="pv-play">▶ Play</button>
          <div id="pv-load" class="pv-load" hidden>
            <div class="pv-load-row"><span id="pv-load-text"></span><span id="pv-load-eta" class="pv-load-eta"></span></div>
            <div class="pv-load-track" role="progressbar" aria-label="Simulating the pedal" aria-valuemin="0" aria-valuemax="100"><div id="pv-load-bar"></div></div>
          </div>
          <p id="pv-msg" class="pv-msg"></p>
          <p id="pv-hint" class="pv-hint small" hidden></p>
          <button id="pv-guitar" class="pv-guitar">🎸 Play it with my own guitar</button>
          <p class="note">Each new setting is simulated first (a few seconds); the pedal starts playing when it's ready, and settings next to the one you're on are prepared while you listen.</p>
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
    for (const id of ['#pv-src', '#pv-amp', '#pv-level']) $(id).onchange = () => W.pedalPlayback.restart();
    pvOpen();
  }

  // ---- pedal view interface: loading bar, cabinet, tone graph ----
  const pvUi = { open: false, unsub: [] };
  const fmtEta = (s) => (s == null || !isFinite(s) ? '' : s < 1.5 ? 'about 1 s' : s < 60 ? `about ${Math.round(s)} s` : `about ${Math.round(s / 60)} min`);
  function pvState(st) {
    const box = $('#pv-load'); if (!box) return;
    const pct = Math.round((st.progress || 0) * 100);
    const busy = st.phase === 'rendering' || st.phase === 'upgrading';
    let text = '', kind = '';
    if (busy && st.hearing === 'none') { text = `Simulating your pedal… ${pct}%`; kind = 'wait'; }
    else if (st.phase === 'rendering' && st.hearing === 'previous') { text = `Playing the previous setting while the new one renders… ${pct}%`; kind = 'prev'; }
    else if (st.phase === 'rendering' && st.hearing === 'bypass') { text = `Pedal off: you hear the guitar. Simulating the pedal… ${pct}%`; kind = 'prev'; }
    else if (st.phase === 'rendering') { text = `Simulating this setting… ${pct}%`; kind = 'prev'; }
    else if (st.phase === 'upgrading') { text = `Quick preview playing; full quality on its way… ${pct}%`; kind = 'quiet'; }
    box.hidden = !text;
    box.dataset.kind = kind;
    if (text) {
      $('#pv-load-text').textContent = text;
      $('#pv-load-eta').textContent = fmtEta(st.etaSeconds);
      $('#pv-load-bar').style.width = pct + '%';
      box.querySelector('[role=progressbar]').setAttribute('aria-valuenow', pct);
    }
    // the silent first wait: the loading line says it all
    const ctrl = box.closest('.pv-ctrl'); if (ctrl) ctrl.classList.toggle('pv-waiting', kind === 'wait');
    // background pre-rendering: a quiet line (errors are shown in #pv-msg by the playback engine)
    const hint = $('#pv-hint');
    if (hint) {
      const pf = !busy && st.phase === 'playing' && st.prefetch && st.prefetch.total ? st.prefetch : null;
      hint.hidden = !pf;
      hint.textContent = pf ? `Getting nearby knob settings ready (${pf.done} of ${pf.total}) so they switch instantly…` : '';
    }
  }
  // a knob moved: redraw the tone graph straight away (a quick .ac), even with Live off
  function graphNow() { const d = $('#pv-graph'); if (d && d.open && W.app.freqNow) W.app.freqNow(); }
  function pvGraph() {
    const c = $('#pv-fr'), d = $('#pv-graph');
    if (!c || !d || !d.open || !W.app || !W.app.freqView) return;
    const v = W.app.freqView();
    W.drawFreq(c, v.freq, [], $('#pv-ov').checked ? v.opts : { scale: 'auto' });
  }
  function pvOpen() {
    pvClose();
    pvUi.open = true;
    if (W.pedalPlayback) pvUi.unsub.push(W.pedalPlayback.onState(pvState));
    pvUi.unsub.push(W.cabControl.bind('pv', (t, bad) => { const m = $('#pv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }));
    const d = $('#pv-graph');
    // open on roomy screens, folded on phones
    let pref = null; try { pref = localStorage.getItem('wamplame.pvGraph'); } catch {}
    d.open = pref ? pref === '1' : innerWidth > 700;
    try { $('#pv-ov').checked = localStorage.getItem('wamplame.pvOverlay') !== '0'; } catch {}
    const ovOn = () => W.app.setOverlayPedal && W.app.setOverlayPedal(d.open && $('#pv-ov').checked);
    d.addEventListener('toggle', () => { try { localStorage.setItem('wamplame.pvGraph', d.open ? '1' : '0'); } catch {} ovOn(); if (d.open) { if (!W.app.freq) W.app.freqNow(); requestAnimationFrame(pvGraph); } });
    $('#pv-ov').addEventListener('change', () => { try { localStorage.setItem('wamplame.pvOverlay', $('#pv-ov').checked ? '1' : '0'); } catch {} ovOn(); pvGraph(); });
    W.app.plotHooks.add(pvGraph);
    pvUi.unsub.push(() => W.app.plotHooks.delete(pvGraph));
    const ro = new ResizeObserver(() => pvGraph()); ro.observe($('#pv-graph'));
    pvUi.unsub.push(() => ro.disconnect());
    ovOn();
    if (d.open && !W.app.freq) W.app.freqNow();
    requestAnimationFrame(pvGraph);
  }
  function pvClose() {
    for (const u of pvUi.unsub.splice(0)) try { u(); } catch {}
    if (pvUi.open && W.app && W.app.setOverlayPedal) W.app.setOverlayPedal(false);
    pvUi.open = false;
  }

  // the speaker cabinet choice (the same control in Hear it, the pedal view and Compare): the
  // built-in designed cabinet, or the user's impulse-response .wav (W.cab, js/audio.js)
  W.cabControl = {
    html: (pf) => `<div class="field au-cabsel"><span>Cabinet</span><div class="au-file"><select id="${pf}-cabsel" aria-label="Speaker cabinet"><option value="builtin">Built-in (designed)</option><option value="file">Your IR file</option></select><button id="${pf}-ir-btn">Load .wav</button></div>
      <span id="${pf}-ir-name" class="muted small"></span></div><input type="file" id="${pf}-ir" accept=".wav,.wave,audio/wav,audio/x-wav,audio/*" hidden>`,
    // wire it up; say(text, bad) shows messages. Returns an unsubscribe function.
    bind(pf, say) {
      const sel = $(`#${pf}-cabsel`), btn = $(`#${pf}-ir-btn`), inp = $(`#${pf}-ir`), name = $(`#${pf}-ir-name`);
      if (!sel || !W.cab) return () => {};
      const show = () => {
        const c = W.cab.get();
        sel.value = c.kind;
        name.textContent = c.file ? (c.kind === 'file' ? 'Using ' : 'Loaded: ') + c.file + (c.note ? ` (${c.note})` : '') + (c.saved ? '' : ' (too big to remember for next time)') : '';
      };
      show();
      sel.addEventListener('change', () => {
        if (sel.value === 'file' && !W.cab.hasFile()) { sel.value = 'builtin'; say('No cabinet file loaded yet: press Load .wav to choose one.'); return; }
        W.cab.use(sel.value);
      });
      btn.addEventListener('click', () => inp.click());
      inp.addEventListener('change', async (e) => {
        const f = e.target.files[0]; if (!f) return;
        e.target.value = '';
        try {
          say('Reading ' + f.name + '…');
          const c = await W.cab.loadFile(f);
          say(`Cabinet "${c.name}" loaded (${Math.round(c.seconds * 1000)} ms${c.note ? ', ' + c.note : ''}). It is used everywhere the cabinet is: Hear it, the pedal view, Compare and live play.`);
        } catch (err) { say("That cabinet file couldn't be used: " + err.message, true); }
      });
      return W.cab.onChange(show);
    },
  };
  W.showPedal = pedal;
  W.__pvCache = () => P.cache; // test hook
  function drawPedal() {
    const box = $('#pv-pedal'); if (!box) return;
    box.innerHTML = pedalSvg(W.app.doc, { width: 300, interactive: true, on: P.on });
    // knobs: drag vertically or scroll
    // reaching for a control: background pre-rendering steps aside so the page answers at once
    box.querySelectorAll('[data-knob], [data-switch]').forEach((g) => { for (const ev of ['pointerenter', 'pointerdown', 'wheel', 'focus']) g.addEventListener(ev, () => W.pedalPlayback.userActive(), { passive: true }); });
    box.querySelectorAll('[data-knob]').forEach((g) => {
      const id = g.dataset.knob;
      const set = (v) => { v = Math.max(0, Math.min(1, v)); W.app.setKnob(id, v); g.querySelector('.knob-ptr').setAttribute('transform', `rotate(${ang(v)})`); onKnob(); graphNow(); };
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
      drawPedal(); onKnob(); graphNow();
    }));
    // Enter or Space presses a focused switch or the footswitch, like a click
    box.querySelectorAll('[data-switch], [data-foot]').forEach((g) => g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } }));
    const foot = box.querySelector('[data-foot]');
    foot.addEventListener('click', () => { const hadFocus = document.activeElement === foot; P.on = !P.on; setGains(); drawPedal(); if (hadFocus) { const f = $('#pv-pedal [data-foot]'); if (f) f.focus(); } msg(!P.on ? 'Pedal off (bypassed): you hear the guitar straight into the amp.' : P.playing && !P.playing.a ? 'Pedal on: its sound fades in as soon as the circuit is simulated.' : 'Pedal on.'); });
  }
  // ---------------- pedal view playback ----------------
  // Knob positions are rendered on 5% steps (what the wheel and arrow keys move by), so a setting
  // reached twice, or one pre-rendered as a neighbour, is found in the cache.
  const STEP = 0.05, CACHE_BYTES = 80e6, DEBOUNCE = 350;
  // seconds of audio per simulator run: shorter runs keep the page responsive while you listen
  // (measured on the overdrive: same total time at 0.02 as 0.05, longest freeze ~120 ms not ~280 ms;
  // 0.01 is ~20% slower overall but keeps nearly every run under 50 ms, right for background work)
  // Runs are also sized to take about FG_RUN_MS each (ngspice's cost varies with the signal).
  const FG_CHUNK = 0.02, FG_RUN_MS = 80;
  // loudness: each circuit gets ONE playback gain (set from the first setting heard, so it plays at a
  // comfortable level), kept for all its knob settings, so Level/Volume/Drive changes are heard as
  // they are. Safety: no setting plays more than SAFE x (+12 dB) that reference loudness.
  const REF_RMS = 0.1, SAFE = 4;
  const snap = (v) => Math.max(0, Math.min(1, Math.round(+v / STEP) * STEP));
  const snapDoc = (doc) => { const d = JSON.parse(JSON.stringify(doc)); for (const p of d.parts) if (p.type === 'pot') p.props.pos = +snap(p.props.pos).toFixed(2); return d; };
  // the loop: a short musical phrase of the chosen clip (a whole bar of the riff, two chords...)
  const loopSecs = (id) => (id === 'file' ? 3 : (W.CLIPS.find((c) => c.id === id) || {}).loop || 3);
  // your own recording is identified by its content, not just its name
  const sigCache = new WeakMap();
  const fileSig = (a) => {
    if (!a) return '';
    if (!sigCache.has(a)) { let h = 2166136261 >>> 0; for (let i = 0; i < a.length; i += 31) { h ^= Math.round(a[i] * 32767) & 0xffff; h = Math.imul(h, 16777619) >>> 0; } sigCache.set(a, a.length + ':' + h.toString(36)); }
    return sigCache.get(a);
  };
  const srcKeyOf = () => JSON.stringify({ clip: $('#pv-src').value, lvl: $('#pv-level').value, f: $('#pv-src').value === 'file' ? AI().S.fileName + '|' + fileSig(AI().S.file) : '' });
  // everything after the circuit: amp, room, cabinet (designed or the user's IR file)
  const ampKeyOf = () => JSON.stringify({ amp: $('#pv-amp').value, room: !!($('#au-room') && $('#au-room').checked), cab: W.cab ? W.cab.key() : '' });
  // the whole circuit is in the key (values, wiring, supply), so any change re-renders instead of replaying old audio
  const keyOfDoc = (d) => JSON.stringify({ parts: d.parts.map((p) => [p.type, p.x, p.y, p.rot, p.flip, p.type === 'pot' ? { ...p.props, pos: +snap(p.props.pos).toFixed(2) } : p.props]), wires: d.wires, pw: d.power, cp: d.customPower, src: srcKeyOf() });
  const keyOf = () => keyOfDoc(W.app.doc);
  // the circuit without its knob and switch settings: all settings of one pedal share a playback gain
  const isCtl = (p) => p.type === 'pot' || p.type === 'spdt' || p.type === 'spst';
  const circKeyOfDoc = (d) => JSON.stringify({ parts: d.parts.map((p) => [p.type, p.x, p.y, p.rot, p.flip, isCtl(p) ? { ...p.props, pos: null } : p.props]), wires: d.wires, pw: d.power, cp: d.customPower, src: srcKeyOf() });

  function msg(t, bad) { const m = $('#pv-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }
  function status(t) { const m = $('#pv-status'); if (m) m.textContent = t; }
  function progress(f) { const pr = $('.pv-prog'); if (!pr) return; pr.hidden = f == null; if (f != null) $('#pv-bar').style.width = Math.round(f * 100) + '%'; }
  // loading state for the interface: W.pedalPlayback.onState(cb)
  function emit(patch) {
    Object.assign(P.st, patch);
    const s = { ...P.st, prefetch: P.st.prefetch && { ...P.st.prefetch } };
    for (const cb of P.subs) try { cb(s); } catch (e) { console.error(e); }
  }
  const hearing = () => { const pl = P.playing; if (!pl || pl.t0 == null) return 'none'; if (!P.on) return 'bypass'; if (!pl.a) return 'none'; return pl.wetKey === keyOf() ? 'pedal' : 'previous'; };

  // the guitar loop (the same take for every setting, so the cache compares like with like). It is
  // seamless: notes ringing past the end wrap onto the start, a recording crossfades into itself.
  async function getSrc() {
    const k = srcKeyOf();
    if (P.srcCache.has(k)) return P.srcCache.get(k);
    const id = $('#pv-src').value, n = Math.round(R * loopSecs(id));
    let x = id === 'file' ? AI().loopRecording(AI().S.file, n) : AI().loopClip(id);
    x = x.map((v) => v * +$('#pv-level').value);
    const s = { x, key: k };
    if (P.srcCache.size > 8) P.srcCache.delete(P.srcCache.keys().next().value);
    P.srcCache.set(k, s);
    return s;
  }
  // a loop through the amp, cabinet and room as it sounds when repeating: the end of the loop is
  // played into them first, so their tails (cabinet, room, model) carry over the wrap
  async function ampLoop(x) {
    const n = x.length, w = Math.min(n, Math.round(R * 1.0)), inp = new Float32Array(w + n);
    inp.set(x.subarray(n - w), 0); inp.set(x, w);
    const y = await AI().runAmp($('#pv-amp').value, inp, 0, null, () => false);
    return fitLen(y.subarray(w), n).slice();
  }
  // seconds of the loop's end played into the circuit before the loop itself, so the render starts
  // as if the loop had been going round: ringing notes, echo repeats and settled bias carry over the wrap
  const preRollSecs = (doc) => (doc.parts.some((p) => p.type === 'echo') ? 1.0 : 0.3);
  async function renderLoop(doc, x, q, onProgress, isCancelled, opts) {
    const n = x.length, pre = Math.min(n, Math.round(R * preRollSecs(doc))), inp = new Float32Array(pre + n);
    inp.set(x.subarray(n - pre), 0); inp.set(x, pre);
    const fi = Math.round(R * 0.02); for (let i = 0; i < fi && i < pre; i++) inp[i] *= i / fi;
    const out = await W.renderCircuit(doc, inp, q, onProgress, isCancelled, opts);
    const y = fitLen(out.subarray(Math.min(pre, out.length)), n).slice();
    // the pre-roll's last 50 ms had the same input as the loop's last 50 ms; fading into it at the end
    // makes the wrap continuous even where the circuit isn't periodic (an LFO's phase, for one)
    const X = Math.min(pre, Math.round(R * 0.05), n >> 2);
    for (let i = 0; i < X; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 1)) / X), k = n - X + i, j = pre - X + i; if (j >= 0 && j < out.length) y[k] = y[k] * (1 - w) + out[j] * w; }
    return y;
  }
  // the clip through the amp with no pedal (quick: no circuit simulation), for the footswitch
  async function getDry() {
    const src = await getSrc(), k = src.key + ampKeyOf();
    if (P.dryCache.has(k)) return P.dryCache.get(k);
    const dry = await ampLoop(src.x), r = W.dsp.rms(dry);
    const d = { x: src.x, dry, rms: r, norm: REF_RMS / Math.max(1e-6, r) };
    if (P.dryCache.size > 8) P.dryCache.delete(P.dryCache.keys().next().value);
    P.dryCache.set(k, d);
    return d;
  }
  // cache: circuit output per setting; the amp/cabinet is applied on use (about 40 ms), so changing
  // the amp or cabinet doesn't need the circuit simulated again
  const bytesOf = (e) => 4 * (e.out.length + (e.wet ? e.wet.length : 0));
  function recount() { let b = 0; for (const e of P.cache.values()) b += bytesOf(e); P.bytes = b; }
  function store(key, out, q, circ) {
    P.cache.delete(key);
    const e = { key, out, q, circ, wet: null, wetAmp: null, rms: 0 };
    P.cache.set(key, e);
    trim();
    return e;
  }
  function trim() {
    recount();
    // oldest first, but never what is playing or being worked on
    for (const [k, e] of P.cache) {
      if (P.bytes <= CACHE_BYTES || P.cache.size <= 2) break;
      if ((P.playing && P.playing.wetKey === k) || (P.job && P.job.key === k)) continue;
      P.bytes -= bytesOf(e); P.cache.delete(k);
    }
  }
  // most recently used goes last (only if it is still cached: an evicted entry is not brought back)
  function touch(e) { if (P.cache.get(e.key) !== e) return; P.cache.delete(e.key); P.cache.set(e.key, e); }
  async function wetOf(e) {
    const ak = ampKeyOf();
    if (e.wetAmp === ak) return e;
    if (e.pending && e.pendingAmp === ak) return e.pending; // already being worked out
    e.pendingAmp = ak;
    e.pending = (async () => {
      try {
        const wet = await ampLoop(e.out);
        if (e.pendingAmp === ak) { e.wet = wet; e.wetAmp = ak; e.rms = W.dsp.rms(wet); }
      } finally { if (e.pendingAmp === ak) { e.pending = null; e.pendingAmp = null; } }
      recount();
      return e;
    })();
    return e.pending;
  }
  const fitLen = (a, n) => { if (a.length === n) return a; const o = new Float32Array(n); o.set(a.subarray(0, n)); return o; };
  // the playback gain of a setting: the circuit's own gain, capped against huge jumps
  function gainOf(e, pl) {
    const k = e.circ + '|' + e.wetAmp, r = Math.max(1e-6, e.rms);
    let g = P.levels.get(k);
    if (g == null) {
      // a first setting that is nearly silent or extremely loud shouldn't set the level for the rest
      g = Math.max(pl.dry.norm / SAFE, Math.min(pl.dry.norm * SAFE, REF_RMS / r));
      if (P.levels.size > 40) P.levels.delete(P.levels.keys().next().value);
      P.levels.set(k, g);
    }
    return { g: Math.min(g, (REF_RMS * SAFE) / r), ref: g };
  }

  // Play (again=true: amp, cabinet, clip or level changed while playing; a circuit render already
  // under way for the same setting carries on instead of starting over)
  async function play(again) {
    const c = AI().ac(); if (c.state === 'suspended') await c.resume();
    const keep = again === true && P.job && !P.job.cancel && P.job.key === keyOf();
    stop(!keep);
    const tok = P.tok;
    $('#pv-play').textContent = '■ Stop';
    let d;
    try { d = await getDry(); } catch (e) { msg(e.message, true); stop(true); return; }
    if (tok !== P.tok) return; // stopped (or Play pressed again) while the clip was being prepared
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1; lim.connect(c.destination);
    // nothing sounds until there is something to hear: the pedal (footswitch on) or the bypassed guitar (off)
    P.playing = { a: null, b: null, lim, t0: null, dry: d, dur: d.x.length / R, norm: null, ref: null, wetKey: null, wetAmp: null };
    const hit = P.cache.get(keyOf());
    if (hit) { const ok = await useEntry(hit); if (ok && tok === P.tok) settle(hit); return; }
    setGains();
    msg(P.on ? 'Simulating the circuit… the pedal starts playing as soon as it is ready.' : 'Playing with the pedal off. Click the footswitch to turn it on.');
    update();
  }
  // start the loop clock (and the bypassed-guitar loop) if nothing has sounded yet
  function ensureStarted() {
    const pl = P.playing; if (!pl || pl.t0 != null) return;
    pl.t0 = AI().ac().currentTime + 0.05;
    pl.b = loop(pl.dry.dry, pl.lim, pl.t0);
  }
  // a looping buffer, started so it lines up with the loop already playing
  function loop(data, dest, when) {
    const c = AI().ac(), buf = c.createBuffer(1, data.length, R); buf.copyToChannel(data, 0);
    const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
    const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(dest);
    const dur = data.length / R, offset = (((when - P.playing.t0) % dur) + dur) % dur;
    s.start(when, offset);
    return { s, g };
  }
  // swap in a rendered pedal sound, crossfading at the same point of the loop. Resolves true if it
  // was swapped in (or already playing), false if it was dropped: a later swap or Stop won, or the
  // knob has moved on to another setting while its amp/cabinet was being applied.
  async function useEntry(e) {
    const pl = P.playing; if (!pl) return false;
    const seq = ++P.swapSeq;
    await wetOf(e);
    if (P.playing !== pl || seq !== P.swapSeq) return false;
    if (pl.a && e.key !== keyOf()) return false; // something is playing already; wait for the current setting
    touch(e);
    if (pl.a && pl.wetKey === e.key && pl.q === e.q && pl.wetAmp === e.wetAmp && pl.wet === e.wet) { emit({ hearing: hearing(), quality: e.q }); return true; }
    ensureStarted();
    const c = AI().ac(), when = Math.max(c.currentTime + 0.03, pl.t0);
    const old = pl.a;
    pl.a = loop(fitLen(e.wet, pl.dry.x.length), pl.lim, when);
    const gn = gainOf(e, pl);
    pl.norm = gn.g; pl.ref = gn.ref; pl.wetKey = e.key; pl.q = e.q; pl.wetAmp = e.wetAmp; pl.wet = e.wet;
    if (old) { old.g.gain.setTargetAtTime(0, when, 0.03); setTimeout(() => { try { old.s.stop(); } catch {} }, 400); }
    setGains(when);
    const cur = e.key === keyOf();
    status(cur && e.q === 'fast' ? 'Quick preview of this setting; full quality on its way…' : '');
    msg(P.on ? 'Playing. Turn the knobs, or click the footswitch to compare with the pedal off.' : 'Playing with the pedal off. Click the footswitch to turn it on.');
    emit({ hearing: hearing(), quality: e.q });
    return true;
  }
  function setGains(when) {
    const pl = P.playing; if (!pl) return;
    if (!P.on) ensureStarted(); // footswitch off: the guitar straight into the amp plays at once, on purpose
    const c = AI().ac(), t = Math.max(c.currentTime, when || 0);
    if (pl.a) pl.a.g.gain.setTargetAtTime(P.on ? pl.norm : 0, t, 0.02);
    // the bypassed guitar gets the same playback gain as the pedal (both are volts into the amp), so
    // on/off compares the way a real pedal does: a boost is louder, a cut quieter
    const byp = pl.ref ? Math.min(pl.ref, (REF_RMS * SAFE) / Math.max(1e-6, pl.dry.rms)) : pl.dry.norm;
    if (pl.b) pl.b.g.gain.setTargetAtTime(P.on ? 0 : byp, t, 0.02);
    emit({ hearing: hearing() });
  }
  // after jumping to a cached sound: stop work on other settings, and finish this one if only the quick version exists
  function settle(e) {
    if (P.job && P.job.key !== keyOf()) { P.job.cancel = true; P.job = null; progress(null); }
    if (e.q !== 'best') update(); else { emit({ phase: 'playing', progress: 1, etaSeconds: 0 }); scheduleBackground(); }
  }
  // the loading state of a render that is still the one you're waiting for
  function emitJob(job) { emit({ phase: job.phase, progress: job.f || 0, etaSeconds: eta(job.q, job.f || 0, job), quality: job.q, hearing: hearing() }); }
  function onKnob() {
    // wait until the knob settles, then re-simulate; the previous setting keeps playing meanwhile
    clearTimeout(P.timer);
    if (!P.playing) return;
    stopBackground(); // the simulator is needed for this setting now
    const key = keyOf();
    // a render for a setting you've turned away from no longer reports progress (it is cancelled
    // when the new render starts, or picks up again if you turn back)
    if (P.job) P.job.quiet = P.job.key !== key;
    const hit = P.cache.get(key);
    if (hit) {
      if (P.job && P.job.key !== key) { P.job.cancel = true; P.job = null; progress(null); }
      const pl = P.playing;
      useEntry(hit).then((ok) => { if (ok && P.playing === pl && hit.key === keyOf()) settle(hit); });
      return;
    }
    if (P.job && P.job.key === key) { emitJob(P.job); return; } // back to the setting being rendered
    status('Knob moved: working out the new sound…');
    emit({ phase: 'rendering', progress: 0, etaSeconds: eta('fast', 0, null), quality: 'fast', hearing: hearing() });
    P.timer = setTimeout(update, DEBOUNCE);
  }

  // seconds of simulation per second of audio, per quality, measured on this circuit
  const sigOf = (doc) => doc.parts.map((p) => p.type).join(',') + doc.wires.length;
  function eta(q, f, job) {
    if (job && f > 0.04 && job.t0) { const el = (performance.now() - job.t0) / 1000; return Math.max(0, (el / f) * (1 - f)); }
    const sp = P.speed[sigOf(W.app.doc) + q];
    return sp && P.playing ? sp * P.playing.dur * (1 - (f || 0)) : null;
  }

  // simulate the current setting: a quick 24 kHz pass first, then full quality
  async function update() {
    clearTimeout(P.timer);
    if (!P.playing) return;
    const key = keyOf();
    if (P.job && P.job.key === key) { P.job.quiet = false; emitJob(P.job); return; } // already on it
    if (P.job) P.job.cancel = true;
    stopBackground();
    const job = { key, cancel: false, quiet: false, doc: snapDoc(W.app.doc), phase: 'rendering', q: 'fast', f: 0 }; // the circuit exactly as the key describes it
    P.job = job;
    const live = () => !job.cancel && P.job === job && !!P.playing;
    try {
      const src = await getSrc();
      for (const q of ['fast', 'best']) {
        if (!live()) return;
        const have = P.cache.get(key);
        if (have && (have.q === 'best' || q === 'fast')) { const pl = P.playing; if (!job.quiet && (pl.wetKey !== key || pl.q !== have.q)) await useEntry(have); continue; }
        const first = q === 'fast';
        if (first) status('Simulating the circuit…');
        job.t0 = performance.now(); job.phase = first ? 'rendering' : 'upgrading'; job.q = q; job.f = 0;
        if (!job.quiet) emitJob(job);
        const out = await renderLoop(job.doc, src.x, q, (f) => {
          job.f = f;
          if (P.job !== job || job.quiet) return;
          progress(f);
          if (first) status(`Simulating the circuit… ${Math.round(f * 100)}%`);
          emit({ progress: f, etaSeconds: eta(q, f, job) });
        }, () => job.cancel || P.job !== job, { chunk: FG_CHUNK, targetMs: FG_RUN_MS });
        P.speed[sigOf(job.doc) + q] = (performance.now() - job.t0) / 1000 / (src.x.length / R);
        const e = store(key, out, q, circKeyOfDoc(job.doc));
        if (!live()) return;
        if (!job.quiet) await useEntry(e);
      }
    } catch (e) {
      if (e.message !== 'cancelled') { job.failed = true; msg(e.message, true); status(''); if (P.job === job) emit({ phase: P.playing && P.playing.a ? 'playing' : 'idle', progress: 0, etaSeconds: null, error: e.message }); }
    } finally {
      if (P.job === job) {
        P.job = null; progress(null);
        if (P.playing && !job.cancel && !job.failed && !job.quiet && P.st.phase !== 'idle') { emit({ phase: 'playing', progress: 1, etaSeconds: 0, error: null }); scheduleBackground(); }
      }
    }
  }

  // ---- background pre-rendering of neighbouring settings ----
  // While you listen, settings one step (5%) and four steps (20%) either side of each knob, then
  // each switch flipped, are rendered at the quick quality. Low priority and polite: short simulator
  // runs with gaps between them (the page stays responsive), paused while you reach for a knob
  // (userActive), stopped the moment a knob moves or anything else needs the simulator, and the cache
  // stays under CACHE_BYTES.
  // each simulator run is sized to take about BG_RUN_MS (under the 50 ms that makes a page feel stuck)
  const BG_CHUNK = 0.01, BG_RUN_MS = 30, BG_GAP = 15, QUIET_MS = 1500;
  function neighbours(doc) {
    const pots = doc.parts.filter((p) => p.type === 'pot'), sws = doc.parts.filter((p) => p.type === 'spdt' || (p.type === 'spst' && !/S\d|ROM/.test(p.props.knobName || '')));
    const out = [];
    for (const dv of [STEP, 4 * STEP]) for (const p of pots) for (const s of [1, -1]) {
      const v = +snap(+p.props.pos + s * dv).toFixed(2);
      if (v === +snap(p.props.pos).toFixed(2)) continue;
      const d = JSON.parse(JSON.stringify(doc)); d.parts.find((q) => q.id === p.id).props.pos = v; out.push(d);
    }
    for (const p of sws) { const d = JSON.parse(JSON.stringify(doc)); const q = d.parts.find((x) => x.id === p.id); q.props.pos = q.type === 'spdt' ? (q.props.pos === 'A' ? 'B' : 'A') : q.props.pos === 'Closed' ? 'Open' : 'Closed'; out.push(d); }
    return out;
  }
  function stopBackground() {
    clearTimeout(P.bgTimer);
    if (P.bg) { P.bg.cancel = true; P.bg = null; if (P.st.prefetch) emit({ prefetch: null }); }
  }
  function scheduleBackground(ms) {
    stopBackground();
    if (!P.prefetchOn) return;
    P.bgTimer = setTimeout(background, Math.max(ms || 800, P.quietUntil - performance.now()));
  }
  // the user is reaching for a control: background work pauses at the end of the simulator run in
  // progress (sized to about BG_RUN_MS) and stays paused until QUIET_MS after the
  // last sign of activity; nothing already done is lost. A knob actually moving cancels it (onKnob).
  function userActive() { P.quietUntil = performance.now() + QUIET_MS; }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function background() {
    P.bgTimer = 0;
    if (!P.playing || P.job || P.bg) return;
    if (performance.now() < P.quietUntil) { scheduleBackground(P.quietUntil - performance.now()); return; }
    const bg = { cancel: false }, base = snapDoc(W.app.doc), baseKey = keyOf(), pl = P.playing;
    const todo = neighbours(base).filter((d) => !P.cache.has(keyOfDoc(d)));
    if (!todo.length) return;
    P.bg = bg;
    const live = () => !bg.cancel && P.bg === bg && P.playing === pl && !P.job && keyOf() === baseKey;
    // between simulator runs: a gap, then wait for an idle moment, and not while you're at the controls
    const pause = async () => {
      await sleep(BG_GAP);
      if (window.requestIdleCallback) await new Promise((r) => requestIdleCallback(r, { timeout: 250 }));
      while (live() && performance.now() < P.quietUntil) await sleep(100);
    };
    try {
      const src = await getSrc();
      let done = 0;
      for (const d of todo) {
        if (!live()) return;
        if (P.bytes > CACHE_BYTES * 0.9) break; // leave room for what you actually play
        const k = keyOfDoc(d);
        if (P.cache.has(k)) { done++; continue; }
        emit({ prefetch: { done, total: todo.length } });
        const out = await renderLoop(d, src.x, 'fast', () => {}, () => !live(), { chunk: BG_CHUNK, targetMs: BG_RUN_MS, pause });
        if (!live()) return;
        store(k, out, 'fast', circKeyOfDoc(d));
        done++;
      }
      emit({ prefetch: { done, total: todo.length } });
    } catch (e) { if (e.message !== 'cancelled') console.warn('pre-render', e.message); }
    finally { if (P.bg === bg) { P.bg = null; emit({ prefetch: null }); } }
  }

  function stop(cancel) {
    P.tok = (P.tok || 0) + 1;
    P.swapSeq++;
    clearTimeout(P.timer);
    stopBackground();
    if (cancel && P.job) { P.job.cancel = true; P.job = null; progress(null); }
    if (P.playing) { for (const n of [P.playing.a, P.playing.b]) if (n) try { n.s.stop(); } catch {} try { P.playing.lim.disconnect(); } catch {} P.playing = null; }
    const b = $('#pv-play'); if (b) b.textContent = '▶ Play';
    status('');
    if (P.st.phase !== 'idle' || P.st.hearing !== 'none') emit({ phase: 'idle', progress: 0, etaSeconds: null, quality: null, hearing: 'none', prefetch: null });
  }
  // a different cabinet changes the sound after the circuit: re-apply it to what's playing
  if (W.cab) W.cab.onChange(() => { if (P.playing) play(true); });

  // Interface for the pedal view (dev-ui): loading state and controls.
  //   onState(cb) -> unsubscribe; cb({ phase, progress, etaSeconds, quality, hearing, prefetch, error })
  //     phase: 'idle' (stopped) | 'rendering' (first sound, or a knob setting not heard before) |
  //            'upgrading' (playing the quick 24 kHz version, rendering 48 kHz) | 'playing' (done)
  //     progress 0..1 of the current render; etaSeconds: estimate (null until known);
  //     quality: 'fast' | 'best' of the render in progress or just swapped in;
  //     hearing: 'none' (silent, waiting for the first render) | 'pedal' | 'previous' (the last
  //            setting, while the new one renders) | 'bypass' (footswitch off);
  //     prefetch: null or { done, total } while neighbouring settings are pre-rendered.
  //   restart(): after the amp, cabinet, clip or level changed while playing (keeps a circuit render
  //     that is still valid). userActive(): call when the user reaches for a control (pointerenter,
  //     pointerdown, wheel, focus): background pre-rendering steps aside at once and resumes later.
  W.pedalPlayback = {
    onState(cb) { P.subs.add(cb); try { cb({ ...P.st }); } catch {} return () => P.subs.delete(cb); },
    state: () => ({ ...P.st }),
    play: () => play(), stop: () => stop(true), isPlaying: () => !!P.playing,
    restart: () => (P.playing ? play(true) : undefined),
    userActive,
    setPrefetch(on) { P.prefetchOn = !!on; if (!on) stopBackground(); },
    // test hooks
    _entry: () => P.cache.get(keyOf()) || null, _keyOf: keyOf, _P: P,
  };

})();
