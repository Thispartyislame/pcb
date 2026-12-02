// Pedal view interface: the tone graph redraws at once when a knob turns (quick .ac) and overlays
// the knob in use at 0/50/100%; the cabinet control is there (and in Compare); the loading line
// follows W.pedalPlayback.onState; folded graph on phones, no sideways scroll. Screenshots go to
// tests/out/ (and SHOTS=<dir> if set).
const { open, report, fail, OUT } = require('./lib');
const path = require('path'); const fs = require('fs');
const log = (...a) => console.log(...a);
const SHOTS = [OUT, process.env.SHOTS].filter(Boolean);
(async () => {
  const { b, pg, errs } = await open();
  SHOTS.forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const shot = async (name) => { for (const d of SHOTS) await pg.screenshot({ path: path.join(d, name) }); };
  await pg.evaluate(() => { localStorage.removeItem('wamplame.pvGraph'); localStorage.removeItem('wamplame.pvOverlay'); });
  await pg.evaluate(() => W.app.loadExternal(W.STARTERS.find((s) => s.name.startsWith('Green overdrive')).doc()));
  await pg.waitForFunction(() => W.app.freq && !W.app.stale, null, { timeout: 60000 });
  await pg.evaluate(() => { document.querySelector('#live').checked = false; W.showPedal(); W.pedalPlayback.setPrefetch(false); });
  await pg.waitForTimeout(300);
  const ui = await pg.evaluate(() => ({
    graphOpen: document.querySelector('#pv-graph').open,
    cab: !!document.querySelector('#pv-cabsel') && !!document.querySelector('#pv-ir-btn'),
    tips: ['#pv-cabsel', '#pv-ir-btn', '#pv-ov', '#pv-fr'].filter((s) => !document.querySelector(s).title),
    note: document.querySelector('.pv-ctrl .note').textContent,
    old: !!document.querySelector('#pv-status, .pv-prog'),
  }));
  log('pedal view:', JSON.stringify(ui));
  if (!ui.graphOpen) fail('tone graph should be open on a wide screen');
  if (!ui.cab) fail('no cabinet control in the pedal view');
  if (ui.tips.length) fail('pedal view controls without a tooltip: ' + ui.tips);
  if (!/simulated first \(a few seconds\)/.test(ui.note)) fail('pedal view note not updated');
  // the knob overlay for the knob in use arrives, then a knob turn redraws the response at once
  await pg.waitForFunction(() => W.app.ov && W.app.ov.curves.length === 3, null, { timeout: 30000 }).catch(() => fail('no knob overlay in the pedal view'));
  const knobs = await pg.evaluate(() => W.app.doc.parts.filter((p) => p.type === 'pot').map((p) => p.id));
  const g0 = await pg.evaluate(() => W.app.freqGen);
  const t0 = Date.now();
  await pg.evaluate((id) => { const g = document.querySelector(`#pv-pedal [data-knob="${id}"]`); g.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); }, knobs[1]);
  await pg.waitForFunction((g) => W.app.freqGen > g, g0, { timeout: 10000 }).catch(() => fail('the tone graph did not redraw after a knob turn (Live off)'));
  log('graph redrawn after', Date.now() - t0, 'ms');
  await pg.waitForFunction((id) => W.app.ov && W.app.ov.id === id, knobs[1], { timeout: 30000 }).catch(() => fail('the overlay did not follow the knob just turned'));
  const ov = await pg.evaluate(() => ({ id: W.app.ov.id, name: W.app.ov.name, wbSel: W.app.ovSel }));
  log('overlay:', JSON.stringify(ov));
  if (ov.wbSel) fail('the pedal view changed the workbench "What a knob does" menu');
  // the canvas has something drawn on it
  const inked = await pg.evaluate(() => { const c = document.querySelector('#pv-fr'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (d.length / 4); });
  log('graph ink', inked.toFixed(3));
  if (!(inked > 0.02)) fail('the tone graph is empty');
  await shot('pedal-graph-dark.png');
  await pg.evaluate(() => { document.documentElement.dataset.theme = 'light'; W.drawPlots(); });
  await pg.waitForTimeout(150);
  await shot('pedal-graph-light.png');
  // overlay off
  await pg.click('#pv-ov');
  await pg.waitForTimeout(100);
  if (await pg.evaluate(() => W.app.ov)) fail('unticking the overlay did not remove it');
  await pg.click('#pv-ov');
  // play: the loading line, then playing
  await pg.click('#pv-play');
  await pg.waitForFunction(() => W.pedalPlayback.state().hearing === 'pedal', null, { timeout: 180000 });
  await pg.waitForTimeout(200);
  const playing = await pg.evaluate(() => ({ load: document.querySelector('#pv-load').hidden ? '' : document.querySelector('#pv-load-text').textContent, msg: document.querySelector('#pv-msg').textContent }));
  log('playing:', JSON.stringify(playing));
  await shot('pedal-playing.png');
  await pg.evaluate(() => W.pedalPlayback.stop());
  // leaving the pedal view puts the workbench overlay back as it was
  await pg.keyboard.press('Escape');
  await pg.waitForTimeout(150);
  if (await pg.evaluate(() => W.app.ovPedal || !!W.app.ov)) fail('the pedal view overlay stayed on after leaving');
  // phone: graph folded, no sideways scroll
  await pg.evaluate(() => { localStorage.removeItem('wamplame.pvGraph'); document.documentElement.dataset.theme = 'dark'; });
  await pg.setViewportSize({ width: 375, height: 812 });
  await pg.evaluate(() => W.showPedal());
  await pg.waitForTimeout(300);
  const phone = await pg.evaluate(() => ({ open: document.querySelector('#pv-graph').open, wide: document.querySelector('#pedalview').scrollWidth > innerWidth + 1 }));
  log('phone:', JSON.stringify(phone));
  if (phone.open || phone.wide) fail('phone layout: graph should start folded and nothing should scroll sideways');
  await shot('pedal-phone.png');
  await pg.click('#pv-graph summary');
  await pg.waitForTimeout(400);
  await pg.evaluate(() => document.querySelector('#pv-graph').scrollIntoView());
  await shot('pedal-phone-graph.png');
  await pg.keyboard.press('Escape');
  await pg.setViewportSize({ width: 1500, height: 950 });
  // Compare has the same cabinet control
  await pg.evaluate(() => { localStorage.removeItem('wamplame.pvGraph'); W.openCompare(); });
  await pg.waitForTimeout(300);
  const cmp = await pg.evaluate(() => ({ sel: !!document.querySelector('#cmp-cabsel'), val: document.querySelector('#cmp-cabsel') && document.querySelector('#cmp-cabsel').value, tip: document.querySelector('#cmp-cabsel') && document.querySelector('#cmp-cabsel').title }));
  log('compare cabinet:', JSON.stringify(cmp));
  if (!cmp.sel || !cmp.tip) fail('no cabinet control (with tooltip) in Compare');
  report(errs);
  await b.close();
})();
