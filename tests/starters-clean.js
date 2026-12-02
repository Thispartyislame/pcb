// Every starter's knobs, measured: pedals that should be clean stay clean (boosters, the octave with
// Blend down, modulation pedals, the phaser even with a hot 0.4 V input), Level/Volume knobs go
// quiet at 0 and get louder as they turn up (a pot wired backwards fails), and every knob actually
// changes something you can hear or see (no dead knobs). A knob counts as alive if, between 0 and
// 100% with the others as drawn, a steady test note changes (level or harmonics), the frequency
// response changes, an LFO net changes speed or swing, or a DC voltage moves (e.g. a delay's Time).
const { open, report, fail } = require('./lib');

// THD limits (percent) at the starter's default settings with a 0.1 V test note, plus extra cases
const CLEAN = {
  'Transistor booster': 1,
  'JFET booster': 6, // a JFET's square law gives mostly 2nd harmonic: "warm", not dirty
  'Treble booster': 8,
  Chorus: 1,
  'Echo delay': 1,
  'Four-stage phaser': 1,
};
const CASES = [
  // [starter, knob settings, input level V, max THD %, why]
  ['Octave up', { Gain: 0, Blend: 0 }, 0.1, 1, 'Blend down is the clean signal'],
  ['Octave up', { Blend: 0 }, 0.1, 1, 'Blend down is the clean signal, even with the Gain as drawn'],
  ['Op-amp distortion (hard clipping)', { Gain: 0 }, 0.1, 1, 'Gain at 0 is a gain of 1: no clipping'],
  ['Four-stage phaser', {}, 0.4, 2, 'a hot pickup (0.4 V) must not make the JFETs distort'],
];

