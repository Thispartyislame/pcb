// Connectivity, netlist building, and plain-English checks before and after a run.
(function () {
  const W = (window.W = window.W || {});
  const key = (x, y) => x + ',' + y;
  const sname = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_');

  // ---------- geometry ----------
  function xform(part, x, y) {
    if (part.flip) x = -x;
    for (let i = 0; i < (part.rot || 0); i++) [x, y] = [-y, x];
    return [part.x + x, part.y + y];
  }
  W.xform = xform;
  W.pinPos = (part, pin) => xform(part, pin.x, pin.y);
  W.pinsOf = (part) => W.PARTS[part.type].pins.map((pin) => {
    const [x, y] = xform(part, pin.x, pin.y);
    return { pin, x, y };
  });

  function onSegment(px, py, w) {
    const { x1, y1, x2, y2 } = w;
    if ((px === x1 && py === y1) || (px === x2 && py === y2)) return false;
    const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    if (Math.abs(cross) > 1e-6) return false;
    return px >= Math.min(x1, x2) && px <= Math.max(x1, x2) && py >= Math.min(y1, y2) && py <= Math.max(y1, y2);
  }
  W.onSegment = onSegment;

  // ---------- union-find ----------
  function UF() {
    const p = new Map();
    const find = (a) => {
      if (!p.has(a)) p.set(a, a);
      let r = a;
      while (p.get(r) !== r) r = p.get(r);
      while (p.get(a) !== r) { const n = p.get(a); p.set(a, r); a = n; }
      return r;
    };
    return { find, union: (a, b) => p.set(find(a), find(b)), keys: () => [...p.keys()] };
  }

  // ---------- connectivity ----------
  // Returns nets with names, which pins/points are on them, and lookups.
  W.connect = function (doc) {
    const tagCase = new Map();
    const uf = UF();
    const points = new Set();
    for (const w of doc.wires) { points.add(key(w.x1, w.y1)); points.add(key(w.x2, w.y2)); uf.union(key(w.x1, w.y1), key(w.x2, w.y2)); }
    const pinList = [];
    for (const part of doc.parts) {
      for (const { pin, x, y } of W.pinsOf(part)) {
        const k = key(x, y);
        points.add(k); uf.find(k);
        pinList.push({ part, pin, k });
        if (part.type === 'ground') uf.union(k, 'GND');
        if (part.type === 'rail') uf.union(k, 'RAIL:' + part.props.rail);
        if (part.type === 'tag') { const t = String(part.props.tag).trim(); if (/^(gnd|0)$/i.test(t)) uf.union(k, 'GND'); else { const lc = t.toLowerCase(); if (!tagCase.has(lc)) tagCase.set(lc, t); uf.union(k, 'TAG:' + lc); } }
      }
    }
    // T-junctions: any point touching the middle of a wire joins it
    for (const k of points) {
      const [x, y] = k.split(',').map(Number);
      for (const w of doc.wires) if (onSegment(x, y, w)) uf.union(k, key(w.x1, w.y1));
    }

    const nets = new Map(); // root -> net
    const netOf = (root) => {
      if (!nets.has(root)) nets.set(root, { root, name: null, pins: [], points: [], rails: new Set(), ground: false, tags: new Set() });
      return nets.get(root);
    };
    for (const k of points) netOf(uf.find(k)).points.push(k);
    for (const pl of pinList) netOf(uf.find(pl.k)).pins.push(pl);
    for (const k of uf.keys()) {
      const n = netOf(uf.find(k));
      if (k === 'GND') n.ground = true;
      else if (k.startsWith('RAIL:')) n.rails.add(k.slice(5));
      else if (k.startsWith('TAG:')) n.tags.add(tagCase.get(k.slice(4)) || k.slice(4));
    }
    // names
    const used = new Set(['0']);
    const claim = (base) => { let n = base, i = 2; while (used.has(n)) n = base + '_' + i++; used.add(n); return n; };
    let auto = 1;
    for (const n of nets.values()) {
      if (n.ground) { n.name = '0'; continue; }
      if (n.rails.size) { const r = [...n.rails][0]; n.name = claim((r.startsWith('-') ? 'vm' : 'vp') + sname(r.replace(/^[+-]/, ''))); continue; }
      const jack = n.pins.find((p) => W.PARTS[p.part.type].netName);
      if (jack) { n.name = claim(W.PARTS[jack.part.type].netName); continue; }
      if (n.tags.size) { n.name = claim('t_' + sname([...n.tags][0])); continue; }
    }
    for (const n of nets.values()) if (!n.name) { while (used.has('n' + auto)) auto++; n.name = claim('n' + auto); }

    const pinNet = new Map(); // partId:pin -> net
    for (const n of nets.values()) for (const p of n.pins) pinNet.set(p.part.id + ':' + p.pin.n, n);
    const pointNet = new Map();
    for (const n of nets.values()) for (const k of n.points) pointNet.set(k, n);
    return { nets: [...nets.values()].filter((n) => n.points.length), pinNet, pointNet, uf };
  };

  // ---------- describing things in plain English ----------
  const TWO_PIN = new Set(['resistor', 'capacitor', 'inductor', 'diode']);
  function pinDesc(part, pin) {
    const d = W.PARTS[part.type];
    if (part.type === 'input') return 'the guitar input';
    if (part.type === 'output') return 'the output';
    if (part.type === 'ground' || part.type === 'rail' || part.type === 'tag') return null;
    if (TWO_PIN.has(part.type) && part.type !== 'diode') return part.name;
    return `${part.name}'s ${pin.label || pin.n}`;
  }
  W.netDesc = function (net) {
    const bits = [...new Set(net.pins.map((p) => pinDesc(p.part, p.pin)).filter(Boolean))];
    if (!bits.length) return 'this point';
    if (bits.length === 1) return bits[0];
    const shown = bits.slice(0, 3);
    return 'the point joining ' + shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1] + (bits.length > 3 ? ' (and more)' : '');
  };
  const partsOn = (net) => [...new Set(net.pins.map((p) => p.part.id))];

  // ---------- supply ----------
  W.POWER = {
    '9V': { '+9': 9 },
    '18V': { '+18': 18 },
    '+9V / -9V': { '+9': 9, '-9': -9 },
    '+18V / +9V / -9V': { '+18': 18, '+9': 9, '-9': -9 },
    '+12V / -12V': { '+12': 12, '-12': -12 },
    '+15V / -15V': { '+15': 15, '-15': -15 },
  };
  W.railsFor = function (doc) {
    if (doc.power === 'Custom') {
      const out = {};
      for (const s of String(doc.customPower || '').split(/[,\s/]+/)) {
        const v = parseFloat(s);
        if (isFinite(v) && v !== 0) out[(v > 0 ? '+' : '') + v] = v;
      }
      return Object.keys(out).length ? out : { '+9': 9 };
    }
    return W.POWER[doc.power] || W.POWER['9V'];
  };

  // ---------- build netlist + pre-run checks ----------
  // Returns { netlist, issues, conn, ctx } ; issues: {level:'error'|'warn'|'info', text, parts:[ids], wires:[ids]}
  W.build = function (doc, analysis, opts = {}) {
    const issues = [];
    const add = (level, text, parts = [], wires = []) => issues.push({ level, text, parts, wires });
    const conn = W.connect(doc);
    const rails = W.railsFor(doc);

    if (!doc.parts.length) { add('info', 'Add some parts from the list on the left, wire them up, then press Run.'); return { issues, conn }; }

    // names must be unique for the simulator
    const seen = new Map();
    for (const p of doc.parts) {
      if (W.PARTS[p.type].noName) continue;
      // the simulator ignores case and turns odd characters into _, so R1/r1 or R-1/R_1 clash
      const key = sname(p.name).toLowerCase();
      if (seen.has(key)) add('error', `Two parts are both called ${p.name}${seen.get(key).name !== p.name ? ` (the simulator can't tell "${seen.get(key).name}" and "${p.name}" apart)` : ''}. Rename one of them.`, [p.id, seen.get(key).id]);
      else seen.set(key, p);
    }

    // rails and ground
    const groundNet = conn.nets.find((n) => n.ground);
    if (!groundNet) add('error', 'There is no ground. Every circuit needs a ground symbol so the voltages have something to be measured from.');
    for (const n of conn.nets) {
      const bad = [...n.rails].filter((r) => !(r in rails));
      if (bad.length) add('error', `There is a ${bad[0]}V rail, but the power supply is set to ${doc.power === 'Custom' ? doc.customPower : doc.power}. Change the rail or the supply.`, n.pins.filter((p) => p.part.type === 'rail').map((p) => p.part.id));
      if (n.ground && n.rails.size) add('error', `The ${[...n.rails][0]}V supply is wired straight to ground. That's a short circuit.`, partsOn(n));
      else if (n.rails.size > 1) add('error', `The ${[...n.rails].join('V and ')}V rails are wired together. That's a short circuit between two supplies.`, partsOn(n));
    }

    // unconnected pins and lonely tags
    for (const n of conn.nets) {
      const real = n.pins.filter((p) => !['ground', 'rail', 'tag'].includes(p.part.type));
      if (real.length === 1 && !n.ground && !n.rails.size && n.pins.length === 1 && !real[0].pin.optional) {
        const { part, pin } = real[0];
        const d = W.PARTS[part.type];
        const what = d.pins.length === 1 ? `${part.type === 'input' ? 'The guitar input' : 'The output'} isn't connected to anything.` :
          ['resistor', 'capacitor', 'inductor'].includes(part.type) ? `One end of ${part.name} isn't connected to anything, so no signal can get through it.` :
          part.type === 'pot' ? `${part.name}'s ${pin.label || (pin.n === '1' ? 'left end' : 'right end')} isn't connected.${pin.n === '2' ? '' : ' That can be fine if you only use it as a variable resistor.'}` :
          `${part.name}'s ${pin.label || pin.n} isn't connected to anything.`;
        add(part.type === 'pot' && pin.n !== '2' ? 'info' : 'warn', what, [part.id]);
      }
      for (const t of n.tags) {
        const tagsHere = n.pins.filter((p) => p.part.type === 'tag');
        if (n.pins.length === tagsHere.length) add('warn', `Net tag "${t}" isn't connected to any part.`, tagsHere.map((p) => p.part.id));
        else if (tagsHere.length === 1) add('warn', `Net tag "${t}" is used only once, so it doesn't join anything yet. Tags connect wherever the same name appears; check the spelling if it should match another tag.`, tagsHere.map((p) => p.part.id));
      }
    }

    // parts whose pins are all on one net do nothing
    for (const part of doc.parts) {
      const d = W.PARTS[part.type];
      if (d.pins.length < 2) continue;
      const ns = new Set(d.pins.map((pin) => conn.pinNet.get(part.id + ':' + pin.n)));
      if (ns.size === 1) add('warn', `Both ends of ${part.name} are wired to the same point, so it does nothing.`, [part.id]);
    }

    // wires that end in mid-air
    const pinPts = new Set();
    for (const part of doc.parts) for (const { x, y } of W.pinsOf(part)) pinPts.add(key(x, y));
    const endCount = new Map();
    for (const w of doc.wires) for (const k of [key(w.x1, w.y1), key(w.x2, w.y2)]) endCount.set(k, (endCount.get(k) || 0) + 1);
    const loose = [];
    for (const w of doc.wires) {
      for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) {
        const k = key(x, y);
        if (pinPts.has(k) || endCount.get(k) > 1) continue;
        if (doc.wires.some((o) => o !== w && onSegment(x, y, o))) continue;
        loose.push(w.id);
      }
    }
    if (loose.length) add('info', loose.length === 1 ? 'A wire ends without touching anything.' : `${loose.length} wire ends don't touch anything.`, [], [...new Set(loose)]);

    if (!doc.parts.some((p) => p.type === 'input')) add('info', 'There is no guitar input yet. Add one so you can see what the circuit does to a signal.');
    if (!doc.parts.some((p) => p.type === 'output')) add('info', 'There is no output yet. Add one where the signal leaves the pedal.');

    // DC path to ground: nodes only reached through capacitors or into gates/op-amp inputs float
    const uf = UF();
    const nameOf = (part, pin) => conn.pinNet.get(part.id + ':' + pin).name;
    const link = (a, b) => uf.union(a, b);
    uf.find('0');
    for (const n of conn.nets) { uf.find(n.name); if (n.rails.size) link(n.name, '0'); }
    for (const part of doc.parts) {
      const N = (pin) => nameOf(part, pin);
      switch (part.type) {
        case 'resistor': case 'inductor': link(N('1'), N('2')); break;
        case 'pot': link(N('1'), N('2')); link(N('2'), N('3')); break;
        case 'diode': link(N('a'), N('k')); break;
        case 'npn': case 'pnp': link(N('b'), N('e')); link(N('c'), N('e')); break;
        case 'njf': link(N('d'), N('s')); break; // the gate is not a DC path: it needs its own resistor
        case 'nmos': link(N('d'), N('s')); break;
        case 'opamp': link(N('o'), '0'); break;
        case 'spdt': link(N('c'), N(part.props.pos === 'B' ? 'b' : 'a')); break;
        case 'input': link(N('o'), '0'); break;
        default: { const d = W.PARTS[part.type]; if (d.dcLinks) d.dcLinks(part, N, link); break; }
        case 'output': link(N('i'), '0'); break;
      }
    }
    const floating = conn.nets.filter((n) => !n.ground && uf.find(n.name) !== uf.find('0') && n.pins.length > 1);
    const groups = new Map();
    for (const n of floating) { const r = uf.find(n.name); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(n); }
    for (const g of groups.values()) {
      const n = g[0];
      add('warn', `Nothing sets a steady DC voltage at ${W.netDesc(n)}. It only connects through capacitors or into inputs that draw no current, so its voltage will drift. Usually it needs a resistor to ground or to a bias voltage.`, [...new Set(g.flatMap(partsOn))]);
    }

    if (issues.some((i) => i.level === 'error')) return { issues, conn };

    // ---------- netlist ----------
    const railNames = Object.keys(rails);
    const hiRail = railNames.reduce((a, b) => (rails[b] > rails[a] ? b : a));
    const loRail = railNames.reduce((a, b) => (rails[b] < rails[a] ? b : a));
    const railNet = (r) => {
      const n = conn.nets.find((x) => x.rails.has(r));
      return n ? n.name : (r.startsWith('-') ? 'vm' : 'vp') + sname(r.replace(/^[+-]/, ''));
    };
    const ctx = {
      opts, models: {}, sense: {}, hi: railNet(hiRail), lo: rails[loRail] < 0 ? railNet(loRail) : '0', railSources: {},
      problem: (p, text) => add('error', text, [p.id]),
    };
    const lines = ['* Wamplame circuit: ' + (doc.name || 'Untitled')];
    for (const r of railNames) {
      const vname = 'VRAIL_' + (r.startsWith('-') ? 'N' : 'P') + sname(r.replace(/^[+-]/, ''));
      ctx.railSources[r] = vname;
      lines.push(`${vname} ${railNet(r)} 0 DC ${W.spiceNum(rails[r])}`);
    }
    // Parts that emit several elements name them <letter><name>_<suffix> and their inner points
    // <name>_<suffix>. A user's part or tag can still land on the same name (a resistor called
    // "J1_s" next to the guitar input J1, or an input called "t" next to a tag "s", whose net is
    // t_s): ngspice would stop or silently join them, so such clashes are reported instead.
    const elemOwner = new Map(), netLower = new Map();
    for (const n of conn.nets) netLower.set(n.name.toLowerCase(), n);
    for (const part of doc.parts) {
      const d = W.PARTS[part.type];
      if (!d.emit) continue;
      const N = (pin) => nameOf(part, pin);
      const nm = sname(part.name), own = new Set(d.pins.map((pin) => N(pin.n).toLowerCase()));
      const out = d.emit({ ...part, name: nm }, N, ctx);
      let inSub = false;
      for (const line of out) for (const ln of String(line).split('\n')) {
        const tok = ln.trim().split(/\s+/);
        if (!tok[0] || tok[0][0] === '*' || tok[0][0] === '+') continue;
        if (/^\.subckt$/i.test(tok[0])) { inSub = true; continue; }
        if (/^\.ends$/i.test(tok[0])) { inSub = false; continue; }
        if (tok[0][0] === '.' || inSub) continue;
        const el = tok[0].toLowerCase(), other = elemOwner.get(el);
        if (other && other !== part) add('error', `${other.name} and ${part.name} end up with the same name inside the simulator (${tok[0]}). Rename one of them.`, [other.id, part.id]);
        else elemOwner.set(el, part);
        const pre = nm.toLowerCase() + '_';
        for (const t of tok.slice(1)) {
          const tl = t.toLowerCase();
          if (!tl.startsWith(pre) || own.has(tl) || !netLower.has(tl)) continue;
          const net = netLower.get(tl), tags = [...net.tags];
          add('error', `${part.name} uses an inner point called ${t} in the simulator, and ${tags.length ? `the net tag "${tags[0]}"` : W.netDesc(net)} ends up with the same name. Rename ${part.name} or the tag.`, [part.id, ...partsOn(net)]);
        }
      }
      lines.push(...out);
    }
    if (issues.some((i) => i.level === 'error')) return { issues, conn };
    // tiny leak on every node keeps the maths solvable when something floats
    let i = 0;
    for (const n of conn.nets) if (n.name !== '0') lines.push(`RLEAK${i++} ${n.name} 0 1e10`);
    lines.push(...Object.values(ctx.models));
    lines.push(`.options gmin=1e-12 reltol=${opts.reltol || '1e-4'}` + (opts.interp ? ' interp' : ''));
    if (opts.ic) lines.push(opts.ic);
    lines.push(analysis || '.op');
    lines.push('.end');
    // srcNode: the guitar's own signal (before the pickup's resistance and inductance; the same as
    // inputNet when the input is set to an ideal source); inputNet: the jack. v(srcNode) is the AC 1 V
    // reference, so out / srcNode includes the pickup's loading and out / inputNet doesn't.
    return { netlist: lines.join('\n'), issues, conn, ctx, rails, srcNode: ctx.srcNode ? ctx.srcNode.toLowerCase() : null, inputNet: ctx.inputNet || null };
  };

  // ---------- reading results + post-run checks ----------
  W.readOp = function (doc, built, result) {
    const volts = { '0': 0 };
    const amps = {};
    for (const d of result.data) {
      const m = d.name.match(/^v\((.+)\)$/i);
      if (m) volts[m[1].toLowerCase()] = d.values[0];
      const a = d.name.match(/^i\((.+)\)$/i);
      if (a) amps[a[1].toLowerCase()] = d.values[0];
      if (!m && !a) volts[d.name.toLowerCase()] = d.values[0];
    }
    const V = (net) => volts[String(net).toLowerCase()] ?? 0;
    const issues = [];
    const add = (level, text, parts = []) => issues.push({ level, text, parts });
    const { conn, ctx, rails } = built;
    const pv = (part, pin) => V(conn.pinNet.get(part.id + ':' + pin).name);
    const partInfo = {}; // id -> {lines:[]}

    for (const part of doc.parts) {
      const info = (partInfo[part.id] = { pins: {}, notes: [] });
      for (const pin of W.PARTS[part.type].pins) info.pins[pin.n] = pv(part, pin.n);
      const d = W.PARTS[part.type];
      const sense = (tag) => amps[(tag || '').toLowerCase()];
      switch (part.type) {
        case 'resistor': {
          const r = W.parseValue(part.props.value), dv = pv(part, '1') - pv(part, '2');
          const i = dv / r, p = dv * i;
          info.notes.push(`Current ${W.formatAmps(Math.abs(i))}`, `Power ${W.formatWatts(p)}`);
          if (p > 0.25) add('warn', `${part.name} is burning ${W.formatWatts(p)}. A normal ¼ W resistor would overheat. Use a bigger value or a higher-wattage resistor.`, [part.id]);
          break;
        }
        case 'pot': {
          const r = W.parseValue(part.props.value), f = W.taper(part.props.taper, +part.props.pos);
          const p1 = (pv(part, '1') - pv(part, '2')) ** 2 / Math.max(1, r * f), p2 = (pv(part, '2') - pv(part, '3')) ** 2 / Math.max(1, r * (1 - f));
          info.notes.push(`Power ${W.formatWatts(p1 + p2)}`);
          if (p1 + p2 > 0.1) add('warn', `${part.name} is handling ${W.formatWatts(p1 + p2)}, more than a small pot is made for. Turned near the end, it may burn out.`, [part.id]);
          break;
        }
        case 'capacitor': {
          const dv = pv(part, '1') - pv(part, '2');
          info.notes.push(`Voltage across it ${W.formatVolts(Math.abs(dv))}`);
          if (String(part.props.kind).startsWith('Electrolytic') && dv < -0.3)
            add('warn', `${part.name} is an electrolytic capacitor fitted backwards: its + side is ${W.formatVolts(-dv)} lower than its − side. Flip it (H).`, [part.id]);
          break;
        }
        case 'diode': {
          const i = sense(ctx.sense[part.id]) ?? 0;
          info.notes.push(`Current ${W.formatAmps(Math.abs(i))}`);
          const led = String(part.props.model).startsWith('LED');
          if (led && i > 0.025) add('warn', `${part.name} has ${W.formatAmps(i)} through it. An LED burns out above about 20 mA. Put a resistor (2k2 to 4k7 is typical) in series.`, [part.id]);
          else if (!led && i > 0.2) add('warn', `${part.name} is carrying ${W.formatAmps(i)}, which is a lot for a small diode. Something may be shorting through it.`, [part.id]);
          break;
        }
        case 'npn': case 'pnp': {
          const s = part.type === 'npn' ? 1 : -1;
          const vbe = s * (pv(part, 'b') - pv(part, 'e')), vce = s * (pv(part, 'c') - pv(part, 'e'));
          const ge = /germanium/i.test(part.props.model);
          info.notes.push(`Base–emitter ${W.formatVolts(s * vbe)}`, `Collector–emitter ${W.formatVolts(s * vce)}`);
          if (vbe < (ge ? 0.1 : 0.45)) add('warn', `${part.name} is switched off: there's only ${W.formatVolts(vbe)} between its base and emitter (it needs about ${ge ? '0.2' : '0.6'} V). Check the resistors that bias its base.`, [part.id]);
          else if (vce < 0.25) add('warn', `${part.name} is saturated: its collector sits only ${W.formatVolts(vce)} from its emitter, so it can't swing and will distort or cut out. Usually the collector resistor is too big or the base gets too much current.`, [part.id]);
          break;
        }
        case 'njf': {
          const vgs = pv(part, 'g') - pv(part, 's'), vds = pv(part, 'd') - pv(part, 's');
          info.notes.push(`Gate–source ${W.formatVolts(vgs)}`, `Drain–source ${W.formatVolts(vds)}`);
          const vto = parseFloat(((W.MODELS.njf[part.props.model] || '').match(/VTO=(-?[\d.]+)/) || [])[1] || -1);
          // drain and source at the same DC voltage: used as a voltage-controlled resistor (phasers,
          // tremolos, switching), not as an amplifier, so the amplifier checks don't apply
          if (Math.abs(vds) < 0.02 && vgs < -0.1) { info.notes.push('Used as a voltage-controlled resistor'); break; }
          if (vgs > 0.3) add('warn', `${part.name}'s gate is ${W.formatVolts(vgs)} above its source. A JFET's gate should sit at or below the source, so it's acting like a diode instead of amplifying.`, [part.id]);
          else if (vgs < vto) add('warn', `${part.name} is pinched off (switched off): its gate is ${W.formatVolts(-vgs)} below the source. Reduce the source resistor or raise the gate.`, [part.id]);
          else if (vds < 0.3) add('warn', `${part.name}'s drain is almost at its source voltage (${W.formatVolts(vds)}), so it has no room to swing. The drain resistor is probably too big.`, [part.id]);
          break;
        }
        case 'nmos': {
          const vgs = pv(part, 'g') - pv(part, 's'), vds = pv(part, 'd') - pv(part, 's');
          info.notes.push(`Gate–source ${W.formatVolts(vgs)}`, `Drain–source ${W.formatVolts(vds)}`);
          const vto = parseFloat((W.MODELS.nmos[part.props.model].match(/VTO=([\d.]+)/) || [])[1] || 2);
          if (vgs < vto) add('warn', `${part.name} is switched off: its gate is only ${W.formatVolts(vgs)} above the source and it needs about ${vto} V to turn on.`, [part.id]);
          break;
        }
        case 'opamp': {
          const m = W.MODELS.opamp[part.props.model];
          const hi = V(ctx.hi) - m.dhi, lo = V(ctx.lo) + m.dlo, out = pv(part, 'o');
          info.notes.push(`Output ${W.formatVolts(out)}`, `Can swing ${W.formatVolts(lo)} to ${W.formatVolts(hi)}`);
          if (out > hi - 0.3 || out < lo + 0.3) {
            const single = ctx.lo === '0';
            add('warn', `${part.name}'s output is stuck at ${W.formatVolts(out)}, at the edge of what it can reach, so it will only pass a squashed signal or none. ${single ? `On a single supply its + input normally needs a bias voltage, often half the supply (${W.formatVolts(V(ctx.hi) / 2)}).` : 'Check that both inputs have a DC path to ground.'}`, [part.id]);
          }
          break;
        }
        default:
          if (d.check) d.check(part, (pin) => pv(part, pin), add, info, V, ctx, amps);
      }
    }
    // supply draw
    const draws = [];
    for (const [r, vname] of Object.entries(ctx.railSources)) {
      const i = -(amps[vname.toLowerCase()] ?? 0);
      draws.push({ rail: r, amps: i });
    }
    const total = draws.reduce((a, d) => a + Math.max(0, d.amps), 0);
    if (total > 0.1) add('warn', `The circuit draws ${W.formatAmps(total)} from the supply. Most pedals draw under 20 mA; this much suggests a short somewhere.`);
    return { volts, amps, issues, partInfo, draws, V };
  };

  // ---------- "where is it clipping?" ----------
  // Looks at every active part over a transient run (the test note) and says how close each one gets
  // to its limits: status 'ok' (green), 'near' (amber), 'clip' (red). Synchronous and cheap
  // (one pass over a few thousand samples per part).
  //
  //   W.clipReport(doc, built, result)   built = W.build(doc, '.tran ...'), result = W.sim.run(...).result
  //   W.clipReportNodes(doc, nodes, rate) nodes = renderCircuit(..., { allNodes: true }).nodes
  //
  // Thresholds (chosen so a part goes amber a little before it audibly flattens):
  //   op-amp   clip: output within 0.15 V of its limit (supply minus the model's dhi/dlo);
  //            near: within 0.75 V of it.
  //   BJT      clip: Vce below 0.3 V (saturated), or collector current below 5% of its resting value
  //            (cut off: Vbe more than 3 Vt below rest); near: Vce below 0.6 V, or current below 25%.
  //   JFET/MOSFET (amplifier) clip: below threshold (pinched off) or drain current below 5% of rest,
  //            drain falls into the triode region (Vds < Vgs - Vto), gate conducting (JFET Vgs > 0.4 V);
  //            near: current below 25% of rest, or within 0.3 V of the triode region.
  //   JFET/MOSFET as a voltage-controlled resistor (drain and source at the same DC voltage, phasers):
  //            its resistance stays linear while the signal across it is small next to Vgs - Vto;
  //            near when the peak drain-source swing is over 15% of that, clip over 40%.
  //   triode   clip: grid above the cathode by 0.2 V (grid current) or plate current below 5% of rest;
  //            near: grid within 0.1 V of the cathode, or plate current below 25% of rest.
  //   OTA      near: input difference over 30 mV peak (gain down about 10%); clip: over 100 mV.
  //   diode    clipping is its job: role 'clipper' (shunt to a steady point, or an anti-parallel pair),
  //            'signal' (rectifiers, series diodes), 'supply' (polarity protection), 'idle' (no signal
  //            across it). byDesign: true for clipper/signal. near: peak current over 1 uA (its
  //            resistance falls to tens of kilohms and it starts rounding peaks); clip: over 10 uA.
  const VT = 0.02585;
  const modelParam = (str, k, def) => { const m = String(str || '').match(new RegExp('\\b' + k + '=([-\\d.eE+]+)([a-zA-Z]*)', 'i')); return m ? W.parseValue(m[1] + (m[2] || '')) : def; };
  const fmtT = (t) => (t * 1000).toFixed(1) + ' ms';
  const pct = (x) => (x > 0 && x < 0.01 ? 'under 1%' : Math.round(x * 100) + '%');
  const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

  function clipCore(doc, conn, rails, getV, time, getI) {
    const railVals = Object.values(rails || { '+9': 9 });
    const vHi = Math.max(...railVals), vLo = Math.min(0, ...railVals);
    const n = time.length;
    const zero = new Float64Array(n);
    const netName = (part, pin) => { const x = conn.pinNet.get(part.id + ':' + pin); return x ? x.name : '0'; };
    const pinV = (part, pin) => { const nm = netName(part, pin); return nm === '0' ? zero : (getV(nm) || zero); };
    const netIsRail = (part, pin) => { const x = conn.pinNet.get(part.id + ':' + pin); return !!(x && x.rails && x.rails.size); };
    const pp = (a) => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; };
    const out = [];
    // Is there a feedback path from an op-amp's output to one of its inputs? Decided from the drawing
    // alone (not from how much the signal swings, which depends on the level), walking through
    // passive parts with no depth limit (T-networks, tone stacks), but not through points that are
    // held steady by design: ground, supply rails, other op-amps' outputs, nets tagged as a bias or
    // reference (VREF, VBIAS, ...), and nets with a big capacitor (1 uF or more) to ground or a rail
    // (a decoupled bias point or filtered supply: AC ground). An input sitting on such a point has
    // no feedback through it.
    const PASSIVE = new Set(['resistor', 'capacitor', 'pot', 'diode', 'inductor', 'spdt']);
    const BIAS_TAG = /^(v?ref|v?bias|vb|vr|vm|vmid|mid|half|vcc|vdd|vee|vss|v\+|v-|supply|[0-9]+v[0-9]*)$/i;
    const opOuts = new Set(doc.parts.filter((p) => p.type === 'opamp').map((p) => netName(p, 'o')));
    const netParts = new Map();
    for (const p of doc.parts) if (PASSIVE.has(p.type)) for (const pin of W.PARTS[p.type].pins) { const nm = netName(p, pin.n); if (!netParts.has(nm)) netParts.set(nm, []); netParts.get(nm).push(p); }
    const netOf = new Map();
    for (const x of conn.nets) netOf.set(x.name, x);
    const isAcGround = (nm) => nm === '0' || (netParts.get(nm) || []).some((p) => {
      if (p.type !== 'capacitor' || !(W.parseValue(p.props.value) >= 1e-6)) return false;
      const other = netName(p, '1') === nm ? netName(p, '2') : netName(p, '1');
      const o = netOf.get(other);
      return other === '0' || !!(o && (o.ground || (o.rails && o.rails.size)));
    });
    const held = new Map();
    const isHeld = (nm) => {
      if (!held.has(nm)) {
        const x = netOf.get(nm);
        held.set(nm, nm === '0' || !x || x.ground || (x.rails && x.rails.size > 0) || [...(x.tags || [])].some((t) => BIAS_TAG.test(String(t).trim())) || isAcGround(nm));
      }
      return held.get(nm);
    };
    const feedsBack = (op, inPin) => {
      const start = netName(op, 'o'), goal = netName(op, inPin);
      if (start === goal) return true;
      if (isHeld(goal) || isHeld(start)) return false;
      let front = [start]; const seen = new Set(front);
      while (front.length) {
        const next = [];
        for (const nm of front) for (const p of netParts.get(nm) || []) for (const pin of W.PARTS[p.type].pins) {
          if (p.type === 'spdt' && pin.n !== 'c' && pin.n !== (p.props.pos === 'B' ? 'b' : 'a')) continue; // only the thrown side conducts
          if (p.type === 'spdt' && netName(p, 'c') !== nm && netName(p, p.props.pos === 'B' ? 'b' : 'a') !== nm) continue;
          const m2 = netName(p, pin.n);
          if (m2 === goal) return true;
          if (seen.has(m2)) continue;
          seen.add(m2);
          if (isHeld(m2) || opOuts.has(m2)) continue;
          next.push(m2);
        }
        front = next;
      }
      return false;
    };
    // per-sample state: 2 = clip, 1 = near
    // Fractions are weighted by time (the simulator's time points are not evenly spaced). The first
    // clip time is when the part first goes INTO clipping inside the window (a part already clipping
    // when the window opens counts from its next entry), so parts can be ordered within a cycle.
    const span = n > 1 ? time[n - 1] - time[0] : 1;
    const wt = (i) => (n > 1 ? (time[Math.min(n - 1, i + 1)] - time[Math.max(0, i - 1)]) / 2 / span : 1);
    const finish = (part, kind, state, margin, detail, extra = {}) => {
      let first = null, firstNear = null, fClip = 0, any = false;
      for (let i = 0; i < n; i++) {
        if (state[i] === 2) { fClip += wt(i); any = true; if (first === null && i > 0 && state[i - 1] !== 2) first = time[i]; }
        if (state[i] >= 1 && firstNear === null && (i === 0 || state[i - 1] < 1 || i === n - 1)) firstNear = time[i];
      }
      if (any && first === null) first = time[0]; // clipping the whole window
      const status = any ? 'clip' : firstNear !== null ? 'near' : 'ok';
      out.push({ id: part.id, name: part.name, kind, status, margin, firstClipTime: first, firstNearTime: firstNear, clipFraction: Math.min(1, fClip), detail: detail(status, Math.min(1, fClip)), ...extra });
    };

    const opCount = doc.parts.filter((p) => p.type === 'opamp').length;
    const bjtCount = doc.parts.filter((p) => p.type === 'npn' || p.type === 'pnp').length;
    for (const part of doc.parts) {
      const t = part.type;
      if (t === 'opamp') {
        const m = W.MODELS.opamp[part.props.model] || W.MODELS.opamp.TL072;
        const o = pinV(part, 'o'), hi = vHi - m.dhi, lo = vLo + m.dlo;
        const st = new Uint8Array(n); let mHi = Infinity, mLo = Infinity, oMax = -Infinity, oMin = Infinity;
        for (let i = 0; i < n; i++) {
          const a = hi - o[i], b = o[i] - lo;
          mHi = Math.min(mHi, a); mLo = Math.min(mLo, b); oMax = Math.max(oMax, o[i]); oMin = Math.min(oMin, o[i]);
          const mm = Math.min(a, b); st[i] = mm < 0.15 ? 2 : mm < 0.75 ? 1 : 0;
        }
        const margin = Math.min(mHi, mLo), side = mHi <= mLo ? '+' : '−';
        const fromRail = side === '+' ? vHi - oMax : oMin - vLo, limit = side === '+' ? m.dhi : m.dlo;
        // no negative feedback (comparator), or positive feedback plus a timing capacitor from the
        // - input to a steady point (relaxation oscillator / square-wave LFO)
        const timing = (netParts.get(netName(part, '-')) || []).some((p) => p.type === 'capacitor' && isHeld(netName(p, '1') === netName(part, '-') ? netName(p, '2') : netName(p, '1')));
        if (!feedsBack(part, '-') || (timing && feedsBack(part, '+'))) {
          // no negative feedback: a comparator, Schmitt trigger or LFO square-wave stage, made to swing to its limits
          finish(part, 'opamp', st, margin, () => `Works as a switch (a comparator or oscillator), so its output jumping between its limits (${W.formatVolts(lo)} to ${W.formatVolts(hi)}) is normal.`,
            { swing: [oMin, oMax], limits: [lo, hi], role: 'comparator', byDesign: true });
          continue;
        }
        finish(part, 'opamp', st, margin, (s, f) => s === 'clip'
          ? (mHi < 0.15 && mLo < 0.15 ? `Output hits its limits on both sides (it can't get closer than ${W.formatVolts(m.dhi)} to the + supply or ${W.formatVolts(m.dlo)} to the − supply)` : `Output hits its ${side} limit (it can't get closer than ${W.formatVolts(limit)} to the ${side} supply)`)
            + (f < 0.01 ? ', but only for an instant on the sharpest peaks.' : `, flattened for ${pct(f)} of the note.`)
          : s === 'near' ? `Output gets within ${W.formatVolts(Math.max(0, fromRail))} of the ${side} supply (it clips at ${W.formatVolts(limit)}): a little more signal and it clips.`
          : `Output swings ${W.formatVolts(oMin)} to ${W.formatVolts(oMax)}, well inside its limits (${W.formatVolts(lo)} to ${W.formatVolts(hi)}).`,
        { swing: [oMin, oMax], limits: [lo, hi] });
      } else if (t === 'npn' || t === 'pnp') {
        const s = t === 'npn' ? 1 : -1, vb = pinV(part, 'b'), vc = pinV(part, 'c'), ve = pinV(part, 'e');
        const mstr = W.MODELS[t][part.props.model] || '', nf = modelParam(mstr, 'NF', 1);
        const vbe = new Float64Array(n), vce = new Float64Array(n);
        for (let i = 0; i < n; i++) { vbe[i] = s * (vb[i] - ve[i]); vce[i] = s * (vc[i] - ve[i]); }
        const vbeQ = median(vbe), ge = /germanium/i.test(part.props.model), on = vbeQ > (ge ? 0.08 : 0.4);
        const st = new Uint8Array(n); let vceMin = Infinity, vceMax = -Infinity, rMin = Infinity, satF = 0, cutF = 0;
        for (let i = 0; i < n; i++) {
          const r = Math.exp((vbe[i] - vbeQ) / (nf * VT));
          vceMin = Math.min(vceMin, vce[i]); vceMax = Math.max(vceMax, vce[i]); rMin = Math.min(rMin, r);
          const sat = vce[i] < 0.3 ? 2 : vce[i] < 0.6 ? 1 : 0, cut = !on ? 0 : r < 0.05 ? 2 : r < 0.25 ? 1 : 0;
          if (sat === 2) satF += wt(i); if (cut === 2) cutF += wt(i);
          st[i] = Math.max(sat, cut);
        }
        satF = Math.min(1, satF); cutF = Math.min(1, cutF);
        const margin = Math.min(vceMin - 0.3, on ? Math.log(rMin / 0.05) * nf * VT : Infinity);
        // A transistor fuzz (two or more transistors, no op-amp) makes its sound by driving its
        // transistors into saturation and cut-off, so that is "by design" -- as long as the
        // transistor really swings (its collector rises well clear of saturation on part of the
        // cycle). One stuck in saturation (badly biased) stays a fault.
        const fuzz = bjtCount >= 2 && !opCount && on && vceMax > 1 && satF < 0.97;
        const how = () => {
          const bits = [];
          if (satF > 0 || vceMin < 0.3) bits.push(`saturates (collector within ${W.formatVolts(Math.max(0, vceMin))} of the emitter) for ${pct(satF)} of the note`);
          if (cutF > 0) bits.push(`cuts off (current down to ${pct(rMin)} of rest) for ${pct(cutF)} of it`);
          return bits.join(' and ');
        };
        finish(part, 'bjt', st, margin, (stt) => !on ? `It sits switched off (base-emitter ${W.formatVolts(s * vbeQ)}) and only conducts on signal peaks.` + (stt === 'clip' ? ` It also saturates (collector within ${W.formatVolts(Math.max(0, vceMin))} of the emitter).` : '')
          : stt === 'clip' && fuzz ? `Driven hard: it ${how()}. That's how a transistor fuzz makes its sound.`
          : stt === 'clip' ? (vceMax < 0.6 ? `Stuck in saturation: the collector never gets more than ${W.formatVolts(vceMax)} above the emitter, so almost no signal gets through. Check its bias resistors.`
            : `${how().replace(/^./, (c) => c.toUpperCase())}, so the wave is flattened there.`)
          : stt === 'near' ? (vceMin < 0.6 ? `Collector gets within ${W.formatVolts(vceMin)} of the emitter: close to saturating.` : `Its current drops to ${pct(rMin)} of the resting value on peaks: close to cutting off.`)
          : `Works in its linear range (lowest collector-emitter ${W.formatVolts(vceMin)}, current never below ${pct(rMin)} of rest).`,
        { off: !on || undefined, saturated: satF, cutOff: cutF, ...(fuzz ? { role: 'fuzz' } : {}) });
        if (fuzz && out[out.length - 1].status !== 'ok') out[out.length - 1].byDesign = true;
      } else if (t === 'njf' || t === 'nmos') {
        const vg = pinV(part, 'g'), vd = pinV(part, 'd'), vs = pinV(part, 's');
        const mstr = (W.MODELS[t] || {})[part.props.model] || '', vto = modelParam(mstr, 'VTO', t === 'njf' ? -1 : 2);
        const vgs = new Float64Array(n), vds = new Float64Array(n);
        for (let i = 0; i < n; i++) { vgs[i] = vg[i] - vs[i]; vds[i] = vd[i] - vs[i]; }
        const vgsQ = median(vgs), vdsQ = median(vds), ov = vgsQ - vto;
        const st = new Uint8Array(n);
        if (Math.abs(vdsQ) < 0.05) {
          // voltage-controlled resistor
          // nonlinearity of its current: Vds / (2 (Vgs - Vto)) in the triode-region equation. Close to
          // pinch-off (Vgs - Vto under 10% of |Vto|) it is a very high resistance that barely loads the
          // signal, so those moments are not counted.
          let worst = 0, vdsPk = 0;
          for (let i = 0; i < n; i++) {
            const od = vgs[i] - vto;
            vdsPk = Math.max(vdsPk, Math.abs(vds[i]));
            if (od < 0.1 * Math.abs(vto)) { st[i] = 0; continue; }
            const x = Math.abs(vds[i]) / (2 * od);
            worst = Math.max(worst, x);
            st[i] = x > 0.3 ? 2 : x > 0.12 ? 1 : 0;
          }
          finish(part, t === 'njf' ? 'jfet' : 'mosfet', st, 0.3 - worst, (s) => s === 'ok' ? `Used as a voltage-controlled resistor; the signal across it (${W.formatVolts(vdsPk)} peak) is small enough to stay linear.`
            : `Used as a voltage-controlled resistor, but the signal across it (${W.formatVolts(vdsPk)} peak) is large next to its gate drive (Vgs − Vto), so its resistance changes with the signal by up to ${pct(worst)} and adds ${s === 'clip' ? 'noticeable' : 'a little'} distortion. Less signal across it, or feeding half the drain signal back to the gate, keeps it clean.`,
          { role: 'vcr' });
        } else {
          let rMin = Infinity, triMin = Infinity, gMax = -Infinity, why = { cut: 0, tri: 0, gate: 0 };
          const idQ = ov > 0 ? ov * ov : 0;
          for (let i = 0; i < n; i++) {
            const o = vgs[i] - vto, r = idQ > 0 ? Math.max(0, o) ** 2 / idQ : 1, tri = vds[i] - Math.max(0, o);
            rMin = Math.min(rMin, r); triMin = Math.min(triMin, tri); gMax = Math.max(gMax, vgs[i]);
            const cut = idQ > 0 ? (r < 0.05 ? 2 : r < 0.25 ? 1 : 0) : 0, tr = tri < 0 ? 2 : tri < 0.3 ? 1 : 0, g = t === 'njf' && vgs[i] > 0.4 ? 2 : 0;
            if (cut === 2) why.cut++; if (tr === 2) why.tri++; if (g === 2) why.gate++;
            st[i] = Math.max(cut, tr, g);
          }
          const big = Object.entries(why).sort((a, b) => b[1] - a[1])[0][0];
          finish(part, t === 'njf' ? 'jfet' : 'mosfet', st, Math.min(triMin, idQ > 0 ? rMin - 0.05 : Infinity), (s, f) => idQ <= 0 ? `It sits switched off (gate-source ${W.formatVolts(vgsQ)}, below its ${W.formatVolts(vto)} threshold).`
            : s === 'clip' ? (big === 'cut' ? `${t === 'njf' ? 'Pinches' : 'Switches'} off on part of each cycle: its current drops to ${pct(rMin)} of the resting value (flattened ${pct(f)} of the note).`
              : big === 'tri' ? `The drain swings down too far (out of its linear region), so peaks flatten (${pct(f)} of the note).`
              : `Its gate rises above the source and conducts like a diode, clipping that side of the wave.`)
            : s === 'near' ? (triMin < 0.3 ? `The drain swings close to the bottom of its linear region.` : `Its current drops to ${pct(rMin)} of the resting value on peaks: close to ${t === 'njf' ? 'pinching off' : 'switching off'}.`)
            : `Works in its linear range.`);
        }
      } else if (t === 'triode') {
        const m = (W.TUBES || {})[part.props.model] || { mu: 100, ex: 1.4, kp: 600, kvb: 300 };
        const vp = pinV(part, 'p'), vg = pinV(part, 'g'), vk = pinV(part, 'k');
        const ip = (vpk, vgk) => { const x = m.kp * (1 / m.mu + vgk / Math.sqrt(m.kvb + vpk * vpk)); const e = (Math.max(vpk, 0) / m.kp) * (x > 50 ? x : Math.log1p(Math.exp(x))); return Math.pow(Math.max(e, 0), m.ex); };
        const cur = new Float64Array(n), vgk = new Float64Array(n);
        for (let i = 0; i < n; i++) { vgk[i] = vg[i] - vk[i]; cur[i] = ip(vp[i] - vk[i], vgk[i]); }
        const iq = median(cur), st = new Uint8Array(n); let rMin = Infinity, gMax = -Infinity, gc = 0;
        for (let i = 0; i < n; i++) {
          const r = iq > 0 ? cur[i] / iq : 1; rMin = Math.min(rMin, r); gMax = Math.max(gMax, vgk[i]);
          const g = vgk[i] > 0.2 ? 2 : vgk[i] > -0.1 ? 1 : 0; if (g === 2) gc++;
          st[i] = Math.max(g, r < 0.05 ? 2 : r < 0.25 ? 1 : 0);
        }
        finish(part, 'triode', st, Math.min(-0.1 - gMax, rMin - 0.05), (s, f) => s === 'clip' ? (gc ? `The grid rises above the cathode and draws current, flattening the tops (${pct(f)} of the note).` : `Cuts off on part of each cycle: plate current drops to ${pct(rMin)} of rest.`)
          : s === 'near' ? (gMax > -0.1 ? `The grid comes within ${W.formatVolts(Math.max(0, -gMax))} of the cathode: about to draw grid current.` : `Plate current drops to ${pct(rMin)} of rest on peaks: close to cutting off.`)
          : `Works in its linear range.`);
      } else if (t === 'ota') {
        const a = pinV(part, '3'), b = pinV(part, '2'), st = new Uint8Array(n); let pk = 0;
        for (let i = 0; i < n; i++) { const d = Math.abs(a[i] - b[i]); pk = Math.max(pk, d); st[i] = d > 0.1 ? 2 : d > 0.03 ? 1 : 0; }
        finish(part, 'ota', st, 0.1 - pk, (s) => s === 'ok' ? `Input difference stays small (${(pk * 1000).toFixed(0)} mV peak), so it works linearly.`
          : `Input difference reaches ${(pk * 1000).toFixed(0)} mV peak; an OTA input starts squashing above about 30 mV${s === 'clip' ? ' and is clipping hard here' : ''}. A bigger input divider keeps it clean.`);
      } else if (t === 'diode') {
        const va = pinV(part, 'a'), vk = pinV(part, 'k');
        const mstr = W.MODELS.diode[part.props.model] || W.MODELS.diode['1N4148'];
        const is = modelParam(mstr, 'IS', 1e-14), nn = modelParam(mstr, 'N', 1);
        const sense = getI && getI(part);
        const st = new Uint8Array(n); let iPk = 0;
        for (let i = 0; i < n; i++) {
          const id = sense ? sense[i] : is * (Math.exp(Math.min(40, (va[i] - vk[i]) / (nn * VT))) - 1);
          iPk = Math.max(iPk, id); st[i] = id > 1e-5 ? 2 : id > 1e-6 ? 1 : 0;
        }
        const ac = (x) => pp(x) > 0.02;
        const anti = doc.parts.some((q) => q !== part && q.type === 'diode' && netName(q, 'a') === netName(part, 'k') && netName(q, 'k') === netName(part, 'a'));
        const role = netIsRail(part, 'a') || netIsRail(part, 'k') ? 'supply' : !ac(va) && !ac(vk) ? 'idle' : anti || !ac(va) || !ac(vk) ? 'clipper' : 'signal';
        const byDesign = role === 'clipper' || role === 'signal';
        finish(part, 'diode', st, 1e-5 - iPk, (s) => role === 'supply' ? `Supply diode (polarity protection or a rail): not part of the signal.`
          : role === 'idle' ? `No signal reaches it.`
          : s === 'clip' ? (role === 'clipper' ? `Conducting on the peaks (up to ${W.formatAmps(iPk)}): these clipping diodes are doing their job.` : `Conducts on part of each cycle (up to ${W.formatAmps(iPk)}), which is how it shapes the signal (as a rectifier or series clipper does).`)
          : s === 'near' ? (role === 'clipper' ? `Just starting to conduct on the peaks (${W.formatAmps(iPk)}): gently rounding them.` : `Just starting to conduct on the peaks (${W.formatAmps(iPk)}): it is beginning to rectify (pass one side of the wave).`)
          : `Not conducting: the signal is too small to reach it${role === 'clipper' ? ', so it isn\'t clipping yet' : ''}.`,
        { role, byDesign });
      }
    }
    const clips = out.filter((p) => p.status === 'clip' && p.firstClipTime !== null && p.role !== 'supply');
    const byT = (a, b) => a.firstClipTime - b.firstClipTime || b.clipFraction - a.clipFraction;
    const first = clips.slice().sort(byT)[0] || null;
    const faults = clips.filter((p) => !p.byDesign).sort(byT);
    const firstFault = faults[0] || null;
    const near = out.filter((p) => p.status === 'near' && !p.byDesign && p.role !== 'supply');
    // Summary: the signal-path verdict first, in plain words, then what is clipping on purpose.
    // No brackets: the UI inserts the time after "<name> clips first".
    const list = (a) => (a.length > 1 ? a.slice(0, -1).map((p) => p.name).join(', ') + ' and ' + a[a.length - 1].name : a[0].name);
    const are = (a) => (a.length > 1 ? 'are' : 'is');
    const brief = (d) => d.replace(/\s*\([^()]*\)/g, '').replace(/\.$/, '');
    const active = out.filter((p) => p.byDesign && p.status !== 'ok' && p.role !== 'supply');
    const bits = [];
    if (firstFault) {
      const d = brief(firstFault.detail);
      bits.push(`${firstFault.name} clips first: ${d.charAt(0).toLowerCase() + d.slice(1)}.` + (faults.length > 1 ? ` Also clipping: ${list(faults.slice(1))}.` : ''));
    } else if (near.length) bits.push(`Nothing in the signal path clips; closest to its limits: ${near.map((p) => p.name).join(', ')}.`);
    else if (active.some((p) => p.kind === 'diode' || p.role === 'fuzz')) bits.push('Nothing in the signal path clips by accident.');
    else bits.push('The signal path stays clean: nothing clips.');
    const grp = (f) => active.filter(f);
    const cl = grp((p) => p.kind === 'diode' && p.role === 'clipper' && p.status === 'clip');
    const cn = grp((p) => p.kind === 'diode' && p.role === 'clipper' && p.status === 'near');
    const rc = grp((p) => p.kind === 'diode' && p.role !== 'clipper' && p.status === 'clip');
    const rn = grp((p) => p.kind === 'diode' && p.role !== 'clipper' && p.status === 'near');
    const fz = grp((p) => p.role === 'fuzz');
    const sw = grp((p) => p.kind !== 'diode' && p.role !== 'fuzz');
    if (cl.length) bits.push(`The clipping diode${cl.length > 1 ? 's' : ''} ${list(cl)} ${are(cl)} clipping the peaks, as designed${firstFault && first && first.kind === 'diode' && cl.includes(first) ? ', starting before ' + firstFault.name : ''}.`);
    if (cn.length) bits.push(`The clipping diode${cn.length > 1 ? 's' : ''} ${list(cn)} ${are(cn)} just starting to round the peaks, which is ${cn.length > 1 ? 'their' : 'its'} job.`);
    if (rc.length) bits.push(`${list(rc)} ${rc.length > 1 ? 'conduct' : 'conducts'} on part of each cycle, shaping the signal as designed.`);
    if (rn.length) bits.push(`${list(rn)} ${are(rn)} just starting to conduct and rectify the signal.`);
    if (fz.length) bits.push(`${list(fz)} ${are(fz)} driven into saturation and cut-off, which is how a fuzz makes its sound.`);
    if (sw.length) bits.push(`${list(sw)} ${sw.length > 1 ? 'are oscillators or comparators' : 'is an oscillator or comparator'}, switching between ${sw.length > 1 ? 'their' : 'its'} limits as designed.`);
    const summary = bits.join(' ');
    const byId = {};
    for (const p of out) byId[p.id] = p;
    return { parts: out, byId, first, firstFault, summary, window: n ? [time[0], time[n - 1]] : [0, 0] };
  }

  W.clipReport = function (doc, built, result) {
    if (!built || !built.conn || !result || !result.data) return null;
    const vecs = new Map();
    for (const d of result.data) vecs.set(d.name.toLowerCase(), d.values);
    const time = vecs.get('time');
    if (!time) return null;
    const getV = (net) => vecs.get(`v(${String(net).toLowerCase()})`) || null;
    const getI = (part) => { const s = built.ctx && built.ctx.sense && built.ctx.sense[part.id]; return s ? vecs.get(`i(${s.toLowerCase()})`) || null : null; };
    return clipCore(doc, built.conn, built.rails, getV, Array.from(time, (x) => (typeof x === 'object' ? x.real : x)), getI);
  };
  W.clipReportNodes = function (doc, nodes, rate, from = 0, to = Infinity) {
    const conn = W.connect(doc), rails = W.railsFor(doc);
    const any = Object.values(nodes)[0]; if (!any) return null;
    const a = Math.max(0, Math.round(from * rate)), b = Math.min(any.length, Math.round(to * rate) || any.length);
    const time = new Float64Array(b - a).map((_, i) => (a + i) / rate);
    const getV = (net) => { const v = nodes[String(net).toLowerCase()]; return v ? v.subarray(a, b) : null; };
    return clipCore(doc, conn, rails, getV, time, null);
  };

  // Turn simulator errors into plain English.
  W.explainSimError = function (errors, built) {
    const text = (errors || []).join('\n');
    const m = text.match(/singular matrix:\s*check node (\S+)/i);
    if (m) {
      const net = built.conn.nets.find((n) => n.name.toLowerCase() === m[1].toLowerCase());
      if (net) return { level: 'error', text: `The simulator couldn't work out the voltage at ${W.netDesc(net)}. Check that it's properly connected.`, parts: partsOn(net) };
    }
    if (/timestep too small/i.test(text)) return { level: 'error', text: 'The simulator gave up: the circuit changes too abruptly for it to follow. This usually means a short circuit or a part wired the wrong way round.', parts: [] };
    const lines = (errors || []).flatMap((e) => String(e).split('\n')).map((e) => e.trim()).filter(Boolean);
    const at = lines.findIndex((e) => /error on line/i.test(e));
    const line = (at >= 0 && lines[at + 1]) || lines.find((e) => /error/i.test(e) && !/error on line/i.test(e)) || lines.slice(-1)[0] || 'unknown problem';
    return { level: 'error', text: "The simulator couldn't run this circuit. Its message was: " + line.trim(), parts: [] };
  };
})();
