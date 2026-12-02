// "Where is it clipping?": after Run every op-amp/transistor/tube/OTA/diode on the drawing is marked
// ok / near / clip / by design, the summary under the waveform names the part that clips first, the
// phaser shows no red fault (its LFO op-amp is "by design"), and the toggle hides the marks.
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

  // 2. a distortion with a real clipping fault: red mark, "clips first, at … ms", waveform marker
  if (await load('Two-transistor fuzz')) {
    const m = await marks();
    const sum = await pg.textContent('#clip-sum');
    log('fuzz marks:', Object.entries(m).map(([n, v]) => `${n}:${v.k}`).join(' '));
    log('fuzz summary:', sum);
    if (!Object.values(m).some((v) => v.k === 'clip')) fail('fuzz: no part marked as clipping');
    if (!/clips first, at \d+(\.\d)? ms/.test(sum)) fail('fuzz: summary does not say which part clips first and when');
    if (await pg.evaluate(() => document.querySelector('#clip-bar').dataset.state) !== 'clip') fail('fuzz: summary not in the clipping style');
    // the selected part's panel shows the detail
    const q = await pg.evaluate(() => W.app.clipRep.firstFault.id);
    await pg.evaluate((id) => { W.app.sel = new Set([id]); W.app.redraw(); }, q);
    const panel = await pg.evaluate(() => document.querySelector('#props .clip-detail') && document.querySelector('#props .clip-detail').innerText);
    log('props panel:', panel && panel.replace(/\s+/g, ' ').slice(0, 120));
    if (!panel) fail('selected part does not show its clipping detail');
    await pg.evaluate(() => { W.app.sel.clear(); W.app.redraw(); });
    await shot('clip-fuzz.png');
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
