const { open } = require('./lib'); const fs = require('fs');
(async () => {
  const { b, pg, errs } = await open();
  // optional: real KiCad-saved schematics to import (set KICAD_SCH_DIR to a folder of project folders,
  // e.g. the kicad-sch-api reference_kicad_projects); without it this part is skipped
  const schs = [];
  const dir = process.env.KICAD_SCH_DIR;
  if (dir && fs.existsSync(dir)) for (const d of fs.readdirSync(dir)) { const p = require('path').join(dir, d); if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p).filter((f) => f.endsWith('.kicad_sch'))) schs.push([f, fs.readFileSync(require('path').join(p, f), 'utf8')]); }
  const out = await pg.evaluate(async (schs) => {
    const R = {}; const log = (k, v) => (R[k] = R[k] || []).push(v);
    const vec = (r, n) => { const d = r.data.find((x) => x.name.toLowerCase() === n.toLowerCase()); return d ? Array.from(d.values) : null; };
    async function analyse(doc) {
      const b = W.build(doc);
      if (!b.netlist) return { err: b.issues.filter(i => i.level === 'error').map(i => i.text) };
      const r = await W.sim.run(b.netlist);
      if (!r.result) return { err: ['sim fail ' + r.errors] };
      const op = W.readOp(doc, b, r.result);
      const ac = W.build(doc, '.ac dec 10 20 20000'); const r1 = await W.sim.run(ac.netlist);
      let g = null;
      if (r1.result && ac.ctx.outputNet) {
        const f = vec(r1.result, 'frequency').map(x => x.real ?? x), vo = vec(r1.result, `v(${ac.ctx.outputNet})`), vi = vec(r1.result, `v(${ac.ctx.inputNet})`);
        g = [100, 1000, 5000].map(hz => { const i = f.findIndex(x => x >= hz); return 20 * Math.log10(Math.hypot(vo[i].real, vo[i].img) / Math.hypot(vi[i].real, vi[i].img)); });
      }
      const volts = Object.fromEntries(Object.entries(op.volts).filter(([k]) => !/^rleak|#branch|^i\(/i.test(k)));
      return { bIssues: b.issues.filter(i => i.level !== 'info').map(i => i.text), opIssues: op.issues.filter(i => i.level !== 'info').map(i => i.level + ': ' + i.text), volts, g, nets: b.ctx };
    }
    // 1. starters through the actual app run()
    for (const s of W.STARTERS) {
      W.app.loadExternal(s.doc());
      await new Promise(r => setTimeout(r, 300));
      for (let i = 0; i < 200 && (document.querySelector('#run').classList.contains('busy') || !W.app.results); i++) await new Promise(r => setTimeout(r, 100));
      const A = W.app;
      const nonInfo = A.issues.filter(i => i.level !== 'info');
      const w = A.wave; let wv = null;
      if (w) { const mx = Math.max(...w.out.map(Math.abs)), mi = Math.max(...w.inp.map(Math.abs)); wv = { outPk: mx, inPk: mi, nan: w.out.some(x => !isFinite(x)) }; }
      const fr = A.freq ? { n: A.freq.db.length, nan: A.freq.db.some(x => !isFinite(x)), max: Math.max(...A.freq.db).toFixed(1), at1k: A.freq.db[A.freq.f.findIndex(x => x >= 1000)].toFixed(1) } : null;
      log('starters', { name: s.name, parts: A.doc.parts.length, issues: nonInfo.map(i => i.level + ': ' + i.text), info: A.issues.filter(i => i.level === 'info').length, freq: fr, wave: wv, plotMsg: A.plotMsg, status: document.querySelector('#status-msg').textContent });
    }
    // 2. blocks
    for (const bl of W.BLOCKS) {
      const got = W.fragmentNets(bl); const want = (bl.nets || []).map(n => n.split(' ').sort().join(' ')).sort();
      const ok = JSON.stringify(got) === JSON.stringify(want);
      log('blocks', ok ? bl.id + ' ok' : { id: bl.id, missing: want.filter(x => !got.includes(x)), extra: got.filter(x => !want.includes(x)) });
    }
    // 3. exports round-trip + kicad netlist + bom
    const fvb = W.BLOCKS.find(x => x.id === 'fv1');
    const cases = [...W.STARTERS.map(s => [s.name, s.doc()]), ['FV-1 block', W.makeDoc('FV1', '9V', [...fvb.parts, ['input', 'J1', -300, -180], ['output', 'J2', 320, -180]], [...fvb.wires, [-300, -180, -280, -180], [300, -180, 320, -180]])]];
    for (const [name, doc] of cases) {
      const ex = W.spiceExport(doc);
      if (ex.error) { log('spice', name + ' EXPORT ERR ' + ex.error); continue; }
      const im = W.importSpice(ex.text);
      const a = await analyse(doc), c = await analyse(im.doc);
      let maxdv = 0, missing = 0;
      for (const [k, v] of Object.entries(a.volts || {})) { if (!(k in (c.volts || {}))) { missing++; continue; } maxdv = Math.max(maxdv, Math.abs(v - c.volts[k])); }
      const dg = a.g && c.g ? Math.max(...a.g.map((x, i) => Math.abs(x - c.g[i]))) : 'n/a';
      log('spice', { name, origErr: a.err, impErr: c.err, impWarn: im.warnings, maxDV: maxdv, missingNets: missing, nNets: Object.keys(a.volts || {}).length, gain: a.g && a.g.map(x => x.toFixed(2)).join('/'), dGain: dg, opIssuesOrig: a.opIssues, opIssuesImp: c.opIssues, partsOrig: doc.parts.filter(p=>!['wire','ground','rail','tag'].includes(p.type)).length, partsImp: im.doc.parts.filter(p=>!['ground','rail','tag'].includes(p.type)).length });
      // kicad netlist
      const kn = W.kicadNetlist(doc);
      let depth = 0, bad = false, inStr = false;
      for (let i = 0; i < kn.length; i++) { const ch = kn[i]; if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; } if (ch === '"') inStr = true; else if (ch === '(') depth++; else if (ch === ')') { depth--; if (depth < 0) bad = true; } }
      let parsed = null; try { parsed = W.parseSexpr(kn); } catch (e) { parsed = 'ERR ' + e.message; }
      const ncomp = (kn.match(/\(comp /g) || []).length, nnet = (kn.match(/\(net /g) || []).length;
      // every net should have >= 1 node; any net with only 1 node?
      const single = [...kn.matchAll(/\(net \(code "\d+"\) \(name "([^"]+)"\)\n((?:      \(node[^\n]*\n?)+)/g)].filter(m => (m[2].match(/\(node/g) || []).length < 2).map(m => m[1]);
      const bom = W.bom(doc), csv = W.bomCsv(doc);
      log('kicad', { name, balanced: depth === 0 && !bad && !inStr, parsed: typeof parsed === 'string' ? parsed : 'ok', ncomp, nnet, singleNodeNets: single, bomRows: bom.length, bomQty: bom.reduce((s, r) => s + r.qty, 0), csvLines: csv.split('\r\n').length });
      // layouts
      const s = W.layoutStripboard(doc), bb = W.layoutBreadboard(doc);
      log('layout', { name, strip: W.verifyLayout(doc, s), bread: W.verifyLayout(doc, bb), stripDim: s.cols + 'x' + s.rows, cuts: s.cuts.length, links: s.links.length, jumpers: bb.jumpers.length, notes: [...(s.notes || []), ...(bb.notes || [])] });
    }
    // layout checker sensitivity
    { const d = W.STARTERS[0].doc(); let s = W.layoutStripboard(d); s.links.pop(); const p1 = W.verifyLayout(d, s).length; s = W.layoutStripboard(d); s.cuts = s.cuts.slice(1); const p2 = W.verifyLayout(d, s).length; log('layoutNeg', { linkRemoved: p1, cutRemoved: p2 }); }
    // 5. kicad pcb from starters
    function toPcb(doc) {
      const comps = W.packages(doc); const nets = new Map(); let id = 1;
      const nid = (n) => { if (!n) return 0; if (!nets.has(n)) nets.set(n, id++); return nets.get(n); };
      const name = (n) => n === '0' ? 'GND' : /^vp9$/.test(n) ? '+9V' : '/' + n.replace(/^t_/, '');
      let fps = '';
      comps.forEach((c, i) => {
        if (c.ref === 'J_PWR') return;
        const ref = c.ref.startsWith('J') ? c.ref : c.ref.replace(/^IC/, 'U').replace(/^VR/, 'RV');
        const fp = c.part === 'Conn_01x02' ? 'Connector_Audio:Jack_6.35mm' : c.footprint;
        fps += `(footprint "${fp}" (layer "F.Cu") (at ${10 + i * 10} 20) (property "Reference" "${ref}") (property "Value" "${c.part === 'Conn_01x02' ? 'AudioJack' : c.value}")\n` + c.pins.map(([pad, n]) => `  (pad "${pad}" thru_hole circle (at 0 0) (size 1.6 1.6) (net ${nid(n)} "${n ? name(n) : ''}"))`).join('\n') + ')\n';
      });
      return `(kicad_pcb (version 20221018) (generator pcbnew)\n (net 0 "")\n${[...nets].map(([n, i]) => ` (net ${i} "${name(n)}")`).join('\n')}\n${fps})`;
    }
    for (const s of W.STARTERS) {
      const doc = s.doc(); for (const p of doc.parts) if (p.type === 'pot') p.props.pos = 0.5;
      try { const r = W.kicadPcbToDoc(toPcb(doc), s.name); const a = await analyse(doc), c = await analyse(r.doc);
        log('kpcb', { name: s.name, orig: a.g && a.g.map(x => x.toFixed(2)).join('/'), board: c.g ? c.g.map(x => x.toFixed(2)).join('/') : JSON.stringify(c.err), warn: r.warnings });
      } catch (e) { log('kpcb', s.name + ' ERR ' + e.message); }
    }
    for (const [f, t] of schs) {
      try { const r = W.kicadSchToDoc(t, f); const real = r.doc.parts.filter(p => !['tag', 'ground', 'rail'].includes(p.type)); const bb = W.build(r.doc);
        log('ksch', `${f}: kept=${r.keptLayout} parts=${real.map(p => p.name + '=' + (p.props.value || p.props.model || p.type)).join(' ')} warn=${JSON.stringify(r.warnings).slice(0, 150)} issues=${bb.issues.filter(i => i.level === 'error').length}`);
      } catch (e) { log('ksch', f + ' ERR ' + e.message); }
    }
    // 6. tutorials
    const dnets = (doc) => { const conn = W.connect(doc); const nets = []; for (const n of conn.nets) { const t = new Set(); for (const { part, pin } of n.pins) { if (part.type === 'ground') t.add('GND'); else if (part.type === 'rail') t.add(part.props.rail); else if (part.type === 'tag') t.add(part.props.tag); else t.add(part.name + '.' + pin.n); } if (t.size > 1) nets.push([...t].sort().join(' ')); } return nets.sort(); };
    log('tutcount', W.TUTORIALS.length + ' tutorials / ' + W.STARTERS.length + ' starters / ' + W.BLOCKS.length + ' blocks / ' + W.CALCS.length + ' calcs');
    for (const t of W.TUTORIALS) {
      const st = W.STARTERS.find((s) => s.name === t.starter); if (!st) { log('tut', t.title + ' NO STARTER ' + t.starter); continue; }
      const full = st.doc(); const named = t.steps.flatMap((s) => s.parts); const all = full.parts.map((p) => p.name);
      const last = W.tutorialStepDoc(t, t.steps.length - 1).doc;
      const wk = (w) => [w.x1, w.y1, w.x2, w.y2].join(','); const fw = new Set(full.wires.map(wk)), lw = new Set(last.wires.map(wk));
      // connectivity equivalence check
      log('tut', { title: t.title, missing: all.filter(n => !named.includes(n)), unknown: named.filter(n => !all.includes(n)), dup: named.filter((n, i) => named.indexOf(n) !== i), wires: `${last.wires.length}/${full.wires.length}`, wiresMissing: [...fw].filter(x => !lw.has(x)).length, parts: `${last.parts.length}/${full.parts.length}`, sameNets: JSON.stringify(dnets(last)) === JSON.stringify(dnets(full)) });
    }
    // 9. calculators with defaults
    for (const c of W.CALCS) {
      const raw = Object.fromEntries(c.inputs.map(([k, , d]) => [k, d]));
      try { const rows = c.run(W.calcValues(c, raw)); const bad = rows.filter(r => r.text == null && !isFinite(r.v)); log('calcs', `${c.id}: ${rows.length} rows${bad.length ? ' NONFINITE ' + bad.map(r => r.label).join(',') : ''} | ${rows.map(r => r.label + '=' + W.calcFormat(r)).join('; ').slice(0, 160)}`); }
      catch (e) { log('calcs', c.id + ' THROW ' + e.message); }
    }
    return R;
  }, schs);
  fs.writeFileSync(require('path').join(require('./lib').OUT, 'data.json'), JSON.stringify(out, null, 1));
  const { fail } = require('./lib');
  for (const s of out.starters || []) if (s.issues.length) fail('starter ' + s.name + ': ' + s.issues.join('; '));
  for (const x of out.blocks || []) if (typeof x !== 'string' || !/ ok$/.test(x)) fail('block ' + JSON.stringify(x));
  for (const l of out.layout || []) if (l.strip.length || l.bread.length) fail('layout ' + l.name + ': ' + JSON.stringify([l.strip, l.bread]));
  for (const k of out.kpcb || []) if (typeof k === 'string' || k.orig !== k.board) fail('kicad board ' + JSON.stringify(k));
  for (const t of out.tut || []) if (typeof t === 'string' || t.missing.length || t.unknown.length || t.dup.length || !t.sameNets) fail('tutorial ' + JSON.stringify(t).slice(0, 300));
  for (const c of out.calcs || []) if (/NONFINITE|THROW/.test(c)) fail('calculator ' + c);
  console.log('checked: ' + (out.starters || []).length + ' starters, ' + (out.blocks || []).length + ' blocks, ' + (out.tut || []).length + ' tutorials, ' + (out.calcs || []).length + ' calculators');
  require('./lib').report(errs);
  await b.close();
})();