(async () => {
  const { b, pg, errs } = await open();
  pg.setDefaultTimeout(1800000);
  const res = await pg.evaluate(async ({ CLEAN, CASES }) => {
    const setKnobs = (d, k) => { for (const p of d.parts) if (p.type === 'pot' && p.props.knobName in k) p.props.pos = k[p.props.knobName]; return d; };
    // steady note: level, harmonics, and the clip report
    async function tone(d, level = 0.1, f0 = 220) {
      const inP = d.parts.find((p) => p.type === 'input'); inP.props.level = String(level); inP.props.freq = String(f0);
      const N = 200, per = 1 / f0, P = 4, t0 = 12 * per, step = per / N;
      const tr = W.build(d, `.tran ${W.spiceNum(step)} ${W.spiceNum(t0 + P * per)} ${W.spiceNum(t0)} ${W.spiceNum(step)}`, { interp: true });
      if (!tr.netlist) return { error: tr.issues.map((i) => i.text).join(' | ') };
      const r = await W.sim.run(tr.netlist); if (!r.result) return { error: String(r.errors) };
      const vec = (n) => Array.from((r.result.data.find((x) => x.name.toLowerCase() === n) || { values: [] }).values);
      const y = vec(`v(${tr.ctx.outputNet})`), x = vec(`v(${tr.ctx.inputNet})`), M = y.length - 1;
      const dft = (s, k) => { let m = 0; for (let i = 0; i < M; i++) m += s[i]; m /= M; let re = 0, im = 0; for (let i = 0; i < M; i++) { const a = 2 * Math.PI * k * i / M; re += (s[i] - m) * Math.cos(a); im += (s[i] - m) * Math.sin(a); } return 2 * Math.hypot(re, im) / M; };
      const H = []; for (let h = 1; h <= 6; h++) H.push(dft(y, h * P));
      const X = dft(x, P), tot = Math.sqrt(H.slice(1).reduce((a, v) => a + v * v, 0));
      const cr = W.clipReport && W.clipReport(d, tr, r.result);
      return { gainDb: 20 * Math.log10((H[0] + tot) / X + 1e-12), thd: 100 * tot / Math.hypot(H[0], tot), harm: H.map((h) => 20 * Math.log10(h / X + 1e-12)), clip: cr ? cr.parts.filter((p) => p.status === 'clip' && !p.byDesign && /opamp|bjt|jfet|mos/.test(p.kind)).map((p) => p.name) : [] };
    }
    const FR = [100, 300, 1000, 3000, 6000];
    async function ac(d) {
      const tr = W.build(d, '.ac dec 20 50 10k'); if (!tr.netlist) return null;
      const r = await W.sim.run(tr.netlist); if (!r.result) return null;
      const g = (n) => r.result.data.find((x) => x.name.toLowerCase() === n);
      const f = g('frequency').values, vo = g(`v(${tr.ctx.outputNet})`).values, vi = g(`v(${tr.ctx.inputNet})`).values;
      const mag = (z) => (typeof z === 'object' ? Math.hypot(z.real, z.img) : Math.abs(z));
      return FR.map((F) => { let k = 0; for (let i = 0; i < f.length; i++) if (Math.abs(Math.log(mag(f[i]) / F)) < Math.abs(Math.log(mag(f[k]) / F))) k = i; return 20 * Math.log10(mag(vo[k]) / (mag(vi[k]) || 1e-12) + 1e-12); });
    }
    // slow nets (LFO, CV, GATE tags) and every DC voltage, over 1.5 s with no input. Rendered like the
    // audio (which nudges the start state so oscillators start), not as a plain .tran.
    async function slow(d) {
      const secs = 1.8, res = await W.renderCircuit(d, new Float32Array(48000 * secs), 'fast', () => {}, () => false, { allNodes: true });
      if (!res || !res.nodes) return null;
      const c = W.connect(d), out = {};
      for (const n of c.nets) {
        const v = res.nodes[n.name.toLowerCase()]; if (!v) continue;
        const a0 = Math.round(v.length * 0.3 / secs); let mn = Infinity, mx = -Infinity, m = 0, sl = 0;
        for (let i = a0; i < v.length; i++) { mn = Math.min(mn, v[i]); mx = Math.max(mx, v[i]); m += v[i]; if (i > a0) sl += Math.abs(v[i] - v[i - 1]); }
        out[n.name] = { mean: m / (v.length - a0), pp: mx - mn, slope: sl, lfo: [...n.tags].some((t) => /LFO|CV|GATE/i.test(t)) };
      }
      return out;
    }
    const rows = [];
    for (const s of W.STARTERS) {
      const row = { name: s.name, knobs: [] };
      const def = await tone(s.doc());
      if (def.error) { row.error = def.error; rows.push(row); continue; }
      row.def = def;
      if (CLEAN[s.name] != null) row.clean = { max: CLEAN[s.name], thd: def.thd, clip: def.clip };
      const knobs = s.doc().parts.filter((p) => p.type === 'pot' && p.props.knobName).map((p) => p.props.knobName);
      for (const k of knobs) {
        const lo = setKnobs(s.doc(), { [k]: 0 }), hi = setKnobs(s.doc(), { [k]: 1 });
        const a = await tone(lo), z = await tone(hi), kr = { knob: k, lo: a.gainDb, hi: z.gainDb, thdLo: a.thd, thdHi: z.thd };
        // modulation knobs are judged by their LFO first (a steady note through a sweeping effect
        // changes from moment to moment anyway)
        if (/rate|speed|depth/i.test(k)) {
          const A = await slow(setKnobs(s.doc(), { [k]: 0 })), Z = await slow(setKnobs(s.doc(), { [k]: 1 }));
          const rel = (p, q) => Math.abs(p - q) / Math.max(Math.abs(p), Math.abs(q), 1e-9);
          if (A && Z) for (const n in A) if (Z[n] && A[n].lfo && (rel(A[n].slope, Z[n].slope) > 0.1 || rel(A[n].pp, Z[n].pp) > 0.1)) {
            // speed: total movement per volt of swing (a triangle moves 2 x swing per cycle)
            const sp = (q) => (q.pp > 1e-3 ? q.slope / (2 * q.pp * 1.5) : 0);
            kr.lfo = { net: n, swing0: A[n].pp, swing1: Z[n].pp, hz0: sp(A[n]), hz1: sp(Z[n]) };
            kr.alive = `LFO on ${n}: ${sp(A[n]).toFixed(2)} Hz, ${A[n].pp.toFixed(2)} V swing -> ${sp(Z[n]).toFixed(2)} Hz, ${Z[n].pp.toFixed(2)} V`; break;
          }
          if (!kr.alive) kr.lfoDead = true;
        }
        const dh = Math.max(...a.harm.map((h, i) => (Math.max(h, z.harm[i]) > -60 ? Math.abs(h - z.harm[i]) : 0)));
        if (kr.alive || kr.lfoDead) { /* judged above */ } else if (Math.abs(z.gainDb - a.gainDb) >= 1) kr.alive = `level ${a.gainDb.toFixed(1)} -> ${z.gainDb.toFixed(1)} dB`;
        else if (dh >= 3) kr.alive = `harmonics change by ${dh.toFixed(1)} dB`;
        if (!kr.alive && !kr.lfoDead) { const A = await ac(setKnobs(s.doc(), { [k]: 0 })), Z = await ac(setKnobs(s.doc(), { [k]: 1 })); const dr = A && Z ? Math.max(...A.map((v, i) => Math.abs(v - Z[i]))) : 0; if (dr >= 1) kr.alive = `frequency response changes by ${dr.toFixed(1)} dB`; }
        if (!kr.alive && !kr.lfoDead) {
          const A = await slow(setKnobs(s.doc(), { [k]: 0 })), Z = await slow(setKnobs(s.doc(), { [k]: 1 }));
          if (A && Z) for (const n in A) {
            if (!Z[n]) continue;
            const rel = (p, q) => Math.abs(p - q) / Math.max(Math.abs(p), Math.abs(q), 1e-9);
            if (A[n].lfo && (rel(A[n].slope, Z[n].slope) > 0.1 || rel(A[n].pp, Z[n].pp) > 0.1)) { kr.alive = `LFO on ${n} changes (swing ${A[n].pp.toFixed(2)} -> ${Z[n].pp.toFixed(2)} V, speed x${(Z[n].slope / (A[n].slope || 1e-9)).toFixed(2)})`; break; }
            if (Math.abs(A[n].mean - Z[n].mean) > 0.05) { kr.alive = `DC on ${n} moves ${A[n].mean.toFixed(2)} -> ${Z[n].mean.toFixed(2)} V`; break; }
          }
        }
        // tone knobs: turning up must make it brighter (treble against bass: 6 kHz minus 300 Hz)
        if (/tone|treble/i.test(k)) { const A = await ac(setKnobs(s.doc(), { [k]: 0 })), Z = await ac(setKnobs(s.doc(), { [k]: 1 })); if (A && Z) kr.tilt = { lo: A[4] - A[1], hi: Z[4] - Z[1], hf0: A[4], hf1: Z[4] }; }
        row.knobs.push(kr);
      }
      rows.push(row);
    }
    const cases = [];
    for (const [name, k, level, max, why] of CASES) {
      const s = W.STARTERS.find((x) => x.name === name);
      if (!s) { cases.push({ name, missing: true }); continue; }
      const r = await tone(setKnobs(s.doc(), k), level);
      cases.push({ name, k, level, max, why, thd: r.thd, clip: r.clip, error: r.error });
    }
    // the phaser across its whole sweep: a 0.4 V note for 2.5 s, THD in every 100 ms window
    const ph = W.STARTERS.find((x) => x.name === 'Four-stage phaser');
    let sweep = null;
    if (ph) {
      const secs = 2.5, R = 48000, x = new Float32Array(R * secs).map((_, i) => 0.4 * Math.sin(2 * Math.PI * 220 * i / R) * Math.min(1, i / 2400));
      const y = await W.renderCircuit(ph.doc(), x, 'fast', () => {}, () => false, {});
      let worst = 0, lo = Infinity, hi = 0;
      for (let t = 0.3; t + 0.1 <= secs; t += 0.1) {
        const a = Math.round(t * R), M = 4800; let m = 0; for (let i = 0; i < M; i++) m += y[a + i]; m /= M;
        const H = []; for (let h = 1; h <= 6; h++) { let re = 0, im = 0; for (let i = 0; i < M; i++) { const q = 2 * Math.PI * 220 * h * i / R; re += (y[a + i] - m) * Math.cos(q); im += (y[a + i] - m) * Math.sin(q); } H.push(2 * Math.hypot(re, im) / M); }
        const tot = Math.sqrt(H.slice(1).reduce((q, v) => q + v * v, 0));
        worst = Math.max(worst, 100 * tot / H[0]); lo = Math.min(lo, H[0]); hi = Math.max(hi, H[0]);
      }
      sweep = { worst, depthDb: 20 * Math.log10(hi / lo) };
    }
    return { rows, cases, sweep };
  }, { CLEAN, CASES });

  for (const r of res.rows) {
    if (r.error) { fail(`${r.name}: ${r.error}`); continue; }
    console.log(`${r.name}: default gain ${r.def.gainDb.toFixed(1)} dB, THD ${r.def.thd.toFixed(2)}%${r.def.clip.length ? ', clipping: ' + r.def.clip.join(' ') : ''}`);
    if (r.clean) {
      if (r.clean.thd > r.clean.max) fail(`${r.name} should be clean at its default settings: THD ${r.clean.thd.toFixed(2)}% (limit ${r.clean.max}%)`);
      if (r.clean.clip.length) fail(`${r.name} should be clean, but ${r.clean.clip.join(', ')} clip at default settings`);
    }
    for (const k of r.knobs) {
      console.log(`   ${k.knob}: 0% ${k.lo.toFixed(1)} dB / THD ${k.thdLo.toFixed(1)}%, 100% ${k.hi.toFixed(1)} dB / THD ${k.thdHi.toFixed(1)}% -> ${k.alive || 'NO CHANGE'}`);
      if (!k.alive) fail(`${r.name}: the ${k.knob} knob changes nothing (dead knob)${k.lfoDead ? ': its LFO runs at the same speed and swing at 0 and 100%' : ''}`);
      if (/^(level|volume|output)$/i.test(k.knob)) {
        if (k.lo > -40) fail(`${r.name}: ${k.knob} at 0 should be (almost) silent, got ${k.lo.toFixed(1)} dB`);
        if (k.hi < k.lo + 20) fail(`${r.name}: turning ${k.knob} up should make it louder (0%: ${k.lo.toFixed(1)} dB, 100%: ${k.hi.toFixed(1)} dB): is the pot wired backwards?`);
      }
      if (k.lfo && /rate|speed/i.test(k.knob) && !(k.lfo.hz1 > k.lfo.hz0 * 1.5 && k.lfo.swing0 > 0.05 && k.lfo.swing1 > 0.05)) fail(`${r.name}: turning ${k.knob} up should make the LFO run faster at every setting (${k.lfo.hz0.toFixed(2)} Hz -> ${k.lfo.hz1.toFixed(2)} Hz, swing ${k.lfo.swing0.toFixed(2)} -> ${k.lfo.swing1.toFixed(2)} V)`);
      if (k.lfo && /depth/i.test(k.knob) && !(k.lfo.swing1 > k.lfo.swing0 * 2)) fail(`${r.name}: turning ${k.knob} up should make the sweep wider (swing ${k.lfo.swing0.toFixed(2)} -> ${k.lfo.swing1.toFixed(2)} V)`);
      if (/tone|treble/i.test(k.knob) && !(k.tilt && k.tilt.hi > k.tilt.lo + 3)) fail(`${r.name}: turning ${k.knob} up should make it brighter (6 kHz against 300 Hz: ${k.tilt ? `${k.tilt.lo.toFixed(1)} dB at 0%, ${k.tilt.hi.toFixed(1)} dB at 100%` : 'no response'}): is the pot wired backwards?`);
      if (/^(gain|drive|dist|fuzz)$/i.test(k.knob) && k.hi < k.lo - 1 && k.thdHi < k.thdLo) fail(`${r.name}: turning ${k.knob} up gives less gain and less distortion: wired backwards?`);
    }
  }
  for (const c of res.cases) {
    if (c.missing) { fail(`no starter called ${c.name}`); continue; }
    if (c.error) { fail(`${c.name}: ${c.error}`); continue; }
    console.log(`${c.name} ${JSON.stringify(c.k)} at ${c.level} V: THD ${c.thd.toFixed(2)}% (limit ${c.max}%: ${c.why})`);
    if (c.thd > c.max) fail(`${c.name} ${JSON.stringify(c.k)} at ${c.level} V should stay clean (${c.why}): THD ${c.thd.toFixed(2)}%`);
    if (c.clip.length) fail(`${c.name} ${JSON.stringify(c.k)} at ${c.level} V: ${c.clip.join(', ')} clip`);
  }
  if (res.sweep) {
    console.log(`Four-stage phaser, 0.4 V over its sweep: worst THD ${res.sweep.worst.toFixed(2)}% in a 100 ms window, the 220 Hz note moves ${res.sweep.depthDb.toFixed(1)} dB`);
    if (res.sweep.worst > 2) fail(`Four-stage phaser distorts somewhere in its sweep at 0.4 V: THD ${res.sweep.worst.toFixed(2)}% (limit 2%)`);
    if (res.sweep.depthDb < 2) fail('Four-stage phaser barely sweeps: the note level hardly moves');
  }
  report(errs);
  await b.close();
})();
