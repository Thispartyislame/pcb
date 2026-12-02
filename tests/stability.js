// Every starter must be stable: a steady note in gives a steady sound out. A circuit that drifts or
// oscillates slowly (e.g. high-gain stages pulling an unbuffered VREF divider around, "motorboating")
// sounds fine for about a second and then turns into a sputtering fuzz. This feeds each starter a
// steady 220 Hz note for 3 s and fails if the output level or tone wanders, or if a bias net drifts.
const { open, report, fail } = require('./lib');
const MODULATED = ['Chorus', 'Four-stage phaser', 'Echo delay']; // their output is meant to move
(async () => {
  const { b, pg, errs } = await open();
  pg.setDefaultTimeout(1800000);
  const rows = await pg.evaluate(async (MODULATED) => {
    const out = [];
    for (const s of W.STARTERS) {
      const doc = s.doc(), secs = 3;
      const x = new Float32Array(48000 * secs).map((_, i) => 0.15 * Math.sin(2 * Math.PI * 220 * i / 48000) * Math.min(1, i / 2400));
      const res = await W.renderCircuit(doc, x, 'fast', () => {}, () => false, { allNodes: true });
      const y = res.out, win = [];
      for (let t = 0.5; t + 0.25 <= secs; t += 0.25) {
        const seg = y.slice(Math.round(t * 48000), Math.round((t + 0.25) * 48000)); let m = 0, ss = 0, pk = 0;
        for (const v of seg) m += v; m /= seg.length; for (const v of seg) { ss += (v - m) ** 2; pk = Math.max(pk, Math.abs(v - m)); }
        const rms = Math.sqrt(ss / seg.length); win.push({ rms, crest: pk / (rms || 1) });
      }
      const rs = win.map((w) => w.rms), cs = win.map((w) => w.crest);
      const rmsSpread = (Math.max(...rs) - Math.min(...rs)) / (Math.max(...rs) || 1), crestSpread = Math.max(...cs) - Math.min(...cs);
      // bias nets (tags such as VREF/VBIAS, rails excluded) must hold still
      const c = W.connect(doc), drift = [];
      for (const n of c.nets) {
        if (!n.tags.size || n.rails.size || n.ground) continue;
        const v = res.nodes[n.name.toLowerCase()]; if (!v) continue;
        const avg = (a, b2) => { let t = 0; for (let i = a; i < b2; i++) t += v[i]; return t / (b2 - a); }, R = 24000;
        const d = Math.abs(avg(Math.round(2.75 * R), Math.round(3 * R) - 1) - avg(Math.round(0.5 * R), Math.round(0.75 * R)));
        if (d > 0.1 && !MODULATED.includes(s.name) && !/GATE|CV|LFO/i.test([...n.tags][0])) drift.push(`${[...n.tags][0]} moved ${d.toFixed(2)} V`);
      }
      out.push({ name: s.name, modulated: MODULATED.includes(s.name), rmsSpread, crestSpread, drift });
    }
    return out;
  }, MODULATED);
  for (const r of rows) {
    console.log(`${r.name}: level varies ${(r.rmsSpread * 100).toFixed(1)}%, tone (crest) varies ${r.crestSpread.toFixed(2)}${r.drift.length ? ', ' + r.drift.join(', ') : ''}${r.modulated ? ' (modulation pedal: level not checked)' : ''}`);
    if (!r.modulated && (r.rmsSpread > 0.1 || r.crestSpread > 0.2)) fail(`${r.name} is not stable: a steady note gives a changing sound (drift or slow oscillation)`);
    if (r.drift.length) fail(`${r.name}: bias drifts (${r.drift.join(', ')})`);
  }
  report(errs);
  await b.close();
})();
