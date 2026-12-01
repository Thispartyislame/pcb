// Shared helpers for the browser tests: open the app in headless Chromium and wait for the simulator.
const { chromium } = require('playwright');
const path = require('path');
const url = require('url');
const fs = require('fs');

exports.APP = process.env.APP || url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
exports.OUT = path.join(__dirname, 'out');
fs.mkdirSync(exports.OUT, { recursive: true });

exports.open = async (opts = {}) => {
  const b = await chromium.launch({ args: opts.args || ['--autoplay-policy=no-user-gesture-required'] });
  const pg = await b.newPage({ viewport: { width: 1500, height: 950 } });
  // the home screen covers the workbench; workbench tests skip it
  if (!opts.home) await pg.addInitScript(() => { try { localStorage.setItem('wamplame.homeAtStart', '0'); } catch {} });
  const errs = [];
  pg.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE.error ' + m.text().slice(0, 300)); });
  pg.on('dialog', (d) => d.accept());
  await pg.goto(exports.APP);
  await pg.waitForFunction(() => /ready/.test(document.querySelector('#engine').textContent), null, { timeout: 90000 });
  await pg.waitForTimeout(800);
  return { b, pg, errs };
};

// print page errors; any error fails the test
exports.report = (errs) => {
  console.log(errs.join('\n') || 'no page errors');
  if (errs.length) process.exitCode = 1;
};
exports.fail = (msg) => { console.log('FAIL ' + msg); process.exitCode = 1; };
