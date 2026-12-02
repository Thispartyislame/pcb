// Renders start from the circuit's resting state (.op), with 'uic', instead of letting ngspice
// solve its own transient operating point, which can fail where .op works ("gmin stepping
// failed"; the render then starts near 0 V and drifts for about a second while VREF charges).
//  - the first chunk is run with 'uic', an .ic for every node (internal ones too) and coil currents
//  - fixture: a germanium rectifier biased at VREF (an earlier octave design); its drawing nets
//    start within 20 mV of the .op value and the output has no start thump
//  - every drawing net starts within 20 mV of its .op value, and the output has no start thump
//  - a high-gain pedal has no thump at the start; LFOs (chorus, phaser) still start by themselves
const { open, report, fail } = require('./lib');
const fixture = require('./fixtures/ge-rectifier-vref.json');
(async () => {
  const { b, pg, errs } = await open();
  const r = await pg.evaluate(async (fx) => {
    const out = {};
    const opOf = async (doc) => { const pre = W.build(doc); const op = await W.sim.run(pre.netlist); const v = {}; for (const d of op.result.data) { const m = d.name.match(/^v\((.+)\)$/i); if (m) v[m[1].toLowerCase()] = d.values[0]; } return { v, real: new Set(pre.conn.nets.map((x) => x.name.toLowerCase())) }; };
    const kick = (y, n) => { const t = y.slice(Math.floor(y.length / 2)); let m = 0; for (const v of t) m += v / t.length; let k = 0; for (let i = 0; i < n; i++) k = Math.max(k, Math.abs(y[i] - m)); let sw = 0; for (const v of t) sw = Math.max(sw, Math.abs(v - m)); return { kick: k, swing: sw }; };
    // what ngspice's own transient operating point does with this circuit (for the record)
    {
      // as renders did before: the .op state nudged by 1 mV given as .ic, without uic
      const { v, real } = await opOf(fx);
      let k = 0; const ic = Object.entries(v).filter(([n]) => real.has(n) && n !== '0' && !/vp|vrail|^in$/.test(n)).map(([n, x]) => `v(${n})=${(x + (k++ % 2 ? 1e-3 : -1e-3)).toPrecision(9)}`);
      const bld = W.build(fx, '.tran 4.16667e-5 0.01 0 4.16667e-5', { inputPwl: '0 0 0.01 0', interp: true, ic: '.ic ' + ic.join(' ') });
      const rr = await W.sim.run(bld.netlist);
      const vr = rr.result && rr.result.data.find((d) => /^v\(t_vref\)$/i.test(d.name));
      out.oldWay = { ran: !!rr.result, err: (rr.errors || []).join(' ').slice(0, 160), vrefStart: vr ? vr.values[1] : null, vrefOp: v.t_vref };
    }
    {
      const { v, real } = await opOf(fx);
      const rr = await W.renderCircuit(fx, new Float32Array(48000 * 0.3), 'fast', () => {}, () => false, { allNodes: true });
      let worst = ['', 0];
      for (const [k, y] of Object.entries(rr.nodes)) if (real.has(k) && v[k] != null) for (const i of [0, 5, 50]) { const e = Math.abs(y[i] - v[k]); if (e > worst[1]) worst = [k + '@' + i, e]; }
      out.fixture = { worstNet: worst[0], worstErr: worst[1], ...kick(rr.out, 2400) };
    }
    // the first chunk's netlist: uic, every node (internal ones too) and every coil current from the .op
    {
      const run = W.sim.run, seen = [];
      W.sim.run = (net) => { if (/^\.tran/im.test(net)) seen.push(net); return run(net); };
      const doc = W.STARTERS.find((s) => s.name.startsWith('Dual-peak')).doc();
      try { await W.renderCircuit(doc, new Float32Array(2400), 'fast', () => {}, () => false); } finally { W.sim.run = run; }
      const f = seen[0] || '';
      out.firstChunk = { uic: /^\.tran.*\buic\b/im.test(f), internalIc: /^\.ic .*v\(x[^)]*\.[^)]*\)=/im.test(f), coilIc: (f.match(/^L\S+ .* IC=/gim) || []).length };
    }
    for (const [nm, secs] of [['Dual-peak', 0.4], ['Chorus', 1.5], ['Four-stage', 1.5]]) {
      const doc = W.STARTERS.find((s) => s.name.startsWith(nm)).doc();
      out[nm] = kick(await W.renderCircuit(doc, new Float32Array(Math.round(48000 * secs)), 'fast', () => {}, () => false), 2400);
    }
    return out;
  }, fixture);
  console.log(JSON.stringify(r, null, 1));
  if (!r.firstChunk.uic || !r.firstChunk.internalIc || r.firstChunk.coilIc < 2) fail('the first chunk does not start from the full .op state with uic: ' + JSON.stringify(r.firstChunk));
  if (!(r.fixture.worstErr < 0.02)) fail(`render did not start at the resting state: ${r.fixture.worstNet} off by ${r.fixture.worstErr.toFixed(3)} V`);
  if (!(r.fixture.kick < 0.01)) fail('start thump on the rectifier fixture: ' + r.fixture.kick.toFixed(4));
  if (!(r['Dual-peak'].kick < 0.01)) fail('start thump on the dual-peak: ' + r['Dual-peak'].kick.toFixed(4) + ' V');
  if (!(r['Chorus'].kick < 0.02)) fail('start thump on the chorus: ' + r['Chorus'].kick.toFixed(4) + ' V');
  for (const nm of ['Chorus', 'Four-stage']) if (!(r[nm].swing > 0.001)) fail(nm + ': the LFO did not start (no movement with no input)');
  report(errs);
  await b.close();
})();
