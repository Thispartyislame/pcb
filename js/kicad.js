// Importing KiCad schematics (.kicad_sch) and boards (.kicad_pcb).
// Schematic: parts are placed where KiCad had them and KiCad's wires are kept. Connectivity is
// worked out from the KiCad file itself (wires, junctions, labels, power symbols, pin positions);
// the finished drawing is checked against it, and if anything differs the import falls back to
// a labelled layout that is correct by construction.
// Board: connectivity comes from each pad's net, and the drawing uses the labelled layout.
(function () {
  const W = (window.W = window.W || {});

  // ---------------- S-expressions ----------------
  function parseSexpr(text) {
    let i = 0;
    const n = text.length;
    function next() {
      while (i < n) {
        const ch = text[i];
        if (ch === '(') { i++; const list = []; for (;;) { const t = next(); if (t === ')') return list; if (t === undefined) return list; list.push(t); } }
        if (ch === ')') { i++; return ')'; }
        if (ch === '"') {
          let s = ''; i++;
          while (i < n && text[i] !== '"') { if (text[i] === '\\' && i + 1 < n) { i++; s += text[i] === 'n' ? '\n' : text[i]; } else s += text[i]; i++; }
          i++; return { s };
        }
        if (/\s/.test(ch)) { i++; continue; }
        let a = '';
        while (i < n && !/[\s()"]/.test(text[i])) a += text[i++];
        return a;
      }
      return undefined;
    }
    return next();
  }
  const str = (v) => (v && typeof v === 'object' && 's' in v ? v.s : v);
  const head = (node) => (Array.isArray(node) ? str(node[0]) : null);
  const kids = (node, name) => (Array.isArray(node) ? node.filter((c) => Array.isArray(c) && head(c) === name) : []);
  const kid = (node, name) => kids(node, name)[0];
  const prop = (node, key) => { const p = kids(node, 'property').find((c) => str(c[1]) === key); return p ? str(p[2]) : null; };
  const atOf = (node) => { const a = kid(node, 'at'); return a ? [parseFloat(a[1]), parseFloat(a[2]), parseFloat(a[3] || 0)] : [0, 0, 0]; };
  W.parseSexpr = parseSexpr;

  // ---------------- classifying KiCad symbols / footprints ----------------
  const POT_TAPER = (v) => { const m = String(v).match(/\b([ABC])\s*\d|\d[\d.]*\s*[kKmM]?\s*([ABC])\b/); const t = m ? (m[1] || m[2]) : 'B'; return { A: 'A (log)', B: 'B (linear)', C: 'C (reverse log)' }[t]; };
  const POT_VALUE = (v) => { const m = String(v).match(/(\d[\d.]*\s*[kKmM]?\d*)/); return m ? m[1].replace(/\s/g, '') : '100k'; };
  function matchModel(kind, text, fallback) {
    const keys = Object.keys(W.MODELS[kind]);
    const t = String(text || '').toLowerCase().replace(/[\s-]/g, '');
    return keys.find((k) => t.includes(k.toLowerCase().replace(/ \(.*\)/, '').replace(/[\s-]/g, ''))) || fallback;
  }
  // power net names -> volts (null: not a supply)
  function powerVolts(name) {
    const s = String(name).trim();
    if (/^(gnd|gnda|gndd|gndref|gndpwr|earth|0v?|vss|agnd|dgnd)$/i.test(s)) return 0;
    let m = s.match(/^([+-])?(\d+)(?:[.vV,](\d+))?\s*v?$/i);
    if (m && (m[1] || /v/i.test(s))) { const v = parseFloat(m[2] + (m[3] ? '.' + m[3] : '')); return m[1] === '-' ? -v : v; }
    const wr = s.match(/^v([pm])(\d+)(?:_(\d+))?$/i);
    if (wr) { const v = parseFloat(wr[2] + (wr[3] ? '.' + wr[3] : '')); return wr[1].toLowerCase() === 'm' ? -v : v; }
    if (/^(vcc|vdd|v\+|vbat|vin|9v|\+?vs)$/i.test(s)) return 'assume';
    if (/^(vee|v-|-vs)$/i.test(s)) return 'assumeNeg';
    return null;
  }

  // A named supply net (+3V3, 5V...) that a part's output drives (a regulator's OUT) is not a supply
  // to add: making it one would put an ideal source in parallel with that output. Such nets become
  // plain named connections (the "pwr_" prefix removed when that name is free). Returns old -> new.
  const DRIVES = { reg: ['out'] };
  function drivenSupplies(items, supplies) {
    const ren = new Map();
    const used = new Set(items.flatMap((it) => Object.values(it.nodes)));
    for (const it of items) for (const pin of DRIVES[it.type] || []) {
      const n = it.nodes[pin];
      if (n == null || supplies[n] == null || ren.has(n)) continue;
      delete supplies[n];
      const plain = n.replace(/^pwr_/, '');
      ren.set(n, used.has(plain) ? n : plain);
    }
    for (const it of items) for (const k of Object.keys(it.nodes)) if (ren.has(it.nodes[k])) it.nodes[k] = ren.get(it.nodes[k]);
    return ren;
  }

  // Classify one symbol instance (or footprint) from its library name, reference, value and
  // pins. Returns {type, props, map: kicadPin -> wamplamePin} or {skip, why}.
  function classify(lib, ref, value, pins, unit) {
    const L = String(lib).toLowerCase(), V = String(value || ''), R = String(ref || '').toUpperCase();
    const names = pins.map((p) => String(p.name || '').toUpperCase());
    const byName = (want) => { const p = pins.find((q) => String(q.name || '').toUpperCase() === want); return p ? p.number : null; };
    const nums = pins.map((p) => p.number);
    const two = () => ({ [nums[0]]: '1', [nums[1]]: '2' });
    if (/fv-?1\b/i.test(L + ' ' + V) && pins.length >= 28) return { type: 'fv1', props: {}, map: Object.fromEntries(nums.map((n) => [n, n])) };
    if (/24lc32|24c32|eeprom/i.test(L + ' ' + V) && pins.length === 8) return { type: 'eeprom', props: {}, map: Object.fromEntries(nums.map((n) => [n, n])) };
    if (/78l33|78l05|7805|lm1117|ams1117|regulator|lm78/i.test(L + ' ' + V)) {
      const vin = byName('VI') || byName('IN') || byName('VIN'), vo = byName('VO') || byName('OUT') || byName('VOUT'), g = byName('GND') || byName('ADJ');
      if (vin && vo && g) return { type: 'reg', props: { model: /05|5v/i.test(V + L) && !/3\.?3/.test(V + L) ? '78L05 (5 V)' : /1117/.test(V + L) ? 'LM1117-3.3 (3.3 V)' : '78L33 (3.3 V)' }, map: { [vin]: 'in', [vo]: 'out', [g]: 'gnd' } };
    }
    if (/crystal|xtal/.test(L)) return { type: 'crystal', props: { value: (V.match(/[\d.]+\s*[kKmM]?/) || ['32.768k'])[0].replace(/\s/g, '') }, map: two() };
    if (/pot|trim/.test(L) && pins.length === 3) return { type: 'pot', props: { value: POT_VALUE(V), taper: POT_TAPER(V), pos: 0.5 }, map: { [nums.find((n) => n === '1') || nums[0]]: '1', [nums.find((n) => n === '2') || nums[1]]: '2', [nums.find((n) => n === '3') || nums[2]]: '3' } };
    if ((/^(r|r_small|r_us|r_small_us|resistor)/.test(L.split(':').pop()) || /^R\d/.test(R)) && pins.length === 2) return { type: 'resistor', props: { value: V || '10k' }, map: two() };
    if ((/^(c|cp|c_small|cp_small|c_polarized|cp1|capacitor)/.test(L.split(':').pop()) || /^C\d/.test(R)) && pins.length === 2) {
      const pol = /cp|polar|elec/.test(L.split(':').pop());
      return { type: 'capacitor', props: { value: V.replace(/\s*\/.*$/, '') || '100n', kind: pol ? 'Electrolytic (+ on left)' : 'Film / ceramic' }, map: two() };
    }
    if ((/^(l|l_small|inductor)/.test(L.split(':').pop()) || /^L\d/.test(R)) && pins.length === 2) return { type: 'inductor', props: { value: V || '100m' }, map: two() };
    if ((/led|diode|^d$|^d_|:d$|:d_|1n4|1n9|1n3|bat4|1n5/.test(L) || /^D\d/.test(R)) && pins.length === 2) {
      const k = byName('K') || '1', a = byName('A') || '2';
      const led = /led/.test(L) || /led/i.test(V);
      return { type: 'diode', props: { model: led ? (/green|grn/i.test(V) ? 'LED (green)' : 'LED (red)') : matchModel('diode', V + ' ' + L, '1N4148') }, map: { [k]: 'k', [a]: 'a' } };
    }
    if (names.includes('B') && names.includes('C') && names.includes('E')) {
      const pnp = /pnp|2n3906|2n5087|bc55[6-9]|bc56[0-9]|ac12|2n404|oc[4-7]\d/.test(L + ' ' + V.toLowerCase()) || (!!matchModel('pnp', V + ' ' + L, null) && !matchModel('npn', V + ' ' + L, null));
      return { type: pnp ? 'pnp' : 'npn', props: { model: matchModel(pnp ? 'pnp' : 'npn', V + ' ' + L, pnp ? '2N3906' : '2N3904') }, map: { [byName('B')]: 'b', [byName('C')]: 'c', [byName('E')]: 'e' } };
    }
    if (names.includes('G') && names.includes('D') && names.includes('S')) {
      const jfet = /jfet|njf|j20|j11|2n54|2n58|mpf|jf|q_nj/.test(L + ' ' + V.toLowerCase());
      if (/pjf|pmos|q_pj|q_pmos/.test(L)) return { skip: true, why: 'P-channel FETs are not supported yet' };
      return { type: jfet ? 'njf' : 'nmos', props: { model: jfet ? matchModel('njf', V + ' ' + L, 'J201') : matchModel('nmos', V + ' ' + L, 'BS170') }, map: { [byName('G')]: 'g', [byName('D')]: 'd', [byName('S')]: 's' } };
    }
    // OTA (CA3080): pins by their real numbers (2 -, 3 +, 4 V-, 5 IABC, 6 out, 7 V+)
    if (/ca3080|ota\b/i.test(L + ' ' + V) && nums.includes('5') && nums.includes('6')) return { type: 'ota', props: {}, map: Object.fromEntries(['2', '3', '4', '5', '6', '7'].filter((n) => nums.includes(n)).map((n) => [n, n])) };
    // triode section of a 12AX7-family tube (plate/anode, grid, cathode); the heater unit is skipped
    if (/ecc8[1-3]|12a[xtu]7|triode|valve/i.test(L + ' ' + V)) {
      const pa = byName('P') || byName('A') || byName('PLATE') || byName('ANODE'), gg = byName('G') || byName('GRID'), kk = byName('K') || byName('CATHODE');
      if (pa && gg && kk) return { type: 'triode', props: { model: /ecc81|12at7/i.test(L + V) ? '12AT7' : /ecc82|12au7/i.test(L + V) ? '12AU7' : '12AX7' }, map: { [pa]: 'p', [gg]: 'g', [kk]: 'k' } };
      return { skip: true, why: 'tube heater (not simulated; wire it separately)' };
    }
    // op-amp unit: +, - and an output
    const plus = pins.find((p) => p.name === '+'), minus = pins.find((p) => p.name === '-');
    const out = pins.find((p) => p.type === 'output' || p.name === '~' || /^out/i.test(p.name || ''));
    if (plus && minus && out) return { type: 'opamp', props: { model: matchModel('opamp', V + ' ' + L, 'TL072') }, map: { [plus.number]: '+', [minus.number]: '-', [out.number]: 'o' } };
    if (pins.length === 2 && pins.every((p) => /^v[+-]|^v[cde]{2}|^v[sd]{2}$/i.test(p.name || ''))) return { skip: true, why: 'op-amp power unit (Wamplame powers op-amps from the supply automatically)' };
    if (/sw_spdt|spdt/.test(L) && pins.length === 3) return { type: 'spdt', props: { pos: 'A' }, map: { [nums[0]]: 'a', [nums[1]]: 'c', [nums[2]]: 'b' } };
    if (/sw_spst|sw_push|spst|switch/.test(L) && pins.length === 2) return { type: 'spst', props: { pos: 'Closed' }, map: two() };
    if (/audiojack|jack|^j\d/.test(L + ' ' + R.toLowerCase())) return { jack: true };
    return { skip: true, why: `"${lib}" isn't a part type Wamplame knows` };
  }

  // ---------------- schematic ----------------
  const U = 10 / 1.27; // KiCad mm -> Wamplame units (1.27 mm grid = 10 units)
  const key = (x, y) => Math.round(x * 100) + ',' + Math.round(y * 100);

  W.importKicadSch = function (text) {
    const root = parseSexpr(text);
    if (head(root) !== 'kicad_sch') throw new Error("this isn't a KiCad schematic (.kicad_sch from KiCad 6 or newer)");
    const warnings = [];
    if (kids(root, 'sheet').length) warnings.push('This schematic has sub-sheets. Only the top sheet was imported.');
    const libs = {};
    for (const s of kids(kid(root, 'lib_symbols'), 'symbol')) libs[str(s[1])] = s;
    function libPins(name, unit) {
      let sym = libs[name];
      if (!sym) return [];
      const ext = kid(sym, 'extends');
      if (ext && libs[str(ext[1])]) sym = libs[str(ext[1])];
      const out = [];
      const subs = kids(sym, 'symbol');
      const walk = (node, u, st) => {
        for (const p of kids(node, 'pin')) {
          const at = atOf(p);
          out.push({ type: str(p[1]), x: at[0], y: at[1], name: str((kid(p, 'name') || [])[1]), number: str((kid(p, 'number') || [])[1]), hidden: p.some((t) => str(t) === 'hide') || !!kids(p, 'hide').find((h) => str(h[1]) === 'yes'), u, st });
        }
      };
      walk(sym, 0, 0);
      for (const s of subs) { const m = str(s[1]).match(/_(\d+)_(\d+)$/); walk(s, m ? +m[1] : 0, m ? +m[2] : 0); }
      return out.filter((p) => (p.u === 0 || p.u === unit) && (p.st === 0 || p.st === 1));
    }
    const isPowerLib = (name) => { const s = libs[name]; return !!(s && kid(s, 'power')); };

    // geometry
    const wires = kids(root, 'wire').map((w) => { const pts = kids(kid(w, 'pts'), 'xy'); return [parseFloat(pts[0][1]), parseFloat(pts[0][2]), parseFloat(pts[1][1]), parseFloat(pts[1][2])]; });
    const labels = [...kids(root, 'label'), ...kids(root, 'global_label'), ...kids(root, 'hierarchical_label')].map((l) => { const a = atOf(l); return { text: str(l[1]), x: a[0], y: a[1], a: a[2] }; });
    const noConn = new Set(kids(root, 'no_connect').map((n) => { const a = atOf(n); return key(a[0], a[1]); }));
    const onWire = (x, y) => wires.some(([x1, y1, x2, y2]) => {
      const cross = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
      return Math.abs(cross) < 1e-3 && x >= Math.min(x1, x2) - 1e-3 && x <= Math.max(x1, x2) + 1e-3 && y >= Math.min(y1, y2) - 1e-3 && y <= Math.max(y1, y2) + 1e-3;
    });

    // symbol pin positions; the transform is chosen per symbol (rotation sense and mirror
    // order) so its pins land on the drawing's wires and labels
    // v bits: 1 = rotation sense, 2 = mirror before rotation, 4 = mirror axis meaning swapped
    const T = (px, py, X, Y, ang, mir, v) => {
      let x = px, y = py;
      const m = v & 4 ? { x: 'y', y: 'x' }[mir] : mir;
      const mirror = () => { if (m === 'x') y = -y; else if (m === 'y') x = -x; };
      if (v & 2) mirror();
      const r = ((v & 1 ? -ang : ang) * Math.PI) / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r));
      [x, y] = [x * c - y * s, x * s + y * c];
      if (!(v & 2)) mirror();
      return [X + x, Y - y];
    };
    const syms = kids(root, 'symbol').map((s) => {
      const lib = str((kid(s, 'lib_name') || kid(s, 'lib_id'))[1]);
      const at = atOf(s), mir = kid(s, 'mirror') ? str(kid(s, 'mirror')[1]) : null;
      const unit = kid(s, 'unit') ? +kid(s, 'unit')[1] : 1;
      return { node: s, lib, libId: str(kid(s, 'lib_id')[1]), at, mir, unit, ref: prop(s, 'Reference') || '?', value: prop(s, 'Value') || '', pins: libPins(lib, unit), power: isPowerLib(lib) };
    });
    const anchor = new Set();
    for (const w of wires) { anchor.add(key(w[0], w[1])); anchor.add(key(w[2], w[3])); }
    for (const l of labels) anchor.add(key(l.x, l.y));
    // one convention for the whole file: the one under which the most pins land on wires,
    // labels, no-connect marks or other pins (a real KiCad file is self-consistent)
    const pinScore = (v) => {
      const pos = new Map();
      for (const s of syms) for (const p of s.pins) { const [x, y] = T(p.x, p.y, s.at[0], s.at[1], s.at[2], s.mir, v); const k = key(x, y); pos.set(k, (pos.get(k) || 0) + 1); }
      let n = 0;
      for (const s of syms) for (const p of s.pins) {
        if (p.hidden) continue;
        const [x, y] = T(p.x, p.y, s.at[0], s.at[1], s.at[2], s.mir, v), k = key(x, y);
        if (anchor.has(k) || noConn.has(k) || onWire(x, y) || pos.get(k) > 1) n++;
      }
      return n;
    };
    let bestV = 0, bestS = -1;
    for (let v = 0; v < 8; v++) { const sc = pinScore(v); if (sc > bestS) { bestS = sc; bestV = v; } }
    for (const s of syms) s.v = bestV;
    const pinPts = new Map();
    const place = () => { pinPts.clear(); for (const s of syms) for (const p of s.pins) { const [x, y] = T(p.x, p.y, s.at[0], s.at[1], s.at[2], s.mir, s.v); p.X = x; p.Y = y; const k = key(x, y); pinPts.set(k, (pinPts.get(k) || 0) + 1); } };
    place();

    // KiCad connectivity
    const par = new Map();
    const find = (a) => { if (!par.has(a)) par.set(a, a); while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
    const union = (a, b) => par.set(find(a), find(b));
    for (const w of wires) union(key(w[0], w[1]), key(w[2], w[3]));
    const pts = new Set([...anchor, ...pinPts.keys()]);
    for (const k of pts) { const [x, y] = k.split(',').map((v) => v / 100); wires.forEach((w) => { const cross = (w[2] - w[0]) * (y - w[1]) - (w[3] - w[1]) * (x - w[0]); if (Math.abs(cross) < 1e-3 && x >= Math.min(w[0], w[2]) - 1e-3 && x <= Math.max(w[0], w[2]) + 1e-3 && y >= Math.min(w[1], w[3]) - 1e-3 && y <= Math.max(w[1], w[3]) + 1e-3) union(k, key(w[0], w[1])); }); }
    for (const l of labels) union(key(l.x, l.y), 'LBL:' + l.text);
    for (const s of syms) if (s.power) for (const p of s.pins) union(key(p.X, p.Y), 'PWR:' + s.value);
    // hidden power pins join the net of the same name (older libraries)
    for (const s of syms) if (!s.power) for (const p of s.pins) if (p.hidden && p.type === 'power_in') union(key(p.X, p.Y), 'PWR:' + p.name);

    // name each KiCad net
    const netName = new Map();
    const nameFor = (root) => {
      if (netName.has(root)) return netName.get(root);
      let nm = null;
      for (const [k] of par) if (find(k) === root && (k.startsWith('PWR:') || k.startsWith('LBL:'))) { nm = k; if (k.startsWith('PWR:')) break; }
      netName.set(root, nm);
      return nm;
    };
    // supplies
    const supplies = {};
    let assumed = false;
    const netOf = (x, y) => {
      const r = find(key(x, y));
      const nm = nameFor(r);
      if (nm && nm.startsWith('PWR:')) {
        const pv = powerVolts(nm.slice(4));
        if (pv === 0) return '0';
        if (pv === 'assume' || pv === 'assumeNeg') { if (!assumed) warnings.push('A supply called VCC (or similar) was assumed to be +9 V (VEE: -9 V).'); assumed = true; const v = pv === 'assume' ? 9 : -9; supplies['pwr_' + nm.slice(4)] = v; return 'pwr_' + nm.slice(4); }
        if (typeof pv === 'number') { supplies['pwr_' + nm.slice(4)] = pv; return 'pwr_' + nm.slice(4); }
        warnings.push(`The power symbol "${nm.slice(4)}" isn't a supply voltage Wamplame recognises; it became a named connection. Make sure something drives it (for example a VREF divider).`);
        return nm.slice(4);
      }
      if (nm && nm.startsWith('LBL:')) return nm.slice(4);
      return 'k' + r.replace(/[^0-9]/g, '_');
    };

    // parts
    const items = [];
    const jacks = [];
    const skipped = [];
    for (const s of syms) {
      if (s.power || s.ref.startsWith('#')) continue;
      const c = classify(s.libId, s.ref, s.value, s.pins.filter((p) => !p.hidden || p.type !== 'power_in'), s.unit);
      if (c.jack) { jacks.push(s); continue; }
      if (c.skip) { if (!/power unit/.test(c.why)) skipped.push(`${s.ref} (${c.why})`); continue; }
      const nodes = {}, kpos = {};
      for (const p of s.pins) {
        const wp = c.map[p.number];
        if (!wp) continue;
        nodes[wp] = netOf(p.X, p.Y);
        kpos[wp] = [p.X * U, p.Y * U];
        const k = key(p.X, p.Y);
        if (!anchor.has(k) && !noConn.has(k) && !onWire(p.X, p.Y) && (pinPts.get(k) || 0) < 2) warnings.push(`${s.ref} pin ${p.number}${p.name && p.name !== '~' ? ` (${p.name})` : ''} doesn't touch anything in the KiCad drawing.`);
      }
      const multi = syms.filter((o) => o.ref === s.ref && !o.power).length > 1 && c.type === 'opamp';
      items.push({ type: c.type, name: multi ? s.ref + String.fromCharCode(64 + s.unit) : s.ref, nodes, props: c.props, kpos, at: [s.at[0] * U, s.at[1] * U] });
    }
    if (skipped.length) warnings.push('Left out: ' + skipped.join('; ') + '.');
    // jacks: their signal pin becomes the guitar input (leftmost) or output
    const sigNet = (s) => { for (const p of s.pins) { const n = netOf(p.X, p.Y); if (n !== '0') return [n, p]; } return null; };
    const jk = jacks.map((s) => ({ s, sig: sigNet(s) })).filter((j) => j.sig).sort((a, b) => a.s.at[0] - b.s.at[0]);
    jk.forEach((j, i) => {
      const n = j.sig[0], nm = (j.s.value + ' ' + j.s.ref + ' ' + n).toLowerCase();
      const isOut = /out/.test(nm) || (!/in/.test(nm) && i === jk.length - 1 && jk.length > 1);
      items.push({ type: isOut ? 'output' : 'input', name: j.s.ref, nodes: { [isOut ? 'i' : 'o']: n }, props: {}, kpos: { [isOut ? 'i' : 'o']: [j.sig[1].X * U, j.sig[1].Y * U] }, at: [j.s.at[0] * U, j.s.at[1] * U] });
    });
    if (jk.length) warnings.push(`Audio jacks became the guitar input and output: ${jk.map((j) => j.s.ref).join(', ')}. Check which is which.`);
    if (!items.length) throw new Error('no parts Wamplame knows were found in it');
    const lblNets = labels.map((l) => l.text);
    const ren = drivenSupplies(items, supplies);
    const netOf2 = (x, y) => { const n = netOf(x, y); return ren.has(n) ? ren.get(n) : n; };
    return { items, supplies, kicad: { wires, labels, syms, netOf: netOf2, U, lblNets }, warnings: [...new Set(warnings)] };
  };

  // Try to keep KiCad's drawing: parts at their positions in the orientation that best fits
  // their pins, KiCad's wires, labels and power symbols, plus short leads where Wamplame's
  // symbol pins don't sit exactly where KiCad's did. Checked against the KiCad connectivity.
  function drawFromKicad(res, name) {
    const { items, supplies, kicad } = res;
    const sn = (v) => Math.round(v / 10) * 10;
    const parts = [], wires = [];
    for (const it of items) {
      const def = W.PARTS[it.type];
      let best = null;
      for (let rot = 0; rot < 4; rot++) for (const flip of [false, true]) {
        const tmp = { x: 0, y: 0, rot, flip };
        const pairs = Object.entries(it.kpos).map(([pin, kp]) => { const pd = def.pins.find((q) => q.n === pin); const [lx, ly] = W.xform(tmp, pd.x, pd.y); return [lx, ly, kp[0], kp[1]]; });
        if (!pairs.length) continue;
        const ox = sn(pairs.reduce((a, p) => a + p[2] - p[0], 0) / pairs.length), oy = sn(pairs.reduce((a, p) => a + p[3] - p[1], 0) / pairs.length);
        const cost = pairs.reduce((a, p) => a + (ox + p[0] - p[2]) ** 2 + (oy + p[1] - p[3]) ** 2, 0);
        if (!best || cost < best.cost) best = { cost, rot, flip, ox, oy };
      }
      if (!best) best = { rot: 0, flip: false, ox: sn(it.at[0]), oy: sn(it.at[1]) };
      const props = {};
      for (const pr of def.props) props[pr.k] = pr.def;
      Object.assign(props, it.props);
      parts.push([it.type, it.name, best.ox, best.oy, best.rot, props, best.flip]);
      // leads from our pins to KiCad's pin positions
      const tmp = { x: best.ox, y: best.oy, rot: best.rot, flip: best.flip };
      for (const [pin, kp] of Object.entries(it.kpos)) {
        const pd = def.pins.find((q) => q.n === pin);
        const [px, py] = W.xform(tmp, pd.x, pd.y), kx = sn(kp[0]), ky = sn(kp[1]);
        if (px === kx && py === ky) continue;
        if (px === kx || py === ky) wires.push([px, py, kx, ky]);
        else { wires.push([px, py, kx, py]); wires.push([kx, py, kx, ky]); }
      }
    }
    for (const w of kicad.wires) wires.push(w.map((v) => sn(v * kicad.U)));
    for (const l of kicad.labels) parts.push(['tag', 'T', sn(l.x * kicad.U), sn(l.y * kicad.U), l.a === 180 ? 2 : 0, { tag: l.text }]);
    for (const s of kicad.syms) {
      if (!s.power) continue;
      for (const p of s.pins) {
        const n = kicad.netOf(p.X, p.Y), x = sn(p.X * kicad.U), y = sn(p.Y * kicad.U);
        if (n === '0') parts.push(['ground', 'G', x, y, s.at[2] === 180 ? 2 : 0]);
        else if (supplies[n] != null) parts.push(['rail', 'V', x, y, s.at[2] === 180 ? 2 : 0, { rail: (supplies[n] > 0 ? '+' : '') + supplies[n] }]);
        else parts.push(['tag', 'T', x, y, 0, { tag: n }]);
      }
    }
    const doc = W.itemsToDoc([], supplies, name); // for the power setting
    const d = W.makeDoc(name, doc.power, parts, wires.filter((w) => w[0] !== w[2] || w[1] !== w[3]));
    d.customPower = doc.customPower;
    return d;
  }

  // does the drawing connect each part pin exactly as the imported items say?
  function matches(doc, items) {
    const conn = W.connect(doc);
    const byName = new Map(doc.parts.map((p) => [p.name, p]));
    const pins = [];
    for (const it of items) {
      const p = byName.get(it.name);
      if (!p) return false;
      for (const [pin, net] of Object.entries(it.nodes)) {
        const n = conn.pinNet.get(p.id + ':' + pin);
        if (!n) return false;
        pins.push([net, n.root]);
      }
    }
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) if ((pins[i][0] === pins[j][0]) !== (pins[i][1] === pins[j][1])) return false;
    return true;
  }

  W.kicadSchToDoc = function (text, name) {
    const res = W.importKicadSch(text);
    let doc = null, kept = false;
    try { doc = drawFromKicad(res, name); kept = matches(doc, res.items); } catch (e) { kept = false; }
    if (!kept) {
      doc = W.itemsToDoc(res.items.map(({ type, name: n, nodes, props }) => ({ type, name: n, nodes, props })), res.supplies, name);
      res.warnings.unshift("The original drawing couldn't be reproduced exactly, so each pin is joined to its connection with a named tag instead. The connections are exactly as in the KiCad file.");
    }
    return { doc, warnings: res.warnings, keptLayout: kept };
  };

  // ---------------- board (.kicad_pcb) ----------------
  W.kicadPcbToDoc = function (text, name) {
    const root = parseSexpr(text);
    if (head(root) !== 'kicad_pcb') throw new Error("this isn't a KiCad board file (.kicad_pcb)");
    const warnings = [];
    const netNames = {};
    for (const n of kids(root, 'net')) netNames[n[1]] = str(n[2]);
    const fps = [...kids(root, 'footprint'), ...kids(root, 'module')];
    const items = [], supplies = {}, jacks = [], skipped = [], assumed = new Set();
    const netOfPad = (pad) => { const n = kid(pad, 'net'); if (!n) return null; const nm = str(n[2]) || netNames[n[1]] || ''; return nm.replace(/^\//, '') || null; };
    const norm = (nm) => {
      if (!nm || /^(unconnected|net-\(.*-pad\d+\))/i.test(nm)) return nm ? 'nc_' + nm.replace(/\W/g, '_') : null;
      const pv = powerVolts(nm);
      if (pv === 0) return '0';
      if (typeof pv === 'number') { supplies['pwr_' + nm] = pv; return 'pwr_' + nm; }
      if (pv === 'assume') { supplies['pwr_' + nm] = 9; assumed.add('pwr_' + nm); return 'pwr_' + nm; }
      return nm;
    };
    for (const f of fps) {
      const fpName = str(f[1]) || '';
      let ref = prop(f, 'Reference'), value = prop(f, 'Value');
      if (!ref) for (const t of kids(f, 'fp_text')) { if (str(t[1]) === 'reference') ref = str(t[2]); if (str(t[1]) === 'value') value = str(t[2]); }
      if (!ref || ref.startsWith('#') || /^J_PWR$/i.test(ref)) continue; // our own power pads: supplies come from the net names
      const pads = kids(f, 'pad').map((p) => ({ number: str(p[1]), net: norm(netOfPad(p)) })).filter((p) => p.number);
      // the kind of part comes from the reference letters; a reference like "Clip D1" is read by its last word
      let R = ref.toUpperCase();
      if (!/^[A-Z]+\d/.test(R)) { const m = R.match(/(?:^|[^A-Z0-9])([A-Z]+\d+[A-Z]?)$/); if (m) R = m[1]; }
      const V = String(value || ''), F = fpName.toLowerCase();
      // drawn names kept by Wamplame's own netlist (KiCad copies symbol fields onto footprints)
      const wname = prop(f, 'Wamplame name'), wnameB = prop(f, 'Wamplame name B');
      const pad = (n) => (pads.find((p) => p.number === String(n)) || {}).net;
      const at = atOf(f);
      let it = null;
      if (/^(RV|VR|POT|P)\d/.test(R)) it = { type: 'pot', nodes: { 1: pad(1), 2: pad(2), 3: pad(3) }, props: { value: POT_VALUE(V), taper: POT_TAPER(V), pos: 0.5 } };
      else if (/^R\d/.test(R)) it = { type: 'resistor', nodes: { 1: pad(1), 2: pad(2) }, props: { value: V || '10k' } };
      else if (/^C\d/.test(R)) it = { type: 'capacitor', nodes: { 1: pad(1), 2: pad(2) }, props: { value: V || '100n', kind: /cp_|elec|radial/.test(F) ? 'Electrolytic (+ on left)' : 'Film / ceramic' } };
      else if (/^L\d/.test(R)) it = { type: 'inductor', nodes: { 1: pad(1), 2: pad(2) }, props: { value: V || '100m' } };
      else if (/^(D|LED)\d/.test(R)) { const led = /led/.test(F) || /led/i.test(V); it = { type: 'diode', nodes: { k: pad(1), a: pad(2) }, props: { model: led ? 'LED (red)' : matchModel('diode', V, '1N4148') } }; }
      else if (/^Q\d/.test(R)) {
        const m = V.toUpperCase();
        let kind = ['njf', 'nmos', 'pnp', 'npn'].find((k) => matchModel(k, V, null)) || (/J20|J11|2N54|2N58|2N59|MPF|JFET/.test(m) ? 'njf' : /BS170|2N7000|MOSFET/.test(m) ? 'nmos' : /2N3906|2N5087|BC55[6-9]|BC56\d|AC12|OC[4-7]\d|PNP/.test(m) ? 'pnp' : 'npn');
        const model = matchModel(kind, V, { npn: '2N3904', pnp: '2N3906', njf: 'J201', nmos: 'BS170' }[kind]);
        const order = W.TO92[model] || (kind === 'njf' || kind === 'nmos' ? 'dsg' : 'ebc');
        if (!W.TO92[model] || !matchModel(kind, V, null)) warnings.push(`${ref} (${V || 'transistor'}): lead order assumed ${order.toUpperCase().split('').join('-')}. Check it.`);
        const nodes = {}; [...order].forEach((l, i) => (nodes[l] = pad(i + 1)));
        it = { type: kind, nodes, props: { model } };
      } else if (/^(U|IC)\d/.test(R)) {
        if (/FV-?1/i.test(V)) { const nodes = {}; for (let i = 1; i <= 28; i++) nodes[i] = pad(i); it = { type: 'fv1', nodes, props: {} }; }
        else if (/24LC|24C/i.test(V)) { const nodes = {}; for (let i = 1; i <= 8; i++) nodes[i] = pad(i); it = { type: 'eeprom', nodes, props: {} }; }
        else if (/CA3080/i.test(V)) { const nodes = {}; for (const i of [2, 3, 4, 5, 6, 7]) nodes[i] = pad(i); it = { type: 'ota', nodes, props: {} }; }
        else if (/^BBD/i.test(V)) { const f = V.match(/([\d.]+k?)-([\d.]+k?)/i); it = { type: 'bbd', nodes: { in: pad(1), out: pad(2), cv: pad(3), vdd: pad(4), gnd: pad(5) }, props: { stages: (V.match(/(512|1024|2048|4096)/) || [])[1] || '1024', ...(f ? { fmin: f[1], fmax: f[2] } : {}) } }; }
        else if (/PT2399/i.test(V)) it = { type: 'echo', nodes: { in: pad(1), out: pad(2), time: pad(3), vdd: pad(4), gnd: pad(5) }, props: {} };
        else if (/78L|LM78|1117/i.test(V)) it = { type: 'reg', nodes: /1117/.test(V) ? { gnd: pad(1), out: pad(2), in: pad(3) } : { out: pad(1), gnd: pad(2), in: pad(3) }, props: { model: /05/.test(V) ? '78L05 (5 V)' : /1117/.test(V) ? 'LM1117-3.3 (3.3 V)' : '78L33 (3.3 V)' } };
        else if (/TL07[24]|TL08[24]|4558|5532|LM358|OPA2|NE5532|MC1458|LM1458|TL062|LF353|RC4558|OPA1652|OPA2134/i.test(V)) {
          const model = matchModel('opamp', V, 'TL072');
          items.push({ type: 'opamp', name: wname || ref + 'A', nodes: { o: pad(1), '-': pad(2), '+': pad(3) }, props: { model } });
          const used = (n) => pad(n) && !String(pad(n)).startsWith('nc_');
          if (!(used(5) || used(6) || used(7))) continue; // half B not used
          it = { type: 'opamp', nameSuffix: 'B', wname: wnameB, nodes: { o: pad(7), '-': pad(6), '+': pad(5) }, props: { model } };
        } else if (/TL071|LM741|OPA1|NE5534|TL061/i.test(V)) it = { type: 'opamp', nodes: { '-': pad(2), '+': pad(3), o: pad(6) }, props: { model: matchModel('opamp', V, 'TL072') } };
      } else if (/^OC\d/.test(R)) it = { type: 'opto', nodes: { a: pad(1), k: pad(2), r1: pad(3), r2: pad(4) }, props: /fast/i.test(V) ? { speed: 'Fast' } : {} };
      else if (/^T\d/.test(R) && pads.length === 4) it = { type: 'xfmr', nodes: { p1: pad(1), p2: pad(2), s1: pad(3), s2: pad(4) }, props: { ratio: (V.match(/1:([\d.]+)/) || [])[1] || '1', ...(V.match(/([\d.]+[munpk]?)H/) ? { value: V.match(/([\d.]+[munpk]?)H/)[1] } : {}) } };
      else if (/^SW\d/.test(R) && pads.length === 3) it = { type: 'spdt', nodes: { a: pad(1), c: pad(2), b: pad(3) }, props: {} };
      else if (/^SW\d/.test(R) && pads.length === 2) it = { type: 'spst', nodes: { 1: pad(1), 2: pad(2) }, props: {} };
      else if (/^Y\d/.test(R) && pads.length === 2) it = { type: 'crystal', nodes: { 1: pad(1), 2: pad(2) }, props: { value: (V.match(/[\d.]+[kM]?/) || ['32.768k'])[0] } };
      else if (/^V\d/.test(R) && /12A[XTU]7|ECC8[123]/i.test(V)) {
        const model = /12AT7|ECC81/i.test(V) ? '12AT7' : /12AU7|ECC82/i.test(V) ? '12AU7' : '12AX7';
        if (pad(6) || pad(7) || pad(8)) items.push({ type: 'triode', name: wnameB || ref + 'B', nodes: { p: pad(6), g: pad(7), k: pad(8) }, props: { model } });
        it = { type: 'triode', nameSuffix: 'A', wname, nodes: { p: pad(1), g: pad(2), k: pad(3) }, props: { model } };
      } else if (/^(J|JACK)\d/.test(R) && (/jack|audio|switchcraft|1\/4|6\.35|neutrik|cliff/i.test(F + V) || /^(IN|OUT)$/i.test(V))) { jacks.push({ ref: wname || ref, pads, x: at[0], role: /^(IN|OUT)$/i.test(V) ? V.toUpperCase() : null }); continue; }
      if (!it) { skipped.push(`${ref}${V ? ' ' + V : ''}`); continue; }
      for (const k of Object.keys(it.nodes)) if (it.nodes[k] == null || String(it.nodes[k]).startsWith('nc_')) delete it.nodes[k];
      const nm = it.nameSuffix ? it.wname || ref + it.nameSuffix : wname || ref;
      delete it.nameSuffix; delete it.wname;
      items.push({ name: nm, ...it });
    }
    jacks.sort((a, b) => a.x - b.x).forEach((j, i, all) => {
      const sig = j.pads.find((p) => p.net && p.net !== '0' && !p.net.startsWith('nc_'));
      if (!sig) return;
      const isOut = j.role ? j.role === 'OUT' : /out/i.test(sig.net) || (!/in/i.test(sig.net) && i === all.length - 1 && all.length > 1);
      items.push({ type: isOut ? 'output' : 'input', name: j.ref, nodes: { [isOut ? 'i' : 'o']: sig.net }, props: {} });
    });
    drivenSupplies(items, supplies);
    for (const n of assumed) if (supplies[n] != null) warnings.push(`The net "${n.slice(4)}" was assumed to be the +9 V supply.`);
    if (skipped.length) warnings.push('Left out (not a part type Wamplame knows, or off-board): ' + skipped.join(', ') + '.');
    if (!items.length) throw new Error('no parts Wamplame knows were found on the board');
    return { doc: W.itemsToDoc(items, supplies, name), warnings, items, supplies };
  };
})();
