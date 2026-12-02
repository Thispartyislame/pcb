// Part definitions: pins, symbol drawing, editable properties, SPICE output.
// Coordinates are in grid units of 10. Symbols are drawn around (0,0) and
// transformed by the part's rotation/flip in the editor.
(function () {
  const W = (window.W = window.W || {});
  const num = W.spiceNum;

  // ---------- device models (approximate, for pedal-level accuracy) ----------
  const MODELS = {
    diode: {
      '1N4148': 'D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100 IBV=100u)',
      '1N914': 'D(IS=2.6n RS=0.6 N=1.76 CJO=4p M=0.4 TT=20n BV=100 IBV=100u)',
      '1N34A (germanium)': 'D(IS=2e-7 RS=7 N=1.3 CJO=0.5p M=0.3 BV=60 IBV=100u)',
      '1N5817 (Schottky)': 'D(IS=1e-6 RS=0.05 N=1.1 CJO=110p M=0.35 BV=20 IBV=1m)',
      '1N4001': 'D(IS=14.11n RS=33.89m N=1.984 CJO=25.89p M=0.44 TT=5.7u BV=75 IBV=10u)',
      'LED (red)': 'D(IS=1e-17 RS=5 N=2 CJO=20p BV=5 IBV=10u)',
      'LED (green)': 'D(IS=1e-19 RS=5 N=2.1 CJO=20p BV=5 IBV=10u)',
      'LED (blue / white)': 'D(IS=1e-26 RS=8 N=2.2 CJO=20p BV=5 IBV=10u)',
      'BAT41 (Schottky, small)': 'D(IS=1e-7 RS=10 N=1.1 CJO=2p M=0.3 BV=100 IBV=1u)',
      '1N4733A (5.1 V Zener)': 'D(IS=1n RS=2 N=1.5 CJO=150p M=0.4 BV=5.1 IBV=10m)',
      '1N4742A (12 V Zener)': 'D(IS=1n RS=4 N=1.5 CJO=80p M=0.4 BV=12 IBV=5m)',
    },
    npn: {
      '2N3904': 'NPN(IS=6.734f XTI=3 EG=1.11 VAF=74.03 BF=416.4 NE=1.259 ISE=6.734f IKF=66.78m XTB=1.5 BR=.7371 NC=2 RC=1 CJC=3.638p MJC=.3085 VJC=.75 FC=.5 CJE=4.493p MJE=.2593 VJE=.75 TR=239.5n TF=301.2p ITF=.4 VTF=4 XTF=2 RB=10)',
      '2N5088': 'NPN(IS=5.911f BF=1122 VAF=62.37 NE=1.394 ISE=5.911f IKF=14.76m RB=10 RC=1.61 CJE=4.973p CJC=4.017p TF=821.3p)',
      'BC549C': 'NPN(IS=1.8e-14 BF=550 VAF=63 IKF=0.08 ISE=5e-14 NE=1.5 RB=10 RC=1 CJE=12p CJC=4p TF=0.5n)',
      '2N5089': 'NPN(IS=5.9f BF=1400 VAF=62 NE=1.4 ISE=5.9f IKF=14m RB=10 RC=1.6 CJE=5p CJC=4p TF=800p)',
      '2N2222A': 'NPN(IS=14.34f BF=255.9 VAF=74.03 NE=1.307 ISE=14.34f IKF=.2847 RB=10 RC=1 CJE=22.01p CJC=7.306p TF=411.1p)',
      'MPSA18': 'NPN(IS=33.6f BF=1100 VAF=100 NE=1.5 ISE=20f IKF=50m RB=10 RC=1 CJE=12p CJC=5p TF=500p)',
      'BC109C': 'NPN(IS=1.8e-14 BF=520 VAF=80 IKF=0.1 ISE=5e-14 NE=1.5 RB=10 RC=1 CJE=12p CJC=4p TF=0.5n)',
      '2N1308 (germanium)': 'NPN(IS=2e-7 BF=90 VAF=30 NE=1.4 IKF=0.3 RB=50 RC=1 CJE=50p CJC=30p TF=50n)',
    },
    pnp: {
      '2N3906': 'PNP(IS=1.41f BF=180.7 VAF=18.7 NE=1.5 IKF=80m RB=10 RC=2.5 CJE=4.49p CJC=4.5p TF=603.7p)',
      '2N5087': 'PNP(IS=6.7f BF=500 VAF=50 NE=1.5 IKF=50m RB=10 RC=2 CJE=6p CJC=5p TF=600p)',
      'AC128 (germanium)': 'PNP(IS=5e-7 BF=90 VAF=30 NE=1.4 IKF=0.3 RB=50 RC=1 CJE=50p CJC=30p TF=50n)',
      'OC44 (germanium)': 'PNP(IS=5e-7 BF=70 VAF=25 NE=1.4 IKF=0.2 RB=60 RC=1 CJE=40p CJC=25p TF=60n)',
      'BC560C': 'PNP(IS=1.5e-14 BF=500 VAF=60 IKF=0.08 ISE=5e-14 NE=1.5 RB=10 RC=1 CJE=12p CJC=6p TF=0.6n)',
    },
    njf: {
      'J201': 'NJF(VTO=-0.8 BETA=1.304m LAMBDA=2.5m RD=1 RS=1 IS=114.5f CGS=4.7p CGD=4.6p)',
      '2N5457': 'NJF(VTO=-1.372 BETA=1.125m LAMBDA=2.3m RD=1 RS=1 IS=181.3f CGS=4.2p CGD=4.6p)',
      'MPF102': 'NJF(VTO=-3 BETA=0.6m LAMBDA=2m RD=1 RS=1 IS=33.6f CGS=5p CGD=5p)',
      'J113': 'NJF(VTO=-1.8 BETA=1.5m LAMBDA=4m RD=1 RS=1 IS=100f CGS=5p CGD=5p)',
      '2N5952': 'NJF(VTO=-2.2 BETA=1m LAMBDA=3m RD=1 RS=1 IS=100f CGS=5p CGD=5p)',
    },
    nmos: {
      'BS170': 'NMOS(LEVEL=1 VTO=1.8 KP=0.12 LAMBDA=0.01 RD=1 RS=1 CGSO=20p CGDO=5p)',
      '2N7000': 'NMOS(LEVEL=1 VTO=2.1 KP=0.1 LAMBDA=0.01 RD=1.5 RS=1 CGSO=20p CGDO=5p)',
    },
    // Op-amps: gain-bandwidth, how close the output gets to each rail, input type
    opamp: {
      'TL072': { gbw: 3e6, dhi: 1.5, dlo: 1.5, iq: 1.4e-3 },
      'JRC4558': { gbw: 3e6, dhi: 1.0, dlo: 1.0, iq: 1.2e-3 },
      'NE5532': { gbw: 10e6, dhi: 1.5, dlo: 1.5, iq: 4e-3 },
      'LM358': { gbw: 1e6, dhi: 1.5, dlo: 0.02, iq: 0.35e-3 },
      'OPA2134': { gbw: 8e6, dhi: 1.0, dlo: 1.0, iq: 4e-3 },
      'TL062 (low power)': { gbw: 1e6, dhi: 1.5, dlo: 1.5, iq: 0.2e-3 },
      'Rail-to-rail (generic)': { gbw: 2e6, dhi: 0.05, dlo: 0.05, iq: 1e-3 },
    },
  };
  W.MODELS = MODELS;

  // Behavioural op-amp: transconductance into a high-gain node (gain 2e5,
  // one pole set by the gain-bandwidth), diode-clamped to how close the
  // output can get to each supply rail, then a buffered 50 Ω output.
  const OPAMP_SUBCKT = (name, m) => `.subckt ${name} inp inn out vcc vee
G1 0 b inp inn 1e-3
Rb b mid 2e8
Cb b mid ${num(1e-3 / (2 * Math.PI * m.gbw))}
Bmid mid 0 V = (v(vcc)+v(vee))/2
Bhc hc 0 V = v(vcc)-${num(m.dhi + 0.3)}
Blc lc 0 V = v(vee)+${num(m.dlo + 0.3)}
Dh b hc DCLAMP_${name}
Dl lc b DCLAMP_${name}
.model DCLAMP_${name} D(IS=1e-12 N=0.5)
Eo o 0 b 0 1
Rout o out 50
Iq vcc vee ${num(m.iq || 1.4e-3)}
.ends`;

  // What drives the guitar input: a passive pickup's resistance and inductance (typical values), or
  // an ideal source (a buffered pedal or active guitar in front).
  const SOURCES = {
    'Guitar, single coil (6k8 + 2.5 H)': { r: 6800, l: 2.5 },
    'Guitar, humbucker (10k + 4 H)': { r: 10000, l: 4 },
    'Buffer or active guitar (ideal)': null,
  };
  W.INPUT_SOURCES = SOURCES;

  // ---------- helpers ----------
  const opts = (kind) => Object.keys(MODELS[kind]);
  const sname = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_');
  const modelName = (kind, key) => 'M_' + kind + '_' + sname(key);
  // Part-to-part tolerance (simulator realism): real diodes of one type are never perfectly matched,
  // and a perfectly matched clipping pair gives only odd harmonics. Each diode gets a small, fixed
  // offset of its saturation current (about +-20%) and emission coefficient (+-1%) worked out from its
  // NAME (not a random number), so the same circuit always sounds the same, and a SPICE export (which
  // carries each diode's own .model line) and re-import give identical results. W.TOLERANCE = false
  // turns it off.
  W.TOLERANCE = true;
  function tolOf(name) {
    let h = 2166136261;
    for (const c of String(name).toUpperCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h = (h ^ (h >>> 16)) >>> 0;
    return [((h & 0xffff) / 0xffff) * 2 - 1, ((h >>> 16) / 0xffff) * 2 - 1];
  }
  W.diodeTolerance = (name) => { const [a, b] = tolOf(sname(name)); return { is: Math.exp(0.2 * a), n: 1 + 0.01 * b }; };
  function useDiodeModel(ctx, p) {
    const key = MODELS.diode[p.props.model] ? p.props.model : Object.keys(MODELS.diode)[0];
    if (!W.TOLERANCE || (ctx.opts && ctx.opts.noTolerance)) return useModel(ctx, 'diode', key);
    const t = W.diodeTolerance(p.name), base = MODELS.diode[key];
    const sc = (k, f) => (str) => str.replace(new RegExp('\\b' + k + '=([-\\d.eE+]+)([a-zA-Z]*)'), (_, v, u) => `${k}=${num(W.parseValue(v + u) * f)}`);
    const n = modelName('diode', key) + '_' + sname(p.name);
    ctx.models[n] = `.model ${n} ${sc('N', t.n)(sc('IS', t.is)(base))}`;
    return n;
  }
  function useModel(ctx, kind, key) {
    // a file from elsewhere may name a model this library doesn't have: use the default rather than crash
    if (!MODELS[kind][key]) key = Object.keys(MODELS[kind])[0];
    const n = modelName(kind, key);
    if (kind === 'opamp') ctx.models[n] = OPAMP_SUBCKT(n, MODELS.opamp[key]);
    else ctx.models[n] = `.model ${n} ${MODELS[kind][key]}`;
    return n;
  }
  function val(p, key, ctx, what) {
    const v = W.parseValue(p.props[key]);
    if (!isFinite(v) || v <= 0) {
      ctx.problem(p, `${p.name}: "${p.props[key] || ''}" isn't a value I understand for the ${what}. Try something like 10k, 4k7, 100n or 2M2.`);
      return null;
    }
    return v;
  }
  function taper(t, x) {
    x = Math.min(1, Math.max(0, x));
    if (t === 'A (log)') return (Math.pow(81, x) - 1) / 80;
    if (t === 'C (reverse log)') return 1 - (Math.pow(81, 1 - x) - 1) / 80;
    return x;
  }
  W.taper = taper;

  // ---------- symbols ----------
  const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const P = (d, cls = '') => `<path d="${d}"${cls ? ` class="${cls}"` : ''}/>`;
  const zig = 'M-30 0H-15l2.5-6l5 12l5-12l5 12l5-12l5 12l2.5-6H30';

  const DEFS = {
    resistor: {
      label: 'Resistor', prefix: 'R', group: 'Passive',
      pins: [{ n: '1', x: -30, y: 0 }, { n: '2', x: 30, y: 0 }],
      box: [-30, -8, 30, 8],
      props: [{ k: 'value', label: 'Resistance', type: 'value', def: '10k', unit: 'Ω' }],
      text: (p) => p.props.value,
      draw: () => P(zig),
      emit: (p, N, ctx) => {
        const r = val(p, 'value', ctx, 'resistance');
        return r ? [`R${p.name} ${N('1')} ${N('2')} ${num(r)}`] : [];
      },
    },
    capacitor: {
      label: 'Capacitor', prefix: 'C', group: 'Passive',
      pins: [{ n: '1', x: -20, y: 0 }, { n: '2', x: 20, y: 0 }],
      box: [-20, -12, 20, 12],
      props: [
        { k: 'value', label: 'Capacitance', type: 'value', def: '100n', unit: 'F' },
        { k: 'kind', label: 'Type', type: 'select', options: ['Film / ceramic', 'Electrolytic (+ on left)'], def: 'Film / ceramic' },
      ],
      text: (p) => p.props.value,
      draw: (p) =>
        p.props.kind && p.props.kind.startsWith('Electrolytic')
          ? L(-20, 0, -4, 0) + L(-4, -10, -4, 10) + P('M6 -10Q2 0 6 10') + L(3, 0, 20, 0) +
            `<text x="-12" y="-6" class="sym-t">+</text>`
          : L(-20, 0, -4, 0) + L(-4, -10, -4, 10) + L(4, -10, 4, 10) + L(4, 0, 20, 0),
      emit: (p, N, ctx) => {
        const c = val(p, 'value', ctx, 'capacitance');
        return c ? [`C${p.name} ${N('1')} ${N('2')} ${num(c)}`] : [];
      },
    },
    pot: {
      label: 'Pot', prefix: 'VR', group: 'Passive', knob: true,
      pins: [{ n: '1', x: -30, y: 0 }, { n: '2', x: 0, y: 20, label: 'wiper' }, { n: '3', x: 30, y: 0 }],
      box: [-30, -8, 30, 20],
      props: [
        { k: 'value', label: 'Resistance', type: 'value', def: '100k', unit: 'Ω' },
        { k: 'taper', label: 'Taper', type: 'select', options: ['A (log)', 'B (linear)', 'C (reverse log)'], def: 'B (linear)' },
        { k: 'pos', label: 'Knob', type: 'knob', def: 0.5 },
        { k: 'knobName', label: 'Knob label', type: 'text', def: '' },
      ],
      text: (p) => p.props.value + (p.props.taper || 'B')[0],
      draw: () => P(zig) + L(0, 20, 0, 8) + P('M-4 13L0 7L4 13', 'fill'),
      emit: (p, N, ctx) => {
        const r = val(p, 'value', ctx, 'resistance');
        if (!r) return [];
        const f = taper(p.props.taper, +p.props.pos);
        return [
          `R${p.name}_a ${N('1')} ${N('2')} ${num(Math.max(1, r * f))}`,
          `R${p.name}_b ${N('2')} ${N('3')} ${num(Math.max(1, r * (1 - f)))}`,
        ];
      },
    },
    inductor: {
      label: 'Inductor', prefix: 'L', group: 'Passive',
      pins: [{ n: '1', x: -30, y: 0 }, { n: '2', x: 30, y: 0 }],
      box: [-30, -10, 30, 4],
      props: [{ k: 'value', label: 'Inductance', type: 'value', def: '100m', unit: 'H' }],
      text: (p) => p.props.value,
      draw: () => P('M-30 0H-20a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0H30'),
      emit: (p, N, ctx) => {
        const l = val(p, 'value', ctx, 'inductance');
        // 1 ohm of winding resistance: real coils have some, and it keeps a coil across a supply from breaking the maths
        const ic = ctx.opts && ctx.opts.lIc && ctx.opts.lIc[('l' + p.name).toLowerCase()];
        return l ? [`L${p.name} ${N('1')} ${p.name}_w ${num(l)}${ic != null ? ` IC=${num(ic)}` : ''}`, `R${p.name}_w ${p.name}_w ${N('2')} 1`] : [];
      },
    },
    diode: {
      label: 'Diode', prefix: 'D', group: 'Semiconductors',
      pins: [{ n: 'a', x: -20, y: 0, label: 'anode' }, { n: 'k', x: 20, y: 0, label: 'cathode' }],
      box: [-20, -9, 20, 9],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('diode'), def: '1N4148' }],
      text: (p) => p.props.model.replace(/ \(.*\)/, ''),
      draw: (p) =>
        L(-20, 0, -7, 0) + P('M-7 -8L7 0L-7 8Z', 'fill') + L(7, -8, 7, 8) + L(7, 0, 20, 0) +
        (String(p.props.model).startsWith('LED') ? P('M2 -10l5 -7M5 -16l2 -1l0 2M7 -9l5 -7M10 -15l2 -1l0 2') : ''),
      emit: (p, N, ctx) => {
        const m = useDiodeModel(ctx, p);
        if (ctx.opts && ctx.opts.noSense) return [`D${p.name} ${N('a')} ${N('k')} ${m}`];
        const s = 'xs_' + sname(p.name);
        ctx.sense[p.id] = 'vs_' + sname(p.name);
        return [`D${p.name} ${N('a')} ${s} ${m}`, `VS_${sname(p.name)} ${s} ${N('k')} 0`];
      },
    },
    npn: {
      label: 'NPN transistor', prefix: 'Q', group: 'Semiconductors',
      pins: [{ n: 'b', x: -20, y: 0, label: 'base' }, { n: 'c', x: 10, y: -20, label: 'collector' }, { n: 'e', x: 10, y: 20, label: 'emitter' }],
      box: [-20, -20, 16, 20],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('npn'), def: '2N3904' }],
      text: (p) => p.props.model,
      draw: () =>
        `<circle cx="1" cy="0" r="14" class="body"/>` + L(-20, 0, -6, 0) + L(-6, -9, -6, 9) +
        P('M-6 -4L10 -12V-20') + P('M-6 4L10 12V20') + P('M3 12.5L9 11.5L5.5 6.5Z', 'fill'),
      emit: (p, N, ctx) => [`Q${p.name} ${N('c')} ${N('b')} ${N('e')} ${useModel(ctx, 'npn', p.props.model)}`],
    },
    pnp: {
      label: 'PNP transistor', prefix: 'Q', group: 'Semiconductors',
      pins: [{ n: 'b', x: -20, y: 0, label: 'base' }, { n: 'c', x: 10, y: 20, label: 'collector' }, { n: 'e', x: 10, y: -20, label: 'emitter' }],
      box: [-20, -20, 16, 20],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('pnp'), def: '2N3906' }],
      text: (p) => p.props.model.replace(/ \(.*\)/, ''),
      draw: () =>
        `<circle cx="1" cy="0" r="14" class="body"/>` + L(-20, 0, -6, 0) + L(-6, -9, -6, 9) +
        P('M-6 4L10 12V20') + P('M-6 -4L10 -12V-20') + P('M-5 -4.5L1 -5.5L-2.5 -10Z', 'fill'),
      emit: (p, N, ctx) => [`Q${p.name} ${N('c')} ${N('b')} ${N('e')} ${useModel(ctx, 'pnp', p.props.model)}`],
    },
    njf: {
      label: 'JFET (N)', prefix: 'Q', group: 'Semiconductors',
      pins: [{ n: 'g', x: -20, y: 0, label: 'gate' }, { n: 'd', x: 10, y: -20, label: 'drain' }, { n: 's', x: 10, y: 20, label: 'source' }],
      box: [-20, -20, 16, 20],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('njf'), def: 'J201' }],
      text: (p) => p.props.model,
      draw: () =>
        `<circle cx="1" cy="0" r="14" class="body"/>` + L(-20, 0, -3, 0) + L(-3, -10, -3, 10) +
        P('M-3 -7H10V-20') + P('M-3 7H10V20') + P('M-9 -3.5L-4 0L-9 3.5Z', 'fill'),
      emit: (p, N, ctx) => [`J${p.name} ${N('d')} ${N('g')} ${N('s')} ${useModel(ctx, 'njf', p.props.model)}`],
    },
    nmos: {
      label: 'MOSFET (N)', prefix: 'Q', group: 'Semiconductors',
      pins: [{ n: 'g', x: -20, y: 0, label: 'gate' }, { n: 'd', x: 10, y: -20, label: 'drain' }, { n: 's', x: 10, y: 20, label: 'source' }],
      box: [-20, -20, 16, 20],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('nmos'), def: 'BS170' }],
      text: (p) => p.props.model,
      draw: () =>
        `<circle cx="1" cy="0" r="14" class="body"/>` + L(-20, 0, -7, 0) + L(-7, -8, -7, 8) +
        L(-3, -10, -3, -4) + L(-3, -3, -3, 3) + L(-3, 4, -3, 10) +
        P('M-3 -7H10V-20') + P('M-3 7H10V20') + P('M-3 0H10V7') + P('M2 -3L-2 0L2 3Z', 'fill'),
      emit: (p, N, ctx) => [`M${p.name} ${N('d')} ${N('g')} ${N('s')} ${N('s')} ${useModel(ctx, 'nmos', p.props.model)}`],
    },
    opamp: {
      label: 'Op-amp', prefix: 'IC', group: 'ICs',
      pins: [{ n: '-', x: -30, y: -10, label: '− input' }, { n: '+', x: -30, y: 10, label: '+ input' }, { n: 'o', x: 30, y: 0, label: 'output' }],
      box: [-30, -25, 30, 25],
      props: [{ k: 'model', label: 'Part', type: 'select', options: opts('opamp'), def: 'TL072' }],
      text: (p) => p.props.model.replace(/ \(.*\)/, ''),
      draw: () =>
        P('M-20 -24L24 0L-20 24Z', 'body') + L(-30, -10, -20, -10) + L(-30, 10, -20, 10) + L(24, 0, 30, 0) +
        `<text x="-17" y="-6" class="sym-t">−</text><text x="-17" y="14" class="sym-t">+</text>`,
      emit: (p, N, ctx) => [`X${p.name} ${N('+')} ${N('-')} ${N('o')} ${ctx.hi} ${ctx.lo} ${useModel(ctx, 'opamp', p.props.model)}`],
    },
    spdt: {
      label: 'Switch (SPDT)', prefix: 'SW', group: 'Switches', knob: true,
      pins: [{ n: 'c', x: -20, y: 0, label: 'common' }, { n: 'a', x: 20, y: -10, label: 'A' }, { n: 'b', x: 20, y: 10, label: 'B' }],
      box: [-20, -14, 20, 14],
      props: [
        { k: 'pos', label: 'Position', type: 'select', options: ['A', 'B'], def: 'A' },
        { k: 'knobName', label: 'Switch label', type: 'text', def: '' },
      ],
      text: () => '',
      draw: (p) =>
        L(-20, 0, -10, 0) + `<circle cx="-8" cy="0" r="2" class="fill"/>` +
        L(12, -10, 20, -10) + L(12, 10, 20, 10) + `<circle cx="11" cy="-10" r="2" class="fill"/><circle cx="11" cy="10" r="2" class="fill"/>` +
        (p.props.pos === 'B' ? L(-8, 0, 10, 8) : L(-8, 0, 10, -8)),
      emit: (p, N) => [`R${p.name} ${N('c')} ${N(p.props.pos === 'B' ? 'b' : 'a')} 0.01`],
    },
    input: {
      label: 'Guitar input', prefix: 'J', group: 'Connections', single: true,
      pins: [{ n: 'o', x: 0, y: 0 }],
      box: [-44, -10, 0, 10],
      props: [
        { k: 'level', label: 'Signal level (peak)', type: 'value', def: '100m', unit: 'V' },
        { k: 'freq', label: 'Test note', type: 'value', def: '220', unit: 'Hz' },
        { k: 'source', label: 'Plugged into it', type: 'select', options: Object.keys(SOURCES), def: Object.keys(SOURCES)[0] },
      ],
      netName: 'in',
      text: () => '',
      draw: () =>
        P('M-44 -8H-24L-18 -3H-6M-44 8H-24', '') + L(-6, -3, -6, 0) + L(-6, 0, 0, 0) +
        `<text x="-40" y="3.5" class="sym-t small">IN</text>`,
      emit: (p, N, ctx) => {
        const a = W.parseValue(p.props.level), f = W.parseValue(p.props.freq);
        ctx.inputNet = N('o');
        // the guitar is not an ideal voltage source: its pickup has resistance and inductance, which
        // matters for pedals with a low input impedance (fuzz, treble booster). The signal level is
        // the pickup's own voltage; graphs and readings use the voltage at the jack.
        const src = p.props.source in SOURCES ? SOURCES[p.props.source] : SOURCES[Object.keys(SOURCES)[0]];
        const at = src ? `${p.name}_s` : N('o');
        const sig = ctx.opts && ctx.opts.inputPwl ? `PWL(${ctx.opts.inputPwl})` : `DC 0 AC 1 SIN(0 ${num(isFinite(a) ? a : 0.1)} ${num(isFinite(f) ? f : 220)})`;
        // the guitar's own (open-circuit) signal: the source's node, or the jack itself when ideal
        ctx.srcNode = at;
        const lines = [`V${p.name} ${at} 0 ${sig}`];
        if (src) {
          const ic = ctx.opts && ctx.opts.lIc && ctx.opts.lIc[('l' + p.name + '_s').toLowerCase()];
          lines.push(`R${p.name}_s ${at} ${p.name}_l ${num(src.r)}`, `L${p.name}_s ${p.name}_l ${N('o')} ${num(src.l)}${ic != null ? ` IC=${num(ic)}` : ''}`);
        }
        return lines;
      },
    },
    output: {
      label: 'Output (to amp)', prefix: 'J', group: 'Connections', single: true,
      pins: [{ n: 'i', x: 0, y: 0 }],
      box: [0, -10, 44, 10],
      props: [{ k: 'load', label: 'Amp input impedance', type: 'value', def: '1M', unit: 'Ω' }],
      netName: 'out',
      text: () => '',
      draw: () =>
        P('M44 -8H24L18 -3H6M44 8H24') + L(6, -3, 6, 0) + L(6, 0, 0, 0) +
        `<text x="26" y="3.5" class="sym-t small">OUT</text>`,
      emit: (p, N, ctx) => {
        const r = val(p, 'load', ctx, 'amp input impedance');
        ctx.outputNet = N('i');
        return r ? [`R${p.name}_load ${N('i')} 0 ${num(r)}`] : [];
      },
    },
    ground: {
      label: 'Ground', prefix: 'GND', group: 'Connections', noName: true,
      pins: [{ n: 'g', x: 0, y: 0 }],
      box: [-10, 0, 10, 16],
      props: [],
      text: () => '',
      draw: () => L(0, 0, 0, 8) + L(-10, 8, 10, 8) + L(-6, 12, 6, 12) + L(-2, 16, 2, 16),
    },
    rail: {
      label: 'Supply rail', prefix: 'V', group: 'Connections', noName: true,
      pins: [{ n: 'v', x: 0, y: 0 }],
      box: [-14, -22, 14, 0],
      props: [{ k: 'rail', label: 'Rail', type: 'rail', def: '+9' }],
      text: () => '',
      draw: (p) => L(0, 0, 0, -10) + L(-8, -10, 8, -10) + `<text x="0" y="-14" class="sym-t small mid">${W.esc(p.props.rail)}V</text>`,
    },
    tag: {
      label: 'Net tag', prefix: 'N', group: 'Connections', noName: true,
      pins: [{ n: 't', x: 0, y: 0 }],
      box: [0, -8, 50, 8],
      props: [{ k: 'tag', label: 'Name', type: 'text', def: 'A' }],
      text: () => '',
      // keep the name readable when the tag is turned round or mirrored
      draw: (p) => {
        const r2 = (p.rot || 0) === 2, f = !!p.flip;
        const t = r2 && !f ? ' transform="rotate(180 28 0)"' : f && !r2 ? ' transform="translate(56 0) scale(-1 1)"' : f && r2 ? ' transform="scale(1 -1)"' : '';
        return P('M0 0L8 -8H48V8H8Z', 'body') + `<text x="28" y="0" dominant-baseline="central" text-anchor="middle" class="sym-t small"${t}>${W.esc(p.props.tag)}</text>`;
      },
    },
  };

  W.esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  W.PARTS = DEFS;
})();
