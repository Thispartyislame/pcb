const { chromium } = require('playwright');
const log = (...a) => console.log(...a);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 }, permissions: ['microphone'] });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', e => errs.push('PAGEERR ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 200)); }); pg.on('dialog', d => { errs.push('DIALOG ' + d.message()); d.accept(); });
  await pg.goto(require('./lib').APP);
  await pg.waitForFunction(() => /ready/.test(document.querySelector('#engine').textContent), null, { timeout: 60000 });
  await pg.waitForTimeout(500);
  log('home visible at start:', await pg.evaluate(() => { const h = document.querySelector('#home'); return !!h && !h.hidden; }), '| cards', await pg.$$eval('.home-card', e => e.length));
  await pg.screenshot({ path: require('path').join(require('./lib').OUT, 'home.png') });
  await pg.click('[data-h="play"]'); await pg.waitForTimeout(300);
  log('gallery items:', await pg.$$eval('.gal-item', e => e.map(x => x.querySelector('b').textContent).join(' | ')));
  await pg.screenshot({ path: require('path').join(require('./lib').OUT, 'gallery.png') });
  await pg.click('.gal-item[data-g="3"]'); await pg.waitForTimeout(800);
  log('pedal view:', await pg.evaluate(() => ({ visible: !document.querySelector('#pedalview').hidden, name: document.querySelector('.pv-top b').textContent, knobs: document.querySelectorAll('#pv-pedal [data-knob]').length, foot: !!document.querySelector('#pv-pedal [data-foot]') })));
  const t = Date.now(); await pg.click('#pv-play');
  await pg.waitForFunction(() => /Stop/.test(document.querySelector('#pv-play').textContent) || document.querySelector('#pv-msg').classList.contains('bad'), null, { timeout: 300000 });
  log('pedal play after', ((Date.now() - t) / 1000).toFixed(1), 's:', await pg.textContent('#pv-msg'), '| button', await pg.textContent('#pv-play'));
  await pg.click('#pv-pedal [data-foot]'); await pg.waitForTimeout(200);
  log('footswitch ->', await pg.textContent('#pv-msg'));
  await pg.click('#pv-pedal [data-foot]'); await pg.waitForTimeout(200);
  log('footswitch ->', await pg.textContent('#pv-msg'));
  await pg.screenshot({ path: require('path').join(require('./lib').OUT, 'pedal.png') });
  // pedal with knobs: Green overdrive; wheel a knob
  await pg.click('[data-pv="home"]'); await pg.click('[data-h="play"]'); await pg.click('.gal-item[data-g="0"]'); await pg.waitForTimeout(600);
  const k = await pg.$('#pv-pedal [data-knob]'); const before = await pg.evaluate(() => W.app.doc.parts.filter(p => p.type === 'pot').map(p => p.props.pos).join(','));
  const kb = await k.boundingBox(); await pg.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2); await pg.mouse.wheel(0, -300); await pg.waitForTimeout(200);
  log('knob wheel:', before, '->', await pg.evaluate(() => W.app.doc.parts.filter(p => p.type === 'pot').map(p => p.props.pos).join(',')));
  await pg.click('[data-pv="inside"]'); await pg.waitForTimeout(2500);
  log('look inside -> workbench, doc', await pg.evaluate(() => W.app.doc.name), await pg.textContent('#status-msg'));
  // Hear it panel render
  await pg.selectOption('#au-src', 'chug'); await pg.selectOption('#au-q', { index: 0 }).catch(() => {});
  log('au-q', await pg.$eval('#au-q', e => e.value + ' of ' + [...e.options].map(o => o.value)), 'amps', await pg.$eval('#au-amp', e => [...e.options].map(o => o.value).join(',')));
  const t2 = Date.now(); await pg.click('#au-render');
  await pg.waitForFunction(() => !document.querySelector('#au-render').disabled && document.querySelector('#au-prog').hidden, null, { timeout: 300000 }).catch(e => log('render wait', e.message.slice(0, 60)));
  log('hear it render', ((Date.now() - t2) / 1000).toFixed(1), 's:', await pg.textContent('#au-msg'), await pg.evaluate(() => { const S = W.audioState; return S.result ? { n: S.result.length, finite: S.result.every(Number.isFinite), rms: W.dsp.rms(S.result) } : null; }));
  await pg.click('#au-play').catch(e => log('play', e.message.slice(0, 80))); await pg.waitForTimeout(500); await pg.click('#au-dry').catch(() => {}); await pg.waitForTimeout(300); await pg.click('#au-stop').catch(() => {});
  const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 5000 }).catch(() => null), pg.click('#au-wav').catch(() => {})]);
  log('wav download:', d && d.suggestedFilename());
  // guitar dialog with fake device
  await pg.click('#au-guitar').catch(e => log('au-guitar', e.message.slice(0, 80))); await pg.waitForTimeout(800);
  log('guitar dialog:', await pg.evaluate(() => !document.querySelector('#modal').hidden && document.querySelector('#modal-body').innerText.slice(0, 200).replace(/\s+/g, ' ')));
  if (await pg.$('#lv-connect')) { await pg.click('#lv-connect'); await pg.waitForTimeout(1500); log('after connect:', await pg.textContent('#lv-msg').catch(() => ''), '| devices', await pg.$$eval('#lv-dev option', e => e.length).catch(() => 0)); }
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; });
  // home "learn" button, "design", untick home-start
  await pg.evaluate(() => W.showHome()); await pg.click('[data-h="learn"]'); await pg.waitForTimeout(300);
  log('learn -> tutorials list items:', await pg.$$eval('[data-tut]', e => e.length));
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; W.showHome(); });
  await pg.uncheck('#home-start'); log('homeAtStart stored:', await pg.evaluate(() => localStorage.getItem('wamplame.homeAtStart')));
  // theme toggle and graphs smoke
  require('./lib').report(errs);
  await b.close();
})();
