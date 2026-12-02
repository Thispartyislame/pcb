// The pedal view must not replay old audio after the circuit changes: changing a part value and
// playing again has to produce (and cache) a new, different sound.
const { open, report, fail } = require('./lib');
(async () => {
  const { b, pg, errs } = await open();
  await pg.evaluate(() => W.app.loadExternal(W.STARTERS.find((s) => s.name === 'Transistor booster').doc()));
  await pg.waitForTimeout(1000);
  // the sound for the current setting, once the pedal plays it
  const playUntilReady = async () => {
    await pg.evaluate(() => { W.showPedal(); W.pedalPlayback.setPrefetch(false); document.querySelector('#pv-play').click(); });
    await pg.waitForFunction(() => { const e = W.pedalPlayback._entry(); return e && e.wet && W.pedalPlayback.state().hearing === 'pedal'; }, null, { timeout: 180000 });
    return pg.evaluate(() => W.dsp.rms(W.pedalPlayback._entry().wet));
  };
  const before = await playUntilReady();
  await pg.evaluate(() => { document.querySelector('#pv-play').click(); document.querySelector('[data-pv="inside"]').click(); });
  // change R3 (collector resistor) from 4k7 to 1k: lower gain, so a quieter output
  await pg.evaluate(() => { const p = W.app.doc.parts.find((q) => q.name === 'R3'); p.props.value = '1k'; W.app.redraw(); });
  const after = await playUntilReady();
  const n = await pg.evaluate(() => W.__pvCache().size);
  console.log('sound before:', before.toFixed(4), 'after:', after.toFixed(4), 'cached settings:', n);
  if (n < 2) fail('changing R3 did not produce a new render');
  else if (Math.abs(after - before) / before < 0.05) fail('the new render sounds the same as the old one (stale audio?)');
  await pg.evaluate(() => document.querySelector('#pv-play').click());
  report(errs);
  await b.close();
})();
