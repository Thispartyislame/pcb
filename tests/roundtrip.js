// Round trips, compared pin by pin (automatic net names like n1 can point at different nets after
// re-import, so comparing by net name is not enough):
//  1. SPICE export -> import, for every starter
//  2. Wamplame's own KiCad netlist -> a board file exactly as KiCad would make it -> board import
const { open, report, fail } = require('./lib');
(async () => {
  const { b, pg, errs } = await open();
  const lines = await pg.evaluate(async () => {
    const out = [];
    const pinV = async (doc) => {
      const bl = W.build(doc); const r = await W.sim.run(bl.netlist); const op = W.readOp(doc, bl, r.result);
      const m = {};
      for (const p of doc.parts) { if (['ground', 'rail', 'tag', 'input', 'output'].includes(p.type)) continue; for (const q of W.PARTS[p.type].pins) { const n = bl.conn.pinNet.get(p.id + ':' + q.n); m[p.name.toUpperCase() + '.' + q.n] = n ? op.V(n.name) : null; } }
      return m;
    };
    const toPcb = (net) => {
      const t = W.parseSexpr(net), kids = (n, h) => n.filter((x) => Array.isArray(x) && x[0] === h), str = (x) => (x && typeof x === 'object' && 's' in x ? x.s : String(x));
      const comps = kids(kids(t, 'components')[0], 'comp'), nets = kids(kids(t, 'nets')[0], 'net');
      const q = (x) => '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
      const padNet = new Map(); nets.forEach((n, i) => { const name = str(kids(n, 'name')[0][1]); for (const nd of kids(n, 'node')) padNet.set(str(kids(nd, 'ref')[0][1]) + ':' + str(kids(nd, 'pin')[0][1]), [i + 1, name]); });
      let s = '(kicad_pcb (version 20221018) (generator pcbnew)\n (net 0 "")\n' + nets.map((n, i) => ` (net ${i + 1} ${q(str(kids(n, 'name')[0][1]))})`).join('\n') + '\n';
      comps.forEach((c, i) => {
        const ref = str(kids(c, 'ref')[0][1]), val = str(kids(c, 'value')[0][1]), fp = str(kids(c, 'footprint')[0][1]);
        const pads = [...padNet.keys()].filter((k) => k.slice(0, k.lastIndexOf(':')) === ref).map((k) => k.slice(k.lastIndexOf(':') + 1));
        // symbol fields become footprint properties, as KiCad's netlist import does
        const fields = (kids(c, 'fields')[0] || []).filter((x) => Array.isArray(x) && x[0] === 'field').map((f) => ` (property ${q(str(kids(f, 'name')[0][1]))} ${q(str(f[2]))})`).join('');
        s += `(footprint ${q(fp)} (layer "F.Cu") (at ${10 + i * 10} 20) (property "Reference" ${q(ref)}) (property "Value" ${q(val)})${fields}\n` + pads.map((p) => { const [code, name] = padNet.get(ref + ':' + p); return `  (pad "${p}" thru_hole circle (at 0 0) (size 1.6 1.6) (net ${code} ${q(name)}))`; }).join('\n') + ')\n';
      });
      return s + ')';
    };
    // every pin of the original must come back under the same part name
    const compare = (a, c) => { let worst = 0, where = ''; for (const [k, v] of Object.entries(a)) { if (!(k in c)) { worst = Infinity; where = `${k} missing after import`; break; } if (v == null || c[k] == null) continue; const d = Math.abs(v - c[k]); if (d > worst) { worst = d; where = `${k} ${v.toFixed(3)} vs ${c[k].toFixed(3)}`; } } return { worst, where }; };
    const cases = W.STARTERS.map((s) => ({ name: s.name, doc: s.doc() }));
    // parts renamed to things that aren't KiCad references (the KiCad netlist must still carry them)
    for (const n of ['Op-amp distortion (hard clipping)', 'Octave up', 'Four-stage phaser']) {
      const doc = W.STARTERS.find((s) => s.name === n).doc();
      for (const p of doc.parts) { if (p.type === 'input') p.name = 'Guitar in'; if (p.type === 'output') p.name = 'Out jack'; if (p.type === 'diode') p.name = 'Clip ' + p.name; if (p.type === 'opamp') p.name = 'Stage ' + p.name; if (p.type === 'resistor' && /1$/.test(p.name)) p.name = 'r' + p.name; }
      cases.push({ name: n + ' [renamed parts]', doc });
    }
    // the FV-1 block: its 3V3 net is the regulator's output, not a supply to add
    { const fvb = W.BLOCKS.find((x) => x.id === 'fv1');
      cases.push({ name: 'FV-1 block', doc: W.makeDoc('FV-1', '9V', [...fvb.parts, ['input', 'J1', -300, -180], ['output', 'J2', 320, -180]], [...fvb.wires, [-300, -180, -280, -180], [300, -180, 320, -180]]) }); }
    for (const s of cases) {
      const doc = s.doc;
      for (const p of doc.parts) if (p.type === 'pot') p.props.pos = 0.5;
      const a = await pinV(doc);
      const sp = W.importSpice(W.spiceExport(doc).text); const r1 = compare(a, await pinV(sp.doc));
      const kb = W.kicadPcbToDoc(toPcb(W.kicadNetlist(doc)), s.name); const r2 = compare(a, await pinV(kb.doc));
      out.push({ name: s.name, spice: r1, spiceWarn: sp.warnings, kicad: r2, kicadWarn: kb.warnings });
    }
    // SPICE model names: a 1N914 named D1N4001 must not come back as a 1N4001 (every diode model x awkward names)
    const modelMiss = [];
    for (const k of Object.keys(W.MODELS.diode)) for (const nm of ['D1', 'D1N4001', 'DLED', 'D 1N34A', 'Clip D2']) {
      const d = W.makeDoc('t', '9V', [['input', 'J1', 0, 0], ['resistor', 'R1', 50, 0, 0, { value: '10k' }], ['diode', nm, 100, 40, 1, { model: k }], ['ground', 'G1', 100, 80], ['output', 'J2', 150, 0]], [[20, 0, 20, 0], [80, 0, 130, 0], [100, 0, 100, 20], [100, 60, 100, 80]]);
      const im = W.importSpice(W.spiceExport(d).text); const dd = im.doc.parts.find((p) => p.type === 'diode');
      if (!dd || dd.props.model !== k) modelMiss.push(`${k} named "${nm}" came back as ${dd && dd.props.model}`);
    }
    // a plain netlist from elsewhere: its signal source is ideal, so the guitar input must be too
    const plain = W.importSpice('* test\nV1 in 0 SIN(0 0.1 220) AC 1\nR1 in out 10k\nC1 out 0 10n\n.end\n');
    const src = (plain.doc.parts.find((p) => p.type === 'input') || {}).props;
    out.push({ modelMiss, plainSource: src && src.source });
    return out;
  });
  const extra = lines.pop();
  for (const m of extra.modelMiss) fail('SPICE model name: ' + m);
  console.log(`SPICE model names: ${extra.modelMiss.length} wrong; plain netlist input source: ${extra.plainSource}`);
  if (extra.plainSource !== 'Buffer or active guitar (ideal)') fail('a plain SPICE netlist should import with an ideal (buffer) input source, got ' + extra.plainSource);
  for (const r of lines) {
    console.log(`${r.name}: SPICE worst ${r.spice.worst.toExponential(1)} V, KiCad board worst ${r.kicad.worst.toExponential(1)} V`);
    if (r.spice.worst > 1e-6) fail(`${r.name} SPICE round trip differs: ${r.spice.where}`);
    if (r.kicad.worst > 1e-6) fail(`${r.name} KiCad board round trip differs: ${r.kicad.where}`);
    if (r.spiceWarn.length) fail(`${r.name} SPICE import warnings: ${r.spiceWarn.join('; ')}`);
    if (r.kicadWarn.length) fail(`${r.name} KiCad import warnings: ${r.kicadWarn.join('; ')}`);
  }
  report(errs);
  await b.close();
})();
