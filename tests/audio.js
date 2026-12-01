const { open } = require('./lib'); const fs = require('fs');
(async () => {
  const { b, pg, errs } = await open();
  const t0 = Date.now();
  const r = await pg.evaluate(async () => {
    const R = {}; const AI = W.audioInternals;
    const stats = (y) => { let mx = 0, s = 0, nf = 0; for (const v of y) { if (!isFinite(v)) nf++; else { mx = Math.max(mx, Math.abs(v)); s += v * v; } } return { n: y.length, peak: +mx.toFixed(4), rms: +Math.sqrt(s / y.length).toFixed(5), nonFinite: nf }; };
    // clips
    R.clips = W.CLIPS.map(c => { const x = AI.makeClip(c.id); return c.id + ' ' + JSON.stringify(stats(x)); });
    // render short clip through 3 starters
    R.render = [];
    for (const name of ['Transistor booster', 'Green overdrive (TS-style)', 'Two-transistor fuzz']) {
      const doc = W.STARTERS.find(s => s.name === name).doc();
      const x = AI.makeClip('riff').slice(0, 24000 * 1).map(v => v * 0.3); // 0.5 s at 48k
      const t = performance.now();
      try { const y = await W.renderCircuit(doc, x, 'fast', () => {}, () => false); R.render.push({ name, ms: Math.round(performance.now() - t), in: stats(x), out: stats(y) }); }
      catch (e) { R.render.push({ name, err: e.message }); }
    }
    // amps
    const x = AI.makeClip('chords').slice(0, 48000).map(v => v * 0.3);
    R.amps = [];
    for (const a of ['direct', ...Object.keys(AI.BUILTIN_AMPS)]) { try { const y = await AI.runAmp(a, x, 0, null, () => false); R.amps.push(a + ' ' + JSON.stringify(stats(y))); } catch (e) { R.amps.push(a + ' ERR ' + e.message); } }
    // live fit
    R.live = [];
    for (const name of ['Transistor booster', 'Green overdrive (TS-style)']) {
      const doc = W.STARTERS.find(s => s.name === name).doc();
      const t = performance.now();
      try {
        const m = await W.liveFit(doc, 0.3, () => {}, () => false);
        const xt = AI.makeClip('lead').slice(0, 48000).map(v => v * 0.3);
        const p = W.livePredict(m, xt), q = W.liveTestProcess(m, xt);
        let md = 0, mp = 0; for (let i = 0; i < p.length; i++) { md = Math.max(md, Math.abs(p[i] - q[i])); mp = Math.max(mp, Math.abs(p[i])); }
        // check proc output vs predict with possible latency
        R.live.push({ name, ms: Math.round(performance.now() - t), match: m.match, stages: m.stages.length, taps: m.taps, predictPeak: mp, procVsPredictMaxDiff: md, relDiff: md / mp, procMatch: W.liveMatch(p, q) });
      } catch (e) { R.live.push({ name, err: e.message, stack: e.stack.slice(0, 300) }); }
    }
    return R;
  });
  console.log(JSON.stringify(r, null, 1));
  console.log('elapsed', (Date.now() - t0) / 1000);
  require('./lib').report(errs);
  await b.close();
})();
