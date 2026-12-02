// Runs every test in turn and prints PASS/FAIL. Exit code 1 if anything failed.
// Usage: node tests/run-all.js            (all)
//        node tests/run-all.js data ui    (some)
const { spawnSync } = require('child_process');
const path = require('path');
const ALL = ['data', 'roundtrip', 'stability', 'start-state', 'starters-clean', 'ui', 'knobs', 'clip', 'pedal', 'pedal-ui', 'pedal-cache', 'pedal-playback', 'pedal-engine', 'audio'];
const pick = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
let bad = 0;
for (const t of pick) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, t + '.js')], { encoding: 'utf8', timeout: 30 * 60 * 1000 });
  const ok = r.status === 0;
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${t.padEnd(12)} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (!ok) console.log((r.stdout || '').split('\n').filter((l) => /FAIL|PAGEERR|CONSOLE|Error/.test(l)).slice(0, 20).map((l) => '      ' + l).join('\n') || ('      ' + (r.stderr || '').slice(0, 800)));
}
console.log(bad ? `${bad} test file(s) failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
