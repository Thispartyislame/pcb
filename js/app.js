// Wamplame editor: drawing, selection, properties, running the simulator.
(function () {
  const W = window.W;
  const $ = (s) => document.querySelector(s);
  const svg = $('#canvas');
  const G = 10; // grid
  const STORE = 'wamplame.current';
  const snap = (v) => Math.round(v / G) * G;
  const key = (x, y) => x + ',' + y;

  // ---------------- state ----------------
  const A = {
    doc: null,
    sel: new Set(),
    mode: 'select', // select | place | wire
    placing: null, // {type, rot, flip}
    wire: null, // {x, y} start of current segment
    cursor: [0, 0],
    view: { s: 2, tx: 0, ty: 0 },
    undo: [], redo: [],
    issues: [], results: null, stale: true, hasRun: false,
    showVolts: true, conn: null, hover: null, clip: null, pasteN: 0,
    // "Where is it clipping?": W.clipReport of the last test-note run (A.clip is the copy/paste clipboard)
    clipRep: null, clipStale: false, showClip: true,
  };
  W.app = A;

  function blankDoc() {
    return { version: 1, name: 'Untitled circuit', power: '9V', customPower: '', parts: [], wires: [], nextId: 1 };
  }
  const newId = (p) => p + A.doc.nextId++;
  const partById = (id) => A.doc.parts.find((p) => p.id === id);
  const wireById = (id) => A.doc.wires.find((w) => w.id === id);

  // ---------------- undo ----------------
  function checkpoint() {
    A.undo.push(JSON.stringify(A.doc));
    if (A.undo.length > 200) A.undo.shift();
    A.redo = [];
  }
  function undo() {
    if (!A.undo.length) return;
    A.redo.push(JSON.stringify(A.doc));
    A.doc = JSON.parse(A.undo.pop());
    A.sel.clear(); changed();
  }
  function redo() {
    if (!A.redo.length) return;
    A.undo.push(JSON.stringify(A.doc));
    A.doc = JSON.parse(A.redo.pop());
    A.sel.clear(); changed();
  }

  // ---------------- change handling ----------------
  let saveT = 0, liveT = 0;
  function changed(opts = {}) {
    A.stale = true;
    if (A.clipRep) A.clipStale = true;
    precheck();
    if (W.tutorialOnChange) W.tutorialOnChange();
    render();
    renderProps();
    clearTimeout(saveT);
    $('#save-state').textContent = 'Saving…';
    saveT = setTimeout(() => {
      if (W.tutorialActive && W.tutorialActive()) { $('#save-state').textContent = 'Lesson (your own circuit is kept)'; return; }
      try { localStorage.setItem(STORE, JSON.stringify(A.doc)); $('#save-state').textContent = 'Saved in this browser'; }
      catch { $('#save-state').textContent = A.doc.trace ? 'Not saved in the browser (the tracing picture is too big). Use File → Save file.' : 'Not saved (browser storage blocked). Use File → Save file.'; }
    }, 400);
    if (W.audioCircuitChanged) W.audioCircuitChanged();
    fillKnobMenu();
    if (!opts.noRun) rerunSoon(opts.fast ? 30 : 250);
    else docGen++;
    if (A.hasRun) drawPlots(); // graphs from before this change fade until they are redone
  }

  // Cheap checks while drawing (no simulation)
  function precheck() {
    const b = W.build(A.doc);
    A.conn = b.conn;
    if (A.stale) A.issues = b.issues;
    renderIssues();
  }

  // ---------------- running ----------------
  let running = false, rerun = false;
  async function run() {
    if (running) { rerun = true; return; }
    running = true;
    A.hasRun = true;
    const gen = docGen;
    const btn = $('#run');
    btn.classList.add('busy');
    try {
      const built = W.build(A.doc);
      A.conn = built.conn;
      let issues = built.issues.slice();
      let results = null;
      if (built.netlist) {
        A.lastNetlist = built.netlist;
        const { result, errors } = await W.sim.run(built.netlist);
        if (!result) issues.push(W.explainSimError(errors, built));
        else {
          results = W.readOp(A.doc, built, result);
          issues.push(...results.issues);
        }
      }
      // graphs: frequency response (.ac) and the test-note waveform (.tran)
      let freq = null, wave = null, plotMsg = null, clipRep = null;
      if (results) {
        const ctx = built.ctx;
        if (!ctx.inputNet || !ctx.outputNet) plotMsg = 'Add a Guitar input and an Output to see the graphs.';
        else {
          // a quick .ac for exactly this circuit may already be on the graph (knob drags)
          freq = A.freqGen === gen && A.freq ? A.freq : await acResponse(A.doc);
          const inP = A.doc.parts.find((p) => p.type === 'input');
          const f0 = W.parseValue(inP.props.freq) > 0 ? W.parseValue(inP.props.freq) : 220;
          const per = 1 / f0, step = per / 250, t0 = 8 * per, t1 = t0 + 3 * per;
          const tr = W.build(A.doc, `.tran ${W.spiceNum(step)} ${W.spiceNum(t1)} ${W.spiceNum(t0)} ${W.spiceNum(step)}`);
          const r2 = await W.sim.run(tr.netlist);
          const vec = (r, n) => { const d = r.data.find((x) => x.name.toLowerCase() === n.toLowerCase()); return d ? Array.from(d.values) : null; };
          if (r2.result) {
            const t = vec(r2.result, 'time'), out = vec(r2.result, `v(${ctx.outputNet})`), inp = vec(r2.result, `v(${ctx.inputNet})`);
            if (t && out && inp) wave = { t, out, inp, f0 };
            try { clipRep = W.clipReport ? W.clipReport(A.doc, tr, r2.result) : null; } catch (e) { console.warn('clip report', e); }
          } else plotMsg = 'The waveform could not be simulated. ' + W.explainSimError(r2.errors, tr).text;
        }
      }
      if (gen >= A.freqGen) { A.freq = freq; A.freqGen = gen; }
      A.wave = wave; A.plotMsg = plotMsg;
      A.clipRep = clipRep; A.clipStale = false;
      A.results = results;
      A.issues = issues;
      A.stale = false;
      const n = issues.filter((i) => i.level !== 'info').length;
      if (W.tutorialBusy && W.tutorialBusy()) status('');
      else if (!A.doc.parts.length) status('Nothing to run yet: add some parts.');
      else status(results ? (n ? `Ran. ${n} thing${n > 1 ? 's' : ''} to look at.` : 'Ran. No problems found.') : 'Could not run. See the list on the right.');
    } catch (e) {
      console.error(e);
      A.issues = [{ level: 'error', text: 'Something went wrong inside the simulator: ' + e.message, parts: [] }];
    }
    btn.classList.remove('busy');
    running = false;
    renderIssues(); render(); renderProps(); drawPlots();
    if (rerun) { rerun = false; run(); }
    else updateOverlay();
  }

  // ---------------- instant response (.ac only) ----------------
  // An .ac run takes a fraction of a second, the .tran and audio take longer. When a knob moves,
  // the response graph is redrawn from a quick .ac straight away (latest wins, at most one in
  // flight); the full Run follows when the knob rests. docGen counts circuit changes so an older
  // result never replaces a newer one.
  let docGen = 0;
  A.freqGen = -1;
  // -> {f, db} (output over input, dB) or null if the circuit can't be analysed
  async function acResponse(doc) {
    const ac = W.build(doc, '.ac dec 40 10 20000');
    const ctx = ac.ctx;
    if (!ac.netlist || !ctx || !ctx.inputNet || !ctx.outputNet) return null;
    const r = await W.sim.run(ac.netlist);
    if (!r.result) return null;
    const vec = (n) => { const d = r.result.data.find((x) => x.name.toLowerCase() === n.toLowerCase()); return d ? Array.from(d.values) : null; };
    // relative to the guitar's own signal (before its pickup), so the pickup's loading shows: a
    // fuzz or treble booster that loads the pickup loses treble here as it does on a real guitar
    const fv = vec('frequency'), vo = vec(`v(${ctx.outputNet})`), vi = (ac.srcNode && vec(`v(${ac.srcNode})`)) || vec(`v(${ctx.inputNet})`);
    if (!fv || !vo || !vi) return null;
    const mag = (c) => Math.max(1e-12, Math.hypot(c.real, c.img));
    return { f: fv.map((x) => (typeof x === 'object' ? x.real : x)), db: vo.map((o, i) => 20 * Math.log10(mag(o) / mag(vi[i]))) };
  }
  W.acResponse = acResponse;
  const quick = { busy: false, again: false };
  async function quickFreq() {
    if (quick.busy) { quick.again = true; return; }
    quick.busy = true;
    try {
      do {
        quick.again = false;
        const gen = docGen;
        let fr = null;
        try { fr = await acResponse(A.doc); } catch (e) { console.warn(e); }
        if (fr && gen > A.freqGen) { A.freq = fr; A.freqGen = gen; drawPlots(); }
      } while (quick.again);
    } finally { quick.busy = false; }
    updateOverlay();
  }
  const liveOn = () => A.hasRun && $('#live').checked;
  // after a knob or value change: quick .ac now, the full run once things settle.
  // With Live off a knob still redraws the response (an .ac is cheap); the waveform and the clip
  // marks wait for Run and show as out of date until then.
  function rerunSoon(delay, knob) {
    docGen++;
    if (liveOn()) { quickFreq(); clearTimeout(liveT); liveT = setTimeout(run, delay); }
    else if (knob && A.hasRun && A.freq) quickFreq();
  }

  // ---------------- "What does this knob do?" ----------------
  // The response with one knob at 0 / 50 / 100% (switches: A / B), the other knobs as set.
  // 3 .ac runs, cached until anything but that knob changes. A.ovSel: '' off, 'last' = the
  // selected knob or else the one moved last, or a part id.
  A.ovSel = ''; A.ov = null; A.lastKnob = null;
  const ov = { busy: false, again: false };
  const knobParts = () => A.doc.parts.filter((p) => W.PARTS[p.type].knob);
  // A.ovPedal: the pedal view's graph is open and wants the knob in use, whatever the workbench menu says
  A.ovPedal = false;
  function overlayKnob() {
    const sel = A.ovSel || (A.ovPedal ? 'last' : '');
    if (!sel) return null;
    const ks = knobParts();
    if (sel !== 'last') return ks.find((p) => p.id === sel) || null;
    return ks.find((p) => A.sel.has(p.id)) || ks.find((p) => p.id === A.lastKnob) || ks[0] || null;
  }
  function overlayKey(k) {
    return JSON.stringify([k.id, A.doc.power, A.doc.customPower, A.doc.wires, A.doc.parts.map((p) => (p.id === k.id ? { ...p, props: { ...p.props, pos: null } } : p))]);
  }
  async function updateOverlay() {
    if (ov.busy) { ov.again = true; return; }
    const k = overlayKnob();
    if (!k) { if (A.ov) { A.ov = null; drawPlots(); } return; }
    const key = overlayKey(k);
    if (A.ov && A.ov.key === key) return; // already drawn for this circuit
    ov.busy = true;
    try {
      const positions = k.type === 'pot' ? [0, 0.5, 1] : ['A', 'B'];
      const curves = [];
      for (const pos of positions) {
        if (quick.busy) break; // a knob is moving: let its quick run go first, then start over
        const doc = JSON.parse(JSON.stringify(A.doc, (n, v) => (n === 'trace' ? undefined : v)));
        doc.parts.find((p) => p.id === k.id).props.pos = pos;
        const fr = await acResponse(doc);
        if (overlayKnob() !== k || overlayKey(k) !== key) break; // changed meanwhile
        if (!fr) { curves.length = 0; break; }
        curves.push({ ...fr, pos, label: typeof pos === 'number' ? Math.round(pos * 100) + '%' : pos });
      }
      if (curves.length === positions.length) A.ov = { key, id: k.id, name: k.props.knobName || k.name, curves };
      else if (!quick.busy && overlayKnob() === k && overlayKey(k) === key) A.ov = null; // could not be simulated
      else ov.again = true;
      drawPlots();
    } finally { ov.busy = false; }
    if (ov.again) { ov.again = false; if (!quick.busy) updateOverlay(); }
  }
  // keep the knob list in the graph's "What does this knob do?" menu up to date
  let knobListSig = '';
  function fillKnobMenu() {
    const sel = $('#freq-knob');
    if (!sel) return;
    const ks = knobParts();
    const sig = ks.map((p) => p.id + ':' + (p.props.knobName || p.name)).join('|') + '#' + A.ovSel;
    if (sig === knobListSig) return;
    knobListSig = sig;
    if (A.ovSel && A.ovSel !== 'last' && !ks.some((p) => p.id === A.ovSel)) A.ovSel = '';
    sel.innerHTML = `<option value="">What a knob does: off</option>` + (ks.length ? `<option value="last">Knob: the one in use</option>` : '') +
      ks.map((p) => `<option value="${W.esc(p.id)}">Knob: ${W.esc(p.props.knobName || p.name)}</option>`).join('');
    sel.value = A.ovSel;
    sel.disabled = !ks.length;
  }

  // ---------------- view transform ----------------
  function applyView() {
    const v = A.view;
    $('#view').setAttribute('transform', `translate(${v.tx} ${v.ty}) scale(${v.s})`);
    $('#zoom-pct').textContent = Math.round(v.s * 50) + '%';
  }
  function toWorld(e) {
    const r = svg.getBoundingClientRect();
    return [(e.clientX - r.left - A.view.tx) / A.view.s, (e.clientY - r.top - A.view.ty) / A.view.s];
  }
  function zoomAt(f, cx, cy) {
    const v = A.view;
    const s = Math.min(12, Math.max(0.3, v.s * f));
    v.tx = cx - ((cx - v.tx) * s) / v.s;
    v.ty = cy - ((cy - v.ty) * s) / v.s;
    v.s = s;
    applyView();
  }
  function bounds(parts, wires) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of parts) {
      const b = partBox(p);
      x1 = Math.min(x1, b[0]); y1 = Math.min(y1, b[1]); x2 = Math.max(x2, b[2]); y2 = Math.max(y2, b[3]);
    }
    for (const w of wires) {
      x1 = Math.min(x1, w.x1, w.x2); y1 = Math.min(y1, w.y1, w.y2); x2 = Math.max(x2, w.x1, w.x2); y2 = Math.max(y2, w.y1, w.y2);
    }
    return isFinite(x1) ? [x1, y1, x2, y2] : null;
  }
  function fit() {
    const b = bounds(A.doc.parts, A.doc.wires);
    const r = svg.getBoundingClientRect();
    if (!b) { A.view = { s: 2, tx: r.width / 2, ty: r.height / 2 }; applyView(); return; }
    const pad = 40;
    const s = Math.min(6, Math.max(0.4, Math.min((r.width - pad * 2) / Math.max(40, b[2] - b[0]), (r.height - pad * 2) / Math.max(40, b[3] - b[1]))));
    A.view = { s, tx: r.width / 2 - ((b[0] + b[2]) / 2) * s, ty: r.height / 2 - ((b[1] + b[3]) / 2) * s };
    applyView();
  }

  // ---------------- geometry helpers ----------------
  function partBox(p) {
    const b = W.PARTS[p.type].box;
    const c = [W.xform(p, b[0], b[1]), W.xform(p, b[2], b[3]), W.xform(p, b[0], b[3]), W.xform(p, b[2], b[1])];
    return [Math.min(...c.map((q) => q[0])), Math.min(...c.map((q) => q[1])), Math.max(...c.map((q) => q[0])), Math.max(...c.map((q) => q[1]))];
  }
  function allPins() {
    const out = [];
    for (const p of A.doc.parts) for (const q of W.pinsOf(p)) out.push({ part: p, ...q });
    return out;
  }
  function nearPin(x, y, r = 4) {
    let best = null, bd = r;
    for (const q of allPins()) { const d = Math.hypot(q.x - x, q.y - y); if (d <= bd) { bd = d; best = q; } }
    return best;
  }
  function pointIsConnected(x, y, exclude = new Set()) {
    if (allPins().some((q) => q.x === x && q.y === y)) return true;
    return A.doc.wires.some((w) => !exclude.has(w.id) && ((w.x1 === x && w.y1 === y) || (w.x2 === x && w.y2 === y) || W.onSegment(x, y, w)));
  }

  // ---------------- rendering ----------------
  function partClass(p) {
    const lv = A.issues.filter((i) => i.parts && i.parts.includes(p.id)).map((i) => i.level);
    return ['part', A.sel.has(p.id) && 'sel', lv.includes('error') ? 'err' : lv.includes('warn') ? 'warn' : '', A.hover === p.id && 'hl'].filter(Boolean).join(' ');
  }
  // where a part's name label goes: above / below (wide parts) or right / left (tall parts)
  function labelPlace(p, bx = partBox(p)) {
    const horiz = bx[2] - bx[0] >= bx[3] - bx[1];
    return horiz ? (p.labelFlip ? 'bottom' : 'top') : (p.labelFlip ? 'left' : 'right');
  }
  function partSvg(p, ghost) {
    const d = W.PARTS[p.type];
    const t = `translate(${p.x} ${p.y}) rotate(${(p.rot || 0) * 90}) scale(${p.flip ? -1 : 1} 1)`;
    const b = d.box;
    let s = `<g class="${ghost ? 'part ghost' : partClass(p)}" data-id="${p.id || ''}" transform="${t}">` +
      `<rect class="hit" x="${b[0] - 3}" y="${b[1] - 3}" width="${b[2] - b[0] + 6}" height="${b[3] - b[1] + 6}"/>` +
      `<g class="sym">${d.draw(p)}</g></g>`;
    // label, kept upright
    if (!d.noName || d.text(p)) {
      const bx = partBox(p);
      const side = labelPlace(p, bx), horiz = side === 'top' || side === 'bottom';
      const txt = [d.noName ? '' : p.name, d.text(p), p.props.knobName ? `“${p.props.knobName}”` : ''].filter(Boolean).join(' ');
      if (txt) {
        let x, y, anchor;
        if (horiz) { x = (bx[0] + bx[2]) / 2; y = p.labelFlip ? bx[3] + 11 : bx[1] - 4; anchor = 'middle'; }
        else { x = p.labelFlip ? bx[0] - 4 : bx[2] + 4; y = (bx[1] + bx[3]) / 2 + 3; anchor = p.labelFlip ? 'end' : 'start'; }
        s += `<text class="plabel${ghost ? ' ghost' : ''}" x="${x}" y="${y}" text-anchor="${anchor}">${W.esc(txt)}</text>`;
      }
    }
    return s;
  }

  function render() {
    const doc = A.doc;
    const wireIssues = new Set(A.issues.flatMap((i) => i.wires || []));
    $('#l-wires').innerHTML = doc.wires.map((w) =>
      `<g class="wire${A.sel.has(w.id) ? ' sel' : ''}${wireIssues.has(w.id) ? ' loose' : ''}" data-id="${w.id}">` +
      `<line class="whit" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/>` +
      `<line class="wl" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/></g>`).join('');
    $('#l-parts').innerHTML = doc.parts.map((p) => partSvg(p)).join('');
    $('#l-ghost').innerHTML = W.tutorialGhostSvg ? W.tutorialGhostSvg() : '';

    // junction dots and open pins
    const count = new Map();
    const bump = (k, n = 1) => count.set(k, (count.get(k) || 0) + n);
    for (const w of doc.wires) { bump(key(w.x1, w.y1)); bump(key(w.x2, w.y2)); }
    const pins = allPins();
    for (const q of pins) bump(key(q.x, q.y));
    for (const k of [...count.keys()]) {
      const [x, y] = k.split(',').map(Number);
      for (const w of doc.wires) if (W.onSegment(x, y, w)) bump(k, 2);
    }
    let dots = '';
    for (const [k, c] of count) {
      const [x, y] = k.split(',');
      if (c >= 3) dots += `<circle class="jdot" cx="${x}" cy="${y}" r="2.6"/>`;
    }
    for (const q of pins) if (count.get(key(q.x, q.y)) === 1 && !['ground', 'rail'].includes(q.part.type)) dots += `<circle class="opin" cx="${q.x}" cy="${q.y}" r="2.2"/>`;
    $('#l-dots').innerHTML = dots;

    // voltages
    let vs = '';
    if (A.showVolts && A.results && !A.stale && A.conn) {
      for (const n of A.conn.nets) {
        if (n.ground || n.rails.size) continue;
        const v = A.results.V(n.name);
        // label on the longest wire of the net, else first pin
        let best = null, bl = -1;
        for (const w of doc.wires) {
          const nn = A.conn.pointNet.get(key(w.x1, w.y1));
          if (nn !== n) continue;
          const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
          if (l > bl) { bl = l; best = [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2]; }
        }
        if (!best) { if (n.pins.length < 2) continue; best = n.points[0].split(',').map(Number); }
        const t = W.formatVolts(v);
        const wdt = t.length * 4.4 + 6;
        vs += `<g class="vlab" transform="translate(${best[0]} ${best[1] - 7})"><rect x="${-wdt / 2}" y="-6" width="${wdt}" height="10" rx="3"/><text y="1.8" text-anchor="middle">${t}</text></g>`;
      }
    }
    $('#l-volts').innerHTML = vs;
    renderClip();
    renderOverlay();
    $('#grid-rect').style.display = A.hideGrid ? 'none' : '';
    const t = doc.trace;
    $('#l-trace').innerHTML = t && t.src ? `<image href="${t.src}" x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" opacity="${t.opacity}" preserveAspectRatio="none" class="trace-img"/>` : '';
    $('#circuit-name').value = doc.name;
    const ps = $('#power');
    if (ps.value !== doc.power) ps.value = doc.power;
    $('#custom-power').hidden = doc.power !== 'Custom';
    $('#custom-power').value = doc.customPower || '';
  }

  // ---------------- "Where is it clipping?" ----------------
  // After a Run every op-amp, transistor, tube, OTA and diode gets an outline and a small badge:
  // ok (green, tick), near (amber, !), clip (red, cross), by design (blue, ~: clipping diodes,
  // comparators/LFOs, JFETs used as resistors). Shape and symbol differ too, not just colour.
  const CLIP_LOOK = {
    ok: { sym: '✓', label: 'Inside its limits' },
    near: { sym: '!', label: 'Close to its limits' },
    clip: { sym: '✕', label: 'Clipping' },
    design: { sym: '~', label: 'Clipping by design' },
  };
  const clipKind = (c) => (c.role === 'supply' ? 'ok' : c.byDesign && c.status !== 'ok' ? 'design' : c.status);
  const clipOn = () => !!(A.showClip && A.clipRep);
  const clipFor = (id) => (clipOn() && A.clipRep.byId[id]) || null;
  const clipT = (t) => (A.clipRep && t != null ? ((t - A.clipRep.window[0]) * 1000).toFixed(1) + ' ms' : '');
  function renderClip() {
    let s = '';
    if (clipOn()) {
      for (const p of A.doc.parts) {
        const c = A.clipRep.byId[p.id];
        if (!c) continue;
        const k = clipKind(c), b = partBox(p);
        // a 2-unit margin stays inside the gap the name label keeps from the part (labels sit 4 away),
        // and the badge goes on a corner away from the label so neither covers the other
        const x0 = b[0] - 2, y0 = b[1] - 2, x1 = b[2] + 2, y1 = b[3] + 2;
        const side = labelPlace(p, b);
        const bx = side === 'right' ? x0 : x1, by = side === 'top' ? y1 : y0;
        s += `<g class="clipmark ${k}" data-clip="${W.esc(p.id)}"><rect class="cm-box" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="3"/>` +
          `<circle class="cm-badge" cx="${bx}" cy="${by}" r="5"/><text class="cm-sym" x="${bx}" y="${by + 2.3}" text-anchor="middle">${CLIP_LOOK[k].sym}</text></g>`;
      }
    }
    const layer = $('#l-clip');
    layer.innerHTML = s;
    layer.classList.toggle('stale', !!A.clipStale);
    $('#clip-legend').hidden = !clipOn();
    renderClipBar();
  }
  function renderClipBar() {
    const bar = $('#clip-bar'), r = A.clipRep;
    const btn = $('#clip-toggle');
    btn.setAttribute('aria-pressed', A.showClip ? 'true' : 'false');
    btn.disabled = !r;
    const txt = $('#clip-sum');
    if (!r) { bar.dataset.state = ''; txt.textContent = A.hasRun ? '' : 'Run to see where it clips.'; txt.title = ''; txt.disabled = true; setClipOpen(false); announceClip(''); return; }
    txt.disabled = false;
    const f = r.firstFault;
    // "IC2 clips first, at 3.1 ms (…)": the time is into the waveform shown below
    let sum = r.summary;
    if (f && f.firstClipTime != null) {
      const k = `${f.name} clips first`;
      sum = sum.startsWith(k) ? `${k}, at ${clipT(f.firstClipTime)}` + sum.slice(k.length) : `${k}, at ${clipT(f.firstClipTime)}. ${sum}`;
    }
    bar.dataset.state = f ? 'clip' : r.parts.some((c) => c.status === 'near' && !c.byDesign && c.role !== 'supply') ? 'near' : 'ok';
    const near = r.parts.filter((c) => c.status === 'near' && !c.byDesign && c.role !== 'supply');
    if (near.length && !/closest to its limits/.test(sum)) sum += ` Close to ${near.length > 1 ? 'their' : 'its'} limits: ${near.map((c) => c.name).join(', ')}.`;
    const full = sum + (A.clipStale ? (liveOn() ? ' (from before your last change; updating…)' : ' (from before your last change: press Run to update)') : '');
    txt.textContent = full;
    txt.title = full + (bar.classList.contains('open') ? '' : ' (click to read it all)');
    // screen readers hear the summary once per new result, not on every knob step
    if (!A.clipStale) announceClip(full);
  }
  // the summary is one line; clicking it (or Enter) shows the whole text over the graph
  function setClipOpen(open) {
    const bar = $('#clip-bar'), txt = $('#clip-sum');
    bar.classList.toggle('open', open);
    txt.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (txt.title) txt.title = txt.textContent + (open ? '' : ' (click to read it all)');
  }
  let clipSaid = '', clipSayT = 0;
  function announceClip(t) {
    clearTimeout(clipSayT);
    if (!t) { clipSaid = ''; return; }
    if (t === clipSaid) return;
    clipSayT = setTimeout(() => { clipSaid = t; $('#clip-live').textContent = t; }, 600);
  }
  $('#clip-sum').addEventListener('click', () => setClipOpen(!$('#clip-bar').classList.contains('open')));
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#clip-bar')) setClipOpen(false); });
  $('#clip-sum').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#clip-bar').classList.contains('open')) { e.stopPropagation(); setClipOpen(false); } });
  // the time the first part clips, marked on the waveform
  function clipMarker() {
    const r = A.clipRep;
    if (!clipOn() || A.clipStale || !r.firstFault || r.firstFault.firstClipTime == null) return null;
    return { t: r.firstFault.firstClipTime - r.window[0], label: r.firstFault.name + ' clips' };
  }

  function renderOverlay() {
    let s = '';
    const [cx, cy] = A.cursor;
    if (A.mode === 'place' && A.placing) {
      s += partSvg({ ...A.placing, x: cx, y: cy, name: nextName(W.PARTS[A.placing.type].prefix), props: defaultProps(A.placing.type) }, true);
    }
    if (A.mode === 'block' && A.placing) {
      const f = A.placing.frag;
      for (const w of f.wires) s += `<line class="wprev" x1="${w.x1 + cx}" y1="${w.y1 + cy}" x2="${w.x2 + cx}" y2="${w.y2 + cy}"/>`;
      for (const p of f.parts) s += partSvg({ ...p, x: p.x + cx, y: p.y + cy }, true);
    }
    if (A.mode === 'wire') {
      s += `<circle class="wcur" cx="${cx}" cy="${cy}" r="3"/>`;
      if (A.wire) for (const sg of route(A.wire.x, A.wire.y, cx, cy)) s += `<line class="wprev" x1="${sg[0]}" y1="${sg[1]}" x2="${sg[2]}" y2="${sg[3]}"/>`;
    }
    if (A.box) {
      const [x1, y1, x2, y2] = A.box;
      s += `<rect class="selbox" x="${Math.min(x1, x2)}" y="${Math.min(y1, y2)}" width="${Math.abs(x2 - x1)}" height="${Math.abs(y2 - y1)}"/>`;
    }
    $('#l-over').innerHTML = s;
    const hints = {
      select: 'Click a part to select it · drag to move · drag empty space to box-select · start a wire by dragging from a pin end or pressing W',
      place: 'Click to place · R rotates · H flips · Esc cancels',
      block: 'Click to drop the block · Esc cancels',
      trace: 'Drag to move the picture · Esc when it lines up',
      wire: A.wire ? 'Click to add a corner · click a pin or wire to finish · double-click or Esc to stop' : 'Click where the wire starts · Esc to stop',
    };
    $('#hint').textContent = hints[A.mode];
  }

  // horizontal-then-vertical (or the other way, whichever is longer first)
  function route(x1, y1, x2, y2) {
    if (x1 === x2 || y1 === y2) return x1 === x2 && y1 === y2 ? [] : [[x1, y1, x2, y2]];
    if (Math.abs(x2 - x1) >= Math.abs(y2 - y1)) return [[x1, y1, x2, y1], [x2, y1, x2, y2]];
    return [[x1, y1, x1, y2], [x1, y2, x2, y2]];
  }

  // ---------------- palette ----------------
  const PALETTE = [
    ['Wire', [['wire', 'Wire', 'W']]],
    ['Connections', [['input', 'Guitar input'], ['output', 'Output (to amp)'], ['ground', 'Ground'], ['rail', 'Supply rail'], ['tag', 'Net tag']]],
    ['Passive', [['resistor', 'Resistor'], ['capacitor', 'Capacitor'], ['pot', 'Pot'], ['inductor', 'Inductor'], ['xfmr', 'Transformer'], ['crystal', 'Crystal']]],
    ['Semiconductors', [['diode', 'Diode / LED / Zener'], ['npn', 'NPN transistor'], ['pnp', 'PNP transistor'], ['njf', 'JFET (N)'], ['nmos', 'MOSFET (N)'], ['triode', 'Tube (triode)']]],
    ['ICs', [['opamp', 'Op-amp'], ['ota', 'OTA (CA3080)'], ['reg', 'Voltage regulator'], ['fv1', 'FV-1 DSP chip'], ['eeprom', 'EEPROM (24LC32A)']]],
    ['Modulation & delay', [['bbd', 'BBD delay (chorus, flanger)'], ['echo', 'Echo chip (PT2399 type)'], ['opto', 'Optocoupler (LED + LDR)']]],
    ['Switches', [['spdt', 'Switch (SPDT)'], ['spst', 'Switch (on/off)']]],
  ];
  function renderPalette() {
    let s = '';
    for (const [group, items] of PALETTE) {
      s += `<div class="pal-group">${group}</div>`;
      for (const [type, label, k] of items) {
        let icon;
        if (type === 'wire') icon = '<line x1="-24" y1="0" x2="24" y2="0" class="wl"/>';
        else {
          const d = W.PARTS[type];
          icon = `<g class="sym">${d.draw({ props: defaultProps(type) })}</g>`;
        }
        const d = W.PARTS[type];
        const b = d ? d.box : [-30, -10, 30, 10];
        const vb = `${b[0] - 4} ${Math.min(b[1], -14) - 4} ${b[2] - b[0] + 8} ${Math.max(b[3], 14) - Math.min(b[1], -14) + 8}`;
        s += `<button class="pal-item" data-place="${type}" title="${label}${k ? ' (' + k + ')' : ''}"><svg viewBox="${vb}" class="pal-icon">${icon}</svg><span>${label}</span>${k ? `<kbd>${k}</kbd>` : ''}</button>`;
      }
    }
    s += `<div class="pal-group">Circuit blocks</div>`;
    const groups = [...new Set(W.BLOCKS.map((b) => b.group))];
    for (const g of groups) {
      s += `<details class="pal-details"><summary>${W.esc(g)}</summary>`;
      for (const b of W.BLOCKS.filter((x) => x.group === g)) s += `<button class="pal-block" draggable="true" data-block="${b.id}" title="${W.esc(b.about)}">${W.esc(b.name)}</button>`;
      s += '</details>';
    }
    const mine = myBlocks();
    s += `<div class="pal-group">My blocks</div>`;
    if (!mine.length) s += `<p class="pal-empty">Select part of a drawing, then Edit → Save selection as a block.</p>`;
    mine.forEach((b, i) => { s += `<div class="pal-mine"><button class="pal-block" draggable="true" data-myblock="${i}" title="Click, then click the drawing, or drag it in">${W.esc(b.name)}</button><button class="pal-x" data-delblock="${i}" title="Delete this block">×</button></div>`; });
    s += `<div class="pal-mine-tools"><button data-cmd="exportBlocks">Export</button><button data-cmd="importBlocks">Import</button></div>`;
    $('#palette').innerHTML = `<button class="pal-starters" data-cmd="starters">Starter circuits</button>` + s;
    $('#palette').querySelectorAll('.pal-item, .pal-block').forEach((el) => { el.draggable = true; });
  }

  // ---------------- blocks ----------------
  const MYBLOCKS = 'wamplame.myblocks';
  function myBlocks() { try { return JSON.parse(localStorage.getItem(MYBLOCKS) || '[]'); } catch { return []; } }
  function saveMyBlocks(list) {
    try { localStorage.setItem(MYBLOCKS, JSON.stringify(list)); return true; }
    catch { alert("Your blocks couldn't be saved in this browser (storage is blocked or full). Use Export to keep a copy."); return false; }
  }
  // a fragment is {name, parts, wires} with coordinates around (0,0)
  function centered(parts, wires) {
    const b = bounds(parts, wires) || [0, 0, 0, 0];
    const cx = snap((b[0] + b[2]) / 2), cy = snap((b[1] + b[3]) / 2);
    return {
      parts: parts.map((p) => ({ type: p.type, name: p.name, x: p.x - cx, y: p.y - cy, rot: p.rot || 0, flip: !!p.flip, labelFlip: !!p.labelFlip, props: { ...p.props } })),
      wires: wires.map((w) => ({ x1: w.x1 - cx, y1: w.y1 - cy, x2: w.x2 - cx, y2: w.y2 - cy })),
    };
  }
  function builtinFrag(id) {
    const b = W.BLOCKS.find((x) => x.id === id);
    const d = W.makeDoc(b.name, '9V', b.parts, b.wires);
    return { name: b.name, ...centered(d.parts, d.wires) };
  }
  function insertFrag(frag, x, y) {
    checkpoint();
    A.sel.clear();
    for (const p of frag.parts) {
      const d = W.PARTS[p.type];
      if (!d) continue;
      const np = { ...p, id: newId('p'), x: p.x + x, y: p.y + y, props: { ...defaultProps(p.type), ...p.props } };
      np.name = d.noName ? p.name || d.prefix : nextName(d.prefix);
      A.doc.parts.push(np); A.sel.add(np.id);
    }
    for (const w of frag.wires) {
      const nw = { id: newId('w'), x1: w.x1 + x, y1: w.y1 + y, x2: w.x2 + x, y2: w.y2 + y };
      A.doc.wires.push(nw); A.sel.add(nw.id);
    }
    changed();
    status(`Added "${frag.name}". It's selected, so you can drag it into place.`);
  }
  function saveSelectionAsBlock() {
    const ps = selParts();
    if (!ps.length) { alert('Select the parts you want in the block first (drag a box around them).'); return; }
    const pinPts = new Set(ps.flatMap((p) => W.pinsOf(p).map((q) => key(q.x, q.y))));
    const ws = A.doc.wires.filter((w) => A.sel.has(w.id) || (pinPts.has(key(w.x1, w.y1)) && pinPts.has(key(w.x2, w.y2))));
    const frag = centered(ps, ws);
    modal(`<h3>Save as a block</h3><p class="muted small">${ps.length} parts and ${ws.length} wires. The block appears under My blocks on the left, ready for any circuit.</p>
      <label class="field"><span>Name</span><input id="block-name" value="My block ${myBlocks().length + 1}" spellcheck="false"></label>
      <div class="row-btns"><button id="block-save" class="go">Save block</button><button data-cmd="closeModal">Cancel</button></div>`);
    const input = $('#block-name');
    input.focus(); input.select();
    const save = () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      const list = myBlocks();
      list.push({ name, ...frag });
      if (saveMyBlocks(list)) { renderPalette(); status(`Saved "${name}" to My blocks.`); }
      $('#modal').hidden = true;
    };
    $('#block-save').addEventListener('click', save);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  }
  function startBlock(frag) { setMode('block', { frag }); }
  function defaultProps(type) {
    const o = {};
    for (const pr of W.PARTS[type].props) o[pr.k] = pr.def;
    if (type === 'rail') o.rail = Object.keys(W.railsFor(A.doc)).sort((a, b) => W.railsFor(A.doc)[b] - W.railsFor(A.doc)[a])[0];
    return o;
  }
  function nextName(prefix) {
    let max = 0;
    const re = new RegExp('^' + prefix + '(\\d+)$');
    for (const p of A.doc.parts) { const m = p.name.match(re); if (m) max = Math.max(max, +m[1]); }
    return prefix + (max + 1);
  }
  function setMode(m, placing) {
    A.mode = m;
    A.placing = placing || null;
    A.wire = null;
    svg.dataset.mode = m;
    document.querySelectorAll('.pal-item').forEach((b) => b.classList.toggle('on', (m === 'wire' && b.dataset.place === 'wire') || (m === 'place' && placing && b.dataset.place === placing.type)));
    document.querySelectorAll('.pal-block').forEach((b) => b.classList.toggle('on', m === 'block' && placing && placing.src === (b.dataset.block || 'mine' + b.dataset.myblock)));
    renderOverlay();
  }

  // ---------------- editing operations ----------------
  function placePart(type, x, y, rot = 0, flip = false) {
    const snapTo = W.tutorialSnap && W.tutorialSnap(type, x, y);
    if (snapTo) ({ x, y, rot, flip } = snapTo);
    checkpoint();
    const d = W.PARTS[type];
    const p = { id: newId('p'), type, name: nextName(d.prefix), x, y, rot, flip, labelFlip: false, props: defaultProps(type) };
    A.doc.parts.push(p);
    A.sel = new Set([p.id]);
    changed();
    return p;
  }
  function addWires(segs) {
    for (const [x1, y1, x2, y2] of segs) if (x1 !== x2 || y1 !== y2) A.doc.wires.push({ id: newId('w'), x1, y1, x2, y2 });
  }
  function deleteSel() {
    if (!A.sel.size) return;
    checkpoint();
    A.doc.parts = A.doc.parts.filter((p) => !A.sel.has(p.id));
    A.doc.wires = A.doc.wires.filter((w) => !A.sel.has(w.id));
    A.sel.clear();
    changed();
  }
  // Which pins share a net, as a comparable string (used to check an edit didn't rewire anything).
  function netSignature(doc) {
    const c = W.connect(doc), groups = new Map();
    for (const [k, n] of c.pinNet) { if (!groups.has(n)) groups.set(n, []); groups.get(n).push(k); }
    return [...groups.values()].map((g) => g.sort().join(',')).sort().join('|');
  }
  // Rotate/flip parts without rewiring the circuit. If the pins only swap places (a flip, or a
  // half turn) the wires stay put: swapping which end goes where is the point. Otherwise wire
  // ends follow their pins; if that would break or short something (a junction at the pin, a pin
  // landing on another), the wires stay and each moved pin gets a short new wire back to its old spot.
  function transformParts(parts, fn, wiresToo = []) {
    const sig0 = netSignature(A.doc);
    const before = parts.map((p) => W.pinsOf(p).map((q) => [q.x, q.y]));
    for (const w of A.doc.wires) { const n = wiresToo.find((x) => x.id === w.id); if (n) Object.assign(w, n); }
    parts.forEach(fn);
    const after = parts.map((p) => W.pinsOf(p).map((q) => [q.x, q.y]));
    const K = ([x, y]) => x + ',' + y;
    const sameSpots = wiresToo.length === 0 && JSON.stringify(before.flat().map(K).sort()) === JSON.stringify(after.flat().map(K).sort());
    if (sameSpots) return;
    const moves = [];
    before.forEach((pins, j) => pins.forEach((b, i) => { if (K(b) !== K(after[j][i])) moves.push([b, after[j][i]]); }));
    const saved = JSON.stringify(A.doc.wires);
    const moved = new Set();
    for (const w of A.doc.wires) {
      if (A.sel.has(w.id)) continue;
      for (const [[bx, by], [ax, ay]] of moves) {
        if (w.x1 === bx && w.y1 === by && !moved.has(w.id + 'a')) { w.x1 = ax; w.y1 = ay; moved.add(w.id + 'a'); }
        if (w.x2 === bx && w.y2 === by && !moved.has(w.id + 'b')) { w.x2 = ax; w.y2 = ay; moved.add(w.id + 'b'); }
      }
    }
    if (netSignature(A.doc) === sig0) return;
    // put the wires back and bridge each moved pin to where it was
    A.doc.wires = JSON.parse(saved);
    for (const [b, a] of moves) if (pointIsConnected(b[0], b[1])) addWires(route(a[0], a[1], b[0], b[1]));
    if (netSignature(A.doc) !== sig0) status('Careful: that changed which parts are connected. Press Ctrl Z to undo it.');
  }
  function selParts() { return A.doc.parts.filter((p) => A.sel.has(p.id)); }
  function rotateSel() {
    if (A.mode === 'place') { A.placing.rot = ((A.placing.rot || 0) + 1) % 4; renderOverlay(); return; }
    if (A.mode === 'block') return;
    const ps = selParts();
    if (!ps.length) return;
    checkpoint();
    if (ps.length > 1) groupTransform(ps, ([x, y], [cx, cy]) => [cx - (y - cy), cy + (x - cx)], (p) => (p.rot = ((p.rot || 0) + 1) % 4));
    else transformParts(ps, (p) => (p.rot = ((p.rot || 0) + 1) % 4));
    changed();
  }
  // several parts (and the wires selected with them) turn or mirror together, as one piece
  function groupTransform(ps, mapPt, partFn) {
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    const c = [snap((Math.min(...xs) + Math.max(...xs)) / 2), snap((Math.min(...ys) + Math.max(...ys)) / 2)];
    const ws = A.doc.wires.filter((w) => A.sel.has(w.id));
    const newWires = ws.map((w) => { const [x1, y1] = mapPt([w.x1, w.y1], c), [x2, y2] = mapPt([w.x2, w.y2], c); return { ...w, x1, y1, x2, y2 }; });
    transformParts(ps, (p) => { [p.x, p.y] = mapPt([p.x, p.y], c); partFn(p); }, newWires);
  }
  function flipSel(vertical) {
    if (A.mode === 'place') {
      A.placing.flip = !A.placing.flip;
      if (vertical) A.placing.rot = ((A.placing.rot || 0) + 2) % 4;
      renderOverlay(); return;
    }
    const ps = selParts();
    if (!ps.length) return;
    checkpoint();
    const fl = (p) => { p.flip = !p.flip; if (vertical) p.rot = ((p.rot || 0) + 2) % 4; };
    if (ps.length > 1) groupTransform(ps, ([x, y], [cx, cy]) => (vertical ? [x, 2 * cy - y] : [2 * cx - x, y]), fl);
    else transformParts(ps, fl);
    changed();
  }
  function labelSide() {
    const ps = selParts();
    if (!ps.length) return;
    checkpoint();
    ps.forEach((p) => (p.labelFlip = !p.labelFlip));
    changed({ noRun: true });
  }
  function copySel() {
    const ps = selParts();
    const pinPts = new Set(ps.flatMap((p) => W.pinsOf(p).map((q) => key(q.x, q.y))));
    const ws = A.doc.wires.filter((w) => A.sel.has(w.id) || (pinPts.has(key(w.x1, w.y1)) && pinPts.has(key(w.x2, w.y2))));
    if (!ps.length && !ws.length) return false;
    A.clip = JSON.stringify({ parts: ps, wires: ws });
    A.pasteN = 0;
    try { if (navigator.clipboard) navigator.clipboard.writeText(A.clip).catch(() => {}); } catch {}
    return true;
  }
  function paste() {
    if (!A.clip) return;
    const { parts, wires } = JSON.parse(A.clip);
    checkpoint();
    A.pasteN++;
    const off = 20 * A.pasteN;
    A.sel.clear();
    for (const p of parts) {
      const np = { ...p, id: newId('p'), x: p.x + off, y: p.y + off, props: { ...p.props } };
      if (!W.PARTS[p.type].noName) np.name = nextName(W.PARTS[p.type].prefix);
      A.doc.parts.push(np); A.sel.add(np.id);
    }
    for (const w of wires) {
      const nw = { id: newId('w'), x1: w.x1 + off, y1: w.y1 + off, x2: w.x2 + off, y2: w.y2 + off };
      A.doc.wires.push(nw); A.sel.add(nw.id);
    }
    changed();
  }
  // Join collinear wire pieces and drop zero-length ones after edits.
  function tidyWires() {
    A.doc.wires = A.doc.wires.filter((w) => w.x1 !== w.x2 || w.y1 !== w.y2);
  }

  // ---------------- pointer handling ----------------
  let drag = null;
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    if (e.ctrlKey || !e.shiftKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    else { A.view.tx -= e.deltaY; applyView(); }
  }, { passive: false });

  svg.addEventListener('pointerdown', (e) => {
    svg.focus();
    const [wx, wy] = toWorld(e);
    const sx = snap(wx), sy = snap(wy);
    // pan: middle or right button, or space held
    if (e.button === 1 || e.button === 2 || A.spaceDown) {
      if (e.button === 2 && A.mode !== 'select') { if (A.mode === 'wire' && A.wire) A.wire = null; else setMode('select'); renderOverlay(); return; }
      drag = { kind: 'pan', x: e.clientX, y: e.clientY, tx: A.view.tx, ty: A.view.ty, moved: false };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;

    if (A.mode === 'place') {
      const pl = A.placing;
      placePart(pl.type, sx, sy, pl.rot, pl.flip);
      if (!e.shiftKey) setMode('select');
      return;
    }
    if (A.mode === 'block') { const f = A.placing.frag; setMode('select'); insertFrag(f, sx, sy); return; }
    if (A.mode === 'trace' && A.doc.trace) { drag = { kind: 'trace', sx: wx, sy: wy, x: A.doc.trace.x, y: A.doc.trace.y }; svg.setPointerCapture(e.pointerId); return; }
    if (A.mode === 'wire') { wireClick(sx, sy, e.detail >= 2); return; }

    // select mode
    const pin = nearPin(wx, wy, 3.5);
    const tgt = e.target.closest('[data-id]');
    if (pin && !(tgt && A.sel.has(tgt.dataset.id) && tgt.classList.contains('part'))) {
      setMode('wire');
      A.wire = { x: pin.x, y: pin.y };
      drag = { kind: 'wiredrag', x: e.clientX, y: e.clientY };
      svg.setPointerCapture(e.pointerId);
      renderOverlay();
      return;
    }
    if (tgt && tgt.dataset.id) {
      const id = tgt.dataset.id;
      if (e.shiftKey || e.ctrlKey || e.metaKey) { A.sel.has(id) ? A.sel.delete(id) : A.sel.add(id); }
      else if (!A.sel.has(id)) A.sel = new Set([id]);
      render(); renderProps();
      // start moving the selection
      const ps = selParts();
      const ws = A.doc.wires.filter((w) => A.sel.has(w.id));
      const pinPts = ps.flatMap((p) => W.pinsOf(p).map((q) => [q.x, q.y]));
      const ends = [];
      for (const w of A.doc.wires) {
        if (A.sel.has(w.id)) continue;
        for (const [px, py] of pinPts) {
          if (w.x1 === px && w.y1 === py) ends.push([w, 1, px, py]);
          if (w.x2 === px && w.y2 === py) ends.push([w, 2, px, py]);
        }
      }
      // wires being dragged pull the ends of wires attached to them too
      for (const w of ws) for (const o of A.doc.wires) {
        if (A.sel.has(o.id)) continue;
        for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) {
          if (o.x1 === px && o.y1 === py) ends.push([o, 1, px, py]);
          if (o.x2 === px && o.y2 === py) ends.push([o, 2, px, py]);
        }
      }
      drag = {
        kind: 'move', sx: wx, sy: wy, dx: 0, dy: 0, snapshot: JSON.stringify(A.doc),
        parts: ps.map((p) => [p, p.x, p.y]), wires: ws.map((w) => [w, w.x1, w.y1, w.x2, w.y2]), ends,
      };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    // empty space: box select
    if (!e.shiftKey) A.sel.clear();
    drag = { kind: 'box', x: wx, y: wy, add: e.shiftKey };
    A.box = [wx, wy, wx, wy];
    svg.setPointerCapture(e.pointerId);
    render(); renderProps();
  });

  svg.addEventListener('pointermove', (e) => {
    const [wx, wy] = toWorld(e);
    A.cursor = [snap(wx), snap(wy)];
    if (A.mode === 'wire') { const p = nearPin(wx, wy, 5); if (p) A.cursor = [p.x, p.y]; }
    if (drag && drag.kind === 'pan') {
      A.view.tx = drag.tx + e.clientX - drag.x; A.view.ty = drag.ty + e.clientY - drag.y; applyView(); return;
    }
    if (drag && drag.kind === 'move') {
      const dx = snap(wx - drag.sx), dy = snap(wy - drag.sy);
      if (dx !== drag.dx || dy !== drag.dy) {
        drag.dx = dx; drag.dy = dy;
        for (const [p, x, y] of drag.parts) { p.x = x + dx; p.y = y + dy; }
        for (const [w, x1, y1, x2, y2] of drag.wires) { w.x1 = x1 + dx; w.y1 = y1 + dy; w.x2 = x2 + dx; w.y2 = y2 + dy; }
        for (const [w, end, px, py] of drag.ends) { if (end === 1) { w.x1 = px + dx; w.y1 = py + dy; } else { w.x2 = px + dx; w.y2 = py + dy; } }
        drag.moved = true;
        A.stale = true;
        render();
      }
      return;
    }
    if (drag && drag.kind === 'box') { A.box[2] = wx; A.box[3] = wy; renderOverlay(); return; }
    if (drag && drag.kind === 'trace') { A.doc.trace.x = drag.x + wx - drag.sx; A.doc.trace.y = drag.y + wy - drag.sy; render(); return; }
    if (A.mode !== 'select') { renderOverlay(); }
    hoverTip(e, wx, wy);
  });

  svg.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'move') {
      if (d.moved) {
        A.undo.push(d.snapshot); A.redo = [];
        // a wire stretched to follow a moved pin can pull away from a junction in its middle:
        // if the connections changed, keep the old wires and bridge from each pin's old spot instead
        if (netSignature(A.doc) !== netSignature(JSON.parse(d.snapshot))) {
          const sig0 = netSignature(JSON.parse(d.snapshot));
          for (const [w, end, px, py] of d.ends) { if (end === 1) { w.x1 = px; w.y1 = py; } else { w.x2 = px; w.y2 = py; } }
          // bridge every moved pin whose old spot still connects to something (a wire, a junction, or another pin)
          let wired = false;
          for (const [p] of d.parts) for (const q of W.pinsOf(p)) { const ox = q.x - d.dx, oy = q.y - d.dy; if (pointIsConnected(ox, oy)) { wired = true; addWires(route(q.x, q.y, ox, oy)); } }
          if (netSignature(A.doc) !== sig0) {
            // a part that was wired in landed where it touches something else: put it back. (A loose part
            // dropped onto a wire is fine: that's how you connect it.)
            if (wired) { A.doc = JSON.parse(d.snapshot); A.undo.pop(); A.sel = new Set([...A.sel].filter((id) => A.doc.parts.some((p) => p.id === id) || A.doc.wires.some((w) => w.id === id))); status('Moved back: there, a pin would touch another wire and change the circuit. Drag it somewhere clear.'); }
            else status('That connected the part where you dropped it.');
          }
        }
        tidyWires(); changed();
      }
    } else if (d.kind === 'box') {
      const [x1, y1, x2, y2] = A.box;
      const bx = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
      const inside = (x, y) => x >= bx[0] && x <= bx[2] && y >= bx[1] && y <= bx[3];
      if (bx[2] - bx[0] > 2 || bx[3] - bx[1] > 2) {
        for (const p of A.doc.parts) { const b = partBox(p); if (inside(b[0], b[1]) && inside(b[2], b[3])) A.sel.add(p.id); }
        for (const w of A.doc.wires) if (inside(w.x1, w.y1) && inside(w.x2, w.y2)) A.sel.add(w.id);
      }
      A.box = null;
      render(); renderProps();
    } else if (d.kind === 'trace') {
      changed({ noRun: true });
    } else if (d.kind === 'wiredrag') {
      // dragged from a pin: finish where released (if it moved)
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6;
      if (moved) { wireClick(A.cursor[0], A.cursor[1], false, true); }
    }
  });

  function wireClick(x, y, dbl, fromDrag) {
    if (!A.wire) { A.wire = { x, y }; renderOverlay(); return; }
    if (dbl && A.wire.x === x && A.wire.y === y) { A.wire = null; setMode('select'); return; }
    const segs = route(A.wire.x, A.wire.y, x, y);
    if (!segs.length) return;
    const ends = pointIsConnected(x, y);
    checkpoint();
    addWires(segs);
    A.wire = { x, y };
    if (ends || dbl || fromDrag) { A.wire = null; setMode('select'); }
    changed();
  }

  // ---------------- hover tooltip ----------------
  function hoverTip(e, wx, wy) {
    const tip = $('#tip');
    let net = null;
    const pin = nearPin(wx, wy, 4);
    if (pin && A.conn) net = A.conn.pinNet.get(pin.part.id + ':' + pin.pin.n);
    const tw = e.target.closest('.wire');
    if (!net && tw && A.conn) { const w = wireById(tw.dataset.id); if (w) net = A.conn.pointNet.get(key(w.x1, w.y1)); }
    const tp = e.target.closest('.part');
    const hid = tp ? tp.dataset.id : null;
    if (hid !== A.hover) { A.hover = hid; }
    const cr = hid && A.mode === 'select' ? clipFor(hid) : null;
    if (!net && cr) {
      const k = clipKind(cr), p = partById(hid);
      tip.innerHTML = `<b>${W.esc(p ? p.name : hid)}</b> <span class="clip-tag ${k}">${CLIP_LOOK[k].sym} ${CLIP_LOOK[k].label}</span><br>${W.esc(cr.detail)}`;
      const r = svg.getBoundingClientRect();
      tip.style.left = e.clientX - r.left + 14 + 'px';
      tip.style.top = e.clientY - r.top + 14 + 'px';
      tip.hidden = false;
      return;
    }
    if (!net || A.mode !== 'select') { tip.hidden = true; return; }
    let t = '';
    if (pin) t += `<b>${W.esc(pin.part.name)}</b> ${W.esc(pin.pin.label || '')}<br>`;
    if (A.results && !A.stale) t += `<b>${net.ground ? '0 V (ground)' : W.formatVolts(A.results.V(net.name))}</b> `;
    t += `<span class="muted">${W.esc(W.netDesc(net))}</span>`;
    tip.innerHTML = t;
    const r = svg.getBoundingClientRect();
    tip.style.left = e.clientX - r.left + 14 + 'px';
    tip.style.top = e.clientY - r.top + 14 + 'px';
    tip.hidden = false;
  }
  svg.addEventListener('pointerleave', () => { $('#tip').hidden = true; });

  // ---------------- side panels ----------------
  function renderIssues() {
    const box = $('#issues');
    if (W.tutorialBusy && W.tutorialBusy()) { box.innerHTML = '<div class="issue info"><span class="ic">ℹ</span><span>Still building: the checks here will make sense once the circuit is finished.</span></div>'; return; }
    const order = { error: 0, warn: 1, info: 2 };
    const list = A.issues.slice().sort((a, b) => order[a.level] - order[b.level]);
    const head = A.stale && A.hasRun ? '<div class="stale">Changed since the last run.</div>' : '';
    if (!list.length) {
      box.innerHTML = head + (A.results && !A.stale ? '<div class="ok">✓ No problems found.</div>' : '');
      return;
    }
    box.innerHTML = head + list.map((i, n) =>
      `<div class="issue ${i.level}" data-n="${n}"><span class="ic">${i.level === 'error' ? '⛔' : i.level === 'warn' ? '⚠' : 'ℹ'}</span><span>${W.esc(i.text)}</span></div>`).join('');
    box.querySelectorAll('.issue').forEach((el) => {
      const i = list[+el.dataset.n];
      el.addEventListener('mouseenter', () => { i.parts && i.parts.forEach((id) => document.querySelector(`.part[data-id="${id}"]`)?.classList.add('hl')); (i.wires || []).forEach((id) => document.querySelector(`.wire[data-id="${id}"]`)?.classList.add('hl')); });
      el.addEventListener('mouseleave', () => document.querySelectorAll('.hl').forEach((n) => n.classList.remove('hl')));
      el.addEventListener('click', () => {
        const ids = [...(i.parts || []), ...(i.wires || [])];
        if (!ids.length) return;
        A.sel = new Set(ids);
        const b = bounds(A.doc.parts.filter((p) => A.sel.has(p.id)), A.doc.wires.filter((w) => A.sel.has(w.id)));
        if (b) {
          const r = svg.getBoundingClientRect();
          const cx = ((b[0] + b[2]) / 2) * A.view.s + A.view.tx, cy = ((b[1] + b[3]) / 2) * A.view.s + A.view.ty;
          if (cx < 0 || cy < 0 || cx > r.width || cy > r.height) { A.view.tx += r.width / 2 - cx; A.view.ty += r.height / 2 - cy; applyView(); }
        }
        render(); renderProps();
      });
    });
  }

  function renderProps() {
    const box = $('#props');
    const ps = selParts();
    const ws = A.doc.wires.filter((w) => A.sel.has(w.id));
    const R = A.results && !A.stale ? A.results : null;
    // "What does this knob do?" follows the knob you select or move
    if (ps.length === 1 && W.PARTS[ps[0].type].knob) A.lastKnob = ps[0].id;
    if (A.ovSel === 'last') { const k = overlayKnob(); if (k && (!A.ov || A.ov.id !== k.id)) { drawPlots(); updateOverlay(); } }
    if (ps.length === 1 && ws.length === 0) {
      const p = ps[0], d = W.PARTS[p.type];
      let s = `<h3>${d.noName ? d.label : W.esc(p.name)} <span class="muted">${d.noName ? '' : d.label}</span></h3>`;
      if (!d.noName) s += field('Name', `<input data-name value="${W.esc(p.name)}" spellcheck="false">`);
      for (const pr of d.props) {
        const v = p.props[pr.k];
        let input;
        if (pr.type === 'select') input = `<select data-prop="${pr.k}">${pr.options.map((o) => `<option${o === v ? ' selected' : ''}>${W.esc(o)}</option>`).join('')}</select>`;
        else if (pr.type === 'rail') {
          const rails = W.railsFor(A.doc);
          const opts = Object.keys(rails); if (!opts.includes(v)) opts.push(v);
          input = `<select data-prop="${pr.k}">${opts.map((o) => `<option value="${W.esc(o)}"${o === v ? ' selected' : ''}>${W.esc(o)} V${o in rails ? '' : ' (not in this supply)'}</option>`).join('')}</select>`;
        } else if (pr.type === 'knob') input = `<div class="knob"><input type="range" min="0" max="100" step="1" data-prop="${pr.k}" data-knob value="${Math.round(v * 100)}"><span>${Math.round(v * 100)}%</span></div>`;
        else {
          let hint = '';
          if (pr.type === 'value') {
            const n = W.parseValue(v);
            hint = isFinite(n) && n > 0 ? `<span class="muted small">= ${W.formatValue(n, pr.unit)}</span>` : `<span class="bad small">not a value</span>`;
          }
          input = `<input data-prop="${pr.k}" value="${W.esc(v)}" spellcheck="false">${hint}`;
        }
        s += field(pr.label, input);
      }
      s += `<div class="row-btns"><button data-cmd="rotate">Rotate <kbd>R</kbd></button><button data-cmd="flipH">Flip <kbd>H</kbd></button><button data-cmd="delete" class="danger">Delete</button></div>`;
      const cr = A.clipRep && A.clipRep.byId[p.id];
      if (cr) {
        const k = clipKind(cr);
        s += `<h4>On the test note</h4><p class="clip-detail"><span class="clip-tag ${k}">${CLIP_LOOK[k].sym} ${CLIP_LOOK[k].label}</span>${A.clipStale ? ' <span class="muted small">(before your last change)</span>' : ''}<br>${W.esc(cr.detail)}${k === 'clip' && cr.firstClipTime != null ? ` <span class="muted">First at ${clipT(cr.firstClipTime)}.</span>` : ''}</p>`;
      }
      if (R && R.partInfo[p.id]) {
        const info = R.partInfo[p.id];
        s += '<h4>Measured</h4><table class="meas">';
        for (const pin of d.pins) if (d.pins.length > 1 || !d.noName) s += `<tr><td>${W.esc(pin.label || (d.pins.length > 1 ? 'pin ' + pin.n : 'voltage'))}</td><td>${W.formatVolts(info.pins[pin.n])}</td></tr>`;
        for (const n of info.notes) { const [a, ...b] = n.split(/ (?=[-\d])/); s += `<tr><td>${W.esc(a)}</td><td>${W.esc(b.join(' '))}</td></tr>`; }
        s += '</table>';
      }
      box.innerHTML = s;
      bindProps(p);
      return;
    }
    if (ps.length + ws.length === 1 && ws.length === 1) {
      const w = ws[0];
      const net = A.conn && A.conn.pointNet.get(key(w.x1, w.y1));
      box.innerHTML = `<h3>Wire</h3>${net ? `<p>${W.esc(W.netDesc(net))}</p>` : ''}${R && net ? `<p class="big">${net.ground ? '0 V (ground)' : W.formatVolts(R.V(net.name))}</p>` : ''}<div class="row-btns"><button data-cmd="delete" class="danger">Delete</button></div>`;
      return;
    }
    if (ps.length + ws.length > 1) {
      box.innerHTML = `<h3>${ps.length + ws.length} items selected</h3><div class="row-btns"><button data-cmd="rotate">Rotate</button><button data-cmd="copy">Copy</button><button data-cmd="saveBlock">Save as block</button><button data-cmd="delete" class="danger">Delete</button></div>`;
      return;
    }
    // nothing selected: circuit summary + knobs
    let s = `<h3>Circuit</h3><p class="muted small">${A.doc.parts.length} parts · ${A.doc.wires.length} wires · ${W.esc(A.doc.power === 'Custom' ? A.doc.customPower + ' V' : A.doc.power)} supply</p>`;
    if (R && R.draws.length) s += `<p>Draws ${R.draws.map((d) => `${W.formatAmps(Math.max(0, d.amps))} from ${d.rail} V`).join(', ')}.</p>`;
    const knobs = A.doc.parts.filter((p) => W.PARTS[p.type].knob);
    if (knobs.length) {
      s += '<h4>Knobs &amp; switches</h4>';
      for (const p of knobs) {
        const label = W.esc(p.props.knobName || p.name);
        if (p.type === 'pot') s += field(label, `<div class="knob"><input type="range" min="0" max="100" aria-label="${label} knob" data-kid="${p.id}" value="${Math.round(p.props.pos * 100)}"><span>${Math.round(p.props.pos * 100)}%</span></div>`);
        else s += field(label, `<select data-kid="${p.id}">${['A', 'B'].map((o) => `<option${o === p.props.pos ? ' selected' : ''}>${o}</option>`).join('')}</select>`);
      }
    }
    s += `<h4>Getting started</h4><ul class="tips small">
      <li>Pick a part on the left, then click the grid to place it.</li>
      <li>Drag from the end of a pin to draw a wire, or press <kbd>W</kbd>.</li>
      <li>Every circuit needs a <b>Ground</b>. Add a <b>Guitar input</b> and an <b>Output</b>.</li>
      <li>Press <b>Run</b>. Voltages appear on the wires and problems are listed above.</li>
      <li>Values: <code>4k7</code> = 4.7 kΩ, <code>100n</code> = 100 nF, <code>2M2</code> = 2.2 MΩ.</li></ul>`;
    box.innerHTML = s;
    box.querySelectorAll('[data-kid]').forEach((el) => {
      const p = partById(el.dataset.kid);
      let first = true;
      el.addEventListener('input', () => {
        if (first) { checkpoint(); first = false; }
        if (p.type === 'pot') { p.props.pos = el.value / 100; el.nextElementSibling.textContent = el.value + '%'; }
        else p.props.pos = el.value;
        knobChanged(p.id);
      });
    });
  }
  // knob drags re-run quickly without rebuilding the panel (so the slider keeps focus)
  // the response graph follows at once from a quick .ac; the full run waits until the knob rests
  function knobChanged(id) {
    A.stale = true;
    if (A.clipRep) A.clipStale = true; // the marks stay (faded) until the next run lands
    if (id) A.lastKnob = id;
    if (W.audioCircuitChanged) W.audioCircuitChanged();
    render();
    try { localStorage.setItem(STORE, JSON.stringify(A.doc)); } catch {}
    rerunSoon(300, true);
    drawPlots(); // shows the waveform as out of date ("updating…" with Live on)
  }
  const field = (label, input) => `<label class="field"><span>${W.esc(label)}</span>${input}</label>`;
  function bindProps(p) {
    const box = $('#props');
    const nameIn = box.querySelector('[data-name]');
    if (nameIn) nameIn.addEventListener('change', () => {
      const v = nameIn.value.trim();
      if (!v || v === p.name) return;
      checkpoint(); p.name = v; changed();
    });
    box.querySelectorAll('[data-prop]').forEach((el) => {
      const k = el.dataset.prop;
      if (el.dataset.knob !== undefined) {
        let first = true;
        el.addEventListener('input', () => {
          if (first) { checkpoint(); first = false; }
          p.props[k] = el.value / 100;
          el.nextElementSibling.textContent = el.value + '%';
          knobChanged(p.id);
        });
        el.addEventListener('change', () => renderProps());
        return;
      }
      el.addEventListener('change', () => {
        if (p.props[k] === el.value) return;
        checkpoint(); p.props[k] = el.value; changed();
      });
    });
  }

  function status(t) { $('#status-msg').textContent = t; }

  // ---------------- graphs ----------------
  A.snapsF = []; A.snapsW = []; A.freqHover = null;
  const freqOpts = () => {
    const o = { scale: $('#freq-scale').value, center0: $('#freq-center').checked, msg: A.plotMsg };
    const k = overlayKnob();
    if (A.ov && A.freq && k && A.ov.id === k.id) {
      o.overlay = { name: A.ov.name, curves: A.ov.curves, now: k.type === 'pot' ? Math.round(k.props.pos * 100) + '%' : k.props.pos };
    }
    return o;
  };
  const waveOpts = () => ({ showInput: $('#wave-input').checked, msg: A.plotMsg, marker: clipMarker() });
  // other views drawing the same results (the pedal view's tone graph) hook in here
  A.plotHooks = new Set();
  function drawPlots() {
    for (const f of A.plotHooks) try { f(); } catch (e) { console.error(e); }
    if ($('#plots').hidden) return;
    W.drawFreq($('#freq'), A.freq, A.snapsF, freqOpts(), A.freqHover);
    W.drawWave($('#wave'), A.wave, A.snapsW, waveOpts());
    // while a knob moves the response is already new; the waveform catches up when the full run is
    // done (Live on) or the next Run (Live off). Anything older than the drawing is faded.
    const waveOld = A.stale && !!A.wave, waiting = waveOld && liveOn();
    $('#wave').classList.toggle('stale', waveOld);
    $('#freq').classList.toggle('stale', !!A.freq && A.freqGen !== docGen);
    const fr = $('#freq-read'), wr = $('#wave-read');
    if (A.freq) {
      let mi = 0; A.freq.db.forEach((d, i) => { if (d > A.freq.db[mi]) mi = i; });
      const at = (hz) => { let i = A.freq.f.findIndex((f) => f >= hz); return A.freq.db[i < 0 ? A.freq.db.length - 1 : i]; };
      fr.textContent = `peak ${A.freq.db[mi] >= 0 ? '+' : ''}${A.freq.db[mi].toFixed(1)} dB at ${W.formatValue(A.freq.f[mi], 'Hz')} · 1 kHz ${at(1000).toFixed(1)} dB`;
    } else fr.textContent = '';
    if (A.wave) {
      const pp = (a) => Math.max(...a) - Math.min(...a);
      const o = pp(A.wave.out), i = pp(A.wave.inp);
      wr.textContent = waiting ? 'updating…' : waveOld ? 'from before your last change: press Run' : `${W.formatValue(A.wave.f0, 'Hz')} note · out ${W.formatVolts(o)} p-p · ${(20 * Math.log10(o / Math.max(i, 1e-9))).toFixed(1)} dB vs input`;
    } else wr.textContent = '';
  }
  W.drawPlots = drawPlots;
  function snapLabel(list) { return `Snapshot ${list.length + 1}`; }
  function enlarge(which) {
    modal(`<h3>${which === 'freq' ? 'Frequency response' : 'Waveform'}</h3><canvas class="big-plot" id="big-plot"></canvas>`);
    $('#modal .modal-box').classList.add('wide');
    const c = $('#big-plot');
    const draw = (hx) => which === 'freq' ? W.drawFreq(c, A.freq, A.snapsF, freqOpts(), hx) : W.drawWave(c, A.wave, A.snapsW, waveOpts());
    requestAnimationFrame(() => draw(null));
    if (which === 'freq') c.addEventListener('mousemove', (e) => draw(e.offsetX));
  }
  $('#freq').addEventListener('click', () => A.freq && enlarge('freq'));
  $('#wave').addEventListener('click', () => A.wave && enlarge('wave'));
  $('#freq').addEventListener('mousemove', (e) => { A.freqHover = e.offsetX; W.drawFreq($('#freq'), A.freq, A.snapsF, freqOpts(), A.freqHover); });
  $('#freq').addEventListener('mouseleave', () => { A.freqHover = null; drawPlots(); });
  ['#freq-scale', '#freq-center', '#wave-input'].forEach((s) => $(s).addEventListener('change', drawPlots));
  $('#freq-knob').addEventListener('change', (e) => {
    A.ovSel = e.target.value; knobListSig = '';
    fillKnobMenu();
    A.ov = null; drawPlots();
    if (A.ovSel && !A.freq && !liveOn()) status('Press Run to see what the knob does.');
    else updateOverlay();
  });
  new ResizeObserver(() => drawPlots()).observe($('#plots'));

  // ---------------- calculators ----------------
  A.calcVals = {}; A.calcId = 'divider';
  function openCalcs() {
    modal(`<h3>Circuit calculators</h3><div class="calc-wrap"><div class="calc-list">${W.CALCS.map((c) => `<button data-calc="${c.id}">${W.esc(c.name)}</button>`).join('')}</div><div class="calc-body" id="calc-body"></div></div>`);
    $('#modal .modal-box').classList.add('wide');
    $('.calc-list').addEventListener('click', (e) => { const b = e.target.closest('[data-calc]'); if (b) { A.calcId = b.dataset.calc; showCalc(); } });
    showCalc();
  }
  function showCalc() {
    const c = W.CALCS.find((x) => x.id === A.calcId);
    document.querySelectorAll('[data-calc]').forEach((b) => b.classList.toggle('on', b.dataset.calc === c.id));
    const raw = (A.calcVals[c.id] = A.calcVals[c.id] || Object.fromEntries(c.inputs.map(([k, , d]) => [k, d])));
    $('#calc-body').innerHTML = `<h3>${W.esc(c.name)}</h3><p class="muted small">${W.esc(c.blurb)}</p>` +
      c.inputs.map(([k, label, , unit]) => field(label + (unit && unit !== '×' ? ` (${unit})` : ''), `<input data-ck="${k}" value="${W.esc(raw[k])}" spellcheck="false">`)).join('') +
      '<table class="meas calc-res" id="calc-res"></table>';
    const compute = () => {
      const v = W.calcValues(c, raw);
      let rows;
      try { rows = c.run(v); } catch { rows = []; }
      const target = selParts().find((p) => ['resistor', 'capacitor', 'pot', 'inductor'].includes(p.type));
      $('#calc-res').innerHTML = rows.map((r, i) => {
        const can = target && r.kind && isFinite(r.v) && r.v > 0 && ((r.kind === 'resistor' && ['resistor', 'pot'].includes(target.type)) || (r.kind === 'capacitor' && target.type === 'capacitor'));
        return `<tr><td>${W.esc(r.label)}${r.note ? `<br><span class="muted small">${W.esc(r.note)}</span>` : ''}</td><td>${W.esc(W.calcFormat(r))}${can ? `<button class="apply" data-apply="${i}">Use for ${W.esc(target.name)}</button>` : ''}</td></tr>`;
      }).join('');
      $('#calc-res').querySelectorAll('[data-apply]').forEach((b) => b.addEventListener('click', () => {
        const r = rows[+b.dataset.apply];
        checkpoint();
        target.props.value = W.formatValue(r.v).replace('µ', 'u');
        changed();
        status(`${target.name} set to ${target.props.value}`);
        compute();
      }));
    };
    $('#calc-body').querySelectorAll('[data-ck]').forEach((el) => el.addEventListener('input', () => { raw[el.dataset.ck] = el.value; compute(); }));
    compute();
  }

  // ---------------- files ----------------
  function loadDoc(doc, opts = {}) {
    A.doc = Object.assign(blankDoc(), doc);
    if (!A.doc.nextId) A.doc.nextId = A.doc.parts.length + A.doc.wires.length + 1;
    A.sel.clear(); A.results = null; A.stale = true; A.clipRep = null;
    if (!opts.keepUndo) { A.undo = []; A.redo = []; }
    changed({ noRun: true });
    fit();
    // simulate straight away (with Live ticked); at start-up this waits until the simulator has loaded
    if ($('#live').checked) { if (A.engineReady) run(); else A.runWhenReady = true; }
  }
  function saveFile() {
    const blob = new Blob([JSON.stringify(A.doc, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (A.doc.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() + '.wamp.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    status('Saved ' + a.download);
  }
  $('#file-in').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const doc = JSON.parse(await f.text());
      if (!Array.isArray(doc.parts) || !Array.isArray(doc.wires)) throw new Error('not a circuit file');
      for (const p of doc.parts) if (!W.PARTS[p.type]) throw new Error('unknown part type ' + p.type);
      checkpoint();
      loadDoc(doc, { keepUndo: true });
      status('Opened ' + f.name);
    } catch (err) { alert("That file couldn't be opened: " + err.message); }
    e.target.value = '';
  });

  function showLayout(kind) {
    const real = A.doc.parts.filter((p) => !['tag', 'ground', 'rail'].includes(p.type));
    if (!real.length) { alert('There is nothing to lay out yet.'); return; }
    const errs = W.build(A.doc).issues.filter((i) => i.level === 'error');
    if (errs.length) { alert('Fix the problems in the list first: ' + errs[0].text); return; }
    const L = kind === 'stripboard' ? W.layoutStripboard(A.doc) : W.layoutBreadboard(A.doc);
    const problems = W.verifyLayout(A.doc, L);
    const svgB = kind === 'stripboard' ? W.drawStripboard(L) : W.drawBreadboard(L);
    const check = problems.length
      ? `<p class="bad">The automatic layout doesn't match the schematic (${W.esc(problems[0])}). Please don't build from it.</p>`
      : `<p class="ok-t">✓ Checked: every connection on this board matches the schematic, with no shorts.</p>`;
    const title = kind === 'stripboard' ? 'Stripboard layout' : 'Breadboard layout';
    const sheet = W.buildSheet(A.doc, L);
    modal(`<h3>${title}: ${W.esc(A.doc.name)}</h3>${check}
      <div class="board-wrap">${svgB}</div>
      <p class="note">${kind === 'stripboard' ? 'Copper strips run left to right (component side shown). ✕ = cut the strip at that hole. Blue = wire links. Round pads = wires to off-board parts.' : 'Blue = jumper wires. Round pads = wires to off-board parts. Net names are shown above or below each column they use.'} The layout favours being easy to follow over being compact.</p>
      ${sheet}
      <div class="row-btns" style="margin-top:12px"><button id="layout-print" class="go">Print the build sheet</button></div>`);
    $('#modal .modal-box').classList.add('wide');
    $('#layout-print').addEventListener('click', () => {
      const el = document.getElementById('print');
      el.innerHTML = `<div class="pr-head"><h1>${W.esc(A.doc.name)}: ${title.toLowerCase()}</h1><div>${new Date().toLocaleDateString()} · Wamplame</div></div><div class="pr-board">${svgB}</div>${sheet}`;
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      setTimeout(() => window.print(), 50);
    });
  }
  A.modal = (html) => modal(html);
  A.status = (t) => status(t);
  A.partSvg = (p, ghost) => partSvg(p, ghost);
  A.redraw = () => { render(); renderProps(); };
  A.fitTo = (parts, wires) => {
    const b = bounds(parts, wires), r = svg.getBoundingClientRect();
    if (!b) return;
    const card = document.querySelector('#tut'), cw = card ? Math.min(400, card.offsetWidth + 20) : 0;
    const w = r.width - cw, pad = 50, sc = Math.min(4, Math.max(0.4, Math.min((w - pad * 2) / Math.max(60, b[2] - b[0]), (r.height - pad * 2) / Math.max(60, b[3] - b[1]))));
    A.view = { s: sc, tx: cw + w / 2 - ((b[0] + b[2]) / 2) * sc, ty: r.height / 2 - ((b[1] + b[3]) / 2) * sc };
    applyView();
  };
  // used by the pedal view: set a pot position (0..1) or a switch position
  A.setKnob = (id, val) => { const p = partById(id); if (!p) return; p.props.pos = val; knobChanged(id); if (!A.sel.size) renderProps(); };
  A.runNow = () => run();
  // the pedal view's tone graph: the response (with the knob overlay) as on the workbench
  A.freqView = () => {
    const k = overlayKnob(), o = { scale: 'auto' };
    if (A.ov && A.freq && k && A.ov.id === k.id) o.overlay = { name: A.ov.name, curves: A.ov.curves, now: k.type === 'pot' ? Math.round(k.props.pos * 100) + '%' : k.props.pos };
    return { freq: A.freq, opts: o };
  };
  // redraw the response for the current knobs now, even with Live off (quick .ac, then the knob overlay)
  A.freqNow = () => { if (!liveOn()) { docGen++; quickFreq(); } else updateOverlay(); };
  A.setOverlayPedal = (on) => { A.ovPedal = !!on; updateOverlay(); drawPlots(); };
  // tutorials: show a partly built circuit with the newest parts selected
  A.tutorialShow = (doc, addedIds) => {
    A.doc = Object.assign(blankDoc(), JSON.parse(JSON.stringify(doc)));
    A.doc.nextId = 1 + Math.max(0, ...A.doc.parts.map((p) => +String(p.id).slice(1) || 0), ...A.doc.wires.map((w) => +String(w.id).slice(1) || 0));
    A.sel = new Set(addedIds); A.results = null; A.stale = true; A.clipRep = null; A.undo = []; A.redo = [];
    changed({ noRun: true });
    fit();
    if (A.hasRun && $('#live').checked) run();
  };
  // leaving a lesson: bring back the circuit that was there before (or keep the lesson's result, with Ctrl Z to get it back)
  A.tutorialRestore = (savedJson, keepCurrent) => {
    if (!savedJson) return;
    if (keepCurrent) { A.undo = [savedJson]; A.redo = []; changed({ noRun: true }); return; }
    loadDoc(JSON.parse(savedJson));
  };
  A.docJson = () => JSON.stringify(A.doc);
  A.loadExternal = (doc) => { checkpoint(); loadDoc(JSON.parse(JSON.stringify(doc)), { keepUndo: true }); run(); };

  // ---------------- tracing over a picture ----------------
  function openTrace() {
    const t = A.doc.trace;
    modal(`<h3>Trace over a schematic picture</h3>
      <p class="muted small">Put a photo, screenshot or scan of a schematic behind the drawing, then draw over it. It stays with this circuit (and in saved files) until you remove it.</p>
      <div class="row-btns"><button id="tr-load" class="go">${t ? 'Choose a different picture' : 'Choose a picture'}</button>${t ? '<button id="tr-move">Move it (drag on the drawing)</button><button id="tr-del" class="danger">Remove picture</button>' : ''}</div>
      ${t ? `<label class="field" style="margin-top:12px"><span>Fade</span><div class="knob"><input type="range" id="tr-op" min="5" max="100" value="${Math.round(t.opacity * 100)}"></div></label>
      <label class="field"><span>Size</span><div class="knob"><input type="range" id="tr-sc" min="10" max="400" value="${Math.round(t.scale * 100)}"><span id="tr-scv">${Math.round(t.scale * 100)}%</span></div></label>
      <p class="muted small">Tip: set the size so the picture's resistors are about as long as Wamplame's (6 grid squares).</p>` : ''}`);
    $('#tr-load').addEventListener('click', () => $('#trace-in').click());
    if (!t) return;
    let first = true;
    const cp = () => { if (first) { checkpoint(); first = false; } };
    $('#tr-op').addEventListener('input', (e) => { cp(); t.opacity = e.target.value / 100; render(); });
    $('#tr-sc').addEventListener('input', (e) => {
      cp();
      const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
      t.scale = e.target.value / 100; t.w = t.nw * t.scale; t.h = t.nh * t.scale; t.x = cx - t.w / 2; t.y = cy - t.h / 2;
      $('#tr-scv').textContent = e.target.value + '%'; render();
    });
    $('#tr-op').addEventListener('change', () => changed({ noRun: true }));
    $('#tr-sc').addEventListener('change', () => changed({ noRun: true }));
    $('#tr-move').addEventListener('click', () => { $('#modal').hidden = true; setMode('trace'); });
    $('#tr-del').addEventListener('click', () => { checkpoint(); delete A.doc.trace; $('#modal').hidden = true; changed({ noRun: true }); });
  }
  $('#trace-in').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('not an image the browser can open')); i.src = url; });
      // shrink big photos so the circuit file stays small
      const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const src = c.toDataURL('image/jpeg', 0.85);
      // place it in the middle of the current view, about as wide as the view
      const r = svg.getBoundingClientRect();
      const vw = r.width / A.view.s, vx = -A.view.tx / A.view.s, vy = -A.view.ty / A.view.s;
      const scale = (vw * 0.8) / c.width;
      checkpoint();
      A.doc.trace = { src, nw: c.width, nh: c.height, scale, w: c.width * scale, h: c.height * scale, x: vx + vw * 0.1, y: vy + 20 / A.view.s, opacity: 0.35 };
      changed({ noRun: true });
      openTrace();
    } catch (err) { alert("That picture couldn't be loaded: " + err.message); }
    e.target.value = '';
  });

  function fileBase() { return (A.doc.name || 'circuit').replace(/[^\w\- ]+/g, '').trim() || 'circuit'; }
  function download(text, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function modal(html) {
    $('#modal .modal-box').classList.remove('wide'); $('#modal-body').innerHTML = html; $('#modal').hidden = false;
    // move focus into the dialog so Tab and screen readers start there (no ring for mouse users: the box itself takes focus)
    const box = $('#modal .modal-box'); box.tabIndex = -1; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    requestAnimationFrame(() => box.focus({ preventScroll: true }));
  }

  // ---------------- commands ----------------
  const CMD = {
    new: () => { if (A.doc.parts.length && !confirm('Start a new circuit? The current one is only kept if you saved it to a file.')) return; checkpoint(); loadDoc(blankDoc(), { keepUndo: true }); },
    open: () => $('#file-in').click(),
    save: saveFile,
    netlist: () => {
      const b = W.build(A.doc);
      modal(`<h3>Netlist</h3><p class="muted small">This is what gets sent to the simulator (ngspice).</p><pre class="netlist">${W.esc(b.netlist || 'Fix the errors first.')}</pre>`);
    },
    undo, redo,
    cut: () => { if (copySel()) deleteSel(); },
    copy: () => copySel(),
    paste,
    delete: deleteSel,
    selectAll: () => { A.sel = new Set([...A.doc.parts.map((p) => p.id), ...A.doc.wires.map((w) => w.id)]); render(); renderProps(); },
    rotate: rotateSel,
    flipH: () => flipSel(false),
    flipV: () => flipSel(true),
    labelSide,
    fit,
    zoomIn: () => { const r = svg.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2); },
    zoomOut: () => { const r = svg.getBoundingClientRect(); zoomAt(0.8, r.width / 2, r.height / 2); },
    toggleVolts: () => { A.showVolts = !A.showVolts; render(); },
    toggleClip: () => {
      A.showClip = !A.showClip;
      try { localStorage.setItem('wamplame.showClip', A.showClip ? '1' : '0'); } catch {}
      render(); drawPlots();
      if (A.showClip && !A.clipRep) status(A.hasRun ? 'Add a Guitar input and an Output, then Run, to see where it clips.' : 'Press Run to see where it clips.');
    },
    toggleGrid: () => { A.hideGrid = !A.hideGrid; render(); },
    theme: () => {
      const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
      document.documentElement.dataset.theme = cur === 'light' ? 'dark' : 'light';
      try { localStorage.setItem('wamplame.theme', document.documentElement.dataset.theme); } catch {}
      drawPlots();
    },
    help: () => modal(`<h3>Keyboard shortcuts</h3><table class="meas keys">
      <tr><td>W</td><td>Draw wires</td></tr><tr><td>R</td><td>Rotate</td></tr><tr><td>H / V</td><td>Flip left-right / top-bottom</td></tr>
      <tr><td>F</td><td>Move a part's writing to the other side</td></tr><tr><td>Delete</td><td>Delete selection</td></tr>
      <tr><td>Ctrl Z / Ctrl Shift Z</td><td>Undo / redo</td></tr><tr><td>Ctrl C / X / V</td><td>Copy / cut / paste</td></tr>
      <tr><td>Ctrl A</td><td>Select everything</td></tr><tr><td>C</td><td>Circuit calculators</td></tr><tr><td>Ctrl Enter</td><td>Run</td></tr><tr><td>Space</td><td>Zoom to fit</td></tr>
      <tr><td>Mouse wheel</td><td>Zoom</td></tr><tr><td>Right or middle drag, or hold Space and drag</td><td>Pan</td></tr>
      <tr><td>Shift + click</td><td>Add to selection; keep placing the same part</td></tr><tr><td>Esc</td><td>Stop placing / drawing</td></tr></table>`),
    closeModal: () => ($('#modal').hidden = true),
    run,
    calcs: openCalcs,
    snapFreq: () => { if (A.freq) { A.snapsF.push({ ...A.freq, label: snapLabel(A.snapsF) }); drawPlots(); } },
    clearFreq: () => { A.snapsF = []; drawPlots(); },
    snapWave: () => { if (A.wave) { A.snapsW.push({ ...A.wave, label: snapLabel(A.snapsW) }); drawPlots(); } },
    clearWave: () => { A.snapsW = []; drawPlots(); },
    togglePlots: () => { $('#plots').hidden = !$('#plots').hidden; drawPlots(); },
    saveBlock: saveSelectionAsBlock,
    printSchematic: () => {
      if (!A.doc.parts.length) { alert('There is nothing to print yet.'); return; }
      const keep = { sel: A.sel, issues: A.issues, hover: A.hover, volts: A.showVolts };
      A.sel = new Set(); A.issues = []; A.hover = null; A.showVolts = false;
      render();
      const layers = $('#l-wires').outerHTML + $('#l-parts').outerHTML + $('#l-dots').outerHTML;
      Object.assign(A, { sel: keep.sel, issues: keep.issues, hover: keep.hover, showVolts: keep.volts });
      render();
      W.printSchematic(A.doc, layers, bounds(A.doc.parts, A.doc.wires));
      status('In the print window choose "Save as PDF" as the printer to get a PDF.');
    },
    bom: () => {
      const rows = W.bom(A.doc);
      if (!rows.length) { alert('There are no parts yet.'); return; }
      const total = rows.reduce((a, r) => a + r.qty, 0);
      modal(`<h3>Parts list</h3><p class="note">${total} items. Links search each shop for the part. Transistor lead order and regulator pinouts vary by maker, so check the datasheet of what you buy.</p>
        <table class="bom-table"><tr><th>Qty</th><th>Part</th><th>Where</th><th>Buy</th></tr>${rows.map((r) => `<tr><td class="q">${r.qty}</td><td>${W.esc(r.desc)}</td><td>${W.esc(r.refs.join(', '))}</td><td>${W.SUPPLIERS.map(([n, f]) => `<a href="${W.esc(f(r.term))}" target="_blank" rel="noopener">${n}</a>`).join('')}</td></tr>`).join('')}</table>
        <div class="row-btns" style="margin-top:12px"><button id="bom-csv" class="go">Download CSV (for a spreadsheet)</button><button data-cmd="printSchematic">Print schematic + parts list</button></div>`);
      $('#modal .modal-box').classList.add('wide');
      $('#bom-csv').addEventListener('click', () => download(W.bomCsv(A.doc), fileBase() + ' - parts.csv', 'text/csv'));
    },
    exportKicad: () => {
      if (!A.doc.parts.length) { alert('There is nothing to export yet.'); return; }
      download(W.kicadNetlist(A.doc), fileBase() + '.net', 'text/plain');
      modal(`<h3>KiCad netlist saved</h3><p>In KiCad open the <b>PCB Editor</b>, then <b>File → Import → Netlist…</b> and choose <code>${W.esc(fileBase())}.net</code>. Every part arrives with a standard KiCad footprint and all its connections, ready to place and route.</p>
        <ul class="tips small"><li>Pots, jacks and switches use common footprints; change any of them in KiCad if yours differ.</li><li>Op-amps are packed two halves per 8-pin chip; the parts list says which is which.</li><li>Check transistor and regulator lead order against your parts' datasheets.</li><li>Net tags and ground symbols become named nets; power arrives on the J_PWR pads.</li></ul>`);
    },
    exportSpice: () => {
      const r = W.spiceExport(A.doc);
      if (r.error) { alert(r.error); return; }
      download(r.text, fileBase() + '.cir', 'text/plain');
      status('Saved ' + fileBase() + '.cir. LTspice and ngspice open it directly.');
    },
    importSpice: () => $('#spice-in').click(),
    importKicad: () => $('#kicad-in').click(),
    trace: openTrace,
    compare: () => W.openCompare(),
    home: () => W.showHome(),
    pedalView: () => W.showPedal(),
    quickstart: () => W.helpCmd.quickstart(),
    reference: () => W.helpCmd.reference(),
    tour: () => W.helpCmd.tour(),
    tutorials: () => W.helpCmd.tutorials(),
    stripboard: () => showLayout('stripboard'),
    breadboard: () => showLayout('breadboard'),
    starters: () => {
      modal(`<h3>Starter circuits</h3><p class="muted small">Ready-made pedals to open, play with and hear. Your current circuit is replaced (Ctrl Z brings it back).</p><div class="cards">` +
        W.STARTERS.map((x, i) => `<button class="card" data-example="${i}"><b>${W.esc(x.name)}</b><span>${W.esc(x.about)}</span></button>`).join('') + '</div>');
      $('#modal .modal-box').classList.add('wide');
    },
    exportBlocks: () => {
      const list = myBlocks();
      if (!list.length) { alert('You have no blocks to export yet.'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ wamplameBlocks: 1, blocks: list }, null, 1)], { type: 'application/json' }));
      a.download = 'My blocks.wamp-blocks.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    importBlocks: () => $('#blocks-in').click(),
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (b) { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); CMD[b.dataset.cmd](); return; }
    const del = e.target.closest('[data-delblock]');
    if (del) {
      const list = myBlocks(), i = +del.dataset.delblock;
      if (confirm(`Delete the block "${list[i].name}"?`)) { list.splice(i, 1); saveMyBlocks(list); renderPalette(); }
      return;
    }
    const bl = e.target.closest('[data-block], [data-myblock]');
    if (bl) {
      const frag = bl.dataset.block ? builtinFrag(bl.dataset.block) : myBlocks()[+bl.dataset.myblock];
      if (frag) setMode('block', { frag, src: bl.dataset.block || 'mine' + bl.dataset.myblock });
      return;
    }
    const pl = e.target.closest('[data-place]');
    if (pl) {
      const t = pl.dataset.place;
      if (t === 'wire') setMode('wire'); else setMode('place', { type: t, rot: 0, flip: false });
      return;
    }
    const mb = e.target.closest('.menu-btn');
    document.querySelectorAll('.menu.open').forEach((m) => { if (!mb || m !== mb.parentElement) m.classList.remove('open'); });
    if (mb) mb.parentElement.classList.toggle('open');
    if (e.target === $('#modal')) $('#modal').hidden = true;
  });

  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') { e.preventDefault(); run(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile(); return; }
    if (typing) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    const k = e.key.toLowerCase();
    const onControl = document.activeElement && document.activeElement !== document.body && document.activeElement !== svg && /BUTTON|A|SUMMARY/.test(document.activeElement.tagName);
    if (k === 'escape' && document.querySelector('.menu.open')) { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); return; }
    if ((e.code === 'Space' || k === 'enter') && onControl) return; // let the focused button do its job
    if (k === 'enter' && A.mode === 'place' && A.placing) { // keyboard placing: put it in the middle of the view
      const r = svg.getBoundingClientRect(), c = [snap((r.width / 2 - A.view.tx) / A.view.s), snap((r.height / 2 - A.view.ty) / A.view.s)];
      placePart(A.placing.type, c[0], c[1], A.placing.rot || 0, A.placing.flip || false); setMode('select'); e.preventDefault(); return;
    }
    if (mod) {
      if (k === 'z' && e.shiftKey) { e.preventDefault(); redo(); }
      else if (k === 'z') { e.preventDefault(); undo(); }
      else if (k === 'y') { e.preventDefault(); redo(); }
      else if (k === 'c') { copySel(); }
      else if (k === 'x') { e.preventDefault(); CMD.cut(); }
      else if (k === 'v') { e.preventDefault(); paste(); }
      else if (k === 'a') { e.preventDefault(); CMD.selectAll(); }
      return;
    }
    if (k === 'escape') { if (A.mode === 'wire' && A.wire) { A.wire = null; renderOverlay(); } else if (A.mode !== 'select') setMode('select'); else { A.sel.clear(); render(); renderProps(); } $('#modal').hidden = true; }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSel(); }
    else if (k === 'w') setMode('wire');
    else if (k === 'r') rotateSel();
    else if (k === 'h') flipSel(false);
    else if (k === 'v') flipSel(true);
    else if (k === 'f') labelSide();
    else if (k === '?') CMD.help();
    else if (k === 'c') openCalcs();
    else if (e.code === 'Space') { e.preventDefault(); if (!A.spaceDown) { A.spaceDown = true; A.spaceUsed = false; } }
  });
  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && A.spaceDown) {
      A.spaceDown = false;
      if (!/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !A.spaceUsed) fit();
    }
  });
  svg.addEventListener('pointermove', () => { if (A.spaceDown && drag) A.spaceUsed = true; });

  // header controls
  const ps = $('#power');
  ps.innerHTML = [...Object.keys(W.POWER), 'Custom'].map((k) => `<option value="${k}">${k === 'Custom' ? 'Custom…' : k}</option>`).join('');
  ps.addEventListener('change', () => { checkpoint(); A.doc.power = ps.value; if (ps.value === 'Custom' && !A.doc.customPower) A.doc.customPower = '24'; changed(); });
  $('#custom-power').addEventListener('change', (e) => { checkpoint(); A.doc.customPower = e.target.value; changed(); });
  $('#circuit-name').addEventListener('change', (e) => { checkpoint(); A.doc.name = e.target.value.trim() || 'Untitled circuit'; changed({ noRun: true }); });
  $('#run').addEventListener('click', run);
  $('#examples').innerHTML = W.EXAMPLES.map((x, i) => `<button data-example="${i}" title="${W.esc(x.about)}">${W.esc(x.name)}</button>`).join('');
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-example]');
    if (!b) return;
    $('#modal').hidden = true;
    document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
    checkpoint();
    loadDoc(W.EXAMPLES[+b.dataset.example].doc(), { keepUndo: true });
    run();
  });
  window.addEventListener('resize', applyView);

  // drag and drop from the palette
  let dropped = false;
  $('#palette').addEventListener('dragstart', (e) => {
    const el = e.target.closest('[data-place], [data-block], [data-myblock]');
    if (!el) return;
    dropped = false;
    e.dataTransfer.setData('text/plain', 'wamplame');
    e.dataTransfer.effectAllowed = 'copy';
    if (el.dataset.place === 'wire') { e.preventDefault(); setMode('wire'); return; }
    if (el.dataset.place) setMode('place', { type: el.dataset.place, rot: 0, flip: false });
    else { const frag = el.dataset.block ? builtinFrag(el.dataset.block) : myBlocks()[+el.dataset.myblock]; setMode('block', { frag, src: el.dataset.block || 'mine' + el.dataset.myblock }); }
  });
  $('#palette').addEventListener('dragend', () => { if (!dropped && (A.mode === 'place' || A.mode === 'block')) setMode('select'); });
  svg.addEventListener('dragover', (e) => {
    if (A.mode !== 'place' && A.mode !== 'block') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const [wx, wy] = toWorld(e);
    A.cursor = [snap(wx), snap(wy)];
    renderOverlay();
  });
  svg.addEventListener('drop', (e) => {
    if (A.mode !== 'place' && A.mode !== 'block') return;
    e.preventDefault();
    dropped = true;
    const [wx, wy] = toWorld(e), x = snap(wx), y = snap(wy);
    const pl = A.placing, mode = A.mode;
    setMode('select');
    if (mode === 'place') placePart(pl.type, x, y, pl.rot, pl.flip); else insertFrag(pl.frag, x, y);
  });
  $('#kicad-in').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const text = await f.text();
      const name = f.name.replace(/\.[^.]+$/, '');
      const board = /\.kicad_pcb$/i.test(f.name) || /^\s*\(kicad_pcb/.test(text);
      const res = board ? W.kicadPcbToDoc(text, name) : W.kicadSchToDoc(text, name);
      checkpoint();
      loadDoc(res.doc, { keepUndo: true });
      const n = res.doc.parts.filter((p) => !['tag', 'ground', 'rail'].includes(p.type)).length;
      const how = board ? 'Connections come from the board\'s nets; each pin is joined to its connection with a named tag, so rearrange as you like.'
        : res.keptLayout ? 'Parts sit where they were in KiCad, with KiCad\'s wires. Wamplame checked that every connection matches the KiCad file.' : '';
      modal(`<h3>Imported ${W.esc(f.name)}</h3><p>${n} parts. ${how} Ctrl Z undoes the import.</p>` +
        (board ? '<p class="note">Knob positions are not stored in a board file, so every pot starts at half way.</p>' : '') +
        (res.warnings.length ? `<p><b>Notes</b></p><ul class="warn-list">${res.warnings.map((w) => `<li>${W.esc(w)}</li>`).join('')}</ul>` : ''));
      run();
    } catch (err) { alert("That KiCad file couldn't be imported: " + err.message); }
    e.target.value = '';
  });
  $('#spice-in').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const { doc, warnings } = W.importSpice(await f.text());
      doc.name = f.name.replace(/\.[^.]+$/, '');
      checkpoint();
      loadDoc(doc, { keepUndo: true });
      modal(`<h3>Imported ${W.esc(f.name)}</h3><p>${doc.parts.filter((p) => !['tag', 'ground', 'rail'].includes(p.type)).length} parts. Each pin is joined to its net with a named tag, so the drawing is tidy to rearrange rather than finished. Ctrl Z undoes the import.</p>` +
        (warnings.length ? `<p><b>Notes</b></p><ul class="warn-list">${warnings.map((w) => `<li>${W.esc(w)}</li>`).join('')}</ul>` : ''));
      run();
    } catch (err) { alert("That netlist couldn't be imported: " + err.message); }
    e.target.value = '';
  });
  $('#blocks-in').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const add = (data.blocks || []).filter((b) => b && b.name && Array.isArray(b.parts) && Array.isArray(b.wires) && b.parts.every((p) => W.PARTS[p.type]));
      if (!add.length) throw new Error('no blocks found in it');
      if (saveMyBlocks([...myBlocks(), ...add])) { renderPalette(); status(`Imported ${add.length} block${add.length > 1 ? 's' : ''}.`); }
    } catch (err) { alert("That file couldn't be imported: " + err.message); }
    e.target.value = '';
  });

  // ---------------- engine ----------------
  W.engineLoaded = async () => {
    $('#engine').textContent = 'Starting simulator…';
    try { await W.sim.start(); $('#engine').textContent = 'Simulator ready'; $('#engine').className = 'ok-t'; A.engineReady = true; if (A.runWhenReady) { A.runWhenReady = false; run(); } }
    catch (e) { W.engineFailed(e); }
  };
  W.engineFailed = (e) => {
    $('#engine').textContent = 'The simulator failed to load' + (e ? ': ' + e.message : '. Check that the vendor folder is next to index.html.');
    $('#engine').className = 'bad';
  };

  // ---------------- start ----------------
  try { const t = localStorage.getItem('wamplame.theme'); if (t) document.documentElement.dataset.theme = t; } catch {}
  try { A.showClip = localStorage.getItem('wamplame.showClip') !== '0'; } catch {}
  A.doc = blankDoc();
  renderPalette();
  W.audioInit();
  W.helpInit();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch {}
  requestAnimationFrame(() => {
    if (saved && Array.isArray(saved.parts) && saved.parts.every((p) => W.PARTS[p.type])) loadDoc(saved);
    else loadDoc(W.EXAMPLES[0].doc());
    setMode('select');
  });
})();
