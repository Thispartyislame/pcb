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
      const padNet = new Map(); nets.forEach((n, i) => { const name = str(kids(n, 'name')[0][1]); for (const nd of kids(n, 'node')) padNet.set(str(kids(nd, 'ref')[0][1]) + ':' + str(kids(nd, 'pin')[0][1]), [i + 1, name]); });
      let s = '(kicad_pcb (version 20221018) (generator pcbnew)\n (net 0 "")\n' + nets.map((n, i) => ` (net ${i + 1} "${str(kids(n, 'name')[0][1])}")`).join('\n') + '\n';
      comps.forEach((c, i) => {
        const ref = str(kids(c, 'ref')[0][1]), val = str(kids(c, 'value')[0][1]), fp = str(kids(c, 'footprint')[0][1]);
        const pads = [...padNet.keys()].filter((k) => k.startsWith(ref + ':')).map((k) => k.split(':')[1]);
        s += `(footprint "${fp}" (layer "F.Cu") (at ${10 + i * 10} 20) (property "Reference" "${ref}") (property "Value" "${val}")\n` + pads.map((p) => { const [code, name] = padNet.get(ref + ':' + p); return `  (pad "${p}" thru_hole circle (at 0 0) (size 1.6 1.6) (net ${code} "${name}"))`; }).join('\n') + ')\n';
      });
      return s + ')';
    };
    const compare = (a, c) => { let worst = 0, where = ''; for (const [k, v] of Object.entries(a)) { if (!(k in c) || v == null || c[k] == null) continue; const d = Math.abs(v - c[k]); if (d > worst) { worst = d; where = `${k} ${v.toFixed(3)} vs ${c[k].toFixed(3)}`; } } return { worst, where }; };
    for (const s of W.STARTERS) {
      const doc = s.doc();
      for (const p of doc.parts) if (p.type === 'pot') p.props.pos = 0.5;
      const a = await pinV(doc);
      const sp = W.importSpice(W.spiceExport(doc).text); const r1 = compare(a, await pinV(sp.doc));
      const kb = W.kicadPcbToDoc(toPcb(W.kicadNetlist(doc)), s.name); const r2 = compare(a, await pinV(kb.doc));
      out.push({ name: s.name, spice: r1, spiceWarn: sp.warnings, kicad: r2, kicadWarn: kb.warnings });
    }
    return out;
  });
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
