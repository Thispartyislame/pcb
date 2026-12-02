// "Where is it clipping?": after Run every op-amp/transistor/tube/OTA/diode on the drawing is marked
// ok / near / clip / by design, the summary under the waveform names the part that clips first, the
// phaser shows no red fault (its LFO op-amp is "by design"), a fuzz saturates by design, an op-amp
// with a T-network feedback that clips is a fault, and the toggle hides the marks.
// Screenshots go to tests/out/ (and SHOTS=<dir> if set).
const { open, report, fail, OUT } = require('./lib');
const path = require('path'); const fs = require('fs');
const log = (...a) => console.log(...a);
const SHOTS = [OUT, process.env.SHOTS].filter(Boolean);
(async () => {
  const { b, pg, errs } = await open();
  SHOTS.forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const shot = async (name) => { for (const d of SHOTS) await pg.screenshot({ path: path.join(d, name) }); };
  const load = async (name) => {
    const idx = await pg.evaluate((n) => W.STARTERS.findIndex((s) => s.name === n), name);
    if (idx < 0) { fail('no starter ' + name); return false; }
    await pg.click('.menu-btn:has-text("File")'); await pg.click('[data-cmd="starters"]'); await pg.click(`#modal [data-example="${idx}"]`);
    await pg.waitForFunction(() => W.app.clipRep && !W.app.stale && !W.app.clipStale, null, { timeout: 120000 });
    await pg.waitForTimeout(200);
    return true;
  };
  const marks = () => pg.evaluate(() => {
    const out = {};
    document.querySelectorAll('#l-clip .clipmark').forEach((g) => {
      const k = ['ok', 'near', 'clip', 'design'].find((c) => g.classList.contains(c));
      const p = W.app.doc.parts.find((q) => q.id === g.dataset.clip);
      out[p.name] = { k, type: p.type, sym: g.querySelector('.cm-sym').textContent };
    });
    return out;
  });

  // 0. the report itself (no UI): feedback is found from the drawing, not from how much a net swings
  await pg.evaluate(() => {
    // every net drawn as a pair of tags (as an imported netlist would be); '0' = ground, '+9'/'-9' = rails
    window.__mk = (power, specs, nets) => {
      const parts = specs.map((s, i) => [s[0], s[1], 200 + 200 * (i % 6), 200 + 200 * Math.floor(i / 6), 0, s[2] || {}]);
      const d0 = W.makeDoc('t', power, parts, []);
      const extra = [];
      for (const p of d0.parts) for (const pp of W.pinsOf(p)) {
        const net = nets[p.name + '.' + pp.pin.n]; if (net == null) continue;
        if (net === '0') extra.push(['ground', 'G' + extra.length, pp.x, pp.y]);
        else if (/^[+-]\d/.test(net)) extra.push(['rail', 'V' + extra.length, pp.x, pp.y, 0, { rail: net }]);
        else extra.push(['tag', 'N' + extra.length, pp.x, pp.y, 0, { tag: net }]);
      }
      return W.makeDoc('t', power, parts.concat(extra), []);
    };
    window.__clip = async (doc, level) => {
      const inP = doc.parts.find((p) => p.type === 'input'); if (level != null) inP.props.level = String(level);
      const f0 = W.parseValue(inP.props.freq) || 220, per = 1 / f0, step = per / 250, t0 = 8 * per, t1 = t0 + 3 * per;
      const tr = W.build(doc, `.tran ${W.spiceNum(step)} ${W.spiceNum(t1)} ${W.spiceNum(t0)} ${W.spiceNum(step)}`);
      if (!tr.netlist) return null;
      const r = await W.sim.run(tr.netlist);
      return r.result ? W.clipReport(doc, tr, r.result) : null;
    };
    // inverting stage with a T-network in its feedback (gain about 1000): clips hard at 10 mV
    window.__tnet = () => window.__mk('+9V / -9V', [['input', 'J1'], ['capacitor', 'C1', { value: '1u' }], ['resistor', 'R1', { value: '10k' }], ['opamp', 'IC1', { model: 'TL072' }],
      ['resistor', 'R2', { value: '100k' }], ['resistor', 'R3', { value: '100k' }], ['resistor', 'R4', { value: '100' }], ['output', 'J2']],
      { 'J1.o': 'IN', 'C1.1': 'IN', 'C1.2': 'A', 'R1.1': 'A', 'R1.2': 'INV', 'IC1.-': 'INV', 'IC1.+': '0', 'IC1.o': 'OUT', 'R2.1': 'OUT', 'R2.2': 'T', 'R3.1': 'T', 'R3.2': 'INV', 'R4.1': 'T', 'R4.2': '0', 'J2.i': 'OUT' });
  });
  const rep = await pg.evaluate(async () => {
    const o = {};
    const tn = await __clip(__tnet(), 0.01), tq = await __clip(__tnet(), 0.0005);
    o.tnet = tn && tn.byId[tn.parts.find((p) => p.name === 'IC1').id];
    o.tnetQuiet = tq && tq.parts.find((p) => p.name === 'IC1');
    // relaxation oscillator: positive feedback plus a timing capacitor on the - input
    const osc = __mk('+9V / -9V', [['input', 'J1'], ['resistor', 'RI', { value: '100k' }], ['opamp', 'IC1', { model: 'TL072' }], ['resistor', 'R1', { value: '100k' }], ['capacitor', 'C1', { value: '100n' }],
      ['resistor', 'R2', { value: '100k' }], ['resistor', 'R3', { value: '100k' }], ['output', 'J2']],
      { 'J1.o': 'IN', 'RI.1': 'IN', 'RI.2': '0', 'IC1.o': 'OUT', 'R1.1': 'OUT', 'R1.2': 'INV', 'C1.1': 'INV', 'C1.2': '0', 'IC1.-': 'INV', 'R2.1': 'OUT', 'R2.2': 'P', 'IC1.+': 'P', 'R3.1': 'P', 'R3.2': '0', 'J2.i': 'OUT' });
    const ro = await __clip(osc, 0.01); o.osc = ro && ro.parts.find((p) => p.name === 'IC1');
    // fuzz: saturating on purpose is by design; with Q2 stuck in saturation (no emitter resistance) it is a fault
    const fz = await __clip(W.STARTERS.find((s) => s.name === 'Two-transistor fuzz').doc());
    o.fuzz = fz && fz.parts.filter((p) => p.kind === 'bjt').map((p) => ({ name: p.name, status: p.status, byDesign: !!p.byDesign, role: p.role, detail: p.detail }));
    const bad = W.STARTERS.find((s) => s.name === 'Two-transistor fuzz').doc(); bad.parts.find((p) => p.name === 'VR2').props.value = '10';
    const fb = await __clip(bad, 0.001); o.badFuzz = fb && fb.parts.find((p) => p.name === 'Q2');
    return o;
  });
  log('T-network op-amp, 10 mV:', rep.tnet && `${rep.tnet.status}${rep.tnet.byDesign ? ' (design)' : ''} ${rep.tnet.role || ''}: ${rep.tnet.detail}`);
  if (!rep.tnet || rep.tnet.status !== 'clip' || rep.tnet.byDesign || rep.tnet.role === 'comparator') fail('an op-amp with a T-network in its feedback that clips must be a red fault, not a comparator');
  if (!rep.tnetQuiet || rep.tnetQuiet.role === 'comparator') fail('the T-network op-amp at a low level is called a comparator');
  log('relaxation oscillator:', rep.osc && `${rep.osc.role} ${rep.osc.byDesign}`);
  if (!rep.osc || rep.osc.role !== 'comparator' || !rep.osc.byDesign) fail('a relaxation oscillator op-amp should be "by design" (comparator/oscillator)');
  log('fuzz transistors:', JSON.stringify(rep.fuzz));
  if (!rep.fuzz || rep.fuzz.some((p) => p.status === 'clip' && !p.byDesign)) fail('a working transistor fuzz should saturate "by design"');
  if (rep.fuzz && rep.fuzz.some((p) => p.status === 'clip' && !(/saturates/.test(p.detail) && /cuts off/.test(p.detail)))) fail('fuzz detail should report saturation and cut-off separately');
  log('badly biased fuzz Q2:', rep.badFuzz && `${rep.badFuzz.status} ${rep.badFuzz.byDesign}: ${rep.badFuzz.detail}`);
  if (!rep.badFuzz || rep.badFuzz.status !== 'clip' || rep.badFuzz.byDesign) fail('a fuzz transistor stuck in saturation should stay a red fault');

  // 1. phaser: every active part is marked, no op-amp is a red fault, the LFO is "by design"
  if (await load('Four-stage phaser')) {
    const m = await marks();
    const sum = await pg.textContent('#clip-sum');
    log('phaser marks:', Object.entries(m).map(([n, v]) => `${n}:${v.k}`).join(' '));
    log('phaser summary:', sum);
    const active = await pg.evaluate(() => W.app.doc.parts.filter((p) => ['opamp', 'npn', 'pnp', 'njf', 'nmos', 'triode', 'ota', 'diode', 'jfet'].includes(p.type)).length);
    if (Object.keys(m).length < 8) fail(`phaser: only ${Object.keys(m).length} parts marked`);
    const redOp = Object.entries(m).filter(([, v]) => v.type === 'opamp' && v.k === 'clip');
    if (redOp.length) fail('phaser: op-amps marked as clipping faults: ' + redOp.map(([n]) => n).join(', '));
    if (!Object.values(m).some((v) => v.k === 'design')) fail('phaser: the LFO op-amp should be marked "clipping by design"');
    if (!sum || sum.length < 20) fail('phaser: no summary text');
    if (await pg.evaluate(() => document.querySelector('#clip-legend').hidden)) fail('legend hidden while marks are shown');
    const syms = new Set(Object.values(m).map((v) => v.k + v.sym));
    if ([...syms].some((s) => !/^(ok✓|near!|clip✕|design~)$/.test(s))) fail('badge symbols do not match the status: ' + [...syms]);
    log('phaser: active parts', active);
    // hover a marked part: the tooltip explains it
    const box = await pg.evaluate(() => { const g = document.querySelector('#l-clip .clipmark.design .cm-box'); const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await pg.mouse.move(box.x, box.y); await pg.waitForTimeout(150);
    const tip = await pg.evaluate(() => !document.querySelector('#tip').hidden && document.querySelector('#tip').innerText);
    log('hover tip:', tip && tip.replace(/\s+/g, ' ').slice(0, 140));
    if (!tip || !/design/i.test(tip)) fail('hovering a marked part does not explain it');
    await pg.mouse.move(5, 500);
    await shot('clip-phaser.png');
  }

  // 2. the fuzz saturates by design (purple), and a real clipping fault (an over-driven op-amp
  // stage with a T-network in its feedback): red mark, "clips first, at … ms", waveform marker
  if (await load('Two-transistor fuzz')) {
    const m = await marks();
    log('fuzz marks:', Object.entries(m).map(([n, v]) => `${n}:${v.k}`).join(' '));
    log('fuzz summary:', await pg.textContent('#clip-sum'));
    if (Object.values(m).some((v) => v.k === 'clip')) fail('fuzz: transistors saturating on purpose marked as faults');
    if (!Object.values(m).some((v) => v.k === 'design')) fail('fuzz: no transistor marked "by design"');
  }
  {
    await pg.evaluate(() => { const d = __tnet(); d.name = 'T-network test'; d.parts.find((p) => p.type === 'input').props.level = '10m'; W.app.loadExternal(d); });
    await pg.waitForFunction(() => W.app.doc.name === 'T-network test' && W.app.clipRep && !W.app.stale && !W.app.clipStale, null, { timeout: 120000 });
    await pg.waitForTimeout(200);
    const m = await marks();
    const sum = await pg.textContent('#clip-sum');
    log('T-network marks:', Object.entries(m).map(([n, v]) => `${n}:${v.k}`).join(' '));
    log('T-network summary:', sum);
    if (!m.IC1 || m.IC1.k !== 'clip') fail('T-network op-amp not marked as clipping');
    if (!/clips first, at \d+(\.\d)? ms/.test(sum)) fail('summary does not say which part clips first and when');
    if (await pg.evaluate(() => document.querySelector('#clip-bar').dataset.state) !== 'clip') fail('summary not in the clipping style');
    // the selected part's panel shows the detail
    const q = await pg.evaluate(() => W.app.clipRep.firstFault.id);
    await pg.evaluate((id) => { W.app.sel = new Set([id]); W.app.redraw(); }, q);
    const panel = await pg.evaluate(() => document.querySelector('#props .clip-detail') && document.querySelector('#props .clip-detail').innerText);
    log('props panel:', panel && panel.replace(/\s+/g, ' ').slice(0, 120));
    if (!panel) fail('selected part does not show its clipping detail');
    await pg.evaluate(() => { W.app.sel.clear(); W.app.redraw(); });
    await shot('clip-fault.png');
  }

  // 3. op-amp hard clipping: the diodes clip by design
  if (await load('Op-amp distortion (hard clipping)')) {
    const m = await marks();
    log('op-amp distortion marks:', Object.entries(m).map(([n, v]) => `${n}:${v.k}`).join(' '));
    const dio = Object.values(m).filter((v) => v.type === 'diode');
    if (!dio.length || dio.some((v) => v.k === 'clip')) fail('clipping diodes should be marked "by design", not as faults');
  }

  // 4. the toggle hides the marks and the legend, and is remembered
  await pg.click('#clip-toggle');
  const off = await pg.evaluate(() => ({ n: document.querySelectorAll('#l-clip .clipmark').length, legend: document.querySelector('#clip-legend').hidden, pressed: document.querySelector('#clip-toggle').getAttribute('aria-pressed'), stored: localStorage.getItem('wamplame.showClip') }));
  log('toggle off:', JSON.stringify(off));
  if (off.n || !off.legend || off.pressed !== 'false' || off.stored !== '0') fail('toggle did not hide the marks');
  await pg.click('.menu-btn:has-text("View")'); await pg.click('.menu.open [data-cmd="toggleClip"]');
  if (!(await pg.evaluate(() => document.querySelectorAll('#l-clip .clipmark').length))) fail('View menu toggle did not show the marks again');

  // 5. a change marks the marks stale (faded) until the next run lands
  await pg.evaluate(() => { document.querySelector('#live').checked = false; const k = W.app.doc.parts.find((q) => q.type === 'pot'); W.app.setKnob(k.id, k.props.pos > 0.5 ? 0.2 : 0.8); });
  const stale = await pg.evaluate(() => ({ faded: document.querySelector('#l-clip').classList.contains('stale'), n: document.querySelectorAll('#l-clip .clipmark').length, sum: document.querySelector('#clip-sum').textContent }));
  log('after a knob move (Live off):', JSON.stringify(stale).slice(0, 200));
  if (!stale.faded || !stale.n || !/before your last change: press Run/.test(stale.sum)) fail('marks are not shown as out of date after a change');
  await pg.evaluate(() => { document.querySelector('#live').checked = true; });
  await pg.click('#run');
  await pg.waitForFunction(() => !W.app.clipStale && W.app.clipRep, null, { timeout: 120000 });
  // 6. print view leaves the marks out
  const printed = await pg.evaluate(() => { let html = ''; const orig = W.printSchematic; W.printSchematic = (doc, layers) => { html = layers; }; document.querySelector('[data-cmd="printSchematic"]').click(); W.printSchematic = orig; return html; });
  if (!printed || /clipmark/.test(printed)) fail('print view missing or contains the clipping marks');
  log('print layers without marks:', printed.length > 0 && !/clipmark/.test(printed));
  // tooltips on the new controls
  const tips = await pg.evaluate(() => ['#clip-toggle', '#clip-sum', '#clip-legend'].map((s) => [s, !!(document.querySelector(s) && document.querySelector(s).title)]));
  log('tooltips:', JSON.stringify(tips));
  if (tips.some(([, t]) => !t)) fail('new controls without a tooltip');
  report(errs);
  await b.close();
})();
