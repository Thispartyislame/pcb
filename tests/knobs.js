// Instant knob feedback: a knob change redraws the frequency response from a quick .ac before the
// slower runs, drags stay at most one quick .ac in flight, and "What does this knob do?" overlays
// the response at 0 / 50 / 100% without disturbing snapshots. Screenshots go to tests/out/ (and
// SHOTS=<dir> if set).
const { open, report, fail, OUT } = require('./lib');
const path = require('path'); const fs = require('fs');
const log = (...a) => console.log(...a);
const SHOTS = [OUT, process.env.SHOTS].filter(Boolean);
(async () => {
  const { b, pg, errs } = await open();
  SHOTS.forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const shot = async (name) => { for (const d of SHOTS) await pg.screenshot({ path: path.join(d, name) }); };
  // record every simulator job: which analysis, when it started and finished
  await pg.evaluate(() => {
    const orig = W.sim.run; window.__jobs = [];
    W.sim.run = (net) => {
      const kind = /^\.ac/m.test(net) ? 'ac' : /^\.tran/m.test(net) ? 'tran' : 'op';
      const j = { kind, t0: performance.now() }; window.__jobs.push(j);
      return orig(net).then((r) => { j.t1 = performance.now(); return r; });
    };
  });
  // a starter with several knobs
  const idx = await pg.evaluate(() => W.STARTERS.findIndex((s) => s.doc().parts.filter((p) => p.type === 'pot').length >= 3));
  await pg.click('.menu-btn:has-text("File")'); await pg.click('[data-cmd="starters"]'); await pg.click(`#modal [data-example="${idx}"]`);
  await pg.waitForFunction(() => W.app.freq && W.app.wave && !W.app.stale, null, { timeout: 60000 });
  await pg.evaluate(() => { W.app.sel.clear(); W.app.redraw(); });
  const knobs = await pg.evaluate(() => W.app.doc.parts.filter((p) => p.type === 'pot').map((p) => ({ id: p.id, name: p.props.knobName || p.name, pos: p.props.pos })));
  log('starter:', await pg.evaluate(() => W.app.doc.name), '| knobs', knobs.map((k) => k.name).join(', '));
  const slide = (id, v) => pg.evaluate(([id, v]) => { const el = document.querySelector(`[data-kid="${id}"]`); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
  const db1k = () => pg.evaluate(() => { const F = W.app.freq; const i = F.f.findIndex((f) => f >= 1000); return F.db[i]; });

  // 1. one knob change: the response is redrawn from an .ac first, before the full run
  const k0 = knobs[0];
  await pg.evaluate(() => { window.__jobs.length = 0; window.__mark = performance.now(); });
  const before = await db1k();
  const target = k0.pos > 0.5 ? 5 : 95;
  await slide(k0.id, target);
  await pg.waitForFunction((g) => W.app.freqGen > g, await pg.evaluate(() => W.app.freqGen - 1), { timeout: 10000 });
  const t = await pg.evaluate(() => ({ ms: performance.now() - window.__mark, jobs: window.__jobs.map((j) => j.kind), stale: W.app.stale, read: document.querySelector('#wave-read').textContent }));
  log(`instant redraw: ${t.ms.toFixed(0)} ms, jobs so far [${t.jobs}], waveform readout "${t.read}"`);
  if (t.jobs[0] !== 'ac') fail('first job after a knob change was ' + t.jobs[0] + ', expected .ac');
  if (!t.stale || !/updating/.test(t.read)) fail('waveform should show "updating" until the full run finishes');
  await pg.waitForFunction(() => !W.app.stale, null, { timeout: 30000 });
  const after = await db1k();
  log(`  1 kHz ${before.toFixed(2)} -> ${after.toFixed(2)} dB; jobs [${await pg.evaluate(() => window.__jobs.map((j) => j.kind))}]`);
  const check = await pg.evaluate(async () => { const fr = await W.acResponse(W.app.doc); return Math.max(...fr.db.map((d, i) => Math.abs(d - W.app.freq.db[i]))); });
  if (!(check < 1e-6)) fail('response on the graph does not match the circuit (max diff ' + check + ' dB)');

  // 2. a fast drag: at most one quick .ac in flight, graph ends on the final position
  await pg.evaluate(() => { window.__jobs.length = 0; });
  // first a paced drag (a step every 15 ms), then a burst of steps faster than one .ac
  for (let v = 0; v <= 100; v += 10) { await slide(k0.id, v); await pg.waitForTimeout(15); }
  await pg.evaluate((id) => { const el = document.querySelector(`[data-kid="${id}"]`); for (let v = 100; v >= 0; v -= 10) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } }, k0.id);
  await pg.waitForFunction(() => !W.app.stale, null, { timeout: 30000 });
  const drag = await pg.evaluate(async () => {
    const J = window.__jobs, acs = J.filter((j) => j.kind === 'ac');
    let maxOverlap = 0;
    for (const a of acs) maxOverlap = Math.max(maxOverlap, acs.filter((b) => b.t0 <= a.t0 && (b.t1 || Infinity) > a.t0).length);
    const fr = await W.acResponse(W.app.doc);
    return { n: J.length, kinds: J.map((j) => j.kind).join(''), acs: acs.length, maxOverlap, diff: Math.max(...fr.db.map((d, i) => Math.abs(d - W.app.freq.db[i]))), pos: W.app.doc.parts.find((p) => p.type === 'pot').props.pos };
  });
  log(`drag of 22 steps (11 in one burst): ${drag.acs} .ac runs, at most ${drag.maxOverlap} in flight, jobs ${drag.kinds}, final graph diff ${drag.diff.toExponential(1)} dB`);
  if (drag.maxOverlap > 1) fail('more than one .ac in flight during a drag');
  if (drag.acs > 14) fail('every drag step ran its own .ac (no throttling)');
  if (!(drag.diff < 1e-6)) fail('graph does not show the final knob position');
  if ((drag.kinds.match(/tran/g) || []).length > 2) fail('the slow run repeated during the drag');
  await slide(k0.id, 50); await pg.waitForFunction(() => !W.app.stale, null, { timeout: 30000 });

  // 3. "What does this knob do?" overlay
  const opts = await pg.$$eval('#freq-knob option', (o) => o.map((x) => x.textContent));
  log('knob menu:', opts.join(' | '));
  if (opts.length !== knobs.length + 2) fail('knob menu should list off, "the knob you\'re using" and each knob');
  await pg.evaluate(() => { window.__jobs.length = 0; });
  const k1 = knobs[1];
  await pg.selectOption('#freq-knob', k1.id);
  await pg.waitForFunction((id) => W.app.ov && W.app.ov.id === id, k1.id, { timeout: 15000 });
  const ov = await pg.evaluate(() => ({ labels: W.app.ov.curves.map((c) => c.label), spread: Math.max(...W.app.ov.curves[0].db.map((d, i) => Math.abs(d - W.app.ov.curves[2].db[i]))), jobs: window.__jobs.map((j) => j.kind).join('') }));
  log(`overlay for ${k1.name}: [${ov.labels}] spread ${ov.spread.toFixed(1)} dB, jobs ${ov.jobs}`);
  if (ov.labels.join() !== '0%,50%,100%') fail('overlay labels');
  if (ov.jobs !== 'acacac') fail('overlay should cost exactly 3 .ac runs, got ' + ov.jobs);
  // the 50% curve equals the circuit with that knob at 50% (it is at 50% now? check against a fresh run)
  const ok50 = await pg.evaluate(async (id) => { const d = JSON.parse(JSON.stringify(W.app.doc)); d.parts.find((p) => p.id === id).props.pos = 0.5; const fr = await W.acResponse(d); return Math.max(...fr.db.map((x, i) => Math.abs(x - W.app.ov.curves[1].db[i]))); }, k1.id);
  if (!(ok50 < 1e-6)) fail('50% curve does not match the circuit at 50%');
  // moving the overlaid knob reuses the curves; moving another knob recomputes them
  await pg.evaluate(() => { window.__jobs.length = 0; });
  await slide(k1.id, 20); await pg.waitForFunction(() => !W.app.stale, null, { timeout: 30000 }); await pg.waitForTimeout(300);
  const sameKnob = await pg.evaluate(() => window.__jobs.filter((j) => j.kind === 'ac').length);
  const key0 = await pg.evaluate(() => W.app.ov.key);
  await slide(knobs[0].id, 80); await pg.waitForFunction(() => !W.app.stale, null, { timeout: 30000 });
  await pg.waitForFunction((k) => W.app.ov && W.app.ov.key !== k, key0, { timeout: 15000 });
  log(`moving ${k1.name} itself ran ${sameKnob} .ac (overlay kept); moving ${knobs[0].name} refreshed the overlay`);
  if (sameKnob > 1) fail('moving the overlaid knob recomputed the overlay');
  // snapshots still work with the overlay on
  await pg.click('[data-cmd="snapFreq"]');
  const snaps = await pg.evaluate(() => ({ n: W.app.snapsF.length, ov: !!W.app.ov, keys: Object.keys(W.app.snapsF[0]).sort().join() }));
  log('snapshot with overlay:', JSON.stringify(snaps));
  if (snaps.n !== 1 || !snaps.ov || /curves|ov/.test(snaps.keys)) fail('snapshot with the overlay on');
  // "the knob you're using" follows a selected knob
  await pg.selectOption('#freq-knob', 'last');
  await pg.evaluate((id) => { W.app.sel = new Set([id]); W.app.redraw(); }, knobs[2].id);
  await pg.waitForFunction((id) => W.app.ov && W.app.ov.id === id, knobs[2].id, { timeout: 15000 });
  log('"the knob you\'re using" follows the selected knob:', knobs[2].name);
  await pg.evaluate(() => { W.app.sel.clear(); W.app.redraw(); });
  await pg.selectOption('#freq-knob', k1.id);
  await pg.waitForFunction((id) => W.app.ov && W.app.ov.id === id, k1.id, { timeout: 15000 });

  // screenshots: dark and light, wide and phone, plus the hover readout and enlarged view
  const fb = await pg.locator('#freq').boundingBox();
  await pg.mouse.move(fb.x + fb.width * 0.55, fb.y + fb.height / 2);
  await shot('knob-overlay-dark-1500.png');
  await pg.evaluate(() => W.app && document.querySelector('[data-cmd="theme"]') ? document.querySelector('[data-cmd="theme"]').click() : null);
  if (await pg.evaluate(() => document.documentElement.dataset.theme) !== 'light') await pg.evaluate(() => { document.documentElement.dataset.theme = 'light'; W.drawPlots(); });
  await pg.mouse.move(fb.x + fb.width * 0.55, fb.y + fb.height / 2);
  await shot('knob-overlay-light-1500.png');
  await pg.click('#freq'); await pg.waitForTimeout(300);
  await shot('knob-overlay-light-enlarged.png');
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; });
  for (const wd of [1024, 768, 375]) {
    await pg.setViewportSize({ width: wd, height: wd === 375 ? 800 : 900 }); await pg.waitForTimeout(300);
    await pg.locator('#plots').scrollIntoViewIfNeeded().catch(() => {});
    const el = await pg.$('#plots'); for (const d of SHOTS) await el.screenshot({ path: path.join(d, `knob-overlay-light-${wd}.png`) });
  }
  await pg.evaluate(() => { document.documentElement.dataset.theme = 'dark'; W.drawPlots(); });
  { const el = await pg.$('#plots'); for (const d of SHOTS) await el.screenshot({ path: path.join(d, 'knob-overlay-dark-375.png') }); }
  // turning it off removes it
  await pg.selectOption('#freq-knob', '');
  if (await pg.evaluate(() => !!W.app.ov)) fail('overlay still on after "off"');
  report(errs);
  await b.close();
})();
