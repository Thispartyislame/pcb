// Pedal-view playback engine details (W.pedalPlayback, js/home.js):
//  - the loop wraps seamlessly (wet and dry): no step at the wrap bigger than the sound's own steps
//  - swaps are latest-wins: a slower cache hit (needs the amp applied) can't replace a quicker later one
//  - turning back to a cached setting cancels the render for the setting you left at once
//  - the Level knob changes the loudness you hear (one playback gain per circuit, not per setting)
//  - changing the amp during a render keeps that render going (the amp is applied afterwards)
//  - background pre-rendering keeps the page responsive (no long main-thread freezes)
//  - the cache's byte count matches its contents
const { open, report, fail } = require('./lib');

(async () => {
  const { b, pg, errs } = await open();
  await pg.evaluate(() => W.app.loadExternal(W.STARTERS.find((s) => s.name.startsWith('Green overdrive')).doc()));
  await pg.waitForTimeout(800);
  await pg.evaluate(() => { W.showPedal(); W.pedalPlayback.setPrefetch(false); W.pedalPlayback.play(); });
  const settled = (t = 240000) => pg.waitForFunction(() => { const s = W.pedalPlayback.state(), e = W.pedalPlayback._entry(); return s.phase === 'playing' && s.hearing === 'pedal' && e && e.q === 'best' && !W.pedalPlayback._P.job; }, null, { timeout: t });
  await settled();
  const knob = (name) => `#pv-pedal [data-knob="${name}"]`;
  const ids = await pg.evaluate(() => Object.fromEntries(W.app.doc.parts.filter((p) => p.type === 'pot').map((p) => [p.props.knobName, p.id])));

  // 1. seamless loop
  const wrap = await pg.evaluate(() => {
    const m = (w) => { const n = w.length, st = []; let pk = 0; for (let i = 0; i < n; i++) { pk = Math.max(pk, Math.abs(w[i])); if (i) st.push(Math.abs(w[i] - w[i - 1])); } st.sort((a, b) => a - b); return { wrap: Math.abs(w[n - 1] - w[0]) / pk, p99: st[Math.floor(st.length * 0.99)] / pk }; };
    return { wet: m(W.pedalPlayback._entry().wet), dry: m(W.pedalPlayback._P.playing.dry.dry) };
  });
  console.log('loop wrap (step at the wrap vs 99th-percentile step):', JSON.stringify(wrap));
  for (const k of ['wet', 'dry']) if (!(wrap[k].wrap <= 2 * wrap[k].p99)) fail(`the ${k} loop jumps where it wraps (${wrap[k].wrap.toFixed(3)} of peak)`);

  // 2. latest swap wins: a cache hit that needs the amp (slow) then one that doesn't (quick)
  const race = await pg.evaluate(async (id) => {
    const P = W.pedalPlayback._P, e = W.pedalPlayback._entry(), g = document.querySelector(`#pv-pedal [data-knob="${id}"]`);
    const p = W.app.doc.parts.find((q) => q.id === id), v0 = +p.props.pos, keyB = W.pedalPlayback._keyOf();
    W.app.setKnob(id, Math.min(1, v0 + 0.05)); const keyA = W.pedalPlayback._keyOf(); W.app.setKnob(id, v0);
    const out = e.out.slice(); for (let i = 0; i < out.length; i++) out[i] *= 0.5;
    P.cache.set(keyA, { key: keyA, out, q: 'best', circ: e.circ, wet: null, wetAmp: null, rms: 0 });
    const wheel = (dy) => g.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
    wheel(-100); await new Promise((r) => setTimeout(r, 5)); wheel(100);
    await new Promise((r) => setTimeout(r, 1500));
    const res = { onB: W.pedalPlayback._keyOf() === keyB, playing: P.playing.wetKey === keyB ? 'B' : P.playing.wetKey === keyA ? 'A' : '?', hearing: W.pedalPlayback.state().hearing };
    P.cache.delete(keyA);
    return res;
  }, ids.Drive);
  console.log('two quick cache hits:', JSON.stringify(race));
  if (!race.onB || race.playing !== 'B' || race.hearing !== 'pedal') fail('an older (slower) knob setting stayed playing after a quicker one swapped in');

  // 3. turning back to a cached setting cancels the render for the one you left
  await pg.focus(knob(ids.Drive));
  await pg.keyboard.press('ArrowUp');
  await pg.waitForFunction(() => { const j = W.pedalPlayback._P.job; return j && j.key === W.pedalPlayback._keyOf() && j.f > 0; }, null, { timeout: 60000 });
  const back = await pg.evaluate(async (id) => {
    const P = W.pedalPlayback._P, job = P.job, g = document.querySelector(`#pv-pedal [data-knob="${id}"]`);
    g.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const now = { cancelled: job.cancel, jobNow: !!P.job };
    await new Promise((r) => setTimeout(r, 1500));
    return { ...now, hearing: W.pedalPlayback.state().hearing, phase: W.pedalPlayback.state().phase, playingCurrent: P.playing.wetKey === W.pedalPlayback._keyOf() };
  }, ids.Drive);
  console.log('back to a cached setting during a render:', JSON.stringify(back));
  if (!back.cancelled || back.jobNow || !back.playingCurrent || back.hearing !== 'pedal' || back.phase !== 'playing') fail('turning back to a cached setting did not cancel the other render and play the cached one');

  // 4. Level knob: what you hear gets quieter
  const loud = () => pg.evaluate(() => { const pl = W.pedalPlayback._P.playing, e = W.pedalPlayback._entry(); return { heard: pl.norm * e.rms, ref: pl.ref, raw: e.rms }; });
  const l0 = await loud();
  await pg.focus(knob(ids.Level));
  await pg.keyboard.press('PageDown'); await pg.keyboard.press('PageDown'); // 0.8 -> 0.4
  await settled();
  const l1 = await loud();
  const db = 20 * Math.log10(l1.heard / l0.heard);
  console.log('Level 0.8 -> 0.4:', db.toFixed(1), 'dB heard (circuit output', (20 * Math.log10(l1.raw / l0.raw)).toFixed(1), 'dB); same playback gain:', l0.ref === l1.ref);
  if (!(db < -3) || l0.ref !== l1.ref) fail('turning Level down did not make the pedal quieter');

  // 5. the amp changes during a render: the render carries on, then plays through the new amp
  await pg.keyboard.press('ArrowUp');
  await pg.waitForFunction(() => { const j = W.pedalPlayback._P.job; return j && j.key === W.pedalPlayback._keyOf() && j.f > 0.1; }, null, { timeout: 60000 });
  const kept = await pg.evaluate(async () => {
    const P = W.pedalPlayback._P, job = P.job;
    const s = document.querySelector('#pv-amp'); s.value = 'crunch'; s.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 300));
    return { same: P.job === job, cancelled: job.cancel, phase: W.pedalPlayback.state().phase };
  });
  console.log('amp changed during a render:', JSON.stringify(kept));
  if (!kept.same || kept.cancelled || kept.phase !== 'rendering') fail('changing the amp threw away the circuit render in progress');
  await settled();
  const amp = await pg.evaluate(() => W.pedalPlayback._entry().wetAmp);
  if (!/crunch/.test(amp)) fail('the new amp was not applied');

  // 6. background pre-rendering stays polite
  await pg.evaluate(() => W.pedalPlayback.setPrefetch(true));
  await pg.keyboard.press('ArrowDown');
  await settled();
  await pg.waitForFunction(() => !!W.pedalPlayback.state().prefetch, null, { timeout: 30000 });
  const lt = await pg.evaluate(async () => {
    const lt = []; const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push(e.duration); }); po.observe({ entryTypes: ['longtask'] });
    await new Promise((r) => setTimeout(r, 5000)); po.disconnect();
    // reaching for a knob pauses it: no simulator progress for the next second
    let runs = 0; const orig = W.sim.run; W.sim.run = (...a) => { runs++; return orig(...a); };
    W.pedalPlayback.userActive(); await new Promise((r) => setTimeout(r, 200)); runs = 0;
    await new Promise((r) => setTimeout(r, 1000)); W.sim.run = orig;
    const P = W.pedalPlayback._P; let bytes = 0; for (const e of P.cache.values()) bytes += 4 * (e.out.length + (e.wet ? e.wet.length : 0));
    return { n: lt.length, max: Math.max(0, ...lt), sum: lt.reduce((a, b) => a + b, 0), runsWhilePaused: runs, bytesOk: bytes === P.bytes };
  });
  console.log('while pre-rendering, 5 s:', JSON.stringify(lt));
  if (lt.max > 250 || lt.sum > 1500) fail('background pre-rendering freezes the page');
  if (lt.runsWhilePaused) fail('background pre-rendering did not pause when the user reached for a knob');
  if (!lt.bytesOk) fail('the cache byte count drifted');

  await pg.evaluate(() => W.pedalPlayback.stop());
  report(errs);
  await b.close();
})();
