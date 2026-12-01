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
    for (const part of doc.parts) {
      const d = W.PARTS[part.type];
      if (!d.emit) continue;
      const N = (pin) => nameOf(part, pin);
      lines.push(...d.emit({ ...part, name: sname(part.name) }, N, ctx));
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
    return { netlist: lines.join('\n'), issues, conn, ctx, rails };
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
