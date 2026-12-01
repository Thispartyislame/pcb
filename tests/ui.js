const { open } = require('./lib'); const fs = require('fs');
const log = (...a) => console.log(...a);
(async () => {
  const { b, pg, errs } = await open();
  pg.on('download', d => log('  download:', d.suggestedFilename()));
  const box = async () => pg.locator('#canvas').boundingBox();
  const at = (wx, wy) => pg.evaluate(([x, y]) => { const v = W.app.view; return [v.tx + x * v.s, v.ty + y * v.s]; }, [wx, wy]);
  async function clickWorld(x, y, opts) { const bx = await box(); const [sx, sy] = await at(x, y); await pg.mouse.click(bx.x + sx, bx.y + sy, opts); }
  async function manualTutorial(i) {
    await pg.click('.menu-btn:has-text("Help")'); await pg.click('[data-cmd="tutorials"]'); await pg.click(`[data-tut="${i}"]`);
    await pg.click('#tut [data-tc="build"]'); await pg.waitForTimeout(300);
    const n = await pg.evaluate((i) => W.TUTORIALS[i].steps.length, i);
    let manualSteps = 0, stuck = [];
    for (let k = 0; k < n; k++) {
      const { ghosts, gw } = await pg.evaluate(([i, k]) => {
        const t = W.TUTORIALS[i]; const cur = W.tutorialStepDoc(t, k).doc, prev = k ? W.tutorialStepDoc(t, k - 1).doc : { parts: [], wires: [] };
        const names = new Set(t.steps[k].parts); const had = new Set(prev.wires.map(w => [w.x1, w.y1, w.x2, w.y2].join(',')));
        return { ghosts: cur.parts.filter(p => names.has(p.name)).map(p => [p.type, p.x, p.y, p.name]), gw: cur.wires.filter(w => !had.has([w.x1, w.y1, w.x2, w.y2].join(','))).map(w => [w.x1, w.y1, w.x2, w.y2]) };
      }, [i, k]);
      for (const [type, x, y] of ghosts) {
        await pg.click(`.pal-item[data-place="${type}"]`);
        await clickWorld(x + 10, y + 10); await pg.waitForTimeout(100);
      }
      for (const [x1, y1, x2, y2] of gw) {
        await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape');
        await pg.keyboard.press('w'); await clickWorld(x1, y1); await clickWorld(x2, y2); await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape');
        await pg.waitForTimeout(80);
      }
      await pg.waitForTimeout(200);
      const txt = await pg.textContent('#tut');
      const nextDisabled = await pg.isDisabled('#tut [data-tc="next"]');
      if (ghosts.length || gw.length) { if (!nextDisabled && /Nicely done/.test(txt)) manualSteps++; else { stuck.push(k + 1); if (await pg.$('#tut [data-tc="forme"]')) await pg.click('#tut [data-tc="forme"]'); await pg.waitForTimeout(200); } }
      await pg.click('#tut [data-tc="next"]'); await pg.waitForTimeout(350);
    }
    const end = await pg.textContent('#tut h3');
    await pg.click('#run'); await pg.waitForTimeout(2500);
    const issues = await pg.evaluate(() => W.app.issues.filter(i => i.level !== 'info').map(i => i.text));
    const full = await pg.evaluate((i) => { const t = W.TUTORIALS[i]; const s = W.STARTERS.find(s => s.name === t.starter).doc(); const d = W.app.doc; return { parts: d.parts.length + '/' + s.parts.length, wires: d.wires.length + '/' + s.wires.length }; }, i);
    log(`tutorial ${i}: ${n} steps, done by hand ${manualSteps}, needed "do for me" at steps [${stuck}] | end: ${end} | ${JSON.stringify(full)} | issues after run: ${JSON.stringify(issues)}`);
    await pg.click('#tut [data-tc="close"]').catch(() => {});
  }
  await manualTutorial(0);
  await manualTutorial(3);
  // "do this step for me" through a whole lesson + Back
  {
    await pg.click('.menu-btn:has-text("Help")'); await pg.click('[data-cmd="tutorials"]'); await pg.click('[data-tut="6"]'); await pg.click('#tut [data-tc="build"]');
    let steps = 0;
    for (let k = 0; k < 20; k++) {
      if (/You built it/.test(await pg.textContent('#tut h3'))) break;
      if (await pg.$('#tut [data-tc="forme"]')) await pg.click('#tut [data-tc="forme"]');
      await pg.waitForTimeout(150);
      if (k === 2) { await pg.click('#tut [data-tc="back"]'); await pg.waitForTimeout(150); log('  back from step 3 ->', await pg.textContent('#tut h3'), 'parts', await pg.evaluate(() => W.app.doc.parts.length)); if (await pg.$('#tut [data-tc="forme"]')) await pg.click('#tut [data-tc="forme"]'); }
      if (await pg.isDisabled('#tut [data-tc="next"]')) { log('  next disabled at', k, await pg.textContent('#tut h3')); break; }
      await pg.click('#tut [data-tc="next"]'); steps++; await pg.waitForTimeout(250);
    }
    await pg.click('#run'); await pg.waitForTimeout(4000);
    log('tutorial 6 via "do for me":', await pg.textContent('#tut h3'), steps, 'clicks; issues', JSON.stringify(await pg.evaluate(() => W.app.issues.filter(i => i.level !== 'info').map(i => i.text))), 'parts', await pg.evaluate(() => W.app.doc.parts.length));
    await pg.click('#tut [data-tc="close"]');
  }
  // "Just show me" mode on tutorial 1
  {
    await pg.click('.menu-btn:has-text("Help")'); await pg.click('[data-cmd="tutorials"]'); await pg.click('[data-tut="1"]'); await pg.click('#tut [data-tc="show"]');
    for (let k = 0; k < 20; k++) { if (/You built it/.test(await pg.textContent('#tut h3'))) break; await pg.click('#tut [data-tc="next"]'); await pg.waitForTimeout(150); }
    log('tutorial 1 show mode end:', await pg.textContent('#tut h3'), 'parts', await pg.evaluate(() => W.app.doc.parts.length));
    await pg.click('#tut [data-tc="close"]');
  }
  // starter buttons via UI
  {
    await pg.click('.menu-btn:has-text("File")'); await pg.click('[data-cmd="starters"]'); await pg.waitForTimeout(300);
    const cards = await pg.$$eval('#modal [data-example]', e => e.length);
    log('starter picker cards:', cards);
    await pg.click('#modal [data-example="3"]'); await pg.waitForTimeout(2500);
    log('starter 3 loaded:', await pg.evaluate(() => W.app.doc.name), await pg.textContent('#status-msg'));
  }
  // exports via menus
  for (const cmd of ['bom', 'exportKicad', 'exportSpice', 'stripboard', 'breadboard', 'netlist']) {
    await pg.click('.menu-btn:has-text("Export")').catch(() => {});
    const el = await pg.$(`.menu.open [data-cmd="${cmd}"]`) || await pg.$(`[data-cmd="${cmd}"]`);
    if (cmd === 'netlist') { await pg.keyboard.press('Escape'); await pg.click('.menu-btn:has-text("File")'); }
    await pg.click(`.menu.open [data-cmd="${cmd}"]`).catch(async (e) => { log('  menu click failed', cmd, e.message.slice(0, 80)); });
    await pg.waitForTimeout(600);
    const m = await pg.evaluate(() => !document.querySelector('#modal').hidden ? document.querySelector('#modal-body').innerText.slice(0, 160).replace(/\s+/g, ' ') : '(no modal)');
    log(`export ${cmd}:`, m);
    if (cmd === 'bom') { const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 3000 }).catch(() => null), pg.click('#bom-csv')]); if (d) { const p = await d.path(); log('  csv lines', fs.readFileSync(p, 'utf8').split('\r\n').length); } }
    if (cmd === 'stripboard' || cmd === 'breadboard') log('  layout check text:', await pg.evaluate(() => (document.querySelector('#modal-body').innerText.match(/(check|Check)[^\n]*/) || [''])[0]));
    await pg.keyboard.press('Escape'); await pg.evaluate(() => { document.querySelector('#modal').hidden = true; document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open')); });
  }
  // print view
  await pg.evaluate(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  await pg.click('.menu-btn:has-text("Export")'); await pg.click('.menu.open [data-cmd="printSchematic"]'); await pg.waitForTimeout(400);
  log('print:', await pg.evaluate(() => ({ printed: window.__printed, printing: document.body.classList.contains('printing'), parts: document.querySelectorAll('#print .pr-svg .part, #print .pr-svg g').length, bomRows: document.querySelectorAll('#print .pr-bom tr').length, svgLen: document.querySelector('#print').innerHTML.length })));
  await pg.emulateMedia({ media: 'print' }); await pg.screenshot({ path: require('path').join(require('./lib').OUT, 'print.png') }); await pg.emulateMedia({ media: 'screen' });
  await pg.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  // calculators UI
  await pg.keyboard.press('Escape'); await pg.click('#canvas', { position: { x: 5, y: 5 } }).catch(() => {});
  await pg.keyboard.press('c'); await pg.waitForTimeout(300);
  const calcs = await pg.$$eval('[data-calc]', e => e.map(x => x.dataset.calc));
  const calcOut = [];
  for (const c of calcs) { await pg.click(`[data-calc="${c}"]`); await pg.waitForTimeout(60); const rows = await pg.$$eval('#calc-res tr', e => e.map(r => r.innerText.replace(/\s+/g, ' '))); calcOut.push(`${c}: ${rows.length} rows${rows.some(r => /—|NaN|Infinity|undefined/.test(r)) ? ' BAD ' + rows.join(' | ') : ''}`); }
  log('calculators in UI:', calcs.length, '\n  ' + calcOut.join('\n  '));
  // edge inputs: blank / zero / negative
  const edge = await pg.evaluate(() => W.CALCS.map(c => { const out = []; for (const val of ['', '0', '-1', 'abc']) { const raw = Object.fromEntries(c.inputs.map(([k, , d]) => [k, d])); raw[c.inputs[0][0]] = val; try { const rows = c.run(W.calcValues(c, raw)); const s = rows.map(r => W.calcFormat(r)).join(','); if (/NaN|Infinity|undefined/.test(s)) out.push(`${JSON.stringify(val)}->${s}`); } catch (e) { out.push(`${JSON.stringify(val)} THROW ${e.message}`); } } return out.length ? c.id + ': ' + out.join(' ; ') : null; }).filter(Boolean));
  log('calc edge-case oddities:', JSON.stringify(edge, null, 1));
  // apply-to-part
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; });
  // help
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; });
  await pg.keyboard.press('?'); await pg.waitForTimeout(200); log('? shortcuts modal:', await pg.evaluate(() => !document.querySelector('#modal').hidden && document.querySelector('#modal-body').innerText.slice(0, 80).replace(/\s+/g, ' ')));
  await pg.evaluate(() => { document.querySelector('#modal').hidden = true; });
  for (const cmd of ['quickstart', 'reference']) { await pg.click('.menu-btn:has-text("Help")'); await pg.click(`.menu.open [data-cmd="${cmd}"]`); await pg.waitForTimeout(200); log(`help ${cmd}:`, await pg.evaluate(() => document.querySelector('#modal-body').innerText.length), 'chars'); await pg.evaluate(() => { document.querySelector('#modal').hidden = true; }); }
  await pg.click('.menu-btn:has-text("Help")'); await pg.click('.menu.open [data-cmd="tour"]'); await pg.waitForTimeout(200);
  const tour = []; for (let i = 0; i < 30; i++) { const t = await pg.$('#tour-tip b'); if (!t) break; tour.push(await t.textContent()); const nx = await pg.$('#tour-tip [data-t="next"]'); if (!nx) break; await nx.click(); await pg.waitForTimeout(80); }
  log('tour steps:', tour.length, tour.join(' / ').slice(0, 300));
  if (await pg.$('#tour-tip [data-t="end"]')) await pg.click('#tour-tip [data-t="end"]');
  const untitled = await pg.$$eval('button, select, input', els => els.filter(e => e.offsetParent && !e.title && !e.closest('#modal') && !e.closest('.menu-list') && !/^(File|Edit|Export|Tools|View|Help)$/.test(e.textContent.trim())).map(e => e.id || e.dataset.cmd || e.textContent.trim().slice(0, 20)));
  log('visible controls without tooltip:', untitled.length, untitled.slice(0, 20));
  // compare (short)
  await pg.click('.hdr-btn[data-cmd="compare"]'); await pg.waitForTimeout(300);
  await pg.selectOption('#cmp-starter', '3').catch(e => log('cmp-starter', e.message.slice(0, 80)));
  await pg.selectOption('#cmp-src', 'chug'); await pg.selectOption('#cmp-q', { index: 0 }).catch(() => {});
  log('compare slots:', await pg.$$eval('.cmp-slot', e => e.length), 'q', await pg.$eval('#cmp-q', e => e.value));
  const t = Date.now(); await pg.click('#cmp-render');
  await pg.waitForFunction(() => !W.compareState.busy, null, { timeout: 600000 });
  log('compare render', ((Date.now() - t) / 1000).toFixed(1) + 's', await pg.textContent('#cmp-msg'), await pg.evaluate(() => W.compareState.slots.map(s => s.out ? s.out.length + ' samples, finite ' + s.out.every(Number.isFinite) : 'no out ' + s.err)));
  await pg.click('#cmp-play'); await pg.waitForTimeout(800); await pg.keyboard.press('2'); await pg.waitForTimeout(300);
  log('compare sel', await pg.evaluate(() => W.compareState.sel));
  await pg.click('#cmp-stop');
  for (const tab of ['spectrum', 'spectrogram', 'response', 'harmonics']) { const el = await pg.$(`[data-tab="${tab}"]`) || await pg.$(`[data-panel="${tab}"]`); if (el) { await el.click(); await pg.waitForTimeout(500); } else log('no tab', tab); }
  await pg.screenshot({ path: require('path').join(require('./lib').OUT, 'cmp.png') });
  require('./lib').report(errs);
  await b.close();
})();
