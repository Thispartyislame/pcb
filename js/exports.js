// Exports (parts list, SPICE/LTspice netlist, KiCad netlist, printable schematic)
// and importing SPICE/LTspice netlists.
(function () {
  const W = (window.W = window.W || {});
  const sname = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_');

  // ---------------- packaging: what each drawn part becomes physically ----------------
  const FP = {
    resistor: 'Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal',
    film: 'Capacitor_THT:C_Rect_L7.2mm_W2.5mm_P5.00mm_FKS2_FKP2_MKS2_MKP2',
    elec: 'Capacitor_THT:CP_Radial_D5.0mm_P2.00mm',
    inductor: 'Inductor_THT:L_Axial_L9.5mm_D4.0mm_P15.24mm_Horizontal_Fastron_SMCC',
    pot: 'Potentiometer_THT:Potentiometer_Alpha_RD901F-40-00D_Single_Vertical',
    diode: 'Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal',
    led: 'LED_THT:LED_D3.0mm',
    to92: 'Package_TO_SOT_THT:TO-92_Inline',
    dip8: 'Package_DIP:DIP-8_W7.62mm',
    sot223: 'Package_TO_SOT_SMD:SOT-223-3_TabPin2',
    soic28: 'Package_SO:SOIC-28W_7.5x17.9mm_P1.27mm',
    crystal: 'Crystal:Crystal_C26-LF_D2.1mm_L6.5mm_Vertical',
    wire2: 'Connector_Wire:SolderWire-0.5sqmm_1x02_P4.6mm_D0.9mm_OD2.1mm',
    slide: 'Button_Switch_THT:SW_Slide_1P2T_CK_OS102011MS2Q',
    hdr: (n) => `Connector_PinHeader_2.54mm:PinHeader_1x0${n}_P2.54mm_Vertical`,
  };
  // TO-92 lead order (pad 1, 2, 3) for each model. Varies by maker: check your part.
  // low-voltage BBD chips by stage count (all clocked by an MN3102-type driver)
  const BBD_CHIP = { 512: 'MN3204', 1024: 'MN3207', 2048: 'MN3208', 4096: 'MN3205' };
  const TO92 = {
    '2N3904': 'ebc', '2N5088': 'ebc', '2N5089': 'ebc', 'BC549C': 'cbe', '2N3906': 'ebc', '2N5087': 'ebc', 'AC128 (germanium)': 'ebc',
    '2N2222A': 'ebc', 'MPSA18': 'ebc', 'BC109C': 'ebc', '2N1308 (germanium)': 'ebc', 'OC44 (germanium)': 'ebc', 'BC560C': 'cbe',
    'J201': 'dsg', '2N5457': 'dsg', 'MPF102': 'dsg', 'J113': 'dsg', '2N5952': 'dsg', 'BS170': 'dgs', '2N7000': 'sgd',
  };
  W.TO92 = TO92;

  // Returns {components:[{ref, value, footprint, part, pins:[[pad, net]], desc, from:[names]}], nets:Map}
  W.packages = function (doc, conn) {
    conn = conn || W.connect(doc);
    const net = (p, pin) => { const n = conn.pinNet.get(p.id + ':' + pin); return n ? n.name : null; };
    const comps = [];
    const rails = W.railsFor(doc);
    const railNames = Object.keys(rails);
    const hi = railNames.reduce((a, b) => (rails[b] > rails[a] ? b : a));
    const lo = railNames.reduce((a, b) => (rails[b] < rails[a] ? b : a));
    // a rail that isn't drawn still powers the op-amps: use the simulator's name for it
    const railNet = (r) => { const n = conn.nets.find((x) => x.rails.has(r)); return n ? n.name : (r.startsWith('-') ? 'vm' : 'vp') + sname(r.replace(/^[+-]/, '')); };
    const opamps = {}, tubes = {};
    for (const p of doc.parts) {
      const v = p.props || {};
      const add = (c) => comps.push({ ref: p.name, from: [p.name], ...c });
      switch (p.type) {
        case 'resistor': add({ value: v.value, footprint: FP.resistor, part: 'R', desc: `Resistor ${v.value}Ω ¼ W`, pins: [['1', net(p, '1')], ['2', net(p, '2')]] }); break;
        case 'capacitor': {
          const el = String(v.kind).startsWith('Electrolytic');
          add({ value: v.value, footprint: el ? FP.elec : FP.film, part: el ? 'CP' : 'C', desc: el ? `Electrolytic capacitor ${v.value}F 25 V` : `Film capacitor ${v.value}F`, pins: [['1', net(p, '1')], ['2', net(p, '2')]] });
          break;
        }
        case 'inductor': add({ value: v.value, footprint: FP.inductor, part: 'L', desc: `Inductor ${v.value}H`, pins: [['1', net(p, '1')], ['2', net(p, '2')]] }); break;
        case 'pot': add({ value: v.value + (v.taper || 'B')[0], footprint: FP.pot, part: 'R_Potentiometer', desc: `Pot ${v.value} ${v.taper}${v.knobName ? ` ("${v.knobName}")` : ''}, 16 mm`, pins: [['1', net(p, '1')], ['2', net(p, '2')], ['3', net(p, '3')]] }); break;
        case 'diode': {
          const led = String(v.model).startsWith('LED');
          add({ value: v.model, footprint: led ? FP.led : FP.diode, part: led ? 'LED' : 'D', desc: led ? `LED, 3 mm, ${v.model.replace(/LED \((.*)\)/, '$1')}` : `Diode ${v.model}`, pins: [['1', net(p, 'k')], ['2', net(p, 'a')]] });
          break;
        }
        case 'npn': case 'pnp': case 'njf': case 'nmos': {
          const order = TO92[v.model] || (p.type === 'njf' || p.type === 'nmos' ? 'dgs' : 'ebc');
          const map = { npn: { e: 'e', b: 'b', c: 'c' }, pnp: { e: 'e', b: 'b', c: 'c' }, njf: { d: 'd', g: 'g', s: 's' }, nmos: { d: 'd', g: 'g', s: 's' } }[p.type];
          add({ value: v.model, footprint: FP.to92, part: 'Q', desc: `${{ npn: 'NPN transistor', pnp: 'PNP transistor', njf: 'N-channel JFET', nmos: 'N-channel MOSFET' }[p.type]} ${v.model} (TO-92, leads ${order.toUpperCase().split('').join('-')})`, pins: [...order].map((l, i) => [String(i + 1), net(p, map[l])]) });
          break;
        }
        case 'opamp': (opamps[v.model] = opamps[v.model] || []).push(p); break;
        case 'spdt': add({ value: 'SPDT', footprint: FP.slide, part: 'SW_SPDT', desc: `Switch, SPDT (on-on)${v.knobName ? ` ("${v.knobName}")` : ''}`, pins: [['1', net(p, 'a')], ['2', net(p, 'c')], ['3', net(p, 'b')]] }); break;
        case 'spst': add({ value: 'SPST', footprint: FP.wire2, part: 'SW_SPST', desc: `Switch, SPST (on-off)${v.knobName ? ` ("${v.knobName}")` : ''}`, pins: [['1', net(p, '1')], ['2', net(p, '2')]] }); break;
        case 'input': case 'output': {
          const g = conn.nets.find((n) => n.ground);
          add({ value: p.type === 'input' ? 'IN' : 'OUT', footprint: FP.wire2, part: 'Conn_01x02', desc: `¼" mono jack (${p.type === 'input' ? 'input' : 'output'}), wired off-board`, pins: [['1', net(p, p.type === 'input' ? 'o' : 'i')], ['2', g ? g.name : null]] });
          break;
        }
        case 'crystal': add({ value: v.value + 'Hz', footprint: FP.crystal, part: 'Crystal', desc: `Crystal ${v.value}Hz (watch crystal)`, pins: [['1', net(p, '1')], ['2', net(p, '2')]] }); break;
        case 'reg': {
          const smd = /1117/.test(v.model);
          const pins = smd ? [['1', net(p, 'gnd')], ['2', net(p, 'out')], ['3', net(p, 'in')]] : [['1', net(p, 'out')], ['2', net(p, 'gnd')], ['3', net(p, 'in')]];
          add({ value: v.model.replace(/ \(.*\)/, ''), footprint: smd ? FP.sot223 : FP.to92, part: 'Regulator', desc: `Voltage regulator ${v.model}${smd ? ' (SOT-223: GND-OUT-IN)' : ' (TO-92: OUT-GND-IN)'}`, pins });
          break;
        }
        case 'fv1': add({ value: 'FV-1', footprint: FP.soic28, part: 'FV-1', desc: 'Spin Semiconductor FV-1 DSP (SOIC-28)', pins: Array.from({ length: 28 }, (_, i) => [String(i + 1), net(p, String(i + 1))]) }); break;
        case 'ota': add({ value: 'CA3080', footprint: FP.dip8, part: 'OTA', desc: 'OTA CA3080 (DIP-8; pins 1 and 8 not connected)', pins: Array.from({ length: 8 }, (_, i) => [String(i + 1), [1, 8].includes(i + 1) ? null : net(p, String(i + 1))]) }); break;
        case 'opto': add({ value: /^Fast/.test(v.speed) ? 'LED/LDR fast' : 'LED/LDR slow', footprint: FP.hdr(4), part: 'Opto', offBoard: true, desc: `LED + LDR optocoupler (e.g. VTL5C3, or a 5 mm red LED and a GL5528 LDR face to face in black heatshrink): 1 LED +, 2 LED −, 3–4 LDR`, pins: [['1', net(p, 'a')], ['2', net(p, 'k')], ['3', net(p, 'r1')], ['4', net(p, 'r2')]] }); break;
        case 'xfmr': add({ value: `${v.value}H 1:${v.ratio}`, footprint: FP.hdr(4), part: 'Transformer', offBoard: true, desc: `Small audio transformer, about ${v.value}H primary, turns ratio 1:${v.ratio}: 1–2 primary, 3–4 secondary`, pins: [['1', net(p, 'p1')], ['2', net(p, 'p2')], ['3', net(p, 's1')], ['4', net(p, 's2')]] }); break;
        case 'triode': (tubes[v.model] = tubes[v.model] || []).push(p); break;
        case 'bbd': add({ value: `BBD ${v.stages} ${v.fmin}-${v.fmax}`, footprint: FP.hdr(5), part: 'Module', offBoard: true, desc: `Bucket-brigade delay, ${v.stages} stages, with its clock driver (e.g. ${BBD_CHIP[v.stages] || 'a low-voltage BBD'} + MN3102).`.replace(/\.$/, '') + ` Build it from the chips' datasheet application circuit; these pads are its IN, OUT, clock CV, V+ and GND`, pins: [['1', net(p, 'in')], ['2', net(p, 'out')], ['3', net(p, 'cv')], ['4', net(p, 'vdd')], ['5', net(p, 'gnd')]] }); break;
        case 'echo': add({ value: 'PT2399', footprint: FP.hdr(5), part: 'Module', offBoard: true, desc: 'PT2399 echo chip with its datasheet support parts (DIP-16). These pads are its audio IN, OUT, TIME (the delay-resistor pin), 5 V and GND', pins: [['1', net(p, 'in')], ['2', net(p, 'out')], ['3', net(p, 'time')], ['4', net(p, 'vdd')], ['5', net(p, 'gnd')]] }); break;
        case 'eeprom': add({ value: '24LC32A', footprint: FP.dip8, part: '24LC32A', desc: 'EEPROM 24LC32A (DIP-8)', pins: Array.from({ length: 8 }, (_, i) => [String(i + 1), net(p, String(i + 1))]) }); break;
      }
    }
    // op-amps: two halves per DIP-8 (A: 1 out, 2 −, 3 +; B: 7 out, 6 −, 5 +; 4 V−, 8 V+)
    const loNet = rails[lo] < 0 ? railNet(lo) : (conn.nets.find((n) => n.ground) || {}).name || null;
    for (const [model, list] of Object.entries(opamps)) {
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (let i = 0; i < list.length; i += 2) {
        const A = list[i], B = list[i + 1];
        const pins = [['1', net(A, 'o')], ['2', net(A, '-')], ['3', net(A, '+')], ['4', loNet], ['8', railNet(hi)]];
        if (B) pins.push(['5', net(B, '+')], ['6', net(B, '-')], ['7', net(B, 'o')]);
        comps.push({
          ref: A.name, from: B ? [A.name, B.name] : [A.name], value: model, footprint: FP.dip8, part: 'Opamp_Dual',
          desc: `Dual op-amp ${model} (DIP-8)` + (B ? `: ${A.name} is half A, ${B.name} is half B` : `: ${A.name} is half A; half B unused (tie its + input to its output and to VREF)`), pins,
        });
      }
    }
    // triodes: two halves per tube (12AX7 family, 9-pin: A = 1 plate, 2 grid, 3 cathode; B = 6 plate, 7 grid, 8 cathode; heater 4, 5, 9)
    for (const [model, list] of Object.entries(tubes)) {
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (let i = 0; i < list.length; i += 2) {
        const A = list[i], B = list[i + 1];
        const pins = [['1', net(A, 'p')], ['2', net(A, 'g')], ['3', net(A, 'k')]];
        if (B) pins.push(['6', net(B, 'p')], ['7', net(B, 'g')], ['8', net(B, 'k')]);
        comps.push({ ref: A.name, from: B ? [A.name, B.name] : [A.name], value: model, footprint: FP.hdr(9), part: 'Tube', offBoard: true,
          desc: `${model} dual triode in a 9-pin socket` + (B ? `: ${A.name} is half A (pins 1–3), ${B.name} half B (6–8)` : `: ${A.name} is half A (pins 1–3)`) + '; heater on pins 4, 5 (and 9) wired separately', pins });
      }
    }
    // power connector: one pad per rail plus ground
    const g = conn.nets.find((n) => n.ground);
    const used = railNames.filter((r) => comps.some((c) => c.pins.some(([, n]) => n === railNet(r))));
    if (used.length) comps.push({ ref: 'J_PWR', from: [], value: 'Power', footprint: FP.hdr(used.length + 1), part: 'Conn', desc: `Power input pads (${used.map((r) => r + ' V').join(', ')}, ground)`, pins: [...used.map((r, i) => [String(i + 1), railNet(r)]), [String(used.length + 1), g ? g.name : null]] });
    return comps;
  };

  // ---------------- parts list ----------------
  const SUPPLIERS = [
    ['Tayda', (q) => 'https://www.taydaelectronics.com/catalogsearch/result/?q=' + encodeURIComponent(q)],
    ['Mouser', (q) => 'https://www.mouser.com/c/?q=' + encodeURIComponent(q)],
    ['DigiKey', (q) => 'https://www.digikey.com/en/products/result?keywords=' + encodeURIComponent(q)],
  ];
  W.SUPPLIERS = SUPPLIERS;
  function searchTerm(c) {
    switch (c.part) {
      case 'R': return `${c.value} ohm 1/4W metal film resistor`;
      case 'C': return `${c.value}F film capacitor`;
      case 'CP': return `${c.value}F 25V electrolytic capacitor`;
      case 'L': return `${c.value}H inductor`;
      case 'R_Potentiometer': return `${c.value.slice(-1)}${c.value.slice(0, -1).toUpperCase()} 16mm potentiometer`;
      case 'LED': return '3mm LED ' + c.desc.split(', ').pop();
      case 'Conn_01x02': return '1/4 inch mono jack';
      case 'Conn': return '2.1mm DC power jack';
      case 'SW_SPDT': return 'SPDT toggle switch';
      case 'SW_SPST': return 'SPST toggle switch';
      case 'Crystal': return '32.768kHz crystal';
      case 'OTA': return 'CA3080';
      case 'Opto': return 'VTL5C3 optocoupler';
      case 'Tube': return c.value + ' vacuum tube';
      case 'Transformer': return 'audio transformer';
      case 'Module': return /PT2399/.test(c.value) ? 'PT2399' : BBD_CHIP[(c.value.match(/\d+/) || [])[0]] || 'BBD delay';
      default: return c.value;
    }
  }
  W.bom = function (doc) {
    const rows = new Map();
    for (const c of W.packages(doc)) {
      const k = c.desc.replace(/ \(".*?"\)/, '').replace(/: [A-Z]+\d+[A-Z]? is half.*$|: [A-Z]+\d+[A-Z]? \(.*$/, '');
      if (!rows.has(k)) rows.set(k, { desc: k, value: c.value, refs: [], qty: 0, term: searchTerm(c), part: c.part });
      const r = rows.get(k);
      r.qty++; r.refs.push(c.from.length ? c.from.join('+') : c.ref);
    }
    const order = ['R', 'C', 'CP', 'R_Potentiometer', 'D', 'LED', 'Q', 'Opamp_Dual', 'OTA', 'Opto', 'Tube', 'Module', 'Regulator', 'FV-1', '24LC32A', 'Crystal', 'L', 'Transformer', 'SW_SPDT', 'SW_SPST', 'Conn_01x02', 'Conn'];
    const list = [...rows.values()];
    const val = (r) => { const v = W.parseValue(r.value); return isFinite(v) ? v : 0; };
    list.sort((a, b) => (order.indexOf(a.part) - order.indexOf(b.part)) || (val(a) - val(b)) || a.desc.localeCompare(b.desc));
    for (const r of list) r.refs.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return list;
  };
  W.bomCsv = function (doc) {
    const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    return ['Qty,Part,Where,Tayda,Mouser,DigiKey', ...W.bom(doc).map((r) => [r.qty, q(r.desc), q(r.refs.join(' ')), ...SUPPLIERS.map(([, f]) => q(f(r.term)))].join(','))].join('\r\n');
  };

  // ---------------- KiCad netlist (S-expression, version E) ----------------
  // KiCad references: the kind of part is read from the letters (R1, C3, VR2, IC1...), so a drawn
  // name that isn't a plain reference ("Clip D1", "Guitar in") gets the next free one of the right
  // kind. The drawn names are kept in "Wamplame name" fields (half B of a dual op-amp or tube:
  // "Wamplame name B"); KiCad copies fields onto the footprints and the board import restores them.
  const REF_KIND = {
    R: ['R', /^R\d+$/i], C: ['C', /^C\d+$/i], CP: ['C', /^C\d+$/i], L: ['L', /^L\d+$/i], R_Potentiometer: ['VR', /^(VR|RV|POT)\d+$/i],
    D: ['D', /^D\d+$/i], LED: ['D', /^(D|LED)\d+$/i], Q: ['Q', /^Q\d+$/i], Crystal: ['Y', /^Y\d+$/i], SW_SPDT: ['SW', /^SW\d+$/i],
    SW_SPST: ['SW', /^SW\d+$/i], Conn_01x02: ['J', /^J\d+$/i], Opto: ['OC', /^OC\d+$/i], Transformer: ['T', /^T\d+$/i], Tube: ['V', /^V\d+$/i],
  };
  W.kicadRefs = function (comps) {
    const kindOf = (c) => REF_KIND[c.part] || ['IC', /^(IC|U)\d+$/i];
    const taken = new Set(), out = new Map();
    for (const c of comps) if (c.ref === 'J_PWR' || (kindOf(c)[1].test(c.ref) && !taken.has(c.ref.toUpperCase()))) { taken.add(c.ref.toUpperCase()); out.set(c, c.ref); }
    for (const c of comps) {
      if (out.has(c)) continue;
      const pre = kindOf(c)[0];
      let k = 1; while (taken.has(pre + k)) k++;
      taken.add(pre + k); out.set(c, pre + k);
    }
    return out;
  };
  W.kicadNetlist = function (doc) {
    const comps0 = W.packages(doc);
    const refs = W.kicadRefs(comps0);
    const comps = comps0.map((c) => ({ ...c, ref: refs.get(c), names: c.from }));
    const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    const uuid = (i) => { const h = (n) => n.toString(16).padStart(8, '0'); return `${h(0x5a5a0000 + i)}-0000-4000-8000-${h(i)}0000`; };
    let s = `(export (version "E")\n  (design (source ${q((doc.name || 'circuit') + '.wamp.json')}) (date ${q(new Date().toISOString().slice(0, 19).replace('T', ' '))}) (tool "Wamplame")\n    (sheet (number "1") (name "/") (tstamps "/")))\n  (components\n`;
    comps.forEach((c, i) => {
      const fields = c.names.map((n, j) => `(field (name ${q('Wamplame name' + (j ? ' B' : ''))}) ${q(n)})`);
      s += `    (comp (ref ${q(c.ref)}) (value ${q(c.value)}) (footprint ${q(c.footprint)})\n      (description ${q(c.desc)})\n${fields.length ? `      (fields ${fields.join(' ')})\n` : ''}      (libsource (lib "Device") (part ${q(c.part)}) (description ${q(c.desc)}))\n      (sheetpath (names "/") (tstamps "/")) (tstamps ${q(uuid(i + 1))}))\n`;
    });
    s += '  )\n  (nets\n';
    const nets = new Map();
    for (const c of comps) for (const [pad, n] of c.pins) { if (!n) continue; if (!nets.has(n)) nets.set(n, []); nets.get(n).push([c.ref, pad]); }
    let code = 1;
    // net names must stay distinct even ignoring case (a tag called "N7" vs the automatic net "n7")
    const taken = new Set();
    const unique = (nm) => { let x = nm, k = 2; while (taken.has(x.toLowerCase())) x = `${nm}_${k++}`; taken.add(x.toLowerCase()); return x; };
    for (const [n, nodes] of nets) {
      // a pin on its own (an unused optional chip pin) gets KiCad's own 'unconnected' naming instead of a stray net
      const rail = n.match(/^v([pm])(\d+)(?:_(\d+))?$/);
      const name = unique(n === '0' ? 'GND' : rail ? `${rail[1] === 'p' ? '+' : '-'}${rail[2]}${rail[3] ? '.' + rail[3] : ''}V` : nodes.length === 1 ? `unconnected-(${nodes[0][0]}-Pad${nodes[0][1]})` : n.replace(/^t_/, ''));
      s += `    (net (code ${q(code++)}) (name ${q(name.startsWith('unconnected-') || /^[+-][\d.]+V$|^GND$/.test(name) ? name : '/' + name)})\n${nodes.map(([r, p]) => `      (node (ref ${q(r)}) (pin ${q(p)}))`).join('\n')})\n`;
    }
    s += '  )\n)\n';
    return s;
  };

  // ---------------- SPICE / LTspice netlist ----------------
  // parts that are not a single plain SPICE element; exported with a marker comment
  const MARKED = new Set(['input', 'output', 'inductor', 'pot', 'reg', 'eeprom', 'crystal', 'spst', 'spdt', 'ota', 'opto', 'xfmr', 'triode', 'bbd', 'echo']);
  W.spiceExport = function (doc) {
    const inp = doc.parts.find((p) => p.type === 'input');
    const f0 = inp && W.parseValue(inp.props.freq) > 0 ? W.parseValue(inp.props.freq) : 220;
    const b = W.build(doc, `.tran 0 ${W.spiceNum(10 / f0)} 0 ${W.spiceNum(1 / f0 / 200)}`, { noSense: true });
    if (!b.netlist) return { error: (b.issues.find((i) => i.level === 'error') || { text: 'Fix the problems first.' }).text };
    let s = b.netlist.replace(/^RLEAK\d+ .*\n/gm, '');
    // markers so Wamplame can rebuild pots and op-amps when the file is opened again
    const nm = (p, pin) => b.conn.pinNet.get(p.id + ':' + pin).name;
    const marks = doc.parts.filter((p) => MARKED.has(p.type)).map((p) =>
      '* wamplame:part ' + JSON.stringify({ t: p.type, n: sname(p.name), pins: Object.fromEntries(W.PARTS[p.type].pins.map((q) => [q.n, nm(p, q.n)])), props: p.props }));
    // SPICE names can't hold spaces or punctuation: keep the drawn names so an import restores them
    const renamed = Object.fromEntries(doc.parts.filter((p) => !['ground', 'rail', 'tag'].includes(p.type) && sname(p.name) !== p.name).map((p) => [sname(p.name), p.name]));
    if (Object.keys(renamed).length) marks.push('* wamplame:names ' + JSON.stringify(renamed));
    s = s.replace(/^(\.options)/m, (marks.length ? marks.join('\n') + '\n' : '') + '$1');
    s = s.replace(/^\* Wamplame circuit: (.*)$/m, `* $1\n* Exported from Wamplame. Opens in LTspice (File > Open, choose this .cir file) or ngspice.\n* Switch the analysis below to ".ac dec 40 10 20k" to see the frequency response.`);
    return { text: s };
  };

  // ---------------- printable schematic ----------------
  W.printSchematic = function (doc, svgLayers, bounds) {
    const pad = 30;
    const [x1, y1, x2, y2] = bounds || [0, 0, 100, 100];
    const vb = `${x1 - pad} ${y1 - pad} ${x2 - x1 + pad * 2} ${y2 - y1 + pad * 2}`;
    const bom = W.bom(doc);
    const el = document.getElementById('print');
    el.innerHTML = `<div class="pr-head"><h1>${W.esc(doc.name)}</h1><div>${W.esc(doc.power === 'Custom' ? doc.customPower + ' V' : doc.power)} supply · ${new Date().toLocaleDateString()} · drawn in Wamplame</div></div>
      <svg class="pr-svg" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">${svgLayers}</svg>
      <h2>Parts list</h2><table class="pr-bom"><tr><th>Qty</th><th>Part</th><th>Where</th></tr>${bom.map((r) => `<tr><td>${r.qty}</td><td>${W.esc(r.desc)}</td><td>${W.esc(r.refs.join(', '))}</td></tr>`).join('')}</table>`;
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
  };

  // ---------------- importing SPICE / LTspice netlists ----------------
  // SPICE suffixes: f p n u m(illi) k meg g t (case-insensitive).
  W.parseSpiceValue = function (s) {
    const m = String(s).trim().match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*(meg|mil|[fpnuµmkgt])?/i);
    if (!m) return NaN;
    const mult = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, meg: 1e6, g: 1e9, t: 1e12, mil: 25.4e-6 };
    return parseFloat(m[1]) * (m[2] ? mult[m[2].toLowerCase()] : 1);
  };
  const short = (v) => W.formatValue(v).replace('µ', 'u');

  // a plain voltage source in someone else's netlist has no pickup in front of it
  const IDEAL_SOURCE = 'Buffer or active guitar (ideal)';
  W.importSpice = function (text) {
    const warnings = [];
    const lines = [];
    const items0 = [];
    const ours = /Exported from Wamplame/.test(text);
    const pname = (n) => (ours && /^[A-Za-z][A-Za-z]/.test(n) ? n.slice(1) : n);
    for (let raw of String(text).replace(/\r/g, '').split('\n')) {
      raw = raw.replace(/;.*$/, '').replace(/\$.*$/, '');
      if (/^\s*\+/.test(raw) && lines.length) lines[lines.length - 1] += ' ' + raw.replace(/^\s*\+/, '');
      else lines.push(raw);
    }
    const models = {};
    const subckts = new Set();
    const marked = new Set();
    for (const l of lines) {
      const m = l.match(/^\*\s*wamplame:part\s+(\{.*\})\s*$/);
      if (!m) continue;
      try {
        const o = JSON.parse(m[1]);
        if (!W.PARTS[o.t]) continue;
        marked.add(String(o.n).replace(/[^A-Za-z0-9_]/g, '_').toLowerCase());
        items0.push({ type: o.t, name: o.n, nodes: o.pins, props: o.props || {} });
      } catch {}
    }
    // an element belongs to a marked part if its name (minus the type letter) is that part's name, optionally with _suffix
    const ofMarked = (raw) => { const r = raw.slice(1).toLowerCase(); for (const m of marked) if (r === m || r.startsWith(m + '_')) return true; return false; };
    for (const l of lines) {
      const m = l.match(/^\s*\.model\s+(\S+)\s+([A-Za-z]+)/i);
      if (m) models[m[1].toLowerCase()] = m[2].toLowerCase();
      const sc = l.match(/^\s*\.subckt\s+(\S+)/i);
      if (sc) subckts.add(sc[1].toLowerCase());
    }
    // elem: the element's own name (e.g. "DD1"): our exports name a diode's model
    // M_diode_<model>_<part name> (each diode carries its own tolerance), so that suffix is removed
    // and the rest matched exactly, before any looser matching for files from elsewhere
    const known = (kind, name, fallback, elem) => {
      const keys = Object.keys(W.MODELS[kind]);
      let n = String(name || '').toLowerCase();
      const san = (k) => k.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (elem && n.startsWith('m_' + kind + '_')) {
        const suf = '_' + san(elem.slice(1));
        const base = n.endsWith(suf) ? n.slice(0, -suf.length) : n;
        const own = keys.find((k) => 'm_' + kind + '_' + san(k) === base);
        if (own) return own;
      }
      // exact full name, then our own exported model names (M_diode_LED__green_ holds the whole key
      // with punctuation as '_'), then the bare part number; longest key first, so "LED (green)" is not
      // taken for "LED (red)" just because both start with "led"
      const bare = (k) => k.toLowerCase().replace(/ \(.*\)/, '');
      const byLen = keys.slice().sort((a, b) => b.length - a.length);
      const hit = keys.find((k) => k.toLowerCase() === n) || keys.find((k) => bare(k) === n)
        || byLen.find((k) => n.includes(san(k))) || byLen.find((k) => n.includes(bare(k)));
      if (!hit) warnings.push(`Model "${name}" isn't in Wamplame's library, so ${fallback} is used instead.`);
      return hit || fallback;
    };
    let names = {};
    for (const l of lines) { const m = l.match(/^\*\s*wamplame:names\s+(\{.*\})\s*$/); if (m) try { names = JSON.parse(m[1]); } catch {} }
    const items = items0; // {type, name, nodes:{pin:net}, props}
    const supplies = {};
    let inSub = false;
    for (const l of lines) {
      const t = l.trim();
      if (!t || t.startsWith('*')) continue;
      if (/^\.subckt/i.test(t)) { inSub = true; continue; }
      if (/^\.ends/i.test(t)) { inSub = false; continue; }
      if (inSub || t.startsWith('.')) continue;
      const f = t.split(/\s+/);
      const name = pname(f[0]), k = f[0][0].toUpperCase();
      if (ofMarked(f[0])) continue;
      const vals = f.slice(3).join(' ');
      switch (k) {
        case 'R':
          items.push({ type: 'resistor', name, nodes: { 1: f[1], 2: f[2] }, props: { value: short(W.parseSpiceValue(f[3])) } }); break;
        case 'C': items.push({ type: 'capacitor', name, nodes: { 1: f[1], 2: f[2] }, props: { value: short(W.parseSpiceValue(f[3])) } }); break;
        case 'L': items.push({ type: 'inductor', name, nodes: { 1: f[1], 2: f[2] }, props: { value: short(W.parseSpiceValue(f[3])) } }); break;
        case 'D': items.push({ type: 'diode', name, nodes: { a: f[1], k: f[2] }, props: { model: known('diode', f[3], '1N4148', f[0]) } }); break;
        case 'Q': {
          const mi = f.length > 5 && !/=/.test(f[5]) && models[(f[5] || '').toLowerCase()] ? 5 : 4;
          const pnp = models[(f[mi] || '').toLowerCase()] === 'pnp';
          items.push({ type: pnp ? 'pnp' : 'npn', name, nodes: { c: f[1], b: f[2], e: f[3] }, props: { model: known(pnp ? 'pnp' : 'npn', f[mi], pnp ? '2N3906' : '2N3904', f[0]) } });
          break;
        }
        case 'J':
          if (models[(f[4] || '').toLowerCase()] === 'pjf') warnings.push(`${name} is a P-channel JFET, which Wamplame doesn't have yet; it was drawn as an N-channel JFET.`);
          items.push({ type: 'njf', name, nodes: { d: f[1], g: f[2], s: f[3] }, props: { model: known('njf', f[4], 'J201', f[0]) } });
          break;
        case 'M':
          if (models[(f[5] || '').toLowerCase()] === 'pmos') warnings.push(`${name} is a P-channel MOSFET, which Wamplame doesn't have yet; it was drawn as an N-channel MOSFET.`);
          items.push({ type: 'nmos', name, nodes: { d: f[1], g: f[2], s: f[3] }, props: { model: known('nmos', f[5], 'BS170', f[0]) } });
          break;
        case 'V': {
          if (/^VS_/i.test(f[0])) break; // current sense (older exports)
          const gndNeg = /^(0|gnd)$/i.test(f[2]);
          const isSig = /\b(ac|sine?|pwl|pulse)\b/i.test(vals);
          if (isSig && gndNeg) {
            const sin = vals.match(/sine?\s*\(\s*\S+\s+(\S+)\s+(\S+)/i);
            items.push({ type: 'input', name: ours ? name : 'J_' + name, nodes: { o: f[1] }, props: { ...(sin ? { level: short(W.parseSpiceValue(sin[1])), freq: short(W.parseSpiceValue(sin[2])) } : {}), source: IDEAL_SOURCE } });
          } else if (gndNeg) {
            const v = W.parseSpiceValue((vals.match(/(?:dc\s+)?([+-]?[\d.]+\w*)/i) || [])[1]);
            if (isFinite(v) && v !== 0) supplies[f[1]] = v;
            else warnings.push(`Voltage source ${name} was skipped.`);
          } else warnings.push(`Voltage source ${name} isn't connected to ground, so it was skipped.`);
          break;
        }
        case 'X': {
          const sub = f[f.length - 1], nodes = f.slice(1, -1);
          if (/^m_opamp_/i.test(sub) && nodes.length === 5) {
            // Wamplame's own op-amp: in+ in- out vcc vee
            items.push({ type: 'opamp', name, nodes: { '+': nodes[0], '-': nodes[1], o: nodes[2] }, props: { model: known('opamp', sub.replace(/^m_opamp_/i, '').replace(/_/g, ' '), 'TL072') } });
          } else if (/^wfv1$/i.test(sub) && nodes.length === 28) {
            const nd = {}; nodes.forEach((n, j) => (nd[String(j + 1)] = n));
            items.push({ type: 'fv1', name, nodes: nd, props: {} });
          } else if (/opamp|op-amp|tl07|4558|5532|358|ne55|lm|ua741|741/i.test(sub) && nodes.length >= 5) {
            // LTspice op-amp order: In+ In- V+ V- OUT
            items.push({ type: 'opamp', name, nodes: { '+': nodes[0], '-': nodes[1], o: nodes[4] }, props: { model: known('opamp', sub, 'TL072') } });
          } else warnings.push(`${name} uses the subcircuit "${sub}", which Wamplame can't import; it was left out.`);
          break;
        }
        default:
          warnings.push(`"${name}" (${k}) isn't a part type Wamplame can import; it was left out.`);
      }
    }
    // output: a node called out/vout gets an output jack
    const allNodes = new Set(items.flatMap((i) => Object.values(i.nodes)));
    const outNode = [...allNodes].find((n) => /^v?out$/i.test(n));
    if (items.some((i) => i.type === 'output')) { /* output jacks came back from their markers */ }
    else if (outNode) items.push({ type: 'output', name: 'J_OUT', nodes: { i: outNode }, props: {} });
    else warnings.push('No node called "out" was found, so no output jack was added.');

    if (!items.length) throw new Error('no parts were found in it');
    for (const it of items) if (Object.prototype.hasOwnProperty.call(names, it.name) && typeof names[it.name] === 'string') it.name = names[it.name];
    return { doc: W.itemsToDoc(items, supplies), warnings };
  };

  // Build a drawing from parts + their nets: parts packed left to right, each pin joined to its
  // net by a short lead and a net tag (or ground / supply rail). supplies: {net: volts}.
  W.itemsToDoc = function (items, supplies = {}, name = 'Imported circuit') {
    // power: choose supply from the sources found
    const vs = Object.values(supplies);
    let power = '9V', customPower = '';
    if (vs.length) {
      const set = [...new Set(vs)].sort((a, b) => b - a);
      const match = Object.entries(W.POWER).find(([, r]) => { const rv = Object.values(r).sort((a, b) => b - a); return rv.length === set.length && rv.every((x, i) => x === set[i]); });
      if (match) power = match[0]; else { power = 'Custom'; customPower = set.join(', '); }
    }
    const railName = (v) => (v > 0 ? '+' : '') + v;
    // layout: grid, every pin gets a short lead and a net tag / ground / rail
    const parts = [], wires = [];
    // pack left to right by each part's real size (plus room for leads and tags), wrapping rows
    const MX = 90, MY = 50, ROWW = 1100;
    let cx = 0, cy = 0, rowH = 0;
    const snapG = (v) => Math.round(v / 10) * 10;
    items.forEach((it) => {
      const def = W.PARTS[it.type];
      const [bx1, by1, bx2, by2] = def.box;
      const w = bx2 - bx1 + MX * 2, h = by2 - by1 + MY * 2;
      if (cx > 0 && cx + w > ROWW) { cx = 0; cy += rowH; rowH = 0; }
      const x = snapG(cx + MX - bx1), y = snapG(cy + MY - by1);
      cx += w; rowH = Math.max(rowH, h);
      const props = {};
      for (const pr of def.props) props[pr.k] = pr.def;
      Object.assign(props, it.props);
      parts.push([it.type, it.name, x, y, 0, props]);
      for (const pin of def.pins) {
        const nd = it.nodes[pin.n];
        if (nd == null) continue;
        const px = x + pin.x, py = y + pin.y;
        const horiz = pin.x <= def.box[0] || pin.x >= def.box[2] || (pin.y > def.box[1] && pin.y < def.box[3] && Math.abs(pin.x) >= Math.abs(pin.y));
        const dx = horiz ? (it.type === 'output' ? -20 : Math.sign(pin.x || 1) * 20) : 0, dy = horiz ? 0 : Math.sign(pin.y || 1) * 20;
        const ex = px + dx, ey = py + dy;
        wires.push([px, py, ex, ey]);
        if (/^(0|gnd)$/i.test(nd)) parts.push(['ground', 'G', ex, ey, dy < 0 ? 2 : 0]);
        else if (supplies[nd] != null) parts.push(['rail', 'V', ex, ey, dy > 0 ? 2 : 0, { rail: railName(supplies[nd]) }]);
        else parts.push(['tag', 'T', ex, ey, dx < 0 ? 2 : 0, { tag: nd }]);
      }
    });
    const doc = W.makeDoc(name, power, parts, wires);
    doc.customPower = customPower;
    return doc;
  };
})();
