// Pedal-view playback engine:
//  - with the footswitch on, nothing plays until the circuit has been simulated (no bypassed guitar
//    while it loads); the loading state is reported (phase, progress, ETA)
//  - a knob change keeps the previous setting playing (not the dry guitar) while the new one renders
//  - the footswitch off plays the guitar straight into the amp at once, on purpose
//  - neighbouring knob settings are pre-rendered, so a one-notch turn is instant
//  - your own cabinet IR (.wav): bad files get a friendly message; a good one changes the cabinet
//    key, the pedal's sound and Hear it, is remembered, and the built-in cabinet comes back
const { open, report, fail, OUT } = require('./lib');
const fs = require('fs'), path = require('path');
const SHOTS = [OUT, process.env.SHOTS].filter(Boolean);

// a cabinet-like impulse response as a WAV file (stereo 16-bit 44.1 kHz or mono float 48 kHz)
function irWav(rate, bits, chans) {
  const n = Math.round(rate * 0.25), chs = [];
  for (let c = 0; c < chans; c++) {
    const h = new Float64Array(n); let s = 11 + c, lp = 0, lp2 = 0, last = 0;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    for (let i = 0; i < n; i++) { const t = i / rate, x = (i < 3 ? 1 : 0) + 0.3 * rnd() * Math.exp(-t / 0.004); lp += 0.2 * (x - lp); lp2 += 0.2 * (lp - lp2); h[i] = (lp2 * 0.3 + lp2 - last) * Math.exp(-t / 0.03); last = lp2; }
    chs.push(h);
  }
  const pk = Math.max(...chs.map((c) => Math.max(...Array.from(c, Math.abs)))), bps = bits / 8, data = n * chans * bps, b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(bits === 32 ? 3 : 1, 20); b.writeUInt16LE(chans, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * chans * bps, 28); b.writeUInt16LE(chans * bps, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(data, 40);
  let o = 44;
  for (let i = 0; i < n; i++) for (const c of chs) { const v = (c[i] / pk) * 0.9; if (bits === 32) b.writeFloatLE(v, o); else b.writeInt16LE(Math.round(v * 32767), o); o += bps; }
  return b;
}

(async () => {
  const f44 = path.join(OUT, 'test-cab-44k-stereo.wav'), f48 = path.join(OUT, 'test-cab-48k-float.wav'), bad = path.join(OUT, 'test-not-audio.wav');
  fs.writeFileSync(f44, irWav(44100, 16, 2)); fs.writeFileSync(f48, irWav(48000, 32, 1)); fs.writeFileSync(bad, 'this is not audio');
  const { b, pg, errs } = await open();
  await pg.evaluate(() => { localStorage.removeItem('wamplame.cabIR'); W.cab.clear(); });
  await pg.evaluate(() => W.app.loadExternal(W.STARTERS.find((s) => s.name.startsWith('Green overdrive')).doc()));
  await pg.waitForTimeout(800);
  // watch: any moment the bypassed guitar is audible while the footswitch is on is a failure
  await pg.evaluate(() => {
    W.showPedal(); W.pedalPlayback.setPrefetch(false);
    window.__st = []; window.__dryLeak = 0;
    W.pedalPlayback.onState((s) => __st.push(s));
    window.__iv = setInterval(() => { const pl = W.pedalPlayback._P.playing; if (pl && W.pedalPlayback._P.on && pl.b && pl.b.g.gain.value > 1e-3) __dryLeak++; }, 20);
    document.querySelector('#pv-play').click();
  });
  const t0 = Date.now();
  // the interface: the silent first wait is spelled out, with a progress bar
  await pg.waitForFunction(() => !document.querySelector('#pv-load').hidden && W.pedalPlayback.state().progress > 0.2, null, { timeout: 120000 });
  const wait = await pg.evaluate(() => ({ text: document.querySelector('#pv-load-text').textContent, eta: document.querySelector('#pv-load-eta').textContent, bar: document.querySelector('#pv-load-bar').style.width, kind: document.querySelector('#pv-load').dataset.kind }));
  console.log('loading line:', JSON.stringify(wait));
  if (!/^Simulating your pedal… \d+%/.test(wait.text) || wait.kind !== 'wait' || !(parseInt(wait.bar) > 0)) fail('the first wait is not shown as "Simulating your pedal… N%" with a bar');
  for (const d of SHOTS) await pg.screenshot({ path: path.join(d, 'pedal-loading.png') });
  await pg.waitForFunction(() => W.pedalPlayback.state().hearing === 'pedal', null, { timeout: 180000 });
  const first = await pg.evaluate(() => ({ leak: __dryLeak, phases: [...new Set(__st.map((s) => s.phase))], hearingBefore: [...new Set(__st.filter((s, i) => i < __st.findIndex((x) => x.hearing === 'pedal')).map((s) => s.hearing))], eta: __st.some((s) => s.phase === 'rendering' && s.etaSeconds > 0), prog: Math.max(...__st.filter((s) => s.phase === 'rendering').map((s) => s.progress)) }));
  console.log('first sound after', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(first));
  if (first.leak) fail('the bypassed guitar was audible before the first render with the footswitch on');
  if (first.hearingBefore.some((h) => h !== 'none')) fail('something played before the first render: ' + first.hearingBefore);
  if (!first.eta || !(first.prog > 0.5)) fail('no progress/ETA reported while rendering');
  // the 48 kHz version replaces the quick one
  await pg.waitForFunction(() => W.pedalPlayback.state().phase === 'playing' && W.pedalPlayback._entry() && W.pedalPlayback._entry().q === 'best', null, { timeout: 240000 });
  console.log('upgraded to 48 kHz after', ((Date.now() - t0) / 1000).toFixed(1), 's');

  // knob change to a setting not heard before: the previous setting keeps playing
  await pg.evaluate(() => { const p = W.app.doc.parts.find((q) => q.type === 'pot'); W.app.setKnob(p.id, 0.9); const g = document.querySelector(`#pv-pedal [data-knob="${p.id}"]`); g.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); });
  await pg.waitForFunction(() => W.pedalPlayback.state().phase === 'rendering', null, { timeout: 5000 });
  const mid = await pg.evaluate(() => ({ hearing: W.pedalPlayback.state().hearing, leak: __dryLeak, wetGain: W.pedalPlayback._P.playing.a.g.gain.value }));
  console.log('while the new setting renders:', JSON.stringify(mid));
  await pg.waitForFunction(() => /previous setting/.test(document.querySelector('#pv-load-text').textContent) && !document.querySelector('#pv-load').hidden, null, { timeout: 5000 }).catch(() => fail('"Playing the previous setting while the new one renders" not shown'));
  if (mid.hearing !== 'previous' || mid.leak || !(mid.wetGain > 0)) fail('a knob change did not keep the previous pedal sound playing');
  await pg.waitForFunction(() => W.pedalPlayback.state().hearing === 'pedal', null, { timeout: 180000 });

  // footswitch off: the dry guitar plays at once
  await pg.click('#pv-pedal [data-foot]'); await pg.waitForTimeout(150);
  const off = await pg.evaluate(() => ({ hearing: W.pedalPlayback.state().hearing, dry: W.pedalPlayback._P.playing.b.g.gain.value }));
  console.log('footswitch off:', JSON.stringify(off));
  if (off.hearing !== 'bypass' || !(off.dry > 0)) fail('footswitch off did not play the guitar straight into the amp');
  await pg.click('#pv-pedal [data-foot]'); await pg.waitForTimeout(100);

  // pre-rendering: a one-notch turn after the neighbours are ready plays at once
  await pg.evaluate(() => W.pedalPlayback.setPrefetch(true));
  await pg.evaluate(() => { const p = W.app.doc.parts.find((q) => q.type === 'pot'); const g = document.querySelector(`#pv-pedal [data-knob="${p.id}"]`); g.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
  await pg.waitForFunction(() => { const s = W.pedalPlayback.state(); return s.phase === 'playing' && s.prefetch && s.prefetch.done >= 2; }, null, { timeout: 300000 });
  const hit = await pg.evaluate(async () => {
    const p = W.app.doc.parts.find((q) => q.type === 'pot'), g = document.querySelector(`#pv-pedal [data-knob="${p.id}"]`), was = W.pedalPlayback._P.playing.wetKey;
    const n0 = W.__pvCache().size;
    g.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); // to 0.9: pre-rendered, never played
    await new Promise((r) => setTimeout(r, 250));
    return { pos: p.props.pos, newRender: W.__pvCache().size !== n0, hearing: W.pedalPlayback.state().hearing, swapped: W.pedalPlayback._P.playing.wetKey !== was, cached: W.__pvCache().size, mb: (W.pedalPlayback._P.bytes / 1e6).toFixed(1) };
  });
  console.log('one notch after pre-rendering:', JSON.stringify(hit));
  if (hit.hearing !== 'pedal' || !hit.swapped || hit.newRender) fail('a pre-rendered neighbouring setting was not used at once');

  // your own cabinet IR
  await pg.evaluate(() => W.pedalPlayback.setPrefetch(false));
  const loaded = () => pg.waitForFunction(() => !/^Reading/.test(document.querySelector('#au-msg').textContent), null, { timeout: 20000 });
  await pg.setInputFiles('#au-ir', bad); await loaded();
  const badMsg = await pg.textContent('#au-msg');
  console.log('bad file:', badMsg);
  if (!/couldn't be used/.test(badMsg) || (await pg.evaluate(() => W.cab.key())) !== 'designed') fail('a bad IR file was not refused with a message');
  const keyBefore = await pg.evaluate(() => W.pedalPlayback._entry().wetAmp);
  const rmsBefore = await pg.evaluate(() => W.dsp.rms(W.pedalPlayback._entry().wet));
  await pg.setInputFiles('#au-ir', f44);
  await pg.waitForFunction(() => W.cab.get().kind === 'file' && W.pedalPlayback._entry() && W.pedalPlayback._entry().wetAmp && W.pedalPlayback._entry().wetAmp.includes('ir:'), null, { timeout: 30000 });
  const withIR = await pg.evaluate(async () => {
    const e = W.pedalPlayback._entry(), AI = W.audioInternals, x = AI.makeClip('riff').slice(0, 48000).map((v) => v * 0.3);
    const u = await AI.runAmp('clean', x, 0, null, () => false, { room: false });
    W.cab.use('builtin'); const d = await AI.runAmp('clean', x, 0, null, () => false, { room: false }); W.cab.use('file');
    let diff = 0; for (let i = 0; i < u.length; i++) diff += (u[i] - d[i]) ** 2;
    return { cab: W.cab.get(), wetAmp: e.wetAmp, rms: W.dsp.rms(e.wet), loudDb: 20 * Math.log10(W.dsp.rms(u) / W.dsp.rms(d)), diffDb: 10 * Math.log10(diff / u.length) - 20 * Math.log10(W.dsp.rms(d)), finite: u.every(Number.isFinite), at44: W.dsp.cabIR(44100).length, hearMsg: document.querySelector('#au-msg').textContent, name: document.querySelector('#au-ir-name').textContent };
  });
  console.log('IR loaded:', JSON.stringify({ ...withIR, keyBefore, rmsBefore }));
  if (withIR.wetAmp === keyBefore) fail('the cabinet IR is not in the pedal view cache key');
  if (!(withIR.diffDb > -30)) fail('the cabinet IR did not change the sound');
  if (!withIR.finite || Math.abs(withIR.loudDb) > 6) fail('the cabinet IR loudness is far from the built-in cabinet: ' + withIR.loudDb.toFixed(1) + ' dB');
  const pvCab = await pg.evaluate(() => ({ sel: document.querySelector('#pv-cabsel').value, name: document.querySelector('#pv-ir-name').textContent }));
  console.log('pedal view cabinet control:', JSON.stringify(pvCab));
  if (pvCab.sel !== 'file' || !/test-cab-44k/.test(pvCab.name)) fail('the pedal view cabinet control does not follow the loaded IR');
  if (!/44\.1 kHz/.test(withIR.cab.note) || !/first channel/.test(withIR.cab.note)) fail('44.1 kHz stereo IR not reported as converted');
  // a 48 kHz float file, remembered after a reload, and back to the built-in cabinet
  await pg.evaluate(() => W.pedalPlayback.stop());
  await pg.setInputFiles('#au-ir', f48); await loaded();
  const k48 = await pg.evaluate(() => W.cab.key());
  console.log('48 kHz float file:', await pg.textContent('#au-msg'), k48);
  // a new start of the app. What was stored is put back before the page loads, because reloading a
  // file:// page in headless Chromium can drop localStorage written moments before (a real restart doesn't)
  const stored = await pg.evaluate(() => localStorage.getItem('wamplame.cabIR'));
  if (!stored) fail('the cabinet IR was not stored');
  await pg.addInitScript((v) => { if (v && !localStorage.getItem('wamplame.cabIR')) localStorage.setItem('wamplame.cabIR', v); }, stored);
  await pg.reload(); await pg.waitForFunction(() => /ready/.test(document.querySelector('#engine').textContent), null, { timeout: 90000 });
  const pg2 = pg;
  const after = await pg2.evaluate(() => ({ key: W.cab.key(), sel: document.querySelector('#au-cabsel').value, name: document.querySelector('#au-ir-name').textContent }));
  console.log('after reload:', JSON.stringify(after));
  if (after.key !== k48 || after.sel !== 'file') fail('the cabinet IR was not remembered');
  await pg2.selectOption('#au-cabsel', 'builtin');
  const back = await pg2.evaluate(() => ({ key: W.cab.key(), name: W.cab.name(), designed: W.dsp.cabIR(48000) === W.dsp.designedCabIR(48000) }));
  console.log('built-in again:', JSON.stringify(back));
  if (back.key !== 'designed' || !back.designed) fail('could not go back to the built-in cabinet');
  await pg2.evaluate(() => W.cab.clear());
  report(errs);
  await b.close();
})();
