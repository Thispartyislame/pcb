// The pedal view must not replay old audio after the circuit changes: changing a part value and
// playing again has to produce (and cache) a new, different sound.
const { open, report, fail } = require('./lib');
(async () => {
  const { b, pg, errs } = await open();
  await pg.evaluate(() => W.app.loadExternal(W.STARTERS.find((s) => s.name === 'Transistor booster').doc()));
  await pg.waitForTimeout(1000);
  const playUntilReady = async (n) => {
    await pg.evaluate(() => { W.showPedal(); document.querySelector('#pv-play').click(); });
    await pg.waitForFunction((n) => W.__pvCache().size >= n && /Turn the knobs/.test(document.querySelector('#pv-msg').textContent), n, { timeout: 180000 });
  };
  await playUntilReady(1);
  const before = await pg.evaluate(() => [...W.__pvCache().values()].map((v) => W.dsp.rms(v.wet)));
  await pg.evaluate(() => { document.querySelector('#pv-play').click(); document.querySelector('[data-pv="inside"]').click(); });
  // change R3 (collector resistor) from 4k7 to 1k: lower gain, so a quieter output
  await pg.evaluate(() => { const p = W.app.doc.parts.find((q) => q.name === 'R3'); p.props.value = '1k'; W.app.redraw(); });
  await playUntilReady(2);
  const after = await pg.evaluate(() => [...W.__pvCache().values()].map((v) => W.dsp.rms(v.wet)));
  console.log('cached sounds before:', before.map((x) => x.toFixed(4)), 'after:', after.map((x) => x.toFixed(4)));
  if (after.length < 2) fail('changing R3 did not produce a new render');
  else if (Math.abs(after[after.length - 1] - before[0]) / before[0] < 0.05) fail('the new render sounds the same as the old one (stale audio?)');
  await pg.evaluate(() => document.querySelector('#pv-play').click());
  report(errs);
  await b.close();
})();
