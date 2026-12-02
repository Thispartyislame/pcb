// Automatic stripboard and breadboard layouts with a printable build sheet.
// Strategy (simple and always buildable, not the most compact):
//  stripboard: every net gets its own copper strip (row). Two-lead parts stand across
//    strips. Transistors and ICs sit on short strip segments of their own (separated by
//    track cuts) with a wire link from each leg to its net's strip. Pots, jacks, switches
//    and power get pads on their nets' strips for off-board wires.
//  breadboard: every net gets a 5-hole column (extended with jumpers when full); rails use
//    the power rails; ICs straddle the centre gap; off-board parts get wire ends.
(function () {
  const W = (window.W = window.W || {});
  const ROWL = (r) => { let s = ''; r++; while (r > 0) { const m = (r - 1) % 26; s = String.fromCharCode(65 + m) + s; r = Math.floor((r - 1) / 26); } return s; };
  W.rowLetter = ROWL;

  function classify(c) {
    if (c.offBoard) return 'off';
    if (['Conn_01x02', 'R_Potentiometer', 'SW_SPDT', 'SW_SPST', 'Conn'].includes(c.part)) return 'off';
    if (c.footprint.includes('TO-92') || c.footprint.includes('SOT-223')) return 'to92';
    if (c.footprint.includes('DIP-8')) return 'dip';
    if (c.footprint.includes('SOIC-28')) return 'dip28';
    return 'axial';
  }
  function netInfo(doc) {
    const conn = W.connect(doc);
    const label = new Map();
    let gnd = null;
    const rails = W.railsFor(doc);
    for (const n of conn.nets) {
      if (n.ground) { label.set(n.name, 'GND'); gnd = n.name; }
      else if (n.rails.size) label.set(n.name, [...n.rails][0] + 'V');
      else if (n.tags.size) label.set(n.name, [...n.tags][0]);
      else if (n.name === 'in' || n.name === 'out') label.set(n.name, n.name.toUpperCase());
      else label.set(n.name, n.name);
    }
    const railOf = (name) => { const n = conn.nets.find((x) => x.name === name); return n && n.rails.size ? rails[[...n.rails][0]] : null; };
    return { conn, label, gnd, railOf };
  }
  const short = (c) => c.value && c.value !== c.ref ? `${c.ref} ${c.value}` : c.ref;

  // ---------------- stripboard ----------------
  W.layoutStripboard = function (doc) {
    const comps = W.packages(doc);
    const { label, gnd, railOf } = netInfo(doc);
    const notes = [];
    // net order: rails (high to low), signal nets in order of use, ground last
    const seen = [];
    for (const c of comps) for (const [, n] of c.pins) if (n && !seen.includes(n)) seen.push(n);
    const rails = seen.filter((n) => railOf(n) != null).sort((a, b) => railOf(b) - railOf(a));
    const sig = seen.filter((n) => railOf(n) == null && n !== gnd);
    const order = [...rails, ...sig];
    const row = new Map(order.map((n, i) => [n, i]));
    const pkgs = comps.filter((c) => ['to92', 'dip', 'dip28'].includes(classify(c)));
    const band0 = order.length;
    const bandRows = pkgs.reduce((m, c) => Math.max(m, classify(c) === 'to92' ? 3 : classify(c) === 'dip' ? 4 : 14), 0);
    const gRow = band0 + bandRows;
    if (gnd) row.set(gnd, gRow);
    const rows = gRow + (gnd ? 1 : 0);
    const rowNets = [];
    for (const [n, r] of row) rowNets[r] = { net: n, label: label.get(n) || n };
    for (let r = band0; r < band0 + bandRows; r++) rowNets[r] = { net: null, label: '' };

    const parts = [], links = [], cuts = [], off = [];
    let c = 1;
    const used = new Set();
    const take = (r, col) => { used.add(r + ',' + col); };
    // off-board on the left: input jack and power
    const offL = comps.filter((x) => classify(x) === 'off' && (x.value === 'IN' || x.part === 'Conn'));
    const offR = comps.filter((x) => classify(x) === 'off' && !offL.includes(x));
    const placeOff = (x) => {
      const pins = [];
      for (const [pad, n] of x.pins) {
        if (!n || !row.has(n)) continue;
        let col = c;
        while (used.has(row.get(n) + ',' + col)) col++;
        take(row.get(n), col);
        pins.push({ pad, r: row.get(n), c: col, net: label.get(n) || n });
      }
      off.push({ ref: x.ref, desc: x.desc, label: short(x), pins });
      c = Math.max(c, ...pins.map((p) => p.c)) + 1;
    };
    offL.forEach(placeOff);
    c++;
    // packages on the band rows, each on its own cut segment, with links to their nets
    for (const x of pkgs) {
      const kind = classify(x);
      const pin = (pad) => x.pins.find((p) => p[0] === String(pad)) || [String(pad), null];
      const link = (r, col, n) => { if (!n || !row.has(n)) return; links.push({ r1: r, r2: row.get(n), c: col, net: label.get(n) || n }); take(r, col); take(row.get(n), col); };
      if (kind === 'to92') {
        const holes = [0, 1, 2].map((i) => [band0 + i, c]);
        holes.forEach(([r, col]) => take(r, col));
        parts.push({ ref: x.ref, label: short(x), kind, holes, desc: x.desc });
        [1, 2, 3].forEach((pad, i) => link(band0 + i, c + 1 + i, pin(pad)[1]));
        c += 4;
      } else {
        const half = kind === 'dip' ? 4 : 14, gap = kind === 'dip' ? 3 : 6;
        // left links, then the chip, then right links
        const cl = c + half;
        for (let i = 0; i < half; i++) link(band0 + i, c + i, pin(i + 1)[1]);
        const holes = [];
        for (let i = 0; i < half; i++) { holes.push([band0 + i, cl]); holes.push([band0 + i, cl + gap]); take(band0 + i, cl); take(band0 + i, cl + gap); }
        for (let i = 0; i < half; i++) cuts.push([band0 + i, cl + 1]);
        parts.push({ ref: x.ref, label: short(x), kind, holes, half, cl, gap, desc: x.desc });
        for (let i = 0; i < half; i++) link(band0 + i, cl + gap + 1 + i, pin(2 * half - i)[1]);
        c = cl + gap + 1 + half;
        if (kind === 'dip28') notes.push(`${x.ref} (FV-1) is surface-mount: solder it to a SOIC-28 to DIP-28 (0.6") adapter board and fit the adapter here.`);
      }
      // separate from the next package
      for (let r = band0; r < band0 + bandRows; r++) cuts.push([r, c]);
      c += 1;
    }
    // two-lead parts, packed into shared columns where their spans don't overlap
    const axial = comps.filter((x) => classify(x) === 'axial').map((x) => {
      const r1 = row.get(x.pins[0][1]), r2 = row.get(x.pins[1][1]);
      return { x, r1, r2, lo: Math.min(r1, r2), hi: Math.max(r1, r2) };
    }).filter((a) => {
      if (a.r1 == null || a.r2 == null) { notes.push(`${a.x.ref} has an unconnected lead and was left off the board.`); return false; }
      if (a.r1 === a.r2) { notes.push(`${a.x.ref} has both leads on the same net and was left off the board.`); return false; }
      return true;
    });
    axial.sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo) || a.lo - b.lo);
    const colsA = []; // each: list of spans
    const startA = c;
    for (const a of axial) {
      let k = colsA.findIndex((spans) => spans.every((s) => a.hi < s.lo || a.lo > s.hi));
      if (k < 0) { colsA.push([]); k = colsA.length - 1; }
      colsA[k].push(a);
      const col = startA + k;
      parts.push({ ref: a.x.ref, label: short(a.x), kind: 'axial', holes: [[a.r1, col], [a.r2, col]], desc: a.x.desc, polar: a.x.part === 'CP' || a.x.part === 'D' || a.x.part === 'LED' });
      take(a.r1, col); take(a.r2, col);
    }
    c = startA + colsA.length + 1;
    offR.forEach(placeOff);
    const cols = c + 1;
    const L = { kind: 'stripboard', rows, cols, rowNets, parts, links, cuts, off, notes };
    // drop cuts that separate nothing (e.g. after the last package, or between a pin and empty holes):
    // fewer cuts to make, and the board check must still be clean without each one
    if (W.verifyLayout && !W.verifyLayout(doc, L).length) {
      for (let i = cuts.length - 1; i >= 0; i--) { const cut = cuts.splice(i, 1)[0]; if (W.verifyLayout(doc, L).length) cuts.splice(i, 0, cut); }
    }
    return L;
  };

  // ---------------- breadboard ----------------
  // Full-size board: columns 1..N, rows a-e (top) and f-j (bottom), rails above and below.
  W.layoutBreadboard = function (doc) {
    const comps = W.packages(doc);
    const { label, gnd, railOf } = netInfo(doc);
    const notes = [];
    const railNets = [];
    for (const c of comps) for (const [, n] of c.pins) if (n && railOf(n) != null && !railNets.includes(n)) railNets.push(n);
    railNets.sort((a, b) => railOf(b) - railOf(a));
    // rails: top+ = highest rail, top− = ground, bottom+ = second rail, bottom− = ground
    const railRow = new Map();
    if (railNets[0]) railRow.set(railNets[0], 'T+');
    if (railNets[1]) railRow.set(railNets[1], 'B+');
    if (railNets[2]) notes.push(`More than two supply rails: ${label.get(railNets[2])} is given a normal column.`);
    const railUse = { 'T+': 0, 'T-': 0, 'B+': 0, 'B-': 0 };
    const nodes = []; // {col, half:'top'|'bot', net, free:[rows]}
    let col = 2;
    const parts = [], jumpers = [], off = [];
    const home = new Map(); // net -> [node,...]
    const holeOf = (node) => { const r = node.free.shift(); return { col: node.col, row: r }; };
    const newNode = (net, half = 'top') => {
      const n = { col: col++, half, net, free: half === 'top' ? ['a', 'b', 'c', 'd', 'e'] : ['j', 'i', 'h', 'g', 'f'] };
      nodes.push(n);
      return n;
    };
    // rails can be reached at any column: use the free rail hole nearest the other end
    const railTaken = { 'T+': new Set(), 'T-': new Set(), 'B+': new Set(), 'B-': new Set() };
    const railHole = (key, near) => {
      near = Math.max(1, near || 1);
      for (let d = 0; d < 200; d++) for (const c of [near - d, near + d]) {
        if (c >= 1 && !railTaken[key].has(c)) { railTaken[key].add(c); railUse[key] = Math.max(railUse[key], c); return { rail: key, col: c }; }
      }
    };
    const isRail = (net) => net === gnd || railRow.has(net);
    // a free hole on a net: rail, or a node with room (adding nodes + jumpers as needed)
    function holeFor(net, near, half) {
      if (net === gnd) return railHole(half === 'bot' ? 'B-' : 'T-', near);
      if (railRow.has(net)) return railHole(railRow.get(net), near);
      let list = home.get(net);
      if (!list) { list = [newNode(net)]; home.set(net, list); }
      let n = list.find((x) => x.free.length > 1) || null;
      if (!n) {
        const last = list[list.length - 1];
        const nn = newNode(net);
        const a = holeOf(last), b = holeOf(nn);
        jumpers.push({ a, b, net: label.get(net) || net });
        list.push(nn);
        n = nn;
      }
      return holeOf(n);
    }
    // join a package pin's own node to its net
    function attach(pinNode, net) {
      if (!net) return;
      if (net !== gnd && !railRow.has(net) && !home.has(net)) { pinNode.net = net; home.set(net, [pinNode]); return; }
      const a = holeOf(pinNode), b = holeFor(net, pinNode.col, pinNode.half);
      jumpers.push({ a, b, net: label.get(net) || net });
    }
    // parts in schematic order so connected nets land in nearby columns;
    // ICs straddle the centre (pins 1..n/2 on row f, n..n/2+1 on row e)
    for (const x of comps) {
      const k = classify(x);
      const pin = (pad) => (x.pins.find((p) => p[0] === String(pad)) || [])[1];
      if (k === 'dip' || k === 'dip28') {
        const half = k === 'dip' ? 4 : 14;
        const c0 = col;
        col = c0 + half + 1; // reserve the chip's columns before any net gets a new column
        const holes = [], pending = [];
        for (let i = 0; i < half; i++) {
          const top = { col: c0 + i, half: 'top', net: null, free: ['e', 'd', 'c', 'b', 'a'] };
          const bot = { col: c0 + i, half: 'bot', net: null, free: ['f', 'g', 'h', 'i', 'j'] };
          nodes.push(top, bot);
          holes.push({ col: c0 + i, row: bot.free.shift(), pad: i + 1 }, { col: c0 + i, row: top.free.shift(), pad: 2 * half - i });
          pending.push([bot, pin(i + 1)], [top, pin(2 * half - i)]);
        }
        for (const [nd, n] of pending) attach(nd, n);
        parts.push({ ref: x.ref, label: short(x), kind: 'dip', holes, desc: x.desc });
        if (k === 'dip28') notes.push(`${x.ref} (FV-1) is surface-mount: mount it on a SOIC-28 to DIP-28 adapter to use it on a breadboard.`);
      } else if (k === 'to92') {
        const c0 = col;
        col = c0 + 4; // reserve the transistor's columns first
        const holes = [], pending = [];
        [1, 2, 3].forEach((pad, i) => {
          const nd = { col: c0 + i, half: 'bot', net: null, free: ['j', 'i', 'h', 'g', 'f'] };
          nodes.push(nd);
          holes.push({ col: c0 + i, row: nd.free.shift(), pad });
          pending.push([nd, pin(pad)]);
        });
        for (const [nd, n] of pending) attach(nd, n);
        parts.push({ ref: x.ref, label: short(x), kind: 'to92', holes, desc: x.desc });
      } else if (k === 'axial') {
        const [n1, n2] = [x.pins[0][1], x.pins[1][1]];
        if (!n1 || !n2) { notes.push(`${x.ref} has an unconnected lead and was left off.`); continue; }
        let a, b;
        if (isRail(n1) && !isRail(n2)) { b = holeFor(n2); a = holeFor(n1, b.col); }
        else { a = holeFor(n1); b = holeFor(n2, a.col); }
        parts.push({ ref: x.ref, label: short(x), kind: 'axial', holes: [a, b], desc: x.desc, polar: x.part === 'CP' || x.part === 'D' || x.part === 'LED' });
      } else if (k === 'off') {
        const ps = x.pins.filter((p) => p[1]);
        const first = ps.find((p) => !isRail(p[1]));
        const anchor = first ? holeFor(first[1]) : null;
        off.push({ ref: x.ref, desc: x.desc, label: short(x), pins: ps.map(([pad, n]) => ({ pad, ...(first && pad === first[0] ? anchor : holeFor(n, anchor ? anchor.col : col)), net: label.get(n) || n })) });
      }
    }
    const cols = Math.max(col + 1, 2 + Math.max(...Object.values(railUse)) * 2 + 1, 30);
    if (cols > 63) notes.push(`This needs ${cols} columns, more than one full-size breadboard (63). Use two boards side by side, joining their rails.`);
    const railLabels = {};
    for (const [n, k] of railRow) railLabels[k] = label.get(n) || n;
    return { kind: 'breadboard', cols, nodes, parts, jumpers, off, notes, label, railLabels, pkgPins: comps };
  };

  // ---------------- checking a layout against the schematic ----------------
  // Rebuilds connectivity from holes, strips/columns, cuts, links and jumpers, then checks
  // that every pair of package pins is joined on the board exactly when it is in the circuit.
  W.verifyLayout = function (doc, L) {
    const comps = W.packages(doc);
    const parent = new Map();
    const find = (a) => { if (!parent.has(a)) parent.set(a, a); while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
    const union = (a, b) => parent.set(find(a), find(b));
    const padHole = new Map(); // "ref:pad" -> hole key
    const K = L.kind === 'stripboard' ? ([r, c]) => `s${r},${c}` : (h) => (h.rail ? `R${h.rail[1] === '+' ? h.rail : 'GND'}` : `n${h.col}${'abcde'.includes(h.row) ? 't' : 'b'}`);
    if (L.kind === 'stripboard') {
      const cut = new Set(L.cuts.map(([r, c]) => r + ',' + c));
      for (let r = 0; r < L.rows; r++) for (let c = 0; c + 1 < L.cols; c++) if (!cut.has(r + ',' + c) && !cut.has(r + ',' + (c + 1))) union(`s${r},${c}`, `s${r},${c + 1}`);
      for (const l of L.links) union(`s${l.r1},${l.c}`, `s${l.r2},${l.c}`);
      for (const p of L.parts) {
        if (p.kind === 'axial') {
          const c = comps.find((x) => x.ref === p.ref);
          padHole.set(p.ref + ':' + c.pins[0][0], K(p.holes[0])); padHole.set(p.ref + ':' + c.pins[1][0], K(p.holes[1]));
        } else if (p.kind === 'to92') p.holes.forEach((h, i) => padHole.set(p.ref + ':' + (i + 1), K(h)));
        else for (let i = 0; i < p.half; i++) { padHole.set(p.ref + ':' + (i + 1), `s${p.holes[0][0] + i},${p.cl}`); padHole.set(p.ref + ':' + (2 * p.half - i), `s${p.holes[0][0] + i},${p.cl + p.gap}`); }
      }
      for (const o of L.off) for (const q of o.pins) padHole.set(o.ref + ':' + q.pad, K([q.r, q.c]));
    } else {
      for (const j of L.jumpers) union(K(j.a), K(j.b));
      for (const p of L.parts) {
        if (p.kind === 'axial') {
          const c = comps.find((x) => x.ref === p.ref);
          padHole.set(p.ref + ':' + c.pins[0][0], K(p.holes[0])); padHole.set(p.ref + ':' + c.pins[1][0], K(p.holes[1]));
        } else p.holes.forEach((h) => padHole.set(p.ref + ':' + h.pad, K(h)));
      }
      for (const o of L.off) for (const q of o.pins) padHole.set(o.ref + ':' + q.pad, K(q));
    }
    const problems = [];
    const pins = [];
    const seenPad = new Set();
    for (const c of comps) for (const [pad, n] of c.pins) {
      seenPad.add(c.ref + ':' + pad);
      if (!n) continue;
      const h = padHole.get(c.ref + ':' + pad);
      if (!h) { if (L.parts.some((p) => p.ref === c.ref) || L.off.some((o) => o.ref === c.ref)) problems.push(`${c.ref} pin ${pad} has no hole`); continue; }
      pins.push({ id: c.ref + '.' + pad, net: n, root: find(h) });
    }
    // unused chip pins (half B of an op-amp, NC pins) must not end up joined to anything either
    for (const [k, h] of padHole) if (!seenPad.has(k) || !(comps.find((c) => c.ref === k.slice(0, k.lastIndexOf(':'))) || { pins: [] }).pins.some(([pd, n]) => n && k.endsWith(':' + pd)))
      pins.push({ id: k.replace(/:(?=[^:]*$)/, '.'), net: '(unused ' + k + ')', root: find(h) });
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
      const same = pins[i].net === pins[j].net, joined = pins[i].root === pins[j].root;
      if (same && !joined) problems.push(`${pins[i].id} and ${pins[j].id} should be joined but aren't`);
      if (!same && joined) problems.push(`${pins[i].id} and ${pins[j].id} are shorted together`);
      if (problems.length > 20) return problems;
    }
    return problems;
  };

  // ---------------- drawing ----------------
  const P = 12; // pitch in px
  const holeName = (h) => (h.rail ? `${{ 'T+': 'top +', 'T-': 'top −', 'B+': 'bottom +', 'B-': 'bottom −' }[h.rail]} rail, column ${h.col}` : `${h.row}${h.col}`);
  W.holeName = holeName;

  W.drawStripboard = function (L) {
    const ox = 46, oy = 16, w = ox + L.cols * P + 10, h = oy + L.rows * P + 10;
    const X = (c) => ox + c * P + P / 2, Y = (r) => oy + r * P + P / 2;
    let s = `<svg class="board" viewBox="0 0 ${w} ${h}" width="${w * 1.3}" height="${h * 1.3}">`;
    s += `<rect x="${ox - 2}" y="${oy - 2}" width="${L.cols * P + 4}" height="${L.rows * P + 4}" class="b-pcb"/>`;
    for (let r = 0; r < L.rows; r++) {
      s += `<rect x="${ox}" y="${oy + r * P + 1.5}" width="${L.cols * P}" height="${P - 3}" class="b-strip"/>`;
      const rn = L.rowNets[r];
      s += `<text x="${ox - 4}" y="${Y(r) + 3}" class="b-rowlab" text-anchor="end">${W.rowLetter(r)}${rn && rn.label ? ' ' + W.esc(rn.label).slice(0, 6) : ''}</text>`;
      for (let c = 0; c < L.cols; c++) s += `<circle cx="${X(c)}" cy="${Y(r)}" r="1.4" class="b-hole"/>`;
    }
    for (let c = 0; c < L.cols; c += 5) s += `<text x="${X(c)}" y="${oy - 5}" class="b-collab" text-anchor="middle">${c + 1}</text>`;
    for (const [r, c] of L.cuts) s += `<path d="M${X(c) - 4} ${Y(r) - 4}L${X(c) + 4} ${Y(r) + 4}M${X(c) + 4} ${Y(r) - 4}L${X(c) - 4} ${Y(r) + 4}" class="b-cut"/>`;
    for (const l of L.links) s += `<line x1="${X(l.c)}" y1="${Y(l.r1)}" x2="${X(l.c)}" y2="${Y(l.r2)}" class="b-link"/><circle cx="${X(l.c)}" cy="${Y(l.r1)}" r="2.2" class="b-link-end"/><circle cx="${X(l.c)}" cy="${Y(l.r2)}" r="2.2" class="b-link-end"/>`;
    for (const p of L.parts) {
      if (p.kind === 'axial') {
        const [[r1, c1], [r2]] = p.holes;
        const y1 = Y(Math.min(r1, r2)), y2 = Y(Math.max(r1, r2));
        s += `<line x1="${X(c1)}" y1="${y1}" x2="${X(c1)}" y2="${y2}" class="b-lead"/>`;
        const mid = (y1 + y2) / 2, bh = Math.min(y2 - y1 - 4, 22);
        s += `<rect x="${X(c1) - 3.5}" y="${mid - bh / 2}" width="7" height="${bh}" rx="2" class="b-body ${p.ref.startsWith('C') ? 'cap' : p.ref.startsWith('D') ? 'dio' : ''}"/>`;
        s += `<text x="${X(c1)}" y="${mid}" class="b-plab" transform="rotate(-90 ${X(c1)} ${mid})" text-anchor="middle" dy="2">${W.esc(p.ref)}</text>`;
        if (p.polar) { const plusR = p.holes[0][0]; s += `<text x="${X(c1) + 4}" y="${Y(plusR) + (plusR < r2 ? -2 : 7)}" class="b-pol">${p.ref.startsWith('C') ? '+' : 'k'}</text>`; }
      } else if (p.kind === 'to92') {
        const c = p.holes[0][1], r0 = p.holes[0][0];
        s += `<rect x="${X(c) - 5}" y="${Y(r0) - 6}" width="10" height="${P * 2 + 12}" rx="5" class="b-body semi"/>`;
        s += `<text x="${X(c) - 7}" y="${Y(r0 + 1) + 3}" class="b-plab" text-anchor="end">${W.esc(p.ref)}</text>`;
      } else {
        const r0 = p.holes[0][0];
        s += `<rect x="${X(p.cl) - 4}" y="${Y(r0) - 6}" width="${p.gap * P + 8}" height="${(p.half - 1) * P + 12}" rx="2" class="b-body chip"/>`;
        s += `<circle cx="${X(p.cl) + 3}" cy="${Y(r0) - 1}" r="1.6" class="b-dot"/><text x="${(X(p.cl) + X(p.cl + p.gap)) / 2}" y="${Y(r0) + (p.half - 1) * P / 2 + 3}" class="b-plab" text-anchor="middle">${W.esc(p.ref)}</text>`;
      }
    }
    for (const o of L.off) for (const q of o.pins) s += `<circle cx="${X(q.c)}" cy="${Y(q.r)}" r="3" class="b-pad"/><text x="${X(q.c)}" y="${Y(q.r) - 4}" class="b-offlab" text-anchor="middle">${W.esc(o.ref)}${o.pins.length > 1 ? '.' + q.pad : ''}</text>`;
    return s + '</svg>';
  };

  W.drawBreadboard = function (L) {
    const ox = 20, rows = ['T+', 'T-', null, 'a', 'b', 'c', 'd', 'e', null, 'f', 'g', 'h', 'i', 'j', null, 'B+', 'B-'];
    const w = ox + L.cols * P + 20, h = 20 + rows.length * P + 10;
    const X = (c) => ox + c * P, rowY = {};
    rows.forEach((r, i) => { if (r) rowY[r] = 20 + i * P; });
    const at = (hl) => [X(hl.col), rowY[hl.rail || hl.row]];
    let s = `<svg class="board" viewBox="0 0 ${w} ${h}" width="${w * 1.3}" height="${h * 1.3}"><rect x="4" y="6" width="${w - 8}" height="${h - 10}" rx="6" class="b-bb"/>`;
    for (const r of ['T+', 'T-', 'B+', 'B-']) s += `<line x1="${X(1)}" y1="${rowY[r]}" x2="${X(L.cols)}" y2="${rowY[r]}" class="b-rail ${r.endsWith('+') ? 'pos' : 'neg'}"/><text x="8" y="${rowY[r] + 3}" class="b-rowlab">${r[1] === '+' ? '+' : '−'}</text>`;
    for (const r of 'abcdefghij') { s += `<text x="${X(0) + 2}" y="${rowY[r] + 3}" class="b-rowlab">${r}</text>`; for (let c = 1; c <= L.cols; c++) s += `<circle cx="${X(c)}" cy="${rowY[r]}" r="1.6" class="b-hole"/>`; }
    for (const r of ['T+', 'T-', 'B+', 'B-']) for (let c = 1; c <= L.cols; c++) s += `<circle cx="${X(c)}" cy="${rowY[r]}" r="1.6" class="b-hole"/>`;
    for (let c = 1; c <= L.cols; c += 5) s += `<text x="${X(c)}" y="16" class="b-collab" text-anchor="middle">${c}</text>`;
    for (const n of L.nodes) if (n.net) s += `<text x="${X(n.col)}" y="${(n.half === 'top' ? rowY.a - 4 : rowY.j + 8)}" class="b-netlab" text-anchor="middle">${W.esc(String(L.label.get(n.net) || n.net).slice(0, 5))}</text>`;
    for (const j of L.jumpers) { const [x1, y1] = at(j.a), [x2, y2] = at(j.b); s += `<path d="M${x1} ${y1}Q${(x1 + x2) / 2} ${Math.min(y1, y2) - 10} ${x2} ${y2}" class="b-link" fill="none"/>`; }
    for (const p of L.parts) {
      if (p.kind === 'axial') {
        const [x1, y1] = at(p.holes[0]), [x2, y2] = at(p.holes[1]);
        s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="b-lead"/>`;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        s += `<rect x="${mx - 8}" y="${my - 3.5}" width="16" height="7" rx="2" class="b-body ${p.ref.startsWith('C') ? 'cap' : p.ref.startsWith('D') ? 'dio' : ''}" transform="rotate(${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI} ${mx} ${my})"/><text x="${mx}" y="${my - 6}" class="b-plab" text-anchor="middle">${W.esc(p.ref)}</text>`;
      } else {
        const xs = p.holes.map((q) => X(q.col)), ys = p.holes.map((q) => rowY[q.row]);
        const x1 = Math.min(...xs) - 5, x2 = Math.max(...xs) + 5, y1 = Math.min(...ys) - 5, y2 = Math.max(...ys) + 5;
        s += `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" rx="3" class="b-body ${p.kind === 'to92' ? 'semi' : 'chip'}"/><text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 + 3}" class="b-plab" text-anchor="middle">${W.esc(p.ref)}</text>`;
      }
    }
    for (const o of L.off) for (const q of o.pins) { const [x, y] = at(q); s += `<circle cx="${x}" cy="${y}" r="3" class="b-pad"/><text x="${x}" y="${y + 9}" class="b-offlab" text-anchor="middle">${W.esc(o.ref)}${o.pins.length > 1 ? '.' + q.pad : ''}</text>`; }
    return s + '</svg>';
  };

  // ---------------- build sheet ----------------
  W.buildSheet = function (doc, L) {
    const pos = L.kind === 'stripboard' ? ([r, c]) => `${W.rowLetter(r)}${c + 1}` : (h) => holeName(h);
    let s = '';
    if (L.notes.length) s += `<h4>Notes</h4><ul class="tips">${L.notes.map((n) => `<li>${W.esc(n)}</li>`).join('')}</ul>`;
    if (L.kind === 'stripboard') {
      s += `<p class="note">Board: ${L.cols} holes wide × ${L.rows} strips. Strips run left to right. Rows are lettered from the top; columns numbered from the left. The copper side is underneath, so cut the strips from the back.</p>`;
      const cuts = [...new Set(L.cuts.map(pos))];
      s += `<h4>1. Cut the strips (${cuts.length})</h4><p>${cuts.join(', ') || 'No cuts needed.'}</p>`;
      s += `<h4>2. Wire links (${L.links.length})</h4><table class="bom-table"><tr><th>From</th><th>To</th><th>Net</th></tr>${L.links.map((l) => `<tr><td>${W.rowLetter(l.r1)}${l.c + 1}</td><td>${W.rowLetter(l.r2)}${l.c + 1}</td><td>${W.esc(l.net)}</td></tr>`).join('')}</table>`;
    } else {
      s += `<p class="note">Full-size breadboard, columns numbered from the left. In each column, holes a–e are joined, and f–j are joined. Rails: top + is ${W.esc(L.railLabels['T+'] || 'unused')}, bottom + is ${W.esc(L.railLabels['B+'] || 'unused')}, both − rails are ground (join the two − rails with a wire).</p>`;
      s += `<h4>1. Jumper wires (${L.jumpers.length})</h4><table class="bom-table"><tr><th>From</th><th>To</th><th>Net</th></tr>${L.jumpers.map((j) => `<tr><td>${pos(j.a)}</td><td>${pos(j.b)}</td><td>${W.esc(j.net)}</td></tr>`).join('')}</table>`;
    }
    s += `<h4>3. Parts</h4><table class="bom-table"><tr><th>Part</th><th>Holes</th><th>What</th></tr>${L.parts.map((p) => {
      let where;
      if (L.kind === 'stripboard' && p.kind === 'axial') where = p.holes.map(pos).join(' – ') + (p.polar ? (p.ref.startsWith('C') ? ' (+ in ' + pos(p.holes[0]) + ')' : ' (band/cathode in ' + pos(p.holes[0]) + ')') : '');
      else if (L.kind === 'stripboard' && p.kind === 'to92') where = `legs 1–2–3 in ${p.holes.map(pos).join(', ')}`;
      else if (L.kind === 'stripboard') where = `pin 1 in ${pos(p.holes[0])}, pins 1–${p.half} down column ${p.cl + 1}, pins ${p.half + 1}–${2 * p.half} up column ${p.cl + p.gap + 1}`;
      else if (p.kind === 'axial') where = p.holes.map(pos).join(' – ') + (p.polar ? (p.ref.startsWith('C') ? ` (+ in ${pos(p.holes[0])})` : ` (cathode in ${pos(p.holes[0])})`) : '');
      else where = p.holes.map((q) => `${q.pad}: ${pos(q)}`).join(', ');
      return `<tr><td>${W.esc(p.label)}</td><td>${W.esc(where)}</td><td>${W.esc(p.desc)}</td></tr>`;
    }).join('')}</table>`;
    s += `<h4>4. Off-board wiring</h4><table class="bom-table"><tr><th>Part</th><th>Wire from</th><th>What</th></tr>${L.off.map((o) => `<tr><td>${W.esc(o.label)}</td><td>${o.pins.map((q) => `${o.pins.length > 1 ? (o.ref.startsWith('VR') ? 'lug ' : 'pin ') + q.pad + ' → ' : ''}${pos(L.kind === 'stripboard' ? [q.r, q.c] : q)} (${W.esc(q.net)})`).join('<br>')}</td><td>${W.esc(o.desc)}</td></tr>`).join('')}</table>`;
    s += `<p class="note">Lead order for transistors and regulators varies by maker; legs 1–2–3 follow the parts list (e.g. E-B-C). Check against your part's datasheet before soldering.</p>`;
    return s;
  };
})();
