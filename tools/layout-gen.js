// Lay out a circuit drawing from part placements + intended nets, for starters and blocks.
// Usage: node tools/layout-gen.js tools/starters/<spec>.js out.txt
//   spec: { name, power, parts: [[type, name, x, y, rot, props, flip]], nets: [[ 'R1.1', 'C1.2', ... ]],
//           tagNames: { netIndex: 'LABEL' } }   (net tokens '#GND', '#+9', '#VREF' add symbols/tags)
// Draws L-shaped wires (detouring around part bodies), falls back to net tags where a wire would
// touch another net, then checks connectivity with the app's own W.connect and prints PROBLEMS if
// any net is split, merged or a pin is left unlisted. Writes the parts/wires as code for
// js/examples.js to out.txt (and the whole doc to out.txt.json).
global.window = global; global.document = { querySelector() { return null; }, getElementById() { return null; } };
const fs = require('fs'), path = require('path'), APP = path.resolve(__dirname, '..', 'js') + '/';
for (const f of ['units', 'parts', 'chips', 'fxparts', 'circuit', 'examples', 'blocks']) eval(fs.readFileSync(APP + f + '.js', 'utf8'));

function layout(spec) {
  const parts = spec.parts.map((a) => a.slice());
  const doc0 = W.makeDoc(spec.name, spec.power, parts, []);
  const byName = new Map(doc0.parts.map((p) => [p.name, p]));
  const pinAt = (ref) => {
    const [pn, pin] = ref.split('.'); const p = byName.get(pn); if (!p) throw new Error('no part ' + pn);
    const q = W.pinsOf(p).find((x) => x.pin.n === pin); if (!q) throw new Error('no pin ' + ref + ' (has ' + W.pinsOf(p).map((x) => x.pin.n) + ')');
    const dx = q.x - p.x, dy = q.y - p.y;
    const dir = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
    return { x: q.x, y: q.y, dir, ref };
  };
  let auto = 0;
  const extra = [], nets = [];
  for (const raw of spec.nets) {
    const special = raw.filter((t) => t.startsWith('#'));
    const pins = raw.filter((t) => !t.startsWith('#')).map(pinAt);
    const net = { pins, wires: [], tokens: raw.filter((t) => !t.startsWith('#')) };
    for (const tok of special) {
      // auto symbol at each pin listed right after? no: one symbol per pin of this net
      // grounds and rails: one symbol per pin; net tags: one label at the first pin, the rest wired
      for (const pp of (tok === '#GND' || /^#[+-]\d/.test(tok)) ? pins.splice(0) : [pins[0]]) {
        const x = pp.x + 20 * pp.dir[0], y = pp.y + 20 * pp.dir[1];
        const d = pp.dir.join(',');
        const nm = 'A' + ++auto;
        let part;
        if (tok === '#GND') part = ['ground', 'G' + nm, x, y, { '0,1': 0, '-1,0': 1, '0,-1': 2, '1,0': 3 }[d]];
        else if (/^#[+-]\d/.test(tok)) part = ['rail', 'V' + nm, x, y, { '0,-1': 0, '1,0': 1, '0,1': 2, '-1,0': 3 }[d], { rail: tok.slice(1) }];
        else part = ['tag', 'T' + nm, x, y, 0, { tag: tok.slice(1) }, pp.dir[0] < 0];
        extra.push(part);
        net.wires.push([pp.x, pp.y, x, y]);
        net.tokens.push(part[1] + '.' + (part[0] === 'ground' ? 'g' : part[0] === 'rail' ? 'v' : 't'));
      }
    }
    nets.push(net);
  }
  // route the remaining pins of each net as a chain (nearest neighbour), L-shaped, avoiding other nets
  const allPins = nets.map((n, i) => n.pins.map((p) => ({ ...p, net: i }))).flat();
  const onSeg = (px, py, [x1, y1, x2, y2]) => (x1 === x2 ? px === x1 && py >= Math.min(y1, y2) && py <= Math.max(y1, y2) : py === y1 && px >= Math.min(x1, x2) && px <= Math.max(x1, x2));
  const overlap = (a, b) => {
    if (a[0] === a[2] && b[0] === b[2] && a[0] === b[0]) return Math.max(Math.min(a[1], a[3]), Math.min(b[1], b[3])) <= Math.min(Math.max(a[1], a[3]), Math.max(b[1], b[3]));
    if (a[1] === a[3] && b[1] === b[3] && a[1] === b[1]) return Math.max(Math.min(a[0], a[2]), Math.min(b[0], b[2])) <= Math.min(Math.max(a[0], a[2]), Math.max(b[0], b[2]));
    return false;
  };
  const otherPinPts = (i) => [...allPins.filter((p) => p.net !== i), ...extra.map((e) => null).filter(Boolean)];
  // part bodies: a wire may touch a body's edge at its own pin, but not run through the inside
  const bodies = doc0.parts.filter((p) => !['ground', 'rail', 'tag', 'input', 'output'].includes(p.type)).map((p) => {
    const [x1, y1, x2, y2] = W.PARTS[p.type].box, pts = [[x1, y1], [x2, y2]].map(([x, y]) => W.xform(p, x, y));
    return [Math.min(pts[0][0], pts[1][0]) + 2, Math.min(pts[0][1], pts[1][1]) + 2, Math.max(pts[0][0], pts[1][0]) - 2, Math.max(pts[0][1], pts[1][1]) - 2];
  });
  const through = ([x1, y1, x2, y2]) => bodies.some(([bx1, by1, bx2, by2]) => Math.max(Math.min(x1, x2), bx1) < Math.min(Math.max(x1, x2), bx2) + (x1 === x2 ? 1 : 0) && Math.max(Math.min(y1, y2), by1) < Math.min(Math.max(y1, y2), by2) + (y1 === y2 ? 1 : 0) && (x1 === x2 ? x1 > bx1 && x1 < bx2 : y1 > by1 && y1 < by2));
  const bad = (seg, i) => {
    if (through(seg)) return true;
    for (const p of allPins) if (p.net !== i && onSeg(p.x, p.y, seg)) return true;
    for (const [j, n] of nets.entries()) if (j !== i) for (const w of n.wires) {
      if (onSeg(seg[0], seg[1], w) || onSeg(seg[2], seg[3], w) || onSeg(w[0], w[1], seg) || onSeg(w[2], w[3], seg) || overlap(seg, w)) return true;
    }
    return false;
  };
  const tagged = [];
  for (const [i, net] of nets.entries()) {
    const ps = net.pins.slice();
    if (ps.length < 2) continue;
    const done = [ps.shift()];
    while (ps.length) {
      let best = null;
      for (const a of done) for (const [k, b] of ps.entries()) { const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y); if (!best || d < best.d) best = { a, b, k, d }; }
      ps.splice(best.k, 1);
      const { a, b } = best;
      const opts = [[[a.x, a.y, b.x, a.y], [b.x, a.y, b.x, b.y]], [[a.x, a.y, a.x, b.y], [a.x, b.y, b.x, b.y]]].map((r) => r.filter((s) => s[0] !== s[2] || s[1] !== s[3]));
      // detours: step out from each pin, then go round at a few distances above/below or left/right
      const ax = a.x + 20 * a.dir[0], ay = a.y + 20 * a.dir[1], bx = b.x + 20 * b.dir[0], by = b.y + 20 * b.dir[1];
      for (const d of [30, 50, 70]) {
        for (const yo of [Math.min(ay, by) - d, Math.max(ay, by) + d]) opts.push([[a.x, a.y, ax, ay], [ax, ay, ax, yo], [ax, yo, bx, yo], [bx, yo, bx, by], [bx, by, b.x, b.y]].map((r) => r).filter((s) => s[0] !== s[2] || s[1] !== s[3]));
        for (const xo of [Math.min(ax, bx) - d, Math.max(ax, bx) + d]) opts.push([[a.x, a.y, ax, ay], [ax, ay, xo, ay], [xo, ay, xo, by], [xo, by, bx, by], [bx, by, b.x, b.y]].filter((s) => s[0] !== s[2] || s[1] !== s[3]));
      }
      const ok = opts.find((r) => r.every((s) => !bad(s, i)));
      if (ok) net.wires.push(...ok);
      else tagged.push([i, a, b]);
      done.push(b);
    }
  }
  // fall back to net tags where a wire would touch another net
  let tg = 0;
  for (const [i, a, b] of tagged) {
    const label = spec.tagNames && spec.tagNames[i] || 'NET' + (i + 1);
    for (const p of [a, b]) {
      // a short stub out of the pin to the tag, long enough to clear other nets' wires and pins
      let len = 20;
      while (len <= 80 && bad([p.x, p.y, p.x + len * p.dir[0], p.y + len * p.dir[1]], i)) len += 10;
      if (len > 80) len = 0; // nowhere clear: put the tag right on the pin
      const x = p.x + len * p.dir[0], y = p.y + len * p.dir[1];
      const nm = 'TX' + ++tg;
      extra.push(['tag', nm, x, y, 0, { tag: label }, p.dir[0] < 0]);
      if (len) nets[i].wires.push([p.x, p.y, x, y]);
    }
  }
  const allParts = [...parts, ...extra];
  const wires = nets.map((n) => n.wires).flat();
  const doc = W.makeDoc(spec.name, spec.power, allParts, wires);
  // verify
  const conn = W.connect(doc);
  const want = spec.nets.map((raw) => raw.filter((t) => !t.startsWith('#')));
  const problems = [];
  const netOf = (ref) => { const [pn, pin] = ref.split('.'); const p = doc.parts.find((q) => q.name === pn); const x = conn.pinNet.get(p.id + ':' + pin); return x ? x.name : null; };
  const seen = new Map();
  for (const [i, refs] of want.entries()) {
    const ns = new Set(refs.map(netOf));
    if (ns.size > 1) problems.push(`net ${i} (${refs.join(' ')}) split into ${[...ns].join(',')}`);
    const nn = [...ns][0];
    if (seen.has(nn) && !spec.nets[i].some((t) => t.startsWith('#'))) problems.push(`net ${i} merged with net ${seen.get(nn)} (${nn})`);
    seen.set(nn, i);
  }
  // every listed pin, and only those, on each net (except special symbol nets)
  const used = new Set(want.flat());
  for (const p of doc.parts) for (const q of W.PARTS[p.type].pins) if (!['ground', 'rail', 'tag'].includes(p.type) && !used.has(p.name + '.' + q.n) && !(W.PARTS[p.type].pins.find((z) => z.n === q.n) || {}).optional) problems.push('unlisted pin ' + p.name + '.' + q.n);
  return { doc, problems, tagged: tagged.length };
}
function code(doc) {
  const P = doc.parts.map((p) => {
    const def = W.PARTS[p.type]; const props = {};
    for (const pr of def.props) if (p.props[pr.k] !== pr.def) props[pr.k] = p.props[pr.k];
    const a = [p.type, p.name, p.x, p.y]; const hasProps = Object.keys(props).length;
    if (p.rot || hasProps || p.flip) a.push(p.rot || 0);
    if (hasProps || p.flip) a.push(props);
    if (p.flip) a.push(true);
    return '        ' + JSON.stringify(a).replace(/"([a-zA-Z]+)":/g, '$1: ').replace(/,/g, ', ').replace(/"/g, "'") + ',';
  });
  const Wr = []; for (let i = 0; i < doc.wires.length; i += 4) Wr.push('        ' + doc.wires.slice(i, i + 4).map((w) => `[${w.x1}, ${w.y1}, ${w.x2}, ${w.y2}]`).join(', ') + ',');
  return `[\n${P.join('\n')}\n      ], [\n${Wr.join('\n')}\n      ]`;
}
module.exports = { layout, code, W };
if (require.main === module) {
  const spec = require(require('path').resolve(process.argv[2]));
  const r = layout(spec);
  console.error(r.problems.length ? 'PROBLEMS:\n' + r.problems.join('\n') : `ok: ${r.doc.parts.length} parts, ${r.doc.wires.length} wires, ${r.tagged} tag fallbacks`);
  fs.writeFileSync(process.argv[3] || 'out.txt', code(r.doc));
  fs.writeFileSync((process.argv[3] || 'out.txt') + '.json', JSON.stringify(r.doc));
}
